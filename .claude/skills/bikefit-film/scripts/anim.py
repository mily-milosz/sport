#!/usr/bin/env python3
"""Filmik z pracą nogi: wycinek filmu z narysowaną nogą (biodro–kolano–kostka–stopa), korbą i kątem kolana na żywo.

  anim.py <film> <katalog> [--pos N] [--revs 4] [--slow 2] [--width 480] [--out PLIK.gif]

<katalog> to wynik analyze.js (ruch.json, result.json) — po kalibracji punktami użytkownika (--calib) albo bez niej.
Domyślnie pozycja na klamkach, cztery pełne obroty od korby u góry, zwolnione 2×. Powstają <katalog>/noga.gif i noga.mp4
(MP4 jest ostrzejsze i lżejsze; GIF działa wszędzie). Na górze kąt kolana w tej klatce, pod nim średnia z całej pozycji
przy 6:00 (ta z wyniku — pojedynczy obrót może się różnić o kilka stopni). Punkty pochodzą z analizy (próbkowanej rzadziej niż film), więc
między próbkami są wygładzone krzywą — to obraz ruchu, a pomiarem zostają liczby z result.json.
"""
import json, math, os, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pose import need, open_video  # noqa: E402
from picture import fonts  # noqa: E402

LEG, FOOT, CRANK, OK, WARN, GHOST = (90, 210, 255), (235, 235, 235), (150, 156, 166), (46, 194, 126), (255, 159, 28), (120, 120, 120)  # RGB


def crank_deg(c, p, facing):
    """0° = pedał u góry (12:00), 90° = z przodu (3:00), 180° = na dole (6:00)."""
    return math.degrees(math.atan2((p["x"] - c["cx"]) * facing, -(p["y"] - c["cy"]))) % 360


