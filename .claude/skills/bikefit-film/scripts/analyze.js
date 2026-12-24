#!/usr/bin/env node
// Analiza filmu do bike fittingu — jedno polecenie liczy wszystko: punkty ciała, obroty korby, chwyty i kąty, podwójne sprawdzenie na filmie odbitym
// w lustrze (lustro.js) i ile przestawić siodło i kierownicę (simulate.js). Silnik ten sam co na stronie (geom.js, motion.js, plan.js).
//
//   node analyze.js <film> [--out KATALOG] [--style endurance|race|tri|xc|mtb] [--clipon] [--grip hoods|tops|drops] [--crank MM] [--history PLIK] [--bb X,Y|off]
//                   [--calib PUNKTY.json] [--naklejki STOPNIE] [--landmarks KATALOG/landmarks.json]  do prób: [--lustro off] [--shoe off] [--limbs off] [--model full]
//
// Film czytam i modele liczę raz — od razu dla obu ułożeń. Kod wyjścia 3: film i jego odbicie się nie zgadzają (decyzji wtedy nie ma).
// --clipon     na rowerze szosowym jest lemondka: pozycja na podłokietnikach liczona normami tri, pozostałe stylem roweru.
// --grip       jedyny chwyt na filmie, gdy nie są to klamki: tops — góra kierownicy, drops — dolny chwyt. Z samej sylwetki tego nie widać; przy dwóch i więcej
//              chwytach skrypt rozpoznaje je sam i ta opcja nic nie zmienia.
// --bb X,Y     suport podany ręcznie w pikselach klatek kontrolnych. Domyślnie: środek okręgu, po którym krąży oś pedału pod butem.
// --calib      punkty poprawione przez użytkownika w edytorze (editor.py, „Kopiuj punkty”) kalibrują cały film. Suport i promień korby — z okręgu przez
//              osie pedału z trzech klatek; kostka, pięta i palce — położone względem osi pedału tak, jak je wskazał, w każdej klatce (między klatkami
//              interpolowane po kącie korby); kolano — o poprawkę z klatek, na których je przesunął. Potem wszystko liczy się od nowa.
// --naklejki   poprawka kolana na dole z naklejek (naklejki.py). Domyślnie ta z profilu w historii (history.js calib); 0 — bez poprawki.
// --landmarks  punkty ciała z poprzedniego przebiegu (bez liczenia modeli).
//
// Wynik w katalogu: result.json (liczby i decyzja), symulacja.json, lustro.json, klatki/*.png (klatki kontrolne z sylwetką), landmarks.json.
// Film i te pliki zostają w katalogu roboczym — do historii trafiają tylko liczby (history.js add).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const H = require('./history.js'), SM = require('./simulate.js');

const SKILL = path.resolve(__dirname, '..'), ENG = [path.join(SKILL, 'engine'), path.resolve(SKILL, '../../../fit/js')].find(d => fs.existsSync(path.join(d, 'geom.js')));
const F = require(path.join(ENG, 'geom.js')), FM = require(path.join(ENG, 'motion.js')), die = t => { console.error(t); process.exit(2); };

