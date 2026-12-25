// node fit/test/geom.test.js
const assert = require('assert');
const F = require('../js/geom.js'), FP = require('../js/plan.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
// testy liczą jak dla zdjęcia w bezruchu, chyba że mówią inaczej (bez wyboru silnik pyta — osobny test)
const side = (o, cfg, phase) => F.analyze([{ kind: 'side', pts: F.demo(o).pts, phase: phase || 'auto' }], Object.assign({ dynamic: false }, cfg));
const A = (photos, cfg) => F.analyze(photos, Object.assign({ dynamic: false }, cfg));
const met = (r, id) => r.metrics.find(m => m.id === id);
const rec = (r, id) => r.recs.find(x => x.id === id);
const mv = r => r.plan && r.plan.move; // ile przestawić — jedyne źródło ruchów (plan.js)

t('kąt przy wierzchołku i położenie korby', () => {
  near(F.angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }), 90, 1e-9, 'prosty');
  near(F.angle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }), 180, 1e-9, 'półpełny');
  assert.deepStrictEqual([0, 90, 180, 270, 340, 160, 215, 45].map(F.phaseOf), ['top', 'front', 'bottom', 'back', 'top', 'bottom', 'other', 'other']);
  assert.strictEqual(F.clock(180), '6:00'); assert.strictEqual(F.clock(90), '3:00'); assert.strictEqual(F.clock(0), '12:00');
});

t('skala z długości korby, poziom z krawędzi zdjęcia', () => {
  const d = F.demo({}), M = F.sideMetrics(d.pts, { crank: 172.5 });
  near(M.mm, 2, 0.01, 'mm na piksel (przykład narysowany w skali 0,5 px/mm)');
  near(F.sideMetrics(Object.assign({}, d.pts, { bb: Object.assign({ cr: 100 }, d.pts.bb) }), { crank: 172.5 }).mm, 1.725, 1e-9, 'wspólny promień korby ze wszystkich zdjęć ma pierwszeństwo');
  const P = Object.assign({}, d.pts); delete P.bb; assert.strictEqual(F.sideMetrics(P, {}).mm, null, 'bez suportu nie ma skali');
});

t('pomiary odtwarzają wymiary, z których zbudowano sylwetkę', () => {
  const o = { crankDeg: 180, torso: 41, saddleH: 700, stem: 110 }, M = F.sideMetrics(F.demo(o).pts, {});
  near(M.v.torso, 41, 0.01, 'tułów'); near(M.v.saddleH, 700, 3, 'wysokość siodła'); near(M.v.stemLen, 110, 0.5, 'mostek');
  near(M.v.crankDeg, 180, 0.01, 'korba'); assert.strictEqual(M.phase, 'bottom');
  assert(M.v.foot > 5 && M.v.foot < 35, 'stopa palcami w dół: ' + M.v.foot);
  near(M.v.setback, 700 * Math.cos(73.5 * Math.PI / 180) - 135, 2, 'nos siodła za suportem');
  near(M.v.tilt, -0.85, 0.2, 'pochylenie siodła');
});

t('rower jadący w lewo daje te same kąty; przechylony aparat przekłamuje tylko to, co liczone od poziomu', () => {
  const a = F.sideMetrics(F.demo({ facing: 1 }).pts, {}), b = F.sideMetrics(F.demo({ facing: -1 }).pts, {});
  for (const k of ['kneeFlex', 'hip', 'torso', 'shoulder', 'elbow', 'kops', 'saddleH', 'drop', 'tilt', 'crankDeg']) near(a.v[k], b.v[k], 1e-6, k);
  assert.strictEqual(b.facing, -1);
  const rot = (p, deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return { x: p.x * c - p.y * s + 300, y: p.x * s + p.y * c + 40 }; };
  const P = {}, src = F.demo({}).pts; for (const k in src) P[k] = rot(src[k], 4);
  const c = F.sideMetrics(P, {});
  for (const k of ['kneeFlex', 'hip', 'shoulderWrist', 'elbow']) near(a.v[k], c.v[k], 1e-6, k + ' po obrocie zdjęcia o 4°');
  near(c.v.torso, a.v.torso - 4, 0.01, 'tułów przekłamany o przechył');
});

t('z jednego zdjęcia: kolano w dolnym i górnym położeniu oszacowane z innego położenia korby', () => {
  const o = { saddleH: 690 };
  const bottom = met(side(Object.assign({ crankDeg: 170 }, o)), 'kneeBottom'), top = met(side(Object.assign({ crankDeg: 0 }, o)), 'kneeTop');
  assert(!bottom.est && !top.est);
  // szacuję tylko z bliska: kolano na dole i u góry do 60° obrotu korby, kolano nad osią pedału do 45°
  for (const deg of [130, 140, 225]) {
    const r = side(Object.assign({ crankDeg: deg }, o)), kb = met(r, 'kneeBottom');
    assert(kb.est && kb.away <= 60, 'oszacowanie przy ' + deg); near(kb.value, bottom.value, 3, 'kolano na dole z korby ' + deg);
  }
  const r = side(Object.assign({ crankDeg: 50 }, o));
  assert(met(r, 'kneeTop').est); near(met(r, 'kneeTop').value, top.value, 3, 'kolano u góry');
  assert(met(side(Object.assign({ crankDeg: 125 }, o)), 'kops').est, 'kolano nad pedałem — oszacowane z 35° obok');
  // dalej to zgadywanie (z 3:00 na 6:00 błąd rzędu 8°, z 6:00 na 3:00 kilka centymetrów) — wtedy nie ma liczby
  assert.strictEqual(met(side(Object.assign({ crankDeg: 90 }, o)), 'kneeBottom').value, null);
  assert.strictEqual(met(side(Object.assign({ crankDeg: 175 }, o)), 'kops').value, null);
  assert.strictEqual(met(side(Object.assign({ crankDeg: 100 }, o)), 'kneeTop').value, null);
  // zdjęcie „na dole” zrobione 12° obok: odczyt przeliczony na 6:00 (conv), nie szacunek
  const c = met(side(Object.assign({ crankDeg: 168 }, o)), 'kneeBottom'), exact = met(side(Object.assign({ crankDeg: 180 }, o)), 'kneeBottom');
  assert(c.conv && !c.est && !exact.conv); near(c.value, exact.value, 1.5, 'przeliczone na 6:00');
});

t('siodło: za nisko → w górę, za wysoko → w dół, o tyle, żeby kolano wróciło do zakresu', () => {
  const at = h => side({ saddleH: h, crankDeg: 180 }, { style: 'endurance' }), kb = h => met(at(h), 'kneeBottom');
  const up = mv(at(667)), dn = mv(at(719)); assert(up.su >= 5 && up.su <= 40 && dn.su <= -5, JSON.stringify([up, dn]));
  for (const [h, m] of [[667, up], [719, dn]]) assert.strictEqual(kb(h + m.su).status, 'ok', `po przestawieniu z ${h} o ${m.su} mm: ${kb(h + m.su).text}`);
  // zdjęcie z jazdy: zakres o 8° wyżej (Bini, Hume 2016)
  const st = side({ saddleH: 690 }, { style: 'endurance' }), dy = side({ saddleH: 690 }, { style: 'endurance', dynamic: true });
  assert.strictEqual(met(dy, 'kneeBottom').range[0], met(st, 'kneeBottom').range[0] + 8);
  assert.deepStrictEqual(met(st, 'kneeBottom').range, [22, 32]); assert.strictEqual(met(st, 'kneeBottom').ev, 'b'); assert.strictEqual(met(st, 'torso').ev, 'm'); assert.strictEqual(met(side({}, { style: 'race' }), 'torso').ev, 'p', 'wyścig: liczba właściciela'); for (const k in F.EV) assert(F.EV_SAY[F.EV[k]].length === 2, k);
});

t('kierownica: za nisko → w górę, bark do nadgarstka za duży → do tyłu, wszystko w zakresie → zostaje', () => {
  const low = side({ torso: 30, saddleH: 690, spacers: -60 }, { style: 'endurance' }), m = mv(low); assert(m.bu > 15 && low.plan.after.torso > low.plan.now.torso + 3, JSON.stringify(m));
  const far = side({ torso: 44, stem: 140, saddleH: 690, arm: 330, forearm: 290 }, { style: 'endurance' }), f = mv(far); assert(f.bf <= 0, 'nigdy dalej: ' + JSON.stringify(f));
  const fine = side({ torso: 46, saddleH: 690, stem: 100 }, { style: 'endurance' });
  if (['torso', 'shoulderWrist', 'hipTop'].every(k => met(fine, k).value == null || met(fine, k).dzone !== 'out')) assert(!mv(fine).bf && !mv(fine).bu, JSON.stringify(mv(fine)));
  // prawie proste ręce: uwaga o łokciach, a kierownica nigdy do przodu
  const lock = side({ torso: 46, stem: 90, saddleH: 700 }, { style: 'endurance' });
  if (met(lock, 'elbow').value > 172) assert(rec(lock, 'arms') && lock.plan.elbowTip && mv(lock).bf <= 0, JSON.stringify(mv(lock)));
});

