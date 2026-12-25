#!/usr/bin/env node
// Ile przestawić siodło i kierownicę — z filmu. Model 2D z pomiaru analyze.js, a rachunek (plan.js) jest ten sam co na stronie.
//
//   node simulate.js <katalog> [--bike trainer|road|mtb]                                    decyzja z pomiaru (robi to samo analyze.js i lustro.js)
//   node simulate.js <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM           kąty dla ustawienia, które wybrał człowiek
//
// Znaki: plus = w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw; pominięte = 0. --bike road|mtb: rower z kołami, w nawiasie podaję, czym to ustawić.
//
// Model, osobny dla każdego chwytu: długości odcinków ciała z filmu, pedał na okręgu korby, kostka sztywno przy pedale, kolano i łokieć z kinematyki
// dwóch odcinków. Tułów obraca się wokół biodra za dłońmi, a łokieć zostaje ugięty jak teraz (to wybór zawodnika). Do decyzji tułów, biodro i bark do nadgarstka
// liczę przy łokciu w normie, a kolano na dole takie, jak na filmie. Kolano na dole i u góry to średnia z chwytów (siodło jest jedno), kolano nad
// pedałem tylko z klamek; tułów, biodro i bark do nadgarstka — każdy chwyt ze swoją normą i wagą.
// Lemondka ma własne podłokietniki, więc nie rusza kierownicy; na filmie samej pozycji na lemondce „kierownica” to podłokietniki. Rower czasowy (tri): siodło i
// podłokietniki ustawia tylko pozycja na lemondce, a chwyt na kierownicy bazowej nie ma normy i jest do wglądu.
//
// Wynik: <katalog>/symulacja.json i werdykt w result.json.
'use strict';
const fs = require('fs'), path = require('path');
const ENG = [path.resolve(__dirname, '../engine'), path.resolve(__dirname, '../../../../fit/js')].find(d => fs.existsSync(path.join(d, 'plan.js')));
if (!ENG) { console.error('Brak silnika (engine/ w skillu albo fit/js/ w repozytorium).'); process.exit(1); }
const F = require(path.join(ENG, 'geom.js')), FM = require(path.join(ENG, 'motion.js')), FP = require(path.join(ENG, 'plan.js'));
const LEG = ['kneeBottom', 'kneeTop', 'kops'], ARM = ['hipTop', 'torso', 'shoulderWrist'], INFO = ['shoulder', 'elbow'], NAME = Object.fromEntries(LEG.concat(ARM, INFO).map(id => [id, F.low(id)])), D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r1 = v => +v.toFixed(1);
const MAIN = ['hoods', 'flat']; // chwyt, w którym jeździ się najczęściej — z niego kolano nad pedałem i kąty „teraz → po”

// oba położenia środkowego stawu łańcucha A–?–C o odcinkach a, b (przy za dalekim C — wyprostowany)
function mid(A, C, a, b) {
  const D = F.dist(A, C) || 1e-9, d = Math.min(D, a + b - 1e-6), q = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - q * q)), u = { x: (C.x - A.x) / D, y: (C.y - A.y) / D }, m = { x: A.x + q * u.x, y: A.y + q * u.y };
  return [{ x: m.x - h * u.y, y: m.y + h * u.x }, { x: m.x + h * u.y, y: m.y - h * u.x }];
}

