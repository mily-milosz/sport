#!/usr/bin/env python3
"""Wynik analizy jako dwa filmiki: sylwetka w ruchu z kątami na ciele i paskami teraz/po zmianach, oraz model po zmianach.

  wynik.py <film> <katalog> [--saddle-h MM] [--saddle-x MM] [--bar-h MM] [--bar-x MM] [--pos N] [--revs 4] [--slow 1.5]
           [--width 420] [--note TEKST]

<katalog> to wynik analyze.js (ruch.json, result.json) i simulate.py (symulacja.json). Milimetry jak w picture.py: plus =
w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw; bez nich — ruchy z estymacji łącznej (symulacja.json).
Powstają:
  <katalog>/wynik.gif (+ .mp4) — film z narysowaną sylwetką (biodro, kolano, kostka, stopa, bark, łokieć, nadgarstek, korba)
     i żywymi kątami kolana, biodra, tułowia i łokcia przy stawach; pod animacją decyzja (siodło, kierownica) i paski
     najważniejszych kątów: biały znacznik — teraz, przerywana kreska — po zmianach, „47° → 36°”.
  <katalog>/po-zmianach.gif (+ .mp4) — model po przestawieniu siodła i kierownicy kręcący na zdjęciu z filmu: biodro
     przesunięte o siodło, dłonie o kierownicę, tułów i łokieć z długości odcinków (łokieć ugięty jak teraz), kolano z długości
     uda i podudzia; obecna pozycja szarą przerywaną linią.
Model: biodro, bark, łokieć i nadgarstek to gładkie tory zależne od kąta korby (ze wszystkich obrotów pozycji), kostka —
przy pedale, jak na filmie (śledzony but), kolano z długości odcinków. Pomiar do decyzji to liczby z result.json.
"""
import json, math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pose import need, open_video  # noqa: E402
from picture import fonts, sgn  # noqa: E402

GREEN, AMBER, RED, WHITE, MUT, CARD = (46, 194, 126), (230, 176, 40), (224, 86, 63), (255, 255, 255), (150, 156, 166), (16, 18, 22)
LEG, ARM, TORSO, FOOT, CRANK, GHOST, OR = (90, 210, 255), (255, 200, 120), (255, 255, 255), (235, 235, 235), (160, 166, 174), (150, 150, 150), (255, 159, 28)
# paski pod animacją: najważniejsze kąty, od największej wagi (geom.js WEIGHTS)
BARS = [("kneeBottom", "Kolano na dole"), ("hipTop", "Biodro u góry"), ("kneeTop", "Kolano u góry"), ("torso", "Tułów"),
        ("shoulderWrist", "Bark do nadgarstka"), ("kops", "Kolano nad osią pedału"), ("elbow", "Łokieć")]  # bark do łokcia — tylko do wglądu, bez paska


def crank_deg(c, p, f):
    return math.degrees(math.atan2((p[0] - c[0]) * f, -(p[1] - c[1]))) % 360


