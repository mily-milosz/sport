// Ironroad · Trasy — strona: mapa, edycja trasy, pętle, ślady, trasy z plików GPX, eksport GPX.
// Liczenie tras robi worker (js/worker.js + js/core.js); tu jest tylko stan i rysowanie.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { dist, SURF_PL, CLS_PL } = window.TR;
  const LS = 'ironroad.trasy.';
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(LS + k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const km = (m, d) => (m / 1000).toLocaleString('pl-PL', { minimumFractionDigits: d == null ? 1 : d, maximumFractionDigits: d == null ? 1 : d });
  const pct = v => Math.round(v * 100) + '%';
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const COMPASS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  // tryb: rower albo bieg; nawierzchnia (0 asfalt … 4 teren) osobno dla każdego; rodzaj dróg i przewyższenie — pozycje suwaków
  const MODE = m => m === 'run' ? 'run' : 'bike'; // dawne Szosa / MTB / gravel to rower
  const saved = read('prefs', {});
  if (saved.mode && saved.v !== 2) { // ustawienia sprzed suwaków: Szosa → rower po asfalcie, MTB → rower w teren, „Ruchliwe drogi" → „Rodzaj dróg"
    const m = saved.mode, lk = saved.loopKm || {}, tr = saved.traffic;
    saved.surf = { bike: m === 'mtb' || m === 'gravel' ? 4 : saved.hardRoad === false ? 1 : 0, run: saved.hardRun ? 0 : 2 };
    saved.loopKm = { bike: lk[m === 'run' ? 'road' : m] || lk.road || 60, run: lk.run || 10 };
    saved.roads = tr == null ? 2 : tr >= 0.875 ? 4 : tr >= 0.625 ? 3 : 2;
    saved.mode = MODE(m);
    if (saved.tab !== 'loop') saved.tab = 'route';
    for (const k of ['hardRoad', 'hardRun', 'traffic', 'zgap', 'zang', 'zkm', 'zhome']) delete saved[k];
  }
  const prefs = Object.assign({ mode: 'bike', surf: { bike: 0, run: 2 }, roads: 2, norep: true, mine: false, nov: 0.5, terrain: 0, base: 'osm', heat: true, unr: false,
    color: 'plain', tab: 'route', loopKm: { bike: 60, run: 10 }, loopDir: 'any' }, saved, { v: 2 });
  const savePrefs = () => write('prefs', prefs);
  const styles = read('style', {}); // { 0: wynik analizy dla roweru, 1: dla biegu }
  const grp = () => prefs.mode === 'run' ? 1 : 0;
  const surfNow = () => prefs.surf[prefs.mode];
  const SURF_NAMES = { bike: ['tylko asfalt', 'głównie asfalt', 'mieszana', 'głównie teren', 'teren'], run: ['asfalt i chodniki', 'głównie twarde', 'mieszana', 'głównie teren', 'teren'] };
  const ROADS_T = [-1, -0.5, 0.5, 0.75, 1], ROADS_NAMES = ['główne', 'raczej główne', 'domyślne', 'raczej boczne', 'boczne'];
  // suwak przewyższenia: płasko · domyślne · pagórki · górzysto (w silniku: 1 · 0 · 2 · 3)
  const TER_OF_POS = [1, 0, 2, 3], TER_NAMES = ['płasko · do 0,5%', 'domyślne', 'pagórki · 0,5–1%', 'górzysto · ponad 1%'];

  // ── komunikaty ──
  const toastEl = $('toast');
  let toastT = null, busyN = 0;
  const toast = (text, warn, sticky) => {
    clearTimeout(toastT);
    toastEl.textContent = text; toastEl.hidden = !text; toastEl.classList.toggle('warn', !!warn);
    if (text && !sticky) toastT = setTimeout(() => { if (!busyN) toastEl.hidden = true; }, warn ? 6000 : 3200);
  };
  const progress = label => p => {
    if (p.what === 'map') toast(p.done < p.total ? `Pobieram mapę dróg z OpenStreetMap… ${p.done}/${p.total}` + (p.slow ? ' — serwer jest zajęty, ponawiam, to może potrwać' : '') : label, false, true);
    else toast(`${label} ${Math.round(100 * p.done / p.total)}%`, false, true);
  };
  const busy = async (label, fn) => {
    busyN++; toast(label, false, true);
    try { return await fn(progress(label)); }
    finally { if (!--busyN && !toastEl.classList.contains('warn')) toastEl.hidden = true; }
  };

  // ── worker ──
  // wersja plików: zmieniaj przy każdej zmianie silnika, żeby przeglądarka nie trzymała starych (GitHub Pages: 10 min)
  const VER = '2026-12-19b';
  const worker = new Worker('js/worker.js?v=' + VER);
  const pend = new Map();
  let rpc = 0;
  worker.onmessage = e => {
    const m = e.data, p = pend.get(m.id);
    if (!p) return;
    if (m.progress) { if (p.onProgress) p.onProgress(m.progress); return; }
    pend.delete(m.id);
    if (m.err) p.rej(new Error(m.err)); else p.res(m.res);
  };
  worker.onerror = e => toast('Błąd silnika tras: ' + (e.message || ''), true);
  const call = (cmd, args, onProgress) => new Promise((res, rej) => { const id = ++rpc; pend.set(id, { res, rej, onProgress }); worker.postMessage({ id, cmd, args }); });
  const pushProfile = () => {
    const s = prefs.mine && styles[grp()];
    return call('profile', { mode: prefs.mode, surf: surfNow(), traffic: ROADS_T[prefs.roads], terrain: +prefs.terrain || 0, mCls: s ? s.mCls : null, mSurf: s ? s.mSurf : null });
  };
  // drogi, które kazałeś omijać (np. zarośnięte) — id dróg OSM, zostają w tej przeglądarce
  let blockedIds = read('blocked', []);
  const pushBlocked = () => call('blocked', blockedIds);
  pushBlocked();
  const ropts = avoid => ({ nov: prefs.nov, grp: grp(), rep: prefs.norep ? 3 : 0, avoid: prefs.norep ? avoid || [] : [] });

  // ── mapa ──
  const view = read('view', null), home0 = [52.2297, 21.0122];
  const map = L.map('map', { zoomControl: false, center: view ? view.c : home0, zoom: view ? view.z : 12, doubleClickZoom: false });
  window.__trasy = { map, call, route: () => R }; // do podglądu z konsoli i testów
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  const OSM = '© autorzy <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const BASES = {
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: OSM }),
    cycle: L.tileLayer('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', { maxZoom: 20, subdomains: 'abc', attribution: OSM + ' · styl <a href="https://www.cyclosm.org" target="_blank" rel="noopener">CyclOSM</a>' }),
    sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Zdjęcia © Esri, Maxar, Earthstar Geographics · drogi ' + OSM })
  };
  let baseNow = null;
  const setBase = k => {
    if (!BASES[k]) k = 'osm';
    if (baseNow) map.removeLayer(baseNow);
    baseNow = BASES[k].addTo(map); baseNow.bringToBack();
    prefs.base = k; savePrefs();
    for (const b of $('layers').querySelectorAll('button[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === k);
  };
  $('layers').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) setBase(b.dataset.v); });
  $('locate').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('Ta przeglądarka nie podaje lokalizacji', true);
    navigator.geolocation.getCurrentPosition(p => map.setView([p.coords.latitude, p.coords.longitude], Math.max(map.getZoom(), 14)), () => toast('Nie udało się ustalić lokalizacji', true), { timeout: 8000 });
  });
  map.on('moveend', debounce(() => { const c = map.getCenter(); write('view', { c: [+c.lat.toFixed(5), +c.lng.toFixed(5)], z: map.getZoom() }); }, 500));

  // ── ślady: mapa cieplna i nieprzejechane ──
  let unrSegs = null;
  const heat = Hist.heatLayer(() => grp() ? [false, true] : [true, false]);
  const unrLayer = Hist.segLayer(() => unrSegs, 'rgba(0,150,136,.75)');
  const showHeat = () => { if (prefs.heat && Hist.tracks.length) heat.addTo(map); else map.removeLayer(heat); };
  const refreshUnr = debounce(async () => {
    const info = $('unr-info');
    if (!prefs.unr) { unrSegs = null; map.removeLayer(unrLayer); info.textContent = ''; return; }
    if (map.getZoom() < 12) { unrSegs = null; unrLayer.addTo(map); unrLayer.redraw(); info.textContent = 'Przybliż mapę, żeby zobaczyć drogi, którymi jeszcze nie jechałeś.'; return; }
    const b = map.getBounds();
    try {
      const r = await busy('Szukam nieprzejechanych dróg…', p => call('unridden', { box: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], grp: grp() }, p));
      if (!prefs.unr) return;
      unrSegs = r.segs; unrLayer.addTo(map); unrLayer.redraw();
      info.innerHTML = r.far ? 'Przybliż mapę, żeby zobaczyć drogi, którymi jeszcze nie jechałeś.'
        : r.total ? `W tym widoku jest <b>${km(r.total, 0)} km</b> dróg dla tego trybu — <b>${pct(1 - r.fresh / r.total)}</b> już znasz, zielone są nowe.` : 'W tym widoku nie ma dróg dla tego trybu.';
    } catch (e) { toast(e.message, true); }
  }, 350);
  map.on('moveend', () => { if (prefs.unr) refreshUnr(); });
  const syncTracks = debounce(async () => {
    await call('tracks', Hist.forWorker());
    heat.redraw(); showHeat(); histInfo();
    if (prefs.unr) refreshUnr();
  }, 250);

  // ── trasa ──
  // wps[i] = { lat, lon } · legs[i] łączy wps[i] z wps[i+1] · free[i] = odcinek po prostej
  const R = { wps: [], legs: [], free: [], name: '' };
  const undoStack = [];
  const snapshot = () => ({ wps: R.wps.map(w => ({ lat: w.lat, lon: w.lon })), legs: R.legs.slice(), free: R.free.slice() });
  const restore = s => { R.wps = s.wps.map(w => ({ lat: w.lat, lon: w.lon })); R.legs = s.legs.slice(); R.free = s.free.slice(); };
  const pushUndo = () => { undoStack.push(snapshot()); if (undoStack.length > 80) undoStack.shift(); };
  const lineGroup = L.layerGroup().addTo(map), markGroup = L.layerGroup().addTo(map);
  let cursor = null;

  // barwy nawierzchni jako skala od asfaltu do terenu: twarde chłodne (asfalt grafitowy → beton → kostka → bruk morski),
  // teren ciepły (szuter → żwir → grunt brązowy), piasek żółty, trawa zielona; drewno / metal fioletowe, nieznana szara w kropki
  const SURF_COL = ['#a3abb8', '#263241', '#2c64b5', '#3c9fd0', '#4fbfae', '#f2a23a', '#d4702a', '#8a5226', '#e9d35b', '#4fa35a', '#8e7cc3'];
  const SURF_ORDER = [1, 2, 3, 4, 10, 5, 6, 7, 8, 9, 0];
  const lineColor = (s, free) => {
    if (free) return '#8a94a6';
    if (prefs.color === 'surf') return SURF_COL[s & 15];
    if (prefs.color === 'new') return s & 32 ? '#f27a1f' : '#0f9d77';
    return '#2f6fed';
  };
  const legLatLngs = leg => { const a = []; for (let i = 0; i < leg.pts.length; i += 2) a.push([leg.pts[i], leg.pts[i + 1]]); return a; };

  // chwyć linię i przeciągnij: nowy punkt tam, gdzie go upuścisz (myszką; na telefonie — „Dodaj punkt" w okienku)
  let dragEnd = 0;
  const dragLine = (i, e) => {
    const oe = e.originalEvent;
    if (!oe || oe.button !== 0) return;
    L.DomEvent.stop(e);
    const p0 = map.mouseEventToContainerPoint(oe);
    let ghost = null, last = null;
    map.dragging.disable();
    const move = ev => {
      const p = map.mouseEventToContainerPoint(ev);
      if (!ghost && p.distanceTo(p0) < 6) return;
      last = map.containerPointToLatLng(p);
      if (!ghost) ghost = L.marker(last, { interactive: false, icon: L.divIcon({ className: 'tr-wp mid', iconSize: [14, 14] }) }).addTo(markGroup);
      else ghost.setLatLng(last);
    };
    const up = () => {
      L.DomEvent.off(document, 'mousemove', move); L.DomEvent.off(document, 'mouseup', up);
      map.dragging.enable();
      if (ghost) { dragEnd = Date.now(); ghost.remove(); insertPoint(i, last); }
    };
    L.DomEvent.on(document, 'mousemove', move); L.DomEvent.on(document, 'mouseup', up);
  };
  // klik w linię: jaka to droga, wstaw punkt, omiń drogę
  const nearestSeg = (leg, ll) => {
    let best = 0, bd = Infinity;
    const p = map.latLngToLayerPoint(ll);
    for (let j = 0; j + 3 < leg.pts.length; j += 2) {
      const a = map.latLngToLayerPoint([leg.pts[j], leg.pts[j + 1]]), b = map.latLngToLayerPoint([leg.pts[j + 2], leg.pts[j + 3]]);
      const d = L.LineUtil.pointToSegmentDistance(p, a, b);
      if (d < bd) { bd = d; best = j / 2; }
    }
    return best;
  };
  const segPopup = async (i, ll) => {
    const leg = R.legs[i];
    if (!leg || !leg.ok) return;
    const box = L.DomUtil.create('div', 'tr-pop'), info = L.DomUtil.create('p', 'tr-pop-info', box);
    const add = L.DomUtil.create('button', 'tr-btn', box);
    add.type = 'button'; add.textContent = 'Dodaj punkt tutaj';
    add.onclick = () => { map.closePopup(); insertPoint(i, ll); };
    const pop = L.popup({ offset: [0, -4] }).setLatLng(ll).setContent(box).openOn(map);
    if (leg.free) { info.textContent = leg.gpx ? 'Odcinek z pliku — tu nie ma drogi na mapie' : 'Odcinek po prostej'; return; }
    const e = leg.edges && leg.edges.length ? leg.edges[Math.min(nearestSeg(leg, ll), leg.edges.length - 1)] : -1;
    const w = e >= 0 ? await call('wayInfo', { e }).catch(() => null) : null;
    if (!w) { info.textContent = 'Przelicz trasę (np. zmień tryb tam i z powrotem), żeby móc omijać drogi.'; pop.update(); return; }
    const sf = w.surf & 15;
    const nm = CLS_PL[w.cls] || 'droga';
    info.innerHTML = `<b>${nm[0].toUpperCase() + nm.slice(1)}</b><br>nawierzchnia: ${sf ? SURF_PL[sf] + (w.surf & 16 ? ' <small>(zgaduję z klasy drogi)</small>' : '') : 'nieznana'}`;
    const skip = L.DomUtil.create('button', 'tr-btn', box);
    skip.type = 'button'; skip.textContent = 'Omiń tę drogę';
    skip.title = 'Np. zarośnięta albo nieprzejezdna — nie poprowadzę nią więcej (lista w „Opcjach trasy")';
    skip.onclick = async () => {
      map.closePopup();
      if (!blockedIds.includes(w.id)) { blockedIds.push(w.id); write('blocked', blockedIds); }
      await pushBlocked(); blockedInfo();
      pushUndo();
      const hit = [];
      R.legs.forEach((l, k) => { if (l && l.ok && l.edges && Array.prototype.includes.call(l.edges, e)) hit.push(k); });
      for (const k of hit.length ? hit : [i]) await routeRange(k, k);
      toast('Omijam tę drogę — trasa poszła inaczej.');
    };
    pop.update();
  };
  const blockedInfo = () => {
    const el = $('blk'); if (!el) return;
    el.hidden = !blockedIds.length;
    $('blk-n').textContent = blockedIds.length === 1 ? '1 drogę' : blockedIds.length + (blockedIds.length % 10 >= 2 && blockedIds.length % 10 <= 4 && (blockedIds.length % 100 < 10 || blockedIds.length % 100 >= 20) ? ' drogi' : ' dróg');
  };

  const render = () => {
    lineGroup.clearLayers(); markGroup.clearLayers();
    R.legs.forEach((leg, i) => {
      const a = R.wps[i], b = R.wps[i + 1];
      if (!leg || leg.pending) { L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#8a94a6', weight: 3, dashArray: '2 7', interactive: false }).addTo(lineGroup); return; }
      if (!leg.ok) { L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#d64545', weight: 3, dashArray: '6 7', interactive: false }).addTo(lineGroup); return; }
      const ll = legLatLngs(leg);
      L.polyline(ll, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(lineGroup);
      // kolejne kawałki tego samego wyglądu jako jedna linia; przy barwie nawierzchni: nieznana w kropki, przyjęta z klasy drogi jaśniej
      const look = v => { const surf = prefs.color === 'surf' && !leg.free; return lineColor(v, leg.free) + '|' + (leg.free ? '7 7' : surf && !(v & 15) ? '1 8' : '') + '|' + (surf && v & 16 ? 0.6 : 0.95); };
      let from = 0, cur = look(leg.surf[0]);
      for (let s = 1; s <= leg.surf.length; s++) {
        const c = s < leg.surf.length ? look(leg.surf[s]) : null;
        if (c !== cur) { const [color, dash, op] = cur.split('|'); L.polyline(ll.slice(from, s + 1), { color, weight: 4.5, opacity: +op, interactive: false, dashArray: dash || null, lineCap: dash === '1 8' ? 'round' : undefined }).addTo(lineGroup); from = s; cur = c; }
      }
      L.polyline(ll, { color: '#000', weight: 18, opacity: 0, className: 'tr-hit' }).addTo(lineGroup)
        .on('mousedown', e => dragLine(i, e))
        .on('click', e => { L.DomEvent.stop(e); if (Date.now() - dragEnd < 400) return; segPopup(i, e.latlng); });
    });
    const n = R.wps.length;
    R.wps.forEach((w, k) => {
      const first = k === 0, last = k === n - 1 && n > 1, closing = last && dist(w.lat, w.lon, R.wps[0].lat, R.wps[0].lon) < 15;
      if (closing) return; // meta w miejscu startu: jeden znacznik wystarczy
      const cls = first ? 'start' : last ? 'end' : 'mid', size = first || last ? 22 : 14;
      const m = L.marker([w.lat, w.lon], { draggable: true, autoPan: true, zIndexOffset: first || last ? 500 : 0,
        icon: L.divIcon({ className: 'tr-wp ' + cls, iconSize: [size, size], html: first ? 'S' : last ? 'M' : '' }) }).addTo(markGroup);
      m.on('dragend', () => { const p = m.getLatLng(); movePoint(k, p); });
      m.on('click', e => {
        L.DomEvent.stop(e);
        const box = L.DomUtil.create('div', 'tr-pop'), del = L.DomUtil.create('button', 'tr-btn', box);
        del.type = 'button'; del.textContent = 'Usuń punkt';
        del.onclick = () => { map.closePopup(); removePoint(k); };
        if (!first && k < n - 1) { const st = L.DomUtil.create('button', 'tr-btn', box); st.type = 'button'; st.textContent = 'Zakończ tutaj'; st.onclick = () => { map.closePopup(); pushUndo(); R.wps.length = k + 1; R.legs.length = k; R.free.length = k; changed(); }; }
        L.popup({ offset: [0, -6] }).setLatLng(m.getLatLng()).setContent(box).openOn(map);
      });
    });
  };

  const totals = () => {
    let d = 0, routed = 0, fresh = 0, pending = false, failed = 0;
    const surf = new Float64Array(33);
    for (const leg of R.legs) {
      if (!leg || leg.pending) { pending = true; continue; }
      if (!leg.ok) { failed++; continue; }
      d += leg.dist;
      if (leg.free) { surf[32] += leg.dist; continue; }
      routed += leg.dist; fresh += leg.fresh;
      for (let s = 0; s < leg.surf.length; s++) surf[leg.surf[s] & 31] += dist(leg.pts[2 * s], leg.pts[2 * s + 1], leg.pts[2 * s + 2], leg.pts[2 * s + 3]);
    }
    return { d, routed, fresh, surf, pending, failed };
  };
  const allPts = () => {
    const out = [];
    for (const leg of R.legs) if (leg && leg.ok) for (let i = out.length ? 2 : 0; i < leg.pts.length; i += 2) out.push(leg.pts[i], leg.pts[i + 1]);
    return Float64Array.from(out);
  };

  let prof = null, profSeq = 0;
  const fmtTime = s => { const m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
  const grade = v => v.toLocaleString('pl-PL', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%';
  const summarize = () => {
    const t = totals(), has = R.legs.length > 0;
    $('sum').hidden = !R.wps.length;
    $('quick').textContent = has ? km(t.d) + ' km' : '';
    $('s-km').textContent = has ? km(t.d) : '–';
    const hs = Hist.summary(grp());
    $('s-new').textContent = hs && t.routed > 0 ? pct(t.fresh / t.routed) : '–';
    // prędkość: z Twoich śladów albo typowa; w teren rowerem wolniej (na „teren” ok. 0,7 szosowej)
    const slow = grp() ? 1 : 1 - 0.075 * surfNow();
    let v = (hs && hs.speed ? hs.speed : grp() ? 2.9 : 7.2) * slow;
    const gain = prof ? prof.gain : 0;
    $('s-up').textContent = prof ? Math.round(prof.gain).toLocaleString('pl-PL') : '–';
    // średnie nachylenie całej trasy (podjazdy / dystans) i jaki to teren w progach z ustawień
    const avg = prof && t.d > 500 ? 100 * prof.gain / t.d : null;
    $('s-up-t').innerHTML = avg == null ? 'm w górę' : `m w górę<br>${grade(avg)} · ${avg <= 0.5 ? 'płasko' : avg <= 1 ? 'pagórki' : 'górzysto'}`;
    $('s-time').textContent = t.d > 0 ? '~' + fmtTime(t.d / v * (1 + (t.d ? gain / t.d : 0) * (grp() ? 6 : 8))) : '–';
    // pasek nawierzchni w kolejności skali (od asfaltu do terenu): tag z OSM albo — jaśniej — nawierzchnia przyjęta z klasy drogi
    const rows = [];
    for (const k of SURF_ORDER) for (const i of [k, k | 16]) if (t.surf[i] > 0) rows.push({ name: SURF_PL[k] + (i & 16 ? ' (wg klasy drogi)' : ''), col: SURF_COL[k], op: i & 16 ? 0.55 : 1, m: t.surf[i] });
    if (t.surf[32] > 0) rows.push({ name: 'poza drogami z mapy', col: '#8a94a6', op: 0.5, m: t.surf[32] });
    $('s-surf').innerHTML = rows.map(r => `<i style="width:${(100 * r.m / t.d).toFixed(2)}%;background:${r.col};opacity:${r.op}" title="${esc(r.name)}"></i>`).join('');
    const top = rows.slice().sort((a, b) => b.m - a.m).slice(0, 6);
    $('s-legend').innerHTML = rows.filter(r => top.includes(r)).map(r => `<li><i style="background:${r.col};opacity:${r.op}"></i>${esc(r.name)} <b>${r.m >= 950 ? km(r.m) + ' km' : Math.round(r.m / 10) * 10 + ' m'}</b></li>`).join('');
    for (const id of ['undo', 'close', 'reverse', 'clear', 'gpx', 'save']) $(id).disabled = id === 'undo' ? !undoStack.length : id === 'clear' ? !R.wps.length : id === 'close' ? R.wps.length < 2 : !has;
    if (t.failed) toast('Między niektórymi punktami nie ma drogi dozwolonej w tym trybie — przesuń punkt albo poluzuj ustawienia.', true);
    drawProfile();
  };

  // profil wysokości (i pod nim pasek nawierzchni)
  const drawProfile = () => {
    const c = $('prof'), wrap = $('prof-wrap');
    wrap.hidden = !prof;
    if (!prof) return;
    const w = c.clientWidth || 320, h = 120, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext('2d'), cs = getComputedStyle(document.documentElement);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const D = prof.d[prof.d.length - 1], lo = Math.floor(prof.min / 10) * 10, hi = Math.max(lo + 30, Math.ceil(prof.max / 10) * 10), top = 14, bot = h - 16;
    const X = d => d / D * w, Y = v => bot - (v - lo) / (hi - lo) * (bot - top);
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath(); ctx.moveTo(0, bot);
    for (let i = 0; i < prof.d.length; i++) ctx.lineTo(X(prof.d[i]), Y(prof.h[i]));
    ctx.lineTo(w, bot); ctx.closePath();
    ctx.fillStyle = cs.getPropertyValue('--acc-soft') || 'rgba(47,127,196,.12)'; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < prof.d.length; i++) i ? ctx.lineTo(X(prof.d[i]), Y(prof.h[i])) : ctx.moveTo(X(prof.d[i]), Y(prof.h[i]));
    ctx.strokeStyle = cs.getPropertyValue('--acc') || '#2f7fc4'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke();
    let x = 0;
    for (const leg of R.legs) {
      if (!leg || !leg.ok) continue;
      for (let s = 0; s < leg.surf.length; s++) {
        const l = dist(leg.pts[2 * s], leg.pts[2 * s + 1], leg.pts[2 * s + 2], leg.pts[2 * s + 3]);
        ctx.fillStyle = leg.free ? '#8a94a6' : SURF_COL[leg.surf[s] & 15];
        ctx.fillRect(X(x), bot + 3, Math.max(0.6, X(l)), 4); x += l;
      }
    }
    ctx.fillStyle = cs.getPropertyValue('--muted') || '#667085'; ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'left'; ctx.fillText(Math.round(prof.max) + ' m', 2, 10); ctx.fillText(Math.round(prof.min) + ' m', 2, bot - 3);
    ctx.textAlign = 'right'; ctx.fillText(km(D) + ' km', w - 2, h - 1);
    prof.X = X; prof.Y = Y; prof.w = w;
  };
  const hoverProfile = e => {
    if (!prof || !prof.w) return;
    const r = $('prof').getBoundingClientRect(), d = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * prof.d[prof.d.length - 1];
    let i = 0; while (i < prof.d.length - 1 && prof.d[i] < d) i++;
    const j = Math.max(0, i - 2), k = Math.min(prof.d.length - 1, i + 2), slope = prof.d[k] > prof.d[j] ? (prof.h[k] - prof.h[j]) / (prof.d[k] - prof.d[j]) * 100 : 0;
    $('prof-tip').hidden = false;
    $('prof-tip').textContent = `${km(prof.d[i])} km · ${Math.round(prof.h[i])} m · ${slope >= 0 ? '+' : ''}${slope.toFixed(1)}%`;
    const p = [prof.pts[2 * i], prof.pts[2 * i + 1]];
    if (!cursor) cursor = L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#12161c', fillOpacity: 1, interactive: false }).addTo(map); else cursor.setLatLng(p);
  };
  $('prof').addEventListener('pointermove', hoverProfile);
  $('prof').addEventListener('pointerdown', hoverProfile);
  $('prof').addEventListener('pointerleave', () => { $('prof-tip').hidden = true; if (cursor) { map.removeLayer(cursor); cursor = null; } });

  const loadProfile = debounce(async () => {
    const seq = ++profSeq, t = totals();
    if (t.pending || t.d < 50) { if (!t.pending) { prof = null; summarize(); } return; }
    const p = await Elev.profile(allPts(), t.d).catch(() => null);
    if (seq !== profSeq) return;
    prof = p; summarize();
  }, 350);
  const saveDraft = debounce(() => { IDB.put('kv', 'draft', pack()).catch(() => {}); }, 700);
  let afterChange = null; // pętla: zaznaczenie wariantu na liście i przegląd wszystkich (ustawia sekcja pętli)
  const changed = () => { render(); summarize(); loadProfile(); saveDraft(); if (afterChange) afterChange(); };

  // policz odcinki i0…i1; wynik trafia tylko do tych, które w międzyczasie nie zniknęły (bilety)
  const routeRange = async (i0, i1) => {
    i0 = Math.max(0, i0); i1 = Math.min(R.legs.length - 1, i1);
    if (i1 < i0) { changed(); return; }
    const tickets = [];
    for (let i = i0; i <= i1; i++) tickets.push(R.legs[i] = { pending: true });
    changed();
    const wps = R.wps.slice(i0, i1 + 2).map(w => [w.lat, w.lon]);
    const avoid = R.legs.filter((l, i) => (i < i0 || i > i1) && l && l.ok && l.edges && l.edges.length).map(l => l.edges);
    try {
      const legs = await busy('Układam trasę…', p => call('route', { wps, free: R.free.slice(i0, i1 + 1), o: ropts(avoid) }, p));
      legs.forEach((leg, k) => {
        const i = R.legs.indexOf(tickets[k]);
        if (i < 0) return;
        R.legs[i] = leg;
        if (leg.ok && !leg.free) { // punkty przyklejają się do drogi
          if (i === 0 || R.free[i - 1] || !(R.legs[i - 1] && R.legs[i - 1].ok)) { R.wps[i].lat = leg.a[0]; R.wps[i].lon = leg.a[1]; }
          R.wps[i + 1].lat = leg.b[0]; R.wps[i + 1].lon = leg.b[1];
        }
      });
    } catch (e) {
      tickets.forEach(t => { const i = R.legs.indexOf(t); if (i >= 0) R.legs[i] = { ok: false, why: 'error' }; });
      toast(e.message, true);
    }
    changed();
  };
  const routeAll = () => routeRange(0, R.legs.length - 1);
  // tylko brakujące odcinki (te z pliku GPX zostają, jak były)
  const routeMissing = async () => {
    const runs = [];
    let s0 = -1;
    R.legs.forEach((l, i) => { if (!l) { if (s0 < 0) s0 = i; } else if (s0 >= 0) { runs.push([s0, i - 1]); s0 = -1; } });
    if (s0 >= 0) runs.push([s0, R.legs.length - 1]);
    if (!runs.length) return changed();
    for (const [a, b] of runs) await routeRange(a, b);
  };
  const keepFile = () => R.legs.map(l => l && l.gpx ? l : null);
  // odcinek z pliku w drugą stronę
  const revLeg = l => {
    const n = l.pts.length / 2, pts = new Float64Array(l.pts.length);
    for (let k = 0; k < n; k++) { pts[2 * k] = l.pts[2 * (n - 1 - k)]; pts[2 * k + 1] = l.pts[2 * (n - 1 - k) + 1]; }
    return Object.assign({}, l, { pts, cls: l.cls.slice().reverse(), surf: l.surf.slice().reverse(), edges: l.edges.slice().reverse(), a: l.b, b: l.a });
  };

  const addPoint = ll => {
    pushUndo();
    R.wps.push({ lat: ll.lat, lon: ll.lng });
    if (R.wps.length > 1) { R.legs.push(null); R.free.push(!!$('free').checked); routeRange(R.legs.length - 1, R.legs.length - 1); } else changed();
  };
  const insertPoint = (i, ll) => { pushUndo(); R.wps.splice(i + 1, 0, { lat: ll.lat, lon: ll.lng }); R.legs.splice(i, 1, null, null); R.free.splice(i, 1, R.free[i], R.free[i]); routeRange(i, i + 1); };
  const movePoint = (k, ll) => { pushUndo(); R.wps[k] = { lat: ll.lat, lon: ll.lng }; if (!R.legs.length) return changed(); routeRange(k - 1, k); };
  const removePoint = k => {
    pushUndo();
    R.wps.splice(k, 1);
    if (k === 0) { R.legs.shift(); R.free.shift(); changed(); }
    else if (k === R.wps.length) { R.legs.pop(); R.free.pop(); changed(); }
    else { R.legs.splice(k - 1, 2, null); R.free.splice(k - 1, 2, R.free[k - 1] && R.free[k]); routeRange(k - 1, k - 1); }
  };
  const clearRoute = () => { if (cands.length) { cands = []; showCands(-1); } if (!R.wps.length) return; pushUndo(); R.wps = []; R.legs = []; R.free = []; R.name = ''; $('name').value = ''; prof = null; changed(); };
  const setRoute = (wps, legs, free) => { R.wps = wps.map(p => ({ lat: p[0], lon: p[1] })); R.legs = legs.slice(); R.free = free || legs.map(() => false); changed(); };
  const fit = () => { const p = allPts(); if (p.length < 4) return; const b = L.latLngBounds([]); for (let i = 0; i < p.length; i += 2) b.extend([p[i], p[i + 1]]); map.fitBounds(b, { padding: [40, 40], maxZoom: 15 }); };

  $('undo').addEventListener('click', () => { const s = undoStack.pop(); if (s) { restore(s); changed(); } });
  $('clear').addEventListener('click', clearRoute);
  $('close').addEventListener('click', () => { if (R.wps.length > 1) addPoint({ lat: R.wps[0].lat, lng: R.wps[0].lon }); });
  $('reverse').addEventListener('click', () => { if (R.legs.length) { pushUndo(); R.wps.reverse(); R.free.reverse(); R.legs = R.legs.reverse().map(l => l && l.gpx ? revLeg(l) : null); routeMissing(); } });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('undo').click(); } });

  // ── zapis, eksport ──
  const pack = () => ({ name: R.name, mode: prefs.mode, wps: R.wps.map(w => [w.lat, w.lon]), free: R.free.slice(),
    legs: R.legs.map(l => l && l.ok ? { ok: true, free: !!l.free, gpx: !!l.gpx, pts: l.pts, cls: l.cls, surf: l.surf, dist: l.dist, fresh: l.fresh, a: l.a, b: l.b } : null) });
  // numery krawędzi grafu są ważne tylko w bieżącej sesji — po wczytaniu trasa zachowuje kształt, ale „nie powtarzaj" jej nie widzi
  const unpack = p => { R.name = p.name || ''; $('name').value = R.name; setRoute(p.wps, p.legs.map(l => l ? Object.assign({}, l, { edges: new Int32Array(0) }) : null), p.free); if (R.legs.some(l => !l)) routeMissing(); };
  const gpxText = async name => {
    const pts = allPts();
    let ele = null;
    try { ele = await Elev.at(pts); } catch (e) {}
    const rows = [];
    for (let i = 0; i < pts.length; i += 2) rows.push(`<trkpt lat="${pts[i].toFixed(6)}" lon="${pts[i + 1].toFixed(6)}">${ele && isFinite(ele[i / 2]) ? `<ele>${ele[i / 2].toFixed(1)}</ele>` : ''}</trkpt>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Ironroad Trasy" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${esc(name)}</name></metadata>\n<trk><name>${esc(name)}</name><type>${grp() ? 'running' : 'cycling'}</type><trkseg>\n${rows.join('\n')}\n</trkseg></trk>\n</gpx>\n`;
  };
  const defaultName = () => { const t = totals(), d = new Date(); return `${prefs.mode === 'run' ? 'Bieg' : 'Rower'} ${km(t.d, 0)} km · ${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`; };
  $('name').addEventListener('input', () => { R.name = $('name').value; saveDraft(); });
  $('gpx').addEventListener('click', async () => {
    const name = R.name.trim() || defaultName(), text = await busy('Przygotowuję GPX…', () => gpxText(name));
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/gpx+xml' }));
    a.href = url; a.download = name.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().replace(/\s+/g, '-') + '.gpx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  // ── trasa z pliku GPX z innej strony (Strava, Komoot, Garmin…): dopasowana do dróg z mapy, zostaje taka jak w pliku ──
  // linia prosto z pliku (gdy mapy dróg nie dało się pobrać): odcinki po ~3 km, każdy jak „poza drogami"
  const fileLegs = pts => {
    const legs = [];
    let cur = [pts[0], pts[1]], d = 0;
    const close = () => { const m = cur.length / 2 - 1; legs.push({ ok: true, free: true, gpx: true, pts: Float64Array.from(cur), cls: new Uint8Array(m).fill(16), surf: new Uint8Array(m), edges: new Int32Array(0), dist: d, fresh: 0, a: [cur[0], cur[1]], b: [cur[cur.length - 2], cur[cur.length - 1]] }); };
    for (let i = 2; i + 1 < pts.length; i += 2) {
      d += dist(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]); cur.push(pts[i], pts[i + 1]);
      if (d >= 3000 && i + 2 < pts.length) { close(); cur = [pts[i], pts[i + 1]]; d = 0; }
    }
    if (cur.length >= 4) close();
    return legs;
  };
  // trasa do planowania z punktów [lat, lon, …]: dopasowana do dróg z mapy, zostaje taka jak w pliku
  const loadRoute = async (g, extra) => {
    if (prefs.tab !== 'route') { prefs.tab = 'route'; savePrefs(); syncControls(); drawCands(); }
    if (g.mode && g.mode !== prefs.mode) { prefs.mode = g.mode; savePrefs(); syncControls(); heat.redraw(); histInfo(); await pushProfile(); }
    let r = null, why = '';
    try { r = await busy('Dopasowuję trasę z pliku do dróg…', p => call('match', { pts: Float64Array.from(g.pts), o: { grp: grp() } }, p)); }
    catch (e) { why = e.message; }
    if (!r) { const legs = fileLegs(g.pts); r = { legs, wps: [legs[0].a].concat(legs.map(l => l.b)), dist: legs.reduce((a, l) => a + l.dist, 0) }; }
    if (cands.length) { cands = []; showCands(-1); }
    pushUndo();
    R.name = g.name; $('name').value = R.name;
    if (prefs.color === 'plain') { prefs.color = 'surf'; savePrefs(); syncControls(); } // od razu widać nawierzchnię
    if ($('panel').classList.contains('folded')) { $('panel').classList.remove('folded'); setTimeout(() => map.invalidateSize(), 50); }
    if (r.sparse) { setRoute(r.wps, r.wps.slice(1).map(() => null)); fit(); await routeAll(); toast(`Wczytano „${R.name}” — w pliku są tylko punkty po drodze, więc trasę między nimi ułożyłem sam.`); return; }
    setRoute(r.wps, r.legs, r.legs.map(l => !!l.free)); fit();
    const off = r.legs.reduce((a, l) => a + (l.free ? l.dist : 0), 0);
    if (why) return toast(`Wczytano „${R.name}” jako linię z pliku — mapy dróg nie udało się pobrać (${why}), więc bez nawierzchni.`, true);
    toast(`Wczytano „${R.name}” do planowania` + (off > 50 ? ` — ${km(off)} km poza drogami z mapy (szara linia).` : '.') + (extra || ''), off > 0.25 * r.dist);
  };
  // plik: GPX, TCX albo KML (UTF-8 albo UTF-16); FIT to plik binarny z zegarka — tego nie czytam
  const importRoute = async files => {
    const list = [...files], f = list.find(x => /\.(gpx|tcx|kml)$/i.test(x.name)) || list[0];
    if (!f) return;
    let g = null;
    try {
      const u = new Uint8Array(await f.arrayBuffer());
      if (u.length > 12 && String.fromCharCode(u[8], u[9], u[10], u[11]) === '.FIT') return toast('To plik FIT z zegarka — pobierz trasę jako GPX (w Stravie: „Eksportuj GPX”).', true);
      const enc = u[0] === 0xFF && u[1] === 0xFE ? 'utf-16le' : u[0] === 0xFE && u[1] === 0xFF ? 'utf-16be' : 'utf-8';
      g = TR.parseRouteGpx(new TextDecoder(enc).decode(u));
    } catch (e) {}
    if (!g || g.pts.length < 4) return toast('W tym pliku nie ma trasy (czytam GPX, TCX i KML).', true);
    g.name = g.name || f.name.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim();
    await loadRoute(g, list.length > 1 ? ' Wziąłem pierwszy plik.' : '');
  };
  $('r-file').addEventListener('change', e => { importRoute(e.target.files); e.target.value = ''; });
  $('import').addEventListener('click', () => $('r-file').click());

  const listSaved = async () => {
    const rows = (await IDB.all('routes').catch(() => [])).sort((a, b) => b.at - a.at);
    $('saved').hidden = !rows.length;
    $('saved-list').innerHTML = rows.map(r => `<li><button type="button" class="tr-open" data-id="${esc(r.id)}">${esc(r.name)}<small>${km(r.dist)} km${r.gain ? ' · ' + Math.round(r.gain) + ' m' : ''}</small></button><button type="button" class="tr-del" data-id="${esc(r.id)}" aria-label="Usuń trasę ${esc(r.name)}">×</button></li>`).join('');
  };
  $('save').addEventListener('click', async () => {
    const p = pack(), t = totals();
    p.name = R.name.trim() || defaultName(); p.id = 'r' + Date.now(); p.at = Date.now(); p.dist = t.d; p.gain = prof ? prof.gain : null;
    await IDB.put('routes', p.id, p);
    toast('Zapisano „' + p.name + '"'); listSaved();
  });
  $('saved-list').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    if (b.classList.contains('tr-del')) { await IDB.del('routes', b.dataset.id); return listSaved(); }
    const p = await IDB.get('routes', b.dataset.id);
    if (!p) return;
    pushUndo();
    if (p.mode && MODE(p.mode) !== prefs.mode) { prefs.mode = MODE(p.mode); savePrefs(); syncControls(); await pushProfile(); }
    unpack(p); fit();
  });

  // ── pętla ──
  // warianty: wszystkie naraz na mapie, każdy w swoim kolorze; wybrany — jak zwykła trasa (rodzaje dróg),
  // kliknięty ponownie — z powrotem wszystkie
  const CAND_COL = ['#f27a1f', '#2f6fed', '#1f9d55', '#9b51e0'];
  const candGroup = L.layerGroup().addTo(map);
  let cands = [], candSel = -1;
  const showCands = sel => {
    candSel = sel;
    const known = !!Hist.summary(grp());
    $('l-res').innerHTML = cands.map((c, i) => `<li><button type="button" data-i="${i}" aria-pressed="${i === sel}"><b>${km(c.dist)} km · ${COMPASS16[Math.round(c.dir / 22.5) % 16]}</b><span>${known ? pct(c.fresh) + ' nowych dróg · ' : ''}powtórki ${pct(c.rep)}${c.up != null ? ' · śr. ' + grade(100 * c.up / c.dist) : ''}</span><i class="tr-sw" style="background:${CAND_COL[i % CAND_COL.length]}"></i></button></li>`).join('');
    drawCands();
  };
  const drawCands = () => {
    candGroup.clearLayers();
    if (R.legs.length || !cands.length || tabNow() !== 'loop') return;
    cands.forEach((c, i) => {
      const col = CAND_COL[i % CAND_COL.length];
      for (const leg of c.legs) {
        const ll = legLatLngs(leg);
        L.polyline(ll, { color: '#fff', weight: 7, opacity: 0.85, interactive: false }).addTo(candGroup);
        L.polyline(ll, { color: col, weight: 4, opacity: 0.95, interactive: false }).addTo(candGroup);
        L.polyline(ll, { color: '#000', weight: 18, opacity: 0, className: 'tr-pick' }).addTo(candGroup).on('click', e => { L.DomEvent.stop(e); pickCand(i); });
      }
    });
  };
  const fitCands = () => {
    const b = L.latLngBounds([]);
    for (const c of cands) for (const l of c.legs) for (let j = 0; j < l.pts.length; j += 2) b.extend([l.pts[j], l.pts[j + 1]]);
    if (b.isValid()) map.fitBounds(b, { padding: [40, 40], maxZoom: 15 });
  };
  // przegląd: na trasie tylko start, warianty rysuje drawCands
  const candOverview = () => {
    const s = cands[0].wps[0];
    R.wps = [{ lat: s[0], lon: s[1] }]; R.legs = []; R.free = []; prof = null;
    showCands(-1); changed(); fitCands();
  };
  const pickCand = i => {
    const c = cands[i]; if (!c) return;
    pushUndo();
    if (i === candSel) return candOverview();
    if (prefs.color === 'plain') { prefs.color = 'surf'; savePrefs(); syncControls(); } // wybrana pętla: od razu widać rodzaje dróg
    setRoute(c.wps, c.legs); showCands(i); fit();
  };
  // po każdej zmianie trasy (też cofnij): który wariant jest na mapie; przegląd, gdy żadnej pętli nie ma
  afterChange = () => {
    if (!cands.length) return;
    const k = cands.findIndex(c => R.legs.length === c.legs.length && c.legs.every((l, j) => R.legs[j] === l));
    if (k !== candSel) showCands(k); else drawCands();
  };
  $('l-res').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) pickCand(+b.dataset.i); });
  $('l-go').addEventListener('click', async () => {
    const s = R.wps[0], L_ = Math.max(2, Math.min(300, +$('l-km').value || 0));
    if (!s) return toast('Najpierw kliknij na mapie miejsce startu.', true);
    prefs.loopKm[prefs.mode] = L_; savePrefs();
    $('l-go').disabled = true;
    try {
      const res = await busy('Układam pętle…', p => call('loop', { start: { lat: s.lat, lon: s.lon }, dist: L_ * 1000, dir: prefs.loopDir === 'any' ? null : +prefs.loopDir, nov: prefs.nov, grp: grp() }, p));
      if (!res.length) return toast('Nie udało się ułożyć pętli z tego miejsca — spróbuj innego startu albo trybu.', true);
      cands = res; pushUndo(); candOverview();
      // średnie nachylenie każdego wariantu — z tego samego profilu co podsumowanie, żeby liczby się zgadzały
      const mine = cands;
      for (const c of mine) {
        const ll = []; for (const l of c.legs) for (let j = 0; j < l.pts.length; j++) ll.push(l.pts[j]);
        Elev.profile(ll, c.dist).then(p => { if (p && cands === mine) { c.up = p.gain; showCands(candSel); } }).catch(() => {});
      }
    } catch (e) { toast(e.message, true); } finally { $('l-go').disabled = false; }
  });
  $('l-km').addEventListener('change', () => { const v = +$('l-km').value; if (v >= 2 && v <= 300) { prefs.loopKm[prefs.mode] = v; savePrefs(); } });
  // kierunek: 8 kawałków tortu (środek każdego na swoim kierunku); środek tortu — dowolny kierunek
  $('rose').innerHTML = (() => {
    const C = 100, R1 = 98, R0 = 34, P = (a, r) => (C + r * Math.sin(a * Math.PI / 180)).toFixed(1) + ' ' + (C - r * Math.cos(a * Math.PI / 180)).toFixed(1);
    let s = '<svg viewBox="0 0 200 200">';
    COMPASS.forEach((t, i) => {
      const a = i * 45, a0 = a - 22.5, a1 = a + 22.5, [x, y] = P(a, (R0 + R1) / 2).split(' ');
      s += `<g data-v="${a}" role="button" tabindex="0" aria-label="${t}"><path d="M${P(a0, R0)}L${P(a0, R1)}A${R1} ${R1} 0 0 1 ${P(a1, R1)}L${P(a1, R0)}A${R0} ${R0} 0 0 0 ${P(a0, R0)}Z"/><text x="${x}" y="${y}">${t}</text></g>`;
    });
    return s + `<g class="any" data-v="any" role="button" tabindex="0" aria-label="dowolny kierunek"><title>dowolny kierunek</title><circle cx="${C}" cy="${C}" r="${R0 - 3}"/></g></svg>`;
  })();
  const pickDir = el => { const b = el && el.closest('[data-v]'); if (!b) return; prefs.loopDir = b.dataset.v; savePrefs(); syncControls(); };
  $('rose').addEventListener('click', e => pickDir(e.target));
  $('rose').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickDir(e.target); } });

  // ── klik w mapę zależy od zakładki ──
  const tabNow = () => prefs.tab;
  map.on('click', e => {
    if ($('q-res').hidden === false) { $('q-res').hidden = true; return; }
    if (tabNow() === 'loop') {
      if (R.legs.some(l => l && l.ok)) { toast('Pętla już jest — popraw ją, przeciągając linię, albo kliknij „Wyczyść", żeby zacząć od nowa.'); return; }
      if (cands.length && !R.legs.length) { toast('Wybierz pętlę — kliknij ją na mapie albo na liście. „Wyczyść" zaczyna od nowa.'); return; }
      pushUndo(); R.wps = [{ lat: e.latlng.lat, lon: e.latlng.lng }]; R.legs = []; R.free = []; cands = []; showCands(-1); changed();
    } else addPoint(e.latlng);
  });

  // ── ślady ──
  const histInfo = () => {
    const b = Hist.summary(0), f = Hist.summary(1), part = (s, what) => s ? `<b>${s.n}</b> ${what} (${km(s.total, 0)} km, zwykle ${km(s.med, 0)} km, ${pct(s.loops)} to pętle)` : '';
    const parts = [part(b, 'przejazdów'), part(f, 'biegów i marszów')].filter(Boolean);
    $('h-info').innerHTML = parts.length ? 'Mam ' + parts.join(' i ') + '.' : 'Nie mam jeszcze żadnych Twoich śladów. Pobierz je z Intervals.icu albo dodaj przejechane z plików GPX (np. z eksportu Stravy) — wtedy pokażę mapę cieplną i poprowadzę trasy tam, gdzie Cię jeszcze nie było. Trasę do planowania wczytasz przyciskiem 📂 GPX na mapie.';
    $('h-key').hidden = !!Hist.creds().key;
    const s = styles[grp()];
    $('l-mine').classList.toggle('off', !s); $('mine').disabled = !s;
    $('mine-t').textContent = s ? '— jak zwykle jeżdżę' : '— najpierw „Mój styl”';
    fileTracks();
    const n = Hist.tracks.length;
    $('h-sum').textContent = n ? `· ${n} ${n === 1 ? 'ślad' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'ślady' : 'śladów'}` : '· jeszcze brak';
    renderStyle();
  };
  const setProg = v => { $('h-prog').hidden = v == null; if (v != null) $('h-prog').firstElementChild.style.width = Math.round(v * 100) + '%'; };
  $('h-icu').addEventListener('click', async () => {
    if (!Hist.creds().key) { $('h-key').hidden = false; $('h-keyin').focus(); return; }
    $('h-icu').disabled = true; setProg(0); $('h-msg').textContent = 'Czytam listę aktywności…';
    try {
      const r = await Hist.importIntervals(12, p => {
        if (p.listing) $('h-msg').textContent = `Czytam listę aktywności… rok ${p.listing} z 12`;
        else { setProg(p.total ? p.done / p.total : 1); $('h-msg').textContent = `Pobieram ślady: ${p.done} z ${p.total}`; }
      });
      histInfo();
      $('h-msg').textContent = r.total ? `Gotowe: doszło ${r.added} śladów.` : 'Wszystko aktualne — nie ma nowych śladów.';
      if (r.stubs) $('h-msg').textContent += ` ${r.stubs} aktywności Intervals ma tylko ze Stravy i nie udostępnia ich przez API — te wczytaj z plików GPX.`;
    } catch (e) { $('h-msg').textContent = e.message; if (/klucz/i.test(e.message)) $('h-key').hidden = false; }
    finally { $('h-icu').disabled = false; setProg(null); }
  });
  $('h-keysave').addEventListener('click', () => { const k = $('h-keyin').value.trim(); if (!k) return; try { localStorage.setItem('ironroad.key', k); } catch (e) {} $('h-keyin').value = ''; $('h-key').hidden = true; $('h-icu').click(); });
  const takeFiles = async files => {
    const list = [...files].filter(f => /\.gpx$/i.test(f.name));
    if (!list.length) return toast('To nie są pliki GPX.', true);
    const r = await busy(`Wczytuję ${list.length} plików GPX…`, () => Hist.importFiles(list, grp()));
    $('h-msg').textContent = `Z plików: doszło ${r.added}` + (r.dup ? `, ${r.dup} już było` : '') + (r.bad ? `, ${r.bad} nie dało się odczytać` : '') + '.';
    toast($('h-msg').textContent);
    if (r.added && !view && !R.wps.length) { const h = Hist.home(); if (h) map.setView(h, 12); }
  };
  $('h-files').addEventListener('change', e => { takeFiles(e.target.files); e.target.value = ''; });
  // ślady z plików: kliknięcie otwiera ślad jako trasę do planowania, × usuwa go ze śladów
  const fileTracks = () => {
    const T = Hist.tracks.filter(t => t.src === 'gpx').sort((a, b) => (b.date || '') < (a.date || '') ? -1 : 1);
    $('h-filebox').hidden = !T.length;
    $('h-filelist').innerHTML = T.map(t => `<li><button type="button" class="tr-open" data-id="${esc(t.id)}" title="Otwórz jako trasę do planowania">${t.g ? '🏃' : '🚴'} ${esc(t.name || 'ślad')}<small>${t.date ? esc(t.date.split('-').reverse().join('.')) + ' · ' : ''}${km(t.dist)} km</small></button><button type="button" class="tr-del" data-id="${esc(t.id)}" aria-label="Usuń ślad ${esc(t.name || '')}" title="Usuń ze śladów">×</button></li>`).join('');
  };
  $('h-filelist').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    const t = Hist.tracks.find(x => x.id === b.dataset.id);
    if (!t) return;
    if (b.classList.contains('tr-del')) { await Hist.remove(t.id); toast(`Usunięto ślad „${t.name || 'ślad'}”.`); return; }
    await loadRoute({ pts: Array.from(t.pts, v => v / 1e6), name: t.name || 'Trasa z pliku', mode: t.g ? 'run' : 'bike' });
  });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files;
    if (!f || !f.length) return;
    if (e.target.closest && e.target.closest('#hist')) takeFiles(f); else importRoute(f);
  });
  $('h-clear').addEventListener('click', async () => { if (confirm('Usunąć wszystkie ślady z tej przeglądarki? (W Intervals i na dysku zostają.)')) { await Hist.clear(); $('h-msg').textContent = 'Ślady usunięte.'; } });
  $('blk-clear').addEventListener('click', async () => { blockedIds = []; write('blocked', blockedIds); await pushBlocked(); blockedInfo(); toast('Wszystkie drogi znowu dostępne.'); if (R.legs.some(l => !(l && l.gpx))) { pushUndo(); R.legs = keepFile(); routeMissing(); } });
  blockedInfo();
  $('osm-clear').addEventListener('click', async () => { await call('forget'); toast('Pamięć mapy dróg wyczyszczona — po odświeżeniu strony pobiorę ją na nowo.'); });

  // „mój styl": czym jeżdżę częściej, niż wynikałoby z tego, co jest w okolicy
  const renderStyle = () => {
    const s = styles[grp()], box = $('st-bars');
    if (!s || !s.ridden) { box.innerHTML = ''; return; }
    const rows = (r, a, names) => r.map((v, i) => ({ name: names[i], r: v / s.ridden, a: a[i] / s.avail })).filter(x => x.r > 0.01 || x.a > 0.03).sort((x, y) => y.r - x.r).slice(0, 6);
    const draw = list => list.map(x => `<div class="tr-st"><span title="${esc(x.name)}">${esc(x.name)}</span><div><i style="width:${(100 * Math.min(1, x.r)).toFixed(1)}%"></i><i style="width:${(100 * Math.min(1, x.a)).toFixed(1)}%"></i></div><b>${pct(x.r)}</b></div>`).join('');
    box.innerHTML = `<p class="tr-note">Z <b>${km(s.ridden, 0)} km</b> ${grp() ? 'przebiegniętych' : 'przejechanych'} dróg (ciemny pasek) na tle tego, co jest w okolicy (jasny):</p>` + draw(rows(s.rc, s.ac, CLS_PL)) + '<p class="tr-note">Nawierzchnia:</p>' + draw(rows(s.rs, s.as, SURF_PL));
  };
  $('st-go').addEventListener('click', async () => {
    const tiles = Hist.topTiles(grp(), 9);
    if (!tiles.length) return toast('Najpierw wczytaj swoje ślady.', true);
    $('st-go').disabled = true;
    try {
      const s = await busy('Porównuję Twoje ślady z mapą dróg…', p => call('style', { grp: grp(), tiles }, p));
      styles[grp()] = s; write('style', styles); histInfo();
      if (s.ridden < 20000) toast('Za mało dopasowanych kilometrów, żeby coś twierdzić — „Po mojemu" zadziała, gdy śladów będzie więcej.', true);
    } catch (e) { toast(e.message, true); } finally { $('st-go').disabled = false; }
  });

  // ── wyszukiwarka (Photon) ──
  $('search').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('q').value.trim(), box = $('q-res');
    if (q.length < 2) return;
    const m = q.match(/^\s*(-?\d+(?:[.,]\d+)?)[,;\s]+(-?\d+(?:[.,]\d+)?)\s*$/);
    if (m) { map.setView([+m[1].replace(',', '.'), +m[2].replace(',', '.')], 14); return; }
    try {
      const c = map.getCenter(), r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${c.lat.toFixed(3)}&lon=${c.lng.toFixed(3)}`).then(x => x.json());
      const f = (r.features || []).filter(x => x.geometry && x.geometry.coordinates);
      box.innerHTML = f.length ? f.map((x, i) => { const p = x.properties || {}; return `<li><button type="button" data-i="${i}">${esc(p.name || p.street || q)}<small>${esc([p.city || p.county, p.state, p.country].filter(Boolean).join(', '))}</small></button></li>`; }).join('') : '<li><button type="button" disabled>Nic nie znalazłem</button></li>';
      box.hidden = false;
      box.onclick = ev => { const b = ev.target.closest('button[data-i]'); if (!b) return; const g = f[+b.dataset.i].geometry.coordinates; map.setView([g[1], g[0]], 14); box.hidden = true; };
    } catch (err) { toast('Wyszukiwarka nie odpowiada.', true); }
  });
  $('q').addEventListener('input', () => { $('q-res').hidden = true; });

  // ── przełączniki ──
  const syncControls = () => {
    $('app').dataset.tab = prefs.tab;
    for (const b of $('tabs').children) b.setAttribute('aria-selected', b.dataset.v === prefs.tab);
    for (const b of $('mode').children) b.setAttribute('aria-pressed', b.dataset.v === prefs.mode);
    for (const b of $('color').children) b.setAttribute('aria-pressed', b.dataset.v === prefs.color);
    for (const b of $('rose').querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === String(prefs.loopDir));
    sliderText();
    $('norep').checked = prefs.norep; $('mine').checked = prefs.mine && !!styles[grp()];
    $('nov').value = prefs.nov;
    $('heat').checked = prefs.heat; $('unr').checked = prefs.unr;
    $('o-heat').setAttribute('aria-pressed', prefs.heat); $('o-unr').setAttribute('aria-pressed', prefs.unr);
    $('l-km').value = prefs.loopKm[prefs.mode];
  };
  // suwaki: położenie i podpis nad suwakiem (podpis zmienia się już w trakcie przesuwania)
  const sliderText = () => {
    $('surf').value = surfNow(); $('surf-t').textContent = SURF_NAMES[prefs.mode][surfNow()];
    const tp = TER_OF_POS.indexOf(+prefs.terrain || 0);
    $('terrain').value = tp; $('terrain-t').textContent = TER_NAMES[tp];
    $('roads').value = prefs.roads; $('roads-t').textContent = ROADS_NAMES[prefs.roads];
  };
  // zmiana sposobu prowadzenia: profil do workera i cała trasa od nowa
  const reprofile = debounce(async () => { await pushProfile(); if (R.legs.some(l => !(l && l.gpx))) { pushUndo(); R.legs = keepFile(); routeMissing(); } if (prefs.unr) refreshUnr(); }, 250);
  const onPref = fn => () => { fn(); savePrefs(); syncControls(); reprofile(); };
  $('norep').addEventListener('change', onPref(() => { prefs.norep = $('norep').checked; }));
  $('surf').addEventListener('input', () => { $('surf-t').textContent = SURF_NAMES[prefs.mode][+$('surf').value]; });
  $('surf').addEventListener('change', onPref(() => { prefs.surf[prefs.mode] = +$('surf').value; }));
  $('terrain').addEventListener('input', () => { $('terrain-t').textContent = TER_NAMES[+$('terrain').value]; });
  $('terrain').addEventListener('change', onPref(() => { prefs.terrain = TER_OF_POS[+$('terrain').value]; }));
  $('roads').addEventListener('input', () => { $('roads-t').textContent = ROADS_NAMES[+$('roads').value]; });
  $('roads').addEventListener('change', onPref(() => { prefs.roads = +$('roads').value; }));
  $('mine').addEventListener('change', onPref(() => { prefs.mine = $('mine').checked; }));
  $('nov').addEventListener('change', onPref(() => { prefs.nov = +$('nov').value; }));
  $('mode').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b || b.dataset.v === prefs.mode) return;
    prefs.mode = b.dataset.v; savePrefs(); syncControls(); heat.redraw(); histInfo(); reprofile();
  });
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; prefs.tab = b.dataset.v; savePrefs(); syncControls(); drawCands(); });
  $('color').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; prefs.color = b.dataset.v; savePrefs(); syncControls(); render(); });
  // te same przełączniki są na mapie (Moje ślady / Nowe drogi) i w Opcjach trasy → Moje ślady
  const syncOver = () => {
    $('heat').checked = prefs.heat; $('unr').checked = prefs.unr;
    $('o-heat').setAttribute('aria-pressed', prefs.heat); $('o-unr').setAttribute('aria-pressed', prefs.unr);
  };
  const setHeat = v => { prefs.heat = v; savePrefs(); syncOver(); showHeat(); };
  const setUnr = v => { prefs.unr = v; savePrefs(); syncOver(); refreshUnr(); };
  $('heat').addEventListener('change', () => setHeat($('heat').checked));
  $('unr').addEventListener('change', () => setUnr($('unr').checked));
  $('o-heat').addEventListener('click', () => { setHeat(!prefs.heat); if (prefs.heat && !Hist.tracks.length) toast('Nie mam jeszcze Twoich śladów — wczytaj je w Opcjach trasy → Moje ślady.'); });
  $('o-unr').addEventListener('click', () => setUnr(!prefs.unr));
  syncOver();
  $('fold').addEventListener('click', () => { $('panel').classList.toggle('folded'); setTimeout(() => map.invalidateSize(), 50); });
  window.addEventListener('resize', debounce(drawProfile, 150));

  // ── start ──
  (async () => {
    if (matchMedia('(max-width:760px)').matches) $('prefs').open = false; // na telefonie panel jest niski — ustawienia zwinięte
    setBase(prefs.base); syncControls();
    await pushProfile();
    Hist.subscribe(syncTracks);
    const n = await Hist.load();
    histInfo(); listSaved();
    if (n) { const med = Hist.summary(grp()); if (med && med.med && !read('prefs', null)) { prefs.loopKm[prefs.mode] = Math.max(2, Math.round(med.med / 1000)); syncControls(); } }
    if (!view) { const h = Hist.home(); if (h) map.setView(h, 12); }
    const d = await IDB.get('kv', 'draft').catch(() => null);
    if (d && d.wps && d.wps.length) { if (d.mode && MODE(d.mode) !== prefs.mode) { prefs.mode = MODE(d.mode); syncControls(); await pushProfile(); } unpack(d); } else summarize();
  })();
})();
