// Ile przestawić (plan.js): jeden rachunek dla strony i filmu. Tu sam rachunek, słowa i decyzja z filmu (simulate.js w skillu bikefit-film);
// decyzje ze zdjęć sprawdza geom.test.js.
const assert = require('assert'), P = require('../js/plan.js'), F = require('../js/geom.js'), SM = require('../../.claude/skills/bikefit-film/scripts/simulate.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('słowa: zawsze milimetry i kierunek; na rowerze z kołami w nawiasie, czym to ustawić', () => {
  const m = { su: 12, sb: -6, bf: -10, bu: 20 }; assert.strictEqual(P.say('saddle', m), '12 mm w górę, 6 mm do przodu');
  assert.strictEqual(P.say('bar', m), '20 mm w górę, 10 mm do tyłu'); assert.strictEqual(P.say('bar', m, true), '20 mm w górę (podkładki pod mostek), 10 mm do tyłu (krótszy mostek)'); assert.strictEqual(P.say('saddle', { su: 0, sb: 0 }), '');
  assert.strictEqual(P.elbows({ elbowTip: false, move: m }), ''); assert.strictEqual(P.elbows({ elbowTip: true, move: m }), '; łokcie lekko ugnij');
  const z = { su: 0, sb: 0, bf: 0, bu: 0 }; assert(/albo 10 mm do tyłu/.test(P.elbows({ elbowTip: true, move: z }))); assert(!/10 mm/.test(P.elbows({ elbowTip: true, move: z }, true)));
});
// prosty rower: 10 mm siodła w górę prostuje kolano o 4,5°, 10 mm kierownicy w górę podnosi tułów o 1°
const knee = (v0, o) => Object.assign({ id: 'kneeBottom', leg: true, lead: true, lo: 30, hi: 40, v0, db: 2, w: 3 }, o), torso = (v0, o) => Object.assign({ id: 'torso', leg: false, lead: true, lo: 40, hi: 50, v0, db: 2, w: 1.5 }, o);
const value = (q, x) => q.id === 'kneeBottom' ? q.v0 - 0.45 * x[0] : q.v0 + 0.1 * x[3], solve = (terms, o) => P.solve(Object.assign({ terms, value, lock: [false, true, false, false], hold: false }, o));
t('w normie i w martwej strefie nic się nie rusza, ale jest podpowiedź do środka; poza nią ruch idzie od razu do środka', () => {
  let r = solve([knee(35), torso(45)]); assert.deepStrictEqual([r.move, r.hint], [[0, 0, 0, 0], null]);
  r = solve([knee(31), torso(45)]); assert.deepStrictEqual(r.move, [0, 0, 0, 0]); assert.deepStrictEqual(r.hint, [-10, 0, 0, 0]); assert.strictEqual(r.gains.saddle[0].after, 35.5);
  r = solve([knee(29), torso(45)]); assert.deepStrictEqual(r.move, [0, 0, 0, 0]); assert.strictEqual(r.hint[0] < 0, true); // 1° poza normą, w martwej strefie
  r = solve([knee(47), torso(45)]); assert(Math.abs(47 - 0.45 * r.move[0] - 35) < 1, JSON.stringify(r.move)); assert.strictEqual(r.hint, null);
});
t('tułów rusza tylko kierownicę, a kolano tylko siodło', () => {
  const r = solve([knee(35), torso(37)]); assert.strictEqual(r.move[0], 0); assert(r.move[3] >= 20, JSON.stringify(r.move));
  const q = solve([knee(47), torso(45)]); assert(q.move[0] > 0 && !q.move[2] && !q.move[3]);
});
t('kierownica rusza dopiero, gdy kąt jest poza martwą strefą według liczby, którą widać: 37,6° to na pasku 38° na żółto, więc zostaje (24.12)', () => {
  const bar = v0 => solve([knee(35), torso(v0)]).move[3]; assert.strictEqual(bar(37.6), 0); assert(bar(37.4) >= 20, String(bar(37.4))); assert.strictEqual(bar(52.4), 0); assert(bar(52.6) <= -20, String(bar(52.6)));
});
t('side: po stronie, która nie szkodzi, nie ma ani ruchu, ani podpowiedzi; druga działa jak zwykle (24.12)', () => {
  const hip = v0 => ({ id: 'hipTop', leg: false, lead: true, lo: 63, hi: 73, side: 1, v0, db: 2, w: 1 }), low = v0 => torso(v0, { lo: 15, hi: 25, side: -1 }), bar = ts => { const r = solve([knee(35)].concat(ts)); return [r.move[3], r.hint ? r.hint[3] : 0]; };
  assert.deepStrictEqual(bar([hip(90)]), [0, 0]); assert.deepStrictEqual(bar([hip(69)]), [0, 0]); assert(bar([hip(57)])[0] >= 55); assert(bar([hip(64)])[1] > 0);
  assert.deepStrictEqual(bar([low(5)]), [0, 0]); assert.deepStrictEqual(bar([low(16)]), [0, 0]); assert(bar([low(33)])[0] <= -75); assert(bar([low(25)])[1] < 0);
});
t('tri: przy siodle jak na szosie rachunek kończy przy tułowiu ok. 25°, przy siodle z przodu ok. 20° (24.12)', () => {
  const S = F.STYLES.tt, T = (id, r, v0) => ({ id, leg: false, lead: true, lo: r[0], hi: r[1], side: r[2] || 0, v0, db: 2, w: F.weightOf(id, S) }), end = (v, drop) => { let x = v; for (let i = 0; i < 4; i++) { const r = solve([knee(35), T('torso', S.torso, x), T('hipTop', S.hip, x + drop)]); x += 0.1 * (r.move[3] + (r.hint ? r.hint[3] : 0)); } return x; };
  for (const v of [18, 24, 31, 36]) { assert(end(v, 16) >= 23 && end(v, 16) <= 27, `${v} ${end(v, 16)}`); assert(end(v, 26) >= 17.5 && end(v, 26) <= 22.5, `${v} ${end(v, 26)}`); }
});
t('ruch poniżej 5 mm to „zostaw”, a zablokowana oś stoi', () => {
  assert.deepStrictEqual(solve([knee(42.2, { w: 1, hi: 40, pull: false })]).move, [0, 0, 0, 0]);
  assert.deepStrictEqual(solve([knee(52)], { lock: [true, true, true, true] }).move, [0, 0, 0, 0]);
});
t('ruch narzucony z zewnątrz zostaje dokładnie taki, a podpowiedź potwierdzona w obu przebiegach nie rośnie', () => {
  assert.deepStrictEqual(solve([knee(47), torso(45)], { force: [14, 0, 0, 0] }).move, [14, 0, 0, 0]);
  assert.deepStrictEqual(solve([knee(31), torso(45)], { confirmed: [-5, 0, 0, 0] }).hint, [-5, 0, 0, 0]); assert.strictEqual(solve([knee(31), torso(45)], { confirmed: [0, 0, 0, 0] }).hint, null);
});

