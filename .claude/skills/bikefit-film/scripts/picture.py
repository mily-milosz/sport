#!/usr/bin/env python3
"""Obrazek z wynikiem do bike fittingu: sylwetka z filmu (domyślnie klamki, pedał na dole), łuki kątów z kartami i paskiem
normy, tory kolana i biodra w obrocie, kostka na okręgu korby, decyzja przy siodle i kierownicy, a pod zdjęciem pomiary
z górnego położenia korby (kolano, biodro), kolano nad pedałem i praca kostki.

  picture.py <film> <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM
             [--note TEKST] [--pos N] [--frame dol|przod|gora] [--ankle X,Y] [--points PLIK|JSON] [--out PLIK]

<katalog> to wynik analyze.js (result.json, keyframes.json). Wartości w milimetrach — decyzja Claude'a, nie rachunek silnika:
  plus = w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw; parametr pominięty = nie oceniano.
--ankle X,Y — kostka na tej klatce w pikselach klatek kontrolnych, gdy model i okrąg kostki chybiają (użytkownik pokazuje, gdzie jest).
--points — punkty poprawione przez użytkownika w edytorze (editor.py, przycisk „Kopiuj punkty”): plik albo sam tekst JSON.
  Zastępują punkty modelu na tej klatce (także suport i oś pedału); stopa bez poprawionej pięty i palców idzie razem z kostką.
Kierunek strzałki odpowiada proporcji zmian, długość nie jest w skali. Domyślny plik: <katalog>/zalecenia.png.
"""
import json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pose import need, open_video  # noqa: E402

OUT_W = 1080
GREEN, AMBER, RED, WHITE, DARK = (52, 211, 153), (251, 191, 36), (248, 113, 113), (255, 255, 255), (14, 16, 20)
CY, VI, OR, MUT, CARD, CRANK = (96, 205, 255), (196, 165, 255), (255, 170, 80), (150, 156, 166), (12, 14, 18), (210, 210, 210)
PEDAL = (81, 207, 102)
ST = {"ok": GREEN, "warn": AMBER, "bad": RED}
BOLD = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/Library/Fonts/Arial Bold.ttf", "C:/Windows/Fonts/arialbd.ttf"]
REGULAR = [f.replace("-Bold", "").replace(" Bold", "").replace("arialbd", "arial") for f in BOLD]
PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–—·✓°↕…−✎", "acelnoszzACELNOSZZ--.v |.-*")
NAMES = {"kneeBottom": "KOLANO NA DOLE", "kneeTop": "KOLANO U GÓRY", "torso": "TUŁÓW", "shoulderWrist": "BARK–NADGARSTEK", "shoulder": "BARK–ŁOKIEĆ", "elbow": "ŁOKIEĆ"}
ROWS = [("kneeTop", "Kolano u góry (zgięcie)"), ("hipTop", "Biodro u góry"), ("kops", "Kolano względem osi pedału"), ("ankleRange", "Praca kostki w obrocie")]


def fonts():
    from PIL import ImageFont
    pick = lambda L: next((f for f in L if os.path.exists(f)), None)
    b, r = pick(BOLD), pick(REGULAR)
    if b or r:
        return (lambda size, bold=False: ImageFont.truetype((b if bold else r) or b or r, size)), True

    def default(size, bold=False):
        try:
            return ImageFont.load_default(size)
        except TypeError:  # Pillow < 10.1
            return ImageFont.load_default()
    return default, False


def num(v):
    return f"{abs(v):.1f}".rstrip("0").rstrip(".").replace(".", ",")


def sgn(v):
    return ("−" if v < 0 else "") + num(v)


def moves(h, x):
    out = []
    if x:
        out.append(f"{num(x)} mm {'do przodu' if x > 0 else 'do tyłu'}")
    if h:
        out.append(f"{num(h)} mm {'w górę' if h > 0 else 'w dół'}")
    return out


def word(h, x):
    if h is None and x is None:
        return "nie oceniano"
    part = lambda v, plus, minus: "—" if v is None else "zostaw" if v == 0 else f"{num(v)} mm {plus if v > 0 else minus}"
    return f"wysokość: {part(h, 'w górę', 'w dół')}   ·   przód–tył: {part(x, 'do przodu', 'do tyłu')}"


def read_frame(film, t, n=None):
    """Klatka z chwili t; n — numer klatki źródła, na której liczono punkty (dokładniejszy niż t zaokrąglone do milisekund)."""
    cv2, cap, fps, _ = open_video(film)
    want, idx, img = int(n) if n is not None else int(round(t * fps)), -1, None
    while idx < want:
        ok, f = cap.read()
        if not ok:
            break
        img, idx = f, idx + 1
    cap.release()
    if img is None:
        sys.exit("Nie udało się odczytać klatki z filmu.")
    return img


def ankle_on(K, c, L, r, raw):
    """Kostka: przecięcie okręgu wokół kolana (goleń L) z okręgiem kostki (c, r), bliższe kostce z modelu."""
    d = math.dist(K, c)
    if d < 1e-6:
        return (c[0], c[1] + r)
    if d > L + r or d < abs(L - r):
        s = 1 if d > L + r else -1
        return (c[0] + s * (K[0] - c[0]) / d * r, c[1] + s * (K[1] - c[1]) / d * r)
    a = (L * L - r * r + d * d) / (2 * d)
    hh = math.sqrt(max(0.0, L * L - a * a))
    mx, my = K[0] + a * (c[0] - K[0]) / d, K[1] + a * (c[1] - K[1]) / d
    s1 = (mx + hh * (c[1] - K[1]) / d, my - hh * (c[0] - K[0]) / d)
    s2 = (mx - hh * (c[1] - K[1]) / d, my + hh * (c[0] - K[0]) / d)
    return s1 if math.dist(s1, raw) < math.dist(s2, raw) else s2


