#!/usr/bin/env node
// Wynik analizy filmu jako jeden ruchomy obrazek w formie strony /fit/ (ustalenie właściciela, 22.12.2026): u góry chwyty z filmu, pod
// nimi film z liniami, łukami i kafelkami z normą, niżej werdykt, rekomendacje oraz kąty i normy.
//
//   node wynik.js <film> <katalog> [--saddle-h MM] [--saddle-x MM] [--bar-h MM] [--bar-x MM] [--note "Hasło: zdanie"]… [--pos 1,2]
//                 [--revs 5] [--fast 1.3] [--width 412] [--scale 1.85] [--loss 20] [--mp4 0]
//
// <katalog> to wynik analyze.js (ruch.json, result.json, keyframes.json) i simulate.py (symulacja.json). Milimetry to decyzja: plus =
// w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw; bez nich — ruchy z estymacji łącznej. Gdy decyzja jest inna niż estymacja,
// policz najpierw simulate.py z tymi samymi --saddle-h … --bar-x (z niego są kąty „po zmianach”).
// Powstaje <katalog>/wynik.gif (i wynik.mp4 z tych samych klatek) oraz <katalog>/wynik-klatki/*.png — po jednej klatce z każdego
// zatrzymania, do obejrzenia przed wysłaniem.
//
// Ruch (życzenia właściciela, 22.12.2026): w każdym chwycie pięć kolejnych typowych obrotów (najbliższych średniej). Film staje tylko
// tam, gdzie kąt jest poza normą: żółty na 1 s, z żółtą ramką kafelka, czerwony na 3 s, z czerwoną ramką i rekomendacją na zdjęciu.
// Kąt w normie nie zatrzymuje. Na kafelkach stoją średnie ze wszystkich obrotów chwytu (kąt kolana w ruchu — na żywo).
// Przy zmianach dochodzi czwarty obraz „Po zmianach”: model po przestawieniu siodła i kierownicy na zdjęciu z filmu.
// Rysuje ten sam kod co strona (look.js, tiles.js). Potrzebne: ffmpeg i @napi-rs/canvas (instaluje się samo do ~/.cache/bikefit-film).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn, spawnSync } = require('child_process');
const SKILL = path.resolve(__dirname, '..'), ENG = [path.join(SKILL, 'engine'), path.resolve(SKILL, '../../../fit/js')].find(d => fs.existsSync(path.join(d, 'look.js')));
if (!ENG) { console.error('Brak silnika (engine/ w skillu albo fit/js/ w repozytorium).'); process.exit(1); }
const F = require(path.join(ENG, 'geom.js')), FM = require(path.join(ENG, 'motion.js')), T = require(path.join(ENG, 'tiles.js')), L = require(path.join(ENG, 'look.js'));
const { palette, mapper, Gif } = require('./gif.js');
const { TL, COL } = L, D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), median = FM.median;
const die = m => { console.error(m); process.exit(1); };

const argv = process.argv.slice(2), opt = { note: [] }, files = [];
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (!a.startsWith('--')) files.push(a); else if (a === '--note') opt.note.push(argv[++i]); else opt[a.slice(2)] = argv[++i]; }
if (files.length !== 2) die('Użycie: node wynik.js <film> <katalog> [--saddle-h MM] [--saddle-x MM] [--bar-h MM] [--bar-x MM] [--note "Hasło: zdanie"]');
const [film, dir] = files.map(f => path.resolve(f)), num = (k, d) => opt[k] != null ? parseFloat(String(opt[k]).replace(',', '.')) : d;
const load = (f, need) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { if (need) die(`Brak ${f} w ${dir} — ${need}`); return null; } };
const RU = load('ruch.json', 'najpierw analyze.js'), RES = load('result.json', 'najpierw analyze.js'), KF = load('keyframes.json', 'najpierw analyze.js'), SIM = load('symulacja.json', 'najpierw simulate.py <katalog>'), LM = load('landmarks.json');
if (!RU.crank) die('Brak okręgu korby w analizie — wynik potrzebuje suportu i osi pedału.');
// Bez podwójnego sprawdzenia na filmie odbitym w lustrze nie ma wyniku (ustalenie właściciela, 22.12.2026). Po kalibracji punktami
// sprawdzenie zostaje na katalogu sprzed kalibracji. --bez-lustra 1: tylko próby skryptu; --mimo-lustra 1: przyczyna różnicy znana i opisana.
const CHK = load('lustro.json');
if (!CHK && !(RES.quality && RES.quality.calib) && opt['bez-lustra'] == null) die(`Najpierw podwójne sprawdzenie na filmie odbitym w lustrze:\n  node ${path.join(__dirname, 'lustro.js')} "${film}" "${dir}"`);
if (CHK && !CHK.ok && opt['mimo-lustra'] == null) die(`Film i jego odbicie lustrzane nie zgadzają się: ${CHK.problems.join('; ')}.\nNajpierw znajdź przyczynę na klatkach (klatki/ i lustro/klatki/), potem rób wynik.`);
const W = num('width', 412), Q = 2 * Math.round(W * num('scale', 1.85) / 2) / W, // parzysta szerokość (MP4)
  FAST = num('fast', 1.3), REVS = Math.max(1, Math.round(num('revs', 5)));

// data filmu: z nazwy pliku, potem z nagrania; bez niej — data analizy
const DATE = (() => {
  const m = path.basename(film).match(/(20\d\d)[-_.]?([01]\d)[-_.]?([0-3]\d)/), pl = a => a.slice().reverse().join('.'); if (m) return 'film ' + pl(m.slice(1));
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=creation_time', '-of', 'csv=p=0', film], { encoding: 'utf8' }), t = (r.stdout || '').match(/(20\d\d)-(\d\d)-(\d\d)/);
  return t && t[1] > '2015' ? 'film ' + pl(t.slice(1)) : 'analiza ' + pl((RES.analyzed || '').split('-'));
})();

// ── płótno i kroje ──
function canvasLib() {
  try { return require('@napi-rs/canvas'); } catch (e) {}
  const home = path.join(os.homedir(), '.cache', 'bikefit-film', 'node'), mod = path.join(home, 'node_modules', '@napi-rs', 'canvas');
  try { return require(mod); } catch (e) {}
  console.error('Instaluję @napi-rs/canvas (rysowanie obrazka, ok. 35 MB)…'); fs.mkdirSync(home, { recursive: true });
  const r = spawnSync('npm', ['i', '--no-audit', '--no-fund', '--silent', '--prefix', home, '@napi-rs/canvas@1.2.1'], { encoding: 'utf8' });
  try { return require(mod); } catch (e) { die('Nie udało się zainstalować @napi-rs/canvas: ' + ((r.stderr || r.error || '') + '').trim().split('\n').slice(-2).join(' ') + '\nBez niego zostaje wynik.py (ta sama treść w dawnym wyglądzie).'); }
}
const { createCanvas, GlobalFonts } = canvasLib(), FONTS = [path.join(SKILL, 'assets', 'fonts'), path.resolve(SKILL, '../../../fit/vendor/fonts')].find(d => fs.existsSync(d));
const FAM = { 'Saira400': 'saira-*-400-normal', 'Saira500': 'saira-*-500-normal', 'Saira600': 'saira-*-600-normal', 'SairaC': 'saira-condensed-*-700-normal' };
if (FONTS) for (const [n, f] of Object.entries(FAM)) for (const [s, x] of [['latin', ''], ['latin-ext', 'x']]) GlobalFonts.registerFromPath(path.join(FONTS, f.replace('*', s) + '.woff2'), n + x);
const fam = (w, cond) => { const n = cond ? 'SairaC' : 'Saira' + w; return `${n}, ${n}x, sans-serif`; }, font = (w, px, cond) => `${px}px ${fam(w, cond)}`;
L.env.font = (f, u) => font(f[0], f[1] * u, /Condensed/.test(f[2])); L.env.ctx = createCanvas(8, 8).getContext('2d');
const mctx = createCanvas(8, 8).getContext('2d'), tw = (f, t) => { mctx.font = f; return mctx.measureText(t).width; };

// ── decyzja ──
const best = SIM.best || {}, mv0 = best.move || {}, move = { su: num('saddle-h', mv0.saddleUp || 0), sx: num('saddle-x', -(mv0.saddleBack || 0)), bu: num('bar-h', mv0.barUp || 0), bx: num('bar-x', mv0.barFwd || 0) };
const seen = v => Math.abs(Math.round(v)) >= 3, mvT = (a, b, pa, na, pb, nb) => [seen(a) ? `${F.N(Math.abs(a))} mm ${a > 0 ? pa : na}` : '', seen(b) ? `${F.N(Math.abs(b))} mm ${b > 0 ? pb : nb}` : ''].filter(Boolean).join(', '); // ruchy do 3 mm to „zostaw” (jak strona)
const wheels = !!best.wheels, sTxt = mvT(move.su, move.sx, 'w górę', 'w dół', 'do przodu', 'do tyłu');
const bTxt = wheels ? mvT(move.bu, move.bx, 'w górę (podkładki pod mostek)', 'w dół (podkładki nad mostek)', 'dalej (dłuższy mostek)', 'bliżej (krótszy mostek)') : mvT(move.bu, move.bx, 'w górę', 'w dół', 'do przodu', 'do tyłu');
const changed = !!(sTxt || bTxt), same = [[move.su, mv0.saddleUp], [move.sx, -(mv0.saddleBack || 0)], [move.bu, mv0.barUp], [move.bx, mv0.barFwd]].every(([a, b]) => Math.abs(a - (b || 0)) < 0.6);
if (changed && !same) console.error('Uwaga: symulacja.json jest dla innego ustawienia — obrazek bez kątów „po zmianach”. Policz je: simulate.py <katalog> z tymi samymi --saddle-h … --bar-x.');
const showAfter = changed && same;

// ── pozycje: jedna na chwyt (najdłuższa), od najważniejszej ──
const want = opt.pos ? String(opt.pos).split(',').map(x => +x - 1) : null, wOf = k => FM.POS_W[k] || 1;
let PI = RES.positions.map((p, i) => i).filter(i => !want || want.includes(i)); if (!want) PI = PI.filter(i => !RES.positions.some((q, j) => j !== i && q.kind === RES.positions[i].kind && (q.n > RES.positions[i].n || (q.n === RES.positions[i].n && j < i))));
PI.sort((a, b) => wOf(RES.positions[b].kind) - wOf(RES.positions[a].kind) || a - b);
const lead = Math.max(0, RES.positions.findIndex(p => p.kind === 'hoods')), LP = RES.positions[lead], LM_ = LP.m;
const C = RU.crank, fc = RU.facing || 1, mmpx = (RU.crankMm || 172.5) / C.r, srcFps = (() => { // dokładna liczba klatek na sekundę: zaokrąglona do 0,01 myliła numer klatki o 1 po 20 s filmu
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', film], { encoding: 'utf8' }), [a, b] = (r.stdout || '').trim().replace(/,.*$/, '').split('/').map(Number), v = a / (b || 1), f0 = (LM && LM.video && LM.video.fps) || RES.source.fps || 30;
  return v > 1 && Math.abs(v - f0) < 0.02 * f0 ? v : f0; })();
