#!/usr/bin/env python3
"""Sprawdzian z trzema naklejkami: o ile kolano na dole z narzędzia różni się u tej osoby od kolana mierzonego od krętarza.

  naklejki.py <film> <katalog z analyze.js> [--kolor zielony|pomarańczowy|różowy|żółty|biały|auto]

Badania mierzyły od krętarza (kolano 33–43°), a narzędzie szuka środka stawu (limbs.py) i ta sama noga wychodzi u niego prostsza. Norma 30–40° jest na to przeliczona: średnio o 3° (geom.js: TROCH).
Trzy kropki (krętarz, szpara stawu kolanowego, kostka boczna — gdzie nakleić: references/naklejki.md) mierzą tę różnicę u jednej osoby. To sprawdzian punktu biodra: wyniku nigdzie się nie dodaje.

Przybliżone stawy i położenie korby na każdej klatce są w ruch.json (punkty z landmarks.json po poprawkach analizy). W ich pobliżu szukam okrągłych plamek w kolorze naklejki, a z nich
biorę tę, która przez cały film wraca w to samo miejsce ciała. Zgięcie kolana z kropek i z narzędzia uśredniam na tych samych klatkach funkcją silnika (motion.js: wave) i czytam przy 6:00.

Wynik: <katalog>/naklejki.json i naklejki-kontrola.png. Kod wyjścia 3: pomiar niepewny — powód jest na wydruku, a liczby nie ma.
"""
import datetime, json, math, os, subprocess, sys
from pose import _seek, need, open_video

HERE = os.path.dirname(os.path.abspath(__file__))
ENG = next((d for d in (os.path.join(HERE, "..", "engine"), os.path.join(HERE, "..", "..", "..", "..", "fit", "js")) if os.path.exists(os.path.join(d, "motion.js"))), None)
KOLORY = {"zielony": 140, "żółty": 100, "pomarańczowy": 55, "różowy": 0, "biały": None}  # odcień w układzie Lab (stopnie); biały — sama jasność, a jasnych plamek jest wszędzie pełno
# nazwa; mm wokół punktu narzędzia, w których szukam; ile najdalej od niego może leżeć kropka przy 6:00; o ile może się w obrocie kołysać (na biodrze skóra i spodenki jeżdżą po kości)
STAWY = {"hip": ("na biodrze", 110, 80, 45), "knee": ("na kolanie", 75, 50, 25), "ankle": ("na kostce", 65, 45, 25)}
DOT = (5, 28)  # mm: szerokość plamki, którą biorę za naklejkę (kropki mają 10–20 mm; rozmycie je poszerza, zasłonięcie zwęża)
PX = 0.7       # px na mm: środek kropki i tak wychodzi do 1 mm, a mały wycinek liczy się szybko
# Najsłabsza plamka, najmniejszy udział klatek z kropką i ile razy mogą się różnić wielkością trzy kropki z jednego arkusza: (kolory, biały). Na 15 filmach bez naklejek kolorowa plamka wracała w to samo miejsce ciała najwyżej na 51% klatek, a biała na ponad 90% (paski na spodenkach)
WEAK, SEEN, ALIKE = (6, 20), (0.7, 0.85), (2.0, 1.35)
REVS, NOISE, SPLIT = 10, 4.0, 3.0  # najmniej obrotów; największy błąd kąta na jednej klatce (jak w analyze.js) i różnica między chwytami (stopnie)
LEG, RANGE = 5.0, 10.0             # ile różnicy mogą robić kolano i kostka (narzędzie myli się tam najwyżej o 1,5 cm) i ile cała różnica
NORM, USUAL = 3, (0, 6)            # o ile norma jest przeliczona z krętarza na środek stawu (geom.js: TROCH) i ile ta różnica ma u większości ludzi (13 nagranych kolarzy: 2,6 ± 2,2°)


def cut(img, x, y, r, k):
    """Wycinek o boku 2r px wokół (x, y), zmniejszony do skali k; poza kadrem czarny. → obraz, lewy górny róg, ile px klatki ma jego piksel"""
    import cv2, numpy as np
    x0, y0, S = int(round(x)) - r, int(round(y)) - r, 2 * r
    c = np.zeros((S, S, 3), np.uint8)
    a, b, p, q = max(0, x0), max(0, y0), min(img.shape[1], x0 + S), min(img.shape[0], y0 + S)
    if p > a and q > b:
        c[b - y0:q - y0, a - x0:p - x0] = img[b:q, a:p]
    z = max(8, round(S * min(1.0, k)))
    return cv2.resize(c, (z, z), interpolation=cv2.INTER_AREA), x0, y0, S / z


