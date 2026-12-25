#!/usr/bin/env python3
"""Film → punkty ciała (MediaPipe Pose) z butem śledzonym sztywnym szablonem (shoe.py), tło filmu i tarcza na tle
oraz klatki kontrolne z naniesioną sylwetką.

  pose.py track  <film> <landmarks.json> [--fps N] [--side PIKSELE] [--model auto|full]  (auto = duży model, a gdy nie da się go pobrać — dołączony) [--shoe on|off]
                 [--control suport.png] [--jobs N] [--limbs auto|off]  (auto = ręka, kolano, kostka i biodro z drugiego modelu, limbs.py; off = tylko MediaPipe)
                 [--mirror-out lustro/landmarks.json]  (od razu także punkty z odbicia lustrzanego filmu — do podwójnego sprawdzenia)
  pose.py frames <film> <keyframes.json> <katalog>

Próbkowanie: ok. 900 klatek na film (10–20 kl./s), klatki dłuższe niż 1280 px pomniejszane. Obok landmarks.json powstaje
tlo.gray — mediana tła w szarości (bajt na piksel, wymiary w polu „bg”).
"""
import json, math, os, sys


def need(mod, pip_name):
    try:
        return __import__(mod)
    except ImportError:
        import subprocess
        print(f"Instaluję {pip_name}…", file=sys.stderr)
        for extra in ([], ["--break-system-packages"]):
            if subprocess.call([sys.executable, "-m", "pip", "install", "-q", pip_name] + extra) == 0:
                return __import__(mod)
        sys.exit(f"Nie udało się zainstalować {pip_name} (pip install {pip_name}) — bez tego nie policzę filmu.")


HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(HERE, "..", "..", "..", "..", "fit", "vendor", "mediapipe")  # w repozytorium oba modele leżą obok strony


def model_path():
    for p in (os.path.join(HERE, "..", "assets", "pose_landmarker_full.task"), os.path.join(VENDOR, "pose_landmarker_full.task")):
        if os.path.exists(p):
            return os.path.abspath(p)
    sys.exit("Brak modelu pose_landmarker_full.task (assets/ w skillu albo fit/vendor/mediapipe/ w repozytorium).")


