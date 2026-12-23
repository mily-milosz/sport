// Zapis ruchomego obrazka GIF: wspólna paleta 256 kolorów, tylko zmienione piksele każdej klatki i stratny LZW (piksel prawie w tym
// samym kolorze może przyjąć kolor z już znanego ciągu — jak gifsicle --lossy), dzięki czemu film z pedałowania mieści się w kilku MB.
'use strict';

// ── paleta: histogram 5 bitów na kanał, podział pudełek o największej wariancji, na końcu kilka przebiegów k-średnich ──
// samples: [{ data: RGBA, w: waga, step: co który piksel }], fixed: kolory, które mają być dokładnie, n: liczba kolorów
function palette(samples, fixed, n) {
  const H = new Float64Array(32768), S = [0, 1, 2].map(() => new Float64Array(32768));
  for (const { data, w = 1, step = 1 } of samples) for (let i = 0; i < data.length; i += 4 * step) {
    const b = (data[i] >> 3) << 10 | (data[i + 1] >> 3) << 5 | data[i + 2] >> 3; H[b] += w; S[0][b] += w * data[i]; S[1][b] += w * data[i + 1]; S[2][b] += w * data[i + 2];
  }
  const P = []; for (let b = 0; b < 32768; b++) if (H[b] > 0) P.push({ c: [S[0][b] / H[b], S[1][b] / H[b], S[2][b] / H[b]], w: Math.pow(H[b], 0.6) });
  const K = [2, 4, 3]; // wagi kanałów (oko widzi zieleń najmocniej)
  const stat = L => { let w = 0; const m = [0, 0, 0], v = [0, 0, 0]; for (const p of L) { w += p.w; for (let k = 0; k < 3; k++) m[k] += p.w * p.c[k]; } for (let k = 0; k < 3; k++) m[k] /= w || 1;
    for (const p of L) for (let k = 0; k < 3; k++) v[k] += p.w * K[k] * (p.c[k] - m[k]) ** 2; const ax = v[0] >= v[1] && v[0] >= v[2] ? 0 : v[1] >= v[2] ? 1 : 2; return { L, w, m, ax, v: v[ax] }; };
  const box = [stat(P)], free = n - fixed.length;
  while (box.length < free) {
    let bi = -1, bv = 0; box.forEach((b, i) => { if (b.L.length > 1 && b.v > bv) { bv = b.v; bi = i; } }); if (bi < 0) break;
    const b = box[bi], L = b.L.sort((p, q) => p.c[b.ax] - q.c[b.ax]); let a = 0, cut = 1, bs = -1, sa = 0, st = 0; for (const p of L) st += p.w * p.c[b.ax];
    for (let i = 0; i < L.length - 1; i++) { a += L[i].w; sa += L[i].w * L[i].c[b.ax]; const r = b.w - a, d = sa / a - (st - sa) / r, s = a * r * d * d; if (s > bs) { bs = s; cut = i + 1; } } // podział o największej różnicy między częściami
    box.splice(bi, 1, stat(L.slice(0, cut)), stat(L.slice(cut)));
  }
  const pal = fixed.map(c => c.slice()).concat(box.map(b => b.m)), nf = fixed.length;
  for (let it = 0; it < 6; it++) {
    const A = pal.map(() => [0, 0, 0, 0]);
    for (const p of P) { let bi = 0, bd = Infinity; for (let i = 0; i < pal.length; i++) { const q = pal[i], d = K[0] * (p.c[0] - q[0]) ** 2 + K[1] * (p.c[1] - q[1]) ** 2 + K[2] * (p.c[2] - q[2]) ** 2; if (d < bd) { bd = d; bi = i; } } const a = A[bi]; for (let k = 0; k < 3; k++) a[k] += p.w * p.c[k]; a[3] += p.w; }
    for (let i = nf; i < pal.length; i++) if (A[i][3]) for (let k = 0; k < 3; k++) pal[i][k] = A[i][k] / A[i][3];
  }
  return pal.map(c => c.map(v => Math.max(0, Math.min(255, Math.round(v)))));
}

// najbliższy kolor palety dla (r, g, b); tablica 6 bitów na kanał, liczona w miarę potrzeb
function mapper(pal) {
  const lut = new Int16Array(262144).fill(-1), n = pal.length, R = pal.map(c => c[0]), G = pal.map(c => c[1]), B = pal.map(c => c[2]), exact = new Map(pal.map((c, i) => [c[0] << 16 | c[1] << 8 | c[2], i]));
  const near = (r, g, b) => { let bi = 0, bd = Infinity; for (let i = 0; i < n; i++) { const x = r - R[i], y = g - G[i], z = b - B[i], d = 2 * x * x + 4 * y * y + 3 * z * z; if (d < bd) { bd = d; bi = i; } } return bi; };
  const own = new Uint8Array(262144); for (const c of pal) own[(c[0] >> 2) << 12 | (c[1] >> 2) << 6 | c[2] >> 2] = 1; // komórki, w których w ogóle może być kolor dokładnie z palety
  return (r, g, b) => {
    const k = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2; if (own[k]) { const e = exact.get(r << 16 | g << 8 | b); if (e !== undefined) return e; }
    let v = lut[k]; if (v < 0) lut[k] = v = near((r & 252) + 2, (g & 252) + 2, (b & 252) + 2); return v;
  };
}

