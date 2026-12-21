// Film zbudowany z wymiarów: sylwetka z przykładu (geom.js) pedałuje w zadanych pozycjach; do testów silnika i strony.
const F = require('../js/geom.js'), M = require('../js/motion.js');
const POSE = { hoods: { torso: 42, dx: 0, dy: 0 }, tops: { torso: 48, dx: -115, dy: 5 }, drops: { torso: 30, dx: -25, dy: -130 }, clip: { torso: 22, dx: -170, dy: 30 } };
const SC = 0.5; // px na mm, jak w przykładzie
function rng(seed) { let s = seed >>> 0 || 1; const u = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; return { u, g: () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(6.283185307 * u()) }; }
// ręce: dłoń względem klamek (mm, do przodu i w górę), łokieć z długości ramienia i przedramienia; na lemondce łokieć na podłokietniku
function arms(P, pose, facing, kind) {
  const hw = { x: P.wrist.x + pose.dx * SC * facing, y: P.wrist.y - pose.dy * SC };
  if (kind === 'clip') { const a = 8 * Math.PI / 180; P.elbow = hw; P.wrist = { x: hw.x + 265 * SC * Math.cos(a) * facing, y: hw.y - 265 * SC * Math.sin(a) }; return; }
  const L1 = 300 * SC, L2 = 265 * SC, dx = (hw.x - P.shoulder.x) * facing, dy = P.shoulder.y - hw.y, d = Math.min(Math.hypot(dx, dy), L1 + L2 - 1);
  const base = Math.atan2(dy, dx), a = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
  P.wrist = hw; P.elbow = { x: P.shoulder.x + L1 * Math.cos(base - a) * facing, y: P.shoulder.y - L1 * Math.sin(base - a) };
}
function rider(deg, pose, facing, kind) {
  const P = F.demo({ crankDeg: deg, torso: pose.torso, facing, saddleH: 700 }).pts; arms(P, pose, facing, kind); return P;
}
function walker(t, facing, w) {
  const x = (0.1 + 0.035 * t) * w * (facing > 0 ? 1 : 1) , hip = { x, y: 420 }, f = (32 + 28 * Math.sin(6.283 * t)) * Math.PI / 180, sw = 0.25 * Math.sin(6.283 * t);
  const knee = { x: hip.x + 212 * Math.sin(sw + f / 2) * facing, y: hip.y + 212 * Math.cos(sw + f / 2) }, ankle = { x: knee.x + 215 * Math.sin(sw - f / 2) * facing, y: knee.y + 215 * Math.cos(sw - f / 2) };
  return { hip, knee, ankle, heel: { x: ankle.x - 20 * facing, y: ankle.y + 30 }, toe: { x: ankle.x + 70 * facing, y: ankle.y + 35 }, shoulder: { x: hip.x + 15 * facing, y: hip.y - 250 }, elbow: { x: hip.x + 20 * facing, y: hip.y - 110 }, wrist: { x: hip.x + 40 * facing, y: hip.y + 10 } };
}
// plan: [[rodzaj, sekundy, obr./min]]; rodzaje: none (pusto), walk (idzie), still (siedzi bez ruchu), move (zmiana chwytu w trakcie kręcenia), hoods / tops / drops / clip
function film(plan, o) {
  o = Object.assign({ fps: 15, noise: 2, swap: 0, facing: 1, seed: 1 }, o);
  const R = rng(o.seed), w = 1000, h = 880, frames = [], near = M.SIDE[o.facing > 0 ? 'r' : 'l'], far = M.SIDE[o.facing > 0 ? 'l' : 'r'];
  const kinds = plan.map(p => p[0]), poseOf = i => { for (let j = i; j >= 0; j--) if (POSE[kinds[j]]) return [POSE[kinds[j]], kinds[j]]; for (let j = i; j < kinds.length; j++) if (POSE[kinds[j]]) return [POSE[kinds[j]], kinds[j]]; return [POSE.hoods, 'hoods']; };
  let t = 0, phi = 175, stage = 0, left = plan[0][1];
  const dur = plan.reduce((s, p) => s + p[1], 0);
  for (let k = 0; k < Math.round(dur * o.fps); k++, t = k / o.fps) {
    while (t - (dur - plan.slice(stage).reduce((s, p) => s + p[1], 0)) >= plan[stage][1] && stage < plan.length - 1) stage++;
    const [kind, len, rpm] = plan[stage], t0 = dur - plan.slice(stage).reduce((s, p) => s + p[1], 0);
    if (kind === 'none') { frames.push({ t, lm: null }); continue; }
    let A, B;
    if (kind === 'walk') { A = walker(t, o.facing, w); B = walker(t + 0.5, o.facing, w); }
    else {
      let pose, pk;
      if (kind === 'move') { // ręce płynnie z poprzedniego chwytu do następnego
        const [a, ak] = poseOf(stage - 1), nx = plan.slice(stage + 1).find(p => POSE[p[0]]), b = nx ? POSE[nx[0]] : a, u = Math.min(1, (t - t0) / len);
        pose = { torso: a.torso + (b.torso - a.torso) * u, dx: a.dx + (b.dx - a.dx) * u, dy: a.dy + (b.dy - a.dy) * u }; pk = ak === 'clip' || (nx && nx[0] === 'clip') ? 'hoods' : ak;
      } else [pose, pk] = poseOf(stage);
      if (kind !== 'still') phi += (rpm || 80) * 6 / o.fps;
      A = rider(phi, pose, o.facing, pk === 'clip' && kind !== 'move' ? 'clip' : pk); B = rider(phi + 180, pose, o.facing, pk === 'clip' && kind !== 'move' ? 'clip' : pk);
    }
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0.9 })), sw = R.u() < o.swap;
    for (const id in near) { const a = (sw ? B : A)[id], b = (sw ? A : B)[id]; lm[near[id]] = { x: (a.x + R.g() * o.noise) / w, y: (a.y + R.g() * o.noise) / h, v: 0.95 }; lm[far[id]] = { x: (b.x + R.g() * o.noise * 1.5) / w, y: (b.y + R.g() * o.noise * 1.5) / h, v: 0.6 }; }
    frames.push({ t, lm });
  }
  return { frames, w, h, dur, fps: o.fps };
}
// prawda dla tej sylwetki: najmniejsze i największe zgięcie kolana w obrocie, najciaśniejsze biodro przy danym tułowiu
function truth(torso) {
  let mn = 999, mx = 0, hip = 999;
  for (let d = 0; d < 360; d += 0.5) { const P = F.demo({ crankDeg: d, torso: torso == null ? 40 : torso, saddleH: 700 }).pts, k = 180 - F.angle(P.hip, P.knee, P.ankle); mn = Math.min(mn, k); mx = Math.max(mx, k); hip = Math.min(hip, F.angle(P.shoulder, P.hip, P.knee)); }
  const P6 = F.demo({ crankDeg: 180, torso: torso == null ? 40 : torso, saddleH: 700 }).pts;
  return { kneeMin: mn, kneeMax: mx, hipMin: hip, knee6: 180 - F.angle(P6.hip, P6.knee, P6.ankle) }; // knee6: kolano przy korbie pionowo w dół (6:00)
}
const bike = () => { const P = F.demo({ saddleH: 700 }).pts, o = {}; for (const k of ['bb', 'pedal', 'saddleBack', 'saddleNose', 'stemBase', 'bar', 'rearAxle', 'frontAxle', 'tire']) o[k] = P[k]; return o; };
module.exports = { film, truth, bike, POSE, rider };
