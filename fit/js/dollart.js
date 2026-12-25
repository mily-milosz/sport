// Ironroad · Bike fit — rysunek ludzika na rowerze (25.12.2026): sama grafika; model i liczby są w doll.js.
// Płótno ma już układ modelu: milimetry, początek w suporcie, x do przodu, y w górę. Części ciała i roweru to gładkie obrysy we własnym układzie (kość wzdłuż x),
// policzone raz; w klatce tylko się je obraca i przesuwa. Bez filtrów, cieni i dodatkowych płócien, bo rysuje się 30–60 razy na sekundę na telefonie.
// paint(c, q, d, st) — rower i ludzik: q z FITDOLL.doll, d — kąt korby (°), st = { bike: 'road' | 'mtb' | 'trainer' | 'tri', hot: { saddle, bar } } (0…1, rozświetlenie przestawianej części).
// backdrop(c, w, h, floor) — tło w pikselach. Obraz powtarza się dokładnie co obrót korby (koła robią 2,5 obrotu, łańcuch przechodzi 49 ogniw), więc d można zawijać do 360.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FITART = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const P = (x, y) => ({ x, y }), O = P(0, 0), add = (a, b) => P(a.x + b.x, a.y + b.y), sub = (a, b) => P(a.x - b.x, a.y - b.y), mul = (a, k) => P(a.x * k, a.y * k), mid = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), len = a => Math.hypot(a.x, a.y);
  const dir = d => P(Math.cos(d * RAD), Math.sin(d * RAD)), deg = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) / RAD; // kąty w stopniach, od osi x

  // ── obrysy ──
  // punkty [x, y, x, y, …] → krzywe Béziera przez te punkty; styczne ważone odległością, więc nierówne odstępy nie robią fal. Punkt podwójny = ostry róg
  function curve(p, open) {
    const n = p.length / 2, out = [p[0], p[1]], X = i => p[((i + n) % n) * 2], Y = i => p[((i + n) % n) * 2 + 1], D = (i, j) => Math.hypot(X(j) - X(i), Y(j) - Y(i));
    const tan = i => {
      const a = open && !i ? 0 : D(i - 1, i), b = open && i === n - 1 ? 0 : D(i, i + 1), A = a > 0.01 ? i - 1 : i, B = b > 0.01 ? i + 1 : i, L = (A < i ? a : 0) + (B > i ? b : 0) || 1;
      return [(X(B) - X(A)) / L, (Y(B) - Y(A)) / L];
    };
    for (let i = 0; i < (open ? n - 1 : n); i++) {
      const L = D(i, i + 1) / 3; if (L < 0.01) continue;
      const s = tan(i), e = tan((i + 1) % n); out.push(X(i) + s[0] * L, Y(i) + s[1] * L, X(i + 1) - e[0] * L, Y(i + 1) - e[1] * L, X(i + 1), Y(i + 1));
    }
    out.open = !!open; return out;
  }
  // zamknięty kształt; zawsze ten sam kierunek obiegu, żeby suma kilku kształtów w jednej ścieżce nie miała dziur
  function blob(p) {
    let a = 0; const n = p.length; for (let i = 0; i < n; i += 2) a += p[i] * p[(i + 3) % n] - p[(i + 2) % n] * p[i + 1];
    if (a < 0) { const r = []; for (let i = n - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); p = r; }
    return curve(p);
  }
  const flat = a => a.flatMap(p => [p.x, p.y]);
  // układ części: początek A, kierunek d (°), skala k, r — rozciągnięcie wzdłuż kości; pt — punkt tego układu na płótnie
  const turn = (A, d, k, r) => { const a = Math.cos(d * RAD) * k, b = Math.sin(d * RAD) * k; return { x: A.x, y: A.y, a: a * (r || 1), b: b * (r || 1), c: -b, d: a }; }, ID = turn(O, 0, 1);
  const pt = (f, x, y) => P(f.x + f.a * x + f.c * y, f.y + f.b * x + f.d * y);
  // od stawu do stawu; L — długość kości: gdy model daje stawy dalej od siebie (ręka nie sięga), część się wydłuża, zamiast się oderwać
  const frame = (A, B, k, L) => turn(A, deg(A, B), k, L ? Math.max(1, len(sub(B, A)) / L) : 1);
  function trace(c, p, f) {
    const { x, y, a, b, c: e, d } = f; c.moveTo(x + a * p[0] + e * p[1], y + b * p[0] + d * p[1]);
    for (let i = 2; i < p.length; i += 6) c.bezierCurveTo(x + a * p[i] + e * p[i + 1], y + b * p[i] + d * p[i + 1], x + a * p[i + 2] + e * p[i + 3], y + b * p[i + 2] + d * p[i + 3], x + a * p[i + 4] + e * p[i + 5], y + b * p[i + 4] + d * p[i + 5]);
    if (!p.open) c.closePath();
  }
  const fill = (c, col, f, ...q) => { c.fillStyle = col; c.beginPath(); for (const p of q) trace(c, p, f); c.fill(); };
  const line = (c, col, w, f, ...q) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); for (const p of q) trace(c, p, f); c.stroke(); };
  const disc = (c, col, p, r) => { c.fillStyle = col; c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fill(); };
  const rings = (c, col, w, q) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); for (const [p, r] of q) { c.moveTo(p.x + r, p.y); c.arc(p.x, p.y, r, 0, 2 * Math.PI); } c.stroke(); }, ring = (c, col, w, p, r) => rings(c, col, w, [[p, r]]); // okręgi jednym pociągnięciem — tak jest wyraźnie szybciej
  // n zębów na obwodzie, obróconych o a: krótkie odcinki promieniowe, bo przerywana linia na łuku jest droga
  const teeth = (c, col, w, ps, r, n, a) => { c.strokeStyle = col; c.lineWidth = 0.52 * 2 * Math.PI * r / n; c.beginPath(); for (const p of ps) for (let i = 0; i < n; i++) { const b = a + i * 2 * Math.PI / n, x = Math.cos(b), y = Math.sin(b); c.moveTo(p.x + x * (r - w / 2), p.y + y * (r - w / 2)); c.lineTo(p.x + x * (r + w / 2), p.y + y * (r + w / 2)); } c.stroke(); };
  const seg = (c, col, w, a, b) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); };
  // pas biegnący dalej wokół stawu, po zewnętrznej stronie zgięcia: od brzegu jednej kości do brzegu drugiej (kąty w stopniach)
  const bend = (c, col, w, p, r, a, b) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'butt'; c.beginPath(); c.arc(p.x, p.y, r, (a - 1) * RAD, (b + 1) * RAD); c.stroke(); };
  // kończyna z przekrojów [x, przód, tył]; e0, e1 — o ile okrągły koniec wystaje poza staw
  const limb = (S, e0, e1) => {
    const a = S[0], b = S[S.length - 1], q = []; for (const [x, f] of S) q.push(x, f);
    q.push(b[0] + e1 * 0.72, b[1] * 0.69, b[0] + e1, (b[1] + b[2]) / 2, b[0] + e1 * 0.72, b[2] * 0.69); for (const [x, , r] of S.slice().reverse()) q.push(x, r);
    q.push(a[0] - e0 * 0.72, a[2] * 0.69, a[0] - e0, (a[1] + a[2]) / 2, a[0] - e0 * 0.72, a[1] * 0.69); return blob(q);
  };
  // pas cienia albo światła przy krawędzi kończyny od x0 do x1: side 1 — przód, 2 — tył; q — gdzie po drodze kończy się od strony kości (mm od niej), null — szpic;
  // over — o ile wystaje poza obrys (cień o 1 mm, żeby na brzegu nie została jasna nitka)
  const band = (S, side, x0, x1, q, over = 1) => {
    const n = q.length - 1, g = side === 1 ? 1 : -1, X = i => x0 + (x1 - x0) * i / n, r = [];
    const Y = x => { let i = 1; while (i < S.length - 1 && S[i][0] < x) i++; const a = S[i - 1], b = S[i]; return a[side] + (b[side] - a[side]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1) + g * over; };
    const put = (i, y) => { r.push(X(i), y); if ((!i || i === n) && q[i] !== null) r.push(X(i), y); }; // ucięty koniec ma ostre rogi
    for (let i = 0; i <= n; i++) put(i, Y(X(i))); for (let i = n; i >= 0; i--) if (q[i] !== null) put(i, g * q[i]);
    return blob(r);
  };

  // ── ciało (mm przy wzroście 175 cm) ──
  const THIGH = [[0, 82, -78], [70, 89, -82], [150, 90, -80], [230, 84, -73], [300, 73, -61], [355, 61, -52], [395, 55, -48], [425, 53, -47]], SHANK = [[0, 53, -47], [28, 52, -46], [58, 50, -54], [95, 46, -66], [135, 43, -71], [175, 40, -67], [215, 37, -56], [255, 35, -45], [300, 33, -36], [350, 31, -31], [400, 31, -30], [430, 33, -32]];
  const ARM = [[0, 54, -56], [50, 54, -55], [100, 50, -51], [150, 46, -48], [200, 43, -46], [250, 40, -42], [290, 37, -39], [320, 36, -38]], FORE = [[0, 36, -38], [30, 40, -39], [70, 41, -37], [120, 36, -33], [170, 30, -28], [215, 26, -24], [264, 24, -23]];
  const BODY = {
    // skóra zaczyna się węziej, schowana pod nogawką i rękawem — inaczej jej brzeg wystawałby spod materiału
    knee: limb([[165, 78, -68], ...THIGH.slice(3)], 6, 53), shank: limb(SHANK, 50, 28), elbow: limb([[105, 40, -42], ...ARM.slice(3)], 6, 37), fore: limb(FORE, 37, 22), trim: blob([158, 48, 158, 48, 170, 47, 170, 47, 178, 22, 180, -2, 177, -26, 169, -50, 169, -50, 157, -51, 157, -51, 165, -26, 168, -2, 166, 22]),
    kneeDark: band(THIGH, 2, 205, 400, [28, 27, 26, 32, null]), kneeLite: band(THIGH, 1, 205, 425, [79, 74, 63, 53, 49], 0), calf: band(SHANK, 2, 2, 338, [null, 28, 28, 32, 37, 33, 26, null]), shin: band(SHANK, 1, 0, 304, [49, 45, 38, 33, 29, null], 0),
    armDark: band(ARM, 2, 140, 320, [22, 22, 23, 25, 28]), foreDark: band(FORE, 2, 0, 256, [28, 23, 20, 17, 14, null]), foreLite: band(FORE, 1, 14, 244, [null, 34, 29, 22, null], 0),
    shorts: blob([-78, 2, -56, 57, 0, 84, 70, 91, 150, 92, 236, 85, 236, 85, 247, 44, 250, 4, 246, -38, 235, -75, 235, -75, 150, -83, 70, -85, 0, -81, -56, -54]), cuff: blob([221, 87, 221, 87, 236, 85, 236, 85, 247, 44, 250, 4, 246, -38, 235, -75, 235, -75, 220, -77, 220, -77, 231, -38, 235, 4, 232, 44]),
    shortsDark: band(THIGH, 2, 24, 243, [null, 48, 38, 33, 31], 3), shortsLite: band(THIGH, 1, 36, 234, [null, 80, 79, 76, 73], 2),
    sock: blob([306, 34, 306, 34, 301, 0, 306, -37, 306, -37, 350, -33, 400, -32, 432, -33, 450, 0, 432, 34, 400, 33, 350, 33]), sockBand: blob([306, 34, 306, 34, 301, 0, 306, -37, 306, -37, 320, -36, 320, -36, 315, 0, 319, 34, 319, 34]), sockDark: band(SHANK, 2, 312, 440, [16, 15, 15, 17], 2),
    torso: blob([76, 99, 76, 99, 130, 97, 200, 102, 280, 111, 360, 117, 430, 112, 490, 95, 536, 70, 562, 46, 566, 24, 558, -8, 543, -38, 514, -62, 460, -88, 390, -103, 310, -107, 230, -103, 150, -97, 76, -92, 76, -92]),
    side: blob([76, -92, 76, -92, 150, -97, 230, -103, 310, -107, 390, -103, 460, -88, 468, -78, 390, -62, 300, -50, 190, -46, 76, -50, 76, -50]), back: blob([110, 98, 130, 97, 200, 102, 280, 111, 360, 117, 430, 112, 490, 95, 530, 73, 484, 84, 426, 96, 358, 100, 280, 94, 200, 87]), collar: blob([562, 46, 562, 46, 566, 24, 558, -8, 543, -38, 543, -38, 530, -47, 530, -47, 545, -10, 552, 22, 547, 60, 547, 60]),
    shoe: blob([-158, 28, -161, 54, -156, 82, -147, 103, -128, 110, -102, 104, -78, 108, -62, 113, -46, 105, -18, 90, 16, 74, 52, 61, 84, 50, 104, 39, 114, 26, 108, 13, 60, 8, 0, 9, -60, 12, -110, 16, -148, 18]), heel: blob([-158, 28, -161, 54, -156, 82, -147, 103, -130, 110, -121, 84, -114, 48, -98, 15, -148, 18]), toecap: blob([108, 13, 114, 26, 104, 39, 84, 50, 72, 54, 66, 32, 70, 9]),
    lace: curve([-48, 108, -34, 84, -30, 52], true), sole: blob([-160, 30, -158, 15, -120, 6, -60, 3, 0, 2, 50, 3, 94, 7, 114, 20, 112, 26, 98, 17, 50, 13, 0, 13, -60, 15, -120, 19]),
    face: blob([-80, 30, -60, 90, 0, 118, 70, 92, 97, 48, 101, 28, 99, 12, 107, -6, 112, -19, 107, -29, 102, -38, 102, -50, 101, -62, 100, -76, 94, -90, 78, -100, 56, -95, 32, -81, 13, -62, 2, -40, -34, -34, -70, -20]), jaw: blob([13, -62, 32, -81, 56, -95, 78, -100, 95, -90, 70, -86, 44, -72, 24, -52, 10, -26, 2, -40]), ear: blob([-12, 22, 4, 26, 12, 16, 9, 0, 2, -14, -6, -18, -11, -4]),
    lens: blob([60, 33, 104, 34, 108, 18, 103, -2, 86, -8, 68, 4, 60, 18]), shine: blob([88, 28, 100, 29, 90, 0, 80, -2])
  };
  // kaski: zwykły z otworami i czasowy z ogonem; otwory idą równolegle do skorupy
  const CAP = { shell: blob([107, 39, 116, 57, 109, 88, 84, 118, 44, 140, -4, 150, -54, 144, -98, 122, -131, 90, -147, 60, -148, 44, -133, 26, -114, 4, -97, -8, -75, 0, -51, 18, -26, 31, 10, 35, 50, 37, 84, 40]), dark: blob([-148, 44, -133, 26, -114, 4, -97, -8, -75, 0, -51, 18, -26, 31, 10, 35, 50, 37, 84, 40, 107, 39, 112, 48, 84, 53, 40, 51, -10, 49, -52, 40, -84, 28, -116, 34]), peak: blob([74, 80, 106, 74, 136, 62, 152, 50, 151, 45, 130, 50, 106, 51, 78, 60]), straps: [curve([28, 36, 20, -6, 16, -40, 48, -88], true), curve([-34, 24, 16, -40], true)], temple: curve([64, 24, 0, 17], true), vents: [] };
  const vent = (k, a0, a1, w) => { const q = [], n = 6, at = (r, a) => [-14 + Math.cos(a * RAD) * 130 * r, 36 + Math.sin(a * RAD) * 114 * r], h = i => w * Math.sin(Math.PI * Math.pow(i / n, 0.55)) / 2, A = i => a0 + (a1 - a0) * i / n; for (let i = 0; i <= n; i++) q.push(...at(k + h(i), A(i))); for (let i = n - 1; i > 0; i--) q.push(...at(k - h(i), A(i))); return blob(q); };
  CAP.vents.push(vent(0.79, 30, 100, 0.12), vent(0.78, 108, 160, 0.11), vent(0.51, 14, 112, 0.16), vent(0.52, 124, 172, 0.13));
  const AERO = { shell: blob([108, 39, 118, 58, 110, 92, 82, 122, 36, 141, -20, 142, -80, 122, -140, 84, -190, 44, -206, 24, -190, 12, -150, 4, -112, -10, -80, -22, -40, -28, -8, -34, 16, -22, 26, 6, 40, 34, 84, 42]), dark: blob([-206, 24, -190, 12, -150, 4, -112, -10, -80, -22, -40, -28, -8, -34, 16, -22, 26, 6, 40, 34, 26, 30, 8, 8, -30, 0, -80, 6, -130, 20]), visor: blob([40, 36, 84, 44, 112, 46, 116, 24, 110, -2, 92, -14, 66, -8, 44, 12]), shine: curve([104, 34, 92, 14, 74, 2], true), strap: curve([6, -28, 24, -58, 50, -89], true) };
  const HAND = { // w układzie kierownicy (road, mtb) albo przedramienia (tri); palce — linie od kostek do końców
    road: { palm: blob([58, 42, 64, 62, 96, 72, 134, 75, 158, 64, 168, 38, 160, 6, 138, -12, 112, -6, 92, 8, 74, 13, 60, 24]), fingers: [[142, 56, 168, 34, 175, -4], [127, 48, 151, 20, 156, -15], [112, 40, 133, 10, 136, -20], [98, 32, 115, 4, 116, -18]] },
    mtb: { palm: blob([-40, 44, -10, 62, 22, 55, 44, 31, 49, -2, 37, -30, 12, -42, -12, -36, -28, -14, -40, 10]), fingers: [[34, 34, 44, 0, 28, -30, -4, -34]] },
    tri: { palm: blob([-6, 26, 30, 36, 62, 39, 88, 26, 96, 2, 86, -24, 58, -34, 26, -30, -6, -24]), fingers: [[76, 30, 90, 2, 74, -26], [59, 32, 73, 2, 57, -29], [42, 30, 56, 1, 41, -27]] }
  };
  for (const k in HAND) HAND[k].fingers = HAND[k].fingers.map(p => curve(p, true));

  // ── kolory ──
  const mix = (a, b, t) => { if (!(t > 0)) return a; const n = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), A = n(a), B = n(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * Math.min(1, t)).toString(16).padStart(2, '0')).join(''); };
  const NEAR = { skin: '#ab8877', skinDark: '#866759', skinLite: '#c6a695', jersey: '#436d96', jerseyDark: '#345778', jerseyLite: '#6694be', sleeve: '#4c79a4', trim: '#8db3d6', shorts: '#2a4059', shortsDark: '#1f3146', shortsLite: '#3c5977', cuff: '#456586', sock: '#a3b7ca', sockDark: '#8298ae', shoe: '#6d89a4', shoeDark: '#557089', sole: '#1a242f', glove: '#5b81a8', gloveDark: '#41627f', metal: '#a6b5c4' };
  const FAR = {}; for (const k in NEAR) FAR[k] = mix(NEAR[k], '#121c27', 0.58); // dalsza strona: to samo, ale w cieniu
  const BIKE = { frame: '#8b80c2', light: '#b9acef', dark: '#5f568c', metal: '#a6b5c4', metalDark: '#66778a', tyre: '#2d3945', edge: '#43515f', rim: '#1f2933', spoke: '#5b6b7b', black: '#202a35', tape: '#2f3c4a', hood: '#3c4b5b', tick: '#2b3846', knob: '#7fa9cc', hot: '#8fc7ee', chain: '#66778a' };

  // ── rowery ── oś sterowa (punkt i kierunek w górę), przednie koło, widelec (crown), góra główki (head) i góra rury podsiodłowej (seat, mm od suportu): na tyle nisko, żeby sztyca i kolumna wystawały przy najniższych ustawieniach
  const R = 339, FLOOR = -270, REAR = P(-404, 70), up = d => P(-Math.cos(d * RAD), Math.sin(d * RAD));
  const GEO = { road: { front: P(588, 70), base: P(545, 57), axis: up(73), crown: 402, head: 505, seat: 425 }, mtb: { front: P(690, 70), base: P(648, 55), axis: up(70.5), crown: 458, head: 545, seat: 400 }, tri: { front: P(588, 70), base: P(545, 57), axis: up(73), crown: 402, head: 470, seat: 415 }, trainer: { base: P(545, 57), axis: up(73), crown: 200, head: 480, seat: 425 } };
  const onAxis = (g, y) => add(g.base, mul(g.axis, (y - g.base.y) / g.axis.y));

  // koła mówią, co to za rower: szosa z niską obręczą, MTB z klockami, tri z pełnym dyskiem z tyłu i wysokim stożkiem z przodu. Oba naraz, warstwa po warstwie
  function wheels(c, front, a, kind) {
    const mtb = kind === 'mtb', tri = kind === 'tri', t = mtb ? 50 : 24, r = R - t, depth = mtb ? 22 : tri ? 78 : 38, both = [REAR, front], open = tri ? [front] : both, on = (p, b, q) => P(p.x + Math.cos(b) * q, p.y + Math.sin(b) * q), lag = p => p === front ? a + 0.4 : a;
    c.lineCap = 'butt'; rings(c, BIKE.tyre, t, both.map(p => [p, R - t / 2])); if (mtb) teeth(c, BIKE.edge, 9, both, R - 4, 84, a);
    if (tri) { disc(c, BIKE.rim, REAR, r); c.fillStyle = '#2a3642'; c.beginPath(); for (let i = 0; i < 4; i++) { const b = a + i * Math.PI / 2; c.moveTo(REAR.x, REAR.y); c.arc(REAR.x, REAR.y, r - 6, b, b + 24 * RAD); c.closePath(); } c.fill(); }
    // szprychy w ośmiu grupach: równy wachlarz przy szybkim kręceniu wyglądałby, jakby stał albo kręcił się wstecz
    c.strokeStyle = BIKE.spoke; c.lineWidth = 2.6; c.beginPath();
    for (const p of open) for (let i = 0; i < 8; i++) for (const j of [-1, 0, 1]) { const b = lag(p) + (i * 45 + j * 10) * RAD, m = on(p, b - j * 75 * RAD, 20), e = on(p, b, r - depth + 2); c.moveTo(m.x, m.y); c.lineTo(e.x, e.y); }
    c.stroke(); rings(c, BIKE.rim, depth, open.map(p => [p, r - depth / 2])); rings(c, BIKE.edge, 2.7, [...both.map(p => [p, R - 2]), ...open.flatMap(p => [[p, r - 1], [p, r - depth]]), ...(tri ? [[REAR, r - 2], [REAR, 92]] : [])]);
    if (!mtb) { c.strokeStyle = '#4b5b6b'; c.lineWidth = depth * 0.2; c.beginPath(); for (const p of open) for (const b of [lag(p), lag(p) + Math.PI]) { const m = on(p, b, r - depth * 0.52); c.moveTo(m.x, m.y); c.arc(p.x, p.y, r - depth * 0.52, b, b + 0.42); } c.stroke(); } // jasne kreski na obręczy pokazują obrót
    disc(c, BIKE.metalDark, front, 17); disc(c, BIKE.black, front, 7);
  }
  // rura o różnej grubości na końcach i jasna kreska wzdłuż jej górnej krawędzi (od t0 do t1 długości)
  function tube(a, b, ra, rb) {
    const d = sub(b, a), L = len(d), u = mul(d, 1 / L), n = P(-u.y, u.x), e = (p, r, s, k) => add(p, add(mul(n, r * s), mul(u, r * k)));
    return blob(flat([e(a, ra, 1, 0), e(a, ra, 1, 0), e(b, rb, 1, 0), e(b, rb, 1, 0), e(b, rb, 0.7, 0.7), e(b, rb, 0, 1), e(b, rb, -0.7, 0.7), e(b, rb, -1, 0), e(b, rb, -1, 0), e(a, ra, -1, 0), e(a, ra, -1, 0), e(a, ra, -0.7, -0.7), e(a, ra, 0, -1), e(a, ra, 0.7, -0.7)]));
  }
  function gloss(a, b, ra, rb, t0, t1) { const d = sub(b, a), L = len(d), up = d.x < 0 ? -1 : 1, n = P(-d.y / L * up, d.x / L * up), e = t => add(mid(a, b, t), mul(n, (ra + (rb - ra) * t) * 0.55)); return curve(flat([e(t0), e(t1)]), true); }
  const FRAMES = {};
  function frameOf(kind, q) { // rama liczona raz na odmianę: nie zależy od ustawienia, tylko od kąta rury podsiodłowej
    const key = kind + q.kind; if (FRAMES[key]) return FRAMES[key];
    const g = GEO[kind], aero = kind === 'tri', mtb = kind === 'mtb', S = t => mul(q.tube, t), hb = onAxis(g, g.crown + 6), ht = onAxis(g, g.head - (aero ? 15 : 12)), o = { main: [], dark: [], light: [] };
    const T = (to, a, b, ra, rb, l) => { o[to].push(tube(a, b, ra, rb)); if (l) o.light.push(gloss(a, b, ra, rb, l[0], l[1])); };
    T('main', O, add(hb, mul(g.axis, aero ? 30 : 26)), aero ? 34 : mtb ? 27 : 24, aero ? 24 : 21, [0.12, 0.9]); // dolna
    T('main', S(g.seat - (mtb ? 34 : 24)), onAxis(g, g.head - (aero ? 26 : 28)), mtb ? 17 : 16, mtb ? 20 : 18, [0.1, 0.92]); // górna
    T('main', O, S(g.seat - (aero ? 12 : 8)), aero ? 28 : 20, aero ? 22 : 18); T('main', hb, ht, aero ? 28 : 24, aero ? 25 : 22, [0.08, 0.92]); // podsiodłowa i główka
    T('dark', O, REAR, 14, 10); T('dark', S(g.seat - (mtb ? 60 : aero ? 170 : 110)), REAR, 9, 8); // tylny trójkąt
    if (mtb) { T('dark', onAxis(g, g.crown - 157), g.front, 23, 15); T('dark', onAxis(g, g.crown - 14), onAxis(g, g.crown + 6), 19, 19); } else T('dark', hb, g.front, aero ? 27 : 20, 9); // widelec
    return FRAMES[key] = o;
  }
  function bikeFrame(c, kind, g, q) {
    const o = frameOf(kind, q); c.lineCap = 'round';
    if (kind === 'mtb') { const a = onAxis(g, g.crown), b = onAxis(g, g.crown - 175), v = P(-g.axis.y * 8, g.axis.x * 8); seg(c, BIKE.metal, 30, a, b); seg(c, '#7d8c9c', 6, add(a, v), add(b, v)); } // amortyzator: jasne golenie wchodzą w grubsze lagi
    fill(c, BIKE.dark, ID, ...o.dark); fill(c, BIKE.frame, ID, ...o.main); line(c, BIKE.light, 4.5, ID, ...o.light); disc(c, BIKE.frame, O, 31);
  }
  const HOUSE = blob([-62, 6, -44, 50, 10, 76, 120, 130, 230, 190, 330, 206, 430, 166, 492, 84, 500, -20, 452, -112, 366, -160, 262, -156, 150, -110, 30, -66, -38, -48]), LEGS = [tube(P(-30, -20), P(-392, FLOOR + 30), 34, 20), tube(P(420, 96), onAxis(GEO.trainer, 120), 40, 24)];
  function trainerBody(c, g, q, a) { // trenażer: podstawa, obudowa z kołem zamachowym i dwa słupki
    const F = P(322, 24), low = onAxis(g, FLOOR + 34), ht = onAxis(g, g.head);
    c.lineCap = 'round'; seg(c, '#28343f', 24, P(-392, FLOOR + 24), P(low.x, FLOOR + 24)); fill(c, BIKE.dark, ID, ...LEGS); fill(c, BIKE.frame, ID, tube(low, ht, 27, 24), tube(O, mul(q.tube, g.seat - 6), 27, 23)); line(c, BIKE.light, 4.5, ID, gloss(low, ht, 27, 24, 0.5, 0.96));
    for (const x of [-392, low.x]) { seg(c, '#36434f', 30, P(x - 46, FLOOR + 20), P(x + 46, FLOOR + 20)); for (const s of [-39, 39]) seg(c, BIKE.black, 10, P(x + s - 9, FLOOR + 5), P(x + s + 9, FLOOR + 5)); }
    fill(c, '#2a3743', ID, HOUSE); line(c, '#435262', 4, ID, HOUSE); disc(c, '#141c25', F, 146); ring(c, BIKE.metalDark, 26, F, 128); ring(c, '#8494a5', 4, F, 139);
    c.strokeStyle = '#4a5968'; c.lineWidth = 20; c.lineCap = 'butt'; c.beginPath(); for (let i = 0; i < 6; i++) { const u = dir(a / RAD + i * 60); c.moveTo(F.x + u.x * 30, F.y + u.y * 30); c.lineTo(F.x + u.x * 118, F.y + u.y * 118); } c.stroke();
    disc(c, BIKE.metalDark, F, 36); disc(c, BIKE.frame, F, 13);
  }
  function drive(c, a, trainer) { // napęd: kaseta, łańcuch (ogniwa jadą z zębami tarczy), tarcza z pająkiem
    const r = 99, N = 49, link = 2 * Math.PI * r / N; c.lineCap = 'butt';
    if (!trainer) {
      const T = P(-370, -56), G = P(-394, 6); disc(c, '#4b5b6b', REAR, 46); rings(c, BIKE.black, 2.5, [[REAR, 38], [REAR, 29]]); disc(c, BIKE.metalDark, REAR, 19); disc(c, BIKE.black, REAR, 8);
      c.setLineDash([link * 0.62, link * 0.38]); c.lineDashOffset = -a * r; seg(c, BIKE.chain, 6.5, P(REAR.x + 2, REAR.y + 38), P(3, r)); seg(c, BIKE.chain, 6.5, P(-3, -r), P(T.x, T.y - 13)); c.setLineDash([]);
      c.lineCap = 'round'; seg(c, '#4b5b6b', 13, G, T); disc(c, BIKE.metalDark, G, 11); disc(c, BIKE.metalDark, T, 11); disc(c, BIKE.black, G, 4); disc(c, BIKE.black, T, 4); c.lineCap = 'butt';
    }
    ring(c, BIKE.metalDark, 9, O, r - 7); teeth(c, BIKE.metalDark, 6, [O], r - 1, N, -a);
    c.strokeStyle = '#4f5f70'; c.lineWidth = 17; c.beginPath(); for (let i = 0; i < 4; i++) { const b = Math.PI / 2 - a + (i * 90 + 45) * RAD; c.moveTo(0, 0); c.lineTo(Math.cos(b) * (r - 8), Math.sin(b) * (r - 8)); } c.stroke();
  }
  const CRANK = tube(O, P(172.5, 0), 20, 13), PEDAL = blob([-40, 3, -43, -7, -12, -14, 30, -12, 45, -4, 41, 3, 0, 5]);
  function crank(c, L, C, near) { // korba i pedał; pedał bez stopy (noga nie sięga) opada swobodnie
    const free = Math.min(1, len(sub(L.foot, L.pedal)) / 25); fill(c, near ? BIKE.metal : '#3a4754', turn(O, deg(O, L.pedal), 1), C === 172.5 ? CRANK : tube(O, P(C, 0), 20, 13));
    if (near) { disc(c, '#4f5f70', O, 15); disc(c, BIKE.black, O, 6); }
    fill(c, near ? '#4a5968' : '#2b3641', turn(L.pedal, L.tilt - (L.tilt + 14) * free, 1), PEDAL); disc(c, (near ? NEAR : FAR).metal, L.pedal, 7);
  }

  // ── części do ustawiania ── ruchome elementy są jasne, z podziałką co 10 mm (dłuższa kreska co 50), która wyjeżdża z obejmy razem z nimi; pokrętła mówią, gdzie się luzuje
  function ticks(c, A, u, L, w) { // A — koniec na ruchomej części, u — kierunek, L — długość, w — pół szerokości
    const n = Math.floor(L / 10), v = P(-u.y * w, u.x * w); if (n < 1) return; c.strokeStyle = BIKE.tick; c.lineWidth = 2.2; c.lineCap = 'butt'; c.beginPath();
    for (let i = 1; i <= n; i++) { const p = add(A, mul(u, i * 10)), r = i % 5 ? -0.2 : 0.7; c.moveTo(p.x - v.x, p.y - v.y); c.lineTo(p.x + v.x * r, p.y + v.y * r); } c.stroke();
  }
  function collar(c, p, u, w, side) { // obejma z pokrętłem po stronie side
    const v = P(-u.y, u.x), a = add(p, mul(v, -w)), b = add(p, mul(v, w)), k = add(p, mul(v, side * (w + 9))); c.lineCap = 'butt';
    seg(c, BIKE.black, 22, a, b); seg(c, '#4a5968', 4, add(a, mul(u, 8)), add(b, mul(u, 8))); seg(c, BIKE.metalDark, 9, add(p, mul(v, side * w)), k); disc(c, BIKE.knob, k, 10);
  }
  // ruchoma rura: metal, jasna kreska i kolor rozświetlenia
  const shaft = (c, hot, w, a, b, hi) => { seg(c, mix(BIKE.metal, BIKE.hot, hot), w, a, b); c.lineCap = 'butt'; seg(c, mix('#c6d2de', '#ffffff', hot), 4, add(a, hi), add(b, hi)); };
  const halo = (c, hot, f) => { if (hot > 0) { c.globalAlpha = 0.16 * Math.min(1, hot); f(62); f(40); c.globalAlpha = 1; } }; // rozświetlenie bez filtrów: dwa szerokie, przezroczyste obrysy
  const SADDLE = blob([-135, -6, -130, 8, -100, 11, -60, 5, -10, 0, 60, 0, 112, -1, 133, -7, 135, -17, 118, -24, 70, -27, 20, -33, -40, -44, -92, -50, -124, -34]), TOP = curve([-128, 5, -100, 8, -60, 2, -10, -3, 60, -3, 112, -4, 130, -9], true), RAIL = curve([-104, -42, -88, -56, -68, -59, 96, -59, 112, -50, 120, -26], true);
  const clampOf = q => mul(q.tube, (q.saddle.y - 60) / q.tube.y);
  function post(c, g, q, hot) { // sztyca wysuwa się z rury podsiodłowej
    const top = clampOf(q), bot = mul(q.tube, g.seat - 7); c.lineCap = 'butt'; halo(c, hot, w => seg(c, BIKE.hot, w, bot, top));
    shaft(c, hot, 28, bot, top, P(q.tube.y * 9, -q.tube.x * 9)); ticks(c, top, mul(q.tube, -1), len(top) - g.seat - 14, 14); collar(c, mul(q.tube, g.seat), q.tube, 23, 1);
  }
  function saddle(c, q, hot) { // siodło jeździ na prętach, jarzmo sztycy stoi
    const f = turn(q.saddle, 0, 1), top = clampOf(q), y = q.saddle.y - 59; c.lineCap = 'round'; halo(c, hot, w => line(c, BIKE.hot, w - 14, f, SADDLE));
    line(c, mix(BIKE.metal, BIKE.hot, hot), 8, f, RAIL); ticks(c, P(q.saddle.x - 70, y), P(1, 0), 160, 4);
    c.lineCap = 'round'; seg(c, '#4a5968', 22, P(top.x - 13, y), P(top.x + 13, y)); disc(c, BIKE.knob, P(top.x, y), 6.5);
    fill(c, mix('#364453', BIKE.hot, hot * 0.75), f, SADDLE); line(c, mix('#6b7e92', '#ffffff', hot * 0.7), 5, f, TOP);
  }
  function column(c, g, q, hot) { // kolumna wysuwa się z główki wzdłuż osi sterowej, mostek w poziomie; przy najniższej kierownicy obejma mostka zjeżdża na samą główkę
    const y = q.bar.y - 5, t = onAxis(g, y), b = onAxis(g, Math.min(g.head - 10, y - 4)), B = P(q.bar.x, y), L = (y - g.head) / g.axis.y, s = B.x < t.x ? -1 : 1;
    c.lineCap = 'butt'; halo(c, hot, w => { seg(c, BIKE.hot, w, b, t); seg(c, BIKE.hot, w, P(t.x - 20, y), B); });
    if (L > 0) { shaft(c, hot, 27, b, t, P(g.axis.y * 8, -g.axis.x * 8)); ticks(c, t, mul(g.axis, -1), L - 14, 13.5); } if (L > 8 || L < -40) collar(c, onAxis(g, g.head), g.axis, 26, -1);
    c.lineCap = 'round'; shaft(c, hot, 24, P(t.x - 16 * s, y), B, P(0, 7)); ticks(c, B, P(-s, 0), Math.abs(B.x - t.x) - 18, 12 * s);
    c.lineCap = 'round'; seg(c, '#4a5968', 38, add(t, mul(g.axis, -9)), add(t, mul(g.axis, 9))); disc(c, BIKE.knob, t, 9);
  }
  const DROP = curve([0, 0, 46, 3, 80, -6, 98, -38, 93, -84, 64, -116, 26, -125, -22, -128], true), HOOD = blob([56, 13, 96, 21, 132, 33, 154, 58, 170, 61, 177, 44, 165, 10, 147, -17, 120, -24, 96, -17, 66, -14]), LEVER = blob([150, 14, 172, 2, 184, -34, 178, -76, 161, -110, 151, -108, 164, -76, 169, -38, 156, -10, 144, -2]);
  const DROP_LITE = curve([8, 9, 46, 11, 84, 2, 105, -36], true), BULL = curve([0, 0, 60, -4, 110, -20, 156, -24], true), BULL_LITE = curve([20, 7, 62, 5, 112, -11, 156, -15], true), BRAKE = curve([150, -24, 170, -46, 168, -84], true);
  function bars(c, q, J, near, hot, off) {
    const f = turn(add(q.bar, off), 0, 1), k = near ? NEAR : FAR, tape = near ? mix(BIKE.tape, BIKE.hot, hot * 0.75) : '#1f2933', edge = mix('#4a5a6b', '#ffffff', hot * 0.6); c.lineCap = 'round';
    if (q.kind === 'road') { if (near) halo(c, hot, w => line(c, BIKE.hot, w, f, DROP)); fill(c, k.metal, f, LEVER); line(c, tape, 28, f, DROP); if (near) line(c, edge, 4, f, DROP_LITE); fill(c, near ? mix(BIKE.hood, BIKE.hot, hot * 0.75) : '#222d38', f, HOOD); }
    else if (q.kind === 'mtb') { if (near) { halo(c, hot, w => disc(c, BIKE.hot, f, w / 2 + 14)); seg(c, k.metal, 10, pt(f, 26, -16), pt(f, 76, -44)); disc(c, tape, f, 18); } }
    else { // lemondka: kierownica bazowa, wsporniki, podłokietnik i rura do dłoni
      const s = q.h / 1750, g = frame(add(J.elbow, off), add(J.wrist, off), 1), L = q.L.forearm, arms = near ? '#4a5968' : '#2b3641'; if (near) halo(c, hot, w => line(c, BIKE.hot, w, f, BULL));
      line(c, k.metal, 9, f, BRAKE); line(c, tape, 26, f, BULL); if (near) line(c, edge, 4, f, BULL_LITE); seg(c, arms, 20, pt(f, -4, 6), pt(g, 6, -58 * s)); seg(c, arms, 16, pt(f, 24, 4), pt(g, 62, -56 * s));
      line(c, near ? mix('#8796a6', BIKE.hot, hot) : '#36434f', 19, g, curve([-24, -60 * s, L * 0.5, -58 * s, L - 6, -50 * s, L + 46, -22 * s, L + 82, 40 * s], true)); line(c, near ? BIKE.black : '#18212a', 17, g, curve([-34, -32 * s, -10, -45 * s, 40, -47 * s, 96, -44 * s], true));
    }
    if (near && q.kind !== 'mtb') { disc(c, '#4a5968', f, 17); disc(c, BIKE.knob, f, 6.5); }
  }

  // ── człowiek ──
  // noga i but; gdy noga nie sięga pedału, kostka jest na końcu prostej nogi, a but wisi razem z nią nad pedałem. But liczony od kostki i palców, nie od pedału,
  // więc jest wszystko jedno, czy model zostawia wtedy stopę na pedale, czy sam ją podniósł. W układzie buta: oś pedału (0, 0), kostka (−95, 95), palce (85, −8)
  function legOf(q, d) {
    const p = q.at(d), v = sub(p.ankle, q.H), ankle = p.over ? add(q.H, mul(v, Math.min(1, (q.L.thigh + q.L.shank) / len(v)))) : p.ankle, tilt = deg(p.ankle, p.toe) + Math.atan2(103, 180) / RAD;
    return { knee: p.knee, ankle, pedal: p.pedal, tilt, foot: pt(turn(ankle, tilt, q.h / 1750), 95, -95) };
  }
  // dalsza strona (k = FAR) ma tylko kształt i cień: mniej malowania, a głębia czytelniejsza
  function leg(c, q, L, k) {
    const s = q.h / 1750, near = k === NEAR, T = frame(q.H, L.knee, s), S = frame(L.knee, L.ankle, s), F = turn(L.foot, L.tilt, s);
    fill(c, k.skin, T, BODY.knee); fill(c, k.skinDark, T, BODY.kneeDark); fill(c, k.skin, S, BODY.shank); fill(c, k.skinDark, S, BODY.calf); // podudzie na udzie, więc jego cień wchodzi w dół podkolanowy
    if (near) { fill(c, k.skinLite, S, BODY.shin); fill(c, k.skinLite, T, BODY.kneeLite); bend(c, k.skinLite, 4.2 * s, L.knee, 51 * s, deg(L.knee, L.ankle) + 90, deg(q.H, L.knee) + 90); }
    fill(c, k.sock, S, BODY.sock); if (near) fill(c, k.sockDark, S, BODY.sockDark); fill(c, k.trim, S, BODY.sockBand);
    fill(c, k.shoe, F, BODY.shoe); if (near) { fill(c, k.shoeDark, F, BODY.heel, BODY.toecap); c.lineCap = 'round'; line(c, k.shoeDark, 5 * s, F, BODY.lace); disc(c, k.trim, pt(F, -4, 62), 8 * s); } fill(c, k.sole, F, BODY.sole);
    fill(c, k.shorts, T, BODY.shorts); fill(c, k.shortsDark, T, BODY.shortsDark); if (near) fill(c, k.shortsLite, T, BODY.shortsLite); fill(c, k.cuff, T, BODY.cuff);
  }
  function arm(c, q, S, E, W, k, off, T) {
    const s = q.h / 1750, near = k === NEAR, A = frame(S, E, s, q.L.arm), B = frame(E, W, s, q.L.forearm), hand = HAND[q.kind], f = q.kind === 'tri' ? turn(W, deg(E, W), s) : turn(add(q.bar, off), 0, 1);
    fill(c, k.skin, A, BODY.elbow); fill(c, k.skin, B, BODY.fore); if (near) fill(c, k.skinLite, B, BODY.foreLite);
    fill(c, k.skinDark, A, BODY.armDark); fill(c, k.skinDark, B, BODY.foreDark); bend(c, k.skinDark, 10 * s, E, 33 * s, deg(S, E) - 90, deg(E, W) - 90);
    c.lineCap = 'round'; fill(c, k.glove, f, hand.palm); if (near) for (const p of hand.fingers) { line(c, k.gloveDark, 22, f, p); line(c, k.glove, 17, f, p); } else line(c, k.glove, 20, f, ...hand.fingers);
    c.lineCap = 'butt'; seg(c, k.gloveDark, 11 * s, pt(B, 258, 22), pt(B, 258, -21)); if (q.kind === 'mtb' && near) { disc(c, BIKE.black, f, 15); ring(c, BIKE.metalDark, 4, f, 13); } // koniec chwytu wystaje z dłoni
    // rękaw raglanowy: jaśniejszy klin od kołnierza po pachę, dzięki czemu ręka odcina się od tułowia bez obrysu.
    // t — kąt ręki względem tułowia: gdy ręka idzie do przodu, bark zachodzi na szyję, a pacha zostaje przy tułowiu
    const t = ((deg(S, E) - deg(q.H, S) + 540) % 360) - 180, top = pt(T, 556, 46), front = 42.6 - t > 82 ? add(S, mul(dir(deg(S, E) + Math.max(-41 - t, 72)), 53 * s)) : null;
    const pit = 91 * Math.sin((-118.8 - t) * RAD) < -56 ? pt(T, 462, -80) : pt(A, 76, -56), seam = add(mid(top, pit, 0.5), P((pit.y - top.y) * 0.1, (top.x - pit.x) * 0.1)), cuff = [[170, 47], [170, 47], [178, 22], [180, -2], [177, -26], [169, -50], [169, -50], [120, -52]].map(v => pt(A, ...v));
    fill(c, k.sleeve, ID, blob(flat([top, top, ...(front ? [front, front] : []), pt(A, 84, 54), pt(A, 140, 49), ...cuff, pit, pit, seam]))); fill(c, k.trim, A, BODY.trim);
  }
  function trunk(c, q, S, T) {
    const s = q.h / 1750, k = NEAR, th = deg(q.H, S), H = turn(add(S, mul(dir(clamp(17 + 0.72 * th, 20, 82)), 187 * s)), -4, s); // głowa: szyja prostuje się wolniej niż tułów, a wzrok zostaje przed siebie
    const n1 = pt(T, 552, 52), n2 = pt(H, -72, 4), n3 = pt(H, 36, -80), n4 = pt(T, 540, -36); // szyja: kark od koszulki do kasku, gardło od brody do kołnierza; wchodzi pod żuchwę
    fill(c, k.skinDark, ID, blob(flat([n1, n1, add(mid(n1, n2, 0.5), P(5 * s, 0)), n2, n2, pt(H, 20, 10), pt(H, 44, -40), n3, n3, add(mid(n3, n4, 0.5), P(-9 * s, 5 * s)), n4, n4])));
    fill(c, k.jersey, T, BODY.torso); fill(c, k.jerseyDark, T, BODY.side); fill(c, k.jerseyLite, T, BODY.back); fill(c, k.jerseyDark, T, BODY.collar);
    fill(c, k.skin, H, BODY.face); fill(c, k.skinDark, H, BODY.jaw); c.lineCap = 'round';
    if (q.kind === 'tri') { fill(c, '#cad8e6', H, AERO.shell); fill(c, '#9fb3c7', H, AERO.dark); fill(c, '#1b2938', H, AERO.visor); line(c, '#4f7296', 5 * s, H, AERO.shine); line(c, '#34485d', 5 * s, H, AERO.strap); }
    else {
      fill(c, k.skinDark, H, BODY.ear); line(c, '#33475c', 5 * s, H, ...CAP.straps); line(c, '#22303f', 5 * s, H, CAP.temple); fill(c, '#1b2938', H, BODY.lens); fill(c, '#4f7296', H, BODY.shine);
      fill(c, '#d3dfea', H, CAP.shell); fill(c, '#a9bccf', H, CAP.dark); fill(c, '#3a5068', H, ...CAP.vents); if (q.kind === 'mtb') fill(c, '#8ea3b8', H, CAP.peak);
    }
    // miednica: tył okrągły, spód płasko na siodle, góra na linii pasa; obraca się z tułowiem, a siedzisko zostaje na miejscu
    const a0 = th + 80, back = [], rim = [], at = (b, r) => add(q.H, mul(dir(b), r * s));
    for (let i = 0; i <= 5; i++) { const b = a0 + (256 - a0) * i / 5; back.push(at(b, 100 + 7 * Math.sin(clamp((b - 130) / 110, 0, 1) * Math.PI))); if (i && i < 5) rim.unshift(at(a0 + 4 + (232 - a0) * i / 5, 101)); }
    fill(c, k.shorts, ID, blob(flat([pt(T, 90, 100), pt(T, 90, 100), ...back, add(q.H, P(56 * s, -84 * s)), pt(T, 34, -88), pt(T, 90, -93), pt(T, 90, -93), pt(T, 98, -40), pt(T, 100, 30)])));
    fill(c, k.shortsLite, ID, blob(flat([...back.slice(0, 5), ...rim]))); // jasna krawędź pośladka odcina ciemne spodenki od tła
    line(c, k.cuff, 7 * s, ID, curve(flat([pt(T, 92, 97), pt(T, 100, 30), pt(T, 98, -40), pt(T, 91, -90)]), true));
  }

  function paint(c, q, d, st) {
    const kind = GEO[st && st.bike] ? st.bike : q.kind, g = GEO[kind], hot = Object.assign({ saddle: 0, bar: 0 }, st && st.hot), n = legOf(q, d), f = legOf(q, d + 180), J = q.at(d), S = J.shoulder, E = J.elbow, W = J.wrist, T = frame(q.H, S, q.h / 1750);
    const a = -d * 2.5 * RAD, tr = kind === 'trainer', off = P(-18, -8); // a — obrót kół; off — o tyle dalsza ręka i kierownica są niżej i bliżej środka, jak na zdjęciu z boku
    c.save(); c.lineJoin = 'round'; c.fillStyle = 'rgba(4,7,11,.45)'; c.beginPath(); for (const x of tr ? [-392, 636] : [REAR.x, g.front.x]) { c.moveTo(x + 120, FLOOR); c.ellipse(x, FLOOR, 120, 9, 0, 0, 7); } c.fill();
    // od najdalszego do najbliższego
    bars(c, q, J, false, hot.bar, off); arm(c, q, add(S, P(-6, -14)), add(E, P(-16, -16)), add(W, off), FAR, off, T); crank(c, f, q.C, false); leg(c, q, f, FAR);
    if (tr) trainerBody(c, g, q, a); else { wheels(c, g.front, a, kind); bikeFrame(c, kind, g, q); }
    post(c, g, q, hot.saddle); column(c, g, q, hot.bar); drive(c, d * RAD, tr);
    trunk(c, q, S, T); saddle(c, q, hot.saddle); crank(c, n, q.C, true); leg(c, q, n, NEAR); bars(c, q, J, true, hot.bar, O); arm(c, q, S, E, W, NEAR, O, T);
    c.restore();
  }
  // tło sceny w pikselach (y w dół): ciemne jak strona, z miękkim światłem za kolarzem i plamą światła na podłodze; przy brzegach gaśnie do koloru strony
  function backdrop(c, w, h, floor) {
    const x = w * 0.48, light = (y, rx, ry, y0, y1, stops) => { const k = ry / rx, g = c.createRadialGradient(0, 0, 0, 0, 0, ry); stops.forEach(([t, col]) => g.addColorStop(t, col)); c.save(); c.translate(x, y); c.scale(1 / k, 1); c.fillStyle = g; c.fillRect(-x * k, y0 - y, w * k, y1 - y0); c.restore(); }; // eliptyczna plama: szerokość ograniczona wysokością, żeby na szerokim ekranie światło zostało przy rowerze
    c.save(); c.fillStyle = '#0b1016'; c.fillRect(0, 0, w, h);
    light(h * 0.46, Math.min(w * 0.64, h * 1.15), h * 0.82, 0, floor, [[0, '#2a3c50'], [0.4, '#1e2b39'], [0.75, '#121a24'], [1, '#0b1016']]);
    c.fillStyle = '#0d131a'; c.fillRect(0, floor, w, h - floor); light(floor, Math.min(w * 0.6, h * 1.1), Math.max(h - floor, h * 0.08) * 1.25, floor, h, [[0, 'rgba(58,78,100,.6)'], [0.5, 'rgba(48,65,84,.3)'], [1, 'rgba(40,54,70,0)']]);
    light(floor, Math.min(w * 0.6, h * 1.1), h, floor, floor + Math.max(1, h / 330), [[0, 'rgba(110,138,168,.55)'], [1, 'rgba(110,138,168,0)']]); c.restore();
  }
  return { paint, backdrop };
});
