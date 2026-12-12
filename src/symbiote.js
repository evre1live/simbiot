// The symbiote's own body: one creature that grows with evolution and carries the traits of absorbed species.
import { BY_ID } from './species.js';

export const SLOTS = ['legs', 'tail', 'head', 'jaws', 'back', 'wings', 'fins', 'skin'];
export const SLOT_NAMES = { legs: 'Ноги', tail: 'Хвост', head: 'Голова', jaws: 'Пасть', back: 'Спина', wings: 'Крылья', fins: 'Ласты', skin: 'Покров' };
export const sizeOf = (level) => 0.38 * Math.pow(1.36, level - 1); // body length in metres

const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const DARK = [0.075, 0.095, 0.14], DARK_B = [0.11, 0.2, 0.23], GLOW = [0.08, 0.5, 0.48];

// Builds a species-like description (unit model about one metre long; the mesh is scaled by size).
export function symbioteSpecies(level, A) {
  const k = sizeOf(level), heavy = level >= 9 ? 1.5 : level >= 6 ? 1.22 : 1;
  let hipH = 0.15, shH = 0.16; // without borrowed legs the body rides low on stubby pseudopods
  if (A.legs === 'wolf') { hipH = 0.38; shH = 0.4; } else if (A.legs === 'raptor') { hipH = 0.43; shH = 0.41; } else if (A.legs === 'frog') { hipH = 0.2; shH = 0.2; }
  const tint = A.skin === 'lemming' ? [[0.42, 0.3, 0.18], 0.2] : A.skin === 'jaguar' ? [[0.78, 0.52, 0.18], 0.2] : A.skin === 'polarbear' ? [[0.75, 0.86, 0.9], 0.34] : A.skin === 'mammoth' ? [[0.32, 0.2, 0.11], 0.3] : null;
  const cBack = tint ? mix(DARK, tint[0], tint[1]) : DARK, cBelly = tint ? mix(DARK_B, tint[0], tint[1] * 0.8) : DARK_B;
  const m = {
    L: 0.42, hipH, shH, hip: [0.085, 0.095, 0.085], chest: [0.095, 0.115, 0.105], res: 120, mouth: false,
    neck: A.back === 'brachio' ? { len: 0.62, ang: 55, r: [0.05, 0.055], r0: [0.085, 0.1, 0.1], r1: [0.045, 0.048], n: 4, curve: 0.06 } : { len: 0.1, ang: 28, r: [0.058, 0.062] },
    head: { len: 0.15, r: [0.088, 0.078, 0.07], ang: -6, snout: { len: 0.075, r: [0.05, 0.038, 0.036] }, eye: 0.02, eyeX: 0.78, eyeY: 0.42, eyeZ: 0.62, mass: 0.6, brow: 0, nostril: 0, eyes2: 1 },
    tail: { len: 0.3, r: 0.04, ang: 18, n: 3, tip: 0.18 },
    legF: { x: 0.07, r: 0.03 * heavy, paw: [0.05, 0.023 * heavy] }, legH: { x: 0.072, r: 0.034 * heavy, paw: [0.055, 0.023 * heavy] },
    nodes: A.back === 'turtle' ? 0 : 5, cBack, cBelly, cLeg: mix(cBack, [0.03, 0.04, 0.06], 0.5), cFin: mix(DARK, GLOW, 0.35),
    horns: [{ x: 0.048, y: 0.04, z: 0.01, d: [0.3, 0.5, -1], len: 0.17, r: 0.012, curve: [0, -0.3, -0.1], col: [0.05, 0.08, 0.11], mat: 0, glow: 0.011 }, { x: 0.03, y: 0.062, z: 0.03, d: [0.1, 0.7, -1], len: 0.12, r: 0.01, curve: [0, -0.25, -0.1], col: [0.05, 0.08, 0.11], mat: 0, glow: 0.009 }],
  };
  // legs
  if (A.legs === 'frog') { m.legF = { x: 0.07, r: 0.022 * heavy, type: 'sprawl', out: 0.09, paw: [0.05, 0.02] }; m.legH = { x: 0.07, r: 0.042 * heavy, type: 'sprawl', out: 0.15, knee: 1.0, paw: [0.09, 0.026] }; m.gait = 'hop'; }
  else if (A.legs === 'raptor') { m.legF.claws = 0.045; m.legH.claws = 0.06; m.legH.r = 0.04 * heavy; }
  else if (!A.legs) { m.legF = { x: 0.075, r: 0.03, type: 'sprawl', out: 0.07, paw: [0.045, 0.03] }; m.legH = { x: 0.075, r: 0.032, type: 'sprawl', out: 0.075, paw: [0.045, 0.03] }; }
  // tail
  if (A.tail === 'lizard') m.tail = { len: 0.7, r: 0.05, ang: 10, n: 4, tip: 0.08 };
  else if (A.tail === 'fox') m.tail = { len: 0.48, r: 0.035, ang: 22, n: 3, bush: 1.7, tip: 0.5 };
  else if (A.tail === 'shark') { m.tail = { len: 0.42, r: 0.05, ang: 4, n: 3, tip: 0.25, flat: 1.2 }; m.caudal = { type: 'v', up: 0.2, lo: 0.13, chord: 0.14, sweep: 0.7 }; }
  else if (A.tail === 'orca') { m.tail = { len: 0.4, r: 0.055, ang: 4, n: 3, tip: 0.25 }; m.caudal = { type: 'h', up: 0.2, lo: 0.2, chord: 0.15, sweep: 0.45 }; }
  else if (A.tail === 'mosa') { m.tail = { len: 0.75, r: 0.06, ang: 3, n: 4, tip: 0.15, flat: 1.5 }; m.caudal = { type: 'v', up: 0.12, lo: 0.2, chord: 0.26, sweep: 0.5 }; }
  // head
  if (A.head === 'hare') m.ears = { x: 0.03, y: 0.06, z: 0.02, len: 0.2, w: 0.045, out: 0.12, back: 0.25, colB: GLOW };
  else if (A.head === 'deer') m.antlers = { len: 0.26, spread: 0.14, r: 0.011 };
  else if (A.head === 'lion') m.mane = { r: 0.62, head: 0.8, z: -0.05, col: mix(cBack, [0.02, 0.03, 0.05], 0.5), fur: 4 };
  else if (A.head === 'rhino') m.horns.push({ x: 0, y: 0.035, z: 0.185, d: [0, 0.9, 0.35], len: 0.13, r: 0.022, curve: [0, 0.05, -0.25] });
  else if (A.head === 'trike') { m.frill = { r: 0.2, col: cBack, rim: GLOW }; m.horns.push({ x: 0.045, y: 0.06, z: 0.07, d: [0.12, 0.72, 0.68], len: 0.18, r: 0.016, curve: [0, 0.1, 0.2] }, { x: 0, y: 0.04, z: 0.19, d: [0, 0.9, 0.4], len: 0.06, r: 0.016 }); }
  // jaws
  if (A.jaws === 'piranha') { m.teeth = 6; m.teethLen = 0.6; }
  else if (A.jaws === 'croc') { m.head.snout = { len: 0.2, r: [0.036, 0.022, 0.022] }; m.teeth = 9; }
  else if (A.jaws === 'elephant') { m.head.snout = { len: 0.04, r: [0.045, 0.04, 0.036] }; m.trunk = { len: 0.34, r0: 0.036, r1: 0.014 }; m.tusks = { x: 0.04, y: -0.04, z: 0.14, len: 0.2, r: 0.012, out: 0.12, down: 0.35, up: 0.25, fwd: 0.8 }; }
  else if (A.jaws === 'trex') { m.head = Object.assign(m.head, { len: 0.17, r: [0.1, 0.105, 0.09], snout: { len: 0.15, r: [0.065, 0.06, 0.068] }, eye: 0.02 }); m.teeth = 10; m.teethLen = 0.45; }
  // back
  if (A.back === 'turtle') m.shell = { col: mix([0.2, 0.28, 0.2], cBack, 0.3) };
  else if (A.back === 'dolphin') m.dorsal = { h: 0.13, len: 0.16, sweep: 0.1 };
  else if (A.back === 'camel') m.back = [[0.25, 0.01, 0.095, 0.11, 0.1], [0.55, 0.035, 0.1, 0.2, 0.105], [0.8, 0, 0.095, 0.115, 0.105]];
  // wings
  const wc = (t, e) => (e ? mix(cBack, GLOW, 0.25 + t * 0.6) : mix(cBack, [0.02, 0.03, 0.05], 0.3));
  if (A.wings === 'macaw') m.wings = { span: 0.55, chord: [0.17, 0.22, 0.2, 0.16, 0.05], arm: 0.016, sweep: 0.15, col: wc };
  else if (A.wings === 'eagle') m.wings = { span: 0.85, chord: [0.22, 0.3, 0.3, 0.27, 0.1], arm: 0.02, sweep: 0.06, col: wc };
  else if (A.wings === 'ptera') m.wings = { span: 1.15, chord: [0.36, 0.3, 0.24, 0.16, 0.03], arm: 0.022, sweep: 0.1, mat: 3, col: wc };
  // fins
  if (A.fins === 'penguin') m.flippers = [{ x: 0.09, y: shH - 0.03, z: 0.14, len: 0.2, w: 0.07, down: 25, sweep: 0.6 }];
  else if (A.fins === 'plesio') m.flippers = [{ x: 0.09, y: shH - 0.05, z: 0.16, len: 0.34, w: 0.11, down: 20, sweep: 0.5 }, { x: 0.085, y: hipH - 0.05, z: -0.17, len: 0.28, w: 0.1, down: 20, sweep: 0.6 }];
  // skin
  const kd = Math.pow(k, 0.6);
  const skin = A.skin === 'lemming' ? { pat: 6, scale: 9, str: 0.3, col: [0.03, 0.04, 0.06], rough: 0.85, fur: [0.012, 420 * kd, 0.2] }
    : A.skin === 'jaguar' ? { pat: 1, scale: 11, str: 1, col: [0.05, 0.42, 0.4], rough: 0.4, rim: 0.2 }
    : A.skin === 'polarbear' ? { pat: 6, scale: 6, str: 0.25, col: [0.4, 0.5, 0.55], rough: 0.9, fur: [0.03, 300 * kd, 0.4] }
    : A.skin === 'mammoth' ? { pat: 6, scale: 4, str: 0.5, col: [0.03, 0.03, 0.05], rough: 0.92, fur: [0.075, 150 * kd, 0.8] }
    : { pat: 0, rough: 0.24, bump: 0.25, rim: 0.2 };
  if (!skin.fur && A.head === 'lion') { skin.fur = [0.012, 380 * kd, 0.3]; m.furK = 0; } // a mane on bare gel
  const flap = A.wings === 'macaw' ? 4 : A.wings === 'eagle' ? 2.8 : 1.8;
  return { id: 'symbiote', name: 'Симбиот', arche: 'quad', model: m, skin, flapHz: flap / Math.max(1, Math.pow(k, 0.35)), voice: level >= 9 ? 'bigroar' : level >= 6 ? 'roar' : level >= 3 ? 'growl' : 'squeak' };
}

