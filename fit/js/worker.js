// Ironroad · Bike fit — ciężkie liczenie w osobnym wątku: otwieranie zdjęć, sylwetka (MediaPipe), tarcza i dopasowanie buta. Strona w tym czasie
// normalnie działa: można przesuwać, powiększać i przełączać zdjęcia. Gdy przeglądarka nie umie uruchomić tego wątku, app.js liczy
// to samo u siebie. Wiadomości: { id, op, data } → { id, ok } albo { id, err }; w trakcie wczytywania modelu { prog: 0…1 }.
'use strict';
const BASE = new URL('../vendor/mediapipe/', self.location.href).href, ORT = new URL('../vendor/ort/', self.location.href).href;
// modele: cała sylwetka (MediaPipe) oraz ręka i noga (RTMPose, patrz limbs.js)
const MODELS = { pose: [BASE + 'pose_landmarker_heavy.task', 30664242], limbs: [new URL('../vendor/rtmpose/rtmpose-m-384.onnx', self.location.href).href, 14186433] };

// Zdjęcia nie opuszczają przeglądarki. Ten wątek nie dziedziczy zasad strony (Content-Security-Policy z <meta>), a biblioteka pozy
// próbuje wysyłać statystyki do Google — dlatego sam pozwala łączyć się tylko z plikami tej strony.
const own = u => { try { return new URL(typeof u === 'string' ? u : (u && u.url) || String(u), self.location.href).origin === self.location.origin; } catch (e) { return false; } };
const fetch0 = self.fetch.bind(self);
self.fetch = (u, o) => own(u) ? fetch0(u, o) : Promise.reject(new TypeError('połączenie zablokowane'));
if (self.XMLHttpRequest) { const open0 = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!own(u)) throw new TypeError('połączenie zablokowane'); return open0.call(this, m, u, ...r); }; }
for (const k of ['WebSocket', 'EventSource', 'WebTransport']) { try { if (self[k]) self[k] = undefined; } catch (e) { /* tylko do odczytu */ } }

importScripts('shoe.js' + self.location.search, 'detect.js' + self.location.search, 'limbs.js' + self.location.search);

// Modele (razem ok. 45 MB) trzymam w pamięci podręcznej strony: przeglądarki w telefonach potrafią wyrzucać tak duże pliki i pobierać je
// przy każdej wizycie od nowa.
const got = {}; let told = 0;
function tell(k, n) { // postęp wspólny dla obu modeli
  got[k] = n; const now = Date.now(); if (now - told < 250) return; told = now;
  self.postMessage({ prog: Math.min(1, Object.values(got).reduce((s, v) => s + v, 0) / Object.keys(got).reduce((s, k) => s + MODELS[k][1], 0)) });
}
async function model(k) {
  const [url, size] = MODELS[k]; let C = null; got[k] = 0;
  try { C = await caches.open('bikefit-model-1'); const r = await C.match(url); if (r) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length === size) { got[k] = size; return b; } await C.delete(url); } } catch (e) { C = null; }
  const r = await self.fetch(url, { cache: 'force-cache' }); if (!r.ok) throw new Error('model pozy: ' + r.status);
  let buf;
  if (r.body && r.body.getReader) {
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const q = await rd.read(); if (q.done) break; parts.push(q.value); n += q.value.length; tell(k, n); }
    buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  } else buf = new Uint8Array(await r.arrayBuffer());
  if (C) C.put(url, new Response(buf.slice(), { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {}); // brak miejsca — trudno, następnym razem z sieci
  return buf;
}
let poseP = null;
const pose = () => poseP || (poseP = (async () => {
  const [mp, buf] = await Promise.all([import(BASE + 'vision_bundle.mjs'), model('pose')]);
  const files = await mp.FilesetResolver.forVisionTasks(BASE + 'wasm');
  return mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: buf, delegate: 'CPU' },
    runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3 });
})().catch(e => { poseP = null; throw e; }));