const args = process.argv.slice(2), opt = {}, pos = [], KNOWN = ['out', 'style', 'crank', 'history', 'bb', 'calib', 'landmarks', 'shoe', 'model', 'limbs', 'fps', 'lustro', 'klatki', 'vw', 'vh', 'grip', 'naklejki'];
for (let i = 0; i < args.length; i++) {
  const a = args[i]; if (a === '--clipon') opt.clipon = true; else if (!a.startsWith('--')) pos.push(a);
  else if (KNOWN.includes(a.slice(2)) && i + 1 < args.length) opt[a.slice(2)] = args[++i]; else die(`Nieznana opcja albo brak wartości: ${a}`);
}
if (!pos[0]) die('Użycie: node analyze.js <film> [--out KATALOG] [--style endurance|race|tri|xc|mtb] [--clipon] [--grip hoods|tops|drops] [--crank MM] [--history PLIK]');
const POSE = ['shoe', 'model', 'limbs', 'fps']; if (opt.landmarks && POSE.some(k => opt[k] != null)) die('--shoe, --model, --limbs i --fps dotyczą liczenia punktów z filmu — z --landmarks punkty są już policzone.');
const film = path.resolve(pos[0]);
if (!opt.landmarks && !fs.existsSync(film)) die('Nie ma pliku: ' + film);
const hist = H.read(opt.history), profile = hist.data.profile || {}, style = opt.style === 'tri' ? 'tt' : opt.style || profile.style || 'endurance';
if (!F.STYLES[style]) die(`Nieznany styl: ${style} (endurance, race, tri, xc, mtb)`);
if (opt.grip && !['hoods', 'tops', 'drops'].includes(opt.grip)) die(`Nieznany chwyt: ${opt.grip} (hoods — klamki, tops — góra kierownicy, drops — dolny chwyt)`);
const crankMm = opt.crank == null ? null : parseFloat(String(opt.crank).replace(',', '.')); // „167,5” z przecinkiem było po cichu pomijane i liczyło się 172,5
if (crankMm != null && !(crankMm >= 100 && crankMm <= 220)) die(`--crank ${opt.crank}: podaj długość korby w milimetrach, np. 165 albo 172,5 (jest wybita na wewnętrznej stronie ramienia).`);
const cfg = Object.assign({}, F.DEFAULTS, { style, crank: crankMm || profile.crank || 172.5 });
if (profile.calib && !H.calibOf(profile)) die(`Poprawka z naklejek w historii (profile.calib) nie jest liczbą do ±10° — popraw ją albo usuń to pole: ${hist.file}`);
const dots = opt.naklejki == null ? (H.calibOf(profile) || {}).knee || 0 : parseFloat(String(opt.naklejki).replace(',', '.')); if (!H.calibOf({ calib: { knee: dots } })) die(`--naklejki ${opt.naklejki}: podaj poprawkę kolana na dole w stopniach (do ±10) albo 0`);
const out = path.resolve(opt.out || path.join(os.tmpdir(), 'bikefit-' + path.basename(film).replace(/\.[^.]+$/, ''))), shotsDir = path.join(out, 'klatki');
fs.mkdirSync(shotsDir, { recursive: true });
// z poprzedniego przebiegu w tym katalogu — nie pasuje już do nowych kątów. Punkty też: po przerwanym liczeniu szybka poprawka (--landmarks) wzięłaby je z poprzedniego filmu
if (opt.landmarks && !fs.existsSync(opt.landmarks)) die(`Nie ma pliku z punktami: ${opt.landmarks} — policz film od nowa, bez --landmarks.`);
if (!opt.landmarks) for (const f of ['landmarks.json', 'tlo.gray', 'lustro', 'klatki/suport.png']) fs.rmSync(path.join(out, f), { recursive: true, force: true });
for (const f of ['lustro.json', 'symulacja.json', 'result.json', 'keyframes.json', 'ruch.json', 'wynik.gif', 'wynik.mp4', 'wynik-klatki'].concat(fs.readdirSync(shotsDir).filter(f => /^\d+-/.test(f)).map(f => 'klatki/' + f))) fs.rmSync(path.join(out, f), { recursive: true, force: true });

