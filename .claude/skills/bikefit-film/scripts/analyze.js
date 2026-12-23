#!/usr/bin/env node
// Analiza filmu do bike fittingu bez przeglądarki: punkty ciała liczy pose.py (MediaPipe Pose, ten sam model co strona /fit/),
// obroty korby, pozycje, kąty i wnioski — ten sam silnik co strona (geom.js, motion.js).
//
//   node analyze.js <film> [--out KATALOG] [--style endurance|race] [--clipon] [--crank MM] [--history PLIK] [--bb X,Y|off]
//                   [--calib PUNKTY.json] [--landmarks KATALOG/landmarks.json] [--shoe off] [--model auto|full|heavy] [--limbs off]
//
// --limbs off: ręka, kolano, kostka i biodro tylko z MediaPipe, bez drugiego modelu (RTMPose, limbs.py) — łokieć i kolano liczą się wtedy z długości odcinków.
// --calib: punkty poprawione przez użytkownika w edytorze (editor.py, „Kopiuj punkty”) kalibrują cały film. Suport i promień
// korby — z okręgu przez osie pedału z trzech klatek; kostka, pięta i palce — położone względem osi pedału tak, jak je wskazał,
// w każdej klatce (przesunięcie zależy od kąta korby, między klatkami interpolowane); kolano — o poprawkę z klatek, na których
// je przesunął. Potem cały film liczy się od nowa: średnie z obrotów, kolano nad osią pedału, praca kostki.
// --landmarks: punkty ciała z poprzedniego przebiegu (bez ponownego MediaPipe).
// --shoe off: kostka, pięta i palce z modelu pozy zamiast z buta śledzonego szablonem (shoe.py); --model heavy: duży model pozy (pobierany do pamięci podręcznej) i kolano z długości uda i podudzia — do prób; domyślnie model dołączony, zgodny ze stroną i wcześniejszymi filmami.
//
// Suport: domyślnie środek tarczy (albo osłony tarczy) z tła filmu — tor stopy bywa przesunięty o kilka cm do tyłu.
// --bb X,Y podaje go ręcznie w pikselach klatek kontrolnych, --bb off zostawia środek toru stopy.
//
// Wynik: <out>/result.json (liczby), <out>/klatki/*.png (klatki kontrolne z sylwetką), <out>/landmarks.json (punkty ciała).
// Film i te pliki zostają w katalogu roboczym — do historii trafiają tylko liczby (history.js add).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const H = require('./history.js');

const SKILL = path.resolve(__dirname, '..'), ENG = [path.join(SKILL, 'engine'), path.resolve(SKILL, '../../../fit/js')].find(d => fs.existsSync(path.join(d, 'geom.js')));
if (!ENG) { console.error('Brak silnika (engine/ w skillu albo fit/js/ w repozytorium).'); process.exit(1); }
const F = require(path.join(ENG, 'geom.js')), FM = require(path.join(ENG, 'motion.js'));

const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === '--clipon') opt.clipon = true; else if (a.startsWith('--')) opt[a.slice(2)] = args[++i]; else pos.push(a); }
if (!pos[0]) { console.error('Użycie: node analyze.js <film> [--out KATALOG] [--style endurance|race] [--clipon] [--crank MM] [--history PLIK]'); process.exit(2); }
const film = path.resolve(pos[0]);
if (!opt.landmarks && !fs.existsSync(film)) { console.error('Nie ma pliku: ' + film); process.exit(2); }
const out = path.resolve(opt.out || path.join(os.tmpdir(), 'bikefit-' + path.basename(film).replace(/\.[^.]+$/, '')));
fs.mkdirSync(path.join(out, 'klatki'), { recursive: true });
const hist = H.read(opt.history), profile = hist.data.profile || {};
const style = opt.style || profile.style || 'endurance';
// lemondka (--clipon): pozycja na podłokietnikach liczona zakresami tri, pozostałe pozycje — stylem roweru z profilu
const cfg = Object.assign({}, F.DEFAULTS, { style, trainer: true, crank: +opt.crank || profile.crank || 172.5 });

