// Ironroad · widoki i sterowanie: karty (Dziś, Waga, Tydzień, Sezon), puls dnia, nawigacja, ustawienia.
// Modele liczy ir.js, dane dostarcza store.js; ten plik tylko rysuje.
(() => {
const IR = window.IR, Store = window.Store;
const { C, add, diff, mon, mean, sum, todayLocal, DISC, ORDER, NAME, SHORT } = IR;
const $ = id => document.getElementById(id);
const NF = (d = 1) => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const f0 = x => x == null || !isFinite(x) ? '—' : NF(0).format(x);
const f1 = x => x == null || !isFinite(x) ? '—' : NF(1).format(x);
const f2 = x => x == null || !isFinite(x) ? '—' : NF(2).format(x);
const sgn = (x, f = f1) => x == null || !isFinite(x) ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '±') + f(Math.abs(x));
const dm = s => +s.slice(8, 10) + '.' + s.slice(5, 7);
const fkg = kg => String(kg).replace('.', ',');
const WD = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
const WDL = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const hm = s => { if (!s) return '0′'; const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + '′'; };
const mmss = s => Math.floor(Math.round(s) / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');
const parseD = s => new Date(s + 'T12:00:00Z');
const hhmm = t => { const h = new Date(t); return String(h.getHours()).padStart(2, '0') + ':' + String(h.getMinutes()).padStart(2, '0'); };
const PAGES = ['dzis', 'waga', 'tydzien', 'sezon', 'blizniak'];
const R = document.documentElement;
const onePage = () => R.dataset.ui === 'lab'; // Lab: wszystkie sekcje naraz, zakładki przewijają
let T0 = todayLocal(); // aktualizowane po północy (rollDay)
let page = 'dzis', vday = T0, wkM = mon(T0);
const rows = id => Store.state[id] || null;
const col = () => ({ swim: 'var(--swim)', bike: 'var(--bike)', run: 'var(--run)', str: 'var(--str)', swimD: 'var(--swimD)', bikeD: 'var(--bikeD)', runD: 'var(--runD)', strD: 'var(--strD)', w: 'var(--ctl)', acc: 'var(--atl)' });

// ── Tooltip helper ──
const tip = (box) => { let t = box.querySelector('.ir-tip'); if (!t) { t = document.createElement('div'); t.className = 'ir-tip'; box.appendChild(t); } return {
  show(x, y, html, dock) { t.classList.toggle('dock', !!dock); t.innerHTML = html; t.style.opacity = 1; const bw = box.clientWidth; t.style.maxWidth = dock ? bw + 'px' : ''; const tw = t.offsetWidth; t.style.left = Math.max(0, Math.min(bw - tw, x - tw / 2)) + 'px'; t.style.top = dock ? '0px' : Math.max(0, y - t.offsetHeight - 10) + 'px'; },
  hide() { t.style.opacity = 0; } }; };
const axisStyle = g => { g.attr('font-size', null).attr('font-family', null); g.selectAll('text').style('fill', 'var(--muted)').style('font-size', '11px'); g.selectAll('line').style('stroke', 'var(--grid)'); g.select('.domain').remove(); };
const svgIn = (el, H) => { el.classList.remove('ir-skel'); el.querySelectorAll('svg').forEach(s => s.remove()); const W = Math.max(280, el.clientWidth || 600); const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H); return { svg, W, H }; };

// Touch scrubbing: a horizontal drag moves the cursor (vertical drags still scroll the page); on touch the tooltip stays after the finger lifts until the next tap elsewhere
let scrubHide = null, scrubOwner = null;
document.addEventListener('pointerdown', ev => { if (scrubHide && ev.target !== scrubOwner) { scrubHide(); scrubHide = null; scrubOwner = null; } });
const scrub = (rect, move, hide) => {
  const node = rect.node();
  d3.select(node.ownerSVGElement).style('touch-action', 'pan-y'); // must sit on the <svg> itself: Chrome ignores it on inner shapes
  const go = ev => { if (scrubOwner && scrubOwner !== node && scrubHide) scrubHide(); scrubOwner = node; scrubHide = hide; move(ev); };
  rect.on('pointerdown', go).on('pointermove', go)
    .on('pointerleave', ev => { if (ev.pointerType === 'mouse') hide(); })
    .on('pointercancel', ev => { if (ev.pointerType === 'mouse') hide(); });
};
const areaGrad = (svg, color) => { const id = 'g' + Math.random().toString(36).slice(2, 8); const g = svg.append('defs').append('linearGradient').attr('id', id).attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 1);
  [[0, .32], [.3, .16], [.6, .07], [1, 0]].forEach(([o, op]) => g.append('stop').attr('offset', o).style('stop-color', color).style('stop-opacity', op)); return `url(#${id})`; };
// ══════════════ DZIŚ ══════════════
// ── Weight card (Waga): trend number, rate vs needed, forecast to 31.01 ──
function drawRoad(days, acts, cal) {
  const wm = IR.weightModel(days, T0);
  if (wm) wm.F = IR.forecast(days, acts, cal, T0, wm);
  if (!wm) { $('road-now').textContent = '—'; return null; }
  $('road-now').innerHTML = f1(wm.now) + '<small>kg</small>';
  $('road-sub').innerHTML = `${sgn(-wm.lost)} kg od startu · ${wm.d7 != null ? sgn(wm.d7) : '—'} kg w 7 dni`;
  if ($('w-meta')) { const res = wm.wi.map(p => { const t = wm.tr.find(q => q.date === p.date); return t ? p.kg - t.v : null; }).filter(v => v != null);
    $('w-meta').textContent = `${wm.wi.length} ważeń · rozrzut wokół trendu ±${f1(IR.sd(res))} kg`; }
  const ahead = wm.now - wm.pathNow;
  $('road-pill').innerHTML = `<span class="ir-dot ${ahead <= 0.2 ? 'ok' : ahead <= 0.8 ? 'warn' : 'bad'}"></span>` + (ahead <= 0 ? `${f1(-ahead)} kg przed ścieżką` : `${f1(ahead)} kg za ścieżką`);
  const F = wm.F, r = wm.rate;
  const rCls = r == null ? '' : r >= wm.need ? 'ir-ok' : r >= wm.need * 0.7 ? 'ir-warn' : 'ir-bad';
  const fcCls = !F ? '' : F.mid <= C.GOAL.kg + 0.2 ? 'ir-ok' : F.lo <= C.GOAL.kg ? 'ir-warn' : 'ir-bad';
  $('road-kv').innerHTML = [
    ['Tempo / potrzebne', r != null ? f2(r) + ' / ' + f2(wm.need) + ' kg/tydz' : `za mało ważeń (${wm.nW28}/6)`, rCls, F ? `ostatnie 28 dni · do prognozy (waga + bilans) ${f2(F.rate)} kg/tydz` : ''],
    ['Do celu', f1(wm.now - C.GOAL.kg) + ' kg', '', `${wm.daysLeft} dni do ${dm(C.GOAL.date)}`],
    ['Prognoza ' + dm(C.GOAL.date), F ? f1(F.mid) + ' kg' : '—', fcCls, F ? `68%: ${f1(F.lo)}–${f1(F.hi)}${F.plan ? ` · plan ${f1(F.plan.end)}` : ''}` : '']
  ].map(([k, v, c2, sub]) => `<div><span>${k}</span><b class="${c2}">${v}</b>${sub ? `<small class="ir-kv-sub">${sub}</small>` : ''}</div>`).join('');
  return wm;
}

// shared weight chart: weigh-ins, smoothed trend with soft area, straight path 84 → 75, forecast = trend today continued at the 28-day rate, 68% band
function weightChart(el, wm, H, from) {
  const ex = (el.clientWidth || 600) < 520 ? 46 : 0; H += ex; // top strip where the touch tooltip docks, clear of the finger and the line
  const { svg, W } = svgIn(el, H), m = { t: 14 + ex, r: 44, b: 24, l: 32 };
  const x = d3.scaleUtc([parseD(from), parseD(add(C.GOAL.date, 3))], [m.l, W - m.r]);
  const wi = wm.wi.filter(p => p.date >= from), tr = wm.tr.filter(p => p.date >= from);
  const F = wm.F, fcEnd = F ? F.mid : null;
  const lo = Math.min(C.GOAL.kg - 0.5, d3.min(wi, p => p.kg) ?? wm.now, F ? Math.max(F.lo, C.GOAL.kg - 4) : 99, F && F.plan ? F.plan.end : 99) - 0.3;
  const hi = Math.max(d3.max(wi, p => p.kg) ?? wm.now, wm.pathAt(from)) + 0.4;
  const y = d3.scaleLinear([lo, hi], [H - m.b, m.t]).nice();
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(d => f0(d))).call(axisStyle);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(W < 520 ? 4 : 7).tickSize(0).tickPadding(8).tickFormat(d3.utcFormat('%-d.%m'))).call(axisStyle);
  C.MARKS.filter(k => k.kind === 'block' || k.kind === 'push').forEach(k => { if (k.to < from) return; const a = x(parseD(k.from < from ? from : k.from)); svg.append('rect').attr('x', a).attr('width', Math.max(2, x(parseD(add(k.to, 1))) - a)).attr('y', m.t).attr('height', H - m.t - m.b).style('fill', 'var(--fg)').style('opacity', .035); });
  // today divider
  svg.append('line').attr('x1', x(parseD(T0))).attr('x2', x(parseD(T0))).attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--axis)').style('stroke-dasharray', '2 3');
  svg.append('text').attr('x', x(parseD(T0)) + 4).attr('y', m.t + 8).text('dziś').style('fill', 'var(--muted)').style('font-size', '11px');
  // path to goal
  svg.append('line').attr('x1', x(parseD(from))).attr('y1', y(wm.pathAt(from))).attr('x2', x(parseD(C.GOAL.date))).attr('y2', y(C.GOAL.kg)).style('stroke', 'var(--muted)').style('stroke-width', 1.2).style('stroke-dasharray', '4 4');
  svg.append('circle').attr('cx', x(parseD(C.GOAL.date))).attr('cy', y(C.GOAL.kg)).attr('r', 4).style('fill', 'var(--panel)').style('stroke', 'var(--fg)').style('stroke-width', 1.5);
  svg.append('text').attr('x', x(parseD(C.GOAL.date)) + 8).attr('y', y(C.GOAL.kg) + 4).text(fkg(C.GOAL.kg)).style('fill', 'var(--fg)').style('font-size', '12px').style('font-weight', 600);
  if (F) {
    const fcCol = F.mid <= C.GOAL.kg + 0.2 ? 'var(--ok)' : F.lo <= C.GOAL.kg ? 'var(--warn)' : 'var(--bad)';
    const yc = v => y(Math.max(y.domain()[0], Math.min(y.domain()[1], v)));
    const xs = []; for (let d = T0; d <= C.GOAL.date; d = add(d, 7)) xs.push(d); if (xs[xs.length - 1] !== C.GOAL.date) xs.push(C.GOAL.date);
    svg.append('path').datum(xs).attr('d', d3.area().x(d => x(parseD(d))).y0(d => yc(F.at(d).hi)).y1(d => yc(F.at(d).lo))).style('fill', fcCol).style('opacity', .14);
    svg.append('line').attr('x1', x(parseD(T0))).attr('y1', y(wm.now)).attr('x2', x(parseD(C.GOAL.date))).attr('y2', y(F.mid)).style('stroke', fcCol).style('stroke-width', 1.8).style('stroke-dasharray', '1 4').style('stroke-linecap', 'round');
    const labs = [[F.mid, f1(F.mid), fcCol]];
    if (F.plan) {
      svg.append('line').attr('x1', x(parseD(T0))).attr('y1', y(wm.now)).attr('x2', x(parseD(C.GOAL.date))).attr('y2', yc(F.plan.end)).style('stroke', 'var(--ctl)').style('stroke-width', 1.6).style('stroke-dasharray', '6 4');
      labs.push([F.plan.end, 'plan ' + f1(F.plan.end), 'var(--ctl)']);
    }
    const used = [y(C.GOAL.kg)];
    labs.forEach(([v, t, c]) => { const py = yc(v); if (used.every(u => Math.abs(u - py) > 12)) { used.push(py); svg.append('text').attr('x', x(parseD(C.GOAL.date)) + 8).attr('y', py + 4).text(t).style('fill', c).style('font-size', '11px'); } });
  }
  svg.append('path').datum(tr).attr('d', d3.area().x(p => x(parseD(p.date))).y0(H - m.b).y1(p => y(p.v)).curve(d3.curveMonotoneX)).style('fill', areaGrad(svg, 'var(--ctl)'));
  svg.append('g').selectAll('circle').data(wi).join('circle').attr('cx', p => x(parseD(p.date))).attr('cy', p => y(p.kg)).attr('r', 2.6).style('fill', 'var(--panel)').style('stroke', 'var(--muted)').style('stroke-width', 1.3);
  svg.append('path').datum(tr).attr('d', d3.line().x(p => x(parseD(p.date))).y(p => y(p.v)).curve(d3.curveMonotoneX)).style('fill', 'none').style('stroke', 'var(--ctl)').style('stroke-width', 2.4).style('stroke-linecap', 'round').style('stroke-linejoin', 'round');
  const end = tr[tr.length - 1];
  if (end) svg.append('circle').attr('cx', x(parseD(end.date))).attr('cy', y(end.v)).attr('r', 4).style('fill', 'var(--ctl)').style('stroke', 'var(--panel)').style('stroke-width', 2);
  const tp = tip(el), rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--axis)').style('opacity', 0);
  scrub(svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).style('fill', 'transparent'), ev => { const [px] = d3.pointer(ev); const dt = IR.iso(+x.invert(px)); const t = tr.find(p => p.date === dt), w = wi.find(p => p.date === dt), pv = wm.pathAt(dt);
      rule.attr('x1', px).attr('x2', px).style('opacity', 1);
      tp.show(px / W * el.clientWidth, (t ? y(t.v) : y(pv)) / H * el.clientHeight, `<div class="d">${dm(dt)}</div>${w ? `ważenie <b>${f1(w.kg)}</b><br>` : ''}${t ? `trend <b>${f1(t.v)}</b><br>` : ''}${F && dt > T0 && dt <= C.GOAL.date ? (() => { const q = F.at(dt); return `prognoza <b>${f1(q.mid)}</b> (${f1(q.lo)}–${f1(q.hi)})<br>${q.plan != null ? `plan ${f1(q.plan)}<br>` : ''}`; })() : ''}ścieżka ${f1(pv)} kg`, ev.pointerType !== 'mouse'); }, () => { tp.hide(); rule.style('opacity', 0); });
}

