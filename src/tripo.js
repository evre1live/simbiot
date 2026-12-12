// Animals modelled in Tripo. Four kinds of model, one interface (mesh, meta, fx, update(dt, motion), isolate(), dispose()):
//  clips — skeleton with baked clips (the «Охота» pipeline): walk, run, idle, look, eat;
//  rig   — Tripo skeleton only; tools/rigmap.mjs has worked out which bones are legs, neck, tail, trunk…, the game moves them from code;
//  fish  — no skeleton; the body wave and the flipper strokes are done in the vertex shader;
//  bird  — no skeleton either; the spread wings beat and fold in the vertex shader.
// Every model has its coat in vertex colours. A model that fails to load leaves its species on the code-built body.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { patchMaterial } from './atmos.js';
import { clamp, clamp01, lerp, sstep } from './noise.js';

const PI2 = Math.PI * 2;
// species id -> file and what the game needs to know about it. len — nose to tail in metres (by: 'y' — height instead).
const MODELS = {
  hare: { file: 'hare', kind: 'clips', lo: [-0.086, 0, -0.309], hi: [0.102, 0.543, 0.291], walk: 1.2, run: 12 },
  fox: { file: 'fox', kind: 'clips', lo: [-0.113, 0, -0.401], hi: [0.115, 0.607, 0.399], walk: 1.3, run: 11.5 },
  wolf: { file: 'wolf', kind: 'clips', lo: [-0.222, 0, -0.875], hi: [0.228, 1.118, 0.875], walk: 1.5, run: 14.5 },
  deer: { file: 'maral', kind: 'clips', lo: [-0.621, 0, -1.201], hi: [0.611, 2.604, 1.199], walk: 1.25, run: 12.5 },
  frog: { kind: 'rig', len: 0.24, sprawl: true, hop: true, flex: 0.22 }, lizard: { kind: 'rig', len: 0.5, sprawl: true }, lemming: { kind: 'rig', len: 0.24 },
  jaguar: { kind: 'rig', len: 1.8 }, turtle: { kind: 'rig', len: 1.0, sprawl: true, flex: 0.6 }, croc: { kind: 'rig', len: 4.6, sprawl: true },
  lion: { kind: 'rig', len: 2.4 }, camel: { kind: 'rig', len: 3.0 }, polarbear: { kind: 'rig', len: 2.6 }, rhino: { kind: 'rig', len: 3.6, flex: 0.7 },
  elephant: { kind: 'rig', len: 5.2, flex: 0.55, trunk: true, ears: true }, mammoth: { kind: 'rig', len: 5.6, flex: 0.55, trunk: true },
  trike: { kind: 'rig', len: 7.0, flex: 0.65 }, brachio: { kind: 'rig', len: 22, flex: 0.5 },
  penguin: { kind: 'rig', len: 1.1, by: 'y', waddle: true }, raptor: { kind: 'rig', len: 2.6 }, trex: { kind: 'rig', len: 10, flex: 0.8 },
  macaw: { kind: 'bird', len: 0.9 }, eagle: { kind: 'bird', len: 1.0 }, ptera: { kind: 'bird', len: 2.4 },
  piranha: { kind: 'fish', len: 0.38, fin: 0.1 }, dolphin: { kind: 'fish', len: 2.8, vert: 1, fin: 0.1 }, shark: { kind: 'fish', len: 5.6, fin: 0.06 }, orca: { kind: 'fish', len: 7.5, vert: 1, fin: 0.1 },
  plesio: { kind: 'fish', len: 11, wave: 0.35, fin: 0.42, pairs: 1 }, mosa: { kind: 'fish', len: 15, fin: 0.22, pairs: 1 },
  symbiote: { kind: 'rig', len: 1 }, // the player's own body, one body length long; src/symbody.js grows it and hangs the borrowed parts on it
};
export const tripo = {}; // ready models by species id
const pending = {}; // id -> promise while loading, 'failed' when the file is missing or broken
let off = new Set(); // models switched off (tests)
export const hasTripo = (id) => !!MODELS[id] && pending[id] !== 'failed' && !off.has(id);
export function disableTripo(ids) { off = new Set(ids); for (const id of ids) delete tripo[id]; }

