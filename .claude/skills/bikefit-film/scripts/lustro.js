#!/usr/bin/env node
// Podwójne sprawdzenie filmu — za każdym razem (ustalenie właściciela, 22.12.2026). Ten sam film odbity w lustrze liczę drugi raz od
// początku: punkty ciała, but, tarcza, obroty, chwyty i estymacja siodła i kierownicy. Rower i zawodnik są ci sami, więc kąty i decyzja
// muszą wyjść takie same. Różnica ponad powtarzalność pomiaru znaczy, że któryś przebieg się pomylił, a decyzji jeszcze nie ma.
//
//   node lustro.js <film> <katalog>      (<katalog> — wynik analyze.js, sprzed kalibracji punktami)
//
// Odbicie powstaje przy czytaniu filmu (bez przekodowania); wynik drugiego przebiegu: <katalog>/lustro/. Porównanie: <katalog>/lustro.json
// i quality.mirrorCheck w result.json (trafia do historii). Kod wyjścia: 0 — zgodne, 3 — nie zgadza się.
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const TOL = { deg: 2, mm: 10, move: 5 }; // powtarzalność pomiaru (martwa strefa) i najmniejszy ruch, jaki zalecam
const MAIN = [['kneeBottom', 'kolano na dole'], ['kneeTop', 'kolano u góry'], ['hipTop', 'biodro u góry'], ['torso', 'tułów'], ['shoulderWrist', 'bark do nadgarstka']]; // z wagą — decydują
const INFO = [['shoulder', 'bark do łokcia'], ['elbow', 'łokieć'], ['foot', 'stopa na dole'], ['ankleRange', 'praca kostki']]; // tylko do wglądu
const MOVES = [['saddleUp', 'siodło w górę'], ['saddleBack', 'siodło do tyłu'], ['barFwd', 'kierownica do przodu'], ['barUp', 'kierownica w górę']];
const N = (x, d = 1) => (+x).toFixed(d).replace('.', ','), sg = (x, d = 1) => (x > 0 ? '+' : '') + N(x, d);

// A, B: result.json filmu i odbicia; SA, SB: symulacja.json (estymacja bez narzuconej decyzji) albo null
function compare(A, B, SA, SB) {
  const len = s => s.reduce((a, [x, y]) => a + y - x, 0), common = (p, q) => p.spans.reduce((a, [x, y]) => a + q.spans.reduce((b, [u, v]) => b + Math.max(0, Math.min(y, v) - Math.max(x, u)), 0), 0);
  const rows = [], problems = [], used = new Set(); let deg = null, mm = null;
  for (const p of A.positions) {
    const q = B.positions.filter(b => b.kind === p.kind && !used.has(b)).sort((a, b) => common(p, b) - common(p, a))[0];
    if (!q || common(p, q) < 0.5 * Math.min(len(p.spans), len(q.spans))) { problems.push(`chwyt „${p.name}” wyszedł tylko na filmie, w odbiciu nie`); continue; }
    used.add(q); const m = {};
    for (const [id, name] of MAIN.concat(INFO, [['kops', 'kolano nad pedałem']])) {
      const a = p.m[id] && p.m[id].v, b = q.m[id] && q.m[id].v; if (a == null || b == null) continue;
      const d = b - a, big = Math.abs(d), main = MAIN.some(x => x[0] === id); m[id] = { a: +a.toFixed(1), b: +b.toFixed(1), d: +d.toFixed(1) };
      if (id === 'kops') { if (!mm || big > mm.d) mm = { d: +big.toFixed(1), at: p.name }; if (big > TOL.mm) problems.push(`${name} (${p.name}): ${N(a, 0)} i ${N(b, 0)} mm`); }
      else if (main) { if (!deg || big > deg.d) deg = { d: +big.toFixed(1), id, name, at: p.name }; if (big > TOL.deg) problems.push(`${name} (${p.name}): ${N(a)}° i ${N(b)}°`); }
    }
    rows.push({ kind: p.kind, name: p.name, n: [p.n, q.n], m });
  }
  for (const b of B.positions) if (!used.has(b)) problems.push(`chwyt „${b.name}” wyszedł tylko w odbiciu`);
  const mv = s => s && s.best && s.best.move, a = mv(SA), b = mv(SB); let same = null;
  if (a && b) { same = MOVES.every(([k]) => Math.abs((a[k] || 0) - (b[k] || 0)) <= TOL.move); if (!same) problems.push(`estymacja: film — ${SA.best.text}; odbicie — ${SB.best.text}`); }
  if (!rows.length) problems.push('nie ma czego porównać');
  return { ok: !problems.length, deg, mm, decision: same, moves: a && b ? { film: SA.best.text, odbicie: SB.best.text } : null, problems, rows };
}
module.exports = { compare, TOL };
if (require.main !== module) return;

