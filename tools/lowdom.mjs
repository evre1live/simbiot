// for a rigged model: which bones hold the skin near the ground (y < 15% of height)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
for (const id of process.argv.slice(2)) {
  const doc = await io.read(`assets/models/${id}.glb`), root = doc.getRoot(), skin = root.listSkins()[0], joints = skin.listJoints(), ibm = skin.getInverseBindMatrices(), e16 = new Array(16);
  const JW = joints.map((j) => j.getWorldMatrix()), M = joints.map((j, i) => { ibm.getElement(i, e16); return mul(JW[i], e16); }), name = joints.map((j) => j.getName().replace('tripo::', ''));
  const V = [], D = [], DW = [];
  for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh || node.getSkin() !== skin) continue; for (const prim of mesh.listPrimitives()) { const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
    for (let i = 0; i < P.getCount(); i++) { P.getElement(i, p); J.getElement(i, j); W.getElement(i, w); let x = 0, y = 0, z = 0, sw = 0, b = 0; for (let k = 0; k < 4; k++) { if (!w[k]) continue; const m = M[j[k]]; x += w[k] * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]); y += w[k] * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]); z += w[k] * (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]); sw += w[k]; if (w[k] > w[b]) b = k; } V.push([x / sw, y / sw, z / sw]); D.push(j[b]); DW.push(w[b] / sw); } } }
  const ys = V.map((p) => p[1]), y0 = Math.min(...ys), H = Math.max(...ys) - y0, cnt = new Map();
  for (let v = 0; v < V.length; v++) if (V[v][1] - y0 < 0.15 * H) { const k = name[D[v]]; const c = cnt.get(k) || { n: 0, y: 0, x: 0, z: 0 }; c.n++; c.x += V[v][0]; c.z += V[v][2]; c.y += JW[D[v]][13] - y0; cnt.set(k, c); }
  console.log(id, 'low skin by bone (count, bone height / H, mean x, z):', [...cnt].sort((a, b) => b[1].n - a[1].n).map(([k, c]) => `${k}:${c.n} h${(c.y / c.n / H).toFixed(2)} (${(c.x / c.n).toFixed(2)},${(c.z / c.n).toFixed(2)})`).join('  '));
}
