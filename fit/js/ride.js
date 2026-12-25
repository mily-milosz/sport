// Ironroad · Bike fit — kolarz w ruchu na zdjęciu: sylwetka przy dowolnym kącie korby, łuki, kafelki z normą, zatrzymania na kątach poza
// normą i pasek z rekomendacją. Wspólne dla animacji na stronie (app.js) i wyniku z filmu (wynik.js w skillu bikefit-film).
// Zasady ruchu (właściciel, 22.12.2026): na kącie żółtym obraz staje na 3 s z żółtą ramką kafelka, na czerwonym na 7 s z czerwoną ramką
// i rekomendacją; kąt w normie nie zatrzymuje. Rysowanie na płótnie 2D, bez DOM — działa też w Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./geom.js'), require('./look.js'), require('./tiles.js'));
  else root.FITR = factory(root.FIT, root.FITL, root.FITT);
})(typeof self !== 'undefined' ? self : this, function (F, L, T) {
  'use strict';
  const { TL, COL } = L, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dA = (a, b) => ((a - b + 540) % 360) - 180;
  const V = { add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }), sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }), mul: (a, k) => ({ x: a.x * k, y: a.y * k }) };
  const UI = { bg: '#10161e', stage: '#0b1016', tile: '#1b242e', line: '#27323e', fg: '#eef6fb', name: '#c5cfd9', muted: '#a3afbb' }; // tło i teksty panelu
  const NAME = F.NAME;
  const ORDER = ['kneeBottom', 'hipTop', 'kneeTop', 'torso', 'shoulderWrist', 'kops', 'elbow']; // od najważniejszego
  const AT = { kneeBottom: 'bottom', kneeTop: 'top', hipTop: 'top', kops: 'front', torso: 'bottom', shoulderWrist: 'bottom', elbow: 'bottom' }; // gdzie w obrocie widać dany kąt
  const STOP = { warn: 3, bad: 7 }; // sekundy; jedno miejsce dla strony i GIF-a z filmu
  const rg = (r, un) => { const u = un === 'mm' ? ' mm' : '°'; return r[0] == null ? `do ${F.N(r[1])}${u}` : r[1] == null ? `od ${F.N(r[0])}${u}` : `${F.N(r[0])}–${F.N(r[1])}${u}`.replace('–−', '…−'); };
  const glue = t => t.replace(/ → /g, '\u00A0→\u00A0').replace(/(\d) mm/g, '$1\u00A0mm').replace(/(^| |\()([a-zA-Z]) /g, '$1$2\u00A0'); // liczba z jednostką, „48° → 38°” i jednoliterowe słowa trzymają się razem

  // Nieobowiązkowa podpowiedź („można lepiej”, 23.12): co się poprawi po ruchu ku środkowi normy. list: [{ id, now, after, mid }] z geom.js (better)
  const gain = (list, short) => list.map(g => { const u = g.id === 'kops' ? ' mm' : '°', t = `${F.low(g.id)} ${F.N(g.now)} → ${F.N(g.after)}${u}`; // short — bez słów o środku normy
    return short ? t : `${t}, ${Math.abs(g.after - g.mid) <= (g.id === 'kops' ? 5 : 1) ? 'środek normy' : `środek normy to ${String(g.mid).replace('.', ',').replace('-', '−')}${u}`}`; }).join(short ? ', ' : '; ');

  // Pozycja (seg): { at(d, f) → punkty przy kącie korby d, flex(d) → kąt kolana na żywo, dTop — kąt największego zgięcia, facing,
  //   q(id) → { range, unit } albo null, value(id) → liczba na kafelku, level(id, v) → 'ok' | 'warn' | 'bad' | 'info', after(id) → po zmianach
  //   albo null, tip(id) → [co zrobić, dlaczego], bike — punkty roweru, now(d) — obecna pozycja przerywaną (obraz „po zmianach”),
  //   was(id) → kąt sprzed przestawienia albo null, ghost(d) — sylwetka do porównania przerywaną (przymiarka, play.js), ghostCol — jej kolor, gdy to inny film, bikeNow — jej rower }
  // Zatrzymania: czerwone po kolei, od najważniejszego kąta, każdy ze swoją rekomendacją; potem żółte — razem te z tego samego miejsca obrotu
  function stops(s) {
    const bad = [], warn = {};
    for (const id of ORDER) {
      if (!s.q(id) || (s.now && id === 'kops')) continue; const v = s.value(id); if (v == null) continue; const l = s.level(id, v), at = AT[id];
      if (l === 'bad') bad.push({ level: l, at, ids: [id] }); else if (l === 'warn') { if (warn[at]) warn[at].ids.push(id); else warn[at] = { level: l, at, ids: [id] }; }
    }
    return bad.concat(Object.values(warn));
  }

  // Rekomendacja przy czerwonym kącie: [co zrobić, dlaczego]. q: { id, v, range, unit, saddle, bar — ruchy słowami albo '', after — kąt po
  // zmianach albo null, reach — kierownica stanęła na zapasie rąk (dalej łokcie byłyby prawie proste), plus — nieobowiązkowa podpowiedź, która ten kąt poprawia: { text, after } albo null, known — czy kąty po zmianach są
  // policzone, near — kierownica stoi na granicy normy i czeka na film (geom.js), arms — bark do nadgarstka pod normą przy prawie prostych rękach (kierownicy dla niego nie ruszam, armsLock), pads — tri: kierownica to
  // podłokietniki, wheels — rower z kołami, rare — rzadszy chwyt, apart — lemondka obok zwykłej kierownicy (własne podłokietniki), mean — kolano średnio z chwytów, foot — kolano na dole przy typowym ułożeniu stopy,
  // gdy na zdjęciu stopa jest poza nim, final — obraz „po zmianach” }
  function tip(q) {
    const { id, v, range } = q, leg = id.startsWith('knee'), un = q.unit === 'mm' ? ' mm' : '°', cap = t => t[0].toUpperCase() + t.slice(1), high = range[1] != null && v > range[1];
    const bar = q.pads ? 'podłokietniki' : 'kierownica', stays = q.pads ? 'Podłokietniki zostają.' : 'Kierownica zostaje.';
    if (id === 'elbow') return high && !q.pads ? ['Ugnij łokcie.', q.arms || q.wheels ? 'Rozluźnij barki; ugięte ręce prawdopodobnie lepiej tłumią wstrząsy.' : 'Jeśli się nie da, kierownica 10 mm do tyłu.'] : [q.bar ? 'To nie wina roweru.' : stays, 'To sposób trzymania rąk, nie błąd.'];
    // kolano po zmianie bywa dalej poza normą, bo zapowiedź jest ostrożna (plan.js: RESP) albo siodło doszło do granicy modelu — a nie dlatego, że przeszkadza ważniejszy kąt: ważniejszego nie ma
    if (q.final && leg) return q.mean != null && F.zoneOf(Math.round(q.mean), range, '°') !== 'out' ? ['Tak zostaje.', `Średnio z chwytów ${F.N(q.mean)}°, a siodło jest jedno.`] : ['Tyle na jeden raz.', 'Resztę pokaże następny film.'];
    // ten kąt poprawiłaby kierownica dalej z przodu, ale ręce nie mają zapasu (plan.js: reach) — to jest powód, a nie „ważniejsze kąty”
    const off = x => F.excess(Math.round(x), range, q.unit, 0);
    if (q.reach && !q.rare && !q.apart && (id === 'shoulderWrist' && !high || id === 'torso' && high) && (q.final || !(q.after != null && off(q.after) < off(v) - 0.5))) return [q.final ? 'Tyle da się zrobić.' : q.bar ? 'Zmiana tego nie poprawi.' : stays, 'Dalej do przodu łokcie byłyby prawie proste.'];
    if (q.final) return q.limit ? ['Tyle na jeden raz.', 'Resztę pokaże następny film.'] : ['Tyle da się zrobić.', 'Dalszy ruch zepsułby ważniejsze kąty.']; // limit — zatrzymała się granica modelu (80 mm) albo ktoś podał mniejszy ruch, a nie inny kąt
    if (q.near && !leg && id !== 'kops') return ['Na granicy normy.', `Sprawdź filmem, zanim ruszysz ${q.pads ? 'podłokietniki' : 'kierownicę'}.`];
    if (id === 'shoulderWrist' && q.arms && !high) return q.bar ? ['Zmiana tego nie poprawi.', 'Przy prostych rękach kierownica prawie nie zmienia tego kąta.'] : ['Kierownica zostaje.', 'Przy prostych rękach prawie nie zmienia tego kąta.'];
    const mv = [q.saddle && `siodło ${q.saddle}`, q.bar && !leg && id !== 'kops' && `${bar} ${q.bar}`].filter(Boolean).join(', '), ex = x => F.excess(Math.round(x), range, q.unit, 0), better = q.after != null && ex(q.after) < ex(v) - 0.5; // liczy się to, co widać na kafelkach: „114° → 114°” to nie poprawa
    if (mv && (better || !q.known)) return [cap(mv) + '.', better ? `Po zmianie ${F.N(q.after)}${un}.` : 'Kąt po zmianie pokaże następny film.'];
    if (!mv && q.plus && ex(q.plus.after) < ex(v) - 0.5) return [`Możesz: ${q.plus.text}.`, `Po zmianie ${F.N(q.plus.after)}${un}.`];
    const keep = mv ? 'Zmiana tego nie poprawi.' : leg || id === 'kops' ? 'Siodło zostaje.' : 'Zostaw.';
    if (id === 'kneeBottom') return [keep, q.foot != null ? `To przez ułożenie stopy: typowo byłoby ${F.N(q.foot)}°.` : q.mean == null ? 'Różnica mieści się w dokładności zdjęć.' : F.zoneOf(Math.round(q.mean), range, '°') !== 'out' ? `Średnio z chwytów ${F.N(q.mean)}°, a siodło jest jedno.` : 'Sprawdź klatki i nagraj film jeszcze raz.'];
    if (id === 'kneeTop') return [keep, 'O wysokości siodła decyduje kolano na dole.'];
    if (id === 'kops') return [keep, 'To reguła umowna, ważniejsze są kąty.'];
    return [keep, q.apart ? 'Podłokietniki ustawia się osobno.' : q.rare ? (mv ? 'To rzadszy chwyt.' : 'To rzadszy chwyt, nie zmienia decyzji.') : 'Poprawka zepsułaby ważniejsze kąty.'];
  }

  // Scena: jeden kadr dla wszystkich pozycji. o: { segs, lead, facing, crank: { x, y, r } — suport i korba na zdjęciu, view: { x, y, w, h } — kadr
  // w pikselach zdjęcia, W — szerokość sceny (piksele CSS), k — piksele CSS na piksel zdjęcia, Q — piksele urządzenia na piksel CSS,
  // TS — wielkość kafelków, canvas(w, h) — nowe płótno, compact — mała scena: tylko kolano i kąt, na którym obraz stoi,
  // direct — kafelki prosto na płótno, bez pamiętania gotowych (animacja na żywo: liczba na kafelku zmienia się co klatkę),
  // fix — przymiarka: na kafelku kolana stoi cały czas kolano na dole, łuki kolana i biodra pokazują się tam, gdzie te kąty się mierzy, a kolano nad pedałem jest tylko w panelu; room — sylwetki, którym kafelki też mają zrobić miejsce }
  function scene(o) {
    const { segs, lead, facing: fc, crank: C, view, W, k, Q, TS } = o, U = TS / k, HS = Math.round(view.h * k), X0 = view.x, Y0 = view.y, SLOT = {};
    const vis = (d, a, on, off) => clamp((off - Math.abs(dA(d, a))) / (off - on), 0, 1), val = (s, id) => s.q(id) ? s.value(id) : null, colOf = (s, id, v) => COL[s.level(id, v)] || '#fff';
    const chg = (a, b) => a != null && b != null && Math.abs(a - b) >= 0.5 && Math.round(a) !== Math.round(b) ? a : null, was = (s, id, v) => s.was ? chg(s.was(id), v) : null;
    // opis kątów przy kącie korby d; hold — zatrzymanie (na kafelku kolana stoi wtedy zmierzona wartość); f — klatka: w płynnym ruchu bez łuku
    // biodra i bez kolana nad pedałem, które migałyby raz na obrót
    function notesAt(s, d, hold, f) {
      const P = f ? steady(s, s.at(d, f)) : s.at(d), N = [], calm = f && !f.stop, rr = (r, g, ...ab) => L.arcR(U, r, g, ...ab), deg = v => F.N(v) + '°';
      if (f && f.start) hold = 'bottom';
      if (o.fix) { const id = 'kneeBottom', v = val(s, id), q = s.q(id), e2 = V.add(P.knee, V.mul(V.sub(P.knee, P.hip), 0.3)); if (v != null) N.push({ id: 'knee', name: NAME[id], text: deg(v), color: colOf(s, id, v), inf: { range: q.range, value: v, unit: '°', db: q.db, after: null, was: was(s, id, v) }, a: 1, la: hold === 'bottom' ? 1 : vis(d, 180, 14, 40), arc: [P.knee, e2, P.ankle, rr(40, 0.35, [P.hip, P.knee], [P.knee, P.ankle])], soft: [true, false], ref: [P.knee, e2] }); }
      else { const low = Math.abs(dA(d, 180)) < 90, id = low ? 'kneeBottom' : 'kneeTop', q = s.q(id), here = hold === (low ? 'bottom' : 'top'), at = here || Math.abs(dA(d, low ? 180 : s.dTop)) < (low ? 10 : 20), // tuż przed 6:00 noga jest o 2–3° prostsza niż na dole, więc „na dole” tylko przy samym dole; „→ po zmianach” tylko na postoju w tym miejscu — w ruchu liczba dotyczy innego położenia korby
             v = here && val(s, id) != null ? val(s, id) : s.flex(d, P), e2 = V.add(P.knee, V.mul(V.sub(P.knee, P.hip), 0.3));
        N.push({ id: 'knee', name: at && q ? NAME[id] : 'Kolano', text: deg(v), color: at && q ? colOf(s, id, v) : '#fff', inf: q ? { range: q.range, value: v, unit: '°', db: q.db, after: here ? chg(s.after(id), val(s, id)) : null } : null, a: 1, arc: [P.knee, e2, P.ankle, rr(40, 0.35, [P.hip, P.knee], [P.knee, P.ankle])], soft: [true, false], ref: [P.knee, e2] }); }
      const add = (id, arc, soft, ref, a) => { const q = s.q(id), v = val(s, id); if (v == null || !(a > 0)) return; N.push({ id, name: NAME[id], text: q.unit === 'mm' ? F.N(v) + ' mm' : deg(v), color: colOf(s, id, v), inf: { range: q.range, value: v, unit: q.unit, db: q.db, after: chg(s.after(id), v), was: was(s, id, v) }, arc, soft, ref, a }); };
      if (P.shoulder) {
        { const l = Math.min(84 * U, 0.5 * F.dist(P.hip, P.shoulder)), hz = { x: P.hip.x + fc * l, y: P.hip.y }; add('torso', [P.hip, hz, P.shoulder, rr(62, 0.33, [P.hip, P.shoulder])], [true, false], [P.hip, hz], 1); }
        if (P.wrist) add('shoulderWrist', [P.shoulder, P.hip, P.wrist, rr(60, 0.42, [P.shoulder, P.hip], [P.shoulder, P.wrist])], [false, true], [P.shoulder, P.wrist], 1);
        if (P.wrist && P.elbow) add('elbow', [P.elbow, P.shoulder, P.wrist, rr(32, 0.4, [P.elbow, P.shoulder], [P.elbow, P.wrist])], null, null, 1);
        add('hipTop', [P.hip, P.shoulder, P.knee, rr(36, 0.25, [P.hip, P.shoulder], [P.hip, P.knee])], null, null, 1); // kafelek stoi cały czas, łuk i odnośnik tylko przy zatrzymaniu u góry
        const h = N.find(n => n.id === 'hipTop'); if (h && o.fix) h.la = hold === 'top' ? 1 : vis(d, s.dTop, 14, 44); else if (h && f && !(f.stop && f.stop.at === 'top')) h.bare = true;
      }
      const vk = val(s, 'kops');
      if (!s.now && !calm && !o.fix && vk != null) { const a = vis(d, 90, 14, 34), top = { x: P.pedal.x, y: P.knee.y }, q = s.q('kops'); if (a > 0) N.push({ id: 'kops', name: NAME.kops, text: (vk > 0 ? '+' : '') + F.N(vk) + ' mm', color: colOf(s, 'kops', vk), inf: { range: q.range, value: vk, unit: 'mm', db: q.db, after: null, was: was(s, 'kops', vk) }, a, p: V.mul(V.add(top, P.knee), 0.5), plumb: [P.pedal, top, P.knee] }); }
      { const kn = N.find(n => n.id === 'knee'), ko = N.find(n => n.id === 'kops'); if (kn && ko && SLOT.kops) kn.a = 1 - ko.a; }
      if (f && f.stop) for (const id of f.stop.ids) { const n = N.find(q => q.id === (id.startsWith('knee') ? 'knee' : id)); if (n) n.hl = COL[f.stop.level]; }
      for (const n of N) if (n.arc) { const [v, a, b, r] = n.arc, a1 = Math.atan2(a.y - v.y, a.x - v.x); let dd = Math.atan2(b.y - v.y, b.x - v.x) - a1; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI; const u = p => ({ x: p.x / U, y: p.y / U });
        n.p = { x: v.x + Math.cos(a1 + dd / 2) * r * U, y: v.y + Math.sin(a1 + dd / 2) * r * U }; n.wedge = { v: u(v), a1, d: dd, r, arms: [[u(a), !!(n.soft && n.soft[0])], [u(b), !!(n.soft && n.soft[1])]] }; }
      return { P, N: N.filter(n => n.a > 0.001 && !(o.compact && f && n.id !== 'knee' && !n.hl)) };
    }
    const uPts = P => ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe', 'bb', 'pedal'].filter(j => P[j]).flatMap(j => [P[j].x / U, P[j].y / U]);

    // Miejsca kafelków: jedne dla całej sceny (nie skaczą między pozycjami), poza sylwetką ze wszystkich położeń korby; koniec odnośnika
    // w stałym miejscu pola kąta — takim, które jest najlepsze średnio w całym obrocie.
    {
      const KNEE_W = Math.max(...[NAME.kneeBottom, NAME.kneeTop].map(t => L.textW(TL.fonts.name, t))) + 2 * TL.padX;
      const caps = []; for (const s of segs) for (let d = 0; d < 360; d += 40) caps.push(...L.caps(s.at(d), { x: fc, y: 0 }, U)); for (const P of o.room || []) caps.push(...L.caps(P, { x: fc, y: 0 }, U)); const wt = 1 / 3; caps.forEach(c => { c.w *= wt; });
      const at = { knee: [180, 'bottom'], hipTop: [lead.dTop, 'top'], kops: [90, 'front'] }, list = [];
      for (const s of [lead, ...segs]) for (const id of ['torso', 'shoulderWrist', 'elbow', 'knee', 'hipTop', 'kops']) if (!list.some(n => n.id === id)) { const [d, h] = at[id] || [270, null], n = notesAt(s, d, h).N.find(q => q.id === id); if (n) { L.sizeTile(n); if (id === 'knee') n.w = Math.max(n.w, KNEE_W); n.p = { x: n.p.x / U, y: n.p.y / U }; list.push(n); } }
      // układ wyjściowy (środki kafelków, części kadru) dla jazdy w lewo, w prawo — w lustrze: ręce i kolano przed zawodnikiem, reszta za nim
      const HOME = { shoulderWrist: [0.75, 0.15], hipTop: [0.85, 0.36], torso: [0.83, 0.57], elbow: [0.16, 0.3], knee: [0.28, 0.72] };
      for (const n of list) if (HOME[n.id]) n.home = { x: (X0 + (fc < 0 ? HOME[n.id][0] : 1 - HOME[n.id][0]) * view.w) / U, y: (Y0 + HOME[n.id][1] * view.h) / U };
      const env = { x0: X0 / U, y0: Y0 / U, x1: (X0 + view.w) / U, y1: (Y0 + view.h) / U, caps, pts: uPts(lead.at(180)), grid: [52, 60], all: true };
      const put = (ns, fixed, more) => { const at = T.place(ns, Object.assign({}, env, { fixed }, more), null); ns.forEach((n, i) => { SLOT[n.id] = { x: at[i].x, y: at[i].y, w: n.w, h: n.h }; }); return at; };
      if (o.compact) { // na raz widać kolano i kąty z jednego miejsca obrotu; na dole przy czerwonym kącie leży pasek z rekomendacją, więc kafelki tułowia i rąk wyżej
        const kn = put(list.filter(n => n.id === 'knee'), []).map(q => q.spot), up = { y1: env.y1 - 84 / TS };
        put(list.filter(n => n.id === 'hipTop'), kn, up); put(list.filter(n => ['torso', 'shoulderWrist', 'elbow'].includes(n.id)), kn, up);
      }
      else put(list.filter(n => n.id !== 'kops'), []);
      const ko = list.find(n => n.id === 'kops'), kn = SLOT.knee; // przy korbie z przodu kąt kolana nie ma normy — jego miejsce zajmuje wtedy „Kolano nad pedałem”
      if (ko && kn) SLOT.kops = { x: clamp(kn.x + (kn.x + kn.w / 2 < lead.at(90).knee.x / U ? kn.w - ko.w : 0), env.x0 + 6, env.x1 - 6 - ko.w), y: kn.y, w: ko.w, h: Math.max(ko.h, kn.h) }; else if (ko) put([ko], []);
    }
    const AIM = new Map();
    for (const s of segs) {
      const aim = {}; AIM.set(s, aim);
      for (const id of Object.keys(SLOT)) {
        const G = []; for (let d = 0; d < 360; d += 15) { const { P, N } = notesAt(s, d), n = N.find(q => q.id === id); if (n && n.wedge && n.la !== 0) G.push({ n: Object.assign(n, { w: SLOT[id].w, h: SLOT[id].h, p: { x: n.p.x / U, y: n.p.y / U } }), pts: uPts(P) }); } if (!G.length) continue;
        G.forEach(g => T.ready(g.n)); const c = { x: 0, y: 0 }; for (const g of G) { c.x += g.n.fld.c.x / G.length; c.y += g.n.fld.c.y / G.length; }
        const B = T.attach({ p: c, w: SLOT[id].w, h: SLOT[id].h }, SLOT[id].x, SLOT[id].y), kx = T.stub(B); let bestE = Infinity;
        for (const q0 of G[0].n.fld.q) { let e = 0; for (const g of G) { const q = g.n.fld.q.find(z => z.f === q0.f && z.t === q0.t); e += T.endCost(g.n.wedge, q, kx, B.y, g.pts, 1e9); } if (e < bestE) { bestE = e; aim[id] = { B, kx, f: q0.f, t: q0.t }; } }
      }
    }
    const cache = new Map();
    function tileImg(n) { let t = cache.get(n.key); if (t) return t; const q = Q * TS, M = 14, c = o.canvas(Math.ceil((n.w + 2 * M) * q), Math.ceil((n.h + 2 * M) * q)), x = c.getContext('2d'); x.scale(q, q); x.translate(M, M); L.drawTile(x, n); if (cache.size > 200) cache.clear(); t = { c, M, q }; cache.set(n.key, t); return t; }

    // Biodro, bark, łokieć i nadgarstek prawie stoją: rysuję je w ostatnim miejscu, dopóki nie odejdą o więcej niż piksel z kawałkiem —
    // inaczej linie co klatkę drgałyby o ułamek piksela (a w GIF-ie cały ich brzeg trafiałby od nowa do pliku)
    const KEEPP = {}; let keepOf = null;
    function steady(s, P) { if (keepOf !== s) { keepOf = s; for (const j in KEEPP) delete KEEPP[j]; } const lim = 1.3 / (k * Q); for (const j of ['hip', 'shoulder', 'elbow', 'wrist']) { if (!P[j]) continue; const q = KEEPP[j]; if (q && F.dist(q, P[j]) < lim) P[j] = q; else KEEPP[j] = P[j]; } return P; }

    // tekst w panelu i na pasku; kroje jak na kafelkach
    const font = (w, px, cond) => L.fontOf([w, px, cond ? '"Saira Condensed"' : 'Saira'], 1), tw = (f, t) => { L.env.ctx.font = f; return L.env.ctx.measureText(t).width; };
    const text = (c, t, x, y, w, px, col, cond) => { c.font = font(w, px, cond); c.fillStyle = col; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(t, x, y); };
    const wrap = (words, w) => { // words: [{ t, b }] → linie [[{ t, b, x }], …]
      const O = [[]]; let x = 0; for (const q of words) { const f = font(q.b ? 600 : 400, 12.4), ww = tw(f, q.t), sp = x ? tw(font(400, 12.4), ' ') : 0; if (x && x + sp + ww > w) { O.push([]); x = 0; } const at = x ? x + sp : 0; O[O.length - 1].push({ t: q.t, b: q.b, x: at }); x = at + ww; } return O; };
    // Pasek z rekomendacją stoi na dole zdjęcia; gdy zasłoniłby mierzony kąt albo jego kafelek (kolano na dole, oś pedału) — u góry.
    // Inne kafelki, na które by zaszedł, znikają na czas zatrzymania (hides).
    function banner(s, id, N) {
      const q = s.q(id), v = s.value(id), un = q.unit === 'mm' ? ' mm' : '°', [b, t] = s.tip(id), PXB = 5, w = W - 2 * PXB, head = `${NAME[id]} ${F.N(v)}${un}`, wd = (t, b) => glue(t).split(' ').map(x => ({ t: x.replace(/\u00A0/g, ' '), b }));
      // nagłówek i norma w jednej linii: gdy norma się nie mieści, odpada (jest na kafelku obok), a za długi nagłówek ma mniejsze litery (23.12: „norma −40–0 mm” wychodziła poza ramkę)
      const room = w - 26, w19 = tw(font(700, 19, true), head), hp = Math.min(19, 19 * room / w19), hw = w19 * hp / 19, norm = [rg(q.range, q.unit), rg(q.range, q.unit).replace(' mm', '')].map(z => `norma ${z}`).find(z => hw + 9 + tw(font(400, 12.4), z) <= room);
      const Ls = wrap([...wd(b, true), ...wd(t)], room), h = 36 + Ls.length * 16, Y = y => (y - Y0) * k, tile = n => { const z = SLOT[n.id]; return { y0: Y(z.y * U), y1: Y((z.y + Math.max(n.h || 0, z.h)) * U) }; };
      const own = N.find(n => n.hl), need = own ? [...(own.arc ? own.arc.slice(0, 3) : own.plumb || []).map(p => ({ y0: Y(p.y) - 5, y1: Y(p.y) + 5 })), tile(own)] : [], hit = y => need.filter(r => r.y1 > y - 3 && r.y0 < y + h + 3).length, low = HS - h - PXB, y = hit(low) > hit(PXB) ? PXB : low;
      return { hides: n => { const z = tile(n); return z.y1 > y - PXB && z.y0 < y + h + PXB; }, draw: c => {
        c.save(); c.setTransform(Q, 0, 0, Q, 0, 0); c.fillStyle = UI.bg; c.fillRect(0, y - PXB, W, h + 2 * PXB); // tło jak panel, żeby spod paska nic nie wystawało
        c.strokeStyle = COL.bad; c.lineWidth = 2; c.beginPath(); c.roundRect(PXB + 1, y + 1, w - 2, h - 2, 4.5); c.stroke(); c.fillStyle = COL.bad; c.fillRect(PXB + 1, y + 4, 5, h - 8);
        text(c, head, PXB + 15, y + 23, 700, hp, '#fff', true); if (norm) text(c, norm, PXB + 15 + hw + 9, y + 23, 400, 12.4, UI.muted);
        Ls.forEach((ln, i) => ln.forEach(x => text(c, x.t, PXB + 15 + x.x, y + 41 + i * 16, x.b ? 600 : 400, 12.4, x.b ? UI.fg : UI.name))); c.restore(); } };
    }

    // klatka: zdjęcie już leży na płótnie c, tu linie, łuki, odnośniki, sylwetka i kafelki — kolejność jak na zdjęciach strony.
    // f: { a — kąt korby, stop — zatrzymanie, start — pierwsza klatka, reszta dla seg.at }
    function draw(c, s, f) {
      const { P, N: N0 } = notesAt(s, f.a, f.stop ? f.stop.at : null, f), pen = L.pen(c, U), { ref } = TL, bn = f.stop && f.stop.level === 'bad' ? banner(s, f.stop.ids[0], N0) : null, N = bn ? N0.filter(n => n.hl || !bn.hides(n)) : N0, aim = AIM.get(s), bike = s.bike || {};
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.beginPath(); c.rect(0, 0, Math.round(W * Q), Math.round(HS * Q)); c.clip(); c.setTransform(k * Q, 0, 0, k * Q, -X0 * k * Q, -Y0 * k * Q); c.lineCap = 'round'; c.lineJoin = 'round';
      c.globalAlpha = 0.7; pen.ring(P.bb, C.r, ref, 0.9, [3, 5]); c.globalAlpha = 1; pen.line(P.bb, P.pedal, COL.bike, 1.3);
      if (!s.path) { s.path = []; for (let d = 0; d < 360; d += 6) s.path.push(s.at(d).ankle); } pen.path(s.path, TL.ankle, 1, [2, 5]);
      const parts = b => { const q = []; if (b.saddleBack && b.saddleNose) q.push(b.saddleBack, b.saddleNose); if (b.stemBase && b.bar) q.push(b.stemBase, b.bar); return q; }, bk = parts(bike), up = p => p.shoulder ? [p.hip, p.shoulder].concat(p.elbow && p.wrist ? [p.shoulder, p.elbow, p.elbow, p.wrist] : []) : [];
      const gh = s.now || s.ghost; if (gh) { const g = gh(f.a); pen.ln([...parts(s.bikeNow || {}), g.hip, g.knee, g.knee, g.ankle, ...up(g)], s.ghostCol || ref, s.ghostCol ? 2 : 1, s.ghostCol ? [6, 4] : [4, 4]); } // obecna pozycja — przerywaną
      if (bk.length) pen.ln(bk, COL.bike, 1.5); if (bike.saddleBack && bike.saddleNose) pen.line(P.bb, V.mul(V.add(bike.saddleBack, bike.saddleNose), 0.5), COL.bike, 0.9, [5, 5]);
      const thin = [TL.arcW, TL.leaderW];
      for (const n of N) {
        const la = n.a * (n.la == null ? 1 : n.la); if (n.bare || !(la > 0.01)) continue; TL.arcW = thin[0] * (n.hl ? 2 : 1); TL.leaderW = thin[1] * (n.hl ? 1.6 : 1); // kąt, na którym obraz stoi — grubiej
        c.globalAlpha = la; if (n.ref) pen.line(n.ref[0], n.ref[1], ref, 0.9, [3, 3]);
        if (n.arc) pen.arc(n.arc[0], n.arc[1], n.arc[2], n.arc[3], n.color);
        if (n.plumb) { pen.line(n.plumb[0], n.plumb[1], n.color, 0.9, [3, 3]); pen.line(n.plumb[1], n.plumb[2], n.color, 1.3); }
        const t = SLOT[n.id], A = aim[n.id]; if (A) { const w = n.wedge, th = Math.abs(w.d), rc = clamp(th > 0.02 ? 4 * w.r * Math.sin(th / 2) / (3 * th) : 2 * w.r / 3, 0.45 * w.r, 0.7 * w.r) * A.t, an = w.a1 + w.d * A.f; n.end = { x: (w.v.x + Math.cos(an) * rc) * U, y: (w.v.y + Math.sin(an) * rc) * U }; pen.leader(A.B, A.kx, n.end, n.color); }
        else { const B = T.attach({ p: { x: n.p.x / U, y: n.p.y / U }, w: t.w, h: t.h }, t.x, t.y); n.end = n.p; pen.leader(B, T.stub(B), n.end, n.color); }
      }
      [TL.arcW, TL.leaderW] = thin; c.globalAlpha = 1;
      pen.ln([P.ankle, P.heel, P.heel, P.toe, P.ankle, P.toe], COL.body, TL.bodyW * 0.8, null, TL.halo2); pen.ln([P.hip, P.knee, P.knee, P.ankle, ...up(P)], COL.body, TL.bodyW, null, TL.halo2);
      for (const j of ['saddleBack', 'saddleNose', 'stemBase', 'bar']) if (bike[j]) pen.point(bike[j], COL.bike); pen.point(P.bb, COL.bike); pen.point(P.pedal, COL.bike);
      for (const j of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe']) if (P[j]) pen.point(P[j], COL.body);
      for (const n of N) { const la = n.a * (n.la == null ? 1 : n.la); if (!n.bare && la > 0.01) { c.globalAlpha = la; pen.leaderDot(n.end, n.color); } }
      c.setTransform(1, 0, 0, 1, 0, 0);
      for (const n of N) { L.sizeTile(n); const t = SLOT[n.id]; n.w = t.w; n.h = Math.max(n.h, t.h); n.key += '|' + n.w.toFixed(1) + (n.hl ? '|stop' : ''); c.globalAlpha = n.a;
        if (o.direct && !n.hl) { c.save(); c.setTransform(Q * TS, 0, 0, Q * TS, Math.round((t.x * U - X0) * k * Q), Math.round((t.y * U - Y0) * k * Q)); L.drawTile(c, n); c.restore(); continue; }
        const { c: im, M, q } = tileImg(n); c.drawImage(im, Math.round((t.x * U - X0) * k * Q - M * q), Math.round((t.y * U - Y0) * k * Q - M * q)); }
      if (bn) { c.globalAlpha = 1; bn.draw(c); }
      c.globalAlpha = 1; c.restore();
    }
    return { draw, notesAt, SLOT, U, HS };
  }

  // Kadr z całą sylwetką (z głową) i miejscem na kafelki. o: { segs, facing, crank, w, h — zdjęcie, W — szerokość sceny, HMAX, side — miejsce na
  // kafelki po bokach (piksele CSS), extra — dodatkowe punkty, fit — scena nie wyższa niż sylwetka z marginesem } → { view, k, HS }
  function frame(o) {
    const head = P => { const t = F.dist(P.hip, P.shoulder), u = V.mul(V.sub(P.shoulder, P.hip), 1 / t); return { x: P.shoulder.x + u.x * 0.32 * t + o.facing * 0.14 * t, y: P.shoulder.y + u.y * 0.32 * t, r: 0.24 * t }; };
    const all = []; for (const s of o.segs) for (let d = 0; d < 360; d += 30) { const P = s.at(d); all.push(P.hip, P.knee, P.heel, P.toe); if (P.wrist) all.push(P.wrist); if (P.shoulder) { const h = head(P); all.push({ x: h.x - h.r, y: h.y - h.r }, { x: h.x + h.r, y: h.y - h.r }); } }
    all.push(...(o.extra || []), { x: o.crank.x, y: o.crank.y + o.crank.r });
    const bx0 = Math.max(0, Math.min(...all.map(p => p.x))), bx1 = Math.min(o.w, Math.max(...all.map(p => p.x))), by0 = Math.max(0, Math.min(...all.map(p => p.y))), by1 = Math.min(o.h, Math.max(...all.map(p => p.y)));
    const tall = (o.fit ? 1.1 : 1.05) * (by1 - by0), k = Math.min((o.W - 2 * o.side) / (bx1 - bx0), o.HMAX / Math.min(o.h, tall)), HS = Math.floor(Math.min(o.fit ? Math.min(o.HMAX, tall * k) : o.HMAX, o.h * k) / 2) * 2, cw = o.W / k, ch = HS / k;
    return { k, HS, by0, view: { x: cw < o.w ? clamp((bx0 + bx1) / 2 - cw / 2, 0, o.w - cw) : (o.w - cw) / 2, y: ch < o.h ? clamp((by0 + by1) / 2 - ch / 2, 0, o.h - ch) : (o.h - ch) / 2, w: cw, h: ch } };
  }
  return { scene, frame, stops, tip, gain, rg, glue, NAME, ORDER, AT, STOP, UI };
});