// Coat: vertex colours with a fine ripple of tone, soft rim light, and the game's dissolve and hurt effects.
// kind 1 — fish (body wave, fin strokes), kind 2 — bird (wings turn about the shoulder), 0 — nothing moves in the shader.
const SIDE_GLSL = `
// turns everything beyond the body's side (a wing, a flipper) about its root: roll about the long axis, then sweep back
vec3 sideTurn(vec3 p, vec4 sd, float roll, float sweep, float tipRoll) {
  float d = abs(p.x) - sd.x; if (d <= 0.0) return p;
  float sx = sign(p.x), tip = clamp(d / sd.w, 0.0, 1.0), w = smoothstep(0.0, sd.w * 0.16, d);
  vec3 pv = vec3(sx * sd.x, sd.y, sd.z), v = p - pv;
  float a = (roll + tipRoll * tip * tip) * sx, ca = cos(a), sa = sin(a); v.xy = vec2(ca * v.x - sa * v.y, sa * v.x + ca * v.y);
  float b = sweep * sx, cb = cos(b), sb = sin(b); v.xz = vec2(cb * v.x + sb * v.z, -sb * v.x + cb * v.z);
  return mix(p, pv + v, w);
}
vec3 sideTurnN(vec3 n, vec3 p, vec4 sd, float roll, float sweep, float tipRoll) {
  float d = abs(p.x) - sd.x; if (d <= 0.0) return n;
  float sx = sign(p.x), tip = clamp(d / sd.w, 0.0, 1.0), w = smoothstep(0.0, sd.w * 0.16, d); vec3 v = n;
  float a = (roll + tipRoll * tip * tip) * sx, ca = cos(a), sa = sin(a); v.xy = vec2(ca * v.x - sa * v.y, sa * v.x + ca * v.y);
  float b = sweep * sx, cb = cos(b), sb = sin(b); v.xz = vec2(cb * v.x + sb * v.z, -sb * v.x + cb * v.z);
  return normalize(mix(n, v, w));
}
`;
export function coatMaterial(kind) {
  const fx = new THREE.Vector4(0, 0, 0, 0), bend = new THREE.Vector4(0, 0, 1, 0), side = new THREE.Vector4(1e3, 0, 0, 1), ang = new THREE.Vector4(0, 0, 0, 0), tint = new THREE.Vector4(0, 0, 0, 0), skin = new THREE.Vector4(0, 0, 0, 0);
  const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 1 ? 0.55 : kind === 3 ? 0.3 : 0.9, metalness: 0 }), {
    key: 'tripo' + kind, uniforms: { uFxA: { value: fx }, uBend: { value: bend }, uSide: { value: side }, uAng: { value: ang }, uTint: { value: tint }, uSkin: { value: skin } },
    vPars: 'varying vec3 vRest; uniform vec4 uBend; uniform vec4 uSide; uniform vec4 uAng;\n' + (kind ? SIDE_GLSL : ''),
    vNormal: kind === 2 ? 'objectNormal = sideTurnN(objectNormal, position, uSide, uAng.x, uAng.y, uAng.z);\n' : '',
    // fish: a wave that grows from the head (+z) to the tail; uBend = phase, amplitude, length, 1 for up-down flukes;
    //       uAng = stroke angle of the fins now (x — front pair, y — rear pair, w — where along the body the rear pair begins)
    vBegin: kind === 1 ? `vRest = position; transformed = sideTurn(position, uSide, position.z > uAng.w ? uAng.x : uAng.y, 0.0, 0.0);
float bt_ = clamp(0.5 - position.z / uBend.z, 0.0, 1.0), bo_ = sin(uBend.x - bt_ * 5.0) * uBend.y * (bt_ * bt_ * 0.9 + bt_ * 0.1);
if (uBend.w > 0.5) transformed.y += bo_; else transformed.x += bo_;\n`
      : kind === 2 ? 'vRest = position; transformed = sideTurn(position, uSide, uAng.x, uAng.y, uAng.z);\n' : 'vRest = position;\n',
    fPars: 'varying vec3 vRest; uniform vec4 uFxA; uniform vec4 uTint; uniform vec4 uSkin;\n',
    fMap: '#include <map_fragment>\ndiffuseColor.rgb *= 0.9 + 0.2 * texture2D(uNoiseTex, vRest.zy * 5.0 + vRest.x * 3.0).g;\n',
    // (this runs after the painted colours are in diffuseColor and before the lighting)
    // kind 3: what glows on the gel is read off the painted colours (turquoise veins, pale eyes) before a borrowed coat tints them;
    // uSkin = coat (1 rosettes, 2 short fur, 3 long fur), strength
    fEmissive: `float rim_ = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
totalEmissiveRadiance += vec3(1.0, 0.08, 0.04) * uFxA.z * 0.45;
` + (kind === 3 ? `vec3 raw_ = diffuseColor.rgb; float vein_ = smoothstep(0.1, 0.35, raw_.g + raw_.b - 2.2 * raw_.r), eye_ = smoothstep(0.4, 0.7, min(raw_.r, min(raw_.g, raw_.b))), fur_ = 0.5, ros_ = 0.0;
if (uSkin.x > 0.5 && uSkin.x < 1.5) { float c_ = texture2D(uNoiseTex, vRest.zy * 7.3 + vRest.x * 4.1).r; ros_ = smoothstep(0.585, 0.615, c_) * (1.0 - smoothstep(0.65, 0.68, c_)) * uSkin.y; }
if (uSkin.x > 1.5) fur_ = texture2D(uNoiseTex, vec2(vRest.z * (uSkin.x > 2.5 ? 2.0 : 9.0) + vRest.x * 5.0, vRest.y * (uSkin.x > 2.5 ? 26.0 : 30.0))).r;
float coat_ = uTint.a * (1.0 - vein_ * 0.6) * (1.0 - eye_);
diffuseColor.rgb = mix(diffuseColor.rgb, uTint.rgb * (0.7 + 0.6 * fur_), coat_); roughnessFactor = mix(roughnessFactor, 0.92, clamp(coat_ * 1.6, 0.0, 1.0) * step(1.5, uSkin.x));
totalEmissiveRadiance += (raw_ * vein_ * 1.6 + vec3(0.8, 0.95, 1.0) * eye_ * 1.2 + vec3(1.0, 0.62, 0.12) * ros_ * 0.7) * uFxA.x + vec3(0.1, 0.75, 0.7) * rim_ * 0.12 * uFxA.x;
` : 'diffuseColor.rgb = mix(diffuseColor.rgb, uTint.rgb, uTint.a);\n') + `
if (uFxA.y > 0.0) { float dn_ = texture2D(uNoiseTex, vRest.zy * 1.3 + vRest.x * 0.7).b * 0.98 + 0.01; if (dn_ < uFxA.y) discard; totalEmissiveRadiance += vec3(0.1, 0.9, 0.8) * 5.0 * smoothstep(uFxA.y + 0.1, uFxA.y, dn_); }
`,
    fLight: 'outgoingLight += diffuseColor.rgb * (uSunColor * 0.7 + uSkyZenith * 0.5) * rim_ * 0.4;\n',
  });
  mat.userData.fx = fx; mat.userData.bend = bend; mat.userData.side = side; mat.userData.ang = ang; mat.userData.tint = tint; mat.userData.skin = skin;
  return mat;
}

