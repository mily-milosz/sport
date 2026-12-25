#!/usr/bin/env node
// Wynik analizy filmu w formie strony /fit/ (ustalenie właściciela, 22.12.2026): u góry chwyty z filmu, pod nimi film z liniami, łukami i kafelkami
// z normą, niżej werdykt, rekomendacje oraz kąty i normy.
//
//   node wynik.js <film> <katalog> [--note "Hasło: zdanie"]… [--history PLIK] [--compare 0] [--pos 1,2]
//                 [--gif 1] [--mp4 1] [--revs 5] [--fast 1.3] [--width 412] [--scale 1.85] [--loss 20]
//
// <katalog> to wynik analyze.js. Decyzję i kąty po zmianach bierze z symulacja.json; gdy ma być inna niż z rachunku, policz ją najpierw:
// simulate.js <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM.
// Powstaje <katalog>/wynik.html: strona do dotykania z filmem w środku (dotyk.js; prośba właściciela, 25.12.2026). Wybór chwytu, korba kręcona palcem, siodło
// i kierownica przestawiane strzałkami, porównanie z poprzednim filmem z historii (--compare 0 je wyłącza).
// Z --gif 1 dochodzi <katalog>/wynik.gif, ten sam wynik jako ruchomy obrazek (z --mp4 1 także wynik.mp4), oraz <katalog>/wynik-klatki/*.png — po jednej
// klatce z każdego zatrzymania, do obejrzenia przed wysłaniem. Dalej o obrazku:
//
// Ruch (życzenia właściciela, 22.12.2026): w każdym chwycie pięć kolejnych typowych obrotów (najbliższych średniej). Film staje tylko
// tam, gdzie kąt jest poza normą: żółty na 3 s, z żółtą ramką kafelka, czerwony na 7 s, z czerwoną ramką i rekomendacją na zdjęciu.
// Kąt w normie nie zatrzymuje. Na kafelkach stoją średnie ze wszystkich obrotów chwytu (kąt kolana w ruchu — na żywo).
// Przy zmianach dochodzi czwarty obraz „Po zmianach”: model po przestawieniu siodła i kierownicy na zdjęciu z filmu.
// Rysuje ten sam kod co strona (look.js, tiles.js). Potrzebne: ffmpeg i @napi-rs/canvas (instaluje się samo do ~/.cache/bikefit-film).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn, spawnSync } = require('child_process');
const SKILL = path.resolve(__dirname, '..'), ENG = [path.join(SKILL, 'engine'), path.resolve(SKILL, '../../../fit/js')].find(d => fs.existsSync(path.join(d, 'look.js')));
if (!ENG) { console.error('Brak silnika (engine/ w skillu albo fit/js/ w repozytorium).'); process.exit(1); }
const F = require(path.join(ENG, 'geom.js')), FM = require(path.join(ENG, 'motion.js')), FP = require(path.join(ENG, 'plan.js')), L = require(path.join(ENG, 'look.js')), FR_ = require(path.join(ENG, 'ride.js'));
const { palette, mapper, Gif } = require('./gif.js');
const { COL } = L, D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), median = FM.median;
const die = m => { console.error(m); process.exit(1); };

