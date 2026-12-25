// Wynik filmu do dotykania (prośba właściciela, 25.12.2026: „ten gif pozwala mi tylko biernie obserwować”). Jedna strona HTML z filmem w środku: wybór chwytu, korba
// kręcona palcem, siodło i kierownica przestawiane strzałkami jak na padzie, porównanie z poprzednim filmem. Woła to wynik.js, który ma już tory stawów i teksty.
// Sterowanie i sylwetka po ruchu: play.js (to samo na stronie /fit/). Kąty po ruchu: funkcja model z simulate.js, czyli ten sam rachunek co decyzja — jej treść trafia do strony.
// Nic nie jest dociągane z sieci: kroje, klatki i kod są w pliku. Klatki i punkty ciała są tylko w nim, więc plik dostaje wyłącznie użytkownik.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const SIM = require('./simulate.js');

// Klatki jednego obrotu na chwyt: ffmpeg czyta film po kolei (te same numery klatek, na których liczył model) i zapisuje wycinek. WebP, a bez jego kodera JPEG.
// o: { film, list — numery klatek rosnąco, crop: { x, y, w, h } — w pikselach filmu, H — wysokość klatki na stronie } → [data:…]
function shots(o) {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'bikefit-')), runs = []; for (const n of o.list) { const r = runs[runs.length - 1]; if (r && n === r.b + 1) r.b = n; else runs.push({ a: n, b: n }); }
  const W = 2 * Math.round(o.H * o.crop.w / o.crop.h / 2), go = (codec, ext) => spawnSync('ffmpeg', ['-v', 'error', '-i', o.film, '-an', '-sn', '-vf', `select='${runs.map(r => `between(n\\,${r.a}\\,${r.b})`).join('+')}',crop=${o.crop.w}:${o.crop.h}:${o.crop.x}:${o.crop.y},scale=${W}:${o.H}:flags=area`, '-fps_mode', 'passthrough', '-frames:v', String(o.list.length), ...codec, path.join(td, `%05d.${ext}`)], { encoding: 'utf8' });
  let ext = 'webp', r = go(['-c:v', 'libwebp', '-quality', '56', '-compression_level', '5'], ext); if (r.status !== 0) { ext = 'jpg'; r = go(['-q:v', '6'], ext); }
  try {
    if (r.status !== 0) throw new Error('ffmpeg nie zapisał klatek: ' + (r.stderr || r.error || '').toString().trim().split('\n').slice(-2).join(' '));
    const files = fs.readdirSync(td).filter(f => f.endsWith(ext)).sort(); if (files.length < o.list.length) throw new Error(`ffmpeg oddał ${files.length} z ${o.list.length} klatek`);
    return files.map(f => `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,` + fs.readFileSync(path.join(td, f)).toString('base64'));
  } finally { for (const f of fs.readdirSync(td)) fs.unlinkSync(path.join(td, f)); fs.rmdirSync(td); }
}