def spots(crop, hue, k, smear):
    """Najwyżej cztery okrągłe plamki w kolorze naklejki, od najwyraźniejszej: [x, y, siła, szerokość w mm]. k — px na mm, smear — o ile mm ruch może rozciągnąć kropkę.
    Siła to różnica koloru między plamką a tym, co ją otacza, więc większa powierzchnia tego samego koloru (strój, rama) znika."""
    import cv2, numpy as np
    L, a, b = cv2.split(cv2.cvtColor(crop.astype(np.float32) / 255, cv2.COLOR_BGR2LAB))
    if hue is None:
        s = L - 1.5 * np.hypot(a, b)
    else:
        c, z = math.cos(math.radians(hue)), math.sin(math.radians(hue))
        s = np.maximum(0, a * c + b * z - 1.3 * np.abs(b * c - a * z))  # nasycenie w stronę odcienia; dalej niż 38° od niego — zero
    s = cv2.GaussianBlur(s, (0, 0), max(0.6, 1.6 * k))
    d = max(3, int(round(30 * k)) | 1)
    t = s - cv2.morphologyEx(s, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (d, d)))
    out = []
    for _ in range(12):
        _, top, _, at = cv2.minMaxLoc(t)
        if top < WEAK[hue is None] or len(out) == 4:
            break
        m = np.zeros((t.shape[0] + 2, t.shape[1] + 2), np.uint8)
        cv2.floodFill(t, m, at, 0, top / 2, top, cv2.FLOODFILL_FIXED_RANGE | cv2.FLOODFILL_MASK_ONLY | 255 << 8 | 4)  # plamka: od szczytu do połowy jego wysokości
        y, x = np.nonzero(m[1:-1, 1:-1])
        w = t[y, x]
        lo, hi = 4 * np.sqrt(np.linalg.eigvalsh(np.cov(np.stack([x, y])) + np.eye(2) / 12) if len(x) > 2 else np.array([1, 1]) / 12) / k  # krótsza i dłuższa średnica (mm)
        if DOT[0] <= lo <= DOT[1] and hi <= DOT[1] + smear and len(x) / k ** 2 >= 0.7 * math.pi / 4 * lo * hi:
            out.append([(x * w).sum() / w.sum() + 0.5, (y * w).sum() / w.sum() + 0.5, top, lo])
        t[y, x] = 0
    return out


def track(S, ph, lim, sway):
    """Plamka, która wraca w to samo miejsce ciała. S — plamki jednego stawu: klatka, przesunięcie względem punktu narzędzia (mm do przodu, w górę), siła…; ph — położenie korby
    (radiany). Przesunięcie kropki to stała i jedno kołysanie na obrót, bo skóra jeździ po kości. Trzy losowe plamki wyznaczają taki tor; wygrywa ten, na którym leżą najwyraźniejsze
    plamki z największej liczby klatek. → numery plamek, najwyżej jedna na klatkę, i odległość od punktu narzędzia przy 6:00 (mm)"""
    import numpy as np
    B = lambda p, h: np.column_stack([np.ones(len(p))] + [f(j * p) for j in range(1, h + 1) for f in (np.cos, np.sin)])
    none = np.zeros(0, int), None
    if len(S) < 12:
        return none
    i, V, w, rng, best = S[:, 0].astype(int), S[:, 1:3], S[:, 3], np.random.default_rng(1), (0, None)  # stałe ziarno: ten sam film daje zawsze ten sam wynik
    X = B(ph[i], 1)
    for _ in range(400):
        q = rng.choice(len(S), 3, replace=False, p=w / w.sum())
        if abs(np.linalg.det(X[q])) < 0.3:
            continue
        c = np.linalg.solve(X[q], V[q])
        if np.hypot(*(c[0] - c[1])) > lim or np.linalg.norm(c[1:]) > sway:
            continue
        g, ok = np.zeros(len(ph)), np.hypot(*(V - X @ c).T) < 15
        np.maximum.at(g, i[ok], w[ok])
        if g.sum() > best[0]:
            best = g.sum(), c
    if best[1] is None:
        return none
    X, c = B(ph[i], 2), np.vstack([best[1], np.zeros((2, 2))])
    for _ in range(4):  # dokładniej: dwie harmoniczne z wybranych plamek, na każdej klatce ta najbliżej toru
        d = np.hypot(*(V - X @ c).T)
        at = np.array([k for k in np.lexsort((d, i)) if d[k] < 20], int)
        at = at[np.unique(i[at], return_index=True)[1]]
        if len(at) < 12:
            return none
        A = X[at] * w[at, None]
        c = np.linalg.solve(A.T @ X[at] + 0.02 * w[at].sum() * np.diag([0, 1, 1, 1, 1]), A.T @ V[at])
    return at, float(np.hypot(*(B(np.array([math.pi]), 2) @ c)[0]))