t('styl zmienia ocenę tej samej pozycji; lemondka liczy podłokietniki od łokcia', () => {
  const pts = F.demo({ torso: 38, saddleH: 695 }).pts, run = st => A([{ kind: 'side', pts, phase: 'auto' }], { style: st });
  assert.strictEqual(met(run('race'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('endurance'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('xc'), 'torso').status, 'ok');
  assert.deepStrictEqual(Object.keys(F.STYLES), ['race', 'endurance', 'tt', 'xc', 'mtb']);
  assert.notStrictEqual(met(run('mtb'), 'torso').status, 'ok', 'MTB endurance: tułów 50–60°');
  assert.strictEqual(run('gravel').style, F.STYLES.endurance, 'zapisany styl, którego już nie ma, wraca do domyślnego');
  // tri: tułów 38° (norma 15–25°) obniżają podłokietniki — przedramię i dłoń idą razem z nimi, łokieć się nie prostuje
  { const S = pts.shoulder, E = { x: S.x + 28, y: S.y + 147 }, aero = Object.assign({}, pts, { elbow: E, wrist: { x: E.x + 134, y: E.y - 10 } }); // ramię prawie pionowo, przedramię poziomo
    const r = A([{ kind: 'side', pts: aero, phase: 'auto' }], { style: 'tt' }), q = r.plan; assert(met(r, 'elbow').value < 110 && !rec(r, 'style'), String(met(r, 'elbow').value));
    assert(q.move.bu < -20 && q.after.torso < q.now.torso - 5 && !q.elbowTip && !q.armsLock, JSON.stringify([q.move, q.after])); }
  for (const k in F.STYLES) for (const key of ['knee', 'torso', 'shoulder', 'elbow', 'kops', 'drop', 'tilt']) assert(F.STYLES[k][key] === null && key === 'kops' && F.STYLES[k].aero || F.STYLES[k][key][0] < F.STYLES[k][key][1], k + '.' + key);
});

t('chwyt: dolny i aero przesuwają zakresy tułowia i łokcia tylko na kierownicy szosowej', () => {
  const pts = F.demo({ torso: 27, saddleH: 695 }).pts, run = cfg => A([{ kind: 'side', pts, phase: 'auto' }], cfg);
  assert.strictEqual(met(run({ style: 'race' }), 'torso').status, 'bad');
  assert.strictEqual(met(run({ style: 'race', grip: 'drops' }), 'torso').status, 'ok');
  assert.deepStrictEqual(met(run({ style: 'race', grip: 'aero' }), 'elbow').range, [90, 125]);
  assert.strictEqual(met(run({ style: 'race', grip: 'aero' }), 'elbow').ev, 'p');
  assert.deepStrictEqual(met(run({ style: 'xc', grip: 'drops' }), 'torso').range, F.STYLES.xc.torso, 'MTB nie ma dolnego chwytu');
  assert.deepStrictEqual(F.rangesFor({ style: 'race', grip: 'drops' }).hipTop, [45, 60, 1], 'biodro przesuwa się o 8°, a strona, po której nie szkodzi, zostaje');
  assert.deepStrictEqual([F.STYLES.race.torso, F.STYLES.race.hip], [[35, 50], [53, 68, 1]], 'tabela stylów zostaje nietknięta');
});

t('zdrowy rozsądek: ruch do granicy modelu to najpierw pytanie o zdjęcie; czasówka bez reguły kolana nad pedałem', () => {
  const r = side({ saddleH: 600, crankDeg: 180 }, { style: 'endurance' }), b = rec(r, 'big');
  assert(b && b.level === 'warn' && b.group === 'Pomiar' && /sprawdź punkty/.test(b.title) && /jeśli leżą dobrze, przestaw/.test(b.text) && mv(r).su === FP.PLAN.lim[0], b && b.title);
  { const q = side({ saddleH: 665, crankDeg: 180, torso: 46, stem: 100, spacers: 10 }, { style: 'endurance' }); assert(!rec(q, 'big') && mv(q).su > 5, 'zwykły ruch — bez pytania: ' + JSON.stringify(mv(q))); }
  const tt = side({ crankDeg: 90, saddleH: 695 }, { style: 'tt' });
  assert(met(tt, 'kops').status === 'info' && !(mv(tt) && mv(tt).sb) && !tt.todo.some(x => /nad pedałem/.test(x)), 'czasówka: bez przodu–tyłu z kolana nad pedałem');
  assert.deepStrictEqual([150, 195, 201, 146].map(F.phaseOf), ['bottom', 'bottom', 'other', 'other']);
});

t('propozycja punktów roweru z sylwetki trafia w pobliże prawdziwych; wymiary z niej są oznaczone jako przybliżone', () => {
  for (const facing of [1, -1]) for (const [deg, ph] of [[175, 'bottom'], [90, 'front'], [5, 'top']]) {
    const d = F.demo({ facing, crankDeg: deg, saddleH: 700 }), T = d.pts, body = {}, mm = 339 / d.wheelPx;
    for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = T[k];
    const G = F.guessBike(body, { style: 'endurance' }), run = P => A([{ kind: 'side', pts: Object.assign({}, body, P), phase: 'auto' }], { style: 'endurance' });
    for (const [k, tol] of [['bb', 60], ['pedal', 45], ['saddleBack', 90], ['saddleNose', 90], ['bar', 70], ['stemBase', 75]]) { assert(G[k] && G[k].guess && G[k].auto, k + ' — propozycja'); near(F.dist(G[k], T[k]) * mm, 0, tol, `${k} przy korbie ${deg}°, mm`); }
    const r = run(G); assert.strictEqual(r.per[0].phase, ph, 'położenie korby z propozycji'); assert(!rec(r, 'noscale'), 'skala z korby jest');
    assert(met(r, 'saddleH').approx && met(r, 'drop').approx, 'wymiary przybliżone'); assert(met(r, 'tilt').value === null && met(r, 'stem').value === null, 'pochylenia siodła i mostka nie zgaduję');
    // ta sama typowa geometria wspólna dla kilku zdjęć (typ) nadal jest przybliżeniem, a nie pomiarem (audyt 23.12: zielone „pochylenie siodła 0,0°”)
    const W = JSON.parse(JSON.stringify(G)); for (const k in W) { delete W[k].guess; if (/saddle/.test(k)) W[k].typ = true; }
    const w = run(W); assert(met(w, 'saddleH').approx && met(w, 'tilt').value === null);
    for (const k in W) delete W[k].typ; assert(!met(run(W), 'saddleH').approx && met(run(W), 'tilt').value !== null, 'po sprawdzeniu punktów — zwykły pomiar');
  }
  // siodło: jeden wzór dla propozycji i dla strony; na czasówce rura podsiodłowa jest bardziej pionowa, więc siodło stoi bardziej z przodu
  const at = style => F.saddleAt({ x: 0, y: 700 }, { x: -200, y: 0 }, 1, v => v, style); assert(at('tt').saddleNose.x > at('race').saddleNose.x + 20 && F.saddleAt({ x: 0, y: 300 }, { x: 0, y: 0 }, 1, v => v, 'race') === null);
  assert(at('race').saddleNose.y === 75, 'siodło 75 mm pod stawem biodrowym');
  // sylwetka, która nie wygląda na kolarza z boku (tułów pionowo), nie dostaje zgadywanego roweru
  const up = F.demo({}).pts, st = { shoulder: { x: up.hip.x + 10, y: up.hip.y - 500 } };
  assert.deepStrictEqual(F.guessBike(Object.assign({}, up, st, { bb: undefined, pedal: undefined }), { style: 'endurance' }), {});
  // z suportu i pedału ustawionych automatycznie nie szacuję kolana w innych położeniach korby
  const d5 = F.demo({ crankDeg: 135 }).pts, g5 = Object.assign({}, d5, { bb: Object.assign({ guess: true }, d5.bb) });
  const r5 = A([{ kind: 'side', pts: g5, phase: 'auto' }], { style: 'endurance' });
  assert(met(r5, 'kneeBottom').value == null && r5.todo.some(x => /Sprawdź suport/.test(x)), 'bez szacunku z niepewnej korby');
  assert(met(A([{ kind: 'side', pts: d5, phase: 'auto' }], { style: 'endurance' }), 'kneeBottom').est, 'z potwierdzonej — szacunek');
  const p = F.pedalAt({ heel: { x: 0, y: 0 }, toe: { x: 100, y: 0 }, ankle: { x: 10, y: -30 } }, { x: 60, y: -150 }, 172.5);
  near(F.dist(p, { x: 60, y: -150 }), 172.5, 1e-6, 'pedał na okręgu korby'); assert(p.y > 0, 'pod podeszwą');
});

t('jedno źródło milimetrów: uwagi nie podają ruchów siodła ani kierownicy, robi to tylko estymacja', () => {
  for (const style of Object.keys(F.STYLES)) for (const o of [{ torso: 24 }, { torso: 33, saddleH: 650 }, { torso: 60, saddleH: 720 }, { saddleX: 60 }, { foot: 14, saddleH: 702 }, { foot: -30, saddleH: 660 }, { arm: 300, stem: 100, torso: 35, spacers: -70 }]) for (const dynamic of [true, false, null]) {
    const r = A([176, 4, 88].map(crankDeg => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg }, o)).pts, phase: 'auto' })), { style, dynamic });
    for (const x of r.recs.filter(q => q.id !== 'big')) assert(!/(podnieś|opuść|przesuń) siodło|kierownic\S* .*\d+ mm|mostek|podkład/i.test(x.title + ' ' + x.text), `${style} ${x.id}: ${x.title} | ${x.text}`);
  }
  // prawie prosty łokieć: kierownica w górę albo do tyłu, nigdy do przodu
  const lock = o => A([{ kind: 'side', pts: F.demo(Object.assign({ torso: 35, arm: 300, stem: 100 }, o)).pts, phase: 'auto' }], { style: 'endurance' }), lk = lock({ spacers: -70 });
  assert(met(lk, 'elbow').value >= F.ELBOW_FULL && mv(lk).bf <= 0 && mv(lk).bu > 30, JSON.stringify(mv(lk)));
  // ten sam tułów, łokieć ugięty (135°): bez blokady; tułów i bark do nadgarstka liczone przy łokciu 140° (norma)
  const fr = lock({ spacers: 0 }); assert(met(fr, 'elbow').value < 140 && fr.plan.norm.elbow === 140 && (mv(fr).bu > 10 || mv(fr).bf < -10), JSON.stringify([mv(fr), fr.plan.norm]));
});

t('pozycja aero przy stylu szosowym: pytanie o rodzaj roweru zamiast ruchu kierownicy i siodła przód–tył', () => {
  // zdjęcie z czasówki: punkty postawione ręcznie (px), korba u góry
  const P = { bb: [1524, 1925], pedal: [1603, 1661], saddleBack: [1055, 813], saddleNose: [1440, 858],
    shoulder: [2105, 480], elbow: [2208, 898], wrist: [2590, 800], hip: [1375, 760], knee: [2010, 1015], ankle: [1560, 1470], heel: [1370, 1489], toe: [1758, 1698] }, pts = {};
  for (const k in P) pts[k] = { x: P[k][0], y: P[k][1] };
  const run = cfg => A([{ kind: 'side', pts, phase: 'auto' }], Object.assign({ dynamic: true }, cfg));
  const r = run({ style: 'race', grip: 'drops' }), q = rec(r, 'style');
  assert(q && q.actions.map(a => a.set.style).join() === 'tt', 'pytanie z jedną odpowiedzią: czasówka');
  assert(r.plan == null || r.plan.locked.bar && r.plan.locked.fore && !mv(r).bf && !mv(r).bu && !mv(r).sb, 'bez ruchów liczonych dla złego stylu');
  assert.strictEqual(r.recs[0].id, 'style', 'na samej górze');
  for (const cfg of [{ style: 'tt' }, { style: 'race', grip: 'aero' }]) assert(!rec(run(cfg), 'style'), 'po wyborze pytanie znika');
  // zwykła pozycja na klamkach i w dolnym chwycie nie wywołuje pytania
  for (const torso of [36, 40, 46, 55]) for (const grip of ['hoods', 'drops']) assert(!rec(A([{ kind: 'side', pts: F.demo({ torso }).pts, phase: 'auto' }], { style: 'race', grip }), 'style'), `tułów ${torso}°, ${grip}`);
});

t('zdjęcia muszą się zgadzać między sobą: kolano na dole i u góry, sylwetka, dolny chwyt', () => {
  // Między pedałem u góry a na dole noga wydłuża się o ok. dwie długości korby. Gdy z kątów kolana wychodzi wyraźnie co innego,
  // któreś zdjęcie jest złe (np. rozmyta klatka z filmu) — wtedy nie ma zalecenia zmiany siodła, tylko prośba o sprawdzenie zdjęć.
  const pair = (a, b, cfg) => A([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: 175 }, a)).pts, phase: 'auto' }, { kind: 'side', pts: F.demo(Object.assign({ crankDeg: 5 }, b)).pts, phase: 'auto' }], Object.assign({ style: 'race' }, cfg));
  const same = pair({ saddleH: 640 }, { saddleH: 640 }); assert(!rec(same, 'legfit') && mv(same).su > 0);
  for (const cfg of [{}, { dynamic: true }]) for (const h of [640, 700]) assert(!rec(pair({ saddleH: h }, { saddleH: h }, cfg), 'legfit'), 'spójna para zdjęć nie budzi wątpliwości: ' + h);
  const off = pair({ saddleH: 630 }, { saddleH: 690 }), lf = rec(off, 'legfit'), kb = met(off, 'kneeBottom');
  assert(lf && lf.level === 'warn' && lf.ratio < 0.85 && /powinna o ok\. 3\d\d mm/.test(lf.text), lf && lf.text);
  // zdjęcia nie dokładnie w skrajnych położeniach (5:00 i 1:00) to nie niezgodność — oczekiwane wydłużenie liczę dla faktycznej korby
  for (const [db, dt] of [[150, 30], [200, 340], [160, 15]]) { const P2 = A([{ kind: 'side', pts: F.demo({ crankDeg: db }).pts, phase: 'bottom' }, { kind: 'side', pts: F.demo({ crankDeg: dt }).pts, phase: 'top' }], { style: 'race' }); assert(!rec(P2, 'legfit'), `korba ${db}° i ${dt}°: ${rec(P2, 'legfit') && rec(P2, 'legfit').ratio}`); }
  assert(off.plan.locked.height && off.plan.locked.why === 'legfit' && !mv(off).su && !mv(off).sb, 'siodło czeka na sprawdzenie zdjęć: ' + JSON.stringify(off.plan.locked));
  assert(kb.status === 'bad' && kb.soft && /niepewne/.test(kb.note));
  assert(rec(pair({ saddleH: 720 }, { saddleH: 640 }), 'legfit').ratio > 1.2, 'za duży zakres ruchu też się nie zgadza');
  // zdjęcie, na którym model pozy zwinął nogę w kłębek, nie trafia do pomiarów
  const pts = F.demo({ crankDeg: 175 }).pts, odd = A([{ kind: 'side', pts: Object.assign({}, pts, { knee: { x: pts.hip.x + 6, y: pts.hip.y + 4 } }), phase: 'auto' }, { kind: 'side', pts: F.demo({ crankDeg: 5 }).pts, phase: 'auto' }], { style: 'race' });
  assert(/^Zdjęcie 1: punkty nie układają się/.test(rec(odd, 'pose').title) && odd.per[0].odd && odd.metrics.every(m => m.value == null || m.src !== 0) && !rec(odd, 'legfit'));
  assert(!rec(A([{ kind: 'side', pts, phase: 'auto' }], { style: 'race' }), 'pose'));
  // dolny chwyt: ugięty łokieć to sposób jazdy, nie błąd kierownicy — bez czerwonej oceny i bez kilkunastu centymetrów „do celu”
  const dr = A([{ kind: 'side', pts: F.demo({ torso: 27 }).pts, phase: 'auto' }], { style: 'race', grip: 'drops' });
  assert.deepStrictEqual(met(dr, 'elbow').range, [110, 168]); assert.deepStrictEqual(met(dr, 'shoulder').range, [55, 92]);
  assert(met(dr, 'shoulder').status === 'ok' && met(dr, 'elbow').status !== 'bad' && !rec(dr, 'big'));
  assert.deepStrictEqual(met(A([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], { style: 'race' }), 'elbow').range, [140, 170], 'klamki bez zmian');
});

