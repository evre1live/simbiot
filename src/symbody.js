// The symbiote's body from Tripo: one rigged gel creature that grows with evolution and mutates. A borrowed trait either
// reshapes its own skeleton (longer legs, neck, tail) or hangs a piece of the donor animal on it — wings, flippers, a tail fin,
// horns, a trunk, a shell — cut from that animal's own Tripo model (tools/parts.mjs). Borrowed coats change the gel itself.
import * as THREE from 'three';
import { tripo, parts, RigCreature, coatMaterial } from './tripo.js';
import { clamp, clamp01, lerp } from './noise.js';

const PI2 = Math.PI * 2, _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
export const symReady = () => !!tripo.symbiote;

// Where each borrowed part sits: socket on the symbiote's body (found by tools/parts.mjs), offset from it and size, all in
// body lengths; rx — tilt in degrees (nose down is positive). Parts with `wing` or `fin` are hung on a pivot and move.
const PART = {
  head_hare: { at: 'crown', off: [0, -0.035, -0.02], s: 0.95, rx: -10 },
  head_deer: { at: 'crown', off: [0, -0.035, -0.02], s: 0.7 },
  head_rhino: { at: 'brow', off: [0, -0.055, -0.085], s: 1.5 },
  head_trike: { at: 'crown', off: [0, -0.1, -0.07], s: 1.3 },
  head_lion: { at: 'neck', off: [0, -0.07, 0.05], s: 0.9 },
  jaws_croc: { at: 'snout', off: [0, -0.03, -0.11], s: 1.0 },
  jaws_elephant: { at: 'snout', off: [0, -0.035, -0.04], s: 0.8 },
  back_turtle: { at: 'back', off: [0, -0.1, 0.05], s: 0.72 },
  back_dolphin: { at: 'back', off: [0, -0.02, -0.02], s: 1.35 },
  back_camel: { at: 'back', off: [0, -0.04, 0.05], s: 0.85 },
  tail_fox: { at: 'tailRoot', bone: 'rump', off: [0, 0.01, 0.03], s: 0.8 },
  tail_shark: { at: 'tailTip', off: [0, 0.01, 0.07], s: 1.1 },
  tail_orca: { at: 'tailTip', off: [0, 0.005, 0.06], s: 1.0 },
  tail_mosa: { at: 'tailTip', off: [0, 0.01, 0.1], s: 1.25 },
  wings_macaw: { wing: 1, at: 'withers', off: [0.05, -0.035, -0.01], s: 1.0 },
  wings_eagle: { wing: 1, at: 'withers', off: [0.05, -0.035, -0.01], s: 1.0 },
  wings_ptera: { wing: 1, at: 'withers', off: [0.05, -0.035, -0.01], s: 1.15 },
  fins_penguin: { fin: 1, at: 'shoulder', off: [-0.01, 0.03, 0], s: 0.5 },
  fins_plesio: { fin: 1, at: 'shoulder', atRear: 'hip', off: [0.0, -0.03, 0], s: 1.6 },
};
// a bite is its teeth: a row of fangs along the symbiote's own mouth (made here, not cut from the donor).
// big — a tyrannosaur's: longer, thicker, in both jaws
const fangGeo = {};
function fangs(big) {
  if (fangGeo[big]) return fangGeo[big]; const P = [], N = [], C = [], I = [];
  const cone = (x, y, z, len, r) => { const b = P.length / 3, n = 5; for (let k = 0; k < n; k++) { const a = k / n * PI2; P.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r); N.push(Math.cos(a), 0.2 * Math.sign(len), Math.sin(a)); C.push(0.9, 0.88, 0.8); } P.push(x, y - len, z); N.push(0, -Math.sign(len), 0); C.push(1, 1, 0.95); for (let k = 0; k < n; k++) I.push(b + k, b + n, b + (k + 1) % n); };
  const n = big ? 8 : 6, L = big ? 0.045 : 0.03, r = big ? 0.0085 : 0.0055;
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) { const t = k / (n - 1), x = s * (0.04 - t * 0.027), z = -0.075 + t * 0.07; cone(x, 0.004 * t, z, L - (k % 2) * L * 0.3, r); if (big) cone(x * 0.9, -0.03 + 0.004 * t, z - 0.004, -(L * 0.6 - (k % 2) * L * 0.2), r * 0.85); }
  const g = fangGeo[big] = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  return g;
}
const TINT = [0.03, 0.09, 0.1]; // borrowed pieces are steeped a little in the symbiote's own dark gel