// ── 1. punkty ciała ──
const py = (a, quiet) => {
  const r = spawnSync('python3', [path.join(__dirname, 'pose.py'), ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const lines = (r.stderr || '').split('\n');
  if (!quiet) for (const l of lines) if (/^(Punkty|Instaluję)/.test(l)) console.error(l);
  if (r.status !== 0) { console.error(lines.filter(l => l && !/^(INFO|WARNING|W0000|I0000)/.test(l)).slice(-8).join('\n') || 'pose.py nie zadziałał (jest python3?)'); process.exit(1); }
};
const lmFile = opt.landmarks || path.join(out, 'landmarks.json');
if (!opt.landmarks) py(['track', film, lmFile, '--control', path.join(out, 'klatki', 'suport.png')].concat(opt.fps ? ['--fps', opt.fps] : [], opt.shoe ? ['--shoe', opt.shoe] : [], opt.model ? ['--model', opt.model] : [], opt.limbs ? ['--limbs', opt.limbs] : []));
const L =JSON.parse(fs.readFileSync(lmFile, 'utf8')), w = L.op.w, h = L.op.h, V = L.video || { w: +opt.vw, h: +opt.vh, fps: 0, dur: 0, file: path.basename(film) };
// but śledzony szablonem (pose.py + shoe.py): kostka, pięta i palce są już w punktach ciała; --shoe off przywraca punkty modelu pozy
if (opt.shoe === 'off' && L.mp) { L.frames.forEach((f, i) => { if (f.lm && L.mp.pts[i]) L.mp.idx.forEach((j, n) => { f.lm[j] = L.mp.pts[i][n]; }); }); L.shoe = { used: false, why: 'wyłączone (--shoe off)' }; L.kneeIK = null; }
const SH = L.shoe && L.shoe.used ? L.shoe : null;
// ręka, kolano, kostka i biodro z drugiego modelu (limbs.py) są już w punktach ciała; --limbs off przywraca punkty MediaPipe
if (opt.limbs === 'off' && L.limbs && L.limbs.used) { L.frames.forEach((f, i) => { if (f.lm && L.limbs.mp.pts[i]) L.limbs.mp.idx.forEach((j, n) => { f.lm[j] = L.limbs.mp.pts[i][n]; }); }); L.limbs = { used: false, why: 'wyłączone (--limbs off)' }; }
const LB = L.limbs && L.limbs.used ? L.limbs : null;
const frames = L.frames.map(f => ({ t: f.t, n: f.n, lm: f.lm && f.lm.map(q => ({ x: q[0], y: q[1], v: q[2] })) }));

// ── 2. obroty, pozycje, klatki reprezentatywne (motion.js) i pomiary każdej pozycji (geom.js) — tak samo jak app.js na stronie ──
const aOpts = { w, h, grip: cfg.grip, clip: !!opt.clipon || cfg.style === 'tt' };
let resOpts = aOpts, res = FM.analyze(frames, aOpts);
// ── 1b. kalibracja punktami użytkownika ──
let calib = null;
if (opt.calib && res.facing != null) {
  const C = JSON.parse(fs.readFileSync(opt.calib, 'utf8')), CF = C.frames || [C];
  const kf_ = Math.min(1, 1280 / Math.max(V.w, V.h)), cw_ = Math.round(V.w * kf_), ch_ = Math.round(V.h * kf_);
  calib = calibrate(frames, CF, res.facing, cw_, ch_, res.segs.flatMap(sg => sg.spans));
  if (calib) { calib.bb = { x: calib.BB.x * w / cw_, y: calib.BB.y * h / ch_, src: 'punkty' }; res = FM.analyze(frames, resOpts = Object.assign({}, aOpts, { bb: calib.bb })); }
}
// suport z tarczy na tle filmu (albo podany ręcznie) — drugi przebieg z poprawionym środkiem okręgu korby
let bbNote = null;
if (res.crank && opt.bb !== 'off' && !calib) {
  let bb = null;
  const kc = Math.min(1, 1280 / Math.max(V.w, V.h)) * V.w / w; // piksele klatek kontrolnych na piksel analizy
  if (opt.bb) {
    const m = String(opt.bb).match(/^\s*([\d.]+)\s*[,;x ]\s*([\d.]+)\s*$/);
    if (!m) { console.error('--bb: podaj X,Y w pikselach klatek kontrolnych (np. --bb 464,378) albo off'); process.exit(2); }
    bb = { x: +m[1] / kc, y: +m[2] / kc, src: 'manual' };
  } else if (SH) bb = { x: SH.bb.x, y: SH.bb.y, r: SH.r, src: 'but' }; // środek okręgu, po którym krąży oś pedału w bucie.
  // Leży ok. 2,5 cm niżej niż środek osłony tarczy — to perspektywa, nie błąd: pedał i stopa są bliżej aparatu niż osłona,
  // więc na obrazie są trochę powiększone i odsunięte od środka kadru (sprawdzone na filmie 5 i na zdjęciach z 21.12.2026:
  // osie pedału wskazane przez użytkownika krążą wokół tego samego, niższego punktu). Dla stopy i kostki właściwy jest ten.
  else if (LB && LB.crank && LB.crank.rms <= 0.1) { // but się nie dał śledzić: ten sam okrąg z osi pedału pod butem według drugiego modelu, poziomo z tarczy
    const q = LB.crank, tx = L.ring && L.ring.ok && Math.abs(L.ring.x - q.x) < 0.35 * q.r ? L.ring.x : null; bb = { x: tx == null ? q.x : tx, y: q.y, r: q.r, src: 'stopa', ring: tx != null }; }
  else if (L.ring) { if (L.ring.ok) bb = { x: L.ring.x, y: L.ring.y, src: 'tarcza' }; else bbNote = 'tarczy nie znaleziono'; } // tarcza na tle — policzona razem z punktami ciała
  else if (!opt.landmarks) { // punkty ciała ze starszej wersji pose.py
    const f = path.join(out, 'bb.json');
    py(['bb', film, res.crank.cx, res.crank.cy, res.crank.r, w, h, f, path.join(out, 'klatki', 'suport.png')].map(String), true);
    try { const B = JSON.parse(fs.readFileSync(f, 'utf8')); if (B.ok) bb = { x: B.x, y: B.y, src: 'tarcza' }; else bbNote = 'tarczy nie znaleziono'; } catch (e) { bbNote = 'wykrywanie tarczy nie zadziałało'; }
  }
  if (bb) res = FM.analyze(frames, resOpts = Object.assign({}, aOpts, { bb }));
}
// łokieć z długości ramienia i przedramienia (od 21.12.2026): odcinki mają stałą długość, a model pozy gubi łokieć, gdy ręka
// bliżej aparatu nakłada się na dalszą (film 5: stosunek ramię/przedramię 0,93–1,16 zależnie od chwytu w obu modelach).
// Długości — mediany z pozycji na klamkach (ręka najlepiej widoczna); łokieć — przecięcie okręgów wokół barku i nadgarstka,
// po stronie łokcia z modelu. Ugięcie wynika wtedy z samej odległości bark–nadgarstek. --elbow model wyłącza.
// Od 22.12 tylko awaryjnie, gdy nie ma drugiego modelu (limbs.py): w niższych chwytach ten sposób mylił się do 20° (film 5, dolny chwyt:
// 103° zamiast 121°; film 7, na kierownicy: 145° zamiast 165°), bo nadgarstek z MediaPipe na klamkach leżał 4 cm za daleko, na dłoni.
let elbowIK = null;
if (opt.elbow !== 'model' && !LB && res.segs.length && res.facing != null) {
  const ix = res.facing >= 0 ? { s: 12, e: 14, w: 16 } : { s: 11, e: 13, w: 15 }, P = (f, j) => ({ x: f.lm[j].x * w, y: f.lm[j].y * h });
  const lead = res.segs.find(sg => sg.kind === 'hoods') || res.segs[0];
  const inL = frames.filter(f => f.lm && lead.spans.some(([a, b]) => f.t >= a && f.t <= b));
  if (inL.length >= 20) {
    const Lu = FM.median(inL.map(f => F.dist(P(f, ix.s), P(f, ix.e)))), Lf = FM.median(inL.map(f => F.dist(P(f, ix.e), P(f, ix.w))));
    let n = 0;
    for (const f of frames) {
      if (!f.lm) continue;
      const S = P(f, ix.s), W = P(f, ix.w), E = P(f, ix.e), d0 = F.dist(S, W);
      if (d0 < 1) continue;
      const d = Math.min(Math.max(d0, Math.abs(Lu - Lf) + 1e-6), Lu + Lf - 1e-6), a = (Lu * Lu - Lf * Lf + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, Lu * Lu - a * a));
      const u = { x: (W.x - S.x) / d0, y: (W.y - S.y) / d0 }, m = { x: S.x + a * u.x, y: S.y + a * u.y };
      const c1 = { x: m.x - hh * u.y, y: m.y + hh * u.x }, c2 = { x: m.x + hh * u.y, y: m.y - hh * u.x }, K = F.dist(c1, E) < F.dist(c2, E) ? c1 : c2;
      f.lm[ix.e] = Object.assign({}, f.lm[ix.e], { x: K.x / w, y: K.y / h }); n++;
    }
    elbowIK = { upperArm: Lu, forearm: Lf, ratio: Lu / Lf, frames: n, from: lead.kind };
    res = FM.analyze(frames, resOpts);
  }
}
if (!res.segs.length) {
  console.error(res.found < 0.2 * frames.length ? 'Na filmie nie ma sylwetki — w kadrze musi być cała postać z boku, w dobrym świetle.'
    : `Nie ma pedałowania${res.cycles ? ` (tylko ${res.cycles} obrotów)` : ''} — potrzeba co najmniej 3 obrotów w jednej pozycji, z całą sylwetką w kadrze, z boku.`);
  process.exit(1);
}
const kf = Math.min(1, 1280 / Math.max(V.w, V.h)), cw = Math.round(V.w * kf), ch = Math.round(V.h * kf);
const segs = res.segs.map(sg => ({ kind: sg.kind, n: sg.n, cadence: sg.cadence, spans: sg.spans, stat: sg.stat,
  noise: LB && LB.kneeNoise ? Math.max(sg.noise || 0, LB.kneeNoise) : sg.noise })); // przy gładkim torze kolana miarą jakości nagrania jest rozrzut próbek drugiego modelu
const segCfg = seg => seg.kind === 'clip' ? { style: 'tt', dynamic: true } : { style: F.STYLES[cfg.style].bar ? cfg.style : 'endurance', grip: seg.kind, dynamic: true };
const photos = [];
for (let g = 0; g < res.segs.length; g++) for (const key of ['bottom', 'top', 'front', 'back']) {
  const f = res.segs[g].rep[key]; if (!f) continue;
  photos.push({ kind: 'side', w: cw, h: ch, seg: g, rep: key, t: f.t, phase: f.phase, adj: f.adj, avg: f.avg, more: Object.assign({}, f.more, res.crank ? { crankFit: { ratio: res.crank.ratio, rms: res.crank.rms, ok: res.crank.ok } } : {}), pts: FM.bodyPts(frames[f.i].lm, cw, ch, res.facing) });
}
const WH = F.WHEEL_PTS, BIKE_ALL = ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire'], BIKE_FIXED = ['bb', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire'];
const bikeIds = BIKE_ALL.filter(id => !WH.includes(id)), m0 = photos[0], k0 = m0.w / w;
// suport i okrąg korby z toru stopy na całym filmie — o ile tor jest okręgiem
if (res.crank && (res.crank.ok || res.crank.bb)) { const bb = { x: res.crank.cx * k0, y: res.crank.cy * k0, auto: true, fit: true }, q = F.pedalAt(m0.pts, bb, res.crank.r * k0); if (q) { m0.pts.bb = bb; m0.pts.pedal = { x: q.x, y: q.y, auto: true, der: true }; } }
// reszta punktów roweru: propozycja z sylwetki (rower na filmie stoi, więc jedna klatka wystarcza na wszystkie)
if (!bikeIds.every(id => m0.pts[id])) {
  const K = {}; for (const id of ['bb', 'pedal']) if (m0.pts[id] && !m0.pts[id].guess) K[id] = m0.pts[id];
  const G = F.guessBike(m0.pts, Object.assign({}, cfg, segCfg(segs[0])), null, m0.phase, K);
  for (const id of bikeIds) if (G[id] && !m0.pts[id]) m0.pts[id] = G[id];
}
// mostek z tła filmu (detect.js): na medianie klatek nie ma rąk ani przedramion, więc krawędź mostka nie myli się z ręką
let stemQ = null;
{
  const a = m0.pts.stemBase, b = m0.pts.bar, FD = (() => { try { return require(path.join(ENG, 'detect.js')); } catch (e) { return null; } })();
  if (FD && FD.stem && L.bg && a && b && a.guess && b.guess && a.pxmm > 0) try {
    const g = fs.readFileSync(path.join(path.dirname(lmFile), L.bg.file)), kb = L.bg.w / m0.w, pm = a.pxmm * kb, pad = 100 * pm;
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) * kb - pad)), y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) * kb - pad));
    const x1 = Math.min(L.bg.w, Math.ceil(Math.max(a.x, b.x) * kb + pad)), y1 = Math.min(L.bg.h, Math.ceil(Math.max(a.y, b.y) * kb + pad));
    const cwd = x1 - x0, chd = y1 - y0, data = new Uint8ClampedArray(Math.max(0, cwd * chd * 4));
    for (let y = 0; y < chd; y++) for (let x = 0; x < cwd; x++) { const v = g[(y + y0) * L.bg.w + x + x0], i = (y * cwd + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; }
    const r = cwd > 20 && chd > 20 ? FD.stem({ data, width: cwd, height: chd }, { a: { x: a.x * kb - x0, y: a.y * kb - y0 }, b: { x: b.x * kb - x0, y: b.y * kb - y0 }, pxmm: pm }) : null;
    const A = r && { x: (r.a.x + x0) / kb, y: (r.a.y + y0) / kb }, B = r && { x: (r.b.x + x0) / kb, y: (r.b.y + y0) / kb };
    stemQ = { used: !!(r && r.conf >= FD.STEM_CONF && F.dist(A, a) <= 60 * a.pxmm && F.dist(B, b) <= 60 * a.pxmm), conf: r ? +r.conf.toFixed(2) : 0 };
    if (stemQ.used) { m0.pts.stemBase = { x: A.x, y: A.y, auto: true, stem: true }; m0.pts.bar = { x: B.x, y: B.y, auto: true, stem: true }; }
  } catch (e) { stemQ = null; }
}
{
  const c = m0.pts.bb && m0.pts.pedal ? F.dist(m0.pts.bb, m0.pts.pedal) : null, sure = m0.pts.pedal && !m0.pts.pedal.guess;
  for (const o of photos) if (o !== m0) {
    for (const id of BIKE_FIXED) { if (m0.pts[id]) o.pts[id] = Object.assign({}, m0.pts[id]); else delete o.pts[id]; }
    if (o.pts.bb && c && (!o.pts.pedal || o.pts.pedal.der || o.pts.pedal.guess)) { const q = F.pedalAt(o.pts, o.pts.bb, c); if (q) o.pts.pedal = Object.assign({ x: q.x, y: q.y, auto: true, der: true }, sure ? {} : { guess: true }); }
  }
}
const ptsOf = ph => { const o = {}; for (const id in ph.pts) if (!WH.includes(id)) o[id] = ph.pts[id]; return o; };
const all = segs.map((sg, k) => { const R = F.analyze(photos.map(p => p.seg === k ? { kind: p.kind, pts: ptsOf(p), phase: p.phase, adj: p.adj, avg: p.avg, more: p.more } : { kind: 'skip' }), Object.assign({}, cfg, segCfg(sg))); R.recs = R.recs.filter(r => r.id !== 'style'); return R; });
const segName = k => { const same = segs.filter(x => x.kind === segs[k].kind); return FM.KINDS[segs[k].kind] + (same.length > 1 ? ' ' + (same.indexOf(segs[k]) + 1) : ''); };
const rows = segs.map((sg, k) => {
  const mm = {}; for (const x of all[k].metrics) if (x.value != null) mm[x.id] = { value: x.value, status: x.status, zone: x.zone || null, range: x.range, sd: x.avg ? x.avg.sd : 0, soft: x.soft };
  const rc = id => all[k].recs.find(r => r.id === id), sh = rc('saddleH'), ck = rc('cockpit');
  return { name: segName(k), kind: sg.kind, n: sg.n, cadence: sg.cadence, noise: sg.noise, saddle: sh && sh.mm != null ? sh.mm : null, soft: !!(sh && sh.soft), camera: rc('camera') ? rc('camera').kind || 'noisy' : null, cockpit: ck ? ck.title : null, hold: !!(ck && ck.hold), move: ck && ck.move && ck.move.scaled ? { dx: ck.move.dx, dy: ck.move.dy } : null, m: mm };
});
const verdict = FM.verdict(rows), summary = FM.summary(rows);

