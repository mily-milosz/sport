// Ironroad · Trasy — silnik: graf dróg z OpenStreetMap, profile (rower: asfalt … teren, bieg), A*, pętle
// i warstwa „gdzie już byłem". Czyste funkcje bez DOM i bez sieci: działa w Web Workerze, na stronie i w Node (testy).
(function (root) {
  'use strict';

  const RAD = Math.PI / 180, MPD = 111194.9; // metry na stopień szerokości
  // odległość równoodległościowa — dla krawędzi i heurystyki dokładna z zapasem (<0,1% do ~50 km)
  const dist = (la1, lo1, la2, lo2) => {
    const x = (lo2 - lo1) * Math.cos((la1 + la2) * 0.5 * RAD), y = la2 - la1;
    return Math.sqrt(x * x + y * y) * MPD;
  };
  const move = (lat, lon, brg, d) => [lat + d * Math.cos(brg * RAD) / MPD, lon + d * Math.sin(brg * RAD) / (MPD * Math.cos(lat * RAD))];

  // ── klasy dróg i nawierzchni ──
  const CLS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track', 'cycleway', 'path', 'footway', 'pedestrian', 'steps', 'bridleway', 'road'];
  const CLS_PL = ['autostrada', 'ekspresowa / krajowa', 'krajowa / główna', 'wojewódzka', 'powiatowa', 'gminna', 'osiedlowa', 'strefa zamieszkania', 'dojazdowa', 'droga polna / leśna', 'droga rowerowa', 'ścieżka', 'chodnik', 'deptak', 'schody', 'droga konna', 'inna'];
  const CLS_OF = { motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1, primary: 2, primary_link: 2, secondary: 3, secondary_link: 3, tertiary: 4, tertiary_link: 4,
    unclassified: 5, residential: 6, living_street: 7, service: 8, busway: 8, track: 9, cycleway: 10, path: 11, footway: 12, pedestrian: 13, steps: 14, bridleway: 15, road: 16 };
  // 0 nieznana · 1 asfalt · 2 beton · 3 kostka · 4 bruk / płyty · 5 szuter ubity · 6 żwir · 7 grunt · 8 piasek · 9 trawa · 10 drewno / metal
  const SURF_PL = ['nieznana', 'asfalt', 'beton', 'kostka', 'bruk / płyty', 'szuter', 'żwir', 'grunt', 'piasek', 'trawa', 'drewno / metal'];
  // nawierzchnia drogi bez tagu surface, wg klasy: od autostrady do strefy zamieszkania i drogi rowerowe — asfalt; reszta (dojazdowe, polne i leśne
  // bez względu na tracktype, ścieżki, konne, „inne") — grunt; chodnik, deptak, schody — CHODNIK_BEZ_TAGU
  const CHODNIK_BEZ_TAGU = 3;
  const GUESS = [1, 1, 1, 1, 1, 1, 1, 1, 7, 7, 1, 7, CHODNIK_BEZ_TAGU, CHODNIK_BEZ_TAGU, CHODNIK_BEZ_TAGU, 7, 7];
  // dojazdowa w mieście (bit 21, ustawia graf wg gęstości ulic wokół) — asfalt
  const URBAN = 1 << 21;
  const guessOf = a => (a & URBAN) && (a & 31) === 8 ? 1 : GUESS[a & 31];
  // nawierzchnia z tagu, ale droga polna / leśna nigdy nie jest twarda: asfalt, beton, kostka, płyty, szuter, żwir czy drewno wpisane
  // przy track (w OSM częste i często nieprawdziwe, także z „grade1") liczę jak bez tagu — czyli grunt; piasek, trawa i grunt zostają
  const tagSurf = a => { const s = (a >> 5) & 15; return (a & 31) === 9 && s && (s <= 6 || s === 10) ? 0 : s; };
  const SURF_OF = { asphalt: 1, chipseal: 1, concrete: 2, paved: 2, tartan: 2, rubber: 2, paving_stones: 3, 'paving_stones:lanes': 3, bricks: 3, brick: 3,
    sett: 4, cobblestone: 4, unhewn_cobblestone: 4, 'cobblestone:flattened': 4, 'concrete:plates': 4, 'concrete:lanes': 4, grass_paver: 4,
    compacted: 5, fine_gravel: 5, gravel: 6, pebblestone: 6, rock: 6, unpaved: 7, ground: 7, dirt: 7, earth: 7, mud: 7, sand: 8, grass: 9, wood: 10, metal: 10, metal_grid: 10 };

  // ── tagi OSM → 31 bitów ──
  //  0-4 klasa · 5-8 nawierzchnia · 9-11 tracktype · 12-13 jednokierunkowa (1 zgodnie, 2 przeciwnie) · 14 rower pod prąd
  //  15-17 rower (1 wolno, 2 wyznaczona, 3 zakaz, 4 prowadzić, 5 obok jest droga rowerowa) · 18-20 pieszo (1 wolno, 2 wyznaczona, 3 zakaz, 4 obok chodnik)
  //  21 dojazdowa w mieście (nie z tagów — liczy graf) · 22-23 równość (1 dobra, 2 średnia, 3 zła) · 24 pas / droga rowerowa przy jezdni · 25 chodnik przy jezdni · 26-27 prędkość (1 ≤30, 2 ≤50, 3 więcej) · 30 droga ekspresowa
  const NO = /^(no|private|customers|delivery|permit|military|restricted)$/;
  const LANE = /^(lane|track|share_busway|shared_lane)$/;
  const pack = t => {
    const cls = CLS_OF[t.highway];
    if (cls === undefined) return -1;
    let a = cls | ((SURF_OF[t.surface] || 0) << 5);
    if (t.tracktype) a |= (Math.min(5, +String(t.tracktype).slice(5) || 0)) << 9;
    const o = t.oneway;
    let ow = 0;
    if (o === 'yes' || o === 'true' || o === '1') ow = 1;
    else if (o === '-1' || o === 'reverse') ow = 2;
    else if (o !== 'no' && (t.junction === 'roundabout' || t.junction === 'circular' || cls === 0)) ow = 1;
    a |= ow << 12;
    if (ow && (t['oneway:bicycle'] === 'no' || /^opposite/.test(t.cycleway || '') || /^opposite/.test(t['cycleway:left'] || '') || /^opposite/.test(t['cycleway:right'] || '') || /^opposite/.test(t['cycleway:both'] || ''))) a |= 1 << 14;
    const b = t.bicycle, f = t.foot, acc = t.access;
    let bike = 0, foot = 0;
    if (b) bike = b === 'designated' || b === 'official' ? 2 : b === 'yes' || b === 'permissive' || b === 'destination' ? 1 : b === 'dismount' ? 4 : b === 'use_sidepath' ? 5 : NO.test(b) ? 3 : 0;
    else if (NO.test(t.vehicle || acc || '')) bike = 3;
    if (f) foot = f === 'designated' || f === 'official' ? 2 : f === 'yes' || f === 'permissive' || f === 'destination' ? 1 : f === 'use_sidepath' ? 4 : NO.test(f) ? 3 : 0;
    else if (NO.test(acc || '')) foot = 3;
    a |= bike << 15 | foot << 18;
    const sm = t.smoothness;
    if (sm) a |= (sm === 'excellent' || sm === 'good' ? 1 : sm === 'intermediate' ? 2 : 3) << 22;
    if (LANE.test(t.cycleway || '') || LANE.test(t['cycleway:right'] || '') || LANE.test(t['cycleway:left'] || '') || LANE.test(t['cycleway:both'] || '') || t.bicycle_road === 'yes' || t.cyclestreet === 'yes') a |= 1 << 24;
    const sw = t.sidewalk;
    if (sw === 'both' || sw === 'left' || sw === 'right' || sw === 'yes' || t['sidewalk:both'] === 'yes' || t['sidewalk:left'] === 'yes' || t['sidewalk:right'] === 'yes') a |= 1 << 25;
    const ms = parseInt(t.maxspeed, 10);
    if (ms > 0) a |= (ms <= 30 ? 1 : ms <= 50 ? 2 : 3) << 26;
    if (t.motorroad === 'yes') a |= 1 << 30;
    return a;
  };

  // ── profile: mnożnik kosztu drogi (1 = idealna, 0 = nie wolno) ──
  // P = { mode: 'bike' | 'run', surf: 0…4 (nawierzchnia: 0 tylko asfalt / twarde … 4 teren), traffic: -1…1 (rodzaj dróg: -1 główne … 1 boczne),
  //       terrain, mCls, mSurf: osobiste mnożniki („po mojemu") }; dawne { mode: 'road', hard } i 'mtb' / 'gravel' też przyjmuje (normProfile)
  const normProfile = p => {
    const q = Object.assign({ mode: 'bike', traffic: 0.5, mCls: null, mSurf: null, terrain: 0 }, p);
    if (q.mode === 'road') { q.mode = 'bike'; if (q.surf == null) q.surf = q.hard === false ? 1 : 0; }
    else if (q.mode === 'mtb' || q.mode === 'gravel') { q.mode = 'bike'; if (q.surf == null) q.surf = 4; }
    else if (q.mode !== 'run') q.mode = 'bike';
    if (q.surf == null) q.surf = q.mode === 'run' ? (q.hard ? 0 : 2) : q.hard === false ? 1 : 0;
    q.surf = Math.max(0, Math.min(4, Math.round(q.surf)));
    q.traffic = Math.max(-1, Math.min(1, +q.traffic || 0));
    delete q.hard;
    return q;
  };
  // nawierzchnia (tag surface): 0 nieznana · 1 asfalt · 2 beton · 3 kostka · 4 bruk · 5 szuter ubity · 6 żwir · 7 grunt · 8 piasek · 9 trawa · 10 drewno
  // mnożnik nawierzchni (z tagu albo przyjętej z klasy drogi) wg położenia suwaka, 0 = nie wolno; wiersze: nawierzchnia jw. (0 jak asfalt)
  // rower: 0 tylko asfalt — szosa · 1 głównie asfalt — szosa / gravel · 2 mieszana — MTB rekreacyjnie · 3 głównie teren — MTB ·
  //        4 teren — MTB, asfalt tylko jako dojazd
  //        (asfalt w terenie ×2, nie więcej — przy ×4 trasa robiła worki, byle ominąć krótki asfalt)
  const B_HARD = [1, 1, 1.2, 1.5, 2];
  const BIKE_S = [B_HARD, B_HARD, [1.05, 1.05, 1.2, 1.5, 2], [6, 1.6, 1.4, 1.6, 2], [10, 3, 2, 2, 2.5],
    [0, 1.4, 1, 1, 1.2], [0, 0, 1.2, 1, 1.2], [0, 0, 1, 1, 1], [0, 0, 0, 2.5, 2], [0, 0, 0, 0, 1.3], [1.5, 1.5, 1.2, 1.3, 1.5]];
  // bieg: 0 asfalt i chodniki — buty szosowe · 1 głównie twarde — szosowe + szuter · 2 mieszana — uniwersalne · 3 głównie teren — trailowe ·
  //       4 teren — trailowe, asfalt tylko jako dojazd
  //       (asfalt w terenie ×2 jak w rowerze — przy ×3 trasa robiła worki, byle ominąć krótki asfalt)
  const R_HARD = [1, 1, 1, 1.5, 2];
  const RUN_S = [R_HARD, R_HARD, R_HARD, R_HARD, [1.1, 1.1, 1.1, 1.5, 2.2],
    [0, 1.2, 1, 1, 1.2], [0, 1.5, 1.1, 1, 1.2], [0, 0, 1.2, 1, 1], [0, 0, 0, 1.5, 1.3], [0, 0, 0, 1.3, 1], R_HARD];
  // rodzaj dróg poniżej zera („główne"): krajowe / wojewódzkie / powiatowe tanieją do 1 (ekspresowe nie całkiem), reszta drożeje
  const towardMain = (f, cls, k) => !k ? f : cls >= 1 && cls <= 4 ? 1 + (f - 1) * (1 - (cls === 1 ? 0.8 : 1) * k) : f * (1 + 0.35 * k);
  const runFactor = (a, lvl, t, k) => {
    const cls = a & 31, surf = tagSurf(a), foot = (a >> 18) & 7, sidew = (a >> 25) & 1;
    if (foot === 3 && cls !== 10) return 0;
    let f;
    switch (cls) {
      case 1: if (!(foot === 1 || foot === 2 || sidew)) return 0; f = 3; break;
      case 2: f = sidew ? 1.4 : 2.2 + 2 * t; break;
      case 3: f = sidew ? 1.25 : 1.8 + 1.2 * t; break;
      case 4: f = sidew ? 1.15 : 1.5 + 0.6 * t; break;
      case 5: f = sidew ? 1.1 : 1.3; break;
      case 6: f = sidew ? 1.05 : 1.1; break;
      case 7: f = 1.05; break;
      case 8: f = 1.2; break;
      case 10: f = foot === 1 || foot === 2 ? 1 : foot === 3 ? 3 : 1.3; break;
      case 14: f = 2; break;
      case 15: case 16: f = 1.3; break;
      default: f = 1; // droga polna, ścieżka, chodnik, deptak
    }
    f = towardMain(f, cls, k);
    if (foot === 4) f *= 2;
    // nawierzchnia z tagu albo przyjęta z klasy drogi (chodnik, deptak, schody i droga rowerowa bez tagu — twarde jak asfalt)
    return f * RUN_S[surf || guessOf(a)][lvl];
  };
  // szosa („tylko asfalt", „głównie asfalt"): klasa drogi jak dla szosy, nawierzchnia z BIKE_S
  const roadFactor = (a, lvl, t, k) => {
    const cls = a & 31, surf = tagSurf(a), bike = (a >> 15) & 7, smooth = (a >> 22) & 3,
      infra = (a >> 24) & 1, ms = (a >> 26) & 3;
    const okBike = bike === 1 || bike === 2;
    if ((cls === 12 || cls === 13 || cls === 15) && !okBike) return 0; // chodnik, deptak, droga konna — tylko z rowerem
    let f, s;
    switch (cls) {
      case 1: f = 2.2 + 4 * t; break;
      case 2: f = 1.1 + 1.6 * t; break;
      case 3: f = 1 + 0.6 * t; break;
      case 4: f = 1 + 0.1 * t; break;
      case 5: f = 1; break;
      case 6: f = 1.1; break;
      case 7: f = 1.3; break;
      case 8: f = 1.4; break;
      case 9: f = 1.2; break;
      case 10: f = 1.1 - 0.1 * t; break;
      case 11: f = okBike ? 1.2 : 1.5; break;
      case 12: f = 1.5; break;
      case 13: f = 2; break;
      case 15: f = 1.6; break;
      default: f = 1.3;
    }
    if (cls >= 1 && cls <= 3) { if (infra) f = 1 + (f - 1) * 0.5; else if (ms === 3) f += 0.25 * t; else if (ms === 1) f = 1 + (f - 1) * 0.6; }
    f = towardMain(f, cls, k);
    if (bike === 4) f *= 5; else if (bike === 5) f *= 1.8;
    const g = surf || guessOf(a);
    s = BIKE_S[g][lvl];
    if (!s) return 0;
    // asfalt przyjęty z klasy drogi (bez tagu): tym mniej pewny, im niższa klasa
    if (!surf && g === 1) s *= cls <= 4 ? 1 : cls === 5 ? 1.15 : cls === 10 ? 1.3 : 1.25;
    if (smooth === 3) s *= 1.6; else if (smooth === 2) s *= 1.1;
    return f * s;
  };
  // MTB („mieszana", „głównie teren", „teren"): drogi leśne i polne, szutry, ścieżki; główne drogi drogie, nawierzchnia z BIKE_S
  const mtbFactor = (a, lvl, t, k) => {
    const cls = a & 31, surf = tagSurf(a), bike = (a >> 15) & 7;
    const okBike = bike === 1 || bike === 2;
    // chodnik i deptak tylko z rowerem — poza gruntowym chodnikiem (ścieżka w lesie); droga konna wolno
    if ((cls === 12 || cls === 13) && !okBike && !(cls === 12 && surf >= 5 && surf <= 9)) return 0;
    let f, s;
    switch (cls) {
      case 1: f = 3 + 5 * t; break;
      case 2: f = 2 + 2.5 * t; break;
      case 3: f = 1.5 + t; break;
      case 4: f = 1.25 + 0.4 * t; break;
      case 5: f = 1.05; break;
      case 6: f = 1.2; break;
      case 7: case 8: f = 1.25; break;
      case 12: f = okBike ? 1.3 : 1.5; break;
      case 13: f = 2; break;
      case 16: f = 1.2; break;
      default: f = 1; // droga polna / leśna, ścieżka, droga rowerowa, droga konna
    }
    f = towardMain(f, cls, k);
    if (lvl === 2 && (cls === 11 || cls === 15)) f *= 1.5; // rekreacyjnie: wąska ścieżka gorsza od szerokiej drogi leśnej
    s = BIKE_S[surf || guessOf(a)][lvl];
    if (bike === 4) f *= 3; else if (bike === 5) f *= 1.3;
    return f * s;
  };
  const baseFactor = (a, P0) => {
    const P = P0.surf == null || P0.mode === 'road' || P0.mode === 'mtb' || P0.mode === 'gravel' ? normProfile(P0) : P0;
    const cls = a & 31, bike = (a >> 15) & 7, motorroad = (a >>> 30) & 1, t = Math.max(0, P.traffic), k = Math.max(0, -P.traffic);
    if (cls === 0 || motorroad) return 0;
    let f;
    if (P.mode === 'run') f = runFactor(a, P.surf, t, k);
    else if (bike === 3 || cls === 14) return 0;
    else f = P.surf <= 1 ? roadFactor(a, P.surf, t, k) : mtbFactor(a, P.surf, t, k);
    if (!f) return 0;
    if (P.mCls) f *= P.mCls[cls] || 1;
    if (P.mSurf) f *= P.mSurf[shownSurf(a) & 15] || 1; // jak w statystyce „jak jeżdżę" — nawierzchnia z tagu albo przyjęta z klasy
    return f;
  };
  // koszt drogi bez oglądania się na jej rodzaj (krajowa liczona jak gminna): nawierzchnia, stan, prowadzenie roweru.
  // Tym mierzę „zęby" na trasie. 0 = tędy ich nie prostuję: ekspresowa, a w biegu główna bez chodnika
  const plainFactor = (a, P, f) => {
    const cls = a & 31;
    if (cls === 1 || (P.mode === 'run' && (cls === 2 || cls === 3) && !((a >> 25) & 1))) return 0;
    if (cls < 2 || cls > 8) return f;
    const s = shownSurf(a) & 15; // klasa się zmienia, więc przyjętą z niej nawierzchnię wpisuję na stałe
    return baseFactor((a & ~(31 | 15 << 5)) | 5 | s << 5, P);
  };
  // czy w tym trybie wolno jechać / biec pod prąd jednokierunkowej
  const directed = (a, P) => {
    const ow = (a >> 12) & 3;
    if (!ow || P.mode === 'run' || (a >> 14) & 1) return 0;
    const cls = a & 31;
    return cls >= 11 && cls !== 16 ? 0 : ow;
  };
  // nawierzchnia pokazywana użytkownikowi: +16 = „przyjęta", gdy tagu nie ma, a klasa drogi mówi swoje
  function shownSurf(a) {
    const surf = tagSurf(a);
    return surf || (guessOf(a) | 16);
  }

  // ── odpowiedź Overpass → zwarte tablice (to trafia do pamięci podręcznej) ──
  const parseOverpass = json => {
    const el = json.elements || [], idx = new Map();
    let nn = 0, nw = 0, nr = 0;
    for (const e of el) { if (e.type === 'node') nn++; else if (e.type === 'way' && e.tags && e.nodes && e.nodes.length > 1) { nw++; nr += e.nodes.length; } }
    const ids = new Float64Array(nn), lat = new Float64Array(nn), lon = new Float64Array(nn);
    let i = 0;
    for (const e of el) if (e.type === 'node') { ids[i] = e.id; lat[i] = e.lat; lon[i] = e.lon; idx.set(e.id, i++); }
    const wid = new Float64Array(nw), wattr = new Int32Array(nw), wstart = new Uint32Array(nw + 1), wrefs = new Uint32Array(nr);
    let w = 0, r = 0;
    for (const e of el) {
      if (e.type !== 'way' || !e.tags || !e.nodes || e.nodes.length < 2) continue;
      const a = pack(e.tags);
      if (a < 0 || (((a >> 15) & 7) === 3 && ((a >> 18) & 7) === 3)) continue;
      let ok = true;
      for (const n of e.nodes) if (!idx.has(n)) { ok = false; break; }
      if (!ok) continue;
      wid[w] = e.id; wattr[w] = a; wstart[w] = r;
      for (const n of e.nodes) wrefs[r++] = idx.get(n);
      w++;
    }
    wstart[w] = r;
    return { ids, lat, lon, wid: wid.slice(0, w), wattr: wattr.slice(0, w), wstart: wstart.slice(0, w + 1), wrefs: wrefs.slice(0, r) };
  };

  // ── kopiec binarny (klucz, węzeł) ──
  const Heap = () => {
    let k = new Float64Array(4096), v = new Int32Array(4096), n = 0;
    return {
      key: 0,
      clear() { n = 0; },
      size() { return n; },
      push(key, val) {
        if (n === k.length) { const k2 = new Float64Array(n * 2), v2 = new Int32Array(n * 2); k2.set(k); v2.set(v); k = k2; v = v2; }
        let i = n++;
        while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
        k[i] = key; v[i] = val;
      },
      pop() {
        const top = v[0]; this.key = k[0];
        const key = k[--n], val = v[n];
        let i = 0;
        for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
        k[i] = key; v[i] = val;
        return top;
      }
    };
  };

  // siatki: ślady (≈22 m) i wyszukiwanie krawędzi (≈430 m)
  const VLAT = 0.0002, VLON = 0.0003, VK = 4194304;
  const GLAT = 0.004, GLON = 0.006, GK = 65536;
  // kara za ostry skręt w inną drogę (metry dobrej drogi) i od jakiego kąta skręt jest ostry (cos 55°)
  let TURN_M = 100;
  const TURN_COS = Math.cos(55 * Math.PI / 180);
  const vkey = (lat, lon) => Math.floor((lat + 90) / VLAT) * VK + Math.floor((lon + 180) / VLON);

  const createGraph = () => {
    const nodeIndex = new Map(), waySeen = new Set();
    let nN = 0, nE = 0, nW = 0;
    let nLat = new Float64Array(1 << 16), nLon = new Float64Array(1 << 16);
    let eA = new Int32Array(1 << 16), eB = new Int32Array(1 << 16), eW = new Int32Array(1 << 16), eLen = new Float32Array(1 << 16);
    let eRid = new Uint8Array(1 << 16), used = new Uint8Array(1 << 16);
    // teren: wysokość węzłów (eleK: znana) i mnożnik kosztu krawędzi wg nachylenia (eT ≥ 1, więc heurystyka zostaje dopuszczalna)
    let nEle = new Float32Array(1 << 16), eleK = new Uint8Array(1 << 16), eT = new Float32Array(0), tDirty = true;
    let wOsm = new Float64Array(1 << 14), blocked = new Set(); // id drogi w OSM; drogi, które użytkownik kazał omijać
    let wAttr = new Int32Array(1 << 14), wF = new Float32Array(1 << 14), wB = new Float32Array(1 << 14), wT = new Float32Array(1 << 14);
    let adjOff = new Uint32Array(1), adjE = new Int32Array(0);
    let g = new Float64Array(0), prev = new Int32Array(0), seen = new Uint32Array(0), closed = new Uint32Array(0), stamp = 0;
    let comp = new Int32Array(0), csize = new Int32Array(0), mark = new Uint32Array(0), markStamp = 0;
    const grid = new Map();
    // „w mieście": metry ulic osiedlowych i dojazdowych w komórkach siatki GLAT×GLON; dojazdowa bez tagu, wokół której (3×3 komórki,
    // ok. 1,7 km²) jest ich ≥ 8 km, to miasto, osiedle albo zakład — liczona jako asfalt. Wsie i pola mają ich kilka razy mniej.
    const dens = new Map(), svcAt = new Map(), URBAN_M = 8000; // svcAt: komórka → dojazdowe bez tagu
    const cellOf = (lat, lon) => Math.floor((lat + 90) / GLAT) * GK + Math.floor((lon + 180) / GLON);
    let gridDone = 0, ridDone = 0, factDone = 0, dirty = true;
    let P = normProfile({}), minF = 1;
    const visited = [new Set(), new Set()], coarse = [new Set(), new Set()];
    const heap = Heap();
    const cap = (arr, n) => { if (n <= arr.length) return arr; const b = new arr.constructor(Math.max(n, arr.length * 2)); b.set(arr); return b; };

    const addCompact = c => {
      const map = new Int32Array(c.ids.length).fill(-1);
      const node = i => {
        if (map[i] >= 0) return map[i];
        const id = c.ids[i]; // 0 = punkt geometrii jednej drogi (kafel z repozytorium), nigdy nie scalany
        let j = id ? nodeIndex.get(id) : undefined;
        if (j === undefined) { j = nN++; nLat = cap(nLat, nN); nLon = cap(nLon, nN); nLat[j] = c.lat[i]; nLon[j] = c.lon[i]; if (id) nodeIndex.set(id, j); }
        return map[i] = j;
      };
      const touched = new Set();
      for (let w = 0; w < c.wid.length; w++) {
        if (waySeen.has(c.wid[w])) continue;
        waySeen.add(c.wid[w]);
        const wi = nW++;
        wAttr = cap(wAttr, nW); wAttr[wi] = c.wattr[w] & ~URBAN; wOsm = cap(wOsm, nW); wOsm[wi] = c.wid[w];
        const cls = c.wattr[w] & 31, town = cls >= 6 && cls <= 8;
        let a = node(c.wrefs[c.wstart[w]]);
        for (let r = c.wstart[w] + 1; r < c.wstart[w + 1]; r++) {
          const b = node(c.wrefs[r]);
          if (a === b) continue;
          const e = nE++;
          eA = cap(eA, nE); eB = cap(eB, nE); eW = cap(eW, nE); eLen = cap(eLen, nE);
          eA[e] = a; eB[e] = b; eW[e] = wi; eLen[e] = Math.max(0.1, dist(nLat[a], nLon[a], nLat[b], nLon[b]));
          if (town) { const k = cellOf((nLat[a] + nLat[b]) / 2, (nLon[a] + nLon[b]) / 2); dens.set(k, (dens.get(k) || 0) + eLen[e]); touched.add(k); }
          a = b;
        }
        if (cls === 8 && !((c.wattr[w] >> 5) & 15)) {
          const m = c.wrefs[(c.wstart[w] + c.wstart[w + 1]) >> 1], k = cellOf(c.lat[m], c.lon[m]);
          if (!svcAt.has(k)) svcAt.set(k, []);
          svcAt.get(k).push(wi);
        }
      }
      // gęstość zmieniła się w tych komórkach — przelicz dojazdowe w nich i obok (także te z wcześniejszych kafli)
      const redo = new Set();
      for (const k of touched) for (let dy = -GK; dy <= GK; dy += GK) for (let dx = -1; dx <= 1; dx++) if (svcAt.has(k + dy + dx)) redo.add(k + dy + dx);
      for (const k of redo) {
        let m = 0;
        for (let dy = -GK; dy <= GK; dy += GK) for (let dx = -1; dx <= 1; dx++) m += dens.get(k + dy + dx) || 0;
        for (const w of svcAt.get(k)) if (((wAttr[w] & URBAN) !== 0) !== (m >= URBAN_M)) { wAttr[w] ^= URBAN; if (w < factDone) factDone = w; }
      }
      dirty = true;
    };

    const applyProfile = from => {
      wF = cap(wF, nW); wB = cap(wB, nW); wT = cap(wT, nW);
      if (!from) minF = 1;
      for (let w = from; w < nW; w++) {
        const a = wAttr[w], f = blocked.has(wOsm[w]) ? 0 : baseFactor(a, P), d = f ? directed(a, P) : 0;
        wF[w] = d === 2 ? 0 : f; wB[w] = d === 1 ? 0 : f;
        if (f && f < minF) minF = f;
        wT[w] = f ? plainFactor(a, P, f) : 0;
      }
      factDone = nW;
    };
    const setBlocked = ids => { blocked = new Set(ids); applyProfile(0); dirty = true; };
    // co to za droga pod krawędzią e (do okienka po kliknięciu w trasę)
    const wayInfo = e => { if (!(e >= 0 && e < nE)) return null; const w = eW[e], a = wAttr[w]; return { id: wOsm[w], cls: a & 31, surf: shownSurf(a), blocked: blocked.has(wOsm[w]) }; };
    const setProfile = p => { const t = P.terrain; P = normProfile(p); if (P.terrain !== t) tDirty = true; applyProfile(0); dirty = true; return P; };

    // ── teren ──
    // nachylenie krawędzi: |Δh| / długość (krótkie krawędzie liczone jak 25 m, żeby szum modelu nie udawał stromizn)
    const grade = e => { const a = eA[e], b = eB[e]; if (!eleK[a] || !eleK[b]) return 0; const d = Math.abs(nEle[b] - nEle[a]); return d === d ? Math.min(0.25, d / Math.max(25, eLen[e])) : 0; };
    // 1 płasko: kosztuje każde nachylenie ponad 0,5%; 2 pagórki: lekka kara za zupełnie płaskie i za ściany; 3 górzysto: płaskie drogi droższe
    const TF = [() => 1, g => 1 + 20 * Math.max(0, g - 0.005), g => 1 + 0.5 * Math.max(0, 1 - g / 0.01) + 8 * Math.max(0, g - 0.08), g => 1 + 1.5 * Math.max(0, 1 - g / 0.03)];
    const prepT = () => {
      if (!tDirty && eT.length >= nE) return;
      if (eT.length < nE) eT = new Float32Array(Math.max(nE, eT.length * 2));
      const f = TF[P.terrain] || TF[0];
      for (let e = 0; e < nE; e++) eT[e] = f(grade(e));
      tDirty = false;
    };
    // węzły bez wysokości w ramce b = [s, w, n, e]
    const eleTodo = b => {
      eleK = cap(eleK, nN); nEle = cap(nEle, nN);
      const idx = [];
      for (let i = 0; i < nN; i++) if (!eleK[i] && nLat[i] >= b[0] && nLat[i] <= b[2] && nLon[i] >= b[1] && nLon[i] <= b[3]) idx.push(i);
      const I = Int32Array.from(idx), lat = new Float64Array(I.length), lon = new Float64Array(I.length);
      for (let k = 0; k < I.length; k++) { lat[k] = nLat[I[k]]; lon[k] = nLon[I[k]]; }
      return { idx: I, lat, lon };
    };
    const setEle = (idx, h) => { eleK = cap(eleK, nN); nEle = cap(nEle, nN); for (let k = 0; k < idx.length; k++) if (h[k] === h[k] && idx[k] < nN) { nEle[idx[k]] = h[k]; eleK[idx[k]] = 1; } tDirty = true; };
    // przewyższenie odcinków (suma podjazdów w kierunku jazdy); null, gdy wysokości nieznane
    const climbOf = (edges, pts) => {
      // wysokość próbkowana co ~150 m drogi (jak wygładzony profil), podjazd z progiem 2 m — szum modelu nie robi gór
      let up = 0, known = 0, ref = NaN, run = 0;
      const take = h => { if (ref !== ref) ref = h; else if (h - ref > 2) { up += h - ref; ref = h; } else if (h - ref < -2) ref = h; };
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i], a = eA[e], b = eB[e];
        run += eLen[e];
        if (!eleK[a] || !eleK[b]) continue;
        known++;
        const la = pts[2 * i], lo = pts[2 * i + 1], fwd = dist(la, lo, nLat[a], nLon[a]) <= dist(la, lo, nLat[b], nLon[b]);
        if (ref !== ref) take(fwd ? nEle[a] : nEle[b]);
        if (run >= 150 || i === edges.length - 1) { take(fwd ? nEle[b] : nEle[a]); run = 0; }
      }
      return known ? up : null;
    };

    const ridden = (e, gi) => {
      const V = visited[gi], C = coarse[gi];
      if (!V.size) return false;
      const a = eA[e], b = eB[e], la = nLat[a], lo = nLon[a], dla = nLat[b] - la, dlo = nLon[b] - lo;
      const cy = Math.floor((la + dla * 0.5 + 90) / VLAT) >> 4, cx = Math.floor((lo + dlo * 0.5 + 180) / VLON) >> 4;
      let near = false;
      for (let y = -1; y <= 1 && !near; y++) for (let x = -1; x <= 1; x++) if (C.has((cy + y) * VK + cx + x)) { near = true; break; }
      if (!near) return false;
      const n = Math.max(2, Math.ceil(eLen[e] / 20));
      let hit = 0;
      for (let i = 0; i <= n; i++) {
        const t = i / n, y0 = Math.floor((la + dla * t + 90) / VLAT), x0 = Math.floor((lo + dlo * t + 180) / VLON);
        let h = false;
        for (let y = -1; y <= 1 && !h; y++) for (let x = -1; x <= 1; x++) if (V.has((y0 + y) * VK + x0 + x)) { h = true; break; }
        if (h) hit++;
      }
      return hit >= 0.7 * (n + 1);
    };
    const markRidden = from => {
      eRid = cap(eRid, nE);
      for (let e = from; e < nE; e++) eRid[e] = (ridden(e, 0) ? 1 : 0) | (ridden(e, 1) ? 2 : 0);
      ridDone = nE;
    };
    // ślady: [{ g: 0 rower | 1 pieszo, pts: Int32Array [lat·1e6, lon·1e6, …] }]
    const setTracks = tracks => {
      for (const s of visited) s.clear();
      for (const s of coarse) s.clear();
      for (const t of tracks) {
        const V = visited[t.g], C = coarse[t.g], p = t.pts;
        for (let i = 0; i + 1 < p.length; i += 2) {
          const la = p[i] / 1e6, lo = p[i + 1] / 1e6;
          let n = 0, dla = 0, dlo = 0;
          if (i + 3 < p.length) {
            dla = p[i + 2] / 1e6 - la; dlo = p[i + 3] / 1e6 - lo;
            const d = dist(la, lo, la + dla, lo + dlo);
            n = d > 600 ? 0 : Math.ceil(d / 15); // dziura w zapisie (pauza, tunel) nie jest przejazdem
          }
          for (let k = 0; k <= n; k++) {
            const t2 = n ? k / n : 0, y = Math.floor((la + dla * t2 + 90) / VLAT), x = Math.floor((lo + dlo * t2 + 180) / VLON);
            V.add(y * VK + x); C.add((y >> 4) * VK + (x >> 4));
            if (k === n - 1 && n > 0) break;
          }
        }
      }
      markRidden(0);
    };

    const find = x => { while (comp[x] !== x) { comp[x] = comp[comp[x]]; x = comp[x]; } return x; };
    const prep = () => {
      if (!dirty) { prepT(); return; }
      dirty = false;
      if (factDone < nW) applyProfile(factDone);
      if (ridDone < nE) markRidden(ridDone);
      used = cap(used, nE);
      // listy sąsiedztwa (CSR): wpis = krawędź·2 + kierunek (0: a→b, 1: b→a)
      adjOff = new Uint32Array(nN + 1);
      for (let e = 0; e < nE; e++) { adjOff[eA[e] + 1]++; adjOff[eB[e] + 1]++; }
      for (let i = 0; i < nN; i++) adjOff[i + 1] += adjOff[i];
      adjE = new Int32Array(2 * nE);
      const pos = adjOff.slice(0, nN);
      for (let e = 0; e < nE; e++) { adjE[pos[eA[e]]++] = e << 1; adjE[pos[eB[e]]++] = (e << 1) | 1; }
      if (g.length < nN) { g = new Float64Array(nN); prev = new Int32Array(nN); seen = new Uint32Array(nN); closed = new Uint32Array(nN); stamp = 0; }
      if (mark.length < nE) { mark = new Uint32Array(nE); markStamp = 0; }
      // spójne składowe po drogach dozwolonych w profilu — żeby punkt nie przyklejał się do odciętej wysepki
      comp = new Int32Array(nN); csize = new Int32Array(nN);
      for (let i = 0; i < nN; i++) comp[i] = i;
      for (let e = 0; e < nE; e++) { const w = eW[e]; if (!wF[w] && !wB[w]) continue; const a = find(eA[e]), b = find(eB[e]); if (a !== b) comp[a] = b; }
      for (let i = 0; i < nN; i++) csize[find(i)]++;
      for (let e = gridDone; e < nE; e++) {
        const a = eA[e], b = eB[e];
        const y0 = Math.floor((Math.min(nLat[a], nLat[b]) + 90) / GLAT), y1 = Math.floor((Math.max(nLat[a], nLat[b]) + 90) / GLAT);
        const x0 = Math.floor((Math.min(nLon[a], nLon[b]) + 180) / GLON), x1 = Math.floor((Math.max(nLon[a], nLon[b]) + 180) / GLON);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const k = y * GK + x; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(e); }
      }
      gridDone = nE;
      prepT();
    };

    // najbliższy punkt na dozwolonej krawędzi; want: -1 = wolę dużą sieć, ≥0 = wolę tę składową
    const BIG = 150;
    const snap = (lat, lon, want, maxR) => {
      prep();
      const cosl = Math.cos(lat * RAD), cy = Math.floor((lat + 90) / GLAT), cx = Math.floor((lon + 180) / GLON);
      const rings = Math.ceil((maxR || 3000) / 400);
      let best = null, bestOk = null;
      for (let r = 0; r <= rings; r++) {
        const reach = (r - 1) * 400;
        if (bestOk && bestOk.d < reach) break;
        if (best && !bestOk && best.d + 700 < reach) break;
        for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
          if (Math.max(Math.abs(y - cy), Math.abs(x - cx)) !== r) continue;
          const l = grid.get(y * GK + x);
          if (!l) continue;
          for (let i = 0; i < l.length; i++) {
            const e = l[i], w = eW[e];
            if (!wF[w] && !wB[w]) continue;
            const a = eA[e], b = eB[e];
            const ax = (nLon[a] - lon) * cosl, ay = nLat[a] - lat, bx = (nLon[b] - lon) * cosl, by = nLat[b] - lat;
            const dx = bx - ax, dy = by - ay, q = dx * dx + dy * dy;
            const t = q > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0;
            const px = ax + dx * t, py = ay + dy * t, d = Math.sqrt(px * px + py * py) * MPD;
            if (!best || d < best.d) best = { e, t, d };
            const c = find(a);
            if ((want < 0 ? csize[c] >= BIG : c === want) && (!bestOk || d < bestOk.d)) bestOk = { e, t, d };
          }
        }
      }
      const s = bestOk && (!best || bestOk.d <= best.d + 700) ? bestOk : best;
      if (!s) return null;
      const a = eA[s.e], b = eB[s.e];
      s.lat = nLat[a] + (nLat[b] - nLat[a]) * s.t; s.lon = nLon[a] + (nLon[b] - nLon[a]) * s.t;
      return s;
    };

    const setUsed = lists => { used.fill(0); for (const l of lists || []) for (let i = 0; i < l.length; i++) if (l[i] < nE && used[l[i]] < 250) used[l[i]]++; };
    const addUsed = l => { for (let i = 0; i < l.length; i++) if (used[l[i]] < 250) used[l[i]]++; };

    // A* między dwoma punktami na krawędziach. o = { nov: −1…1 (znane ↔ nowe), grp: 0 rower | 1 pieszo, rep: kara za powtórkę (0 = brak),
    //   turn: kara za ostry skręt w inną drogę, w metrach dobrej drogi (domyślnie TURN_M),
    //   cost: własny mnożnik kosztu (e, kierunek) → ≥ 1 albo 0 = nie wolno — zamiast profilu (dopasowanie pliku GPX do dróg) }
    // Kara za skręt: zjazd z drogi w boczną uliczkę i powrót na nią to cztery skręty, więc krótkie „worki" (byle ominąć kawałek
    // głównej, kostki czy znanej drogi) przestają się opłacać, a dłuższe objazdy zostają. Skręt = zmiana drogi pod kątem > 55°.
    // (A* po węzłach z poprzednią krawędzią — przybliżenie, ale wystarcza)
    const route = (A, B, o) => {
      prep();
      o = o || {};
      const grp = o.grp || 0, bit = 1 << grp, nov = o.nov || 0, rep = o.rep || 0, turn = o.turn != null ? o.turn : TURN_M;
      const mRid = nov > 0 ? 1 + 2.5 * nov : 1, mNew = nov < 0 ? 1 - 1.5 * nov : 1;
      const sa = A.e !== undefined ? A : snap(A.lat, A.lon, -1);
      if (!sa) return { ok: false, why: 'start' };
      const sb = B.e !== undefined ? B : snap(B.lat, B.lon, find(eA[sa.e]));
      if (!sb) return { ok: false, why: 'end' };
      const cf = o.cost;
      const mult = cf || ((e, dir) => { const w = eW[e], f = dir ? wB[w] : wF[w]; return f ? f * eT[e] * (eRid[e] & bit ? mRid : mNew) * (1 + rep * used[e]) : 0; });
      const e1 = sa.e, e2 = sb.e, c = eA[e2], d = eB[e2], gLat = sb.lat, gLon = sb.lon;
      // dojście do celu: z c jedziemy „zgodnie" (c→d), z d „przeciwnie"
      const tailC = mult(e2, 0) ? sb.t * eLen[e2] * mult(e2, 0) : Infinity, tailD = mult(e2, 1) ? (1 - sb.t) * eLen[e2] * mult(e2, 1) : Infinity;
      let best = Infinity, bestEnd = -1;
      if (e1 === e2) { const dir = sb.t >= sa.t ? 0 : 1, m = mult(e1, dir); if (m) { best = Math.abs(sb.t - sa.t) * eLen[e1] * m; bestEnd = -2; } }
      heap.clear();
      if (++stamp > 4e9) { seen.fill(0); closed.fill(0); stamp = 1; }
      const seed = (n, cost) => { if (seen[n] === stamp && g[n] <= cost) return; g[n] = cost; seen[n] = stamp; prev[n] = -1; heap.push(cost + dist(nLat[n], nLon[n], gLat, gLon) * minF, n); };
      if (mult(e1, 0)) seed(eB[e1], (1 - sa.t) * eLen[e1] * mult(e1, 0));
      if (mult(e1, 1)) seed(eA[e1], sa.t * eLen[e1] * mult(e1, 1));
      let pops = 0;
      const limit = o.limit || 4e6;
      while (heap.size()) {
        const u = heap.pop();
        if (heap.key >= best) break;
        if (closed[u] === stamp) continue;
        closed[u] = stamp;
        if (++pops > limit) break;
        const gu = g[u], pa = prev[u], pw = pa >= 0 ? eW[pa >> 1] : -1;
        // kierunek dojazdu do u (z poprzedniego węzła), do liczenia kąta skrętu
        let ix = 0, iy = 0, il = 0, cu = 1;
        if (turn && pa >= 0) { const p = pa & 1 ? eB[pa >> 1] : eA[pa >> 1]; cu = Math.cos(nLat[u] * RAD); iy = nLat[u] - nLat[p]; ix = (nLon[u] - nLon[p]) * cu; il = Math.hypot(ix, iy); }
        if (u === c && gu + tailC < best) { best = gu + tailC; bestEnd = c; }
        if (u === d && gu + tailD < best) { best = gu + tailD; bestEnd = d; }
        for (let i = adjOff[u], end = adjOff[u + 1]; i < end; i++) {
          const ad = adjE[i], e = ad >> 1, dir = ad & 1, w = eW[e], f = cf ? cf(e, dir) : dir ? wB[w] : wF[w];
          if (!f) continue;
          const v = dir ? eA[e] : eB[e];
          if (closed[v] === stamp) continue;
          let tc = 0;
          if (il && w !== pw) { const oy = nLat[v] - nLat[u], ox = (nLon[v] - nLon[u]) * cu, ol = Math.hypot(ox, oy); if (ol && (ix * ox + iy * oy) / (il * ol) < TURN_COS) tc = turn * minF; }
          const ng = gu + tc + (cf ? eLen[e] * f : eLen[e] * f * eT[e] * (eRid[e] & bit ? mRid : mNew) * (1 + rep * used[e]));
          if (seen[v] !== stamp || ng < g[v]) { g[v] = ng; seen[v] = stamp; prev[v] = ad; heap.push(ng + dist(nLat[v], nLon[v], gLat, gLon) * minF, v); }
        }
      }
      if (bestEnd === -1) return { ok: false, why: 'nopath' };
      // odtworzenie: węzły od końca do początku
      const nodes = [], via = [];
      if (bestEnd >= 0) { let v = bestEnd; for (;;) { nodes.push(v); const ad = prev[v]; if (ad < 0) break; via.push(ad >> 1); v = ad & 1 ? eB[ad >> 1] : eA[ad >> 1]; } nodes.reverse(); via.reverse(); }
      // geometria: punkt startu, węzły, punkt mety; zerowe dojścia (klik dokładnie w skrzyżowanie) pomijam, żeby nie liczyły się jako użyta droga
      const P2 = [sa.lat, sa.lon], E2 = [];
      for (let i = 0; i < nodes.length; i++) {
        const la = nLat[nodes[i]], lo = nLon[nodes[i]], e = i ? via[i - 1] : e1;
        if (!i && dist(P2[0], P2[1], la, lo) < 0.5) { P2[0] = la; P2[1] = lo; continue; }
        P2.push(la, lo); E2.push(e);
      }
      if (dist(P2[P2.length - 2], P2[P2.length - 1], sb.lat, sb.lon) >= 0.5 || !E2.length) { P2.push(sb.lat, sb.lon); E2.push(e2); }
      const n = P2.length / 2, pts = Float64Array.from(P2), sc = new Uint8Array(n - 1), ss = new Uint8Array(n - 1), edges = Int32Array.from(E2);
      let len = 0, fresh = 0;
      for (let i = 0; i < n - 1; i++) {
        const e = edges[i], a = wAttr[eW[e]], l = dist(pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]);
        sc[i] = a & 31; ss[i] = shownSurf(a) | (eRid[e] & bit ? 32 : 0);
        len += l; if (!(eRid[e] & bit)) fresh += l;
      }
      return { ok: true, pts, cls: sc, surf: ss, edges, dist: len, fresh, cost: best, a: [sa.lat, sa.lon], b: [sb.lat, sb.lon] };
    };

    // ── bez „zębów" ──
    // Ząb: trasa zjeżdża z drogi w boczną i zaraz na nią wraca, bo główna (albo już przejechana) jest droższa — kilkaset metrów
    // zysku na papierze, a w terenie cztery skręty po nic. Kara za skręt tego nie załatwia: im droższa główna, tym łatwiej ją przebić.
    // Dlatego po ułożeniu trasy sprawdzam każdy zjazd: jeśli wprost do dalszego punktu trasy jest najwyżej TOOTH_D, wyraźnie krócej
    // (≥ 15%), z mniejszą liczbą zakrętów (powyżej 1 km: o co najmniej 3;
    // przy objeździe dłuższym o 40% wystarczy nie większa) i po nie gorszej nawierzchni — jadę wprost.
    // Rodzaj drogi i „nowe / znane" się tu nie liczą.
    // Zostają: objazdy dłuższych odcinków, zjazdy na drogę rowerową / chodnik (w teren także na ścieżkę) i omijanie powtórek.
    // taken(e) — droga użyta gdzie indziej; marks — numery punktów trasy, które mają przetrwać (punkty pośrednie pętli).
    const TOOTH_D = 1500, TOOTH_P = 2600;
    let tLen = new Float32Array(0);
    // zakręty > 50° na łamanej [lat, lon, …]: kierunek 25 m przed i 25 m za, łagodny łuk to nie zakręt
    const corners = ll => {
      const cl = Math.cos(ll[0] * RAD) * MPD, X = [], Y = [];
      let left = 0;
      for (let i = 0; i + 3 < ll.length; i += 2) {
        const x = ll[i + 1] * cl, y = ll[i] * MPD, dx = ll[i + 3] * cl - x, dy = ll[i + 2] * MPD - y, l = Math.hypot(dx, dy);
        for (; left < l; left += 5) { X.push(x + dx * left / l); Y.push(y + dy * left / l); }
        left -= l;
      }
      let n = 0, on = false;
      for (let i = 5; i + 5 < X.length; i++) {
        const ax = X[i] - X[i - 5], ay = Y[i] - Y[i - 5], bx = X[i + 5] - X[i], by = Y[i + 5] - Y[i];
        const c = (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1)), sharp = c < 0.643;
        if (sharp && !on) n++;
        on = sharp;
      }
      return n;
    };
    const noTeeth = (leg, grp, taken, marks) => {
      const bit = 1 << grp, soft = c => c === 10 || (P.mode === 'run' ? c >= 11 && c <= 13 : P.surf >= 2 && c === 11);
      if (tLen.length < nN) tLen = new Float32Array(nN);
      let from = 0;
      for (let guard = 0; guard < 200; guard++) {
        const E = leg.edges, p = leg.pts, n = E.length;
        if (n < 3) return leg;
        // węzły pod punktami trasy (−1: punkt w środku krawędzi), długość i koszt narastająco, gdzie trasa używa której krawędzi
        const N = new Int32Array(n + 1), L = new Float64Array(n + 1), C = new Float64Array(n + 1), at = new Map();
        for (let i = 0; i <= n; i++) {
          const e = E[Math.min(i, n - 1)], a = eA[e], b = eB[e], la = p[2 * i], lo = p[2 * i + 1];
          N[i] = nLat[a] === la && nLon[a] === lo ? a : nLat[b] === la && nLon[b] === lo ? b : -1;
          if (i < n) { const l = dist(la, lo, p[2 * i + 2], p[2 * i + 3]); L[i + 1] = L[i] + l; C[i + 1] = C[i] + l * (wT[eW[e]] || wF[eW[e]] || wB[eW[e]] || 1) * eT[e]; const k = at.get(e); if (k) k.push(i); else at.set(e, [i]); }
        }
        let cut = null;
        for (let i = from; i < n - 1 && !cut; i++) {
          const u0 = N[i];
          if (u0 < 0 || adjOff[u0 + 1] - adjOff[u0] < 3 || (i && eW[E[i - 1]] === eW[E[i]])) continue;
          let jm = i + 1;
          while (jm < n && L[jm + 1] - L[i] <= TOOTH_P) jm++;
          // od zjazdu wszędzie, gdzie się da wprost w TOOTH_D
          const most = C[jm] - C[i];
          heap.clear();
          if (++stamp > 4e9) { seen.fill(0); closed.fill(0); stamp = 1; }
          g[u0] = 0; tLen[u0] = 0; seen[u0] = stamp; prev[u0] = -1; heap.push(0, u0);
          while (heap.size()) {
            const u = heap.pop();
            if (closed[u] === stamp) continue;
            closed[u] = stamp;
            if (g[u] > most) break;
            for (let q = adjOff[u], end = adjOff[u + 1]; q < end; q++) {
              const ad = adjE[q], e = ad >> 1, dir = ad & 1, w = eW[e];
              if (!wT[w] || !(dir ? wB[w] : wF[w]) || (i && e === E[i - 1]) || (taken && taken(e))) continue;
              const v = dir ? eA[e] : eB[e], ln = tLen[u] + eLen[e], ng = g[u] + eLen[e] * wT[w] * eT[e];
              if (closed[v] === stamp || ln > TOOTH_D || (seen[v] === stamp && ng >= g[v])) continue;
              g[v] = ng; tLen[v] = ln; seen[v] = stamp; prev[v] = ad; heap.push(ng, v);
            }
          }
          for (let j = i + 2; j <= jm; j++) {
            const v = N[j];
            if (v < 0 || v === u0 || closed[v] !== stamp) continue;
            const lp = L[j] - L[i], save = lp - tLen[v];
            if (save < 30 || lp < 1.15 * tLen[v] || g[v] > C[j] - C[i] || (cut && save <= cut.save)) continue;
            const via = [], nd = [v];
            for (let x = v; prev[x] >= 0;) { const ad = prev[x]; via.push(ad >> 1); x = ad & 1 ? eB[ad >> 1] : eA[ad >> 1]; nd.push(x); }
            via.reverse(); nd.reverse();
            if ((j < n && via[via.length - 1] === E[j]) || via.some(e => (at.get(e) || []).some(k => k < i || k >= j))) continue;
            // zjazd na drogę rowerową, chodnik albo (w teren) ścieżkę to nie ząb
            let sp = 0, sd = 0;
            for (let k = i; k < j; k++) if (soft(leg.cls[k])) sp += L[k + 1] - L[k];
            for (const e of via) if (soft(wAttr[eW[e]] & 31)) sd += eLen[e];
            if (sp > 0.5 * lp && sd < sp / 2) continue;
            let i0 = i, j0 = j;
            while (i0 > 0 && L[i] - L[i0] < 40) i0--;
            while (j0 < n && L[j0] - L[j] < 40) j0++;
            const direct = [...p.subarray(2 * i0, 2 * i), ...nd.flatMap(x => [nLat[x], nLon[x]]), ...p.subarray(2 * j + 2, 2 * j0 + 2)];
            if (corners(p.subarray(2 * i0, 2 * j0 + 2)) - corners(direct) < (tLen[v] > 1000 ? 3 : lp > 1.4 * tLen[v] ? 0 : 1)) continue;
            cut = { i, j, via, nd, save };
          }
        }
        if (!cut) return leg;
        const { i, j, via, nd } = cut, m = via.length, k = n - (j - i) + m;
        const pts = new Float64Array(2 * k + 2), surf = new Uint8Array(k), cls = new Uint8Array(k), edges = new Int32Array(k);
        pts.set(p.subarray(0, 2 * i)); nd.forEach((x, q) => { pts[2 * (i + q)] = nLat[x]; pts[2 * (i + q) + 1] = nLon[x]; }); pts.set(p.subarray(2 * j + 2), 2 * (i + m) + 2);
        for (const [to, src] of [[surf, leg.surf], [cls, leg.cls], [edges, E]]) { to.set(src.subarray(0, i)); to.set(src.subarray(j), i + m); }
        via.forEach((e, q) => { const a = wAttr[eW[e]]; edges[i + q] = e; cls[i + q] = a & 31; surf[i + q] = shownSurf(a) | (eRid[e] & bit ? 32 : 0); });
        if (marks) for (let q = 0; q < marks.length; q++) if (marks[q] >= j) marks[q] += m - (j - i); else if (marks[q] > i) marks[q] = i + Math.round((marks[q] - i) / (j - i) * m);
        leg = sliceLeg(Object.assign({}, leg, { pts, surf, cls, edges }), 0, k);
        from = Math.max(0, i - 1); // wyprostowany kawałek może otworzyć kolejny
      }
      return leg;
    };

    // kolejne odcinki przez punkty; każdy następny zna drogi użyte przez poprzednie (bez powtórek)
    const routeMany = (wps, o, keep) => {
      if (!keep) setUsed(o.avoid);
      const legs = [];
      for (let i = 0; i + 1 < wps.length; i++) {
        let r = route({ lat: wps[i][0], lon: wps[i][1] }, { lat: wps[i + 1][0], lon: wps[i + 1][1] }, o);
        if (r.ok && !(o && o.teeth)) r = noTeeth(r, o && o.grp || 0, o && o.rep ? e => used[e] > 0 : null);
        legs.push(r);
        if (r.ok) addUsed(r.edges);
      }
      return legs;
    };

    const eachEdgeNear = (lat, lon, radius, fn) => {
      const cosl = Math.cos(lat * RAD), ry = Math.ceil(radius / (GLAT * MPD)), rx = Math.ceil(radius / (GLON * MPD * cosl));
      const cy = Math.floor((lat + 90) / GLAT), cx = Math.floor((lon + 180) / GLON);
      if (++markStamp > 4e9) { mark.fill(0); markStamp = 1; }
      for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) {
        const l = grid.get(y * GK + x);
        if (!l) continue;
        for (let i = 0; i < l.length; i++) { const e = l[i]; if (mark[e] === markStamp) continue; mark[e] = markStamp; fn(e); }
      }
    };
    // dobry punkt pośredni pętli: blisko zadanego miejsca, na porządnej drodze, najchętniej nowej
    const pickNear = (lat, lon, radius, wantComp, bit, nov) => {
      let best = null, bs = Infinity;
      eachEdgeNear(lat, lon, radius, e => {
        const w = eW[e], f = Math.max(wF[w], wB[w]);
        if (!f || find(eA[e]) !== wantComp) return;
        const a = eA[e], b = eB[e], la = (nLat[a] + nLat[b]) / 2, lo = (nLon[a] + nLon[b]) / 2, d = dist(lat, lon, la, lo);
        if (d > radius) return;
        const s = d / radius + (f - 1) * 0.5 + (eRid[e] & bit ? 0.7 * Math.max(nov, 0) : 0);
        if (s < bs) { bs = s; best = [la, lo]; }
      });
      if (best) return best;
      const s = snap(lat, lon, wantComp, radius * 3);
      return s ? [s.lat, s.lon] : null;
    };

    // wycinek odcinka trasy (segmenty s0…s1−1) z przeliczoną długością
    const sliceLeg = (leg, s0, s1) => {
      const pts = leg.pts.slice(2 * s0, 2 * s1 + 2), surf = leg.surf.slice(s0, s1);
      let len = 0, fresh = 0;
      for (let i = 0; i < surf.length; i++) { const l = dist(pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]); len += l; if (!(surf[i] & 32)) fresh += l; }
      return Object.assign({}, leg, { pts, surf, cls: leg.cls.slice(s0, s1), edges: leg.edges.slice(s0, s1), dist: len, fresh, a: [pts[0], pts[1]], b: [pts[pts.length - 2], pts[pts.length - 1]] });
    };
    // Punkt pośredni postawiony z boku robi „kieszeń": trasa zjeżdża do niego z głównej linii i wraca na nią
    // (tą samą drogą albo sąsiednią). Jeśli dojazd i wyjazd mają wspólny węzeł, wycinam wszystko między nimi.
    const trimPockets = (wps, legs) => {
      for (let k = 1; k < legs.length; k++) {
        const A = legs[k - 1], B = legs[k], na = A.pts.length / 2, nb = B.pts.length / 2, budget = 0.5 * (A.dist + B.dist);
        const at = new Map();
        let back = 0;
        for (let i = na - 2; i >= 1; i--) { // od końca A wstecz: najwcześniejsze wystąpienie = największe cięcie
          back += dist(A.pts[2 * i], A.pts[2 * i + 1], A.pts[2 * i + 2], A.pts[2 * i + 3]);
          if (back > budget) break;
          at.set(A.pts[2 * i] + ',' + A.pts[2 * i + 1], [i, back]);
        }
        let fwd = 0, cut = null;
        for (let j = 1; j < nb - 1; j++) {
          fwd += dist(B.pts[2 * j - 2], B.pts[2 * j - 1], B.pts[2 * j], B.pts[2 * j + 1]);
          const hit = at.get(B.pts[2 * j] + ',' + B.pts[2 * j + 1]);
          if (hit && hit[1] + fwd <= budget && (!cut || hit[1] + fwd > cut[2])) cut = [hit[0], j, hit[1] + fwd];
        }
        if (!cut) continue;
        legs[k - 1] = sliceLeg(A, 0, cut[0]); legs[k] = sliceLeg(B, cut[1], nb - 1);
        wps[k] = legs[k].a.slice();
      }
    };

    const joinLegs = (x, y) => {
      const cat = (p, q) => { const r = new p.constructor(p.length + q.length); r.set(p); r.set(q, p.length); return r; };
      const pts = new Float64Array(x.pts.length + y.pts.length - 2);
      pts.set(x.pts); pts.set(y.pts.subarray(2), x.pts.length);
      return Object.assign({}, x, { pts, surf: cat(x.surf, y.surf), cls: cat(x.cls, y.cls), edges: cat(x.edges, y.edges), dist: x.dist + y.dist, fresh: x.fresh + y.fresh, b: y.b });
    };
    // Czy punkt pośredni naprawdę kształtuje pętlę, czy tylko ściąga trasę w bok? Biorę punkt kawałek przed nim i kawałek
    // za nim; jeśli da się je połączyć wyraźnie krócej niż przez punkt pośredni, objazd wypada, a punkt siada na skrócie.
    const relaxWaypoints = (wps, legs, L, o) => {
      for (let k = 1; k < legs.length; k++) {
        for (const frac of [0.1, 0.05]) {
          const A = legs[k - 1], B = legs[k], na = A.pts.length / 2, nb = B.pts.length / 2;
          const x = Math.min(frac * L, 0.6 * A.dist, 0.6 * B.dist);
          if (x < 200 || na < 4 || nb < 4) continue;
          let ia = na - 1, da = 0, ib = 0, db = 0;
          while (ia > 1 && da < x) { ia--; da += dist(A.pts[2 * ia], A.pts[2 * ia + 1], A.pts[2 * ia + 2], A.pts[2 * ia + 3]); }
          while (ib < nb - 2 && db < x) { db += dist(B.pts[2 * ib], B.pts[2 * ib + 1], B.pts[2 * ib + 2], B.pts[2 * ib + 3]); ib++; }
          used.fill(0);
          legs.forEach((l, j) => { if (j !== k - 1 && j !== k) addUsed(l.edges); });
          addUsed(A.edges.subarray(0, ia)); addUsed(B.edges.subarray(ib));
          const sc = route({ lat: A.pts[2 * ia], lon: A.pts[2 * ia + 1] }, { lat: B.pts[2 * ib], lon: B.pts[2 * ib + 1] }, o);
          if (!sc.ok || sc.dist > 0.6 * (da + db) || sc.pts.length < 4) continue;
          const ns = sc.pts.length / 2 - 1;
          let m = 0, half = 0;
          while (m < ns - 1 && half < sc.dist / 2) { half += dist(sc.pts[2 * m], sc.pts[2 * m + 1], sc.pts[2 * m + 2], sc.pts[2 * m + 3]); m++; }
          m = Math.max(1, m);
          legs[k - 1] = joinLegs(sliceLeg(A, 0, ia), sliceLeg(sc, 0, m));
          legs[k] = joinLegs(sliceLeg(sc, m, ns), sliceLeg(B, ib, nb - 1));
          wps[k] = legs[k].a.slice();
        }
      }
    };

    // Zawrotki w środku odcinka (trasa wjeżdża w drogę i wraca nią samą — „odjazd w nicość"): biorą się ze sklejania odcinków
    // przy prostowaniu pętli, gdy skrót zaczyna się od cofnięcia drogą, którą trasa właśnie przyjechała. Wycinam je: zostaje węzeł, w którym
    // odnoga się zaczyna (gdy to początek albo koniec odcinka — ten sam punkt, więc pętla się nie rozrywa).
    const dropUturns = leg => {
      for (let guard = 0; guard < 50; guard++) {
        const E = leg.edges, p = leg.pts, n = E.length;
        let cut = null;
        for (let i = 1; i < n && !cut; i++) {
          const ux = p[2 * i + 1] - p[2 * i - 1], uy = p[2 * i] - p[2 * i - 2], vx = p[2 * i + 3] - p[2 * i + 1], vy = p[2 * i + 2] - p[2 * i];
          const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
          if (!lu || !lv || (ux * vx + uy * vy) / (lu * lv) > -0.95) continue;
          let k = 1; // ile segmentów odnoga ma w każdą stronę: dopóki krawędzie się odbijają, a punkty pokrywają
          while (i - 1 - k >= 0 && i + k < n && E[i - 1 - k] === E[i + k] && dist(p[2 * (i - k)], p[2 * (i - k) + 1], p[2 * (i + k)], p[2 * (i + k) + 1]) < 1) k++;
          while (k > 0 && dist(p[2 * (i - k)], p[2 * (i - k) + 1], p[2 * (i + k)], p[2 * (i + k) + 1]) >= 1) k--;
          if (k > 0 && 2 * k < n) cut = [i - k, i + k]; // także odnoga zaczynająca się w punkcie pośrednim: punkty i−k i i+k się pokrywają
        }
        if (!cut) return leg;
        const [a, b] = cut; // segmenty a…b−1 wypadają; punkt a zostaje, dalej od segmentu b
        const keep = [...Array(a).keys(), ...Array.from({ length: n - b }, (_, j) => b + j)];
        const pts = new Float64Array(2 * keep.length + 2), surf = new Uint8Array(keep.length), cls = new Uint8Array(keep.length), edges = new Int32Array(keep.length);
        let len = 0, fresh = 0;
        keep.forEach((sg, j) => {
          const from = j < a ? sg : sg; // punkt początkowy segmentu (dla b: punkt b ≈ punkt a)
          pts[2 * j] = p[2 * from]; pts[2 * j + 1] = p[2 * from + 1];
          surf[j] = leg.surf[sg]; cls[j] = leg.cls[sg]; edges[j] = E[sg];
        });
        pts[2 * keep.length] = p[2 * n]; pts[2 * keep.length + 1] = p[2 * n + 1];
        for (let j = 0; j < keep.length; j++) { const l = dist(pts[2 * j], pts[2 * j + 1], pts[2 * j + 2], pts[2 * j + 3]); len += l; if (!(surf[j] & 32)) fresh += l; }
        leg = Object.assign({}, leg, { pts, surf, cls, edges, dist: len, fresh });
      }
      return leg;
    };

    // pętla o zadanej długości: kandydaci w różnych kierunkach, promień dopasowywany do dystansu, ocena = długość + nowość + powtórki
    const loop = (q, onProgress) => {
      prep();
      const S = snap(q.start.lat, q.start.lon, -1);
      if (!S) return [];
      const wantComp = find(eA[S.e]), grp = q.grp || 0, bit = 1 << grp, nov = q.nov || 0, L = q.dist;
      const o = { nov, grp, rep: 4 };
      const build = (beta, r, cw) => {
        const C = move(S.lat, S.lon, beta, r), wps = [[S.lat, S.lon]];
        for (let k = 1; k <= 3; k++) {
          const p = move(C[0], C[1], beta + 180 + (cw ? 90 : -90) * k, r);
          const w = pickNear(p[0], p[1], Math.max(250, r * 0.22), wantComp, bit, nov);
          if (!w) return null;
          wps.push(w);
        }
        wps.push([S.lat, S.lon]);
        used.fill(0);
        const legs = [];
        let len = 0, fresh = 0, rep = 0, cost = 0;
        for (let i = 0; i + 1 < wps.length; i++) {
          const leg = route({ lat: wps[i][0], lon: wps[i][1] }, { lat: wps[i + 1][0], lon: wps[i + 1][1] }, o);
          if (!leg.ok) return null;
          for (let j = 0; j < leg.edges.length; j++) { const e = leg.edges[j]; if (used[e]) rep += eLen[e]; }
          addUsed(leg.edges);
          legs.push(leg); len += leg.dist; fresh += leg.fresh;
          for (let j = 0; j < leg.edges.length; j++) { const e = leg.edges[j], w = eW[e]; cost += eLen[e] * (Math.max(wF[w], wB[w]) || 1) * eT[e]; }
        }
        relaxWaypoints(wps, legs, L, o);
        for (let j = 0; j < legs.length; j++) legs[j] = dropUturns(legs[j]);
        trimPockets(wps, legs);
        for (let j = 0; j < legs.length; j++) legs[j] = dropUturns(legs[j]);
        if (!q.teeth) { // zęby szukam na całej pętli naraz — bywają też w punktach pośrednich, które tu można przesunąć
          const marks = [0];
          let all = legs[0];
          for (let j = 1; j < legs.length; j++) { marks.push(all.edges.length); all = joinLegs(all, legs[j]); }
          marks.push(all.edges.length);
          all = noTeeth(all, grp, null, marks);
          if (marks.every((m, j) => !j || m > marks[j - 1])) for (let j = 0; j < legs.length; j++) { legs[j] = sliceLeg(all, marks[j], marks[j + 1]); if (j) wps[j] = legs[j].a.slice(); }
        }
        len = 0; fresh = 0; rep = 0;
        const cnt = new Map();
        for (const leg of legs) { len += leg.dist; fresh += leg.fresh; for (let j = 0; j < leg.edges.length; j++) { const e = leg.edges[j]; if (cnt.has(e)) rep += eLen[e]; else cnt.set(e, 1); } }
        if (len < 100) return null;
        const c = { wps, legs, dist: len, fresh: fresh / len, rep: Math.min(1, rep / len), dir: ((beta % 360) + 360) % 360, r, cw };
        c.score = 2.5 * Math.abs(len - L) / L + 1.5 * c.rep + 0.6 * (cost / len - 1) - (0.2 + nov) * c.fresh; // suwak „nowe drogi": od kary za nowe po nagrodę
        let up = 0, kn = false;
        for (const leg of legs) { const u = climbOf(leg.edges, leg.pts); if (u != null) { up += u; kn = true; } }
        c.climb = kn ? up : null;
        // średnie nachylenie = podjazdy / dystans: płasko do 0,5% (5 m/km), pagórki 0,5–1%, górzysto ponad 1%.
        // 0,1 za każdy m/km poza przedziałem (1 m/km ≈ 4% różnicy długości) a w przedziale: płasko — im mniej, tym lepiej, górzysto — im więcej, tym lepiej, pagórki — blisko środka
        if (kn && P.terrain) {
          const m = up / (len / 1000), band = [null, [0, 5], [5, 10], [10, 1e9]][P.terrain];
          c.score += 0.1 * Math.max(0, band[0] - m, m - band[1]) + (P.terrain === 1 ? 0.05 * m : P.terrain === 2 ? 0.02 * Math.abs(m - 7.5) : -0.05 * Math.min(m, 40));
        }
        return c;
      };
      const dirs = q.dir == null ? [0, 45, 90, 135, 180, 225, 270, 315] : [q.dir - 25, q.dir, q.dir + 25];
      const r0 = L / 7.4;
      let cands = [], done = 0;
      const total = dirs.length + Math.min(4, dirs.length) * 5;
      dirs.forEach((b, i) => { const c = build(b, r0, i % 2 === 0); if (c) cands.push(c); if (onProgress) onProgress(++done, total); });
      cands.sort((x, y) => x.score - y.score);
      cands = cands.slice(0, 4).map(c => {
        let cur = c;
        // promień koła dobieram do dystansu: gdy mam próbę za krótką i za długą, celuję między nie; zostaje najlepsza
        let best = c, lo = null, hi = null;
        for (let it = 0; it < 5; it++) {
          if (onProgress) onProgress(Math.min(total, ++done), total);
          if (Math.abs(cur.dist - L) / L < 0.03) break;
          if (cur.dist < L) { if (!lo || cur.r > lo.r) lo = cur; } else if (!hi || cur.r < hi.r) hi = cur;
          let r = cur.r * Math.pow(L / cur.dist, 0.85);
          if (lo && hi && hi.r > lo.r) { if (hi.r - lo.r < 0.02 * lo.r) break; r = lo.r + (hi.r - lo.r) * Math.max(0.15, Math.min(0.85, (L - lo.dist) / (hi.dist - lo.dist))); }
          const n = build(cur.dir, r, cur.cw);
          if (!n) break;
          cur = n;
          if (n.score < best.score) best = n;
        }
        return best;
      });
      used.fill(0);
      cands.sort((x, y) => x.score - y.score);
      const close = cands.filter(c => Math.abs(c.dist - L) / L <= 0.1); // wyraźnie nietrafione długości odpadają, jeśli jest z czego wybierać
      return (close.length >= 2 ? close : cands).slice(0, q.n || 3);
    };

    // drogi dozwolone w profilu, których jeszcze nie przejechałem — do narysowania na mapie
    const unridden = (b, grp, max) => {
      prep();
      const bit = 1 << (grp || 0), out = new Float32Array((max || 120000) * 4);
      let k = 0, tot = 0, fresh = 0, more = false;
      for (let e = 0; e < nE; e++) {
        const w = eW[e];
        if (!wF[w] && !wB[w]) continue;
        const a = eA[e], c = eB[e], la = nLat[a], lo = nLon[a];
        if (la < b[0] || la > b[2] || lo < b[1] || lo > b[3]) continue;
        tot += eLen[e];
        if (eRid[e] & bit) continue;
        fresh += eLen[e];
        if (k + 4 > out.length) { more = true; continue; }
        out[k++] = la; out[k++] = lo; out[k++] = nLat[c]; out[k++] = nLon[c];
      }
      return { segs: out.slice(0, k), total: tot, fresh, more };
    };

    // „jak jeżdżę": kilometry przejechane i dostępne w okolicy, w podziale na klasę drogi i nawierzchnię
    const style = grp => {
      prep();
      const bit = 1 << (grp || 0), near = new Set();
      const ck = e => Math.floor((nLat[eA[e]] + 90) / 0.01) * GK + Math.floor((nLon[eA[e]] + 180) / 0.015);
      const usable = e => { const a = wAttr[eW[e]], c = a & 31; if (c === 0 || (a >>> 30) & 1) return false; return grp ? ((a >> 18) & 7) !== 3 : ((a >> 15) & 7) !== 3 && c !== 14 && !((c === 12 || c === 13) && !(((a >> 15) & 7) === 1 || ((a >> 15) & 7) === 2)); };
      for (let e = 0; e < nE; e++) if (eRid[e] & bit) near.add(ck(e));
      const rc = new Float64Array(17), ac = new Float64Array(17), rs = new Float64Array(11), as = new Float64Array(11);
      let rt = 0, at = 0;
      for (let e = 0; e < nE; e++) {
        if (!usable(e) || !near.has(ck(e))) continue;
        const a = wAttr[eW[e]], c = a & 31, s = shownSurf(a) & 15, l = eLen[e];
        ac[c] += l; as[s] += l; at += l;
        if (eRid[e] & bit) { rc[c] += l; rs[s] += l; rt += l; }
      }
      const mult = (r, a) => Array.from(r, (v, i) => {
        if (rt < 20000 || a[i] / at < 0.01) return 1; // za mało danych, żeby coś twierdzić
        const pref = (v / rt) / (a[i] / at);
        return Math.max(0.65, Math.min(2.5, Math.pow(Math.max(pref, 0.02), -0.5)));
      });
      return { ridden: rt, avail: at, rc: Array.from(rc), ac: Array.from(ac), rs: Array.from(rs), as: Array.from(as), mCls: mult(rc, ac), mSurf: mult(rs, as) };
    };

    // ── trasa z pliku GPX (Strava, Komoot, Garmin…): dopasowanie do dróg z mapy ──
    // Ślad dzielę na kawałki ~800 m (pętle i nawroty dalej, aż koniec kawałka nie leży tuż przy jego początku), a każdy kawałek
    // prowadzę A* po korytarzu wokół śladu: droga tym droższa, im dalej od niego (σ = 20 m). Kawałek, którego tak nie da się przejść
    // (droga spoza mapy, przełaj), zostaje linią z pliku. Kawałki łączę w odcinki po kilka km — ich końce to punkty trasy do edycji.
    const MATCH_SIG = 20, MATCH_R = 60, MATCH_CHUNK = 800;
    const match = (raw, o, onProgress) => {
      prep();
      o = o || {};
      const grp = o.grp || 0;
      // punkty co najmniej 5 m od siebie (zapis co sekundę nic nie wnosi), długość narastająco
      const P = [], cum = [];
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const la = +raw[i], lo = +raw[i + 1];
        if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) continue;
        const k = P.length;
        if (k) { const d = dist(P[k - 2], P[k - 1], la, lo); if (d < 5 && i + 2 < raw.length) continue; cum.push(cum[cum.length - 1] + d); } else cum.push(0);
        P.push(la, lo);
      }
      const n = P.length / 2;
      if (n < 2) return null;
      const total = cum[n - 1];
      // rzadkie punkty (sama lista miejsc po drodze, a nie przebieg): to punkty trasy, prowadzi zwykły profil;
      // przerzedzony zapis (punkt co kilkaset metrów) — dopasowanie z szerszym korytarzem, bo droga między punktami się wygina
      const gap = total / (n - 1), SIG = Math.max(MATCH_SIG, gap / 10), RR = Math.max(MATCH_R, gap / 4);
      if (gap > 1000) return { sparse: true, wps: Array.from({ length: n }, (_, k) => [P[2 * k], P[2 * k + 1]]), dist: total };
      const la = k => P[2 * k], lo = k => P[2 * k + 1];
      // klasa drogi przy dopasowaniu: rower woli jezdnię od chodnika obok, nikt nie jedzie autostradą
      const clsMul = c => c === 0 ? 0 : c === 14 ? (grp ? 1.5 : 3) : !grp && (c === 12 || c === 13) ? 1.3 : !grp && c === 11 ? 1.1 : 1;
      // punkt podziału: najbliższa droga (do 60 m), najlepiej w kierunku śladu
      const snaps = new Map();
      const snapAt = k => {
        if (snaps.has(k)) return snaps.get(k);
        const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1), cl = Math.cos(la(k) * RAD);
        const hx = (lo(b) - lo(a)) * cl, hy = la(b) - la(a), hl = Math.hypot(hx, hy);
        let best = null, bs = Infinity;
        eachEdgeNear(la(k), lo(k), RR, e => {
          const m = clsMul(wAttr[eW[e]] & 31);
          if (!m) return;
          const A = eA[e], B = eB[e];
          const ax = (nLon[A] - lo(k)) * cl, ay = nLat[A] - la(k), dx = (nLon[B] - nLon[A]) * cl, dy = nLat[B] - nLat[A], q = dx * dx + dy * dy;
          const t = q > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / q)) : 0, d = Math.hypot(ax + dx * t, ay + dy * t) * MPD;
          if (d > RR) return;
          const al = hl && q ? Math.abs(hx * dx + hy * dy) / (hl * Math.sqrt(q)) : 1;
          const sc = d + 15 * (1 - al) + 10 * (m - 1);
          if (sc < bs) { bs = sc; best = { e, t, d, lat: nLat[A] + (nLat[B] - nLat[A]) * t, lon: nLon[A] + (nLon[B] - nLon[A]) * t }; }
        });
        snaps.set(k, best);
        return best;
      };
      // odległość od śladu i…j w metrach (układ lokalny wokół punktu i)
      const corridor = (i, j) => {
        const cl = Math.cos(la(i) * RAD) * MPD, m = j - i, X = new Float64Array(m + 1), Y = new Float64Array(m + 1);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let k = 0; k <= m; k++) {
          X[k] = (lo(i + k) - lo(i)) * cl; Y[k] = (la(i + k) - la(i)) * MPD;
          x0 = Math.min(x0, X[k]); x1 = Math.max(x1, X[k]); y0 = Math.min(y0, Y[k]); y1 = Math.max(y1, Y[k]);
        }
        const dxy = (x, y) => {
          let b = Infinity;
          for (let k = 0; k < m; k++) {
            const dx = X[k + 1] - X[k], dy = Y[k + 1] - Y[k], q = dx * dx + dy * dy;
            const t = q > 0 ? Math.max(0, Math.min(1, ((x - X[k]) * dx + (y - Y[k]) * dy) / q)) : 0;
            const ex = X[k] + dx * t - x, ey = Y[k] + dy * t - y, d = ex * ex + ey * ey;
            if (d < b) b = d;
          }
          return Math.sqrt(m ? b : (x - X[0]) ** 2 + (y - Y[0]) ** 2);
        };
        const at = (lat, lon) => dxy((lon - lo(i)) * cl, (lat - la(i)) * MPD);
        const PAD = 400, out = (x, y) => x < x0 - PAD || x > x1 + PAD || y < y0 - PAD || y > y1 + PAD;
        const memo = new Map();
        const cost = e => {
          let c = memo.get(e);
          if (c !== undefined) return c;
          const A = eA[e], B = eB[e], m2 = clsMul(wAttr[eW[e]] & 31);
          const ax = (nLon[A] - lo(i)) * cl, ay = (nLat[A] - la(i)) * MPD, bx = (nLon[B] - lo(i)) * cl, by = (nLat[B] - la(i)) * MPD;
          if (!m2 || (out(ax, ay) && out(bx, by))) c = 0;
          else { const d = Math.max(dxy(ax, ay), dxy(bx, by), dxy((ax + bx) / 2, (ay + by) / 2)); c = (1 + (d / SIG) ** 2) * m2; }
          memo.set(e, c);
          return c;
        };
        return { at, cost };
      };
      // kawałek i…j po drogach; null, gdy droga odbiega od śladu (wtedy dzielę dalej albo zostawiam linię z pliku)
      const along = (i, j) => {
        const sa = snapAt(i), sb = snapAt(j);
        if (!sa || !sb) return null;
        const C = corridor(i, j), r = route(sa, sb, { cost: C.cost, turn: 0, grp, limit: 400000 });
        const L = cum[j] - cum[i];
        if (!r.ok || r.dist > 1.3 * L + 80) return null;
        // obie strony: droga blisko śladu i ślad blisko drogi
        for (let k = 0; k < r.pts.length; k += 2) if (C.at(r.pts[k], r.pts[k + 1]) > RR + 20) return null;
        const D = corridorOf(r.pts);
        for (let k = i + 1; k < j; k++) if (D(la(k), lo(k)) > RR + 20) return null;
        return r;
      };
      const corridorOf = pts => { // odległość punktu od łamanej pts (metry, przybliżenie lokalne)
        const lat0 = pts[0], cl = Math.cos(lat0 * RAD) * MPD, m = pts.length / 2;
        return (lat, lon) => {
          let b = Infinity;
          const x = (lon - pts[1]) * cl, y = (lat - lat0) * MPD;
          for (let k = 0; k + 1 < m; k++) {
            const X0 = (pts[2 * k + 1] - pts[1]) * cl, Y0 = (pts[2 * k] - lat0) * MPD, dx = (pts[2 * k + 3] - pts[1]) * cl - X0, dy = (pts[2 * k + 2] - lat0) * MPD - Y0, q = dx * dx + dy * dy;
            const t = q > 0 ? Math.max(0, Math.min(1, ((x - X0) * dx + (y - Y0) * dy) / q)) : 0, ex = X0 + dx * t - x, ey = Y0 + dy * t - y;
            b = Math.min(b, ex * ex + ey * ey);
          }
          return Math.sqrt(m > 1 ? b : (x * x + y * y));
        };
      };
      // linia z pliku: punkty pliku; styk z kawałkiem po drogach — w punkcie tej drogi
      const fileLeg = Q => {
        let d = 0;
        for (let k = 0; k + 3 < Q.length; k += 2) d += dist(Q[k], Q[k + 1], Q[k + 2], Q[k + 3]);
        const m = Q.length / 2 - 1;
        return { ok: true, free: true, pts: Float64Array.from(Q), cls: new Uint8Array(m).fill(16), surf: new Uint8Array(m), edges: new Int32Array(0), dist: d, fresh: 0, a: [Q[0], Q[1]], b: [Q[Q.length - 2], Q[Q.length - 1]] };
      };
      const chunks = [];
      const pushRoad = r => { const last = chunks[chunks.length - 1]; if (last && last.free) chunks[chunks.length - 1] = fileLeg(Array.from(last.pts).concat(r.a)); chunks.push(r); };
      const pushFile = (i, j) => {
        const last = chunks[chunks.length - 1], Q = last && last.free ? Array.from(last.pts) : last ? last.b.slice() : [la(i), lo(i)];
        for (let k = i + 1; k <= j; k++) Q.push(la(k), lo(k));
        if (last && last.free) chunks[chunks.length - 1] = fileLeg(Q); else chunks.push(fileLeg(Q));
      };
      // podział: pętla albo nawrót (koniec blisko początku) → w punkcie najdalszym od początku
      const cuts = [0];
      for (let k = 1; k < n - 1; k++) if (cum[k] - cum[cuts[cuts.length - 1]] >= MATCH_CHUNK && cum[n - 1] - cum[k] >= 200) cuts.push(k);
      cuts.push(n - 1);
      const pieces = [];
      const split = (i, j) => {
        const L = cum[j] - cum[i];
        if (L > 150 && j - i >= 2 && dist(la(i), lo(i), la(j), lo(j)) < 0.6 * L) {
          let far = -1, fd = -1;
          for (let k = i + 1; k < j; k++) { const d = dist(la(i), lo(i), la(k), lo(k)); if (d > fd) { fd = d; far = k; } }
          if (far > i && far < j) { split(i, far); split(far, j); return; }
        }
        pieces.push([i, j]);
      };
      for (let c = 0; c + 1 < cuts.length; c++) split(cuts[c], cuts[c + 1]);
      // każdy kawałek: po drogach, a gdy się nie da — połówkami (do ~200 m), na końcu linia z pliku
      const solve = (i, j, depth) => {
        const r = along(i, j);
        if (r) { pushRoad(r); return; }
        if (depth < 4 && j - i >= 2 && cum[j] - cum[i] > 200) {
          const half = (cum[i] + cum[j]) / 2;
          let k = i + 1;
          while (k < j - 1 && cum[k] < half) k++;
          solve(i, k, depth + 1); solve(k, j, depth + 1); return;
        }
        pushFile(i, j);
      };
      pieces.forEach(([i, j], q) => { solve(i, j, 0); if (onProgress && q % 10 === 9) onProgress(q + 1, pieces.length); });
      // krótkie (< 200 m) kawałki po drogach wśród linii z pliku też jako linia z pliku — bez gąszczu punktów w terenie
      for (let k = 0; k < chunks.length; k++) {
        const c = chunks[k];
        if (!c.free && c.dist < 200 && ((chunks[k - 1] && chunks[k - 1].free) || (chunks[k + 1] && chunks[k + 1].free))) chunks[k] = fileLeg(Array.from(c.pts));
      }
      // odcinki po kilka km (punkty trasy na ich końcach); po drogach i z pliku osobno
      const T = Math.min(8000, Math.max(1500, total / 30)), legs = [];
      let cur = null;
      const cat = (A, B, T2) => { const o2 = new T2(A.length + B.length); o2.set(A); o2.set(B, A.length); return o2; };
      for (const c of chunks) {
        if (cur && !cur.free === !c.free && cur.dist < T) {
          cur.pts = cat(cur.pts, c.pts.subarray(2), Float64Array);
          cur.cls = cat(cur.cls, c.cls, Uint8Array); cur.surf = cat(cur.surf, c.surf, Uint8Array); cur.edges = cat(cur.edges, c.edges, Int32Array);
          cur.dist += c.dist; cur.fresh += c.fresh; cur.b = c.b;
        } else {
          cur = { ok: true, free: !!c.free, gpx: true, pts: c.pts, cls: c.cls, surf: c.surf, edges: c.edges, dist: c.dist, fresh: c.fresh, a: c.a, b: c.b };
          legs.push(cur);
        }
      }
      const wps = [legs[0].a].concat(legs.map(l => l.b));
      let onRoads = 0;
      for (const l of legs) if (!l.free) onRoads += l.dist;
      return { wps, legs, dist: total, onRoads };
    };

    return { addCompact, setProfile, eleTodo, setEle, climbOf, setBlocked, wayInfo, setTracks, snap, route, routeMany, setUsed, loop, unridden, style, prep, match,
      stats: () => ({ nodes: nN, edges: nE, ways: nW, visited: [visited[0].size, visited[1].size] }) };
  };

  // ── kafle danych (z = 11, ok. 12 × 12 km) ──
  const TZ = 11;
  const tileX = (lon, z = TZ) => Math.floor((lon + 180) / 360 * (1 << z));
  const tileY = (lat, z = TZ) => { const s = Math.sin(lat * RAD); return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * (1 << z)); };
  const tileBox = (x, y, z = TZ) => {
    const n = 1 << z, la = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / n))) / RAD;
    return [la(y + 1), x / n * 360 - 180, la(y), (x + 1) / n * 360 - 180]; // S, W, N, E
  };
  const tilesFor = (b, z = TZ) => { const out = []; for (let x = tileX(b[1], z); x <= tileX(b[3], z); x++) for (let y = tileY(b[2], z); y <= tileY(b[0], z); y++) out.push([x, y]); return out; };
  // zapytania Overpass: R = sieć dla roweru, P = dodatek dla pieszych i MTB (chodniki, ścieżki, schody)
  const overpassQuery = (layer, b) => {
    const head = `[out:json][timeout:90][bbox:${b[0].toFixed(5)},${b[1].toFixed(5)},${b[2].toFixed(5)},${b[3].toFixed(5)}];`;
    const body = layer === 'P'
      ? 'way[highway~"^(footway|path|pedestrian|steps|bridleway)$"][bicycle!~"^(yes|designated|permissive)$"];'
      : '(way[highway~"^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|busway|cycleway|track)(_link)?$"];' +
        'way[highway=service][service!~"^(parking_aisle|driveway|drive-through|emergency_access)$"];' +
        'way[highway~"^(footway|path|pedestrian|bridleway)$"][bicycle~"^(yes|designated|permissive)$"];);';
    return head + body + 'out body qt;>;out skel qt;';
  };
  // warstwa „główne drogi" (M, kafle z = 9, ok. 48 km) do długich tras szosowych: krajowe … gminne, drogi rowerowe
  // i drogi polne z asfaltem / betonem. Bez osiedlówek, dojazdówek i gruntówek — te są tylko w kaflach R przy punktach trasy.
  const MZ = 9;
  const isMain = a => { const c = a & 31, sf = (a >> 5) & 15; return (c >= 1 && c <= 5) || c === 10 || (c === 9 && (sf === 1 || sf === 2)); };
  // to samo co overpassQuery, dla gotowych danych: do której warstwy trafia droga ('R', 'P' albo null)
  const R_HW = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|busway|cycleway|track)(_link)?$/;
  const layerOf = t => {
    const hw = t.highway, bike = /^(yes|designated|permissive)$/.test(t.bicycle || '');
    if (!hw) return null;
    if (R_HW.test(hw)) return 'R';
    if (hw === 'service') return /^(parking_aisle|driveway|drive-through|emergency_access)$/.test(t.service || '') ? null : 'R';
    if (/^(footway|path|pedestrian|bridleway)$/.test(hw)) return bike ? 'R' : 'P';
    return hw === 'steps' && !bike ? 'P' : null;
  };

  // ── zwarty zapis kafla (gotowe dane z repozytorium): węzły i drogi posortowane po id, różnice jako varinty ──
  // Liczby do ~2^53 (id węzłów OSM przekraczają 2^32), więc bez operatorów bitowych.
  const MAGIC = [84, 82, 66, 1]; // "TRB" + wersja 1

  // Odchudzenie kafla przed zapisem: punkt, którego używa tylko jedna droga i który leży w kaflu, nie może być
  // skrzyżowaniem z drogą z innego kafla (taka droga też dotyka kafla, więc byłaby tu) — nie potrzebuje numeru (id 0).
  // Takie punkty leżące prawie na prostej (≤ tol m) wypadają.
  // keep: dodatkowe id do zachowania (skrzyżowania z drogami spoza tego kafla — dla warstwy M)
  const thinCompact = (c, box, tol = 1.5, keep = null) => {
    const nn = c.ids.length, nw = c.wid.length, refs = new Uint16Array(nn);
    for (let w = 0; w < nw; w++) for (let r = c.wstart[w]; r < c.wstart[w + 1]; r++) if (refs[c.wrefs[r]] < 65535) refs[c.wrefs[r]]++;
    const inside = i => c.lat[i] > box[0] && c.lat[i] < box[2] && c.lon[i] > box[1] && c.lon[i] < box[3];
    const keepId = i => refs[i] > 1 || !inside(i) || (keep !== null && keep.has(c.ids[i]));
    const off = (i, a, b) => { // odległość punktu i od odcinka a–b w metrach
      const k = Math.cos(c.lat[i] * RAD) * MPD;
      const ax = c.lon[a] * k, ay = c.lat[a] * MPD, bx = c.lon[b] * k - ax, by = c.lat[b] * MPD - ay, px = c.lon[i] * k - ax, py = c.lat[i] * MPD - ay;
      const l = bx * bx + by * by, t = l ? Math.max(0, Math.min(1, (px * bx + py * by) / l)) : 0;
      return Math.hypot(px - t * bx, py - t * by);
    };
    const wrefs = [], wstart = [0], used = new Uint8Array(nn);
    for (let w = 0; w < nw; w++) {
      const s = c.wstart[w], e = c.wstart[w + 1], keep = new Uint8Array(e - s);
      keep[0] = keep[e - s - 1] = 1;
      for (let r = s; r < e; r++) if (keepId(c.wrefs[r])) keep[r - s] = 1;
      // Douglas–Peucker między kolejnymi punktami stałymi
      const dp = (a, b) => {
        let m = -1, md = tol;
        for (let r = a + 1; r < b; r++) { const d = off(c.wrefs[s + r], c.wrefs[s + a], c.wrefs[s + b]); if (d > md) { md = d; m = r; } }
        if (m >= 0) { keep[m] = 1; dp(a, m); dp(m, b); }
      };
      let a = 0;
      for (let r = 1; r < e - s; r++) if (keep[r]) { if (r > a + 1) dp(a, r); a = r; }
      for (let r = s; r < e; r++) if (keep[r - s]) { wrefs.push(c.wrefs[r]); used[c.wrefs[r]] = 1; }
      wstart.push(wrefs.length);
    }
    const map = new Int32Array(nn).fill(-1), ids = [], lat = [], lon = [];
    for (let i = 0; i < nn; i++) if (used[i]) { map[i] = ids.length; ids.push(keepId(i) ? c.ids[i] : 0); lat.push(c.lat[i]); lon.push(c.lon[i]); }
    return { ids: Float64Array.from(ids), lat: Float64Array.from(lat), lon: Float64Array.from(lon), wid: Float64Array.from(c.wid), wattr: Int32Array.from(c.wattr),
      wstart: Uint32Array.from(wstart), wrefs: Uint32Array.from(wrefs, i => map[i]) };
  };
  const encodeCompact = c => {
    let buf = new Uint8Array(1 << 16), n = 0;
    const room = k => { if (n + k > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, n + k)); b.set(buf); buf = b; } };
    const uv = v => { room(10); while (v >= 128) { buf[n++] = (v % 128) + 128; v = Math.floor(v / 128); } buf[n++] = v; };
    const sv = v => uv(v >= 0 ? v * 2 : -v * 2 - 1);
    const nn = c.ids.length, nw = c.wid.length, nr = c.wrefs.length;
    // drogi po id, węzły w kolejności pierwszego wystąpienia na drogach — sąsiednie węzły leżą obok siebie,
    // więc różnice współrzędnych i numerów są małe; węzły bez drogi na końcu
    const wOrd = Array.from({ length: nw }, (_, i) => i).sort((a, b) => c.wid[a] - c.wid[b]);
    const nNew = new Int32Array(nn).fill(-1), nOrd = [];
    for (const o of wOrd) for (let r = c.wstart[o]; r < c.wstart[o + 1]; r++) { const k = c.wrefs[r]; if (nNew[k] < 0) { nNew[k] = nOrd.length; nOrd.push(k); } }
    room(4); MAGIC.forEach(b => { buf[n++] = b; });
    uv(nOrd.length); uv(nw); uv(nr);
    // id 0 = punkt geometrii tylko tej jednej drogi (zob. thinCompact): zapisany jednym bajtem
    let p = 0; for (const o of nOrd) { if (!c.ids[o]) uv(0); else { const d = c.ids[o] - p; uv((d >= 0 ? d * 2 : -d * 2 - 1) + 1); p = c.ids[o]; } }
    p = 0; for (const o of nOrd) { const q = Math.round(c.lat[o] * 1e6); sv(q - p); p = q; }
    p = 0; for (const o of nOrd) { const q = Math.round(c.lon[o] * 1e6); sv(q - p); p = q; }
    p = 0; for (const o of wOrd) { uv(c.wid[o] - p); p = c.wid[o]; }
    for (const o of wOrd) uv(c.wattr[o]);
    for (const o of wOrd) uv(c.wstart[o + 1] - c.wstart[o]);
    p = -1; for (const o of wOrd) for (let r = c.wstart[o]; r < c.wstart[o + 1]; r++) { const q = nNew[c.wrefs[r]]; sv(q - p - 1); p = q; }
    return buf.slice(0, n);
  };
  const decodeCompact = bytes => {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let n = 4;
    for (let i = 0; i < 4; i++) if (b[i] !== MAGIC[i]) throw new Error('nieznany format kafla');
    const uv = () => { let v = 0, m = 1, x; do { x = b[n++]; v += (x & 127) * m; m *= 128; } while (x >= 128); return v; };
    const sv = () => { const z = uv(); return z % 2 ? -(z + 1) / 2 : z / 2; };
    const nn = uv(), nw = uv(), nr = uv();
    const ids = new Float64Array(nn), lat = new Float64Array(nn), lon = new Float64Array(nn);
    let p = 0; for (let i = 0; i < nn; i++) { const z = uv(); if (z) { p += (z - 1) % 2 ? -z / 2 : (z - 1) / 2; ids[i] = p; } }
    p = 0; for (let i = 0; i < nn; i++) lat[i] = (p += sv()) / 1e6;
    p = 0; for (let i = 0; i < nn; i++) lon[i] = (p += sv()) / 1e6;
    const wid = new Float64Array(nw), wattr = new Int32Array(nw), wstart = new Uint32Array(nw + 1), wrefs = new Uint32Array(nr);
    p = 0; for (let i = 0; i < nw; i++) wid[i] = p += uv();
    for (let i = 0; i < nw; i++) wattr[i] = uv();
    for (let i = 0; i < nw; i++) wstart[i + 1] = wstart[i] + uv();
    p = -1; for (let r = 0; r < nr; r++) wrefs[r] = p += sv() + 1;
    if (n !== b.length || wstart[nw] !== nr) throw new Error('uszkodzony kafel');
    return { ids, lat, lon, wid, wattr, wstart, wrefs };
  };

  // ── kafel wysokości Terrarium (PNG 256×256, RGB) → wysokości w m: R·256 + G + B/256 − 32768 ──
  // Dekoduję PNG sam, bez canvasa: przeglądarki z ochroną przed odciskiem palca (np. Brave) celowo zmieniają
  // piksele odczytane z canvasa o ±1, a ±1 w kanale R to ±256 m — pojedyncze „piki" na profilu.
  const decodeTerrarium = async bytes => {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    if (dv.getUint32(0) !== 0x89504e47) throw new Error('to nie PNG');
    let w = 0, hgt = 0, depth = 0, type = 0, inter = 0;
    const idat = [];
    for (let i = 8; i + 8 <= u.length;) {
      const len = dv.getUint32(i), t = String.fromCharCode(u[i + 4], u[i + 5], u[i + 6], u[i + 7]);
      if (t === 'IHDR') { w = dv.getUint32(i + 8); hgt = dv.getUint32(i + 12); depth = u[i + 16]; type = u[i + 17]; inter = u[i + 20]; }
      else if (t === 'IDAT') idat.push(u.subarray(i + 8, i + 8 + len));
      else if (t === 'IEND') break;
      i += 12 + len;
    }
    if (depth !== 8 || (type !== 2 && type !== 6) || inter) throw new Error('nieobsługiwany PNG');
    const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const bpp = type === 6 ? 4 : 3, stride = w * bpp, px = new Uint8Array(stride * hgt);
    if (raw.length < (stride + 1) * hgt) throw new Error('ucięty PNG');
    for (let y = 0; y < hgt; y++) {
      const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, o = y * stride;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0;
        let v = raw[src + x];
        if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        px[o + x] = v;
      }
    }
    const out = new Float32Array(w * hgt);
    for (let i = 0; i < w * hgt; i++) out[i] = px[i * bpp] * 256 + px[i * bpp + 1] + px[i * bpp + 2] / 256 - 32768;
    return out;
  };

  // ── plik z trasą z innej strony: GPX — przebieg (trk), a gdy go nie ma — trasa (rte); TCX (Garmin, Strava); KML (Google, Mapy.cz);
  // nazwa i rodzaj (rower / bieg), jeśli plik je podaje ──
  const parseRouteGpx = text => {
    text = String(text || '');
    const T = '<(?:[\\w-]+:)?';
    const pick = tag => {
      const re = new RegExp(T + tag + '\\b([^>]*)>', 'g'), out = [];
      let m;
      while ((m = re.exec(text))) {
        const la = /\blat\s*=\s*["']\s*([-+\d.eE]+)/.exec(m[1]), lo = /\blon\s*=\s*["']\s*([-+\d.eE]+)/.exec(m[1]);
        if (la && lo && isFinite(+la[1]) && isFinite(+lo[1]) && (+la[1] || +lo[1])) out.push(+la[1], +lo[1]);
      }
      return out;
    };
    let pts = pick('trkpt'), head = new RegExp(T + 'trk\\b[\\s\\S]*?' + T + 'trkseg\\b').exec(text);
    if (pts.length < 4) { pts = pick('rtept'); head = new RegExp(T + 'rte\\b[\\s\\S]*?' + T + 'rtept\\b').exec(text); }
    const num = v => +v, ok = (la, lo) => isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la || lo);
    if (pts.length < 4 && /<(?:[\w-]+:)?LatitudeDegrees>/.test(text)) { // TCX: <Position><LatitudeDegrees>…<LongitudeDegrees>…
      pts = [];
      const re = /<(?:[\w-]+:)?LatitudeDegrees>\s*([-+\d.eE]+)\s*<\/(?:[\w-]+:)?LatitudeDegrees>\s*<(?:[\w-]+:)?LongitudeDegrees>\s*([-+\d.eE]+)/g;
      let m;
      while ((m = re.exec(text))) if (ok(num(m[1]), num(m[2]))) pts.push(num(m[1]), num(m[2]));
      head = new RegExp(T + '(?:Course|Activity)\\b[\\s\\S]*?' + T + '(?:Track|Lap)\\b').exec(text);
      if (head) head[0] = head[0].replace(/<(?:[\w-]+:)?Name>/, '<name>').replace(/<\/(?:[\w-]+:)?Name>/, '</name>') + (/Sport\s*=\s*"Running"/.test(head[0]) ? '<type>running</type>' : /Sport\s*=\s*"Biking"/.test(head[0]) ? '<type>cycling</type>' : '');
    }
    if (pts.length < 4 && /<(?:[\w-]+:)?(coordinates|coord)>/.test(text)) { // KML: <LineString><coordinates>lon,lat[,h] …  albo gx:Track
      pts = [];
      const re = /<(?:[\w-]+:)?LineString\b[\s\S]*?<(?:[\w-]+:)?coordinates>([\s\S]*?)<\/(?:[\w-]+:)?coordinates>/g;
      let m;
      while ((m = re.exec(text))) for (const c of m[1].trim().split(/\s+/)) { const v = c.split(','); if (ok(num(v[1]), num(v[0]))) pts.push(num(v[1]), num(v[0])); }
      if (pts.length < 4) { const g = /<gx:coord>\s*([-+\d.eE]+)\s+([-+\d.eE]+)/g; while ((m = g.exec(text))) if (ok(num(m[2]), num(m[1]))) pts.push(num(m[2]), num(m[1])); }
      head = /<(?:[\w-]+:)?(?:Document|Placemark)\b[\s\S]*?<(?:[\w-]+:)?name>[\s\S]*?<\/(?:[\w-]+:)?name>/.exec(text);
    }
    const unxml = v => v.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&(#x?[\da-f]+|amp|lt|gt|quot|apos);/gi, (m, c) =>
      c[0] === '#' ? String.fromCodePoint(parseInt(c[1] === 'x' || c[1] === 'X' ? c.slice(2) : c.slice(1), c[1] === 'x' || c[1] === 'X' ? 16 : 10)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[c.toLowerCase()]).trim();
    const tagIn = (src, tag) => { const m = src && new RegExp(T + tag + '>([\\s\\S]*?)<\\/(?:[\\w-]+:)?' + tag + '>').exec(src); return m ? unxml(m[1]) : ''; };
    const meta = (new RegExp(T + 'metadata\\b[\\s\\S]*?<\\/(?:[\\w-]+:)?metadata>').exec(text) || [''])[0];
    const name = (tagIn(head && head[0], 'name') || tagIn(meta, 'name')).slice(0, 120);
    const type = tagIn(head && head[0], 'type');
    const mode = /run|walk|hik|foot|bieg|marsz|^9$/i.test(type) ? 'run' : /cycl|bik|ride|rower|gravel|mtb|^1$/i.test(type) ? 'bike' : null;
    return { pts, name, mode };
  };

  const TR = { dist, move, decodeTerrarium, parseRouteGpx, CLS, CLS_PL, SURF_PL, pack, baseFactor, shownSurf, parseOverpass, createGraph, vkey, TZ, tileBox, tilesFor, tileX, tileY, overpassQuery, layerOf, MZ, isMain, thinCompact, encodeCompact, decodeCompact, MPD, RAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = TR; else root.TR = TR;
})(typeof self !== 'undefined' ? self : this);