def ensure_gl():
    """Biblioteka MediaPipe chce przy starcie libEGL i libGLESv2, choć na procesorze ich nie używa. Gdy systemu ich nie ma,
    podstawiam puste zaślepki o tych samych nazwach (gotowe z assets/ albo skompilowane na miejscu), w ostateczności apt."""
    import ctypes, platform, subprocess, tempfile
    names = ("libEGL.so.1", "libGLESv2.so.2")

    def load(d=None):
        try:
            for n in names:
                ctypes.CDLL(os.path.join(d, n) if d else n, mode=ctypes.RTLD_GLOBAL)
            return True
        except OSError:
            return False
    if not sys.platform.startswith("linux") or load():
        return
    if load(os.path.join(HERE, "..", "assets", "glstub", platform.machine())):
        return
    tmp = os.path.join(tempfile.gettempdir(), "bikefit-glstub")
    os.makedirs(tmp, exist_ok=True)
    try:
        syms = open(os.path.join(HERE, "glsyms.txt")).read().split()
        open(os.path.join(tmp, "stub.c"), "w").write("".join(f"void *{s}(void) {{ return 0; }}\n" for s in syms))
        for n in names:
            subprocess.check_call(["cc", "-shared", "-fPIC", f"-Wl,-soname,{n}", "-o", os.path.join(tmp, n), os.path.join(tmp, "stub.c")], stderr=subprocess.DEVNULL)
        if load(tmp):
            return
    except Exception:
        pass
    try:
        subprocess.check_call(["apt-get", "install", "-y", "-q", "libegl1", "libgles2"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if load():
            return
    except Exception:
        pass
    sys.exit("Brakuje bibliotek libEGL.so.1 / libGLESv2.so.2 i nie udało się ich zastąpić (brak kompilatora cc i apt-get). Zainstaluj libegl1 i libgles2.")


class _Mirrored:
    """Film odbity w lustrze przy czytaniu (BIKEFIT_LUSTRO=1, podwójne sprawdzenie z lustro.js): te same piksele, bez przekodowania."""
    def __init__(self, cap, cv2):
        self._cap, self._cv2 = cap, cv2

    def __getattr__(self, name):
        return getattr(self._cap, name)

    def _flip(self, r):
        return (r[0], self._cv2.flip(r[1], 1)) if r[0] else r

    def retrieve(self, *a):
        return self._flip(self._cap.retrieve(*a))

    def read(self, *a):
        return self._flip(self._cap.read(*a))


def open_video(path, threads=0):
    """threads — ile rdzeni może rozpakowywać film (domyślnie jeden: w liczeniu punktów pracuje już tyle procesów, ile rdzeni)."""
    cv2 = need("cv2", "opencv-python-headless")
    cap = cv2.VideoCapture(path, cv2.CAP_ANY, [cv2.CAP_PROP_N_THREADS, threads]) if threads > 1 and hasattr(cv2, "CAP_PROP_N_THREADS") else cv2.VideoCapture(path)
    if not cap.isOpened() and threads > 1:
        cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        sys.exit(f"Nie umiem otworzyć filmu: {path}\nPlik jest niepełny (przerwane wgrywanie albo nagrywanie) albo ma nieznany format. Wgraj oryginał z telefonu jeszcze raz albo przekoduj go: ffmpeg -i \"{path}\" -c:v libx264 -crf 18 film.mp4")
    if os.environ.get("BIKEFIT_LUSTRO") == "1":
        cap = _Mirrored(cap, cv2)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if not (fps > 1 and fps < 1000):
        fps = 30.0
    return cv2, cap, fps, n


HEAVY_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task"


def cache_dir():
    return os.environ.get("BIKEFIT_CACHE") or os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.join(os.path.expanduser("~"), ".cache"), "bikefit-film")


def _model_ok(p):
    import zipfile
    try:
        return os.path.getsize(p) > 20e6 and {"pose_detector.tflite", "pose_landmarks_detector.tflite"} <= set(zipfile.ZipFile(p).namelist())
    except Exception:
        return False


def heavy_model():
    """Duży model pozy (30 MB): stawia biodro i kolano spójniej niż dołączony (długości uda i podudzia stałe w obrocie), ale nie mieści się w
    paczce skilla. Leży w repozytorium i w kopii strony, którą robi foto.py; inaczej pobieram go raz do katalogu podręcznego. Bez sieci
    zostaje model dołączony. → ścieżka albo None."""
    name = "pose_landmarker_heavy.task"
    p = os.path.join(cache_dir(), name)
    for q in (os.path.join(VENDOR, name), os.path.join(cache_dir(), "sport", "fit", "vendor", "mediapipe", name), p):
        if _model_ok(q):
            return os.path.abspath(q)
    tmp = f"{p}.{os.getpid()}.part"
    try:
        import time, urllib.request
        os.makedirs(cache_dir(), exist_ok=True)
        print("Pobieram duży model pozy (30 MB, jednorazowo)…", file=sys.stderr)
        t0 = time.time()
        with urllib.request.urlopen(HEAVY_URL, timeout=15) as r, open(tmp, "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
                if time.time() - t0 > 120:
                    raise TimeoutError()
        if _model_ok(tmp):
            os.replace(tmp, p)
            return p
    except Exception:
        pass
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    return None


def _count(film):
    """Liczba klatek i klatki na sekundę filmu, którego nagłówek nie podaje długości (czytanie od początku do końca)."""
    cv2, cap, fps, _ = open_video(film)
    n, last = 0, 0.0
    while cap.grab():
        n, last = n + 1, cap.get(cv2.CAP_PROP_POS_MSEC) or last
    cap.release()
    return n, ((n - 1) * 1000.0 / last if n > 1 and last > 0 else fps)


def _seek(cap, state, want):
    """Czytanie po kolei do klatki `want` (przewijanie trafia o 1–2 klatki obok). state = [numer ostatnio pobranej klatki]."""
    while state[0] < want:
        if not cap.grab():
            return None
        state[0] += 1
    ok, f = cap.retrieve()
    return f if ok else None


# punkty modelu pozy po odbiciu lustrzanym: lewa strona ↔ prawa
MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]


def flipped(lm):
    """Punkty 33 stawów po odbiciu obrazu w lustrze (lewa ↔ prawa)."""
    return lm and [[1 - lm[j][0], lm[j][1], lm[j][2]] for j in MIRROR]


def both_sides(a, b, prev, w, h, far=0.035):
    """Średnia punktów z klatki (a) i z jej odbicia lustrzanego (b, już z powrotem w układzie klatki). Model pozy nie jest
    symetryczny: na filmie 7 biodro na klamkach wypadało po odbiciu o 11 mm niżej, a kolano na dole 39° zamiast 34° (22.12.2026).
    Średnia znosi ten błąd i wynik nie zależy od tego, z której strony stoi kamera. Gdy oba punkty są daleko od siebie (model
    pomylił nogi albo zgubił staw), biorę ten bliższy poprzedniej klatce, a bez niej — pewniejszy."""
    if a is None or b is None:
        return a or b
    out, lim = [], far * max(w, h)
    for j, (p, q) in enumerate(zip(a, b)):
        d = math.hypot((p[0] - q[0]) * w, (p[1] - q[1]) * h)
        if d <= lim:
            out.append([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2])
        elif prev is not None:
            r = prev[j]
            out.append(list(min((p, q), key=lambda t: math.hypot((t[0] - r[0]) * w, (t[1] - r[1]) * h))))
        else:
            out.append(list(max((p, q), key=lambda t: t[2])))
    return out


def settle(a, b, s, near, w, h, far=0.035, trust=0.05, sure=0.025):
    """Bark: gdy klatka (a) i jej odbicie (b, już w układzie klatki) kłócą się o niego, rozstrzyga drugi model pozy (s — jego bark: [x, y,
    różnica wprost–odbicie], ułamki kadru) — decyzja właściciela z 25.12.2026. MediaPipe potrafi zgubić całą sylwetkę i postawić bark przy
    stopie, na jednym spojrzeniu z dwóch. Zostaje spojrzenie bliższe barkowi drugiego modelu; gdy to drugie jest daleko, odpada w całości, a gdy
    daleko są oba, bark daje drugi model. → (a, b) po rozstrzygnięciu albo None, gdy sporu nie ma. Tak samo strona (detect.js settle)."""
    if a is None or b is None or not s or not s[2] <= sure:
        return None
    j, big = 11 + near, max(w, h)
    d = lambda p, q: math.hypot((p[0] - q[0]) * w, (p[1] - q[1]) * h) / big
    if d(a[j], b[j]) <= far:
        return None
    dp, dq, v = d(a[j], s), d(b[j], s), max(a[j][2], b[j][2])
    a, b, z = [list(q) for q in a], [list(q) for q in b], s if min(dp, dq) > trust else a[j] if dp <= dq else b[j]
    if z is not s and max(dp, dq) > trust:  # zgubione spojrzenie zastępuje to drugie
        a, b = ([list(q) for q in a], [list(q) for q in a]) if dp <= dq else ([list(q) for q in b], [list(q) for q in b])
    a[j], b[j] = [z[0], z[1], v], [z[0], z[1], v]
    return a, b


def _pose_part(a):
    """Jeden kawałek filmu: punkty ciała na próbkach k0..k1 (średnia z klatki i jej odbicia lustrzanego) i co `bg_step` próbek
    klatka w szarości (na medianę tła). Z `mirror` także punkty filmu odbitego w lustrze (`mframes`): MediaPipe widziałby wtedy te same dwa
    obrazy, tylko w odwrotnej kolejności, więc biorę te same odczyty; drugi model ogląda odbitą klatkę osobno, z własnym wycinkiem."""
    cv2, cap, _, _ = open_video(a["film"])
    cv2.setNumThreads(1)
    ensure_gl()
    np = need("numpy", "numpy")
    mp = need("mediapipe", "mediapipe")
    from mediapipe.tasks import python as mpp
    from mediapipe.tasks.python import vision
    # Tryb filmu (śledzenie), nie klatka po klatce: na filmie 7 oba dają to samo (do 1°), ale na filmie 5 (854×480) klatka po klatce
    # gubiła nogę w pozycji aero (kolano na dole 32° zamiast 47°) i odpadało pół obrotów.
    opts = vision.PoseLandmarkerOptions(
        base_options=mpp.BaseOptions(model_asset_path=a["model"]), running_mode=vision.RunningMode.VIDEO, num_poses=1,
        min_pose_detection_confidence=0.3, min_pose_presence_confidence=0.3, min_tracking_confidence=0.3)
    frames, mframes, bg, st, dt, size, prev, mprev = [], [], [], [-1], max(1, round(1000 / a["fps"])), None, None, None
    row = lambda k, n, lm: {"t": round(k / a["fps"], 3), "n": n, "lm": [[round(x, 5), round(y, 5), round(v, 2)] for x, y, v in lm] if lm else None}
    A = None
    pick = set()
    if a.get("limbs"):  # ręka i noga z drugiego modelu (limbs.py), co kilka próbek, na klatce w pełnej rozdzielczości
        import limbs
        A, pick = limbs.Limbs(a["limbs"]), set(a["limb_ks"])
    pts = lambda r: [[q.x, q.y, q.visibility if q.visibility is not None else 1.0] for q in r.pose_landmarks[0]] if r.pose_landmarks else None
    with vision.PoseLandmarker.create_from_options(opts) as pose, vision.PoseLandmarker.create_from_options(opts) as mpose:
        for k in range(a["k0"], a["k1"]):
            n = int(round(k / a["fps"] * a["src_fps"]))  # klatka źródła najbliższa chwili k/fps
            img = _seek(cap, st, n)
            if img is None:
                break
            raw, (vh, vw) = img, img.shape[:2]
            kw = min(1.0, a["side"] / max(vw, vh))
            w, h = round(vw * kw), round(vh * kw)
            if (w, h) != (vw, vh):
                img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
            size = (vw, vh, w, h)
            rgb, ts = cv2.cvtColor(img, cv2.COLOR_BGR2RGB), (k - a["k0"] + 1) * dt
            d = pts(pose.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts))
            m = pts(mpose.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb[:, ::-1])), ts))
            lm, mlm = both_sides(d, flipped(m), prev, w, h), both_sides(m, flipped(d), mprev, w, h)
            old, mold, prev, mprev = prev, mprev, lm or prev, mlm or mprev
            frames.append(row(k, n, lm))
            mframes.append(row(k, n, mlm))
            if A and k in pick:
                for F, see, p, q in ((frames, lm, d, flipped(m)), (mframes, a.get("mirror") and mlm, m, flipped(d))):
                    if see:
                        near = limbs.side_of(see)
                        r = A.locate(raw if see is lm else cv2.flip(raw, 1), see, near)
                        if r:
                            z = settle(p, q, r["shoulder"], near, w, h)
                            if z:  # od tej klatki także następne spory rozstrzyga dobry punkt (both_sides: bliższy poprzedniej klatce)
                                see = both_sides(*z, old if F is frames else mold, w, h)
                                F[-1] = row(k, n, see)
                                if F is frames:
                                    prev = see
                                else:
                                    mprev = see
                            F[-1]["limb"] = dict(r, near=near, vote=bool(z))
            if k % a["bg_step"] == 0:
                bg.append((k, cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)))
    cap.release()
    return dict(frames=frames, mframes=mframes, bg=bg, size=size)