const V = { add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }), mul: (a, k) => ({ x: a.x * k, y: a.y * k }), len: a => Math.hypot(a.x, a.y) };
const degOf = p => ((Math.atan2((p.x - C.cx) * fc, -(p.y - C.cy)) / D2R) + 360) % 360, ped = d => ({ x: C.cx + C.r * fc * Math.sin(d * D2R), y: C.cy - C.r * Math.cos(d * D2R) }), dA = (a, b) => ((a - b + 540) % 360) - 180;
// klatka źródła, na której policzono próbkę (pose.py: int(round(k / fps * src_fps)), zaokrąglenie do parzystej)
const pyRound = x => { const f = Math.floor(x), r = x - f; return Math.abs(r - 0.5) < 1e-9 ? f + (f % 2) : Math.round(x); };

// Model jednej pozycji: tory biodra, barku i nadgarstka oraz stopy względem osi pedału jako gładkie funkcje kąta korby (ze wszystkich
// obrotów), kolano i łokieć z długości odcinków. shift — przesunięcie do jednego obrotu, żeby linie leżały na ciele na tych klatkach.
function model(pi) {
  const J = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe', 'pedal'], S = RU.positions[pi].frames.filter(q => J.every(j => q[j])); if (S.length < 40) return null;
  const deg = S.map(q => degOf(q.pedal)), ph = Float64Array.from(deg, d => d / 360), wave = (j, rel) => { const w = ['x', 'y'].map(a => FM.wave(ph, Float64Array.from(S, q => q[j][a] - (rel ? q[rel][a] : 0)))); return d => ({ x: w[0].at(d / 360), y: w[1].at(d / 360) }); };
  const hip = wave('hip'), sh = wave('shoulder'), el = wave('elbow'), wr = wave('wrist'), an = wave('ankle', 'pedal'), he = wave('heel', 'pedal'), to = wave('toe', 'pedal');
  const len = (a, b) => median(S.map(q => F.dist(q[a], q[b]))), Lu = len('shoulder', 'elbow'), Lf = len('elbow', 'wrist'); let L1 = len('hip', 'knee'), L2 = len('knee', 'ankle');
  const far = Math.max(...Array.from({ length: 36 }, (_, i) => F.dist(hip(i * 10), V.add(ped(i * 10), an(i * 10))))); if (far > (L1 + L2) * 0.999) { const k = far / (L1 + L2) * 1.004; L1 *= k; L2 *= k; }
  const ik = (A, B, l1, l2, near) => { const d0 = F.dist(A, B) || 1e-6, d = clamp(d0, Math.abs(l1 - l2) + 1e-6, l1 + l2 - 1e-6), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), u = V.mul(V.sub(B, A), 1 / d0), m = V.add(A, V.mul(u, a)), p = { x: m.x - h * u.y, y: m.y + h * u.x }, q = { x: m.x + h * u.y, y: m.y - h * u.x }; return F.dist(p, near) < F.dist(q, near) ? p : q; };
  const Z = { x: 0, y: 0 };
  const body = (d, o) => { // o: { shift: { hip, shoulder, wrist }, dH, dW } — piksele klatek kontrolnych
    o = o || {}; const s = o.shift || {}, H0 = V.add(hip(d), s.hip || Z), S0 = V.add(sh(d), s.shoulder || Z), W0 = V.add(wr(d), s.wrist || Z), P = ped(d), A = V.add(P, an(d)); let H = H0, S1 = S0, W1 = W0;
    if (o.dH || o.dW) { H = V.add(H0, o.dH || Z); W1 = V.add(W0, o.dW || Z); S1 = ik(H, W1, F.dist(H0, S0), F.dist(S0, W0), V.add(S0, o.dH || Z)); } // tułów idzie za dłońmi, łokieć ugięty jak teraz
    const K = ik(H, A, L1, L2, { x: H.x + fc * 100, y: H.y + 60 }), E = ik(S1, W1, Lu, Lf, V.add(el(d), V.sub(S1, sh(d))));
    return { hip: H, knee: K, ankle: A, heel: V.add(P, he(d)), toe: V.add(P, to(d)), pedal: P, shoulder: S1, elbow: E, wrist: W1, bb: { x: C.cx, y: C.cy }, flex: 180 - F.angle(H, K, A) };
  };
  // próbki z numerem klatki źródła i narastającym kątem korby
  const fps = (LM && LM.sampleFps) || RES.settings.sampleFps || 20, smp = S.map((q, i) => ({ q, i, n: q.n != null ? q.n : pyRound(Math.round(q.t * fps) / fps * srcFps), deg: deg[i] })); let acc = smp[0].deg; smp.forEach((s, i) => { if (i) acc += dA(s.deg, smp[i - 1].deg); s.a = acc; });
  const kw = FM.wave(ph, Float64Array.from(S, q => q.knee_deg == null ? NaN : q.knee_deg)); // zmierzone zgięcie kolana w obrocie, średnio ze wszystkich obrotów
  return { pi, S, smp, body, L1, L2, knee: kw ? d => kw.at(d / 360) : null };
}

// Kolejne typowe obroty (do want), każdy od pedału na dole do następnego przejścia przez dół: ciągłe próbki i najmniejsza odchyłka
// stawów od średnich torów. shift(n) — przesunięcie torów na klatce n: odchyłka ciała wygładzona w czasie, bo zawodnik powoli
// zmienia miejsce na siodle; dzięki temu linie leżą na ciele także w dalszych obrotach.
function revolutions(M, want) {
  const { smp, body } = M, J = ['hip', 'shoulder', 'wrist'], ok = [], dev = smp.map(s => { const b = body(s.deg), o = {}; for (const id of J) o[id] = V.sub(s.q[id], b[id]); return o; });
  for (let i = 1; i < smp.length; i++) {
    const k = Math.floor((smp[i].a - 180) / 360); if (Math.floor((smp[i - 1].a - 180) / 360) === k || smp[i].n - smp[i - 1].n > 5) continue;
    const a0 = 180 + 360 * k; let j = i; while (j + 1 < smp.length && smp[j + 1].n - smp[j].n <= 5 && smp[j].a < a0 + 360) j++; if (smp[j].a < a0 + 360) continue;
    let e = 0; for (const id of J) { const d = dev.slice(i, j + 1).map(o => o[id]), m = { x: median(d.map(v => v.x)), y: median(d.map(v => v.y)) }; e += 2 * V.len(m) + d.reduce((q, v) => q + F.dist(v, m), 0) / d.length; } ok.push({ k, a0, i: i - 1, j, e });
  }
  let bestW = null; for (let m = Math.min(want, ok.length); m > 0 && !bestW; m--) for (let i = 0; i + m <= ok.length; i++) if (ok[i + m - 1].k - ok[i].k === m - 1 && ok.slice(i + 1, i + m).every((q, t) => q.i <= ok[i + t].j)) { const e = ok.slice(i, i + m).reduce((q, r) => q + r.e, 0); if (!bestW || e < bestW.e) bestW = { e, m, from: ok[i], to: ok[i + m - 1] }; }
  if (!bestW) return null; const { from, to, m } = bestW, R = smp.slice(from.i, to.j + 1), turn = (R[R.length - 1].n - R[0].n) / m, sg = 0.35 * turn, lo = smp.findIndex(s => s.n >= R[0].n - turn), I = []; for (let i = lo; i < smp.length && smp[i].n <= R[R.length - 1].n + turn; i++) I.push(i);
  const shift = n => { const o = {}; for (const id of J) { let w = 0, x = 0, y = 0; for (const i of I) { const g = Math.exp(-0.5 * ((smp[i].n - n) / sg) ** 2); w += g; x += g * dev[i][id].x; y += g * dev[i][id].y; } o[id] = { x: x / w, y: y / w }; } return o; };
  const mean = {}; for (const id of J) { const d = dev.slice(from.i, to.j + 1).map(o => o[id]); mean[id] = { x: median(d.map(v => v.x)), y: median(d.map(v => v.y)) }; }
  return { R, m, a0: from.a0, shift, mean };
}

// ── chwyty: model, obroty i poprawka kąta kolana na żywo ──
const val = (m, id) => m[id] && m[id].v != null ? m[id].v : null;
const many = PI.length + (showAfter ? 1 : 0) > 3, SEG = [], FLOW = many ? 12 : 17, LOSS = num('loss', many ? 26 : 20); // FLOW — ok. tyle klatek na obrót; przy wielu chwytach rzadziej i z większą stratą, żeby plik się zmieścił
for (const pi of PI) {
  const M = model(pi); if (!M) continue; const R = revolutions(M, REVS); if (!R) { console.error(`Pozycja „${RES.positions[pi].name}”: brak pełnego, ciągłego obrotu — pomijam ją na obrazku.`); continue; }
  const m = RES.positions[pi].m, B = (d, n) => M.body(d, { shift: n == null ? R.mean : R.shift(n) });
  let dTop = 0, fm = -1; for (let d = -40; d <= 40; d += 1) { const f = B((d + 360) % 360).flex; if (f > fm) { fm = f; dTop = (d + 360) % 360; } }
  // poprawka kąta na żywo: przy 6:00 i w najmocniejszym zgięciu ma być średnia z pomiaru
  const kb = val(m, 'kneeBottom'), kt = val(m, 'kneeTop'), K = M.knee || (d => B(d).flex), kM = Math.max(...Array.from({ length: 81 }, (_, i) => K((i + 320) % 360))), cb = kb != null ? kb - K(180) : 0, ct = kt != null ? kt - kM : cb, flex = d => { const w = (1 - Math.cos(d * D2R)) / 2; return K(d) + w * cb + (1 - w) * ct; };
  SEG.push({ pi, M, R, B, flex, dTop, m, kind: RES.positions[pi].kind, name: RES.positions[pi].name });
}
if (!SEG.length) die('Żadna pozycja nie ma pełnego obrotu z całą sylwetką — obrazka nie da się złożyć.');
const LS = SEG.find(s => s.pi === lead) || SEG[0];
// noga pracuje w każdym chwycie tak samo, a siodło jest jedno: do decyzji średnia z chwytów z wagą chwytu (jak simulate.py)
const legMean = id => { let s = 0, w = 0; for (const p of RES.positions) { const v = val(p.m, id); if (v != null) { s += v * wOf(p.kind); w += wOf(p.kind); } } return w ? s / w : null; };
// ocena według liczby, która stoi na kafelku (65,3° pokazane jako „65°” przy normie 55–65° jest w normie)
const lvl = (v, q, id) => { const z = F.zoneOf(Math.round(v), q.range, q.unit); if (z === 'ok') return 'ok'; if (id === 'kops') return F.excess(v, q.range, 'mm', 20) > 0 ? 'bad' : 'warn'; // z filmu ma dokładność 2–3 cm
  return q.soft ? 'info' : z === 'edge' ? 'warn' : 'bad'; };

