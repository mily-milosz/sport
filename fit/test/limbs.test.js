// node fit/test/limbs.test.js — ręka i noga z drugiego modelu pozy: wycinek, wejście, odczyt, wstawienie do punktów i biodro z toru kolana
'use strict';
const assert = require('assert'), L = require('../js/limbs.js'), D = require('../js/detect.js'), F = require('../js/geom.js'); let n = 0; const t = (name, f) => { f(); n++; };
const w = 2000, h = 1500, lm = over => Array.from({ length: 33 }, (_, i) => Object.assign({ x: 0.5, y: 0.5, v: 0.5 }, over[i]));
const pair = (i, x, y) => ({ [i]: { x, y }, [i + 1]: { x, y } }); // lewy i prawy punkt w tym samym miejscu
const rider = lm(Object.assign({ 0: { x: 0.70, y: 0.15 } }, pair(11, 0.60, 0.25), pair(13, 0.66, 0.35), pair(15, 0.72, 0.45), pair(19, 0.74, 0.47), pair(23, 0.40, 0.45), pair(25, 0.52, 0.60), pair(27, 0.47, 0.80), pair(29, 0.44, 0.84), pair(31, 0.52, 0.85)));
t('strona: jadący w prawo pokazuje prawy bok, w lewo — lewy (tak samo jak geom.js)', () => { assert.strictEqual(L.side(rider), 1); assert.strictEqual(L.side(rider.map(p => ({ x: 1 - p.x, y: p.y }))), 0); });
t('wycinek obejmuje całą sylwetkę i ma proporcje wejścia modelu', () => {
  const b = L.box(rider, w, h); for (const p of rider) { const x = (p.x * w - b.ox) * b.k, y = (p.y * h - b.oy) * b.k; assert(x > 5 && x < L.W - 5 && y > 5 && y < L.H - 5, `${x} ${y}`); }
  assert.strictEqual(L.box(lm({}), w, h), null); // wszystkie punkty w jednym miejscu
});
t('wejście: kolory znormalizowane, drugi obraz to odbicie pierwszego', () => {
  const N = L.W * L.H, px = new Uint8ClampedArray(N * 4); for (let i = 0; i < N; i++) { px[i * 4] = i % L.W % 256; px[i * 4 + 1] = 10; px[i * 4 + 2] = 200; }
  const f = L.input(px); assert.strictEqual(f.length, 6 * N); assert(Math.abs(f[5] - (5 - 123.675) / 58.395) < 1e-5 && Math.abs(f[N] - (10 - 116.28) / 57.12) < 1e-5);
  for (const x of [0, 7, 100, L.W - 1]) assert.strictEqual(f[3 * N + L.W + x], f[L.W + L.W - 1 - x]);
});
// udawany wynik modelu: szczyt w zadanym miejscu wycinka, w odbiciu — w miejscu odbitym, na punkcie przeciwnej strony
const P = { shoulder: { x: 0.605, y: 0.255 }, elbow: { x: 0.655, y: 0.36 }, wrist: { x: 0.705, y: 0.44 }, hip: { x: 0.41, y: 0.46 }, knee: { x: 0.515, y: 0.61 }, ankle: { x: 0.475, y: 0.79 }, heel: { x: 0.45, y: 0.83 }, toe: { x: 0.515, y: 0.84 } };
// po odczycie: kostka przesunięta na kostkę boczną (L.ANKLE, wzdłuż i w poprzek linii pięta–palce), nadgarstek — wzdłuż przedramienia do dłoni (L.WRIST)
const E = (() => { const ux = (P.toe.x - P.heel.x) * w, uy = (P.toe.y - P.heel.y) * h; return Object.assign({}, P, { wrist: { x: P.wrist.x + L.WRIST * (P.wrist.x - P.elbow.x), y: P.wrist.y + L.WRIST * (P.wrist.y - P.elbow.y) }, ankle: { x: P.ankle.x + (L.ANKLE[0] * ux + L.ANKLE[1] * uy) / w, y: P.ankle.y + (L.ANKLE[0] * uy - L.ANKLE[1] * ux) / h } }); })();
function fake(b, near, dx = {}) {
  const K = 26, nx = L.W * 2, ny = L.H * 2, X = new Float32Array(2 * K * nx), Y = new Float32Array(2 * K * ny);
  for (const k in L.JOINT) { const u = (P[k].x * w - b.ox) * b.k - 0.5, v = (P[k].y * h - b.oy) * b.k - 0.5, i = L.JOINT[k][near], j = K + L.JOINT[k][1 - near]; X[i * nx + Math.round(u * 2)] = 1; Y[i * ny + Math.round(v * 2)] = 1; X[j * nx + Math.round((L.W - 1 - u - (dx[k] || 0) * b.k) * 2)] = 1; Y[j * ny + Math.round(v * 2)] = 1; }
  return L.read(X, Y, K, nx, ny, b, near, w, h);
}
t('odczyt: obie wersje trafiają w to samo miejsce zdjęcia, dla obu stron', () => {
  for (const near of [0, 1]) { const b = L.box(rider, w, h), r = fake(b, near); for (const k in P) for (const q of [0, 1]) assert(Math.hypot((r[k][q].x - E[k].x) * w, (r[k][q].y - E[k].y) * h) < 1.2, JSON.stringify(r[k])); assert(r.elbow[2] < 0.002); }
});
const copy = a => a.map(p => Object.assign({}, p)), flip = a => a.map(p => Object.assign({}, p, { x: 1 - p.x }));
t('wstawienie: bliższa strona w obu spojrzeniach, biodro średnie z obu modeli, reszta bez zmian', () => {
  const near = 1, r = fake(L.box(rider, w, h), near), a = copy(rider), m = flip(rider), d = L.put(a, m, r, near), eq = (p, x, y) => Math.abs(p.x - x) < 1.5e-3 && Math.abs(p.y - y) < 1.5e-3;
  assert.deepStrictEqual(d, { arm: true, leg: true }); assert(eq(a[14], P.elbow.x, P.elbow.y) && eq(a[26], P.knee.x, P.knee.y) && eq(a[28], E.ankle.x, E.ankle.y) && a[26].rt && a[26].v >= 0.9);
  assert(eq(m[13], 1 - P.elbow.x, P.elbow.y) && eq(m[25], 1 - P.knee.x, P.knee.y)); // w odbiciu prawa strona jest „lewą”
  assert(eq(a[24], (0.40 + P.hip.x) / 2, (0.45 + P.hip.y) / 2)); for (const j of [11, 12, 13, 15, 23, 25, 27]) assert.deepStrictEqual(a[j], rider[j]);
  const q = D.bothSides(a, m, w, h), p = F.fromPose(q, w, h, 'side'); assert(q[26].rt && !q[25].rt && p.knee.rt && Math.abs(p.ankle.y - E.ankle.y * h) < 3, 'kostka z drugiego modelu zostaje na miejscu'); // MediaPipe przesuwam w dół goleni
  assert(F.dist(p.toe, p.heel) > F.dist(F.fromPose(q, w, h, 'side', true).toe, F.fromPose(q, w, h, 'side', true).heel)); // podeszwa jest dłuższa niż odcinek od kości piętowej do palca
  const two = D.looks(a, m); assert(two[0][26].rt && two[1][26].rt && !two[0][11].rt);
});
t('but z drugiego modelu: podeszwa wychodzi tam, gdzie jest, a kostka po poprawce na kostce bocznej (oba boki, dowolny obrót)', () => {
  for (const [near, sx, tilt] of [[1, 1, 12], [0, -1, 20], [1, 1, -35], [0, -1, 5]]) {
    const S = 250, H0 = { x: 1000, y: 900 }, c = Math.cos(tilt * Math.PI / 180), q = Math.sin(tilt * Math.PI / 180), at = (u, v) => ({ x: H0.x + sx * S * (u * c + v * q), y: H0.y + S * (u * q - v * c) }); // u — od pięty do czubka, v — nad podeszwą
    const Q = { heel: at(0.126, 0.131), toe: at(0.903, 0.062), ankle: at(0.278, 0.329) }, b = { k: 1, ox: 900, oy: 700 }, nx = 2000, ny = 2000, X = new Float32Array(2 * 26 * nx), Y = new Float32Array(2 * 26 * ny);
    for (const k in L.JOINT) { const p = Q[k] || at(0.5, 1), u = p.x - b.ox, v = p.y - b.oy, i = L.JOINT[k][near], j = 26 + L.JOINT[k][1 - near]; X[i * nx + Math.round((u + 300) * 2)] = 1; Y[i * ny + Math.round(v * 2)] = 1; X[j * nx + Math.round((L.W - 1 - u + 300) * 2)] = 1; Y[j * ny + Math.round(v * 2)] = 1; }
    const r = L.read(X, Y, 26, nx, ny, { k: 1, ox: b.ox - 300, oy: b.oy }, near, w, h), px = k => ({ x: r[k][0].x * w, y: r[k][0].y * h, rt: true }), so = F.sole(px('ankle'), px('heel'), px('toe'), 0), A = at(0.25, 0.32);
    assert(F.dist(so.heel, at(0, 0)) < 2.5 && F.dist(so.toe, at(1, 0)) < 2.5 && F.dist(px('ankle'), A) < 2.5, JSON.stringify([so.heel, at(0, 0), so.toe, at(1, 0), px('ankle'), A]));
  }
});
t('ręka i noga osobno: gdy staw wychodzi inaczej wprost i w odbiciu, zostaje MediaPipe', () => {
  const near = 1, r = fake(L.box(rider, w, h), near, { knee: 80 }), a = copy(rider); assert(r.knee[2] > L.FAR); assert.deepStrictEqual(L.put(a, null, r, near), { arm: true, leg: false }); assert.deepStrictEqual(a[26], rider[26]); assert.deepStrictEqual(a[24], rider[24]); assert(a[14].rt);
  assert.deepStrictEqual(L.put(copy(rider), null, null, near), { arm: false, leg: false });
});
t('biodro z toru kolana: trafia w staw, gdy model pozy myli się o 3–4 cm w poprzek uda', () => {
  const s = 316, H = { x: 1400, y: 500 }, T = 0.98 * s, deg = [180, 95, 0, 275], fl = [68, 36, 14, 44]; // kąt uda pod poziomem przy tych położeniach korby
  const K = fl.map((a, i) => ({ x: H.x - T * Math.cos(a * Math.PI / 180), y: H.y - 0.012 * s * Math.cos(deg[i] * Math.PI / 180) + T * Math.sin(a * Math.PI / 180) }));
  const u = { x: 0.6 * 0.09 * s, y: -0.8 * 0.09 * s }, r = L.hipFromKnee(K, deg, { x: H.x - u.x, y: H.y + u.y }, s); // 28 px w poprzek średniego kierunku uda (do przodu i w górę)
  assert(Math.hypot(r.x - H.x, r.y - H.y) < 9 && Math.abs(r.thigh - T) < 4 && r.rms < 3, JSON.stringify(r)); assert(Math.abs(r.at(0).y - r.y + 0.012 * s) < 1e-9);
  const bad = K.map((k, i) => i === 1 ? { x: k.x + 60, y: k.y } : k), q = L.hipFromKnee(bad, deg, H, s); assert(Math.hypot(q.x - H.x, q.y - H.y) < 25, 'jedno złe kolano nie przeciąga biodra'); assert.strictEqual(L.hipFromKnee(K.slice(0, 1), [180], H, s), null);
});
const REF = [[1400.611, 493.619, 325.627], [1400.802, 499.330, 324.434]]; // z limbs.py
t('to samo co w analizie filmu (limbs.py → hip_from_knee na tych samych liczbach)', () => {
  const K = [[1305.5, 813.4], [1090.2, 660.1], [1085.7, 560.3], [1245.8, 720.9]].map(([x, y]) => ({ x, y })), deg = [177, 98, 353, 278], M = { x: 1408, y: 486 }, near = (a, b) => assert(Math.abs(a - b) < 0.05, `${a} ≠ ${b}`);
  const a = L.hipFromKnee(K, deg, M, 316), b = L.hipFromKnee(K.slice(0, 3), deg.slice(0, 3), M, 316, [1, 0.5, 1]); REF.forEach(([x, y, th], i) => { const r = [a, b][i]; near(r.x, x); near(r.y, y); near(r.thigh, th); });
});
// spór o bark (detect.js settle; pose.py settle ma liczyć tak samo)
const LUSTRO = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31], odbij = A => LUSTRO.map(k => Object.assign({}, A[k], { x: 1 - A[k].x })); // to samo ciało widziane w odbiciu
const spor = (zmien, near = 1, mir = null) => { // zmien(spojrzenie zwykłe) → to, co model widzi na zwykłym zdjęciu; odbite widzi dobrze (albo mir)
  const dobre = near ? rider : odbij(rider), a = zmien(copy(dobre)), m = odbij((mir || (z => z))(copy(dobre)));
  return { a, m, dobre, j: 11 + near, s: d => { const p = dobre[11 + near]; return [{ x: p.x + 0.004, y: p.y + 0.006 }, { x: p.x + 0.004, y: p.y + 0.006 }, d]; } };
};
t('spór o bark: zgubione spojrzenie odpada w całości, z której strony by nie stał kolarz', () => {
  for (const near of [0, 1]) for (const zle of ['a', 'm']) {
    const lost = A => A.map(p => ({ x: p.x, y: 1.1 - p.y * 0.8, v: 0.99 })), q = zle === 'a' ? spor(lost, near) : spor(z => z, near, lost), S = q.dobre[q.j];
    assert.strictEqual(D.settle(q.a, q.m, q.s(0.003), near, w, h), true); const R = D.bothSides(q.a, q.m, w, h), L2 = D.looks(q.a, q.m);
    for (const j of [0, 7, 11, 12, 15, 16, 23, 24]) assert(Math.hypot(R[j].x - q.dobre[j].x, R[j].y - q.dobre[j].y) < 1e-9, `${near}${zle}${j}`); assert(Math.hypot(L2[0][q.j].x - S.x, L2[1][q.j].y - S.y) < 1e-9, 'oba spojrzenia zgodne, więc strona nie pyta o bark');
  }
});
t('spór o bark: bez sporu, bez drugiego modelu albo gdy on sam się waha — nic się nie zmienia', () => {
  const lost = A => A.map(p => ({ x: p.x, y: 1.1 - p.y * 0.8, v: 0.99 })), bez = q => [JSON.stringify(q.a), JSON.stringify(q.m)];
  let q = spor(A => A.map(p => ({ x: p.x + 0.01, y: p.y, v: p.v }))), p = bez(q); assert.strictEqual(D.settle(q.a, q.m, q.s(0.003), 1, w, h), false); assert.deepStrictEqual(bez(q), p); // 20 px z 2000: średnia jak dotąd
  q = spor(lost); p = bez(q); for (const s of [null, undefined, q.s(0.04)]) assert.strictEqual(D.settle(q.a, q.m, s, 1, w, h), false); assert.strictEqual(D.settle(q.a, null, q.s(0.003), 1, w, h), false); assert.deepStrictEqual(bez(q), p);
});
t('spór o bark: mały spór zmienia tylko bark, a gdy oba spojrzenia są daleko, bark daje drugi model', () => {
  let q = spor(A => { A[12] = { x: A[12].x, y: A[12].y + 0.06, v: 0.99 }; A[0] = { x: 0.71, y: 0.16, v: 0.5 }; return A; }), S = q.dobre[12]; assert.strictEqual(D.settle(q.a, q.m, q.s(0.003), 1, w, h), true); assert(Math.abs(q.a[12].y - S.y) < 1e-9 && q.a[0].x === 0.71, 'bliższy bark, reszta spojrzenia zostaje');
  const lost = d => A => A.map(p => ({ x: p.x + d, y: 1.1 - p.y * 0.8, v: 0.9 })); q = spor(lost(0), 1, lost(0.08)); S = q.dobre[12]; const nos = q.a[0].y; assert.strictEqual(D.settle(q.a, q.m, q.s(0.003), 1, w, h), true);
  assert(Math.abs(q.a[12].x - S.x - 0.004) < 1e-9 && Math.abs(q.a[12].y - S.y - 0.006) < 1e-9 && Math.abs(1 - q.m[11].x - q.a[12].x) < 1e-9 && q.a[0].y === nos);
  const r = fake(L.box(rider, w, h), 1), eq = (p, x, y) => Math.abs(p.x - x) < 1.5e-3 && Math.abs(p.y - y) < 1.5e-3; L.put(q.a, q.m, r, 1); assert(eq(q.a[24], P.hip.x, P.hip.y) && eq(q.m[23], 1 - P.hip.x, P.hip.y), 'biodro też z drugiego modelu, a nie średnia ze zgubioną sylwetką');
  q = spor(lost(0)); D.settle(q.a, q.m, q.s(0.003), 1, w, h); L.put(q.a, q.m, r, 1); assert(eq(q.a[24], (0.40 + P.hip.x) / 2, (0.45 + P.hip.y) / 2), 'jedno spojrzenie dobre: biodro jak zawsze, średnia z obu modeli');
});
console.log(`${n} testów OK`);
