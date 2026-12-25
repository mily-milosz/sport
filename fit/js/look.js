// Ironroad · Bike fit — wygląd „Telemetria” (wybór właściciela 22.12): kolory, kroje, kafelek z paskiem normy i cienkie linie z ciemną
// obwódką. Samo rysowanie na płótnie 2D, bez stanu strony. Korzysta z niego strona (app.js) i wynik z filmu (skill bikefit-film,
// wynik.js w Node), więc obrazek z filmu ma tę samą formę co strona — zmiana tutaj zmienia oba.
// Jednostka: piksel ekranu; pen(c, u) rysuje na zdjęciu, u = ile pikseli zdjęcia ma jeden piksel ekranu.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'));
  else root.FITL = factory(root.FIT);
})(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Cienkie linie, przydymione kafelki, kroje Saira i Saira Condensed (css/fonts.css, SIL OFL). Te same kolory ma panel (css/fit.css).
  // fonts: [grubość, rozmiar w px ekranu, krój]
  const TL = {
    col: { body: '#eef6fb', bike: '#bcaef0', ok: '#7fd8b5', warn: '#f3c969', bad: '#ff8f80', info: '#b4bfca', na: '#b4bfca' },
    halo: 'rgba(6,10,16,.45)', halo2: 'rgba(6,10,16,.7)', ref: 'rgba(238,246,251,.65)', ankle: 'rgba(255,190,120,.6)', bodyW: 1.5, arcW: 1.5, arcFill: 0.14, leaderW: 1.1,
    box: { bg: 'rgba(16,22,30,.62)', r: 4, shadow: 'rgba(0,0,0,.22)' }, padX: 7, padY: 4, lineH: [11, 18],
    ink: { name: '#c5cfd9', val: '#ffffff', sub: '#a3afbb' },
    fonts: { name: [500, 9, 'Saira'], val: [700, 17, '"Saira Condensed"'], sub: [500, 8.6, 'Saira'], label: [600, 10.5, 'Saira'] } };

  // env.ctx — płótno do mierzenia tekstu; env.font — zapis kroju (w Node kroje są zarejestrowane pod własnymi nazwami)
  const env = { ctx: null, font: (f, u) => `${f[0]} ${f[1] * u}px ${f[2]},system-ui,sans-serif` };
  const fontOf = (f, u) => env.font(f, u), TXT = new Map();
  const textW = (f, t) => { const k = f[0] + '|' + f[1] + f[2] + '|' + t; let w = TXT.get(k); if (w == null) { env.ctx.font = fontOf(f, 1); w = env.ctx.measureText(t).width; if (TXT.size > 600) TXT.clear(); TXT.set(k, w); } return w; };

  // ── kafelek: n = { name, text, color, inf: { range, value, after, unit } | null } ──
  function sizeTile(n) {
    const f = TL.fonts, inf = n.inf, L = TL.lineH;
    n.aft = inf && inf.after != null ? '→ ' + F.N(inf.after) + (inf.unit === 'mm' ? ' mm' : '°') : inf && inf.was != null ? 'było ' + F.N(inf.was) + (inf.unit === 'mm' ? ' mm' : '°') : ''; // was — kąt sprzed przestawienia (przymiarka strzałkami)
    n.bar = !!(inf && inf.range && inf.value != null); // pasek zakresu, pod nim granice normy
    n.wVal = textW(f.val, n.text);
    n.w = Math.max(textW(f.name, n.name), n.wVal + (n.aft ? textW(f.sub, n.aft) + 5 : 0)) + 2 * TL.padX;
    n.h = L[0] + L[1] + 2 * TL.padY;
    if (n.bar) { n.w = Math.max(n.w, 2 * TL.padX + 78); n.h += 20; }
    n.key = [n.name, n.text, n.aft, n.color, n.bar ? [inf.range[0], inf.range[1], inf.value.toFixed(2), inf.after == null ? '' : inf.after.toFixed(2), inf.was == null ? '' : 'z' + inf.was.toFixed(2), inf.unit].join() : ''].join('|');
  }
  // Ramka (prośba właściciela 22.12): cienka w kolorze oceny, gdy kąt jest poza normą — od razu widać, gdzie jest problem; gruba z poświatą
  // (n.hl — kolor), gdy animacja na nim stoi. Poświata wycina środek, więc taki kafelek rysuję na osobnym, pustym płótnie.
  const boxPath = (c, x, y, w, h, r) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); };
  // kafelek w lewym górnym rogu układu c, w pikselach ekranu
  function drawTile(c, n) {
    if (n.hl) { c.save(); c.shadowColor = n.hl; c.shadowBlur = 26; c.fillStyle = n.hl; boxPath(c, 0, 0, n.w, n.h, 4); c.fill(); c.restore(); c.save(); boxPath(c, 0, 0, n.w, n.h, 4); c.clip(); c.clearRect(0, 0, n.w, n.h); c.restore(); }
    const w = n.w, h = n.h, px = TL.padX, py = TL.padY, [h1, h2] = TL.lineH, f = TL.fonts, ink = TL.ink, r = TL.box.r;
    c.save(); c.shadowColor = TL.box.shadow; c.shadowBlur = 10; c.shadowOffsetY = 1.5;
    c.fillStyle = TL.box.bg; c.beginPath(); if (c.roundRect) c.roundRect(0, 0, w, h, r); else c.rect(0, 0, w, h); c.fill(); c.restore();
    if (n.bar) rangeBar(c, n); else { c.fillStyle = n.color; c.fillRect(r, h - 1.6, w - 2 * r, 1.6); }
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    c.font = fontOf(f.name, 1); c.fillStyle = ink.name; c.fillText(n.name, px, py + h1 * 0.8);
    c.font = fontOf(f.val, 1); c.fillStyle = ink.val; c.fillText(n.text, px, py + h1 + h2 * 0.82);
    c.font = fontOf(f.sub, 1); c.fillStyle = ink.sub;
    if (n.aft) c.fillText(n.aft, px + n.wVal + 5, py + h1 + h2 * 0.82);
    const e = n.hl || (n.color === TL.col.warn || n.color === TL.col.bad ? n.color : null); if (!e) return;
    if (n.hl) { c.fillStyle = e; c.globalAlpha = 0.16; boxPath(c, 0, 0, w, h, 4); c.fill(); c.globalAlpha = 1; }
    const lw = n.hl ? 2.4 : 1.1; c.strokeStyle = e; c.lineWidth = lw; boxPath(c, lw / 2, lw / 2, w - lw, h - lw, 4 - lw / 3); c.stroke();
  }
  // Skala paska zakresu: norma w środku, po obu stronach martwa strefa (inf.db, a bez niej DEADBAND) i „poza”; wartość poza skalą stoi przy brzegu.
  // Udziały i procenty (zdjęcie z przodu) nie mają martwej strefy — biorę 15% szerokości normy. side — strona, po której kąt nie rusza roweru (geom.js: UP, DOWN): powyżej normy zielono, poniżej żółto.
  function scale(inf, tol) {
    const [lo0, hi0] = inf.range, lo = lo0 != null ? lo0 : hi0 - 25, hi = hi0 != null ? hi0 : lo0 + 25;
    if (tol == null) tol = inf.db || (inf.unit === 'mm' ? F.DEADBAND.mm : inf.unit === '°' ? F.DEADBAND.deg : 0.15 * (hi - lo));
    const span = Math.max(tol * 2.5, 0.45 * (hi - lo));
    return { lo0, hi0, lo, hi, tol, A: lo - span, B: hi + span, side: inf.range[2] || 0 };
  }
  // Pasek zakresu na dole kafelka (prośba właściciela 22.12): gdzie jest wartość względem normy. Kreski w poprzek: gruba pełna — teraz,
  // cienka przerywana — po poprawkach ustawienia.
  function rangeBar(c, n) {
    const inf = n.inf, { lo0, hi0, lo, hi, tol, A, B, side } = scale(inf), C = TL.col;
    const x0 = TL.padX, x1 = n.w - TL.padX, y = n.h - TL.padY - 13, X = t => x0 + (clamp(t, A, B) - A) / (B - A) * (x1 - x0);
    const zone = (a, b, col, h, al) => { c.fillStyle = col; c.globalAlpha = al; c.fillRect(X(a), y - h / 2, X(b) - X(a), h); c.globalAlpha = 1; };
    c.fillStyle = 'rgba(200,210,220,.35)'; c.fillRect(x0, y - 0.5, x1 - x0, 1);
    if (side < 0) zone(A, lo, C.warn, 2, 1); else if (lo0 != null) { zone(A, lo - tol, C.bad, 1.2, 0.55); zone(lo - tol, lo, C.warn, 2, 1); }
    zone(lo, hi, C.ok, 3, 1);
    if (side > 0) zone(hi, B, C.ok, 1.2, 0.55); else if (hi0 != null) { zone(hi, hi + tol, C.warn, 2, 1); zone(hi + tol, B, C.bad, 1.2, 0.55); }
    c.font = fontOf(TL.fonts.sub, 1); c.textBaseline = 'alphabetic'; c.textAlign = 'center';
    for (const t of [lo0, hi0]) if (t != null) { c.fillStyle = 'rgba(230,238,245,.85)'; c.fillRect(X(t) - 0.5, y - 3, 1, 6); c.fillStyle = TL.ink.sub; c.fillText(F.N(t) + (inf.unit === 'mm' ? '' : '°'), X(t), y + 11.5); }
    const mark = (t, w, h, dash) => { const x = X(t); c.lineCap = 'butt'; c.beginPath(); c.moveTo(x, y - h); c.lineTo(x, y + h);
      c.strokeStyle = 'rgba(8,12,18,.85)'; c.lineWidth = w + (dash ? 1.2 : 1.8); c.stroke(); if (dash) c.setLineDash([2, 1.4]); c.strokeStyle = '#fff'; c.lineWidth = w; c.stroke(); c.setLineDash([]); };
    const other = inf.after != null ? inf.after : inf.was; if (other != null && Math.abs(X(other) - X(inf.value)) > 0.4) mark(other, 1, 6, true);
    mark(inf.value, 2.6, 5, false);
  }

  // ── linie na zdjęciu ──
  function pen(c, u) {
    const ln = (list, color, w, dash, hl) => { // list: [a, b, c, d, …] — odcinki a–b, c–d …; jedna ścieżka, najpierw ciemna obwódka
      c.beginPath(); for (let i = 0; i < list.length; i += 2) { c.moveTo(list[i].x, list[i].y); c.lineTo(list[i + 1].x, list[i + 1].y); }
      if (dash) c.setLineDash([dash[0] * u, dash[1] * u]);
      c.strokeStyle = hl || TL.halo; c.lineWidth = (w + 1.6) * u; c.stroke(); c.strokeStyle = color; c.lineWidth = w * u; c.stroke();
      if (dash) c.setLineDash([]);
    };
    const line = (a, b, color, w, dash) => ln([a, b], color, w, dash);
    const ring = (p, r, color, w, dash) => { c.setLineDash([dash[0] * u, dash[1] * u]); c.strokeStyle = color; c.lineWidth = w * u; c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.stroke(); c.setLineDash([]); };
    const path = (P, color, w, dash) => { c.setLineDash([dash[0] * u, dash[1] * u]); c.strokeStyle = color; c.lineWidth = w * u; c.beginPath(); P.forEach((q, i) => i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)); c.closePath(); c.stroke(); c.setLineDash([]); };
    const dot = (p, r, color) => { c.beginPath(); c.arc(p.x, p.y, r * u, 0, 7); c.fillStyle = color; c.fill(); };
    // punkt: pewny — pełny, z modelu i nietknięty (auto) — pusty w środku; big — pod myszą albo wybrany
    const point = (p, color, auto, big) => {
      const r = big ? 6.5 : 3; dot(p, r + 1, TL.halo2); c.beginPath(); c.arc(p.x, p.y, r * u, 0, 7);
      if (auto) { c.lineWidth = (big ? 1.6 : 1.2) * u; c.strokeStyle = color; c.stroke(); } else { c.fillStyle = color; c.fill(); }
      return r;
    };
    const label = (p, text, color, dx, dy, hot) => { // hot — zaznaczony na liście: ramka w kolorze opisu
      const f = TL.fonts.label, w = (textW(f, text) + 12) * u, h = 18 * u, x = p.x + (dx || 0) * u - w / 2, y = p.y + (dy || 0) * u - h / 2;
      c.fillStyle = 'rgba(16,22,30,.78)'; c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, 4 * u); else c.rect(x, y, w, h);
      c.fill(); c.font = fontOf(f, u); c.fillStyle = color || '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x + w / 2, y + h / 2 + 0.5 * u);
      if (hot) { c.save(); c.shadowColor = color || '#fff'; c.shadowBlur = 14; c.strokeStyle = color || '#fff'; c.lineWidth = 2.2 * u; boxPath(c, x, y, w, h, 4 * u); c.stroke(); c.restore(); }
    };
    // łuk przy wierzchołku v między kierunkami do a i do b (krótszą drogą), r — px ekranu; zwraca początek i rozwartość (radiany)
    const arc = (v, a, b, r, color) => {
      const a1 = Math.atan2(a.y - v.y, a.x - v.x); let d = Math.atan2(b.y - v.y, b.x - v.x) - a1;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const al = c.globalAlpha; c.beginPath(); c.moveTo(v.x, v.y); c.arc(v.x, v.y, r * u, a1, a1 + d, d < 0); c.closePath(); c.globalAlpha = TL.arcFill * al; c.fillStyle = color; c.fill(); c.globalAlpha = al;
      c.beginPath(); c.arc(v.x, v.y, r * u, a1, a1 + d, d < 0); c.strokeStyle = TL.halo; c.lineWidth = (TL.arcW + 1.6) * u; c.stroke(); c.strokeStyle = color; c.lineWidth = TL.arcW * u; c.stroke();
      return { a1, d };
    };
    // odnośnik: od kafelka (B, krótki poziomy odcinek do kx) jedną prostą w pole kąta; kropka na końcu osobno, bo leży nad sylwetką
    const leader = (B, kx, end, color) => {
      c.beginPath(); c.moveTo(B.x * u, B.y * u); if (kx !== B.x) c.lineTo(kx * u, B.y * u); c.lineTo(end.x, end.y);
      c.strokeStyle = TL.halo; c.lineWidth = (TL.leaderW + 1.6) * u; c.stroke(); c.strokeStyle = color; c.lineWidth = TL.leaderW * u; c.stroke();
    };
    const leaderDot = (end, color) => { dot(end, 2.8, TL.halo); dot(end, 2, color); };
    return { ln, line, ring, path, dot, point, label, arc, leader, leaderDot };
  }
  // promień łuku kąta najwyżej ok. 1/3 krótszego z ramion — łuki nie wchodzą na sąsiednie stawy ani na siebie
  const arcR = (u, r, f, ...arms) => Math.min(r, ...arms.map(([a, b]) => f * F.dist(a, b) / u));

  // przeszkody dla kafelków (tiles.js): sylwetka jako „kapsuły” wokół odcinków ciała i głowa (z długości tułowia), korba ze stopą.
  // f — kierunek jazdy na zdjęciu (wektor jednostkowy)
  function caps(P, f, u) {
    const T = P.hip && P.shoulder ? F.dist(P.hip, P.shoulder) : P.hip && P.knee ? 1.2 * F.dist(P.hip, P.knee) : 300 * u, pad = 5, out = [], t = T / u;
    const cap = (a, b, r, w) => { if (P[a] && P[b]) out.push({ ax: P[a].x / u, ay: P[a].y / u, bx: P[b].x / u, by: P[b].y / u, r: r * t + pad, core: r * t, w: w || 1 }); };
    cap('hip', 'shoulder', 0.23); cap('shoulder', 'elbow', 0.09); cap('elbow', 'wrist', 0.08); cap('hip', 'knee', 0.16); cap('knee', 'ankle', 0.12); cap('heel', 'toe', 0.07); cap('ankle', 'heel', 0.07); cap('wrist', 'wrist', 0.09);
    if (P.hip && P.shoulder && f) { const ux = (P.shoulder.x - P.hip.x) / T, uy = (P.shoulder.y - P.hip.y) / T, x = (P.shoulder.x + ux * 0.32 * T + f.x * 0.14 * T) / u, y = (P.shoulder.y + uy * 0.32 * T + f.y * 0.14 * T) / u; out.push({ ax: x, ay: y, bx: x, by: y, r: 0.22 * t + pad, core: 0.2 * t, w: 1 }); }
    if (P.bb && P.pedal) { const rc = F.dist(P.bb, P.pedal) / u, x = P.bb.x / u, y = P.bb.y / u; out.push({ ax: x, ay: y, bx: x, by: y, r: rc + 0.05 * t + pad, core: rc, w: 0.5 }); }
    return out;
  }
  return { TL, COL: TL.col, env, fontOf, textW, forget: () => TXT.clear(), sizeTile, drawTile, scale, pen, arcR, caps };
});
