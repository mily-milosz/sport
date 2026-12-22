#!/usr/bin/env node
// Historia bike fittingu w jednym pliku bikefit-historia.json: profil roweru, dziennik zmian i odczuć, liczby z każdego filmu.
// Bez nagrań, klatek i punktów ciała klatka po klatce.
//
//   node history.js table                       porównanie wszystkich filmów, pozycja po pozycji, i dziennik
//   node history.js add <result.json> [--changes "co zmieniono na rowerze przed tym filmem"] [--feel "odczucia z jazdy"]
//                                     [--note "uwagi do nagrania"] [--date RRRR-MM-DD] [--id film-06] [--out PLIK]
//   node history.js log --text "co zmieniono / co było czuć" [--date RRRR-MM-DD] [--out PLIK]
//   node history.js where                       który plik historii jest używany
//
// Skąd plik: --history PLIK albo BIKEFIT_HISTORY; inaczej najnowszy bikefit-historia.json z katalogu roboczego,
// wgranych plików i plików projektu; potem fit/history/ w repozytorium; na końcu zalążek z assets/ skilla.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const NAME = 'bikefit-historia.json', SKILL = path.resolve(__dirname, '..');
const REPO = path.resolve(SKILL, '../../../fit/history', NAME), SEED = path.join(SKILL, 'assets', NAME), OUTDIR = '/mnt/user-data/outputs';
const LOOK = [process.cwd(), '/mnt/user-data/uploads', OUTDIR, '/mnt/user-data', '/mnt/project', '/mnt/data', path.join(os.homedir(), 'uploads')];
// Dokument projektu na claude.ai leży w kontenerze z folderem w nazwie: /mnt/project/claude_bikefit-historia.json. Do 22.12 skrypt go nie widział
// i brał zalążek ze skilla, więc nowa rozmowa nie znała ostatnich filmów.
const MATCH = /^(?:[\w-]*_)?bikefit-historia.*\.json$/i;

function locate(explicit) {
  const e = explicit || process.env.BIKEFIT_HISTORY; if (e) return path.resolve(e);
  const found = [];
  for (const d of LOOK) { try { for (const f of fs.readdirSync(d)) if (MATCH.test(f)) found.push(path.join(d, f)); } catch (x) {} }
  if (found.length) return found.map(f => [fs.statSync(f).mtimeMs, f]).sort((a, b) => b[0] - a[0])[0][1];
  return [REPO, SEED].find(f => fs.existsSync(f)) || null;
}
function read(explicit) {
  const file = locate(explicit);
  let data = { profile: {}, log: [], films: [] };
  if (file && fs.existsSync(file)) data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8')));
  return { file: file && fs.existsSync(file) ? file : null, data };
}
function write(file, data) {
  // czytelnie, ale zwięźle: najgłębsze obiekty w jednej linii
  const s = JSON.stringify(data, null, 1).replace(/\{[^{}]*\}/g, m => m.replace(/\s*\n\s*/g, ' ')).replace(/\[[^\[\]{}]*\]/g, m => m.replace(/\s*\n\s*/g, ' '));
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s + '\n');
}
const target = (src, out) => out ? path.resolve(out) : src === REPO || (!src && fs.existsSync(path.dirname(REPO))) ? REPO : fs.existsSync(OUTDIR) ? path.join(OUTDIR, NAME) : src && src !== SEED ? src : path.resolve(NAME);
module.exports = { NAME, locate, read, write };
if (require.main !== module) return;

const args = process.argv.slice(2), cmd = args.shift(), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) opt[a.slice(2)] = args[++i]; else pos.push(a); }
const KEEP = ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulderWrist', 'shoulder', 'elbow', 'foot', 'footTop', 'ankleRange', 'kops'];
const r1 = x => x == null ? null : Math.round(x * 10) / 10, today = () => new Date().toISOString().slice(0, 10);
const skew = f => { const c = f.quality && f.quality.crank; return !c || c.ratio < 0.9 || c.ratio > 1.1; };
const H = read(opt.history), all = H.data.films;