// po zmianach: model na zdjęciu z filmu
const seat = (() => { const h = LS.B(180).hip, v = { x: h.x - C.cx, y: h.y - C.cy }; return V.mul(v, 1 / V.len(v)); })(), dH = { x: (seat.x * move.su + fc * move.sx) / mmpx, y: seat.y * move.su / mmpx }, dW = { x: fc * move.bx / mmpx, y: -move.bu / mmpx };
const aft = id => { const g = best.after || {}, f = (best.afterAsFilmed || {})[LP.name] || {}, x = f[id] != null ? f[id] : g.leg && g.leg[id] != null ? g.leg[id] : (g[LP.name] || {})[id]; return showAfter && x != null ? x : null; };
if (showAfter) SEG.push({ after: true, pi: LS.pi, M: LS.M, B: d => LS.M.body(d, { shift: LS.R.mean, dH, dW }), now: d => LS.B(d), m: LS.m, kind: 'after', name: 'Po zmianach', dTop: LS.dTop });

// ── kadr: cała sylwetka z głową, po bokach miejsce na kafelki ──
const bikePts = (KF.find(k => k.file.startsWith(`${lead + 1}-`)) || KF[0]).pts, headOf = P => { const t = F.dist(P.hip, P.shoulder), u = V.mul(V.sub(P.shoulder, P.hip), 1 / t); return { x: P.shoulder.x + u.x * 0.32 * t + fc * 0.14 * t, y: P.shoulder.y + u.y * 0.32 * t, r: 0.24 * t }; };
const all = []; for (const s of SEG) for (let d = 0; d < 360; d += 30) { const P = s.B(d), h = headOf(P); all.push(P.hip, P.wrist, P.knee, P.heel, P.toe, { x: h.x - h.r, y: h.y - h.r }, { x: h.x + h.r, y: h.y - h.r }); }
if (bikePts.saddleBack) all.push(bikePts.saddleBack); all.push({ x: C.cx, y: C.cy + C.r });
const bx0 = Math.max(0, Math.min(...all.map(p => p.x))), bx1 = Math.min(RU.w, Math.max(...all.map(p => p.x))), by0 = Math.max(0, Math.min(...all.map(p => p.y))), by1 = Math.min(RU.h, Math.max(...all.map(p => p.y)));
const SIDE = 100, HMAX = 336, k = Math.min((W - 2 * SIDE) / (bx1 - bx0), HMAX / Math.min(RU.h, 1.05 * (by1 - by0))), HS = Math.floor(Math.min(HMAX, RU.h * k) / 2) * 2, cw = W / k, ch = HS / k;
const X0 = cw < RU.w ? clamp((bx0 + bx1) / 2 - cw / 2, 0, RU.w - cw) : (RU.w - cw) / 2, Y0 = ch < RU.h ? clamp((by0 + by1) / 2 - ch / 2, 0, RU.h - ch) : (RU.h - ch) / 2;
const SW = Math.round(W * Q), SH = Math.round(HS * Q), TS = 1.06, U = TS / k; // TS — wielkość kafelków; U — pikseli klatki kontrolnej na piksel kafelka

// ── kąty na obrazie ──
const SLOT = {}; // miejsca kafelków
const chg = (a, b) => a != null && Math.abs(a - b) >= 0.5 && Math.round(a) !== Math.round(b);
const infOf = (s, id) => { const q = s.m[id]; if (!q || q.v == null || !q.range) return null; const a = aft(id), base = s.after || s.pi !== lead ? null : a; return { range: q.range, value: s.after && a != null ? a : q.v, unit: q.unit, after: chg(base, q.v) ? base : null }; };
const legAft = (s, id) => { const q = s.m[id], a = aft(id), n = SIM.now && SIM.now.leg ? SIM.now.leg[id] : null; return q && q.v != null && a != null && n != null ? q.v + a - n : null; }; // noga: zmiana z symulacji (liczonej na średniej z chwytów) dodana do kąta tego chwytu
const colOf = (s, id) => { const q = s.m[id]; if (!q || !q.range) return '#fff'; if (s.after) { const i = infOf(s, id), v = id.startsWith('knee') ? legAft(s, id) : i && i.value; if (v != null) return COL[lvl(v, q, id)]; } return COL[lvl(q.v, q, id)]; };

// ── klatki: płynne obroty; film staje tylko przy kącie poza normą ──
const STOP = { warn: 100, bad: 300 }, AT = { kneeBottom: 'bottom', kneeTop: 'top', hipTop: 'top', kops: 'front', torso: 'bottom', shoulderWrist: 'bottom', elbow: 'bottom' }; // setne sekundy; gdzie w obrocie widać dany kąt
const shown = (s, id) => { const q = s.m[id]; if (!q || q.v == null || !q.range) return null; if (!s.after) return q.v; const v = id.startsWith('knee') ? legAft(s, id) : aft(id); return v != null ? v : q.v; };
// czerwone po kolei (od najważniejszego kąta, każdy ze swoją rekomendacją), potem żółte — razem te, które widać w tym samym miejscu obrotu
function stopsOf(s) {
  const bad = [], warn = {};
  for (const id of ['kneeBottom', 'hipTop', 'kneeTop', 'torso', 'shoulderWrist', 'kops', 'elbow']) {
    const v = shown(s, id); if (v == null || (s.after && id === 'kops')) continue; const l = lvl(v, s.m[id], id), at = AT[id];
    if (l === 'bad') bad.push({ level: l, at, ids: [id] }); else if (l === 'warn') { if (warn[at]) warn[at].ids.push(id); else warn[at] = { level: l, at, ids: [id] }; }
  }
  return bad.concat(Object.values(warn));
}
for (const s of SEG) {
  const top = s.dTop < 180 ? 360 + s.dTop : s.dTop, ang = { bottom: 180, top, front: 450 }; let fr = [], m = REVS;
  if (s.after) { const n = LS.R.R[0].n; for (let i = 0; i <= REVS * FLOW; i++) fr.push({ n, a: 180 + i * 360 / FLOW, d: 100 * FAST / FLOW }); }
  else {
    const R = s.R, Z = R.R, n0 = Z[0].n, n1 = Z[Z.length - 1].n, at = n => { let i = 1; while (i < Z.length - 1 && Z[i].n < n) i++; const p = Z[i - 1], q = Z[i]; return p.a + (q.a - p.a) * (n - p.n) / Math.max(1, q.n - p.n) - R.a0 + 180; }; m = R.m;
    s.src = []; for (let n = n0; n <= n1; n++) { const a = at(n); if (a > 180 - 6 && a < 180 + 360 * m - 4) s.src.push({ n, a }); }
    const step = Math.max(1, Math.round((n1 - n0) / m / FLOW)); for (let i = 0; i < s.src.length; i += step) fr.push(Object.assign({ d: step * 100 / srcFps * FAST }, s.src[i]));
  }
  fr.forEach(f => { f.flow = true; }); fr[0].d = 80; if (Math.abs(fr[0].a - 180) < 14) fr[0].start = true;
  // pierwszy obrót bez zatrzymań, potem po jednym na obrót
  s.stops = stopsOf(s); s.stops.forEach((q, i) => {
    const a = ang[q.at] + 360 * (m > 1 ? 1 + i % (m - 1) : 0), src = s.src || fr, near = src.reduce((p, f) => Math.abs(f.a - a) < Math.abs(p.a - a) ? f : p, src[0]); let j = 0; fr.forEach((f, t) => { if (!f.stop && Math.abs(f.a - near.a) < Math.abs(fr[j].a - near.a) || fr[j].stop && f.a >= near.a && !f.stop && fr[j].a < near.a) j = t; });
    const f = { n: near.n, a: near.a, stop: q, d: STOP[q.level] }; if (fr[j].stop || fr[j].start) fr.splice(j + 1, 0, f); else fr[j] = f;
  });
  fr.forEach((f, i) => { if (f.stop || i === 0) return; const u = Math.min(...[1, 2].filter(t => fr[i + t] && fr[i + t].stop || fr[i - t] && fr[i - t].stop), 9); f.d *= u === 1 ? 1.7 : u === 2 ? 1.3 : 1; }); // ruch zwalnia przed zatrzymaniem i rusza po nim
  fr.forEach(f => { f.a = ((f.a % 360) + 360) % 360; }); s.fr = fr;
  if (opt.debug) console.error(s.name, fr.map(f => (f.stop ? 'S:' : '') + Math.round(f.a)).join(' '));
}
const vis = (d, a, on, off) => clamp((off - Math.abs(dA(d, a))) / (off - on), 0, 1);
// opis kątów przy kącie korby d; hold — zatrzymanie (na kafelku kolana stoi wtedy zmierzona średnia); f — klatka filmu: w płynnych
// obrotach (f.flow) bez biodra i kolana nad pedałem, które migałyby raz na obrót
function notesAt(s, d, hold, f) {
  const P = f ? steady(s, s.B(d, s.after ? null : f.n)) : s.B(d), N = [], calm = f && !f.stop, rr = (r, f, ...ab) => L.arcR(U, r, f, ...ab), deg = v => F.N(v) + '°', m = s.m;
  if (f && f.start) hold = 'bottom';
  const legNow = id => s.after ? legAft(s, id) : val(m, id), aftLeg = id => { if (s.after || s.pi !== lead) return null; const a = legAft(s, id); return chg(a, val(m, id)) ? a : null; };
  { const low = Math.abs(dA(d, 180)) < 90, id = low ? 'kneeBottom' : 'kneeTop', q = m[id], at = hold === (low ? 'bottom' : 'top') || Math.abs(dA(d, low ? 180 : s.dTop)) < (low ? 10 : 20), // tuż przed 6:00 noga jest o 2–3° prostsza niż na dole, więc „na dole” tylko przy samym dole
       live = s.after ? P.flex : s.flex(d), v = hold === (low ? 'bottom' : 'top') && legNow(id) != null ? legNow(id) : live;
    if (q && q.range) N.push({ id: 'knee', name: at ? (low ? 'Kolano na dole' : 'Kolano u góry') : 'Kolano', text: deg(v), color: at ? COL[lvl(v, q, id)] : '#fff', inf: { range: q.range, value: v, unit: '°', after: aftLeg(id) }, a: 1, arc: [P.knee, V.add(P.knee, V.mul(V.sub(P.knee, P.hip), 0.3)), P.ankle, rr(40, 0.35, [P.hip, P.knee], [P.knee, P.ankle])], soft: [true, false], ref: [P.knee, V.add(P.knee, V.mul(V.sub(P.knee, P.hip), 0.3))] }); }
  const add = (id, name, arc, soft, ref, a) => { const q = m[id], i = infOf(s, id); if (!i || !(a > 0)) return; N.push({ id, name, text: q.unit === 'mm' ? F.N(i.value) + ' mm' : deg(i.value), color: colOf(s, id), inf: i, arc, soft, ref, a }); };
  { const l = Math.min(84 * U, 0.5 * F.dist(P.hip, P.shoulder)), hz = { x: P.hip.x + fc * l, y: P.hip.y }; add('torso', 'Tułów', [P.hip, hz, P.shoulder, rr(62, 0.33, [P.hip, P.shoulder])], [true, false], [P.hip, hz], 1); }
  add('shoulderWrist', 'Bark do nadgarstka', [P.shoulder, P.hip, P.wrist, rr(60, 0.42, [P.shoulder, P.hip], [P.shoulder, P.wrist])], [false, true], [P.shoulder, P.wrist], 1);
  add('elbow', 'Łokieć', [P.elbow, P.shoulder, P.wrist, rr(32, 0.4, [P.elbow, P.shoulder], [P.elbow, P.wrist])], null, null, 1);
  add('hipTop', 'Biodro u góry', [P.hip, P.shoulder, P.knee, rr(36, 0.25, [P.hip, P.shoulder], [P.hip, P.knee])], null, null, 1); // kafelek stoi cały czas, łuk i odnośnik tylko przy zatrzymaniu u góry
  { const h = N.find(n => n.id === 'hipTop'); if (h && f && !(f.stop && f.stop.at === 'top')) h.bare = true; }
  if (!s.after && !calm && m.kops && m.kops.range) { const a = vis(d, 90, 14, 34), top = { x: P.pedal.x, y: P.knee.y }; if (a > 0) N.push({ id: 'kops', name: 'Kolano nad pedałem', text: (m.kops.v > 0 ? '+' : '') + F.N(m.kops.v) + ' mm', color: colOf(s, 'kops'), inf: Object.assign(infOf(s, 'kops'), { after: null }), a, p: V.mul(V.add(top, P.knee), 0.5), plumb: [P.pedal, top, P.knee] }); }
  { const kn = N.find(n => n.id === 'knee'), ko = N.find(n => n.id === 'kops'); if (kn && ko && SLOT.kops) kn.a = 1 - ko.a; }
  if (f && f.stop) for (const id of f.stop.ids) { const n = N.find(q => q.id === (id.startsWith('knee') ? 'knee' : id)); if (n) n.hl = COL[f.stop.level]; }
  for (const n of N) if (n.arc) { const [v, a, b, r] = n.arc, a1 = Math.atan2(a.y - v.y, a.x - v.x); let dd = Math.atan2(b.y - v.y, b.x - v.x) - a1; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI; const u = p => ({ x: p.x / U, y: p.y / U });
    n.p = { x: v.x + Math.cos(a1 + dd / 2) * r * U, y: v.y + Math.sin(a1 + dd / 2) * r * U }; n.wedge = { v: u(v), a1, d: dd, r, arms: [[u(a), !!(n.soft && n.soft[0])], [u(b), !!(n.soft && n.soft[1])]] }; }
  return { P, N: N.filter(n => n.a > 0.001) };
}
const uPts = P => ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe', 'bb', 'pedal'].flatMap(j => [P[j].x / U, P[j].y / U]);