// ── Recovery: one row per signal — 14-day sparkline, 7-day mean, delta to the 40-day baseline ──
function drawReady(days, d, rd) {
  const rowsR = [
    ['hrv', 'HRV', r => r.hrv, v => f0(v) + ' ms', rd.hrv7, rd.st.hrvBase, 1],
    ['rhr', 'Tętno spocz.', r => r.rhr, v => f0(v) + ' bpm', rd.rhr7, rd.st.rhrBase, -1],
    ['sleep', 'Sen', r => r.sleep_s ? r.sleep_s / 3600 : null, v => f1(v) + ' h', rd.sl7, 7, 1]
  ];
  const box = $('d-ready'); box.innerHTML = '';
  const today = days.find(q => q.date === d);
  const hd = document.createElement('div'); hd.className = 'ir-metric hd';
  hd.innerHTML = `<span></span><span>14 dni</span><span>${d === T0 ? 'Dziś' : dm(d)}</span><span>7 dni vs baza</span>`;
  box.appendChild(hd);
  rowsR.forEach(([k, n, get, fmt, v7, base, good]) => {
    const row = document.createElement('div'); row.className = 'ir-metric';
    const delta = v7 != null && base != null ? v7 - base : null;
    const vt = today ? get(today) : null;
    row.innerHTML = `<span class="n"><span class="ir-dot ${rd.st[k] === 'na' ? '' : rd.st[k]}"></span>${n}</span><span class="sp"></span><span class="v">${vt != null ? fmt(vt) : '—'}<small>śr. 7 dni ${v7 != null ? fmt(v7) : '—'}</small></span><span class="d">${delta == null ? '' : k === 'hrv' ? 'Δ ' + sgn(delta, f0) + ' ms' : k === 'sleep' ? 'Δ ' + sgn(delta, f1) + ' h' : 'Δ ' + sgn(delta, f0) + ' bpm'}</span>`;
    box.appendChild(row);
    const pts = []; for (let i = 13; i >= 0; i--) { const dd = add(d, -i), r = days.find(q => q.date === dd); const v = r ? get(r) : null; if (v != null) pts.push({ i: 13 - i, v }); }
    if (pts.length < 2) return;
    const sp = row.querySelector('.sp'), W = 140, H = 24;
    const svg = d3.select(sp).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('preserveAspectRatio', 'none');
    const x = d3.scaleLinear([0, 13], [2, W - 2]), ext = d3.extent(pts, p => p.v), pad = (ext[1] - ext[0]) * 0.15 || 1;
    const y = d3.scaleLinear([ext[0] - pad, ext[1] + pad], [H - 2, 2]);
    if (base != null && base > ext[0] - pad && base < ext[1] + pad) svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', y(base)).attr('y2', y(base)).style('stroke', 'var(--ref)').style('stroke-dasharray', '2 2').attr('vector-effect', 'non-scaling-stroke');
    svg.append('path').datum(pts).attr('d', d3.line().x(p => x(p.i)).y(p => y(p.v))).style('fill', 'none').style('stroke', 'var(--muted)').style('stroke-width', 1.4).attr('vector-effect', 'non-scaling-stroke');
    const last = pts[pts.length - 1];
    svg.append('circle').attr('cx', x(last.i)).attr('cy', y(last.v)).attr('r', 2.2).style('fill', 'var(--fg)');
  });
}

const adviceFor = (sess, rd, recentSick, acwr, shortSleep) => {
  const main = sess.filter(s => s.e && !s.swappedTo && !s.repaid && s.disc !== 'str' && (s.status === 'today' || s.status === 'planned')).sort((a, b) => (b.e.tss || 0) - (a.e.tss || 0))[0];
  const flags = `${rd.warn} żółt${rd.warn === 1 ? 'a' : 'e'}, ${rd.bad} czerwon${rd.bad === 1 ? 'a' : 'e'}`;
  if (!main) {
    const done = sess.filter(s => s.status === 'done');
    if (done.length) return { cls: 'ok', t: 'Plan dnia wykonany. Zjedz do celu poniżej i dobrze się wyśpij.' };
    return { cls: '', t: `Dziś dzień bez treningu: jedz do celu z karty Jedzenie, bez dokładania węgli.` };
  }
  const key = IR.KEY_RX.test(main.name), long = (main.e.secs || 0) >= 75 * 60;
  if (recentSick) return { cls: 'warn', t: `Do 3 dni po chorobie: ${main.base} warunkowo — tylko bez gorączki, objawy powyżej szyi, tętno spoczynkowe ≤ ${C.SICK_RHR || 62}.` };
  if (rd.bad >= 2) return { cls: 'bad', t: `Regeneracja słaba (${flags}): ${main.base} krócej i łatwo, w Z1–Z2.` };
  if (key && (rd.bad >= 1 || rd.warn >= 2)) return { cls: 'warn', t: `${main.base}: akcent zamień na Z2 (${flags}). Zamiana z dopiskiem ZMIANA.` };
  // 27.11.2026: jedna krótka noc (< 6 h) nie rusza średnich 7-dniowych, ale zmienia sposób prowadzenia sesji
  if (shortSleep != null) return { cls: 'warn', t: `${main.base}: po krótkiej nocy (${f1(shortSleep)} h) prowadź na RPE i oddech — tętno tylko orientacyjnie${key ? ', akcent warunkowo (rozgrzewka zdecyduje)' : ', bez przyspieszania na końcówce'}.` };
  if (key && rd.warn === 1) return { cls: 'warn', t: `${main.base}: akcent warunkowo — rozgrzewka zdecyduje (${flags}).` };
  if (long && (rd.bad >= 1 || rd.warn >= 2)) return { cls: 'warn', t: `${main.base}: o 20% krócej (${flags}).` };
  if (main.disc === 'run' && acwr != null && acwr > 1.5) return { cls: 'warn', t: `${main.base}: ACWR biegu ${f2(acwr)} > 1,5 — skróć, by nie przekroczyć 1,5.` };
  return { cls: 'ok', t: `${main.base}: zielone światło, wg planu.` };
};

const sessLi = (s, c, kg) => {
  const icon = s.disc ? SHORT[s.disc] : '·';
  const color = (s.status === 'done' ? c[s.disc + 'D'] : c[s.disc]) || 'var(--muted)';
  const tag = s.swap ? ' ⇄' : s.make ? ' ↺' : s.key ? ' ★' : '';
  const plan = s.e ? [hm(s.e.secs), s.e.tss ? f0(s.e.tss) + ' TSS' : ''].filter(Boolean).join(' · ') : 'poza planem';
  const did = s.a ? [hm(s.a.secs), s.a.dist ? (s.disc === 'swim' ? f0(s.a.dist) + ' m' : f1(s.a.dist / 1000) + ' km') : '', s.a.tss ? f0(s.a.tss) + ' TSS' : ''].filter(Boolean).join(' · ') : '';
  const kc = s.a && kg ? '<span class="kc">≈ ' + f0(IR.actKcal(s.a, kg)) + ' kcal' + (s.e ? ` <span class="ir-mut">/ plan ≈ ${f0(IR.planKcal(s.e, kg))} kcal</span>` : '') + '</span>' : '';
  const kp = s.e && kg && (s.status === 'planned' || s.status === 'today') ? '<span class="kc">≈ ' + f0(IR.planKcal(s.e, kg)) + ' kcal</span>' : '';
  const sub = s.status === 'done' ? did + (s.e ? ` <span class="ir-mut">/ plan ${plan}</span>` : '') + kc
    : s.status === 'missed' ? (s.repaid ? `odrobione ${dm(s.repaid)}` : s.swappedTo ? 'zamienione' : 'pominięte') + ' · ' + plan
    : s.status === 'sick' ? 'choroba · ' + plan : s.status === 'off' ? 'dzień wolny / podróż' : s.swappedTo ? 'zamienione · ' + plan : plan + kp;
  const right = s.sc ? `<span class="ir-sc ir-${s.sc.st}">${s.sc.pct}%</span>` : s.status === 'done' ? '<span class="ir-ok">✓</span>' : s.status === 'missed' && !s.repaid ? '<span class="ir-bad">✕</span>' : '';
  return `<li class="ir-sess ${s.status}${s.swappedTo && (s.status === 'today' || s.status === 'planned') ? ' swapped' : ''}" style="color:${color}"><span class="ic" style="background:${color}">${icon}</span><span class="nm" style="color:var(--fg)">${escapeHtml(s.base)}${tag}<small>${sub}</small></span>${right}</li>`;
};
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function drawToday(days, acts, cal) {
  const c = col(), d = vday, M = mon(d);
  $('d-lbl').textContent = (d === T0 ? 'Dziś, ' : '') + WDL[IR.dow(d)] + ' ' + dm(d);
  $('d-next').disabled = d >= add(T0, 7);
  const wk = IR.week(cal, acts, M, T0);
  const sess = wk.sessions.filter(s => s.date === d);
  const ul = $('d-sess');
  ul.innerHTML = sess.length ? sess.map(s => sessLi(s, c, days ? IR.kgAt(days, d) : null)).join('') : `<li class="ir-note">${wk.sick.has(d) ? 'Choroba — odpoczynek.' : C.OFF.has(d) ? 'Podróż / dzień wolny.' : 'Bez treningu w planie.'}</li>`;
  const rd = IR.readiness(days, d <= T0 ? d : T0);
  drawReady(days, d <= T0 ? d : T0, rd);
  const recentSick = [0, 1, 2, 3].some(k => wk.sick.has(add(d, -k)) && k > 0) && !wk.sick.has(d);
  const adv = d >= T0 ? adviceFor(sess, rd, recentSick, IR.acwrRun(acts, T0), d === T0 && rd.night.sleep != null && rd.night.sleep < 6 ? rd.night.sleep : null) : { cls: '', t: 'Widok dnia z przeszłości: regeneracja to średnie 7 dni do tego dnia.' };
  const a = $('d-advice'); a.className = 'ir-advice ' + adv.cls; a.textContent = adv.t;
}

