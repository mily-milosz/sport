#!/usr/bin/env node
// Podwójne sprawdzenie filmu — za każdym razem (ustalenie właściciela, 22.12.2026). Rower i zawodnik na filmie odbitym w lustrze są ci sami, więc
// kąty i decyzja muszą wyjść takie same. Różnica ponad tolerancję (mirror.js, TOL) znaczy, że któryś przebieg się pomylił, a decyzji jeszcze nie ma.
// Każdą klatkę modele pozy i tak oglądają wprost i w odbiciu (do wyniku idzie średnia), a tutaj cała reszta liczy się od nowa na odbitym filmie:
// but, suport, tarcza, ręka i noga z drugiego modelu, obroty, chwyty i ile przestawić.
//
//   node lustro.js <film> <katalog> [--landmarks PLIK]     (<katalog> — wynik analyze.js, sprzed kalibracji punktami)
//
// Uruchamia się samo na końcu analyze.js, z punktami z odbitego filmu policzonymi przy pierwszym czytaniu (--landmarks). Bez nich czyta film jeszcze
// raz, od zera. Drugi przebieg: <katalog>/lustro/. Wynik: lustro.json, decyzja potwierdzona w obu przebiegach w symulacja.json i result.json.
// Kod wyjścia: 0 — zgodne, 3 — nie zgadza się (wtedy w lustro/klatki/ są klatki kontrolne odbicia).
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process'), SM = require('./simulate.js');
const ENG = [path.resolve(__dirname, '../engine'), path.resolve(__dirname, '../../../../fit/js')].find(d => fs.existsSync(path.join(d, 'mirror.js'))), F = require(path.join(ENG, 'geom.js')), { compare, agree, TOL, MAIN, INFO } = require(path.join(ENG, 'mirror.js')); // to samo porównanie co na stronie
const N = (x, d = 1) => F.N(x, d), sg = (x, d = 1) => (x > 0 ? '+' : '') + N(x, d), die = t => { console.error(t); process.exit(2); };

const pos = process.argv.slice(2), li = pos.indexOf('--landmarks'), points = li < 0 ? null : path.resolve(pos.splice(li, 2)[1] || ''); if (pos.length !== 2 || pos.some(a => a.startsWith('--'))) die('Użycie: node lustro.js <film> <katalog z analyze.js> [--landmarks PLIK]');
const [film, dir] = pos.map(p => path.resolve(p)), out = path.join(dir, 'lustro'), t0 = Date.now();
if (!points && !fs.existsSync(film)) die('Nie ma pliku: ' + film); if (!fs.existsSync(path.join(dir, 'result.json'))) die(`Brak result.json w ${dir} — najpierw analyze.js`);
const A = SM.load(dir, 'result.json'); if (A.quality && A.quality.calib) die('Ten katalog jest po kalibracji punktami — podwójne sprawdzenie robi się na katalogu sprzed kalibracji.');
// ten sam sposób liczenia co pierwszy przebieg; ręczny suport odbija się razem z obrazem, a opcje modeli są już w gotowych punktach
const s = A.settings || {}, args = ['--style', s.style, '--crank', String(s.crank)].concat(s.clipon ? ['--clipon'] : [], s.grip ? ['--grip', s.grip] : [], ['--naklejki', String(s.naklejki || 0)]); // poprawka z naklejek ta sama co w pierwszym przebiegu: odbicie nie wie, czyja to historia
for (const [k, v] of Object.entries(s.args || {})) if (k === 'bb' || !points) args.push('--' + k, k === 'bb' && /,/.test(v) ? [SM.load(dir, 'ruch.json').w - parseFloat(v), v.split(',')[1]].join(',') : String(v));
const run = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 28, env: Object.assign({}, process.env, { BIKEFIT_LUSTRO: '1' }) }); if (r.status !== 0) { console.error(((r.stderr || '') + (r.stdout || '')).trim().split('\n').slice(-8).join('\n') || String(r.error)); process.exit(1); } };
fs.rmSync(path.join(dir, 'lustro.json'), { force: true }); if (!points) { fs.rmSync(out, { recursive: true, force: true }); console.error('Liczę film odbity w lustrze (tyle samo czasu co pierwszy przebieg)…'); }
run(process.execPath, [path.join(__dirname, 'analyze.js'), film, '--out', out, '--klatki', 'off', ...(points ? ['--landmarks', points] : []), ...args]);
const B = SM.load(out, 'result.json'), KA = SM.load(dir, 'keyframes.json'), KB = SM.load(out, 'keyframes.json'), C = compare(A, B);
// Samo kolano nad pedałem inne na filmie i w odbiciu (suport z tarczy trafił gdzie indziej) nie unieważnia kąta kolana, tułowia ani rąk. Wypada tylko ono (i tak jest do wglądu) —
// na filmie obcej osoby 82 i 56 mm wstrzymywało całą decyzję, choć kąty zgadzały się do 0,1°, a kolano na dole miało 62°.
if (!C.ok && C.bad.length && C.bad.length === C.problems.length && C.bad.every(q => q.id === 'kops')) { Object.assign(C, { ok: true, kopsOff: C.problems.join('; '), problems: [], bad: [] }); for (const q of [A, B]) q.quality.kopsOff = true; }
let S = null, noDecision = null;
try {
  const both = common => [SM.decide(A, KA, { common }), SM.decide(B, KB, { common })], P = both(null), { same, common, hint } = agree(v => (v ? both(v) : P).map(q => ({ move: q.list[0], hint: q.list[1], cost: q.cost })));
  Object.assign(C, { moves: { film: say(P[0]), odbicie: say(P[1]) }, same, common, hint }); S = SM.decide(A, KA, { common, hint });
} catch (e) { noDecision = e.message; }
function say(P) { const [s_, b_] = P.verdict, t = v => v.text + (v.plus ? ` (można lepiej: ${v.plus})` : ''); return `siodło ${t(s_)}; ${b_.label.toLowerCase()} ${t(b_)}`; }
// Trzecie sprawdzenie, niezależne od modelu pozy: siodło jest jedno, więc noga na dole powinna być w każdym chwycie tak samo zgięta
const kb = A.positions.filter(p => p.m.kneeBottom && p.m.kneeBottom.v != null).map(p => ({ name: p.name, v: p.m.kneeBottom.v })).sort((a, b) => a.v - b.v);
if (kb.length > 1) C.grips = { lo: kb[0], hi: kb[kb.length - 1], spread: +(kb[kb.length - 1].v - kb[0].v).toFixed(1), ok: kb[kb.length - 1].v - kb[0].v <= 3 };
fs.writeFileSync(path.join(dir, 'lustro.json'), JSON.stringify(Object.assign({ date: new Date().toISOString().slice(0, 10), film: path.basename(film) }, C), null, 1));
A.quality.mirrorCheck = { ok: C.ok, deg: C.deg && C.deg.d, mm: C.mm && C.mm.d, decision: C.common ? 'wspólna' : !!C.same, grips: C.grips ? C.grips.spread : null };
if (C.ok && S) SM.save(dir, A, S); else { A.verdict = []; fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(A, null, 1)); fs.rmSync(path.join(dir, 'symulacja.json'), { force: true }); } // bez zgodności nie ma decyzji

