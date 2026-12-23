// node fit/test/geom.test.js
const assert = require('assert');
const F = require('../js/geom.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
// testy liczą jak dla zdjęcia w bezruchu, chyba że mówią inaczej (bez wyboru silnik pyta — osobny test)
const side = (o, cfg, phase) => F.analyze([{ kind: 'side', pts: F.demo(o).pts, phase: phase || 'auto' }], Object.assign({ dynamic: false }, cfg));
const A = (photos, cfg) => F.analyze(photos, Object.assign({ dynamic: false }, cfg));
const met = (r, id) => r.metrics.find(m => m.id === id);
const rec = (r, id) => r.recs.find(x => x.id === id);

t('kąt przy wierzchołku i położenie korby', () => {
  near(F.angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }), 90, 1e-9, 'prosty');
  near(F.angle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }), 180, 1e-9, 'półpełny');
  assert.deepStrictEqual([0, 90, 180, 270, 340, 160, 215, 45].map(F.phaseOf), ['top', 'front', 'bottom', 'back', 'top', 'bottom', 'other', 'other']);
  assert.strictEqual(F.clock(180), '6:00'); assert.strictEqual(F.clock(90), '3:00'); assert.strictEqual(F.clock(0), '12:00');
});

t('skala z koła i z korby, poziom z osi kół', () => {
  const d = F.demo({}), M = F.sideMetrics(d.pts, { bsd: 622, tire: 28, crank: 172.5 });
  near(M.mm, 2, 0.01, 'mm na piksel (przykład narysowany w skali 0,5 px/mm)');
  assert.strictEqual(M.scaleFrom, 'wheel'); assert(M.level);
  near(M.v.crankSeen, 172.5, 0.5, 'korba zmierzona skalą z koła');
  const P = Object.assign({}, d.pts); delete P.tire;
  const M2 = F.sideMetrics(P, { crank: 172.5 });
  assert.strictEqual(M2.scaleFrom, 'crank'); near(M2.mm, 2, 0.01, 'skala z korby');
  delete P.bb; assert.strictEqual(F.sideMetrics(P, {}).mm, null, 'bez koła i korby nie ma skali');
});

t('pomiary odtwarzają wymiary, z których zbudowano sylwetkę', () => {
  const o = { crankDeg: 180, torso: 41, saddleH: 700, stem: 110 }, M = F.sideMetrics(F.demo(o).pts, {});
  near(M.v.torso, 41, 0.01, 'tułów'); near(M.v.saddleH, 700, 3, 'wysokość siodła'); near(M.v.stemLen, 110, 0.5, 'mostek');
  near(M.v.crankDeg, 180, 0.01, 'korba'); assert.strictEqual(M.phase, 'bottom');
  assert(M.v.foot > 5 && M.v.foot < 35, 'stopa palcami w dół: ' + M.v.foot);
  near(M.v.setback, 700 * Math.cos(73.5 * Math.PI / 180) - 135, 2, 'nos siodła za suportem');
  near(M.v.tilt, -0.85, 0.2, 'pochylenie siodła');
});

