// Wspólny wygląd strony i wyniku z filmu (look.js) oraz zapis GIF (skill bikefit-film, gif.js): odczyt własnym dekoderem LZW.
const assert = require('assert'), L = require('../js/look.js'), G = require('../../.claude/skills/bikefit-film/scripts/gif.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// dekoder: zwraca klatki jako pełne obrazy indeksów (255 — bez zmian)
function decode(b) {
  const W = b.readUInt16LE(6), H = b.readUInt16LE(8), pal = b.subarray(13, 13 + 768), scr = new Uint8Array(W * H), out = []; let p = 13 + 768, delay = 0;
  for (;;) {
    const k = b[p++]; if (k === 0x3B) break;
    if (k === 0x21) { if (b[p] === 0xF9) delay = b.readUInt16LE(p + 3); p++; while (b[p]) p += b[p] + 1; p++; continue; }
    assert.strictEqual(k, 0x2C); const x = b.readUInt16LE(p), y = b.readUInt16LE(p + 2), w = b.readUInt16LE(p + 4), h = b.readUInt16LE(p + 6); p += 9; const min = b[p++], data = []; while (b[p]) { data.push(b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; } p++;
    const D = Buffer.concat(data), px = []; let pos = 0, size = min + 1, dict = [], prev = null; const clr = 1 << min, code = () => { let v = 0; for (let i = 0; i < size; i++, pos++) v |= (D[pos >> 3] >> (pos & 7) & 1) << i; return v; }, reset = () => { dict = Array.from({ length: clr + 2 }, (_, i) => [i]); size = min + 1; prev = null; };
    for (;;) { const c = code(); if (c === clr) { reset(); continue; } if (c === clr + 1) break; const e = c < dict.length ? dict[c] : prev.concat(prev[0]); px.push(...e); if (prev && dict.length < 4096) { dict.push(prev.concat(e[0])); if (dict.length === 1 << size && size < 12) size++; } prev = e; }
    assert.strictEqual(px.length, w * h, 'liczba pikseli klatki'); px.forEach((v, i) => { if (v !== 255) scr[(y + Math.floor(i / w)) * W + x + i % w] = v; }); out.push({ delay, px: scr.slice() });
  }
  return { W, H, pal, out };
}
const PAL = Array.from({ length: 255 }, (_, i) => [i, 255 - i, (i * 5) % 256]);
t('GIF: bez strat piksel w piksel, także po zapełnieniu słownika LZW', () => {
  const W = 220, H = 160, g = new G.Gif(W, H, PAL, 0), a = Uint8Array.from({ length: W * H }, () => Math.floor(rnd() * 255)), b = Uint8Array.from({ length: 90 * 70 }, () => rnd() < 0.7 ? 255 : Math.floor(rnd() * 255)), full = a.slice(); b.forEach((v, i) => { if (v !== 255) full[(20 + Math.floor(i / 90)) * W + 30 + i % 90] = v; });
  g.add(a, 0, 0, W, H, 170); g.add(b, 30, 20, 90, 70, 8); const d = decode(g.end()); assert.deepStrictEqual(d.out.map(o => o.delay), [170, 8]); assert.deepStrictEqual(d.out[0].px, a); assert.deepStrictEqual(d.out[1].px, full);
});
t('GIF: strata nie większa niż dozwolona, a „bez zmian” zostaje bez zmian', () => {
  const W = 200, H = 120, pal = Array.from({ length: 255 }, (_, i) => [i, i, i]), g = new G.Gif(W, H, pal, 9), a = Uint8Array.from({ length: W * H }, (_, i) => Math.min(254, 60 + Math.round(40 * Math.sin(i / 37)) + Math.floor(rnd() * 5))), b = a.map((v, i) => i % 3 ? 255 : Math.min(254, v + 10)), want = b.slice();
  g.add(a, 0, 0, W, H, 10, 0); g.add(b, 0, 0, W, H, 10); const d = decode(g.end()), z = d.out[1].px; let m = 0; z.forEach((v, i) => { if (i % 3) assert.strictEqual(v, a[i]); else m = Math.max(m, Math.abs(v - want[i])); }); assert(m > 0 && m <= 9, `największa różnica ${m}`);
});
t('GIF: kolor już na ekranie może zostać, a strata dalej w granicy; do idx wraca to, co widać', () => {
  const W = 200, H = 120, pal = Array.from({ length: 255 }, (_, i) => [i, i, i]), a = Uint8Array.from({ length: W * H }, () => 60 + Math.floor(rnd() * 120)), want = a.map(v => Math.min(254, Math.max(0, v + Math.floor(rnd() * 31) - 15))), size = under => { const g = new G.Gif(W, H, pal, 9), s = a.slice(), o = want.map((v, i) => v === a[i] ? 255 : v); g.add(s, 0, 0, W, H, 10, 0); g.add(o, 0, 0, W, H, 10, 9, null, under ? a : null); return { b: g.end(), o }; };
  const x = size(true), y = size(false), z = decode(x.b).out[1].px; z.forEach((v, i) => { assert(Math.abs(v - want[i]) <= 9, `piksel ${i}: ${v} zamiast ${want[i]}`); assert.strictEqual(v, x.o[i] === 255 ? a[i] : x.o[i]); }); assert(x.b.length < y.b.length, `${x.b.length} < ${y.b.length}`);
});
t('paleta: stałe kolory dokładnie, obraz blisko oryginału', () => {
  const px = new Uint8ClampedArray(4 * 40000); for (let i = 0; i < 40000; i++) { px[4 * i] = i % 200; px[4 * i + 1] = (i >> 8) + 40; px[4 * i + 2] = 90; px[4 * i + 3] = 255; }
  const pal = G.palette([{ data: px }], [[16, 22, 30], [255, 255, 255]], 255), map = G.mapper(pal); assert.deepStrictEqual(pal[map(16, 22, 30)], [16, 22, 30]); assert.deepStrictEqual(pal[map(255, 255, 255)], [255, 255, 255]);
  let e = 0; for (let i = 0; i < 40000; i += 7) { const c = pal[map(px[4 * i], px[4 * i + 1], px[4 * i + 2])]; e = Math.max(e, Math.abs(c[0] - px[4 * i]), Math.abs(c[1] - px[4 * i + 1])); } assert(e < 16, `odchyłka ${e}`);
});
t('pasek normy: norma w środku skali, brakująca granica o 25° dalej', () => {
  assert.deepStrictEqual([[63, 73, 1], [15, 25, -1], [30, 40]].map(range => L.scale({ range, unit: '°' }).side), [1, -1, 0], 'strona, po której kąt nie rusza roweru');
  const a = L.scale({ range: [30, 40], unit: '°' }); assert.deepStrictEqual([a.lo, a.hi, a.A, a.B], [30, 40, 25, 45]); const b = L.scale({ range: [null, 112], unit: '°' }); assert.deepStrictEqual([b.lo0, b.lo, b.hi], [null, 87, 112]); assert.strictEqual(L.scale({ range: [-40, 0], unit: 'mm' }).tol, 20);
});
console.log(`\n${n} testów OK`);
