#!/usr/bin/env python3
"""Łokieć, nadgarstek, kolano, kostka i biodro z drugiego modelu pozy — RTMPose (MMPose, licencja Apache-2.0), od 23.12.2026.

Pytanie właściciela: „czy biodro, bark i nadgarstek/łokieć są wykrywane tak dobrze jak stopa i kolano — chyba nie”. Sprawdzone „w ciemno”: każdy
punkt wskazywali niezależnie różni oceniający, jedni na obrazie zwykłym, drudzy na jego odbiciu lustrzanym, nie znając wyniku silnika — przed zmianą
na 15 klatkach filmu 4 i 11 zdjęciach, po niej na 16 klatkach filmów 4, 5 i 7 i 15 zdjęciach. Oceniali agenci AI, nie ludzie. Średni
(największy) błąd w mm:

    punkt        dotąd, film   dotąd, zdjęcia   teraz, film   teraz, zdjęcia
    łokieć        13 (21)        21 (29)          8 (15)         7 (11)
    nadgarstek    18 (28)        13 (18)          5 (9)          7 (12)
    kolano        17 (26)        21 (37)          7 (13)         7 (14)    (pierwsi dwaj wskazywali je 1–2 cm niżej niż ośmiu następnych)
    kostka        23 (28)        24 (52)          9 (14)         9 (19)
    biodro        24 (35)        25 (39)          6 (20)        12 (18)    (pod spodenkami — nikt nie widzi go dokładnie)

Dlatego: ręka, kolano i kostka idą z RTMPose, a biodro liczę z toru kolana. Udo jest sztywne, więc staw biodrowy to miejsce, od którego
kolano jest w całym obrocie tak samo daleko. Model pozy przesuwał biodro o 2–4 cm zależnie od chwytu i położenia nogi — stąd kolano na
dole 37°, 41°, 45° i 42° w czterech chwytach tego samego filmu przy tym samym siodle.

Model ogląda całą sylwetkę w kolorach RGB, wprost i w odbiciu lustrzanym; do wyniku idzie średnia.
"""
import math, os, sys, zipfile

MEAN, STD = (123.675, 116.28, 103.53), (58.395, 57.12, 57.375)
# (nazwa, adres, najmniejszy sensowny plik). Pierwszy dokładniejszy (113 MB), drugi ten sam co na stronie /fit/ (14 MB); wejście 288×384.
SOURCES = [
    ("rtmpose-l", "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/rtmpose-l_simcc-body7_pt-body7-halpe26_700e-384x288-734182ce_20230605.zip", 90e6),
    ("rtmpose-m", "https://raw.githubusercontent.com/mily-milosz/sport/HEAD/fit/vendor/rtmpose/rtmpose-m-384.onnx", 12e6),
]
SIZE = (288, 384)
JOINT = {"shoulder": (5, 6), "elbow": (7, 8), "wrist": (9, 10), "hip": (11, 12), "knee": (13, 14), "ankle": (15, 16), "heel": (24, 25), "toe": (20, 21)}   # numery w RTMPose: lewy, prawy
MP = {"shoulder": (11, 12), "elbow": (13, 14), "wrist": (15, 16), "hip": (23, 24), "knee": (25, 26), "ankle": (27, 28), "heel": (29, 30), "toe": (31, 32)}  # w MediaPipe
FAR = 0.025             # tyle (ułamek dłuższego boku kadru) mogą się różnić punkty wprost i z odbicia; więcej = model zgaduje
# Biodro z toru kolana — wszystko w ułamkach długości podudzia (ok. 420 mm), żeby nie zależało od skali:
THIGH = 0.98            # udo (staw biodrowy – oś kolana) do podudzia (oś kolana – kostka boczna): de Leva 0,97, Winter 1,00
S_THIGH, S_KNEE, S_MODEL = 0.04, 0.012, 0.036   # niepewność tej proporcji, położenia kolana (5 mm) i biodra z modeli pozy (15 mm)
# Kostka: model wskazuje środek stawu skokowego, a kąty mierzy się od kostki bocznej — ta leży bliżej pięty i ciut niżej (osiem ocen w ciemno
# na filmach, w ułamkach długości buta; średnio 4 i 2 mm)
ANKLE = (-0.015, -0.006)
# Ręka: dokładniejszy model stawia łokieć bliżej zgięcia niż nadkłykieć boczny (oś stawu), a oba nadgarstek na końcu przedramienia zamiast w
# zgięciu przy dłoni. Poprawka (łokieć na zewnątrz zgięcia, nadgarstek w stronę dłoni) w ułamkach przedramienia, z dwóch niezależnych par ocen
# w ciemno: na filmach 9 i 5 mm, na zdjęciach (mniejszy model) 0 i 9 mm. Bez niej łokieć na filmie wychodził o 3–5° za prosty.
ARM = {"rtmpose-l": (0.035, 0.018), "rtmpose-m": (0.0, 0.034)}
# But z drugiego modelu, gdy nie da się go śledzić szablonem: pięta to kość piętowa, palce — czubek dużego palca, więc leżą w bucie, nie na podeszwie.
# Gdzie wypadają na długości buta (od tylnego dolnego rogu podeszwy do czubka) i nad podeszwą — tak samo jak geom.js: SOLE_RT; joint — kostka
# według modelu, ankle — kostka boczna, axle — oś pedału; SOLE_LEG — długość buta do długości nogi
SOLE = {"heel": (0.126, 0.131), "toe": (0.903, 0.062), "joint": (0.278, 0.329), "ankle": (0.250, 0.320), "axle": (0.645, -0.099)}
SOLE_LEG = 0.36
ROCK = 0.012            # kołysanie miednicy: bliższe biodro o 5 mm wyżej przy pedale u góry, o 5 mm niżej na dole


