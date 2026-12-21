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
    for (const k of ['knee', 'hip', 'torso', 'shoulder', 'elbow', 'forearm', 'foot', 'ankle', 'wx', 'wy', 'hx', 'hy', 'trunk']) S[k] = new Float64Array(n).fill(NaN);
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
        torso: av('torso'), shoulder: av('shoulder'), elbow: av('elbow'), forearm: av('forearm'), wx, wy, moving: handMove > 0.1,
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
  function crankFit(frames, cyc, w, h, facing) {
    const ix = SIDE[facing >= 0 ? 'r' : 'l'], raw = []; let c = 0;
    for (const fr of frames) {
      if (!fr.lm) continue;
      while (c < cyc.length && cyc[c].t1 < fr.t) c++;
      if (c >= cyc.length) break;
      if (fr.t < cyc[c].t0 || Math.min(...[ix.heel, ix.toe, ix.ankle].map(j => fr.lm[j].v == null ? 1 : fr.lm[j].v)) < 0.2) continue;
      const P = bodyPts(fr.lm, w, h, facing), fx = P.toe.x - P.heel.x, fy = P.toe.y - P.heel.y, L = Math.hypot(fx, fy);
      if (L < 1) continue;
      let nx = -fy / L, ny = fx / L; if ((P.ankle.x - P.heel.x) * nx + (P.ankle.y - P.heel.y) * ny > 0) { nx = -nx; ny = -ny; } // w stronę podeszwy
      raw.push({ x: P.heel.x + 0.7 * fx, y: P.heel.y + 0.7 * fy, nx, ny });
    }
    if (raw.length < 30) return null;
    // oś pedału leży ok. 28 mm pod linią pięta–palce; ile to pikseli, wiem dopiero z promienia — stąd kolejne przybliżenia
    let fit = null, pts = null, off = 0, dev = null;
    for (let pass = 0; pass < 3; pass++) {
      pts = raw.map(p => ({ x: p.x + p.nx * off, y: p.y + p.ny * off }));
      fit = circle(pts); if (!fit) return null;
      for (let k = 0; k < 2; k++) { // bez klatek, na których model zgubił stopę
        dev = pts.map(p => Math.abs(Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r));
        const lim = Math.max(3 * 1.4826 * median(dev), 0.04 * fit.r);
        pts = pts.filter((p, i) => dev[i] <= lim); fit = circle(pts); if (!fit) return null;
      }
      off = fit.r * 28 / 172.5;
    }
    dev = pts.map(p => Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r);
    const rms = Math.sqrt(mean(dev.map(d => d * d))) / fit.r, bins = new Array(12).fill(0);
    for (const p of pts) bins[Math.min(11, Math.floor((Math.atan2(p.y - fit.cy, p.x - fit.cx) + Math.PI) / (Math.PI / 6)))]++;
    if (pts.length < 30 || rms > 0.15 || bins.filter(n => n >= 2).length < 11 || fit.r < 0.02 * Math.max(w, h)) return null; // stopa musi być widziana na całym obrocie
    // spłaszczenie toru: okrąg oglądany skośnie jest elipsą — stosunek półosi poziomej do pionowej mówi, czy kamera stoi prostopadle
    let ratio = 1;
    const e = lsq(pts.map(p => { const u = (p.x - fit.cx) / fit.r, v = (p.y - fit.cy) / fit.r; return [u * u, v * v, u, v]; }), pts.map(() => 1));
    if (e && e[0] > 0 && e[1] > 0) ratio = Math.sqrt(e[1] / e[0]);
    return { cx: fit.cx, cy: fit.cy, r: fit.r, rms, ratio, n: pts.length };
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
  // rodzaj chwytu. Lemondka: przedramiona prawie poziomo przy zgiętym łokciu. Reszta względem siebie: najniżej dłonie — dolny chwyt,
  // z pozostałych najbliżej bioder — na kierownicy, najdalej — klamki. Jedna pozycja bez lemondki to chwyt z ustawień.
  function classify(groups, grip) {
    const d = groups.map(g => ({ g, elbow: median(g.m.map(c => c.elbow)), forearm: median(g.m.map(c => c.forearm)), wx: g.c.wx, wy: g.c.wy }));
    for (const x of d) x.kind = x.elbow <= 130 && x.forearm >= -15 && x.forearm <= 35 ? 'clip' : null;
    let bar = d.filter(x => !x.kind);
    if (bar.length === 1) bar[0].kind = grip && KINDS[grip] && grip !== 'clip' ? grip : 'hoods';
    else if (bar.length > 1) {
      const top = Math.max(...bar.map(x => x.wy)), low = bar.slice().sort((a, b) => a.wy - b.wy)[0];
      if (top - low.wy >= 0.15) { low.kind = 'drops'; bar = bar.filter(x => x !== low); }
      const fwd = Math.max(...bar.map(x => x.wx)), near = bar.slice().sort((a, b) => a.wx - b.wx)[0];
      if (bar.length > 1 && fwd - near.wx >= 0.1) near.kind = 'tops';
      for (const x of bar) if (!x.kind) x.kind = 'hoods';
    }
    return d;
  }

  // ── całość ──
  // opts: { w, h (piksele klatki), grip (chwyt z ustawień), minCycles }
  function analyze(frames, opts) {
    opts = Object.assign({ w: 1, h: 1, grip: 'hoods', minCycles: 5 }, opts);
    const facing = facingOf(frames), S = signals(frames, opts.w, opts.h, facing), cyc = cycles(S);
    const found = frames.reduce((n, f) => n + (f.lm ? 1 : 0), 0);
    const res = { facing, frames: frames.length, found, cycles: cyc.length, segs: [], t0: cyc.length ? cyc[0].t0 : null, t1: cyc.length ? cyc[cyc.length - 1].t1 : null };
    // przebieg kąta kolana do podglądu na osi czasu (co klatkę, zaokrąglony; null — bez sylwetki)
    res.track = { t: Array.from(S.t, x => Math.round(x * 100) / 100), knee: Array.from(S.knee, x => x === x ? Math.round(x) : null) };
    res.crank = crankFit(frames, cyc, opts.w, opts.h, facing); // { cx, cy, r (piksele klatki), rms, ratio, n } albo null
    const raw = (k, i) => S[k][i];
    for (const x of classify(cluster(cyc, opts.minCycles), opts.grip)) {
      const m = x.g.m, st = {
        kneeBottom: robust(m.map(c => c.kneeMin)), kneeTop: robust(m.map(c => c.kneeMax)), hip: robust(m.map(c => c.hipMin)),
        torso: robust(m.map(c => c.torso)), shoulder: robust(m.map(c => c.shoulder)), elbow: robust(m.map(c => c.elbow)),
        footBottom: robust(m.map(c => c.footBottom)), footTop: robust(m.map(c => c.footTop)), ankleRange: robust(m.map(c => c.ankleRange)) // null, gdy stopy nie było widać
      };
      // klatki reprezentatywne: obrót, w którym kolano na dole (u góry) jest najbliżej średniej
      const near = (key, mu) => m.reduce((b, c) => Math.abs(c[key] - mu) < Math.abs(b[key] - mu) ? c : b, m[0]);
      const cb = near('kneeMin', st.kneeBottom.mean), ct = near('kneeMax', st.kneeTop.mean);
      const tf = (cb.top.t + cb.bottom.t) / 2; let fi = cb.top.i; // korba poziomo z przodu: w połowie drogi z góry na dół
      for (let i = cb.top.i; i <= cb.bottom.i; i++) if (S.ok[i] && Math.abs(S.t[i] - tf) < Math.abs(S.t[fi] - tf)) fi = i;
      const pose = i => ({ torso: st.torso.mean - raw('torso', i), shoulder: st.shoulder.mean - raw('shoulder', i), elbow: st.elbow.mean - raw('elbow', i) });
      const avg = { torso: st.torso, shoulder: st.shoulder, elbow: st.elbow };
      const footAdj = (s, i) => s ? { foot: s.mean - raw('foot', i) } : {}, footAvg = s => s ? { foot: s } : {};
      const rep = {
        bottom: { i: cb.bottom.i, t: S.t[cb.bottom.i], phase: 'bottom', adj: Object.assign(pose(cb.bottom.i), { kneeFlex: st.kneeBottom.mean - raw('knee', cb.bottom.i) }, footAdj(st.footBottom, cb.bottom.i)), avg: Object.assign({ kneeFlex: st.kneeBottom }, avg, footAvg(st.footBottom)), more: { ankleRange: st.ankleRange } },
        top: { i: ct.top.i, t: S.t[ct.top.i], phase: 'top', adj: Object.assign(pose(ct.top.i), { kneeFlex: st.kneeTop.mean - raw('knee', ct.top.i), hip: st.hip.mean - raw('hip', ct.top.i) }, footAdj(st.footTop, ct.top.i)), avg: Object.assign({ kneeFlex: st.kneeTop, hip: st.hip }, avg, footAvg(st.footTop)) },
        front: { i: fi, t: S.t[fi], phase: 'auto', adj: pose(fi), avg }
      };
      // odcinki filmu, w których trwała ta pozycja
      const spans = []; for (const c of m) { const l = spans[spans.length - 1]; if (l && c.t0 - l[1] < 2.5 * c.period) l[1] = c.t1; else spans.push([c.t0, c.t1]); }
      res.segs.push({ kind: x.kind, n: m.length, cadence: 60 / median(m.map(c => c.period)), spans, stat: st, rep, wx: x.wx, wy: x.wy, forearm: x.forearm });
    }
    return res;
  }

  // ── wnioski z zestawienia pozycji ──
  // rows: [{ name, n, cadence, m: { kneeBottom, kneeTop, hipTop, torso, … : { value, status, range, sd } } }] — pomiary już ocenione przez silnik (geom.js)
  function summary(rows) {
    const out = [], N = x => String(Math.round(x)), has = k => rows.filter(r => r.m[k] && r.m[k].value != null);
    const span = (a, u) => { const lo = Math.min(...a), hi = Math.max(...a); return N(lo) === N(hi) ? N(lo) + u : `${N(lo)}–${N(hi)}${u}`; };
    const kb = has('kneeBottom');
    if (kb.length) {
      const r = kb[0].m.kneeBottom.range, bad = kb.filter(x => x.m.kneeBottom.status !== 'ok'), vals = kb.map(x => x.m.kneeBottom.value);
      const w = kb.reduce((s, x) => s + x.n, 0), mu = kb.reduce((s, x) => s + x.m.kneeBottom.value * x.n, 0) / w;
      let s = `Kolano na dole obrotu: ${span(vals, '°')}${r ? ` (zakres ${N(r[0])}–${N(r[1])}°)` : ''}. `;
      if (!bad.length) s += 'Wysokość siodła pasuje we wszystkich pozycjach.';
      else if (r) s += mu > r[1] ? `Kolano prostuje się za mało (${bad.map(x => x.name).join(', ')}) — siodło jest za nisko; ile podnieść, jest w zaleceniach pozycji.` : mu < r[0] ? `Noga prostuje się za mocno (${bad.map(x => x.name).join(', ')}) — siodło jest za wysoko; ile opuścić, jest w zaleceniach pozycji.` : `Poza zakresem tylko: ${bad.map(x => x.name).join(', ')}.`;
      out.push({ level: bad.length ? 'warn' : 'ok', text: s });
      if (kb.length > 1 && Math.max(...vals) - Math.min(...vals) >= 5) {
        const lo = kb.reduce((a, b) => a.m.kneeBottom.value <= b.m.kneeBottom.value ? a : b), hi = kb.reduce((a, b) => a.m.kneeBottom.value >= b.m.kneeBottom.value ? a : b);
        // skąd różnica: stopa (uniesiona pięta zgina kolano) albo miejsce na siodle
        const df = hi.m.foot && lo.m.foot ? hi.m.foot.value - lo.m.foot.value : null;
        const why = df == null ? `w pozycji „${hi.name}” przesuwasz się na siodle albo mocniej opuszczasz palce.`
          : df >= 6 ? `w pozycji „${hi.name}” opuszczasz palce o ${N(df)}° mocniej, a uniesiona pięta zgina kolano.`
          : `stopa pracuje podobnie (różnica ${N(Math.abs(df))}°), więc w pozycji „${hi.name}” siedzisz inaczej na siodle — zwykle bliżej jego nosa.`;
        out.push({ level: 'info', text: `Między pozycjami kolano na dole różni się o ${N(hi.m.kneeBottom.value - lo.m.kneeBottom.value)}° (${lo.name}: ${N(lo.m.kneeBottom.value)}°, ${hi.name}: ${N(hi.m.kneeBottom.value)}°) — ${why}` });
      }
      const shaky = kb.filter(x => x.m.kneeBottom.sd > 4);
      if (shaky.length) out.push({ level: 'info', text: `Nierówny ruch: w pozycji ${shaky.map(x => `„${x.name}” ±${N(x.m.kneeBottom.sd)}°`).join(', ')} kolano na dole zmienia się z obrotu na obrót — kołyszesz biodrami albo nagranie jest za ciemne lub rozmyte.` });
    }
    const fo = has('foot');
    if (fo.length) {
      const toes = fo.filter(x => x.m.foot.status !== 'ok' && x.m.foot.range && x.m.foot.value > x.m.foot.range[1]), heel = fo.filter(x => x.m.foot.status !== 'ok' && x.m.foot.range && x.m.foot.value < x.m.foot.range[0]), ar = has('ankleRange');
      let s = `Stopa na dole obrotu: ${span(fo.map(x => x.m.foot.value), '°')} (plus = palce niżej niż pięta)` + (ar.length ? `, kostka pracuje w zakresie ${span(ar.map(x => x.m.ankleRange.value), '°')}` : '') + '. ';
      s += toes.length ? `Mocno opuszczone palce (${toes.map(x => x.name).join(', ')}) — uniesiona pięta zgina kolano, więc siodło może być wyżej, niż pokazuje sam kąt kolana.`
        : heel.length ? `Pięta opada poniżej palców (${heel.map(x => x.name).join(', ')}) — to prostuje kolano, więc siodło może być niżej, niż pokazuje sam kąt kolana.`
        : 'To typowe ułożenie — kąt kolana dobrze opisuje wysokość siodła.';
      out.push({ level: toes.length ? 'warn' : heel.length ? 'info' : 'ok', text: s });
    }
    const hp = has('hipTop');
    if (hp.length) {
      const t = hp.reduce((a, b) => a.m.hipTop.value <= b.m.hipTop.value ? a : b), o = hp.reduce((a, b) => a.m.hipTop.value >= b.m.hipTop.value ? a : b), bad = t.m.hipTop.status !== 'ok';
      out.push({ level: bad ? 'warn' : 'ok', text: `Najciaśniejsze biodro: ${t.name}, ${N(t.m.hipTop.value)}°` + (hp.length > 1 ? ` (najluźniej ${o.name}: ${N(o.m.hipTop.value)}°)` : '') + (bad ? ' — poniżej minimum dla tej pozycji; pomaga krótsza korba albo wyższy przód.' : ' — mieści się w minimum.') });
    }
    const to = has('torso');
    if (to.length > 1) { const lo = to.reduce((a, b) => a.m.torso.value <= b.m.torso.value ? a : b), hi = to.reduce((a, b) => a.m.torso.value >= b.m.torso.value ? a : b); out.push({ level: 'info', text: `Tułów: od ${N(hi.m.torso.value)}° (${hi.name}) do ${N(lo.m.torso.value)}° (${lo.name}).` }); }
    const cad = rows.filter(r => r.cadence).map(r => r.cadence);
    if (cad.length) out.push({ level: 'info', text: `Kadencja ${span(cad, ' obr./min')}, razem ${rows.reduce((s, r) => s + r.n, 0)} obrotów w ${rows.length} ${rows.length === 1 ? 'pozycji' : 'pozycjach'}.` });
    return out;
  }

  return { KINDS, SIDE, analyze, summary, crankFit, circle, signals, smooth, vertex, extrema, cycles, cluster, classify, facingOf, bodyPts, robust, median };
});
