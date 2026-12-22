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
  assert(r.t0 > 7 && r.t1 < film.dur - 4.5, // chodzenie (do 7. sekundy) i zsiadanie pominięte
    `pedałowanie od ${r.t0} do ${r.t1}`);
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
  // chwyt złapany na chwilę (niecałe 2 obroty) nie tworzy osobnej pozycji
  const short = synth.film([['hoods', 20, 80], ['move', 1, 80], ['drops', 1.4, 80], ['move', 1, 80], ['hoods', 15, 80]], { seed: 9 }), s = M.analyze(short.frames, { w: short.w, h: short.h });
  assert.deepStrictEqual(s.segs.map(x => x.kind), ['hoods']); assert.strictEqual(s.segs[0].spans.length, 2, 'ta sama pozycja w dwóch odcinkach');
  // pozycje trzymane po ok. 5 s (4–6 obrotów) są rozpoznawane wszystkie — tak wygląda film nagrany „na szybko”
  const quick = synth.film([['hoods', 6, 72], ['move', 1, 72], ['tops', 5, 72], ['move', 1, 72], ['drops', 5, 72], ['move', 1.2, 72], ['clip', 5, 72]], { fps: 20, seed: 4 }), q = M.analyze(quick.frames, { w: quick.w, h: quick.h, clip: true });
  assert.deepStrictEqual(q.segs.map(x => x.kind), ['hoods', 'tops', 'drops', 'clip']); assert(q.segs.every(x => x.n >= 3 && x.n <= 8), JSON.stringify(q.segs.map(x => x.n)));
  for (const x of q.segs) near(x.stat.kneeBottom.mean, synth.truth().knee6, 4, 'kolano z kilku obrotów: ' + x.kind);
});