def main():
    a, pos, opt = sys.argv[1:], [], {}
    i = 0
    while i < len(a):
        if a[i].startswith("--") and i + 1 < len(a):
            opt[a[i][2:]] = a[i + 1]
            i += 2
        else:
            pos.append(a[i])
            i += 1
    if len(pos) != 2:
        sys.exit(__doc__)
    film, d = pos
    dec = {}
    for k in ("saddle-h", "saddle-x", "bar-h", "bar-x"):
        if k in opt:
            try:
                dec[k] = float(opt[k].replace(",", "."))
            except ValueError:
                sys.exit(f"--{k}: podaj liczbę milimetrów (np. -5), a nie „{opt[k]}”.")
            if abs(dec[k]) > 40:
                print(f"Uwaga: --{k} {opt[k]} mm to bardzo duża zmiana — sprawdź znak i jednostkę.", file=sys.stderr)
    if not dec:
        sys.exit("Brak decyzji — podaj co najmniej jedno z --saddle-h, --saddle-x, --bar-h, --bar-x.\n\n" + __doc__)

    R = json.load(open(os.path.join(d, "result.json"), encoding="utf8"))
    Kf = json.load(open(os.path.join(d, "keyframes.json"), encoding="utf8"))
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    frame = opt.get("frame", "dol")
    job = next((j for j in Kf if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith(f"-{frame}.png")), None)
    if not job:
        sys.exit(f"Nie ma klatki pozycji {pi + 1} ({frame}) w keyframes.json.")
    pos_r = P[pi] if pi < len(P) else {}
    M = pos_r.get("m", {})
    # kąty po zmianach z estymacji łącznej (symulacja.json z simulate.py): cienki przerywany znacznik na pasku i „→ X°” przy wartości
    AFTER = {}
    try:
        SJ = json.load(open(os.path.join(d, "symulacja.json"), encoding="utf8"))["best"]["after"]
        AFTER.update(SJ.get("leg") or {}); AFTER.update(SJ.get(pos_r.get("name"), {}) or {})
    except Exception:
        pass
    aft = lambda key: AFTER[key] if key in AFTER and key in M and M[key].get("v") is not None and abs(AFTER[key] - M[key]["v"]) >= 0.5 else None

    cv2 = need("cv2", "opencv-python-headless")
    np = need("numpy", "numpy")
    need("PIL", "pillow")
    from PIL import Image, ImageDraw

    img = read_frame(film, job["t"], job.get("n"))
    H, W = img.shape[:2]
    k = W / job["w"]
    pts = {n: (p["x"] * k, p["y"] * k) for n, p in job["pts"].items()}
    if not all(n in pts for n in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")):
        sys.exit("Na klatce brakuje punktów sylwetki — wybierz inną (--frame / --pos).")
    hip, wrist, knee = pts["hip"], pts["wrist"], pts["knee"]
    fwd = 1 if (pts.get("bar", wrist)[0] - hip[0]) > 0 else -1
    cr = job.get("crank")
    BB, RR = ((cr["cx"] * k, cr["cy"] * k), cr["r"] * k) if cr else (None, None)
    AC = pos_r.get("ankleCircle")
    CA = (AC["cx"] * k, AC["cy"] * k) if AC else None
    raw_ankle = pts["ankle"]
    limb_foot = bool(((R.get("quality") or {}).get("limbs") or {}).get("foot"))  # but się nie dał śledzić: cała stopa z drugiego modelu pozy
    shoe_used = limb_foot or bool(((R.get("quality") or {}).get("shoe") or {}).get("used"))  # stopa z buta śledzonego szablonem: punkty klatki są już dobre — nie przeliczam kostki na okrąg
    calibrated = bool((R.get("quality") or {}).get("calib"))  # film policzony z kalibracją punktami użytkownika (analyze.js --calib)
    pts0 = dict(pts)  # punkty modelu na tej klatce — do porównania z poprawionymi ręcznie
    manual = set()
    bb_src = None
    if opt.get("points"):
        src_ = opt["points"]
        try:
            U = json.loads(open(src_, encoding="utf8").read() if os.path.exists(src_) else src_)
        except (ValueError, OSError):
            sys.exit("--points: podaj plik albo tekst JSON z edytora punktów.")
        others = []
        if U.get("frames"):  # edytor z trzema klatkami: biorę tę, którą rysuję; pozostałe poprawiają kąty z innych położeń korby
            others = [f for f in U["frames"] if f.get("frame") != job["file"] and f.get("frame", "").startswith(f"{pi + 1}-")]
            allf = U["frames"]
            U = next((f for f in U["frames"] if f.get("frame") == job["file"]), None) or {}
            if not U:
                print(f"Uwaga: w punktach nie ma klatki {job['file']} — rysuję punkty modelu.", file=sys.stderr)
        if U.get("frame") and U["frame"] != job["file"]:
            print(f"Uwaga: punkty są z klatki {U['frame']}, a rysuję {job['file']} — wybierz tę klatkę przez --pos/--frame.", file=sys.stderr)
        ku = W / (U.get("w") or job["w"])
        for n_, xy in (U.get("points") or {}).items():
            if n_ in (U.get("changed") or U.get("points")):
                pts[n_] = (xy[0] * ku, xy[1] * ku); manual.add(n_)
        if "bb" in manual and cr:
            BB = pts["bb"]
        # Suport z osi pedału zaznaczonych na trzech klatkach (okrąg przez trzy punkty): pewniejszy niż środek tarczy z tła,
        # bo oś pedału jest na końcu korby z definicji. Promień daje też skalę (długość korby).
        peds = [f["points"]["pedal"] for f in (allf if others else []) if "pedal" in (f.get("changed") or [])]
        if len(peds) >= 3:
            (x1, y1), (x2, y2), (x3, y3) = peds[:3]
            dd = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
            if abs(dd) > 1e-6:
                ux = ((x1 * x1 + y1 * y1) * (y2 - y3) + (x2 * x2 + y2 * y2) * (y3 - y1) + (x3 * x3 + y3 * y3) * (y1 - y2)) / dd
                uy = ((x1 * x1 + y1 * y1) * (x3 - x2) + (x2 * x2 + y2 * y2) * (x1 - x3) + (x3 * x3 + y3 * y3) * (x2 - x1)) / dd
                rr_ = math.hypot(x1 - ux, y1 - uy)
                if cr and 0.8 < rr_ / cr["r"] < 1.25:
                    BB, RR, bb_src = (ux * ku, uy * ku), rr_ * ku, "z osi pedału na 3 klatkach"
                    pts["bb"] = BB
    # Kąty na kartach to średnie z obrotów. Gdy użytkownik poprawił punkty, różnica między jego punktami a modelem na tej
    # klatce to błąd modelu na tym nagraniu (np. kostka przesunięta przez rozmytą stopę) — dodaję ją do średniej.
    fixed = {}
    if manual:
        M = json.loads(json.dumps(M))
        def fa(Q_, key):
            A_ = lambda a, b, c: math.degrees(math.acos(max(-1, min(1, ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (math.dist(a, b) * math.dist(c, b) or 1)))))
            if key in ("kneeBottom", "kneeTop"):
                return 180 - A_(Q_["hip"], Q_["knee"], Q_["ankle"])
            if key == "torso":
                return math.degrees(math.atan2(Q_["hip"][1] - Q_["shoulder"][1], (Q_["shoulder"][0] - Q_["hip"][0]) * (1 if Q_["wrist"][0] > Q_["hip"][0] else -1)))
            if key == "shoulder":
                return A_(Q_["hip"], Q_["shoulder"], Q_["elbow"])
            if key == "shoulderWrist":
                return A_(Q_["hip"], Q_["shoulder"], Q_["wrist"])
            if key == "elbow":
                return A_(Q_["shoulder"], Q_["elbow"], Q_["wrist"])
        uses = {"kneeBottom": {"hip", "knee", "ankle"}, "kneeTop": {"hip", "knee", "ankle"}, "torso": {"hip", "shoulder"},
                "shoulder": {"hip", "shoulder", "elbow"}, "shoulderWrist": {"hip", "shoulder", "wrist"}, "elbow": {"shoulder", "elbow", "wrist"}}
        here = {"dol": "kneeBottom", "gora": "kneeTop"}.get(frame)
        for key, need_ in uses.items():
            if key not in M or (key in ("kneeBottom", "kneeTop") and key != here) or not (need_ & manual):
                continue
            dv = fa(pts, key) - fa(pts0, key)
            if abs(dv) < 0.5:
                continue
            m_ = M[key]; m_["v"] = m_["v"] + dv; fixed[key] = dv
            lo, hi = (m_.get("range") or [None, None])
            ex = max((lo - m_["v"]) if lo is not None else 0, (m_["v"] - hi) if hi is not None else 0, 0)
            m_["status"] = "ok" if ex == 0 else "warn" if ex <= 2 else "bad"
    # pozostałe klatki tej pozycji: kolano i biodro u góry, kolano nad osią pedału z przodu
    for f in (others if opt.get("points") else []):
        Mj = next((j for j in Kf if j["file"] == f["frame"]), None)
        if not Mj or not f.get("changed"):
            continue
        F0 = {n: (q["x"], q["y"]) for n, q in Mj["pts"].items()}
        F1 = dict(F0); F1.update({n: tuple(f["points"][n]) for n in f["changed"] if n in f["points"]})
        if not fixed and M is pos_r.get("m", {}):
            M = json.loads(json.dumps(M))
        def setv(key, v_new, d_):
            m_ = M[key]; m_["v"] = v_new; fixed[key] = d_; m_["soft"] = False
            lo, hi = (m_.get("range") or [None, None]); db = 10 if key == "kops" else 2
            ex = max((lo - v_new) if lo is not None else 0, (v_new - hi) if hi is not None else 0, 0)
            m_["status"] = "ok" if ex == 0 else "warn" if ex <= db else "bad"
        Aa = lambda a, b, c: math.degrees(math.acos(max(-1, min(1, ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (math.dist(a, b) * math.dist(c, b) or 1)))))
        if f["frame"].endswith("-gora.png"):
            if "kneeTop" in M and {"hip", "knee", "ankle"} & set(f["changed"]):
                d_ = Aa(F0["hip"], F0["knee"], F0["ankle"]) - Aa(F1["hip"], F1["knee"], F1["ankle"])
                if abs(d_) >= 0.3: setv("kneeTop", M["kneeTop"]["v"] + d_, d_)
            if "hipTop" in M and {"hip", "knee", "shoulder"} & set(f["changed"]):
                d_ = Aa(F1["shoulder"], F1["hip"], F1["knee"]) - Aa(F0["shoulder"], F0["hip"], F0["knee"])
                if abs(d_) >= 0.3: setv("hipTop", M["hipTop"]["v"] + d_, d_)
        if f["frame"].endswith("-przod.png") and "kops" in M and {"knee", "pedal"} & set(f["changed"]):
            rr_ = (RR / ku) if bb_src else (cr["r"] if cr else None)
            if rr_:
                v_ = (F1["knee"][0] - F1["pedal"][0]) * fwd * R["settings"]["crank"] / rr_
                setv("kops", v_, v_ - M["kops"]["v"])
    if "ankle" in manual:
        ank_src = "wskazana ręcznie"
    elif opt.get("ankle"):
        try:
            ax_, ay_ = (float(v) for v in opt["ankle"].replace(";", ",").split(","))
        except ValueError:
            sys.exit("--ankle: podaj X,Y w pikselach klatek kontrolnych (np. --ankle 455,400).")
        pts["ankle"], ank_src = (ax_ * k, ay_ * k), "wskazana ręcznie"
    elif calibrated:
        ank_src = "z kalibracji Twoimi punktami"
    elif shoe_used:
        ank_src = "z drugiego modelu pozy" if limb_foot else "z buta śledzonego szablonem"
    elif AC:
        pts["ankle"], ank_src = ankle_on(knee, CA, AC["shank"] * k, AC["r"] * k, raw_ankle), "na okręgu korby"
    else:
        ank_src = "z modelu pozy"
    ank = pts["ankle"]
    # stopa (pięta, palce) z modelu idzie razem z kostką, jeśli kostkę przesunięto, a pięty i palców nie
    da = (ank[0] - raw_ankle[0], ank[1] - raw_ankle[1])
    for n_ in ("heel", "toe"):
        if n_ in pts and n_ not in manual:
            pts[n_] = (pts[n_][0] + da[0], pts[n_][1] + da[1])
    if "pedal" in manual or ((calibrated or shoe_used) and pts.get("pedal")):
        pedal = pts["pedal"]
    elif BB and CA:
        u = (ank[0] - CA[0], ank[1] - CA[1]); n_ = math.hypot(*u) or 1
        pedal = (BB[0] + u[0] / n_ * RR, BB[1] + u[1] / n_ * RR)
    else:
        pedal = pts.get("pedal")
    if "saddleBack" in pts and "saddleNose" in pts:
        s0, s1 = pts["saddleBack"], pts["saddleNose"]
    else:
        th_ = math.dist(hip, knee); sy = hip[1] + 0.12 * th_
        s0, s1 = (hip[0] - fwd * 0.3 * th_, sy), (hip[0] + fwd * 0.3 * th_, sy)
    if (s0[0] - s1[0]) * fwd > 0:
        s0, s1 = s1, s0
    bar, stem = pts.get("bar", wrist), pts.get("stemBase")
    paths = {j: [(x * k, y * k) for x, y in v] for j, v in (pos_r.get("paths") or {}).items()}

    # ── kadr ──
    keep = [v for n, v in pts.items() if n not in ("heel", "toe")] + [s0, s1]
    xs, ys = [p[0] for p in keep], [p[1] for p in keep]
    for c_ in [BB, CA]:
        if c_:
            xs += [c_[0] - RR, c_[0] + RR]; ys += [c_[1] - RR, c_[1] + RR]
    bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
    bh = by1 - by0
    x0, x1, y0, y1 = bx0 - 0.32 * bh, bx1 + 0.32 * bh, by0 - 0.12 * bh, by1 + 0.05 * bh
    pad = int(max(0, -x0, -y0, x1 - W, y1 - H)) + 2
    big = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    cx0, cy0 = int(x0) + pad, int(y0) + pad
    crop = big[cy0:int(y1) + pad, cx0:int(x1) + pad]
    s = OUT_W / crop.shape[1]
    im = cv2.resize(crop, (OUT_W, round(crop.shape[0] * s)), interpolation=cv2.INTER_CUBIC)
    g = cv2.cvtColor(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
    im = cv2.convertScaleAbs(cv2.addWeighted(im, 0.35, g, 0.65, 0), alpha=0.55, beta=8)  # przygaszone, prawie szare tło
    T = lambda p: (int(round((p[0] + pad - cx0) * s)), int(round((p[1] + pad - cy0) * s)))
    Q = {n: T(p) for n, p in pts.items()}
    BGR = lambda c_: (c_[2], c_[1], c_[0])
    sub = lambda p_, q_: (p_[0] - q_[0], p_[1] - q_[1])
    ang = lambda v: math.degrees(math.atan2(v[1], v[0]))

    def dashed_circle(c_, r_, col, th):
        for q in range(0, 60, 2):
            cv2.ellipse(im, c_, (r_, r_), 0, q * 6, q * 6 + 6, BGR(col), th, cv2.LINE_AA)

    def dashed_line(p_, q_, col, th, dash=14):
        n = max(1, int(math.dist(p_, q_) / dash))
        for q in range(0, n, 2):
            a_ = (int(p_[0] + (q_[0] - p_[0]) * q / n), int(p_[1] + (q_[1] - p_[1]) * q / n))
            b_ = (int(p_[0] + (q_[0] - p_[0]) * (q + 1) / n), int(p_[1] + (q_[1] - p_[1]) * (q + 1) / n))
            cv2.line(im, a_, b_, BGR(col), th, cv2.LINE_AA)

    def poly(P_, col, th):
        arr = np.array([T(p) for p in P_], np.int32)
        cv2.polylines(im, [arr], True, (10, 10, 10), th + 4, cv2.LINE_AA)
        cv2.polylines(im, [arr], True, BGR(col), th, cv2.LINE_AA)

    # 1) korba, okrąg kostki, tory kolana i biodra
    if BB:
        dashed_circle(T(BB), int(RR * s), CRANK, 2)
        cv2.drawMarker(im, T(BB), BGR(CRANK), cv2.MARKER_CROSS, 18, 2)
    if CA and "ankle" not in manual and not calibrated and not shoe_used:  # okrąg kostki z modelu — przy kostce wskazanej ręcznie tylko by mylił
        cv2.circle(im, T(CA), int(RR * s), (10, 10, 10), 7, cv2.LINE_AA)
        cv2.circle(im, T(CA), int(RR * s), BGR(OR), 3, cv2.LINE_AA)
    if "knee" in paths:
        poly(paths["knee"], CY, 3)
    if "hip" in paths:
        poly(paths["hip"], VI, 3)

    # 2) łuki kątów
    sh, el, wr, hp, kn, an = (Q[n] for n in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle"))
    kneeKey = {"dol": "kneeBottom", "gora": "kneeTop"}.get(frame)
    wedges = []
    if kneeKey and kneeKey in M:
        wedges.append((kneeKey, kn, ang(sub(kn, hp)), ang(sub(an, kn)), int(0.42 * math.dist(kn, an))))
    # bark: do nadgarstka, gdy ma zakres (szosa na klamkach — on decyduje); inaczej do łokcia
    armK = "shoulderWrist" if (M.get("shoulderWrist") or {}).get("range") else "shoulder"
    for key, c_, p1, p2, f_ in (("torso", hp, None, sh, 0.40), (armK, sh, hp, wr if armK == "shoulderWrist" else el, 0.50), ("elbow", el, sh, wr, 0.55)):
        if key in M:
            a1 = 0.0 if fwd > 0 else 180.0
            a1 = ang(sub(p1, c_)) if p1 else a1
            wedges.append((key, c_, a1, ang(sub(p2, c_)), int(f_ * math.dist(c_, p2))))
    col_of = lambda key: ST.get(M.get(key, {}).get("status"), WHITE)
    sweep = lambda a1, a2: (a1, a1 + ((a2 - a1 + 540) % 360 - 180))
    ov = im.copy()
    for key, c_, a1, a2, r_ in wedges:
        b1, b2 = sweep(a1, a2)
        cv2.ellipse(ov, c_, (r_, r_), 0, b1, b2, BGR(col_of(key)), -1, cv2.LINE_AA)
    im = cv2.addWeighted(ov, 0.30, im, 0.70, 0)
    if kneeKey:
        dashed_line(kn, (int(kn[0] + (kn[0] - hp[0]) * 0.55), int(kn[1] + (kn[1] - hp[1]) * 0.55)), (230, 230, 230), 2)
    dashed_line(hp, (hp[0] + fwd * int(0.5 * math.dist(hp, sh)), hp[1]), (230, 230, 230), 2)
    for key, c_, a1, a2, r_ in wedges:
        b1, b2 = sweep(a1, a2)
        cv2.ellipse(im, c_, (r_, r_), 0, b1, b2, BGR(col_of(key)), 4, cv2.LINE_AA)

    # 3) sylwetka; stopa = kostka, pięta i palce (but), oś pedału osobno — pod przodem stopy, na końcu korby
    bones = [("shoulder", "elbow"), ("elbow", "wrist"), ("shoulder", "hip"), ("hip", "knee"), ("knee", "ankle")]
    PD = T(pedal) if pedal else None
    foot = [n for n in ("ankle", "heel", "toe") if n in Q]
    if BB and PD:  # ramię korby
        cv2.line(im, T(BB), PD, (12, 12, 12), 8, cv2.LINE_AA)
        cv2.line(im, T(BB), PD, BGR(PEDAL), 3, cv2.LINE_AA)
    for a_, b_ in bones:
        cv2.line(im, Q[a_], Q[b_], (12, 12, 12), 11, cv2.LINE_AA)
    if len(foot) == 3:
        cv2.polylines(im, [np.array([Q["ankle"], Q["heel"], Q["toe"]], np.int32)], True, (12, 12, 12), 10, cv2.LINE_AA)
    for a_, b_ in bones:
        cv2.line(im, Q[a_], Q[b_], (255, 255, 255), 5, cv2.LINE_AA)
    if len(foot) == 3:
        cv2.polylines(im, [np.array([Q["ankle"], Q["heel"], Q["toe"]], np.int32)], True, BGR(CY), 4, cv2.LINE_AA)
    for n in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "toe"):
        if n not in Q:
            continue
        cv2.circle(im, Q[n], 10 if n not in ("heel", "toe") else 8, (12, 12, 12), -1, cv2.LINE_AA)
        cv2.circle(im, Q[n], 7 if n not in ("heel", "toe") else 5, BGR(OR) if n == "ankle" else BGR(CY) if n in ("heel", "toe") else (255, 255, 255), -1, cv2.LINE_AA)
    if PD:
        cv2.circle(im, PD, 10, (12, 12, 12), -1, cv2.LINE_AA)
        cv2.circle(im, PD, 7, BGR(PEDAL), -1, cv2.LINE_AA)
    S0, S1, B = T(s0), T(s1), T(bar)
    cv2.line(im, S0, S1, (12, 12, 12), 14, cv2.LINE_AA)
    cv2.line(im, S0, S1, (235, 235, 235), 9, cv2.LINE_AA)
    if stem:
        cv2.line(im, T(stem), B, (12, 12, 12), 12, cv2.LINE_AA)
        cv2.line(im, T(stem), B, (235, 235, 235), 7, cv2.LINE_AA)

    # 4) decyzja: strzałki przy siodle i kierownicy (albo „zostaw”)
    L, gap, th = int(0.11 * OUT_W), int(0.02 * OUT_W), 4
    front_x = max(B[0], Q["wrist"][0]) if fwd > 0 else min(B[0], Q["wrist"][0])
    labels, blocked = [], []

    def element(name, h_, x_, edge_side, edge_below, out_dir):
        if h_ is None and x_ is None:
            return
        hx, xx = h_ or 0, x_ or 0
        if hx == 0 and xx == 0:
            labels.append((name, ["✓ zostaw"], GREEN, edge_side, out_dir, "center"))
            return
        u_ = (fwd * xx, -hx); n_ = math.hypot(*u_); u_ = (u_[0] / n_, u_[1] / n_)
        horiz = abs(xx) >= abs(hx)
        E, f_ = (edge_side, (out_dir, 0)) if horiz else (edge_below, (0, 1))
        if u_[0] * f_[0] + u_[1] * f_[1] >= 0:
            tail, head = E, (E[0] + u_[0] * L, E[1] + u_[1] * L)
        else:
            tail, head = (E[0] - u_[0] * L, E[1] - u_[1] * L), E
        tail, head = tuple(map(int, map(round, tail))), tuple(map(int, map(round, head)))
        cv2.arrowedLine(im, tail, head, (12, 12, 12), th * 3 + 6, cv2.LINE_AA, tipLength=0.4)
        cv2.arrowedLine(im, tail, head, BGR(OR), th * 3, cv2.LINE_AA, tipLength=0.4)
        e = th * 4
        blocked.append((min(tail[0], head[0]) - e, min(tail[1], head[1]) - e, max(tail[0], head[0]) + e, max(tail[1], head[1]) + e))
        if horiz:
            labels.append((name, moves(hx, xx), OR, (E[0], max(tail[1], head[1]) + gap), out_dir, "below"))
        else:
            labels.append((name, moves(hx, xx), OR, (E[0] + out_dir * 2 * gap, (tail[1] + head[1]) // 2), out_dir, "center"))

    element("SIODŁO", dec.get("saddle-h"), dec.get("saddle-x"), (S0[0] - fwd * gap, (S0[1] + S1[1]) // 2),
            ((S0[0] + S1[0]) // 2 - fwd * int(0.15 * abs(S1[0] - S0[0])), max(S0[1], S1[1]) + gap), -fwd)
    element("KIEROWNICA", dec.get("bar-h"), dec.get("bar-x"), (front_x + fwd * gap, B[1]), (B[0], B[1] + gap * 2), fwd)

    # 5) karty (Pillow, półprzezroczyste)
    font, ttf = fonts()
    txt = (lambda t: t) if ttf else (lambda t: t.translate(PL))
    pil = Image.fromarray(cv2.cvtColor(im, cv2.COLOR_BGR2RGB)).convert("RGBA")
    lay = Image.new("RGBA", pil.size, (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    Wi, Hi = pil.size
    placed = list(blocked)
    hit = lambda r_: any(r_[0] < q[2] + 8 and q[0] < r_[2] + 8 and r_[1] < q[3] + 8 and q[1] < r_[3] + 8 for q in placed)

    def spot(cands, w_, h_):
        def rect(c_):
            x_, y_ = c_
            x_, y_ = max(8, min(Wi - w_ - 8, x_)), max(8, min(Hi - h_ - 8, y_))
            return (x_, y_, x_ + w_, y_ + h_)
        r_ = next((rect(c_) for c_ in cands if not hit(rect(c_))), rect(cands[0]))
        placed.append(r_)
        return r_

    def gauge_v(x_, y_, h_, key):
        v = M[key]["v"]; lo, hi = M[key]["range"]
        lo_ = lo if lo is not None else hi - 25; hi_ = hi if hi is not None else lo + 25
        span_ = max(3, 0.3 * (hi_ - lo_)); tol = 2; a_, b_ = min(lo_ - 2 * span_, v - 2), max(hi_ + 2 * span_, v + 2)  # żółte = martwa strefa 2°
        Y = lambda t: y_ + h_ - (t - a_) / (b_ - a_) * h_
        for z0, z1, col in ((a_, lo_ - tol, GREEN if lo is None else RED), (lo_ - tol, lo_, GREEN if lo is None else AMBER), (lo_, hi_, GREEN),
                            (hi_, hi_ + tol, GREEN if hi is None else AMBER), (hi_ + tol, b_, GREEN if hi is None else RED)):
            dr.rectangle((x_, Y(z1), x_ + 10, Y(z0)), fill=col + (255,))
        yy = Y(min(max(v, a_), b_))
        dr.polygon([(x_ - 11, yy - 7), (x_ - 11, yy + 7), (x_ - 1, yy)], fill=WHITE + (255,))
        dr.rectangle((x_ - 2, yy - 2, x_ + 12, yy + 2), fill=WHITE + (255,))
        if aft(key) is not None:  # po zmianach: cienka przerywana kreska
            ya = Y(min(max(aft(key), a_), b_))
            for xx in range(x_ - 8, x_ + 18, 6): dr.line((xx, ya, xx + 3, ya), fill=WHITE + (255,), width=2)

    def rng_txt(r_, unit="°"):
        lo, hi = r_
        return f"norma {sgn(lo)}{'…' if lo < 0 else '–'}{sgn(hi)}{unit}" if lo is not None and hi is not None else (f"norma do {sgn(hi)}{unit}" if hi is not None else f"norma od {sgn(lo)}{unit}")

    def card(cands, key):
        v = M[key]["v"]; col = col_of(key)
        x_, y_, x2, y2 = spot(cands, 250, 118)
        dr.rounded_rectangle((x_, y_, x2, y2), radius=16, fill=CARD + (225,))
        dr.rounded_rectangle((x_, y_, x_ + 8, y2), radius=4, fill=col + (255,))
        wk = M[key].get("w")  # waga kąta z silnika (geom.js WEIGHTS)
        fn = font(19, True) if dr.textbbox((0, 0), txt(NAMES[key]), font=font(19, True))[2] <= 175 else font(16, True)  # nie wchodzi na pasek normy
        dr.text((x_ + 24, y_ + 13), txt(NAMES[key]), font=fn, fill=MUT + (255,))
        dr.text((x_ + 22, y_ + 34), txt(f"{round(v)}°"), font=font(50, True), fill=WHITE + (255,))
        if aft(key) is not None:
            vw = dr.textbbox((0, 0), txt(f"{round(v)}°"), font=font(50, True))[2]
            dr.text((x_ + 30 + vw, y_ + 52), txt(f"→ {round(aft(key))}°"), font=font(24, True), fill=WHITE + (255,))
        if key in fixed:  # kąt poprawiony punktami użytkownika
            vw = dr.textbbox((0, 0), txt(f"{round(v)}°"), font=font(50, True))[2]
            dr.text((x_ + 30 + vw, y_ + 52), txt("✎"), font=font(26, True), fill=WHITE + (255,))
        if M[key].get("range"):
            dr.text((x_ + 24, y_ + 92), txt(rng_txt(M[key]["range"]) + (f" · ×{wk:g}" if wk else "")), font=font(17), fill=col + (255,))
            gauge_v(x2 - 30, y_ + 14, 90, key)

    for name, lines, col, anchor, align, valign in labels:  # decyzje mają pierwszeństwo miejsca
        f1, f2 = font(18, True), font(28, True)
        w_ = max([dr.textbbox((0, 0), txt(t), font=f2)[2] for t in lines] + [dr.textbbox((0, 0), txt(name), font=f1)[2]]) + 40
        h_ = 46 + 36 * len(lines)
        ax_, ay_ = anchor
        x_ = ax_ - w_ // 2 if align == 0 else ax_ if align > 0 else ax_ - w_
        y_ = ay_ - h_ if valign == "above" else ay_ if valign == "below" else ay_ - h_ // 2
        r_ = spot([(x_, y_)], w_, h_)
        dr.rounded_rectangle(r_, radius=20, fill=CARD + (225,), outline=col + (255,), width=3)
        dr.text((r_[0] + 20, r_[1] + 10), txt(name), font=f1, fill=MUT + (255,))
        for q, t in enumerate(lines):
            dr.text((r_[0] + 20, r_[1] + 36 + 36 * q), txt(t), font=f2, fill=col + (255,))
    CW, CH = 250, 118
    near_ = lambda c_, dx, dy: (c_[0] + dx, c_[1] + dy)
    if kneeKey and kneeKey in M:
        card([near_(kn, -fwd * 40 - (CW if fwd > 0 else 0), -CH // 2), near_(kn, fwd * 40 - (0 if fwd > 0 else CW), -CH // 2), near_(kn, -CW // 2, 60)], kneeKey)
    if "torso" in M:
        card([near_(hp, -fwd * 30 - (CW if fwd > 0 else 0), -CH - 100), near_(hp, -CW // 2, -CH - 140), near_(hp, -fwd * 60 - (CW if fwd > 0 else 0), -CH // 2)], "torso")
    if armK in M:
        card([near_(sh, -fwd * 80 - (CW if fwd > 0 else 0), -CH - 90), near_(sh, -CW // 2, -CH - 60), near_(sh, -fwd * 120 - (CW if fwd > 0 else 0), -CH // 2)], armK)
    if "elbow" in M:
        card([near_(el, fwd * 100 - (0 if fwd > 0 else CW), -CH - 40), near_(el, fwd * 80 - (0 if fwd > 0 else CW), -CH // 2), near_(el, -CW // 2, -CH - 120)], "elbow")
    if "hip" in paths:
        hy = [p[1] for p in paths["hip"]]
        rock = (max(hy) - min(hy)) * 172.5 / RR if RR else None
        if rock:
            t_ = txt(f"biodro ↕ {rock:.0f} mm")
            w_ = dr.textbbox((0, 0), t_, font=font(22, True))[2] + 34
            r_ = spot([near_(hp, fwd * 26 - (0 if fwd > 0 else w_), 18), near_(hp, -fwd * 26 - (w_ if fwd > 0 else 0), 18)], w_, 44)
            dr.rounded_rectangle(r_, radius=14, fill=CARD + (225,), outline=VI + (255,), width=2)
            dr.text((r_[0] + 16, r_[1] + 8), t_, font=font(22, True), fill=VI + (255,))
    pil = Image.alpha_composite(pil, lay).convert("RGB")

    # 6) pod zdjęciem: pomiary spoza tej klatki (pasek normy), decyzja, legenda
    REPN = {"dol": "pedał na dole", "gora": "pedał u góry", "przod": "korba z przodu"}
    rows = [(key, lab) for key, lab in ROWS if key in M and M[key].get("v") is not None]
    p = 36
    blk = Image.new("RGB", (OUT_W, 2400), DARK); dc = ImageDraw.Draw(blk); y = 26

    def hgauge(x_, y_, w_, key, unit):
        v = M[key]["v"]; lo, hi = M[key]["range"]
        lo_ = lo if lo is not None else hi - 25; hi_ = hi if hi is not None else lo + 25
        span_ = max(3 if unit == "°" else 10, 0.3 * (hi_ - lo_)); tol = 2 if unit == "°" else 10; a_, b_ = min(lo_ - 2 * span_, v - 3), max(hi_ + 2 * span_, v + 3)  # żółte = martwa strefa
        X = lambda t: x_ + (t - a_) / (b_ - a_) * w_
        for z0, z1, col in ((a_, lo_ - tol, RED), (lo_ - tol, lo_, AMBER), (lo_, hi_, GREEN), (hi_, hi_ + tol, AMBER), (hi_ + tol, b_, RED)):
            dc.rectangle((X(z0), y_, X(z1), y_ + 14), fill=tuple(int(c_ * 0.85) for c_ in col))
        vx = X(min(max(v, a_), b_))
        dc.rectangle((vx - 3, y_ - 7, vx + 3, y_ + 21), fill=WHITE, outline=DARK, width=2)
        if aft(key) is not None:  # po zmianach: cienka przerywana kreska
            ax = X(min(max(aft(key), a_), b_))
            for yy in range(y_ - 7, y_ + 22, 6): dc.line((ax, yy, ax, yy + 3), fill=WHITE, width=2)

    if rows:
        dc.text((p, y), txt("Pozostałe pomiary w tej pozycji"), font=font(26, True), fill=WHITE); y += 50
        for key, lab in rows:
            m = M[key]; unit = "°" if m.get("unit", "°") in ("°", "") else " " + m["unit"]
            col = ST.get(m.get("status"), WHITE)
            blur = key in ("kops", "ankleRange") and key not in fixed and ((R.get("quality") or {}).get("crank") or {}).get("rms", 0) > 0.1
            wl = ("  ×0 — rozmyta stopa" if blur else f"  ×{m['w']:g}") if m.get("w") else ""
            dc.text((p, y), txt(lab + (" ✎" if key in fixed else " ~" if m.get("soft") else "") + wl), font=font(24), fill=(225, 228, 232))
            vt = txt(f"{'+' if round(m['v']) > 0 else ''}{sgn(round(m['v']))}{unit}") if unit != "°" else txt(f"{round(m['v'])}°")
            if aft(key) is not None:
                vt += txt(f" → {sgn(round(aft(key)))}{unit}")
            tw = dc.textbbox((0, 0), vt, font=font(34, True))[2]
            dc.text((OUT_W - p - tw, y - 6), vt, font=font(34, True), fill=col)
            if m.get("range"):
                hgauge(p, y + 40, OUT_W - 2 * p - 190, key, "°" if unit == "°" else "mm")
                dc.text((OUT_W - p - 170, y + 34), txt(rng_txt(m["range"], unit)), font=font(18), fill=MUT)
            y += 84
        y += 6
    rows2 = [("Siodło", word(dec.get("saddle-h"), dec.get("saddle-x"))), ("Kierownica", word(dec.get("bar-h"), dec.get("bar-x")))]
    nf = font(28)

    def wrap(t, f_, width):
        out, cur = [], ""
        for w_ in txt(t).split(" "):
            nxt = (cur + " " + w_) if cur else w_
            if cur and dc.textbbox((0, 0), nxt, font=f_)[2] > width:
                out.append(cur); cur = w_
            else:
                cur = nxt
        return out + [cur]
    for name, t in rows2:
        dc.text((p, y), txt(name), font=font(30, True), fill=WHITE); y += 42
        for ln in wrap(t, nf, OUT_W - 2 * p):
            dc.text((p, y), ln, font=nf, fill=(225, 228, 232)); y += 38
        y += 6
    if opt.get("note"):
        for ln in wrap(opt["note"], nf, OUT_W - 2 * p):
            dc.text((p, y), ln, font=nf, fill=OR); y += 38
        y += 6
    y += 8
    LBL = dict(NAMES, hipTop="BIODRO U GÓRY", kops="KOLANO NAD OSIĄ PEDAŁU")
    big_ = [(k_, v_) for k_, v_ in fixed.items() if k_ != "kops" and abs(v_) >= 1]
    leg = ([(WHITE, "✎ poprawione Twoimi punktami" + (": " + ", ".join(f"{LBL[k_].lower()} {'+' if v_ > 0 else '−'}{abs(v_):.0f}{' mm' if k_ == 'kops' else '°'}" for k_, v_ in big_[:2]) if big_ else ""))]
           if fixed else []) + [(CY, "tor kolana w obrocie"), (VI, "tor biodra — kołysanie na siodle"), (OR, f"kostka {ank_src}" + ("" if calibrated or shoe_used else ", krąży z pedałem po okręgu")), (CY, "stopa: kostka, pięta i palce" + (" (poprawione ręcznie)" if {"heel", "toe"} & manual else " (z kalibracji)" if calibrated else " (but śledzony szablonem)" if (R.get("quality", {}).get("shoe") or {}).get("used") else " (z modelu — przy rozmytej stopie orientacyjnie)")),
           (PEDAL, "oś pedału na końcu korby" + (" (wskazana ręcznie)" if "pedal" in manual else "")),
           (CRANK, f"okrąg korby (suport {bb_src})" if bb_src else "okrąg korby (suport z Twoich osi pedału)" if calibrated else "okrąg korby (suport ze środka okręgu osi pedału, z buta)" if ((R.get("quality", {}).get("crank") or {}).get("bb") or {}).get("src") == "but" else "okrąg korby (suport ze środka tarczy)" if (R.get("quality", {}).get("crank") or {}).get("bb") else "okrąg korby")]
    for col, t in leg:
        dc.rounded_rectangle((p, y + 8, p + 44, y + 18), radius=5, fill=col); dc.text((p + 60, y), txt(t), font=font(22), fill=(205, 208, 214)); y += 36
    y += 6
    for ln in wrap("Pasek: zielone — w normie, żółte — na granicy, czerwone — poza; biały znacznik — teraz, przerywana kreska — po zmianach. ~ — wynik orientacyjny.", font(19), OUT_W - 2 * p):
        dc.text((p, y), ln, font=font(19), fill=MUT); y += 28
    y += 6
    if labels and any(c_ == OR for _, _, c_, *_ in labels):
        dc.text((p, y), txt("Strzałka: kierunek zmiany; jej długość nie jest w skali."), font=font(19), fill=MUT); y += 32
    blk = blk.crop((0, 0, OUT_W, y + 20))
    head = Image.new("RGB", (OUT_W, 128), DARK); dh = ImageDraw.Draw(head)
    dh.text((p, 24), txt(f"{pos_r.get('name', 'pozycja ' + str(pi + 1))} · {REPN.get(frame, frame)}"), font=font(38, True), fill=WHITE)
    cad = f" · {pos_r['n']} obrotów" if pos_r.get("n") else ""
    dh.text((p, 78), txt(f"{R.get('analyzed', '')}{cad} · kąty uśrednione z obrotów"), font=font(24), fill=MUT)
    out = Image.new("RGB", (OUT_W, head.height + pil.height + blk.height), DARK)
    out.paste(head, (0, 0)); out.paste(pil, (0, head.height)); out.paste(blk, (0, head.height + pil.height))
    dst = opt.get("out") or os.path.join(d, "zalecenia.png")
    out.save(dst)
    print(dst)


if __name__ == "__main__":
    main()
