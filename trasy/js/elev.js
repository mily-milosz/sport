// Ironroad · Trasy — wysokości z otwartych kafli Terrarium (AWS Open Data, w Europie model EU-DEM ~25 m).
// Wysokość = R·256 + G + B/256 − 32768. Kafle z = 12 (piksel ≈ 23 m na szerokości Polski). PNG dekoduje TR.decodeTerrarium (bez canvasa).
window.Elev = (() => {
  'use strict';
  const Z = 12, N = 1 << Z, cache = new Map(), RAD = Math.PI / 180;
  const tile = (x, y) => {
    const k = x + '/' + y;
    if (cache.has(k)) { const v = cache.get(k); cache.delete(k); cache.set(k, v); return v; }
    const p = fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(TR.decodeTerrarium)
      .catch(() => { cache.delete(k); return null; });
    cache.set(k, p);
    if (cache.size > 80) cache.delete(cache.keys().next().value);
    return p;
  };
  const px = (lat, lon) => { const s = Math.sin(lat * RAD); return [(lon + 180) / 360 * N * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N * 256]; };
  // wysokości dla listy punktów [lat, lon, …]; null tam, gdzie kafla nie udało się pobrać
  const at = async ll => {
    const n = ll.length / 2, P = new Float64Array(n * 2), need = new Map();
    for (let i = 0; i < n; i++) {
      const [x, y] = px(ll[2 * i], ll[2 * i + 1]); P[2 * i] = x - 0.5; P[2 * i + 1] = y - 0.5;
      for (const tx of [Math.floor((x - 0.5) / 256), Math.floor((x + 0.5) / 256)]) for (const ty of [Math.floor((y - 0.5) / 256), Math.floor((y + 0.5) / 256)]) need.set(tx + '/' + ty, [tx, ty]);
    }
    const T = new Map();
    await Promise.all([...need.entries()].map(([k, [x, y]]) => tile(x, y).then(h => T.set(k, h))));
    const get = (X, Y) => { const h = T.get(Math.floor(X / 256) + '/' + Math.floor(Y / 256)); return h ? h[(Y & 255) * 256 + (X & 255)] : NaN; };
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = P[2 * i], y = P[2 * i + 1], x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      out[i] = get(x0, y0) * (1 - fx) * (1 - fy) + get(x0 + 1, y0) * fx * (1 - fy) + get(x0, y0 + 1) * (1 - fx) * fy + get(x0 + 1, y0 + 1) * fx * fy;
    }
    return out;
  };
  // pojedyncze odstające próbki (błąd modelu, most, komin) → mediana z 5 sąsiednich; równy podjazd zostaje nietknięty
  const despike = (v, lim) => {
    const out = Float32Array.from(v), w = [];
    for (let k = 2; k < v.length - 2; k++) {
      w.length = 0; for (let j = k - 2; j <= k + 2; j++) w.push(v[j]);
      w.sort((a, b) => a - b);
      if (Math.abs(v[k] - w[2]) > lim) out[k] = w[2];
    }
    return out;
  };
  // profil wzdłuż linii: próbka co `step` m, bez pików, wygładzenie ~150 m, przewyższenie z progiem 2 m (żeby szum modelu nie robił gór)
  const profile = async (ll, total) => {
    const n = ll.length / 2;
    if (n < 2) return null;
    const step = Math.max(25, total / 3000), cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + TR.dist(ll[2 * i - 2], ll[2 * i - 1], ll[2 * i], ll[2 * i + 1]);
    const m = Math.max(2, Math.ceil(cum[n - 1] / step) + 1), S = new Float64Array(m * 2), d = new Float32Array(m);
    for (let k = 0, i = 0; k < m; k++) {
      const s = Math.min(cum[n - 1], k * step);
      while (i < n - 2 && cum[i + 1] < s) i++;
      const t = cum[i + 1] > cum[i] ? (s - cum[i]) / (cum[i + 1] - cum[i]) : 0;
      S[2 * k] = ll[2 * i] + (ll[2 * i + 2] - ll[2 * i]) * t; S[2 * k + 1] = ll[2 * i + 1] + (ll[2 * i + 3] - ll[2 * i + 1]) * t; d[k] = s;
    }
    const got = await at(S);
    if (got.some(v => !isFinite(v))) return null;
    const raw = despike(got, 12);
    const win = Math.max(1, Math.round(75 / step)), h = new Float32Array(m);
    for (let k = 0; k < m; k++) { let s = 0, c = 0; for (let j = Math.max(0, k - win); j <= Math.min(m - 1, k + win); j++) { s += raw[j]; c++; } h[k] = s / c; }
    let gain = 0, loss = 0, ref = h[0], min = h[0], max = h[0];
    for (let k = 1; k < m; k++) {
      if (h[k] < min) min = h[k]; if (h[k] > max) max = h[k];
      const dv = h[k] - ref;
      if (dv > 2) { gain += dv; ref = h[k]; } else if (dv < -2) { loss -= dv; ref = h[k]; }
    }
    return { d, h, pts: S, gain, loss, min, max };
  };
  return { at, profile, despike };
})();