if (cmd === 'where') {
  console.log(H.file ? `${H.file} (${all.length} filmów)` : 'Brak pliku historii — powstanie przy pierwszym „add”.');
} else if (cmd === 'add') {
  if (!pos[0]) { console.error('Podaj result.json z analyze.js'); process.exit(2); }
  const r = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
  const id = opt.id || 'film-' + String(all.reduce((m, f) => Math.max(m, +f.id.split('-')[1] || 0), 0) + 1).padStart(2, '0');
  const e = {
    id, date: opt.date || r.analyzed, changes: opt.changes || '', feel: opt.feel || '', note: opt.note || '',
    engine: r.engine, source: r.source, settings: r.settings, quality: r.quality,
    positions: r.positions.map(p => ({
      kind: p.kind, name: p.name, n: p.n, cadence: r1(p.cadence), noise: r1(p.noise), hands: p.hands, hip: p.hip,
      m: Object.fromEntries(KEEP.filter(k => p.m[k]).map(k => [k, Object.assign({ v: r1(p.m[k].v) }, p.m[k].sd != null ? { sd: r1(p.m[k].sd) } : {}, p.m[k].range && p.m[k].status !== 'ok' ? { status: p.m[k].status } : {})])),
    })),
    verdict: r.verdict.map(v => ({ level: v.level, label: v.label, text: v.text, why: v.why })),
  };
  const i = all.findIndex(f => f.id === id); if (i >= 0) all[i] = e; else all.push(e);
  all.sort((a, b) => a.id < b.id ? -1 : 1);
  const to = target(H.file, opt.out); write(to, H.data);
  console.log(`Zapisane: ${id} (${e.date}, ${e.positions.length} pozycje) → ${to}`);
  if (!(r.quality && (r.quality.mirrorCheck || r.quality.calib))) console.log('Uwaga: ten film nie ma podwójnego sprawdzenia w lustrze — zrób je (lustro.js) i dopisz film jeszcze raz z tym samym --id.');
} else if (cmd === 'log') {
  if (!opt.text) { console.error('Podaj --text "…"'); process.exit(2); }
  H.data.log.push({ date: opt.date || today(), text: opt.text });
  const to = target(H.file, opt.out); write(to, H.data); console.log(`Dopisane do dziennika → ${to}`);
} else if (cmd === 'table') {
  if (!all.length) { console.log('Historia jest pusta' + (H.file ? ` (${H.file})` : '') + '.'); process.exit(0); }
  const ROWS = [['kneeBottom', 'kolano dół °'], ['kneeTop', 'kolano góra °'], ['hipTop', 'biodro góra °'], ['torso', 'tułów °'], ['shoulderWrist', 'bark–nadg. °'], ['shoulder', 'bark–łok. °'], ['elbow', 'łokieć °'], ['foot', 'stopa dół °'], ['ankleRange', 'kostka zakres °'], ['kops', 'kolano nad pedałem mm']];
  const GROUPS = [['hoods', 'KLAMKI'], ['tops', 'NA KIEROWNICY (górny chwyt)'], ['drops', 'DOLNY CHWYT'], ['low', 'NAJNIŻSZA: lemondka (L) albo aero na klamkach (A)']];
  // Oceny („!”) liczę od nowa według dzisiejszych zakresów silnika i tej samej martwej strefy (2°, kolano nad pedałem 10 mm) —
  // zapisane statusy pochodzą z dnia analizy i po zmianie norm przestają się zgadzać. Bez silnika zostaje zapisany status.
  const ENGD = [path.join(__dirname, '..', 'engine'), path.resolve(__dirname, '../../../../fit/js')].find(d => fs.existsSync(path.join(d, 'geom.js')));
  const FE = ENGD ? require(path.join(ENGD, 'geom.js')) : null, prof = H.data.profile || {};
  const rngOf = (f, q) => { if (!FE || !FE.rangesFor) return null; const clip = q.kind === 'clip', st = (f.settings && f.settings.style) || prof.style || 'endurance';
    return FE.rangesFor(clip ? { style: 'tt', dynamic: true } : { style: FE.STYLES[st] && FE.STYLES[st].bar ? st : 'endurance', grip: q.kind, dynamic: true }); };
  const SOFT = { ankleRange: 1, kops: 1, foot: 1 }; // tylko do wglądu — bez wykrzyknika
  const W = 9, cell = s => String(s).padStart(W);
  const N = (m, id, f, q) => { if (!m) return '—'; const R = f && q ? rngOf(f, q) : null, r = R ? R[id] : undefined;
    const bad = R ? !SOFT[id] && !!r && FE.excess(m.v, r, id === 'kops' ? 'mm' : '°') > 0 : !!m.status; return Math.round(m.v) + (bad ? '!' : ''); };
  const head = ' '.repeat(26) + all.map(f => cell(f.id.replace('film-', 'f') + (skew(f) ? '*' : ''))).join('');
  const p = H.data.profile || {}, out = [`Historia: ${H.file}`, `Profil: ${p.rower || '—'}; korba ${p.crank || '—'} mm; styl ${p.style || '—'}${p.styleNote ? ' (' + p.styleNote + ')' : ''}`, '',
    'Porównanie filmów (* = kamera skośnie albo brak okręgu korby: kąty mniej pewne, milimetry niewiarygodne; ! = poza dzisiejszym zakresem i martwą strefą 2°)',
    'Suport „z toru stopy” wypada zwykle kilka cm za daleko do tyłu: kolana nad pedałem i mm względem suportu nie porównuj wprost z filmami, gdzie suport jest „z tarczy”.', ''];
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
  out.push('NAGRANIA', head);
  out.push('  ' + 'spłaszczenie okręgu'.padEnd(24) + all.map(f => cell(f.quality.crank ? f.quality.crank.ratio.toFixed(2) : '—')).join(''));
  out.push('  ' + 'rozrzut stopy'.padEnd(24) + all.map(f => cell(f.quality.crank ? f.quality.crank.rms.toFixed(3) : '—')).join(''));
  out.push('  ' + 'suport z'.padEnd(24) + all.map(f => cell(!f.quality.crank ? '—' : !f.quality.crank.bb ? 'stopy' : f.quality.crank.bb.src === 'tarcza' ? 'tarczy' : f.quality.crank.bb.src === 'punkty' ? 'osi ped.' : f.quality.crank.bb.src === 'but' ? 'buta' : 'ręcznie')).join(''));
  out.push('  ' + 'film i jego odbicie'.padEnd(24) + all.map(f => { const c = f.quality.mirrorCheck; return cell(!c ? '—' : c.ok ? `do ${c.deg}°` : `NIE, ${c.deg}°`); }).join('')); // podwójne sprawdzenie (lustro.js)
  out.push('  ' + 'kl./s nagrania'.padEnd(24) + all.map(f => cell(f.source.fps || '—')).join(''), '', 'FILMY');
  for (const f of all) {
    out.push(`${f.id} (${f.date}, styl ${f.settings.style}${f.settings.clipon ? ', lemondka' : ''})`);
    if (f.changes) out.push('  zmiany przed filmem: ' + f.changes);
    if (f.feel) out.push('  odczucia: ' + f.feel);
    if (f.note) out.push('  uwagi: ' + f.note);
    out.push('  rachunek: ' + f.verdict.filter(v => !/^Film/.test(v.label)).map(v => `${v.label}: ${v.text}`).join(' | '));
  }
  if (H.data.log.length) { out.push('', 'DZIENNIK (zmiany na rowerze i odczucia poza filmami)'); for (const l of H.data.log) out.push(`  ${l.date}: ${l.text}`); }
  console.log(out.join('\n'));
} else {
  console.error('Użycie: node history.js table | add <result.json> [--changes "…"] [--feel "…"] [--note "…"] [--date …] [--id …] [--out PLIK] | log --text "…" | where'); process.exit(2);
}