function drawFood(days, acts, cal) {
  // 8.12.2026: „Przelicz kalorie” — wpisane makro zastępuje na karcie wpis z Intervals (podgląd, nic nie zapisuje)
  const d = vday, r0 = days.find(x => x.date === d) || {}, r = calc && calc.d === d ? Object.assign({}, r0, calc.v) : r0;
  const kg = IR.kgAt(days, d);
  const doneK = IR.trainKcal(acts, d, kg);
  const wkD = IR.week(cal, acts, mon(d), T0);
  const plannedK = sum(wkD.sessions.filter(s => s.date === d && s.e && (s.status === 'today' || s.status === 'planned') && !s.swappedTo && !s.repaid).map(s => IR.planKcal(s.e, kg)));
  const floor = doneK + C.EA_MIN * C.FFM;
  const P = IR.intakePlan(days, acts, cal, d), target = P.I; // adaptive plan (27.10.2026)
  const eaten = r.kcal || 0;
  const left = target - eaten;
  const ea = eaten ? (eaten - doneK) / C.FFM : null;
  // today's deficit: model expenditure (PAL·Mifflin + training), scaled by the weight-calibrated factor when available
  const out = P.E, defNow = eaten ? out - eaten : null, defPlan = out - target;
  const dCls = v => v == null ? '' : v >= Math.min(300, P.dayD - 100) ? 'ir-ok' : v >= 0 ? 'ir-warn' : 'ir-bad';
  $('f-def').innerHTML = [
    ['Wydatek', f0(out) + ' <em>kcal</em>', ''],
    ['Deficyt', defNow == null ? '—' : f0(defNow) + ' <em>kcal</em>', dCls(defNow)],
    ['Cel', f0(defPlan) + ' <em>kcal</em>', dCls(defPlan)]
  ].map(([k, v, c2]) => `<div><span>${k}</span><b class="${c2}">${v}</b></div>`).join('');
  $('f-def').title = `Wydatek = k·(${f2(C.PAL)}·RMR Mifflin + trening wykonany), k = ${f2(P.k)}. Rośnie, gdy dojdzie wykonany trening.`;
  $('f-ea').innerHTML = ea != null ? `dostępność energii <b class="${ea >= P.eaT ? 'ir-ok' : ea >= C.EA_MIN ? 'ir-warn' : 'ir-bad'}">${f0(ea)}</b> kcal/kg FFM` : 'brak wpisu jedzenia';
  const tP = C.PROT, tF = C.FAT, tC = Math.max(0, (target - tP * 4 - tF * 9) / 4);
  const m = [['Węgle', r.carbs, tC, 'var(--carb)'], ['Białko', r.protein, tP, 'var(--fg)'], ['Tłuszcz', r.fat, tF, 'var(--fatc)']];
  $('f-left').innerHTML = eaten ? (left >= 0 ? f0(left) + '<small>kcal zostało</small>' : f0(-left) + '<small>kcal ponad cel</small>') : f0(target) + '<small>kcal na dziś</small>';
  $('f-of').textContent = eaten ? `zjedzone ${f0(eaten)} z ${f0(target)}` : 'brak wpisu jedzenia';
  const eaK = [20, 25, 30].map(e => [e, doneK + e * C.FFM]);
  const scale = Math.max(target, eaten, eaK[2][1]) * 1.04;
  $('f-stack').innerHTML = m.map(([n, v, t, c]) => `<i title="${n}" style="width:${((v || 0) * (n === 'Tłuszcz' ? 9 : 4)) / scale * 100}%;background:${c}"></i>`).join('');
  $('f-target').style.left = (target / scale * 100) + '%';
  $('f-eam').innerHTML = eaK.map(([e, k]) => `<span class="ir-eam e${e}" style="left:${k / scale * 100}%" title="EA ${e} = ${f0(k)} kcal"><span>${e}</span></span>`).join('');
  $('f-macros').innerHTML = m.map(([n, v, t, c]) => `<div><span><i style="background:${c}"></i>${n}</span><b class="${n === 'Białko' && eaten && (v || 0) < t * 0.9 ? 'ir-warn' : ''}">${v != null ? f0(v) : '—'} <em>/ ${f0(t)} g</em></b></div>`).join('');
  $('f-sub').innerHTML = `cel = clamp(k·M − D<sub>dnia</sub> − dług, k·E<sub>tren</sub> + ${C.EA_MIN}·FFM, ${C.CAP_KCAL}) = <b>${f0(target)}</b> kcal${P.clip === 'max' ? ' (limit żołądka)' : P.clip === 'EA' ? ' (dolny limit EA 20)' : ''} · k = ${f2(P.k)}${P.kc.kData != null ? ` (dane ${f2(P.kc.kData)}, waga ${f0(P.kc.w * 100)}%, reszta → 1)` : ' (za mało danych → 1)'}, liczone codziennie z ostatnich 28 dni · D* = limit EA ⌀${P.eaT}${P.eaT !== C.EA_AVG ? ' (najcięższy blok)' : ''}: k·baza − ${P.eaT}·FFM = ${f0(P.dEA)} (dla porównania: cel ${fkg(C.GOAL.kg)} kg na ${dm(C.GOAL.date)} potrzebuje ${f0(P.dGoal)}, tempo 0,7%/tydz. = ${f0(P.dRate)} — nie ograniczają) × regeneracja ${f2(P.R)} = <b>${f0(P.Dstar)}</b> kcal/d (ogranicza: ${P.binding}) · D<sub>dnia</sub> = D* + ${f2(C.GAMMA)}·k·(E<sub>tren</sub> − ⌀tygodnia ${f0(P.Tbar)}) = ${f0(P.dayD)} · dług tygodnia ${f0(P.debt)} → ${sgn(P.carry, f0)}/dzień (max ±${C.DEBT_MAX}) · E<sub>tren</sub> = ${f0(doneK)} kcal (wykonane) · makro: W = reszta, B ${C.PROT} g, T ${C.FAT} g`;
  $('f-plan').textContent = plannedK > 20 ? `W planie jeszcze treningi na ~${f0(plannedK)} kcal — doliczą się do celu, gdy się zsynchronizują.` : '';
  foodEditor(r0, d);
}
// ── Jedzenie: „Przelicz” pokazuje wpisane makro na karcie (podgląd, nic nie zapisuje); „Zapisz” wysyła do wellness w Intervals ──
let busy = false, calc = null, lastSaved = null;
const parseFood = v => { v = String(v || '').trim(); if (!v) return { empty: true }; const m = v.match(/^(\d+(?:[.,]\d+)?)\s*[\/;\s]\s*(\d+(?:[.,]\d+)?)\s*[\/;\s]\s*(\d+(?:[.,]\d+)?)$/); if (!m) return null; const n = m.slice(1).map(x => +x.replace(',', '.')); return { w: n[0], b: n[1], t: n[2], kcal: Math.round(4 * n[0] + 4 * n[1] + 9 * n[2]) }; };
let edDay = null, edHas = false;
function foodEditor(r, d) {
  if (busy) return;
  edHas = r.kcal > 0 || r.carbs > 0 || r.protein > 0;
  if (edDay !== d) { edDay = d; $('f-in').value = edHas ? [r.carbs, r.protein, r.fat].map(x => Math.round(x || 0)).join('/') : ''; }
  preview();
}
function calcNow() {
  const q = parseFood($('f-in').value), d = edDay || vday;
  if (!q || q.empty || busy) return;
  calc = { d, v: { kcal: q.kcal, carbs: q.w, protein: q.b, fat: q.t } };
  drawPage(page === 'droga' ? 'droga' : 'dzis');
}
const stMsg = (t, c) => { const e = $('f-st'); e.textContent = t || ''; e.className = 'ir-note' + (c ? ' ir-' + c : ''); };
function preview() {
  if (busy) return;
  const q = parseFood($('f-in').value), d0 = edDay || vday, future = d0 > T0;
  const valid = !!(q && !q.empty);
  const same = v => valid && v && v.d === d0 && v.v.carbs === q.w && v.v.protein === q.b && v.v.fat === q.t;
  const shown = same(calc), saved = same(lastSaved);
  $('f-calc').disabled = !valid || shown;
  $('f-save').disabled = !valid || future || saved;
  if (saved) { stMsg(lastSaved.txt, 'ok'); return; }
  stMsg(!q ? 'Format: węgle/białko/tłuszcz, np. 210/180/60' : !valid ? '' : `= ${q.kcal} kcal (4·W + 4·B + 9·T)${shown ? ' · na pasku, niezapisane' : ''} · ` + (future ? 'dni przyszłych nie zapisuję' : C.DEMO ? 'tryb demo: zapis zostanie tylko na tej stronie' : edHas ? 'Zapisz nadpisze wpis w Intervals' : 'Zapisz wyśle do Intervals'), !q || future ? 'warn' : '');
}
async function save() {
  const q = parseFood($('f-in').value), d = edDay || vday;
  if (!q || q.empty || busy || d > T0) return;
  busy = true; $('f-save').disabled = true; $('f-calc').disabled = true; stMsg(C.DEMO ? 'Zapisuję…' : edHas ? 'Nadpisuję w Intervals…' : 'Zapisuję w Intervals…');
  try {
    const real = await Store.saveFood(d, q);
    calc = null;
    lastSaved = { d, v: { kcal: q.kcal, carbs: q.w, protein: q.b, fat: q.t }, txt: (real ? 'Zapisane w Intervals ' : 'Tryb demo — zapisane tylko na tej stronie ') + `${hhmm(Date.now())} · ${dm(d)} · ${q.kcal} kcal` };
    busy = false; draw();
  } catch (e) {
    busy = false;
    stMsg(e.code === 'network' ? 'Brak połączenia — nie zapisano.' : e.code === 'auth' || e.code === 'nokey' ? e.message : 'Intervals odrzucił zapis (' + String(e.message || '').slice(0, 120) + ').', 'bad');
    $('f-save').disabled = false; $('f-calc').disabled = false;
  }
}

// ══════════════ WAGA ══════════════
function drawWeight(days, acts, cal) {
  const wm = drawRoad(days, acts, cal); if (!wm) return;
  weightChart($('ch-weight'), wm, 300, add(C.W_START.date, -3));
  const F = wm.F;
  $('w-legend').textContent = `Linia: trend = średnia wykładnicza ~7 dni (α 0,25) z ważeń · kółka: ważenia · kreski: ścieżka ${fkg(C.W_START.kg)} → ${fkg(C.GOAL.kg)} kg · prognoza (kropki): trend dziś − tempo × tygodnie do ${dm(C.GOAL.date)}.` + ' Tempo łączy dwa niezależne źródła ważone precyzją (1/SE²): wagę z ostatnich 28 dni (nachylenie Theila–Sena ważeń; SE z regresji) i bilans energii z ostatnich 28 dni (model: Mifflin × ' + f2(C.PAL) + ' + treningi − jedzenie; dni bez logu = średnia z zapisanych dni domowych; SE = ' + f0(C.K_PRIOR_SD * 100) + '% wydatku)' + (F ? `: waga ${F.rS != null ? f2(F.rS) : '—'}${F.seS != null ? ' ± ' + f2(F.seS) : ''}, bilans ${F.rE != null ? f2(F.rE) + ' ± ' + f2(F.seE) : '—'} → ${f2(F.rate)} ± ${f2(F.se)} kg/tydz` : '') + '. Pasmo: 68% (±1 SE × tygodnie). Niebieska przerywana: plan Ironroad — deficyt D* (limit EA) utrzymany każdego dnia. Szare pasy: bloki z konfiguracji (MARKS).';
}

function drawBal(days, acts, cal) {
  const rb = IR.realBurn(days, acts, T0), wm = IR.weightModel(days, T0), L = IR.lea(days, acts, T0);
  const P = IR.intakePlan(days, acts, cal, T0);
  const needDef = wm ? Math.max(0, (wm.now - C.GOAL.kg) * C.KCAL_KG / Math.max(7, diff(T0, C.GOAL.date))) : null;
  $('b-win').textContent = `ostatnie 28 dni, od ${dm(rb.from)} · ${rb.fed}/${rb.N || '—'} dni z jedzeniem · ${rb.wi} ważeń`;
  const eaCls = L.ea7 == null ? '' : L.ea7 < L.eaT ? 'ir-bad' : L.ea7 < L.eaT + 2 ? 'ir-warn' : 'ir-ok';
  const lowCls = L.low14 >= 5 ? 'ir-bad' : L.low14 >= 3 ? 'ir-warn' : 'ir-ok';
  const kv = [
    ['Realny deficyt', rb.ok ? f0(rb.deficitReal) + ' kcal/d' : '—', !rb.ok ? '' : rb.deficitReal >= P.Dstar - 100 ? 'ir-ok' : 'ir-warn', 'z wagi, ostatnie 28 dni'],
    ['Deficyt w planie', f0(P.Dstar) + ' kcal/d', needDef != null && P.Dstar >= needDef - 50 ? 'ir-ok' : 'ir-warn', needDef != null ? `na ${fkg(C.GOAL.kg)} kg do ${dm(C.GOAL.date)} potrzeba ${f0(needDef)}` : ''],
    ['EA ⌀ 7 dni', L.ea7 == null ? '—' : f0(L.ea7), eaCls, `kcal/kg FFM · ${L.n7} z 7 dni z jedzeniem`],
    ['Dni EA < 20', L.n14 ? `${L.low14}/${L.n14}` : '—', L.n14 ? lowCls : '', 'z 14 dni']
  ];
  $('b-kv').innerHTML = kv.map(([k, v, c2, sub]) => `<div><span>${k}</span><b class="${c2}">${v}</b>${sub ? `<small class="ir-kv-sub">${sub}</small>` : ''}</div>`).join('');
  // one advice, one model: under-fuelling first, then real vs planned deficit (plan = the same one that sets the food target in Dziś)
  let cls = 'ok', t;
  if (L.level === 'bad') { cls = 'bad'; t = `Wzorzec niedojadania: niska dostępność energii${L.poor ? ' + słaba regeneracja' : ''}${L.fast ? ' + szybki spadek wagi' : ''}. Podnieś jedzenie, żeby średnia EA wróciła ≥ ${L.eaT}, zwłaszcza węgle wokół długich sesji i akcentów. Jeśli utrzyma się ponad 2 tygodnie razem ze spadkiem formy — warto pogadać z dietetykiem sportowym.`; }
  else if (L.level === 'warn') { cls = 'warn'; t = L.eaLow ? `Dostępność energii nisko, regeneracja jeszcze w normie. Pilnuj średniej EA ≥ ${L.eaT} w dni z długimi sesjami — problemem nie jest deficyt, tylko jego kumulacja.` : `EA blisko progu, a regeneracja słabnie. W najbliższe dni treningowe dojedz tak, żeby średnia EA była ≥ ${L.eaT}.`; }
  else if (!rb.ok) { cls = ''; t = 'Za mało danych do realnego deficytu: potrzeba ≥ 10 dni z jedzeniem i ≥ 6 ważeń w ostatnich 28 dniach.'; }
  else {
    const dd = rb.deficitReal - P.Dstar;
    t = dd > 100 ? `Realnie tniesz o ${f0(dd)} kcal/d więcej niż plan — jedz do celu z karty Jedzenie, nie niżej.`
      : dd < -100 ? (cls = 'warn', `Realnie tniesz o ${f0(-dd)} kcal/d mniej niż plan — trzymaj dzienny cel z karty Jedzenie.`)
      : 'Realny deficyt zgodny z planem.';
    if (L.n7 < 3) t += ' Za mało zapisanego jedzenia z ostatniego tygodnia, żeby ocenić EA.';
  }
  if (needDef != null && P.Dstar < needDef - 50 && P.eta) t += ` Plan trzyma limit EA, więc ${fkg(C.GOAL.kg)} kg wypada ok. ${dm(P.eta)}${P.eta.slice(0, 4) !== T0.slice(0, 4) ? '.' + P.eta.slice(0, 4) : ''}, a nie ${dm(C.GOAL.date)}.`;
  const a = $('b-advice'); a.className = 'ir-advice ' + cls; a.textContent = t;
  $('b-fx').innerHTML = `Realny deficyt = tempo spadku z ostatnich 28 dni × 7700 / 7 · realne spalanie ${rb.ok ? f0(rb.real) : '—'} kcal/d = średnie jedzenie ${rb.ok ? f0(rb.intake) : '—'} (dni bez zapisu = średnia z zapisanych dni domowych${rb.ok && rb.fill != null ? ', ' + f0(rb.fill) + ' kcal' : ''}) + realny deficyt · model (${f2(C.PAL)}·RMR Mifflin + treningi) ${rb.ok && rb.model != null ? f0(rb.model) : '—'} kcal/d, różnica model − realne ${rb.ok && rb.model != null ? sgn(rb.model - rb.real, f0) : '—'} · kalibracja k = ${f2(P.k)} (liczona codziennie z ostatnich 28 dni${rb.ok ? `, same dane ${f2(rb.factor)}` : ''}) · deficyt w planie D* = k·baza − ${L.eaT}·FFM, × regeneracja ${f2(P.R)} — ten sam, z którego liczy się cel w karcie Jedzenie · EA = (kcal<sub>in</sub> − E<sub>tren</sub>) / FFM ${f1(C.FFM)} kg, dni z zapisem, bez dziś · niska EA: ⌀7 d &lt; ${L.eaT} albo ≥ 5 dni &lt; ${C.EA_MIN} w 14 d · uważaj: ⌀7 d &lt; ${L.eaT + 2} albo ≥ 3 dni &lt; ${C.EA_MIN} · czerwone = niska EA + słaba regeneracja (jak w Dziś) lub spadek &gt; 1% masy/tydz. (wzorzec RED-S, nie diagnoza)` + (rb.early ? ' · pierwsze tygodnie redukcji zawierają też wodę i glikogen' : '');
}

