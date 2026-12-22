// Ironroad · Bike fit — ciężkie liczenie w osobnym wątku: otwieranie zdjęć, sylwetka (MediaPipe), tarcza i dopasowanie buta. Strona w tym czasie
// normalnie działa: można przesuwać, powiększać i przełączać zdjęcia. Gdy przeglądarka nie umie uruchomić tego wątku, app.js liczy
// to samo u siebie. Wiadomości: { id, op, data } → { id, ok } albo { id, err }; w trakcie wczytywania modelu { prog: 0…1 }.
'use strict';
const BASE = new URL('../vendor/mediapipe/', self.location.href).href, MODEL = BASE + 'pose_landmarker_heavy.task', MODEL_BYTES = 30664242;

// Zdjęcia nie opuszczają przeglądarki. Ten wątek nie dziedziczy zasad strony (Content-Security-Policy z <meta>), a biblioteka pozy
// próbuje wysyłać statystyki do Google — dlatego sam pozwala łączyć się tylko z plikami tej strony.
const own = u => { try { return new URL(typeof u === 'string' ? u : (u && u.url) || String(u), self.location.href).origin === self.location.origin; } catch (e) { return false; } };
const fetch0 = self.fetch.bind(self);
self.fetch = (u, o) => own(u) ? fetch0(u, o) : Promise.reject(new TypeError('połączenie zablokowane'));
if (self.XMLHttpRequest) { const open0 = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { if (!own(u)) throw new TypeError('połączenie zablokowane'); return open0.call(this, m, u, ...r); }; }
for (const k of ['WebSocket', 'EventSource', 'WebTransport']) { try { if (self[k]) self[k] = undefined; } catch (e) { /* tylko do odczytu */ } }

importScripts('shoe.js' + self.location.search, 'detect.js' + self.location.search);

// Model (ok. 30 MB) trzymam w pamięci podręcznej strony: przeglądarki w telefonach potrafią wyrzucać tak duże pliki i pobierać je
// przy każdej wizycie od nowa.
async function model() {
  let C = null;
  try { C = await caches.open('bikefit-model-1'); const r = await C.match(MODEL); if (r) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length === MODEL_BYTES) return b; await C.delete(MODEL); } } catch (e) { C = null; }
  const r = await self.fetch(MODEL, { cache: 'force-cache' }); if (!r.ok) throw new Error('model pozy: ' + r.status);
  let buf;
  if (r.body && r.body.getReader) {
    const rd = r.body.getReader(), parts = []; let n = 0, last = 0;
    for (;;) { const q = await rd.read(); if (q.done) break; parts.push(q.value); n += q.value.length; const now = Date.now(); if (now - last > 250) { last = now; self.postMessage({ prog: Math.min(1, n / MODEL_BYTES) }); } }
    buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  } else buf = new Uint8Array(await r.arrayBuffer());
  if (C) C.put(MODEL, new Response(buf.slice(), { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {}); // brak miejsca — trudno, następnym razem z sieci
  return buf;
}
let poseP = null;
const pose = () => poseP || (poseP = (async () => {
  const [mp, buf] = await Promise.all([import(BASE + 'vision_bundle.mjs'), model()]);
  const files = await mp.FilesetResolver.forVisionTasks(BASE + 'wasm');
  return mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: buf, delegate: 'CPU' },
    runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3 });
})().catch(e => { poseP = null; throw e; }));

// Krawędzie i szarość każdego zdjęcia zostają tutaj pod jego numerem — strona nie musi przesyłać ich przy każdym dopasowaniu buta
const MEM = new Map();
const edgeK = (w, h) => 0.25 * 2200 / Math.max(w, h, 1);
const full = shots => shots.map(s => s.E ? s : Object.assign({}, s, MEM.get(s.id)));
// to samo dla odbicia zdjęcia (numer ze znakiem minus) — do podwójnego sprawdzenia w lustrze; liczone od nowa z odbitych pikseli
const edgesFor = (d, id, k) => { const o = { E: FITS.edges(d, k), G: FITS.gray(d, 2 * k) }; FITD.flipX(d); MEM.set(-id, { E: FITS.edges(d, k), G: FITS.gray(d, 2 * k) }); return o; };
const canvas = (w, h) => { const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const OPS = {
  warm: async () => { await pose(); return true; },
  // plik → zdjęcie o dłuższym boku najwyżej max, jego połówka do pokazania, miniatura, odcisk tła, krawędzie i szarość do dopasowania buta
  open: async ({ file, id, max }, move) => {
    const src = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(src.width, src.height));
    const [c, x] = canvas(src.width * k, src.height * k), w = c.width, h = c.height; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); src.close();
    const d = x.getImageData(0, 0, w, h), sig = FITS.camSig(d), { E, G } = edgesFor(d, id, edgeK(w, h));
    const [hc, hx] = canvas(w / 2, h / 2); hx.imageSmoothingQuality = 'high'; hx.drawImage(c, 0, 0, hc.width, hc.height);
    const [tc, tx] = canvas(140 * w / h, 140); tx.imageSmoothingQuality = 'high'; tx.drawImage(hc, 0, 0, tc.width, tc.height);
    const thumb = await tc.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    MEM.set(id, { E, G, bmp: await createImageBitmap(c) });
    const bmp = c.transferToImageBitmap(), half = hc.transferToImageBitmap(); move.push(bmp, half);
    return { bmp, half, thumb, sig, E, G };
  },
  // punkty modelu pozy; zdjęcie z „open” albo przysłane (ponowne szukanie)
  pose: async ({ id, bmp }) => {
    const m = MEM.get(id) || {}, b = bmp || m.bmp; if (!b) throw new Error('brak zdjęcia');
    const P = await pose(), pts = im => { const r = P.detect(im); return r.landmarks && r.landmarks[0] ? r.landmarks[0].map(p => ({ x: p.x, y: p.y, v: p.visibility })) : null; };
    const [c, x] = canvas(b.width, b.height), a = pts(b); x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(b, 0, 0); b.close(); m.bmp = null;
    const z = pts(c); return { lm: FITD.bothSides(a, z, c.width, c.height), two: FITD.looks(a, z), one: !a !== !z }; // średnia ze zdjęcia i jego odbicia, a obok oba spojrzenia osobno
  },
  // zdjęcie otwarte przez poprzedni wątek albo przez stronę: krawędzie i szarość jego i jego odbicia
  prep: async ({ id, bmp }) => { const [c, x] = canvas(bmp.width, bmp.height); x.drawImage(bmp, 0, 0); bmp.close(); MEM.set(id, edgesFor(x.getImageData(0, 0, c.width, c.height), id, edgeK(c.width, c.height))); return true; },
  ring: q => FITD.ringOf(q.crops, q.hint),
  sil: q => FITS.silFit(Object.assign(q, { shots: full(q.shots) })),
  fit: q => FITS.fit(full(q.shots), q.ring, q.size, q.facing),
};
self.onmessage = async e => {
  const { id, op, data } = e.data, move = [];
  try { const ok = await OPS[op](data, move); self.postMessage({ id, ok }, move); }
  catch (err) { self.postMessage({ id, err: String((err && err.message) || err) }); }
};