// ── 1. punkty ciała ──
const py = (a, quiet) => {
  const r = spawnSync('python3', [path.join(__dirname, 'pose.py'), ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const lines = (r.stderr || '').split('\n');
  if (!quiet) for (const l of lines) if (/^(Punkty|Instaluję)/.test(l)) console.error(l);
  if (r.status !== 0) { console.error(lines.filter(l => l && !/^(INFO|WARNING|W0000|I0000)/.test(l)).slice(-8).join('\n') || 'pose.py nie zadziałał (jest python3?)'); process.exit(1); }
};
const lmFile = opt.landmarks || path.join(out, 'landmarks.json'), lmMirror = path.join(path.dirname(path.resolve(lmFile)), 'lustro', 'landmarks.json');
const check = opt.lustro !== 'off' && !opt.calib && !process.env.BIKEFIT_LUSTRO; // podwójne sprawdzenie w lustrze; po kalibracji zostaje to z katalogu sprzed niej
if (!opt.landmarks) py(['track', film, lmFile, '--control', path.join(shotsDir, 'suport.png')].concat(check ? ['--mirror-out', lmMirror] : [], ...POSE.map(k => opt[k] ? ['--' + k, opt[k]] : [])));
const L = JSON.parse(fs.readFileSync(lmFile, 'utf8')), w = L.op.w, h = L.op.h, V = L.video || { w: +opt.vw, h: +opt.vh, fps: 0, dur: 0, file: path.basename(film) };
const SH = L.shoe && L.shoe.used ? L.shoe : null, LB = L.limbs && L.limbs.used ? L.limbs : null; // stopa z buta śledzonego szablonem (shoe.py), ręka i noga z drugiego modelu (limbs.py) — są już w punktach ciała
const frames = L.frames.map(f => ({ t: f.t, n: f.n, lm: f.lm && f.lm.map(q => ({ x: q[0], y: q[1], v: q[2] })) }));

// ── 2. obroty, pozycje, klatki reprezentatywne (motion.js) i pomiary każdej pozycji (geom.js) ──
const aOpts = { w, h, grip: F.STYLES[style].bar || style === 'tt' ? opt.grip || cfg.grip : 'flat', clip: !!opt.clipon || style === 'tt' };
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
  else if (L.ring && L.ring.ok) bb = { x: L.ring.x, y: L.ring.y, src: 'tarcza' }; else bbNote = 'tarczy nie znaleziono'; // tarcza na tle — policzona razem z punktami ciała
  if (bb) res = FM.analyze(frames, resOpts = Object.assign({}, aOpts, { bb }));
}
// chwyt, z którego jest kolano nad pedałem i kąty „teraz → po”: najdłuższy z klamek (prostej kierownicy; na rowerze czasowym — z lemondki), a bez nich pierwszy
const leadOf = q => { const aero = style === 'tt' && q.some(s => s.kind === 'clip'), m = q.map((s, i) => [s, i]).filter(([s]) => (aero ? ['clip'] : ['hoods', 'flat']).includes(s.kind)).sort((a, b) => b[0].n - a[0].n)[0]; return m ? m[1] : 0; };
// Bez drugiego modelu pozy (limbs.py) łokieć liczę z długości ramienia i przedramienia (mediany z klamek): przecięcie okręgów wokół barku i nadgarstka,
// po stronie łokcia z modelu. W niższych chwytach myli się to do 20°, bo nadgarstek z MediaPipe leży na klamkach 4 cm za daleko — tylko awaryjnie.
let elbowIK = null;
if (!LB && res.segs.length && res.facing != null) {
  const ix = res.facing >= 0 ? { s: 12, e: 14, w: 16 } : { s: 11, e: 13, w: 15 }, P = (f, j) => ({ x: f.lm[j].x * w, y: f.lm[j].y * h });
  const lead = res.segs[leadOf(res.segs)];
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
    : `Nie ma pedałowania${res.cycles ? ` (tylko ${res.cycles} obrotów, żadne 3 z rękami w jednym miejscu)` : ''} — potrzeba co najmniej 3 obrotów w jednym chwycie, z całą sylwetką w kadrze, z boku.`
      + '\nSprawdź na filmie: czy kamera stoi (ruszana ręką albo jadąca obok się nie nada), czy zawodnik siedzi na siodle i kręci, czy widać całą nogę i czy w kadrze nie ma drugiej osoby — model śledzi jedną. Drugą osobę wytnij: ffmpeg -i film.mp4 -vf "crop=SZER:WYS:X:Y" sam.mp4');
  process.exit(1);
}
const kf = Math.min(1, 1280 / Math.max(V.w, V.h)), cw = Math.round(V.w * kf), ch = Math.round(V.h * kf);
const segs = res.segs.map(sg => ({ kind: sg.kind, n: sg.n, cadence: sg.cadence, spans: sg.spans, stat: sg.stat,
  noise: LB && LB.kneeNoise ? Math.max(sg.noise || 0, LB.kneeNoise) : sg.noise })); // przy gładkim torze kolana miarą jakości nagrania jest rozrzut próbek drugiego modelu
