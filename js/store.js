// Ironroad · dane: Intervals.icu prosto z przeglądarki (klucz API zostaje w localStorage), pamięć podręczna, tryb demo.
// Stan: { status: 'loading' | 'ok' | 'error', days, acts, ei, cal, at, stale, demo, message }
//   days – wellness dzień po dniu (waga, HRV, tętno spocz., sen, jedzenie, CTL/ATL)
//   acts – wykonane aktywności od C.ACTS_FROM · ei – ostatnie 365 dni (dla Bliźniaka, razem z wpisami bez danych)
//   cal  – kalendarz: plan, choroba, notatki (z prognozą CTL/ATL)
window.Store = (() => {
  const IR = window.IR, C = IR.C, { add, todayLocal } = IR;
  const API = 'https://intervals.icu/api/v1/athlete/';
  const LS = 'ironroad.';
  const lsGet = k => { try { return localStorage.getItem(LS + k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(LS + k) : localStorage.setItem(LS + k, v); return true; } catch (e) { return false; } };
  const CACHE_V = 1;

  const subs = new Set();
  let state = { status: 'loading', days: null, acts: null, ei: null, cal: null, at: null, stale: false, demo: C.DEMO, message: '' };
  const emit = () => subs.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } });
  const set = patch => { state = Object.assign({}, state, patch); emit(); };

  // ── odpowiedzi API → wiersze (te same kształty, na których liczą modele w ir.js) ──
  const num = v => v == null || v === '' || !isFinite(+v) ? null : +v;
  const mapDay = r => ({ date: String(r.id), weight: num(r.weight), temp_weight: !!r.tempWeight, hrv: num(r.hrv), rhr: num(r.restingHR), sleep_s: num(r.sleepSecs),
    kcal: num(r.kcalConsumed), steps: num(r.steps), protein: num(r.protein), carbs: num(r.carbohydrates), fat: num(r.fatTotal), body_fat: num(r.bodyFat), ctl: num(r.ctl), atl: num(r.atl) });
  const mapAct = x => ({ id: String(x.id), date: String(x.start_date_local || '').slice(0, 10), type: x.type || '', name: x.name || '', tss: num(x.icu_training_load), secs: num(x.moving_time), dist: num(x.distance),
    elev: num(x.total_elevation_gain), ifac: num(x.icu_intensity), kj: x.icu_joules != null ? x.icu_joules / 1000 : null, hr: num(x.average_heartrate), paired: x.paired_event_id != null ? String(x.paired_event_id) : null,
    np: num(x.icu_weighted_avg_watts), pw: !!x.device_watts, gap: x.gap > 0 ? +x.gap : null, cad: num(x.average_cadence), trainer: !!x.trainer, kcal_dev: num(x.calories), dec: num(x.decoupling), stub: !x.type });
  const mapEv = e => ({ id: String(e.id), date: String(e.start_date_local || '').slice(0, 10), end: e.end_date_local ? String(e.end_date_local) : null, category: e.category, type: e.type || '', name: e.name || '',
    tss: num(e.icu_training_load), secs: num(e.moving_time), ctl: num(e.icu_ctl), atl: num(e.icu_atl) });

  const creds = () => ({ key: lsGet('key'), athlete: lsGet('athlete') || '0' });
  const call = async (path, opts = {}) => {
    const { key, athlete } = creds();
    if (!key) throw Object.assign(new Error('Brak klucza API'), { code: 'nokey' });
    let res;
    try { res = await fetch(API + encodeURIComponent(athlete) + path, Object.assign({ headers: Object.assign({ Authorization: 'Basic ' + btoa('API_KEY:' + key), Accept: 'application/json' }, opts.body ? { 'Content-Type': 'application/json' } : {}) }, opts)); }
    catch (e) { throw Object.assign(new Error('Brak połączenia z Intervals'), { code: 'network' }); }
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Intervals odrzucił klucz API (sprawdź klucz i ID sportowca w Ustawieniach)'), { code: 'auth' });
    if (!res.ok) throw Object.assign(new Error('Intervals: błąd ' + res.status), { code: 'http' });
    return res.json();
  };

  const ranges = T => {
    const min = (...a) => a.filter(Boolean).sort()[0];
    return {
      wFrom: min(add(T, -359), add(C.W_START.date, -3), C.PRE),
      aFrom: min(C.ACTS_FROM, add(T, -365)),
      cFrom: C.CAL_FROM || C.ACTS_FROM,
      cTo: C.CAL_TO || add(C.RACE.date, 12)
    };
  };
  const chunks = (from, to, n) => { const out = []; for (let a = from; a <= to; a = add(a, n)) out.push([a, add(a, n - 1) < to ? add(a, n - 1) : to]); return out; };

  const fetchAll = async T => {
    const R = ranges(T);
    const [w, a, ...ev] = await Promise.all([
      call(`/wellness?oldest=${R.wFrom}&newest=${T}`),
      call(`/activities?oldest=${R.aFrom}&newest=${T}`),
      ...chunks(R.cFrom, R.cTo, 120).map(([x, y]) => call(`/events?oldest=${x}&newest=${y}`))
    ]);
    if (!Array.isArray(w) || !Array.isArray(a)) throw new Error('Intervals: nieoczekiwana odpowiedź');
    const all = a.map(mapAct).filter(x => x.date).sort((p, q) => p.date < q.date ? -1 : 1);
    const seen = new Set(), cal = [];
    [].concat(...ev).forEach(e => { const r = mapEv(e); if (!seen.has(r.id)) { seen.add(r.id); cal.push(r); } });
    return {
      days: w.map(mapDay).sort((p, q) => p.date < q.date ? -1 : 1),
      acts: all.filter(x => !x.stub && x.date >= C.ACTS_FROM),
      ei: all.filter(x => x.date >= add(T, -365)),
      cal
    };
  };

  const sig = () => [CACHE_V, creds().athlete, C.ACTS_FROM, C.W_START.date, C.RACE.date].join('|');
  const readCache = () => { try { const c = JSON.parse(lsGet('cache') || 'null'); return c && c.sig === sig() ? c : null; } catch (e) { return null; } };

  let loading = null;
  const load = (force) => {
    if (loading) return loading;
    const T = todayLocal();
    if (C.DEMO) { if (!state.days || state.day !== T) set(Object.assign({ status: 'ok', at: Date.now(), stale: false, demo: true, message: '', day: T }, window.IR_DEMO.data(T))); return Promise.resolve(); }
    if (!state.days) { const c = readCache(); if (c) set({ status: 'ok', days: c.days, acts: c.acts, ei: c.ei, cal: c.cal, at: c.at, stale: true }); }
    if (!force && state.days && state.at && Date.now() - state.at < 300e3 && state.day === T) return Promise.resolve();
    set({ status: state.days ? 'ok' : 'loading', stale: true, message: '' });
    loading = fetchAll(T).then(d => {
      const at = Date.now();
      set(Object.assign({ status: 'ok', at, stale: false, message: '', day: T }, d));
      lsSet('cache', JSON.stringify(Object.assign({ sig: sig(), at }, d)));
    }).catch(e => {
      set({ status: state.days ? 'ok' : 'error', stale: !!state.days, message: e.message || 'Nie wczytano danych', code: e.code });
    }).finally(() => { loading = null; });
    return loading;
  };

  // jedzenie dnia → wellness w Intervals (nowy wpis i nadpisanie tą samą drogą)
  const saveFood = async (date, q) => {
    const patch = { kcal: q.kcal, carbs: q.w, protein: q.b, fat: q.t };
    if (!C.DEMO) await call('/wellness/' + date, { method: 'PUT', body: JSON.stringify({ id: date, kcalConsumed: q.kcal, carbohydrates: q.w, protein: q.b, fatTotal: q.t }) });
    const days = (state.days || []).slice(), i = days.findIndex(r => r.date === date);
    if (i >= 0) days[i] = Object.assign({}, days[i], patch); else { days.push(Object.assign({ date }, patch)); days.sort((p, r) => p.date < r.date ? -1 : 1); }
    set({ days });
    if (!C.DEMO) { const c = readCache(); if (c) lsSet('cache', JSON.stringify(Object.assign(c, { days }))); }
    return !C.DEMO;
  };

  return {
    get state() { return state; },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    load, saveFood, creds,
    setCreds(key, athlete) { lsSet('key', key ? key.trim() : null); lsSet('athlete', athlete && athlete.trim() && athlete.trim() !== '0' ? athlete.trim() : null); lsSet('cache', null); },
    getPrivate() { let config = null, twin = null; try { config = JSON.parse(lsGet('config') || 'null'); twin = JSON.parse(lsGet('twin') || 'null'); } catch (e) {} return { config, twin }; },
    setPrivate(b) { if (b && b.config) lsSet('config', JSON.stringify(b.config)); if (b && b.twin) lsSet('twin', JSON.stringify(b.twin)); lsSet('cache', null); },
    pref(k, v) { if (v === undefined) return lsGet('pref.' + k); lsSet('pref.' + k, v); return v; },
    wipe() { try { Object.keys(localStorage).filter(k => k.startsWith(LS)).forEach(k => localStorage.removeItem(k)); } catch (e) {} }
  };
})();

// Bliźniak (twin.js) czyta dane po nazwach zbiorów — tu mapowane na stan Store.
window.dash = {
  loader() {},
  onData(fn) { window.Store.subscribe(() => fn()); },
  data(id) {
    const s = window.Store.state, ok = d => ({ status: 'ok', data: d, message: '' });
    if (/^s\d{4}$/.test(id)) return { status: 'missing', data: [], message: '' }; // Strava: tylko w historii wczytanej z pliku
    if (!s.days) return { status: s.status === 'error' ? 'error' : 'loading', data: [], message: s.message };
    return ok(id === 'acts' ? s.acts : id === 'cal' ? s.cal : id === 'w0' ? s.days : id === 'ei365' ? s.ei : []);
  }
};
