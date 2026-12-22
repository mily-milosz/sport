// Ironroad · Bike fit — gdzie na zdjęciu położyć kafelki z kątami (czyste funkcje, bez DOM; działa też w Node do testów).
// Każdy kafelek szuka miejsca w widocznej części zdjęcia obok sylwetki: jak najbliżej swojego kąta, nie na ciele, bez nakładania na
// inne kafelki i bez krzyżowania odnośników. Jednostka: piksel ekranu (kafelki mają stały rozmiar niezależnie od powiększenia).
// Kara miejsca: długość odnośnika + wejście kafelka na sylwetkę + odnośnik przez ciało, przez ramię kąta albo tuż obok punktu; do tego
// kary za sąsiadów. Wynik jest dokładny (najlepszy z siatki 27×19), ale prawie wszystkie miejsca odpadają po tanim ograniczeniu z dołu.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FITT = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, GX = 26, GY = 18, EDGE = 6, GAP = 6;
  const dist = (ax, ay, bx, by) => { const x = ax - bx, y = ay - by; return Math.sqrt(x * x + y * y); };
  // punkt od odcinka a–b
  function dSeg(qx, qy, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy, t = l2 ? clamp(((qx - ax) * vx + (qy - ay) * vy) / l2, 0, 1) : 0;
    return dist(qx, qy, ax + t * vx, ay + t * vy);
  }
  // czy odcinki a–b i p–q przecinają się w środku
  function cross(ax, ay, bx, by, px, py, qx, qy) {
    const d = (bx - ax) * (qy - py) - (by - ay) * (qx - px); if (d < 1e-9 && d > -1e-9) return false;
    const t = ((px - ax) * (qy - py) - (py - ay) * (qx - px)) / d, s = ((px - ax) * (by - ay) - (py - ay) * (bx - ax)) / d;
    return t > 0 && t < 1 && s > 0 && s < 1;
  }
  const dPtR = (x, y, X, Y, W, H) => { const dx = x < X ? X - x : x > X + W ? x - X - W : 0, dy = y < Y ? Y - y : y > Y + H ? y - Y - H : 0; return Math.sqrt(dx * dx + dy * dy); };
  // odcinek a–b i prostokąt: czy się stykają (obcinanie odcinka bokami)
  function hitsR(ax, ay, bx, by, X, Y, W, H) {
    let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
    for (let i = 0; i < 4; i++) {
      const p = i === 0 ? -dx : i === 1 ? dx : i === 2 ? -dy : dy, q = i === 0 ? ax - X : i === 1 ? X + W - ax : i === 2 ? ay - Y : Y + H - ay;
      if (p === 0) { if (q < 0) return false; } else { const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } }
    }
    return true;
  }
  const dSegR = (ax, ay, bx, by, X, Y, W, H) => hitsR(ax, ay, bx, by, X, Y, W, H) ? 0 : Math.min(dPtR(ax, ay, X, Y, W, H), dPtR(bx, by, X, Y, W, H),
    dSeg(X, Y, ax, ay, bx, by), dSeg(X + W, Y, ax, ay, bx, by), dSeg(X + W, Y + H, ax, ay, bx, by), dSeg(X, Y + H, ax, ay, bx, by));

  // kąt (wierzchołek v, od kierunku a1 o d, promień r) → punkty w polu kąta, w których może skończyć się odnośnik, od najlepszego
  const FS = [0.5, 0.38, 0.62, 0.27, 0.73], TS = [1, 0.8, 1.2];
  function field(w) {
    const th = Math.abs(w.d), rc = clamp(th > 0.02 ? 4 * w.r * Math.sin(th / 2) / (3 * th) : 2 * w.r / 3, 0.45 * w.r, 0.7 * w.r);
    const at = (f, t) => ({ x: w.v.x + Math.cos(w.a1 + w.d * f) * t, y: w.v.y + Math.sin(w.a1 + w.d * f) * t }), c = at(0.5, rc), q = [];
    for (const f of FS) for (const t of TS) { const p = at(f, rc * t); q.push({ x: p.x, y: p.y, e: 1.2 * dist(p.x, p.y, c.x, c.y), f, t }); }
    return { c, q: q.sort((a, b) => a.e - b.e) };
  }
  // przygotowanie kafelka: { w, h, p — kotwica, wedge: { v, a1, d, r, arms: [[punkt, pomocnicze?], …] } albo null }
  const ready = n => { if (n.wedge && !n.fld) n.fld = field(n.wedge); return n; };
  const goal = n => n.fld ? n.fld.c : n.p;
  // punkt zaczepienia: środek boku kafelka bliższego kąta (dla kafelka nad albo pod kątem — dolna albo górna krawędź)
  function attach(n, X, Y) {
    const p = goal(n);
    if (p.x < X - 14 || p.x > X + n.w + 14) return { x: p.x < X ? X : X + n.w, y: Y + n.h / 2, side: p.x < X ? 'l' : 'r' };
    return { x: clamp(p.x, X + 8, X + n.w - 8), y: p.y < Y + n.h / 2 ? Y : Y + n.h, side: p.y < Y + n.h / 2 ? 't' : 'b' };
  }
  const stub = B => B.side === 'l' ? B.x - 10 : B.side === 'r' ? B.x + 10 : B.x; // krótki poziomy odcinek przy kafelku
  // Odnośnik to jedna prosta od kafelka w pole kąta. Koniec: jak najbliżej środka pola, ale bez przecinania ramion kąta (linia
  // pomocnicza tańsza niż linia ciała) i nie tuż obok punktów. pts: [x0, y0, x1, y1, …]
  function aim(n, B, pts) {
    if (!n.fld) return { x: n.p.x, y: n.p.y, e: 0 };
    const kx = stub(B), ky = B.y, w = n.wedge; let bx = 0, by = 0, be = Infinity;
    for (const q of n.fld.q) {
      if (q.e >= be) break;
      const e = endCost(w, q, kx, ky, pts, be);
      if (e < be) { be = e; bx = q.x; by = q.y; }
    }
    return { x: bx, y: by, e: be };
  }
  // kara końca odnośnika q (z field) dla prostej od (kx, ky); max — powyżej tej wartości wynik nie ma znaczenia
  function endCost(w, q, kx, ky, pts, max) {
    let e = q.e;
    for (const [a, soft] of w.arms) if (cross(kx, ky, q.x, q.y, w.v.x, w.v.y, a.x, a.y)) e += soft ? 14 : 130;
    for (let i = 0; i < pts.length && e < max; i += 2) { const d = dSeg(pts[i], pts[i + 1], kx, ky, q.x, q.y); if (d < 8) e += 40 + 5 * (8 - d); }
    return e;
  }

  // env: { x0, y0, x1, y1 — gdzie wolno kłaść, caps: [{ ax, ay, bx, by, r, core, w }] — sylwetka i inne przeszkody, pts — punkty }
  // Dodatkowo, dla wyniku z filmu (układ liczony raz, więc może trwać dłużej): env.fixed — kafelki, które już mają miejsce (pole spot
  // wyniku), nowe ich nie zasłaniają i nie krzyżują odnośników; env.grid — [kolumny, wiersze] gęstszej siatki; env.all — wszystkie
  // kolejności; n.home — { x, y } ulubiony środek kafelka (ten sam układ na każdym filmie, dopóki się tam mieści)
  // prev: dotychczasowe położenia [{ x, y }] — zostają, dopóki nie są wyraźnie gorsze (kafelki nie skaczą bez powodu)
  // → [{ x, y, spot }] (lewy górny róg)
  function place(notes, env, prev) {
    const { x0, y0, x1, y1, caps, pts } = env, N = notes.length, fixed = env.fixed || [], [gx, gy] = env.grid || [GX, GY]; if (!N) return [];
    notes.forEach(ready);
    // kafelek na sylwetce
    const onBody = (X, Y, W, H) => {
      let e = 0;
      for (const k of caps) {
        if (Math.min(k.ax, k.bx) - k.r > X + W || Math.max(k.ax, k.bx) + k.r < X || Math.min(k.ay, k.by) - k.r > Y + H || Math.max(k.ay, k.by) + k.r < Y) continue;
        const d = dSegR(k.ax, k.ay, k.bx, k.by, X, Y, W, H); if (d < k.r) e += (70 * (k.r - d) + 60) * k.w;
      }
      return e;
    };
    // pełny koszt miejsca bez sąsiadów; low — to, co już policzone (sylwetka)
    const full = (n, X, Y, low) => {
      const B = attach(n, X, Y), A = aim(n, B, pts), L = dist(A.x, A.y, B.x, B.y), steps = Math.max(4, Math.round(L / 6)), skip = n.wedge ? n.wedge.r * 0.6 : 10; let e = low + A.e + L;
      for (let i = 1; i < steps; i++) {
        const qx = A.x + (B.x - A.x) * i / steps, qy = A.y + (B.y - A.y) * i / steps; if (L * i / steps < skip) continue;
        for (const k of caps) if (dSeg(qx, qy, k.ax, k.ay, k.bx, k.by) < k.core) { e += 2.5 * L / steps; break; }
      }
      return { e, X, Y, W: n.w, H: n.h, Ax: A.x, Ay: A.y, Bx: B.x, By: B.y };
    };
    // siatka miejsc z ograniczeniem z dołu (sylwetka + odległość od środka pola), rosnąco; pełny koszt dopiero na żądanie
    const spots = notes.map(n => {
      const g = goal(n), q = [];
      for (let i = 0; i <= gx; i++) for (let j = 0; j <= gy; j++) {
        const X = x0 + EDGE + (x1 - x0 - 2 * EDGE - n.w) * i / gx, Y = y0 + EDGE + (y1 - y0 - 2 * EDGE - n.h) * j / gy;
        if (X < x0 + EDGE - 1e-6 || Y < y0 + EDGE - 1e-6) continue;
        const b = onBody(X, Y, n.w, n.h) + (n.home ? 0.8 * dist(X + n.w / 2, Y + n.h / 2, n.home.x, n.home.y) : 0), B = attach(n, X, Y); q.push({ low: b + dist(g.x, g.y, B.x, B.y), b, X, Y, f: null });
      }
      return q.sort((a, b) => a.low - b.low);
    });
    // kara za sąsiada; Infinity, gdy kafelki nachodzą na siebie
    const pair = (a, b) => {
      if (Math.min(a.X + a.W, b.X + b.W) - Math.max(a.X, b.X) + GAP > 0 && Math.min(a.Y + a.H, b.Y + b.H) - Math.max(a.Y, b.Y) + GAP > 0) return Infinity;
      return (cross(a.Ax, a.Ay, a.Bx, a.By, b.Ax, b.Ay, b.Bx, b.By) ? 160 : 0) + (hitsR(a.Ax, a.Ay, a.Bx, a.By, b.X, b.Y, b.W, b.H) ? 400 : 0) + (hitsR(b.Ax, b.Ay, b.Bx, b.By, a.X, a.Y, a.W, a.H) ? 400 : 0);
    };
    const best = (i, others) => {
      const n = notes[i]; let b = null, be = Infinity;
      for (const s of spots[i]) {
        if (s.low >= be) break;
        const f = s.f || (s.f = full(n, s.X, s.Y, s.b)); let e = f.e;
        for (const o of others) { if (e >= be) break; if (o) e += pair(f, o); }
        for (const o of fixed) { if (e >= be) break; e += pair(f, o); }
        if (e < be) { be = e; b = f; }
      }
      if (!b) { const X = clamp(n.p.x - n.w / 2, x0 + EDGE, Math.max(x0 + EDGE, x1 - EDGE - n.w)), Y = y0 + EDGE; b = full(n, X, Y, 0); } // nie ma miejsca: przy górnej krawędzi
      return { f: b, e: be };
    };
    // kilka kolejności układania, w każdej dwa przebiegi poprawek; zostaje najtańsza. Gdy każdy ma swoje najlepsze miejsce — od razu koniec
    const free = notes.map((_, i) => best(i, []).e).reduce((a, b) => a + b, 0), ids = notes.map((_, i) => i); let win = null;
    const perm = a => a.length < 2 ? [a] : a.flatMap((v, i) => perm(a.filter((_, j) => j !== i)).map(r => [v, ...r]));
    for (const ord of env.all ? perm(ids) : [ids, ids.slice().reverse(), ids.map(i => (i + 1) % N), ids.map(i => (i + 2) % N)]) {
      const at = new Array(N).fill(null); let sum = 0;
      for (const i of ord) at[i] = best(i, at).f;
      for (let pass = 0; pass < 2; pass++) { sum = 0; for (const i of ord) { at[i] = null; const b = best(i, at); at[i] = b.f; sum += Math.min(b.e, 1e5); } }
      if (!win || sum < win.sum) win = { sum, at };
      if (win.sum <= free + 1e-6) break;
    }
    if (prev && prev.length === N) {
      const at = notes.map((n, i) => full(n, prev[i].x, prev[i].y, onBody(prev[i].x, prev[i].y, n.w, n.h))), inside = at.every(f => f.X >= x0 + 1 && f.Y >= y0 + 1 && f.X + f.W <= x1 - 1 && f.Y + f.H <= y1 - 1);
      let sum = 0; for (let i = 0; i < N; i++) { sum += at[i].e; for (let j = 0; j < N; j++) if (j !== i) sum += pair(at[i], at[j]); }
      if (inside && sum <= 1.15 * win.sum + 12 * N) return prev;
    }
    return win.at.map(f => ({ x: f.X, y: f.Y, spot: f }));
  }
  return { place, attach, aim, endCost, stub, ready, field, dSeg, dist };
});