t('trenażer: pedał z przodu albo z tyłu po położeniu stopy; kolano nad pedałem z propozycji jest tylko przybliżone', () => {
  const tr = { style: 'race' }, strip = o => { const p = Object.assign({}, F.demo(o).pts); for (const k of ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar']) delete p[k]; return p; };
  for (const [deg, want] of [[90, 'front'], [110, 'front'], [270, 'back'], [250, 'back']]) {
    const P = strip({ crankDeg: deg }), g = F.guessBike(P, tr, null, 'auto'), r = A([{ kind: 'side', pts: Object.assign(P, g), phase: 'auto' }], tr);
    assert.strictEqual(r.per[0].phase, want, 'korba ' + deg + '°');
  }
  const P = strip({ crankDeg: 90, saddleX: -60 }), r = A([{ kind: 'side', pts: Object.assign(P, F.guessBike(P, tr, null, 'auto')), phase: 'auto' }], tr), ko = met(r, 'kops'), sb = rec(r, 'setback');
  assert(ko.value != null && ko.approx, 'środek pedału z propozycji → wartość przybliżona');
  if (sb) assert(sb.rough && /najpierw sprawdź środek pedału/.test(sb.title), sb.title);
  const ok = A([{ kind: 'side', pts: F.demo({ crankDeg: 90 }).pts, phase: 'auto' }], { style: 'race' }); assert(!met(ok, 'kops').approx);
});

t('pedał z tyłu: osobne położenie, kąt kolana tylko do wglądu, bez szacowania wyprostu na dole', () => {
  for (const deg of [245, 270, 277, 295]) {
    const d = F.demo({ crankDeg: deg }), r = A([{ kind: 'side', pts: d.pts, phase: 'auto' }], { style: 'race' });
    assert.strictEqual(r.per[0].phase, 'back', `korba ${deg}°`);
    assert(met(r, 'kneeBottom').value == null && !rec(r, 'saddle'), 'bez wyprostu i bez zalecenia wysokości siodła');
    const k = met(r, 'kneeBack'); assert(k.value > 60 && k.value < 115 && !k.est && !k.range, 'kolano zmierzone, bez zakresu');
    assert(r.todo.some(x => /Z pedału z tyłu nie szacuję/.test(x)));
  }
  assert.strictEqual(A([{ kind: 'side', pts: F.demo({ crankDeg: 215 }).pts, phase: 'auto' }], {}).per[0].phase, 'other');
  // ręczny wybór „z tyłu” działa tak samo; a z ujęcia z tyłu i z dołu razem wysokość siodła jest z dolnego
  const both = A([{ kind: 'side', pts: F.demo({ crankDeg: 270 }).pts, phase: 'auto' }, { kind: 'side', pts: F.demo({ crankDeg: 175 }).pts, phase: 'auto' }], {});
  assert(met(both, 'kneeBottom').value != null && !met(both, 'kneeBottom').est && met(both, 'kneeBottom').src === 1);
  // trenażer bez kół: pedał z tyłu rozpoznany po stopie pod biodrem
  const d = F.demo({ crankDeg: 270, saddleH: 700 }), body = {};
  for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = d.pts[k];
  const G = F.guessBike(body, { style: 'endurance' });
  near(F.dist(G.bb, d.pts.bb) * 339 / d.wheelPx, 0, 70, 'suport przy pedale z tyłu, mm');
  assert.strictEqual(A([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }]).per[0].phase, 'back');
});

t('bez punktów roweru są same kąty ciała, a korba nie jest zgadywana', () => {
  const P = {}, src = F.demo({}).pts; for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) P[k] = src[k];
  const r = A([{ kind: 'side', pts: P, phase: 'auto' }], {});
  assert.strictEqual(r.per[0].phase, 'other'); assert.strictEqual(met(r, 'kneeBottom').value, null);
  assert(met(r, 'torso').value != null && met(r, 'elbow').value != null);
  assert(rec(r, 'noscale') && !r.plan);
  // ręcznie wskazane położenie korby wystarcza do oceny kolana
  const r2 = A([{ kind: 'side', pts: P, phase: 'bottom' }], {});
  assert(met(r2, 'kneeBottom').value != null && !met(r2, 'kneeBottom').est);
});

t('z przodu: odchylenie kolan, przechył miednicy i barków, szerokość chwytu', () => {
  const P = { rShoulder: { x: 400, y: 200 }, lShoulder: { x: 600, y: 200 }, rElbow: { x: 380, y: 300 }, lElbow: { x: 620, y: 300 }, rWrist: { x: 390, y: 400 }, lWrist: { x: 610, y: 400 },
    rHip: { x: 440, y: 450 }, lHip: { x: 560, y: 450 }, rKnee: { x: 440, y: 600 }, lKnee: { x: 560, y: 600 }, rAnkle: { x: 440, y: 750 }, lAnkle: { x: 560, y: 750 } };
  let v = F.frontMetrics(P).v;
  near(v.lKnee, 0, 1e-9, 'lewe prosto'); near(v.rKnee, 0, 1e-9, 'prawe prosto'); near(v.pelvis, 0, 1e-9, 'miednica'); near(v.hands, 1.1, 1e-9, 'chwyt');
  P.lKnee = { x: 590, y: 600 }; P.rKnee = { x: 470, y: 600 }; // lewe od ramy, prawe do ramy
  v = F.frontMetrics(P).v; near(v.lKnee, 10, 1e-9, 'lewe na zewnątrz'); near(v.rKnee, -10, 1e-9, 'prawe do środka');
  P.lHip = { x: 560, y: 462 }; v = F.frontMetrics(P).v; assert(v.pelvis > 5, 'lewe biodro niżej');
  const r = A([{ kind: 'front', pts: P }], { style: 'race' });
  assert(/Lewe kolano ucieka na zewnątrz/.test(rec(r, 'lKnee').title)); assert(/Prawe kolano ucieka do środka/.test(rec(r, 'rKnee').title)); assert(rec(r, 'pelvis'));
  assert.strictEqual(met(A([{ kind: 'front', pts: P }], { style: 'tt' }), 'hands').status, 'info', 'na lemondce szerokości chwytu nie oceniam');
});

t('punkty z modelu pozy: strona ciała zgodna z kierunkiem jazdy', () => {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i, x, y) => { lm[i] = { x, y }; };
  set(23, 0.4, 0.5); set(24, 0.41, 0.5); set(15, 0.7, 0.45); set(16, 0.71, 0.46); set(11, 0.6, 0.3); set(12, 0.62, 0.31); set(26, 0.5, 0.7); set(25, 0.45, 0.72);
  let P = F.fromPose(lm, 1000, 800, 'side'); // ręce na prawo od bioder → jedzie w prawo → prawy bok
  near(P.knee.x, 500, 1e-9, 'prawe kolano'); near(P.wrist.y, 0.46 * 800, 1e-9, 'prawy nadgarstek'); assert(P.hip.auto);
  set(15, 0.1, 0.45); set(16, 0.11, 0.46);
  P = F.fromPose(lm, 1000, 800, 'side'); near(P.knee.x, 450, 1e-9, 'lewe kolano, gdy jedzie w lewo');
  assert.strictEqual(Object.keys(F.fromPose(lm, 1000, 800, 'front')).length, F.FRONT_PTS.length);
});

t('stopa i siodło: kąt kolana czytany razem z ułożeniem stopy', () => {
  const run = o => side(Object.assign({ crankDeg: 180 }, o), { style: 'race' });
  let r = run({ saddleH: 707 }); assert(met(r, 'foot').status === 'ok' && !r.plan.foot, 'typowa stopa: nic nie przeliczam');
  // kolano w zakresie, ale palce mocno w dół: przy typowej stopie byłoby prostsze — siodło najwyżej w dół
  r = run({ saddleH: 709, foot: 14 }); assert(met(r, 'kneeBottom').status === 'ok' && met(r, 'foot').value > 36 && r.plan.foot && r.plan.foot.now < r.plan.now.kneeBottom - 2 && mv(r).su <= 0, JSON.stringify([mv(r), r.plan.foot]));
  // kolano w zakresie, ale pięta opada: przy typowej stopie byłoby bardziej zgięte — siodło najwyżej w górę
  r = run({ saddleH: 650, foot: -30 }); assert(met(r, 'kneeBottom').status === 'ok' && r.plan.foot && r.plan.foot.now > r.plan.now.kneeBottom + 2 && mv(r).su >= 0, JSON.stringify([mv(r), r.plan.foot]));
  // kolano poza zakresem tylko przez stopę: siodła nie ruszać i bez podpowiedzi
  r = run({ saddleH: 667, foot: -30 }); assert(met(r, 'kneeBottom').status !== 'ok' && !mv(r).su && !(r.plan.better && r.plan.better.saddle), JSON.stringify([met(r, 'kneeBottom').value, mv(r), r.plan.foot]));
  // za wysokie siodło i do tego sięganie palcami: w dół, i to mocniej, niż mówi samo kolano
  r = run({ saddleH: 725, foot: 14 }); assert(mv(r).su < -5 && r.plan.foot.now < r.plan.now.kneeBottom, JSON.stringify(mv(r)));
  // przeliczenie kolana: palce w dół zginają, pięta w dół prostuje
  const M = F.sideMetrics(F.demo({ saddleH: 700 }).pts, {});
  assert(M.kneeIfFoot(10) > 3 && M.kneeIfFoot(-10) < -3 && Math.abs(M.kneeIfFoot(0)) < 1e-6, 'kierunek poprawki: ' + M.kneeIfFoot(10));
  assert(M.v.ankle > 95 && M.v.ankle < 125, 'kąt kostki: ' + M.v.ankle);
});

t('oś pedału pod stopą: tylko z pedału wskazanego na zdjęciu, bez oceny', () => {
  let r = side({ saddleH: 700 }, { style: 'race' });
  const a = met(r, 'axle'); near(a.value, 64, 3, 'oś pedału w % długości buta'); assert(a.range == null && a.status === 'info' && /tylko do wglądu/.test(a.note));
  const P = F.demo({ saddleH: 700 }).pts; P.pedal = Object.assign({}, P.pedal, { guess: true });
  assert(met(A([{ kind: 'side', pts: P, phase: 'bottom' }], {}), 'axle').value == null, 'z propozycji pedału nie liczę');
  P.pedal = { x: P.pedal.x, y: P.pedal.y, typ: true };
  assert(met(A([{ kind: 'side', pts: P, phase: 'bottom' }], {}), 'axle').value == null, 'z pedału dopasowanego do stopy też nie');
  // praca kostki i stopa u góry: tylko gdy są dane
  assert(met(r, 'ankleRange').value == null && met(r, 'footTop').value == null);
  r = A([{ kind: 'side', pts: F.demo({ crankDeg: 0 }).pts, phase: 'auto', more: { ankleRange: { mean: 24, sd: 2, n: 20 } } }], {});
  assert(met(r, 'footTop').value != null && met(r, 'ankleRange').value === 24 && met(r, 'ankleRange').avg.n === 20);
});

