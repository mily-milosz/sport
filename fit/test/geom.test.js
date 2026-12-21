// node fit/test/geom.test.js
const assert = require('assert');
const F = require('../js/geom.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
const side = (o, cfg, phase) => F.analyze([{ kind: 'side', pts: F.demo(o).pts, phase: phase || 'auto' }], cfg || {});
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
  for (const deg of [90, 60, 225]) {
    const r = side(Object.assign({ crankDeg: deg }, o)), kb = met(r, 'kneeBottom');
    assert(kb.est, 'oszacowanie przy ' + deg); near(kb.value, bottom.value, 3, 'kolano na dole z korby ' + deg);
  }
  const r = side(Object.assign({ crankDeg: 100 }, o));
  assert(met(r, 'kneeTop').est); near(met(r, 'kneeTop').value, top.value, 3, 'kolano u góry');
  assert(met(side(Object.assign({ crankDeg: 170 }, o)), 'kops').est, 'kolano nad pedałem — oszacowane');
  // przeliczenie o ponad 120° obrotu korby (z góry na dół i odwrotnie) jest zbyt niepewne — wtedy nie ma liczby, zamiast „~0°”
  assert.strictEqual(met(side(Object.assign({ crankDeg: 10 }, o)), 'kneeBottom').value, null);
  assert.strictEqual(met(side(Object.assign({ crankDeg: 175 }, o)), 'kneeTop').value, null);
});

t('siodło: za nisko → podnieś, za wysoko → opuść, o tyle, żeby kolano wróciło do zakresu', () => {
  const lo = side({ saddleH: 665 }, { style: 'endurance' }), up = rec(lo, 'saddleH');
  assert(/^Podnieś siodło/.test(up.title), up.title);
  const mm = +up.title.match(/(\d+) mm/)[1]; assert(mm >= 5 && mm <= 30, 'rozsądna wielkość: ' + mm);
  const fixed = side({ saddleH: 665 + mm }, { style: 'endurance' });
  assert.strictEqual(met(fixed, 'kneeBottom').status, 'ok', 'po podniesieniu kolano w zakresie: ' + met(fixed, 'kneeBottom').text);
  const hi = side({ saddleH: 712 }, { style: 'endurance' });
  assert(/^Opuść siodło/.test(rec(hi, 'saddleH').title), rec(hi, 'saddleH').title);
  const mm2 = +rec(hi, 'saddleH').title.match(/(\d+) mm/)[1];
  assert.strictEqual(met(side({ saddleH: 712 - mm2 }, { style: 'endurance' }), 'kneeBottom').status, 'ok');
  // zdjęcie z jazdy: zakres o 8° wyżej (Bini, Hume 2016)
  const st = side({ saddleH: 690 }, { style: 'endurance' }), dy = side({ saddleH: 690 }, { style: 'endurance', dynamic: true });
  assert.strictEqual(met(dy, 'kneeBottom').range[0], met(st, 'kneeBottom').range[0] + 8);
  assert.deepStrictEqual(met(st, 'kneeBottom').range, [22, 32]); assert.strictEqual(met(st, 'kneeBottom').ev, 'b'); assert.strictEqual(met(st, 'torso').ev, 'p');
});