// Model jednego chwytu: state(x, norm) → kąty po ruchu x = [siodło w górę, do tyłu, kierownica do przodu, w górę]; null — bez klatki z pedałem na dole
// albo okręgu korby. mm, początek w suporcie, x do przodu, y w górę. e — ugięcie łokcia, gdy inne niż na filmie (przymiarka w wyniku interaktywnym: dotyk.js bierze
// treść tej funkcji i mid prosto stąd, więc wolno w nich używać tylko F, mid, clamp, D2R i r1).
function model(R, KF, i) {
  const p = R.positions[i], M = p.m, body = p.body || {}, job = KF.find(k => k.file.startsWith(`${i + 1}-`) && k.file.endsWith('-dol.png')), P = job && job.pts;
  if (!job || !job.crank || !M.kneeBottom || !['hip', 'shoulder', 'elbow', 'wrist', 'knee', 'ankle'].every(n => P[n])) return null;
  const crank = R.settings.crank, C = job.crank, k = crank / C.r, fwd = (P.bar || P.wrist).x > P.hip.x ? 1 : -1, mm = q => ({ x: (q.x - C.cx) * fwd * k, y: (C.cy - q.y) * k });
  const H0 = mm(P.hip), S0 = mm(P.shoulder), E0 = mm(P.elbow), W0 = mm(P.wrist), AC = p.ankleCircle, off = AC ? { x: (AC.cx - C.cx) * fwd * k, y: (C.cy - AC.cy) * k } : { x: -70, y: 100 }; // kostka względem osi pedału
  const thigh = body.thigh || F.dist(H0, mm(P.knee)), shank = (AC || {}).shankMm || body.shank || F.dist(mm(P.knee), mm(P.ankle));
  let Lu = body.upperArm || F.dist(S0, E0), Lf = body.forearm || F.dist(E0, W0); const el = M.elbow || {}, D0 = F.dist(S0, W0), Lt = F.dist(H0, S0), across = e => Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(e * D2R));
  if (el.v) { const s = D0 / across(el.v); Lu *= s; Lf *= s; } // zmierzony kąt łokcia przy tej odległości bark–dłoń
  const len = Math.hypot(H0.x, H0.y), seat = { x: H0.x / len, y: H0.y / len }; // suport → biodro ≈ rura podsiodłowa
  // noga przy biodrze H
  const leg = H => {
    const at = q => { const A = { x: crank * Math.sin(q * D2R) + off.x, y: crank * Math.cos(q * D2R) + off.y }, [a, b] = mid(H, A, thigh, shank), K = a.x > b.x ? a : b; return { K, flex: 180 - F.angle(H, K, A) }; };
    let top = { flex: -1 }; for (let q = 0; q < 360; q += 2) { const r = at(q); if (r.flex > top.flex) top = r; }
    return { kneeBottom: at(180).flex, kneeTop: top.flex, K: top.K, kops: at(90).K.x - crank };
  };
  // biodro wzdłuż rury, aż model da zmierzone kolano na dole
  let lo = -100, hi = 60; const along = t => ({ x: H0.x + seat.x * t, y: H0.y + seat.y * t }); for (let n = 0; n < 50; n++) { const t = (lo + hi) / 2; if (leg(along(t)).kneeBottom < M.kneeBottom.v) hi = t; else lo = t; }
  const cal = (lo + hi) / 2;
  const eN = p.kind !== 'clip' && el.v != null && el.range && el.range[0] != null && el.range[1] != null ? clamp(el.v, el.range[0], el.range[1]) : null, norm = eN != null && Math.abs(eN - el.v) >= 0.5 ? eN : null, DN = norm == null ? D0 : across(norm);
  const legs = new Map();
  const state = ([su, sb, bf, bu], dec, e) => {
    const dH = { x: seat.x * su - sb, y: seat.y * su }, key = su + ',' + sb, Hc = { x: H0.x + seat.x * cal + dH.x, y: H0.y + seat.y * cal + dH.y }; let L = legs.get(key); if (!L) legs.set(key, L = leg(Hc));
    const H = { x: H0.x + dH.x, y: H0.y + dH.y }, W = { x: W0.x + bf, y: W0.y + bu }, near = (A, a, b) => { const S = { x: S0.x + dH.x, y: S0.y + dH.y }, d = F.dist(H, A); if (!(Math.abs(a - b) < d && d < a + b)) return S; const [p, q] = mid(H, A, a, b); return F.dist(p, S) < F.dist(q, S) ? p : q; };
    let S, E; if (p.kind === 'clip') { E = { x: E0.x + bf, y: E0.y + bu }; S = near(E, Lt, Lu); } // ciężar na łokciach: z podłokietnikiem idzie łokieć i dłoń
    else { S = near(W, Lt, e != null && el.v ? across(e) : dec ? DN : D0); const [a, b] = mid(S, W, Lu, Lf); E = a.y < b.y ? a : b; } // łokieć pod linią bark–dłoń
    return { kneeBottom: L.kneeBottom, kneeTop: L.kneeTop, kops: L.kops, hipTop: F.angle({ x: Hc.x + S.x - H.x, y: Hc.y + S.y - H.y }, Hc, L.K),
      torso: Math.atan2(S.y - H.y, S.x - H.x) / D2R, shoulderWrist: F.angle(H, S, W), shoulder: F.angle(H, S, E), elbow: F.angle(S, E, W) };
  };
  return { i, name: p.name, kind: p.kind, M, state, base: state([0, 0, 0, 0]), norm, reserve: el.v != null && el.range ? F.armReserve(Lu, Lf, D0, el.range) : null, info: { thigh, shank, upperArm: Lu, forearm: Lf, ankleOffset: off, calibration: r1(cal), ankleCircle: !!AC } };
}