// Poprzedni film z historii do porównania w tych samych chwytach: same liczby (biodro i dłoń względem suportu, kąty), bez punktów ciała. Tylko wpisy z tym samym zestawem
// punktów (quality.limbs, od 23.12.2026) — starsze różnią się o 3–5° przy tym samym rowerze.
function previous(films, src) {
  const same = f => f.source && Math.abs((f.source.dur || 0) - src.dur) < 0.06 && f.source.w === src.w && f.source.h === src.h, i = films.findIndex(same), old = (i < 0 ? films : films.slice(0, i)).filter(f => f.quality && f.quality.limbs && !same(f)), f = old[old.length - 1]; if (!f) return null;
  const by = {}; for (const p of f.positions) if (p.hip && p.hands && !by[p.kind]) by[p.kind] = { hip: p.hip, hands: p.hands, v: Object.fromEntries(Object.entries(p.m).filter(([, q]) => q && q.v != null).map(([id, q]) => [id, q.v])) };
  return { date: f.date.split('-').slice(1).reverse().join('.'), by };
}

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Kod strony (działa w przeglądarce): dane D i moduły FIT, FITL, FITR, FITPLAN, FITPLAY są już wczytane, model — rachunek z simulate.js
function client(D, model) {
  const F = window.FIT, P2 = window.FITPLAN, PL = window.FITPLAY, $ = id => document.getElementById(id), C = D.crank, fc = D.facing, J = D.joints, r1 = v => Math.round(v * 10) / 10, gap = (a, b) => Math.abs(((a - b + 540) % 360) - 180), ZERO = [0, 0, 0, 0];
  const pt = a => { const o = { bb: { x: C.x, y: C.y } }; J.forEach((j, i) => { o[j] = { x: a[2 * i], y: a[2 * i + 1] }; }); return o; }, done = P => { P.flex = 180 - F.angle(P.hip, P.knee, P.ankle); return P; }, mix = (A, B, t) => { const o = { bb: A.bb }; for (const j of J) o[j] = { x: A[j].x + (B[j].x - A[j].x) * t, y: A[j].y + (B[j].y - A[j].y) * t }; return o; };
  // chwyt: klatki jednego obrotu z punktami na tych klatkach i średni tor stawów ze wszystkich obrotów (między klatkami)
  const G = D.grips.map(g => { const fr = g.frames.map(f => ({ a: f.a, P: pt(f.p), src: f.src, img: null })), mean = g.mean.map(pt), n = mean.length, near = d => fr.reduce((b, f) => gap(f.a, d) < gap(b.a, d) ? f : b, fr[0]);
    return { g, fr, near, at: d => { const f = near(d); if (gap(f.a, d) < 0.02) return done(Object.assign({}, f.P)); const k = (((d % 360) + 360) % 360) / 360 * n, i = Math.floor(k); return done(mix(mean[i % n], mean[(i + 1) % n], k - i)); } }; });
  function source(o) {
    if (o.src) return o.src; const { g, at, near, fr } = o, M = g.job && model({ positions: [g.p], settings: { crank: D.crankMm } }, [g.job], 0), v0 = {}; for (const id in g.q) v0[id] = g.q[id].v;
    const values = (x, e) => { if (!M) return v0; const z = M.state(x.map(r1), false, e), v = Object.assign({}, v0); for (const id in z) if (v0[id] != null) v[id] = v0[id] + (P2.RESP[id] || 1) * (z[id] - M.base[id]); return v; }; // jak w simulate.js (decide: at)
    const level = (id, v) => { const q = g.q[id]; if (!q || !q.range) return 'info'; const z = F.zoneOf(v, q.range, q.unit, q.db); return z === 'ok' ? 'ok' : q.soft ? 'info' : z === 'edge' ? 'warn' : 'bad'; }; // jak na kafelkach obrazka (wynik.js: lvl)
    const h = at(180).hip, sx = fc * (h.x - C.x), sy = C.y - h.y, sl = Math.hypot(sx, sy), clip = g.kind === 'clip', pre = D.presets.map(q => ({ label: q.label, x: g.apart ? [q.x[0], q.x[1], 0, 0] : q.x })).filter(q => M && q.x.some(Boolean)), own = T => pre.find(q => q.x.every((v, i) => v === T.x[i]));
    const s = PL.person({ facing: fc, crank: C, mm: D.mm, at, bike: D.bike, seat: { x: sx / sl, y: sy / sl }, pads: clip, dTop: g.dTop, values, level, turn: g.ms, q: id => g.q[id] && g.q[id].range ? g.q[id] : null, list: [...PL.MAIN, 'kneeTop', 'shoulder', 'kops', 'ankleRange'],
      elbows: !M || clip || g.kind === 'aero' ? null : [{ label: 'Jak na filmie', e: null }, { label: 'Ugięte', e: 135 }, { label: 'Proste', e: 168 }],
      presets: T => [...pre.map(q => Object.assign({ on: own(T) === q }, q)), { label: 'Od nowa', x: ZERO, e: null, off: T.x.every(v => !v) && T.e == null }],
      snap: d => near(d).a, frame: (W, H, TS) => window.FITR.frame({ segs: G, facing: fc, crank: C, w: D.w, h: D.h, W, HMAX: H, side: 84 * TS, extra: D.bike.saddleBack ? [D.bike.saddleBack] : [] }), // jeden kadr dla wszystkich chwytów
      paint: (c, d, V, S) => { const f = near(d), k = V.k * V.Q, r = D.crop, x = (r.x - V.view.x) * k, w = r.w * k, cw = c.canvas.width, ch = c.canvas.height, im = [f, ...fr].map(q => q.img).find(q => q && q.naturalWidth); c.fillStyle = '#0b1016'; c.fillRect(0, 0, cw, ch); if (im) c.drawImage(im, x, (r.y - V.view.y) * k, w, r.h * k);
        for (const [a, b] of [[x, x + 0.06 * w], [x + w, x + 0.94 * w]]) if (a > 1 && a < cw - 1) { const l = c.createLinearGradient(a, 0, b, 0); l.addColorStop(0, '#0b1016'); l.addColorStop(1, 'rgba(11,16,22,0)'); c.fillStyle = l; c.fillRect(Math.min(a, b) - 2, 0, Math.abs(b - a) + 4, ch); } // film węższy niż ekran: brzeg przechodzi w tło
        if (S.moved) { c.fillStyle = 'rgba(11,16,22,.42)'; c.fillRect(0, 0, cw, ch); } } });
    if (!M) { s.fixed = true; s.lim = [[0, 0], [0, 0], [0, 0], [0, 0]]; } // bez klatki z pedałem na dole nie ma rachunku po ruchu, więc rower w tym chwycie stoi
    if (g.apart) s.lim = [...s.lim.slice(0, 2), [-60, 60], [-60, 60]];
    // sylwetka z poprzedniego filmu: biodro, dłoń i kąty z historii, długości nóg z tego
    const old = D.old && D.old.by[g.kind]; if (old && ['torso', 'shoulderWrist', 'elbow'].every(id => old.v[id] != null)) s.other = { label: `Porównaj z filmem ${D.old.date}`, v: old.v, at: PL.recall(at, { hip: { x: C.x - fc * old.hip.x / D.mm, y: C.y - old.hip.y / D.mm }, wrist: { x: C.x + fc * old.hands.x / D.mm, y: C.y - old.hands.y / D.mm }, v: old.v, v0, fc }) };
    return o.src = s;
  }
  const load = (o, redraw) => { let n = 0; for (const f of o.fr) if (!f.img) { const im = f.img = new Image(); im.onload = () => { n++; if (n === 1 || n === o.fr.length) redraw(); }; im.src = f.src; } }, free = o => { for (const f of o.fr) f.img = null; }; // w pamięci tylko klatki oglądanego chwytu
  let ctl = null, cur = -1; const chips = $('chips'), keep = { seat: [0, 0], bar: [0, 0], pads: [0, 0], e: null }, bar = o => o.g.apart ? 'pads' : 'bar'; // rower zostaje przestawiony, gdy zmieniasz chwyt; lemondka obok kierownicy ma własne podłokietniki
  chips.innerHTML = D.grips.map((g, i) => `<button type="button" class="bf-photo" data-i="${i}" aria-pressed="false"><img alt="" src="${g.frames[0].src}"><span>${g.name}${g.w ? ` <em>${g.w}</em>` : ''}</span></button>`).join('');
  const pick = i => { if (i === cur) return; if (ctl) { const T = ctl.state.tgt, o = G[cur]; if (!o.src.fixed) { keep.seat = T.x.slice(0, 2); keep[bar(o)] = T.x.slice(2); if (o.src.elbows) keep.e = T.e; } free(o); }
    cur = i; [...chips.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); const o = G[i], s = source(o), st = s.fixed ? { x: ZERO, e: null } : { x: [...keep.seat, ...keep[bar(o)]], e: s.elbows ? keep.e : null };
    if (ctl) ctl.use(s, st); else ctl = PL.mount($('play'), s, { more: $('more').innerHTML, note: $('note').innerHTML }); load(o, () => ctl.refresh()); };
  chips.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); });
  const go = () => { if (ctl) return; pick(0); window.BFD = { get ctl() { return ctl; }, pick, D, G, source }; };
  if (document.fonts && document.fonts.load) Promise.race([Promise.all(['500 12px Saira', '600 12px Saira', '700 12px "Saira Condensed"'].map(f => document.fonts.load(f, 'Aą8°'))), new Promise(r => setTimeout(r, 1500))]).then(go, go); else go(); // kafelki mierzą tekst, więc kroje najpierw
}