const segCfg = seg => seg.kind === 'clip' ? { style: 'tt', dynamic: true } : seg.kind === 'flat' ? { style, dynamic: true } : { style: F.STYLES[style].bar ? style : 'endurance', grip: seg.kind, dynamic: true };
const photos = [];
for (let g = 0; g < res.segs.length; g++) for (const key of ['bottom', 'top', 'front', 'back']) {
  const f = res.segs[g].rep[key]; if (!f) continue;
  photos.push({ kind: 'side', w: cw, h: ch, seg: g, rep: key, t: f.t, phase: f.phase, adj: f.adj, avg: f.avg, more: Object.assign({}, f.more, res.crank ? { crankFit: { ratio: res.crank.ratio, rms: res.crank.rms, ok: res.crank.ok } } : {}), pts: FM.bodyPts(frames[f.i].lm, cw, ch, res.facing) });
}
const BIKE_FIXED = ['bb', 'saddleBack', 'saddleNose', 'stemBase', 'bar'], bikeIds = BIKE_FIXED.concat('pedal'), m0 = photos[0], k0 = m0.w / w;
// suport i okrąg korby z toru stopy na całym filmie — o ile tor jest okręgiem
if (res.crank && (res.crank.ok || res.crank.bb)) { const bb = { x: res.crank.cx * k0, y: res.crank.cy * k0, auto: true, fit: true }, q = F.pedalAt(m0.pts, bb, res.crank.r * k0); if (q) { m0.pts.bb = bb; m0.pts.pedal = { x: q.x, y: q.y, auto: true, der: true }; } }
// reszta punktów roweru: propozycja z sylwetki (rower na filmie stoi, więc jedna klatka wystarcza na wszystkie)
if (!bikeIds.every(id => m0.pts[id])) {
  const K = {}; for (const id of ['bb', 'pedal']) if (m0.pts[id] && !m0.pts[id].guess) K[id] = m0.pts[id];
  const G = F.guessBike(m0.pts, Object.assign({}, cfg, segCfg(segs[0])), m0.phase, K);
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
// rower czasowy, ręce na kierownicy bazowej: norm tułowia i rąk dla niej nie ma, zostaje noga
const BASE = { hoods: 'Kierownica bazowa', tops: 'Kierownica bazowa (góra)', drops: 'Kierownica bazowa (dół)' }, onBase = sg => style === 'tt' && !!BASE[sg.kind];
const all = segs.map((sg, k) => F.analyze(photos.map(p => p.seg === k ? { kind: p.kind, pts: p.pts, phase: p.phase, adj: p.adj, avg: p.avg, more: p.more } : { kind: 'skip' }), Object.assign({}, cfg, segCfg(sg))));
const segName = k => { const same = segs.filter(x => x.kind === segs[k].kind); return (onBase(segs[k]) ? BASE : FM.KINDS)[segs[k].kind] + (same.length > 1 ? ' ' + (same.indexOf(segs[k]) + 1) : ''); };

// położenie dłoni i biodra względem suportu (z okręgu korby), mm — do porównań między filmami
const c = res.crank, Fc = res.facing, mmPx = c ? cfg.crank / c.r : null;
// Okrąg kostki: kostka jest sztywno przy pedale, więc krąży po okręgu o promieniu korby, a goleń ma stałą długość. Szukam środka tego okręgu i długości
// goleni, przy których kostka wyliczona z kolana (przecięcie dwóch okręgów) najlepiej zgadza się z modelem pozy; klatki, na których model gubi stopę,
// liczą się słabo (koszt odporny).
const Sg = FM.signals(frames, w, h, Fc), phAll = FM.phases(Sg, FM.cycles(Sg)), BP = frames.map(f => f.lm ? FM.bodyPts(f.lm, w, h, Fc) : null);
const inSpan = s => frames.map(f => s.spans.some(([a, b]) => f.t >= a && f.t <= b));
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
    kind: s.kind, name: segName(k), style: onBase(s) ? 'kierownica bazowa — bez normy' : R.style.name, n: s.n, cadence: s.cadence, noise: s.noise, spans: s.spans,
    kneeAt: s.stat.kneeAt || 'wyprost', kneeMinExt: s.stat.kneeMinExt != null ? +s.stat.kneeMinExt.toFixed(1) : null, // kolano „na dole”: przy korbie w dół (6:00) albo — bez okręgu korby i w krótkim chwycie — największy wyprost + 3°
    // db: martwa strefa kąta (próg decyzji) — z niej biorą ją wszystkie skrypty, paski i wykrzykniki
    m: Object.fromEntries(R.metrics.filter(x => x.value != null).map(x => onBase(s) && !/^knee[BT]|^foot|^ankle/.test(x.id) ? Object.assign({}, x, { range: null, zone: null, dzone: null, norm: null, status: 'info', note: 'kierownica bazowa: bez normy' }) : x).map(x => [x.id, { v: x.value, unit: x.unit || '', status: x.zone ? { ok: 'ok', edge: 'warn', out: 'bad' }[x.zone] : x.status, zone: x.zone || null, range: x.range || null, w: x.w || null, db: x.db || null, sd: x.avg ? x.avg.sd : null, n: x.avg ? x.avg.n : null, soft: !!x.soft, note: x.note || null, norm: x.norm ? { v: x.norm.value, elbow: x.norm.elbow, zone: x.dzone } : null }])),
    hands: rel(p => (p.wrist.x - c.cx) * Fc, p => c.cy - p.wrist.y), hip: rel(p => (c.cx - p.hip.x) * Fc, p => c.cy - p.hip.y),
    ankleCircle: ankleCircleOf(s),
    // długości odcinków ciała (mediany z klatek pozycji, mm) — do modelu ruchów siodła i kierownicy (simulate.js)
    body: c && P.length ? Object.fromEntries([['thigh', 'hip', 'knee'], ['shank', 'knee', 'ankle'], ['torso', 'hip', 'shoulder'], ['upperArm', 'shoulder', 'elbow'], ['forearm', 'elbow', 'wrist']]
      .map(([n, a, b]) => [n, Math.round(FM.median(P.map(q => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y))) * mmPx)])) : null,
  };
});