// o: { given: [su, sb, bf, bu] — ustawienie wybrane przez człowieka; common — decyzja wspólna filmu i odbicia; hint — podpowiedź potwierdzona w odbiciu;
//      wheels } → { …treść symulacja.json, cost(x) }
function decide(R, KF, o = {}) {
  const mods = R.positions.map((p, i) => model(R, KF, i)).filter(Boolean); if (!mods.length) throw new Error('Brak klatki z pedałem na dole, okręgu korby albo kąta kolana — nie policzę, ile przestawić.');
  // Tri: chwyty, z których jest decyzja. Do 23.12 kierownica bazowa szła normą szosy endurance, a lemondka wypadała — idealna pozycja i 8 s jazdy na kierownicy bazowej dawały
  // „siodło 30 mm do tyłu, kierownica 80 mm w górę i 75 mm do tyłu”
  const tri = (R.settings || {}).style === 'tt', aero = tri && mods.some(m => m.kind === 'clip'), rates = q => !aero || q.kind === 'clip', main = mods.filter(rates);
  const lead = main.find(m => MAIN.includes(m.kind)) || main[0], pads = tri || main.every(m => m.kind === 'clip'), W = q => (FM.POS_W[q.kind] || 5) / 5, Q = R.quality || {}, sure = (Q.crank || { rms: 1 }).rms <= F.CAM.rms;
  // Kamera: skos poszerza martwą strefę, a przy skosie ponad 30° decyzji nie ma; przechył (piony w tle) i skos wyłączają kolano nad pedałem — 1° przechyłu to 11 mm
  const cam = F.camSlack(Q.crank), lv = Q.level || null, tilted = !!(lv && lv.sure && Math.abs(lv.roll) >= 1.5);
  if (cam > 7) throw new Error(`Kamera stała za bardzo skośnie albo za wysoko (ok. ${F.N(F.camYaw(Q.crank))}°): kąty mogą się mylić o ${F.N(2 + cam)}° i więcej, więc nie podaję ruchu. Potrzebny film z kamerą prostopadle do roweru, na wysokości bioder.`);
  const terms = [], put = (m, id, now, pw) => { const q = m.M[id], mm = id === 'kops'; if (!q || q.v == null || !q.range || (mm && !F.WEIGHTS[id])) return; // kolano nad pedałem z wagą 0: siodła przód–tył nie ruszam
   
    // martwa strefa ważona chwytem: w rzadszym kąt musi wyjść dalej za normę, żeby coś ruszać (aero na klamkach dopiero 10°, dolny chwyt 3,3°)
    const db = (mm ? F.DEADBAND.mm : F.DEADBAND.deg + cam) / Math.max(0.2, pw); terms.push({ id, m, now, leg: LEG.includes(id), lead: m === lead, lo: q.range[0], hi: q.range[1], side: q.range[2] || 0, db, w: (q.w != null ? q.w : F.WEIGHTS[id]) * pw * (mm ? 0.2 : 1), pm: F.DEADBAND.deg + cam, pull: !mm, slack: mm || pw < 1 ? db : 0 }); }; // kolano nad pedałem z filmu ma dokładność 2–3 cm, więc do środka normy nie ciągnie
  for (const id of ['kneeBottom', 'kneeTop']) { let s = 0, w = 0; for (const p of R.positions.filter(rates)) if (p.m[id] && p.m[id].v != null) { s += p.m[id].v * W(p); w += W(p); } if (w) put(lead, id, s / w, 1); }
  if (sure && !tri && cam < 1 && !tilted && !Q.kopsOff && MAIN.includes(lead.kind)) put(lead, 'kops', lead.M.kops && lead.M.kops.v, 1);
  if (!tri || aero) for (const m of main) if (pads || m.kind !== 'clip') for (const id of ARM) put(m, id, m.M[id] && m.M[id].v, W(m));
  const zero = [0, 0, 0, 0], memo = new Map(), st = (m, x, dec) => { let c = memo.get(m); if (!c || c.x !== x) memo.set(m, c = { x }); const k = dec ? 'dec' : 'seen'; return c[k] || (c[k] = m.state(x, dec)); };
  const value = (t, x, seen) => t.now + st(t.m, x, !seen)[t.id] - t.m.base[t.id]; for (const t of terms) t.v0 = value(t, zero);
  const el = lead.M.elbow, full = el && el.v != null ? F.elbowFull(el.range) : null, hold = !pads && full != null && el.v >= full, kops = terms.some(t => t.id === 'kops'), arms = terms.some(t => !t.leg), lock = [false, !kops, !arms || pads, !arms]; // podłokietniki tylko w pionie: sięgu na lemondce nie mierzy żadna norma, a rachunek składał ramię pod klatkę piersiową („80 mm do tyłu”)
  const S = FP.solve({ terms, value, lock, hold, reach: pads ? null : lead.reserve, force: o.given || o.common || null, confirmed: o.hint || null, noHint: { saddle: !!o.given, bar: !!o.given } }), x = S.move, end = S.hint ? x.map((v, j) => v + S.hint[j]) : null;
  const mv = v => ({ su: v[0], sb: v[1], bf: v[2], bu: v[3] }), move = mv(x), wheels = !!o.wheels && !pads;
  // kąty chwytu po ruchu: jak na filmie (seen) albo do decyzji; lemondka obok zwykłej kierownicy zostaje na swoim miejscu względem suportu
  const at = (v, dec) => Object.fromEntries(mods.map(m => { const u = (m.kind === 'clip') !== pads ? [v[0], v[1], 0, 0] : v, q = m.state(u, dec); return [m.name, Object.fromEntries(LEG.concat(ARM, INFO).filter(id => m.M[id] && m.M[id].v != null).map(id => [id, r1(m.M[id].v + (FP.RESP[id] || 1) * (q[id] - m.base[id]))]))]; }));
  // zapowiedź kąta po zmianie: w jeździe kolano zmienia się tylko o część tego, co wychodzi z geometrii (plan.js, RESP)
  const rsp = (id, from, to) => from + (FP.RESP[id] || 1) * (to - from);
  const mean = (v, dec) => Object.fromEntries(terms.filter(t => t.leg).map(t => [t.id, r1(rsp(t.id, value(t, zero, !dec), value(t, v, !dec)))])), gains = part => (S.gains[part] || []).map(g => Object.assign({}, g, { now: r1(g.now), after: r1(rsp(g.id, g.now, g.after)) })), elbowTip = !pads && full != null && el.v >= full && x[2] > -5;
  const P = { move, elbowTip, armsLock: S.armsLock }, bar = pads ? 'Podłokietniki' : 'Kierownica', words = part => FP.say(part, move, wheels && part === 'bar');
  // 2–4° poza normą to granica: między dniami ten sam człowiek ma kolano o 2–3° inne, a pewna jest dopiero zmiana o 6–8° (Holliday 2019, McCallister i Russell 2025)
  const kt = terms.find(t => t.id === 'kneeBottom'), over = kt ? Math.max(kt.lo - kt.now, kt.now - kt.hi) : 0, border = !o.given && move.su && over <= kt.db + 2 ? { over: r1(over) } : null;
  // To samo dla kierownicy (decyzja właściciela, 24.12.2026): tułów, biodro i bark do nadgarstka też różnią się między filmami o 2–3°. Na zdjęciach kierownica wtedy stoi (geom.js: near), a tu ruch jest, ale czeka na drugi film
  const seat = [x[0], x[1], 0, 0], wide = terms.filter(t => !t.leg && t.far(value(t, seat))), past = t => { const v = Math.round(value(t, seat)); return Math.max(t.lo != null ? t.lo - v : 0, t.hi != null ? v - t.hi : 0); };
  const edge = wide.filter(t => past(t) <= t.db + 2), stuck = t => t.raw(value(t, seat)) - t.raw(value(t, x)) < 1; // stuck — kąt dalej za normą, którego ten ruch i tak nie poprawia (bark do nadgarstka przy prawie prostych rękach)
  const borderBar = !o.given && (move.bf || move.bu) && edge.length && wide.every(t => edge.includes(t) || stuck(t)) ? edge.map(t => ({ id: t.id, position: t.m.name, value: Math.round(value(t, seat)), range: [t.lo, t.hi] })) : null;
  const plus = part => gains(part).length && S.hint ? FP.say(part, mv(S.hint), wheels && part === 'bar') : '';
  return {
    verdict: [Object.assign({ key: 'saddle', label: 'Siodło', text: words('saddle') || 'zostaw', mm: move.su, back: move.sb }, plus('saddle') ? { plus: plus('saddle') } : {}),
      Object.assign({ key: 'bar', label: bar, text: tri && !aero ? 'bez oceny — na filmie nie ma pozycji na lemondce' : (words('bar') || 'zostaw') + FP.elbows(P, wheels), dx: move.bf, dy: move.bu }, plus('bar') ? { plus: plus('bar') } : {})],
    move, given: !!o.given, common: !!o.common, wheels, pads, noAero: tri && !aero, elbowTip, armsLock: S.armsLock, reach: S.atReach && !o.given ? r1(lead.reserve) : null, atLimit: S.atLimit, border, borderBar, lead: lead.name,
    mean: { now: mean(zero), after: mean(x), end: end ? mean(end) : null, geo: Object.fromEntries(terms.filter(t => t.leg).map(t => [t.id, r1(value(t, x, true))])) }, // noga: średnia z chwytów — z niej decyzja o siodle
    now: at(zero), after: at(x), end: end ? at(end) : null, // kąty w każdym chwycie: teraz, po decyzji, po decyzji i podpowiedzi — tak, jak byłoby je widać na filmie
    norm: Object.fromEntries(mods.filter(m => m.norm != null).map(m => { const a = m.state(zero, true), b = m.state(x, true), q = s => Object.fromEntries(['torso', 'hipTop', 'shoulderWrist'].filter(id => m.M[id]).map(id => [id, r1(m.M[id].v + s[id] - m.base[id])])); return [m.name, { elbow: m.norm, now: q(a), after: q(b) }]; })), // łokieć poza normą: wartości do decyzji
    camera: cam || tilted ? { yaw: Math.round(F.camYaw(Q.crank)), deg: r1(F.DEADBAND.deg + cam), roll: tilted ? lv.roll : null } : null, level: lv && lv.sure ? 'ok' : null, // przód–tył bez sprawdzonego poziomu: uwaga w raporcie
    hint: S.hint ? { move: mv(S.hint), saddle: gains('saddle'), bar: gains('bar') } : null,
    out: S.out.map(t => ({ id: t.id, position: t.leg ? null : t.m.name, value: r1(rsp(t.id, value(t, zero), value(t, x))), range: [t.lo, t.hi] })), // ta sama zapowiedź co w „po zmianie” (RESP), nie sama geometria
    penaltyNow: +S.penaltyNow.toFixed(2), penalty: +S.penalty.toFixed(2),
    per10: Object.fromEntries([['siodło 10 mm w górę', [10, 0, 0, 0]], ['siodło 10 mm do tyłu', [0, 10, 0, 0]], [`${bar.toLowerCase()} 10 mm do przodu`, [0, 0, 10, 0]], [`${bar.toLowerCase()} 10 mm w górę`, [0, 0, 0, 10]]].filter((_, j) => j < 2 || !tri || aero).map(([t, v]) => { const q = lead.state(v), by = id => (FP.RESP[id] || 1) * (q[id] - lead.base[id]); return [t, Object.fromEntries(Object.keys(NAME).filter(id => Math.abs(by(id)) >= 0.3).map(id => [id, r1(by(id))]))]; })),
    model: Object.assign({ position: lead.name }, lead.info), cost: S.cost, list: [x, S.hint || zero],
  };
}
const un = id => id === 'kops' ? ' mm' : '°', num = (v, id) => F.N(v) + un(id), range = r => r[0] == null ? `do ${F.N(r[1])}` : r[1] == null ? `od ${F.N(r[0])}` : `${F.N(r[0])}…${F.N(r[1])}`;
const gain = g => g.map(q => `${NAME[q.id]} ${F.N(q.now)} → ${F.N(q.after)}° (środek normy ${String(q.mid).replace('.', ',')}°)`).join(', ');

