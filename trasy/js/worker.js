// Ironroad · Trasy — worker: trzyma graf dróg, dociąga dane z Overpass (z pamięcią podręczną w IndexedDB) i liczy trasy,
// żeby mapa się nie zacinała. Protokół: { id, cmd, args } → { id, res } | { id, err } oraz po drodze { id, progress }.
importScripts('idb.js', 'core.js');
(() => {
  'use strict';
  const G = TR.createGraph();
  const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  const CV = 1, TTL = 60 * 864e5, MAX_TILES = 90;
  const mem = { R: new Set(), P: new Set() }, inflight = new Map();
  let needP = false, turn = 0;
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
    const prep = i => ({ built: i.built, full: new Set(i.full), R: new Set(i.R), P: new Set(i.P) });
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
  const fetchOverpass = async (layer, box, note, tries = WAIT.length) => {
    const body = 'data=' + encodeURIComponent(TR.overpassQuery(layer, box));
    let last = null;
    await slot();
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
    throw new Error('Serwery OpenStreetMap są teraz przeciążone i nie oddały mapy dróg (' + (last && last.message || 'sieć') + '). Spróbuj za chwilę — to, co już pobrane, zostaje w pamięci.');
  };

  const loadTile = (layer, x, y, note) => {
    const key = `${layer}/${TR.TZ}/${x}/${y}`;
    if (mem[layer].has(key)) return null;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      let c = null;
      try { c = await IDB.get('osm', key); } catch (e) {}
      if (c && c.v !== CV) c = null;
      const idx = await getIndex(), k = `${x}/${y}`;
      const full = !!idx && idx.full.has(k), has = !!idx && idx[layer].has(k);
      const save = d => { IDB.put('osm', key, d).catch(() => {}); return d; };
      const fromStatic = async () => save(Object.assign(has ? await fetchStatic(layer, x, y) : EMPTY(), { v: CV, t: Date.now(), src: 'static', built: idx.built }));
      const fromOverpass = async tries => save(Object.assign(await fetchOverpass(layer, TR.tileBox(x, y), note, tries), { v: CV, t: Date.now(), src: 'overpass' }));
      const fresh = c && (c.src === 'static' ? !idx || c.built === idx.built : Date.now() - c.t <= TTL);
      if (!fresh) {
        if (full) {
          try { c = await fromStatic(); } catch (e) { if (!c) c = await fromOverpass(); }
        } else {
          // pas przy granicy gotowej mapy: Overpass ma całość, gotowy kafel tylko polską część — jest planem B
          try { c = await fromOverpass(has ? 3 : WAIT.length); } catch (e) {
            if (!c) { if (has) c = await fromStatic(); else throw e; } // stare dane są lepsze niż żadne
          }
        }
      }
      G.addCompact(c);
      mem[layer].add(key);
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  // dociągnij brakujące kafle; gotowe po 6 naraz (Overpass i tak ma własny limit 2)
  const ensureTiles = async (tiles, progress) => {
    const jobs = [];
    for (const [x, y] of tiles) for (const layer of needP ? ['R', 'P'] : ['R']) if (!mem[layer].has(`${layer}/${TR.TZ}/${x}/${y}`)) jobs.push([layer, x, y]);
    if (!jobs.length) return;
    if (jobs.length > MAX_TILES) throw new Error('Za duży obszar naraz — dodaj punkt pośredni albo zmniejsz dystans.');
    let done = 0, next = 0, fail = null, slow = false;
    const tell = () => progress && progress({ what: 'map', done, total: jobs.length, slow });
    const one = async () => { while (next < jobs.length && !fail) { const j = jobs[next++]; try { await loadTile(j[0], j[1], j[2], () => { slow = true; tell(); }); } catch (e) { fail = e; } done++; tell(); } };
    tell();
    await Promise.all([one(), one(), one(), one(), one(), one()]);
    if (fail) throw fail;
  };
  const ensure = (box, progress) => ensureTiles(TR.tilesFor(box), progress);
  const grow = (b, m) => { const dy = m / TR.MPD, dx = m / (TR.MPD * Math.cos((b[0] + b[2]) / 2 * TR.RAD)); return [b[0] - dy, b[1] - dx, b[2] + dy, b[3] + dx]; };
  const boxOf = pts => { const b = [90, 180, -90, -180]; for (const p of pts) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); } return b; };
  const straight = (a, b) => ({ ok: true, free: true, pts: Float64Array.from([a[0], a[1], b[0], b[1]]), cls: Uint8Array.from([16]), surf: Uint8Array.from([0]), edges: new Int32Array(0), dist: TR.dist(a[0], a[1], b[0], b[1]), fresh: 0, a, b });

  // trasa przez punkty; free[i] = odcinek i po prostej (poza siecią dróg)
  const routeWps = async (q, progress) => {
    const { wps, free = [], o } = q;
    let longest = 0;
    for (let i = 0; i + 1 < wps.length; i++) if (!free[i]) longest = Math.max(longest, TR.dist(wps[i][0], wps[i][1], wps[i + 1][0], wps[i + 1][1]));
    const run = async margin => {
      await ensure(grow(boxOf(wps), margin), progress);
      G.setUsed(o.avoid);
      const legs = [];
      for (let i = 0; i + 1 < wps.length; i++) {
        const leg = free[i] ? straight(wps[i], wps[i + 1]) : G.routeMany([wps[i], wps[i + 1]], o, true)[0];
        legs.push(leg);
      }
      return legs;
    };
    let legs = await run(Math.max(1500, longest * 0.3));
    if (legs.some(l => !l.ok && l.why === 'nopath')) legs = await run(Math.max(6000, longest * 0.8)); // może objazd jest dalej, niż sięgały dane
    return legs;
  };

  const CMD = {
    profile(p) { needP = p.mode !== 'road'; G.setProfile(p); return true; },
    tracks(list) { G.setTracks(list); return G.stats(); },
    route: routeWps,
    async loop(q, progress) {
      const r = q.dist * 0.3, c = q.dir == null ? [q.start.lat, q.start.lon] : TR.move(q.start.lat, q.start.lon, q.dir, q.dist / 7.4);
      const reach = q.dir == null ? r : q.dist * 0.22;
      await ensure(grow([Math.min(c[0], q.start.lat), Math.min(c[1], q.start.lon), Math.max(c[0], q.start.lat), Math.max(c[1], q.start.lon)], reach), progress);
      return G.loop(q, (done, total) => progress({ what: 'loop', done, total }));
    },
    async zigzag(q, progress) {
      const pts = q.poly.concat(q.start ? [q.start] : []);
      await ensure(grow(boxOf(pts), 600), progress);
      const z = G.zigzag(q);
      if (!z.wps.length) return { wps: [], legs: [], lanes: 0, angle: z.angle };
      const wps = (q.start ? [q.start] : []).concat(z.wps);
      G.setUsed(q.o.avoid);
      return { wps, legs: G.routeMany(wps, q.o, true), lanes: z.lanes, angle: z.angle };
    },
    async unridden(q, progress) {
      const tiles = TR.tilesFor(q.box);
      if (tiles.length > 9) return { segs: new Float32Array(0), total: 0, fresh: 0, far: true };
      await ensureTiles(tiles, progress);
      return G.unridden(q.box, q.grp);
    },
    async style(q, progress) { await ensureTiles(q.tiles, progress); return G.style(q.grp); },
    stats() { return Object.assign(G.stats(), { tiles: mem.R.size + mem.P.size }); },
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