t('rower jadący w lewo i przechylony aparat dają te same kąty', () => {
  const a = F.sideMetrics(F.demo({ facing: 1 }).pts, {}), b = F.sideMetrics(F.demo({ facing: -1 }).pts, {});
  for (const k of ['kneeFlex', 'hip', 'torso', 'shoulder', 'elbow', 'kops', 'saddleH', 'drop', 'tilt', 'crankDeg']) near(a.v[k], b.v[k], 1e-6, k);
  assert.strictEqual(b.facing, -1);
  const rot = (p, deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return { x: p.x * c - p.y * s + 300, y: p.x * s + p.y * c + 40 }; };
  const P = {}, src = F.demo({}).pts; for (const k in src) P[k] = rot(src[k], 4);
  const c = F.sideMetrics(P, {});
  for (const k of ['kneeFlex', 'torso', 'kops', 'tilt', 'crankDeg']) near(a.v[k], c.v[k], 1e-6, k + ' po obrocie zdjęcia o 4°');
  delete P.rearAxle; // bez osi kół poziom to krawędź zdjęcia — tułów przekłamany o przechył
  near(F.sideMetrics(P, {}).v.torso, a.v.torso - 4, 0.01, 'tułów bez poziomu');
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

t('siodło: za nisko → podnieś, za wysoko → opuść, o tyle, żeby kolano wróciło do zakresu', () => {
  const lo = side({ saddleH: 665 }, { style: 'endurance' }), up = rec(lo, 'saddleH');
  assert(/^Podnieś siodło/.test(up.title), up.title);
  const mm = Math.round(Math.abs(up.mm)); assert(mm >= 5 && mm <= 30, 'rozsądna wielkość: ' + mm); assert(up.step % 5 === 0 && Math.abs(up.step - mm) <= 2.5 && new RegExp(`o ${up.step} mm$`).test(up.title), 'całość z rachunku, co 5 mm, w tytule: ' + up.title);
  const afterStep = side({ saddleH: 665 + up.step }, { style: 'endurance' }); assert.strictEqual(met(afterStep, 'kneeBottom').status, 'ok', 'po przestawieniu o tyle, ile mówi tytuł, kolano jest w zakresie');
  const fixed = side({ saddleH: 665 + mm }, { style: 'endurance' });
  assert.strictEqual(met(fixed, 'kneeBottom').status, 'ok', 'po podniesieniu kolano w zakresie: ' + met(fixed, 'kneeBottom').text);
  const hi = side({ saddleH: 712 }, { style: 'endurance' });
  assert(/^Opuść siodło/.test(rec(hi, 'saddleH').title), rec(hi, 'saddleH').title);
  const mm2 = Math.round(Math.abs(rec(hi, 'saddleH').mm));
  assert.strictEqual(met(side({ saddleH: 712 - mm2 }, { style: 'endurance' }), 'kneeBottom').status, 'ok');
  // zdjęcie z jazdy: zakres o 8° wyżej (Bini, Hume 2016)
  const st = side({ saddleH: 690 }, { style: 'endurance' }), dy = side({ saddleH: 690 }, { style: 'endurance', dynamic: true });
  assert.strictEqual(met(dy, 'kneeBottom').range[0], met(st, 'kneeBottom').range[0] + 8);
  assert.deepStrictEqual(met(st, 'kneeBottom').range, [25, 35]); assert.strictEqual(met(st, 'kneeBottom').ev, 'b'); assert.strictEqual(met(st, 'torso').ev, 'p');
});

t('kierownica: za nisko → w górę; za daleko → do tyłu; rada mówi o kierownicy, nie o mostku; cel trafia w zakresy', () => {
  const low = side({ torso: 35, saddleH: 690 }, { style: 'endurance' }), c = rec(low, 'cockpit');
  assert(/^Kierownica: .*\d+ mm w górę/.test(c.title) && !/mostek|podkład/i.test(c.title), c.title);
  assert(c.step && c.step.dy > 0 && c.step.dy % 5 === 0 && Math.abs(c.step.dy - c.move.dy) <= 2.5, 'całość z rachunku, co 5 mm');
  assert(c.move.dy > 15 && c.move.target.torso >= 40, 'chwyt w górę');
  const far = side({ torso: 44, stem: 140, saddleH: 690, arm: 330, forearm: 290 }, { style: 'endurance' }), cf = rec(far, 'cockpit');
  if (met(far, 'shoulder').status !== 'ok') { assert(cf && cf.move.dx < 0, 'chwyt bliżej'); assert(/do tyłu/.test(cf.title), cf.title); }
  // wszystko w zakresie → brak zalecenia
  const fine = side({ torso: 46, saddleH: 690, stem: 100 }, { style: 'endurance' });
  if (['torso', 'shoulder', 'elbow'].every(k => met(fine, k).status === 'ok')) assert(!rec(fine, 'cockpit'));
  // wyprostowane łokcie: osobna uwaga, a nie dłuższy mostek
  const lock = side({ torso: 46, stem: 90, saddleH: 700 }, { style: 'endurance' });
  if (met(lock, 'elbow').value > 172) { assert(rec(lock, 'elbowLock') || /do tyłu/.test(rec(lock, 'cockpit').title)); const k = rec(lock, 'cockpit'); assert(!k || !/do przodu/.test(k.title), k && k.title); }
});

t('styl zmienia ocenę tej samej pozycji; lemondka liczy podłokietniki od łokcia', () => {
  const pts = F.demo({ torso: 38, saddleH: 695 }).pts, run = st => A([{ kind: 'side', pts, phase: 'auto' }], { style: st });
  assert.strictEqual(met(run('race'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('endurance'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('xc'), 'torso').status, 'ok');
  assert.deepStrictEqual(Object.keys(F.STYLES), ['race', 'endurance', 'tt', 'xc', 'mtb']);
  assert.notStrictEqual(met(run('mtb'), 'torso').status, 'ok', 'MTB endurance: tułów 50–65°');
  assert.strictEqual(run('gravel').style, F.STYLES.endurance, 'zapisany styl, którego już nie ma, wraca do domyślnego');
  for (const st of ['tt']) { const c = rec(run(st), 'cockpit'); assert(c && c.move.at === 'elbow' && /podłokietniki/i.test(c.title), st + ': ' + (c && c.title)); }
  // kierownicę rusza tułów poza zakresem (sam łokieć albo bark tuż za granicą to nie powód — ustalenie po filmie 7)
  const p2 = F.demo({ torso: 33, saddleH: 695 }).pts;
  assert.strictEqual(rec(A([{ kind: 'side', pts: p2, phase: 'auto' }], { style: 'endurance' }), 'cockpit').move.at, 'wrist');
  for (const k in F.STYLES) for (const key of ['knee', 'torso', 'shoulder', 'elbow', 'kops', 'drop', 'tilt']) assert(F.STYLES[k][key] === null && key === 'kops' && F.STYLES[k].aero || F.STYLES[k][key][0] < F.STYLES[k][key][1], k + '.' + key);
});

t('chwyt: dolny i aero przesuwają zakresy tułowia i łokcia tylko na kierownicy szosowej', () => {
  const pts = F.demo({ torso: 22, saddleH: 695 }).pts, run = cfg => A([{ kind: 'side', pts, phase: 'auto' }], cfg);
  assert.strictEqual(met(run({ style: 'race' }), 'torso').status, 'bad');
  assert.strictEqual(met(run({ style: 'race', grip: 'drops' }), 'torso').status, 'ok');
  assert.deepStrictEqual(met(run({ style: 'race', grip: 'aero' }), 'elbow').range, [90, 125]);
  assert.strictEqual(met(run({ style: 'race', grip: 'aero' }), 'elbow').ev, 'p');
  assert.deepStrictEqual(met(run({ style: 'xc', grip: 'drops' }), 'torso').range, F.STYLES.xc.torso, 'MTB nie ma dolnego chwytu');
  assert.deepStrictEqual(F.STYLES.race.torso, [30, 45], 'tabela stylów zostaje nietknięta');
});

t('zdrowy rozsądek: kilka centymetrów siodła to najpierw pytanie o zdjęcie; czasówka bez reguły kolana nad pedałem', () => {
  const r = rec(side({ saddleH: 600 }, { style: 'endurance' }), 'saddleH');
  assert(r && r.level === 'warn' && /najpierw sprawdź zdjęcie/.test(r.title) && r.up === true, r && r.title);
  assert(/^Podnieś siodło/.test(rec(side({ saddleH: 665 }, { style: 'endurance' }), 'saddleH').title), 'mała różnica dalej daje konkretną liczbę');
  const tt = side({ crankDeg: 90, saddleH: 695 }, { style: 'tt' });
  assert(!rec(tt, 'setback') && met(tt, 'kops').status === 'info', 'czasówka: bez zalecenia przód–tył z KOPS');
  assert.deepStrictEqual([150, 195, 201, 146].map(F.phaseOf), ['bottom', 'bottom', 'other', 'other']);
});

t('propozycja punktów roweru z kół i sylwetki trafia w pobliże prawdziwych; wymiary z niej są oznaczone jako przybliżone', () => {
  for (const facing of [1, -1]) {
    const d = F.demo({ facing, saddleH: 700 }), T = d.pts, body = {};
    for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = T[k];
    const W = { a: facing > 0 ? T.rearAxle : T.frontAxle, b: facing > 0 ? T.frontAxle : T.rearAxle, r: d.wheelPx };
    const G = F.guessBike(body, { style: 'endurance' }, W), mm = 339 / d.wheelPx;
    near(F.dist(G.rearAxle, T.rearAxle), 0, 1e-6, 'oś tylna'); near(F.dist(G.frontAxle, T.frontAxle), 0, 1e-6, 'oś przednia');
    near(F.dist(G.frontAxle, G.tire), d.wheelPx, 1e-6, 'krawędź opony');
    for (const [k, tol] of [['bb', 30], ['pedal', 45], ['saddleBack', 70], ['saddleNose', 70], ['bar', 60], ['stemBase', 70]]) {
      assert(G[k] && G[k].guess && G[k].auto, k + ' — propozycja'); near(F.dist(G[k], T[k]) * mm, 0, tol, `${k} (jazda w ${facing > 0 ? 'prawo' : 'lewo'}), mm`);
    }
    assert(!G.rearAxle.guess && G.rearAxle.auto);
    const r = A([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { style: 'endurance' });
    assert(met(r, 'saddleH').approx && met(r, 'drop').approx, 'wymiary przybliżone');
    assert.strictEqual(met(r, 'tilt').value, null); assert.strictEqual(met(r, 'stem').value, null);
    const c = rec(r, 'cockpit'); assert(!c || c.move.stem == null, 'bez przeliczania na mostek ze zgadniętych końców');
    delete G.saddleBack.guess; delete G.saddleNose.guess; delete G.bb.guess;
    assert(!met(A([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], {}), 'saddleH').approx, 'po sprawdzeniu punktów — zwykły pomiar');
  }
});

t('trenażer bez kół: propozycja z samej sylwetki, skala z korby, bez próśb o koła', () => {
  for (const [deg, ph] of [[175, 'bottom'], [90, 'front'], [5, 'top']]) {
    const d = F.demo({ crankDeg: deg, saddleH: 700 }), T = d.pts, body = {};
    for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = T[k];
    const G = F.guessBike(body, { style: 'endurance' }, null), mm = 339 / d.wheelPx;
    assert(!G.rearAxle && !G.frontAxle && !G.tire, 'bez kół');
    for (const [k, tol] of [['bb', 60], ['pedal', 45], ['saddleBack', 90], ['saddleNose', 90], ['bar', 70]]) { assert(G[k] && G[k].guess, k); near(F.dist(G[k], T[k]) * mm, 0, tol, `${k} przy korbie ${deg}°, mm`); }
    const r = A([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { style: 'endurance', trainer: true });
    assert.strictEqual(r.per[0].phase, ph, 'położenie korby z propozycji'); assert.strictEqual(r.per[0].scaleFrom, 'crank');
    assert(met(r, 'saddleH').approx, 'wymiary przybliżone'); assert(rec(r, 'level') && /krawędzi zdjęcia/.test(rec(r, 'level').title) && !rec(r, 'noscale'));
  }
  // sylwetka, która nie wygląda na kolarza z boku (tułów pionowo), nie dostaje zgadywanego roweru
  const up = F.demo({}).pts, st = { shoulder: { x: up.hip.x + 10, y: up.hip.y - 500 } };
  assert.deepStrictEqual(F.guessBike(Object.assign({}, up, st, { bb: undefined, pedal: undefined }), { style: 'endurance' }, null), {});
  // z suportu i pedału ustawionych automatycznie nie szacuję kolana w innych położeniach korby
  const d5 = F.demo({ crankDeg: 135 }).pts, g5 = Object.assign({}, d5, { bb: Object.assign({ guess: true }, d5.bb) });
  const r5 = A([{ kind: 'side', pts: g5, phase: 'auto' }], { style: 'endurance' });
  assert(met(r5, 'kneeBottom').value == null && r5.todo.some(x => /Sprawdź suport/.test(x)), 'bez szacunku z niepewnej korby');
  assert(met(A([{ kind: 'side', pts: d5, phase: 'auto' }], { style: 'endurance' }), 'kneeBottom').est, 'z potwierdzonej — szacunek');
  const p = F.pedalAt({ heel: { x: 0, y: 0 }, toe: { x: 100, y: 0 }, ankle: { x: 10, y: -30 } }, { x: 60, y: -150 }, 172.5);
  near(F.dist(p, { x: 60, y: -150 }), 172.5, 1e-6, 'pedał na okręgu korby'); assert(p.y > 0, 'pod podeszwą');
});

t('kilkanaście centymetrów do celu to pytanie o zdjęcie, nie zalecenie zmiany mostka', () => {
  const r = A([{ kind: 'side', pts: F.demo({ torso: 42, saddleH: 695 }).pts, phase: 'auto' }], { style: 'tt' }), c = rec(r, 'cockpit');
  assert(c && /od celu — najpierw sprawdź zdjęcie/.test(c.title) && !/mostek (krótszy|dłuższy)/i.test(c.title), c && c.title);
  // To samo z filmu (średnie z obrotów) nie jest przypadkową chwilą: kierunek i pierwszy krok w milimetrach, całość tylko dla orientacji
  const sd = { mean: 0, sd: 1, n: 12 }, f = A([{ kind: 'side', pts: F.demo({ torso: 42, saddleH: 695 }).pts, phase: 'auto', avg: { torso: sd, shoulder: sd, elbow: sd } }], { style: 'tt', trainer: true }), cf = rec(f, 'cockpit');
  assert(cf && /^Podłokietniki: \d+ mm/.test(cf.title) && !/sprawdź zdjęcie/.test(cf.title), cf && cf.title);
  const step = cf.title.match(/(\d+) mm/g).map(x => parseInt(x, 10)); assert(Math.max(...step) > 100 && step.every(x => x % 5 === 0), cf.title);
  assert(/całość z rachunku/.test(cf.text) && /nagraj nowy film/.test(cf.text) && Math.hypot(cf.move.dx, cf.move.dy) > 150);
  // na trenażerze bez punktów mostka zalecenie mówi, czym to ustawić
  // bez punktów mostka (trenażer, propozycje): kilka centymetrów to też pierwszy krok do 30 mm, a zalecenie mówi, czym to ustawić
  const noStem = cfg => rec(A([{ kind: 'side', pts: Object.assign(F.demo({}).pts, { stemBase: undefined }), phase: 'auto' }], Object.assign({ style: 'endurance' }, cfg)), 'cockpit');
  const ct = noStem({ trainer: true }), far = Math.hypot(ct.move.dx, ct.move.dy);
  assert(far > 50 && far < 150 && /^Kierownica: .*\d+ mm w górę$/.test(ct.title) && /wysięgiem i wysokością kierownicy/.test(ct.text) && /całość z rachunku/.test(ct.text), ct.title + ' | ' + ct.text);
  assert(/zależy od roweru/.test(noStem({}).text) && !/wysięgiem/.test(noStem({}).text));
  // rada mówi o kierownicy, nigdy o długości mostka ani podkładkach — także gdy punkty mostka są zaznaczone
  for (const cfg of [{ trainer: true }, {}]) { const trS = rec(A([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], Object.assign({ style: 'endurance' }, cfg)), 'cockpit'); assert(/^Kierownica: /.test(trS.title) && !/mostek|podkład/i.test(trS.title), trS.title); }
  // łokieć prawie prosty (od 165°): kierownica nigdy do przodu; 9 cm za nisko i za daleko (bark do nadgarstka 95° przy łokciu 160°) —
  // „w górę i do tyłu”, a nie zielone „zostaw”
  const lock = o => A([{ kind: 'side', pts: F.demo(Object.assign({ torso: 35, arm: 300, stem: 100 }, o)).pts, phase: 'auto' }], { style: 'endurance', trainer: true });
  const lk = lock({ spacers: -70 }), ch = lk.recs.filter(x => x.id === 'cockpit');
  assert(lk.metrics.find(m => m.id === 'elbow').value >= F.ELBOW_FULL && ch.length === 1 && !ch[0].hold && ch[0].move.dx <= 0 && ch[0].move.dy > 40, JSON.stringify(ch));
  assert(/^Kierownica: (\d+ mm do tyłu i )?\d+ mm w górę$/.test(ch[0].title) && ch[0].step.dy >= 40 && /bark do nadgarstka \d+°, przy łokciu 160°/.test(ch[0].text), ch[0].title + ' | ' + ch[0].text);
  // ten sam tułów, łokieć ugięty (135°) — bez blokady ruchu do przodu; tułów i bark do nadgarstka liczone przy łokciu 140° (norma)
  const fr = lock({ spacers: 0 }), cm = rec(fr, 'cockpit');
  assert(fr.metrics.find(m => m.id === 'elbow').value < F.ELBOW_FULL && !cm.hold && cm.move.dy > 10 && !/Ruch do przodu pomijam/.test(cm.text) && /przy łokciu 140°/.test(cm.text), cm.title + ' | ' + cm.text);
});

t('pozycja aero przy stylu szosowym: pytanie o styl zamiast zaleceń dla kierownicy i cofania siodła', () => {
  // zdjęcie z czasówki: punkty postawione ręcznie (px), korba u góry
  const P = { rearAxle: [845, 1824], frontAxle: [2460, 1826], tire: [2460, 1280], bb: [1524, 1925], pedal: [1603, 1661], saddleBack: [1055, 813], saddleNose: [1440, 858],
    shoulder: [2105, 480], elbow: [2208, 898], wrist: [2590, 800], hip: [1375, 760], knee: [2010, 1015], ankle: [1560, 1470], heel: [1370, 1489], toe: [1758, 1698] }, pts = {};
  for (const k in P) pts[k] = { x: P[k][0], y: P[k][1] };
  const run = cfg => A([{ kind: 'side', pts, phase: 'auto' }], Object.assign({ dynamic: true }, cfg));
  const r = run({ style: 'race', grip: 'drops' }), q = rec(r, 'style');
  assert(q && q.actions.map(a => a.set.style || a.set.grip).join() === 'tt,aero', 'pytanie o styl z dwiema odpowiedziami');
  assert(!rec(r, 'cockpit') && !rec(r, 'setback'), 'bez zaleceń liczonych dla złego stylu');
  assert.strictEqual(r.recs[0].id, 'style', 'na samej górze');
  for (const cfg of [{ style: 'tt' }, { style: 'race', grip: 'aero' }]) assert(!rec(run(cfg), 'style'), 'po wyborze pytanie znika');
  assert(!rec(run({ style: 'xc' }), 'style').actions.some(a => a.set.grip), 'prosta kierownica: bez chwytu aero');
  // zwykła pozycja na klamkach i w dolnym chwycie nie wywołuje pytania
  for (const torso of [36, 40, 46, 55]) for (const grip of ['hoods', 'drops']) assert(!rec(A([{ kind: 'side', pts: F.demo({ torso }).pts, phase: 'auto' }], { style: 'race', grip }), 'style'), `tułów ${torso}°, ${grip}`);
});

t('zdjęcia muszą się zgadzać między sobą: kolano na dole i u góry, sylwetka, dolny chwyt', () => {
  // Między pedałem u góry a na dole noga wydłuża się o ok. dwie długości korby. Gdy z kątów kolana wychodzi wyraźnie co innego,
  // któreś zdjęcie jest złe (np. rozmyta klatka z filmu) — wtedy nie ma zalecenia zmiany siodła, tylko prośba o sprawdzenie zdjęć.
  const pair = (a, b, cfg) => A([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: 175 }, a)).pts, phase: 'auto' }, { kind: 'side', pts: F.demo(Object.assign({ crankDeg: 5 }, b)).pts, phase: 'auto' }], Object.assign({ style: 'race' }, cfg));
  const same = pair({}, {}); assert(!rec(same, 'legfit') && /^Podnieś siodło o \d+ mm$/.test(rec(same, 'saddleH').title) && rec(same, 'saddleH').mm > 0);
  for (const cfg of [{}, { trainer: true, dynamic: true }]) for (const h of [640, 700]) assert(!rec(pair({ saddleH: h }, { saddleH: h }, cfg), 'legfit'), 'spójna para zdjęć nie budzi wątpliwości: ' + h);
  const off = pair({ saddleH: 630 }, { saddleH: 690 }), lf = rec(off, 'legfit'), sh = rec(off, 'saddleH'), kb = met(off, 'kneeBottom');
  assert(lf && lf.level === 'warn' && lf.ratio < 0.85 && /powinna o ok\. 3\d\d mm/.test(lf.text), lf && lf.text);
  // zdjęcia nie dokładnie w skrajnych położeniach (5:00 i 1:00) to nie niezgodność — oczekiwane wydłużenie liczę dla faktycznej korby
  for (const [db, dt] of [[150, 30], [200, 340], [160, 15]]) { const P2 = A([{ kind: 'side', pts: F.demo({ crankDeg: db }).pts, phase: 'bottom' }, { kind: 'side', pts: F.demo({ crankDeg: dt }).pts, phase: 'top' }], { style: 'race' }); assert(!rec(P2, 'legfit'), `korba ${db}° i ${dt}°: ${rec(P2, 'legfit') && rec(P2, 'legfit').ratio}`); }
  assert(sh.level === 'info' && sh.unsure && sh.mm == null && /najpierw sprawdź zdjęcia/.test(sh.title) && /siodło jest za niskie/.test(sh.text) && /nie zmieniaj/.test(sh.text), sh.title + ' | ' + sh.text);
  assert(kb.status === 'bad' && kb.soft && /niepewne/.test(kb.note));
  assert(rec(pair({ saddleH: 720 }, { saddleH: 640 }), 'legfit').ratio > 1.2, 'za duży zakres ruchu też się nie zgadza');
  // zdjęcie, na którym model pozy zwinął nogę w kłębek, nie trafia do pomiarów
  const pts = F.demo({ crankDeg: 175 }).pts, odd = A([{ kind: 'side', pts: Object.assign({}, pts, { knee: { x: pts.hip.x + 6, y: pts.hip.y + 4 } }), phase: 'auto' }, { kind: 'side', pts: F.demo({ crankDeg: 5 }).pts, phase: 'auto' }], { style: 'race' });
  assert(/^Zdjęcie 1: punkty nie układają się/.test(rec(odd, 'pose').title) && odd.per[0].odd && odd.metrics.every(m => m.value == null || m.src !== 0) && !rec(odd, 'legfit'));
  assert(!rec(A([{ kind: 'side', pts, phase: 'auto' }], { style: 'race' }), 'pose'));
  // dolny chwyt: ugięty łokieć to sposób jazdy, nie błąd kierownicy — bez czerwonej oceny i bez kilkunastu centymetrów „do celu”
  const dr = A([{ kind: 'side', pts: F.demo({ torso: 27 }).pts, phase: 'auto' }], { style: 'race', grip: 'drops' });
  assert.deepStrictEqual(met(dr, 'elbow').range, [110, 168]); assert.deepStrictEqual(met(dr, 'shoulder').range, [55, 92]);
  assert(met(dr, 'shoulder').status === 'ok' && met(dr, 'elbow').status !== 'bad' && !(rec(dr, 'cockpit') && /od celu/.test(rec(dr, 'cockpit').title)));
  assert.deepStrictEqual(met(A([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], { style: 'race' }), 'elbow').range, [140, 160], 'klamki bez zmian');
});

t('trenażer: pedał z przodu albo z tyłu po położeniu stopy; kolano nad pedałem z propozycji jest tylko przybliżone', () => {
  const tr = { style: 'race', trainer: true }, strip = o => { const p = Object.assign({}, F.demo(o).pts); for (const k of ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire']) delete p[k]; return p; };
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
  const G = F.guessBike(body, { style: 'endurance' }, null);
  near(F.dist(G.bb, d.pts.bb) * 339 / d.wheelPx, 0, 70, 'suport przy pedale z tyłu, mm');
  assert.strictEqual(A([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { trainer: true }).per[0].phase, 'back');
});

t('bez punktów roweru są same kąty ciała, a korba nie jest zgadywana', () => {
  const P = {}, src = F.demo({}).pts; for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) P[k] = src[k];
  const r = A([{ kind: 'side', pts: P, phase: 'auto' }], {});
  assert.strictEqual(r.per[0].phase, 'other'); assert.strictEqual(met(r, 'kneeBottom').value, null);
  assert(met(r, 'torso').value != null && met(r, 'elbow').value != null);
  assert(rec(r, 'noscale') && rec(r, 'level'));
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
  const sad = r => r.recs.filter(x => x.group === 'Siodło' && x.id !== 'setback');
  // typowa stopa: nic nowego
  let r = side({ saddleH: 700 }, { style: 'race' });
  assert(met(r, 'foot').status === 'ok' && !rec(r, 'foot') && !rec(r, 'saddleH'), 'typowa stopa bez zaleceń');
  // kolano w zakresie, ale palce mocno w dół: siodło za wysoko
  r = side({ saddleH: 702, foot: 14 }, { style: 'race' });
  assert(met(r, 'kneeBottom').status === 'ok' && met(r, 'foot').value > 36, 'kolano w zakresie, stopa ' + met(r, 'foot').value);
  assert(rec(r, 'foot') && rec(r, 'foot').level === 'warn' && /za wysoko/.test(rec(r, 'foot').title) && /opuść siodło o ok\. \d+ mm/.test(rec(r, 'foot').text), 'sięganie palcami');
  // kolano o 1–2° poza zakresem przy typowej stopie: granica, nie zalecenie zmiany (i bez milimetrów dla wniosków z filmu)
  for (const h of [690, 695, 700, 705, 710]) {
    r = side({ saddleH: h }, { style: 'race' }); const m = met(r, 'kneeBottom'), s = rec(r, 'saddleH'), off = Math.max(m.range[0] - m.value, m.value - m.range[1]);
    if (off > 0 && off <= 2.5) assert(s.soft && s.level === 'info' && s.mm === undefined && /na granicy zakresu/.test(s.title) && /3–5 mm/.test(s.text), h + ': ' + s.title);
    else if (off > 2.5) assert(!s.soft && /siodło/i.test(s.title) && !/granicy/.test(s.title), h + ': ' + s.title);
    else assert(!s, h + ': w zakresie bez zalecenia');
  }
  // kolano w zakresie, ale pięta opada: siodło może być za nisko
  r = side({ saddleH: 643, foot: -30 }, { style: 'race' });
  assert(met(r, 'kneeBottom').status === 'ok' && rec(r, 'foot') && rec(r, 'foot').level === 'info' && /za nisko/.test(rec(r, 'foot').title), 'opadająca pięta');
  // kolano poza zakresem tylko przez stopę: siodła nie ruszać
  r = side({ saddleH: 660, foot: -30 }, { style: 'race' });
  assert(met(r, 'kneeBottom').status !== 'ok' && /zostaw/.test(rec(r, 'saddleH').title) && rec(r, 'saddleH').level === 'info' && rec(r, 'saddleH').up === undefined && !rec(r, 'foot'), 'siodło zostaje: ' + sad(r).map(x => x.title));
  // za wysokie siodło i do tego sięganie palcami: zalecenie zostaje, z dopiskiem
  r = side({ saddleH: 718, foot: 14 }, { style: 'race' });
  assert(/Opuść siodło/.test(rec(r, 'saddleH').title) && /sięgasz do pedału/.test(rec(r, 'saddleH').text), 'dopisek o palcach');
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
  P.pedal = { x: P.pedal.x, y: P.pedal.y, der: true };
  assert(met(A([{ kind: 'side', pts: P, phase: 'bottom' }], {}), 'axle').value == null, 'z pedału dopasowanego do stopy też nie');
  // praca kostki i stopa u góry: tylko gdy są dane
  assert(met(r, 'ankleRange').value == null && met(r, 'footTop').value == null);
  r = A([{ kind: 'side', pts: F.demo({ crankDeg: 0 }).pts, phase: 'auto', more: { ankleRange: { mean: 24, sd: 2, n: 20 } } }], {});
  assert(met(r, 'footTop').value != null && met(r, 'ankleRange').value === 24 && met(r, 'ankleRange').avg.n === 20);
});

t('film: skala z okręgu korby, kamera skośnie, noga a przekrok', () => {
  const pts = fit => { const P = F.demo({}).pts; if (fit) P.bb = Object.assign({}, P.bb, { fit: true }); return P; };
  const run = (fit, cfg, more) => A([{ kind: 'side', pts: pts(fit), phase: 'auto', more }], Object.assign({ style: 'race' }, cfg));
  const mmOf = r => Math.round(Math.abs(rec(r, 'saddleH').mm));
  // wpisana korba dłuższa niż na obrazie: bez dopasowania milimetry idą ze skali koła, z dopasowaniem — ze skali korby (o 10% większej)
  const a = run(false, { crank: 190 }), b = run(true, { crank: 190 });
  assert(!a.per[0].fitCrank && b.per[0].fitCrank); near(b.per[0].mmLeg / a.per[0].mmLeg, 190 / 172.5, 0.01, 'skala z korby');
  near(mmOf(b) / mmOf(a), 190 / 172.5, 0.08, 'milimetry siodła ze skali korby'); assert(/okręgu, po którym krąży stopa/.test(rec(b, 'saddleH').text) && !/okręgu/.test(rec(a, 'saddleH').text));
  // różnica 8% między korbą a skalą koła: na zdjęciu to błąd punktów, na filmie — jeszcze nie (stopa jest bliżej kamery niż koło)
  assert(rec(run(false, { crank: 160 }), 'scale') && !rec(run(true, { crank: 160 }), 'scale'));
  assert(/nie zgadza się ze skalą koła/.test(rec(run(true, { crank: 150 }), 'scale').title));
  assert(met(b, 'crank').label.indexOf('toru stopy') > 0);
  // propozycja suportu nie liczy się jako dopasowanie
  const P = pts(true); P.bb.guess = true; assert(!F.sideMetrics(P, {}).fitCrank);
  // tor stopy spłaszczony: kamera skośnie albo pochylona
  assert(!rec(run(true, {}, { crankFit: { ratio: 1.02 } }), 'camera'));
  assert(/skośnie/.test(rec(run(true, {}, { crankFit: { ratio: 0.9 } }), 'camera').title) && /ok\. 26°/.test(rec(run(true, {}, { crankFit: { ratio: 0.9 } }), 'camera').text));
  assert(/z góry albo z dołu/.test(rec(run(true, {}, { crankFit: { ratio: 1.15 } }), 'camera').title));
  // z samego toru nie wiadomo, czy to kamera, czy rozmyta stopa — zalecenie mówi o obu i nie wyrokuje
  const cam = rec(run(false, {}, { crankFit: { ratio: 0.76, rms: 0.13, ok: false } }), 'camera');
  assert(/albo stopa jest rozmyta/.test(cam.title) && /punkty pięty i palców leżą na bucie/.test(cam.text) && /nie biorę wtedy z toru stopy/.test(cam.text));
  assert(/nieregularny/.test(rec(run(true, {}, { crankFit: { ratio: 1.0, rms: 0.14, ok: false } }), 'camera').title) && !/nie biorę/.test(rec(run(true, {}, { crankFit: { ratio: 0.9, rms: 0.05, ok: true } }), 'camera').text));
  assert(mmOf(b) === Math.round(Math.abs(rec(b, 'saddleH').mm)), 'milimetry siodła także jako liczba');
  // udo + podudzie (855 mm) a przekrok
  assert(!rec(run(false, { inseam: 85 }), 'legscale') && !rec(run(false, {}), 'legscale'));
  const ls = rec(run(false, { inseam: 70 }), 'legscale'); assert(ls && ls.level === 'info' && /\+2\d%/.test(ls.text) && /rozmiar koła/.test(ls.text), ls && ls.text);
  assert(/wpisaną długość korby/.test(rec(run(true, { inseam: 70 }), 'legscale').text));
  // bez kół: sprawdzona korba daje skalę propozycjom siodła
  const B = F.demo({}).pts, body = {}; for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = B[k];
  const G = F.guessBike(body, { style: 'race', trainer: true }, null, 'bottom', { bb: B.bb, pedal: B.pedal });
  assert(G.saddleBack && G.saddleNose); near((G.saddleBack.y + G.saddleNose.y) / 2, (B.saddleBack.y + B.saddleNose.y) / 2, 25, 'siodło z korby');
});


t('wagi kątów: martwa strefa 2° i kolejność priorytetów od największej kary', () => {
  assert.strictEqual(F.excess(116.3, [105, 115], '°'), 0, '1,3° ponad — w martwej strefie');
  near(F.excess(119, [105, 115], '°'), 2, 1e-9, '4° ponad → 2° kary');
  near(F.excess(-50, [-35, -5], 'mm'), 5, 1e-9, 'milimetry: martwa strefa 10 mm');
  // ręce (22.12): z rąk liczy się tylko bark do nadgarstka; łokieć i bark do łokcia mają wagę 0 (bez priorytetów i bez wpływu na rower)
  const W = F.WEIGHTS; assert(W.kneeBottom > W.hipTop && W.hipTop > W.torso && W.torso > W.shoulderWrist && W.shoulderWrist === W.kops && W.shoulderWrist > W.ankleRange && W.elbow === 0 && W.shoulder === 0);
  const r = side({ saddleH: 640 }, { style: 'endurance' });
  assert(met(r, 'kneeBottom').w === 3 && met(r, 'shoulder').w === 0 && met(r, 'shoulderWrist').w === 1);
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
  // Mocno ugięte łokcie (114°): na zdjęciu tułów 36° (poniżej 40–50) i bark do nadgarstka 93° (ponad 80–90), ale przy łokciu 140°
  // oba w normie — kierownica zostaje, jest tylko rada o trzymaniu rąk (z wartościami przy łokciu 140°)
  const r = side({ torso: 36, stem: 60, spacers: 40 }, { style: 'endurance' }), to = met(r, 'torso'), sw = met(r, 'shoulderWrist'), el = met(r, 'elbow');
  assert(el.value < 120 && to.zone === 'out' && sw.zone === 'out', `${el.value} ${to.zone} ${sw.zone}`);
  assert(to.norm.elbow === 140 && to.dzone === 'ok' && sw.dzone === 'ok' && met(r, 'shoulder').norm, JSON.stringify([to.norm, sw.norm]));
  assert(!rec(r, 'cockpit') && !rec(r, 'hip'), 'bez ruchu kierownicy: ' + r.recs.map(q => q.title).join(' | '));
  const ar = rec(r, 'arms'); assert(ar && /mocno ugięte/.test(ar.title) && /\(140°\): tułów \d+°, bark do nadgarstka \d+°/.test(ar.text), ar && ar.text);
  assert(r.plan && r.plan.norm && r.plan.norm.elbow === 140 && r.plan.move.bf === 0 && r.plan.move.bu === 0 && !r.plan.out.includes('torso'), JSON.stringify(r.plan && r.plan.move));
  // ten sam rower z łokciem w normie: nic nie przeliczam
  const ok = side({}, { style: 'endurance' }); assert(!met(ok, 'torso').norm && (!ok.plan || !ok.plan.norm), 'łokieć w normie: bez przeliczenia');
  // bark do nadgarstka za duży przy łokciu w normie → kierownica bliżej (do tyłu)
  // (tułów w normie — sam wysięg: „bliżej”, bez ruchu w pionie)
  const far = side({ torso: 44, stem: 120, spacers: 80 }, { style: 'endurance' }), c = rec(far, 'cockpit');
  assert(c && /^Kierownica: \d+ mm do tyłu$/.test(c.title) && c.move.dx < -10 && Math.abs(c.move.dy) < 3 && /bark do nadgarstka \d+°/.test(c.text), c ? c.title + ' | ' + c.text : far.recs.map(q => q.title).join(' | '));
  assert(far.plan && far.plan.move.bf < 0, 'estymacja też bliżej: ' + JSON.stringify(far.plan && far.plan.move));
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
  // kolano ok. 27°: w bezruchu dobrze, z jazdy za proste — bez wyboru nie ma rady
  let h = 690; for (let x = 660; x <= 730; x += 2) { const k = met(run({ saddleH: x }, { dynamic: false }), 'kneeBottom').value; if (Math.abs(k - 26) < Math.abs(met(run({ saddleH: h }, { dynamic: false }), 'kneeBottom').value - 26)) h = x; }
  const u = run({ saddleH: h }), md = rec(u, 'mode'), kb = met(u, 'kneeBottom');
  assert.deepStrictEqual(kb.range, [25, 43], 'bez wyboru: oba zakresy naraz');
  assert(md && md.split && md.actions.length === 2 && /W bezruchu|bezruchu/.test(md.actions[0].label) && md.actions[1].set.dynamic === true, JSON.stringify(md));
  assert(/siodło dobrze/.test(md.text) && /siodło za wysoko/.test(md.text), md.text);
  assert(!u.recs.some(r => r.id === 'saddleH' && r.mm != null), 'bez milimetrów przed wyborem');
  assert(!rec(run({ saddleH: h }, { dynamic: false }), 'mode') && !rec(run({ saddleH: h }, { dynamic: false }), 'saddleH'));
  assert(/^Opuść siodło/.test(rec(run({ saddleH: h }, { dynamic: true }), 'saddleH').title));
  // kolano bardzo zgięte: siodło za nisko w obu trybach — pytanie zostaje, ale rada jest
  const lo = run({ saddleH: 655 }); assert(rec(lo, 'mode') && !rec(lo, 'mode').split && /^Podnieś siodło/.test(rec(lo, 'saddleH').title));
  // klatka z filmu (średnie z obrotów) to zawsze jazda — bez pytania
  const sd = { mean: 0, sd: 1, n: 12 }, film = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom', avg: { kneeFlex: sd } }], { style: 'endurance' });
  assert(!rec(film, 'mode') && met(film, 'kneeBottom').range[0] === 33);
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

t('jedna martwa strefa: kolor, zalecenie i priorytety zmieniają się w tym samym miejscu; dla szacunku jest podwójna', () => {
  const at = (h, deg, phase) => F.analyze([{ kind: 'side', pts: F.demo({ saddleH: h, crankDeg: deg }).pts, phase }], { style: 'endurance', dynamic: true });
  let seen = { edge: 0, out: 0 };
  for (let h = 630; h <= 720; h += 1) {
    const r = at(h, 180, 'bottom'), kb = met(r, 'kneeBottom'), sr = rec(r, 'saddleH'), ch = !!(sr && /^(Podnieś|Opuść)/.test(sr.title)), fo = r.focus.some(f => f.id === 'kneeBottom');
    if (kb.zone === 'edge') { seen.edge++; assert(!ch && !fo, `granica ${kb.text}: bez zmiany (${sr && sr.title})`); }
    if (kb.zone === 'out' && Math.abs(kb.value - 35) < 15) { seen.out++; assert(ch && fo, `poza strefą ${kb.text}: zmiana i priorytet (${sr && sr.title})`); }
  }
  assert(seen.edge >= 3 && seen.out >= 10, JSON.stringify(seen));
  // pojedyncza klatka z jazdy: noga ma 3° martwej strefy; film i zdjęcie w bezruchu 2°
  { const r = at(640, 180, 'bottom'); assert(met(r, 'kneeBottom').db === 3 && met(r, 'torso').db === 2);
    const s = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom' }], { style: 'endurance', dynamic: false }); assert(met(s, 'kneeBottom').db === 2);
    const f = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 180 }).pts, phase: 'bottom', avg: { kneeFlex: { mean: 0, sd: 1, n: 12 } } }], { style: 'endurance' }); assert(met(f, 'kneeBottom').db === 2); }
  // szacunek z 40° obok (140°): do 6° za granicą bez rady (2 × 3°), dalej rada
  for (let h = 630; h <= 720; h += 2) {
    const r = at(h, 140, 'auto'), kb = met(r, 'kneeBottom'), sr = rec(r, 'saddleH'); if (kb.value == null) continue;
    assert(kb.est, 'szacunek'); const off = Math.max(kb.range[0] - kb.value, kb.value - kb.range[1]);
    if (off > 0 && off <= 6) assert(!sr || sr.soft, `szacunek ${kb.text}: w podwójnej strefie bez rady`);
    if (off > 6.5 && off < 9.5) assert(sr && /^(Podnieś|Opuść)/.test(sr.title), `szacunek ${kb.text}: rada`);
  }
});

t('siodło przód–tył: rada tylko z pomiaru przy 3:00; zdjęcie obok jest przeliczane, a z daleka nie ma rady', () => {
  const run = (deg, o) => F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: deg }, o)).pts, phase: 'auto' }], { style: 'endurance', dynamic: true });
  const exact = met(run(90, {}), 'kops');
  for (const deg of [70, 80, 100, 110]) { const k = met(run(deg, {}), 'kops'); assert(k.conv && !k.est, 'przeliczone z ' + deg); near(k.value, exact.value, 8, 'kolano nad osią pedału przeliczone z ' + deg + '°'); }
  const raw = d => F.sideMetrics(F.demo({ crankDeg: d }).pts, {}).v.kops; assert(Math.abs(raw(70) - raw(110)) > 40, 'surowy odczyt w tym oknie różni się o kilka centymetrów');
  const est = run(130, { saddleX: 60 }); assert(met(est, 'kops').est && !rec(est, 'setback'), 'szacunek z 40° obok: liczba jest, rady nie ma');
  assert.strictEqual(met(run(180, {}), 'kops').value, null);
  // z jazdy (22.12): kolano nad pedałem tylko do wglądu — bez rady i bez wpływu na estymację; rada przód–tył ze zdjęcia w bezruchu
  const fwd = run(90, { saddleX: 60 }); assert(met(fwd, 'kops').view && !rec(fwd, 'setback') && fwd.plan.locked.fore && fwd.plan.move.sb === 0, 'z jazdy: tylko do wglądu');
  const still = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 90, saddleX: 60 }).pts, phase: 'auto' }], { style: 'endurance', dynamic: false });
  assert(met(still, 'kops').zone !== 'out' || rec(still, 'setback'), 'w bezruchu: rada przód–tył');
});

