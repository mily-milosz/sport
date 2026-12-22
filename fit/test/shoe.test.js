// Dopasowanie buta na 3 i 4 sztucznych zdjęciach: but (wielokąt z wzorem) obrócony o kąt stopy, oś pedału na okręgu korby,
// okrąg pedału powiększony o 5% od środka kadru względem osłony tarczy (perspektywa). Sprawdzam oś pedału, suport i kostkę.
const assert = require('assert'), S = require('../js/shoe.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const W = 900, H = 700, rot = (v, a) => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a) });
// but w układzie osi pedału (piksele): podeszwa, nosek, pięta, cholewka do kostki
const SHOE = [[-95, 12], [60, 14], [80, 2], [70, -18], [20, -30], [-40, -60], [-70, -62], [-92, -30]], ANK = { x: -55, y: -48 }, HEEL = { x: -95, y: 5 }, TOE = { x: 78, y: 6 };
function shot(deg, footDeg, bb, r, facing, k) {
  const d = deg * Math.PI / 180, ax = { x: bb.x + r * facing * Math.sin(d), y: bb.y - r * Math.cos(d) }, th = footDeg * Math.PI / 180;
  const P = q => { const v = rot({ x: q.x * facing, y: q.y }, th * facing); return { x: ax.x + v.x, y: ax.y + v.y }; };
  const poly = SHOE.map(([x, y]) => P({ x, y })), data = new Uint8ClampedArray(W * H * 4);
  const inP = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 150 + 40 * Math.sin(x / 37) * Math.cos(y / 29) + 20 * rnd(); // tło z wzorem
    if (inP(x, y)) { const q = rot({ x: x - ax.x, y: y - ax.y }, -th * facing); v = 40 + (Math.abs(Math.round((q.x * facing) / 14)) % 2 ? 30 : 0) + (q.y < -35 ? 25 : 0); }
    const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  const J = [[9, -8], [-7, 6], [6, 7], [-8, -5]], noisy = (p, k) => ({ x: p.x + J[k % 4][0], y: p.y + J[(k + 1) % 4][1] }); // model pozy myli się o ~1 cm, raz w jedną, raz w drugą stronę
  return { img: { width: W, height: H, data }, truth: { pedal: ax, ankle: P(ANK) }, P: { heel: noisy(P(HEEL), k), toe: noisy(P(TOE), k + 1), ankle: noisy(P(ANK), k + 2) } };
}
for (const [degs, facing] of [[[180, 90, 0], -1], [[180, 90, 0, 270], 1], [[175, 95, 10, 265], -1]]) t(`${degs.length} zdjęcia, korba ${degs.join('/')}, ${facing < 0 ? 'w lewo' : 'w prawo'}`, () => {
  const c0 = { x: W / 2, y: H / 2 }, bb = { x: 470, y: 420 }, r = 110, m = 1.05, ring = { x: c0.x + (bb.x - c0.x) / m, y: c0.y + (bb.y - c0.y) / m };
  const foot = d => 17 - 9 * Math.cos((d - 100) * Math.PI / 180); // pochylenie stopy w obrocie
  const shots = degs.map((d, k) => Object.assign(shot(d, foot(d) - 17, bb, r, facing, k), { nom: Math.round(d / 90) * 90 % 360 }));
  const F = S.fit(shots.map(s => ({ E: S.edges(s.img, 0.35), P: s.P, nom: s.nom })), ring, { w: W, h: H }, facing);
  assert(F, 'dopasowanie');
  assert(Math.hypot(F.bb.x - bb.x, F.bb.y - bb.y) < 4, `suport ${JSON.stringify(F.bb)}`);
  assert(Math.abs(F.r - r) < 4, `promień ${F.r}`);
  shots.forEach((s, j) => {
    const q = F.per[j];
    assert(Math.hypot(q.pedal.x - s.truth.pedal.x, q.pedal.y - s.truth.pedal.y) < 5, `oś pedału ${j}: ${JSON.stringify(q.pedal)} vs ${JSON.stringify(s.truth.pedal)}`);
    assert(Math.hypot(q.ankle.x - s.truth.ankle.x, q.ankle.y - s.truth.ankle.y) < 8, `kostka ${j}`);
  });
  // animacja: noga w dowolnym położeniu korby — oś pedału na okręgu, kolano przed linią biodro–kostka
  const hip = { x: bb.x - facing * 120, y: bb.y - 330 }, L = S.legAt(F, 135, hip, 240, 250, facing);
  assert(Math.abs(Math.hypot(L.pedal.x - F.bb.x, L.pedal.y - F.bb.y) - F.r) < 1e-6 && L.flex > 20 && L.flex < 120, JSON.stringify(L));
});
t('zdjęcia odbite w lustrze dają ten sam but, suport i kąty korby', () => {
  const c0 = { x: W / 2, y: H / 2 }, bb = { x: 470, y: 420 }, ring = { x: c0.x + (bb.x - c0.x) / 1.05, y: c0.y + (bb.y - c0.y) / 1.05 }, degs = [168, 94, 8, 262], foot = d => -9 * Math.cos((d - 100) * Math.PI / 180);
  const shots = degs.map((d, k) => shot(d, foot(d), bb, 110, -1, k)), mp = p => ({ x: W - p.x, y: p.y });
  const flip = im => { const o = new Uint8ClampedArray(im.data.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) o[(y * W + x) * 4 + c] = im.data[(y * W + W - 1 - x) * 4 + c]; return { width: W, height: H, data: o }; };
  const A = S.fit(shots.map((s, i) => ({ E: S.edges(s.img, 0.4), P: s.P, nom: degs[i] })), ring, { w: W, h: H, r: 108 }, -1);
  const B = S.fit(shots.map((s, i) => ({ E: S.edges(flip(s.img), 0.4), P: { heel: mp(s.P.heel), toe: mp(s.P.toe), ankle: mp(s.P.ankle) }, nom: degs[i] })), mp(ring), { w: W, h: H, r: 108 }, 1);
  assert(A && B && A.tpl === B.tpl && Math.hypot(A.bb.x - (W - B.bb.x), A.bb.y - B.bb.y) < 0.6 && Math.abs(A.r - B.r) < 0.4, JSON.stringify([A && A.bb, B && B.bb, A && A.r, B && B.r]));
  A.per.forEach((p, j) => { const q = B.per[j]; for (const k of ['ankle', 'heel', 'toe', 'pedal']) assert(Math.hypot(p[k].x - (W - q[k].x), p[k].y - q[k].y) < 0.8, `${k} ${j}`); assert(Math.abs(p.deg - q.deg) < 0.4); });
});
// szukanie szablonu odcina miejsca, które na pewno przegrają — wynik musi być ten sam co przy sprawdzeniu wszystkich miejsc do końca
t('szukanie buta z odcinaniem = pełne szukanie', () => {
  const bb = { x: 470, y: 420 }, A = shot(180, 0, bb, 110, 1, 0), B = shot(95, 12, bb, 110, 1, 1), EA = S.edges(A.img, 0.2), EB = S.edges(B.img, 0.2), T = S.template(EA, S.shoeBox(A.P));
  const g = { x: (B.P.heel.x + B.P.toe.x) / 2 * 0.2, y: (B.P.heel.y + B.P.toe.y) / 2 * 0.2 - 4 }, L = 34, lam = 0.25;
  const score = (a, x, y) => { const th = a * Math.PI / 180, c = Math.cos(th), s = Math.sin(th); let st = 0, si = 0; for (const p of T.pts) { const X = Math.round(x + (c * p.dx - s * p.dy)), Y = Math.round(y + (s * p.dx + c * p.dy)); if (X < 0 || Y < 0 || X >= EB.w || Y >= EB.h) continue; const v = EB.e[Y * EB.w + X]; st += p.v * v; si += v * v; } return si > 0 ? st / (T.norm * Math.sqrt(si)) : 0; };
  let b = { v: -Infinity };
  const all = (as, r, st, o) => { for (const a of as) for (let dy = -r; dy <= r; dy += st) for (let dx = -r; dx <= r; dx += st) { const x = o.x + dx, y = o.y + dy, s = score(a, x, y), v = s - lam * ((x - g.x) ** 2 + (y - g.y) ** 2) / (L * L); if (v > b.v) b = { v, s, a, x, y }; } };
  all(Array.from({ length: 21 }, (_, i) => 10 - 30 + 3 * i), 12, 2, g); const c = b; all(Array.from({ length: 13 }, (_, i) => c.a - 3 + 0.5 * i), 3, 1, c);
  const f = S.find(T, EB, g, 10, 30, 12, L, lam); assert(Math.abs(f.v - b.v) < 1e-9 && f.a === b.a && Math.abs(f.x - b.x) < 1e-9 && Math.abs(f.y - b.y) < 1e-9, JSON.stringify([f, b]));
});
console.log(`\n${n} testów OK`);
