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
const ENG = [path.resolve(__dirname, '../engine'), path.resolve(__dirname, '../../../../fit/js')].find(d => fs.existsSync(path.join(d, 'mirror.js')));
if (!ENG) { console.error('Brak silnika (engine/ w skillu albo fit/js/ w repozytorium).'); process.exit(1); }
const { compare, pick, TOL, MAIN, INFO, MOVES } = require(path.join(ENG, 'mirror.js')); // to samo porównanie co na stronie
const N = (x, d = 1) => (+x).toFixed(d).replace('.', ','), sg = (x, d = 1) => (x > 0 ? '+' : '') + N(x, d);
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
const SA = est(dir, path.join(out, 'estymacja-film.json')), SB = est(out, path.join(out, 'symulacja.json')), B = read(path.join(out, 'result.json')), C = compare(A, B, SA, SB);
// Kąty i chwyty zgodne, a estymacje różnią się ruchem na granicy opłacalności: pomiar jest ten sam, więc biorę decyzję wspólną dla obu
// przebiegów (mirror.js → pick, jak na stronie) zamiast wstrzymywać wynik.
if (C.decision === false && !C.bad.length && C.problems.length === 1) {
  const f = path.join(out, 'proba.json'), v = S => MOVES.map(([k]) => S.best.move[k] || 0), at = (d, m) => { run('python3', [path.join(__dirname, 'simulate.py'), d, '--saddle-h', m[0], '--saddle-x', -m[1], '--bar-x', m[2], '--bar-h', m[3], '--json', f].map(String)); return read(f).best; };
  const m = pick(v(SA), v(SB), x => at(dir, x).cost + at(out, x).cost), b = at(dir, m); fs.rmSync(f, { force: true });
  Object.assign(C, { ok: true, decision: 'wspólna', problems: [], move: Object.fromEntries(MOVES.map(([k], i) => [k, m[i]])), moveText: m.some(Boolean) ? b.text : 'zostaw', args: `--saddle-h ${m[0]} --saddle-x ${-m[1]} --bar-h ${m[3]} --bar-x ${m[2]}` });
}
// Podpowiedź ku środkowi normy („możesz lepiej”) też musi wyjść w obu przebiegach: biorę wspólną część; bierze ją stąd simulate.py. Nie wstrzymuje wyniku.
{ const v = S => MOVES.map(([k]) => (S.better && S.better.move[k]) || 0), a = v(SA), b = v(SB); C.hint = a.map((x, i) => x * b[i] <= 0 ? 0 : Math.abs(x - b[i]) <= TOL.move ? x : Math.sign(x) * Math.min(Math.abs(x), Math.abs(b[i])));
  C.hintText = { film: SA.better ? SA.better.text : 'brak', odbicie: SB.better ? SB.better.text : 'brak' }; }
// Trzecie sprawdzenie, niezależne od modelu pozy: siodło jest jedno, więc noga na dole powinna być w każdym chwycie tak samo zgięta
const kb = A.positions.filter(p => p.m.kneeBottom && p.m.kneeBottom.v != null).map(p => ({ name: p.name, v: p.m.kneeBottom.v })).sort((a, b) => a.v - b.v);
if (kb.length > 1) C.grips = { lo: kb[0], hi: kb[kb.length - 1], spread: +(kb[kb.length - 1].v - kb[0].v).toFixed(1), ok: kb[kb.length - 1].v - kb[0].v <= 3 };
fs.writeFileSync(path.join(dir, 'lustro.json'), JSON.stringify(Object.assign({ date: new Date().toISOString().slice(0, 10), film: path.basename(film) }, C), null, 1));
A.quality.mirrorCheck = { ok: C.ok, deg: C.deg && C.deg.d, mm: C.mm && C.mm.d, decision: C.decision, grips: C.grips ? C.grips.spread : null }; fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(A, null, 1));

const col = t => String(t).padStart(24), T = ['PODWÓJNE SPRAWDZENIE — film / jego odbicie lustrzane (różnica)', '  ' + ''.padEnd(22) + C.rows.map(r => col(r.name.slice(0, 22))).join('')];
for (const [id, name] of MAIN.concat([['kops', 'kolano nad pedałem mm']], INFO)) if (C.rows.some(r => r.m[id])) T.push('  ' + name.padEnd(22) + C.rows.map(r => { const x = r.m[id], d = id === 'kops' ? 0 : 1; return col(x ? `${N(x.a, d)} / ${N(x.b, d)} (${sg(x.d)})` : '—'); }).join(''));
T.push('', `Największa różnica kątów z wagą: ${C.deg ? `${N(C.deg.d)}° (${C.deg.name}, ${C.deg.at})` : '—'}${C.mm ? `; kolano nad pedałem ${N(C.mm.d, 0)} mm` : ''}. Zgodne, gdy do ${TOL.deg}° i ${TOL.mm} mm.`);
if (C.grips) T.push(`Kolano na dole w chwytach: ${N(C.grips.lo.v)}° (${C.grips.lo.name}) – ${N(C.grips.hi.v)}° (${C.grips.hi.name}), rozrzut ${N(C.grips.spread)}°. Siodło jest jedno, więc noga powinna być wszędzie zgięta tak samo (dobrze do 3°)${C.grips.ok ? '.' : ' — TU SIĘ NIE ZGADZA: w którymś chwycie biodro albo kolano leży źle (albo zawodnik przesunął się na siodle). Obejrzyj klatki …-dol.png.'}`);
if (C.moves) T.push(`Estymacja: film — ${C.moves.film}; odbicie — ${C.moves.odbicie}.`);
if (C.hintText.film !== 'brak' || C.hintText.odbicie !== 'brak') T.push(`Podpowiedź ku środkowi normy: film — ${C.hintText.film}; odbicie — ${C.hintText.odbicie}${C.hint.some(Boolean) ? '' : ' — nie wychodzi w obu, więc jej nie będzie'}.`);
if (C.decision === 'wspólna') T.push(`Kąty te same, ruchy różnią się tylko tym, co stoi na granicy opłacalności. DECYZJA WSPÓLNA: ${C.moveText}. Kąty po niej: simulate.py ${dir} ${C.args}`);
T.push(C.ok ? 'WYNIK: ZGODNE — można oceniać film i podać decyzję.' : `WYNIK: NIE ZGADZA SIĘ — ${C.problems.join('; ')}.\nNie podawaj jeszcze decyzji. Porównaj te same klatki w ${path.join(dir, 'klatki')}/ i ${path.join(out, 'klatki')}/: w którym przebiegu punkt, okrąg korby albo chwyt jest nie tam.`);
console.log(T.join('\n')); console.error(`(${Math.round((Date.now() - t0) / 1000)} s)`); process.exitCode = C.ok ? 0 : 3;
