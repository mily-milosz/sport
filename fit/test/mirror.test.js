// Podwójne sprawdzenie na stronie (mirror.js) i wspólna scena kolarza (ride.js): kiedy wynik jest potwierdzony, na czym staje animacja
// i jaką radę wtedy pokazuje.
const assert = require('assert'), M = require('../js/mirror.js'), R = require('../js/ride.js'), F = require('../js/geom.js'), L = require('../js/look.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const res = m => ({ positions: [{ kind: 'side', n: 1, spans: [[0, 1]], m: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { v }])) }] });

t('zdjęcia i odbicia: zgodne kąty przechodzą, bez nazwy chwytu w opisie, a niezgodny kąt wraca z obiema wartościami', () => {
  assert(M.compare(res({ kneeBottom: 32, hipTop: 66 }), res({ kneeBottom: 33.4, hipTop: 65 })).ok);
  const c = M.compare(res({ kneeBottom: 32, hipTop: 66 }), res({ kneeBottom: 36.5, hipTop: 65 })); assert(!c.ok); assert.deepStrictEqual(c.problems, ['kolano na dole: 32,0° i 36,5°']);
  assert.deepStrictEqual(c.bad.map(q => [q.id, q.a, q.b, q.unit]), [['kneeBottom', 32, 36.5, '°']]);
});
t('szersza granica tylko dla wskazanego kąta (noga na klatkach z jazdy: 3°)', () => {
  const a = res({ kneeBottom: 32, torso: 42 }), b = res({ kneeBottom: 34.8, torso: 42 }), c = res({ kneeBottom: 32, torso: 44.8 }); assert(!M.compare(a, b).ok); assert(M.compare(a, b, null, null, { kneeBottom: 3 }).ok); assert(!M.compare(a, c, null, null, { kneeBottom: 3 }).ok);
});
t('zgodne kąty, a różne ruchy: „zostaw” wygrywa, inaczej ruch lepszy w obu przebiegach, przy remisie mniejszy', () => {
  assert.deepStrictEqual(M.pick([6, 0, 0, 0], [0, 0, 0, 0], () => 1), [0, 0, 0, 0]);
  // wspólna część wyraźnie gorsza — wygrywa mniejszy koszt w obu przebiegach razem, przy remisie mniejszy ruch
  const A = [0, 10, 0, -44], B = [0, 30, 0, 0], C = (a, b) => v => v === A ? a : v === B ? b : 9; assert.strictEqual(M.pick(A, B, C(5, 3)), B); assert.strictEqual(M.pick(A, B, C(3, 5)), A); assert.strictEqual(M.pick(A, B, C(4, 4)), B);
  // ruch tylko z jednego przebiegu odpada, gdy bez niego jest prawie tak samo dobrze (do 0,5 punktu na przebieg); z dwóch zgodnych — mniejszy
  assert.deepStrictEqual(M.pick([11, 0, 0, 0], [11, 0, 0, -8], v => v[3] ? 1.3 : 2.0), [11, 0, 0, 0]); assert.deepStrictEqual(M.pick([14, -6, 0, 0], [20, 0, 0, 0], () => 2), [14, 0, 0, 0]);
  assert.deepStrictEqual(M.pick([12, 0, 0, 0], [0, 0, 0, 9], v => v.some(Boolean) ? 2 : 2.9), [0, 0, 0, 0]);
});

const Q = { kneeBottom: [33, 43], kneeTop: [null, 112], hipTop: [55, 65], torso: [40, 50], shoulderWrist: [80, 90], elbow: [140, 160] };
const seg = v => ({ q: id => Q[id] && v[id] != null ? { range: Q[id], unit: '°' } : null, value: id => v[id] != null ? v[id] : null, level: (id, x) => ({ ok: 'ok', edge: 'warn', out: 'bad' })[F.zoneOf(x, Q[id], '°')] });
t('zatrzymania: najpierw czerwone po kolei od najważniejszego, potem żółte razem z tego samego miejsca obrotu; w normie żadnego', () => {
  const s = R.stops(seg({ kneeBottom: 32, kneeTop: 105, hipTop: 75, torso: 54, shoulderWrist: 79, elbow: 123 })).map(q => q.level + ' ' + q.at + ' ' + q.ids.join('+'));
  assert.deepStrictEqual(s, ['bad top hipTop', 'bad bottom torso', 'bad bottom elbow', 'warn bottom kneeBottom+shoulderWrist']);
  assert.deepStrictEqual(R.stops(seg({ kneeBottom: 38, kneeTop: 105, hipTop: 60, torso: 45, shoulderWrist: 85, elbow: 150 })), []); assert.deepStrictEqual(R.STOP, { warn: 3, bad: 7 });
});
t('rada przy czerwonym kącie: ruch tylko wtedy, gdy widać poprawę; łokieć nigdy nie rusza roweru', () => {
  const q = o => R.tip(Object.assign({ v: 114.3, range: [null, 112], unit: '°', saddle: '30 mm do tyłu', bar: '', known: true, id: 'kneeTop' }, o));
  assert.deepStrictEqual(q({ after: 113.7 }), ['Zmiana tego nie poprawi.', 'O wysokości siodła decyduje kolano na dole.']); // „114° → 114°”
  assert.deepStrictEqual(q({ v: 118, saddle: '28 mm w górę', after: 113 }), ['Siodło 28 mm w górę.', 'Po zmianie 113°.']);
  assert.deepStrictEqual(q({ id: 'torso', v: 35, range: [40, 50], saddle: '', bar: '14 mm w górę', after: 37 }), ['Kierownica 14 mm w górę.', 'Po zmianie 37°.']);
  assert.deepStrictEqual(q({ id: 'elbow', v: 123, range: [140, 160], saddle: '', bar: '' })[0], 'Kierownica zostaje.'); assert(/^Ugnij łokcie/.test(q({ id: 'elbow', v: 166, range: [140, 160] })[0]));
});

// kolarz z odcinków o stałej długości: scena w Node na płótnie, które tylko zapisuje, co narysowano
const log = []; const ctx = new Proxy({ globalAlpha: 1, measureText: s => ({ width: s.length * 5.5 }) }, { get: (o, k) => k in o ? o[k] : (...a) => { log.push([k, ...a]); }, set: (o, k, v) => { o[k] = v; return true; } });
L.env.ctx = ctx; const canvas = () => ({ getContext: () => ctx });
const rider = f => { const bb = { x: 500, y: 700 }, S = (x, y) => ({ x: 500 + f * x, y }); return { at: d => { const a = d * Math.PI / 180, P = { x: bb.x + f * 90 * Math.sin(a), y: bb.y - 90 * Math.cos(a) }, hip = S(-110, 330), ank = { x: P.x - f * 60, y: P.y - 55 }; const v = { x: ank.x - hip.x, y: ank.y - hip.y }, D = Math.hypot(v.x, v.y), h = Math.sqrt(Math.max(0, 235 ** 2 - D * D / 4)), k = { x: hip.x + v.x / 2 + f * v.y / D * h, y: hip.y + v.y / 2 - f * v.x / D * h };
  return { bb, pedal: P, hip, knee: k, ankle: ank, heel: { x: P.x - f * 100, y: P.y - 10 }, toe: { x: P.x + f * 60, y: P.y }, shoulder: S(60, 110), elbow: S(130, 250), wrist: S(240, 330), flex: 180 - 2 * Math.asin(Math.min(1, D / 470)) * 180 / Math.PI }; } }; };
const scene = f => { const s = Object.assign(seg({ kneeBottom: 38, kneeTop: 105, hipTop: 75, torso: 45, shoulderWrist: 85, elbow: 123 }), rider(f), { dTop: 0, flex: (d, P) => P.flex, after: () => null, tip: () => ['Zostaw.', ''], bike: {} }), crank = { x: 500, y: 700, r: 90 };
  const fr = R.frame({ segs: [s], facing: f, crank, w: 1000, h: 900, W: 360, HMAX: 340, side: 46, fit: true }); return { s, fr, sc: R.scene({ segs: [s], lead: s, facing: f, crank, view: fr.view, W: 360, k: fr.k, Q: 1, TS: 1, canvas, compact: true, direct: true }) }; };
t('scena: cała sylwetka w kadrze, na małej tylko kolano i kąt, na którym obraz stoi; jazda w prawo to odbicie jazdy w lewo', () => {
  const A = scene(-1), B = scene(1);
  for (const { s, fr, sc } of [A, B]) {
    for (let d = 0; d < 360; d += 15) for (const k of ['shoulder', 'wrist', 'heel', 'toe', 'hip', 'knee']) { const p = s.at(d)[k]; assert(p.x > fr.view.x && p.x < fr.view.x + fr.view.w && p.y > fr.view.y && p.y < fr.view.y + fr.view.h, k + ' ' + d); }
    assert.deepStrictEqual(sc.notesAt(s, 300, null, { a: 300 }).N.map(q => q.id), ['knee']); const st = R.stops(s)[0]; assert.deepStrictEqual([st.at, st.ids[0]], ['top', 'hipTop']);
    const N = sc.notesAt(s, 0, 'top', { a: 0, stop: st }).N; assert.deepStrictEqual(N.map(q => [q.id, !!q.hl]), [['knee', false], ['hipTop', true]]); assert(N.find(q => q.id === 'knee').text === '105°', 'na postoju liczba z pomiaru');
    log.length = 0; sc.draw(ctx, s, { a: 0, stop: st }); const txt = log.filter(q => q[0] === 'fillText').map(q => q[1]).join(' '); assert(/Biodro u góry 75°/.test(txt) && /norma 55–65°/.test(txt) && /Zostaw\./.test(txt), txt);
  }
  for (const id of ['knee', 'hipTop', 'elbow']) { const a = A.sc.SLOT[id], b = B.sc.SLOT[id], W = 360 / A.sc.U * 0 + 1000 / A.sc.U; assert(Math.abs(a.y - b.y) < 8 && Math.abs(a.x + a.w - (W - b.x)) < 12, id + JSON.stringify([a, b])); }
});
console.log(`\n${n} testów OK`);
