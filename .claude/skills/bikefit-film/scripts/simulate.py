#!/usr/bin/env python3
"""Symulacja ustawienia roweru: jak ruchy siodła i kierownicy zmienią kąty zawodnika z tego filmu.

  simulate.py <katalog> [--pos N] [--json PLIK]

<katalog> to wynik analyze.js (result.json, keyframes.json). Zmieniamy tylko siodło (wysokość wzdłuż rury podsiodłowej,
przód–tył po szynach) i kierownicę (dłonie wyżej/niżej, dalej/bliżej) — nigdy korbę. Model 2D: długości odcinków ciała
z filmu, pedał na okręgu korby, kostka sztywno przy pedale (okrąg kostki z analyze.js), kolano i łokieć z kinematyki
odwrotnej dwóch odcinków. Kolano „na dole” to kolano przy korbie pionowo w dół (6:00), jak w silniku.
Kierownica: tułów obraca się wokół biodra za dłońmi, a łokieć zostaje ugięty jak teraz — chyba że łokieć jest dziś poza
zakresem; wtedy ruch kierownicy najpierw sprowadza go do zakresu, a dopiero reszta idzie w tułów. Dzięki temu ruch
kierownicy w górę otwiera biodro i prostuje tułów (ok. 1° na 10 mm), tak jak na rowerze.
Decyzja jest jedna i ta sama co w werdykcie: kroki co 5 mm; gdy zmienia się wysokość siodła, reszta czeka na nowy film;
bez zmiany wysokości najwyżej siodło przód–tył i kierownica; ruch kierownicy do przodu odpada, gdy łokieć ma już 165°.
Model najpierw dopasowuję do zmierzonego kąta kolana na dole, a wyniki podaję jako zmianę względem pomiaru: zmiany są
dokładne do ok. 1–2°, liczby bezwzględne mają niepewność pomiaru z filmu.
Wynik: wydruk i <katalog>/symulacja.json.
"""
import itertools, json, math, os, sys

NAMES = {"kneeBottom": "kolano na dole", "kneeTop": "kolano u góry", "hipTop": "biodro u góry", "kops": "kolano względem osi pedału",
         "torso": "tułów", "shoulder": "bark", "elbow": "łokieć"}