def _download(url, dst, min_size, limit=180):
    import time, urllib.request
    tmp = f"{dst}.{os.getpid()}.part"
    try:
        t0 = time.time()
        with urllib.request.urlopen(url, timeout=15) as r, open(tmp, "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
                if time.time() - t0 > limit:
                    raise TimeoutError()
        if url.endswith(".zip"):
            with zipfile.ZipFile(tmp) as z:
                name = next(n for n in z.namelist() if n.endswith(".onnx"))
                with z.open(name) as s, open(tmp + "x", "wb") as f:
                    while True:
                        b = s.read(1 << 20)
                        if not b:
                            break
                        f.write(b)
            os.replace(tmp + "x", tmp)
        if os.path.getsize(tmp) >= min_size:
            os.replace(tmp, dst)
            return True
    except Exception:
        pass
    finally:
        for p in (tmp, tmp + "x"):
            if os.path.exists(p):
                os.remove(p)
    return False


HERE = os.path.dirname(os.path.abspath(__file__))
LOCAL = {"rtmpose-m": "rtmpose-m-384.onnx"}  # mniejszy model leży w repozytorium obok strony: bez sieci nie trzeba z niego rezygnować
RETRY = 1200  # s: po nieudanym pobraniu tyle nie próbuję znowu — krótko, żeby „policz jeszcze raz przy lepszej sieci” działało w tej samej rozmowie


def ensure(cache):
    """Plik modelu z katalogu podręcznego albo z sieci. → {name, path} albo None (wtedy zostają punkty MediaPipe). Gdy dokładniejszego nie udało
    się pobrać, liczy mniejszy, a po dokładniejszy skrypt wraca po 20 minutach — raz pobrany mniejszy nie zostaje na zawsze."""
    import time
    for name, url, mn in SOURCES:
        p, failed = os.path.join(cache, name + ".onnx"), os.path.join(cache, name + ".brak")
        near = [os.path.join(HERE, "..", "..", "..", "..", "fit", "vendor", "rtmpose", LOCAL[name]), os.path.join(cache, "sport", "fit", "vendor", "rtmpose", LOCAL[name])] if name in LOCAL else []
        for q in [p] + near:
            if os.path.exists(q) and os.path.getsize(q) >= mn:
                return {"name": name, "path": os.path.abspath(q)}
        if name != SOURCES[-1][0] and os.path.exists(failed) and time.time() - os.path.getmtime(failed) < RETRY:
            continue
        os.makedirs(cache, exist_ok=True)
        print(f"Pobieram drugi model pozy ({name}, jednorazowo)…", file=sys.stderr)
        if _download(url, p, mn):
            return {"name": name, "path": p}
        open(failed, "w").close()
    return None


def picks(n, step):
    """Numery próbek dla drugiego modelu: co `step`, ale nierówno — równy odstęp trafiałby przy niektórych kadencjach wciąż w te same
    miejsca obrotu."""
    return sorted({min(n - 1, max(0, int(round(i * step + 0.35 * step * math.sin(2.4 * i))))) for i in range(int(math.ceil(n / step)))})


class Limbs:
    def __init__(self, model, threads=1):
        import numpy as np, onnxruntime as ort
        o = ort.SessionOptions()
        o.intra_op_num_threads, o.log_severity_level = threads, 3
        self.s, self.np = ort.InferenceSession(model["path"], o, providers=["CPUExecutionProvider"]), np
        self.inp = self.s.get_inputs()[0].name

    def locate(self, img, lm, near):
        """img — klatka BGR w pełnej rozdzielczości, lm — punkty MediaPipe (ułamki kadru), near — bliższa strona ciała: 0 lewa, 1 prawa.
        → {staw: [x, y, różnica wprost–odbicie]} w ułamkach kadru (różnica: ułamek dłuższego boku) albo None."""
        import cv2
        np, (w, h) = self.np, SIZE
        H, W = img.shape[:2]
        P = np.array([[q[0] * W, q[1] * H] for q in lm], np.float32)
        a, b = P.min(0), P.max(0)
        d = b - a
        if d.min() < 20:
            return None
        x0, y0, x1, y1 = a[0] - 0.10 * d[0], a[1] - 0.06 * d[1], b[0] + 0.10 * d[0], b[1] + 0.04 * d[1]
        bw, bh = (x1 - x0) * 1.25, (y1 - y0) * 1.25
        if bw > bh * w / h:
            bh = bw * h / w
        else:
            bw = bh * w / h
        k, ox, oy = w / bw, (x0 + x1) / 2 - bw / 2, (y0 + y1) / 2 - bh / 2
        src, sx, sy = img, 1.0, 1.0
        if k < 0.75:  # zmniejszenie z uśrednianiem — samo wycięcie gubiło cienkie krawędzie
            src = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
            sx, sy = src.shape[1] / W, src.shape[0] / H
        # położenie piksela to jego środek, nie róg (+0,5 tu i przy odczycie); bez tego wszystkie punkty leżały o pół piksela wycinka (2 mm) za bardzo
        # w lewo i w górę, więc na odbitym filmie po drugiej stronie stawu — stąd było 0,3–0,9° różnicy między filmem a odbiciem (audyt 23.12)
        c = cv2.warpAffine(src, np.array([[k / sx, 0, (0.5 / sx - ox) * k - 0.5], [0, k / sy, (0.5 / sy - oy) * k - 0.5]], np.float32), (w, h), flags=cv2.INTER_LINEAR)[:, :, ::-1]
        t = ((c.astype(np.float32) - np.array(MEAN, np.float32)) / np.array(STD, np.float32)).transpose(2, 0, 1)
        X, Y = self.s.run(None, {self.inp: np.stack([t, t[:, :, ::-1]]).astype(np.float32)})
        out, m = {}, max(W, H)
        for n, lr in JOINT.items():
            i, j = lr[near], lr[1 - near]
            p = np.array([X[0, i].argmax() / 2, Y[0, i].argmax() / 2])
            q = np.array([w - 1 - X[1, j].argmax() / 2, Y[1, j].argmax() / 2])
            z = ((p + q) / 2 + 0.5) / k + [ox, oy]
            out[n] = [round(float(z[0] / W), 5), round(float(z[1] / H), 5), round(float(np.hypot(*(p - q)) / k / m), 5)]
        return out


def side_of(lm):
    """Bliższa strona ciała: jadący w prawo pokazuje prawy bok (1), w lewo — lewy (0)."""
    return 1 if lm[15][0] + lm[16][0] > lm[23][0] + lm[24][0] else 0


def hip_from_knee(K, ph, M, shank, w=None, facing=1):
    """Biodro z toru kolana. K — kolano na próbkach [n, 2], ph — położenie pedału w radianach (0 u góry), M — biodro według modeli pozy
    (średnia), shank — długość podudzia, w — wagi próbek; piksele, y w dół. Szukam środka H i długości uda L, dla których odległość
    kolana od H (z kołysaniem miednicy) jest stała; proporcja uda do podudzia i biodro z modeli tylko pomagają wzdłuż uda, bo łuk
    40–50° słabo określa promień. → {x, y, thigh, rms, span — ile stopni obraca się udo} albo None."""
    import numpy as np
    K, ph, M = np.asarray(K, float), np.asarray(ph, float), np.asarray(M, float)
    w = np.ones(len(K)) if w is None else np.asarray(w, float)
    if len(K) < 3 or shank <= 0 or w.sum() <= 0:
        return None
    off = np.stack([np.zeros(len(K)), -ROCK * shank * np.cos(ph)], 1)
    n_eff = min(4.0, w.sum() ** 2 / (w ** 2).sum())
    v = np.array([M[0], M[1], THIGH * shank])
    base = w / w.sum() * n_eff
    for it in range(12):
        D = K - off - v[:2]
        d = np.hypot(*D.T)
        r = (d - v[2]) / (S_KNEE * shank)
        ww = base * np.minimum(1.0, 2.0 / np.maximum(1e-9, np.abs(r)))   # pojedyncza zła próbka nie przeciąga wyniku
        J = np.column_stack([-D[:, 0] / d, -D[:, 1] / d, -np.ones(len(K))]) / (S_KNEE * shank)
        A = J.T @ (J * ww[:, None]) + np.diag([1 / (S_MODEL * shank) ** 2] * 2 + [1 / (S_THIGH * shank) ** 2])
        g = J.T @ (ww * r) + np.array([(v[0] - M[0]) / (S_MODEL * shank) ** 2, (v[1] - M[1]) / (S_MODEL * shank) ** 2, (v[2] - THIGH * shank) / (S_THIGH * shank) ** 2])
        dv = np.linalg.solve(A, -g)
        v = v + dv
        if np.abs(dv).max() < 0.01:
            break
    D = K - off - v[:2]
    a = np.degrees(np.unwrap(np.sort(np.arctan2(D[:, 1], D[:, 0] * facing))))
    return {"x": float(v[0]), "y": float(v[1]), "thigh": float(v[2]), "rms": float(np.sqrt((base * (np.hypot(*D.T) - v[2]) ** 2).sum() / base.sum())), "span": float(a[-1] - a[0])}


def _harm(ph, m=5):
    import numpy as np
    return np.column_stack([np.ones(len(ph))] + [f(h * ph) for h in range(1, m + 1) for f in (np.cos, np.sin)])


def _path(ts, ps, V, ws, t, sigma):
    """Gładki tor punktu w obrocie (pięć harmonicznych kąta — tyle dało najmniejszy błąd na próbkach pominiętych: 3–4 px) z próbek bliskich w czasie. → funkcja kąta, rozrzut próbek wokół toru."""
    import numpy as np
    w = ws * np.exp(-0.5 * ((ts - t) / sigma) ** 2)
    ok = w > 1e-3
    if ok.sum() < 16:
        return None
    X, Y, w = _harm(ps[ok]), V[ok], w[ok]
    u = np.ones(len(w))
    for _ in range(6):
        a = w * u
        C = np.linalg.solve((X * a[:, None]).T @ X + 1e-3 * a.sum() * np.diag([0] + [1] * (X.shape[1] - 1)), (X * a[:, None]).T @ Y)
        e = np.hypot(*(Y - X @ C).T)
        s = max(0.5, 1.4826 * np.median(e))
        u = np.minimum(1.0, 1.5 * s / np.maximum(1e-9, e))
    return C, float(np.sqrt((w * u * e ** 2).sum() / (w * u).sum()))


def _centre(T, A, ok):
    """Środek, wokół którego krąży kostka (rower stoi, więc jeden na cały film). Tylko z chwil, gdy noga kręci: w oknie jednego–dwóch
    obrotów kostka przebywa wtedy zawsze ten sam zakres; wsiadanie, zsiadanie i postój mają inny. → środek, chwile z kręceniem."""
    import numpy as np
    k = np.where(ok)[0]
    if len(k) < 60:
        return None, None
    at, mid, rng = [], [], []
    for t in np.arange(T[k[0]], T[k[-1]], 0.5):
        q = A[k[np.abs(T[k] - t) <= 0.9]]
        if len(q) >= 12:
            lo, hi = q.min(0), q.max(0)
            at.append(t)
            mid.append((lo + hi) / 2)
            rng.append(hi - lo)
    if len(mid) < 6:
        return None, None
    mid, rng = np.array(mid), np.array(rng)
    m = np.median(rng, axis=0)
    g = np.all(np.abs(rng - m) <= 0.2 * m, axis=1)
    return (np.median(mid[g], axis=0), np.array(at)[g]) if g.sum() >= 5 else (None, None)


def sole(heel, toe, ankle, leg, facing):
    """But z punktów drugiego modelu na jednej klatce → pięta i czubek podeszwy, kostka boczna, oś pedału (jak geom.js: soleRt) albo None."""
    import numpy as np
    P, K = np.array([heel, toe, ankle], float), np.array([facing, -1.0])
    Q = np.array([SOLE["heel"], SOLE["toe"], SOLE["joint"]]) * K
    mp, mt = P.mean(0), Q.mean(0)
    a, b = Q - mt, P - mp
    c, s, q = float((a * b).sum()), float((a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum()), float((a ** 2).sum())
    n = math.hypot(c, s)
    if n <= 0:
        return None
    c, s, L = c / n, s / n, (n / q + SOLE_LEG * leg) / 2 if leg > 0 else n / q
    R = np.array([[c, -s], [s, c]]) * L
    return [mp + R @ (np.array(t) * K - mt) for t in ((0.0, 0.0), (1.0, 0.0), SOLE["ankle"], SOLE["axle"])]


def _circle(Q):
    """Okrąg przez punkty, odporny na pojedyncze złe. → x, y, promień, rozrzut (ułamek promienia)."""
    import numpy as np
    u = np.ones(len(Q))
    for _ in range(12):
        X = np.column_stack([2 * Q, np.ones(len(Q))])
        a = np.linalg.lstsq(X * u[:, None], (Q ** 2).sum(1) * u, rcond=None)[0]
        r = math.sqrt(max(1e-9, a[2] + a[0] ** 2 + a[1] ** 2))
        e = np.hypot(*(Q - a[:2]).T) - r
        sc = max(0.5, 1.4826 * float(np.median(np.abs(e))))
        u = np.sqrt(np.minimum(1.0, 1.5 * sc / np.maximum(1e-9, np.abs(e))))
    return float(a[0]), float(a[1]), r, float(sc / r)


def fuse(frames, model, w, h, shoe=False, sigma=3.5):
    """Wstawia do punktów ciała (bliższa strona) łokieć, nadgarstek, kolano, kostkę i biodro. frames[k]["limb"] — wynik Limbs.locate na
    wybranych próbkach, shoe — kostka, pięta i palce są już z buta śledzonego szablonem (shoe.py); gdy nie, całą stopę daje drugi model.
    → opis do landmarks.json."""
    import numpy as np
    S = [k for k, f in enumerate(frames) if f.get("limb") and f["lm"]]
    if len(S) < 20:
        return {"used": False, "why": "za mało klatek z drugiego modelu"}
    near = 1 if sum(frames[k]["limb"]["near"] for k in S) * 2 >= len(S) else 0
    facing, wh, big, N = 1 if near else -1, np.array([w, h], float), max(w, h), len(frames)
    S = [k for k in S if frames[k]["limb"]["near"] == near]
    names = {"elbow": "łokieć", "wrist": "nadgarstek", "knee": "kolano", "ankle": "kostka", "hip": "biodro"}
    good = {n: [k for k in S if n in frames[k]["limb"] and frames[k]["limb"][n][2] <= FAR] for n in JOINT}
    for n in ("elbow", "wrist", "knee", "ankle"):
        if len(good[n]) < 0.5 * len(S):
            return {"used": False, "why": f"{names[n]} wychodzi inaczej wprost i w odbiciu"}
    T = np.array([f["t"] for f in frames], float)
    lm = lambda k, n: np.array(frames[k]["lm"][MP[n][near]][:2], float) * wh
    rt = lambda k, n: np.array(frames[k]["limb"][n][:2], float) * wh
    idx = [MP[n][near] for n in ("elbow", "wrist", "knee", "ankle", "hip", "heel", "toe")]
    old = [[list(f["lm"][j]) for j in idx] if f["lm"] else None for f in frames]
    info = {"used": True, "model": model, "frames": len(S), "side": "right" if near else "left", "votes": sum(1 for k in S if frames[k]["limb"].get("vote")),
            "mirror": {n: round(float(np.median([frames[k]["limb"][n][2] for k in S])) * big, 1) for n in names}, "mp": {"idx": idx, "pts": old}}
    put = lambda k, n, p, v=None: frames[k]["lm"].__setitem__(MP[n][near], [round(float(p[0]) / w, 5), round(float(p[1]) / h, 5), v if v is not None else max(frames[k]["lm"][MP[n][near]][2], 0.9)])

    # ręka: na kierownicy prawie stoi — prosta między próbkami. Gdy między próbkami wyraźnie się przesunęła (zmiana chwytu), drogę daje
    # MediaPipe, a próbki jego poprawkę. Próbka, która odskakuje od obu zgodnych sąsiadek, odpada.
    out_, fwd_ = ARM.get(model, (0.0, 0.0))

    def arm(k, n):  # punkt z drugiego modelu przesunięty na oś stawu (ARM)
        E, Wr = rt(k, "elbow"), rt(k, "wrist")
        if n == "wrist":
            return Wr + fwd_ * (Wr - E)
        d = Wr - np.array(frames[k]["lm"][11 + near][:2], float) * wh  # bark → nadgarstek; w prawo od niego (patrząc w stronę jazdy) — za łokieć i w dół
        return E + out_ * np.hypot(*(Wr - E)) * np.array([-d[1], d[0]]) * facing / max(1e-9, np.hypot(*d))

    for n in ("elbow", "wrist"):
        g = [k for k in good[n] if "elbow" in frames[k]["limb"] and "wrist" in frames[k]["limb"]]
        q = np.array([arm(k, n) for k in g])
        far = 0.05 * float(np.median(np.hypot(*(np.array([lm(k, "hip") for k in g]) - np.array([lm(k, "knee") for k in g])).T)))  # ok. 2 cm
        keep = [i for i in range(len(g)) if not (0 < i < len(g) - 1 and np.hypot(*(q[i - 1] - q[i + 1])) < far and np.hypot(*(q[i] - (q[i - 1] + q[i + 1]) / 2)) > far)]
        g, q = [g[i] for i in keep], q[keep]
        o = q - np.array([lm(k, n) for k in g])
        mpts = {k: lm(k, n) for k, f in enumerate(frames) if f["lm"]}
        for k, v in mpts.items():
            i = int(np.clip(np.searchsorted(g, k, side="right") - 1, 0, len(g) - 1))
            j = min(i + 1, len(g) - 1)
            z = 0.0 if j == i else float(np.clip((T[k] - T[g[i]]) / (T[g[j]] - T[g[i]]), 0, 1))
            put(k, n, q[i] * (1 - z) + q[j] * z if np.hypot(*(q[j] - q[i])) <= far else v + o[i] * (1 - z) + o[j] * z)

    # kostka: na bucie stoi zawsze w tym samym miejscu (staw skokowy), więc biorę jej położenie względem linii pięta–palce z całego filmu
    seen = lambda k: frames[k]["lm"] and min(frames[k]["lm"][MP[n][near]][2] for n in ("heel", "toe", "ankle")) >= 0.2
    if shoe:
        uv = []
        for k in good["ankle"]:
            if seen(k):
                he, to = lm(k, "heel"), lm(k, "toe")
                u, L = to - he, np.hypot(*(to - he))
                if L > 1:
                    u, a = u / L, rt(k, "ankle") - he
                    uv.append(((a @ u) / L, (a @ np.array([u[1], -u[0]])) * facing / L))
        if len(uv) >= 20:
            uv = np.array(uv)
            c = np.median(uv, axis=0) + np.array(ANKLE)
            info["ankle"] = {"along": round(float(c[0]), 3), "up": round(float(c[1]), 3), "sd": [round(float(1.4826 * np.median(np.abs(uv[:, i] - np.median(uv[:, i])))), 3) for i in (0, 1)]}
            for k, f in enumerate(frames):
                if f["lm"] and seen(k):
                    he, to = lm(k, "heel"), lm(k, "toe")
                    u, L = to - he, np.hypot(*(to - he))
                    if L > 1:
                        u = u / L
                        put(k, "ankle", he + c[0] * L * u + c[1] * L * facing * np.array([u[1], -u[0]]), frames[k]["lm"][MP["ankle"][near]][2])

    # położenie w obrocie: kostka krąży wokół stałego środka (suport stoi), kąt 0 — u góry, rośnie do przodu
    A = np.full((N, 2), np.nan)
    for k, f in enumerate(frames):
        if f["lm"] and (not shoe or seen(k)):
            A[k] = lm(k, "ankle")
    grid = np.arange(T[0], T[-1] + 1.0, 1.0)

    def angle_of(A):
        ok = np.isfinite(A[:, 0])
        c, turns = _centre(T, A, ok)
        return (None, None) if c is None else (np.where(ok, np.arctan2((np.where(ok, A[:, 0], 0) - c[0]) * facing, c[1] - np.where(ok, A[:, 1], 0)), np.nan), turns)

    ph, turns = angle_of(A)
    if ph is None:
        return dict(info, legs=False, why="za mało klatek z kręcącą się nogą")

    def series(n):  # punkt z MediaPipe na każdej klatce, średnia z trzech sąsiednich
        M = np.full((N, 2), np.nan)
        for k, f in enumerate(frames):
            js = [j for j in (k - 1, k, k + 1) if f["lm"] and 0 <= j < N and frames[j]["lm"] and abs(T[j] - T[k]) < 0.15]
            if js:
                M[k] = np.mean([lm(j, n) for j in js], axis=0)
        return M

    def spot(gx, t):  # dwa sąsiednie okna i waga drugiego; None — poza jazdą albo w środku długiej przerwy w pedałowaniu
        if not gx[0] - 1.5 <= t <= gx[-1] + 1.5:
            return None
        i = int(np.clip(np.searchsorted(gx, t) - 1, 0, len(gx) - 1))
        j = min(i + 1, len(gx) - 1)
        if gx[j] - gx[i] > 3.5 and min(t - gx[i], gx[j] - t) > 1.5:
            return None
        return i, j, 0.0 if j == i else float(np.clip((t - gx[i]) / (gx[j] - gx[i]), 0, 1))

    def follow(ks, V, M, unit):
        """Punkt nogi na każdej klatce. V — drugi model na próbkach ks, M — ten sam punkt z MediaPipe na wszystkich klatkach, unit — długość
        podudzia. Dwa sposoby naraz:
        1. tor z drugiego modelu w funkcji kąta korby (okno kilku obrotów) i wygładzone odchyłki próbek z najbliższej pół sekundy — bo gdy
           zawodnik na chwilę usiądzie inaczej, kolano idzie obok toru (film 4, początek jazdy na klamkach: 3 cm);
        2. MediaPipe klatka po klatce — widzi każdy ruch, ale stawia punkt obok stawu, w każdym miejscu obrotu inaczej — z poprawką: różnica
           obu modeli też idzie po torze.
        Wagi według tego, jak każdy sposób trafiał w próbki pominięte przy liczeniu (kolano, filmy 4, 5 i 7: średni błąd 6,8 → 4,7,
        5,0 → 4,4 i 3,5 → 3,0 px)."""
        ts, ps = T[ks], ph[ks]
        Y, one = (V, V - M[ks]), np.ones(len(ks))
        P = [[_path(ts, ps, y, one, t, sigma) for y in Y] if np.abs(turns - t).min() <= 1.0 else [None, None] for t in grid]
        has = [i for i in range(len(grid)) if P[i][0] is not None and P[i][1] is not None]
        if len(has) < 3:
            return None, None
        gx = grid[has]

        def path(j, q, p):
            B = _harm(np.array([p]))
            return (B @ P[has[q[0]]][j][0])[0] * (1 - q[2]) + (B @ P[has[q[1]]][j][0])[0] * q[2]

        cap = lambda e, m: e * min(1.0, m / max(1e-9, float(np.hypot(*e))))
        dev, err, on = np.zeros((2, len(ts), 2)), np.zeros((len(ts), 2)), np.zeros(len(ts))
        for i in range(len(ts)):
            q = spot(gx, ts[i])
            if q:
                on[i] = 1.0
                for j in (0, 1):
                    dev[j, i] = cap(Y[j][i] - path(j, q, ps[i]), 0.1 * unit)
        for i in np.where(on > 0)[0]:
            u = one.copy()
            u[i] = 0.0
            wi = np.exp(-0.5 * ((ts - ts[i]) / 0.5) ** 2) * u * on
            for j in (0, 1):
                q = _path(ts, ps, Y[j], u, ts[i], sigma)
                e = np.array([1.0, 0.0]) * unit
                if q:
                    e = Y[j][i] - (_harm(ps[i:i + 1]) @ q[0])[0] - (wi[:, None] * (Y[j] - _harm(ps) @ q[0])).sum(0) / (wi.sum() + 0.35)
                err[i, j] = min(float(e @ e), (0.15 * unit) ** 2)
        share = []

        def at(k):
            q = spot(gx, T[k]) if np.isfinite(ph[k]) and np.isfinite(M[k, 0]) else None
            if q is None:
                return None
            wt = np.exp(-0.5 * ((ts - T[k]) / 0.5) ** 2) * on
            a, b = (path(j, q, ph[k]) + (wt[:, None] * dev[j]).sum(0) / (wt.sum() + 0.35) for j in (0, 1))
            e2 = (np.exp(-0.5 * ((ts - T[k]) / sigma) ** 2) * on) @ err
            z = min(0.7, e2[0] / e2.sum()) if e2.sum() > 0 else 0.0
            share.append(z)
            return a * (1 - z) + (M[k] + b) * z
        return at, {"rms": float(np.median([P[i][0][1] for i in has])), "err": float(np.sqrt(np.mean(np.minimum(err[on > 0, 0], err[on > 0, 1])))), "share": share}

    # stopa bez śledzonego buta: pięta, czubek podeszwy i kostka z drugiego modelu, a okrąg korby — z osi pedału pod butem
    Fs, leg = {}, float(np.median([np.hypot(*(rt(k, "hip") - rt(k, "knee"))) + np.hypot(*(rt(k, "knee") - rt(k, "ankle"))) for k in S]))
    if not shoe:
        both = set(good["ankle"]) & set(good["heel"]) & set(good["toe"])
        for k in good["knee"]:
            q = sole(rt(k, "heel"), rt(k, "toe"), rt(k, "ankle"), leg, facing) if k in both else None
            if q and np.isfinite(ph[k]):
                Fs[k] = q
        fk = sorted(Fs)
        if len(fk) >= 0.5 * len(S) and len(fk) >= 20:
            MF = {n: series(n) for n in ("heel", "toe", "ankle")}
            for turn in (0, 1):  # drugi raz — z kątem korby z już poprawionej kostki
                at, _ = follow(fk, np.array([Fs[k][2] for k in fk]), MF["ankle"], 0.5 * leg)
                if at is None:
                    break
                B = np.array([v if v is not None else [np.nan] * 2 for v in (at(k) if frames[k]["lm"] else None for k in range(N))])
                ph2, turns2 = angle_of(B)
                if ph2 is None:
                    at = None
                    break
                ph, turns, A = ph2, turns2, B
                fk = [k for k in fk if np.isfinite(ph[k])]
            if at is not None:
                hp, tp = (follow(fk, np.array([Fs[k][i] for k in fk]), MF[n], 0.5 * leg)[0] for i, n in ((0, "heel"), (1, "toe")))
                for k in range(N):
                    if np.isfinite(A[k, 0]) and hp and tp:
                        he, to = hp(k), tp(k)
                        if he is not None and to is not None:
                            for n, v in (("ankle", A[k]), ("heel", he), ("toe", to)):
                                put(k, n, v, 1.0)
                x, y, r, sc = _circle(np.array([Fs[k][3] for k in fk if np.abs(turns - T[k]).min() <= 0.6]))
                info.update(foot=True, crank={"x": round(x, 2), "y": round(y, 2), "r": round(r, 2), "rms": round(sc, 4)})

    # kolano
    ks = [k for k in good["knee"] if k in set(good["ankle"]) and np.isfinite(ph[k])]
    if len(ks) < 20:
        return dict(info, legs=False, why="za mało klatek z kolanem")
    V = np.array([rt(k, "knee") for k in ks])
    shank = float(np.median(np.hypot(*(V - np.array([A[k] if shoe or info.get("foot") else rt(k, "ankle") for k in ks])).T)))
    knee, kq = follow(ks, V, series("knee"), shank)
    # biodro według modeli pozy: średnia z MediaPipe i RTMPose — tylko podpowiedź; samo biodro z toru kolana, w oknach jak tor
    Mh = np.array([(lm(k, "hip") + (rt(k, "hip") if frames[k]["limb"]["hip"][2] <= FAR else lm(k, "hip"))) / 2 for k in ks])
    ts, ps, gx, HH = T[ks], ph[ks], [], []
    for t in grid:
        if knee is None or np.abs(turns - t).min() > 1.0:  # noga nie kręci (postój, wsiadanie, zsiadanie)
            continue
        wt = np.exp(-0.5 * ((ts - t) / (0.7 * sigma)) ** 2)
        m = wt > 1e-3
        b = hip_from_knee(V[m], ps[m], (Mh[m] * wt[m, None]).sum(0) / wt[m].sum(), shank, wt[m], facing) if m.sum() >= 12 else None
        if b and b["span"] >= 25:
            gx.append(t)
            HH.append([b["x"], b["y"], b["thigh"], b["rms"]])
    if len(gx) < 3:
        return dict(info, legs=False, why="kolano nie zatacza łuku")
    gx, HH = np.array(gx), np.array(HH)
    HH = np.array([np.median(HH[max(0, i - 1):i + 2], axis=0) for i in range(len(HH))])  # płynnie w czasie: mediana z sąsiednich okien
    n_leg = 0
    for k, f in enumerate(frames):
        q = spot(gx, T[k]) if f["lm"] and np.isfinite(ph[k]) else None
        v = knee(k) if q else None
        if v is None:
            continue
        put(k, "knee", v)
        put(k, "hip", HH[q[0], :2] * (1 - q[2]) + HH[q[1], :2] * q[2] + np.array([0.0, -ROCK * shank * math.cos(ph[k])]))
        n_leg += 1
    before = np.array([[np.array(old[k][4][:2]) * wh, np.array(old[k][2][:2]) * wh] for k in ks])
    after = np.array([[lm(k, "hip"), lm(k, "knee")] for k in ks])
    sh = np.median(after - before, axis=0)
    info.update(legs=True, legFrames=n_leg, thigh=round(float(np.median(HH[:, 2])), 1), shank=round(shank, 1), kneeRms=round(kq["rms"], 2), arcRms=round(float(np.median(HH[:, 3])), 2),
                kneeNoise=round(math.degrees(kq["rms"] / shank), 2),  # rozrzut kolana na próbkach jako kąt — miara jakości nagrania
                kneeErr=round(kq["err"], 1), perFrame=round(float(np.mean(kq["share"])), 2) if kq["share"] else 0,  # błąd na pominiętych próbkach (px); udział śledzenia klatka po klatce
                shift={"hip": [round(float(sh[0][0]) * facing, 1), round(-float(sh[0][1]), 1)], "knee": [round(float(sh[1][0]) * facing, 1), round(-float(sh[1][1]), 1)]})  # o ile przesunęły się punkty: do przodu, w górę (px)
    return info
