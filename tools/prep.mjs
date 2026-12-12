// Tripo GLB → compact game model: colours baked from the base texture into vertex colours (no textures, no UVs),
// animations dropped, meshopt-compressed. Rigged models keep their skeleton; static ones are also turned to the game frame
// (nose toward +Z, metres, ground at y = 0, length = len).
//   node tools/prep.mjs <id> [--static] [--len 2.4] [--yaw 90] [--flip] [--unbend]     reads art/tripo/raw/beast-<id>(-rig).glb → assets/models/<id>.glb
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, meshopt, transformMesh } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const args = process.argv.slice(2), id = args[0];
const flag = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const isStatic = args.includes('--static');
const src = path.join(ROOT, 'art/tripo/raw', `beast-${id}${isStatic ? '' : '-rig'}.glb`);
const doc = await io.read(src), root = doc.getRoot();
for (const a of root.listAnimations()) a.dispose();
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

let verts = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const mat = prim.getMaterial(), tex = mat && mat.getBaseColorTexture(), uv = prim.getAttribute('TEXCOORD_0'), n = prim.getAttribute('POSITION').getCount();
  const col = new Float32Array(n * 3), f = mat ? mat.getBaseColorFactor() : [1, 1, 1, 1];
  if (tex && uv) {
    // a slightly softened copy of the texture: one vertex stands for a patch of skin, not a single texel
    const { data, info } = await sharp(Buffer.from(tex.getImage())).resize(768, 768, { fit: 'fill' }).blur(0.8).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, e = [0, 0];
    for (let i = 0; i < n; i++) {
      uv.getElement(i, e);
      const x = Math.min(W - 1, Math.max(0, Math.round((e[0] - Math.floor(e[0])) * (W - 1)))), y = Math.min(H - 1, Math.max(0, Math.round((e[1] - Math.floor(e[1])) * (H - 1)))), q = (y * W + x) * 3;
      col[i * 3] = lin(data[q] / 255) * f[0]; col[i * 3 + 1] = lin(data[q + 1] / 255) * f[1]; col[i * 3 + 2] = lin(data[q + 2] / 255) * f[2];
    }
  } else for (let i = 0; i < n; i++) { col[i * 3] = f[0]; col[i * 3 + 1] = f[1]; col[i * 3 + 2] = f[2]; }
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(col));
  for (const s of prim.listSemantics()) if (/^TEXCOORD|^TANGENT/.test(s)) prim.setAttribute(s, null);
  verts += n;
}
const plain = doc.createMaterial('Coat').setRoughnessFactor(0.9).setMetallicFactor(0);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setMaterial(plain);
for (const m of root.listMaterials()) if (m !== plain) m.dispose();
for (const t of root.listTextures()) t.dispose();