// Ręka i noga: RTMPose na wycinku z całą sylwetką (onnxruntime-web, jeden wątek). Gdy się nie wczyta — zostają punkty MediaPipe.
let limbP = null, lite = false; // lite — za mało pamięci na drugi model (app.js)
const limbModel = () => lite ? Promise.resolve(null) : limbP || (limbP = (async () => {
  if (!self.ort) importScripts(ORT + 'ort.wasm.min.js');
  Object.assign(ort.env.wasm, { numThreads: 1, simd: true, proxy: false, wasmPaths: ORT });
  return ort.InferenceSession.create(await model('limbs'), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
})().catch(e => { console.warn('drugi model pozy się nie wczytał — zostają punkty MediaPipe:', e.message || e); return null; }));
async function limbs(im, lm, near) { // im — zdjęcie, lm — jego sylwetka z MediaPipe
  const s = await limbModel(), b = s && lm && FITP.box(lm, im.width, im.height); if (!b) return null;
  const [c, x] = canvas(FITP.W, FITP.H); x.imageSmoothingQuality = 'high'; x.setTransform(b.k, 0, 0, b.k, -b.ox * b.k, -b.oy * b.k); x.drawImage(im, 0, 0);
  const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', FITP.input(x.getImageData(0, 0, c.width, c.height).data), [2, 3, FITP.H, FITP.W]) }), [X, Y] = s.outputNames.map(n => o[n]);
  return FITP.read(X.data, Y.data, X.dims[1], X.dims[2], Y.dims[2], b, near, im.width, im.height);
}

// Krawędzie i szarość każdego zdjęcia zostają tutaj pod jego numerem — strona nie musi przesyłać ich przy każdym dopasowaniu buta
const MEM = new Map();
const edgeK = (w, h) => 0.25 * 2200 / Math.max(w, h, 1);
const full = shots => shots.map(s => s.E ? s : Object.assign({}, s, MEM.get(s.id)));
// to samo dla odbicia zdjęcia (numer ze znakiem minus) — do podwójnego sprawdzenia w lustrze; liczone od nowa z odbitych pikseli
const edgesFor = (d, id, k) => { const o = { E: FITS.edges(d, k), G: FITS.gray(d, 2 * k) }; FITD.flipX(d); MEM.set(-id, { E: FITS.edges(d, k), G: FITS.gray(d, 2 * k) }); return o; };
const canvas = (w, h) => { const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const OPS = {
  warm: async () => { await Promise.all([pose(), limbModel()]); return true; },
  // plik → zdjęcie o dłuższym boku najwyżej max, jego połówka do pokazania, miniatura, odcisk tła, krawędzie i szarość do dopasowania buta
  open: async ({ file, id, max }, move) => {
    const src = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(src.width, src.height)), size = [src.width, src.height];
    const [c, x] = canvas(src.width * k, src.height * k), w = c.width, h = c.height; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); src.close();
    const d = x.getImageData(0, 0, w, h), sig = FITS.camSig(d), { E, G } = edgesFor(d, id, edgeK(w, h));
    const [hc, hx] = canvas(w / 2, h / 2); hx.imageSmoothingQuality = 'high'; hx.drawImage(c, 0, 0, hc.width, hc.height);
    const [tc, tx] = canvas(140 * w / h, 140); tx.imageSmoothingQuality = 'high'; tx.drawImage(hc, 0, 0, tc.width, tc.height);
    const thumb = await tc.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    MEM.set(id, { E, G, bmp: await createImageBitmap(c) });
    const bmp = c.transferToImageBitmap(), half = hc.transferToImageBitmap(); move.push(bmp, half);
    return { bmp, half, thumb, sig, E, G, size };
  },
  // punkty modelu pozy; zdjęcie z „open” albo przysłane (ponowne szukanie). Oba modele oglądają zdjęcie wprost i w odbiciu.
  pose: async ({ id, bmp }) => {
    const m = MEM.get(id) || {}, b = bmp || m.bmp; if (!b) throw new Error('brak zdjęcia'); limbModel(); // rusza od razu, obok modelu sylwetki
    const P = await pose(), pts = im => { const r = P.detect(im); return r.landmarks && r.landmarks[0] ? r.landmarks[0].map(p => ({ x: p.x, y: p.y, v: p.visibility })) : null; };
    const [c, x] = canvas(b.width, b.height), a = pts(b); x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(b, 0, 0);
    const z = pts(c), lm0 = FITD.bothSides(a, z, c.width, c.height); let got2 = { arm: false, leg: false }, voted = false;
    if (lm0) { const near = FITP.side(lm0), r = await limbs(b, lm0, near).catch(e => { console.warn('drugi model pozy:', e.message || e); return null; }); voted = !!r && FITD.settle(a, z, r.shoulder, near, c.width, c.height); got2 = FITP.put(a, z, r, near); }
    b.close(); m.bmp = null;
    return { lm: got2.arm || got2.leg || voted ? FITD.bothSides(a, z, c.width, c.height) : lm0, two: FITD.looks(a, z), one: !a !== !z }; // średnia ze zdjęcia i jego odbicia, a obok oba spojrzenia osobno
  },
  // zdjęcie otwarte przez poprzedni wątek albo przez stronę: krawędzie i szarość jego i jego odbicia
  prep: async ({ id, bmp }) => { const [c, x] = canvas(bmp.width, bmp.height); x.drawImage(bmp, 0, 0); bmp.close(); MEM.set(id, edgesFor(x.getImageData(0, 0, c.width, c.height), id, edgeK(c.width, c.height))); return true; },
  ring: q => FITD.ringOf(q.crops, q.hint),
  sil: q => FITS.silFit(Object.assign(q, { shots: full(q.shots) })),
  fit: q => FITS.fit(full(q.shots), q.ring, q.size, q.facing),
};
self.onmessage = async e => {
  const { id, op, data } = e.data, move = []; lite = !!e.data.lite;
  try { const ok = await OPS[op](data, move); self.postMessage({ id, ok }, move); }
  catch (err) { self.postMessage({ id, err: String((err && err.message) || err) }); }
};
