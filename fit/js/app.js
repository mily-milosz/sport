// Ironroad · Bike fit — strona: wczytanie zdjęć, wykrycie sylwetki (MediaPipe Pose, w przeglądarce), punkty i linie
// na zdjęciu, panel z pomiarami i zaleceniami. Liczenie jest w js/geom.js; tu tylko stan, rysowanie i obsługa.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const F = window.FIT;
  const LS = 'ironroad.fit.';
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(LS + k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MAX_SIDE = 2200; // dłuższy bok zdjęcia po wczytaniu, px
  // Wygląd rysunku na zdjęciu („Telemetria”: kolory, kroje, kafelki, linie) jest w look.js — wspólny z wynikiem z filmu
  const LOOK = window.FITL, TL = LOOK.TL, { sizeTile, drawTile } = LOOK; LOOK.env.ctx = document.createElement('canvas').getContext('2d');
  const COL = LOOK.COL, VER = document.currentScript ? new URL(document.currentScript.src).search : ''; // ?v=… — ta sama wersja dla wątku w tle
  const BIKE_FIXED = ['bb', 'saddleBack', 'saddleNose', 'stemBase', 'bar']; // nie zmieniają się między ujęciami z tego samego miejsca
  const { NAME, low, median } = F, BAR = () => cfg.sub === 'tri' ? 'Podłokietniki' : 'Kierownica'; // w tri „kierownica” to podłokietniki

  const cfg = Object.assign({}, F.DEFAULTS, read('cfg', {}));
  // Rower: kategoria (szosa, MTB, trenażer) i rodzaj — z nich styl zakresów. Zdjęcia zawsze w głównym chwycie: szosa i trenażer
  // na klamkomanetkach, tri na lemondce, MTB na kierownicy, więc wyboru chwytu nie ma. Skala z długości korby, poziom z krawędzi zdjęcia.
  const BIKE = { road: { name: 'Szosa', subs: { endurance: 'endurance', race: 'race', tri: 'tt' } }, mtb: { name: 'MTB', subs: { endurance: 'mtb', race: 'xc' } },
    trainer: { name: 'Trenażer', subs: { endurance: 'endurance', race: 'race', tri: 'tt' } } };
  const SUB_NAME = { endurance: 'endurance', race: 'wyścig', tri: 'tri' };
  function styleFromBike() { // stary zapis (styl) zamieniam na kategorię i rodzaj
    if (!BIKE[cfg.cat]) cfg.cat = cfg.trainer ? 'trainer' : (cfg.style === 'xc' || cfg.style === 'mtb') ? 'mtb' : 'road';
    if (!BIKE[cfg.cat].subs[cfg.sub]) cfg.sub = { race: 'race', xc: 'race', tt: 'tri', clip: 'tri' }[cfg.style] || 'endurance';
    if (!BIKE[cfg.cat].subs[cfg.sub]) cfg.sub = 'endurance';
    cfg.style = BIKE[cfg.cat].subs[cfg.sub]; cfg.trainer = cfg.cat === 'trainer'; cfg.grip = 'hoods';
  }
  styleFromBike();
  const bikeName = () => `${BIKE[cfg.cat].name} — ${SUB_NAME[cfg.sub]}`;
  cfg.dynamic = null; // „w bezruchu” czy „z jazdy” to cecha zdjęć, nie użytkownika: pytam przy każdej wizycie i przy nowym komplecie. Zapamiętany wybór dawał następnej osobie siodło o 2 cm inne (24.12.2026)
  const S = { photos: [], cur: -1, sel: null, hover: null, layout: null, moving: false, lines: true, pick: null, view: { k: 1, x: 0, y: 0 }, res: null, col: [], rng: [], ringAt: {}, shoes: {}, shoeWhyAt: {}, anims: {}, lastCam: null, chk: null };
  const cur = () => S.photos[S.cur] || null;
  // ── ustawienie aparatu ──
  // Zdjęcia z jednego miejsca (statyw) mają to samo tło. Same wymiary to za mało: dwie sesje z tego samego telefonu mają te same
  // wymiary, a aparat stoi gdzie indziej (suport 130 px niżej) — wspólne punkty z obu sesji psuły dopasowanie buta, suport i skalę.
  // Odcisk tła: jasność w kratce 96×72 i zgodność przy przesunięciu ±5 kratek. Ta sama sesja: ≥0,96 bez przesunięcia; inna: ok. 0,34.
  const camOf = o => o.cam || o.w + 'x' + o.h;
  function camMatch(A, B, R = 5) {
    const W = A.W, H = A.H; let best = { s: -1, dx: 0, dy: 0 };
    const at = (dx, dy) => {
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
      for (let y = Math.max(0, dy); y < H + Math.min(0, dy); y++) for (let x = Math.max(0, dx); x < W + Math.min(0, dx); x++) {
        const a = A.v[y * W + x], b = B.v[(y - dy) * W + (x - dx)]; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; n++;
      }
      const va = saa - sa * sa / n, vb = sbb - sb * sb / n, sc = (sab - sa * sb / n) / (Math.sqrt(va * vb) || 1);
      if (sc > best.s) best = { s: sc, dx, dy };
    };
    at(0, 0); if (best.s >= 0.96) return best; // statyw: pasuje bez przesuwania, a pełne szukanie to 121 porównań na każdą parę zdjęć
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx || dy) at(dx, dy);
    return best;
  }
  // Nowa seria z tego samego statywu (co najmniej 3 zdjęcia dołożone do gotowego kompletu) to zwykle rower po przestawieniu: liczę ją osobno. Do
  // 23.12.2026 łączyła się ze starą i werdykt był dalej ze starych zdjęć. Pojedyncze brakujące zdjęcie dołącza do kompletu jak dotąd.
  let camN = 0, fresh = null; // fresh — zdjęcia, z którymi wolno łączyć nowe (null — ze wszystkimi)
  function assignCam(ph) { // przed dodaniem ph do S.photos
    if (ph.demo) return false;
    try { ph.sig = ph.sig || FITS.camSig(ph.img.getContext('2d').getImageData(0, 0, ph.w, ph.h)); } catch (e) { console.error(e); return false; }
    let best = null;
    for (const o of S.photos) {
      if (o.demo || !o.sig || o.w !== ph.w || o.h !== ph.h || (fresh && !fresh.has(o))) continue;
      const m = camMatch(ph.sig, o.sig); if (!best || m.s > best.s) best = Object.assign(m, { o });
    }
    if (best && best.s >= 0.85 && Math.abs(best.dx) <= 1 && Math.abs(best.dy) <= 1) { ph.cam = camOf(best.o); return false; }
    ph.cam = ph.w + 'x' + ph.h + '#' + (++camN);
    return !!best || !!fresh; // true: są już inne zdjęcia, a te liczę osobno
  }
  // aktywne ustawienie: to z bieżącego zdjęcia z boku (albo ostatnio oglądanego); analiza i animacja liczą tylko je
  const sideCams = () => [...new Set(S.photos.filter(o => o.kind === 'side' && !o.demo).map(camOf))];
  function activeCam() {
    const c = cur(); if (c && c.kind === 'side') S.lastCam = camOf(c);
    if (S.lastCam && S.photos.some(o => o.kind === 'side' && camOf(o) === S.lastCam)) return S.lastCam;
    const f = S.photos.find(o => o.kind === 'side'); return f ? camOf(f) : null;
  }
  const shoeOf = o => (o && S.shoes[camOf(o)]) || null;
  Object.defineProperty(S, 'shoe', { get: () => { const c = activeCam(); return (c && S.shoes[c]) || null; } });
  // Zdjęcia z boku z jednego ustawienia aparatu — wspólny rower i jedna korba. now — zdjęcie właśnie wczytywane (jeszcze „busy”): wtedy tylko jego
  // grupa, bo do pozostałych nic nie doszło (liczenie wszystkich zmieniało kąty gotowego kompletu po dołożeniu zdjęcia z innego miejsca, 23.12).
  // ok — dodatkowy warunek na zdjęcie, min — najmniejsza grupa
  function sideGroups(now, ok, min) {
    const G = new Map(); if (now && now.kind !== 'side') return [];
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && (!o.busy || o === now) && (!now || camOf(o) === camOf(now)) && ok(o)) { const c = camOf(o); if (!G.has(c)) G.set(c, []); G.get(c).push(o); }
    return [...G.values()].filter(g => g.length >= (min || 1));
  }
  // Trenażer (rama trenażera, np. Zwift Ride) nie ma klasycznego mostka, a rada o kierownicy jest w milimetrach od dłoni. Zostaje punkt
  // kierownicy (do wysokości siodło–kierownica).
  const noTr = id => cfg.trainer && id === 'stemBase';
  const defs = ph => ph.kind === 'front' ? F.FRONT_PTS : F.SIDE_PTS.filter(d => !noTr(d.id));
  const ptsOf = ph => { if (ph.kind !== 'side') return ph.pts; const o = {}; for (const id in ph.pts) if (!noTr(id)) o[id] = ph.pts[id]; return o; };
  const fixedIds = () => BIKE_FIXED.filter(id => !noTr(id));
  const defOf = (ph, id) => defs(ph).find(d => d.id === id);
  const nextTodo = ph => { const d = defs(ph).find(d => !ph.pts[d.id] && !ph.skip[d.id]); return d ? d.id : null; };

  // ── cofanie: każda zmiana punktu (postawienie, przesunięcie, usunięcie) zostawia poprzedni stan ──
  const hist = [];
  const mark = (ph, id, key, also) => { // also: ten sam punkt na pozostałych zdjęciach (sharePoint) — cofa się razem ze zmianą, która go przeniosła
    let j = hist.length - 1; while (j >= 0 && hist[j].also) j--; const last = hist[j];
    if (key && last && last.ph === ph && last.id === id && last.key) return false; // seria strzałek to jedna zmiana
    hist.push({ ph, id, prev: ph.pts[id] ? Object.assign({}, ph.pts[id]) : null, key: !!key, also: !!also });
    if (hist.length > 400) hist.shift(); return true;
  };
  // suport przesuwa się na wszystkich zdjęciach naraz, razem z osiami pedału, więc cofa się też wszędzie
  const markPt = (ph, id, key) => { if (mark(ph, id, key) && id === 'bb' && ph.kind === 'side') for (const o of S.photos) if (o.kind === 'side' && camOf(o) === camOf(ph)) for (const k of ['bb', 'pedal']) if (o !== ph || k !== 'bb') mark(o, k, false, true); };
  function undo() {
    let h = null; const z = hist[hist.length - 1];
    if (z && z.gone) { hist.pop(); S.photos.splice(Math.min(z.at, S.photos.length), 0, z.gone); select(S.photos.indexOf(z.gone), true); recalc(); return; }
    while (hist.length) {
      const q = hist.pop(); for (const g of q.group || [q]) { if (g.prev) q.ph.pts[g.id] = g.prev; else delete q.ph.pts[g.id]; delete q.ph.skip[g.id]; }
      h = q; if (!q.also) break;
    }
    if (!h) return;
    if (h.id === 'pedal' && !shoeOf(h.ph)) for (const g of sideGroups(h.ph, () => true)) if (!g.some(o => o.pts.pedal && !o.pts.pedal.auto)) for (const o of g) if (o.pts.bb) { delete o.pts.bb.cr; o.pts.bb.soft = true; } // cofnięta jedyna ręczna oś pedału: długość korby znów z typowej nogi
    follow(h.ph, h.id || 'ankle');
    const i = S.photos.indexOf(h.ph);
    if (i !== S.cur) { const prev = cur(), v0 = S.view; S.cur = i; if (!keepView(prev, cur(), v0)) fit(); }
    S.sel = h.group || !defOf(h.ph, h.id) ? null : h.id; update();
  }
  const settled = p => { for (const k of ['auto', 'guess', 'typ', 'shared']) delete p[k]; }; // punkt wskazany albo zatwierdzony przez człowieka
  function forget(ph) { // zdjęcie znika ze strony: z cofania i z pamięci (kilkanaście MB na zdjęcie)
    for (let j = hist.length - 1; j >= 0; j--) if (hist[j].ph === ph) hist.splice(j, 1);
    if (/^blob:/.test(ph.thumb)) URL.revokeObjectURL(ph.thumb); if (!S.chk || S.chk.st === 'done') { if (ph.img.getContext) ph.img.width = 0; ph.lv = ph.E = ph.G = null; }
  }
  function removePoint() { const ph = cur(); if (!ph || !S.sel || !ph.pts[S.sel]) return; markPt(ph, S.sel); delete ph.pts[S.sel]; ph.skip[S.sel] = true; follow(ph, S.sel); update(); }
  function skipPoint() { const ph = cur(); if (!ph || !S.sel || ph.pts[S.sel]) return; ph.skip[S.sel] = true; S.sel = nextTodo(ph); refresh(); }

  // ── komunikaty na zdjęciu ──
  // Tylko krótkie (prośba właściciela 23.12): objaśnienia są w panelu, a gdy wszystko poszło dobrze, dymka nie ma wcale. W trakcie
  // liczenia dymek mówi, co się liczy (busyText — ze stanu strony), a wiadomość (toast) przykrywa go na chwilę.
  const toastEl = $('toast');
  let toastT = null, note = null, quiet = false; // quiet — liczę odbicie zdjęć (inWorld): bez komunikatów
  const busyText = () => { const C = S.chk; if (S.loading && S.prog) return `Wczytuję model ${S.prog}%`; if (C && C.st === 'run') return 'Sprawdzam…'; return C && C.st === 'load' ? C.n > 1 ? `Liczę ${Math.min(C.i, C.n)} z ${C.n}` : 'Liczę…' : S.loading ? 'Liczę…' : ''; };
  const status = () => { const t = note ? note.text : busyText(); if (toastEl.textContent !== t) toastEl.textContent = t; toastEl.hidden = !t; toastEl.classList.toggle('warn', !!(note && note.warn)); };
  const toast = (text, warn) => { if (quiet) return; clearTimeout(toastT); note = { text, warn }; status(); toastT = setTimeout(() => { note = null; status(); }, warn ? 6000 : 2200); };

  // ── ciężkie liczenie w osobnym wątku (worker.js): sylwetka i dopasowanie buta. Na stronie zatrzymywało wszystko na kilka–kilkanaście
  // sekund. Gdy przeglądarka nie umie uruchomić wątku, to samo liczy się tutaj. Po minucie bez pracy wątek znika i oddaje pamięć. ──
  let wk = null, wkBad = false, wkN = 0, wkT = 0, wkGen = 0; const wkQ = new Map(); // wkGen — który to już wątek (nowy nie pamięta zdjęć poprzedniego)
  // Drugi model (ręka i noga) zajmuje ok. 200 MB pamięci. Gdyby telefon zamknął przez to kartę, przez następny tydzień liczę samym pierwszym:
  // znak „run” zostaje w pamięci strony tylko wtedy, gdy karta zniknęła w trakcie liczenia — zamknięcie i przejście w tło go zdejmują.
  // Ten sam znak zostawia druga karta, która właśnie liczy (24.12.2026: otwarcie drugiej karty wyłączało dokładniejszy model na tydzień i zmieniało werdykt).
  // Żywa karta trzyma blokadę przeglądarki (Web Locks), zamknięta przez telefon — już nie.
  let lite = Date.now() - read('lite', 0) < 7 * 864e5, unlock = null; const LOCK = LS + 'run', died = () => { lite = true; write('lite', Date.now()); write('run', 0); };
  if (read('run', 0)) { if (navigator.locks && navigator.locks.query) navigator.locks.query().then(q => { if (!(q.held || []).some(l => l.name === LOCK)) died(); }).catch(died); else died(); }
  const running = on => {
    if (on && !unlock && navigator.locks) navigator.locks.request(LOCK, { mode: 'shared' }, () => new Promise(ok => { unlock = ok; })).catch(() => {}); else if (!on && unlock) { unlock(); unlock = null; }
    if (!lite && !!read('run', 0) !== on) write('run', on ? 1 : 0);
  };
  addEventListener('pagehide', () => running(false)); document.addEventListener('visibilitychange', () => running(!document.hidden && wkQ.size > 0));
  function wkEnd(err) { if (wk) wk.terminate(); wk = null; running(false); clearTimeout(wkT); const q = [...wkQ.values()]; wkQ.clear(); q.forEach(w => w.no(err || new Error('wątek zamknięty'))); }
  function work(op, data, move) {
    if (wkBad) return Promise.reject(new Error('bez wątku w tle'));
    if (!wk) {
      try { wk = new Worker('js/worker.js' + VER); wkGen++; } catch (e) { wkBad = true; return Promise.reject(e); }
      wk.onerror = e => { e.preventDefault(); wkBad = true; wkEnd(new Error(e.message || 'wątek nie wystartował')); };
      wk.onmessage = e => {
        const m = e.data; if (m.prog != null) { S.prog = Math.round(m.prog * 100); if (S.loading) status(); return; }
        const w = wkQ.get(m.id); if (!w) return; wkQ.delete(m.id); if (!wkQ.size) { running(false); wkT = setTimeout(wkEnd, 60000); } if ('err' in m) w.no(new Error(m.err)); else w.ok(m.ok);
      };
    }
    clearTimeout(wkT);
    return new Promise((ok, no) => { const id = ++wkN; wkQ.set(id, { ok, no }); if (op === 'warm' || op === 'pose') running(true); wk.postMessage({ id, op, data, lite }, move || []); });
  }
  // model zaczyna się wczytywać już przy otwarciu wyboru zdjęć — zanim ktoś je wybierze, zwykle jest gotowy
  const warm = () => { if (!wkBad && !S.poseOk && !(navigator.connection && navigator.connection.saveData)) work('warm').then(() => { S.poseOk = true; }).catch(() => {}); };

  // ── model pozy na stronie — tylko gdy wątek w tle nie działa: ładowany dopiero przy pierwszym zdjęciu (silnik ~14 MB + duży model
  // ~30 MB, potem z pamięci przeglądarki). Duży model (od 21.12.2026): na filmie 5 trzymał stałe długości uda i podudzia we wszystkich
  // chwytach, mały gubił kolano. ──
  let poseP = null;
  const pose = () => poseP || (poseP = (async () => {
    const mp = await import('../vendor/mediapipe/vision_bundle.mjs');
    const base = new URL('vendor/mediapipe/', document.baseURI).href;
    const files = await mp.FilesetResolver.forVisionTasks(base + 'wasm');
    return mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: base + 'pose_landmarker_heavy.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3 });
  })().catch(e => { poseP = null; throw e; }));
  const edgeK = o => 0.25 * 2200 / Math.max(o.w, o.h, 1); // skala krawędzi do dopasowania buta (szarość — dwa razy większa)
  async function detect(ph) {
    try {
      if (ph.fresh && ph.mem === wkGen) { ph.fresh = false; return await work('pose', { id: ph.id }); } // wątek ma to zdjęcie z otwierania
      const bmp = await createImageBitmap(ph.img); return await work('pose', { id: ph.id, bmp }, [bmp]);
    } catch (e) { console.warn('wątek w tle nie zadziałał — liczę na stronie:', e.message); wkBad = true; wkEnd(e); }
    const P = await pose(), pts = im => { const r = P.detect(im); return r.landmarks && r.landmarks[0] ? r.landmarks[0].map(p => ({ x: p.x, y: p.y, v: p.visibility })) : null; };
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = ph.w; c.height = ph.h; x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(ph.img, 0, 0);
    const a = pts(ph.img), z = pts(c); return { lm: window.FITD.bothSides(a, z, ph.w, ph.h), two: window.FITD.looks(a, z), one: !a !== !z }; // średnia ze zdjęcia i jego odbicia — jak w wątku i w analizie filmu
  }
  // z przodu barki są szeroko względem długości tułowia, z boku prawie się pokrywają. Do tego z przodu tułów jest na zdjęciu pionowy
  // (barki nad biodrami), a kolarz widziany z boku jest pochylony — bez tego warunku lekko skośne ujęcie z boku uchodziło za widok z przodu.
  const looksFront = (lm, w, h) => {
    const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * w, (lm[a].y - lm[b].y) * h);
    const torso = Math.hypot(((lm[11].x + lm[12].x) - (lm[23].x + lm[24].x)) * w / 2, ((lm[11].y + lm[12].y) - (lm[23].y + lm[24].y)) * h / 2);
    const lean = Math.abs((lm[11].x + lm[12].x) - (lm[23].x + lm[24].x)) * w / 2;
    return d(11, 12) > 0.55 * torso && d(23, 24) > 0.3 * d(11, 12) && lean < 0.4 * torso;
  };

  // ── zdjęcia ──
  async function toCanvas(file) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { // np. format, którego createImageBitmap nie zna — próba przez <img>
      const url = URL.createObjectURL(file), img = new Image();
      try { img.src = url; await img.decode(); src = img; } finally { URL.revokeObjectURL(url); }
    }
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); // z tego płótna tylko czytam piksele; na ekran idą kopie (photoAt)
    if (src.close) src.close();
    c.size0 = [w0, h0]; return c;
  }
  // zdjęcie z pliku: otwiera, zmniejsza i opisuje je wątek w tle; gdy nie umie (np. HEIC, którego nie zna) — strona
  let phN = 0, dynHand = false, dynWas = null; // dynHand — „w bezruchu”/„z jazdy” wybrane w tej wizycie; dynWas — wybór sprzed rozpoznania klatek z filmu
  const isFrame = (w, h) => ['1920x1080', '2560x1440', '3840x2160'].includes(`${Math.max(w, h)}x${Math.min(w, h)}`);
  async function openPhoto(f) {
    if (!wkBad) try {
      const id = ++phN, q = await work('open', { file: f, id, max: MAX_SIDE }), c = document.createElement('canvas'); c.width = q.bmp.width; c.height = q.bmp.height;
      c.getContext('2d', { willReadFrequently: true }).drawImage(q.bmp, 0, 0); q.bmp.close(); // z tego płótna tylko czytam piksele; na ekran idą kopie (photoAt)
      return Object.assign(newPhoto(c, f.name, URL.createObjectURL(q.thumb)), { id, mem: wkGen, fresh: true, sig: q.sig, E: q.E, G: q.G, lv: [null, q.half], frame: isFrame(...q.size) });
    } catch (e) { console.warn('otwieram na stronie:', e.message); }
    const c = await toCanvas(f); return Object.assign(newPhoto(c, f.name), { frame: isFrame(...c.size0) });
  }
  const thumbOf = img => { const h = 140, c = document.createElement('canvas'); c.height = h; c.width = Math.max(1, Math.round(img.width * h / img.height)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); };
  const newPhoto = (img, name, thumb) => ({ id: ++phN, img, w: img.width, h: img.height, name, kind: 'side', pts: {}, skip: {}, phase: 'auto', lm: null, thumb: thumb || thumbOf(img), busy: false });

  // Zmiana ustawień w trakcie wczytywania zdjęć czeka na jego koniec (redo), żeby dwa przeliczenia nie szły naraz; na końcu zawsze sprawdzenie w lustrze
  let loading = 0, redo = null;
  async function loadThen(fn) { loading++; try { await fn(); } finally { loading--; } if (loading) return; const c = redo; redo = null; await (c == null ? mirrorCheck() : recalc(c)); }
  async function addFiles(list) {
    const isVid = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);
    const files = [...list].filter(f => !isVid(f) && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name)));
    if ([...list].some(isVid)) toast('Tylko zdjęcia, film wyślij Claude’owi', true);
    if (!files.length) return; playEnd();
    for (let i = S.photos.length - 1; i >= 0; i--) if (S.photos[i].demo) forget(S.photos.splice(i, 1)[0]); // przykład znika, gdy przychodzą własne zdjęcia
    S.chk = { st: 'load', i: 1, n: files.length }; status(); // do podwójnego sprawdzenia wyniku nie pokazuję
    fresh = files.length >= 3 && sideGroups(null, () => true, 3).length ? new Set() : null;
    let other = false, again = false, next = null; const added = [], t0 = Date.now(), open = i => { const p = openPhoto(files[i]); p.catch(() => {}); return p; }; hands = 0;
    await loadThen(async () => { for (let i = 0; i < files.length; i++) {
      const p = next || open(i); let ph; if (S.chk && S.chk.st === 'load') { S.chk.i = i + 1; status(); }
      next = i + 1 < files.length ? p.then(() => open(i + 1), () => open(i + 1)) : null; if (next) next.catch(() => {}); // następne otwiera się, gdy na tym szukam sylwetki
      try { ph = await p; }
      catch (e) { toast(/hei[cf]/i.test(files[i].name + files[i].type) ? 'Tu nie otworzę HEIC, zapisz jako JPG' : 'Zły plik, użyj JPG albo PNG', true); continue; }
      frameMode(ph); if (assignCam(ph)) other = true; if (fresh) fresh.add(ph);
      S.photos.push(ph); added.push(ph); if (hands < t0) select(S.photos.length - 1); // gdy ktoś już pracuje na wcześniejszym zdjęciu, nie zabieram mu go sprzed oczu
      await runPose(ph, true);
    } again = !!fresh; fresh = null; });
    // Na końcu pokazuję zdjęcie z pedałem na dole: od niego zależy siodło, a gdy kadry są różne (zdjęcia z ręki), werdykt jest dla oglądanego. Do 24.12.2026
    // zostawało ostatnie wczytane, zwykle z pedałem z tyłu, i strona mówiła „brak pomiaru”, choć dobre zdjęcie leżało obok
    if (hands < t0) { const b = added.find(p => S.photos.includes(p) && p.kind === 'side' && F.sideMetrics(ptsOf(p), cfg, p.phase).phase === 'bottom'); if (b && b !== cur()) select(S.photos.indexOf(b), true); }
    if (other) toast(again ? 'Nowa seria, liczę osobno' : 'Inny kadr, liczę osobno', true); // reszta: ust. 1 i 2 na miniaturach i „Jak poprawiać punkty”
  }
  async function runPose(ph, fresh) {
    ph.busy = true; update();
    S.loading = !S.poseOk; status();
    await new Promise(r => setTimeout(r, 30)); // niech komunikat zdąży się namalować
    try {
      const { lm, two, one } = await detect(ph); S.poseOk = true; S.loading = false;
      if (!S.photos.includes(ph)) return;
      ph.lm = lm; ph.two = two; ph.one = one; // two — punkty z obu spojrzeń modelu osobno, one — sylwetkę znalazło tylko jedno
      if (lm) {
        if (fresh) ph.kind = looksFront(lm, ph.w, ph.h) ? 'front' : 'side';
        Object.assign(ph.pts, F.fromPose(lm, ph.w, ph.h, ph.kind)); const fp = F.fromPose(lm, ph.w, ph.h, ph.kind, true);
        ph.raw = { heel: fp.heel, toe: fp.toe, ankle: fp.ankle, knee: fp.knee, hip: fp.hip, wrist: fp.wrist }; // punkty modelu przed dopasowaniem buta
      }
      autoBike(ph); await ringBBbg(ph); if (!S.photos.includes(ph)) return;
      if (lm) unifyStatic(ph);
      if (lm && S.ringAt[camOf(ph)] && sideGroups(ph, o => o.lm, 3).length) { await shoeGroupBg(ph); if (!S.photos.includes(ph)) return; } // dlaczego bez buta — przy animacji (anim-why)
      finishBike(ph);
      if (!lm) toast('Nie widzę sylwetki, zaznacz punkty', true);
    } catch (e) {
      S.loading = false; console.error(e); toast('Model się nie wczytał, zaznacz punkty', true);
    }
    ph.busy = false;
    if (ph === cur()) S.sel = nextTodo(ph);
    update();
  }
  // ── punkty, których nikt nie ustawił ──
  // Zawsze liczę je od nowa i w tej samej kolejności: ciało z modelu pozy, suport i oś pedału z propozycji albo z tarczy, wspólne biodro i nadgarstek,
  // but (albo sama korba), noga, na końcu siodło i kierownica. Wynik zależy więc tylko od zdjęć i ręcznych poprawek, a nie od kolejności wczytania i
  // kliknięć (audyt 23.12: ten sam komplet dawał wysokość siodła 709 albo 743 mm). guess — propozycja z jednego zdjęcia, typ — ta sama typowa
  // geometria, ale już wspólna dla zdjęć z jednego miejsca.
  const prop = p => !!p && !!(p.guess || p.typ), poseOf = o => o.lm ? F.fromPose(o.lm, o.w, o.h, o.kind) : {};
  const bodyOf = o => { const P = Object.assign({}, o.pts), M = poseOf(o); for (const k in M) if (P[k] && P[k].auto) P[k] = M[k]; return P; }; // ciało: poprawki ręczne, reszta prosto z modelu pozy
  const rewind = o => { const M = poseOf(o); for (const k in M) if (o.pts[k] && o.pts[k].auto) o.pts[k] = M[k]; };
  function autoBike(ph) { // suport i oś pedału z sylwetki, dopóki nie ma nic lepszego
    if (ph.kind !== 'side' || ph.demo) return;
    const K = {}, ids = ['bb', 'pedal'].filter(id => { const p = ph.pts[id]; if (p && !p.guess) K[id] = p; return p ? p.guess : !ph.skip[id]; }); if (!ids.length) return;
    const G = F.guessBike(bodyOf(ph), cfg, ph.phase, K); for (const id of ids) if (G[id]) ph.pts[id] = G[id];
  }
  function pedalUnderFoot(o) { // oś pedału z propozycji idzie za stopą (także poprawioną ręcznie), po okręgu korby
    const p = o.pts.pedal, b = o.pts.bb; if (!p || !b || !p.auto || !(p.typ || p.ring)) return;
    const q = F.guessBike(bodyOf(o), cfg, o.phase, { bb: b }).pedal, r = b.cr > 5 ? b.cr : F.dist(b, p), d = q ? F.dist(b, q) : 0; if (!(d > 1 && r > 5)) return;
    Object.assign(p, { x: b.x + (q.x - b.x) * r / d, y: b.y + (q.y - b.y) * r / d }); if (o.own) o.own.pedal = { x: q.x, y: q.y };
  }
  const finishBike = (now, lock) => { unifyCrank(now, lock); legGroups(now); placeBike(now); }; // lock — długość korby bez zmian
  // Po zmianie punktu (także cofniętej): wszystko, co od niego zależy, na zdjęciach z tego samego miejsca
  function follow(ph, id) {
    if (ph.kind !== 'side' || ph.demo) return;
    if (shoeOf(ph)) shoeRefit(ph, id); else { for (const g of sideGroups(ph, () => true)) for (const o of g) { rewind(o); autoBike(o); pedalUnderFoot(o); } unifyStatic(ph); }
    finishBike(ph, true);
  }
  // Mostek z obrazu (detect.js): propozycja z sylwetki chybia zwykle o 1–3 cm, najczęściej za nisko. Szukam górnej krawędzi
  // mostka w okolicy propozycji, oś mostka kładę w połowie jego grubości, oś sterów — za tylnym końcem. Gdy krawędzi nie widać (ciemny
  // mostek na ciemnym tle) — zostaje propozycja.
  function stemSnap(ph, { stemBase: a, bar: b }) { // → { stemBase, bar, stem: true } albo null
    if (!window.FITD || !window.FITD.stem || !a || !b || !(a.pxmm > 0)) return null;
    const pad = 100 * a.pxmm, x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad)), y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
    const x1 = Math.min(ph.w, Math.ceil(Math.max(a.x, b.x) + pad)), y1 = Math.min(ph.h, Math.ceil(Math.max(a.y, b.y) + pad));
    if (x1 - x0 < 20 || y1 - y0 < 20) return null;
    let r = null;
    try { r = window.FITD.stem(ph.img.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0), { a: { x: a.x - x0, y: a.y - y0 }, b: { x: b.x - x0, y: b.y - y0 }, pxmm: a.pxmm }); } catch (e) { console.error(e); return null; }
    if (!r || !(r.conf >= window.FITD.STEM_CONF)) return null;
    const A = { x: r.a.x + x0, y: r.a.y + y0 }, B = { x: r.b.x + x0, y: r.b.y + y0 };
    if (F.dist(A, a) > 60 * a.pxmm || F.dist(B, b) > 60 * a.pxmm) return null;
    return { stemBase: A, bar: B, stem: true };
  }
  // Suport ze środka tarczy albo osłony tarczy (detect.js) zamiast z typowej geometrii czy spod stopy — te chybiają o kilka
  // centymetrów. Przy co najmniej trzech zdjęciach z boku o tych samych wymiarach (statyw) szukam na medianie zdjęć, na której
  // nóg już nie ma; przy jednym–dwóch — na każdym zdjęciu osobno i z porównaniem obu wyników. Poprawiam tylko suport, który jest
  // jeszcze propozycją (także wcześniejszy z tarczy); przesuniętego albo zatwierdzonego nie ruszam.
  const ringTodo = g => g.filter(o => o.pts.bb && o.pts.bb.auto && (prop(o.pts.bb) || o.pts.bb.ring) && o.pts.pedal);
  function ringPlan(ph) {
    if (!window.FITD || !window.FITD.chainring || ph.kind !== 'side' || ph.demo) return null;
    const [group] = sideGroups(ph, () => true); if (!group) return null;
    if (!group.some(o => o.pts.bb && o.pts.bb.auto)) return null;
    const Q = group.map(o => F.guessBike(bodyOf(o), cfg, o.phase, {})).filter(q => q.bb && q.pedal); if (!Q.length) return null; // zawsze z sylwetek, a nie z tarczy znalezionej na mniejszej liczbie zdjęć: wynik nie zależy wtedy od kolejności wczytania
    const hx = median(Q.map(q => q.bb.x)), hy = median(Q.map(q => q.bb.y)), r = median(Q.map(q => F.dist(q.bb, q.pedal)));
    if (!(r > 6)) return null;
    const R = 2.2 * r, x0 = Math.max(0, Math.floor(hx - R)), y0 = Math.max(0, Math.floor(hy - R));
    const cw = Math.min(ph.w, Math.ceil(hx + R)) - x0, chh = Math.min(ph.h, Math.ceil(hy + R)) - y0;
    if (cw < 10 || chh < 10) return null;
    const crop = o => o.img.getContext('2d').getImageData(x0, y0, cw, chh), hint = { x: hx - x0, y: hy - y0, r };
    return { group, x0, y0, q: { crops: group.map(crop), hint } };
  }
  async function ringBBbg(ph) {
    const p = ringPlan(ph); if (!p) return; let f = null;
    try { if (wkBad) throw 0; f = await work('ring', p.q); } catch (e) { try { f = window.FITD.ringOf(p.q.crops, p.q.hint); } catch (z) { console.error(z); } }
    ringDone(p, f);
  }
  function ringDone({ group, x0, y0 }, f) { if (f) S.ringAt[camOf(group[0])] = { x: f.x + x0, y: f.y + y0, r: f.r }; ringApply(group); } // środek osłony tarczy — także podpowiedź dla dopasowania buta
  // Suport ze środka tarczy na wszystkich zdjęciach grupy. Oś pedału spod stopy wypada za blisko pięty, raz bliżej, raz dalej od suportu (zależnie od
  // położenia korby), a odległość suport–pedał to skala zdjęcia. Pedał stawiam więc na okręgu wokół suportu, w kierunku stopy. Promień: korba w
  // skali typowej nogi, mediana ze zdjęć (odległość suport–stopa z jednego ujęcia myli się nawet o 25%).
  function ringApply(group) {
    const at = S.ringAt[camOf(group[0])], todo = at ? ringTodo(group) : [], bb = at && { x: at.x, y: at.y, auto: true, ring: true, typ: true, rr: at.r }, L = []; // typ: dopóki nie potwierdzi go but z trzech zdjęć albo człowiek, to propozycja (24.12.2026: okrąg 11 cm od suportu dał „siodło 10 mm w dół” ze znaczkiem „sprawdzone”)
    for (const o of todo) { const P = bodyOf(o); o.pts.bb = Object.assign({}, bb); if (P.hip && P.knee && P.ankle && cfg.crank && o.pts.pedal.auto) L.push({ o, P, c: (F.dist(P.hip, P.knee) + F.dist(P.knee, P.ankle)) / F.legMm(cfg) * cfg.crank }); }
    const c = L.length ? median(L.map(z => z.c)) : 0; for (const { o, P } of L) { const q = c && F.pedalAt(P, bb, c); if (q) o.pts.pedal = { x: q.x, y: q.y, auto: true, ring: true, typ: true }; }
  }
  // ── ten sam but na 3+ zdjęciach z boku (shoe.js): kostka, pięta, palce i oś pedału z jednego sztywnego kształtu buta,
  // suport ze środka okręgu osi pedału (płaszczyzna pedału, ok. 2,5 cm niżej niż środek osłony tarczy — perspektywa),
  // kolano z długości uda i podudzia. Punkty przesunięte ręcznie zostają; ich położenie wchodzi do dopasowania. ──
  const PH_DEG = { top: 0, front: 90, bottom: 180, back: 270 }, turnDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180); // turnDiff — różnica kątów korby, 0–180°
  const FOOT_K = ['ankle', 'heel', 'toe'], SHOE_K = FOOT_K.concat('pedal');
  const shoeSrc = (o, k) => o.pts[k] && !o.pts[k].auto ? o.pts[k] : o.raw[k];
  const legOf = o => o.raw && o.raw.hip && o.raw.knee && o.raw.ankle ? F.dist(o.raw.hip, o.raw.knee) + F.dist(o.raw.knee, o.raw.ankle) : 0; // noga z modelu pozy (px)
  // wymiary zdjęcia i długość korby, jaka wychodzi z długości nogi — dopasowanie buta trzyma się jej z grubsza (±6%)
  const sizeOf = g => { const l = median(g.map(legOf).filter(v => v > 0)), k = g.every(o => o.raw && o.raw.ankle && o.raw.ankle.rt) ? 0.945 : 1; return { w: g[0].w, h: g[0].h, r: l > 0 && cfg.crank ? l / (k * F.legMm(cfg)) * cfg.crank : 0 }; }; // k: noga z drugiego modelu pozy (limbs.js) sięga kostki bocznej, z pierwszego — pięty
  const bbOf = (g, ring) => ({ x: g[0].w / 2 + 1.035 * (ring.x - g[0].w / 2), y: g[0].h / 2 + 1.035 * (ring.y - g[0].h / 2) }); // suport w płaszczyźnie pedału
  const edgesOf = o => { if (!o.E) { const id = o.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, o.w, o.h); o.E = FITS.edges(id, edgeK(o)); o.G = FITS.gray(id, 2 * edgeK(o)); } return o; };
  function shoeShots(g, ring, facing) {
    // Położenie korby: oś pedału pod przodem buta (F.sole) wokół suportu. Nie z propozycji osi pedału — ta bywa zgadnięta z sylwetki
    // daleko od stopy (zależnie od kolejności wczytania zdjęć). Suport w płaszczyźnie pedału jest o 3–4% dalej od środka kadru niż osłona
    // tarczy (perspektywa, jak w shoe.js). Bez zaokrąglania do pełnej godziny: klatki z jazdy „na dole” są przy 5:30–6:10, a pełna
    // godzina przyciągała je do 6:00 (22.12.2026: 184° zamiast 165°).
    const bb0 = bbOf(g, ring);
    const soleOf = o => {
      const m = k => o.pts[k] && !o.pts[k].auto ? o.pts[k] : null, s = F.sole(shoeSrc(o, 'ankle'), o.raw.heel, o.raw.toe, legOf(o)), h = m('heel') || (s && s.heel), t = m('toe') || (s && s.toe);
      return h && t ? { heel: h, toe: t, axle: m('heel') || m('toe') || !s ? { x: h.x + 0.7 * (t.x - h.x), y: h.y + 0.7 * (t.y - h.y) } : s.axle } : null; // punkty poprawione ręcznie leżą już na podeszwie
    };
    // Oś pedału przesunięta ręcznie zmienia tylko godzinę korby na swoim zdjęciu (długość korby jest zablokowana, crankLock), więc do dopasowania
    // nie wchodzi: do 23.12 wchodziła dopiero przy następnej poprawce innego punktu i suport skakał o centymetr zależnie od kolejności poprawek.
    const nomOf = (o, s) => {
      if (PH_DEG[o.phase] != null) return PH_DEG[o.phase];
      const p = s ? s.axle : shoeSrc(o, 'toe');
      return (Math.atan2(facing * (p.x - bb0.x), -(p.y - bb0.y)) * 180 / Math.PI + 360) % 360;
    };
    return g.map(o => {
      if (!o.of || o.mem !== wkGen || !wk) edgesOf(o); // krawędzie odbicia ma wątek w tle (worker.js: edgesFor)
      const man = {}, s = soleOf(o); for (const k of FOOT_K) man[k] = !!(o.pts[k] && !o.pts[k].auto);
      const sure = ['heel', 'toe'].every(k => man[k] || (o.raw[k] && o.raw[k].rt)); // stopa z drugiego modelu albo postawiona ręcznie
      return { id: o.id, mem: o.mem, sure, free: PH_DEG[o.phase] == null, E: o.E, G: o.G, P: { heel: shoeSrc(o, 'heel'), toe: shoeSrc(o, 'toe'), ankle: shoeSrc(o, 'ankle'), pedal: s && s.axle }, S: s, man, nom: nomOf(o, s) };
    });
  }
  // kolano z długości uda i podudzia przy danym biodrze i kostce — z dwóch rozwiązań to bliższe kolanu z modelu pozy (K0)
  const kneeIK = (H, A, a, b, K0) => {
    const d0 = F.dist(H, A) || 1e-6, d = Math.min(Math.max(d0, Math.abs(a - b) + 1e-6), a + b - 1e-6), x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
    const u = { x: (A.x - H.x) / d0, y: (A.y - H.y) / d0 }, m = { x: H.x + x * u.x, y: H.y + x * u.y };
    const c1 = { x: m.x - hh * u.y, y: m.y + hh * u.x }, c2 = { x: m.x + hh * u.y, y: m.y - hh * u.x };
    return F.dist(c1, K0) < F.dist(c2, K0) ? c1 : c2;
  };
  // Długości uda i podudzia — jak w analizie filmu (knee_ik w shoe.py skilla): z kolana z modelu pozy na zdjęciu z najbardziej
  // wyprostowaną nogą (największa odległość biodro–kostka; przy 5 i więcej zdjęciach mediana z ćwiartki najdłuższych), bo tam model
  // widzi kolano najpewniej. Przy zgiętej nodze stawia je na rzepce, przed stawem — udo i podudzie wychodzą dłuższe, a wspólne
  // dopasowanie do kolan ze wszystkich zdjęć (do 22.12) wydłużało nogę o kilka procent: na klatce z jazdy przy 6:00 kolano 52°
  // zamiast 38°, które widać na zdjęciu i które daje model pozy. Na zdjęciu, z którego są długości, kolano to kolano z modelu, więc
  // przy prawie prostej nodze nie zacina się na 0° (mediana ze wszystkich zdjęć była o 1,5% za krótka). Kolano postawione ręcznie
  // ma pierwszeństwo: długości z niego. list: zdjęcia z biodrem, kolanem i kostką. Zwraca { L1, L2, warn, from }.
  function legFit(list, kneeOf) {
    const man = list.filter(o => o.pts.knee && !o.pts.knee.auto), ha = o => F.dist(o.pts.hip, o.pts.ankle);
    let src = man;
    if (!man.length) {
      const d = list.map(ha).sort((a, b) => a - b), i = 0.75 * (d.length - 1), lo = Math.floor(i), p75 = d[lo] + (d[Math.min(lo + 1, d.length - 1)] - d[lo]) * (i - lo);
      src = list.filter(o => ha(o) >= p75 - 1e-6);
    }
    const K = o => man.includes(o) ? o.pts.knee : kneeOf(o);
    let L1 = median(src.map(o => F.dist(o.pts.hip, K(o)))), L2 = median(src.map(o => F.dist(K(o), o.pts.ankle))), warn = null;
    // noga musi sięgnąć kostki na każdym zdjęciu; po poprawce kolana nie może być przy tym całkiem prosta (co najmniej ~10°)
    const rest = list.filter(o => !man.includes(o)), dmax = Math.max(0, ...rest.map(ha));
    const reach = Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos((man.length ? 10 : 2) / 57.2958));
    if (dmax > reach) {
      const k = dmax / reach; L1 *= k; L2 *= k;
      if (man.length) warn = `Po poprawce kolana noga ledwo sięga pedału na innym zdjęciu (brakuje ${Math.round((k - 1) * 100)}% długości) — wydłużyłem ją do zgięcia 10°. Sprawdź biodro i kostkę albo postaw kolano także na zdjęciu z pedałem na dole.`;
    }
    return { L1, L2, warn, from: src };
  }
  // Kolano z długości tam, gdzie noga jest zgięta. Przy prawie prostej nodze (pedał na dole) kąt z długości jest bardzo czuły: 1,5% długości
  // to 0° albo 10° — tam lepiej widać zgięcie wprost, z odejścia kolana od linii biodro–kostka, więc biorę kolano z modelu pozy (płynnie:
  // z długości od 40°, z modelu poniżej 20°). g: { pts, raw } — zdjęcia albo jedno ze spojrzeń modelu na nie (lookCheck).
  function kneeFix(g) {
    const okK = g.filter(o => o.pts.hip && shoeSrc(o, 'knee') && o.pts.ankle); if (okK.length < 3) return { L1: null, L2: null, warn: null };
    const lf = legFit(okK, o => shoeSrc(o, 'knee'));
    const flexAt = (H, K, A) => { const a1 = Math.atan2(H.y - K.y, H.x - K.x), a2 = Math.atan2(A.y - K.y, A.x - K.x); let d = Math.abs(a1 - a2) * 180 / Math.PI; if (d > 180) d = 360 - d; return 180 - d; };
    for (const o of okK) {
      if (o.pts.knee && !o.pts.knee.auto) continue;
      if (F.dist(o.pts.hip, o.pts.ankle) < 1) continue;
      const K0 = o.raw.knee || o.pts.knee, Ki = kneeIK(o.pts.hip, o.pts.ankle, lf.L1, lf.L2, K0), w = Math.min(1, Math.max(0, (flexAt(o.pts.hip, Ki, o.pts.ankle) - 20) / 20));
      o.pts.knee = Object.assign({ x: w * Ki.x + (1 - w) * K0.x, y: w * Ki.y + (1 - w) * K0.y }, { auto: true, ik: w > 0.5 });
    }
    return lf;
  }
  // Noga z drugiego modelu pozy (limbs.js): kolano tam, gdzie je widać, a biodro z toru kolana — jedno dla wszystkich zdjęć, bo zawodnik
  // siedzi w tym samym miejscu siodła. g: { pts, raw } — zdjęcia albo jedno ze spojrzeń modelu (lookCheck), degs — położenia korby.
  // Punkty postawione ręcznie mają pierwszeństwo. Zwraca { L1, L2, warn, hip(deg) } albo null (wtedy po staremu: kneeFix).
  function legSolve(g, degs) {
    if (g.length < 2 || !window.FITP || !g.every((o, j) => o.raw && o.raw.knee && o.raw.knee.rt && o.raw.hip && o.pts.hip && o.pts.ankle && degs[j] === +degs[j])) return null;
    const K = g.map(o => o.pts.knee && !o.pts.knee.auto ? o.pts.knee : o.raw.knee), L2 = median(g.map((o, j) => F.dist(K[j], o.pts.ankle))), own = o => !o.pts.hip.auto && !o.pts.hip.shared, man = g.find(own) || g.find(o => !o.pts.hip.auto);
    const mean = (k, q) => g.reduce((s, o) => s + o.raw[k][q], 0) / g.length, sol = FITP.hipFromKnee(K, degs, { x: mean('hip', 'x'), y: mean('hip', 'y') }, L2); if (!sol) return null;
    g.forEach((o, j) => {
      if (!man || (cfg.dynamic === true && o.pts.hip.auto)) { const h = cfg.dynamic === true ? sol.at(degs[j]) : sol; o.pts.hip = Object.assign({}, o.pts.hip, { x: h.x, y: h.y, auto: true, arc: true }); delete o.pts.hip.guess; }
      if (!o.pts.knee || o.pts.knee.auto) o.pts.knee = { x: K[j].x, y: K[j].y, auto: true, rt: true };
    });
    return { L1: man ? median(g.map((o, j) => F.dist(K[j], o.pts.hip))) : sol.thigh, L2, warn: null, sol };
  }
  // But z dopasowania mówi, jak stoi i obraca się stopa, a drugi model pozy (limbs.js) — gdzie na tym bucie są pięta, czubek i kostka:
  // kształt R.shoe dostaje medianę z jego punktów na wszystkich zdjęciach (z samej sylwetki czubek wypadał 2–3 cm nad podeszwą, a kostka
  // 2 cm za bardzo z tyłu). Kostka na zdjęciu — wprost z modelu.
  // Obrót buta — z dopasowania; gdy odbiega od linii pięta–palce z modelu o ponad 8–12°, to pomyłka dopasowania i biorę obrót z modelu
  // (22.12: na zdjęciu z korbą z tyłu but obrócony o 10°, pięta 5 cm obok). Z korbą z tyłu, gdzie stopa idzie mocno palcami w dół, sam model
  // przesadza o 4–5° (36 klatek z trzech filmów) — tyle odejmuję, zanim porównam.
  function footTurn(d, degs) { // d — obrót z modelu minus z dopasowania (palce w dół +) na każdym zdjęciu → o ile obrócić but
    const e = d.map((v, j) => v - 4.5 * Math.max(0, -Math.sin(degs[j] * Math.PI / 180))), mid = median(e);
    return e.map(v => (v - mid) * Math.min(1, Math.max(0, (Math.abs(v - mid) - 8) / 4)));
  }
  function shoeShape(g, R, facing) {
    if (!g.every(o => o.raw && o.raw.ankle && o.raw.ankle.rt && o.raw.heel && o.raw.toe)) return;
    const rot = (v, d) => { const c = Math.cos(d * Math.PI / 180), q = Math.sin(d * Math.PI / 180); return { x: v.x * c - v.y * q, y: v.x * q + v.y * c }; }, vec = (a, b) => ({ x: b.x - a.x, y: b.y - a.y }), sum = (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), dirOf = v => Math.atan2(v.y, v.x) * 180 / Math.PI;
    const S3 = g.map(o => F.sole(o.raw.ankle, o.raw.heel, o.raw.toe, legOf(o))); if (S3.some(q => !q)) return;
    const turn = S3.map((q, j) => ((dirOf(vec(q.heel, q.toe)) - dirOf(vec(R.per[j].heel, R.per[j].toe)) + 540) % 360) - 180);
    footTurn(turn.map(d => facing * d), R.per.map(q => q.deg)).forEach((d, j) => { R.per[j].footRot += facing * d; R.per[j].turned = facing * d; }); // facing −1: palce w dół mają przeciwny znak
    for (const k of ['ankle', 'heel', 'toe']) {
      const off = g.map((o, j) => rot(vec(R.per[j].pedal, k === 'ankle' ? o.raw.ankle : S3[j][k]), -R.per[j].footRot)), m = { x: median(off.map(v => v.x)), y: median(off.map(v => v.y)) };
      R.shoe[k] = sum(R.shoe.axle, m); R.per.forEach((q, j) => { q[k] = k === 'ankle' ? { x: g[j].raw.ankle.x, y: g[j].raw.ankle.y } : sum(q.pedal, rot(m, q.footRot)); });
    }
  }
  // wynik dopasowania na zdjęcia: punkty buta (tylko te nieprzesunięte ręcznie), suport, kolano i biodro, animacja
  function shoeApply(g, R, facing, ring) {
    shoeShape(g, R, facing);
    const put = (o, k, p, extra) => { if (o.pts[k] && !o.pts[k].auto) return; o.pts[k] = Object.assign({ x: p.x, y: p.y, auto: true, shoe: true }, extra || {}); delete o.skip[k]; };
    const man = g.map(o => o.pts.bb).find(b => b && !b.auto), B = man ? { x: man.x, y: man.y } : R.bb, cr = man && man.cr > 5 ? man.cr : R.r;
    g.forEach((o, j) => {
      // Kostka: z sylwetki buta, gdy but dał się odciąć od tła. Z dopasowania po krawędziach (klatki z jazdy: rozmycie, druga stopa w tym
      // samym miejscu) wychodzi gorzej niż wprost z modelu pozy — na 72 klatkach filmu 7 błąd 14 zamiast 11 px, przy 6:00 10 zamiast 5 px.
      for (const k of SHOE_K) put(o, k, k === 'ankle' && o.raw.ankle && (o.raw.ankle.rt || !R.sil) ? o.raw.ankle : R.per[j][k]);
      if (!o.pts.bb || (o.pts.bb.auto && !o.pts.bb.ped)) put(o, 'bb', B, { fit: true, rr: cr, cr });
      else if (!(o.pts.bb.cr > 5)) o.pts.bb = Object.assign({}, o.pts.bb, { cr }); // suport ręczny: długość korby i tak zablokowana
      if (o.pts.pedal && o.pts.pedal.auto && o.pts.bb.cr > 5) Object.assign(o.pts.pedal, crankLock(o, o.pts.pedal)); // oś dokładnie na okręgu korby
    });
    const lf = legSolve(g, R.per.map(q => q.deg)) || kneeFix(g), L1 = lf.L1, L2 = lf.L2; S.shoeWarn = lf.warn;
    // biodro w obrocie: z każdego zdjęcia, interpolowane po kącie korby (przy średniej noga przy 6:00 potrafiła się wyprostować)
    const hj = g.map((o, j) => [o.pts.hip, R.per[j].deg]).filter(q => q[0]);
    let hip = lf.sol && g.every(o => o.pts.hip.arc) ? lf.sol.at : null; // biodro z toru kolana ma już kołysanie w obrocie
    if (!hip && hj.length === g.length) { const fx = FITS.periodic(hj.map(q => q[1]), hj.map(q => q[0].x)), fy = FITS.periodic(hj.map(q => q[1]), hj.map(q => q[0].y)); hip = deg => ({ x: fx(deg), y: fy(deg) }); }
    S.shoes[camOf(g[0])] = { R, photos: g, facing, L1, L2, hip, ring };
  }
  // but z sylwetki (FITS.silFit, jak shoe.py w analizie filmu): wycinek wokół stopy ze wszystkich zdjęć, podpowiedź — środek stopy
  // z modelu pozy (albo z punktów poprawionych ręcznie), długość podudzia — mediana z modelu
  function silInput(g, ring, facing) { // dane do FITS.silFit
    if (!FITS.silFit) return null;
    const shots = shoeShots(g, ring, facing), F3 = o => ({ a: shoeSrc(o, 'ankle'), h: shoeSrc(o, 'heel'), t: shoeSrc(o, 'toe'), k: (o.raw && o.raw.knee) || o.pts.knee });
    const P = g.map(F3); if (P.some(q => !q.a || !q.h || !q.t)) return null;
    const shank = median(P.filter(q => q.k).map(q => F.dist(q.k, q.a)));
    const hints = P.map(q => ({ x: (q.a.x + q.h.x + q.t.x) / 3, y: (q.a.y + q.h.y + q.t.y) / 3 + 0.05 * shank }));
    const pad = 0.95 * shank, xs = hints.map(p => p.x).concat([ring.x]), ys = hints.map(p => p.y).concat([ring.y]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)), y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
    const x1 = Math.min(g[0].w, Math.ceil(Math.max(...xs) + pad)), y1 = Math.min(g[0].h, Math.ceil(Math.max(...ys) + pad));
    if (x1 - x0 < 20 || y1 - y0 < 20) return null;
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const crops = g.map(o => o.img.getContext('2d', { willReadFrequently: true }).getImageData(box.x, box.y, box.w, box.h));
    return { crops, box, hints, shank, facing, ring, size: sizeOf(g), shots };
  }
  // Dopasowanie rozsądne: suport blisko osłony tarczy, korba w skali nogi i w różnych położeniach, wszystko układa się w jeden okrąg.
  // Do 22.12 korbę porównywałem z odległością osłona–kostka: przy zdjęciach z pedałem z przodu, na dole i u góry (zalecany komplet)
  // wychodzi ona o jedną trzecią za mała, bo kostka jest za pedałem — dobre dopasowania odpadały, a z nimi animacja (7 z 10 zestawów klatek filmu 7).
  // Z drugim modelem jest jeszcze jeden świadek: stopa z niego myli się w kącie korby o 1–3°, a z korbą z tyłu (palce mocno w dół) do 12°. Na 47
  // zestawach dobre dopasowania nie odchodziły od niej poza tyłem o więcej niż 4°; na ciemnych, zaszumionych zdjęciach szablon układał się w okrąg o 10%
  // za duży, korba stała 6–12° obok, a kolano nad pedałem 36 mm obok — i w odbiciu tak samo, więc podwójne sprawdzenie tego nie widziało (23.12).
  function shoeSane(R, ring, g, shots) {
    const away = shots && shots.every(s => s.sure && s.free) && R.per.some((q, j) => shots[j].nom != null && Math.sin(q.deg * Math.PI / 180) > -0.5 && turnDiff(q.deg, shots[j].nom) > 7);
    if (away) { console.warn('dopasowanie buta odrzucone: korba nie tam, gdzie stopa z modelu', { deg: R.per.map(q => q.deg), nom: shots.map(s => s.nom), cost: R.cost }); return false; }
    const r0 = sizeOf(g).r, spread = Math.max(...R.per.map(q => q.deg)) - Math.min(...R.per.map(q => q.deg));
    // suport z okręgu osi pedału musi leżeć przy środku tarczy (po poprawce na perspektywę): dobre dopasowania do 8% korby, złe 15–40%
    const bb0 = bbOf(g, ring), ok = F.dist(R.bb, bb0) < 0.15 * R.r && (!(r0 > 0) || (R.r > 0.75 * r0 && R.r < 1.3 * r0)) && spread > 60 && !(R.cost > 12);
    if (!ok) console.warn('dopasowanie buta odrzucone', { bb: R.bb, r: R.r, r0, spread, cost: R.cost });
    return ok;
  }
  // Trzy kroki: shoePlan zbiera dane dla każdego ustawienia aparatu i oddaje ciężkie liczenie (yield) temu, kto go prowadzi — na stronie
  // (shoeGroup) albo w osobnym wątku (shoeGroupBg); shoeDone wpisuje wyniki na zdjęcia. now — zdjęcie właśnie wczytywane (jeszcze „busy”)
  function* shoePlan(now) {
    const res = [], whys = {}, all = sideGroups(now, o => o.lm && o.raw, 3);
    for (const g of all) { // gdy but nie pasuje na wszystkich zdjęciach, próbuję bez ostatnio dodanego — jedno złe zdjęcie nie zabiera wtedy dopasowania i animacji
      const c = camOf(g[0]), old = now ? S.shoes[c] : null;
      for (let n = g.length; n >= 3; n--) {
        const sub = g.slice(0, n), same = old && old.photos.length === n && sub.every(o => old.photos.includes(o));
        // Przesunięcia i obroty buta (old.R.tf) są w kolejności old.photos (od najwyższej kostki), a nie wczytania. Do 24.12.2026 szły tu zdjęcia w kolejności
        // wczytania: gdy czwarte zdjęcie nie pasowało, trzy dobre dostawały cudze położenia (korba 35 px zamiast 69, koszt 78) i nikt tego nie sprawdzał.
        let q = null; if (same) { const p = old.photos, SH = shoeShots(p, old.ring, old.facing), R = FITS.refit(old.R, SH, old.ring, sizeOf(p), old.facing); if (shoeSane(R, old.ring, p, SH)) q = { g: p, R, facing: old.facing, ring: old.ring }; }
        q = q || (yield* shoeFit(sub, t => { whys[c] = whys[c] || t; }));
        if (q) { res.push(q); break; }
      }
    }
    return { all, res, whys };
  }
  function* shoeFit(g, why) { // → { g, R, facing, ring } albo null
    g = g.slice().sort((a, b) => a.raw.ankle && b.raw.ankle ? a.raw.ankle.y - b.raw.ankle.y : 0); // kolejność wczytania nie zmienia wyniku
    if (!g.every(o => ['heel', 'toe', 'ankle'].every(k => shoeSrc(o, k)))) { why('model pozy nie znalazł stopy na każdym zdjęciu'); return null; }
    const rb = S.ringAt[camOf(g[0])]; if (!rb) { why('nie znalazłem osłony tarczy (środka korby)'); return null; }
    // kierunek jazdy: dłonie przed biodrem na wszystkich zdjęciach (pięta i palce z modelu bywają odwrócone, np. przy 12:00)
    const fs = g.map(o => o.pts.wrist && o.pts.hip ? Math.sign(o.pts.wrist.x - o.pts.hip.x) : Math.sign(shoeSrc(o, 'toe').x - shoeSrc(o, 'heel').x));
    const facing = fs.reduce((a, b) => a + b, 0) < 0 ? -1 : 1;
    // osłona tarczy musi być tam, gdzie suport może być: pod biodrem i trochę przed nim (rura podsiodłowa ok. 73°), niżej
    // o ok. 0,9 długości nogi. Wykryta dalej to pomyłka — np. koło zamachowe trenażera, gdy pierwsze zdjęcie było przy 12:00
    // i propozycja suportu wypadła źle; wtedy szukam osłony jeszcze raz wokół tego miejsca, a bez niej nie dopasowuję buta.
    let ring = { x: rb.x, y: rb.y };
    const lg = g.filter(o => o.pts.hip && o.pts.knee && shoeSrc(o, 'ankle'));
    if (lg.length) {
      const L = lg.reduce((a, o) => a + F.dist(o.pts.hip, o.pts.knee) + F.dist(o.pts.knee, shoeSrc(o, 'ankle')), 0) / lg.length, rc = 0.21 * L;
      const hx = lg.reduce((a, o) => a + o.pts.hip.x, 0) / lg.length, hy = lg.reduce((a, o) => a + o.pts.hip.y, 0) / lg.length;
      const E = { x: hx + facing * 0.27 * L, y: hy + 0.88 * L }; // spodziewany suport
      const bad = r_ => !r_ || F.dist(r_, E) > 1.1 * rc || facing * (r_.x - hx) < 0;
      if (bad(ring)) {
        let found = null;
        try {
          const R2 = 2.6 * rc, x0 = Math.max(0, Math.floor(E.x - R2)), y0 = Math.max(0, Math.floor(E.y - R2));
          const cw = Math.min(g[0].w, Math.ceil(E.x + R2)) - x0, chh = Math.min(g[0].h, Math.ceil(E.y + R2)) - y0;
          const q = window.FITD && window.FITD.chainring && cw > 10 && chh > 10 ? window.FITD.chainring(g.map(o => o.img.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, cw, chh)), { x: E.x - x0, y: E.y - y0, r: rc }) : null;
          if (q && q.score >= 0.6) found = { x: q.x + x0, y: q.y + y0 };
        } catch (e) { console.error(e); }
        if (bad(found)) { console.warn('osłony tarczy nie znalazłam tam, gdzie może być suport', { ring, found, E }); why('osłona tarczy nie leży tam, gdzie może być suport'); return null; }
        ring = found; S.ringAt[camOf(g[0])] = ring; ringApply(g);
      }
    }
    // najpierw jak w analizie filmu: sylwetka buta na tle z mediany zdjęć; gdy nie wyjdzie — szablon z krawędzi
    let R = null;
    const SH = shoeShots(g, ring, facing);
    { const inp = silInput(g, ring, facing), q = inp && (yield ['sil', inp]); if (q && q.per) R = q; }
    if (R && !shoeSane(R, ring, g, SH)) R = null;
    // Sylwetka, która słabo układa się w okrąg (koszt ponad 3), bywa obrócona o 20–30°, bo zlewa się z drugą stopą: liczę wtedy też
    // szablon z krawędzi i biorę to, co pasuje lepiej (klatki filmu 7: 197° zamiast 170° z sylwetki, 178° z krawędzi; statyw: na odwrót)
    if (!R || R.cost > 3) {
      const Q = yield ['fit', { shots: SH, ring, size: sizeOf(g), facing }];
      if (!R && !Q) { why('nie znalazłem tego samego buta na wszystkich zdjęciach'); return null; }
      if (Q && (!R || Q.cost < R.cost) && shoeSane(Q, ring, g, SH)) R = Q;
      if (!R) { why('oś pedału nie układa się w okrąg korby wokół osłony tarczy'); return null; }
    }
    return { g, R, facing, ring };
  }
  function shoeDone({ all, res, whys }, now) {
    if (!now) { S.shoes = {}; S.shoeWhyAt = {}; S.anims = {}; }
    for (const g of all) {
      const c = camOf(g[0]), q = res.find(z => camOf(z.g[0]) === c); delete S.anims[c]; delete S.shoes[c]; delete S.shoeWhyAt[c]; if (whys[c]) S.shoeWhyAt[c] = whys[c]; if (!q) continue;
      shoeApply(q.g, q.R, q.facing, q.ring); const sh = S.shoes[c], b = q.g[0].pts.bb;
      for (const o of g) if (!q.g.includes(o)) { // zdjęcie, na którym but nie pasuje: suport, okrąg korby i biodro z pozostałych
        if (!o.pts.bb || o.pts.bb.auto) o.pts.bb = { x: b.x, y: b.y, auto: true, fit: true, rr: b.cr, cr: b.cr }; const p = o.pts.pedal; if (p && p.auto) Object.assign(p, crankLock(o, p));
        if (sh.hip && p && o.pts.hip && o.pts.hip.auto) { const h = sh.hip((Math.atan2(q.facing * (p.x - b.x), -(p.y - b.y)) * 180 / Math.PI + 360) % 360); Object.assign(o.pts.hip, { x: h.x, y: h.y }); }
      }
    }
  }
  const shoeRun = ([op, q]) => { try { return op === 'sil' ? (FITS.silFit ? FITS.silFit(q) : null) : FITS.fit(q.shots, q.ring, q.size, q.facing); } catch (e) { console.error(e); return null; } };
  function shoeGroup(now) {
    if (!window.FITS) return 0;
    const it = shoePlan(now); let r = it.next(); while (!r.done) r = it.next(shoeRun(r.value));
    return shoeDone(r.value, now);
  }
  // wszystko, od czego zależy dopasowanie — gdy ktoś w trakcie liczenia przesunie punkt albo usunie zdjęcie, liczę jeszcze raz
  const shoeState = () => S.photos.map(o => [o.name, o.kind, o.phase, camOf(o)].concat(SHOE_K.concat('hip', 'knee', 'wrist').map(k => { const q = o.pts[k]; return q ? q.x.toFixed(1) + ',' + q.y.toFixed(1) + (q.auto ? 'a' : '') : '-'; })).join(';')).join('|');
  const lean = q => Object.assign({}, q, { shots: q.shots.map(s => s.mem === wkGen && wk ? Object.assign({}, s, { E: null, G: null }) : s) }); // krawędzie i szarość wątek ma u siebie
  async function shoeGroupBg(now) {
    if (!window.FITS) return 0;
    for (let k = 0; k < 3 && !wkBad; k++) {
      const st = shoeState(), it = shoePlan(now); let r = it.next();
      while (!r.done) { let v; try { v = await work(r.value[0], lean(r.value[1])); } catch (e) { console.warn('but liczę na stronie:', e.message); v = shoeRun(r.value); } r = it.next(v); }
      if (st === shoeState()) return shoeDone(r.value, now);
    }
    return shoeGroup(now);
  }
  // punkty, które na zdjęciach z tego samego miejsca stoją w miejscu: rower (siodło, suport, kierownica, mostek),
  // biodro na siodle i nadgarstek na kierownicy. Ostatnia poprawka na którymkolwiek zdjęciu przechodzi na wszystkie pozostałe
  // (także te zatwierdzone wcześniej) — jako poprawiony punkt, więc dopasowanie buta go już nie rusza. Cofnij cofa każde zdjęcie osobno.
  // biodro wspólne tylko dla zdjęć w bezruchu: w jeździe porusza się ok. 3 cm w pionie (klatki filmu 7: wspólne biodro przy pedale
  // na dole wychodziło 23 mm za wysoko i kolano 27° zamiast 32°)
  // Zdjęcia w dwóch chwytach: w jednym nadgarstki różnią się o kilka pikseli, między klamkami a dolnym chwytem o ponad 10 cm (próg: 10% długości nogi)
  const twoGrips = g => { const w = g.filter(o => o.raw && o.raw.wrist && o.pts.wrist && o.pts.wrist.auto); return w.some(o => w.some(z => F.dist(o.raw.wrist, z.raw.wrist) > 0.1 * (legOf(o) || Infinity))); };
  const SHARED = () => fixedIds().concat(cfg.dynamic === true ? ['wrist'] : ['hip', 'wrist']);
  function sharePoint(ph, id) {
    if (ph.kind !== 'side' || !SHARED().includes(id) || !ph.pts[id] || ph.pts[id].auto) return 0;
    let n = 0; const p = ph.pts[id]; // także na zdjęcia zatwierdzone wcześniej
    for (const o of S.photos) {
      if (o === ph || o.kind !== 'side' || o.demo || camOf(o) !== camOf(ph)) continue;
      const q = o.pts[id]; if (q && !q.auto && q.x === p.x && q.y === p.y) continue; // punkt stały: ostatnia poprawka obowiązuje na wszystkich zdjęciach
      if (id !== 'bb') mark(o, id, false, true); o.pts[id] = Object.assign({ x: p.x, y: p.y, shared: true }, id === 'bb' && p.cr ? Object.assign({ cr: p.cr, rr: p.rr }, p.soft ? { soft: true } : null) : {}); delete o.skip[id]; n++;
    }
    return n;
  }
  // Biodro (w bezruchu) i nadgarstek na zdjęciach z jednego miejsca leżą w tym samym punkcie: poprawionym ręcznie, a bez poprawki w medianie z modelu
  // pozy. Z jazdy każde zdjęcie ma swoje biodro — zostaje tylko postawione ręcznie na tym zdjęciu.
  function unifyStatic(now) {
    for (const g of sideGroups(now, o => o.lm)) {
      if (cfg.dynamic === true) for (const o of g) { const h = o.pts.hip; if (h && (h.auto || h.shared) && o.raw && o.raw.hip) { o.pts.hip = Object.assign({}, h, { x: o.raw.hip.x, y: o.raw.hip.y, auto: true }); delete o.pts.hip.shared; } }
      for (const id of cfg.dynamic === true ? ['wrist'] : ['hip', 'wrist']) {
        const have = g.filter(o => o.pts[id]), own = o => (o.raw && o.raw[id]) || o.pts[id], man = have.find(o => !o.pts[id].auto); if (have.length < 2) continue;
        // każdy chwyt ma swój nadgarstek — wspólny leżał pośrodku, 8 cm od dłoni, i łokieć wychodził o 17° za prosty (23.12)
        const p = id === 'wrist' && !man && twoGrips(have) ? null : man ? man.pts[id] : { x: median(have.map(o => own(o).x)), y: median(have.map(o => own(o).y)) };
        for (const o of have) if (o.pts[id].auto) { const q = p || own(o); o.pts[id] = Object.assign({}, o.pts[id], { x: q.x, y: q.y }); }
      }
    }
  }
  // Gdy buta nie udało się dopasować: zdjęcia z jednego miejsca i tak mają jeden suport i jedną korbę. Każde z osobną propozycją dawało inną skalę
  // (milimetry liczę z długości korby) — rura podsiodłowa wychodziła 584, 669 i 779 mm na trzech zdjęciach tego samego roweru. Suport: ręczny, a
  // bez niego mediana własnych propozycji zdjęć (sprzed ujednolicenia — uni); promień: mediana odległości suport–oś pedału, a po ręcznej poprawce
  // suportu i przy każdej innej poprawce (lock) bez zmian, bo długość korby po wykryciu jest zablokowana. Propozycje osi pedału kładę na tym okręgu.
  function unifyCrank(now, lock) {
    for (const g of sideGroups(now, o => o.pts.bb, 2)) {
      if (S.shoes[camOf(g[0])]) continue;
      const own = (o, k) => { const p = o.pts[k]; if (p.auto && !p.uni) (o.own = o.own || {})[k] = { x: p.x, y: p.y }; return (p.uni && o.own && o.own[k]) || p; };
      const uni = (o, k, q) => { const p = o.pts[k]; o.pts[k] = Object.assign({}, p, q, { uni: true }, prop(p) ? { typ: true } : {}); delete o.pts[k].guess; };
      const man = g.map(o => o.pts.bb).find(b => !b.auto), B = g.map(o => own(o, 'bb')), bb = man || { x: median(B.map(b => b.x)), y: median(B.map(b => b.y)) };
      for (const o of g) if (o.pts.bb.auto) uni(o, 'bb', { x: bb.x, y: bb.y });
      const wp = g.filter(o => o.pts.pedal); if (wp.length < 2) continue;
      // soft — promień jest tylko z typowej długości nogi, nikt go nie zmierzył: pierwsza ręcznie ustawiona (albo zatwierdzona) oś pedału wyznacza go dla wszystkich
      // zdjęć. Do 24.12.2026 był zablokowany od razu i u osoby 150 cm osi nie dało się postawić na pedale, a milimetry zostawały o 15% za duże.
      const manP = wp.filter(o => !o.pts.pedal.auto), open = g.some(o => o.pts.bb.soft), cr = open && manP.length ? 0 : (man && man.cr) || (lock && Math.max(...g.map(o => o.pts.bb.cr || 0)));
      const r = cr > 5 ? cr : median(manP.length ? manP.map(o => F.dist(o.pts.pedal, bb)) : wp.map(o => F.dist(own(o, 'pedal'), bb))), soft = !manP.length && (open || !(cr > 5)); if (!(r > 5)) continue;
      for (const o of wp) if (o.pts.pedal.auto) { const p = own(o, 'pedal'), d = F.dist(p, bb) || 1; uni(o, 'pedal', { x: bb.x + (p.x - bb.x) * r / d, y: bb.y + (p.y - bb.y) * r / d }); }
      for (const o of g) { if (open || o.pts.bb.auto || !(o.pts.bb.cr > 5)) o.pts.bb.cr = r; if (soft) o.pts.bb.soft = true; else delete o.pts.bb.soft; }
    }
  }
  // Biodro i kolano z drugiego modelu pozy także tam, gdzie nie ma dopasowanego buta (dwa zdjęcia, but niewidoczny): położenie korby z osi pedału
  function legGroups(now) {
    for (const g of sideGroups(now, o => o.lm && o.pts.bb && o.pts.pedal && o.pts.hip, 2)) {
      if (S.shoes[camOf(g[0])]) continue; const f = g.reduce((s, o) => s + (o.pts.wrist ? Math.sign(o.pts.wrist.x - o.pts.hip.x) : 0), 0) < 0 ? -1 : 1;
      legSolve(g, g.map(o => (Math.atan2(f * (o.pts.pedal.x - o.pts.bb.x), -(o.pts.pedal.y - o.pts.bb.y)) * 180 / Math.PI + 360) % 360));
    }
  }
  // Siodło, kierownica i mostek z typowej geometrii (geom.js) — na końcu, gdy znane są suport, skala, biodro i nadgarstek; jedno położenie dla zdjęć z
  // jednego miejsca. Mostek i kierownica: z obrazu, gdy widać je co najmniej na połowie zdjęć. Punkt poprawiony ręcznie zostaje, a z nim drugi koniec
  // siodła albo mostka. typ — to dalej propozycja, więc wymiary z niej mają „~”.
  function placeBike(now) {
    for (const g of sideGroups(now, o => o.pts.bb && o.pts.pedal && o.pts.hip)) for (const ids of [['saddleBack', 'saddleNose'], ['stemBase', 'bar'].filter(id => !noTr(id))]) {
      const free = (o, id) => o.pts[id] ? o.pts[id].auto : !o.skip[id], put = (id, q) => { if (q) for (const o of g) if (free(o, id)) o.pts[id] = Object.assign({}, q); };
      if (g.some(o => ids.some(id => o.pts[id] && !o.pts[id].auto))) { for (const id of ids) { const src = g.find(o => o.pts[id] && !o.pts[id].auto) || g.find(o => o.pts[id]); if (src) put(id, Object.assign({ x: src.pts[id].x, y: src.pts[id].y, auto: true }, prop(src.pts[id]) ? { typ: true } : {})); } continue; }
      const o0 = g[0], bb = o0.pts.bb, r = bb.cr > 5 ? bb.cr : F.dist(bb, o0.pts.pedal);
      if (ids[0] === 'saddleBack') {
        const mean = q => g.reduce((a, o) => a + o.pts.hip[q], 0) / g.length, q = cfg.crank && r > 5 ? F.saddleAt(bb, { x: mean('x'), y: mean('y') }, o0.pts.wrist && o0.pts.wrist.x < o0.pts.hip.x ? -1 : 1, mm => mm * r / cfg.crank, cfg.style) : null;
        for (const id of ids) put(id, q && Object.assign({ auto: true, typ: true }, q[id])); continue;
      }
      const seen = g.map(o => { const G = F.guessBike(o.pts, cfg, o.phase, { bb, pedal: o.pts.pedal }); return (!cfg.trainer && stemSnap(o, G)) || G; }), im = seen.filter(q => q.stem), use = im.length && im.length * 2 >= g.length ? im : seen;
      for (const id of ids) { const L = use.map(q => q[id]).filter(Boolean); if (L.length) put(id, Object.assign({ x: median(L.map(q => q.x)), y: median(L.map(q => q.y)), auto: true }, use === im ? { stem: true } : { typ: true })); }
    }
  }
  // Długość korby po wykryciu jest zablokowana (cr — promień w pikselach): oś pedału przesuwa się tylko po okręgu wokół
  // suportu, czyli zmienia się położenie korby (godzina), od którego zależy estymacja kątów przy 6:00 i 3:00 — nie długość
  // i nie skala. Przesunięty suport zabiera ze sobą okrąg i osie pedału na wszystkich zdjęciach.
  function crankLock(ph, p) {
    const b = ph.pts.bb, r = b && b.cr; if (!(r > 5)) return p;
    const d = Math.hypot(p.x - b.x, p.y - b.y) || 1;
    return { x: b.x + (p.x - b.x) * r / d, y: b.y + (p.y - b.y) * r / d };
  }
  function keepCrank(ph, p, old) {
    if (!old || !(old.cr > 5)) return;
    p.cr = old.cr; if (old.rr) p.rr = old.rr; if (old.soft) p.soft = true;
    for (const o of S.photos) if (o.kind === 'side' && camOf(o) === camOf(ph)) {
      const q = o.pts.pedal, b0 = o === ph ? old : o.pts.bb; if (!q || !b0) continue;
      o.pts.pedal = Object.assign({}, q, { x: p.x + (q.x - b0.x), y: p.y + (q.y - b0.y) }); // korba przesuwa się razem z suportem
      if (o !== ph) o.pts.bb = Object.assign({}, o.pts.bb, { x: p.x, y: p.y, cr: old.cr, shared: true });
    }
  }
  const REFIT = FOOT_K.concat('knee', 'hip', 'bb'); // od nich zależy but i noga; oś pedału zmienia tylko godzinę korby na swoim zdjęciu
  function shoeRefit(ph, id) {
    const sh = shoeOf(ph); if (!sh || !REFIT.includes(id)) return false;
    const g = sh.photos.filter(o => S.photos.includes(o)); if (g.length < 3 || g.length !== sh.photos.length) return false;
    try {
      shoeApply(g, FITS.refit(sh.R, shoeShots(g, sh.ring, sh.facing), sh.ring, sizeOf(g), sh.facing), sh.facing, sh.ring); delete S.anims[camOf(ph)]; if (S.shoeWarn && id === 'knee') toast('Sprawdź biodro i kostkę', true);
    }
    catch (e) { console.error(e); return false; }
    return true;
  }
  // Suport z osi pedału: gdy na co najmniej trzech zdjęciach z boku z tego samego miejsca (te same wymiary) oś pedału jest
  // ustawiona ręcznie (przesunięta albo zatwierdzona), suport to środek okręgu przez te osie — pewniejszy niż środek tarczy.
  // Zastępuje tylko suport, który jest propozycją; ustawionego ręcznie nie ruszam.
  function pedBB() {
    for (const g of sideGroups(null, () => true, 3)) {
      const c = F.pedalCircle(g.filter(o => o.pts.pedal && !o.pts.pedal.auto).map(o => o.pts.pedal));
      if (!c) { const sh = shoeOf(g[0]); if (sh && g.some(o => o.pts.bb && o.pts.bb.ped)) for (const o of g) if (o.pts.bb.ped) o.pts.bb = { x: sh.R.bb.x, y: sh.R.bb.y, auto: true, fit: true, rr: sh.R.r, cr: sh.R.r }; continue; }
      for (const o of g) {
        const b = o.pts.bb; if (b && !b.auto) continue;
        if (b && b.ped && F.dist(b, c) < 0.5) continue;
        o.pts.bb = { x: c.x, y: c.y, auto: true, ped: true, rr: c.r, cr: c.r }; delete o.skip.bb; // promień korby z osi pedału — zablokowany
      }
    }
  }
  // keep — przejście między zdjęciami przez użytkownika: powiększenie i miejsce zostają (keepView); nowe albo usunięte zdjęcie — całość
  function select(i, keep) {
    const prev = cur(), v0 = S.view;
    S.cur = clamp(i, -1, S.photos.length - 1);
    const ph = cur(); S.sel = ph ? nextTodo(ph) : null;
    if (!(keep && keepView(prev, ph, v0))) fit(); if (ph !== prev) dropLevels(ph);
    if (keep && ph && (ph.kind !== 'side' || camOf(ph) === S.lastCam)) refresh(); else update(); // inne ustawienie aparatu to inny wynik
  }
  // Przy przeskakiwaniu między zdjęciami zostaje powiększenie i miejsce (prośba właściciela 22.12): ten sam punkt kadru na środku
  // ekranu i to samo powiększenie względem „Całości”. Klatki z jednego ustawienia aparatu mają ten sam kadr, więc to to samo miejsce.
  function keepView(prev, ph, v0) { return !!prev && prev !== ph && viewFor(prev, ph, v0, VB.W, VB.H); }
  function viewFor(prev, ph, v0, W0, H0) { // widok v0 zdjęcia prev na scenie W0×H0 → ten sam kadr zdjęcia ph na obecnej scenie
    if (!ph || !v0 || !prev.w || !ph.w || !(W0 > 0 && H0 > 0)) return false;
    const W = VB.W, H = VB.H, f0 = Math.min(W0 / prev.w, H0 / prev.h) * 0.97, f1 = Math.min(W / ph.w, H / ph.h) * 0.97;
    const cx = (W0 / 2 - v0.x) / v0.k / prev.w, cy = (H0 / 2 - v0.y) / v0.k / prev.h, k = f1 * (v0.k / f0); // środek ekranu w ułamkach kadru
    S.view = { k, x: W / 2 - cx * ph.w * k, y: H / 2 - cy * ph.h * k };
    return true;
  }
  function removePhoto(i) {
    const [ph] = S.photos.splice(i, 1); if (!ph) return;
    if (ph.demo) forget(ph); else { const j = hist.findIndex(h => h.gone); if (j >= 0) forget(hist.splice(j, 1)[0].gone); hist.push({ gone: ph, at: i }); if (S.photos.length) toast('Usunięte, „Cofnij” przywraca'); } // jedno ostatnie zostaje w pamięci: krzyżyk jest mały i leży na przycisku wyboru zdjęcia
    const c = camOf(ph), again = ph.kind === 'side' && !ph.demo && S.photos.some(o => camOf(o) === c); if (again) { delete S.shoes[c]; delete S.anims[c]; }
    if (!S.photos.length) { cfg.dynamic = null; dynHand = false; dynWas = null; setDyn(); keepCfg(); } // następne zdjęcia mogą być inną osobą i innym trybem
    select(S.photos.length ? Math.min(S.cur >= i ? Math.max(0, S.cur - (S.cur > i || S.cur === S.photos.length ? 1 : 0)) : S.cur, S.photos.length - 1) : -1);
    if (again) recalc();
  }
  function setKind(kind) {
    const ph = cur(); if (!ph || ph.kind === kind) return;
    ph.kind = kind; ph.pts = ph.lm ? F.fromPose(ph.lm, ph.w, ph.h, kind) : {}; ph.skip = {};
    S.sel = nextTodo(ph); recalc();
  }

  // ── przykład: narysowana sylwetka z punktami (żeby zobaczyć stronę bez własnego zdjęcia) ──
  function addDemo(o) {
    const d = F.demo(o || { torso: 51, stem: 80, spacers: 80, arm: 320, saddleH: 662 }), c = document.createElement('canvas'); /* kierownica w normie, siodło trochę za nisko */ c.width = d.w; c.height = d.h;
    const x = c.getContext('2d'), P = d.pts, s = d.wheelPx / 339, [rear, front] = d.wheels;
    const g = x.createLinearGradient(0, 0, 0, d.h); g.addColorStop(0, '#dfe5ec'); g.addColorStop(1, '#c3ccd6');
    x.fillStyle = g; x.fillRect(0, 0, d.w, d.h);
    const floor = rear.y + d.wheelPx; x.fillStyle = '#aab3bf'; x.fillRect(0, floor, d.w, d.h - floor);
    x.lineCap = 'round'; x.lineJoin = 'round';
    const L = (pts, col, w) => { x.strokeStyle = col; x.lineWidth = w * s; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.stroke(); };
    const mid = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (const a of [rear, front]) { x.strokeStyle = '#23272e'; x.lineWidth = 26 * s; x.beginPath(); x.arc(a.x, a.y, d.wheelPx - 13 * s, 0, 7); x.stroke(); x.strokeStyle = '#8d96a3'; x.lineWidth = 2; x.beginPath(); x.arc(a.x, a.y, d.wheelPx - 32 * s, 0, 7); x.stroke(); }
    const sad = mid(P.saddleBack, P.saddleNose, 0.5), seatTop = mid(P.bb, sad, 0.82), headTop = mid(P.stemBase, front, 0.1), headBot = mid(P.stemBase, front, 0.32);
    const far = { x: 2 * P.bb.x - P.pedal.x, y: 2 * P.bb.y - P.pedal.y };
    L([P.bb, far], '#6d7682', 16);
    L([rear, P.bb, seatTop, rear], '#2f6fed', 18); L([seatTop, headTop], '#2f6fed', 18); L([P.bb, headBot], '#2f6fed', 22);
    L([sad, seatTop], '#3a3f47', 14); L([headBot, front], '#3a3f47', 16); L([P.stemBase, headBot], '#3a3f47', 22); L([P.stemBase, P.bar], '#3a3f47', 16);
    L([P.saddleBack, P.saddleNose], '#16181c', 22);
    L([P.bar, mid(P.bar, P.wrist, 0.9), { x: P.wrist.x + (P.wrist.x - P.bar.x) * 0.25, y: P.wrist.y + 90 * s }], '#16181c', 14);
    L([P.bb, P.pedal], '#16181c', 18);
    L([P.hip, P.knee], '#252b36', 78); L([P.knee, P.ankle], '#252b36', 54);
    x.fillStyle = '#f2f4f7'; x.beginPath(); x.moveTo(P.heel.x, P.heel.y); x.lineTo(P.toe.x, P.toe.y); x.lineTo(mid(P.ankle, P.toe, 0.45).x, mid(P.ankle, P.toe, 0.45).y - 26 * s); x.lineTo(P.ankle.x, P.ankle.y - 14 * s); x.closePath(); x.fill();
    L([P.hip, P.shoulder], '#e0563f', 110); L([P.shoulder, P.elbow], '#e0563f', 52); L([P.elbow, P.wrist], '#d9a07a', 40);
    const u = { x: (P.shoulder.x - P.hip.x), y: (P.shoulder.y - P.hip.y) }, ul = Math.hypot(u.x, u.y), hd = { x: P.shoulder.x + u.x / ul * 150 * s, y: P.shoulder.y + u.y / ul * 150 * s - 60 * s };
    x.fillStyle = '#d9a07a'; x.beginPath(); x.arc(hd.x, hd.y, d.headPx * 1.5, 0, 7); x.fill();
    x.fillStyle = '#16181c'; x.beginPath(); x.arc(hd.x, hd.y - 10 * s, d.headPx * 1.65, Math.PI * 0.95, Math.PI * 2.05); x.fill();
    const ph = newPhoto(c, 'Przykład'); ph.pts = JSON.parse(JSON.stringify(P)); ph.demo = true; S.chk = S.photos.length ? S.chk : null;
    S.photos.push(ph); select(S.photos.length - 1);
    toast('Przykład: przeciągnij punkt');
    return ph;
  }

  // ── widok ──
  // Rysowanie najwyżej raz na klatkę ekranu: ruchy palca, kółko myszy i przeliczenia tylko zamawiają klatkę (draw), a zdjęcie i linie
  // rysuje drawNow. Rozmiary sceny i pasków na niej pamiętam z ResizeObservera — pytanie o nie przy każdym rysowaniu zmuszało
  // przeglądarkę do przeliczania układu całej strony.
  const cv = $('cv'), ctx = cv.getContext('2d', { alpha: false }), stage = $('stage');
  const VB = { W: 0, H: 0, top: 0, bottom: 0 }; // scena (piksele CSS) i pasy zajęte przez podpowiedź u góry i przyciski u dołu
  let dpr = 1, drawRaf = 0;
  const draw = () => { if (!drawRaf) drawRaf = requestAnimationFrame(() => { drawRaf = 0; drawNow(); }); };
  function sizeStage() {
    const ph = cur(), W0 = VB.W, H0 = VB.H, v0 = S.view; dpr = Math.min(3, window.devicePixelRatio || 1); VB.W = stage.clientWidth; VB.H = stage.clientHeight;
    const w = Math.round(VB.W * dpr), h = Math.round(VB.H * dpr); if (cv.width === w && cv.height === h) return;
    if (ph && !(W0 && viewFor(ph, ph, v0, W0, H0))) fit();
    cv.width = w; cv.height = h; relayout(); drawNow(); // zmiana rozmiaru czyści płótno — rysuję od razu
  }
  function sizeBars() {
    const hint = $('hint'), tools = $('tools'), t = Math.max(48, hint.hidden ? 0 : hint.offsetTop + hint.offsetHeight + 4), // miejsce na pasek zawsze wolne: kafelki nie skaczą, gdy się pojawia
      b = tools.hidden ? 0 : VB.H - tools.offsetTop + 4;
    if (t !== VB.top || b !== VB.bottom) { VB.top = t; VB.bottom = b; relayout(); draw(); }
  }
  function fit() {
    const ph = cur(); if (!ph) return;
    const W = VB.W, H = VB.H, k = Math.min(W / ph.w, H / ph.h) * 0.97;
    S.view = { k, x: (W - ph.w * k) / 2, y: (H - ph.h * k) / 2 };
  }
  function closeUp(p) { // zbliżenie na punkt, który trzeba sprawdzić: na całym zdjęciu dwa miejsca z obu przebiegów zlewają się w jedno
    const ph = cur(), k = Math.max(S.view.k, Math.min(VB.W / ph.w, VB.H / ph.h) * (VB.W < 520 ? 3.4 : 2.6)); S.view = { k, x: VB.W / 2 - p.x * k, y: (VB.top + VB.H - VB.bottom) / 2 - p.y * k };
  }
  const toImg = (sx, sy) => ({ x: (sx - S.view.x) / S.view.k, y: (sy - S.view.y) / S.view.k });
  function zoomAt(sx, sy, factor) {
    const ph = cur(); if (!ph) return;
    const min = Math.min(VB.W / ph.w, VB.H / ph.h) * 0.5, k = clamp(S.view.k * factor, min, 12), p = toImg(sx, sy);
    S.view = { k, x: sx - p.x * k, y: sy - p.y * k }; draw();
  }
  // gest (przesuwanie, szczypanie, kółko): kafelki jadą ze swoimi kątami, a na nowe miejsca — jeśli trzeba — przechodzą po zakończeniu
  let moveT = 0;
  const moving = ms => { S.moving = true; clearTimeout(moveT); if (ms) moveT = setTimeout(settle, ms); };
  function settle() { clearTimeout(moveT); if (!S.moving) return; S.moving = false; relayout(); draw(); animKick(); }
  const relayout = () => { if (S.layout) S.layout.old = true; if (S.layX) S.layX.old = true; };

  // Do pokazania biorę zdjęcie pomniejszone o połowę albo ćwierć (najbliższe temu, co widać na ekranie): kopie powstają raz, a potem
  // każda klatka to jedno szybkie przełożenie obrazu zamiast skalowania pełnych 2200 px. Pełny rozmiar tylko przy dużym powiększeniu.
  function photoAt(ph, s) { // s — pikseli ekranu na piksel zdjęcia
    const lv = ph.lv || (ph.lv = []), want = s > 0.58 ? 0 : s > 0.29 ? 1 : 2;
    for (let i = want === 0 ? 0 : 1; i <= want; i++) if (!lv[i]) {
      const src = i < 2 ? ph.img : lv[i - 1], c = document.createElement('canvas'), q = Math.pow(2, i); c.width = Math.max(1, Math.round(ph.w / q)); c.height = Math.max(1, Math.round(ph.h / q));
      const x = c.getContext('2d', { alpha: false }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); lv[i] = c;
    }
    return lv[want];
  }
  function dropLevels(keep) { for (const o of S.photos) if (o !== keep && o.lv && o.lv[0]) { o.lv[0].width = 0; o.lv[0] = null; } } // pełne kopie tylko dla oglądanego zdjęcia

  // ── kafelki: raz narysowane, potem tylko kładzione na zdjęcie ──
  const TILES = new Map();
  const TM = 14, TMH = 26; // margines na cień; TMH — na poświatę zaznaczonego kafelka
  function tileImg(n, q) { // q — pikseli urządzenia na piksel kafelka
    const key = q + '|' + n.key; let t = TILES.get(key);
    if (t) { TILES.delete(key); TILES.set(key, t); return t; } // ostatnio użyte na koniec
    let c = null; if (TILES.size >= 24) { const [k0, t0] = TILES.entries().next().value; TILES.delete(k0); c = t0; } // najdawniej użyte płótno idzie do ponownego użycia
    const m = n.hl ? TMH : TM; c = c || document.createElement('canvas'); c.width = Math.ceil((n.w + 2 * m) * q); c.height = Math.ceil((n.h + 2 * m) * q);
    const x = c.getContext('2d'); x.setTransform(q, 0, 0, q, m * q, m * q); drawTile(x, n); TILES.set(key, c);
    return c;
  }
  // Miejsca kafelków (tiles.js). Liczę je tylko, gdy coś się zmieniło: inne zdjęcie, inne kąty, koniec gestu, inny rozmiar sceny. Podczas
  // gestu i przeciągania punktu zostają: przy tym samym powiększeniu leżą na zdjęciu tam, gdzie leżały, przy zmianie powiększenia
  // trzymają odległość od swojego kąta. Na nowe miejsce przechodzą płynnie w 0,16 s. Pozycje w pikselach ekranu względem zdjęcia (÷ u).
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function layTiles(notes, env, u, idx) {
    const sig = idx + '|' + notes.map(n => n.name).join('|'), L = S.layout && S.layout.sig === sig ? S.layout : null, now = performance.now();
    const keepAt = L && notes.map((n, i) => { // położenia z poprzedniego układu przy obecnym powiększeniu
      const p = L.pos[i]; let q = p; if (L.from) { const t = Math.min(1, (now - L.t0) / 160), e = 1 - (1 - t) ** 3, a = L.from[i]; q = { x: a.x + (p.x - a.x) * e, y: a.y + (p.y - a.y) * e }; }
      return Math.abs(u / L.u - 1) < 1e-6 ? q : { x: n.p.x + q.x - L.p[i].x, y: n.p.y + q.y - L.p[i].y };
    });
    if (L && (S.moving || (drag && drag.moved) || !L.old)) {
      if (L.from) { if (now - L.t0 < 160) draw(); else L.from = null; }
      return keepAt;
    }
    const pos = FITT.place(notes, env, keepAt), anim = keepAt && pos !== keepAt && !calm;
    S.layout = { sig, u, pos, p: notes.map(n => ({ x: n.p.x, y: n.p.y })), old: false, from: anim ? keepAt : null, t0: now };
    if (anim) draw();
    return anim ? keepAt : pos;
  }

  // Kafelek zaznaczonego pomiaru, którego na zdjęciu zwykle nie ma (np. wysokość siodła): staje obok pozostałych i ich nie rusza
  function layExtra(n, env, u, sig, others) {
    const L = S.layX && S.layX.sig === sig ? S.layX : null, same = L && Math.abs(u / L.u - 1) < 1e-6;
    if (L && (S.moving || (drag && drag.moved) || (same && !L.old))) return same ? L.pos : { x: n.p.x + L.pos.x - L.p.x, y: n.p.y + L.pos.y - L.p.y };
    const pos = FITT.place([n], Object.assign({}, env, { fixed: others }), null)[0]; S.layX = { sig, u, pos, p: { x: n.p.x, y: n.p.y }, old: false };
    return pos;
  }
  // Pomiary bez własnego kafelka: co podświetlić — z punktów P i kierunków M (f — do przodu, up — w górę)
  const mid2 = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), go = (p, d, t) => ({ x: p.x + d.x * t, y: p.y + d.y * t }), along = (p, q, d) => (q.x - p.x) * d.x + (q.y - p.y) * d.y;
  const foot = (P, M) => P.heel && P.toe && { arc: [P.heel, go(P.heel, M.f, 0.9 * F.dist(P.heel, P.toe)), P.toe] };
  const sad = P => P.saddleBack && P.saddleNose && mid2(P.saddleBack, P.saddleNose);
  const EXTRA = {
    shoulder: P => P.hip && P.shoulder && P.elbow && { arc: [P.shoulder, P.hip, P.elbow] }, foot, footTop: foot,
    axle: (P, M, v) => { if (!P.heel || !P.toe) return null; const q = { x: P.heel.x + (P.toe.x - P.heel.x) * v / 100, y: P.heel.y + (P.toe.y - P.heel.y) * v / 100 }; return { at: q, hot: [P.heel, q] }; },
    saddleH: P => P.bb && sad(P) && { hot: [P.bb, sad(P)] }, cockpit: P => P.saddleNose && P.bar && { hot: [P.saddleNose, P.bar] },
    setback: (P, M) => { if (!P.bb || !P.saddleNose) return null; const q = go(P.bb, M.up, along(P.bb, P.saddleNose, M.up)); return { hot: [P.saddleNose, q], ref: [P.bb, q] }; },
    tilt: (P, M) => sad(P) && { hot: [P.saddleBack, P.saddleNose], ref: [P.saddleBack, go(P.saddleBack, M.f, 1.3 * F.dist(P.saddleBack, P.saddleNose))] },
    drop: (P, M) => { const a = sad(P); if (!a || !P.bar) return null; const q = go(P.bar, M.up, along(P.bar, a, M.up)); return { hot: [P.bar, q], ref: [a, q] }; },
    stem: P => P.stemBase && P.bar && { hot: [P.stemBase, P.bar] }
  };
  const KNEE_ID = { bottom: 'kneeBottom', top: 'kneeTop', back: 'kneeBack' }, id0 = id => id === 'foot' || id === 'footTop'; // id0 — pierwsze ramię kąta to pomocniczy poziom

  // tor kostki i inne rzeczy liczone z modelu buta — raz na model, nie przy każdej klatce
  const PATHS = new WeakMap();

  // ── rysowanie (to samo na ekranie i w zapisywanym obrazie; u = ile pikseli zdjęcia ma jeden piksel ekranu) ──
  // Wygląd (prośby właściciela 22.12): delikatnie i lekko — cienkie linie, małe punkty (większe pod myszą i przy przesuwaniu), łuki
  // dokładnie między liniami, z których liczę kąt (brakujące ramię kąta — przerywaną linią), a wartości z normą na kafelkach obok
  // sylwetki, z cienkim odnośnikiem w pole kąta.
  // region — gdzie wolno położyć kafelki (współrzędne zdjęcia); live — płótno na ekranie (gotowe kafelki, zapamiętany układ)
  function paint(c, ph, M, u, idx, sel, region, live) {
    const P = ptsOf(ph), has = (...ids) => ids.every(i => P[i]), COLS = S.col[idx] || {}, RNG = S.rng[idx] || {};
    const colOf = id => COL[COLS[id]] || '#fff', { halo, halo2, ref } = TL, { ln, line, ring, path, dot, point, label, arc: wedge, leader, leaderDot } = LOOK.pen(c, u);
    c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash([]);
    const notes = []; // { p — kotwica, wedge — pole kąta, name, text, color, inf } w pikselach ekranu względem zdjęcia (÷ u)
    const extra = []; // dodatkowe przeszkody dla kafelków: znacznik „cel: dłonie tutaj”
    const note = (p, name, text, color, inf, wedge, mid) => { notes.push({ p: { x: p.x / u, y: p.y / u }, name, text, color, inf, wedge: wedge || null, mid }); if (mid && mid === pick) { hot = notes[notes.length - 1]; hot.hl = color; } };
    // zaznaczony na liście „Kąty i normy” (S.pick): jego kafelek ma świecącą ramkę, a łuk i odnośnik są grubsze (prośba właściciela 23.12)
    const pick = live ? S.pick : null, thin = [TL.arcW, TL.arcFill, TL.leaderW], bold = on => { TL.arcW = thin[0] * (on ? 2 : 1); TL.arcFill = on ? 0.3 : thin[1]; TL.leaderW = thin[2] * (on ? 1.6 : 1); }; let hot = null;
    let body = null;
    // łuk przy wierzchołku v między kierunkami do a i do b (krótszą drogą) — dokładnie między ramionami kąta; cienki, w kolorze oceny
    const arc = (v, a, b, r, id, val, name, soft) => { // soft — które ramię jest tylko linią pomocniczą (przerywaną)
      const mid = id === 'knee' ? KNEE_ID[M.phase] : id === 'hip' ? 'hipTop' : id, color = colOf(id); bold(mid && mid === pick); const { a1, d } = wedge(v, a, b, r, color); bold(false);
      // na zdjęciu, z którego nie pochodzi ocena kąta, opis i tak podaje normę (bez koloru oceny); na tym, z którego pochodzi — liczbę
      // z listy pomiarów (kolano przeliczone na dokładnie 6:00 albo 12:00), żeby kafelek i lista mówiły to samo
      const own = RNG[id], mm = !own && S.res && S.res.metrics.find(q => q.id === id && q.range), vNow = M && M.v[id];
      const inf = own || (mm && vNow != null ? { range: mm.range, value: vNow, unit: mm.unit, db: mm.db, after: null } : null), mA = a1 + d / 2, U = p => ({ x: p.x / u, y: p.y / u });
      note({ x: v.x + Math.cos(mA) * r * u, y: v.y + Math.sin(mA) * r * u }, name, own && own.doubt ? `${F.N(own.doubt.a)}° / ${F.N(own.doubt.b)}°` : F.N(own && own.value != null ? own.value : val) + '°', own && own.doubt ? COL.info : color, inf, { v: U(v), a1, d, r, arms: [[U(a), !!(soft && soft[0])], [U(b), !!(soft && soft[1])]] }, mid);
    };

    if (S.lines && M) {
      if (ph.kind === 'side') {
        const wait = held(), v = wait ? {} : M.v; // przed podwójnym sprawdzeniem: linie i punkty tak, kątów jeszcze nie
        // rower
        if (has('bb') && P.bb.rr) ring(P.bb, P.bb.rr, COL.bike, 0.9, [4, 5]); // tarcza, z której jest suport
        if (has('bb', 'pedal')) { const rc = P.bb.cr > 5 ? P.bb.cr : F.dist(P.bb, P.pedal); if (rc > 4 * u) { c.globalAlpha = 0.7; ring(P.bb, rc, ref, 0.9, [3, 5]); c.globalAlpha = 1; } line(P.bb, P.pedal, COL.bike, 1.3); } // okrąg korby (promień zablokowany)
        { const ap = anklePath(ph); // tor kostki z modelu buta (albo z animacji z punktów): kostka chodzi z butem po jednym torze
          if (ap) path(ap, TL.ankle, 1, [2, 5]); }
        const bike = []; if (has('saddleBack', 'saddleNose')) bike.push(P.saddleBack, P.saddleNose); if (has('stemBase', 'bar')) bike.push(P.stemBase, P.bar); if (bike.length) ln(bike, COL.bike, 1.5);
        if (has('bb', 'saddleBack', 'saddleNose')) line(P.bb, { x: (P.saddleBack.x + P.saddleNose.x) / 2, y: (P.saddleBack.y + P.saddleNose.y) / 2 }, COL.bike, 0.9, [5, 5]); // wysokość siodła — na liście pomiarów
        // ciało — rysowane na końcu, nad odnośnikami
        body = () => {
          const foot = [], leg = [], seg = (l, a, b) => { if (P[a] && P[b]) l.push(P[a], P[b]); };
          seg(foot, 'ankle', 'heel'); seg(foot, 'heel', 'toe'); seg(foot, 'ankle', 'toe');
          seg(leg, 'hip', 'knee'); seg(leg, 'knee', 'ankle'); seg(leg, 'hip', 'shoulder'); seg(leg, 'shoulder', 'elbow'); seg(leg, 'elbow', 'wrist');
          if (foot.length) ln(foot, COL.body, TL.bodyW * 0.8, null, halo2); if (leg.length) ln(leg, COL.body, TL.bodyW, null, halo2);
        };
        // Jak noga ułoży się przy 6:00 (wyprost na dole) i 3:00 (kolano nad osią pedału), gdy zdjęcie jest w innym położeniu korby:
        // pedał obrócony wokół suportu, stopa obrócona jak u typowego kolarza, kolano z długości uda i podudzia. Przerywane linie
        // pokazują, skąd biorą się liczby ze znakiem ~ — przesuń suport albo oś pedału, a „duch” pójdzie za nimi.
        const G = wait ? {} : M.ghost || {};
        const mcol = id => { const m = S.res && S.res.metrics.find(q => q.id === id && q.src === idx && q.value != null); return m && m.range ? COL[tone(m)] || '#fff' : '#fff'; };
        const ghostLeg = g => {
          line(g.bb, g.pedal, ref, 0.9, [3, 4]); ln([g.hip, g.knee, g.knee, g.ankle], ref, 1, [4, 4]);
          if (g.heel && g.toe) ln([g.ankle, g.heel, g.heel, g.toe, g.toe, g.ankle], ref, 0.8, [3, 4]);
          for (const q of [g.knee, g.ankle, g.pedal]) { dot(q, 2.2, halo); c.lineWidth = 1 * u; c.strokeStyle = ref; c.stroke(); }
        };
        // tylko dla położeń, których nie ma na żadnym zdjęciu — gdy jest zdjęcie z pedałem na dole albo z przodu, liczy się pomiar z niego
        const shot = p => S.res && S.res.per.some((m, i) => m && S.photos[i] && S.photos[i].kind === 'side' && m.phase === p);
        const rngOf = (id, val) => { const m = S.res && S.res.metrics.find(q => q.id === id && q.range); return m ? { range: m.range, value: val, after: null, unit: m.unit, db: m.db } : null; };
        if (G.bottom && M.phase !== 'bottom' && !shot('bottom')) { ghostLeg(G.bottom); note(G.bottom.knee, NAME.kneeBottom, `~${F.N(G.bottom.flex)}°`, mcol('kneeBottom'), rngOf('kneeBottom', G.bottom.flex), null, 'kneeBottom'); }
        if (G.front && M.phase !== 'front' && !shot('front')) {
          const g = G.front; ghostLeg(g);
          const t = (g.knee.x - g.pedal.x) * M.up.x + (g.knee.y - g.pedal.y) * M.up.y, top = { x: g.pedal.x + M.up.x * t, y: g.pedal.y + M.up.y * t };
          line(g.pedal, top, mcol('kops'), 0.9, [3, 4]);
          note(top, NAME.kops, `~${mmTxt(g.kops)}`, mcol('kops'), rngOf('kops', g.kops), null, 'kops');
        }
        // kąty: promień łuku najwyżej ok. 1/3 krótszego z ramion kąta — łuki nie wchodzą na sąsiednie stawy ani na siebie (na małym ekranie
        // zdjęcie jest drobne, a łuki mają stały rozmiar w pikselach ekranu)
        const rr = (r, f, ...ab) => LOOK.arcR(u, r, f, ...ab);
        if (v.kneeFlex != null) { const e2 = { x: P.knee.x + (P.knee.x - P.hip.x) * 0.3, y: P.knee.y + (P.knee.y - P.hip.y) * 0.3 }; line(P.knee, e2, ref, 0.9, [3, 3]); arc(P.knee, e2, P.ankle, rr(40, 0.35, [P.hip, P.knee], [P.knee, P.ankle]), 'knee', v.kneeFlex, M.phase === 'top' ? NAME.kneeTop : M.phase === 'bottom' ? NAME.kneeBottom : 'Kolano', [true, false]); }
        if (v.torso != null) { const L = Math.min(84 * u, 0.5 * F.dist(P.hip, P.shoulder)), hz = { x: P.hip.x + M.f.x * L, y: P.hip.y + M.f.y * L }; line(P.hip, hz, ref, 0.9, [3, 3]); arc(P.hip, hz, P.shoulder, rr(62, 0.33, [P.hip, P.shoulder]), 'torso', v.torso, NAME.torso, [true, false]); }
        if (v.hip != null && M.phase === 'top') arc(P.hip, P.shoulder, P.knee, rr(36, 0.25, [P.hip, P.shoulder], [P.hip, P.knee]), 'hip', v.hip, NAME.hipTop);
        // bark do nadgarstka: drugie ramię kąta to linia bark–nadgarstek — rysuję ją cienko, żeby łuk miał między czym leżeć. Bark do łokcia
        // jest tylko na liście pomiarów (prośba o mniej zamieszania 22.12)
        if (v.shoulderWrist != null) { line(P.shoulder, P.wrist, ref, 0.9, [3, 3]); arc(P.shoulder, P.hip, P.wrist, rr(60, 0.42, [P.shoulder, P.hip], [P.shoulder, P.wrist]), 'shoulderWrist', v.shoulderWrist, NAME.shoulderWrist, [false, true]); }
        if (v.elbow != null) arc(P.elbow, P.shoulder, P.wrist, rr(32, 0.4, [P.elbow, P.shoulder], [P.elbow, P.wrist]), 'elbow', v.elbow, NAME.elbow);
        // pion przez oś pedału, gdy korba jest poziomo z przodu
        if (v.kops != null && M.phase === 'front') {
          const t = (P.knee.x - P.pedal.x) * M.up.x + (P.knee.y - P.pedal.y) * M.up.y, top = { x: P.pedal.x + M.up.x * t, y: P.pedal.y + M.up.y * t };
          line(P.pedal, top, colOf('kops'), 0.9, [3, 3]); line(top, P.knee, colOf('kops'), 1.3);
          const rk = RNG.kops, db = rk && rk.doubt; note({ x: (top.x + P.knee.x) / 2, y: (top.y + P.knee.y) / 2 }, NAME.kops, db ? `${F.N(db.a)} / ${F.N(db.b)} mm` : mmTxt(rk ? rk.value : v.kops), db ? COL.info : colOf('kops'), rk, null, 'kops'); // liczba z listy pomiarów: przeliczona na dokładne 3:00
        }
        // dokąd przesunąć dłonie (w tri — łokcie na podłokietnikach): cel z werdyktu
        const PL = S.res && sure() && S.res.plan, pm = PL && PL.armFrom === idx && M.mm && (PL.move.bf || PL.move.bu) ? PL.move : null, hand = cfg.sub === 'tri' ? 'elbow' : 'wrist';
        const rc = pm && M.Q[hand] ? { move: { at: hand, to: { x: M.Q[hand].x + pm.bf / M.mm, y: M.Q[hand].y + pm.bu / M.mm } } } : null;
        if (rc && has(rc.move.at)) {
          const from = P[rc.move.at], t = M.back(rc.move.to), d = F.dist(t, from);
          if (d > 6 * u) {
            // to cel z zalecenia, nie punkt: strzałka od obecnego miejsca i celownik (punkty są pełnymi kółkami)
            const ux = (t.x - from.x) / d, uy = (t.y - from.y) / d, tip = { x: t.x - ux * 11 * u, y: t.y - uy * 11 * u };
            line(from, tip, COL.warn, 2, [3, 5]);
            const wing = s => ({ x: tip.x - (ux * 9 - s * uy * 5) * u, y: tip.y - (uy * 9 + s * ux * 5) * u });
            ln([wing(1), tip, wing(-1), tip], COL.warn, 2);
            c.setLineDash([3 * u, 3 * u]); c.beginPath(); c.arc(t.x, t.y, 9 * u, 0, 7); c.strokeStyle = 'rgba(10,12,16,.55)'; c.lineWidth = 4.4 * u; c.stroke(); c.strokeStyle = COL.warn; c.lineWidth = 2.2 * u; c.stroke(); c.setLineDash([]);
            ln([{ x: t.x - 4 * u, y: t.y }, { x: t.x + 4 * u, y: t.y }, { x: t.x, y: t.y - 4 * u }, { x: t.x, y: t.y + 4 * u }], COL.warn, 1.6);
            label(t, 'cel', COL.warn, 0, -24);
            const tx = t.x / u, ty = t.y / u; extra.push({ ax: tx - 10, ay: ty - 24, bx: tx + 10, by: ty - 24, r: 15, core: 8, w: 2 }, { ax: tx, ay: ty, bx: tx, by: ty, r: 14, core: 8, w: 1 });
            if (live) S.target = { x: t.x, y: t.y };
          }
        }
      } else {
        const v = M.v, seg = [];
        for (const [a, b] of [['lShoulder', 'rShoulder'], ['lHip', 'rHip'], ['lShoulder', 'lElbow'], ['lElbow', 'lWrist'], ['rShoulder', 'rElbow'], ['rElbow', 'rWrist'], ['lHip', 'lKnee'], ['lKnee', 'lAnkle'], ['rHip', 'rKnee'], ['rKnee', 'rAnkle']]) if (has(a, b)) seg.push(P[a], P[b]);
        if (seg.length) ln(seg, COL.body, 3);
        for (const s of ['l', 'r']) {
          if (!has(s + 'Hip', s + 'Ankle')) continue;
          line(P[s + 'Hip'], P[s + 'Ankle'], colOf(s + 'Knee'), 1.5, [6, 6]);
          const k = v[s + 'Knee'];
          if (k != null && P[s + 'Knee']) label(P[s + 'Knee'], F.N(Math.abs(k)) + '%' + (Math.abs(k) < 0.5 ? '' : k > 0 ? ' na zewn.' : ' do środka'), colOf(s + 'Knee'), 0, -22, pick === s + 'Knee');
        }
        if (v.pelvis != null) label({ x: (P.lHip.x + P.rHip.x) / 2, y: (P.lHip.y + P.rHip.y) / 2 }, 'miednica ' + F.N(Math.abs(v.pelvis), 1) + '°', colOf('pelvis'), 0, -18, pick === 'pelvis');
        if (v.shoulders != null) label({ x: (P.lShoulder.x + P.rShoulder.x) / 2, y: (P.lShoulder.y + P.rShoulder.y) / 2 }, 'barki ' + F.N(Math.abs(v.shoulders), 1) + '°', colOf('shoulders'), 0, -18, pick === 'shoulders');
        if (pick === 'hands' && has('lWrist', 'rWrist')) { const m = S.res && S.res.metrics.find(q => q.id === 'hands' && q.value != null); if (m) { line(P.lWrist, P.rWrist, colOf('hands'), 2.4); label(mid2(P.lWrist, P.rWrist), 'ręce ' + m.text, colOf('hands'), 0, -20, true); } }
      }
    }
    // zaznaczony pomiar, którego zwykle nie ma na zdjęciu (bark do łokcia, stopa, wymiary roweru): kafelek na czas zaznaczenia
    let plus = null;
    if (pick && !hot && S.lines && M && S.res && !held()) {
      const m = S.res.metrics.find(q => q.id === pick && q.value != null && q.src === idx), E = m && EXTRA[pick], g = E && E(P, M, m.value);
      if (g) {
        const color = m.range ? COL[tone(m)] || '#fff' : '#fff', aft = S.res.plan && sure() ? endOf(S.res.plan)[m.id] : null, inf = m.range ? { range: m.range, value: m.value, unit: m.unit, db: m.db, after: aft != null && Math.abs(aft - m.value) >= 0.5 ? aft : null } : null, text = (m.est || m.approx ? '~' : '') + m.text.split(' · ')[0], base = notes.length;
        bold(true);
        if (g.arc) { const [v, a, b] = g.arc, r = LOOK.arcR(u, 46, 0.5, [v, a], [v, b]), w = wedge(v, a, b, r, color), h = w.a1 + w.d / 2, U = q => ({ x: q.x / u, y: q.y / u }); if (id0(pick)) line(v, a, ref, 0.9, [3, 3]);
          note({ x: v.x + Math.cos(h) * r * u, y: v.y + Math.sin(h) * r * u }, NAME[pick], text, color, inf, { v: U(v), a1: w.a1, d: w.d, r, arms: [[U(a), id0(pick)], [U(b), false]] }, pick); }
        else { if (g.ref) line(g.ref[0], g.ref[1], ref, 0.9, [3, 3]); line(g.hot[0], g.hot[1], color, 2.6); note(g.at || mid2(g.hot[0], g.hot[1]), NAME[pick], text, color, inf, null, pick); }
        bold(false); if (notes.length > base) plus = notes.pop();
      }
    }
    // kafelki: miejsca i odnośniki (pod szkieletem i punktami)
    let at = null, pts = null;
    if (notes.length || plus) {
      notes.forEach(sizeTile); pts = []; for (const id in P) if (P[id] && P[id].x != null) pts.push(P[id].x / u, P[id].y / u);
      const V = region, env = { x0: Math.max(V.x0, 0) / u, y0: Math.max(V.y0, 0) / u, x1: Math.min(V.x1, ph.w) / u, y1: Math.min(V.y1, ph.h) / u, caps: LOOK.caps(P, M && M.f, u).concat(extra), pts };
      at = !notes.length ? [] : live ? layTiles(notes, env, u, idx) : FITT.place(notes, env, null);
      const fix = notes.map((n, i) => { FITT.ready(n); const X = at[i].x, Y = at[i].y, B = FITT.attach(n, X, Y), Q = FITT.aim(n, B, pts); return { X, Y, W: n.w, H: n.h, Ax: Q.x, Ay: Q.y, Bx: B.x, By: B.y, B, Q }; });
      if (plus) { sizeTile(plus); FITT.ready(plus); const q = layExtra(plus, env, u, idx + '|' + pick + '|' + fix.map(f => `${f.X | 0},${f.Y | 0}`).join(), fix), B = FITT.attach(plus, q.x, q.y); at = at.concat(q); fix.push({ B, Q: FITT.aim(plus, B, pts) }); notes.push(plus); }
      notes.forEach((n, i) => { const { B, Q } = fix[i]; n.end = { x: Q.x * u, y: Q.y * u }; bold(n === hot); leader(B, FITT.stub(B), n.end, n.color); }); bold(false);
      if (hot) hot.key += '|hl';
    }
    if (live) S.pickAt = hot ? { x: hot.p.x * u, y: hot.p.y * u } : null;
    if (body) body();
    // punkt, którego nie da się potwierdzić: gdzie wyszedł w jednym i w drugim przebiegu
    if (live && S.chk && S.chk.W && S.chk.bad) for (const q of S.chk.bad) if (q.i === idx && q.pa && q.pb) { line(q.pa, q.pb, COL.warn, 1.2, [3, 3]); for (const p of [q.pa, q.pb]) ring(p, 7 * u, COL.warn, 1.4, [3, 3]); }
    // punkty: pewne — pełne, z modelu i jeszcze nietknięte — puste w środku; małe, żeby nie zasłaniały zdjęcia, a pod myszą, przy
    // przesuwaniu i wybrany — większe (prośba właściciela 22.12)
    for (const d of defs(ph)) {
      const p = P[d.id]; if (!p) continue;
      const r = point(p, COL[d.g], p.auto, d.id === sel || (live && (d.id === S.hover || (drag && drag.id === d.id))));
      if (d.id === sel) { c.beginPath(); c.arc(p.x, p.y, (r + 4) * u, 0, 7); c.lineWidth = 1.6 * u; c.strokeStyle = '#fff'; c.stroke(); } // nazwa i przyciski — w pasku nad zdjęciem
    }
    notes.forEach(n => leaderDot(n.end, n.color));
    if (at) notes.forEach((n, i) => {
      if (!live) { c.save(); c.translate(at[i].x * u, at[i].y * u); c.scale(u, u); drawTile(c, n); c.restore(); return; }
      // gotowy obrazek kafelka na pełnych pikselach ekranu — tekst zostaje ostry
      const { k, x, y } = S.view, q = +(dpr * u * k).toFixed(4), img = tileImg(n, q), m = n.hl ? TMH : TM;
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(img, Math.round((at[i].x * u * k + x) * dpr - m * q), Math.round((at[i].y * u * k + y) * dpr - m * q));
    });
  }
  function drawNow() {
    if (drawRaf) { cancelAnimationFrame(drawRaf); drawRaf = 0; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = '#0b1016'; ctx.fillRect(0, 0, cv.width, cv.height);
    const ph = cur(); if (!ph || !VB.W) return;
    const { k, x, y } = S.view, s = dpr * k;
    ctx.setTransform(s, 0, 0, s, dpr * x, dpr * y);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low'; ctx.drawImage(photoAt(ph, s), 0, 0, ph.w, ph.h);
    S.target = null;
    paint(ctx, ph, S.res && S.res.per[S.cur], (VB.W < 520 ? 0.8 : 1) / k, S.cur, S.sel, { x0: -x / k, y0: (VB.top - y) / k, x1: (VB.W - x) / k, y1: (VB.H - VB.bottom - y) / k }, true); // na wąskim ekranie drobniejsze opisy
  }
  // zaznaczenie z listy: gdy przy powiększeniu jego miejsce jest poza ekranem, przesuwam zdjęcie (powiększenie zostaje)
  function showPick() {
    const a = S.pickAt, { k, x, y } = S.view; if (!a) return; const sx = a.x * k + x, sy = a.y * k + y;
    if (sx > 24 && sx < VB.W - 24 && sy > VB.top + 12 && sy < VB.H - VB.bottom - 12) return;
    S.view = { k, x: VB.W / 2 - a.x * k, y: (VB.top + VB.H - VB.bottom) / 2 - a.y * k }; relayout(); draw();
  }
  const loupeEl = $('loupe'), lctx = loupeEl.getContext('2d', { willReadFrequently: true }); // w pamięci procesora, jak samo zdjęcie — mały wycinek kopiuje się od razu
  function loupe(p, sx) {
    const ph = cur(); if (!ph || !p) { if (!loupeEl.hidden) loupeEl.hidden = true; return; }
    const z = Math.max(S.view.k * 3, 1.5), r = 75 / z;
    lctx.fillStyle = '#000'; lctx.fillRect(0, 0, 150, 150);
    lctx.imageSmoothingEnabled = z < 4;
    lctx.drawImage(ph.img, p.x - r, p.y - r, 2 * r, 2 * r, 0, 0, 150, 150);
    lctx.strokeStyle = 'rgba(255,255,255,.9)'; lctx.lineWidth = 1;
    lctx.beginPath(); lctx.moveTo(75, 0); lctx.lineTo(75, 63); lctx.moveTo(75, 87); lctx.lineTo(75, 150); lctx.moveTo(0, 75); lctx.lineTo(63, 75); lctx.moveTo(87, 75); lctx.lineTo(150, 75); lctx.stroke();
    lctx.strokeStyle = '#ff5c5c'; lctx.beginPath(); lctx.arc(75, 75, 3, 0, 7); lctx.stroke();
    if (loupeEl.hidden) loupeEl.hidden = false; loupeEl.classList.toggle('left', sx > VB.W / 2);
  }

  // ── panel ──
  const GROUPS = [['Noga', ['kneeBottom', 'kneeTop', 'kneeBack', 'hipTop', 'kops', 'foot', 'footTop', 'ankleRange', 'axle']], ['Tułów i ręce', ['torso', 'shoulderWrist', 'shoulder', 'elbow']],
    ['Rower', ['saddleH', 'setback', 'tilt', 'drop', 'cockpit', 'stem']], ['Z przodu', ['lKnee', 'rKnee', 'pelvis', 'shoulders', 'hands']]];
  // ── werdykt ──
  // Jedno źródło: R.plan z silnika (plan.js), ten sam rachunek co dla filmu. Na wierzchu „Siodło” i „Kierownica” w milimetrach, zastrzeżenia — w
  // „Szczegółach”. Do 23.12.2026 obok liczył się drugi werdykt, z pojedynczych wzorów, i potrafił przeczyć pierwszemu.
  const mmTxt = v => (v > 0 ? '+' : '') + F.N(v) + ' mm', un = id => id === 'kops' || id === 'drop' ? ' mm' : '°', rngT = r => `${F.N(r[0])}–${F.N(r[1])}°`;
  const onWheels = () => !cfg.trainer && cfg.sub !== 'tri', say = (part, m) => FITPLAN.say(part, m, onWheels()); // na rowerze z kołami w nawiasie, czym to ustawić
  const moved = P => Object.values(P.move).some(Boolean);
  // kąty po werdykcie, a gdy nic nie trzeba zmieniać — po nieobowiązkowej podpowiedzi: cienka kreska na paskach normy (tak samo w GIF-ie z filmu)
  const endOf = P => P.better && !moved(P) ? P.better.after : P.after;
  // podpowiedź dla siodła albo kierownicy: { mv: „10 mm w dół”, gain: „kolano na dole 30 → 35°, środek normy”, short — bez środka normy, ok — kąty już teraz w normie }
  function plusOf(R, part) {
    const b = R.plan.better, g = b && b[part], mv = g && say(part, b.move);
    return mv ? { mv, gain: FITR.gain(g), short: FITR.gain(g, true), ok: g.every(q => { const z = R.metrics.find(x => x.id === q.id && x.value != null); return !z || stOf(z) === 'ok'; }) } : null;
  }
  function verdictRows(R) {
    const P = R.plan, rows = [], det = [], rec = id => R.recs.find(q => q.id === id), mode = R.recs.find(q => q.id === 'mode' && q.split), style = rec('style'), bar = BAR(), L = P && P.locked, q0 = P && P.armFrom != null && S.photos[P.armFrom] && S.photos[P.armFrom].pts, b0 = q0 && q0.bb, nearly = !!(b0 && q0.pedal && (prop(b0) || (b0.cr > 5 ? b0.soft : prop(q0.pedal)))); // nearly — skala kierownicy z niesprawdzonej korby
    const row = (part, label, tail) => { const t = say(part, P.move), plus = plusOf(R, part); if (plus) det.push(`Można lepiej: ${label.toLowerCase()} ${plus.mv} — ${plus.gain}. ${plus.ok ? 'Teraz też jest w normie, więc nie musisz.' : 'Teraz jest na granicy normy.'}`); return { label, text: (t ? (part === 'bar' && nearly ? '~' : '') + t : 'Zostaw') + tail, level: t ? 'warn' : 'ok', change: !!t, plus }; };
    const none = (label, text, why) => ({ label, text, why, level: 'info' }), later = 'Policzę po wyborze';
    // Kierownica na granicy normy (geom.js: near) — zamiast milimetrów prośba o film (decyzja właściciela, 24.12.2026); ile by wyszło, gdyby film pokazał to samo, stoi w „Szczegółach”
    const edge = () => { const N = P.near, t = `${P.move.su ? 'po zmianie siodła ' : ''}${N.out.map(o => `${low(o.id)} ${F.N(o.value)}° przy normie ${rngT(o.range)}`).join(' i ')}`, ch = Object.keys(N.after).filter(k => Math.round(P.after[k]) !== Math.round(N.after[k])).map(k => `${low(k)} ${F.N(P.after[k])} → ${F.N(N.after[k])}${un(k)}`).join(', ');
      det.push(`Gdy film pokaże to samo: ${bar.toLowerCase()} ${say('bar', N.move)}${ch ? ` (${ch})` : ''}.`);
      return { label: bar, text: `Na granicy, sprawdź filmem${P.elbowTip ? ' z ugiętymi łokciami' : ''}`, level: 'warn', near: true, why: `${t[0].toUpperCase() + t.slice(1)}${P.norm ? ` (liczone przy łokciu ${F.N(P.norm.elbow)}°)` : ''}, a zdjęcie ma dokładność 2–3°.` }; };
    if (mode) rows.push({ label: 'Najpierw wybierz', text: 'Zdjęcie w bezruchu czy z jazdy?', level: 'info', actions: mode.actions });
    const blind = S.photos.findIndex(p => p.kind === 'side' && !p.demo && !p.busy && !p.lm && !Object.keys(p.pts).length); // model nie znalazł człowieka i nikt nie postawił punktów
    if (blind >= 0) rows.push({ label: 'Najpierw sprawdź', text: `Nie widzę osoby na zdjęciu ${blind + 1}`, level: 'info', why: 'Usuń je albo zaznacz punkty ręcznie.' });
    const chk = R.recs.find(q => q.group === 'Pomiar' && q.id !== 'mode' && !(blind >= 0 && q.id === 'noscale')), low1 = chk && chk.id === 'pose' && S.photos[chk.src] && S.photos[chk.src].pts;
    if (chk) rows.push({ label: 'Najpierw sprawdź', text: chk.title, level: 'info', actions: chk.actions, go: low1 ? [chk.src, low1.shoulder && low1.hip && low1.shoulder.y > low1.hip.y ? 'shoulder' : 'hip'] : null });
    // Kierownica o 7 cm wyżej albo mostek krótszy o 7 cm to nie jest ustawienie roweru, tylko znak, że coś jest nie tak ze zdjęciem albo z wybranym stylem
    if (P && !L.bar && onWheels() && (Math.abs(P.move.bu) > 40 || Math.abs(P.move.bf) > 30) && !(chk && chk.id === 'big')) rows.push(none('Najpierw sprawdź', 'Duża zmiana kierownicy', `Sprawdź na zdjęciu bark, łokieć i nadgarstek, chwyt i rodzaj roweru (teraz: ${SUB_NAME[cfg.sub]}).`));
    if (sideGroups(null, o => camOf(o) === activeCam()).some(twoGrips)) rows.push(none('Najpierw sprawdź', 'Zdjęcia są w dwóch chwytach', 'Kierownicę oceniam na klamkomanetkach, więc usuń zdjęcia w innym chwycie.'));
    rows.push(P && !L.height ? row('saddle', 'Siodło', '') : mode ? none('Siodło', later) : L && L.why === 'legfit' ? none('Siodło', 'Najpierw sprawdź zdjęcia') : noSaddle(R));
    rows.push(P && !L.bar ? P.near ? edge() : row('bar', bar, FITPLAN.elbows(P, onWheels())) : mode || style ? none(bar, later) : none(bar, 'Brak pomiaru', 'Potrzebne bark, łokieć i nadgarstek, a do skali suport i oś pedału.'));
    if (!P) return { rows, det };
    const ang = (o, ids) => ids.filter(k => o[k] != null).map(k => `${low(k)} ${F.N(o[k])}${un(k)}`).join(', '), out = k => P.norm && P.norm.after[k] != null ? P.norm.after[k] : P.after[k];
    if (nearly && (P.move.bf || P.move.bu)) det.push(`„~” przy milimetrach: suport i oś pedału nie są sprawdzone, więc skala jest z ${cfg.inseam ? 'przekroku' : 'typowej długości nogi (85 cm). U osoby niskiej albo wysokiej myli się o 10–15% — pomaga wpisany przekrok'}.`);
    if (P.armsLock) det.push(`Bark do nadgarstka ${F.N(P.armsLock.value)}° zostaje pod normą ${rngT(P.armsLock.range)}: ręce są prawie proste, więc dalej kierownicy nie przesuwam, a niżej prawie nie zmienia tego kąta, tylko pochyla tułów.`);
    if (P.reach != null) det.push(`Dalej do przodu kierownicy nie przesuwam: ręce mają ok. ${F.N(P.reach)} mm zapasu, zanim łokcie będą prawie proste.`);
    if (P.norm) det.push(`Łokieć jest poza normą, więc kierownicę liczę tak, jakby miał ${F.N(P.norm.elbow)}° (najbliższa granica normy): ${ang(P.norm.now, ['torso', 'hipTop', 'shoulderWrist'])}. Ugięcie rąk to Twój wybór, nie ustawienie roweru.`);
    if (P.foot && Math.abs(P.foot.now - P.now.kneeBottom) >= 1) det.push(`Stopa na dole ma ${F.N(P.foot.value)}° (${P.foot.value < 0 ? 'pięta niżej niż palce' : 'palce mocno w dół'}), a to ${P.foot.value < 0 ? 'prostuje' : 'zgina'} kolano. Wysokość siodła liczę więc przy typowym ułożeniu stopy (${F.N(P.foot.to)}°): kolano na dole ${F.N(P.foot.now)}° zamiast ${F.N(P.now.kneeBottom)}°.`);
    if (P.elbowTip) det.push(`Łokieć ${F.N(P.after.elbow)}° jest prawie prosty (norma ${rngT(R.style.elbow)}). Rozluźnij barki i lekko ugnij łokcie${onWheels() || P.armsLock || P.near ? '.' : '; jeśli nie da się tak jechać, przesuń kierownicę 10 mm do tyłu.'}`);
    if (moved(P)) { const ids = Object.keys(P.after).filter(k => Math.round(P.now[k]) !== Math.round(P.after[k])); if (ids.length) det.push(`Po zmianach${P.norm ? ' (łokcie jak teraz)' : ''}: ${ids.map(k => `${low(k)} ${F.N(P.now[k])} → ${F.N(P.after[k])}${un(k)}`).join(', ')}.`); }
    // jak na wydruku filmu: bez tego „kolano na dole 51 → 44°” przy normie do 40° wyglądało na za mały ruch (w jeździe zapowiedź zostaje poza normą w ponad połowie ruchów siodła)
    if (P.move.su && P.geo.kneeBottom != null && Math.abs(P.after.kneeBottom - P.geo.kneeBottom) >= 1) det.push(`Siodło liczę na środek normy, a w jeździe kolano na dole oddaje średnio ok. ${Math.round(100 * FITPLAN.RESP.kneeBottom)}% tego, co wychodzi z geometrii (10 mm to ok. 3°), więc po zmianie może nie dojść do środka. To nie powód, żeby dodawać milimetry.`);
    const left = P.out.filter(k => !(P.near && P.near.out.some(o => o.id === k)));
    if (left.length) det.push(`Zostaje poza normą${P.norm ? ` (przy łokciu ${F.N(P.norm.elbow)}°)` : ''}: ${left.map(k => `${low(k)} ${F.N(out(k))}${un(k)}`).join(', ')}.`);
    // zdjęcie w bezruchu: o kolanie w jeździe mówi tylko w przybliżeniu (geom.js, DEADBAND.still)
    const kb1 = (example() || cfg.dynamic === false) && !L.height && R.metrics.find(q => q.id === 'kneeBottom' && q.value != null);
    if (kb1) det.push(kb1.ride ? `Kolano na dole jest przeliczone na jazdę: na zdjęciu ${F.N(kb1.ride.photo)}° przy stopie ${F.N(kb1.ride.foot)}°, a w jeździe stopa ma ${F.N(kb1.ride.to)}°.` : `Zdjęcie w bezruchu mówi o kolanie w jeździe tylko w przybliżeniu (różnica u jednych to 3°, u innych 13°), więc siodło ruszam dopiero ponad ${F.N(kb1.db)}° poza normą. ${cfg.dynamic === false && cfg.footRide != null ? `Wpisanej stopy w jeździe (${F.N(cfg.footRide)}°) nie użyłem: do tego potrzebne jest zdjęcie z pedałem na dole, na którym widać piętę i palce.` : 'Pewniejsza jest klatka z jazdy albo wpisana „Stopa w jeździe”.'}`);
    if (!L.height && R.style.kops && !style) det.push('Siodło przód–tył zostaje. Kolano nad pedałem jest tylko do wglądu: przesunięcie siodła prawie nie zmienia docisku rzepki, a żadne badanie nie wskazuje najlepszego położenia.');
    if (moved(P)) det.push('Przestaw wszystko naraz, zrób nowe zdjęcia i dokoryguj mniejszymi krokami.');
    return { rows, det };
  }
  // Dlaczego nie ma siodła i co z tym zrobić. Zdjęcie z pedałem na dole zwykle jest, tylko strona nie jest pewna suportu i osi pedału (na 20 obcych
  // osobach u co trzeciej) — do 24.12.2026 prosiła wtedy o zdjęcie, które już miała.
  function noSaddle(R) {
    const k = R.metrics.find(q => q.id === 'kneeBottom' && q.value != null && q.src != null), M = k && R.per[k.src], pts = k && S.photos[k.src].pts, at = pts && (['bb', 'pedal'].find(id => !pts[id] || pts[id].auto) || 'bb');
    if (M && M.rough && (M.rough.crank || !M.mm)) return { label: 'Siodło', text: 'Sprawdź suport i oś pedału', level: 'warn', go: [k.src, at], why: 'Z nich liczę milimetry. Przeciągnij punkt na miejsce albo zatwierdź „Dobrze”.' };
    const i = S.photos.findIndex((p, j) => p.kind === 'side' && !p.demo && R.per[j] && R.per[j].kind === 'skip' && F.sideMetrics(ptsOf(p), cfg, p.phase).phase === 'bottom');
    if (i >= 0) return { label: 'Siodło', text: `Otwórz zdjęcie ${i + 1}`, level: 'info', go: [i, ''], why: 'Tam pedał jest na dole, ale kadr jest inny, więc liczę je osobno.' };
    return { label: 'Siodło', text: 'Brak pomiaru', level: 'info', why: 'Dodaj zdjęcie z boku z pedałem na dole.' };
  }
  // zamiast werdyktu, gdy zdjęcie i jego odbicie nie zgadzają się: który punkt poprawić (każdy raz, najwyżej trzy)
  function badRows(bad) {
    const seen = new Set(), rows = [];
    for (const q of bad) {
      const key = q.i + ':' + q.at; if (seen.has(key)) continue; seen.add(key); const same = bad.filter(z => z.i === q.i && z.at === q.at && z.id), d = F.SIDE_PTS.find(z => z.id === q.at);
      rows.push({ label: 'Popraw punkt', text: `${d ? d.name : 'Punkty'}, zdjęcie ${q.i + 1}`, level: 'warn', go: q.at ? [q.i, q.at] : null,
        why: q.why === 'one' ? 'Model widzi sylwetkę tylko z jednej strony (wprost albo w lustrze) — ustaw punkty ręcznie' : `${q.why === 'look' ? 'Model widzi go w dwóch miejscach' : 'W odbiciu wychodzi gdzie indziej'}: ${same.map(z => `${low(z.id)} ${F.N(z.a)} albo ${F.N(z.b)}${un(z.id)}`).join(', ')}` });
    }
    return { bad: true, rows: rows.slice(0, 3), det: ['Werdykt pokażę, gdy zdjęcie i jego odbicie dadzą to samo. Ustaw wskazany punkt na stawie (dwa przerywane kółka pokazują, gdzie wyszedł w obu przebiegach) albo zatwierdź go przyciskiem „Dobrze”, jeśli leży na miejscu. Sprawdzenie policzy się od razu.'] };
  }
  // co i jak zostało sprawdzone — do „Szczegółów”
  function chkText() {
    const C = S.chk; if (!C || !C.W) return [];
    const o = [], g = S.photos.filter(p => p.kind === 'side' && !p.demo && p.raw), rt = (p, k) => p.raw[k] && p.raw[k].rt; // rt — punkt z drugiego, dokładniejszego modelu
    if (g.length && !g.some(p => rt(p, 'knee') || rt(p, 'wrist'))) o.push(`${lite ? 'Na tym urządzeniu zabrakło pamięci na dokładniejszy model ręki i nogi' : 'Dokładniejszy model ręki i nogi się nie wczytał'}, więc liczę samym podstawowym: łokieć, nadgarstek, kolano i biodro mogą leżeć 2–4 cm obok stawu. ${lite ? 'Popraw je na zdjęciach albo otwórz stronę na komputerze.' : 'Odśwież stronę i dodaj zdjęcia jeszcze raz przy dobrym zasięgu.'}`);
    else { const w = g.filter(p => !rt(p, 'knee') && p.pts.knee && p.pts.knee.auto).map(p => S.photos.indexOf(p) + 1); if (w.length) o.push(`Na zdjęciu ${w.join(', ')} dokładniejszy model nie był pewny nogi — sprawdź tam kolano i kostkę.`); }
    if (C.note) { const t = m => `siodło ${say('saddle', m) || 'zostaje'}, ${BAR().toLowerCase()} ${say('bar', m) || (cfg.sub === 'tri' ? 'zostają' : 'zostaje')}`; o.push(`Zdjęcia dały: ${t(C.note.a)}; ich odbicia: ${t(C.note.b)}. Kąty są zgodne, więc biorę to, co potwierdzają oba przebiegi.`); }
    if (C.deg != null) o.push(`Podwójne sprawdzenie w lustrze: różnica do ${agreeTxt(C)}${C.top ? `; dwa spojrzenia modelu na to samo zdjęcie do ${F.N(C.top.d, 1)}° (${low(C.top.id)})` : ''}. Błędu, który jest taki sam po obu stronach, to nie wyłapie, więc rzuć okiem na punkty.`);
    return o;
  }
  // dla kogo i dla jakiego roweru są te liczby — korba, przekrok i rodzaj roweru zostają z poprzedniej wizyty, więc stoją przy werdykcie
  const countedFor = () => [bikeName().replace(' — ', ', '), example() ? 'w bezruchu' : cfg.dynamic == null ? '' : cfg.dynamic ? 'z jazdy' : 'w bezruchu', `korba ${F.N(cfg.crank, cfg.crank % 1 ? 1 : 0)} mm`, cfg.inseam ? `przekrok ${F.N(cfg.inseam, cfg.inseam % 1 ? 1 : 0)} cm` : '', S.res && S.res.metrics.some(m => m.ride) ? `stopa w jeździe ${F.N(cfg.footRide)}°` : ''].filter(Boolean).join(' · '); // stopa — tylko gdy naprawdę weszła do rachunku
  const agreeTxt = C => `${F.N(Math.max(0.1, C.deg), 1)}°${C.mm ? ` i ${F.N(C.mm)} mm` : ''}`;
  // Co pokazać: postęp, prośbę o poprawkę albo werdykt. wait — jeszcze liczę, bad — bez wyniku (panel i raport tak samo)
  function verdict(R) {
    const C = S.chk;
    if (held()) return { wait: true, rows: [{ label: C.st === 'load' ? 'Liczę zdjęcia' : 'Sprawdzam w lustrze', text: C.st !== 'load' ? 'liczę odbicia zdjęć…' : C.n > 1 ? `${Math.min(C.i, C.n)} z ${C.n}` : 'chwilę…', level: 'info' }], det: [] };
    if (C && C.fail) return { bad: true, rows: [{ label: 'Bez wyniku', text: 'Wczytaj zdjęcia jeszcze raz', level: 'warn', why: 'Drugi przebieg, na zdjęciach odbitych w lustrze, się nie policzył, a bez niego nie podaję werdyktu.' }], det: [] };
    if (C && C.bad && C.bad.length) return badRows(C.bad);
    const V = verdictRows(R); V.det = V.det.concat(chkText()); return V;
  }
  const ARC = { kneeBottom: 'knee', kneeTop: 'knee', hipTop: 'hip' }; // pomiar → łuk na zdjęciu
  function photoLabel(ph, i) {
    if (ph.kind === 'front') return 'Przód';
    const M = S.res && S.res.per[i];
    return 'Bok' + (M && (M.phaseSure || ph.phase !== 'auto') ? ' · pedał ' + F.PHASES[M.phase] : '');
  }
  // Do strony wpisuję tylko to, co się zmieniło — przeglądarka nie przelicza wtedy układu całego panelu ani nie dekoduje od nowa miniatur
  const HTML = new WeakMap();
  // Po podmianie treści fokus wraca na ten sam przycisk (punkt, kafelek, „Dobrze”) — inaczej klawiatura i czytnik ekranu zaczynają od góry strony
  const keepFocus = (el, fn) => { const a = document.activeElement, k = a && a !== el && el.contains(a) ? ['id', 'i', 'act', 'go', 'set'].filter(q => a.dataset[q] != null).map(q => `[data-${q}="${CSS.escape(a.dataset[q])}"]`).join('') : ''; fn(); if (k && !el.contains(document.activeElement)) { const b = el.querySelector(k); if (b) b.focus({ preventScroll: true }); } };
  const put = (el, h) => { if (HTML.get(el) === h) return; HTML.set(el, h); keepFocus(el, () => { el.innerHTML = h; }); };
  const txt = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  // lista kątów kafelek po kafelku: gdy skład listy jest ten sam, podmieniam tylko te, w których zmieniła się treść
  let MET = null;
  function putCells(el, groups) { // groups: [[nazwa, [html kafelka, …]], …]
    const shape = groups.map(([n, c]) => n + c.length).join('|'), cells = groups.flatMap(g => g[1]);
    if (!MET || MET.shape !== shape) {
      el.innerHTML = groups.map(([, c]) => `<div class="gw">${c.join('')}</div>`).join(''); MET = { shape, cells, els: [...el.querySelectorAll('.gw > *')] }; return;
    }
    cells.forEach((h, i) => { if (h === MET.cells[i]) return; const t = document.createElement('template'); t.innerHTML = h; const q = t.content.firstElementChild; MET.els[i].replaceWith(q); MET.els[i] = q; });
    MET.cells = cells;
  }
  function renderPanel() {
    const ph = cur(), R = S.res, any = S.photos.length > 0;
    $('empty').hidden = any; $('strip').hidden = $('low').hidden = !any; $('tools').hidden = !any; $('save-png').hidden = !any; $('copy').hidden = !any;
    const cams = sideCams(), act = activeCam(), camNo = p => cams.length > 1 && p.kind === 'side' ? ` · ust. ${cams.indexOf(camOf(p)) + 1}` : '';
    put($('photos'), S.photos.map((p, i) => `<button type="button" class="bf-photo${cams.length > 1 && p.kind === 'side' && camOf(p) !== act ? ' oth' : ''}" data-i="${i}" title="${esc(p.name)}${cams.length > 1 ? ' — inne ustawienie aparatu liczę osobno' : ''}"><img src="${p.thumb}" alt=""><span>${esc(photoLabel(p, i) + camNo(p))}</span><i data-x="${i}" title="Usuń zdjęcie (z klawiatury: Delete)" aria-label="Usuń zdjęcie">×</i></button>`).join(''));
    [...$('photos').children].forEach((b, i) => { const v = String(i === S.cur); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
    { const L = $('photos'), b = L.children[S.cur], x = b ? b.offsetLeft - L.offsetLeft : 0; if (b && S.thumbAt !== ph) { S.thumbAt = ph; if (x < L.scrollLeft || x + b.offsetWidth > L.scrollLeft + L.clientWidth) L.scrollLeft = x - 8; } } // miniatura oglądanego zdjęcia zawsze widoczna
    // które ujęcia już są (położenie korby pewne dopiero po zaznaczeniu suportu i osi pedału albo wskazane ręcznie)
    const have = { bottom: false, front: false, top: false, face: false };
    if (R) R.per.forEach((m, i) => { if (m.kind === 'skip') return; if (m.kind === 'front') have.face = true; else if (m.phaseSure || S.photos[i].phase !== 'auto') have[m.phase] = true; });
    $('cover').hidden = !any;
    put($('cover'), [['bottom', 'bok: pedał na dole'], ['front', 'bok: korba poziomo'], ['top', 'bok: pedał u góry'], ['face', 'z przodu']].map(([k, t]) => `<span class="${have[k] ? 'on' : ''}">${have[k] ? '✓ ' : ''}${t}</span>`).join(''));
    const C = S.chk, V = R && any ? verdict(R) : { rows: [], det: [] }, wait = !!V.wait, vd = V.rows, chg = vd.filter(x => x.change).length, np = S.photos.length;
    txt($('quick'), any ? `${np} ${np === 1 ? 'zdjęcie' : np > 1 && np < 5 ? 'zdjęcia' : 'zdjęć'}` : '');
    txt($('scale-t'), `Zdjęcia ${cfg.sub === 'tri' ? 'w pozycji na lemondce' : cfg.cat === 'mtb' ? 'z rękami na kierownicy' : 'na klamkomanetkach'}. Skala z długości korby, poziom z krawędzi zdjęcia — trzymaj aparat poziomo.`);

    // punkty bieżącego zdjęcia
    $('s-pts').hidden = !ph;
    if (ph) {
      const ds = defs(ph), done = ds.filter(d => ph.pts[d.id]).length;
      txt($('pts-sum'), `${done} z ${ds.length}`);
      for (const b of $('kind').children) b.setAttribute('aria-pressed', b.dataset.v === ph.kind);
      const chip = d => `<button type="button" data-id="${d.id}" style="--c:${COL[d.g]}" class="${!ph.pts[d.id] ? 'todo' : ph.pts[d.id].auto ? 'auto' : ''}" aria-pressed="${d.id === S.sel}" title="${esc(d.hint || '')}">${esc(d.name)}</button>`;
      const body = ds.filter(d => d.g === 'body'), bike = ds.filter(d => d.g === 'bike');
      put($('chips'), `<b>Ciało — z modelu, popraw</b>${body.map(chip).join('')}` + (bike.length ? `<b>Rower — ${bike.some(d => ph.pts[d.id] && ph.pts[d.id].auto) ? 'propozycje, popraw' : 'zaznacz'}</b>${bike.map(chip).join('')}` : ''));
      $('phase-f').hidden = ph.kind !== 'side'; $('phase').value = ph.phase;
      const M = R && R.per[S.cur];
      txt($('phase').options[0], 'rozpoznaj sama' + (ph.kind === 'side' && M && M.v.crankDeg != null ? ` — ${F.PHASES[M.phaseAuto]}, godz. ${F.clock(M.v.crankDeg)}` : ''));
      $('redetect').hidden = !!ph.demo;
    }

    // zalecenia: na górze werdykt — po jednej decyzji dla siodła i kierownicy; uwagi i priorytety zwinięte
    $('s-recs').hidden = !any;
    if (R) {
      const btns = a => a && a.length ? `<div class="bf-acts">${a.map(x => `<button type="button" class="bf-btn" data-set="${esc(JSON.stringify(x.set))}">${esc(x.label)}</button>`).join('')}</div>` : '';
      put($('verdict'), vd.map(x => `<li class="${x.level}"><b>${esc(x.label)}</b><strong>${esc(x.text)}</strong>${x.plus ? `<em>${esc(FITR.glue(`Można lepiej: ${x.plus.mv}, ${x.plus.short}`))}</em>` : ''}${x.why ? `<small>${esc(x.why)}</small>` : ''}${x.go ? `<div class="bf-acts"><button type="button" class="bf-btn" data-go="${x.go.join(':')}">${x.go[1] ? 'Pokaż ten punkt' : 'Pokaż to zdjęcie'}</button></div>` : ''}${btns(x.actions)}</li>`).join(''));
      put($('vd-det'), V.det.map(d => `<p>${esc(FITR.glue(d))}</p>`).join('')); $('vd-more').hidden = !V.det.length;
      txt($('vd-sum'), wait ? '' : V.bad ? C.fail ? '' : 'po poprawce punktu' : vd.some(x => x.near) ? chg ? 'teraz siodło, kierownica po filmie' : 'na razie nic nie zmieniaj' : chg ? 'całość naraz, potem korekty' : vd.some(x => x.plus) ? 'nie musisz nic zmieniać' : vd.every(x => x.level === 'ok') ? 'nic nie zmieniaj' : '');
      { const el = $('chk'), ok = !wait && !V.bad && C && C.deg != null; el.hidden = !ok; if (ok) txt(el, `✓ Zgodne z odbiciem do ${F.N(Math.max(0.1, C.deg, C.top ? C.top.d : 0), 1)}°, obejrzyj punkty`); } // C.deg — dwa przebiegi rachunku, z budowy niemal równe (0,0–0,7°); o pomiarze mówi różnica dwóch spojrzeń modelu (C.top, do 8°)
      { const el = $('vd-for'); el.hidden = wait || !vd.length; if (!el.hidden) txt(el, countedFor()); }
      const recs = R.recs.filter(r => !(r.id === 'mode' && r.split));
      put($('recs'), recs.map(r => `<li class="${r.level}"><small>${esc(r.group)}</small><strong>${esc(r.title)}</strong><p>${esc(r.text)}</p>${btns(r.actions)}</li>`).join('') ||
        (R.allOk ? `<li class="ok"><strong>Pozycja mieści się w normach dla ${esc(R.style.short)}</strong><p>Kąty w normie nie wykluczają bólu. Gdy coś boli, cofnij ostatni wzrost treningu; gdy nie mija albo drętwieje do następnego dnia, idź do fizjoterapeuty lub lekarza.</p></li>` : ''));
      put($('todo'), R.todo.map(t => `<li>${esc(t)}</li>`).join(''));
      const fo = (R.focus || []).filter(f => !f.soft), edge = R.metrics.filter(m => m.zone === 'edge' && !m.est && !(m.range[2] < 0 && m.value < m.range[0])); // nisko w tri ma własną uwagę
      const fmtO = f => `${String(Math.round(f.over * 10) / 10).replace('.', ',')}${f.id === 'kops' ? ' mm' : '°'}`;
      const foH = fo.length ? `<b>Priorytety</b> <small>(waga × przekroczenie ponad martwą strefę)</small><ol>${fo.map(f => `<li><span>${esc(f.label)}</span> <em>${fmtO(f)} ponad · ×${String(f.w).replace('.', ',')}</em></li>`).join('')}</ol>`
        : edge.length ? `<b>Priorytety</b> <small>— nic poza martwą strefą; tuż za granicą normy: ${edge.map(m => esc(low(m.id))).join(', ')}</small>` : '';
      put($('focus'), foH); $('focus').hidden = !foH; $('recs-d').hidden = wait || !!V.bad || !(foH || recs.length || R.todo.length || R.allOk);
      // pomiary
      const by = {}; R.metrics.forEach(m => { by[m.id] = m; });
      // Kąty i normy: nazwa, duża liczba, po strzałce — po poprawce (endOf), pasek strefami (czerwony — poza, żółty — martwa strefa, zielony — norma),
      // gruba ciągła kreska — teraz, cienka przerywana — po poprawce. Skala ta sama co na kafelku na zdjęciu i w GIF-ie (LOOK.scale).
      const groups = []; let shown = 0, okN = 0;
      const sfx = m => m.unit === '°' || m.unit === '%' ? m.unit : ' ' + m.unit;
      const gauge = (m, aft) => { // wartość poza skalą stoi przy brzegu
        const { lo0, hi0, lo, hi, tol, A, B, side } = LOOK.scale(m), X = t => +((clamp(t, A, B) - A) / (B - A) * 100).toFixed(2), z = [];
        if (side < 0) z.push([A, lo, 'warn']); else if (lo0 != null) z.push([A, lo - tol, 'bad'], [lo - tol, lo, 'warn']); z.push([lo, side > 0 ? B : hi, 'ok']); if (hi0 != null && side <= 0) z.push([hi, hi + tol, 'warn'], [hi + tol, B, 'bad']);
        const lim = t => `<span style="left:${X(t)}%">${esc(F.N(t, m.unit === '×' || m.id === 'tilt' ? 1 : 0) + (m.unit === '°' || m.unit === '%' ? m.unit : ''))}</span>`;
        return `<div class="gb" role="img" aria-label="norma ${esc(m.target || '')}">${z.map(([p, q, c]) => `<i class="${c}" style="left:${X(p)}%;width:${(X(q) - X(p)).toFixed(2)}%"></i>`).join('')}` +
          `${lo0 != null ? `<u style="left:${X(lo)}%"></u>` : ''}${hi0 != null ? `<u style="left:${X(hi)}%"></u>` : ''}${aft != null && Math.abs(X(aft) - X(m.value)) > 0.4 ? `<s style="left:${X(aft)}%"></s>` : ''}<b style="left:${X(m.value)}%"></b></div>` +
          `<div class="gr">${lo0 != null ? lim(lo) : ''}${hi0 != null ? lim(hi) : ''}</div>`;
      };
      if (S.pick && !(by[S.pick] && by[S.pick].value != null && by[S.pick].src != null)) S.pick = null;
      const src = m => m.src != null ? ` data-id="${m.id}" data-src="${m.src}" role="button" tabindex="0" aria-pressed="${m.id === S.pick}"` : ''; // dotknięcie pokazuje pomiar na zdjęciu
      const AT = { kneeBottom: '6:00', kneeTop: '12:00', kops: '3:00' };
      const how = m => { const M0 = R.per[m.src], hr = M0 && M0.v.crankDeg != null ? F.clock(M0.v.crankDeg) : null; // skąd liczba, jeśli nie wprost ze zdjęcia
        return m.est ? `oszacowane z godz. ${hr}` : m.conv && hr !== AT[m.id] ? `przeliczone z godz. ${hr}` : m.approx ? 'przybliżone' : ''; };
      for (const [name, ids] of GROUPS) {
        const rows = ids.map(id => by[id]).filter(m => m && m.value != null);
        if (!rows.length) continue;
        const cells = []; groups.push([name, cells]);
        for (const m of rows) {
          const db2 = doubtOf(m.id); if (db2) { shown++; cells.push(`<div class="g info"${src(m)}><div class="gn" title="${esc(m.how)}">${esc(m.label)}</div><div class="gv">${esc(F.N(db2.a))} / ${esc(F.N(db2.b) + sfx(m))}</div>${gauge(m, null)}<div class="gs">niepewne — popraw punkt</div></div>`); continue; }
          shown++; if (stOf(m) === 'ok') okN++;
          const pe = R.plan && sure() ? endOf(R.plan)[m.id] : null, pa = pe != null && Math.abs(pe - m.value) >= 0.5 ? pe : null;
          const tag = m.ev ? `<em class="${m.ev === 'b' ? 'b' : 'p'}" title="${F.EV_SAY[m.ev][1]}">${F.EV_SAY[m.ev][0]}</em>` : '';
          const sub = [how(m), m.pm ? `±${F.N(m.pm)}${m.unit === 'mm' ? ' mm' : m.unit === '°' ? '°' : ''}` : '', m.norm ? `przy łokciu ${F.N(m.norm.elbow)}°: ${F.N(m.norm.value)}°` : '', m.note || ''].filter(Boolean).map(esc).join(' · ');
          if (m.range && (m.range[0] != null || m.range[1] != null)) {
            const foot = [sub, m.w ? `<span title="Waga kąta: jak mocne są dowody i co grozi, gdy jest zły">waga ×${String(m.w).replace('.', ',')}</span>` : '', tag].filter(Boolean).join(' · ');
            cells.push(`<div class="g ${tone(m)}"${src(m)}><div class="gn" title="${esc(m.how)}">${esc(m.label)}</div>` +
              `<div class="gv">${m.est || m.approx ? '~' : ''}${esc(m.text)}${pa != null ? ` <span class="to">→ ${esc(F.N(pa) + sfx(m))}</span>` : ''}</div>` +
              gauge(m, pa) + (m.say ? `<div class="gs say">${esc(m.say)}</div>` : '') + (foot ? `<div class="gs">${foot}</div>` : '') + `</div>`); // say — widać zawsze, także przy kącie w normie
          } else cells.push(`<div class="r"${src(m)}><span title="${esc(m.how)}">${esc(m.label)}${sub ? `<small>${sub}</small>` : ''}</span><b>${m.est || m.approx ? '~' : ''}${esc(m.text)}</b></div>`);
        }
      }
      keepFocus($('met'), () => putCells($('met'), groups)); $('s-met').hidden = wait || !shown;
      const ranged = R.metrics.filter(m => m.value != null && m.range).length;
      txt($('met-sum'), ranged ? `${okN} z ${ranged} w zakresie` : '');
    }

    // wybrany punkt: nad zdjęciem tylko nazwa i przyciski; co to za punkt — w panelu, pod listą punktów
    const hint = $('hint'), d = ph && !ph.busy && S.sel ? defOf(ph, S.sel) : null, p0 = d && ph.pts[d.id], btn = (act, text, title) => `<button type="button" data-act="${act}" title="${esc(title)}">${text}</button>`;
    hint.hidden = !d;
    if (d) put(hint, p0 ? `<b>${esc(d.name)}</b>${p0.auto ? btn('ok', 'Dobrze', 'Punkt leży na miejscu') : ''}${btn('del', 'Usuń', 'Zdejmij punkt (Delete)')}` : `<span>Wskaż: <b>${esc(d.name)}</b></span>${btn('skip', 'Pomiń', 'Nie widać tego punktu')}`);
    const tip = $('pts-tip'), M1 = R && R.per[S.cur]; tip.hidden = !(d && d.hint);
    if (d && d.hint) put(tip, `${ph.kind === 'side' && d.g === 'bike' ? bikeSvg(d.id, M1 && M1.facing < 0) : ''}<span><b>${esc(d.name)}</b>: ${esc(d.hint)}</span>`);
    $('okall').hidden = !(ph && !ph.busy && defs(ph).some(x => ph.pts[x.id] && ph.pts[x.id].auto));
    status();
    cv.classList.toggle('place', !!(ph && S.sel && !ph.pts[S.sel]));
    $('undo').disabled = !hist.some(h => h.gone || S.photos.includes(h.ph));
  }
  // schemat roweru z zaznaczonym miejscem punktu — odwrócony, gdy rower na zdjęciu jedzie w lewo
  const SPOT = { bb: [52, 52], pedal: [61, 62], saddleBack: [35, 20], saddleNose: [53, 21], stemBase: [81, 20], bar: [92, 18] };
  function bikeSvg(id, flip) {
    const p = SPOT[id]; if (!p) return '';
    return `<svg viewBox="0 0 120 72" width="124" height="74" aria-hidden="true"><g${flip ? ' transform="translate(120 0) scale(-1 1)"' : ''} fill="none" stroke="#c3cad6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
      '<circle cx="26" cy="50" r="18"/><circle cx="94" cy="50" r="18"/>' +
      '<path d="M26 50 52 52 44 25 26 50M44 25 83 25M52 52 85 32M83 21 86 33 94 50"/>' +
      '<path d="M44 25 43 21M35 20 53 21" stroke-width="3"/><path d="M81 20 92 18c6 0 7 3 6 9" stroke-width="2.6"/>' +
      '<circle cx="52" cy="52" r="5"/><path d="M52 52 61 62M57 62h8" stroke-width="2.6"/>' +
      `<circle cx="${p[0]}" cy="${p[1]}" r="7.5" stroke="#ffc233" stroke-width="1.6"/><circle cx="${p[0]}" cy="${p[1]}" r="3.6" fill="#ffc233" stroke="#fff" stroke-width="1.2"/></g></svg>`;
  }
  // kolor: tuż za normą, w martwej strefie (m.db) — żółty, dalej — czerwony; pomiar tylko do wglądu (soft) poza normą jest szary. Tak samo na
  // liście, na zdjęciu i w animacji.
  const ZONE = { ok: 'ok', edge: 'warn', out: 'bad' }, stOf = m => m.zone ? ZONE[m.zone] : m.status, tone = m => m.soft && stOf(m) !== 'ok' ? 'info' : stOf(m);
  // Jedno ustawienie aparatu = jedna skala: promień korby w pikselach (cr) ten sam na wszystkich zdjęciach z boku. Bez tego ta sama
  // wysokość siodła wychodziła 690 mm na dwóch zdjęciach i 713 mm na trzecim (klatki z filmu 7, 22.12) — suport skopiowany bez cr
  // albo przeliczony z osi pedału tylko na części zdjęć. Pierwszeństwo: okrąg przez osie pedału wskazane ręcznie, suport postawiony
  // ręcznie, dopasowanie buta, mediana. Osie pedału z propozycji wracają na wspólny okrąg.
  function syncScale() {
    for (const g of sideGroups(null, o => o.pts.bb)) {
      const bbs = g.map(o => o.pts.bb), sh = S.shoes[camOf(g[0])], ok = b => b && b.cr > 5;
      const ref = bbs.find(b => b.ped && ok(b)) || bbs.find(b => !b.auto && !b.shared && ok(b)) || bbs.find(b => !b.auto && ok(b));
      const cr = ref ? ref.cr : sh && sh.R && sh.R.r > 5 ? sh.R.r : bbs.some(ok) ? median(bbs.filter(ok).map(b => b.cr)) : null;
      if (!(cr > 5)) continue;
      for (const o of g) {
        if (Math.abs((o.pts.bb.cr || 0) - cr) < 0.01) continue;
        o.pts.bb = Object.assign({}, o.pts.bb, { cr });
        if (o.pts.pedal && o.pts.pedal.auto) Object.assign(o.pts.pedal, crankLock(o, o.pts.pedal));
      }
    }
  }
  // Pełne przeliczenie (update) — po zakończonej zmianie. Podczas przeciągania punktu (light) najwyżej raz na klatkę: kąty i rysunek na
  // zdjęciu na bieżąco, a panel z listą kątów co ok. 0,15 s — jego przebudowa kosztuje najwięcej, a i tak nikt nie czyta go w ruchu.
  let liveRaf = 0, panelT = 0, panelAt = 0, calcMs = 0, calcAt = 0;
  function live() {
    if (!liveRaf) liveRaf = requestAnimationFrame(now => {
      liveRaf = 0; if (drag && drag.lp) loupe(...drag.lp);
      if (now - calcAt >= 2 * calcMs) compute(true); else live(); // na wolnym telefonie rachunek co drugą–trzecią klatkę, a punkt i tak idzie za palcem
      drawNow(); if (!panelT) panelT = setTimeout(() => { panelT = 0; panelAt = performance.now(); renderPanel(); animSetup(); }, Math.max(0, panelAt + 150 - performance.now()));
    });
  }
  const refresh = () => { renderPanel(); draw(); }; // samo zaznaczenie albo inne zdjęcie z tego samego ustawienia aparatu — wynik od tego nie zależy
  function update(light) {
    if (light) { live(); return; }
    cancelAnimationFrame(liveRaf); liveRaf = 0; clearTimeout(panelT); panelT = 0;
    compute(); relayout(); renderPanel(); draw(); animSetup(); playSync();
  }
  // Sam przykład to rysunek w bezruchu, cokolwiek jest wybrane. „Stopa w jeździe” z poprzedniej wizyty liczy się w nim dopiero po wyborze „W bezruchu” — wcześniej pole jest ukryte,
  // a do 24.12.2026 zapamiętane −8° dawało przykładowi „siodło 40 mm w dół” bez słowa, skąd to
  const example = () => S.photos.length > 0 && S.photos.every(o => o.demo), exampleCfg = () => example() ? { dynamic: false, footRide: cfg.dynamic === false ? cfg.footRide : null } : null;
  // pomiary i werdykt ze zdjęć bieżącego świata (zdjęcia albo ich odbicia); pt — skąd brać punkty (lookCheck podstawia jedno ze spojrzeń modelu)
  function analyzeNow(pt, extra) {
    // z dopasowanego buta: prawdziwy obrót stopy w całym obrocie (z 3–4 zdjęć) — przeliczenie kolana u góry i na dole bez typowej stopy
    const FR = {};
    for (const [c, sh] of Object.entries(S.shoes)) if (sh && sh.R && sh.R.per && sh.R.per.length >= 3) {
      const th = FITS.periodic(sh.R.per.map(q => q.deg), sh.R.per.map(q => q.footRot));
      FR[c] = { sh, fn: deg => -sh.facing * th(deg) }; // obraz → układ roweru (oś y w górę, x w kierunku jazdy)
    }
    // dwa ustawienia aparatu (np. stara i nowa sesja): liczę tylko to ze zdjęcia, które oglądasz — mieszanie dawało kolano z jednej
    // sesji, a biodro z drugiej
    const act = activeCam(), multi = sideCams().length > 1;
    return F.analyze(S.photos.map(p => { const fr = FR[camOf(p)];
      return { kind: multi && p.kind === 'side' && camOf(p) !== act ? 'skip' : p.kind, pts: pt ? pt(p) : ptsOf(p), phase: p.phase, footRot: fr && fr.sh.photos.includes(p) ? fr.fn : null }; }), Object.assign({}, cfg, exampleCfg(), extra));
  }
  function compute(light) { // light — w trakcie przeciągania punktu: bez podwójnego sprawdzenia
    const t0 = performance.now();
    pedBB(); syncScale();
    S.res = analyzeNow(); if (!light) checkNow();
    S.col = S.photos.map(() => ({})); S.rng = S.photos.map(() => ({})); // kolor łuku i zakres do paska normy przy nim
    const PA = S.res.plan && sure() ? endOf(S.res.plan) : {};
    for (const m of S.res.metrics) if (m.src != null && !m.est && m.value != null && m.range) {
      const k = ARC[m.id] || m.id, a = PA[m.id]; S.col[m.src][k] = tone(m);
      S.rng[m.src][k] = { range: m.range, value: m.value, unit: m.unit, db: m.db, after: a != null && Math.abs(a - m.value) >= 0.5 ? a : null, doubt: doubtOf(m.id) };
    }
    calcAt = performance.now(); calcMs = calcAt - t0;
  }

  // ── podwójne sprawdzenie w lustrze (prośba właściciela 22.12) — jak lustro.js w analizie filmu ──
  // Wynik pokazuję dopiero, gdy zgodzą się trzy rzeczy:
  //  1. dwa spojrzenia modelu pozy na każde zdjęcie, wprost i w lustrze (lookCheck): do wyniku idzie ich średnia, ale gdy są daleko od
  //     siebie, model nie wie, gdzie jest staw — wtedy proszę o ustawienie tego punktu;
  //  2. całe liczenie powtórzone na odbitych zdjęciach (mirrorWorld): suport, but, kąty i ruch siodła i kierownicy;
  //  3. animacja złożona ze zdjęć i animacja złożona z odbić (animCheck).
  // S.chk: { st: 'load' — liczę zdjęcia, 'run' — liczę odbicia, 'done'; W — świat odbicia; ok, deg, mm — wynik; bad — czego nie da się
  // potwierdzić; doubt — te kąty z obiema wartościami; note — dwa różne ruchy przy zgodnych kątach; anim; fail — odbić nie udało się policzyć }. Świat odbicia ma to samo co S i liczą go te same funkcje: na czas ich
  // działania podstawiam go pod S (inWorld). Ręczne poprawki ze zdjęć przechodzą do odbić (syncMirror), więc sprawdzenie jest zawsze aktualne.
  const WKEYS = ['photos', 'ringAt', 'shoes', 'shoeWhyAt', 'shoeWarn', 'anims', 'cur', 'lastCam'];
  function inWorld(W, fn) {
    const keep = {}, q = quiet; for (const k of WKEYS) { keep[k] = S[k]; S[k] = W[k]; } quiet = true;
    try { return fn(); } finally { for (const k of WKEYS) { W[k] = S[k]; S[k] = keep[k]; } quiet = q; }
  }
  const both = fn => { fn(); if (S.chk && S.chk.W) inWorld(S.chk.W, fn); }; // ta sama zmiana na zdjęciach i na ich odbiciach
  const sure = () => !S.chk || !!(S.chk.W && S.chk.ok); // sprawdzone (albo nie ma czego sprawdzać: przykład, same punkty)
  const held = () => !!(S.chk && !S.chk.W); // jeszcze bez podwójnego sprawdzenia — wyniku nie pokazuję
  const mirP = (o, p) => { const q = { x: o.w - p.x, y: p.y }; if (p.shared) q.shared = true; return q; };
  // zdjęcie w odbiciu: punkty z tych samych dwóch spojrzeń modelu (na odbitym zdjęciu zamieniają się rolami), piksele odwracam przy czytaniu
  function mirrorPhoto(o) {
    const m = { id: -o.id, of: o, mem: o.mem, w: o.w, h: o.h, name: o.name, kind: o.kind === 'side' ? 'side' : 'skip', cam: camOf(o), phase: o.phase, pts: {}, skip: Object.assign({}, o.skip), was: {}, busy: false,
      lm: o.lm ? window.FITD.bothSides(null, o.lm) : null, img: { width: o.w, height: o.h, getContext: () => ({ getImageData: (x, y, w, h) => window.FITD.flipX(o.img.getContext('2d', { willReadFrequently: true }).getImageData(o.w - x - w, y, w, h)) }) } };
    if (m.lm && m.kind === 'side') { Object.assign(m.pts, F.fromPose(m.lm, m.w, m.h, 'side')); const q = F.fromPose(m.lm, m.w, m.h, 'side', true); m.raw = { heel: q.heel, toe: q.toe, ankle: q.ankle, knee: q.knee, hip: q.hip, wrist: q.wrist }; }
    if (m.kind === 'side') for (const id in o.pts) if (o.pts[id] && !o.pts[id].auto) { if (m.pts[id]) m.was[id] = m.pts[id]; m.pts[id] = mirP(o, o.pts[id]); }
    return m;
  }
  function* mirrorSteps(m) { // te same kroki i kolejność co w runPose; ciężkie liczenie oddaje prowadzącemu (yield)
    if (m.kind !== 'side') return;
    m.busy = true; autoBike(m); { const p = ringPlan(m); if (p) ringDone(p, yield ['ring', p.q]); }
    if (m.lm) unifyStatic(m);
    if (m.lm && S.ringAt[camOf(m)] && sideGroups(m, o => o.lm, 3).length) { const it = shoePlan(m); let q = it.next(); while (!q.done) q = it.next(yield q.value); shoeDone(q.value, m); }
    finishBike(m); m.busy = false; pedBB(); syncScale();
  }
  async function heavy([op, q], byId) {
    if (!wkBad) try { return await work(op, op === 'ring' ? q : lean(q)); } catch (e) { console.warn('odbicie liczę na stronie:', e.message); }
    await new Promise(ok => setTimeout(ok, 0));
    if (op === 'ring') return window.FITD.ringOf(q.crops, q.hint);
    return shoeRun([op, Object.assign({}, q, { shots: q.shots.map(t => { if (t.E) return t; const o = edgesOf(byId.get(t.id)); return Object.assign({}, t, { E: o.E, G: o.G }); }) })]);
  }
  async function mirrorWorld(alive) {
    const W = { photos: [], ringAt: {}, shoes: {}, shoeWhyAt: {}, shoeWarn: null, anims: {}, cur: S.cur, lastCam: S.lastCam }, src = S.photos.filter(o => !o.demo), byId = new Map();
    for (const o of src) {
      if (o.kind === 'side' && !wkBad && (!wk || o.mem !== wkGen)) try { const bmp = await createImageBitmap(o.img), p = work('prep', { id: o.id, bmp }, [bmp]); o.mem = wkGen; await p; } catch (e) { o.mem = 0; }
      if (!alive()) return null;
      const m = mirrorPhoto(o); byId.set(m.id, m); W.photos.push(m); const it = inWorld(W, () => mirrorSteps(m)); let q = inWorld(W, () => it.next());
      while (!q.done) { const v = await heavy(q.value, byId); if (!alive()) return null; q = inWorld(W, () => it.next(v)); }
    }
    return W;
  }
  // Od nowa, bez wczytywania: po zmianie bezruch–jazda, bok–przód, położenia korby na zdjęciu, po usunięciu zdjęcia. crank — zmieniła się długość korby
  // albo przekrok, więc także suport i korba z propozycji.
  async function recalc(crank) {
    keepCfg(); if (loading) { redo = !!(redo || crank); return; } const L = S.photos.filter(o => o.kind === 'side' && !o.demo && !o.busy); if (!L.length) return mirrorCheck();
    S.chk = { st: 'load', i: 1, n: 1 };
    for (const o of L) { rewind(o); if (crank) for (const k of ['bb', 'pedal']) if (o.pts[k] && o.pts[k].auto && !o.pts[k].fit && !o.pts[k].shoe) { delete o.pts[k]; if (o.own) delete o.own[k]; } autoBike(o); pedalUnderFoot(o); }
    if (crank) for (const g of sideGroups(null, () => true)) ringApply(g);
    unifyStatic(); update(); await shoeGroupBg(); finishBike(null, !crank); await mirrorCheck();
  }
  let chkN = 0;
  async function mirrorCheck() { // po wczytaniu zdjęć i po zmianach, które liczą wszystko od nowa
    const n = ++chkN, alive = () => n === chkN && !S.photos.some(o => o.busy);
    if (!S.photos.some(o => o.kind === 'side' && !o.demo)) { S.chk = null; update(); return; }
    S.chk = { st: 'run' }; update(); let W = null;
    try { W = await mirrorWorld(alive); } catch (e) { console.error(e); if (n === chkN) { S.chk = { st: 'done', W: { photos: [], ringAt: {}, shoes: {}, shoeWhyAt: {}, anims: {} }, fail: true }; update(); } return; }
    if (!W) return; S.chk = { st: 'done', W }; update();
    if (S.chk && S.chk.bad && S.chk.bad.length) { const q = S.chk.bad[0]; toast(q.at && FIX[q.at] ? `Popraw ${FIX[q.at]}${S.photos.length > 1 ? `, zdjęcie ${q.i + 1}` : ''}` : 'Popraw punkty', true); }
  }
  // poprawki ze zdjęć na odbicia: ręczne punkty, cofnięcia, położenie korby, usunięte zdjęcia
  function syncMirror(W) {
    const pair = new Map(W.photos.map(m => [m.of, m])); W.cur = S.cur; W.lastCam = S.lastCam;
    W.photos = S.photos.map(o => pair.get(o) || { of: o, kind: 'skip', w: o.w, h: o.h, pts: {}, skip: {} });
    const todo = new Map(), touch = (m, id) => { const c = camOf(m); if (!todo.has(c) || REFIT.includes(id)) todo.set(c, [m, id]); }; // w każdym ustawieniu raz
    for (const m of W.photos) {
      const o = m.of; if (m.kind !== 'side' || o.kind !== 'side') continue;
      m.phase = o.phase;
      for (const id of new Set(Object.keys(o.pts).concat(Object.keys(m.pts)))) {
        const p = o.pts[id], q = m.pts[id];
        if (p && !p.auto) {
          const z = mirP(o, p); if (q && !q.auto && Math.abs(q.x - z.x) < 0.01 && Math.abs(q.y - z.y) < 0.01) continue;
          if (q && q.auto) m.was[id] = q;
          if (id === 'bb' && q) inWorld(W, () => keepCrank(m, z, q)); // korba jedzie razem z suportem
          m.pts[id] = z; touch(m, id);
        } else if (q && !q.auto) { if (p && m.was[id]) m.pts[id] = m.was[id]; else if (p) m.pts[id] = Object.assign({}, mirP(o, p), { auto: true }); else delete m.pts[id]; touch(m, id); } // cofnięte albo zdjęte
        else if (!p && q) { delete m.pts[id]; touch(m, id); }
      }
      m.skip = Object.assign({}, o.skip);
    }
    for (const [m, id] of todo.values()) inWorld(W, () => follow(m, id));
  }
  // wynik strony w postaci, którą porównuje mirror.js (jak wynik filmu)
  const asFilm = R => ({ positions: [{ kind: 'side', n: 1, spans: [[0, 1]], m: Object.fromEntries(R.metrics.filter(m => m.value != null).map(m => [m.id, { v: m.value }])) }] });
  const FIX = { hip: 'biodro', knee: 'kolano', ankle: 'kostkę', shoulder: 'bark', elbow: 'łokieć', wrist: 'nadgarstek', pedal: 'oś pedału', bb: 'suport' }; // „Popraw …”
  // Dwa spojrzenia modelu pozy: ten sam rachunek z punktami tylko z jednego spojrzenia (suport, but i punkty ustawione ręcznie bez zmian).
  // Gdy kąty za bardzo się różnią, winny jest ten punkt, którego podmiana na drugie spojrzenie najbardziej zmienia kąt.
  const LOOK_K = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
  function lookCheck() {
    const act = activeCam(), g = S.photos.filter(o => o.kind === 'side' && !o.demo && camOf(o) === act && o.two && o.raw), out = []; if (!g.length) return out;
    const P = new Map(g.map(o => [o, [0, 1].map(k => F.fromPose(o.two[k], o.w, o.h, 'side'))])), free = (o, id) => { const q = o.pts[id]; return !!(q && q.auto) && !(id === 'ankle' && F.dist(q, o.raw.ankle) > 0.5); }; // kostka z kształtu buta nie zależy od spojrzenia
    const run = look => { // look(zdjęcie, punkt) — z którego spojrzenia wziąć punkt
      const v = new Map();
      for (const o of g) {
        const pts = Object.assign({}, o.pts), raw = Object.assign({}, o.raw); for (const id of LOOK_K) { const p = P.get(o)[look(o, id)][id]; if (raw[id]) raw[id] = p; if (free(o, id)) pts[id] = Object.assign({}, o.pts[id], { x: p.x, y: p.y }); }
        v.set(o, { pts, raw });
      }
      if (cfg.dynamic !== true) for (const id of ['hip', 'wrist']) { // w bezruchu biodro i nadgarstek są wspólne dla zdjęć
        const L = g.filter(o => free(o, id)); if (L.length < 2) continue;
        const c = { x: median(L.map(o => v.get(o).pts[id].x)), y: median(L.map(o => v.get(o).pts[id].y)) }; for (const o of L) v.get(o).pts[id] = Object.assign({}, o.pts[id], c);
      }
      const sh = S.shoes[act], L = g.map(o => v.get(o)); if (sh && sh.L1 && !legSolve(L, g.map(o => { const j = sh.photos.indexOf(o); return j < 0 ? null : sh.R.per[j].deg; }))) kneeFix(L);
      return Object.fromEntries(analyzeNow(o => v.has(o) ? ptsOf({ kind: 'side', pts: v.get(o).pts }) : ptsOf(o), { plan: false }).metrics.filter(m => m.value != null).map(m => [m.id, m.value]));
    };
    const A = run(() => 0), B = run(() => 1); let top = null;
    for (const id of FITM.MAIN) {
      const m = S.res.metrics.find(q => q.id === id && q.value != null), a = A[id], b = B[id]; if (!m || !m.range || a == null || b == null) continue;
      const d = Math.abs(a - b); if (!top || d > top.d) top = { d, id }; if (d <= FITM.TOL.look[id] * (m.est ? 2 : 1)) continue;
      let best = null; for (const o of g) for (const k of LOOK_K) if (free(o, k)) { const e = Math.abs(run((p, i) => p === o && i === k ? 1 : 0)[id] - a); if (e > 1 && (!best || e > best.e)) best = { e, o, k }; }
      if (best) out.push({ why: 'look', id, a, b, i: S.photos.indexOf(best.o), at: best.k, pa: P.get(best.o)[0][best.k], pb: P.get(best.o)[1][best.k] });
    }
    out.top = top; return out;
  }
  // animacja ze zdjęć i z odbić: noga w całym obrocie co 10°
  function animCheck(sh, shW) {
    if (!sh || !sh.L1 || !sh.hip) return null; if (!shW || !shW.L1 || !shW.hip) return { ok: false, why: 'z odbitych zdjęć nie daje się jej złożyć' };
    let deg = 0, at = 0; for (let d = 0; d < 360; d += 10) { const a = FITS.legAt(sh.R, d, sh.hip, sh.L1, sh.L2, sh.facing).flex, b = FITS.legAt(shW.R, d, shW.hip, shW.L1, shW.L2, shW.facing).flex; if (Math.abs(a - b) > deg) { deg = Math.abs(a - b); at = d; } }
    return { ok: deg <= FITM.TOL.anim, deg, at };
  }
  const doubtOf = id => (S.chk && S.chk.W && S.chk.doubt && S.chk.doubt[id]) || null;
  // punkt, który najbardziej różni oba przebiegi (zdjęcie i jego odbicie) przy danym kącie
  const MIR_AT = { kneeBottom: ['knee', 'hip', 'ankle', 'pedal', 'bb'], kneeTop: ['hip', 'ankle', 'pedal', 'bb'], hipTop: ['hip', 'shoulder', 'ankle', 'pedal'], torso: ['hip', 'shoulder'], shoulderWrist: ['shoulder', 'wrist', 'hip'], kops: ['pedal', 'bb', 'knee', 'hip'] };
  function farPoint(o, m, id) {
    let best = null; if (!o || !m) return null;
    for (const k of MIR_AT[id] || []) { const p = o.pts[k], q = m.pts[k]; if (!p || !p.auto || !q) continue; const z = mirP(m, q), d = F.dist(p, z); if (!best || d > best.d) best = { d, k, pa: { x: p.x, y: p.y }, pb: z }; }
    return best;
  }
  function checkNow() { // przy każdym pełnym przeliczeniu; całość to kilkanaście milisekund
    const C = S.chk; if (!C || !C.W || C.fail) return;
    const W = C.W; syncMirror(W); C.bad = []; C.doubt = {}; C.note = null;
    const here = x => analyzeNow(null, x), there = x => inWorld(W, () => analyzeNow(null, x)), R = S.res, RW = inWorld(W, () => { pedBB(); syncScale(); return analyzeNow(); });
    const val = id => R.metrics.find(q => q.id === id && q.value != null), D = FITM.compare(asFilm(R), asFilm(RW), cfg.dynamic === true ? Object.fromEntries(F.LEG_ANG.map(id => [id, F.DEADBAND.frame])) : null); // klatki z jazdy: noga z dokładnością do 3°
    for (const q of D.bad) { // kolano nad pedałem jest tylko do wglądu — nie wstrzymuje wyniku
      const m = val(q.id), i = m && m.src != null ? m.src : S.cur, z = farPoint(S.photos[i], W.photos[i], q.id); if (q.id === 'kops') continue;
      C.bad.push(Object.assign({ why: 'mirror', id: q.id, a: q.a, b: q.b, i }, z ? { at: z.k, pa: z.pa, pb: z.pb } : null));
    }
    const L = lookCheck(); C.top = L.top; for (const q of L) if (!C.bad.some(z => z.id === q.id)) C.bad.push(q);
    for (const o of S.photos) if (o.one && o.kind === 'side') { const at = ['hip', 'knee', 'shoulder'].find(k => o.pts[k] && o.pts[k].auto); if (at) C.bad.push({ why: 'one', i: S.photos.indexOf(o), at }); }
    for (const q of C.bad) if (q.id) C.doubt[q.id] = q; C.deg = D.deg && D.deg.d; C.mm = D.mm && D.mm.d; C.ok = !C.bad.length; C.anim = animCheck(animModel(), inWorld(W, animModel));
    // Decyzja: ruch i podpowiedź, które potwierdzają oba przebiegi (mirror.js: agree) — ta sama zasada co dla filmu (lustro.js). Bez rachunku w odbiciu nie ma decyzji.
    const P = R.plan, Q = RW.plan; if (!C.ok || !P) return; if (!Q) { S.res = Object.assign({}, R, { plan: null }); return; }
    const pl = q => ({ move: q.list[0], hint: q.list[1], cost: q.cost }), A = FITM.agree(force => (force ? [here({ force }), there({ force })].map(r => r.plan) : [P, Q]).map(pl));
    if (!A.same) C.note = { a: P.move, b: Q.move };
    if (A.common || A.hint.some((v, j) => v !== P.list[1][j])) S.res = here({ force: A.common, hint: A.hint });
  }

  // ── animacja nogi na cały obrót: z dopasowania buta (shoe.js) albo z punktów na zdjęciach (przycisk) ──
  // Model z punktów — gdy buta nie udało się dopasować albo po ręcznych poprawkach: suport i promień korby wspólne, kąt korby z osi
  // pedału, kształt buta (kostka, pięta, palce względem osi pedału) z pierwszego zdjęcia, obrót stopy na każdym zdjęciu — obrót, który
  // najlepiej nakłada te trzy punkty na pierwsze zdjęcie; długości uda i podudzia z dopasowania do kolan ze wszystkich zdjęć.
  const ANIM_K = ['bb', 'pedal', 'hip', 'knee', 'ankle', 'heel', 'toe'];
  function pointsModel(cam) {
    const g = sideGroups(null, o => camOf(o) === cam && ANIM_K.every(k => o.pts[k]))[0] || [];
    if (g.length < 3) return { why: `na co najmniej 3 zdjęciach z boku potrzebne są suport, oś pedału, biodro, kolano, kostka, pięta i palce (komplet jest na ${g.length})` };
    const bb = g[0].pts.bb, r = bb.cr > 5 ? bb.cr : median(g.map(o => F.dist(o.pts.pedal, bb)));
    const fs = g.map(o => o.pts.wrist ? Math.sign(o.pts.wrist.x - o.pts.hip.x) : Math.sign(o.pts.toe.x - o.pts.heel.x)), facing = fs.reduce((a, b) => a + b, 0) < 0 ? -1 : 1;
    const deg = o => ((Math.atan2(facing * (o.pts.pedal.x - bb.x), -(o.pts.pedal.y - bb.y)) * 180 / Math.PI) + 360) % 360;
    const ref = g[0], vec = (o, k) => ({ x: o.pts[k].x - o.pts.pedal.x, y: o.pts[k].y - o.pts.pedal.y });
    const rotOf = o => { let c = 0, d = 0; for (const k of ['ankle', 'heel', 'toe']) { const u = vec(ref, k), v = vec(o, k); c += u.x * v.y - u.y * v.x; d += u.x * v.x + u.y * v.y; } return Math.atan2(c, d) * 180 / Math.PI; };
    const degs = g.map(deg), gaps = degs.flatMap((a, i) => degs.slice(i + 1).map(b => turnDiff(a, b)));
    if (!(Math.max(...gaps) > 60) || gaps.some(v => !(v > 5))) return { why: 'korba musi stać na zdjęciach w różnych położeniach (najlepiej 6:00, 3:00 i 12:00) — sprawdź oś pedału' };
    const R = { bb: { x: bb.x, y: bb.y }, r, tpl: 0, per: g.map((o, j) => ({ deg: degs[j], footRot: rotOf(o) })), shoe: { axle: ref.pts.pedal, ankle: ref.pts.ankle, heel: ref.pts.heel, toe: ref.pts.toe } };
    const rt = g.every(o => o.pts.knee.rt || !o.pts.knee.auto), lf = rt ? { L1: median(g.map(o => F.dist(o.pts.hip, o.pts.knee))), L2: median(g.map(o => F.dist(o.pts.knee, o.pts.ankle))), warn: null } : legFit(g, o => o.pts.knee); // kolana z drugiego modelu widać na każdym zdjęciu równie dobrze
    const fx = FITS.periodic(degs, g.map(o => o.pts.hip.x)), fy = FITS.periodic(degs, g.map(o => o.pts.hip.y));
    return { R, photos: g, facing, L1: lf.L1, L2: lf.L2, hip: d => ({ x: fx(d), y: fy(d) }), ring: R.bb, model: 'points', warn: lf.warn };
  }
  // tor kostki w obrocie korby z modelu buta (dopasowanie albo animacja z punktów) — przerywana linia na zdjęciu: kostka chodzi
  // razem z pedałem, więc na każdym zdjęciu powinna leżeć na tym samym torze
  function anklePath(ph) {
    const a = S.anims[camOf(ph)], M = a && a.photos.includes(ph) ? a : shoeOf(ph);
    if (!M || !M.R || !M.R.shoe || !M.R.per || M.R.per.length < 3 || !window.FITS) return null;
    if (PATHS.has(M.R)) return PATHS.get(M.R);
    const R = M.R, f = M.facing, th = FITS.periodic(R.per.map(q => q.deg), R.per.map(q => q.footRot)), off = { x: R.shoe.ankle.x - R.shoe.axle.x, y: R.shoe.ankle.y - R.shoe.axle.y }, out = [];
    for (let d = 0; d < 360; d += 6) { const t = th(d) * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t), r = d * Math.PI / 180; out.push({ x: R.bb.x + R.r * f * Math.sin(r) + cs * off.x - sn * off.y, y: R.bb.y - R.r * Math.cos(r) + sn * off.x + cs * off.y }); }
    PATHS.set(M.R, out);
    return out;
  }
  const animModel = () => { const c = activeCam(), a = c && S.anims[c]; return a && a.photos.every(o => S.photos.includes(o)) ? a : (c && S.shoes[c]) || null; };
  // Cały kolarz w obrocie korby: noga z modelu (but, suport, długości uda i podudzia), tułów i ręce z tych samych zdjęć. Rysuje go ride.js,
  // ten sam kod co wynik z filmu w skillu bikefit-film: kafelki z normą, na kącie żółtym obraz staje na 3 s, na czerwonym na 7 s z rekomendacją (FITR.STOP).
  const flow = (degs, v) => { // punkt tułowia albo ręki po kącie korby; gdy zdjęcia stoją zbyt blisko siebie, żeby wróżyć resztę obrotu — średnia
    const f = FITS.periodic(degs, v), c = v.reduce((a, b) => a + b, 0) / v.length, e = 1.6 * Math.max(...v.map(q => Math.abs(q - c))) + 2;
    for (let d = 0; d < 360; d += 15) if (!(Math.abs(f(d) - c) <= e)) return () => c; return f;
  };
  function rideSeg(sh) {
    const R = sh.R, g = sh.photos, up = {}, by = {}, own = ptsOf(g[R.tpl] || g[0]), bike = {};
    for (const k of ['shoulder', 'elbow', 'wrist']) { const q = g.map((o, j) => [o.pts[k], R.per[j].deg]).filter(z => z[0]); if (!q.length) break; const x = flow(q.map(z => z[1]), q.map(z => z[0].x)), y = flow(q.map(z => z[1]), q.map(z => z[0].y)); up[k] = d => ({ x: x(d), y: y(d) }); }
    for (const k of ['saddleBack', 'saddleNose', 'stemBase', 'bar']) if (own[k]) bike[k] = own[k];
    const base = d => { const P = FITS.legAt(R, d, sh.hip, sh.L1, sh.L2, sh.facing); P.bb = R.bb; for (const k in up) P[k] = up[k](d); return P; };
    // Przy korbie w położeniu ze zdjęcia linie przechodzą dokładnie przez punkty tego zdjęcia (do 20° w bok różnica od modelu zanika): na
    // postoju widać wtedy, czy któryś punkt nie leży obok stawu
    const fix = g.map((o, j) => { const deg = R.per[j].deg, M = base(deg), p = ptsOf(o), e = {}; for (const k of ['hip', 'knee', 'ankle', 'heel', 'toe', 'pedal', 'shoulder', 'elbow', 'wrist']) if (p[k] && M[k]) e[k] = { x: p[k].x - M[k].x, y: p[k].y - M[k].y }; return { deg, e }; });
    const at = d => { const P = base(d); for (const q of fix) { const a = turnDiff(d, q.deg); if (a >= 20) continue; const w = (1 + Math.cos(Math.PI * a / 20)) / 2; for (const k in q.e) P[k] = { x: P[k].x + w * q.e[k].x, y: P[k].y + w * q.e[k].y }; } P.flex = 180 - F.angle(P.hip, P.knee, P.ankle); return P; };
    if (S.res) for (const m of S.res.metrics) if (m.value != null && m.range && !m.est && !doubtOf(m.id) && !(m.id in by)) by[m.id] = m;
    // liczba w ruchu: przy 6:00 i 12:00 ta sama co na liście kątów (pomiar), pomiędzy — z modelu nogi
    const K = d => at(d).flex, cb = by.kneeBottom ? by.kneeBottom.value - K(180) : 0, ct = by.kneeTop ? by.kneeTop.value - K(0) : cb;
    // rekomendacja na postoju z tego samego rachunku co werdykt i GIF z filmu (ride.js: tip)
    const PL = S.res && S.res.plan, L = PL && PL.locked, E = PL && endOf(PL), V = S.res ? verdictRows(S.res).rows : [], B = PL && PL.better, words = part => PL ? say(part, PL.move) : '';
    const plusFor = id => { for (const [part, name] of [['saddle', 'siodło'], ['bar', BAR().toLowerCase()]]) { const g = B && B[part] && B[part].find(q => q.id === id); if (g) return { text: `${name} ${say(part, B.move)}`, after: g.after }; } return null; };
    return { at, bike, dTop: 0, facing: sh.facing, flex: (d, P) => { const w = (1 - Math.cos(d * Math.PI / 180)) / 2; return P.flex + w * cb + (1 - w) * ct; },
      q: id => by[id] ? { range: by[id].range, unit: by[id].unit, db: by[id].db } : null, value: id => by[id] ? by[id].value : null, after: id => E && E[id] != null ? E[id] : null,
      level: (id, v) => { const m = by[id]; if (!m) return 'info'; const z = Math.abs(v - m.value) < 0.5 ? stOf(m) : ZONE[F.zoneOf(v, m.range, m.unit, m.db)]; return m.soft && z !== 'ok' ? 'info' : z; },
      tip: id => { const m = by[id], seat = id.startsWith('knee') || id === 'kops', q = V.find(z => z.label === (seat ? 'Siodło' : BAR())); if (id !== 'elbow' && (!PL || (seat ? L.height : L.bar))) return [`${q ? q.text : 'Brak pomiaru'}.`, ''];
        return FITR.tip({ id, v: m.value, range: m.range, unit: m.unit, saddle: words('saddle'), bar: words('bar'), arms: !!PL && !!PL.armsLock, near: !!PL && !!PL.near, reach: !!PL && PL.reach != null, pads: cfg.sub === 'tri', wheels: onWheels(), known: !!PL && PL.after[id] != null, after: PL && moved(PL) && PL.after[id] != null ? PL.after[id] : null, plus: plusFor(id), foot: PL && PL.foot ? PL.foot.now : null }); } };
  }
  // Scenę (miejsca kafelków, przyciemnione zdjęcia) składam raz, a potem 30 razy na sekundę tylko linie i kafelki — i tylko wtedy, gdy animację
  // widać na ekranie; na czas gestu, przeciągania punktu i szukania sylwetki staje. Pod liniami leży to zdjęcie, którego korba jest najbliżej.
  const calmAn = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Na postoju zdjęcie wraca do pełnej jasności (lit), a korba stoi tak jak na nim — żeby dało się wyłapać źle postawiony punkt.
  const AN = { src: null, sig: '', sc: null, lit: 0, play: !calmAn(), raf: 0, last: 0, dirty: false, seen: false, late: false, W: 0, deg: 180, gone: 0, free: 360, i: 0, stop: null, left: 0, stops: [] }; // dirty — narysuj raz, nawet gdy zatrzymana; late — do złożenia, gdy pojawi się na ekranie
  const animOn = () => AN.sc && AN.seen && !S.moving && !(drag && drag.moved) && !S.photos.some(o => o.busy);
  function animKick() { if (!AN.raf && (AN.play || AN.dirty) && animOn()) { AN.last = 0; AN.raf = requestAnimationFrame(animFrame); } }
  function animSetup(now) { // now — złóż od razu, choć jej nie widać
    const sh = animModel(), cam = activeCam(), C = S.chk, wait = held(), veto = !wait && C && C.W && C.anim && !C.anim.ok ? C.anim : null;
    const n = cam ? (sideGroups(null, o => camOf(o) === cam)[0] || []).length : 0;
    const has = !!(sh && sh.L1 && sh.hip && window.FITS && sh.photos.every(o => S.photos.includes(o))), ok = has && !wait && sure() && !veto; // tylko sprawdzona w lustrze
    $('s-anim').hidden = !has && n < 3; $('anim').hidden = !ok; $('anim-gen').hidden = wait || !sure();
    txt($('anim-gen'), ok ? 'Przelicz animację z punktów' : 'Generuj animację z punktów');
    txt($('anim-sum'), ok ? (sh.model === 'points' ? 'z punktów na zdjęciach' : 'z dopasowania buta') : '');
    txt($('anim-why'), ok ? (sh.model === 'points' ? 'Po przesunięciu punktów wygeneruj jeszcze raz.' : '') : wait ? 'Pokażę po sprawdzeniu w lustrze.' : !sure() ? C.fail ? 'Bez sprawdzenia w lustrze jej nie pokazuję.' : 'Pokażę, gdy zdjęcia i ich odbicia dadzą to samo — popraw wskazany punkt.' :
      veto ? `Animacja złożona ze zdjęć i z ich odbić się nie zgadza (${veto.why || `kolano przy korbie ${F.clock(veto.at)} różni się o ${F.N(veto.deg)}°`}), więc jej nie pokazuję. Sprawdź na zdjęciach oś pedału, kostkę i biodro, a potem wygeneruj ją z punktów.` :
      `${S.shoeWhyAt[cam] ? `Buta nie dopasowałem: ${S.shoeWhyAt[cam]}. ` : ''}Sprawdź na zdjęciach oś pedału, kostkę, piętę i palce, a potem wygeneruj animację z punktów.`);
    if (!ok) { AN.src = AN.sc = null; AN.sig = ''; return; }
    if (drag && drag.moved) return; // po puszczeniu punktu złoży się od nowa
    if (!AN.seen && !now) { AN.late = true; return; } AN.late = false; // na telefonie jest pod zdjęciem: składanie zajmuje więcej niż całe przeliczenie, więc czeka, aż ktoś do niej dojdzie
    const W = Math.round(Math.min(560, AN.W || $('anim').parentElement.clientWidth || 304)), q = Math.min(2, window.devicePixelRatio || 1), seg = rideSeg(sh), R = sh.R, r1 = v => v == null ? '' : v.toFixed(1);
    const sig = [W, q, R.tpl, sh.photos.map(o => S.photos.indexOf(o)), ...[0, 90, 180, 270].flatMap(d => { const P = seg.at(d); return ['hip', 'knee', 'ankle', 'toe', 'shoulder', 'elbow', 'wrist'].flatMap(k => P[k] ? [r1(P[k].x), r1(P[k].y)] : ['']); }), ...Object.values(seg.bike).flatMap(p => [r1(p.x), r1(p.y)]),
      ...FITR.ORDER.flatMap(id => { const v = seg.value(id); return v == null ? [''] : [r1(v), seg.level(id, v), r1(seg.after(id)), seg.q(id).range, seg.level(id, v) === 'bad' ? seg.tip(id) : '']; })].join();
    if (AN.src === sh && AN.sig === sig) { AN.dirty = true; animKick(); return; }
    const fresh = AN.src !== sh, ph = sh.photos[R.tpl] || sh.photos[0], crank = { x: R.bb.x, y: R.bb.y, r: R.r }, c = $('anim'), FR = FITR.frame({ segs: [seg], facing: sh.facing, crank, w: ph.w, h: ph.h, W, HMAX: Math.min(340, 0.95 * W), side: 46, fit: true, extra: seg.bike.saddleBack ? [seg.bike.saddleBack] : [] });
    const w = Math.round(W * q), h = Math.round(FR.HS * q), mk = (a, b) => { const e = document.createElement('canvas'); e.width = a; e.height = b; return e; };
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } c.style.aspectRatio = `${W} / ${FR.HS}`;
    AN.sc = FITR.scene({ segs: [seg], lead: seg, facing: sh.facing, crank, view: FR.view, W, k: FR.k, Q: q, TS: 1, canvas: mk, compact: W < 460, direct: true });
    AN.back = sh.photos.map((o, j) => { const L = mk(w, h), x = L.getContext('2d', { alpha: false }), s = FR.k * q, im = photoAt(o, s), z = im.width / o.w, v = FR.view; x.fillStyle = '#0b1016'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, im.width, im.height, -v.x * s, -v.y * s, im.width / z * s, im.height / z * s); return { L, deg: R.per[j].deg }; });
    Object.assign(AN, { src: sh, sig, seg, stops: FITR.stops(seg), stop: null, left: 0, dirty: true }); if (fresh || AN.i >= AN.stops.length) Object.assign(AN, { i: 0, gone: 0, free: 360 }); if (fresh) AN.deg = 180;
    animKick();
  }
  const AT_DEG = { bottom: 180, top: 0, front: 90 };
  const stopDeg = at => { const d0 = AT_DEG[at], dev = b => turnDiff(b.deg, d0), b = AN.back.slice().sort((p, q) => dev(p) - dev(q))[0]; return b && dev(b) <= 30 ? b.deg : d0; }; // korba jak na zdjęciu z tego miejsca obrotu
  // krok ruchu o ms; pierwszy obrót bez zatrzymań, potem jedno na obrót — przed zatrzymaniem korba zwalnia i powoli rusza po nim
  function animStep(ms) {
    const want = AN.stop ? 1 : 0, fade = AN.lit !== want; if (fade) AN.lit = want ? Math.min(1, AN.lit + ms / 240) : Math.max(0, AN.lit - ms / 240);
    if (AN.stop) { AN.left -= ms; if (AN.left > 0) return fade; AN.stop = null; AN.gone = 0; AN.free = 200; AN.i++; if (AN.i >= AN.stops.length) { AN.i = 0; AN.free = 400; } }
    const q = AN.stops[AN.i], ease = v => clamp(0.3 + v / 55, 0.3, 1); let to = Infinity;
    const stand = q ? stopDeg(q.at) : 0; if (q) { to = (stand - AN.deg + 720) % 360; while (AN.gone + to < AN.free) to += 360; }
    const d = Math.min(to, ms / 2600 * 360 * Math.min(ease(to), AN.free === 360 ? 1 : ease(AN.gone))); // jeden obrót w 2,6 s
    AN.deg = (AN.deg + d) % 360; AN.gone += d; if (q && d >= to - 1e-6) { AN.deg = stand; AN.stop = q; AN.left = 1000 * FITR.STOP[q.level]; }
    return true;
  }
  function animDraw() {
    AN.dirty = false; if (!AN.sc) return;
    const c = $('anim'), x = AN.ctx || (AN.ctx = c.getContext('2d', { alpha: false })), B = AN.back.map(b => ({ L: b.L, d: turnDiff(AN.deg, b.deg) })).sort((a, b) => a.d - b.d);
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; const t = B.length > 1 ? clamp((B[1].d - B[0].d) / 24, 0, 1) : 1; // między zdjęciami krótkie przejście
    if (t < 1) { x.drawImage(B[1].L, 0, 0); x.globalAlpha = 0.5 + t / 2; } x.drawImage(B[0].L, 0, 0); x.globalAlpha = 1;
    if (AN.lit < 1) { x.fillStyle = `rgba(11,16,22,${(0.45 * (1 - AN.lit)).toFixed(3)})`; x.fillRect(0, 0, c.width, c.height); }
    AN.sc.draw(x, AN.seg, { a: AN.deg, stop: AN.stop });
  }
  function animFrame(now) {
    AN.raf = 0; if (!animOn()) return;
    if (!AN.play) { if (AN.dirty) animDraw(); return; }
    if (!AN.last) AN.last = now - 33;
    if (now - AN.last >= 31) { const go = animStep(Math.min(100, now - AN.last)); AN.last = now; if (go || AN.dirty) animDraw(); }
    AN.raf = requestAnimationFrame(animFrame);
  }

  // ── przymiarka: rower przestawiany strzałkami jak na padzie (play.js; prośba właściciela, 25.12.2026) ──
  // Ludzik w przykładzie (doll.js) albo osoba ze zdjęć: sylwetka z animacji, a kąty po ruchu z tego samego rachunku co werdykt (plan.moveTo). Niczego nie zmienia w zdjęciach ani w wyniku.
  const PL = { ctl: null, kind: '', of: null, sig: '', back: null };
  const dollSig = () => [cfg.cat, cfg.style, cfg.crank].join(), dollSource = () => window.FITDOLL.source(() => ({ cat: cfg.cat, style: cfg.style, crank: cfg.crank }), window.FITART);
  const canPlay = () => { const P = S.res && S.res.plan, sh = animModel(); return !!(P && P.moveTo && P.legFrom != null && P.armFrom != null && !P.locked.height && !P.locked.bar && sh && sh.hip && !held() && sure() && !(S.chk && S.chk.anim && !S.chk.anim.ok)); };
  function photoSource() {
    if (!canPlay()) return null; const sh = animModel(), P = S.res.plan, R = sh.R, seg = rideSeg(sh), ph = sh.photos[R.tpl] || sh.photos[0], v0 = {}, by = {}, E = P.better && !moved(P) ? P.better : null, arr = m => [m.su, m.sb, m.bf, m.bu], u = R.r;
    for (const m of S.res.metrics) if (m.value != null && m.range && !m.est && !doubtOf(m.id) && !(m.id in by)) { by[m.id] = m; v0[m.id] = m.value; }
    const pre = moved(P) ? [{ label: 'Rada strony', x: arr(P.move) }] : E ? [{ label: 'Można lepiej', x: arr(E.move) }] : []; let back = null;
    return FITPLAY.person({ facing: sh.facing, crank: { x: R.bb.x, y: R.bb.y, r: u }, mm: cfg.crank / u, at: d => Object.assign(seg.at(d), { bb: R.bb }), bike: seg.bike, seat: P.seat, pads: cfg.sub === 'tri', dTop: seg.dTop,
      values: (x, e) => Object.assign({}, v0, P.moveTo(x, e)), q: id => by[id] ? { range: by[id].range, unit: by[id].unit, db: by[id].db } : null, level: seg.level, list: [...FITPLAY.MAIN, 'kneeTop', 'shoulder', 'kops'],
      elbows: cfg.sub === 'tri' ? null : [{ label: 'Jak na zdjęciu', e: null }, { label: 'Ugięte', e: 135 }, { label: 'Proste', e: 168 }],
      presets: T => [...pre.map(q => Object.assign({}, q, { on: q.x.every((v, i) => Math.round(v) === T.x[i]) })), { label: 'Od nowa', x: [0, 0, 0, 0], e: null, off: T.x.every(v => !v) && T.e == null }],
      frame: (W, HMAX, TS) => FITR.frame({ segs: [{ at: seg.at }], facing: sh.facing, crank: { x: R.bb.x, y: R.bb.y, r: u }, w: ph.w, h: ph.h, W, HMAX, side: 78 * TS, extra: seg.bike.saddleBack ? [seg.bike.saddleBack] : [] }),
      stage: V => { const v = V.view, w = Math.round(V.W * V.Q), h = Math.round(V.HS * V.Q), k = V.k * V.Q; back = sh.photos.map((o, j) => { const L = document.createElement('canvas'); L.width = w; L.height = h; const x = L.getContext('2d', { alpha: false }), im = photoAt(o, k), z = im.width / o.w; x.fillStyle = '#0b1016'; x.fillRect(0, 0, w, h); x.drawImage(im, -v.x * k, -v.y * k, im.width / z * k, im.height / z * k); return { L, deg: R.per[j].deg }; }); },
      paint: (c, d, V, G) => { const B = back.map(b => ({ L: b.L, d: turnDiff(d, b.deg) })).sort((a, b) => a.d - b.d), t = B.length > 1 ? clamp((B[1].d - B[0].d) / 24, 0, 1) : 1; if (t < 1) { c.drawImage(B[1].L, 0, 0); c.globalAlpha = 0.5 + t / 2; } c.drawImage(B[0].L, 0, 0); c.globalAlpha = 1; c.fillStyle = `rgba(11,16,22,${G.moved ? 0.55 : 0.38})`; c.fillRect(0, 0, c.canvas.width, c.canvas.height); } });
  }
  function playOpen(kind) {
    const src = kind === 'doll' ? dollSource() : photoSource(); if (!src || !window.FITPLAY) return; if (PL.ctl) playEnd(); const el = $('play'), back = { y: $('app').scrollTop, btn: document.activeElement }; el.hidden = false; $('app').classList.add('playing'); $('app').scrollTop = 0; PL.back = back;
    Object.assign(PL, { kind, of: S.res, sig: dollSig(), ctl: FITPLAY.mount(el, src, { focus: true, title: kind === 'doll' ? 'Ludzik na rowerze' : 'Przymiarka', onClose: playQuit,
      note: kind === 'doll' ? 'Ludzik ma typowe proporcje ciała. Siedzi tak, jak ustawisz rower, a kąty liczę tak samo jak ze zdjęć. Rodzaj roweru zmienisz w „Rower i styl jazdy”.' : 'To prognoza z rachunku, z którego jest werdykt. Kolanu można wierzyć, tułów w jeździe zależy też od tego, jak trzymasz ręce. Przerywana linia to Ty na zdjęciach.' }) });
    if (!(history.state && history.state.play)) history.pushState({ play: kind }, '', kind === 'doll' ? '#ludzik' : '#przymiarka'); // przycisk „wstecz” w telefonie zamyka przymiarkę, a nie stronę
  }
  const playQuit = () => { if (history.state && history.state.play) history.back(); else playEnd(); }; // przez historię, żeby „wstecz” nie miało pustego kroku
  function playEnd() { if (!PL.ctl) return; const back = PL.back; PL.ctl.stop(); PL.ctl = null; PL.back = null; $('play').hidden = true; $('app').classList.remove('playing'); if (/^#(ludzik|przymiarka)$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); sizeStage(); draw(); if (back) { $('app').scrollTop = back.y; if (back.btn && back.btn.focus && back.btn.isConnected) back.btn.focus({ preventScroll: true }); } } // z powrotem w to samo miejsce
  function playSync() { // zmiana roweru, stylu albo korby w panelu działa od razu także tutaj
    $('play-go').hidden = $('play-go2').hidden = !canPlay(); if (!PL.ctl) return; const T = PL.ctl.state.tgt;
    if (PL.kind === 'doll') { if (PL.sig !== dollSig()) { PL.sig = dollSig(); PL.ctl.use(dollSource(), { h: T.h }); } }
    else if (PL.of !== S.res) { PL.of = S.res; const src = photoSource(); if (src) PL.ctl.use(src, { x: T.x, e: T.e }); else { playQuit(); toast('Przymiarka zamknięta: bez rady dla siodła i kierownicy nie policzę ruchu'); } }
  }
  addEventListener('popstate', () => { if (PL.ctl && !(history.state && history.state.play)) playEnd(); });
  addEventListener('hashchange', () => { if (location.hash === '#ludzik' && !PL.ctl) playOpen('doll'); });

  // ── mysz, dotyk, klawiatura ──
  const ptrs = new Map();
  let drag = null, pinch = null, shoeToast = false, keyT = 0, hands = 0; // hands — kiedy ostatnio ktoś dotknął zdjęcia
  const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function hit(s, tol) {
    const ph = cur(); if (!ph) return null;
    let best = null, bd = tol;
    for (const d of defs(ph)) { const p = ph.pts[d.id]; if (!p) continue; const dd = Math.hypot(p.x * S.view.k + S.view.x - s.x, p.y * S.view.k + S.view.y - s.y) - (d.id === S.sel ? 3 : 0); if (dd < bd) { bd = dd; best = d.id; } }
    return best;
  }
  cv.addEventListener('pointerdown', e => {
    const ph = cur(); if (!ph || ph.busy) return;
    cv.setPointerCapture(e.pointerId); hands = Date.now();
    const s = at(e); ptrs.set(e.pointerId, s);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: S.view.k, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; drag = null; loupe(null); return; }
    settle();
    const id = hit(s, e.pointerType === 'mouse' ? 13 : 26);
    if (id) { const p = ph.pts[id], q = toImg(s.x, s.y); drag = { id, ox: p.x - q.x, oy: p.y - q.y, moved: false, sx: s.x, sy: s.y }; }
    else if (S.target && Math.hypot(S.target.x * S.view.k + S.view.x - s.x, S.target.y * S.view.k + S.view.y - s.y) < (e.pointerType === 'mouse' ? 14 : 24)) drag = { target: true, sx: s.x, sy: s.y, moved: false };
    else drag = { pan: true, sx: s.x, sy: s.y, vx: S.view.x, vy: S.view.y, moved: false };
  });
  cv.addEventListener('pointermove', e => {
    const ph = cur(); if (!ph) return;
    const s = at(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, s);
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      moving(); S.view.x += mx - pinch.x; S.view.y += my - pinch.y; pinch.x = mx; pinch.y = my; // dwa palce naraz przesuwają i powiększają
      zoomAt(mx, my, pinch.k * d / pinch.d / S.view.k); return;
    }
    if (!drag) { // sama mysz nad zdjęciem: lupa, gdy czeka punkt do postawienia; punkt pod myszą rośnie
      if (e.pointerType === 'mouse' && S.sel && !ph.pts[S.sel]) loupe(toImg(s.x, s.y), s.x); else if (!loupeEl.hidden) loupe(null);
      if (e.pointerType === 'mouse') { const h = hit(s, 13); if (h !== S.hover) { S.hover = h; cv.style.cursor = h ? 'pointer' : ''; draw(); } }
      return;
    }
    if (!drag.moved && Math.hypot(s.x - drag.sx, s.y - drag.sy) < (e.pointerType === 'mouse' ? 3 : 7)) return;
    drag.moved = true;
    if (drag.target) return;
    if (drag.id) {
      if (!drag.saved) { markPt(ph, drag.id); drag.saved = true; }
      S.sel = drag.id; cv.classList.add('drag');
      const q = toImg(s.x, s.y); let p = { x: clamp(q.x + drag.ox, 0, ph.w), y: clamp(q.y + drag.oy, 0, ph.h) };
      if (drag.id === 'pedal' && !(ph.pts.bb && ph.pts.bb.soft)) p = crankLock(ph, p); // długość korby zablokowana: oś pedału tylko po okręgu
      if (drag.id === 'bb') keepCrank(ph, p, ph.pts.bb); // przesunięcie od poprzedniego położenia — korba jedzie razem z suportem
      ph.pts[drag.id] = p; drag.lp = [p, s.x]; update(true);
    } else { moving(); S.view.x = drag.vx + s.x - drag.sx; S.view.y = drag.vy + s.y - drag.sy; draw(); }
  });
  const up = e => {
    const ph = cur(), s = at(e), d = drag;
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    drag = null; cv.classList.remove('drag'); loupe(null); if (!ptrs.size || !pinch) settle();
    if (ph && d && d.id && d.moved && e.type === 'pointercancel') update();
    if (!ph || !d || e.type === 'pointercancel') return;
    if (d.pan && d.moved) return; // samo przesunięcie zdjęcia niczego nie zmienia w pomiarach
    if (d.target && (d.moved || !(S.sel && !ph.pts[S.sel]))) { // próba złapania celu z zalecenia
      toast('To cel, nie punkt');
      return;
    }
    if (!d.moved) {
      // klik: punkt czekający na postawienie ma pierwszeństwo (oś pedału leży tuż przy stopie), potem wybór punktu, potem powrót do kolejki
      if (S.sel && !ph.pts[S.sel]) { const q = toImg(s.x, s.y); if (q.x >= 0 && q.y >= 0 && q.x <= ph.w && q.y <= ph.h) { const id = S.sel; markPt(ph, id); ph.pts[id] = q; delete ph.skip[id]; sharePoint(ph, id); follow(ph, id); S.sel = nextTodo(ph); update(); } }
      else { S.sel = d.id && d.id !== S.sel ? d.id : nextTodo(ph); if (!d.id) S.pick = null; refresh(); } // dotknięcie pustego miejsca zdejmuje zaznaczenie
      return;
    }
    if (d.id && ph.pts[d.id]) {
      settled(ph.pts[d.id]); const n = sharePoint(ph, d.id); follow(ph, d.id); S.sel = nextTodo(ph) || d.id;
      if (n && !shoeToast) { shoeToast = true; toast('Zmienione na wszystkich zdjęciach'); } // raz na wizytę
    }
    update();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!drag) loupe(null); if (S.hover) { S.hover = null; cv.style.cursor = ''; draw(); } });
  cv.addEventListener('wheel', e => { e.preventDefault(); const s = at(e); moving(160); zoomAt(s.x, s.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
  document.addEventListener('keydown', e => {
    const ph = cur(); if (!ph || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const p = S.sel && ph.pts[S.sel], step = e.shiftKey ? 5 : 1;
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (mv && p) { e.preventDefault(); markPt(ph, S.sel, true); let q = { x: clamp(p.x + mv[0] * step, 0, ph.w), y: clamp(p.y + mv[1] * step, 0, ph.h) };
      if (S.sel === 'pedal' && !(ph.pts.bb && ph.pts.bb.soft)) q = crankLock(ph, q); if (S.sel === 'bb') keepCrank(ph, q, p);
      ph.pts[S.sel] = q; sharePoint(ph, S.sel); follow(ph, S.sel); update(true); clearTimeout(keyT); keyT = setTimeout(update, 300); } // pełne przeliczenie ze sprawdzeniem w lustrze — po serii strzałek
    else if ((e.key === 'Delete' || e.key === 'Backspace') && p) { e.preventDefault(); removePoint(); }
    else if (e.key === 'Escape') { S.sel = S.pick = null; refresh(); }
  });

  // ── zapis: obraz z liniami, raport tekstem ──
  function savePng() {
    const ph = cur(); if (!ph) return;
    const u = Math.max(ph.w, ph.h) / 1100, c = document.createElement('canvas'); c.width = ph.w; c.height = ph.h;
    const x = c.getContext('2d'); x.drawImage(ph.img, 0, 0);
    paint(x, ph, S.res.per[S.cur], u, S.cur, null, { x0: 0, y0: 0, x1: ph.w, y1: ph.h });
    c.toBlob(b => {
      const a = document.createElement('a'), url = URL.createObjectURL(b);
      a.href = url; a.download = `bikefit-${ph.kind === 'front' ? 'przod' : 'bok'}-${S.cur + 1}.png`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  }
  function report() {
    const R = S.res, V = verdict(R), out = [`Bike fit — ${countedFor()}`, '', 'Werdykt:'];
    V.rows.forEach(x => out.push(`- ${x.label}: ${x.text}${x.why ? ` — ${x.why}` : ''}`)); V.det.forEach(d => out.push(`  ${d}`)); out.push('');
    if (V.wait) return out.join('\n');
    const notes = V.bad ? [] : R.recs.filter(r => !(r.id === 'mode' && r.split));
    if (notes.length) { out.push('Uwagi:'); notes.forEach((r, i) => out.push(`${i + 1}. [${r.group}] ${r.title}`, `   ${r.text}`)); out.push(''); } else if (!V.bad && R.allOk) out.push(`Pozycja mieści się w normach dla ${R.style.short}.`, '');
    out.push('Pomiary:');
    for (const m of R.metrics) if (m.value != null) { const q = doubtOf(m.id); out.push(q ? `- ${m.label}: ${F.N(q.a)} albo ${F.N(q.b)}${m.unit === 'mm' ? ' mm' : '°'} — niepewne, popraw punkt` : `- ${m.label}: ${m.est || m.approx ? '~' : ''}${m.text}${m.target ? ` (${m.target})` : ''}`); }
    return out.join('\n');
  }

  // ── ustawienia ──
  const keepCfg = () => write('cfg', dynWas ? Object.assign({}, cfg, { dynamic: dynWas.v }) : cfg); // bez trybu ustawionego za użytkownika
  $('crank').value = cfg.crank; $('inseam').value = cfg.inseam || ''; $('fride').value = cfg.footRide ?? '';
  // Klatka z filmu ma rozmiar obrazu wideo. Gdy wszystkie zdjęcia są klatkami, liczę je „z jazdy”, dopóki ktoś nie wybierze inaczej (23.12: te same
  // cztery klatki jako „zdjęcia w bezruchu” dawały siodło 26 mm do przodu, a z jazdy — „zostaw”). Zapamiętany wybór się nie zmienia.
  function frameMode(ph) {
    if (dynHand) return; const all = S.photos.concat(ph).filter(o => !o.demo && o.kind === 'side'), on = all.length > 0 && all.every(o => o.frame);
    if (on && cfg.dynamic !== true) { dynWas = { v: cfg.dynamic }; cfg.dynamic = true; setDyn(); toast('Klatki z filmu: liczę z jazdy'); }
    else if (!on && dynWas && all.length === 1) { cfg.dynamic = dynWas.v; dynWas = null; setDyn(); } // nowy zestaw ze zwykłych zdjęć
  }
  const setDyn = () => { for (const b of $('dyn').children) b.setAttribute('aria-pressed', cfg.dynamic != null && (b.dataset.v === '1') === !!cfg.dynamic); $('dyn').classList.toggle('ask', cfg.dynamic == null); $('fride-f').hidden = cfg.dynamic !== false; }; // stopa z jazdy przelicza tylko zdjęcia w bezruchu
  setDyn();
  const setBike = () => {
    for (const b of $('cat').children) b.setAttribute('aria-pressed', String(b.dataset.v === cfg.cat));
    for (const b of $('sub').children) { b.hidden = !BIKE[cfg.cat].subs[b.dataset.v]; b.setAttribute('aria-pressed', String(b.dataset.v === cfg.sub)); }
  };
  setBike();
  // zmiana roweru: inne normy i propozycje punktów; trenażer nie ma mostka
  const bikeChanged = () => {
    styleFromBike(); setBike(); keepCfg(); both(placeBike); // propozycja siodła, kierownicy i mostka zależy od rodzaju roweru
    const ph = cur(); if (ph && S.sel && !defOf(ph, S.sel)) S.sel = nextTodo(ph); update();
  };
  $('cat').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.dataset.v === cfg.cat) return; cfg.cat = b.dataset.v; bikeChanged(); });
  $('sub').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.hidden || b.dataset.v === cfg.sub) return; cfg.sub = b.dataset.v; bikeChanged(); });
  // Wartość spoza zakresu pole ma obramowaną, a pod nim stoi, z czym liczę dalej. Do 24.12.2026 była pomijana po cichu: w polu „820”, a rachunek bez przekroku
  let numT = 0, errT = 0; const numBad = {};
  const num = (id, key, name, lo, hi, unit, opt) => {
    const el = $(id), sp = unit === '°' ? '' : ' ', read = () => { const raw = el.value.trim(), v = parseFloat(raw.replace(',', '.')); return opt && !raw && !(el.validity && el.validity.badInput) ? null : v >= lo && v <= hi ? v : undefined; }; // undefined — wartość nie do przyjęcia
    const judge = () => { const bad = read() === undefined; numBad[id] = bad ? `${name}: wpisz od ${F.N(lo)} do ${F.N(hi)}${sp}${unit}. Na razie liczę ${cfg[key] != null ? `z ${F.N(cfg[key], cfg[key] % 1 ? 1 : 0)}${sp}${unit}` : 'bez tej miary'}.` : ''; el.setAttribute('aria-invalid', String(bad)); const t = Object.values(numBad).filter(Boolean).join(' '); $('num-err').hidden = !t; txt($('num-err'), t); };
    el.addEventListener('change', judge);
    el.addEventListener('input', () => {
      clearTimeout(errT); const v = read(); if (v === undefined) { errT = setTimeout(judge, 1200); return; } // w trakcie pisania („17”) jeszcze nie krzyczę
      const same = v === cfg[key]; cfg[key] = v; judge(); if (same) return; keepCfg(); update(); clearTimeout(numT); if (S.photos.some(o => !o.demo)) numT = setTimeout(recalc, 500, true);
    });
  };
  num('crank', 'crank', 'Korba', 140, 185, 'mm'); num('inseam', 'inseam', 'Przekrok', 60, 105, 'cm', true); num('fride', 'footRide', 'Stopa w jeździe', -10, 35, '°', true);
  // przełączenie „w bezruchu” / „z jazdy” zmienia, czy biodro jest wspólne — punkty, dopasowanie buta i siodło liczę od nowa
  $('dyn').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cfg.dynamic = b.dataset.v === '1'; dynHand = true; dynWas = null; setDyn(); recalc(); });

  // ── przyciski ──
  for (const id of ['files', 'files2']) $(id).addEventListener('click', warm);
  for (const id of ['files', 'files2']) $(id).addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
  $('demo').addEventListener('click', () => playOpen('doll')); for (const id of ['play-go', 'play-go2']) $(id).addEventListener('click', () => playOpen('photo'));
  $('photos').addEventListener('click', e => {
    const x = e.target.closest('[data-x]'); if (x) { e.stopPropagation(); removePhoto(+x.dataset.x); return; }
    const b = e.target.closest('[data-i]'); if (b) { hands = Date.now(); select(+b.dataset.i, true); }
  });
  $('photos').addEventListener('keydown', e => { const b = e.target.closest('[data-i]'); if (b && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); removePhoto(+b.dataset.i); } }); // krzyżyka nie da się wybrać klawiaturą
  // Zdjęcia i poprawki żyją tylko w tej karcie: przy odświeżeniu przeglądarka pyta, ale tylko wtedy, gdy są ręczne poprawki do stracenia
  addEventListener('beforeunload', e => { if (S.photos.some(p => !p.demo && Object.values(p.pts).some(q => q && !q.auto))) { e.preventDefault(); e.returnValue = ''; } });
  $('kind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setKind(b.dataset.v); });
  $('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.sel = S.sel === b.dataset.id ? null : b.dataset.id; const ph = cur(); if (ph && S.sel) delete ph.skip[S.sel]; refresh(); });
  $('hint').addEventListener('click', e => {
    const b = e.target.closest('button'), ph = cur();
    if (!b || !ph) return;
    if (b.dataset.act === 'skip') skipPoint();
    else if (b.dataset.act === 'ok' && ph.pts[S.sel]) { // zatwierdzenie propozycji i przejście do następnej
      markPt(ph, S.sel); settled(ph.pts[S.sel]); sharePoint(ph, S.sel); follow(ph, S.sel);
      const ds = defs(ph), i = ds.findIndex(d => d.id === S.sel), nx = ds.slice(i + 1).concat(ds.slice(0, i)).find(d => ph.pts[d.id] && ph.pts[d.id].auto);
      S.sel = nx ? nx.id : nextTodo(ph); update();
    } else removePoint();
  });
  $('okall').addEventListener('click', () => { // zatwierdza wszystkie propozycje naraz; jedno cofnięcie przywraca wszystkie
    const ph = cur(), group = []; if (!ph) return;
    for (const d of defs(ph)) { const q = ph.pts[d.id]; if (q && q.auto) { group.push({ id: d.id, prev: Object.assign({}, q) }); settled(q); } }
    if (group.length) hist.push({ ph, group });
    follow(ph, 'ankle'); update();
  });
  $('anim').addEventListener('click', () => { AN.play = !AN.play; animKick(); });
  $('anim-gen').addEventListener('click', () => {
    const cam = activeCam(); if (!cam) return;
    const M = pointsModel(cam);
    if (M.why) { txt($('anim-why'), `Nie złożę jej: ${M.why}.`); return; } // powód obok przycisku, nie na zdjęciu
    S.anims[cam] = M; if (S.chk && S.chk.W) { syncMirror(S.chk.W); inWorld(S.chk.W, () => { const Z = pointsModel(cam); if (!Z.why) S.anims[cam] = Z; }); }
    AN.src = null; update();
    if (M.warn) txt($('anim-why'), M.warn);
  });
  for (const el of [$('recs'), $('verdict')]) el.addEventListener('click', e => { // zalecenie z gotową zmianą ustawień (np. styl rozpoznany z pozycji)
    const go = e.target.closest('button[data-go]'); if (go) { const [i, id] = go.dataset.go.split(':'); if (+i !== S.cur) select(+i, true); if (!id) { stage.scrollIntoView({ block: 'nearest' }); return; } S.sel = id;
      const q = S.chk && S.chk.bad && S.chk.bad.find(z => z.i === +i && z.at === id && z.pa && z.pb), p = q ? { x: (q.pa.x + q.pb.x) / 2, y: (q.pa.y + q.pb.y) / 2 } : cur().pts[id]; if (p) closeUp(p); relayout(); refresh(); stage.scrollIntoView({ block: 'nearest' }); return; }
    const b = e.target.closest('button[data-set]'); if (!b) return;
    const set = JSON.parse(b.dataset.set); Object.assign(cfg, set);
    if ('dynamic' in set) { dynHand = true; dynWas = null; setDyn(); recalc(); toast(cfg.dynamic ? 'Ustawione: z jazdy' : 'Ustawione: w bezruchu'); return; }
    if ('style' in set) { cfg.sub = set.style === 'race' ? 'race' : (set.style === 'tt' || set.style === 'clip') ? 'tri' : 'endurance'; if (cfg.cat === 'mtb' && cfg.sub === 'tri') cfg.cat = 'road'; }
    bikeChanged(); toast(`Ustawione: ${bikeName()}`);
  });
  $('undo').addEventListener('click', undo);
  $('phase').addEventListener('change', e => { const ph = cur(); if (ph) { ph.phase = e.target.value; recalc(); } });
  $('redetect').addEventListener('click', () => { const ph = cur(); if (!ph || ph.busy) return; for (const d of defs(ph)) if (d.g === 'body' || (ph.pts[d.id] && ph.pts[d.id].auto)) { delete ph.pts[d.id]; delete ph.skip[d.id]; } S.chk = { st: 'load', i: 1, n: 1 }; loadThen(() => runPose(ph, false)); });
  const pickOf = e => {
    const r = e.target.closest('[data-id]'); if (!r) return; const id = r.dataset.id, i = +r.dataset.src; S.pick = S.pick === id ? null : id;
    if (S.pick && !S.lines) { S.lines = true; $('lines').setAttribute('aria-pressed', 'true'); }
    if (S.pick && i !== S.cur) select(i, true); else renderPanel();
    drawNow(); if (!S.pick) return; showPick(); stage.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  };
  $('met').addEventListener('click', pickOf);
  $('met').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickOf(e); } });
  $('z-in').addEventListener('click', () => { zoomAt(VB.W / 2, VB.H / 2, 1.4); relayout(); });
  $('z-out').addEventListener('click', () => { zoomAt(VB.W / 2, VB.H / 2, 1 / 1.4); relayout(); });
  $('z-fit').addEventListener('click', () => { fit(); relayout(); draw(); });
  $('lines').addEventListener('click', e => { S.lines = !S.lines; e.currentTarget.setAttribute('aria-pressed', S.lines); draw(); });
  $('save-png').addEventListener('click', savePng);
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(report()); toast('Raport skopiowany'); }
    catch (e) { toast('Nie udało się skopiować', true); }
  });

  // upuszczenie i wklejenie zdjęć
  stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('over'));
  stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])]; if (f.length) addFiles(f); });

  { const RO = new ResizeObserver(es => { for (const e of es) if (e.target === stage) sizeStage(); else if (e.target.id === 's-anim') { const w = Math.round(e.contentRect.width); if (w && w !== AN.W) { AN.W = w; animSetup(); } } sizeBars(); });
    for (const el of [stage, $('hint'), $('tools'), $('s-anim')]) RO.observe(el); }
  if (window.IntersectionObserver) new IntersectionObserver(es => { AN.seen = es[es.length - 1].isIntersecting; if (AN.seen && AN.late) animSetup(); animKick(); }, { rootMargin: '150px' }).observe($('anim')); else AN.seen = true;
  const BF = window.BF = { AN, report, verdict, rideSeg, animSetup: () => animSetup(true), animStep, animDraw, mirrorCheck, checkNow, lookCheck, inWorld, S, cfg, VB, update, compute, drawNow, work, wkEnd, select, addFiles, addDemo, playOpen, playEnd, PL, undo, hist, autoBike, shoeGroup, shoeRefit, sharePoint, follow, recalc, get lite() { return lite; }, unifyCrank, unifyStatic, placeBike, shoeShots, camOf }; // do testów w przeglądarce i dla foto.py w skillu
  sizeStage(); update(); if (location.hash === '#ludzik') playOpen('doll'); // odnośnik wprost do ludzika
  // kroje opisów (css/fonts.css) — canvas użyje ich dopiero po wczytaniu
  if (document.fonts && document.fonts.load) Promise.all(['500 12px Saira', '600 12px Saira', '700 12px "Saira Condensed"'].map(f => document.fonts.load(f))).then(() => { LOOK.forget(); TILES.clear(); relayout(); draw(); AN.sig = ''; animSetup(); }).catch(() => {});
})();