def _find(tr, P, g, k):
    """But na jednej próbce. Podpowiedź — stopa z modelu pozy; gdy pod nią buta nie ma (model zamienił nogi), druga próba pod stopą drugiej nogi."""
    import shoe
    p = tr.locate(g, P["hint"][k])
    if (p is None or p["score"] < shoe.MIN_SCORE) and k in P["hint2"]:
        p2 = tr.locate(g, P["hint2"][k])
        if p2 and p2["score"] >= shoe.MIN_SCORE and (p is None or p2["score"] > p["score"]):
            p = p2
    return p


def _shoes(film, fps, src_fps, views, jobs):
    """Położenie buta na wszystkich próbkach, dla obu spojrzeń (film wprost i odbity) naraz. Film czyta jeden wątek, szablon przykładają
    pozostałe. Gdy na rzadkich klatkach nie znalazł się szablon, powstaje po przeczytaniu filmu, z wycinków wszystkich próbek pedałowania."""
    import shoe
    from concurrent.futures import ThreadPoolExecutor
    cv2, cap, _, _ = open_video(film, jobs)
    cv2.setNumThreads(1)
    st = [-1]
    seen = [{k for k, f in enumerate(V.frames) if f["lm"] and k in V.P["hint"]} for V in views]
    crops, found = [[] for _ in views], [{} for _ in views]
    track_on = lambda V: shoe.Tracker(V.tmpl, V.bgt, V.P) if V.tmpl is not None else None
    trs = [track_on(V) for V in views]
    with ThreadPoolExecutor(jobs) as ex:
        for k in sorted(set().union(*seen)):
            img = _seek(cap, st, int(round(k / fps * src_fps)))
            if img is None:
                break
            w, h = views[0].size
            if (img.shape[1], img.shape[0]) != (w, h):
                img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            for V, ks, tr, c, o in zip(views, seen, trs, crops, found):
                if k in ks:
                    g = shoe.prep(cv2.flip(gray, 1) if V.flip else gray, V.P)
                    if tr:
                        o[k] = ex.submit(_find, tr, V.P, g, k)
                    else:
                        c.append((k, g))
        cap.release()
        for V, tr, c, o in zip(views, trs, crops, found):
            if tr is None:
                V.tmpl, why = shoe.build_template([q for q in c if V.P["spin0"].get(q[0])], V.bgt, V.P)
                V.sh.pop("why", None) if V.tmpl is not None else V.sh.update(why=why)
                tr = track_on(V)
                o.update({k: ex.submit(_find, tr, V.P, g, k) for k, g in c} if tr else {})
        return [{k: p for k, p in ((k, f.result()) for k, f in o.items()) if p} for o in found]