class Gif {
  // pal: do 255 kolorów; indeks 255 — „bez zmian” (przezroczysty). loss: dopuszczalna różnica koloru w LZW (0 — bezstratnie)
  constructor(w, h, pal, loss) {
    this.w = w; this.h = h; this.T = 255; this.loss = loss || 0; this.out = []; this.n = 0;
    const P = Buffer.alloc(768); pal.forEach((c, i) => { P[3 * i] = c[0]; P[3 * i + 1] = c[1]; P[3 * i + 2] = c[2]; });
    const u16 = v => [v & 255, v >> 8];
    this.out.push(Buffer.from('GIF89a'), Buffer.from([...u16(w), ...u16(h), 0xF7, 0, 0]), P, Buffer.from([0x21, 0xFF, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0]));
    // odległości między kolorami palety (do stratnego LZW)
    const n = 256, D = this.D = new Float32Array(n * n).fill(1e9); for (let i = 0; i < pal.length; i++) for (let j = 0; j < pal.length; j++) { const a = pal[i], b = pal[j]; D[i * n + j] = Math.sqrt((2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2) / 9); }
    D[255 * n + 255] = 0;
    this.first = new Int16Array(4096); this.next = new Int16Array(4096); this.suf = new Uint8Array(4096);
  }
  // idx: indeksy prostokąta (x, y, w, h), w kolejności wierszy; delay — setne sekundy; loss — inna niż domyślna strata dla tej klatki;
  // keep — piksele (1), w których strata ma być znikoma: napisy na kafelkach; under — kolory, które już są na ekranie: piksel prawie w tym
  // samym kolorze może zostać „bez zmian”. Do idx wraca to, co naprawdę zapisano (255 — zostaje under).
  add(idx, x, y, w, h, delay, loss, keep, under) {
    const u16 = v => [v & 255, v >> 8];
    this.out.push(Buffer.from([0x21, 0xF9, 4, 0x05, ...u16(Math.round(delay)), this.T, 0, 0x2C, ...u16(x), ...u16(y), ...u16(w), ...u16(h), 0]), this.lzw(idx, loss == null ? this.loss : loss, keep, under)); this.n++;
  }
  lzw(px, loss, keep, under) {
    const CLR = 256, END = 257, { first, next, suf, D, T } = this, N = px.length; let buf = Buffer.allocUnsafe(Math.max(1024, N >> 1)), o = 0, acc = 0, nb = 0, size = 9, free = 258;
    const byte = b => { if (o >= buf.length) { const q = Buffer.allocUnsafe(buf.length * 2); buf.copy(q, 0, 0, o); buf = q; } buf[o++] = b; };
    const emit = c => { acc |= c << nb; nb += size; while (nb >= 8) { byte(acc & 255); acc >>>= 8; nb -= 8; } };
    const reset = () => { first.fill(-1); free = 258; size = 9; };
    reset(); emit(CLR); let cur = px[0];
    for (let i = 1; i < N; i++) {
      const c = px[i]; let k = first[cur], hit = -1, best = keep && keep[i] ? Math.min(loss, 2) : loss;
      const real = c === T && under ? under[i] : c, row = real * 256; while (k >= 0) { const s = suf[k]; if (s === c) { hit = k; break; } if (loss && real !== T) { const d = s !== T ? D[row + s] : under ? D[row + under[i]] : 1e9; if (d < best) { best = d; hit = k; } } k = next[k]; }
      if (hit >= 0) { cur = hit; px[i] = suf[hit]; continue; }
      emit(cur);
      if (free < 4096) { suf[free] = c; next[free] = first[cur]; first[cur] = free; first[free] = -1; free++; if (free - 1 === 1 << size && size < 12) size++; }
      else { emit(CLR); reset(); }
      cur = c;
    }
    emit(cur); emit(END); if (nb > 0) byte(acc & 255);
    const parts = [Buffer.from([8])]; for (let i = 0; i < o; i += 255) { const m = Math.min(255, o - i); parts.push(Buffer.from([m]), buf.subarray(i, i + m)); } parts.push(Buffer.from([0]));
    return Buffer.concat(parts);
  }
  end() { this.out.push(Buffer.from([0x3B])); return Buffer.concat(this.out); }
}
module.exports = { palette, mapper, Gif };
