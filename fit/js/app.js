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
  const COL = { body: '#5cc8ff', bike: '#c9a0ff', ok: '#3ddc84', warn: '#ffc233', bad: '#ff5c5c', info: '#ffffff', na: '#ffffff' };
  const BIKE_ALL = ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire'];
  const BIKE_FIXED = ['bb', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire']; // nie zmieniają się między ujęciami z tego samego miejsca

  const cfg = Object.assign({}, F.DEFAULTS, read('cfg', {}));
  const FM = window.FITM;
  const S = { photos: [], cur: -1, sel: null, lines: true, view: { k: 1, x: 0, y: 0 }, res: null, col: [], film: null, segs: [], all: [] };
  const cur = () => S.photos[S.cur] || null;
  const wheelPt = id => F.WHEEL_PTS.includes(id);
  // na trenażerze bez kół punktów kół nie ma ani na liście, ani w rachunku
  const defs = ph => ph.kind === 'front' ? F.FRONT_PTS : cfg.trainer ? F.SIDE_PTS.filter(d => !wheelPt(d.id)) : F.SIDE_PTS;
  const ptsOf = ph => { if (!cfg.trainer || ph.kind !== 'side') return ph.pts; const o = {}; for (const id in ph.pts) if (!wheelPt(id)) o[id] = ph.pts[id]; return o; };
  const bikeIds = () => cfg.trainer ? BIKE_ALL.filter(id => !wheelPt(id)) : BIKE_ALL;
  const fixedIds = () => cfg.trainer ? BIKE_FIXED.filter(id => !wheelPt(id)) : BIKE_FIXED;
  const defOf = (ph, id) => defs(ph).find(d => d.id === id);
  const locked = (ph, d) => !!ph.film && d.g === 'body'; // na klatkach z filmu punkty ciała są policzone z całego nagrania
  const nextTodo = ph => { const d = defs(ph).find(d => !ph.pts[d.id] && !ph.skip[d.id] && !locked(ph, d)); return d ? d.id : null; };
  const groupOf = ph => ph && ph.film ? ph.seg : null; // grupa analizy: pozycja z filmu albo (null) zwykłe zdjęcia
  // pozycja z filmu → styl i chwyt, według których jest oceniana
  const segCfg = seg => seg.kind === 'clip' ? { style: cfg.style === 'tt' ? 'tt' : 'clip', dynamic: true } : { style: F.STYLES[cfg.style].bar ? cfg.style : 'endurance', grip: seg.kind, dynamic: true };
  const cfgOf = ph => ph && ph.film && S.segs[ph.seg] ? Object.assign({}, cfg, segCfg(S.segs[ph.seg])) : cfg;
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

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
    reguess(h.ph);
    const i = S.photos.indexOf(h.ph);
    if (i !== S.cur) { S.cur = i; fit(); }
    S.sel = h.group || !defOf(h.ph, h.id) ? null : h.id; update();
    toast(h.group ? 'Cofnięte: zatwierdzenie wszystkich punktów.' : `Cofnięte: ${(defOf(h.ph, h.id) || F.SIDE_PTS.find(d => d.id === h.id)).name}${h.prev ? '' : ' — kliknij na zdjęciu, żeby postawić ponownie'}.`);
  }
  function removePoint() { const ph = cur(); if (!ph || !S.sel || !ph.pts[S.sel]) return; mark(ph, S.sel); delete ph.pts[S.sel]; update(); }
  function skipPoint() { const ph = cur(); if (!ph || !S.sel || ph.pts[S.sel]) return; ph.skip[S.sel] = true; S.sel = nextTodo(ph); update(); }

  // ── komunikaty ──
  const toastEl = $('toast');
  let toastT = null;
  const toast = (text, warn, sticky) => {
    clearTimeout(toastT);
    toastEl.textContent = text || ''; toastEl.hidden = !text; toastEl.classList.toggle('warn', !!warn);
    if (text && sticky !== true) toastT = setTimeout(() => { toastEl.hidden = true; }, sticky || (warn ? 7000 : 3200)); // sticky: true — do następnego komunikatu, liczba — tyle milisekund
  };

  // ── model pozy: ładowany dopiero przy pierwszym zdjęciu (silnik ~14 MB + model ~9 MB, potem z pamięci przeglądarki) ──
  let poseP = null;
  const pose = () => poseP || (poseP = (async () => {
    const mp = await import('../vendor/mediapipe/vision_bundle.mjs');
    const base = new URL('vendor/mediapipe/', document.baseURI).href;
    const files = await mp.FilesetResolver.forVisionTasks(base + 'wasm');
    return mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: base + 'pose_landmarker_full.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3 });
  })().catch(e => { poseP = null; throw e; }));
  async function detect(ph) {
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
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
    if (src.close) src.close();
    return c;
  }
  const thumbOf = img => { const h = 140, c = document.createElement('canvas'); c.height = h; c.width = Math.max(1, Math.round(img.width * h / img.height)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); };
  const newPhoto = (img, name) => ({ img, w: img.width, h: img.height, name, kind: 'side', pts: {}, skip: {}, phase: 'auto', lm: null, thumb: thumbOf(img), busy: false });

  async function addFiles(list) {
    const isVid = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(f.name);
    const vids = [...list].filter(isVid), files = [...list].filter(f => !isVid(f) && (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name)));
    if (vids.length) { if (files.length || vids.length > 1) toast('Biorę jeden film naraz — zdjęcia dodaj osobno.', true); return addFilm(vids[0]); }
    if (!files.length) return;
    if (S.film && S.film.busy) { toast('Poczekaj, aż skończę film.', true); return; }
    for (let i = S.photos.length - 1; i >= 0; i--) if (S.photos[i].demo) S.photos.splice(i, 1); // przykład znika, gdy przychodzą własne zdjęcia
    for (const f of files) {
      let ph;
      try { ph = newPhoto(await toCanvas(f), f.name); }
      catch (e) { toast(`Nie umiem otworzyć „${f.name}” — spróbuj JPG albo PNG.`, true); continue; }
      S.photos.push(ph); select(S.photos.length - 1);
      await runPose(ph, true);
    }
  }
  async function runPose(ph, fresh) {
    ph.busy = true; update();
    toast(poseP ? 'Szukam sylwetki…' : 'Wczytuję model pozy (jednorazowo ok. 23 MB)…', false, true);
    await new Promise(r => setTimeout(r, 30)); // niech komunikat zdąży się namalować
    try {
      const lm = await detect(ph);
      if (!S.photos.includes(ph)) return;
      ph.lm = lm;
      if (lm) {
        if (fresh) ph.kind = looksFront(lm, ph.w, ph.h) ? 'front' : 'side';
        Object.assign(ph.pts, F.fromPose(lm, ph.w, ph.h, ph.kind));
      }
      const bike = autoBike(ph);
      if (!lm) toast(bike === 'wheels' ? 'Nie widzę sylwetki — zaznacz punkty ciała ręcznie; koła znalazłam.' : 'Nie widzę sylwetki — zaznacz punkty ręcznie.', true);
      else if (ph.kind === 'front') toast('Zdjęcie z przodu — sprawdź punkty.');
      else if (bike === 'wheels') toast('Sylwetka i rower znalezione. Puste kółka to propozycje — przeciągnij te, które nie trafiły.');
      else if (bike && cfg.trainer) toast('Sylwetka znaleziona, a punkty roweru zaproponowałam z niej (bez kół). Sprawdź zwłaszcza suport i środek pedału.');
      else if (bike) toast('Kół nie znalazłam — punkty roweru zaproponowałam z samej sylwetki, więc są mniej pewne. Trenażer bez kół? Zaznacz to w ustawieniach.', true);
      else toast('Sylwetka znaleziona. Punkty roweru zaznacz ręcznie.', true);
    } catch (e) {
      console.error(e); toast('Model pozy się nie wczytał — punkty zaznacz ręcznie.', true);
    }
    ph.busy = false; shareBike();
    if (ph === cur()) S.sel = nextTodo(ph);
    update();
  }
  // koła jako okręgi — z punktów na zdjęciu (wykrytych albo postawionych ręcznie); bez kompletu albo na trenażerze: brak
  const wheelsOf = ph => {
    const P = ph.pts; if (cfg.trainer || !(P.rearAxle && P.frontAxle && P.tire)) return null;
    const r = F.dist(P.frontAxle, P.tire); return r > 5 ? { a: P.rearAxle, b: P.frontAxle, r } : null;
  };
  const guessFor = ph => {
    const K = {}; for (const id of ['bb', 'pedal']) if (ph.pts[id] && !ph.pts[id].guess) K[id] = ph.pts[id];
    return F.guessBike(ph.pts, cfgOf(ph), wheelsOf(ph), ph.phase, K);
  };
  // rower: koła znalezione na zdjęciu, reszta punktów zaproponowana z typowej geometrii i sylwetki (wszystko „do sprawdzenia”).
  // Zwraca 'wheels' (z kołami), 'body' (z samej sylwetki) albo false (nic nie dopisano).
  function autoBike(ph) {
    if (ph.kind !== 'side' || ph.demo || bikeIds().every(id => ph.pts[id])) return false;
    if (ph.film && S.photos.some(o => o.film && o !== ph && BIKE_FIXED.some(id => o.pts[id]))) return false; // rower filmu ustawia się raz
    if (!cfg.trainer && window.FITD && !F.WHEEL_PTS.some(id => ph.pts[id])) {
      try {
        const img = ph.img.getContext('2d').getImageData(0, 0, ph.w, ph.h), hip = ph.pts.hip;
        const W = window.FITD.wheels(img, hip ? { hip } : null);
        if (W && W.score >= (hip ? 1.9 : 2.4) && Math.abs(W.a.r - W.b.r) <= 0.14 * W.r) {
          const G = F.guessBike(ph.pts, cfgOf(ph), W);
          for (const id of F.WHEEL_PTS) { ph.pts[id] = G[id]; delete ph.skip[id]; }
        }
      } catch (e) { console.error(e); }
    }
    const G = guessFor(ph); let n = 0;
    for (const id of bikeIds()) if (G[id] && !ph.pts[id]) { ph.pts[id] = G[id]; delete ph.skip[id]; n++; }
    return wheelsOf(ph) ? 'wheels' : n ? 'body' : false;
  }
  // propozycje, których nikt jeszcze nie ruszył, idą za poprawkami: innymi punktami, położeniem korby, ustawieniami
  function reguess(ph) {
    if (ph.kind !== 'side' || !BIKE_ALL.some(id => ph.pts[id] && ph.pts[id].guess)) return;
    const G = guessFor(ph);
    for (const id of BIKE_ALL) if (ph.pts[id] && ph.pts[id].guess && G[id]) ph.pts[id] = G[id];
  }
  // ── film: sylwetka klatka po klatce, potem obroty, pozycje i klatki reprezentatywne (liczenie w js/motion.js) ──
  // Znaczniki czasu dla modelu muszą rosnąć przez całe życie strony — także po przerwanym albo nieudanym filmie
  // (wcześniej rosły dopiero po udanym, więc drugie podejście kończyło się błędem aż do odświeżenia strony).
  let poseVP = null, tsLast = 0;
  const poseV = () => poseVP || (poseVP = (async () => {
    const mp = await import('../vendor/mediapipe/vision_bundle.mjs');
    const base = new URL('vendor/mediapipe/', document.baseURI).href;
    const files = await mp.FilesetResolver.forVisionTasks(base + 'wasm');
    return mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: base + 'pose_landmarker_full.task', delegate: 'CPU' },
      runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3 });
  })().catch(e => { poseVP = null; throw e; }));
  // Ekran nie może zgasnąć w trakcie liczenia: uśpiona karta przerywa przewijanie filmu. Blokadę trzeba brać od nowa po powrocie na kartę.
  let wake = null;
  const wakeOn = async () => { try { if (navigator.wakeLock && !document.hidden) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* bez blokady też liczymy */ } };
  const wakeOff = () => { try { if (wake) wake.release(); } catch (e) {} wake = null; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.film && S.film.busy) wakeOn(); });
  const shown = () => document.hidden ? new Promise(r => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); r(); } }; document.addEventListener('visibilitychange', f); }) : null;
  function dropFilm() {
    const had = cur();
    S.photos = S.photos.filter(p => !p.film); S.segs = []; S.all = []; S.film = null;
    S.cur = had && !had.film ? S.photos.indexOf(had) : S.photos.length ? 0 : -1;
  }
  // podgląd w trakcie liczenia: bieżąca klatka z kropkami w miejscach, które znalazł model
  function preview(wc, lm) {
    const W = cv.width, H = cv.height, k = Math.min(W / wc.width, H / wc.height) * 0.97, x = (W - wc.width * k) / 2, y = (H - wc.height * k) / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.drawImage(wc, x, y, wc.width * k, wc.height * k);
    if (!lm) return;
    ctx.fillStyle = COL.body; ctx.strokeStyle = '#fff'; ctx.lineWidth = dpr;
    for (const side of ['l', 'r']) for (const id in FM.SIDE[side]) { const q = lm[FM.SIDE[side][id]]; ctx.beginPath(); ctx.arc(x + q.x * wc.width * k, y + q.y * wc.height * k, 4 * dpr, 0, 7); ctx.fill(); ctx.stroke(); }
  }
  const filmText = () => { const f = S.film; return `<b>${esc(f.note)}</b>${f.left ? ` <small>· zostało ok. ${mmss(f.left)}</small>` : ''}`; };
  const filmHint = () => `<span data-film>${filmText()}</span><button type="button" data-act="cancel" title="Przerwij analizę filmu">Przerwij</button>`;
  async function addFilm(file) {
    if (S.film && S.film.busy) { toast('Poprzedni film jeszcze się liczy.', true); return; }
    if (!FM) { toast('Analiza filmu się nie wczytała — odśwież stronę.', true); return; }
    for (let i = S.photos.length - 1; i >= 0; i--) if (S.photos[i].demo) S.photos.splice(i, 1);
    dropFilm();
    const film = S.film = { name: file.name, busy: true, cancel: false, note: 'Wczytuję film…', left: 0 };
    const back = S.cur; S.cur = -1; S.sel = null; update();
    const url = URL.createObjectURL(file), v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const seek = t => new Promise(r => { let done = false; const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', fin); r(); }; v.addEventListener('seeked', fin); v.currentTime = t; setTimeout(fin, 4000); });
    const fail = (msg, e) => { if (e) console.error(e); S.film = null; S.cur = back; toast(msg, true); update(); };
    const say = () => { const h = $('hint'), sp = h.querySelector('span[data-film]'); h.hidden = false; if (sp) sp.innerHTML = filmText(); else h.innerHTML = filmHint(); }; // sam tekst: przycisk „Przerwij” zostaje tym samym elementem
    const stop = () => { S.film = null; S.cur = back; toast('Analiza filmu przerwana.'); update(); };
    let step = 'wczytywanie';
    try {
      wakeOn();
      await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('video')); v.src = url; });
      if (!isFinite(v.duration)) { await seek(1e7); } // nagrania z przeglądarki nie mają zapisanej długości
      const dur = isFinite(v.duration) ? v.duration : v.currentTime;
      if (!(dur > 2) || !v.videoWidth) return fail('Ten film jest pusty albo za krótki.');
      try { await v.play(); v.pause(); } catch (e) { /* bez odtwarzania też da się przewijać */ }
      // ok. 900 klatek na film: krótki liczę gęsto (mało obrotów, każda klatka się liczy), długi rzadziej — obrotów jest dużo, a czas liczenia rośnie z każdą klatką
      const fo = BF.filmOpts || {}; // gęstość i rozmiar klatek można podać z zewnątrz (analiza poza tabletem ma więcej mocy)
      const fps = fo.fps || clamp(900 / dur, 10, 20), n = Math.floor(dur * fps), kw = Math.min(1, (fo.side || 720) / Math.max(v.videoWidth, v.videoHeight));
      const wc = document.createElement('canvas'); wc.width = Math.round(v.videoWidth * kw); wc.height = Math.round(v.videoHeight * kw);
      const wx = wc.getContext('2d', { willReadFrequently: true });
      film.note = poseVP || BF.poseStub ? 'Analizuję film…' : 'Wczytuję model pozy (jednorazowo ok. 23 MB)…'; say();
      step = 'model pozy';
      const P = BF.poseStub ? null : await poseV(), frames = [], t0 = performance.now(), dt = Math.max(1, Math.round(1000 / fps));
      let waited = 0;
      for (let k = 0; k < n; k++) {
        if (film.cancel) return stop();
        const hid = shown(); if (hid) { const h0 = performance.now(); film.note = 'Analiza czeka — wróć na tę kartę'; say(); await hid; waited += performance.now() - h0; if (film.cancel) return stop(); }
        step = `klatka ${k + 1} z ${n}`;
        const t = k / fps; await seek(Math.min(t, dur - 0.02));
        wx.drawImage(v, 0, 0, wc.width, wc.height);
        let lm = null;
        if (BF.poseStub) lm = BF.poseStub(t);
        else { const r = P.detectForVideo(wc, tsLast += dt); lm = r.landmarks && r.landmarks[0] ? r.landmarks[0].map(q => ({ x: q.x, y: q.y, v: q.visibility })) : null; }
        frames.push({ t, lm });
        if (k % 4 === 0) { film.note = `Analizuję film: ${Math.round(100 * k / n)}%`; film.left = k > 12 ? (performance.now() - t0 - waited) / 1000 * (n - k) / k : 0; say(); preview(wc, lm); }
      }
      tsLast += 1000; // przerwa w znacznikach: następny film to dla modelu nowe ujęcie
      step = 'obroty i pozycje';
      const res = FM.analyze(frames, { w: wc.width, h: wc.height, grip: cfg.grip, clip: cfg.style === 'clip' || cfg.style === 'tt' });
      if (!res.segs.length) return fail(res.found < 0.2 * frames.length ? 'Na filmie nie znalazłam sylwetki — w kadrze musi być cała postać z boku, w dobrym świetle.'
        : `Nie znalazłam pedałowania${res.cycles ? ` (tylko ${res.cycles} obrotów)` : ''} — potrzebuję co najmniej 3 obrotów w jednej pozycji, z całą sylwetką w kadrze, z boku.`);
      // klatki reprezentatywne w pełnej rozdzielczości
      step = 'klatki pozycji';
      film.note = 'Wybieram klatki…'; film.left = 0; say();
      const kf = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)), made = [];
      for (let g = 0; g < res.segs.length; g++) for (const key of ['bottom', 'top', 'front']) {
        if (film.cancel) return stop();
        const f = res.segs[g].rep[key]; await seek(Math.min(f.t, dur - 0.02));
        const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * kf); c.height = Math.round(v.videoHeight * kf);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        made.push(Object.assign(newPhoto(c, `${file.name} ${mmss(f.t)}`), { film: true, seg: g, rep: key, t: f.t, phase: f.phase, adj: f.adj, avg: f.avg, more: Object.assign({}, f.more, res.crank ? { crankFit: { ratio: res.crank.ratio, rms: res.crank.rms, ok: res.crank.ok } } : {}), pts: FM.bodyPts(frames[f.i].lm, c.width, c.height, res.facing) }));
      }
      S.segs = res.segs.map(sg => ({ kind: sg.kind, n: sg.n, cadence: sg.cadence, spans: sg.spans, stat: sg.stat, noise: sg.noise }));
      Object.assign(film, { busy: false, dur, fps, frames: frames.length, cycles: res.cycles, found: res.found, track: res.track });
      S.photos = S.photos.concat(made);
      // suport i okrąg korby z toru stopy na całym filmie: nie są propozycją do sprawdzenia, tylko pomiarem — o ile tor jest okręgiem
      let fitted = false;
      if (res.crank && res.crank.ok) { const m = made[0], k0 = m.w / wc.width, bb = { x: res.crank.cx * k0, y: res.crank.cy * k0, auto: true, fit: true }, q = F.pedalAt(m.pts, bb, res.crank.r * k0); if (q) { m.pts.bb = bb; m.pts.pedal = { x: q.x, y: q.y, auto: true, der: true }; fitted = true; } }
      const bike = autoBike(made[0]); syncFilm(made[0]);
      select(S.photos.indexOf(made[0]));
      const np = S.segs.length;
      toast(`Film gotowy: ${np} ${np === 1 ? 'pozycja' : np < 5 ? 'pozycje' : 'pozycji'}, ${res.cycles} obrotów. ` + (fitted ? 'Suport i skalę wyznaczyłam z toru stopy. ' : '') + (bike ? `Sprawdź ${fitted ? 'pozostałe ' : ''}punkty roweru (puste kółka) na jednej klatce — obowiązują na wszystkich.` : 'Zaznacz punkty roweru na jednej klatce — obowiązują na wszystkich.'), false, 9000);
    } catch (e) {
      // po błędzie modelu jego stan jest niepewny — następne podejście dostaje świeży
      if (poseVP && step !== 'wczytywanie') { const old = poseVP; poseVP = null; old.then(m => m.close && m.close()).catch(() => {}); }
      const why = String(e && e.message || e || '').replace(/\s+/g, ' ').slice(0, 90);
      fail(e && e.message === 'video' ? 'Tego filmu przeglądarka nie umie odtworzyć — nagraj go jako MP4 (H.264) albo WebM.'
        : `Analiza filmu się nie udała (${step}${why ? ': ' + why : ''}). Spróbuj jeszcze raz; jeśli to się powtarza, przytnij film do samej jazdy.`, e);
    } finally { wakeOff(); URL.revokeObjectURL(url); v.removeAttribute('src'); try { v.load(); } catch (e) {} }
  }
  // rower na filmie stoi: punkty roweru z jednej klatki obowiązują na wszystkich; środek pedału — pod stopą, na okręgu korby
  function syncFilm(src) {
    if (!src || !src.film) return;
    const c = src.pts.bb && src.pts.pedal ? F.dist(src.pts.bb, src.pts.pedal) : null, sure = src.pts.pedal && !src.pts.pedal.guess;
    for (const o of S.photos) if (o.film && o !== src) {
      for (const id of BIKE_FIXED) { if (src.pts[id]) o.pts[id] = Object.assign({}, src.pts[id]); else delete o.pts[id]; }
      if (o.pts.bb && c && (!o.pts.pedal || o.pts.pedal.der || o.pts.pedal.guess)) { const q = F.pedalAt(o.pts, o.pts.bb, c); if (q) o.pts.pedal = Object.assign({ x: q.x, y: q.y, auto: true, der: true }, sure ? {} : { guess: true }); }
    }
  }
  // oś czasu filmu: kąt kolana klatka po klatce, pod spodem pasy pozycji (szare — bez pedałowania albo zmiana chwytu)
  const SEGCOL = ['#5cc8ff', '#ffc233', '#3ddc84', '#c9a0ff', '#ff8a5c', '#9aa4b2'];
  function drawTrack(g) {
    const c = $('track'), f = S.film, T = f.track; if (!T) return;
    const W = c.clientWidth || 340, H = 64, r = window.devicePixelRatio || 1; c.width = Math.round(W * r); c.height = Math.round(H * r);
    const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    const X = t => t / f.dur * W, Y = k => 4 + (1 - clamp(k, 0, 140) / 140) * (H - 20);
    x.fillStyle = 'rgba(128,136,150,.18)'; x.fillRect(0, H - 10, W, 6);
    S.segs.forEach((sg, k) => { x.fillStyle = SEGCOL[k % SEGCOL.length]; for (const [a, b] of sg.spans) { x.globalAlpha = k === g ? 1 : 0.55; x.fillRect(X(a), H - 10, Math.max(1, X(b) - X(a)), 6); x.globalAlpha = k === g ? 0.16 : 0.06; x.fillRect(X(a), 0, Math.max(1, X(b) - X(a)), H - 12); } });
    x.globalAlpha = 1; x.strokeStyle = getComputedStyle(c).color; x.lineWidth = 1; x.beginPath();
    let pen = false;
    for (let i = 0; i < T.t.length; i++) { const k = T.knee[i]; if (k == null) { pen = false; continue; } if (pen) x.lineTo(X(T.t[i]), Y(k)); else x.moveTo(X(T.t[i]), Y(k)); pen = true; }
    x.stroke();
  }
  function setSegKind(kind) {
    const ph = cur(); if (!ph || !ph.film || !FM.KINDS[kind]) return;
    S.segs[ph.seg].kind = kind; reguess(ph); update();
  }
  function select(i) {
    if (S.film && S.film.busy) return;
    S.cur = clamp(i, -1, S.photos.length - 1);
    const ph = cur(); S.sel = ph ? nextTodo(ph) : null;
    fit(); update();
  }
  function removePhoto(i) {
    S.photos.splice(i, 1);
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
  const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');
  let dpr = 1;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(stage.clientWidth * dpr); cv.height = Math.round(stage.clientHeight * dpr);
    draw();
  }
  function fit() {
    const ph = cur(); if (!ph) return;
    const W = stage.clientWidth, H = stage.clientHeight, k = Math.min(W / ph.w, H / ph.h) * 0.97;
    S.view = { k, x: (W - ph.w * k) / 2, y: (H - ph.h * k) / 2 };
  }
  const toImg = (sx, sy) => ({ x: (sx - S.view.x) / S.view.k, y: (sy - S.view.y) / S.view.k });
  function zoomAt(sx, sy, factor) {
    const ph = cur(); if (!ph) return;
    const min = Math.min(stage.clientWidth / ph.w, stage.clientHeight / ph.h) * 0.5, k = clamp(S.view.k * factor, min, 12), p = toImg(sx, sy);
    S.view = { k, x: sx - p.x * k, y: sy - p.y * k }; draw();
  }

  // ── rysowanie (to samo na ekranie i w zapisywanym obrazie; u = ile pikseli zdjęcia ma jeden piksel ekranu) ──
  function paint(c, ph, M, u, idx, sel) {
    const P = ptsOf(ph), has = (...ids) => ids.every(i => P[i]);
    const colOf = id => COL[(S.col[idx] || {})[id]] || '#fff';
    const line = (a, b, color, w, dash) => {
      c.setLineDash(dash ? dash.map(d => d * u) : []); c.lineCap = 'round';
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y);
      c.strokeStyle = 'rgba(10,12,16,.55)'; c.lineWidth = (w + 2.4) * u; c.stroke();
      c.strokeStyle = color; c.lineWidth = w * u; c.stroke(); c.setLineDash([]);
    };
    const label = (p, text, color, dx, dy) => {
      c.font = `600 ${12.5 * u}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
      const w = c.measureText(text).width + 12 * u, h = 20 * u, x = p.x + (dx || 0) * u - w / 2, y = p.y + (dy || 0) * u - h / 2;
      c.fillStyle = 'rgba(14,17,22,.86)'; c.beginPath();
      if (c.roundRect) c.roundRect(x, y, w, h, 6 * u); else c.rect(x, y, w, h);
      c.fill(); c.fillStyle = color || '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x + w / 2, y + h / 2 + 0.5 * u);
    };
    // łuk przy wierzchołku v między kierunkami do a i do b (krótszą drogą) z podpisem na dwusiecznej
    const arc = (v, a, b, r, color, text) => {
      const a1 = Math.atan2(a.y - v.y, a.x - v.x); let d = Math.atan2(b.y - v.y, b.x - v.x) - a1;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      c.beginPath(); c.arc(v.x, v.y, r * u, a1, a1 + d, d < 0);
      c.strokeStyle = 'rgba(10,12,16,.55)'; c.lineWidth = 4.6 * u; c.stroke(); c.strokeStyle = color; c.lineWidth = 2.4 * u; c.stroke();
      if (text) { const m = a1 + d / 2; label({ x: v.x + Math.cos(m) * (r + 20) * u, y: v.y + Math.sin(m) * (r + 20) * u }, text, color); }
    };
    const deg = x => F.N(x) + '°';

    if (S.lines && M) {
      if (ph.kind === 'side') {
        const v = M.v;
        // rower
        if (has('rearAxle', 'frontAxle')) line(P.rearAxle, P.frontAxle, COL.bike, 1.4, [6, 6]);
        if (has('frontAxle', 'tire')) { const r = F.dist(P.frontAxle, P.tire); c.setLineDash([4 * u, 6 * u]); c.strokeStyle = COL.bike; c.lineWidth = 1.4 * u; for (const a of [P.frontAxle, P.rearAxle]) if (a) { c.beginPath(); c.arc(a.x, a.y, r, 0, 7); c.stroke(); } c.setLineDash([]); }
        if (has('bb', 'pedal')) line(P.bb, P.pedal, COL.bike, 2.6);
        if (has('saddleBack', 'saddleNose')) line(P.saddleBack, P.saddleNose, COL.bike, 2.6);
        if (has('stemBase', 'bar')) line(P.stemBase, P.bar, COL.bike, 2.6);
        if (has('bb', 'saddleBack', 'saddleNose')) { const m = { x: (P.saddleBack.x + P.saddleNose.x) / 2, y: (P.saddleBack.y + P.saddleNose.y) / 2 }; line(P.bb, m, COL.bike, 1.6, [7, 6]); if (v.saddleH != null) label({ x: (P.bb.x + m.x) / 2, y: (P.bb.y + m.y) / 2 }, F.N(v.saddleH) + ' mm', COL.bike, -34 * M.facing, 0); }
        if (has('stemBase', 'bar') && v.stemLen != null) label({ x: (P.stemBase.x + P.bar.x) / 2, y: (P.stemBase.y + P.bar.y) / 2 }, F.N(v.stemLen) + ' mm', COL.bike, 0, -18);
        // ciało
        if (has('ankle', 'heel')) line(P.ankle, P.heel, COL.body, 2); if (has('heel', 'toe')) line(P.heel, P.toe, COL.body, 2); if (has('ankle', 'toe')) line(P.ankle, P.toe, COL.body, 2);
        if (has('hip', 'knee')) line(P.hip, P.knee, COL.body, 3); if (has('knee', 'ankle')) line(P.knee, P.ankle, COL.body, 3);
        if (has('hip', 'shoulder')) line(P.hip, P.shoulder, COL.body, 3);
        if (has('shoulder', 'elbow')) line(P.shoulder, P.elbow, COL.body, 3); if (has('elbow', 'wrist')) line(P.elbow, P.wrist, COL.body, 3);
        // kąty
        if (v.kneeFlex != null) { const ext = { x: 2 * P.knee.x - P.hip.x, y: 2 * P.knee.y - P.hip.y }, e2 = { x: P.knee.x + (ext.x - P.knee.x) * 0.3, y: P.knee.y + (ext.y - P.knee.y) * 0.3 }; line(P.knee, e2, COL.body, 1.4, [5, 5]); arc(P.knee, ext, P.ankle, 30, colOf('knee'), deg(v.kneeFlex)); }
        if (v.torso != null) { const hz = { x: P.hip.x + M.f.x * 78 * u, y: P.hip.y + M.f.y * 78 * u }; line(P.hip, hz, COL.body, 1.4, [5, 5]); arc(P.hip, hz, P.shoulder, 56, colOf('torso'), deg(v.torso)); }
        if (v.hip != null && M.phase === 'top') arc(P.hip, P.shoulder, P.knee, 30, colOf('hip'), deg(v.hip));
        if (v.shoulder != null) arc(P.shoulder, P.hip, P.elbow, 30, colOf('shoulder'), deg(v.shoulder));
        if (v.elbow != null) arc(P.elbow, P.shoulder, P.wrist, 24, colOf('elbow'), deg(v.elbow));
        // pion przez oś pedału, gdy korba jest poziomo z przodu
        if (v.kops != null && M.phase === 'front') {
          const t = (P.knee.x - P.pedal.x) * M.up.x + (P.knee.y - P.pedal.y) * M.up.y, top = { x: P.pedal.x + M.up.x * t, y: P.pedal.y + M.up.y * t };
          line(P.pedal, top, colOf('kops'), 1.6, [6, 5]); line(top, P.knee, colOf('kops'), 2.4);
          label(top, (v.kops > 0 ? '+' : '') + F.N(v.kops) + ' mm', colOf('kops'), 0, -18);
        }
        // dokąd przesunąć dłonie
        const rc = S.res && S.res.recs.find(r => r.id === 'cockpit' && r.src === idx && r.move && r.move.to);
        if (rc && has(rc.move.at)) {
          const from = P[rc.move.at], t = M.back(rc.move.to), d = F.dist(t, from);
          if (d > 6 * u) {
            // to cel z zalecenia, nie punkt: strzałka od obecnego miejsca i celownik (punkty są pełnymi kółkami)
            const ux = (t.x - from.x) / d, uy = (t.y - from.y) / d, tip = { x: t.x - ux * 11 * u, y: t.y - uy * 11 * u };
            line(from, tip, COL.warn, 2, [3, 5]);
            const wing = s => ({ x: tip.x - (ux * 9 - s * uy * 5) * u, y: tip.y - (uy * 9 + s * ux * 5) * u });
            line(wing(1), tip, COL.warn, 2); line(wing(-1), tip, COL.warn, 2);
            c.setLineDash([3 * u, 3 * u]); c.beginPath(); c.arc(t.x, t.y, 9 * u, 0, 7); c.strokeStyle = 'rgba(10,12,16,.55)'; c.lineWidth = 4.4 * u; c.stroke(); c.strokeStyle = COL.warn; c.lineWidth = 2.2 * u; c.stroke(); c.setLineDash([]);
            for (const [ax, ay] of [[1, 0], [0, 1]]) line({ x: t.x - ax * 4 * u, y: t.y - ay * 4 * u }, { x: t.x + ax * 4 * u, y: t.y + ay * 4 * u }, COL.warn, 1.6);
            label(t, rc.move.at === 'elbow' ? 'cel: łokcie tutaj' : 'cel: dłonie tutaj', COL.warn, 0, -24);
            if (c === ctx) S.target = { x: t.x, y: t.y, at: rc.move.at };
          }
        }
      } else {
        const v = M.v;
        for (const [a, b] of [['lShoulder', 'rShoulder'], ['lHip', 'rHip'], ['lShoulder', 'lElbow'], ['lElbow', 'lWrist'], ['rShoulder', 'rElbow'], ['rElbow', 'rWrist'], ['lHip', 'lKnee'], ['lKnee', 'lAnkle'], ['rHip', 'rKnee'], ['rKnee', 'rAnkle']])
          if (has(a, b)) line(P[a], P[b], COL.body, 3);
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
    // punkty: pewne — pełne, z modelu i jeszcze nietknięte — puste w środku
    for (const d of defs(ph)) {
      const p = P[d.id]; if (!p) continue;
      const col = COL[d.g], r = (d.id === sel ? 8.5 : locked(ph, d) ? 4.5 : 6) * u;
      c.beginPath(); c.arc(p.x, p.y, r, 0, 7);
      c.fillStyle = p.auto ? 'rgba(14,17,22,.75)' : col; c.fill();
      c.lineWidth = (p.auto ? 2.4 : 1.8) * u; c.strokeStyle = p.auto ? col : '#fff'; c.stroke();
      if (d.id === sel) { c.beginPath(); c.arc(p.x, p.y, r + 4 * u, 0, 7); c.lineWidth = 1.6 * u; c.strokeStyle = '#fff'; c.stroke(); label(p, d.name, '#fff', 0, 26); }
    }
  }
  function draw() {
    if (S.film && S.film.busy) return; // w trakcie liczenia filmu na płótnie jest podgląd
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const ph = cur(); if (!ph) return;
    const { k, x, y } = S.view;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(ph.img, 0, 0);
    S.target = null;
    paint(ctx, ph, S.res && S.res.per[S.cur], (stage.clientWidth < 520 ? 0.8 : 1) / k, S.cur, S.sel); // na wąskim ekranie drobniejsze opisy
  }
  const loupeEl = $('loupe'), lctx = loupeEl.getContext('2d');
  function loupe(p, sx) {
    const ph = cur(); if (!ph || !p) { loupeEl.hidden = true; return; }
    const z = Math.max(S.view.k * 3, 1.5), r = 75 / z;
    lctx.fillStyle = '#000'; lctx.fillRect(0, 0, 150, 150);
    lctx.imageSmoothingEnabled = z < 4;
    lctx.drawImage(ph.img, p.x - r, p.y - r, 2 * r, 2 * r, 0, 0, 150, 150);
    lctx.strokeStyle = 'rgba(255,255,255,.9)'; lctx.lineWidth = 1;
    lctx.beginPath(); lctx.moveTo(75, 0); lctx.lineTo(75, 63); lctx.moveTo(75, 87); lctx.lineTo(75, 150); lctx.moveTo(0, 75); lctx.lineTo(63, 75); lctx.moveTo(87, 75); lctx.lineTo(150, 75); lctx.stroke();
    lctx.strokeStyle = '#ff5c5c'; lctx.beginPath(); lctx.arc(75, 75, 3, 0, 7); lctx.stroke();
    loupeEl.hidden = false; loupeEl.classList.toggle('left', sx > stage.clientWidth / 2);
  }

  // ── panel ──
  const GROUPS = [['Noga', ['kneeBottom', 'kneeTop', 'kneeBack', 'hipTop', 'kops', 'foot', 'footTop', 'ankleRange', 'axle']], ['Tułów i ręce', ['torso', 'shoulder', 'elbow']],
    ['Rower', ['saddleH', 'setback', 'tilt', 'drop', 'cockpit', 'stem', 'crank']], ['Z przodu', ['lKnee', 'rKnee', 'pelvis', 'shoulders', 'hands']]];
  const ARC = { kneeBottom: 'knee', kneeTop: 'knee', hipTop: 'hip' }; // pomiar → łuk na zdjęciu
  const REP = { bottom: 'Pedał na dole', top: 'Pedał u góry', front: 'Korba z przodu' };
  const segName = k => { const kind = S.segs[k].kind, same = S.segs.filter(x => x.kind === kind), i = same.indexOf(S.segs[k]); return FM.KINDS[kind] + (same.length > 1 ? ' ' + (i + 1) : ''); };
  const CMP = [['kneeBottom', 'Kolano na dole'], ['kneeTop', 'Kolano u góry'], ['hipTop', 'Biodro u góry'], ['foot', 'Stopa na dole'], ['footTop', 'Stopa u góry'], ['ankleRange', 'Praca kostki'], ['kops', 'Kolano nad pedałem', ' mm'], ['torso', 'Tułów'], ['shoulder', 'Bark'], ['elbow', 'Łokieć']];
  // zestawienie pozycji z filmu: pomiary każdej już ocenione według jej chwytu
  const cmpRows = () => S.segs.map((sg, k) => { const m = {}; for (const x of (S.all[k] || { metrics: [] }).metrics) if (x.value != null) m[x.id] = { value: x.value, status: x.status, range: x.range, sd: x.avg ? x.avg.sd : 0, soft: x.soft }; const rc = id => ((S.all[k] || { recs: [] }).recs || []).find(r => r.id === id), sh = rc('saddleH'), ck = rc('cockpit');
    return { name: segName(k), kind: sg.kind, n: sg.n, cadence: sg.cadence, noise: sg.noise, saddle: sh && sh.mm != null ? sh.mm : null, soft: !!(sh && sh.soft), camera: rc('camera') ? rc('camera').kind || 'noisy' : null, cockpit: ck ? ck.title : null, hold: !!(ck && ck.hold), move: ck && ck.move && ck.move.scaled ? { dx: ck.move.dx, dy: ck.move.dy } : null, m }; });
  function photoLabel(ph, i) {
    if (ph.film) return `${REP[ph.rep]} · ${mmss(ph.t)}`;
    if (ph.kind === 'front') return 'Przód';
    const M = S.res && S.res.per[i];
    return 'Bok' + (M && (M.phaseSure || ph.phase !== 'auto') ? ' · pedał ' + F.PHASES[M.phase] : '');
  }
  function renderPanel() {
    const ph = cur(), R = S.res, any = S.photos.length > 0, busy = !!(S.film && S.film.busy), g = groupOf(ph), film = g != null;
    $('empty').hidden = any || busy; $('tools').hidden = !any || busy; $('save-png').hidden = !any; $('copy').hidden = !any;
    $('photos').innerHTML = S.photos.map((p, i) => groupOf(p) !== g ? '' : `<button type="button" class="bf-photo" data-i="${i}" aria-pressed="${i === S.cur}" title="${esc(p.name)}"><img src="${p.thumb}" alt=""><span>${esc(photoLabel(p, i))}</span>${p.film ? '' : `<i data-x="${i}" title="Usuń zdjęcie" aria-label="Usuń zdjęcie">×</i>`}</button>`).join('');
    // film: pasek pozycji
    $('s-film').hidden = !S.segs.length;
    if (S.segs.length) {
      const f = S.film, loose = S.photos.some(p => !p.film);
      $('film-t').textContent = `${mmss(f.dur)} · ${f.cycles} obrotów · ${F.N(f.fps)} klatek/s`;
      $('segs').innerHTML = S.segs.map((sg, k) => `<button type="button" data-seg="${k}" aria-pressed="${k === g}" style="--c:${SEGCOL[k % SEGCOL.length]}">${esc(segName(k))}<small>${sg.n} obr. · ${F.N(sg.cadence)}/min</small></button>`).join('') + (loose ? `<button type="button" data-seg="-1" aria-pressed="${!film}">Zdjęcia</button>` : '');
      drawTrack(g);
      $('segkind-f').hidden = !film;
      if (film) { $('segkind').value = S.segs[g].kind; $('seg-t').textContent = 'Na filmie: ' + S.segs[g].spans.map(([a, b]) => `${mmss(a)}–${mmss(b)}`).join(', '); }
    }
    $('grip-f').hidden = film || !F.STYLES[cfg.style].bar; $('dyn').hidden = film;
    // które ujęcia już są (położenie korby pewne dopiero po zaznaczeniu suportu i osi pedału albo wskazane ręcznie)
    const have = { bottom: false, front: false, top: false, face: false };
    if (R) R.per.forEach((m, i) => { if (m.kind === 'skip') return; if (m.kind === 'front') have.face = true; else if (m.phaseSure || S.photos[i].phase !== 'auto') have[m.phase] = true; });
    $('cover').hidden = !any || film || !S.photos.some(p => !p.film);
    $('cover').innerHTML = [['bottom', 'bok: pedał na dole'], ['front', 'bok: korba poziomo'], ['top', 'bok: pedał u góry'], ['face', 'z przodu']].map(([k, t]) => `<span class="${have[k] ? 'on' : ''}">${have[k] ? '✓ ' : ''}${t}</span>`).join('');
    const n = R ? R.recs.length : 0;
    const np = S.photos.filter(p => !p.film).length;
    $('quick').textContent = any ? `${film ? segName(g) : `${np} ${np === 1 ? 'zdjęcie' : np > 1 && np < 5 ? 'zdjęcia' : 'zdjęć'}`} · ${n} ${n === 1 ? 'zalecenie' : n > 1 && n < 5 ? 'zalecenia' : 'zaleceń'}` : '';
    $('wheel-t').textContent = cfg.trainer ? 'Bez kół: skala zdjęcia z długości korby, poziom z krawędzi zdjęcia — trzymaj aparat poziomo.' : `Koło z oponą: ${F.N(2 * F.wheelRadius(cfg))} mm średnicy — z tego jest skala zdjęcia.`;

    // punkty bieżącego zdjęcia
    $('s-pts').hidden = !ph;
    if (ph) {
      const ds = defs(ph), mine = ds.filter(d => !locked(ph, d)), done = mine.filter(d => ph.pts[d.id]).length;
      $('pts-sum').textContent = `${done} z ${mine.length}`;
      $('kind').hidden = film; $('pts-note').hidden = film; $('film-note').hidden = !film;
      for (const b of $('kind').children) b.setAttribute('aria-pressed', b.dataset.v === ph.kind);
      const chip = d => `<button type="button" data-id="${d.id}" style="--c:${COL[d.g]}" class="${locked(ph, d) ? 'lock' : !ph.pts[d.id] ? 'todo' : ph.pts[d.id].auto ? 'auto' : ''}" aria-pressed="${d.id === S.sel}" title="${esc(d.hint || '')}">${esc(d.name)}</button>`;
      const body = ds.filter(d => d.g === 'body'), bike = ds.filter(d => d.g === 'bike');
      $('chips').innerHTML = `<b>Ciało — ${film ? 'z całego filmu' : 'z modelu, popraw'}</b>${body.map(chip).join('')}` + (bike.length ? `<b>Rower — ${bike.some(d => ph.pts[d.id] && ph.pts[d.id].auto) ? 'propozycje, popraw' : 'zaznacz'}</b>${bike.map(chip).join('')}` : '');
      $('phase-f').hidden = ph.kind !== 'side' || film; $('phase').value = ph.phase;
      const M = R && R.per[S.cur];
      $('phase').options[0].textContent = 'rozpoznaj sama' + (ph.kind === 'side' && M && M.v.crankDeg != null ? ` — ${F.PHASES[M.phaseAuto]}, godz. ${F.clock(M.v.crankDeg)}` : '');
      $('redetect').hidden = !!ph.demo || film;
      $('copybike').hidden = !(ph.kind === 'side' && donor(ph));
    }

    // zalecenia
    $('s-recs').hidden = !any; $('recs-h').hidden = film; $('recs-n').hidden = !film;
    // Film: zalecenia jednej pozycji to tylko rachunek — zwinięte, bo decyzję dla roweru podaje „Wynik z filmu”. Zdjęcia: zwykła lista.
    const rd = $('recs-d'); if (rd.classList.contains('bf-flat') === film) { rd.classList.toggle('bf-flat', !film); rd.open = !film; }
    if (film) $('recs-s').textContent = `Wyliczenia dla pozycji „${segName(g)}”`;
    if (R) {
      $('recs').innerHTML = R.recs.map(r => `<li class="${r.level}"><small>${esc(r.group)}</small><strong>${esc(r.title)}</strong><p>${esc(r.text)}</p>${r.actions ? `<div class="bf-acts">${r.actions.map(a => `<button type="button" class="bf-btn" data-set="${esc(JSON.stringify(a.set))}">${esc(a.label)}</button>`).join('')}</div>` : ''}</li>`).join('') ||
        (R.allOk ? `<li class="ok"><strong>Pozycja mieści się w zakresach dla ${esc(R.style.short)}</strong><p>Nie ma czego poprawiać na podstawie ${film ? 'tego filmu' : 'tych zdjęć'}. Jeśli coś mimo to boli albo drętwieje, zmierz jeszcze raz na zdjęciu z jazdy.</p></li>` : '');
      $('todo').innerHTML = R.todo.map(t => `<li>${esc(t)}</li>`).join('');
      // pomiary
      const by = {}; R.metrics.forEach(m => { by[m.id] = m; });
      let html = '', shown = 0, okN = 0;
      for (const [name, ids] of GROUPS) {
        const rows = ids.map(id => by[id]).filter(m => m && m.value != null);
        if (!rows.length) continue;
        html += `<tr><th colspan="2">${name}</th></tr>`;
        for (const m of rows) {
          shown++; if (m.status === 'ok') okN++;
          let bar = '';
          if (m.range && m.range[0] != null && m.range[1] != null) {
            const w = m.range[1] - m.range[0], lo = m.range[0] - w, pos = clamp((m.value - lo) / (3 * w), 0, 1) * 100;
            bar = `<div class="bf-bar"><i style="left:33.3%;right:33.3%"></i><b style="left:${pos.toFixed(1)}%"></b></div>`;
          }
          html += `<tr class="${m.soft && m.status !== 'ok' ? 'info' : m.status}"${m.src != null && S.photos.length > 1 ? ` data-src="${m.src}" title="Pokaż zdjęcie, z którego to pochodzi"` : ''}><td>${esc(m.label)}${m.note ? `<small>${esc(m.note)}</small>` : ''}${m.avg ? `<small>średnia z ${m.avg.n} obrotów · ±${F.N(m.avg.sd, 1)}${esc(m.unit)}</small>` : ''}${bar}</td>` +
            `<td><span class="v"${m.est ? ' title="Oszacowane z innego położenia korby"' : m.approx ? ' title="Przybliżone: z punktów roweru ustawionych automatycznie — sprawdź je na zdjęciu"' : ''}>${m.est || m.approx ? '~' : ''}${esc(m.text)}</span>${m.target ? `<small>${esc(m.target)}${m.ev ? `<em class="${m.ev}" title="${m.ev === 'b' ? 'Zakres potwierdzony w badaniach' : 'Umowne widełki fitterów — bez potwierdzenia w badaniach'}">${m.ev === 'b' ? 'badania' : 'praktyka'}</em>` : ''}</small>` : ''}</td></tr>`;
        }
      }
      $('met').innerHTML = html; $('s-met').hidden = !shown;
      const ranged = R.metrics.filter(m => m.value != null && m.range).length;
      $('met-sum').textContent = ranged ? `${okN} z ${ranged} w zakresie` : '';
    }

    // film: wnioski i zestawienie pozycji
    $('s-cmp').hidden = !S.segs.length;
    if (S.segs.length) {
      const rows = cmpRows(), cell = (r, id, unit) => { const m = r.m[id]; return m ? `<td class="${m.range ? (m.soft && m.status !== 'ok' ? 'info' : m.status) : ''}">${F.N(m.value)}${unit || '°'}</td>` : '<td>—</td>'; };
      const vd = FM.verdict(rows), chg = vd.filter(x => (x.key === 'saddle' || x.key === 'fore' || x.key === 'bar' || x.key === 'pads') && x.level !== 'ok' && !/zostaw/.test(x.text)).length;
      $('verdict').innerHTML = vd.map(x => `<li class="${x.level}"><b>${esc(x.label)}</b><strong>${esc(x.text)}</strong>${x.why ? `<small>${esc(x.why)}</small>` : ''}</li>`).join('');
      $('vd-sum').textContent = `${rows.length} ${rows.length === 1 ? 'pozycja' : rows.length < 5 ? 'pozycje' : 'pozycji'} · ${chg ? (chg === 1 ? '1 zmiana' : chg + ' zmiany') : 'bez zmian'}`;
      $('sum').innerHTML = FM.summary(rows).map(x => `<li class="${x.level}">${esc(x.text)}</li>`).join('');
      $('cmp').innerHTML = `<tr><th></th>${rows.map((r, k) => `<th data-seg="${k}" class="${k === g ? 'on' : ''}">${esc(r.name)}</th>`).join('')}</tr>` +
        CMP.map(([id, name, unit]) => `<tr><td>${name}</td>${rows.map(r => cell(r, id, unit)).join('')}</tr>`).join('') +
        `<tr><td>Kadencja</td>${rows.map(r => `<td>${F.N(r.cadence)}</td>`).join('')}</tr><tr><td>Obroty</td>${rows.map(r => `<td>${r.n}</td>`).join('')}</tr>`;
    }

    // podpowiedź nad zdjęciem
    const hint = $('hint');
    if (busy) { hint.hidden = false; hint.innerHTML = filmHint(); }
    else if (!ph) hint.hidden = true;
    else {
      const d = S.sel && defOf(ph, S.sel), ds = defs(ph), left = ds.filter(x => !ph.pts[x.id]).length;
      hint.hidden = false;
      const M = R && R.per[S.cur], pic = d && ph.kind === 'side' && d.g === 'bike' ? bikeSvg(d.id, M && M.facing < 0) : '';
      const btn = (act, text, title) => `<button type="button" data-act="${act}" title="${esc(title)}">${text}</button>`;
      if (ph.busy) hint.innerHTML = 'Szukam sylwetki…';
      else if (d && !ph.pts[d.id]) hint.innerHTML = `${pic}<span>Kliknij na zdjęciu: <b>${esc(d.name)}</b>${d.hint ? ` <small>— ${esc(d.hint)}</small>` : ''} <small>(zostało ${left})</small></span>${btn('skip', 'Pomiń', 'Nie zaznaczaj tego punktu (np. gdy go nie widać) — przejdź do następnego')}`;
      else if (d) hint.innerHTML = `${pic}<span><b>${esc(d.name)}</b>${d.hint ? ` <small>— ${esc(d.hint)}</small>` : ''} <small>· przeciągnij, żeby poprawić</small></span>${ph.pts[d.id].auto ? btn('ok', 'Dobrze', 'Punkt leży na miejscu — zatwierdź i pokaż następny do sprawdzenia') : ''}${btn('del', 'Usuń punkt', 'Zdejmij ten punkt ze zdjęcia (Delete)')}`;
      else if (ds.some(x => ph.pts[x.id] && ph.pts[x.id].auto)) hint.innerHTML = `<span>Puste kółka to moje propozycje — przeciągnij te, które nie trafiły. ${film ? 'Rower sprawdzasz na jednej klatce — obowiązuje na wszystkich.' : 'Dotknij punktu, żeby zobaczyć, co oznacza.'}</span>${btn('okall', 'Wszystkie dobrze', 'Wszystkie punkty leżą na miejscu — zatwierdź je naraz')}`;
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
  const donor = ph => !ph.film && S.photos.find(o => o !== ph && !o.film && o.kind === 'side' && o.w === ph.w && o.h === ph.h && fixedIds().some(id => o.pts[id] && !o.pts[id].auto && (!ph.pts[id] || ph.pts[id].auto)));
  // punkty stałe roweru z d na o (tam, gdzie o ma puste miejsce albo tylko propozycję); środek pedału — pod stopą, na okręgu korby
  function copyBike(d, o, auto) {
    let n = 0;
    for (const id of fixedIds()) {
      const a = d.pts[id], b = o.pts[id];
      if (!a || a.auto || (b && (!b.auto || (b.x === a.x && b.y === a.y && !b.guess)))) continue;
      o.pts[id] = Object.assign({ x: a.x, y: a.y }, auto ? { auto: true } : {}); delete o.skip[id]; n++;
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
      if (d.kind !== 'side' || d.busy || d.film || !fixedIds().every(id => d.pts[id] && !d.pts[id].auto)) continue;
      for (const o of S.photos) if (o !== d && o.kind === 'side' && !o.busy && !o.film && o.w === d.w && o.h === d.h) n += copyBike(d, o, true);
    }
    if (n) toast('Punkty roweru przeniosłam na pozostałe zdjęcia z boku — sprawdź tam środek pedału.');
    return n;
  }

  let raf = 0;
  function update(light) {
    const c0 = cur(), g = groupOf(c0);
    if (c0 && c0.film) syncFilm(c0);
    const run = (grp, conf) => {
      const R = F.analyze(S.photos.map(p => groupOf(p) === grp ? { kind: p.kind, pts: ptsOf(p), phase: p.phase, adj: p.adj, avg: p.avg, more: p.more } : { kind: 'skip' }), conf);
      if (grp != null) { R.recs = R.recs.filter(r => r.id !== 'style'); R.todo = []; } // chwyt pozycji wybiera się na pasku pozycji; ujęć nie trzeba dokładać
      return R;
    };
    S.res = run(g, cfgOf(c0));
    S.all = S.segs.map((sg, k) => k === g ? S.res : run(k, Object.assign({}, cfg, segCfg(sg))));
    S.col = S.photos.map(() => ({}));
    for (const m of S.res.metrics) if (m.src != null && !m.est && m.value != null && m.range) S.col[m.src][ARC[m.id] || m.id] = m.soft ? 'info' : m.status;
    if (light) { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { renderPanel(); draw(); }); }
    else { renderPanel(); draw(); }
  }

  // ── mysz, dotyk, klawiatura ──
  const ptrs = new Map();
  let drag = null, pinch = null;
  const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function hit(s, tol) {
    const ph = cur(); if (!ph) return null;
    let best = null, bd = tol;
    for (const d of defs(ph)) { const p = ph.pts[d.id]; if (!p || locked(ph, d)) continue; const dd = Math.hypot(p.x * S.view.k + S.view.x - s.x, p.y * S.view.k + S.view.y - s.y) - (d.id === S.sel ? 3 : 0); if (dd < bd) { bd = dd; best = d.id; } }
    return best;
  }
  cv.addEventListener('pointerdown', e => {
    const ph = cur(); if (!ph || ph.busy) return;
    cv.setPointerCapture(e.pointerId);
    const s = at(e); ptrs.set(e.pointerId, s);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: S.view.k }; drag = null; loupe(null); return; }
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
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch.k * d / pinch.d / S.view.k); return;
    }
    if (!drag) { // sama mysz nad zdjęciem: lupa, gdy czeka punkt do postawienia
      if (e.pointerType === 'mouse' && S.sel && !ph.pts[S.sel]) loupe(toImg(s.x, s.y), s.x); else if (!loupeEl.hidden) loupe(null);
      return;
    }
    if (!drag.moved && Math.hypot(s.x - drag.sx, s.y - drag.sy) < (e.pointerType === 'mouse' ? 3 : 7)) return;
    drag.moved = true;
    if (drag.target) return;
    if (drag.id) {
      if (!drag.saved) { mark(ph, drag.id); drag.saved = true; }
      S.sel = drag.id; cv.classList.add('drag');
      const q = toImg(s.x, s.y), p = { x: clamp(q.x + drag.ox, 0, ph.w), y: clamp(q.y + drag.oy, 0, ph.h) };
      ph.pts[drag.id] = p; loupe(p, s.x); update(true);
    } else { S.view.x = drag.vx + s.x - drag.sx; S.view.y = drag.vy + s.y - drag.sy; draw(); }
  });
  const up = e => {
    const ph = cur(), s = at(e), d = drag;
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    drag = null; cv.classList.remove('drag'); loupe(null);
    if (!ph || !d || e.type === 'pointercancel') return;
    if (d.target && (d.moved || !(S.sel && !ph.pts[S.sel]))) { // próba złapania celu z zalecenia
      toast(`To nie punkt, tylko cel z zalecenia: tu powinny trafić ${S.target && S.target.at === 'elbow' ? 'łokcie' : 'dłonie'} po zmianie kierownicy. Przesunie się sam, gdy poprawisz punkty albo zmienisz styl.`, false, false);
      return;
    }
    if (!d.moved) {
      // klik: punkt czekający na postawienie ma pierwszeństwo (oś pedału leży tuż przy stopie), potem wybór punktu, potem powrót do kolejki
      if (S.sel && !ph.pts[S.sel]) { const q = toImg(s.x, s.y); if (q.x >= 0 && q.y >= 0 && q.x <= ph.w && q.y <= ph.h) { mark(ph, S.sel); ph.pts[S.sel] = q; S.sel = nextTodo(ph); reguess(ph); } }
      else S.sel = d.id && d.id !== S.sel ? d.id : nextTodo(ph);
    } else if (d.id && ph.pts[d.id]) { delete ph.pts[d.id].auto; delete ph.pts[d.id].guess; delete ph.pts[d.id].der; delete ph.pts[d.id].fit; S.sel = nextTodo(ph) || d.id; reguess(ph); }
    shareBike(); update();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!drag) loupe(null); });
  cv.addEventListener('wheel', e => { e.preventDefault(); const s = at(e); zoomAt(s.x, s.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
  document.addEventListener('keydown', e => {
    const ph = cur(); if (!ph || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const p = S.sel && ph.pts[S.sel], step = e.shiftKey ? 5 : 1;
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (mv && p) { e.preventDefault(); mark(ph, S.sel, true); ph.pts[S.sel] = { x: clamp(p.x + mv[0] * step, 0, ph.w), y: clamp(p.y + mv[1] * step, 0, ph.h) }; update(true); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && p) { e.preventDefault(); removePoint(); }
    else if (e.key === 'Escape') { S.sel = null; update(); }
  });

  // ── zapis: obraz z liniami, raport tekstem ──
  function savePng() {
    const ph = cur(); if (!ph) return;
    const c = document.createElement('canvas'); c.width = ph.w; c.height = ph.h;
    const x = c.getContext('2d'); x.drawImage(ph.img, 0, 0);
    paint(x, ph, S.res.per[S.cur], Math.max(ph.w, ph.h) / 1100, S.cur, null);
    c.toBlob(b => {
      const a = document.createElement('a'), url = URL.createObjectURL(b);
      a.href = url; a.download = `bikefit-${ph.kind === 'front' ? 'przod' : 'bok'}-${S.cur + 1}.png`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  }
  function report() {
    if (groupOf(cur()) != null) {
      const rows = cmpRows(), out = [`Bike fit z filmu — ${mmss(S.film.dur)}, ${S.film.cycles} obrotów`, '', 'Wynik:'];
      FM.verdict(rows).forEach(x => out.push(`- ${x.label}: ${x.text}${x.why ? ` (${x.why})` : ''}`)); out.push('', 'Uzasadnienie:');
      FM.summary(rows).forEach(x => out.push('- ' + x.text));
      S.segs.forEach((sg, k) => {
        const R = S.all[k]; out.push('', `${rows[k].name} (${sg.n} obrotów, ${F.N(sg.cadence)} obr./min) — ${R.style.name}`);
        R.recs.forEach((r, i) => out.push(`${i + 1}. [${r.group}] ${r.title}`, `   ${r.text}`));
        for (const m of R.metrics) if (m.value != null) out.push(`- ${m.label}: ${m.est || m.approx ? '~' : ''}${m.text}${m.avg ? ` ±${F.N(m.avg.sd, 1)}` : ''}${m.target ? ` (${m.target})` : ''}`);
      });
      return out.join('\n');
    }
    const R = S.res, out = [`Bike fit — ${R.style.name}`, ''];
    if (R.recs.length) { out.push('Co zmienić:'); R.recs.forEach((r, i) => out.push(`${i + 1}. [${r.group}] ${r.title}`, `   ${r.text}`)); out.push(''); }
    else if (R.allOk) out.push(`Pozycja mieści się w zakresach dla ${R.style.short}.`, '');
    out.push('Pomiary:');
    for (const m of R.metrics) if (m.value != null) out.push(`- ${m.label}: ${m.est || m.approx ? '~' : ''}${m.text}${m.target ? ` (${m.target})` : ''}`);
    return out.join('\n');
  }

  // ── ustawienia ──
  const saveCfg = () => { write('cfg', cfg); S.photos.forEach(reguess); update(); };
  $('style').innerHTML = Object.entries(F.STYLES).map(([k, s]) => `<option value="${k}">${esc(s.name)}</option>`).join('');
  $('bsd').innerHTML = Object.entries(F.WHEELS).sort((a, b) => b[0] - a[0]).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
  $('style').value = F.STYLES[cfg.style] ? cfg.style : (cfg.style = F.DEFAULTS.style);
  $('bsd').value = String(cfg.bsd); $('tire').value = cfg.tire; $('crank').value = cfg.crank; $('inseam').value = cfg.inseam || '';
  const setDyn = () => { for (const b of $('dyn').children) b.setAttribute('aria-pressed', (b.dataset.v === '1') === !!cfg.dynamic); };
  setDyn();
  const setMount = () => { for (const b of $('mount').children) b.setAttribute('aria-pressed', (b.dataset.v === '1') === !!cfg.trainer); $('wheel-f').hidden = !!cfg.trainer; };
  setMount();
  $('grip').innerHTML = Object.entries(F.GRIPS).map(([k, g]) => `<option value="${k}">${esc(g.name)}</option>`).join('');
  if (!F.GRIPS[cfg.grip]) cfg.grip = F.DEFAULTS.grip;
  const setGrip = () => { const on = !!F.STYLES[cfg.style].bar; $('grip').value = on ? cfg.grip : 'hoods'; }; // chwyt ma sens tylko na kierownicy szosowej
  setGrip();
  $('style').addEventListener('change', e => { cfg.style = e.target.value; setGrip(); saveCfg(); });
  $('grip').addEventListener('change', e => { cfg.grip = e.target.value; saveCfg(); });
  $('bsd').addEventListener('change', e => { cfg.bsd = +e.target.value; saveCfg(); });
  const num = (id, key, lo, hi, opt) => $(id).addEventListener('input', e => { const v = parseFloat(String(e.target.value).replace(',', '.')); if (v >= lo && v <= hi) cfg[key] = v; else if (opt && !e.target.value) cfg[key] = null; else return; saveCfg(); });
  num('tire', 'tire', 18, 80); num('crank', 'crank', 140, 185); num('inseam', 'inseam', 60, 105, true);
  $('mount').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || (b.dataset.v === '1') === !!cfg.trainer) return;
    cfg.trainer = b.dataset.v === '1'; setMount(); write('cfg', cfg);
    for (const ph of S.photos) { if (!ph.busy) autoBike(ph); reguess(ph); }
    const ph = cur(); if (ph && S.sel && !defOf(ph, S.sel)) S.sel = nextTodo(ph);
    update();
  });
  $('dyn').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cfg.dynamic = b.dataset.v === '1'; setDyn(); saveCfg(); });

  // ── przyciski ──
  for (const id of ['files', 'files2']) $(id).addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
  $('demo').addEventListener('click', () => addDemo());
  $('photos').addEventListener('click', e => {
    const x = e.target.closest('[data-x]'); if (x) { e.stopPropagation(); removePhoto(+x.dataset.x); return; }
    const b = e.target.closest('[data-i]'); if (b) select(+b.dataset.i);
  });
  $('kind').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setKind(b.dataset.v); });
  $('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.classList.contains('lock')) { toast('Na klatkach z filmu punkty ciała są policzone z całego nagrania — nie da się ich przesuwać na jednej klatce.'); return; } S.sel = S.sel === b.dataset.id ? null : b.dataset.id; const ph = cur(); if (ph && S.sel) delete ph.skip[S.sel]; update(); });
  $('hint').addEventListener('click', e => {
    const b = e.target.closest('button'), ph = cur();
    if (b && b.dataset.act === 'cancel') { if (S.film) S.film.cancel = true; return; }
    if (!b || !ph) return;
    if (b.dataset.act === 'skip') skipPoint();
    else if (b.dataset.act === 'okall') { // jedno cofnięcie przywraca wszystkie
      const group = [];
      for (const d of defs(ph)) { const q = ph.pts[d.id]; if (q && q.auto) { group.push({ id: d.id, prev: Object.assign({}, q) }); delete q.auto; delete q.guess; if (!ph.film) delete q.der; } }
      if (group.length) hist.push({ ph, group });
      shareBike(); update();
    }
    else if (b.dataset.act === 'ok' && ph.pts[S.sel]) { // zatwierdzenie propozycji i przejście do następnej
      mark(ph, S.sel); delete ph.pts[S.sel].auto; delete ph.pts[S.sel].guess; if (!ph.film) delete ph.pts[S.sel].der;
      const ds = defs(ph), i = ds.findIndex(d => d.id === S.sel), nx = ds.slice(i + 1).concat(ds.slice(0, i)).find(d => ph.pts[d.id] && ph.pts[d.id].auto);
      S.sel = nx ? nx.id : nextTodo(ph); shareBike(); update();
    } else removePoint();
  });
  $('recs').addEventListener('click', e => { // zalecenie z gotową zmianą ustawień (np. styl rozpoznany z pozycji)
    const b = e.target.closest('button[data-set]'); if (!b) return;
    Object.assign(cfg, JSON.parse(b.dataset.set)); $('style').value = cfg.style; setGrip(); saveCfg();
    toast(`Ustawione: ${F.STYLES[cfg.style].name}${F.STYLES[cfg.style].bar && cfg.grip !== 'hoods' ? ', ' + F.GRIPS[cfg.grip].name.toLowerCase() : ''}.`);
  });
  $('segkind').innerHTML = Object.entries(FM ? FM.KINDS : {}).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
  $('segkind').addEventListener('change', e => setSegKind(e.target.value));
  const pickSeg = e => { const b = e.target.closest('[data-seg]'); if (!b) return; const k = +b.dataset.seg, i = S.photos.findIndex(p => k < 0 ? !p.film : p.film && p.seg === k); if (i >= 0 && groupOf(S.photos[i]) !== groupOf(cur())) select(i); };
  $('segs').addEventListener('click', pickSeg); $('cmp').addEventListener('click', pickSeg);
  $('film-del').addEventListener('click', () => { dropFilm(); select(S.cur); toast('Film usunięty.'); });
  $('undo').addEventListener('click', undo);
  $('phase').addEventListener('change', e => { const ph = cur(); if (ph) { ph.phase = e.target.value; reguess(ph); update(); } });
  $('redetect').addEventListener('click', () => { const ph = cur(); if (!ph || ph.busy) return; for (const d of defs(ph)) if (d.g === 'body' || (ph.pts[d.id] && ph.pts[d.id].auto)) { delete ph.pts[d.id]; delete ph.skip[d.id]; } runPose(ph, false); });
  $('copybike').addEventListener('click', () => {
    const ph = cur(), o = ph && donor(ph); if (!o) return;
    copyBike(o, ph, false); reguess(ph);
    S.sel = nextTodo(ph); update(); toast('Punkty roweru przeniesione — sprawdź, czy leżą na miejscu, zwłaszcza środek pedału.');
  });
  $('met').addEventListener('click', e => { const r = e.target.closest('tr[data-src]'); if (r && +r.dataset.src !== S.cur) select(+r.dataset.src); });
  $('z-in').addEventListener('click', () => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, 1.4));
  $('z-out').addEventListener('click', () => zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, 1 / 1.4));
  $('z-fit').addEventListener('click', () => { fit(); draw(); });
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

  new ResizeObserver(() => { const had = cur(); resize(); if (had && !drag) { fit(); draw(); } }).observe(stage);
  const BF = window.BF = { S, cfg, update, select, addFiles, addDemo, addFilm, undo, hist, autoBike, poseStub: null, filmOpts: null }; // do testów w przeglądarce
  resize(); update();
})();