// położenie dłoni i biodra względem suportu (z okręgu korby), mm — do porównań między filmami
const c = res.crank, Fc = res.facing, mmPx = c ? cfg.crank / c.r : null;
// Do obrazka (nie do historii): tory biodra i kolana w obrocie — położenie uśrednione po fazie ze wszystkich obrotów pozycji —
// oraz okrąg kostki. Kostka jest sztywno przy pedale, więc krąży po okręgu o promieniu korby, a goleń ma stałą długość:
// szukam środka tego okręgu i długości goleni, przy których kostka wyliczona z kolana (przecięcie dwóch okręgów) najlepiej
// zgadza się z modelem pozy; klatki, na których model gubi stopę, liczą się słabo (koszt odporny).
const Sg = FM.signals(frames, w, h, Fc), phAll = FM.phases(Sg, FM.cycles(Sg)), BP = frames.map(f => f.lm ? FM.bodyPts(f.lm, w, h, Fc) : null);
const inSpan = s => frames.map(f => s.spans.some(([a, b]) => f.t >= a && f.t <= b));
const pathsOf = s => {
  const inS = inSpan(s), ph = Float64Array.from(phAll, (x, i) => inS[i] ? x : NaN), out = {};
  for (const j of ['hip', 'knee']) {
    const W = ['x', 'y'].map(a => FM.wave(ph, Float64Array.from(BP, p => p && p[j] ? p[j][a] : NaN)));
    if (W[0] && W[1]) out[j] = Array.from({ length: 48 }, (_, q) => [+(W[0].at(q / 48) * k0).toFixed(1), +(W[1].at(q / 48) * k0).toFixed(1)]);
  }
  return out;
};
const ankleOn = (K, cc, L, r, raw) => {
  const d = Math.hypot(cc.x - K.x, cc.y - K.y);
  if (d < 1e-6) return { x: cc.x, y: cc.y + r, miss: true };
  if (d > L + r || d < Math.abs(L - r)) { const s = d > L + r ? 1 : -1; return { x: cc.x + s * (K.x - cc.x) / d * r, y: cc.y + s * (K.y - cc.y) / d * r, miss: true }; }
  const a = (L * L - r * r + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, L * L - a * a)), mx = K.x + a * (cc.x - K.x) / d, my = K.y + a * (cc.y - K.y) / d;
  const s1 = { x: mx + hh * (cc.y - K.y) / d, y: my - hh * (cc.x - K.x) / d }, s2 = { x: mx - hh * (cc.y - K.y) / d, y: my + hh * (cc.x - K.x) / d };
  return Math.hypot(s1.x - raw.x, s1.y - raw.y) < Math.hypot(s2.x - raw.x, s2.y - raw.y) ? s1 : s2;
};
const ankleCircleOf = s => {
  if (!c) return null;
  const inS = inSpan(s), D = []; for (let i = 0; i < frames.length; i++) if (inS[i] && BP[i]) D.push({ K: BP[i].knee, A: BP[i].ankle });
  if (D.length < 30) return null;
  const sc = 0.12 * c.r, cost = (cc, L) => { let v = 0; for (const q of D) { const A = ankleOn(q.K, cc, L, c.r, q.A), e = Math.hypot(A.x - q.A.x, A.y - q.A.y) / sc; v += Math.log(1 + e * e) + (A.miss ? 5 : 0); } return v; };
  let best = null;
  for (let dx = -2; dx <= 1.001; dx += 0.1) for (let dy = -3.5; dy <= 0.501; dy += 0.1) for (let Lm = 360; Lm <= 500; Lm += 10) {
    const cc = { x: c.cx + dx * c.r * Fc, y: c.cy + dy * c.r }, v = cost(cc, Lm / mmPx); if (!best || v < best.v) best = { v, cc, Lm };
  }
  for (let it = 0; it < 2; it++) { const b0 = best; for (let dx = -0.1; dx <= 0.101; dx += 0.02) for (let dy = -0.1; dy <= 0.101; dy += 0.02) for (let dL = -10; dL <= 10; dL += 2) {
    const cc = { x: b0.cc.x + dx * c.r, y: b0.cc.y + dy * c.r }, v = cost(cc, (b0.Lm + dL) / mmPx); if (v < best.v) best = { v, cc, Lm: b0.Lm + dL }; } }
  return { cx: +(best.cc.x * k0).toFixed(1), cy: +(best.cc.y * k0).toFixed(1), r: +(c.r * k0).toFixed(1), shank: +(best.Lm / mmPx * k0).toFixed(1), shankMm: best.Lm };
};
const positions = segs.map((s, k) => {
  const P = []; for (const f of frames) if (f.lm && s.spans.some(([a, b]) => f.t >= a && f.t <= b)) P.push(FM.bodyPts(f.lm, w, h, Fc));
  const rel = (fx, fy) => c && P.length ? { x: Math.round(FM.median(P.map(fx)) * mmPx), y: Math.round(FM.median(P.map(fy)) * mmPx) } : null, R = all[k];
  return {
    kind: s.kind, name: rows[k].name, style: R.style.name, n: s.n, cadence: s.cadence, noise: s.noise, spans: s.spans,
    kneeAt: s.stat.kneeAt || 'wyprost', kneeMinExt: s.stat.kneeMinExt != null ? +s.stat.kneeMinExt.toFixed(1) : null, // kolano „na dole”: przy korbie w dół (6:00) albo — bez okręgu korby — największy wyprost
    m: Object.fromEntries(R.metrics.filter(x => x.value != null).map(x => [x.id, { v: x.value, unit: x.unit || '', status: x.zone ? { ok: 'ok', edge: 'warn', out: 'bad' }[x.zone] : x.status, zone: x.zone || null, range: x.range || null, w: x.w || null, sd: x.avg ? x.avg.sd : null, n: x.avg ? x.avg.n : null, soft: !!x.soft, note: x.note || null, norm: x.norm ? { v: x.norm.value, elbow: x.norm.elbow, zone: x.dzone } : null }])),
    recs: R.recs.map(x => ({ id: x.id, level: x.level, title: x.title, text: x.text })),
    focus: (R.focus || []).map(f => ({ id: f.id, w: f.w, over: +f.over.toFixed(1), penalty: +f.penalty.toFixed(1), soft: f.soft })), // poza zakresem i martwą strefą, od największej kary
    hands: rel(p => (p.wrist.x - c.cx) * Fc, p => c.cy - p.wrist.y), hip: rel(p => (c.cx - p.hip.x) * Fc, p => c.cy - p.hip.y),
    paths: pathsOf(s), ankleCircle: ankleCircleOf(s),
    // długości odcinków ciała (mediany z klatek pozycji, mm) — do symulacji ruchów siodła i kierownicy (simulate.py)
    body: c && P.length ? Object.fromEntries([['thigh', 'hip', 'knee'], ['shank', 'knee', 'ankle'], ['torso', 'hip', 'shoulder'], ['upperArm', 'shoulder', 'elbow'], ['forearm', 'elbow', 'wrist']]
      .map(([n, a, b]) => [n, Math.round(FM.median(P.map(q => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y))) * mmPx)])) : null,
  };
});

