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

  // Publiczne serwery Overpass bywają przeciążone (502 / 429 / zerwane połączenie) — wtedy cierpliwie ponawiam,
  // na zmianę na obu, z rosnącą przerwą. Raz pobrany kafel zostaje w IndexedDB, więc to koszt jednorazowy.
  const WAIT = [1500, 3000, 6000, 10000, 15000, 20000, 20000];
  const fetchOverpass = async (layer, box, note) => {
    const body = 'data=' + encodeURIComponent(TR.overpassQuery(layer, box));
    let last = null;
    for (let i = 0; i <= WAIT.length; i++) {
      const url = MIRRORS[(turn++) % MIRRORS.length];
      try {
        const res = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        if (!res.ok) throw new Error('serwer zajęty (' + res.status + ')');
        const text = await res.text();
        if (text[0] !== '{') throw new Error('serwer chwilowo nie działa');
        const json = JSON.parse(text);
        if (!Array.isArray(json.elements) || /error|timed out/i.test(json.remark || '')) throw new Error(json.remark || 'pusta odpowiedź');
        return TR.parseOverpass(json);
      } catch (e) {
        last = e;
        if (i < WAIT.length) { if (i >= 1 && note) note(true); await sleep(i % MIRRORS.length === MIRRORS.length - 1 ? WAIT[i] : 400); }
      }
    }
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
      if (!c || Date.now() - c.t > TTL) {
        try {
          const fresh = await fetchOverpass(layer, TR.tileBox(x, y), note);
          fresh.v = CV; fresh.t = Date.now();
          IDB.put('osm', key, fresh).catch(() => {});
          c = fresh;
        } catch (e) { if (!c) throw e; } // stare dane są lepsze niż żadne
      }
      G.addCompact(c);
      mem[layer].add(key);
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
  // dociągnij brakujące kafle; najwyżej 2 zapytania naraz
  const ensureTiles = async (tiles, progress) => {
    const jobs = [];
    for (const [x, y] of tiles) for (const layer of needP ? ['R', 'P'] : ['R']) if (!mem[layer].has(`${layer}/${TR.TZ}/${x}/${y}`)) jobs.push([layer, x, y]);
    if (!jobs.length) return;
    if (jobs.length > MAX_TILES) throw new Error('Za duży obszar naraz — dodaj punkt pośredni albo zmniejsz dystans.');
    let done = 0, next = 0, fail = null, slow = false;
    const tell = () => progress && progress({ what: 'map', done, total: jobs.length, slow });
    const one = async () => { while (next < jobs.length && !fail) { const j = jobs[next++]; try { await loadTile(j[0], j[1], j[2], () => { slow = true; tell(); }); } catch (e) { fail = e; } done++; tell(); } };
    tell();
    await Promise.all([one(), one()]); // Overpass daje jednemu adresowi dwa równoległe zapytania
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
    async forget() { await IDB.clear('osm'); return true; }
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
