// Ironroad · Bike fit — podwójne sprawdzenie w lustrze (czyste funkcje, bez DOM; działa też w Node). Wspólne dla strony (zdjęcia i złożona
// z nich animacja) i dla analizy filmu (lustro.js w skillu bikefit-film): te same tolerancje i to samo porównanie dwóch przebiegów.
// Rower i zawodnik w odbiciu są ci sami, więc kąty i decyzja muszą wyjść takie same; różnica ponad powtarzalność pomiaru to błąd.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FITM = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // deg, mm — powtarzalność pomiaru (martwa strefa), move — najmniejszy ruch, jaki zalecam, anim — kąt kolana w złożonym obrocie.
  // look: dwa spojrzenia modelu pozy na jedno zdjęcie (wprost i w lustrze; do wyniku idzie średnia). Na 46 dobrych zdjęciach i klatkach
  // różniły się najwyżej o 7,5° w kolanie, 6° w biodrze, 2° w tułowiu i 5° w barku; dalej model myli staw — błąd średniej 9–20°.
  const TOL = { deg: 2, mm: 10, move: 5, anim: 4, look: { kneeBottom: 8, kneeTop: 8, hipTop: 8, torso: 4, shoulderWrist: 8 } };
  const MAIN = [['kneeBottom', 'kolano na dole'], ['kneeTop', 'kolano u góry'], ['hipTop', 'biodro u góry'], ['torso', 'tułów'], ['shoulderWrist', 'bark do nadgarstka']]; // z wagą — decydują
  const INFO = [['shoulder', 'bark do łokcia'], ['elbow', 'łokieć'], ['foot', 'stopa na dole'], ['ankleRange', 'praca kostki']]; // tylko do wglądu
  const MOVES = [['saddleUp', 'siodło w górę'], ['saddleBack', 'siodło do tyłu'], ['barFwd', 'kierownica do przodu'], ['barUp', 'kierownica w górę']];
  const N = (x, d = 1) => (+x).toFixed(d).replace('.', ',');

  // A, B: { positions: [{ kind, name, n, spans: [[od, do], …], m: { id: { v } } }] } — film albo zdjęcia i ich odbicia; SA, SB: { best: { move, text } }
  // (estymacja siodła i kierownicy) albo null; tol: { id: stopnie } — inna tolerancja dla kąta (klatki z jazdy na stronie: noga 3°)
  function compare(A, B, SA, SB, tol) {
    const len = s => s.reduce((a, [x, y]) => a + y - x, 0), common = (p, q) => p.spans.reduce((a, [x, y]) => a + q.spans.reduce((b, [u, v]) => b + Math.max(0, Math.min(y, v) - Math.max(x, u)), 0), 0);
    const rows = [], problems = [], bad = [], used = new Set(), one = A.positions.length < 2 && !(A.positions[0] || {}).name; let deg = null, mm = null;
    for (const p of A.positions) {
      const q = B.positions.filter(b => b.kind === p.kind && !used.has(b)).sort((a, b) => common(p, b) - common(p, a))[0];
      if (!q || common(p, q) < 0.5 * Math.min(len(p.spans), len(q.spans))) { problems.push(`chwyt „${p.name}” wyszedł tylko na filmie, w odbiciu nie`); continue; }
      used.add(q); const m = {}, at = one ? '' : ` (${p.name})`;
      for (const [id, name] of MAIN.concat(INFO, [['kops', 'kolano nad pedałem']])) {
        const a = p.m[id] && p.m[id].v, b = q.m[id] && q.m[id].v; if (a == null || b == null) continue;
        const d = b - a, big = Math.abs(d), main = MAIN.some(x => x[0] === id); m[id] = { a: +a.toFixed(1), b: +b.toFixed(1), d: +d.toFixed(1) };
        if (id === 'kops') { if (!mm || big > mm.d) mm = { d: +big.toFixed(1), at: p.name }; if (big > TOL.mm) { bad.push({ id, name, at: p.name, a, b, unit: 'mm' }); problems.push(`${name}${at}: ${N(a, 0)} i ${N(b, 0)} mm`); } }
        else if (main) { if (!deg || big > deg.d) deg = { d: +big.toFixed(1), id, name, at: p.name }; if (big > ((tol && tol[id]) || TOL.deg)) { bad.push({ id, name, at: p.name, a, b, unit: '°' }); problems.push(`${name}${at}: ${N(a)}° i ${N(b)}°`); } }
      }
      rows.push({ kind: p.kind, name: p.name, n: [p.n, q.n], m });
    }
    for (const b of B.positions) if (!used.has(b)) problems.push(`chwyt „${b.name}” wyszedł tylko w odbiciu`);
    const mv = s => s && s.best && s.best.move, a = mv(SA), b = mv(SB); let same = null;
    if (a && b) { same = MOVES.every(([k]) => Math.abs((a[k] || 0) - (b[k] || 0)) <= TOL.move); if (!same) problems.push(`estymacja: film — ${SA.best.text}; odbicie — ${SB.best.text}`); }
    if (!rows.length) problems.push('nie ma czego porównać');
    return { ok: !problems.length, deg, mm, decision: same, moves: a && b ? { film: SA.best.text, odbicie: SB.best.text } : null, problems, bad, rows };
  }
  // Dwa przebiegi dały zgodne kąty, ale inne ruchy a i b (siodło w górę, do tyłu, kierownica do przodu, w górę; mm): pomiar jest ten sam,
  // tylko rachunek stoi na granicy opłacalności. Gdy jeden z nich mówi „zostaw”, zostaje, jak jest. Inaczej biorę to, co jest w obu
  // (wspólny ruch, mniejszy z dwóch), jeśli jest prawie tak samo dobre — film 4: siodło 11 mm w górę w obu, kierownica 8 mm w dół tylko w
  // jednym, za 0,4 punktu kary. Dopiero gdy wspólna część jest wyraźnie gorsza, wygrywa ruch o mniejszym koszcie w obu przebiegach razem.
  const LITTLE = 0.5; // na przebieg; tyle kary nie uzasadnia osobnego ruchu (geom.js PLAN.little, simulate.py LITTLE)
  function pick(a, b, cost) {
    const none = v => !v.some(Boolean), size = v => v.reduce((s, x) => s + Math.abs(x), 0); if (none(a) || none(b)) return a.map(() => 0);
    const both = a.map((v, i) => v * b[i] > 0 ? (Math.abs(v) <= Math.abs(b[i]) ? v : b[i]) : 0), ca = cost(a), cb = cost(b); if (cost(both) <= Math.min(ca, cb) + 2 * LITTLE) return both;
    return Math.abs(ca - cb) < 0.05 ? (size(a) <= size(b) ? a : b) : ca < cb ? a : b;
  }
  return { TOL, MAIN, INFO, MOVES, compare, pick };
});