function drawWeeks(days) {
  const wm = IR.weightModel(days, T0); if (!wm) return;
  const trAt = d => { const p = wm.tr.find(q => q.date === d); return p ? p.v : null; };
  const L = [];
  for (let M = mon(C.W_START.date); M <= T0; M = add(M, 7)) {
    const E = add(M, 6) < T0 ? add(M, 6) : T0, prevE = add(M, -1);
    const d0 = trAt(prevE) ?? trAt(M), d1 = trAt(E);
    const win = days.filter(r => r.date >= M && r.date <= E && r.date < T0);
    const fed = win.filter(r => r.kcal > 0);
    L.push({ M, d: d0 != null && d1 != null ? d1 - d0 : null, kcal: mean(fed.map(r => r.kcal)), prot: mean(fed.map(r => r.protein)), n: fed.length });
  }
  $('t-wweeks').innerHTML = '<thead><tr><th>Tydzień</th><th>Δ trendu</th><th>Jedzenie</th><th>Białko</th><th>Dni z zapisem</th></tr></thead><tbody>' +
    L.reverse().map(w => `<tr data-key="${w.M}"><td>${dm(w.M)}</td><td class="${w.d == null ? '' : w.d <= -0.45 ? 'ir-ok' : w.d < 0 ? '' : 'ir-warn'}">${w.d == null ? '—' : sgn(w.d, f2) + ' kg'}</td><td>${f0(w.kcal)}</td><td>${f0(w.prot)} g</td><td>${w.n}</td></tr>`).join('') + '</tbody>';
}

// ══════════════ TYDZIEŃ ══════════════
function drawWeek(days, acts, cal) {
  const c = col(), wk = IR.week(cal, acts, wkM, T0), cur = wkM === mon(T0), past = add(wkM, 6) < T0;
  const nr = Math.floor(diff(mon(C.SEASON), wkM) / 7) + 1;
  $('w-lbl').textContent = `${dm(wkM)}–${dm(add(wkM, 6))}` + (nr >= 1 ? ` · tydz. ${nr} sezonu` : '') + (cur ? ' · bieżący' : '');
  $('w-next').disabled = wkM >= add(mon(T0), 21);
  // alerts: debt, swim frequency, long-run progression, deload counter
  const A = [];
  const mkPend = k => wk.sessions.filter(s => s.disc === k && s.make && (s.status === 'planned' || s.status === 'today')).map(s => dm(s.date));
  const debt = ['swim', 'run', 'bike'].filter(k => wk.disc[k].debtT > 300).map(k => `${NAME[k].toLowerCase()} ${k === 'swim' && wk.disc.swim.debtM > 50 ? f0(wk.disc.swim.debtM) + ' m' : hm(wk.disc[k].debtT)}${mkPend(k).length ? ' (odrabianie w planie: ' + mkPend(k).join(', ') + ')' : ''}`);
  if (debt.length) A.push([past ? 'mut' : 'warn', (past ? 'Przepadło (nieodrobione do niedzieli): ' : 'Dług do odrobienia do niedzieli, kolejność P → B → R: ') + debt.join(' · ') + '. Tylko Z1–Z2, max +10% sesji.']);
  if (wk.swimWarn) A.push(['warn', `Pływanie: ${wk.swimsDone} wykonane + ${wk.swimsLeft} w planie — poniżej 2 w tygodniu.`]);
  if (cur) {
    const lr = IR.longRun(acts, cal, T0);
    if (lr.stale) A.push(['warn', `Brak biegu podtrzymującego progresję od ${lr.lastProg ? dm(lr.lastProg.date) : 'dawna'} (>14 dni). Limit na teraz: ${f1(lr.capNow)} km.`]);
    const dl = IR.deload(cal, T0);
    A.push([dl.since >= 5 ? 'warn' : 'mut', `${dl.since} tydz. od ostatniego odciążenia` + (dl.next ? ` · następne w planie od ${dm(dl.next)}` : ' · w planie brak') + ' (cel co 4–5).']);
    dl.fake.forEach(f => A.push(['warn', `Tydzień od ${dm(f.week)} nazwany odciążeniem ma tylko ${f0(Math.max(0, f.drop * 100))}% mniej obciążenia niż typowe tygodnie (${f0(f.tss)} vs ${f0(f.ref)} TSS) — odciążenie to −30–40%.`]));
    const pc = IR.planCheck(cal, T0, 28);
    if (pc && pc.maxRatio.v > 1.6) A.push(['warn', `Plan: ATL/CTL ${f2(pc.maxRatio.v)} ${dm(pc.maxRatio.date)} — powyżej 1,6, zmęczenie rośnie za szybko względem formy.`]);
    if (pc && pc.minTsb.v < -30) A.push(['warn', `Plan: TSB ${sgn(pc.minTsb.v, f0)} ${dm(pc.minTsb.date)} — poniżej −30, za głęboko jak na blok bazowy.`]);
  }
  $('w-alerts').innerHTML = A.map(([k, t]) => `<p class="ir-advice ${k === 'mut' ? '' : k}">${t}</p>`).join('');
  // day by day
  const D = [];
  for (let i = 0; i < 7; i++) {
    const d = add(wkM, i), s = wk.sessions.filter(x => x.date === d);
    D.push(`<div class="ir-day ${d === T0 ? 'now' : ''}"><div class="dt"><b>${WD[IR.dow(d)]}</b>${dm(d)}</div><div style="display:flex;flex-direction:column;gap:6px;min-width:0"><ul class="ir-list">${s.length ? s.map(x => sessLi(x, c)).join('') : `<li class="ir-note">${wk.sick.has(d) ? 'Choroba' : C.OFF.has(d) ? 'Podróż / wolne' : 'Odpoczynek'}</li>`}</ul></div></div>`);
  }
  $('w-days').innerHTML = D.join('');
  $('t-wdisc').innerHTML = '<thead><tr><th>Dyscyplina</th><th>Sesje</th><th>Czas</th><th>TSS</th><th>Dystans</th><th>Dług</th></tr></thead><tbody>' +
    ORDER.map(k => { const x = wk.disc[k]; return `<tr data-key="${k}"><td><span class="ir-dot" style="display:inline-block;background:${c[k]};margin-right:6px"></span>${NAME[k]}</td><td>${x.doneN}/${x.planN}</td><td>${hm(x.doneT)} / ${hm(x.planT)}</td><td>${k === 'str' ? '—' : f0(x.doneTss) + ' / ' + f0(x.planTss)}</td><td>${x.km != null && x.km > 0 ? (k === 'swim' ? f0(x.km * 1000) + ' m' : f1(x.km) + ' km') : '—'}</td><td class="${k !== 'str' && x.debtT > 300 ? 'ir-warn' : ''}">${k === 'str' ? '—' : x.debtT > 300 ? (k === 'swim' && x.debtM > 50 ? f0(x.debtM) + ' m' : hm(x.debtT)) : '0'}</td></tr>`; }).join('') + `<tr><td><b>Razem</b></td><td>${ORDER.reduce((a, k) => a + wk.disc[k].doneN, 0)}/${ORDER.reduce((a, k) => a + wk.disc[k].planN, 0)}</td><td><b>${hm(wk.tot.doneT)}</b> / ${hm(wk.tot.planT)}</td><td><b>${f0(wk.tot.doneTss)}</b> / ${f0(wk.tot.planTss)}</td><td></td><td></td></tr></tbody>`;
}

// ══════════════ SEZON ══════════════
function drawPmc(days, cal) {
  const el = $('ch-pmc'), c = col(), ex = (el.clientWidth || 600) < 520 ? 46 : 0, H = 260 + ex, { svg, W } = svgIn(el, H), m = { t: 22 + ex, r: 40, b: 26, l: 30 };
  // Dziś liczymy tylko z WYKONANYCH aktywności: wczorajsze CTL/ATL wygaszone o 1 dzień + TSS tego, co już dziś zrobione.
  // Zaplanowane (niewykonane) treningi z dziś nie wchodzą do TSB — zostają tylko w linii prognozy.
  const act = days.filter(r => r.date >= C.PRE && r.date < T0 && r.ctl != null).map(r => ({ ...r }));
  const prev = act[act.length - 1];
  if (prev && prev.atl != null) {
    const gap = Math.max(1, diff(prev.date, T0));
    const aT = rows('acts') || [];
    const loadToday = aT.filter(a => a.date === T0 && a.tss > 0).reduce((s, a) => s + a.tss, 0);
    const kC = Math.exp(-1 / 42), kA = Math.exp(-1 / 7);
    const ctl = prev.ctl * Math.pow(kC, gap) + loadToday * (1 - kC), atl = prev.atl * Math.pow(kA, gap) + loadToday * (1 - kA);
    act.push({ date: T0, ctl, atl, doneOnly: true, loadToday });
  }
  const fut = new Map();
  cal.filter(e => e.date > T0 && e.ctl != null).forEach(e => fut.set(e.date, { date: e.date, ctl: e.ctl, atl: e.atl }));
  const fc = [...fut.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  const last = act[act.length - 1];
  const x = d3.scaleUtc([parseD(C.PRE), parseD(C.RACE.date)], [m.l, W - m.r]);
  const yMax = Math.max(C.CTL_GOAL + 8, d3.max(act, r => r.atl) || 0, d3.max(fc, r => r.atl) || 0);
  const y = d3.scaleLinear([0, yMax], [H - m.b, m.t]).nice();
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r))).call(axisStyle);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(W < 500 ? 4 : 8).tickSize(0).tickPadding(8).tickFormat(d => ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][d.getUTCMonth()])).call(axisStyle);
  // phases: base to 31.01, then swim-limiter phase to race
  (C.PHASES || [[C.SEASON, C.GOAL.date, 'baza + redukcja'], [add(C.GOAL.date, 1), C.RACE.date, 'budowanie do startu']]).forEach(([a, b, l], i) => {
    svg.append('rect').attr('x', x(parseD(a))).attr('width', x(parseD(b)) - x(parseD(a))).attr('y', m.t).attr('height', H - m.t - m.b).style('fill', 'var(--fg)').style('opacity', i ? .02 : .045);
    svg.append('text').attr('x', x(parseD(a)) + 6).attr('y', m.t - 8).text(l).style('fill', 'var(--muted)').style('font-size', '11px');
  });
  C.MARKS.forEach(k => { const xx = x(parseD(k.from)); svg.append('line').attr('x1', xx).attr('x2', xx).attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--ref)').style('stroke-dasharray', '2 3').style('opacity', .7); });
  // path to CTL 60 at race
  const s0 = act.find(r => r.date >= C.SEASON) || act[0];
  if (s0) svg.append('line').attr('x1', x(parseD(s0.date))).attr('y1', y(s0.ctl)).attr('x2', x(parseD(C.RACE.date))).attr('y2', y(C.CTL_GOAL)).style('stroke', 'var(--ref)').style('stroke-width', 1.5).style('stroke-dasharray', '5 4');
  svg.append('text').attr('x', x(parseD(C.RACE.date)) + 4).attr('y', y(C.CTL_GOAL) + 4).text(C.CTL_GOAL).style('fill', 'var(--fg)').style('font-size', '12px').style('font-weight', 600);
  const ln = k => d3.line().x(r => x(parseD(r.date))).y(r => y(r[k]));
  svg.append('path').datum(act).attr('d', ln('atl')).style('fill', 'none').style('stroke', c.acc).style('stroke-width', 1.5).style('opacity', .55);
  if (last && fc.length) svg.append('path').datum([last, ...fc]).attr('d', ln('ctl')).style('fill', 'none').style('stroke', c.w).style('stroke-width', 2).style('stroke-dasharray', '2 5').style('stroke-linecap', 'round');
  svg.append('path').datum(act).attr('d', d3.area().x(r => x(parseD(r.date))).y0(H - m.b).y1(r => y(r.ctl))).style('fill', areaGrad(svg, 'var(--ctl)'));
  svg.append('path').datum(act).attr('d', ln('ctl')).style('fill', 'none').style('stroke', c.w).style('stroke-width', 3).style('stroke-linecap', 'round');
  if (last) svg.append('text').attr('x', x(parseD(last.date)) - 6).attr('y', y(last.ctl) - 10).attr('text-anchor', 'end').text('CTL ' + f0(last.ctl)).style('fill', 'var(--fg)').style('font-size', '12px').style('font-weight', 600);
  if (last) { svg.append('circle').attr('cx', x(parseD(last.date))).attr('cy', y(last.ctl)).attr('r', 4).style('fill', c.w); }
  const lastF = fc[fc.length - 1];
  if (lastF) svg.append('text').attr('x', x(parseD(lastF.date)) + 6).attr('y', y(lastF.ctl) - 6).text('plan → ' + f0(lastF.ctl)).style('fill', c.w).style('font-size', '11px');
  const tp = tip(el), all = [...act.map(r => ({ ...r, f: false })), ...fc.map(r => ({ ...r, f: true }))];
  const rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--axis)').style('opacity', 0);
  const bis = d3.bisector(r => r.date).center;
  scrub(svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).style('fill', 'transparent'), ev => { const [px] = d3.pointer(ev), dt = IR.iso(+x.invert(px)), r = all[bis(all, dt)]; if (!r) return; const xx = x(parseD(r.date)); rule.attr('x1', xx).attr('x2', xx).style('opacity', 1);
      const mk = C.MARKS.find(k => k.from <= r.date && r.date <= k.to);
      tp.show(xx / W * el.clientWidth, y(r.ctl) / H * el.clientHeight, `<div class="d">${dm(r.date)}${r.f ? ' · plan' : ''}${mk ? ' · ' + mk.label : ''}</div>CTL <b>${f0(r.ctl)}</b> · ATL ${f0(r.atl)} · TSB ${sgn(r.ctl - r.atl, f0)}`, ev.pointerType !== 'mouse'); }, () => { tp.hide(); rule.style('opacity', 0); });
  const pathNow = s0 ? s0.ctl + (C.CTL_GOAL - s0.ctl) * diff(s0.date, T0) / diff(s0.date, C.RACE.date) : null;
  const wk7 = act.find(r => r.date === add(last ? last.date : T0, -7));
  const ramp = last && wk7 ? last.ctl - wk7.ctl : null, tsb = last ? last.ctl - last.atl : null;
  const tsbZone = tsb == null ? '' : tsb > 5 ? 'świeży' : tsb >= -10 ? 'neutralnie' : tsb >= -30 ? 'strefa budowania' : 'przeciążenie';
  const acwr = rows('acts') ? IR.acwrRun(rows('acts'), T0) : null;
  const kv = [['CTL / ścieżka do ' + C.CTL_GOAL, last ? f0(last.ctl) + (pathNow ? ' / ' + f0(pathNow) : '') : '—', last && pathNow && last.ctl >= pathNow - 1 ? 'ir-ok' : 'ir-warn'], ['Ramp 7 dni', ramp != null ? sgn(ramp, f1) + ' CTL' : '—', ramp != null && ramp > 5 ? 'ir-warn' : ''], [last && last.doneOnly && !last.loadToday ? 'TSB rano' : 'TSB', tsb != null ? sgn(tsb, f0) + ' · ' + tsbZone : '—', tsb != null && tsb < -30 ? 'ir-bad' : ''], ['ACWR bieg', acwr != null ? f2(acwr) : '—', acwr != null && acwr > 1.5 ? 'ir-bad' : acwr != null && acwr > 1.3 ? 'ir-warn' : 'ir-ok'], ['Plan do ' + (lastF ? dm(lastF.date) : '—'), lastF ? 'CTL ' + f0(lastF.ctl) : '—', ''], ['Do startu', diff(T0, C.RACE.date) + ' dni', '']];
  $('p-kv').innerHTML = kv.map(([k, v, c2]) => `<div><span>${k}</span><b class="${c2}">${v}</b></div>`).join('');
}