t('film: skala z okręgu korby, kamera skośnie, noga a przekrok', () => {
  const pts = fit => { const P = F.demo({}).pts; if (fit) P.bb = Object.assign({}, P.bb, { fit: true }); return P; };
  const run = (fit, cfg, more) => A([{ kind: 'side', pts: pts(fit), phase: 'auto', more }], Object.assign({ style: 'race' }, cfg));
  // skala idzie za wpisaną długością korby
  near(run(true, { crank: 190 }).per[0].mm / run(true, { crank: 172.5 }).per[0].mm, 190 / 172.5, 1e-9, 'skala z korby'); assert(run(true, {}).per[0].fitCrank && !run(false, {}).per[0].fitCrank);
  // propozycja suportu nie liczy się jako dopasowanie
  const P = pts(true); P.bb.guess = true; assert(!F.sideMetrics(P, {}).fitCrank);
  // tor stopy spłaszczony: kamera skośnie albo pochylona
  assert(!rec(run(true, {}, { crankFit: { ratio: 1.02 } }), 'camera'));
  assert(!rec(run(true, {}, { crankFit: { ratio: 0.9 } }), 'camera'), 'granica jak w pomiarze z filmu (CAM)');
  assert(/skośnie/.test(rec(run(true, {}, { crankFit: { ratio: 0.88 } }), 'camera').title) && /ok\. 28°/.test(rec(run(true, {}, { crankFit: { ratio: 0.88 } }), 'camera').text));
  assert(/z góry albo z dołu/.test(rec(run(true, {}, { crankFit: { ratio: 1.15 } }), 'camera').title));
  // z samego toru nie wiadomo, czy to kamera, czy rozmyta stopa — zalecenie mówi o obu i nie wyrokuje
  const cam = rec(run(false, {}, { crankFit: { ratio: 0.76, rms: 0.13, ok: false } }), 'camera');
  assert(/albo stopa jest rozmyta/.test(cam.title) && /punkty pięty i palców leżą na bucie/.test(cam.text) && /nie biorę wtedy z toru stopy/.test(cam.text));
  assert(/nieregularny/.test(rec(run(true, {}, { crankFit: { ratio: 1.0, rms: 0.14, ok: false } }), 'camera').title) && !/nie biorę/.test(rec(run(true, {}, { crankFit: { ratio: 0.88, rms: 0.05, ok: true } }), 'camera').text));
  // udo + podudzie (855 mm) a przekrok
  assert(!rec(run(false, { inseam: 85 }), 'legscale') && !rec(run(false, {}), 'legscale'));
  const ls = rec(run(true, { inseam: 75 }), 'legscale'); assert(ls && ls.level === 'info' && /\+1\d%/.test(ls.text) && /wpisaną długość korby, punkty/.test(ls.text), ls && ls.text);
  // sprawdzona korba daje skalę propozycjom siodła
  const B = F.demo({}).pts, body = {}; for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = B[k];
  const G = F.guessBike(body, { style: 'race' }, 'bottom', { bb: B.bb, pedal: B.pedal });
  assert(G.saddleBack && G.saddleNose); near((G.saddleBack.y + G.saddleNose.y) / 2, (B.saddleBack.y + B.saddleNose.y) / 2, 25, 'siodło z korby');
});


t('wagi kątów: martwa strefa 2° i kolejność priorytetów od największej kary', () => {
  assert.strictEqual(F.excess(116.3, [105, 115], '°'), 0, '1,3° ponad — w martwej strefie');
  near(F.excess(119, [105, 115], '°'), 2, 1e-9, '4° ponad → 2° kary');
  near(F.excess(-60, [-35, -5], 'mm'), 5, 1e-9, 'milimetry: martwa strefa 20 mm');
  // ręce (22.12): z rąk liczy się tylko bark do nadgarstka; łokieć i bark do łokcia mają wagę 0 (bez priorytetów i bez wpływu na rower)
  const W = F.WEIGHTS; assert(W.kneeBottom === 3 && W.torso === 2 && W.hipTop === 1 && W.torso + W.hipTop === W.kneeBottom && W.shoulderWrist === 1 && W.ankleRange === 0 && W.elbow === 0 && W.shoulder === 0 && W.kneeTop === 0 && W.kops === 0);
  const r = side({ saddleH: 640 }, { style: 'endurance' });
  assert(met(r, 'kneeBottom').w === 3 && met(r, 'shoulder').w === 0 && met(r, 'shoulderWrist').w === 1);
  // tri: tułów (wiatr) i biodro (moc) ważą po tyle samo, razem też tyle co kolano
  const tr = side({ torso: 22 }, { style: 'tt' }); assert.deepStrictEqual(['kneeBottom', 'torso', 'hipTop'].map(id => F.weightOf(id, F.STYLES.tt)), [3, 1.5, 1.5]); assert.strictEqual(met(tr, 'torso').w, 1.5);
  assert(!r.focus.some(f => f.id === 'elbow' || f.id === 'shoulder'), 'łokieć i bark do łokcia nie są priorytetem: ' + r.focus.map(f => f.id));
  assert(r.focus.length && r.focus[0].id === 'kneeBottom', 'za niskie siodło idzie pierwsze: ' + r.focus.map(f => f.id));
  for (let i = 1; i < r.focus.length; i++) assert(r.focus[i - 1].penalty >= r.focus[i].penalty);
  assert.strictEqual(met(r, 'kneeBottom').zone, 'out');
  const ok = side({ saddleH: 690 }, { style: 'endurance' }); assert(['ok', 'edge'].includes(met(ok, 'kneeBottom').zone));
});

t('ręce (22.12): bark do nadgarstka 80–90° na szosie, kierownica liczona przy łokciu w normie', () => {
  for (const k of ['race', 'endurance']) assert.deepStrictEqual(F.STYLES[k].shoulderWrist, [80, 90]);
  for (const k of ['tt', 'xc', 'mtb']) assert(!F.STYLES[k].shoulderWrist, k);
  assert.strictEqual(F.rangesFor({ style: 'endurance', grip: 'drops' }).shoulderWrist, null, 'inne chwyty — bez danych');
  assert.deepStrictEqual(F.rangesFor({ style: 'race' }).shoulderWrist, [80, 90]);
  // armAt: ten sam łokieć — bez zmian; prostszy łokieć podnosi tułów, zmniejsza bark do nadgarstka i zwiększa bark do łokcia
  const P = F.demo({}).pts, e0 = F.angle(P.shoulder, P.elbow, P.wrist), a0 = F.armAt(P, e0), a1 = F.armAt(P, e0 + 15);
  for (const k of ['turn', 'dSw', 'dSh']) near(a0[k], 0, 1e-6, k);
  assert(a1.turn > 0 && a1.dSw < 0 && a1.dSh > 0, JSON.stringify(a1));
  // bark do łokcia ≈ bark do nadgarstka − (180 − łokieć) / 2 (równe ramię i przedramię: dokładnie)
  const eq = F.demo({ forearm: 300 }).pts, e = F.angle(eq.shoulder, eq.elbow, eq.wrist);
  near(F.angle(eq.hip, eq.shoulder, eq.elbow), F.angle(eq.hip, eq.shoulder, eq.wrist) - (180 - e) / 2, 1e-6, 'wzór');
  // Mocno ugięte łokcie (108°): na zdjęciu tułów 42° (poniżej 45–55) i bark do nadgarstka 94° (ponad 80–90), ale przy łokciu 140°
  // oba w normie — kierownica zostaje, jest tylko rada o trzymaniu rąk (z wartościami przy łokciu 140°)
  const r = side({ torso: 42, stem: 80, spacers: 130 }, { style: 'endurance' }), to = met(r, 'torso'), sw = met(r, 'shoulderWrist'), el = met(r, 'elbow');
  assert(el.value < 120 && to.zone === 'edge' && sw.zone === 'edge' && !r.plan.near, `${el.value} ${to.zone} ${sw.zone}`);
  assert(to.norm.elbow === 140 && to.dzone === 'ok' && sw.dzone === 'ok' && met(r, 'shoulder').norm, JSON.stringify([to.norm, sw.norm]));
  const ar = rec(r, 'arms'); assert(ar && /mocno ugięte/.test(ar.title) && /\(140°\): tułów \d+°, bark do nadgarstka \d+°/.test(ar.text), ar && ar.text);
  assert(r.plan && r.plan.norm && r.plan.norm.elbow === 140 && r.plan.move.bf === 0 && r.plan.move.bu === 0 && !r.plan.out.includes('torso'), JSON.stringify(r.plan && r.plan.move));
  // ten sam rower z łokciem w normie: nic nie przeliczam
  const ok = side({}, { style: 'endurance' }); assert(!met(ok, 'torso').norm && (!ok.plan || !ok.plan.norm), 'łokieć w normie: bez przeliczenia');
  // bark do nadgarstka za duży przy łokciu w normie → kierownica bliżej (do tyłu)
  // (tułów w normie — sam wysięg: „bliżej”, bez ruchu w pionie)
  const far = side({ torso: 44, stem: 150, spacers: 80 }, { style: 'endurance' });
  assert(mv(far).bf < -10 && Math.abs(mv(far).bu) < 5, 'bliżej: ' + JSON.stringify(mv(far)));
  // lemondka: bark do nadgarstka tylko do wglądu, łokieć bez przeliczania
  const tt = side({ torso: 20 }, { style: 'tt' }); assert(!met(tt, 'shoulderWrist').range && !met(tt, 'torso').norm);
});

t('suport z osi pedału na kilku zdjęciach: okrąg przez punkty, mediana z trójek', () => {
  const c = { x: 400, y: 300 }, r = 50, at = d => ({ x: c.x + r * Math.cos(d * Math.PI / 180), y: c.y + r * Math.sin(d * Math.PI / 180) });
  const q = F.pedalCircle([at(90), at(-5), at(180), at(268)]);
  near(q.x, 400, 1e-6, 'x'); near(q.y, 300, 1e-6, 'y'); near(q.r, 50, 1e-6, 'r');
  const n = F.pedalCircle([at(90), { x: at(0).x + 2, y: at(0).y - 1 }, at(180), at(270)]); near(n.x, 400, 2, 'z szumem x'); near(n.y, 300, 2, 'z szumem y');
  assert.strictEqual(F.pedalCircle([at(0), at(90)]), null, 'dwa punkty to za mało');
});

t('bezruch czy jazda: bez wyboru silnik pyta i nie radzi o wysokości siodła, gdy odpowiedź od tego zależy', () => {
  const run = (o, cfg) => F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: 180 }, o)).pts, phase: 'bottom' }], Object.assign({ style: 'endurance' }, cfg));
  // kolano ok. 23°: w bezruchu dobrze, z jazdy za proste — bez wyboru nie ma rady
  let h = 697; for (let x = 660; x <= 730; x += 2) { const k = met(run({ saddleH: x }, { dynamic: false }), 'kneeBottom').value; if (Math.abs(k - 23) < Math.abs(met(run({ saddleH: h }, { dynamic: false }), 'kneeBottom').value - 23)) h = x; }
  const u = run({ saddleH: h }), md = rec(u, 'mode'), kb = met(u, 'kneeBottom');
  assert.deepStrictEqual(kb.range, [22, 40], 'bez wyboru: oba zakresy naraz');
  assert(md && md.split && md.actions.length === 2 && /W bezruchu|bezruchu/.test(md.actions[0].label) && md.actions[1].set.dynamic === true, JSON.stringify(md));
  assert(/siodło dobrze/.test(md.text) && /siodło za wysoko/.test(md.text), md.text);
  assert(u.plan.locked.height && u.plan.locked.bar && u.plan.locked.why === 'mode' && Object.values(mv(u)).every(v => !v) && !u.plan.better, 'bez milimetrów przed wyborem');
  assert(!rec(run({ saddleH: h }, { dynamic: false }), 'mode') && !mv(run({ saddleH: h }, { dynamic: false })).su);
  assert(mv(run({ saddleH: h }, { dynamic: true })).su < 0);
  // kolano bardzo zgięte: siodło za nisko w obu trybach, ale o ile — zależy od trybu, więc bez wyboru nie ma milimetrów ani ruchu
  const lo = run({ saddleH: 662 }); assert(rec(lo, 'mode').split && lo.plan.locked.height && !mv(lo).su);
  // klatka z filmu (średnie z obrotów) to zawsze jazda — bez pytania
  const sd = { mean: 0, sd: 1, n: 12 }, film = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom', avg: { kneeFlex: sd } }], { style: 'endurance' });
  assert(!rec(film, 'mode') && met(film, 'kneeBottom').range[0] === 30);
});