// Miejsca kafelków: jedne dla całego obrazka (nie skaczą między chwytami), poza sylwetką ze wszystkich położeń korby; koniec odnośnika
// w stałym miejscu pola kąta — takim, które jest najlepsze średnio w całym obrocie.
const KNEE_W = Math.max(...['Kolano na dole', 'Kolano u góry'].map(t => L.textW(TL.fonts.name, t))) + 2 * TL.padX;
{
  const caps = []; for (const s of SEG) for (let d = 0; d < 360; d += 40) caps.push(...L.caps(s.B(d), { x: fc, y: 0 }, U)); const wt = 1 / 3; caps.forEach(c => { c.w *= wt; });
  const at = { knee: [180, 'bottom'], hipTop: [LS.dTop, 'top'], kops: [90, 'front'] }, list = [];
  for (const s of [LS, ...SEG]) for (const id of ['torso', 'shoulderWrist', 'elbow', 'knee', 'hipTop', 'kops']) if (!list.some(n => n.id === id)) { const [d, h] = at[id] || [270, null], n = notesAt(s, d, h).N.find(q => q.id === id); if (n) { L.sizeTile(n); if (id === 'knee') n.w = Math.max(n.w, KNEE_W); n.p = { x: n.p.x / U, y: n.p.y / U }; list.push(n); } }
  // układ wyjściowy (środki kafelków, części kadru) dla jazdy w lewo, w prawo — w lustrze: ręce i kolano przed zawodnikiem, reszta za nim
  const HOME = { shoulderWrist: [0.75, 0.15], hipTop: [0.85, 0.36], torso: [0.83, 0.57], elbow: [0.16, 0.3], knee: [0.28, 0.72] };
  for (const n of list) if (HOME[n.id]) n.home = { x: (X0 + (fc < 0 ? HOME[n.id][0] : 1 - HOME[n.id][0]) * cw) / U, y: (Y0 + HOME[n.id][1] * ch) / U };
  const env = { x0: X0 / U, y0: Y0 / U, x1: (X0 + cw) / U, y1: (Y0 + ch) / U, caps, pts: uPts(LS.B(180)), grid: [52, 60], all: true }, base = list.filter(n => n.id !== 'kops');
  const put = (ns, fixed) => { const at = T.place(ns, Object.assign({}, env, { fixed }), null); ns.forEach((n, i) => { SLOT[n.id] = { x: at[i].x, y: at[i].y, w: n.w, h: n.h }; }); };
  put(base, []); const ko = list.find(n => n.id === 'kops'), kn = SLOT.knee; // przy korbie z przodu kąt kolana nie ma normy — jego miejsce zajmuje wtedy „Kolano nad pedałem”
  if (ko && kn) SLOT.kops = { x: clamp(kn.x + (kn.x + kn.w / 2 < LS.B(90).knee.x / U ? kn.w - ko.w : 0), env.x0 + 6, env.x1 - 6 - ko.w), y: kn.y, w: ko.w, h: Math.max(ko.h, kn.h) }; else if (ko) put([ko], []);
}
for (const s of SEG) {
  s.aim = {};
  for (const id of Object.keys(SLOT)) {
    const G = []; for (let d = 0; d < 360; d += 15) { const { P, N } = notesAt(s, d), n = N.find(q => q.id === id); if (n && n.wedge) G.push({ n: Object.assign(n, { w: SLOT[id].w, h: SLOT[id].h, p: { x: n.p.x / U, y: n.p.y / U } }), pts: uPts(P) }); } if (!G.length) continue;
    G.forEach(g => T.ready(g.n)); const c = { x: 0, y: 0 }; for (const g of G) { c.x += g.n.fld.c.x / G.length; c.y += g.n.fld.c.y / G.length; }
    const B = T.attach({ p: c, w: SLOT[id].w, h: SLOT[id].h }, SLOT[id].x, SLOT[id].y), kx = T.stub(B); let bestE = Infinity;
    for (const q0 of G[0].n.fld.q) { let e = 0; for (const g of G) { const q = g.n.fld.q.find(z => z.f === q0.f && z.t === q0.t); e += T.endCost(g.n.wedge, q, kx, B.y, g.pts, 1e9); } if (e < bestE) { bestE = e; s.aim[id] = { B, kx, f: q0.f, t: q0.t }; } }
  }
}
const tileCache = new Map();
function tileImg(n) { let t = tileCache.get(n.key); if (t) return t; const q = Q * TS, M = 14, c = createCanvas(Math.ceil((n.w + 2 * M) * q), Math.ceil((n.h + 2 * M) * q)), x = c.getContext('2d'); x.scale(q, q); x.translate(M, M); if (n.hl) { x.save(); x.shadowColor = n.hl; x.shadowBlur = 26; x.fillStyle = n.hl; x.beginPath(); x.roundRect(0, 0, n.w, n.h, 4); x.fill(); x.restore(); x.save(); x.beginPath(); x.roundRect(0, 0, n.w, n.h, 4); x.clip(); x.clearRect(0, 0, n.w, n.h); x.restore(); }
  L.drawTile(x, n); const e = n.hl || (n.color === COL.warn || n.color === COL.bad ? n.color : null); if (e) { if (n.hl) { x.fillStyle = e; x.globalAlpha = 0.16; x.beginPath(); x.roundRect(0, 0, n.w, n.h, 4); x.fill(); x.globalAlpha = 1; } const lw = n.hl ? 2.4 : 1.1; x.strokeStyle = e; x.lineWidth = lw; x.beginPath(); x.roundRect(lw / 2, lw / 2, n.w - lw, n.h - lw, 4 - lw / 3); x.stroke(); } // ramka: cienka — kąt poza normą, gruba z poświatą — film na nim stoi
  if (tileCache.size > 200) tileCache.clear(); t = { c, M, q }; tileCache.set(n.key, t); return t; }

// Biodro, bark, łokieć i nadgarstek prawie stoją: rysuję je w ostatnim miejscu, dopóki nie odejdą o więcej niż piksel z kawałkiem —
// inaczej linie co klatkę drgałyby o ułamek piksela i cały ich brzeg trafiałby od nowa do pliku
const KEEPP = {}; let keepOf = null;
function steady(s, P) { if (keepOf !== s) { keepOf = s; for (const j in KEEPP) delete KEEPP[j]; } const lim = 1.3 / (k * Q); for (const j of ['hip', 'shoulder', 'elbow', 'wrist']) { const q = KEEPP[j]; if (q && F.dist(q, P[j]) < lim) P[j] = q; else KEEPP[j] = P[j]; } return P; }

