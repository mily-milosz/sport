// Sztuczne miasto do testów: siatka ulic co 100 m wokół (52.2, 21.0) w formacie odpowiedzi Overpass.
// Wiersze = ulice wschód–zachód, kolumny = północ–południe. Kilka celowych wyjątków (kostka, grunt, jednokierunkowa, chodnik).
module.exports = function city(N = 30, opts = {}) {
  const lat0 = 52.2, lon0 = 21.0, dLat = 100 / 111194.9, dLon = 100 / (111194.9 * Math.cos(lat0 * Math.PI / 180));
  const el = [], id = (r, c) => 1000 + r * N + c;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) el.push({ type: 'node', id: id(r, c), lat: lat0 + r * dLat, lon: lon0 + c * dLon });
  let wid = 1;
  for (let r = 0; r < N; r++) {
    const tags = { highway: 'residential', surface: 'asphalt' };
    if (r === 5) tags.surface = 'paving_stones';
    if (r === 7) { tags.highway = 'track'; tags.surface = 'ground'; }
    if (r === 9) tags.oneway = 'yes';
    if (r === 11) { tags.highway = 'footway'; delete tags.surface; }
    if (opts.rowTags) Object.assign(tags, opts.rowTags(r) || {});
    el.push({ type: 'way', id: wid++, nodes: Array.from({ length: N }, (_, c) => id(r, c)), tags });
  }
  for (let c = 0; c < N; c++) {
    const tags = { highway: c % 10 === 0 ? 'secondary' : 'tertiary' };
    if (opts.colTags) Object.assign(tags, opts.colTags(c) || {});
    if (opts.colEvery && c % opts.colEvery) continue;
    el.push({ type: 'way', id: wid++, nodes: Array.from({ length: N }, (_, r) => id(r, c)), tags });
  }
  return { elements: el, lat0, lon0, dLat, dLon, at: (r, c) => ({ lat: lat0 + r * dLat, lon: lon0 + c * dLon }) };
};