def main():
    a, pos, opt = sys.argv[1:], [], {}
    i = 0
    while i < len(a):
        if a[i].startswith("--") and i + 1 < len(a):
            opt[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    if len(pos) != 2:
        sys.exit(__doc__)
    film, d = pos
    np = need("numpy", "numpy")
    need("PIL", "pillow")
    from PIL import Image, ImageDraw
    R = json.load(open(os.path.join(d, "ruch.json"), encoding="utf8"))
    res = json.load(open(os.path.join(d, "result.json"), encoding="utf8"))
    # bez podwójnego sprawdzenia na filmie odbitym w lustrze nie ma wyniku (tak samo w wynik.js)
    try:
        chk = json.load(open(os.path.join(d, "lustro.json"), encoding="utf8"))
    except Exception:
        chk = None
    if not chk and not (res.get("quality") or {}).get("calib") and "bez-lustra" not in opt:
        sys.exit(f'Najpierw podwójne sprawdzenie na filmie odbitym w lustrze:\n  node {os.path.join(os.path.dirname(os.path.abspath(__file__)), "lustro.js")} "{film}" "{d}"')
    if chk and not chk["ok"] and "mimo-lustra" not in opt:
        sys.exit("Film i jego odbicie lustrzane nie zgadzają się: " + "; ".join(chk["problems"]) + ".\nNajpierw znajdź przyczynę na klatkach, potem rób wynik.")
    try:
        SIM = json.load(open(os.path.join(d, "symulacja.json"), encoding="utf8")); SJ = SIM["best"]
    except Exception:
        SIM = SJ = None
    C = R["crank"]
    if not C:
        sys.exit("Brak okręgu korby w analizie — filmik potrzebuje suportu i osi pedału.")
    c, r, f = (C["cx"], C["cy"]), C["r"], R["facing"] or 1
    mmpx = R.get("crankMm", 172.5) / r  # mm na piksel klatek kontrolnych
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    Pp, Rp = P[pi], res["positions"][pi]
    M = Rp["m"]
    revs, slow, W = float(opt.get("revs", 4)), float(opt.get("slow", 1.5)), int(opt.get("width", 420))
    # decyzja: z argumentów (jak picture.py) albo z estymacji łącznej
    mv = (SJ or {}).get("move", {})
    num = lambda k, dflt: float(str(opt[k]).replace(",", ".")) if k in opt else dflt
    su, sx = num("saddle-h", mv.get("saddleUp", 0.0)), num("saddle-x", -mv.get("saddleBack", 0.0))
    bu, bx = num("bar-h", mv.get("barUp", 0.0)), num("bar-x", mv.get("barFwd", 0.0))
    after = {}
    if SJ:
        # Pasek pokazuje kąt TEJ pozycji, a noga w symulacji to średnia ze wszystkich pozycji — dlatego dodaję samą zmianę,
        # nie wartość po zmianie (inaczej przy „zostaw” wychodziło np. 34° → 36°).
        for part in ("leg", Pp["name"]):
            A_, N_ = SJ.get("after", {}).get(part) or {}, SIM.get("now", {}).get(part) or {}
            after.update({k: M[k]["v"] + v - N_[k] for k, v in A_.items() if v is not None and N_.get(k) is not None and M.get(k)})
        same = all(abs(a - b) < 0.6 for a, b in zip((su, sx, bu, bx), (mv.get("saddleUp", 0), -mv.get("saddleBack", 0), mv.get("barUp", 0), mv.get("barFwd", 0))))
        if not same:
            after = {}
            print("Uwaga: symulacja.json jest dla innego ustawienia — paski bez „po zmianie”. Policz je: simulate.py <katalog> z tymi samymi --saddle-h … --bar-x.", file=sys.stderr)

    # ── próbki pozycji i gładkie tory od kąta korby ──
    J = ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "toe", "pedal"]
    S = [q for q in Pp["frames"] if all(j in q for j in J)]
    if len(S) < 12:
        sys.exit("Za mało klatek z całą sylwetką w tej pozycji.")
    arr = lambda j: np.array([[q[j]["x"], q[j]["y"]] for q in S])
    deg = np.array([crank_deg(c, (q["pedal"]["x"], q["pedal"]["y"]), f) for q in S])

    def hrm(dg, n):
        rad = np.radians(np.atleast_1d(dg)); cols = [np.ones_like(rad)]
        for k in range(1, n + 1):
            cols += [np.cos(k * rad), np.sin(k * rad)]
        return np.stack(cols, 1)

    def smooth(j, n=2, rel=None):  # tor punktu j (albo przesunięcia j względem rel) jako szereg Fouriera od kąta korby
        y = arr(j) - (arr(rel) if rel else 0)
        co = np.linalg.lstsq(hrm(deg, n), y, rcond=None)[0]
        return lambda dg: (hrm(dg, n) @ co)[0]
    Hs, Ss, Es, Ws = smooth("hip"), smooth("shoulder"), smooth("elbow"), smooth("wrist")
    Ao, Ho, To = smooth("ankle", 3, "pedal"), smooth("heel", 3, "pedal"), smooth("toe", 3, "pedal")  # stopa względem osi pedału
    ped = lambda dg: np.array([c[0] + r * f * math.sin(math.radians(dg)), c[1] - r * math.cos(math.radians(dg))])
    # długości odcinków (kolano z długości uda i podudzia — model pozy gubi kolano na ciemnej nogawce)
    Hm, Km, Am = np.array([Hs(x) for x in deg]), arr("knee"), np.array([ped(x) + Ao(x) for x in deg])
    ha = np.linalg.norm(Hm - Am, axis=1); ext = ha >= np.percentile(ha, 75)
    L1, L2 = float(np.median(np.linalg.norm(Hm - Km, axis=1)[ext])), float(np.median(np.linalg.norm(Km - Am, axis=1)[ext]))
    if (ha > L1 + L2).mean() > 0.05:
        k_ = float(np.percentile(ha, 98)) / (L1 + L2) * 1.01; L1, L2 = L1 * k_, L2 * k_
    Lu = float(np.median(np.linalg.norm(arr("shoulder") - arr("elbow"), axis=1))); Lf = float(np.median(np.linalg.norm(arr("elbow") - arr("wrist"), axis=1)))

    def ik(A, B, l1, l2, near):
        dd = float(np.linalg.norm(B - A)); d2 = min(max(dd, abs(l1 - l2) + 1e-6), l1 + l2 - 1e-6)
        a_ = (l1 * l1 - l2 * l2 + d2 * d2) / (2 * d2); h_ = math.sqrt(max(0.0, l1 * l1 - a_ * a_))
        u = (B - A) / (dd or 1); n_ = np.array([-u[1], u[0]]); p1, p2 = A + a_ * u + h_ * n_, A + a_ * u - h_ * n_
        return p1 if np.linalg.norm(p1 - near) < np.linalg.norm(p2 - near) else p2
    ang = lambda A, B, C_: math.degrees(math.acos(max(-1, min(1, float((A - B) @ (C_ - B) / (np.linalg.norm(A - B) * np.linalg.norm(C_ - B) + 1e-9))))))

    def body(dg, dH=np.zeros(2), dW=np.zeros(2)):
        H, A, Ws0, Ss0 = Hs(dg) + dH, ped(dg) + Ao(dg), Ws(dg), Ss(dg)
        Wn = Ws0 + dW
        K = ik(H, A, L1, L2, H + np.array([f * 100.0, 60.0]))  # kolano z przodu
        if dH.any() or dW.any():  # tułów za dłońmi: bark na okręgu wokół biodra (tułów) i wokół dłoni (ręka ugięta jak teraz)
            Lt, D = float(np.linalg.norm(Ss0 - Hs(dg))), float(np.linalg.norm(Ss0 - Ws0))
            Sn = ik(H, Wn, Lt, D, Ss0 + dH)
        else:
            Sn = Ss0
        E = ik(Sn, Wn, Lu, Lf, Es(dg) + (Sn - Ss0))
        o = dict(hip=H, knee=K, ankle=A, heel=ped(dg) + Ho(dg), toe=ped(dg) + To(dg), pedal=ped(dg), shoulder=Sn, elbow=E, wrist=Wn)
        o["a_knee"] = 180 - ang(H, K, A); o["a_hip"] = ang(Sn, H, K); o["a_elbow"] = ang(Sn, E, Wn)
        o["a_torso"] = math.degrees(math.atan2(-(Sn[1] - H[1]), f * (Sn[0] - H[0])))
        return o

    # przesunięcia w pikselach: siodło wzdłuż rury podsiodłowej (suport → biodro) i poziomo, kierownica poziomo i pionowo
    seat = Hs(180.0) - np.array(c); seat = seat / np.linalg.norm(seat)
    dH = (seat * su + np.array([f * sx, 0.0])) / mmpx
    dW = np.array([f * bx, -bu]) / mmpx

    # ── odcinek filmu: od korby u góry, „revs” pełnych obrotów, bez dziur ──
    ts = np.array([q["t"] for q in S]); s0 = next((k for k in range(1, len(S)) if deg[k - 1] > 270 and deg[k] < 90), 0)
    turn, k = 0.0, s0
    while k + 1 < len(S) and ts[k + 1] - ts[k] < 0.3 and abs(turn) < 360 * revs:
        turn += (deg[k + 1] - deg[k] + 180) % 360 - 180; k += 1
    t0, t1 = ts[s0], ts[k]
    FPS = 12
    times = np.arange(t0, t1, 1.0 / (FPS * slow))
    dg_at = lambda t: float(np.interp(t, ts[s0:k + 1], np.unwrap(np.radians(deg[s0:k + 1])) * 180 / math.pi) % 360)

    # ── kadr wokół całej sylwetki i korby ──
    allp = np.array([body(x)[j] for x in range(0, 360, 20) for j in ("shoulder", "wrist", "hip", "knee", "toe", "heel")] +
                    [body(x, dH, dW)[j] for x in range(0, 360, 30) for j in ("shoulder", "wrist", "hip")] + [[c[0] - r, c[1] + r], [c[0] + r, c[1] - r]])
    (x0, y0), (x1, y1) = allp.min(0), allp.max(0)
    m = 0.10 * max(x1 - x0, y1 - y0); x0, y0, x1, y1 = x0 - m, y0 - 1.3 * m, x1 + m, y1 + 0.5 * m
    if (x1 - x0) < 0.85 * (y1 - y0):
        cx_ = (x0 + x1) / 2; x0, x1 = cx_ - 0.425 * (y1 - y0), cx_ + 0.425 * (y1 - y0)
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(R["w"], x1), min(R["h"], y1)
    sc = W / (x1 - x0); H_img = int(round((y1 - y0) * sc)) // 2 * 2
    T = lambda p: (int(round((p[0] - x0) * sc * 4)), int(round((p[1] - y0) * sc * 4)))
    font, ttf = fonts()
    PLm = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–·°→↑↓", "acelnoszzACELNOSZZ-. >^v")
    tx = (lambda s_: s_) if ttf else (lambda s_: s_.translate(PLm))
    th = max(2, round(W / 170))

    # ── panel pod animacją: decyzja i paski ──
    def word(h, x, what):
        parts = []
        if abs(h) >= 3: parts.append(f"{round(abs(h))} mm {'w górę' if h > 0 else 'w dół'}")
        if abs(x) >= 3: parts.append(f"{round(abs(x))} mm {'do przodu' if x > 0 else 'do tyłu'}")
        return f"{what}: " + (", ".join(parts) if parts else "zostaw")
    p_ = int(0.035 * W)
    rows = [(k_, lab) for k_, lab in BARS if k_ in M and M[k_].get("v") is not None and M[k_].get("range")]

    def panel(title):
        hb = 26 + 2 * 22 + 8 + len(rows) * 40 + (24 if opt.get("note") else 0) + 30
        im = Image.new("RGB", (W, hb), CARD); dr = ImageDraw.Draw(im)
        y = 8
        dr.text((p_, y), tx(title), font=font(16, True), fill=WHITE); y += 24
        dr.text((p_, y), tx(word(su, sx, "Siodło")), font=font(15, True), fill=OR if (abs(su) >= 3 or abs(sx) >= 3) else GREEN); y += 21
        dr.text((p_, y), tx(word(bu, bx, "Kierownica")), font=font(15, True), fill=OR if (abs(bu) >= 3 or abs(bx) >= 3) else GREEN); y += 27
        def vtext(k_):
            q = M[k_]; v = q["v"]; av = after.get(k_); av = av if av is not None and abs(av - v) >= 0.5 else None; u_ = " mm" if k_ == "kops" else "°"
            return f"{sgn(round(v))}{u_}" + (f" → {sgn(round(av))}{u_}" if av is not None else "")
        vw = max(dr.textbbox((0, 0), tx(vtext(k_)), font=font(15, True))[2] for k_, _ in rows) if rows else 80
        bw = W - 2 * p_ - vw - 12
        for k_, lab in rows:
            q = M[k_]; v = q["v"]; lo, hi = q["range"]; mm_ = k_ == "kops"; tol = 10 if mm_ else 2
            lo_ = lo if lo is not None else hi - 25; hi_ = hi if hi is not None else lo + 25
            av = after.get(k_); av = av if av is not None and abs(av - v) >= 0.5 else None
            span = max(10 if mm_ else 3, 0.3 * (hi_ - lo_)); a_ = min(lo_ - 2 * span, v - 3, av if av is not None else v); b_ = max(hi_ + 2 * span, v + 3, av if av is not None else v)
            X = lambda t: p_ + (t - a_) / (b_ - a_) * bw
            for z0, z1, col in ((a_, lo_ - tol, RED), (lo_ - tol, lo_, AMBER), (lo_, hi_, GREEN), (hi_, hi_ + tol, AMBER), (hi_ + tol, b_, RED)):
                dr.rectangle((X(z0), y + 20, X(z1), y + 28), fill=tuple(int(cc * 0.85) for cc in col))
            u_ = " mm" if mm_ else "°"
            st = q.get("zone"); col = {"ok": GREEN, "edge": AMBER, "out": RED}.get(st, WHITE)
            dr.text((p_, y), tx(f"{lab}  ×{q.get('w', 1):g}"), font=font(13), fill=(215, 218, 224))
            vt = vtext(k_)
            dr.text((W - p_ - dr.textbbox((0, 0), tx(vt), font=font(15, True))[2], y + 12), tx(vt), font=font(15, True), fill=col)
            vx = X(min(max(v, a_), b_)); dr.rectangle((vx - 2, y + 15, vx + 2, y + 33), fill=WHITE)
            if av is not None:
                ax_ = X(min(max(av, a_), b_))
                for yy in range(y + 15, y + 34, 5): dr.line((ax_, yy, ax_, yy + 2), fill=WHITE, width=2)
            y += 40
        if opt.get("note"):
            dr.text((p_, y), tx(opt["note"])[:80], font=font(12), fill=OR); y += 24
        dr.text((p_, y), tx("biały znacznik — teraz · przerywana kreska — po zmianach"), font=font(12), fill=MUT)
        return im

    cv2, cap, fps, _ = open_video(film)
    BGR = lambda col: (col[2], col[1], col[0])

    def draw_body(im, o, lw, cols, dash=False):
        L = lambda p, q, col, w: cv2.line(im, T(p), T(q), BGR(col), w, cv2.LINE_AA, 2)
        segs = [("hip", "knee", cols[0]), ("knee", "ankle", cols[0]), ("hip", "shoulder", cols[1]), ("shoulder", "elbow", cols[2]), ("elbow", "wrist", cols[2])]
        for p, q, col in segs:
            if dash:
                A_, B_ = o[p], o[q]
                for s_ in np.arange(0, 1, 0.14): L(A_ + (B_ - A_) * s_, A_ + (B_ - A_) * min(1, s_ + 0.07), col, lw)
            else:
                L(o[p], o[q], (20, 20, 20), lw + 4); L(o[p], o[q], col, lw)
        if not dash:
            L(o["heel"], o["toe"], (20, 20, 20), lw + 3); L(o["heel"], o["toe"], FOOT, lw)
            for j in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle"):
                cv2.circle(im, T(o[j]), (lw + 3) * 4, (20, 20, 20), -1, cv2.LINE_AA, 2); cv2.circle(im, T(o[j]), (lw + 1) * 4, (255, 255, 255), -1, cv2.LINE_AA, 2)

    def arc(im, B, A, C_, col, rad):
        a1 = math.degrees(math.atan2(A[1] - B[1], A[0] - B[0])); a2 = math.degrees(math.atan2(C_[1] - B[1], C_[0] - B[0]))
        da = (a2 - a1 + 180) % 360 - 180
        cv2.ellipse(im, T(B), (int(rad * 4), int(rad * 4)), 0, a1, a1 + da, BGR(col), max(2, th - 1), cv2.LINE_AA, 2)

    def zone(key, v):
        q = M.get(key) or {}; rg = q.get("range")
        if not rg: return WHITE
        lo, hi = rg; db = 2
        if (lo is None or v >= lo) and (hi is None or v <= hi): return GREEN
        if (lo is None or v >= lo - db) and (hi is None or v <= hi + db): return AMBER
        return RED

    def labels(dr, o, bottom):
        # kąty przy stawach: kolano (z oceną przy dole obrotu), biodro, tułów, łokieć
        items = [("kolano", o["a_knee"], o["knee"], (f * 14, -10), zone("kneeBottom", o["a_knee"]) if bottom else WHITE),
                 ("biodro", o["a_hip"], o["hip"], (-f * 14 - (0 if f < 0 else 70), -30), WHITE),
                 ("tułów", o["a_torso"], (o["hip"] + o["shoulder"]) / 2, (-f * 18 - (0 if f < 0 else 64), -8), zone("torso", o["a_torso"])),
                 ("łokieć", o["a_elbow"], o["elbow"], (-35, 12), zone("elbow", o["a_elbow"]))]
        for name, v, p, off, col in items:
            x_, y_ = (p[0] - x0) * sc + off[0], (p[1] - y0) * sc + off[1]
            t_ = tx(f"{name} {round(v)}°"); fn = font(14, True); bb = dr.textbbox((0, 0), t_, font=fn)
            x_ = max(2, min(W - bb[2] - 6, x_)); y_ = max(2, min(H_img - bb[3] - 4, y_))
            dr.rounded_rectangle((x_ - 3, y_ - 2, x_ + bb[2] + 3, y_ + bb[3] + 3), radius=4, fill=(10, 10, 10, 190))
            dr.text((x_, y_), t_, font=fn, fill=col)

    def render(kind, bg_still=None):
        tmp = tempfile.mkdtemp(); n = 0
        pan = panel("Wynik" if kind == "wynik" else "Po zmianach")
        cap = open_video(film)[1]; idx, img = -1, None
        for t in times:
            dg = dg_at(t)
            if bg_still is None:
                want = int(round(t * fps))
                while idx < want:
                    ok, fr = cap.read()
                    if not ok: break
                    img, idx = fr, idx + 1
                if img is None: break
                base = img
            else:
                base = bg_still
            kk = base.shape[1] / R["w"]
            crop = base[int(y0 * kk):int(y1 * kk), int(x0 * kk):int(x1 * kk)]
            im = cv2.resize(crop, (W, H_img), interpolation=cv2.INTER_AREA)
            im = cv2.convertScaleAbs(im, alpha=0.75 if bg_still is None else 0.5, beta=0)
            cv2.circle(im, T(c), int(r * sc * 4), BGR(CRANK), 1, cv2.LINE_AA, 2)
            now = body(dg)
            if kind == "wynik":
                o = now
            else:
                o = body(dg, dH, dW); draw_body(im, now, max(1, th - 1), (GHOST, GHOST, GHOST), dash=True)
            cv2.line(im, T(c), T(o["pedal"]), BGR(CRANK), th, cv2.LINE_AA, 2)
            draw_body(im, o, th + 1, (LEG, TORSO, ARM))
            bottom = abs(((dg - 180 + 540) % 360) - 180) < 25
            arc(im, o["knee"], o["knee"] + (o["knee"] - o["hip"]), o["ankle"], zone("kneeBottom", o["a_knee"]) if bottom else WHITE, 0.06 * W)
            arc(im, o["hip"], o["shoulder"], o["knee"], WHITE, 0.05 * W)
            arc(im, o["elbow"], o["shoulder"], o["wrist"], zone("elbow", o["a_elbow"]), 0.04 * W)
            pil = Image.fromarray(cv2.cvtColor(im, cv2.COLOR_BGR2RGB)).convert("RGBA")
            lay = Image.new("RGBA", pil.size, (0, 0, 0, 0)); dr = ImageDraw.Draw(lay)
            labels(dr, o, bottom)
            clk = "6:00" if bottom and abs(((dg - 180 + 540) % 360) - 180) < 10 else ""
            head = ("teraz" if kind == "wynik" else "po zmianach · szara przerywana — teraz") + (f" · {clk}" if clk else "")
            dr.rounded_rectangle((4, 4, 12 + dr.textbbox((0, 0), tx(head), font=font(13, True))[2], 24), radius=5, fill=(10, 10, 10, 200))
            dr.text((8, 6), tx(head), font=font(13, True), fill=WHITE)
            frame = Image.alpha_composite(pil, lay).convert("RGB")
            out = Image.new("RGB", (W, H_img + pan.height), CARD); out.paste(frame, (0, 0)); out.paste(pan, (0, H_img))
            out.save(os.path.join(tmp, f"{n:04d}.png")); n += 1
        cap.release()
        name = "wynik" if kind == "wynik" else "po-zmianach"
        gif, mp4 = os.path.join(d, name + ".gif"), os.path.join(d, name + ".mp4")
        src = ["-framerate", str(FPS), "-i", os.path.join(tmp, "%04d.png")]
        subprocess.run(["ffmpeg", "-v", "error", "-y", *src, "-vf", "split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
                        "-loop", "0", gif], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", *src, "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4], check=True)
        print(gif); print(mp4)
        return n

    n1 = render("wynik")
    # tło drugiego filmiku: klatka pozycji z pedałem na dole (zdjęcie z filmu)
    t_bg = next((q["t"] for q in S if abs(crank_deg(c, (q["pedal"]["x"], q["pedal"]["y"]), f) - 180) < 15), S[0]["t"])
    cap = open_video(film)[1]; want, idx, still = int(round(t_bg * fps)), -1, None
    while idx < want:
        ok, fr = cap.read()
        if not ok: break
        still, idx = fr, idx + 1
    cap.release()
    n2 = render("po", still)
    o6, a6 = body(180.0), body(180.0, dH, dW)
    print(f"{n1}+{n2} klatek; przy 6:00 kolano {o6['a_knee']:.0f}° → {a6['a_knee']:.0f}°, tułów {o6['a_torso']:.0f}° → {a6['a_torso']:.0f}°, "
          f"łokieć {o6['a_elbow']:.0f}° → {a6['a_elbow']:.0f}°; udo {L1:.0f} px, podudzie {L2:.0f} px", file=sys.stderr)


if __name__ == "__main__":
    main()