// klatka: zdjęcie już leży na płótnie c (SW × SH), tu linie, łuki, odnośniki, sylwetka i kafelki — kolejność jak na stronie
function drawStage(c, s, f) {
  const { P, N: N0 } = notesAt(s, f.a, f.stop ? f.stop.at : null, f), pen = L.pen(c, U), { ref } = TL, bn = f.stop && f.stop.level === 'bad' ? banner(s, f.stop.ids[0], N0) : null, N = bn ? N0.filter(n => n.hl || !bn.hides(n)) : N0;
  c.save(); c.beginPath(); c.rect(0, 0, SW, SH); c.clip(); c.setTransform(k * Q, 0, 0, k * Q, -X0 * k * Q, -Y0 * k * Q); c.lineCap = 'round'; c.lineJoin = 'round';
  c.globalAlpha = 0.7; pen.ring(P.bb, C.r, ref, 0.9, [3, 5]); c.globalAlpha = 1; pen.line(P.bb, P.pedal, COL.bike, 1.3);
  if (!s.path) { s.path = []; for (let d = 0; d < 360; d += 6) s.path.push(s.B(d).ankle); } pen.path(s.path, TL.ankle, 1, [2, 5]);
  const bike = Object.assign({}, bikePts); if (s.after) for (const [ids, d] of [[['saddleBack', 'saddleNose'], dH], [['stemBase', 'bar'], dW]]) for (const id of ids) if (bike[id]) bike[id] = V.add(bike[id], d); // po zmianach: siodło i kierownica w nowym miejscu
  const segs = b => { const o = []; if (b.saddleBack && b.saddleNose) o.push(b.saddleBack, b.saddleNose); if (b.stemBase && b.bar) o.push(b.stemBase, b.bar); return o; }, bk = segs(bike);
  if (s.after) { const g = s.now(f.a); pen.ln([...segs(bikePts), g.hip, g.knee, g.knee, g.ankle, g.hip, g.shoulder, g.shoulder, g.elbow, g.elbow, g.wrist], ref, 1, [4, 4]); } // obecna pozycja — przerywaną
  if (bk.length) pen.ln(bk, COL.bike, 1.5); if (bike.saddleBack && bike.saddleNose) pen.line(P.bb, V.mul(V.add(bike.saddleBack, bike.saddleNose), 0.5), COL.bike, 0.9, [5, 5]);
  const thin = [TL.arcW, TL.leaderW];
  for (const n of N) {
    if (n.bare) continue; TL.arcW = thin[0] * (n.hl ? 2 : 1); TL.leaderW = thin[1] * (n.hl ? 1.6 : 1); // kąt, na którym film stoi — grubiej
    c.globalAlpha = n.a; if (n.ref) pen.line(n.ref[0], n.ref[1], ref, 0.9, [3, 3]);
    if (n.arc) pen.arc(n.arc[0], n.arc[1], n.arc[2], n.arc[3], n.color);
    if (n.plumb) { pen.line(n.plumb[0], n.plumb[1], n.color, 0.9, [3, 3]); pen.line(n.plumb[1], n.plumb[2], n.color, 1.3); }
    const t = SLOT[n.id], A = s.aim[n.id]; if (A) { const w = n.wedge, th = Math.abs(w.d), rc = clamp(th > 0.02 ? 4 * w.r * Math.sin(th / 2) / (3 * th) : 2 * w.r / 3, 0.45 * w.r, 0.7 * w.r) * A.t, an = w.a1 + w.d * A.f; n.end = { x: (w.v.x + Math.cos(an) * rc) * U, y: (w.v.y + Math.sin(an) * rc) * U }; pen.leader(A.B, A.kx, n.end, n.color); }
    else { const B = T.attach({ p: { x: n.p.x / U, y: n.p.y / U }, w: t.w, h: t.h }, t.x, t.y); n.end = n.p; pen.leader(B, T.stub(B), n.end, n.color); }
  }
  [TL.arcW, TL.leaderW] = thin; c.globalAlpha = 1;
  pen.ln([P.ankle, P.heel, P.heel, P.toe, P.ankle, P.toe], COL.body, TL.bodyW * 0.8, null, TL.halo2); pen.ln([P.hip, P.knee, P.knee, P.ankle, P.hip, P.shoulder, P.shoulder, P.elbow, P.elbow, P.wrist], COL.body, TL.bodyW, null, TL.halo2);
  for (const j of ['saddleBack', 'saddleNose', 'stemBase', 'bar']) if (bike[j]) pen.point(bike[j], COL.bike); pen.point(P.bb, COL.bike); pen.point(P.pedal, COL.bike);
  for (const j of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) pen.point(P[j], COL.body);
  for (const n of N) if (!n.bare) { c.globalAlpha = n.a; pen.leaderDot(n.end, n.color); }
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (const n of N) { L.sizeTile(n); const t = SLOT[n.id]; n.w = t.w; n.h = Math.max(n.h, t.h); n.key += '|' + n.w.toFixed(1) + (n.hl ? '|stop' : ''); const { c: im, M, q } = tileImg(n); c.globalAlpha = n.a; c.drawImage(im, Math.round((t.x * U - X0) * k * Q - M * q), Math.round((t.y * U - Y0) * k * Q - M * q)); }
  if (bn) { c.globalAlpha = 1; bn.draw(c); }
  c.globalAlpha = 1; c.restore();
}