def _run(fn, jobs):
    """Kawałki filmu równolegle w osobnych procesach (model pozy liczy na jednym rdzeniu); gdy się nie da — po kolei."""
    if len(jobs) > 1:
        try:
            import multiprocessing as mpx
            with mpx.get_context("spawn").Pool(len(jobs)) as pool:
                return pool.map(fn, jobs)
        except Exception as e:
            print(f"  (równolegle się nie udało: {e}; liczę po kolei)", file=sys.stderr)
    return [fn(j) for j in jobs]


def _split(seq, n):
    n = max(1, min(n, len(seq)))
    q, r = divmod(len(seq), n)
    out, i = [], 0
    for j in range(n):
        m = q + (1 if j < r else 0)
        out.append(seq[i:i + m])
        i += m
    return [c for c in out if len(c)]


def _level(bg, x0=None, lim=10.0):
    """Przechył kamery z pionowych krawędzi tła (futryny, szafy, okna, rogi ścian). Poziomem pomiaru jest krawędź kadru, a 3° przechyłu to 3–4° tułowia i ok. 33 mm
    kolana nad pedałem — tor stopy tego nie pokaże. Piony rozchodzą się, gdy kamera patrzy w dół albo w górę, więc razem z przechyłem dopasowuję zmianę na szerokości
    kadru i czytam wartość w miejscu roweru (x0). → {roll: stopnie, + = obraz przekręcony zgodnie z zegarem, n, sup, sure} albo None. sure — krawędzie są po obu
    stronach roweru i jest ich dość; na 20 cudzych nagraniach było tak na 8, a obrót obrazu o znany kąt odczyt powtarzał do 0,5° (średnio 0,1°)."""
    import cv2, numpy as np
    try:
        L = cv2.createLineSegmentDetector().detect(bg)[0]
    except Exception:
        return None
    if L is None:
        return None
    h, w = bg.shape[:2]
    L = L.reshape(-1, 4)
    d = L[:, 2:] - L[:, :2]
    n = np.hypot(*d.T)
    a = np.degrees(np.arctan2(d[:, 0], d[:, 1]))
    a = -((a + 90) % 180 - 90)
    x = ((L[:, 0] + L[:, 2]) / 2 - (w / 2 if x0 is None else x0)) / w
    m = (np.abs(a) <= lim) & (n >= 0.08 * h)
    a, n, x = a[m], n[m], x[m]
    if len(a) < 3:
        return None
    fit = lambda c, k: n * np.exp(-0.5 * ((a - c - k * x) / 0.4) ** 2)
    _, c, k = max((float(fit(c, k).sum()) - 0.02 * abs(k), c, k) for c in np.arange(-lim, lim + 0.01, 0.1) for k in np.arange(-12, 12.1, 1.5))
    for _ in range(5):
        u = fit(c, k)
        X = np.c_[np.ones(len(x)), x]
        c, k = np.linalg.solve((X * u[:, None]).T @ X + np.diag([1e-6, 0.02 * u.sum() + 1e-6]), (X * u[:, None]).T @ a)
    i = np.abs(a - c - k * x) < 0.8
    left, right = float(n[i & (x < -0.03)].sum() / h), float(n[i & (x > 0.03)].sum() / h)
    return {"roll": round(float(c), 1), "n": int(i.sum()), "sup": round(float(n[i].sum() / h), 1), "sure": bool(i.sum() >= 4 and left >= 0.2 and right >= 0.2 and left + right >= 0.6)}