t('kierownica: za nisko → podkładki; za daleko → krótszy mostek; cel trafia w zakresy', () => {
  const low = side({ torso: 35, saddleH: 690 }, { style: 'endurance' }), c = rec(low, 'cockpit');
  assert(/[Dd]ołóż \d+ mm podkładek/.test(c.title), c.title);
  assert(c.move.dy > 15 && c.move.target.torso >= 40, 'chwyt w górę');
  const far = side({ torso: 44, stem: 140, saddleH: 690, arm: 330, forearm: 290 }, { style: 'endurance' }), cf = rec(far, 'cockpit');
  if (met(far, 'shoulder').status !== 'ok') { assert(cf && cf.move.dx < 0, 'chwyt bliżej'); assert(/krótszy/.test(cf.title), cf.title); }
  // wszystko w zakresie → brak zalecenia
  const fine = side({ torso: 46, saddleH: 690, stem: 100 }, { style: 'endurance' });
  if (['torso', 'shoulder', 'elbow'].every(k => met(fine, k).status === 'ok')) assert(!rec(fine, 'cockpit'));
  // wyprostowane łokcie: osobna uwaga, a nie dłuższy mostek
  const lock = side({ torso: 46, stem: 90, saddleH: 700 }, { style: 'endurance' });
  if (met(lock, 'elbow').value > 172) { assert(rec(lock, 'elbowLock')); const k = rec(lock, 'cockpit'); assert(!k || !/dłuższy/.test(k.title), k && k.title); }
});

