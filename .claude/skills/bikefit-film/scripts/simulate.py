#!/usr/bin/env python3
"""Symulacja ustawienia roweru: estymacja łączna siodła i kierownicy na modelu zawodnika z tego filmu.

  simulate.py <katalog> [--json PLIK] [--step MM] [--bike trainer|road|mtb] [--bar off]
                        [--saddle-h MM] [--saddle-x MM] [--bar-h MM] [--bar-x MM]

--saddle-h … --bar-x (znaki jak w wynik.py i picture.py: plus = w górę / do przodu) — kąty dla podanego ustawienia zamiast
szukania najlepszego: gdy decyzja jest inna niż estymacja albo użytkownik przestawił rower po swojemu. Pominięte = 0.

--bike road / mtb — rower z kołami: kierownicę opisuję podkładkami i mostkiem. Rachunek jest na każdym rowerze ten sam: siodło ustawia noga
(kolano na dole, u góry, nad pedałem), a kierownicę — tułów, biodro i bark do nadgarstka (23.12).

<katalog> to wynik analyze.js (result.json, keyframes.json). Zmieniamy tylko siodło (wysokość wzdłuż rury podsiodłowej,
przód–tył po szynach) i kierownicę (dłonie wyżej/niżej, dalej/bliżej) — nigdy korbę.

Model 2D, osobny dla każdej pozycji z filmu (klamki, górny chwyt, dolny chwyt, aero): długości odcinków ciała z filmu, pedał
na okręgu korby, kostka sztywno przy pedale, kolano i łokieć z kinematyki odwrotnej dwóch odcinków. Kolano „na dole” to
kolano przy korbie pionowo w dół (6:00). Tułów obraca się wokół biodra za dłońmi, a łokieć zostaje ugięty jak teraz
(to wybór zawodnika — kierownica go nie zmienia). Do decyzji tułów i bark do nadgarstka liczę przy łokciu w normie (łokieć poza
normą przycięty do najbliższej granicy — jak strona, geom.js elbowNorm); kąty „po zmianie” na wydruku też są takie, a w
symulacja.json są dodatkowo kąty przy łokciu jak na filmie („afterAsFilmed”).

Estymacja idzie krok po kroku, co 1 mm (--step zmienia): najpierw siodło (w górę / w dół, do przodu / do tyłu), potem kierownica (w górę / w dół,
dalej / bliżej). W każdym kroku wybieram ruch, który najbardziej poprawia wynik we WSZYSTKICH pozycjach naraz, i liczę od nowa — aż żaden nie
pomaga. Wynik to suma ważona (wagi kątów z silnika; pozycje z wagą czasu jazdy):
  · kąt poza zakresem i martwą strefą — kara twarda;
  · kąt nogi, który dziś jest poza zakresem, ciągnę dalej, w głąb zakresu (kolano na dole 30% szerokości, reszta 10%), żeby po
    zmianie nie siedział na samej granicy, a kąt nogi w normie — słabiej — ku środkowi zakresu (±10% szerokości);
  · każdy milimetr ruchu kosztuje odrobinę, więc model nie rusza niczego bez zysku.
Potem ciągnę ku środkowi normy (23.12, życzenie właściciela): część roweru, którą i tak trzeba ruszyć, idzie tam od razu, a dla tej, która może
zostać, wypisuję nieobowiązkową podpowiedź „MOŻNA LEPIEJ” (w symulacja.json: better) — co 5 mm i tylko, gdy poprawa ma co najmniej 2°.
Ruch kierownicy do przodu odpada, gdy łokieć na klamkach jest 5° przed górną granicą swojego zakresu (szosa: 155°).
Wynik podaję jako sumę ruchów — do przestawienia naraz; potem nowy film i korekty mniejszymi krokami. Zmiany kątów są
pewne do ok. 1–2°, liczby bezwzględne mają niepewność pomiaru z filmu.
Wydruk i <katalog>/symulacja.json.
"""
import json, math, os, sys

NAMES = {"kneeBottom": "kolano na dole", "kneeTop": "kolano u góry", "hipTop": "biodro u góry", "kops": "kolano względem osi pedału",
         "torso": "tułów", "shoulderWrist": "bark do nadgarstka", "shoulder": "bark do łokcia", "elbow": "łokieć"}
POS_W = {"hoods": 5, "drops": 3, "tops": 2, "aero": 1, "clip": 5}  # waga pozycji = czas jazdy w niej (jak POS_W w motion.js)
WD = {"kneeBottom": 3, "hipTop": 2, "kneeTop": 1.5, "torso": 1.5, "shoulderWrist": 1, "kops": 1, "elbow": 0, "shoulder": 0}  # jak WEIGHTS w geom.js
LEG, ARM = ("kneeBottom", "kneeTop", "kops"), ("hipTop", "torso", "shoulderWrist", "shoulder", "elbow")
INFO_K = ("shoulder", "elbow")  # tylko do wglądu: nie wchodzą do rachunku (ustalenie właściciela 22.12)
NORM_HIP = False                # jak geom.js: biodro przy łokciu w normie dopiero po decyzji właściciela
NORM_K = ("torso", "shoulderWrist") + (("hipTop",) if NORM_HIP else ())  # do decyzji przy łokciu w normie
MARGIN = {"kneeBottom": 0.3}      # jak głęboko w zakres ciągnę kąt, który dziś jest poza nim (część szerokości zakresu); reszta 0,1
ELBOW_FULL = 165                  # jak w geom.js: dla zakresu bez górnej granicy; inaczej górna granica łokcia − 5°
MIN_MOVE = 5.0  # najmniejszy ruch, jaki zalecam (mm)
LITTLE = 0.5    # tyle kary (ok. 1/3° kolana u góry) nie uzasadnia osobnego ruchu
HARD, REG, IDEAL, BAND = 4.0, 0.01, 0.3, 0.1  # kara twarda za wyjście z zakresu; koszt 1 mm ruchu; ciągnięcie ku środkowi zakresu (±10% szerokości i martwa strefa)
IDEAL_K = ("kneeBottom", "kneeTop", "kops")  # noga: tylko te kąty ciągną w głąb zakresu i ku środkowi; reszta — tylko kara za wyjście z normy (jak geom.js LEG_IDS)
LIM = {"su": 40, "sb": 30, "bf": 80, "bu": 80}
NET = (8, 10, 20, 20)  # oczka rzadkiej siatki (mm), jak PLAN.net w geom.js
# „Możesz lepiej” (życzenie właściciela, 23.12: ciągnij do środka normy, nawet gdy człowiek jest w normie; może nie zmieniać, ale jak zmieni o tyle, poprawi
# widełki). Jak PLUS w geom.js: cap — najwyżej tyle mm ponad werdykt (kierownica razem z nim), podpowiedź co 5 mm, poprawa od 2°, najmniejszy zysk ważony.
PLUS = {"reg": 0.05, "cap": (20, 10, 20, 30), "step": 5.0, "gain": 2.0, "score": 1.5}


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