const argv = process.argv.slice(2), opt = { note: [] }, files = [], FLAG = ['bez-lustra', 'mimo-lustra', 'debug'], PICT = ['gif', 'mp4', 'revs', 'fast', 'width', 'scale', 'loss', 'dither'], KNOWN = ['note', 'pos', 'history', 'compare', ...PICT];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], k = a.slice(2); if (!a.startsWith('--')) files.push(a); else if (FLAG.includes(k)) { opt[k] = true; if (argv[i + 1] === '1') i++; }
  else if (/^(saddle|bar)-[hx]$/.test(k)) die('Milimetry podaje się w simulate.js — policz tam ustawienie, a potem zrób wynik bez nich.'); else if (!KNOWN.includes(k) || i + 1 >= argv.length) die(`Nieznana opcja albo brak wartości: ${a}`); else if (k === 'note') opt.note.push(argv[++i]); else opt[k] = argv[++i];
}
if (files.length !== 2) die('Użycie: node wynik.js <film> <katalog> [--note "Hasło: zdanie"]… [--gif 1]');
const GIF = PICT.some(k => opt[k] != null && opt[k] !== '0'); // obrazek tylko na życzenie; opcje obrazka też go włączają
const [film, dir] = files.map(f => path.resolve(f)), num = (k, d) => opt[k] != null ? parseFloat(String(opt[k]).replace(',', '.')) : d;
const load = (f, need) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { if (need) die(`Brak ${f} w ${dir} — ${need}`); return null; } };
// Bez podwójnego sprawdzenia na filmie odbitym w lustrze nie ma wyniku (ustalenie właściciela, 22.12.2026). Po kalibracji punktami sprawdzenie
// zostaje na katalogu sprzed kalibracji. --bez-lustra: tylko próby skryptu; --mimo-lustra: przyczyna różnicy znana i opisana.
const RES = load('result.json', 'najpierw analyze.js'), CHK = load('lustro.json');
if (!CHK && !(RES.quality && RES.quality.calib) && !opt['bez-lustra']) die(`Najpierw podwójne sprawdzenie na filmie odbitym w lustrze:\n  node ${path.join(__dirname, 'lustro.js')} "${film}" "${dir}"`);
if (CHK && !CHK.ok && !opt['mimo-lustra']) die(`Film i jego odbicie lustrzane nie zgadzają się: ${CHK.problems.join('; ')}.\nNajpierw znajdź przyczynę na klatkach (klatki/ i lustro/klatki/), potem rób wynik.`);
const RU = load('ruch.json', 'najpierw analyze.js'), KF = load('keyframes.json', 'najpierw analyze.js'), SIM = load('symulacja.json', 'najpierw simulate.js <katalog>'), LM = load('landmarks.json');
if (!RU.crank) die('Brak okręgu korby w analizie — wynik potrzebuje suportu i osi pedału.');
// czy to ten film: dwa nagrania o podobnych nazwach dostałyby cudze linie
for (const t of ['ffprobe', 'ffmpeg']) { const r = spawnSync(t, ['-version']); if (r.error && r.error.code === 'ENOENT') die(`Nie ma programu ${t}, a bez niego nie wytnę klatek z filmu. Zainstaluj: apt-get install -y ffmpeg (macOS: brew install ffmpeg) i uruchom to polecenie jeszcze raz — pomiar i decyzja są już gotowe. Gdy się nie da, podaj decyzję słowami i pokaż klatki z ${path.join(dir, 'klatki')}/.`); }
if (!fs.existsSync(film)) die('Nie ma pliku: ' + film);
const PROBE = (() => { const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate:format=duration', '-of', 'json', film], { encoding: 'utf8' }); try { const j = JSON.parse(r.stdout), s = j.streams[0], [a, b] = s.avg_frame_rate.split('/').map(Number); return { w: s.width, h: s.height, fps: a / (b || 1), dur: +j.format.duration }; } catch (e) { return die('Nie umiem odczytać filmu: ' + film); } })();
{ const s = RES.source, turned = PROBE.w === s.h && PROBE.h === s.w; if (!turned && (PROBE.w !== s.w || PROBE.h !== s.h)) die(`To nie jest film z tej analizy: ma ${PROBE.w}×${PROBE.h}, a policzony był ${s.file} ${s.w}×${s.h}.`); if (s.dur && Math.abs(PROBE.dur - s.dur) > 1.5) console.error(`Uwaga: film trwa ${PROBE.dur.toFixed(1)} s, a policzony (${s.file}) ${s.dur} s — sprawdź, czy to to samo nagranie.`); }
const W = num('width', 412), FAST = num('fast', 1.3), REVS = Math.max(1, Math.round(num('revs', 5)));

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
  try { return require(mod); } catch (e) { die('Nie udało się zainstalować @napi-rs/canvas: ' + ((r.stderr || r.error || '') + '').trim().split('\n').slice(-2).join(' ') + '\nBez niego GIF-a nie będzie: podaj decyzję słowami i pokaż klatki kontrolne z ' + path.join(dir, 'klatki') + '/.'); }
}
const { createCanvas, GlobalFonts } = GIF ? canvasLib() : {}, FONTS = [path.join(SKILL, 'assets', 'fonts'), path.resolve(SKILL, '../../../fit/vendor/fonts')].find(d => fs.existsSync(d));
const FAM = { 'Saira400': 'saira-*-400-normal', 'Saira500': 'saira-*-500-normal', 'Saira600': 'saira-*-600-normal', 'SairaC': 'saira-condensed-*-700-normal' };
if (GIF && FONTS) for (const [n, f] of Object.entries(FAM)) for (const [s, x] of [['latin', ''], ['latin-ext', 'x']]) GlobalFonts.registerFromPath(path.join(FONTS, f.replace('*', s) + '.woff2'), n + x);
const fam = (w, cond) => { const n = cond ? 'SairaC' : 'Saira' + w; return `${n}, ${n}x, sans-serif`; }, font = (w, px, cond) => `${px}px ${fam(w, cond)}`;
if (GIF) { L.env.font = (f, u) => font(f[0], f[1] * u, /Condensed/.test(f[2])); L.env.ctx = createCanvas(8, 8).getContext('2d'); }
const mctx = GIF ? createCanvas(8, 8).getContext('2d') : null, tw = (f, t) => { mctx.font = f; return mctx.measureText(t).width; };

// ── decyzja ──
// Jedno źródło: symulacja.json (po sprawdzeniu w lustrze — decyzja potwierdzona w obu przebiegach). Podpowiedź ku środkowi normy („można lepiej”) jest nieobowiązkowa.
const move = SIM.move, [sv, bv] = SIM.verdict, BAR = bv.label, sTxt = FP.say('saddle', move), bTxt = FP.say('bar', move, SIM.wheels), sPlus = sv.plus || '', bPlus = bv.plus || '', gains = part => FR_.gain(SIM.hint[part]), changed = !!(sTxt || bTxt);

// ── pozycje: jedna na chwyt (najdłuższa), od najważniejszej ──
const want = opt.pos ? String(opt.pos).split(',').map(x => +x - 1) : null, wOf = k => FM.POS_W[k] || 1;
let PI = RES.positions.map((p, i) => i).filter(i => !want || want.includes(i)); if (!want) PI = PI.filter(i => !RES.positions.some((q, j) => j !== i && q.kind === RES.positions[i].kind && (q.n > RES.positions[i].n || (q.n === RES.positions[i].n && j < i))));
PI.sort((a, b) => wOf(RES.positions[b].kind) - wOf(RES.positions[a].kind) || a - b);
const lead = RES.lead || 0, LP = RES.positions[lead], LM_ = LP.m, APART = p => p.kind === 'clip' && !SIM.pads; // lemondka obok zwykłej kierownicy ma własne podłokietniki i nie rusza kierownicy
// przy czterech i więcej obrazach od razu mniejsza skala: w pełnej plik miał ponad 5 MB i rysował się drugi raz
const many = PI.length + (changed ? 1 : 0) > 3, Q = 2 * Math.round(W * num('scale', many ? 1.42 : 1.85) / 2) / W; // parzysta szerokość (MP4)
const C = RU.crank, fc = RU.facing || 1, mmpx = (RU.crankMm || 172.5) / C.r, srcFps = (() => { // dokładna liczba klatek na sekundę: zaokrąglona do 0,01 myliła numer klatki o 1 po 20 s filmu
  const v = PROBE.fps, f0 = (LM && LM.video && LM.video.fps) || RES.source.fps || 30; return v > 1 && Math.abs(v - f0) < 0.02 * f0 ? v : f0; })();
const V = { add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }), mul: (a, k) => ({ x: a.x * k, y: a.y * k }), len: a => Math.hypot(a.x, a.y) };
const degOf = p => ((Math.atan2((p.x - C.cx) * fc, -(p.y - C.cy)) / D2R) + 360) % 360, ped = d => ({ x: C.cx + C.r * fc * Math.sin(d * D2R), y: C.cy - C.r * Math.cos(d * D2R) }), dA = (a, b) => ((a - b + 540) % 360) - 180;
// klatka źródła, na której policzono próbkę (pose.py: int(round(k / fps * src_fps)), zaokrąglenie do parzystej)
const pyRound = x => { const f = Math.floor(x), r = x - f; return Math.abs(r - 0.5) < 1e-9 ? f + (f % 2) : Math.round(x); };

