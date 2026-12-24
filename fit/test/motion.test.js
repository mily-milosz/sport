// node fit/test/motion.test.js — film: obroty, pozycje i liczby z sylwetki klatka po klatce (film zbudowany z wymiarów, z szumem)
const assert = require('assert');
const F = require('../js/geom.js'), M = require('../js/motion.js'), synth = require('./synth.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg || ''}: ${a} zamiast ${b} ±${tol}`);

const PLAN = [['none', 2], ['walk', 5], ['still', 2], ['hoods', 25, 80], ['move', 2, 80], ['tops', 20, 75], ['move', 2, 75], ['drops', 20, 85], ['move', 3, 85], ['clip', 25, 90], ['still', 2], ['walk', 3]];

t('film z czterema pozycjami: dojście do roweru pominięte, pozycje rozpoznane, liczby zgodne z prawdą', () => {
  const film = synth.film(PLAN, { fps: 15, noise: 2, swap: 0.03, seed: 7 }), r = M.analyze(film.frames, { w: film.w, h: film.h, clip: true });
  assert.strictEqual(r.facing, 1);
  assert.deepStrictEqual(r.segs.map(s => s.kind), ['hoods', 'tops', 'drops', 'clip']);
  // bez lemondki w ustawieniach ta sama sylwetka to „aero na klamkach” — z obrazu nie da się ich odróżnić
  assert.deepStrictEqual(M.analyze(film.frames, { w: film.w, h: film.h }).segs.map(s => s.kind), ['hoods', 'tops', 'drops', 'aero']);
  { const e = r.segs.flatMap(x => x.spans.flat()); assert(Math.min(...e) > 7 && Math.max(...e) < film.dur - 4.5, `chodzenie (do 7. sekundy) i zsiadanie pominięte: ${Math.min(...e)}–${Math.max(...e)}`); }
  const truth = synth.truth();
  r.segs.forEach((s, k) => {
    const st = [['hoods', 25, 80], ['tops', 20, 75], ['drops', 20, 85], ['clip', 25, 90]][k], torso = synth.POSE[st[0]].torso;
    near(s.cadence, st[2], 3, s.kind + ' kadencja'); assert(s.n >= st[1] * st[2] / 60 - 4 && s.n <= st[1] * st[2] / 60 + 3, `${s.kind}: ${s.n} obrotów`);
    near(s.stat.kneeBottom.mean, truth.knee6, 2.5, s.kind + ' kolano na dole (6:00)'); assert.strictEqual(s.stat.kneeAt, '6:00'); near(s.stat.kneeMinExt, truth.kneeMin, 2.5, s.kind + ' największy wyprost'); near(s.stat.kneeTop.mean, truth.kneeMax, 2.5, s.kind + ' kolano u góry');
    assert(s.stat.kneeBottom.sd < 2.5, 'rozrzut ' + s.stat.kneeBottom.sd);
    near(s.stat.torso.mean, torso, 1.5, s.kind + ' tułów'); near(s.stat.hip.mean, synth.truth(torso).hipMin, 3, s.kind + ' biodro');
    for (const k of ['bottom', 'top', 'front']) { const f = s.rep[k]; assert(s.spans.some(([a, b]) => f.t >= a - 0.1 && f.t <= b + 0.1), `${s.kind}: klatka ${k} w swojej pozycji`); assert(film.frames[f.i].lm); }
    assert(Math.abs(s.rep.bottom.adj.kneeFlex) < 6 && Math.abs(s.rep.top.adj.kneeFlex) < 6 && Math.abs(s.rep.bottom.adj.torso) < 4);
    assert.strictEqual(s.rep.bottom.avg.kneeFlex.n, s.stat.kneeBottom.n);
  });
});

t('klatki reprezentatywne przechodzą przez silnik: średnie z obrotów zamiast jednej klatki, każda pozycja ze swoim chwytem', () => {
  const film = synth.film(PLAN, { fps: 15, noise: 2, seed: 3 }), r = M.analyze(film.frames, { w: film.w, h: film.h, clip: true }), bike = synth.bike();
  r.segs.forEach(s => {
    const photos = ['bottom', 'top', 'front'].map(k => { const f = s.rep[k], body = M.bodyPts(film.frames[f.i].lm, film.w, film.h, r.facing); return { kind: 'side', pts: Object.assign({}, bike, body, { pedal: F.pedalAt(body, bike.bb, F.dist(bike.bb, bike.pedal)) }), phase: f.phase, adj: f.adj, avg: f.avg }; });
    const cfg = s.kind === 'clip' ? { style: 'tt', dynamic: true } : { style: 'race', grip: s.kind, dynamic: true };
    const R = F.analyze(photos, cfg), m = id => R.metrics.find(x => x.id === id);
    near(m('kneeBottom').value, s.stat.kneeBottom.mean, 1e-6, 'kolano na dole = średnia'); assert(!m('kneeBottom').est && m('kneeBottom').avg.n === s.stat.kneeBottom.n);
    near(m('kneeTop').value, s.stat.kneeTop.mean, 1e-6, 'kolano u góry = średnia'); near(m('hipTop').value, s.stat.hip.mean, 1e-6, 'biodro = średnia');
    near(m('torso').value, s.stat.torso.mean, 1e-6, 'tułów = średnia'); assert(m('torso').avg && m('elbow').avg);
    assert.strictEqual(R.per[0].phase, 'bottom'); assert.strictEqual(R.per[1].phase, 'top');
    assert(!R.recs.some(x => x.id === 'style'), s.kind + ': bez pytania o styl');
  });
  // zdjęcie spoza grupy nie zmienia numeracji
  const R = F.analyze([{ kind: 'skip' }, { kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], {});
  assert.strictEqual(R.per[0].kind, 'skip'); assert.strictEqual(R.metrics.find(x => x.id === 'kneeBottom').src, 1);
});

t('rower w lewo, rzadkie klatki, jedna pozycja, film bez pedałowania', () => {
  const left = synth.film([['still', 1], ['drops', 30, 90]], { fps: 10, noise: 2, facing: -1, seed: 5 }), r = M.analyze(left.frames, { w: left.w, h: left.h, grip: 'drops' });
  assert.strictEqual(r.facing, -1); assert.deepStrictEqual(r.segs.map(s => s.kind), ['drops']);
  near(r.segs[0].stat.kneeBottom.mean, synth.truth().kneeMin, 3.5, '10 klatek/s przy 90 obr./min');
  near(r.segs[0].stat.torso.mean, synth.POSE.drops.torso, 1.5, 'tułów w lewo');
  const walk = synth.film([['none', 1], ['walk', 12], ['still', 5]], { seed: 2 }), w = M.analyze(walk.frames, { w: walk.w, h: walk.h });
  assert.strictEqual(w.segs.length, 0); assert.strictEqual(w.cycles, 0); assert(w.found > 100);
  assert.strictEqual(M.analyze([], {}).segs.length, 0);
  // chwyt złapany na chwilę (niecałe 2 obroty) nie tworzy osobnej pozycji
  const short = synth.film([['hoods', 20, 80], ['move', 1, 80], ['drops', 1.4, 80], ['move', 1, 80], ['hoods', 15, 80]], { seed: 9 }), s = M.analyze(short.frames, { w: short.w, h: short.h });
  assert.deepStrictEqual(s.segs.map(x => x.kind), ['hoods']); assert.strictEqual(s.segs[0].spans.length, 2, 'ta sama pozycja w dwóch odcinkach');
  // pozycje trzymane po ok. 5 s (4–6 obrotów) są rozpoznawane wszystkie — tak wygląda film nagrany „na szybko”
  const quick = synth.film([['hoods', 6, 72], ['move', 1, 72], ['tops', 5, 72], ['move', 1, 72], ['drops', 5, 72], ['move', 1.2, 72], ['clip', 5, 72]], { fps: 20, seed: 4 }), q = M.analyze(quick.frames, { w: quick.w, h: quick.h, clip: true });
  assert.deepStrictEqual(q.segs.map(x => x.kind), ['hoods', 'tops', 'drops', 'clip']); assert(q.segs.every(x => x.n >= 3 && x.n <= 8), JSON.stringify(q.segs.map(x => x.n)));
  for (const x of q.segs) near(x.stat.kneeBottom.mean, synth.truth().knee6, 4, 'kolano z kilku obrotów: ' + x.kind);
  // długi film ma 10 klatek/s, więc krótki chwyt nie ma przebiegu uśrednionego (poniżej 40 klatek): kolano i stopa i tak są z 6:00, jak w pozostałych chwytach (24.12)
  const slow = synth.film([['hoods', 20, 75], ['move', 1, 75], ['drops', 3.2, 75], ['move', 1, 75]], { fps: 10, noise: 2, seed: 3 }), d = M.analyze(slow.frames, { w: slow.w, h: slow.h }).segs.find(x => x.kind === 'drops');
  assert(d && d.n <= 5 && d.stat.kneeAt === 'wyprost + 3°', JSON.stringify(d && [d.n, d.stat.kneeAt])); near(d.stat.kneeBottom.mean - d.stat.kneeMinExt, 3, 1e-9); near(d.stat.kneeBottom.mean, synth.truth().knee6, 2.5, 'krótki chwyt');
});

t('stopa i kostka z filmu: średnie z obrotów trafiają do pomiarów', () => {
  const film = synth.film([['hoods', 25, 80], ['move', 2, 80], ['drops', 22, 85]], { fps: 15, noise: 2, seed: 4 }), r = M.analyze(film.frames, { w: film.w, h: film.h });
  assert.deepStrictEqual(r.segs.map(s => s.kind), ['hoods', 'drops']);
  // prawda z tej samej sylwetki: pochylenie stopy na dole i u góry obrotu, zakres kąta kostki
  const tr = (() => { let lo = 999, hi = 0, kmin = 999, kmax = 0, fb, ft; for (let d = 0; d < 360; d += 1) { const m = F.sideMetrics(F.demo({ crankDeg: d, saddleH: 700, torso: 42 }).pts, {}); lo = Math.min(lo, m.v.ankle); hi = Math.max(hi, m.v.ankle); if (m.v.kneeFlex < kmin) kmin = m.v.kneeFlex; if (d === 180) fb = m.v.foot; if (m.v.kneeFlex > kmax) { kmax = m.v.kneeFlex; ft = m.v.foot; } } return { range: hi - lo, fb, ft }; })();
  const st = r.segs[0].stat;
  near(st.footBottom.mean, tr.fb, 3, 'stopa na dole przy 6:00, jak kolano'); near(st.footTop.mean, tr.ft, 3, 'stopa u góry'); near(st.ankleRange.mean, tr.range, 6, 'praca kostki');
  assert(st.footBottom.n >= 25 && st.footBottom.sd < 4);
  const rep = r.segs[0].rep, photos = ['bottom', 'top', 'front'].map(k => ({ kind: 'side', phase: rep[k].phase, adj: rep[k].adj, avg: rep[k].avg, more: rep[k].more, pts: Object.assign(M.bodyPts(film.frames[rep[k].i].lm, film.w, film.h, r.facing), synth.bike()) }));
  const R = F.analyze(photos, { style: 'race', dynamic: true }), met = id => R.metrics.find(m => m.id === id);
  near(met('foot').value, st.footBottom.mean, 1.5, 'stopa na dole w pomiarach'); assert(met('foot').avg && met('foot').avg.n === st.footBottom.n, 'średnia z obrotów');
  near(met('footTop').value, st.footTop.mean, 1.5, 'stopa u góry w pomiarach'); near(met('ankleRange').value, st.ankleRange.mean, 1e-9, 'praca kostki w pomiarach');
  // kolano nad pedałem: z okręgu korby i wszystkich klatek wokół „korba poziomo”, w długościach korby
  const kt = F.sideMetrics(F.demo({ crankDeg: 90, saddleH: 700, torso: 42 }).pts, {}).v.kops, kf = rep.front.more.kops;
  near(kf.mean * 172.5, kt, 20, 'kolano nad pedałem z filmu'); assert(kf.n >= 30 && kf.sd * 172.5 < 15);
  near(met('kops').value, kf.mean * 172.5, 1e-9, 'kolano nad pedałem w pomiarach'); assert(met('kops').soft && met('kops').avg.n === kf.n && /z filmu/.test(met('kops').note));
  // poza klamkami tego nie oceniam; a przy spłaszczonym torze stopy (skośna kamera) w ogóle nie liczę
  const lowG = F.analyze(photos, { style: 'race', dynamic: true, grip: 'drops' }).metrics.find(m => m.id === 'kops'); assert(lowG.value == null, 'niski chwyt: bez pomiaru');
  const topG = F.analyze(photos, { style: 'race', dynamic: true, grip: 'tops' }).metrics.find(m => m.id === 'kops'); assert(topG.value != null && topG.status === 'info' && /tylko na klamkach/.test(topG.note));
  const sk = synth.film([['hoods', 30, 80]], { fps: 30, noise: 1, seed: 5 }); for (const f of sk.frames) if (f.lm) for (const q of f.lm) q.x = 0.5 + (q.x - 0.5) * 0.75;
  const skR = M.analyze(sk.frames, { w: sk.w, h: sk.h }); assert(skR.crank && skR.crank.ratio < 0.9 && !(skR.segs[0].rep.front.more && skR.segs[0].rep.front.more.kops), 'skośna kamera: bez kolana nad pedałem');
  // film bez widocznej stopy: reszta liczy się jak dotąd
  for (const f of film.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].v = 0.05;
  const blind = M.analyze(film.frames, { w: film.w, h: film.h });
  assert(blind.segs.length === 2 && blind.segs[0].stat.footBottom == null && blind.segs[0].rep.bottom.adj.foot === undefined && blind.segs[0].stat.kneeBottom.n >= 25);
});

t('okrąg korby z toru stopy: suport, promień, spłaszczenie przy skośnej kamerze', () => {
  for (const o of [{ fps: 15, noise: 2, swap: 0.03, seed: 7 }, { fps: 10, noise: 3, swap: 0.05, seed: 3, facing: -1 }, { fps: 20, noise: 5, seed: 5 }]) {
    const film = synth.film(PLAN, o), r = M.analyze(film.frames, { w: film.w, h: film.h }), c = r.crank, bb = F.demo({ saddleH: 700, facing: o.facing || 1 }).pts.bb;
    assert(c, 'okrąg znaleziony'); near(c.r, 172.5 * 0.5, 2.2, 'promień korby w pikselach'); near(c.cx, bb.x, 4, 'suport w poziomie');
    // w sylwetce testowej linia pięta–palce przechodzi przez oś pedału, a strona zakłada 28 mm nad nią (jak na bucie) — stąd stałe 14 px w pionie
    near(c.cy - bb.y, 12.5, 4, 'suport w pionie'); assert(c.rms < 0.08 && c.ratio > 0.97 && c.ratio < 1.06 && c.n > 500, JSON.stringify(c));
    assert(c.ok === true && r.segs.every(x => x.noise > 0 && x.noise < 4), 'czysty film: okrąg do wzięcia, mały szum kolana');
  }
  // kamera obrócona o 25°: obraz ściśnięty w poziomie
  const film = synth.film([['hoods', 30, 80]], { seed: 2 }), k = Math.cos(25 * Math.PI / 180);
  for (const f of film.frames) if (f.lm) for (const q of f.lm) q.x = 0.5 + (q.x - 0.5) * k;
  const sq = M.analyze(film.frames, { w: film.w, h: film.h });
  near(sq.crank.ratio, k, 0.035, 'spłaszczenie toru'); assert(sq.crank.ratio < 0.94);
  assert(sq.crank.ok === true, 'przy 25° okrąg jeszcze się nadaje (skala myli się o kilka procent) — strona ostrzega, ale go bierze');
  // rozmyte nagranie: punkty nogi skaczą o kilkanaście pikseli. Szum kolana rośnie, ale przebieg uśredniony po fazie trzyma dołek,
  // a mediany w przedziałach fazy — okrąg (szum bez stałego przesunięcia go nie psuje)
  const blur = synth.film([['hoods', 30, 80]], { seed: 6 }), R = (() => { let x = 7; return () => { x = (x * 16807) % 2147483647; return x / 2147483647 - 0.5; }; })();
  for (const f of blur.frames) if (f.lm) for (const j of [25, 26, 27, 28, 29, 30, 31, 32]) { f.lm[j].x += R() * 0.05; f.lm[j].y += R() * 0.09; }
  const bz = M.analyze(blur.frames, { w: blur.w, h: blur.h });
  assert(bz.segs.length === 1 && bz.segs[0].noise > 4, 'szum ' + (bz.segs[0] && bz.segs[0].noise)); assert(bz.crank && bz.crank.ok && bz.crank.rms < 0.1, JSON.stringify(bz.crank));
  near(bz.segs[0].stat.kneeBottom.mean, synth.truth().kneeMin, 5, 'kolano z uśrednionego przebiegu mimo szumu');
  // model gubi stopę z przodu i z tyłu obrotu (tylko punkty buta ściągnięte do środka): tor przestaje być okręgiem — nie biorę go
  const lost = synth.film([['hoods', 30, 80]], { seed: 2 }), cx = M.analyze(lost.frames, { w: lost.w, h: lost.h }).crank.cx / lost.w;
  for (const f of lost.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].x = cx + (f.lm[j].x - cx) * 0.7;
  assert(M.analyze(lost.frames, { w: lost.w, h: lost.h }).crank.ok === false);
  // bez pedałowania i bez widocznej stopy okręgu nie ma
  const walk = synth.film([['walk', 12], ['still', 5]], { seed: 2 }); assert.strictEqual(M.analyze(walk.frames, { w: walk.w, h: walk.h }).crank, null);
  const blind = synth.film([['hoods', 30, 80]], { seed: 2 }); for (const f of blind.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].v = 0.05;
  const bl = M.analyze(blind.frames, { w: blind.w, h: blind.h }); assert(bl.segs.length === 1 && bl.crank === null);
  near(M.circle([0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ x: 10 + 5 * Math.cos(i), y: -3 + 5 * Math.sin(i) }))).r, 5, 1e-9, 'okrąg przez punkty');
});

