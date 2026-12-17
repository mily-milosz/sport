#!/usr/bin/env node
// Ironroad · Trasy — gotowa mapa dróg: z danych OpenStreetMap (wycinek z download.geofabrik.de) buduje kafle
// w formacie, który strona czyta zamiast pytać przeciążony Overpass. Uruchamia to GitHub Action
// (.github/workflows/trasy-osm.yml); ręcznie:
//
//   osmium tags-filter polska.osm.pbf w/highway -o drogi.pbf
//   osmium add-locations-to-ways drogi.pbf -f opl,add_metadata=false -o - | node trasy/tools/build-tiles.js WYJŚCIE polska.poly
//
// Wynik: WYJŚCIE/R/x/y.bin i WYJŚCIE/P/x/y.bin (gzip, format TR.encodeCompact, z = 11) oraz WYJŚCIE/index.json:
// które kafle leżą w całości w obszarze danych (full), a które mają drogi (R, P). Kafle przy granicy obszaru
// są niepełne — strona bierze je z Overpass, a te stąd tylko awaryjnie.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const TR = require('../js/core.js');

const [out, ...polyFiles] = process.argv.slice(2);
if (!out || !polyFiles.length) { console.error('użycie: … | node build-tiles.js WYJŚCIE obszar.poly [obszar2.poly …]'); process.exit(2); }
const tmp = path.join(out, '.tmp');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

// ── obszar danych z plików .poly (format Osmosis: pierścienie, „!" = dziura) ──
const polys = polyFiles.map(f => {
  const rings = [];
  let cur = null, hole = false;
  for (const raw of fs.readFileSync(f, 'utf8').split('\n').slice(1)) {
    const l = raw.trim();
    if (!l) continue;
    if (l === 'END') { if (cur) { rings.push({ hole, pts: cur }); cur = null; } continue; }
    if (!cur) { hole = l[0] === '!'; cur = []; continue; }
    const [lon, lat] = l.split(/\s+/).map(Number);
    cur.push([lon, lat]);
  }
  return rings;
});
const inRing = (pts, lon, lat) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inArea = (lat, lon) => polys.some(rings => {
  let inside = false;
  for (const r of rings) if (inRing(r.pts, lon, lat)) inside = !r.hole;
  return inside;
});
// kafel „pełny", gdy siatka 7×7 punktów (z brzegami) leży w obszarze
const fullTile = (x, y, z = TR.TZ) => {
  const b = TR.tileBox(x, y, z);
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) if (!inArea(b[0] + (b[2] - b[0]) * (0.002 + 0.996 * i / 6), b[1] + (b[3] - b[1]) * (0.002 + 0.996 * j / 6))) return false;
  return true;
};

// ── przebieg 1: drogi z OPL do plików tymczasowych per kafel ──
const unesc = s => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const tags = s => {
  const t = {};
  if (s) for (const kv of s.split(',')) { const i = kv.indexOf('='); t[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1)); }
  return t;
};
const bufs = new Map();
let buffered = 0, ways = 0, kept = 0;
const flush = () => {
  for (const [k, arr] of bufs) fs.appendFileSync(path.join(tmp, k), arr.join('\n') + '\n');
  bufs.clear(); buffered = 0;
};
const KEEP = ['highway', 'surface', 'tracktype', 'oneway', 'oneway:bicycle', 'cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both',
  'bicycle', 'foot', 'access', 'vehicle', 'motor_vehicle', 'smoothness', 'sidewalk', 'sidewalk:left', 'sidewalk:right', 'sidewalk:both',
  'maxspeed', 'motorroad', 'bicycle_road', 'cyclestreet', 'service', 'junction', 'footway', 'segregated', 'informal', 'trail_visibility', 'mtb:scale', 'sac_scale', 'area'];

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  if (line[0] !== 'w') return;
  ways++;
  const f = line.split(' ');
  const id = +f[0].slice(1);
  let T = '', N = '';
  for (const x of f) { if (x[0] === 'T') T = x.slice(1); else if (x[0] === 'N') N = x.slice(1); }
  const t = tags(T), layer = TR.layerOf(t);
  if (!layer || !N) return;
  const nodes = [];
  for (const s of N.split(',')) {
    const m = /^n(\d+)x(-?[\d.]+)y(-?[\d.]+)$/.exec(s);
    if (m) nodes.push([+m[1], +m[3], +m[2]]); // id, lat, lon
  }
  if (nodes.length < 2) return;
  kept++;
  // kafle, przez które biegnie droga (punkty co ~1/4 kafla na każdym odcinku)
  const tiles = new Set();
  for (let i = 0; i < nodes.length; i++) {
    tiles.add(TR.tileX(nodes[i][2]) + '_' + TR.tileY(nodes[i][1]));
    if (i) {
      const [, la1, lo1] = nodes[i - 1], [, la2, lo2] = nodes[i];
      const k = Math.ceil(Math.max(Math.abs(la2 - la1) / 0.025, Math.abs(lo2 - lo1) / 0.04));
      for (let s = 1; s < k; s++) tiles.add(TR.tileX(lo1 + (lo2 - lo1) * s / k) + '_' + TR.tileY(la1 + (la2 - la1) * s / k));
    }
  }
  const keepT = {};
  for (const k of KEEP) if (t[k] !== undefined) keepT[k] = t[k];
  const rec = JSON.stringify([id, keepT, nodes]);
  const keys = [...tiles].map(tile => layer + '_' + tile);
  // główne drogi trafiają też do warstwy M (większe kafle, do długich tras)
  const a = TR.pack(t);
  if (layer === 'R' && a >= 0 && TR.isMain(a)) {
    const mt = new Set();
    for (let i = 0; i < nodes.length; i++) {
      mt.add(TR.tileX(nodes[i][2], TR.MZ) + '_' + TR.tileY(nodes[i][1], TR.MZ));
      if (i) { // odcinek dłuższy niż ~1/4 kafla: dołóż punkty pośrednie
        const [, la1, lo1] = nodes[i - 1], [, la2, lo2] = nodes[i];
        const k = Math.ceil(Math.max(Math.abs(la2 - la1) / 0.1, Math.abs(lo2 - lo1) / 0.16));
        for (let s = 1; s < k; s++) mt.add(TR.tileX(lo1 + (lo2 - lo1) * s / k, TR.MZ) + '_' + TR.tileY(la1 + (la2 - la1) * s / k, TR.MZ));
      }
    }
    for (const tile of mt) keys.push('M_' + tile);
  }
  for (const key of keys) {
    let arr = bufs.get(key);
    if (!arr) bufs.set(key, arr = []);
    arr.push(rec);
    buffered += rec.length;
  }
  if (buffered > 300e6) flush();
});