t('stopa zmierzona: „nie sięgasz do pedału” zamiast pytania o sięganie palcami; bez stopy nic o sięganiu', () => {
  const run = (h, o) => F.analyze([{ kind: 'side', pts: Object.assign({}, F.demo({ crankDeg: 180, saddleH: h }).pts, o || {}), phase: 'auto' }], { style: 'endurance', dynamic: false });
  for (const h of [710, 715]) { // kolano tuż pod zakresem (na granicy) i wyraźnie pod nim — siodło wyglądałoby na za wysokie
    const r = run(h), sh = rec(r, 'saddleH'), ft = met(r, 'foot');
    assert(sh && ft.value >= -2 && ft.value <= 28, String(h));
    assert(/Stopa \d+°, nie sięgasz do pedału/.test(sh.text) && !/sięganie palcami/.test(sh.text), sh.text);
  }
  const nf = run(710, { heel: undefined, toe: undefined }), sh = rec(nf, 'saddleH');
  assert(!nf.recs.some(x => /sięga/.test(x.text || '')), sh && sh.text);
});

t('trenażer bez kół: niewiarygodna skala z korby wyłącza milimetry zamiast dawać „siodło 933 mm”', () => {
  const d = F.demo({ crankDeg: 150 }).pts, bad = Object.assign({}, d, { rearAxle: undefined, frontAxle: undefined, tire: undefined, pedal: { x: d.bb.x + (d.pedal.x - d.bb.x) * 0.72, y: d.bb.y + (d.pedal.y - d.bb.y) * 0.72 } });
  const r = F.analyze([{ kind: 'side', pts: bad, phase: 'auto' }], { style: 'endurance', trainer: true, dynamic: true });
  assert(rec(r, 'scalebad') && met(r, 'saddleH').value == null && met(r, 'kops').value == null, JSON.stringify(r.recs.map(x => x.id)));
  assert(met(r, 'torso').value != null && met(r, 'kneeBottom').value != null, 'kąty zostają');
  assert(!r.recs.some(x => /\d+ mm/.test(x.title)), 'żadnych milimetrów w zaleceniach: ' + r.recs.map(x => x.title).join(' | '));
  const good = Object.assign({}, d, { rearAxle: undefined, frontAxle: undefined, tire: undefined });
  assert(!rec(F.analyze([{ kind: 'side', pts: good, phase: 'auto' }], { style: 'endurance', trainer: true, dynamic: true }), 'scalebad'));
});