if (!C.ok && fs.existsSync(film)) run('python3', [path.join(__dirname, 'pose.py'), 'frames', film, path.join(out, 'keyframes.json'), path.join(out, 'klatki')]); // do obejrzenia, gdzie jest różnica
const col = t => String(t).padStart(24), T = ['PODWÓJNE SPRAWDZENIE — film / jego odbicie lustrzane (różnica)', '  ' + ''.padEnd(22) + C.rows.map(r => col(r.name.slice(0, 22))).join('')];
for (const id of MAIN.concat('kops', INFO)) if (C.rows.some(r => r.m[id])) T.push('  ' + (F.low(id) + (id === 'kops' ? ' mm' : '')).padEnd(22) + C.rows.map(r => { const x = r.m[id], d = id === 'kops' ? 0 : 1; return col(x ? `${N(x.a, d)} / ${N(x.b, d)} (${sg(x.d)})` : '—'); }).join(''));
T.push('', `Największa różnica kątów z wagą: ${C.deg ? `${N(C.deg.d)}° (${C.deg.name}, ${C.deg.at})` : '—'}${C.mm ? `; kolano nad pedałem ${N(C.mm.d, 0)} mm` : ''}. Zgodne, gdy do ${TOL.deg}° i ${TOL.mm} mm.`);
if (C.kopsOff) T.push(`Nie zgadza się tylko ${C.kopsOff}: suport albo oś pedału trafiły w jednym przebiegu gdzie indziej. Kolana nad pedałem dlatego nie podawaj, decyzji to nie zmienia: reszta jest zgodna. Do sprawdzenia: suport.png w obu katalogach.`);
if (C.grips) T.push(`Kolano na dole w chwytach: ${N(C.grips.lo.v)}° (${C.grips.lo.name}) – ${N(C.grips.hi.v)}° (${C.grips.hi.name}), rozrzut ${N(C.grips.spread)}°. Siodło jest jedno, więc noga powinna być wszędzie zgięta tak samo (dobrze do 3°)${C.grips.ok ? '.' : ' — TU SIĘ NIE ZGADZA: w którymś chwycie biodro albo kolano leży źle (albo zawodnik przesunął się na siodle). Obejrzyj klatki …-dol.png.'}`);
if (C.moves && C.moves.film !== C.moves.odbicie) T.push(`Rachunek: film — ${C.moves.film}; odbicie — ${C.moves.odbicie}.`);
T.push(C.ok ? noDecision ? 'WYNIK: ZGODNE — kąty można podać po obejrzeniu klatek, ale decyzji o ruchu nie ma:' : 'WYNIK: ZGODNE — po obejrzeniu klatek można podać decyzję.' : `WYNIK: NIE ZGADZA SIĘ — ${C.problems.join('; ')}.\nDecyzji nie ma. Porównaj te same klatki w ${path.join(dir, 'klatki')}/ i ${path.join(out, 'klatki')}/: w którym przebiegu punkt, okrąg korby albo chwyt jest nie tam (co dalej: references/pomiar.md).`);
if (C.ok) T.push('', noDecision || SM.report(A, S));
console.log(T.join('\n')); if (!points) console.error(`(${Math.round((Date.now() - t0) / 1000)} s)`); process.exitCode = C.ok ? 0 : 3;