// ── 2b. ruch nogi klatka po klatce (do filmiku anim.py): punkty po kalibracji i śledzeniu buta, w pikselach klatek kontrolnych ──
{
  const r1 = v => +v.toFixed(1), P2 = q => ({ x: r1(q.x * k0), y: r1(q.y * k0) });
  const ruch = { video: V.file, w: cw, h: ch, facing: Fc, crank: c ? { cx: r1(c.cx * k0), cy: r1(c.cy * k0), r: r1(c.r * k0) } : null, crankMm: cfg.crank,
    positions: segs.map((s, k) => ({ name: rows[k].name, kind: s.kind, spans: s.spans,
      kneeBottom: positions[k].m.kneeBottom ? positions[k].m.kneeBottom.v : null, kneeTop: positions[k].m.kneeTop ? positions[k].m.kneeTop.v : null,
      frames: frames.map((f, i) => ({ f, i })).filter(({ f }) => f.lm && s.spans.some(([a, b]) => f.t >= a && f.t <= b)).map(({ f, i }) => {
        const q = BP[i], o = { t: f.t, n: f.n, ph: phAll[i] === phAll[i] ? +phAll[i].toFixed(4) : null };
        for (const j of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) if (q[j]) o[j] = P2(q[j]);
        if (c) { const pd = F.pedalAt({ ankle: q.ankle, heel: q.heel, toe: q.toe }, { x: c.cx, y: c.cy }, c.r); if (pd) o.pedal = P2(pd); }
        o.knee_deg = +(180 - F.angle(q.hip, q.knee, q.ankle)).toFixed(1);
        return o;
      }) })) };
  fs.writeFileSync(path.join(out, 'ruch.json'), JSON.stringify(ruch));
}