// ── pasek chwytów, werdykt, rekomendacje, kąty i normy (jak panel strony) ──
const UI = { bg: '#10161e', stage: '#0b1016', tile: '#1b242e', line: '#27323e', fg: '#eef6fb', name: '#c5cfd9', muted: '#a3afbb' }, PX = 12, GAP = 6;
const text = (c, t, x, y, w, px, col, o) => { o = o || {}; c.font = font(w, px, o.cond); c.fillStyle = col; c.textAlign = o.al || 'left'; c.textBaseline = 'alphabetic'; c.fillText(t, x, y); return tw(c.font, t); };
const box = (c, x, y, w, h, r, col) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const card = (c, x, y, w, h, col) => { box(c, x, y, w, h, 4, UI.tile); if (col) { c.save(); c.beginPath(); c.roundRect(x, y, w, h, 4); c.clip(); c.fillStyle = col; c.fillRect(x, y + h - 2, w, 2); c.restore(); } };
const HEAD = 36, TH = Math.round((W - 2 * PX - (Math.max(3, SEG.length) - 1) * 8) / Math.max(3, SEG.length)), IH = Math.min(52, Math.round(TH * 0.46)), STRIP = 3 + 2 + IH + 18 + 2 + 7, YS = HEAD + STRIP;
function drawHead(c) {
  text(c, 'Bike fit', PX, 25, 700, 21, UI.fg, { cond: true });
  text(c, `${DATE} · ${RES.quality.cycles} obrotów`, W - PX, 24, 400, 12, UI.muted, { al: 'right' });
}
function drawStrip(c, cur) {
  c.fillStyle = UI.bg; c.fillRect(0, HEAD, W, STRIP); const y = HEAD + 3;
  SEG.forEach((s, i) => {
    const x = PX + i * (TH + 8), on = i === cur, h = IH + 18; c.globalAlpha = on ? 1 : 0.72;
    c.save(); c.beginPath(); c.roundRect(x, y, TH, h + 4, 4); c.clip(); c.fillStyle = UI.tile; c.fillRect(x, y, TH, h + 4); if (s.thumb) c.drawImage(s.thumb, x + 2, y + 2, TH - 4, IH); c.restore();
    const w = s.after ? '' : `×${wOf(s.kind)}`, px = Math.min(10.8, 10.8 * (TH - 12) / tw(font(400, 10.8), s.name)), nw = tw(font(400, px), s.name); text(c, s.name, x + 7, y + 2 + IH + 13, 400, px, on ? UI.fg : UI.muted);
    if (w && nw + tw(font(400, 10.8), w) + 20 < TH) text(c, w, x + TH - 7, y + 2 + IH + 13, 400, 10.8, UI.muted, { al: 'right' }); // waga chwytu, gdy jest miejsce
    if (on) { c.strokeStyle = UI.fg; c.lineWidth = 2; c.beginPath(); c.roundRect(x + 1, y + 1, TH - 2, h + 2, 3); c.stroke(); } c.globalAlpha = 1;
  });
  c.fillStyle = UI.line; c.fillRect(0, HEAD + STRIP - 1, W, 1);
}
const PAN = [['elbow', 'Łokieć'], ['hipTop', 'Biodro u góry'], ['kops', 'Kolano nad pedałem'], ['shoulder', 'Bark do łokcia'], ['kneeBottom', 'Kolano na dole'], ['kneeTop', 'Kolano u góry'], ['torso', 'Tułów'], ['shoulderWrist', 'Bark do nadgarstka'], ['ankleRange', 'Praca kostki']];
const nPos = RES.positions.filter(p => p.m.kneeBottom).length, pl = n => n === 1 ? 'chwytu' : 'chwytów';
const ANG = PAN.map(([id, name]) => {
  const q = LM_[id]; if (!q || q.v == null || !q.range) return null; const leg = id === 'kneeBottom' || id === 'kneeTop' ? legMean(id) : null, v = leg != null ? leg : q.v, a = aft(id), st = lvl(v, q, id);
  const w = q.w ? `waga ×${String(q.w).replace('.', ',')}` : '', note = id === 'elbow' ? 'sposób trzymania rąk' : id === 'shoulder' ? 'tylko do wglądu' : leg != null && nPos > 1 ? `${w} · z ${nPos} ${pl(nPos)}` : id === 'kops' && q.sd ? `±${F.N(q.sd)} mm · ${w}` : id === 'ankleRange' ? w : `${w} · ${F.EV[id] === 'b' ? 'badania' : 'praktyka'}`;
  return { id, name, v, inf: { range: q.range, value: v, unit: q.unit, after: chg(a, v) ? a : null }, st, note, txt: F.N(v) + (q.unit === 'mm' ? ' mm' : '°') };
}).filter(Boolean).sort((a, b) => ['bad', 'warn', 'info', 'ok'].indexOf(a.st) - ['bad', 'warn', 'info', 'ok'].indexOf(b.st));
function gauge(c, g, x, w, y) { // pasek z normą: gruba kreska — teraz, cienka przerywana — po zmianach (jak .gb w css/fit.css)
  const { lo0, hi0, lo, hi, tol, A, B } = L.scale(g.inf), XX = t => x + (clamp(t, A, B) - A) / (B - A) * w, z = (a, b, col, h, al) => { c.globalAlpha = al; c.fillStyle = col; c.fillRect(XX(a), y - h / 2, XX(b) - XX(a), h); c.globalAlpha = 1; };
  c.fillStyle = 'rgba(200,210,220,.3)'; c.fillRect(x, y - 0.5, w, 1); if (lo0 != null) { z(A, lo - tol, COL.bad, 1, 0.55); z(lo - tol, lo, COL.warn, 2, 1); } z(lo, hi, COL.ok, 3, 1); if (hi0 != null) { z(hi, hi + tol, COL.warn, 2, 1); z(hi + tol, B, COL.bad, 1, 0.55); }
  for (const t of [lo0, hi0]) if (t != null) { c.fillStyle = 'rgba(230,238,245,.85)'; c.fillRect(XX(t) - 0.5, y - 4, 1, 8); text(c, F.N(t) + (g.inf.unit === 'mm' ? '' : '°'), XX(t), y + 16.5, 400, 10.8, UI.muted, { al: 'center' }); }
  if (g.inf.after != null && Math.abs(XX(g.inf.after) - XX(g.inf.value)) > 0.4) { c.setLineDash([2.4, 1.8]); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(XX(g.inf.after), y - 8); c.lineTo(XX(g.inf.after), y + 8); c.stroke(); c.setLineDash([]); }
  const v = XX(g.inf.value); c.fillStyle = UI.tile; c.fillRect(v - 3.5, y - 8.5, 7, 17); c.fillStyle = '#fff'; c.fillRect(v - 2, y - 7, 4, 14);
}
const rg = (r, un) => { const u = un === 'mm' ? ' mm' : '°'; return r[0] == null ? `do ${F.N(r[1])}${u}` : r[1] == null ? `od ${F.N(r[0])}${u}` : `${F.N(r[0])}–${F.N(r[1])}${u}`.replace('–−', '…−'); };
// Rekomendacje: siodło, kierownica, ręce, co zostaje poza normą w innych chwytach i uwagi podane przez --note
const WHERE = { hoods: 'na klamkach', drops: 'w dolnym chwycie', tops: 'na kierownicy', aero: 'w aero na klamkach', clip: 'na lemondce' };
function recommendations() {
  const out = [], g = id => ANG.find(a => a.id === id), deg = v => F.N(v) + '°', un = a => a.inf.unit === 'mm' ? ' mm' : '°', cap = t => t[0].toUpperCase() + t.slice(1), and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' i ' + a[a.length - 1];
  const ch = a => a.inf.after == null ? a.txt : a.inf.unit === 'mm' ? `${F.N(a.v)} → ${F.N(a.inf.after)} mm` : `${a.txt} → ${F.N(a.inf.after)}°`, kb = g('kneeBottom'), kt = g('kneeTop'), ko = g('kops');
  if (kb) out.push({ lead: 'Siodło', lv: sTxt ? 'warn' : 'ok', t: sTxt ? `${sTxt}. Kolano na dole ${ch(kb)} (norma ${rg(kb.inf.range)})${kt && kt.inf.after != null ? `, u góry ${ch(kt)}` : ''}${ko && ko.inf.after != null && seen(move.sx) ? `, nad pedałem ${ch(ko)}` : ''}.`
    : `zostaje. Kolano na dole ${kb.txt} ${kb.st === 'ok' ? `w normie ${rg(kb.inf.range)}` : `przy normie ${rg(kb.inf.range)}`}${kt ? `, u góry ${kt.txt} (${rg(kt.inf.range)})` : ''}.` });
  // kierownica: kąty rąk do decyzji liczone przy łokciu w normie
  const to = g('torso'), sw = g('shoulderWrist'), eN = best.elbowNorm && best.elbowNorm[LP.name], ND = SIM.nowForDecision || {}, nd = ND[LP.name] || {}, NM = { hipTop: 'biodro', torso: 'tułów', shoulderWrist: 'bark do nadgarstka' };
  if (bTxt) {
    const o = []; if (showAfter) for (const id of ['hipTop', 'torso', 'shoulderWrist']) { const w = []; for (const p of RES.positions) { const q = p.m[id], a = (best.after[p.name] || {})[id], b0 = ND[p.name] && ND[p.name][id] != null ? ND[p.name][id] : ((SIM.now || {})[p.name] || {})[id]; if (q && q.range && a != null && b0 != null && F.excess(a, q.range, '°', 0) < F.excess(b0, q.range, '°', 0) && Math.round(a) !== Math.round(b0)) w.push(`${WHERE[p.kind]} ${deg(b0)} → ${deg(a)}`); } if (w.length) o.push(`${NM[id]} ${and(w)}`); }
    out.push({ lead: 'Kierownica', lv: 'warn', t: bTxt + '.' + (o.length ? ' ' + cap(o.slice(0, 2).join('; ')) + '.' : '') });
  } else if (to) out.push({ lead: 'Kierownica', lv: 'ok', t: `zostaje. Tułów ${to.txt}${sw ? ` i bark do nadgarstka ${sw.txt}` : ''} ${[to, sw].filter(Boolean).every(a => a.st === 'ok') ? 'w normie' : 'blisko normy'}${eN && nd.torso != null ? ` (przy łokciu ${deg(eN)}: ${[nd.torso, nd.shoulderWrist].filter(v => v != null).map(deg).join(' i ')})` : ''}.` });
  const el = g('elbow'); if (el && el.st === 'bad' && !best.elbowTip) out.push({ lead: 'Łokcie', lv: 'info', t: `${el.txt} przy normie ${rg(el.inf.range)}. To Twój sposób trzymania rąk, nie powód do ruszania kierownicy.` });
  // co po decyzji zostaje wyraźnie poza normą (biodro, tułów)
  const o = []; for (const id of ['hipTop', 'torso']) { const w = []; for (const p of RES.positions) { const q = p.m[id], a = showAfter ? ((best.afterAsFilmed || best.after || {})[p.name] || {})[id] : null, v = a != null ? a : q && q.v; if (q && q.range && v != null && F.zoneOf(Math.round(v), q.range, '°') === 'out') w.push({ p, t: `${WHERE[p.kind]} ${deg(v)} (${rg(q.range)})` }); } if (w.length) o.push({ id, w }); }
  if (o.length) out.push({ lead: 'Poza normą', lv: 'info', t: o.map(x => `${NM[x.id]} ${and(x.w.map(q => q.t))}`).join('; ') + '.' + (o.every(x => x.w.every(q => q.p !== LP)) ? new Set(o.flatMap(x => x.w.map(q => q.p))).size > 1 ? ' To rzadsze chwyty, nie zmieniają decyzji.' : ' To rzadszy chwyt, nie zmienia decyzji.' : '') });
  if (best.elbowTip) out.push({ lead: 'Łokcie', lv: 'warn', t: `${el ? el.txt + ', ' : ''}prawie proste. Ugnij je i rozluźnij barki; jeśli się nie da, kierownica 10 mm do tyłu.` });
  for (const n of opt.note) { const i = n.indexOf(': '); out.push(i > 0 && i < 40 ? { lead: n.slice(0, i), lv: 'info', t: n.slice(i + 2) } : { lead: '', lv: 'info', t: n }); }
  return out;
}
const glue = t => t.replace(/ → /g, '\u00A0→\u00A0').replace(/(\d) mm/g, '$1\u00A0mm').replace(/(^| |\()([a-zA-Z]) /g, '$1$2\u00A0'); // liczba z jednostką, „48° → 38°” i jednoliterowe słowa trzymają się razem
const wrap = (words, w) => { // words: [{ t, b }] → linie [[{ t, b, x }], …]
  const L_ = [[]]; let x = 0; for (const q of words) { const f = font(q.b ? 600 : 400, 12.4), ww = tw(f, q.t), sp = x ? tw(font(400, 12.4), ' ') : 0; if (x && x + sp + ww > w) { L_.push([]); x = 0; } const at = x ? x + sp : 0; L_[L_.length - 1].push({ t: q.t, b: q.b, x: at }); x = at + ww; } return L_; };
function panel(c, y0, dry) { // dry — tylko wysokość
  let y = y0 + 10; const t = (...a) => { if (!dry) text(c, ...a); }, inner = W - 2 * PX;
  t('Werdykt', PX, y + 13, 600, 14.5, UI.fg); t(changed ? 'całość naraz, potem korekty' : 'nic nie zmieniaj', PX + tw(font(600, 14.5), 'Werdykt') + 8, y + 13, 400, 12.4, UI.muted); y += 21;
  // siodło i kierownica obok siebie; gdy tekst się nie mieści — jedno pod drugim
  const vd = [['Siodło', sTxt || 'Zostaw', sTxt], ['Kierownica', bTxt || 'Zostaw', bTxt]], half = (inner - GAP) / 2, two = vd.every(v => tw(font(700, 21, true), v[1]) <= half - 20);
  vd.forEach((v, i) => { const w = two ? half : inner, x = PX + (two ? i * (half + GAP) : 0), yy = y + (two ? 0 : i * (47 + GAP)); if (dry) return; card(c, x, yy, w, 47, v[2] ? COL.warn : COL.ok); text(c, v[0], x + 10, yy + 16, 500, 12, UI.name); text(c, v[1], x + 10, yy + 38, 700, Math.max(12, Math.min(21, 21 * (w - 20) / tw(font(700, 21, true), v[1]))), '#fff', { cond: true }); }); y += two ? 47 : 94 + GAP;
  y += 12; t('Rekomendacje', PX, y + 12, 600, 14.5, UI.fg); y += 20;
  for (const r of recommendations()) {
    const Ls = wrap([...(r.lead ? (r.lead + ':').split(' ').map(s => ({ t: s, b: true })) : []), ...glue(r.t).split(' ').map(s => ({ t: s.replace(/\u00A0/g, ' ') }))], inner - 11), h = Ls.length * 16;
    if (!dry) { c.fillStyle = COL[r.lv]; c.beginPath(); c.roundRect(PX, y + 2.5, 2.5, h - 3, 1); c.fill(); Ls.forEach((ln, i) => ln.forEach(q => text(c, q.t, PX + 11 + q.x, y + 12.5 + i * 16, q.b ? 600 : 400, 12.4, q.b ? UI.fg : UI.name))); } y += h + 5;
  }
  y += 8; t('Kąty i normy', PX, y + 12, 600, 14.5, UI.fg); const okN = ANG.filter(a => a.st === 'ok').length; t(`${okN} z ${ANG.length} w zakresie`, PX + tw(font(600, 14.5), 'Kąty i normy') + 8, y + 12, 400, 12.4, UI.muted);
  if (!dry) { let x = W - PX; const lg = (s, dash) => { x -= tw(font(400, 11.4), s); text(c, s, x, y + 12, 400, 11.4, UI.muted); x -= 8; if (dash) { c.setLineDash([2.4, 1.8]); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y + 1.5); c.lineTo(x, y + 13.5); c.stroke(); c.setLineDash([]); } else { c.fillStyle = '#fff'; c.fillRect(x - 2, y + 1.5, 4, 12); } x -= 16; }; if (showAfter) { lg('po zmianach', true); lg('teraz', false); } } y += 20;
  const cols = 3, gw = (inner - (cols - 1) * GAP) / cols, gh = 88;
  ANG.forEach((g, i) => { const x = PX + (i % cols) * (gw + GAP), yy = y + Math.floor(i / cols) * (gh + GAP); if (dry) return;
    card(c, x, yy, gw, gh, g.st === 'ok' ? null : COL[g.st]); text(c, g.name, x + 9, yy + 15, 500, 11.4, g.st === 'ok' ? UI.name : UI.fg); text(c, g.txt, x + 9, yy + 36, 700, 21, '#fff', { cond: true });
    if (g.inf.after != null) { const ax = x + 9 + tw(font(700, 21, true), g.txt) + 6, a = `→ ${F.N(g.inf.after)}`, un = g.inf.unit === 'mm' ? ' mm' : '°'; text(c, un === '°' || ax + tw(font(500, 11.4), a + un) <= x + gw - 5 ? a + un : a, ax, yy + 35, 500, 11.4, UI.muted); }
    gauge(c, g, x + 9, gw - 18, yy + 49); text(c, g.note, x + 9, yy + 80, 400, 10, UI.muted); });
  return y + Math.ceil(ANG.length / cols) * (gh + GAP) - GAP + 12 - y0;
}
const HP = panel(mctx, 0, true), H = Math.ceil((YS + HS + HP) / 2) * 2, GW = SW, GH = 2 * Math.round(H * Q / 2);