// ---------- a Tripo skeleton with its roles (from tools/rigmap.mjs) made ready for the game ----------
function readRig(scene, skin, m, rig) {
  scene.updateMatrixWorld(true);
  const bones = skin.skeleton.bones, [W, H, L] = rig.size, k = m.len / (m.by === 'y' ? H : L), yaw = rig.yaw, cy = Math.cos(yaw), sy = Math.sin(yaw);
  // the animal's side, up and forward axes in every bone's own frame (the model can be turned any way, and so can its bones)
  const q0 = bones.map((b) => b.quaternion.clone()), ax = [], ay = [], az = [], inv = new THREE.Quaternion();
  const X = new THREE.Vector3(cy, 0, -sy), Z = new THREE.Vector3(sy, 0, cy);
  for (let i = 0; i < bones.length; i++) { bones[i].getWorldQuaternion(inv).invert(); ax.push(X.clone().applyQuaternion(inv)); ay.push(new THREE.Vector3(0, 1, 0).applyQuaternion(inv)); az.push(Z.clone().applyQuaternion(inv)); }
  const legs = rig.legs.map((g) => ({ ...g, len: g.len * k }));
  return { yaw, k, c0: new THREE.Vector3().fromArray(rig.c0), L: L * k, W: W * k, H: H * k, legs, biped: !!rig.biped, head: rig.head, neck: rig.neck, tail: rig.tail, trunk: m.trunk ? rig.trunk : [], ears: m.ears ? rig.ears : [], arms: rig.arms || [],
    q0, ax, ay, az, legLen: legs.length ? Math.min(...legs.map((g) => g.len)) : 0.3 * H * k, flex: m.flex || 1, sprawl: !!m.sprawl, hop: !!m.hop, waddle: !!m.waddle, raw: rig };
}