function drawVol(acts, cal) {
  const el = $('ch-vol'), c = col(), H = 200, { svg, W } = svgIn(el, H), m = { t: 10, r: 8, b: 24, l: 30 };
  const from = mon(add(C.SEASON, -14)), to = add(mon(T0), 7 * 8);
  const weeks = []; for (let M = from; M <= to; M = add(M, 7)) weeks.push(M);
  const plan = IR.planEvents(cal).filter(IR.isPlan);
  const data = weeks.map(M => { const E = add(M, 6); const o = { M };
    ORDER.forEach(k => { o[k] = sum(acts.filter(a => a.date >= M && a.date <= E && DISC(a.type) === k && !IR.isActivation(a.name)).map(a => a.secs)) / 3600; });
    o.plan = sum(plan.filter(e => e.date >= M && e.date <= E).map(e => e.secs)) / 3600; return o; });
  const x = d3.scaleBand(weeks, [m.l, W - m.r]).padding(0.25);
  const y = d3.scaleLinear([0, Math.max(8, d3.max(data, d => Math.max(d.plan, ORDER.reduce((s, k) => s + d[k], 0))))], [H - m.b, m.t]).nice();
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(d => d + 'h')).call(axisStyle);
  const st = d3.stack().keys(ORDER)(data);
  svg.append('g').selectAll('g').data(st).join('g').style('fill', s => c[s.key + 'D']).selectAll('rect').data(s => s).join('rect')
    .attr('x', d => x(d.data.M)).attr('width', x.bandwidth()).attr('y', d => y(d[1])).attr('height', d => Math.max(0, y(d[0]) - y(d[1])));
  svg.append('g').selectAll('rect').data(data).join('rect').attr('x', d => x(d.M) - 1.5).attr('width', x.bandwidth() + 3).attr('y', d => y(d.plan)).attr('height', d => Math.max(0, y(0) - y(d.plan))).attr('rx', 3)
    .style('fill', 'none').style('stroke', 'var(--muted)').style('stroke-width', 1).style('stroke-dasharray', d => d.M > T0 ? '3 2' : null);
  const cw = x(mon(T0)); if (cw != null) svg.append('text').attr('x', cw + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text('teraz').style('fill', 'var(--fg)').style('font-size', '11px');
  const every = Math.ceil(weeks.length / (W / 70));
  weeks.forEach((M, i) => { if (i % every === 0 && M !== mon(T0)) svg.append('text').attr('x', x(M) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text(dm(M)).style('fill', 'var(--muted)').style('font-size', '11px'); });
  const tp = tip(el);
  svg.append('g').selectAll('rect').data(data).join('rect').attr('x', d => x(d.M)).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.t - m.b).style('fill', 'transparent')
    .on('pointerenter', (ev, d) => tp.show((x(d.M) + x.bandwidth() / 2) / W * el.clientWidth, y(Math.max(d.plan, ORDER.reduce((s, k) => s + d[k], 0))) / H * el.clientHeight, `<div class="d">tydzień ${dm(d.M)}</div>${ORDER.map(k => `<span style="color:${c[k]}">■</span> ${NAME[k]} ${f1(d[k])} h`).join('<br>')}<br>plan ${f1(d.plan)} h`))
    .on('pointerleave', () => tp.hide());
}

function drawLong(acts, cal) {
  const el = $('ch-long'), lr = IR.longRun(acts, cal, T0), c = col();
  if (!lr.pts.length) { el.classList.remove('ir-skel'); return; }
  const H = 170, { svg, W } = svgIn(el, H), m = { t: 12, r: 36, b: 22, l: 30 };
  const x = d3.scaleUtc([parseD(lr.pts[0].date), parseD(add(T0, 3))], [m.l, W - m.r]);
  const y = d3.scaleLinear([0, Math.max(d3.max(lr.pts, p => Math.max(p.km, p.cap || 0)), lr.capNow || 0) * 1.08], [H - m.b, m.t]).nice();
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r))).call(axisStyle);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(4).tickSize(0).tickPadding(6).tickFormat(d3.utcFormat('%-d.%m'))).call(axisStyle);
  const capPts = lr.pts.filter(p => p.cap).concat(lr.capNow ? [{ date: add(T0, 3), cap: lr.capNow }] : []);
  svg.append('path').datum(capPts).attr('d', d3.line().x(p => x(parseD(p.date))).y(p => y(p.cap)).curve(d3.curveStepAfter)).style('fill', 'none').style('stroke', 'var(--ref)').style('stroke-dasharray', '4 3');
  svg.append('g').selectAll('circle').data(lr.pts).join('circle').attr('cx', p => x(parseD(p.date))).attr('cy', p => y(p.km)).attr('r', p => p.prog ? 5 : 3.5)
    .style('fill', p => p.prog ? c.runD : 'var(--panel)').style('stroke', c.runD).style('stroke-width', 1.5);
  if (lr.capNow) svg.append('text').attr('x', W - m.r + 4).attr('y', y(lr.capNow) + 4).text(f1(lr.capNow)).style('fill', 'var(--muted)').style('font-size', '11px');
  $('l-note').innerHTML = `Najdłuższy w 30 dniach ${f1(lr.longest30)} km · limit na następny <b>${f1(lr.capNow)} km</b> · ostatni bieg progresji ${lr.lastProg ? dm(lr.lastProg.date) : '—'}` + (lr.stale ? ' · <span class="ir-warn">ponad 14 dni bez progresji</span>' : '');
}

function drawEff(acts) {
  const e = IR.eff(acts), du = IR.durab(acts), c = col();
  const decCls = v => v == null ? '' : Math.abs(v) < 5 ? 'ir-ok' : Math.abs(v) <= 8 ? 'ir-warn' : 'ir-bad';
  const rowsE = [['swim', 'Pływanie', e.swim, v => mmss(v) + '/100 m', -1, 's/100 m', 'swim'], ['bike', 'Rower', e.bike, v => f0(v) + ' W', 1, 'W', 'bike'], ['run', 'Bieg', e.run, v => mmss(v) + '/km', -1, 's/km', 'run'],
    ['bdec', 'Rower · durability', du.bike, v => `<span class="${decCls(v)}">${sgn(v, f1)}%</span>`, -1, 'pp', 'bike', true], ['rdec', 'Bieg · durability', du.run, v => `<span class="${decCls(v)}">${sgn(v, f1)}%</span>`, -1, 'pp', 'run', true]];
  $('eff-list').innerHTML = rowsE.map(([k, n]) => `<div style="display:grid;grid-template-columns:5.5rem 1fr 7rem;gap:10px;align-items:center"><span>${n}</span><div class="ir-chart" id="eff-${k}" style="min-height:40px"></div><span id="effv-${k}" style="text-align:right;font-size:.76rem"></span></div>`).join('');
  rowsE.forEach(([k, n, pts, fmt, good, unit, ck, dec]) => {
    const el = $('eff-' + k), P = pts.filter(p => p.date >= C.PRE).sort((a, b) => a.date < b.date ? -1 : 1);
    const v = $('effv-' + k);
    if (P.length < 2) { v.innerHTML = P.length === 1 ? `${fmt(P[0].v)}<br><span class="ir-mut">1 sesja</span>` : '<span class="ir-mut">za mało sesji</span>'; return; }
    const H = 40, { svg, W } = svgIn(el, H);
    const ext = d3.extent(P, p => p.v), lo = dec ? Math.min(0, ext[0]) : ext[0], hi = dec ? Math.max(10, ext[1]) : ext[1];
    const x = d3.scaleUtc([parseD(C.PRE), parseD(T0)], [4, W - 4]), y = d3.scaleLinear([lo, hi], good > 0 ? [H - 6, 6] : [6, H - 6]);
    if (dec) [5, 8].forEach(t => svg.append('line').attr('x1', 4).attr('x2', W - 4).attr('y1', y(t)).attr('y2', y(t)).style('stroke', t === 5 ? 'var(--ok)' : 'var(--bad)').style('stroke-dasharray', '2 3').style('opacity', .6));
    svg.append('path').datum(P).attr('d', d3.line().x(p => x(parseD(p.date))).y(p => y(p.v))).style('fill', 'none').style('stroke', c[ck]).style('stroke-width', 1.5).style('opacity', .5);
    svg.append('g').selectAll('circle').data(P).join('circle').attr('cx', p => x(parseD(p.date))).attr('cy', p => y(p.v)).attr('r', 2.5).style('fill', c[ck]);
    const ts = e.ts(P, C.PRE), per30 = ts ? ts.slope * 30 : null, better = per30 != null && per30 * good > 0;
    const med = IR.median(P.slice(-3).map(p => p.v));
    v.innerHTML = `${fmt(med)}<br><span class="${per30 == null ? 'ir-mut' : better ? 'ir-ok' : 'ir-warn'}">${per30 == null ? '—' : (better ? '▲ ' : '▼ ') + (dec ? f1(Math.abs(per30)) : f0(Math.abs(per30))) + ' ' + unit + '/30 d'}</span>`;
  });
}