t('zamknięte biodro: kierownica w górę, nigdy w dół ani o korbie; zalecenia tylko o siodle i kierownicy', () => {
  // niska pozycja w dolnym chwycie: biodro poniżej minimum
  let hit = 0;
  for (const torso of [18, 20, 22, 24, 26, 28, 30, 32]) for (const spacers of [-40, 0, 40]) for (const saddleX of [0, 40]) for (const grip of ['hoods', 'drops']) for (const style of ['endurance', 'race']) {
    const r = F.analyze([175, 5, 90].map(crankDeg => ({ kind: 'side', pts: F.demo({ torso, spacers, saddleX, crankDeg }).pts, phase: 'auto' })), { style, grip, dynamic: true });
    const ht = met(r, 'hipTop'); for (const x of r.recs) assert(!/korb[ayęą]? (krót|za dług)|krótsz\w+ korb/i.test(x.title + ' ' + x.text), 'korba w zaleceniu: ' + x.title);
    for (const x of r.recs.filter(q => q.group === 'Kierownica')) assert(!/mostek|podkład/i.test(x.title), 'tytuł mówi o kierownicy: ' + x.title);
    const hv = ht.norm ? ht.norm.value : ht.value; // do decyzji: przy łokciu w normie (22.12)
    if (!(ht.value != null && ht.range && hv < ht.range[0] - 2) || rec(r, 'style')) continue; // pozycja aero: najpierw wybór stylu, bez rady o kierownicy
    hit++; const ck = r.recs.filter(q => q.id === 'cockpit' && !q.hold), hp = rec(r, 'hip');
    for (const c of ck) assert(!(c.step && (c.step.dy < 0 || c.step.dx > 0)), `biodro ${ht.text}, a kierownica: ${c.title}`);
    assert(hp || ck.some(c => c.step && (c.step.dy > 0 || c.step.dx < 0)), `biodro ${ht.text} (do decyzji ${hv.toFixed(1)}°) bez ruchu, który je otwiera (w górę albo do tyłu): ${r.recs.map(q => q.title).join(' | ')}`);
    if (hp && hp.up) assert(/\d+ mm w górę/.test(hp.title) && hp.up >= 10 && hp.up <= 40 && hp.up % 5 === 0);
  }
  assert(hit >= 6, 'przypadków z zamkniętym biodrem: ' + hit);
});

