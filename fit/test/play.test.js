// Przymiarka strzałkami: ludzik na rowerze (doll.js), sylwetka po ruchu i zdania (play.js) oraz strona z wynikiem filmu (skill bikefit-film: dotyk.js, rachunek z simulate.js).
const assert = require('assert'), vm = require('vm'), path = require('path'), F = require('../js/geom.js'), FP = require('../js/plan.js'), D = require('../js/doll.js'), PL = require('../js/play.js');
const SK = '../../.claude/skills/bikefit-film/scripts/', SM = require(SK + 'simulate.js'), T = require(SK + 'dotyk.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); }, near = (a, b, tol, m) => assert(Math.abs(a - b) <= tol, `${m || ''} ${a} zamiast ${b} (±${tol})`), DEG = 180 / Math.PI;
const STYLE = { road: 'endurance', mtb: 'mtb', tri: 'tt' }, BODY = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe', 'bb', 'pedal'], px = p => ({ x: 1000 + p.x, y: 1600 - p.y }), pts = o => Object.fromEntries(Object.entries(o).filter(([, p]) => p && p.x != null).map(([k, p]) => [k, px(p)]));
const shots = q => [180, 90, 0, 270].map(d => { const P = q.at(d); return { kind: 'side', phase: 'auto', pts: Object.assign(pts(q.bike), pts(Object.fromEntries(BODY.map(k => [k, P[k]])))) }; }), analyze = (q, style) => F.analyze(shots(q), { style, crank: q.C, dynamic: true });
const angles = P => ({ torso: Math.atan2(P.hip.y - P.shoulder.y, P.shoulder.x - P.hip.x) * DEG, elbow: F.angle(P.shoulder, P.elbow, P.wrist), shoulderWrist: F.angle(P.hip, P.shoulder, P.wrist) }), pose = q => d => { const P = q.at(d), o = pts(P); o.flex = P.flex; return o; };

t('ludzik: strona czyta z jego „zdjęć” te same kąty, które pokazuje (każdy rower, także rozregulowany)', () => {
  for (const [kind, o] of [['road', {}], ['road', { x: [-35, 0, 0, 0] }], ['road', { x: [0, 0, 40, -60] }], ['mtb', {}], ['tri', {}], ['road', { height: 1600, x: [-60, 0, 0, 0] }]]) {
    const q = D.doll(Object.assign({ kind }, o)), by = {}; for (const m of analyze(q, STYLE[kind]).metrics) if (!(m.id in by)) by[m.id] = m.value;
    for (const id of ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulderWrist', 'shoulder', 'elbow']) if (by[id] != null) near(by[id], q.v[id], 1, `${kind} ${JSON.stringify(o)} ${id}`); near(by.kops, q.v.kops, 4, kind + ' kops');
  }
});
t('ludzik: 10 mm siodła to 3° kolana i 1° tułowia, jak na filmach właściciela; za wysoko — noga nie sięga, za daleko — ręce się prostują', () => {
  const v = x => D.doll({ kind: 'road', x }), a = v([0, 0, 0, 0]).v, b = v([10, 0, 0, 0]).v; near(b.kneeBottom - a.kneeBottom, -3, 0.5); near(b.torso - a.torso, -1, 0.4); near(b.elbow, a.elbow, 0.01);
  assert(!v([0, 0, 0, 0]).over && v([160, 0, 0, 0]).over, 'noga nie sięga pedału'); assert(D.doll({ kind: 'road', height: 1500, x: [0, 60, 90, -130], elbow: 130 }).v.elbow > 131, 'ręce prostują się, gdy kierownica jest za daleko');
  const up = v([0, 0, 0, 40]).v, fwd = v([0, 0, 40, 0]).v; assert(up.torso > a.torso + 2 && fwd.torso < a.torso - 1 && fwd.shoulderWrist > a.shoulderWrist + 2, JSON.stringify([up, fwd]));
});
t('„Ustaw dobrze” daje kąty w normie przy każdym wzroście, rowerze i stylu', () => {
  for (const [cat, style] of [['road', 'endurance'], ['road', 'race'], ['road', 'tt'], ['mtb', 'mtb'], ['mtb', 'xc'], ['trainer', 'endurance'], ['trainer', 'tt']]) for (let h = 1500; h <= 2000; h += 50) {
    const s = D.source(() => ({ cat, style, crank: 172.5 })), r = s.presets()[0].act({ x: s.x0, e: s.e0, h }), G = s.solve({ x: r.x, e: r.e, h }); assert(!G.over); assert(PL.verdictOf(s, G).html.startsWith('<b>Wszystko w normie.</b>'), `${cat} ${style} ${h}: ${PL.verdictOf(s, G).html}`);
  }
});
t('„Rozreguluj” zawsze psuje co najmniej jeden kąt, a noga dalej sięga pedału', () => {
  for (let i = 0; i < 12; i++) { const s = D.source(() => ({ cat: 'road', style: 'endurance', crank: 172.5 })); s.solve({ x: s.x0, e: s.e0, h: 1750 }); const r = s.presets()[1].act({ x: s.x0, e: s.e0, h: 1750 }), G = s.solve({ x: r.x, e: 155, h: 1750 }); assert(!G.over); assert.strictEqual(PL.verdictOf(s, G).level, 'bad', JSON.stringify(r.x)); assert.deepStrictEqual(s.zero, r.x); }
});
t('sylwetka po ruchu: bez ruchu te same punkty, z ruchem te same długości odcinków, biodro i dłoń dokładnie tam, gdzie siodło i kierownica', () => {
  const q = D.doll({ kind: 'road' }), seg = [['hip', 'knee'], ['knee', 'ankle'], ['hip', 'shoulder'], ['shoulder', 'elbow'], ['elbow', 'wrist'], ['ankle', 'heel'], ['ankle', 'toe']];
  for (const d of [0, 75, 180, 300]) { const P = pose(q)(d), A = PL.shift(P, { dH: { x: 0, y: 0 }, dW: { x: 0, y: 0 }, e: null, fc: 1, turn: 0 }); for (const k of BODY) near(F.dist(A[k], P[k]), 0, 1e-3, k);
    const m = { dH: { x: -5, y: -12 }, dW: { x: 14, y: 20 }, e: 150, fc: 1, turn: 4 }, B = PL.shift(P, m); for (const [a, b] of seg) near(F.dist(B[a], B[b]), F.dist(P[a], P[b]), 1e-3, a + '–' + b); near(B.hip.x - P.hip.x, -5, 1e-9); near(B.wrist.y - P.wrist.y, 20, 1e-9); near(angles(B).elbow, 150, 0.01); assert(!B.over); }
  assert(PL.shift(pose(q)(180), { dH: { x: 0, y: -140 }, dW: { x: 0, y: 0 }, e: null, fc: 1, turn: 0 }).over, 'noga nie sięga');
});
t('strzałki na zdjęciach: kąty po ruchu z rachunku werdyktu, „rada strony” daje dokładnie jej kąty „po zmianie”, a narysowane kolano zmienia się o tyle samo co liczba', () => {
  const q = D.doll({ kind: 'road', x: [-45, 0, -10, -70] }), R = analyze(q, 'endurance'), P = R.plan, by = {}, v0 = {}; for (const m of R.metrics) if (m.value != null && m.range && !(m.id in by)) { by[m.id] = m; v0[m.id] = m.value; } assert(P.move.su > 15, JSON.stringify(P.move));
  const s = PL.person({ facing: 1, crank: { x: 1000, y: 1600, r: 172.5 }, mm: 1, at: pose(q), bike: pts(q.bike), seat: P.seat, values: (x, e) => Object.assign({}, v0, P.moveTo(x, e)), q: id => by[id] ? { range: by[id].range, unit: by[id].unit, db: by[id].db } : null, level: (id, v) => { const z = F.zoneOf(v, by[id].range, by[id].unit, by[id].db); return z === 'ok' ? 'ok' : z === 'edge' ? 'warn' : 'bad'; } });
  const zero = s.solve({ x: [0, 0, 0, 0], e: null }); assert(!zero.moved); assert.deepStrictEqual(zero.v, v0); const G = s.solve({ x: [P.move.su, P.move.sb, P.move.bf, P.move.bu], e: null }); for (const id in P.after) if (v0[id] != null) near(G.v[id], P.after[id], 0.05, id);
  near(G.at(180).flex - s.at(180).flex, G.v.kneeBottom - v0.kneeBottom, 0.1, 'kolano na rysunku'); near(angles(G.at(90)).torso, G.v.torso, 1.5, 'tułów na rysunku'); near(G.bike.saddleBack.y - s.bike.saddleBack.y, -P.seat.y * P.move.su, 1e-6);
});
t('sylwetka z samych liczb innego filmu: biodro, dłoń, tułów, bark do nadgarstka i łokieć dokładnie z tych liczb', () => {
  const now = D.doll({ kind: 'road' }), was = D.doll({ kind: 'road', x: [-20, 5, 25, -50], elbow: 125 }), W = pose(was)(180), at = PL.recall(pose(now), { hip: W.hip, wrist: W.wrist, v: was.v, v0: now.v, fc: 1 });
  for (const d of [0, 90, 180, 270]) { const P = at(d), a = angles(P); near(F.dist(P.hip, W.hip), 0, 0.01); near(F.dist(P.wrist, W.wrist), 0, 0.01); near(a.torso, was.v.torso, 0.05); near(a.shoulderWrist, was.v.shoulderWrist, 0.05); near(a.elbow, was.v.elbow, 0.05); near(F.dist(P.shoulder, W.shoulder), 0, 0.5, 'bark'); } near(at(180).flex, was.v.kneeBottom, 0.3, 'kolano');
});
t('zdanie pod strzałkami: najpierw to, co na czerwono; tuż za normą spokojnie; w tri mowa o podłokietnikach', () => {
  const range = { kneeBottom: [30, 40], torso: [45, 55], shoulderWrist: [80, 90] }, src = (o = {}) => Object.assign({ q: id => range[id] ? { range: range[id], unit: '°', db: 2 } : null, level: (id, v) => ({ ok: 'ok', edge: 'warn', out: 'bad' })[F.zoneOf(v, range[id], '°', 2)] || 'bad' }, o), say = (v, o) => PL.verdictOf(src(o), { v });
  assert.deepStrictEqual(say({ kneeBottom: 35, torso: 50, shoulderWrist: 85 }), { level: 'ok', html: '<b>Wszystko w normie.</b>' }); assert(/Siodło w dół/.test(PL.verdictOf(src(), { v: {}, over: true }).html));
  let s = say({ kneeBottom: 41, torso: 60, shoulderWrist: 85 }); assert.strictEqual(s.level, 'bad'); assert(/Tułów 60°:.*kierownica w dół.*Poza normą też: kolano na dole/.test(s.html), s.html); s = say({ kneeBottom: 35, torso: 50, shoulderWrist: 78 }, { measured: true }); assert.strictEqual(s.level, 'warn'); assert(/tuż pod normą \(kierownica trochę za blisko\), w granicy dokładności pomiaru/.test(s.html), s.html);
  { const at = e => { const E = e / DEG, u = 300, f = 260, D = Math.sqrt(u * u + f * f - 2 * u * f * Math.cos(E)), a = Math.acos((u * u + D * D - f * f) / (2 * u * D)); return () => ({ shoulder: { x: 0, y: 0 }, elbow: { x: u * Math.cos(a), y: u * Math.sin(a) }, wrist: { x: D, y: 0 } }); }, q = o => Object.assign(src(), { q: id => id === 'elbow' ? { range: [140, 170], unit: '°', db: 2 } : src().q(id) }), v = { kneeBottom: 35, torso: 50, shoulderWrist: 71 };
    assert(/ręce są już prawie proste, więc kierownicy nie odsuwaj/.test(PL.verdictOf(q(), { v, at: at(164) }).html)); assert(/kierownica jest za blisko/.test(PL.verdictOf(q(), { v, at: at(145) }).html)); }
  assert(!/dokładności/.test(say({ kneeBottom: 35, torso: 50, shoulderWrist: 78 }).html)); s = say({ kneeBottom: 35, torso: 50, shoulderWrist: 97 }, { pads: true }); assert(/podłokietniki są za daleko/.test(s.html), s.html);
  assert(/Kolano u góry \(121°\) wystaje ponad normę/.test(PL.verdictOf(Object.assign(src(), { q: id => id === 'kneeTop' ? { range: [null, 115], unit: '°', db: 2 } : src().q(id) }), { v: { kneeBottom: 35, torso: 50, shoulderWrist: 85, kneeTop: 121 } }).html));
});
t('zdanie pod strzałkami: nie radzi strzałki, która już dalej nie idzie; „prawie proste ręce” tylko od 160°; w tri łokieć ustawiają podłokietniki', () => {
  const el = range => ({ q: id => id === 'elbow' ? { range, unit: '°', db: 2 } : null, level: (id, v) => ({ ok: 'ok', edge: 'warn', out: 'bad' })[F.zoneOf(v, range, '°', 2)] || 'bad' }), q = { q: id => id === 'torso' ? { range: [45, 55], unit: '°', db: 2 } : null, level: () => 'bad', lim: [[-40, 40], [-30, 30], [-80, 80], [-80, 80]] };
  assert(/tułów leży za nisko, kierownica w górę\./.test(PL.verdictOf(q, { v: { torso: 38 }, x: [0, 0, 0, 75] }).html)); assert(/tułów leży za nisko, ale to już koniec zakresu strzałek\./.test(PL.verdictOf(q, { v: { torso: 38 }, x: [0, 0, 0, 80] }).html)); assert(/kierownica w dół/.test(PL.verdictOf(q, { v: { torso: 62 }, x: [0, 0, 0, 80] }).html));
  assert(/ręce są prawie proste, ugnij łokcie/.test(PL.verdictOf(el([140, 165]), { v: { elbow: 170 } }).html)); assert(/łokcie są za mało ugięte/.test(PL.verdictOf(el([90, 125]), { v: { elbow: 140 } }).html)); const tri = Object.assign(el([90, 100]), { pads: true });
  assert(/podłokietniki są za daleko/.test(PL.verdictOf(tri, { v: { elbow: 108 } }).html)); assert(/podłokietniki są za blisko/.test(PL.verdictOf(tri, { v: { elbow: 80 } }).html)); assert(/podłokietniki trochę za daleko/.test(PL.verdictOf(tri, { v: { elbow: 101.5 } }).html));
});
t('kafelek: liczba teraz i „było”, gdy się różnią', () => {
  const q = { range: [30, 40], unit: '°', db: 2 }; assert(/36°.*było 40°/.test(PL.gauge('kneeBottom', 36, 40.3, q, 'ok'))); assert(!/było/.test(PL.gauge('kneeBottom', 40, 40.3, q, 'ok'))); assert(!/było/.test(PL.gauge('kneeBottom', 40, null, q, 'ok')));
});

// ── strona z wynikiem filmu ──
const film = (o = {}) => { const q = D.doll({ kind: 'road', x: o.x || [-20, 0, 0, 0] }), P = pose(q)(180); return [{ positions: [{ name: 'Klamki', kind: 'hoods', m: { kneeBottom: { v: q.v.kneeBottom }, elbow: { v: q.v.elbow, range: [140, 170] } } }], settings: { crank: q.C } }, [{ file: '1-hoods-dol.png', crank: { cx: 1000, cy: 1600, r: q.C }, pts: P }], q]; };
t('rachunek po ruchu na stronie filmu: ta sama treść co w simulate.js, uruchomiona tak jak w przeglądarce', () => {
  const [R, K] = film(), here = SM.model(R, K, 0), page = vm.runInNewContext(`(() => { const F = FIT, D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r1 = v => +v.toFixed(1);\n${SM.mid}\n${SM.model}\nreturn model; })()`, { FIT: F, Math })(R, K, 0);
  for (const [x, e] of [[[0, 0, 0, 0], null], [[15, 0, 0, 0], null], [[-10, 5, 20, -30], null], [[0, 0, 0, 0], 135]]) { const a = here.state(x, false, e), b = page.state(x, false, e); for (const id in a) near(b[id], a[id], 1e-9, id); }
  near(here.state([0, 0, 0, 0], false, 135).elbow, 135, 0.01, 'łokieć na życzenie'); near(here.state([10, 0, 0, 0]).kneeBottom - here.base.kneeBottom, -4.6, 0.6, 'sama geometria');
});
t('poprzedni film do porównania: ostatni wcześniejszy z tymi samymi punktami, nigdy ten sam', () => {
  const f = (date, dur, limbs, hip) => ({ date, source: { dur, w: 1920, h: 1080 }, quality: limbs ? { limbs: {} } : {}, positions: [{ kind: 'hoods', hip: { x: hip, y: 770 }, hands: { x: 500, y: 730 }, m: { torso: { v: 45 }, drop: { v: null } } }] }), L = [f('2026-12-20', 10, false, 1), f('2026-12-21', 20, true, 2), f('2026-12-22', 30, false, 3), f('2026-12-23', 40, true, 4)], src = d => ({ dur: d, w: 1920, h: 1080 });
  const a = T.previous(L, src(40.02)); assert.strictEqual(a.date, '21.12'); assert.deepStrictEqual(a.by.hoods, { hip: { x: 2, y: 770 }, hands: { x: 500, y: 730 }, v: { torso: 45 } }); assert.strictEqual(T.previous(L, src(55)).date, '23.12', 'nowego filmu nie ma jeszcze w historii'); assert.strictEqual(T.previous(L.slice(0, 2), src(20)), null);
});
t('strona filmu: jeden plik bez niczego z sieci, skrypty się czytają, a tekst nie wstawi znaczników', () => {
  const h = T.page({ ENG: path.resolve(__dirname, '../js'), title: 'Bike fit · film', meta: 'film 23.12.2026', note: 'uwaga', sum: 'nic nie zmieniaj', verdict: [{ label: 'Siodło', text: 'Zostaw', plus: '15 mm w górę' }, { label: 'Kierownica', text: '10 mm w dół', warn: true }], recs: [{ lead: 'Uwaga', lv: 'info', t: '<img src=x onerror=alert(1)>' }], data: { grips: [], txt: '</script><b>' } });
  assert(!/(src|href)=["']?https?:|url\(["']?(https?:|\.\.)|@import/i.test(h), 'coś z sieci'); assert.strictEqual((h.match(/url\(data:font\/woff2;base64,/g) || []).length, 8); assert(!/<img src=x/.test(h) && /&lt;img src=x/.test(h)); assert(/Można lepiej: 15 mm w górę/.test(h) && /<li class="warn"><b>Kierownica/.test(h));
  const js = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]); assert.strictEqual(js.length, 2); for (const s of js) new vm.Script(s); assert((h.match(/<\/script>/g) || []).length === 2, 'dane nie zamykają skryptu');
});
console.log(n + ' testów OK');