// Norma kolana na dole jest najpewniej z pomiarów od krętarza, a biodro z toru kolana to środek stawu. Gdy tę różnicę u tej osoby zmierzyły naklejki, oceniam odczyt + poprawkę (v), a sam odczyt zostaje
// obok (raw): z niego jest model nogi i porównania filmów. Poprawka jest do biodra, które stawia narzędzie, więc nie do wskazanego ręcznie ani do tego z pierwszego modelu pozy.
const dotsOn = !!dots && !!(LB && LB.legs) && !(calib && calib.points.some(p => p === 'hip' || p === 'knee'));
if (dotsOn) for (const { m: { kneeBottom: x } } of positions) if (x) { x.raw = x.v; x.v += dots; if (x.range) { x.zone = F.zoneOf(x.v, x.range, x.unit, x.db); x.status = { ok: 'ok', edge: 'warn', out: 'bad' }[x.zone]; } }

// ── 2b. ruch klatka po klatce (do GIF-a, wynik.js): punkty po kalibracji i śledzeniu buta, w pikselach klatek kontrolnych ──
{
  const r1 = v => +v.toFixed(1), P2 = q => ({ x: r1(q.x * k0), y: r1(q.y * k0) });
  const ruch = { video: V.file, w: cw, h: ch, facing: Fc, crank: c ? { cx: r1(c.cx * k0), cy: r1(c.cy * k0), r: r1(c.r * k0) } : null, crankMm: cfg.crank,
    positions: segs.map((s, k) => ({ name: positions[k].name, kind: s.kind, spans: s.spans,
      kneeBottom: positions[k].m.kneeBottom ? positions[k].m.kneeBottom.v : null, kneeTop: positions[k].m.kneeTop ? positions[k].m.kneeTop.v : null,
      frames: frames.map((f, i) => ({ f, i })).filter(({ f }) => f.lm && s.spans.some(([a, b]) => f.t >= a && f.t <= b)).map(({ f, i }) => {
        const q = BP[i], o = { t: f.t, n: f.n, ph: phAll[i] === phAll[i] ? +phAll[i].toFixed(4) : null };
        for (const j of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) if (q[j]) o[j] = P2(q[j]);
        if (c) { const pd = F.pedalAt({ ankle: q.ankle, heel: q.heel, toe: q.toe }, { x: c.cx, y: c.cy }, c.r); if (pd) o.pedal = P2(pd); }
        o.knee_deg = +(180 - F.angle(q.hip, q.knee, q.ankle)).toFixed(1);
        const at = res.segs[k].crankAt; if (at && at[i] === at[i]) o.crank = +at[i].toFixed(4); // 0 — pedał u góry, 0,5 — na dole: to samo położenie, z którego silnik ma kolano przy 6:00 (naklejki.py)
        return o;
      }) })) };
  fs.writeFileSync(path.join(out, 'ruch.json'), JSON.stringify(ruch));
}

// ── 3. klatki kontrolne ──
const REP = { bottom: 'dol', top: 'gora', front: 'przod', back: 'tyl' }, REPN = { bottom: 'pedal na dole', top: 'pedal u gory', front: 'korba z przodu', back: 'korba z tylu' };
const shots = photos.map(p => ({ file: `${p.seg + 1}-${segs[p.seg].kind}-${REP[p.rep]}.png`, t: p.t, n: (frames.find(f => f.t === p.t) || {}).n, w: cw, label: `${p.seg + 1} ${segs[p.seg].kind} / ${REPN[p.rep]} / ${p.t.toFixed(1)} s`,
  pts: Object.fromEntries(Object.entries(p.pts).filter(([, q]) => q && q.x === q.x).map(([id, q]) => [id, { x: q.x, y: q.y }])), crank: c ? { cx: c.cx * k0, cy: c.cy * k0, r: c.r * k0 } : null }));
fs.writeFileSync(path.join(out, 'keyframes.json'), JSON.stringify(shots)); if (fs.existsSync(film) && opt.klatki !== 'off') py(['frames', film, path.join(out, 'keyframes.json'), shotsDir], true);

