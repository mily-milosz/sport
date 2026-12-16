// Ironroad · tryb demo: fikcyjny sportowiec, dane generowane deterministycznie względem dzisiejszej daty.
// Te same kształty wierszy co z Intervals (store.js), więc wszystkie widoki i modele działają bez klucza API.
window.IR_DEMO = (() => {
  const IR = window.IR, C = IR.C, { add, diff, mon, dow } = IR;
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  // tydzień wzorcowy: [dzień tyg. (0 = nd), typ, nazwa, minuty, TSS]
  const WEEK = [
    [1, 'Swim', 'Pływanie technika (1500)', 45, 34],
    [2, 'Run', 'Bieg tempo 3×8′', 52, 62],
    [3, 'VirtualRide', 'Rower Z2', 75, 58],
    [3, 'WeightTraining', 'Siła nogi', 40, 0],
    [4, 'Swim', 'Pływanie CSS (2000)', 58, 46],
    [6, 'Ride', 'Rower długi Z2', 150, 118],
    [0, 'Run', 'Bieg długi', 95, 92]
  ];
  const data = T => {
    const r = rng(20270912), n = (m, s) => m + s * (r() + r() + r() - 1.5) * 1.15;
    const from = add(T, -400), to = C.RACE.date, cal = [], acts = [], tssDay = new Map(), planDay = new Map();
    let id = 1000;
    for (let d = mon(from); d <= to; d = add(d, 1)) {
      const wk = Math.floor(diff(mon(from), d) / 7), deload = wk % 4 === 3, grow = 0.72 + 0.28 * Math.min(1, Math.max(0, diff(add(T, -400), d) / 520));
      WEEK.filter(w => w[0] === dow(d)).forEach(([, type, name, min, tss]) => {
        const k = (deload ? 0.62 : 1) * grow, e = { id: String(++id), date: d, end: null, category: 'WORKOUT', type, name: name + (deload && /długi/.test(name) ? ' · odciążenie' : ''), tss: tss ? Math.round(tss * k) : null, secs: Math.round(min * k) * 60, ctl: null, atl: null };
        const roll = r(), jit = n(1, 0.07), off = C.OFF.has(d);
        if (d >= C.ACTS_FROM && d <= to) cal.push(e);
        if (d > T) { planDay.set(d, (planDay.get(d) || 0) + (e.tss || 0)); return; }
        const done = d < T ? roll > 0.1 && !off : dow(d) % 2 === 1; // dziś: część planu już zrobiona
        if (!done) return;
        const secs = Math.round(e.secs * jit), h = secs / 3600, tssA = e.tss ? Math.round(e.tss * n(1, 0.1)) : 0;
        const a = { id: 'd' + id, date: d, type, name, tss: tssA, secs, dist: null, elev: null, ifac: null, kj: null, hr: null, paired: d >= C.ACTS_FROM ? e.id : null, np: null, pw: false, gap: null, cad: null, trainer: type === 'VirtualRide', kcal_dev: null, dec: null, stub: false };
        const fit = 1 + 0.06 * Math.min(1, Math.max(0, diff(C.PRE, d) / 150)); // forma rośnie w sezonie
        if (/Swim/.test(type)) { a.dist = Math.round(secs / (118 / fit + n(0, 2)) * 100 / 50) * 50; a.hr = Math.round(n(128, 5)); a.ifac = 72; }
        else if (/Run/.test(type)) { const v = (/tempo/.test(name) ? 3.55 : 3.05) * fit * n(1, 0.02); a.dist = Math.round(v * secs); a.hr = Math.round(/tempo/.test(name) ? n(163, 3) : n(155, 2.2)); a.gap = v * n(1.01, 0.01); a.elev = Math.round(n(60, 25)); a.ifac = /tempo/.test(name) ? 88 : 76; a.cad = 172; if (secs >= 4500) a.dec = Math.round(n(5.2 - 2 * (fit - 1) * 16, 1.6) * 10) / 10; }
        else if (/Ride/.test(type)) { const np = Math.round((type === 'Ride' ? 172 : 165) * fit * n(1, 0.03)); a.np = np; a.pw = true; a.hr = Math.round(n(146, 4)); a.kj = Math.round(np * 0.95 * secs / 1000); a.dist = Math.round((type === 'Ride' ? 8.1 : 8.6) * secs); a.elev = type === 'Ride' ? Math.round(n(650, 150)) : 0; a.ifac = Math.round(np / C.FTP_BIKE * 100); if (secs >= 5400) a.dec = Math.round(n(4.4, 1.8) * 10) / 10; }
        else { a.hr = Math.round(n(112, 6)); }
        acts.push(a);
        if (tssA) tssDay.set(d, (tssDay.get(d) || 0) + tssA);
      });
    }
    // CTL / ATL z wykonanego obciążenia; w przyszłości z planu (prognoza na zdarzeniach kalendarza)
    const kC = Math.exp(-1 / 42), kA = Math.exp(-1 / 7), fitRow = new Map();
    let ctl = 24, atl = 24;
    for (let d = add(T, -400); d <= to; d = add(d, 1)) {
      const l = d <= T ? (tssDay.get(d) || 0) : (planDay.get(d) || 0);
      ctl = ctl * kC + l * (1 - kC); atl = atl * kA + l * (1 - kA);
      fitRow.set(d, { ctl: Math.round(ctl * 10) / 10, atl: Math.round(atl * 10) / 10 });
    }
    cal.forEach(e => { if (e.date > T && e.tss) { const f = fitRow.get(e.date); e.ctl = f.ctl; e.atl = f.atl; } });
    cal.push({ id: 'sick1', date: add(T, -52), end: add(T, -51) + 'T00:00:00', category: 'SICK', type: '', name: 'Przeziębienie', tss: null, secs: null, ctl: null, atl: null });
    // wellness: waga schodzi od startu redukcji, HRV / tętno / sen z szumem, jedzenie zapisane w większość dni
    const days = [], kg0 = C.W_START.kg;
    for (let d = add(T, -359); d <= T; d = add(d, 1)) {
      const t = diff(C.W_START.date, d), trend = t <= 0 ? kg0 + 0.3 : kg0 - 0.046 * t - 0.8 * (1 - Math.exp(-t / 6));
      const train = (tssDay.get(add(d, -1)) || 0), f = fitRow.get(d) || {};
      const logged = t > -20 && r() > 0.14 && d < T, kcal = logged ? Math.round(n(2260 + 4.2 * (tssDay.get(d) || 0), 190)) : null;
      const prot = logged ? Math.round(n(168, 14)) : null, fat = logged ? Math.round(n(62, 9)) : null;
      days.push({ date: d, weight: r() > 0.16 ? Math.round((trend + n(0, 0.38)) * 10) / 10 : null, temp_weight: false,
        hrv: Math.round(n(61 - train * 0.05, 5)), rhr: Math.round(n(50 + train * 0.018, 1.6)), sleep_s: Math.round(n(7.25, 0.65) * 3600),
        kcal, steps: null, protein: prot, carbs: logged ? Math.max(0, Math.round((kcal - prot * 4 - fat * 9) / 4)) : null, fat, body_fat: null, ctl: f.ctl ?? null, atl: f.atl ?? null });
    }
    acts.sort((a, b) => a.date < b.date ? -1 : 1);
    return { days, acts: acts.filter(a => a.date >= C.ACTS_FROM), ei: acts.filter(a => a.date >= add(T, -365)), cal };
  };
  return { data };
})();
