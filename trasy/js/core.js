// Ironroad · Trasy — silnik: graf dróg z OpenStreetMap, profile (szosa / MTB / bieg), A*, pętle, zygzaki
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
  // 0 nieznana · 1 asfalt · 2 beton / utwardzona · 3 kostka · 4 bruk / płyty · 5 szuter ubity · 6 żwir · 7 grunt · 8 piasek · 9 trawa · 10 drewno / metal
  const SURF_PL = ['nieznana', 'asfalt', 'beton', 'kostka', 'bruk / płyty', 'szuter', 'żwir', 'grunt', 'piasek', 'trawa', 'drewno / metal'];
  const SURF_OF = { asphalt: 1, chipseal: 1, concrete: 2, paved: 2, tartan: 2, rubber: 2, paving_stones: 3, 'paving_stones:lanes': 3, bricks: 3, brick: 3,
    sett: 4, cobblestone: 4, unhewn_cobblestone: 4, 'cobblestone:flattened': 4, 'concrete:plates': 4, 'concrete:lanes': 4, grass_paver: 4,
    compacted: 5, fine_gravel: 5, gravel: 6, pebblestone: 6, rock: 6, unpaved: 7, ground: 7, dirt: 7, earth: 7, mud: 7, sand: 8, grass: 9, wood: 10, metal: 10, metal_grid: 10 };

  // ── tagi OSM → 31 bitów ──
  //  0-4 klasa · 5-8 nawierzchnia · 9-11 tracktype · 12-13 jednokierunkowa (1 zgodnie, 2 przeciwnie) · 14 rower pod prąd
  //  15-17 rower (1 wolno, 2 wyznaczona, 3 zakaz, 4 prowadzić, 5 obok jest droga rowerowa) · 18-20 pieszo (1 wolno, 2 wyznaczona, 3 zakaz, 4 obok chodnik)
  //  22-23 równość (1 dobra, 2 średnia, 3 zła) · 24 pas / droga rowerowa przy jezdni · 25 chodnik przy jezdni · 26-27 prędkość (1 ≤30, 2 ≤50, 3 więcej) · 30 droga ekspresowa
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
  // P = { mode: 'road' | 'mtb' | 'run', hard: tylko asfalt / twarde, traffic: 0…1, mCls, mSurf: osobiste mnożniki („po mojemu") }
  // MTB — wg nawierzchni: 0 nieznana · 1 asfalt · 2 beton · 3 kostka · 4 bruk · 5 szuter ubity · 6 żwir · 7 grunt · 8 piasek · 9 trawa · 10 drewno
  const SURF_MTB = [1.2, 2.1, 1.9, 2.3, 2.4, 1, 1, 1, 2.2, 1.15, 1.3];
  // droga polna bez tagu nawierzchni — wg tracktype (0 brak, 1 utwardzona … 5 miękka)
  const TRACK_MTB = [1.05, 1.7, 1.05, 1, 1, 1.2];
  const baseFactor = (a, P) => {
    const cls = a & 31, surf = (a >> 5) & 15, tt = (a >> 9) & 7, bike = (a >> 15) & 7, foot = (a >> 18) & 7, smooth = (a >> 22) & 3,
      infra = (a >> 24) & 1, sidew = (a >> 25) & 1, ms = (a >> 26) & 3, motorroad = (a >>> 30) & 1, t = P.traffic;
    if (cls === 0 || motorroad) return 0;
    let f, s;
    if (P.mode === 'run') {
      if (foot === 3 && cls !== 10) return 0;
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
      if (foot === 4) f *= 2;
      if (surf >= 5 && surf <= 9) s = P.hard ? (surf === 8 ? 4 : 2.5) : (surf === 8 ? 1.6 : surf === 9 ? 1.2 : 1);
      else if (surf === 0 && P.hard && (cls === 9 || cls === 11)) s = 1.6;
      else s = surf === 4 ? 1.15 : 1;
    } else {
      if (bike === 3 || cls === 14) return 0;
      const okBike = bike === 1 || bike === 2;
      // chodnik, deptak, droga konna — tylko z rowerem; w MTB też gruntowy chodnik (ścieżka w lesie) i droga konna
      if ((cls === 12 || cls === 13 || cls === 15) && !okBike && !(P.mode === 'mtb' && (cls === 15 || (cls === 12 && surf >= 5 && surf <= 9)))) return 0;
      if (P.mode === 'mtb') {
        // MTB: drogi leśne i polne, szutry, ścieżki; asfalt i kostka tylko jako łączniki (koszt ~2–3× wyższy)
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
        if (surf) s = SURF_MTB[surf];
        else if (cls <= 4) s = SURF_MTB[1]; // drogi publiczne bez tagu: w praktyce asfalt
        else if (cls === 9) s = TRACK_MTB[tt];
        else if (cls === 11 || cls === 15) s = 1.1; // ścieżka bez tagu: zwykle ziemna
        else if (cls === 5) s = 1.6; else if (cls === 8) s = 1.5; else if (cls === 16) s = 1.3;
        else s = 1.9; // osiedlowe, rowerowe, chodniki bez tagu — prawie zawsze utwardzone
        if (bike === 4) f *= 3; else if (bike === 5) f *= 1.3;
      } else {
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
        if (bike === 4) f *= 5; else if (bike === 5) f *= 1.8;
        if (surf === 0) {
          // brak tagu: drogi publiczne od powiatowej w górę są w praktyce asfaltowe, im niżej, tym mniej pewne
          if (cls <= 4) s = 1;
          else if (cls === 5) s = 1.15;
          else if (cls === 6 || cls === 7) s = 1.25;
          else if (cls === 8) s = 1.5;
          else if (cls === 10 || cls === 16) s = 1.3;
          else if (cls === 9) s = tt === 1 ? 1.6 : P.hard ? 0 : tt === 2 ? 3 : tt === 0 ? 4 : 0;
          else s = P.hard ? 3 : 2;
        } else if (surf === 1) s = 1;
        else if (surf === 2) s = 1.05;
        else if (surf === 3) s = P.hard ? 6 : 1.6;
        else if (surf === 4) s = P.hard ? 10 : 3;
        else if (surf === 10) s = 1.5;
        else if (P.hard) return 0;
        else s = surf === 5 ? 2.5 : surf === 6 ? 4.5 : surf === 7 ? 5 : 0;
        if (smooth === 3) s *= 1.6; else if (smooth === 2) s *= 1.1;
      }
    }
    if (!s) return 0;
    f *= s;
    if (P.mCls) f *= P.mCls[cls] || 1;
    if (P.mSurf) f *= P.mSurf[surf] || 1;
    return f;
  };
  // czy w tym trybie wolno jechać / biec pod prąd jednokierunkowej
  const directed = (a, P) => {
    const ow = (a >> 12) & 3;
    if (!ow || P.mode === 'run' || (a >> 14) & 1) return 0;
    const cls = a & 31;
    return cls >= 11 && cls !== 16 ? 0 : ow;
  };
  // nawierzchnia pokazywana użytkownikowi: +16 = „przyjęta", gdy tagu nie ma, a klasa drogi mówi swoje
  const shownSurf = a => {
    const cls = a & 31, surf = (a >> 5) & 15, tt = (a >> 9) & 7;
    if (surf) return surf;
    if (cls <= 4) return 1 | 16;
    if (cls === 9) return tt === 1 ? (2 | 16) : tt === 2 ? (5 | 16) : tt >= 3 ? (7 | 16) : 0;
    return 0;
  };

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
    let wAttr = new Int32Array(1 << 14), wF = new Float32Array(1 << 14), wB = new Float32Array(1 << 14);
    let adjOff = new Uint32Array(1), adjE = new Int32Array(0);
    let g = new Float64Array(0), prev = new Int32Array(0), seen = new Uint32Array(0), closed = new Uint32Array(0), stamp = 0;
    let comp = new Int32Array(0), csize = new Int32Array(0), mark = new Uint32Array(0), markStamp = 0;
    const grid = new Map();
    let gridDone = 0, ridDone = 0, factDone = 0, dirty = true;
    let P = { mode: 'road', hard: true, traffic: 0.5, mCls: null, mSurf: null }, minF = 1;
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
      for (let w = 0; w < c.wid.length; w++) {
        if (waySeen.has(c.wid[w])) continue;
        waySeen.add(c.wid[w]);
        const wi = nW++;
        wAttr = cap(wAttr, nW); wAttr[wi] = c.wattr[w]; wOsm = cap(wOsm, nW); wOsm[wi] = c.wid[w];
        let a = node(c.wrefs[c.wstart[w]]);
        for (let r = c.wstart[w] + 1; r < c.wstart[w + 1]; r++) {
          const b = node(c.wrefs[r]);
          if (a === b) continue;
          const e = nE++;
          eA = cap(eA, nE); eB = cap(eB, nE); eW = cap(eW, nE); eLen = cap(eLen, nE);
          eA[e] = a; eB[e] = b; eW[e] = wi; eLen[e] = Math.max(0.1, dist(nLat[a], nLon[a], nLat[b], nLon[b]));
          a = b;
        }
      }
      dirty = true;
    };

    const applyProfile = from => {
      wF = cap(wF, nW); wB = cap(wB, nW);
      if (!from) minF = 1;
      for (let w = from; w < nW; w++) {
        const a = wAttr[w], f = blocked.has(wOsm[w]) ? 0 : baseFactor(a, P), d = f ? directed(a, P) : 0;
        wF[w] = d === 2 ? 0 : f; wB[w] = d === 1 ? 0 : f;
        if (f && f < minF) minF = f;
      }
      factDone = nW;
    };
    const setBlocked = ids => { blocked = new Set(ids); applyProfile(0); dirty = true; };
    // co to za droga pod krawędzią e (do okienka po kliknięciu w trasę)
    const wayInfo = e => { if (!(e >= 0 && e < nE)) return null; const w = eW[e], a = wAttr[w]; return { id: wOsm[w], cls: a & 31, surf: shownSurf(a), blocked: blocked.has(wOsm[w]) }; };
    const setProfile = p => { const t = P.terrain; P = Object.assign({ mode: 'road', hard: true, traffic: 0.5, mCls: null, mSurf: null, terrain: 0 }, p); if (P.terrain !== t) tDirty = true; applyProfile(0); dirty = true; };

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

    // A* między dwoma punktami na krawędziach. o = { nov: −1…1 (znane ↔ nowe), grp: 0 rower | 1 pieszo, rep: kara za powtórkę (0 = brak) }
    const route = (A, B, o) => {
      prep();
      o = o || {};
      const grp = o.grp || 0, bit = 1 << grp, nov = o.nov || 0, rep = o.rep || 0;
      const mRid = nov > 0 ? 1 + 2.5 * nov : 1, mNew = nov < 0 ? 1 - 1.5 * nov : 1;
      const sa = A.e !== undefined ? A : snap(A.lat, A.lon, -1);
      if (!sa) return { ok: false, why: 'start' };
      const sb = B.e !== undefined ? B : snap(B.lat, B.lon, find(eA[sa.e]));
      if (!sb) return { ok: false, why: 'end' };
      const mult = (e, dir) => { const w = eW[e], f = dir ? wB[w] : wF[w]; return f ? f * eT[e] * (eRid[e] & bit ? mRid : mNew) * (1 + rep * used[e]) : 0; };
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
        const gu = g[u];
        if (u === c && gu + tailC < best) { best = gu + tailC; bestEnd = c; }
        if (u === d && gu + tailD < best) { best = gu + tailD; bestEnd = d; }
        for (let i = adjOff[u], end = adjOff[u + 1]; i < end; i++) {
          const ad = adjE[i], e = ad >> 1, dir = ad & 1, w = eW[e], f = dir ? wB[w] : wF[w];
          if (!f) continue;
          const v = dir ? eA[e] : eB[e];
          if (closed[v] === stamp) continue;
          const ng = gu + eLen[e] * f * eT[e] * (eRid[e] & bit ? mRid : mNew) * (1 + rep * used[e]);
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

    // kolejne odcinki przez punkty; każdy następny zna drogi użyte przez poprzednie (bez powtórek)
    const routeMany = (wps, o, keep) => {
      if (!keep) setUsed(o.avoid);
      const legs = [];
      for (let i = 0; i + 1 < wps.length; i++) {
        const r = route({ lat: wps[i][0], lon: wps[i][1] }, { lat: wps[i + 1][0], lon: wps[i + 1][1] }, o);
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
        trimPockets(wps, legs);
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

    // zygzak: znajdź równoległe ulice w obszarze i przejdź je wężykiem. Zwraca punkty; trasę liczy routeMany.
    const zigzag = q => {
      prep();
      const poly = q.poly, n = poly.length;
      let lat0 = 0, lon0 = 0, s = 90, w = 180, nn = -90, ee = -180;
      for (const p of poly) { lat0 += p[0] / n; lon0 += p[1] / n; s = Math.min(s, p[0]); nn = Math.max(nn, p[0]); w = Math.min(w, p[1]); ee = Math.max(ee, p[1]); }
      const cosl = Math.cos(lat0 * RAD), X = lon => (lon - lon0) * cosl * MPD, Y = lat => (lat - lat0) * MPD;
      const inside = (lat, lon) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) { const a = poly[i], b = poly[j]; if ((a[0] > lat) !== (b[0] > lat) && lon < (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
      const E = [];
      eachEdgeNear(lat0, lon0, Math.max(dist(s, w, nn, w), dist(s, w, s, ee)) * 0.75 + 300, e => {
        const wy = eW[e], f = Math.max(wF[wy], wB[wy]);
        if (!f || f > 3) return;
        const a = eA[e], b = eB[e];
        if (!inside((nLat[a] + nLat[b]) / 2, (nLon[a] + nLon[b]) / 2)) return;
        const x1 = X(nLon[a]), y1 = Y(nLat[a]), x2 = X(nLon[b]), y2 = Y(nLat[b]);
        let phi = Math.atan2(y2 - y1, x2 - x1); if (phi < 0) phi += Math.PI; if (phi >= Math.PI) phi -= Math.PI;
        E.push({ e, x1, y1, x2, y2, phi, len: eLen[e], q: 1 / f });
      });
      if (E.length < 2) return { wps: [], lanes: 0, angle: 0 };
      // kierunek: dominujący azymut ulic (histogram co 5°, wygładzony), chyba że podany
      let th;
      if (q.angle != null) th = (90 - q.angle) * RAD;
      else {
        const H = new Float64Array(36);
        for (const d of E) H[Math.min(35, Math.floor(d.phi / Math.PI * 36))] += d.len * d.q;
        let bi = 0, bv = -1;
        for (let i = 0; i < 36; i++) { const v = H[(i + 35) % 36] * 0.5 + H[i] + H[(i + 1) % 36] * 0.5; if (v > bv) { bv = v; bi = i; } }
        const c0 = (bi + 0.5) * Math.PI / 36;
        let sx = 0, sy = 0;
        for (const d of E) { let dd = d.phi - c0; while (dd > Math.PI / 2) dd -= Math.PI; while (dd < -Math.PI / 2) dd += Math.PI; if (Math.abs(dd) < 0.3) { sx += d.len * d.q; sy += d.len * d.q * dd; } }
        th = c0 + (sx ? sy / sx : 0);
      }
      const ct = Math.cos(th), st = Math.sin(th);
      // ulice zgodne z kierunkiem → pasy: grupowanie po odsunięciu poprzecznym (u), co 15 m
      const al = [];
      for (const d of E) {
        let dd = d.phi - th; while (dd > Math.PI / 2) dd -= Math.PI; while (dd < -Math.PI / 2) dd += Math.PI;
        if (Math.abs(dd) > 0.38) continue;
        d.u = -((d.x1 + d.x2) / 2) * st + ((d.y1 + d.y2) / 2) * ct;
        d.v1 = d.x1 * ct + d.y1 * st; d.v2 = d.x2 * ct + d.y2 * st;
        al.push(d);
      }
      if (!al.length) return { wps: [], lanes: 0, angle: 0 };
      const BIN = 15, gap = Math.max(40, q.gap || 250);
      let u0 = Infinity, u1 = -Infinity;
      for (const d of al) { u0 = Math.min(u0, d.u); u1 = Math.max(u1, d.u); }
      const nb = Math.floor((u1 - u0) / BIN) + 1, W = new Float64Array(nb);
      for (const d of al) W[Math.floor((d.u - u0) / BIN)] += d.len * d.q;
      const sm = Array.from(W, (v, i) => v + ((W[i - 1] || 0) + (W[i + 1] || 0)) * 0.6);
      const order = sm.map((v, i) => i).sort((a, b) => sm[b] - sm[a]);
      const top = sm[order[0]], picked = [];
      for (const i of order) {
        if (sm[i] < Math.max(120, top * 0.3) || picked.length >= 40) break;
        if (picked.every(j => Math.abs(j - i) * BIN >= gap)) picked.push(i);
      }
      picked.sort((a, b) => a - b);
      const lanes = picked.map(i => {
        const uc = u0 + (i + 0.5) * BIN;
        let lo = null, hi = null;
        for (const d of al) {
          if (Math.abs(d.u - uc) > 26) continue;
          for (const [v, node] of [[d.v1, eA[d.e]], [d.v2, eB[d.e]]]) { if (!lo || v < lo.v) lo = { v, node }; if (!hi || v > hi.v) hi = { v, node }; }
        }
        return lo && hi && hi.v - lo.v > 60 ? { lo: [nLat[lo.node], nLon[lo.node]], hi: [nLat[hi.node], nLon[hi.node]] } : null;
      }).filter(Boolean);
      if (!lanes.length) return { wps: [], lanes: 0, angle: 0 };
      // skąd zacząć: z tego rogu wężyka, który jest najbliżej punktu startu
      let flipU = false, fromHi = false;
      if (q.start) {
        const f = lanes[0], l = lanes[lanes.length - 1];
        const opts = [[f.lo, false, false], [f.hi, false, true], [l.lo, true, false], [l.hi, true, true]];
        let bd = Infinity;
        for (const [p, fu, fh] of opts) { const d = dist(q.start[0], q.start[1], p[0], p[1]); if (d < bd) { bd = d; flipU = fu; fromHi = fh; } }
      }
      if (flipU) lanes.reverse();
      const wps = [];
      lanes.forEach((l, i) => { const h = fromHi !== (i % 2 === 1); wps.push(h ? l.hi : l.lo, h ? l.lo : l.hi); });
      return { wps, lanes: lanes.length, angle: ((90 - th / RAD) % 180 + 180) % 180 };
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

    // zygzak gotowy do jazdy: punkty od startu (q.start), z powrotem (q.home) i — przy q.target (m) — przycięty do tej długości:
    // tyle ulic, ile się mieści (od strony startu), ostatnia przerwana w połowie; za mało ulic → gęstszy odstęp
    const zigzagTo = (q, onProgress) => {
      // każda próba zaczyna od tych samych „już użytych" dróg (reszta trasy), inaczej próby karałyby się nawzajem
      const base = used.slice(), reset = () => { used.fill(0); used.set(base.subarray(0, Math.min(base.length, used.length))); };
      const build = gap => {
        reset();
        const z = zigzag(Object.assign({}, q, { gap }));
        if (!z.wps.length) return null;
        const home = q.home ? q.start || z.wps[0] : null; // bez punktu startu: powrót na początek wężyka
        const wps = (q.start ? [q.start] : []).concat(z.wps);
        if (home) wps.push(home);
        const legs = routeMany(wps, q.o, true);
        return { wps, legs, lanes: z.lanes, angle: z.angle, gap, home, total: legs.reduce((t, l) => t + (l.ok ? l.dist : 0), 0) };
      };
      if (!q.target) {
        const r = build(q.gap);
        return r || { wps: [], legs: [], lanes: 0, angle: 0 };
      }
      const T = q.target, sum = legs => legs.reduce((t, l) => t + (l.ok ? l.dist : 0), 0);
      // przytnij wężyk do T: tyle punktów, ile się mieści, a ostatni odcinek przerwany w połowie (szukanie połówkowe)
      const fit = r => {
        const n0 = q.start ? 1 : 0, zEnd = r.wps.length - (r.home ? 1 : 0), tail = r.home ? [r.home] : [];
        // punkt na ułamku f długości odcinka (po jego faktycznym przebiegu, więc na drodze)
        const along = (leg, f) => {
          const P = leg.pts, want = f * leg.dist;
          let d = 0;
          for (let i = 0; i + 3 < P.length; i += 2) {
            const l = dist(P[i], P[i + 1], P[i + 2], P[i + 3]);
            if (d + l >= want) { const t = l ? (want - d) / l : 0; return [P[i] + (P[i + 2] - P[i]) * t, P[i + 1] + (P[i + 3] - P[i + 1]) * t]; }
            d += l;
          }
          return [P[P.length - 2], P[P.length - 1]];
        };
        const at = (k, f) => { // pierwsze k punktów (gotowe odcinki) + punkt na ułamku f odcinka k-1 → k + powrót
          const head = r.legs.slice(0, k - 1), rest = [r.wps[k - 1]], leg = r.legs[k - 1];
          reset(); for (const l of head) if (l.ok) addUsed(l.edges);
          if (f > 0 && leg && leg.ok) rest.push(along(leg, f));
          if (tail.length) rest.push(tail[0]);
          const legs = head.concat(rest.length > 1 ? routeMany(rest, q.o, true) : []);
          return { wps: r.wps.slice(0, k).concat(rest.slice(1)), legs, total: sum(legs) };
        };
        // najdalszy punkt wężyka, do którego (z powrotem) mieści się T
        let k = 0;
        for (let j = n0 + 1; j < zEnd; j++) if (at(j, 0).total <= T) k = j;
        if (!k) k = n0 + 1;
        let lo = 0, hi = 1, best = at(k, 0);
        for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2, c = at(k, m); if (c.total <= T) { lo = m; best = c; } else hi = m; }
        const up = at(k, hi);
        if (Math.abs(up.total - T) < Math.abs(best.total - T)) best = up;
        return Object.assign({}, r, best, { cut: true, lanes: Math.max(1, Math.ceil((k - n0) / 2)) });
      };
      let r = build(q.gap);
      if (!r) return { wps: [], legs: [], lanes: 0, angle: 0 };
      if (r.total > T) return fit(r) || r;
      // za krótki przy tym odstępie: zagęść (mniejszy odstęp = więcej ulic), aż wystarczy
      const GAPS = [200, 150, 125, 100, 75, 50].filter(g => g < q.gap);
      for (let i = 0; i < GAPS.length && r.total < T * 0.97; i++) {
        const d = build(GAPS[i]);
        if (onProgress) onProgress(i + 1, GAPS.length);
        if (d && d.total > r.total) r = Object.assign(d, { dense: true });
      }
      if (r.total > T) return fit(r) || r;
      return Object.assign(r, { short: r.total < T * 0.95 });
    };
    return { addCompact, setProfile, eleTodo, setEle, climbOf, setBlocked, wayInfo, zigzagTo, setTracks, snap, route, routeMany, setUsed, loop, zigzag, unridden, style, prep,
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

  const TR = { dist, move, CLS, CLS_PL, SURF_PL, pack, baseFactor, shownSurf, parseOverpass, createGraph, vkey, TZ, tileBox, tilesFor, tileX, tileY, overpassQuery, layerOf, MZ, isMain, thinCompact, encodeCompact, decodeCompact, MPD, RAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = TR; else root.TR = TR;
})(typeof self !== 'undefined' ? self : this);
