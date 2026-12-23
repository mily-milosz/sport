#!/usr/bin/env python3
"""But na filmie: sztywny szablon buta śledzony klatka po klatce zamiast punktów stopy z modelu pozy.

Model pozy stawia kostkę, piętę i palce z błędem 1–3 cm zależnym od położenia korby (ciemny, rozmyty but na tle tarczy),
a od nich zależą kąt kolana na dole, kolano nad pedałem i środek suportu. But jest bryłą sztywną, więc:

  1. tło — mediana klatek filmu (rower stoi, noga się rusza); but to piksele ciemne teraz, a jasne w tle;
  2. szablon — sylwetka buta z klatki, na której stoi cały na jasnym tle (wybierana automatycznie), na niej palce, pięta
     i kostka wyznaczone z kształtu;
  3. śledzenie — na każdej klatce szablon obrócony i przesunięty tak, żeby przykrył jak najwięcej „ciemne, nie tło”
     i nic jasnego; tam, gdzie tło samo jest ciemne (tarcza, osłona), nie ma nagrody ani kary — but może przed nim przejść;
  4. oś pedału i suport — punkt buta, który krąży po okręgu (oś pedału), środek tego okręgu (suport) i promień (korba),
     dopasowane do wszystkich klatek naraz; poziome położenie suportu z tarczy na tle, jeśli ją widać.

Wszystko w „układzie śledzenia”: wycinek klatki wokół toru stopy, przeskalowany tak, by podudzie miało ok. 125 px,
odbity w poziomie, gdy rower jedzie w lewo (but zawsze czubkiem w prawo). Moduł nie czyta filmu — dostaje klatki w szarości.
"""
import math

import numpy as np
import cv2

SIDE = {1: dict(shoulder=12, elbow=14, wrist=16, hip=24, knee=26, ankle=28, heel=30, toe=32),
        -1: dict(shoulder=11, elbow=13, wrist=15, hip=23, knee=25, ankle=27, heel=29, toe=31)}
SHANK = 125.0        # długość podudzia w układzie śledzenia, px
MIN_SCORE = 0.45     # poniżej tego szablon nie leży na bucie
ANGLES = (-35, 61)   # zakres pochylenia buta względem klatki szablonu, stopnie


def _kasa(P):
    """Okrąg metodą najmniejszych kwadratów → (cx, cy, r)."""
    P = np.asarray(P, float)
    A = np.c_[2 * P[:, 0], 2 * P[:, 1], np.ones(len(P))]
    s = np.linalg.lstsq(A, (P ** 2).sum(1), rcond=None)[0]
    return float(s[0]), float(s[1]), float(math.sqrt(max(1e-9, s[2] + s[0] ** 2 + s[1] ** 2)))


def _robust_circle(P, keep=0.4):
    """Okrąg odporny na klatki spoza pedałowania (wsiadanie, zgubiona stopa). Początek z median — większość klatek to
    pedałowanie, więc mediana punktów leży przy środku toru — potem dopasowanie tylko do punktów bliskich okręgu."""
    P = np.asarray(P, float)
    m = np.median(P, axis=0)
    c = (float(m[0]), float(m[1]), float(np.median(np.hypot(P[:, 0] - m[0], P[:, 1] - m[1]))))
    for _ in range(4):
        d = np.abs(np.hypot(P[:, 0] - c[0], P[:, 1] - c[1]) - c[2])
        k = d < keep * max(c[2], 1e-6)
        if k.sum() < 12:
            break
        c = _kasa(P[k])
    return c