// ── 4. wynik ──
const engine = (() => { try { return fs.readFileSync(path.join(ENG, 'VERSION'), 'utf8').trim(); } catch (e) {} try { return (fs.readFileSync(path.join(ENG, '../index.html'), 'utf8').match(/\?v=([0-9a-z-]+)/) || [])[1]; } catch (e) { return null; } })();
const result = {
  engine, analyzed: new Date().toISOString().slice(0, 10),
  source: { file: V.file || path.basename(film), dur: V.dur, fps: Math.round(V.fps), w: V.w, h: V.h },
  // args: opcje tego przebiegu, lustro: film czytany w odbiciu (podwójne sprawdzenie, lustro.js)
  settings: Object.assign({ style, clipon: !!opt.clipon }, opt.grip ? { grip: opt.grip } : {}, { crank: cfg.crank, sampleFps: L.sampleFps || null }, POSE.concat('bb').some(k => opt[k] != null) ? { args: Object.fromEntries(POSE.concat('bb').filter(k => opt[k] != null).map(k => [k, opt[k]])) } : {}, process.env.BIKEFIT_LUSTRO === '1' ? { lustro: true } : {}, dotsOn ? { naklejki: dots } : {}),
  quality: { frames: frames.length, found: res.found, cycles: res.cycles, level: L.level || null, crank: c && { ratio: +c.ratio.toFixed(3), rms: +c.rms.toFixed(3), axes: c.axes == null ? null : +c.axes.toFixed(3), ok: c.ok,
    bb: c.bb ? { src: c.bb, fwd: Math.round(c.sx * mmPx * Fc), up: Math.round(-c.sy * mmPx) } : null },
    shoe: L.shoe ? { used: !!L.shoe.used, rms: L.shoe.rms == null ? null : L.shoe.rms, why: L.shoe.used ? null : L.shoe.why || null, frames: L.shoe.frames || 0, src: L.shoe.src || null } : null,
    model: L.model || 'full', mirror: !!L.mirror, limbs: LB ? Object.assign({ model: LB.model, legs: !!LB.legs, knee: LB.kneeNoise == null ? null : LB.kneeNoise }, LB.foot ? { foot: true } : {}) : null, kneeIK: L.kneeIK ? { used: !!L.kneeIK.used, why: L.kneeIK.used ? null : L.kneeIK.why || null } : null, stem: stemQ,
    calib: calib ? { frames: calib.n, fixed: calib.frames, points: calib.points, bb: { x: +calib.BB.x.toFixed(1), y: +calib.BB.y.toFixed(1) }, r: +calib.r.toFixed(1), ankleMm: calib.ankleMm } : null },
  lead: leadOf(segs), positions, verdict: [], // lead: chwyt główny; verdict: decyzja (simulate.js), po sprawdzeniu w lustrze — potwierdzona w obu przebiegach
};
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
let decision = null, noDecision = null; try { decision = SM.save(out, result, SM.decide(result, JSON.parse(JSON.stringify(shots)))); } catch (e) { noDecision = e.message; }

const lone = F.STYLES[style].bar && !opt.grip && segs.filter(s => !['aero', 'clip'].includes(s.kind)).length === 1; // jeden chwyt na filmie: nazwa „Klamki” to założenie, nie pomiar
const N = (x, d = 0) => x == null || x !== x ? '—' : F.N(x, d), q = result.quality.crank, skew = q && (q.ratio < F.CAM.lo || q.ratio > F.CAM.hi), slant = q && !skew && F.camSlack(q) > 1, fuzzy = q && q.rms > F.CAM.rms, lv = L.level, rolled = lv && Math.abs(lv.roll) >= 1.5 && (lv.sure || lv.n >= 3);
const straight = lv && `ffmpeg -i "${film}" -vf "rotate=${(-lv.roll).toFixed(1)}*PI/180" -c:v libx264 -crf 18 -an "${path.join(out, 'film-poziom.mp4')}"`;
const off = ([fwd, up]) => `${N(Math.abs(fwd * mmPx))} mm ${fwd >= 0 ? 'do przodu' : 'do tyłu'} i ${N(Math.abs(up * mmPx))} mm ${up >= 0 ? 'w górę' : 'w dół'}`;
const few = segs.filter(s => s.n < 4), blur = segs.filter(s => s.noise > 4), names = a => a.map(s => segName(segs.indexOf(s))).join(', ');
const notes = [V.read && `film urywa się po ${N(V.read)} s z ${N(V.dur)} s (plik niepełny) — policzyłem tyle, ile jest`, !q && 'okręgu korby nie udało się dopasować (stopa niewidoczna?)', skew && 'kamera stała skośnie — milimetry i kolano nad pedałem niewiarygodne', slant && `tor stopy spłaszczony: kamera lekko skośnie albo za wysoko (ok. ${N(F.camYaw(q))}°)${q.rms > 0.03 ? ' albo stopa niedokładnie widoczna' : ''} — kąty z dokładnością ±${N(2 + F.camSlack(q))}°`,
  rolled && `kamera ${lv.sure ? 'przechylona' : 'może być przechylona'} o ok. ${N(Math.abs(lv.roll), 1)}° (piony w tle) — tułów przekłamany o tyle samo, kolano nad pedałem o ok. ${N(Math.abs(lv.roll) * 11)} mm; ${lv.sure ? '' : 'sprawdź na klatce i jeśli tak, '}wyrównaj film i policz od nowa: ${straight}`, !skew && fuzzy && 'stopa rozmyta — kierunek pewny, milimetry orientacyjne', blur.length && `kolano skacze z klatki na klatkę o ok. ${N(Math.max(...blur.map(s => s.noise)))}° (${names(blur)}) — nagranie mało czytelne`,
  few.length && `mniej niż 4 obroty: ${names(few)} — za mało na średnią`, !SH && `stopa nie z buta śledzonego szablonem${L.shoe && L.shoe.why ? ` (${L.shoe.why})` : ''}`, !LB && `bez drugiego modelu pozy${L.limbs && L.limbs.why ? ` (${L.limbs.why})` : ''} — łokieć i kolano mniej pewne`, LB && LB.model !== 'rtmpose-l' && `drugi model w mniejszej wersji (${LB.model}) — punkty mniej dokładne`,
  c && !c.bb && opt.bb !== 'off' && `suport ze środka toru stopy${bbNote ? ` (${bbNote})` : ''} — bywa kilka centymetrów za bardzo z tyłu, popraw przez --bb X,Y`].filter(Boolean);