t('zapas rąk: kierownica do przodu najwyżej tyle, zapas poniżej 5 mm to „nie do przodu”, a powód zostaje także przy ruchu ustalonym w lustrze (24.12)', () => {
  const sw = { id: 'shoulderWrist', leg: false, lead: true, lo: 80, hi: 90, v0: 72, db: 2, w: 1 }, val = (q, x) => q.id === 'shoulderWrist' ? q.v0 + 0.14 * x[2] : value(q, x), run = (reach, o) => P.solve(Object.assign({ terms: [knee(35), torso(45), sw], value: val, lock: [false, true, false, false], hold: false, reach }, o));
  const free = run(null); assert(free.move[2] > 40 && !free.atReach, JSON.stringify(free.move));
  for (const [reach, bf] of [[20.7, 20], [9.4, 9], [5, 5], [4.9, 0], [0, 0]]) { const r = run(reach); assert.strictEqual(r.move[2], bf, JSON.stringify([reach, r.move])); assert(r.atReach, String(reach)); assert(!r.hint || r.move[2] + r.hint[2] <= reach); }
  const forced = run(9.4, { force: [0, 0, 8, 0] }); assert.deepStrictEqual(forced.move, [0, 0, 8, 0]); assert(forced.atReach, 'powód nie znika, gdy ruch jest wspólny dla filmu i odbicia'); assert(!run(90, { force: [0, 0, 8, 0] }).atReach);
});
t('po ucięciu na zapasie rąk wysokość kierownicy ustala tułów, tak jak przy prawie prostych rękach: bark do nadgarstka jej nie ciągnie, a tułów poza normą nie zostaje (24.12)', () => {
  const val = (q, x) => q.id === 'kneeBottom' ? q.v0 - 0.45 * x[0] : q.id === 'torso' ? q.v0 + 0.1 * x[3] - 0.08 * x[2] : q.v0 + 0.14 * x[2] - 0.03 * x[3], sw = v0 => ({ id: 'shoulderWrist', leg: false, lead: true, lo: 80, hi: 90, v0, db: 2, w: 1 });
  const run = (tu, reach, hold) => P.solve({ terms: [knee(35), torso(tu), sw(72)], value: val, lock: [false, true, false, false], hold: !!hold, reach }).move, all = (tu, v) => assert.deepStrictEqual([run(tu, 17)[3], run(tu, 3)[3], run(tu, 0, true)[3]].map(m => Math.round(m / 20)), [v, v, v], JSON.stringify([tu, run(tu, 17), run(tu, 3), run(tu, 0, true)]));
  all(45, 0); all(39, 0); assert.deepStrictEqual(run(39, 17), [0, 0, 17, 0]); // tułów w normie albo w martwej strefie: wysokość stoi, było 44 mm w górę
  all(35, 3); assert(run(36, 3)[3] <= 45, 'było 80 mm w górę'); assert.deepStrictEqual(run(36, 3), run(36, 0, true)); // za nisko: do normy, nie do granicy modelu
  for (const tu of [53, 55, 57]) { const m = run(tu, 3), h = run(tu, 0, true); assert(m[3] <= -30, JSON.stringify([tu, m])); assert(Math.abs(m[3] - h[3]) <= 2, JSON.stringify([tu, m, h])); } // za wysoko: było „zostaw”
});

