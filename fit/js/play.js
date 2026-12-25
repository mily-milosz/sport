// Ironroad · Bike fit — przymiarka: siodło i kierownicę przestawia się strzałkami jak na padzie, a sylwetka się dopasowuje i pokazuje kąty (prośba właściciela,
// 25.12.2026). Jeden mechanizm w trzech miejscach: ludzik w przykładzie (doll.js), osoba ze zdjęć na stronie (app.js) i osoba z filmu (wynik.js w skillu bikefit-film).
// Kąty po ruchu liczy źródło, tym samym rachunkiem co werdykt; tu jest sylwetka po ruchu, obraz (ride.js) i sterowanie.
//
// Ruch x = [siodło w górę, do tyłu, kierownica do przodu, w górę] w mm od ustawienia wyjściowego, e — ugięcie łokcia (null — tak jak jest).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'), require('./look.js'), require('./ride.js'), require('./plan.js'), null);
  else root.FITPLAY = factory(root.FIT, root.FITL, root.FITR, root.FITPLAN, root);
})(typeof self !== 'undefined' ? self : this, function (F, L, FR, FP, root) {
  'use strict';
  const DEG = 180 / Math.PI, STEP = 5, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), near = (a, b) => Math.abs(((a - b + 540) % 360) - 180), dist = F.dist;
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y }), mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  // oba położenia środkowego stawu łańcucha A–?–C o odcinkach a, b
  const mid = (A, C, a, b) => { const D = dist(A, C) || 1e-9, d = clamp(D, Math.abs(a - b) + 1e-6, a + b - 1e-6), q = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - q * q)), u = mul(sub(C, A), 1 / D), m = add(A, mul(u, q)); return [{ x: m.x - h * u.y, y: m.y + h * u.x }, { x: m.x + h * u.y, y: m.y - h * u.x }]; };

  // Sylwetka po ruchu: P — punkty przy jednym kącie korby (piksele, y w dół), m: { dH, dW — o ile przesuwa się biodro i dłoń, e — ugięcie łokcia albo null, turn — o ile stopni
  // palce niżej, pads — ręce na podłokietnikach, fc — kierunek jazdy }. Długości odcinków ciała z tego samego miejsca obrotu, więc bez ruchu wychodzą dokładnie te same punkty.
  function shift(P, m) {
    const Q = Object.assign({}, P), H = Q.hip = add(P.hip, m.dH), L1 = dist(P.hip, P.knee), L2 = dist(P.knee, P.ankle);
    if (m.turn) { const t = m.fc * m.turn / DEG, c = Math.cos(t), s = Math.sin(t); for (const k of ['ankle', 'heel', 'toe']) if (P[k]) { const d = sub(P[k], P.pedal); Q[k] = add(P.pedal, { x: d.x * c - d.y * s, y: d.x * s + d.y * c }); } }
    const r = dist(H, Q.ankle); Q.over = r > L1 + L2 + 0.5; if (Q.over) { const d = mul(sub(H, Q.ankle), 1 - (L1 + L2) / r); for (const k of ['ankle', 'heel', 'toe']) if (Q[k]) Q[k] = add(Q[k], d); } // noga nie sięga: stopa wisi nad pedałem
    { const [a, b] = mid(H, Q.ankle, L1, L2); Q.knee = (a.x - b.x) * m.fc > 0 ? a : b; }
    if (P.shoulder && P.elbow && P.wrist) {
      const Lt = dist(P.hip, P.shoulder), Lu = dist(P.shoulder, P.elbow), Lf = dist(P.elbow, P.wrist), S0 = add(P.shoulder, m.dH), W = Q.wrist = add(P.wrist, m.dW), by = (q, z) => dist(q[0], z) < dist(q[1], z) ? q[0] : q[1];
      if (m.pads) { Q.elbow = add(P.elbow, m.dW); Q.shoulder = by(mid(H, Q.elbow, Lt, Lu), S0); }
      else { const D0 = m.e == null ? dist(P.shoulder, P.wrist) : Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(m.e / DEG)), hw = dist(H, W), D = clamp(D0, Math.abs(Lt - hw) + 1e-3, Math.max(D0, Lu + Lf - 1e-3)); // za daleko — ręce się prostują
        Q.shoulder = by(mid(H, W, Lt, D), S0); const [a, b] = mid(Q.shoulder, W, Lu, Lf); Q.elbow = a.y > b.y ? a : b; } // łokieć pod linią bark–dłoń
    }
    Q.flex = 180 - F.angle(Q.hip, Q.knee, Q.ankle); return Q;
  }

  // O ile stopni obrócić stopę, żeby narysowane kolano na dole miało kąt goal: P — punkty z pedałem na dole, m — ruch jak w shift
  function foot(P, m, goal) { let a = -30, b = 30; for (let n = 0; n < 24; n++) { const t = (a + b) / 2; if (shift(P, Object.assign({}, m, { turn: t })).flex < goal) a = t; else b = t; } return (a + b) / 2; }
  const roll = (at, m, tb) => d => shift(at(d), Object.assign({}, m, { turn: tb * (1 - Math.cos(d / DEG)) / 2 }));

  // Sylwetka z samych liczb innego filmu (historia nie ma punktów ciała). o: { hip, wrist — miejsca stawów, v — kąty z tamtego filmu, v0 — kąty teraz, fc }. Tułów, bark do nadgarstka i łokieć
  // wychodzą dokładnie z tych liczb, noga ma długości odcinków z at(d), a stopa jest obrócona tak, żeby kolano na dole było takie jak wtedy.
  function recall(at, o) {
    const m = {}, N = 24; for (const k of ['hip', 'shoulder', 'elbow', 'wrist']) { let x = 0, y = 0; for (let i = 0; i < N; i++) { const p = at(360 * i / N)[k]; x += p.x / N; y += p.y / N; } m[k] = { x, y }; }
    const v = o.v, H = o.hip, W = o.wrist, t = v.torso / DEG, S = L => ({ x: H.x + o.fc * L * Math.cos(t), y: H.y - L * Math.sin(t) }), D = dist(H, W); let a = 0.2 * D, b = 3 * D; for (let n = 0; n < 40; n++) { const L = (a + b) / 2; if (F.angle(H, S(L), W) > v.shoulderWrist) a = L; else b = L; } // dalej od biodra kąt w barku maleje
    const sh = S((a + b) / 2), q = dist(m.shoulder, m.elbow) / dist(m.elbow, m.wrist), Lf = dist(sh, W) / Math.sqrt(q * q + 1 - 2 * q * Math.cos(v.elbow / DEG)), [e1, e2] = mid(sh, W, q * Lf, Lf), el = e1.y > e2.y ? e1 : e2;
    const u = { dH: sub(H, m.hip), dW: sub(W, m.wrist), e: null, fc: o.fc }, dS = sub(sh, m.shoulder), dE = sub(el, m.elbow), A = at(180), tb = v.kneeBottom != null && o.v0.kneeBottom != null ? foot(A, u, A.flex + v.kneeBottom - o.v0.kneeBottom) : 0, leg = roll(at, u, tb);
    return d => { const P = at(d); return Object.assign(leg(d), { shoulder: add(P.shoulder, dS), elbow: add(P.elbow, dE) }); };
  }

  // Osoba ze zdjęć albo z filmu. o: { facing, crank: { x, y, r }, mm (mm na piksel), at(d) — punkty zmierzone, bike, seat — kierunek suport → biodro (x do przodu, y w górę), pads,
  //   values(x, e) → kąty po ruchu z rachunku werdyktu, q(id), level(id, v), dTop, other: { at(d), v } — sylwetka do porównania, reszta (tło, kadr, przyciski) przechodzi dalej }
  function person(o) {
    const fc = o.facing, v0 = o.values([0, 0, 0, 0], null), f0 = (() => { const P = o.at(180); return 180 - F.angle(P.hip, P.knee, P.ankle); })();
    const solve = st => {
      const [su, sb, bf, bu] = st.x, still = st.x.every(v => Math.abs(v) < 0.01) && st.e == null, v = still ? v0 : o.values(st.x, st.e), dH = { x: fc * (o.seat.x * su - sb) / o.mm, y: -o.seat.y * su / o.mm }, dW = { x: fc * bf / o.mm, y: -bu / o.mm }, m = { dH, dW, e: st.e, pads: o.pads, fc, turn: 0 };
      // W jeździe kolano oddaje tylko część tego, co wychodzi z geometrii (plan.js, RESP), a resztę przejmuje głównie kostka. Stopa obraca się więc o tyle, żeby narysowane kolano na dole miało kąt z kafelka
      const tb = v.kneeBottom != null && v0.kneeBottom != null && (su || sb) ? foot(o.at(180), m, f0 + v.kneeBottom - v0.kneeBottom) : 0;
      const bike = Object.assign({}, o.bike); for (const [ids, d] of [[['saddleBack', 'saddleNose'], dH], [['stemBase', 'bar'], dW]]) for (const id of ids) if (bike[id]) bike[id] = add(bike[id], d);
      const at = still ? o.at : roll(o.at, m, tb);
      return { at, v, bike, moved: !still, over: !!at(180).over };
    };
    return Object.assign({ measured: true, turn: 2600, lim: [[-40, 40], [-30, 30], [-80, 80], [-80, 80]], base: v0, dTop: 0 }, o, { solve });
  }

  // ── słowa ──
  const MAIN = ['kneeBottom', 'torso', 'hipTop', 'shoulderWrist', 'elbow'], un = id => id === 'kops' || id === 'drop' ? ' mm' : '°';
  // Kąt poza normą, [za mało, za dużo]: co widać i czym to ruszyć — [oś ruchu x, kierunek]; na końcu zakresu strzałek zamiast rady jest to powiedziane. KIER — kierownica albo podłokietniki
  const HOWTO = { kneeBottom: [['noga jest za prosta', 'siodło w dół', 0, -1], ['kolano jest za mocno zgięte', 'siodło w górę', 0, 1]], torso: [['tułów leży za nisko', 'KIER w górę', 3, 1], ['tułów stoi za wysoko', 'KIER w dół', 3, -1]], hipTop: [['w biodrze jest za ciasno', 'KIER w górę', 3, 1], ['', '', 3, -1]],
    shoulderWrist: [['KIER jest za blisko', '', 2, 1], ['KIER jest za daleko', '', 2, -1]], elbow: [['łokcie są mocno ugięte, tak trzymasz ręce', ''], ['łokcie są za mało ugięte', '']] };
  const NEAR = { kneeBottom: ['noga trochę za prosta', 'kolano trochę za mocno zgięte'], torso: ['tułów trochę za nisko', 'tułów trochę za wysoko'], hipTop: ['w biodrze trochę za ciasno', ''], shoulderWrist: ['KIER trochę za blisko', 'KIER trochę za daleko'], elbow: ['łokcie trochę za mocno ugięte', 'łokcie trochę za mało ugięte'] };
  const NOTE = { kneeBottom: 'wysokość siodła', torso: 'wysokość kierownicy', hipTop: 'miejsce w biodrze', shoulderWrist: 'odległość kierownicy', elbow: 'sposób trzymania rąk', kneeTop: 'tylko do wglądu', kops: 'tylko do wglądu', shoulder: 'tylko do wglądu', ankleRange: 'tylko do wglądu' };
  // ile milimetrów kierownica może jeszcze iść do przodu, zanim ręce będą prawie proste (ten sam próg co w werdykcie: geom.js, armReserve)
  const spare = (src, G) => { const q = src.q('elbow'), P = q && G.at && G.at(180); return P && P.shoulder && P.elbow && P.wrist ? F.armReserve(dist(P.shoulder, P.elbow), dist(P.elbow, P.wrist), dist(P.shoulder, P.wrist), q.range) * (src.mm || 1) : Infinity; };
  // co powiedzieć o kącie id poza normą (l: 'warn' — tuż za nią); G.x — ruch, żeby nie radzić strzałki, która już dalej nie idzie
  const about = (src, G, id, l, high) => {
    const v = G.v[id], near = l === 'warn', straight = id === 'elbow' && high && !src.pads && v >= 160; let [see, act, i, d] = HOWTO[id][high];
    if (id === 'elbow' && src.pads) [see, act, i, d] = HOWTO.shoulderWrist[high]; // na lemondce łokieć ustawiają podłokietniki
    if (near) return `tuż ${high ? 'nad normą' : 'pod normą'} (${straight ? 'ręce prawie proste' : id === 'elbow' && src.pads ? NEAR.shoulderWrist[high] : NEAR[id][high]})${src.measured ? ', w granicy dokładności pomiaru' : ''}`;
    if (straight) return 'ręce są prawie proste, ugnij łokcie'; if (id === 'shoulderWrist' && !high && !src.pads && spare(src, G) < STEP) return 'kąt jest mały, ale ręce są już prawie proste, więc kierownicy nie odsuwaj';
    if (i != null && G.x && src.lim && (d > 0 ? G.x[i] >= src.lim[i][1] : G.x[i] <= src.lim[i][0])) return see + ', ale to już koniec zakresu strzałek'; return see + (act ? ', ' + act : '');
  };
  const verdictOf = (src, G) => { // jedno zdanie pod strzałkami
    if (G.over) return { level: 'bad', html: '<b>Noga nie sięga pedału.</b> Siodło w dół.' };
    const out = MAIN.filter(id => src.q(id) && G.v[id] != null && ['warn', 'bad'].includes(src.level(id, G.v[id]))).map(id => ({ id, l: src.level(id, G.v[id]) })), top = src.q('kneeTop'), kt = G.v.kneeTop;
    if (!out.length) return { level: 'ok', html: '<b>Wszystko w normie.</b>' + (top && kt != null && F.zoneOf(kt, top.range, top.unit, top.db) !== 'ok' ? ` <i>Kolano u góry (${F.N(kt)}°) wystaje ponad normę, ale siodło prawie go nie zmienia.</i>` : '') };
    const w = out.slice().sort((a, b) => (b.l === 'bad') - (a.l === 'bad') || MAIN.indexOf(a.id) - MAIN.indexOf(b.id))[0], v = G.v[w.id], r = src.q(w.id).range, t = about(src, G, w.id, w.l, r[1] != null && v > r[1] ? 1 : 0).replace(/KIER( jest)?/g, (_, j) => (src.pads ? 'podłokietniki' : 'kierownica') + (j ? src.pads ? ' są' : ' jest' : ''));
    return { level: w.l, html: `<b>${F.NAME[w.id]} ${F.N(v)}${un(w.id)}:</b> ${t}.${out.length > 1 ? ` <i>Poza normą też: ${out.filter(q => q !== w).map(q => F.low(q.id)).join(', ')}.</i>` : ''}` };
  };
  // kafelek „Kąty i normy” w tej samej formie co na stronie (app.js, renderPanel): gruba kreska — teraz, przerywana — przed przestawieniem
  function gauge(id, v, was, q, level) {
    const g = L.scale({ range: q.range, unit: q.unit, db: q.db }), { lo0, hi0, lo, hi, tol, A, B, side } = g, X = t => +((clamp(t, A, B) - A) / (B - A) * 100).toFixed(2), z = [], lim = t => `<span style="left:${X(t)}%">${F.N(t)}${q.unit === '°' ? '°' : ''}</span>`;
    if (side < 0) z.push([A, lo, 'warn']); else if (lo0 != null) z.push([A, lo - tol, 'bad'], [lo - tol, lo, 'warn']); z.push([lo, side > 0 ? B : hi, 'ok']); if (hi0 != null && side <= 0) z.push([hi, hi + tol, 'warn'], [hi + tol, B, 'bad']);
    const old = was != null && Math.round(was) !== Math.round(v) ? was : null;
    return `<div class="g ${level}"><div class="gn">${F.NAME[id]}</div><div class="gv">${F.N(v)}${un(id)}${old != null ? ` <span class="to">było ${F.N(old)}${un(id)}</span>` : ''}</div><div class="gb">${z.map(([p, r, c]) => `<i class="${c}" style="left:${X(p)}%;width:${(X(r) - X(p)).toFixed(2)}%"></i>`).join('')}${lo0 != null ? `<u style="left:${X(lo)}%"></u>` : ''}${hi0 != null ? `<u style="left:${X(hi)}%"></u>` : ''}${old != null && Math.abs(X(old) - X(v)) > 0.4 ? `<s style="left:${X(old)}%"></s>` : ''}<b style="left:${X(v)}%"></b></div><div class="gr">${lo0 != null ? lim(lo) : ''}${hi0 != null ? lim(hi) : ''}</div><div class="gs say">${NOTE[id] || ''}</div></div>`;
  }

  if (!root || !root.document) return { shift, foot, roll, recall, person, verdictOf, gauge, STEP, MAIN };

  // ── obraz i sterowanie ──
  const ARROW = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M10 5.2 16 13H4z" fill="currentColor"/></svg>';
  const ICON = { saddle: '<svg viewBox="0 0 40 26" width="34" height="22" aria-hidden="true"><path d="M4 6.5c4-2.6 9-2.4 13-.6 4 1.700 11 1.300 17 1.300 2.600 0 3 2.700.6 3.100C27 11.600 21 13 15 14.300c-4.500 1-9.700-.2-11.600-3C2.300 9.600 2.600 7.400 4 6.500z" fill="currentColor"/><path d="M12 15.500 19 20l6-6.600M19 20v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    bar: '<svg viewBox="0 0 40 26" width="34" height="22" aria-hidden="true"><path d="M5 9h15c6 0 11-4.500 13-4.500 2.300 0 3 2.500 1.400 4.300L31 13c2.500 3.500 1 10-6 10h-4" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>' };
  const OTHER = '#6db7ff'; // sylwetka z drugiego filmu
  const WORD = { saddle: 'Siodło', bar: 'Kierownica' };
  const calm = () => root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // el — pusty element, src — źródło (person albo ludzik), opt: { title, onClose, start: { x, e }, more — treść przed kątami, note, focus — po otwarciu przewiń do obrazu (telefon poziomo) } → { use(src, start), refresh(), stop(), state }
  function mount(el, src, opt = {}) {
    const doc = root.document, pad = p => `<div class="pl-pad" data-part="${p}" role="group" aria-label="${WORD[p]}">${[['u', 'w górę'], ['l', ''], ['r', ''], ['d', 'w dół']].map(([k]) => `<button type="button" class="${k}" data-k="${k}">${ARROW}</button>`).join('')}<span class="pl-ic">${ICON[p]}</span></div>`;
    el.classList.add('pl'); el.innerHTML = `${opt.title || opt.onClose ? `<div class="pl-top"><h2>${opt.title || ''}</h2><span class="pl-kb">Klawiatura: strzałki przestawiają siodło, W A S D kierownicę, spacja zatrzymuje</span>${opt.onClose ? '<button type="button" class="pl-x" aria-label="Zamknij">×</button>' : ''}</div>` : ''}
      <div class="pl-stage"><canvas aria-label="Rower i sylwetka w ruchu; przeciągnij, żeby kręcić korbą, dotknij, żeby zatrzymać albo puścić"></canvas><button type="button" class="pl-play"></button><p class="pl-tip">Przeciągnij po obrazie, żeby kręcić korbą</p></div>
      <div class="pl-ctl"><div class="pl-side">${pad('saddle')}<p class="pl-mv" data-mv="saddle"></p></div><div class="pl-mid"></div><div class="pl-side">${pad('bar')}<p class="pl-mv" data-mv="bar"></p></div></div>
      <p class="pl-say" role="status"></p><div class="pl-opt"></div>${opt.more ? `<div class="pl-more">${opt.more}</div>` : ''}<h3 class="bf-h pl-gh">Kąty i normy</h3><div class="bf-gg pl-gg"></div>${opt.note ? `<p class="bf-note pl-note">${opt.note}</p>` : ''}`;
    const $ = s => el.querySelector(s), cv = $('canvas'), c = cv.getContext('2d', { alpha: false }), stage = $('.pl-stage'), live = new root.AbortController(), on = (t, e, f, o) => t.addEventListener(e, f, Object.assign({ signal: live.signal }, o));
    if (!L.env.ctx) L.env.ctx = doc.createElement('canvas').getContext('2d');
    const S = { deg: 180, play: !calm(), tgt: null, cur: null, hot: { saddle: 0, bar: 0 }, cmp: false }; let G = null, sc = null, V = null, seg = null, raf = 0, last = 0, need = false, fresh = false, panelAt = 0, drag = null, seen = true, slow = 0, skip = false;
    const start = s => ({ x: ((s && s.x) || src.x0 || [0, 0, 0, 0]).slice(), e: s && s.e !== undefined ? s.e : src.e0 === undefined ? null : src.e0, h: (s && s.h) || src.h0 || 0 });
    const kick = () => {
      if (!seen || doc.hidden) { if (fresh && V) { fresh = false; need = true; S.cur = { x: S.tgt.x.slice(), e: S.tgt.e, h: S.tgt.h }; solve(); panel(); } return; } // obraz przewinięty poza ekran: nie rysuję, ale liczby pod nim mają być prawdziwe
      if (!raf) { last = 0; raf = root.requestAnimationFrame(tick); } }, moved = () => S.tgt.x.some((v, i) => v !== (src.zero || [0, 0, 0, 0])[i]) || S.tgt.e !== (src.e0 === undefined ? null : src.e0);

    // kąt, którego jeszcze nie ma w wyniku (null), nie ma też kafelka; porównanie: sylwetka i kąty z drugiego filmu
    const wasOf = id => S.cmp && src.other ? src.other.v[id] : src.base ? src.base[id] : null;
    function solve() { G = src.solve(S.cur); G.x = S.cur.x; if (seg) seg.path = null; }
    function build() { // scena: kadr, miejsca kafelków, tło — raz na rozmiar i źródło
      const W0 = stage.clientWidth, fill = root.getComputedStyle(el).getPropertyValue('--fill').trim() === '1'; if (!W0) return; const HM = fill ? stage.clientHeight : Math.min(0.88 * W0, 400), W = Math.round(fill ? Math.min(W0, 1.7 * HM) : W0), Q = Math.min(2, root.devicePixelRatio || 1), TS = clamp(HM / 370, 1, 1.35);
      solve(); const FRM = src.frame(W, HM, TS), HS = FRM.HS, k = FRM.k; cv.width = Math.round(W * Q); cv.height = Math.round(HS * Q); cv.style.width = W + 'px'; cv.style.height = HS + 'px'; V = { view: FRM.view, k, Q, W, HS, TS };
      seg = { at: d => G.at(d), flex: (d, P) => P.flex, dTop: src.dTop || 0, facing: src.facing, q: src.q, value: id => G.v[id], level: src.level, after: () => null, was: wasOf, tip: () => ['', ''], get bike() { return G.bike; }, get bikeNow() { return S.cmp && src.other ? null : src.bike; }, get ghost() { return S.cmp && src.other ? src.other.at : src.bike && G.moved ? src.at : null; }, get ghostCol() { return S.cmp && src.other ? OTHER : null; } };
      sc = FR.scene({ segs: [seg], lead: seg, facing: src.facing, crank: src.crank, view: V.view, W, k, Q, TS, canvas: (a, b) => { const e = doc.createElement('canvas'); e.width = a; e.height = b; return e; }, direct: true, fix: true, room: src.room ? src.room() : null });
      if (src.stage) src.stage(V); need = true; panel(true); kick();
    }
    function draw() {
      const d = S.at = src.snap ? src.snap(S.deg) : S.deg, rest = !S.play || drag; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; src.paint(c, d, V, G, S.hot);
      sc.draw(c, seg, { a: d, stop: rest ? { ids: [], level: 'ok', at: near(d, 180) < 9 ? 'bottom' : near(d, seg.dTop) < 9 ? 'top' : near(d, 90) < 9 ? 'front' : null } : null });
    }
    function tick(now) {
      raf = 0; if (!sc || !seen || doc.hidden) return; const ms = last ? Math.min(70, now - last) : 16; last = now; const f = calm() ? 1 : 1 - Math.exp(-ms / 75), C = S.cur, T = S.tgt; let go = fresh, warm = false; fresh = false;
      for (let i = 0; i < 4; i++) { const d = T.x[i] - C.x[i]; if (Math.abs(d) > 0.05) { C.x[i] += d * f; go = true; } else if (d) { C.x[i] = T.x[i]; go = true; } } // rower dojeżdża do celu płynnie
      if (C.h !== T.h) { C.h = Math.abs(T.h - C.h) < 0.5 ? T.h : C.h + (T.h - C.h) * f; go = true; }
      if (C.e !== T.e) { const a = C.e == null ? G.v.elbow : C.e, b = T.e == null ? (src.base || G.v).elbow : T.e; C.e = a == null || b == null || Math.abs(b - a) < 0.3 ? T.e : a + (b - a) * f; go = true; }
      for (const p in S.hot) if (S.hot[p]) { S.hot[p] = Math.max(0, S.hot[p] - ms / 700); warm = true; }
      if (go) { solve(); if (now - panelAt > 90) { panelAt = now; panel(); } else fresh = fresh || !C.x.some((v, i) => v !== T.x[i]); }
      if (S.play && !drag) S.deg = (S.deg + ms / src.turn * 360) % 360;
      const same = src.snap && !go && !warm && !need && src.snap(S.deg) === S.at; // film stoi na tej samej klatce: nie ma czego rysować
      if ((go || warm || need || S.play) && !same && !(skip = slow > 14 && !skip)) { need = false; const t = root.performance.now(); draw(); slow = 0.9 * slow + 0.1 * (root.performance.now() - t); } // wolny telefon: co druga klatka
      if (S.play || go || warm || need || fresh) raf = root.requestAnimationFrame(tick);
    }

    // ── panel ──
    const put = (e, h) => { if (e && e._h !== h) { e._h = h; e.innerHTML = h; } }, fwd = k => (k === 'r' ? 1 : -1) * src.facing; // strzałka w prawo to na obrazie prawo: do przodu, gdy rower jedzie w prawo
    const act = (p, k) => p === 'saddle' ? (k === 'u' ? [0, 1] : k === 'd' ? [0, -1] : [1, -fwd(k)]) : (k === 'u' ? [3, 1] : k === 'd' ? [3, -1] : [2, fwd(k)]);
    function panel(all) {
      if (!G) return; const rel = S.tgt.x.map((v, i) => Math.round(v - (src.zero || [0, 0, 0, 0])[i])), mv = { su: rel[0], sb: rel[1], bf: rel[2], bu: rel[3] };
      for (const p of ['saddle', 'bar']) put($(`[data-mv="${p}"]`), `<b>${p === 'bar' && src.pads ? 'Podłokietniki' : WORD[p]}</b><span>${FP.say(p, mv).replace(', ', '<br>') || 'bez zmian'}</span>`);
      const w = verdictOf(src, G), s = $('.pl-say'); s.className = 'pl-say ' + w.level; put(s, `<span>${w.html}</span>`);
      put($('.pl-gg'), (src.list || MAIN.concat('kneeTop', 'kops')).filter(id => src.q(id) && G.v[id] != null).map(id => gauge(id, G.v[id], wasOf(id), src.q(id), src.level(id, G.v[id]))).join(''));
      for (const b of el.querySelectorAll('.pl-pad button')) { const [i, d] = act(b.parentNode.dataset.part, b.dataset.k), end = d > 0 ? S.tgt.x[i] >= src.lim[i][1] : S.tgt.x[i] <= src.lim[i][0]; b.classList.toggle('end', end); if (all) b.setAttribute('aria-label', `${b.parentNode.dataset.part === 'bar' && src.pads ? 'Podłokietniki' : WORD[b.parentNode.dataset.part]} ${['do', 'w'][+(i === 0 || i === 3)]} ${i === 0 || i === 3 ? (d > 0 ? 'górę' : 'dół') : (i === 1 ? -d : d) > 0 ? 'przodu' : 'tyłu'} ${STEP} mm`); }
      const pre = src.presets ? src.presets(S.tgt) : []; put($('.pl-mid'), pre.map((q, i) => `<button type="button" class="bf-btn" data-pre="${i}"${q.off ? ' disabled' : ''}${q.on ? ' aria-pressed="true"' : ''}>${q.label}</button>`).join('')); S.pre = pre;
      put($('.pl-opt'), `${src.h0 ? `<label class="pl-h"><span>Wzrost</span><input type="range" min="${src.hs[0]}" max="${src.hs[1]}" step="1" aria-label="Wzrost w centymetrach"><output></output></label>` : ''}${src.elbows && src.elbows.length ? `<div class="pl-el"><span>Łokcie</span><div class="bf-seg" role="group" aria-label="Łokcie">${src.elbows.map((q, i) => `<button type="button" data-el="${i}">${q.label}</button>`).join('')}</div></div>` : ''}${src.other ? `<button type="button" class="bf-btn pl-cmp"><i></i>${src.other.label}</button>` : ''}`);
      // suwak wzrostu zostaje tym samym elementem (sama wartość się zmienia), inaczej palec by go gubił
      const out = $('.pl-h output'); if (out) { const r = $('.pl-h input'), v = String(Math.round(S.tgt.h / 10)); out.textContent = v + ' cm'; if (r.value !== v) r.value = v; } for (const b of el.querySelectorAll('[data-el]')) b.setAttribute('aria-pressed', String(src.elbows[+b.dataset.el].e === S.tgt.e)); const cm = $('.pl-cmp'); if (cm) cm.setAttribute('aria-pressed', String(S.cmp));
      const pb = $('.pl-play'); put(pb, S.play ? '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5.500 4h3v12h-3zM11.500 4h3v12h-3z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M6 3.800 16 10 6 16.200z" fill="currentColor"/></svg>'); pb.setAttribute('aria-label', S.play ? 'Zatrzymaj' : 'Puść');
    }
    const set = (st, quick) => { if (st.x) S.tgt.x = st.x.map((v, i) => clamp(Math.round(v), ...src.lim[i])); if (st.e !== undefined) S.tgt.e = st.e; if (st.h) S.tgt.h = st.h; if (quick) S.cur = { x: S.tgt.x.slice(), e: S.tgt.e, h: S.tgt.h }; fresh = true; panel(); kick(); };
    const press = b => { const p = b.parentNode.dataset.part, [i, d] = act(p, b.dataset.k), v = clamp(S.tgt.x[i] + d * STEP, ...src.lim[i]); S.hot[p] = 1; if (v === S.tgt.x[i]) { b.classList.add('no'); root.setTimeout(() => b.classList.remove('no'), 220); return kick(); } S.tgt.x[i] = v; if (root.navigator.vibrate) try { root.navigator.vibrate(7); } catch (e) {} fresh = true; panel(); kick(); };
    const hold = {}, release = p => { for (const q in hold) if (p == null || q === p) { root.clearTimeout(hold[q].t); hold[q].b.classList.remove('on'); delete hold[q]; } }; // każdy krzyżak osobno: oba kciuki naraz
    const down = (b, p) => { release(p); b.classList.add('on'); press(b); const h = hold[p] = { b }, again = () => { press(b); h.t = root.setTimeout(again, 85); }; h.t = root.setTimeout(again, 340); }; // przytrzymanie przesuwa dalej

    for (const q of el.querySelectorAll('.pl-pad')) {
      on(q, 'pointerdown', e => { const b = e.target.closest('button'); if (!b || e.button) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} down(b, q.dataset.part); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(q, t, () => release(q.dataset.part)); on(q, 'contextmenu', e => e.preventDefault());
      on(q, 'click', e => { const b = e.target.closest('button'); if (b && e.detail === 0) press(b); }); // klawiatura i czytnik ekranu
    }
    on(el, 'click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pre) { const q = S.pre[+b.dataset.pre]; const r = q.act ? q.act(S.tgt) : q; if (r) set(r); }
      else if (b.dataset.el) set({ e: src.elbows[+b.dataset.el].e });
      else if (b.classList.contains('pl-cmp')) { S.cmp = !S.cmp; need = true; panel(); kick(); }
      else if (b.classList.contains('pl-play')) { S.play = !S.play; need = true; panel(); kick(); }
      else if (b.classList.contains('pl-x') && opt.onClose) opt.onClose();
    });
    on(el, 'input', e => { if (e.target.type === 'range') { S.tgt.h = 10 * +e.target.value; fresh = true; panel(); kick(); } });
    on(el, 'change', e => { if (e.target.type === 'range') { S.cur.h = S.tgt.h; build(); } }); // po puszczeniu suwaka kadr do nowego wzrostu
    // kręcenie korbą: palec obraca ją wokół suportu, zwykłe dotknięcie zatrzymuje albo puszcza
    const ang = e => { const r = cv.getBoundingClientRect(), x = V.view.x + (e.clientX - r.left) / V.k, y = V.view.y + (e.clientY - r.top) / V.k; return Math.atan2(src.facing * (x - src.crank.x), -(y - src.crank.y)) * DEG; };
    on(cv, 'pointerdown', e => { if (!V || e.button) return; try { cv.setPointerCapture(e.pointerId); } catch (x) {} drag = { a: ang(e), x: e.clientX, y: e.clientY, go: false }; });
    on(cv, 'pointermove', e => { if (!drag) return; if (!drag.go && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; const a = ang(e); if (!drag.go) { drag.go = true; drag.a = a; S.play = false; el.classList.add('spun'); panel(); } S.deg = (S.deg + (((a - drag.a + 540) % 360) - 180) + 360) % 360; drag.a = a; need = true; kick(); });
    const up = e => { if (!drag) return; const d = drag; drag = null; if (!d.go && e.type === 'pointerup') { S.play = !S.play; panel(); } need = true; kick(); };
    on(cv, 'pointerup', up); on(cv, 'pointercancel', up);
    // klawiatura: strzałki — siodło, W A S D — kierownica, spacja — stop
    const KEY = { ArrowUp: ['saddle', 'u'], ArrowDown: ['saddle', 'd'], ArrowLeft: ['saddle', 'l'], ArrowRight: ['saddle', 'r'], w: ['bar', 'u'], s: ['bar', 'd'], a: ['bar', 'l'], d: ['bar', 'r'] };
    on(doc, 'keydown', e => { if (!el.offsetParent || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'Escape' && opt.onClose) { e.stopPropagation(); opt.onClose(); return; } if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); e.stopPropagation(); S.play = !S.play; need = true; panel(); kick(); return; }
      const q = KEY[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!q) return; e.preventDefault(); e.stopPropagation(); const b = $(`.pl-pad[data-part="${q[0]}"] .${q[1]}`); b.classList.add('on'); root.setTimeout(() => b.classList.remove('on'), 120); press(b); }, { capture: true });
    on(doc, 'visibilitychange', () => { release(); kick(); }); on(root, 'blur', () => release());
    let sig = ''; const RO = new root.ResizeObserver(() => { const s = stage.clientWidth + 'x' + (root.getComputedStyle(el).getPropertyValue('--fill').trim() === '1' ? stage.clientHeight : 0) + '@' + root.devicePixelRatio; if (s !== sig) { const turned = sig || opt.focus; sig = s; build(); if (turned && root.innerHeight <= 500 && root.innerWidth >= 600) stage.scrollIntoView({ block: 'start' }); } }); RO.observe(stage); // telefon poziomo: cały obraz i oba krzyżaki od razu na ekranie
    const IO = root.IntersectionObserver ? new root.IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; kick(); }, { rootMargin: '80px' }) : null; if (IO) IO.observe(stage);

    const use = (s, st) => { src = s; S.tgt = start(st); S.cur = { x: S.tgt.x.slice(), e: S.tgt.e, h: S.tgt.h }; for (const q of ['.pl-mid', '.pl-opt', '.pl-gg']) $(q)._h = null; build(); };
    use(src, opt.start);
    return { use, set, build, refresh: () => { fresh = true; need = true; panel(true); kick(); }, moved, state: S, get G() { return G; }, get V() { return V; }, get slow() { return slow; }, stop: () => { release(); live.abort(); RO.disconnect(); if (IO) IO.disconnect(); if (raf) root.cancelAnimationFrame(raf); raf = 0; sc = null; el.innerHTML = ''; } };
  }
  return { shift, foot, roll, recall, person, verdictOf, gauge, mount, STEP, MAIN };
});
