// Podwójne sprawdzenie zdjęć i filmu (mirror.js) i wspólna scena kolarza (ride.js): kiedy wynik jest potwierdzony, na czym staje animacja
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
  const a = res({ kneeBottom: 32, torso: 42 }), b = res({ kneeBottom: 34.8, torso: 42 }), c = res({ kneeBottom: 32, torso: 44.8 }); assert(!M.compare(a, b).ok); assert(M.compare(a, b, { kneeBottom: 3 }).ok); assert(!M.compare(a, c, { kneeBottom: 3 }).ok);
});
t('zgodne kąty, a różne ruchy: „zostaw” wygrywa, inaczej ruch lepszy w obu przebiegach, przy remisie mniejszy', () => {
  assert.deepStrictEqual(M.pick([6, 0, 0, 0], [0, 0, 0, 0], () => 1), [0, 0, 0, 0]);
  // wspólna część wyraźnie gorsza — wygrywa mniejszy koszt w obu przebiegach razem, przy remisie mniejszy ruch
  const A = [0, 10, 0, -44], B = [0, 30, 0, 0], C = (a, b) => v => v === A ? a : v === B ? b : 9; assert.strictEqual(M.pick(A, B, C(5, 3)), B); assert.strictEqual(M.pick(A, B, C(3, 5)), A); assert.strictEqual(M.pick(A, B, C(4, 4)), B);
  // ruch tylko z jednego przebiegu odpada, gdy bez niego jest prawie tak samo dobrze (do 0,5 punktu na przebieg); z dwóch zgodnych — mniejszy
  assert.deepStrictEqual(M.pick([11, 0, 0, 0], [11, 0, 0, -8], v => v[3] ? 1.3 : 2.0), [11, 0, 0, 0]); assert.deepStrictEqual(M.pick([14, -6, 0, 0], [20, 0, 0, 0], () => 2), [14, 0, 0, 0]);
  assert.deepStrictEqual(M.pick([12, 0, 0, 0], [0, 0, 0, 9], v => v.some(Boolean) ? 2 : 2.9), [0, 0, 0, 0]);
});
// Cała decyzja z dwóch przebiegów. plan(force) → [przebieg, odbicie]; tu podpowiedź zależy od ruchu, tak jak w prawdziwym rachunku.
const two = (A, B, hintAt) => force => [A, B].map(q => ({ move: force ? force.map((v, i) => v == null ? (q.barAt ? q.barAt(force) : q.move)[i] : v) : q.move, hint: force ? hintAt(force, q) : q.hint, cost: q.cost || (() => 1) }));
t('decyzja wspólna: zgodne ruchy uśredniam, inne sprowadzam do potwierdzonych w obu, a podpowiedź liczę wtedy od nowa', () => {
  const a = { move: [12, 0, 0, 0], hint: [0, 0, 0, 0] }, b = { move: [15, 0, 0, 0], hint: [0, 0, 0, 0] }, z = [0, 0, 0, 0];
  let c = M.agree(two(a, a, () => z)); assert.deepStrictEqual([c.same, c.move, c.common, c.hint], [true, [12, 0, 0, 0], null, z]);
  c = M.agree(two(a, b, () => z)); assert.deepStrictEqual([c.same, c.move, c.common], [true, [14, 0, 0, 0], [14, 0, 0, 0]]);
  // jeden przebieg mówi „zostaw”, drugi rusza: zostaje, a podpowiedź to tyle, ile po „zostaw” wychodzi w obu
  const s = { move: z, hint: [10, 0, 0, 0] }, m = { move: [8, 0, 0, 0], hint: null }, h = (f, q) => q === s ? [10, 0, 0, 0] : [5, 0, 0, 0];
  c = M.agree(two(m, s, h)); assert.deepStrictEqual([c.same, c.move, c.common, c.hint], [false, z, z, [5, 0, 0, 0]]);
  c = M.agree(two(s, m, h)); assert.deepStrictEqual([c.same, c.move, c.common, c.hint], [false, z, null, [5, 0, 0, 0]]); // zamiana ról: ta sama decyzja
  // podpowiedzi w przeciwne strony: żadnej
  c = M.agree(two({ move: z, hint: [5, 0, 0, 10] }, { move: z, hint: [-5, 0, 0, 5] }, () => z)); assert.deepStrictEqual(c.hint, [0, 0, 0, 5]);
});
t('najpierw wspólne siodło, a kierownica liczona przy nim: ruch siodła tylko z jednego przebiegu nie wygrywa', () => { // klatki z filmu 7 jako MTB (23.12)
  const z = [0, 0, 0, 0], barAt = f => [0, 0, 0, f[0] || f[1] ? 0 : 33], a = { move: [0, 0, 0, 33], hint: null, barAt }, b = { move: [8, -30, 0, 0], hint: null, barAt };
  for (const [p, q] of [[a, b], [b, a]]) { const c = M.agree(two(p, q, () => z)); assert.deepStrictEqual([c.same, c.move], [false, [0, 0, 0, 33]]); }
});
t('wynik nie zależy od tego, który przebieg jest filmem, a który odbiciem', () => {
  let r = 7; const rnd = k => { r = r * 16807 % 2147483647; return Math.floor(r / 2147483647 * k); }, v = () => [0, 1, 2, 3].map(() => rnd(3) ? 0 : (rnd(2) ? 1 : -1) * (5 + rnd(30)));
  for (let i = 0; i < 400; i++) {
    const c0 = v(), c1 = v(), mk = c => ({ move: v(), hint: rnd(2) ? v() : null, cost: x => x.reduce((s, q, j) => s + Math.abs(q - c[j]), 0) / 9 }), A = mk(c0), B = mk(c1), h = (f, q) => q === A ? A.hint : B.hint;
    const p = M.agree(two(A, B, h)), q = M.agree(two(B, A, h)); assert.deepStrictEqual([p.same, p.move, p.hint.map(x => x + 0)], [q.same, q.move, q.hint.map(x => x + 0)], JSON.stringify([A, B]));
  }
});