// ── 3. klatki kontrolne ──
const REP = { bottom: 'dol', top: 'gora', front: 'przod', back: 'tyl' }, REPN = { bottom: 'pedal na dole', top: 'pedal u gory', front: 'korba z przodu', back: 'korba z tylu' };
const shots = photos.map(p => ({ file: `${p.seg + 1}-${segs[p.seg].kind}-${REP[p.rep]}.png`, t: p.t, n: (frames.find(f => f.t === p.t) || {}).n, w: cw, label: `${p.seg + 1} ${segs[p.seg].kind} / ${REPN[p.rep]} / ${p.t.toFixed(1)} s`,
  pts: Object.fromEntries(Object.entries(p.pts).filter(([, q]) => q && q.x === q.x).map(([id, q]) => [id, { x: q.x, y: q.y }])), crank: c ? { cx: c.cx * k0, cy: c.cy * k0, r: c.r * k0 } : null }));
fs.writeFileSync(path.join(out, 'keyframes.json'), JSON.stringify(shots)); if (fs.existsSync(film)) py(['frames', film, path.join(out, 'keyframes.json'), path.join(out, 'klatki')], true);

// ── 4. wynik ──
const engine = (() => { try { return fs.readFileSync(path.join(ENG, 'VERSION'), 'utf8').trim(); } catch (e) {} try { return (fs.readFileSync(path.join(ENG, '../index.html'), 'utf8').match(/\?v=([0-9a-z-]+)/) || [])[1]; } catch (e) { return null; } })();
const result = {
  engine, analyzed: new Date().toISOString().slice(0, 10),
  source: { file: V.file || path.basename(film), dur: V.dur, fps: Math.round(V.fps), w: V.w, h: V.h },
  // args: opcje tego przebiegu, lustro: film czytany w odbiciu (podwójne sprawdzenie, lustro.js)
  settings: Object.assign({ style, clipon: !!opt.clipon, crank: cfg.crank, sampleFps: L.sampleFps || null }, ['shoe', 'model', 'elbow', 'limbs', 'bb', 'fps'].some(k => opt[k] != null) ? { args: Object.fromEntries(['shoe', 'model', 'elbow', 'limbs', 'bb', 'fps'].filter(k => opt[k] != null).map(k => [k, opt[k]])) } : {}, process.env.BIKEFIT_LUSTRO === '1' ? { lustro: true } : {}),
  quality: { frames: frames.length, found: res.found, cycles: res.cycles, crank: c && { ratio: +c.ratio.toFixed(3), rms: +c.rms.toFixed(3), ok: c.ok,
    bb: c.bb ? { src: c.bb, fwd: Math.round(c.sx * mmPx * Fc), up: Math.round(-c.sy * mmPx) } : null },
    shoe: L.shoe ? { used: !!L.shoe.used, rms: L.shoe.rms == null ? null : L.shoe.rms, why: L.shoe.used ? null : L.shoe.why || null, frames: L.shoe.frames || 0, src: L.shoe.src || null } : null,
    model: L.model || 'full', mirror: !!L.mirror, limbs: LB ? Object.assign({ model: LB.model, legs: !!LB.legs, knee: LB.kneeNoise == null ? null : LB.kneeNoise }, LB.foot ? { foot: true } : {}) : null, kneeIK: L.kneeIK ? { used: !!L.kneeIK.used, why: L.kneeIK.used ? null : L.kneeIK.why || null } : null, stem: stemQ,
    calib: calib ? { frames: calib.n, fixed: calib.frames, points: calib.points, bb: { x: +calib.BB.x.toFixed(1), y: +calib.BB.y.toFixed(1) }, r: +calib.r.toFixed(1), ankleMm: calib.ankleMm } : null },
  positions, verdict: verdict.map(v => Object.assign({ key: v.key, level: v.level, label: v.label, text: v.text, why: v.why || '' }, v.mm != null ? { mm: v.mm } : {}, v.dx != null ? { dx: v.dx, dy: v.dy } : {})), summary, // mm: siodło (+ w górę / + do tyłu), dx, dy: kierownica (+ dalej, + wyżej)
};
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));

