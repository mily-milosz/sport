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

  // Mostek. Propozycja z sylwetki (pod dłońmi, typowa długość) chybia o 1–3 cm, najczęściej za nisko. Szukam górnej krawędzi
  // mostka: w poprzek linii z propozycji (od 50 mm pod nią do 60 mm nad nią) skoki jasności — nad mostkiem jest tło
  // albo przedramię, pod nim ciemny (rzadziej jasny) mostek. Przez te krawędzie prowadzę prostą odporną na odstające punkty
  // (mediana nachyleń), z tyłu szukam końca mostka (tam krawędź znika), a z dolnej krawędzi w środkowej części — grubości.
  // Oś mostka leży w połowie grubości pod górną krawędzią, oś sterów ok. 19 mm przed tylnym końcem (promień rury sterowej
  // i ścianka obejmy). Przednia obejma zostaje tam, gdzie była w propozycji — przed nią ciągnie się kierownica, więc końca nie widać.
  // Próg krawędzi jest względny: ułamek rozpiętości jasności wycinka (nie stała liczba odcieni), więc ciemne albo wyblakłe
  // zdjęcie daje ten sam wynik co dobrze naświetlone, a ciemny mostek na ciemnym tle — żaden. Krawędź, nad którą leży skóra
  // (spód przedramienia albo dłoń na kierownicy), nie jest krawędzią mostka: odpada, a szukanie idzie dalej bez niej.
  // img: wycinek ImageData; hint: { a: mostek przy sterach, b: przy kierownicy (piksele wycinka), pxmm: pikseli na mm }.
  // Zwraca { a, b, score (skok jasności, odcienie), conf (pewność 0–1), H (grubość, mm), back (czy znaleziono tył), rot (°),
  // light, thick } albo null, gdy krawędzi nie widać. Do podmiany propozycji: conf ≥ STEM_CONF.
  const STEM_CONF = 0.5;
  // skóra: barwa ciepła i czerwonawa (R wyraźnie nad G, a G blisko B — beż ściany i drewno są żółtawe, G w połowie między R i B),
  // nie całkiem ciemna; na obrazie w szarości nie ma jej wcale
  function skinMap(img, k, w, h) {
    const o = new Uint8Array(w * h), d = img.data, W = img.width;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < k; j++) { let i = ((y * k + j) * W + x * k) * 4; for (let n = 0; n < k; n++, i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } }
      const s = r + g + b;
      if (s > 150 * k * k && g >= b && (r - g) >= 0.04 * s && (r - g) >= 1.5 * (g - b)) o[y * w + x] = 1;
    }
    return o;
  }
  function stem(img, hint) {
    if (!(hint && hint.a && hint.b && hint.pxmm > 0)) return null;
    const G = gray(img, Math.max(img.width, img.height) / Math.max(1, 2 * hint.pxmm)), k = G.k, g = blur(G.g, G.w, G.h), w = G.w, h = G.h;
    const skin = skinMap(img, k, w, h);
    const mm = v => v * hint.pxmm / k; // mm → piksele siatki
    const at = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) return NaN;
      const fx = x - xi, fy = y - yi, i = yi * w + xi; return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy; };
    const a = { x: hint.a.x / k, y: hint.a.y / k }, b = { x: hint.b.x / k, y: hint.b.y / k };
    const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < mm(40)) return null;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }; let n = { x: u.y, y: -u.x }; if (n.y > 0) n = { x: -n.x, y: -n.y }; // n — „w górę”
    const med = arr => { const v = arr.filter(x => x === x).sort((p, r) => p - r); return v.length ? v[v.length >> 1] : NaN; };
    const Q0 = -50, Q1 = 60, mean = (v, i0, i1) => { let s = 0, c = 0; for (let i = i0; i <= i1; i++) if (v[i] === v[i]) { s += v[i]; c++; } return c > 2 ? s / c : NaN; };
    const pos = (t, q) => ({ x: a.x + u.x * mm(t) + n.x * mm(q), y: a.y + u.y * mm(t) + n.y * mm(q) });
    // profil w poprzek w punkcie t (mm wzdłuż mostka od a): d[q] = jasność nad q − jasność pod q
    const prof = t => {
      const v = []; for (let q = Q0; q <= Q1; q++) { const p = pos(t, q); v.push(at(p.x, p.y)); }
      const d = []; for (let q = Q0; q <= Q1; q++) { const i = q - Q0; d.push(i < 8 || i > v.length - 9 ? NaN : mean(v, i + 2, i + 7) - mean(v, i - 7, i - 2)); }
      return d;
    };
    const Lmm = L * k / hint.pxmm, ts = [];
    for (let t = -80; t <= 0.9 * Lmm; t += 3) ts.push(t);
    const D = ts.map(prof);
    // skala kontrastu: rozpiętość jasności całego wycinka (5.–95. percentyl) — mostek ma się odcinać na tle tego, co widać wokół,
    // a nie tylko w wąskim pasie, gdzie ciemny mostek na ciemnym tle byłby „najmocniejszą” krawędzią; do tego szum skoków
    const seen = Array.from(g).sort((p, r) => p - r), all = [];
    for (let i = 0; i < ts.length; i++) for (const x of D[i]) if (x === x) all.push(Math.abs(x));
    if (seen.length < 50 || all.length < 50) return null;
    all.sort((p, r) => p - r);
    const R = seen[Math.floor(0.95 * (seen.length - 1))] - seen[Math.floor(0.05 * (seen.length - 1))], noise = all[Math.floor(0.3 * (all.length - 1))] / 0.385; // 30. percentyl |skoku| → odchylenie szumu
    if (!(R >= 8)) return null;
    const THR = Math.max(0.15 * R, 2.5 * noise);
    // do trzech najmocniejszych skoków w profilu (odległych o co najmniej 6 mm), od najmocniejszego
    const peak = (d, sg) => { let bq = null, bv = 0; d.forEach((x, i) => { if (sg * x > bv) { bv = sg * x; bq = i + Q0; } }); return { q: bq, v: bv }; };
    const peaks = (d, sg) => {
      const c = []; for (let i = 1; i < d.length - 1; i++) { const x = sg * d[i]; if (x >= THR && x >= sg * d[i - 1] && x > sg * d[i + 1]) c.push({ q: i + Q0, v: x }); }
      c.sort((p, r) => r.v - p.v); const o = [];
      for (const p of c) if (o.length < 3 && o.every(z => Math.abs(z.q - p.q) >= 6)) o.push(p);
      return o;
    };
    // ile skóry leży tuż nad krawędzią (2–9 mm) w punkcie t
    const skinAbove = (t, q) => { let s = 0, c = 0; for (let e = 2; e <= 9; e++) { const p = pos(t, q + e), xi = Math.round(p.x), yi = Math.round(p.y); if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue; c++; s += skin[yi * w + xi]; } return c ? s / c : 0; };
    const mid = ts.map((t, i) => i).filter(i => ts[i] >= 0.15 * Lmm);
    // Ciemny mostek (jaśniej nad krawędzią) czy jasny? Po samej sile krawędzi nie da się tego rozstrzygnąć: pasek na tle ma dwie
    // równie mocne krawędzie, a dopasowanie „złej” barwy łapie dolną krawędź. Rozstrzyga grubość: pod prawdziwą górną krawędzią,
    // 25–50 mm niżej, w środkowej części jest krawędź przeciwna (dół mostka); pod dolną — już nie. Przy remisie — ciemny.
    const fits = [fitEdge(1), fitEdge(-1)].filter(Boolean);
    fits.sort((p, r) => (r.thick >= 3) - (p.thick >= 3) || (p.light - r.light));
    return fits[0] || null;
    function fitEdge(sgn) {
      const cand = D.map(d => peaks(d, sgn)), raw = D.map(d => peak(d, sgn));
      for (let attempt = 0; attempt < 3; attempt++) {
        // prosta przez krawędzie: spośród prostych przez pary skoków (nachylenie do 12° względem propozycji) ta, na której leży
        // najwięcej próbek (suma sił skoków do 3 mm od niej) — obok może biec druga krawędź, np. spód przedramienia nad mostkiem
        const P = []; for (const i of mid) for (const p of cand[i]) P.push({ i, t: ts[i], q: p.q, v: p.v });
        if (P.length < 6) return null;
        const onLine = (s1, c1) => { const o = []; for (const i of mid) { let bp = null; for (const p of cand[i]) if (Math.abs(p.q - (c1 + s1 * ts[i])) <= 3 && (!bp || p.v > bp.v)) bp = p; if (bp) o.push({ i, t: ts[i], q: bp.q, v: bp.v }); } return o; };
        let best = null; const tan12 = Math.tan(12 * Math.PI / 180);
        for (let x = 0; x < P.length; x++) for (let y = x + 1; y < P.length; y++) {
          if (P[y].t - P[x].t <= 8) continue;
          const s1 = (P[y].q - P[x].q) / (P[y].t - P[x].t); if (Math.abs(s1) > tan12) continue;
          const o = onLine(s1, P[x].q - s1 * P[x].t), sc = o.reduce((z, p) => z + p.v, 0);
          if (!best || sc > best.sc) best = { sc, s: s1, c: P[x].q - s1 * P[x].t };
        }
        if (!best) return null;
        let s0 = best.s, c0 = best.c;
        let inl = onLine(s0, c0);
        if (inl.length < 6 || inl.length < 0.6 * mid.length) return null;
        { const n2 = inl.length, mt = inl.reduce((s, p) => s + p.t, 0) / n2, mq = inl.reduce((s, p) => s + p.q, 0) / n2;
          let sxy = 0, sxx = 0; for (const p of inl) { sxy += (p.t - mt) * (p.q - mq); sxx += (p.t - mt) * (p.t - mt); }
          if (sxx > 0 && Math.abs(sxy / sxx) <= tan12) { s0 = sxy / sxx; c0 = mq - s0 * mt; inl = onLine(s0, c0); } }
        if (inl.length < 6 || inl.length < 0.6 * mid.length) return null;
        const line = t => c0 + s0 * t, score = med(inl.map(p => p.v));
        // krawędź pod skórą (spód przedramienia, dłoń na kierownicy) to nie mostek: wyrzucam ją z kandydatów i szukam następnej
        if (inl.filter(p => skinAbove(p.t, p.q) >= 0.5).length > 0.5 * inl.length) {
          for (let i = 0; i < cand.length; i++) cand[i] = cand[i].filter(p => Math.abs(p.q - line(ts[i])) > 5);
          continue;
        }
        // tył: idąc od środkowej części do tyłu, koniec tam, gdzie krawędź znika (dwa punkty z rzędu)
        let back = null;
        const on = i => { const dq = raw[i].q != null ? raw[i].q - line(ts[i]) : NaN; return raw[i].v >= 0.5 * score && dq >= -4 && dq <= 10; }; // obejma sterów bywa wyższa niż mostek, a na niej kapsel
        const i0 = ts.findIndex(t => t >= 0.15 * Lmm);
        for (let i = i0; i >= 1; i--) if (!on(i - 1) && !(i >= 2 && on(i - 2))) { back = on(i) ? ts[i] : null; break; }
        // grubość: przeciwny skok poniżej górnej krawędzi (25–50 mm niżej) tam, gdzie pod mostkiem jest tło
        const th = [];
        for (const p of inl) {
          const d = D[p.i]; let bq = null, bv = 0;
          for (let q = p.q - 50; q <= p.q - 25; q++) { const x = d[q - Q0]; if (x === x && -sgn * x > bv) { bv = -sgn * x; bq = q; } }
          if (bq != null && bv >= 0.4 * p.v) th.push(p.q - bq);
        }
        const H = th.length >= 3 ? Math.min(45, Math.max(26, med(th))) : 36;
        const ta = back != null && back > -75 ? back + 19 : 0, tb = Lmm;
        const pt = t => { const p = pos(t, line(t) - H / 2); return { x: p.x * k, y: p.y * k }; };
        // pewność: siła krawędzi względem rozpiętości jasności (0,12 → 0; 0,32 i więcej → 1), ile próbek leży na prostej (60 % → ×0,6), czy widać dół mostka
        const rel = score / R, fi = inl.length / mid.length;
        const conf = Math.max(0, Math.min(1, (rel - 0.12) / 0.2)) * (0.6 + 0.4 * Math.max(0, Math.min(1, (fi - 0.6) / 0.3))) * (th.length >= 3 ? 1 : sgn < 0 ? 0.4 : 0.7); // bez dolnej krawędzi nie wiadomo, czy to góra ciemnego mostka, czy dół — jasnego wtedy nie przyjmuję
        return { a: pt(ta), b: pt(tb), score, conf, H, back: back != null && back > -75, rot: Math.atan(s0) * 180 / Math.PI, light: sgn < 0, thick: th.length };
      }
      return null;
    }
  }

  // Osłona tarczy z wycinków tego samego miejsca: przy trzech i więcej zdjęciach z ich mediany (nóg już na niej nie ma), przy jednym–dwóch
  // na każdym osobno i z ostrzejszym warunkiem. → { x, y, r } w pikselach wycinka albo null
  function ringOf(crops, hint) {
    if (crops.length >= 3) { const q = chainring(crops, hint); return q && q.score >= 0.8 ? q : null; }
    const qs = crops.map(c => chainring([c], hint)).filter(q => q && q.score >= 0.7);
    if (qs.length === 1) return qs[0];
    if (qs.length === 2 && Math.hypot(qs[0].x - qs[1].x, qs[0].y - qs[1].y) <= 0.15 * hint.r) return { x: (qs[0].x + qs[1].x) / 2, y: (qs[0].y + qs[1].y) / 2, r: (qs[0].r + qs[1].r) / 2 };
    return null;
  }

  // Punkty modelu pozy z obrazu i z jego odbicia lustrzanego (już w układzie obrazu, lewa ↔ prawa) uśrednione. Model nie jest symetryczny:
  // te same zdjęcia odbite dawały kolano na dole o 4° inne, a film — 39° zamiast 34° (22.12.2026). a, m: punkty z obrazu i z odbicia
  // [{ x, y, v (pewność) }] 0–1 albo null. Gdy są daleko od siebie (model pomylił nogi), zostaje pewniejszy. Tak samo liczy film (pose.py both_sides).
  const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];
  function bothSides(a, m, w, h) {
    const rt = (o, ...src) => { if (src.every(q => q && q.rt)) o.rt = true; return o; }; // rt — punkt z drugiego modelu pozy (limbs.js)
    if (!a || !m) return a || (m && MIRROR.map(j => rt({ x: 1 - m[j].x, y: m[j].y }, m[j])));
    const lim = 0.035 * Math.max(w, h);
    return a.map((p, j) => { const z = m[MIRROR[j]], q = { x: 1 - z.x, y: z.y }; return Math.hypot((p.x - q.x) * w, (p.y - q.y) * h) <= lim ? rt({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, p, z) : (z.v || 0) > (p.v || 0) ? rt(q, z) : rt({ x: p.x, y: p.y }, p); });
  }

  // te dwa spojrzenia osobno, oba w układzie obrazu — do sprawdzenia, czy model widzi stawy w tym samym miejscu; null, gdy jedno nic nie znalazło
  const looks = (a, m) => a && m ? [a.map(p => p.rt ? { x: p.x, y: p.y, rt: true } : { x: p.x, y: p.y }), bothSides(null, m)] : null;
  // odbicie obrazu (ImageData) w poziomie, w miejscu: lewy i prawy piksel każdego wiersza zamieniają się miejscami
  function flipX(img) {
    const p = new Uint32Array(img.data.buffer, img.data.byteOffset, img.width * img.height), w = img.width;
    for (let y = 0; y < img.height; y++) for (let i = y * w, j = i + w - 1; i < j; i++, j--) { const t = p[i]; p[i] = p[j]; p[j] = t; }
    return img;
  }

  return { bothSides, looks, flipX, ringOf, wheels, chainring, stem, STEM_CONF, gray, edges, fitCircle };
});