let box = null;
if (isStatic) {
  // bake node transforms, then turn the model to the game frame
  const mat4 = (node) => node.getWorldMatrix();
  const pts = [];
  for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; transformMesh(mesh, mat4(node)); node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); let p = node.getParentNode(); while (p) { p.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); p = p.getParentNode(); } }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], e = [0, 0, 0];
  const each = (fn) => { for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) { const a = prim.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); fn(e, a, i, prim); } } };
  each((p) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } });
  // the long horizontal axis is the body; which end is the head: the thicker half (override with --flip), or a set --yaw
  let yaw = flag('yaw', null);
  if (yaw == null) {
    const ax = hi[0] - lo[0] > hi[2] - lo[2] ? 0 : 2, mid = (lo[ax] + hi[ax]) / 2; let va = 0, vb = 0;
    each((p) => { const w = Math.abs(p[1] - (lo[1] + hi[1]) / 2) + Math.abs(p[2 - ax] - (lo[2 - ax] + hi[2 - ax]) / 2); if (p[ax] > mid) va += w; else vb += w; });
    let headPlus = va > vb; if (args.includes('--flip')) headPlus = !headPlus;
    yaw = ax === 2 ? (headPlus ? 0 : 180) : (headPlus ? -90 : 90);
  }
  if (args.includes('--sym')) {
    // a model that came turned three-quarters: around the given yaw, take the turn at which left and right mirror each other best
    const pts = []; let n = 0; each((p) => { if (n++ % 3 === 0) pts.push(p.slice()); });
    const asym = (t) => {
      const c = Math.cos(t), s = Math.sin(t), q = pts.map((p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      const xm = (x0 + x1) / 2, hw = (x1 - x0) / 2 || 1, NX = 12, NY = 12, NZ = 16, h = new Float64Array(NX * NY * NZ);
      for (const p of q) { const a = Math.min(NX - 1, Math.floor(Math.abs(p[0] - xm) / hw * NX)), b = Math.min(NY - 1, Math.floor((p[1] - lo[1]) / (hi[1] - lo[1] || 1) * NY)), d = Math.min(NZ - 1, Math.floor((p[2] - z0) / (z1 - z0 || 1) * NZ)); h[(a * NY + b) * NZ + d] += p[0] > xm ? 1 : -1; }
      let t2 = 0; for (const v of h) t2 += Math.abs(v); return t2 / q.length;
    };
    let best = Number(yaw), bs = 1e9; for (let d = -45; d <= 45; d++) { const sc = asym((Number(yaw) + d) * Math.PI / 180); if (sc < bs) { bs = sc; best = Number(yaw) + d; } } yaw = best;
  }
  const th = Number(yaw) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), rot = (p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  const eachN = (fn) => { for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) { const a = prim.getAttribute('NORMAL'); if (!a) continue; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); fn(e, a, i, prim); } } };
  each((p, a, i) => a.setElement(i, rot(p))); eachN((p, a, i) => a.setElement(i, rot(p)));
  const bounds = () => { const l = [1e9, 1e9, 1e9], h = [-1e9, -1e9, -1e9]; each((p) => { for (let k = 0; k < 3; k++) { l[k] = Math.min(l[k], p[k]); h[k] = Math.max(h[k], p[k]); } }); return [l, h]; };
  // --unbend: a sea animal that came out arched or diving is straightened along its own spine line (side view),
  // so that it swims level; the game then bends it with its own wave.
  let bent = 0;
  if (args.includes('--unbend')) for (let pass = 0; pass < 3; pass++) {
    const [l, h] = bounds(), zm = (l[2] + h[2]) / 2, zh = (h[2] - l[2]) / 2, xm = (l[0] + h[0]) / 2, xw = (h[0] - l[0]) * 0.1, NB = 28, bins = Array.from({ length: NB }, () => []);
    each((p) => { if (Math.abs(p[0] - xm) < xw) bins[Math.min(NB - 1, Math.floor((p[2] - l[2]) / (h[2] - l[2]) * NB))].push(p[1]); });
    // cubic least-squares fit of the spine height against position along the body
    const A = Array.from({ length: 4 }, () => new Float64Array(5));
    bins.forEach((b, i) => { if (b.length < 6) return; b.sort((x, y) => x - y); const y = (b[Math.floor(b.length * 0.5)] + b[0] + b[b.length - 1]) / 3, u = ((i + 0.5) / NB) * 2 - 1, pw = [1, u, u * u, u * u * u]; for (let r = 0; r < 4; r++) { for (let q = 0; q < 4; q++) A[r][q] += pw[r] * pw[q]; A[r][4] += pw[r] * y; } });
    for (let i = 0; i < 4; i++) { let pv = i; for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[pv][i])) pv = r; [A[i], A[pv]] = [A[pv], A[i]]; for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let q = i; q < 5; q++) A[r][q] -= f * A[i][q]; } }
    const co = A.map((r, i) => r[4] / r[i]), f = (z) => { const u = (z - zm) / zh; return co[0] + u * (co[1] + u * (co[2] + u * co[3])); }, df = (z) => { const u = (z - zm) / zh; return (co[1] + u * (2 * co[2] + u * 3 * co[3])) / zh; };
    const M = 900, Z = new Float64Array(M + 1), Y = new Float64Array(M + 1), S = new Float64Array(M + 1), D = new Float64Array(M + 1);
    for (let i = 0; i <= M; i++) { Z[i] = l[2] + (h[2] - l[2]) * i / M; Y[i] = f(Z[i]); D[i] = df(Z[i]); if (i) S[i] = S[i - 1] + Math.hypot(Z[i] - Z[i - 1], Y[i] - Y[i - 1]); }
    const near = (p) => { let b = 0, bd = 1e30; for (let i = 0; i <= M; i += 6) { const d = (p[2] - Z[i]) ** 2 + (p[1] - Y[i]) ** 2; if (d < bd) { bd = d; b = i; } } for (let i = Math.max(0, b - 6); i <= Math.min(M, b + 6); i++) { const d = (p[2] - Z[i]) ** 2 + (p[1] - Y[i]) ** 2; if (d < bd) { bd = d; b = i; } } return b; };
    let worst = 0; for (let i = 0; i <= M; i++) worst = Math.max(worst, Math.abs(Math.atan(D[i])));
    bent = Math.max(bent, worst * 180 / Math.PI); if (worst < 0.03) break;
    const where = new Map();
    each((p, a, i, prim) => { const b = near(p), q = Math.hypot(1, D[b]), dz = p[2] - Z[b], dy = p[1] - Y[b]; let w = where.get(prim); if (!w) where.set(prim, (w = new Int32Array(a.getCount()))); w[i] = b; a.setElement(i, [p[0], (dy - dz * D[b]) / q, S[b] + (dz + dy * D[b]) / q]); });
    eachN((p, a, i, prim) => { const b = where.get(prim)[i], q = Math.hypot(1, D[b]); a.setElement(i, [p[0], (p[1] - p[2] * D[b]) / q, (p[2] + p[1] * D[b]) / q]); });
  }
  const [lo2, hi2] = bounds();
  const len = Number(flag('len', 1)), by = flag('by', 'z'), k = len / (by === 'y' ? hi2[1] - lo2[1] : hi2[2] - lo2[2]), cx = (lo2[0] + hi2[0]) / 2, cz = (lo2[2] + hi2[2]) / 2;
  each((p, a, i) => a.setElement(i, [(p[0] - cx) * k, (p[1] - lo2[1]) * k, (p[2] - cz) * k]));
  box = { lo: [(lo2[0] - cx) * k, 0, (lo2[2] - cz) * k].map((v) => +v.toFixed(3)), hi: [(hi2[0] - cx) * k, (hi2[1] - lo2[1]) * k, (hi2[2] - cz) * k].map((v) => +v.toFixed(3)), yaw: Number(yaw), ...(bent ? { bentDeg: +bent.toFixed(0) } : {}) };
}
if (isStatic) {
  // where the body ends and the fins or wings begin: going out from the middle, the place where the model turns from thick to thin
  const NB = 48, NZ = 24, hw = box.hi[0], hl = box.hi[2], occ = Array.from({ length: NB }, () => new Uint8Array(NZ)), e = [0, 0, 0];
  const eachP = (fn) => { for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) { const a = prim.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); fn(e); } } };
  // a slice of the body reaches from nose to tail; a slice of a wing or a fin covers only a part of that length
  eachP((p) => { occ[Math.min(NB - 1, Math.floor(Math.abs(p[0]) / hw * NB))][Math.min(NZ - 1, Math.floor((p[2] + hl) / (2 * hl) * NZ))] = 1; });
  const fill = occ.map((o) => o.reduce((s, v) => s + v, 0) / NZ), cut = Number(flag('thin', 0.55)); let x0 = hw;
  for (let b = 1; b < NB - 2; b++) if (fill[b] < cut && fill[b + 1] < cut && fill[b + 2] < cut) { x0 = b / NB * hw; break; }
  if (flag('x0', null) != null) x0 = Number(flag('x0', 0)); // a long neck and tail make the torso itself look like a 'short slice': then the side is given by hand
  let sy = 0, sz = 0, n = 0; eachP((p) => { const d = Math.abs(p[0]) - x0; if (d > 0 && d < 0.18 * (hw - x0)) { sy += p[1]; sz += p[2]; n++; } });
  const side = { x0: +x0.toFixed(4), y: +(n ? sy / n : box.hi[1] / 2).toFixed(4), z: +(n ? sz / n : 0).toFixed(4), len: +(hw - x0).toFixed(4) };
  fs.writeFileSync(path.join(ROOT, 'assets/models', id + '.rig.json'), JSON.stringify({ static: true, size: [box.hi[0] * 2, box.hi[1], box.hi[2] * 2].map((v) => +v.toFixed(4)), side }));
  box.side = side;
}
await doc.transform(dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const out = path.join(ROOT, 'assets/models', id + '.glb');
await io.write(out, doc);
let v2 = 0; for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) v2 += prim.getAttribute('POSITION').getCount();
console.log(`${id}: ${verts} → ${v2} вершин, ${(fs.statSync(out).size / 1024).toFixed(0)} КБ, костей ${root.listSkins().reduce((s, k) => s + k.listJoints().length, 0)}${box ? ' ' + JSON.stringify(box) : ''}`);
