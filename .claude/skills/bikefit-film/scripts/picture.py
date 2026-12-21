#!/usr/bin/env python3
"""Obrazek z decyzją do bike fittingu: sylwetka z filmu (domyślnie klamki, pedał na dole) i strzałki przy siodle i kierownicy.

  picture.py <film> <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM
             [--note TEKST] [--pos N] [--frame dol|przod|gora] [--out PLIK]

<katalog> to wynik analyze.js (result.json, keyframes.json). Wartości w milimetrach — decyzja Claude'a, nie rachunek silnika:
  plus = w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw; parametr pominięty = nie oceniano.
Kierunek strzałki odpowiada proporcji zmian, długość nie jest w skali (5 mm na klatce to kilka pikseli).
Domyślny plik: <katalog>/zalecenia.png.
"""
import json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pose import BONES, need, open_video  # noqa: E402

OUT_W = 1080
ORANGE, GREEN, DARK, WHITE = (255, 159, 28), (46, 194, 126), (24, 24, 24), (255, 255, 255)  # RGB
BOLD = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/Library/Fonts/Arial Bold.ttf", "C:/Windows/Fonts/arialbd.ttf"]
REGULAR = [f.replace("-Bold", "").replace(" Bold", "").replace("arialbd", "arial") for f in BOLD]
PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–—·✓°", "acelnoszzACELNOSZZ--.v ")


def fonts():
    from PIL import ImageFont
    pick = lambda L: next((f for f in L if os.path.exists(f)), None)
    b, r = pick(BOLD), pick(REGULAR)
    if b or r:
        return (lambda size, bold=False: ImageFont.truetype((b if bold else r) or b or r, size)), True
    # bez czcionki TTF: domyślna Pillow i tekst bez polskich znaków
    def default(size, bold=False):
        try:
            return ImageFont.load_default(size)
        except TypeError:  # Pillow < 10.1: tylko mała czcionka bitmapowa
            return ImageFont.load_default()
    return default, False


def num(v):
    s = f"{abs(v):.1f}".rstrip("0").rstrip(".")
    return s.replace(".", ",")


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


