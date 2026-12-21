#!/usr/bin/env node
// Historia filmów do bike fittingu: same liczby w film-NN.json (bez nagrań i klatek).
// Katalog historii: zmienna BIKEFIT_HISTORY, domyślnie fit/history w repozytorium.
//
//   node history.js add <result.json> [--id film-06] [--date RRRR-MM-DD] [--changes "co zmieniono na rowerze przed tym filmem"] [--feel "odczucia z jazdy"] [--note "uwagi do nagrania"]
//   node history.js table            porównanie wszystkich filmów, pozycja po pozycji
//   node history.js list             krótka lista filmów
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../../../..'), DIR = path.resolve(process.env.BIKEFIT_HISTORY || path.join(ROOT, 'fit/history'));
const args = process.argv.slice(2), cmd = args.shift(), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) opt[a.slice(2)] = args[++i]; else pos.push(a); }

const KEEP = ['kneeBottom', 'kneeTop', 'hipTop', 'torso', 'shoulder', 'elbow', 'foot', 'footTop', 'ankleRange', 'kops'];
const r1 = x => x == null ? null : Math.round(x * 10) / 10;
const load = () => fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /^film-\d+\.json$/.test(f)).sort().map(f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))) : [];
const skew = f => { const c = f.quality && f.quality.crank; return !c || c.ratio < 0.9 || c.ratio > 1.1; };

if (cmd === 'add') {
  if (!pos[0]) { console.error('Podaj result.json z analyze.js'); process.exit(2); }
  const r = JSON.parse(fs.readFileSync(pos[0], 'utf8')), all = load();
  const id = opt.id || 'film-' + String(all.reduce((m, f) => Math.max(m, +f.id.split('-')[1]), 0) + 1).padStart(2, '0');
  const e = {
    id, date: opt.date || (r.source.created || '').slice(0, 10) || r.analyzed,
    changes: opt.changes || '', feel: opt.feel || '', note: opt.note || '',
    engine: r.engine, source: r.source, settings: r.settings, quality: r.quality,
    positions: r.positions.map(p => ({
      kind: p.kind, name: p.name, n: p.n, cadence: r1(p.cadence), noise: r1(p.noise),
      m: Object.fromEntries(KEEP.filter(k => p.m[k]).map(k => [k, Object.assign({ v: r1(p.m[k].v) }, p.m[k].sd != null ? { sd: r1(p.m[k].sd) } : {}, p.m[k].range ? { status: p.m[k].status, range: p.m[k].range } : {})])),
      hands: p.hands, hip: p.hip,
    })),
    verdict: r.verdict.map(v => ({ level: v.level, label: v.label, text: v.text, why: v.why })),
  };
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, id + '.json'), JSON.stringify(e, null, 1) + '\n');
  console.log(`Zapisane: ${path.join(DIR, id + '.json')} (${e.date}, ${e.positions.length} pozycje)`);
} else if (cmd === 'list') {
  for (const f of load()) console.log(`${f.id}  ${f.date}  ${f.positions.map(p => p.kind).join('/')}  okrąg ${f.quality.crank ? f.quality.crank.ratio.toFixed(2) : '—'}${skew(f) ? ' (skośnie)' : ''}  ${f.changes || ''}`);
} else if (cmd === 'table') {
  const all = load(); if (!all.length) { console.log('Brak filmów w ' + DIR); process.exit(0); }
  const ROWS = [['kneeBottom', 'kolano dół °'], ['kneeTop', 'kolano góra °'], ['hipTop', 'biodro góra °'], ['torso', 'tułów °'], ['shoulder', 'bark °'], ['elbow', 'łokieć °'], ['foot', 'stopa dół °'], ['ankleRange', 'kostka zakres °'], ['kops', 'kolano nad pedałem mm']];
  const GROUPS = [['hoods', 'KLAMKI'], ['tops', 'NA KIEROWNICY (górny chwyt)'], ['drops', 'DOLNY CHWYT'], ['low', 'NAJNIŻSZA: lemondka (L) albo aero na klamkach (A)']];
  const W = 10, cell = s => String(s).padStart(W), N = x => x == null ? '—' : String(Math.round(x));
  const head = ' '.repeat(24) + all.map(f => cell(f.id.replace('film-', 'f') + (skew(f) ? '*' : ''))).join('');
  const out = ['Porównanie filmów (* = kamera skośnie albo brak okręgu korby: kąty mniej pewne, milimetry niewiarygodne)', ''];
  for (const [g, title] of GROUPS) {
    const pick = f => f.positions.find(p => g === 'low' ? p.kind === 'clip' || p.kind === 'aero' : p.kind === g);
    if (!all.some(pick)) continue;
    out.push(title, head);
    if (g === 'low') out.push('  ' + 'rodzaj'.padEnd(22) + all.map(f => cell(pick(f) ? (pick(f).kind === 'clip' ? 'L' : 'A') : '—')).join(''));
    out.push('  ' + 'obroty'.padEnd(22) + all.map(f => cell(pick(f) ? pick(f).n : '—')).join(''));
    for (const [id, name] of ROWS) { if (!all.some(f => pick(f) && pick(f).m[id])) continue; out.push('  ' + name.padEnd(22) + all.map(f => { const p = pick(f), m = p && p.m[id]; return cell(m ? N(m.v) : '—'); }).join('')); }
    out.push('  ' + 'dłoń przed suportem mm'.padEnd(22) + all.map(f => cell(pick(f) && pick(f).hands ? pick(f).hands.x : '—')).join(''));
    out.push('  ' + 'dłoń nad suportem mm'.padEnd(22) + all.map(f => cell(pick(f) && pick(f).hands ? pick(f).hands.y : '—')).join(''));
    out.push('  ' + 'biodro za suportem mm'.padEnd(22) + all.map(f => cell(pick(f) && pick(f).hip ? pick(f).hip.x : '—')).join(''));
    out.push('  ' + 'biodro nad suportem mm'.padEnd(22) + all.map(f => cell(pick(f) && pick(f).hip ? pick(f).hip.y : '—')).join(''), '');
  }
  out.push('NAGRANIA', head);
  out.push('  ' + 'spłaszczenie okręgu'.padEnd(22) + all.map(f => cell(f.quality.crank ? f.quality.crank.ratio.toFixed(2) : '—')).join(''));
  out.push('  ' + 'rozrzut stopy'.padEnd(22) + all.map(f => cell(f.quality.crank ? f.quality.crank.rms.toFixed(3) : '—')).join(''));
  out.push('  ' + 'kl./s nagrania'.padEnd(22) + all.map(f => cell(f.source.fps)).join(''), '');
  for (const f of all) {
    out.push(`${f.id} (${f.date}, styl ${f.settings.style}${f.settings.clipon ? ', lemondka' : ''})`);
    if (f.changes) out.push('  zmiany przed filmem: ' + f.changes);
    if (f.feel) out.push('  odczucia: ' + f.feel);
    if (f.note) out.push('  uwagi: ' + f.note);
    out.push('  wynik: ' + f.verdict.filter(v => !/^Film/.test(v.label)).map(v => `${v.label}: ${v.text}`).join(' | '));
  }
  console.log(out.join('\n'));
} else {
  console.error('Użycie: node history.js add <result.json> [--id ID] [--date RRRR-MM-DD] [--changes "…"] [--feel "…"] [--note "…"] | table | list'); process.exit(2);
}