t('stopa poza typowym zakresem: wysokość siodła liczona przy typowym ułożeniu stopy, kąty do wglądu jak na zdjęciu', () => {
  const run = o => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), { style: 'endurance', dynamic: true });
  const a = run({ saddleH: 660, foot: -32 }), k = met(a, 'kneeBottom').value, p = a.plan; // pięta niżej niż palce: kolano wychodzi prostsze
  assert(met(a, 'foot').value < -5 && p.foot && p.foot.to === -2 && p.foot.now > k + 4 && p.now.kneeBottom === k && p.move.su > -26, /* do środka normy */ JSON.stringify({ k, foot: p.foot, move: p.move }));
  const b = run({ saddleH: 680, foot: 14 }); assert(b.plan.foot && b.plan.foot.to === 28 && b.plan.foot.now < met(b, 'kneeBottom').value - 1, 'palce mocno w dół: kolano przy typowej stopie prostsze');
  assert.strictEqual(run({ saddleH: 660, foot: -10 }).plan.foot, null); // stopa w typowym zakresie — nic nie przeliczam
});

t('estymacja łączna ze zdjęć: siodło i kierownica naraz, krok po kroku na modelu, kąty po zmianach w zakresach', () => {
  const run = (o, cfg, degs) => F.analyze((degs || [176, 4, 88]).map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true }, cfg));
  const inR = (v, r, db) => (r[0] == null || v >= r[0] - db) && (r[1] == null || v <= r[1] + db);
  // siodło za nisko: plan podnosi siodło i kolano na dole wraca do zakresu
  const lo = run({ saddleH: 650 }), pl = lo.plan, kb = lo.metrics.find(m => m.id === 'kneeBottom');
  assert(pl && pl.move.su > 10 && inR(pl.after.kneeBottom, kb.range, 0.5), JSON.stringify(pl && pl.move) + ' ' + (pl && pl.after.kneeBottom));
  assert(pl.now.kneeBottom === kb.value && pl.trace.length >= 1 && Number.isInteger(pl.move.su), 'kroki co 1 mm, przebieg zapisany');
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
  const sd = run({ saddleH: 650, torso: 47 }); assert(sd.plan.saddleFirst && !sd.plan.barNeeded && !sd.plan.move.bf && !sd.plan.move.bu && sd.plan.move.su > 0, JSON.stringify(sd.plan.move));
  const up = run({ torso: 64 }); assert(up.plan.saddleFirst && up.plan.barNeeded && (up.plan.move.bu < 0 || up.plan.move.bf > 0), JSON.stringify(up.plan.move));
  // od 22.12 także trenażer: kierownica tylko dla nogi, biodra, tułowia albo kolana nad pedałem poza normą, których nie wprowadzi siodło
  const tr = run({ saddleH: 650, torso: 47 }, { trainer: true }); assert(tr.plan.saddleFirst && !tr.plan.barNeeded && !tr.plan.move.bf && !tr.plan.move.bu, 'trenażer: kierownica zostaje, gdy wystarczy siodło');
  // film 7: tułów w normie, poza normą tylko łokieć (albo bark) — kierownica zostaje, choć rachunek bez tej zasady chciał ją ruszyć
  for (const stem of [20, 60, 80]) {
    const f7 = run({ torso: 44, saddleH: 690, stem, spacers: 10 }, { trainer: true }), out = f7.metrics.filter(m => m.w && m.range && m.value != null && m.zone === 'out').map(m => m.id);
    assert(out.every(id => id === 'elbow' || id === 'shoulder') && !f7.plan.move.bf && !f7.plan.move.bu, JSON.stringify({ out, move: f7.plan.move }));
    if (f7.plan.barDropped) assert(Math.abs(f7.plan.barDropped.bf) >= 3 || Math.abs(f7.plan.barDropped.bu) >= 3);
    assert(!f7.plan.trace.some(t => t.what === 'bar'), 'etapy dojścia bez kierownicy, której plan nie rusza: ' + JSON.stringify(f7.plan.trace));
  }
  // tułów w normie nie rusza siodła (22.12, klatki z filmu 7: tułów 42° w normie 40–55 obniżał siodło o 16 mm)
  for (const torso of [41, 42, 43]) {
    const r = run({ torso, saddleH: 690, stem: 60, spacers: 10 }, { trainer: true }), kbv = r.metrics.find(m => m.id === 'kneeBottom'), tv = r.metrics.find(m => m.id === 'torso');
    if (kbv.zone === 'ok' && tv.zone === 'ok') assert(Math.abs(r.plan.move.su) < 3 && !r.plan.move.bf && !r.plan.move.bu, JSON.stringify({ torso: tv.value, move: r.plan.move }));
  }
  // kolano na dole w normie, ale kilka stopni od środka — w niepewności pomiaru ze zdjęć (±3°) siodło zostaje
  const mid = run({ saddleH: 690, torso: 46, stem: 60, spacers: 10 }, { trainer: true }), kbm = mid.metrics.find(m => m.id === 'kneeBottom');
  if (Math.abs(kbm.value - (kbm.range[0] + kbm.range[1]) / 2) <= kbm.pm) assert(Math.abs(mid.plan.move.su) < 3, JSON.stringify(mid.plan.move));
})

