// Ironroad · modele: waga, energia, regeneracja, plan vs wykonanie, prognozy.
// Czyste funkcje bez DOM — dane wchodzą jako wiersze (days, acts, cal), stałe z window.IR_CONFIG.
const IR = (() => {
  const todayLocal = () => { try { return new Intl.DateTimeFormat('sv-SE', { timeZone: (window.IR_CONFIG && window.IR_CONFIG.TZ) || 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } };
  const D = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const add = (s, n) => iso(D(s) + n * 864e5);
  const diff = (a, b) => Math.round((D(b) - D(a)) / 864e5);
  const mon = s => add(s, -((new Date(D(s)).getUTCDay() + 6) % 7));
  const dow = s => new Date(D(s)).getUTCDay();
  const mean = a => { const v = a.filter(x => x != null && isFinite(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const sum = a => a.reduce((s, x) => s + (x != null && isFinite(x) ? x : 0), 0);
  const sd = a => { const v = a.filter(x => x != null && isFinite(x)); if (v.length < 3) return null; const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) * (x - m), 0) / (v.length - 1)); };
  const median = a => { const v = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!v.length) return null; const h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
  const quant = (a, q) => { const v = a.slice().sort((x, y) => x - y); if (!v.length) return null; const p = (v.length - 1) * q, i = Math.floor(p); return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (p - i); };

  const C = window.IR_CONFIG; // stałe sportowca i sezonu: js/config.js (+ prywatne nadpisanie z ustawień)

  const DISC = t => /Swim/.test(t) ? 'swim' : /Ride/.test(t) ? 'bike' : /Run/.test(t) ? 'run' : (t === 'WeightTraining') ? 'str' : null;
  const ORDER = ['swim', 'bike', 'run', 'str'];
  const NAME = { swim: 'Pływanie', bike: 'Rower', run: 'Bieg', str: 'Siła' };
  const SHORT = { swim: 'P', bike: 'R', run: 'B', str: 'S' };
  const isActivation = n => /aktywacja/i.test(n || '');
  const KEY_RX = /długi|dlugi|\blong\b|test|cruise|interwa|tempo|próg|prog|threshold|vo2|sweet|css|speed|\btt\b|fartlek|wyścig|race|start/i;
  const SWAP_RX = /ZMIANA\s*$/, MAKE_RX = /ODRABIANIE\s*$/;
  const baseName = n => String(n || '').replace(/\s*(ZMIANA|ODRABIANIE)\s*$/, '').trim();
  const swimMetres = n => { const m = String(n || '').match(/\((\d{3,5})\)/); return m ? +m[1] : null; };

  // ── Wellness ──
  const mergeDays = lists => {
    const m = new Map();
    lists.forEach(l => (l || []).forEach(r => { if (r && r.date) m.set(r.date, Object.assign(m.get(r.date) || {}, r)); }));
    return [...m.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  };
  const weighins = days => days.filter(r => r.weight > 0 && !r.temp_weight).map(r => ({ date: r.date, kg: +r.weight }));
  const kgAt = (days, d) => { const w = weighins(days).filter(x => x.date <= d).pop(); return w ? w.kg : C.W_START.kg; };

  // Trend = exponentially weighted moving average (~7-day, α = 0,25) over weigh-ins interpolated day by day.
  // One reading moves it by only a quarter of its deviation.
  const trend = (wi, from, to, a = 0.25) => {
    if (!wi.length) return [];
    const P = wi.slice().sort((x, y) => x.date < y.date ? -1 : 1), out = [];
    let t = null, j = 0;
    for (let d = P[0].date > from ? P[0].date : from; d <= to; d = add(d, 1)) {
      while (j + 1 < P.length && P[j + 1].date <= d) j++;
      const p = P[j], n = P[j + 1];
      const v = n ? p.kg + (n.kg - p.kg) * diff(p.date, d) / diff(p.date, n.date) : p.kg;
      t = t == null ? v : t + a * (v - t);
      out.push({ date: d, v: t });
    }
    return out;
  };
  // Theil–Sen slope (kg/day) with interquartile slope band
  const theilSen = p0 => {
    const pts = p0.slice().sort((a, b) => a.x - b.x), s = [];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const dx = pts[j].x - pts[i].x; if (dx >= 2) s.push((pts[j].y - pts[i].y) / dx); }
    if (s.length < 3) return null;
    return { slope: median(s), lo: quant(s, 0.2), hi: quant(s, 0.8), n: pts.length };
  };

  // one robust slope over the last N days of weigh-ins, shared by the weight card and the real-burn estimate
  const slope21 = (days, T, N = 28, minN = 4) => {
    const from = add(T, -N);
    const p = weighins(days).filter(x => x.date >= from && x.date <= T);
    if (p.length < minN) return null;
    const xy = p.map(x => ({ x: diff(from, x.date), y: x.kg }));
    const ts = theilSen(xy);
    if (!ts) return null;
    // OLS standard error of the slope → uncertainty band of the forecast
    const mx = mean(xy.map(q => q.x)), my = mean(xy.map(q => q.y));
    const sxx = sum(xy.map(q => (q.x - mx) ** 2)), b = sum(xy.map(q => (q.x - mx) * (q.y - my))) / sxx;
    const sse = sum(xy.map(q => (q.y - (my + b * (q.x - mx))) ** 2));
    const se = xy.length > 2 && sxx > 0 ? Math.sqrt(sse / (xy.length - 2) / sxx) : null;
    return Object.assign(ts, { from, n: p.length, se });
  };
  const weightModel = (days, T) => {
    const wi = weighins(days).filter(p => p.date >= add(C.W_START.date, -3) && p.date <= T);
    if (!wi.length) return null;
    const first = wi[0].date < C.W_START.date ? wi[0].date : C.W_START.date;
    const tr = trend(wi, first, T);
    const now = tr.length ? tr[tr.length - 1].v : wi[wi.length - 1].kg;
    const ts = slope21(days, T, 28, 10);
    // Tempo (10.11.2026) = odporne nachylenie Theila–Sena z ważeń z ostatnich 28 dni; pasmo z błędu nachylenia OLS tych samych ważeń.
    // Wcześniej (29.10): od startu 84 kg — pierwsze 1,5 kg wody zawyżało tempo i ukrywało zastój.
    const nSince = diff(C.W_START.date, T);
    const sinceW = weighins(days).filter(p => p.date >= add(T, -C.RATE_DAYS) && p.date <= T);
    const nW28 = sinceW.length;
    const ts28 = slope21(days, T, C.RATE_DAYS, 6);
    const okRate = !!ts28 && sinceW.length >= 6 && diff(sinceW[0].date, sinceW[sinceW.length - 1].date) >= 14;
    const rateK = okRate ? -ts28.slope : null; // kg/dzień traconych
    const se0 = okRate && ts28.se != null ? ts28.se : null;
    const daysLeft = Math.max(1, diff(T, C.GOAL.date));
    const need = (now - C.GOAL.kg) / daysLeft * 7; // kg/week to lose
    const rate = rateK != null ? rateK * 7 : null;    // kg/week being lost, since the start
    const pathAt = d => C.W_START.kg + (C.GOAL.kg - C.W_START.kg) * Math.min(1, Math.max(0, diff(C.W_START.date, d) / diff(C.W_START.date, C.GOAL.date)));
    let eta = null;
    if (rateK != null && rateK > 0.003) { const n = Math.ceil((now - C.GOAL.kg) / rateK); eta = n <= 0 ? T : add(T, Math.min(n, 999)); }
    const week = tr.find(p => p.date === add(T, -7));
    const left = diff(T, C.GOAL.date), Z = 1.28; // 80% band
    const fc = rateK != null ? { mid: now - rateK * left, lo: se0 != null ? now - (rateK + Z * se0) * left : null, hi: se0 != null ? now - (rateK - Z * se0) * left : null } : null;
    return { wi, tr, now, ts, fc, nW28, need, rate, eta, daysLeft, pathNow: pathAt(T), pathAt, se0, nSince, lost: C.W_START.kg - now, d7: week ? now - week.v : null, last: wi[wi.length - 1] };
  };

  // ── Energy ──
  const rmr = (kg, d) => 10 * kg + 6.25 * C.HGT - 5 * (+d.slice(0, 4) - C.BYR) + 5;
  // training energy, Roadbook methods: run from distance, bike from power (or IF × FTP × time × 0.8/0.9), swim from distance
  // Model energii treningu v2 (10.11.2026) — kcal NETTO (ponad spoczynek, bo spoczynek jest już w bazie dnia):
  //  bieg: 0,9 kcal/kg/km × dystans (bez zmian; literatura netto 0,81–1,0: Minetti 2002, ACSM)
  //  rower: praca z miernika mocy, 1 kJ ≈ 1 kcal (sprawność brutto ~21–22 %); bez mocy IF × FTP × czas × 0,8 / 0,9 (bez zmian)
  //  pływanie: MET z tabel 2024 Adult Compendium wg prędkości kraula, minus 1 MET spoczynku, × czas ruchu:
  //    18292 wolno 30–45 jardów/min = 5,8 · 18290 średnio ~50 jardów/min = 8,0 · 18280 szybko ~75 jardów/min = 10,5 (interpolacja liniowa między progami)
  //  siła: 2024 Adult Compendium minus 1 MET: 02054 wiele ćwiczeń, 8–15 powt. = 3,5 → 2,5 netto; 02052 przysiady / martwy ciąg = 5,0 → 4,0 netto (sesje „nogi”)
  const swimMet = (dist, secs) => {
    const v = dist > 0 && secs > 0 ? dist / (secs / 60) : 0; // m/min; 45 jardów = 41,1 m · 50 = 45,7 m · 75 = 68,6 m
    const g = v <= 41.1 ? 5.8 : v <= 45.7 ? 5.8 + 2.2 * (v - 41.1) / 4.6 : Math.min(10.5, 8 + 2.5 * (v - 45.7) / 22.9);
    return g - 1;
  };
  const strMet = name => /nogi/i.test(name || '') ? 4.0 : 2.5;
  const actKcal = (a, kg) => {
    const disc = DISC(a.type), h = (a.secs || 0) / 3600;
    if (isActivation(a.name)) return 0;
    if (disc === 'run') return 0.9 * kg * (a.dist > 0 ? a.dist / 1000 : (a.secs || 0) / 360);
    if (disc === 'swim') return swimMet(a.dist, a.secs) * kg * h;
    if (disc === 'str') return strMet(a.name) * kg * h;
    if (disc === 'bike') {
      if (a.pw && a.kj > 0) return a.kj;
      const IF = a.ifac > 0 ? a.ifac / 100 : 0.65;
      return IF * C.FTP_BIKE * (a.secs || 0) / 1000 * (/Virtual/.test(a.type) || a.trainer ? 0.9 : 0.8);
    }
    if (a.type === 'Walk' || a.type === 'Hike') return 3 * kg * h;
    return 2.5 * kg * h;
  };
  const planKcal = (e, kg) => {
    const disc = DISC(e.type), s = e.secs || 0;
    if (isActivation(e.name) || !disc) return 0;
    if (disc === 'run') return 0.9 * kg * s / 360;
    if (disc === 'swim') return swimMet(swimMetres(e.name), s) * kg * s / 3600;
    if (disc === 'bike') return 0.65 * C.FTP_BIKE * s / 1000 * 0.85;
    return strMet(e.name) * kg * s / 3600;
  };
  const dayActs = (acts, d) => acts.filter(a => a.date === d && a.type && !isActivation(a.name));
  const trainKcal = (acts, d, kg) => sum(dayActs(acts, d).map(a => actKcal(a, kg)));
  // model expenditure (18.11.2026, bez kroków): PAL × RMR Mifflin + training
  const modelOut = (r, acts, kg) => C.PAL * rmr(kg, r.date) + trainKcal(acts, r.date, kg);

  // Adaptive expenditure (MacroFactor-style): what the scale says you really burn
  // Weight on morning T reflects intake through T−1, so intake days are T−N … T−1 and weigh-ins T−N … T.
  // 10.11.2026: what happened comes from the scale alone, over the last 28 days (robust slope of the weigh-ins);
  // days without a food log count as the average of logged home days.
  // dzień bez zapisu jedzenia = średnia z zapisanych dni domowych (≥ 3 dni), nie mniej niż średnia wszystkich zapisanych
  const isHome = d => C.HOME.some(([a, b]) => d >= a && d <= b);
  const fillKcal = (days, T) => {
    const fed = days.filter(r => r.date >= C.W_START.date && r.date < T && r.kcal > 0);
    const all = mean(fed.map(r => r.kcal)), home = fed.filter(r => isHome(r.date));
    return home.length >= 3 ? Math.max(all, mean(home.map(r => r.kcal))) : all;
  };
  const realBurn = (days, acts, T) => {
    const f28 = add(T, -C.RATE_DAYS), from = f28 > C.W_START.date ? f28 : C.W_START.date, end = add(T, -1);
    const win = days.filter(r => r.date >= from && r.date <= end);
    const fed = win.filter(r => r.kcal > 0);
    const nW = weighins(days).filter(p => p.date >= from && p.date <= T).length;
    const wm = weightModel(days, T);
    if (fed.length < 10 || !wm || wm.rate == null) return { ok: false, fed: fed.length, wi: nW, N: win.length, from, end };
    const fill = fillKcal(days, T);
    const intake = mean(win.map(r => r.kcal > 0 ? r.kcal : fill));
    const kg = wm.now;
    const model = mean(win.map(r => modelOut(r, acts, kg)));
    const defReal = wm.rate * C.KCAL_KG / 7;
    const real = intake + defReal;
    const seW = wm.se0 != null ? wm.se0 * 7 : null;
    const train = mean(win.map(r => trainKcal(acts, r.date, kg)));
    const protein = mean(fed.map(r => r.protein));
    return { ok: true, N: win.length, from, end, intake, real, model, deficitReal: defReal, deficitModel: model - intake, factor: real / model, kgWeek: wm.rate, seDay: wm.se0, band: seW != null ? [wm.rate - seW, wm.rate + seW] : null, train, protein, fed: fed.length, wi: nW, fill, early: diff(C.W_START.date, from) < 7 };
  };

  // ── Recovery: 7-day averages against a ~40-day personal baseline ──
  const readiness = (days, d) => {
    const prior = days.filter(r => r.date < add(d, -6) && r.date >= add(d, -46));
    const last7 = days.filter(r => r.date <= d && r.date > add(d, -7));
    const hrv7 = mean(last7.map(r => r.hrv)), rhr7 = mean(last7.map(r => r.rhr)), sl7 = mean(last7.map(r => r.sleep_s ? r.sleep_s / 3600 : null));
    const hb = mean(prior.map(r => r.hrv)), hs = sd(prior.map(r => r.hrv)), rb = mean(prior.map(r => r.rhr));
    const todayRow = days.find(r => r.date === d) || {};
    const st = {};
    if (hrv7 == null) st.hrv = 'na'; else { const base = hb != null ? hb : mean(C.HRV_BASE), s = hs || 6; const z = (hrv7 - base) / s; st.hrv = z >= -0.5 ? 'ok' : z >= -1 ? 'warn' : 'bad'; st.hrvBase = base; st.hrvZ = z; }
    if (rhr7 == null) st.rhr = 'na'; else { const base = rb != null ? rb : rhr7; const dd = rhr7 - base; st.rhr = dd <= 2 ? 'ok' : dd <= 4 ? 'warn' : 'bad'; st.rhrBase = base; }
    if (sl7 == null) st.sleep = 'na'; else st.sleep = sl7 >= 7 ? 'ok' : sl7 >= 6.3 ? 'warn' : 'bad';
    const n = k => ['hrv', 'rhr', 'sleep'].filter(x => st[x] === k).length;
    return { hrv7, rhr7, sl7, st, warn: n('warn'), bad: n('bad'), night: { hrv: todayRow.hrv, rhr: todayRow.rhr, sleep: todayRow.sleep_s ? todayRow.sleep_s / 3600 : null } };
  };

  // ── Plan vs done ──
  const planEvents = cal => cal.filter(e => e.category === 'WORKOUT' && DISC(e.type) && !isActivation(e.name));
  const isPlan = e => !SWAP_RX.test(e.name) && !MAKE_RX.test(e.name);
  const score = (e, a) => {
    if (!e || !a) return null;
    let r = null;
    if (e.tss > 0 && a.tss > 0) r = a.tss / e.tss; else if (e.secs > 0 && a.secs > 0) r = a.secs / e.secs;
    if (r == null) return null;
    const p = Math.round(r * 100);
    return { pct: p, st: p >= 80 && p <= 120 ? 'ok' : p >= 50 && p <= 150 ? 'warn' : 'bad' };
  };
  const sickDays = cal => { const s = new Set(); cal.filter(e => e.category === 'SICK' || e.category === 'INJURED').forEach(e => { const end = e.end ? e.end.slice(0, 10) : e.date; for (let d = e.date; d <= end && d <= add(e.date, 30); d = add(d, 1)) s.add(d); }); return s; };

  // a swap (ZMIANA) replaces the plan session of its own discipline on that day; only when the day has no plan session
  // of that discipline does it stand in for the other ones (e.g. swim → spinning). Strength swap ≠ swap of the run.
  const swapCovers = (sessions, x, s) => x !== s && x.swap && x.date === s.date && (x.disc === s.disc || !sessions.some(p => p.plan && p.date === x.date && p.disc === x.disc));
  const week = (cal, acts, M, T) => {
    const E = add(M, 6), sick = sickDays(cal);
    const ev = planEvents(cal).filter(e => e.date >= M && e.date <= E);
    const ac = acts.filter(a => a.date >= M && a.date <= E && a.type && !isActivation(a.name) && DISC(a.type));
    const byEv = new Map(ac.filter(a => a.paired).map(a => [a.paired, a]));
    const used = new Set();
    const sessions = ev.map(e => {
      const a = byEv.get(e.id); if (a) used.add(a.id);
      const swap = SWAP_RX.test(e.name), make = MAKE_RX.test(e.name);
      let status = a ? 'done' : e.date < T ? 'missed' : e.date === T ? 'today' : 'planned';
      if (status === 'missed' && (sick.has(e.date))) status = 'sick';
      else if (status === 'missed' && C.OFF.has(e.date)) status = 'off';
      return { kind: 'event', id: e.id, date: e.date, disc: DISC(e.type), name: e.name, base: baseName(e.name), plan: !swap && !make, swap, make, key: KEY_RX.test(e.name), e, a, status, sc: score(e, a) };
    });
    // originals made up / swapped elsewhere in the week
    sessions.forEach(s => {
      if (!s.plan || s.status === 'done') return;
      const rep = sessions.find(x => x !== s && (x.make || x.swap) && x.base === s.base && x.status === 'done');
      const sw = sessions.find(x => swapCovers(sessions, x, s));
      if (rep && rep.make) s.repaid = rep.date; else if (sw) s.swappedTo = sw.name;
    });
    ac.filter(a => !used.has(a.id)).forEach(a => sessions.push({ kind: 'extra', id: a.id, date: a.date, disc: DISC(a.type), name: a.name, base: a.name, plan: false, a, status: 'done', sc: null }));
    sessions.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : ORDER.indexOf(x.disc) - ORDER.indexOf(y.disc));

    const disc = {};
    ORDER.forEach(k => {
      const pl = sessions.filter(s => s.disc === k && s.plan);
      const dn = sessions.filter(s => s.disc === k && s.status === 'done');
      const extra = sessions.filter(s => s.disc === k && s.status === 'done' && !s.plan).length;
      const plDue = pl.filter(s => s.date < T && !sick.has(s.date) && !C.OFF.has(s.date));
      const doneT = sum(dn.map(s => s.a.secs));
      const dueT = sum(plDue.map(s => s.e.secs));
      const doneM = k === 'swim' ? sum(dn.map(s => s.a.dist)) : k === 'run' ? sum(dn.map(s => s.a.dist)) : null;
      const dueM = k === 'swim' ? sum(plDue.map(s => swimMetres(s.e.name) || (s.e.secs || 0) / 3600 * 2000)) : null;
      disc[k] = {
        doneN: pl.filter(s => s.status === 'done').length + extra, planN: pl.length + extra,
        doneT, planT: sum(pl.map(s => s.e.secs)), doneTss: sum(dn.map(s => s.a.tss)), planTss: sum(pl.map(s => s.e.tss)),
        km: doneM != null ? doneM / 1000 : null,
        debtT: Math.max(0, dueT - doneT), debtM: k === 'swim' ? Math.max(0, dueM - doneM) : null
      };
    });
    const tot = { doneTss: sum(['swim', 'bike', 'run'].map(k => disc[k].doneTss)), planTss: sum(['swim', 'bike', 'run'].map(k => disc[k].planTss)), doneT: sum(ORDER.map(k => disc[k].doneT)), planT: sum(ORDER.map(k => disc[k].planT)) };
    const swimsDone = disc.swim.doneN, swimsLeft = sessions.filter(s => s.disc === 'swim' && (s.status === 'planned' || s.status === 'today') && !(s.plan && sessions.some(x => x !== s && x.swap && x.disc === 'swim' && x.date === s.date))).length;
    return { M, E, sessions, disc, tot, swimWarn: swimsDone + swimsLeft < 2, swimsDone, swimsLeft, sick };
  };

  // longest-run progression: +10% over the longest run of the previous 30 days
  const runs = acts => acts.filter(a => DISC(a.type) === 'run' && a.dist > 0).sort((a, b) => a.date < b.date ? -1 : 1);
  const longRun = (acts, cal, T) => {
    const R = runs(acts);
    const cap = d => { const p = R.filter(r => r.date < d && r.date >= add(d, -30)); return p.length ? Math.max(...p.map(r => r.dist)) * 1.1 : null; };
    const pts = R.filter(r => r.date >= add(C.SEASON, -45)).map(r => ({ date: r.date, km: r.dist / 1000, cap: cap(r.date) ? cap(r.date) / 1000 : null, prog: cap(r.date) ? r.dist >= cap(r.date) / 1.1 - 1 : false }));
    const lastProg = [...pts].reverse().find(p => p.prog);
    const longest30 = R.filter(r => r.date > add(T, -30) && r.date <= T).reduce((m, r) => Math.max(m, r.dist), 0) / 1000;
    const stale = !lastProg || diff(lastProg.date, T) > 14;
    return { pts, capNow: cap(add(T, 1)) ? cap(add(T, 1)) / 1000 : null, longest30, lastProg, stale };
  };
  const acwrRun = (acts, T) => {
    const R = acts.filter(a => DISC(a.type) === 'run');
    const a7 = sum(R.filter(a => a.date > add(T, -7) && a.date <= T).map(a => a.tss));
    const a28 = sum(R.filter(a => a.date > add(T, -28) && a.date <= T).map(a => a.tss));
    return a28 > 0 ? a7 / (a28 / 4) : null;
  };

  // weekly plan TSS → weeks since last deload (deload = plan < 75% of previous 3 weeks)
  const deload = (cal, T) => {
    const P = planEvents(cal).filter(isPlan);
    const wk = new Map();
    P.forEach(e => { if (e.date < C.SEASON) return; const m = mon(e.date); wk.set(m, (wk.get(m) || 0) + (e.tss || 0)); });
    const ks = [...wk.keys()].sort();
    // 27.11.2026: odniesienie = średnia 2 najwyższych z 3 ostatnich tygodni, które same nie były lżejsze (lekki tydzień ćwiczenia nie zaniża bazy);
    // odciążenie = plan < 75% odniesienia; tydzień nazwany „odciążenie” bez takiego spadku = fake (ostrzeżenie w Tydzień)
    const named = new Set(); P.forEach(e => { if (/odci[aą][zż]/i.test(e.name || '')) named.add(mon(e.date)); });
    const base = [], flags = [];
    ks.forEach(k => {
      const t = wk.get(k), last3 = base.slice(-3).sort((a, b) => b - a), ref = last3.length >= 2 ? mean(last3.slice(0, 2)) : null;
      const isD = ref != null && t < 0.75 * ref;
      flags.push({ week: k, tss: t, ref, drop: ref ? 1 - t / ref : null, named: named.has(k), deload: isD, fake: named.has(k) && !isD && ref != null });
      if (!isD) base.push(t);
    });
    const cur = mon(T);
    const past = flags.filter(f => f.week <= cur);
    const lastD = [...past].reverse().find(f => f.deload);
    const since = lastD ? diff(lastD.week, cur) / 7 : past.length;
    const next = flags.find(f => f.week > cur && f.deload);
    const fake = flags.filter(f => f.week >= cur && f.week <= add(cur, 35) && f.fake);
    return { flags, since, next: next ? next.week : null, fake };
  };

  // efficiency trends (raw, as in Roadbook)
  const eff = acts => {
    const sw = acts.filter(a => DISC(a.type) === 'swim' && a.type === 'Swim' && a.dist >= 1000 && a.secs > 0).map(a => ({ date: a.date, v: a.secs / (a.dist / 100) }));
    const bk = acts.filter(a => DISC(a.type) === 'bike' && a.pw && a.np > 0 && a.hr >= 140 && a.hr <= 155).map(a => ({ date: a.date, v: a.np * 150 / a.hr }));
    const rn = acts.filter(a => DISC(a.type) === 'run' && a.gap > 0 && a.hr >= 152 && a.hr <= 158).map(a => ({ date: a.date, v: 1000 / a.gap }));
    const ts = (pts, from) => { const p = pts.filter(x => x.date >= from); return theilSen(p.map(x => ({ x: diff(from, x.date), y: x.v }))); };
    return { swim: sw, bike: bk, run: rn, ts };
  };

  // durability: decoupling in long, steady sessions
  const DUR_SKIP = /test|sweet|tempo|cruise|interwa|próg|prog|\btt\b|wyścig|race|start|z3|durability/i;
  const durab = acts => ({
    bike: acts.filter(a => DISC(a.type) === 'bike' && a.pw && a.secs >= 5400 && a.dec != null && !DUR_SKIP.test(a.name)).map(a => ({ date: a.date, v: a.dec })),
    run: acts.filter(a => DISC(a.type) === 'run' && a.secs >= 4500 && a.dec != null && !DUR_SKIP.test(a.name)).map(a => ({ date: a.date, v: a.dec }))
  });

  // continuity: days since the last ≥7-day break, % of planned S/B/R sessions done over 8 weeks
  const continuity = (acts, cal, T) => {
    const ds = [...new Set(acts.filter(a => a.type && !isActivation(a.name) && ['swim', 'bike', 'run'].includes(DISC(a.type)) && a.date <= T).map(a => a.date))].sort();
    let lastBreak = null;
    for (let i = 1; i < ds.length; i++) if (diff(ds[i - 1], ds[i]) - 1 >= 7) lastBreak = { from: add(ds[i - 1], 1), to: add(ds[i], -1) };
    const lastAct = ds.length ? ds[ds.length - 1] : null;
    const openGap = lastAct ? Math.max(0, diff(lastAct, T) - 1) : null;
    const since = lastBreak ? diff(lastBreak.to, T) : ds.length ? diff(ds[0], T) : null;
    let due = 0, done = 0;
    for (let k = 7; k >= 0; k--) {
      const M = add(mon(T), -7 * k), wk = week(cal, acts, M, T);
      wk.sessions.filter(s => s.plan && s.disc !== 'str' && s.date < T && s.status !== 'sick' && s.status !== 'off').forEach(s => {
        due++;
        const swapDone = wk.sessions.some(x => swapCovers(wk.sessions, x, s) && x.status === 'done');
        if (s.status === 'done' || s.repaid || swapDone) done++;
      });
    }
    return { since, lastBreak, openGap, first: ds[0] || null, due, done, pct: due ? done / due * 100 : null };
  };

  // próg średniej EA zależny od daty (27.11.2026: 26 w najcięższym bloku 21.12–10.01, poza nim 23)
  const eaAvg = d => (C.EA_HI && d >= C.EA_HI.from && d <= C.EA_HI.to) ? C.EA_HI.v : C.EA_AVG;
  // under-fuelling pattern: EA over 7 / 14 days with recovery and rate of loss
  const lea = (days, acts, T) => {
    const EAT = eaAvg(T);
    const eaDay = r => (r.kcal - trainKcal(acts, r.date, kgAt(days, r.date))) / C.FFM;
    const fed = n => days.filter(r => r.date < T && r.date >= add(T, -n) && r.kcal > 0);
    const f7 = fed(7), f14 = fed(14);
    const ea7 = f7.length >= 3 ? mean(f7.map(eaDay)) : null;
    const low14 = f14.filter(r => eaDay(r) < C.EA_MIN).length;
    const rd = readiness(days, T), wm = weightModel(days, T);
    const poor = rd.bad >= 1 || rd.warn >= 2;
    const ratePct = wm && wm.rate != null ? wm.rate / wm.now * 100 : null;
    const fast = ratePct != null && ratePct > 1;
    const eaLow = (ea7 != null && ea7 < EAT) || low14 >= 5;
    const eaWatch = (ea7 != null && ea7 < EAT + 2) || low14 >= 3;
    const level = eaLow && (poor || fast) ? 'bad' : eaLow || (eaWatch && poor) ? 'warn' : 'ok';
    return { ea7, n7: f7.length, low14, n14: f14.length, rd, poor, ratePct, fast, eaLow, eaWatch, level, eaT: EAT };
  };

  // ── Adaptive intake plan (27.10.2026): calibrated expenditure, weekly deficit budget, EA / rate / recovery guards ──
  // k: weight-calibrated expenditure factor, recomputed every day (10.11.2026; wcześniej zamrażany w poniedziałek), shrunk toward 1 by its uncertainty
  const kCal = (days, acts, d) => {
    const T0 = todayLocal(), rb = realBurn(days, acts, d < T0 ? d : T0);
    if (!rb.ok || !(rb.model > 0)) return { k: 1, kData: null, w: 0, sdK: null };
    const sdK = rb.seDay ? rb.seDay * C.KCAL_KG / rb.model : 0.12;
    const w = (1 / sdK ** 2) / (1 / sdK ** 2 + 1 / C.K_PRIOR_SD ** 2);
    return { k: w * rb.factor + (1 - w) * 1, kData: rb.factor, w, sdK };
  };
  const baseOut = (r, acts, kg) => modelOut(r, acts, kg) - trainKcal(acts, r.date, kg);
  const intakePlan = (days, acts, cal, d) => {
    const kg = kgAt(days, d), kc = kCal(days, acts, d), k = kc.k, M = mon(d), Su = add(M, 6);
    const row = x => days.find(r => r.date === x) || { date: x };
    const T0 = todayLocal();
    const tDay = x => x <= T0 ? trainKcal(acts, x, kg) : (cal ? sum(planEvents(cal).filter(e => e.date === x && isPlan(e)).map(e => planKcal(e, kg))) : 0);
    const wk = []; for (let x = M; x <= Su; x = add(x, 1)) wk.push(x);
    const Tbar = mean(wk.map(tDay)) || 0;
    // base expenditure (no training) over the last 28 days, for the EA-limited deficit
    const b28 = days.filter(r => r.date < d && r.date >= add(d, -28)).map(r => baseOut(r, acts, kg));
    const Bbar = b28.length >= 7 ? mean(b28) : baseOut(row(d), acts, kg);
    const wm = weightModel(days, d);
    const left = Math.max(7, diff(d, C.GOAL.date));
    const dGoal = wm ? Math.max(0, (wm.now - C.GOAL.kg) * C.KCAL_KG / left) : 500;
    const dRate = C.RATE_MAX * kg * C.KCAL_KG / 7;
    const eaT = eaAvg(d), dEA = k * Bbar - eaT * C.FFM;
    const rd = readiness(days, d <= T0 ? d : T0);
    const R = rd.bad >= 1 ? 0.4 : rd.warn >= 1 ? 0.7 : 1;
    const lim = Math.max(0, dEA); // only EA caps the deficit (27.10.2026); goal and rate are shown, not applied
    const binding = 'EA';
    const Dstar = lim * R;
    const dayDef = x => Dstar + C.GAMMA * k * (tDay(x) - Tbar);
    // weekly debt: planned minus actual deficit on earlier logged days of this week
    let debt = 0;
    for (const x of wk.filter(x => x < d)) { const r = row(x); if (r.kcal > 0) debt += dayDef(x) - (k * modelOut(r, acts, kg) - r.kcal); }
    const rem = diff(d, Su) + 1;
    const carry = Math.max(-C.DEBT_MAX, Math.min(C.DEBT_MAX, debt / rem));
    const r = row(d), Td = tDay(d), E = k * modelOut(r, acts, kg);
    const want = E - dayDef(d) - carry;
    const lo = k * Td + C.EA_MIN * C.FFM, hi = C.CAP_KCAL;
    const I = Math.min(hi, Math.max(lo, want));
    const clip = want > hi ? 'max' : want < lo ? 'EA' : null;
    const eta = Dstar > 50 && wm ? add(d, Math.ceil((wm.now - C.GOAL.kg) * C.KCAL_KG / Dstar)) : null;
    return { kg, k, kc, E, I, want, clip, Td, Tbar, Bbar, dGoal, dRate, dEA, R, rd, Dstar, binding, dayD: dayDef(d), debt, carry, eta, eaT };
  };

  // ── Forecast to 31.01 (29.10.2026, option 3): rate = scale (since start 84 kg) combined with the energy balance by precision ──
  // scale: robust slope of the weigh-ins of the last 28 days, SE = OLS slope SE of the same weigh-ins
  // energy: mean(model expenditure − intake) over the last 28 days; days without a food log count as the average of logged home days; SE = K_PRIOR_SD × expenditure
  // plan: the EA-limited daily deficit D* from the intake plan, held every day
  const forecast = (days, acts, cal, T, wm) => {
    if (!wm) return null;
    const left = Math.max(1, diff(T, C.GOAL.date)), wk = left / 7;
    const rS = wm.rate, seS = wm.se0 != null ? wm.se0 * 7 : null;
    let rE = null, seE = null, defE = null, outE = null, nFed = 0, nDays = 0;
    if (acts) {
      const f28 = add(T, -C.RATE_DAYS), from = f28 > C.W_START.date ? f28 : C.W_START.date;
      const win = days.filter(r => r.date >= from && r.date < T);
      const fed = win.filter(r => r.kcal > 0), kg = wm.now;
      nFed = fed.length; nDays = win.length;
      if (fed.length >= 10) {
        const avgIn = fillKcal(days, T);
        const outs = win.map(r => modelOut(r, acts, kg));
        outE = mean(outs);
        defE = mean(win.map((r, i) => outs[i] - (r.kcal > 0 ? r.kcal : avgIn)));
        rE = defE * 7 / C.KCAL_KG; seE = C.K_PRIOR_SD * outE * 7 / C.KCAL_KG;
      }
    }
    const parts = [[rS, seS], [rE, seE]].filter(([r, s]) => r != null && s != null && s > 0);
    if (!parts.length) return null;
    const wsum = sum(parts.map(([, s]) => 1 / s ** 2));
    const rate = sum(parts.map(([r, s]) => r / s ** 2)) / wsum, se = Math.sqrt(1 / wsum);
    const mid = wm.now - rate * wk, lo = mid - se * wk, hi = mid + se * wk;
    let plan = null;
    if (acts) { try { const P = intakePlan(days, acts, cal, T); if (P && P.Dstar > 0) { const pr = P.Dstar * 7 / C.KCAL_KG; plan = { rate: pr, D: P.Dstar, end: wm.now - pr * wk }; } } catch (e) {} }
    const at = d => { const w = Math.max(0, diff(T, d)) / 7; return { mid: wm.now - rate * w, lo: wm.now - (rate + se) * w, hi: wm.now - (rate - se) * w, plan: plan ? wm.now - plan.rate * w : null }; };
    return { rate, se, rS, seS, rE, seE, defE, outE, nFed, nDays, mid, lo, hi, plan, at, left };
  };

  // 27.11.2026: kontrola planu z wyprzedzeniem — prognoza CTL/ATL z kalendarza (ta sama, co linia planu w Sezonie)
  const planCheck = (cal, T, n = 28) => {
    const f = new Map();
    cal.filter(e => e.date > T && e.date <= add(T, n) && e.ctl > 0 && e.atl != null).forEach(e => f.set(e.date, { date: e.date, ctl: e.ctl, atl: e.atl }));
    const L = [...f.values()];
    if (!L.length) return null;
    const minT = L.reduce((m, r) => (r.ctl - r.atl) < (m.ctl - m.atl) ? r : m), maxR = L.reduce((m, r) => r.atl / r.ctl > m.atl / m.ctl ? r : m);
    return { minTsb: { date: minT.date, v: minT.ctl - minT.atl }, maxRatio: { date: maxR.date, v: maxR.atl / maxR.ctl } };
  };

  return { eaAvg, planCheck, C, D, iso, add, diff, mon, dow, mean, sum, sd, median, quant, todayLocal, DISC, ORDER, NAME, SHORT, isActivation, KEY_RX, swimMetres, baseName,
    mergeDays, weighins, kgAt, trend, theilSen, weightModel, rmr, actKcal, planKcal, dayActs, trainKcal, modelOut, realBurn,
    readiness, slope21, planEvents, isPlan, score, sickDays, week, runs, longRun, acwrRun, deload, eff, durab, continuity, lea, kCal, intakePlan, forecast, fillKcal };
})();
window.IR = IR; // widoki (app.js) i Bliźniak (twin.js) korzystają z tych samych modeli