const N = (x, d = 0) => x == null || x !== x ? '—' : (+x).toFixed(d), q = result.quality.crank;
const off = ([fwd, up]) => `${N(Math.abs(fwd * mmPx))} mm ${fwd >= 0 ? 'do przodu' : 'do tyłu'} i ${N(Math.abs(up * mmPx))} mm ${up >= 0 ? 'w górę' : 'w dół'}`;
const T = [`Film ${result.source.file}: ${N(V.dur)} s, ${V.w}×${V.h}, ${N(V.fps)} kl./s; policzone ${frames.length} klatek, sylwetka na ${res.found}, obrotów ${res.cycles}`,
  q ? `Okrąg korby: spłaszczenie ${N(q.ratio, 2)} (dobre 0,90–1,10), rozrzut ${N(q.rms, 3)} (dobre ≤ 0,100) → ${q.ratio < 0.9 || q.ratio > 1.1 ? 'KAMERA SKOŚNIE: milimetry i kolano nad pedałem niewiarygodne' : q.rms > 0.1 ? 'stopa rozmyta: milimetry orientacyjne' : 'pomiar pewny'}` : 'Okrąg korby: nie udało się dopasować (stopa niewidoczna?)',
  c ? (c.bb ? `Suport: ${c.bb === 'but' ? 'środek okręgu osi pedału z buta śledzonego szablonem' + (SH.src === 'but+tarcza' ? ' (poziomo z tarczy na tle)' : '') : c.bb === 'stopa' ? 'środek okręgu osi pedału ze stopy z drugiego modelu' + (resOpts.bb && resOpts.bb.ring ? ' (poziomo z tarczy na tle)' : '') : c.bb === 'tarcza' ? 'środek tarczy z tła filmu' : c.bb === 'punkty' ? 'z osi pedału wskazanych przez użytkownika' : 'podany ręcznie'} —względem toru stopy ${N(Math.abs(c.sx * mmPx))} mm ${c.sx * Fc >= 0 ? 'do przodu' : 'do tyłu'}, ${N(Math.abs(c.sy * mmPx))} mm ${c.sy <= 0 ? 'w górę' : 'w dół'}; w klatkach kontrolnych ${N(c.cx * k0)},${N(c.cy * k0)} px (sprawdź klatki/suport.png)`
    : `Suport: środek toru stopy${bbNote ? ' — ' + bbNote : ''}; bywa przesunięty o kilka cm do tyłu${opt.bb === 'off' ? '' : ' (sprawdź klatki/suport.png, popraw przez --bb X,Y)'}`) : 'Suport: brak',
  `Punkty: model pozy ${L.model === 'heavy' ? 'duży' : 'dołączony'}${L.modelNote ? ' (' + L.modelNote + ')' : ''}${L.mirror ? ', średnia z klatki i jej odbicia lustrzanego' : ''}; stopa ${SH ? `z buta śledzonego szablonem (${SH.frames} klatek, rozrzut toru ${N(SH.rms, 3)})` : (LB && LB.foot ? 'z drugiego modelu, bez śledzenia buta' : 'z modelu pozy') + (L.shoe && L.shoe.why ? ' — ' + L.shoe.why : '')}; ${LB && LB.legs ? `ręka, kolano i kostka z drugiego modelu (${LB.model}, ${LB.frames} klatek), biodro z toru kolana — ${mmPx ? `udo ${N(LB.thigh * mmPx)} mm, podudzie ${N(LB.shank * mmPx)} mm; biodro wobec pierwszego modelu ${off(LB.shift.hip)}` : 'bez skali'}` : `kolano ${L.kneeIK && L.kneeIK.used ? 'z długości uda i podudzia' : 'z modelu pozy'}; łokieć ${LB ? `i nadgarstek z drugiego modelu (${LB.model}, ${LB.frames} klatek)` : elbowIK ? `i nadgarstek mniej pewne${L.limbs && L.limbs.why ? ' (' + L.limbs.why + ')' : ''}: łokieć z długości ramienia i przedramienia (stosunek ${N(elbowIK.ratio, 2)})` : 'z modelu pozy'}`}${stemQ ? `; mostek ${stemQ.used ? 'z tła filmu' : 'z sylwetki'}` : ''}`,
  `Ustawienia: styl ${style}${opt.clipon ? ', lemondka' : ''}, korba ${cfg.crank} mm; historia: ${hist.file || 'brak'}`,
  ...(calib ? [`Kalibracja z punktów użytkownika (${calib.n} klatki): suport ${N(calib.BB.x)},${N(calib.BB.y)} px, korba ${N(calib.r, 1)} px; poprawione w ${calib.frames} klatkach: ${calib.points.join(', ')}; kostka ${calib.ankleMm} mm od osi pedału`] : []),
  '', 'WYNIK Z RACHUNKU (do oceny, nie do przepisania):', ...result.verdict.map(v => `  [${v.level}] ${v.label}: ${v.text} — ${v.why}`), '', 'POZYCJE (średnia ± odchylenie z obrotów; ! = poza zakresem i martwą strefą 2° / 10 mm, ~ = tuż za granicą, w martwej strefie; ×N = waga):'];
