// Ironroad · Trasy — moje ślady: import z Intervals.icu i z plików GPX, pamięć w IndexedDB, mapa cieplna.
// Ślad = { id, src, g: 0 rower | 1 pieszo, type, name, date, dist, secs, pts: Int32Array [lat·1e6, lon·1e6, …] }
window.Hist = (() => {
  'use strict';
  const { dist, RAD, MPD } = window.TR;
  const BIKE = /Ride|Cycl|Handcycle|Velomobile/i, FOOT = /Run|Walk|Hike|Snowshoe/i, INDOOR = /Virtual|Indoor/i;
  const groupOf = type => INDOOR.test(type) ? -1 : BIKE.test(type) ? 0 : FOOT.test(type) ? 1 : -1;
  const tracks = [], subs = new Set();
  const emit = () => subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

  // Douglas–Peucker na płaskim przybliżeniu; wejście [lat, lon, …] w stopniach, wyjście Int32Array ·1e6
  const simplify = (ll, tol) => {
    const n = ll.length / 2;
    if (n < 3) return Int32Array.from(ll, v => Math.round(v * 1e6));
    const cosl = Math.cos(ll[0] * RAD), X = i => ll[2 * i + 1] * cosl * MPD, Y = i => ll[2 * i] * MPD;
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
    const stack = [0, n - 1];
    while (stack.length) {
      const b = stack.pop(), a = stack.pop();
      if (b - a < 2) continue;
      const ax = X(a), ay = Y(a), dx = X(b) - ax, dy = Y(b) - ay, q = dx * dx + dy * dy;
      let worst = -1, wd = tol * tol;
      for (let i = a + 1; i < b; i++) {
        const px = X(i) - ax, py = Y(i) - ay, t = q > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / q)) : 0;
        const ex = px - dx * t, ey = py - dy * t, d = ex * ex + ey * ey;
        if (d > wd) { wd = d; worst = i; }
      }
      if (worst >= 0) { keep[worst] = 1; stack.push(a, worst, worst, b); }
    }
    // na długiej prostej zostaw punkt co ~400 m: dalej odstęp > 600 m znaczy „dziura w zapisie", a nie „prosta droga"
    const out = [];
    let last = 0;
    for (let i = 0; i < n; i++) {
      if (!keep[i] && i + 1 < n && dist(ll[2 * last], ll[2 * last + 1], ll[2 * i + 2], ll[2 * i + 3]) > 400) keep[i] = 1;
      if (keep[i]) { out.push(Math.round(ll[2 * i] * 1e6), Math.round(ll[2 * i + 1] * 1e6)); last = i; }
    }
    return Int32Array.from(out);
  };
  const length = p => { let d = 0; for (let i = 2; i + 1 < p.length; i += 2) { const s = dist(p[i - 2] / 1e6, p[i - 1] / 1e6, p[i] / 1e6, p[i + 1] / 1e6); if (s < 600) d += s; } return d; };

  // współrzędne Mercatora (0…1) do szybkiego rysowania + trzy poziomy szczegółowości
  const mercY = lat => { const s = Math.sin(lat * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lod = (pts, tol) => {
    const ll = Array.from(pts, v => v / 1e6), p = tol ? simplify(ll, tol) : pts, n = p.length / 2;
    const xy = new Float64Array(n * 2), brk = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      xy[2 * i] = (p[2 * i + 1] / 1e6 + 180) / 360; xy[2 * i + 1] = mercY(p[2 * i] / 1e6);
      if (i && dist(p[2 * i - 2] / 1e6, p[2 * i - 1] / 1e6, p[2 * i] / 1e6, p[2 * i + 1] / 1e6) > 600) brk[i] = 1;
    }
    return { xy, brk };
  };
  const prep = t => {
    let s = 90, w = 180, n = -90, e = -180;
    const p = t.pts;
    for (let i = 0; i < p.length; i += 2) { const la = p[i] / 1e6, lo = p[i + 1] / 1e6; if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > e) e = lo; }
    t.bb = [s, w, n, e]; t.lods = [null, null, null];
    return t;
  };
  const lodOf = (t, zoom) => { const i = zoom >= 14 ? 0 : zoom >= 11 ? 1 : 2; return t.lods[i] || (t.lods[i] = lod(t.pts, [0, 20, 90][i])); };

  const add = async t => {
    if (tracks.some(x => x.id === t.id)) return false;
    tracks.push(prep(t));
    await IDB.put('tracks', t.id, { id: t.id, src: t.src, g: t.g, type: t.type, name: t.name, date: t.date, dist: t.dist, secs: t.secs, pts: t.pts });
    return true;
  };
  const load = async () => {
    const rows = await IDB.all('tracks').catch(() => []);
    tracks.length = 0;
    for (const r of rows) if (r && r.pts && r.pts.length >= 4) tracks.push(prep(r));
    emit();
    return tracks.length;
  };

  // ── Intervals.icu ──
  const creds = () => { try { return { key: localStorage.getItem('ironroad.key'), athlete: localStorage.getItem('ironroad.athlete') || '0' }; } catch (e) { return { key: null, athlete: '0' }; } };
  const icu = async path => {
    const { key } = creds();
    if (!key) throw new Error('Brak klucza API Intervals.icu');
    let res;
    try { res = await fetch('https://intervals.icu/api/v1' + path, { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key), Accept: 'application/json' } }); }
    catch (e) { throw new Error('Brak połączenia z Intervals.icu'); }
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Intervals odrzucił klucz API'), { status: res.status });
    if (!res.ok) throw Object.assign(new Error('Intervals: błąd ' + res.status), { status: res.status });
    return res.json();
  };
  const iso = d => d.toISOString().slice(0, 10);
  // pobiera listę aktywności (rok po roku) i ślady tych, których jeszcze nie mam; onProgress({ done, total, added })
  const importIntervals = async (years, onProgress) => {
    const { athlete } = creds(), now = new Date(), list = [];
    for (let y = 0; y < years; y++) {
      const to = new Date(now.getTime() - y * 365 * 864e5), from = new Date(to.getTime() - 364 * 864e5);
      const rows = await icu(`/athlete/${encodeURIComponent(athlete)}/activities?oldest=${iso(from)}&newest=${iso(to)}`);
      if (!Array.isArray(rows)) break;
      list.push(...rows);
      onProgress && onProgress({ done: 0, total: 0, added: 0, listing: y + 1 });
    }
    const skip = new Set(await IDB.get('kv', 'icu.nogps').catch(() => null) || []);
    const have = new Set(tracks.map(t => t.id));
    const todo = list.filter(a => a && a.type && groupOf(a.type) >= 0 && !a.trainer && a.distance > 300 && !have.has('icu:' + a.id) && !skip.has(String(a.id))
      && (!Array.isArray(a.stream_types) || a.stream_types.includes('latlng')));
    const stubs = list.filter(a => a && !a.type).length; // aktywności zsynchronizowane ze Stravy: Intervals nie udostępnia ich przez API
    let done = 0, added = 0, next = 0, fatal = null;
    const one = async () => {
      while (next < todo.length && !fatal) {
        const a = todo[next++];
        try {
          const m = await icu(`/activity/${encodeURIComponent(a.id)}/map`);
          const ll = [];
          for (const p of (m && m.latlngs) || []) if (p && isFinite(p[0]) && isFinite(p[1]) && (p[0] || p[1])) ll.push(p[0], p[1]);
          if (ll.length >= 20) {
            const pts = simplify(ll, 3);
            if (await add({ id: 'icu:' + a.id, src: 'icu', g: groupOf(a.type), type: a.type, name: a.name || '', date: String(a.start_date_local || '').slice(0, 10), dist: a.distance || length(pts), secs: a.moving_time || null, pts })) added++;
          } else skip.add(String(a.id));
        } catch (e) {
          if (e.status === 401 || e.status === 403) fatal = e;
          else if (e.status === 429) { next--; await new Promise(r => setTimeout(r, 4000)); continue; }
          else if (e.status === 404 || e.status === 422) skip.add(String(a.id));
        }
        done++;
        onProgress && onProgress({ done, total: todo.length, added });
        if (added && done % 25 === 0) emit();
      }
    };
    await Promise.all([one(), one(), one()]);
    await IDB.put('kv', 'icu.nogps', [...skip]).catch(() => {});
    emit();
    if (fatal) throw fatal;
    return { added, total: todo.length, stubs };
  };

  // ── GPX ──
  const parseGpx = (text, fallbackGroup) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml'), out = [];
    if (doc.getElementsByTagName('parsererror').length) return out;
    const read = (el, tag) => {
      const ll = []; let t0 = null, t1 = null;
      for (const p of el.getElementsByTagName(tag)) {
        const la = +p.getAttribute('lat'), lo = +p.getAttribute('lon');
        if (!isFinite(la) || !isFinite(lo) || (!la && !lo)) continue;
        ll.push(la, lo);
        const tm = p.getElementsByTagName('time')[0];
        if (tm) { const v = Date.parse(tm.textContent); if (isFinite(v)) { if (t0 == null) t0 = v; t1 = v; } }
      }
      return { ll, t0, t1 };
    };
    const txt = (el, tag) => { for (const c of el.children) if (c.localName === tag) return c.textContent.trim(); return ''; };
    let parts = [...doc.getElementsByTagName('trk')].map(el => Object.assign(read(el, 'trkpt'), { name: txt(el, 'name'), type: txt(el, 'type') }));
    if (!parts.some(p => p.ll.length >= 4)) parts = [...doc.getElementsByTagName('rte')].map(el => Object.assign(read(el, 'rtept'), { name: txt(el, 'name'), type: txt(el, 'type') }));
    for (const p of parts) {
      if (p.ll.length < 4) continue;
      const pts = simplify(p.ll, 3), d = length(pts), secs = p.t0 != null && p.t1 > p.t0 ? (p.t1 - p.t0) / 1000 : null;
      let g = /cycl|bik|ride|rower|^1$/i.test(p.type) ? 0 : /run|walk|hik|foot|bieg|^9$/i.test(p.type) ? 1 : -1;
      if (g < 0) g = secs ? (d / secs > 4.2 ? 0 : 1) : fallbackGroup;
      const date = p.t0 != null ? new Date(p.t0).toISOString().slice(0, 10) : '';
      out.push({ id: 'gpx:' + date + ':' + pts.length + ':' + pts[0] + ':' + pts[1] + ':' + Math.round(d), src: 'gpx', g, type: g ? 'Run' : 'Ride', name: p.name, date, dist: d, secs, pts, raw: p.ll });
    }
    return out;
  };
  const importFiles = async (files, fallbackGroup) => {
    let added = 0, dup = 0, bad = 0;
    for (const f of files) {
      let found;
      try { found = parseGpx(await f.text(), fallbackGroup); } catch (e) { found = []; }
      if (!found.length) { bad++; continue; }
      for (const t of found) {
        // ten sam przejazd pobrany już z Intervals: ten sam dzień i ta sama długość
        const same = t.date && tracks.some(x => x.date === t.date && x.g === t.g && Math.abs(x.dist - t.dist) < Math.max(150, 0.02 * t.dist));
        delete t.raw;
        if (same || !(await add(t))) dup++; else added++;
      }
    }
    emit();
    return { added, dup, bad };
  };
  const remove = async id => { const i = tracks.findIndex(t => t.id === id); if (i >= 0) tracks.splice(i, 1); await IDB.del('tracks', id).catch(() => {}); emit(); };
  const clear = async () => { await IDB.clear('tracks'); await IDB.del('kv', 'icu.nogps').catch(() => {}); tracks.length = 0; emit(); };

  // podsumowanie „jak planuję": dystanse, pętle, typowa prędkość
  const summary = g => {
    const T = tracks.filter(t => t.g === g);
    if (!T.length) return null;
    const med = a => { const v = a.filter(x => x > 0).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
    let loops = 0;
    for (const t of T) { const p = t.pts, n = p.length; if (dist(p[0] / 1e6, p[1] / 1e6, p[n - 2] / 1e6, p[n - 1] / 1e6) < Math.max(400, 0.05 * t.dist)) loops++; }
    return { n: T.length, total: T.reduce((s, t) => s + t.dist, 0), med: med(T.map(t => t.dist)), loops: loops / T.length, speed: med(T.map(t => t.secs > 300 ? t.dist / t.secs : 0)) };
  };
  // kafle danych, w których jeżdżę najczęściej (do analizy stylu)
  const topTiles = (g, max) => {
    const cnt = new Map();
    for (const t of tracks) if (t.g === g) for (let i = 0; i < t.pts.length; i += 8) { const [x, y] = TR.tilesFor([t.pts[i] / 1e6, t.pts[i + 1] / 1e6, t.pts[i] / 1e6, t.pts[i + 1] / 1e6])[0]; const k = x + '/' + y; cnt.set(k, (cnt.get(k) || 0) + 1); }
    return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(e => e[0].split('/').map(Number));
  };
  const home = g => {
    const T = tracks.filter(t => g == null || t.g === g);
    if (!T.length) return null;
    const med = a => a.sort((x, y) => x - y)[a.length >> 1];
    const recent = T.slice().sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 25);
    return [med(recent.map(t => t.pts[0] / 1e6)), med(recent.map(t => t.pts[1] / 1e6))];
  };

  // ── warstwy na mapie: płótno przerysowywane po każdym przesunięciu ──
  const CanvasLayer = L.Layer.extend({
    initialize(draw) { this._draw = draw; },
    onAdd(map) {
      this._c = L.DomUtil.create('canvas', 'tr-canvas leaflet-zoom-hide', map.getPane('overlayPane'));
      map.on('moveend zoomend resize', this.redraw, this);
      this.redraw();
    },
    onRemove(map) { this._c.remove(); map.off('moveend zoomend resize', this.redraw, this); },
    redraw() {
      const map = this._map;
      if (!map) return;
      const size = map.getSize(), pad = size.multiplyBy(0.2).round(), tl = map.containerPointToLayerPoint([0, 0]).subtract(pad);
      const w = size.x + 2 * pad.x, h = size.y + 2 * pad.y, dpr = Math.min(2, window.devicePixelRatio || 1), c = this._c;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px';
      L.DomUtil.setPosition(c, tl);
      const ctx = c.getContext('2d'), o = map.getPixelOrigin().add(tl), zoom = map.getZoom();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._draw(ctx, { w, h, zoom, ox: o.x, oy: o.y, scale: 256 * Math.pow(2, zoom), bounds: map.getBounds().pad(0.25) });
    }
  });
  // mapa cieplna: każdy ślad to półprzezroczysta kreska, nakładające się rozjaśniają się do żółci
  const heatLayer = getGroups => new CanvasLayer((ctx, v) => {
    const show = getGroups(), b = v.bounds;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = v.zoom >= 15 ? 3.5 : v.zoom >= 12 ? 2.5 : 1.8;
    for (const t of tracks) {
      if (!show[t.g] || t.bb[2] < b.getSouth() || t.bb[0] > b.getNorth() || t.bb[3] < b.getWest() || t.bb[1] > b.getEast()) continue;
      const { xy, brk } = lodOf(t, v.zoom);
      ctx.strokeStyle = t.g ? 'rgba(150,70,255,.5)' : 'rgba(255,72,0,.5)';
      ctx.beginPath();
      for (let i = 0; i < brk.length; i++) { const x = xy[2 * i] * v.scale - v.ox, y = xy[2 * i + 1] * v.scale - v.oy; if (!i || brk[i]) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
  // odcinki [lat1, lon1, lat2, lon2, …] jednym pociągnięciem (drogi jeszcze nieprzejechane)
  const segLayer = (getSegs, color) => new CanvasLayer((ctx, v) => {
    const s = getSegs();
    if (!s || !s.length) return;
    ctx.strokeStyle = color; ctx.lineWidth = v.zoom >= 16 ? 3 : v.zoom >= 14 ? 2 : 1.3; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < s.length; i += 4) {
      ctx.moveTo((s[i + 1] + 180) / 360 * v.scale - v.ox, mercY(s[i]) * v.scale - v.oy);
      ctx.lineTo((s[i + 3] + 180) / 360 * v.scale - v.ox, mercY(s[i + 2]) * v.scale - v.oy);
    }
    ctx.stroke();
  });

  return { tracks, load, importIntervals, importFiles, clear, remove, creds, summary, topTiles, home, heatLayer, segLayer, simplify, parseGpx, groupOf,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    forWorker: () => tracks.map(t => ({ g: t.g, pts: t.pts })) };
})();