t('estymacja: kolano na dole pilnuje siodła, proste ręce nie ciągną kierownicy ani siodła (22.12: film 5 i zdjęcia ze statywu)', () => {
  const run = (o, cfg) => F.analyze([180, 4, 90].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true }, cfg));
  let n = 0, up = 0, arms = 0, lock = 0;
  for (const dynamic of [true, false]) for (let h = 640; h <= 720; h += 10) for (const [torso, stem, spacers] of [[36, 120, 10], [44, 60, 10], [40, 20, 90], [50, 100, -30], [46, 130, 60], [44, -20, -20], [46, -20, -140]]) {
    const r = run({ saddleH: h, torso, stem, spacers }, { dynamic }), p = r.plan, met = id => r.metrics.find(m => m.id === id), m = p.move, kb = met('kneeBottom').value, [lo, hi] = met('kneeBottom').range, a = p.after.kneeBottom, mg = 0.3 * (hi - lo), el = met('elbow'), ko = met('kops');
    const tag = JSON.stringify({ dynamic, h, torso, stem, spacers, kb, a, el: el.value, m }), near = q => q.value >= q.range[0] - 2 && q.value <= q.range[1] + 2; n++;
    if (kb >= lo && kb <= hi) assert(a >= lo - 1 && a <= hi + 1, 'kolano na dole w normie zostaje w normie ' + tag);
    // siodło w górę dla kolana u góry nie wpycha kolana na dole w dolny brzeg normy (film 5: 28 mm w górę dawało 31° przy normie 33–43)
    if (m.su > 0 && kb > lo + mg) { up++; assert(a >= lo + mg - 0.6, 'w brzeg normy ' + tag); }
    if (el.value < F.elbowFull(el.range)) continue; arms++;
    assert(m.bf <= 0 && (m.sb <= 0 || ko.value > ko.range[1]), 'dłonie dalej od biodra przy prostych rękach ' + tag);
    if (p.armsLock) { lock++; assert(p.armsLock.value < 78 && p.out.includes('shoulderWrist'), tag); if (!m.su && near(met('hipTop')) && near(met('torso'))) assert(!m.bu && !m.bf, 'kierownica tylko dla barku do nadgarstka ' + tag); }
  }
  assert(n > 100 && up > 5 && arms > 20 && lock > 5, JSON.stringify({ n, up, arms, lock }));
})