def _control(cv2, np, bg, fitc, ring, path):
    """Obrazek kontrolny suportu: tło filmu, okrąg z toru stopy i tarcza."""
    cx, cy, r = fitc
    R, K = 2.2 * r, 3
    x0, y0 = int(max(0, cx - R)), int(max(0, cy - R))
    crop = bg[y0:int(min(bg.shape[0], cy + R)), x0:int(min(bg.shape[1], cx + R))]
    if crop.size == 0:
        return
    im = cv2.cvtColor(cv2.resize(crop, None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC), cv2.COLOR_GRAY2BGR)
    T = lambda px, py: (int(round((px - x0) * K)), int(round((py - y0) * K)))
    cv2.circle(im, T(cx, cy), int(round(r * K)), (255, 200, 60), 2, cv2.LINE_AA)
    cv2.drawMarker(im, T(cx, cy), (255, 200, 60), cv2.MARKER_CROSS, 26, 2)
    if ring and ring.get("ok"):
        cv2.circle(im, T(ring["x"], ring["y"]), int(round(ring["disc"] * K)), (80, 220, 80), 2, cv2.LINE_AA)
        cv2.drawMarker(im, T(ring["x"], ring["y"]), (80, 220, 80), cv2.MARKER_CROSS, 26, 2)
    lines = ["niebieski: suport i okrag korby z toru stopy", "zielony: tarcza na tle filmu" if ring and ring.get("ok") else "tarczy nie znaleziono"]
    for k, t in enumerate(lines):
        cv2.putText(im, t, (10, 28 + 28 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 0, 0), 4, cv2.LINE_AA)
        cv2.putText(im, t, (10, 28 + 28 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 255), 1, cv2.LINE_AA)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    cv2.imwrite(path, im)


def limb_model():
    """Drugi model pozy (limbs.py) z biblioteką onnxruntime. Bez sieci albo biblioteki — None i zostają punkty MediaPipe."""
    try:
        need("onnxruntime", "onnxruntime")
        import limbs
        return limbs.ensure(cache_dir())
    except (Exception, SystemExit):
        return None