async function loadOne(id, loader) {
  const m = MODELS[id], file = m.file || id;
  // the artifact host serves text types only, so each GLB travels as base64 inside a small JSON file, with its role sheet beside it
  const r = await fetch('models/' + file + '.json'); if (!r.ok) throw new Error('no file');
  const pack = await r.json(), bin = atob(pack.glb), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const g = await loader.parseAsync(buf.buffer, ''); let skin = null, mesh = null;
  g.scene.traverse((o) => { if (o.isSkinnedMesh) skin = o; else if (o.isMesh) mesh = o; });
  if (m.kind === 'clips') {
    if (!skin || !g.animations.some((c) => c.name === 'walk')) throw new Error('unexpected model');
    return { kind: 'clips', scene: g.scene, clips: g.animations, mat: coatMaterial(0), walk: m.walk, run: m.run, meta: { kind: 'tripo', len: m.hi[2] - m.lo[2], h: m.hi[1], w: m.hi[0] - m.lo[0], zc: (m.hi[2] + m.lo[2]) / 2, minY: 0 } };
  }
  if (m.kind === 'rig') {
    if (!skin || !pack.rig || !pack.rig.legs) throw new Error('no skeleton sheet');
    // skin that Tripo hung on the wrong leg, found by the role sheet: rebind those points
    const fx = pack.rig.fix, G = skin.geometry;
    if (fx && G.attributes.position.count === pack.rig.verts) { const si = G.attributes.skinIndex, sw = G.attributes.skinWeight; for (let i = 0; i < fx.length; i += 9) { si.setXYZW(fx[i], fx[i + 1], fx[i + 2], fx[i + 3], fx[i + 4]); sw.setXYZW(fx[i], fx[i + 5] / 255, fx[i + 6] / 255, fx[i + 7] / 255, fx[i + 8] / 255); } si.needsUpdate = true; sw.needsUpdate = true; }
    const rig = readRig(g.scene, skin, m, pack.rig);
    return { kind: 'rig', scene: g.scene, mat: coatMaterial(0), rig, meta: { kind: 'tripo', len: rig.L, h: rig.H, w: rig.W, zc: 0, minY: 0 } };
  }
  // no skeleton: plain geometry already turned to the game frame by tools/prep.mjs (nose to +z, ground at y = 0)
  const src = skin || mesh, sg = src.geometry, cnt = sg.attributes.position.count, pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3), v = new THREE.Vector3(); src.updateMatrixWorld(true);
  const nm = new THREE.Matrix3().getNormalMatrix(src.matrixWorld), box = new THREE.Box3();
  for (let i = 0; i < cnt; i++) { v.fromBufferAttribute(sg.attributes.position, i).applyMatrix4(src.matrixWorld); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; box.expandByPoint(v); v.fromBufferAttribute(sg.attributes.normal, i).applyMatrix3(nm).normalize(); nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z; }
  // a fish is centred on its own height (it hangs in the water), a bird stands on the ground
  const sea = m.kind === 'fish', k = m.len / (box.max.z - box.min.z), cyy = sea ? (box.max.y + box.min.y) / 2 : box.min.y, czz = (box.max.z + box.min.z) / 2;
  for (let i = 0; i < cnt; i++) { pos[i * 3] *= k; pos[i * 3 + 1] = (pos[i * 3 + 1] - cyy) * k; pos[i * 3 + 2] = (pos[i * 3 + 2] - czz) * k; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', sg.attributes.color); geo.setIndex(sg.index); geo.computeBoundingSphere(); geo.boundingSphere.radius *= 1.6;
  const h = (box.max.y - box.min.y) * k, w = (box.max.x - box.min.x) * k, s = (pack.rig && pack.rig.side) || { x0: w, y: 0, z: 0, len: 1 };
  // where the wings or flippers start (found by the converter), in the scaled model
  const side = new THREE.Vector4(s.x0 * k, (s.y - cyy) * k, (s.z - czz) * k, Math.max(0.01, s.len * k));
  return { kind: m.kind, geo, side, m, meta: { kind: 'tripo', len: m.len, h: sea ? h / 2 : h, w, zc: 0, minY: sea ? -h / 2 : 0 } };
}