function drawCons(acts, cal) {
  const k = IR.continuity(acts, cal, T0);
  const sinceCls = k.openGap != null && k.openGap >= 7 ? 'ir-bad' : k.openGap != null && k.openGap >= 4 ? 'ir-warn' : 'ir-ok';
  const pctCls = k.pct == null ? '' : k.pct >= 85 ? 'ir-ok' : k.pct >= 70 ? 'ir-warn' : 'ir-bad';
  const kv = [
    ['Bez przerwy ≥ 7 dni', k.since == null ? '—' : k.since + ' dni', sinceCls],
    ['Ostatnia przerwa', k.lastBreak ? `${dm(k.lastBreak.from)}–${dm(k.lastBreak.to)}` : k.first ? 'brak od ' + dm(k.first) : '—', ''],
    ['Realizacja 8 tyg.', k.pct == null ? '—' : f0(k.pct) + '%', pctCls],
    ['Sesje P/R/B', k.due ? `${k.done}/${k.due}` : '—', '']
  ];
  if (k.openGap != null && k.openGap >= 4) kv.push(['Bez treningu od', k.openGap + ' dni', sinceCls]);
  $('p-cons').innerHTML = kv.map(([a, b, c2]) => `<div><span>${a}</span><b class="${c2}">${b}</b></div>`).join('');
}
// ══════════════ PULS: cztery odpowiedzi na „jak dziś stoję” + światła na zakładkach ══════════════
const tile = (id, st, v, s) => { const el = $(id); el.dataset.st = st || ''; el.querySelector('.ir-dot').className = 'ir-dot ' + (st || ''); const b = el.querySelector('.v'); b.classList.remove('ir-skel'); b.innerHTML = v; el.querySelector('.s').textContent = s || ''; };
const light = (p, st) => { const d = document.querySelector(`#tab-${p} .ir-dot`); if (d) d.className = 'ir-dot ' + (st || ''); };
function drawPulse(days, acts, cal) {
  const wk = IR.week(cal, acts, mon(T0), T0), sess = wk.sessions.filter(s => s.date === T0), rd = IR.readiness(days, T0);
  // trening: najważniejsza sesja, która jeszcze czeka — z tą samą radą co karta Dziś
  const recentSick = [1, 2, 3].some(k => wk.sick.has(add(T0, -k))) && !wk.sick.has(T0);
  const adv = adviceFor(sess, rd, recentSick, IR.acwrRun(acts, T0), rd.night.sleep != null && rd.night.sleep < 6 ? rd.night.sleep : null);
  const open = sess.filter(s => s.e && s.status === 'today' && !s.swappedTo && !s.repaid), done = sess.filter(s => s.status === 'done');
  const main = open.filter(s => s.disc !== 'str').sort((a, b) => (b.e.tss || 0) - (a.e.tss || 0))[0] || open[0];
  tile('p-train', main ? adv.cls : done.length ? 'ok' : '',
    main ? escapeHtml(main.base) : done.length ? 'Zrobione' : wk.sick.has(T0) ? 'Choroba' : 'Wolne',
    main ? [hm(main.e.secs), main.e.tss ? f0(main.e.tss) + ' TSS' : '', open.length > 1 ? `+${open.length - 1} w planie` : '', done.length ? `${done.length} zrobione` : ''].filter(Boolean).join(' · ') : done.length ? done.map(s => s.base).join(' · ') : C.OFF.has(T0) ? 'podróż / dzień wolny' : 'bez treningu w planie');
  // jedzenie: ile zostało do celu dnia
  const P = IR.intakePlan(days, acts, cal, T0), row = days.find(r => r.date === T0) || {}, eaten = row.kcal || 0, left = P.I - eaten;
  tile('p-food', !eaten ? '' : left < -150 ? 'warn' : Math.abs(left) <= 150 ? 'ok' : '',
    eaten ? (left >= 0 ? f0(left) + '<small>kcal zostało</small>' : f0(-left) + '<small>kcal ponad cel</small>') : f0(P.I) + '<small>kcal na dziś</small>',
    eaten ? `zjedzone ${f0(eaten)} z ${f0(P.I)}` : 'brak wpisu jedzenia');
  // regeneracja: ile sygnałów poza normą
  const rSt = rd.bad >= 2 ? 'bad' : rd.bad >= 1 || rd.warn >= 1 ? 'warn' : ['hrv', 'rhr', 'sleep'].every(k => rd.st[k] === 'na') ? '' : 'ok';
  const pick = (a, b) => a != null ? a : b;
  tile('p-ready', rSt, rSt === 'bad' ? 'Słaba' : rd.bad >= 1 || rd.warn >= 2 ? 'Obniżona' : rd.warn === 1 ? 'Uważnie' : rSt ? 'Dobra' : '—',
    [pick(rd.night.hrv, rd.hrv7) != null ? 'HRV ' + f0(pick(rd.night.hrv, rd.hrv7)) : '', pick(rd.night.rhr, rd.rhr7) != null ? 'tętno ' + f0(pick(rd.night.rhr, rd.rhr7)) : '', pick(rd.night.sleep, rd.sl7) != null ? 'sen ' + f1(pick(rd.night.sleep, rd.sl7)) + ' h' : ''].filter(Boolean).join(' · ') || 'brak pomiarów');
  // waga: trend względem ścieżki do celu
  const wm = IR.weightModel(days, T0), F = wm ? IR.forecast(days, acts, cal, T0, wm) : null, ahead = wm ? wm.now - wm.pathNow : null;
  const wSt = ahead == null ? '' : ahead <= 0.2 ? 'ok' : ahead <= 0.8 ? 'warn' : 'bad';
  tile('p-weight', wSt, wm ? f1(wm.now) + '<small>kg</small>' : '—',
    wm ? (ahead <= 0 ? `${f1(-ahead)} kg przed ścieżką` : `${f1(ahead)} kg za ścieżką`) + (F ? ` · prognoza ${f1(F.mid)}` : '') : 'brak ważeń');
  // światła zakładek
  const fitNow = [...days].reverse().find(r => r.ctl != null && r.atl != null), tsb = fitNow ? fitNow.ctl - fitNow.atl : null, acwr = IR.acwrRun(acts, T0);
  light('dzis', main ? adv.cls : '');
  light('waga', wSt);
  light('tydzien', wk.swimWarn || ['swim', 'bike', 'run'].some(k => wk.disc[k].debtT > 300) ? 'warn' : 'ok');
  light('sezon', (tsb != null && tsb < -30) || (acwr != null && acwr > 1.5) ? 'bad' : acwr != null && acwr > 1.3 ? 'warn' : 'ok');
}

// ══════════════ DROGA: dzień jako trasa — każdy przystanek to jedno pytanie, jedno zdanie i jeden rysunek ══════════════
const isRoad = () => R.dataset.ui === 'droga';
const home = () => isRoad() ? 'droga' : 'dzis';
const plDni = n => Math.abs(n) === 1 ? 'dzień' : 'dni';
const plTyg = n => { n = Math.abs(n); return n === 1 ? 'tydzień' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'tygodnie' : 'tygodni'; };
const longDate = d => new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(parseD(d));
const stop = (id, st, h, s) => { const el = $(id); el.dataset.st = st || ''; const hh = el.querySelector('.rd-h'); hh.innerHTML = h; hh.classList.toggle('long', hh.textContent.length > 16); el.querySelector('.rd-s').innerHTML = s || ''; };
// mały wykres-iskra: seria [{i, v}], opcjonalna linia odniesienia
function spark(el, pts, base, n) {
  el.innerHTML = ''; if (pts.length < 2) return;
  const W = 160, H = 34, svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('preserveAspectRatio', 'none');
  const x = d3.scaleLinear([0, n - 1], [2, W - 4]), ext = d3.extent(pts, p => p.v), pad = (ext[1] - ext[0]) * 0.2 || 1;
  const y = d3.scaleLinear([Math.min(ext[0], base != null ? base : ext[0]) - pad, Math.max(ext[1], base != null ? base : ext[1]) + pad], [H - 3, 3]);
  if (base != null) svg.append('line').attr('x1', 0).attr('x2', W).attr('y1', y(base)).attr('y2', y(base)).style('stroke', 'var(--ref)').style('stroke-dasharray', '2 3').attr('vector-effect', 'non-scaling-stroke');
  svg.append('path').datum(pts).attr('d', d3.line().x(p => x(p.i)).y(p => y(p.v))).style('fill', 'none').style('stroke', 'var(--fg)').style('stroke-width', 1.8).style('stroke-linejoin', 'round').attr('vector-effect', 'non-scaling-stroke');
  const last = pts[pts.length - 1];
  svg.append('circle').attr('cx', x(last.i)).attr('cy', y(last.v)).attr('r', 3).style('fill', 'var(--paint)');
}
const vital = (cls, k, v, sub) => `<div class="rd-vit ${cls || ''}"><span>${k}</span><b>${v}</b><em>${sub || ''}</em><div class="sp"></div></div>`;

// pas sezonu: od pierwszego dnia sezonu do startu, przejechane grubą farbą, punkty z konfiguracji jako słupki
function seasonRoad() {
  const el = $('rd-season'), W = el.clientWidth || 600, H = 86, narrow = W < 560;
  el.innerHTML = '';
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Oś sezonu od początku do startu');
  const a = C.SEASON, b = C.RACE.date, x = d3.scaleUtc([parseD(a), parseD(b)], [6, W - 22]).clamp(true), yR = 30;
  svg.append('line').attr('x1', x.range()[0]).attr('x2', x.range()[1]).attr('y1', yR).attr('y2', yR).style('stroke', 'var(--axis)').style('stroke-width', 5).style('stroke-dasharray', '14 12');
  const xt = x(parseD(T0));
  svg.append('line').attr('x1', x.range()[0]).attr('x2', xt).attr('y1', yR).attr('y2', yR).style('stroke', 'var(--paint)').style('stroke-width', 9);
  // meta: flaga w szachownicę
  const fx = x.range()[1]; [0, 1, 2].forEach(i => [0, 1, 2].forEach(j => svg.append('rect').attr('x', fx + i * 6).attr('y', yR - 9 + j * 6).attr('width', 6).attr('height', 6).style('fill', (i + j) % 2 ? 'var(--bg)' : 'var(--fg)').style('stroke', 'var(--fg)').style('stroke-width', .6)));
  // punkty na trasie; podpisy tylko tam, gdzie się mieszczą
  let lastEnd = -1e9;
  const lbl = (xx, t, strong) => { const w = t.length * 6.4 + 10; let x0 = Math.max(0, Math.min(W - w, xx - w / 2)); if (x0 < lastEnd) return false; lastEnd = x0 + w;
    svg.append('text').attr('x', x0 + w / 2).attr('y', H - 22).attr('text-anchor', 'middle').text(t).style('font-family', 'var(--mono)').style('font-size', '10.5px').style('letter-spacing', '.06em').style('text-transform', 'uppercase').style('fill', strong ? 'var(--fg)' : 'var(--muted)'); return true; };
  svg.append('circle').attr('cx', xt).attr('cy', yR).attr('r', 9).style('fill', 'var(--bg)').style('stroke', 'var(--fg)').style('stroke-width', 4);
  lbl(xt, 'dziś ' + dm(T0), true);
  C.MARKS.filter(k => k.from > T0 && k.from < b && (k.kind === 'goal' || k.kind === 'race')).slice(0, narrow ? 2 : 6).forEach(k => {
    const xx = x(parseD(k.from));
    svg.append('line').attr('x1', xx).attr('x2', xx).attr('y1', yR - 12).attr('y2', yR + 12).style('stroke', 'var(--fg)').style('stroke-width', 2);
    if (k.label) lbl(xx, k.label + ' ' + dm(k.from));
  });
  const second = (t, xx, anchor) => svg.append('text').attr('x', xx).attr('y', H - 6).attr('text-anchor', anchor).text(t).style('font-family', 'var(--mono)').style('font-size', '10.5px').style('letter-spacing', '.06em').style('text-transform', 'uppercase').style('fill', 'var(--muted)');
  second('start sezonu ' + dm(a), 0, 'start'); second('meta ' + dm(b), W, 'end');
}

