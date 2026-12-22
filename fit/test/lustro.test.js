// Podwójne sprawdzenie filmu na odbiciu lustrzanym (skill bikefit-film, lustro.js): kiedy dwa przebiegi są zgodne, a kiedy nie.
const assert = require('assert'), { compare, TOL } = require('../../.claude/skills/bikefit-film/scripts/lustro.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const pos = (kind, name, spans, m) => ({ kind, name, n: 10, spans, m: Object.fromEntries(Object.entries(Object.assign({ kneeBottom: 36.5, kneeTop: 110, hipTop: 64, torso: 42, shoulderWrist: 88, elbow: 121, kops: -43 }, m)).map(([k, v]) => [k, { v }])) });
const film = (a, b) => ({ positions: [pos('hoods', 'Klamki', [[0, 18]], a), pos('drops', 'Dolny chwyt', [[20, 31]], b)] });
const sim = (move, text) => ({ best: { move: Object.assign({ saddleUp: 0, saddleBack: 0, barFwd: 0, barUp: 0 }, move), text: text || 'bez zmian' } });

t('te same liczby i ta sama estymacja: zgodne', () => { const c = compare(film(), film(), sim(), sim()); assert(c.ok); assert.strictEqual(c.deg.d, 0); assert.strictEqual(c.decision, true); assert.deepStrictEqual(c.problems, []); });
t('różnica w granicy powtarzalności przechodzi, a największa jest podana z nazwą', () => { const c = compare(film(), film({ kneeBottom: 38.2, kops: -36 }), sim(), sim({ saddleUp: 4 }, 'siodło 4 mm w górę')); assert(c.ok); assert.deepStrictEqual([c.deg.d, c.deg.id, c.deg.at, c.mm.d], [1.7, 'kneeBottom', 'Klamki', 7]); });
t('film 7 przed poprawką (34,5° i 38,7°): nie zgadza się', () => { const c = compare(film({ kneeBottom: 34.5 }), film({ kneeBottom: 38.7 }), sim(), sim()); assert(!c.ok); assert(/kolano na dole \(Klamki\): 34,5° i 38,7°/.test(c.problems[0])); });
t('kolano nad pedałem liczy się w milimetrach', () => { assert(!compare(film(), film({ kops: -43 + TOL.mm + 1 }), sim(), sim()).ok); });
t('inna estymacja przy zgodnych kątach: nie zgadza się', () => { const c = compare(film(), film(), sim(), sim({ saddleUp: -19 }, 'siodło 19 mm w dół')); assert(!c.ok); assert.strictEqual(c.decision, false); assert(/estymacja: film — bez zmian; odbicie — siodło 19 mm w dół/.test(c.problems.join())); });
t('łokieć jest tylko do wglądu — nie psuje zgodności', () => { const c = compare(film(), film({ elbow: 130 }), sim(), sim()); assert(c.ok); assert.strictEqual(c.rows[0].m.elbow.d, 9); });
t('chwyt, który wyszedł tylko w jednym przebiegu: nie zgadza się', () => { const a = film(), b = film(); b.positions.pop(); assert(/Dolny chwyt.*tylko na filmie/.test(compare(a, b, sim(), sim()).problems.join())); assert(/Dolny chwyt.*tylko w odbiciu/.test(compare(b, a, sim(), sim()).problems.join())); });
t('chwyty porównuję po czasie, nie po kolejności', () => { const b = film(); b.positions.reverse(); assert(compare(film(), b, sim(), sim()).ok); });
console.log(`\n${n} testów OK`);
