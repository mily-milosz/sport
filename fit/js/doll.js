// Ironroad · Bike fit — ludzik na rowerze: przykład, który można przestawiać (prośba właściciela, 25.12.2026). Rower i sylwetka z wymiarów w milimetrach, początek
// w suporcie, x do przodu, y w górę. Siodło i kierownicę ustawia człowiek, a ludzik się dopasowuje: siedzi na siodle, stopę ma na pedale, dłonie na kierownicy.
// Kolano i łokieć wychodzą z długości odcinków ciała, a tułów idzie za dłońmi przy łokciu ugiętym tak, jak wybrano (ten sam rachunek co werdykt: geom.js, estimate).
// Model (pose, values) to czyste funkcje, działa też w Node; paint rysuje na płótnie 2D.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'), require('./plan.js'));
  else root.FITDOLL = factory(root.FIT, root.FITPLAN);
})(typeof self !== 'undefined' ? self : this, function (F, FP) {
  'use strict';
  const DEG = 180 / Math.PI, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const P2 = (x, y) => ({ x, y }), add = (a, b) => P2(a.x + b.x, a.y + b.y), sub = (a, b) => P2(a.x - b.x, a.y - b.y), mul = (a, k) => P2(a.x * k, a.y * k), dir = d => P2(Math.cos(d / DEG), Math.sin(d / DEG)), dist = F.dist;
  // odcinki ciała jako część wzrostu: udo, podudzie, tułów (biodro–bark), ramię, przedramię — te same proporcje co w dotychczasowym przykładzie (F.demo)
  const BODY = { thigh: 0.243, shank: 0.246, trunk: 0.289, arm: 0.183, forearm: 0.151 };
  const HIP = 75, KNEE = 35; // mm: staw biodrowy nad siodłem (geom.js, saddleAt); kolano na dole, przy którym stopa stoi typowo — dalej część ruchu siodła przejmuje kostka (plan.js, RESP)
  // Rower wyjściowy, w normie dla 175 cm: seat — kąt rury podsiodłowej, saddle — suport → środek siodła (mm), bar — środek kierownicy, hand — nadgarstek względem niego
  // (w tri łokieć na podłokietniku), elbow — ugięcie łokcia
  const KIND = {
    road: { seat: 73.5, saddle: 689, bar: P2(448, 677), hand: P2(85, 42), elbow: 155 },
    mtb: { seat: 74.5, saddle: 687, bar: P2(525, 713), hand: P2(-15, 35), elbow: 155 },
    tri: { seat: 80, saddle: 682, bar: P2(470, 520), hand: P2(-30, 95), pads: true }
  };
  // granice przestawiania, mm: [siodło w górę, do tyłu, kierownica do przodu, w górę]
  const LIM = [[-160, 160], [-60, 60], [-90, 90], [-130, 150]];
  // oba położenia środkowego stawu łańcucha A–?–C o odcinkach a, b
  const mid = (A, C, a, b) => { const D = dist(A, C) || 1e-9, d = clamp(D, Math.abs(a - b) + 1e-6, a + b - 1e-6), q = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - q * q)), u = mul(sub(C, A), 1 / D), m = add(A, mul(u, q)); return [P2(m.x - h * u.y, m.y + h * u.x), P2(m.x + h * u.y, m.y - h * u.x)]; };

  // o: { kind: 'road' | 'mtb' | 'tri', height (mm), crank (mm), x — ruch względem roweru wyjściowego [siodło w górę, do tyłu, kierownica do przodu, w górę], elbow (°) }
  function doll(o) {
    const K = KIND[o.kind] || KIND.road, h = o.height || 1750, L = {}, x = o.x || [0, 0, 0, 0], C = o.crank || 172.5, tube = dir(180 - K.seat), ft = h / 1750; for (const k in BODY) L[k] = BODY[k] * h;
    const seatAt = (up, back) => add(mul(tube, K.saddle + up), P2(-back, 0)), saddle = seatAt(x[0], x[1]), H = add(saddle, P2(0, HIP)), bar = add(K.bar, P2(x[2], x[3]));
    // stopa: kostka za i nad osią pedału; t — o ile stopni palce niżej niż typowo w tym miejscu obrotu
    const ped = d => mul(P2(Math.sin(d / DEG), Math.cos(d / DEG)), C);
    const foot = (d, t) => { const p = ped(d), a = F.footTilt(d, true) + t, A = add(p, mul(add(mul(dir(180 - a), 95), mul(dir(90 - a), 95)), ft)); return { pedal: p, ankle: A, heel: add(A, mul(add(mul(dir(180 - a), 55), mul(dir(-90 - a), 62)), ft)), toe: add(p, mul(add(mul(dir(-a), 85), mul(dir(-90 - a), 8)), ft)), ball: add(p, mul(dir(90 - a), 12)) }; };
    const flexAt = (hip, d, t) => F.leg(hip, foot(d, t).ankle, L.thigh, L.shank).flex, seek = (f, goal, lo, hi) => { for (let n = 0; n < 40; n++) { const m = (lo + hi) / 2; if (f(m) < goal) lo = m; else hi = m; } return (lo + hi) / 2; };
    // Ile stopa przejmuje z ruchu siodła: kolano na dole zmienia się tylko o część tego, co wychodzi z geometrii (RESP). Punkt odniesienia — siodło, przy którym ma KNEE stopni.
    // Najmocniej na dole obrotu; u góry ustawienie stopy zmienia kolano najwyżej o 1–2°, więc tam zostaje sama geometria
    const ideal = -seek(q => flexAt(add(seatAt(-q, 0), P2(0, HIP)), 180, 0), KNEE, -400, 400), ref = add(seatAt(ideal, 0), P2(0, HIP)), want = flexAt(add(ref, mul(sub(H, ref), FP.RESP.kneeBottom)), 180, 0), tb = seek(t => flexAt(H, 180, t), want, -30, 30), turn = d => tb * (1 - Math.cos(d / DEG)) / 2;
    // ręce i tułów
    const across = e => Math.sqrt(L.arm * L.arm + L.forearm * L.forearm - 2 * L.arm * L.forearm * Math.cos(e / DEG)), upper = q => q[0].y > q[1].y ? q[0] : q[1], under = q => q[0].y < q[1].y ? q[0] : q[1];
    let S, E, W; if (K.pads) { E = add(bar, K.hand); W = add(E, mul(dir(12), L.forearm)); S = upper(mid(H, E, L.trunk, L.arm)); }
    else { W = add(bar, K.hand); const hw = dist(H, W), D = clamp(across(o.elbow || K.elbow), Math.abs(L.trunk - hw) + 4, across(179)); S = upper(mid(H, W, L.trunk, D)); E = under(mid(S, W, L.arm, L.forearm)); } // za daleko — ręce się prostują, za blisko — uginają mocniej
    const at = d => { const f = foot(d, turn(d)), r = F.leg(H, f.ankle, L.thigh, L.shank); return Object.assign(f, { bb: P2(0, 0), hip: H, knee: r.knee, flex: r.flex, over: r.over, shoulder: S, elbow: E, wrist: W }); };
    // te same miejsca pomiaru co na zdjęciach: korba pionowo w dół, z przodu i pionowo u góry
    const b6 = at(180), b3 = at(90), b0 = at(0), v = { kneeBottom: b6.flex, kneeTop: b0.flex, hipTop: F.angle(S, H, b0.knee), torso: Math.atan2(S.y - H.y, S.x - H.x) * DEG, shoulderWrist: F.angle(H, S, W), shoulder: F.angle(H, S, E), elbow: F.angle(S, E, W), kops: b3.knee.x - b3.pedal.x };
    return { kind: K === KIND.mtb ? 'mtb' : K.pads ? 'tri' : 'road', h, L, C, x, ideal, H, saddle, bar, tube, at, v, over: b6.over, bike: { saddleBack: add(saddle, P2(-135, 0)), saddleNose: add(saddle, P2(135, -4)), stemBase: add(bar, P2(-90, -8)), bar } };
  }

  // Ustawienie, przy którym ludzik ma kąty w środku normy: siodło z kolana na dole, kierownica z tułowia i z drugiego kąta rąk. goal: { torso, shoulderWrist } albo (tri) { torso, elbow };
  // przód–tył siodła zostaje, tak jak w werdykcie. Kierownica: dwie niewiadome, dwa kąty — metoda Newtona
  function best(o, goal) {
    const x = (o.x || [0, 0, 0, 0]).slice(), run = () => doll(Object.assign({}, o, { x })), ids = Object.keys(goal), lim = i => { x[i] = clamp(x[i], ...LIM[i]); };
    for (let n = 0; n < 3; n++) { x[0] = run().ideal; lim(0); }
    const err = () => { const v = run().v; return ids.map(i => v[i] - goal[i]); };
    for (let n = 0; n < 40; n++) {
      const e = err(); if (Math.hypot(...e) < 0.05) break; const J = [2, 3].map(i => { x[i] += 1; const f = err(); x[i] -= 1; return f.map((q, k) => q - e[k]); }), [[a, b], [c, d]] = J, det = a * d - b * c; if (Math.abs(det) < 1e-6) break;
      const dx = (e[1] * c - e[0] * d) / det, dy = (e[0] * b - e[1] * a) / det, s = Math.min(1, 40 / Math.hypot(dx, dy)); x[2] += dx * s; x[3] += dy * s; lim(2); lim(3);
    }
    return x.map(v => Math.round(v) || 0);
  }
  // ── źródło dla przymiarki (play.js) ── get() → { cat: 'road' | 'mtb' | 'trainer', style — zakresy (geom.js), crank }; rysuje dollart.js
  const GOAL = { mtb: { shoulderWrist: 80 }, tri: { elbow: 95 }, road: { shoulderWrist: 85 } }, SOFT = ['kneeTop', 'kops', 'shoulder'], OX = 1100, OY = 1760, FLOOR = 270; // suport na obrazie (1 px = 1 mm) i podłoga pod nim
  function source(get, ART) {
    const kindOf = () => get().style === 'tt' ? 'tri' : get().cat === 'mtb' ? 'mtb' : 'road', px = p => P2(OX + p.x, OY - p.y), pts = o => { const q = {}; for (const k in o) q[k] = o[k] && o[k].x != null ? px(o[k]) : o[k]; return q; };
    const all = st => ({ kind: kindOf(), height: st.h, crank: get().crank, x: st.x, elbow: st.e || undefined }), R = () => F.rangesFor({ style: get().style, dynamic: true });
    const q = id => { const r = R()[id]; return r ? { range: r, unit: id === 'kops' ? 'mm' : '°', db: id === 'kops' ? F.DEADBAND.mm : F.DEADBAND.deg } : null; }, level = (id, v) => { const z = q(id); if (!z) return 'info'; const t = F.zoneOf(v, z.range, z.unit, z.db); return t === 'ok' ? 'ok' : SOFT.includes(id) ? 'info' : t === 'edge' ? 'warn' : 'bad'; };
    const middle = r => (r[0] + r[1]) / 2, aim = T => best(all(T), Object.assign({ torso: middle(R().torso) }, GOAL[kindOf()])), red = x => { const v = doll(Object.assign(all({ h: src.h, x, e: null }))), bad = ['kneeBottom', 'torso', 'hipTop', 'shoulderWrist'].filter(id => q(id) && level(id, v.v[id]) === 'bad'); return !v.over && bad.length; };
    let back = null;
    const src = {
      facing: 1, crank: { x: OX, y: OY, r: get().crank }, turn: 2100, lim: LIM, dTop: 0, h0: 1750, hs: [150, 200], h: 1750, x0: [-35, 0, 0, 0], zero: [-35, 0, 0, 0], q, level, get pads() { return kindOf() === 'tri'; }, get e0() { return kindOf() === 'tri' ? null : 155; },
      get elbows() { return kindOf() === 'tri' ? null : [{ label: 'Ugięte', e: 130 }, { label: 'Lekko ugięte', e: 155 }, { label: 'Proste', e: 170 }]; },
      solve(st) { src.h = st.h; const g = doll(all(st)), at = d => pts(g.at(d)); return { at, v: g.v, bike: pts(g.bike), over: g.over, q: g }; },
      // „Ustaw dobrze” — kąty w środku normy; „Rozreguluj” — losowe ustawienie z co najmniej jednym kątem na czerwono, od niego liczą się wtedy milimetry pod strzałkami
      presets: () => [{ label: 'Ustaw dobrze', act: T => ({ x: aim(T), e: kindOf() === 'tri' ? null : 155 }) }, { label: 'Rozreguluj', act: T => { const b = aim(T), rnd = (a, z) => (Math.random() < 0.5 ? -1 : 1) * (a + Math.random() * (z - a)); let x = b; for (let n = 0; n < 60; n++) { x = [b[0] + rnd(20, 70), b[1], b[2] + rnd(0, 55), b[3] + rnd(15, 80)].map((v, i) => clamp(5 * Math.round(v / 5), ...LIM[i])); if (red(x)) break; } src.zero = x.slice(); return { x }; } }],
      frame(W, HM) { const top = 1500 + 0.95 * (src.h - 1750), k = HM / (top + FLOOR + 25), w = W / k; return { k, HS: Math.floor(HM / 2) * 2, view: { x: OX + 92 - w / 2, y: OY - top, w, h: HM / k } }; },
      room: () => { const b = aim({ h: src.h, x: [0, 0, 0, 0] }); return [[0, 0, 0, 0], [20, 0, 30, 70], [-30, 0, 30, -70]].flatMap(d => { const g = doll(all({ h: src.h, x: b.map((v, i) => v + d[i]), e: 155 })); return [g.at(180), g.at(0)].map(pts); }); }, // kafelki omijają ludzika w dobrym ustawieniu i trochę obok niego
      stage(V) { back = null; if (!ART) return; const c = document.createElement('canvas'); c.width = Math.round(V.W * V.Q); c.height = Math.round(V.HS * V.Q); ART.backdrop(c.getContext('2d'), c.width, c.height, (OY + FLOOR - V.view.y) * V.k * V.Q); back = c; },
      paint(c, d, V, G, hot) { if (back) c.drawImage(back, 0, 0); else { c.fillStyle = '#0b1016'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); } if (!ART) return; const s = V.k * V.Q; c.save(); c.setTransform(s, 0, 0, -s, (OX - V.view.x) * s, (OY - V.view.y) * s); ART.paint(c, G.q, d, { bike: kindOf() === 'tri' && get().cat !== 'trainer' ? 'tri' : get().cat, hot }); c.restore(); }
    };
    return src;
  }
  return { doll, best, source, KIND, LIM, BODY };
});
