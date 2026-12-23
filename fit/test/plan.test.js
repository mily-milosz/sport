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
const knee = (v0, o) => Object.assign({ id: 'kneeBottom', leg: true, lead: true, lo: 33, hi: 43, v0, db: 2, w: 3 }, o), torso = (v0, o) => Object.assign({ id: 'torso', leg: false, lead: true, lo: 40, hi: 50, v0, db: 2, w: 1.5 }, o);
const value = (q, x) => q.id === 'kneeBottom' ? q.v0 - 0.45 * x[0] : q.v0 + 0.1 * x[3], solve = (terms, o) => P.solve(Object.assign({ terms, value, lock: [false, true, false, false], hold: false }, o));
t('w normie i w martwej strefie nic się nie rusza, ale jest podpowiedź do środka; poza nią ruch idzie od razu do środka', () => {
  let r = solve([knee(38), torso(45)]); assert.deepStrictEqual([r.move, r.hint], [[0, 0, 0, 0], null]);
  r = solve([knee(34), torso(45)]); assert.deepStrictEqual(r.move, [0, 0, 0, 0]); assert.deepStrictEqual(r.hint, [-10, 0, 0, 0]); assert.strictEqual(r.gains.saddle[0].after, 38.5);
  r = solve([knee(32), torso(45)]); assert.deepStrictEqual(r.move, [0, 0, 0, 0]); assert.strictEqual(r.hint[0] < 0, true); // 1° poza normą, w martwej strefie
  r = solve([knee(50), torso(45)]); assert(Math.abs(50 - 0.45 * r.move[0] - 38) < 1, JSON.stringify(r.move)); assert.strictEqual(r.hint, null);
});
t('tułów rusza tylko kierownicę, a kolano tylko siodło', () => {
  const r = solve([knee(38), torso(37)]); assert.strictEqual(r.move[0], 0); assert(r.move[3] >= 20, JSON.stringify(r.move));
  const q = solve([knee(50), torso(45)]); assert(q.move[0] > 0 && !q.move[2] && !q.move[3]);
});
t('ruch poniżej 5 mm to „zostaw”, a zablokowana oś stoi', () => {
  assert.deepStrictEqual(solve([knee(45.2, { w: 1, hi: 43, pull: false })]).move, [0, 0, 0, 0]);
  assert.deepStrictEqual(solve([knee(55)], { lock: [true, true, true, true] }).move, [0, 0, 0, 0]);
});
t('ruch narzucony z zewnątrz zostaje dokładnie taki, a podpowiedź potwierdzona w obu przebiegach nie rośnie', () => {
  assert.deepStrictEqual(solve([knee(50), torso(45)], { force: [14, 0, 0, 0] }).move, [14, 0, 0, 0]);
  assert.deepStrictEqual(solve([knee(34), torso(45)], { confirmed: [-5, 0, 0, 0] }).hint, [-5, 0, 0, 0]); assert.strictEqual(solve([knee(34), torso(45)], { confirmed: [0, 0, 0, 0] }).hint, null);
});

// ── film ── wynik analyze.js złożony z kolarza o znanych wymiarach (mm; suport w środku, x do przodu, y w górę), widzianego z lewej albo z prawej
function film(o = {}) {
  const crank = 172.5, k = 0.4, cx = 500, cy = 600, f = o.left ? -1 : 1, L = Object.assign({ thigh: 420, shank: 430, torso: 480, arm: 300, fore: 270, kneeBottom: 38, elbow: 150 }, o), off = { x: -70, y: 100 }, st = F.STYLES[o.style || 'endurance'], rad = Math.PI / 180;
  const two = (A, C, a, b, up) => { const D = F.dist(A, C), q = (a * a - b * b + D * D) / (2 * D), h = Math.sqrt(Math.max(0, a * a - q * q)), u = { x: (C.x - A.x) / D, y: (C.y - A.y) / D }, m = { x: A.x + q * u.x, y: A.y + q * u.y }, p = [{ x: m.x - h * u.y, y: m.y + h * u.x }, { x: m.x + h * u.y, y: m.y - h * u.x }]; return up(p[0]) > up(p[1]) ? p[0] : p[1]; };
  // biodro na rurze 73,5° tam, gdzie kolano na dole ma zadany kąt
  const A6 = { x: off.x, y: -crank + off.y }, reach = Math.sqrt(L.thigh ** 2 + L.shank ** 2 - 2 * L.thigh * L.shank * Math.cos((180 - L.kneeBottom) * rad)), d = { x: -Math.cos(73.5 * rad), y: Math.sin(73.5 * rad) }; let lo = 300, hi = 1000; for (let i = 0; i < 60; i++) { const s = (lo + hi) / 2; if (F.dist({ x: d.x * s, y: d.y * s }, A6) < reach) lo = s; else hi = s; }
  const hip = { x: d.x * lo, y: d.y * lo }, px = q => ({ x: cx + f * q.x * k, y: cy - q.y * k }), files = [], positions = [];
  for (const [i, p] of (o.grips || [{ kind: 'hoods', torso: o.torsoAt || 45 }]).entries()) {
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
  const [R, K] = film({ kneeBottom: 52 }), S = SM.decide(R, K); assert(S.move.su > 20 && !S.move.bf && !S.move.bu, JSON.stringify(S.move)); assert(Math.abs(S.mean.after.kneeBottom - 38) < 2.5, JSON.stringify(S.mean)); assert(/^\d+ mm w górę/.test(S.verdict[0].text));
});
t('film: kolano na brzegu normy — siodło zostaje, a podpowiedź prowadzi do środka', () => {
  const [R, K] = film({ kneeBottom: 34 }), S = SM.decide(R, K); assert.deepStrictEqual(list(S)[0], [0, 0, 0, 0]); assert(S.hint && S.hint.move.su < 0 && S.verdict[0].plus, JSON.stringify(S.hint)); assert(S.mean.end.kneeBottom > 36.5);
});
t('film: ustawienie podane przez człowieka liczy się bez poprawek i bez podpowiedzi', () => {
  const [R, K] = film({ kneeBottom: 34 }), S = SM.decide(R, K, { given: [-8, 0, 0, 10] }); assert.deepStrictEqual(list(S), [[-8, 0, 0, 10], [0, 0, 0, 0]]); assert(S.given && !S.hint && S.mean.after.kneeBottom > 36);
});
t('film: lemondka obok zwykłej kierownicy ma własne podłokietniki i nie rusza kierownicy; sama lemondka — podłokietniki', () => {
  const tt = F.STYLES.tt, r = { torso: tt.torso, hipTop: [tt.hipMin, null], elbow: tt.elbow }, g = [{ kind: 'hoods', torso: 45 }, { kind: 'clip', torso: 35, elbow: 95, sw: 70, ranges: r }];
  const [R, K] = film({ grips: g }), S = SM.decide(R, K); assert(!S.move.bf && !S.move.bu, JSON.stringify(S.move)); assert.strictEqual(S.verdict[1].label, 'Kierownica');
  const [R2, K2] = film({ grips: g.slice(1) }), S2 = SM.decide(R2, K2); assert.strictEqual(S2.verdict[1].label, 'Podłokietniki'); assert(S2.move.bu < 0 || S2.move.bf > 0, JSON.stringify(S2.move));
});
console.log(`\n${n} testów OK`);
