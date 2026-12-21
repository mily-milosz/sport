#!/usr/bin/env python3
"""Symulacja ustawienia roweru: jak ruchy siodła i kierownicy zmienią kąty zawodnika z tego filmu.

  simulate.py <katalog> [--pos N] [--json PLIK]

<katalog> to wynik analyze.js (result.json, keyframes.json). Zmieniamy tylko siodło (wysokość wzdłuż rury podsiodłowej,
przód–tył po szynach) i kierownicę (dłonie wyżej/niżej, dalej/bliżej). Model 2D: długości odcinków ciała z filmu, pedał
na okręgu korby, kostka sztywno przy pedale (okrąg kostki z analyze.js), kolano i łokieć z kinematyki odwrotnej dwóch
odcinków. Tułów zachowuje kąt — biodro i bark idą razem z siodłem, a łokieć wynika z odległości bark–dłoń (założenie A).
Drugi wariant (B) zakłada, że łokieć zostaje ugięty jak teraz, a tułów pochyla się do kierownicy.
Model najpierw dopasowuję do zmierzonego kąta kolana na dole, a wyniki podaję jako zmianę względem pomiaru: zmiany są
dokładne do ok. 1–2°, liczby bezwzględne mają niepewność pomiaru z filmu.
Wynik: wydruk i <katalog>/symulacja.json.
"""
import itertools, json, math, os, sys

NAMES = {"kneeBottom": "kolano na dole", "kneeTop": "kolano u góry", "hipTop": "biodro u góry", "kops": "kolano względem osi pedału",
         "torso": "tułów", "shoulder": "bark", "elbow": "łokieć"}
SU = [-10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10]   # siodło: + w górę (mm wzdłuż rury)
SB = [-10, -5, 0, 5, 10, 15, 20]                 # siodło: + do tyłu (mm)
BF = [-30, -20, -10, 0, 10, 20, 30, 40, 50]      # kierownica: + dalej (mm)
BU = [-30, -20, -10, 0, 10, 20, 30, 40, 50]      # kierownica: + wyżej (mm)


def ang(a, b, c):
    v1, v2 = (a[0] - b[0], a[1] - b[1]), (c[0] - b[0], c[1] - b[1])
    n = math.hypot(*v1) * math.hypot(*v2) or 1e-9
    return math.degrees(math.acos(max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / n))))


def mid(A, C, L1, L2):
    """Oba położenia środkowego stawu łańcucha A–?–C o odcinkach L1, L2 (przy za dalekim C — wyprostowany)."""
    D = math.dist(A, C) or 1e-9
    d = min(D, L1 + L2 - 1e-6)
    a = (L1 * L1 - L2 * L2 + d * d) / (2 * d)
    hh = math.sqrt(max(0.0, L1 * L1 - a * a))
    ux, uy = (C[0] - A[0]) / D, (C[1] - A[1]) / D
    mx, my = A[0] + a * ux, A[1] + a * uy
    return (mx - hh * uy, my + hh * ux), (mx + hh * uy, my - hh * ux)