t('styl zmienia ocenę tej samej pozycji; lemondka liczy podłokietniki od łokcia', () => {
  const pts = F.demo({ torso: 38, saddleH: 695 }).pts, run = st => F.analyze([{ kind: 'side', pts, phase: 'auto' }], { style: st });
  assert.strictEqual(met(run('race'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('endurance'), 'torso').status, 'ok');
  assert.notStrictEqual(met(run('xc'), 'torso').status, 'ok');
  assert.deepStrictEqual(Object.keys(F.STYLES), ['race', 'endurance', 'tt', 'clip', 'xc']);
  assert.strictEqual(run('gravel').style, F.STYLES.endurance, 'zapisany styl, którego już nie ma, wraca do domyślnego');
  for (const st of ['tt', 'clip']) { const c = rec(run(st), 'cockpit'); assert(c && c.move.at === 'elbow' && /podłokietniki/i.test(c.title), st + ': ' + (c && c.title)); }
  assert.strictEqual(rec(run('endurance'), 'cockpit').move.at, 'wrist');
  for (const k in F.STYLES) for (const key of ['knee', 'torso', 'shoulder', 'elbow', 'kops', 'drop', 'tilt']) assert(F.STYLES[k][key] === null && key === 'kops' && F.STYLES[k].aero || F.STYLES[k][key][0] < F.STYLES[k][key][1], k + '.' + key);
});

t('chwyt: dolny i aero przesuwają zakresy tułowia i łokcia tylko na kierownicy szosowej', () => {
  const pts = F.demo({ torso: 22, saddleH: 695 }).pts, run = cfg => F.analyze([{ kind: 'side', pts, phase: 'auto' }], cfg);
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
    const r = F.analyze([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { style: 'endurance' });
    assert(met(r, 'saddleH').approx && met(r, 'drop').approx, 'wymiary przybliżone');
    assert.strictEqual(met(r, 'tilt').value, null); assert.strictEqual(met(r, 'stem').value, null);
    const c = rec(r, 'cockpit'); assert(!c || c.move.stem == null, 'bez przeliczania na mostek ze zgadniętych końców');
    delete G.saddleBack.guess; delete G.saddleNose.guess; delete G.bb.guess;
    assert(!met(F.analyze([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], {}), 'saddleH').approx, 'po sprawdzeniu punktów — zwykły pomiar');
  }
});

t('trenażer bez kół: propozycja z samej sylwetki, skala z korby, bez próśb o koła', () => {
  for (const [deg, ph] of [[175, 'bottom'], [90, 'front'], [5, 'top']]) {
    const d = F.demo({ crankDeg: deg, saddleH: 700 }), T = d.pts, body = {};
    for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = T[k];
    const G = F.guessBike(body, { style: 'endurance' }, null), mm = 339 / d.wheelPx;
    assert(!G.rearAxle && !G.frontAxle && !G.tire, 'bez kół');
    for (const [k, tol] of [['bb', 60], ['pedal', 45], ['saddleBack', 90], ['saddleNose', 90], ['bar', 70]]) { assert(G[k] && G[k].guess, k); near(F.dist(G[k], T[k]) * mm, 0, tol, `${k} przy korbie ${deg}°, mm`); }
    const r = F.analyze([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { style: 'endurance', trainer: true });
    assert.strictEqual(r.per[0].phase, ph, 'położenie korby z propozycji'); assert.strictEqual(r.per[0].scaleFrom, 'crank');
    assert(met(r, 'saddleH').approx, 'wymiary przybliżone'); assert(rec(r, 'level') && /Bez kół/.test(rec(r, 'level').title) && !rec(r, 'noscale'));
  }
  // sylwetka, która nie wygląda na kolarza z boku (tułów pionowo), nie dostaje zgadywanego roweru
  const up = F.demo({}).pts, st = { shoulder: { x: up.hip.x + 10, y: up.hip.y - 500 } };
  assert.deepStrictEqual(F.guessBike(Object.assign({}, up, st, { bb: undefined, pedal: undefined }), { style: 'endurance' }, null), {});
  // z suportu i pedału ustawionych automatycznie nie szacuję kolana w innych położeniach korby
  const d5 = F.demo({ crankDeg: 90 }).pts, g5 = Object.assign({}, d5, { bb: Object.assign({ guess: true }, d5.bb) });
  const r5 = F.analyze([{ kind: 'side', pts: g5, phase: 'auto' }], { style: 'endurance' });
  assert(met(r5, 'kneeBottom').value == null && r5.todo.some(x => /Sprawdź suport/.test(x)), 'bez szacunku z niepewnej korby');
  assert(met(F.analyze([{ kind: 'side', pts: d5, phase: 'auto' }], { style: 'endurance' }), 'kneeBottom').est, 'z potwierdzonej — szacunek');
  const p = F.pedalAt({ heel: { x: 0, y: 0 }, toe: { x: 100, y: 0 }, ankle: { x: 10, y: -30 } }, { x: 60, y: -150 }, 172.5);
  near(F.dist(p, { x: 60, y: -150 }), 172.5, 1e-6, 'pedał na okręgu korby'); assert(p.y > 0, 'pod podeszwą');
});

t('kilkanaście centymetrów do celu to pytanie o zdjęcie, nie zalecenie zmiany mostka', () => {
  const r = F.analyze([{ kind: 'side', pts: F.demo({ torso: 38, saddleH: 695 }).pts, phase: 'auto' }], { style: 'tt' }), c = rec(r, 'cockpit');
  assert(c && /od celu — najpierw sprawdź zdjęcie/.test(c.title) && !/mostek (krótszy|dłuższy)/i.test(c.title), c && c.title);
  // To samo z filmu (średnie z obrotów) nie jest przypadkową chwilą: kierunek i pierwszy krok w milimetrach, całość tylko dla orientacji
  const sd = { mean: 0, sd: 1, n: 12 }, f = F.analyze([{ kind: 'side', pts: F.demo({ torso: 38, saddleH: 695 }).pts, phase: 'auto', avg: { torso: sd, shoulder: sd, elbow: sd } }], { style: 'tt', trainer: true }), cf = rec(f, 'cockpit');
  assert(cf && /^Przesuń podłokietniki: na początek \d+ mm/.test(cf.title) && !/sprawdź zdjęcie/.test(cf.title), cf && cf.title);
  const step = cf.title.match(/(\d+) mm/g).map(x => parseInt(x, 10)); assert(Math.max(...step) === 30 && step.every(x => x % 5 === 0), cf.title);
  assert(/Do zakresów brakuje dużo więcej/.test(cf.text) && /nagraj nowy film/.test(cf.text) && Math.hypot(cf.move.dx, cf.move.dy) > 150);
  // na trenażerze bez punktów mostka zalecenie mówi, czym to ustawić
  // bez punktów mostka (trenażer, propozycje): kilka centymetrów to też pierwszy krok do 30 mm, a zalecenie mówi, czym to ustawić
  const noStem = cfg => rec(F.analyze([{ kind: 'side', pts: Object.assign(F.demo({}).pts, { stemBase: undefined }), phase: 'auto' }], Object.assign({ style: 'endurance' }, cfg)), 'cockpit');
  const ct = noStem({ trainer: true }), far = Math.hypot(ct.move.dx, ct.move.dy);
  assert(far > 50 && far < 150 && /^Przesuń kierownicę: na początek .*30 mm w górę$/.test(ct.title) && /wysięgiem i wysokością kierownicy/.test(ct.text) && /Nie zmieniaj tyle naraz/.test(ct.text), ct.title + ' | ' + ct.text);
  assert(/oba końce mostka/.test(noStem({}).text) && !/wysięgiem/.test(noStem({}).text));
  // na trenażerze nie przeliczam na długość mostka, nawet gdy jego punkty są zaznaczone — regulowana rama nie ma mostka do wymiany
  const trS = rec(F.analyze([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], { style: 'endurance', trainer: true }), 'cockpit');
  assert(/^Przesuń kierownicę: /.test(trS.title) && !/mostek (krótszy|dłuższy)|podkładek/i.test(trS.title), trS.title);
  // łokieć już prawie prosty, a zakresy tułowia i barku chcą kierownicy dalej: zapasu w rękach nie ma — zalecenie „nie odsuwaj”, bez przesunięcia i bez celu na zdjęciu
  // (od 21.12.2026 bark 60–93° rzadko sam żąda dalszej kierownicy — tu tułów jest za nisko przy prostym łokciu)
  const lock = o => F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ torso: 35, arm: 300, stem: 100 }, o)).pts, phase: 'auto' }], { style: 'endurance', trainer: true });
  const lk = lock({ spacers: -40 }), ch = lk.recs.filter(x => x.id === 'cockpit');
  assert(lk.metrics.find(m => m.id === 'elbow').value >= 155 && ch.length === 1 && ch[0].hold && !ch[0].move && ch[0].level === 'info', JSON.stringify(ch));
  assert(/^Kierownicy nie odsuwaj/.test(ch[0].title) && /wyszłoby „kierownica do przodu” \(\d+ mm do przodu/.test(ch[0].text) && /obniżaj kierownicę po 5–10 mm/.test(ch[0].text), ch[0].text);
  const fr = lock({ spacers: 0 }), cm = rec(fr, 'cockpit'); // ten sam tułów, ale łokieć ugięty — zwykłe zalecenie
  assert(fr.metrics.find(m => m.id === 'elbow').value < 155 && !cm.hold && cm.move.dx > 10 && /do przodu/.test(cm.title), cm.title);
  // z punktami mostka zostaje przeliczenie na mostek i podkładki
  assert(/podkładek|mostek/i.test(rec(F.analyze([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], { style: 'endurance' }), 'cockpit').title));
});