t('pięta i palce z modelu pozy przeniesione na podeszwę: tak samo dla jazdy w lewo i w prawo', () => {
  const S = { h: { x: 100, y: 300 }, L: 200, th: 6 / 57.2958 }, u = { x: Math.cos(S.th), y: Math.sin(S.th) }, n = { x: u.y, y: -u.x }, at = (a, b) => ({ x: S.h.x + S.L * (a * u.x + b * n.x), y: S.h.y + S.L * (a * u.y + b * n.y) });
  // punkty, jakie daje model: pięta 6,5% przed tyłem i 11,5% nad podeszwą, palce w kierunku o 12° bardziej w dół, 75% długości dalej
  const heel = at(0.065, 0.115), a = S.th + 12 / 57.2958, toe = { x: heel.x + 0.75 * S.L * Math.cos(a), y: heel.y + 0.75 * S.L * Math.sin(a) }, ank = at(0.25, 0.4), m = p => ({ x: 1000 - p.x, y: p.y });
  for (const leg of [0, S.L / F.POSE_SOLE.leg]) for (const f of [p => p, m]) {
    const s = F.sole(f(ank), f(heel), f(toe), leg), d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    assert(d(f(s.heel), S.h) < 0.01 && d(f(s.toe), at(1, 0)) < 0.01 && d(f(s.axle), at(0.695, -0.13)) < 0.01, JSON.stringify(s));
  }
  assert(F.sole(null, heel, toe) === null);
});
t('ruch siodła i kierownicy poniżej 5 mm to „zostaw”', () => {
  for (let h = 660; h <= 690; h += 1) {
    const r = F.analyze([{ kind: 'side', pts: F.demo({ saddleH: h, crankDeg: 180 }).pts, phase: 'bottom' }, { kind: 'side', pts: F.demo({ saddleH: h, crankDeg: 0 }).pts, phase: 'top' }], { style: 'endurance', dynamic: true });
    if (r.plan) for (const v of Object.values(r.plan.move)) assert(v === 0 || Math.abs(v) >= 5, `${h}: ${JSON.stringify(r.plan.move)}`);
  }
});

t('jazda: stopa obraca się o ±22°, więc kolano szacowane z innego położenia korby trafia blisko 6:00 (24.12)', () => {
  const run = (deg, o, dynamic = true) => met(F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: deg, ride: true, saddleH: 690 }, o)).pts, phase: 'auto' }], { style: 'endurance', dynamic }), 'kneeBottom');
  const v = run(180).value; near(F.sideMetrics(F.demo({ crankDeg: 180, ride: true }).pts, {}).v.foot, 12, 3, 'stopa na dole w jeździe');
  for (const deg of [125, 140, 165, 200, 225]) { const k = run(deg); assert(k.value != null, String(deg)); near(k.value, v, 1.5, 'szacunek z ' + deg + '°'); }
  assert(Math.abs(run(140, {}, false).value - v) > 4, 'w bezruchu zostaje stary, mniejszy obrót stopy');
});

t('jedna martwa strefa: kolor, ruch i priorytety zmieniają się w tym samym miejscu; dla szacunku jest podwójna', () => {
  const at = (h, deg, phase) => F.analyze([{ kind: 'side', pts: F.demo({ saddleH: h, crankDeg: deg }).pts, phase }], { style: 'endurance', dynamic: true });
  let seen = { edge: 0, out: 0 };
  for (let h = 630; h <= 720; h += 1) {
    const r = at(h, 180, 'bottom'), kb = met(r, 'kneeBottom'), ch = !!mv(r).su, fo = r.focus.some(f => f.id === 'kneeBottom');
    if (kb.zone !== 'out') { if (kb.zone === 'edge') seen.edge++; assert(!ch && !fo, `${kb.zone} ${kb.text}: bez zmiany (${mv(r).su} mm)`); }
    else { seen.out++; assert(ch && fo, `poza strefą ${kb.text}: zmiana i priorytet (${mv(r).su} mm)`); }
  }
  assert(seen.edge >= 3 && seen.out >= 10, JSON.stringify(seen));
  // pojedyncza klatka z jazdy: noga ma 3° martwej strefy, film 2°; zdjęcie w bezruchu 5° (samo słabo mówi o jeździe), a przeliczone na stopę z filmu 3°
  { const r = at(640, 180, 'bottom'); assert(met(r, 'kneeBottom').db === 3 && met(r, 'torso').db === 4 && met(r, 'torso').db0 === 2);
    const s = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom' }], { style: 'endurance', dynamic: false }); assert(met(s, 'kneeBottom').db === 5 && met(s, 'kneeTop').db === 2);
    const c = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom' }], { style: 'endurance', dynamic: false, footRide: 7 }); assert(met(c, 'kneeBottom').db === 3);
    const f = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom', avg: { kneeFlex: { mean: 0, sd: 1, n: 12 } } }], { style: 'endurance' }); assert(met(f, 'kneeBottom').db === 2 && met(f, 'torso').db === 2); }
  // szacunek z 40° obok (140°): do 6° za granicą bez rady (2 × 3°), dalej rada
  for (let h = 630; h <= 720; h += 2) {
    const r = at(h, 140, 'auto'), kb = met(r, 'kneeBottom'); if (kb.value == null) continue;
    assert(kb.est, 'szacunek'); assert.strictEqual(!!mv(r).su, kb.zone === 'out', `szacunek ${kb.text}: ${mv(r).su} mm`);
  }
});

t('kolano nad pedałem: tylko do wglądu, siodła nigdy nie rusza (24.12); zdjęcie obok 3:00 jest przeliczane', () => {
  const run = (deg, o) => F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: deg }, o)).pts, phase: 'auto' }], { style: 'endurance', dynamic: true });
  const exact = met(run(90, {}), 'kops');
  for (const deg of [70, 80, 100, 110]) { const k = met(run(deg, {}), 'kops'); assert(k.conv && !k.est, 'przeliczone z ' + deg); near(k.value, exact.value, 8, 'kolano nad osią pedału przeliczone z ' + deg + '°'); }
  const raw = d => F.sideMetrics(F.demo({ crankDeg: d }).pts, {}).v.kops; assert(Math.abs(raw(70) - raw(110)) > 40, 'surowy odczyt w tym oknie różni się o kilka centymetrów');
  const est = run(130, { saddleX: 60 }); assert(met(est, 'kops').est && est.plan.locked.fore && !mv(est).sb, 'szacunek z 40° obok: liczba jest, ruchu nie ma');
  assert.strictEqual(met(run(180, {}), 'kops').value, null);
  const fwd = run(90, { saddleX: 60 }); assert(met(fwd, 'kops').view && fwd.plan.locked.fore && fwd.plan.move.sb === 0, 'z jazdy: tylko do wglądu');
  const still = A([180, 90].map(crankDeg => ({ kind: 'side', pts: F.demo({ crankDeg, saddleX: 90 }).pts, phase: 'auto' })), { style: 'endurance' });
  assert(met(still, 'kops').zone === 'out' && met(still, 'kops').view && !(mv(still) && mv(still).sb), 'w bezruchu też ' + JSON.stringify([met(still, 'kops').value, mv(still)]));
});

t('trenażer bez kół: niewiarygodna skala z korby wyłącza milimetry zamiast dawać „siodło 933 mm”', () => {
  const d = F.demo({ crankDeg: 150 }).pts, bad = Object.assign({}, d, { pedal: { x: d.bb.x + (d.pedal.x - d.bb.x) * 0.72, y: d.bb.y + (d.pedal.y - d.bb.y) * 0.72 } });
  const r = F.analyze([{ kind: 'side', pts: bad, phase: 'auto' }], { style: 'endurance', dynamic: true });
  assert(rec(r, 'scalebad') && met(r, 'saddleH').value == null && met(r, 'kops').value == null, JSON.stringify(r.recs.map(x => x.id)));
  assert(met(r, 'torso').value != null && met(r, 'kneeBottom').value != null, 'kąty zostają');
  assert(r.plan == null || Object.values(mv(r)).every(v => !v), 'żadnych milimetrów: ' + JSON.stringify(mv(r)));
  assert(!rec(F.analyze([{ kind: 'side', pts: d, phase: 'auto' }], { style: 'endurance', dynamic: true }), 'scalebad'));
});

t('zamknięte biodro: kierownica w górę albo do tyłu, nigdy odwrotnie; w uwagach nic o korbie', () => {
  // niska pozycja w dolnym chwycie: biodro poniżej minimum
  let hit = 0;
  for (const torso of [18, 20, 22, 24, 26, 28, 30, 32]) for (const spacers of [-40, 0, 40]) for (const saddleX of [0, 40]) for (const grip of ['hoods', 'drops']) for (const style of ['endurance', 'race']) {
    const r = F.analyze([175, 5, 90].map(crankDeg => ({ kind: 'side', pts: F.demo({ torso, spacers, saddleX, crankDeg }).pts, phase: 'auto' })), { style, grip, dynamic: false });
    const ht = met(r, 'hipTop'); for (const x of r.recs) assert(!/korb[ayęą]? (krót|za dług)|krótsz\w+ korb/i.test(x.title + ' ' + x.text), 'korba w uwadze: ' + x.title);
    if (!(ht.value != null && ht.range && ht.zone === 'out') || rec(r, 'style')) continue; // pozycja aero: najpierw wybór stylu, bez ruchu kierownicy
    hit++; const m = mv(r); assert(m.bu > 0 || m.bf < 0, `biodro ${ht.text} bez ruchu, który je otwiera: ${JSON.stringify(m)}`); assert(r.plan.after.hipTop > r.plan.now.hipTop + 0.5, `biodro ${r.plan.now.hipTop} → ${r.plan.after.hipTop}`);
  }
  assert(hit >= 4, 'przypadków z zamkniętym biodrem: ' + hit);
});

t('stopa poza typowym zakresem: wysokość siodła liczona przy typowym ułożeniu stopy, kąty do wglądu jak na zdjęciu', () => {
  const run = (o, dynamic = false) => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), { style: 'endurance', dynamic });
  const a = run({ saddleH: 660, foot: -32 }), k = met(a, 'kneeBottom').value, p = a.plan; // pięta niżej niż palce: kolano wychodzi prostsze
  assert(met(a, 'foot').value < -5 && p.foot && p.foot.to === -2 && p.foot.now > k + 4 && p.now.kneeBottom === k && p.move.su > -26, /* do środka normy */ JSON.stringify({ k, foot: p.foot, move: p.move }));
  const b = run({ saddleH: 680, foot: 14 }); assert(b.plan.foot && b.plan.foot.to === 28 && b.plan.foot.now < met(b, 'kneeBottom').value - 1, 'palce mocno w dół: kolano przy typowej stopie prostsze');
  assert.strictEqual(run({ saddleH: 660, foot: -10 }).plan.foot, null); // stopa w typowym zakresie — nic nie przeliczam
  // w jeździe (24.12) stopa to sposób pedałowania: liczy się kolano takie, jakie jest, więc kolano w normie nie rusza siodła przy żadnej stopie
  for (const foot of [-32, 14]) { const q = run({ saddleH: 660, foot }, true); assert.strictEqual(q.plan.foot, null); if (met(q, 'kneeBottom').zone === 'ok') assert(!q.plan.move.su, JSON.stringify([foot, met(q, 'kneeBottom').value, q.plan.move])); }
});