t('wnioski z zestawienia pozycji', () => {
  const row = (name, n, kb, st, hip, hs, torso, sd) => ({ name, n, cadence: 80, m: { kneeBottom: { value: kb, status: st, range: [30, 40], sd: sd || 1.5 }, hipTop: { value: hip, status: hs, range: [40, null] }, torso: { value: torso, status: 'ok' } } });
  const ok = M.summary([row('Klamki', 30, 38, 'ok', 52, 'ok', 42), row('Lemondka', 28, 40, 'ok', 44, 'ok', 22)]);
  assert(/Wysokość siodła pasuje/.test(ok[0].text) && ok[0].level === 'ok');
  assert(ok.some(x => /Najciaśniejsze biodro: Lemondka, 44°/.test(x.text)) && ok.some(x => /Tułów: od 42° \(Klamki\) do 22° \(Lemondka\)/.test(x.text)) && ok.some(x => /58 obrotów w 2 pozycjach/.test(x.text)));
  const low = M.summary([row('Klamki', 30, 49, 'bad', 52, 'ok', 42), row('Lemondka', 28, 55, 'bad', 37, 'warn', 22, 6)]);
  assert(/siodło jest za nisko/.test(low[0].text) && low[0].level === 'warn');
  assert(low.some(x => /różni się o 6°/.test(x.text)) && low.some(x => /Nierówny ruch/.test(x.text)) && low.some(x => /poniżej minimum/.test(x.text)));
  assert(!low.some(x => /Mało obrotów|mało czytelne|Kierownica/.test(x.text)));
  // film nagrany „na szybko” i rozmyty: mało obrotów, szum punktów zamiast „nierównego ruchu”, milimetry siodła i jedna wskazówka dla kierownicy
  const hi = M.summary([Object.assign(row('Klamki', 6, 15, 'bad', 85, 'ok', 53, 7), { kind: 'hoods', noise: 5.3, saddle: -34, cockpit: 'Przesuń kierownicę: na początek 30 mm do przodu i 25 mm w górę', move: { dx: 60, dy: 50 } }),
    Object.assign(row('Dolny chwyt', 5, 24, 'bad', 62, 'ok', 38), { kind: 'drops', noise: 3.1, saddle: -24, cockpit: 'Przesuń kierownicę: 60 mm w górę', move: { dx: 0, dy: 60 } }), Object.assign(row('Lemondka', 12, 36, 'ok', 50, 'ok', 30), { kind: 'clip', noise: 2 })]);
  const hk = hi.find(x => /^Kolano na dole/.test(x.text));
  assert(/siodło jest za wysoko\. Z pozycji wychodzi 24–34 mm w dół — przestaw od razu tyle, ile wychodzi średnio/.test(hk.text), hk.text);
  assert(/mało czytelne/.test(hi[0].text), 'to, na ile filmowi można ufać, stoi na początku wniosków');
  const cam = M.summary([Object.assign(row('Klamki', 30, 38, 'ok', 52, 'ok', 42), { camera: 'flat' })]);
  assert(cam[0].level === 'warn' && /tylko orientacyjne wyniki/.test(cam[0].text) && /^Kolano na dole/.test(cam[1].text));
  // okrąg ma dobry kształt, tylko punkty stopy skaczą: to rozmycie, nie kamera — jedna spokojna uwaga zamiast dwóch ostrzeżeń
  const nz = M.summary([Object.assign(row('Klamki', 30, 38, 'ok', 52, 'ok', 42), { camera: 'noisy', noise: 4.6 })]);
  assert(nz[0].level === 'info' && /kamera stoi dobrze/.test(nz[0].text) && /„Klamki”.*o ok\. 5°/.test(nz[0].text) && !nz.some(x => /orientacyjne wyniki|mało czytelne/.test(x.text)), nz[0].text);
  assert(hi.some(x => /Mało obrotów: Klamki \(6\), Dolny chwyt \(5\)/.test(x.text)) && hi.some(x => x.level === 'warn' && /mało czytelne \(Klamki\).*o ok\. 5°/.test(x.text)) && !hi.some(x => /Nierówny ruch/.test(x.text)));
  const ck = hi.find(x => /^Kierownica — z rachunku: Klamki: 60 mm do przodu i 50 mm w górę; Dolny chwyt: 60 mm w górę\./.test(x.text)); assert(ck && /Do przestawienia: 60 mm do przodu i 50 mm w górę \(liczone przy obecnym siodle/.test(ck.text), JSON.stringify(hi.map(x => x.text)));
  // Wnioski nie mogą się wykluczać. Kolano o 1–2° pod zakresem to granica, nie „siodło za wysoko” — i wtedy kierownica nie czeka na siodło.
  const kn = (name, kind, kb, hip, hs, extra) => Object.assign(row(name, 8, kb, kb < 33 ? 'warn' : 'ok', hip, hs, 40), { kind }, extra);
  const eg = M.summary([kn('Klamki', 'hoods', 35, 64, 'ok', { cockpit: 'Przesuń kierownicę: na początek 30 mm do przodu', move: { dx: 60, dy: 0 } }), kn('Na kierownicy', 'tops', 31, 66, 'ok', { soft: true }), kn('Lemondka', 'clip', 32, 34, 'bad', { soft: true })]);
  assert(eg[0].level === 'info' && /granica zakresu \(Na kierownicy, Lemondka\)/.test(eg[0].text) && /siodła nie trzeba zmieniać/.test(eg[0].text) && !/za wysoko|mm w dół/.test(eg[0].text), eg[0].text);
  assert(!eg.some(x => /Najpierw popraw siodło/.test(x.text)));
  // ciasne biodro a kierownica dalej: sprzeczność nazwana wprost, a rada dotyczy sprzętu tej pozycji
  const hipL = eg.find(x => /Najciaśniejsze biodro: Lemondka, 34°/.test(x.text));
  assert(/wyżej ustawiona lemondka/.test(hipL.text) && /kłóci z innymi wnioskami: kierownica nie idzie dalej ani niżej/.test(hipL.text), hipL.text);
  // siodło faktycznie za wysoko i ciasne biodro: opuszczenie siodła też je zamyka
  const hc = M.summary([kn('Klamki', 'hoods', 22, 34, 'bad', { saddle: -25, cockpit: 'Przesuń kierownicę: 20 mm w dół', move: { dx: 0, dy: -20 } })].map(x => { x.m.kneeBottom.status = 'bad'; return x; }));
  assert(/kłóci z innymi wnioskami: opuszczenie siodła zamyka biodro jeszcze bardziej/.test(hc.find(x => /Najciaśniejsze biodro/.test(x.text)).text) && /wyżej ustawiona kierownica/.test(hc.find(x => /Najciaśniejsze biodro/.test(x.text)).text));
  assert(!/kłóci/.test(low.find(x => /poniżej minimum/.test(x.text)).text), 'siodło za nisko nie zamyka biodra — bez uwagi o sprzeczności');
});

t('wynik z filmu: jedna decyzja dla siodła i kierownicy ze wszystkich pozycji', () => {
  const row = (name, kind, kb, st, hip, hs, extra) => Object.assign({ name, kind, n: 12, cadence: 76, m: { kneeBottom: { value: kb, status: st, range: [30, 40], sd: 2 }, hipTop: { value: hip, status: hs, range: [39, null] }, torso: { value: 40, status: 'ok' } } }, extra);
  const by = (v, k) => v.find(x => x.key === k), ck = (dx, dy) => ({ cockpit: 'Przesuń kierownicę: …', move: { dx, dy } });
  // cztery chwyty, wszystkie chcą kierownicy dalej i wyżej, biodro w niskich pozycjach na minimum: jedna linijka dla siodła, jedna dla kierownicy
  // waga pozycji (czas jazdy): aero na klamkach ×1 z 5 — biodro 3° pod minimum to tylko 0,6°, kierownica idzie całym ruchem
  let v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(89, 39)), row('Na kierownicy', 'tops', 38, 'ok', 70, 'ok', ck(84, 17)), row('Dolny chwyt', 'drops', 36, 'ok', 39, 'ok', ck(193, 72)), row('Aero na klamkach', 'aero', 38, 'ok', 36, 'warn')]);
  assert.deepStrictEqual(v.map(x => x.key), ['saddle', 'bar']); assert.strictEqual(by(v, 'bar').text, '90 mm do przodu i 40 mm w górę');
  // dopiero duży niedobór w aero (14° × 0,2 = 2,8° > martwej strefy) ogranicza ruch kierownicy
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(89, 39)), row('Na kierownicy', 'tops', 38, 'ok', 70, 'ok', ck(84, 17)), row('Dolny chwyt', 'drops', 36, 'ok', 39, 'ok', ck(193, 72)), row('Aero na klamkach', 'aero', 38, 'ok', 25, 'warn')]);
  assert.deepStrictEqual(v.map(x => x.key), ['saddle', 'bar', 'hip']);
  assert(by(v, 'saddle').text === 'zostaw' && /35–38°/.test(by(v, 'saddle').why) && by(v, 'saddle').level === 'ok');
  assert(by(v, 'bar').text === '15 mm do przodu i 5 mm w górę' && /mały krok, bo biodro w pozycji „Aero na klamkach” jest na minimum/.test(by(v, 'bar').why) && /łokcie się prostowały.*cofnij/.test(by(v, 'bar').why), JSON.stringify(by(v, 'bar')));
  assert(/pilnuj w pozycji „Aero na klamkach”/.test(by(v, 'hip').text) && /25° przy minimum 39°/.test(by(v, 'hip').why));
  // biodro 1° pod minimum to martwa strefa (2°): nie ogranicza kierownicy i nie dostaje własnej linijki
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(89, 39)), row('Aero na klamkach', 'aero', 38, 'ok', 38, 'warn')]);
  assert(by(v, 'bar').text === '90 mm do przodu i 40 mm w górę' && by(v, 'bar').dx === 90 && !by(v, 'hip'));
  // bez ciasnego biodra: pełny pierwszy krok, z rachunkiem w uzasadnieniu
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(89, 39)), row('Dolny chwyt', 'drops', 36, 'ok', 45, 'ok', ck(193, 72))]);
  assert(by(v, 'bar').text === '90 mm do przodu i 40 mm w górę' && !/pierwszy krok/.test(by(v, 'bar').why) && !by(v, 'hip'), 'całość z rachunku naraz');
  // biodro dużo poniżej minimum: ruch do przodu odpada, zostaje to, co biodra nie zamyka
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(60, 20)), row('Dolny chwyt', 'drops', 36, 'ok', 31, 'bad')]);
  assert(by(v, 'bar').text === '20 mm w górę' && /już za ciasne/.test(by(v, 'bar').why) && by(v, 'hip').level === 'bad', JSON.stringify(v));
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(60, 0)), row('Dolny chwyt', 'drops', 36, 'ok', 31, 'bad')]);
  // …a gdy nic nie zostaje i tułów ma zapas: kierownica 10 mm w górę, żeby biodro otworzyć (zamiast „zostaw”)
  assert(by(v, 'bar').text === '40 mm w górę' && /otwiera biodro w pozycji „Dolny chwyt” \(31° przy minimum 39°\)/.test(by(v, 'bar').why) && /sprawdź ten kąt na nowym filmie/.test(by(v, 'hip').why), JSON.stringify(v));
  // bez zapasu w tułowiu (klamki już przy górnej granicy) kierownica zostaje, a biodro dostaje uczciwą uwagę — bez rady o korbie
  const tight = [row('Klamki', 'hoods', 35, 'ok', 63, 'ok'), row('Dolny chwyt', 'drops', 36, 'ok', 31, 'bad')]; tight[0].m.torso = { value: 54.5, status: 'ok', range: [40, 55] };
  v = M.verdict(tight); assert(by(v, 'bar').text === 'zostaw' && /wyprostowałaby tułów ponad zakres/.test(by(v, 'hip').why) && !/korb/.test(JSON.stringify(v)), JSON.stringify(v));
  // pozycje ciągną w przeciwne strony: ten kierunek odpada; klamki w zakresach — kierownica zostaje, choć inny chwyt ma własny rachunek
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(40, 20)), row('Dolny chwyt', 'drops', 36, 'ok', 50, 'ok', ck(-30, 25))]);
  assert(by(v, 'bar').text === '20 mm w górę' && /się nie zgadzają/.test(by(v, 'bar').why), JSON.stringify(by(v, 'bar')));
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok'), row('Dolny chwyt', 'drops', 36, 'ok', 50, 'ok', ck(40, 30))]);
  assert(by(v, 'bar').text === 'zostaw' && by(v, 'bar').level === 'ok' && /w pozycji „Klamki”/.test(by(v, 'bar').why));
  // łokieć na klamkach już prawie prosty (zalecenie pozycji: „nie odsuwaj”): kierownica zostaje, choć inne chwyty chcą jej dalej
  const hold = [Object.assign(row('Klamki', 'hoods', 35, 'ok', 63, 'ok', { cockpit: 'Kierownicy nie odsuwaj — łokieć jest już prawie prosty', hold: true }), {}), row('Dolny chwyt', 'drops', 36, 'ok', 45, 'ok', ck(193, 72))];
  hold[0].m.elbow = { value: 159, status: 'ok' }; v = M.verdict(hold);
  assert(by(v, 'bar').text === 'zostaw' && by(v, 'bar').level === 'ok' && /łokieć w pozycji „Klamki” jest już prawie prosty \(159°\)/.test(by(v, 'bar').why), JSON.stringify(by(v, 'bar')));
  assert(/Klamki: nie odsuwać \(łokieć prawie prosty\); Dolny chwyt: 193 mm do przodu/.test(M.summary(hold).find(x => /^Kierownica — z rachunku/.test(x.text)).text));
  // siodło do zmiany: krok 5–10 mm, a kierownica czeka; lemondka ma własną linijkę
  v = M.verdict([row('Klamki', 'hoods', 18, 'bad', 63, 'ok', Object.assign({ saddle: -34 }, ck(60, 20))), row('Dolny chwyt', 'drops', 25, 'bad', 50, 'ok', { saddle: -24 }), row('Lemondka', 'clip', 27, 'bad', 45, 'ok', { saddle: -18, cockpit: 'Przesuń podłokietniki: …', move: { dx: -20, dy: 10 } })]);
  assert(by(v, 'saddle').text === '25 mm w dół' && by(v, 'saddle').mm === -25 && /z rachunku 18–34 mm w pozycjach — przestaw od razu/.test(by(v, 'saddle').why) && by(v, 'saddle').level === 'bad');
  assert(by(v, 'bar').text === '60 mm do przodu i 20 mm w górę' && /liczone przy obecnym siodle/.test(by(v, 'bar').why) && by(v, 'pads').text === '20 mm do tyłu i 10 mm w górę', JSON.stringify(v));
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok'), row('Lemondka', 'clip', 36, 'ok', 45, 'ok', { cockpit: 'Przesuń podłokietniki: …', move: { dx: -20, dy: 10 } })]);
  assert(by(v, 'bar').text === 'zostaw' && by(v, 'pads').text === '20 mm do tyłu i 10 mm w górę' && by(v, 'pads').label === 'Podłokietniki');
  // kolano na granicy zakresu nie rusza siodła i nie wstrzymuje kierownicy; rozmyta stopa i skośna kamera to osobna, krótka linijka
  v = M.verdict([row('Klamki', 'hoods', 31, 'warn', 63, 'ok', Object.assign({ soft: true, camera: 'noisy' }, ck(20, 0)))]);
  assert(by(v, 'saddle').text === 'zostaw' && /na granicy zakresu/.test(by(v, 'saddle').why) && by(v, 'bar').text === '20 mm do przodu' && by(v, 'film').level === 'info');
  v = M.verdict([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', { camera: 'flat' })]);
  assert(by(v, 'film').level === 'warn' && by(v, 'film').text === 'wynik orientacyjny' && !/w pozycji/.test(by(v, 'bar').why));
  // siodło przód–tył: tylko z pozycji na klamkach, zmiana dopiero ponad 20 mm poza zakresem i najwyżej 10 mm; najpierw wysokość
  const kp = (rows, vals) => rows.map((x, i) => { if (vals[i] != null) x.m.kops = { value: vals[i], status: 'ok', range: i ? null : [-35, -5], sd: 20, soft: true }; return x; });
  const two = () => [row('Klamki', 'hoods', 35, 'ok', 63, 'ok'), row('Dolny chwyt', 'drops', 36, 'ok', 45, 'ok')];
  v = M.verdict(kp(two(), [-10, null])); assert(by(v, 'fore').text === 'zostaw' && by(v, 'fore').level === 'ok' && /10 mm za osią pedału/.test(by(v, 'fore').why) && by(v, 'saddle').label === 'Siodło — wysokość');
  v = M.verdict(kp(two(), [15, 44])); assert(by(v, 'fore').text === 'zostaw' && /mieści się w dokładności/.test(by(v, 'fore').why));
  v = M.verdict(kp(two(), [54, 60])); assert(by(v, 'fore').text === '30 mm do tyłu' && by(v, 'fore').mm === 30 && by(v, 'fore').level === 'info' && /2–3 cm/.test(by(v, 'fore').why));
  v = M.verdict(kp(two(), [-78, 0])); assert(by(v, 'fore').text === '30 mm do przodu');
  v = M.verdict(kp(two(), [22, 0])); assert(by(v, 'fore').text === '30 mm do tyłu', by(v, 'fore').text);
  v = M.verdict(kp(two(), [-2, 0])); assert(by(v, 'fore').text === 'zostaw');
  v = M.verdict(kp([row('Klamki', 'hoods', 18, 'bad', 63, 'ok', { saddle: -30 }), row('Dolny chwyt', 'drops', 20, 'bad', 45, 'ok', { saddle: -28 })], [54, 60])); assert(by(v, 'fore').text === '30 mm do tyłu', 'siodło do zmiany wysokości nie wstrzymuje przód–tył');
  assert(!by(M.verdict(two()), 'fore'), 'bez pomiaru nie ma linijki');
  const ks = M.summary(kp([row('Klamki', 'hoods', 35, 'ok', 63, 'ok'), row('Na kierownicy', 'tops', 36, 'ok', 66, 'ok'), row('Dolny chwyt', 'drops', 36, 'ok', 45, 'ok')], [-10, 9, null])).find(x => /^Kolano nad pedałem/.test(x.text)).text;
  assert(/Klamki −10 mm, Na kierownicy \+9 mm/.test(ks) && /łokieć zasłania tam kolano/.test(ks) && !/Dolny chwyt/.test(ks), ks);
  // uzasadnienie mówi to samo co wynik: rachunek każdej pozycji i ten sam krok
  const s = M.summary([row('Klamki', 'hoods', 35, 'ok', 63, 'ok', ck(89, 39)), row('Dolny chwyt', 'drops', 36, 'ok', 34, 'warn', ck(193, 72))]).find(x => /^Kierownica — z rachunku/.test(x.text)).text;
  assert(/Klamki: 89 mm do przodu i 39 mm w górę; Dolny chwyt: 193 mm do przodu i 72 mm w górę\. Kierownica jest jedna, więc prowadzi pozycja „Klamki”/.test(s) && /Do przestawienia: 15 mm do przodu i 5 mm w górę/.test(s) && /ograniczony do 15 mm/.test(s), s);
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
  // kolano nad pedałem: z okręgu korby i wszystkich klatek wokół „korba poziomo”, w długościach korby
  const kt = F.sideMetrics(F.demo({ crankDeg: 90, saddleH: 700, torso: 42 }).pts, {}).v.kops, kf = rep.front.more.kops;
  near(kf.mean * 172.5, kt, 20, 'kolano nad pedałem z filmu'); assert(kf.n >= 30 && kf.sd * 172.5 < 15);
  near(met('kops').value, kf.mean * 172.5, 1e-9, 'kolano nad pedałem w pomiarach'); assert(met('kops').soft && met('kops').avg.n === kf.n && /z filmu/.test(met('kops').note));
  // szczegóły pozycji mówią to samo co wynik z filmu: do 20 mm poza zakresem bez zalecenia, dalej najwyżej 10 mm, a przy złej wysokości — najpierw ona
  const fore = (k, cfg) => { const ph = photos.map(p => Object.assign({}, p, p.more && p.more.kops ? { more: Object.assign({}, p.more, { kops: { mean: k / 172.5, sd: 0.1, n: 40 } }) } : {})); return F.analyze(ph, Object.assign({ style: 'race', dynamic: true, grip: 'hoods' }, cfg)).recs.find(x => x.id === 'setback'); };
  assert(!fore(5) && !fore(14) && !fore(-54), "w granicach dokładności filmu — bez zalecenia"); assert(/do tyłu o 30 mm/.test(fore(56).title), 'siodło do zmiany wysokości nie wstrzymuje przód–tył');
  assert(/do tyłu o 30 mm/.test(fore(56, { dynamic: false }).title) && /do tyłu o 30 mm/.test(fore(24, { dynamic: false }).title) && /do przodu o 30 mm/.test(fore(-90, { dynamic: false }).title) && /2–3 cm/.test(fore(56, { dynamic: false }).text));
  // poza klamkami tego nie oceniam; a przy spłaszczonym torze stopy (skośna kamera) w ogóle nie liczę
  const lowG = F.analyze(photos, { style: 'race', dynamic: true, grip: 'drops' }).metrics.find(m => m.id === 'kops'); assert(lowG.value == null && /łokieć zasłania kolano/.test(lowG.note), 'niski chwyt: bez pomiaru');
  const topG = F.analyze(photos, { style: 'race', dynamic: true, grip: 'tops' }).metrics.find(m => m.id === 'kops'); assert(topG.value != null && topG.status === 'info' && /tylko na klamkach/.test(topG.note));
  const sk = synth.film([['hoods', 30, 80]], { fps: 30, noise: 1, seed: 5 }); for (const f of sk.frames) if (f.lm) for (const q of f.lm) q.x = 0.5 + (q.x - 0.5) * 0.75;
  const skR = M.analyze(sk.frames, { w: sk.w, h: sk.h }); assert(skR.crank && skR.crank.ratio < 0.9 && !(skR.segs[0].rep.front.more && skR.segs[0].rep.front.more.kops), 'skośna kamera: bez kolana nad pedałem');
  // film bez widocznej stopy: reszta liczy się jak dotąd
  for (const f of film.frames) if (f.lm) for (const j of [29, 30, 31, 32]) f.lm[j].v = 0.05;
  const blind = M.analyze(film.frames, { w: film.w, h: film.h });
  assert(blind.segs.length === 2 && blind.segs[0].stat.footBottom == null && blind.segs[0].rep.bottom.adj.foot === undefined && blind.segs[0].stat.kneeBottom.n >= 25);
  // wnioski
  const row = (name, kb, foot, fs, ar) => ({ name, n: 30, cadence: 80, m: { kneeBottom: { value: kb, status: 'ok', range: [30, 40], sd: 1.5 }, foot: { value: foot, status: fs, range: [-2, 28] }, ankleRange: { value: ar, status: 'info' } } });
  let s = M.summary([row('Klamki', 36, 18, 'ok', 22), row('Lemondka', 37, 20, 'ok', 25)]);
  assert(s.some(x => /Stopa na dole obrotu: 18–20°.*kostka pracuje w zakresie 22–25°.*typowe ułożenie/.test(x.text) && x.level === 'ok'), s.map(x => x.text).join(' | '));
  s = M.summary([row('Klamki', 35, 16, 'ok', 22), row('Lemondka', 42, 34, 'warn', 25)]);
  assert(s.some(x => /Mocno opuszczone palce \(Lemondka\)/.test(x.text) && x.level === 'warn') && s.some(x => /opuszczasz palce o 18° mocniej/.test(x.text)), s.map(x => x.text).join(' | '));
  s = M.summary([row('Klamki', 35, 16, 'ok', 22), row('Lemondka', 42, 17, 'ok', 25)]);
  assert(s.some(x => /stopa pracuje podobnie.*siedzisz inaczej na siodle/.test(x.text)), s.map(x => x.text).join(' | '));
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

t('stopa zmierzona na filmie: „nie sięgasz do pedału”, bez pytania o sięganie palcami (film 7: stopa na dole 5–8°)', () => {
  const row = (name, kind, kb, foot, extra) => Object.assign({ name, kind, n: 15, cadence: 80, m: Object.assign({ kneeBottom: { value: kb, status: kb < 30 || kb > 40 ? 'warn' : 'ok', range: [30, 40], sd: 1.5 } },
    foot == null ? {} : { foot: { value: foot, status: foot > 28 || foot < -2 ? 'warn' : 'ok', range: [-2, 28] } }) }, extra);
  const txt = rows => M.summary(rows).map(x => x.text).join(' ');
  const f7 = txt([row('Klamki', 'hoods', 35, 6), row('Na kierownicy', 'tops', 39, 7), row('Dolny chwyt', 'drops', 36, 8)]);
  assert(/nie sięgasz do pedału/i.test(f7) && !/sięganie palcami/.test(f7), f7);
  const edge = txt([row('Klamki', 'hoods', 29, 6, { soft: true })]); // kolano tuż pod zakresem: siodło może być za wysoko
  assert(/Stopa na dole 6°, nie sięgasz do pedału/.test(edge) && !/sięganie palcami/.test(edge) && /ból z tyłu kolana/.test(edge), edge);
  const toes = txt([row('Klamki', 'hoods', 29, 33, { soft: true })]);
  assert(/sięgasz do pedału, siodło prawdopodobnie za wysoko/.test(toes) && !/nie sięgasz/.test(toes), toes);
  const none = txt([row('Klamki', 'hoods', 29, null, { soft: true })]);
  assert(!/sięga/.test(none) && /kołysanie bioder albo ból z tyłu kolana/.test(none), none);
});

console.log(`\n${n} testów OK`);