t('pozycja aero przy stylu szosowym: pytanie o styl zamiast zaleceń dla kierownicy i cofania siodła', () => {
  // zdjęcie z czasówki: punkty postawione ręcznie (px), korba u góry
  const P = { rearAxle: [845, 1824], frontAxle: [2460, 1826], tire: [2460, 1280], bb: [1524, 1925], pedal: [1603, 1661], saddleBack: [1055, 813], saddleNose: [1440, 858],
    shoulder: [2105, 480], elbow: [2208, 898], wrist: [2590, 800], hip: [1375, 760], knee: [2010, 1015], ankle: [1560, 1470], heel: [1370, 1489], toe: [1758, 1698] }, pts = {};
  for (const k in P) pts[k] = { x: P[k][0], y: P[k][1] };
  const run = cfg => F.analyze([{ kind: 'side', pts, phase: 'auto' }], Object.assign({ dynamic: true }, cfg));
  const r = run({ style: 'race', grip: 'drops' }), q = rec(r, 'style');
  assert(q && q.actions.map(a => a.set.style || a.set.grip).join() === 'tt,clip,aero', 'pytanie o styl z trzema odpowiedziami');
  assert(!rec(r, 'cockpit') && !rec(r, 'setback'), 'bez zaleceń liczonych dla złego stylu');
  assert.strictEqual(r.recs[0].id, 'style', 'na samej górze');
  for (const cfg of [{ style: 'tt' }, { style: 'clip' }, { style: 'race', grip: 'aero' }]) assert(!rec(run(cfg), 'style'), 'po wyborze pytanie znika');
  assert(!rec(run({ style: 'xc' }), 'style').actions.some(a => a.set.grip), 'prosta kierownica: bez chwytu aero');
  // zwykła pozycja na klamkach i w dolnym chwycie nie wywołuje pytania
  for (const torso of [36, 40, 46, 55]) for (const grip of ['hoods', 'drops']) assert(!rec(F.analyze([{ kind: 'side', pts: F.demo({ torso }).pts, phase: 'auto' }], { style: 'race', grip }), 'style'), `tułów ${torso}°, ${grip}`);
});