class _View:
    """Jedno spojrzenie na film: wprost albo w odbiciu lustrzanym (`flip`). Modele pozy oglądają każdą klatkę raz w obu ustawieniach, więc odbicie
    nie liczy ich drugi raz — powtarza całą resztę: but, suport, tarczę, tło, rękę i nogę. Tak samo sprawdza się w lustrze strona /fit/."""

    def __init__(self, frames, bg, size, flip, out, control):
        self.frames, self.bg, self.size, self.flip, self.out, self.control = frames, bg, size, flip, out, control
        self.sh, self.P, self.tmpl, self.ring, self.fitc, self.ik, self.mp = {"used": False}, None, None, None, None, None, None
        if bg is None:
            self.sh["why"] = "film za krótki na tło"

    def template(self, bgs, shoe_mode):
        """Przed śledzeniem: plan, okrąg z toru stopy modelu pozy i szablon buta z rzadkich klatek (tych na tło; gdy na nich nie ma buta dobrze
        odciętego od tła, _shoes spróbuje na wszystkich). → czy szukać buta na filmie."""
        import shoe
        import cv2, numpy as np
        if self.bg is None:
            return False
        w, h = self.size
        P, why = shoe.plan(self.frames, w, h)
        if P is None:
            self.sh["why"] = why
            return False
        self.P = P
        # okrąg z toru stopy modelu pozy — punkt wyjścia do szukania tarczy, gdy but zawiedzie
        ix = shoe.SIDE[P["facing"]]
        B = []
        for k, f in enumerate(self.frames):
            if f["lm"] and P["spin"].get(k):
                he, to = (np.array([f["lm"][ix[j]][0] * w, f["lm"][ix[j]][1] * h]) for j in ("heel", "toe"))
                B.append(he + 0.7 * (to - he))
        self.fitc = shoe._robust_circle(B, keep=0.25) if len(B) >= 60 else None
        if shoe_mode == "off":
            self.sh["why"] = "wyłączone (--shoe off)"
            return False
        self.bgt = shoe.prep(self.bg, P)
        self.tmpl, self.sh["why"] = shoe.build_template([(k, shoe.prep(cv2.flip(g, 1) if self.flip else g, P)) for k, g in bgs if k < len(self.frames) and self.frames[k]["lm"]], self.bgt, P)
        if self.tmpl is not None:
            del self.sh["why"]
        return True

    def fit(self, poses):
        """Po śledzeniu: oś pedału, suport i tarcza; kostka, pięta i palce z buta."""
        import shoe
        P, tmpl, sh, frames = self.P, self.tmpl, self.sh, self.frames
        F = shoe.fit(poses, tmpl, P)
        if "free" in F:  # tarcza szukana wokół suportu z buta, potem dopasowanie z poziomem z tarczy
            c0 = shoe.from_ts(P, F["free"]["bb"])
            self.fitc = (float(c0[0]), float(c0[1]), F["free"]["r"] / P["s"])
            self.ring = shoe.chainring(self.bg, *self.fitc)
            if self.ring["ok"]:
                F = shoe.fit(poses, tmpl, P, shoe.to_ts(P, (self.ring["x"], self.ring["y"])))
        sh.update(n=F.get("n", 0), template={"t": frames[tmpl["k"]]["t"], "contrast": round(tmpl["contrast"]), "iso": round(tmpl["iso"], 2), "len": round(tmpl["len"] / P["s"], 1)})
        if not F["ok"]:
            sh["why"] = F.get("why", "tor buta niepewny")
            if "rms" in F:
                sh["rms"] = round(F["rms"], 4)
            return
        ix, fitc = shoe.SIDE[P["facing"]], self.fitc
        ix4 = [ix["ankle"], ix["heel"], ix["toe"], ix["knee"]]
        self.mp = {"idx": ix4, "pts": [[f["lm"][j][:] for j in ix4] if f["lm"] else None for f in frames]}  # punkty modelu pozy sprzed poprawki
        nfix = shoe.apply(frames, poses, tmpl, F, P)
        bb = shoe.from_ts(P, F["bb"])
        sh.update(used=True, frames=nfix, rms=round(F["rms"], 4), src=F["src"], bb={"x": round(float(bb[0]), 2), "y": round(float(bb[1]), 2)},
                  r=round(F["r"] / P["s"], 2), tilt=[round(v, 1) for v in F["tilt"]], parallax=round(F.get("parallax", 0.0), 4),
                  axle=[round(v / P["s"], 2) for v in F["axle"]], free={"x": round(fitc[0], 2), "y": round(fitc[1], 2), "r": round(fitc[2], 2)})
        self.ik = (poses, P)

    def result(self, head, am, limbs_mode, used):
        """Ręka, kolano, kostka i biodro z drugiego modelu (na końcu, bo położenie kostki na bucie i kąt korby biorę z buta) i zapis."""
        import cv2, numpy as np
        w, h = self.size
        res, frames, sh = dict(head, frames=self.frames), self.frames, self.sh
        if self.bg is not None:
            self.bg.tofile(os.path.join(os.path.dirname(os.path.abspath(self.out)), "tlo.gray"))
            res["bg"] = {"file": "tlo.gray", "w": w, "h": h}
            res["level"] = _level(self.bg, self.fitc[0] if self.fitc is not None else None)
        if self.mp:
            res["mp"] = self.mp
        if self.ring is None and self.fitc is not None:
            import shoe
            self.ring = shoe.chainring(self.bg, *self.fitc)
        if self.fitc is not None:
            res["ring"] = dict(self.ring or {"ok": False}, fit={"x": self.fitc[0], "y": self.fitc[1], "r": self.fitc[2]})
            if self.control:
                _control(cv2, np, self.bg, self.fitc, self.ring, self.control)
        res["shoe"] = sh
        if am:
            import limbs
            lb = limbs.fuse(frames, am["name"], w, h, shoe=sh["used"])
        else:
            lb = {"used": False, "why": "wyłączone (--limbs off)" if limbs_mode == "off" else "drugiego modelu pozy nie udało się pobrać — punkty mniej pewne"}
        raw = {str(i): f.pop("limb") for i, f in enumerate(frames) if f.get("limb")}
        if raw:
            lb["samples"] = raw  # surowe punkty drugiego modelu: scalanie da się powtórzyć bez liczenia modeli od nowa
        res["limbs"] = lb
        if self.ik and not lb.get("legs"):  # awaryjnie: kolano z długości uda i podudzia między biodrem z modelu a kostką z buta
            import shoe
            res["kneeIK"] = shoe.knee_ik(frames, *self.ik) if used == "heavy" else {"used": False, "why": "tylko z dużym modelem pozy"}
        return res