// ── film: kilka chwytów, każdy z przedziałami czasu ──
const pos = (kind, name, spans, m) => ({ kind, name, n: 10, spans, m: Object.fromEntries(Object.entries(Object.assign({ kneeBottom: 36.5, kneeTop: 110, hipTop: 64, torso: 42, shoulderWrist: 88, elbow: 121, kops: -43 }, m)).map(([k, v]) => [k, { v }])) });
const film = (a, b) => ({ positions: [pos('hoods', 'Klamki', [[0, 18]], a), pos('drops', 'Dolny chwyt', [[20, 31]], b)] });
t('film i jego odbicie: różnica w granicy powtarzalności przechodzi, a największa jest podana z nazwą', () => {
  let c = M.compare(film(), film()); assert(c.ok); assert.strictEqual(c.deg.d, 0); assert.deepStrictEqual(c.problems, []);
  c = M.compare(film(), film({ kneeBottom: 38.2, kops: -36 })); assert(c.ok); assert.deepStrictEqual([c.deg.d, c.deg.id, c.deg.at, c.mm.d], [1.7, 'kneeBottom', 'Klamki', 7]);
  c = M.compare(film({ kneeBottom: 34.5 }), film({ kneeBottom: 38.7 })); assert(!c.ok); assert(/kolano na dole \(Klamki\): 34,5° i 38,7°/.test(c.problems[0])); // film 7 przed poprawką
  assert(!M.compare(film(), film({ kops: -43 + M.TOL.mm + 1 })).ok, 'kolano nad pedałem liczy się w milimetrach');
  c = M.compare(film(), film({ elbow: 130 })); assert(c.ok, 'łokieć jest tylko do wglądu'); assert.strictEqual(c.rows[0].m.elbow.d, 9);
});
t('film: chwyty porównuję po czasie, nie po kolejności; chwyt tylko w jednym przebiegu to niezgodność', () => {
  const a = film(), b = film(); b.positions.reverse(); assert(M.compare(a, b).ok); b.positions.shift();
  assert(/Dolny chwyt.*tylko na filmie/.test(M.compare(a, b).problems.join())); assert(/Dolny chwyt.*tylko w odbiciu/.test(M.compare(b, a).problems.join()));
});

