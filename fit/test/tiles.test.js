// Układ kafelków na zdjęciu: szybki wybór miejsca (tiles.js) musi dać to samo co pełny przegląd wszystkich miejsc i wszystkich kar.
const assert = require('assert'), T = require('../js/tiles.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
let seed = 11; const rnd = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647);
const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), cl = (v, a, b) => Math.max(a, Math.min(b, v));
const dSeg = (q, a, b) => { const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy, k = l2 ? cl(((q.x - a.x) * vx + (q.y - a.y) * vy) / l2, 0, 1) : 0; return Math.hypot(q.x - a.x - k * vx, q.y - a.y - k * vy); };
const X = (a, b, p, q) => { const d = (b.x - a.x) * (q.y - p.y) - (b.y - a.y) * (q.x - p.x); if (Math.abs(d) < 1e-9) return false; const s = ((p.x - a.x) * (q.y - p.y) - (p.y - a.y) * (q.x - p.x)) / d, r = ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / d; return s > 0 && s < 1 && r > 0 && r < 1; };
const dPR = (q, R) => Math.hypot(Math.max(R.x - q.x, 0, q.x - R.x - R.w), Math.max(R.y - q.y, 0, q.y - R.y - R.h)), cor = R => [{ x: R.x, y: R.y }, { x: R.x + R.w, y: R.y }, { x: R.x + R.w, y: R.y + R.h }, { x: R.x, y: R.y + R.h }];
const hit = (a, b, R) => dPR(a, R) === 0 || dPR(b, R) === 0 || cor(R).some((q, i, A) => X(a, b, q, A[(i + 1) % 4])), dSR = (a, b, R) => hit(a, b, R) ? 0 : Math.min(dPR(a, R), dPR(b, R), ...cor(R).map(q => dSeg(q, a, b)));
// pełny koszt miejsca, policzony wprost z definicji
function cost(m, R, env) {
  let e = 0; for (const k of env.caps) { const d = dSR({ x: k.ax, y: k.ay }, { x: k.bx, y: k.by }, R); if (d < k.r) e += (70 * (k.r - d) + 60) * k.w; }
  const w = m.wedge, th = Math.abs(w.d), rc = cl(4 * w.r * Math.sin(th / 2) / (3 * th), 0.45 * w.r, 0.7 * w.r), at = (f, q) => ({ x: w.v.x + Math.cos(w.a1 + w.d * f) * q, y: w.v.y + Math.sin(w.a1 + w.d * f) * q }), c = at(0.5, rc);
  const side = c.x < R.x - 14 ? -1 : c.x > R.x + R.w + 14 ? 1 : 0, cy = R.y + R.h / 2, B = side ? { x: side < 0 ? R.x : R.x + R.w, y: cy } : { x: cl(c.x, R.x + 8, R.x + R.w - 8), y: c.y < cy ? R.y : R.y + R.h }, K = { x: B.x + 10 * side, y: B.y };
  let A = null, ae = Infinity;
  for (const f of [0.5, 0.38, 0.62, 0.27, 0.73]) for (const s of [1, 0.8, 1.2]) {
    const q = at(f, rc * s); let v = 1.2 * D(q, c); for (const [a, soft] of w.arms) if (X(K, q, w.v, a)) v += soft ? 14 : 130;
    for (let i = 0; i < env.pts.length; i += 2) { const d = dSeg({ x: env.pts[i], y: env.pts[i + 1] }, K, q); if (d < 8) v += 40 + 5 * (8 - d); }
    if (v < ae) { ae = v; A = q; }
  }
  const L = D(A, B), steps = Math.max(4, Math.round(L / 6)); e += ae + L;
  for (let i = 1; i < steps; i++) { const q = { x: A.x + (B.x - A.x) * i / steps, y: A.y + (B.y - A.y) * i / steps }; if (D(q, A) < 0.6 * w.r) continue; if (env.caps.some(k => dSeg(q, { x: k.ax, y: k.ay }, { x: k.bx, y: k.by }) < k.core)) e += 2.5 * L / steps; }
  return { e, A, B, R };
}
const pair = (a, b) => { const o = (p, w, q, v) => Math.min(p + w, q + v) - Math.max(p, q) + 6 > 0; if (o(a.R.x, a.R.w, b.R.x, b.R.w) && o(a.R.y, a.R.h, b.R.y, b.R.h)) return Infinity; return (X(a.A, a.B, b.A, b.B) ? 160 : 0) + (hit(a.A, a.B, b.R) ? 400 : 0) + (hit(b.A, b.B, a.R) ? 400 : 0); };
function scene(N) {
  const P = () => ({ x: rnd(150, 650), y: rnd(90, 420) }), caps = [], pts = [], notes = [];
  for (let i = 0; i < 7; i++) { const a = P(), b = i ? P() : a, core = rnd(8, 40); caps.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, r: core + 5, core, w: i % 3 ? 1 : 0.5 }); pts.push(a.x, a.y); }
  for (let i = 0; i < N; i++) { const v = P(), a1 = rnd(-3, 3), d = rnd(0.4, 2.4), r = rnd(20, 60), arm = a => ({ x: v.x + 120 * Math.cos(a), y: v.y + 120 * Math.sin(a) }); notes.push({ w: rnd(60, 110), h: rnd(40, 60), p: { x: v.x + r * Math.cos(a1 + d / 2), y: v.y + r * Math.sin(a1 + d / 2) }, wedge: { v, a1, d, r, arms: [[arm(a1), i % 2 === 0], [arm(a1 + d), false]] } }); }
  return { notes, env: { x0: 0, y0: 0, x1: 800, y1: 500, caps, pts } };
}
const grid = (m, env) => { const q = []; for (let i = 0; i <= 26; i++) for (let j = 0; j <= 18; j++) q.push(cost(m, { x: env.x0 + 6 + (env.x1 - env.x0 - 12 - m.w) * i / 26, y: env.y0 + 6 + (env.y1 - env.y0 - 12 - m.h) * j / 18, w: m.w, h: m.h }, env)); return q; };
const total = (notes, at, env) => { const f = notes.map((m, i) => cost(m, { x: at[i].x, y: at[i].y, w: m.w, h: m.h }, env)); return f.reduce((s, a, i) => s + a.e + f.reduce((u, b, j) => i === j ? u : u + pair(a, b), 0), 0); };