export function calcStats(level, A, genome) {
  const mods = { run: 1, jump: 1, swim: 1, hp: 1, armor: 1, stamina: 1, stealth: 1, sense: 1, reach: 1, heal: 1, xp: 1, mane: 0, horn: 0, fly: null };
  for (const slot of SLOTS) {
    const id = A[slot]; if (!id || !BY_ID[id]) continue;
    const t = BY_ID[id].trait.mods;
    for (const key in t) { if (key === 'fly') mods.fly = t.fly; else if (key === 'mane' || key === 'horn') mods[key] = 1; else mods[key] *= t[key]; }
  }
  const run = Math.min(17, 5.6 + 1.05 * level) * mods.run, sw = (2.6 + 0.4 * level) * Math.min(mods.swim, 2.6);
  return { k: sizeOf(level), run, walk: run * 0.45, swim: sw, swimFast: sw * 1.7, fly: mods.fly ? mods.fly[0] + level * 0.3 : 0, flyFast: mods.fly ? mods.fly[1] + level * 0.4 : 0, canFly: !!mods.fly,
    canDive: genome.some((id) => BY_ID[id] && (BY_ID[id].env === 'water' || BY_ID[id].env === 'amph')), hp: Math.round((40 + 28 * level) * mods.hp), mods };
}