def cr(p0, p1, p2, p3, u):  # Catmull-Rom
    u2, u3 = u * u, u * u * u
    return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)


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
    R = json.load(open(os.path.join(d, "ruch.json"), encoding="utf8"))
    res = json.load(open(os.path.join(d, "result.json"), encoding="utf8"))
    c, fc = R["crank"], R["facing"] or 1
    # od 23.12 kolano jest zmierzone drugim modelem, a biodro z jego toru — wtedy oba idą wprost z pomiaru, bez poprawiania długościami odcinków
    measured = bool(((res.get("quality") or {}).get("limbs") or {}).get("legs"))
    if not c:
        sys.exit("Brak okręgu korby w analizie — filmik potrzebuje suportu i osi pedału.")
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    Pp, Rp = P[pi], res["positions"][pi]
    revs, slow, W = float(opt.get("revs", 4)), float(opt.get("slow", 2)), int(opt.get("width", 480))
    J = ["hip", "knee", "ankle", "heel", "toe", "pedal"]
    S = [f for f in Pp["frames"] if all(j in f for j in J)]
    if len(S) < 8:
        sys.exit("Za mało klatek z całą nogą w tej pozycji.")
    for f in S:
        f["deg"] = crank_deg(c, f["pedal"], fc)

    # odcinek: ciągłe próbki (bez dziur > 0,2 s), od przejścia korby przez 12:00, „revs” pełnych obrotów
    dt = sorted(S[k + 1]["t"] - S[k]["t"] for k in range(len(S) - 1))[len(S) // 2]
    best = None
    for s0 in range(1, len(S)):
        if not (S[s0 - 1]["deg"] > 270 and S[s0]["deg"] < 90):
            continue  # start: korba przechodzi przez górę
        turn, k = 0.0, s0
        while k + 1 < len(S) and S[k + 1]["t"] - S[k]["t"] < max(0.2, 3 * dt):
            turn += (S[k + 1]["deg"] - S[k]["deg"] + 180) % 360 - 180
            k += 1
            if abs(turn) >= 360 * revs:
                break
        if abs(turn) >= 360 * revs * 0.98:
            best = (s0, k); break
        if not best or k - s0 > best[1] - best[0]:
            best = (s0, k)
    s0, s1 = best
    seg = S[max(0, s0 - 1):min(len(S), s1 + 2)]  # zapas na brzegi krzywej
    t0, t1 = S[s0]["t"], S[s1]["t"]

    np = need("numpy", "numpy")
    # biodro: na siodle w każdym obrocie ten sam mały ruch — gładki tor od kąta korby (2 harmoniczne), ze wszystkich obrotów
    # pozycji; kolano: przecięcie okręgów wokół biodra (udo) i kostki (podudzie) — model pozy gubi kolano, gdy udo zlewa się
    # z nogawką, a długości odcinków są stałe (z ćwiartki klatek z najbardziej wyprostowaną nogą)
    hrm = lambda dg: np.stack([np.ones_like(dg), np.cos(dg), np.sin(dg), np.cos(2 * dg), np.sin(2 * dg)], 1)
    D_all = np.radians([f["deg"] for f in S])
    Hc = np.linalg.lstsq(hrm(D_all), np.array([[f["hip"]["x"], f["hip"]["y"]] for f in S]), rcond=None)[0]
    hipAt = lambda deg: (hrm(np.radians(np.atleast_1d(deg))) @ Hc)[0]
    Hs = np.array([hipAt(f["deg"]) for f in S]); Ks = np.array([[f["knee"]["x"], f["knee"]["y"]] for f in S]); As = np.array([[f["ankle"]["x"], f["ankle"]["y"]] for f in S])
    ha = np.linalg.norm(Hs - As, axis=1); ext = ha >= np.percentile(ha, 75)
    L1, L2 = float(np.median(np.linalg.norm(Hs - Ks, axis=1)[ext])), float(np.median(np.linalg.norm(Ks - As, axis=1)[ext]))
    if (ha > L1 + L2).mean() > 0.05:  # noga dłuższa niż suma odcinków — długości z całej pozycji, z zapasem
        sc_ = float(np.percentile(ha, 98)) / (L1 + L2) * 1.01; L1, L2 = L1 * sc_, L2 * sc_

    def knee_ik(Hp, Ap, Kraw):
        d = float(np.linalg.norm(Ap - Hp)); d2 = min(max(d, abs(L1 - L2) + 1e-6), L1 + L2 - 1e-6)
        a_ = (L1 * L1 - L2 * L2 + d2 * d2) / (2 * d2); hh = math.sqrt(max(0.0, L1 * L1 - a_ * a_))
        u = (Ap - Hp) / (d or 1); nn = np.array([-u[1], u[0]]); c1, c2 = Hp + a_ * u + hh * nn, Hp + a_ * u - hh * nn
        return c1 if np.linalg.norm(c1 - Kraw) < np.linalg.norm(c2 - Kraw) else c2
    pts = {j: np.array([[f[j]["x"], f[j]["y"]] for f in seg]) for j in J}
    ts = np.array([f["t"] for f in seg])

    def at(t):
        k = int(np.clip(np.searchsorted(ts, t) - 1, 0, len(ts) - 2))
        u = (t - ts[k]) / max(1e-6, ts[k + 1] - ts[k])
        ix = [max(0, k - 1), k, k + 1, min(len(ts) - 1, k + 2)]
        o = {j: cr(*(pts[j][q] for q in ix), u) for j in J}
        # oś pedału zostaje na okręgu korby (krzywa między próbkami ścina łuk)
        v = o["pedal"] - np.array([c["cx"], c["cy"]]); o["pedal"] = np.array([c["cx"], c["cy"]]) + v / (np.linalg.norm(v) or 1) * c["r"]
        if not measured:
            o["hip"] = hipAt(crank_deg(c, {"x": o["pedal"][0], "y": o["pedal"][1]}, fc))
            o["knee"] = knee_ik(o["hip"], o["ankle"], o["knee"])
        return o

    def ang(o):
        u, v = o["hip"] - o["knee"], o["ankle"] - o["knee"]
        return 180 - math.degrees(math.acos(max(-1, min(1, float(u @ v / (np.linalg.norm(u) * np.linalg.norm(v)))))))

    # kadr wokół nogi i korby
    allp = np.concatenate([pts[j][1:-1] for j in J] + [np.array([[c["cx"] - c["r"], c["cy"] - c["r"]], [c["cx"] + c["r"], c["cy"] + c["r"]]])])
    (x0, y0), (x1, y1) = allp.min(0), allp.max(0)
    m = 0.22 * max(x1 - x0, y1 - y0)
    x0, y0, x1, y1 = x0 - m, y0 - 1.6 * m, x1 + m, y1 + 0.6 * m  # u góry miejsce na napisy
    ar = (x1 - x0) / (y1 - y0)
    if ar < 0.8:  # nie za wąsko
        cx_ = (x0 + x1) / 2; x0, x1 = cx_ - 0.4 * (y1 - y0), cx_ + 0.4 * (y1 - y0)
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(R["w"], x1), min(R["h"], y1)
    sc = W / (x1 - x0)
    H = int(round((y1 - y0) * sc)) // 2 * 2
    T = lambda p: (int(round((p[0] - x0) * sc * 4)), int(round((p[1] - y0) * sc * 4)))  # współrzędne z 4× podpikselem (shift=2)

    cv2, cap, fps, _ = open_video(film)
    need("PIL", "pillow")
    from PIL import Image, ImageDraw
    font, ttf = fonts()
    PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–·°", "acelnoszzACELNOSZZ-. ")
    tx = (lambda s: s) if ttf else (lambda s: s.translate(PL))
    kb = Rp["m"].get("kneeBottom", {})
    rng = kb.get("range")
    inR = lambda v: rng is None or (rng[0] <= v <= rng[1])
    BGR = lambda col: (col[2], col[1], col[0])
    th = max(2, round(W / 180))

    # sylwetka nogi przy 6:00 (próbka najbliżej 180°) — tło do porównania
    six = min(seg[1:-1], key=lambda f: abs(f["deg"] - 180))
    ghost = {j: np.array([six[j]["x"], six[j]["y"]]) for j in J}
    ghost["hip"] = hipAt(six["deg"]); ghost["knee"] = knee_ik(ghost["hip"], ghost["ankle"], ghost["knee"])
    trail = [at(t) for t in np.linspace(t0, t1, 120)]

    FPS = 16
    step = 1.0 / (FPS * slow)  # FPS klatek/s wyniku, film zwolniony „slow” razy
    times = np.arange(t0, t1, step)
    tmp = tempfile.mkdtemp()
    frame_idx, img, k_img = -1, None, 0
    vid_fps = fps
    for n, t in enumerate(times):
        want = int(round(t * vid_fps))
        while frame_idx < want:
            ok, f = cap.read()
            if not ok:
                break
            img, frame_idx = f, frame_idx + 1
        if img is None:
            break
        k = img.shape[1] / R["w"]
        crop = img[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)]
        im = cv2.resize(crop, (W, H), interpolation=cv2.INTER_AREA)
        im = cv2.convertScaleAbs(im, alpha=0.8, beta=0)
        o = at(t)
        deg = crank_deg(c, {"x": o["pedal"][0], "y": o["pedal"][1]}, fc)
        kd = ang(o)
        L = lambda p, q, col, w: cv2.line(im, T(p), T(q), BGR(col), w, cv2.LINE_AA, 2)
        # tor kolana i kostki, korba
        for j, col in (("knee", (150, 150, 150)),):
            pl = np.array([T(q[j]) for q in trail], np.int32).reshape(-1, 1, 2)
            cv2.polylines(im, [pl], False, BGR(col), 1, cv2.LINE_AA, 2)
        cv2.circle(im, T((c["cx"], c["cy"])), int(c["r"] * sc * 4), BGR(CRANK), 1, cv2.LINE_AA, 2)
        # noga przy 6:00 — przerywana szara
        for p, q in (("hip", "knee"), ("knee", "ankle")):
            A, B = ghost[p], ghost[q]
            for s in np.arange(0, 1, 0.12):
                L(A + (B - A) * s, A + (B - A) * min(1, s + 0.06), GHOST, th)
        L((c["cx"], c["cy"]), o["pedal"], CRANK, th + 1)
        # noga teraz
        col = OK if (abs(deg - 180) > 25 or inR(kd)) else WARN
        for p, q, w_ in (("hip", "knee", th * 2), ("knee", "ankle", th * 2)):
            L(o[p], o[q], (20, 20, 20), w_ + 4); L(o[p], o[q], LEG, w_)
        L(o["heel"], o["toe"], (20, 20, 20), th * 2 + 4); L(o["heel"], o["toe"], FOOT, th * 2)  # podeszwa buta
        for j in ("hip", "knee", "ankle"):
            cv2.circle(im, T(o[j]), (th + 3) * 4, (20, 20, 20), -1, cv2.LINE_AA, 2)
            cv2.circle(im, T(o[j]), (th + 1) * 4, (255, 255, 255), -1, cv2.LINE_AA, 2)
        cv2.circle(im, T(o["pedal"]), (th + 1) * 4, BGR(CRANK), -1, cv2.LINE_AA, 2)
        cv2.circle(im, T((c["cx"], c["cy"])), (th + 1) * 4, BGR(CRANK), -1, cv2.LINE_AA, 2)
        # łuk kąta kolana (od przedłużenia uda do goleni)
        kx, ky = o["knee"]
        a1 = math.degrees(math.atan2(*(o["knee"] - o["hip"])[::-1]))
        a2 = math.degrees(math.atan2(*(o["ankle"] - o["knee"])[::-1]))
        da = (a2 - a1 + 180) % 360 - 180
        rr = int(0.07 * W * 4)
        cv2.ellipse(im, T((kx, ky)), (rr, rr), 0, a1, a1 + da, BGR(col), th, cv2.LINE_AA, 2)

        pil = Image.fromarray(cv2.cvtColor(im, cv2.COLOR_BGR2RGB))
        dr = ImageDraw.Draw(pil)
        p_ = int(0.03 * W)
        big, small = font(int(0.075 * W), True), font(int(0.04 * W))
        dr.text((p_, p_), tx(f"kolano {round(kd)}°"), font=big, fill=col)
        hb = dr.textbbox((0, 0), "Ąg", font=big)[3]
        sub = f"średnio przy 6:00: {round(kb['v'])}°" if kb.get("v") is not None else ""
        if rng:
            sub += f" · norma {rng[0]}–{rng[1]}°"
        dr.text((p_, p_ + hb + int(0.01 * W)), tx(sub), font=small, fill=(220, 220, 220))
        clock = "6:00" if abs(deg - 180) <= 10 else "12:00" if min(deg, 360 - deg) <= 10 else "3:00" if abs(deg - 90) <= 10 else ""
        if clock:
            bw = dr.textbbox((0, 0), clock, font=small)[2]
            dr.rounded_rectangle((W - bw - 3 * p_, p_, W - p_, p_ + int(0.06 * W)), radius=p_ // 2, fill=(255, 255, 255))
            dr.text((W - bw - 2 * p_, p_ + int(0.008 * W)), clock, font=small, fill=(20, 20, 20))
        foot = tx(f"{Pp['name']} · zwolnione {slow:g}× · przerywana: noga przy 6:00")
        dr.text((p_, H - p_ - int(0.04 * W)), foot, font=font(int(0.032 * W)), fill=(170, 170, 170))
        pil.save(os.path.join(tmp, f"{k_img:04d}.png")); k_img += 1
    cap.release()
    if not k_img:
        sys.exit("Nie udało się odczytać klatek filmu.")
    gif = opt.get("out") or os.path.join(d, "noga.gif")
    mp4 = os.path.splitext(gif)[0] + ".mp4"
    src = ["-framerate", str(FPS), "-i", os.path.join(tmp, "%04d.png")]
    subprocess.run(["ffmpeg", "-v", "error", "-y", *src, "-vf", "split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
                    "-loop", "0", gif], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", *src, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", mp4], check=True)
    print(gif); print(mp4)
    print(f"{k_img} klatek, {t1 - t0:.2f} s filmu, korba od {S[s0]['deg']:.0f}°; udo {L1:.0f} px, podudzie {L2:.0f} px", file=sys.stderr)


if __name__ == "__main__":
    main()