const ROWS = [['kneeBottom', 'kolano dół'], ['kneeTop', 'kolano góra'], ['hipTop', 'biodro góra'], ['torso', 'tułów'], ['shoulderWrist', 'bark–nadgarstek'], ['shoulder', 'bark–łokieć'], ['elbow', 'łokieć'], ['foot', 'stopa dół'], ['ankleRange', 'kostka zakres'], ['kops', 'kolano nad pedałem mm']];
const col = s => String(s).padStart(18);
T.push('  ' + 'pozycja'.padEnd(24) + positions.map(p => col(p.name.slice(0, 17))).join(''));
T.push('  ' + 'obroty / kadencja'.padEnd(24) + positions.map(p => col(`${p.n} / ${N(p.cadence)}`)).join(''));
const flag = x => !x.range ? '' : F.excess(x.v, x.range, x.unit) > 0 ? ' !' : x.status !== 'ok' ? ' ~' : '';
for (const [id, name] of ROWS) T.push('  ' + (name + (F.WEIGHTS[id] ? ` ×${F.WEIGHTS[id]}` : '')).padEnd(24) + positions.map(p => { const x = p.m[id]; return col(x ? `${N(x.v)}${x.sd != null ? '±' + N(x.sd) : ''}${flag(x)}` : '—'); }).join(''));
const foc = positions.map(p => `${p.name}: ${(p.focus || []).filter(f => !f.soft).map(f => `${f.id} ${f.over}° ×${f.w}`).join(', ') || 'nic'}`);
T.push('  priorytety (waga × przekroczenie): ' + foc.join(' · '));
T.push('  ' + 'dłoń przed/nad suportem'.padEnd(24) + positions.map(p => col(p.hands ? `${p.hands.x} / ${p.hands.y}` : '—')).join(''));
T.push('  ' + 'biodro za/nad suportem'.padEnd(24) + positions.map(p => col(p.hip ? `${p.hip.x} / ${p.hip.y}` : '—')).join(''));
T.push('', `Liczby: ${path.join(out, 'result.json')}`, `Klatki kontrolne (obejrzyj je przed oceną): ${path.join(out, 'klatki')}/`);
console.log(T.join('\n'));