// ── film ── wynik analyze.js złożony z kolarza o znanych wymiarach (mm; suport w środku, x do przodu, y w górę), widzianego z lewej albo z prawej
function film(o = {}) {
  const crank = 172.5, k = 0.4, cx = 500, cy = 600, f = o.left ? -1 : 1, L = Object.assign({ thigh: 420, shank: 430, torso: 480, arm: 300, fore: 270, kneeBottom: 35, elbow: 150 }, o), off = { x: -70, y: 100 }, st = F.STYLES[o.style || 'endurance'], rad = Math.PI / 180;
  const two = (A, C, a, b, up) => { const D = F.dist(A, C), q = (a * a - b * b + D * D) / (2 * D), h = Math.sqrt(Math.max(0, a * a - q * q)), u = { x: (C.x - A.x) / D, y: (C.y - A.y) / D }, m = { x: A.x + q * u.x, y: A.y + q * u.y }, p = [{ x: m.x - h * u.y, y: m.y + h * u.x }, { x: m.x + h * u.y, y: m.y - h * u.x }]; return up(p[0]) > up(p[1]) ? p[0] : p[1]; };
  // biodro na rurze 73,5° tam, gdzie kolano na dole ma zadany kąt
  const A6 = { x: off.x, y: -crank + off.y }, reach = Math.sqrt(L.thigh ** 2 + L.shank ** 2 - 2 * L.thigh * L.shank * Math.cos((180 - L.kneeBottom) * rad)), d = { x: -Math.cos(73.5 * rad), y: Math.sin(73.5 * rad) }; let lo = 300, hi = 1000; for (let i = 0; i < 60; i++) { const s = (lo + hi) / 2; if (F.dist({ x: d.x * s, y: d.y * s }, A6) < reach) lo = s; else hi = s; }
  const hip = { x: d.x * lo, y: d.y * lo }, px = q => ({ x: cx + f * q.x * k, y: cy - q.y * k }), files = [], positions = [];
  for (const [i, p] of (o.grips || [{ kind: 'hoods', torso: o.torsoAt || 50 }]).entries()) {
    const S = { x: hip.x + L.torso * Math.cos(p.torso * rad), y: hip.y + L.torso * Math.sin(p.torso * rad) }, D = Math.sqrt(L.arm ** 2 + L.fore ** 2 - 2 * L.arm * L.fore * Math.cos((p.elbow || L.elbow) * rad)), sw = (p.sw || 85) * rad, bh = Math.atan2(hip.y - S.y, hip.x - S.x), W = { x: S.x + D * Math.cos(bh + sw), y: S.y + D * Math.sin(bh + sw) }, E = two(S, W, L.arm, L.fore, q => -q.y);
    const K = two(hip, A6, L.thigh, L.shank, q => q.x), leg = a => { const A = { x: crank * Math.sin(a * rad) + off.x, y: crank * Math.cos(a * rad) + off.y }; return { A, K: two(hip, A, L.thigh, L.shank, q => q.x) }; }; let top = { v: -1 }; for (let a = 0; a < 360; a += 2) { const q = leg(a), v = 180 - F.angle(hip, q.K, q.A); if (v > top.v) top = { v, K: q.K }; }
    const R = F.rangesFor({ style: o.style || 'endurance', grip: p.kind === 'clip' ? 'hoods' : p.kind, dynamic: true }), M = { kneeBottom: L.kneeBottom, kneeTop: top.v, hipTop: F.angle(S, hip, top.K), torso: p.torso, shoulderWrist: F.angle(hip, S, W), shoulder: F.angle(hip, S, E), elbow: F.angle(S, E, W), kops: leg(90).K.x - crank };
    positions.push({ kind: p.kind, name: p.name || p.kind, n: 9, spans: [[i * 10, i * 10 + 8]], body: { thigh: L.thigh, shank: L.shank, upperArm: L.arm, forearm: L.fore }, m: Object.fromEntries(Object.entries(M).map(([id, v]) => [id, { v, range: p.ranges && p.ranges[id] || R[id] || null }])) });
    files.push({ file: `${i + 1}-${p.kind}-dol.png`, crank: { cx, cy, r: crank * k }, pts: Object.fromEntries(Object.entries({ hip, shoulder: S, elbow: E, wrist: W, knee: K, ankle: A6 }).map(([a, q]) => [a, px(q)])) });
  }
  return [{ settings: { crank }, quality: { crank: { rms: 0.02 } }, positions }, files, st];
}
const list = S => S.list.map(v => v.map(x => x + 0));
t('film: noga w środku normy — „zostaw”, a kolarz jadący w lewo dostaje to samo co w prawo', () => {
  const [R, K] = film(), S = SM.decide(R, K), [R2, K2] = film({ left: true }), S2 = SM.decide(R2, K2); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0]); assert.strictEqual(S.verdict[0].text, 'zostaw'); assert.deepStrictEqual(list(S), list(S2));
});
t('film: siodło za nisko idzie w górę do środka normy kolana, kierownica zostaje', () => {
  const [R, K] = film({ kneeBottom: 49 }), S = SM.decide(R, K); assert(S.move.su > 20 && !S.move.bf && !S.move.bu, JSON.stringify(S.move)); assert(Math.abs(S.mean.geo.kneeBottom - 35) < 2.5, JSON.stringify(S.mean)); assert(Math.abs(S.mean.after.kneeBottom - (49 + P.RESP.kneeBottom * (S.mean.geo.kneeBottom - 49))) < 0.2, 'zapowiedź: część zmiany z geometrii ' + JSON.stringify(S.mean)); assert(/^\d+ mm w górę/.test(S.verdict[0].text));
});
// Osoby od ok. 150 do 195 cm na korbie 172,5 mm (udo, podudzie, tułów, ramię, przedramię w mm): kolano u góry ma u niższych do 124° i nie może ruszać siodła
const PEOPLE = [[363, 365, 428, 258, 236], [387, 389, 456, 275, 251], [411, 413, 485, 292, 267], [424, 425, 499, 301, 275], [460, 462, 541, 327, 298], [472, 474, 556, 335, 306]].map(([thigh, shank, torso, arm, fore]) => ({ thigh, shank, torso, arm, fore }));
t('film: kolano na dole w normie — siodło zostaje u osoby każdego wzrostu, choć kolano u góry jest ponad 115°', () => {
  let high = 0; for (const p of PEOPLE) for (const kneeBottom of [31, 35, 39]) { const [R, K] = film(Object.assign({ kneeBottom }, p)), S = SM.decide(R, K); if (R.positions[0].m.kneeTop.v > 117.5) high++; assert.deepStrictEqual([S.move.su, S.move.sb], [0, 0], JSON.stringify([p, kneeBottom, R.positions[0].m.kneeTop.v, S.move])); }
  assert(high >= 4, String(high));
});
t('film: siodło za nisko — u osoby każdego wzrostu sama wysokość, do środka normy; kolano nad pedałem jest tylko do wglądu i siodła nie rusza (24.12)', () => {
  for (const p of PEOPLE) { const [R, K] = film(Object.assign({ kneeBottom: 45 }, p)), S = SM.decide(R, K); assert(S.move.su > 10 && !S.move.sb && Math.abs(S.mean.geo.kneeBottom - 35) <= 1.6, JSON.stringify([p, S.move, S.mean.geo])); }
  for (const v of [-120, 45, 90]) { const [R, K] = film(); R.positions[0].m.kops.v = v; const S = SM.decide(R, K); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0], JSON.stringify([v, S.move])); }
});
t('film: „zostaje poza normą” podaje tę samą liczbę co „po zmianie” (24.12)', () => {
  const [R, K] = film({ kneeBottom: 63 }), S = SM.decide(R, K), kb = S.out.find(q => q.id === 'kneeBottom'); assert(S.atLimit[0] && kb, JSON.stringify([S.move, S.out])); assert.strictEqual(kb.value, S.mean.after.kneeBottom);
});
t('film: 2–4° poza normą to granica — ruch jest, ale najpierw drugi film; dalej już bez zastrzeżenia (24.12)', () => {
  for (const [kneeBottom, edge] of [[43, true], [27, true], [46, false], [23, false], [41, false]]) { const [R, K] = film({ kneeBottom }), S = SM.decide(R, K), txt = SM.report(R, S); assert.strictEqual(!!S.border, edge, JSON.stringify([kneeBottom, S.move, S.border])); assert.strictEqual(/NA GRANICY/.test(txt), edge, txt); }
  { const [R, K] = film({ kneeBottom: 35 }), S = SM.decide(R, K); assert(Math.abs(S.per10['siodło 10 mm w górę'].kneeBottom + 2.9) < 0.4, JSON.stringify(S.per10)); }
  { const [R, K] = film({ kneeBottom: 49 }); assert(/65%/.test(SM.report(R, SM.decide(R, K)))); }
});
t('film: kierownica 2–4° poza normą — ruch jest, ale najpierw drugi film; dalej już bez zastrzeżenia, a w normie cisza (24.12, decyzja właściciela)', () => {
  for (const [torso, edge] of [[58, true], [59, true], [42, true], [61, false], [39, false], [57, null], [50, null]]) {
    const [R, K] = film({ grips: [{ kind: 'hoods', torso, sw: 85, elbow: 155 }] }), S = SM.decide(R, K), txt = SM.report(R, S), tag = JSON.stringify([torso, S.move, S.borderBar]);
    assert.strictEqual(!!(S.move.bu || S.move.bf), edge !== null, tag); assert.strictEqual(!!S.borderBar, !!edge, tag); assert.strictEqual(/NA GRANICY: kierownica rusza tylko/.test(txt), !!edge, txt);
  }
  // prawie proste ręce i bark do nadgarstka 6° pod normą: ten kąt ruchu nie wywołuje, więc granica jest ta sama przy łokciu 163° i 167°
  for (const elbow of [163, 167]) { const [R, K] = film({ grips: [{ kind: 'hoods', torso: 58, sw: 74, elbow }] }), S = SM.decide(R, K); assert(S.move.bu < -20 && S.borderBar && S.borderBar.map(q => q.id).join() === 'torso', JSON.stringify([elbow, S.move, S.borderBar])); }
  const [R, K] = film({ grips: [{ kind: 'hoods', torso: 58, sw: 85, elbow: 155 }] }), S = SM.decide(R, K, { given: [0, 0, 0, -20] }); assert(!S.borderBar, 'ustawienie podane przez człowieka nie dostaje zastrzeżenia');
});
t('film: opuszczona pięta to sposób pedałowania — kolano w normie nie rusza siodła (24.12)', () => {
  for (const v of [-12, 34]) { const [R, K] = film({ kneeBottom: 37 }); for (const p of R.positions) p.m.foot = { v, range: [-2, 28] }; const S = SM.decide(R, K); assert.strictEqual(S.move.su, 0, JSON.stringify([v, S.move])); }
});
t('film: kolano na brzegu normy — siodło zostaje, a podpowiedź prowadzi do środka', () => {
  const [R, K] = film({ kneeBottom: 31 }), S = SM.decide(R, K); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0]); assert(S.hint && S.hint.move.su < 0 && S.verdict[0].plus, JSON.stringify(S.hint)); assert(S.mean.end.kneeBottom > 33.5);
});
t('film: ustawienie podane przez człowieka liczy się bez poprawek i bez podpowiedzi', () => {
  const [R, K] = film({ kneeBottom: 31 }), S = SM.decide(R, K, { given: [-8, 0, 0, 10] }); assert.deepStrictEqual(list(S), [[-8, 0, 0, 10], [0, 0, 0, 0]]); assert(S.given && !S.hint && S.mean.after.kneeBottom > 33);
});
t('film: lemondka obok zwykłej kierownicy ma własne podłokietniki i nie rusza kierownicy; sama lemondka — podłokietniki', () => {
  const tt = F.STYLES.tt, r = { torso: tt.torso, hipTop: tt.hip, elbow: tt.elbow }, g = [{ kind: 'hoods', torso: 50 }, { kind: 'clip', torso: 35, elbow: 95, sw: 70, ranges: r }];
  const [R, K] = film({ grips: g }), S = SM.decide(R, K); assert(!S.move.bf && !S.move.bu, JSON.stringify(S.move)); assert.strictEqual(S.verdict[1].label, 'Kierownica');
  const [R2, K2] = film({ grips: g.slice(1) }), S2 = SM.decide(R2, K2); assert.strictEqual(S2.verdict[1].label, 'Podłokietniki'); assert(S2.move.bu < 0 || S2.move.bf > 0, JSON.stringify(S2.move));
});
t('film: aero na klamkach i dolny chwyt nie żądają innej kierownicy, gdy klamki są w normie (24.12: umowne −8° dawało 80 mm w górę)', () => {
  for (const hoods of [47, 50, 53]) { const [R, K] = film({ grips: [{ kind: 'hoods', torso: hoods }, { kind: 'tops', torso: hoods + 5, sw: 66, elbow: 160 }, { kind: 'drops', torso: hoods - 11, sw: 76, elbow: 140 }, { kind: 'aero', torso: hoods - 23, sw: 108, elbow: 90 }] }), S = SM.decide(R, K); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0], JSON.stringify([hoods, S.move, S.out])); }
});
t('rower czasowy: decyduje lemondka, a kierownica bazowa nic nie rusza; podłokietniki tylko w pionie; bez lemondki nie ma oceny kierownicy', () => {
  const tt = F.STYLES.tt, r = { torso: tt.torso, hipTop: tt.hip, elbow: tt.elbow }, base = { kind: 'hoods', torso: 30, elbow: 160 }, clip = torso => ({ kind: 'clip', torso, elbow: 95, sw: 70, ranges: r }), run = grips => { const [R, K] = film({ style: 'tt', grips }); R.settings.style = 'tt'; return SM.decide(R, K); };
  let S = run([base, clip(20)]); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0], JSON.stringify(S.move)); assert.strictEqual(S.verdict[1].label, 'Podłokietniki'); assert.strictEqual(S.lead, 'clip');
  S = run([base, clip(38)]); assert(S.move.bu < -20 && !S.move.bf && !S.move.sb && !S.move.su, JSON.stringify(S.move)); assert.strictEqual(S.after.hoods.torso, S.now.hoods.torso, 'podłokietniki nie ruszają kierownicy bazowej');
  S = run([base]); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0]); assert(/bez oceny/.test(S.verdict[1].text), S.verdict[1].text);
});
t('kamera: skos poszerza martwą strefę, a za duży wstrzymuje decyzję', () => {
  const sl = (ratio, rms = 0.01, axes) => F.camSlack({ ratio, rms, axes }); assert.strictEqual(sl(1), 0); assert.strictEqual(sl(0.985), 0); assert(sl(0.96) > 1 && sl(0.96) < 1.2 && Math.abs(sl(1 / 0.9) - sl(0.9)) < 1e-9); assert(sl(0.99, 0.01, 0.91) > 3 && !sl(0.99, 0.05, null), 'skos z pochyleniem widać tylko po osiach elipsy'); assert.strictEqual(F.camSlack(null), 0);
  const run = (q, o) => { const [R, K] = film(Object.assign({ kneeBottom: 44 }, o)); Object.assign(R.quality, { crank: Object.assign({ rms: 0.02 }, q.crank) }, q.level ? { level: q.level } : {}); return SM.decide(R, K); };
  assert(run({ crank: { ratio: 1 } }).move.su > 10); assert.strictEqual(run({ crank: { ratio: 0.93 } }).move.su, 0, '44° przy dokładności ±5° to jeszcze nie powód'); assert(run({ crank: { ratio: 0.93 } }, { kneeBottom: 52 }).move.su > 20);
  assert.throws(() => run({ crank: { ratio: 0.8 } }), /skośnie/); assert.throws(() => run({ crank: { ratio: 1.25 } }), /skośnie/);
});
console.log(`\n${n} testów OK`);
