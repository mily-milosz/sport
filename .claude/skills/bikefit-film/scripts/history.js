#!/usr/bin/env node
// Historia bike fittingu w jednym pliku bikefit-historia.json: profil roweru, dziennik zmian i odczuć, liczby i decyzja z każdego filmu.
// Bez nagrań, klatek i punktów ciała klatka po klatce.
//
//   node history.js table                       porównanie wszystkich filmów, pozycja po pozycji, i dziennik
//   node history.js add <result.json> [--changes "co zmieniono na rowerze przed tym filmem"] [--feel "odczucia z jazdy"]
//                                     [--note "uwagi do nagrania"] [--date RRRR-MM-DD] [--id film-06] [--out PLIK]
//                                               --id filmu, który już jest: nowe liczby, a data, zmiany, odczucia i uwagi zostają (chyba że podasz nowe)
//   node history.js log --text "co zmieniono / co było czuć" [--date RRRR-MM-DD] [--out PLIK]
//   node history.js where                       który plik historii jest używany
//   node history.js new <plik> --who "skrót" [--crank MM] [--style endurance|race|tri|xc|mtb] [--note "rower"]
//                                               osobna historia innej osoby; dalej podawaj ten plik przez --history tutaj i w analyze.js
//
// Skąd plik: --history PLIK albo BIKEFIT_HISTORY (musi istnieć); inaczej najnowszy bikefit-historia.json z katalogu roboczego,
// wgranych plików i plików projektu; potem fit/history/ w repozytorium; na końcu zalążek z assets/ skilla. Historia innej osoby (profile.who) nigdy nie jest
// brana sama — tylko przez --history, a zapis wraca do tego samego pliku.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const NAME = 'bikefit-historia.json', SKILL = path.resolve(__dirname, '..');
const REPO = path.resolve(SKILL, '../../../fit/history', NAME), SEED = path.join(SKILL, 'assets', NAME), OUTDIR = '/mnt/user-data/outputs';
const LOOK = [process.cwd(), '/mnt/user-data/uploads', OUTDIR, '/mnt/user-data', '/mnt/project', '/mnt/data', path.join(os.homedir(), 'uploads')];
// Dokument projektu na claude.ai leży w kontenerze z folderem w nazwie: /mnt/project/claude_bikefit-historia.json. Do 22.12 skrypt go nie widział
// i brał zalążek ze skilla, więc nowa rozmowa nie znała ostatnich filmów.
const MATCH = /^(?:[\w-]*_)?bikefit-historia.*\.json$/i;
// skąd jest suport (środek okręgu korby): nazwa na wydruku analizy i w tabeli
const BB_SRC = { but: 'środek okręgu osi pedału pod butem', stopa: 'środek okręgu osi pedału ze stopy (drugi model)', tarcza: 'środek tarczy na tle', punkty: 'z osi pedału wskazanych ręcznie', manual: 'podany ręcznie' };
const BB_SHORT = { but: 'buta', stopa: 'stopy', tarcza: 'tarczy', punkty: 'osi ped.', manual: 'ręcznie' };

const who = f => { try { return (JSON.parse(fs.readFileSync(f, 'utf8')).profile || {}).who || null; } catch (e) { return null; } }; // czyja to historia; właściciel — bez podpisu
function locate(explicit) {
  const e = explicit || process.env.BIKEFIT_HISTORY;
  if (e) { const f = path.resolve(e); if (!fs.existsSync(f)) { console.error(`Nie ma pliku historii: ${f}\nDla nowej osoby załóż go: node ${path.join(__dirname, 'history.js')} new "${f}" --who "skrót" --crank MM --style endurance`); process.exit(2); } return f; } // literówka w ścieżce nie może założyć pustej historii w miejsce prawdziwej
  const found = [];
  for (const d of LOOK) { try { for (const f of fs.readdirSync(d)) if (MATCH.test(f) && !who(path.join(d, f))) found.push(path.join(d, f)); } catch (x) {} }
  if (found.length) return found.map(f => [fs.statSync(f).mtimeMs, f]).sort((a, b) => b[0] - a[0])[0][1];
  return [REPO, SEED].find(f => fs.existsSync(f)) || null;
}
function read(explicit) {
  const file = locate(explicit);
  let data = {}; if (file) try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`Plik historii jest uszkodzony (${e.message}): ${file}\nPopraw go albo wskaż inny przez --history.`); process.exit(2); }
  return { file, data: Object.assign({ profile: {}, log: [], films: [] }, data) };
}
function write(file, data) {
  // czytelnie, ale zwięźle: najgłębsze obiekty w jednej linii
  const s = JSON.stringify(data, null, 1).replace(/\{[^{}]*\}/g, m => m.replace(/\s*\n\s*/g, ' ')).replace(/\[[^\[\]{}]*\]/g, m => m.replace(/\s*\n\s*/g, ' '));
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s + '\n');
}
const canWrite = f => { try { fs.accessSync(f, fs.constants.W_OK); return true; } catch (e) { return false; } };
// own — plik wskazany przez --history: zapis wraca do niego. Do 23.12 na claude.ai wpis innej osoby lądował w outputs/bikefit-historia.json i udawał historię właściciela
const target = (src, out, own) => out ? path.resolve(out) : own ? (canWrite(src) ? src : path.join(fs.existsSync(OUTDIR) ? OUTDIR : '.', path.basename(src))) : src === REPO || (!src && fs.existsSync(path.dirname(REPO))) ? REPO : fs.existsSync(OUTDIR) ? path.join(OUTDIR, NAME) : src && src !== SEED ? src : path.resolve(NAME);
module.exports = { NAME, BB_SRC, locate, read, write };
if (require.main !== module) return;