t('kierownica na zdjęciach: do 2° poza normą „zostaw”, 2–4° to granica (stoi, a near mówi, co wyjdzie, gdy film to potwierdzi), dalej rusza; film rusza od 2° (24.12, decyzja właściciela)', () => {
  const pts = torso => F.demo({ torso, stem: 90, spacers: 160, saddleH: 690 }).pts, at = (torso, cfg) => side({ torso, stem: 90, spacers: 160, saddleH: 690 }, Object.assign({ style: 'race' }, cfg)), bar = r => [r.plan.move.bf, r.plan.move.bu];
  for (const v of [50, 51, 52, 52.4]) { const r = at(v); assert.deepStrictEqual(bar(r), [0, 0]); assert.strictEqual(r.plan.near, null, String(v)); }
  for (const v of [52.6, 53, 54, 54.4]) {
    const r = at(v), n = r.plan.near; assert.deepStrictEqual(bar(r), [0, 0], String(v)); assert(n && n.move.bu < -25 && !n.move.bf && !n.move.su, JSON.stringify(n)); assert.strictEqual(met(r, 'torso').zone, 'edge'); assert(!r.focus.some(f => f.id === 'torso'));
    assert.deepStrictEqual(n.out.map(o => [o.id, Math.round(o.value), o.range]), [['torso', Math.round(v), [35, 50]]]); near(n.after.torso, 50, 1, 'po ruchu'); assert.strictEqual(r.plan.after.torso, r.plan.now.torso, 'odłożony ruch nie wchodzi do kątów po zmianie');
    assert(!r.plan.better, 'na granicy bez drugiej podpowiedzi w milimetrach');
  }
  for (const v of [54.6, 56]) { const r = at(v); assert(r.plan.move.bu < -40 && !r.plan.near, JSON.stringify([v, r.plan.move])); assert.strictEqual(met(r, 'torso').zone, 'out'); }
  // z filmu (średnia z obrotów) próg zostaje 2°: tam o drugi film prosi simulate.js
  const film = v => F.analyze([{ kind: 'side', pts: pts(v), phase: 'bottom', avg: { torso: { mean: 0, sd: 1, n: 12 } } }], { style: 'race', dynamic: true }).plan; assert(film(53).move.bu < -25 && !film(53).near);
  // ruch wstrzymany przez odbicie w lustrze też jest granicą, a nie „zostaw”: jeden przebieg 54,4°, drugi 54,6°
  const held = at(54.6, { force: [0, 0, 0, 0] }); assert.deepStrictEqual(bar(held), [0, 0]); assert(held.plan.near && held.plan.near.move.bu < -40);
  // prawie proste ręce i bark do nadgarstka 75°, czyli 5° pod normą: ten kąt przy prostych rękach kierownicy nie rusza, więc nie może też zasłonić granicy tułowia
  const str = (torso, style) => side({ torso, stem: 10, spacers: 100, saddleH: 690, arm: 275 }, { style: style || 'race' }), o = str(53);
  assert(met(o, 'elbow').value > 170 && met(o, 'shoulderWrist').zone === 'out' && o.plan.armsLock && o.plan.elbowTip); assert.deepStrictEqual(bar(o), [0, 0]); assert(o.plan.near && o.plan.near.move.bu < -25 && o.plan.near.out.map(q => q.id).join() === 'torso', JSON.stringify(o.plan.near));
  assert.strictEqual(str(52).plan.near, null, '52°: „zostaw”'); assert.deepStrictEqual(bar(str(52)), [0, 0]); assert(str(56).plan.move.bu < -40 && !str(56).plan.near, '56°: ruch'); assert.strictEqual(str(53, 'endurance').plan.near, null);
  // przy ugiętych łokciach bark do nadgarstka 5° pod normą to już nie granica: ruch zostaje cały, razem z tułowiem 53°
  const bent = side({ torso: 52.5, stem: -10, spacers: 90, saddleH: 690 }, { style: 'race' }); assert(met(bent, 'elbow').value < 165 && met(bent, 'shoulderWrist').value < 75 && !bent.plan.near && bent.plan.move.bu < -25, JSON.stringify(bent.plan.move));
  // prosta kierownica w endurance: ten sam kolarz jest w normie, więc cisza
  assert.strictEqual(at(53, { style: 'endurance' }).plan.near, null);
});

t('siodło nad kierownicą po ruchu: kierownica w dół i siodło w górę zwiększają liczbę (24.12: „~5 mm, 31 mm w dół” wyglądało na wyjście poza −20)', () => {
  const o = { torso: 56, stem: 90, spacers: 160, saddleH: 690 }, r = side(o, { style: 'race' }), d = met(r, 'drop'), P = r.plan; assert(d.range && d.value != null && P.move.bu < 0);
  near(P.now.drop, d.value, 1e-9, 'teraz'); near(P.after.drop, d.value - P.move.bu + P.move.su * Math.sin(73.5 * Math.PI / 180), 2, 'po ruchu'); assert(P.after.drop > P.now.drop + 30);
  const n = side(Object.assign({}, o, { torso: 53 }), { style: 'race' }).plan; near(n.after.drop, n.now.drop, 1e-9, 'na granicy nic się nie rusza'); near(n.near.after.drop, n.now.drop - n.near.move.bu, 1e-9, 'a po potwierdzeniu — tak');
  const up = side({ saddleH: 640 }, { style: 'endurance' }).plan; assert(up.move.su > 5 && up.after.drop > up.now.drop + 0.8 * up.move.su - up.move.bu, JSON.stringify([up.move, up.now.drop, up.after.drop]));
});

t('estymacja łączna ze zdjęć: siodło i kierownica naraz, krok po kroku na modelu, kąty po zmianach w zakresach', () => {
  const run = (o, cfg, degs) => F.analyze((degs || [176, 4, 88]).map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true }, cfg));
  const inR = (v, r, db) => (r[0] == null || v >= r[0] - db) && (r[1] == null || v <= r[1] + db);
  // siodło za nisko: plan podnosi siodło i kolano na dole wraca do zakresu
  const lo = run({ saddleH: 650 }), pl = lo.plan, kb = lo.metrics.find(m => m.id === 'kneeBottom');
  assert(pl && pl.move.su > 10 && inR(pl.geo.kneeBottom, kb.range, 0.5), JSON.stringify(pl && pl.move) + ' ' + (pl && pl.after.kneeBottom));
  assert(pl.now.kneeBottom === kb.value && Number.isInteger(pl.move.su), 'kroki co 1 mm');
  // kierownica za nisko: plan podnosi kierownicę, tułów i biodro idą w górę
  const bar = run({ torso: 30, spacers: -60 }), pb = bar.plan;
  assert(pb.move.bu > 30 && pb.after.torso > pb.now.torso + 5 && pb.after.hipTop > pb.now.hipTop, JSON.stringify(pb.move));
  // kąt w zakresie nie wychodzi z niego przez ruch; kąt poza zakresem nie robi się gorszy
  for (const r of [lo, bar, run({ saddleH: 720 }), run({ saddleX: 50 })]) for (const k in r.plan.after) {
    const m = r.metrics.find(q => q.id === k), db = k === 'kops' ? 10 : 2;
    if (k === 'shoulder') continue; // bark (waga 0,5, praktyka): kierownica w górę dla tułowia może go zepchnąć pod dolną granicę — silnik to dopuszcza (22.12)
    if (inR(m.value, m.range, 0)) assert(inR(r.plan.after[k], m.range, db + 0.2), `${k} ${m.value} → ${r.plan.after[k]}`);
  }
  // wszystko w zakresie: zero ruchu
  let ok = null; for (const torso of [44, 46, 48]) for (const h of [684, 690, 696]) { const r = run({ torso, saddleH: h, stem: 100, spacers: 10 }); if (!r.focus.length && r.metrics.filter(m => m.w && m.range && m.value != null).every(m => m.zone !== 'out')) { ok = r; break; } }
  if (ok) assert(!ok.plan.move.su && !ok.plan.move.sb && !ok.plan.move.bf && !ok.plan.move.bu, JSON.stringify(ok.plan.move));
  // przód–tył tylko z pomiaru przy 3:00: bez zdjęcia z przodu siodło nie idzie do przodu ani do tyłu
  const nf = run({ saddleX: 50 }, {}, [176, 4]); assert(nf.plan.locked.fore && nf.plan.move.sb === 0);
  // łokieć prawie prosty: kierownica nie idzie do przodu
  const lk = run({ torso: 35, spacers: -70, arm: 300, stem: 100 }); if (lk.metrics.find(m => m.id === 'elbow').value >= F.ELBOW_FULL) assert(lk.plan.move.bf <= 0, JSON.stringify(lk.plan.move));
  if (lk.plan.after.elbow >= F.ELBOW_FULL && lk.plan.move.bf > -5) assert(lk.plan.elbowTip, 'rada: ugnij łokcie');
  // rower z kołami: najpierw samo siodło; kierownica tylko gdy siodłem nie da się wprowadzić kątów do normy
  const sd = run({ saddleH: 650, torso: 47 }); assert(!sd.plan.move.bf && !sd.plan.move.bu && sd.plan.move.su > 0, JSON.stringify(sd.plan.move));
  const up = run({ torso: 64 }); assert(up.plan.move.bu < 0 || up.plan.move.bf > 0, JSON.stringify(up.plan.move));
  // film 7: tułów w normie, poza normą tylko łokieć (albo bark) — kierownica zostaje, choć rachunek bez tej zasady chciał ją ruszyć
  for (const stem of [20, 60, 80]) {
    const f7 = run({ torso: 44, saddleH: 690, stem, spacers: 10 }), out = f7.metrics.filter(m => m.w && m.range && m.value != null && m.zone === 'out').map(m => m.id);
    assert(out.every(id => id === 'elbow' || id === 'shoulder') && !f7.plan.move.bf && !f7.plan.move.bu, JSON.stringify({ out, move: f7.plan.move }));
    if (f7.plan.barDropped) assert(Math.abs(f7.plan.barDropped.bf) >= 3 || Math.abs(f7.plan.barDropped.bu) >= 3);
  }
  // tułów w normie nie rusza siodła (22.12, klatki z filmu 7: tułów 42° w ówczesnej normie 40–55 obniżał siodło o 16 mm)
  for (const torso of [46, 47, 48]) {
    const r = run({ torso, saddleH: 690, stem: 60, spacers: 10 }), kbv = r.metrics.find(m => m.id === 'kneeBottom'), tv = r.metrics.find(m => m.id === 'torso');
    if (kbv.zone === 'ok' && tv.zone === 'ok') assert(Math.abs(r.plan.move.su) < 3 && !r.plan.move.bf && !r.plan.move.bu, JSON.stringify({ torso: tv.value, move: r.plan.move }));
  }
  // kolano na dole w normie, ale kilka stopni od środka — w niepewności pomiaru ze zdjęć (±3°) siodło zostaje
  const mid = run({ saddleH: 690, torso: 46, stem: 60, spacers: 10 }), kbm = mid.metrics.find(m => m.id === 'kneeBottom');
  if (Math.abs(kbm.value - (kbm.range[0] + kbm.range[1]) / 2) <= kbm.pm) assert(Math.abs(mid.plan.move.su) < 3, JSON.stringify(mid.plan.move));
})