function drawTrasa(days, acts, cal) {
  const c = col(), M = mon(T0), wk = IR.week(cal, acts, M, T0), sess = wk.sessions.filter(s => s.date === T0), rd = IR.readiness(days, T0);
  const left = diff(T0, C.RACE.date), total = Math.max(1, diff(C.SEASON, C.RACE.date)), gone = Math.max(0, Math.min(total, diff(C.SEASON, T0)));
  // ── hero ──
  $('rd-date').textContent = longDate(T0) + (C.DEMO ? ' · demo' : '');
  $('rd-days').textContent = left > 0 ? left : left === 0 ? 'Dziś' : 'Meta';
  $('rd-to').textContent = left > 0 ? plDni(left) + ' do startu' : left === 0 ? 'jest start' : 'za tobą';
  seasonRoad();

  // ── 01 trening ──
  const recentSick = [1, 2, 3].some(k => wk.sick.has(add(T0, -k))) && !wk.sick.has(T0);
  const adv = adviceFor(sess, rd, recentSick, IR.acwrRun(acts, T0), rd.night.sleep != null && rd.night.sleep < 6 ? rd.night.sleep : null);
  const open = sess.filter(s => s.e && s.status === 'today' && !s.swappedTo && !s.repaid), done = sess.filter(s => s.status === 'done');
  const main = open.filter(s => s.disc !== 'str').sort((a, b) => (b.e.tss || 0) - (a.e.tss || 0))[0] || open[0];
  const tSt = main ? adv.cls : done.length ? 'ok' : '';
  stop('rs-train', tSt, main ? escapeHtml(main.base) : done.length ? 'Zrobione' : wk.sick.has(T0) ? 'Choroba' : 'Wolne', escapeHtml(adv.t));
  const sesRow = (s, when) => { const isDone = s.status === 'done', src = isDone ? s.a : s.e || {};
    const sub = [when, hm(src.secs), isDone && s.a.dist ? (s.disc === 'swim' ? f0(s.a.dist) + ' m' : f1(s.a.dist / 1000) + ' km') : '', src.tss ? f0(src.tss) + ' TSS' : ''].filter(Boolean).join(' · ');
    return `<div class="rd-ses ${isDone ? 'done' : s.status === 'today' || s.status === 'planned' ? 'open' : 'gone'}"><i style="background:${(isDone ? c[s.disc + 'D'] : c[s.disc]) || 'var(--muted)'}"></i><div><b>${escapeHtml(s.base || s.name || '')}</b><span>${sub}</span></div><em>${isDone ? (s.sc ? s.sc.pct + '%' : '✓') : ''}</em></div>`; };
  const todayRows = sess.filter(s => !s.swappedTo && !s.repaid);
  let rowsT = todayRows.map(s => sesRow(s, ''));
  if (!open.length) { // nic nie czeka: pokaż, co stoi następne na trasie
    const nextWk = IR.week(cal, acts, add(M, 7), T0);
    const nx = [...wk.sessions, ...nextWk.sessions].filter(s => s.e && s.status === 'planned' && s.date > T0 && !s.swappedTo && !s.repaid).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    if (nx) rowsT.push(sesRow(nx, diff(T0, nx.date) === 1 ? 'jutro' : WDL[IR.dow(nx.date)] + ' ' + dm(nx.date)));
  }
  $('rx-train').innerHTML = rowsT.join('') || '<p class="ir-note">Brak sesji w planie.</p>';

  // ── 02 bufet ──
  const P = IR.intakePlan(days, acts, cal, T0), row0 = days.find(r => r.date === T0) || {}, row = calc && calc.d === T0 ? Object.assign({}, row0, calc.v) : row0;
  const eaten = row.kcal || 0, kLeft = P.I - eaten;
  const fSt = !eaten ? '' : kLeft < -150 ? 'warn' : Math.abs(kLeft) <= 150 ? 'ok' : '';
  const tP = C.PROT, tF = C.FAT, tC = Math.max(0, (P.I - tP * 4 - tF * 9) / 4), prot = row.protein || 0;
  stop('rs-food', fSt, eaten ? (kLeft >= 0 ? f0(kLeft) + '<small>kcal zostało</small>' : '+' + f0(-kLeft) + '<small>kcal ponad cel</small>') : f0(P.I) + '<small>kcal na dziś</small>',
    eaten ? `Zjedzone <b>${f0(eaten)}</b> z ${f0(P.I)} kcal. Białko ${f0(prot)} z ${f0(tP)} g${prot >= tP - 5 ? ' — komplet.' : ` — brakuje <b>${f0(tP - prot)} g</b>.`} Wydatek dnia ≈ ${f0(P.E)} kcal.`
          : `Jeszcze nic nie wpisane. Cel wynika z wydatku ≈ ${f0(P.E)} kcal i planowanego deficytu ${f0(P.E - P.I)} kcal; białka ${f0(tP)} g.`);
  const mac = [['Węgle', row.carbs || 0, tC, 4, 'var(--carb)'], ['Białko', prot, tP, 4, 'var(--fg)'], ['Tłuszcz', row.fat || 0, tF, 9, 'var(--fatc)']];
  const scale = Math.max(P.I, eaten) * 1.06 || 1, macK = sum(mac.map(m => m[1] * m[3]));
  $('rx-fuel').innerHTML = `<div class="rd-tank" role="img" aria-label="Zjedzone ${f0(eaten)} z ${f0(P.I)} kcal">` +
    (macK > 0 ? mac.map(m => `<i style="width:${m[1] * m[3] / scale * 100}%;background:${m[4]}"></i>`).join('') : eaten ? `<i style="width:${eaten / scale * 100}%;background:var(--muted)"></i>` : '') +
    `<u style="left:${P.I / scale * 100}%"></u></div><div class="rd-mac">` + mac.map(m => `<span><i style="background:${m[4]}"></i>${m[0]}<b>${f0(m[1])}</b>/ ${f0(m[2])} g</span>`).join('') + '</div>';

  // ── 03 serwis ──
  const rSt = rd.bad >= 2 ? 'bad' : rd.bad >= 1 || rd.warn >= 1 ? 'warn' : ['hrv', 'rhr', 'sleep'].every(k => rd.st[k] === 'na') ? '' : 'ok';
  const SIG = [['hrv', 'HRV', r => r.hrv, v => f0(v) + '<small>ms</small>', rd.hrv7, rd.st.hrvBase, v => f0(v) + ' ms'],
    ['rhr', 'Tętno spocz.', r => r.rhr, v => f0(v) + '<small>bpm</small>', rd.rhr7, rd.st.rhrBase, v => f0(v) + ' bpm'],
    ['sleep', 'Sen', r => r.sleep_s ? r.sleep_s / 3600 : null, v => f1(v) + '<small>h</small>', rd.sl7, 7, v => f1(v) + ' h']];
  const off = SIG.filter(s => rd.st[s[0]] === 'warn' || rd.st[s[0]] === 'bad').map(s => s[1].toLowerCase());
  stop('rs-ready', rSt, rSt === 'bad' ? 'Słaba' : rd.bad >= 1 || rd.warn >= 2 ? 'Obniżona' : rd.warn === 1 ? 'Uważnie' : rSt ? 'Dobra' : 'Brak danych',
    !rSt ? 'Brak pomiarów HRV, tętna i snu z ostatnich 7 dni.' : (off.length ? `Poza normą: <b>${off.join(', ')}</b>.` : 'Wszystkie trzy sygnały w normie.') + ' Liczą się średnie z 7 dni wobec bazy z 40 dni' + (rd.night.sleep != null && rd.night.sleep < 6 ? `; ostatnia noc była krótka (<b>${f1(rd.night.sleep)} h</b>).` : '.'));
  $('rx-ready').innerHTML = SIG.map(([k, n, get, fmt, v7, base, plain]) => { const v = get(row0); return vital(rd.st[k] === 'na' ? '' : rd.st[k], n, v != null ? fmt(v) : v7 != null ? fmt(v7) : '—', v7 != null ? `śr. 7 dni ${plain(v7)}${base != null && k !== 'sleep' ? ' · baza ' + plain(base) : ''}` : 'brak pomiarów'); }).join('');
  SIG.forEach(([k, n, get, fmt, v7, base], i) => { const pts = []; for (let j = 13; j >= 0; j--) { const r = days.find(q => q.date === add(T0, -j)), v = r ? get(r) : null; if (v != null) pts.push({ i: 13 - j, v }); } spark($('rx-ready').children[i].querySelector('.sp'), pts, base, 14); });

  // ── 04 waga ──
  const wm = IR.weightModel(days, T0); let wSt = '';
  if (wm) {
    wm.F = IR.forecast(days, acts, cal, T0, wm);
    const ahead = wm.now - wm.pathNow, F = wm.F, goalOpen = T0 <= C.GOAL.date;
    wSt = ahead <= 0.2 ? 'ok' : ahead <= 0.8 ? 'warn' : 'bad';
    stop('rs-weight', wSt, f1(wm.now) + '<small>kg</small>',
      (ahead <= 0 ? `<b>${f1(-ahead)} kg przed ścieżką</b>` : `<b>${f1(ahead)} kg za ścieżką</b>`) + ` do ${fkg(C.GOAL.kg)} kg.` +
      (wm.rate != null ? ` Tempo ${f2(wm.rate)} kg/tydz przy potrzebnych ${f2(wm.need)}.` : ` Za mało ważeń na tempo (${wm.nW28}/6 w 28 dni).`) +
      (F && goalOpen ? ` Prognoza na ${dm(C.GOAL.date)}: <b>${f1(F.mid)} kg</b> (${f1(F.lo)}–${f1(F.hi)}).` : ''));
    const from = add(T0, -56) > add(C.W_START.date, -3) ? add(T0, -56) : add(C.W_START.date, -3);
    safe(() => weightChart($('rx-weight'), wm, 210, from));
  } else { stop('rs-weight', '', '—', 'Brak ważeń — pierwszy pomiar w Intervals uruchomi trend i prognozę.'); $('rx-weight').innerHTML = ''; }

  // ── 05 tydzień ──
  const nDone = sum(ORDER.map(k => wk.disc[k].doneN)), nPlan = sum(ORDER.map(k => wk.disc[k].planN));
  const debt = ['swim', 'run', 'bike'].filter(k => wk.disc[k].debtT > 300).map(k => `${NAME[k].toLowerCase()} ${hm(wk.disc[k].debtT)}`);
  const kSt = wk.swimWarn || debt.length ? 'warn' : 'ok';
  stop('rs-week', kSt, `${nDone}<small>z ${nPlan} sesji</small>`,
    `Za tobą <b>${hm(wk.tot.doneT)}</b> z ${hm(wk.tot.planT)} i ${f0(wk.tot.doneTss)} z ${f0(wk.tot.planTss)} TSS. ` + (debt.length ? `Do odrobienia: <b>${debt.join(', ')}</b>.` : 'Bez zaległości.') + (wk.swimWarn ? ' Pływanie poniżej dwóch wejść do wody w tym tygodniu.' : ''));
  const perDay = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = add(M, i); return { d, ss: wk.sessions.filter(s => s.date === d && !s.swappedTo && !s.repaid) }; });
  const secs = s => (s.status === 'done' ? s.a.secs : s.e && s.e.secs) || 1800, maxDay = Math.max(3600, ...perDay.map(p => sum(p.ss.map(secs))));
  $('rx-week').innerHTML = perDay.map(p => `<div class="rd-day${p.d === T0 ? ' now' : ''}"><div class="z"></div>` + p.ss.map(s => { const st = s.status === 'done' ? 'done' : s.status === 'today' || s.status === 'planned' ? 'open' : 'miss';
    return `<div class="b ${st}" style="--c:${(st === 'done' ? c[s.disc + 'D'] : c[s.disc]) || 'var(--muted)'};height:${Math.max(10, Math.round(secs(s) / maxDay * 150))}px" title="${escapeHtml((s.base || s.name || '') + ' · ' + hm(secs(s)) + (st === 'done' ? ' · zrobione' : st === 'open' ? ' · w planie' : ' · nie odbyło się'))}"></div>`; }).join('') + `<div class="d">${WD[IR.dow(p.d)]}</div></div>`).join('');

  // ── 06 forma ──
  const fitRows = days.filter(r => r.date <= T0 && r.ctl != null && r.atl != null), fit = fitRows[fitRows.length - 1];
  let mSt = '';
  if (fit) {
    const s0 = fitRows.find(r => r.date >= C.SEASON) || fitRows[0], span = diff(s0.date, C.RACE.date);
    const pathNow = span > 0 ? s0.ctl + (C.CTL_GOAL - s0.ctl) * diff(s0.date, T0) / span : null;
    const w7 = fitRows.find(r => r.date === add(fit.date, -7)), ramp = w7 ? fit.ctl - w7.ctl : null, tsb = fit.ctl - fit.atl, acwr = IR.acwrRun(acts, T0);
    const zone = tsb > 5 ? 'świeży' : tsb >= -10 ? 'neutralnie' : tsb >= -30 ? 'strefa budowania' : 'przeciążenie';
    mSt = tsb < -30 || (acwr != null && acwr > 1.5) ? 'bad' : acwr != null && acwr > 1.3 ? 'warn' : 'ok';
    const gap = pathNow != null ? fit.ctl - pathNow : null;
    stop('rs-form', mSt, `${f0(fit.ctl)}<small>CTL · cel ${C.CTL_GOAL}</small>`,
      (gap == null ? '' : gap >= -1 ? `<b>Na ścieżce</b> do ${C.CTL_GOAL} na start (${sgn(gap, f0)} pkt).` : `<b>${f0(-gap)} pkt pod ścieżką</b> do ${C.CTL_GOAL} na start.`) +
      ` Bilans świeżości ${sgn(tsb, f0)} — ${zone}.` + (ramp != null ? ` W tydzień ${sgn(ramp)} pkt.` : ''));
    $('rx-form').innerHTML = vital(gap == null ? '' : gap >= -1 ? 'ok' : gap >= -6 ? 'warn' : 'bad', 'Forma (CTL)', f0(fit.ctl), pathNow != null ? 'ścieżka ' + f0(pathNow) : '') +
      vital(tsb < -30 ? 'bad' : 'ok', 'Świeżość (TSB)', sgn(tsb, f0), zone) +
      vital(acwr == null ? '' : acwr > 1.5 ? 'bad' : acwr > 1.3 ? 'warn' : 'ok', 'ACWR biegu', acwr != null ? f2(acwr) : '—', 'bezpiecznie do 1,3');
    const tail = fitRows.slice(-42), g = $('rx-form').children;
    spark(g[0].querySelector('.sp'), tail.map((r, i) => ({ i, v: r.ctl })), null, tail.length);
    spark(g[1].querySelector('.sp'), tail.map((r, i) => ({ i, v: r.ctl - r.atl })), 0, tail.length);
  } else { stop('rs-form', '', '—', 'Brak danych o obciążeniu z Intervals.'); $('rx-form').innerHTML = ''; }

  // ── meta ──
  const nextMark = C.MARKS.filter(k => k.from > T0 && k.from < C.RACE.date && k.label).sort((a, b) => a.from < b.from ? -1 : 1)[0];
  stop('rs-finish', '', escapeHtml(C.RACE.name),
    left > 0 ? `${longDate(C.RACE.date)} — za <b>${left} ${plDni(left)}</b>, czyli ${Math.round(left / 7)} ${plTyg(Math.round(left / 7))}. Za tobą ${Math.round(gone / total * 100)}% drogi.` + (nextMark ? ` Najbliższy punkt: <b>${escapeHtml(nextMark.label)}</b>, ${dm(nextMark.from)} (za ${diff(T0, nextMark.from)} ${plDni(diff(T0, nextMark.from))}).` : '')
      : left === 0 ? 'To dziś. Powodzenia na trasie.' : `Start był ${dm(C.RACE.date)}. Ustaw nowy cel w pliku prywatnym.`);

  // ── zdanie otwierające: światła na trasie ──
  const L = [['trening', tSt], ['bufet', fSt], ['serwis', rSt], ['waga', wSt], ['tydzień', kSt], ['forma', mSt]];
  const red = L.filter(x => x[1] === 'bad').map(x => x[0]), yel = L.filter(x => x[1] === 'warn').map(x => x[0]);
  $('rd-lead').innerHTML = (red.length ? `Czerwone światło: <b>${red.join(', ')}</b>. ` : '') + (yel.length ? `Żółte: <b>${yel.join(', ')}</b>. ` : '') + (!red.length && !yel.length ? '<b>Cała trasa na zielonym.</b> ' : 'Reszta na zielonym. ') +
    (main ? `Dziś przed tobą: <b>${escapeHtml(main.base)}</b>.` : done.length ? 'Trening dnia zrobiony.' : 'Dziś bez treningu.');
}
// edytor jedzenia jest jeden: na Drodze stoi przy bufecie, w szczegółach wraca na kartę Jedzenie
function placeEditor() { const ed = $('f-edit'), to = page === 'droga' ? $('rx-edit') : $('f-slot'); if (ed.parentNode !== to) to.appendChild(ed); }

