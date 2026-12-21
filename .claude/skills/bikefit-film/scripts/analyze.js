#!/usr/bin/env node
// Analiza filmu do bike fittingu poza tabletem: ten sam model pozy i te same obliczenia co strona /fit/,
// tylko uruchomione tutaj (Chromium bez okna). Wynik: liczby w result.json, klatki kontrolne w PNG, punkty ciała w landmarks.json.
//
//   node analyze.js <film> [--out KATALOG] [--style endurance|race] [--clipon] [--fps N] [--side PIKSELE]
//
// Film i katalog wyjściowy zostają poza repozytorium — do repo trafiają tylko liczby (history.js add).
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../../../..');
const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a === '--clipon') opt.clipon = true; else if (a.startsWith('--')) opt[a.slice(2)] = args[++i]; else pos.push(a); }
if (!pos[0]) { console.error('Użycie: node analyze.js <film> [--out KATALOG] [--style endurance|race] [--clipon] [--fps N] [--side PIKSELE]'); process.exit(2); }
const film = path.resolve(pos[0]);
if (!fs.existsSync(film)) { console.error('Nie ma pliku: ' + film); process.exit(2); }
const HIST = path.resolve(process.env.BIKEFIT_HISTORY || path.join(ROOT, 'fit/history')); // tam leży profil roweru i historia filmów
const profile = (() => { try { return JSON.parse(fs.readFileSync(path.join(HIST, 'profile.json'), 'utf8')); } catch (e) { return {}; } })();
const out = path.resolve(opt.out || path.join(require('os').tmpdir(), 'bikefit-' + path.basename(film).replace(/\.[^.]+$/, '')));
fs.mkdirSync(path.join(out, 'klatki'), { recursive: true });

const style = opt.style || profile.style || 'endurance';
const cfg = { style: opt.clipon ? 'clip' : style, trainer: profile.trainer !== false, crank: profile.crank || 172.5 };