t('estymacja: kolano na dole pilnuje siodła, proste ręce nie ciągną kierownicy ani siodła (22.12: film 5 i zdjęcia ze statywu)', () => {
  const run = (o, cfg) => F.analyze([180, 4, 90].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true }, cfg));
  let n = 0, up = 0, arms = 0, lock = 0;
  for (const dynamic of [true, false]) for (let h = 640; h <= 720; h += 10) for (const [torso, stem, spacers] of [[36, 120, 10], [44, 60, 10], [40, 20, 90], [50, 100, -30], [46, 130, 60], [44, -20, -20], [46, -20, -140]]) {
    const r = run({ saddleH: h, torso, stem, spacers }, { dynamic }), p = r.plan, met = id => r.metrics.find(m => m.id === id), m = p.move, kb = met('kneeBottom').value, [lo, hi] = met('kneeBottom').range, a = p.geo.kneeBottom, mg = 0.3 * (hi - lo), el = met('elbow'), ko = met('kops');
    const tag = JSON.stringify({ dynamic, h, torso, stem, spacers, kb, a, el: el.value, m }), near = q => q.value >= q.range[0] - 2 && q.value <= q.range[1] + 2; n++;
    if (kb >= lo && kb <= hi) assert(a >= lo - 1 && a <= hi + 1, 'kolano na dole w normie zostaje w normie ' + tag);
    // siodło w górę dla kolana u góry nie wpycha kolana na dole w dolny brzeg normy (film 5: 28 mm w górę dawało 31° przy normie 33–43)
    if (m.su > 0 && kb > lo + mg) { up++; assert(a >= lo + mg - 0.6, 'w brzeg normy ' + tag); }
    // kierownica do przodu najwyżej o zapas rąk do 165° (24.12) — zmianę zasięgu przejmują bark i łokieć, a nie tułów
    const left = F.armReserve(300, 265, Math.sqrt(300 ** 2 + 265 ** 2 - 2 * 300 * 265 * Math.cos(el.value * Math.PI / 180)), el.range); assert(m.bf <= left + 0.5, `zapas rąk ${left} ` + tag);
    if (el.value < F.elbowFull(el.range)) continue; arms++;
    assert(m.bf <= 0 && (m.sb <= 0 || ko.value > ko.range[1]), 'dłonie dalej od biodra przy prostych rękach ' + tag);
    if (p.armsLock) { lock++; assert(p.armsLock.value < 78 && p.out.includes('shoulderWrist'), tag); if (!m.su && near(met('hipTop')) && near(met('torso'))) assert(!m.bu && !m.bf, 'kierownica tylko dla barku do nadgarstka ' + tag); }
  }
  assert(n > 100 && up > 5 && arms > 20 && lock > 5, JSON.stringify({ n, up, arms, lock }));
})

t('kierownica do przodu: najwyżej o zapas rąk, a gdy na nim staje, mówią to szczegóły (24.12)', () => {
  near(F.armReserve(300, 260, Math.sqrt(300 ** 2 + 260 ** 2 - 2 * 300 * 260 * Math.cos(155 * Math.PI / 180)), [140, 170]), 9, 1.5, 'od 155° do 165°'); let at = 0, far = 0;
  for (const torso of [36, 40, 44, 48, 52]) for (const arm of [280, 300, 320, 340]) for (const spacers of [-40, 0, 40]) {
    const r = F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, torso, arm, spacers, stem: -40 }).pts, phase: 'auto' })), { style: 'race', dynamic: true }), p = r.plan, b = p.better, el = met(r, 'elbow').value, left = F.armReserve(arm, 265, Math.sqrt(arm ** 2 + 265 ** 2 - 2 * arm * 265 * Math.cos(el * Math.PI / 180)), [140, 170]), tag = JSON.stringify({ torso, arm, spacers, el, left, m: p.move, b: b && b.move, reach: p.reach });
    assert(p.move.bf + (b ? b.move.bf : 0) <= left + 0.5, tag); if (p.move.bf > 5) far++; if (p.reach != null) { at++; near(p.reach, left, 1, tag); }
  }
  assert(at >= 1 && far >= 1, JSON.stringify({ at, far }));
});
t('łokieć 163° i 167° na tym samym rowerze dają tę samą wysokość kierownicy: zapas rąk nie zostawia tułowia poza normą (24.12)', () => {
  const plan = (o, el) => { let lo = 230, hi = 440; const at = arm => [178, 2, 90].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d, arm, ride: true }, o)).pts, phase: 'auto' }));
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (F.sideMetrics(at(m)[0].pts, {}).v.elbow > el) lo = m; else hi = m; } return F.analyze(at(lo), { style: 'endurance', dynamic: true }).plan; };
  for (const [o, dir] of [[{ torso: 60, spacers: 80, stem: -30 }, -1], [{ torso: 50, spacers: 30, stem: -70 }, 0], [{ torso: 39, spacers: -40, stem: -60 }, 1]]) {
    const a = plan(o, 163), b = plan(o, 167), tag = JSON.stringify([o, a.move, b.move]); assert(a.reach != null && !!b.armsLock, tag); near(a.move.bu, b.move.bu, 3, tag); assert.strictEqual(Math.abs(a.move.bu) < 5 ? 0 : Math.sign(a.move.bu), dir, tag);
  }
  // tułów 42°, czyli 3° poza normą, i bark do nadgarstka 5–6° pod nią: przy obu łokciach „na granicy” z tym samym ruchem, a nie raz milimetry, raz film
  const e = [163, 167].map(el => plan({ torso: 42, spacers: -40, stem: -60 }, el)); for (const p of e) assert(!p.move.bu && !p.move.bf && p.near && p.near.move.bu > 20, JSON.stringify([p.move, p.near])); near(e[0].near.move.bu, e[1].near.move.bu, 3, 'ten sam odłożony ruch');
});

t('estymacja: mniej ruchów, ale nie większe; mały ruch zostaje, gdy wyrównuje duży (23.12)', () => {
  const plan = (o, cfg) => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance' }, cfg)).plan;
  // było: siodło 26 mm w górę i kierownica 76 mm w górę — zamiast kierownicy 5 mm bliżej, przy tych samych kątach w normie
  const a = plan({ saddleH: 647, saddleX: -20, torso: 49, foot: -14 }, { dynamic: true });
  assert(Math.abs(a.move.bu) + Math.abs(a.move.bf) <= 12 && a.penalty < 0.3, JSON.stringify([a.move, a.penalty]));
  // siodło daleko z tyłu i kolano 60 mm za osią pedału: przód–tył zostaje, bo tej reguły nie potwierdzają badania (24.12)
  const b = plan({ saddleH: 705, saddleX: -50, torso: 44, foot: -6 }, { dynamic: false }); assert(b.move.sb === 0 && b.locked.fore, JSON.stringify(b.move));
  let n = 0; // żadnego ruchu poniżej 5 mm, a po zmianie nie dalej od normy niż teraz
  for (let h = 640; h <= 720; h += 16) for (const saddleX of [-40, 0, 40]) for (const torso of [36, 46, 54]) for (const dynamic of [true, false]) {
    const p = plan({ saddleH: h, saddleX, torso, foot: -6 }, { dynamic }), tag = JSON.stringify([h, saddleX, torso, dynamic, p.move, p.penaltyNow, p.penalty]); n++;
    assert(Object.values(p.move).every(v => !v || Math.abs(v) >= 5) && p.penalty <= p.penaltyNow + 0.6, tag);
  }
  assert(n > 100, String(n));
});

t('siodło ustawia noga, kierownicę tułów i ręce: wyścig i endurance dają to samo siodło (23.12)', () => {
  assert.deepStrictEqual(F.STYLES.race.knee, F.STYLES.endurance.knee); let n = 0, bars = 0;
  for (const saddleH of [645, 670, 695, 715]) for (const saddleX of [-40, 0, 40]) for (const torso of [34, 44, 54]) for (const dynamic of [true, false]) {
    const shots = [176, 4, 88].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, saddleH, saddleX, torso }).pts, phase: 'auto' })), run = style => F.analyze(shots, { style, dynamic }).plan;
    const e = run('endurance'), r = run('race'), tag = JSON.stringify([saddleH, saddleX, torso, dynamic, e.move, r.move]); n++;
    assert(e.move.su === r.move.su && e.move.sb === r.move.sb, 'siodło zależy od stylu ' + tag); if (e.move.bu !== r.move.bu || e.move.bf !== r.move.bf) bars++;
    // kolano daleko za pedałem nigdy nie cofa siodła, a daleko przed nim — nie przesuwa go do przodu
    if (!dynamic && e.now.kops != null) assert(!(e.now.kops < -60 && e.move.sb > 0) && !(e.now.kops > 20 && e.move.sb < 0), 'siodło w złą stronę ' + tag);
  }
  assert(n > 60 && bars > 10, JSON.stringify({ n, bars })); // styl ma ruszać kierownicę
});

t('wybrane tri, a zdjęcie z klamek (prawie proste ręce): pytam o rower, zamiast przesuwać podłokietniki o 80 mm', () => {
  const r = side({ torso: 45, arm: 300 }, { style: 'tt' }); assert(met(r, 'elbow').value > 135, String(met(r, 'elbow').value));
  const q = rec(r, 'style'); assert(q && q.actions.map(a => a.set.style).join() === 'endurance,race'); assert(!r.plan || (r.plan.locked.bar && !r.plan.move.bf && !r.plan.move.bu), JSON.stringify(r.plan && r.plan.move));
  assert(!rec(side({ torso: 45, arm: 300 }, { style: 'race' }), 'style'), 'na szosie proste ręce to nie jest zły rodzaj roweru');
});

t('normy (audyt 23.12, kolano od środka stawu 24.12): noga i łokieć mają te same normy na każdym rowerze, od stylu zależy tułów', () => {
  const S = F.STYLES, all = ['race', 'endurance', 'tt', 'xc', 'mtb'], road = all.filter(k => k !== 'tt');
  for (const k of all) { assert.deepStrictEqual(S[k].knee, [22, 32], k); assert.deepStrictEqual(S[k].kneeTop, [null, 115], k); assert(S[k].hipMax == null, k); }
  for (const k of road) { assert.deepStrictEqual(S[k].elbow, [140, 170], k); assert.deepStrictEqual(S[k].kops, [-40, 0], k); assert.deepStrictEqual(S[k].hip, [S[k].torso[0] + 18, S[k].torso[1] + 18, 1], 'biodro = tułów + 18° ' + k); }
  assert.deepStrictEqual(S.tt.hip, [41, 51, 1]); assert(S.tt.kops === null); assert.deepStrictEqual(all.map(k => S[k].torso), [[35, 50], [45, 55], [15, 25, -1], [45, 55], [50, 60]]);
  for (const [r, e] of [['race', 'endurance'], ['xc', 'mtb']]) for (const i of [0, 1]) assert(S[r].torso[i] < S[e].torso[i] && S[r].hip[i] < S[e].hip[i], `wyścig nie sięga wyżej niż endurance: ${r}`);
  // kolano nad pedałem nie rusza siodła, choćby było daleko poza dawnym zakresem
  const run = x => F.analyze([176, 4, 90].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, saddleH: 691, saddleX: x, torso: 45, stem: 60 }).pts, phase: 'auto' })), { style: 'endurance', dynamic: false });
  let b = 0; for (let x = 40; x <= 100; x += 5) { const r = run(x), k = met(r, 'kops').value; if (k < -61) b++; assert(r.plan.move.sb === 0, `${k} ${JSON.stringify(r.plan.move)}`); }
  assert(b > 1, String(b));
});