t('zdjęcia muszą się zgadzać między sobą: kolano na dole i u góry, sylwetka, dolny chwyt', () => {
  // Między pedałem u góry a na dole noga wydłuża się o ok. dwie długości korby. Gdy z kątów kolana wychodzi wyraźnie co innego,
  // któreś zdjęcie jest złe (np. rozmyta klatka z filmu) — wtedy nie ma zalecenia zmiany siodła, tylko prośba o sprawdzenie zdjęć.
  const pair = (a, b, cfg) => F.analyze([{ kind: 'side', pts: F.demo(Object.assign({ crankDeg: 175 }, a)).pts, phase: 'auto' }, { kind: 'side', pts: F.demo(Object.assign({ crankDeg: 5 }, b)).pts, phase: 'auto' }], Object.assign({ style: 'race' }, cfg));
  const same = pair({}, {}); assert(!rec(same, 'legfit') && /^Podnieś siodło o ok\. \d+ mm$/.test(rec(same, 'saddleH').title) && rec(same, 'saddleH').mm > 0);
  for (const cfg of [{}, { trainer: true, dynamic: true }]) for (const h of [640, 700]) assert(!rec(pair({ saddleH: h }, { saddleH: h }, cfg), 'legfit'), 'spójna para zdjęć nie budzi wątpliwości: ' + h);
  const off = pair({ saddleH: 630 }, { saddleH: 690 }), lf = rec(off, 'legfit'), sh = rec(off, 'saddleH'), kb = met(off, 'kneeBottom');
  assert(lf && lf.level === 'warn' && lf.ratio < 0.85 && /powinna o ok\. 3\d\d mm/.test(lf.text), lf && lf.text);
  // zdjęcia nie dokładnie w skrajnych położeniach (5:00 i 1:00) to nie niezgodność — oczekiwane wydłużenie liczę dla faktycznej korby
  for (const [db, dt] of [[150, 30], [200, 340], [160, 15]]) { const P2 = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: db }).pts, phase: 'bottom' }, { kind: 'side', pts: F.demo({ crankDeg: dt }).pts, phase: 'top' }], { style: 'race' }); assert(!rec(P2, 'legfit'), `korba ${db}° i ${dt}°: ${rec(P2, 'legfit') && rec(P2, 'legfit').ratio}`); }
  assert(sh.level === 'info' && sh.unsure && sh.mm == null && /najpierw sprawdź zdjęcia/.test(sh.title) && /siodło jest za niskie/.test(sh.text) && /nie zmieniaj/.test(sh.text), sh.title + ' | ' + sh.text);
  assert(kb.status === 'bad' && kb.soft && /niepewne/.test(kb.note));
  assert(rec(pair({ saddleH: 720 }, { saddleH: 640 }), 'legfit').ratio > 1.2, 'za duży zakres ruchu też się nie zgadza');
  // zdjęcie, na którym model pozy zwinął nogę w kłębek, nie trafia do pomiarów
  const pts = F.demo({ crankDeg: 175 }).pts, odd = F.analyze([{ kind: 'side', pts: Object.assign({}, pts, { knee: { x: pts.hip.x + 6, y: pts.hip.y + 4 } }), phase: 'auto' }, { kind: 'side', pts: F.demo({ crankDeg: 5 }).pts, phase: 'auto' }], { style: 'race' });
  assert(/^Zdjęcie 1: punkty nie układają się/.test(rec(odd, 'pose').title) && odd.per[0].odd && odd.metrics.every(m => m.value == null || m.src !== 0) && !rec(odd, 'legfit'));
  assert(!rec(F.analyze([{ kind: 'side', pts, phase: 'auto' }], { style: 'race' }), 'pose'));
  // dolny chwyt: ugięty łokieć to sposób jazdy, nie błąd kierownicy — bez czerwonej oceny i bez kilkunastu centymetrów „do celu”
  const dr = F.analyze([{ kind: 'side', pts: F.demo({ torso: 27 }).pts, phase: 'auto' }], { style: 'race', grip: 'drops' });
  assert.deepStrictEqual(met(dr, 'elbow').range, [110, 168]); assert.deepStrictEqual(met(dr, 'shoulder').range, [55, 92]);
  assert(met(dr, 'shoulder').status === 'ok' && met(dr, 'elbow').status !== 'bad' && !(rec(dr, 'cockpit') && /od celu/.test(rec(dr, 'cockpit').title)));
  assert.deepStrictEqual(met(F.analyze([{ kind: 'side', pts: F.demo({}).pts, phase: 'auto' }], { style: 'race' }), 'elbow').range, [150, 170], 'klamki bez zmian');
});