// Model jednej pozycji: tory stawów i stopy względem osi pedału jako gładkie funkcje kąta korby (ze wszystkich obrotów). Kolano i łokieć stoją
// tam, gdzie je zmierzono; po przesunięciu biodra, barku albo dłoni idą za nimi — z długości odcinków w tym samym miejscu obrotu (od 23.12;
// przedtem z jednej, średniej długości: linie pokazywały kolano o 4° i łokieć o 4° inaczej niż pomiar). shift — przesunięcie do jednego obrotu, żeby linie leżały na ciele na tych klatkach.
function model(pi) {
  const J = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe', 'pedal'], S = RU.positions[pi].frames.filter(q => J.every(j => q[j])); if (S.length < 40) return null;
  const deg = S.map(q => degOf(q.pedal)), ph = Float64Array.from(deg, d => d / 360), wave = (j, rel) => { const w = ['x', 'y'].map(a => FM.wave(ph, Float64Array.from(S, q => q[j][a] - (rel ? q[rel][a] : 0)))); return d => ({ x: w[0].at(d / 360), y: w[1].at(d / 360) }); };
  const hip = wave('hip'), kn = wave('knee'), sh = wave('shoulder'), el = wave('elbow'), wr = wave('wrist'), an = wave('ankle', 'pedal'), he = wave('heel', 'pedal'), to = wave('toe', 'pedal');
  const ik = (A, B, l1, l2, near) => { const d0 = F.dist(A, B) || 1e-6, d = clamp(d0, Math.abs(l1 - l2) + 1e-6, l1 + l2 - 1e-6), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), u = V.mul(V.sub(B, A), 1 / d0), m = V.add(A, V.mul(u, a)), p = { x: m.x - h * u.y, y: m.y + h * u.x }, q = { x: m.x + h * u.y, y: m.y - h * u.x }; return F.dist(p, near) < F.dist(q, near) ? p : q; };
  const Z = { x: 0, y: 0 };
  const body = (d, o) => { // o: { shift: { hip, shoulder, wrist }, dH, dW } — piksele klatek kontrolnych
    o = o || {}; const s = o.shift || {}, H0 = V.add(hip(d), s.hip || Z), S0 = V.add(sh(d), s.shoulder || Z), W0 = V.add(wr(d), s.wrist || Z), P = ped(d), A = V.add(P, an(d)); let H = H0, S1 = S0, W1 = W0;
    if (o.dH || o.dW) { H = V.add(H0, o.dH || Z); W1 = V.add(W0, o.dW || Z); S1 = ik(H, W1, F.dist(H0, S0), F.dist(S0, W0), V.add(S0, o.dH || Z)); } // tułów idzie za dłońmi, łokieć ugięty jak teraz
    const K0 = V.add(kn(d), V.mul(s.hip || Z, 0.5)), E0 = V.add(el(d), V.mul(V.add(s.shoulder || Z, s.wrist || Z), 0.5)); // na tym obrocie kolano idzie z biodrem w połowie, łokieć — z barkiem i dłonią
    const moved = o.dH || o.dW, K = moved ? ik(H, A, F.dist(H0, K0), F.dist(K0, A), V.add(K0, V.mul(o.dH || Z, 0.5))) : K0, E = moved ? ik(S1, W1, F.dist(S0, E0), F.dist(E0, W0), V.add(E0, V.mul(V.add(V.sub(S1, S0), V.sub(W1, W0)), 0.5))) : E0;
    return { hip: H, knee: K, ankle: A, heel: V.add(P, he(d)), toe: V.add(P, to(d)), pedal: P, shoulder: S1, elbow: E, wrist: W1, bb: { x: C.cx, y: C.cy }, flex: 180 - F.angle(H, K, A) };
  };
  // próbki z numerem klatki źródła i narastającym kątem korby
  const fps = (LM && LM.sampleFps) || RES.settings.sampleFps || 20, smp = S.map((q, i) => ({ q, i, n: q.n != null ? q.n : pyRound(Math.round(q.t * fps) / fps * srcFps), deg: deg[i] })); let acc = smp[0].deg; smp.forEach((s, i) => { if (i) acc += dA(s.deg, smp[i - 1].deg); s.a = acc; });
  const kw = FM.wave(ph, Float64Array.from(S, q => q.knee_deg == null ? NaN : q.knee_deg)); // zmierzone zgięcie kolana w obrocie, średnio ze wszystkich obrotów
  return { pi, S, smp, body, knee: kw ? d => kw.at(d / 360) : null };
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
const SEG = [], FLOW = many ? 12 : 17, LOSS = num('loss', many ? 26 : 20); // FLOW — ok. tyle klatek na obrót; przy wielu chwytach rzadziej i z większą stratą, żeby plik się zmieścił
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
// ocena według liczby, która stoi na kafelku (65,3° pokazane jako „65°” przy normie 55–65° jest w normie), z martwą strefą kąta z result.json
// Skos kamery poszerza ją tak samo jak w decyzji (simulate.js: camera.deg): bez tego kolano 48° świeciło na czerwono i zatrzymywało film na 7 s, a werdykt mówił „zostaw”
const dbOf = q => q.unit === '°' && SIM.camera ? Math.max(q.db, SIM.camera.deg) : q.db;
const lvl = (v, q, id) => { const z = F.zoneOf(v, q.range, q.unit, dbOf(q)); return z === 'ok' ? 'ok' : q.soft ? 'info' : z === 'edge' ? 'warn' : 'bad'; };

// po zmianach: model na zdjęciu z filmu
const seat = (() => { const h = LS.B(180).hip, v = { x: h.x - C.cx, y: h.y - C.cy }; return V.mul(v, 1 / V.len(v)); })(), dH = { x: (seat.x * move.su - fc * move.sb) / mmpx, y: seat.y * move.su / mmpx }, dW = { x: fc * move.bf / mmpx, y: -move.bu / mmpx };
if (changed) SEG.push({ after: true, pi: LS.pi, M: LS.M, B: d => LS.M.body(d, { shift: LS.R.mean, dH, dW }), now: d => LS.B(d), m: LS.m, kind: 'after', name: 'Po zmianach', dTop: LS.dTop });
// Cienka przerywana kreska na paskach norm: kąt po decyzji, a gdy nic nie trzeba zmieniać — po nieobowiązkowej podpowiedzi
const END = changed ? SIM.after : SIM.end, MEND = changed ? SIM.mean.after : SIM.mean.end, of = (a, k, id) => { const x = a && (k == null ? a[id] : (a[k] || {})[id]); return x == null ? null : x; };

const chg = (a, b) => a != null && Math.abs(a - b) >= 0.5 && Math.round(a) !== Math.round(b);
// liczba na kafelku chwytu; na obrazie „po zmianach” — kąt po przestawieniu
const shown = (s, id) => { const q = s.m[id]; if (!q || q.v == null || !q.range) return null; const v = s.after ? of(SIM.after, RES.positions[s.pi].name, id) : null; return v != null ? v : q.v; };
const bikePts = (KF.find(k => k.file.startsWith(`${lead + 1}-`)) || KF[0]).pts;

