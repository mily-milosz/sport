// node fit/test/naklejki.test.js — poprawka kolana na dole z trzech naklejek: zapis w historii, użycie w decyzji i pomiar na narysowanym filmie (naklejki.py; bez opencv ta część się pomija)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const at = (...a) => a.map(p => path.resolve(__dirname, p)).find(p => fs.existsSync(p)), SK = at('../../.claude/skills/bikefit-film/scripts', '../scripts'), ENG = at('../js', '../engine'), F = require(path.join(ENG, 'geom.js')), M = require(path.join(ENG, 'motion.js'));
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nakl-')), env = Object.assign({}, process.env, { PYTHONDONTWRITEBYTECODE: '1' }); delete env.BIKEFIT_HISTORY;
const run = (cmd, a, input) => { const r = spawnSync(cmd, a, { cwd: d, encoding: 'utf8', env, input, maxBuffer: 1 << 28 }); return { code: r.status, txt: r.stdout + r.stderr }; }, js = (f, ...a) => run(process.execPath, [path.join(SK, f), ...a]);
const load = f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')), save = (f, q) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), JSON.stringify(q)); };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); }, near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg || ''}: ${a} zamiast ${b} ±${tol}`);

// Kolarz z wymiarów (geom.js: demo) kręci 11 s z kadencją 77 (przy 80 i 20 kl./s klatki trafiałyby wciąż w te same 15 położeń korby). Narzędzie widzi stawy z szumem 2 px, a kropki leżą tam, gdzie noga jest naprawdę
const W = 1000, H = 880, MM = 0.5, FPS = 20, N = 11 * FPS, SIDE = { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 }, pose = deg => F.demo({ crankDeg: deg, torso: 42, saddleH: 690 }).pts, TRUE = Array.from({ length: N }, (_, k) => pose(170 + k * 77 * 6 / FPS));
let seed = 5; const u = () => (seed = seed * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
const lms = TRUE.map((P, k) => { const lm = Array.from({ length: 33 }, () => [0.5, 0.3, 0.9]), Q = pose(350 + k * 77 * 6 / FPS); for (const j in SIDE) { lm[SIDE[j]] = [(P[j].x + 2 * g()) / W, (P[j].y + 2 * g()) / H, 0.95]; lm[SIDE[j] - 1] = [(Q[j].x + 2 * g()) / W, (Q[j].y + 2 * g()) / H, 0.6]; } return lm; });
const landmarks = (mirror, legs) => ({ video: { w: W, h: H, fps: FPS, dur: N / FPS, file: 'sztuczny.mp4' }, op: { w: W, h: H }, sampleFps: FPS, model: 'heavy', mirror: true, shoe: { used: false, why: 'dane sztuczne' },
  limbs: { used: true, legs, model: 'rtmpose-l', frames: 60, kneeNoise: 1, thigh: 212, shank: 215, shift: { hip: [0, 0] } }, frames: lms.map((lm, k) => ({ t: k / FPS, n: k, lm: mirror ? lm.map((_, j) => { const q = lm[j < 11 ? j : j + (j % 2 ? 1 : -1)]; return [1 - q[0], q[1], q[2]]; }) : lm })) });
save('punkty/landmarks.json', landmarks(false, true)); save('punkty/lustro/landmarks.json', landmarks(true, true)); save('bez/landmarks.json', landmarks(false, false));
save('osoba.json', { profile: { who: 'T.', crank: 172.5, style: 'endurance' }, log: [], films: [{ id: 'film-01', date: '2026-01-01', source: {}, settings: { style: 'endurance' }, quality: {}, positions: [], verdict: [] }] });
const analyze = (out, ...a) => js('analyze.js', 'sztuczny.mp4', '--out', out, '--landmarks', 'punkty/landmarks.json', '--klatki', 'off', '--history', 'osoba.json', ...a), knee = out => load(out + '/result.json').positions[0].m.kneeBottom, before = analyze('a'), RAW = knee('a').v;

t('bez poprawki wynik nie wie nic o naklejkach', () => { assert.strictEqual(before.code, 0, before.txt); assert(!/naklej/.test(before.txt)); assert.strictEqual(knee('a').raw, undefined); assert.strictEqual(load('a/result.json').settings.naklejki, undefined); assert.strictEqual(load('a/symulacja.json').dots, undefined); near(RAW, 180 - F.angle(...['hip', 'knee', 'ankle'].map(j => pose(180)[j])), 1, 'kolano przy 6:00'); });
t('do historii trafia tylko pewny pomiar z rozsądną liczbą, a reszta pliku zostaje', () => {
  const calib = q => { save('a/naklejki.json', q); return js('history.js', 'calib', 'a', '--history', 'osoba.json'); }, was = load('osoba.json'), good = { ok: true, diff: 3.3, sd: 0.8, n: 31, film: 'sztuczny.mp4', date: '2026-12-24' };
  let r = calib({ ok: false, why: ['kropkę na kolanie widać tylko na 40% klatek'] }); assert(r.code === 2 && /niepewny/.test(r.txt) && /na kolanie/.test(r.txt), r.txt);
  for (const diff of [12, -10.1, null]) assert.strictEqual(calib(Object.assign({}, good, { diff })).code, 2, String(diff)); assert.deepStrictEqual(load('osoba.json'), was);
  r = calib(good); assert.strictEqual(r.code, 0, r.txt); assert.deepStrictEqual(load('osoba.json').profile, Object.assign({}, was.profile, { calib: { knee: 3.3, sd: 0.8, n: 31, film: 'sztuczny.mp4', data: '2026-12-24' } })); assert.deepStrictEqual(load('osoba.json').films, was.films);
  assert(/do kolana na dole dodaję \+3,3°.*31 obrotów/.test(js('history.js', 'table', '--history', 'osoba.json').txt));
});
t('poprawka idzie do decyzji, do odbicia w lustrze i na wydruk, a odczyt zostaje obok', () => {
  const r = analyze('b'), k = knee('b'), S = load('b/symulacja.json'), C = load('b/lustro.json'); assert.strictEqual(r.code, 0, r.txt); near(k.v, RAW + 3.3, 1e-9); assert.strictEqual(k.raw, RAW);
  const m = r.txt.match(/kolano na dole (\d+,\d)° \+ 3,3° z naklejek = (\d+,\d)°/), v = m && m.slice(1).map(x => parseFloat(x.replace(',', '.'))); assert(m, r.txt); near(v[0], RAW, 0.051); near(v[1], v[0] + 3.3, 1e-6);
  assert(C.ok && Math.abs(C.rows[0].m.kneeBottom.a - k.v) < 0.06 && Math.abs(C.rows[0].m.kneeBottom.b - k.v) < 1, JSON.stringify(C.rows[0].m.kneeBottom)); near(S.mean.now.kneeBottom, k.v, 0.06);
  const up = q => q.move.su + (q.hint ? q.hint.move.su : 0), S0 = load('a/symulacja.json'); assert(up(S) >= up(S0) + 5, `bardziej zgięte kolano to siodło wyżej: ${up(S0)} → ${up(S)} mm`); near(S.per10['siodło 10 mm w górę'].kneeBottom, S0.per10['siodło 10 mm w górę'].kneeBottom, 1e-9, 'model nogi jest z odczytu');
  assert(js('simulate.js', 'b').txt.includes(m[0])); assert.strictEqual(js('history.js', 'add', 'b/result.json', '--history', 'osoba.json').code, 0); const f = load('osoba.json').films[1]; near(f.positions[0].m.kneeBottom.v, RAW, 0.051, 'w historii zostaje odczyt'); assert.strictEqual(f.settings.naklejki, 3.3);
});
t('poprawkę da się wyłączyć; nie dotyczy biodra z pierwszego modelu pozy, a zepsuta w pliku zatrzymuje analizę', () => {
  const same = o => { const q = load(o + '/result.json'); return JSON.stringify([q.positions, q.verdict, q.settings]); }; analyze('c', '--naklejki', '0'); assert.strictEqual(same('c'), same('a'));
  const r = js('analyze.js', 'sztuczny.mp4', '--out', 'e', '--landmarks', 'bez/landmarks.json', '--klatki', 'off', '--lustro', 'off', '--history', 'osoba.json'); assert(/poprawki nie dodaję/.test(r.txt), r.txt); assert.strictEqual(knee('e').raw, undefined);
  const q = load('osoba.json'); q.profile.calib.knee = 33; save('zla.json', q); const z = js('analyze.js', 'sztuczny.mp4', '--out', 'f', '--landmarks', 'punkty/landmarks.json', '--klatki', 'off', '--history', 'zla.json'); assert(z.code === 2 && /profile\.calib/.test(z.txt), z.txt);
});

// ── pomiar: film z nogą w spodenkach i z kropkami 16 mm ──
const PY = `import sys, json, cv2, numpy as np
q = json.load(sys.stdin); v = cv2.VideoWriter(q["out"], cv2.VideoWriter_fourcc(*"mp4v"), q["fps"], (q["w"], q["h"])); P = lambda p: tuple(int(round(a * 16)) for a in p)
for f in q["frames"]:
    im = np.full((q["h"], q["w"], 3), (188, 196, 204), np.uint8)
    for a, b, w, c in f["lines"]: cv2.line(im, P(a), P(b), c, w, cv2.LINE_AA, 4)
    for p in f["dots"]: cv2.circle(im, P(p), 64, (60, 205, 70), -1, cv2.LINE_AA, 4)
    v.write(cv2.GaussianBlur(im, (0, 0), 0.8))
v.release()`;
const has = run('python3', ['-c', 'import cv2, numpy']).code === 0; if (!has) console.log('pominięte: pomiar na filmie (brak python3 z opencv i numpy)');
const xy = (p, o = [0, 0]) => [p.x + o[0] * MM, p.y - o[1] * MM], mix = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }), SKIN = [120, 150, 205], DARK = [45, 38, 36], bend = (a, b, c) => { const q = ([x, y]) => ({ x, y }); return 180 - F.angle(q(a), q(b), q(c)); };
// off: przesunięcie kropek w mm (do przodu, w górę); more: dodatkowa kropka na biodrze; skip: staw bez kropki; shorts: kolor spodenek
function film(o = {}) {
  const off = Object.assign({ hip: [-15, 0], knee: [0, 0], ankle: [0, 0] }, o.off), dots = P => ['hip', 'knee', 'ankle'].map(j => xy(P[j], off[j]));
  const r = run('python3', ['-c', PY], JSON.stringify({ out: 'k.mp4', w: W, h: H, fps: FPS, frames: TRUE.map(P => ({ lines: [[xy(P.hip), xy(P.shoulder), 95, [200, 120, 90]], [xy(P.knee), xy(P.ankle), 44, SKIN], [xy(P.hip), xy(P.knee), 60, SKIN], [xy(P.hip), xy(mix(P.hip, P.knee, 0.7)), 86, o.shorts || DARK], [xy(P.heel), xy(P.toe), 26, [235, 235, 235]]],
    dots: dots(P).filter((_, i) => i !== o.skip).concat(o.more ? [xy(P.hip, [35, -40])] : []) })) })); assert.strictEqual(r.code, 0, r.txt);
  // prawda: ta sama średnia przy 6:00 z narysowanych kropek i z odczytu narzędzia na wszystkich klatkach
  const q = load('a/ruch.json').positions[0].frames.filter(f => f.crank != null), mean = f => M.wave(q.map(k => k.crank), q.map(f)).at(0.5), m = run('python3', [path.join(SK, 'naklejki.py'), 'k.mp4', 'a'].concat(o.color ? ['--kolor', o.color] : [])); return Object.assign(m, { J: load('a/naklejki.json'), want: mean(k => bend(...dots(TRUE[k.n]))) - mean(k => k.knee_deg) });
}
if (has) {
  t('naklejki.py odzyskuje zadane przesunięcie (sama rozpoznaje kolor) i mówi, o ile biodro leży obok', () => {
    const a = film(); assert.strictEqual(a.code, 0, a.txt); assert.strictEqual(a.J.color, 'zielony'); near(a.J.diff, a.want, 0.5, 'biodro 15 mm do tyłu'); near(a.J.tool, RAW, 0.3); near(a.J.hip.fwd, 15, 2); near(a.J.hip.up, 0, 2); assert(a.J.n >= 12 && a.J.sd < 1.5 && fs.statSync(path.join(d, 'a/naklejki-kontrola.png')).size > 5e4, a.txt);
    const b = film({ off: { hip: [-30, 8], knee: [3, -10] } }); near(b.J.diff, b.want, 0.5, 'biodro 30 mm do tyłu, kolano niżej'); assert(b.J.diff > a.J.diff + 1);
  });
  t('nie wiem zamiast liczby: brak kropek, dwie z trzech, dwie podobne, spodenki w tym samym kolorze, kropka na złym miejscu', () => {
    const none = (o, re) => { const r = film(o); assert(r.code === 3 && !r.J.ok && r.J.diff === undefined && r.J.knee === undefined && re.test(r.J.why.join('; ')), JSON.stringify(r.J)); assert(/liczby nie podaję/.test(r.txt)); };
    none({ skip: 1, color: 'zielony' }, /kropkę na kolanie widać tylko na 0%/); none({ more: true, color: 'zielony' }, /na biodrze są dwie podobne/); none({ shorts: [60, 205, 70], color: 'zielony' }, /na biodrze widać tylko/);
    none({ off: { hip: [0, 95] }, color: 'zielony' }, /na biodrze leży \d+ mm od stawu/); none({ off: { knee: [30, 0] }, color: 'zielony' }, /kropka na kolanie albo na kostce/); none({ color: 'rozowy' }, /na biodrze widać tylko na 0%/);
    assert.strictEqual(js('history.js', 'calib', 'a', '--history', 'osoba.json').code, 2, 'niepewnego nie da się zapisać');
  });
}
fs.rmSync(d, { recursive: true, force: true });
console.log(`\n${n} testów OK`);