let loader = null;
// Starts loading a model if needed; true once it is ready.
export function ensureTripo(id) {
  if (tripo[id]) return true; if (!hasTripo(id) || pending[id]) return false;
  if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  pending[id] = loadOne(id, loader).then((T) => { tripo[id] = T; delete pending[id]; }, (e) => { pending[id] = 'failed'; console.warn('Tripo model not loaded: ' + id + ' (' + (e && e.message) + ')'); });
  return false;
}
export async function loadTripo(ids, progress) {
  let done = 0; await Promise.all(ids.filter((id) => MODELS[id] && !off.has(id)).map(async (id) => { ensureTripo(id); const p = pending[id]; if (p && p.then) await p; if (progress) progress(++done / ids.length); }));
}
export const tripoIds = () => Object.keys(MODELS).filter((id) => id !== 'symbiote');
// The parts the symbiote borrows from the animals (cut out of their models by tools/parts.mjs): name -> [{ geo, anchor, side, front, r }]
export const parts = {}; let partsP = null;
export function loadParts() {
  return (partsP ||= (async () => {
    if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
    const r = await fetch('models/parts.json'); if (!r.ok) throw new Error('no parts'); const pack = await r.json(), bin = atob(pack.glb), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const g = await loader.parseAsync(buf.buffer, ''), byName = {}; g.scene.updateMatrixWorld(true); g.scene.traverse((o) => { if (o.isMesh) { const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); byName[o.name] = geo; } });
    for (const name in pack.parts) parts[name] = pack.parts[name].map((s) => ({ ...s, geo: byName[s.mesh.replace(/:/g, '')] || byName[s.mesh] }));
    return parts;
  })().catch((e) => { console.warn('Parts not loaded (' + (e && e.message) + ')'); return parts; }));
}
export function makeTripo(sp) { const T = tripo[sp.id]; return T.kind === 'clips' ? new TripoCreature(sp) : T.kind === 'rig' ? new RigCreature(sp) : T.kind === 'bird' ? new BirdCreature(sp) : new FishCreature(sp); }

// ---------- baked clips ----------
export class TripoCreature {
  constructor(sp) {
    const T = tripo[sp.id]; this.sp = sp; this.spec = T; this.meta = T.meta; this.shell = 0;
    this.root = cloneRig(T.scene); this.mesh = new THREE.Group(); this.mesh.add(this.root); this.skin = null;
    this.root.traverse((o) => { if (o.isSkinnedMesh) { o.material = T.mat; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; this.skin = o; } });
    this.material = T.mat; this.fx = T.mat.userData.fx;
    this.mixer = new THREE.AnimationMixer(this.root); this.act = {}; this.w = {};
    for (const c of T.clips) { if (c.name === 'death') continue; const a = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); a.time = Math.random() * c.duration; this.act[c.name] = a; this.w[c.name] = 0; }
    this.w.idle = 1; this.act.idle.setEffectiveWeight(1); this.t = Math.random() * 14; this.flap = 0;
  }
  update(dt, m) {
    const T = this.spec, A = this.act; let name = 'idle'; this.t += dt;
    if (m.speed > 0.08) name = m.speed > T.walk * 2.4 ? 'run' : 'walk';
    else if ((m.graze || 0) > 0.5 && A.eat) name = 'eat';
    else if (A.look && this.t % 14 > 10.6) name = 'look';
    const k = Math.min(1, dt * (name === 'run' ? 7 : 3.5)); let sum = 0;
    for (const n in A) { let w = this.w[n] + ((n === name ? 1 : 0) - this.w[n]) * k; if (w < 0.004 && n !== name) w = 0; this.w[n] = w; sum += w; }
    for (const n in A) A[n].setEffectiveWeight(this.w[n] / (sum || 1));
    A.walk.timeScale = clamp(m.speed / T.walk, 0.5, 2.4); if (A.run) A.run.timeScale = clamp(m.speed / (T.run * 0.9), 0.5, 1.35);
    this.mixer.update(dt);
    this.skin.castShadow = this.mesh.castShadow !== false;
  }
  // An animal that is being absorbed gets a material of its own, so the dissolve does not touch its herd.
  isolate() { if (this.material === this.spec.mat) { this.material = coatMaterial(0); this.skin.material = this.material; this.fx = this.material.userData.fx; } }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root); this.skin.skeleton.dispose(); if (this.material !== this.spec.mat) this.material.dispose(); }
}

