// Ironroad · Bike fit — ręka i noga z drugiego modelu pozy (RTMPose-m, MMPose, licencja Apache-2.0) i biodro z toru kolana, od 23.12.2026.
// Ten sam sposób co w analizie filmu (skill bikefit-film, limbs.py), sprawdzony „w ciemno”: każdy punkt wskazywali niezależnie różni oceniający, jedni
// na obrazie zwykłym, drudzy na odbiciu. Średni błąd na zdjęciach w mm, dotąd → teraz: łokieć 21 → 7, nadgarstek 13 → 7, kolano 21 → 7,
// kostka 24 → 9 (największy 52 → 19), biodro 25 → 12.
// Tu jest sam rachunek (wycinek, wejście, odczyt, wstawienie do punktów, biodro); model uruchamia worker.js.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FITP = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const W = 288, H = 384, SPLIT = 2, MEAN = [123.675, 116.28, 103.53], STD = [58.395, 57.12, 57.375]; // wejście modelu i jego normalizacja (kolory RGB)
  // [lewy, prawy] w RTMPose (halpe26) i w MediaPipe
  const JOINT = { shoulder: [5, 6], elbow: [7, 8], wrist: [9, 10], hip: [11, 12], knee: [13, 14], ankle: [15, 16], heel: [24, 25], toe: [20, 21] };
  const MP = { shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16], hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], toe: [31, 32] };
  // Kostka: model wskazuje środek stawu skokowego, a kąty mierzy się od kostki bocznej — ta leży bliżej pięty i ciut niżej (osiem ocen w ciemno na
  // zdjęciach, w ułamkach odległości pięta–palce z tego samego modelu; ok. 8 i 3 mm). geom.js: SOLE_RT.ankle zna już kostkę po tej poprawce.
  const ANKLE = [-0.034, -0.014];
  // Nadgarstek: model stawia go na końcu przedramienia, a zgięcie jest przy samej dłoni — 9 mm dalej (dwie niezależne pary ocen); ułamek przedramienia
  const WRIST = 0.034;
  const ARM = ['elbow', 'wrist'], LEG = ['knee', 'ankle', 'heel', 'toe'];
  const FAR = 0.025; // tyle (ułamek dłuższego boku) mogą się różnić punkty wprost i z odbicia; więcej = model zgaduje, zostaje MediaPipe
  // Biodro z toru kolana, w ułamkach długości podudzia (ok. 420 mm): udo do podudzia (de Leva 0,97, Winter 1,00), niepewność tej
  // proporcji, położenia kolana (5 mm) i biodra z modeli pozy (15 mm), kołysanie miednicy (bliższe biodro ±5 mm: wyżej przy pedale u góry)
  const THIGH = 0.98, S_THIGH = 0.04, S_KNEE = 0.012, S_MODEL = 0.036, ROCK = 0.012;

  // bliższa strona ciała: 1 — prawa (jedzie w prawo), 0 — lewa; ta sama reguła co geom.js → fromPose
  function side(lm) {
    const hx = (lm[23].x + lm[24].x) / 2, wx = (lm[15].x + lm[16].x) / 2, sx = (lm[11].x + lm[12].x) / 2;
    return (Math.abs(wx - hx) > 0.02 ? wx - hx : Math.abs(sx - hx) > 0.01 ? sx - hx : lm[0].x - hx) >= 0 ? 1 : 0;
  }
  // wycinek z całą sylwetką w proporcjach wejścia modelu: { k — skala, ox, oy — lewy górny róg w pikselach zdjęcia }
  function box(lm, w, h) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of lm) { const x = p.x * w, y = p.y * h; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const dx = x1 - x0, dy = y1 - y0; if (!(Math.min(dx, dy) >= 20)) return null;
    x0 -= 0.10 * dx; x1 += 0.10 * dx; y0 -= 0.06 * dy; y1 += 0.04 * dy;
    let bw = (x1 - x0) * 1.25, bh = (y1 - y0) * 1.25; if (bw > bh * W / H) bh = bw * H / W; else bw = bh * W / H;
    return { k: W / bw, ox: (x0 + x1) / 2 - bw / 2, oy: (y0 + y1) / 2 - bh / 2 };
  }
  // piksele wycinka (RGBA, W×H) → wejście modelu: wycinek i jego odbicie w lustrze, jeden za drugim
  function input(px) {
    const N = W * H, f = new Float32Array(6 * N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, m = y * W + W - 1 - x; for (let q = 0; q < 3; q++) { const v = (px[i * 4 + q] - MEAN[q]) / STD[q]; f[q * N + i] = v; f[(3 + q) * N + m] = v; }
    }
    return f;
  }
  const peak = (d, o, n) => { let b = 0; for (let i = 1; i < n; i++) if (d[o + i] > d[o + b]) b = i; return b / SPLIT; };
  // wynik modelu (rozkłady wzdłuż x i y, [2, punkty, długość]) → { staw: [z wycinka, z odbicia, różnica] } w ułamkach zdjęcia
  function read(X, Y, K, nx, ny, b, near, w, h) {
    const out = {}, at = z => ({ x: ((z[0] + 0.5) / b.k + b.ox) / w, y: ((z[1] + 0.5) / b.k + b.oy) / h }); // + 0,5: położenie piksela to jego środek — bez tego wszystkie punkty leżały pół piksela wycinka w lewo, w odbiciu więc po drugiej stronie stawu (jak limbs.py, 23.12)
    for (const n in JOINT) {
      const i = JOINT[n][near], j = JOINT[n][1 - near], p = [peak(X, i * nx, nx), peak(Y, i * ny, ny)], q = [W - 1 - peak(X, (K + j) * nx, nx), peak(Y, (K + j) * ny, ny)];
      out[n] = [at(p), at(q), Math.hypot(p[0] - q[0], p[1] - q[1]) / b.k / Math.max(w, h)];
    }
    for (const z of [0, 1]) {
      const px = n => ({ x: out[n][z].x * w, y: out[n][z].y * h }), H1 = px('heel'), T1 = px('toe'), A1 = px('ankle'), u = { x: T1.x - H1.x, y: T1.y - H1.y }, s = u.x * (A1.y - H1.y) - u.y * (A1.x - H1.x) >= 0 ? 1 : -1; // s — po której stronie linii pięta–palce jest kostka
      out.ankle[z] = { x: (A1.x + ANKLE[0] * u.x - ANKLE[1] * s * u.y) / w, y: (A1.y + ANKLE[0] * u.y + ANKLE[1] * s * u.x) / h };
      const E = out.elbow[z], R = out.wrist[z]; out.wrist[z] = { x: R.x + WRIST * (R.x - E.x), y: R.y + WRIST * (R.y - E.y) };
    }
    return out;
  }
  // Bark z tego modelu nie idzie do wyniku: rozstrzyga tylko, które spojrzenie MediaPipe ma rację, gdy się kłócą (detect.js → settle).
  // Wstawia punkty bliższej strony do obu spojrzeń modelu pozy: a — wprost, m — z odbicia (współrzędne i strony odbite). Punkty dostają
  // znak rt — geom.js wie wtedy, że to RTMPose (stawia kostkę, piętę i palce w innych miejscach niż MediaPipe). Biodro — średnia z obu
  // modeli, a gdy MediaPipe zgubił oba spojrzenia (own przy barku z detect.js → settle), tylko z tego. Ręka i noga osobno: gdy choć jeden
  // staw wychodzi inaczej wprost i w odbiciu, zostaje MediaPipe. → { arm, leg }
  function put(a, m, r, near) {
    const ok = L => !!r && L.every(n => r[n][2] <= FAR), done = { arm: ok(ARM), leg: ok(LEG) };
    const set = (n, mix) => {
      const j = MP[n][near], i = MP[n][1 - near], v = z => Math.max(0.9, (z && z.v) || 0), q = r[n];
      if (a) a[j] = { x: mix ? (a[j].x + q[0].x) / 2 : q[0].x, y: mix ? (a[j].y + q[0].y) / 2 : q[0].y, v: v(a[j]), rt: true };
      if (m) m[i] = { x: mix ? (m[i].x + 1 - q[1].x) / 2 : 1 - q[1].x, y: mix ? (m[i].y + q[1].y) / 2 : q[1].y, v: v(m[i]), rt: true };
    };
    if (done.arm) ARM.forEach(n => set(n)); if (done.leg) { LEG.forEach(n => set(n)); if (r.hip[2] <= FAR) set('hip', !(a && a[MP.shoulder[near]].own)); }
    return done;
  }

  function solve3(A, b) { // układ 3×3 (eliminacja z wyborem)
    const M = A.map((r, i) => r.concat(b[i]));
    for (let c = 0; c < 3; c++) {
      let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-15) return null; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[3] / r[i]);
  }
  // Biodro z toru kolana: udo jest sztywne, więc staw biodrowy to miejsce, od którego kolano jest na każdym zdjęciu tak samo daleko.
  // Modele pozy przesuwają biodro o 2–4 cm zależnie od położenia nogi (spodenki zasłaniają staw), a kolano widać. K — kolana [{x, y}], deg —
  // położenie korby (0 u góry), M — biodro według modeli (średnia), shank — długość podudzia; piksele, y w dół. Proporcja uda do podudzia i
  // biodro z modeli tylko pomagają wzdłuż uda, bo łuk 40–50° słabo określa promień. → { x, y, thigh, rms, at(deg) — biodro z kołysaniem } albo null
  function hipFromKnee(K, deg, M, shank, w) {
    const n = K.length; if (n < 2 || !(shank > 0) || !M) return null;
    w = w || K.map(() => 1); const sw = w.reduce((s, v) => s + v, 0), n2 = Math.min(4, sw * sw / w.reduce((s, v) => s + v * v, 0)), off = K.map((_, i) => -ROCK * shank * Math.cos(deg[i] * Math.PI / 180));
    const sk = S_KNEE * shank, pm = 1 / (S_MODEL * shank) ** 2, pl = 1 / (S_THIGH * shank) ** 2; let v = [M.x, M.y, THIGH * shank];
    for (let it = 0; it < 12; it++) {
      const A = [[pm, 0, 0], [0, pm, 0], [0, 0, pl]], g = [(v[0] - M.x) * pm, (v[1] - M.y) * pm, (v[2] - THIGH * shank) * pl];
      for (let i = 0; i < n; i++) {
        const dx = K[i].x - v[0], dy = K[i].y - off[i] - v[1], d = Math.hypot(dx, dy) || 1e-9, r = (d - v[2]) / sk, u = w[i] / sw * n2 * Math.min(1, 2 / Math.max(1e-9, Math.abs(r))), J = [-dx / d / sk, -dy / d / sk, -1 / sk]; // pojedynczy zły punkt nie przeciąga wyniku
        for (let a = 0; a < 3; a++) { g[a] += J[a] * u * r; for (let b = 0; b < 3; b++) A[a][b] += J[a] * J[b] * u; }
      }
      const dv = solve3(A, g.map(x => -x)); if (!dv) return null; v = v.map((x, a) => x + dv[a]); if (Math.max(...dv.map(Math.abs)) < 0.01) break;
    }
    const rms = Math.sqrt(K.reduce((s, k, i) => s + w[i] * (Math.hypot(k.x - v[0], k.y - off[i] - v[1]) - v[2]) ** 2, 0) / sw);
    return { x: v[0], y: v[1], thigh: v[2], rms, at: d => ({ x: v[0], y: v[1] - ROCK * shank * Math.cos(d * Math.PI / 180) }) };
  }
  return { W, H, FAR, JOINT, MP, ANKLE, WRIST, side, box, input, read, put, hipFromKnee };
});
