// prints the skeleton of a converted model: bone name, parent, world position
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const id of process.argv.slice(2)) {
  const doc = await io.read(`assets/models/${id}.glb`), root = doc.getRoot(), skin = root.listSkins()[0], joints = skin.listJoints();
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const M = node.getWorldMatrix(); for (const prim of mesh.listPrimitives()) { const a = prim.getAttribute('POSITION'), e = [0, 0, 0]; for (let i = 0; i < a.getCount(); i += 7) { a.getElement(i, e); const p = [M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12], M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13], M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14]]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } } } }
  console.log(`== ${id}: bones ${joints.length}, mesh box x ${lo[0].toFixed(2)}..${hi[0].toFixed(2)} y ${lo[1].toFixed(2)}..${hi[1].toFixed(2)} z ${lo[2].toFixed(2)}..${hi[2].toFixed(2)} (skinned mesh node matrix may differ)`);
  const set = new Set(joints);
  for (const j of joints) { const m = j.getWorldMatrix(), p = j.getParentNode(); console.log(`  ${j.getName().padEnd(24)} <- ${(p && set.has(p) ? p.getName() : '(root)').padEnd(22)} ${m[12].toFixed(2).padStart(6)} ${m[13].toFixed(2).padStart(6)} ${m[14].toFixed(2).padStart(6)}  kids ${j.listChildren().filter((c) => set.has(c)).length}`); }
}