// Rekomendacja do czerwonego kąta, na dole zdjęcia, gdy film na nim stoi: co zrobić (pogrubione) i jedno zdanie dlaczego
const NAME = { kneeBottom: 'Kolano na dole', kneeTop: 'Kolano u góry', hipTop: 'Biodro u góry', torso: 'Tułów', shoulderWrist: 'Bark do nadgarstka', kops: 'Kolano nad pedałem', elbow: 'Łokieć' };
function tip(s, id) {
  const q = s.m[id], leg = id.startsWith('knee'), un = q.unit === 'mm' ? ' mm' : '°', cap = t => t[0].toUpperCase() + t.slice(1), v = shown(s, id), high = q.range[1] != null && v > q.range[1];
  if (id === 'elbow') return high ? ['Ugnij łokcie.', 'Jeśli się nie da, kierownica 10 mm do tyłu.'] : [bTxt ? 'To nie wina roweru.' : 'Kierownica zostaje.', 'To sposób trzymania rąk, nie błąd.'];
  if (s.after) { const t = leg ? aft(id) : null; return t != null && F.zoneOf(Math.round(t), q.range, '°') !== 'out' ? ['Tak zostaje.', `Średnio z chwytów ${F.N(t)}°, a siodło jest jedno.`] : ['Tyle da się zrobić.', 'Dalszy ruch zepsułby ważniejsze kąty.']; }
  const nm = RES.positions[s.pi].name, a = !showAfter ? null : leg ? legAft(s, id) : id === 'kops' ? (best.after.leg || {}).kops : ((best.afterAsFilmed || {})[nm] || best.after[nm] || {})[id];
  const mv = [sTxt && `siodło ${sTxt}`, bTxt && !leg && id !== 'kops' && `kierownica ${bTxt}`].filter(Boolean).join(', '), better = a != null && F.excess(a, q.range, q.unit, 0) < F.excess(v, q.range, q.unit, 0) - 0.5;
  if (mv && (better || a == null)) return [cap(mv) + '.', better ? `Po zmianie ${F.N(a)}${un}.` : 'Kąt po zmianie pokaże następny film.'];
  const keep = mv ? 'Zmiana tego nie poprawi.' : leg || id === 'kops' ? 'Siodło zostaje.' : 'Zostaw.';
  if (id === 'kneeBottom') { const t = legMean(id); return [keep, F.zoneOf(Math.round(t), q.range, '°') !== 'out' ? `Średnio z chwytów ${F.N(t)}°, a siodło jest jedno.` : 'Sprawdź klatki i nagraj film jeszcze raz.']; }
  if (id === 'kneeTop') return [keep, 'O wysokości siodła decyduje kolano na dole.'];
  if (id === 'kops') return [keep, 'To reguła umowna, ważniejsze są kąty.'];
  return [keep, s.pi !== lead ? (mv ? 'To rzadszy chwyt.' : 'To rzadszy chwyt, nie zmienia decyzji.') : 'Poprawka zepsułaby ważniejsze kąty.'];
}
// Pasek z rekomendacją stoi na dole zdjęcia; gdy zasłoniłby mierzony kąt albo jego kafelek (kolano na dole, oś pedału) — u góry.
// Inne kafelki, na które by zaszedł, znikają na czas zatrzymania (hides).
function banner(s, id, N) {
  const q = s.m[id], v = shown(s, id), un = q.unit === 'mm' ? ' mm' : '°', [b, t] = tip(s, id), PXB = 5, w = W - 2 * PXB, head = `${NAME[id]} ${F.N(v)}${un}`, norm = `norma ${rg(q.range, q.unit)}`, wd = (t, b) => glue(t).split(' ').map(x => ({ t: x.replace(/\u00A0/g, ' '), b }));
  const Ls = wrap([...wd(b, true), ...wd(t)], w - 26), h = 36 + Ls.length * 16, Y = y => (y - Y0) * k, tile = n => { const z = SLOT[n.id]; return { y0: Y(z.y * U), y1: Y((z.y + Math.max(n.h || 0, z.h)) * U) }; };
  const own = N.find(n => n.hl), need = own ? [...(own.arc ? own.arc.slice(0, 3) : own.plumb || []).map(p => ({ y0: Y(p.y) - 5, y1: Y(p.y) + 5 })), tile(own)] : [], hit = y => need.filter(r => r.y1 > y - 3 && r.y0 < y + h + 3).length, low = HS - h - PXB, y = hit(low) > hit(PXB) ? PXB : low;
  return { hides: n => { const z = tile(n); return z.y1 > y - PXB && z.y0 < y + h + PXB; }, draw: c => {
    c.save(); c.setTransform(Q, 0, 0, Q, 0, 0); c.fillStyle = UI.bg; c.fillRect(0, y - PXB, W, h + 2 * PXB); // tło jak panel, żeby spod paska nic nie wystawało
    c.strokeStyle = COL.bad; c.lineWidth = 2; c.beginPath(); c.roundRect(PXB + 1, y + 1, w - 2, h - 2, 4.5); c.stroke(); c.fillStyle = COL.bad; c.fillRect(PXB + 1, y + 4, 5, h - 8);
    text(c, head, PXB + 15, y + 23, 700, 19, '#fff', { cond: true }); text(c, norm, PXB + 15 + tw(font(700, 19, true), head) + 9, y + 23, 400, 12.4, UI.muted);
    Ls.forEach((ln, i) => ln.forEach(x => text(c, x.t, PXB + 15 + x.x, y + 41 + i * 16, x.b ? 600 : 400, 12.4, x.b ? UI.fg : UI.name))); c.restore(); } };
}

// ── klatki z filmu: ffmpeg czyta po kolei (te same numery klatek, na których liczył model) i zapisuje wycinek do pliku roboczego ──
function frames() {
  const need = [...new Set(SEG.flatMap(s => s.fr.map(f => f.n)))].sort((a, b) => a - b), kw = RES.source.w / RU.w, even = v => Math.round(v), x = even(X0 * kw), y = even(Y0 * kw), w = even(cw * kw), h = even(ch * kw), pad = x < 0 || y < 0 || x + w > RES.source.w || y + h > RES.source.h;
  const crop = pad ? `pad=${Math.max(w, RES.source.w)}:${Math.max(h, RES.source.h)}:${Math.max(0, -x)}:${Math.max(0, -y)}:0x0b1016,crop=${w}:${h}:${Math.max(0, x)}:${Math.max(0, y)}` : `crop=${w}:${h}:${x}:${y}`;
  // wybór klatek przedziałami (n od–do co krok), żeby wyrażenie było krótkie
  const runs = []; for (const n of need) { const r = runs[runs.length - 1]; if (r && (r.b === r.a || n - r.b === r.s)) { r.s = n - r.b; r.b = n; } else runs.push({ a: n, b: n, s: 1 }); }
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'bikefit-')), file = path.join(td, 'klatki.rgb'), N3 = SW * SH * 3;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', film, '-an', '-sn', '-vf', `select='${runs.map(q => q.s > 1 ? `between(n\\,${q.a}\\,${q.b})*not(mod(n-${q.a}\\,${q.s}))` : `between(n\\,${q.a}\\,${q.b})`).join('+')}',${crop},scale=${SW}:${SH}:flags=area,format=rgb24`, '-fps_mode', 'passthrough', '-frames:v', String(need.length), '-f', 'rawvideo', file], { maxBuffer: 1 << 26 });
  if (r.status !== 0) die('ffmpeg nie odczytał filmu: ' + (r.stderr || r.error || '').toString().trim().split('\n').slice(-3).join('\n'));
  const got = Math.floor(fs.statSync(file).size / N3); if (got < need.length) die(`ffmpeg oddał ${got} z ${need.length} klatek — film krótszy niż analiza?`);
  const fd = fs.openSync(file, 'r'), ix = new Map(need.map((n, i) => [n, i])), b = Buffer.allocUnsafe(N3);
  return { get: n => { fs.readSync(fd, b, 0, N3, ix.get(n) * N3); const o = new Uint8ClampedArray(SW * SH * 4); for (let i = 0, j = 0; i < N3; i += 3, j += 4) { o[j] = b[i]; o[j + 1] = b[i + 1]; o[j + 2] = b[i + 2]; o[j + 3] = 255; } return o; }, close: () => { fs.closeSync(fd); fs.rmSync(td, { recursive: true, force: true }); } };
}
// Czyste tło jednego chwytu: mediana kilkunastu klatek. Co się nie rusza (ściana, rower, środek tułowia), bierze z niego wartość co do
// piksela, więc GIF zapisuje tylko to, co się rusza, ściana nie migocze, a za nogą nie zostają smugi.
function plate(list) {
  const m = list.length, h = m >> 1, o = new Uint8ClampedArray(list[0].length), v = new Uint8Array(m);
  for (let i = 0; i < o.length; i++) { if ((i & 3) === 3) { o[i] = 255; continue; } for (let k = 0; k < m; k++) { const x = list[k][i]; let j = k - 1; while (j >= 0 && v[j] > x) { v[j + 1] = v[j]; j--; } v[j + 1] = x; } o[i] = v[h]; }
  return o;
}
const NP = () => new Uint16Array(SW * SH), T1 = NP(), T2 = NP(), DF = new Uint8Array(SW * SH);
function diff(a, b, sum) { // różnica koloru i jej suma w oknie 5×5
  const w = SW, h = SH, n = w * h; for (let i = 0, j = 0; i < n; i++, j += 4) { const x = Math.abs(a[j] - b[j]), y = Math.abs(a[j + 1] - b[j + 1]), z = Math.abs(a[j + 2] - b[j + 2]); DF[i] = x > y ? (x > z ? x : z) : y > z ? y : z; }
  for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = 0; x < w + 2; x++) { if (x < w) s += DF[o + x]; if (x >= 5) s -= DF[o + x - 5]; if (x >= 2) T1[o + x - 2] = s; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = 0; y < h + 2; y++) { if (y < h) s += T1[y * w + x]; if (y >= 5) s -= T1[(y - 5) * w + x]; if (y >= 2) sum[(y - 2) * w + x] = s; } }
}
// klatka: tło tam, gdzie obraz się od niego nie różni; reszta z filmu, a gdzie prawie nic się nie zmieniło — jak na poprzedniej klatce.
// moving[i] = 1: piksel z filmu (rysowany bez rozpraszania, żeby plik był mniejszy)
// soft: w płynnym obrocie klatkę widać 0,1 s, więc to, co się rusza, lekko wygładzam (3×3) — plik jest o jedną czwartą mniejszy
function settleFrame(cur, bg, prev, moving, soft) {
  const n = SW * SH, o = new Uint8ClampedArray(cur); diff(cur, bg, T2); for (let i = 0; i < n; i++) moving[i] = T2[i] > 25 * 7 || DF[i] > 34 ? 1 : 0;
  if (soft) { const w = SW * 4; for (let y = 1, i = SW; y < SH - 1; y++) for (let x = 0; x < SW; x++, i++) if (moving[i] && x && x < SW - 1) { const j = i * 4; for (let q = j; q < j + 3; q++) o[q] = (cur[q - w - 4] + cur[q - w] + cur[q - w + 4] + cur[q - 4] + 2 * cur[q] + cur[q + 4] + cur[q + w - 4] + cur[q + w] + cur[q + w + 4]) / 10; } }
  if (prev) { diff(cur, prev, T2); for (let i = 0, j = 0; i < n; i++, j += 4) if (moving[i] && T2[i] <= 25 * 6 && DF[i] <= 24) { o[j] = prev[j]; o[j + 1] = prev[j + 1]; o[j + 2] = prev[j + 2]; } }
  for (let i = 0, j = 0; i < n; i++, j += 4) if (!moving[i]) { o[j] = bg[j]; o[j + 1] = bg[j + 1]; o[j + 2] = bg[j + 2]; }
  return o;
}

