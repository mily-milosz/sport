// Ironroad · Trasy — moje ślady: import z Intervals.icu i z plików (GPX, TCX, FIT, archiwum Stravy), pamięć w IndexedDB, mapa cieplna.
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

  // ── pliki: GPX, TCX, FIT (też .gz) i całe archiwum eksportu ze Stravy (.zip) ──
  // typ aktywności z nazwy (Strava, Intervals, GPX, TCX; po angielsku i po polsku): 0 rower, 1 pieszo, -1 trenażer, -2 inny sport, null = nie wiem
  const kindOf = type => {
    const s = String(type || '').trim();
    if (!s) return null;
    if (/virtual|wirtual|indoor|trainer|treadmill|stacjonar|bieżni|zwift/i.test(s)) return -1;
    if (/^1$|ride|cycl|bik|rower|kolar/i.test(s)) return 0;
    if (/^9$|run|walk|hik|foot|trail|bieg|spacer|wędr|wedr|chód|chod|marsz/i.test(s)) return 1;
    return -2;
  };
  // wspólne: z listy [lat, lon, …] robi ślad; g zgadnięte z typu, a gdy go brak — z prędkości
  const mkTrack = (src, p, fallbackGroup) => {
    if (p.ll.length < 8) return null;
    const pts = simplify(p.ll, 3), d = length(pts), secs = p.t0 != null && p.t1 > p.t0 ? (p.t1 - p.t0) / 1000 : null;
    let g = p.kind != null ? p.kind : kindOf(p.type);
    if (g === -1 || g === -2) return { skip: true };
    if (g == null) g = secs ? (d / secs > 4.2 ? 0 : 1) : fallbackGroup;
    if (d < 300) return null;
    const date = p.date || (p.t0 != null ? new Date(p.t0).toISOString().slice(0, 10) : '');
    return { id: src + ':' + date + ':' + pts.length + ':' + pts[0] + ':' + pts[1] + ':' + Math.round(d), src, g, type: g ? 'Run' : 'Ride', name: p.name || '', date, dist: d, secs, pts };
  };
  const xml = text => {
    const doc = new DOMParser().parseFromString(String(text).replace(/^[\s\uFEFF]+/, ''), 'application/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  };
  const kids = (el, tag) => el.getElementsByTagNameNS('*', tag);
  const txt = (el, tag) => { for (const c of el.children) if (c.localName === tag) return c.textContent.trim(); return ''; };
  const parseGpx = (text, fallbackGroup, meta) => {
    const doc = xml(text), out = [];
    if (!doc) return out;
    const read = (el, tag) => {
      const ll = []; let t0 = null, t1 = null;
      for (const p of kids(el, tag)) {
        const la = +p.getAttribute('lat'), lo = +p.getAttribute('lon');
        if (!isFinite(la) || !isFinite(lo) || (!la && !lo)) continue;
        ll.push(la, lo);
        const tm = kids(p, 'time')[0];
        if (tm) { const v = Date.parse(tm.textContent); if (isFinite(v)) { if (t0 == null) t0 = v; t1 = v; } }
      }
      return { ll, t0, t1 };
    };
    let parts = [...kids(doc, 'trk')].map(el => Object.assign(read(el, 'trkpt'), { name: txt(el, 'name'), type: txt(el, 'type') }));
    if (!parts.some(p => p.ll.length >= 8)) parts = [...kids(doc, 'rte')].map(el => Object.assign(read(el, 'rtept'), { name: txt(el, 'name'), type: txt(el, 'type') }));
    for (const p of parts) { const t = mkTrack('gpx', Object.assign(p, meta), fallbackGroup); if (t) out.push(t); }
    return out;
  };
  const parseTcx = (text, fallbackGroup, meta) => {
    const doc = xml(text), out = [];
    if (!doc) return out;
    for (const a of kids(doc, 'Activity')) {
      const ll = []; let t0 = null, t1 = null;
      for (const tp of kids(a, 'Trackpoint')) {
        const la = kids(tp, 'LatitudeDegrees')[0], lo = kids(tp, 'LongitudeDegrees')[0];
        if (!la || !lo) continue;
        const y = +la.textContent, x = +lo.textContent;
        if (!isFinite(y) || !isFinite(x) || (!y && !x)) continue;
        ll.push(y, x);
        const tm = kids(tp, 'Time')[0];
        if (tm) { const v = Date.parse(tm.textContent); if (isFinite(v)) { if (t0 == null) t0 = v; t1 = v; } }
      }
      const sport = a.getAttribute('Sport') || '';
      const t = mkTrack('tcx', Object.assign({ ll, t0, t1, name: txt(a, 'Notes'), type: /other/i.test(sport) ? '' : sport }, meta), fallbackGroup);
      if (t) out.push(t);
    }
    return out;
  };
  // FIT (Garmin i reszta zegarków): tylko to, czego trzeba — punkty (record), czas, sport
  const FIT_EPOCH = 631065600000, SEMI = 180 / 2147483648;
  const parseFit = (buf, fallbackGroup, meta) => {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 14 || String.fromCharCode(b[8], b[9], b[10], b[11]) !== '.FIT') return [];
    const hs = b[0], end = Math.min(b.length, hs + v.getUint32(4, true));
    const defs = [], ll = [];
    let p = hs, t0 = null, t1 = null, lastTs = 0, sport = null, sub = null;
    while (p < end) {
      const h = b[p++];
      if (!(h & 0x80) && (h & 0x40)) { // definicja
        const local = h & 15, le = b[p + 1] === 0, gmn = le ? v.getUint16(p + 2, true) : v.getUint16(p + 2, false), n = b[p + 4];
        p += 5;
        const fields = []; let size = 0;
        for (let i = 0; i < n; i++, p += 3) { fields.push({ num: b[p], size: b[p + 1], off: size }); size += b[p + 1]; }
        if (h & 0x20) { const nd = b[p++]; for (let i = 0; i < nd; i++, p += 3) size += b[p + 1]; }
        defs[local] = { gmn, le, fields, size };
        continue;
      }
      let local, ts = null;
      if (h & 0x80) { // skompresowany znacznik czasu
        local = (h >> 5) & 3;
        const off = h & 31;
        ts = (lastTs & ~31) + off + (off < (lastTs & 31) ? 32 : 0);
        lastTs = ts;
      } else local = h & 15;
      const d = defs[local];
      if (!d) break; // uszkodzony plik
      if (p + d.size > b.length) break;
      if (d.gmn === 20 || d.gmn === 18 || d.gmn === 12) {
        let la = null, lo = null;
        for (const f of d.fields) {
          const o = p + f.off;
          if (d.gmn === 20) {
            if (f.size === 4 && (f.num === 0 || f.num === 1)) { const x = v.getInt32(o, d.le); if (x !== 0x7FFFFFFF) { if (f.num) lo = x * SEMI; else la = x * SEMI; } }
            else if (f.num === 253 && f.size === 4) { const x = v.getUint32(o, d.le); if (x !== 0xFFFFFFFF) { ts = x; lastTs = x; } }
          } else if (f.size === 1 && (f.num === (d.gmn === 18 ? 5 : 0))) { if (b[o] !== 255 && sport == null) sport = b[o]; }
          else if (f.size === 1 && (f.num === (d.gmn === 18 ? 6 : 1))) { if (b[o] !== 255 && sub == null) sub = b[o]; }
        }
        if (d.gmn === 20 && la != null && lo != null && (la || lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) {
          ll.push(la, lo);
          if (ts != null) { const ms = FIT_EPOCH + ts * 1000; if (t0 == null) t0 = ms; t1 = ms; }
        }
      }
      p += d.size;
    }
    // sport: 1 bieg, 2 rower, 11 chód, 17 wędrówka; sub_sport 1 bieżnia, 6 trenażer, 58 wirtualnie
    let kind = sport === 2 ? 0 : sport === 1 || sport === 11 || sport === 17 ? 1 : sport != null && sport !== 0 ? -2 : null;
    if (sub === 1 || sub === 6 || sub === 58) kind = -1;
    const m = Object.assign({ ll, t0, t1, kind }, meta);
    if (meta && meta.type != null && kindOf(meta.type) != null) m.kind = kindOf(meta.type);
    const t = mkTrack('fit', m, fallbackGroup);
    return t ? [t] : [];
  };
  // .gz i .zip bez bibliotek: DecompressionStream przeglądarki
  const inflate = async (data, fmt) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream(fmt))).arrayBuffer());
  const zipEntries = async file => {
    const tailLen = Math.min(file.size, 65557), tail = new Uint8Array(await file.slice(file.size - tailLen).arrayBuffer()), tv = new DataView(tail.buffer);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('To nie jest archiwum ZIP');
    let count = tv.getUint16(e + 10, true), cdSize = tv.getUint32(e + 12, true), cdOff = tv.getUint32(e + 16, true);
    if (cdOff === 0xFFFFFFFF || count === 0xFFFF) { // ZIP64 (archiwa > 4 GB)
      const l = e - 20;
      if (l >= 0 && tv.getUint32(l, true) === 0x07064b50) {
        const eo = Number(tv.getBigUint64(l + 8, true)), z = new DataView(await file.slice(eo, eo + 56).arrayBuffer());
        count = Number(z.getBigUint64(32, true)); cdSize = Number(z.getBigUint64(40, true)); cdOff = Number(z.getBigUint64(48, true));
      }
    }
    const cd = new Uint8Array(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), cv = new DataView(cd.buffer), dec = new TextDecoder(), out = [];
    for (let p = 0, i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cv.getUint32(p, true) !== 0x02014b50) break;
      const method = cv.getUint16(p + 10, true), nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true);
      let csize = cv.getUint32(p + 20, true), usize = cv.getUint32(p + 24, true), off = cv.getUint32(p + 42, true);
      const name = dec.decode(cd.subarray(p + 46, p + 46 + nl));
      for (let q = p + 46 + nl, qe = q + xl; q + 4 <= qe;) { // ZIP64: prawdziwe rozmiary i położenie w polu dodatkowym
        const id = cv.getUint16(q, true), sz = cv.getUint16(q + 2, true);
        if (id === 1) { let r = q + 4; if (usize === 0xFFFFFFFF) { usize = Number(cv.getBigUint64(r, true)); r += 8; } if (csize === 0xFFFFFFFF) { csize = Number(cv.getBigUint64(r, true)); r += 8; } if (off === 0xFFFFFFFF) off = Number(cv.getBigUint64(r, true)); }
        q += 4 + sz;
      }
      out.push({ name, method, csize, off });
      p += 46 + nl + xl + cl;
    }
    out.read = async en => {
      const lh = new DataView(await file.slice(en.off, en.off + 30).arrayBuffer());
      const start = en.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), raw = file.slice(start, start + en.csize);
      if (en.method === 0) return new Uint8Array(await raw.arrayBuffer());
      if (en.method === 8) return inflate(raw, 'deflate-raw');
      throw new Error('nieobsługiwana kompresja');
    };
    return out;
  };
  // activities.csv z eksportu Stravy: plik → typ, nazwa, data (pola w cudzysłowach mogą mieć przecinki i nowe linie)
  const parseCsv = text => {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  };
  const stravaMeta = text => {
    const rows = parseCsv(String(text).replace(/^\uFEFF/, '')), head = rows.shift() || [], map = new Map();
    const col = (re, def) => { const i = head.findIndex(h => re.test(h)); return i >= 0 ? i : def; };
    const cFile = col(/^filename$|nazwa pliku/i, 12), cType = col(/^activity type$|typ aktywno/i, 3), cName = col(/^activity name$|nazwa aktywno/i, 2);
    for (const r of rows) {
      const fn = (r[cFile] || '').trim();
      if (fn) map.set(fn.split('/').pop().toLowerCase(), { type: r[cType] || '', name: r[cName] || '' });
    }
    return map;
  };
  const TRACK_FILE = /\.(gpx|tcx|fit)(\.gz)?$/i;
  const parseBytes = async (name, bytes, fallbackGroup, meta) => {
    if (/\.gz$/i.test(name)) { bytes = await inflate(bytes, 'gzip'); name = name.slice(0, -3); }
    if (/\.fit$/i.test(name)) return parseFit(bytes, fallbackGroup, meta);
    const text = new TextDecoder().decode(bytes);
    return /\.tcx$/i.test(name) ? parseTcx(text, fallbackGroup, meta) : parseGpx(text, fallbackGroup, meta);
  };
  const isTrackFile = f => TRACK_FILE.test(f.name) || /\.zip$/i.test(f.name);
  // onProgress({ done, total })
  const importFiles = async (files, fallbackGroup, onProgress) => {
    let added = 0, dup = 0, bad = 0, skipped = 0, done = 0;
    const jobs = []; // { name, get(): Promise<Uint8Array>, meta }
    let meta = new Map();
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        let ents;
        try { ents = await zipEntries(f); } catch (e) { bad++; continue; }
        const csv = ents.find(e => /(^|\/)activities\.csv$/i.test(e.name));
        if (csv) try { meta = new Map([...meta, ...stravaMeta(new TextDecoder().decode(await ents.read(csv)))]); } catch (e) {}
        for (const e of ents) if (TRACK_FILE.test(e.name)) jobs.push({ name: e.name, get: () => ents.read(e) });
      } else if (/\.csv$/i.test(f.name)) { try { meta = new Map([...meta, ...stravaMeta(await f.text())]); } catch (e) {} }
      else if (TRACK_FILE.test(f.name)) jobs.push({ name: f.name, get: async () => new Uint8Array(await f.arrayBuffer()) });
    }
    for (const j of jobs) {
      const base = j.name.split('/').pop(), m = meta.get(base.toLowerCase());
      let found = [];
      if (m && kindOf(m.type) != null && kindOf(m.type) < 0) { skipped++; }
      else {
        try { found = await parseBytes(base, await j.get(), fallbackGroup, m ? { type: m.type, name: m.name } : null); } catch (e) { found = []; }
        if (!found.length) bad++;
      }
      for (const t of found) {
        if (t.skip) { skipped++; continue; }
        // ten sam przejazd pobrany już z Intervals albo z innego pliku: ten sam dzień i ta sama długość
        const same = t.date && tracks.some(x => x.date === t.date && x.g === t.g && Math.abs(x.dist - t.dist) < Math.max(150, 0.02 * t.dist));
        if (same || !(await add(t))) dup++; else added++;
      }
      done++;
      if (onProgress && (done % 10 === 0 || done === jobs.length)) onProgress({ done, total: jobs.length });
      if (added && done % 200 === 0) emit();
    }
    emit();
    return { added, dup, bad, skipped, total: jobs.length };
  };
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

  return { tracks, load, importIntervals, importFiles, clear, creds, summary, topTiles, home, heatLayer, segLayer, simplify, parseGpx, parseTcx, parseFit, isTrackFile, groupOf,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    forWorker: () => tracks.map(t => ({ g: t.g, pts: t.pts })) };
})();