def main():
    a, pos, opt = sys.argv[1:], [], {}
    i = 0
    while i < len(a):
        if a[i].startswith("--") and i + 1 < len(a):
            opt[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    if len(pos) != 1:
        sys.exit(__doc__)
    d = pos[0]
    R = json.load(open(os.path.join(d, "result.json"), encoding="utf8"))
    Kf = json.load(open(os.path.join(d, "keyframes.json"), encoding="utf8"))
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    p = P[pi]; M = p["m"]; body = p.get("body") or {}
    job = next((j for j in Kf if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith("-dol.png")), None)
    if not job or not job.get("crank") or "kneeBottom" not in M:
        sys.exit("Brak klatki z pedałem na dole, okręgu korby albo kąta kolana — symulacja niemożliwa.")
    crank = R["settings"]["crank"]
    cr = job["crank"]; sc = crank / cr["r"]
    pts = job["pts"]
    fwd = 1 if (pts.get("bar", pts["wrist"])["x"] - pts["hip"]["x"]) > 0 else -1
    mm = lambda q: ((q["x"] - cr["cx"]) * fwd * sc, (cr["cy"] - q["y"]) * sc)
    hip0, S0, E0, W0 = (mm(pts[n]) for n in ("hip", "shoulder", "elbow", "wrist"))
    AC = p.get("ankleCircle")
    off = (((AC["cx"] - cr["cx"]) * fwd * sc, (cr["cy"] - AC["cy"]) * sc) if AC else (-70.0, 100.0))
    thigh = body.get("thigh") or math.dist(hip0, mm(pts["knee"]))
    shank = (AC or {}).get("shankMm") or body.get("shank") or math.dist(mm(pts["knee"]), mm(pts["ankle"]))
    Lu, Lf = body.get("upperArm") or math.dist(S0, E0), body.get("forearm") or math.dist(E0, W0)  # proporcje z median przejazdu
    if "elbow" in M and M["elbow"].get("v"):  # skala tak, by model miał zmierzony kąt łokcia przy tej odległości bark–dłoń
        th = math.radians(M["elbow"]["v"]); k = math.dist(S0, W0) / math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * math.cos(th))
        Lu, Lf = Lu * k, Lf * k
    seat = (hip0[0] / math.hypot(*hip0), hip0[1] / math.hypot(*hip0))  # suport → biodro ≈ rura podsiodłowa

    def leg(H, crank_=crank):
        lo = (999, None); hi = (-1, None); kx = None
        for q in range(0, 360, 2):
            t = math.radians(q); A = (crank_ * math.sin(t) + off[0], crank_ * math.cos(t) + off[1])
            Kn = max(mid(H, A, thigh, shank), key=lambda z: z[0])  # kolano z przodu
            f = 180 - ang(H, Kn, A)
            if f < lo[0]: lo = (f, Kn)
            if f > hi[0]: hi = (f, Kn)
            if q == 90: kx = Kn[0] - crank_
        return lo[0], hi[0], hi[1], kx

    # kalibracja: biodro wzdłuż rury, aż model da zmierzone zgięcie kolana na dole
    lo_, hi_ = -100.0, 60.0
    for _ in range(50):
        m_ = (lo_ + hi_) / 2
        if leg((hip0[0] + seat[0] * m_, hip0[1] + seat[1] * m_))[0] < M["kneeBottom"]["v"]: hi_ = m_
        else: lo_ = m_
    cal = (lo_ + hi_) / 2
    legs = {}

    def state(su, sb, bf, bu, crank_=crank):
        dH = (seat[0] * su - sb, seat[1] * su)
        key = (su, sb, crank_)
        if key not in legs:
            legs[key] = leg((hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1]), crank_)
        kb, kt, Ktop, kx = legs[key]
        H = (hip0[0] + dH[0], hip0[1] + dH[1]); S = (S0[0] + dH[0], S0[1] + dH[1]); W = (W0[0] + bf, W0[1] + bu)
        E = min(mid(S, W, Lu, Lf), key=lambda z: z[1])  # łokieć pod linią bark–dłoń
        Hc = (hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1])
        return {"kneeBottom": kb, "kneeTop": kt, "kops": kx, "hipTop": ang((Hc[0] + S[0] - H[0], Hc[1] + S[1] - H[1]), Hc, Ktop),
                "shoulder": ang(H, S, E), "elbow": ang(S, E, W), "torso": 0.0}

    base = state(0, 0, 0, 0)
    foot_ok = (R.get("quality", {}).get("crank") or {}).get("rms", 1) <= 0.1
    keys = [k for k in ("kneeBottom", "kneeTop", "hipTop", "kops", "shoulder", "elbow", "torso") if k in M and M[k].get("v") is not None]
    if not foot_ok and "kops" in keys:
        keys.remove("kops")  # przy rozmytej stopie kolano nad pedałem nie wchodzi do decyzji

    def pred(s):
        return {k: M[k]["v"] + (s[k] - base[k]) for k in keys}

    def out_of(k, v):
        r = M[k].get("range")
        if not r: return 0.0
        lo, hi = r
        e = max((lo - v) if lo is not None else 0, (v - hi) if hi is not None else 0, 0)
        return e / 5 if k == "kops" else e  # mm → „stopnie”

    def score(v):
        return sum(out_of(k, v[k]) for k in keys)

    now = {k: M[k]["v"] for k in keys}
    res = []
    for su, sb, bf, bu in itertools.product(SU, SB, BF, BU):
        v = pred(state(su, sb, bf, bu))
        res.append((round(score(v), 2), abs(su) + abs(sb) + (abs(bf) + abs(bu)) / 2, su, sb, bf, bu, v))
    bad = lambda k, v: out_of(k, v) >= 0.5
    nbad = lambda v: sum(bad(k, v[k]) for k in keys)
    # najpierw jak najwięcej kątów w zakresie; potem siodło rusza się tylko, gdy musi (to ustawienie nóg), potem najmniejszy ruch kierownicy
    res.sort(key=lambda r: (nbad(r[6]), abs(r[2]) + abs(r[3]), r[1], r[0]))
    best = res[0]
    ok = [r for r in res if nbad(r[6]) == 0]
    fmt = lambda v, k: (f"{v:+.0f} mm" if k == "kops" else f"{v:.0f}°")
    def rngs(k):
        r = M[k].get("range")
        if not r: return "bez zakresu"
        lo, hi = r
        return f"{lo}…{hi}" if lo is not None and hi is not None else (f"do {hi}" if hi is not None else f"od {lo}")
    def move(su, sb, bf, bu):
        parts = []
        if su or sb: parts.append("siodło " + ", ".join(x for x in (f"{abs(su):g} mm {'w górę' if su > 0 else 'w dół'}" if su else "", f"{abs(sb):g} mm {'do tyłu' if sb > 0 else 'do przodu'}" if sb else "") if x))
        if bf or bu: parts.append("kierownica " + ", ".join(x for x in (f"{abs(bf):g} mm {'dalej' if bf > 0 else 'bliżej'}" if bf else "", f"{abs(bu):g} mm {'wyżej' if bu > 0 else 'niżej'}" if bu else "") if x))
        return "; ".join(parts) or "bez zmian"

    L = [f"Model: udo {thigh:.0f}, goleń {shank:.0f}, ramię {Lu:.0f}, przedramię {Lf:.0f} mm; korba {crank:g} mm; "
         f"kostka {abs(off[0]):.0f} mm {'za' if off[0] < 0 else 'przed'} i {off[1]:.0f} mm nad osią pedału" + ("" if AC else " (typowa — brak okręgu kostki)"),
         f"Teraz ({p['name']}): " + ", ".join(f"{NAMES[k]} {fmt(now[k], k)} [{rngs(k)}]{' !' if bad(k, now[k]) else ''}" for k in keys)]
    if not foot_ok:
        L.append("Kolano nad pedałem pominięte: stopa na nagraniu rozmyta (rozrzut > 0,10).")
    L.append("")
    L.append("Pojedyncze ruchy (zmiana kątów; tułów trzyma kąt):")
    sens = {}
    for lab, args in (("siodło 5 mm w górę", (5, 0, 0, 0)), ("siodło 10 mm do tyłu", (0, 10, 0, 0)), ("kierownica 10 mm dalej", (0, 0, 10, 0)), ("kierownica 10 mm wyżej", (0, 0, 0, 10))):
        v = pred(state(*args)); sens[lab] = {k: round(v[k] - now[k], 1) for k in keys}
        L.append(f"  {lab:24s} " + ", ".join(f"{NAMES[k]} {v[k] - now[k]:+.1f}" for k in keys if abs(v[k] - now[k]) >= 0.3))
    L.append("")
    if ok:
        r = ok[0]
        L.append(f"Najmniejszy ruch, który wprowadza wszystko w zakresy: {move(*r[2:6])}")
        L.append("  → " + ", ".join(f"{NAMES[k]} {fmt(r[6][k], k)}" for k in keys))
    else:
        if nbad(best[6]) >= nbad(now):
            L.append("Żaden ruch siodła i kierownicy nie poprawi tu niczego bez wyprowadzenia z zakresu czegoś innego.")
        else:
            L.append(f"Żaden ruch siodła i kierownicy nie wprowadza wszystkiego w zakresy. Najmniejszy ruch, który poprawia to, co się da: {move(*best[2:6])}")
        L.append("  → " + ", ".join(f"{NAMES[k]} {fmt(best[6][k], k)}{' !' if bad(k, best[6][k]) else ''}" for k in keys))
        left = [k for k in keys if bad(k, best[6][k])]
        why = []
        if "kneeTop" in left and "kneeBottom" in keys and M["kneeBottom"].get("range"):
            s5 = state(5, 0, 0, 0)
            dt, db = (s5["kneeTop"] - base["kneeTop"]) / 5, (s5["kneeBottom"] - base["kneeBottom"]) / 5
            need = (now["kneeTop"] - M["kneeTop"]["range"][1]) / -dt if dt < 0 else None
            v5 = state(5, 0, 0, 0, crank - 5)
            if need:
                why.append(f"kolano u góry spada tylko o {-dt * 10:.1f}° na 10 mm siodła w górę; do {M['kneeTop']['range'][1]}° trzeba by ok. {need:.0f} mm, "
                           f"a wtedy kolano na dole miałoby {now['kneeBottom'] + db * need:.0f}° (norma od {M['kneeBottom']['range'][0]}°). "
                           f"Bez ruszania dołu zmienia je dopiero krótsza korba (5 mm krótsza i siodło 5 mm wyżej: kolano u góry {v5['kneeTop'] - base['kneeTop']:+.1f}°, na dole {v5['kneeBottom'] - base['kneeBottom']:+.1f}°) — to poza siodłem i kierownicą")
            if out_of("kneeTop", now["kneeTop"]) <= 3:
                why.append(f"przekroczenie kolana u góry to {out_of('kneeTop', now['kneeTop']):.0f}°, czyli w granicach powtarzalności pomiaru (2–3°)")
        if "shoulder" in left or ("shoulder" in keys and bad("shoulder", now["shoulder"])):
            lo_s = M["shoulder"]["range"][0]
            cand = [r for r in res if r[6]["shoulder"] >= lo_s - 0.5]
            if cand:
                cb = [r for r in cand if r[2] == 0 and r[3] == 0] or cand  # sama kierownica, siodło zostaje
                c = min(cb, key=lambda r: (r[6]["elbow"], r[1]))
                c2 = min(cand, key=lambda r: (abs(r[2]) + abs(r[3]), r[1]))
                t = f"bark otwiera odsunięcie kierownicy, ale razem z nim prostują się łokcie ({move(*c2[2:6])}: bark {c2[6]['shoulder']:.0f}°, łokieć {c2[6]['elbow']:.0f}°)"
                if c[6]["elbow"] <= now["elbow"] + 3:
                    edge = " — to skraj przeszukanego zakresu, więc co najmniej tyle" if 50 in c[2:6] or -30 in c[4:6] else ""
                    t += f"; bez prostowania rąk dopiero {move(*c[2:6])} (bark {c[6]['shoulder']:.0f}°, łokieć {c[6]['elbow']:.0f}°){edge}, i to pod warunkiem, że tułów zostanie pochylony jak teraz"
                why.append(t)
        for w_ in why:
            L.append("  Dlaczego: " + w_)
    pick = ok[0] if ok else best
    if "elbow" in keys and M["elbow"].get("range") and pick[6]["elbow"] >= M["elbow"]["range"][1] - 3 and pick[6]["elbow"] > now["elbow"] + 2:
        L.append(f"  Uwaga: ten wynik otwiera bark prostując ręce (łokieć {now['elbow']:.0f}° → {pick[6]['elbow']:.0f}°, górna granica) — ciężar idzie na dłonie. "
                 f"Zasada skilla: przy łokciu ≥155° nie odsuwaj kierownicy tylko po to, żeby otworzyć bark.")
    # wariant B: łokieć zostaje ugięty jak teraz, tułów pochyla się do kierownicy
    Lt = math.dist(hip0, S0); T0 = math.atan2(S0[1] - hip0[1], S0[0] - hip0[0]); Dnow = math.dist(S0, W0)
    Eb = min(mid(S0, W0, Lu, Lf), key=lambda z: z[1]); sh_b = ang(hip0, S0, Eb)
    def variant_b(bf, bu):
        W = (W0[0] + bf, W0[1] + bu); bestq = None
        for q in range(-3000, 3001, 5):
            t = T0 + math.radians(q / 100); S = (hip0[0] + Lt * math.cos(t), hip0[1] + Lt * math.sin(t))
            e = abs(math.dist(S, W) - Dnow)
            if bestq is None or e < bestq[0]: bestq = (e, t, S)
        _, t, S = bestq
        E = min(mid(S, W, Lu, Lf), key=lambda z: z[1])
        return math.degrees(t - T0), ang(hip0, S, E) - sh_b
    L.append("")
    L.append("Wariant B — łokcie ugięte jak teraz, tułów dopasowuje się do kierownicy:")
    varB = {}
    for bf, bu in ((10, 0), (20, 0), (20, -10), (30, -20), (0, 20)):
        dt, dsh = variant_b(bf, bu); varB[f"{bf},{bu}"] = {"torso": round(dt, 1), "shoulder": round(dsh, 1)}
        if "torso" in now and "shoulder" in now:
            L.append(f"  {move(0, 0, bf, bu):36s} tułów {now['torso'] + dt:.0f}°, bark {now['shoulder'] + dsh:.0f}°")
    print("\n".join(L))
    out = {"position": p["name"], "now": now, "sensitivity": sens, "best": {"move": dict(zip(("saddleUp", "saddleBack", "barFwd", "barUp"), best[2:6])), "angles": best[6], "allInRange": not nbad(best[6]),
                    "outOfRange": [k for k in keys if bad(k, best[6][k])]},
           "variantB": varB, "model": {"thigh": thigh, "shank": shank, "upperArm": Lu, "forearm": Lf, "ankleOffset": off, "calibration": cal}}
    json.dump(out, open(opt.get("json") or os.path.join(d, "symulacja.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