// ── pozycje w postaci, którą rysuje ride.js (ta sama scena co animacja na stronie) ──
for (const s of SEG) {
  s.at = (d, f) => s.B(d, f && !s.after ? f.n : null);
  // po zmianach: kąt kolana w ruchu przy 6:00 i u góry ten sam co na kafelku i w raporcie (zapowiedź, plan.js: RESP). Z samych linii (geometria) wychodziło w jednym GIF-ie „po zmianie 41°”, a w ruchu 38°
  if (s.after) { const q = SIM.after[RES.positions[s.pi].name] || {}, cb = q.kneeBottom != null ? q.kneeBottom - s.B(180).flex : 0, ct = q.kneeTop != null ? q.kneeTop - s.B(s.dTop).flex : cb; s.flex = (d, P) => { const w = (1 - Math.cos(d * D2R)) / 2; return P.flex + w * cb + (1 - w) * ct; }; }
  s.q = id => { const q = s.m[id]; return q && q.v != null && q.range ? { range: q.range, unit: q.unit, db: dbOf(q) } : null; };
  s.value = id => shown(s, id); s.level = (id, v) => lvl(v, s.m[id], id); const nm = RES.positions[s.pi].name;
  s.after_ = id => s.after || s.pi !== lead ? null : of(END, nm, id);
  s.tip = id => { const q = s.m[id], g = !changed && SIM.hint && [].concat(SIM.hint.saddle, SIM.hint.bar).find(x => x.id === id);
    return FR_.tip({ id, v: shown(s, id), range: q.range, unit: q.unit, saddle: sTxt, bar: bTxt, known: true, arms: !!SIM.armsLock, reach: SIM.reach != null, limit: !!SIM.given || (SIM.atLimit || []).slice(2).some(Boolean), wheels: SIM.wheels, rare: s.pi !== lead, apart: APART(RES.positions[s.pi]), final: !!s.after, mean: of(s.after ? SIM.mean.after : SIM.mean.now, null, id), pads: SIM.pads,
      plus: g ? { text: g.id.startsWith('knee') ? 'siodło ' + sPlus : BAR.toLowerCase() + ' ' + bPlus, after: of(SIM.end, nm, id) } : null, after: changed ? of(SIM.after, nm, id) : null }); };
  s.bike = Object.assign({}, bikePts); if (s.after) { s.bikeNow = bikePts; for (const [ids, d] of [[['saddleBack', 'saddleNose'], dH], [['stemBase', 'bar'], dW]]) for (const id of ids) if (s.bike[id]) s.bike[id] = V.add(s.bike[id], d); } // po zmianach: siodło i kierownica w nowym miejscu
}
const RSEG = new Map(SEG.map(s => [s, { at: s.at, flex: s.flex, dTop: s.dTop, q: s.q, value: s.value, level: s.level, after: s.after_, tip: s.tip, bike: s.bike, bikeNow: s.bikeNow, now: s.now }]));

// ── kadr: cała sylwetka z głową, po bokach miejsce na kafelki ──
const FRM = FR_.frame({ segs: [...RSEG.values()], facing: fc, crank: { x: C.cx, y: C.cy, r: C.r }, w: RU.w, h: RU.h, W, HMAX: 336, side: 100, extra: bikePts.saddleBack ? [bikePts.saddleBack] : [] });
const { k, HS, by0 } = FRM, X0 = FRM.view.x, Y0 = FRM.view.y, cw = FRM.view.w, ch = FRM.view.h, SW = Math.round(W * Q), SH = Math.round(HS * Q), TS = 1.06, U = TS / k; // TS — wielkość kafelków; U — pikseli klatki kontrolnej na piksel kafelka

// ── klatki: płynne obroty; film staje tylko przy kącie poza normą (setne sekundy) ──
const STOP = { warn: 100 * FR_.STOP.warn, bad: 100 * FR_.STOP.bad };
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
  s.stops = FR_.stops(RSEG.get(s)); s.stops.forEach((q, i) => {
    const a = ang[q.at] + 360 * (m > 1 ? 1 + i % (m - 1) : 0), src = s.src || fr, near = src.reduce((p, f) => Math.abs(f.a - a) < Math.abs(p.a - a) ? f : p, src[0]); let j = 0; fr.forEach((f, t) => { if (!f.stop && Math.abs(f.a - near.a) < Math.abs(fr[j].a - near.a) || fr[j].stop && f.a >= near.a && !f.stop && fr[j].a < near.a) j = t; });
    const f = { n: near.n, a: near.a, stop: q, d: STOP[q.level] }; if (fr[j].stop || fr[j].start) fr.splice(j + 1, 0, f); else fr[j] = f;
  });
  fr.forEach((f, i) => { if (f.stop || i === 0) return; const u = Math.min(...[1, 2].filter(t => fr[i + t] && fr[i + t].stop || fr[i - t] && fr[i - t].stop), 9); f.d *= u === 1 ? 1.7 : u === 2 ? 1.3 : 1; }); // ruch zwalnia przed zatrzymaniem i rusza po nim
  fr.forEach(f => { f.a = ((f.a % 360) + 360) % 360; }); s.fr = fr;
  if (opt.debug) console.error(s.name, fr.map(f => (f.stop ? 'S:' : '') + Math.round(f.a)).join(' '));
}
const SCENE = !GIF ? {} : FR_.scene({ segs: [...RSEG.values()], lead: RSEG.get(LS), facing: fc, crank: { x: C.cx, y: C.cy, r: C.r }, view: FRM.view, W, k, Q, TS, canvas: createCanvas }), SLOT = SCENE.SLOT, NAME = FR_.NAME;
const drawStage = (c, s, f) => SCENE.draw(c, RSEG.get(s), f), tip = (s, id) => s.tip(id);