def read_frame(cv2, film, t):
    cv2, cap, fps, _ = open_video(film)
    want, idx, img = int(round(t * fps)), -1, None
    while idx < want:
        ok, f = cap.read()
        if not ok:
            break
        img, idx = f, idx + 1
    cap.release()
    if img is None:
        sys.exit("Nie udało się odczytać klatki z filmu.")
    return img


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
    K = json.load(open(os.path.join(d, "keyframes.json"), encoding="utf8"))
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    frame = opt.get("frame", "dol")
    job = next((j for j in K if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith(f"-{frame}.png")), None)
    if not job:
        sys.exit(f"Nie ma klatki pozycji {pi + 1} ({frame}) w keyframes.json.")
    pos_r = P[pi] if pi < len(P) else {}

    cv2 = need("cv2", "opencv-python-headless")
    need("PIL", "pillow")
    from PIL import Image, ImageDraw

    img = read_frame(cv2, film, job["t"])
    H, W = img.shape[:2]
    k = W / job["w"]
    pts = {n: (p["x"] * k, p["y"] * k) for n, p in job["pts"].items()}
    need_pts = ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")
    if not all(n in pts for n in need_pts):
        sys.exit("Na klatce brakuje punktów sylwetki — wybierz inną (--frame / --pos).")
    hip, wrist, knee = pts["hip"], pts["wrist"], pts["knee"]
    thigh = math.dist(hip, knee)
    fwd = 1 if (pts.get("bar", wrist)[0] - hip[0]) > 0 else -1
    if "saddleBack" in pts and "saddleNose" in pts:
        s0, s1 = pts["saddleBack"], pts["saddleNose"]
    else:  # siodło z sylwetki: pod biodrem
        sy = hip[1] + 0.12 * thigh
        s0, s1 = (hip[0] - fwd * 0.3 * thigh, sy), (hip[0] + fwd * 0.3 * thigh, sy)
    if (s0[0] - s1[0]) * fwd > 0:
        s0, s1 = s1, s0  # s0 = tył siodła
    bar = pts.get("bar", wrist)
    stem = pts.get("stemBase")
    crank = job.get("crank")

    # kadr: sylwetka, rower i korba, z miejscem na strzałki i opisy po bokach
    xs = [p[0] for p in pts.values()] + [s0[0], s1[0]]
    ys = [p[1] for p in pts.values()] + [s0[1], s1[1]]
    if crank:
        cx, cy, cr = crank["cx"] * k, crank["cy"] * k, crank["r"] * k
        xs += [cx - cr, cx + cr]
        ys += [cy - cr, cy + cr]
    bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
    bh = by1 - by0
    side = 0.42 * bh
    x0, x1, y0, y1 = bx0 - side, bx1 + side, by0 - 0.16 * bh, by1 + 0.05 * bh  # u góry miejsce na głowę
    pad = int(max(0, -x0, -y0, x1 - W, y1 - H)) + 2
    big = cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(40, 40, 40))
    cx0, cy0 = int(x0) + pad, int(y0) + pad
    crop = big[cy0:int(y1) + pad, cx0:int(x1) + pad]
    s = OUT_W / crop.shape[1]
    im = cv2.resize(crop, (OUT_W, round(crop.shape[0] * s)), interpolation=cv2.INTER_CUBIC)
    im = cv2.convertScaleAbs(im, alpha=0.78, beta=8)  # lekkie przyciemnienie, żeby rysunek był czytelny
    T = lambda p: (int(round((p[0] + pad - cx0) * s)), int(round((p[1] + pad - cy0) * s)))
    Q = {n: T(p) for n, p in pts.items()}
    th = max(3, round(OUT_W / 300))
    BGR = lambda c: (c[2], c[1], c[0])

    if crank:
        cv2.circle(im, T((cx, cy)), int(round(cr * s)), (255, 200, 60), th - 1, cv2.LINE_AA)
    for a_, b_ in BONES:
        if a_ in Q and b_ in Q:
            cv2.line(im, Q[a_], Q[b_], (60, 220, 255), th, cv2.LINE_AA)
    for n in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle"):
        cv2.circle(im, Q[n], th + 3, (40, 40, 255), -1, cv2.LINE_AA)
    S0, S1, B = T(s0), T(s1), T(bar)
    cv2.line(im, S0, S1, BGR(DARK), th * 4 + 4, cv2.LINE_AA)
    cv2.line(im, S0, S1, BGR(WHITE), th * 4, cv2.LINE_AA)
    if stem:
        cv2.line(im, T(stem), B, BGR(DARK), th * 3 + 4, cv2.LINE_AA)
        cv2.line(im, T(stem), B, BGR(WHITE), th * 3, cv2.LINE_AA)
    cv2.circle(im, B, th * 2 + 2, BGR(DARK), -1, cv2.LINE_AA)
    cv2.circle(im, B, th * 2, BGR(WHITE), -1, cv2.LINE_AA)

    L, gap = int(0.11 * OUT_W), int(0.02 * OUT_W)
    front_x = max(B[0], Q["wrist"][0]) if fwd > 0 else min(B[0], Q["wrist"][0])
    labels, arrow_rects = [], []

    def element(name, h, x, edge_side, edge_below, out_dir):
        """Strzałka przy elemencie: po stronie wolnej od sylwetki (za siodłem / przed kierownicą albo pod nimi)."""
        if h is None and x is None:
            return
        hx, xx = h or 0, x or 0
        if hx == 0 and xx == 0:
            labels.append((name, ["✓ zostaw"], GREEN, edge_side, out_dir, "center"))
            return
        u = (fwd * xx, -hx)
        n_ = math.hypot(*u)
        u = (u[0] / n_, u[1] / n_)
        horiz = abs(xx) >= abs(hx)
        E, f = (edge_side, (out_dir, 0)) if horiz else (edge_below, (0, 1))
        if u[0] * f[0] + u[1] * f[1] >= 0:
            tail, head = E, (E[0] + u[0] * L, E[1] + u[1] * L)
        else:
            tail, head = (E[0] - u[0] * L, E[1] - u[1] * L), E
        tail, head = tuple(map(int, map(round, tail))), tuple(map(int, map(round, head)))
        cv2.arrowedLine(im, tail, head, BGR(DARK), th * 3 + 6, cv2.LINE_AA, tipLength=0.4)
        cv2.arrowedLine(im, tail, head, BGR(ORANGE), th * 3, cv2.LINE_AA, tipLength=0.4)
        e = th * 4
        arrow_rects.append((min(tail[0], head[0]) - e, min(tail[1], head[1]) - e, max(tail[0], head[0]) + e, max(tail[1], head[1]) + e))
        # opis odsunięty od sylwetki: pod strzałką poziomą, obok pionowej
        if horiz:
            labels.append((name, moves(hx, xx), ORANGE, (E[0], max(tail[1], head[1]) + gap), out_dir, "below"))
        else:
            labels.append((name, moves(hx, xx), ORANGE, (E[0] + out_dir * 2 * gap, (tail[1] + head[1]) // 2), out_dir, "center"))

    element("SIODŁO", dec.get("saddle-h"), dec.get("saddle-x"),
            (S0[0] - fwd * gap, (S0[1] + S1[1]) // 2), ((S0[0] + S1[0]) // 2 - fwd * int(0.15 * abs(S1[0] - S0[0])), max(S0[1], S1[1]) + gap), -fwd)
    element("KIEROWNICA", dec.get("bar-h"), dec.get("bar-x"),
            (front_x + fwd * gap, B[1]), (B[0], B[1] + gap * 2), fwd)

    # tekst (Pillow — polskie znaki)
    font, ttf = fonts()
    txt = (lambda t: t) if ttf else (lambda t: t.translate(PL))
    pil = Image.fromarray(cv2.cvtColor(im, cv2.COLOR_BGR2RGB))
    dr = ImageDraw.Draw(pil)
    Wi, Hi = pil.size

    placed = list(arrow_rects)  # opisy kątów omijają też strzałki

    def box(cands, lines, bg, fg, sizes):
        """Ramka z tekstem w pierwszym miejscu z listy, które nie nachodzi na wcześniejsze ramki.
        Kandydat: (punkt, align −1/0/1 = na lewo / środkiem / na prawo od punktu, valign above/below/center)."""
        fs = [font(sz, bold=(i == 0 and len(lines) > 1)) for i, sz in enumerate(sizes)]
        ws = [dr.textbbox((0, 0), txt(t), font=f_)[2] for t, f_ in zip(lines, fs)]
        hs = [dr.textbbox((0, 0), txt(t), font=f_)[3] for t, f_ in zip(lines, fs)]
        p = int(0.012 * OUT_W)
        bw, bh_ = max(ws) + 2 * p, sum(hs) + p * (len(lines) + 1)

        def rect(c):
            (ax, ay), align, valign = c
            x = ax - bw // 2 if align == 0 else ax if align > 0 else ax - bw
            y = ay - bh_ if valign == "above" else ay if valign == "below" else ay - bh_ // 2
            x, y = max(6, min(Wi - bw - 6, x)), max(6, min(Hi - bh_ - 6, y))
            return (x, y, x + bw, y + bh_)
        hit = lambda r: any(r[0] < q[2] + 6 and q[0] < r[2] + 6 and r[1] < q[3] + 6 and q[1] < r[3] + 6 for q in placed)
        r = next((rect(c) for c in cands if not hit(rect(c))), rect(cands[0]))
        placed.append(r)
        x, y = r[0], r[1]
        dr.rounded_rectangle(r, radius=p, fill=bg, outline=DARK, width=2)
        yy = y + p
        for t, f_, h_ in zip(lines, fs, hs):
            dr.text((x + p, yy), txt(t), font=f_, fill=fg)
            yy += h_ + p

    m = pos_r.get("m", {})
    tag = lambda key: round(m[key]["v"]) if key in m and m[key].get("v") is not None else None
    TS, LS = int(0.026 * OUT_W), int(0.034 * OUT_W)
    for name, lines, col, anchor, align, valign in labels:  # najpierw decyzje — mają pierwszeństwo miejsca
        box([(anchor, align, valign)], [name] + lines, col, DARK, [int(0.028 * OUT_W)] + [LS] * len(lines))
    kn, el, hp, sh = Q["knee"], Q["elbow"], Q["hip"], Q["shoulder"]
    mx, my = (hp[0] + sh[0]) // 2, (hp[1] + sh[1]) // 2
    tags = [("kneeBottom", "kolano", [((kn[0] - fwd * 2 * gap, kn[1]), -fwd, "center"), ((kn[0] + fwd * 2 * gap, kn[1]), fwd, "center"),
                                      ((kn[0] - fwd * 2 * gap, kn[1] + 3 * gap), -fwd, "center"), ((kn[0] + fwd * 2 * gap, kn[1] + 3 * gap), fwd, "center")]),
            ("elbow", "łokieć", [((el[0] + fwd * gap, el[1] - 2 * gap), 0, "above"), ((el[0] + fwd * 2 * gap, el[1]), fwd, "center"),
                                 ((el[0], el[1] - 5 * gap), 0, "above")]),
            ("torso", "tułów", [((mx - fwd * 3 * gap, my - 2 * gap), 0, "above"), ((mx - fwd * 5 * gap, my), -fwd, "center"),
                                ((mx, my - 6 * gap), 0, "above")])]
    for key, word_, cands in tags:
        if key == "kneeBottom" and frame != "dol":
            continue  # kąt kolana na dole pasuje tylko do klatki z pedałem na dole
        if tag(key) is not None:
            box(cands, [f"{word_} {tag(key)}°"], (0, 0, 0), WHITE, [TS])

    # nagłówek i podpis z decyzją
    REPN = {"dol": "pedał na dole", "gora": "pedał u góry", "przod": "korba z przodu"}
    hf, bf, nf, sf = font(int(0.034 * OUT_W), True), font(int(0.032 * OUT_W), True), font(int(0.030 * OUT_W)), font(int(0.024 * OUT_W))
    p = int(0.03 * OUT_W)
    rows = [("Siodło", word(dec.get("saddle-h"), dec.get("saddle-x"))), ("Kierownica", word(dec.get("bar-h"), dec.get("bar-x")))]

    def wrap(t, f_, width):
        out, cur = [], ""
        for w_ in txt(t).split(" "):
            nxt = (cur + " " + w_) if cur else w_
            if cur and dr.textbbox((0, 0), nxt, font=f_)[2] > width:
                out.append(cur)
                cur = w_
            else:
                cur = nxt
        return out + [cur]
    body = []
    for name, t in rows:
        body.append((txt(name), bf, WHITE))
        body += [(ln, nf, (230, 230, 230)) for ln in wrap(t, nf, Wi - 2 * p)]
    if opt.get("note"):
        body += [(ln, nf, ORANGE) for ln in wrap(opt["note"], nf, Wi - 2 * p)]
    if arrow_rects:
        body.append((txt("Strzałka: kierunek zmiany; jej długość nie jest w skali."), sf, (160, 160, 160)))
    lh = lambda f_: dr.textbbox((0, 0), "Ąg", font=f_)[3]
    head_h = lh(hf) + 2 * p
    foot_h = sum(lh(f_) + int(0.45 * lh(f_)) for _, f_, _ in body) + 2 * p
    canvas = Image.new("RGB", (Wi, Hi + head_h + foot_h), (18, 18, 18))
    canvas.paste(pil, (0, head_h))
    dc = ImageDraw.Draw(canvas)
    title = f"Bike fit · {pos_r.get('name', 'pozycja ' + str(pi + 1))} · {REPN.get(frame, frame)}"
    dc.text((p, p), txt(title), font=hf, fill=WHITE)
    date = R.get("analyzed") or ""
    if date:
        dw = dc.textbbox((0, 0), date, font=sf)[2]
        dc.text((Wi - p - dw, p + (lh(hf) - lh(sf)) // 2), date, font=sf, fill=(170, 170, 170))
    y = head_h + Hi + p
    for t, f_, col in body:
        dc.text((p, y), t, font=f_, fill=col)
        y += lh(f_) + int(0.45 * lh(f_))
    out = opt.get("out") or os.path.join(d, "zalecenia.png")
    canvas.save(out)
    print(out)


if __name__ == "__main__":
    main()