export class SymBody extends RigCreature {
  constructor(level, A) {
    super({ id: 'symbiote', grazeAng: 0.3 });
    const T = this.spec, R0 = T.rig, B = this.bones; this.level = level; this.A = A;
    // own copy of what the traits change, own gel material
    const R = this.R = { ...R0, legs: R0.legs.map((g) => ({ ...g })), hop: A.legs === 'frog' };
    this.material = coatMaterial(3); this.skin.material = this.material; this.fx = this.material.userData.fx; this.fx.x = 1;
    this.partMat = coatMaterial(0); this.partMat.side = THREE.DoubleSide; this.partMat.userData.tint.set(TINT[0], TINT[1], TINT[2], 0.28);
    this.mesh.updateMatrixWorld(true);
    const rest = B.map((b) => b.matrixWorld.clone()), yOf = (i) => _p.setFromMatrixPosition(B[i].matrixWorld).y, low = (g) => { let y = 1e9; B[g.a].traverse((o) => { if (o.isBone) y = Math.min(y, _p.setFromMatrixPosition(o.matrixWorld).y); }); return y; };
    const feet0 = R.legs.map(low), stretch = (i, f, self) => B[i].traverse((o) => { if (o.isBone && (self || o !== B[i])) o.position.multiplyScalar(f); });
    // ---- the skeleton itself
    let lenK = 1; this.pitch0 = 0;
    const legF = A.legs === 'wolf' ? [1.45, 1.45] : A.legs === 'raptor' ? [1.0, 1.4] : A.legs === 'frog' ? [0.9, 1.25] : null; // front, hind
    if (legF) for (const g of R.legs) { const f = legF[g.front ? 0 : 1]; stretch(g.a, f); g.len *= f; if (A.legs !== 'wolf' && !g.front) B[g.a].scale.multiplyScalar(A.legs === 'frog' ? 1.3 : 1.15); }
    if (A.back === 'brachio') { for (const i of R.neck) stretch(i, 2.4, i !== R.neck[0]); this.neckUp = 0.5; } else this.neckUp = 0;
    const tailF = A.tail === 'lizard' ? 2.3 : A.tail === 'mosa' ? 1.7 : A.tail === 'shark' || A.tail === 'orca' ? 1.2 : 1;
    if (tailF !== 1 && R.tail.length) { stretch(R.tail[0], tailF); lenK += (tailF - 1) * 0.3; }
    if (A.tail === 'fox' && R.tail.length) B[R.tail[0]].scale.multiplyScalar(0.45); // its own tail shrinks into the fox's brush
    if (A.jaws === 'trex' && R.head >= 0) B[R.head].scale.multiplyScalar(1.28); // a heavier head for a tyrannosaur's bite
    this.mesh.updateMatrixWorld(true);
    // stand on the new legs: lift the body by what the legs gained, tip it if front and hind gained differently
    if (legF) { let dF = 0, dH = 0, nF = 0, nH = 0, zF = 0, zH = 0; R.legs.forEach((g, i) => { const d = feet0[i] - low(g); if (g.front) { dF += d; nF++; zF += g.z; } else { dH += d; nH++; zH += g.z; } }); dF /= nF || 1; dH /= nH || 1; this.lift = (dF + dH) / 2; this.pitch0 = nF && nH ? Math.atan2(dH - dF, Math.max(0.05, (zF / nF - zH / nH) * R.k)) : 0; R.legLen = Math.min(...R.legs.map((g) => g.len)); } else this.lift = 0;
    this.fit.position.y += this.lift;
    // ---- borrowed parts
    this.wings = []; this.fins = []; this.fly = 0; this.wph = Math.random() * 6; this.beat = 0;
    const S = R0.raw.sockets || {}, add = (name) => {
      const def = PART[name], subs = parts[name]; if (!def || !subs) return;
      for (const sub of subs) {
        if (!sub.geo) continue; const sd = sub.side || 0, key = def.atRear && sub.front === false ? def.atRear : def.at, sock = S[key + (sd > 0 ? 'L' : sd < 0 ? 'R' : '')] || S[key]; if (!sock) continue;
        const mesh = new THREE.Mesh(sub.geo, this.partMat); mesh.castShadow = true; mesh.frustumCulled = false;
        const pos = new THREE.Vector3(sock.p[0] + (sd || 1) * def.off[0], sock.p[1] + def.off[1], sock.p[2] + def.off[2]);
        const bone = def.bone && S[def.bone] ? S[def.bone].bone : sock.bone, inv = rest[bone].clone().invert();
        if (def.wing || def.fin) {
          // a pivot at the root of the wing or flipper, fixed to the body; the piece itself turns about it
          const piv = new THREE.Group(); piv.matrixAutoUpdate = false; piv.matrix.copy(inv).multiply(_m.makeTranslation(pos.x, pos.y, pos.z)); B[bone].add(piv);
          mesh.scale.setScalar(def.s); piv.add(mesh); (def.wing ? this.wings : this.fins).push({ mesh, side: sd, front: sub.front !== false, name });
        } else {
          mesh.matrixAutoUpdate = false; mesh.matrix.copy(inv).multiply(_m.compose(pos, _q.setFromEuler(_e.set((def.rx || 0) * Math.PI / 180, 0, 0)), _s.setScalar(def.s))); B[bone].add(mesh);
        }
      }
    };
    for (const slot of ['head', 'jaws', 'back', 'tail', 'wings', 'fins']) if (A[slot]) add(slot + '_' + A[slot]);
    if ((A.jaws === 'piranha' || A.jaws === 'trex') && S.snout) { const fm = new THREE.Mesh(fangs(A.jaws === 'trex' ? 1 : 0), this.fangMat = coatMaterial(0)); this.fangMat.side = THREE.DoubleSide; fm.matrixAutoUpdate = false; fm.frustumCulled = false; fm.matrix.copy(rest[S.snout.bone].clone().invert()).multiply(_m.makeTranslation(0, S.snout.p[1] - 0.03, S.snout.p[2] - 0.005)); B[S.snout.bone].add(fm); }
    // ---- borrowed coat: the gel takes the colour and the grain of the animal's fur, a jaguar's rosettes glow on it
    const tn = this.material.userData.tint, sk = this.material.userData.skin;
    if (A.skin === 'lemming') { tn.set(0.3, 0.17, 0.08, 0.42); sk.set(2, 1, 0, 0); } else if (A.skin === 'polarbear') { tn.set(0.72, 0.8, 0.82, 0.6); sk.set(2, 1, 0, 0); }
    else if (A.skin === 'mammoth') { tn.set(0.16, 0.06, 0.035, 0.55); sk.set(3, 1, 0, 0); } else if (A.skin === 'jaguar') { tn.set(0.5, 0.3, 0.06, 0.16); sk.set(1, 1, 0, 0); }
    // ---- size for the game: nose to tail in body lengths (the player scales the whole by its evolution level)
    this.shH = (R0.raw.shH || 0.45) + this.lift; this.meta = { kind: 'tripo', len: R.L * lenK, h: R.H + this.lift + (A.back === 'brachio' ? 0.25 : 0), w: R.W, zc: 0, minY: 0 };
    this.voice = level >= 9 ? 'bigroar' : level >= 6 ? 'roar' : level >= 3 ? 'growl' : 'squeak';
    this.flapHz = (A.wings === 'macaw' ? 4 : A.wings === 'eagle' ? 2.8 : 1.8) / Math.max(1, Math.pow(0.38 * Math.pow(1.36, level - 1), 0.35));
  }
  update(dt, m) {
    const R = this.R, kd = Math.min(1, dt * 4), fl = m.mode === 'fly';
    this.fly += ((fl ? 1 : 0) - this.fly) * kd;
    super.update(dt, m);
    const f = this.fly, sw = this.sw, I = this.inner;
    I.rotation.x += this.pitch0 * (1 - Math.max(f, sw)) - f * clamp(m.climb || 0, -1, 1) * 0.3;
    I.rotation.z += -this.bank * f * 0.35;
    // a long neck is carried high
    if (this.neckUp && R.neck.length) { const up = this.neckUp * (1 - sw * 0.6); this.bones[R.neck[0]].quaternion.multiply(_q.setFromAxisAngle(R.ax[R.neck[0]], -up)); if (R.head >= 0) this.bones[R.head].quaternion.multiply(_q.setFromAxisAngle(R.ax[R.head], up * 0.9)); }
    // wings: beat in the air, the tip trailing; swept back along the body and let down on the ground
    if (this.wings.length) {
      const eff = clamp01(0.35 + (m.climb || 0) * 0.9 + (m.speed < 4 ? 0.5 : 0)) * f; this.beat += (eff - this.beat) * Math.min(1, dt * 3);
      this.wph += dt * lerp(0.6, this.flapHz, this.beat) * PI2 * (f > 0.2 ? 1 : 0);
      const A2 = 0.6 * (0.2 + 0.8 * this.beat), fold = 1 - f, roll = f * (Math.sin(this.wph) * A2 + 0.06) - fold * 0.45, sweep = fold * 1.2;
      for (const w of this.wings) w.mesh.rotation.set(0, w.side * sweep, w.side * roll);
    }
    // flippers: row under water (the rear pair half a beat behind), lie back along the flanks on land
    if (this.fins.length) { const ph = this.ph * PI2; for (const w of this.fins) { const pen = w.name === 'fins_penguin', land = 1 - sw; w.mesh.rotation.set(0, w.side * land * (pen ? 0 : 0.6), w.side * (sw * (Math.sin(ph + (w.front ? 0 : 2)) * 0.5 + (pen ? 0.5 : 0)) - land * (pen ? 0 : 0.45))); } }
    this.partMat.userData.fx.copy(this.fx);
  }
  isolate() {}
  dispose() { this.skin.skeleton.dispose(); this.material.dispose(); this.partMat.dispose(); if (this.fangMat) this.fangMat.dispose(); }
}