def track(film, out, fps_arg=0.0, side=1280, model="auto", shoe_mode="on", control=None, jobs=0, limbs_mode="auto", mirror_out=None):
    """Punkty ciała na ok. 900 próbkach filmu, mediana tła, tarcza na tle oraz — gdy się da — but śledzony sztywnym szablonem
    (kostka, pięta, palce, oś pedału, suport) i kolano z długości uda i podudzia. Klatki dłuższe niż `side` są pomniejszane;
    mniejszych nie ruszam — model pozy i tak wycina sylwetkę do 256 px, więc rozdzielczość wejścia nie zmienia punktów.
    mirror_out — od razu to samo z odbicia lustrzanego filmu (do lustro.js); film czytam i modele liczę tylko raz."""
    import time
    T0 = time.time()
    cv2, cap, src_fps, n_src = open_video(film)
    cap.release()
    np = need("numpy", "numpy")
    if n_src <= 0:  # np. webm z przeglądarki: nagłówek bez długości — klatki trzeba policzyć
        n_src, src_fps = _count(film)
    dur = n_src / src_fps if n_src else 0.0
    if dur <= 2:
        sys.exit(f"Film jest za krótki ({f'{dur:.1f}'.replace(chr(46), chr(44))} s). Potrzeba co najmniej 3 pełnych obrotów w jednym chwycie, a najlepiej 10 — czyli ok. 10 s jazdy ze stałą kadencją.")
    fps = fps_arg or max(10.0, min(20.0, 900.0 / dur))
    n = int(math.floor(dur * fps))
    used, note = "full", None
    path = model_path()
    # Domyślnie duży model (od 21.12.2026): na filmie 5 stosunek uda do podudzia wychodzi z niego taki sam we wszystkich czterech chwytach
    # (0,96), a z dołączonego pływa od 0,78 do 0,96 — kolano gubi się w niskich chwytach.
    if model != "full":
        hp = heavy_model()
        if hp:
            path, used = hp, "heavy"
        else:
            note = "dużego modelu nie udało się pobrać — dołączony model, kolano mniej pewne"
    W = max(1, min(jobs or (os.cpu_count() or 1), 4, n // 100 or 1))
    am = limb_model() if limbs_mode != "off" else None
    ks2 = []
    if am:
        import limbs
        ks2 = limbs.picks(n, max(1.0, fps / 4.0))  # ok. 4 razy na sekundę: 3 na obrót, po kilku obrotach każde miejsce obrotu
    base = dict(film=film, fps=fps, src_fps=src_fps, side=side, model=path, bg_step=max(1, n // 110), limbs=am, limb_ks=ks2, mirror=bool(mirror_out))
    parts = _run(_pose_part, [dict(base, k0=c[0], k1=c[-1] + 1) for c in _split(list(range(n)), W)])
    frames, mframes, bgs, size = [], [], [], None
    for c, p in zip(_split(list(range(n)), W), parts):
        frames += p["frames"]
        mframes += p["mframes"]
        bgs += p["bg"]
        size = size or p["size"]
        if len(p["frames"]) < len(c):  # film krótszy, niż podaje nagłówek
            break
    if not size:
        sys.exit("Nie umiem odczytać klatek filmu.")
    vw, vh, w, h = size
    t_pose = time.time() - T0
    head = {"video": {"w": vw, "h": vh, "fps": round(src_fps, 2), "dur": round(dur, 2), "file": os.path.basename(film)},
            "op": {"w": w, "h": h}, "sampleFps": round(fps, 2), "model": used, "mirror": True}  # mirror: punkty to średnia z klatki i jej odbicia
    if note:
        head["modelNote"] = note
    if len(frames) < n - 2:  # plik urwany: nagłówek obiecuje więcej, niż da się przeczytać
        head["video"]["read"] = round(len(frames) / fps, 1)
    # tło: mediana klatek z całego filmu — rower stoi, zawodnik się rusza
    bg = np.median(np.stack([g for _, g in bgs]), axis=0).astype(np.uint8) if len(bgs) >= 30 else None
    views = [_View(frames, bg, (w, h), False, out, control)]
    if mirror_out:
        os.makedirs(os.path.dirname(os.path.abspath(mirror_out)), exist_ok=True)
        views.append(_View(mframes, None if bg is None else cv2.flip(bg, 1), (w, h), True, mirror_out, control and os.path.join(os.path.dirname(os.path.abspath(mirror_out)), "klatki", os.path.basename(control))))
    live = [V for V in views if V.template(bgs, shoe_mode)]
    del bgs, parts
    for V, poses in zip(live, _shoes(film, fps, src_fps, live, W) if live else []):
        if V.tmpl is not None:
            V.fit(poses)
    for V in views:
        res = V.result(head, am, limbs_mode, used)
        res["timing"] = {"pose": round(t_pose, 1), "total": round(time.time() - T0, 1), "jobs": W}
        json.dump(res, open(V.out, "w"))
        if V is views[0]:
            lb, sh = res["limbs"], res["shoe"]
            msg = f"Punkty ciała: {len(frames)} klatek ({fps:.1f} kl./s), sylwetka na {sum(1 for f in frames if f['lm'])}; model {'duży' if used == 'heavy' else 'dołączony'}"
            msg += "; " + (f"drugi model ({lb['model']}, {lb['frames']} klatek): ręka" + (", kolano i biodro z toru kolana" if lb.get("legs") else f" (noga nie: {lb.get('why', '?')})") if lb["used"] else f"drugi model pozy: nie ({lb['why']})")
            msg += f"; but: {'szablon na ' + str(sh['frames']) + ' klatkach, rozrzut toru ' + format(sh['rms'], '.3f') if sh['used'] else 'punkty z modelu pozy (' + sh.get('why', '?') + ')'}"
            if res.get("kneeIK", {}).get("used"):
                msg += "; kolano z długości uda i podudzia"
            print(msg + ".", file=sys.stderr)


BONES = [("shoulder", "elbow"), ("elbow", "wrist"), ("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"), ("heel", "toe"), ("ankle", "toe")]


def draw_frames(film, spec, outdir):
    cv2, cap, src_fps, _ = open_video(film)
    os.makedirs(outdir, exist_ok=True)
    st = [-1]
    for j in sorted(json.load(open(spec)), key=lambda j: j["t"]):
        im = _seek(cap, st, int(j["n"]) if j.get("n") is not None else int(round(j["t"] * src_fps)))
        if im is None:
            continue
        H, W = im.shape[:2]
        k = W / j["w"]  # punkty są w układzie klatki o szerokości j["w"]
        th = max(2, round(W / 400))
        P = {n: (int(round(p["x"] * k)), int(round(p["y"] * k))) for n, p in j["pts"].items()}
        c = j.get("crank")
        if c:
            cv2.circle(im, (int(round(c["cx"] * k)), int(round(c["cy"] * k))), int(round(c["r"] * k)), (255, 200, 60), th, cv2.LINE_AA)
        for a, b in BONES:
            if a in P and b in P:
                cv2.line(im, P[a], P[b], (60, 220, 255), th, cv2.LINE_AA)
        for a, b in (("saddleBack", "saddleNose"), ("stemBase", "bar"), ("bb", "pedal")):
            if a in P and b in P:
                cv2.line(im, P[a], P[b], (255, 200, 60), th, cv2.LINE_AA)
        for n, p in P.items():
            body = n in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "toe", "ear")
            cv2.circle(im, p, th * 2 + 1, (40, 40, 255) if body else (255, 160, 0), -1, cv2.LINE_AA)
        if j.get("label"):
            fs, ft = 0.3 * th, max(1, th - 1)
            (tw, tht), _ = cv2.getTextSize(j["label"], cv2.FONT_HERSHEY_SIMPLEX, fs, ft)
            cv2.rectangle(im, (0, 0), (tw + 20, tht + 20), (0, 0, 0), -1)
            cv2.putText(im, j["label"], (10, tht + 10), cv2.FONT_HERSHEY_SIMPLEX, fs, (255, 255, 255), ft, cv2.LINE_AA)
        if max(W, H) > 1280:
            s = 1280 / max(W, H)
            im = cv2.resize(im, (round(W * s), round(H * s)), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(outdir, j["file"]), im)
    cap.release()


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "track":
        o = {a[i][2:]: a[i + 1] for i in range(3, len(a) - 1, 2)}
        track(a[1], a[2], float(o.get("fps", 0)), int(o.get("side", 1280)), o.get("model", "auto"), o.get("shoe", "on"), o.get("control"), int(o.get("jobs", 0)), o.get("limbs", "auto"), o.get("mirror-out"))
    elif len(a) == 4 and a[0] == "frames":
        draw_frames(a[1], a[2], a[3])
    else:
        sys.exit(__doc__)
