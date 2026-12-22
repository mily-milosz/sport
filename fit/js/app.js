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
  // Wygląd rysunku na zdjęciu (wybór właściciela 22.12: „Telemetria”): cienkie linie, przydymione kafelki, kroje Saira i Saira Condensed
  // (css/fonts.css, SIL OFL). Te same kolory ma panel (css/fit.css). fonts: [grubość, rozmiar w px ekranu, krój].
  const THEMES = {
    telemetria: {
      col: { body: '#eef6fb', bike: '#bcaef0', ok: '#7fd8b5', warn: '#f3c969', bad: '#ff8f80', info: '#b4bfca', na: '#b4bfca' },
      halo: 'rgba(6,10,16,.45)', ref: 'rgba(238,246,251,.65)', bodyW: 1.5, arcW: 1.5, arcFill: 0.14, leader: 'elbow', leaderW: 1.1, leaderCol: null,
      box: { bg: 'rgba(16,22,30,.62)', r: 4, shadow: 'rgba(0,0,0,.22)', under: true }, rangeBar: true, dot: false, padX: 7, padY: 4, lineH: [11, 18, 11],
      ink: { name: '#c5cfd9', val: '#ffffff', sub: '#a3afbb' },
      fonts: { name: [500, 9, 'Saira'], val: [700, 17, '"Saira Condensed"'], sub: [500, 8.6, 'Saira'] } }
  };
  const COL = THEMES.telemetria.col, VER = document.currentScript ? new URL(document.currentScript.src).search : ''; // ?v=… — ta sama wersja dla wątku w tle
  const BIKE_ALL = ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire'];
  const BIKE_FIXED = ['bb', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire']; // nie zmieniają się między ujęciami z tego samego miejsca

  const cfg = Object.assign({}, F.DEFAULTS, read('cfg', {}));
  // Rower: kategoria (szosa, MTB, trenażer) i rodzaj — z nich styl zakresów. Zdjęcia zawsze w głównym chwycie: szosa i trenażer
  // na klamkomanetkach, tri na lemondce, MTB na kierownicy, więc wyboru chwytu nie ma. Kół też nie: skala z korby, poziom z krawędzi zdjęcia.
  const BIKE = { road: { name: 'Szosa', subs: { endurance: 'endurance', race: 'race', tri: 'tt' } }, mtb: { name: 'MTB', subs: { endurance: 'mtb', race: 'xc' } },
    trainer: { name: 'Trenażer', subs: { endurance: 'endurance', race: 'race', tri: 'tt' } } };
  const SUB_NAME = { endurance: 'endurance', race: 'wyścig', tri: 'tri' };
  function styleFromBike() { // stary zapis (styl + „trenażer bez kół”) zamieniam na kategorię i rodzaj
    if (!BIKE[cfg.cat]) cfg.cat = cfg.trainer ? 'trainer' : (cfg.style === 'xc' || cfg.style === 'mtb') ? 'mtb' : 'road';
    if (!BIKE[cfg.cat].subs[cfg.sub]) cfg.sub = { race: 'race', xc: 'race', tt: 'tri', clip: 'tri' }[cfg.style] || 'endurance';
    if (!BIKE[cfg.cat].subs[cfg.sub]) cfg.sub = 'endurance';
    cfg.style = BIKE[cfg.cat].subs[cfg.sub]; cfg.trainer = cfg.cat === 'trainer'; cfg.grip = 'hoods';
  }
  styleFromBike();
  const bikeName = () => `${BIKE[cfg.cat].name} — ${SUB_NAME[cfg.sub]}`;
  const acts = a => (a || []).filter(x => !('grip' in x.set)); // strona nie ma wyboru chwytu
  if (!cfg.dynSet) cfg.dynamic = null; // do 21.12.2026 „w bezruchu” było domyślne — nie wiadomo, czy wybrane, więc pytam jeszcze raz
  const S = { photos: [], cur: -1, sel: null, hover: null, layout: null, moving: false, lines: true, view: { k: 1, x: 0, y: 0 }, res: null, col: [], rng: [], ringAt: {}, shoes: {}, shoeWhyAt: {}, anims: {}, lastCam: null };
  const cur = () => S.photos[S.cur] || null;
  // ── ustawienie aparatu ──
  // Zdjęcia z jednego miejsca (statyw) mają to samo tło. Same wymiary to za mało: dwie sesje z tego samego telefonu mają te same
  // wymiary, a aparat stoi gdzie indziej (suport 130 px niżej) — wspólne punkty z obu sesji psuły dopasowanie buta, suport i skalę.
  // Odcisk tła: jasność w kratce 96×72 i zgodność przy przesunięciu ±5 kratek. Ta sama sesja: ≥0,96 bez przesunięcia; inna: ok. 0,34.
  const camOf = o => o.cam || o.w + 'x' + o.h;
  const median = a => { const b = a.slice().sort((p, q) => p - q), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
  function camMatch(A, B, R = 5) {
    const W = A.W, H = A.H; let best = { s: -1, dx: 0, dy: 0 };
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
      for (let y = Math.max(0, dy); y < H + Math.min(0, dy); y++) for (let x = Math.max(0, dx); x < W + Math.min(0, dx); x++) {
        const a = A.v[y * W + x], b = B.v[(y - dy) * W + (x - dx)]; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; n++;
      }
      const va = saa - sa * sa / n, vb = sbb - sb * sb / n, sc = (sab - sa * sb / n) / (Math.sqrt(va * vb) || 1);
      if (sc > best.s) best = { s: sc, dx, dy };
    }
    return best;
  }
  let camN = 0;
  function assignCam(ph) { // przed dodaniem ph do S.photos
    if (ph.demo) return false;
    try { ph.sig = ph.sig || FITS.camSig(ph.img.getContext('2d').getImageData(0, 0, ph.w, ph.h)); } catch (e) { console.error(e); return false; }
    let best = null;
    for (const o of S.photos) {
      if (o.demo || !o.sig || o.w !== ph.w || o.h !== ph.h) continue;
      const m = camMatch(ph.sig, o.sig); if (!best || m.s > best.s) best = Object.assign(m, { o });
    }
    if (best && best.s >= 0.85 && Math.abs(best.dx) <= 1 && Math.abs(best.dy) <= 1) { ph.cam = camOf(best.o); return false; }
    ph.cam = ph.w + 'x' + ph.h + '#' + (++camN);
    return !!best; // true: są już zdjęcia o tych wymiarach, ale z innego ustawienia aparatu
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
  const wheelPt = id => F.WHEEL_PTS.includes(id);
  // Kół nie ma ani na liście punktów, ani w rachunku: skala z długości korby, poziom z krawędzi zdjęcia (stare punkty kół pomijam).
  // Trenażer (rama trenażera, np. Zwift Ride) nie ma też klasycznego mostka, a rada o kierownicy jest w milimetrach od dłoni.
  // Zostaje punkt kierownicy (do wysokości siodło–kierownica).
  const noTr = id => wheelPt(id) || (cfg.trainer && id === 'stemBase');
  const defs = ph => ph.kind === 'front' ? F.FRONT_PTS : F.SIDE_PTS.filter(d => !noTr(d.id));
  const ptsOf = ph => { if (ph.kind !== 'side') return ph.pts; const o = {}; for (const id in ph.pts) if (!noTr(id)) o[id] = ph.pts[id]; return o; };
  const bikeIds = () => BIKE_ALL.filter(id => !noTr(id));
  const fixedIds = () => BIKE_FIXED.filter(id => !noTr(id));
  const defOf = (ph, id) => defs(ph).find(d => d.id === id);
  const nextTodo = ph => { const d = defs(ph).find(d => !ph.pts[d.id] && !ph.skip[d.id]); return d ? d.id : null; };

  // ── cofanie: każda zmiana punktu (postawienie, przesunięcie, usunięcie) zostawia poprzedni stan ──
  const hist = [];
  const mark = (ph, id, key) => {
    const last = hist[hist.length - 1];
    if (key && last && last.ph === ph && last.id === id && last.key) return; // seria strzałek to jedna zmiana
    hist.push({ ph, id, prev: ph.pts[id] ? Object.assign({}, ph.pts[id]) : null, key: !!key });
    if (hist.length > 200) hist.shift();
  };
  function undo() {
    let h; do h = hist.pop(); while (h && !S.photos.includes(h.ph));
    if (!h) return;
    for (const g of h.group || [h]) { if (g.prev) h.ph.pts[g.id] = g.prev; else delete h.ph.pts[g.id]; delete h.ph.skip[g.id]; }
    reguess(h.ph); shoeRefit(h.ph, h.id);
    const i = S.photos.indexOf(h.ph);
    if (i !== S.cur) { const prev = cur(), v0 = S.view; S.cur = i; if (!keepView(prev, cur(), v0)) fit(); }
    S.sel = h.group || !defOf(h.ph, h.id) ? null : h.id; update();
    toast(h.group ? 'Cofnięte: zatwierdzenie wszystkich punktów.' : `Cofnięte: ${(defOf(h.ph, h.id) || F.SIDE_PTS.find(d => d.id === h.id)).name}${h.prev ? '' : ' — kliknij na zdjęciu, żeby postawić ponownie'}.`);
  }
  function removePoint() { const ph = cur(); if (!ph || !S.sel || !ph.pts[S.sel]) return; mark(ph, S.sel); delete ph.pts[S.sel]; shoeRefit(ph, S.sel); update(); }
  function skipPoint() { const ph = cur(); if (!ph || !S.sel || ph.pts[S.sel]) return; ph.skip[S.sel] = true; S.sel = nextTodo(ph); update(); }

  // ── komunikaty ──
  const toastEl = $('toast');
  let toastT = null;
  const toast = (text, warn, sticky) => {
    clearTimeout(toastT);
    toastEl.textContent = text || ''; toastEl.hidden = !text; toastEl.classList.toggle('warn', !!warn);
    if (text && sticky !== true) toastT = setTimeout(() => { toastEl.hidden = true; }, sticky || (warn ? 7000 : 3200)); // sticky: true — do następnego komunikatu, liczba — tyle milisekund
  };

  // ── ciężkie liczenie w osobnym wątku (worker.js): sylwetka i dopasowanie buta. Na stronie zatrzymywało wszystko na kilka–kilkanaście
  // sekund. Gdy przeglądarka nie umie uruchomić wątku, to samo liczy się tutaj. Po minucie bez pracy wątek znika i oddaje pamięć. ──
  let wk = null, wkBad = false, wkN = 0, wkT = 0, wkGen = 0; const wkQ = new Map(); // wkGen — który to już wątek (nowy nie pamięta zdjęć poprzedniego)
  function wkEnd(err) { if (wk) wk.terminate(); wk = null; clearTimeout(wkT); const q = [...wkQ.values()]; wkQ.clear(); q.forEach(w => w.no(err || new Error('wątek zamknięty'))); }
  function work(op, data, move) {
    if (wkBad) return Promise.reject(new Error('bez wątku w tle'));
    if (!wk) {
      try { wk = new Worker('js/worker.js' + VER); wkGen++; } catch (e) { wkBad = true; return Promise.reject(e); }
      wk.onerror = e => { e.preventDefault(); wkBad = true; wkEnd(new Error(e.message || 'wątek nie wystartował')); };
      wk.onmessage = e => {
        const m = e.data; if (m.prog != null) { if (S.loading) toast(m.prog < 1 ? `Wczytuję model pozy — ${Math.round(m.prog * 100)}% (tylko za pierwszym razem, ok. 32 MB)…` : 'Uruchamiam model pozy…', false, true); return; }
        const w = wkQ.get(m.id); if (!w) return; wkQ.delete(m.id); if (!wkQ.size) wkT = setTimeout(wkEnd, 60000); if ('err' in m) w.no(new Error(m.err)); else w.ok(m.ok);
      };
    }
    clearTimeout(wkT);
    return new Promise((ok, no) => { const id = ++wkN; wkQ.set(id, { ok, no }); wk.postMessage({ id, op, data }, move || []); });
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
    const r = (await pose()).detect(ph.img);
    return r.landmarks && r.landmarks[0] ? r.landmarks[0].map(p => ({ x: p.x, y: p.y })) : null;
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
    return c;
  }
  // zdjęcie z pliku: otwiera, zmniejsza i opisuje je wątek w tle; gdy nie umie (np. HEIC, którego nie zna) — strona
  let phN = 0;
  async function openPhoto(f) {
    if (!wkBad) try {
      const id = ++phN, q = await work('open', { file: f, id, max: MAX_SIDE }), c = document.createElement('canvas'); c.width = q.bmp.width; c.height = q.bmp.height;
      c.getContext('2d', { willReadFrequently: true }).drawImage(q.bmp, 0, 0); q.bmp.close(); // z tego płótna tylko czytam piksele; na ekran idą kopie (photoAt)
      return Object.assign(newPhoto(c, f.name, URL.createObjectURL(q.thumb)), { id, mem: wkGen, fresh: true, sig: q.sig, E: q.E, G: q.G, lv: [null, q.half] });
    } catch (e) { console.warn('otwieram na stronie:', e.message); }
    return newPhoto(await toCanvas(f), f.name);
  }
  const thumbOf = img => { const h = 140, c = document.createElement('canvas'); c.height = h; c.width = Math.max(1, Math.round(img.width * h / img.height)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); };
  const newPhoto = (img, name, thumb) => ({ id: ++phN, img, w: img.width, h: img.height, name, kind: 'side', pts: {}, skip: {}, phase: 'auto', lm: null, thumb: thumb || thumbOf(img), busy: false });

  async function addFiles(list) {
    const isVid = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);
    const files = [...list].filter(f => !isVid(f) && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name)));
    if ([...list].some(isVid)) toast('Filmów ta strona nie analizuje — wyślij film Claude’owi w rozmowie o fittingu. Tutaj dodaj zdjęcia.', true);
    if (!files.length) return;
    for (let i = S.photos.length - 1; i >= 0; i--) if (S.photos[i].demo) S.photos.splice(i, 1); // przykład znika, gdy przychodzą własne zdjęcia
    toast(files.length > 1 ? 'Otwieram zdjęcia…' : 'Otwieram zdjęcie…', false, true);
    let other = false, next = null; const t0 = Date.now(), open = i => { const p = openPhoto(files[i]); p.catch(() => {}); return p; }; hands = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i], p = next || open(i); let ph;
      next = i + 1 < files.length ? p.then(() => open(i + 1), () => open(i + 1)) : null; if (next) next.catch(() => {}); // następne otwiera się, gdy na tym szukam sylwetki
      try { ph = await p; }
      catch (e) { toast(`Nie umiem otworzyć „${f.name}” — spróbuj JPG albo PNG.`, true); continue; }
      if (assignCam(ph)) other = true;
      S.photos.push(ph); if (hands < t0) select(S.photos.length - 1); // gdy ktoś już pracuje na wcześniejszym zdjęciu, nie zabieram mu go sprzed oczu
      await runPose(ph, true);
    }
    if (other) toast(`Nowe zdjęcia są z innego ustawienia aparatu niż wcześniejsze — liczę je osobno (${sideCams().length} ustawienia; punkty nie przechodzą między nimi, a wynik jest dla ustawienia ze zdjęcia, które oglądasz). Jeśli to nowa sesja, usuń stare zdjęcia.`, true, 12000);
  }
  async function runPose(ph, fresh) {
    ph.busy = true; update();
    toast(S.poseOk ? 'Szukam sylwetki…' : 'Wczytuję model pozy (za pierwszym razem ok. 32 MB)…', false, true); S.loading = !S.poseOk;
    await new Promise(r => setTimeout(r, 30)); // niech komunikat zdąży się namalować
    try {
      const lm = await detect(ph); S.poseOk = true; S.loading = false;
      if (!S.photos.includes(ph)) return;
      ph.lm = lm;
      if (lm) {
        if (fresh) ph.kind = looksFront(lm, ph.w, ph.h) ? 'front' : 'side';
        const fp = F.fromPose(lm, ph.w, ph.h, ph.kind);
        Object.assign(ph.pts, fp);
        ph.raw = { heel: fp.heel, toe: fp.toe, ankle: fp.ankle, knee: fp.knee, hip: fp.hip, wrist: fp.wrist }; // punkty modelu przed dopasowaniem buta
      }
      const bike = autoBike(ph), ring = bike ? await ringBBbg(ph) : 0; if (!S.photos.includes(ph)) return;
      if (bike && !cfg.trainer) stemSnap(ph);
      let shoeN = 0;
      if (lm) unifyStatic(ph);
      if (lm && ph.kind === 'side' && (ring || S.ringAt[camOf(ph)]) && S.photos.filter(o => o.kind === 'side' && o.lm && camOf(o) === camOf(ph)).length >= 3) {
        toast('Dopasowuję but na zdjęciach…', false, true); shoeN = await shoeGroupBg(ph); if (!S.photos.includes(ph)) return;
      }
      if (shoeN) placeSaddle(ph);
      if (!shoeN) { unifyCrank(ph); placeSaddle(ph); if (S.shoeWhy) toast(`Buta nie dopasowałem: ${S.shoeWhy}. Suport i długość korby są wspólne dla zdjęć — popraw suport albo oś pedału na jednym zdjęciu.`); }
      if (shoeN && shoeOf(ph) && shoeOf(ph).R.sil) toast(`But z sylwetki na tle — jak w analizie filmu — na ${shoeN} zdjęciach: kostka, pięta i palce z kształtu buta, oś pedału i suport z jednego buta. Sprawdź je i przesuń, jeśli coś nie trafiło.`);
      else if (shoeN) toast(`But dopasowany na ${shoeN} zdjęciach: kostka, pięta, palce, oś pedału i suport z jednego kształtu buta, kolano z długości uda i podudzia. Sprawdź je i przesuń, jeśli coś nie trafiło.`);
      else
      if (lm && ring) toast(`Sylwetka i rower znalezione, suport — ze środka tarczy${ring > 1 ? ` (z ${S.photos.filter(o => o.kind === 'side' && camOf(o) === camOf(ph)).length} zdjęć naraz)` : ''}. Puste kółka to propozycje — sprawdź zwłaszcza środek pedału.`);
      else if (!lm) toast('Nie widzę sylwetki — zaznacz punkty ręcznie.', true);
      else if (ph.kind === 'front') toast('Zdjęcie z przodu — sprawdź punkty.');
      else if (bike) toast('Sylwetka znaleziona, a punkty roweru zaproponowałam z niej. Sprawdź zwłaszcza suport i środek pedału.');
      else toast('Sylwetka znaleziona. Punkty roweru zaznacz ręcznie.', true);
    } catch (e) {
      S.loading = false; console.error(e); toast('Model pozy się nie wczytał — punkty zaznacz ręcznie.', true);
    }
    ph.busy = false; shareBike();
    if (ph === cur()) S.sel = nextTodo(ph);
    update();
  }
  const guessFor = ph => {
    const K = {}; for (const id of ['bb', 'pedal']) if (ph.pts[id] && !ph.pts[id].guess) K[id] = ph.pts[id];
    return F.guessBike(ph.pts, cfg, null, ph.phase, K);
  };
  // rower: punkty zaproponowane z typowej geometrii i sylwetki (wszystko „do sprawdzenia”).
  // Zwraca 'body' (coś dopisano) albo false (nic nie dopisano).
  function autoBike(ph) {
    if (ph.kind !== 'side' || ph.demo || bikeIds().every(id => ph.pts[id])) return false;
    const G = guessFor(ph); let n = 0;
    for (const id of bikeIds()) if (G[id] && !ph.pts[id]) { ph.pts[id] = G[id]; delete ph.skip[id]; n++; }
    return n ? 'body' : false;
  }
  // Mostek z obrazu (detect.js): propozycja z sylwetki chybia zwykle o 1–3 cm, najczęściej za nisko. Szukam górnej krawędzi
  // mostka w okolicy propozycji, oś mostka kładę w połowie jego grubości, oś sterów — za tylnym końcem. Poprawiam tylko propozycję;
  // przesuniętego albo zatwierdzonego punktu nie ruszam, a gdy krawędzi nie widać (ciemny mostek na ciemnym tle) — zostaje propozycja.
  function stemSnap(ph) {
    const a = ph.pts.stemBase, b = ph.pts.bar;
    if (!window.FITD || !window.FITD.stem || ph.kind !== 'side' || ph.demo || !a || !b || !a.guess || !b.guess || !(a.pxmm > 0)) return false;
    const pad = 100 * a.pxmm, x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad)), y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
    const x1 = Math.min(ph.w, Math.ceil(Math.max(a.x, b.x) + pad)), y1 = Math.min(ph.h, Math.ceil(Math.max(a.y, b.y) + pad));
    if (x1 - x0 < 20 || y1 - y0 < 20) return false;
    let r = null;
    try { r = window.FITD.stem(ph.img.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0), { a: { x: a.x - x0, y: a.y - y0 }, b: { x: b.x - x0, y: b.y - y0 }, pxmm: a.pxmm }); } catch (e) { console.error(e); return false; }
    if (!r || !(r.conf >= (window.FITD.STEM_CONF || 0.5))) return false;
    const A = { x: r.a.x + x0, y: r.a.y + y0 }, B = { x: r.b.x + x0, y: r.b.y + y0 };
    if (F.dist(A, a) > 60 * a.pxmm || F.dist(B, b) > 60 * a.pxmm) return false;
    ph.pts.stemBase = { x: A.x, y: A.y, auto: true, stem: true }; ph.pts.bar = { x: B.x, y: B.y, auto: true, stem: true };
    return true;
  }
  // Suport ze środka tarczy albo osłony tarczy (detect.js) zamiast z typowej geometrii czy spod stopy — te chybiają o kilka
  // centymetrów. Przy co najmniej trzech zdjęciach z boku o tych samych wymiarach (statyw) szukam na medianie zdjęć, na której
  // nóg już nie ma; przy jednym–dwóch — na każdym zdjęciu osobno, z ostrzejszym progiem. Poprawiam tylko suport, który jest
  // jeszcze propozycją (także wcześniejszy z tarczy); przesuniętego albo zatwierdzonego nie ruszam. Zwraca liczbę poprawionych zdjęć.
  const ringTodo = g => g.filter(o => o.pts.bb && o.pts.bb.auto && (o.pts.bb.guess || o.pts.bb.ring) && o.pts.pedal);
  function ringPlan(ph) {
    if (!window.FITD || !window.FITD.chainring || ph.kind !== 'side' || ph.demo) return null;
    const group = S.photos.filter(o => o.kind === 'side' && !o.demo && !o.busy && camOf(o) === camOf(ph)).concat(ph.busy ? [ph] : []);
    const todo = ringTodo(group); if (!todo.length) return null;
    const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const hx = med(todo.map(o => o.pts.bb.x)), hy = med(todo.map(o => o.pts.bb.y)), r = med(todo.map(o => F.dist(o.pts.bb, o.pts.pedal)));
    if (!(r > 6)) return null;
    const R = 2.2 * r, x0 = Math.max(0, Math.floor(hx - R)), y0 = Math.max(0, Math.floor(hy - R));
    const cw = Math.min(ph.w, Math.ceil(hx + R)) - x0, chh = Math.min(ph.h, Math.ceil(hy + R)) - y0;
    if (cw < 10 || chh < 10) return null;
    const crop = o => o.img.getContext('2d').getImageData(x0, y0, cw, chh), hint = { x: hx - x0, y: hy - y0, r };
    return { group, x0, y0, q: { crops: group.map(crop), hint } };
  }
  function ringBB(ph) { const p = ringPlan(ph); if (!p) return 0; try { return ringDone(ph, p, window.FITD.ringOf(p.q.crops, p.q.hint)); } catch (e) { console.error(e); return 0; } }
  async function ringBBbg(ph) { if (wkBad) return ringBB(ph); const p = ringPlan(ph); if (!p) return 0; let f; try { f = await work('ring', p.q); } catch (e) { return ringBB(ph); } return ringDone(ph, p, f); }
  function ringDone(ph, { group, x0, y0 }, found) {
    const todo = ringTodo(group), med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    if (!found || !todo.length) return 0;
    const bb = { x: found.x + x0, y: found.y + y0, auto: true, ring: true, rr: found.r };
    S.ringAt[camOf(ph)] = { x: bb.x, y: bb.y }; // środek osłony tarczy — podpowiedź dla dopasowania buta
    for (const o of todo) { o.pts.bb = Object.assign({}, bb); delete o.skip.bb; reguess(o); }
    // Środek pedału spod stopy wypada za blisko pięty, raz bliżej, raz dalej od suportu (zależnie od położenia korby), a na
    // trenażerze bez kół odległość suport–pedał to skala zdjęcia. Pedał stawiam więc na okręgu wokół suportu z tarczy, w kierunku
    // stopy. Promień: przy trzech i więcej ujęciach mediana tych odległości (na nagraniach z trenażera ±5 %), przy jednym–dwóch —
    // korba w skali typowej nogi, jak w propozycji bez tarczy (odległość z jednego ujęcia myli się nawet o 25 %).
    const feet = todo.filter(o => o.pts.pedal && o.pts.pedal.guess);
    const Rc = group.length >= 3 && feet.length >= 3 ? med(feet.map(o => F.dist(bb, o.pts.pedal))) : null;
    const legC = P => P.hip && P.knee && P.ankle && cfg.crank ? (F.dist(P.hip, P.knee) + F.dist(P.knee, P.ankle)) / (cfg.inseam ? cfg.inseam * 10 + 10 : 850) * cfg.crank : null;
    for (const o of feet) {
      const c = Rc || legC(o.pts), d = F.dist(bb, o.pts.pedal);
      if (c && d > 1) o.pts.pedal = { x: bb.x + (o.pts.pedal.x - bb.x) * c / d, y: bb.y + (o.pts.pedal.y - bb.y) * c / d, auto: true, ring: true };
    }
    return todo.length;
  }
  // ── ten sam but na 3+ zdjęciach z boku (shoe.js): kostka, pięta, palce i oś pedału z jednego sztywnego kształtu buta,
  // suport ze środka okręgu osi pedału (płaszczyzna pedału, ok. 2,5 cm niżej niż środek osłony tarczy — perspektywa),
  // kolano z długości uda i podudzia. Punkty przesunięte ręcznie zostają; ich położenie wchodzi do dopasowania. ──
  const PH_DEG = { top: 0, front: 90, bottom: 180, back: 270 };
  const SHOE_K = ['ankle', 'heel', 'toe', 'pedal'];
  const shoeSrc = (o, k) => o.pts[k] && !o.pts[k].auto ? o.pts[k] : o.raw[k];
  function shoeShots(g, ring, facing) {
    // położenie korby: środek buta (pięta–palce) wokół osłony tarczy, zaokrąglone do pełnej godziny, gdy blisko. Nie z propozycji
    // osi pedału — ta bywa zgadnięta z sylwetki daleko od stopy (zależnie od kolejności wczytania zdjęć).
    const midOf = o => { const h = shoeSrc(o, 'heel'), t = shoeSrc(o, 'toe'); return { x: (h.x + t.x) / 2, y: (h.y + t.y) / 2 }; };
    const nomOf = o => {
      if (PH_DEG[o.phase] != null) return PH_DEG[o.phase];
      const p = o.pts.pedal && !o.pts.pedal.auto ? o.pts.pedal : midOf(o);
      const d = (Math.atan2(facing * (p.x - ring.x), -(p.y - ring.y)) * 180 / Math.PI + 360) % 360, q = Math.round(d / 90) * 90 % 360;
      return Math.abs(((d - q + 540) % 360) - 180) < 35 ? q : d;
    };
    return g.map(o => {
      if (!o.E) { const id = o.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, o.w, o.h); o.E = FITS.edges(id, edgeK(o)); o.G = FITS.gray(id, 2 * edgeK(o)); }
      const man = {}; for (const k of SHOE_K) man[k] = !!(o.pts[k] && !o.pts[k].auto);
      return { id: o.id, mem: o.mem, E: o.E, G: o.G, P: { heel: shoeSrc(o, 'heel'), toe: shoeSrc(o, 'toe'), ankle: shoeSrc(o, 'ankle'), pedal: man.pedal ? o.pts.pedal : midOf(o) }, man, nom: nomOf(o) };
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
  // wynik dopasowania na zdjęcia: punkty buta (tylko te nieprzesunięte ręcznie), suport, kolano z długości uda i podudzia, animacja
  function shoeApply(g, R, facing, ring) {
    const put = (o, k, p, extra) => { if (o.pts[k] && !o.pts[k].auto) return; o.pts[k] = Object.assign({ x: p.x, y: p.y, auto: true, shoe: true }, extra || {}); delete o.skip[k]; };
    g.forEach((o, j) => {
      for (const k of SHOE_K) put(o, k, R.per[j][k]);
      if (!o.pts.bb || (o.pts.bb.auto && !o.pts.bb.ped)) put(o, 'bb', R.bb, { fit: true, rr: R.r, cr: R.r });
      else if (!(o.pts.bb.cr > 5)) o.pts.bb = Object.assign({}, o.pts.bb, { cr: R.r }); // suport ręczny: długość korby i tak zablokowana
      if (o.pts.pedal && o.pts.pedal.auto && o.pts.bb.cr > 5) Object.assign(o.pts.pedal, crankLock(o, o.pts.pedal)); // oś dokładnie na okręgu korby
    });
    const okK = g.filter(o => o.pts.hip && shoeSrc(o, 'knee') && o.pts.ankle);
    let L1 = null, L2 = null;
    S.shoeWarn = null;
    if (okK.length >= 3) {
      const lf = legFit(okK, o => shoeSrc(o, 'knee')); L1 = lf.L1; L2 = lf.L2; S.shoeWarn = lf.warn;
      // Kolano z długości tam, gdzie noga jest zgięta. Przy prawie prostej nodze (pedał na dole) kąt z długości jest bardzo czuły:
      // 1,5% długości to 0° albo 10° — tam lepiej widać zgięcie wprost, z odejścia kolana od linii biodro–kostka, więc biorę kolano
      // z modelu pozy (płynnie: z długości od 40°, z modelu poniżej 20°).
      const flexAt = (H, K, A) => { const a1 = Math.atan2(H.y - K.y, H.x - K.x), a2 = Math.atan2(A.y - K.y, A.x - K.x); let d = Math.abs(a1 - a2) * 180 / Math.PI; if (d > 180) d = 360 - d; return 180 - d; };
      for (const o of okK) {
        if (o.pts.knee && !o.pts.knee.auto) continue;
        if (F.dist(o.pts.hip, o.pts.ankle) < 1) continue;
        const K0 = o.raw.knee || o.pts.knee, Ki = kneeIK(o.pts.hip, o.pts.ankle, L1, L2, K0), w = Math.min(1, Math.max(0, (flexAt(o.pts.hip, Ki, o.pts.ankle) - 20) / 20));
        o.pts.knee = Object.assign({ x: w * Ki.x + (1 - w) * K0.x, y: w * Ki.y + (1 - w) * K0.y }, { auto: true, ik: w > 0.5 });
      }
    }
    // biodro w obrocie: z każdego zdjęcia, interpolowane po kącie korby (przy średniej noga przy 6:00 potrafiła się wyprostować)
    const hj = g.map((o, j) => [o.pts.hip, R.per[j].deg]).filter(q => q[0]);
    let hip = null;
    if (hj.length === g.length) { const fx = FITS.periodic(hj.map(q => q[1]), hj.map(q => q[0].x)), fy = FITS.periodic(hj.map(q => q[1]), hj.map(q => q[0].y)); hip = deg => ({ x: fx(deg), y: fy(deg) }); }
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
    return { crops, box, hints, shank, facing, ring, size: { w: g[0].w, h: g[0].h }, shots };
  }
  // dopasowanie rozsądne: suport blisko osłony tarczy, promień korby jak odległość osłona–stopa, korba w różnych położeniach
  function shoeSane(R, ring, g) {
    const feet = g.map(o => shoeSrc(o, 'ankle')), med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const rr = med(feet.map(p => F.dist(p, ring))); // kostka krąży mniej więcej po okręgu korby wokół suportu
    const spread = Math.max(...R.per.map(q => q.deg)) - Math.min(...R.per.map(q => q.deg));
    const ok = F.dist(R.bb, ring) < 0.45 * R.r && R.r > 0.5 * rr && R.r < 1.4 * rr && spread > 60;
    if (!ok) console.warn('dopasowanie buta odrzucone', { bb: R.bb, r: R.r, rr, spread });
    return ok;
  }
  // Trzy kroki: shoePlan zbiera dane dla każdego ustawienia aparatu i oddaje ciężkie liczenie (yield) temu, kto go prowadzi — na stronie
  // (shoeGroup) albo w osobnym wątku (shoeGroupBg); shoeDone wpisuje wyniki na zdjęcia. now — zdjęcie właśnie wczytywane (jeszcze „busy”)
  function* shoePlan(now) {
    const G = {}, res = [], whys = {};
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && (!o.busy || o === now) && o.lm && o.raw) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    const why = (g, t) => { whys[camOf(g[0])] = t; };
    for (const g of Object.values(G)) {
      if (g.length < 3) continue;
      if (!g.every(o => ['heel', 'toe', 'ankle'].every(k => shoeSrc(o, k)))) { why(g, 'model pozy nie znalazł stopy na każdym zdjęciu'); continue; }
      const rb = S.ringAt[camOf(g[0])] || g.map(o => o.pts.bb).find(b => b && b.ring); if (!rb) { why(g, 'nie znalazłem osłony tarczy (środka korby)'); continue; }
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
          if (bad(found)) { console.warn('osłony tarczy nie znalazłam tam, gdzie może być suport', { ring, found, E }); why(g, 'osłona tarczy nie leży tam, gdzie może być suport'); continue; }
          ring = found; S.ringAt[camOf(g[0])] = ring;
          for (const o of g) if (o.pts.bb && o.pts.bb.auto) o.pts.bb = { x: ring.x, y: ring.y, auto: true, ring: true };
        }
      }
      // najpierw jak w analizie filmu: sylwetka buta na tle z mediany zdjęć; gdy nie wyjdzie — szablon z krawędzi
      let R = null, silWhy = null;
      { const inp = silInput(g, ring, facing), q = inp && (yield ['sil', inp]); if (q && q.per) R = q; else silWhy = q && q.why; }
      if (R && !shoeSane(R, ring, g)) { silWhy = 'oś pedału z sylwetki nie układa się w okrąg korby'; R = null; }
      if (!R) {
        R = yield ['fit', { shots: shoeShots(g, ring, facing), ring, size: { w: g[0].w, h: g[0].h }, facing }];
        if (!R) { why(g, 'nie znalazłem tego samego buta na wszystkich zdjęciach'); continue; }
        if (!shoeSane(R, ring, g)) { why(g, 'oś pedału nie układa się w okrąg korby wokół osłony tarczy'); continue; }
        if (silWhy) R.silWhy = silWhy;
      }
      res.push({ g, R, facing, ring });
    }
    return { res, whys };
  }
  function shoeDone({ res, whys }, now) {
    S.shoes = {}; S.shoeWhyAt = whys; S.anims = {}; let n = 0;
    for (const q of res) { shoeApply(q.g, q.R, q.facing, q.ring); if (!now || q.g.includes(now)) n += q.g.length; } // liczba dla ustawienia wczytywanego zdjęcia
    S.shoeWhy = (now ? whys[camOf(now)] : Object.values(whys)[0]) || null;
    return n;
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
  // poprawka punktu buta na jednym zdjęciu przenosi się na pozostałe: ten sam but, więc kostka, pięta i palce leżą w nim
  // w tym samym miejscu, a oś pedału przesunięta ręcznie ustala oś w bucie i od nowa suport z okręgiem korby
  // punkty, które na zdjęciach z tego samego miejsca stoją w miejscu: rower (siodło, suport, kierownica, mostek, koła),
  // biodro na siodle i nadgarstek na kierownicy. Ostatnia poprawka na którymkolwiek zdjęciu przechodzi na wszystkie pozostałe
  // (także te zatwierdzone wcześniej) — jako poprawiony punkt, więc dopasowanie buta go już nie rusza. Cofnij cofa każde zdjęcie osobno.
  // biodro wspólne tylko dla zdjęć w bezruchu: w jeździe porusza się ok. 3 cm w pionie (klatki filmu 7: wspólne biodro przy pedale
  // na dole wychodziło 23 mm za wysoko i kolano 27° zamiast 32°)
  const SHARED = () => fixedIds().concat(cfg.dynamic === true ? ['wrist'] : ['hip', 'wrist']);
  function sharePoint(ph, id) {
    if (ph.kind !== 'side' || !SHARED().includes(id) || !ph.pts[id] || ph.pts[id].auto) return 0;
    let n = 0; const p = ph.pts[id];
    for (const o of S.photos) {
      if (o === ph || o.kind !== 'side' || o.demo || camOf(o) !== camOf(ph)) continue;
      const q = o.pts[id]; if (q && q.x === p.x && q.y === p.y) continue; // punkt stały: ostatnia poprawka obowiązuje na wszystkich zdjęciach
      mark(o, id); o.pts[id] = Object.assign({ x: p.x, y: p.y, shared: true }, id === 'bb' && p.cr ? { cr: p.cr, rr: p.rr } : {}); delete o.skip[id]; reguess(o); n++;
    }
    return n;
  }
  // Gdy buta nie udało się dopasować: zdjęcia z jednego miejsca i tak mają jeden suport i jedną korbę. Każde zdjęcie z osobną
  // propozycją suportu i osi pedału dawało inną skalę (milimetry liczę z długości korby) — rura podsiodłowa wychodziła
  // 584, 669 i 779 mm na trzech zdjęciach tego samego roweru. Wspólny suport (ręczny, jeśli jest; inaczej mediana propozycji)
  // i wspólny promień korby (mediana odległości suport–oś pedału); propozycje osi pedału kładę na tym okręgu.
  // Punkty stałe (rower, biodro, nadgarstek) z propozycji: na zdjęciach z jednego miejsca jedno położenie — punkt poprawiony
  // ręcznie, a bez niego mediana propozycji ze zdjęć. Inaczej siodło zgadywane z biodra na każdym zdjęciu osobno dawało
  // różną wysokość siodła (608, 621, 649 mm) przy tym samym rowerze.
  function unifyStatic(now) {
    const G = {};
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && (!o.busy || o === now) && o.lm) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    // Mediana z własnych propozycji każdego zdjęcia (model pozy, wykrycie roweru), nie z punktów już ujednoliconych: tak zależała od
    // kolejności wczytania — z tych samych czterech zdjęć kolano na dole wychodziło 20° albo 26°. Przy parzystej liczbie — średnia
    // dwóch środkowych.
    for (const g of Object.values(G)) {
      for (const o of g) { o.own = o.own || {}; for (const id of SHARED()) if (id !== 'bb' && o.pts[id] && o.pts[id].auto && !o.own[id]) o.own[id] = { x: o.pts[id].x, y: o.pts[id].y }; }
      // z jazdy: każde zdjęcie ma swoje biodro (z modelu pozy) — także tam, gdzie było kopią biodra poprawionego na innym zdjęciu;
      // zostaje tylko biodro postawione ręcznie na tym zdjęciu
      if (cfg.dynamic === true) for (const o of g) { const h = o.pts.hip; if (h && (h.auto || h.shared) && o.raw && o.raw.hip) { o.pts.hip = Object.assign({}, h, { x: o.raw.hip.x, y: o.raw.hip.y, auto: true }); delete o.pts.hip.shared; delete o.pts.hip.guess; } }
      if (g.length < 2) continue;
      for (const id of SHARED()) {
        if (id === 'bb') continue; // suport — z dopasowania buta albo unifyCrank
        const have = g.filter(o => o.pts[id]); if (have.length < 2) continue;
        const own = o => (id === 'hip' || id === 'wrist') && o.raw && o.raw[id] ? o.raw[id] : o.own[id] || o.pts[id];
        const man = have.find(o => !o.pts[id].auto), p = man ? man.pts[id] : { x: median(have.map(o => own(o).x)), y: median(have.map(o => own(o).y)) };
        // bez flagi „guess”: inaczej każde zdjęcie przy następnym przeliczeniu zgadywało punkt od nowa, po swojemu
        for (const o of have) if (o.pts[id].auto) { o.pts[id] = Object.assign({}, o.pts[id], { x: p.x, y: p.y }); delete o.pts[id].guess; }
      }
    }
  }
  function unifyCrank(now) {
    const G = {};
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && (!o.busy || o === now) && o.pts.bb) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    for (const g of Object.values(G)) {
      if (g.length < 2 || S.shoes[camOf(g[0])]) continue;
      // jak w unifyStatic: z własnych propozycji zdjęć (pierwszych, przed ujednoliceniem), żeby wynik nie zależał od kolejności
      for (const o of g) { o.own = o.own || {}; for (const k of ['bb', 'pedal']) if (o.pts[k] && o.pts[k].auto && !o.own[k]) o.own[k] = { x: o.pts[k].x, y: o.pts[k].y }; }
      const ownOf = (o, k) => (o.pts[k].auto && o.own[k]) || o.pts[k];
      const man = g.map(o => o.pts.bb).filter(b => !b.auto), med = median;
      const bb = man.length ? man[0] : { x: med(g.map(o => ownOf(o, 'bb').x)), y: med(g.map(o => ownOf(o, 'bb').y)) };
      for (const o of g) if (o.pts.bb.auto) o.pts.bb = Object.assign({}, o.pts.bb, { x: bb.x, y: bb.y });
      const wp = g.filter(o => o.pts.pedal); if (wp.length < 2) continue;
      const manP = wp.filter(o => !o.pts.pedal.auto), r = med((manP.length ? manP : wp).map(o => F.dist(ownOf(o, 'pedal'), bb)));
      if (!(r > 5)) continue;
      for (const o of wp) if (o.pts.pedal.auto) { const p = ownOf(o, 'pedal'), d = F.dist(p, bb) || 1; o.pts.pedal = Object.assign({}, o.pts.pedal, { x: bb.x + (p.x - bb.x) * r / d, y: bb.y + (p.y - bb.y) * r / d }); }
      for (const o of g) if (o.pts.bb.auto || !(o.pts.bb.cr > 5)) o.pts.bb.cr = r;
    }
  }
  // Propozycja siodła od nowa, gdy suport i skala są już wspólne: środek siodła na rurze podsiodłowej (ok. 73,5°), 65 mm pod
  // stawem biodrowym, długość siodła 265 mm. Wcześniejsza propozycja powstawała z suportu zgadniętego z sylwetki na jednym
  // zdjęciu i potrafiła wypaść kilkanaście centymetrów za biodrem (rura podsiodłowa „900 mm”).
  function placeSaddle(now) {
    const G = {};
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && (!o.busy || o === now) && o.pts.bb && o.pts.hip) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    for (const g of Object.values(G)) {
      const o0 = g[0], bb = o0.pts.bb, cr = bb.cr; if (!(cr > 5) || !cfg.crank) continue;
      if (g.some(o => ['saddleBack', 'saddleNose'].some(k => o.pts[k] && !o.pts[k].auto))) continue; // siodło poprawione ręcznie — zostaje
      const px = mm => mm * cr / cfg.crank, f = o0.pts.wrist ? Math.sign(o0.pts.wrist.x - o0.pts.hip.x) || 1 : 1;
      const hip = { x: g.reduce((a, o) => a + o.pts.hip.x, 0) / g.length, y: g.reduce((a, o) => a + o.pts.hip.y, 0) / g.length };
      const h = (bb.y - hip.y) - px(65); if (!(h > px(380))) continue;
      const m = { x: bb.x - f * h / Math.tan(73.5 * Math.PI / 180), y: bb.y - h }, half = px(265 / 2);
      for (const o of g) { o.pts.saddleBack = { x: m.x - f * half, y: m.y, auto: true }; o.pts.saddleNose = { x: m.x + f * half, y: m.y, auto: true }; }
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
    p.cr = old.cr; if (old.rr) p.rr = old.rr;
    const g = S.photos.filter(o => o.kind === 'side' && camOf(o) === camOf(ph));
    for (const o of g) {
      const q = o.pts.pedal, b0 = o === ph ? old : o.pts.bb; if (!q || !b0) continue;
      o.pts.pedal = Object.assign({}, q, { x: p.x + (q.x - b0.x), y: p.y + (q.y - b0.y) }); // korba przesuwa się razem z suportem
      if (o !== ph) o.pts.bb = Object.assign({}, o.pts.bb, { x: p.x, y: p.y, cr: old.cr, shared: true }, o.pts.bb.auto ? {} : {});
    }
  }
  function shoeRefit(ph, id) {
    if (id === 'pedal' && ph.pts.bb && ph.pts.bb.cr > 5) return false; // korba zablokowana: zmiana godziny tylko na tym zdjęciu
    const sh = shoeOf(ph); if (!sh || !SHOE_K.concat(['knee', 'hip']).includes(id) || !sh.photos.includes(ph)) return false;
    const g = sh.photos.filter(o => S.photos.includes(o)); if (g.length < 3 || g.length !== sh.photos.length) return false;
    try {
      shoeApply(g, FITS.refit(sh.R, shoeShots(g, sh.ring, sh.facing), sh.ring, { w: g[0].w, h: g[0].h }, sh.facing), sh.facing, sh.ring); delete S.anims[camOf(ph)]; if (S.shoeWarn && id === 'knee') toast(S.shoeWarn);
    }
    catch (e) { console.error(e); return false; }
    return true;
  }
  // Suport z osi pedału: gdy na co najmniej trzech zdjęciach z boku z tego samego miejsca (te same wymiary) oś pedału jest
  // ustawiona ręcznie (przesunięta albo zatwierdzona), suport to środek okręgu przez te osie — pewniejszy niż środek tarczy.
  // Zastępuje tylko suport, który jest propozycją; ustawionego ręcznie nie ruszam. Zwraca liczbę zdjęć ze zmienionym suportem.
  function pedBB() {
    const G = {}; let n = 0;
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && !o.busy) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    for (const g of Object.values(G)) {
      const c = F.pedalCircle(g.filter(o => o.pts.pedal && !o.pts.pedal.auto).map(o => o.pts.pedal));
      if (!c) continue;
      for (const o of g) {
        const b = o.pts.bb; if (b && !b.auto) continue;
        if (b && b.ped && Math.hypot(b.x - c.x, b.y - c.y) < 0.5) continue;
        o.pts.bb = { x: c.x, y: c.y, auto: true, ped: true, rr: c.r, cr: c.r }; delete o.skip.bb; n++; // promień korby z osi pedału — zablokowany
      }
    }
    return n;
  }
  // propozycje, których nikt jeszcze nie ruszył, idą za poprawkami: innymi punktami, położeniem korby, ustawieniami
  function reguess(ph) {
    if (ph.kind !== 'side' || !BIKE_ALL.some(id => ph.pts[id] && ph.pts[id].guess)) return;
    const G = guessFor(ph);
    for (const id of BIKE_ALL) if (ph.pts[id] && ph.pts[id].guess && G[id]) ph.pts[id] = G[id];
  }
  // keep — przejście między zdjęciami przez użytkownika: powiększenie i miejsce zostają (keepView); nowe albo usunięte zdjęcie — całość
  function select(i, keep) {
    const prev = cur(), v0 = S.view;
    S.cur = clamp(i, -1, S.photos.length - 1);
    const ph = cur(); S.sel = ph ? nextTodo(ph) : null;
    if (!(keep && keepView(prev, ph, v0))) fit(); if (ph !== prev) dropLevels(ph); update();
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
    const [ph] = S.photos.splice(i, 1); if (ph && /^blob:/.test(ph.thumb)) URL.revokeObjectURL(ph.thumb);
    select(S.photos.length ? Math.min(S.cur >= i ? Math.max(0, S.cur - (S.cur > i || S.cur === S.photos.length ? 1 : 0)) : S.cur, S.photos.length - 1) : -1);
  }
  function setKind(kind) {
    const ph = cur(); if (!ph || ph.kind === kind) return;
    ph.kind = kind; ph.pts = ph.lm ? F.fromPose(ph.lm, ph.w, ph.h, kind) : {}; ph.skip = {};
    autoBike(ph);
    S.sel = nextTodo(ph); update();
  }

  // ── przykład: narysowana sylwetka z punktami (żeby zobaczyć stronę bez własnego zdjęcia) ──
  function addDemo(o) {
    const d = F.demo(o || {}), c = document.createElement('canvas'); c.width = d.w; c.height = d.h;
    const x = c.getContext('2d'), P = d.pts, s = d.wheelPx / 339;
    const g = x.createLinearGradient(0, 0, 0, d.h); g.addColorStop(0, '#dfe5ec'); g.addColorStop(1, '#c3ccd6');
    x.fillStyle = g; x.fillRect(0, 0, d.w, d.h);
    const floor = P.rearAxle.y + d.wheelPx; x.fillStyle = '#aab3bf'; x.fillRect(0, floor, d.w, d.h - floor);
    x.lineCap = 'round'; x.lineJoin = 'round';
    const L = (pts, col, w) => { x.strokeStyle = col; x.lineWidth = w * s; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.stroke(); };
    const mid = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    for (const a of [P.rearAxle, P.frontAxle]) { x.strokeStyle = '#23272e'; x.lineWidth = 26 * s; x.beginPath(); x.arc(a.x, a.y, d.wheelPx - 13 * s, 0, 7); x.stroke(); x.strokeStyle = '#8d96a3'; x.lineWidth = 2; x.beginPath(); x.arc(a.x, a.y, d.wheelPx - 32 * s, 0, 7); x.stroke(); }
    const sad = mid(P.saddleBack, P.saddleNose, 0.5), seatTop = mid(P.bb, sad, 0.82), headTop = mid(P.stemBase, P.frontAxle, 0.1), headBot = mid(P.stemBase, P.frontAxle, 0.32);
    const far = { x: 2 * P.bb.x - P.pedal.x, y: 2 * P.bb.y - P.pedal.y };
    L([P.bb, far], '#6d7682', 16);
    L([P.rearAxle, P.bb, seatTop, P.rearAxle], '#2f6fed', 18); L([seatTop, headTop], '#2f6fed', 18); L([P.bb, headBot], '#2f6fed', 22);
    L([sad, seatTop], '#3a3f47', 14); L([headBot, P.frontAxle], '#3a3f47', 16); L([P.stemBase, headBot], '#3a3f47', 22); L([P.stemBase, P.bar], '#3a3f47', 16);
    L([P.saddleBack, P.saddleNose], '#16181c', 22);
    L([P.bar, mid(P.bar, P.wrist, 0.9), { x: P.wrist.x + (P.wrist.x - P.bar.x) * 0.25, y: P.wrist.y + 90 * s }], '#16181c', 14);
    L([P.bb, P.pedal], '#16181c', 18);
    L([P.hip, P.knee], '#252b36', 78); L([P.knee, P.ankle], '#252b36', 54);
    x.fillStyle = '#f2f4f7'; x.beginPath(); x.moveTo(P.heel.x, P.heel.y); x.lineTo(P.toe.x, P.toe.y); x.lineTo(mid(P.ankle, P.toe, 0.45).x, mid(P.ankle, P.toe, 0.45).y - 26 * s); x.lineTo(P.ankle.x, P.ankle.y - 14 * s); x.closePath(); x.fill();
    L([P.hip, P.shoulder], '#e0563f', 110); L([P.shoulder, P.elbow], '#e0563f', 52); L([P.elbow, P.wrist], '#d9a07a', 40);
    const u = { x: (P.shoulder.x - P.hip.x), y: (P.shoulder.y - P.hip.y) }, ul = Math.hypot(u.x, u.y), hd = { x: P.shoulder.x + u.x / ul * 150 * s, y: P.shoulder.y + u.y / ul * 150 * s - 60 * s };
    x.fillStyle = '#d9a07a'; x.beginPath(); x.arc(hd.x, hd.y, d.headPx * 1.5, 0, 7); x.fill();
    x.fillStyle = '#16181c'; x.beginPath(); x.arc(hd.x, hd.y - 10 * s, d.headPx * 1.65, Math.PI * 0.95, Math.PI * 2.05); x.fill();
    const ph = newPhoto(c, 'Przykład'); ph.pts = JSON.parse(JSON.stringify(P)); ph.demo = true;
    S.photos.push(ph); select(S.photos.length - 1);
    toast('Przykład: siodło za nisko, kierownica za nisko. Przeciągnij punkty i zobacz, jak zmieniają się zalecenia.');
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
    const hint = $('hint'), tools = $('tools'), t = hint.hidden ? 0 : hint.offsetTop + hint.offsetHeight + 4, b = tools.hidden ? 0 : VB.H - tools.offsetTop + 4;
    if (t !== VB.top || b !== VB.bottom) { VB.top = t; VB.bottom = b; relayout(); draw(); }
  }
  function fit() {
    const ph = cur(); if (!ph) return;
    const W = VB.W, H = VB.H, k = Math.min(W / ph.w, H / ph.h) * 0.97;
    S.view = { k, x: (W - ph.w * k) / 2, y: (H - ph.h * k) / 2 };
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
  const relayout = () => { if (S.layout) S.layout.old = true; };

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
  const TL = THEMES.telemetria, TXT = new Map(), TILES = new Map();
  const fontOf = (f, u) => `${f[0]} ${f[1] * u}px ${f[2]},system-ui,sans-serif`;
  const mctx = document.createElement('canvas').getContext('2d');
  const textW = (f, t) => { const k = f[0] + f[1] + f[2] + '|' + t; let w = TXT.get(k); if (w == null) { mctx.font = fontOf(f, 1); w = mctx.measureText(t).width; if (TXT.size > 600) TXT.clear(); TXT.set(k, w); } return w; };
  const rngTxt = inf => {
    if (!inf || !inf.range) return '';
    const [lo, hi] = inf.range, un = inf.unit === 'mm' ? ' mm' : '°';
    return 'norma ' + (lo == null ? `do ${F.N(hi)}${un}` : hi == null ? `od ${F.N(lo)}${un}` : `${F.N(lo)}–${F.N(hi)}${un}`).replace('–−', ' … −');
  };
  // treść i wymiary kafelka w pikselach ekranu
  function sizeTile(n) {
    const f = TL.fonts, inf = n.inf, L = TL.lineH;
    n.aft = inf && inf.after != null ? '→ ' + F.N(inf.after) + (inf.unit === 'mm' ? ' mm' : '°') : '';
    n.bar = !!(inf && inf.range && inf.value != null); // pasek zakresu; granice normy stoją pod nim zamiast linii „norma …”
    n.sub = n.bar ? '' : rngTxt(inf);
    n.wVal = textW(f.val, n.text);
    n.w = Math.max(textW(f.name, n.name), n.wVal + (n.aft ? textW(f.sub, n.aft) + 5 : 0), n.sub ? textW(f.sub, n.sub) : 0) + 2 * TL.padX;
    n.h = L[0] + L[1] + (n.sub ? L[2] : 0) + 2 * TL.padY;
    if (n.bar) { n.w = Math.max(n.w, 2 * TL.padX + 78); n.h += 20; }
    n.key = [n.name, n.text, n.aft, n.sub, n.color, n.bar ? [inf.range[0], inf.range[1], inf.value.toFixed(2), inf.after == null ? '' : inf.after.toFixed(2), inf.unit].join() : ''].join('|');
  }
  // kafelek w lewym górnym rogu układu c, w pikselach ekranu
  function drawTile(c, n) {
    const w = n.w, h = n.h, px = TL.padX, py = TL.padY, [h1, h2, h3] = TL.lineH, f = TL.fonts, ink = TL.ink, r = TL.box.r;
    c.save(); c.shadowColor = TL.box.shadow; c.shadowBlur = 10; c.shadowOffsetY = 1.5;
    c.fillStyle = TL.box.bg; c.beginPath(); if (c.roundRect) c.roundRect(0, 0, w, h, r); else c.rect(0, 0, w, h); c.fill(); c.restore();
    if (n.bar) rangeBar(c, n); else { c.fillStyle = n.color; c.fillRect(r, h - 1.6, w - 2 * r, 1.6); }
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    c.font = fontOf(f.name, 1); c.fillStyle = ink.name; c.fillText(n.name, px, py + h1 * 0.8);
    c.font = fontOf(f.val, 1); c.fillStyle = ink.val; c.fillText(n.text, px, py + h1 + h2 * 0.82);
    c.font = fontOf(f.sub, 1); c.fillStyle = ink.sub;
    if (n.aft) c.fillText(n.aft, px + n.wVal + 5, py + h1 + h2 * 0.82);
    if (n.sub) c.fillText(n.sub, px, py + h1 + h2 + h3 * 0.82);
  }
  // Pasek zakresu na dole kafelka (prośba właściciela 22.12): gdzie jest wartość względem normy. Skala: norma w środku, po obu stronach
  // martwa strefa (2° / 10 mm) i „poza”. Kreski w poprzek: gruba pełna — teraz, cienka przerywana — po poprawkach ustawienia.
  function rangeBar(c, n) {
    const inf = n.inf, [lo0, hi0] = inf.range, lo = lo0 != null ? lo0 : hi0 - 25, hi = hi0 != null ? hi0 : lo0 + 25, C = TL.col;
    const tol = inf.unit === 'mm' ? F.DEADBAND.mm : F.DEADBAND.deg, span = Math.max(tol * 2.5, 0.45 * (hi - lo)), A = lo - span, B = hi + span;
    const x0 = TL.padX, x1 = n.w - TL.padX, y = n.h - TL.padY - 13, X = t => x0 + (clamp(t, A, B) - A) / (B - A) * (x1 - x0);
    const zone = (a, b, col, h, al) => { c.fillStyle = col; c.globalAlpha = al; c.fillRect(X(a), y - h / 2, X(b) - X(a), h); c.globalAlpha = 1; };
    c.fillStyle = 'rgba(200,210,220,.35)'; c.fillRect(x0, y - 0.5, x1 - x0, 1);
    if (lo0 != null) { zone(A, lo - tol, C.bad, 1.2, 0.55); zone(lo - tol, lo, C.warn, 2, 1); }
    zone(lo, hi, C.ok, 3, 1);
    if (hi0 != null) { zone(hi, hi + tol, C.warn, 2, 1); zone(hi + tol, B, C.bad, 1.2, 0.55); }
    c.font = fontOf(TL.fonts.sub, 1); c.textBaseline = 'alphabetic'; c.textAlign = 'center';
    for (const t of [lo0, hi0]) if (t != null) { c.fillStyle = 'rgba(230,238,245,.85)'; c.fillRect(X(t) - 0.5, y - 3, 1, 6); c.fillStyle = TL.ink.sub; c.fillText(F.N(t) + (inf.unit === 'mm' ? '' : '°'), X(t), y + 11.5); }
    const mark = (t, w, h, dash) => { const x = X(t); c.lineCap = 'butt'; c.beginPath(); c.moveTo(x, y - h); c.lineTo(x, y + h);
      c.strokeStyle = 'rgba(8,12,18,.85)'; c.lineWidth = w + (dash ? 1.2 : 1.8); c.stroke(); if (dash) c.setLineDash([2, 1.4]); c.strokeStyle = '#fff'; c.lineWidth = w; c.stroke(); c.setLineDash([]); };
    if (inf.after != null && Math.abs(X(inf.after) - X(inf.value)) > 0.4) mark(inf.after, 1, 6, true);
    mark(inf.value, 2.6, 5, false);
  }
  const TM = 14; // margines na cień
  function tileImg(n, q) { // q — pikseli urządzenia na piksel kafelka
    const key = q + '|' + n.key; let t = TILES.get(key);
    if (t) { TILES.delete(key); TILES.set(key, t); return t; } // ostatnio użyte na koniec
    let c = null; if (TILES.size >= 24) { const [k0, t0] = TILES.entries().next().value; TILES.delete(k0); c = t0; } // najdawniej użyte płótno idzie do ponownego użycia
    c = c || document.createElement('canvas'); c.width = Math.ceil((n.w + 2 * TM) * q); c.height = Math.ceil((n.h + 2 * TM) * q);
    const x = c.getContext('2d'); x.setTransform(q, 0, 0, q, TM * q, TM * q); drawTile(x, n); TILES.set(key, c);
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

  // tor kostki i inne rzeczy liczone z modelu buta — raz na model, nie przy każdej klatce
  const PATHS = new WeakMap();

  // ── rysowanie (to samo na ekranie i w zapisywanym obrazie; u = ile pikseli zdjęcia ma jeden piksel ekranu) ──
  // Wygląd (prośby właściciela 22.12): delikatnie i lekko — cienkie linie, małe punkty (większe pod myszą i przy przesuwaniu), łuki
  // dokładnie między liniami, z których liczę kąt (brakujące ramię kąta — przerywaną linią), a wartości z normą na kafelkach obok
  // sylwetki, z cienkim odnośnikiem w pole kąta.
  // region — gdzie wolno położyć kafelki (współrzędne zdjęcia); live — płótno na ekranie (gotowe kafelki, zapamiętany układ)
  function paint(c, ph, M, u, idx, sel, region, live) {
    const P = ptsOf(ph), has = (...ids) => ids.every(i => P[i]), COLS = S.col[idx] || {}, RNG = S.rng[idx] || {};
    const colOf = id => COL[COLS[id]] || '#fff', halo = TL.halo, halo2 = 'rgba(6,10,16,.7)', ref = TL.ref;
    const ln = (list, color, w, dash, hl) => { // list: [a, b, c, d, …] — odcinki a–b, c–d …; jedna ścieżka, najpierw ciemna obwódka
      c.beginPath(); for (let i = 0; i < list.length; i += 2) { c.moveTo(list[i].x, list[i].y); c.lineTo(list[i + 1].x, list[i + 1].y); }
      if (dash) c.setLineDash([dash[0] * u, dash[1] * u]);
      c.strokeStyle = hl || halo; c.lineWidth = (w + 1.6) * u; c.stroke(); c.strokeStyle = color; c.lineWidth = w * u; c.stroke();
      if (dash) c.setLineDash([]);
    };
    const line = (a, b, color, w, dash) => ln([a, b], color, w, dash);
    const ring = (p, r, color, w, dash) => { c.setLineDash([dash[0] * u, dash[1] * u]); c.strokeStyle = color; c.lineWidth = w * u; c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.stroke(); c.setLineDash([]); };
    const dot = (p, r, color) => { c.beginPath(); c.arc(p.x, p.y, r * u, 0, 7); c.fillStyle = color; c.fill(); };
    const label = (p, text, color, dx, dy) => {
      const f = [600, 10.5, 'Saira'], w = (textW(f, text) + 12) * u, h = 18 * u, x = p.x + (dx || 0) * u - w / 2, y = p.y + (dy || 0) * u - h / 2;
      c.fillStyle = 'rgba(16,22,30,.78)'; c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, 4 * u); else c.rect(x, y, w, h);
      c.fill(); c.font = fontOf(f, u); c.fillStyle = color || '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x + w / 2, y + h / 2 + 0.5 * u);
    };
    c.lineCap = 'round'; c.lineJoin = 'round'; c.setLineDash([]);
    const notes = []; // { p — kotwica, wedge — pole kąta, name, text, color, inf } w pikselach ekranu względem zdjęcia (÷ u)
    const extra = []; // dodatkowe przeszkody dla kafelków: znacznik „cel: dłonie tutaj”
    const note = (p, name, text, color, inf, wedge) => notes.push({ p: { x: p.x / u, y: p.y / u }, name, text, color, inf, wedge: wedge || null });
    let body = null;
    // łuk przy wierzchołku v między kierunkami do a i do b (krótszą drogą) — dokładnie między ramionami kąta; cienki, w kolorze oceny
    const arc = (v, a, b, r, id, val, name, soft) => { // soft — które ramię jest tylko linią pomocniczą (przerywaną)
      const color = colOf(id), a1 = Math.atan2(a.y - v.y, a.x - v.x); let d = Math.atan2(b.y - v.y, b.x - v.x) - a1;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      c.beginPath(); c.moveTo(v.x, v.y); c.arc(v.x, v.y, r * u, a1, a1 + d, d < 0); c.closePath(); c.globalAlpha = TL.arcFill; c.fillStyle = color; c.fill(); c.globalAlpha = 1;
      c.beginPath(); c.arc(v.x, v.y, r * u, a1, a1 + d, d < 0); c.strokeStyle = halo; c.lineWidth = (TL.arcW + 1.6) * u; c.stroke(); c.strokeStyle = color; c.lineWidth = TL.arcW * u; c.stroke();
      // na zdjęciu, z którego nie pochodzi ocena kąta, opis i tak podaje normę (bez koloru oceny)
      const own = RNG[id], mm = !own && S.res && S.res.metrics.find(q => q.id === id && q.range), vNow = M && M.v[id];
      const inf = own || (mm && vNow != null ? { range: mm.range, value: vNow, unit: mm.unit, after: null } : null), mA = a1 + d / 2, U = p => ({ x: p.x / u, y: p.y / u });
      note({ x: v.x + Math.cos(mA) * r * u, y: v.y + Math.sin(mA) * r * u }, name, F.N(val) + '°', color, inf, { v: U(v), a1, d, r, arms: [[U(a), !!(soft && soft[0])], [U(b), !!(soft && soft[1])]] });
    };

    if (S.lines && M) {
      if (ph.kind === 'side') {
        const v = M.v;
        // rower
        if (has('rearAxle', 'frontAxle')) line(P.rearAxle, P.frontAxle, COL.bike, 0.9, [5, 5]);
        if (has('frontAxle', 'tire')) for (const a of [P.frontAxle, P.rearAxle]) if (a) ring(a, F.dist(P.frontAxle, P.tire), COL.bike, 0.9, [4, 6]);
        if (has('bb') && P.bb.rr) ring(P.bb, P.bb.rr, COL.bike, 0.9, [4, 5]); // tarcza, z której jest suport
        if (has('bb', 'pedal')) { const rc = P.bb.cr > 5 ? P.bb.cr : F.dist(P.bb, P.pedal); if (rc > 4 * u) { c.globalAlpha = 0.7; ring(P.bb, rc, ref, 0.9, [3, 5]); c.globalAlpha = 1; } line(P.bb, P.pedal, COL.bike, 1.3); } // okrąg korby (promień zablokowany)
        { const ap = anklePath(ph); // tor kostki z modelu buta (albo z animacji z punktów): kostka chodzi z butem po jednym torze
          if (ap) { c.setLineDash([2 * u, 5 * u]); c.strokeStyle = 'rgba(255,190,120,.6)'; c.lineWidth = 1 * u; c.beginPath(); ap.forEach((q, i) => i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)); c.closePath(); c.stroke(); c.setLineDash([]); } }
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
        const G = M.ghost || {};
        const mcol = id => { const m = S.res && S.res.metrics.find(q => q.id === id && q.src === idx && q.value != null); return m && m.range ? COL[stOf(m)] || '#fff' : '#fff'; };
        const ghostLeg = g => {
          line(g.bb, g.pedal, ref, 0.9, [3, 4]); ln([g.hip, g.knee, g.knee, g.ankle], ref, 1, [4, 4]);
          if (g.heel && g.toe) ln([g.ankle, g.heel, g.heel, g.toe, g.toe, g.ankle], ref, 0.8, [3, 4]);
          for (const q of [g.knee, g.ankle, g.pedal]) { dot(q, 2.2, halo); c.lineWidth = 1 * u; c.strokeStyle = ref; c.stroke(); }
        };
        // tylko dla położeń, których nie ma na żadnym zdjęciu — gdy jest zdjęcie z pedałem na dole albo z przodu, liczy się pomiar z niego
        const shot = p => S.res && S.res.per.some((m, i) => m && S.photos[i] && S.photos[i].kind === 'side' && m.phase === p);
        const rngOf = (id, val) => { const m = S.res && S.res.metrics.find(q => q.id === id && q.range); return m ? { range: m.range, value: val, after: null, unit: m.unit } : null; };
        if (G.bottom && M.phase !== 'bottom' && !shot('bottom')) { ghostLeg(G.bottom); note(G.bottom.knee, 'Kolano przy 6:00 (szacunek)', `~${F.N(G.bottom.flex)}°`, mcol('kneeBottom'), rngOf('kneeBottom', G.bottom.flex)); }
        if (G.front && M.phase !== 'front' && !shot('front')) {
          const g = G.front; ghostLeg(g);
          const t = (g.knee.x - g.pedal.x) * M.up.x + (g.knee.y - g.pedal.y) * M.up.y, top = { x: g.pedal.x + M.up.x * t, y: g.pedal.y + M.up.y * t };
          line(g.pedal, top, mcol('kops'), 0.9, [3, 4]);
          note(top, 'Kolano przy 3:00 (szacunek)', `~${g.kops > 0 ? '+' : ''}${F.N(g.kops)} mm`, mcol('kops'), rngOf('kops', g.kops));
        }
        // kąty: promień łuku najwyżej ok. 1/3 krótszego z ramion kąta — łuki nie wchodzą na sąsiednie stawy ani na siebie (na małym ekranie
        // zdjęcie jest drobne, a łuki mają stały rozmiar w pikselach ekranu)
        const rr = (r, f, ...ab) => Math.min(r, ...ab.map(([a, b]) => f * F.dist(a, b) / u));
        if (v.kneeFlex != null) { const e2 = { x: P.knee.x + (P.knee.x - P.hip.x) * 0.3, y: P.knee.y + (P.knee.y - P.hip.y) * 0.3 }; line(P.knee, e2, ref, 0.9, [3, 3]); arc(P.knee, e2, P.ankle, rr(40, 0.35, [P.hip, P.knee], [P.knee, P.ankle]), 'knee', v.kneeFlex, M.phase === 'top' ? 'Kolano u góry' : M.phase === 'bottom' ? 'Kolano na dole' : 'Kolano', [true, false]); }
        if (v.torso != null) { const L = Math.min(84 * u, 0.5 * F.dist(P.hip, P.shoulder)), hz = { x: P.hip.x + M.f.x * L, y: P.hip.y + M.f.y * L }; line(P.hip, hz, ref, 0.9, [3, 3]); arc(P.hip, hz, P.shoulder, rr(62, 0.33, [P.hip, P.shoulder]), 'torso', v.torso, 'Tułów', [true, false]); }
        if (v.hip != null && M.phase === 'top') arc(P.hip, P.shoulder, P.knee, rr(36, 0.25, [P.hip, P.shoulder], [P.hip, P.knee]), 'hip', v.hip, 'Biodro u góry');
        // bark do nadgarstka: drugie ramię kąta to linia bark–nadgarstek — rysuję ją cienko, żeby łuk miał między czym leżeć. Bark do łokcia
        // jest tylko na liście pomiarów (prośba o mniej zamieszania 22.12)
        if (v.shoulderWrist != null) { line(P.shoulder, P.wrist, ref, 0.9, [3, 3]); arc(P.shoulder, P.hip, P.wrist, rr(60, 0.42, [P.shoulder, P.hip], [P.shoulder, P.wrist]), 'shoulderWrist', v.shoulderWrist, 'Bark do nadgarstka', [false, true]); }
        if (v.elbow != null) arc(P.elbow, P.shoulder, P.wrist, rr(32, 0.4, [P.elbow, P.shoulder], [P.elbow, P.wrist]), 'elbow', v.elbow, 'Łokieć');
        // pion przez oś pedału, gdy korba jest poziomo z przodu
        if (v.kops != null && M.phase === 'front') {
          const t = (P.knee.x - P.pedal.x) * M.up.x + (P.knee.y - P.pedal.y) * M.up.y, top = { x: P.pedal.x + M.up.x * t, y: P.pedal.y + M.up.y * t };
          line(P.pedal, top, colOf('kops'), 0.9, [3, 3]); line(top, P.knee, colOf('kops'), 1.3);
          note({ x: (top.x + P.knee.x) / 2, y: (top.y + P.knee.y) / 2 }, 'Kolano nad pedałem', (v.kops > 0 ? '+' : '') + F.N(v.kops) + ' mm', colOf('kops'), RNG.kops);
        }
        // dokąd przesunąć dłonie: cel z werdyktu (estymacja łączna), a bez niego — z zalecenia jednym rzutem
        const PL = S.res && S.res.plan, pm = PL && !PL.locked.bar && PL.armFrom === idx && M.mm && (PL.move.bf || PL.move.bu) ? PL.move : null;
        const rc = pm ? { move: { at: 'wrist', to: { x: M.Q.wrist.x + pm.bf / M.mm, y: M.Q.wrist.y + pm.bu / M.mm } } } : S.res && !PL && S.res.recs.find(r => r.id === 'cockpit' && r.src === idx && r.move && r.move.to);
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
            label(t, rc.move.at === 'elbow' ? 'cel: łokcie tutaj' : 'cel: dłonie tutaj', COL.warn, 0, -24);
            const tx = t.x / u, ty = t.y / u; extra.push({ ax: tx - 34, ay: ty - 24, bx: tx + 34, by: ty - 24, r: 15, core: 8, w: 2 }, { ax: tx, ay: ty, bx: tx, by: ty, r: 14, core: 8, w: 1 });
            if (live) S.target = { x: t.x, y: t.y, at: rc.move.at };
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
          if (k != null && P[s + 'Knee']) label(P[s + 'Knee'], F.N(Math.abs(k)) + '%' + (Math.abs(k) < 0.5 ? '' : k > 0 ? ' na zewn.' : ' do środka'), colOf(s + 'Knee'), 0, -22);
        }
        if (v.pelvis != null) label({ x: (P.lHip.x + P.rHip.x) / 2, y: (P.lHip.y + P.rHip.y) / 2 }, 'miednica ' + F.N(Math.abs(v.pelvis), 1) + '°', colOf('pelvis'), 0, -18);
        if (v.shoulders != null) label({ x: (P.lShoulder.x + P.rShoulder.x) / 2, y: (P.lShoulder.y + P.rShoulder.y) / 2 }, 'barki ' + F.N(Math.abs(v.shoulders), 1) + '°', colOf('shoulders'), 0, -18);
      }
    }
    // kafelki: miejsca i odnośniki (pod szkieletem i punktami)
    let at = null, pts = null;
    if (notes.length) {
      notes.forEach(sizeTile); pts = []; for (const id in P) if (P[id] && P[id].x != null) pts.push(P[id].x / u, P[id].y / u);
      const V = region, env = { x0: Math.max(V.x0, 0) / u, y0: Math.max(V.y0, 0) / u, x1: Math.min(V.x1, ph.w) / u, y1: Math.min(V.y1, ph.h) / u, caps: capsOf(P, M, u).concat(extra), pts };
      at = live ? layTiles(notes, env, u, idx) : FITT.place(notes, env, null);
      notes.forEach((n, i) => {
        FITT.ready(n); const B = FITT.attach(n, at[i].x, at[i].y), Q = FITT.aim(n, B, pts), kx = FITT.stub(B); n.end = { x: Q.x * u, y: Q.y * u };
        c.beginPath(); c.moveTo(B.x * u, B.y * u); if (kx !== B.x) c.lineTo(kx * u, B.y * u); c.lineTo(n.end.x, n.end.y);
        c.strokeStyle = halo; c.lineWidth = (TL.leaderW + 1.6) * u; c.stroke(); c.strokeStyle = n.color; c.lineWidth = TL.leaderW * u; c.stroke();
      });
    }
    if (body) body();
    // punkty: pewne — pełne, z modelu i jeszcze nietknięte — puste w środku; małe, żeby nie zasłaniały zdjęcia, a pod myszą, przy
    // przesuwaniu i wybrany — większe (prośba właściciela 22.12)
    for (const d of defs(ph)) {
      const p = P[d.id]; if (!p) continue;
      const big = d.id === sel || (live && (d.id === S.hover || (drag && drag.id === d.id))), col = COL[d.g], r = big ? 6.5 : 3;
      dot(p, r + 1, halo2); c.beginPath(); c.arc(p.x, p.y, r * u, 0, 7);
      if (p.auto) { c.lineWidth = (big ? 1.6 : 1.2) * u; c.strokeStyle = col; c.stroke(); } else { c.fillStyle = col; c.fill(); }
      if (d.id === sel) { c.beginPath(); c.arc(p.x, p.y, (r + 4) * u, 0, 7); c.lineWidth = 1.6 * u; c.strokeStyle = '#fff'; c.stroke(); label(p, d.name, '#fff', 0, 26); }
    }
    notes.forEach(n => { dot(n.end, 2.8, halo); dot(n.end, 2, n.color); });
    if (at) notes.forEach((n, i) => {
      if (!live) { c.save(); c.translate(at[i].x * u, at[i].y * u); c.scale(u, u); drawTile(c, n); c.restore(); return; }
      // gotowy obrazek kafelka na pełnych pikselach ekranu — tekst zostaje ostry
      const { k, x, y } = S.view, q = +(dpr * u * k).toFixed(4), img = tileImg(n, q);
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(img, Math.round((at[i].x * u * k + x) * dpr - TM * q), Math.round((at[i].y * u * k + y) * dpr - TM * q));
    });
  }
  // przeszkody dla kafelków: sylwetka jako „kapsuły” wokół odcinków ciała i głowa (z długości tułowia), korba ze stopą
  function capsOf(P, M, u) {
    const T = P.hip && P.shoulder ? F.dist(P.hip, P.shoulder) : P.hip && P.knee ? 1.2 * F.dist(P.hip, P.knee) : 300 * u, pad = 5, out = [], t = T / u;
    const cap = (a, b, r, w) => { if (P[a] && P[b]) out.push({ ax: P[a].x / u, ay: P[a].y / u, bx: P[b].x / u, by: P[b].y / u, r: r * t + pad, core: r * t, w: w || 1 }); };
    cap('hip', 'shoulder', 0.23); cap('shoulder', 'elbow', 0.09); cap('elbow', 'wrist', 0.08); cap('hip', 'knee', 0.16); cap('knee', 'ankle', 0.12); cap('heel', 'toe', 0.07); cap('ankle', 'heel', 0.07); cap('wrist', 'wrist', 0.09);
    if (P.hip && P.shoulder && M && M.f) { const ux = (P.shoulder.x - P.hip.x) / T, uy = (P.shoulder.y - P.hip.y) / T, x = (P.shoulder.x + ux * 0.32 * T + M.f.x * 0.14 * T) / u, y = (P.shoulder.y + uy * 0.32 * T + M.f.y * 0.14 * T) / u; out.push({ ax: x, ay: y, bx: x, by: y, r: 0.22 * t + pad, core: 0.2 * t, w: 1 }); }
    if (P.bb && P.pedal) { const rc = F.dist(P.bb, P.pedal) / u, x = P.bb.x / u, y = P.bb.y / u; out.push({ ax: x, ay: y, bx: x, by: y, r: rc + 0.05 * t + pad, core: rc, w: 0.5 }); }
    return out;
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
    ['Rower', ['saddleH', 'setback', 'tilt', 'drop', 'cockpit', 'stem', 'crank']], ['Z przodu', ['lKnee', 'rKnee', 'pelvis', 'shoulders', 'hands']]];
  // Werdykt jak w wyniku z filmu: kilka linijek „co zrobić” zamiast listy zaleceń. Tylko siodło i kierownica — korby nie ruszam.
  const SHORT = { kneeBottom: 'kolano przy 6:00', kneeTop: 'kolano przy 12:00', hipTop: 'biodro u góry', kops: 'kolano względem osi pedału przy 3:00', torso: 'tułów', shoulderWrist: 'bark do nadgarstka', shoulder: 'bark do łokcia', elbow: 'łokieć' };
  // Werdykt: estymacja łączna z silnika (R.plan — siodło i kierownica naraz, krok po kroku co 1 mm na modelu ze zdjęć). Na wierzchu
  // tylko „Siodło” i „Kierownica” w milimetrach; fakty, kąty po zmianach i przebieg liczenia — w „Szczegółach”. Gdzie modelu nie ma
  // (brak sprawdzonego suportu i pedału, brak skali), zostaje rachunek jednym rzutem (verdictOne).
  // ruchy poniżej 3 mm pomijam w opisie — to mniej niż dokładność ustawienia i pomiaru
  const mvTxt = (a, b, pa, na, pb, nb) => [Math.abs(a) >= 3 ? `${F.N(Math.abs(a))} mm ${a > 0 ? pa : na}` : '', Math.abs(b) >= 3 ? `${F.N(Math.abs(b))} mm ${b > 0 ? pb : nb}` : ''].filter(Boolean).join(', ');
  const PLN = { kneeBottom: 'kolano na dole', kneeTop: 'kolano u góry', hipTop: 'biodro u góry', kops: 'kolano wzgl. osi pedału', torso: 'tułów', shoulderWrist: 'bark do nadgarstka', shoulder: 'bark do łokcia', elbow: 'łokieć' };
  function verdictRows(R) {
    const one = verdictOne(R), P = R.plan, rows = [], det = [];
    const md = R.recs.find(q => q.id === 'mode'), chk = one.find(x => x.label === 'Najpierw sprawdź');
    if (md && md.split) rows.push({ label: 'Najpierw wybierz', text: 'Zdjęcie w bezruchu czy z jazdy?', level: 'info', change: false, actions: md.actions });
    if (P) {
      const m = P.move, sTxt = P.locked.height ? null : mvTxt(Math.round(m.su), Math.round(m.sb), 'w górę', 'w dół', 'do tyłu', 'do przodu');
      const wh = P.saddleFirst && !cfg.trainer; // rower z kołami: kierownicę zmienia się podkładkami pod mostkiem i długością mostka
      const bTxt = P.locked.bar ? null : wh ? mvTxt(Math.round(m.bu), Math.round(m.bf), 'w górę (podkładki pod mostek)', 'w dół (podkładki nad mostek)', 'dalej (dłuższy mostek)', 'bliżej (krótszy mostek)') : mvTxt(Math.round(m.bu), Math.round(m.bf), 'w górę', 'w dół', 'do przodu', 'do tyłu');
      rows.push(md && md.split ? { label: 'Siodło', text: 'Policzę po wyborze wyżej', level: 'info', change: false } : sTxt == null ? Object.assign({}, one[0], { label: 'Siodło' }) : { label: 'Siodło', text: sTxt || 'Zostaw', level: sTxt ? 'warn' : 'ok', change: !!sTxt });
      const tip = P.elbowTip ? (bTxt ? '; łokcie lekko ugnij' : wh ? ' — ugnij łokcie' : ' — ugnij łokcie albo 10 mm do tyłu') : '';
      rows.push(bTxt == null ? Object.assign({}, one[2], { label: 'Kierownica' }) : { label: 'Kierownica', text: (bTxt || 'Zostaw') + tip, level: bTxt ? 'warn' : 'ok', change: !!bTxt });
      if (P.saddleFirst) det.push(P.barNeeded ? 'Najpierw liczę samo siodło. Nie wystarczyło — noga, biodro, tułów albo bark do nadgarstka zostają poza normą — więc dopiero wtedy kierownica, i tylko tyle, ile trzeba do normy.' : `Kierownica zostaje: noga, biodro, tułów i bark do nadgarstka są w normie z samym siodłem. Kierownicę${wh ? ' (podkładki, mostek)' : ''} proponuję tylko wtedy, gdy samym siodłem nie da się ich wprowadzić do normy — nie dla łokcia, barku do łokcia ani kąta, który już jest w normie.`);
      if (P.norm) { const nv = Object.keys(P.norm.now).filter(k => ['torso', 'shoulderWrist'].concat(F.NORM_HIP ? ['hipTop'] : []).includes(k)).map(k => `${PLN[k]} ${F.N(P.norm.now[k])}°`); if (nv.length) det.push(`Łokieć jest poza normą, więc kierownicę liczę tak, jakby miał ${F.N(P.norm.elbow)}° (najbliższa granica normy): ${nv.join(', ')}. Ugięcie rąk to Twój wybór — nie przestawia roweru.`); }
      if (P.barDropped) { const bd = P.barDropped, o = bd.out.filter(k => k === 'elbow' || k === 'shoulder'); det.push(`Rachunek bez tej zasady przesunąłby kierownicę ${mvTxt(Math.round(bd.bu), Math.round(bd.bf), 'w górę', 'w dół', 'do przodu', 'do tyłu') || 'o kilka mm'}` + (o.length ? ` — dla ${o.map(k => ({ elbow: 'łokcia', shoulder: 'barku do łokcia' })[k]).join(' i ')} poza normą. Ugięcie łokcia to Twój wybór, a bark do łokcia tylko go powtarza (waga 0), więc tego nie proponuję.` : ' — tylko po to, żeby kąty, które już są w normie, zbliżyć do środka. Tego nie proponuję.')); }
      const eNorm = () => { const r = (S.res.style && S.res.style.elbow) || [150, 170]; return `${r[0]}–${r[1]}°`; };
      if (P.elbowTip && wh) det.push(`Łokieć ${F.N(P.after.elbow)}° — prawie prosty (norma ${eNorm()}). Ugięcie to Twój wybór: rozluźnij barki i lekko ugnij łokcie. Krótszy mostek o 10 mm pomógłby, ale wymiana mostka to ostateczność.`);
      else if (P.elbowTip) det.push(`Łokieć ${F.N(P.after.elbow)}° — prawie prosty (norma ${eNorm()}). Model go nie zmienia, bo ugięcie to Twój wybór. Najpierw rozluźnij barki i lekko ugnij łokcie; jeśli nie da się tak jechać, przesuń kierownicę 10 mm do tyłu (łokieć zegnie się o kilka stopni albo tułów podniesie o 1–2°).`);
      const ch = Object.keys(P.after).map(k => `${PLN[k] || k} ${F.N(P.now[k])}→${F.N(P.after[k])}${k === 'kops' ? ' mm' : '°'}`);
      if (ch.length) det.push((P.norm ? 'Po zmianach (łokcie jak teraz): ' : 'Po zmianach: ') + ch.join(', ') + '.');
      const outV = k => P.norm && P.norm.after[k] != null ? P.norm.after[k] : P.after[k];
      if (P.out.length) det.push('Zostaje poza zakresem' + (P.norm ? ` (przy łokciu ${F.N(P.norm.elbow)}°)` : '') + ': ' + P.out.map(k => `${PLN[k] || k} ${F.N(outV(k))}${k === 'kops' ? ' mm' : '°'}`).join(', ') + '.');
      if (P.atLimit.some(Boolean)) det.push('Któryś ruch doszedł do granicy modelu (siodło 40 / 30 mm, kierownica 80 mm): to „ile się da”, a nie dokładna liczba.');
      if (P.locked.fore && !P.locked.height) { const kv = R.metrics.find(q => q.id === 'kops' && q.value != null);
        det.push(kv && kv.view ? 'Siodło przód–tył zostaje: z jazdy kolano nad pedałem jest tylko do wglądu — przód–tył oceń na zdjęciu w bezruchu albo z całego filmu.' : 'Siodło przód–tył zostaje: kolano nad osią pedału nie jest zmierzone przy 3:00 — dodaj zdjęcie z korbą poziomo z przodu.'); }
      det.push('Estymacja łączna: model ze zdjęć przesuwa siodło i kierownicę co 1 mm, po każdym kroku przelicza wszystkie kąty i bierze ruch, który najbardziej poprawia wynik (wagi kątów jak w pomiarach), aż nic nie pomaga. Za dłońmi idzie tułów, a łokieć ma stałe ugięcie — do decyzji to z normy. Przestaw wszystko naraz, zrób nowe zdjęcie i dokoryguj mniejszymi krokami.');
      // etapy dojścia — tylko gdy z planu wychodzi ruch widoczny w zaleceniu (od 3 mm); ruchy o 1–2 mm to „zostaw”
      const seen = t => (t.what === 'saddle' ? [t.to[0], t.to[1]] : [t.to[2], t.to[3]]).some(v => Math.abs(Math.round(v)) >= 3);
      if (P.trace.length && (seen({ what: 'saddle', to: [m.su, m.sb] }) || seen({ what: 'bar', to: [0, 0, m.bf, m.bu] }))) {
        const tr = P.trace.filter(seen);
        if (tr.length) det.push({ n: tr.length, trace: tr.slice(0, 8).map(t => (t.what === 'saddle' ? 'siodło' : 'kierownica') + ' do: ' + (t.what === 'saddle' ? mvTxt(Math.round(t.to[0]), Math.round(t.to[1]), 'w górę', 'w dół', 'do tyłu', 'do przodu') : mvTxt(Math.round(t.to[3]), Math.round(t.to[2]), 'w górę', 'w dół', 'do przodu', 'do tyłu')) + ` → kara ${F.N(t.penalty, 1)}`) });
      }
    } else { if (!(md && md.split)) rows.push(Object.assign({}, one[0], { label: 'Siodło' })); rows.push(Object.assign({}, one[2], { label: 'Kierownica' })); if (one[1].change) det.push(`Siodło przód–tył: ${one[1].text}`); }
    for (const x of one.slice(0, 3)) if (x.why) det.push(`${x.label}: ${x.why}`);
    if (chk) rows.push(chk);
    return { rows, det };
  }
  function verdictOne(R) {
    const by = {}; R.metrics.forEach(m => { if (m.value != null && !(m.id in by)) by[m.id] = m; });
    // strefa do decyzji (dzone): tułów i bark do nadgarstka liczone przy łokciu w normie
    const out = m => m && m.range && ((m.dzone || m.zone) ? (m.dzone || m.zone) === 'out' : stOf(m) !== 'ok'), edge = m => m && m.range && !out(m) && ((m.dzone || m.zone) ? (m.dzone || m.zone) === 'edge' : stOf(m) !== 'ok');
    // jedna liczba z normą, niepewnością i tym, skąd pochodzi (przeliczona na 6:00 / 3:00 albo oszacowana z innego położenia korby)
    const fact = id => { const m = by[id]; if (!m) return ''; const M = R.per[m.src], hr = M && M.v.crankDeg != null ? F.clock(M.v.crankDeg) : null;
      const how = m.est && hr ? `, oszacowane ze zdjęcia przy godz. ${hr}` : m.conv && hr ? `, przeliczone ze zdjęcia przy godz. ${hr}` : '';
      return `${SHORT[id]} ${m.est || m.approx ? '~' : ''}${m.text}${m.pm ? ` ±${F.N(m.pm)}` : ''}${m.norm ? `, przy łokciu ${F.N(m.norm.elbow)}°: ${F.N(m.norm.value)}°` : ''}${m.target ? ` (norma ${m.target.replace('–−', ' … −')})` : ''}${how}`; };
    const cut = t => t.replace(/\s*\([^)]*\)\s*$/, '');
    const rec = id => R.recs.find(q => q.id === id);
    const lvl = r => r.level === 'info' ? 'warn' : r.level, rows = [];
    // siodło — wysokość
    const md = rec('mode'), sh = rec('saddleH'), ftr = rec('foot');
    if (md && md.split) rows.push({ label: 'Siodło — wysokość', text: 'Najpierw wybierz: zdjęcie w bezruchu czy z jazdy', level: 'info', why: cut(md.text.split('. W ruchu')[0]) + '.', actions: md.actions });
    else if (sh && !sh.soft) { const ch = /^(Podnieś|Opuść)/.test(sh.title); rows.push({ label: 'Siodło — wysokość', text: cut(sh.title), level: ch ? lvl(sh) : 'info', change: ch, why: fact('kneeBottom') }); }
    else if (by.kneeBottom) {
      // stopa zmierzona i w normie: „nie sięgasz do pedału” — argument przeciw obniżaniu siodła, gdy kolano jest przy dolnej granicy
      const fo = by.foot, foOk = fo && !fo.est && fo.range && fo.value >= fo.range[0] && fo.value <= fo.range[1], kbm = by.kneeBottom;
      const lowEdge = kbm.range && kbm.range[0] != null && kbm.value < (kbm.range[0] + kbm.range[1]) / 2;
      rows.push({ label: 'Siodło — wysokość', text: ftr ? 'Zostaw — ale sprawdź stopę' : 'Zostaw', level: sh || ftr ? 'warn' : 'ok', why: fact('kneeBottom') + (sh ? ' — na granicy, w dokładności pomiaru' : '') + (ftr ? `. ${cut(ftr.title)}` : foOk && lowEdge ? `; stopa ${F.N(fo.value)}°, nie sięgasz do pedału` : '') });
    }
    else rows.push({ label: 'Siodło — wysokość', text: 'Brak pomiaru', level: 'info', why: 'Potrzebne zdjęcie z korbą w dół (6:00) albo najwyżej 2 godziny obok, ze sprawdzonym suportem i osią pedału.' });
    if (md && !md.split && rows.length) rows[rows.length - 1].why += ' — tak samo dla zdjęcia w bezruchu i z jazdy';
    // siodło — przód–tył: rada tylko z pomiaru przy 3:00 (także przeliczonego); szacunek z innego położenia to za mało
    const sb = rec('setback'), ko = by.kops;
    if (sb) { const ch = /^Przesuń/.test(sb.title); rows.push({ label: 'Siodło — przód–tył', text: cut(sb.title), level: ch ? 'warn' : 'info', change: ch, why: fact('kops') }); }
    else if (ko && ko.est) rows.push({ label: 'Siodło — przód–tył', text: 'Brak pewnego pomiaru', level: 'info', why: fact('kops') + ' — to za daleko od 3:00, żeby radzić; dodaj zdjęcie z korbą poziomo z przodu.' });
    else if (ko && ko.view) rows.push({ label: 'Siodło — przód–tył', text: 'Zostaw', level: 'info', why: fact('kops') + ' — z jazdy tylko do wglądu: biodro z jednej klatki przesuwa kolano przy 3:00 o 1–2 cm. Przód–tył oceń na zdjęciu w bezruchu albo z całego filmu.' });
    else if (ko) rows.push({ label: 'Siodło — przód–tył', text: 'Zostaw', level: out(ko) || edge(ko) ? 'warn' : 'ok', why: fact('kops') + (edge(ko) ? ' — na granicy, w dokładności pomiaru' : '') });
    else rows.push({ label: 'Siodło — przód–tył', text: 'Brak pomiaru', level: 'info', why: 'Potrzebne zdjęcie z korbą poziomo z przodu (3:00), ze sprawdzonym suportem i osią pedału.' });
    // kierownica: najpierw konkretny ruch, potem biodro, na końcu „nie odsuwaj”
    const ck = R.recs.filter(q => q.id === 'cockpit'), r = ck.find(q => !q.hold) || rec('hip') || rec('elbowLock') || ck[0];
    const ids = ['torso', 'shoulderWrist', 'hipTop'], bad = ids.filter(id => out(by[id])), near = ids.filter(id => edge(by[id]));
    const cw = bad.concat(near).map(fact).slice(0, 2).join('; '), any = ['torso', 'shoulderWrist', 'shoulder', 'elbow'].some(id => by[id]);
    if (r && r.hold) rows.push({ label: 'Kierownica', text: 'Zostaw — ugnij łokcie albo 10 mm do tyłu', level: bad.length ? 'warn' : 'ok', why: cw || fact('elbow') });
    else if (r) rows.push({ label: 'Kierownica', text: cut(r.title).replace(/^Kierownica: /, ''), level: lvl(r), change: !/^Biodro/.test(r.title), why: cw });
    else if (any) rows.push({ label: 'Kierownica', text: 'Zostaw', level: bad.length || near.length ? 'warn' : 'ok', why: bad.length ? cw + ' — poza zakresem, ale z rachunku nie wychodzi ruch kierownicy większy niż dokładność pomiaru' : near.length ? cw + ' — na granicy, w dokładności pomiaru' : 'tułów i bark do nadgarstka w zakresie' + (by.torso && by.torso.norm ? ` przy łokciu ${F.N(by.torso.norm.elbow)}° (łokieć poza normą to trzymanie rąk)` : '') });
    else rows.push({ label: 'Kierownica', text: 'Brak pomiaru', level: 'info', why: 'Potrzebne bark, łokieć i nadgarstek.' });
    // Wszystkie zmiany naraz, w pełnej wielkości z rachunku — potem nowe zdjęcie i korekty mniejszymi krokami (tak chce właściciel).
    // Przód–tył i kierownica są liczone przy biodrze w obecnym miejscu, więc po zmianie wysokości siodła będą do korekty.
    if (rows[0].change) for (const k of [1, 2]) if (rows[k].change) rows[k].why = (rows[k].why ? rows[k].why + ' — ' : '') + 'liczone przy obecnym siodle, po jego zmianie do korekty';
    // pomiar: tylko gdy coś każe najpierw sprawdzić zdjęcie albo ustawienia
    const pr = R.recs.find(q => q.group === 'Pomiar' && q.id !== 'mode' && q.id !== 'level');
    if (pr) rows.push({ label: 'Najpierw sprawdź', text: cut(pr.title), level: 'info', actions: pr.actions });
    return rows;
  }
  const ARC = { kneeBottom: 'knee', kneeTop: 'knee', hipTop: 'hip' }; // pomiar → łuk na zdjęciu
  function photoLabel(ph, i) {
    if (ph.kind === 'front') return 'Przód';
    const M = S.res && S.res.per[i];
    return 'Bok' + (M && (M.phaseSure || ph.phase !== 'auto') ? ' · pedał ' + F.PHASES[M.phase] : '');
  }
  // Do strony wpisuję tylko to, co się zmieniło — przeglądarka nie przelicza wtedy układu całego panelu ani nie dekoduje od nowa miniatur
  const HTML = new WeakMap();
  const put = (el, h) => { if (HTML.get(el) === h) return; HTML.set(el, h); el.innerHTML = h; };
  const txt = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  // lista kątów kafelek po kafelku: gdy skład listy jest ten sam, podmieniam tylko te, w których zmieniła się treść
  let MET = null;
  function putCells(el, groups) { // groups: [[nazwa, [html kafelka, …]], …]
    const shape = groups.map(([n, c]) => n + c.length).join('|'), cells = groups.flatMap(g => g[1]);
    if (!MET || MET.shape !== shape) {
      el.innerHTML = groups.map(([n, c]) => `<h3>${n}</h3><div class="gw">${c.join('')}</div>`).join(''); MET = { shape, cells, els: [...el.querySelectorAll('.gw > *')] }; return;
    }
    cells.forEach((h, i) => { if (h === MET.cells[i]) return; const t = document.createElement('template'); t.innerHTML = h; const q = t.content.firstElementChild; MET.els[i].replaceWith(q); MET.els[i] = q; });
    MET.cells = cells;
  }
  function renderPanel() {
    const ph = cur(), R = S.res, any = S.photos.length > 0;
    $('empty').hidden = any; $('strip').hidden = $('low').hidden = !any; $('tools').hidden = !any; $('save-png').hidden = !any; $('copy').hidden = !any;
    const cams = sideCams(), act = activeCam(), camNo = p => cams.length > 1 && p.kind === 'side' ? ` · ust. ${cams.indexOf(camOf(p)) + 1}` : '';
    put($('photos'), S.photos.map((p, i) => `<button type="button" class="bf-photo${cams.length > 1 && p.kind === 'side' && camOf(p) !== act ? ' oth' : ''}" data-i="${i}" title="${esc(p.name)}${cams.length > 1 ? ' — inne ustawienie aparatu liczę osobno' : ''}"><img src="${p.thumb}" alt=""><span>${esc(photoLabel(p, i) + camNo(p))}</span><i data-x="${i}" title="Usuń zdjęcie" aria-label="Usuń zdjęcie">×</i></button>`).join(''));
    [...$('photos').children].forEach((b, i) => { const v = String(i === S.cur); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
    // które ujęcia już są (położenie korby pewne dopiero po zaznaczeniu suportu i osi pedału albo wskazane ręcznie)
    const have = { bottom: false, front: false, top: false, face: false };
    if (R) R.per.forEach((m, i) => { if (m.kind === 'skip') return; if (m.kind === 'front') have.face = true; else if (m.phaseSure || S.photos[i].phase !== 'auto') have[m.phase] = true; });
    $('cover').hidden = !any;
    put($('cover'), [['bottom', 'bok: pedał na dole'], ['front', 'bok: korba poziomo'], ['top', 'bok: pedał u góry'], ['face', 'z przodu']].map(([k, t]) => `<span class="${have[k] ? 'on' : ''}">${have[k] ? '✓ ' : ''}${t}</span>`).join(''));
    const n = R ? R.recs.length : 0;
    const np = S.photos.length;
    txt($('quick'), any ? `${np} ${np === 1 ? 'zdjęcie' : np > 1 && np < 5 ? 'zdjęcia' : 'zdjęć'} · ${n} ${n === 1 ? 'zalecenie' : n > 1 && n < 5 ? 'zalecenia' : 'zaleceń'}` : '');
    txt($('wheel-t'), `Zdjęcia ${cfg.sub === 'tri' ? 'w pozycji na lemondce' : cfg.cat === 'mtb' ? 'z rękami na kierownicy' : 'na klamkomanetkach'}. Skala z długości korby, poziom z krawędzi zdjęcia — trzymaj aparat poziomo.`);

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
      $('copybike').hidden = !(ph.kind === 'side' && donor(ph));
    }

    // zalecenia: na górze werdykt — po jednej decyzji dla siodła (wysokość, przód–tył) i kierownicy; uzasadnienie zwinięte
    $('s-recs').hidden = !any;
    if (R) {
      const V = verdictRows(R), vd = V.rows, chg = vd.filter(x => x.change).length;
      put($('verdict'), vd.map(x => `<li class="${x.level}"><b>${esc(x.label)}</b><strong>${esc(x.text)}</strong>${acts(x.actions).length ? `<div class="bf-acts">${acts(x.actions).map(a => `<button type="button" class="bf-btn" data-set="${esc(JSON.stringify(a.set))}">${esc(a.label)}</button>`).join('')}</div>` : ''}</li>`).join(''));
      put($('vd-det'), V.det.map(d => typeof d === 'string' ? `<p>${esc(d)}</p>` : `<p>Jak do tego doszedł model (${d.n} etapów):</p><ol>${d.trace.map(t => `<li>${esc(t)}</li>`).join('')}${d.n > d.trace.length ? `<li>… i ${d.n - d.trace.length} dalszych drobnych etapów, do wyniku wyżej</li>` : ''}</ol>`).join(''));
      $('vd-more').hidden = !V.det.length;
      txt($('vd-sum'), chg ? 'całość naraz, potem korekty' : 'nic nie zmieniaj');
      put($('recs'), R.recs.map(r => `<li class="${r.level}"><small>${esc(r.group)}</small><strong>${esc(r.title)}</strong><p>${esc(r.text)}</p>${acts(r.actions).length ? `<div class="bf-acts">${acts(r.actions).map(a => `<button type="button" class="bf-btn" data-set="${esc(JSON.stringify(a.set))}">${esc(a.label)}</button>`).join('')}</div>` : ''}</li>`).join('') ||
        (R.allOk ? `<li class="ok"><strong>Pozycja mieści się w zakresach dla ${esc(R.style.short)}</strong><p>Nie ma czego poprawiać na podstawie tych zdjęć. Jeśli coś mimo to boli albo drętwieje, zmierz jeszcze raz na zdjęciu z jazdy.</p></li>` : ''));
      put($('todo'), R.todo.map(t => `<li>${esc(t)}</li>`).join(''));
      const fo = (R.focus || []).filter(f => !f.soft), edge = R.metrics.filter(m => m.zone === 'edge' && !m.est);
      const fmtO = f => `${String(Math.round(f.over * 10) / 10).replace('.', ',')}${f.id === 'kops' ? ' mm' : '°'}`;
      const foH = fo.length ? `<b>Priorytety</b> <small>(waga × przekroczenie ponad martwą strefę)</small><ol>${fo.map(f => `<li><span>${esc(f.label)}</span> <em>${fmtO(f)} ponad · ×${String(f.w).replace('.', ',')}</em></li>`).join('')}</ol>`
        : edge.length ? `<b>Priorytety</b> <small>— nic poza martwą strefą; tuż za granicą (do 2°): ${edge.map(m => esc(m.label.toLowerCase())).join(', ')}</small>` : '';
      put($('focus'), foH); $('focus').hidden = !foH;
      // pomiary
      const by = {}; R.metrics.forEach(m => { by[m.id] = m; });
      // Kąty i normy w formie jak w edytorze klatek filmu: nazwa z wagą, duża liczba w kolorze oceny, po strzałce — po zmianach z werdyktu,
      // pasek strefami (czerwony — poza, żółty — martwa strefa, zielony — norma), gruba ciągła kreska — teraz, cienka przerywana — po zmianach.
      const groups = []; let shown = 0, okN = 0;
      const sfx = m => m.unit === '°' || m.unit === '%' ? m.unit : ' ' + m.unit;
      const dbOf = m => m.unit === 'mm' ? F.DEADBAND.mm : m.unit === '°' ? F.DEADBAND.deg : 0.15 * ((m.range[1] ?? 0) - (m.range[0] ?? 0) || 1);
      const gauge = (m, aft) => {
        // ta sama skala co na kafelku na zdjęciu: norma w środku, martwa strefa i „poza” po bokach; wartość poza skalą stoi przy brzegu
        const [lo0, hi0] = m.range, lo = lo0 ?? hi0 - 25, hi = hi0 ?? lo0 + 25, db = dbOf(m), span = Math.max(db * 2.5, 0.45 * (hi - lo));
        const a = lo - span, b = hi + span, X = t => +((clamp(t, a, b) - a) / (b - a) * 100).toFixed(2), z = [];
        if (lo0 != null) z.push([a, lo - db, 'bad'], [lo - db, lo, 'warn']); z.push([lo, hi, 'ok']); if (hi0 != null) z.push([hi, hi + db, 'warn'], [hi + db, b, 'bad']);
        const lim = t => `<span style="left:${X(t)}%">${esc(F.N(t, m.unit === '×' ? 1 : 0) + (m.unit === '°' || m.unit === '%' ? m.unit : ''))}</span>`;
        return `<div class="gb" role="img" aria-label="norma ${esc(m.target || '')}">${z.map(([p, q, c]) => `<i class="${c}" style="left:${X(p)}%;width:${(X(q) - X(p)).toFixed(2)}%"></i>`).join('')}` +
          `${lo0 != null ? `<u style="left:${X(lo)}%"></u>` : ''}${hi0 != null ? `<u style="left:${X(hi)}%"></u>` : ''}${aft != null && Math.abs(X(aft) - X(m.value)) > 0.4 ? `<s style="left:${X(aft)}%"></s>` : ''}<b style="left:${X(m.value)}%"></b></div>` +
          `<div class="gr">${lo0 != null ? lim(lo) : ''}${hi0 != null ? lim(hi) : ''}</div>`;
      };
      const src = m => m.src != null && S.photos.length > 1 ? ` data-src="${m.src}" title="Pokaż zdjęcie, z którego to pochodzi"` : '';
      const how = m => { const M0 = R.per[m.src], hr = M0 && M0.v.crankDeg != null ? F.clock(M0.v.crankDeg) : null;
        return m.est ? `oszacowane ze zdjęcia przy godz. ${hr}` : m.conv ? `przeliczone ze zdjęcia przy godz. ${hr}` : m.approx ? 'przybliżone — sprawdź punkty roweru' : m.avg && m.avg.n ? `średnia z ${m.avg.n} obrotów` : ''; };
      const lbl = t => esc(t).replace(/ (\([^)]*\))$/, ' <span class="gp">$1</span>'); // dopisek w nawiasie: na telefonie widoczny, na komputerze w dymku
      for (const [name, ids] of GROUPS) {
        const rows = ids.map(id => by[id]).filter(m => m && m.value != null);
        if (!rows.length) continue;
        const cells = []; groups.push([name, cells]);
        for (const m of rows) {
          shown++; if (stOf(m) === 'ok') okN++;
          const pa = R.plan && R.plan.after[m.id] != null && Math.abs(R.plan.after[m.id] - m.value) >= 0.5 ? R.plan.after[m.id] : null;
          const tag = m.ev ? `<em class="${m.ev}" title="${m.ev === 'b' ? 'Zakres potwierdzony w badaniach' : 'Umowne widełki fitterów — bez potwierdzenia w badaniach'}">${m.ev === 'b' ? 'badania' : 'praktyka'}</em>` : '';
          const sub = [how(m), m.pm ? `±${F.N(m.pm)}${m.unit === 'mm' ? ' mm' : m.unit === '°' ? '°' : ''}` : '', m.norm ? `przy łokciu ${F.N(m.norm.elbow)}°: ${F.N(m.norm.value)}°` : '', m.note || ''].filter(Boolean).map(esc).join(' · ');
          if (m.range && (m.range[0] != null || m.range[1] != null)) {
            const st = m.soft && stOf(m) !== 'ok' ? 'info' : stOf(m);
            const foot = [sub, m.w ? `<span title="Waga kąta: jak mocne są dowody i co grozi, gdy jest zły">waga ×${String(m.w).replace('.', ',')}</span>` : '', tag].filter(Boolean).join(' · ');
            cells.push(`<div class="g ${st}"${src(m)}><div class="gn" title="${esc(m.label)}">${lbl(m.label)}</div>` +
              `<div class="gv">${m.est || m.approx ? '~' : ''}${esc(m.text)}${pa != null ? ` <span class="to">→ ${esc(F.N(pa) + sfx(m))}</span>` : ''}</div>` +
              gauge(m, pa) + (foot ? `<div class="gs">${foot}</div>` : '') + `</div>`);
          } else cells.push(`<div class="r"${src(m)}><span title="${esc(m.label)}">${lbl(m.label)}${sub ? `<small>${sub}</small>` : ''}</span><b>${m.est || m.approx ? '~' : ''}${esc(m.text)}</b></div>`);
        }
      }
      putCells($('met'), groups); $('s-met').hidden = !shown;
      const ranged = R.metrics.filter(m => m.value != null && m.range).length;
      txt($('met-sum'), ranged ? `${okN} z ${ranged} w zakresie` : '');
    }

    // podpowiedź nad zdjęciem
    const hint = $('hint');
    if (!ph) hint.hidden = true;
    else {
      const d = S.sel && defOf(ph, S.sel), ds = defs(ph), left = ds.filter(x => !ph.pts[x.id]).length;
      hint.hidden = false;
      const M = R && R.per[S.cur], pic = d && ph.kind === 'side' && d.g === 'bike' ? bikeSvg(d.id, M && M.facing < 0) : '';
      const btn = (act, text, title) => `<button type="button" data-act="${act}" title="${esc(title)}">${text}</button>`;
      if (ph.busy) put(hint, 'Szukam sylwetki…');
      else if (d && !ph.pts[d.id]) put(hint, `${pic}<span>Kliknij na zdjęciu: <b>${esc(d.name)}</b>${d.hint ? ` <small>— ${esc(d.hint)}</small>` : ''} <small>(zostało ${left})</small></span>${btn('skip', 'Pomiń', 'Nie zaznaczaj tego punktu (np. gdy go nie widać) — przejdź do następnego')}`);
      else if (d) put(hint, `${pic}<span><b>${esc(d.name)}</b>${d.hint ? ` <small>— ${esc(d.hint)}</small>` : ''} <small>· przeciągnij, żeby poprawić</small></span>${ph.pts[d.id].auto ? btn('ok', 'Dobrze', 'Punkt leży na miejscu — zatwierdź i pokaż następny do sprawdzenia') : ''}${btn('del', 'Usuń punkt', 'Zdejmij ten punkt ze zdjęcia (Delete)')}`);
      else if (ds.some(x => ph.pts[x.id] && ph.pts[x.id].auto)) put(hint, `<span>Puste kółka to moje propozycje — przeciągnij te, które nie trafiły. Dotknij punktu, żeby zobaczyć, co oznacza.</span>${btn('okall', 'Wszystkie dobrze', 'Wszystkie punkty leżą na miejscu — zatwierdź je naraz')}`);
      else hint.hidden = true;
    }
    cv.classList.toggle('place', !!(ph && S.sel && !ph.pts[S.sel]));
    $('undo').disabled = !hist.some(h => S.photos.includes(h.ph));
  }
  // schemat roweru z zaznaczonym miejscem punktu — odwrócony, gdy rower na zdjęciu jedzie w lewo
  const SPOT = { bb: [52, 52], pedal: [61, 62], saddleBack: [35, 20], saddleNose: [53, 21], stemBase: [81, 20], bar: [92, 18], rearAxle: [26, 50], frontAxle: [94, 50], tire: [113, 50] };
  function bikeSvg(id, flip) {
    const p = SPOT[id]; if (!p) return '';
    return `<svg viewBox="0 0 120 72" width="124" height="74" aria-hidden="true"><g${flip ? ' transform="translate(120 0) scale(-1 1)"' : ''} fill="none" stroke="#c3cad6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
      '<circle cx="26" cy="50" r="18"/><circle cx="94" cy="50" r="18"/>' +
      '<path d="M26 50 52 52 44 25 26 50M44 25 83 25M52 52 85 32M83 21 86 33 94 50"/>' +
      '<path d="M44 25 43 21M35 20 53 21" stroke-width="3"/><path d="M81 20 92 18c6 0 7 3 6 9" stroke-width="2.6"/>' +
      '<circle cx="52" cy="52" r="5"/><path d="M52 52 61 62M57 62h8" stroke-width="2.6"/>' +
      `<circle cx="${p[0]}" cy="${p[1]}" r="7.5" stroke="#ffc233" stroke-width="1.6"/><circle cx="${p[0]}" cy="${p[1]}" r="3.6" fill="#ffc233" stroke="#fff" stroke-width="1.2"/></g></svg>`;
  }
  // inne zdjęcie z boku o tych samych wymiarach, z którego da się wziąć punkty roweru
  const donor = ph => S.photos.find(o => o !== ph && o.kind === 'side' && camOf(o) === camOf(ph) && fixedIds().some(id => o.pts[id] && !o.pts[id].auto && (!ph.pts[id] || ph.pts[id].auto)));
  // punkty stałe roweru z d na o (tam, gdzie o ma puste miejsce albo tylko propozycję); środek pedału — pod stopą, na okręgu korby
  function copyBike(d, o, auto) {
    let n = 0;
    for (const id of fixedIds()) {
      const a = d.pts[id], b = o.pts[id];
      if (!a || a.auto || (b && (!b.auto || (b.x === a.x && b.y === a.y && !b.guess)))) continue;
      // suport razem z promieniem korby (cr): kopia bez niego liczyła skalę z odległości suport–pedał na każdym zdjęciu osobno
      o.pts[id] = Object.assign({ x: a.x, y: a.y }, auto ? { auto: true } : {}, id === 'bb' && a.cr > 5 ? { cr: a.cr, rr: a.rr } : {}); delete o.skip[id]; n++;
    }
    const bb = o.pts.bb, pd = o.pts.pedal;
    if (bb && d.pts.pedal && d.pts.bb && !d.pts.pedal.guess && (!pd || pd.guess) && !o.skip.pedal) {
      const q = F.pedalAt(o.pts, bb, F.dist(d.pts.bb, d.pts.pedal));
      if (q && !(pd && Math.hypot(pd.x - q.x, pd.y - q.y) < 0.5)) { o.pts.pedal = { x: q.x, y: q.y, auto: true, guess: true }; n++; }
    }
    return n;
  }
  // rower sprawdzony do końca na jednym zdjęciu z boku → te same punkty (jako „do sprawdzenia”) na pozostałych o tych samych wymiarach
  function shareBike() {
    let n = 0;
    for (const d of S.photos) {
      if (d.kind !== 'side' || d.busy || !fixedIds().every(id => d.pts[id] && !d.pts[id].auto)) continue;
      for (const o of S.photos) if (o !== d && o.kind === 'side' && !o.busy && camOf(o) === camOf(d)) n += copyBike(d, o, true);
    }
    if (n) toast('Punkty roweru przeniosłam na pozostałe zdjęcia z boku — sprawdź tam środek pedału.');
    return n;
  }

  // kolor z martwą strefą dla kątów z wagą (do 2° / 10 mm za granicą — żółty, dalej — czerwony); pozostałe jak w silniku
  const ZONE = { ok: 'ok', edge: 'warn', out: 'bad' }, stOf = m => m.zone ? ZONE[m.zone] : m.status;
  let pedToast = 0;
  // Jedno ustawienie aparatu = jedna skala: promień korby w pikselach (cr) ten sam na wszystkich zdjęciach z boku. Bez tego ta sama
  // wysokość siodła wychodziła 690 mm na dwóch zdjęciach i 713 mm na trzecim (klatki z filmu 7, 22.12) — suport skopiowany bez cr
  // albo przeliczony z osi pedału tylko na części zdjęć. Pierwszeństwo: okrąg przez osie pedału wskazane ręcznie, suport postawiony
  // ręcznie, dopasowanie buta, mediana. Osie pedału z propozycji wracają na wspólny okrąg.
  function syncScale() {
    const G = {};
    for (const o of S.photos) if (o.kind === 'side' && !o.demo && !o.busy && o.pts.bb) (G[camOf(o)] = G[camOf(o)] || []).push(o);
    for (const [cam, g] of Object.entries(G)) {
      const bbs = g.map(o => o.pts.bb), sh = S.shoes[cam], ok = b => b && b.cr > 5;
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
      if (now - calcAt >= 2 * calcMs) compute(); else live(); // na wolnym telefonie rachunek co drugą–trzecią klatkę, a punkt i tak idzie za palcem
      drawNow(); if (!panelT) panelT = setTimeout(() => { panelT = 0; panelAt = performance.now(); renderPanel(); animSetup(); }, Math.max(0, panelAt + 150 - performance.now()));
    });
  }
  function update(light) {
    if (light) { live(); return; }
    cancelAnimationFrame(liveRaf); liveRaf = 0; clearTimeout(panelT); panelT = 0;
    compute(); relayout(); renderPanel(); draw(); animSetup();
  }
  function compute() {
    const t0 = performance.now();
    const nb = pedBB(); syncScale();
    if (nb && Date.now() - pedToast > 4000) { pedToast = Date.now(); toast(`Suport — ze środka okręgu przez osie pedału z ${nb > 1 ? 'kilku zdjęć' : 'zdjęć'} (pewniejszy niż środek tarczy).`); }
    // z dopasowanego buta: prawdziwy obrót stopy w całym obrocie (z 3–4 zdjęć) — przeliczenie kolana u góry i na dole bez typowej stopy
    const FR = {};
    for (const [c, sh] of Object.entries(S.shoes)) if (sh && sh.R && sh.R.per && sh.R.per.length >= 3) {
      const th = FITS.periodic(sh.R.per.map(q => q.deg), sh.R.per.map(q => q.footRot));
      FR[c] = { sh, fn: deg => -sh.facing * th(deg) }; // obraz → układ roweru (oś y w górę, x w kierunku jazdy)
    }
    // dwa ustawienia aparatu (np. stara i nowa sesja): liczę tylko to ze zdjęcia, które oglądasz — mieszanie dawało kolano z jednej
    // sesji, a biodro z drugiej
    const act = activeCam(), multi = sideCams().length > 1;
    S.res = F.analyze(S.photos.map(p => { const fr = FR[camOf(p)];
      return { kind: multi && p.kind === 'side' && camOf(p) !== act ? 'skip' : p.kind, pts: ptsOf(p), phase: p.phase, footRot: fr && fr.sh.photos.includes(p) ? fr.fn : null }; }), cfg);
    S.col = S.photos.map(() => ({}));
    for (const m of S.res.metrics) if (m.src != null && !m.est && m.value != null && m.range) S.col[m.src][ARC[m.id] || m.id] = m.soft ? 'info' : stOf(m);
    S.rng = S.photos.map(() => ({})); // zakres do paska normy przy łuku
    const PA = S.res.plan ? S.res.plan.after : {};
    for (const m of S.res.metrics) if (m.src != null && !m.est && m.value != null && m.range) S.rng[m.src][ARC[m.id] || m.id] = { range: m.range, value: m.value, unit: m.unit, after: PA[m.id] != null && Math.abs(PA[m.id] - m.value) >= 0.5 ? PA[m.id] : null };
    calcAt = performance.now(); calcMs = calcAt - t0;
  }

  // ── animacja nogi na cały obrót: z dopasowania buta (shoe.js) albo z punktów na zdjęciach (przycisk) ──
  // Model z punktów — gdy buta nie udało się dopasować albo po ręcznych poprawkach: suport i promień korby wspólne, kąt korby z osi
  // pedału, kształt buta (kostka, pięta, palce względem osi pedału) z pierwszego zdjęcia, obrót stopy na każdym zdjęciu — obrót, który
  // najlepiej nakłada te trzy punkty na pierwsze zdjęcie; długości uda i podudzia z dopasowania do kolan ze wszystkich zdjęć.
  const ANIM_K = ['bb', 'pedal', 'hip', 'knee', 'ankle', 'heel', 'toe'];
  function pointsModel(cam) {
    const all = S.photos.filter(o => o.kind === 'side' && !o.demo && camOf(o) === cam), g = all.filter(o => ANIM_K.every(k => o.pts[k]));
    if (g.length < 3) return { why: `na co najmniej 3 zdjęciach z boku potrzebne są suport, oś pedału, biodro, kolano, kostka, pięta i palce (komplet jest na ${g.length})` };
    const bb = g[0].pts.bb, r = bb.cr > 5 ? bb.cr : median(g.map(o => F.dist(o.pts.pedal, bb)));
    const fs = g.map(o => o.pts.wrist ? Math.sign(o.pts.wrist.x - o.pts.hip.x) : Math.sign(o.pts.toe.x - o.pts.heel.x)), facing = fs.reduce((a, b) => a + b, 0) < 0 ? -1 : 1;
    const deg = o => ((Math.atan2(facing * (o.pts.pedal.x - bb.x), -(o.pts.pedal.y - bb.y)) * 180 / Math.PI) + 360) % 360;
    const ref = g[0], vec = (o, k) => ({ x: o.pts[k].x - o.pts.pedal.x, y: o.pts[k].y - o.pts.pedal.y });
    const rotOf = o => { let c = 0, d = 0; for (const k of ['ankle', 'heel', 'toe']) { const u = vec(ref, k), v = vec(o, k); c += u.x * v.y - u.y * v.x; d += u.x * v.x + u.y * v.y; } return Math.atan2(c, d) * 180 / Math.PI; };
    const degs = g.map(deg), sp = degs.map(a => Math.min(...degs.map(b => Math.abs(((a - b + 540) % 360) - 180)).filter(v => v > 0)));
    if (!(Math.max(...degs.map(a => Math.max(...degs.map(b => Math.abs(((a - b + 540) % 360) - 180))))) > 60) || sp.some(v => !(v > 5))) return { why: 'korba musi stać na zdjęciach w różnych położeniach (najlepiej 6:00, 3:00 i 12:00) — sprawdź oś pedału' };
    const R = { bb: { x: bb.x, y: bb.y }, r, tpl: 0, per: g.map((o, j) => ({ deg: degs[j], footRot: rotOf(o) })), shoe: { axle: ref.pts.pedal, ankle: ref.pts.ankle, heel: ref.pts.heel, toe: ref.pts.toe } };
    const lf = legFit(g, o => o.pts.knee);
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
  // Nieruchome tło (przyciemnione zdjęcie, okrąg korby, noga przy 6:00) rysuję raz, a potem tylko nogę — 30 razy na sekundę i tylko wtedy,
  // gdy animację widać na ekranie; na czas gestu, przeciągania punktu i szukania sylwetki staje. Wcześniej całe zdjęcie rysowało się 60 razy
  // na sekundę przez cały czas.
  const AN = { src: null, play: true, raf: 0, last: 0, deg: 0, box: null, kb: null, layer: null, dirty: false, seen: false, W: 0 }; // dirty — narysuj raz, nawet gdy zatrzymana
  const animOn = () => AN.src && AN.seen && !S.moving && !(drag && drag.moved) && !S.photos.some(o => o.busy);
  function animKick() { if (!AN.raf && (AN.play || AN.dirty) && animOn()) { AN.last = 0; AN.raf = requestAnimationFrame(animFrame); } }
  function animSetup() {
    const sec = $('s-anim'), sh = animModel(), cam = activeCam();
    const n = cam ? S.photos.filter(o => o.kind === 'side' && !o.demo && !o.busy && camOf(o) === cam).length : 0;
    const ok = !!(sh && sh.L1 && sh.hip && window.FITS && sh.photos.every(o => S.photos.includes(o)));
    sec.hidden = !ok && n < 3;
    $('anim').hidden = !ok;
    txt($('anim-gen'), ok ? 'Przelicz animację z punktów' : 'Generuj animację z punktów');
    txt($('anim-sum'), ok ? (sh.model === 'points' ? 'z punktów na zdjęciach' : 'z dopasowania buta') : '');
    txt($('anim-why'), ok ? (sh.model === 'points' ? 'Po przesunięciu punktów wygeneruj jeszcze raz.' : '') :
      `${S.shoeWhyAt[cam] ? `Buta nie dopasowałem: ${S.shoeWhyAt[cam]}. ` : ''}Sprawdź na zdjęciach oś pedału, kostkę, piętę i palce, a potem wygeneruj animację z punktów.`);
    if (!ok) { AN.src = null; return; }
    const kb = S.res && S.res.metrics.find(m => m.id === 'kneeBottom'); AN.kb = kb && kb.value != null ? kb : null;
    if (AN.src === sh) { AN.dirty = true; animKick(); return; }
    AN.src = sh;
    const R = sh.R, f = sh.facing, pts = [];
    for (let d = 0; d < 360; d += 15) { const L = FITS.legAt(R, d, sh.hip, sh.L1, sh.L2, f); pts.push(L.hip, L.knee, L.ankle, L.toe, L.heel); }
    pts.push({ x: R.bb.x - R.r, y: R.bb.y - R.r }, { x: R.bb.x + R.r, y: R.bb.y + R.r });
    let x0 = Math.min(...pts.map(p => p.x)), x1 = Math.max(...pts.map(p => p.x)), y0 = Math.min(...pts.map(p => p.y)), y1 = Math.max(...pts.map(p => p.y));
    const m = 0.12 * Math.max(x1 - x0, y1 - y0); x0 -= m; x1 += m; y0 -= 2.2 * m; y1 += m;
    if ((x1 - x0) < 0.75 * (y1 - y0)) { const c = (x0 + x1) / 2, h = 0.375 * (y1 - y0); x0 = c - h; x1 = c + h; }
    AN.box = { x0, y0, w: x1 - x0, h: y1 - y0 };
    $('anim').style.aspectRatio = `${AN.box.w} / ${AN.box.h}`; // miejsce na animację od razu, choć rysuje się dopiero, gdy ją widać
    AN.layer = null; AN.dirty = true; animKick();
  }
  function animLine(x, T, a, b, col, w, dash) { x.beginPath(); if (dash) x.setLineDash(dash); x.strokeStyle = col; x.lineWidth = w; x.lineCap = 'round'; x.moveTo(...T(a)); x.lineTo(...T(b)); x.stroke(); if (dash) x.setLineDash([]); }
  function animDraw() {
    const sh = AN.src, c = $('anim'), B = AN.box; AN.dirty = false; if (!sh || !B) return;
    const q = Math.min(2, window.devicePixelRatio || 1), Wc = Math.min(560, AN.W || c.parentElement.clientWidth || 304), Hc = Math.round(Wc * B.h / B.w), w = Math.round(Wc * q), h = Math.round(Hc * q);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; AN.layer = null; }
    const R = sh.R, f = sh.facing, k = w / B.w, T = p => [(p.x - B.x0) * k, (p.y - B.y0) * k], lw = Math.max(2, 3 * q);
    if (!AN.layer) {
      const L = AN.layer = document.createElement('canvas'), ph = sh.photos[R.tpl], img = photoAt(ph, k), z = img.width / ph.w, G = FITS.legAt(R, 180, sh.hip, sh.L1, sh.L2, f); L.width = w; L.height = h;
      const x = L.getContext('2d', { alpha: false }); x.fillStyle = '#0b1016'; x.fillRect(0, 0, w, h);
      x.globalAlpha = 0.35; x.drawImage(img, B.x0 * z, B.y0 * z, B.w * z, B.h * z, 0, 0, w, h); x.globalAlpha = 1;
      x.beginPath(); x.arc(...T(R.bb), R.r * k, 0, 2 * Math.PI); x.strokeStyle = 'rgba(180,180,180,.7)'; x.lineWidth = q; x.stroke();
      animLine(x, T, G.hip, G.knee, 'rgba(170,170,170,.8)', lw, [6 * q, 6 * q]); animLine(x, T, G.knee, G.ankle, 'rgba(170,170,170,.8)', lw, [6 * q, 6 * q]);
    }
    const x = AN.ctx || (AN.ctx = c.getContext('2d', { alpha: false })), L = FITS.legAt(R, AN.deg, sh.hip, sh.L1, sh.L2, f);
    x.drawImage(AN.layer, 0, 0);
    animLine(x, T, R.bb, L.pedal, '#9aa0a6', lw * 1.2);
    for (const [a, b] of [['hip', 'knee'], ['knee', 'ankle']]) { animLine(x, T, L[a], L[b], 'rgba(6,10,16,.6)', lw + 2 * q); animLine(x, T, L[a], L[b], '#eef6fb', lw); }
    animLine(x, T, L.heel, L.toe, '#141414', lw * 1.5 + 4 * q); animLine(x, T, L.heel, L.toe, '#ebebeb', lw * 1.5);
    const rng = AN.kb && AN.kb.range, bottom = Math.abs(((AN.deg - 180 + 540) % 360) - 180) < 25, col = bottom && rng && (L.flex < rng[0] || L.flex > rng[1]) ? COL.warn : COL.ok;
    for (const p of [L.hip, L.knee, L.ankle]) { x.beginPath(); x.arc(...T(p), 4.5 * q, 0, 2 * Math.PI); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 2 * q; x.strokeStyle = '#141414'; x.stroke(); }
    x.font = `700 ${Math.round(24 * q)}px "Saira Condensed",system-ui,sans-serif`; x.fillStyle = col; x.fillText(`kolano ${Math.round(L.flex)}°`, 10 * q, 28 * q);
    x.font = `500 ${Math.round(12 * q)}px Saira,system-ui,sans-serif`; x.fillStyle = '#c5cfd9';
    x.fillText(`${AN.kb ? `zmierzone przy 6:00: ${Math.round(AN.kb.value)}°` : ''}${rng ? ` · norma ${rng[0]}–${rng[1]}°` : ''}`, 10 * q, 48 * q); x.fillText(`korba ${F.clock(AN.deg)}`, 10 * q, 64 * q);
  }
  function animFrame(now) {
    AN.raf = 0; if (!animOn()) return;
    if (!AN.play) { if (AN.dirty) animDraw(); return; }
    if (!AN.last) AN.last = now - 33;
    if (now - AN.last >= 31) { AN.deg = (AN.deg + Math.min(100, now - AN.last) / 2600 * 360) % 360; AN.last = now; animDraw(); } // jeden obrót w 2,6 s
    AN.raf = requestAnimationFrame(animFrame);
  }

  // ── mysz, dotyk, klawiatura ──
  const ptrs = new Map();
  let drag = null, pinch = null, shoeToast = 0, hands = 0; // hands — kiedy ostatnio ktoś dotknął zdjęcia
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
      if (!drag.saved) { mark(ph, drag.id); drag.saved = true; }
      S.sel = drag.id; cv.classList.add('drag');
      const q = toImg(s.x, s.y); let p = { x: clamp(q.x + drag.ox, 0, ph.w), y: clamp(q.y + drag.oy, 0, ph.h) };
      if (drag.id === 'pedal') p = crankLock(ph, p); // długość korby zablokowana: oś pedału tylko po okręgu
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
      toast(`To nie punkt, tylko cel z zalecenia: tu powinny trafić ${S.target && S.target.at === 'elbow' ? 'łokcie' : 'dłonie'} po zmianie kierownicy. Przesunie się sam, gdy poprawisz punkty albo zmienisz styl.`, false, false);
      return;
    }
    if (!d.moved) {
      // klik: punkt czekający na postawienie ma pierwszeństwo (oś pedału leży tuż przy stopie), potem wybór punktu, potem powrót do kolejki
      if (S.sel && !ph.pts[S.sel]) { const q = toImg(s.x, s.y); if (q.x >= 0 && q.y >= 0 && q.x <= ph.w && q.y <= ph.h) { const id = S.sel; mark(ph, id); ph.pts[id] = q; S.sel = nextTodo(ph); reguess(ph); sharePoint(ph, id); shoeRefit(ph, id); } }
      else S.sel = d.id && d.id !== S.sel ? d.id : nextTodo(ph);
    } else if (d.id && ph.pts[d.id]) { delete ph.pts[d.id].auto; delete ph.pts[d.id].guess; delete ph.pts[d.id].der; delete ph.pts[d.id].fit; delete ph.pts[d.id].shoe; delete ph.pts[d.id].ik; S.sel = nextTodo(ph) || d.id; reguess(ph);
      delete ph.pts[d.id].shared;
      const sh = sharePoint(ph, d.id), so = shoeRefit(ph, d.id);
      if ((sh || so) && Date.now() - shoeToast > 6000) { shoeToast = Date.now(); toast(so ? 'Poprawka przeniesiona na pozostałe zdjęcia — to ten sam but. Tam, gdzie przesuniesz punkt ręcznie, zostaje Twój.' : 'Poprawka przeniesiona na pozostałe zdjęcia — ten punkt stoi w miejscu między ujęciami. Tam, gdzie przesuniesz go ręcznie, zostaje Twój.'); } }
    shareBike(); update();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!drag) loupe(null); if (S.hover) { S.hover = null; cv.style.cursor = ''; draw(); } });
  cv.addEventListener('wheel', e => { e.preventDefault(); const s = at(e); moving(160); zoomAt(s.x, s.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
  document.addEventListener('keydown', e => {
    const ph = cur(); if (!ph || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const p = S.sel && ph.pts[S.sel], step = e.shiftKey ? 5 : 1;
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (mv && p) { e.preventDefault(); mark(ph, S.sel, true); let q = { x: clamp(p.x + mv[0] * step, 0, ph.w), y: clamp(p.y + mv[1] * step, 0, ph.h) };
      if (S.sel === 'pedal') q = crankLock(ph, q); if (S.sel === 'bb') keepCrank(ph, q, p);
      ph.pts[S.sel] = q; sharePoint(ph, S.sel); shoeRefit(ph, S.sel); update(true); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && p) { e.preventDefault(); removePoint(); }
    else if (e.key === 'Escape') { S.sel = null; update(); }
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
    const R = S.res, out = [`Bike fit — ${bikeName()}`, '', 'Werdykt:'];
    { const V = verdictRows(R); V.rows.forEach(x => out.push(`- ${x.label}: ${x.text}`)); V.det.forEach(d => out.push(typeof d === 'string' ? `  ${d}` : `  Etapy: ${d.trace.join('; ')}`)); } out.push('');
    if (R.recs.length) { out.push('Uzasadnienie:'); R.recs.forEach((r, i) => out.push(`${i + 1}. [${r.group}] ${r.title}`, `   ${r.text}`)); out.push(''); }
    else if (R.allOk) out.push(`Pozycja mieści się w zakresach dla ${R.style.short}.`, '');
    out.push('Pomiary:');
    for (const m of R.metrics) if (m.value != null) out.push(`- ${m.label}: ${m.est || m.approx ? '~' : ''}${m.text}${m.target ? ` (${m.target})` : ''}`);
    return out.join('\n');
  }

  // ── ustawienia ──
  const saveCfg = () => { write('cfg', cfg); S.photos.forEach(reguess); update(); };
  $('crank').value = cfg.crank; $('inseam').value = cfg.inseam || '';
  const setDyn = () => { for (const b of $('dyn').children) b.setAttribute('aria-pressed', cfg.dynamic != null && (b.dataset.v === '1') === !!cfg.dynamic); $('dyn').classList.toggle('ask', cfg.dynamic == null); };
  setDyn();
  const setBike = () => {
    for (const b of $('cat').children) b.setAttribute('aria-pressed', String(b.dataset.v === cfg.cat));
    for (const b of $('sub').children) { b.hidden = !BIKE[cfg.cat].subs[b.dataset.v]; b.setAttribute('aria-pressed', String(b.dataset.v === cfg.sub)); }
  };
  setBike();
  // zmiana roweru: styl zakresów od nowa; przejście na trenażer i z powrotem zmienia listę punktów (trenażer nie ma mostka)
  const bikeChanged = wasTrainer => {
    styleFromBike(); setBike(); write('cfg', cfg);
    if (wasTrainer !== cfg.trainer) {
      for (const ph of S.photos) if (!ph.busy) autoBike(ph);
      const ph = cur(); if (ph && S.sel && !defOf(ph, S.sel)) S.sel = nextTodo(ph);
    }
    S.photos.forEach(reguess); update();
  };
  $('cat').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.dataset.v === cfg.cat) return; const was = cfg.trainer; cfg.cat = b.dataset.v; bikeChanged(was); });
  $('sub').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.hidden || b.dataset.v === cfg.sub) return; const was = cfg.trainer; cfg.sub = b.dataset.v; bikeChanged(was); });
  const num = (id, key, lo, hi, opt) => $(id).addEventListener('input', e => { const v = parseFloat(String(e.target.value).replace(',', '.')); if (v >= lo && v <= hi) cfg[key] = v; else if (opt && !e.target.value) cfg[key] = null; else return; saveCfg(); });
  num('crank', 'crank', 140, 185); num('inseam', 'inseam', 60, 105, true);
  // przełączenie „w bezruchu” / „z jazdy” zmienia, czy biodro jest wspólne — punkty, dopasowanie buta i siodło liczę od nowa
  const dynChanged = async () => { if (!S.photos.some(o => o.kind === 'side' && !o.demo && !o.busy)) return; unifyStatic(); await shoeGroupBg(); placeSaddle(); saveCfg(); };
  $('dyn').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cfg.dynamic = b.dataset.v === '1'; cfg.dynSet = true; setDyn(); dynChanged(); saveCfg(); });

  // ── przyciski ──
  for (const id of ['files', 'files2']) $(id).addEventListener('click', warm);
  for (const id of ['files', 'files2']) $(id).addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
  $('demo').addEventListener('click', () => addDemo());
  $('photos').addEventListener('click', e => {
    const x = e.target.closest('[data-x]'); if (x) { e.stopPropagation(); removePhoto(+x.dataset.x); return; }
    const b = e.target.closest('[data-i]'); if (b) { hands = Date.now(); select(+b.dataset.i, true); }
  });
  $('kind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setKind(b.dataset.v); });
  $('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.sel = S.sel === b.dataset.id ? null : b.dataset.id; const ph = cur(); if (ph && S.sel) delete ph.skip[S.sel]; update(); });
  $('hint').addEventListener('click', e => {
    const b = e.target.closest('button'), ph = cur();
    if (!b || !ph) return;
    if (b.dataset.act === 'skip') skipPoint();
    else if (b.dataset.act === 'okall') { // jedno cofnięcie przywraca wszystkie
      const group = [];
      for (const d of defs(ph)) { const q = ph.pts[d.id]; if (q && q.auto) { group.push({ id: d.id, prev: Object.assign({}, q) }); delete q.auto; delete q.guess; delete q.der; } }
      if (group.length) hist.push({ ph, group });
      shareBike(); update();
    }
    else if (b.dataset.act === 'ok' && ph.pts[S.sel]) { // zatwierdzenie propozycji i przejście do następnej
      mark(ph, S.sel); delete ph.pts[S.sel].auto; delete ph.pts[S.sel].guess; delete ph.pts[S.sel].der; delete ph.pts[S.sel].shared; sharePoint(ph, S.sel); shoeRefit(ph, S.sel);
      const ds = defs(ph), i = ds.findIndex(d => d.id === S.sel), nx = ds.slice(i + 1).concat(ds.slice(0, i)).find(d => ph.pts[d.id] && ph.pts[d.id].auto);
      S.sel = nx ? nx.id : nextTodo(ph); shareBike(); update();
    } else removePoint();
  });
  $('anim').addEventListener('click', () => { AN.play = !AN.play; animKick(); });
  $('anim-gen').addEventListener('click', () => {
    const cam = activeCam(); if (!cam) return;
    const M = pointsModel(cam);
    if (M.why) { toast(`Animacji nie zrobię: ${M.why}.`, true); return; }
    S.anims[cam] = M; AN.src = null; update();
    toast(M.warn || 'Animacja z punktów na zdjęciach. Po przesunięciu punktów wygeneruj ją jeszcze raz.');
  });
  for (const el of [$('recs'), $('verdict')]) el.addEventListener('click', e => { // zalecenie z gotową zmianą ustawień (np. styl rozpoznany z pozycji)
    const b = e.target.closest('button[data-set]'); if (!b) return;
    const set = JSON.parse(b.dataset.set); Object.assign(cfg, set);
    if ('dynamic' in set) { cfg.dynSet = true; setDyn(); dynChanged(); saveCfg(); toast(cfg.dynamic ? 'Ustawione: klatka z jazdy — kolano na dole oceniam w zakresie o 8° wyższym.' : 'Ustawione: zdjęcie w bezruchu.'); return; }
    if ('style' in set) { cfg.sub = set.style === 'race' ? 'race' : (set.style === 'tt' || set.style === 'clip') ? 'tri' : 'endurance'; if (cfg.cat === 'mtb' && cfg.sub === 'tri') cfg.cat = 'road'; }
    bikeChanged(cfg.cat === 'trainer'); toast(`Ustawione: ${bikeName()}.`);
  });
  $('undo').addEventListener('click', undo);
  $('phase').addEventListener('change', e => { const ph = cur(); if (ph) { ph.phase = e.target.value; reguess(ph); update(); } });
  $('redetect').addEventListener('click', () => { const ph = cur(); if (!ph || ph.busy) return; for (const d of defs(ph)) if (d.g === 'body' || (ph.pts[d.id] && ph.pts[d.id].auto)) { delete ph.pts[d.id]; delete ph.skip[d.id]; } runPose(ph, false); });
  $('copybike').addEventListener('click', () => {
    const ph = cur(), o = ph && donor(ph); if (!o) return;
    copyBike(o, ph, false); reguess(ph);
    S.sel = nextTodo(ph); update(); toast('Punkty roweru przeniesione — sprawdź, czy leżą na miejscu, zwłaszcza środek pedału.');
  });
  $('met').addEventListener('click', e => { const r = e.target.closest('[data-src]'); if (r && +r.dataset.src !== S.cur) select(+r.dataset.src, true); });
  $('z-in').addEventListener('click', () => { zoomAt(VB.W / 2, VB.H / 2, 1.4); relayout(); });
  $('z-out').addEventListener('click', () => { zoomAt(VB.W / 2, VB.H / 2, 1 / 1.4); relayout(); });
  $('z-fit').addEventListener('click', () => { fit(); relayout(); draw(); });
  $('lines').addEventListener('click', e => { S.lines = !S.lines; e.currentTarget.setAttribute('aria-pressed', S.lines); draw(); });
  $('save-png').addEventListener('click', savePng);
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(report()); toast('Raport skopiowany do schowka.'); }
    catch (e) { toast('Przeglądarka nie pozwoliła skopiować — zaznacz tekst w panelu ręcznie.', true); }
  });

  // upuszczenie i wklejenie zdjęć
  stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('over'));
  stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])]; if (f.length) addFiles(f); });

  { const RO = new ResizeObserver(es => { for (const e of es) if (e.target === stage) sizeStage(); else if (e.target.id === 's-anim') { const w = Math.round(e.contentRect.width); if (w && w !== AN.W) { AN.W = w; AN.dirty = true; animKick(); } } sizeBars(); });
    for (const el of [stage, $('hint'), $('tools'), $('s-anim')]) RO.observe(el); }
  if (window.IntersectionObserver) new IntersectionObserver(es => { AN.seen = es[es.length - 1].isIntersecting; animKick(); }).observe($('anim')); else AN.seen = true;
  const BF = window.BF = { S, cfg, VB, update, compute, drawNow, work, wkEnd, select, addFiles, addDemo, undo, hist, autoBike, shoeGroup, shoeRefit, sharePoint, ringBB, unifyCrank, unifyStatic, placeSaddle, shoeShots, camOf }; // do testów w przeglądarce
  sizeStage(); update();
  // kroje opisów (css/fonts.css) — canvas użyje ich dopiero po wczytaniu
  if (document.fonts && document.fonts.load) Promise.all(['500 12px Saira', '600 12px Saira', '700 12px "Saira Condensed"'].map(f => document.fonts.load(f))).then(() => { TXT.clear(); TILES.clear(); relayout(); draw(); AN.dirty = true; animKick(); }).catch(() => {});
})();
