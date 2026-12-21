// node fit/test/detect.test.js — wykrywanie tarczy (suportu) na sztucznych zdjęciach
const assert = require('assert');
const D = require('../js/detect.js');
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(2)} vs ${b}`);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

// jasne tło z szumem, ciemna tarcza o środku (cx, cy) i promieniu rd; noga — ciemny pas pod kątem `leg` (stopnie) przez punkt (lx, ly)
function img(w, h, o) {
  const data = new Uint8ClampedArray(w * h * 4); let s = o.seed || 1;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 200 + (rnd() - 0.5) * 30;
    if (o.rd && Math.hypot(x - o.cx, y - o.cy) <= o.rd) v = 30 + (rnd() - 0.5) * 20;
    if (o.leg != null) { const a = o.leg * Math.PI / 180, d = Math.abs((x - o.lx) * Math.cos(a) - (y - o.ly) * Math.sin(a)); if (d < o.lw && y < o.ly + 40) v = 120 + (rnd() - 0.5) * 20; }
    const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}

t('tarcza na jednym zdjęciu: środek mimo chybionej propozycji suportu', () => {
  const r = 60, q = D.chainring([img(300, 300, { cx: 150, cy: 150, rd: 33 })], { x: 180, y: 160, r }); // propozycja 0,5 korby obok
  assert(q && q.score >= 0.7, 'znaleziona');
  near(q.x, 150, 1.5, 'x'); near(q.y, 150, 1.5, 'y'); near(q.r, 33, 2, 'promień tarczy');
});

t('mediana kilku zdjęć ze statywu usuwa nogę zasłaniającą tarczę', () => {
  const r = 60, o = { cx: 150, cy: 150, rd: 33, lx: 150, ly: 150, lw: 14 };
  const crops = [10, 60, 120].map((leg, k) => img(300, 300, Object.assign({}, o, { leg, seed: k + 3 })));
  const q = D.chainring(crops, { x: 170, y: 135, r });
  assert(q && q.n === 3 && q.score >= 0.8, 'znaleziona na medianie');
  near(q.x, 150, 1.5, 'x'); near(q.y, 150, 1.5, 'y');
});

t('bez tarczy nie ma pewnego wyniku', () => {
  const q = D.chainring([img(300, 300, { leg: 30, lx: 150, ly: 150, lw: 14 })], { x: 150, y: 150, r: 60 });
  assert(!q || q.score < 0.7, 'sam pas nie jest tarczą');
});

console.log(`\n${n} testów OK`);