# ── plan: która noga, gdzie jest tor stopy, w jakiej skali śledzić ──
def plan(frames, w, h):
    """frames: [{t, lm: [[x, y, v] × 33] albo None}] (współrzędne 0–1), w × h — piksele klatki analizy.
    Zwraca (plan, None) albo (None, powód)."""
    idx = [k for k, f in enumerate(frames) if f.get("lm")]
    if len(idx) < 60:
        return None, "za mało klatek z sylwetką"
    L = np.array([frames[k]["lm"] for k in idx], float)[:, :, :2] * np.array([w, h], float)
    facing = 1 if np.median((L[:, 15, 0] + L[:, 16, 0]) / 2 - (L[:, 23, 0] + L[:, 24, 0]) / 2) >= 0 else -1
    ix = SIDE[facing]
    shank = float(np.median(np.hypot(*(L[:, ix["knee"]] - L[:, ix["ankle"]]).T)))
    if not shank > 12:
        return None, "sylwetka za mała"
    foot = (L[:, ix["ankle"]] + L[:, ix["heel"]] + L[:, ix["toe"]]) / 3 + np.array([0.0, 0.05 * shank])  # środek buta leży ciut niżej
    other = SIDE[-facing]
    foot2 = (L[:, other["ankle"]] + L[:, other["heel"]] + L[:, other["toe"]]) / 3 + np.array([0.0, 0.05 * shank])
    c = _robust_circle(foot)
    d = np.abs(np.hypot(foot[:, 0] - c[0], foot[:, 1] - c[1]) - c[2])
    ride0 = d < 0.45 * c[2]
    # pedałowanie to także pojedyncze klatki, na których model pozy zgubił stopę, między dobrymi sąsiadami
    ride = cv2.morphologyEx(ride0.astype(np.uint8).reshape(1, -1), cv2.MORPH_CLOSE, np.ones((1, 7), np.uint8)).ravel() > 0
    # kręcenie: stopa obiega środek toru w jedną stronę (co najmniej ok. 20 obr./min) — bez stania na pedale przy wsiadaniu,
    # kiedy but nie musi być wpięty i leży na pedale inaczej niż w czasie jazdy
    t = np.array([frames[k]["t"] for k in idx])
    ang = np.unwrap(np.arctan2(foot[:, 1] - c[1], foot[:, 0] - c[0]))
    spin0 = np.zeros(len(idx), bool)
    for j in range(2, len(idx) - 2):
        st = np.diff(ang[j - 2:j + 3])
        dt = t[j + 2] - t[j - 2]
        spin0[j] = ride0[j] and 0 < dt < 1.0 and (np.all(st > 0) or np.all(st < 0)) and abs(ang[j + 2] - ang[j - 2]) >= 2.1 * dt
    spin = cv2.morphologyEx(spin0.astype(np.uint8).reshape(1, -1), cv2.MORPH_CLOSE, np.ones((1, 5), np.uint8)).ravel() > 0
    if spin0.sum() < 60 or not (0.15 * shank < c[2] < 0.8 * shank):
        return None, "nie widać pedałowania"
    pad = 0.95 * shank
    x0, y0 = int(max(0, math.floor(c[0] - c[2] - pad))), int(max(0, math.floor(c[1] - c[2] - pad)))
    x1, y1 = int(min(w, math.ceil(c[0] + c[2] + pad))), int(min(h, math.ceil(c[1] + c[2] + pad)))
    s = SHANK / shank
    s = 1.0 if 0.8 <= s <= 1.25 else min(2.0, s)
    P = dict(facing=facing, w=w, h=h, shank=shank, box=(x0, y0, x1, y1), s=s, circle=c,
             tw=int(round((x1 - x0) * s)), th=int(round((y1 - y0) * s)))
    P["ts"] = int(round(1.08 * shank * s)) | 1        # bok płótna szablonu (nieparzysty)
    P["win"] = int(round(0.33 * shank * s))           # o ile szablon może odejść od podpowiedzi modelu pozy
    P["hint"] = {k: to_ts(P, foot[j]) for j, k in enumerate(idx)}
    P["hint2"] = {k: to_ts(P, foot2[j]) for j, k in enumerate(idx)}
    P["ride"] = {k: bool(ride[j]) for j, k in enumerate(idx)}
    P["spin0"] = {k: bool(spin0[j]) for j, k in enumerate(idx)}
    P["spin"] = {k: bool(spin[j] and ride[j]) for j, k in enumerate(idx)}
    return P, None


def to_ts(P, p):
    """Punkt z pikseli klatki analizy do układu śledzenia."""
    x = (p[0] - P["box"][0]) * P["s"]
    return np.array([P["tw"] - 1 - x if P["facing"] < 0 else x, (p[1] - P["box"][1]) * P["s"]], float)


def from_ts(P, p):
    x = P["tw"] - 1 - p[0] if P["facing"] < 0 else p[0]
    return np.array([x / P["s"] + P["box"][0], p[1] / P["s"] + P["box"][1]], float)


def prep(gray, P):
    """Klatka w szarości (piksele analizy) → wycinek w układzie śledzenia."""
    x0, y0, x1, y1 = P["box"]
    c = gray[y0:y1, x0:x1]
    if (c.shape[1], c.shape[0]) != (P["tw"], P["th"]):
        c = cv2.resize(c, (P["tw"], P["th"]), interpolation=cv2.INTER_AREA if P["s"] < 1 else cv2.INTER_LINEAR)
    return cv2.flip(c, 1) if P["facing"] < 0 else c


# ── szablon ──
def _blob(fg, hint, reach, min_area):
    m = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m, 8)
    best = None
    for i in range(1, n):
        a = st[i, cv2.CC_STAT_AREA]
        d = math.hypot(cen[i][0] - hint[0], cen[i][1] - hint[1])
        if a >= min_area and d <= reach and (best is None or a - 25 * d > best[0]):
            best = (a - 25 * d, i)
    return None if best is None else (lab == best[1])


