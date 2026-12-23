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
  function blocks(img, k) { // średnia jasność w blokach; numer bloku kolumny z tablicy, nie z dzielenia przy każdym pikselu
    const W = Math.max(8, Math.round(img.width * k)), H = Math.max(8, Math.round(img.height * k)), g = new Float32Array(W * H);
    const d = img.data, iw = img.width, ih = img.height, sx = iw / W, sy = ih / H, col = new Int32Array(iw), nx = new Int32Array(W), ny = new Int32Array(H);
    for (let x = 0; x < iw; x++) nx[col[x] = Math.min(W - 1, Math.floor(x / sx))]++;
    for (let y = 0, i = 0; y < ih; y++) { const Y = Math.min(H - 1, Math.floor(y / sy)), o = Y * W; ny[Y]++; for (let x = 0; x < iw; x++, i += 4) g[o + col[x]] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) g[i] /= nx[x] * ny[y] || 1;
    return { W, H, g };
  }
  function edges(img, k) {
    const { W, H, g } = blocks(img, k);
    const b = new Float32Array(W * H); // rozmycie 3×3
    for (let y = 1; y < H - 1; y++) for (let x = 1, p = y * W + 1; x < W - 1; x++, p++) b[p] = (g[p - W - 1] + g[p - W] * 2 + g[p - W + 1] + g[p - 1] * 2 + g[p] * 4 + g[p + 1] * 2 + g[p + W - 1] + g[p + W] * 2 + g[p + W + 1]) / 16;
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
  function gray(img, k) { const { W, H, g } = blocks(img, k); return { w: W, h: H, k, g }; }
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
  // Szukanie szablonu: znormalizowana korelacja (jak cv2 TM_CCORR_NORMED z maską), zgrubnie — krok kąta 3°, położenia co 2 px w ±R,
  // potem dokładniej wokół najlepszego (0,5° i 1 px).
  // L — długość buta w pikselach E: zgodność minus kara za odejście od miejsca, gdzie stopę widzi model pozy (lam·(d/L)²).
  // Czarny but na ciemnej macie ma słabe krawędzie i bez kary szablon wolał mocne krawędzie ramy albo osłony o długość buta
  // dalej (zdjęcia z 22.12: pedał przy 6:00 znaleziony przy 2:00, korba 1,5 raza za długa).
  // Szybkość (22.12 — strona stała przez to kilka–kilkanaście sekund): punkty szablonu idą od najsilniejszych krawędzi, a po
  // kawałku sprawdzam, czy miejsce może jeszcze wygrać. Z nierówności Cauchy’ego–Schwarza: zgodność² ≤ (suma²/energia dotąd +
  // energia pozostałych punktów szablonu) / energia szablonu. Odpadają tylko miejsca, które na pewno przegrywają, więc wynik jest
  // ten sam co przy pełnym liczeniu, kilkadziesiąt razy szybciej.
  function find(T, E, guess, a0, span, R, L, lam, lamA) {
    const W = E.w, H = E.h, e = E.e, pts = T.pts.slice().sort((a, b) => b.v - a.v), n = pts.length;
    const px = new Float64Array(n), py = new Float64Array(n), tv = new Float64Array(n), left = new Float64Array(n + 1), rx = new Int32Array(n), ry = new Int32Array(n), id = new Int32Array(n);
    for (let i = 0; i < n; i++) { px[i] = pts[i].dx; py[i] = pts[i].dy; tv[i] = pts[i].v; }
    for (let i = n - 1; i >= 0; i--) left[i] = left[i + 1] + tv[i] * tv[i]; // energia punktów od i do końca
    const tot = left[0] || 1, cuts = [...new Set([n >> 5, n >> 4, n >> 3, n >> 2, n >> 1, n].filter(m => m > 0))];
    let best = { s: -1, v: -Infinity };
    const scan = (angles, sh, g) => { // sh: przesunięcia w całych pikselach, od najbliższych
      for (const a of angles) {
        const pa = (lamA || 0) * ((a - a0) / 10) ** 2, th = a / DEG, c = Math.cos(th), s = Math.sin(th); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let i = 0; i < n; i++) {
          const x = rx[i] = Math.round(g.x + (c * px[i] - s * py[i])), y = ry[i] = Math.round(g.y + (s * px[i] + c * py[i])); id[i] = y * W + x;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        for (const [dx, dy] of sh) {
          const X = g.x + dx, Y = g.y + dy, pen = pa + (L ? (lam || 0) * ((X - guess.x) ** 2 + (Y - guess.y) ** 2) / (L * L) : 0), need = best.v + pen;
          if (need >= 1) continue; // zgodność nie przekracza 1
          const inside = x0 + dx >= 0 && y0 + dy >= 0 && x1 + dx < W && y1 + dy < H, o = dy * W + dx, lim = need > 0 ? need * need * tot * (1 - 1e-9) : -1;
          let st = 0, si = 0, i = 0, out = false;
          for (let q = 0; q < cuts.length; q++) {
            const m = cuts[q];
            if (inside) for (; i < m; i++) { const v = e[id[i] + o]; st += tv[i] * v; si += v * v; }
            else for (; i < m; i++) { const x = rx[i] + dx, y = ry[i] + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue; const v = e[y * W + x]; st += tv[i] * v; si += v * v; }
            if ((si > 0 ? st * st / si : 0) + left[m] < lim) { out = true; break; }
          }
          if (out) continue;
          const sc = si > 0 ? st / (T.norm * Math.sqrt(si)) : 0, v = sc - pen;
          if (v > best.v) best = { s: sc, v, a, x: X, y: Y };
        }
      }
    };
    const grid = (r, st) => { const q = []; for (let dy = -r; dy <= r; dy += st) for (let dx = -r; dx <= r; dx += st) q.push([dx, dy]); return q.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]); };
    const from = (c, sp, st) => { const q = []; for (let a = c - sp; a <= c + sp + 1e-9; a += st) q.push(a); return q.sort((a, b) => Math.abs(a - c) - Math.abs(b - c)); };
    scan(from(a0, span, 3), grid(R, 2), guess); // od środka: dobry wynik na początku odcina resztę wcześniej
    const b0 = best; scan(from(b0.a, 3, 0.5), grid(3, 1), b0);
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
      // Suport blisko tarczy: jej środek znajduję z dokładnością 1–2 px, a powiększenie pedał/osłona to na nagraniach 1,02–1,04.
      // Luźniej (do 22.12: 1,05 ± 0,03 i 4 px) złe położenie buta na jednym zdjęciu przesuwało suport o 3–7 cm.
      const Bp = add(c0, mul(sub(ring, c0), m)); out.push((bb.x - Bp.x) / 2.5, (bb.y - Bp.y) / 2.5, (m - 1.035) / 0.015);
      if (size.r > 0) out.push((r - size.r) / (0.06 * size.r)); // korba w skali nogi
      return out;
    };
    const withP = shots.filter(q => q.P.pedal), r0 = withP.length ? withP.reduce((s, q) => s + len(sub(q.P.pedal, ring)), 0) / withP.length : 100;
    const ang0 = nom.map((v, j) => v != null ? v : Math.atan2(facing * (shots[j].P.toe.x - ring.x), -(shots[j].P.toe.y - ring.y)) * DEG);
    const sol = lm(res, (axle ? [] : [a0.x, a0.y]).concat([ring.x, ring.y, r0], ang0, [1.035]));
    const x = sol.x;
    return { cost: sol.cost, axle: axle || { x: x[0], y: x[1] }, bb: { x: x[o], y: x[o + 1] }, r: x[o + 2], deg: x.slice(o + 3, o + 3 + n).map(v => ((v % 360) + 360) % 360), m: x[o + 3 + n] };
  }
  // punkty buta w układzie szablonu: ze zdjęć z punktem przesuniętym ręcznie (gdy są), inaczej średnia z modelu pozy ze wszystkich
  // (S: pięta i palce z modelu przeniesione na podeszwę — F.sole w geom.js)
  const ptOf = (s, key) => (s.S && s.S[key] && !(s.man && s.man[key]) ? s.S : s.P)[key];
  function inShoe(shots, back, key) {
    const man = shots.map((s, j) => [s, j]).filter(([s]) => s.man && s.man[key]), use = man.length ? man : shots.map((s, j) => [s, j]);
    const q = use.map(([s, j]) => back(ptOf(s, key), j));
    return { x: q.reduce((v, p) => v + p.x, 0) / q.length, y: q.reduce((v, p) => v + p.y, 0) / q.length };
  }
  function finish(shots, tf, cT, ring, size, facing, tpl, a0, shape) { // shape: kostka, pięta, palce z sylwetki buta (układ szablonu)
    const { map, back } = mapper(tf, cT);
    const fixed = shots.some(s => s.man && s.man.pedal) ? inShoe(shots, back, 'pedal') : null;
    const S = solve(shots, map, ring, size, facing, a0, fixed);
    if (!(S.r > 20) || S.r > 0.25 * Math.max(size.w, size.h)) return null;
    const manK = k => shots.some(s => s.man && s.man[k]), pick = k => shape && shape[k] && !manK(k) ? shape[k] : inShoe(shots, back, k);
    const ank = pick('ankle');
    let heel = pick('heel'), toe = pick('toe');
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
    const t2 = shape ? null : ends('toe', 1); // pięta z modelu zostaje — trafia lepiej niż koniec buta (cholewka zasłania tył podeszwy)
    const okLen = (a, b) => { const L = len(sub(a, b)); return L > 1.2 * S.r && L < 2.3 * S.r; }; // but ok. 1,5–1,9 długości korby
    if (t2 && okLen(t2, heel)) toe = t2;
    return {
      tpl, cost: S.cost, bb: S.bb, r: S.r, m: S.m, tf, cT, shape: shape || null,
      per: shots.map((s, j) => ({ ankle: map(ank, j), heel: map(heel, j), toe: map(toe, j), pedal: map(S.axle, j), deg: S.deg[j], match: tf[j].s, footRot: tf[j].th * DEG })),
      shoe: { axle: S.axle, ankle: ank, heel, toe }, // w układzie zdjęcia-szablonu — do animacji obrotu
    };
  }
  function mirrorE(E) { // siła krawędzi odbita w poziomie
    const e = new Float32Array(E.e.length);
    for (let y = 0; y < E.h; y++) for (let x = 0, o = y * E.w; x < E.w; x++) e[o + x] = E.e[o + E.w - 1 - x];
    return { w: E.w, h: E.h, k: E.k, e };
  }
  // Szukany obrót: ±30° od stopy z modelu MediaPipe, a z drugiego modelu (limbs.js, myli się o 2–3°, najwyżej 12°) tylko ±15°, z karą rosnącą
  // z kwadratem różnicy. Na 36 klatkach z trzech filmów, porównanych z butem śledzonym na całym filmie: przy ±30° szablon łapał czasem inną
  // krawędź (obrót do 14° obok, korba do 7° obok, czubek buta 5 cm nad butem), przy ±15° but stoi do 3°, korba do 2°, a liczy się dwa razy szybciej.
  function fit(shots, ring, size, facing) { // fit.lam — siła kary za odejście od stopy z modelu pozy (zob. find)
    const sure = shots.every(s => s.sure), span = sure ? fit.span : 30, lamA = sure ? fit.lamA : 0;
    if (shots.length < 3 || !ring) return null;
    // Szukam zawsze w układzie „jedzie w prawo” (jak sylwetka w silFit): szablon i położenia są liczone na całych pikselach, a remisy
    // rozstrzyga kolejność, więc to samo zdjęcie odbite w lustrze dawało inne dopasowanie (kolano o 2–8° inne, 22.12.2026).
    const fl = facing < 0, mir = p => fl ? { x: size.w - p.x, y: p.y } : p;
    const E = shots.map(s => fl ? mirrorE(s.E) : s.E), F = shots.map(s => ({ heel: mir(s.P.heel), toe: mir(s.P.toe), ankle: mir(s.P.ankle) }));
    let best = null; const all = [];
    for (let ti = 0; ti < shots.length; ti++) {
      const S0 = shots[ti], E0 = E[ti], k = E0.k, T = template(E0, shoeBox(F[ti]));
      if (T.pts.length < 60) continue;
      const cM = mul(T.c, 1 / k), cT = mir(cM); // środek szablonu w pełnych pikselach
      const tf = [];
      let bad = false;
      for (let j = 0; j < shots.length; j++) {
        if (j === ti) { tf.push({ th: 0, c: cT, s: 1 }); continue; }
        const Pj = F[j], P0 = F[ti], dA = Math.atan2(Pj.toe.y - Pj.heel.y, Pj.toe.x - Pj.heel.x) - Math.atan2(P0.toe.y - P0.heel.y, P0.toe.x - P0.heel.x);
        const guess = mul(add(cM, mul(sub(add(Pj.heel, Pj.toe), add(P0.heel, P0.toe)), 0.5)), k);
        const Lj = len(sub(Pj.toe, Pj.heel)) * k;
        const b = find(T, E[j], guess, Math.round(((dA * DEG + 540) % 360) - 180), span, Math.round(90 * k / 0.5 / 2) * 2, Lj, fit.lam, lamA);
        if (b.s < 0.45) { bad = true; break; }
        tf.push({ th: (fl ? -b.a : b.a) / DEG, c: mir({ x: b.x / k, y: b.y / k }), s: b.s });
      }
      if (bad) continue;
      const R0 = finish(shots, tf, cT, ring, size, facing, ti, S0.P.pedal || mul(add(S0.P.heel, S0.P.toe), 0.5)), why = R0 ? implausible(R0, shots) : 'solve';
      const R = why ? null : R0;
      if (fit.debug) fit.debug.push({ ti, why, tf: tf.map(t => ({ s: +t.s.toFixed(3), th: +(t.th * DEG).toFixed(1), c: [Math.round(t.c.x), Math.round(t.c.y)] })), R: R0 && { cost: +R0.cost.toFixed(2), r: +R0.r.toFixed(1), bb: [Math.round(R0.bb.x), Math.round(R0.bb.y)], deg: R0.per.map(q => Math.round(q.deg)), map: R0.per.map(q => ({ a: [Math.round(q.ankle.x), Math.round(q.ankle.y)], h: [Math.round(q.heel.x), Math.round(q.heel.y)], t: [Math.round(q.toe.x), Math.round(q.toe.y)] })) } });
      if (R) all.push(R); if (R && (!best || R.cost < best.cost)) best = R;
    }
    return best && blend(all, best, shots, ring, size, facing) || best;
  }
  // Każde zdjęcie jako szablon daje trochę inne położenie buta (kąt korby ±3–4°), a koszty bywają prawie równe — wygrywał raz jeden, raz
  // drugi szablon, więc te same zdjęcia i ich odbicia dawały kolano na dole albo biodro o 4° inne (podwójne sprawdzenie, 22.12.2026).
  // Biorę średnią ze wszystkich sensownych dopasowań (waga: odwrotność kosztu): położenie osi pedału i obrót buta na każdym zdjęciu,
  // i z nich jeszcze raz suport i okrąg korby.
  function blend(all, best, shots, ring, size, facing) {
    const L = all.filter(R => R.cost <= 3 * best.cost + 2); if (L.length < 2) return null;
    const w = L.map(R => 1 / (R.cost + 0.5)), sw = w.reduce((a, b) => a + b, 0), b = best.tpl, cT = best.cT;
    const P = shots.map((s, j) => L.reduce((a, R, k) => add(a, mul(R.per[j].pedal, w[k] / sw)), { x: 0, y: 0 }));
    const T = shots.map((s, j) => { let c = 0, z = 0; L.forEach((R, k) => { const t = (R.per[j].footRot - R.per[b].footRot) / DEG; c += w[k] * Math.cos(t); z += w[k] * Math.sin(t); }); return Math.atan2(z, c); });
    const tf = shots.map((s, j) => j === b ? { th: 0, c: cT, s: 1 } : { th: T[j], c: sub(P[j], rot(sub(P[b], cT), T[j])), s: best.tf[j].s });
    const R = finish(shots, tf, cT, ring, size, facing, b, P[b]); if (!R || implausible(R, shots)) return null;
    R.of = L.length; return R;
  }
  // Wynik niewiarygodny, gdy na którymś zdjęciu dopasowany but odchodzi od stopy z modelu pozy (pięta albo kostka dalej niż
  // 0,3 długości buta; dobre dopasowania: do 0,16) albo korba stoi ponad 45° od położenia wynikającego ze środka buta wokół
  // osłony tarczy (dobre: do 26°). Złe dopasowania na zdjęciach z 22.12 odchodziły o 0,4–1,4 długości buta i o 40–115°.
  // tolDeg — jak daleko kąt korby może odejść od położenia zgadniętego ze stopy z modelu pozy. Dla szablonu z krawędzi 45°: tam
  // pomyłki to but położony na kole zamachowym albo korbie (zdjęcie „na dole” przy 68°). Dla sylwetki 70°: but leży na stopie
  // (sprawdza to pierwszy warunek), a środek pięta–palce z modelu pozy myli się przy ciemnym bucie obok ciemnej osłony tarczy —
  // na klatce z jazdy palce wyszły 2 cm za wysoko, z tego „9:00” zamiast prawdziwych ok. 7:00 (214°), i dobre dopasowanie odpadało.
  function implausible(R, shots, tolDeg) {
    for (let j = 0; j < shots.length; j++) {
      const P = { heel: ptOf(shots[j], 'heel'), toe: ptOf(shots[j], 'toe'), ankle: shots[j].P.ankle }, q = R.per[j], L = Math.max(len(sub(P.toe, P.heel)), 0.8 * R.r);
      if (len(sub(q.heel, P.heel)) > 0.3 * L || len(sub(q.ankle, P.ankle)) > 0.3 * L) return 'stopa ' + j;
      if (shots[j].nom != null && Math.abs(((q.deg - shots[j].nom + 540) % 360) - 180) > (tolDeg || 45)) return 'korba ' + j;
    }
    return null;
  }
  // ── but jak w analizie filmu (shoe.py w skillu bikefit-film): sylwetka buta na tle z mediany zdjęć ──
  // Zdjęcia z jednego statywu: tło to mediana zdjęć (noga na każdym jest gdzie indziej), but to piksele ciemne teraz, a jasne
  // w tle. Szablon — sylwetka buta ze zdjęcia, na którym stoi cały na jasnym tle; palce, pięta i kostka z kształtu (kostka 28 %
  // długości buta od pięty i 34 % nad linią pięta–palce — z drugiego modelu na trzech filmach i od oceniających; do 22.12 było 23 i 29 %, 2 cm za bardzo z tyłu; palce — skrajny punkt z przodu, pięta — dół zapiętka; miary z filmu).
  // Na każdym zdjęciu szablon obrócony i przesunięty tak, żeby przykrył jak najwięcej „ciemne, nie tło” i nic jasnego, z karą za
  // ciemne tuż obok (żeby nie wsunął się w większą ciemną plamę); tam, gdzie tło samo jest ciemne, bez nagrody i kary.
  // Wszystko w „układzie śledzenia”: wycinek wokół stopy w skali, w której podudzie ma 125 px, odbity, gdy rower jedzie w lewo.
  const TIP = 1.055; // sylwetka buta kończy się ok. 15 mm przed czubkiem podeszwy (jak shoe.py)
  const SIL = { SHANK: 125, MIN: 0.45, A0: -35, A1: 61, LAM: 1.5, MU: 0.6, ISO: 0.45, MEAN: 0.77 }; // ISO: na filmie 0,6 (setki klatek do wyboru), przy 3–4 zdjęciach łagodniej
  const pct = (arr, p) => { const a = Float64Array.from(arr).sort(); if (!a.length) return NaN; const i = (a.length - 1) * p / 100, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
  function grayCrop(id, s, flip) { // ImageData → szarość w skali s (uśrednianie), odbita w poziomie, gdy flip
    const W = Math.max(8, Math.round(id.width * s)), H = Math.max(8, Math.round(id.height * s)), g = new Float32Array(W * H), d = id.data, iw = id.width, ih = id.height;
    const col = new Int32Array(iw), nx = new Int32Array(W), ny = new Int32Array(H);
    for (let x = 0; x < iw; x++) { const X = Math.min(W - 1, Math.floor(x * s)); nx[col[x] = flip ? W - 1 - X : X]++; }
    for (let y = 0, i = 0; y < ih; y++) { const Y = Math.min(H - 1, Math.floor(y * s)), o = Y * W; ny[Y]++; for (let x = 0; x < iw; x++, i += 4) g[o + col[x]] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) g[i] /= nx[x] * ny[y] || 1;
    return g;
  }
  function morph(m, W, H, k, dil) { // kwadrat k×k; poza obrazem: przy erozji 1, przy dylatacji 0 (jak cv2)
    const r = k >> 1, ob = dil ? 0 : 1, need = dil ? 1 : k, tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    // suma krocząca po wierszach, potem po kolumnach (koszt nie zależy od k)
    for (let y = 0; y < H; y++) { const o = y * W; let c = ob * r; for (let d = 0; d <= r; d++) c += d < W ? m[o + d] : ob; for (let x = 0; x < W; x++) { tmp[o + x] = c >= need ? 1 : 0; c += (x + r + 1 < W ? m[o + x + r + 1] : ob) - (x - r >= 0 ? m[o + x - r] : ob); } }
    const cs = new Int32Array(W).fill(ob * r);
    for (let d = 0; d <= r; d++) for (let x = 0; x < W; x++) cs[x] += d < H ? tmp[d * W + x] : ob;
    for (let y = 0; y < H; y++) { const o = y * W, a = (y + r + 1) * W, b = (y - r) * W, inA = y + r + 1 < H, inB = y - r >= 0; for (let x = 0; x < W; x++) { out[o + x] = cs[x] >= need ? 1 : 0; cs[x] += (inA ? tmp[a + x] : ob) - (inB ? tmp[b + x] : ob); } }
    return out;
  }
  function blobNear(mask, W, H, hint, reach, minArea) { // jak _blob: otwarcie 3×3, składowe 8-spójne, wygrywa duża i blisko podpowiedzi
    const m = morph(morph(mask, W, H, 3, false), W, H, 3, true), lab = new Int32Array(W * H), st = new Int32Array(W * H), comps = []; let n = 0;
    for (let i = 0; i < W * H; i++) if (m[i] && !lab[i]) {
      n++; let top = 0, a = 0, sx = 0, sy = 0; st[top++] = i; lab[i] = n;
      while (top) { const p = st[--top], x = p % W, y = (p / W) | 0; a++; sx += x; sy += y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const q = yy * W + xx; if (m[q] && !lab[q]) { lab[q] = n; st[top++] = q; } } }
      comps.push({ id: n, a, cx: sx / a, cy: sy / a });
    }
    let best = null;
    for (const c of comps) { const d = Math.hypot(c.cx - hint.x, c.cy - hint.y); if (c.a >= minArea && d <= reach && (!best || c.a - 25 * d > best.v)) best = { v: c.a - 25 * d, id: c.id }; }
    if (!best) return null;
    const out = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) out[i] = lab[i] === best.id ? 1 : 0;
    return out;
  }
  function silShape(mask, W, H) { // jak _shape: oś podeszwy i punkty buta z sylwetki (czubek w prawo)
    const X = [], Y = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { X.push(x); Y.push(y); }
    const n = X.length; if (n < 10) return null;
    let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += X[i]; cy += Y[i]; } cx /= n; cy /= n;
    let sxx = 0, syy = 0, sxy = 0; for (let i = 0; i < n; i++) { const dx = X[i] - cx, dy = Y[i] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det));
    let u = Math.abs(sxy) > 1e-9 ? { x: l1 - syy, y: sxy } : (sxx >= syy ? { x: 1, y: 0 } : { x: 0, y: 1 }); u = mul(u, 1 / (len(u) || 1)); if (u.x < 0) u = mul(u, -1);
    const nrm = v => { let q = { x: -v.y, y: v.x }; if (q.y < 0) q = mul(q, -1); return q; }; // w dół, w stronę podeszwy
    const proj = (v, nn) => { const t = new Float64Array(n), q = new Float64Array(n); for (let i = 0; i < n; i++) { const dx = X[i] - cx, dy = Y[i] - cy; t[i] = dx * v.x + dy * v.y; q[i] = dx * nn.x + dy * nn.y; } return [t, q]; };
    let toe = null, heel = null;
    for (let it = 0; it < 4; it++) {
      const nn = nrm(u), [t, q] = proj(u, nn), hi = pct(t, 98), qs = []; for (let i = 0; i < n; i++) if (t[i] > hi - 4) qs.push(q[i]);
      const qm = pct(qs, 50); toe = { x: cx + u.x * hi + nn.x * qm, y: cy + u.y * hi + nn.y * qm };
      let b1 = -Infinity, b2 = -Infinity, i1 = 0, i2 = 0;
      for (let i = 0; i < n; i++) { const v1 = -t[i] + 0.6 * q[i], v2 = -t[i] + q[i]; if (v1 > b1) { b1 = v1; i1 = i; } if (v2 > b2) { b2 = v2; i2 = i; } }
      heel = { x: (X[i1] + X[i2]) / 2, y: (Y[i1] + Y[i2]) / 2 }; // w połowie między tyłem zapiętka a tylnym narożnikiem podeszwy
      const d = sub(toe, heel), dl = len(d); if (dl < 4) return null; u = mul(d, 1 / dl);
    }
    const nn = nrm(u), [t, q] = proj(u, nn), Ls = len(sub(toe, heel));
    return { c: { x: cx, y: cy }, u, n: nn, toe, heel, ankle: add(heel, add(mul(u, 0.27 * Ls), mul(nn, -0.34 * Ls))), len: Ls, length: pct(t, 99) - pct(t, 1), width: pct(q, 97) - pct(q, 3), area: n };
  }
  // szablon: zdjęcie, na którym but stoi cały na jasnym tle (jak build_template; przy zdjęciach wystarczy jedno takie)
  function silTemplate(G, bg, W, H, hints, sh) {
    let why = 'buta nie widać na jasnym tle'; const ok = [];
    for (let j = 0; j < G.length; j++) {
      const g = G[j], hint = hints[j], m1 = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) m1[i] = bg[i] - g[i] > 30 ? 1 : 0;
      let blob = blobNear(m1, W, H, hint, 0.5 * sh, 0.03 * sh * sh); if (!blob) continue;
      const gv = [], bv = []; for (let i = 0; i < W * H; i++) if (blob[i]) { gv.push(g[i]); bv.push(bg[i]); }
      const lo = pct(gv, 50), hi = pct(bv, 50), C = hi - lo;
      if (silFit.debug) silFit.debug.push({ j, step: 'kontrast', C: Math.round(C), lo: Math.round(lo), hi: Math.round(hi) });
      if (C < 50) { why = 'za mały kontrast buta z tłem'; continue; }
      const thr = { lo, dark: lo + 0.4 * C, diff: 0.5 * C, bright: lo + 0.75 * C }, m2 = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) m2[i] = g[i] < thr.dark && bg[i] - g[i] > thr.diff ? 1 : 0;
      blob = blobNear(m2, W, H, hint, 0.5 * sh, 0.03 * sh * sh); if (!blob) continue;
      blob = morph(morph(blob, W, H, 5, true), W, H, 5, false); // domknięcie 5×5
      let x0 = W, y0 = H, x1 = 0, y1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blob[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x0 < 2 || y0 < 2 || x1 > W - 3 || y1 > H - 3) continue;
      const S = silShape(blob, W, H), asp = S ? S.length / Math.max(1, S.width) : 0;
      if (silFit.debug) silFit.debug.push({ j, step: 'kształt', len: S && +(S.len / sh).toFixed(2), asp: +asp.toFixed(2), area: S && +(S.area / sh / sh).toFixed(3) });
      if (!S || !(S.len >= 0.45 * sh && S.len <= 0.9 * sh) || !(asp >= 1.5 && asp <= 4.5) || !(S.area >= 0.05 * sh * sh && S.area <= 0.25 * sh * sh)) { why = 'kształt przy stopie nie przypomina buta'; continue; }
      const ring = morph(blob, W, H, 9, true); let nr = 0, nb = 0; for (let i = 0; i < W * H; i++) if (ring[i] && !blob[i]) { nr++; if (g[i] > thr.bright) nb++; }
      const iso = nr ? nb / nr : 0;
      if (silFit.debug) silFit.debug.push({ j, step: 'iso', iso: +iso.toFixed(2) });
      if (iso < SIL.ISO) { why = 'but zlewa się z ciemnym tłem'; continue; }
      ok.push({ j, blob, S, thr, C, iso, box: { x0, y0, x1, y1 } });
    }
    if (!ok.length) return { why };
    ok.sort((a, b) => b.iso - a.iso);
    const Lm = pct(ok.slice(0, Math.max(Math.min(3, ok.length), ok.length >> 1)).map(o => o.S.len), 50), sc = o => o.iso - 2 * Math.abs(o.S.len / Lm - 1);
    const o = ok.reduce((a, b) => (sc(b) > sc(a) ? b : a));
    if (Math.abs(o.S.len / Lm - 1) > 0.08) return { why: 'kształt przy stopie nie przypomina buta' };
    const cc = { x: Math.round(o.S.c.x), y: Math.round(o.S.c.y) }, pts = []; // środek szablonu w całych pikselach — względem niego punkty i położenie
    for (let y = o.box.y0; y <= o.box.y1; y++) for (let x = o.box.x0; x <= o.box.x1; x++) if (o.blob[y * W + x]) pts.push([x - cc.x, y - cc.y]);
    return Object.assign(o, { pts, cc, area: pts.length });
  }
  // jądro dla kąta: but (+1 na „ciemne, nie tło”, −LAM na „jasne”) i pierścień wokół (−MU na „ciemne, nie tło”) jako odcinki wierszy
  function silKernel(T, deg) {
    const R = Math.ceil(Math.max(...T.pts.map(p => Math.hypot(p[0], p[1])))) + 6, N = 2 * R + 1, th = deg / DEG, c = Math.cos(th), s = Math.sin(th);
    const has = new Set(T.pts.map(p => (p[1] + 1000) * 4096 + p[0] + 1000)), t = new Uint8Array(N * N);
    for (let ky = 0; ky < N; ky++) for (let kx = 0; kx < N; kx++) { // obrót o +deg (zgodnie z zegarem na ekranie): próbka szablonu przez obrót wstecz
      const x = kx - R, y = ky - R, sx = Math.round(c * x + s * y), sy = Math.round(-s * x + c * y);
      if (has.has((sy + 1000) * 4096 + sx + 1000)) t[ky * N + kx] = 1;
    }
    const ring = morph(t, N, N, 9, true), runs = [];
    for (let ky = 0; ky < N; ky++) {
      let a = -1, kind = 0;
      for (let kx = 0; kx <= N; kx++) {
        const v = kx < N ? (t[ky * N + kx] ? 1 : ring[ky * N + kx] ? 2 : 0) : 0;
        if (v !== kind) { if (kind) runs.push(ky - R, a - R, kx - 1 - R, kind); a = kx; kind = v; }
      }
    }
    let area = 0; for (let i = 0; i < N * N; i++) area += t[i];
    // osobno but i pierścień, po trzy liczby: wiersz, od, do; left — ile pikseli buta zostało od danego odcinka (najwięcej, co można jeszcze zyskać)
    const pick = kind => { const q = []; for (let i = 0; i < runs.length; i += 4) if (runs[i + 3] === kind) q.push(runs[i], runs[i + 1], runs[i + 2]); return Int32Array.from(q); };
    const shoe = pick(1), rim = pick(2), left = new Int32Array(shoe.length / 3 + 1);
    for (let i = left.length - 2; i >= 0; i--) left[i] = left[i + 1] + shoe[3 * i + 2] - shoe[3 * i + 1] + 1;
    return { shoe, rim, left, area };
  }
  function silLocate(T, bg, g, W, H, hint, win, cache) {
    // sumy w wierszach: „ciemne, nie tło”, „jasne” i „tło jasne” (tam but w ogóle może być widoczny jako ciemny na jasnym)
    const W1 = W + 1, I1 = new Int32Array(W1 * H), I2 = new Int32Array(W1 * H), I3 = new Int32Array(W1 * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, a = g[i] < T.thr.dark && bg[i] - g[i] > T.thr.diff ? 1 : 0, b = g[i] > T.thr.bright ? 1 : 0, e = bg[i] > T.thr.lo + T.thr.diff ? 1 : 0, o = y * (W + 1) + x; I1[o + 1] = I1[o] + a; I2[o + 1] = I2[o] + b; I3[o + 1] = I3[o] + e; }
    const rs = (P, y, a, b) => { if (y < 0 || y >= H) return 0; a = Math.max(0, a); b = Math.min(W - 1, b); return b < a ? 0 : P[y * (W + 1) + b + 1] - P[y * (W + 1) + a]; };
    const K = d => cache[d] || (cache[d] = silKernel(T, d));
    // Ocena miejsca: ciemne pod butem − LAM·jasne pod butem − MU·ciemne w pierścieniu. min — wynik do pobicia: pierścień tylko odejmuje,
    // a reszta buta może dodać najwyżej tyle pikseli, ile jej zostało, więc miejsce bez szans odpada przed końcem liczenia.
    const LAM = SIL.LAM, MU = SIL.MU;
    const val = (k, X, Y, min) => {
      const q = k.shoe, r = k.rim, left = k.left; let s1 = 0, s2 = 0, s3 = 0;
      for (let i = 0, n = 0; i < q.length; i += 3, n++) {
        if ((n & 7) === 0 && s1 - LAM * s2 + left[n] <= min) return -Infinity;
        const y = Y + q[i]; if (y < 0 || y >= H) continue;
        let a = X + q[i + 1], b = X + q[i + 2]; if (a < 0) a = 0; if (b > W - 1) b = W - 1; if (b < a) continue;
        a += y * W1; b += y * W1 + 1; s1 += I1[b] - I1[a]; s2 += I2[b] - I2[a];
      }
      const v = s1 - LAM * s2; if (v <= min) return -Infinity;
      for (let i = 0; i < r.length; i += 3) {
        const y = Y + r[i]; if (y < 0 || y >= H) continue;
        let a = X + r[i + 1], b = X + r[i + 2]; if (a < 0) a = 0; if (b > W - 1) b = W - 1; if (b < a) continue;
        s3 += I1[y * W1 + b + 1] - I1[y * W1 + a];
      }
      return v - MU * s3;
    };
    const hx = Math.round(hint.x), hy = Math.round(hint.y); let best = null;
    const scan = (degs, cx, cy, r, step) => { for (const d of degs) { const k = K(d); for (let y = cy - r; y <= cy + r; y += step) for (let x = cx - r; x <= cx + r; x += step) { if (Math.abs(x - hx) > win || Math.abs(y - hy) > win) continue; const v = val(k, x, y, best ? best.v : -Infinity); if (!best || v > best.v) best = { v, x, y, d, area: k.area }; } } };
    const rng = (a, b, st) => { const o = []; for (let d = a; d <= b; d += st) o.push(d); return o; };
    scan(rng(SIL.A0, SIL.A1 - 1, 5), hx, hy, win, 2);
    if (!best) return null;
    scan(rng(best.d - 4, best.d + 4, 2), best.x, best.y, 3, 1);
    scan(rng(best.d - 1, best.d + 1, 1), best.x, best.y, 2, 1);
    const edge = Math.abs(best.x - hx) >= win || Math.abs(best.y - hy) >= win;
    // Ocena względem tej części buta, która leży na jasnym tle: na zdjęciu przy 9:00 but zasłania czarne koło zamachowe i tam nie ma
    // ani nagrody, ani kary — na filmie takie klatki po prostu odpadają, a zdjęć jest tylko 3–4 (podłoga: 40 % buta).
    let el = 0; const k = K(best.d); for (let i = 0; i < k.shoe.length; i += 3) el += rs(I3, best.y + k.shoe[i], best.x + k.shoe[i + 1], best.x + k.shoe[i + 2]);
    return { x: best.x, y: best.y, deg: best.d, score: best.v / Math.max(1, 0.4 * T.area, el), raw: best.v / Math.max(1, T.area), seen: el / Math.max(1, T.area), edge };
  }
  // inp: { crops: [ImageData wycinka box z każdego zdjęcia], box: {x, y, w, h}, hints: [środek stopy z modelu pozy], shank (px),
  //        facing, ring (środek osłony tarczy), size, shots (jak do fit: P, man, nom, G) }
  function silFit(inp) {
    const { crops, box, hints, shank, facing, ring, size, shots } = inp;
    if (crops.length < 3 || !(shank > 12) || !ring) return { why: 'za mało danych' };
    let s = SIL.SHANK / shank; s = s >= 0.8 && s <= 1.25 ? 1 : Math.min(2, s);
    const flip = facing < 0, G = crops.map(c => grayCrop(c, s, flip)), W = Math.max(8, Math.round(box.w * s)), H = Math.max(8, Math.round(box.h * s));
    const toTs = p => ({ x: flip ? W - 1 - (p.x - box.x) * s : (p.x - box.x) * s, y: (p.y - box.y) * s });
    const fromTs = q => ({ x: (flip ? W - 1 - q.x : q.x) / s + box.x, y: q.y / s + box.y });
    const bg = new Float32Array(W * H), col = new Float32Array(G.length);
    for (let i = 0; i < W * H; i++) { for (let j = 0; j < G.length; j++) col[j] = G[j][i]; col.sort(); const m = col.length >> 1; bg[i] = col.length % 2 ? col[m] : (col[m - 1] + col[m]) / 2; }
    const sh = shank * s, H2 = hints.map(toTs), T = silTemplate(G, bg, W, H, H2, sh);
    if (!T.pts) return { why: T.why };
    const win = Math.round(0.33 * sh), cache = {}, poses = G.map((g, j) => silLocate(T, bg, g, W, H, H2[j], win, cache));
    if (silFit.debug) silFit.debug.push({ step: 'poses', tpl: T.j, poses: poses.map(p => p && { x: Math.round(p.x), y: Math.round(p.y), deg: p.deg, score: +p.score.toFixed(2), raw: +p.raw.toFixed(2), seen: +p.seen.toFixed(2), edge: p.edge }), hints: H2.map(h => [Math.round(h.x), Math.round(h.y)]), W, H, s: +s.toFixed(3) });
    const bad = poses.findIndex(p => !p || p.score < SIL.MIN || p.edge);
    if (bad >= 0) return { why: 'na jednym ze zdjęć buta nie widać na tle', poses };
    // średnia zgodność na pozostałych zdjęciach: na zdjęciach ze statywu 0,81–0,84 (oś pedału i kostka dobre), na klatkach z jazdy, gdzie
    // druga stopa stoi w tym samym miejscu, 0,73 — tam korba wychodziła o 6% za długa, a położenie o 10–20° obok
    const rest = poses.filter((p, j) => j !== T.j), mean = rest.reduce((a, p) => a + p.score, 0) / rest.length;
    if (mean < SIL.MEAN) return { why: 'but słabo odcina się od tła', poses };
    // do układu dopasowania (pełne piksele): środek szablonu na jego zdjęciu i obrót każdego zdjęcia względem szablonu
    const p0 = poses[T.j], cT = fromTs(p0), un = q => ({ x: (flip ? -q.x : q.x) / s, y: q.y / s });
    const rotT = (q, d) => { const a = d / DEG, c = Math.cos(a), si = Math.sin(a); return { x: c * q.x - si * q.y, y: si * q.x + c * q.y }; };
    const tf = poses.map(p => ({ th: (flip ? -1 : 1) * (p.deg - p0.deg) / DEG, c: fromTs(p), s: p.score }));
    const q = k => sub(T.S[k], T.cc), at0 = k => add(cT, un(rotT(q(k), p0.deg))); // punkt sylwetki w układzie zdjęcia-szablonu
    const shape = { ankle: at0('ankle'), heel: at0('heel'), toe: at0('toe') }; shape.toe = add(shape.heel, mul(sub(shape.toe, shape.heel), TIP));
    const qa = add(add(q('heel'), mul(sub(q('toe'), q('heel')), 0.7)), mul(T.S.n, 0.1 * T.S.len)), a0 = add(cT, un(rotT(qa, p0.deg))); // typowe miejsce osi pedału
    const R = finish(shots, tf, cT, ring, size, facing, T.j, a0, shape);
    if (!R) return { why: 'oś pedału nie układa się w okrąg' };
    if (silFit.debug) silFit.debug.push({ step: 'R', r: +R.r.toFixed(1), shank: +shank.toFixed(1), bb: [Math.round(R.bb.x), Math.round(R.bb.y)], deg: R.per.map(q => Math.round(q.deg)), nom: shots.map(q => q.nom == null ? null : Math.round(q.nom)), ped: R.per.map(q => [Math.round(q.pedal.x), Math.round(q.pedal.y)]), ank: R.per.map(q => [Math.round(q.ankle.x), Math.round(q.ankle.y)]), poseAnk: shots.map(q => [Math.round(q.P.ankle.x), Math.round(q.P.ankle.y)]), poseHT: shots.map(q => [Math.round(q.P.heel.x), Math.round(q.P.heel.y), Math.round(q.P.toe.x), Math.round(q.P.toe.y)]), silHT: R.per.map(q => [Math.round(q.heel.x), Math.round(q.heel.y), Math.round(q.toe.x), Math.round(q.toe.y)]) });
    if (!(R.r >= 0.25 * shank && R.r <= 0.6 * shank)) return { why: 'promień toru buta nie pasuje do długości nogi' };
    const why = implausible(R, shots, 70); if (why) return { why: 'but z sylwetki odchodzi od stopy (' + why + ')' };
    R.sil = { score: poses.map(p => +p.score.toFixed(2)), tpl: T.j, iso: +T.iso.toFixed(2), contrast: Math.round(T.C) };
    return R;
  }
  // po ręcznej poprawce: te same dopasowania buta (bez ponownego szukania), nowe punkty buta, oś pedału i suport
  function refit(R, shots, ring, size, facing) {
    const R2 = finish(shots, R.tf, R.cT, ring, size, facing, R.tpl, R.shoe.axle, R.shape);
    if (R2 && R.sil) R2.sil = R.sil;
    return R2 || R;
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

  // Odcisk tła zdjęcia: jasność w kratce 96×72 bez średniej, w jednostkach odchylenia (zob. camMatch w app.js)
  function camSig(img) {
    const W = 96, H = 72, bw = Math.floor(img.width / W), bh = Math.floor(img.height / H), rw = W * bw, iw = img.width, d = img.data, v = new Float32Array(W * H), col = new Int32Array(rw);
    for (let x = 0; x < rw; x++) col[x] = (x / bw) | 0;
    for (let y = 0; y < H * bh; y++) { const row = ((y / bh) | 0) * W; for (let x = 0, i = y * iw * 4; x < rw; x++, i += 4) v[row + col[x]] += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
    let m = 0; for (let i = 0; i < v.length; i++) m += v[i]; m /= v.length;
    let q = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; q += v[i] * v[i]; } q = Math.sqrt(q / v.length) || 1;
    for (let i = 0; i < v.length; i++) v[i] /= q;
    return { v, W, H };
  }

  fit.lam = 0.25; fit.span = 15; fit.lamA = 0.02;
  return { camSig, edges, gray, shoeEnd, shoeBox, template, find, fit, refit, legAt, periodic, lm, implausible, silFit };
});