// ---------- Tripo skeleton moved from code ----------
const _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
export class RigCreature {
  constructor(sp) {
    const T = tripo[sp.id], R = T.rig; this.sp = sp; this.spec = T; this.meta = T.meta; this.shell = 0; this.R = R;
    // mesh > inner (bob, lean) > fit (turns the model to face +z, puts its feet on the ground, sets its size) > the Tripo scene
    this.mesh = new THREE.Group(); this.inner = new THREE.Group(); this.fit = new THREE.Group(); this.mesh.add(this.inner); this.inner.add(this.fit);
    this.root = cloneRig(T.scene); this.fit.add(this.root); this.fit.rotation.y = R.yaw; this.fit.scale.setScalar(R.k);
    this.fit.position.copy(R.c0).applyAxisAngle(_Y, R.yaw).multiplyScalar(-R.k);
    this.skin = null; this.root.traverse((o) => { if (o.isSkinnedMesh) { o.material = T.mat; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; this.skin = o; } });
    this.bones = this.skin.skeleton.bones; this.material = T.mat; this.fx = T.mat.userData.fx;
    this.t = Math.random() * 20; this.seed = Math.random() * 9; this.ph = Math.random(); this.amp = 0; this.gz = 0; this.sw = 0; this.bank = 0; this.act = 0; this.flap = 0;
  }
  // turn bone i from its rest pose about the animal's side (x), up (y) and forward (z) axes
  rot(i, rx, ry, rz) {
    const R = this.R, b = this.bones[i]; b.quaternion.copy(R.q0[i]);
    if (rx) b.quaternion.multiply(_q.setFromAxisAngle(R.ax[i], rx)); if (ry) b.quaternion.multiply(_q.setFromAxisAngle(R.ay[i], ry)); if (rz) b.quaternion.multiply(_q.setFromAxisAngle(R.az[i], rz));
  }
  update(dt, m) {
    const R = this.R, sp = this.sp; this.t += dt; const t = this.t, run = clamp01(m.run || 0), kd = Math.min(1, dt * 4);
    this.amp += ((m.speed > 0.05 ? 1 : 0) - this.amp) * Math.min(1, dt * 8); this.gz += ((m.graze || 0) - this.gz) * Math.min(1, dt * 2);
    this.sw += ((m.mode === 'swim' ? 1 : 0) - this.sw) * kd; this.bank += (clamp(m.turn || 0, -2, 2) - this.bank) * kd; this.act += ((m.attack || 0) - this.act) * Math.min(1, dt * 12);
    const sw = this.sw, fl = this.fly || 0, ampA = lerp(0.3, 0.6, run) * this.amp * R.flex * (1 - fl * 0.85);
    this.ph += dt * (1 - fl * 0.8) * (R.hop ? Math.min(m.speed / (1.6 * R.L), 3) + sw * 0.6 : Math.min(m.speed / Math.max(0.05, 3.4 * R.legLen * lerp(0.3, 0.6, run)) + sw * 0.4, 4.2));
    const gal = R.hop ? 1 : R.biped ? 0 : sstep(0.55, 0.9, run), trot = R.hop || R.biped ? 0 : sstep(0.2, 0.5, run) * (1 - gal);
    for (const g of R.legs) {
      const Lf = g.side > 0, o = R.biped ? (Lf ? 0 : 0.5) : (g.front ? (Lf ? 0 : 0.5) : (Lf ? 0.75 : 0.25)) * (1 - trot - gal) + (g.front ? (Lf ? 0 : 0.5) : (Lf ? 0.5 : 0)) * trot + (g.front ? (Lf ? 0 : 0.1) : (Lf ? 0.5 : 0.6)) * gal;
      const a = (this.ph + o) * PI2, s = Math.sin(a) * Math.min(1.6, R.legLen / g.len), lift = Math.max(0, -Math.cos(a));
      if (R.sprawl) { this.rot(g.a, 0, -g.side * s * ampA * 1.2, g.side * lift * ampA * 0.6); if (g.b >= 0) this.rot(g.b, 0, -g.side * s * ampA * 0.4, -g.side * lift * ampA * 0.5); }
      else {
        // in the air the legs are drawn in: front ones forward, hind ones back
        this.rot(g.a, s * ampA * (g.front ? 1 : 0.9) + sw * 0.25 + fl * (g.front ? -0.5 : 0.7), 0, 0);
        if (g.b >= 0) this.rot(g.b, lift * ampA * (g.front ? 1.2 : 1.1) + fl * (g.front ? 0.9 : -0.4), 0, 0);
        if (g.c >= 0) this.rot(g.c, g.front ? lift * ampA * 0.6 : -lift * ampA * 0.9 + s * ampA * 0.3, 0, 0);
      }
    }
    const I = this.inner, bob = R.biped ? 0.06 : lerp(0.035, 0.09, run), ground = 1 - Math.max(sw, fl);
    // a hopper leaves the ground by a good part of its own length; a walker only bobs
    I.position.y = (R.hop ? Math.abs(Math.sin(this.ph * Math.PI)) * 0.3 * R.L : (Math.abs(Math.sin(this.ph * PI2 * (gal > 0.5 ? 1 : 2))) - 0.5) * bob * R.legLen) * this.amp * ground;
    I.rotation.x = (R.hop ? -Math.cos(this.ph * PI2) * 0.22 : Math.sin(this.ph * PI2) * 0.06 * gal) * this.amp * ground + (R.waddle ? sw * 1.25 : 0);
    I.rotation.z = -this.bank * (0.05 + sw * 0.2) + (R.waddle ? Math.sin(this.ph * PI2) * 0.11 * this.amp * ground : 0);
    if (R.waddle) I.rotation.y = Math.sin(this.ph * PI2) * 0.08 * this.amp * ground;
    const ga = (sp.grazeAng || 0.5) * this.gz, look = Math.sin(t * 0.37 + this.seed) * 0.3 * (1 - this.amp) * (1 - this.gz), nn = R.neck.length, walkNod = Math.sin(this.ph * PI2 * 2) * 0.03 * this.amp * ground;
    for (const i of R.neck) this.rot(i, (ga * 1.2 + walkNod) / nn, (look * 0.5 + this.bank * 0.12) / Math.sqrt(nn), 0);
    if (R.head >= 0) this.rot(R.head, (nn ? -ga * 0.35 : ga * 0.6) + Math.sin(t * 0.9 + this.seed) * 0.03 - this.act * 0.3 - walkNod, look * 0.6, 0);
    const tw = 0.07 + this.amp * 0.07 + sw * 0.16;
    R.tail.forEach((i, k) => this.rot(i, Math.sin(t * 1.3 - k * 0.5) * 0.04, Math.sin((sw > 0.5 ? this.ph * PI2 : t * 2.1) - k * 0.7 + this.seed) * tw * (0.5 + k * 0.2) - this.bank * 0.1, 0));
    R.trunk.forEach((i, k) => this.rot(i, Math.sin(t * 0.8 - k * 0.5 + this.seed) * 0.05 + (k > 1 ? -ga * 0.25 : 0), Math.sin(t * 0.55 - k * 0.6) * 0.06, 0));
    for (const e of R.ears) this.rot(e.i, 0, e.side * (0.12 + 0.14 * Math.sin(t * 1.3 + this.seed)), 0);
    // arms sway with the stride; a penguin's flippers row when it swims
    for (const e of R.arms) this.rot(e.i, Math.sin(this.ph * PI2 + (e.side > 0 ? 0 : Math.PI)) * 0.12 * this.amp, 0, R.waddle ? e.side * (sw * 0.9 * (0.5 + 0.5 * Math.sin(this.ph * PI2 * 2)) + 0.05 * Math.sin(t * 1.7)) : 0);
    this.skin.castShadow = this.mesh.castShadow !== false;
  }
  isolate() { if (this.material === this.spec.mat) { this.material = coatMaterial(0); this.skin.material = this.material; this.fx = this.material.userData.fx; } }
  dispose() { this.skin.skeleton.dispose(); if (this.material !== this.spec.mat) this.material.dispose(); }
}

