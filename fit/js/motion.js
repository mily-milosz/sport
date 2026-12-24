// Ironroad · Bike fit — film: z sylwetki znalezionej na kolejnych klatkach robi obroty korby, pozycje i liczby dla każdej z nich.
// Czyste funkcje, bez DOM. Wejście: klatki { t (s), lm: 33 punkty modelu pozy { x, y (0–1), v (pewność) } albo null }.
// Używa tego tylko analiza filmu w skillu bikefit-film (Node); strona liczy zdjęcia i tego pliku nie wczytuje.
module.exports = (function () {
  'use strict';
  const EXT6 = 3; // o tyle stopni kolano przy 6:00 jest bardziej zgięte niż w najdalszym wyproście (Millour i in. 2019: 3°; model nogi na 6026 osobach: 3,5°, od 2 do 5,6)
  const DEG = 180 / Math.PI;
  const SIDE = { r: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 }, l: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 } };
  const KINDS = { hoods: 'Klamki', flat: 'Kierownica', tops: 'Na kierownicy', drops: 'Dolny chwyt', aero: 'Aero na klamkach', clip: 'Lemondka' };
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

  // czy wszystkie te punkty modelu widać (pewność co najmniej 0,2; bez podanej pewności — tak)
  const seen = (lm, ...ids) => ids.every(j => lm[j].v == null || lm[j].v >= 0.2);
  // Oś pedału z punktów stopy: 70% długości od pięty i 28 mm (przy korbie 172,5 mm) pod linią pięta–palce, po stronie podeszwy.
  // r — promień korby w pikselach (0 — sam przód stopy); nx, ny — kierunek podeszwy. Null, gdy stopa jest punktem.
  function axle(P, r) {
    const fx = P.toe.x - P.heel.x, fy = P.toe.y - P.heel.y, L = Math.hypot(fx, fy); if (L < 1) return null;
    let nx = -fy / L, ny = fx / L; if ((P.ankle.x - P.heel.x) * nx + (P.ankle.y - P.heel.y) * ny > 0) { nx = -nx; ny = -ny; }
    const k = r * 28 / 172.5; return { x: P.heel.x + 0.7 * fx + nx * k, y: P.heel.y + 0.7 * fy + ny * k, nx, ny };
  }

  // ── sygnały klatka po klatce ──
  function signals(frames, w, h, facing) {
    const n = frames.length, S = { t: new Float64Array(n), ok: new Uint8Array(n) };
    for (const k of ['knee', 'hip', 'torso', 'shoulder', 'shoulderWrist', 'elbow', 'forearm', 'foot', 'ankle', 'wx', 'wy', 'hx', 'hy', 'trunk']) S[k] = new Float64Array(n).fill(NaN);
    const ix = SIDE[facing >= 0 ? 'r' : 'l'];
    frames.forEach((fr, i) => {
      S.t[i] = fr.t; if (!fr.lm) return;
      if (!seen(fr.lm, ix.hip, ix.knee, ix.ankle, ix.shoulder)) return;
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
      if (seen(fr.lm, ix.heel, ix.toe) && dist(P.heel, P.toe) > 1) {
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
      if (!fr.lm || ph[i] !== ph[i] || !seen(fr.lm, ix.heel, ix.toe, ix.ankle)) return;
      const q = axle(bodyPts(fr.lm, w, h, facing), 0); if (q) raw.push(Object.assign(q, { b: Math.min(23, Math.floor(ph[i] * 24)) }));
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
    // osie pełnej elipsy, pod dowolnym kątem: skos razem z pochyleniem kamery zostawia szerokość równą wysokości, a elipsa jest wtedy przekręcona.
    // Tylko gdy punkty naprawdę leżą na elipsie (rozrzut do 0,025 promienia): przy rozmytej stopie osie to szum.
    let axes = null; const E5 = pts.map(p => { const u = (p.x - fit.cx) / fit.r, v = (p.y - fit.cy) / fit.r; return [u * u, u * v, v * v, u, v]; }), el = lsq(E5, pts.map(() => 1)), away = el ? Math.sqrt(mean(E5.map(r => (r.reduce((a, x, j) => a + x * el[j], 0) - 1) ** 2))) / 2 : 1;
    if (away <= 0.025) { const s = (el[0] + el[2]) / 2, d = Math.hypot((el[0] - el[2]) / 2, el[1] / 2); if (s > d) axes = Math.sqrt((s - d) / (s + d)); }
    const ok = rms <= 0.1 && ratio >= 0.9 && ratio <= 1.1 && fit.r >= 0.02 * Math.max(w, h);
    return { cx: fit.cx, cy: fit.cy, r: fit.r, rms, ratio, axes, n: raw.length, ok };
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
    if (grip === 'flat') bar.forEach(x => { x.kind = 'flat'; }); // MTB: jeden chwyt
    else if (bar.length === 1) bar[0].kind = grip && KINDS[grip] && grip !== 'clip' && grip !== 'aero' ? grip : 'hoods';
    else if (bar.length > 1) {
      const top = Math.max(...bar.map(x => x.wy)), low = bar.slice().sort((a, b) => a.wy - b.wy)[0];
      if (top - low.wy >= 0.15) { low.kind = 'drops'; bar = bar.filter(x => x !== low); }
      const fwd = Math.max(...bar.map(x => x.wx)), near = bar.slice().sort((a, b) => a.wx - b.wx)[0];
      if (bar.length > 1 && fwd - near.wx >= 0.1) near.kind = 'tops';
      // więcej niż dwa ułożenia: każde dostaje nazwę tego krańca (na kierownicy / klamki), do którego ma bliżej dłońmi
      for (const x of bar) if (!x.kind) x.kind = near.kind === 'tops' && x.wx - near.wx < 0.4 * (fwd - near.wx) ? 'tops' : 'hoods';
    }
    { // ten sam chwyt trzymany trochę inaczej to jedna pozycja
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
    const res = { facing, frames: frames.length, found, cycles: cyc.length, segs: [] };
    const ph = phases(S, cyc);
    res.crank = crankFit(frames, ph, opts.w, opts.h, facing); // { cx, cy, r (piksele klatki), rms, ratio, n, ok } albo null
    // Suport podany z zewnątrz (tarcza na tle filmu albo ręcznie): środek okręgu stąd, promień i jakość toru z punktów stopy.
    // sx, sy — o ile tor stopy był przesunięty; o tyle samo poprawiam oś pedału liczoną ze stopy (kolano nad pedałem).
    if (res.crank && opts.bb && opts.bb.x === opts.bb.x && opts.bb.y === opts.bb.y) {
      const ck = res.crank;
      Object.assign(ck, { sx: opts.bb.x - ck.cx, sy: opts.bb.y - ck.cy, cx: opts.bb.x, cy: opts.bb.y, bb: opts.bb.src || 'manual' });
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
        // który wypada wcześniej i jest o ok. 3° prostszy (EXT6). Położenie korby biorę z osi pedału względem suportu z dopasowanego okręgu;
        // gdy okręgu nie ma albo wynik odbiega od największego wyprostu za bardzo, biorę największy wyprost i dodaję EXT6 (st.kneeAt mówi, co wzięto).
        // Za bardzo: przy niepewnym okręgu ponad 6°, przy pewnym (oś pedału z buta, rozrzut do 0,05) ponad 15°. Na filmie 5 różnica wynosi
        // 5,9°, a w jego odbiciu 6,1° — stały próg 6° dawał tam kolano na klamkach 41,8° i 35,6° (22.12).
        const ck0 = res.crank, far6 = ck0 && ck0.ok && ck0.rms != null && ck0.rms <= 0.05 ? 15 : 6;
        if (ck0 && ck0.ratio >= 0.85 && ck0.ratio <= 1.15) {
          const ix = SIDE[facing >= 0 ? 'r' : 'l'], pc = new Float64Array(frames.length).fill(NaN);
          for (let i = 0; i < frames.length; i++) {
            if (inSeg[i] !== inSeg[i] || !frames[i].lm || !seen(frames[i].lm, ix.heel, ix.toe)) continue;
            const q = axle(bodyPts(frames[i].lm, opts.w, opts.h, facing), ck0.r); if (!q) continue;
            let a = Math.atan2((q.x + (ck0.sx || 0) - ck0.cx) * facing, ck0.cy - q.y - (ck0.sy || 0)) / (2 * Math.PI); if (a < 0) a += 1; // 0 — pedał u góry, 0,25 — z przodu, 0,5 — na dole
            pc[i] = a;
          }
          const wc = wave(pc, S.knee), k6 = wc ? wc.at(0.5) : NaN;
          if (k6 === k6 && k6 >= wk.min - 1 && k6 - wk.min <= far6) { set('kneeBottom', k6); st.kneeAt = '6:00'; st.kneeMinExt = wk.min; pcAll = pc;
            // stopa z tej samej chwili co kolano; do 24.12.2026 była z największego wyprostu, czyli o ok. 5° mniej (20 kolarzy: 4,8 ± 2,0°)
            const wf6 = wave(pc, S.foot), f6 = wf6 ? wf6.at(0.5) : NaN; if (f6 === f6) set('footBottom', f6); }
        }
      }
      // norma jest dla 6:00; tu też trafia krótki chwyt (poniżej 40 klatek nie ma przebiegu): bez tego miał kolano o ok. 3° prostsze niż pozostałe chwyty na tym samym siodle
      if (!st.kneeAt && st.kneeBottom) { const min = st.kneeBottom.mean; set('kneeBottom', min + EXT6); st.kneeAt = 'wyprost + ' + EXT6 + '°'; st.kneeMinExt = min; if (st.footBottom) set('footBottom', st.footBottom.mean + 5); }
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
          if (inSeg[i] !== inSeg[i] || !frames[i].lm || !seen(frames[i].lm, ix.heel, ix.toe, ix.knee)) continue;
          const P = bodyPts(frames[i].lm, opts.w, opts.h, facing), q = axle(P, ck.r); if (!q) continue;
          const a = Math.atan2((q.x + (ck.sx || 0) - ck.cx) * facing, ck.cy - q.y - (ck.sy || 0)) * 180 / Math.PI - 90;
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
      res.segs.push({ kind: x.kind, n: m.length, cadence: 60 / median(m.map(c => c.period)), spans, stat: st, rep, wx: x.wx, wy: x.wy, forearm: x.forearm, noise, crankAt: pcAll }); // crankAt — położenie korby na klatkach, z którego jest kolano przy 6:00 (null, gdy kolano jest z wyprostu)
    }
    return res;
  }

  // Waga chwytu = jak często jeździ się w nim na co dzień, w terenie i na zawodach — nie długość ujęcia na filmie (ustalenie właściciela, 22.12.2026).
  // Prosta kierownica i lemondka jak klamki.
  const POS_W = { hoods: 5, flat: 5, drops: 3, tops: 2, aero: 1, clip: 5 };

  return { KINDS, SIDE, POS_W, analyze, crankFit, circle, phases, wave, signals, cycles, classify, bodyPts, median };
})();
