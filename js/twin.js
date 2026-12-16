// Ironroad · Bliźniak v2 (13.11.2026) — cyfrowy bliźniak: Ty (pomiary) vs Bliźniak (model) dla formy i masy.
// Historia ze Stravy (2019 → start danych w Intervals) ładuje się tylko po „Odśwież historię” i zostaje w prywatnej pamięci Ironroad;
// bieżące dane (TSS, tętno, waga, jedzenie, plan) przychodzą z Intervals jak w reszcie Ironroad.
(() => {
const IR = window.IR; if (!IR) return;
const { C, add, diff, mean, sum, DISC } = IR;
let T0 = IR.todayLocal(); // 29.11.2026: przechodzi na nowy dzień po północy (zdarzenie ir-day z index.html)
const $ = id => document.getElementById(id);
const NF = d => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const ok = x => x != null && isFinite(x);
const f0 = x => ok(x) ? NF(0).format(x) : '—', f1 = x => ok(x) ? NF(1).format(x) : '—', f2 = x => ok(x) ? NF(2).format(x) : '—';
const sgn = (x, f = f1) => !ok(x) ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '±') + f(Math.abs(x));
const pad = n => String(n).padStart(2, '0');
const hms = s => { if (!ok(s)) return '—'; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`; };
const hm = s => { if (!ok(s)) return '—'; const m = Math.round(s / 60); return Math.floor(m / 60) + ':' + pad(m % 60); };
const mmss = s => Math.floor(Math.round(s) / 60) + ':' + pad(Math.round(s) % 60);
const dm = s => +s.slice(8, 10) + '.' + s.slice(5, 7);
const dmy = s => dm(s) + '.' + s.slice(0, 4);
const parseD = s => new Date(s + 'T12:00:00Z');
const RACE = (C.RACE_SIM || C.RACE).date; // symulator może mieć własny start (RACE_SIM), inny niż start A
const HR_MAX = C.HR_MAX || 190; let HR_REST = 50; // tętno spocz.: średnia z 90 dni, zapisywana w historii przy odświeżeniu
const RACE_HR = C.RACE_HR || 160; // tętno biegu w dniu startu

// ── Strava: jeden zbiór na rok, loader dociąga kolejne strony (po 100); czytane tylko po „Odśwież historię” ──
const Y0 = 2019, YEARS = []; for (let y = Y0; y <= +T0.slice(0, 4) + 1; y++) YEARS.push(y); // +1: zbiór na następny rok jest gotowy przed 1.01; brakujący rok jest pomijany
const SIDS = YEARS.map(y => 's' + y);
const sLoader = { description: 'Aktywności ze Stravy z danego roku jako wiersze: id, data, sport, nazwa, czas ruchu (s), dystans (m), przewyższenie (m), relative effort, kcal, trenażer. Strava zwraca najwyżej 100 na stronę — loader dociąga kolejne strony tym samym zapytaniem z kursorem.', fn: async ({ answer, call, args }) => {
  const P = x => { let v = typeof x === 'string' ? JSON.parse(x) : x; if (v && v.result !== undefined && Object.keys(v).length === 1) v = typeof v.result === 'string' ? JSON.parse(v.result) : v.result; return v; };
  const out = [];
  const take = v => {
    if (v && v.error) throw new Error(typeof v.error === 'string' ? v.error : (v.error.message || 'Strava: błąd'));
    if (!v || !Array.isArray(v.activities)) throw new Error('Strava: brak listy activities (' + Object.keys(v || {}).join(', ') + ')');
    v.activities.forEach(r => { const s = r.summary || {}; out.push({ id: String(r.id), date: String(r.start_local || '').slice(0, 10), sport: r.sport_type || '', name: r.name || '', secs: s.moving_time ?? null, dist: s.distance ?? null, elev: s.elevation_gain ?? null, re: s.relative_effort ?? null, kcal: s.total_calories ?? null, trainer: !!(r.is_trainer || (r.tags && r.tags.is_trainer)) }); });
    return v;
  };
  let v = take(P(answer)), n = 0;
  while (v.has_next_page && v.end_cursor && n < 15) { n++; v = take(P(await call('list_activities', Object.assign({}, args, { after: v.end_cursor })))); }
  return { columns: ['id', 'date', 'sport', 'name', 'secs', 'dist', 'elev', 're', 'kcal', 'trainer'], rows: out, cut: !!v.has_next_page };
} };
SIDS.forEach(id => dash.loader(id, sLoader));
// ── Intervals (montis-icu, od 6.12.2026 zamiast easy-intervals): ostatnie 365 dni szczegółowo, jedno zapytanie ──
const EI = 'ei365';
dash.loader(EI, { description: 'Aktywności z Intervals (montis-icu, get_activities) z ostatnich 365 dni jako wiersze: id, data, typ, nazwa, TSS, czas (s), dystans (m), przewyższenie (m), tętno, intensywność. Wpis bez typu = aktywność zaimportowana ze Stravy, której Intervals nie udostępnia (stub=true). Jedno zapytanie na cały rok.', fn: ({ answer }) => {
  const P = x => { let v = typeof x === 'string' ? JSON.parse(x) : x; if (v && v.result !== undefined && Object.keys(v).length === 1) v = typeof v.result === 'string' ? JSON.parse(v.result) : v.result; return v; };
  const iso = t => new Date(t).toISOString().slice(0, 10), now = Date.now(), from = iso(now - 365 * 864e5);
  const seen = new Map();
  const take = v => { if (v && v.error) throw new Error(typeof v.error === 'string' ? v.error : (v.error.message || 'Intervals: błąd')); const L = Array.isArray(v) ? v : v && Array.isArray(v.activities) ? v.activities : null; if (!L) throw new Error('Intervals: brak listy aktywności (' + Object.keys(v || {}).join(', ') + ')');
    L.forEach(a => seen.set(String(a.id), { id: String(a.id), date: String(a.start_date_local || '').slice(0, 10), type: a.type || '', name: a.name || '', tss: a.icu_training_load ?? null, secs: a.moving_time ?? null, dist: a.distance ?? null, elev: a.total_elevation_gain ?? null, hr: a.average_heartrate ?? null, ifac: a.icu_intensity ?? null, stub: !a.type })); return L; };
  take(P(answer));
  const n = 0;
  const rows = [...seen.values()].filter(r => r.date >= from).sort((a, b) => a.date < b.date ? -1 : 1);
  return { columns: ['id', 'date', 'type', 'name', 'tss', 'secs', 'dist', 'elev', 'hr', 'ifac', 'stub'], rows, cut: n > 60 };
} });
const sDisc = t => /Swim/.test(t) ? 'swim' : /Ride/.test(t) && !/EBike/.test(t) ? 'bike' : /Run/.test(t) ? 'run' : t === 'WeightTraining' ? 'str' : null;

// ── algebra ──
const solve = (A, b) => { // Gauss with partial pivoting; returns null if singular
  const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
};
const ols = (X, y) => { // returns {b, se, r2, sd, n}
  const k = X[0].length, n = y.length; if (n <= k + 1) return null;
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), v = new Array(k).fill(0);
  for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) { v[a] += X[i][a] * y[i]; for (let c = 0; c < k; c++) A[a][c] += X[i][a] * X[i][c]; }
  const b = solve(A, v); if (!b || !b.every(Number.isFinite)) return null;
  let sse = 0; const my = mean(y); let sst = 0;
  for (let i = 0; i < n; i++) { let f = 0; for (let a = 0; a < k; a++) f += X[i][a] * b[a]; sse += (y[i] - f) ** 2; sst += (y[i] - my) ** 2; }
  const s2 = sse / (n - k), se = [];
  for (let a = 0; a < k; a++) { const e = new Array(k).fill(0); e[a] = 1; const col = solve(A, e); se.push(col ? Math.sqrt(Math.max(0, s2 * col[a])) : null); }
  return { b, se, r2: sst > 0 ? 1 - sse / sst : 0, sd: Math.sqrt(s2), n };
};
let seed = 1;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const nrm = (m, s) => { const u = Math.max(1e-9, rnd()), v = rnd(); return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const qnt = (a, q) => { const p = (a.length - 1) * q, i = Math.floor(p); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (p - i); };

// ── 1. Historia ze Stravy → zwarta pamięć: dzienne obciążenie (TSS) i markery biegowe sprzed startu danych w Intervals ──
const PERH = { swim: 45, bike: 55, run: 60 }; // TSS/h dla sesji bez tętna (umiarkowana intensywność)
const ivLoads = acts => { const iv = new Map(); acts.forEach(a => { const d = DISC(a.type); if (!d || d === 'str' || IR.isActivation(a.name)) return; const k = a.date + '|' + d; iv.set(k, (iv.get(k) || 0) + (a.tss > 0 ? a.tss : 0)); }); return iv; };
// Od 13.11.2026: ostatnie 365 dni szczegółowo z Intervals (TSS, tętno); dzień/dyscyplina bez danych w Intervals
// (stub ze Stravy albo brak) i wszystko starsze — ze Stravy (relative effort × skala z rocznej nakładki).
const hrr = hr => Math.log((hr - HR_REST) / (HR_MAX - HR_REST));
const ftpAt = d => { const h = (C.FTP_HIST || []).find(x => d <= x.until); return h ? h.w : C.FTP_BIKE; }; // tylko dla jazd bez NP w „acts”
const outdoorRun = a => DISC(a.type) === 'run' && !/Virtual/.test(a.type) && !a.trainer && !IR.isActivation(a.name) && !/bieżni|biezni|treadmill/i.test(a.name || '');
const REF = { run: 155, bike: 140, swim: 1500 }; // bieg: środek 152–158, jak Efektywność w Sezonie // tętno odniesienia (bpm) dla biegu i roweru, dystans odniesienia (m) dla pływania
function historyBuild(srows, irows, hrRest, acts) {
  if (hrRest) HR_REST = hrRest;
  const real = irows.filter(r => !r.stub), iv = ivLoads(real), sv = new Map();
  srows.forEach(r => { const d = sDisc(r.sport); if (!d || d === 'str' || !r.date) return; const k = r.date + '|' + d; const o = sv.get(k) || { re: 0, noRe: 0 }; if (r.re > 0) o.re += r.re; else o.noRe += r.secs || 0; sv.set(k, o); });
  const scale = {};
  ['swim', 'bike', 'run'].forEach(d => { let a = 0, b = 0, n = 0; sv.forEach((o, k) => { if (!k.endsWith('|' + d)) return; const t = iv.get(k); if (t > 0 && o.re > 0 && o.noRe === 0) { a += t; b += o.re; n++; } }); scale[d] = { k: n >= 5 ? Math.max(0.4, Math.min(2.5, a / b)) : 1, n }; });
  const ivFrom = add(T0, -365);
  const from = srows.reduce((m, r) => r.date && r.date < m ? r.date : m, ivFrom);
  const L = new Array(diff(from, T0) + 1).fill(0);
  let nFill = 0;
  sv.forEach((o, k) => { const [date, d] = k.split('|'); if (date >= ivFrom && iv.has(k)) return; const i = diff(from, date); if (i < 0 || i >= L.length) return; L[i] += o.re * scale[d].k + o.noRe / 3600 * PERH[d]; if (date >= ivFrom) nFill++; });
  iv.forEach((t, k) => { const i = diff(from, k.split('|')[0]); if (i >= 0 && i < L.length) L[i] += t; });
  // markery: przed ivFrom — Strava, ln(prędkość) ~ ln(relative effort/h) + przewyższenie/km; od ivFrom — Intervals, ln(prędkość) ~ ln(%HRR) + przewyższenie/km
  const RS = srows.filter(r => r.date < ivFrom && /^(Run|TrailRun)$/.test(r.sport) && !r.trainer && !/bieżni|biezni|treadmill/i.test(r.name) && r.secs >= 1200 && r.dist >= 3000 && r.re > 0 && r.dist / r.secs > 1.8 && r.dist / r.secs < 6.5);
  let mS = [], sdS = null;
  if (RS.length >= 30) { const X = RS.map(r => [1, Math.log(r.re / (r.secs / 3600)), (r.elev || 0) / (r.dist / 1000)]), y = RS.map(r => Math.log(r.dist / r.secs)), m = ols(X, y);
    if (m) { sdS = Math.max(0.5, 100 * m.sd); mS = RS.map((r, i) => ({ date: r.date, y: Math.round(100 * 100 * (y[i] - X[i].reduce((s, x, k) => s + x * m.b[k], 0))) / 100 })); } }
  const RI = real.filter(a => outdoorRun(a) && a.secs >= 1200 && a.dist >= 3000 && a.hr >= 120 && a.hr < 200 && a.dist / a.secs > 1.8 && a.dist / a.secs < 6.5);
  let mI = [], sdI = null, bI = null;
  if (RI.length >= 8) { const X = RI.map(a => [1, hrr(a.hr), (a.elev || 0) / (a.dist / 1000)]), y = RI.map(a => Math.log(a.dist / a.secs)), m = ols(X, y);
    if (m) { sdI = Math.max(0.5, 100 * m.sd); bI = m.b; mI = RI.map((a, i) => ({ date: a.date, y: Math.round(100 * 100 * (y[i] - X[i].reduce((s, x, k) => s + x * m.b[k], 0))) / 100 })); } }
  // rower: moc przy tętnie — trenażer (VirtualRide, stałe warunki, zawsze z mocą): ln(NP) ~ ln(%HRR)
  // 29.11.2026: NP prosto z Intervals (zbiór „acts”, od 1.07.2026) — tak samo jak dla jazd po odświeżeniu; starsze jazdy: NP = IF × FTP z daty (do 30.06.2026 275 W)
  const npOf = new Map((acts || []).filter(a => a.pw && a.np > 0).map(a => [String(a.id), a.np]));
  const npAt = a => npOf.get(String(a.id)) || (a.ifac > 30 ? a.ifac / 100 * ftpAt(a.date) : null);
  const RB = real.filter(a => a.type === 'VirtualRide' && npAt(a) > 0 && a.hr >= 100 && a.hr < 200 && a.secs >= 2700);
  let mB = [], sdB = null, bB = null;
  if (RB.length >= 8) { const X = RB.map(a => [1, hrr(a.hr)]), y = RB.map(a => Math.log(npAt(a))), m = ols(X, y);
    if (m) { sdB = Math.max(0.5, 100 * m.sd); bB = m.b; mB = RB.map((a, i) => ({ date: a.date, y: Math.round(100 * 100 * (y[i] - m.b[0] - m.b[1] * X[i][1])) / 100 })); } }
  // pływanie: tempo (bez tętna — w wodzie zegarek mierzy je słabo): ln(prędkość) ~ ln(dystans), sesje ≥ 1000 m
  const RW = real.filter(a => a.type === 'Swim' && a.dist >= 1000 && a.secs > 0 && a.dist / a.secs > 0.4 && a.dist / a.secs < 1.5);
  let mW = [], sdW = null, bW = null;
  if (RW.length >= 8) { const X = RW.map(a => [1, Math.log(a.dist)]), y = RW.map(a => Math.log(a.dist / a.secs)), m = ols(X, y);
    if (m) { sdW = Math.max(0.5, 100 * m.sd); bW = m.b; mW = RW.map((a, i) => ({ date: a.date, y: Math.round(100 * 100 * (y[i] - m.b[0] - m.b[1] * X[i][1])) / 100 })); } }
  return { v: 5, hrRest: HR_REST, at: new Date().toISOString(), end: T0, from, ivFrom, L: L.map(x => Math.round(x * 10) / 10), scale, mS, sdS, mI, sdI, bI, mB, sdB, bB, mW, sdW, bW,
    nAct: srows.length, nI: real.length, nStub: irows.length - real.length, nFill, first: from };
}
// ── pamięć historii: localStorage tej przeglądarki (klucz ironroad.twin); import/eksport w Ustawieniach ──
let memState = 'checking';
const MEM_KEY = 'ironroad.twin' + (C.DEMO ? '.demo' : ''); // demo ma własną pamięć, żeby nie nadpisać prawdziwej historii
async function memInit() {
  try {
    const v = JSON.parse(localStorage.getItem(MEM_KEY) || 'null');
    memState = v && v.v === 5 && Array.isArray(v.L) ? 'ok' : v && v.v ? 'old' : 'empty';
    return memState === 'ok' ? v : null;
  } catch (e) { memState = 'none'; return null; }
}
async function memSave(h) { try { localStorage.setItem(MEM_KEY, JSON.stringify(h)); memState = 'ok'; return true; } catch (e) { return false; } }

// ── 2. Złożenie: historia z pamięci + bieżące TSS i biegi z tętnem z Intervals ──
// od 16.11.2026: pamięć + dni po ostatnim odświeżeniu, markery formy osobno dla pływania, roweru i biegu
function assemble(H, acts, srecent) {
  const n = diff(H.from, T0) + 1, arr = new Float64Array(n);
  H.L.forEach((v, i) => { if (i < n) arr[i] = v; });
  const ivL = ivLoads(acts);
  ivL.forEach((t, k) => { const d = k.split('|')[0]; if (d <= H.end) return; const i = diff(H.from, d); if (i >= 0 && i < n) arr[i] += t; });
  // 29.11.2026: dni po odświeżeniu, których Intervals nie ma szczegółowo (wpis ze Stravy bez danych) — ze Stravy, jak w historyBuild
  let nFillLive = 0; const sv = new Map();
  (srecent || []).forEach(r => { const d = sDisc(r.sport); if (!d || d === 'str' || !r.date || r.date <= H.end || r.date > T0) return; const k = r.date + '|' + d; const o = sv.get(k) || { re: 0, noRe: 0 }; if (r.re > 0) o.re += r.re; else o.noRe += r.secs || 0; sv.set(k, o); });
  sv.forEach((o, k) => { if (ivL.has(k)) return; const [date, d] = k.split('|'), i = diff(H.from, date); if (i < 0 || i >= n) return; arr[i] += o.re * ((H.scale && H.scale[d]) ? H.scale[d].k : 1) + o.noRe / 3600 * PERH[d]; nFillLive++; });
  const P = (list, sd, src) => (list || []).map(p => ({ date: p.date, i: diff(H.from, p.date), y: p.y, w: 1 / sd ** 2, src }));
  const live = acts.filter(a => a.date > H.end && !IR.isActivation(a.name));
  const run = P(H.mS, H.sdS, 's').concat(P(H.mI, H.sdI, 'h'));
  // 29.11.2026: ten sam wzór co w historii — prędkość = dystans/czas + przewyższenie/km (wcześniej GAP bez członu przewyższenia → skok po dniu odświeżenia)
  if (H.bI) live.filter(a => outdoorRun(a) && a.secs >= 1200 && a.dist >= 3000 && a.hr >= 120 && a.hr < 200 && a.dist / a.secs > 1.8 && a.dist / a.secs < 6.5)
    .forEach(a => run.push({ date: a.date, i: diff(H.from, a.date), y: 100 * (Math.log(a.dist / a.secs) - H.bI[0] - H.bI[1] * hrr(a.hr) - (H.bI[2] || 0) * (a.elev || 0) / (a.dist / 1000)), w: 1 / H.sdI ** 2, src: 'h' }));
  const bike = P(H.mB, H.sdB, 'h');
  if (H.bB) live.filter(a => a.type === 'VirtualRide' && a.pw && a.np > 0 && a.hr >= 100 && a.hr < 200 && a.secs >= 2700)
    .forEach(a => bike.push({ date: a.date, i: diff(H.from, a.date), y: 100 * (Math.log(a.np) - H.bB[0] - H.bB[1] * hrr(a.hr)), w: 1 / H.sdB ** 2, src: 'h' }));
  const swim = P(H.mW, H.sdW, 'h');
  if (H.bW) live.filter(a => a.type === 'Swim' && a.dist >= 1000 && a.secs > 0)
    .forEach(a => swim.push({ date: a.date, i: diff(H.from, a.date), y: 100 * (Math.log(a.dist / a.secs) - H.bW[0] - H.bW[1] * Math.log(a.dist)), w: 1 / H.sdW ** 2, src: 'h' }));
  const fin = L => L.filter(p => p.i >= 0 && p.i < n).sort((a, b) => a.i - b.i);
  // przeliczenie % → jednostki: bieg tempo /km przy REF.run (155 bpm), rower W przy 140 bpm, pływanie tempo /100 m (1500 m)
  const unit = {
    run: H.bI ? y => 1000 / Math.exp(H.bI[0] + H.bI[1] * hrr(REF.run) + y / 100) : null,
    bike: H.bB ? y => Math.exp(H.bB[0] + H.bB[1] * hrr(REF.bike) + y / 100) : null,
    swim: H.bW ? y => 100 / Math.exp(H.bW[0] + H.bW[1] * Math.log(REF.swim) + y / 100) : null
  };
  return { arr, run: fin(run), bike: fin(bike), swim: fin(swim), unit, nFillLive };
}
// ── 3. Model Banistera: p(t) = p0 + k1·F_τ1(t) − k2·G_τ2(t) ──
// Stałe τ: własne, jeśli dane je rozróżniają (wyraźnie lepsze od średniej na odłożonych 25% biegów i nie na krańcu siatki);
// inaczej z literatury (42/7 dni, Banister / Coggan). Siła reakcji k1, k2 zawsze z Twoich danych (ważona regresja, k ≥ 0).
const resp = (L, tau) => { const e = Math.exp(-1 / tau), o = new Float64Array(L.length); let s = 0; for (let i = 0; i < L.length; i++) { o[i] = s; s = s * e + L[i]; } return o; };
function fitBanister(L, pts) {
  // 29.11.2026: trzy części w czasie — 60% uczy, 20% wybiera τ, ostatnie 20% (nietknięte) mierzy błąd.
  // Wcześniej τ wybierane i błąd mierzony na tych samych 25% → błąd i niepewność w symulatorze zaniżone.
  const nTr = Math.floor(pts.length * 0.6), nVa = Math.floor(pts.length * 0.8);
  const tr = pts.slice(0, nTr), va = pts.slice(nTr, nVa), te = pts.slice(nVa), tv = pts.slice(0, nVa);
  const W = P => sum(P.map(p => p.w));
  const fitOn = (F, G, P, useG = true) => ols(P.map(p => { const q = Math.sqrt(p.w); return useG ? [q, q * F[p.i], -q * G[p.i]] : [q, q * F[p.i]]; }), P.map(p => Math.sqrt(p.w) * p.y));
  const pred = (b, F, G, i) => b[0] + b[1] * F[i] - (b[2] || 0) * G[i];
  const rmse = (F, G, b, P) => Math.sqrt(sum(P.map(p => p.w * (p.y - pred(b, F, G, p.i)) ** 2)) / W(P));
  const Rc = new Map(), getR = t => { if (!Rc.has(t)) Rc.set(t, resp(L, t)); return Rc.get(t); };
  let best = null; const grid = [];
  for (let t1 = 14; t1 <= 90; t1 += 2) for (let t2 = 2; t2 <= 20; t2++) {
    if (t2 >= t1) continue;
    const F = getR(t1), G = getR(t2), m = fitOn(F, G, tr); if (!m || m.b[1] <= 0 || m.b[2] <= 0) continue;
    const e = rmse(F, G, m.b, va); grid.push({ t1, t2, e }); if (!best || e < best.e) best = { t1, t2, e };
  }
  const near = best ? grid.filter(g => g.e <= best.e * 1.03) : [], rg = k => near.length ? [Math.min(...near.map(g => g[k])), Math.max(...near.map(g => g[k]))] : null;
  const edge = !!best && (best.t1 === 14 || best.t1 === 90 || best.t2 === 2 || best.t2 === 20);
  // sprawdzian na nietkniętej części: model z wybranymi τ vs 42/7 z literatury vs sama średnia (wszystko dopasowane na 80%)
  const testErr = (t1, t2) => { const F = getR(t1), G = getR(t2); let m = fitOn(F, G, tv); if (!m || m.b[2] <= 0) { const m1 = fitOn(F, G, tv, false); m = m1 ? { b: [m1.b[0], m1.b[1], 0] } : null; } return m && m.b[1] > 0 ? rmse(F, G, m.b, te) : null; };
  const meanTv = sum(tv.map(p => p.w * p.y)) / W(tv), eMean = Math.sqrt(sum(te.map(p => p.w * (p.y - meanTv) ** 2)) / W(te));
  const eBest = best ? testErr(best.t1, best.t2) : null, eLit = testErr(42, 7);
  const own = !!best && !edge && eBest != null && eBest < 0.97 * Math.min(eMean, eLit != null ? eLit : Infinity) && rg('t1')[1] - rg('t1')[0] <= 40;
  const t1 = own ? best.t1 : 42, t2 = own ? best.t2 : 7;
  const F = getR(t1), G = getR(t2);
  let m = fitOn(F, G, pts), b = m ? m.b.slice() : null, kind = 'full';
  if (!b || b[2] <= 0) { const m1 = fitOn(F, G, pts, false); b = m1 ? [m1.b[0], m1.b[1], 0] : null; kind = 'noFatigue'; }
  if (!b || b[1] <= 0) { b = [sum(pts.map(p => p.w * p.y)) / W(pts), 0, 0]; kind = 'flat'; }
  const eSel = own ? eBest : eLit;
  const eHo = kind === 'flat' || eSel == null ? eMean : eSel;
  return { own, edge, t1, t2, best, r1: rg('t1'), r2t: rg('t2'), b, kind, eHo, eMean, eLit, nHo: te.length, F, G };
}

// ── 4. Obciążenie przyszłe: plan z kalendarza, po jego końcu ścieżka do CTL 60 i 2 tyg. taperu ──
function futureLoad(L, cal) {
  const plan = new Map();
  IR.planEvents(cal).filter(IR.isPlan).forEach(e => { const d = DISC(e.type); if (e.date > T0 && e.date <= RACE && d && d !== 'str' && e.tss > 0) plan.set(e.date, (plan.get(e.date) || 0) + e.tss); });
  const last = [...plan.keys()].sort().pop() || T0;
  const n = diff(T0, RACE), F = new Float64Array(n), kc = Math.exp(-1 / 42);
  let ctl = 0; for (let i = 0; i < L.length; i++) ctl = ctl * kc + L[i] * (1 - kc);
  let ctlLast = null; const tStart = add(RACE, -14);
  for (let j = 0; j < n; j++) {
    const d = add(T0, j + 1); let v;
    if (d <= last) v = plan.get(d) || 0;
    else if (d <= tStart) { if (ctlLast == null) ctlLast = ctl; const a = diff(last, d), A = Math.max(1, diff(last, tStart)); const c0 = ctlLast + (C.CTL_GOAL - ctlLast) * (a - 1) / A, c1 = ctlLast + (C.CTL_GOAL - ctlLast) * a / A; v = Math.max(0, c1 + (c1 - c0) * 41); }
    else v = 0.55 * C.CTL_GOAL;
    F[j] = v; ctl = ctl * kc + v * (1 - kc);
  }
  return { F, lastPlan: last, nPlan: plan.size };
}

// ── 5. Regeneracja: odchylenie HRV i tętna spocz. od własnej bazy (dni t−35…t−8) ~ obciążenie z 1–3 dni wstecz ──
function readinessFit(days, L, from) {
  const at = d => { const i = diff(from, d); return i >= 0 && i < L.length ? L[i] / 100 : 0; };
  const fit = key => {
    const X = [], y = [];
    days.forEach(r => {
      if (!(r[key] > 0)) return;
      const win = days.filter(q => q.date >= add(r.date, -35) && q.date <= add(r.date, -8) && q[key] > 0);
      if (win.length < 10) return;
      X.push([1, at(add(r.date, -1)), at(add(r.date, -2)), at(add(r.date, -3))]); y.push(r[key] - mean(win.map(q => q[key])));
    });
    return ols(X, y);
  };
  return { hrv: fit('hrv'), rhr: fit('rhr') };
}

// ── 6. Masa: bliźniak przeżywa Twoje dni od 30.09 na zapisanym jedzeniu i wydatku modelu Ironroad, potem idzie dalej z planem ──
function massTwin(days, acts, cal) {
  const wm = IR.weightModel(days, T0); if (!wm || !wm.tr.length) return null;
  const P = IR.intakePlan(days, acts, cal, T0), k = P.k, rb = IR.realBurn(days, acts, T0), fill = IR.fillKcal(days, T0);
  const row = d => days.find(r => r.date === d) || { date: d };
  const start = wm.tr[0].date < C.W_START.date ? C.W_START.date : wm.tr[0].date;
  const trAt = d => { const p = wm.tr.find(q => q.date === d); return p ? p.v : null; };
  let kg = trAt(start) ?? wm.tr[0].v; const past = [{ date: start, kg }];
  for (let d = start; d < T0; d = add(d, 1)) { const r = row(d), I = r.kcal > 0 ? r.kcal : fill; const E = k * IR.modelOut(r, acts, kg); kg -= (E - I) / C.KCAL_KG; past.push({ date: add(d, 1), kg }); }
  const kgReal = wm.now, kgTwin = kg;
  // przyszłość: baza z ostatnich 28 dni (bez treningu) skalowana masą + kcal planowanych sesji
  const B0 = P.Bbar, R0 = 1.2 * IR.rmr(kgReal, T0);
  const plan = new Map(); IR.planEvents(cal).filter(IR.isPlan).forEach(e => { if (e.date > T0) plan.set(e.date, (plan.get(e.date) || 0) + IR.planKcal(e, kgReal)); });
  // 29.11.2026: po dacie celu nie ma „ile trzeba jeść” — prognoza idzie wtedy 90 dni naprzód (wcześniej dzielenie przez zero i błąd wykresu)
  const goalD = C.GOAL.date > T0 ? C.GOAL.date : null, horizon = goalD || (add(T0, 90) < RACE ? add(T0, 90) : RACE);
  const fwd = I => { let x = kgReal; const out = [{ date: T0, kg: x }]; let eta = null, Es = 0, Ts = 0, n = 0;
    for (let d = add(T0, 1); d <= (RACE > horizon ? RACE : horizon); d = add(d, 1)) { const tr = (plan.get(d) || 0) * x / kgReal, E = k * (C.PAL * IR.rmr(x, d) + tr);
      if (goalD && d <= goalD) { Es += E; Ts += k * tr; n++; } x -= (E - I) / C.KCAL_KG; out.push({ date: d, kg: x }); if (eta == null && x <= C.GOAL.kg) eta = d; }
    return { out, eta, Eavg: n ? Es / n : null, Tavg: n ? Ts / n : null, at: d => out[Math.min(out.length - 1, Math.max(0, diff(T0, d)))].kg }; };
  const habit = rb.ok ? rb.intake : fill;
  const now = fwd(habit);
  let need = null, eaNeed = null;
  if (goalD) { let lo = 900, hi = 3500; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fwd(mid).at(goalD) > C.GOAL.kg) hi = mid; else lo = mid; }
    need = lo; const needRun = fwd(need); eaNeed = needRun.Tavg != null ? (need - needRun.Tavg) / C.FFM : null; }
  return { past, kgReal, kgTwin, gap: kgReal - kgTwin, k, habit, now, need, eaNeed, wm, start, B0, fill, rb, goalD, horizon };
}
// ── 7. Symulator startu (Monte Carlo 3000) ──
const COURSE = { swim: 1900, bike: 90000, bikeUp: 200, run: 21097.5 };
const T10 = C.TEST_10K || { date: C.SEASON, secs: 3000 };
const HM_OPEN = T10.secs * Math.pow(21.0975 / 10, 1.06); // Riegel z ostatniego testu na 10 km (C.TEST_10K)
const GOAL_T = (C.RACE_SIM && C.RACE_SIM.goal) || [5 * 3600 + 20 * 60, 5 * 3600 + 45 * 60], OK_T = GOAL_T[1] - 15 * 60, BAD_T = GOAL_T[1];
function raceSim(o) {
  seed = 20270815;
  const N = 3000, R = { swim: [], t1: [], bike: [], t2: [], run: [], tot: [] };
  for (let i = 0; i < N; i++) {
    const wet = rnd() < 0.75 ? 0.96 : 1; // pianka dozwolona < 24,5 °C wody; koniec sierpnia — niepewne
    const sw = 19 * (o.css + nrm(15, 5)) * wet * nrm(1.06, 0.03); // 18.11.2026: CSS + 15 s ≈ ciągłe tempo Z2 (2:45), otwarta woda +6%
    const t1 = Math.max(90, nrm(240, 60)), t2 = Math.max(60, nrm(150, 40));
    const P = Math.max(80, nrm(o.ifac, 0.015) * o.ftp) * 0.977, m = o.kg + 10, cda = Math.max(0.28, nrm(0.355, 0.035)); // 18.11.2026: rzeczywisty opór z 12 jazd szosowych z mocą (0,385) −8% za lemondkę
    let v = 9; for (let k = 0; k < 30; k++) { const f = 0.5 * 1.18 * cda * v ** 3 + 0.005 * m * 9.81 * v - P, fp = 1.5 * 1.18 * cda * v ** 2 + 0.005 * m * 9.81; v -= f / fp; }
    const bk = (COURSE.bike / v + m * 9.81 * COURSE.bikeUp * 0.5 / P) * nrm(1, 0.025);
    const fit = 1 + (o.dp + nrm(0, o.dpSd)) / 100;
    // 18.11.2026: bieg z modelu bliźniaka przy tętnie startowym, bez efektu wagi; bez modelu — Riegel z 10 km
    const rn = (o.v0 ? COURSE.run / o.v0 * (1 + nrm(0.05, 0.03)) : HM_OPEN * (1 + nrm(0.08, 0.03))) / fit * (1 + nrm(0.02, 0.01));
    R.swim.push(sw); R.t1.push(t1); R.bike.push(bk); R.t2.push(t2); R.run.push(rn); R.tot.push(sw + t1 + bk + t2 + rn);
  }
  Object.values(R).forEach(a => a.sort((x, y) => x - y));
  const q = a => ({ mid: qnt(a, 0.5), lo: qnt(a, 0.16), hi: qnt(a, 0.84) });
  return { N, tot: R.tot, swim: q(R.swim), t1: q(R.t1), bike: q(R.bike), t2: q(R.t2), run: q(R.run), all: q(R.tot) };
}

// ══════════════ widok ══════════════
const css = `
.tw-sl{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:10px 18px}
.tw-sl label{display:flex;flex-direction:column;gap:4px;font-size:.74rem;color:var(--muted)}
.tw-sl label b{font-family:var(--num);font-weight:var(--num-w);font-size:1.1rem;color:var(--fg)}
.tw-sl input[type=range]{width:100%;accent-color:var(--fg)}
.tw-legs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.tw-legs div{display:flex;flex-direction:column;gap:3px;padding:10px 10px;border-radius:var(--r-tile);background:var(--bg);border:1px solid var(--hair);min-width:0;border-top:3px solid var(--c,var(--hair))}
.tw-legs span{font-size:.64rem;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.tw-legs b{font-family:var(--num);font-weight:var(--num-w);font-size:1.15rem;white-space:nowrap}
.tw-legs small{font-size:.68rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media (max-width:620px){.tw-legs{grid-template-columns:repeat(3,minmax(0,1fr))}}
.tw-bars{display:flex;flex-direction:column;gap:8px}
.tw-bar{display:grid;grid-template-columns:7.2rem 1fr 4.6rem;gap:10px;align-items:center;font-size:.8rem}
.tw-bar .v{text-align:right;font-variant-numeric:tabular-nums}
.tw-bar svg{display:block;width:100%;height:18px;overflow:visible}
.tw-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.tw-leg{display:flex;gap:16px;flex-wrap:wrap;font-size:.76rem;color:var(--muted)}
.tw-leg i{display:inline-block;width:18px;height:0;border-top:2.5px solid;vertical-align:middle;margin-right:6px}
.tw-leg i.tw-d{border-top-style:dashed}
.tw-disc{display:flex;flex-direction:column;gap:6px;padding-top:12px;border-top:1px solid var(--hair)}
.tw-dh{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
.tw-dh h3{margin:0;font-size:.9rem;font-weight:600;display:flex;align-items:center;gap:8px}
.tw-dh h3 i{width:4px;height:16px;border-radius:2px;display:inline-block}
.tw-dh span{font-size:.8rem;color:var(--muted)}
.tw-dh b{font-family:var(--num);font-weight:var(--num-w);font-size:1.05rem;color:var(--fg)}
`;
const ALL_W = 'w0 w1';
const html = `
<style>${css}</style>
<article class="ir-card s12" id="tw-race" data-source="${EI} ${SIDS.join(' ')} acts cal cal2 cal3 ${ALL_W}">
  <div class="tw-top"><h2 style="margin:0">${(C.RACE_SIM || C.RACE).name} · prognoza bliźniaka</h2><div class="ir-row" style="align-items:center"><span class="ir-pill" id="tw-st"><span class="ir-dot"></span>sprawdzam pamięć…</span><button class="ir-btn" id="tw-ref">Odśwież historię</button></div></div>
  <div class="ir-lead"><div class="ir-big" id="tw-time">—</div><div class="ir-delta"><span class="ir-mut">mediana z 3000 symulacji · 68% wyników</span><b id="tw-band">—</b></div></div>
  <div class="tw-legs" id="tw-legs"></div>
  <div class="ir-chart ir-skel" id="tw-hist" style="min-height:150px"></div>
  <div class="tw-sl" id="tw-sl">
    <label>Waga w dniu startu (tylko rower) <b id="tw-kg-v">—</b><input type="range" id="tw-kg" min="${Math.floor(C.GOAL.kg - 7)}" max="${Math.ceil(C.W_START.kg)}" step="0.5" value="${C.GOAL.kg}"></label>
    <label>CSS pływania <b id="tw-css-v">—</b><input type="range" id="tw-css" min="${(C.CSS_SWIM || 150) - 30}" max="${(C.CSS_SWIM || 150) + 20}" step="1" value="${C.CSS_SWIM || 150}"></label>
    <label>FTP roweru <b id="tw-ftp-v">—</b><input type="range" id="tw-ftp" min="${C.FTP_BIKE - 35}" max="${C.FTP_BIKE + 45}" step="1" value="${C.FTP_BIKE}"></label>
    <label>Intensywność roweru (IF) <b id="tw-if-v">0,76</b><input type="range" id="tw-if" min="0.68" max="0.84" step="0.01" value="0.76"></label>
  </div>
  <details class="ir-method"><summary>Metoda</summary><p class="ir-fx" id="tw-race-fx"></p></details>
</article>
<article class="ir-card s12" id="tw-form" data-source="${EI} ${SIDS.join(' ')} acts cal cal2 cal3">
  <div class="ir-ch"><h2>Forma · Ty vs Bliźniak</h2><span class="ir-meta">ostatni rok i prognoza do startu</span></div>
  <div class="tw-leg"><span><i style="border-color:var(--ctl)"></i>Ty — Twoje treningi (średnia z 4 tygodni)</span><span><i style="border-color:var(--atl)"></i>Bliźniak — co wynika z Twojego obciążenia</span><span><i class="tw-d" style="border-color:var(--atl)"></i>Bliźniak — z planu do startu</span></div>
  <div class="tw-disc" id="tw-d-swim"></div>
  <div class="tw-disc" id="tw-d-bike"></div>
  <div class="tw-disc" id="tw-d-run"></div>
  <p class="ir-advice" id="tw-fadv"></p>
  <details class="ir-method"><summary>Metoda</summary><p class="ir-fx" id="tw-form-fx"></p></details>
</article>
<article class="ir-card s7" id="tw-mass" data-source="${ALL_W} acts cal cal2 cal3">
  <div class="ir-ch"><h2>Masa · Ty vs Bliźniak</h2><span class="ir-meta" id="tw-mass-meta">—</span></div>
  <div class="tw-leg"><span><i style="border-color:var(--ctl)"></i>Ty — trend wagi</span><span><i style="border-color:var(--atl)"></i>Bliźniak — z zapisanego jedzenia</span><span><i class="tw-d" style="border-color:var(--atl)"></i>dalej, jedząc jak teraz</span></div>
  <div class="ir-chart ir-skel" id="tw-mchart" style="min-height:220px"></div>
  <div class="ir-kv" id="tw-mkv"></div>
  <p class="ir-advice" id="tw-madv"></p>
  <details class="ir-method"><summary>Metoda</summary><p class="ir-fx" id="tw-mass-fx"></p></details>
</article>
<article class="ir-card s5" id="tw-ready" data-source="${ALL_W} acts">
  <div class="ir-ch"><h2>Regeneracja · Twoja reakcja</h2><span class="ir-pill" id="tw-rst">—</span></div>
  <div class="tw-bars" id="tw-rbars"></div>
  <p class="ir-note" id="tw-rnote"></p>
  <details class="ir-method"><summary>Metoda</summary><p class="ir-fx">HRV(t) − baza i tętno spocz.(t) − baza, baza = średnia z dni t−35…t−8 (≥ 10 nocy) · regresja na obciążenie dnia t−1, t−2, t−3 (na 100 TSS) · słupek = wpływ, wąs = ±1 błąd standardowy · „w nauce”, dopóki &lt; 90 nocy albo R² &lt; 0,10 · stres w pracy nie jest mierzony, więc siedzi w szumie</p></details>
</article>`;

let built = false;
const build = () => { const s = $('blizniak'); if (!s) return false; if (built) return true; s.innerHTML = html; built = true;
  ['tw-kg', 'tw-css', 'tw-ftp', 'tw-if'].forEach(id => $(id).addEventListener('input', drawRace));
  $('tw-ref').addEventListener('click', () => { if (H && H.nAct > 0 && !confirm('Odświeżenie zbuduje historię tylko z Intervals (ostatnie 365 dni) i zastąpi wczytaną historię ze Stravy. Kontynuować?')) return; refreshing = true; draw(); }); return true; };

// ── dane i stan ──
const rowsOf = id => { const d = dash.data(id); return d.status === 'ok' && Array.isArray(d.data) ? d.data : null; };
const stOf = id => dash.data(id).status;
const wellness = () => { const L = []; for (let k = 0; k < 2; k++) { const r = rowsOf('w' + k); if (!r) return null; L.push(r); } return IR.mergeDays(L); };
// Strava z lat od ostatniego odświeżenia (do uzupełnienia dni bez szczegółów w Intervals); brak zgody / błąd = bez uzupełniania
const stravaRecent = () => { if (!H) return []; const out = []; for (let y = +H.end.slice(0, 4); y <= +T0.slice(0, 4); y++) { const id = 's' + y; if (!SIDS.includes(id)) continue; const r = rowsOf(id); if (r) out.push(...r); } return out; };
const calRows = () => { const p = ['cal', 'cal2', 'cal3'].map(rowsOf); return p.every(Boolean) ? [].concat(...p) : null; };
let H = null, refreshing = false, saved = null, S = null, sig = '';
const memP = memInit().then(v => { if (v && !H) { H = v; if (v.hrRest) HR_REST = v.hrRest; } else if (!v && C.DEMO) refreshing = true; draw(); });

function refreshStep() { // czyta Intervals (rok) i Stravę tylko w trakcie odświeżania
  const sids = SIDS.filter(id => +id.slice(1) <= +T0.slice(0, 4) && stOf(id) !== 'missing'); // 29.11.2026: rok bez zbioru nie blokuje odświeżania
  const ids = [EI].concat(sids), bad = ids.filter(id => ['connect', 'declined', 'error'].includes(stOf(id)));
  if (bad.length) { refreshing = false; const who = bad[0] === EI ? 'Intervals' : 'Strava'; return stOf(bad[0]) === 'error' ? who + ' zwróciła błąd: ' + (dash.data(bad[0]).message || '') : 'Połącz i zezwól w Ironroad: ' + who + '.'; }
  const nS = sids.filter(id => stOf(id) === 'ok').length, eiOk = stOf(EI) === 'ok';
  if (nS < sids.length || !eiOk) return `wczytuję · Intervals ${eiOk ? 'rok ✓' : '…'} · Strava ${nS}/${sids.length} lat`;
  const acts = rowsOf('acts'); if (!acts) return 'wczytuję · czekam na aktywności z Intervals';
  const wd = wellness(); if (!wd) return 'wczytuję · czekam na wellness z Intervals';
  const rr = wd.filter(r => r.rhr > 30 && r.date >= add(T0, -90)).map(r => r.rhr);
  H = historyBuild([].concat(...sids.map(rowsOf)), rowsOf(EI), rr.length >= 10 ? Math.round(mean(rr)) : null, acts); refreshing = false; sig = '';
  memSave(H).then(okSave => { saved = okSave; draw(); });
  return null;
}

function train(acts, cal, days) { // od 16.11.2026: model formy osobno dla pływania, roweru i biegu
  const sr = stravaRecent();
  const k = H.at + '|' + T0 + '|' + acts.length + '|' + sr.length + '|' + cal.length + '|' + days.length + '|' + (days[days.length - 1] || {}).date;
  if (S && k === sig) return S; sig = k;
  const A = assemble(H, acts, sr), L = A.arr;
  const FL = futureLoad(L, cal);
  const all = new Float64Array(L.length + FL.F.length); all.set(L); all.set(FL.F, L.length);
  const iT = L.length - 1, D = {};
  ['swim', 'bike', 'run'].forEach(key => {
    const pts = A[key], o = { key, pts, unit: A.unit[key], B: null, curve: null, dp: 0, dpSd: 3, you: [] };
    if (pts.length >= 20 && o.unit) {
      const B = fitBanister(L, pts), F = resp(all, B.t1), G = resp(all, B.t2);
      o.B = B; o.curve = Array.from(all, (_, i) => B.b[0] + B.b[1] * F[i] - B.b[2] * G[i]);
      o.dp = Math.max(-8, Math.min(12, o.curve[o.curve.length - 1] - o.curve[iT])); o.dpSd = Math.max(1, Math.min(4, B.eHo * 0.5));
      if (B.b[2] > 0 && B.b[1] > 0) { const x = (B.b[2] * G[iT + 1] * B.t1) / (B.b[1] * F[iT + 1] * B.t2); o.taper = x > 1 ? Math.round(Math.log(x) / (1 / B.t2 - 1 / B.t1)) : 0; }
    }
    // Ty: średnia ważona sesji z ostatnich 28 dni (punkt na dzień, gdy jest choć jedna sesja)
    for (let i = Math.max(0, iT - 400); i <= iT; i++) { const w = pts.filter(p => p.i <= i && p.i > i - 28); if (w.length) o.you.push({ i, y: sum(w.map(p => p.w * p.y)) / sum(w.map(p => p.w)) }); }
    D[key] = o;
  });
  const RF = readinessFit(days, L, H.from);
  S = { A, L, FL, iT, D, dp: D.run.dp, dpSd: D.run.dpSd, RF, kgTest: IR.kgAt(days, T10.date), acts, cal, days, MT: massTwin(days, acts, cal) };
  return S;
}
// ── wykresy ──
const axis = g => { g.selectAll('text').style('fill', 'var(--muted)').style('font-size', '11px'); g.selectAll('line').style('stroke', 'var(--grid)'); g.select('.domain').remove(); };
const svgIn = (el, H) => { el.classList.remove('ir-skel'); el.querySelectorAll('svg,.ir-tip,p').forEach(s => s.remove()); const W = Math.max(280, el.clientWidth || 600); const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H).style('touch-action', 'pan-y'); return { svg, W }; };
const tipBox = el => { const t = document.createElement('div'); t.className = 'ir-tip'; el.appendChild(t); return { show(x, h) { t.innerHTML = h; t.style.opacity = 1; const bw = el.clientWidth, tw = t.offsetWidth; t.style.left = Math.max(0, Math.min(bw - tw, x - tw / 2)) + 'px'; t.style.top = '0px'; }, hide() { t.style.opacity = 0; } }; };
const scrubOn = (svg, x0, y0, w, h, move, hide) => svg.append('rect').attr('x', x0).attr('y', y0).attr('width', w).attr('height', h).style('fill', 'transparent').on('pointerdown pointermove', move).on('pointerleave', ev => { if (ev.pointerType === 'mouse') hide(); });
const kvHtml = L => L.map(([k, v, c, s]) => `<div><span>${k}</span><b class="${c || ''}">${v}</b>${s ? `<small class="ir-kv-sub">${s}</small>` : ''}</div>`).join('');

function drawRace() {
  if (!S) return;
  const kg = +$('tw-kg').value, css = +$('tw-css').value, ftp = +$('tw-ftp').value, ifac = +$('tw-if').value;
  $('tw-kg-v').textContent = f1(kg) + ' kg'; $('tw-css-v').textContent = mmss(css) + ' /100 m'; $('tw-ftp-v').textContent = ftp + ' W'; $('tw-if-v').textContent = f2(ifac) + ' · ' + f0(ifac * ftp) + ' W';
  const dB = S.D.bike.curve ? S.D.bike.dp : 0, dW = S.D.swim.curve ? S.D.swim.dp : 0;
  const RY = S.D.run.you, yNow = RY.length ? RY[RY.length - 1].y : 0;
  const v0 = H.bI ? Math.exp(H.bI[0] + H.bI[1] * hrr(RACE_HR) + yNow / 100) : null;
  const R = raceSim({ kg, css: css / (1 + dW / 100), ftp: ftp * (1 + dB / 100), ifac, dp: S.dp, dpSd: S.dpSd, v0 });
  const t = hms(R.all.mid); $('tw-time').innerHTML = t.slice(0, -3) + '<small>' + t.slice(-3) + '</small>';
  const tCls = R.all.mid <= OK_T ? 'ir-ok' : R.all.mid <= BAD_T ? 'ir-warn' : 'ir-bad';
  $('tw-band').innerHTML = `<span class="${tCls}">${hm(R.all.lo)}–${hm(R.all.hi)}</span> · Twój cel ${hm(GOAL_T[0])}–${hm(GOAL_T[1])}`;
  const legs = [['Pływanie', R.swim, 'var(--swimD)', mmss(R.swim.mid / 19) + ' /100 m'], ['T1', R.t1, '', ''], ['Rower', R.bike, 'var(--bikeD)', f1(90000 / R.bike.mid * 3.6) + ' km/h'], ['T2', R.t2, '', ''], ['Bieg', R.run, 'var(--runD)', mmss(R.run.mid / 21.0975) + ' /km']];
  $('tw-legs').innerHTML = legs.map(([n, q, c, sub]) => `<div style="--c:${c || 'var(--hair)'}"><span>${n}</span><b>${hms(q.mid)}</b><small>${sub || '±' + mmss((q.hi - q.lo) / 2)}</small></div>`).join('');
  const el = $('tw-hist'), Hh = 150, { svg, W } = svgIn(el, Hh), m = { t: 8, r: 10, b: 22, l: 10 };
  const lo = R.tot[Math.floor(R.N * 0.005)], hi = R.tot[Math.floor(R.N * 0.995)];
  const x = d3.scaleLinear([lo, hi], [m.l, W - m.r]);
  const bins = d3.bin().domain([lo, hi]).thresholds(d3.range(Math.floor(lo / 120) * 120, hi + 120, 120))(R.tot.filter(v => v >= lo && v <= hi));
  const y = d3.scaleLinear([0, d3.max(bins, b => b.length)], [Hh - m.b, m.t]);
  svg.append('rect').attr('x', x(R.all.lo)).attr('width', x(R.all.hi) - x(R.all.lo)).attr('y', m.t).attr('height', Hh - m.t - m.b).style('fill', 'var(--fg)').style('opacity', .05);
  GOAL_T.map(v => [v, hm(v)]).forEach(([v, tx]) => { if (v < lo || v > hi) return; svg.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--ref)').style('stroke-dasharray', '3 3'); svg.append('text').attr('x', x(v) + 3).attr('y', m.t + 9).text(tx).style('fill', 'var(--muted)').style('font-size', '11px'); });
  svg.append('g').selectAll('rect').data(bins).join('rect').attr('x', b => x(b.x0) + 1).attr('width', b => Math.max(0, x(b.x1) - x(b.x0) - 2)).attr('y', b => y(b.length)).attr('height', b => y(0) - y(b.length)).attr('rx', 2)
    .style('fill', b => b.x1 <= OK_T ? 'var(--ok)' : b.x0 >= BAD_T ? 'var(--bad)' : 'var(--warn)').style('opacity', .75);
  svg.append('line').attr('x1', x(R.all.mid)).attr('x2', x(R.all.mid)).attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--fg)').style('stroke-width', 1.5);
  svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(W < 500 ? 4 : 7).tickSize(0).tickPadding(6).tickFormat(v => hm(v))).call(axis);
  const tp = tipBox(el);
  scrubOn(svg, m.l, m.t, W - m.l - m.r, Hh - m.t - m.b, ev => { const [px] = d3.pointer(ev); const v = x.invert(px), b = bins.find(q => v >= q.x0 && v < q.x1); if (!b) return; const share = R.tot.filter(tt => tt <= b.x1).length / R.N * 100; tp.show(px / W * el.clientWidth, `<div class="d">${hm(b.x0)}–${hm(b.x1)}</div>${f1(b.length / R.N * 100)}% symulacji · meta do ${hm(b.x1)}: <b>${f0(share)}%</b>`); }, () => tp.hide());
  $('tw-race-fx').innerHTML = `Trasa 2026: pływanie 1,9 km (jezioro Malta), rower 90 km +200 m, bieg 21,1 km; data startu jak w Ironroad (${dm(RACE)}). ` +
    `<b>Pływanie</b>: (CSS + N(15 ± 5) s ≈ Twoje ciągłe tempo Z2) × 19 × pianka −4% (dozwolona przy wodzie &lt; 24,5 °C — przyjęte 75% szans pod koniec sierpnia) × otwarta woda (nawigacja, mało doświadczenia) +6 ± 3%. ` +
    `<b>T1/T2</b>: 4:00 ± 1:00 i 2:30 ± 0:40. ` +
    `<b>Rower</b>: moc = IF × FTP, prędkość z równania mocy na płaskim (CdA 0,355 ± 0,035 m² — Twój rzeczywisty opór z 12 jazd szosowych z mocą (0,385) −8% za lemondkę, Crr 0,005, ρ 1,18 kg/m³, sprawność napędu 97,7%, masa = waga + 10 kg) + połowa pracy na 200 m przewyższenia, wiatr ± 2,5%. ` +
    `<b>Bieg</b>: tempo z Twojego modelu tętno → tempo (tego samego co w Formie) przy tętnie startowym ${RACE_HR} bpm , na dzisiejszym poziomie formy = ${v0 ? mmss(1000 / v0) + ' /km' : '— (brak modelu, więc Riegel z 10 km ' + hms(T10.secs) + ' (' + dm(T10.date) + ') = ' + hms(HM_OPEN) + ' i spadek po rowerze 8 ± 3%)'}; ÷ zmiana formy do startu według bliźniaka (${sgn(S.dp)}% ± ${f1(S.dpSd)}%); × zmęczenie po rowerze i dryf przy tym samym tętnie 5 ± 3%; waga nie zmienia tempa biegu × upał ~25 °C +2 ± 1%. ` +
    `<b>Forma do startu</b>: suwaki to Twoje wartości dziś (FTP i CSS z Intervals); symulator dokłada zmianę formy, którą bliźniak liczy z planu: rower ${sgn(dB)}% mocy (FTP na start ${f0(ftp * (1 + dB / 100))} W), pływanie ${sgn(dW)}% prędkości (CSS na start ${mmss(css / (1 + dW / 100))}), bieg ${sgn(S.dp)}%. Karta Forma pokazuje porównywalne markery treningowe (bieg przy 152–158 bpm, rower przy 140 bpm na trenażerze, pływanie na 1500 m) — to nie są tempa startowe.`;
}

// od 16.11.2026: forma w jednostkach, osobno pływanie / rower / bieg
const DSC = {
  swim: { name: 'Pływanie', what: 'tempo na 100 m', c: 'var(--swimD)', fmt: v => mmss(v) + ' /100 m', short: v => mmss(v), lower: true },
  bike: { name: 'Rower', what: `moc przy tętnie ${REF.bike} (trenażer)`, c: 'var(--bikeD)', fmt: v => f0(v) + ' W', short: v => f0(v), lower: false },
  run: { name: 'Bieg', what: 'tempo przy tętnie 152–158', c: 'var(--runD)', fmt: v => mmss(v) + ' /km', short: v => mmss(v), lower: true }
};
function drawDisc(o) {
  const box = $('tw-d-' + o.key), M = DSC[o.key], iT = S.iT, day = i => add(H.from, i), i0 = Math.max(0, iT - 365);
  const pts = o.pts.filter(p => p.i >= i0 && p.src === 'h'), you = o.you.filter(p => p.i >= i0);
  const lastYou = you[you.length - 1], u = o.unit;
  const head = `<div class="tw-dh"><h3><i style="background:${M.c}"></i>${M.name} · ${M.what}</h3><span>`;
  if (!u || pts.length < 3) { box.innerHTML = head + `za mało sesji z danymi (${pts.length}) — bliźniak zbiera</span></div>`; return null; }
  const now = lastYou ? u(lastYou.y) : null, start = o.curve ? u(o.curve[o.curve.length - 1]) : null;
  const better = (a, b) => M.lower ? a < b : a > b;
  box.innerHTML = head + `Ty dziś <b>${now != null ? M.fmt(now) : '—'}</b>` + (start != null ? ` · Bliźniak na start <b class="${better(start, now) ? 'ir-ok' : 'ir-warn'}">${M.fmt(start)}</b>` : ' · model jeszcze się uczy') + `</span></div><div class="ir-chart" style="min-height:150px"></div>`;
  const el = box.querySelector('.ir-chart'), Hh = 150, { svg, W } = svgIn(el, Hh), m = { t: 10, r: 52, b: 22, l: 52 };
  const x = d3.scaleUtc([parseD(day(i0)), parseD(RACE)], [m.l, W - m.r]);
  const cv = o.curve ? o.curve.slice(i0).map(u) : [];
  const vals = pts.map(p => u(p.y)).concat(you.map(p => u(p.y)), cv).sort((a, b) => a - b);
  const lo = qnt(vals, 0.04), hi = qnt(vals, 0.96), pd = (hi - lo) * 0.15 || 1;
  const y = d3.scaleLinear(M.lower ? [hi + pd, lo - pd] : [lo - pd, hi + pd], [Hh - m.b, m.t]);
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(M.short)).call(axis);
  svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(W < 520 ? 4 : 8).tickSize(0).tickPadding(6).tickFormat(d => ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][d.getUTCMonth()])).call(axis);
  const inR = v => v >= Math.min(...y.domain()) && v <= Math.max(...y.domain());
  svg.append('g').selectAll('circle').data(pts.filter(p => inR(u(p.y)))).join('circle').attr('cx', p => x(parseD(p.date))).attr('cy', p => y(u(p.y))).attr('r', 2.4).style('fill', 'var(--ctl)').style('opacity', .3);
  const xT = x(parseD(T0)); svg.append('line').attr('x1', xT).attr('x2', xT).attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--axis)').style('stroke-dasharray', '2 3');
  const cl = v => Math.max(Math.min(...y.range()), Math.min(Math.max(...y.range()), y(v)));
  if (o.curve) {
    const ln = d3.line().x(i => x(parseD(day(i)))).y(i => cl(u(o.curve[i]))).curve(d3.curveMonotoneX);
    svg.append('path').datum(d3.range(i0, iT + 1)).attr('d', ln).style('fill', 'none').style('stroke', 'var(--atl)').style('stroke-width', 2);
    svg.append('path').datum(d3.range(iT, o.curve.length)).attr('d', ln).style('fill', 'none').style('stroke', 'var(--atl)').style('stroke-width', 2).style('stroke-dasharray', '5 4');
    svg.append('circle').attr('cx', x(parseD(RACE))).attr('cy', cl(start)).attr('r', 4).style('fill', 'var(--atl)');
    svg.append('text').attr('x', x(parseD(RACE)) + 6).attr('y', cl(start) + 4).text(M.short(start)).style('fill', 'var(--atl)').style('font-size', '11px').style('font-weight', 600);
  }
  svg.append('path').datum(you).attr('d', d3.line().x(p => x(parseD(day(p.i)))).y(p => cl(u(p.y))).curve(d3.curveMonotoneX)).style('fill', 'none').style('stroke', 'var(--ctl)').style('stroke-width', 2.6);
  if (lastYou) svg.append('circle').attr('cx', x(parseD(day(lastYou.i)))).attr('cy', cl(now)).attr('r', 4).style('fill', 'var(--ctl)').style('stroke', 'var(--panel)').style('stroke-width', 2);
  const tp = tipBox(el), rule = svg.append('line').attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--axis)').style('opacity', 0);
  scrubOn(svg, m.l, m.t, W - m.l - m.r, Hh - m.t - m.b, ev => { const [px] = d3.pointer(ev); const d = IR.iso(+x.invert(px)), i = diff(H.from, d); rule.attr('x1', px).attr('x2', px).style('opacity', 1);
    const yu = you.find(p => p.i === i), ses = pts.filter(p => p.i === i);
    tp.show(px / W * el.clientWidth, `<div class="d">${dm(d)}${i > iT ? ' · z planu' : ''}</div>${yu ? `Ty <b>${M.fmt(u(yu.y))}</b><br>` : ''}${o.curve && i < o.curve.length ? `Bliźniak <b>${M.fmt(u(o.curve[i]))}</b>` : ''}${ses.length ? `<br>sesja: ${M.fmt(u(ses[0].y))}` : ''}`); }, () => { tp.hide(); rule.style('opacity', 0); });
  return { now, start, gap: lastYou && lastYou.i >= iT - 21 && o.curve ? lastYou.y - o.curve[lastYou.i] : null, better: better(start, now) };
}
function drawForm() {
  const R = {}; ['swim', 'bike', 'run'].forEach(k => { R[k] = drawDisc(S.D[k]); });
  const t = [];
  ['swim', 'bike', 'run'].forEach(k => { const r = R[k], M = DSC[k]; if (!r || r.now == null) return;
    let s = `${M.name}: `;
    if (r.gap != null) s += Math.abs(r.gap) < 1.5 ? 'idziesz dokładnie tak, jak wynika z treningu' : r.gap > 0 ? 'jesteś lepszy, niż wynika z samego treningu' : 'jesteś słabszy, niż wynika z treningu (praca, sen, deficyt?)';
    if (r.start != null) s += `${r.gap != null ? '; ' : ''}z planem bliźniak przewiduje na start ${M.fmt(r.start)} (dziś ${M.fmt(r.now)})`;
    t.push(s + '.'); });
  const a = $('tw-fadv'); a.className = 'ir-advice'; a.textContent = t.join(' ') || 'Bliźniak zbiera dane.';
  const sc = H.scale, B = k => S.D[k].B;
  $('tw-form-fx').innerHTML = `<b>Ty</b>: każda sesja przeliczona na jedną porównywalną miarę — bieg: tempo przy tętnie 152–158 (liczone dla ${REF.run}; tętno spocz. ${HR_REST}) (z prędkości, tętna i przewyższenia każdego biegu ≥ 20 min na zewnątrz); rower: moc przy tętnie ${REF.bike} na trenażerze (moc = IF × FTP z daty: wg historii FTP z konfiguracji, obecnie ${C.FTP_BIKE} W); pływanie: tempo na 100 m przeliczone na 1500 m. Linia = średnia ważona z ostatnich 4 tygodni. Dane z ostatniego roku z Intervals; starsze biegi ze Stravy uczą model, ale nie są rysowane. ` +
    `<b>Bliźniak</b>: dla każdej dyscypliny osobno model Banistera — forma rośnie z całego obciążenia (TSS z Intervals; starsze — relative effort ze Stravy × skala P ${f2(sc.swim.k)}, R ${f2(sc.bike.k)}, B ${f2(sc.run.k)}) i zanika ze stałą τ₁, zmęczenie ze stałą τ₂; przyszłość z TSS planu w kalendarzu do ${dm(S.FL.lastPlan)}, potem dojście do CTL ${C.CTL_GOAL} i 2 tyg. taperu. Stałe: ${['swim', 'bike', 'run'].map(k => B(k) ? `${DSC[k].name.toLowerCase()} ${B(k).t1}/${B(k).t2} dni (${B(k).own ? 'Twoje' : 'z literatury'})` : `${DSC[k].name.toLowerCase()} —`).join(', ')} — Twoje, gdy dane je rozróżniają, inaczej 42/7; siła reakcji zawsze z Twoich danych. ` +
    `<b>Historia</b>: ${f0(H.nI)} aktywności z Intervals z ostatniego roku + ${f0(H.nAct)} ze Stravy od ${dmy(H.first)}, pobrane ${dm(H.at.slice(0, 10))}${S.A.nFillLive ? ` · po tej dacie ${f0(S.A.nFillLive)} dni bez szczegółów w Intervals uzupełnione ze Stravy` : ''}. ` +
    `<b>Sprawdzian</b>: τ wybierane na 20% sesji, błąd mierzony na ostatnich 20%, których model nie widział: ${['swim', 'bike', 'run'].map(k => B(k) ? `${DSC[k].name.toLowerCase()} ${f1(B(k).eHo)}% (bez modelu ${f1(B(k).eMean)}%, ${B(k).nHo} sesji)` : null).filter(Boolean).join(', ') || '—'}.`;
}
function drawMass() {
  const M = S.MT, el = $('tw-mchart');
  if (!M) { el.classList.remove('ir-skel'); return; }
  $('tw-mass-meta').textContent = `od ${dm(M.start)} · kalibracja k ${f2(M.k)}`;
  const end = M.horizon, Hh = 210, { svg, W } = svgIn(el, Hh), m = { t: 12, r: 40, b: 24, l: 32 };
  const x = d3.scaleUtc([parseD(M.start), parseD(end)], [m.l, W - m.r]);
  const tr = M.wm.tr.filter(p => p.date >= M.start), wi = M.wm.wi.filter(p => p.date >= M.start), fut = M.now.out.filter(p => p.date <= end);
  if (!fut.length) fut.push({ date: T0, kg: M.kgReal });
  const all = tr.map(p => p.v).concat(M.past.map(p => p.kg), fut.map(p => p.kg), wi.map(p => p.kg), [C.GOAL.kg]);
  const y = d3.scaleLinear([d3.min(all) - 0.5, d3.max(all) + 0.3], [Hh - m.b, m.t]).nice();
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r))).call(axis);
  svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(W < 520 ? 4 : 6).tickSize(0).tickPadding(8).tickFormat(d3.utcFormat('%-d.%m'))).call(axis);
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(C.GOAL.kg)).attr('y2', y(C.GOAL.kg)).style('stroke', 'var(--muted)').style('stroke-dasharray', '4 4');
  svg.append('text').attr('x', W - m.r + 6).attr('y', y(C.GOAL.kg) + 4).text(f1(C.GOAL.kg).replace(',0', '')).style('fill', 'var(--fg)').style('font-size', '12px').style('font-weight', 600);
  const xT = x(parseD(T0)); svg.append('line').attr('x1', xT).attr('x2', xT).attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--axis)').style('stroke-dasharray', '2 3');
  svg.append('g').selectAll('circle').data(wi).join('circle').attr('cx', p => x(parseD(p.date))).attr('cy', p => y(p.kg)).attr('r', 2.2).style('fill', 'var(--panel)').style('stroke', 'var(--ctl)').style('opacity', .6);
  const ln = d3.line().x(p => x(parseD(p.date))).y(p => y(p.kg ?? p.v)).curve(d3.curveMonotoneX);
  svg.append('path').datum(M.past).attr('d', ln).style('fill', 'none').style('stroke', 'var(--atl)').style('stroke-width', 2.2);
  svg.append('path').datum(fut).attr('d', ln).style('fill', 'none').style('stroke', 'var(--atl)').style('stroke-width', 2.2).style('stroke-dasharray', '5 4');
  svg.append('path').datum(tr).attr('d', ln).style('fill', 'none').style('stroke', 'var(--ctl)').style('stroke-width', 2.6);
  const e31 = fut[fut.length - 1].kg;
  svg.append('text').attr('x', W - m.r + 6).attr('y', y(e31) + (Math.abs(y(e31) - y(C.GOAL.kg)) < 12 ? -6 : 4)).text(f1(e31)).style('fill', 'var(--atl)').style('font-size', '11px');
  const tp = tipBox(el), rule = svg.append('line').attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'var(--axis)').style('opacity', 0);
  scrubOn(svg, m.l, m.t, W - m.l - m.r, Hh - m.t - m.b, ev => { const [px] = d3.pointer(ev); const d = IR.iso(+x.invert(px)); rule.attr('x1', px).attr('x2', px).style('opacity', 1);
    const t = tr.find(p => p.date === d), b = M.past.find(p => p.date === d) || fut.find(p => p.date === d);
    tp.show(px / W * el.clientWidth, `<div class="d">${dm(d)}</div>${t ? `Ty <b>${f1(t.v)} kg</b> · ` : ''}${b ? `Bliźniak <b>${f1(b.kg)} kg</b>` : ''}`); }, () => { tp.hide(); rule.style('opacity', 0); });
  const eaOk = M.eaNeed != null && M.eaNeed >= C.EA_AVG, eta = M.now.eta;
  const GK = f1(C.GOAL.kg).replace(',0', '') + ' kg', GD = dm(C.GOAL.date), ED = dm(end), etaTx = eta ? dm(eta) + (eta.slice(0, 4) !== T0.slice(0, 4) ? '.' + eta.slice(0, 4) : '') : null;
  $('tw-mkv').innerHTML = kvHtml([
    ['Ty vs Bliźniak dziś', sgn(M.gap) + ' kg', Math.abs(M.gap) < 0.6 ? 'ir-ok' : 'ir-warn', `Ty ${f1(M.kgReal)} · Bliźniak ${f1(M.kgTwin)}`],
    [`${ED} jedząc jak teraz`, f1(e31) + ' kg', e31 <= C.GOAL.kg + 0.2 ? 'ir-ok' : 'ir-warn', `${f0(M.habit)} kcal/d · ${GK} ${etaTx || 'po starcie'}`],
    M.goalD ? [`Na ${GK} ${GD} trzeba`, f0(M.need) + ' kcal/d', eaOk ? 'ir-ok' : 'ir-bad', `EA ⌀ ${f0(M.eaNeed)} — ${eaOk ? 'w limicie' : 'poniżej limitu ' + C.EA_AVG}`]
      : ['Cel ' + GD, M.kgReal <= C.GOAL.kg + 0.2 ? 'osiągnięty' : 'minął', M.kgReal <= C.GOAL.kg + 0.2 ? 'ir-ok' : 'ir-warn', 'ustaw nowy cel w C.GOAL']
  ]);
  const t = [];
  t.push(Math.abs(M.gap) < 0.6 ? `Bliźniak, jedząc dokładnie to, co zapisałeś, waży dziś tyle co Ty (${sgn(M.gap)} kg) — zapisy jedzenia i model wydatku się zgadzają, prognozie można ufać.` :
    M.gap > 0 ? `Ważysz ${f1(M.gap)} kg więcej niż bliźniak, który jadł dokładnie to, co zapisałeś. Ta różnica to ok. ${f0(M.gap * C.KCAL_KG / Math.max(1, diff(M.start, T0)))} kcal dziennie, których zapisy nie pokazują — najczęściej niezapisane dni (weekendy w domu liczone średnią) albo porcje większe niż wpisane.` :
    `Ważysz ${f1(-M.gap)} kg mniej niż bliźniak — spalasz więcej, niż liczy model, albo zapisujesz z zapasem.`);
  t.push(`Jedząc jak przez ostatnie 28 dni (${f0(M.habit)} kcal), bliźniak dochodzi do ${f1(e31)} kg na ${ED}${etaTx ? ` i do ${GK} ${etaTx}` : ''}.`);
  if (M.goalD) t.push(eaOk ? `Na ${GK} do ${GD} wystarczy średnio ${f0(M.need)} kcal/d — mieści się w limicie dostępności energii.` : `Na ${GK} do ${GD} trzeba by jeść średnio ${f0(M.need)} kcal/d, a to daje dostępność energii ok. ${f0(M.eaNeed)} — poniżej Twojego limitu ${C.EA_AVG}. Do wyboru: późniejsza data albo świadome zejście z limitu EA.`);
  else t.push(`Data celu (${GD}) minęła — wpisz nowy cel w stałych Ironroad, żeby bliźniak policzył, ile trzeba jeść.`);
  const a = $('tw-madv'); a.className = 'ir-advice ' + (Math.abs(M.gap) >= 0.6 || (M.goalD && !eaOk) ? 'warn' : 'ok'); a.textContent = t.join(' ');
  $('tw-mass-fx').innerHTML = `<b>Ty</b>: trend wagi z Ironroad (średnia wykładnicza ~7 dni) i ważenia. <b>Bliźniak</b>: startuje z Twojego trendu ${dm(M.start)} i dzień po dniu: masa −= (wydatek − jedzenie) / 7700; jedzenie = zapisane kcal, dzień bez zapisu = średnia z zapisanych dni domowych (${f0(M.fill)} kcal); wydatek = k × (${f2(C.PAL)} · Mifflin + treningi) — ten sam model i ta sama kalibracja wagą k = ${f2(M.k)} co w Dziś i Waga. Dalej: baza bez treningu ${f0(M.B0)} kcal maleje z masą, plus kcal sesji z planu, jedzenie = Twoja średnia z 28 dni. „Trzeba” = jedzenie, przy którym bliźniak ma ${f1(C.GOAL.kg)} kg ${dm(C.GOAL.date)}; EA = (jedzenie − trening z planu) / FFM ${f1(C.FFM)} kg.`;
}

function drawReady() {
  const RF = S.RF, box = $('tw-rbars');
  const rows = [];
  [['hrv', 'HRV', 'ms', RF.hrv, -1], ['rhr', 'Tętno sp.', 'bpm', RF.rhr, 1]].forEach(([k, n, u, f, bad]) => { if (!f) return; [1, 2, 3].forEach(l => rows.push({ k, n: `${n} · ${l}. dzień`, v: f.b[l], se: f.se[l], u, bad })); });
  const learning = !RF.hrv || RF.hrv.n < 90 || RF.hrv.r2 < 0.1;
  $('tw-rst').innerHTML = `<span class="ir-dot ${learning ? 'warn' : 'ok'}"></span>${learning ? 'w nauce' : 'nauczony'} · ${RF.hrv ? RF.hrv.n : 0} nocy`;
  if (!rows.length) { box.innerHTML = '<p class="ir-note">Za mało nocy z HRV do dopasowania.</p>'; return; }
  const ext = Math.max(1, d3.max(rows, r => Math.abs(r.v) + (r.se || 0)));
  box.innerHTML = rows.map((r, i) => `<div class="tw-bar"><span>${r.n}</span><span id="tw-rb${i}"></span><span class="v ${r.v * r.bad > 0 && Math.abs(r.v) > (r.se || 0) ? 'ir-warn' : ''}">${sgn(r.v)} ${r.u}</span></div>`).join('');
  rows.forEach((r, i) => {
    const W = 160, svg = d3.select('#tw-rb' + i).append('svg').attr('viewBox', `0 0 ${W} 18`).attr('preserveAspectRatio', 'none');
    const x = d3.scaleLinear([-ext, ext], [2, W - 2]);
    svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', 0).attr('y2', 18).style('stroke', 'var(--axis)').attr('vector-effect', 'non-scaling-stroke');
    svg.append('rect').attr('x', Math.min(x(0), x(r.v))).attr('width', Math.abs(x(r.v) - x(0))).attr('y', 4).attr('height', 10).attr('rx', 2).style('fill', r.v * r.bad > 0 ? 'var(--warn)' : 'var(--ok)').style('opacity', .7);
    if (r.se) svg.append('line').attr('x1', x(r.v - r.se)).attr('x2', x(r.v + r.se)).attr('y1', 9).attr('y2', 9).style('stroke', 'var(--fg)').attr('vector-effect', 'non-scaling-stroke');
  });
  const h = RF.hrv, r = RF.rhr;
  $('tw-rnote').textContent = h ? `Na każde 100 TSS: HRV ${sgn(h.b[1])} ms dzień po, ${sgn(h.b[2])} po 2 dniach, ${sgn(h.b[3])} po 3${r ? `; tętno spocz. ${sgn(r.b[1])} bpm dzień po` : ''} (R² ${f2(h.r2)}).` + (learning ? ' Kierunek już widać, ale model wyjaśnia jeszcze mało — będzie pewniejszy z kolejnymi miesiącami nocy z pierścienia.' : (Math.abs(h.b[3]) < Math.abs(h.b[1]) / 2 ? ' Po ciężkim dniu HRV wraca zwykle w 2–3 dni.' : ' Po ciężkim dniu HRV wraca dłużej niż 3 dni — zostaw zapas przed akcentem.')) : '';
}

function draw() {
  if (window.IRpage !== 'blizniak' && !window.IRall) return;
  if (!build()) return;
  const st = $('tw-st'), btn = $('tw-ref');
  const acts = rowsOf('acts'), cal = calRows(), days = wellness();
  btn.disabled = refreshing;
  if (refreshing) { const msg = refreshStep(); if (msg) { st.innerHTML = `<span class="ir-dot ${/błąd|Połącz/.test(msg) ? 'bad' : ''}"></span>${msg}`; if (!H) return; } }
  if (!H) { st.innerHTML = `<span class="ir-dot warn"></span>${memState === 'checking' ? 'sprawdzam pamięć…' : memState === 'old' ? 'nowa wersja bliźniaka (spójne markery roweru) — naciśnij Odśwież historię' : 'brak historii — naciśnij Odśwież historię'}`; btn.textContent = memState === 'checking' ? 'Odśwież historię' : 'Wczytaj historię'; return; }
  btn.textContent = 'Odśwież historię';
  if (!acts || !cal || !days) { st.innerHTML = '<span class="ir-dot"></span>czekam na dane z Intervals…'; return; }
  train(acts, cal, days);
  if (!refreshing) st.innerHTML = `<span class="ir-dot ${memState === 'ok' ? 'ok' : 'warn'}"></span>historia: rok z Intervals (${f0(H.nI)})${H.nAct ? ' + Strava od ' + H.first.slice(0, 4) : ''} · pobrana ${dm(H.at.slice(0, 10))}${memState === 'ok' ? '' : ' · tylko w tej sesji'}${H.hrRest ? ` · tętno spocz. ${H.hrRest}` : ' · naciśnij Odśwież historię (tętno spocz.)'}`;
  drawRace(); drawForm(); drawMass(); drawReady();
}
window.addEventListener('ir-page', draw);
window.addEventListener('ir-day', () => { T0 = IR.todayLocal(); sig = ''; S = null; draw(); });
dash.onData(draw);
})();