// ---------- no skeleton: sea animals ----------
export class FishCreature {
  constructor(sp) {
    const T = tripo[sp.id]; this.sp = sp; this.spec = T; this.meta = T.meta; this.shell = 0;
    this.material = coatMaterial(1); this.fx = this.material.userData.fx; this.bend = this.material.userData.bend; this.ang = this.material.userData.ang; this.material.userData.side.copy(T.side);
    this.mesh = new THREE.Mesh(T.geo, this.material); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.ph = Math.random() * 6; this.amp = 0; this.flap = 0;
  }
  update(dt, m) {
    const run = clamp01(m.run || 0), T = this.spec, M = T.m; this.amp += ((m.speed > 0.05 ? 1 : 0) - this.amp) * Math.min(1, dt * 6);
    this.ph += dt * (0.5 + (this.sp.swimHz || 1.4) * (0.35 + run) * (this.amp * 0.8 + 0.2)) * PI2;
    this.bend.set(this.ph, T.meta.len * 0.045 * (M.wave == null ? 1 : M.wave) * (0.3 + 0.7 * this.amp) * (0.6 + 0.6 * run), T.meta.len, M.vert ? 1 : 0);
    // fins: small steering strokes; the flippers of the sea reptiles row, the rear pair half a beat behind the front one
    const f = (M.fin || 0.08) * (0.35 + 0.65 * this.amp), fp = this.ph * (M.pairs ? 0.5 : 0.35);
    this.ang.set(Math.sin(fp) * f, M.pairs ? Math.sin(fp + Math.PI * 0.6) * f : Math.sin(fp) * f, 0, M.pairs ? T.side.z : -1e3);
  }
  isolate() {}
  dispose() { this.material.dispose(); }
}

