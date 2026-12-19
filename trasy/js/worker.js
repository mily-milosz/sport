// Ironroad · Trasy — worker: trzyma graf dróg, dociąga dane z Overpass (z pamięcią podręczną w IndexedDB) i liczy trasy,
// żeby mapa się nie zacinała. Protokół: { id, cmd, args } → { id, res } | { id, err } oraz po drodze { id, progress }.
importScripts('idb.js' + self.location.search, 'core.js' + self.location.search); // ?v= z app.js: po zmianie strony nowe pliki
(() => {
  'use strict';
  const G = TR.createGraph();
  const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  const CV = 1, TTL = 60 * 864e5, MAX_OVERPASS = 40, MAX_TILES = 400;
  const mem = { R: new Set(), P: new Set(), M: new Set() }, inflight = new Map();
  let needP = false, onMain = true, turn = 0; // onMain: rower po asfalcie — długie trasy mogą iść warstwą głównych dróg
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fetchT = async (url, ms, init) => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, Object.assign({ signal: ac.signal }, init)); } finally { clearTimeout(t); }
  };
  const EMPTY = () => ({ ids: new Float64Array(0), lat: new Float64Array(0), lon: new Float64Array(0), wid: new Float64Array(0), wattr: new Int32Array(0), wstart: new Uint32Array(1), wrefs: new Uint32Array(0) });

  // ── gotowa mapa dróg z repozytorium (gałąź osm-data, buduje ją GitHub Action z danych Geofabrik) ──
  // Strona na <konto>.github.io/<repo>/ czyta z tego samego repozytorium; poza GitHub Pages — z repozytorium autora.
  const REPO = (() => {
    const m = /^([\w-]+)\.github\.io$/i.exec(self.location.hostname), seg = self.location.pathname.split('/')[1];
    return m && seg && seg !== 'trasy' ? `${m[1]}/${seg}` : 'mily-milosz/sport';
  })();
  const DATA = `https://raw.githubusercontent.com/${REPO}/osm-data/`;
  let indexP = null;
  const getIndex = () => indexP || (indexP = (async () => {
    const prep = i => ({ built: i.built, full: new Set(i.full), R: new Set(i.R), P: new Set(i.P), M: new Set(i.M || []), fullM: new Set(i.fullM || []) });
    let cached = null;
    try { cached = await IDB.get('kv', 'osm.index'); } catch (e) {}
    if (cached && Date.now() - cached.t < 6 * 36e5) return prep(cached.idx);
    try {
      const r = await fetchT(DATA + 'index.json', 15000);
      if (!r.ok) throw new Error(r.status);
      const idx = await r.json();
      if (!idx || idx.v !== 1 || idx.z !== TR.TZ) throw new Error('format');
      IDB.put('kv', 'osm.index', { t: Date.now(), idx }).catch(() => {});
      return prep(idx);
    } catch (e) {
      if (cached) return prep(cached.idx);
      setTimeout(() => { indexP = null; }, 60000); // spróbuj znowu za minutę
      return null;
    }
  })());
  const zOf = layer => layer === 'M' ? TR.MZ : TR.TZ;
  const fetchStatic = async (layer, x, y) => {
    const r = await fetchT(`${DATA}${layer}/${x}/${y}.bin`, 45000);
    if (!r.ok) throw new Error('gotowa mapa niedostępna (' + r.status + ')');
    const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return TR.decodeCompact(new Uint8Array(buf));
  };

  // ── Overpass: tylko poza gotową mapą (inne kraje, pas przy granicy) ──
  // Publiczne serwery bywają przeciążone (502 / 429 / zerwane połączenie) — wtedy cierpliwie ponawiam,
  // na zmianę na obu, z rosnącą przerwą. Najwyżej 2 zapytania naraz (tyle Overpass daje jednemu adresowi).
  const WAIT = [1500, 3000, 6000, 10000, 15000, 20000, 20000];
  let slots = 2;
  const queue = [];
  const slot = async () => { if (slots > 0) { slots--; return; } await new Promise(r => queue.push(r)); };
  const release = () => { const r = queue.shift(); if (r) r(); else slots++; };
  // gdy Overpass właśnie zawiódł na całej linii, przez 2 minuty kolejne kafle próbują tylko raz (bez długiego czekania)
  let downUntil = 0;
  const fetchOverpass = async (layer, box, note, tries = WAIT.length) => {
    const body = 'data=' + encodeURIComponent(TR.overpassQuery(layer, box));
    let last = null;
    await slot();
    if (Date.now() < downUntil) tries = 0;
    try {
      for (let i = 0; i <= tries; i++) {
        const url = MIRRORS[(turn++) % MIRRORS.length];
        try {
          const res = await fetchT(url, 100000, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
          if (!res.ok) throw new Error('serwer zajęty (' + res.status + ')');
          const text = await res.text();
          if (text[0] !== '{') throw new Error('serwer chwilowo nie działa');
          const json = JSON.parse(text);
          if (!Array.isArray(json.elements) || /error|timed out/i.test(json.remark || '')) throw new Error(json.remark || 'pusta odpowiedź');
          return TR.parseOverpass(json);
        } catch (e) {
          last = e.name === 'AbortError' ? new Error('serwer nie odpowiada') : e;
          if (i < tries) { if (note) note(true); await sleep(i % MIRRORS.length === MIRRORS.length - 1 ? WAIT[i] : 400); }
        }
      }
    } finally { release(); }
    downUntil = Date.now() + 120000;
    throw new Error('Serwery OpenStreetMap są teraz przeciążone i nie oddały mapy dróg (' + (last && last.message || 'sieć') + '). Spróbuj za chwilę — to, co już pobrane, zostaje w pamięci.');
  };

  const bgTried = new Set();
  const loadTile = (layer, x, y, note) => {
    const key = `${layer}/${zOf(layer)}/${x}/${y}`;
    if (mem[layer].has(key)) return null;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      let c = null;
      try { c = await IDB.get('osm', key); } catch (e) {}
      if (c && c.v !== CV) c = null;
      const idx = await getIndex(), k = `${x}/${y}`;
      // warstwa M jest tylko w gotowej mapie: brak kafla w spisie = brak głównych dróg (albo obszar poza mapą)
      const full = !!idx && (layer === 'M' || idx.full.has(k)), has = !!idx && idx[layer].has(k);
      const save = d => { IDB.put('osm', key, d).catch(() => {}); return d; };
      const fromStatic = async () => save(Object.assign(has ? await fetchStatic(layer, x, y) : EMPTY(), { v: CV, t: Date.now(), src: 'static', built: idx.built }));
      const fromOverpass = async tries => save(Object.assign(await fetchOverpass(layer, TR.tileBox(x, y), note, tries), { v: CV, t: Date.now(), src: 'overpass' }));
      const fresh = c && (c.src === 'static' ? !idx || c.built === idx.built : Date.now() - c.t <= TTL);
      if (full) {
        if (!fresh) try { c = await fromStatic(); } catch (e) { if (!c) c = await fromOverpass(); }
      } else if (has) {
        // pas przy granicy gotowej mapy: gotowy kafel ma polską część — od razu; całość (z drogami za granicą)
        // dociąga w tle Overpass, gdy akurat działa, i dokłada do grafu
        if (!(fresh && c.src === 'overpass')) {
          if (!(fresh && c.src === 'static')) try { c = await fromStatic(); } catch (e) { if (!c) c = await fromOverpass(3); }
          if (!bgTried.has(key)) {
            bgTried.add(key);
            fromOverpass(1).then(o => { G.addCompact(o); }).catch(() => {});
          }
        }
      } else if (!fresh) {
        // poza gotową mapą: tylko Overpass (krótko, gdy gotowa mapa jest; cierpliwie, gdy jej nie ma)
        try { c = await fromOverpass(idx ? 3 : WAIT.length); } catch (e) { if (!c) throw e; } // stare dane są lepsze niż żadne
      }
      G.addCompact(c);
      mem[layer].add(key);
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  const kOf = (layer, x, y) => `${layer}/${zOf(layer)}/${x}/${y}`;
  // dociągnij brakujące kafle [warstwa, x, y]; gotowe po 6 naraz (Overpass i tak ma własny limit 2)
  const ensureJobs = async (all, progress) => {
    const jobs = all.filter(j => !mem[j[0]].has(kOf(...j)));
    if (!jobs.length) return null;
    const idx = await getIndex();
    const viaOverpass = jobs.filter(j => j[0] !== 'M' && !(idx && idx.full.has(j[1] + '/' + j[2]))).length;
    if (viaOverpass > MAX_OVERPASS || jobs.length > MAX_TILES)
      throw new Error(viaOverpass > MAX_OVERPASS ? 'Za duży obszar poza gotową mapą dróg — dodaj punkt pośredni albo zmniejsz dystans.' : 'Za duży obszar naraz — dodaj punkt pośredni albo zmniejsz dystans.');
    // Kafel spoza gotowej mapy, którego Overpass nie oddał, nie przerywa planowania (to zwykle margines za granicą):
    // błąd wraca jako wynik i jest pokazywany tylko wtedy, gdy bez tego kafla trasa się nie ułożyła.
    let done = 0, next = 0, fail = null, soft = null, slow = false;
    const tell = () => progress && progress({ what: 'map', done, total: jobs.length, slow });
    const one = async () => {
      while (next < jobs.length && !fail) {
        const j = jobs[next++];
        try { await loadTile(j[0], j[1], j[2], () => { slow = true; tell(); }); }
        catch (e) { if (idx && j[0] !== 'M' && !idx.full.has(j[1] + '/' + j[2])) soft = e; else fail = e; }
        done++; tell();
      }
    };
    tell();
    await Promise.all([one(), one(), one(), one(), one(), one()]);
    if (fail) throw fail;
    return soft;
  };
  const layers = () => needP ? ['R', 'P'] : ['R'];
  const ensureTiles = (tiles, progress) => ensureJobs(tiles.flatMap(([x, y]) => layers().map(l => [l, x, y])), progress);
  const ensure = (box, progress) => ensureTiles(TR.tilesFor(box), progress);
  const grow = (b, m) => { const dy = m / TR.MPD, dx = m / (TR.MPD * Math.cos((b[0] + b[2]) / 2 * TR.RAD)); return [b[0] - dy, b[1] - dx, b[2] + dy, b[3] + dx]; };
  const boxOf = pts => { const b = [90, 180, -90, -180]; for (const p of pts) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); } return b; };
  const straight = (a, b) => ({ ok: true, free: true, pts: Float64Array.from([a[0], a[1], b[0], b[1]]), cls: Uint8Array.from([16]), surf: Uint8Array.from([0]), edges: new Int32Array(0), dist: TR.dist(a[0], a[1], b[0], b[1]), fresh: 0, a, b });

  // Długie trasy szosowe: pełna mapa (R) tylko wokół punktów, a pomiędzy — warstwa głównych dróg (M, kafle ~48 km).
  // Tak 200 km to kilkanaście kafli zamiast setek. Rower w teren i bieg potrzebują dróg polnych i ścieżek, więc zawsze R (+P).
  const LONG = 25000, NEAR = 5000;
  const planner = async () => {
    const idx = await getIndex(), jobs = new Map();
    const add = (l, x, y) => jobs.set(l + '/' + x + '/' + y, [l, x, y]);
    const fullBox = b => { for (const [x, y] of TR.tilesFor(b)) for (const l of layers()) add(l, x, y); };
    const canMain = (...pts) => onMain && !!idx && idx.M.size > 0 && pts.every(p => idx.M.has(TR.tileX(p[1], TR.MZ) + '/' + TR.tileY(p[0], TR.MZ)));
    const mainBox = b => { for (const [x, y] of TR.tilesFor(b, TR.MZ)) if (idx.M.has(x + '/' + y)) add('M', x, y); };
    const near = (p, k) => fullBox(grow([p[0], p[1], p[0], p[1]], NEAR * k));
    return { add, fullBox, canMain, mainBox, near, jobs: () => [...jobs.values()] };
  };
  // trasa przez punkty; free[i] = odcinek i po prostej (poza siecią dróg)
  const routeWps = async (q, progress) => {
    const { wps, free = [], o } = q;
    const run = async k => {
      const P = await planner();
      for (let i = 0; i + 1 < wps.length; i++) {
        if (free[i]) continue;
        const a = wps[i], b = wps[i + 1], d = TR.dist(a[0], a[1], b[0], b[1]);
        if (d > LONG && P.canMain(a, b)) { P.mainBox(grow(boxOf([a, b]), Math.max(8000, d * 0.2) * k)); P.near(a, k); P.near(b, k); }
        else P.fullBox(grow(boxOf([a, b]), Math.max(1500, d * 0.3) * k));
      }
      const soft = await ensureJobs(P.jobs(), progress);
      await ensureEle(grow(boxOf(wps), Math.max(2000, 0.3 * TR.dist(...boxOf(wps)))), progress);
      G.setUsed(o.avoid);
      const legs = wps.slice(1).map((b, i) => free[i] ? straight(wps[i], b) : G.routeMany([wps[i], b], o, true)[0]);
      if (soft && legs.some(l => !l.ok)) throw soft;
      return legs;
    };
    let legs = await run(1);
    if (legs.some(l => !l.ok && l.why === 'nopath')) legs = await run(2.2); // może objazd jest dalej, niż sięgały dane
    return legs;
  };

  // ── wysokości węzłów (tylko gdy wybrany jest teren): kafle Terrarium z AWS Open Data, w Europie EU-DEM.
  // Tylko w ramce trasy; zoom dobieram do obszaru: z12 (piksel ~23 m) dla okolicy, rzadziej dla dużych pętli — najwyżej ~64 kafle.
  let terrain = 0;
  const ELE_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const eleTile = async (z, x, y) => {
    for (let t = 0; t < 2; t++) {
      try {
        const r = await fetchT(ELE_URL(z, x, y), 20000);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await TR.decodeTerrarium(await r.arrayBuffer()); // bez canvasa: ochrona przed odciskiem palca (Brave) psuje piksele
      } catch (e) { if (t) return null; }
    }
    return null;
  };
  let eleBusy = null;
  const ensureEle = async (box, progress) => {
    if (!terrain) return;
    while (eleBusy) await eleBusy.catch(() => {});
    eleBusy = eleRun(box, progress);
    try { await eleBusy; } finally { eleBusy = null; }
  };
  const eleRun = async (box, progress) => {
    const { idx, lat, lon } = G.eleTodo(box), n = lat.length;
    if (!n) return;
    const pix = (la, lo, z) => { const N = 256 * (1 << z), s = Math.sin(la * TR.RAD); return [(lo + 180) / 360 * N, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N]; };
    let z = 12, groups;
    for (;;) {
      groups = new Map();
      for (let i = 0; i < n; i++) { const [px, py] = pix(lat[i], lon[i], z), k = (px >> 8) + '/' + (py >> 8); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(i); }
      if (groups.size <= 64 || z <= 9) break;
      z--;
    }
    const h = new Float32Array(n).fill(NaN), keys = [...groups.keys()];
    let next = 0, done = 0;
    const one = async () => {
      while (next < keys.length) {
        const k = keys[next++], [tx, ty] = k.split('/').map(Number), T = await eleTile(z, tx, ty);
        if (T) for (const i of groups.get(k)) {
          const [px, py] = pix(lat[i], lon[i], z), x = Math.min(254.999, Math.max(0, px - tx * 256 - 0.5)), y = Math.min(254.999, Math.max(0, py - ty * 256 - 0.5));
          const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, o = y0 * 256 + x0;
          h[i] = T[o] * (1 - fx) * (1 - fy) + T[o + 1] * fx * (1 - fy) + T[o + 256] * (1 - fx) * fy + T[o + 257] * fx * fy;
        }
        progress({ what: 'ele', done: ++done, total: keys.length });
      }
    };
    await Promise.all([one(), one(), one(), one(), one(), one()]);
    G.setEle(idx, h);
  };

  const CMD = {
    profile(p) { const q = G.setProfile(p); onMain = q.mode === 'bike' && q.surf <= 1; needP = !onMain; terrain = q.terrain || 0; return true; },
    tracks(list) { G.setTracks(list); return G.stats(); },
    blocked(ids) { G.setBlocked(ids || []); return true; },
    wayInfo(q) { return G.wayInfo(q.e); },
    route: routeWps,
    async loop(q, progress) {
      const r = q.dist * 0.3, c = q.dir == null ? [q.start.lat, q.start.lon] : TR.move(q.start.lat, q.start.lon, q.dir, q.dist / 7.4);
      const reach = q.dir == null ? r : q.dist * 0.22, S = [q.start.lat, q.start.lon];
      const box = grow([Math.min(c[0], S[0]), Math.min(c[1], S[1]), Math.max(c[0], S[0]), Math.max(c[1], S[1])], reach);
      const P = await planner();
      if (q.dist >= 2 * LONG && P.canMain(S, c)) { P.mainBox(box); P.near(S, 1.2); } else P.fullBox(box);
      const soft = await ensureJobs(P.jobs(), progress);
      await ensureEle(box, progress);
      const res = G.loop(q, (done, total) => progress({ what: 'loop', done, total }));
      if (soft && (!res || !res.length)) throw soft;
      return res;
    },
    async unridden(q, progress) {
      const tiles = TR.tilesFor(q.box);
      if (tiles.length > 9) return { segs: new Float32Array(0), total: 0, fresh: 0, far: true };
      await ensureTiles(tiles, progress);
      return G.unridden(q.box, q.grp);
    },
    // trasa z pliku GPX: mapa dróg wzdłuż śladu (ramki co ~2 km z zapasem 600 m, obie warstwy — plik może iść ścieżką) i dopasowanie
    async match(q, progress) {
      const p = q.pts, jobs = new Map();
      let b = null, run = 0;
      const flush = () => { for (const [x, y] of TR.tilesFor(grow(b, 600))) for (const l of ['R', 'P']) jobs.set(l + '/' + x + '/' + y, [l, x, y]); };
      for (let i = 0; i + 1 < p.length; i += 2) {
        if (!b) { b = [p[i], p[i + 1], p[i], p[i + 1]]; continue; }
        b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
        if ((run += TR.dist(p[i - 2], p[i - 1], p[i], p[i + 1])) > 2000) { flush(); b = [p[i], p[i + 1], p[i], p[i + 1]]; run = 0; }
      }
      if (!b) return null;
      flush();
      await ensureJobs([...jobs.values()], progress);
      return G.match(p, q.o, (done, total) => progress({ what: 'match', done, total }));
    },
    async style(q, progress) { await ensureTiles(q.tiles, progress); return G.style(q.grp); },
    stats() { return Object.assign(G.stats(), { tiles: mem.R.size + mem.P.size + mem.M.size }); },
    async forget() { await IDB.clear('osm'); await IDB.del('kv', 'osm.index').catch(() => {}); indexP = null; return true; }
  };

  const buffers = r => {
    const out = [], seen = new Set();
    const walk = v => { if (!v || typeof v !== 'object') return; if (ArrayBuffer.isView(v)) { if (!seen.has(v.buffer)) { seen.add(v.buffer); out.push(v.buffer); } return; } for (const k in v) walk(v[k]); };
    walk(r);
    return out;
  };
  self.onmessage = async ev => {
    const { id, cmd, args } = ev.data;
    try {
      const res = await CMD[cmd](args, p => self.postMessage({ id, progress: p }));
      self.postMessage({ id, res }, buffers(res));
    } catch (e) { self.postMessage({ id, err: e && e.message || String(e) }); }
  };
})();