t('estymacja: mniej ruchów, ale nie większe; mały ruch zostaje, gdy wyrównuje duży (23.12)', () => {
  const plan = (o, cfg) => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', trainer: true }, cfg)).plan;
  // było: siodło 26 mm w górę i kierownica 76 mm w górę — zamiast kierownicy 5 mm bliżej, przy tych samych kątach w normie
  const a = plan({ saddleH: 640, saddleX: -20, torso: 42, foot: -14 }, { dynamic: true });
  assert(Math.abs(a.move.bu) + Math.abs(a.move.bf) <= 12 && a.penalty < 0.3, JSON.stringify([a.move, a.penalty]));
  // siodło 30 mm do tyłu wydłuża nogę: bez kilku milimetrów w dół kolano na dole wychodziłoby poza normę
  const b = plan({ saddleH: 705, saddleX: -50, torso: 44, foot: -6 }, { dynamic: false });
  assert(b.move.sb >= 25 && b.move.su <= -5 && b.penalty < 0.3 && Math.abs(b.after.kneeBottom - 30) <= 1, JSON.stringify([b.move, b.penalty, b.after.kneeBottom])); // skoro siodło i tak rusza, kolano idzie do środka normy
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
    const shots = [176, 4, 88].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, saddleH, saddleX, torso }).pts, phase: 'auto' })), run = style => F.analyze(shots, { style, dynamic, trainer: true }).plan;
    const e = run('endurance'), r = run('race'), tag = JSON.stringify([saddleH, saddleX, torso, dynamic, e.move, r.move]); n++;
    assert(e.move.su === r.move.su && e.move.sb === r.move.sb, 'siodło zależy od stylu ' + tag); if (e.move.bu !== r.move.bu || e.move.bf !== r.move.bf) bars++;
    // kolano daleko za pedałem nigdy nie cofa siodła, a daleko przed nim — nie przesuwa go do przodu
    if (!dynamic && e.now.kops != null) assert(!(e.now.kops < -60 && e.move.sb > 0) && !(e.now.kops > 20 && e.move.sb < 0), 'siodło w złą stronę ' + tag);
  }
  assert(n > 60 && bars > 10, JSON.stringify({ n, bars })); // styl ma ruszać kierownicę
});