// ---------- no skeleton: flyers. The model has its wings spread; the shader beats them in the air and sweeps them back on the ground.
export class BirdCreature {
  constructor(sp) {
    const T = tripo[sp.id]; this.sp = sp; this.spec = T; this.meta = T.meta; this.shell = 0;
    this.material = coatMaterial(2); this.fx = this.material.userData.fx; this.ang = this.material.userData.ang; this.material.userData.side.copy(T.side);
    this.mesh = new THREE.Group(); this.body = new THREE.Mesh(T.geo, this.material); this.body.castShadow = true; this.body.receiveShadow = true; this.mesh.add(this.body);
    this.fly = 0; this.flap = 0; this.wph = Math.random() * 6; this.ph = Math.random(); this.amp = 0; this.bank = 0; this.t = Math.random() * 9;
  }
  update(dt, m) {
    const sp = this.sp, M = this.spec.m, kd = Math.min(1, dt * 4); this.t += dt;
    this.fly += ((m.mode === 'fly' ? 1 : 0) - this.fly) * kd; this.amp += ((m.speed > 0.05 ? 1 : 0) - this.amp) * Math.min(1, dt * 8); this.bank += (clamp(m.turn || 0, -2, 2) - this.bank) * kd;
    const f = this.fly, eff = clamp01(0.35 + (m.climb || 0) * 0.9 + (m.speed < 4 ? 0.5 : 0)) * f; this.flap += (eff - this.flap) * Math.min(1, dt * 3);
    this.wph += dt * lerp(0.6, sp.flapHz || 3, this.flap) * PI2 * (f > 0.2 ? 1 : 0);
    const A = (M.beat || 0.6) * (0.2 + 0.8 * this.flap), fold = 1 - f;
    // in the air: beat about the shoulder, the tip a little behind; on the ground: wings swept back along the body and let down
    this.ang.set(f * (Math.sin(this.wph) * A + 0.06) - fold * (M.droop == null ? 0.5 : M.droop), fold * (M.sweep == null ? 1.25 : M.sweep), f * Math.sin(this.wph - 1.0) * A * 0.7, 0);
    // on the ground a bird hops along
    this.ph += dt * Math.min(m.speed / Math.max(0.05, this.meta.h * 1.6), 4);
    const B = this.body, g = fold * this.amp;
    B.position.y = Math.abs(Math.sin(this.ph * Math.PI)) * this.meta.h * 0.12 * g; B.rotation.x = Math.sin(this.ph * PI2) * 0.05 * g - f * (m.climb || 0) * 0.25 - fold * (M.perch == null ? 0.3 : M.perch); B.rotation.z = -this.bank * (0.04 + f * 0.35);
    this.body.castShadow = this.mesh.castShadow !== false;
  }
  isolate() {}
  dispose() { this.material.dispose(); }
}