def find(R, crops, hue, idx):
    """Kropki jednego koloru na klatkach idx (jeden chwyt). → staw: { at: {klatka: (x, y) w px filmu}, share — na jakiej części klatek, power, width (mm), far — mm od punktu narzędzia
    przy 6:00, twin — na jakiej części klatek jest druga, podobna plamka }"""
    import numpy as np
    out, n, enough = {}, len(idx), SEEN[hue is None] * len(idx)
    ph = 2 * math.pi * np.array([R["q"][i]["crank"] for i in idx])
    for j, (_, r, lim, sway) in STAWY.items():
        S = []
        for a, i in enumerate(idx):
            c, x0, y0, z = crops[i][j]
            for x, y, top, lo in spots(c, hue, 1 / (R["mm"] * z), 0.04 * R["v"][j][i]):  # 0,04 s — najdłuższa migawka
                X, Y = x0 + x * z, y0 + y * z
                d = ((X - R["q"][i][j]["x"] * R["f"]) * R["facing"] * R["mm"], (R["q"][i][j]["y"] * R["f"] - Y) * R["mm"])
                if math.hypot(*d) <= r:
                    S.append([a, *d, top, X, Y, lo])
        S = np.array(S, float).reshape(-1, 7)
        at, far = track(S, ph, lim, sway)
        if len(at) < enough:  # może leży dalej od stawu — wtedy powiem, że nie tam, zamiast że jej nie widać
            wide = track(S, ph, r, sway)
            at, far = wide if len(wide[0]) >= enough else (at, far)
        T, twin = S[at], 0
        if len(T):
            main = {int(t[0]): t[4:6] for t in T}
            rest = [s[3] >= 0.5 * np.median(T[:, 3]) and (int(s[0]) not in main or np.hypot(*(s[4:6] - main[int(s[0])])) * R["mm"] > 25) for s in S]
            twin = len(track(S[rest], ph, lim, sway)[0]) / n
        power, width = np.median(T[:, [3, 6]], axis=0) if len(T) else (0, 0)
        out[j] = dict(at={idx[int(t[0])]: (t[4], t[5]) for t in T}, share=len(T) / n, power=power, width=width, far=far or 0, twin=twin)
    return out


def engine(series, crank):
    """Średnie po fazie obrotu odczytane przy 6:00 i typowy błąd na jednej klatce — funkcją silnika, żeby nie było drugiej kopii rachunku. Z nią skos kamery, liczony tak jak w analyze.js."""
    js = ("const P=process.argv[1],M=require(P+'/motion.js'),F=require(P+'/geom.js'),q=JSON.parse(require('fs').readFileSync(0,'utf8'));"
          "console.log(JSON.stringify([q[0].map(([p,y])=>{const w=M.wave(p,y);return w&&[w.at(.5),w.noise]}),F.camSlack(q[1]),F.camYaw(q[1])]))")
    r = subprocess.run(["node", "-e", js, os.path.abspath(ENG)], input=json.dumps([series, crank]), capture_output=True, text=True)
    if r.returncode:
        sys.exit("Silnik nie policzył średnich: " + r.stderr.strip()[-300:])
    return json.loads(r.stdout)


