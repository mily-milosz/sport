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
console.log(`\n${n} testów OK`);