const pos = process.argv.slice(2).filter(a => !a.startsWith('--')); if (pos.length !== 2) { console.error('Użycie: node lustro.js <film> <katalog z analyze.js>'); process.exit(2); }
const [film, dir] = pos.map(p => path.resolve(p)), out = path.join(dir, 'lustro'), t0 = Date.now(), read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
if (!fs.existsSync(film) || !fs.existsSync(path.join(dir, 'result.json'))) { console.error(!fs.existsSync(film) ? 'Nie ma pliku: ' + film : `Brak result.json w ${dir} — najpierw analyze.js`); process.exit(2); }
const A = read(path.join(dir, 'result.json')); if (A.quality && A.quality.calib) { console.error('Ten katalog jest po kalibracji punktami — podwójne sprawdzenie robi się na katalogu sprzed kalibracji.'); process.exit(2); }
// ten sam sposób liczenia co pierwszy przebieg; ręczny suport odbija się razem z obrazem
const s = A.settings || {}, args = ['--style', s.style, '--crank', String(s.crank)].concat(s.clipon ? ['--clipon'] : []);
for (const [k, v] of Object.entries(s.args || {})) args.push('--' + k, k === 'bb' && /,/.test(v) ? [read(path.join(dir, 'ruch.json')).w - parseFloat(v), v.split(',')[1]].join(',') : String(v));
const run = (cmd, a, env) => { const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 28, env: Object.assign({}, process.env, env || {}) }); if (r.status !== 0) { console.error(((r.stderr || '') + (r.stdout || '')).trim().split('\n').slice(-8).join('\n') || String(r.error)); process.exit(1); } };
fs.rmSync(out, { recursive: true, force: true }); fs.rmSync(path.join(dir, 'lustro.json'), { force: true });
console.error('Liczę film odbity w lustrze (tyle samo czasu co pierwszy przebieg)…');
run(process.execPath, [path.join(__dirname, 'analyze.js'), film, '--out', out, ...args], { BIKEFIT_LUSTRO: '1' });
const est = (d, f) => { run('python3', [path.join(__dirname, 'simulate.py'), d, '--json', f]); return read(f); }; // estymacja, nie narzucona decyzja
const B = read(path.join(out, 'result.json')), C = compare(A, B, est(dir, path.join(out, 'estymacja-film.json')), est(out, path.join(out, 'symulacja.json')));
fs.writeFileSync(path.join(dir, 'lustro.json'), JSON.stringify(Object.assign({ date: new Date().toISOString().slice(0, 10), film: path.basename(film) }, C), null, 1));
A.quality.mirrorCheck = { ok: C.ok, deg: C.deg && C.deg.d, mm: C.mm && C.mm.d, decision: C.decision }; fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(A, null, 1));

const col = t => String(t).padStart(24), T = ['PODWÓJNE SPRAWDZENIE — film / jego odbicie lustrzane (różnica)', '  ' + ''.padEnd(22) + C.rows.map(r => col(r.name.slice(0, 22))).join('')];
for (const [id, name] of MAIN.concat([['kops', 'kolano nad pedałem mm']], INFO)) if (C.rows.some(r => r.m[id])) T.push('  ' + name.padEnd(22) + C.rows.map(r => { const x = r.m[id], d = id === 'kops' ? 0 : 1; return col(x ? `${N(x.a, d)} / ${N(x.b, d)} (${sg(x.d)})` : '—'); }).join(''));
T.push('', `Największa różnica kątów z wagą: ${C.deg ? `${N(C.deg.d)}° (${C.deg.name}, ${C.deg.at})` : '—'}${C.mm ? `; kolano nad pedałem ${N(C.mm.d, 0)} mm` : ''}. Zgodne, gdy do ${TOL.deg}° i ${TOL.mm} mm.`);
if (C.moves) T.push(`Estymacja: film — ${C.moves.film}; odbicie — ${C.moves.odbicie}.`);
T.push(C.ok ? 'WYNIK: ZGODNE — można oceniać film i podać decyzję.' : `WYNIK: NIE ZGADZA SIĘ — ${C.problems.join('; ')}.\nNie podawaj jeszcze decyzji. Porównaj te same klatki w ${path.join(dir, 'klatki')}/ i ${path.join(out, 'klatki')}/: w którym przebiegu punkt, okrąg korby albo chwyt jest nie tam.`);
console.log(T.join('\n')); console.error(`(${Math.round((Date.now() - t0) / 1000)} s)`); process.exitCode = C.ok ? 0 : 3;