const T = [`Film ${result.source.file}: ${N(V.dur)} s, ${V.w}×${V.h}, ${N(V.fps)} kl./s; policzone ${frames.length} klatek, sylwetka na ${res.found}, obrotów ${res.cycles}`,
  q ? `Okrąg korby: spłaszczenie ${N(q.ratio, 2)} (dobre ${N(F.CAM.lo, 2)}–${N(F.CAM.hi, 2)}), rozrzut ${N(q.rms, 3)} (dobre do ${N(F.CAM.rms, 2)})${skew || slant || fuzzy ? '' : ' — pomiar pewny'}` : 'Okrąg korby: brak',
  c ? `Suport: ${H.BB_SRC[c.bb] || 'środek toru stopy'}${c.bb === 'but' && SH.src === 'but+tarcza' || c.bb === 'stopa' && resOpts.bb && resOpts.bb.ring ? ' (poziomo z tarczy na tle)' : ''}${c.bb ? `; względem toru stopy ${off([c.sx * Fc, -c.sy])}` : ''}; w klatkach kontrolnych ${N(c.cx * k0)},${N(c.cy * k0)} px` : 'Suport: brak',
  `Punkty: model pozy ${L.model === 'heavy' ? 'duży' : 'dołączony'}${L.modelNote ? ' (' + L.modelNote + ')' : ''}${L.mirror ? ', średnia z klatki i jej odbicia lustrzanego' : ''}; stopa ${SH ? `z buta śledzonego szablonem (${SH.frames} klatek, rozrzut toru ${N(SH.rms, 3)})` : (LB && LB.foot ? 'z drugiego modelu, bez śledzenia buta' : 'z modelu pozy') + (L.shoe && L.shoe.why ? ' — ' + L.shoe.why : '')}; ${LB && LB.legs ? `ręka, kolano i kostka z drugiego modelu (${LB.model}, ${LB.frames} klatek), biodro z toru kolana — ${mmPx ? `udo ${N(LB.thigh * mmPx)} mm, podudzie ${N(LB.shank * mmPx)} mm; biodro wobec pierwszego modelu ${off(LB.shift.hip)}` : 'bez skali'}` : `kolano ${L.kneeIK && L.kneeIK.used ? 'z długości uda i podudzia' : 'z modelu pozy'}; łokieć ${LB ? `i nadgarstek z drugiego modelu (${LB.model}, ${LB.frames} klatek)` : elbowIK ? `i nadgarstek mniej pewne${L.limbs && L.limbs.why ? ' (' + L.limbs.why + ')' : ''}: łokieć z długości ramienia i przedramienia (stosunek ${N(elbowIK.ratio, 2)})` : 'z modelu pozy'}`}${stemQ ? `; mostek ${stemQ.used ? 'z tła filmu' : 'z sylwetki'}` : ''}`,
  `Ustawienia: ${F.STYLES[style].name}${opt.clipon ? ', lemondka' : ''}, korba ${N(cfg.crank, 1)} mm; historia: ${hist.file || 'brak'}${dots ? `; naklejki: ${dotsOn ? `do kolana na dole dodaję ${dots > 0 ? '+' : ''}${N(dots, 1)}°` : 'poprawki nie dodaję, bo biodro nie jest tu z toru kolana albo punkty poprawiono ręcznie'}` : ''}`,
  ...(calib ? [`Kalibracja z punktów użytkownika (${calib.n} klatki): suport ${N(calib.BB.x)},${N(calib.BB.y)} px, korba ${N(calib.r, 1)} px; poprawione w ${calib.frames} klatkach: ${calib.points.join(', ')}; kostka ${calib.ankleMm} mm od osi pedału`] : []),
  ...(lone ? ['SPRAWDŹ CHWYT na klatkach: na filmie jest jeden, więc przyjmuję klamki. Dłonie na górze albo w dolnym chwycie mają inne normy — wtedy policz jeszcze raz z --grip tops albo --grip drops (z --landmarks trwa to kilka sekund).'] : []),
  ...(notes.length ? ['UWAGI DO NAGRANIA (co wtedy: references/pomiar.md): ' + notes.join('; ') + '.'] : []),
  '', `CHWYTY (średnia ± odchylenie z obrotów; ! = poza normą, ~ = tuż za nią, do progu decyzji: ${F.DEADBAND.deg}°, kolano nad pedałem ${F.DEADBAND.mm} mm; ×N = waga):`];
