// node fit/test/history.test.js — historia fittingu (history.js w skillu bikefit-film): osobny plik innej osoby nie miesza się z historią właściciela
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const JS = path.resolve(__dirname, '../../.claude/skills/bikefit-film/scripts/history.js'), REPO = path.resolve(__dirname, '../history/bikefit-historia.json'), before = fs.readFileSync(REPO, 'utf8');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-')), env = Object.assign({}, process.env); delete env.BIKEFIT_HISTORY; const run = (...a) => { const r = spawnSync(process.execPath, [JS, ...a], { cwd: d, encoding: 'utf8', env }); return { code: r.status, txt: r.stdout + r.stderr }; };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); }, load = f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
fs.writeFileSync(path.join(d, 'r.json'), JSON.stringify({ analyzed: '2026-12-24', engine: 'x', source: { file: 'a.mp4', fps: 30, dur: 30 }, settings: { style: 'race', crank: 165 }, quality: { mirrorCheck: { ok: true, deg: 0.2 } }, positions: [], verdict: [] }));
t('nowa osoba ma własny plik; korba z przecinkiem jest liczbą, a bzdura nie przechodzi', () => {
  assert.strictEqual(run('new', 'a.json', '--who', 'A.', '--crank', '167,5', '--style', 'tri').code, 0); assert.deepStrictEqual(load('a.json').profile, { who: 'A.', crank: 167.5, style: 'tt' });
  assert.strictEqual(run('new', 'a.json', '--who', 'A.').code, 2); assert.strictEqual(run('new', 'b.json', '--who', 'B.', '--crank', '16.5').code, 2); assert.strictEqual(run('new', 'c.json').code, 2);
});
t('wpis wraca do wskazanego pliku, a historia właściciela zostaje nietknięta', () => {
  const r = run('add', 'r.json', '--history', 'a.json', '--changes', 'pierwszy film'); assert.strictEqual(r.code, 0, r.txt); assert(/korbą 165,0 mm, a profil w tej historii ma 167,5/.test(r.txt), r.txt);
  assert.strictEqual(load('a.json').films.length, 1); assert.strictEqual(run('log', '--text', 'siodło 5 mm w górę', '--history', 'a.json').code, 0); assert.strictEqual(load('a.json').log.length, 1); assert.strictEqual(fs.readFileSync(REPO, 'utf8'), before);
});
t('ten sam film drugi raz: pyta o --id, zamiast dopisać go podwójnie', () => {
  const r = run('add', 'r.json', '--history', 'a.json'); assert.strictEqual(r.code, 2); assert(/film-01/.test(r.txt)); assert.strictEqual(run('add', 'r.json', '--history', 'a.json', '--id', 'film-01', '--feel', 'lepiej').code, 0); assert.strictEqual(load('a.json').films.length, 1); assert.strictEqual(load('a.json').films[0].changes, 'pierwszy film');
});
t('historia innej osoby nigdy nie jest brana sama, nawet pod nazwą właściciela; literówka i uszkodzony plik mówią, co zrobić', () => {
  fs.copyFileSync(path.join(d, 'a.json'), path.join(d, 'bikefit-historia-a.json')); assert(!run('where').txt.includes('historia-a.json'), run('where').txt);
  let r = run('table', '--history', 'nie-ma.json'); assert(r.code === 2 && /history\.js new/.test(r.txt), r.txt); fs.writeFileSync(path.join(d, 'zly.json'), '{"profile":'); r = run('table', '--history', 'zly.json'); assert(r.code === 2 && /uszkodzony/.test(r.txt) && !/at /.test(r.txt), r.txt);
});
fs.rmSync(d, { recursive: true, force: true });
console.log(`\n${n} testów OK`);
