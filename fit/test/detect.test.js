// node fit/test/detect.test.js — wykrywanie tarczy (suportu) na sztucznych zdjęciach
const assert = require('assert');
const D = require('../js/detect.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(2)} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// jasne tło z szumem, ciemna tarcza o środku (cx, cy) i promieniu rd; noga — ciemny pas pod kątem `leg` (stopnie) przez punkt (lx, ly)
function img(w, h, o) {
  const data = new Uint8ClampedArray(w * h * 4); let s = o.seed || 1;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 200 + (rnd() - 0.5) * 30;
    if (o.rd && Math.hypot(x - o.cx, y - o.cy) <= o.rd) v = 30 + (rnd() - 0.5) * 20;
    if (o.leg != null) { const a = o.leg * Math.PI / 180, d = Math.abs((x - o.lx) * Math.cos(a) - (y - o.ly) * Math.sin(a)); if (d < o.lw && y < o.ly + 40) v = 120 + (rnd() - 0.5) * 20; }
    const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

t('tarcza na jednym zdjęciu: środek mimo chybionej propozycji suportu', () => {
  const r = 60, q = D.chainring([img(300, 300, { cx: 150, cy: 150, rd: 33 })], { x: 180, y: 160, r }); // propozycja 0,5 korby obok
  assert(q && q.score >= 0.7, 'znaleziona');
  near(q.x, 150, 1.5, 'x'); near(q.y, 150, 1.5, 'y'); near(q.r, 33, 2, 'promień tarczy');
});

t('mediana kilku zdjęć ze statywu usuwa nogę zasłaniającą tarczę', () => {
  const r = 60, o = { cx: 150, cy: 150, rd: 33, lx: 150, ly: 150, lw: 14 };
  const crops = [10, 60, 120].map((leg, k) => img(300, 300, Object.assign({}, o, { leg, seed: k + 3 })));
  const q = D.chainring(crops, { x: 170, y: 135, r });
  assert(q && q.n === 3 && q.score >= 0.8, 'znaleziona na medianie');
  near(q.x, 150, 1.5, 'x'); near(q.y, 150, 1.5, 'y');
});

t('bez tarczy nie ma pewnego wyniku', () => {
  const q = D.chainring([img(300, 300, { leg: 30, lx: 150, ly: 150, lw: 14 })], { x: 150, y: 150, r: 60 });
  assert(!q || q.score < 0.7, 'sam pas nie jest tarczą');
});

// kokpit z boku w milimetrach (2 px/mm): mostek 110 mm pod −6° (w górę), grubość 38 mm, obejma sterów wyższa, pod nią podkładki
// i rura sterowa, z przodu kierownica, klamka, kable w dół, nad mostkiem przedramię i dłoń. A — oś sterów na osi mostka, B — kierownica.
function cockpit(o) {
  o = Object.assign({ bg: 205, stem: 30, skin: 130, seed: 7 }, o);
  const px = 2, W = 400 * px, H = 260 * px, data = new Uint8ClampedArray(W * H * 4); let s = o.seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const A = { x: 120, y: 140 }, ang = 6 * Math.PI / 180, u = { x: Math.cos(ang), y: -Math.sin(ang) }, nn = { x: u.y, y: -u.x }; // nn — w górę
  const B = { x: A.x + 110 * u.x, y: A.y + 110 * u.y }, st = { x: Math.cos(73 * Math.PI / 180), y: Math.sin(73 * Math.PI / 180) };
  const seg = (P, a, b, r) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((P.x - a.x) * dx + (P.y - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(P.x - a.x - t * dx, P.y - a.y - t * dy) <= r; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const P = { x: x / px, y: y / px }, t = (P.x - A.x) * u.x + (P.y - A.y) * u.y, q = (P.x - A.x) * nn.x + (P.y - A.y) * nn.y;
    const ts = (P.x - A.x) * st.x + (P.y - A.y) * st.y, qs = Math.abs((P.x - A.x) * st.y - (P.y - A.y) * st.x);
    let v = o.bg + (rnd() - 0.5) * 24;
    if (ts > 45 && qs < 25) v = 90; // rura sterowa
    if (ts > 18 && ts <= 45 && qs < 17) v = o.stem + 5; // podkładki
    const arm = o.arm ? seg(P, o.arm.a, o.arm.b, o.arm.r) : seg(P, { x: 60, y: 30 }, { x: 300, y: 95 }, 30) || Math.hypot(P.x - B.x - 95, P.y - B.y + 30) < 28;
    if (arm) v = o.skin + (rnd() - 0.5) * 20; // przedramię, dłoń
    if (seg(P, { x: B.x - 10, y: B.y + 20 }, { x: B.x + 20, y: 260 }, 1.5) || seg(P, { x: B.x - 4, y: B.y + 18 }, { x: B.x + 30, y: 260 }, 1.5)) v = o.stem; // kable
    if ((t >= -19 && t <= 125 && Math.abs(q) <= 19) || (Math.abs(t) <= 19 && Math.abs(q) <= 22)) v = o.stem + (rnd() - 0.5) * 10; // mostek i obejma sterów
    if (Math.abs(t) <= 12 && q > 22 && q <= 26) v = o.stem + 20; // kapsel
    if (Math.hypot(P.x - B.x, P.y - B.y) <= 16 || seg(P, B, { x: B.x + 70, y: B.y + 15 }, 12) || seg(P, { x: B.x + 70, y: B.y + 15 }, { x: B.x + 110, y: B.y - 10 }, 15)) v = o.stem; // kierownica, klamka
    const i = (y * W + x) * 4, isArm = arm && v > o.stem + 40, gn = o.gain || 1; // skóra w kolorze (o.tint) tylko tam, gdzie ręki nic nie zasłania
    data[i] = v * gn * (isArm && o.tint ? 1.18 : 1); data[i + 1] = v * gn * (isArm && o.tint ? 0.93 : 1); data[i + 2] = v * gn * (isArm && o.tint ? 0.85 : 1); data[i + 3] = 255;
  }
  return { img: { data, width: W, height: H }, A: { x: A.x * px, y: A.y * px }, B: { x: B.x * px, y: B.y * px }, px };
}

t('mostek: oś przesunięta w górę z propozycji za nisko i obróconej, oś sterów z tyłu mostka', () => {
  const c = cockpit({}), a = { x: c.A.x + 20 * c.px, y: c.A.y + 25 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 22 * c.px };
  const r = D.stem(c.img, { a, b, pxmm: c.px });
  assert(r, 'znaleziony'); assert(r.back, 'tył mostka znaleziony');
  near(r.a.x / c.px, c.A.x / c.px, 4, 'oś sterów x (mm)'); near(r.a.y / c.px, c.A.y / c.px, 3, 'oś sterów y (mm)');
  near(r.b.y / c.px, c.B.y / c.px, 3, 'kierownica y (mm)'); near(r.H, 38, 5, 'grubość');
});

t('mostek: jasny na ciemnym tle; bez mostka — nic', () => {
  const c = cockpit({ bg: 55, stem: 225, skin: 120 }), a = { x: c.A.x + 15 * c.px, y: c.A.y - 20 * c.px }, b = { x: c.B.x, y: c.B.y - 18 * c.px };
  const r = D.stem(c.img, { a, b, pxmm: c.px });
  assert(r && r.light, 'jasny mostek'); near(r.a.y / c.px, c.A.y / c.px, 3, 'oś sterów y (mm)'); near(r.b.y / c.px, c.B.y / c.px, 3, 'kierownica y (mm)');
  const W = 600, H = 400, data = new Uint8ClampedArray(W * H * 4).fill(200);
  assert(!D.stem({ data, width: W, height: H }, { a: { x: 200, y: 200 }, b: { x: 400, y: 180 }, pxmm: 2 }), 'jednolite tło');
});

t('mostek: pewność 0–1; ciemne zdjęcie (jasność ×0,35) daje ten sam mostek', () => {
  const c = cockpit({}), d = cockpit({ gain: 0.35 }), a = { x: c.A.x + 20 * c.px, y: c.A.y + 25 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 22 * c.px };
  const r = D.stem(c.img, { a, b, pxmm: c.px }), q = D.stem(d.img, { a, b, pxmm: d.px });
  assert(r && r.conf >= D.STEM_CONF && r.conf <= 1, 'pewny na dobrym zdjęciu');
  assert(q && q.conf >= D.STEM_CONF, 'znaleziony na ciemnym zdjęciu');
  near(q.a.y, r.a.y, 2, 'oś sterów y'); near(q.b.y, r.b.y, 2, 'kierownica y'); near(q.conf, r.conf, 0.15, 'pewność');
});

t('mostek: spód przedramienia tuż nad mostkiem nie jest krawędzią mostka', () => {
  // ciemnawe tło, jasna ręka: krawędź ręka→tło jest mocniejsza niż tło→mostek i leży kilkanaście milimetrów nad mostkiem
  const o = { bg: 110, skin: 215, tint: true, arm: { a: { x: 40, y: 86 }, b: { x: 330, y: 70 }, r: 26 } };
  const c = cockpit(o), a = { x: c.A.x + 10 * c.px, y: c.A.y + 6 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 5 * c.px };
  const r = D.stem(c.img, { a, b, pxmm: c.px });
  assert(r && r.conf >= D.STEM_CONF, 'mostek znaleziony mimo ręki');
  near(r.a.y / c.px, c.A.y / c.px, 3, 'oś sterów y (mm)'); near(r.b.y / c.px, c.B.y / c.px, 3, 'kierownica y (mm)');
  // ta sama ręka w szarości (bez barwy skóry) wygrywa siłą krawędzi — po tym widać, że odrzuca ją barwa, a nie przypadek
  const g = D.stem(cockpit(Object.assign({}, o, { tint: false })).img, { a, b, pxmm: c.px });
  assert(!g || Math.abs(g.a.y - c.A.y) > 6 * c.px || g.conf < r.conf, 'bez barwy skóry krawędź ręki myli');
});

t('mostek: ręka leżąca na mostku zasłania krawędź — brak pewnego wyniku', () => {
  const c = cockpit({ skin: 190, tint: true, arm: { a: { x: 60, y: 96 }, b: { x: 320, y: 84 }, r: 30 } });
  const a = { x: c.A.x + 10 * c.px, y: c.A.y + 10 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 10 * c.px };
  const r = D.stem(c.img, { a, b, pxmm: c.px });
  assert(!r || r.conf < D.STEM_CONF, 'krawędź skóra–mostek nie jest pewnym mostkiem');
});

t('mostek: ciemny na ciemnym tle — nic', () => {
  for (const [bg, stem] of [[50, 40], [44, 30], [70, 58]]) {
    const c = cockpit({ bg, stem, skin: 150 }), a = { x: c.A.x + 20 * c.px, y: c.A.y + 25 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 22 * c.px };
    const r = D.stem(c.img, { a, b, pxmm: c.px });
    assert(!r || r.conf < D.STEM_CONF, `tło ${bg}, mostek ${stem}: ${r ? r.conf.toFixed(2) : ''}`);
  }
  const c = cockpit({ bg: 50, stem: 40, skin: 150 }), a = { x: c.A.x + 20 * c.px, y: c.A.y + 25 * c.px }, b = { x: c.B.x - 5 * c.px, y: c.B.y + 22 * c.px };
  assert.strictEqual(D.stem(c.img, { a, b, pxmm: c.px }), null, 'przy skoku 10 odcieni na tle rozpiętości ponad 100 krawędzi nie ma');
});

t('punkty pozy ze zdjęcia i odbicia: średnia, zamiana lewej i prawej, daleko od siebie — pewniejszy; odbite zdjęcie daje to samo', () => {
  const M = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
  const a = Array.from({ length: 33 }, (_, i) => ({ x: 0.2 + i * 0.01, y: 0.3 + i * 0.005, v: 0.9 })), m = M.map((j, i) => ({ x: 1 - a[j].x - 0.004, y: a[j].y + 0.006, v: 0.8 })); // odbicie widzi wszystko o 4‰ dalej i 6‰ niżej
  m[M[25]] = { x: 1 - 0.9, y: 0.9, v: 0.95 }; m[M[27]] = { x: 1 - 0.9, y: 0.9, v: 0.2 }; // dwie pomyłki: jedna „pewna”, druga nie
  const q = D.bothSides(a, m, 1000, 800), z = D.bothSides(m, a, 1000, 800), ok = (p, x, y) => Math.abs(p.x - x) < 1e-9 && Math.abs(p.y - y) < 1e-9;
  assert(ok(q[11], a[11].x + 0.002, a[11].y + 0.003) && ok(q[25], 0.9, 0.9) && ok(q[27], a[27].x, a[27].y), JSON.stringify([q[11], q[25], q[27]]));
  q.forEach((p, i) => assert(ok(z[M[i]], 1 - p.x, p.y), 'odbicie ' + i));
  assert(D.bothSides(null, null, 10, 10) === null && D.bothSides(a, null, 10, 10) === a && ok(D.bothSides(null, m, 10, 10)[11], 1 - m[12].x, m[12].y));
});
t('dwa spojrzenia modelu: oba w układzie zdjęcia, średnia między nimi; odbicie pikseli w miejscu i z powrotem', () => {
  const a = Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + i * 0.004, y: 0.4, v: 0.9 })), m = D.bothSides(null, a).map(p => ({ x: p.x - 0.006, y: p.y, v: p.v })), [p, q] = D.looks(a, m), c = D.bothSides(a, m, 1000, 800);
  assert(Math.abs(q[25].x - a[25].x - 0.006) < 1e-9 && Math.abs((p[25].x + q[25].x) / 2 - c[25].x) < 1e-9, JSON.stringify([p[25], q[25], c[25]])); assert.strictEqual(D.looks(a, null), null);
  const W = 5, H = 3, d = Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) => i), im = { width: W, height: H, data: d.slice() }; D.flipX(im);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) assert.strictEqual(im.data[(y * W + x) * 4 + k], d[(y * W + W - 1 - x) * 4 + k]); assert.deepStrictEqual(D.flipX(im).data, d);
});
console.log(`\n${n} testów OK`);