t('normy (audyt 23.12): noga i łokieć mają te same normy na każdym rowerze, od stylu zależy tułów', () => {
  const S = F.STYLES, all = ['race', 'endurance', 'tt', 'xc', 'mtb'], road = all.filter(k => k !== 'tt');
  for (const k of all) { assert.deepStrictEqual(S[k].knee, [25, 35], k); assert.deepStrictEqual(S[k].kneeTop, [null, 115], k); assert(S[k].hipMax == null, k); }
  for (const k of road) { assert.deepStrictEqual(S[k].elbow, [140, 160], k); assert.deepStrictEqual(S[k].kops, [-40, 0], k); assert.strictEqual(S[k].hipMin, 45, k); }
  assert(S.tt.hipMin === 35 && S.tt.kops === null); assert.deepStrictEqual(all.map(k => S[k].torso), [[30, 45], [40, 50], [15, 25], [45, 65], [50, 65]]);
  // kolano nad pedałem na zdjęciu w bezruchu rusza siodło dopiero ponad 20 mm poza normą, jak w filmie
  const run = x => F.analyze([176, 4, 90].map(d => ({ kind: 'side', pts: F.demo({ crankDeg: d, saddleH: 684, saddleX: x, torso: 45, stem: 60 }).pts, phase: 'auto' })), { style: 'endurance', dynamic: false, trainer: true });
  let a = 0, b = 0; for (let x = 40; x <= 100; x += 5) { const r = run(x), k = met(r, 'kops').value; if (k < -61) { b++; assert(r.plan.move.sb < 0, `${k} ${JSON.stringify(r.plan.move)}`); } else if (k < -41 && k > -59) { a++; assert(r.plan.move.sb === 0, `${k} ${JSON.stringify(r.plan.move)}`); } }
  assert(a > 1 && b > 1, JSON.stringify({ a, b }));
});

t('podpowiedź „można lepiej”: ruch ku środkowi normy, gdy nic nie trzeba ruszać (23.12)', () => {
  const run = (o, cfg) => F.analyze([176, 4, 88].map(d => ({ kind: 'side', pts: F.demo(Object.assign({ crankDeg: d, arm: 330, forearm: 290 }, o)).pts, phase: 'auto' })), Object.assign({ style: 'endurance', dynamic: true, trainer: true }, cfg));
  let hints = 0, quiet = 0, bar = 0, need = 0;
  for (const style of ['endurance', 'race', 'mtb']) for (const dynamic of [true, false]) for (let h = 655; h <= 712; h += 3) for (const torso of [36, 41, 46, 52]) for (const stem of [60, 110]) {
    const r = run({ saddleH: h, torso, stem }, { style, dynamic }), p = r.plan, b = p.better, tag = JSON.stringify({ style, dynamic, h, torso, stem, move: p.move, b }), rg = id => met(r, id).range, mid = id => (rg(id)[0] + rg(id)[1]) / 2, kb = p.now.kneeBottom, d = Math.abs(kb - mid('kneeBottom'));
    if (p.move.su) { need++; assert(Math.abs(p.after.kneeBottom - mid('kneeBottom')) <= 1.6 || p.after.kneeTop > 114, 'ruch konieczny prowadzi do środka ' + tag); }
    if (!b) { quiet++; if (!p.move.su && !p.move.sb && p.now.kneeTop < 112) assert(d <= 3.6, 'daleko od środka, a podpowiedzi nie ma ' + tag); continue; }
    hints++; for (const k of ['su', 'sb', 'bf', 'bu']) assert(b.move[k] % 5 === 0 && Math.abs(b.move[k]) <= 30, tag);
    // podpowiedź jest tylko dla części, której nie trzeba ruszać, poprawia co najmniej jeden kąt o 2° i nie wyprowadza nogi z normy
    assert(!(b.saddle && (p.move.su || p.move.sb)) && !(b.bar && (p.move.bf || p.move.bu)), tag);
    if (b.saddle) { assert(b.saddle.some(g => Math.abs(g.now - g.mid) - Math.abs(g.after - g.mid) >= 1.9), tag); assert(b.after.kneeBottom >= rg('kneeBottom')[0] && b.after.kneeBottom <= rg('kneeBottom')[1] && (b.after.kneeTop <= 115.6 || b.after.kneeTop <= p.now.kneeTop), tag); }
    if (b.bar) { bar++; assert(!b.move.bf !== !b.move.bu, 'jeden ruch kierownicy ' + tag); assert(b.bar.every(g => Math.abs(g.after - g.mid) < Math.abs(g.now - g.mid) + 1.2), tag); }
  }
  assert(hints > 100 && quiet > 40 && bar > 10 && need > 20, JSON.stringify({ hints, quiet, bar, need }));
  // siodło w podpowiedzi też nie zależy od stylu; hint — ruch potwierdzony w obu przebiegach (lustro): zero znaczy brak podpowiedzi
  const o = { saddleH: 688, torso: 44, stem: 60 }, e = run(o).plan, q = run(o, { style: 'race' }).plan; assert(e.better && e.better.move.su < 0 && e.better.move.su === q.better.move.su, JSON.stringify([e.better, q.better]));
  assert.strictEqual(run(o, { force: [0, 0, 0, 0], hint: [0, 0, 0, 0] }).plan.better, null); assert.strictEqual(run(o, { force: [0, 0, 0, 0], hint: [-5, 0, 0, 0] }).plan.better.move.su, -5);
});

t('kostka z modelu pozy przesunięta w dół goleni (kalibracja na zdjęciach)', () => {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  lm[24] = { x: 0.5, y: 0.4 }; lm[23] = lm[24]; lm[16] = { x: 0.7, y: 0.45 }; lm[15] = lm[16]; lm[12] = { x: 0.6, y: 0.2 }; lm[11] = lm[12];
  lm[26] = { x: 0.5, y: 0.6 }; lm[25] = lm[26]; lm[28] = { x: 0.5, y: 0.8 }; lm[27] = lm[28];
  const P = F.fromPose(lm, 1000, 1000, 'side'), want = 800 + 200 * F.POSE_ANKLE;
  assert(Math.abs(P.ankle.y - want) < 0.01 && Math.abs(P.ankle.x - 500) < 0.01 && P.knee.y === 600, JSON.stringify(P.ankle));
});

console.log(`\n${n} testów OK`);