// Decyzja słowami — do przeczytania przed odpowiedzią
function report(R, S) {
  const [s, b] = S.verdict, T = [S.given ? 'USTAWIENIE PODANE:' : `DECYZJA${S.common ? ' WSPÓLNA (film i odbicie stoją na granicy opłacalności — biorę to, co potwierdzają oba)' : ''}:`, `  ${s.label}: ${s.text}`, `  ${b.label}: ${b.text}`], moved = Object.values(S.move).some(Boolean);
  if (S.hint) for (const [part, v] of [['saddle', s], ['bar', b]]) if (v.plus) T.push(`  Można lepiej (nie trzeba): ${v.label.toLowerCase()} ${v.plus} — ${gain(S.hint[part])}`);
  if (moved) T.push('  Przestaw wszystko naraz, nagraj nowy film i dokoryguj mniejszymi krokami.', '  Po zmianie: noga ' + Object.entries(S.mean.after).map(([id, v]) => `${NAME[id]} ${F.N(S.mean.now[id])} → ${num(v, id)}`).join(', ') + '; ' + Object.entries(S.after).map(([n, q]) => `${n}: ` + ARM.filter(id => q[id] != null).map(id => `${NAME[id]} ${F.N(S.now[n][id])} → ${num(q[id], id)}`).join(', ')).join('; ') + '.');
  if (S.border) T.push(`  NA GRANICY: kolano na dole jest tylko ${F.N(S.border.over, 1)}° poza normą, a u tej samej osoby między dniami różni się o 2–3°. Zanim ktoś ruszy siodło, poproś o drugi film; ruch ma sens, gdy średnia z dwóch nadal wystaje ponad 2°. Powiedz to w odpowiedzi.`);
  if (S.borderBar) T.push(`  NA GRANICY: ${b.label.toLowerCase()} ${S.pads ? 'ruszają' : 'rusza'} tylko ${S.borderBar.map(q => `${NAME[q.id]} (${q.position}) ${F.N(q.value)}° przy normie ${range(q.range)}`).join(' i ')}, a między filmami te kąty różnią się o 2–3°. Zanim ktoś ${S.pads ? 'je' : 'ją'} ruszy, poproś o drugi film; ruch ma sens, gdy średnia z dwóch nadal wystaje ponad 2°. Powiedz to w odpowiedzi.`);
  if (S.move.su && !S.given) T.push('  Siodło jest policzone na środek normy, a w jeździe kolano oddaje średnio ok. 65% tego, co wychodzi z geometrii (10 mm to ok. 3°; resztę przejmują stopa i miednica), więc kąt „po zmianie” może nie dojść do środka. To nie powód, żeby dodawać milimetry.');
  if (S.out.length) T.push('  Zostaje poza normą: ' + S.out.map(q => `${NAME[q.id]}${q.position ? ` (${q.position})` : ''} ${num(q.value, q.id)} [${range(q.range)}]`).join('; ') + '.' + (S.out.some(q => q.id === 'kneeTop') ? ' Kolano u góry jest tylko do wglądu: siodło prawie go nie zmienia (ok. 1,5° na 10 mm).' : ''));
  for (const p of R.positions || []) { const q = p.m.torso; if (q && q.range && q.range[2] < 0 && Math.round(q.v) < q.range[0]) T.push(`  ${p.name}: tułów ${F.N(q.v)}° to nisko (norma ${range(q.range)}°). Podłokietniki zostają, o ile biodro się mieści, ale poproś o próbę: dwa razy 10 minut z tym samym tętnem, raz tak, raz z podłokietnikami 50 mm wyżej. Nisko ma sens przy stracie mocy poniżej 3%, swobodnym oddechu i bez bólu karku.`); }
  if (S.camera && S.camera.deg > 3) T.push(`  Tor stopy jest spłaszczony: kamera stała skośnie (ok. ${F.N(S.camera.yaw)}°) albo stopę widać niedokładnie. Kąty mają dokładność ±${F.N(S.camera.deg)}° zamiast ±2°, więc ruszam tylko to, co wychodzi dalej. Powiedz to w odpowiedzi.`);
  if (S.camera && S.camera.roll != null) T.push(`  Kamera była przechylona o ok. ${F.N(Math.abs(S.camera.roll), 1)}°: tułów jest przekłamany o tyle samo, więc kierownicę podaj dopiero z wyrównanego filmu (polecenie w UWAGACH). Kolana nad pedałem nie liczę.`);
  if (S.atLimit.some(Boolean)) T.push(`  Uwaga: rachunek doszedł do granicy modelu (${FP.PLAN.lim.join(' / ')} mm) — to „ile się da”, a nie dokładna liczba. Obejrzyj klatki, zanim to podasz.`);
  for (const [n, q] of Object.entries(S.norm)) T.push(`  ${n}: łokieć poza normą, więc do decyzji liczę przy ${F.N(q.elbow)}°: ` + Object.entries(q.now).map(([id, v]) => `${NAME[id]} ${num(v, id)} (na filmie ${num(S.now[n][id], id)})`).join(', ') + '. Ugięcie rąk to wybór zawodnika.');
  if (S.reach != null) T.push(`  Dalej do przodu kierownicy nie przesuwam: ręce mają ok. ${F.N(S.reach)} mm zapasu, zanim łokcie będą prawie proste.`);
  if (S.armsLock) T.push(`  Bark do nadgarstka ${F.N(S.armsLock.value)}° zostaje pod normą ${range(S.armsLock.range)}: ręce są prawie proste, więc dalej kierownicy nie przesuwam, a niżej prawie nie zmienia tego kąta.`);
  T.push('  Wpływ ruchu o 10 mm: ' + Object.entries(S.per10).map(([t, q]) => `${t} — ${Object.entries(q).map(([id, v]) => `${NAME[id]} ${v > 0 ? '+' : ''}${F.N(v, 1)}`).join(', ') || 'prawie nic'}`).join('; ') + '.');
  return T.join('\n');
}
const load = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
// zapis: symulacja.json i werdykt w result.json (stąd bierze go historia)
function save(dir, R, S) { const { cost, list, ...J } = S; fs.writeFileSync(path.join(dir, 'symulacja.json'), JSON.stringify(J, null, 1)); R.verdict = S.verdict; fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(R, null, 1)); return S; }
module.exports = { decide, report, save, load, NAME, model, mid };