def build(R, Kf, P, pi):
    """Model jednej pozycji: funkcja stan(su, sb, bf, bu) → kąty, i stan wyjściowy. None, gdy brak klatki albo okręgu korby."""
    p = P[pi]; M = p["m"]; body = p.get("body") or {}
    job = next((j for j in Kf if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith("-dol.png")), None)
    if not job or not job.get("crank") or "kneeBottom" not in M or not all(n in job["pts"] for n in ("hip", "shoulder", "elbow", "wrist", "knee", "ankle")):
        return None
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

    def leg(H):
        hi = (-1, None); kx = None; k6 = None
        for q in range(0, 360, 2):
            t = math.radians(q); A = (crank * math.sin(t) + off[0], crank * math.cos(t) + off[1])
            Kn = max(mid(H, A, thigh, shank), key=lambda z: z[0])  # kolano z przodu
            f = 180 - ang(H, Kn, A)
            if f > hi[0]: hi = (f, Kn)
            if q == 90: kx = Kn[0] - crank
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

    def state(su, sb, bf, bu, D=None):
        dH = (seat[0] * su - sb, seat[1] * su)
        key = (su, sb)
        if key not in legs:
            legs[key] = leg((hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1]))
        kb, kt, Ktop, kx = legs[key]
        H = (hip0[0] + dH[0], hip0[1] + dH[1]); S = (S0[0] + dH[0], S0[1] + dH[1]); W = (W0[0] + bf, W0[1] + bu)
        D = D0 if D is None else D  # ugięcie łokcia stałe — jak na filmie albo z normy (do decyzji); za dłońmi idzie tułów (jak estimate() w geom.js)
        cands = mid(H, W, Lt, D) if abs(Lt - D) < math.dist(H, W) < Lt + D else ()
        if cands: S = min(cands, key=lambda z: math.dist(z, S))  # tułów obraca się wokół biodra do nowego miejsca dłoni
        E = min(mid(S, W, Lu, Lf), key=lambda z: z[1])  # łokieć pod linią bark–dłoń
        Hc = (hip0[0] + seat[0] * cal + dH[0], hip0[1] + seat[1] * cal + dH[1])
        return {"kneeBottom": kb, "kneeTop": kt, "kops": kx, "hipTop": ang((Hc[0] + S[0] - H[0], Hc[1] + S[1] - H[1]), Hc, Ktop),
                "shoulder": ang(H, S, E), "shoulderWrist": ang(H, S, W), "elbow": ang(S, E, W), "torso": math.degrees(math.atan2(S[1] - H[1], S[0] - H[0]))}

    # łokieć poza normą tej pozycji: do decyzji przycięty do najbliższej granicy (model ma zmierzony łokieć przy D0 — skala wyżej);
    # lemondka — bez przeliczania (ciężar na łokciach, jak geom.js)
    el_ = M.get("elbow") or {}; r_ = el_.get("range"); eN = None; DN = None
    if p["kind"] != "clip" and el_.get("v") is not None and r_ and r_[0] is not None and r_[1] is not None:
        e_ = min(max(el_["v"], r_[0]), r_[1])
        if abs(e_ - el_["v"]) >= 0.5:
            eN = e_; DN = math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * math.cos(math.radians(eN)))
    stateN = (lambda su, sb, bf, bu: state(su, sb, bf, bu, DN)) if DN else state
    return dict(i=pi, name=p["name"], kind=p["kind"], M=M, state=state, stateN=stateN, base=state(0, 0, 0, 0), elbowNorm=eN,
                info=dict(thigh=thigh, shank=shank, upperArm=Lu, forearm=Lf, ankleOffset=off, calibration=cal, ankleCircle=bool(AC)))