const F = require(path.join([path.join(SKILL, 'engine'), path.resolve(SKILL, '../../../fit/js')].find(d => fs.existsSync(path.join(d, 'geom.js'))), 'geom.js'));
const args = process.argv.slice(2), cmd = args.shift(), opt = {}, pos = [], KNOWN = ['history', 'changes', 'feel', 'note', 'date', 'id', 'out', 'text', 'who', 'crank', 'style'], die = t => { console.error(t); process.exit(2); };
for (let i = 0; i < args.length; i++) { const a = args[i]; if (!a.startsWith('--')) pos.push(a); else if (KNOWN.includes(a.slice(2)) && i + 1 < args.length) opt[a.slice(2)] = args[++i]; else die(`Nieznana opcja albo brak wartości: ${a}`); }
const KEEP = ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulderWrist', 'shoulder', 'elbow', 'foot', 'footTop', 'ankleRange', 'kops'];
const r1 = x => x == null ? null : Math.round(x * 10) / 10, today = () => new Date().toISOString().slice(0, 10);
const skew = f => { const c = f.quality && f.quality.crank; return !c || c.ratio < F.CAM.lo || c.ratio > F.CAM.hi; };
const own = !!(opt.history || process.env.BIKEFIT_HISTORY), STYLE = { endurance: 'endurance', race: 'race', tri: 'tt', tt: 'tt', xc: 'xc', mtb: 'mtb' };
if (cmd === 'new') {
  const f = pos[0] && path.resolve(pos[0]), mm = opt.crank == null ? null : parseFloat(String(opt.crank).replace(',', '.')); if (!f || !opt.who) die('Użycie: node history.js new <plik.json> --who "skrót, bez nazwiska" [--crank MM] [--style endurance|race|tri|xc|mtb] [--note "rower"]');
  if (fs.existsSync(f)) die('Ten plik już jest: ' + f); if (opt.style && !STYLE[opt.style]) die('Nieznany styl: ' + opt.style); if (mm != null && !(mm >= 100 && mm <= 220)) die(`Korba ${opt.crank}? Podaj długość w milimetrach, np. 165 albo 172,5.`);
  write(f, { profile: Object.assign({ who: opt.who }, opt.note ? { rower: opt.note } : {}, mm ? { crank: mm } : {}, opt.style ? { style: STYLE[opt.style] } : {}), log: [], films: [] });
  console.log(`Nowa historia (${opt.who}): ${f}\nPodawaj ją wszędzie: --history "${f}"`); process.exit(0);
}
const H = read(opt.history), all = H.data.films;