t('trenażer: pedał z przodu albo z tyłu po położeniu stopy; kolano nad pedałem z propozycji jest tylko przybliżone', () => {
  const tr = { style: 'race', trainer: true }, strip = o => { const p = Object.assign({}, F.demo(o).pts); for (const k of ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire']) delete p[k]; return p; };
  for (const [deg, want] of [[90, 'front'], [110, 'front'], [270, 'back'], [250, 'back']]) {
    const P = strip({ crankDeg: deg }), g = F.guessBike(P, tr, null, 'auto'), r = F.analyze([{ kind: 'side', pts: Object.assign(P, g), phase: 'auto' }], tr);
    assert.strictEqual(r.per[0].phase, want, 'korba ' + deg + '°');
  }
  const P = strip({ crankDeg: 90, saddleX: -60 }), r = F.analyze([{ kind: 'side', pts: Object.assign(P, F.guessBike(P, tr, null, 'auto')), phase: 'auto' }], tr), ko = met(r, 'kops'), sb = rec(r, 'setback');
  assert(ko.value != null && ko.approx, 'środek pedału z propozycji → wartość przybliżona');
  if (sb) assert(sb.rough && /najpierw sprawdź środek pedału/.test(sb.title), sb.title);
  const ok = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 90 }).pts, phase: 'auto' }], { style: 'race' }); assert(!met(ok, 'kops').approx);
});

