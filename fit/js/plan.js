// Ironroad · Bike fit — decyzja: ile przestawić siodło i kierownicę (czyste funkcje, bez DOM; działa też w Node). Jeden rachunek dla zdjęć
// (geom.js → estimate) i dla filmu (simulate.js w skillu bikefit-film). Do 23.12.2026 film miał własną kopię w Pythonie i reguły dopisane w
// jednym miejscu rozjeżdżały się z drugim.
//
// Zasady właściciela:
//  · siodło ustawia noga: wysokość — kolano na dole; przód–tył siodła od 24.12.2026 zostaje, bo kolano nad pedałem ma wagę 0 (reguła bez badań);
//    kierownicę ustawiają tułów, biodro i bark do nadgarstka — po kolei, siodło pierwsze;
//  · czy ruszać, mówi norma z martwą strefą: wyjście poza normę w martwej strefie nie jest powodem ani do ruchu, ani do jego wstrzymania;
//  · ile ruszać — ku środkowi normy: część, którą trzeba ruszyć, idzie tam od razu, a dla tej, która może zostać, jest nieobowiązkowa podpowiedź;
//  · ruch poniżej 5 mm to „zostaw”; prawie proste ręce nie oddalają dłoni od biodra; łokieć, bark do łokcia, kolano u góry i kolano nad pedałem nie ruszają niczego.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.FITPLAN = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // hard — kara za wyjście poza normę, reg — koszt milimetra (bez zysku nic się nie rusza), min — najmniejszy ruch, little — tyle kary nie uzasadnia
  // osobnego ruchu, lim — granice modelu (siodło w pionie, przód–tył, kierownica przód–tył, w pionie; mm), net — oczka rzadkiej siatki,
  // margin — jak głęboko w zakres wchodzi kąt nogi, który dziś jest poza nim (część szerokości)
  const PLAN = { hard: 4, reg: 0.01, min: 5, little: 0.5, lim: [40, 30, 80, 80], net: [8, 10, 20, 20], margin: { kneeBottom: 0.3, other: 0.1 } };
  // Ku środkowi normy („można lepiej”): kwadrat odległości od środka z wagą kąta. cap — najwyżej tyle mm (część, którą trzeba ruszyć: siodło
  // tyle ponad werdykt, kierownica razem z nim), step — podpowiedź co 5 mm, gain — poprawa mniejsza niż dokładność pomiaru się nie liczy (° i mm dla
  // kolana nad pedałem), score — najmniejszy zysk ważony, kops — kolano nad pedałem ciągnie dopiero 10 mm poza normą
  const PLUS = { reg: 0.05, cap: [20, 10, 20, 30], step: 5, gain: 2, gainMm: 8, score: 1.5, kops: 10 };
  // Ile z tego, co wychodzi z geometrii, naprawdę zmienia się w jeździe po ruchu siodła: 10 mm to średnio 2,8° kolana na dole (cztery badania, 75 osób: 2,3–3,3°), a z rachunku 4–5°.
  // Resztę przejmują kostka i miednica. Tylko do zapowiedzi kąta „po zmianie” — milimetrów nie powiększam, bo większy ruch częściej przestrzela niż mniejszy nie wystarcza.
  const RESP = { kneeBottom: 0.65, kneeTop: 0.8 };
  const DIRS = [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1],
    [1, 1, 0, 0], [1, -1, 0, 0], [-1, 1, 0, 0], [-1, -1, 0, 0], [0, 0, 1, 1], [0, 0, 1, -1], [0, 0, -1, 1], [0, 0, -1, -1]];
  const zero = [0, 0, 0, 0], span = q => q.reduce((t, v) => t + Math.abs(v), 0), put = (q, j, v) => q.map((w, i) => i === j ? v : w), add = (a, b) => a.map((v, j) => v + b[j]);

  // Ruch: [siodło w górę, siodło do tyłu, kierownica do przodu, kierownica w górę] w mm. o:
  //  terms — kąty do decyzji: { id, leg (rusza siodło), lo, hi (norma; null — bez granicy), side (1 — powyżej hi, −1 — poniżej lo: ta strona nie rusza roweru, a podpowiedź ciągnie tylko z drugiej; geom.js: UP, DOWN), v0 (teraz), db (martwa strefa), w (waga z chwytem i jednostką),
  //          lead (z głównego chwytu — z niego są „teraz → po”), pm (niepewność), pull (czy ciągnie ku środkowi), slack (ile poza normą wolno zostać przy podpowiedzi) }
  //  value(t, x, seen) — kąt po ruchu x: do decyzji (łokieć i stopa w normie) albo — seen — taki, jaki widać
  //  lock — [wysokość, przód–tył, kierownica w poziomie, w pionie] zablokowane; hold — prawie proste ręce; reach — ile mm kierownica może iść do przodu,
  //  zanim ręce będą prawie proste (null — bez granicy). Model przesuwa za dłońmi tułów, a w jeździe zmianę zasięgu przejmują głównie bark i łokieć
  //  (Brand i in. 2020), więc bez tej granicy „55 mm do przodu” skończyłoby się na zablokowanych łokciach
  //  force — ruch ustalony z zewnątrz (podwójne sprawdzenie w lustrze albo decyzja człowieka; null na osi — ta część roweru liczona jak zwykle),
  //  confirmed — podpowiedź potwierdzona w obu przebiegach
  //  noHint — { saddle, bar }: bez podpowiedzi
  function solve(o) {
    const { terms, value, lock, hold, force, confirmed, noHint = {} } = o, tooFar = x => o.reach != null && x[2] > 0 && x[2] > o.reach; let atReach = false;
    for (const t of terms) {
      const { v0, db } = t, lo = t.side < 0 ? null : t.lo, hi = t.side > 0 ? null : t.hi, wd = t.lo != null && t.hi != null ? t.hi - t.lo : 25, knee = t.id === 'kneeBottom', wide = !knee && t.id !== 'kneeTop';
      const raw = v => Math.max(lo != null ? lo - v : 0, hi != null ? v - hi : 0, 0);
      t.out0 = raw(Math.round(v0)) > db; // dziś poza normą i martwą strefą — z liczby, którą widać
      // Martwa strefa po obu stronach normy; kolano na dole i u góry tylko po tej, po której już wyszło — inaczej film 5 dostawał 28 mm w górę i
      // kolano 2° poniżej normy „za darmo”, byle poprawić kolano u góry (22.12)
      const dLo = wide || v0 < lo ? db : 0, dHi = wide || v0 > hi ? db : 0, high = v => hi != null ? Math.max(0, v - hi - dHi) : 0;
      t.left = v => Math.max(lo != null ? lo - v - dLo : 0, high(v), 0);
      // Bark do nadgarstka pod normą przy prawie prostych rękach nie rusza roweru: otwiera się, gdy dłonie oddalają się od biodra, a tego przy
      // prostych rękach nie robię; sama kierownica w dół to ok. 1° na 50 mm i tułów 5° niżej (zdjęcia z 21.12)
      t.free = t.id === 'shoulderWrist' && !!t.lead && hold && lo != null && lo - v0 > db;
      t.far = v => { v = Math.round(v); return (t.free ? hi != null ? v - hi : 0 : raw(v)) > db; }; // poza martwą strefą według liczby, którą widać na pasku
      t.out = t.free ? high : t.left; t.raw = t.free ? v => hi != null ? Math.max(0, v - hi) : 0 : raw;
      const mg = (knee ? PLAN.margin.kneeBottom : PLAN.margin.other) * wd, inner = v => Math.max(lo != null ? lo + mg - v : 0, hi != null ? v - hi + mg : 0, 0);
      // O wysokości siodła rozstrzyga kolano na dole: gdy siodło rusza dla innego kąta, kolano na dole nie wchodzi w brzeg normy głębiej, niż jest teraz
      const gLo = Math.max(0, lo + mg - v0), gHi = Math.max(0, v0 - hi + mg);
      t.seat = v => t.out(v) * PLAN.hard + (t.out0 ? inner(v) : knee && lo != null && hi != null ? Math.max(0, lo + mg - v - gLo) + Math.max(0, v - hi + mg - gHi) : 0);
    }
    const legs = terms.filter(t => t.leg), arms = terms.filter(t => !t.leg), sum = (ts, x, f) => ts.reduce((q, t) => q + t.w * f(t, value(t, x)), 0), seatOf = x => [x[0], x[1], 0, 0];
    const kp = terms.find(t => t.id === 'kops'), holdBack = hold && !(kp && kp.out0 && kp.hi != null && kp.v0 > kp.hi); // siodło do tyłu też prostuje ręce — chyba że kolano jest za daleko przed osią pedału
    const seatCost = x => PLAN.reg * (Math.abs(x[0]) + Math.abs(x[1])) + sum(legs, seatOf(x), (t, v) => t.seat(v)), seatPen = x => sum(legs, seatOf(x), (t, v) => t.out(v));
    // Przód–tył siodła rusza tylko kolano nad pedałem: kolano na dole zmienia się od niego o 0,6° na 10 mm, a u góry o 0,3°. Do 23.12 rachunek szukał tam milimetrów bez
    // końca — osobie do ok. 165 cm z kolanem na dole dokładnie w środku normy wychodziło „siodło 30 mm do tyłu”, żeby kolano u góry zmieniło się o 0,8° (sztuczne sylwetki 145–205 cm)
    const foreOut = x => !!kp && (kp.out0 || kp.out(value(kp, seatOf(x))) > 0);
    // ts — kąty, które ustalają ten ruch: zwykle wszystkie tak samo, a po ucięciu na zapasie rąk (niżej) bark do nadgarstka tylko pilnuje, żeby nie było gorzej
    const barPen = (x, ts = arms) => sum(ts, x, (t, v) => t.out(v)), barReg = x => PLAN.reg * (Math.abs(x[2]) + Math.abs(x[3])) / 2;
    const barCost = (x, ts = arms) => barReg(x) + PLAN.hard * barPen(x, ts); // czy trzeba: ile kąty wychodzą poza normę i martwą strefę
    const barEdge = (x, ts = arms) => barReg(x) + PLAN.hard * sum(ts, x, (t, v) => (t.out0 ? t.raw : t.out)(v)); // ile: gdy kierownica musi ruszyć, kąt wchodzi do samej normy, nie do brzegu martwej strefy

    const stay = (d, off) => d.some((v, j) => v && (lock[j] || off.includes(j))) || (hold && d[2] > 0) || (holdBack && d[1] > 0); // ruch niedozwolony; off — osie, które mają zostać
    const descend = (x, fn, off, lim = PLAN.lim) => { // krok po kroku co 1 mm ruchem, który najbardziej poprawia wynik
      for (let c = fn(x), it = 0; it < 1500; it++) {
        let best = null;
        for (const d of DIRS) { if (stay(d, off)) continue; const y = add(x, d); if (y.some((v, j) => Math.abs(v) > lim[j])) continue; const cy = fn(y); if (!best || cy < best.c) best = { c: cy, y }; }
        if (!best || best.c > c - 1e-6) break; c = best.c; x = best.y;
      }
      return x;
    };
    // Samo zejście czasem utyka („15 mm w dół i 7 do przodu” zamiast „16 mm w dół” z sześć razy mniejszą karą), więc drugi raz schodzę z najlepszego
    // miejsca rzadkiej siatki całego zakresu i biorę lepszy wynik
    const search = (x, [p, q], fn, off, lim = PLAN.lim) => {
      const a = descend(x, fn, off, lim); let b = null;
      for (let i = -lim[p]; i <= lim[p]; i += PLAN.net[p]) for (let k = -lim[q]; k <= lim[q]; k += PLAN.net[q]) { const y = put(put(x, p, i), q, k); if (stay(y.map((v, j) => v - x[j]), off)) continue; const c = fn(y); if (!b || c < b.c) b = { c, y }; }
      const z = b && descend(b.y, fn, off, lim); return z && fn(z) < fn(a) - 0.05 ? z : a;
    };
    // Jedna część roweru: axes — jej dwa ruchy, fn — koszt, pen — ile kąty wychodzą poza normę. Najlepszy ruch, a potem:
    //  · bez zbędnych: ruch, bez którego wynik jest prawie tak samo dobry, odpada (film 5: „siodło 11 mm do tyłu” dla 0,3°). Na większy zamieniam
    //    go tylko, gdy kąty są po nim wyraźnie bliżej normy;
    //  · bez drobnych: poniżej 5 mm to „zostaw”. Wyjątek: mały ruch, który wyrównuje duży (siodło 30 mm do tyłu wydłuża nogę) — wtedy 5 mm.
    const fitPart = (x, axes, fn, pen, still = []) => { // still — osie tej części, które mają zostać
      let off = [0, 1, 2, 3].filter(j => !axes.includes(j) || still.includes(j)); x = search(x, axes, fn, off);
      for (const j of axes) {
        if (!x[j]) continue; const y = descend(put(x, j, 0), fn, off.concat(j));
        if (span(y) <= span(x) ? fn(y) <= fn(x) + PLAN.little : fn(y) < fn(x) && pen(y) < pen(x) - PLAN.little) { x = y; off = off.concat(j); }
      }
      for (let n = 0; n < 4; n++) {
        const j = axes.filter(i => x[i] && Math.abs(x[i]) < PLAN.min).sort((p, q) => Math.abs(x[p]) - Math.abs(x[q]))[0]; if (j == null) break;
        const z = put(x, j, 0), up = put(x, j, Math.sign(x[j]) * PLAN.min); let y = descend(z, fn, off.concat(j)); if (span(y) > span(x)) y = z;
        if (axes.some(i => Math.abs(z[i]) >= PLAN.min) && fn(y) > fn(up) + PLAN.little) x = up; else { x = y; off = off.concat(j); }
      }
      return x.map((v, j) => axes.includes(j) && Math.abs(v) < PLAN.min ? 0 : v);
    };
    const given = j => !!force && force[j] != null, seatIn = given(0) || given(1), barIn = given(2) || given(3);
    // najpierw sama wysokość; przód–tył dochodzi, gdy kolano nad pedałem jest poza normą i martwą strefą — teraz albo po zmianie wysokości
    const seatFit = fore => fitPart(zero, [1, 0], seatCost, seatPen, fore ? [] : [1]);
    let x = seatIn ? [force[0] || 0, force[1] || 0, 0, 0] : seatFit(foreOut(zero)); if (!seatIn && !foreOut(zero) && foreOut(x)) x = seatFit(true);
    const barWant = !(lock[2] && lock[3]) && barPen(x) > 0.15 && arms.some(t => t.far(value(t, x))), barFit = x => { const y = fitPart(x, [2, 3], barCost, barPen); return (y[2] || y[3]) && barPen(y) < barPen(x) - 0.3 ? descend(y, barEdge, [0, 1, 2, 3].filter(j => j < 2 || !y[j])) : x; };
    if (barIn) { atReach = o.reach != null && barWant && tooFar(barFit(x)); x = [x[0], x[1], force[2] || 0, force[3] || 0]; } // ruch wspólny filmu (zdjęć) i odbicia: powód „ręce nie mają zapasu” zostaje
    else if (barWant) {
      let y = barFit(x);
      // Zapas rąk ucina ruch do przodu. Wysokość ustalają wtedy tułów i biodro, a bark do nadgarstka pod normą jej nie ciągnie, tak jak przy prawie prostych rękach (t.free): sama kierownica w dół
      // zmienia go o ok. 1° na 50 mm. Wysokość wzięta z pełnego ruchu nie pasowała do uciętego: „80 mm w dół” przy tułowiu w normie albo „zostaw” przy tułowiu 57°, a przy łokciu 165° „69 w dół”
      if (tooFar(y)) {
        atReach = true; const at = put(x, 2, o.reach >= PLAN.min ? Math.floor(o.reach) : 0);
        const ts = arms.map(t => { const now = value(t, at), top = f => v => f(Math.min(v, now)); return t.id === 'shoulderWrist' && t.lo != null && now < t.lo ? Object.assign({}, t, { out: top(t.out), raw: top(t.raw) }) : t; });
        const h = fitPart(at, [3], q => barCost(q, ts), q => barPen(q, ts)), z = h[3] ? descend(h, q => barEdge(q, ts), [0, 1, 2]) : h; y = barPen(z) < barPen(x) - 0.3 ? z : x;
      }
      x = y;
    }

    // ── ku środkowi normy ── z — ruch ponad werdykt. Żaden kąt tej części roweru nie może przez niego wyjść z normy ani odejść od niej dalej.
    const far = terms.filter(t => t.lo != null && t.hi != null && !t.free && t.pull !== false).map(t => { const mid = (t.lo + t.hi) / 2; return { t, mid, half: (t.hi - t.lo) / 2, d: v => t.side > 0 ? Math.min(0, v - mid) : t.side < 0 ? Math.max(0, v - mid) : v - mid }; }) // d — odległość od środka; po stronie, która nie szkodzi, zero
      .filter(f => f.t.id !== 'kops' || Math.abs(f.t.v0 - f.mid) >= f.half + PLUS.kops).map(f => Object.assign(f, { w: f.t.w / f.half, near: Math.max(PLUS.gain, f.t.id === 'kops' ? 0 : f.t.pm || 0) })); // near — bliżej środka niż dokładność pomiaru: nie ma czego poprawiać
    // from — skąd zaczynam (rower po werdykcie i po podpowiedzi dla siodła), ref — kąty „teraz” do pokazania, need — tę część i tak trzeba ruszyć
    const plus = (axes, from, ref, need, sure) => {
      const seat = axes[0] < 2, F = far.filter(f => !!f.t.leg === seat), mine = seat ? legs : arms; if (!F.length) return null;
      const lim0 = mine.map(t => Math.max(t.raw(value(t, from)), t.slack || 0)), worse = y => mine.reduce((q, t, i) => q + t.w * Math.max(0, t.raw(value(t, y)) - lim0[i]), 0);
      const cap = PLUS.cap.map((c, j) => !axes.includes(j) || (need && !from[j]) || (j === 1 && !F.some(f => f.t.id === 'kops')) ? 0 : Math.max(0, Math.min(need && j > 1 ? c - Math.abs(from[j]) : c, PLAN.lim[j] - Math.abs(from[j]))));
      // ręce liczę i tak, jak je trzymasz, i przy łokciu w normie: ruch ma poprawiać jedno i drugie
      const fn = z => { if (need && z.some((v, j) => v * from[j] < 0)) return Infinity; const y = add(from, z); if (z[2] > 0 && tooFar(y)) return Infinity; return F.reduce((q, f) => q + f.w * (f.d(value(f.t, y)) ** 2 + f.d(value(f.t, y, !seat)) ** 2) / 2, 0) + PLUS.reg * span(z) + 20 * worse(y); };
      const run = on => { // on — osie, które mogą się ruszyć
        const off = [0, 1, 2, 3].filter(j => !cap[j] || !on.includes(j)); let z = sure || search(zero, axes, fn, off, cap);
        if (!sure) for (const j of on) if (z[j]) { const y = descend(put(z, j, 0), fn, off.concat(j), cap); if (fn(y) <= fn(z) + PLAN.little) z = y; } // bez ruchów, które prawie nic nie dają
        if (need) return z.some(Boolean) ? { z, c: fn(z) } : null;
        if (!sure) { const to5 = f => z.map(v => f(v / PLUS.step) * PLUS.step || 0), r = to5(Math.round); z = fn(r) < Infinity && worse(add(from, r)) <= worse(add(from, z)) + 0.05 ? r : to5(Math.trunc); }
        if (!z.some(Boolean)) return null;
        // zysk od „teraz” (ref), a nie od stanu po podpowiedzi dla siodła: liczy się to, co widać; rzadsze chwyty liczą się w rachunku, a nie tutaj
        const y = add(from, z), gain = F.filter(f => f.t.lead).map(({ t, mid, near, d: off }) => { const mm = t.id === 'kops', d = (u, seen) => Math.abs(off(value(t, u, seen))), by = d(ref, true) - d(y, true);
          return { id: t.id, mid, now: value(t, ref, true), after: value(t, y, true), by, ok: d(ref, true) >= near && by >= (mm ? PLUS.gainMm : PLUS.gain) && d(ref) >= d(y), spoils: by < (mm ? -5 : -1) && d(y, true) > near }; });
        return fn(zero) - fn(z) >= PLUS.score && gain.some(g => g.ok) && !gain.some(g => g.spoils) ? { z, c: fn(z), gain: gain.filter(g => g.by >= (g.id === 'kops' ? 5 : 1)) } : null;
      };
      // siodło: wysokość i przód–tył razem; kierownica: jeden ruch, ten, który daje więcej — dwa naraz (w dół i do tyłu) walczą ze sobą o 1–2°
      return need || sure || seat ? run(axes) : axes.map(j => run([j])).filter(Boolean).sort((p, q) => p.c - q.c)[0] || null;
    };
    let hint = zero; const gains = {};
    for (const [part, axes] of [['saddle', [1, 0]], ['bar', [2, 3]]]) {
      if (axes.every(j => lock[j])) continue; const need = axes.some(j => x[j]);
      if (need ? given(axes[0]) : noHint[part] || (part === 'bar' && hold)) continue; // prawie proste ręce: najpierw ugnij łokcie, tułów zejdzie sam
      const sure = !need && confirmed ? zero.map((v, j) => axes.includes(j) ? confirmed[j] : 0) : null; if (sure && !sure.some(Boolean)) continue;
      const q = plus(axes, need ? x : add(x, hint), x, need, sure); if (!q) continue;
      if (need) x = add(x, q.z); else { hint = add(hint, q.z); gains[part] = q.gain; }
    }
    const pen = y => seatPen(y) + barPen(y), lockT = terms.find(t => t.free && t.left(value(t, x)) > 0.15);
    return { move: x, hint: hint.some(Boolean) ? hint : null, gains, penaltyNow: pen(zero), penalty: pen(x), cost: (y, part) => part === 'bar' ? barCost(y) : seatCost(y), // cost — koszt ruchu siodła albo kierownicy, do porównania dwóch przebiegów (mirror.js)
      out: terms.filter(t => t.left(value(t, x)) > 0.15), atLimit: x.map((v, j) => Math.abs(v) >= PLAN.lim[j]), armsLock: lockT ? { value: value(lockT, x), range: [lockT.lo, lockT.hi] } : null,
      atReach }; // kierownica stanęła na zapasie rąk
  }
  // ── słowa: jeden opis ruchu dla strony, GIF-a z filmu i wydruków, zawsze w milimetrach ──
  // m: { su, sb, bf, bu }; wheels — rower z kołami: w nawiasie, czym się to ustawia
  const WORDS = { saddle: [['su', 'w górę', 'w dół'], ['sb', 'do tyłu', 'do przodu']], bar: [['bu', 'w górę', 'w dół'], ['bf', 'do przodu', 'do tyłu']] };
  const BY = { bu: [' (podkładki pod mostek)', ' (podkładki nad mostek)'], bf: [' (dłuższy mostek)', ' (krótszy mostek)'] };
  const say = (part, m, wheels) => WORDS[part].map(([k, plus, minus]) => { const v = Math.round(m[k] || 0); return v ? `${Math.abs(v)} mm ${v > 0 ? plus : minus}${wheels && BY[k] ? BY[k][v > 0 ? 0 : 1] : ''}` : ''; }).filter(Boolean).join(', ');
  // Łokieć prawie prosty: dopisek do kierownicy. „Albo 10 mm do tyłu” tylko tam, gdzie to ma sens — nie przy barku do nadgarstka pod normą
  // (kierownica bliżej zamknęłaby go jeszcze bardziej) i nie na rowerze z kołami, gdzie to wymiana mostka
  const elbows = (P, wheels) => !P.elbowTip ? '' : say('bar', P.move) ? '; łokcie lekko ugnij' : wheels || P.armsLock ? ' — ugnij łokcie' : ' — ugnij łokcie albo 10 mm do tyłu';
  return { PLAN, PLUS, RESP, solve, say, elbows };
});