t('jeden kafelek: najtańsze miejsce z całej siatki', () => {
  for (let k = 0; k < 40; k++) { const { notes, env } = scene(1), at = T.place(notes, env), min = Math.min(...grid(notes[0], env).map(q => q.e)); assert(Math.abs(total(notes, at, env) - min) < 1e-6, `scena ${k}: ${total(notes, at, env)} zamiast ${min}`); }
});
t('kilka kafelków: to samo co pełny przegląd, nic na siebie nie nachodzi', () => {
  for (let k = 0; k < 12; k++) {
    const { notes, env } = scene(4), G = notes.map(m => grid(m, env)), N = notes.length, ids = notes.map((_, i) => i); let ref = Infinity;
    for (const ord of [ids, ids.slice().reverse(), ids.map(i => (i + 1) % N), ids.map(i => (i + 2) % N)]) {
      const at = new Array(N).fill(null), best = i => { let b = null, be = Infinity; for (const q of G[i]) { let e = q.e; for (let j = 0; j < N; j++) if (j !== i && at[j]) e += pair(q, at[j]); if (e < be) { be = e; b = q; } } return b; };
      for (const i of ord) at[i] = best(i); for (let p = 0; p < 2; p++) for (const i of ord) at[i] = best(i);
      ref = Math.min(ref, at.reduce((s, a, i) => s + a.e + at.reduce((u, b, j) => i === j ? u : u + pair(a, b), 0), 0));
    }
    const got = total(notes, T.place(notes, env), env); assert(Number.isFinite(got) && got <= ref * 1.02 + 1, `scena ${k}: ${got} zamiast ${ref}`);
  }
});
t('kafelki zostają na miejscu, dopóki nie jest wyraźnie gorsze, a wracają na zdjęcie, gdy wyszły poza ekran', () => {
  const { notes, env } = scene(4), a = T.place(notes, env); assert.strictEqual(T.place(notes, env, a), a);
  const near = a.map(p => ({ x: p.x + 1, y: p.y + 1 })), b = T.place(notes, env, near); assert(b === near || total(notes, b, env) < total(notes, near, env));
  const off = a.map((p, i) => i ? p : { x: -200, y: p.y }), c = T.place(notes, env, off); assert(c !== off && c.every((p, i) => p.x >= 0 && p.x + notes[i].w <= 800));
});
console.log(`\n${n} testów OK`);
