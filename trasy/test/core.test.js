// node trasy/test/core.test.js
const assert = require('assert');
const TR = require('../js/core.js');
const city = require('./city.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

const C = city(30);
const mk = (profile) => { const G = TR.createGraph(); G.setProfile(profile); G.addCompact(TR.parseOverpass(C)); return G; };
const road = { mode: 'road', hard: true, traffic: 0.5 };

t('tagi: pakowanie i profile', () => {
  const a = TR.pack({ highway: 'residential', surface: 'asphalt' });
  assert.strictEqual(a & 31, 6); assert.strictEqual((a >> 5) & 15, 1);
  assert.strictEqual(TR.pack({ highway: 'construction' }), -1);
  assert.strictEqual(TR.baseFactor(TR.pack({ highway: 'track', surface: 'ground' }), road), 0, 'grunt zakazany przy „tylko asfalt"');
  assert(TR.baseFactor(TR.pack({ highway: 'track', surface: 'ground' }), { mode: 'mtb', traffic: 0.5 }) > 0);
  assert.strictEqual(TR.baseFactor(TR.pack({ highway: 'trunk', motorroad: 'yes' }), road), 0);
  assert.strictEqual(TR.baseFactor(TR.pack({ highway: 'footway' }), road), 0);
  assert(TR.baseFactor(TR.pack({ highway: 'footway' }), { mode: 'run', traffic: 0.5 }) === 1);
  assert(TR.baseFactor(TR.pack({ highway: 'residential', access: 'private' }), road) === 0);
  assert(TR.baseFactor(TR.pack({ highway: 'primary' }), road) > TR.baseFactor(TR.pack({ highway: 'tertiary' }), road));
});

t('nawierzchnia bez tagu wg klasy: autostrada … strefa zamieszkania i drogi rowerowe = asfalt, reszta = grunt (tracktype bez znaczenia)', () => {
  const run0 = a => TR.baseFactor(a, { mode: 'run', surf: 0, traffic: 0.5 });
  for (const hw of ['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'cycleway']) {
    const a = TR.pack({ highway: hw });
    assert.strictEqual(TR.shownSurf(a), 1 | 16, hw + ': przyjęty asfalt');
    assert(TR.baseFactor(a, road) > 0, hw + ': „tylko asfalt" wolno');
  }
  for (const tags of [{ highway: 'track' }, { highway: 'track', tracktype: 'grade1' }, { highway: 'track', tracktype: 'grade2' }, { highway: 'service' },
    { highway: 'path', bicycle: 'yes' }, { highway: 'bridleway', bicycle: 'yes' }, { highway: 'road' }]) {
    const a = TR.pack(tags), nm = JSON.stringify(tags);
    assert.strictEqual(TR.shownSurf(a), 7 | 16, nm + ': przyjęty grunt');
    assert.strictEqual(TR.baseFactor(a, road), 0, nm + ': „tylko asfalt" nie');
    assert.strictEqual(TR.baseFactor(a, { mode: 'bike', surf: 1, traffic: 0.5 }), 0, nm + ': „głównie asfalt" nie');
    assert(TR.baseFactor(a, { mode: 'bike', surf: 2, traffic: 0.5 }) > 0, nm + ': „mieszana" wolno');
  }
  // tag nawierzchni wygrywa z klasą (osiedlowa gruntowa to grunt) — poza drogą polną / leśną: ta nigdy nie jest twarda,
  // nawet z asfaltem, betonem, płytami, szutrem czy żwirem w OSM i z „grade1" — liczy się jak grunt
  const g1a = TR.pack({ highway: 'track', tracktype: 'grade1', surface: 'asphalt' });
  for (const sf of ['asphalt', 'concrete', 'paved', 'concrete:plates', 'paving_stones', 'compacted', 'gravel']) {
    const a = TR.pack({ highway: 'track', tracktype: 'grade1', surface: sf });
    assert.strictEqual(TR.shownSurf(a), 7 | 16, 'polna z ' + sf + ': grunt');
    assert.strictEqual(TR.baseFactor(a, road), 0, 'polna z ' + sf + ': „tylko asfalt" nie');
    assert.strictEqual(TR.baseFactor(a, { mode: 'run', surf: 1, traffic: 0.5 }), 0, 'polna z ' + sf + ': bieg „głównie twarde" nie');
  }
  assert.strictEqual(TR.shownSurf(TR.pack({ highway: 'track', surface: 'sand' })), 8, 'polna z piaskiem: piasek');
  assert.strictEqual(TR.shownSurf(TR.pack({ highway: 'unclassified', surface: 'concrete' })), 2, 'gminna betonowa: beton');
  assert.strictEqual(TR.baseFactor(TR.pack({ highway: 'residential', surface: 'dirt' }), road), 0, 'osiedlowa gruntowa nie');
  // tracktype bez znaczenia
  const mtb = { mode: 'mtb', traffic: 0.5 };
  assert.strictEqual(TR.baseFactor(TR.pack({ highway: 'track', tracktype: 'grade1' }), mtb), TR.baseFactor(TR.pack({ highway: 'track', tracktype: 'grade5' }), mtb), 'MTB: grade1 = grade5');
  assert.strictEqual(run0(TR.pack({ highway: 'track', tracktype: 'grade1' })), 0, 'bieg „asfalt i chodniki": polna bez tagu nie');
  assert.strictEqual(run0(g1a), 0, 'bieg „asfalt i chodniki": polna z asfaltem w OSM też nie');
  // bieg „asfalt i chodniki" jak rower „tylko asfalt": bez gruntu z tagu i z klasy; chodnik i droga rowerowa bez tagu jak asfalt
  for (const tags of [{ highway: 'path' }, { highway: 'service' }, { highway: 'footway', surface: 'dirt' }, { highway: 'residential', surface: 'gravel' }, { highway: 'track', surface: 'compacted' }])
    assert.strictEqual(run0(TR.pack(tags)), 0, 'bieg „asfalt i chodniki": ' + JSON.stringify(tags));
  const surfOnly = tags => run0(TR.pack(tags)) / run0(TR.pack(Object.assign({ surface: 'asphalt' }, tags)));
  for (const hw of ['footway', 'pedestrian', 'cycleway']) assert.strictEqual(surfOnly({ highway: hw }), 1, hw + ' bez tagu jak asfalt');
  // bieg: szuter i żwir od „głównie twarde", grunt (z tagu i z klasy), piasek, trawa tylko na „teren"
  const runL = (tags, lvl) => TR.baseFactor(TR.pack(tags), { mode: 'run', surf: lvl, traffic: 0.5 });
  for (const sf of ['compacted', 'gravel']) assert(runL({ highway: 'unclassified', surface: sf }, 0) === 0 && runL({ highway: 'unclassified', surface: sf }, 1) > 0, sf + ' od „głównie twarde"');
  for (const sf of ['compacted', 'gravel']) assert(runL({ highway: 'track', surface: sf }, 1) === 0 && runL({ highway: 'track', surface: sf }, 2) > 0, 'polna z ' + sf + ': grunt, od „mieszana"');
  for (const tags of [{ highway: 'track' }, { highway: 'path' }, { highway: 'track', surface: 'ground' }, { highway: 'path', surface: 'sand' }, { highway: 'track', surface: 'grass' }]) {
    const from = tags.surface === 'sand' || tags.surface === 'grass' ? 3 : 2; // grunt od „mieszana" (buty uniwersalne), piasek i trawa od „głównie teren"
    for (let l = 0; l < 5; l++) assert.strictEqual(runL(tags, l) > 0, l >= from, JSON.stringify(tags) + ' poziom ' + l);
  }
  // rower: „głównie asfalt" bez żwiru i gruntu (dojazdowa w mieście to asfalt), „mieszana" bez piasku i trawy, „głównie teren" bez trawy
  const bikeL = (tags, lvl) => TR.baseFactor(TR.pack(tags), { mode: 'bike', surf: lvl, traffic: 0.5 });
  const okFrom = { compacted: 1, gravel: 2, ground: 2, sand: 3, grass: 4 };
  for (const [sf, from] of Object.entries(okFrom)) for (let l = 0; l < 5; l++) assert.strictEqual(bikeL({ highway: 'unclassified', surface: sf }, l) > 0, l >= from, 'rower ' + sf + ' poziom ' + l);
  for (let l = 0; l < 5; l++) assert.strictEqual(bikeL({ highway: 'track', tracktype: 'grade1', surface: 'compacted' }, l) > 0, l >= 2, 'rower: polna z szutrem jak grunt, poziom ' + l);
  // ta sama klasa drogi: nawierzchnia dokładnie wg tabeli
  const rel = (mode, l, sf) => TR.baseFactor(TR.pack({ highway: 'unclassified', surface: sf }), { mode, surf: l, traffic: 0.5 }) / TR.baseFactor(TR.pack({ highway: 'unclassified', surface: 'compacted' }), { mode, surf: l, traffic: 0.5 });
  near(rel('bike', 4, 'asphalt'), 2 / 1.2, 0.01, 'rower „teren": asfalt ×2 wobec szutru ×1.2');
  near(rel('bike', 3, 'asphalt'), 1.5, 0.01, 'rower „głównie teren": asfalt ×1.5');
  near(rel('bike', 1, 'compacted') * TR.baseFactor(TR.pack({ highway: 'unclassified', surface: 'compacted' }), { mode: 'bike', surf: 1, traffic: 0.5 }) / TR.baseFactor(TR.pack({ highway: 'unclassified', surface: 'asphalt' }), { mode: 'bike', surf: 1, traffic: 0.5 }), 1.4, 0.01, 'rower „głównie asfalt": szuter ×1.4');
  near(rel('run', 4, 'asphalt'), 2 / 1.2, 0.01, 'bieg „teren": asfalt ×2 wobec szutru ×1.2');
  // rower „mieszana" (MTB rekreacyjnie): wąska ścieżka gorsza od drogi leśnej; „teren": bez różnicy
  const pth = l => bikeL({ highway: 'path', bicycle: 'yes', surface: 'ground' }, l) / bikeL({ highway: 'track', surface: 'ground' }, l);
  near(pth(2), 1.5, 0.01, 'mieszana: ścieżka ×1.5'); near(pth(4), 1, 0.01, 'teren: ścieżka jak droga leśna');
  assert(runL({ highway: 'track', surface: 'compacted' }, 3) < runL({ highway: 'unclassified', surface: 'asphalt' }, 3), '„głównie teren": szuter przed asfaltem');
  // chodnik bez tagu — dla biegu twardy, nie ziemny
  assert.strictEqual(run0(TR.pack({ highway: 'footway' })), run0(TR.pack({ highway: 'footway', surface: 'paving_stones' })), 'chodnik bez tagu jak kostka');
});

t('dojazdowa bez tagu: w mieście asfalt, poza miastem grunt', () => {
  // gęsta siatka osiedlowych (11×11 ulic co 100 m) z dojazdową w środku, a 5 km dalej samotna dojazdowa przy jednej ulicy
  let id = 1; const el = [], node = (lat, lon) => { el.push({ type: 'node', id, lat, lon }); return id++; };
  const way = (tags, ids) => el.push({ type: 'way', id: id++, nodes: ids, tags });
  const la0 = 51.25, lo0 = 15.55, dLa = 100 / 111320, dLo = 100 / (111320 * Math.cos(la0 * Math.PI / 180));
  const g = []; for (let i = 0; i <= 10; i++) { g.push([]); for (let j = 0; j <= 10; j++) g[i].push(node(la0 + i * dLa, lo0 + j * dLo)); }
  for (let i = 0; i <= 10; i++) { way({ highway: 'residential' }, g[i]); way({ highway: 'residential' }, g.map(r => r[i])); }
  const s1 = node(la0 + 5.5 * dLa, lo0 + 5 * dLo), s2 = node(la0 + 5.5 * dLa, lo0 + 6 * dLo);
  way({ highway: 'service' }, [g[5][5], s1, s2]);
  const fl = la0 + 0.05, r1 = node(fl, lo0), r2 = node(fl, lo0 + 3 * dLo), v1 = node(fl + 1.5 * dLa, lo0 + 3 * dLo);
  way({ highway: 'residential' }, [r1, r2]); way({ highway: 'service' }, [r2, v1]);
  const G = TR.createGraph(); G.setProfile({ mode: 'run', surf: 4, traffic: 0.5 }); G.addCompact(TR.parseOverpass({ elements: el }));
  const at = (lat, lon) => { const w = G.wayInfo(G.snap(lat, lon, -1).e); assert.strictEqual(w.cls, 8, 'dojazdowa'); return w.surf; };
  assert.strictEqual(at(la0 + 5.5 * dLa, lo0 + 5.5 * dLo), 1 | 16, 'w mieście: asfalt');
  assert.strictEqual(at(fl + 0.8 * dLa, lo0 + 3 * dLo), 7 | 16, 'poza miastem: grunt');
});

t('kara za skręt: bez krótkich worków przez równoległą uliczkę', () => {
  // główna droga 1 km na wschód; 300–700 m obok niej, 100 m na północ, równoległa osiedlowa z dwoma łącznikami
  let id = 1; const el = [], node = (x, y) => { el.push({ type: 'node', id, lat: 51.2 + y * 100 / 111320, lon: 15.5 + x * 100 / (111320 * Math.cos(51.2 * Math.PI / 180)) }); return id++; };
  const way = (tags, ids) => el.push({ type: 'way', id: id++, nodes: ids, tags });
  const m = []; for (let x = 0; x <= 10; x++) m.push(node(x, 0));
  way({ highway: 'primary' }, m.slice(0, 4)); way({ highway: 'primary' }, m.slice(3, 8)); way({ highway: 'primary' }, m.slice(7));
  const p3 = node(3, 1), p7 = node(7, 1);
  way({ highway: 'residential' }, [m[3], p3]); way({ highway: 'residential' }, [p3, p7]); way({ highway: 'residential' }, [p7, m[7]]);
  const G = TR.createGraph(); G.setProfile({ mode: 'bike', surf: 0, traffic: 0.75 }); G.addCompact(TR.parseOverpass({ elements: el }));
  const A = { lat: 51.2, lon: 15.5 }, B = { lat: 51.2, lon: 15.5 + 1000 / (111320 * Math.cos(51.2 * Math.PI / 180)) };
  near(G.route(A, B, { turn: 0 }).dist, 1200, 5, 'bez kary: worek przez uliczkę');
  near(G.route(A, B, {}).dist, 1000, 5, 'z karą: prosto główną');
});

t('zęby: krótki zjazd z głównej i powrót na nią znika, sensowny objazd zostaje', () => {
  // główna na wschód (co 100 m), już przejechana; od from do to równoległa uliczka 100 m obok, z dwoma łącznikami
  const dLon = 100 / (111320 * Math.cos(51.2 * Math.PI / 180)), B = n => [51.2, 15.5 + n * dLon];
  const mk1 = ({ n = 10, from = 3, to = 7, main = {}, mid = {}, side = {}, P = {} }) => {
    let id = 1; const el = [], node = (x, y) => { el.push({ type: 'node', id, lat: 51.2 + y * 100 / 111320, lon: 15.5 + x * dLon }); return id++; };
    const way = (tags, ids) => el.push({ type: 'way', id: id++, nodes: ids, tags });
    const m = []; for (let x = 0; x <= n; x++) m.push(node(x, 0));
    const M = Object.assign({ highway: 'primary', surface: 'asphalt' }, main), S = Object.assign({ highway: 'residential', surface: 'asphalt' }, side);
    way(M, m.slice(0, from + 1)); way(Object.assign({}, M, mid), m.slice(from, to + 1)); way(M, m.slice(to));
    const p = node(from, 1), q = node(to, 1);
    way(S, [m[from], p]); way(S, [p, q]); way(S, [q, m[to]]);
    const G = TR.createGraph(); G.setProfile(Object.assign({ mode: 'bike', surf: 0, traffic: 0.75 }, P)); G.addCompact(TR.parseOverpass({ elements: el }));
    G.setTracks([{ g: 0, pts: Int32Array.from(m.flatMap((_, x) => [51.2e6, (15.5 + x * dLon) * 1e6])) }]);
    const o = { nov: 0.5 }, raw = G.route({ lat: 51.2, lon: 15.5 }, { lat: 51.2, lon: B(n)[1] }, o), r = G.routeMany([[51.2, 15.5], B(n)], o)[0];
    assert.strictEqual(r.edges.length, r.pts.length / 2 - 1); assert.strictEqual(r.cls.length, r.edges.length); assert.strictEqual(r.surf.length, r.edges.length);
    return [Math.round(raw.dist / 10) * 10, Math.round(r.dist / 10) * 10];
  };
  const eq = (o, want, why) => assert.deepStrictEqual(mk1(o), want, why);
  eq({}, [1200, 1000], 'ząb 600 m zamiast 400 m: prosto główną');
  eq({ n: 30, from: 3, to: 27 }, [3200, 3200], 'objazd 2,4 km głównej zostaje');
  eq({ mid: { surface: 'sett' } }, [1200, 1200], 'objazd bruku zostaje');
  eq({ side: { highway: 'cycleway' } }, [1200, 1200], 'droga rowerowa obok głównej zostaje');
  eq({ mid: { oneway: '-1' } }, [1200, 1200], 'pod prąd nie prostuję');
});

t('trasa po siatce: długość manhattańska, punkty na krawędziach', () => {
  const G = mk(road);
  const r = G.route(C.at(0, 0), C.at(3, 4), {});
  assert(r.ok); near(r.dist, 700, 5, 'długość');
  const p = C.at(2, 2.5), q = C.at(2, 6.25); // środek krawędzi → ułamek krawędzi
  const r2 = G.route(p, q, {}); assert(r2.ok); near(r2.dist, 375, 3, 'ta sama ulica');
  const r3 = G.route({ lat: C.lat0 + 2 * C.dLat, lon: C.lon0 + 2.5 * C.dLon }, { lat: C.lat0 + 2 * C.dLat, lon: C.lon0 + 2.75 * C.dLon }, {});
  near(r3.dist, 25, 1, 'ta sama krawędź');
});

t('tylko asfalt: omija kostkę i grunt', () => {
  const G = mk(road);
  const r = G.route(C.at(5, 2.5), C.at(5, 12.5), {}); // start i meta leżą na ulicy z kostki
  assert(r.ok);
  const kostka = Array.from(r.surf).filter(s => (s & 15) === 3).length;
  assert(kostka <= 2, 'kostka tylko na dojściu: ' + kostka);
  const r7 = G.route(C.at(7, 2.5), C.at(7, 12.5), {}); // ulica gruntowa: punkty przyklejają się do sąsiednich asfaltów
  assert(r7.ok && Array.from(r7.surf).every(s => (s & 15) !== 7), 'bez gruntu');
  const Gg = mk({ mode: 'mtb', traffic: 0.5 });
  const rg = Gg.route(C.at(7, 2.5), C.at(7, 12.5), {});
  assert(rg.ok && Array.from(rg.surf).some(s => (s & 15) === 7), 'MTB jedzie gruntem'); near(rg.dist, 1000, 5, 'MTB prosto');
});

t('jednokierunkowa: rower nie pod prąd, biegacz tak', () => {
  const G = mk(road);
  near(G.route(C.at(9, 2.5), C.at(9, 6.5), {}).dist, 400, 3, 'z prądem');
  assert(G.route(C.at(9, 6.5), C.at(9, 2.5), {}).dist > 550, 'pod prąd naokoło');
  const Gr = mk({ mode: 'run', traffic: 0.5 });
  near(Gr.route(C.at(9, 6.5), C.at(9, 2.5), {}).dist, 400, 3, 'bieg pod prąd');
  near(Gr.route(C.at(11, 6.5), C.at(11, 2.5), {}).dist, 400, 3, 'bieg chodnikiem');
});

t('bez powtórek: powrót inną drogą', () => {
  const G = mk(road);
  const legs = G.routeMany([[C.at(2, 2).lat, C.at(2, 2).lon], [C.at(2, 12).lat, C.at(2, 12).lon], [C.at(2, 2).lat, C.at(2, 2).lon]], { rep: 4 });
  assert(legs[0].ok && legs[1].ok);
  const a = new Set(legs[0].edges), common = Array.from(legs[1].edges).filter(e => a.has(e)).length;
  assert(common === 0, 'wspólne krawędzie: ' + common);
  const plain = G.routeMany([[C.at(2, 2).lat, C.at(2, 2).lon], [C.at(2, 12).lat, C.at(2, 12).lon], [C.at(2, 2).lat, C.at(2, 2).lon]], { rep: 0 });
  assert(Array.from(plain[1].edges).filter(e => new Set(plain[0].edges).has(e)).length > 5, 'bez kary wraca tą samą');
});

t('plik GPX z innej strony: przebieg, nazwa, rodzaj', () => {
  const g = TR.parseRouteGpx(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>meta</name></metadata>
    <wpt lat="1" lon="2"><name>Punkt</name></wpt><trk><name>Pętla &amp; las</name><type>cycling</type><trkseg>
    <trkpt lat="52.1" lon="21.1"><ele>100</ele></trkpt><trkpt lon="21.2" lat="52.2"/><trkpt lat='52.3' lon='21.3'></trkpt></trkseg></trk></gpx>`);
  assert.deepStrictEqual(g.pts, [52.1, 21.1, 52.2, 21.2, 52.3, 21.3]);
  assert.strictEqual(g.name, 'Pętla & las'); assert.strictEqual(g.mode, 'bike');
  const r = TR.parseRouteGpx('<gpx><metadata><name>Z planera</name></metadata><rte><type>running</type><rtept lat="50" lon="20"/><rtept lat="50.1" lon="20.1"/></rte></gpx>');
  assert.deepStrictEqual(r.pts, [50, 20, 50.1, 20.1]); assert.strictEqual(r.name, 'Z planera'); assert.strictEqual(r.mode, 'run');
  const n = TR.parseRouteGpx('<gpx:gpx><gpx:trk><gpx:trkseg><gpx:trkpt lat="1.5" lon="2.5"/><gpx:trkpt lat="1.6" lon="2.6"/></gpx:trkseg></gpx:trk></gpx:gpx>');
  assert.deepStrictEqual(n.pts, [1.5, 2.5, 1.6, 2.6]); assert.strictEqual(n.mode, null);
  assert.strictEqual(TR.parseRouteGpx('to nie jest gpx').pts.length, 0);
});

t('trasa z pliku: dopasowana do ulic (też chodnikiem i z nawrotem), poza mapą — linia z pliku', () => {
  const G = mk(road); // „tylko asfalt": dopasowanie i tak idzie tym, czym szedł plik
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // przez punkty siatki (wiersz, kolumna), punkt co 10 m, szum GPS ±6 m
  const path = (cells, noise) => {
    const out = [];
    for (let k = 0; k + 1 < cells.length; k++) {
      const a = cells[k], b = cells[k + 1], n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 10);
      for (let i = k ? 1 : 0; i <= n; i++) {
        const p = C.at(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n);
        out.push(p.lat + (rnd() - 0.5) * 2 * noise / 111195, p.lon + (rnd() - 0.5) * 2 * noise / 68000);
      }
    }
    return out;
  };
  // wiersz 2 na wschód, nawrót (tam i z powrotem 300 m), na północ kolumną 5 do chodnika (wiersz 11), chodnikiem na wschód
  const cells = [[2, 1], [2, 8], [2, 5], [11, 5], [11, 14]], len = 700 + 300 + 900 + 900;
  const r = G.match(path(cells, 6), { grp: 0 });
  assert(!r.sparse && r.legs.length === r.wps.length - 1);
  const d = r.legs.reduce((a, l) => a + l.dist, 0);
  near(d, len, 0.03 * len, 'długość jak w pliku');
  near(r.onRoads, d, 1, 'całość po ulicach');
  for (let i = 1; i < r.legs.length; i++) near(TR.dist(r.legs[i - 1].b[0], r.legs[i - 1].b[1], r.legs[i].a[0], r.legs[i].a[1]), 0, 0.01, 'odcinki się stykają');
  assert(r.legs.every(l => l.gpx), 'odcinki z pliku');
  let foot = 0; for (const l of r.legs) for (let i = 0; i < l.cls.length; i++) if (l.cls[i] === 12) foot += TR.dist(l.pts[2 * i], l.pts[2 * i + 1], l.pts[2 * i + 2], l.pts[2 * i + 3]);
  near(foot, 900, 40, 'chodnikiem, którym szedł plik');
  // wyjazd 400 m poza miasto i powrót: ten kawałek zostaje linią z pliku, reszta po ulicach
  const out = path([[0, 2], [0, 5], [-4, 5], [-4, 6], [0, 6], [0, 9]], 0), r2 = G.match(out, { grp: 0 });
  const free = r2.legs.filter(l => l.free).reduce((a, l) => a + l.dist, 0);
  assert(free > 700 && free < 1000, 'poza mapą: ' + free);
  near(r2.legs.reduce((a, l) => a + l.dist, 0), 300 + 400 + 100 + 400 + 300, 40, 'długość z wyjazdem');
  // pętla: koniec w punkcie startu, długość obwodu
  const loop = G.match(path([[3, 3], [3, 9], [8, 9], [8, 3], [3, 3]], 4), { grp: 1 });
  near(loop.legs.reduce((a, l) => a + l.dist, 0), 2200, 60, 'pętla');
  // same punkty po drodze co ~2 km — to punkty trasy, nie przebieg
  const sp = G.match([C.at(0, 0).lat, C.at(0, 0).lon, C.at(20, 0).lat, C.at(20, 0).lon, C.at(20, 20).lat, C.at(20, 20).lon], {});
  assert(sp.sparse && sp.wps.length === 3);
});

t('historia: przejechane ulice i nowość', () => {
  const G = mk(road);
  // ślad wzdłuż ulicy r=2 od c=0 do c=20, punkty co ~33 m z szumem ~5 m
  const pts = [];
  for (let i = 0; i <= 60; i++) { const p = C.at(2 + (i % 2 ? 0.05 : -0.05), i / 3); pts.push(Math.round(p.lat * 1e6), Math.round(p.lon * 1e6)); }
  G.setTracks([{ g: 0, pts: Int32Array.from(pts) }]);
  const base = G.route(C.at(2, 1), C.at(2, 19), { nov: 0 });
  near(base.dist, 1800, 5, 'neutralnie prosto'); assert(base.fresh < 100, 'znana droga: ' + base.fresh);
  const fresh = G.route(C.at(2, 1), C.at(2, 19), { nov: 1 });
  assert(fresh.fresh > 1500, 'nowe drogi: ' + fresh.fresh); assert(fresh.dist <= 2100, 'niewielki objazd: ' + fresh.dist);
  const known = G.route(C.at(3, 1), C.at(3, 19), { nov: -1 });
  assert(known.fresh < 400, 'woli znane: ' + known.fresh);
  const u = G.unridden([C.lat0 - 1, C.lon0 - 1, C.lat0 + 1, C.lon0 + 1], 0);
  assert(u.fresh < u.total && u.total - u.fresh > 1900 && u.total - u.fresh < 2600, 'przejechane ~2 km: ' + (u.total - u.fresh));
  assert(G.route(C.at(2, 1), C.at(2, 19), { nov: 1, grp: 1 }).fresh > 1700, 'bieg ma osobną historię');
});

t('pętla: zadany dystans, mało powtórek, kierunek', () => {
  const big = city(80), G = TR.createGraph(); G.setProfile(road); G.addCompact(TR.parseOverpass(big));
  const t0 = Date.now();
  const res = G.loop({ start: big.at(40, 40), dist: 12000, dir: null, nov: 0, grp: 0 });
  assert(res.length >= 2, 'kandydaci');
  for (const c of res) {
    near(c.dist, 12000, 1500, 'dystans pętli'); assert(c.rep < 0.12, 'powtórki ' + c.rep);
    assert.strictEqual(c.wps.length, c.legs.length + 1);
    c.legs.forEach((l, i) => { near(l.pts[0], c.wps[i][0], 1e-9, 'odcinek zaczyna się w punkcie'); near(l.pts[l.pts.length - 2], c.wps[i + 1][0], 1e-9, 'i kończy w następnym'); assert.strictEqual(l.edges.length, l.pts.length / 2 - 1); });
    // bez „języków": w żadnym punkcie pośrednim trasa nie zawraca po własnym śladzie
    for (let k = 1; k < c.legs.length; k++) { const A = c.legs[k - 1].pts, B = c.legs[k].pts; assert(!(A.length >= 4 && B.length >= 4 && A[A.length - 4] === B[2] && A[A.length - 3] === B[3]), 'język w punkcie ' + k); }
  }
  const east = G.loop({ start: big.at(40, 40), dist: 8000, dir: 90, nov: 0, grp: 0 })[0];
  let mx = 0; for (const l of east.legs) for (let i = 1; i < l.pts.length; i += 2) mx += l.pts[i] - big.at(40, 40).lon;
  assert(mx > 0, 'pętla na wschód leży na wschód od startu');
  console.log('   pętle:', res.map(c => (c.dist / 1000).toFixed(1) + ' km / kier. ' + c.dir + '° / powt. ' + (c.rep * 100).toFixed(0) + '%').join(' · '), Date.now() - t0, 'ms');
});

t('suwak nawierzchni: rower od asfaltu do terenu, bieg od twardych do ścieżek', () => {
  const asf = TR.pack({ highway: 'residential', surface: 'asphalt' }), grunt = TR.pack({ highway: 'track', surface: 'ground' }), polna = TR.pack({ highway: 'track', tracktype: 'grade2' });
  const bf = (a, mode, surf) => TR.baseFactor(a, { mode, surf, traffic: 0.5 });
  assert.strictEqual(bf(grunt, 'bike', 0), 0, 'tylko asfalt: bez gruntu');
  for (let s = 1; s < 4; s++) {
    assert(bf(asf, 'bike', s + 1) > bf(asf, 'bike', s), 'asfalt drożeje: ' + s);
    assert(!bf(polna, 'bike', s) || bf(polna, 'bike', s + 1) / bf(asf, 'bike', s + 1) < bf(polna, 'bike', s) / bf(asf, 'bike', s), 'polna tanieje wobec asfaltu: ' + s);
    assert((!bf(grunt, 'run', s) || bf(grunt, 'run', s + 1) <= bf(grunt, 'run', s)) && bf(asf, 'run', s + 1) >= bf(asf, 'run', s), 'bieg: ' + s);
  }
  assert(bf(grunt, 'bike', 4) < bf(asf, 'bike', 4) && bf(grunt, 'run', 4) < bf(asf, 'run', 4), 'teren: grunt tańszy od asfaltu');
  assert(bf(TR.pack({ highway: 'bridleway' }), 'bike', 1) === 0 && bf(TR.pack({ highway: 'bridleway' }), 'bike', 2) > 0, 'droga konna dopiero od środka');
  // dawne profile dalej działają
  assert.strictEqual(TR.baseFactor(grunt, { mode: 'road', hard: true, traffic: 0.5 }), bf(grunt, 'bike', 0));
  assert.strictEqual(TR.baseFactor(polna, { mode: 'mtb', traffic: 0.5 }), bf(polna, 'bike', 4));
  // na trasie: ulica gruntowa (wiersz 7) — od „głównie teren" rower nią jedzie, bieg w terenie też
  const ground = (mode, surf) => { const G = mk({ mode, surf, traffic: 0.5 }), r = G.route(C.at(7, 2.5), C.at(7, 12.5), {}); assert(r.ok); return Array.from(r.surf).filter(s => (s & 15) === 7).length; };
  assert(ground('bike', 0) === 0 && ground('bike', 3) > 5 && ground('run', 4) > 5 && ground('run', 0) <= 2, 'grunt tylko na dojściu przy twardych');
});

t('rodzaj dróg: od głównych do bocznych', () => {
  const pri = TR.pack({ highway: 'primary', surface: 'asphalt' }), res = TR.pack({ highway: 'residential', surface: 'asphalt' });
  for (const p of [{ mode: 'bike', surf: 0 }, { mode: 'bike', surf: 4 }, { mode: 'run', surf: 2 }]) {
    const f = (a, traffic) => TR.baseFactor(a, Object.assign({ traffic }, p));
    assert(f(pri, 1) > f(res, 1), 'boczne: główna droższa ' + JSON.stringify(p));
    if (p.mode === 'bike') assert(f(pri, -1) < f(res, -1), 'główne: główna tańsza ' + JSON.stringify(p));
    assert(f(pri, -1) < f(pri, 0) && f(res, -1) > f(res, 0), 'główne tanieją, boczne drożeją');
  }
});

t('teren: płasko omija wzgórze, górzysto po nie idzie', () => {
  const H = C.at(10, 15), climb = (G, r) => G.climbOf(r.edges, r.pts);
  const run = terrain => {
    const G = mk(Object.assign({ terrain }, road)), t = G.eleTodo([-90, -180, 90, 180]);
    const h = new Float32Array(t.lat.length);
    for (let i = 0; i < h.length; i++) { const d = TR.dist(t.lat[i], t.lon[i], H.lat, H.lon); h[i] = 100 + 60 * Math.exp(-((d / 250) ** 2)); }
    G.setEle(t.idx, h);
    const r = G.route(C.at(10, 8), C.at(10, 22), {});
    assert(r.ok);
    return { d: r.dist, up: climb(G, r) };
  };
  const any = run(0), flat = run(1), roll = run(2), hill = run(3);
  assert(flat.up < any.up * 0.5, `płasko: ${flat.up} m vs ${any.up} m`);
  assert(flat.d > any.d, 'płasko jest dłużej');
  assert(hill.up >= any.up * 0.9, `górzysto: ${hill.up} m vs ${any.up} m`);
  assert(roll.up > flat.up, `pofałdowany: ${roll.up} m`);
  console.log('   podjazd: obojętnie', Math.round(any.up), 'płasko', Math.round(flat.up), 'pofałdowany', Math.round(roll.up), 'górzysto', Math.round(hill.up), '| km', (any.d / 1000).toFixed(2), (flat.d / 1000).toFixed(2), (hill.d / 1000).toFixed(2));
});

// PNG RGB 8-bit z wierszami w każdym z 5 filtrów (jak w kaflach Terrarium) → wysokości
const zlib = require('zlib');
const pngOf = (W, H, rgb, filters) => {
  const st = W * 3, raw = Buffer.alloc((st + 1) * H);
  for (let y = 0; y < H; y++) {
    const f = filters[y % filters.length]; raw[y * (st + 1)] = f;
    for (let x = 0; x < st; x++) {
      const v = rgb[y * st + x], a = x >= 3 ? rgb[y * st + x - 3] : 0, b = y ? rgb[(y - 1) * st + x] : 0, c = x >= 3 && y ? rgb[(y - 1) * st + x - 3] : 0;
      const pr = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (() => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })() : 0;
      raw[y * (st + 1) + 1 + x] = (v - pr) & 255;
    }
  }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  const z = zlib.deflateSync(raw);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', z.subarray(0, 50)), chunk('IDAT', z.subarray(50)), chunk('IEND', Buffer.alloc(0))]);
};
const asyncT = [];
asyncT.push(['wysokości: własny dekoder PNG (bez canvasa)', async () => {
  const W = 7, H = 10, rgb = new Uint8Array(W * H * 3), want = [];
  for (let i = 0; i < W * H; i++) { const h = 150 + 37.5 * Math.sin(i) + i, v = Math.round((h + 32768) * 256); rgb[3 * i] = v >> 16; rgb[3 * i + 1] = (v >> 8) & 255; rgb[3 * i + 2] = v & 255; want.push(v / 256 - 32768); }
  const got = await TR.decodeTerrarium(pngOf(W, H, rgb, [0, 1, 2, 3, 4]));
  assert.strictEqual(got.length, W * H);
  for (let i = 0; i < W * H; i++) near(got[i], want[i], 1e-3, 'piksel ' + i);
}]);

t('styl: przejechane vs dostępne', () => {
  const G = mk(road);
  const pts = []; for (let i = 0; i <= 290; i++) { const p = C.at(i / 10, 3); pts.push(Math.round(p.lat * 1e6), Math.round(p.lon * 1e6)); }
  G.setTracks([{ g: 0, pts: Int32Array.from(pts) }]);
  const s = G.style(0);
  near(s.ridden, 2900, 150, 'przejechane'); assert(s.rc[4] > 2500, 'głównie powiatowa');
});
t('gotowe kafle: warstwa, zapis, odczyt, te same trasy w dwóch kawałkach', () => {
  assert.strictEqual(TR.layerOf({ highway: 'residential' }), 'R');
  assert.strictEqual(TR.layerOf({ highway: 'service', service: 'parking_aisle' }), null);
  assert.strictEqual(TR.layerOf({ highway: 'footway' }), 'P');
  assert.strictEqual(TR.layerOf({ highway: 'path', bicycle: 'designated' }), 'R');
  assert.strictEqual(TR.layerOf({ highway: 'steps' }), 'P');
  assert.strictEqual(TR.layerOf({ highway: 'motorway' }), null);
  // siatka z dodatkowymi punktami na prostych (do wycięcia) i podział na dwa „kafle" w połowie miasta
  const full = TR.parseOverpass(C), mid = C.at(15, 0).lat;
  const half = south => {
    const w = C.elements.filter(e => e.type === 'way' && e.nodes.some(id => { const n = C.elements.find(x => x.type === 'node' && x.id === id); return south ? n.lat <= mid : n.lat >= mid; }));
    const need = new Set(w.flatMap(e => e.nodes));
    return TR.parseOverpass({ elements: C.elements.filter(e => e.type === 'node' && need.has(e.id)).concat(w) });
  };
  const a = C.at(0, 0), b = C.at(30, 30);
  const box = [a.lat, a.lon, b.lat, b.lon], boxS = [a.lat, a.lon, mid, b.lon], boxN = [mid, a.lon, b.lat, b.lon];
  const thin = TR.thinCompact(full, box);
  const rt = TR.decodeCompact(TR.encodeCompact(thin));
  assert.strictEqual(rt.wid.length, full.wid.length);
  near(rt.lat[5], thin.lat[5], 1e-6, 'szerokość'); near(rt.lon[5], thin.lon[5], 1e-6, 'długość');
  const G1 = TR.createGraph(); G1.setProfile(road); G1.addCompact(full);
  const G2 = TR.createGraph(); G2.setProfile(road);
  for (const [c, bx] of [[half(true), boxS], [half(false), boxN]]) G2.addCompact(TR.decodeCompact(TR.encodeCompact(TR.thinCompact(c, bx))));
  for (const [p, q] of [[C.at(2, 3), C.at(27, 25)], [C.at(14, 1), C.at(16, 28)], [C.at(29, 2), C.at(1, 29)]]) {
    const r1 = G1.route(p, q, {}), r2 = G2.route(p, q, {});
    assert(r1.ok && r2.ok, 'trasa przez granicę kafli');
    near(r2.dist, r1.dist, r1.dist * 0.002, 'ta sama długość');
  }
});
t('warstwa głównych dróg: łączy się z pełną mapą przy punktach', () => {
  assert(TR.isMain(TR.pack({ highway: 'tertiary' })) && TR.isMain(TR.pack({ highway: 'track', surface: 'asphalt' })));
  assert(!TR.isMain(TR.pack({ highway: 'residential' })) && !TR.isMain(TR.pack({ highway: 'track', surface: 'gravel' })));
  // pełna mapa tylko przy końcach (rzędy 0–4 i 25–29), w środku same główne drogi — skrzyżowania z pełnej mapy zostają
  const full = TR.parseOverpass(C), a = C.at(0, 0), b = C.at(30, 30), box = [a.lat, a.lon, b.lat, b.lon];
  const pick = f => { const w = C.elements.filter(e => e.type === 'way' && f(e)), need = new Set(w.flatMap(e => e.nodes)); return TR.parseOverpass({ elements: C.elements.filter(e => e.type === 'node' && need.has(e.id)).concat(w) }); };
  const latOf = new Map(C.elements.filter(e => e.type === 'node').map(e => [e.id, e.lat]));
  const lo = C.at(4.5, 0).lat, hi = C.at(25.5, 0).lat;
  const M = pick(e => TR.isMain(TR.pack(e.tags)));
  const junc = new Set(); { const cnt = new Map(); for (let w = 0; w < full.wid.length; w++) for (let r = full.wstart[w]; r < full.wstart[w + 1]; r++) { const id = full.ids[full.wrefs[r]]; cnt.set(id, (cnt.get(id) || 0) + 1); if (cnt.get(id) === 2) junc.add(id); } }
  const G = TR.createGraph(); G.setProfile(road);
  G.addCompact(TR.decodeCompact(TR.encodeCompact(TR.thinCompact(M, box, 1.5, junc))));
  for (const end of [true, false]) G.addCompact(pick(e => e.nodes.some(id => end ? latOf.get(id) <= lo : latOf.get(id) >= hi)));
  const G1 = mk(road), p = C.at(1, 7.5), q = C.at(28, 22.5);
  const r1 = G1.route(p, q, {}), r2 = G.route(p, q, {});
  assert(r1.ok && r2.ok, 'trasa przez obie warstwy');
  assert(r2.dist <= r1.dist * 1.15, `niewiele dłuższa: ${r2.dist} vs ${r1.dist}`);
});
(async () => {
  for (const [name, fn] of asyncT) { await fn(); n++; console.log('ok', name); }
  console.log(n + ' testów OK');
})().catch(e => { console.error(e); process.exit(1); });
