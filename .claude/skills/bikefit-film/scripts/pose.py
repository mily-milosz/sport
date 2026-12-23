#!/usr/bin/env python3
"""Film → punkty ciała (MediaPipe Pose) z butem śledzonym sztywnym szablonem (shoe.py), tło filmu i tarcza na tle
oraz klatki kontrolne z naniesioną sylwetką.

  pose.py track  <film> <landmarks.json> [--fps N] [--side PIKSELE] [--model auto|full|heavy]  (auto = heavy, gdy da się go pobrać do pamięci podręcznej, inaczej full — dołączony) [--shoe on|off]
                 [--control suport.png] [--jobs N] [--limbs auto|off]  (auto = ręka, kolano, kostka i biodro z drugiego modelu, limbs.py; off = tylko MediaPipe)
  pose.py frames <film> <keyframes.json> <katalog>
  pose.py bb     <film> <cx> <cy> <r> <w> <h> <bb.json> [<suport.png>]   środek suportu z tarczy na tle filmu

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


def model_path():
    here = os.path.dirname(os.path.abspath(__file__))
    for p in (os.path.join(here, "..", "assets", "pose_landmarker_full.task"),
              os.path.join(here, "..", "..", "..", "..", "fit", "vendor", "mediapipe", "pose_landmarker_full.task")):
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
    here = os.path.dirname(os.path.abspath(__file__))
    if load(os.path.join(here, "..", "assets", "glstub", platform.machine())):
        return
    tmp = os.path.join(tempfile.gettempdir(), "bikefit-glstub")
    os.makedirs(tmp, exist_ok=True)
    try:
        syms = open(os.path.join(here, "glsyms.txt")).read().split()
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


def open_video(path):
    cv2 = need("cv2", "opencv-python-headless")
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        sys.exit("Nie umiem otworzyć filmu: " + path)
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
    """Duży model pozy (30 MB): stawia biodro i kolano spójniej niż dołączony (długości uda i podudzia stałe w obrocie), ale nie
    mieści się w paczce skilla. Pobierany raz do katalogu podręcznego; bez sieci zostaje model dołączony. → ścieżka albo None."""
    p = os.path.join(cache_dir(), "pose_landmarker_heavy.task")
    if _model_ok(p):
        return p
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


def _pose_part(a):
    """Jeden kawałek filmu: punkty ciała na próbkach k0..k1 (średnia z klatki i jej odbicia lustrzanego) i co `bg_step` próbek
    klatka w szarości (na medianę tła)."""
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
    frames, bg, st, dt, size, prev = [], [], [-1], max(1, round(1000 / a["fps"])), None, None
    A = None
    pick = set()
    if a.get("limbs"):  # ręka i noga z drugiego modelu (limbs.py), co kilka próbek, na klatce w pełnej rozdzielczości
        import limbs
        A, pick = limbs.Limbs(a["limbs"]), set(a["limb_ks"])
    from contextlib import nullcontext
    pts = lambda r: [[q.x, q.y, q.visibility if q.visibility is not None else 1.0] for q in r.pose_landmarks[0]] if r.pose_landmarks else None
    with vision.PoseLandmarker.create_from_options(opts) as pose, (vision.PoseLandmarker.create_from_options(opts) if a.get("mirror", True) else nullcontext()) as mpose:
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
            lm = pts(pose.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts))
            if mpose is not None:
                m = pts(mpose.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb[:, ::-1])), ts))
                lm = both_sides(lm, m and [[1 - m[j][0], m[j][1], m[j][2]] for j in MIRROR], prev, w, h)
            prev = lm or prev
            frames.append({"t": round(k / a["fps"], 3), "n": n, "lm": [[round(x, 5), round(y, 5), round(v, 2)] for x, y, v in lm] if lm else None})
            if A and lm and k in pick:
                near = limbs.side_of(lm)
                r = A.locate(raw, lm, near)
                if r:
                    frames[-1]["limb"] = dict(r, near=near)
            if k % a["bg_step"] == 0:
                bg.append((k, cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)))
    cap.release()
    return dict(frames=frames, bg=bg, size=size)


def _dense(film, fps, src_fps, ks, side, P):
    """Wycinki stopy (układ śledzenia) ze wszystkich próbek ks — do szukania szablonu buta, gdy rzadka próbka nie wystarczyła."""
    import shoe
    cv2, cap, _, _ = open_video(film)
    out, st = [], [-1]
    for k in ks:
        img = _seek(cap, st, int(round(k / fps * src_fps)))
        if img is None:
            break
        vh, vw = img.shape[:2]
        kw = min(1.0, side / max(vw, vh))
        w, h = round(vw * kw), round(vh * kw)
        if (w, h) != (vw, vh):
            img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
        out.append((k, shoe.prep(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), P)))
    cap.release()
    return out


def _shoe_part(a):
    """Jeden kawałek filmu: położenie buta na próbkach `ks`. Podpowiedź — stopa z modelu pozy; gdy pod nią buta nie ma
    (model zamienił nogi), druga próba pod stopą drugiej nogi."""
    import shoe
    cv2, cap, _, _ = open_video(a["film"])
    cv2.setNumThreads(1)
    P, st, out = a["plan"], [-1], {}
    tr = shoe.Tracker(a["tmpl"], a["bg"], P)
    for k in a["ks"]:
        img = _seek(cap, st, int(round(k / a["fps"] * a["src_fps"])))
        if img is None:
            break
        if (img.shape[1], img.shape[0]) != (P["w"], P["h"]):
            img = cv2.resize(img, (P["w"], P["h"]), interpolation=cv2.INTER_AREA)
        g = shoe.prep(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), P)
        p = tr.locate(g, P["hint"][k])
        if (p is None or p["score"] < shoe.MIN_SCORE) and k in P["hint2"]:
            p2 = tr.locate(g, P["hint2"][k])
            if p2 and p2["score"] >= shoe.MIN_SCORE and (p is None or p2["score"] > p["score"]):
                p = p2
        if p:
            out[k] = p
    cap.release()
    return out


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


def track(film, out, fps_arg=0.0, side=1280, model="auto", shoe_mode="on", control=None, jobs=0, limbs_mode="auto"):
    """Punkty ciała na ok. 900 próbkach filmu, mediana tła, tarcza na tle oraz — gdy się da — but śledzony sztywnym szablonem
    (kostka, pięta, palce, oś pedału, suport) i kolano z długości uda i podudzia. Klatki dłuższe niż `side` są pomniejszane;
    mniejszych nie ruszam — model pozy i tak wycina sylwetkę do 256 px, więc rozdzielczość wejścia nie zmienia punktów."""
    import time
    T0 = time.time()
    cv2, cap, src_fps, n_src = open_video(film)
    cap.release()
    np = need("numpy", "numpy")
    dur = n_src / src_fps if n_src else 0.0
    if dur <= 2:
        sys.exit("Film jest pusty albo za krótki.")
    fps = fps_arg or max(10.0, min(20.0, 900.0 / dur))
    n = int(math.floor(dur * fps))
    used, note = "full", None
    path = model_path()
    # Domyślnie (auto) duży model z kolanem z długości uda i podudzia (od 21.12.2026). Na filmie 5 stosunek uda do podudzia
    # wychodzi z niego taki sam we wszystkich czterech chwytach (0,96), a z dołączonego modelu pływa od 0,78 do 0,96 — kolano
    # z małego modelu gubi się w niskich chwytach. Kolano liczone z długości odcinków na filmiku nogi użytkownik ocenił jako
    # trafione. Kolano na dole: duży 47–49°, dołączony 42–46°. Gdy dużego modelu nie da się pobrać — dołączony, z notką.
    if model in ("heavy", "auto"):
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
    base = dict(film=film, fps=fps, src_fps=src_fps, side=side, model=path, bg_step=max(1, n // 110), limbs=am, limb_ks=ks2)
    parts = _run(_pose_part, [dict(base, k0=c[0], k1=c[-1] + 1) for c in _split(list(range(n)), W)])
    frames, bgs, size = [], [], None
    for c, p in zip(_split(list(range(n)), W), parts):
        frames += p["frames"]
        bgs += p["bg"]
        size = size or p["size"]
        if len(p["frames"]) < len(c):  # film krótszy, niż podaje nagłówek
            break
    if not size:
        sys.exit("Nie umiem odczytać klatek filmu.")
    vw, vh, w, h = size
    t_pose = time.time() - T0
    res = {"video": {"w": vw, "h": vh, "fps": round(src_fps, 2), "dur": round(dur, 2), "file": os.path.basename(film)},
           "op": {"w": w, "h": h}, "sampleFps": round(fps, 2), "frames": frames, "model": used, "mirror": True}  # mirror: punkty to średnia z klatki i jej odbicia
    if note:
        res["modelNote"] = note
    found = sum(1 for f in frames if f["lm"])
    msg = f"Punkty ciała: {len(frames)} klatek ({fps:.1f} kl./s), sylwetka na {found}; model {'duży' if used == 'heavy' else 'dołączony'}"

    # tło: mediana klatek z całego filmu — rower stoi, zawodnik się rusza
    bg = np.median(np.stack([g for _, g in bgs]), axis=0).astype(np.uint8) if len(bgs) >= 30 else None
    sh = {"used": False}
    if bg is None:
        sh["why"] = "film za krótki na tło"
    else:
        bg.tofile(os.path.join(os.path.dirname(os.path.abspath(out)), "tlo.gray"))
        res["bg"] = {"file": "tlo.gray", "w": w, "h": h}
    ring = fitc = ik = None
    if bg is not None:
        import shoe
        P, why = shoe.plan(frames, w, h)
        if P is None:
            sh["why"] = why
        else:
            # okrąg z toru stopy modelu pozy — punkt wyjścia do szukania tarczy, gdy but zawiedzie
            ix = shoe.SIDE[P["facing"]]
            B = []
            for k, f in enumerate(frames):
                if f["lm"] and P["spin"].get(k):
                    he, to = (np.array([f["lm"][ix[j]][0] * w, f["lm"][ix[j]][1] * h]) for j in ("heel", "toe"))
                    B.append(he + 0.7 * (to - he))
            fitc = shoe._robust_circle(B, keep=0.25) if len(B) >= 60 else None
            if shoe_mode == "off":
                sh["why"] = "wyłączone (--shoe off)"
            else:
                bgt = shoe.prep(bg, P)
                tmpl, why = shoe.build_template([(k, shoe.prep(g, P)) for k, g in bgs if k < len(frames) and frames[k]["lm"]], bgt, P)
                if tmpl is None:  # na rzadkich klatkach tła zabrakło buta dobrze odciętego od tła — te same progi na wszystkich próbkach
                    tmpl, why = shoe.build_template(_dense(film, fps, src_fps, [k for k, f in enumerate(frames) if f["lm"] and P["spin0"].get(k)], side, P), bgt, P)
                if tmpl is None:
                    sh["why"] = why
                else:
                    ks = [k for k, f in enumerate(frames) if f["lm"] and k in P["hint"]]
                    job = dict(film=film, fps=fps, src_fps=src_fps, plan=P, tmpl=tmpl, bg=bgt)
                    poses = {}
                    for d in _run(_shoe_part, [dict(job, ks=c) for c in _split(ks, W)]):
                        poses.update(d)
                    F = shoe.fit(poses, tmpl, P)
                    if "free" in F:  # tarcza szukana wokół suportu z buta, potem dopasowanie z poziomem z tarczy
                        c0 = shoe.from_ts(P, F["free"]["bb"])
                        fitc = (float(c0[0]), float(c0[1]), F["free"]["r"] / P["s"])
                        ring = shoe.chainring(bg, *fitc)
                        if ring["ok"]:
                            F = shoe.fit(poses, tmpl, P, shoe.to_ts(P, (ring["x"], ring["y"])))
                    sh.update(n=F.get("n", 0), template={"t": frames[tmpl["k"]]["t"], "contrast": round(tmpl["contrast"]), "iso": round(tmpl["iso"], 2), "len": round(tmpl["len"] / P["s"], 1)})
                    if not F["ok"]:
                        sh["why"] = F.get("why", "tor buta niepewny")
                        if "rms" in F:
                            sh["rms"] = round(F["rms"], 4)
                    else:
                        ix4 = [ix["ankle"], ix["heel"], ix["toe"], ix["knee"]]
                        res["mp"] = {"idx": ix4, "pts": [[f["lm"][j][:] for j in ix4] if f["lm"] else None for f in frames]}  # punkty modelu pozy sprzed poprawki
                        nfix = shoe.apply(frames, poses, tmpl, F, P)
                        bb = shoe.from_ts(P, F["bb"])
                        sh.update(used=True, frames=nfix, rms=round(F["rms"], 4), src=F["src"], bb={"x": round(float(bb[0]), 2), "y": round(float(bb[1]), 2)},
                                  r=round(F["r"] / P["s"], 2), tilt=[round(v, 1) for v in F["tilt"]], parallax=round(F.get("parallax", 0.0), 4),
                                  axle=[round(v / P["s"], 2) for v in F["axle"]], free={"x": round(fitc[0], 2), "y": round(fitc[1], 2), "r": round(fitc[2], 2)})
                        ik = (poses, P)
            if ring is None and fitc is not None:
                ring = shoe.chainring(bg, *fitc)
    if fitc is not None:
        res["ring"] = dict(ring or {"ok": False}, fit={"x": fitc[0], "y": fitc[1], "r": fitc[2]})
        if control:
            _control(cv2, np, bg, fitc, ring, control)
    res["shoe"] = sh
    # ręka, kolano, kostka i biodro z drugiego modelu — na końcu, bo położenie kostki na bucie i kąt korby biorę z buta
    if am:
        lb = limbs.fuse(frames, am["name"], w, h, shoe=sh["used"])
    else:
        lb = {"used": False, "why": "wyłączone (--limbs off)" if limbs_mode == "off" else "drugiego modelu pozy nie udało się pobrać — punkty mniej pewne"}
    raw = {str(i): f.pop("limb") for i, f in enumerate(frames) if f.get("limb")}
    if raw:
        lb["samples"] = raw  # surowe punkty drugiego modelu: scalanie da się powtórzyć bez liczenia modeli od nowa
    res["limbs"] = lb
    if ik and not lb.get("legs"):  # awaryjnie: kolano z długości uda i podudzia między biodrem z modelu a kostką z buta
        res["kneeIK"] = shoe.knee_ik(frames, *ik) if used == "heavy" else {"used": False, "why": "tylko z dużym modelem pozy"}
    msg += "; " + (f"drugi model ({lb['model']}, {lb['frames']} klatek): ręka" + (", kolano i biodro z toru kolana" if lb.get("legs") else f" (noga nie: {lb.get('why', '?')})") if lb["used"] else f"drugi model pozy: nie ({lb['why']})")
    res["timing"] = {"pose": round(t_pose, 1), "total": round(time.time() - T0, 1), "jobs": W}
    json.dump(res, open(out, "w"))
    msg += f"; but: {'szablon na ' + str(sh['frames']) + ' klatkach, rozrzut toru ' + format(sh['rms'], '.3f') if sh['used'] else 'punkty z modelu pozy (' + sh.get('why', '?') + ')'}"
    if res.get("kneeIK", {}).get("used"):
        msg += "; kolano z długości uda i podudzia"
    print(msg + ".", file=sys.stderr)


BONES = [("shoulder", "elbow"), ("elbow", "wrist"), ("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"), ("heel", "toe"), ("ankle", "toe")]


def draw_frames(film, spec, outdir):
    cv2, cap, src_fps, _ = open_video(film)
    os.makedirs(outdir, exist_ok=True)
    jobs = sorted(json.load(open(spec)), key=lambda j: j["t"])
    idx, img = -1, None
    for j in jobs:
        want = int(j["n"]) if j.get("n") is not None else int(round(j["t"] * src_fps))
        while idx < want:
            ok, f = cap.read()
            if not ok:
                break
            img, idx = f, idx + 1
        if img is None:
            continue
        im = img.copy()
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


def find_bb(film, cx, cy, r, w, h, out, control=None):
    """Środek suportu z tła filmu. Rower stoi, nogi się ruszają: mediana wielu klatek zostawia sam rower, a na nim okrągłą
    tarczę albo osłonę tarczy, współśrodkową z suportem. Szukam okręgu (transformata Hougha) w pobliżu środka toru stopy.
    Tor stopy bywa przesunięty o kilka centymetrów do tyłu: model stawia punkty stopy za blisko pięty, najmocniej z tyłu obrotu.
    cx, cy, r — okrąg z toru stopy w pikselach klatki analizy (w × h). Wynik w tych samych pikselach."""
    cv2, cap, fps, n = open_video(film)
    np = need("numpy", "numpy")
    R = 2.2 * r
    x0, y0, x1, y1 = int(max(0, cx - R)), int(max(0, cy - R)), int(min(w, cx + R)), int(min(h, cy + R))
    crops = []
    for i in np.linspace(min(n - 1, int(fps)), max(0, n - int(fps) - 1), 120).astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(i))
        ok, f = cap.read()
        if ok:
            crops.append(cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA)[y0:y1, x0:x1])
    cap.release()
    res = {"ok": False, "fit": {"x": cx, "y": cy, "r": r}}
    if len(crops) >= 30 and x1 - x0 > 10 and y1 - y0 > 10:
        med = np.median(np.stack(crops), axis=0).astype(np.uint8)
        S = 2
        g = cv2.GaussianBlur(cv2.cvtColor(cv2.resize(med, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC), cv2.COLOR_BGR2GRAY), (5, 5), 1.5)
        for p2 in (40, 32, 25, 20):  # od najpewniejszych okręgów do słabszych
            C = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1, minDist=2, param1=60, param2=p2,
                                 minRadius=int(0.3 * r * S), maxRadius=int(1.3 * r * S))
            if C is None:
                continue
            near = [(float(a) / S + x0, float(b) / S + y0, float(c) / S) for a, b, c in C[0]
                    if math.hypot(a / S + x0 - cx, b / S + y0 - cy) <= 0.8 * r]
            if near:
                x, y, rd = near[0]  # najwięcej głosów
                res.update(ok=True, x=x, y=y, disc=rd, votes=p2, shift={"x": x - cx, "y": y - cy})
                break
        if control:
            K = 3
            im = cv2.resize(med, None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC)
            T = lambda px, py: (int(round((px - x0) * K)), int(round((py - y0) * K)))
            cv2.circle(im, T(cx, cy), int(round(r * K)), (255, 200, 60), 2, cv2.LINE_AA)
            cv2.drawMarker(im, T(cx, cy), (255, 200, 60), cv2.MARKER_CROSS, 26, 2)
            if res["ok"]:
                cv2.circle(im, T(res["x"], res["y"]), int(round(res["disc"] * K)), (80, 220, 80), 2, cv2.LINE_AA)
                cv2.circle(im, T(res["x"], res["y"]), int(round(r * K)), (80, 220, 80), 2, cv2.LINE_AA)
                cv2.drawMarker(im, T(res["x"], res["y"]), (80, 220, 80), cv2.MARKER_CROSS, 26, 2)
            lines = ["niebieski: okrag z toru stopy", "zielony: tarcza i suport z tla" if res["ok"] else "tarczy nie znaleziono"]
            for k, t in enumerate(lines):
                cv2.putText(im, t, (10, 28 + 28 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (0, 0, 0), 4, cv2.LINE_AA)
                cv2.putText(im, t, (10, 28 + 28 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (255, 255, 255), 1, cv2.LINE_AA)
            cv2.imwrite(control, im)
    json.dump(res, open(out, "w"))


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == "track":
        o = {a[i][2:]: a[i + 1] for i in range(3, len(a) - 1, 2)}
        track(a[1], a[2], float(o.get("fps", 0)), int(o.get("side", 1280)), o.get("model", "auto"), o.get("shoe", "on"), o.get("control"), int(o.get("jobs", 0)), o.get("limbs", "auto"))
    elif len(a) == 4 and a[0] == "frames":
        draw_frames(a[1], a[2], a[3])
    elif len(a) in (8, 9) and a[0] == "bb":
        find_bb(a[1], float(a[2]), float(a[3]), float(a[4]), int(a[5]), int(a[6]), a[7], a[8] if len(a) == 9 else None)
    else:
        sys.exit(__doc__)