def move_text(su, sb, bf, bu):
    g = lambda v: f"{abs(v):g}"
    parts = []
    if su or sb: parts.append("siodło " + ", ".join(x for x in (f"{g(su)} mm {'w górę' if su > 0 else 'w dół'}" if su else "", f"{g(sb)} mm {'do tyłu' if sb > 0 else 'do przodu'}" if sb else "") if x))
    if bf or bu: parts.append("kierownica " + ", ".join(x for x in (f"{g(bu)} mm {'w górę' if bu > 0 else 'w dół'}" if bu else "", f"{g(bf)} mm {'do przodu' if bf > 0 else 'do tyłu'}" if bf else "") if x))
    return "; ".join(parts) or "bez zmian"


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
    STEP = max(0.5, float(opt.get("step", 1)))
    mods = [m for m in (build(R, Kf, P, k) for k in range(len(P))) if m]
    if not mods:
        sys.exit("Brak klatki z pedałem na dole, okręgu korby albo kąta kolana — symulacja niemożliwa.")
    lead = next((m for m in mods if m["kind"] == "hoods"), mods[0])  # noga i siodło: z pozycji na klamkach
    foot_ok = (R.get("quality", {}).get("crank") or {}).get("rms", 1) <= 0.1

    # Co oceniam. Noga pracuje w każdym chwycie tak samo, a siodło jest jedno: kolano na dole i u góry to średnia ze wszystkich
    # pozycji (zmiany z modelu pozycji prowadzącej), kolano względem osi pedału — tylko z klamek i tylko przy pewnym torze stopy.
    # Biodro, tułów, bark i łokieć — osobno w każdej pozycji, z jej zakresami, z wagą czasu jazdy (klamki 1, dolny 0,6, na kierownicy 0,4, aero 0,2).
    terms = []
    def add(m, k, now, pw):
        q = m["M"].get(k) or {}
        if q.get("v") is None or not q.get("range"): return
        w = q.get("w"); w = WD.get(k, 1) if w is None else w  # waga 0 (łokieć, bark do łokcia) to też waga
        terms.append(dict(m=m, k=k, now=now, r=q["range"], w=w, pw=pw, unit="mm" if k == "kops" else "°", sd=q.get("sd") or 0))
    for k in LEG:
        if k == "kops":
            if foot_ok and lead["kind"] == "hoods": add(lead, k, (lead["M"].get(k) or {}).get("v"), 1.0)
            continue
        vs = [(q["m"][k]["v"], POS_W.get(q["kind"], 5)) for q in P if (q["m"].get(k) or {}).get("v") is not None]
        if vs: add(lead, k, sum(v * w for v, w in vs) / sum(w for _, w in vs), 1.0)  # średnia ważona czasem jazdy w pozycji
    for m in mods:
        for k in ARM: add(m, k, (m["M"].get(k) or {}).get("v"), POS_W.get(m["kind"], 5) / 5)  # klamki 1, dolny 0,6, na kierownicy 0,4, aero 0,2

    def raw(t, v):
        lo, hi = t["r"]
        return max((lo - v) if lo is not None else 0, (v - hi) if hi is not None else 0, 0)
    def val(t, x):  # do decyzji: tułów i bark do nadgarstka przy łokciu w normie
        st_ = t["m"]["stateN"] if t["k"] in NORM_K else t["m"]["state"]
        return t["now"] + (st_(*x)[t["k"]] - t["m"]["base"][t["k"]])
    def vf(t, x):   # z łokciem jak na filmie (do wglądu)
        return t["now"] + (t["m"]["state"](*x)[t["k"]] - t["m"]["base"][t["k"]])
    for t in terms:
        t["v0"] = val(t, (0.0, 0.0, 0.0, 0.0))  # teraz, do decyzji
        # martwa strefa ważona czasem jazdy w pozycji (jak motion.js): w pozycji rzadkiej kąt musi wyjść dalej za granicę,
        # żeby ruszać siodło albo kierownicę — aero na klamkach (waga 0,2) dopiero 10° za granicą, dolny chwyt (0,6) 3,3°
        # kolano nad pedałem z filmu: zmiana dopiero ponad 20 mm poza zakresem (pomiar różni się między nagraniami o 2–3 cm) — jak
        # wynik z filmu (motion.js) i strona (geom.js, tol)
        db = (20 if t["k"] == "kops" else 2) / max(0.2, t["pw"])
        lo, hi = t["r"]; t["over0"] = raw(t, t["v0"])
        # Martwa strefa to dokładność pomiaru: wyjście poza normę o tyle nie jest powodem ani do ruchu, ani do jego wstrzymania — dla tułowia, biodra,
        # barku do nadgarstka i kolana nad pedałem po obu stronach normy (od 23.12). Przedtem tylko dla kąta, który już był za granicą, więc ten sam
        # film 4 w Full HD (kolano 38 mm za osią, w normie) dostawał siodło 17 mm w górę i 11 do przodu, a w małej kopii (41 mm, tuż za nią) 8 mm w
        # górę. Teraz w obu, i w ich odbiciach, 16–17 mm w górę — tyle co film 5 z tym samym siodłem.
        # Kolano na dole i u góry: tylko po tej stronie, po której już wyszło — film 5 dostawał 28 mm w górę i kolano 31° (norma od 33°) „za
        # darmo”, byle poprawić kolano u góry (22.12).
        both = t["k"] not in ("kneeBottom", "kneeTop")
        t["dlo"] = db if lo is not None and (both or t["v0"] < lo) else 0; t["dhi"] = db if hi is not None and (both or t["v0"] > hi) else 0
        t["db0"] = db                                                            # do ideału: różnica w martwej strefie to „zostaw”
        t["out0"] = t["over0"] > db                                             # dziś poza zakresem i martwą strefą
        wd = (hi - lo) if lo is not None and hi is not None else 25
        t["mg"] = MARGIN.get(t["k"], 0.1) * wd
        t["scale"] = 0.2 if t["k"] == "kops" else 1.0                           # 5 mm = 1°
        t["in0"] = max((lo + t["mg"] - t["v0"]) if lo is not None else 0, (t["v0"] - hi + t["mg"]) if hi is not None else 0, 0)
        # O wysokości siodła rozstrzyga kolano na dole: gdy siodło rusza dla innego kąta (zwykle kolana u góry), kolano na dole nie może
        # wejść w brzeg normy (30% szerokości) głębiej, niż jest teraz. Gdy samo jest wyraźnie poza normą, pilnuje tego „inner” w cost().
        t["glo"], t["ghi"] = (max(0, lo + t["mg"] - t["v0"]), max(0, t["v0"] - hi + t["mg"])) if t["k"] == "kneeBottom" and not t["out0"] and lo is not None and hi is not None else (None, None)

    def left_of(t, v):  # ile kąt wychodzi poza normę i martwą strefę
        lo, hi = t["r"]
        return max(0.0, lo - v - t["dlo"] if lo is not None else 0, v - hi - t["dhi"] if hi is not None else 0)
    def out_of(t, v):  # to samo do rachunku: bez kąta, dla którego roweru nie ruszam (free — bark do nadgarstka przy prawie prostych rękach)
        return left_of(t, max(v, t["r"][0])) if t.get("free") else left_of(t, v)
    # Kto za co odpowiada (23.12, uwaga właściciela: „to głównie noga, a pozycja wyścigowa wiąże się bardziej z tułowiem i rękami”; tak samo
    # geom.js estimate): o siodle decyduje tylko noga — kolano na dole, u góry i nad pedałem — a tułów, biodro i bark do nadgarstka ustawia
    # kierownica. Przedtem wszystko liczyło się razem i siodło szło w górę także po to, żeby obniżyć tułów.
    def leg_term(t, v):
        lo, hi = t["r"]; e = out_of(t, v) * HARD
        if t["out0"]: e += max((lo + t["mg"] - v) if lo is not None else 0, (v - hi + t["mg"]) if hi is not None else 0, 0)  # poza zakresem — mocno w głąb
        if t["glo"] is not None: e += max(0.0, lo + t["mg"] - v - t["glo"]) + max(0.0, v - hi + t["mg"] - t["ghi"])
        # ku środkowi zakresu (ideał), dopiero poza martwą strefą; kąt tuż za granicą zostaje
        if lo is not None and hi is not None and not (0 < t["over0"] <= t["db0"]):
            e += IDEAL * max(0.0, abs(v - (lo + hi) / 2) - max(BAND * (hi - lo), t["sd"]) - t["db0"])
        return t["w"] * t["pw"] * t["scale"] * e
    legs, body = [t for t in terms if t["k"] in LEG], [t for t in terms if t["k"] not in LEG and t["k"] not in INFO_K]  # bark do łokcia i łokieć tylko do wglądu (22.12)
    sum_out = lambda ts, x: sum(t["w"] * t["pw"] * t["scale"] * out_of(t, val(t, x)) for t in ts)
    def seat_cost(x): return REG * (abs(x[0]) + abs(x[1])) + sum(leg_term(t, val(t, (x[0], x[1], 0.0, 0.0))) for t in legs)
    def seat_pen(x): return sum_out(legs, (x[0], x[1], 0.0, 0.0))
    def bar_pen(x): return sum_out(body, x)
    def bar_cost(x): return REG * (abs(x[2]) + abs(x[3])) / 2 + HARD * bar_pen(x)  # czy trzeba: ile kąty wychodzą poza normę i martwą strefę
    def bar_edge(x):  # ile: gdy kierownica musi ruszyć, kąt wchodzi do samej normy — do brzegu martwej strefy zostawał po ruchu 2° za nią, na żółto (23.12)
        return REG * (abs(x[2]) + abs(x[3])) / 2 + HARD * sum(t["w"] * t["pw"] * t["scale"] * (raw(t, v) if t["out0"] and not t.get("free") else out_of(t, v)) for t in body for v in (val(t, x),))
    def cost(x): return seat_cost(x) + bar_cost(x)
    def penalty(x): return sum_out(legs + body, x)  # jak na wydruku analyze.js: waga × przekroczenie ponad martwą strefę, pozycje z wagą czasu jazdy

    el = next((t for t in terms if t["m"] is lead and t["k"] == "elbow"), None)
    elbow_full = el["r"][1] - 5 if el and el["r"] and el["r"][1] is not None else ELBOW_FULL
    hold_f = bool(el and el["now"] >= elbow_full)
    # prawie proste ręce blokują wszystko, co oddala dłonie od biodra: kierownicę do przodu, a tak samo siodło do tyłu; wyjątek: kolano za
    # daleko przed osią pedału (jak geom.js estimate)
    kp = next((t for t in terms if t["k"] == "kops"), None)
    hold_b = hold_f and not (kp and kp["out0"] and kp["r"][1] is not None and kp["v0"] > kp["r"][1])
    # Bark do nadgarstka pod normą przy prawie prostych rękach nie rusza roweru (jak geom.js estimate): otwiera się, gdy dłonie oddalają się od
    # biodra, a tego przy prostych rękach nie robię; sama kierownica w dół to ok. 1° na 50 mm i tułów 5° niżej (zdjęcia z 21.12).
    for t in terms:
        t["free"] = bool(hold_f and t["k"] == "shoulderWrist" and t["m"] is lead and t["r"][0] is not None and t["r"][0] - t["v0"] > t["db0"])
    en_ = [m for m in mods if m.get("elbowNorm") is not None]
    DIRS = [(1, 0, 0, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, -1, 0, 0), (0, 0, 1, 0), (0, 0, -1, 0), (0, 0, 0, 1), (0, 0, 0, -1),
            (1, 1, 0, 0), (1, -1, 0, 0), (-1, 1, 0, 0), (-1, -1, 0, 0), (0, 0, 1, 1), (0, 0, 1, -1), (0, 0, -1, 1), (0, 0, -1, -1)]
    lim = (LIM["su"], LIM["sb"], LIM["bf"], LIM["bu"])
    trace = []; zero = (0.0, 0.0, 0.0, 0.0); any_out = any(t["out0"] for t in terms)
    span = lambda q: sum(abs(v) for v in q)
    put = lambda q, j, v: tuple(v if i == j else w for i, w in enumerate(q))  # ten sam ruch, tylko oś j = v
    def stay(dv, off): return hold_f and dv[2] > 0 or hold_b and dv[1] > 0 or any(dv[j] for j in off)  # ruch niedozwolony; off — osie, które mają zostać
    def descend(x, fn, off, lm=None):  # osie: 0 siodło w górę, 1 do tyłu, 2 kierownica do przodu, 3 w górę; lm — granice ruchu
        c = fn(x); lm = lm or lim
        for _ in range(2000):
            best = None
            for dv in DIRS:
                if stay(dv, off): continue
                y = tuple(x[j] + dv[j] * STEP for j in range(4))
                if any(abs(y[j]) > lm[j] for j in range(4)): continue
                cy = fn(y)
                if best is None or cy < best[0]: best = (cy, y)
            if best is None or best[0] > c - 1e-6: break
            c, x = best
        return x
    def search(x, axes, fn, off, lm=None):  # samo zejście co 1 mm czasem utyka, więc drugi raz schodzę z najlepszego miejsca rzadkiej siatki całego zakresu (jak geom.js)
        lm = lm or lim; a = descend(x, fn, off, lm); p, q = axes; b = None
        grid = lambda j: range(-int(lm[j]), int(lm[j]) + 1, NET[j])
        for i in grid(p):
            for k in grid(q):
                y = put(put(x, p, float(i)), q, float(k))
                if stay(tuple(v - w for v, w in zip(y, x)), off): continue
                c = fn(y)
                if b is None or c < b[0]: b = (c, y)
        z = b and descend(b[1], fn, off, lm)
        return z if z and fn(z) < fn(a) - 0.05 else a
    # Jedna część roweru: axes — jej dwa ruchy, fn — koszt, pen — ile kąty wychodzą poza normę. Najlepszy ruch, a potem:
    #  · bez zbędnych: ruch, bez którego wynik jest prawie tak samo dobry (LITTLE), odpada — film 5: „siodło 11 mm do tyłu” dla 0,3°. Na większy
    #    zamieniam go tylko, gdy kąty są po nim wyraźnie bliżej normy (do 23.12 krótki film dostawał 30 mm do przodu zamiast 3 mm w dół);
    #  · bez drobnych: poniżej 5 mm to „zostaw” — mniej niż podziałka kierownicy i dokładność pomiaru; reszta liczy się wtedy bez niego. Wyjątek:
    #    mały ruch, który wyrównuje duży (siodło 30 mm do tyłu wydłuża nogę, więc 4 mm w dół są potrzebne) — 5 mm.
    def fit_part(x, axes, fn, pen, lock=()):
        off = tuple(j for j in range(4) if j not in axes or j in lock); x = search(x, axes, fn, off)
        for j in axes:
            if not x[j]: continue
            y = descend(put(x, j, 0.0), fn, off + (j,))
            if fn(y) <= fn(x) + LITTLE if span(y) <= span(x) else fn(y) < fn(x) and pen(y) < pen(x) - LITTLE: x, off = y, off + (j,)
        for _ in range(4):
            sm = [i for i in axes if x[i] and abs(x[i]) < MIN_MOVE]
            if not sm: break
            j = min(sm, key=lambda i: abs(x[i])); z, up = put(x, j, 0.0), put(x, j, MIN_MOVE if x[j] > 0 else -MIN_MOVE)
            y = descend(z, fn, off + (j,)); y = z if span(y) > span(x) else y
            if any(abs(z[i]) >= MIN_MOVE for i in axes) and pen(y) > pen(up) + LITTLE: x = up
            else: x, off = y, off + (j,)
        return tuple(0.0 if j in axes and abs(v) < MIN_MOVE else v for j, v in enumerate(x))
    # Najpierw siodło — na każdym rowerze. Potem kierownica, tylko gdy tułów, biodro albo bark do nadgarstka zostają poza normą, i tylko tyle, ile
    # trzeba do normy. Nie dla łokcia ani barku do łokcia (waga 0 — ugięcie to wybór zawodnika) i nie dla kąta, który już jest w normie.
    # Przód–tył siodła tylko z pomiarem kolana nad pedałem (bez niego nic by go nie pilnowało) — jak strona (geom.js estimate).
    saddle_first = True
    wheels = (opt.get("bike") or "trainer") in ("road", "mtb", "szosa")  # z kołami: kierownicę opisuję podkładkami i mostkiem
    bar_off = opt.get("bar") == "off"  # --bar off: kierownica zostaje (decyzja: zysk z jej ruchu za mały albo niepewny)
    # podane ustawienie (decyzja) zamiast szukania: te same kąty trafiają do symulacja.json, więc paski w filmikach i edytorze mówią to samo co decyzja
    given = any(k in opt for k in ("saddle-h", "saddle-x", "bar-h", "bar-x"))
    if given:
        g_ = lambda k: float(str(opt.get(k, 0)).replace(",", "."))
        x = (g_("saddle-h"), -g_("saddle-x") + 0.0, g_("bar-x"), g_("bar-h"))
    else:
        x = fit_part(zero, (1, 0), seat_cost, seat_pen, () if kp else (1,))
        if x[0] or x[1]: trace.append({"what": "siodło", "from": zero, "to": x})
        if not bar_off and bar_pen(x) > 0.15:
            y = fit_part(x, (2, 3), bar_cost, bar_pen)
            if (y[2] or y[3]) and bar_pen(y) < bar_pen(x) - 0.3:
                y = descend(y, bar_edge, tuple(j for j in range(4) if j < 2 or not y[j])); trace.append({"what": "kierownica", "from": x, "to": y}); x = y
    # ── ku środkowi normy (PLUS) ── z — ruch ponad werdykt; żaden kąt nie może przez niego wyjść z normy ani odejść od niej dalej. Tak samo geom.js.
    # Kolano nad pedałem z filmu ma dokładność 2–3 cm, więc do środka nie ciągnie. Tułów i bark do nadgarstka liczę i tak, jak na filmie, i przy
    # łokciu w normie: ruch ma poprawiać jedno i drugie. O tym, czy podpowiadać, decydują klamki; pozostałe chwyty liczą się w rachunku ze swoją wagą.
    far = [dict(t=t, mid=(t["r"][0] + t["r"][1]) / 2, w=t["w"] * t["pw"] * t["scale"] / ((t["r"][1] - t["r"][0]) / 2)) for t in legs + body
           if t["k"] != "kops" and t["w"] and not t["free"] and t["r"][0] is not None and t["r"][1] is not None]
    both = lambda p, q: tuple(a + b for a, b in zip(p, q))
    try: conf = json.load(open(os.path.join(d, "lustro.json"), encoding="utf8")).get("hint")  # podpowiedź potwierdzona w obu przebiegach (lustro.js)
    except (OSError, ValueError): conf = None
    def plus(axes, frm, ref, need, fixed=None):  # frm — skąd zaczynam (po werdykcie i po podpowiedzi dla siodła), ref — kąt „teraz” do pokazania; fixed — ruch z lustra
        seat_p = axes[0] < 2; F = [f for f in far if (f["t"]["k"] in LEG) == seat_p]; mine = legs if seat_p else body
        if not F: return None
        slack = lambda t: t["db0"] if t["k"] == "kops" or t["pw"] < 1 else 0.0  # umowna reguła i rzadkie chwyty: w swojej martwej strefie
        raw0 = {id(t): max(raw(t, val(t, frm)), slack(t)) for t in mine}
        worse = lambda x_: sum(t["w"] * t["pw"] * t["scale"] * max(0.0, raw(t, val(t, x_)) - raw0[id(t)]) for t in mine)
        cap = tuple(0 if j not in axes or j == 1 or (need and not frm[j]) else max(0, min(PLUS["cap"][j] - (abs(frm[j]) if need and j > 1 else 0), lim[j] - abs(frm[j]))) for j in range(4))
        def fn(z):
            if need and any(v * frm[j] < 0 for j, v in enumerate(z)): return float("inf")
            x_ = both(frm, z)
            return sum(f["w"] * ((val(f["t"], x_) - f["mid"]) ** 2 + (vf(f["t"], x_) - f["mid"]) ** 2) / 2 for f in F) + PLUS["reg"] * span(z) + 20 * worse(x_)
        def run(on):
            off = tuple(j for j in range(4) if not cap[j] or j not in on); z = fixed or search(zero, axes, fn, off, cap)
            for j in on:
                if z[j] and not fixed:
                    y = descend(put(z, j, 0.0), fn, off + (j,), cap)
                    if fn(y) <= fn(z) + LITTLE: z = y
            if need: return dict(z=z, c=fn(z)) if any(z) else None
            st = PLUS["step"]; to = lambda k: tuple(math.copysign(math.floor(abs(v) / st + k) * st, v) + 0.0 for v in z)  # podpowiedź co 5 mm
            if not fixed: z = to(0.5) if worse(both(frm, to(0.5))) <= worse(both(frm, z)) + 0.05 else to(0.0)
            if not any(z): return None
            x_ = both(frm, z); gain = []
            for f in F:
                t, md = f["t"], f["mid"]
                if t["m"] is not lead: continue
                a0, a1, n0, n1 = vf(t, frm), vf(t, x_), val(t, frm), val(t, x_); by = abs(a0 - md) - abs(a1 - md)
                gain.append(dict(key=t["k"], mid=md, now=round(vf(t, ref), 1), after=round(a1, 1), by=round(by, 2), ok=abs(a0 - md) >= PLUS["gain"] and by >= PLUS["gain"] and abs(n0 - md) >= abs(n1 - md), spoils=by < -1 and abs(a1 - md) > PLUS["gain"]))
            c = fn(z)
            return dict(z=z, c=c, gain=[g for g in gain if g["by"] >= 1]) if fn(zero) - c >= PLUS["score"] and any(g["ok"] for g in gain) and not any(g["spoils"] for g in gain) else None
        # siodło: wysokość; kierownica: jeden ruch, ten, który daje więcej — dwa naraz (w dół i do tyłu) walczą ze sobą o 1–2°
        return run(axes) if need or fixed or seat_p else min((q for q in (run((j,)) for j in axes) if q), key=lambda q: q["c"], default=None)
    hint, gains = zero, {}
    for part, axes in (("saddle", (1, 0)), ("bar", (2, 3))):
        need = any(x[j] for j in axes)
        if need and given or part == "bar" and (bar_off or not need and hold_f): continue  # prawie proste ręce: najpierw ugnij łokcie, tułów zejdzie sam
        fix = tuple(float(v) if j in axes else 0.0 for j, v in enumerate(conf)) if conf and not need else None
        if fix and not any(fix): continue
        q = plus(axes, x if need else both(x, hint), x, need, fix)
        if not q: continue
        if need:
            x = both(x, q["z"])
            for s_ in reversed(trace):
                if s_["what"] == ("siodło" if part == "saddle" else "kierownica"): s_["to"] = x; break
        else: hint, gains[part] = both(hint, q["z"]), q["gain"]
    bar_needed = not given and bool(x[2] or x[3])
    best_x = x
    arms = next((t for t in terms if t["free"] and left_of(t, val(t, x)) > 0.15), None)  # zostaje pod normą, bo ręce są prawie proste — do wyjaśnienia
    fmt = lambda v, k: (f"{v:+.0f} mm" if k == "kops" else f"{v:.0f}°")
    def rngs(t):
        lo, hi = t["r"]
        return f"{lo:g}…{hi:g}" if lo is not None and hi is not None else (f"do {hi:g}" if hi is not None else f"od {lo:g}")
    mark = lambda t, v: " !" if left_of(t, v) > 0.15 else (" ~" if raw(t, v) > 0.15 else "")
    def one(t, x_):  # kąt jak na filmie; tułów i bark do nadgarstka przy łokciu poza normą — także wartość do decyzji
        v, vd = vf(t, x_), val(t, x_)
        n_ = f" (przy łokciu {t['m']['elbowNorm']:.0f}°: {fmt(vd, t['k'])})" if t["k"] in NORM_K and t["m"].get("elbowNorm") is not None else ""
        return f"{NAMES[t['k']]} {fmt(v, t['k'])}{n_} [{rngs(t)}]{mark(t, vd)}"
    def line(x_, only=None):
        out = []
        legs_ = [t for t in terms if t["k"] in LEG]
        if legs_ and only is None: out.append("  noga: " + ", ".join(one(t, x_) for t in legs_))
        for m in mods:
            ts = [t for t in terms if t["m"] is m and t["k"] in ARM]
            if ts: out.append(f"  {m['name']}: " + ", ".join(one(t, x_) for t in ts))
        return out

    inf = lead["info"]
    L = [f"Model ({lead['name']}): udo {inf['thigh']:.0f}, goleń {inf['shank']:.0f}, ramię {inf['upperArm']:.0f}, przedramię {inf['forearm']:.0f} mm; korba {R['settings']['crank']:g} mm; "
         f"kostka {abs(inf['ankleOffset'][0]):.0f} mm {'za' if inf['ankleOffset'][0] < 0 else 'przed'} i {inf['ankleOffset'][1]:.0f} mm nad osią pedału" + ("" if inf["ankleCircle"] else " (typowa — brak okręgu kostki)"),
         f"Pozycje w modelu: {', '.join(m['name'] for m in mods)} (waga: klamki 1, dolny chwyt 0,6, na kierownicy 0,4, aero 0,2). Kolano: średnia ważona z pozycji — siodło jest jedno.",
         "", "Teraz:"] + line(zero)
    if not foot_ok: L.append("  (kolano względem osi pedału pominięte: tor stopy na nagraniu niepewny)")
    for m in en_:
        e0 = (m["M"].get("elbow") or {}).get("v")
        L.append(f"  {m['name']}: łokieć {e0:.0f}° poza normą — tułów i bark do nadgarstka liczę przy {m['elbowNorm']:.0f}° (ugięcie rąk to wybór zawodnika, nie rower)")
    L += ["", "Pojedyncze ruchy o 10 mm (zmiana kątów na klamkach; tułów idzie za kierownicą):"]
    sens = {}
    for lab, args in (("siodło 10 mm w górę", (10, 0, 0, 0)), ("siodło 10 mm do tyłu", (0, 10, 0, 0)), ("kierownica 10 mm do przodu", (0, 0, 10, 0)), ("kierownica 10 mm w górę", (0, 0, 0, 10))):
        s1 = lead["state"](*args); dlt = {k: round(s1[k] - lead["base"][k], 1) for k in NAMES}
        sens[lab] = dlt
        L.append(f"  {lab:27s} " + ", ".join(f"{NAMES[k]} {v:+.1f}" for k, v in dlt.items() if abs(v) >= 0.3))
    L.append("")
    p0, p1 = penalty(zero), penalty(best_x)
    if given:
        L.append(f"USTAWIENIE PODANE (kara {p0:.1f} → {p1:.1f}): {move_text(*best_x)}")
        L.append("Kąty przy tym ustawieniu:")
        L += line(best_x)
    elif best_x == zero and not any_out:
        L.append("Wszystko w zakresach (z martwą strefą) — siodło i kierownica zostają.")
    elif best_x == zero and p0 <= 0.15:
        L.append("Siodło i kierownica zostają: kąty, które nimi ruszają, są w normie (z martwą strefą). Poza normą: " +
                 "; ".join(f"{NAMES[t['k']]} ({t['m']['name']}) {fmt(vf(t, zero), t['k'])} [{rngs(t)}]" for t in terms if left_of(t, t["v0"]) > 0.15) + ".")
    elif best_x == zero:
        L.append(f"Ważona kara {p0:.1f}, ale żaden ruch siodła i kierownicy jej nie zmniejsza bez wyprowadzenia z zakresu czegoś ważniejszego — zostaw.")
    else:
        L.append(f"Estymacja krok po kroku (co {STEP:g} mm, {sum(1 for _ in trace)} etapów):")
        for n_, sgm in enumerate(trace[:14]):
            dlt = tuple(sgm["to"][j] - sgm["from"][j] for j in range(4))
            kb = next((t for t in terms if t["k"] == "kneeBottom"), None)
            hp = min((t for t in terms if t["k"] == "hipTop"), key=lambda t: val(t, sgm["to"]) - (t["r"][0] or 0), default=None)
            tr = next((t for t in terms if t["m"] is lead and t["k"] == "torso"), None)
            eff = ", ".join(x_ for x_ in (f"kolano na dole {val(kb, sgm['to']):.0f}°" if kb else "", f"biodro ({hp['m']['name']}) {val(hp, sgm['to']):.0f}°" if hp else "", f"tułów na klamkach {val(tr, sgm['to']):.0f}°" if tr else "") if x_)
            L.append(f"  {n_ + 1}. {move_text(*dlt)} → {eff}; kara {penalty(sgm['to']):.1f}")
        if len(trace) > 14: L.append(f"  … i {len(trace) - 14} dalszych drobnych etapów")
        L.append("")
        L.append(f"ESTYMACJA ŁĄCZNA (kara {p0:.1f} → {p1:.1f}): {move_text(*best_x)}")
        L.append("Po zmianie:")
        L += line(best_x)
        left = [t for t in terms if left_of(t, val(t, best_x)) > 0.15 and t["k"] not in INFO_K]  # łokieć i bark do łokcia — tylko do wglądu
        if left:
            L.append("Zostaje poza zakresem: " + "; ".join(f"{NAMES[t['k']]}{'' if t['k'] in LEG else ' (' + t['m']['name'] + ')'} {fmt(val(t, best_x), t['k'])} [{rngs(t)}]" for t in left))
            if any(t["k"] == "kneeTop" for t in left):
                L.append("  Kolano u góry siodłem prawie się nie zmienia (ok. 1,5° na 10 mm), a wysokość siodła rozstrzyga kolano na dole — zostaje do obserwacji.")
        atlim = [n for n, v, m_ in (("siodło w pionie", best_x[0], lim[0]), ("siodło przód–tył", best_x[1], lim[1]), ("kierownica przód–tył", best_x[2], lim[2]), ("kierownica w pionie", best_x[3], lim[3])) if abs(v) >= m_]
        if atlim:
            L.append(f"Uwaga: {', '.join(atlim)} — estymacja doszła do granicy modelu ({'/'.join(str(l) for l in lim)} mm); to znaczy „ile się da”, a nie dokładna liczba.")
        L.append("Przestaw wszystko naraz, nagraj nowy film i dokoryguj mniejszymi krokami.")
    # podpowiedź: ruch, bez którego też jest dobrze, a z którym kąty są bliżej środka normy
    part_move = lambda part: tuple(v if (j < 2) == (part == "saddle") else 0.0 for j, v in enumerate(hint))
    def better_text(part):
        return move_text(*part_move(part)) + ": " + ", ".join(f"{NAMES[g['key']]} {g['now']:.0f} → {g['after']:.0f}° (środek normy {g['mid']:g}°)".replace(".", ",") for g in gains[part])
    if any(hint): L.append("MOŻNA LEPIEJ (nie trzeba): " + "; ".join(better_text(p_) for p_ in ("saddle", "bar") if p_ in gains) + ".")
    elif not given: L.append("Podpowiedzi ku środkowi normy nie ma: " + ("nie wychodzi i na filmie, i w jego odbiciu" if conf and not any(conf) else "zysk byłby mniejszy niż dokładność pomiaru") + (" (kierownica: najpierw ugnij łokcie)." if hold_f else "."))
    if hold_f:
        L.append(f"Łokieć na klamkach ma {el['now']:.0f}° — ruchów kierownicy do przodu nie rozważam (ręce by się wyprostowały).")
    V = {v.get("key"): v for v in R.get("verdict", [])}
    vs_, vb_ = V.get("saddle") or {}, V.get("bar") or {}
    if not given and ((isinstance(vs_.get("mm"), (int, float)) and abs(vs_["mm"] - best_x[0]) >= 8) or (isinstance(vb_.get("dy"), (int, float)) and (abs(vb_["dy"] - best_x[3]) >= 15 or abs(vb_.get("dx", 0) - best_x[2]) >= 15))):
        L.append("Uwaga: „Wynik z rachunku” (jednym strzałem, bez modelu) mówi inaczej — siodło: " + str(vs_.get("text", "—")) + "; kierownica: " + str(vb_.get("text", "—")) +
                 ". Estymacja liczy wszystko razem i po kolei na modelu, więc to ją bierz do przestawienia; różnicę powiedz wprost.")
    el_after = vf(el, best_x) if el else None
    elbow_tip = bool(el_after is not None and el_after >= elbow_full and best_x[2] > -5)
    if saddle_first and not given:
        L.append("Siodło liczę z nogi. " + (("Kierownica" + (" (podkładki pod mostkiem, długość mostka)" if wheels else "") + " — z tułowia, biodra i barku do nadgarstka: do normy i dalej ku jej środkowi, najwyżej do 30 mm razem.") if bar_needed
                 else "Kierownica zostaje: jej ruch nie wprowadziłby do normy niczego więcej." if bar_pen(best_x) > 0.15
                 else "Kierownica zostaje: tułów" + (" i biodro" if arms else ", biodro i bark do nadgarstka") + " są w normie (łokieć, bark do łokcia i kąt, który już jest w normie, jej nie ruszają)."))
        if arms:
            L.append(f"Bark do nadgarstka {val(arms, best_x):.0f}° zostaje pod normą {arms['r'][0]:.0f}–{arms['r'][1]:.0f}°: ręce są prawie proste, więc dalej kierownicy nie przesuwam, "
                     "a niżej prawie nie zmienia tego kąta, tylko pochyla tułów.")
    if elbow_tip:
        L.append(f"Łokieć {el_after:.0f}° — prawie prosty (norma {el['r'][0]:.0f}–{el['r'][1]:.0f}°). Model go nie zmienia, bo ugięcie to wybór zawodnika: " +
                 ("ugnij łokcie i rozluźnij barki." if arms else "najpierw ugnij łokcie i rozluźnij barki; jeśli się nie da, kierownica 10 mm do tyłu."))
    print("\n".join(L))
    after = {m["name"]: {t["k"]: round(val(t, best_x), 1) for t in terms if t["m"] is m and t["k"] in ARM} for m in mods}
    after_f = {m["name"]: {t["k"]: round(vf(t, best_x), 1) for t in terms if t["m"] is m and t["k"] in ARM} for m in mods}
    out = {"positions": [m["name"] for m in mods], "step": STEP,
           "now": {"leg": {t["k"]: round(t["now"], 1) for t in terms if t["k"] in LEG}, **{m["name"]: {t["k"]: round(t["now"], 1) for t in terms if t["m"] is m and t["k"] in ARM} for m in mods}},
           "nowForDecision": {m["name"]: {t["k"]: round(t["v0"], 1) for t in terms if t["m"] is m and t["k"] in NORM_K} for m in mods},
           "sensitivity": sens,
           "best": {"move": dict(zip(("saddleUp", "saddleBack", "barFwd", "barUp"), best_x)), "text": move_text(*best_x), "penaltyNow": round(p0, 2), "penalty": round(p1, 2), "cost": round(cost(best_x), 3),
                    "after": {"leg": {t["k"]: round(val(t, best_x), 1) for t in terms if t["k"] in LEG}, **after},
                    "afterAsFilmed": after_f, "elbowNorm": {m["name"]: m["elbowNorm"] for m in en_},
                    "atLimit": [abs(best_x[j]) >= lim[j] for j in range(4)], "elbowTip": elbow_tip, "armsLock": {"value": round(val(arms, best_x), 1), "range": arms["r"]} if arms else None, "given": given, "saddleFirst": saddle_first, "wheels": wheels, "barNeeded": bar_needed, "outOfRange": [{"key": t["k"], "position": None if t["k"] in LEG else t["m"]["name"], "value": round(val(t, best_x), 1), "range": t["r"]} for t in terms if left_of(t, val(t, best_x)) > 0.15]},
           # nieobowiązkowa podpowiedź: ruch ponad „best”, co zbliża do środka normy i kąty po niej (jak na filmie)
           "better": {"move": dict(zip(("saddleUp", "saddleBack", "barFwd", "barUp"), hint)), "text": move_text(*hint), "saddle": gains.get("saddle"), "bar": gains.get("bar"),
                      "after": {"leg": {t["k"]: round(vf(t, both(best_x, hint)), 1) for t in terms if t["k"] in LEG}, **{m["name"]: {t["k"]: round(vf(t, both(best_x, hint)), 1) for t in terms if t["m"] is m and t["k"] in ARM} for m in mods}}} if any(hint) else None,
           "trace": [{"what": s["what"], "to": dict(zip(("saddleUp", "saddleBack", "barFwd", "barUp"), s["to"])), "penalty": round(penalty(s["to"]), 2)} for s in trace],
           "model": dict(lead["info"], torsoFollowsBar=True, weights=WD, hard=HARD, reg=REG, margin=MARGIN, elbowNormFor=list(NORM_K))}
    json.dump(out, open(opt.get("json") or os.path.join(d, "symulacja.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