t('ten sam chwyt trzymany trochę inaczej to jedna pozycja, nie „Klamki 2”', () => {
  // film 6 (22.12.2026): klamki, dolny chwyt i dwa ułożenia dłoni na górze kierownicy; drugie z nich dostawało nazwę „Klamki”
  const cyc = (t0, n, wx, wy, torso, elbow, forearm) => ({ c: { wx, wy, torso }, m: Array.from({ length: n }, (_, i) => ({ t0: t0 + i, wx, wy, torso, elbow, forearm })) });
  const kinds = g => M.classify(g, 'hoods', false).map(x => x.kind + ':' + x.g.m.length);
  assert.deepStrictEqual(kinds([cyc(0, 8, 1.4, -0.03, 50, 151, -32), cyc(10, 12, 1.24, -0.31, 36, 124, -34), cyc(30, 5, 1.12, -0.15, 53, 148, -43), cyc(40, 5, 1.17, -0.09, 56, 160, -45)]), ['hoods:8', 'drops:12', 'tops:10']);
  // dwa wyraźnie różne ułożenia na klamkach zostają osobno
  assert.deepStrictEqual(kinds([cyc(0, 8, 1.45, 0, 55, 160, -40), cyc(10, 8, 1.42, -0.02, 42, 121, -18), cyc(20, 6, 1.1, -0.1, 55, 150, -43)]), ['hoods:8', 'hoods:8', 'tops:6']);
});

console.log(`\n${n} testów OK`);
