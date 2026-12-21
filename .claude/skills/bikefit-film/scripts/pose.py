#!/usr/bin/env python3
"""Film → punkty ciała (MediaPipe Pose, ten sam model co strona /fit/) oraz klatki kontrolne z naniesioną sylwetką.

  pose.py track  <film> <landmarks.json> [--fps N] [--side PIKSELE]
  pose.py frames <film> <keyframes.json> <katalog>
  pose.py bb     <film> <cx> <cy> <r> <w> <h> <bb.json> [<suport.png>]   środek suportu z tarczy na tle filmu

Próbkowanie jak na stronie: ok. 900 klatek na film (10–20 kl./s), dłuższy bok klatki 720 px.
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


def open_video(path):
    cv2 = need("cv2", "opencv-python-headless")
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        sys.exit("Nie umiem otworzyć filmu: " + path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if not (fps > 1 and fps < 1000):
        fps = 30.0
    return cv2, cap, fps, n


def track(film, out, fps_arg=0.0, side=720):
    cv2, cap, src_fps, n_src = open_video(film)
    ensure_gl()
    mp = need("mediapipe", "mediapipe")
    from mediapipe.tasks import python as mpp
    from mediapipe.tasks.python import vision
    dur = n_src / src_fps if n_src else 0.0
    if dur <= 2:
        sys.exit("Film jest pusty albo za krótki.")
    fps = fps_arg or max(10.0, min(20.0, 900.0 / dur))
    n = int(math.floor(dur * fps))
    opts = vision.PoseLandmarkerOptions(
        base_options=mpp.BaseOptions(model_asset_path=model_path()), running_mode=vision.RunningMode.VIDEO, num_poses=1,
        min_pose_detection_confidence=0.3, min_pose_presence_confidence=0.3, min_tracking_confidence=0.3)
    frames, w, h, vw, vh, idx, ts, dt = [], 0, 0, 0, 0, -1, 0, max(1, round(1000 / fps))
    img = None
    with vision.PoseLandmarker.create_from_options(opts) as pose:
        for k in range(n):
            want = int(round(k / fps * src_fps))  # klatka źródła najbliższa chwili k/fps
            while idx < want:
                ok, f = cap.read()
                if not ok:
                    break
                img, idx = f, idx + 1
            if img is None or idx < want:
                break
            if not w:
                vh, vw = img.shape[:2]
                kw = min(1.0, side / max(vw, vh))
                w, h = round(vw * kw), round(vh * kw)
            small = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA) if (w, h) != (vw, vh) else img
            ts += dt
            res = pose.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB)), ts)
            lm = res.pose_landmarks[0] if res.pose_landmarks else None
            frames.append({"t": round(k / fps, 3), "lm": [[round(q.x, 4), round(q.y, 4), round(q.visibility if q.visibility is not None else 1.0, 2)] for q in lm] if lm else None})
            if k and k % max(1, n // 5) == 0:
                print(f"  punkty ciała: {round(100 * k / n)}%", file=sys.stderr)
    cap.release()
    json.dump({"video": {"w": vw, "h": vh, "fps": round(src_fps, 2), "dur": round(dur, 2), "file": os.path.basename(film)},
               "op": {"w": w, "h": h}, "sampleFps": round(fps, 2), "frames": frames}, open(out, "w"))
    print(f"Punkty ciała: {len(frames)} klatek ({fps:.1f} kl./s), sylwetka na {sum(1 for f in frames if f['lm'])}.", file=sys.stderr)


BONES = [("shoulder", "elbow"), ("elbow", "wrist"), ("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"), ("heel", "toe"), ("ankle", "toe")]


def draw_frames(film, spec, outdir):
    cv2, cap, src_fps, _ = open_video(film)
    os.makedirs(outdir, exist_ok=True)
    jobs = sorted(json.load(open(spec)), key=lambda j: j["t"])
    idx, img = -1, None
    for j in jobs:
        want = int(round(j["t"] * src_fps))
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
        track(a[1], a[2], float(o.get("fps", 0)), int(o.get("side", 720)))
    elif len(a) == 4 and a[0] == "frames":
        draw_frames(a[1], a[2], a[3])
    elif len(a) in (8, 9) and a[0] == "bb":
        find_bb(a[1], float(a[2]), float(a[3]), float(a[4]), int(a[5]), int(a[6]), a[7], a[8] if len(a) == 9 else None)
    else:
        sys.exit(__doc__)
