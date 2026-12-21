// node fit/test/motion.test.js — film: obroty, pozycje i liczby z sylwetki klatka po klatce (film zbudowany z wymiarów, z szumem)
const assert = require('assert');
const F = require('../js/geom.js'), M = require('../js/motion.js'), synth = require('./synth.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg || ''}: ${a} zamiast ${b} ±${tol}`);

const PLAN = [['none', 2], ['walk', 5], ['still', 2], ['hoods', 25, 80], ['move', 2, 80], ['tops', 20, 75], ['move', 2, 75], ['drops', 20, 85], ['move', 3, 85], ['clip', 25, 90], ['still', 2], ['walk', 3]];

t('film z czterema pozycjami: dojście do roweru pominięte, pozycje rozpoznane, liczby zgodne z prawdą', () => {
  const film = synth.film(PLAN, { fps: 15, noise: 2, swap: 0.03, seed: 7 }), r = M.analyze(film.frames, { w: film.w, h: film.h });
  assert.strictEqual(r.facing, 1);
  assert.deepStrictEqual(r.segs.map(s => s.kind), ['hoods', 'tops', 'drops', 'clip']);
  assert(r.t0 > 7 && r.t1 < film.dur - 4.5, // chodzenie (do 7. sekundy) i zsiadanie pominięte
    `pedałowanie od ${r.t0} do ${r.t1}`);
  const truth = synth.truth();
  r.segs.forEach((s, k) => {
    const st = [['hoods', 25, 80], ['tops', 20, 75], ['drops', 20, 85], ['clip', 25, 90]][k], torso = synth.POSE[st[0]].torso;
    near(s.cadence, st[2], 3, s.kind + ' kadencja'); assert(s.n >= st[1] * st[2] / 60 - 4 && s.n <= st[1] * st[2] / 60 + 3, `${s.kind}: ${s.n} obrotów`);
    near(s.stat.kneeBottom.mean, truth.kneeMin, 2.5, s.kind + ' kolano na dole'); near(s.stat.kneeTop.mean, truth.kneeMax, 2.5, s.kind + ' kolano u góry');
    assert(s.stat.kneeBottom.sd < 2.5, 'rozrzut ' + s.stat.kneeBottom.sd);
    near(s.stat.torso.mean, torso, 1.5, s.kind + ' tułów'); near(s.stat.hip.mean, synth.truth(torso).hipMin, 3, s.kind + ' biodro');
    for (const k of ['bottom', 'top', 'front']) { const f = s.rep[k]; assert(s.spans.some(([a, b]) => f.t >= a - 0.1 && f.t <= b + 0.1), `${s.kind}: klatka ${k} w swojej pozycji`); assert(film.frames[f.i].lm); }
    assert(Math.abs(s.rep.bottom.adj.kneeFlex) < 6 && Math.abs(s.rep.top.adj.kneeFlex) < 6 && Math.abs(s.rep.bottom.adj.torso) < 4);
    assert.strictEqual(s.rep.bottom.avg.kneeFlex.n, s.stat.kneeBottom.n);
  });
});

t('klatki reprezentatywne przechodzą przez silnik: średnie z obrotów zamiast jednej klatki, każda pozycja ze swoim chwytem', () => {
  const film = synth.film(PLAN, { fps: 15, noise: 2, seed: 3 }), r = M.analyze(film.frames, { w: film.w, h: film.h }), bike = synth.bike();
  r.segs.forEach(s => {
    const photos = ['bottom', 'top', 'front'].map(k => { const f = s.rep[k], body = M.bodyPts(film.frames[f.i].lm, film.w, film.h, r.facing); return { kind: 'side', pts: Object.assign({}, bike, body, { pedal: F.pedalAt(body, bike.bb, F.dist(bike.bb, bike.pedal)) }), phase: f.phase, adj: f.adj, avg: f.avg }; });
    const cfg = s.kind === 'clip' ? { style: 'clip', dynamic: true } : { style: 'race', grip: s.kind, dynamic: true };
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
  // za krótka pozycja (3 obroty) nie tworzy osobnej
  const short = synth.film([['hoods', 20, 80], ['move', 1, 80], ['drops', 2.2, 80], ['move', 1, 80], ['hoods', 15, 80]], { seed: 9 }), s = M.analyze(short.frames, { w: short.w, h: short.h });
  assert.deepStrictEqual(s.segs.map(x => x.kind), ['hoods']); assert.strictEqual(s.segs[0].spans.length, 2, 'ta sama pozycja w dwóch odcinkach');
});

t('wnioski z zestawienia pozycji', () => {
  const row = (name, n, kb, st, hip, hs, torso, sd) => ({ name, n, cadence: 80, m: { kneeBottom: { value: kb, status: st, range: [33, 43], sd: sd || 1.5 }, hipTop: { value: hip, status: hs }, torso: { value: torso, status: 'ok' } } });
  const ok = M.summary([row('Klamki', 30, 38, 'ok', 52, 'ok', 42), row('Lemondka', 28, 40, 'ok', 44, 'ok', 22)]);
  assert(/Wysokość siodła pasuje/.test(ok[0].text) && ok[0].level === 'ok');
  assert(ok.some(x => /Najciaśniejsze biodro: Lemondka, 44°/.test(x.text)) && ok.some(x => /Tułów: od 42° \(Klamki\) do 22° \(Lemondka\)/.test(x.text)) && ok.some(x => /58 obrotów w 2 pozycjach/.test(x.text)));
  const low = M.summary([row('Klamki', 30, 49, 'bad', 52, 'ok', 42), row('Lemondka', 28, 55, 'bad', 37, 'warn', 22, 6)]);
  assert(/siodło jest za nisko/.test(low[0].text) && low[0].level === 'warn');
  assert(low.some(x => /różni się o 6°/.test(x.text)) && low.some(x => /Nierówny ruch/.test(x.text)) && low.some(x => /poniżej minimum/.test(x.text)));
});

t('stopa i kostka z filmu: średnie z obrotów trafiają do pomiarów i wniosków', () => {
  const film = synth.film([['hoods', 25, 80], ['move', 2, 80], ['drops', 22, 85]], { fps: 15, noise: 2, seed: 4 }), r = M.analyze(film.frames, { w: film.w, h: film.h });
  assert.deepStrictEqual(r.segs.map(s => s.kind), ['hoods', 'drops']);
  // prawda z tej samej sylwetki: pochylenie stopy na dole i u góry obrotu, zakres kąta kostki
  const tr = (() => { let lo = 999, hi = 0, kmin = 999, kmax = 0, fb, ft; for (let d = 0; d < 360; d += 1) { const m = F.sideMetrics(F.demo({ crankDeg: d, saddleH: 700, torso: 42 }).pts, {}); lo = Math.min(lo, m.v.ankle); hi = Math.max(hi, m.v.ankle); if (m.v.kneeFlex < kmin) { kmin = m.v.kneeFlex; fb = m.v.foot; } if (m.v.kneeFlex > kmax) { kmax = m.v.kneeFlex; ft = m.v.foot; } } return { range: hi - lo, fb, ft }; })();
  const st = r.segs[0].stat;
  near(st.footBottom.mean, tr.fb, 3, 'stopa na dole'); near(st.footTop.mean, tr.ft, 3, 'stopa u góry'); near(st.ankleRange.mean, tr.range, 6, 'praca kostki');
  assert(st.footBottom.n >= 25 && st.footBottom.sd < 4);
  const rep = r.segs[0].rep, photos = ['bottom', 'top', 'front'].map(k => ({ kind: 'side', phase: rep[k].phase, adj: rep[k].adj, avg: rep[k].avg, more: rep[k].more, pts: Object.assign(M.bodyPts(film.frames[rep[k].i].lm, film.w, film.h, r.facing), synth.bike()) }));
  const R = F.analyze(photos, { style: 'race', dynamic: true }), met = id => R.metrics.find(m => m.id === id);
  near(met('foot').value, st.footBottom.mean, 1.5, 'stopa na dole w pomiarach'); assert(met('foot').avg && met('foot').avg.n === st.footBottom.n, 'średnia z obrotów');
  near(met('footTop').value, st.footTop.mean, 1.5, 'stopa u góry w pomiarach'); near(met('ankleRange').value, st.ankleRange.mean, 1e-9, 'praca kostki w pomiarach');
  // film bez widocznej stopy: reszta liczy się jak dotąd
  for (const f of film.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].v = 0.05;
  const blind = M.analyze(film.frames, { w: film.w, h: film.h });
  assert(blind.segs.length === 2 && blind.segs[0].stat.footBottom == null && blind.segs[0].rep.bottom.adj.foot === undefined && blind.segs[0].stat.kneeBottom.n >= 25);
  // wnioski
  const row = (name, kb, foot, fs, ar) => ({ name, n: 30, cadence: 80, m: { kneeBottom: { value: kb, status: 'ok', range: [33, 43], sd: 1.5 }, foot: { value: foot, status: fs, range: [-2, 28] }, ankleRange: { value: ar, status: 'info' } } });
  let s = M.summary([row('Klamki', 36, 18, 'ok', 22), row('Lemondka', 37, 20, 'ok', 25)]);
  assert(s.some(x => /Stopa na dole obrotu: 18–20°.*kostka pracuje w zakresie 22–25°.*typowe ułożenie/.test(x.text) && x.level === 'ok'), s.map(x => x.text).join(' | '));
  s = M.summary([row('Klamki', 35, 16, 'ok', 22), row('Lemondka', 42, 34, 'warn', 25)]);
  assert(s.some(x => /Mocno opuszczone palce \(Lemondka\)/.test(x.text) && x.level === 'warn') && s.some(x => /opuszczasz palce o 18° mocniej/.test(x.text)), s.map(x => x.text).join(' | '));
  s = M.summary([row('Klamki', 35, 16, 'ok', 22), row('Lemondka', 42, 17, 'ok', 25)]);
  assert(s.some(x => /stopa pracuje podobnie.*siedzisz inaczej na siodle/.test(x.text)), s.map(x => x.text).join(' | '));
});

t('okrąg korby z toru stopy: suport, promień, spłaszczenie przy skośnej kamerze', () => {
  for (const o of [{ fps: 15, noise: 2, swap: 0.03, seed: 7 }, { fps: 10, noise: 3, swap: 0.05, seed: 3, facing: -1 }, { fps: 20, noise: 5, seed: 5 }]) {
    const film = synth.film(PLAN, o), c = M.analyze(film.frames, { w: film.w, h: film.h }).crank, bb = F.demo({ saddleH: 700, facing: o.facing || 1 }).pts.bb;
    assert(c, 'okrąg znaleziony'); near(c.r, 172.5 * 0.5, 2.2, 'promień korby w pikselach'); near(c.cx, bb.x, 4, 'suport w poziomie');
    // w sylwetce testowej linia pięta–palce przechodzi przez oś pedału, a strona zakłada 28 mm nad nią (jak na bucie) — stąd stałe 14 px w pionie
    near(c.cy - bb.y, 12.5, 4, 'suport w pionie'); assert(c.rms < 0.08 && c.ratio > 0.97 && c.ratio < 1.06 && c.n > 500, JSON.stringify(c));
  }
  // kamera obrócona o 25°: obraz ściśnięty w poziomie
  const film = synth.film([['hoods', 30, 80]], { seed: 2 }), k = Math.cos(25 * Math.PI / 180);
  for (const f of film.frames) if (f.lm) for (const q of f.lm) q.x = 0.5 + (q.x - 0.5) * k;
  const sq = M.analyze(film.frames, { w: film.w, h: film.h });
  near(sq.crank.ratio, k, 0.035, 'spłaszczenie toru'); assert(sq.crank.ratio < 0.94);
  // bez pedałowania i bez widocznej stopy okręgu nie ma
  const walk = synth.film([['walk', 12], ['still', 5]], { seed: 2 }); assert.strictEqual(M.analyze(walk.frames, { w: walk.w, h: walk.h }).crank, null);
  const blind = synth.film([['hoods', 30, 80]], { seed: 2 }); for (const f of blind.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].v = 0.05;
  const bl = M.analyze(blind.frames, { w: blind.w, h: blind.h }); assert(bl.segs.length === 1 && bl.crank === null);
  near(M.circle([0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ x: 10 + 5 * Math.cos(i), y: -3 + 5 * Math.sin(i) }))).r, 5, 1e-9, 'okrąg przez punkty');
});

console.log(`\n${n} testów OK`);