// d: { ENG, title, meta, note, data — wszystko, czego potrzebuje client, verdict: [{ label, text, plus, warn }], sum, recs: [{ lead, lv, t }] } → cały HTML
function page(d) {
  const css = [path.join(d.ENG, 'css'), path.join(d.ENG, '..', 'css')].find(p => fs.existsSync(path.join(p, 'play.css'))), fonts = [path.join(d.ENG, '..', 'assets', 'fonts'), path.join(d.ENG, '..', 'vendor', 'fonts')].find(p => fs.existsSync(p)), read = f => fs.readFileSync(f, 'utf8');
  const face = read(path.join(css, 'fonts.css')).replace(/url\([^)]*?([^/)"']+\.woff2)["']?\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(fonts, f)).toString('base64')})`);
  const js = ['plan', 'geom', 'look', 'tiles', 'ride', 'play'].map(f => read(path.join(d.ENG, f + '.js'))).join('\n'), safe = s => s.replace(/<\/(script)/gi, '<\\/$1');
  const code = `(${client.toString()})(${JSON.stringify(d.data)}, (() => { const F = window.FIT, D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r1 = v => +v.toFixed(1);\n${SIM.mid}\n${SIM.model}\nreturn model; })());`;
  const more = `<section class="fl-s"><h2 class="bf-h">Werdykt <small>${esc(d.sum)}</small></h2><ul class="bf-vd">${d.verdict.map(v => `<li class="${v.warn ? 'warn' : 'ok'}"><b>${esc(v.label)}</b><strong>${esc(v.text)}</strong>${v.plus ? `<em>Można lepiej: ${esc(v.plus)}</em>` : ''}</li>`).join('')}</ul></section><section class="fl-s"><h2 class="bf-h">Rekomendacje</h2>${d.recs.map(r => `<p class="fl-r ${r.lv}">${r.lead ? `<b>${esc(r.lead)}:</b> ` : ''}${esc(r.t)}</p>`).join('')}</section>`;
  return `<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#10161e"><title>${esc(d.title)}</title>
<meta name="claude:search" content="Wynik bike fittingu z filmu: kolarz na rowerze z boku, linie stawów i kąty na tle normy. Chwyt wybiera się miniaturą, korbę kręci palcem, a siodło i kierownicę przestawia strzałkami co 5 mm i od razu widać nowe kąty. Jest werdykt, rekomendacje i porównanie z poprzednim filmem. Ciemne tło, zielone, żółte i czerwone paski norm.">
<style>${face}
:root{--sans:system-ui,sans-serif;--shadow:none}
${read(path.join(css, 'fit.css'))}
${read(path.join(css, 'play.css'))}
html,body{margin:0;background:#10161e;height:auto;overflow:auto}
.bf.film{position:static;display:block;max-width:1180px;margin:0 auto}
.film .bf-head{padding:10px 14px 8px}.film .bf-photos{padding:0 14px 10px;gap:8px}.film .bf-photo{flex:1 1 0;min-width:72px;max-width:150px;opacity:.72}.film .bf-photo[aria-pressed=true]{opacity:1}.film .bf-photo img{width:100%;min-width:0;height:54px;object-fit:cover;object-position:50% 12%}.film .bf-photo{display:flex;flex-direction:column}.film .bf-photo span{font-size:.68rem;line-height:1.2;white-space:normal;padding:4px 5px 5px}.film .bf-photo em{position:absolute;right:4px;top:4px;padding:0 5px;border-radius:999px;background:rgba(16,22,30,.72);font-style:normal;color:var(--fg)}
.fl-s{display:flex;flex-direction:column;gap:7px;padding:0 14px 14px}.film .bf-vd{flex-direction:row}.film .bf-vd li{flex:1 1 0;min-width:0}.film .bf-vd li strong{font-size:1.3rem}
.fl-r{margin:0;padding:1px 0 1px 10px;border-left:3px solid var(--c,var(--ref));font-size:.86rem;line-height:1.45;color:#c5cfd9}.fl-r b{color:var(--fg);font-weight:600}.fl-r.ok{--c:var(--ok)}.fl-r.warn{--c:var(--warn)}.fl-r.bad{--c:var(--bad)}
@media (max-width:820px),(max-height:500px){.bf.film{overflow:visible}}
@media (min-width:821px) and (min-height:501px){.film .pl{height:calc(100vh - 150px);min-height:700px}.film .pl .pl-more{display:none}.film>.pl-out{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:6px 4px}}
@media (max-width:820px),(max-height:500px){.film>.pl-out,.film>.fl-n{display:none}}
</style></head>
<body><div class="bf film"><header class="bf-head"><h1>Bike fit</h1><span class="bf-quick">${esc(d.meta)}</span></header><nav class="bf-photos" id="chips" aria-label="Chwyty"></nav><section id="play"></section><div class="pl-out" id="more">${more}</div><p class="bf-note fl-n" id="note">${esc(d.note)}<span class="pl-kb"> Klawiatura: strzałki przestawiają siodło, W A S D kierownicę, spacja zatrzymuje.</span></p></div>
<script>${safe(js)}</script>
<script>${safe(code)}</script></body></html>
`;
}
module.exports = { shots, previous, page };