def _shape(mask):
    """Oś podeszwy i punkty buta z sylwetki (czubek w prawo): palce — skrajny punkt z przodu, pięta — dół zapiętka,
    kostka — 27 % długości buta od pięty i 34 % nad linią pięta–palce (kostka boczna). Współrzędne jak maska.
    Kostka: średnia z ośmiu niezależnych ocen na filmach i zdjęciach (do 22.12 było 23 i 29 %). Gdy działa drugi model (limbs.py), jej
    miejsce na bucie bierze się z niego."""
    ys, xs = np.nonzero(mask)
    Q = np.c_[xs, ys].astype(float)
    c = Q.mean(0)
    w, v = np.linalg.eigh(np.cov((Q - c).T))
    u = v[:, 1] if v[0, 1] >= 0 else -v[:, 1]
    toe = heel = None
    for _ in range(4):
        n = np.array([-u[1], u[0]])
        if n[1] < 0:
            n = -n                                   # w dół, w stronę podeszwy
        t, q = (Q - c) @ u, (Q - c) @ n
        hi = np.percentile(t, 98)
        toe = c + u * hi + n * np.median(q[t > hi - 4])
        heel = (Q[np.argmax(-t + 0.6 * q)] + Q[np.argmax(-t + q)]) / 2   # w połowie między tyłem zapiętka a tylnym narożnikiem podeszwy
        d = toe - heel
        if np.hypot(*d) < 4:
            return None
        u = d / np.hypot(*d)
    n = np.array([-u[1], u[0]])
    if n[1] < 0:
        n = -n
    t, q = (Q - c) @ u, (Q - c) @ n
    Ls = float(np.hypot(*(toe - heel)))
    return dict(c=c, u=u, n=n, toe=toe, heel=heel, ankle=heel + 0.27 * Ls * u - 0.34 * Ls * n, len=Ls,
                length=float(np.percentile(t, 99) - np.percentile(t, 1)), width=float(np.percentile(q, 97) - np.percentile(q, 3)))


