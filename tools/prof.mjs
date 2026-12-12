import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('assets/models/plesio.glb'), NB = 20, lo = new Float64Array(NB).fill(1e9), hi = new Float64Array(NB).fill(-1e9); let hw = 0; const P = [];
for (const m of doc.getRoot().listMeshes()) for (const pr of m.listPrimitives()) { const a = pr.getAttribute('POSITION'), e = [0, 0, 0]; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); P.push(e.slice()); hw = Math.max(hw, Math.abs(e[0])); } }
for (const p of P) { const b = Math.min(NB - 1, Math.floor(Math.abs(p[0]) / hw * NB)); lo[b] = Math.min(lo[b], p[1]); hi[b] = Math.max(hi[b], p[1]); }
console.log('half width', hw.toFixed(2), 'thickness by |x|:', [...lo].map((l, b) => (b / NB * hw).toFixed(2) + ':' + (hi[b] - l).toFixed(2)).join('  '));