if (cmd === 'where') {
  console.log(H.file ? `${H.file} (${H.data.profile.who ? `osoba: ${H.data.profile.who}, ` : ''}${all.length} filmów)` : 'Brak pliku historii — powstanie przy pierwszym „add”.');
} else if (cmd === 'add') {
  if (!pos[0]) die('Podaj result.json z analyze.js');
  const r = JSON.parse(fs.readFileSync(pos[0], 'utf8')), id = opt.id || 'film-' + String(all.reduce((m, f) => Math.max(m, +f.id.split('-')[1] || 0), 0) + 1).padStart(2, '0');
  const twin = !opt.id && all.find(f => f.source && r.source && f.source.file === r.source.file && Math.abs((f.source.dur || 0) - (r.source.dur || 0)) < 0.5); // ten sam plik i długość
  if (twin) die(`Ten film (${r.source.file}, ${F.N(r.source.dur || 0)} s) jest już w historii jako ${twin.id} z ${twin.date}. Żeby go zastąpić: --id ${twin.id}; żeby mimo to dopisać osobno: --id ${id}.`);
  const i = all.findIndex(f => f.id === id), was = i >= 0 ? all[i] : {}, keep = (k, d) => opt[k] != null ? opt[k] : was[k] || d;
  const e = {
    id, date: keep('date', r.analyzed), changes: keep('changes', ''), feel: keep('feel', ''), note: keep('note', ''),
    engine: r.engine, source: r.source, settings: r.settings, quality: r.quality,
    positions: r.positions.map(p => ({
      kind: p.kind, name: p.name, n: p.n, cadence: r1(p.cadence), noise: r1(p.noise), hands: p.hands, hip: p.hip,
      m: Object.fromEntries(KEEP.filter(k => p.m[k]).map(k => [k, Object.assign({ v: r1(p.m[k].v) }, p.m[k].sd != null ? { sd: r1(p.m[k].sd) } : {}, p.m[k].range && p.m[k].status !== 'ok' ? { status: p.m[k].status } : {})])),
    })),
    verdict: r.verdict.map(v => Object.assign({ label: v.label, text: v.text }, v.plus ? { plus: v.plus } : {})), // decyzja po sprawdzeniu w lustrze; plus — nieobowiązkowa podpowiedź
  };
  if (i >= 0) all[i] = e; else all.push(e);
  all.sort((a, b) => a.id < b.id ? -1 : 1);
  const to = target(H.file, opt.out, own); write(to, H.data);
  console.log(`Zapisane: ${id} (${e.date}, ${e.positions.length} pozycje) → ${to}`);
  if (i >= 0) { const left = ['date', 'changes', 'feel', 'note'].filter(k => opt[k] == null && was[k]); if (left.length) console.log(`Ten film już był: liczby i decyzja są nowe, bez zmian zostają: ${left.join(', ')}.`); }
  { const p = H.data.profile || {}; if (p.crank && r.settings && r.settings.crank && Math.abs(p.crank - r.settings.crank) > 0.4) console.log(`Uwaga: film policzony z korbą ${F.N(r.settings.crank, 1)} mm, a profil w tej historii ma ${F.N(p.crank, 1)} mm — czy to na pewno ta osoba i ten rower?`); }
  if (!(r.quality && (r.quality.mirrorCheck || r.quality.calib))) console.log('Uwaga: ten film nie ma podwójnego sprawdzenia w lustrze — zrób je (lustro.js) i dopisz film jeszcze raz z tym samym --id.');
} else if (cmd === 'log') {
  if (!opt.text) die('Podaj --text "…"');
  H.data.log.push({ date: opt.date || today(), text: opt.text });
  const to = target(H.file, opt.out, own); write(to, H.data); console.log(`Dopisane do dziennika → ${to}`);
} else if (cmd === 'table') {
  if (!all.length) { console.log('Historia jest pusta' + (H.file ? ` (${H.file})` : '') + '.'); process.exit(0); }
  const ROWS = [['kneeBottom', 'kolano dół °'], ['kneeTop', 'kolano góra °'], ['hipTop', 'biodro góra °'], ['torso', 'tułów °'], ['shoulderWrist', 'bark–nadg. °'], ['shoulder', 'bark–łok. °'], ['elbow', 'łokieć °'], ['foot', 'stopa dół °'], ['ankleRange', 'kostka zakres °'], ['kops', 'kolano nad pedałem mm']];
  const GROUPS = [['hoods', 'KLAMKI'], ['flat', 'KIEROWNICA (MTB)'], ['tops', 'NA KIEROWNICY (górny chwyt)'], ['drops', 'DOLNY CHWYT'], ['low', 'NAJNIŻSZA: lemondka (L) albo aero na klamkach (A)']];
  // Oceny („!”) liczę od nowa według dzisiejszych norm silnika i jego martwej strefy — zapisane statusy pochodzą z dnia analizy
  const prof = H.data.profile || {}, rngOf = (f, q) => { const st = (f.settings && f.settings.style) || prof.style || 'endurance', S = F.STYLES[st]; if (st === 'tt' && q.kind !== 'clip') { const r = F.rangesFor({ style: 'tt', dynamic: true }); return { kneeBottom: r.kneeBottom, kneeTop: r.kneeTop }; } return F.rangesFor(q.kind === 'clip' ? { style: 'tt', dynamic: true } : q.kind === 'flat' ? { style: st, dynamic: true } : { style: S && S.bar ? st : 'endurance', grip: q.kind, dynamic: true }); };
  const SOFT = { ankleRange: 1, kops: 1, foot: 1, kneeTop: 1 }; // tylko do wglądu — bez wykrzyknika
  const cell = s => String(s).padStart(9), N = (m, id, f, q) => { if (!m) return '—'; const r = rngOf(f, q)[id]; return Math.round(m.v) + (!SOFT[id] && r && F.excess(m.v, r, '°') > 0 ? '!' : ''); };
  const head = ' '.repeat(26) + all.map(f => cell(f.id.replace('film-', 'f') + (skew(f) ? '*' : ''))).join('');
  const out = [`Historia: ${H.file}`, `Profil: ${prof.who ? prof.who + '; ' : ''}${prof.rower || '—'}; korba ${prof.crank || '—'} mm; styl ${prof.style || '—'}${prof.styleNote ? ' (' + prof.styleNote + ')' : ''}`, '',
    `Porównanie filmów (* = kamera skośnie albo brak okręgu korby: kąty mniej pewne, milimetry niewiarygodne; ! = poza dzisiejszą normą o więcej niż ${F.DEADBAND.deg}°)`,
    'Kolano nad pedałem i milimetry względem suportu porównuj tylko między filmami z tym samym źródłem suportu (wiersz „suport z”).',
    'Stopa na dole: filmy policzone przed 24.12.2026 mają ją z największego wyprostu, nowsze z 6:00 (o ok. 5° więcej) — to nie zmiana w jeździe.', ''];
  for (const [g, title] of GROUPS) {
    const pick = f => f.positions.find(q => g === 'low' ? q.kind === 'clip' || q.kind === 'aero' : q.kind === g);
    if (!all.some(pick)) continue;
    const line = (name, fn) => out.push('  ' + name.padEnd(24) + all.map(f => cell(pick(f) ? fn(pick(f), f) : '—')).join(''));
    out.push(title, head);
    if (g === 'low') line('rodzaj', q => q.kind === 'clip' ? 'L' : 'A');
    line('obroty', q => q.n);
    for (const [id, name] of ROWS) if (all.some(f => pick(f) && pick(f).m[id])) line(name, (q, f) => N(q.m[id], id, f, q));
    line('dłoń przed suportem mm', q => q.hands ? q.hands.x : '—'); line('dłoń nad suportem mm', q => q.hands ? q.hands.y : '—');
    line('biodro za suportem mm', q => q.hip ? q.hip.x : '—'); line('biodro nad suportem mm', q => q.hip ? q.hip.y : '—');
    out.push('');
  }
  const film = (name, fn) => out.push('  ' + name.padEnd(24) + all.map(f => cell(fn(f.quality, f))).join(''));
  out.push('NAGRANIA', head);
  film('spłaszczenie okręgu', q => q.crank ? q.crank.ratio.toFixed(2) : '—'); film('rozrzut stopy', q => q.crank ? q.crank.rms.toFixed(3) : '—');
  film('suport z', q => !q.crank ? '—' : q.crank.bb ? BB_SHORT[q.crank.bb.src] || '?' : 'toru st.');
  film('film i jego odbicie', q => { const c = q.mirrorCheck; return !c ? '—' : c.ok ? `do ${c.deg}°` : `NIE, ${c.deg}°`; }); film('kl./s nagrania', (q, f) => f.source.fps || '—'); // podwójne sprawdzenie (lustro.js)
  out.push('', 'FILMY');
  for (const f of all) {
    out.push(`${f.id} (${f.date}, styl ${f.settings.style}${f.settings.clipon ? ', lemondka' : ''})`);
    if (f.changes) out.push('  zmiany przed filmem: ' + f.changes);
    if (f.feel) out.push('  odczucia: ' + f.feel);
    if (f.note) out.push('  uwagi: ' + f.note);
    // do 23.12.2026 zapisywał się tu osobny, prostszy rachunek (z polem why), a nie decyzja podana użytkownikowi — ta jest wtedy w uwagach
    out.push(`  ${f.verdict.some(v => v.why != null) ? 'dawny rachunek (nie decyzja — ta jest w uwagach)' : 'decyzja'}: ` + f.verdict.filter(v => !/^Film/.test(v.label)).map(v => `${v.label}: ${v.text}${v.plus ? ` (można lepiej: ${v.plus})` : ''}`).join(' | '));
  }
  if (H.data.log.length) { out.push('', 'DZIENNIK (zmiany na rowerze i odczucia poza filmami)'); for (const l of H.data.log) out.push(`  ${l.date}: ${l.text}`); }
  console.log(out.join('\n'));
} else die('Użycie: node history.js table | add <result.json> [--changes "…"] [--feel "…"] [--note "…"] [--date …] [--id …] [--out PLIK] | log --text "…" | where | new <plik> --who "skrót"');