t('pedał z tyłu: osobne położenie, kąt kolana tylko do wglądu, bez szacowania wyprostu na dole', () => {
  for (const deg of [245, 270, 277, 295]) {
    const d = F.demo({ crankDeg: deg }), r = F.analyze([{ kind: 'side', pts: d.pts, phase: 'auto' }], { style: 'race' });
    assert.strictEqual(r.per[0].phase, 'back', `korba ${deg}°`);
    assert(met(r, 'kneeBottom').value == null && !rec(r, 'saddle'), 'bez wyprostu i bez zalecenia wysokości siodła');
    const k = met(r, 'kneeBack'); assert(k.value > 60 && k.value < 115 && !k.est && !k.range, 'kolano zmierzone, bez zakresu');
    assert(r.todo.some(x => /Z pedału z tyłu nie szacuję/.test(x)));
  }
  assert.strictEqual(F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 215 }).pts, phase: 'auto' }], {}).per[0].phase, 'other');
  // ręczny wybór „z tyłu” działa tak samo; a z ujęcia z tyłu i z dołu razem wysokość siodła jest z dolnego
  const both = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 270 }).pts, phase: 'auto' }, { kind: 'side', pts: F.demo({ crankDeg: 175 }).pts, phase: 'auto' }], {});
  assert(met(both, 'kneeBottom').value != null && !met(both, 'kneeBottom').est && met(both, 'kneeBottom').src === 1);
  // trenażer bez kół: pedał z tyłu rozpoznany po stopie pod biodrem
  const d = F.demo({ crankDeg: 270, saddleH: 700 }), body = {};
  for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) body[k] = d.pts[k];
  const G = F.guessBike(body, { style: 'endurance' }, null);
  near(F.dist(G.bb, d.pts.bb) * 339 / d.wheelPx, 0, 70, 'suport przy pedale z tyłu, mm');
  assert.strictEqual(F.analyze([{ kind: 'side', pts: Object.assign({}, body, G), phase: 'auto' }], { trainer: true }).per[0].phase, 'back');
});

t('bez punktów roweru są same kąty ciała, a korba nie jest zgadywana', () => {
  const P = {}, src = F.demo({}).pts; for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) P[k] = src[k];
  const r = F.analyze([{ kind: 'side', pts: P, phase: 'auto' }], {});
  assert.strictEqual(r.per[0].phase, 'other'); assert.strictEqual(met(r, 'kneeBottom').value, null);
  assert(met(r, 'torso').value != null && met(r, 'elbow').value != null);
  assert(rec(r, 'noscale') && rec(r, 'level'));
  // ręcznie wskazane położenie korby wystarcza do oceny kolana
  const r2 = F.analyze([{ kind: 'side', pts: P, phase: 'bottom' }], {});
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
  const r = F.analyze([{ kind: 'front', pts: P }], { style: 'race' });
  assert(/Lewe kolano ucieka na zewnątrz/.test(rec(r, 'lKnee').title)); assert(/Prawe kolano ucieka do środka/.test(rec(r, 'rKnee').title)); assert(rec(r, 'pelvis'));
  assert.strictEqual(met(F.analyze([{ kind: 'front', pts: P }], { style: 'tt' }), 'hands').status, 'info', 'na lemondce szerokości chwytu nie oceniam');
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
  r = side({ saddleH: 710, foot: 14 }, { style: 'race' });
  assert(met(r, 'kneeBottom').status === 'ok' && met(r, 'foot').value > 36, 'kolano w zakresie, stopa ' + met(r, 'foot').value);
  assert(rec(r, 'foot') && rec(r, 'foot').level === 'warn' && /za wysoko/.test(rec(r, 'foot').title) && /opuść siodło o ok\. \d+ mm/.test(rec(r, 'foot').text), 'sięganie palcami');
  // kolano o 1–2° poza zakresem przy typowej stopie: granica, nie zalecenie zmiany (i bez milimetrów dla wniosków z filmu)
  for (const h of [690, 695, 700, 705, 710]) {
    r = side({ saddleH: h }, { style: 'race' }); const m = met(r, 'kneeBottom'), s = rec(r, 'saddleH'), off = Math.max(22 - m.value, m.value - 32);
    if (off > 0 && off <= 2.5) assert(s.soft && s.level === 'info' && s.mm === undefined && /na granicy zakresu/.test(s.title) && /3–5 mm/.test(s.text), h + ': ' + s.title);
    else if (off > 2.5) assert(!s.soft && /siodło/i.test(s.title) && !/granicy/.test(s.title), h + ': ' + s.title);
    else assert(!s, h + ': w zakresie bez zalecenia');
  }
  // kolano w zakresie, ale pięta opada: siodło może być za nisko
  r = side({ saddleH: 650, foot: -30 }, { style: 'race' });
  assert(met(r, 'kneeBottom').status === 'ok' && rec(r, 'foot') && rec(r, 'foot').level === 'info' && /za nisko/.test(rec(r, 'foot').title), 'opadająca pięta');
  // kolano poza zakresem tylko przez stopę: siodła nie ruszać
  r = side({ saddleH: 666, foot: -30 }, { style: 'race' });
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
  assert(met(F.analyze([{ kind: 'side', pts: P, phase: 'bottom' }], {}), 'axle').value == null, 'z propozycji pedału nie liczę');
  P.pedal = { x: P.pedal.x, y: P.pedal.y, der: true };
  assert(met(F.analyze([{ kind: 'side', pts: P, phase: 'bottom' }], {}), 'axle').value == null, 'z pedału dopasowanego do stopy też nie');
  // praca kostki i stopa u góry: tylko gdy są dane
  assert(met(r, 'ankleRange').value == null && met(r, 'footTop').value == null);
  r = F.analyze([{ kind: 'side', pts: F.demo({ crankDeg: 0 }).pts, phase: 'auto', more: { ankleRange: { mean: 24, sd: 2, n: 20 } } }], {});
  assert(met(r, 'footTop').value != null && met(r, 'ankleRange').value === 24 && met(r, 'ankleRange').avg.n === 20);
});