// ── pasek chwytów, werdykt, rekomendacje, kąty i normy (jak panel strony) ──
const UI = FR_.UI, { rg, glue } = FR_, PX = 12, GAP = 6;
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
    const w = s.after || APART(s) ? '' : `×${wOf(s.kind)}`, px = Math.min(10.8, 10.8 * (TH - 12) / tw(font(400, 10.8), s.name)), nw = tw(font(400, px), s.name); text(c, s.name, x + 7, y + 2 + IH + 13, 400, px, on ? UI.fg : UI.muted);
    if (w && nw + tw(font(400, 10.8), w) + 20 < TH) text(c, w, x + TH - 7, y + 2 + IH + 13, 400, 10.8, UI.muted, { al: 'right' }); // waga chwytu, gdy jest miejsce
    if (on) { c.strokeStyle = UI.fg; c.lineWidth = 2; c.beginPath(); c.roundRect(x + 1, y + 1, TH - 2, h + 2, 3); c.stroke(); } c.globalAlpha = 1;
  });
  c.fillStyle = UI.line; c.fillRect(0, HEAD + STRIP - 1, W, 1);
}
const PAN = [['elbow', 'Łokieć'], ['hipTop', 'Biodro u góry'], ['kops', 'Kolano nad pedałem'], ['shoulder', 'Bark do łokcia'], ['kneeBottom', 'Kolano na dole'], ['kneeTop', 'Kolano u góry'], ['torso', 'Tułów'], ['shoulderWrist', 'Bark do nadgarstka'], ['ankleRange', 'Praca kostki']];
const nPos = RES.positions.filter(p => p.m.kneeBottom).length, pl = n => n === 1 ? 'chwytu' : 'chwytów';
const ANG = PAN.map(([id, name]) => {
  // noga pracuje w każdym chwycie tak samo, a siodło jest jedno: do decyzji średnia z chwytów z wagą chwytu
  const q = LM_[id]; if (!q || q.v == null || !q.range) return null; const leg = id === 'kneeBottom' || id === 'kneeTop' ? of(SIM.mean.now, null, id) : null, v = leg != null ? leg : q.v, a = leg != null ? of(MEND, null, id) : of(END, LP.name, id), st = lvl(v, q, id);
  const w = q.w ? `waga ×${String(q.w).replace('.', ',')}` : '', note = id === 'elbow' ? 'sposób trzymania rąk' : id === 'shoulder' || id === 'kneeTop' || id === 'kops' || id === 'ankleRange' ? 'tylko do wglądu' : leg != null && nPos > 1 ? `${w} · z ${nPos} ${pl(nPos)}` : `${w} · ${F.EV_SAY[q.ev || F.EV[id]][0]}`;
  return { id, name, v, inf: { range: q.range, value: v, unit: q.unit, db: dbOf(q), after: chg(a, v) ? a : null }, st, note, txt: F.N(v) + (q.unit === 'mm' ? ' mm' : '°') };
}).filter(Boolean).sort((a, b) => ['bad', 'warn', 'info', 'ok'].indexOf(a.st) - ['bad', 'warn', 'info', 'ok'].indexOf(b.st));
function gauge(c, g, x, w, y) { // pasek z normą: gruba kreska — teraz, cienka przerywana — po zmianach (jak .gb w css/fit.css)
  const { lo0, hi0, lo, hi, tol, A, B, side } = L.scale(g.inf), XX = t => x + (clamp(t, A, B) - A) / (B - A) * w, z = (a, b, col, h, al) => { c.globalAlpha = al; c.fillStyle = col; c.fillRect(XX(a), y - h / 2, XX(b) - XX(a), h); c.globalAlpha = 1; };
  c.fillStyle = 'rgba(200,210,220,.3)'; c.fillRect(x, y - 0.5, w, 1); if (side < 0) z(A, lo, COL.warn, 2, 1); else if (lo0 != null) { z(A, lo - tol, COL.bad, 1, 0.55); z(lo - tol, lo, COL.warn, 2, 1); } z(lo, hi, COL.ok, 3, 1); if (side > 0) z(hi, B, COL.ok, 1, 0.55); else if (hi0 != null) { z(hi, hi + tol, COL.warn, 2, 1); z(hi + tol, B, COL.bad, 1, 0.55); }
  for (const t of [lo0, hi0]) if (t != null) { c.fillStyle = 'rgba(230,238,245,.85)'; c.fillRect(XX(t) - 0.5, y - 4, 1, 8); text(c, F.N(t) + (g.inf.unit === 'mm' ? '' : '°'), XX(t), y + 16.5, 400, 10.8, UI.muted, { al: 'center' }); }
  if (g.inf.after != null && Math.abs(XX(g.inf.after) - XX(g.inf.value)) > 0.4) { c.setLineDash([2.4, 1.8]); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(XX(g.inf.after), y - 8); c.lineTo(XX(g.inf.after), y + 8); c.stroke(); c.setLineDash([]); }
  const v = XX(g.inf.value); c.fillStyle = UI.tile; c.fillRect(v - 3.5, y - 8.5, 7, 17); c.fillStyle = '#fff'; c.fillRect(v - 2, y - 7, 4, 14);
}
// Rekomendacje: siodło, kierownica, ręce, co zostaje poza normą w innych chwytach i uwagi podane przez --note
const WHERE = { hoods: 'na klamkach', flat: 'na kierownicy', drops: 'w dolnym chwycie', tops: 'na kierownicy', aero: 'w aero na klamkach', clip: 'na lemondce' };
function recommendations() {
  const out = [], g = id => ANG.find(a => a.id === id), deg = v => F.N(v) + '°', cap =t => t[0].toUpperCase() + t.slice(1), and = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' i ' + a[a.length - 1];
  const ch = a => a.inf.after == null ? a.txt : a.inf.unit === 'mm' ? `${F.N(a.v)} → ${F.N(a.inf.after)} mm` : `${a.txt} → ${F.N(a.inf.after)}°`, kb = g('kneeBottom'), kt = g('kneeTop'), ko = g('kops');
  if (kb) out.push({ lead: 'Siodło', lv: sTxt ? 'warn' : 'ok', t: sTxt ? `${sTxt}. Kolano na dole ${ch(kb)} (norma ${rg(kb.inf.range)})${kt && kt.inf.after != null ? `, u góry ${ch(kt)}` : ''}${ko && ko.inf.after != null && move.sb ? `, nad pedałem ${ch(ko)}` : ''}.${SIM.border ? ' To tuż za normą: najpierw potwierdź drugim filmem.' : ''}`
    : `zostaje. Kolano na dole ${kb.txt} ${kb.st === 'ok' ? `w normie ${rg(kb.inf.range)}` : `przy normie ${rg(kb.inf.range)}`}${kt ? `, u góry ${kt.txt} (${rg(kt.inf.range)})` : ''}.${sPlus ? ` Można lepiej: ${sPlus}, ${gains('saddle')}.` : ''}` });
  // kierownica: kąty rąk do decyzji liczone przy łokciu w normie (SIM.norm), a gdy jest w normie — takie, jak na filmie
  const to = g('torso'), sw = g('shoulderWrist'), nd = SIM.norm[LP.name], NM = { hipTop: 'biodro', torso: 'tułów', shoulderWrist: 'bark do nadgarstka' }, dec = (p, id, k) => { const n = SIM.norm[p.name]; return n && n[k][id] != null ? n[k][id] : of(SIM[k], p.name, id); };
  if (bTxt) {
    const o = []; for (const id of ['hipTop', 'torso', 'shoulderWrist']) { const w = []; for (const p of RES.positions) { const q = p.m[id], a = dec(p, id, 'after'), b0 = dec(p, id, 'now'); if (q && q.range && a != null && b0 != null && F.excess(a, q.range, '°', 0) < F.excess(b0, q.range, '°', 0) && Math.round(a) !== Math.round(b0)) w.push(`${WHERE[p.kind]} ${deg(b0)} → ${deg(a)}`); } if (w.length) o.push(`${NM[id]} ${and(w)}`); }
    out.push({ lead: BAR, lv: 'warn', t: bTxt + '.' + (o.length ? ' ' + cap(o.slice(0, 2).join('; ')) + '.' : '') + (SIM.reach != null ? ' Dalej do przodu nie, bo łokcie byłyby prawie proste.' : '') + (SIM.borderBar ? ' To tuż za normą: najpierw potwierdź drugim filmem.' : '') });
  } else if (SIM.armsLock && sw) out.push({ lead: BAR, lv: 'ok', t: `zostaje. Bark do nadgarstka ${sw.txt} jest pod normą ${rg(sw.inf.range)}, ale przy prostych rękach kierownica prawie go nie zmienia.` });
  else if (SIM.reach != null && sw && sw.st !== 'ok') out.push({ lead: BAR, lv: 'ok', t: `zostaje. Bark do nadgarstka ${sw.txt} jest pod normą ${rg(sw.inf.range)}, ale ręce mają tylko ok. ${F.N(SIM.reach)} mm zapasu, zanim łokcie będą prawie proste.${bPlus ? ` Można lepiej: ${bPlus}, ${gains('bar')}.` : ''}` });
  else if (to) out.push({ lead: BAR, lv: 'ok', t: `zostaje. Tułów ${to.txt}${sw ? ` i bark do nadgarstka ${sw.txt}` : ''} ${[to, sw].filter(Boolean).every(a => a.st === 'ok') ? 'w normie' : 'blisko normy'}${nd && nd.now.torso != null ? ` (przy łokciu ${deg(nd.elbow)}: ${[nd.now.torso, nd.now.shoulderWrist].filter(v => v != null).map(deg).join(' i ')})` : ''}.${bPlus ? ` Można lepiej: ${bPlus}, ${gains('bar')}.` : ''}` });
  if (SIM.noAero) out.push({ lead: BAR, lv: 'info', t: 'bez oceny, bo na filmie nie ma pozycji na lemondce. Dla kierownicy bazowej nie ma normy.' });
  const el = g('elbow'); if (el && el.st === 'bad' && !SIM.elbowTip) out.push({ lead: 'Łokcie', lv: 'info', t: `${el.txt} przy normie ${rg(el.inf.range)}. To Twój sposób trzymania rąk, nie powód do ruszania kierownicy.` });
  // co po decyzji zostaje wyraźnie poza normą (biodro, tułów)
  const o = []; for (const id of ['hipTop', 'torso']) { const w = []; for (const p of RES.positions) { const q = p.m[id], v = of(SIM.after, p.name, id); if (q && q.range && v != null && F.zoneOf(v, q.range, '°', dbOf(q)) === 'out') w.push({ p, t: `${WHERE[p.kind]} ${deg(v)} (${rg(q.range)})` }); } if (w.length) o.push({ id, w }); }
  if (o.length) out.push({ lead: 'Poza normą', lv: 'info', t: o.map(x => `${NM[x.id]} ${and(x.w.map(q => q.t))}`).join('; ') + '.' + (o.every(x => x.w.every(q => APART(q.p))) ? ' Podłokietniki ustawia się osobno.' : o.every(x => x.w.every(q => q.p !== LP)) ? new Set(o.flatMap(x => x.w.map(q => q.p))).size > 1 ? ' To rzadsze chwyty, nie zmieniają decyzji.' : ' To rzadszy chwyt, nie zmienia decyzji.' : '') });
  if (SIM.elbowTip) out.push({ lead: 'Łokcie', lv: 'warn', t: `${el ? el.txt + ', ' : ''}prawie proste. Ugnij je i rozluźnij barki${SIM.armsLock || SIM.wheels ? '.' : '; jeśli się nie da, kierownica 10 mm do tyłu.'}` });
  for (const n of opt.note) { const i = n.indexOf(': '); out.push(i > 0 && i < 40 ? { lead: n.slice(0, i), lv: 'info', t: n.slice(i + 2) } : { lead: '', lv: 'info', t: n }); }
  return out;
}
// ── strona do dotykania (dotyk.js): z każdego chwytu jeden typowy obrót klatka po klatce, z punktami na tych klatkach, i liczby ze wszystkich obrotów ──
function touch() {
  const T = require('./dotyk.js'), t0 = Date.now(), J = ['hip', 'knee', 'ankle', 'heel', 'toe', 'pedal', 'shoulder', 'elbow', 'wrist'], flat = P => J.flatMap(j => [+P[j].x.toFixed(1), +P[j].y.toFixed(1)]), pick = (o, ks) => Object.fromEntries(ks.filter(q => o && o[q] != null).map(q => [q, o[q]]));
  const SHOW = ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulderWrist', 'shoulder', 'elbow', 'kops', 'ankleRange'], grips = [];
  for (const s of SEG) {
    if (s.after) continue; const o = revolutions(s.M, 1); if (!o) continue; const Z = o.R, p = RES.positions[s.pi], job = KF.find(q => q.file.startsWith(`${s.pi + 1}-`) && q.file.endsWith('-dol.png'));
    const at = n => { let i = 1; while (i < Z.length - 1 && Z[i].n < n) i++; const a = Z[i - 1], b = Z[i]; return a.a + (b.a - a.a) * (n - a.n) / Math.max(1, b.n - a.n) - o.a0; }, src = []; for (let n = Z[0].n; n <= Z[Z.length - 1].n; n++) { const a = at(n); if (a >= 0 && a < 360) src.push({ n, a: (180 + a) % 360 }); } // od pedału na dole do dołu
    const mean = Array.from({ length: 72 }, (_, i) => s.M.body(5 * i, { shift: o.mean })); let top = 0; for (let i = -8; i <= 8; i++) if (mean[(i + 72) % 72].flex > mean[(top + 72) % 72].flex) top = i;
    grips.push({ name: s.name, kind: s.kind, w: APART(p) ? '' : `×${wOf(s.kind)}`, apart: APART(p), ms: Math.round((Z[Z.length - 1].n - Z[0].n) / srcFps * 1300), dTop: (5 * top + 360) % 360, n: src.map(q => q.n), frames: src.map(q => ({ a: +q.a.toFixed(2), p: flat(s.M.body(q.a, { shift: o.shift(q.n) })) })), mean: mean.map(flat),
      q: Object.fromEntries(SHOW.filter(id => val(s.m, id) != null).map(id => { const q = s.m[id]; return [id, Object.assign({ v: q.v, unit: q.unit }, q.range ? { range: q.range, db: dbOf(q) } : {}, q.soft ? { soft: true } : {})]; })),
      p: { name: s.name, kind: s.kind, body: p.body, ankleCircle: p.ankleCircle, m: { kneeBottom: pick(s.m.kneeBottom, ['v']), elbow: pick(s.m.elbow, ['v', 'range']) } }, job: job ? { file: '1-x-dol.png', crank: job.crank, pts: pick(job.pts, ['hip', 'shoulder', 'elbow', 'wrist', 'knee', 'ankle', 'bar']) } : null });
  }
  if (!grips.length) die('Żadna pozycja nie ma pełnego, ciągłego obrotu — strony z wynikiem nie da się złożyć.');
  // wycinek filmu: tyle, ile widać na telefonie, i trochę na boki dla szerszego ekranu
  const crank = { x: C.cx, y: C.cy, r: C.r }, bike = pick(bikePts, ['saddleBack', 'saddleNose', 'stemBase', 'bar']), segs = grips.map(g => ({ at: d => { const a = g.mean[Math.round(d / 5) % 72]; return Object.fromEntries(J.map((j, i) => [j, { x: a[2 * i], y: a[2 * i + 1] }])); } })), V0 = FR_.frame({ segs, facing: fc, crank, w: RU.w, h: RU.h, W: 390, HMAX: 343, side: 84, extra: bike.saddleBack ? [bike.saddleBack] : [] }).view;
  const cy = Math.max(0, V0.y), ch = Math.min(RU.h - cy, V0.h), cw = Math.min(RU.w, Math.max(V0.w, 1.38 * ch)), cx = clamp(V0.x + V0.w / 2 - cw / 2, 0, RU.w - cw), kw = RES.source.w / RU.w, ev = v => 2 * Math.round(v / 2), px = { x: ev(cx * kw), y: ev(cy * kw), w: ev(cw * kw), h: ev(ch * kw) }; px.w = Math.min(px.w, RES.source.w - px.x); px.h = Math.min(px.h, RES.source.h - px.y);
  const list = [...new Set(grips.flatMap(g => g.n))].sort((a, b) => a - b), img = T.shots({ film, list, crop: px, H: Math.min(640, px.h) }), ix = new Map(list.map((n, i) => [n, i])); for (const g of grips) { g.frames.forEach((f, i) => { f.src = img[ix.get(g.n[i])]; }); delete g.n; }
  let old = null; if (opt.compare !== '0') try { // historia tej samej osoby: cudzy film nie może się porównywać z filmami właściciela
    const h = require('./history.js').read(opt.history).data, me = RES.settings.who || null; if (((h.profile || {}).who || null) === me) old = T.previous(h.films, RES.source); else console.error(`Bez porównania z poprzednim filmem: ten film był liczony z historią „${me || 'właściciela'}”, podaj ją przez --history.`);
  } catch (e) { console.error('Bez porównania z poprzednim filmem: ' + e.message); }
  const arr = m => [m.su, m.sb, m.bf, m.bu], x = arr(move), h = SIM.hint ? arr(SIM.hint.move) : null, presets = [...(changed ? [{ label: 'Po zmianach', x }] : []), ...(h ? [{ label: 'Można lepiej', x: x.map((v, i) => v + h[i]) }] : [])];
  const html = T.page({ ENG, title: 'Bike fit · ' + DATE, meta: `${DATE} · ${RES.quality.cycles} obrotów`, sum: changed ? 'całość naraz, potem korekty' : sPlus || bPlus ? 'nie musisz nic zmieniać' : 'nic nie zmieniaj', recs: recommendations().map(r => Object.assign({}, r, { t: glue(r.t) })),
    note: `Po ruchu widzisz prognozę: rusza się narysowana sylwetka, a film pod nią zostaje. Szara przerywana linia to Ty przed ruchem${old ? ', a niebieska, po włączeniu porównania, Ty na poprzednim filmie (przód–tył z dokładnością ok. 2 cm)' : ''}. Kolanu można wierzyć, tułów w jeździe zależy też od tego, jak trzymasz ręce.`,
    verdict: [{ label: 'Siodło', text: sTxt || 'Zostaw', plus: sPlus, warn: !!sTxt }, { label: BAR, text: bTxt || (SIM.noAero ? 'Bez oceny' : 'Zostaw'), plus: bPlus, warn: !!bTxt }],
    data: { joints: J, crank, facing: fc, crankMm: RU.crankMm || 172.5, mm: mmpx, w: RU.w, h: RU.h, crop: { x: px.x / kw, y: px.y / kw, w: px.w / kw, h: px.h / kw }, bike, grips, presets, old } });
  const dst = path.join(dir, 'wynik.html'); fs.writeFileSync(dst, html);
  console.log(`${dst}  ${(html.length / 1e6).toFixed(1)} MB, chwyty: ${grips.map(g => `${g.name} (${g.frames.length} klatek)`).join(', ')}${old ? `, porównanie z filmem z ${old.date}: ${Object.keys(old.by).length} chwyty` : ''}`);
  console.log(`Decyzja: siodło ${sv.text}; ${BAR.toLowerCase()} ${bv.text}${sPlus || bPlus ? `; można lepiej: ${[sPlus && 'siodło ' + sPlus, bPlus && `${BAR.toLowerCase()} ${bPlus}`].filter(Boolean).join(', ')}` : ''}`);
  console.log('Rekomendacje na stronie:\n' + recommendations().map(r => `  ${r.lead ? r.lead + ': ' : ''}${r.t}`).join('\n')); console.error(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
touch();
const wrap = (words, w) => { // words: [{ t, b }] → linie [[{ t, b, x }], …]
  const L_ = [[]]; let x = 0; for (const q of words) { const f = font(q.b ? 600 : 400, 12.4), ww = tw(f, q.t), sp = x ? tw(font(400, 12.4), ' ') : 0; if (x && x + sp + ww > w) { L_.push([]); x = 0; } const at = x ? x + sp : 0; L_[L_.length - 1].push({ t: q.t, b: q.b, x: at }); x = at + ww; } return L_; };
function panel(c, y0, dry) { // dry — tylko wysokość
  let y = y0 + 10; const t = (...a) => { if (!dry) text(c, ...a); }, inner = W - 2 * PX;
  t('Werdykt', PX, y + 13, 600, 14.5, UI.fg); t(changed ? 'całość naraz, potem korekty' : sPlus || bPlus ? 'nie musisz nic zmieniać' : 'nic nie zmieniaj', PX + tw(font(600, 14.5), 'Werdykt') + 8, y + 13, 400, 12.4, UI.muted); y += 21;
  // siodło i kierownica obok siebie; gdy tekst się nie mieści — jedno pod drugim
  const vd = [['Siodło', sTxt || 'Zostaw', sTxt, sPlus], [BAR, bTxt || (SIM.noAero ? 'Bez oceny' : 'Zostaw'), bTxt, bPlus]], half = (inner - GAP) / 2, two = vd.every(v => tw(font(700, 21, true), v[1]) <= half - 20), vh = sPlus || bPlus ? 63 : 47; // trzecia linijka: podpowiedź
  vd.forEach((v, i) => { const w = two ? half : inner, x = PX + (two ? i * (half + GAP) : 0), yy = y + (two ? 0 : i * (vh + GAP)); if (dry) return; card(c, x, yy, w, vh, v[2] ? COL.warn : COL.ok); text(c, v[0], x + 10, yy + 16, 500, 12, UI.name); text(c, v[1], x + 10, yy + 38, 700, Math.max(12, Math.min(21, 21 * (w - 20) / tw(font(700, 21, true), v[1]))), '#fff', { cond: true });
    if (v[3]) { const s = `Można lepiej: ${v[3]}`; text(c, s, x + 10, yy + 55, 400, Math.min(12, 12 * (w - 20) / tw(font(400, 12), s)), COL.ok); } }); y += two ? vh : 2 * vh + GAP;
  y += 12; t('Rekomendacje', PX, y + 12, 600, 14.5, UI.fg); y += 20;
  for (const r of recommendations()) {
    const Ls = wrap([...(r.lead ? (r.lead + ':').split(' ').map(s => ({ t: s, b: true })) : []), ...glue(r.t).split(' ').map(s => ({ t: s.replace(/\u00A0/g, ' ') }))], inner - 11), h = Ls.length * 16;
    if (!dry) { c.fillStyle = COL[r.lv]; c.beginPath(); c.roundRect(PX, y + 2.5, 2.5, h - 3, 1); c.fill(); Ls.forEach((ln, i) => ln.forEach(q => text(c, q.t, PX + 11 + q.x, y + 12.5 + i * 16, q.b ? 600 : 400, 12.4, q.b ? UI.fg : UI.name))); } y += h + 5;
  }
  y += 8; t('Kąty i normy', PX, y + 12, 600, 14.5, UI.fg); const okN = ANG.filter(a => a.st === 'ok').length; t(`${okN} z ${ANG.length} w zakresie`, PX + tw(font(600, 14.5), 'Kąty i normy') + 8, y + 12, 400, 12.4, UI.muted);
  if (!dry) { let x = W - PX; const lg = (s, dash) => { x -= tw(font(400, 11.4), s); text(c, s, x, y + 12, 400, 11.4, UI.muted); x -= 8; if (dash) { c.setLineDash([2.4, 1.8]); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y + 1.5); c.lineTo(x, y + 13.5); c.stroke(); c.setLineDash([]); } else { c.fillStyle = '#fff'; c.fillRect(x - 2, y + 1.5, 4, 12); } x -= 16; }; if (END) { lg(changed ? 'po zmianach' : 'po poprawce', true); lg('teraz', false); } } y += 20;
  const cols = 3, gw = (inner - (cols - 1) * GAP) / cols, gh = 88;
  ANG.forEach((g, i) => { const x = PX + (i % cols) * (gw + GAP), yy = y + Math.floor(i / cols) * (gh + GAP); if (dry) return;
    card(c, x, yy, gw, gh, g.st === 'ok' ? null : COL[g.st]); text(c, g.name, x + 9, yy + 15, 500, 11.4, g.st === 'ok' ? UI.name : UI.fg); text(c, g.txt, x + 9, yy + 36, 700, 21, '#fff', { cond: true });
    if (g.inf.after != null) { const ax = x + 9 + tw(font(700, 21, true), g.txt) + 6, a = `→ ${F.N(g.inf.after)}`, un = g.inf.unit === 'mm' ? ' mm' : '°'; text(c, un === '°' || ax + tw(font(500, 11.4), a + un) <= x + gw - 5 ? a + un : a, ax, yy + 35, 500, 11.4, UI.muted); }
    gauge(c, g, x + 9, gw - 18, yy + 49); text(c, g.note, x + 9, yy + 80, 400, 10, UI.muted); });
  return y + Math.ceil(ANG.length / cols) * (gh + GAP) - GAP + 12 - y0;
}
const HP = GIF ? panel(mctx, 0, true) : 0, H = Math.ceil((YS + HS + HP) / 2) * 2, GW = SW, GH = 2 * Math.round(H * Q / 2);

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

if (GIF) (async () => {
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
  let mp4 = null, flow = () => {}; if (opt.mp4 === '1') { mp4 = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${GW}x${GH}`, '-r', '25', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'wynik.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] }); mp4.stdin.on('error', () => flow()); mp4.stdin.on('drain', () => flow()); mp4.on('close', () => flow()); }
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
    const s = Math.max(1.2, Q * Math.pow(4.3e6 / buf.length, 2 / 3)).toFixed(2); console.error(`(${(buf.length / 1e6).toFixed(1)} MB to za dużo na telefon — rysuję jeszcze raz w skali ${s})`);
    process.exitCode = require('child_process').spawnSync(process.execPath, [__filename, ...process.argv.slice(2), '--scale', s], { stdio: 'inherit' }).status || 0; return;
  }
  const dur = stages.reduce((a, g) => a + g.f.d, 0) / 100;
  console.log(`${dst}  ${(buf.length / 1e6).toFixed(1)} MB, ${GW}×${GH}, ${n} klatek, ${dur.toFixed(1)} s${mp4 ? '\n' + path.join(dir, 'wynik.mp4') + '  ' + (fs.statSync(path.join(dir, 'wynik.mp4')).size / 1e6).toFixed(1) + ' MB' : ''}\nDo obejrzenia przed wysłaniem: ${kd}/`);
  console.log(`Decyzja: siodło ${sv.text}; ${BAR.toLowerCase()} ${bv.text}${sPlus || bPlus ? `; można lepiej: ${[sPlus && 'siodło ' + sPlus, bPlus && `${BAR.toLowerCase()} ${bPlus}`].filter(Boolean).join(', ')}` : ''}`);
  console.log(`Zatrzymania: ${SEG.map(s => `${s.name} — ${s.stops.map(q => `${q.ids.map(id => `${NAME[id].toLowerCase()} ${F.N(shown(s, id))}${s.m[id].unit === 'mm' ? ' mm' : '°'}`).join(' i ')} (${q.level === 'bad' ? `czerwony, ${FR_.STOP.bad} s: ` + tip(s, q.ids[0]).join(' ') : `żółty, ${FR_.STOP.warn} s`})`).join('; ') || 'brak, wszystko w normie'}`).join(' | ')}`);
  for (const s of SEG) { const a = s.B(180), b = s.B(s.dTop); console.log(`  ${s.name}: ${s.after ? '' : `${s.R.m} ${s.R.m === 1 ? 'obrót' : s.R.m < 5 ? 'obroty' : 'obrotów'} od ${(s.fr[0].n / srcFps).toFixed(1)} s filmu; `}linie przy 6:00 — kolano ${a.flex.toFixed(1)}° (${s.after ? 'zapowiedź' : 'pomiar'} ${shown(s, 'kneeBottom') == null ? '—' : shown(s, 'kneeBottom').toFixed(1)}°), u góry ${b.flex.toFixed(1)}° (${shown(s, 'kneeTop') == null ? '—' : shown(s, 'kneeTop').toFixed(1)}°), tułów ${(Math.atan2(-(a.shoulder.y - a.hip.y), fc * (a.shoulder.x - a.hip.x)) / D2R).toFixed(1)}°, łokieć ${F.angle(a.shoulder, a.elbow, a.wrist).toFixed(1)}°`); }
  console.error(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
})().catch(e => die(e.stack || String(e)));