rl.on('close', () => {
  flush();
  console.log(`drogi w danych: ${ways}, do kafli: ${kept}`);
  // ── przebieg 2: kafel po kaflu → parseOverpass → thinCompact → encodeCompact → gzip ──
  const index = { v: 1, z: TR.TZ, mz: TR.MZ, built: new Date().toISOString(), full: [], R: [], P: [], M: [], fullM: [] };
  const seen = new Set();
  let mBytes = 0;
  let bytes = 0, files = 0;
  // skrzyżowania w pełnej mapie R pod kaflem M (16 kafli z = 11); pliki M idą pierwsze (sortowanie), więc R jeszcze są
  const junctions = (X, Y) => {
    const f = 1 << (TR.TZ - TR.MZ), cnt = new Map(), ways = new Set(), out = new Set();
    for (let x = X * f; x < (X + 1) * f; x++) for (let y = Y * f; y < (Y + 1) * f; y++) {
      const file = path.join(tmp, `R_${x}_${y}`);
      if (!fs.existsSync(file)) continue;
      for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!l) continue;
        const [id, , ns] = JSON.parse(l);
        if (ways.has(id)) continue;
        ways.add(id);
        for (const n of new Set(ns.map(q => q[0]))) { const k = (cnt.get(n) || 0) + 1; cnt.set(n, k); if (k === 2) out.add(n); }
      }
    }
    return out;
  };
  for (const name of fs.readdirSync(tmp).sort()) {
    const [layer, x, y] = name.split('_'), X = +x, Y = +y;
    const nodes = new Map(), wayEls = [];
    for (const l of fs.readFileSync(path.join(tmp, name), 'utf8').split('\n')) {
      if (!l) continue;
      const [id, t, ns] = JSON.parse(l);
      for (const [nid, lat, lon] of ns) if (!nodes.has(nid)) nodes.set(nid, { type: 'node', id: nid, lat, lon });
      wayEls.push({ type: 'way', id, tags: t, nodes: ns.map(n => n[0]) });
    }
    fs.unlinkSync(path.join(tmp, name));
    const c = TR.parseOverpass({ elements: [...nodes.values(), ...wayEls] });
    if (!c.wid.length) continue;
    // M: numer zostaje każdemu punktowi, który w pełnej mapie (R) jest skrzyżowaniem — tam warstwy się łączą
    const bin = zlib.gzipSync(TR.encodeCompact(layer === 'M' ? TR.thinCompact(c, TR.tileBox(X, Y, TR.MZ), 1.5, junctions(X, Y))
      : TR.thinCompact(c, TR.tileBox(X, Y))), { level: 9 });
    fs.mkdirSync(path.join(out, layer, x), { recursive: true });
    fs.writeFileSync(path.join(out, layer, x, y + '.bin'), bin);
    index[layer].push(x + '/' + y);
    bytes += bin.length; files++;
    if (layer === 'M') { mBytes += bin.length; if (fullTile(X, Y, TR.MZ)) index.fullM.push(x + '/' + y); continue; }
    if (!seen.has(x + '/' + y)) { seen.add(x + '/' + y); if (fullTile(X, Y)) index.full.push(x + '/' + y); }
  }
  // pełne kafle bez żadnych dróg (lasy, jeziora) też się liczą — wtedy strona wie, że nie trzeba pytać Overpass
  const xs = [...seen].map(k => +k.split('/')[0]), ys = [...seen].map(k => +k.split('/')[1]);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const k = x + '/' + y;
    if (!seen.has(k) && fullTile(x, y)) index.full.push(k);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
  console.log(`warstwa M: ${index.M.length} kafli (${(mBytes / 1e6).toFixed(1)} MB), pełnych ${index.fullM.length}`);
  console.log(`kafli: ${files} (${(bytes / 1e6).toFixed(1)} MB), pełnych: ${index.full.length}, przy granicy: ${seen.size - index.full.filter(k => seen.has(k)).length}`);
});