// ══════════════ powłoka: podtytuł, stan danych, baner ══════════════
function drawShell(s) {
  const left = diff(T0, C.RACE.date), goalOpen = T0 <= C.GOAL.date;
  $('ir-sub').textContent = [goalOpen ? `${fkg(C.W_START.kg)} → ${fkg(C.GOAL.kg)} kg do ${dm(C.GOAL.date)}` : '', `${C.RACE.name} ${left > 0 ? 'za ' + left + ' dni' : left === 0 ? 'dziś' : dm(C.RACE.date)}`].filter(Boolean).join(' · ');
  $('p-title').textContent = 'Forma do startu · ' + C.RACE.name;
  const sync = $('ir-sync'), dot = sync.querySelector('.ir-dot'), loading = s.status === 'loading' || (s.stale && !s.message && !s.demo);
  sync.classList.toggle('busy', loading);
  dot.className = 'ir-dot ' + (s.demo ? '' : s.status === 'error' ? 'bad' : s.message ? 'warn' : loading ? '' : 'ok');
  $('ir-sync-t').textContent = s.demo ? 'demo' : s.status === 'error' ? 'brak danych' : loading ? 'wczytuję…' : (s.message ? 'dane z ' : 'Intervals · ') + (s.at ? hhmm(s.at) : '—');
  const b = $('ir-banner'), btn = (id, t) => `<button class="ir-btn" type="button" id="${id}">${t}</button>`;
  let cls = '', html = '';
  if (s.demo) html = `<span><b>Tryb demo</b> — fikcyjny sportowiec, dane przykładowe.${Store.creds().key ? '' : ' Żeby zobaczyć swoje, podaj klucz API Intervals.'}</span>` + (Store.creds().key ? btn('b-real', 'Wróć do moich danych') : btn('b-set', 'Połącz z Intervals'));
  else if (s.status === 'error') { cls = 'bad'; html = `<span><b>Nie wczytano danych.</b> ${escapeHtml(s.message)}</span><span class="ir-row">${btn('b-retry', 'Spróbuj ponownie')}${btn('b-set', 'Ustawienia')}</span>`; }
  else if (s.message) { cls = 'warn'; html = `<span>${escapeHtml(s.message)} — pokazuję dane zapisane ${s.at ? hhmm(s.at) : 'wcześniej'}.</span>${btn('b-retry', 'Spróbuj ponownie')}`; }
  else if (!C.PRIVATE) { cls = 'warn'; html = `<span><b>Przykładowe stałe.</b> Cele, FTP i tętna pochodzą z przykładu — wczytaj swój plik prywatny.</span>${btn('b-set', 'Ustawienia')}`; }
  const sigB = cls + html;
  if (b.dataset.sig !== sigB) { b.dataset.sig = sigB; b.className = 'ir-banner ' + cls; b.innerHTML = html; b.hidden = !html; }
}
$('ir-banner').addEventListener('click', e => {
  const id = e.target.id;
  if (id === 'b-set') openSettings(); else if (id === 'b-retry') Store.load(true); else if (id === 'b-real') location.replace(location.pathname + location.hash);
});
$('ir-sync').addEventListener('click', () => Store.load(true));

// ══════════════ rysowanie ══════════════
const safe = fn => { try { fn(); } catch (e) { console.error(e); } };
const DRAW = {
  droga: (days, acts, cal) => { drawFood(days, acts, cal); drawTrasa(days, acts, cal); },
  dzis: (days, acts, cal) => { drawToday(days, acts, cal); drawFood(days, acts, cal); },
  waga: (days, acts, cal) => { drawWeight(days, acts, cal); drawWeeks(days); drawBal(days, acts, cal); },
  tydzien: (days, acts, cal) => drawWeek([], acts, cal),
  sezon: (days, acts, cal) => { safe(() => drawPmc(days, cal)); safe(() => drawVol(acts, cal)); safe(() => drawLong(acts, cal)); safe(() => drawCons(acts, cal)); safe(() => drawEff(acts)); }
};
const visible = p => onePage() || page === p;
function drawPage(p) { const s = Store.state; if (s.days && s.acts && s.cal && DRAW[p] && visible(p)) safe(() => DRAW[p](s.days, s.acts, s.cal)); }
function draw() {
  const s = Store.state;
  safe(() => drawShell(s));
  if (!s.days || !s.acts || !s.cal) return;
  safe(() => drawPulse(s.days, s.acts, s.cal));
  Object.keys(DRAW).forEach(drawPage);
}

// ══════════════ nawigacja ══════════════
const tabs = [...document.querySelectorAll('.ir-tabs button')];
const mark = p => tabs.forEach(b => b.setAttribute('aria-selected', String(b.dataset.p === p)));
let spyOff = 0;
function show(p, scroll) {
  if (p === 'droga' ? !isRoad() : !PAGES.includes(p)) p = home();
  if (p === 'droga') vday = T0;
  page = p; window.IRpage = p; window.IRall = onePage(); mark(p);
  $('droga').hidden = p !== 'droga'; $('rd-back').hidden = !isRoad() || p === 'droga';
  PAGES.forEach(id => { $(id).hidden = p === 'droga' || (!onePage() && id !== p); });
  placeEditor();
  try { history.replaceState(null, '', location.pathname + location.search + (p === home() ? '' : '#' + p)); } catch (e) {}
  draw();
  window.dispatchEvent(new CustomEvent('ir-page', { detail: p }));
  if (onePage()) { if (scroll) { spyOff = Date.now() + 900; $(p).scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
  else if (scroll) window.scrollTo({ top: 0 });
}
tabs.forEach(b => b.addEventListener('click', () => show(b.dataset.p, true)));
document.querySelectorAll('.ir-pt').forEach(b => b.addEventListener('click', () => show(b.dataset.go, true)));
// Droga: przystanek → szczegóły → z powrotem w to samo miejsce trasy (działa też przycisk wstecz przeglądarki)
let roadY = 0, deep = false;
document.querySelectorAll('.rd-more').forEach(b => b.addEventListener('click', () => { roadY = scrollY; try { history.pushState(null, '', '#' + b.dataset.go); deep = true; } catch (e) {} show(b.dataset.go, true); }));
$('rd-back').addEventListener('click', () => { if (deep) history.back(); else { show('droga', false); scrollTo(0, roadY); } });
addEventListener('popstate', () => { deep = false; show(location.hash.slice(1) || home(), false); if (page === 'droga') scrollTo(0, roadY); });
// Lab: zakładka podąża za przewijaniem
const spy = new IntersectionObserver(es => {
  if (!onePage() || Date.now() < spyOff) return;
  const top = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
  if (top) { page = top.target.id; window.IRpage = page; mark(page); }
}, { rootMargin: '-15% 0px -70% 0px' });
PAGES.forEach(id => spy.observe($(id)));

$('f-in').addEventListener('input', preview);
$('f-in').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); calcNow(); } });
$('f-calc').addEventListener('click', calcNow);
$('f-save').addEventListener('click', save);
$('d-prev').addEventListener('click', () => { if (vday > add(T0, -38)) { vday = add(vday, -1); drawPage('dzis'); } });
$('d-next').addEventListener('click', () => { if (vday < add(T0, 7)) { vday = add(vday, 1); drawPage('dzis'); } });
$('w-prev').addEventListener('click', () => { if (wkM > mon(C.PRE)) { wkM = add(wkM, -7); drawPage('tydzien'); } });
$('w-next').addEventListener('click', () => { if (wkM < add(mon(T0), 21)) { wkM = add(wkM, 7); drawPage('tydzien'); } });

// ══════════════ wygląd: interfejs i motyw ══════════════
const THEME_BG = () => getComputedStyle(R).getPropertyValue('--bg').trim();
function paintPrefs() {
  document.querySelectorAll('[data-ui]:not(html)').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ui === R.dataset.ui)));
  const th = Store.pref('theme') || 'auto';
  document.querySelectorAll('#s-theme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === th)));
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = THEME_BG();
}
function setUI(ui) { if (!window.IR_BOOT.UIS.includes(ui)) return; R.dataset.ui = ui; Store.pref('ui', ui); window.IR_BOOT.apply(); paintPrefs(); show(ui === 'droga' ? 'droga' : page, false); }
document.querySelectorAll('#ir-ui button, #s-ui button').forEach(b => b.addEventListener('click', () => setUI(b.dataset.ui)));
document.querySelectorAll('#s-theme button').forEach(b => b.addEventListener('click', () => { Store.pref('theme', b.dataset.theme); window.IR_BOOT.apply(); paintPrefs(); draw(); }));

// ══════════════ ustawienia ══════════════
const dlg = $('ir-dlg');
function openSettings() {
  const c = Store.creds();
  $('s-key').value = ''; $('s-key').placeholder = c.key ? 'zapisany (•••• ' + c.key.slice(-4) + ') — wklej nowy, żeby zmienić' : 'wklej klucz API';
  $('s-ath').value = c.athlete && c.athlete !== '0' ? c.athlete : '';
  $('s-conn-st').textContent = c.key ? 'połączono' : ''; $('s-conn-st').className = 'ir-note' + (c.key ? ' ir-ok' : '');
  const p = Store.getPrivate();
  $('s-priv-st').textContent = [p.config ? 'stałe wczytane' : 'stałe: przykład', p.twin ? 'historia Bliźniaka wczytana' : ''].filter(Boolean).join(' · ');
  $('s-demo').textContent = C.DEMO && c.key ? 'Wyjdź z demo' : 'Tryb demo';
  $('s-demo').hidden = C.DEMO && !c.key;
  paintPrefs();
  if (!dlg.open) dlg.showModal();
}
$('ir-set').addEventListener('click', openSettings);
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
$('s-connect').addEventListener('click', async () => {
  const st = $('s-conn-st'), key = $('s-key').value.trim() || Store.creds().key, ath = $('s-ath').value.trim() || '0';
  if (!key) { st.textContent = 'Wklej klucz API.'; st.className = 'ir-note ir-warn'; return; }
  st.textContent = 'Sprawdzam klucz…'; st.className = 'ir-note';
  try {
    const res = await fetch(`https://intervals.icu/api/v1/athlete/${encodeURIComponent(ath)}/wellness?oldest=${T0}&newest=${T0}`, { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key), Accept: 'application/json' } });
    if (!res.ok) { st.textContent = res.status === 401 || res.status === 403 ? 'Intervals odrzucił klucz (albo ID sportowca).' : 'Intervals: błąd ' + res.status; st.className = 'ir-note ir-bad'; return; }
  } catch (e) { st.textContent = 'Brak połączenia z Intervals — klucz niezapisany.'; st.className = 'ir-note ir-bad'; return; }
  Store.setCreds(key, ath); location.replace(location.pathname + location.hash);
});
$('s-demo').addEventListener('click', () => { location.replace(location.pathname + (C.DEMO && Store.creds().key ? '' : '?demo') + location.hash); });
$('s-file').addEventListener('change', async e => {
  const st = $('s-priv-st'), f = e.target.files[0]; if (!f) return;
  try {
    const b = JSON.parse(await f.text()), out = {};
    if (b && b.config && typeof b.config === 'object' && b.config.GOAL && b.config.RACE) { out.config = {}; window.IR_CONFIG_KEYS.concat(['CAL_FROM', 'CAL_TO']).forEach(k => { if (b.config[k] !== undefined) out.config[k] = b.config[k]; }); }
    if (b && b.twin && b.twin.v && Array.isArray(b.twin.L)) out.twin = b.twin;
    if (!out.config && !out.twin) throw new Error('nie ten plik');
    Store.setPrivate(out); st.textContent = 'Wczytano — przeładowuję…'; st.className = 'ir-note ir-ok';
    setTimeout(() => location.reload(), 400);
  } catch (err) { st.textContent = 'To nie jest plik prywatny Ironroad (' + (err.message || 'błąd') + ').'; st.className = 'ir-note ir-bad'; }
  e.target.value = '';
});
$('s-export').addEventListener('click', () => {
  const p = Store.getPrivate(); if (!p.config && !p.twin) { $('s-priv-st').textContent = 'Nie ma czego eksportować — nic prywatnego nie wczytano.'; return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' })); a.download = 'ironroad-prywatne.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('s-wipe').addEventListener('click', () => { if (confirm('Usunąć z tej przeglądarki klucz API, plik prywatny, historię Bliźniaka i pamięć podręczną?')) { Store.wipe(); location.replace(location.pathname); } });

// ══════════════ start ══════════════
Store.subscribe(draw);
let rsT = null, lastW = innerWidth;
addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rsT); rsT = setTimeout(() => { draw(); window.dispatchEvent(new CustomEvent('ir-page', { detail: page })); }, 150); });
// strona otwarta przez północ przechodzi na nowy dzień; po powrocie do karty dane się odświeżają
const rollDay = () => { const t = todayLocal(); if (t !== T0) { if (vday === T0) vday = t; if (wkM === mon(T0)) wkM = mon(t); T0 = t; window.dispatchEvent(new CustomEvent('ir-day', { detail: t })); } Store.load(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) rollDay(); });
setInterval(() => { if (!document.hidden) rollDay(); }, 10 * 60 * 1000);
paintPrefs();
show(location.hash.slice(1) || home(), false);
Store.load();
if (onePage() && location.hash.length > 1) setTimeout(() => $(page).scrollIntoView({ block: 'start' }), 300);
})();