def build_template(cands, bg, P):
    """cands: [(numer próbki, wycinek w układzie śledzenia)], bg: mediana tła w tym samym układzie.
    Wybiera klatkę, na której but stoi cały na jasnym tle, i robi z niej szablon. Zwraca (szablon, None) albo (None, powód)."""
    sh, b = P["shank"] * P["s"], bg.astype(np.int16)
    ok, why = [], "buta nie widać na jasnym tle"
    for k, g8 in cands:
        hint = P["hint"].get(k)
        if hint is None or not P["spin0"].get(k):
            continue
        g = g8.astype(np.int16)
        blob = _blob((b - g) > 30, hint, 0.5 * sh, 0.03 * sh * sh)
        if blob is None:
            continue
        lo, hi = float(np.median(g[blob])), float(np.median(b[blob]))
        C = hi - lo
        if C < 50:
            why = "za mały kontrast buta z tłem"
            continue
        thr = dict(dark=lo + 0.4 * C, diff=0.5 * C, bright=lo + 0.75 * C)
        blob = _blob((g < thr["dark"]) & ((b - g) > thr["diff"]), hint, 0.5 * sh, 0.03 * sh * sh)
        if blob is None:
            continue
        blob = cv2.morphologyEx(blob.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
        ys, xs = np.nonzero(blob)
        if xs.min() < 2 or ys.min() < 2 or xs.max() > blob.shape[1] - 3 or ys.max() > blob.shape[0] - 3:
            continue
        S = _shape(blob)
        area = int(blob.sum())
        if S is None or not (0.45 * sh <= S["len"] <= 0.9 * sh) or not (1.5 <= S["length"] / max(1.0, S["width"]) <= 4.5) \
                or not (0.05 * sh * sh <= area <= 0.25 * sh * sh):
            why = "kształt przy stopie nie przypomina buta"
            continue
        ring = cv2.dilate(blob.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        ring &= ~blob
        iso = float((g[ring] > thr["bright"]).mean())     # ile otoczenia buta jest jasne — but nie zlewa się z niczym ciemnym
        if iso < 0.6:
            why = "but zlewa się z ciemnym tłem"
            continue
        ok.append(dict(k=k, blob=blob, S=S, area=area, iso=iso, thr=thr, C=C))
    if len(ok) < 3:
        return None, why
    # Cały but ma zawsze tę samą długość; zasłonięty albo zlany z czymś ciemnym wychodzi krótszy albo dłuższy. Typowa długość —
    # mediana z lepiej odciętej połowy; wygrywa sylwetka najlepiej odcięta od tła spośród tych o typowej długości.
    ok.sort(key=lambda o: -o["iso"])
    Lm = float(np.median([o["S"]["len"] for o in ok[:max(3, len(ok) // 2)]]))
    o = max(ok, key=lambda o: o["iso"] - 2.0 * abs(o["S"]["len"] / Lm - 1))
    if abs(o["S"]["len"] / Lm - 1) > 0.08:
        return None, "kształt przy stopie nie przypomina buta"
    ts, hh, S = P["ts"], P["ts"] // 2, o["S"]
    if 2 * max(np.abs(np.nonzero(o["blob"])[1] - S["c"][0]).max(), np.abs(np.nonzero(o["blob"])[0] - S["c"][1]).max()) >= ts - 12:
        return None, "kształt przy stopie nie przypomina buta"
    M = np.float32([[1, 0, hh - S["c"][0]], [0, 1, hh - S["c"][1]]])
    T = cv2.warpAffine(o["blob"].astype(np.float32), M, (ts, ts), flags=cv2.INTER_NEAREST)
    q = {n: (S[n] - S["c"]).tolist() for n in ("toe", "heel", "ankle")}
    return dict(T=T, k=o["k"], thr=o["thr"], q=q, len=S["len"], area=float(T.sum()), iso=o["iso"], contrast=o["C"], n=len(ok),
                u=S["u"].tolist(), nrm=S["n"].tolist()), None


class Tracker:
    """Szablon obrócony o całe stopnie i jedna korelacja na kąt: obraz ma dwa kanały („ciemne, nie tło” i „jasne”), jądro — but z karą za
    ciemne piksele tuż obok (żeby nie wsunął się w większą ciemną plamę) i karę za jasne pod butem. Korelację liczę przez widma: widmo
    szablonu dla każdego kąta jest pamiętane, a widmo obrazu wspólne dla wszystkich kątów klatki — trzy razy szybciej niż matchTemplate."""

    def __init__(self, tmpl, bg, P, lam=1.5, mu=0.6):
        self.T, self.thr, self.P, self.bg = tmpl["T"], tmpl["thr"], P, bg.astype(np.int16)
        self.h, self.area, self.lam, self.mu, self.K, self.S = P["ts"] // 2, float(tmpl["T"].sum()), lam, mu, {}, {}

    def kernel(self, deg):
        k = self.K.get(deg)
        if k is None:
            ts, h = self.P["ts"], self.h
            M = cv2.getRotationMatrix2D((h, h), -deg, 1.0)      # +deg = zgodnie z zegarem na ekranie (palce w dół)
            t = (cv2.warpAffine(self.T, M, (ts, ts), flags=cv2.INTER_LINEAR) > 0.5).astype(np.float32)
            ring = cv2.dilate(t, np.ones((9, 9), np.uint8)) - t
            ys, xs = np.nonzero(t + ring)
            if not len(xs):
                self.K[deg] = None
                return None
            x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            k = (np.dstack([t - self.mu * ring, -self.lam * t])[y0:y1, x0:x1].copy(), int(x0), int(y0))
            self.K[deg] = k
        return k

    def spectrum(self, deg, n):
        """Widmo szablonu pod kątem deg na płótnie n × n (osobno oba kanały) i położenie szablonu na płótnie; None — pusty szablon."""
        q = self.S.get((deg, n))
        if q is None and (k := self.kernel(deg)) is not None:
            c = np.zeros((2, n, n), np.float32)
            c[:, :k[0].shape[0], :k[0].shape[1]] = k[0].transpose(2, 0, 1)
            q = self.S[(deg, n)] = (cv2.dft(c[0]), cv2.dft(c[1]), k[1], k[2])
        return q

    def locate(self, g8, hint, win=None):
        """g8: wycinek klatki w układzie śledzenia. → {x, y, deg, score} (środek szablonu, pochylenie) albo None."""
        P, h = self.P, self.h
        win = win or P["win"]
        g = g8.astype(np.int16)
        I = np.stack([((g < self.thr["dark"]) & ((self.bg - g) > self.thr["diff"])), g > self.thr["bright"]])
        hx, hy = int(round(hint[0])), int(round(hint[1]))
        R = win + h                                           # obszar wokół podpowiedzi, z marginesem na szablon
        ax0, ay0 = hx - R, hy - R
        sx0, sy0, sx1, sy1 = max(0, ax0), max(0, ay0), min(g.shape[1], hx + R + 1), min(g.shape[0], hy + R + 1)
        if sx1 - sx0 < 8 or sy1 - sy0 < 8:
            return None
        n = cv2.getOptimalDFTSize(2 * R + 1)
        reg = np.zeros((2, n, n), np.float32)
        reg[:, sy0 - ay0:sy1 - ay0, sx0 - ax0:sx1 - ax0] = I[:, sy0:sy1, sx0:sx1]
        W = [cv2.dft(c) for c in reg]
        best = [None]
        maps = {}

        def scan(degs):
            for d in degs:
                if d in maps:
                    continue
                k = self.spectrum(d, n)
                if k is None:
                    continue
                r = cv2.dft(cv2.mulSpectrums(W[0], k[0], 0, conjB=True) + cv2.mulSpectrums(W[1], k[1], 0, conjB=True),
                            flags=cv2.DFT_INVERSE | cv2.DFT_SCALE | cv2.DFT_REAL_OUTPUT)[k[3]:k[3] + 2 * win + 1, k[2]:k[2] + 2 * win + 1]
                maps[d] = r
                j = np.unravel_index(int(np.argmax(r)), r.shape)
                if best[0] is None or r[j] > best[0][0]:
                    best[0] = (float(r[j]), j[1], j[0], d)

        scan(range(ANGLES[0], ANGLES[1], 5))
        if best[0] is None:
            return None
        scan(range(best[0][3] - 4, best[0][3] + 5, 2))
        scan(range(best[0][3] - 1, best[0][3] + 2))
        v, jx, jy, d = best[0]
        r = maps[d]

        def sub(a, b, c):                                     # wierzchołek paraboli przez trzy próbki, w ułamku kroku
            den = a - 2 * b + c
            return 0.0 if abs(den) < 1e-9 else max(-0.5, min(0.5, 0.5 * (a - c) / den))
        dx = sub(r[jy, jx - 1], v, r[jy, jx + 1]) if 0 < jx < r.shape[1] - 1 else 0.0
        dy = sub(r[jy - 1, jx], v, r[jy + 1, jx]) if 0 < jy < r.shape[0] - 1 else 0.0
        dd = sub(maps[d - 1][jy, jx], v, maps[d + 1][jy, jx]) if d - 1 in maps and d + 1 in maps else 0.0
        edge = jx in (0, r.shape[1] - 1) or jy in (0, r.shape[0] - 1)
        return dict(x=float(hx - win + jx + dx), y=float(hy - win + jy + dy), deg=float(d + dd), score=v / self.area, edge=bool(edge))


def carry(pose, q):
    """Punkt szablonu q (względem środka, przy 0°) → układ śledzenia przy danym położeniu buta."""
    a = math.radians(pose["deg"])
    c, s = math.cos(a), math.sin(a)
    return np.array([pose["x"] + c * q[0] - s * q[1], pose["y"] + s * q[0] + c * q[1]])


# ── oś pedału, suport, korba ──
def _lsq(res, v0, it=40):
    """Odporne najmniejsze kwadraty (Gauss–Newton z tłumieniem, wagi Hubera 1,5 px, pochodne numeryczne)."""
    v = np.array(v0, float)
    lam = 1e-3

    def cost(v):
        r = res(v)
        w = np.where(np.abs(r) <= 1.5, 1.0, 1.5 / np.maximum(np.abs(r), 1e-9))
        return r, w, float((w * r * r).sum())
    r, w, c = cost(v)
    for _ in range(it):
        J = np.empty((len(r), len(v)))
        for j in range(len(v)):
            e = np.zeros(len(v))
            e[j] = 1e-3
            J[:, j] = (res(v + e) - res(v - e)) / 2e-3
        A, g = J.T @ (J * w[:, None]), J.T @ (w * r)
        try:
            step = np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-9), -g)
        except np.linalg.LinAlgError:
            break
        r2, w2, c2 = cost(v + step)
        if c2 < c:
            v, r, w, lam = v + step, r2, w2, lam * 0.3
            if c - c2 < 1e-7 * max(1.0, c):
                c = c2
                break
            c = c2
        else:
            lam *= 10
            if lam > 1e6:
                break
    return v, c


def fit(poses, tmpl, P, ring=None):
    """poses: {numer próbki: położenie buta}. Szuka punktu buta krążącego po okręgu (oś pedału), środka (suport) i promienia.
    ring: (x, y) środka tarczy w układzie śledzenia — wtedy poziome położenie suportu jest z tarczy, a z buta tylko pionowe
    (sam but wyznacza je słabiej, bo pochylenie stopy zmienia się razem z obrotem korby). Zwraca słownik z wynikiem i oceną."""
    ks = [k for k in sorted(poses) if poses[k]["score"] >= MIN_SCORE and not poses[k].get("edge") and P["spin"].get(k)]
    sh = P["shank"] * P["s"]
    out = dict(ok=False, n=len(ks))
    if len(ks) < 60:
        out["why"] = "but znaleziony na zbyt małej liczbie klatek"
        return out
    X = np.array([[poses[k]["x"], poses[k]["y"]] for k in ks])
    D = np.radians([poses[k]["deg"] for k in ks])
    cs, sn = np.cos(D), np.sin(D)

    def pts(q):
        return np.c_[X[:, 0] + cs * q[0] - sn * q[1], X[:, 1] + sn * q[0] + cs * q[1]]
    u, n, heel, toe = np.array(tmpl["u"]), np.array(tmpl["nrm"]), np.array(tmpl["q"]["heel"]), np.array(tmpl["q"]["toe"])
    q0 = heel + 0.7 * (toe - heel) + 0.1 * tmpl["len"] * n        # typowe miejsce osi: 70 % buta od pięty, ok. 3 cm pod linią pięta–palce
    best = None
    for dq in ((0, 0), (0.12, 0), (-0.12, 0), (0, 0.1)):
        q = q0 + tmpl["len"] * (dq[0] * u + dq[1] * n)
        c = _robust_circle(pts(q), keep=0.25)
        v, cost = _lsq(lambda v: np.hypot(*(pts(v[:2]) - v[2:4]).T) - v[4], [q[0], q[1], c[0], c[1], c[2]])
        if best is None or cost < best[1]:
            best = (v, cost)
    free = best[0]
    out["free"] = dict(axle=free[:2].tolist(), bb=free[2:4].tolist(), r=float(free[4]))
    v, src = free, "but"
    if ring is not None and math.hypot(ring[0] - free[2], ring[1] - free[3]) <= 0.5 * free[4]:
        cx, ppx, ppy = float(ring[0]), to_ts(P, (P["w"] / 2, P["h"] / 2))[0], to_ts(P, (P["w"] / 2, P["h"] / 2))[1]
        par = 0.0
        for _ in range(3):
            w4, _c = _lsq(lambda w: np.hypot(*(pts(w[:2]) - np.array([cx, w[2]])).T) - w[3], [free[0], free[1], free[3], free[4]])
            # Tarcza leży głębiej niż pedał, więc gdy kamera nie stoi na wysokości suportu, jej środek wypada na obrazie bliżej
            # środka kadru niż środek okręgu pedału. Pionowa różnica (z buta) daje ten stosunek głębi; o tyle samo poprawiam poziom.
            k = (w4[2] - ring[1]) / (ring[1] - ppy) if abs(ring[1] - ppy) > 0.1 * P["h"] * P["s"] else 0.0
            par = k if 0.0 < k <= 0.12 else 0.0
            nx = float(ring[0]) + par * (ring[0] - ppx)
            if abs(nx - cx) < 0.05:
                break
            cx = nx
        v, src = np.array([w4[0], w4[1], cx, w4[2], w4[3]]), "but+tarcza"
        out["parallax"] = float(par)
    res = np.hypot(*(pts(v[:2]) - v[2:4]).T) - v[4]
    good = np.abs(res) <= max(3.0, 0.08 * v[4])
    ang = np.arctan2(*(pts(v[:2]) - v[2:4]).T[::-1])
    bins = len(set(np.floor((ang[good] + math.pi) / (2 * math.pi) * 24).astype(int) % 24))
    rms = float(np.sqrt(np.mean(res[good] ** 2)) / v[4]) if good.sum() else 9.0
    out.update(axle=v[:2].tolist(), bb=v[2:4].tolist(), r=float(v[4]), rms=rms, src=src, bins=int(bins), used=int(good.sum()),
               tilt=[float(np.degrees(D).min()), float(np.degrees(D).max())],
               bad=[k for k, g in zip(ks, good) if not g])
    if good.mean() < 0.8:
        out["why"] = "tor buta nie jest okręgiem"
    elif rms > 0.04:
        out["why"] = "tor buta za bardzo rozrzucony"
    elif bins < 20:
        out["why"] = "buta nie widać na całym obrocie"
    elif not (0.25 * sh <= v[4] <= 0.6 * sh):
        out["why"] = "promień toru buta nie pasuje do długości nogi"
    else:
        out["ok"] = True
    return out


def fill(poses, F, frames, max_gap=2):
    """Uzupełnia pojedyncze zgubione klatki: but wraca na okrąg w kącie i pochyleniu interpolowanych w czasie między sąsiadami."""
    good = sorted(k for k in poses if poses[k].get("good"))
    q, bb, r = np.array(F["axle"]), np.array(F["bb"]), F["r"]
    out = {}
    for a, b in zip(good, good[1:]):
        if not (1 < b - a <= max_gap + 1):
            continue
        pa, pb = carry(poses[a], q) - bb, carry(poses[b], q) - bb
        aa, ab = math.atan2(pa[1], pa[0]), math.atan2(pb[1], pb[0])
        da = (ab - aa) % (2 * math.pi)
        if da > math.pi:                                       # korba nie kręci się wstecz ani o ponad pół obrotu między próbkami
            continue
        for k in range(a + 1, b):
            if not frames[k].get("lm"):
                continue
            f = (frames[k]["t"] - frames[a]["t"]) / max(1e-9, frames[b]["t"] - frames[a]["t"])
            ang, deg = aa + f * da, poses[a]["deg"] + f * (poses[b]["deg"] - poses[a]["deg"])
            ped = bb + r * np.array([math.cos(ang), math.sin(ang)])
            c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
            out[k] = dict(x=float(ped[0] - (c * q[0] - s * q[1])), y=float(ped[1] - (s * q[0] + c * q[1])), deg=float(deg), score=0.0, good=True, filled=True)
    return out


TIP = 1.055  # sylwetka buta kończy się 15 mm (±1,4) przed czubkiem podeszwy: przód jest cienki, rozmyty i odcięty percentylem — film 4, 14 klatek


def apply(frames, poses, tmpl, F, P):
    """Wpisuje kostkę, piętę i palce z buta do punktów ciała (noga od strony kamery). Klatka, na której but się zgubił,
    dostaje pewność 0 dla tych punktów — silnik ją pominie, zamiast mieszać dwa źródła. Zwraca liczbę poprawionych klatek."""
    ix, bad = SIDE[P["facing"]], set(F.get("bad", []))
    for k, p in poses.items():
        p["good"] = p["score"] >= MIN_SCORE and not p.get("edge") and k not in bad and \
            abs(np.hypot(*(carry(p, F["axle"]) - np.array(F["bb"]))) - F["r"]) <= max(3.0, 0.08 * F["r"])
    poses.update(fill(poses, F, frames))
    q = {k: np.array(v, float) for k, v in tmpl["q"].items()}
    q["toe"] = q["heel"] + TIP * (q["toe"] - q["heel"])
    n = 0
    for k, f in enumerate(frames):
        lm = f.get("lm")
        if not lm:
            continue
        p = poses.get(k)
        if p and p.get("good"):
            for name in ("ankle", "heel", "toe"):
                x = from_ts(P, carry(p, q[name]))
                lm[ix[name]] = [round(float(x[0]) / P["w"], 5), round(float(x[1]) / P["h"], 5), 1.0]
            n += 1
        elif P["ride"].get(k):
            for name in ("ankle", "heel", "toe"):
                lm[ix[name]][2] = 0.0
    return n


# ── kolano z dwóch odcinków ──
def knee_ik(frames, poses, P):
    """Kolano jako przecięcie dwóch okręgów: wokół biodra (długość uda) i wokół kostki z buta (długość podudzia). Model pozy
    stawia kolano za wysoko, gdy udo jest poziomo (zlewa się z nogawką), a długości odcinków są stałe. Długości — mediana
    z ćwiartki klatek o najbardziej wyprostowanej nodze, gdzie model widzi kolano najpewniej. Tylko na punktach z dużego modelu:
    mały skraca udo o ok. 5 % i wynik byłby gorszy niż bez tej poprawki. Zwraca opis {used, thigh, shank, why}."""
    ix, w, h = SIDE[P["facing"]], P["w"], P["h"]
    ks = [k for k, p in poses.items() if p.get("good") and not p.get("filled") and P["spin"].get(k) and frames[k].get("lm")]
    if len(ks) < 60:
        return dict(used=False, why="za mało klatek z butem")
    pt = lambda k, n: np.array([frames[k]["lm"][ix[n]][0] * w, frames[k]["lm"][ix[n]][1] * h])
    H, K, A = (np.array([pt(k, n) for k in ks]) for n in ("hip", "knee", "ankle"))
    ha = np.hypot(*(H - A).T)
    ext = ha >= np.percentile(ha, 75)
    th, sk = np.hypot(*(H - K).T)[ext], np.hypot(*(K - A).T)[ext]
    L1, L2 = float(np.median(th)), float(np.median(sk))
    sd = lambda a: float(1.4826 * np.median(np.abs(a - np.median(a))) / np.median(a))
    info = dict(used=False, thigh=round(L1, 1), shank=round(L2, 1))
    if not (0.8 <= L1 / L2 <= 1.2) or sd(th) > 0.09 or sd(sk) > 0.09:
        info["why"] = "długości uda i podudzia niepewne"
        return info
    if (ha > L1 + L2).mean() > 0.03:
        info["why"] = "noga dłuższa niż udo i podudzie razem"
        return info
    n = 0
    for k, p in poses.items():
        lm = frames[k].get("lm")
        if not (p.get("good") and lm):
            continue
        Hk, Ak, Kk = pt(k, "hip"), pt(k, "ankle"), pt(k, "knee")
        d = float(np.hypot(*(Ak - Hk)))
        if d < 1:
            continue
        d2 = min(max(d, abs(L1 - L2) + 1e-6), L1 + L2 - 1e-6)
        a = (L1 * L1 - L2 * L2 + d2 * d2) / (2 * d2)
        hh = math.sqrt(max(0.0, L1 * L1 - a * a))
        u = (Ak - Hk) / d
        nn = np.array([-u[1], u[0]])
        c1, c2 = Hk + a * u + hh * nn, Hk + a * u - hh * nn
        kn = c1 if np.hypot(*(c1 - Kk)) < np.hypot(*(c2 - Kk)) else c2
        lm[ix["knee"]] = [round(float(kn[0]) / w, 5), round(float(kn[1]) / h, 5), lm[ix["knee"]][2]]
        n += 1
    info.update(used=True, frames=n)
    return info


# ── tarcza na tle ──
def _rim(g, x, y, r, n=96):
    """Brzeg tarczy na promieniach wokół (x, y): w pobliżu promienia r miejsce największej zmiany jasności o wspólnym znaku
    (tarcza ciemniejsza albo jaśniejsza od otoczenia). Zwraca (punkty brzegu, jaka część obwodu ma wyraźny brzeg)."""
    a = np.arange(n) * 2 * math.pi / n
    rs = np.arange(0.82 * r, 1.18 * r, 0.5)
    mx, my = (x + np.outer(np.cos(a), rs)).astype(np.float32), (y + np.outer(np.sin(a), rs)).astype(np.float32)
    V = cv2.remap(g, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    k = 5                                                    # różnica średnich po 2,5 px z obu stron
    c = np.cumsum(np.pad(V, ((0, 0), (1, 0))), axis=1)
    D = (c[:, 2 * k:] - 2 * c[:, k:-k] + c[:, :-2 * k]) / k   # na zewnątrz minus w środku
    best = (None, 0.0)
    for sg in (1, -1):
        j = np.argmax(sg * D, axis=1)
        v = (sg * D)[np.arange(n), j]
        ok = v > 14
        if ok.mean() > best[1]:
            q = rs[j + k] - 0.25
            best = (np.c_[x + np.cos(a) * q, y + np.sin(a) * q][ok], float(ok.mean()))
    return best


def _refine(g, x, y, r):
    """Okrąg dopasowany do brzegu tarczy (kilka przebiegów, odrzucając punkty z innych krawędzi). Zwraca (x, y, r, ocena):
    ocena — część obwodu, na której brzeg leży na tym okręgu."""
    sc = 0.0
    for tol in (0.12, 0.07, 0.045, 0.03):
        P, _ = _rim(g, x, y, r)
        if P is None or len(P) < 20:
            return x, y, r, 0.0
        for _ in range(4):
            e = np.abs(np.hypot(P[:, 0] - x, P[:, 1] - y) - r) <= tol * r
            if e.sum() < 16:
                return x, y, r, 0.0
            q = P[e]
            A = np.c_[2 * q, np.ones(len(q))]
            s_, *_r = np.linalg.lstsq(A, (q ** 2).sum(1), rcond=None)
            x, y, r = float(s_[0]), float(s_[1]), math.sqrt(max(1.0, s_[2] + s_[0] ** 2 + s_[1] ** 2))
        sc = float((np.abs(np.hypot(P[:, 0] - x, P[:, 1] - y) - r) <= tol * r).sum()) / 96
    return x, y, r, sc


def chainring(bg, cx, cy, r):
    """Środek tarczy albo jej osłony na medianie tła (okrąg współśrodkowy z suportem), szukany w pobliżu (cx, cy);
    r — promień korby w pikselach tła. Zwraca {ok, x, y, disc, votes, rim} — rim: na jakiej części obwodu widać brzeg.
    Okręgi z głosowania Hougha (także na odbiciu lustrzanym — kolejność głosów zależała od strony, z której stoi rower) dociągam
    do brzegu tarczy i biorę ten, którego brzeg widać na największej części obwodu. Wcześniej wygrywał pierwszy z głosowania: na
    odbitym filmie 7 był to okrąg o 26 % za duży i suport uciekał o 11 mm (22.12.2026)."""
    R = 2.2 * r
    h, w = bg.shape[:2]
    x0, y0, x1, y1 = int(max(0, cx - R)), int(max(0, cy - R)), int(min(w, cx + R)), int(min(h, cy + R))
    res = dict(ok=False)
    if x1 - x0 <= 10 or y1 - y0 <= 10:
        return res
    S = 2.0 * 40.0 / max(8.0, r)                              # tarcza zawsze w tej samej wielkości (korba ok. 80 px)
    g = cv2.GaussianBlur(cv2.resize(bg[y0:y1, x0:x1], None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC), (5, 5), 1.5)
    m = cv2.flip(g, 1)
    first, C = None, []
    for p2 in (40, 32, 25, 20):                               # od najpewniejszych okręgów do słabszych
        for im, mir in ((g, False), (m, True)):
            H = cv2.HoughCircles(im, cv2.HOUGH_GRADIENT, dp=1, minDist=2, param1=60, param2=p2, minRadius=int(0.3 * r * S), maxRadius=int(1.3 * r * S))
            for a, b, c in ([] if H is None else H[0][:40]):
                a = g.shape[1] - 1 - a if mir else a
                if math.hypot(a / S + x0 - cx, b / S + y0 - cy) <= 0.8 * r:
                    C.append((float(a), float(b), float(c)))
                    if first is None:
                        first = (float(a), float(b), float(c), p2)
        if len(C) >= 12:
            break
    if not C:
        return res
    best = max((_refine(g, *q) for q in C), key=lambda q: q[3])
    if best[3] >= 0.5 and 0.3 * r * S <= best[2] <= 1.3 * r * S and math.hypot(best[0] / S + x0 - cx, best[1] / S + y0 - cy) <= 0.8 * r:
        x, y, d, rim = best
    else:                                                     # brzegu nie widać na połowie obwodu — jak dotąd najmocniejszy okrąg
        x, y, d, rim = first[0], first[1], first[2], best[3]
    res.update(ok=True, x=x / S + x0, y=y / S + y0, disc=d / S, votes=first[3], rim=round(rim, 2))
    return res