def read(film, R, pick):
    """Jedno czytanie filmu: na każdej klatce jazdy wycinki wokół trzech stawów, na klatkach z `pick` także cała noga (do obrazka kontrolnego)."""
    _, cap, _, _ = open_video(film, os.cpu_count() or 1)
    st, crops, legs = [-1], [], {}
    box = lambda q: [(min(q[j][a] for j in STAWY) * R["f"], max(q[j][a] for j in STAWY) * R["f"]) for a in "xy"]
    leg = int(0.7 * max([b - a for i in pick for a, b in box(R["q"][i])] or [1]))
    for i, q in enumerate(R["q"]):
        img = _seek(cap, st, q["n"])
        if img is None:
            break
        crops.append({j: cut(img, q[j]["x"] * R["f"], q[j]["y"] * R["f"], int(math.ceil(r / R["mm"])), PX * R["mm"]) for j, (_, r, *_) in STAWY.items()})
        if i in pick:
            (xa, xb), (ya, yb) = box(q)
            legs[i] = cut(img, (xa + xb) / 2, (ya + yb) / 2, leg, 230 / leg)
    cap.release()
    return crops, legs


def control(R, legs, dots, path):
    """Dziewięć klatek z nogą do obejrzenia: białe kółko — znaleziona kropka, czerwony krzyżyk — punkt narzędzia."""
    import cv2, numpy as np
    tiles, H = [], 460
    for i in sorted(legs):
        im, x0, y0, z = legs[i]
        k = H / im.shape[0]
        im = cv2.resize(im, (H, H), interpolation=cv2.INTER_CUBIC)
        q, at = R["q"][i], lambda x, y: (int(round((x - x0) / z * k)), int(round((y - y0) / z * k)))
        P = [at(q[j]["x"] * R["f"], q[j]["y"] * R["f"]) for j in STAWY]
        D = [at(*dots[j][i]) if i in dots[j] else None for j in STAWY]
        cv2.polylines(im, [np.array(P, np.int32)], False, (60, 60, 255), 1, cv2.LINE_AA)
        for p, d in zip(P, D):
            cv2.drawMarker(im, p, (60, 60, 255), cv2.MARKER_CROSS, 16, 1, cv2.LINE_AA)
            if d:
                for w, c in ((4, (0, 0, 0)), (2, (255, 255, 255))):
                    cv2.circle(im, d, 12, c, w, cv2.LINE_AA)
        miss = [n.split()[-1] for d, (n, *_) in zip(D, STAWY.values()) if d is None]
        text = f"{q['t']:.1f} s, korba {round(q['crank'] * 12) or 12}:00" + ("; brak: " + ", ".join(miss) if miss else "")
        cv2.rectangle(im, (0, 0), (cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 1)[0][0] + 12, 26), (0, 0, 0), -1)
        cv2.putText(im, text, (6, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
        tiles.append(im)
    tiles += [np.zeros((H, H, 3), np.uint8)] * (-len(tiles) % 3)
    if tiles:
        cv2.imwrite(path, np.vstack([np.hstack(tiles[a:a + 3]) for a in range(0, len(tiles), 3)]))


def N(x, d=1):
    return f"{x:.{d}f}".replace(".", ",").replace("-", "−")


def load(film, out):
    """ruch.json i result.json z dopisaną skalą, listą klatek jazdy ze znanym położeniem korby (q) i prędkością stawów (v, mm/s)."""
    import numpy as np
    try:
        R, Q = (json.load(open(os.path.join(out, f), encoding="utf-8")) for f in ("ruch.json", "result.json"))
    except OSError:
        sys.exit(f"Brak ruch.json albo result.json w {out} — najpierw: node {os.path.join(HERE, 'analyze.js')} <film> --out {out}")
    if not R["crank"]:
        sys.exit("Na tym filmie nie ma okręgu korby (stopa niewidoczna?), więc nie wiem, kiedy pedał jest na dole. Do kalibracji potrzebny jest film prosto z boku, z całą nogą i butem w kadrze.")
    _, cap, _, _ = open_video(film)
    ok, img = cap.read()
    cap.release()
    size, was = (img.shape[1], img.shape[0]) if ok else (0, 0), (Q["source"]["w"], Q["source"]["h"])
    if size != was:
        sys.exit(f"To nie jest film z tej analizy: ma {size[0]}×{size[1]}, a policzony był {Q['source']['file']} {was[0]}×{was[1]}.")
    R["f"] = size[0] / R["w"]                          # px filmu na px klatek kontrolnych
    R["mm"] = R["crankMm"] / R["crank"]["r"] / R["f"]  # mm na px filmu
    R["q"] = q = sorted((dict(f, g=g) for g, p in enumerate(R["positions"]) for f in p["frames"] if f.get("crank") is not None), key=lambda f: f["n"])
    if len(q) < 60:
        sys.exit("W ruch.json nie ma położenia korby przy 6:00. Albo policzyła go starsza wersja skilla — policz film od nowa (analyze.js … --landmarks <katalog>/landmarks.json) — albo narzędzie wzięło "
                 "kolano z największego wyprostu, bo stopę widać za słabo; wtedy potrzebny jest lepszy film.")
    t = np.maximum(1e-3, np.gradient([f["t"] for f in q]))
    R["v"] = {j: np.hypot(*(np.gradient([[f[j]["x"], f[j]["y"]] for f in q], axis=0) * R["f"] * R["mm"]).T) / t for j in STAWY}
    return R, Q


def compare(R, Q, dots, groups):
    """Kąt z kropek i kąt narzędzia na tych samych klatkach, każdy chwyt osobno. → lista: { g — numer chwytu, turns — różnica przy 6:00 w kolejnych obrotach, low i bottom — klatki przy pedale
    na dole: z trzema kropkami i wszystkie, knee, tool, only (sama kropka na biodrze, reszta z narzędzia), fwd, up (biodro narzędzia względem kropki, mm), noise }, skos kamery"""
    import numpy as np
    q, rows, series = R["q"], [], []
    bend = lambda H, K, A: 180 - np.degrees(np.arccos(np.clip(((H - K) * (A - K)).sum(1) / np.maximum(1e-9, np.hypot(*(H - K).T) * np.hypot(*(A - K).T)), -1, 1)))
    for g in groups:
        ok, low = [i for i in g if all(i in dots[j] for j in STAWY)], lambda i: abs(q[i]["crank"] - 0.5) <= 0.1
        rev = dict(zip(g, np.cumsum(np.r_[0, np.diff([q[i]["crank"] for i in g]) < -0.5])))
        P = [np.array([(q[i][j]["x"] * R["f"], q[i][j]["y"] * R["f"]) for i in ok], float).reshape(-1, 2) for j in STAWY]
        D = [np.array([dots[j][i] for i in ok], float).reshape(-1, 2) for j in STAWY]
        knee, tool, only, off = bend(*D), np.array([q[i]["knee_deg"] for i in ok]), bend(D[0], *P[1:]), (P[0] - D[0]) * [R["facing"] * R["mm"], -R["mm"]]
        turns = {}
        for i, d in zip(ok, knee - tool):
            if low(i):
                turns.setdefault(rev[i], []).append(d)
        rows.append(dict(g=q[g[0]]["g"], turns=[float(np.mean(d)) for d in turns.values()], low=sum(map(low, ok)), bottom=sum(map(low, g))))
        series += [([q[i]["crank"] for i in ok], y.tolist()) for y in (knee, tool, only, off[:, 0], off[:, 1])]
    waves, cam, yaw = engine(series, Q["quality"]["crank"])
    for a, r in enumerate(rows):
        w = waves[5 * a:5 * a + 5]
        r.update(dict(zip(("knee", "tool", "only", "fwd", "up"), (v[0] for v in w)), noise=w[0][1]) if all(w) else {})
    return [r for r in rows if "knee" in r and len(r["turns"]) >= 3], cam, yaw


def main(film, out, kolor):
    np = need("numpy", "numpy")
    need("cv2", "opencv-python-headless")
    R, Q = load(film, out)
    q, qual, auto = R["q"], Q["quality"], kolor == "auto"
    # klatki do obejrzenia: w trzech częściach filmu po jednej z pedałem na dole, u góry i z przodu
    part = [range(a * len(q) // 3, (a + 1) * len(q) // 3) for a in range(3)]
    crops, legs = read(film, R, {min(p, key=lambda i: abs((q[i]["crank"] - c + 0.5) % 1 - 0.5)) for p in part for c in (0.5, 0.0, 0.25)})
    groups = [g for g in ([i for i in range(len(crops)) if q[i]["g"] == k] for k in range(len(R["positions"]))) if len(g) >= 60]
    if not groups:
        sys.exit("Za mało klatek jazdy — film urywa się za wcześnie.")
    if auto:  # kolor, w którym wszystkie trzy kropki widać na największej części klatek; białych nie zgaduję
        g = max(groups, key=len)
        tries = {k: list(find(R, crops, h, g[::max(1, len(g) // 150)]).values()) for k, h in KOLORY.items() if h is not None}
        kolor = max(tries, key=lambda k: (*(round(f(d["share"] for d in tries[k]), 1) for f in (min, sum)), min(d["power"] for d in tries[k])))
    found = [find(R, crops, KOLORY[kolor], g) for g in groups]
    dots = {j: {i: p for d in found for i, p in d[j]["at"].items()} for j in STAWY}
    total = sum(map(len, groups))
    seen, enough = {j: len(dots[j]) / total for j in STAWY}, SEEN[kolor == "biały"]
    rows, cam, yaw = compare(R, Q, dots, groups)
    n = sum(len(r["turns"]) for r in rows)
    mean = lambda f: sum(f(r) * len(r["turns"]) for r in rows) / n
    look = os.path.join(out, "naklejki-kontrola.png")
    control(R, legs, dots, look)

    # ── czy wierzyć: każdy powód wystarcza, żeby nie podać liczby ──
    why = []
    if qual.get("calib"):
        why.append("ten katalog jest po poprawieniu punktów w edytorze, a sprawdzian dotyczy punktów, które narzędzie stawia samo")
    if not (qual.get("mirrorCheck") or {}).get("ok"):
        why.append("film nie ma zgodnego podwójnego sprawdzenia w lustrze, więc odczyt narzędzia jest niepewny")
    if not (qual.get("limbs") or {}).get("legs"):
        why.append("biodro na tym filmie jest z pierwszego modelu pozy, a nie z toru kolana — zwykle narzędzie stawia je gdzie indziej")
    if cam > 1 or not 0.9 <= qual["crank"]["ratio"] <= 1.1 or qual["crank"]["rms"] > 0.1:  # to samo co brak „pomiar pewny” na wydruku analyze.js
        why.append(f"kamera stała skośnie (ok. {N(yaw, 0)}°) albo stopa jest rozmyta — potrzebny jest film prosto z boku")
    if auto and not any(seen.values()):
        why.append("nie znalazłem kropek w żadnym kolorze (" + ", ".join(k for k, h in KOLORY.items() if h is not None) + "); białe trzeba podać samemu: --kolor biały")
    elif min(seen.values()) < enough:
        why += [f"kropkę {STAWY[j][0]} widać tylko na {N(100 * s, 0)}% klatek (potrzeba {N(100 * enough, 0)}%)" for j, s in seen.items() if s < enough]
    else:
        for j, (name, _, lim, _) in STAWY.items():
            far = max(d[j]["far"] for d in found)
            if far > lim:
                why.append(f"plamka {name} leży {N(far, 0)} mm od stawu — to nie naklejka albo jest przyklejona nie tam")
            elif max(d[j]["twin"] for d in found) >= 0.5:
                why.append(f"{name} są dwie podobne plamki i nie wiem, która jest naklejką — użyj innego koloru kropek albo zakryj drugą plamkę")
        width = [np.median([d[j]["width"] for d in found]) for j in STAWY]
        if max(width) > ALIKE[kolor == "biały"] * min(width):
            why.append(f"kropki mają różną wielkość ({', '.join(N(w, 0) for w in width)} mm: biodro, kolano, kostka), więc któraś to pewnie nie naklejka, tylko coś w tym samym kolorze")
        low = sum(r["low"] for r in rows) / max(1, sum(r["bottom"] for r in rows))
        if n < REVS:
            why.append(f"obrotów, w których przy pedale na dole widać trzy kropki, jest {n}, a potrzeba co najmniej {REVS}, najlepiej 30")
        elif low < enough:
            why.append(f"przy pedale na dole wszystkie trzy kropki naraz widać tylko na {N(100 * low, 0)}% klatek (potrzeba {N(100 * enough, 0)}%)")
        else:
            diff, rest = mean(lambda r: r["knee"] - r["tool"]), mean(lambda r: r["knee"] - r["only"])
            whole = mean(lambda r: Q["positions"][r["g"]]["m"]["kneeBottom"]["v"] - r["tool"])
            if max(r["noise"] for r in rows) > NOISE:
                why.append("kropki skaczą: kąt z klatki na klatkę różni się o ponad " + N(NOISE, 0) + "°")
            if max(r["knee"] - r["tool"] for r in rows) - min(r["knee"] - r["tool"] for r in rows) > SPLIT:
                why.append("w każdym chwycie wychodzi inna różnica — nagraj film w jednym chwycie")
            if abs(whole) > 1.5:
                why.append("klatki, na których widać kropki, nie są typowe dla całego filmu")
            if abs(rest) > LEG:
                why.append("większość różnicy robi kropka na kolanie albo na kostce, a nie na biodrze — sprawdź, czy leży w połowie szerokości kolana i na środku kostki")
            elif abs(diff) > RANGE:
                why.append(f"różnica przekracza {N(RANGE, 0)}° — sprawdź, czy kropka na biodrze leży na krętarzu")

    res = {"film": R["video"], "date": datetime.date.today().isoformat(), "color": kolor, "ok": not why, "why": why, "frames": total, "seen": {j: round(v, 2) for j, v in seen.items()}}
    print(f"Kropki: {kolor}; {total} klatek jazdy. Widać: " + ", ".join(f"{STAWY[j][0]} {N(100 * s, 0)}%" for j, s in seen.items()) + ".")
    if why:
        print("WYNIK NIEPEWNY, liczby nie podaję:\n" + "\n".join("  - " + w for w in why) + f"\nObejrzyj {look}. Jak nakleić i nagrać: references/naklejki.md.")
    else:
        sd = math.sqrt(sum(np.var(r["turns"]) * len(r["turns"]) for r in rows) / (n - len(rows)))
        tool, d, rest = round(mean(lambda r: r["tool"]), 1), round(diff, 1), round(rest, 1)
        fwd, up = (round(mean(lambda r: r[k])) for k in ("fwd", "up"))
        res.update(knee=round(tool + d, 1), tool=tool, diff=d, sd=round(sd, 1), n=n, hip={"deg": round(d - rest, 1), "fwd": fwd, "up": up})
        sg = lambda x: ("+" if x > 0 else "") + N(x) + "°"
        print(f"KOLANO NA DOLE: z naklejek {N(tool + d)}°, z narzędzia {N(tool)}° (te same klatki). Różnica {sg(d)}: biodro {sg(d - rest)}, kolano z kostką {sg(rest)}. Między obrotami ±{N(sd)}°, {n} obrotów.")
        print(f"Biodro narzędzia względem naklejki: {abs(fwd)} mm do {'przodu' if fwd >= 0 else 'tyłu'}, {abs(up)} mm {'wyżej' if up >= 0 else 'niżej'}.")
        if USUAL[0] - 0.5 <= d <= USUAL[1] + 0.5:
            print(f"OCENA: zwyczajna różnica ({USUAL[0]}–{USUAL[1]}°), punkt biodra jest w porządku. Nic nie dodawaj: norma 30–40° jest już przeliczona z krętarza na środek stawu (o {NORM}°).")
        elif d < 0:
            print("OCENA: zwykle jest odwrotnie, od krętarza kolano wychodzi bardziej zgięte. Sprawdź, czy kropka na biodrze leży na krętarzu. Do odczytu nic nie dodawaj.")
        else:
            print(f"OCENA: różnica jest większa niż zwykle ({USUAL[0]}–{USUAL[1]}°). Obejrzyj biodro na klatkach …-dol.png: gdy punkt narzędzia leży wyraźnie przed stawem, popraw go (references/punkty.md). Do odczytu nic nie dodawaj.")
        print(f"Obejrzyj {look}: białe kółka mają leżeć na naklejkach.")
    json.dump(res, open(os.path.join(out, "naklejki.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return 3 if why else 0


if __name__ == "__main__":
    a, kolor = sys.argv[1:], "auto"
    if "--kolor" in a:
        k = a.index("--kolor")
        kolor, a = "".join(a[k + 1:k + 2]).lower(), a[:k] + a[k + 2:]
    plain = lambda s: s.translate(str.maketrans("ąćęłńóśźż", "acelnoszz"))
    kolor = next((k for k in ["auto", *KOLORY] if plain(k) == plain(kolor)), None)
    if len(a) != 2 or not kolor or a[0].startswith("-"):
        sys.exit(__doc__)
    sys.exit(main(a[0], a[1], kolor))
