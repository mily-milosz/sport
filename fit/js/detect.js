// Ironroad · Bike fit — wykrywanie kół na zdjęciu (czyste funkcje, bez DOM; działa też w Node do testów).
// Koła to dwa największe okręgi na zdjęciu roweru z boku: daję z nich osie kół i krawędź opony, czyli poziom i skalę.
// Metoda: krawędzie (Sobel) głosują wzdłuż swojego gradientu na środek okręgu (transformata Hougha), potem dla
// najlepszych środków szukam promienia i dobieram parę okręgów o tym samym promieniu, odległych o rozstaw osi roweru.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FITD = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // obraz RGBA → odcienie szarości pomniejszone tak, żeby dłuższy bok miał najwyżej `side` pikseli (uśrednianie bloków)
  function gray(img, side) {
    const k = Math.max(1, Math.ceil(Math.max(img.width, img.height) / side));
    const w = Math.floor(img.width / k), h = Math.floor(img.height / k), g = new Float32Array(w * h), d = img.data, W = img.width;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < k; j++) { let i = ((y * k + j) * W + x * k) * 4; for (let n = 0; n < k; n++, i += 4) s += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; }
      g[y * w + x] = s / (k * k);
    }
    return { g, w, h, k };
  }
  function blur(g, w, h) {
    const t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; t[i] = (g[y * w + Math.max(0, x - 1)] + 2 * g[i] + g[y * w + Math.min(w - 1, x + 1)]) / 4; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = (t[Math.max(0, y - 1) * w + x] + 2 * t[i] + t[Math.min(h - 1, y + 1) * w + x]) / 4; }
    return o;
  }
  // krawędzie: lista [x, y, kierunek gradientu (jednostkowy)] dla pikseli o najsilniejszym gradiencie
  function edges(G, keep) {
    const { g, w, h } = G, b = blur(g, w, h), n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), m = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = b[i - w + 1] + 2 * b[i + 1] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - 1] - b[i + w - 1];
      gy[i] = b[i + w - 1] + 2 * b[i + w] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - w] - b[i - w + 1];
      m[i] = Math.hypot(gx[i], gy[i]);
    }
    const hist = new Uint32Array(1024); let top = 0;
    for (let i = 0; i < n; i++) if (m[i] > top) top = m[i];
    if (top < 1) return [];
    for (let i = 0; i < n; i++) hist[Math.min(1023, Math.floor(m[i] / top * 1023))]++;
    let acc = 0, bin = 1023; while (bin > 0 && acc + hist[bin] < n * keep) acc += hist[bin--];
    const thr = Math.max(bin / 1023 * top, 12), out = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (m[i] >= thr) out.push(x, y, gx[i] / m[i], gy[i] / m[i]); }
    return out;
  }
  // jaka część okręgu o środku (cx, cy) i promieniu r jest poparta krawędziami skierowanymi wzdłuż promienia — dla wszystkich r naraz
  function radial(E, cx, cy, r0, r1) {
    const hist = new Float32Array(Math.ceil(r1) + 3);
    for (let i = 0; i < E.length; i += 4) {
      const dx = E[i] - cx, dy = E[i + 1] - cy; if (dx > r1 || dx < -r1 || dy > r1 || dy < -r1) continue;
      const d = Math.hypot(dx, dy); if (d < r0 || d > r1) continue;
      if (Math.abs(dx * E[i + 2] + dy * E[i + 3]) < 0.93 * d) continue;
      const f = Math.floor(d), t = d - f; hist[f] += 1 - t; hist[f + 1] += t;
    }
    const frac = new Float32Array(hist.length);
    for (let r = Math.max(1, Math.floor(r0)); r < hist.length - 1; r++) frac[r] = (hist[r - 1] * 0.5 + hist[r] + hist[r + 1] * 0.5) / (2 * Math.PI * r);
    return frac;
  }
  // dopasowanie okręgu metodą najmniejszych kwadratów (Kåsa) do punktów [x, y, …] co `step`
  function fitCircle(pts) {
    let n = pts.length / 2, sx = 0, sy = 0; if (n < 8) return null;
    for (let i = 0; i < pts.length; i += 2) { sx += pts[i]; sy += pts[i + 1]; }
    const mx = sx / n, my = sy / n; let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
    for (let i = 0; i < pts.length; i += 2) { const u = pts[i] - mx, v = pts[i + 1] - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
    const det = suu * svv - suv * suv; if (Math.abs(det) < 1e-9) return null;
    const a = 0.5 * (suuu + suvv), b = 0.5 * (svvv + svuu), uc = (a * svv - b * suv) / det, vc = (b * suu - a * suv) / det;
    return { x: uc + mx, y: vc + my, r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / n) };
  }

  // img: { data (RGBA), width, height }; hint: { hip: {x, y} } — biodro z modelu pozy, jeśli jest (koła są pod nim, po obu stronach)
  // → { a: {x, y}, b: {x, y}, r, score } w pikselach zdjęcia, a = koło z lewej; albo null
  function wheels(img, hint) {
    const C = gray(img, 340), E = edges(C, 0.14), w = C.w, h = C.h;
    if (E.length < 400) return null;
    const rMin = Math.max(9, 0.075 * w), rMax = Math.min(0.31 * w, 0.52 * h);
    // 1) głosowanie na środki: każda krawędź głosuje w obie strony wzdłuż gradientu, z wagą 1/r (pełny okrąg daje tyle samo niezależnie od wielkości)
    const acc = new Float32Array(w * h);
    for (let i = 0; i < E.length; i += 4) for (let s = -1; s <= 1; s += 2) for (let r = rMin; r <= rMax; r += 1) {
      const x = Math.round(E[i] + s * E[i + 2] * r), y = Math.round(E[i + 1] + s * E[i + 3] * r);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      acc[y * w + x] += 1 / r;
    }
    const A = blur(acc, w, h), cand = [], used = new Uint8Array(w * h), nms = Math.round(rMin * 0.8);
    for (let n = 0; n < 14; n++) {
      let best = -1, bi = -1;
      for (let i = 0; i < A.length; i++) if (!used[i] && A[i] > best) { best = A[i]; bi = i; }
      if (bi < 0 || best <= 0) break;
      const cx = bi % w, cy = (bi - cx) / w;
      for (let y = Math.max(0, cy - nms); y <= Math.min(h - 1, cy + nms); y++) for (let x = Math.max(0, cx - nms); x <= Math.min(w - 1, cx + nms); x++) used[y * w + x] = 1;
      cand.push({ x: cx, y: cy, frac: radial(E, cx, cy, rMin, rMax) });
    }
    // 2) para okręgów o wspólnym promieniu: rozstaw osi to 2,4–3,7 promienia koła, osie mniej więcej na jednej wysokości
    let best = null;
    for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
      const a = cand[i], b = cand[j], D = Math.hypot(a.x - b.x, a.y - b.y);
      if (Math.abs(a.y - b.y) > 0.36 * D) continue;
      if (hint && hint.hip) { const hx = hint.hip.x / C.k, hy = hint.hip.y / C.k, lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x); if (hx < lo - 0.15 * D || hx > hi + 0.15 * D || hy > Math.min(a.y, b.y)) continue; }
      const r0 = Math.max(rMin, D / 3.7), r1 = Math.min(rMax, D / 2.4);
      for (let r = Math.ceil(r0); r <= r1; r++) {
        const fb = Math.max(b.frac[r - 1] || 0, b.frac[r] || 0, b.frac[r + 1] || 0), sc = Math.min(a.frac[r], fb) * 2 + a.frac[r] + fb; // oba koła muszą być widoczne
        if (!best || sc > best.sc) best = { sc, a, b, r, D };
      }
    }
    if (!best || best.sc < 0.5) return null;
    // opona jest najbardziej zewnętrznym wyraźnym okręgiem koła (głębsza obręcz daje silniejszą krawędź bliżej środka)
    let r = best.r; const comb = q => Math.min(best.a.frac[q] || 0, best.b.frac[q] || 0) * 2 + (best.a.frac[q] || 0) + (best.b.frac[q] || 0);
    for (let q = Math.floor(Math.min(rMax, best.D / 2.4, best.r * 1.5)); q > best.r; q--) if (comb(q) >= 0.6 * best.sc && comb(q) >= comb(q - 1) && comb(q) >= comb(q + 1)) { r = q; break; }
    // 3) dokładne położenie na większym obrazie: krawędzie z pierścienia wokół okręgu → dopasowanie okręgu
    const Fg = gray(img, 1100), F = edges(Fg, 0.16), s = C.k / Fg.k;
    const refine = c0 => {
      let c = { x: (c0.x + 0.5) * s, y: (c0.y + 0.5) * s, r: r * s };
      for (let it = 0; it < 3; it++) {
        const fr = radial(F, c.x, c.y, c.r * 0.88, c.r * 1.12); let pk = Math.round(c.r), bv = -1;
        for (let q = Math.floor(c.r * 0.9); q <= c.r * 1.1; q++) if (fr[q] > bv) { bv = fr[q]; pk = q; }
        const pts = [];
        for (let i = 0; i < F.length; i += 4) {
          const dx = F[i] - c.x, dy = F[i + 1] - c.y, d = Math.hypot(dx, dy);
          if (Math.abs(d - pk) > 2.5 || Math.abs(dx * F[i + 2] + dy * F[i + 3]) < 0.93 * d) continue;
          pts.push(F[i], F[i + 1]);
        }
        const f = fitCircle(pts);
        if (!f || Math.hypot(f.x - c.x, f.y - c.y) > 0.15 * c.r || Math.abs(f.r - c.r) > 0.15 * c.r) break;
        c = f;
      }
      return { x: (c.x + 0.5) * Fg.k, y: (c.y + 0.5) * Fg.k, r: c.r * Fg.k };
    };
    let a = refine(best.a), b = refine(best.b);
    if (a.x > b.x) { const t = a; a = b; b = t; }
    return { a: { x: a.x, y: a.y, r: a.r }, b: { x: b.x, y: b.y, r: b.r }, r: (a.r + b.r) / 2, score: best.sc };
  }

  // Tarcza albo osłona tarczy: okrąg współśrodkowy z suportem, szukany w pobliżu suportu z propozycji. Suport z typowej
  // geometrii albo spod stopy potrafi chybić o kilka centymetrów, a środek tarczy daje go co do kilku milimetrów.
  // crops: wycinki { data (RGBA), width, height } tego samego miejsca z kilku zdjęć ze statywu albo z jednego zdjęcia —
  // przy trzech i więcej mediana pikseli zostawia sam rower (nogi w każdym ujęciu są gdzie indziej);
  // hint: { x, y, r } — suport z propozycji i długość korby w pikselach wycinka.
  // → { x, y, r (promień tarczy), score, n } w pikselach wycinka albo null
  function chainring(crops, hint) {
    if (!crops.length || !(hint && hint.r > 4)) return null;
    const W0 = crops[0].width, H0 = crops[0].height, side = Math.max(W0, H0) * Math.min(1, 48 / hint.r); // promień korby ok. 48 px
    const Gs = crops.filter(c => c.width === W0 && c.height === H0).map(c => gray(c, side)), C = Gs[0], w = C.w, h = C.h, n = w * h;
    if (Gs.length >= 3) { // mediana po zdjęciach
      const v = new Float32Array(Gs.length), g = new Float32Array(n);
      for (let i = 0; i < n; i++) { for (let j = 0; j < Gs.length; j++) v[j] = Gs[j].g[i]; v.sort(); g[i] = v[v.length >> 1]; }
      C.g = g;
    }
    const E = edges(C, 0.2), k = C.k, r = hint.r / k, hx = hint.x / k, hy = hint.y / k;
    if (E.length < 80) return null;
    const rMin = Math.max(4, 0.3 * r), rMax = 1.0 * r, near = 0.8 * r;
    // głosowanie na środki jak przy kołach, ale tylko w otoczeniu suportu z propozycji
    const acc = new Float32Array(n);
    for (let i = 0; i < E.length; i += 4) for (let s = -1; s <= 1; s += 2) for (let q = rMin; q <= rMax; q += 0.5) {
      const x = Math.round(E[i] + s * E[i + 2] * q), y = Math.round(E[i + 1] + s * E[i + 3] * q);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      if ((x - hx) * (x - hx) + (y - hy) * (y - hy) <= near * near) acc[y * w + x] += 1 / q;
    }
    const A = blur(acc, w, h); let best = null;
    for (let t = 0; t < 5; t++) { // kilka najmocniejszych środków; wygrywa najpełniejszy okrąg
      let bv = 0, bi = -1;
      for (let i = 0; i < n; i++) if (A[i] > bv) { bv = A[i]; bi = i; }
      if (bi < 0) break;
      const cx = bi % w, cy = (bi - cx) / w, fr = radial(E, cx, cy, rMin, rMax);
      let pk = -1, pv = 0; for (let q = Math.ceil(rMin); q <= rMax; q++) if (fr[q] > pv) { pv = fr[q]; pk = q; }
      const sc = pv * Math.sqrt(pk / r); // większa tarcza jest pewniejsza niż małe kółko (pięta, kostka)
      if (pk > 0 && (!best || sc > best.sc)) best = { x: cx, y: cy, r: pk, score: pv, sc };
      const m = Math.round(0.25 * r);
      for (let y = Math.max(0, cy - m); y <= Math.min(h - 1, cy + m); y++) for (let x = Math.max(0, cx - m); x <= Math.min(w - 1, cx + m); x++) A[y * w + x] = 0;
    }
    if (!best) return null;
    // dokładniej: krawędzie z pierścienia wokół okręgu → dopasowanie okręgu
    let c = best;
    for (let it = 0; it < 3; it++) {
      const pts = [];
      for (let i = 0; i < E.length; i += 4) {
        const dx = E[i] - c.x, dy = E[i + 1] - c.y, d = Math.hypot(dx, dy);
        if (Math.abs(d - c.r) > 1.5 || Math.abs(dx * E[i + 2] + dy * E[i + 3]) < 0.93 * d) continue;
        pts.push(E[i], E[i + 1]);
      }
      const f = fitCircle(pts);
      if (!f || Math.hypot(f.x - c.x, f.y - c.y) > 0.15 * c.r || Math.abs(f.r - c.r) > 0.15 * c.r) break;
      c = { x: f.x, y: f.y, r: f.r, score: best.score };
    }
    return { x: (c.x + 0.5) * k, y: (c.y + 0.5) * k, r: c.r * k, score: best.score, n: Gs.length };
  }

  return { wheels, chainring, gray, edges, fitCircle };
});
