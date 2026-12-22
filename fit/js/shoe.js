// Ironroad · Bike fit — ten sam but na kilku zdjęciach z boku (czyste funkcje, bez DOM; działa też w Node do testów).
// Z filmu wiadomo, że but to sztywny kształt, kostka siedzi w nim w stałym miejscu, a oś pedału krąży po okręgu wokół
// suportu. Na 3–4 zdjęciach z korbą w różnych położeniach (6:00, 3:00, 12:00, 9:00) robię to samo w małej skali:
//  1. wycinam but z jednego zdjęcia (szablon z krawędzi obrazu) i szukam go na pozostałych z obrotem i przesunięciem,
//  2. szukam punktu w bucie (oś pedału), który na wszystkich zdjęciach leży na jednym okręgu korby wokół suportu,
//     przy znanych w przybliżeniu położeniach korby i ze środkiem osłony tarczy jako podpowiedzią — pedał jest bliżej
//     aparatu niż osłona, więc jego okrąg wychodzi na obrazie ok. 5% większy i odsunięty od środka kadru,
//  3. kostkę, piętę i palce uśredniam w układzie buta z punktów modelu pozy ze wszystkich zdjęć i przenoszę z powrotem.
// Każde zdjęcie próbuję jako szablon; wygrywa to, przy którym oś pedału najlepiej leży na okręgu.
// Sprawdzone na zdjęciach z 21.12.2026 (6:00 / 3:00 / 12:00) względem punktów wskazanych ręcznie: oś pedału 1–11 mm,
// kostka 1–5 mm (model pozy: 19–29 mm).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FITS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DEG = 180 / Math.PI;
  const rot = (v, th) => { const c = Math.cos(th), s = Math.sin(th); return { x: c * v.x - s * v.y, y: s * v.x + c * v.y }; };
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y }), add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  const len = v => Math.hypot(v.x, v.y);

  // RGBA → siła krawędzi (Sobel) w skali k (uśrednianie bloków, potem lekkie rozmycie)
  function edges(img, k) {
    const W = Math.max(8, Math.round(img.width * k)), H = Math.max(8, Math.round(img.height * k)), g = new Float32Array(W * H), n = new Float32Array(W * H);
    const d = img.data, iw = img.width, ih = img.height, sx = img.width / W, sy = img.height / H;
    for (let y = 0; y < ih; y++) { const Y = Math.min(H - 1, Math.floor(y / sy)); for (let x = 0; x < iw; x++) { const i = (y * iw + x) * 4, X = Math.min(W - 1, Math.floor(x / sx)); g[Y * W + X] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n[Y * W + X]++; } }
    for (let i = 0; i < g.length; i++) g[i] /= n[i] || 1;
    const b = new Float32Array(W * H); // rozmycie 3×3
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += g[(y + j) * W + x + i] * (i && j ? 1 : i || j ? 2 : 4); b[y * W + x] = s / 16; }
    const e = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const gx = b[p - W + 1] + 2 * b[p + 1] + b[p + W + 1] - b[p - W - 1] - 2 * b[p - 1] - b[p + W - 1];
      const gy = b[p + W - 1] + 2 * b[p + W] + b[p + W + 1] - b[p - W - 1] - 2 * b[p - W] - b[p - W + 1];
      e[p] = Math.hypot(gx, gy);
    }
    return { w: W, h: H, k, e };
  }

  // RGBA → odcienie szarości w skali k (do szukania końców buta)
  function gray(img, k) {
    const W = Math.max(8, Math.round(img.width * k)), H = Math.max(8, Math.round(img.height * k)), g = new Float32Array(W * H), n = new Float32Array(W * H);
    const d = img.data, iw = img.width, ih = img.height, sx = img.width / W, sy = img.height / H;
    for (let y = 0; y < ih; y++) { const Y = Math.min(H - 1, Math.floor(y / sy)); for (let x = 0; x < iw; x++) { const i = (y * iw + x) * 4, X = Math.min(W - 1, Math.floor(x / sx)); g[Y * W + X] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n[Y * W + X]++; } }
    for (let i = 0; i < g.length; i++) g[i] /= n[i] || 1;
    return { w: W, h: H, k, g };
  }
  // koniec buta: od środka buta idę wzdłuż linii pięta–palce (w przód albo w tył), dopóki obraz jest ciemny jak but;
  // koniec to ostatni ciemny piksel przed jasnym tłem (3 jasne z rzędu). Pełne piksele; null, gdy buta nie da się odróżnić.
  function shoeEnd(G, from, dir, maxLen) {
    const k = G.k, at = p => { const x = Math.round(p.x * k), y = Math.round(p.y * k); return x < 0 || y < 0 || x >= G.w || y >= G.h ? null : G.g[y * G.w + x]; };
    const u = mul(dir, 1 / (len(dir) || 1)), vals = [];
    for (let t = -0.15 * maxLen; t <= 0.15 * maxLen; t += 1 / k) { const v = at(add(from, mul(u, t))); if (v != null) vals.push(v); }
    if (vals.length < 3) return null;
    vals.sort((a, b) => a - b); const shoe = vals[vals.length >> 1];
    let last = null, bright = 0;
    for (let t = 0; t <= maxLen; t += 1 / k) {
      const p = add(from, mul(u, t)), v = at(p); if (v == null) break;
      if (v < shoe + 45) { last = p; bright = 0; } else if (++bright >= 3) break;
    }
    return bright >= 3 ? last : null; // bez jasnego tła za butem (np. but na tle osłony) — nie wiadomo, gdzie koniec
  }

  // obszar buta z punktów modelu pozy (pięta, palce, kostka): czworokąt od pięty do palców, od spodu podeszwy po kostkę
  function shoeBox(P) {
    const h = P.heel, t = P.toe, a = P.ankle, L = len(sub(t, h)), u = mul(sub(t, h), 1 / L);
    let n = { x: u.y, y: -u.x }; if (n.x * (a.x - h.x) + n.y * (a.y - h.y) < 0) n = mul(n, -1);
    const P4 = (cu, cn) => add(add(cu < 0 ? h : t, mul(u, cu * L)), mul(n, cn * L));
    return [P4(-0.15, -0.18), P4(0.12, -0.18), P4(0.12, 0.25), P4(-0.15, 0.55)];
  }
  const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };

  // szablon: punkty krawędzi wewnątrz obszaru buta, względem jego środka (w pikselach skali E)
  function template(E, box) {
    const q = box.map(p => mul(p, E.k)), xs = q.map(p => p.x), ys = q.map(p => p.y);
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
    const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, pts = [];
    for (let y = Math.max(1, y0); y <= Math.min(E.h - 2, y1); y++) for (let x = Math.max(1, x0); x <= Math.min(E.w - 2, x1); x++)
      if (inPoly({ x, y }, q)) pts.push({ dx: x - c.x, dy: y - c.y, v: E.e[y * E.w + x] });
    let ss = 0; for (const p of pts) ss += p.v * p.v;
    return { c, pts, norm: Math.sqrt(ss) || 1 };
  }
  // znormalizowana korelacja szablonu obróconego o th, ze środkiem w (cx, cy) na obrazie E (jak cv2 TM_CCORR_NORMED z maską)
  function score(T, E, th, cx, cy, off) {
    let st = 0, si = 0; const W = E.w, H = E.h, e = E.e;
    for (let i = 0; i < T.pts.length; i++) {
      const o = off[i], x = Math.round(cx + o[0]), y = Math.round(cy + o[1]);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const v = e[y * W + x]; st += T.pts[i].v * v; si += v * v;
    }
    return si > 0 ? st / (T.norm * Math.sqrt(si)) : 0;
  }
  const offsets = (T, th) => { const c = Math.cos(th), s = Math.sin(th); return T.pts.map(p => [c * p.dx - s * p.dy, s * p.dx + c * p.dy]); };
  // szukanie: zgrubnie (krok kąta 3°, położenia co 2 px w ±R), potem dokładniej wokół najlepszego (0,5° i 1 px).
  // L — długość buta w pikselach E: zgodność minus kara za odejście od miejsca, gdzie stopę widzi model pozy (lam·(d/L)²).
  // Czarny but na ciemnej macie ma słabe krawędzie i bez kary szablon wolał mocne krawędzie ramy albo osłony o długość buta
  // dalej (zdjęcia z 22.12: pedał przy 6:00 znaleziony przy 2:00, korba 1,5 raza za długa).
  function find(T, E, guess, a0, span, R, L, lam) {
    const pen = (x, y) => L ? (lam || 0) * ((x - guess.x) ** 2 + (y - guess.y) ** 2) / (L * L) : 0;
    let best = { s: -1, v: -Infinity };
    for (let a = a0 - span; a <= a0 + span + 1e-9; a += 3) {
      const th = a / DEG, off = offsets(T, th);
      for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
        const x = guess.x + dx, y = guess.y + dy, s = score(T, E, th, x, y, off), v = s - pen(x, y); if (v > best.v) best = { s, v, a, x, y };
      }
    }
    const b0 = best;
    for (let a = b0.a - 3; a <= b0.a + 3 + 1e-9; a += 0.5) {
      const th = a / DEG, off = offsets(T, th);
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = b0.x + dx, y = b0.y + dy, s = score(T, E, th, x, y, off), v = s - pen(x, y); if (v > best.v) best = { s, v, a, x, y }; }
    }
    return best;
  }

  // Levenberg–Marquardt z pochodnymi liczonymi numerycznie i odporną stratą (soft-L1 przez wagi)
  function lm(fn, x0, it = 120) {
    let x = x0.slice(), lam = 1e-2;
    const rob = r => r.map(v => v / Math.sqrt(Math.sqrt(1 + v * v))); // soft-L1: koszt ≈ 2(√(1+r²)−1)
    const cost = r => rob(r).reduce((s, v) => s + v * v, 0);
    let r = fn(x), c = cost(r);
    for (let k = 0; k < it; k++) {
      const rr = rob(r), n = x.length, m = r.length, J = [];
      for (let j = 0; j < n; j++) { const h = 1e-4 * Math.max(1, Math.abs(x[j])), y = x.slice(); y[j] += h; const r2 = rob(fn(y)); J.push(r2.map((v, i) => (v - rr[i]) / h)); }
      const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => { let s = 0; for (let q = 0; q < m; q++) s += J[i][q] * J[j][q]; return s; }));
      const g = Array.from({ length: n }, (_, i) => { let s = 0; for (let q = 0; q < m; q++) s += J[i][q] * rr[q]; return s; });
      let ok = false;
      for (let t = 0; t < 8 && !ok; t++) {
        const M = A.map((row, i) => row.map((v, j) => v + (i === j ? lam * (v || 1) : 0)));
        const d = solveLin(M, g.map(v => -v)); if (!d) { lam *= 10; continue; }
        const y = x.map((v, i) => v + d[i]), ry = fn(y), cy = cost(ry);
        if (cy < c) { x = y; r = ry; ok = cy > c - 1e-10 ? 'stop' : true; c = cy; lam = Math.max(1e-7, lam / 3); } else lam *= 4;
      }
      if (!ok || ok === 'stop') break;
    }
    return { x, cost: c, r };
  }
  function solveLin(A, b) {
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < n; i++) {
      let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
      if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]];
      for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
    return x;
  }

  // shots: [{ E (edges), P: { heel, toe, ankle, pedal? } (pełne piksele), man: { ankle, heel, toe, pedal } — punkty przesunięte
  // ręcznie (true), nom: kąt korby w stopniach (0 = 12:00, 90 = 3:00) albo null }]
  // ring: środek osłony tarczy (pełne piksele, wspólny dla zdjęć), size: { w, h } zdjęcia, facing: 1 = jedzie w prawo, −1 w lewo
  // Zwraca { per: [{ ankle, heel, toe, pedal, deg, match, footRot }], bb, r, m, tpl, cost, tf, cT, shoe } albo null.
  const mapper = (tf, cT) => ({ map: (p, j) => add(tf[j].c, rot(sub(p, cT), tf[j].th)), back: (p, j) => add(cT, rot(sub(p, tf[j].c), -tf[j].th)) });
  // oś pedału (w układzie szablonu), suport, promień, kąty korby, powiększenie pedał/osłona: najmniejsze kwadraty;
  // axle — oś pedału ustalona (z punktu przesuniętego ręcznie), wtedy szukam tylko suportu, promienia i kątów
  function solve(shots, map, ring, size, facing, a0, axle) {
    const n = shots.length, c0 = { x: size.w / 2, y: size.h / 2 }, nom = shots.map(s => s.nom), o = axle ? 0 : 2;
    const res = x => {
      const a = axle || { x: x[0], y: x[1] }, bb = { x: x[o], y: x[o + 1] }, r = x[o + 2], m = x[o + 3 + n], out = [];
      for (let j = 0; j < n; j++) {
        const A = map(a, j), d = x[o + 3 + j] / DEG, Q = { x: bb.x + r * facing * Math.sin(d), y: bb.y - r * Math.cos(d) };
        out.push((A.x - Q.x) / 3, (A.y - Q.y) / 3);
        if (nom[j] != null) out.push((((x[o + 3 + j] - nom[j] + 540) % 360) - 180) / 8);
      }
      const Bp = add(c0, mul(sub(ring, c0), m)); out.push((bb.x - Bp.x) / 4, (bb.y - Bp.y) / 4, (m - 1.05) / 0.03);
      return out;
    };
    const withP = shots.filter(q => q.P.pedal), r0 = withP.length ? withP.reduce((s, q) => s + len(sub(q.P.pedal, ring)), 0) / withP.length : 100;
    const ang0 = nom.map((v, j) => v != null ? v : Math.atan2(facing * (shots[j].P.toe.x - ring.x), -(shots[j].P.toe.y - ring.y)) * DEG);
    const sol = lm(res, (axle ? [] : [a0.x, a0.y]).concat([ring.x, ring.y, r0], ang0, [1.05]));
    const x = sol.x;
    return { cost: sol.cost, axle: axle || { x: x[0], y: x[1] }, bb: { x: x[o], y: x[o + 1] }, r: x[o + 2], deg: x.slice(o + 3, o + 3 + n).map(v => ((v % 360) + 360) % 360), m: x[o + 3 + n] };
  }
  // punkty buta w układzie szablonu: ze zdjęć z punktem przesuniętym ręcznie (gdy są), inaczej średnia z modelu pozy ze wszystkich
  function inShoe(shots, back, key) {
    const man = shots.map((s, j) => [s, j]).filter(([s]) => s.man && s.man[key]), use = man.length ? man : shots.map((s, j) => [s, j]);
    const q = use.map(([s, j]) => back(s.P[key], j));
    return { x: q.reduce((v, p) => v + p.x, 0) / q.length, y: q.reduce((v, p) => v + p.y, 0) / q.length };
  }
  function finish(shots, tf, cT, ring, size, facing, tpl, a0) {
    const { map, back } = mapper(tf, cT);
    const fixed = shots.some(s => s.man && s.man.pedal) ? inShoe(shots, back, 'pedal') : null;
    const S = solve(shots, map, ring, size, facing, a0, fixed);
    if (!(S.r > 20) || S.r > 0.25 * Math.max(size.w, size.h)) return null;
    const ank = inShoe(shots, back, 'ankle');
    let heel = inShoe(shots, back, 'heel'), toe = inShoe(shots, back, 'toe');
    // palce z przodu buta (model pozy stawia je kilka cm za nisko, przy osi pedału): na każdym zdjęciu szukam końca buta wzdłuż
    // linii pięta–palce przesuniętej o 6% długości buta w stronę kostki, przenoszę do układu szablonu i biorę medianę; punkt
    // przesunięty ręcznie wygrywa. Na zdjęciach z 21.12.2026: palce 18/50/20 mm od punktów ręcznych (było 51/15/53), przy czym
    // same punkty ręczne palców różnią się między zdjęciami w układzie buta o 17–35 mm.
    const ends = (key, sign) => {
      if (shots.some(s => s.man && s.man[key])) return null;
      const q = [];
      shots.forEach((s, j) => {
        if (!s.G) return;
        const h = map(heel, j), t = map(toe, j), L = len(sub(t, h)), A = map(ank, j);
        let n = { x: -(t.y - h.y) / L, y: (t.x - h.x) / L }; if (n.x * (A.x - h.x) + n.y * (A.y - h.y) < 0) n = mul(n, -1); // w stronę kostki
        const mid = add(mul(add(h, t), 0.5), mul(n, 0.06 * L)), d = mul(sub(t, h), sign);
        const e = shoeEnd(s.G, mid, d, 1.1 * L); if (e) q.push(back(e, j));
      });
      if (q.length < Math.min(2, shots.length)) return null;
      const md = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
      return { x: md(q.map(p => p.x)), y: md(q.map(p => p.y)) };
    };
    const t2 = ends('toe', 1); // pięta z modelu zostaje — trafia lepiej niż koniec buta (cholewka zasłania tył podeszwy)
    const okLen = (a, b) => { const L = len(sub(a, b)); return L > 1.2 * S.r && L < 2.3 * S.r; }; // but ok. 1,5–1,9 długości korby
    if (t2 && okLen(t2, heel)) toe = t2;
    return {
      tpl, cost: S.cost, bb: S.bb, r: S.r, m: S.m, tf, cT,
      per: shots.map((s, j) => ({ ankle: map(ank, j), heel: map(heel, j), toe: map(toe, j), pedal: map(S.axle, j), deg: S.deg[j], match: tf[j].s, footRot: tf[j].th * DEG })),
      shoe: { axle: S.axle, ankle: ank, heel, toe }, // w układzie zdjęcia-szablonu — do animacji obrotu
    };
  }
  function fit(shots, ring, size, facing) { // fit.lam — siła kary za odejście od stopy z modelu pozy (zob. find)
    if (shots.length < 3 || !ring) return null;
    let best = null;
    for (let ti = 0; ti < shots.length; ti++) {
      const S0 = shots[ti], E0 = S0.E, k = E0.k, T = template(E0, shoeBox(S0.P));
      if (T.pts.length < 60) continue;
      const cT = mul(T.c, 1 / k); // środek szablonu w pełnych pikselach
      const tf = [];
      let bad = false;
      for (let j = 0; j < shots.length; j++) {
        if (j === ti) { tf.push({ th: 0, c: cT, s: 1 }); continue; }
        const Sj = shots[j], dA = Math.atan2(Sj.P.toe.y - Sj.P.heel.y, Sj.P.toe.x - Sj.P.heel.x) - Math.atan2(S0.P.toe.y - S0.P.heel.y, S0.P.toe.x - S0.P.heel.x);
        const guess = mul(add(cT, mul(sub(add(Sj.P.heel, Sj.P.toe), add(S0.P.heel, S0.P.toe)), 0.5)), k);
        const Lj = len(sub(Sj.P.toe, Sj.P.heel)) * k;
        const b = find(T, Sj.E, guess, Math.round(((dA * DEG + 540) % 360) - 180), 30, Math.round(90 * k / 0.5 / 2) * 2, Lj, fit.lam);
        if (b.s < 0.45) { bad = true; break; }
        tf.push({ th: b.a / DEG, c: { x: b.x / k, y: b.y / k }, s: b.s });
      }
      if (bad) continue;
      const R0 = finish(shots, tf, cT, ring, size, facing, ti, S0.P.pedal || mul(add(S0.P.heel, S0.P.toe), 0.5)), why = R0 ? implausible(R0, shots) : 'solve';
      const R = why ? null : R0;
      if (fit.debug) fit.debug.push({ ti, why, tf: tf.map(t => ({ s: +t.s.toFixed(3), th: +(t.th * DEG).toFixed(1), c: [Math.round(t.c.x), Math.round(t.c.y)] })), R: R0 && { cost: +R0.cost.toFixed(2), r: +R0.r.toFixed(1), bb: [Math.round(R0.bb.x), Math.round(R0.bb.y)], deg: R0.per.map(q => Math.round(q.deg)), map: R0.per.map(q => ({ a: [Math.round(q.ankle.x), Math.round(q.ankle.y)], h: [Math.round(q.heel.x), Math.round(q.heel.y)], t: [Math.round(q.toe.x), Math.round(q.toe.y)] })) } });
      if (R && (!best || R.cost < best.cost)) best = R;
    }
    return best;
  }
  // Wynik niewiarygodny, gdy na którymś zdjęciu dopasowany but odchodzi od stopy z modelu pozy (pięta albo kostka dalej niż
  // 0,3 długości buta; dobre dopasowania: do 0,16) albo korba stoi ponad 45° od położenia wynikającego ze środka buta wokół
  // osłony tarczy (dobre: do 26°). Złe dopasowania na zdjęciach z 22.12 odchodziły o 0,4–1,4 długości buta i o 40–115°.
  function implausible(R, shots) {
    for (let j = 0; j < shots.length; j++) {
      const P = shots[j].P, q = R.per[j], L = Math.max(len(sub(P.toe, P.heel)), 0.8 * R.r);
      if (len(sub(q.heel, P.heel)) > 0.3 * L || len(sub(q.ankle, P.ankle)) > 0.3 * L) return 'stopa ' + j;
      if (shots[j].nom != null && Math.abs(((q.deg - shots[j].nom + 540) % 360) - 180) > 45) return 'korba ' + j;
    }
    return null;
  }
  // po ręcznej poprawce: te same dopasowania buta (bez ponownego szukania), nowe punkty buta, oś pedału i suport
  function refit(R, shots, ring, size, facing) {
    return finish(shots, R.tf, R.cT, ring, size, facing, R.tpl, R.shoe.axle) || R;
  }

  // wartość okresowa w obrocie korby z kilku ujęć: szereg Fouriera 1. rzędu (dokładnie przez 3 ujęcia, najmniejsze kwadraty przy 4)
  function periodic(degs, vals) {
    const rows = degs.map(g => [1, Math.cos(g / DEG), Math.sin(g / DEG)]);
    const A = [0, 1, 2].map(i => [0, 1, 2].map(j => rows.reduce((s, r) => s + r[i] * r[j], 0))), b = [0, 1, 2].map(i => rows.reduce((s, r, q) => s + r[i] * vals[q], 0));
    const c = degs.length >= 3 && solveLin(A, b) || [vals.reduce((s, v) => s + v, 0) / vals.length, 0, 0];
    return deg => c[0] + c[1] * Math.cos(deg / DEG) + c[2] * Math.sin(deg / DEG);
  }
  // noga w dowolnym położeniu korby: but obrócony o kąt stopy (interpolowany z ujęć), oś pedału na okręgu, kolano z długości odcinków;
  // hip — punkt albo funkcja kąta korby (biodro na siodle przesuwa się w obrocie o centymetr–dwa)
  function legAt(F, deg, hip, L1, L2, facing) {
    const a = F.shoe, d = deg / DEG, ped = { x: F.bb.x + F.r * facing * Math.sin(d), y: F.bb.y - F.r * Math.cos(d) };
    if (typeof hip === 'function') hip = hip(deg);
    const P = F.per, th = periodic(P.map(p => p.deg), P.map(p => p.footRot))(deg);
    const R = v => rot(v, th / DEG), A = add(ped, R(sub(a.ankle, a.axle))), H = add(ped, R(sub(a.heel, a.axle))), T = add(ped, R(sub(a.toe, a.axle)));
    const dd = Math.min(Math.max(len(sub(A, hip)), Math.abs(L1 - L2) + 1e-6), L1 + L2 - 1e-6), u = mul(sub(A, hip), 1 / len(sub(A, hip)));
    const aa = (L1 * L1 - L2 * L2 + dd * dd) / (2 * dd), hh = Math.sqrt(Math.max(0, L1 * L1 - aa * aa)), mid = add(hip, mul(u, aa));
    const k1 = { x: mid.x - hh * u.y, y: mid.y + hh * u.x }, k2 = { x: mid.x + hh * u.y, y: mid.y - hh * u.x };
    const K = (k1.x - hip.x) * facing > (k2.x - hip.x) * facing ? k1 : k2; // kolano przed linią biodro–kostka
    const ang = (p, q, r) => { const v1 = sub(p, q), v2 = sub(r, q); return Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (len(v1) * len(v2))))) * DEG; };
    return { pedal: ped, ankle: A, heel: H, toe: T, knee: K, hip, flex: 180 - ang(hip, K, A) };
  }

  fit.lam = 0.25;
  return { edges, gray, shoeEnd, shoeBox, template, find, fit, refit, legAt, periodic, lm, implausible };
});