(async () => {
  const t0 = Date.now(), FR = frames(), cv = createCanvas(GW, GH), c = cv.getContext('2d'), st = createCanvas(SW, SH), sc = st.getContext('2d'), put = (ctx, d) => { const im = ctx.createImageData(SW, SH); im.data.set(d); ctx.putImageData(im, 0, 0); };
  // miniatury chwytów: górna część kadru z klatki z pedałem na dole
  const tc = createCanvas(SW, SH), tx = tc.getContext('2d'); for (const s of SEG) { put(tx, FR.get(s.fr[0].n)); const t = createCanvas(Math.round((TH - 4) * Q), Math.round(IH * Q)), a = t.width / t.height, w = Math.min(SW, SH * a), h = w / a, y = clamp((by0 - Y0) * k * Q - 6, 0, SH - h), x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(tc, (SW - w) / 2, y, w, h, 0, 0, t.width, t.height); s.thumb = t; }
  c.scale(Q, Q); c.fillStyle = UI.bg; c.fillRect(0, 0, W, H); drawHead(c); panel(c, YS + HS); drawStrip(c, 0);
  // „po zmianach” — przyciemnione zdjęcie
  const dim = d => { const o = new Uint8ClampedArray(d.length); for (let i = 0; i < d.length; i += 4) { o[i] = d[i] * 0.5 + 5; o[i + 1] = d[i + 1] * 0.5 + 7; o[i + 2] = d[i + 2] * 0.5 + 10; o[i + 3] = 255; } return o; };
  for (const s of SEG) { if (s.after) { s.bg = dim(FR.get(s.fr[0].n)); continue; } const u = [...new Set(s.fr.map(f => f.n))]; s.bg = plate(Array.from({ length: Math.min(13, u.length) }, (_, i, a) => FR.get(u[Math.floor(i * u.length / Math.min(13, u.length))]))); }
  const stages = SEG.flatMap((s, si) => s.fr.map(f => ({ si, f, s }))), moving = new Uint8Array(SW * SH); let prev = null;
  const shot = g => { if (g.s.after) { moving.fill(0); prev = g.s.bg; } else prev = settleFrame(FR.get(g.f.n), g.s.bg, g.f === g.s.fr[0] ? null : prev, moving, g.f.flow && !g.f.start); put(sc, prev); drawStage(sc, g.s, g.f); return sc.getImageData(0, 0, SW, SH).data; };
  // paleta z całości: panel i pasek raz, klatki co kilka
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), page = c.getImageData(0, 0, GW, GH).data, smp = [{ data: page, w: 0.5, step: 3 }]; for (let i = 0; i < stages.length; i += Math.max(1, Math.floor(stages.length / 14))) smp.push({ data: shot(stages[i]), w: 1, step: 5 }); prev = null;
  const pal = palette(smp, ['#10161e', '#1b242e', '#0b1016', '#27323e', '#eef6fb', '#ffffff', '#c5cfd9', '#a3afbb', COL.ok, COL.warn, COL.bad, COL.bike, COL.info].map(hex), 255), map = mapper(pal), BAY = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  // rozpraszanie w stałym wzorze (nie migocze) tylko na nieruchomym tle; na kafelkach, w panelu i na tym, co się rusza, bez niego
  const tileMask = new Uint8Array(SW * SH); for (const t of Object.values(SLOT)) { const x0 = Math.floor((t.x * U - X0) * k * Q), y0 = Math.floor((t.y * U - Y0) * k * Q); for (let y = Math.max(0, y0); y < Math.min(SH, y0 + t.h * TS * Q); y++) for (let x = Math.max(0, x0); x < Math.min(SW, x0 + t.w * TS * Q); x++) tileMask[y * SW + x] = 1; }
  const AMP = num('dither', 6), index = (d, w, h, dith) => { const o = new Uint8Array(w * h); for (let y = 0, i = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, i++, j += 4) { if (dith && !tileMask[i] && !moving[i]) { const q = (BAY[(y & 7) << 3 | x & 7] - 31.5) / 64 * AMP, r = d[j] + q, g = d[j + 1] + q, b = d[j + 2] + q; o[i] = map(r < 0 ? 0 : r > 255 ? 255 : r | 0, g < 0 ? 0 : g > 255 ? 255 : g | 0, b < 0 ? 0 : b > 255 ? 255 : b | 0); } else o[i] = map(d[j], d[j + 1], d[j + 2]); } return o; };
  const scr = index(page, GW, GH, false), seenC = new Uint8Array(GW * GH), sy = Math.round(YS * Q), gif = new Gif(GW, GH, pal, LOSS), kd = path.join(dir, 'wynik-klatki'); fs.rmSync(kd, { recursive: true, force: true }); fs.mkdirSync(kd, { recursive: true });
  let mp4 = null, flow = () => {}; if (opt.mp4 !== '0') { mp4 = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${GW}x${GH}`, '-r', '25', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'wynik.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] }); mp4.stdin.on('error', () => flow()); mp4.stdin.on('drain', () => flow()); mp4.on('close', () => flow()); }
  let cur = 0, clock = 0, sent = 0, n = 0, wasStop = false;
  for (const g of stages) {
    g.px = shot(g); if (g.si !== cur) { cur = g.si; c.setTransform(Q, 0, 0, Q, 0, 0); drawStrip(c, cur); }
    { const im = c.createImageData(SW, SH); im.data.set(g.px); c.putImageData(im, 0, sy); }
    // zmienione piksele: pasek chwytów przy zmianie, scena zawsze
    const reg = n === 0 ? null : { y0: g.f === SEG[g.si].fr[0] ? Math.round(HEAD * Q) : sy, y1: sy + SH }, ix = index(g.px, SW, SH, true);
    if (!reg) { scr.set(ix, sy * GW); seenC.set(scr); gif.add(seenC, 0, 0, GW, GH, g.f.d, LOSS / 3); } // pierwsza klatka zostaje pod spodem do końca — dokładniej
    else {
      let part = ix, py = sy; if (reg.y0 < sy) { const s2 = index(c.getImageData(0, reg.y0, GW, sy - reg.y0).data, GW, sy - reg.y0, false); part = new Uint8Array(s2.length + ix.length); part.set(s2); part.set(ix, s2.length); py = reg.y0; }
      const ph = part.length / GW; let x0 = GW, x1 = -1, yA = ph, yB = -1; for (let y = 0, i = 0; y < ph; y++) for (let x = 0; x < GW; x++, i++) if (part[i] !== scr[(py + y) * GW + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < yA) yA = y; yB = y; }
      if (x1 < 0) { x0 = x1 = 0; yA = yB = 0; } const w = x1 - x0 + 1, h = yB - yA + 1, o = new Uint8Array(w * h), kp = new Uint8Array(w * h), un = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, v = part[(yA + y) * GW + x0 + x], q = (py + yA + y) * GW + x0 + x, t = (py + yA + y - sy) * GW + x0 + x; if (t < 0 || tileMask[t]) kp[i] = 1; un[i] = seenC[q]; if (v === scr[q]) o[i] = 255; else { o[i] = v; scr[q] = v; } }
      gif.add(o, x0, py + yA, w, h, g.f.d, reg.y0 < sy || wasStop ? LOSS / 3 : g.f.stop ? LOSS / 2 : LOSS * 1.4, kp, un); // dokładniej to, co zostaje na dłużej: tło nowego chwytu, zatrzymanie i obraz zaraz po nim
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (o[i] !== 255) seenC[(py + yA + y) * GW + x0 + x] = o[i]; // seenC — kolory naprawdę na ekranie, scr — te, które miały być
    }
    if (g.f.stop || (g.f === SEG[g.si].fr[0] && !SEG[g.si].stops.length)) fs.writeFileSync(path.join(kd, `${g.si + 1}-${SEG[g.si].kind}-${g.f.stop ? `${g.f.stop.level === 'bad' ? 'czerwony' : 'zolty'}-${g.f.stop.ids.join('+')}` : 'w-normie'}.png`), cv.toBuffer('image/png'));
    if (mp4) { clock += g.f.d; const need = Math.round(clock / 4) - sent, raw = Buffer.from(c.getImageData(0, 0, GW, GH).data.buffer); for (let i = 0; i < need && mp4.exitCode == null; i++) if (!mp4.stdin.write(raw)) await new Promise(r => { flow = r; }); sent += need; }
    n++; g.px = null; wasStop = !!g.f.stop;
  }
  FR.close(); const buf = gif.end(), dst = path.join(dir, 'wynik.gif'); fs.writeFileSync(dst, buf); if (mp4) { mp4.stdin.end(); await new Promise(r => mp4.on('close', r)); }
  // Telefon nie otwierał GIF-a 5,1 MB, a 3,3 i 4,2 MB otwierał: przy wielu chwytach rysuję jeszcze raz, odpowiednio mniejszy.
  if (buf.length > 4.6e6 && opt.scale == null) {
    const s = Math.max(1.3, 1.85 * Math.pow(4.3e6 / buf.length, 2 / 3)).toFixed(2); console.error(`(${(buf.length / 1e6).toFixed(1)} MB to za dużo na telefon — rysuję jeszcze raz w skali ${s})`);
    process.exitCode = require('child_process').spawnSync(process.execPath, [__filename, ...process.argv.slice(2), '--scale', s], { stdio: 'inherit' }).status || 0; return;
  }
  const dur = stages.reduce((a, g) => a + g.f.d, 0) / 100;
  console.log(`${dst}  ${(buf.length / 1e6).toFixed(1)} MB, ${GW}×${GH}, ${n} klatek, ${dur.toFixed(1)} s${mp4 ? '\n' + path.join(dir, 'wynik.mp4') + '  ' + (fs.statSync(path.join(dir, 'wynik.mp4')).size / 1e6).toFixed(1) + ' MB' : ''}\nDo obejrzenia przed wysłaniem: ${kd}/`);
  console.log(`Decyzja: siodło ${sTxt || 'zostaw'}; kierownica ${bTxt || 'zostaw'}`);
  console.log(`Zatrzymania: ${SEG.map(s => `${s.name} — ${s.stops.map(q => `${q.ids.map(id => `${NAME[id].toLowerCase()} ${F.N(shown(s, id))}${s.m[id].unit === 'mm' ? ' mm' : '°'}`).join(' i ')} (${q.level === 'bad' ? 'czerwony, 3 s: ' + tip(s, q.ids[0]).join(' ') : 'żółty, 1 s'})`).join('; ') || 'brak, wszystko w normie'}`).join(' | ')}`);
  for (const s of SEG) { const a = s.B(180), b = s.B(s.dTop); console.log(`  ${s.name}: ${s.after ? '' : `${s.R.m} ${s.R.m === 1 ? 'obrót' : s.R.m < 5 ? 'obroty' : 'obrotów'} od ${(s.fr[0].n / srcFps).toFixed(1)} s filmu; `}linie przy 6:00 — kolano ${a.flex.toFixed(1)}°${s.after ? '' : ` (pomiar ${val(s.m, 'kneeBottom') == null ? '—' : val(s.m, 'kneeBottom').toFixed(1)}°)`}, u góry ${b.flex.toFixed(1)}°${s.after ? '' : ` (${val(s.m, 'kneeTop') == null ? '—' : val(s.m, 'kneeTop').toFixed(1)}°)`}, tułów ${(Math.atan2(-(a.shoulder.y - a.hip.y), fc * (a.shoulder.x - a.hip.x)) / D2R).toFixed(1)}°, łokieć ${F.angle(a.shoulder, a.elbow, a.wrist).toFixed(1)}°`); }
  console.error(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
})().catch(e => die(e.stack || String(e)));