t('film: skala z okręgu korby, kamera skośnie, noga a przekrok', () => {
  const pts = fit => { const P = F.demo({}).pts; if (fit) P.bb = Object.assign({}, P.bb, { fit: true }); return P; };
  const run = (fit, cfg, more) => F.analyze([{ kind: 'side', pts: pts(fit), phase: 'auto', more }], Object.assign({ style: 'race' }, cfg));
  const mmOf = r => +rec(r, 'saddleH').title.match(/(\d+) mm/)[1];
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
  assert(F.WEIGHTS.kneeBottom > F.WEIGHTS.hipTop && F.WEIGHTS.hipTop > F.WEIGHTS.elbow && F.WEIGHTS.elbow > F.WEIGHTS.shoulder);
  const r = side({ saddleH: 640 }, { style: 'endurance' });
  assert(met(r, 'kneeBottom').w === 3 && met(r, 'shoulder').w === 0.5);
  assert(r.focus.length && r.focus[0].id === 'kneeBottom', 'za niskie siodło idzie pierwsze: ' + r.focus.map(f => f.id));
  for (let i = 1; i < r.focus.length; i++) assert(r.focus[i - 1].penalty >= r.focus[i].penalty);
  assert.strictEqual(met(r, 'kneeBottom').zone, 'out');
  const ok = side({ saddleH: 690 }, { style: 'endurance' }); assert(['ok', 'edge'].includes(met(ok, 'kneeBottom').zone));
});

t('suport z osi pedału na kilku zdjęciach: okrąg przez punkty, mediana z trójek', () => {
  const c = { x: 400, y: 300 }, r = 50, at = d => ({ x: c.x + r * Math.cos(d * Math.PI / 180), y: c.y + r * Math.sin(d * Math.PI / 180) });
  const q = F.pedalCircle([at(90), at(-5), at(180), at(268)]);
  near(q.x, 400, 1e-6, 'x'); near(q.y, 300, 1e-6, 'y'); near(q.r, 50, 1e-6, 'r');
  const n = F.pedalCircle([at(90), { x: at(0).x + 2, y: at(0).y - 1 }, at(180), at(270)]); near(n.x, 400, 2, 'z szumem x'); near(n.y, 300, 2, 'z szumem y');
  assert.strictEqual(F.pedalCircle([at(0), at(90)]), null, 'dwa punkty to za mało');
});

console.log(`\n${n} testów OK`);