SB = [-10, 0, 10]                        # siodło: + do tyłu (mm)
BF = list(range(-30, 31, 5))             # kierownica: + dalej (mm)
BU = list(range(-30, 31, 5))             # kierownica: + wyżej (mm)
ELBOW_FULL = 165                         # jak w geom.js: od tylu stopni kierownicy nie odsuwamy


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
        lo = (999, None); hi = (-1, None); kx = None; k6 = None
        for q in range(0, 360, 2):
            t = math.radians(q); A = (crank_ * math.sin(t) + off[0], crank_ * math.cos(t) + off[1])
            Kn = max(mid(H, A, thigh, shank), key=lambda z: z[0])  # kolano z przodu
            f = 180 - ang(H, Kn, A)
            if f < lo[0]: lo = (f, Kn)
            if f > hi[0]: hi = (f, Kn)
            if q == 90: kx = Kn[0] - crank_
            if q == 180: k6 = f
        return k6, hi[0], hi[1], kx

    # kalibracja: biodro wzdłuż rury, aż model da zmierzone zgięcie kolana na dole
    lo_, hi_ = -100.0, 60.0
    for _ in range(50):
        m_ = (lo_ + hi_) / 2
        if leg((hip0[0] + seat[0] * m_, hip0[1] + seat[1] * m_))[0] < M["kneeBottom"]["v"]: hi_ = m_
        else: lo_ = m_
    cal = (lo_ + hi_) / 2
    legs = {}

    Lt = math.dist(hip0, S0); D0 = math.dist(S0, W0)
    er = (M.get("elbow") or {}).get("range") or [None, None]
    Dof = lambda e: math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * math.cos(math.radians(e)))
    e0 = ang(S0, min(mid(S0, W0, Lu, Lf), key=lambda z: z[1]), W0)

    def state(su, sb, bf, bu):
        dH = (seat[0] * su - sb, seat[1] * su)
        key = (su, sb)
        if key not in legs:
            legs[key] = leg((hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1]))
        kb, kt, Ktop, kx = legs[key]
        H = (hip0[0] + dH[0], hip0[1] + dH[1]); S = (S0[0] + dH[0], S0[1] + dH[1]); W = (W0[0] + bf, W0[1] + bu)
        # odległość bark–dłoń: łokieć zostaje jak teraz; gdy dziś jest poza zakresem, ruch kierownicy najpierw go tam sprowadza
        D1 = math.dist(S, W); D = D0
        if er[1] is not None and e0 > er[1] and D1 < D0: D = max(D1, Dof(er[1]))
        elif er[0] is not None and e0 < er[0] and D1 > D0: D = min(D1, Dof(er[0]))
        cands = mid(H, W, Lt, D) if abs(Lt - D) < math.dist(H, W) < Lt + D else ()
        if cands: S = min(cands, key=lambda z: math.dist(z, S))  # tułów obraca się wokół biodra do nowego miejsca dłoni
        E = min(mid(S, W, Lu, Lf), key=lambda z: z[1])  # łokieć pod linią bark–dłoń
        Hc = (hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1])
        return {"kneeBottom": kb, "kneeTop": kt, "kops": kx, "hipTop": ang((Hc[0] + S[0] - H[0], Hc[1] + S[1] - H[1]), Hc, Ktop),
                "shoulder": ang(H, S, E), "elbow": ang(S, E, W), "torso": math.degrees(math.atan2(S[1] - H[1], S[0] - H[0]))}

    base = state(0, 0, 0, 0)
    foot_ok = (R.get("quality", {}).get("crank") or {}).get("rms", 1) <= 0.1
    keys = [k for k in ("kneeBottom", "kneeTop", "hipTop", "kops", "shoulder", "elbow", "torso") if k in M and M[k].get("v") is not None]
    if not foot_ok and "kops" in keys:
        keys.remove("kops")  # przy rozmytej stopie kolano nad pedałem nie wchodzi do decyzji

    # Noga pracuje w każdym chwycie tak samo, a siodło jest jedno — kolano biorę jako średnią ze wszystkich pozycji filmu
    # (zmiany liczy model z tej pozycji). Reszta (tułów, ręce) — z wybranej pozycji.
    leg_n = {}
    now = {}
    for k in keys:
        vs = [q["m"][k]["v"] for q in P if k in ("kneeBottom", "kneeTop") and q["m"].get(k, {}).get("v") is not None]
        now[k] = sum(vs) / len(vs) if len(vs) > 1 else M[k]["v"]
        if len(vs) > 1: leg_n[k] = len(vs)

    def pred(s):
        return {k: now[k] + (s[k] - base[k]) for k in keys}

    # wagi i martwa strefa z silnika (geom.js: WEIGHTS, DEADBAND); bez nich — te same wartości tutaj
    WD = {"kneeBottom": 3, "hipTop": 2, "kneeTop": 1.5, "torso": 1.5, "elbow": 1, "kops": 1, "ankleRange": 0.5, "shoulder": 0.5}
    wt = lambda k: M[k].get("w", WD.get(k, 1))

    def raw(k, v):  # przekroczenie zakresu w jednostkach kąta (° albo mm)
        r = M[k].get("range")
        if not r: return 0.0
        lo, hi = r
        return max((lo - v) if lo is not None else 0, (v - hi) if hi is not None else 0, 0)

    def out_of(k, v):  # ponad martwą strefę (2°, kolano nad pedałem 10 mm), w „stopniach” (5 mm = 1°)
        # Martwa strefa chroni przed ruszaniem roweru dla błędu pomiaru — dotyczy kątów, które już teraz są tuż za granicą.
        # Kąt, który dziś jest w zakresie, nie może przez ruch siodła albo kierownicy „za darmo” wyjść do martwej strefy.
        db = (10 if k == "kops" else 2) if raw(k, now[k]) > 0 else 0
        e = max(0.0, raw(k, v) - db)
        return e / 5 if k == "kops" else e

    def penalty(v):
        return sum(wt(k) * out_of(k, v[k]) for k in keys)

    # Kandydaci jak w werdykcie: albo sama wysokość siodła (reszta czeka na nowy film), albo siodło przód–tył i/lub kierownica.
    # Ruch kierownicy do przodu odpada, gdy łokieć jest już prawie prosty.
    hold_f = "elbow" in now and now["elbow"] >= ELBOW_FULL
    # Wysokość siodła rozstrzyga kolano na dole — tak samo jak w werdykcie: poza zakresem i martwą strefą jeden krok 5–10 mm
    # w stronę zakresu (tyle, ile brakuje do granicy, zaokrąglone do 5 mm), w martwej strefie albo w zakresie siodło zostaje.
    su_c = [0]
    if "kneeBottom" in now and M["kneeBottom"].get("range") and out_of("kneeBottom", now["kneeBottom"]) > 0:
        lo_k, hi_k = M["kneeBottom"]["range"]; per = abs(state(5, 0, 0, 0)["kneeBottom"] - base["kneeBottom"]) / 5 or 0.4
        low_s = now["kneeBottom"] > hi_k; need = (now["kneeBottom"] - hi_k if low_s else lo_k - now["kneeBottom"]) / per
        su_c.append((1 if low_s else -1) * max(5, min(10, 5 * round(need / 5))))
    cand = [(su, 0, 0, 0) for su in su_c] + [(0, sb, bf, bu) for sb, bf, bu in itertools.product(SB, BF, BU) if not (hold_f and bf > 0)]
    res = []
    for su, sb, bf, bu in dict.fromkeys(cand):
        v = pred(state(su, sb, bf, bu))
        res.append((round(penalty(v), 2), abs(su) + abs(sb) + (abs(bf) + abs(bu)) / 2, su, sb, bf, bu, v))
    bad = lambda k, v: out_of(k, v) > 0
    mark = lambda k, v: " !" if bad(k, v) else (" ~" if raw(k, v) > 0 else "")
    # Jedna decyzja: najmniejsza ważona kara (waga × stopnie ponad zakres i martwą strefę); różnice do 0,5 to remis — wtedy wygrywa
    # najmniejszy ruch. Gdy najlepszy ruch nie zmniejsza kary o więcej niż 0,5, nic nie ruszamy.
    pmin = min(r[0] for r in res)
    best = min((r for r in res if r[0] <= pmin + 0.5), key=lambda r: (r[1], r[0]))
    stay = next(r for r in res if r[2:6] == (0, 0, 0, 0))
    p_now = penalty(now)
    if best[0] >= p_now - 0.5: best = stay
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
         f"Teraz ({p['name']}): " + ", ".join(f"{NAMES[k]} {fmt(now[k], k)} [{rngs(k)}]{mark(k, now[k])}" for k in keys)]
    if leg_n:
        L.append(f"Kolano: średnia z {max(leg_n.values())} pozycji (w tej pozycji: " + ", ".join(f"{'dół' if k == 'kneeBottom' else 'góra'} {M[k]['v']:.0f}°" for k in leg_n)
                 + ") — siodło jest jedno dla wszystkich chwytów.")
    if not foot_ok:
        L.append("Kolano nad pedałem pominięte: stopa na nagraniu rozmyta (rozrzut > 0,10).")
    L.append("")
    L.append("Pojedyncze ruchy (zmiana kątów; tułów idzie za kierownicą):")
    sens = {}
    for lab, args in (("siodło 5 mm w górę", (5, 0, 0, 0)), ("siodło 10 mm do tyłu", (0, 10, 0, 0)), ("kierownica 10 mm dalej", (0, 0, 10, 0)), ("kierownica 10 mm wyżej", (0, 0, 0, 10))):
        v = pred(state(*args)); sens[lab] = {k: round(v[k] - now[k], 1) for k in keys}
        L.append(f"  {lab:24s} " + ", ".join(f"{NAMES[k]} {v[k] - now[k]:+.1f}" for k in keys if abs(v[k] - now[k]) >= 0.3))
    L.append("")
    edge = [k for k in keys if raw(k, now[k]) > 0 and not bad(k, now[k])]
    if edge:
        L.append("Na granicy, w martwej strefie (nie ruszamy): " + ", ".join(f"{NAMES[k]} {fmt(now[k], k)}" for k in edge))
    L.append("Wagi: " + ", ".join(f"{NAMES[k]} {wt(k):g}" for k in sorted(keys, key=lambda k: -wt(k))) + f". Ważona kara teraz: {p_now:.1f}")
    if p_now == 0:
        L.append("Wszystko w zakresach (z martwą strefą) — siodło i kierownica zostają.")
    elif best is stay:
        L.append("Żaden dozwolony ruch siodła i kierownicy nie zmniejsza kary bez wyprowadzenia z zakresu czegoś ważniejszego — zostaw.")
    else:
        L.append(f"Decyzja ({p_now:.1f} → {best[0]:.1f}{', wszystko w zakresach' if best[0] == 0 else ''}): {move(*best[2:6])}")
        L.append("  → " + ", ".join(f"{NAMES[k]} {fmt(best[6][k], k)}{mark(k, best[6][k])}" for k in keys))
        if best[2]: L.append("  Po zmianie wysokości siodła nagraj nowy film — przód–tył i kierownicę ocenia się dopiero na nim.")
    left = [k for k in keys if bad(k, best[6][k])]
    if left:
        L.append("  Zostaje poza zakresem: " + ", ".join(f"{NAMES[k]} {fmt(best[6][k], k)} [{rngs(k)}]" for k in left))
        if "kneeTop" in left and "kneeBottom" in keys and M["kneeBottom"].get("range"):
            s5 = state(5, 0, 0, 0)
            dt, db = (s5["kneeTop"] - base["kneeTop"]) / 5, (s5["kneeBottom"] - base["kneeBottom"]) / 5
            need = (now["kneeTop"] - M["kneeTop"]["range"][1]) / -dt if dt < 0 else None
            if need:
                L.append(f"  Dlaczego: kolano u góry spada tylko o {-dt * 10:.1f}° na 10 mm siodła w górę; do {M['kneeTop']['range'][1]}° trzeba by ok. {need:.0f} mm, "
                         f"a wtedy kolano na dole miałoby {now['kneeBottom'] + db * need:.0f}° (norma od {M['kneeBottom']['range'][0]}°). "
                         f"Wysokość siodła rozstrzyga kolano na dole — kolano u góry zostaje do obserwacji.")
    if hold_f:
        L.append(f"  Łokieć ma {now['elbow']:.0f}° — ruchów kierownicy do przodu nie rozważam (ręce by się wyprostowały).")
    # Symulacja liczy jedną pozycję; „Wynik z rachunku” patrzy na wszystkie (np. biodro w najniższym chwycie). Różnicę mówię wprost.
    vb = next((x for x in R.get("verdict", []) if x.get("key") == "bar"), None)
    if vb and vb.get("level") == "warn" and not (best[4] or best[5]) and not best[2]:
        L.append(f"  Uwaga: „Wynik z rachunku” ze wszystkich pozycji mówi o kierownicy: {vb['text']} ({vb.get('why', '')}). "
                 f"Ta symulacja widzi tylko pozycję „{p['name']}” — obowiązuje wynik ze wszystkich pozycji.")
    print("\n".join(L))
    out = {"position": p["name"], "now": now, "weights": {k: wt(k) for k in keys}, "edge": edge, "sensitivity": sens,
           "best": {"move": dict(zip(("saddleUp", "saddleBack", "barFwd", "barUp"), best[2:6])), "text": move(*best[2:6]), "angles": best[6],
                    "allInRange": best[0] == 0, "penaltyNow": p_now, "penalty": best[0], "outOfRange": left},
           "model": {"thigh": thigh, "shank": shank, "upperArm": Lu, "forearm": Lf, "ankleOffset": off, "calibration": cal, "torsoFollowsBar": True}}
    json.dump(out, open(opt.get("json") or os.path.join(d, "symulacja.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