const ROWS = ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulderWrist', 'shoulder', 'elbow', 'foot', 'ankleRange', 'kops'];
const col = s => String(s).padStart(18);
T.push('  ' + 'pozycja'.padEnd(25) + positions.map(p => col(p.name.slice(0, 17))).join(''));
T.push('  ' + 'obroty / kadencja'.padEnd(25) + positions.map(p => col(`${p.n} / ${N(p.cadence)}`)).join(''));
const flag = x => !x.range ? '' : x.zone ? { ok: '', edge: ' ~', out: ' !' }[x.zone] : x.status !== 'ok' ? ' ~' : '';
for (const id of ROWS) if (positions.some(p => p.m[id])) {
  T.push('  ' + (F.low(id) + (F.WEIGHTS[id] ? ` ×${N(F.WEIGHTS[id], F.WEIGHTS[id] % 1 ? 1 : 0)}` : '') + (id === 'kops' ? ' mm' : '')).padEnd(25) + positions.map(p => { const x = p.m[id]; return col(x ? `${N(x.v)}${x.sd != null ? '±' + N(x.sd) : ''}${flag(x)}` : '—'); }).join(''));
  if (dotsOn && id === 'kneeBottom') T.push('  ' + `  odczyt, dodaję ${dots > 0 ? '+' : ''}${N(dots, 1)}°`.padEnd(25) + positions.map(p => col(p.m.kneeBottom ? N(p.m.kneeBottom.raw, 1) : '—')).join(''));
}
T.push('  ' + 'dłoń przed/nad suportem'.padEnd(25) + positions.map(p => col(p.hands ? `${p.hands.x} / ${p.hands.y}` : '—')).join(''));
T.push('  ' + 'biodro za/nad suportem'.padEnd(25) + positions.map(p => col(p.hip ? `${p.hip.x} / ${p.hip.y}` : '—')).join(''));
T.push('', `Klatki kontrolne (obejrzyj je przed oceną): ${shotsDir}/`, '');
if (!check) T.push(noDecision || SM.report(result, decision)); // bez lustra: po kalibracji punktami, w przebiegu odbitego filmu i w próbach
console.log(T.join('\n'));

// ── 5. to samo na odbiciu lustrzanym i — gdy się zgadza — ile przestawić ──
if (check) process.exitCode = spawnSync(process.execPath, [path.join(__dirname, 'lustro.js'), film, out].concat(fs.existsSync(lmMirror) ? ['--landmarks', lmMirror] : []), { stdio: 'inherit' }).status || 0;

// Kalibracja filmu punktami z edytora. Wszystko w pikselach klatek kontrolnych (cw × ch); punkty ciała w landmarks są
// znormalizowane (0–1), więc wracają przez podzielenie przez cw, ch. Zwraca suport, promień i opis — albo null.
function calibrate(frames, CF, facing, cw, ch, spans) {
  const ix = FM.SIDE[facing >= 0 ? 'r' : 'l'], P2 = q => ({ x: q[0], y: q[1] });
  const at = t => frames.findIndex(f => f.lm && Math.abs(f.t - t) < 0.002);
  const ok = CF.filter(f => f.points && f.changed && f.changed.length && at(f.t) >= 0);
  if (!ok.length) { console.error('Kalibracja: w punktach nie ma klatek z tego filmu (inny film albo inna próbka?).'); return null; }
  // 1) suport i promień korby z osi pedału (okrąg przez trzy punkty, przy większej liczbie — mediana z trójek)
  const peds = ok.filter(f => f.changed.includes('pedal')).map(f => P2(f.points.pedal));
  if (peds.length < 3) { console.error('Kalibracja: potrzebne osie pedału z trzech klatek (na dole, u góry, z przodu).'); return null; }
  const BB = F.pedalCircle(peds); if (!BB) return null; const r = BB.r;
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
