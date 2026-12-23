// Ironroad · Bike fit — film: z sylwetki znalezionej na kolejnych klatkach robi obroty korby, pozycje i liczby dla każdej z nich.
// Czyste funkcje, bez DOM. Wejście: klatki { t (s), lm: 33 punkty modelu pozy { x, y (0–1), v (pewność) } albo null }.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.FITM = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DEG = 180 / Math.PI;
  const SIDE = { r: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 }, l: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 } };
  const KINDS = { hoods: 'Klamki', tops: 'Na kierownicy', drops: 'Dolny chwyt', aero: 'Aero na klamkach', clip: 'Lemondka' };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angle = (a, b, c) => { // kąt przy b, 0–180°
    const u = { x: a.x - b.x, y: a.y - b.y }, w = { x: c.x - b.x, y: c.y - b.y }, n = Math.hypot(u.x, u.y) * Math.hypot(w.x, w.y);
    return n ? Math.acos(Math.max(-1, Math.min(1, (u.x * w.x + u.y * w.y) / n))) * DEG : 0;
  };
  const median = a => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
  // średnia i rozrzut bez wartości odstających (dalej niż 3,5 odchylenia medianowego)
  const robust = a => {
    a = a.filter(x => x === x); if (!a.length) return null;
    const m = median(a), mad = median(a.map(x => Math.abs(x - m))) * 1.4826, k = a.filter(x => Math.abs(x - m) <= Math.max(3.5 * mad, 1e-6) || mad === 0);
    const mu = mean(k), sd = Math.sqrt(mean(k.map(x => (x - mu) * (x - mu))));
    return { mean: mu, sd, n: k.length };
  };

  // strona ciała bliższa kamerze: tam, gdzie patrzy rower (dłonie przed biodrami) — jedna na cały film
  function facingOf(frames) {
    const f = [];
    for (const fr of frames) if (fr.lm) { const L = fr.lm; f.push((L[15].x + L[16].x) / 2 - (L[23].x + L[24].x) / 2); }
    return median(f) >= 0 ? 1 : -1;
  }
  // punkty ciała jednej klatki w pikselach (strona bliższa kamerze)
  function bodyPts(lm, w, h, facing) {
    const ix = SIDE[facing >= 0 ? 'r' : 'l'], P = {};
    for (const k in ix) P[k] = { x: lm[ix[k]].x * w, y: lm[ix[k]].y * h };
    return P;
  }

  // ── sygnały klatka po klatce ──
  function signals(frames, w, h, facing) {
    const n = frames.length, S = { t: new Float64Array(n), ok: new Uint8Array(n) };
    for (const k of ['knee', 'hip', 'torso', 'shoulder', 'shoulderWrist', 'elbow', 'forearm', 'foot', 'ankle', 'wx', 'wy', 'hx', 'hy', 'trunk']) S[k] = new Float64Array(n).fill(NaN);
    const ix = SIDE[facing >= 0 ? 'r' : 'l'];
    frames.forEach((fr, i) => {
      S.t[i] = fr.t; if (!fr.lm) return;
      const vis = Math.min(...[ix.hip, ix.knee, ix.ankle, ix.shoulder].map(j => fr.lm[j].v == null ? 1 : fr.lm[j].v));
      if (vis < 0.2) return;
      const P = bodyPts(fr.lm, w, h, facing);
      S.ok[i] = 1;
      S.knee[i] = 180 - angle(P.hip, P.knee, P.ankle);
      S.hip[i] = angle(P.shoulder, P.hip, P.knee);
      S.torso[i] = Math.atan2(P.hip.y - P.shoulder.y, (P.shoulder.x - P.hip.x) * facing) * DEG;
      S.shoulder[i] = angle(P.hip, P.shoulder, P.elbow);
      S.shoulderWrist[i] = angle(P.hip, P.shoulder, P.wrist);
      S.elbow[i] = angle(P.shoulder, P.elbow, P.wrist);
      S.forearm[i] = Math.atan2(P.elbow.y - P.wrist.y, (P.wrist.x - P.elbow.x) * facing) * DEG;
      S.trunk[i] = dist(P.shoulder, P.hip);
      // stopa: pochylenie linii pięta → palce (+ = palce niżej) i kąt między podudziem a stopą
      if (Math.min(...[ix.heel, ix.toe].map(j => fr.lm[j].v == null ? 1 : fr.lm[j].v)) >= 0.2 && dist(P.heel, P.toe) > 1) {
        S.foot[i] = Math.atan2(P.toe.y - P.heel.y, (P.toe.x - P.heel.x) * facing) * DEG;
        S.ankle[i] = angle(P.knee, P.ankle, { x: P.ankle.x + P.toe.x - P.heel.x, y: P.ankle.y + P.toe.y - P.heel.y });
      }
      S.wx[i] = (P.wrist.x - P.hip.x) * facing; S.wy[i] = P.hip.y - P.wrist.y; S.hx[i] = P.hip.x; S.hy[i] = P.hip.y;
    });
    const T = median(Array.from(S.trunk).filter(x => x === x)) || 1; // długość tułowia w pikselach — miara wielkości sylwetki
    for (let i = 0; i < n; i++) { S.wx[i] /= T; S.wy[i] /= T; S.hx[i] /= T; S.hy[i] /= T; }
    S.T = T;
    return S;
  }
  // Pojedyncza klatka, na której model pomylił nogi, odstaje od obu sąsiadów o kilkadziesiąt stopni — zastępuję ją ich średnią.
  // Niczego więcej nie wygładzam: przy kilkunastu klatkach na obrót każde uśrednianie spłaszcza dołek i szczyt kąta kolana.
  function smooth(a) {
    const o = Float64Array.from(a);
    for (let i = 1; i + 1 < a.length; i++) { const x = a[i - 1], y = a[i], z = a[i + 1]; if (x === x && y === y && z === z && Math.abs(y - (x + z) / 2) > 25 && Math.abs(x - z) < 40) o[i] = (x + z) / 2; }
    return o;
  }
  // wartość w dołku albo na szczycie między klatkami: parabola przez trzy sąsiednie próbki
  function vertex(s, i) {
    const a = s[i - 1], b = s[i], c = s[i + 1], den = a - 2 * b + c;
    if (!(a === a && c === c) || Math.abs(den) < 1e-9) return { v: b, p: 0 };
    const p = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den));
    return { v: b - 0.25 * (a - c) * p, p };
  }

  // ── obroty: kolano zgina się i prostuje raz na obrót ──
  // zwraca kolejne skrajne położenia (min = pedał na dole, max = u góry); przerwa w sylwetce dłuższa niż 0,4 s rozdziela ciągi
  function extrema(t, s, delta) {
    const ev = []; let mn = Infinity, mx = -Infinity, mnI = -1, mxI = -1, lookMax = true, last = -1, run = 0;
    const refine = (i, type) => { const q = vertex(s, i); return { type, i, v: q.v, t: t[i] + q.p * (t[Math.min(i + 1, t.length - 1)] - t[i]), run }; };
    for (let i = 0; i < s.length; i++) {
      const v = s[i]; if (v !== v) continue;
      if (last >= 0 && t[i] - t[last] > 0.4) { mn = Infinity; mx = -Infinity; lookMax = true; run++; }
      last = i;
      if (v > mx) { mx = v; mxI = i; } if (v < mn) { mn = v; mnI = i; }
      if (lookMax) { if (v < mx - delta) { ev.push(refine(mxI, 'max')); mn = v; mnI = i; lookMax = false; } }
      else if (v > mn + delta) { ev.push(refine(mnI, 'min')); mx = v; mxI = i; lookMax = true; }
    }
    return ev;
  }
  // obrót: dół → góra → dół. Pedałowanie poznaję po tym, że kolano zgina się mocno (góra ≥ 80°), a biodro stoi w miejscu
  // (przy chodzeniu biodro jedzie przez kadr, a kolano zgina się najwyżej do ok. 65°).
  function cycles(S) {
    const knee = smooth(S.knee), hip = smooth(S.hip), foot = smooth(S.foot), ank = smooth(S.ankle), ev = extrema(S.t, knee, 25), out = [];
    const around = (s, i) => mean([s[i - 1], s[i], s[i + 1]].filter(x => x === x)); // stopa zmienia się wolno — trzy klatki tłumią szum punktów buta
    // zakres pracy kostki w obrocie: po dwie skrajne próbki z każdej strony, żeby jedna zaszumiona klatka go nie zawyżała
    const swing = idx => { const a = idx.map(i => ank[i]).filter(x => x === x).sort((x, y) => x - y), k = a.length >= 8 ? 2 : 1; return a.length < 5 ? NaN : mean(a.slice(-k)) - mean(a.slice(0, k)); };
    for (let e = 0; e + 2 < ev.length; e++) {
      const a = ev[e], b = ev[e + 1], c = ev[e + 2];
      if (a.type !== 'min' || b.type !== 'max' || c.type !== 'min' || a.run !== c.run) continue;
      const T = c.t - a.t; if (T < 0.33 || T > 3) continue;
      if (b.v < 80 || b.v - Math.max(a.v, c.v) < 40) continue;
      const idx = []; for (let i = a.i; i <= c.i; i++) if (S.ok[i]) idx.push(i);
      if (idx.length < 4) continue;
      const av = k => mean(idx.map(i => S[k][i])), hx = av('hx'), hy = av('hy'), wx = av('wx'), wy = av('wy');
      const hipMove = Math.max(...idx.map(i => Math.hypot(S.hx[i] - hx, S.hy[i] - hy))), hipDrift = Math.hypot(S.hx[c.i] - S.hx[a.i], S.hy[c.i] - S.hy[a.i]);
      if (hipMove > 0.12 || hipDrift > 0.08) continue; // wstawanie z siodła, wsiadanie, chodzenie
      const handMove = Math.max(...idx.map(i => Math.hypot(S.wx[i] - wx, S.wy[i] - wy)));
      out.push({ t0: a.t, t1: c.t, period: T, top: b, bottom: c, kneeMin: c.v, kneeMax: b.v, hipMin: vertex(hip, idx.reduce((m, i) => hip[i] < hip[m] ? i : m, idx[0])).v,
        torso: av('torso'), shoulder: av('shoulder'), shoulderWrist: av('shoulderWrist'), elbow: av('elbow'), forearm: av('forearm'), wx, wy, moving: handMove > 0.1,
        footBottom: around(foot, c.i), footTop: around(foot, b.i), ankleRange: swing(idx) });
    }
    return out;
  }

  // ── okrąg korby z toru stopy ──
  // Przód stopy stoi na pedale, a oś pedału krąży wokół suportu po okręgu o promieniu korby. Z klatek wszystkich obrotów dopasowuję
  // ten okrąg: środek to suport, promień to długość korby w pikselach, czyli skala w płaszczyźnie nogi — bez klikania punktów.
  function solve(A, y) { // układ równań liniowych, eliminacja Gaussa z wyborem elementu głównego
    const n = y.length, M = A.map((r, i) => r.concat(y[i]));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  const lsq = (rows, y) => { // najmniejsze kwadraty: rows · p ≈ y
    const n = rows[0].length, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    rows.forEach((r, i) => { for (let j = 0; j < n; j++) { b[j] += r[j] * y[i]; for (let k = 0; k < n; k++) A[j][k] += r[j] * r[k]; } });
    return solve(A, b);
  };
  function circle(pts) {
    if (pts.length < 6) return null;
    const mx = mean(pts.map(p => p.x)), my = mean(pts.map(p => p.y));
    const q = lsq(pts.map(p => [p.x - mx, p.y - my, 1]), pts.map(p => -((p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my))));
    if (!q) return null;
    const cx = -q[0] / 2, cy = -q[1] / 2, r2 = cx * cx + cy * cy - q[2];
    return r2 > 0 ? { cx: cx + mx, cy: cy + my, r: Math.sqrt(r2) } : null;
  }
  // Faza obrotu dla każdej klatki (0–1): od jednego przejścia kolana w dół przez poziom środkowy do następnego. Zbocze jest tam strome,
  // więc chwilę przejścia wyznacza się pewniej niż dołek albo szczyt; do samego wykrycia przejść biorę medianę z trzech klatek.
  function phases(S, cyc) {
    const n = S.t.length, ph = new Float64Array(n).fill(NaN);
    if (!cyc.length) return ph;
    const lvl = median(cyc.map(c => (c.kneeMin + c.kneeMax) / 2));
    const k = Array.from(S.knee, (x, i) => { const a = [S.knee[i - 1], x, S.knee[i + 1]].filter(v => v === v).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; });
    const cr = []; let last = -1;
    for (let i = 0; i < n; i++) { if (k[i] !== k[i]) continue; if (last >= 0 && S.t[i] - S.t[last] < 0.4 && k[last] > lvl && k[i] <= lvl) cr.push(S.t[last] + (S.t[i] - S.t[last]) * (k[last] - lvl) / (k[last] - k[i])); last = i; }
    let c = 0, q = 0;
    for (let e = 0; e + 1 < cr.length; e++) {
      const T = cr[e + 1] - cr[e]; if (T < 0.33 || T > 3) continue;
      while (c < cyc.length && cyc[c].t1 < cr[e]) c++;
      if (c >= cyc.length) break;
      if (cyc[c].t0 > cr[e + 1] || Math.abs(T - cyc[c].period) > 0.35 * cyc[c].period) continue; // tylko tam, gdzie obroty przeszły kontrolę (pedałowanie, biodro w miejscu)
      while (q < n && S.t[q] < cr[e]) q++;
      for (let i = q; i < n && S.t[i] < cr[e + 1]; i++) if (S.ok[i]) ph[i] = (S.t[i] - cr[e]) / T;
    }
    return ph;
  }
  // Przebieg kąta w obrocie z wielu obrotów naraz: szereg Fouriera (3 harmoniczne) dopasowany do próbek ułożonych według fazy,
  // z wagami Tukeya — klatki, na których model przeskoczył na drugą nogę albo zgubił rozmytą stopę, przestają się liczyć.
  // Najpierw uśrednienie, potem dołek i szczyt: minimum z pojedynczych zaszumionych klatek zawsze wypada za nisko.
  function wave(ph, y) {
    const K = 3, m = 2 * K + 1, idx = []; for (let i = 0; i < ph.length; i++) if (ph[i] === ph[i] && y[i] === y[i]) idx.push(i);
    if (idx.length < 40) return null;
    const row = p => { const o = [1]; for (let k = 1; k <= K; k++) o.push(Math.cos(2 * Math.PI * k * p), Math.sin(2 * Math.PI * k * p)); return o; };
    const rows = idx.map(i => row(ph[i])), val = idx.map(i => y[i]); let wt = val.map(() => 1), c = null, s = 0;
    for (let it = 0; it < 6; it++) {
      const A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
      rows.forEach((r, i) => { for (let j = 0; j < m; j++) { b[j] += wt[i] * r[j] * val[i]; for (let k = 0; k < m; k++) A[j][k] += wt[i] * r[j] * r[k]; } });
      const q = solve(A, b); if (!q) break; c = q;
      const res = rows.map((r, i) => val[i] - r.reduce((a, v, j) => a + v * c[j], 0));
      s = 1.4826 * median(res.map(Math.abs)) || 1e-6;
      wt = res.map(e => { const u = e / (4.685 * s); return Math.abs(u) < 1 ? (1 - u * u) * (1 - u * u) : 0; });
    }
    if (!c) return null;
    const at = p => row(p).reduce((a, v, j) => a + v * c[j], 0); let min = Infinity, max = -Infinity, pMin = 0, pMax = 0;
    for (let g = 0; g < 360; g++) { const v = at(g / 360); if (v < min) { min = v; pMin = g / 360; } if (v > max) { max = v; pMax = g / 360; } }
    return { at, min, max, pMin, pMax, noise: s, n: idx.length };
  }
  // Okrąg korby: przód stopy z każdej klatki, uśredniony (mediana) w 24 przedziałach fazy obrotu — rower stoi, więc tor jest wspólny dla
  // całego filmu. Zwraca { cx, cy, r, ratio, rms, n, ok }: ok — tor jest okręgiem na tyle, żeby brać z niego suport i skalę.
  function crankFit(frames, ph, w, h, facing) {
    const ix = SIDE[facing >= 0 ? 'r' : 'l'], raw = [];
    frames.forEach((fr, i) => {
      if (!fr.lm || ph[i] !== ph[i] || Math.min(...[ix.heel, ix.toe, ix.ankle].map(j => fr.lm[j].v == null ? 1 : fr.lm[j].v)) < 0.2) return;
      const P = bodyPts(fr.lm, w, h, facing), fx = P.toe.x - P.heel.x, fy = P.toe.y - P.heel.y, L = Math.hypot(fx, fy);
      if (L < 1) return;
      let nx = -fy / L, ny = fx / L; if ((P.ankle.x - P.heel.x) * nx + (P.ankle.y - P.heel.y) * ny > 0) { nx = -nx; ny = -ny; } // w stronę podeszwy
      raw.push({ x: P.heel.x + 0.7 * fx, y: P.heel.y + 0.7 * fy, nx, ny, b: Math.min(23, Math.floor(ph[i] * 24)) });
    });
    if (raw.length < 60) return null;
    // oś pedału leży ok. 28 mm pod linią pięta–palce; ile to pikseli, wiem dopiero z promienia — stąd dwa przybliżenia
    let fit = null, pts = null, off = 0;
    for (let pass = 0; pass < 3; pass++) {
      pts = [];
      for (let b = 0; b < 24; b++) { const g = raw.filter(p => p.b === b); if (g.length >= 3) pts.push({ x: median(g.map(p => p.x + p.nx * off)), y: median(g.map(p => p.y + p.ny * off)) }); }
      if (pts.length < 20) return null; // stopa musi być widziana na całym obrocie
      fit = circle(pts); if (!fit) return null;
      off = fit.r * 28 / 172.5;
    }
    const dev = pts.map(p => Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r), rms = Math.sqrt(mean(dev.map(d => d * d))) / fit.r;
    // spłaszczenie toru: okrąg oglądany skośnie jest elipsą — stosunek półosi poziomej do pionowej mówi, czy kamera stoi prostopadle
    let ratio = 1;
    const e = lsq(pts.map(p => { const u = (p.x - fit.cx) / fit.r, v = (p.y - fit.cy) / fit.r; return [u * u, v * v, u, v]; }), pts.map(() => 1));
    if (e && e[0] > 0 && e[1] > 0) ratio = Math.sqrt(e[1] / e[0]);
    const ok = rms <= 0.1 && ratio >= 0.9 && ratio <= 1.1 && fit.r >= 0.02 * Math.max(w, h);
    return { cx: fit.cx, cy: fit.cy, r: fit.r, rms, ratio, n: raw.length, ok };
  }

  // ── pozycje: obroty o podobnym ułożeniu rąk i tułowia ──
  const far = (a, b) => Math.hypot(a.wx - b.wx, a.wy - b.wy) + Math.abs(a.torso - b.torso) / 60; // 6° tułowia waży tyle, co dłoń przesunięta o 1/10 tułowia
  function cluster(cyc, minN) {
    const groups = [];
    const center = g => ({ wx: median(g.map(c => c.wx)), wy: median(g.map(c => c.wy)), torso: median(g.map(c => c.torso)) });
    for (const c of cyc) {
      if (c.moving) continue; // ręce w drodze między chwytami
      let best = null, bd = 0.11;
      for (const g of groups) { const d = far(c, g.c); if (d < bd) { bd = d; best = g; } }
      if (best) { best.m.push(c); best.c = center(best.m.slice(-15)); } else groups.push({ m: [c], c: { wx: c.wx, wy: c.wy, torso: c.torso } });
    }
    for (const g of groups) g.c = center(g.m);
    for (let i = 0; i < groups.length; i++) for (let j = groups.length - 1; j > i; j--) // to samo ułożenie trafione dwa razy
      if (far(groups[i].c, groups[j].c) < 0.08) { groups[i].m = groups[i].m.concat(groups[j].m).sort((a, b) => a.t0 - b.t0); groups[i].c = center(groups[i].m); groups.splice(j, 1); }
    return groups.filter(g => g.m.length >= minN).sort((a, b) => a.m[0].t0 - b.m[0].t0);
  }
  // rodzaj chwytu. Przedramiona prawie poziomo przy zgiętym łokciu to pozycja aero: na zwykłej kierownicy — „aero na klamkach”,
  // a lemondka tylko wtedy, gdy rower ją ma (clip: styl z lemondką albo czasówka) — z samej sylwetki tych dwóch nie da się odróżnić.
  // Reszta względem siebie: najniżej dłonie — dolny chwyt, z pozostałych najbliżej bioder — na kierownicy, najdalej — klamki.
  // Jedna pozycja poza aero to chwyt z ustawień.
  function classify(groups, grip, clip) {
    const d = groups.map(g => ({ g, elbow: median(g.m.map(c => c.elbow)), forearm: median(g.m.map(c => c.forearm)), wx: g.c.wx, wy: g.c.wy }));
    for (const x of d) x.kind = x.elbow <= 130 && x.forearm >= -15 && x.forearm <= 35 ? (clip ? 'clip' : 'aero') : null;
    let bar = d.filter(x => !x.kind);
    if (bar.length === 1) bar[0].kind = grip && KINDS[grip] && grip !== 'clip' && grip !== 'aero' ? grip : 'hoods';
    else if (bar.length > 1) {
      const top = Math.max(...bar.map(x => x.wy)), low = bar.slice().sort((a, b) => a.wy - b.wy)[0];
      if (top - low.wy >= 0.15) { low.kind = 'drops'; bar = bar.filter(x => x !== low); }
      const fwd = Math.max(...bar.map(x => x.wx)), near = bar.slice().sort((a, b) => a.wx - b.wx)[0];
      if (bar.length > 1 && fwd - near.wx >= 0.1) near.kind = 'tops';
      // więcej niż dwa ułożenia: każde dostaje nazwę tego krańca (na kierownicy / klamki), do którego ma bliżej dłońmi
      for (const x of bar) if (!x.kind) x.kind = near.kind === 'tops' && x.wx - near.wx < 0.4 * (fwd - near.wx) ? 'tops' : 'hoods';
      // ten sam chwyt trzymany trochę inaczej to jedna pozycja
      for (let i = 0; i < d.length; i++) for (let j = d.length - 1; j > i; j--) if (d[i].kind === d[j].kind && far(d[i].g.c, d[j].g.c) < 0.16) {
        const m = d[i].g.m.concat(d[j].g.m).sort((a, b) => a.t0 - b.t0), md = k => median(m.map(c => c[k]));
        d[i] = { g: { m, c: { wx: md('wx'), wy: md('wy'), torso: md('torso') } }, elbow: md('elbow'), forearm: md('forearm'), wx: md('wx'), wy: md('wy'), kind: d[i].kind }; d.splice(j, 1);
      }
    }
    return d;
  }

  // ── całość ──
  // opts: { w, h (piksele klatki), grip (chwyt z ustawień), clip (rower ma lemondkę), minCycles }. Pozycja to co najmniej 3 obroty z rękami w jednym miejscu:
  // przy 5 ginęły pozycje trzymane przez kilka sekund, a ręce w drodze między chwytami i tak odpadają wcześniej (moving).
  function analyze(frames, opts) {
    opts = Object.assign({ w: 1, h: 1, grip: 'hoods', clip: false, minCycles: 3 }, opts);
    const facing = facingOf(frames), S = signals(frames, opts.w, opts.h, facing), cyc = cycles(S);
    const found = frames.reduce((n, f) => n + (f.lm ? 1 : 0), 0);
    const res = { facing, frames: frames.length, found, cycles: cyc.length, segs: [], t0: cyc.length ? cyc[0].t0 : null, t1: cyc.length ? cyc[cyc.length - 1].t1 : null };
    // przebieg kąta kolana do podglądu na osi czasu (co klatkę, zaokrąglony; null — bez sylwetki)
    res.track = { t: Array.from(S.t, x => Math.round(x * 100) / 100), knee: Array.from(S.knee, x => x === x ? Math.round(x) : null) };
    const ph = phases(S, cyc);
    res.crank = crankFit(frames, ph, opts.w, opts.h, facing); // { cx, cy, r (piksele klatki), rms, ratio, n, ok } albo null
    // Suport podany z zewnątrz (tarcza na tle filmu albo ręcznie): środek okręgu stąd, promień i jakość toru z punktów stopy.
    // sx, sy — o ile tor stopy był przesunięty; o tyle samo poprawiam oś pedału liczoną ze stopy (kolano nad pedałem).
    if (res.crank && opts.bb && opts.bb.x === opts.bb.x && opts.bb.y === opts.bb.y) {
      const ck = res.crank;
      Object.assign(ck, { fitCx: ck.cx, fitCy: ck.cy, sx: opts.bb.x - ck.cx, sy: opts.bb.y - ck.cy, cx: opts.bb.x, cy: opts.bb.y, bb: opts.bb.src || 'manual' });
      if (opts.bb.r > 0) ck.r = opts.bb.r; // promień okręgu osi pedału (but śledzony szablonem, punkty użytkownika) jest pewniejszy niż z toru stopy modelu
    }
    const raw = (k, i) => S[k][i];
    for (const x of classify(cluster(cyc, opts.minCycles), opts.grip, opts.clip)) {
      const m = x.g.m, st = {
        kneeBottom: robust(m.map(c => c.kneeMin)), kneeTop: robust(m.map(c => c.kneeMax)), hip: robust(m.map(c => c.hipMin)),
        torso: robust(m.map(c => c.torso)), shoulder: robust(m.map(c => c.shoulder)), shoulderWrist: robust(m.map(c => c.shoulderWrist)), elbow: robust(m.map(c => c.elbow)),
        footBottom: robust(m.map(c => c.footBottom)), footTop: robust(m.map(c => c.footTop)), ankleRange: robust(m.map(c => c.ankleRange)) // null, gdy stopy nie było widać
      };
      // Wartości z przebiegu uśrednionego po fazie obrotu (odporne na pojedyncze złe klatki); rozrzut i liczba obrotów zostają z obrotów.
      const inSeg = new Float64Array(frames.length).fill(NaN); let ci = 0;
      for (let i = 0; i < frames.length; i++) { while (ci < m.length && m[ci].t1 < S.t[i]) ci++; if (ci >= m.length) break; if (S.t[i] >= m[ci].t0) inSeg[i] = ph[i]; }
      let noise = null, pcAll = null;
      const wk = wave(inSeg, S.knee), set = (k, v) => { if (st[k] && v === v) st[k] = { mean: v, sd: st[k].sd, n: st[k].n }; };
      if (wk && wk.max - wk.min > 30) {
        set('kneeBottom', wk.min); set('kneeTop', wk.max);
        const wh = wave(inSeg, S.hip), wf = wave(inSeg, S.foot), wa = wave(inSeg, S.ankle);
        if (wh) set('hip', wh.min);
        if (wf) { set('footBottom', wf.at(wk.pMin)); set('footTop', wf.at(wk.pMax)); }
        if (wa) set('ankleRange', wa.max - wa.min);
        noise = wk.noise; // typowy błąd kąta kolana na jednej klatce — miara jakości nagrania
        // Kolano „na dole” to kolano przy korbie pionowo w dół (6:00), tak jak na stronie ze zdjęć — nie największy wyprost w obrocie,
        // który wypada 10–15° wcześniej i jest o 1–2° prostszy. Położenie korby biorę z osi pedału względem suportu z dopasowanego okręgu;
        // gdy okręgu nie ma albo wynik odbiega od największego wyprostu za bardzo, zostaje największy wyprost (st.kneeAt mówi, co wzięto).
        // Za bardzo: przy niepewnym okręgu ponad 6°, przy pewnym (oś pedału z buta, rozrzut do 0,05) ponad 15°. Na filmie 5 różnica wynosi
        // 5,9°, a w jego odbiciu 6,1° — stały próg 6° dawał tam kolano na klamkach 41,8° i 35,6° (22.12).
        const ck0 = res.crank, far6 = ck0 && ck0.ok && ck0.rms != null && ck0.rms <= 0.05 ? 15 : 6;
        if (ck0 && ck0.ratio >= 0.85 && ck0.ratio <= 1.15) {
          const ix = SIDE[facing >= 0 ? 'r' : 'l'], pc = new Float64Array(frames.length).fill(NaN);
          for (let i = 0; i < frames.length; i++) {
            if (inSeg[i] !== inSeg[i] || !frames[i].lm || Math.min(...[ix.heel, ix.toe].map(j => frames[i].lm[j].v == null ? 1 : frames[i].lm[j].v)) < 0.2) continue;
            const P = bodyPts(frames[i].lm, opts.w, opts.h, facing), fx = P.toe.x - P.heel.x, fy = P.toe.y - P.heel.y, L = Math.hypot(fx, fy); if (L < 1) continue;
            let nx = -fy / L, ny = fx / L; if ((P.ankle.x - P.heel.x) * nx + (P.ankle.y - P.heel.y) * ny > 0) { nx = -nx; ny = -ny; }
            const bx = P.heel.x + 0.7 * fx + nx * ck0.r * 28 / 172.5 + (ck0.sx || 0), by = P.heel.y + 0.7 * fy + ny * ck0.r * 28 / 172.5 + (ck0.sy || 0);
            let a = Math.atan2((bx - ck0.cx) * facing, ck0.cy - by) / (2 * Math.PI); if (a < 0) a += 1; // 0 — pedał u góry, 0,25 — z przodu, 0,5 — na dole
            pc[i] = a;
          }
          const wc = wave(pc, S.knee), k6 = wc ? wc.at(0.5) : NaN;
          if (k6 === k6 && k6 >= wk.min - 1 && k6 - wk.min <= far6) { set('kneeBottom', k6); st.kneeAt = '6:00'; st.kneeMinExt = wk.min; pcAll = pc; }
        }
      }
      // klatki reprezentatywne: obrót, w którym kolano na dole (u góry) jest najbliżej średniej
      const near = (key, mu) => m.reduce((b, c) => Math.abs(c[key] - mu) < Math.abs(b[key] - mu) ? c : b, m[0]);
      const cb = near('kneeMin', st.kneeBottom.mean), ct = near('kneeMax', st.kneeTop.mean);
      const tf = (cb.top.t + cb.bottom.t) / 2; let fi = cb.top.i; // korba poziomo z przodu: w połowie drogi z góry na dół
      for (let i = cb.top.i; i <= cb.bottom.i; i++) if (S.ok[i] && Math.abs(S.t[i] - tf) < Math.abs(S.t[fi] - tf)) fi = i;
      // korba poziomo z tyłu: w połowie drogi z dołu do góry następnego obrotu (do ręcznej kalibracji stopy, bez zakresów)
      const nx = m.find(c => c.top.t > cb.bottom.t + 0.05), tb = nx ? (cb.bottom.t + nx.top.t) / 2 : null; let bi = cb.bottom.i;
      if (nx) for (let i = cb.bottom.i; i <= nx.top.i; i++) if (S.ok[i] && Math.abs(S.t[i] - tb) < Math.abs(S.t[bi] - tb)) bi = i;
      // klatka „na dole”: gdy kolano liczę przy 6:00, pokazuję klatkę tego obrotu najbliższą korbie pionowo w dół (nie największy wyprost),
      // o ile kolano na niej nie odstaje od średniej o ponad 5°
      let b6 = cb.bottom.i;
      if (pcAll) { let bd = 1; const i1 = nx ? nx.top.i : Math.min(frames.length - 1, cb.bottom.i + (cb.bottom.i - cb.top.i));
        for (let i = cb.top.i; i <= i1; i++) if (S.ok[i] && pcAll[i] === pcAll[i] && Math.abs(pcAll[i] - 0.5) < bd && Math.abs(S.knee[i] - st.kneeBottom.mean) <= 5) { bd = Math.abs(pcAll[i] - 0.5); b6 = i; } }
      const pose = i => ({ torso: st.torso.mean - raw('torso', i), shoulder: st.shoulder.mean - raw('shoulder', i), shoulderWrist: st.shoulderWrist ? st.shoulderWrist.mean - raw('shoulderWrist', i) : NaN, elbow: st.elbow.mean - raw('elbow', i) });
      const avg = { torso: st.torso, shoulder: st.shoulder, shoulderWrist: st.shoulderWrist, elbow: st.elbow };
      const footAdj = (s, i) => s ? { foot: s.mean - raw('foot', i) } : {}, footAvg = s => s ? { foot: s } : {};
      const rep = {
        bottom: { i: b6, t: S.t[b6], phase: 'bottom', adj: Object.assign(pose(b6), { kneeFlex: st.kneeBottom.mean - raw('knee', b6) }, footAdj(st.footBottom, b6)), avg: Object.assign({ kneeFlex: st.kneeBottom }, avg, footAvg(st.footBottom)), more: { ankleRange: st.ankleRange } },
        top: { i: ct.top.i, t: S.t[ct.top.i], phase: 'top', adj: Object.assign(pose(ct.top.i), { kneeFlex: st.kneeTop.mean - raw('knee', ct.top.i), hip: st.hip.mean - raw('hip', ct.top.i) }, footAdj(st.footTop, ct.top.i)), avg: Object.assign({ kneeFlex: st.kneeTop, hip: st.hip }, avg, footAvg(st.footTop)) },
        front: { i: fi, t: S.t[fi], phase: 'auto', adj: pose(fi), avg }
      };
      if (nx && bi !== cb.bottom.i) rep.back = { i: bi, t: S.t[bi], phase: 'auto', adj: pose(bi), avg };
      // Kolano nad pedałem (korba poziomo z przodu): środek kolana względem osi pedału, w długościach korby (+ = przed osią).
      // Oś pedału biorę z dopasowanego okręgu, nie z punktów stopy na jednej klatce; kolano — z klatek, na których stopa jest do 35° od tego
      // położenia. Kolano przesuwa się w tym czasie o 2–4 mm na stopień obrotu, więc zamiast średniej dopasowuję prostą i czytam ją dokładnie
      // przy korbie poziomo. Tylko gdy tor stopy nie jest spłaszczony: skośna kamera skraca wszystko, co poziome.
      const ck = res.crank;
      if (ck && ck.ratio >= 0.9 && ck.ratio <= 1.1) {
        const ix = SIDE[facing >= 0 ? 'r' : 'l'], xs = [], ys = [];
        for (let i = 0; i < frames.length; i++) {
          if (inSeg[i] !== inSeg[i] || !frames[i].lm || Math.min(...[ix.heel, ix.toe, ix.knee].map(j => frames[i].lm[j].v == null ? 1 : frames[i].lm[j].v)) < 0.2) continue;
          const P = bodyPts(frames[i].lm, opts.w, opts.h, facing), fx = P.toe.x - P.heel.x, fy = P.toe.y - P.heel.y, L = Math.hypot(fx, fy); if (L < 1) continue;
          let nx = -fy / L, ny = fx / L; if ((P.ankle.x - P.heel.x) * nx + (P.ankle.y - P.heel.y) * ny > 0) { nx = -nx; ny = -ny; } // oś pedału: 28 mm pod linią pięta–palce, jak w crankFit
          const bx = P.heel.x + 0.7 * fx + nx * ck.r * 28 / 172.5 + (ck.sx || 0), by = P.heel.y + 0.7 * fy + ny * ck.r * 28 / 172.5 + (ck.sy || 0);
          const a = Math.atan2((bx - ck.cx) * facing, ck.cy - by) * 180 / Math.PI - 90;
          if (Math.abs(a) <= 35) { xs.push(a); ys.push((P.knee.x - (ck.cx + facing * ck.r)) * facing / ck.r); }
        }
        if (xs.length >= 10) {
          const n = xs.length, mx = mean(xs), my = mean(ys); let sxx = 0, sxy = 0;
          for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); }
          if (sxx > n * 25) { const b = sxy / sxx, a0 = my - b * mx; rep.front.more = { kops: { mean: a0, sd: Math.sqrt(ys.reduce((s, y, i) => s + (y - a0 - b * xs[i]) * (y - a0 - b * xs[i]), 0) / (n - 2)), n } }; }
        }
      }
      // odcinki filmu, w których trwała ta pozycja
      const spans = []; for (const c of m) { const l = spans[spans.length - 1]; if (l && c.t0 - l[1] < 2.5 * c.period) l[1] = c.t1; else spans.push([c.t0, c.t1]); }
      res.segs.push({ kind: x.kind, n: m.length, cadence: 60 / median(m.map(c => c.period)), spans, stat: st, rep, wx: x.wx, wy: x.wy, forearm: x.forearm, noise });
    }
    return res;
  }

  // ── wnioski z zestawienia pozycji ──
  // rows: [{ name, kind, n, cadence, noise (szum kąta kolana na klatce, °), saddle (mm z zalecenia, + = w górę), soft (zalecenie siodła tylko informacyjne), camera (film z ostrzeżeniem o torze stopy), cockpit (tytuł zalecenia dla kierownicy), move ({ dx, dy } mm, + = dalej / wyżej), m: { kneeBottom, kneeTop, hipTop, torso, … : { value, status, range, sd } } }] — pomiary już ocenione przez silnik (geom.js)
  const step5 = v => Math.round(v / 5) * 5;
  const mvText = (dx, dy) => [Math.abs(dx) >= 3 ? `${Math.round(Math.abs(dx))} mm ${dx > 0 ? 'do przodu' : 'do tyłu'}` : '', Math.abs(dy) >= 3 ? `${Math.round(Math.abs(dy))} mm ${dy > 0 ? 'w górę' : 'w dół'}` : ''].filter(Boolean).join(' i ');
  const spanT = (a, u) => { const lo = Math.round(Math.min(...a)), hi = Math.round(Math.max(...a)); return lo === hi ? lo + u : `${lo}–${hi}${u}`; };

  // Jedna decyzja z wielu pozycji. Siodło i kierownica są na rowerze jedne, a noga pracuje w każdym chwycie tak samo —
  // dlatego pozycje nie dostają osobnych zaleceń, tylko składają się na jedno:
  //  · siodło: z kąta kolana na dole we wszystkich pozycjach (średnia ważona obrotami);
  //  · kierownica: prowadzi pozycja na klamkach (tam jeździ się najdłużej), pozostałe sprawdzają kierunek — gdy któraś ciągnie
  //    w przeciwną stronę, ten kierunek odpada. Krok to najwyżej 30 mm; gdy biodro jest gdzieś poniżej minimum, a ruch je zamyka
  //    (do przodu, w dół) — 15 mm, a przy biodrze dużo poniżej minimum taki ruch odpada w ogóle;
  //  · gdy łokieć w pozycji prowadzącej jest już prawie prosty, a rachunek chce kierownicy dalej (row.hold) — kierownica zostaje;
  //  · podłokietniki lemondki to osobna regulacja — liczone tak samo, z pozycji na lemondce.
  const DEAD = 2; // martwa strefa w stopniach — jak DEADBAND.deg w geom.js
  // waga pozycji = jak często jeździ się w niej na co dzień, w terenie i na zawodach — nie czas na filmie (ustalenie właściciela, 22.12.2026): klamki 5, dolny chwyt 3, na kierownicy 2,
  // aero na klamkach 1; lemondka (osobny zestaw podłokietników) jak klamki. Względem klamek: 1 / 0,6 / 0,4 / 0,2.
  const POS_W = { hoods: 5, drops: 3, tops: 2, aero: 1, clip: 5 }, posW = kind => kind in POS_W ? POS_W[kind] / 5 : 1; // bez rodzaju pozycji (wiersze z testów, stare wyniki) — waga 1
  function decide(rows) {
    const has = k => rows.filter(r => r.m[k] && r.m[k].value != null), D = { saddle: null, fore: null, bars: [], hip: null };
    const kb = has('kneeBottom');
    if (kb.length) {
      const r = kb[0].m.kneeBottom.range, bad = kb.filter(x => x.m.kneeBottom.status !== 'ok'), vals = kb.map(x => x.m.kneeBottom.value);
      const w = kb.reduce((s, x) => s + posW(x.kind), 0), mu = kb.reduce((s, x) => s + x.m.kneeBottom.value * posW(x.kind), 0) / w; // ważone tym, jak często jeździ się w pozycji na co dzień (nie długością ujęcia na filmie)
      // „na granicy”: poza zakresem najwyżej o martwą strefę (2°, ta sama co w silniku: DEAD) — zalecenie pozycji jest wtedy tylko informacją (row.soft)
      const edge = !!r && bad.length > 0 && bad.every(x => x.soft || (x.m.kneeBottom.zone ? x.m.kneeBottom.zone !== 'out' : Math.max(r[0] - x.m.kneeBottom.value, x.m.kneeBottom.value - r[1]) <= DEAD));
      const state = !bad.length || !r ? 'ok' : edge ? 'edge' : mu > r[1] ? 'low' : mu < r[0] ? 'high' : 'mixed'; // low: siodło za nisko
      D.saddle = { kb, r, bad, vals, mu, state, mm: bad.map(x => x.saddle).filter(v => v === +v && v !== 0).map(Math.abs) };
    }
    const hp = has('hipTop');
    if (hp.length) {
      // biodro prowadzi pozycja z największym niedoborem ważonym czasem jazdy w niej (aero na klamkach liczy się w 1/5)
      const def = r => r.m.hipTop.range && r.m.hipTop.range[0] != null ? Math.max(0, r.m.hipTop.range[0] - r.m.hipTop.value) * posW(r.kind) : 0;
      const t = hp.reduce((a, b) => def(b) > def(a) || (def(b) === def(a) && b.m.hipTop.value < a.m.hipTop.value) ? b : a), o = hp.reduce((a, b) => a.m.hipTop.value >= b.m.hipTop.value ? a : b);
      const hmin = t.m.hipTop.range ? t.m.hipTop.range[0] : null, wd = def(t);
      D.hip = { t, o, n: hp.length, bad: wd > DEAD, severe: wd > 2 * DEAD && t.m.hipTop.status === 'bad', min: hmin, wd, w: posW(t.kind) };
    }
    const fix = D.saddle && (D.saddle.state === 'low' || D.saddle.state === 'high');
    // siodło przód–tył: kolano nad pedałem w pozycji podstawowej (klamki). Pomiar z filmu różni się między nagraniami o 2–3 cm,
    // a sama reguła jest umowna — dlatego zmiana dopiero ponad 20 mm poza zakresem i tylko krokiem 10 mm (tak samo liczy geom.js w szczegółach pozycji).
    const kr = rows.find(r => r.kind === 'hoods' && r.m.kops && r.m.kops.value != null && r.m.kops.range) || (rows.some(r => r.kind === 'hoods') ? null : rows.find(r => r.m.kops && r.m.kops.value != null && r.m.kops.range));
    if (kr) {
      const v = kr.m.kops.value, r = kr.m.kops.range, over = v > r[1] ? v - r[1] : v < r[0] ? r[0] - v : 0;
      // całość z rachunku: do 30% w głąb zakresu, co 5 mm (10–30 mm) — korekty mniejszymi krokami na nowym filmie
      D.fore = { row: kr, v, r, over, back: v > r[1], step: over > 20 ? Math.max(10, Math.min(30, step5(over + 0.3 * (r[1] - r[0])))) : 0, wait: false };
    }
    for (const pads of [false, true]) {
      const g = rows.filter(r => (r.kind === 'clip') === pads); if (!g.length) continue;
      const lead = (!pads && g.find(r => r.kind === 'hoods')) || g.find(r => r.cockpit) || g[0];
      const b = { pads, lead, rows: g, sx: 0, sy: 0, full: null, part: false, split: false, hip: null, state: 'ok' };
      if (!g.some(r => r.cockpit)) b.state = 'ok';
      else if (!lead.cockpit) b.state = 'ok';
      else if (lead.hold) b.state = 'hold'; // łokieć już prawie prosty: z rachunku „do przodu”, ale zapasu w rękach nie ma
      else if (!lead.move) b.state = 'text'; // bez skali zdjęcia jest tylko kierunek — w tytule zalecenia
      else {
        let dx = lead.move.dx, dy = lead.move.dy; b.full = { dx, dy };
        const oth = g.filter(r => r !== lead && r.cockpit && r.move);
        const opp = a => Math.abs(lead.move[a]) >= 10 && oth.some(o => Math.abs(o.move[a]) >= 20 && Math.sign(o.move[a]) !== Math.sign(lead.move[a]));
        if (opp('dx')) { dx = 0; b.split = true; }
        if (opp('dy')) { dy = 0; b.split = true; }
        if (D.hip && D.hip.severe) { if (dx > 10) { dx = 0; b.hip = 'stop'; } if (dy < -10) { dy = 0; b.hip = 'stop'; } }
        else if (D.hip && D.hip.bad && (dx > 10 || dy < -10)) b.hip = 'small';
        // całość z rachunku naraz (właściciel woli przestawić od razu i korygować mniejszymi krokami); mały krok tylko wtedy, gdy ruch zamyka biodro na minimum
        const cap = b.hip === 'small' ? 15 : Infinity, k = Math.min(1, cap / Math.max(1e-6, Math.abs(dx), Math.abs(dy)));
        b.sx = step5(dx * k); b.sy = step5(dy * k); b.part = k < 1;
        b.state = b.sx || b.sy ? 'move' : 'none'; b.after = !!fix; // liczone przy obecnym siodle — po jego zmianie do korekty
      }
      // Zamknięte biodro (w którejkolwiek pozycji tej kierownicy): gdy kierownica i tak zostaje, a tułów w każdej pozycji ma zapas do górnej
      // granicy, podnoszę ją o jeden krok 10 mm — to ok. 1° w biodrze i w tułowiu. Gdy siodło czeka na zmianę, najpierw ono.
      if (D.hip && D.hip.bad && g.includes(D.hip.t) && ['ok', 'none', 'hold'].includes(b.state)) {
        const rooms = g.filter(r => r.m.torso && r.m.torso.value != null && r.m.torso.range).map(r => r.m.torso.range[1] - r.m.torso.value), room = rooms.length ? Math.min(...rooms) : 4;
        // ile w górę: tyle, ile brakuje biodru (10 mm ≈ 1°), ale nie więcej, niż tułów ma zapasu w najwyższej pozycji; 10–40 mm
        if (room >= 1.5) { b.state = 'move'; b.sx = 0; b.sy = Math.max(10, Math.min(40, step5(Math.min(D.hip.wd, room) * 10))); b.part = false; b.hip = 'up'; b.after = !!fix; } else b.noRoom = true;
      }
      D.bars.push(b);
    }
    return D;
  }

  // Wynik w kilku linijkach: co zrobić z siodłem i kierownicą (label, text) i jednym zdaniem dlaczego (why).
  // To samo, co w summary(), ale bez wyliczeń — te są w rozwijanym uzasadnieniu.
  function verdict(rows) {
    const D = decide(rows), out = [], N = x => String(Math.round(x));
    if (D.saddle) {
      const s = D.saddle, kn = `kolano na dole ${spanT(s.vals, '°')}`, rg = s.r ? `${N(s.r[0])}–${N(s.r[1])}°` : '';
      if (s.state === 'ok') out.push({ key: 'saddle', label: 'Siodło — wysokość', level: 'ok', text: 'zostaw', why: `${kn}${rg ? ` — w zakresie ${rg}` : ''}` });
      else if (s.state === 'edge') out.push({ key: 'saddle', label: 'Siodło — wysokość', level: 'ok', text: 'zostaw', why: `${kn} — na granicy zakresu ${rg}, różnica mniejsza niż dokładność pomiaru` });
      else if (s.state === 'mixed') out.push({ key: 'saddle', label: 'Siodło — wysokość', level: 'info', text: 'zostaw', why: `${kn}: średnio w zakresie ${rg}, poza nim tylko ${s.bad.map(x => `„${x.name}”`).join(', ')}` });
      else if (!s.mm.length) out.push({ key: 'saddle', label: 'Siodło — wysokość', level: 'warn', text: 'na razie zostaw', why: `${kn} przy zakresie ${rg}, ale wynik zależy od ustawienia stopy — zobacz uzasadnienie` });
      else {
        // całość z rachunku: średnia z pozycji, co 5 mm (5–40 mm); potem nowy film i korekta mniejszym krokiem
        const st = Math.max(5, Math.min(40, step5(s.mm.reduce((a, b) => a + b, 0) / s.mm.length)));
        out.push({ key: 'saddle', label: 'Siodło — wysokość', level: s.bad.some(x => x.m.kneeBottom.status === 'bad') ? 'bad' : 'warn', text: `${st} mm ${s.state === 'low' ? 'w górę' : 'w dół'}`, mm: s.state === 'low' ? st : -st,
          why: `${kn} przy zakresie ${rg}; z rachunku ${spanT(s.mm, ' mm')} w pozycjach — przestaw od razu, potem nagraj nowy film i dokoryguj mniejszym krokiem` });
      }
    }
    if (D.fore) {
      const f = D.fore, where = `kolano przy korbie poziomo ${N(Math.abs(f.v))} mm ${f.v < 0 ? 'za' : 'przed'} osią pedału (umowny zakres: od ${N(Math.abs(f.r[0]))} mm za osią do ${f.r[1] ? `${N(Math.abs(f.r[1]))} mm ${f.r[1] < 0 ? 'za osią' : 'przed osią'}` : 'równo nad osią'})`, lab = 'Siodło — przód–tył';
      if (f.wait && f.step) out.push({ key: 'fore', label: lab, level: 'info', text: 'na razie zostaw', why: `${where}; najpierw wysokość siodła, bo zmienia też to położenie` });
      else if (f.step) out.push({ key: 'fore', label: lab, level: 'info', mm: f.back ? f.step : -f.step, text: `${f.step} mm do ${f.back ? 'tyłu' : 'przodu'}`, why: `${where}; reguła jest umowna, a pomiar z filmu ma dokładność ok. 2–3 cm — po zmianie popraw wysokość siodła (${f.back ? 'ok. 3 mm w dół' : 'ok. 3 mm w górę'} na każde 10 mm) i nagraj nowy film` });
      else out.push({ key: 'fore', label: lab, level: 'ok', text: 'zostaw', why: where + (f.over ? ' — różnica mieści się w dokładności pomiaru z filmu' : '') });
    }
    const elbowTip = b => !b.pads && b.lead && b.lead.m && b.lead.m.elbow && b.lead.m.elbow.value >= ((r => r && r[1] != null ? r[1] - 5 : 165)(b.lead.m.elbow.range)); // jak elbowFull w geom.js
    for (const b of D.bars) {
      const label = b.pads ? 'Podłokietniki' : 'Kierownica', key = b.pads ? 'pads' : 'bar', at = b.rows.length > 1 ? ` w pozycji „${b.lead.name}”` : '', hipAt = D.hip ? `biodro w pozycji „${D.hip.t.name}”` : 'biodro';
      if (b.state === 'wait') out.push({ key, label, level: 'info', text: 'na razie zostaw', why: 'najpierw siodło — jego zmiana przesuwa barki, więc kierownicę ocenisz dopiero na nowym filmie' });
      else if (b.state === 'ok') out.push({ key, label, level: 'ok', text: elbowTip(b) ? 'zostaw, ugnij łokcie (albo 10 mm do tyłu)' : 'zostaw', why: `tułów i bark do nadgarstka${at} mieszczą się w zakresie przy łokciu w normie (łokieć i bark do łokcia nie ruszają kierownicy)` + (elbowTip(b) ? `; łokieć ${N(b.lead.m.elbow.value)}° jest prawie prosty — lżej na dłoniach i karku z ugiętymi łokciami` : '') });
      else if (b.state === 'hold') out.push({ key, label, level: 'ok', text: elbowTip(b) ? 'zostaw, ugnij łokcie (albo 10 mm do tyłu)' : 'zostaw', why: `łokieć${at} jest już prawie prosty${b.lead.m.elbow ? ` (${N(b.lead.m.elbow.value)}°)` : ''} — dalej oznaczałoby wyprostowane ręce i ciężar na dłoniach; niższą pozycję daje obniżanie kierownicy, nie odsuwanie` });
      else if (b.state === 'text') out.push({ key, label, level: 'warn', text: b.lead.cockpit[0].toLowerCase() + b.lead.cockpit.slice(1), why: '' });
      else if (b.state === 'none') out.push({ key, label, level: 'info', text: 'zostaw', why: b.hip === 'stop' ? `z rachunku wychodzi ${mvText(b.full.dx, b.full.dy)}, ale ${hipAt} jest już za ciasne` : b.split ? 'pozycje ciągną w przeciwne strony — żadna zmiana nie pomoże wszystkim' : 'różnica jest mniejsza niż 5 mm' });
      else {
        const why = [];
        if (b.hip === 'up') why.push(`otwiera ${hipAt} (${N(D.hip.t.m.hipTop.value)}° przy minimum ${N(D.hip.min)}°): ok. 1° na 10 mm, tyle mieści się w zapasie tułowia`);
        else if (b.hip === 'small') why.push(`mały krok, bo ${hipAt} jest na minimum`);
        else if (b.hip === 'stop') why.push(`tylko tyle, bo ${hipAt} jest już za ciasne`);
        else if (b.part) why.push(`z rachunku wychodzi ${mvText(b.full.dx, b.full.dy)}`);
        if (b.after) why.push('liczone przy obecnym siodle — po jego zmianie dokoryguj mniejszym krokiem');
        if (b.split) why.push('w drugim kierunku pozycje się nie zgadzają');
        if (!b.pads && b.sx > 0) why.push('gdyby po zmianie łokcie się prostowały albo ciążyło na dłoniach — cofnij');
        why.push('potem nagraj nowy film');
        out.push({ key, label, level: 'warn', text: mvText(b.sx, b.sy), dx: b.sx, dy: b.sy, why: why.join('; ') });
      }
    }
    if (D.hip && D.hip.bad) {
      const h = D.hip, moved = D.bars.some(b => b.state === 'move'), noRoom = D.bars.some(b => b.noRoom);
      out.push({ key: 'hip', label: 'Biodro', level: h.severe ? 'bad' : 'warn', text: `pilnuj w pozycji „${h.t.name}”`,
        why: `${N(h.t.m.hipTop.value)}°${h.min != null ? ` przy minimum ${N(h.min)}°` : ' — poniżej minimum'}` + (moved ? '; sprawdź ten kąt na nowym filmie' : noRoom ? `; ${h.t.kind === 'clip' ? 'nakładka' : 'kierownica'} wyżej wyprostowałaby tułów ponad zakres w innej pozycji — zostaw i obserwuj` : `; otwiera je ${h.t.kind === 'clip' ? 'wyższa nakładka' : 'kierownica wyżej'} — po zmianie siodła sprawdź na nowym filmie`) });
    }
    const cam = rows.map(r => r.camera).find(Boolean), blur = rows.some(r => r.noise > 4);
    if (cam && cam !== 'noisy') out.push({ key: 'film', label: 'Film', level: 'warn', text: 'wynik orientacyjny', why: 'kamera stała skośnie albo za nisko lub za wysoko — nagraj prostopadle do roweru, z wysokości bioder' });
    else if (cam || blur) out.push({ key: 'film', label: 'Film', level: 'info', text: 'kierunek pewny, milimetry orientacyjne', why: 'punkty nogi skaczą między klatkami (rozmycie) — pomoże mocniejsze światło na rower' });
    return out;
  }

  function summary(rows) {
    const out = [], N = x => String(Math.round(x)), has = k => rows.filter(r => r.m[k] && r.m[k].value != null), D = decide(rows);
    const span = (a, u) => { const lo = Math.min(...a), hi = Math.max(...a); return N(lo) === N(hi) ? N(lo) + u : `${N(lo)}–${N(hi)}${u}`; };
    // Najpierw to, na ile temu filmowi można ufać — reszta wniosków ma sens dopiero w tym świetle.
    const pre = [];
    const skew = rows.some(r => r.camera && r.camera !== 'noisy'), noisy = !skew && rows.some(r => r.camera), blur = rows.filter(r => r.noise > 4);
    const light = 'Pomaga przede wszystkim mocne światło na rower (krótszy czas naświetlania to mniej rozmycia); także 60 klatek/s, jeśli aparat na to pozwala.';
    if (skew) pre.push({ level: 'warn', text: 'Ten film daje tylko orientacyjne wyniki: tor stopy nie jest okręgiem — kamera stała skośnie albo model gubił stopę (szczegóły w pierwszym zaleceniu pozycji). Kąty mogą być przekłamane o kilka stopni, więc wnioski poniżej czytaj jako kierunek zmian, a nie liczby do ustawienia.' });
    if (noisy) pre.push({ level: 'info', text: 'Stopa na filmie jest rozmyta: jej tor ma kształt okręgu (kamera stoi dobrze), ale punkty skaczą. Kąty mogą być przekłamane o 2–3°, a milimetry traktuj ostrożnie.' +
      (blur.length ? ` W pozycjach ${blur.map(x => `„${x.name}”`).join(', ')} kąt kolana skacze z klatki na klatkę o ok. ${span(blur.map(x => x.noise), '°')}.` : '') + ' ' + light });
    else if (blur.length) pre.push({ level: 'warn', text: `Nagranie jest mało czytelne (${blur.map(x => x.name).join(', ')}): kąt kolana skacze z klatki na klatkę o ok. ${span(blur.map(x => x.noise), '°')} — zwykle przez rozmytą stopę i kolano. Kąty biorę ze średniego przebiegu obrotu, ale milimetry traktuj ostrożnie. ${light}` });
    // Stopa na dole jest zmierzona — o „sięganie palcami” nie pytam (22.12): w normie „nie sięgasz do pedału” (argument przeciw
    // obniżaniu siodła), palce mocno w dół „sięgasz do pedału, siodło prawdopodobnie za wysoko”, bez pomiaru — nic o sięganiu.
    const ft0 = has('foot').filter(x => x.m.foot.range), footToes = () => ft0.some(x => x.m.foot.value > x.m.foot.range[1]);
    const footSay = (okTail, toesTail) => !ft0.length ? '' : footToes() ? `Stopa na dole ${span(ft0.map(x => x.m.foot.value), '°')}, sięgasz do pedału, siodło prawdopodobnie za wysoko${toesTail}`
      : ft0.every(x => x.m.foot.value >= x.m.foot.range[0]) ? `Stopa na dole ${span(ft0.map(x => x.m.foot.value), '°')}, nie sięgasz do pedału${okTail}` : '';
    const kb = has('kneeBottom'); let high = false; // siodło za wysoko (zalecenie: w dół)
    if (kb.length) {
      const r = kb[0].m.kneeBottom.range, bad = kb.filter(x => x.m.kneeBottom.status !== 'ok'), vals = kb.map(x => x.m.kneeBottom.value);
      const w = kb.reduce((s, x) => s + posW(x.kind), 0), mu = kb.reduce((s, x) => s + x.m.kneeBottom.value * posW(x.kind), 0) / w; // ważone tym, jak często jeździ się w pozycji na co dzień (nie długością ujęcia na filmie)
      let s = `Kolano na dole obrotu: ${span(vals, '°')}${r ? ` (zakres ${N(r[0])}–${N(r[1])}°)` : ''}. `, lvl = bad.length ? 'warn' : 'ok';
      // „na granicy”: poza zakresem najwyżej o 2,5° (zalecenie pozycji jest wtedy tylko informacją, row.soft) — to mniej niż dokładność pomiaru
      const edge = bad.length && bad.every(x => x.soft || (r && Math.max(r[0] - x.m.kneeBottom.value, x.m.kneeBottom.value - r[1]) <= 2.5));
      if (!bad.length) s += 'Wysokość siodła pasuje we wszystkich pozycjach.';
      else if (edge && r) {
        lvl = 'info'; high = false;
        s += `To granica zakresu (${bad.map(x => x.name).join(', ')}): różnica mieści się w dokładności pomiaru z filmu, więc siodła nie trzeba zmieniać. ` +
          (mu < (r[0] + r[1]) / 2 ? footSay(' — to przemawia przeciw obniżaniu siodła. ', ' — opuść je o 3–5 mm i porównaj.') + (footToes() ? '' : 'Jeśli czujesz kołysanie bioder albo ból z tyłu kolana, opuść je o 3–5 mm i porównaj.')
            : 'Jeśli czujesz ból albo ucisk z przodu kolana, podnieś je o 3–5 mm i porównaj.');
      } else if (r) {
        // ile milimetrów: z zaleceń pozycji (row.saddle, + = w górę); pozycje dają różne liczby, więc podaję widełki i mały krok
        const mm = bad.map(x => x.saddle).filter(v => v === +v && v !== 0).map(Math.abs), how = d => mm.length ? ` Z pozycji wychodzi ${span(mm, ' mm')} ${d} — przestaw od razu tyle, ile wychodzi średnio, nagraj nowy film i dokoryguj mniejszym krokiem.` : '';
        high = mu < r[0];
        s += mu > r[1] ? `Kolano prostuje się za mało (${bad.map(x => x.name).join(', ')}) — siodło jest za nisko.${how('w górę')}` : mu < r[0] ? `Noga prostuje się za mocno (${bad.map(x => x.name).join(', ')}) — siodło jest za wysoko.${how('w dół')}${footToes() ? '' : footSay(' — to przemawia przeciw obniżaniu, więc przed zmianą obejrzyj klatki kontrolne (biodro, kolano, kostka).', '')}` : `Poza zakresem tylko: ${bad.map(x => x.name).join(', ')}.`;
      }
      out.push({ level: lvl, text: s });
      if (kb.length > 1 && Math.max(...vals) - Math.min(...vals) >= 5) {
        const lo = kb.reduce((a, b) => a.m.kneeBottom.value <= b.m.kneeBottom.value ? a : b), hi = kb.reduce((a, b) => a.m.kneeBottom.value >= b.m.kneeBottom.value ? a : b);
        // skąd różnica: stopa (uniesiona pięta zgina kolano) albo miejsce na siodle
        const df = hi.m.foot && lo.m.foot ? hi.m.foot.value - lo.m.foot.value : null;
        const why = df == null ? `w pozycji „${hi.name}” przesuwasz się na siodle albo mocniej opuszczasz palce.`
          : df >= 6 ? `w pozycji „${hi.name}” opuszczasz palce o ${N(df)}° mocniej, a uniesiona pięta zgina kolano.`
          : `stopa pracuje podobnie (różnica ${N(Math.abs(df))}°), więc w pozycji „${hi.name}” siedzisz inaczej na siodle — zwykle bliżej jego nosa.`;
        out.push({ level: 'info', text: `Między pozycjami kolano na dole różni się o ${N(hi.m.kneeBottom.value - lo.m.kneeBottom.value)}° (${lo.name}: ${N(lo.m.kneeBottom.value)}°, ${hi.name}: ${N(hi.m.kneeBottom.value)}°) — ${why}` });
      }
      const shaky = kb.filter(x => x.m.kneeBottom.sd > 4 && !(x.noise > 4)); // przy rozmytym nagraniu rozrzut to szum punktów, nie ruch — o tym niżej
      if (shaky.length) out.push({ level: 'info', text: `Nierówny ruch: w pozycji ${shaky.map(x => `„${x.name}” ±${N(x.m.kneeBottom.sd)}°`).join(', ')} kolano na dole zmienia się z obrotu na obrót — kołyszesz biodrami albo nagranie jest za ciemne lub rozmyte.` });
    }
    const fo = has('foot');
    if (fo.length) {
      const toes = fo.filter(x => x.m.foot.status !== 'ok' && x.m.foot.range && x.m.foot.value > x.m.foot.range[1]), heel = fo.filter(x => x.m.foot.status !== 'ok' && x.m.foot.range && x.m.foot.value < x.m.foot.range[0]), ar = has('ankleRange');
      let s = `Stopa na dole obrotu: ${span(fo.map(x => x.m.foot.value), '°')} (plus = palce niżej niż pięta)` + (ar.length ? `, kostka pracuje w zakresie ${span(ar.map(x => x.m.ankleRange.value), '°')}` : '') + '. ';
      s += toes.length ? `Mocno opuszczone palce (${toes.map(x => x.name).join(', ')}) — sięgasz do pedału, siodło prawdopodobnie za wysoko: uniesiona pięta zgina kolano, więc siodło jest wyżej, niż pokazuje sam kąt kolana.`
        : heel.length ? `Pięta opada poniżej palców (${heel.map(x => x.name).join(', ')}) — to prostuje kolano, więc siodło może być niżej, niż pokazuje sam kąt kolana.`
        : 'Nie sięgasz do pedału — to typowe ułożenie, więc kąt kolana dobrze opisuje wysokość siodła.';
      out.push({ level: toes.length ? 'warn' : heel.length ? 'info' : 'ok', text: s });
    }
    const kp = has('kops');
    if (kp.length) {
      const sg = v => (v > 0 ? '+' : v < 0 ? '−' : '') + N(Math.abs(v));
      out.push({ level: 'info', text: `Kolano nad pedałem (korba poziomo z przodu): ${kp.map(x => `${x.name} ${sg(x.m.kops.value)} mm`).join(', ')} — plus to kolano przed osią pedału. Oceniam tylko pozycję na klamkach` +
        (kp.length < rows.length ? ', a w niskich chwytach nie mierzę wcale: łokieć zasłania tam kolano i pomiar się rozjeżdża. ' : '. ') + 'Reguła jest umowna, a pomiar z filmu ma dokładność ok. 2–3 cm.' });
    }
    // kierownica: wyliczenia wszystkich pozycji obok siebie i jedna decyzja (decide) — kierownica jest na rowerze jedna
    for (const b of D.bars) {
      if (!b.rows.some(r => r.cockpit)) continue;
      const lab = b.pads ? 'Podłokietniki' : 'Kierownica', many = b.rows.length > 1, stays = b.pads ? 'podłokietniki zostają' : 'kierownica zostaje';
      const one = r => !r.cockpit ? 'w zakresach' : r.hold ? 'nie odsuwać (łokieć prawie prosty)' : r.move ? mvText(r.move.dx, r.move.dy) || 'bez zmian' : r.cockpit[0].toLowerCase() + r.cockpit.slice(1);
      let s = `${lab} — z rachunku: ${b.rows.map(r => many ? `${r.name}: ${one(r)}` : one(r)).join('; ')}. `;
      const lead = many ? `${b.pads ? 'Podłokietniki są jedne' : 'Kierownica jest jedna'}, więc prowadzi pozycja „${b.lead.name}”, a pozostałe sprawdzają kierunek. ` : '';
      if (b.state === 'wait') s += 'Najpierw popraw siodło i nagraj film jeszcze raz: zmiana siodła przesuwa barki względem kierownicy.';
      else if (b.state === 'hold') s += `${lead}W niej łokieć jest już prawie prosty, więc odsunięcie kierownicy skończyłoby się jazdą na wyprostowanych rękach — ${stays}. Niższą pozycję daje obniżanie kierownicy po 5–10 mm.`;
      else if (b.state === 'ok') s += `${lead}W niej tułów, bark i łokieć mieszczą się w zakresach, więc ${stays}.`;
      else if (b.state === 'none') s += lead + (b.hip === 'stop' ? `Ruch do przodu albo w dół odpada, bo biodro jest już za ciasne — ${stays}.` : b.split ? `Pozycje ciągną w przeciwne strony, więc ${stays}.` : `Różnica jest mniejsza niż 5 mm — ${stays}.`);
      else if (b.state === 'move') s += `${lead}Do przestawienia: ${mvText(b.sx, b.sy)}` + (b.after ? ' (liczone przy obecnym siodle — po jego zmianie dokoryguj mniejszym krokiem)' : '') + '.' +
        (b.split ? ' W drugim kierunku pozycje się nie zgadzają, więc go pomijam.' : '') + (b.hip === 'small' ? ' Krok jest ograniczony do 15 mm, bo biodro jest na minimum (niżej).' : b.hip === 'stop' ? ' Ruch, który zamyka biodro, pomijam (niżej).' : '');
      out.push({ level: 'info', text: s.trim() });
    }
    if (D.hip) {
      const t = D.hip.t, o = D.hip.o, bad = D.hip.bad, hb = D.bars.find(x => x.hip), what = t.kind === 'clip' ? 'wyżej ustawiona lemondka (podłokietniki)' : 'wyżej ustawiona kierownica';
      // Zalecenia potrafią ciągnąć w przeciwne strony: opuszczenie siodła i kierownica dalej albo niżej zamykają biodro. Mówię o tym wprost.
      const notes = [high ? 'opuszczenie siodła zamyka biodro jeszcze bardziej — zmieniaj siodło małymi krokami i pilnuj tego kąta' : '',
        hb && hb.hip === 'up' ? `dlatego ${hb.pads ? 'podłokietniki idą' : 'kierownica idzie'} ${hb.sy} mm w górę` : hb ? (hb.hip === 'stop' ? `${hb.pads ? 'podłokietniki nie idą' : 'kierownica nie idzie'} dalej ani niżej, choć rachunek tak podpowiada` : `krok ${hb.pads ? 'podłokietników' : 'kierownicy'} jest zmniejszony, bo ruch do przodu albo w dół zamyka biodro jeszcze bardziej`) : ''].filter(Boolean);
      out.push({ level: bad ? 'warn' : 'ok', text: `Najciaśniejsze biodro: ${t.name}, ${N(t.m.hipTop.value)}°` + (D.hip.n > 1 ? ` (najluźniej ${o.name}: ${N(o.m.hipTop.value)}°)` : '') +
        (bad ? ` — poniżej minimum dla tej pozycji. Pomaga ${what}.` +
          (notes.length ? ` ${hb && hb.hip === 'up' && !high ? 'Wniosek' : 'To się kłóci z innymi wnioskami'}: ${notes.join('; ')}. Jeśli w pozycji „${t.name}” jeździsz rzadko, możesz ją traktować ulgowo.` : '')
          : ' — mieści się w minimum.') });
    }
    const to = has('torso');
    if (to.length > 1) { const lo = to.reduce((a, b) => a.m.torso.value <= b.m.torso.value ? a : b), hi = to.reduce((a, b) => a.m.torso.value >= b.m.torso.value ? a : b); out.push({ level: 'info', text: `Tułów: od ${N(hi.m.torso.value)}° (${hi.name}) do ${N(lo.m.torso.value)}° (${lo.name}).` }); }
    const few = rows.filter(r => r.n < 8);
    if (few.length) out.push({ level: 'info', text: `Mało obrotów: ${few.map(x => `${x.name} (${x.n})`).join(', ')} — z kilku obrotów średnie są chwiejne. Kręć w każdej pozycji 20–30 s, wtedy wynik jest pewny.` });
    const cad = rows.filter(r => r.cadence).map(r => r.cadence);
    if (cad.length) out.push({ level: 'info', text: `Kadencja ${span(cad, ' obr./min')}, razem ${rows.reduce((s, r) => s + r.n, 0)} obrotów w ${rows.length} ${rows.length === 1 ? 'pozycji' : 'pozycjach'}.` });
    return pre.concat(out);
  }

  return { KINDS, SIDE, POS_W, posW, analyze, summary, verdict, decide, crankFit, circle, phases, wave, signals, smooth, vertex, extrema, cycles, cluster, classify, facingOf, bodyPts, robust, median };
});