// ── film: dane i przekodowanie (Chromium z Playwrighta nie odtwarza H.264/HEVC) ──
const probe = (() => {
  try {
    const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,r_frame_rate:format=duration:format_tags=creation_time', '-of', 'json', film], { encoding: 'utf8' }));
    const s = j.streams[0] || {}, [a, b] = String(s.r_frame_rate || '30/1').split('/').map(Number);
    return { codec: s.codec_name, w: s.width, h: s.height, fps: b ? a / b : a, dur: +j.format.duration, created: (j.format.tags || {}).creation_time || null };
  } catch (e) { console.error('ffprobe nie działa (brak ffmpeg? → apt-get install -y ffmpeg): ' + e.message); process.exit(1); }
})();
let webm = film;
if (!/^(vp8|vp9|av1)$/.test(probe.codec)) {
  webm = path.join(out, 'film.webm');
  const fps = Math.min(60, Math.round(probe.fps) || 30);
  console.error(`Przekodowuję ${probe.codec} ${probe.w}×${probe.h} ${probe.fps.toFixed(0)} kl./s → WebM…`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', film, '-an', '-c:v', 'libvpx', '-b:v', '5M', '-deadline', 'realtime', '-cpu-used', '8', '-vf', `fps=${fps},setsar=1`, webm], { stdio: ['ignore', 'inherit', 'inherit'] });
}

// ── strona /fit/ z repozytorium, podana lokalnie ──
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/fit/`;
  const { chromium } = require('playwright');
  const browser = await chromium.launch(), page = await (await browser.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/XNNPACK|odml\.pa\.googleapis|Content Security Policy/.test(m.text())) errs.push(m.text()); });
  await page.addInitScript(c => localStorage.setItem('ironroad.fit.cfg', JSON.stringify(c)), cfg);
  await page.goto(base);
  await page.evaluate(o => {
    if (o.fps || o.side) BF.filmOpts = { fps: o.fps || 0, side: o.side || 0 };
    const orig = FITM.analyze; FITM.analyze = (fr, op) => { window.__fr = fr; window.__op = op; return (window.__res = orig(fr, op)); };
  }, { fps: +opt.fps || 0, side: +opt.side || 0 });
  const t0 = Date.now(); let last = '';
  const tick = setInterval(async () => { try { const n = await page.evaluate(() => BF.S.film && BF.S.film.note); if (n && n !== last && /%/.test(n) && parseInt(n.match(/(\d+)%/)[1], 10) % 20 === 0) { last = n; console.error(n); } } catch (e) {} }, 3000);
  await page.setInputFiles('#files2', [webm]);
  await page.waitForFunction(() => !BF.S.film || !BF.S.film.busy, null, { timeout: 45 * 60 * 1000 });
  clearInterval(tick);
  const sec = (Date.now() - t0) / 1000;

  const r = await page.evaluate(() => {
    if (!BF.S.film) return { fail: document.getElementById('toast').textContent };
    const res = window.__res, op = window.__op, fr = window.__fr, c = res.crank, F = res.facing, md = FITM.median, mm = c ? BF.cfg.crank / c.r : null;
    const txt = sel => [...document.querySelectorAll(sel)];
    const names = BF.S.segs.map((s, k) => { const same = BF.S.segs.filter(x => x.kind === s.kind); return FITM.KINDS[s.kind] + (same.length > 1 ? ' ' + (same.indexOf(s) + 1) : ''); });
    const positions = BF.S.segs.map((s, k) => {
      const R = BF.S.all[k], P = [];
      for (const f of fr) if (f.lm && s.spans.some(([a, b]) => f.t >= a && f.t <= b)) P.push(FITM.bodyPts(f.lm, op.w, op.h, F));
      const rel = (fx, fy) => c && P.length ? { x: Math.round(md(P.map(fx)) * mm), y: Math.round(md(P.map(fy)) * mm) } : null;
      return {
        kind: s.kind, name: names[k] || s.kind, style: R ? R.style.name : null, n: s.n, cadence: s.cadence, noise: s.noise, spans: s.spans,
        stat: Object.fromEntries(Object.entries(s.stat).filter(([, v]) => v).map(([id, v]) => [id, { v: v.mean, sd: v.sd, n: v.n }])),
        m: R ? Object.fromEntries(R.metrics.filter(m => m.value != null).map(m => [m.id, { v: m.value, unit: m.unit || '', status: m.status, range: m.range || null, sd: m.avg ? m.avg.sd : null, n: m.avg ? m.avg.n : null, soft: !!m.soft, note: m.note || null }])) : {},
        recs: R ? R.recs.map(x => ({ id: x.id, level: x.level, title: x.title, text: x.text })) : [],
        hands: rel(p => (p.wrist.x - c.cx) * F, p => c.cy - p.wrist.y), hip: rel(p => (c.cx - p.hip.x) * F, p => c.cy - p.hip.y),
      };
    });
    return {
      film: { dur: BF.S.film.dur, sampleFps: BF.S.film.fps, frames: BF.S.film.frames, found: BF.S.film.found, cycles: BF.S.film.cycles },
      crank: c ? { ratio: c.ratio, rms: c.rms, ok: c.ok, r: c.r } : null, facing: F, positions,
      verdict: txt('#verdict li').map(li => ({ level: li.className, label: (li.querySelector('b') || {}).textContent || '', text: (li.querySelector('strong') || {}).textContent || '', why: (li.querySelector('small') || {}).textContent || '' })),
      summary: txt('#sum li').map(li => ({ level: li.className, text: li.textContent })),
      photos: BF.S.photos.map((p, i) => p.film ? { i, seg: p.seg, rep: p.rep, t: p.t } : null).filter(Boolean),
      landmarks: { op: { w: op.w, h: op.h }, frames: fr.map(f => ({ t: +f.t.toFixed(3), lm: f.lm && f.lm.map(q => [+q.x.toFixed(4), +q.y.toFixed(4), +(q.v == null ? 1 : q.v).toFixed(2)]) })) },
    };
  });
  if (r.fail) { console.error('Strona nie przeanalizowała filmu: ' + r.fail, errs); await browser.close(); server.close(); process.exit(1); }

  // klatki kontrolne z naniesioną sylwetką: trzy na pozycję (pedał na dole, u góry, korba z przodu)
  const REP = { bottom: 'dol', top: 'gora', front: 'przod' }, shots = [];
  for (const ph of r.photos) {
    await page.evaluate(i => BF.select(i), ph.i); await page.waitForTimeout(200);
    const f = path.join(out, 'klatki', `${ph.seg + 1}-${r.positions[ph.seg].kind}-${REP[ph.rep] || ph.rep}.png`);
    const st = page.locator('#stage, .bf-stage').first();
    await st.screenshot({ path: f }).catch(() => page.screenshot({ path: f }));
    shots.push(f);
  }
  await page.setViewportSize({ width: 1180, height: 2400 }); await page.evaluate(() => { BF.select(0); document.getElementById('sum-d').open = true; });
  await page.screenshot({ path: path.join(out, 'strona.png'), fullPage: true });
  await browser.close(); server.close();

  const engine = (fs.readFileSync(path.join(ROOT, 'fit/index.html'), 'utf8').match(/\?v=([0-9a-z-]+)/) || [])[1] || null;
  fs.writeFileSync(path.join(out, 'landmarks.json'), JSON.stringify(r.landmarks));
  const result = {
    engine, analyzed: new Date().toISOString().slice(0, 10),
    source: { file: path.basename(film), created: probe.created, dur: +probe.dur.toFixed(1), fps: Math.round(probe.fps), w: probe.w, h: probe.h },
    settings: { style, clipon: !!opt.clipon, crank: cfg.crank, trainer: cfg.trainer, sampleFps: +r.film.sampleFps.toFixed(1), side: +opt.side || 720 },
    quality: { frames: r.film.frames, found: r.film.found, cycles: r.film.cycles, crank: r.crank && { ratio: +r.crank.ratio.toFixed(3), rms: +r.crank.rms.toFixed(3), ok: r.crank.ok } },
    positions: r.positions, verdict: r.verdict, summary: r.summary,
  };
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));

  // ── skrót na ekran ──
  const N = (x, d = 0) => x == null || x !== x ? '—' : (+x).toFixed(d), q = result.quality.crank;
  const L = [`Film ${result.source.file}: ${N(result.source.dur)} s, ${result.source.w}×${result.source.h}, ${result.source.fps} kl./s; policzone ${result.quality.frames} klatek (${N(result.settings.sampleFps, 1)} kl./s) w ${N(sec)} s, obrotów ${result.quality.cycles}`,
    q ? `Okrąg korby: spłaszczenie ${N(q.ratio, 2)} (dobre 0,90–1,10), rozrzut ${N(q.rms, 3)} (dobre ≤ 0,100) → ${q.ratio < 0.9 || q.ratio > 1.1 ? 'KAMERA SKOŚNIE: milimetry i kolano nad pedałem niewiarygodne' : q.rms > 0.1 ? 'stopa rozmyta: milimetry orientacyjne' : 'pomiar pewny'}` : 'Okrąg korby: nie udało się dopasować (stopa niewidoczna?)',
    '', 'WYNIK STRONY (styl: ' + style + (opt.clipon ? ', lemondka' : '') + '):', ...result.verdict.map(v => `  [${v.level}] ${v.label}: ${v.text} — ${v.why}`), '', 'POZYCJE:'];
  const ROWS = [['kneeBottom', 'kolano dół'], ['kneeTop', 'kolano góra'], ['hipTop', 'biodro góra'], ['torso', 'tułów'], ['shoulder', 'bark'], ['elbow', 'łokieć'], ['foot', 'stopa dół'], ['ankleRange', 'kostka zakres'], ['kops', 'kolano nad pedałem mm']];
  L.push('  ' + 'pozycja'.padEnd(22) + result.positions.map(p => p.name.slice(0, 16).padStart(17)).join(''));
  L.push('  ' + 'obroty / kadencja'.padEnd(22) + result.positions.map(p => `${p.n} / ${N(p.cadence)}`.padStart(17)).join(''));
  for (const [id, name] of ROWS) L.push('  ' + name.padEnd(22) + result.positions.map(p => { const m = p.m[id]; return (m ? `${N(m.v)}${m.sd != null ? '±' + N(m.sd) : ''}${m.range && m.status !== 'ok' ? ' !' : ''}` : '—').padStart(17); }).join(''));
  L.push('  ' + 'dłoń przed/nad suportem'.padEnd(22) + result.positions.map(p => (p.hands ? `${p.hands.x} / ${p.hands.y}` : '—').padStart(17)).join(''));
  L.push('  ' + 'biodro za/nad suportem'.padEnd(22) + result.positions.map(p => (p.hip ? `${p.hip.x} / ${p.hip.y}` : '—').padStart(17)).join(''));
  L.push('', `Pliki: ${path.join(out, 'result.json')}`, `Klatki kontrolne (obejrzyj je!): ${path.join(out, 'klatki')}/`, `Cała strona: ${path.join(out, 'strona.png')}`);
  if (errs.length) L.push('', 'Błędy strony: ' + errs.join(' | '));
  console.log(L.join('\n'));
})().catch(e => { console.error(e); server.close(); process.exit(1); });