t('strona, po której kąt nie rusza roweru: otwarte biodro jest dobre, a niski tułów w tri „na granicy” (24.12)', () => {
  const hip = F.STYLES.endurance.hip, tri = F.STYLES.tt.torso, z = (v, r) => F.zoneOf(v, r, '°'), x = (v, r) => F.excess(v, r, '°');
  assert.deepStrictEqual([90, 74, 73, 63, 62, 61, 60].map(v => z(v, hip)), ['ok', 'ok', 'ok', 'ok', 'edge', 'edge', 'out']); assert.deepStrictEqual([90, 60, 55].map(v => x(v, hip)), [0, 1, 6]);
  assert.deepStrictEqual([5, 14, 15, 25, 27, 28].map(v => z(v, tri)), ['edge', 'edge', 'ok', 'ok', 'edge', 'out']); assert.deepStrictEqual([5, 30].map(v => x(v, tri)), [0, 3]);
  // ta sama strona przechodzi przez chwyty i przez zapis do result.json
  assert.deepStrictEqual(JSON.parse(JSON.stringify(F.rangesFor({ style: 'endurance', grip: 'tops' }).hipTop)), [67, 77, 1]);
});
t('wysoki tułów na szosie: kierownica w dół tylko do normy tułowia, a otwarte biodro samo jej nie obniża (24.12)', () => {
  const run = o => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d, saddleH: 690, stem: 60, spacers: 60 }, o)).pts, phase: 'auto' })), { style: 'endurance', dynamic: true });
  let open = 0; for (const torso of [50, 52, 54, 56]) for (const saddleX of [-60, -30, 0]) { const r = run({ torso, saddleX }), h = met(r, 'hipTop'), m = mv(r); if (h.value > 75) { open++; assert.strictEqual(h.zone, 'ok'); assert(m.bu >= 0, JSON.stringify([torso, h.value, m])); } }
  assert(open >= 3, String(open));
});
t('mocno ugięte łokcie: tułów i biodro liczone razem przy łokciu w normie, więc sobie nie przeczą (24.12)', () => {
  const r = F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, torso: 42, stem: 80, spacers: 130, saddleH: 690 }).pts, phase: 'auto' })), { style: 'endurance', dynamic: true }), to = met(r, 'torso'), h = met(r, 'hipTop');
  assert(to.norm && h.norm && Math.abs((h.norm.value - h.value) - (to.norm.value - to.value)) < 0.01, JSON.stringify([to.norm, h.norm])); assert(h.zone !== 'ok' && h.dzone === 'ok' && to.dzone === 'ok', JSON.stringify([h.value, h.norm])); assert(!mv(r).bu, JSON.stringify(mv(r)));
});
t('tri: niski tułów przy otwartym biodrze zostaje i dostaje uwagę, a ciasne biodro podnosi podłokietniki (24.12)', () => {
  // ramię prawie pionowo, przedramię poziomo; saddleX < 0 — siodło do przodu
  const run = (torso, saddleX) => F.analyze([176, 4, 88].map(d => { const p = F.demo({ crankDeg: d, torso, saddleX, saddleH: 690 }).pts, S = p.shoulder, E = { x: S.x + 28, y: S.y + 147 }; return { kind: 'side', pts: Object.assign({}, p, { elbow: E, wrist: { x: E.x + 134, y: E.y - 10 } }), phase: 'auto' }; }), { style: 'tt', dynamic: true });
  const a = run(12, -120), h = met(a, 'hipTop').value; assert(h >= 39 && met(a, 'torso').zone === 'edge' && rec(a, 'low') && !mv(a).bu, JSON.stringify([h, mv(a)]));
  const b = run(18, 0); assert(met(b, 'hipTop').value < 38 && mv(b).bu > 10 && !mv(b).bf && b.plan.after.hipTop > 40, JSON.stringify([met(b, 'hipTop').value, mv(b), b.plan.after]));
  const c = run(20, -90); assert(!rec(c, 'low') && met(c, 'torso').zone === 'ok' && !mv(c).bu, JSON.stringify([met(c, 'hipTop').value, mv(c)]));
});

t('podpowiedź „można lepiej”: ruch ku środkowi normy, gdy nic nie trzeba ruszać (23.12)', () => {
  const run = (o, cfg) => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d, arm: 330, forearm: 290 }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true }, cfg));
  let hints = 0, quiet = 0, bar = 0, need = 0;
  for (const style of ['endurance', 'race', 'mtb']) for (const dynamic of [true, false]) for (let h = 662; h <= 719; h += 3) for (const torso of [36, 41, 46, 52]) for (const stem of [60, 110]) {
    const r = run({ saddleH: h, torso, stem }, { style, dynamic }), p = r.plan, b = p.better, tag = JSON.stringify({ style, dynamic, h, torso, stem, move: p.move, b }), rg = id => met(r, id).range, mid = id => (rg(id)[0] + rg(id)[1]) / 2, kb = p.now.kneeBottom, d = Math.abs(kb - mid('kneeBottom'));
    if (p.move.su) { need++; assert(Math.abs(p.geo.kneeBottom - mid('kneeBottom')) <= 1.6, 'ruch konieczny prowadzi do środka ' + tag); }
    if (!b) { quiet++; if (dynamic && !p.move.su && !p.move.sb && p.now.kneeTop < 112) assert(d <= 3.6, 'daleko od środka, a podpowiedzi nie ma ' + tag); continue; }
    hints++; for (const k of ['su', 'sb', 'bf', 'bu']) assert(b.move[k] % 5 === 0 && Math.abs(b.move[k]) <= 30, tag);
    // podpowiedź jest tylko dla części, której nie trzeba ruszać, poprawia co najmniej jeden kąt o 2° i nie wyprowadza nogi z normy
    assert(!(b.saddle && (p.move.su || p.move.sb)) && !(b.bar && (p.move.bf || p.move.bu)), tag);
    assert(dynamic || !b.saddle, 'z samego zdjęcia w bezruchu nie ma podpowiedzi dla siodła ' + tag);
    if (b.saddle) { assert(b.saddle.some(g => Math.abs(g.now - g.mid) - Math.abs(g.after - g.mid) >= 1.2), tag); assert(b.after.kneeBottom >= rg('kneeBottom')[0] && b.after.kneeBottom <= rg('kneeBottom')[1] && (b.after.kneeTop <= 115.6 || b.after.kneeTop <= p.now.kneeTop), tag); }
    if (b.bar) { bar++; assert(!b.move.bf !== !b.move.bu, 'jeden ruch kierownicy ' + tag); assert(b.bar.every(g => Math.abs(g.after - g.mid) < Math.abs(g.now - g.mid) + 1.2), tag); }
  }
  assert(hints > 100 && quiet > 40 && bar > 10 && need > 20, JSON.stringify({ hints, quiet, bar, need }));
  // siodło w podpowiedzi też nie zależy od stylu; hint — ruch potwierdzony w obu przebiegach (lustro): zero znaczy brak podpowiedzi
  const o = { saddleH: 695, torso: 44, stem: 60 }, e = run(o).plan, q = run(o, { style: 'race' }).plan; assert(e.better && e.better.move.su < 0 && e.better.move.su === q.better.move.su, JSON.stringify([e.better, q.better]));
  assert.strictEqual(run(o, { force: [0, 0, 0, 0], hint: [0, 0, 0, 0] }).plan.better, null); assert.strictEqual(run(o, { force: [0, 0, 0, 0], hint: [-5, 0, 0, 0] }).plan.better.move.su, -5);
});

t('kostka z modelu pozy przesunięta w dół goleni (kalibracja na zdjęciach)', () => {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  lm[24] = { x: 0.5, y: 0.4 }; lm[23] = lm[24]; lm[16] = { x: 0.7, y: 0.45 }; lm[15] = lm[16]; lm[12] = { x: 0.6, y: 0.2 }; lm[11] = lm[12];
  lm[26] = { x: 0.5, y: 0.6 }; lm[25] = lm[26]; lm[28] = { x: 0.5, y: 0.8 }; lm[27] = lm[28];
  const P = F.fromPose(lm, 1000, 1000, 'side'), want = 800 + 200 * F.POSE_ANKLE;
  assert(Math.abs(P.ankle.y - want) < 0.01 && Math.abs(P.ankle.x - 500) < 0.01 && P.knee.y === 600, JSON.stringify(P.ankle));
});

// 24.12.2026 (recenzja): zdjęcie w bezruchu przeliczone na stopę z jazdy
t('stopa w jeździe: każde zdjęcie przeliczane osobno, a stopa poza −2…28° zostaje, jaka jest — jak na filmie', () => {
  const ph = (o, facing = 1) => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: 180, saddleH: 665, torso: 45, facing }, o)).pts, phase: 'auto' }), run = (L, footRide) => F.analyze(L, { style: 'endurance', dynamic: false, footRide });
  const foot = o => F.sideMetrics(ph(o).pts, {}).v.foot, truth = v => F.sideMetrics(ph({ foot: v - foot({}) }).pts, {}).v.kneeFlex; // to samo ciało ze stopą jak w jeździe
  for (const [a, b] of [[-32, -6], [-20, 0], [-10, 6]]) {
    const A = run([ph({ foot: a }), ph({ foot: b })], 12), B = run([ph({ foot: a }, -1), ph({ foot: b }, -1)], 12); near(met(A, 'kneeBottom').value, truth(12), 2, 'dwie różne stopy ' + a + ' i ' + b);
    near(met(A, 'kneeBottom').value, met(B, 'kneeBottom').value, 1e-6, 'odbicie'); assert.deepStrictEqual(A.plan.move, B.plan.move); assert(!A.recs.some(r => r.id === 'twice'));
  }
  const st = { saddleH: 640, foot: -20 }, heel = run([ph(st)], -8), k = met(heel, 'kneeBottom'); assert(k.ride && k.range[0] === 30 && heel.plan.foot === null, JSON.stringify(heel.plan.foot)); // norma jazdy i kolano takie, jakie jest
  const film = F.analyze([Object.assign(ph({ saddleH: 640, foot: -20 - 8 - foot(st) }), { avg: { kneeFlex: { mean: 0, sd: 1, n: 12 } } })], { style: 'endurance', dynamic: true }); near(k.value, met(film, 'kneeBottom').value, 2, 'to samo kolano co na filmie'); near(heel.plan.move.su, film.plan.move.su, 5, 'to samo siodło co z filmu');
});
t('pytanie „w bezruchu czy z jazdy” mówi to samo co werdykt po wyborze, także przy nietypowej stopie i wpisanej stopie z jazdy (24.12)', () => {
  let n = 0, asked = 0; for (const foot of [-34, -28, -22, 0, 8]) for (const footRide of [null, 7]) for (let h = 610; h <= 700; h += 6) {
    const L = [180, 0, 90].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, saddleH: h, foot, torso: 45, stem: 70 }).pts, phase: 'auto' })), run = dynamic => F.analyze(L, { style: 'endurance', dynamic, footRide }), q = rec(run(null), 'mode'); if (!q) continue; n++;
    const su = run(false).plan.move.su, txt = q.text.match(/pedałami \(.*?\): (siodło [a-ząćęłńóśźż ]+)\. Klatka/)[1], want = su > 0 ? 'siodło za nisko' : su < 0 ? 'siodło za wysoko' : 'siodło dobrze'; if (q.split) asked++;
    assert.strictEqual(txt, want, JSON.stringify([foot, footRide, h, su, q.text])); if (!q.split) assert.strictEqual(su, 0);
  }
  assert(n > 100 && asked > 40, JSON.stringify({ n, asked }));
});
t('stopa w jeździe przy za wysokim siodle: noga nie sięga, czyli jest prosta — nigdy „zostaw”, im wyżej siodło, tym bardziej w dół (24.12)', () => {
  for (const footRide of [14, 10, 7, 3]) { let last = 0; for (let h = 683; h <= 731; h += 4) {
    const r = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180, saddleH: h, torso: 45, stem: 70 }).pts, phase: 'auto' }], { style: 'endurance', dynamic: false, footRide }), k = met(r, 'kneeBottom'), su = mv(r).su; assert(k.ride && k.range[0] === 30, JSON.stringify([footRide, h, k.value])); assert(su <= last, JSON.stringify([footRide, h, k.value, su, last])); last = su; }
    assert(last <= -39, String(last)); }
});
// 24.12.2026: to samo ujęcie zrobione dwa razy — wynik nie zależy od kolejności wczytania, a duża różnica kolana jest zgłoszona
t('dwa zdjęcia z pedałem na dole: mediana, ta sama w każdej kolejności, ostrzeżenie przy różnicy ponad 4°', () => {
  const ph = o => ({ kind: 'side', pts: F.demo(Object.assign({ torso: 44, stem: 80, spacers: 40, arm: 320 }, o)).pts, phase: 'auto' });
  const a = ph({ crankDeg: 180 }), b = ph({ crankDeg: 180, foot: -12 }), c = ph({ crankDeg: 90 }), run = L => F.analyze(L, { style: 'endurance', crank: 172.5, dynamic: false }), kb = R => R.metrics.find(m => m.id === 'kneeBottom').value;
  const one = kb(run([a, c])), two = kb(run([b, c])), R1 = run([a, b, c]), R2 = run([c, b, a]);
  assert.ok(Math.abs(one - two) > 4); assert.ok(Math.abs(kb(R1) - (one + two) / 2) < 1e-9); assert.strictEqual(kb(R1), kb(R2)); assert.deepStrictEqual(R1.plan.move, R2.plan.move);
  assert.ok(R1.recs.some(r => r.id === 'twice')); assert.ok(!run([a, c]).recs.some(r => r.id === 'twice'));
});
console.log(`\n${n} testów OK`);
