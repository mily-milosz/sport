// Ironroad · Bike fit — podwójne sprawdzenie w lustrze (czyste funkcje, bez DOM; działa też w Node). Wspólne dla strony (zdjęcia i złożona
// z nich animacja) i dla analizy filmu (lustro.js w skillu bikefit-film): te same tolerancje i to samo porównanie dwóch przebiegów.
// Rower i zawodnik w odbiciu są ci sami, więc kąty i decyzja muszą wyjść takie same; różnica ponad tolerancję (TOL) to błąd.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./plan.js'), require('./geom.js')); else root.FITM = factory(root.FITPLAN, root.FIT);
})(typeof self !== 'undefined' ? self : this, function (P, F) {
  'use strict';
  // deg, mm — o tyle najwyżej może się różnić to samo nagranie i jego odbicie (między dniami kolano różni się o 2–3°), move — najmniejszy ruch, jaki zalecam, anim — kąt kolana w złożonym obrocie.
  // look: dwa spojrzenia modelu pozy na jedno zdjęcie (wprost i w lustrze; do wyniku idzie średnia). Na 46 dobrych zdjęciach i klatkach
  // różniły się najwyżej o 7,5° w kolanie, 6° w biodrze, 2° w tułowiu i 5° w barku; dalej model myli staw — błąd średniej 9–20°.
  const TOL = { deg: 2, mm: 10, move: P.PLAN.min, anim: 4, look: { kneeBottom: 8, kneeTop: 8, hipTop: 8, torso: 4, shoulderWrist: 8 } };
  const MAIN = ['kneeBottom', 'hipTop', 'torso', 'shoulderWrist'], INFO = ['kneeTop', 'shoulder', 'elbow', 'foot', 'ankleRange']; // MAIN — z wagą, decydują; INFO — tylko do wglądu

  // Kąty. A, B: { positions: [{ kind, name, n, spans: [[od, do], …], m: { id: { v } } }] } — film albo zdjęcia i ich odbicia; tol: { id: stopnie } — inna
  // tolerancja dla kąta (klatki z jazdy na stronie: noga 3°)
  function compare(A, B, tol) {
    const len = s => s.reduce((a, [x, y]) => a + y - x, 0), common = (p, q) => p.spans.reduce((a, [x, y]) => a + q.spans.reduce((b, [u, v]) => b + Math.max(0, Math.min(y, v) - Math.max(x, u)), 0), 0);
    const rows = [], problems = [], bad = [], used = new Set(), one = A.positions.length < 2 && !(A.positions[0] || {}).name; let deg = null, mm = null;
    for (const p of A.positions) {
      const q = B.positions.filter(b => b.kind === p.kind && !used.has(b)).sort((a, b) => common(p, b) - common(p, a))[0];
      if (!q || common(p, q) < 0.5 * Math.min(len(p.spans), len(q.spans))) { problems.push(`chwyt „${p.name}” wyszedł tylko na filmie, w odbiciu nie`); continue; }
      used.add(q); const m = {}, at = one ? '' : ` (${p.name})`;
      for (const id of MAIN.concat(INFO, 'kops')) {
        const name = F.low(id), a = p.m[id] && p.m[id].v, b = q.m[id] && q.m[id].v; if (a == null || b == null) continue;
        const d = b - a, big = Math.abs(d), main = MAIN.includes(id); m[id] = { a: +a.toFixed(1), b: +b.toFixed(1), d: +d.toFixed(1) };
        if (id === 'kops') { if (!mm || big > mm.d) mm = { d: +big.toFixed(1), at: p.name }; if (big > TOL.mm) { bad.push({ id, name, at: p.name, a, b, unit: 'mm' }); problems.push(`${name}${at}: ${F.N(a)} i ${F.N(b)} mm`); } }
        else if (main) { if (!deg || big > deg.d) deg = { d: +big.toFixed(1), id, name, at: p.name }; if (big > ((tol && tol[id]) || TOL.deg)) { bad.push({ id, name, at: p.name, a, b, unit: '°' }); problems.push(`${name}${at}: ${F.N(a, 1)}° i ${F.N(b, 1)}°`); } }
      }
      rows.push({ kind: p.kind, name: p.name, n: [p.n, q.n], m });
    }
    for (const b of B.positions) if (!used.has(b)) problems.push(`chwyt „${b.name}” wyszedł tylko w odbiciu`);
    if (!rows.length) problems.push('nie ma czego porównać');
    return { ok: !problems.length, deg, mm, problems, bad, rows };
  }

  // Decyzja z dwóch przebiegów o zgodnych kątach — jedna dla strony i filmu; wynik nie zależy od tego, który jest filmem, a który odbiciem.
  // plan(force) → [przebieg, jego odbicie], każdy { move, hint, cost(ruch, część) }: move — [siodło w górę, do tyłu, kierownica do przodu, w górę] w mm,
  // hint — nieobowiązkowa podpowiedź albo null; force — ruch ustalony z góry (null na osi — policz ją jak zwykle) albo null.
  // Tak jak w samym rachunku: najpierw siodło, potem — przy tym siodle — kierownica. Do 23.12 porównywałem cały ruch naraz: gdy jeden przebieg dał „siodło
  // 30 mm do przodu, kierownica zostaje”, a drugi „siodło zostaje, kierownica 33 mm w górę”, wygrywało siodło, którego drugi przebieg nie potwierdzał.
  // → { same — oba mówiły od razu to samo (do TOL.move), move, common — ruch do narzucenia pierwszemu przebiegowi (null, gdy sam tak wyszedł), hint — to,
  // co podpowiadają oba }
  const none = [0, 0, 0, 0];
  function agree(plan) {
    const again = (P, v) => P.some(q => v.some((x, i) => x != null && x !== q.move[i])) ? plan(v) : P;
    const part = ([a, b], i, name) => { // dwie osie jednej części roweru; pozostałe są już ustalone (kierownica) albo jeszcze stoją (siodło)
      const A = a.move.map((v, j) => j < i + 2 ? v : 0), B = b.move.map((v, j) => j < i + 2 ? v : 0), same = A.every((v, j) => Math.abs(v - B[j]) <= TOL.move);
      const v = same ? A.map((x, j) => { const m = Math.round((x + B[j]) / 2); return Math.abs(m) < TOL.move ? 0 : m; }) : pick(A, B, x => a.cost(x, name) + b.cost(x, name), i); return { same, v: v.slice(i, i + 2) };
    };
    const P0 = plan(null), seat = part(P0, 0, 'saddle'), P1 = again(P0, seat.v.concat(null, null)), bar = part(P1, 2, 'bar'), move = seat.v.concat(bar.v), [a, b] = again(P1, move), ha = a.hint || none, hb = b.hint || none;
    return { same: seat.same && bar.same, move, common: move.some((v, i) => v !== P0[0].move[i]) ? move : null, hint: ha.map((x, i) => x * hb[i] <= 0 ? 0 : Math.abs(x) <= Math.abs(hb[i]) ? x : hb[i]) };
  }
  // Zgodne kąty, a inne ruchy: pomiar jest ten sam, tylko rachunek stoi na granicy opłacalności. Gdy jeden z nich mówi „zostaw”, zostaje, jak jest.
  // Inaczej biorę to, co jest w obu (wspólny ruch, mniejszy z dwóch), jeśli jest prawie tak samo dobre — film 4: siodło 11 mm w górę w obu,
  // kierownica 8 mm w dół tylko w jednym, za 0,4 punktu kary. Dopiero gdy wspólna część jest wyraźnie gorsza, wygrywa ruch o mniejszym koszcie.
  function pick(a, b, cost, from = 0) { // from — od której osi: ruch na wcześniejszych jest już wspólny
    const size = v => v.reduce((s, x, i) => s + (i < from ? 0 : Math.abs(x)), 0); if (!size(a) || !size(b)) return a.map((v, i) => i < from ? v : 0);
    const both = a.map((v, i) => i < from ? v : v * b[i] > 0 ? (Math.abs(v) <= Math.abs(b[i]) ? v : b[i]) : 0), ca = cost(a), cb = cost(b); if (cost(both) <= Math.min(ca, cb) + 2 * P.PLAN.little) return both;
    return Math.abs(ca - cb) < 0.05 ? (size(a) <= size(b) ? a : b) : ca < cb ? a : b;
  }
  return { TOL, MAIN, INFO, compare, agree, pick };
});