// Kalibracja filmu punktami z edytora. Wszystko w pikselach klatek kontrolnych (cw × ch); punkty ciała w landmarks są
// znormalizowane (0–1), więc wracają przez podzielenie przez cw, ch. Zwraca suport, promień i opis — albo null.
function calibrate(frames, CF, facing, cw, ch, spans) {
  const ix = FM.SIDE[facing >= 0 ? 'r' : 'l'], P2 = q => ({ x: q[0], y: q[1] });
  const at = t => frames.findIndex(f => f.lm && Math.abs(f.t - t) < 0.002);
  const ok = CF.filter(f => f.points && f.changed && f.changed.length && at(f.t) >= 0);
  if (!ok.length) { console.error('Kalibracja: w punktach nie ma klatek z tego filmu (inny film albo inna próbka?).'); return null; }
  // 1) suport i promień korby z osi pedału (okrąg przez trzy punkty, przy większej liczbie — średnia z trójek)
  const peds = ok.filter(f => f.changed.includes('pedal')).map(f => P2(f.points.pedal));
  if (peds.length < 3) { console.error('Kalibracja: potrzebne osie pedału z trzech klatek (na dole, u góry, z przodu).'); return null; }
  const circ3 = (a, b, c) => { const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-9) return null;
    const A = a.x * a.x + a.y * a.y, B = b.x * b.x + b.y * b.y, Cc = c.x * c.x + c.y * c.y;
    const x = (A * (b.y - c.y) + B * (c.y - a.y) + Cc * (a.y - b.y)) / d, y = (A * (c.x - b.x) + B * (a.x - c.x) + Cc * (b.x - a.x)) / d; return { x, y, r: Math.hypot(a.x - x, a.y - y) }; };
  const cs = []; for (let i = 0; i < peds.length; i++) for (let j = i + 1; j < peds.length; j++) for (let k = j + 1; k < peds.length; k++) { const c = circ3(peds[i], peds[j], peds[k]); if (c) cs.push(c); }
  if (!cs.length) return null;
  const BB = { x: FM.median(cs.map(c => c.x)), y: FM.median(cs.map(c => c.y)) }, r = FM.median(cs.map(c => c.r));
  // 2) faza obrotu w każdej klatce: kąt kostki modelu wokół środka jej toru, przesunięty tak, by w klatkach z punktami
  //    trafiał w kąt osi pedału wskazanej przez użytkownika
  const body = frames.map(f => f.lm ? FM.bodyPts(f.lm, cw, ch, facing) : null);
  const inRide = i => !spans.length || spans.some(([a, b]) => frames[i].t >= a && frames[i].t <= b);
  const A = body.map((p, i) => p && inRide(i) ? p.ankle : null).filter(Boolean);
  let circ = FM.circle(A);
  if (circ) { const near = A.filter(p => Math.abs(Math.hypot(p.x - circ.cx, p.y - circ.cy) - circ.r) < 0.25 * circ.r); circ = FM.circle(near) || circ; } // bez klatek z wsiadania i zgubionej stopy
  if (!circ) { console.error('Kalibracja: nie wyznaczę toru kostki.'); return null; }
  const Ca = { x: circ.cx, y: circ.cy };
  const ang = (p, c) => Math.atan2(p.y - c.y, p.x - c.x), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const S = ok.filter(f => f.changed.includes('pedal')).map(f => { const M = body[at(f.t)], p = ang(M.ankle, Ca); return { f, a: ang(P2(f.points.pedal), BB), p, d: wrap(ang(P2(f.points.pedal), BB) - p), M }; });
  // przesunięcie fazy interpolowane między klatkami z punktami (po kącie modelu) — w nich odtwarza dokładnie oś pedału użytkownika
  const DS = S.map(q => ({ a: q.p, x: q.d, y: 0 })).sort((p, q) => p.a - q.a);
  // 3) przesunięcia względem osi pedału (kostka, pięta, palce) i poprawka kolana w funkcji kąta korby
  // punkt niezmieniony na klatce z osią pedału użytkownik zaakceptował — też jest próbką (inaczej stopa u góry składałaby się
  // z palców wskazanych ręcznie i pięty interpolowanej z innych klatek)
  const samples = n => S.filter(q => q.f.points[n]).map(q => {
    const u = q.f.points[n] ? P2(q.f.points[n]) : null, ped = { x: BB.x + r * Math.cos(q.a), y: BB.y + r * Math.sin(q.a) };
    if (n === 'knee' || n === 'hip') return { a: q.a, x: q.f.changed.includes(n) ? u.x - q.M[n].x : 0, y: q.f.changed.includes(n) ? u.y - q.M[n].y : 0 };
    return { a: q.a, x: u.x - ped.x, y: u.y - ped.y };
  }).sort((p, q) => p.a - q.a);
  const interp = (sm, a) => { // liniowo po okręgu między sąsiednimi próbkami
    if (sm.length === 1) return sm[0];
    for (let i = 0; i < sm.length; i++) { const p = sm[i], q = sm[(i + 1) % sm.length]; let span = wrap(q.a - p.a); if (span <= 0) span += 2 * Math.PI;
      let t = wrap(a - p.a); if (t < 0) t += 2 * Math.PI; if (t <= span) { const u = t / span; return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u }; } }
    return sm[0];
  };
  // przesunięcia fazy to kąty: interpoluję je po okręgu (bez skoku przy ±180°)
  const interpA = (sm, a) => { const u = interp(sm.map(q => ({ a: q.a, x: Math.cos(q.x), y: Math.sin(q.x) })), a); return Math.atan2(u.y, u.x); };
  const SM = {}; for (const n of ['ankle', 'heel', 'toe', 'knee', 'hip']) { const sm = samples(n); if (sm.length && (!['knee', 'hip'].includes(n) || sm.some(q => q.x || q.y))) SM[n] = sm; }
  if (!SM.ankle) { console.error('Kalibracja: brak kostki wskazanej razem z osią pedału — poprawiam tylko suport.'); }
  let nFix = 0;
  frames.forEach((f, i) => {
    const M = body[i]; if (!M) return;
    const p0 = ang(M.ankle, Ca), a = p0 + interpA(DS, p0), ped = { x: BB.x + r * Math.cos(a), y: BB.y + r * Math.sin(a) };
    const set = (n, p) => { const q = f.lm[ix[n]]; q.x = p.x / cw; q.y = p.y / ch; };
    for (const n of ['ankle', 'heel', 'toe']) if (SM[n]) { const o = interp(SM[n], a); set(n, { x: ped.x + o.x, y: ped.y + o.y }); }
    for (const n of ['knee', 'hip']) if (SM[n]) { const o = interp(SM[n], a); set(n, { x: M[n].x + o.x, y: M[n].y + o.y }); }
    nFix++;
  });
  const off = SM.ankle ? SM.ankle.map(q => Math.hypot(q.x, q.y)) : [];
  return { BB, r, n: ok.length, frames: nFix, points: Object.keys(SM), ankleMm: off.length ? Math.round(FM.median(off) * cfg.crank / r) : null };
}