if (require.main === module) {
  const a = process.argv.slice(2), opt = {}, pos = [], die = t => { console.error(t); process.exit(2); }, KNOWN = ['saddle-h', 'saddle-x', 'bar-h', 'bar-x', 'bike'];
  for (let i = 0; i < a.length; i++) if (!a[i].startsWith('--')) pos.push(a[i]); else if (KNOWN.includes(a[i].slice(2)) && i + 1 < a.length) opt[a[i].slice(2)] = a[++i]; else die(`Nieznana opcja albo brak wartości: ${a[i]}`);
  if (pos.length !== 1) die('Użycie: node simulate.js <katalog z analyze.js> [--saddle-h MM --saddle-x MM --bar-h MM --bar-x MM] [--bike trainer|road|mtb]');
  const mm = k => { const v = opt[k] == null ? 0 : parseFloat(String(opt[k]).replace(',', '.')); if (v !== v) die(`--${k}: podaj liczbę milimetrów`); return v || 0; }, own = KNOWN.slice(0, 4).some(k => opt[k] != null);
  if (!fs.existsSync(path.join(pos[0], 'result.json'))) die(`Brak result.json w ${path.resolve(pos[0])} — najpierw: node analyze.js <film> --out ${pos[0]}`);
  const R = load(pos[0], 'result.json'), C = (() => { try { return load(pos[0], 'lustro.json'); } catch (e) { return null; } })(); // sprawdzone w odbiciu: decyzja wspólna i potwierdzona podpowiedź
  if (C && !C.ok) console.log(`UWAGA: film i jego odbicie się nie zgadzają (${C.problems.join('; ')}). To, co niżej, to rachunek z niepewnych kątów, nie decyzja — nie podawaj go, dopóki nie znajdziesz przyczyny (references/pomiar.md).\n`);
  console.log(report(R, save(pos[0], R, decide(R, load(pos[0], 'keyframes.json'), Object.assign({ wheels: ['road', 'mtb', 'szosa'].includes(opt.bike) }, own ? { given: [mm('saddle-h'), -mm('saddle-x') || 0, mm('bar-x'), mm('bar-h')] } : C ? { common: C.common || null, hint: C.hint || null } : {})))));
}