const Q = { kneeBottom: [30, 40], kneeTop: [null, 112], hipTop: [55, 65], torso: [40, 50], shoulderWrist: [80, 90], elbow: [140, 160] };
const seg = v => ({ q: id => Q[id] && v[id] != null ? { range: Q[id], unit: '°' } : null, value: id => v[id] != null ? v[id] : null, level: (id, x) => ({ ok: 'ok', edge: 'warn', out: 'bad' })[F.zoneOf(x, Q[id], '°')] });
t('zatrzymania: najpierw czerwone po kolei od najważniejszego, potem żółte razem z tego samego miejsca obrotu; w normie żadnego', () => {
  const s = R.stops(seg({ kneeBottom: 29, kneeTop: 105, hipTop: 75, torso: 54, shoulderWrist: 79, elbow: 123 })).map(q => q.level + ' ' + q.at + ' ' + q.ids.join('+'));
  assert.deepStrictEqual(s, ['bad top hipTop', 'bad bottom torso', 'bad bottom elbow', 'warn bottom kneeBottom+shoulderWrist']);
  assert.deepStrictEqual(R.stops(seg({ kneeBottom: 35, kneeTop: 105, hipTop: 60, torso: 45, shoulderWrist: 85, elbow: 150 })), []); assert.deepStrictEqual(R.STOP, { warn: 3, bad: 7 });
});
t('rada przy czerwonym kącie: ruch tylko wtedy, gdy widać poprawę; łokieć nigdy nie rusza roweru', () => {
  const q = o => R.tip(Object.assign({ v: 114.3, range: [null, 112], unit: '°', saddle: '30 mm do tyłu', bar: '', known: true, id: 'kneeTop' }, o));
  assert.deepStrictEqual(q({ after: 113.7 }), ['Zmiana tego nie poprawi.', 'O wysokości siodła decyduje kolano na dole.']); // „114° → 114°”
  assert.deepStrictEqual(q({ v: 118, saddle: '28 mm w górę', after: 113 }), ['Siodło 28 mm w górę.', 'Po zmianie 113°.']);
  assert.deepStrictEqual(q({ id: 'torso', v: 35, range: [40, 50], saddle: '', bar: '14 mm w górę', after: 37 }), ['Kierownica 14 mm w górę.', 'Po zmianie 37°.']);
  assert.deepStrictEqual(q({ id: 'torso', v: 55, range: [35, 50], saddle: '', bar: '', near: true }), ['Na granicy normy.', 'Sprawdź filmem, zanim ruszysz kierownicę.']); assert.strictEqual(q({ v: 118, saddle: '28 mm w górę', after: 113, near: true })[0], 'Siodło 28 mm w górę.', 'granica kierownicy nie dotyczy nogi');
  assert.deepStrictEqual(q({ id: 'elbow', v: 123, range: [140, 160], saddle: '', bar: '' })[0], 'Kierownica zostaje.'); assert(/^Ugnij łokcie/.test(q({ id: 'elbow', v: 166, range: [140, 160] })[0]));
});

t('rada na obrazie „po zmianach” i przy zapasie rąk podaje prawdziwy powód (24.12)', () => {
  const q = o => R.tip(Object.assign({ unit: '°', saddle: '', bar: '80 mm w górę', known: true }, o)), sw = { id: 'shoulderWrist', v: 73, range: [80, 90], after: 72 };
  assert.deepStrictEqual(q({ id: 'kneeBottom', v: 54, range: [30, 40], mean: 54, final: true }), ['Tyle na jeden raz.', 'Resztę pokaże następny film.']); // zapowiedź jest ostrożna, ważniejszego kąta nie ma
  assert.strictEqual(q({ id: 'kneeBottom', v: 43, range: [30, 40], mean: 38, final: true })[0], 'Tak zostaje.');
  { const to = { id: 'torso', v: 68, range: [50, 65], final: true }; assert.strictEqual(q(Object.assign({ limit: true }, to))[1], 'Resztę pokaże następny film.'); assert.strictEqual(q(to)[1], 'Dalszy ruch zepsułby ważniejsze kąty.'); } // kierownica na granicy modelu
  assert.deepStrictEqual(q(Object.assign({ reach: true }, sw)), ['Zmiana tego nie poprawi.', 'Dalej do przodu łokcie byłyby prawie proste.']);
  assert.deepStrictEqual(q(Object.assign({ reach: true, final: true }, sw)), ['Tyle da się zrobić.', 'Dalej do przodu łokcie byłyby prawie proste.']);
  assert.deepStrictEqual(q(Object.assign({ reach: true }, sw, { bar: '' })), ['Kierownica zostaje.', 'Dalej do przodu łokcie byłyby prawie proste.']);
  assert.deepStrictEqual(q(Object.assign({ reach: true }, sw, { bar: '9 mm do przodu', after: 77 })), ['Kierownica 9 mm do przodu.', 'Po zmianie 77°.']); assert.strictEqual(q(sw)[1], 'Poprawka zepsułaby ważniejsze kąty.');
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
