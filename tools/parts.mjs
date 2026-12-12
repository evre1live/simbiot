// Cuts the parts the symbiote borrows — wings, flippers, tails, horns, a trunk, a shell… — out of the animals' own
// Tripo models, so that each mutation is literally a piece of the animal it came from (and costs no credits).
// Every donor is first brought to one frame: nose to +z, up +y, left +x, body length = 1, ground at y = 0, middle at z = 0.
// A part is the skin picked by a rule (a region of that frame, or the skin of certain bones); it is stored relative to
// the middle of its cut edge — the place where it grew out of the donor — and the game sets that point on the symbiote.
//   node tools/parts.mjs            writes assets/parts.glb and assets/parts.meta.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };

// ---- a donor in the common frame
async function donor(id) {
  const doc = await io.read(path.join(ROOT, 'assets/models', id + '.glb')), root = doc.getRoot(), skin = root.listSkins()[0];
  const side = path.join(ROOT, 'assets/models', id + '.rig.json'), rig = fs.existsSync(side) ? JSON.parse(fs.readFileSync(side, 'utf8')) : {};
  const P = [], N = [], C = [], TRI = [], DOM = []; let names = [], par = [];
  const add = (prim, M, jm) => {
    const pa = prim.getAttribute('POSITION'), na = prim.getAttribute('NORMAL'), ca = prim.getAttribute('COLOR_0'), ja = prim.getAttribute('JOINTS_0'), wa = prim.getAttribute('WEIGHTS_0'), ix = prim.getIndices(), base = P.length, p = [0, 0, 0], n = [0, 0, 0], c = [1, 1, 1, 1], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
    for (let i = 0; i < pa.getCount(); i++) {
      pa.getElement(i, p); na.getElement(i, n); if (ca) ca.getElement(i, c);
      if (jm) { ja.getElement(i, j); wa.getElement(i, w); let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0, sw = 0, b = 0; for (let k = 0; k < 4; k++) { if (!w[k]) continue; const m = jm[j[k]]; x += w[k] * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]); y += w[k] * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]); z += w[k] * (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]); nx += w[k] * (m[0] * n[0] + m[4] * n[1] + m[8] * n[2]); ny += w[k] * (m[1] * n[0] + m[5] * n[1] + m[9] * n[2]); nz += w[k] * (m[2] * n[0] + m[6] * n[1] + m[10] * n[2]); sw += w[k]; if (w[k] > w[b]) b = k; } P.push([x / sw, y / sw, z / sw]); N.push([nx, ny, nz]); DOM.push(j[b]); }
      else { P.push([M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]]); N.push([M[0] * n[0] + M[4] * n[1] + M[8] * n[2], M[1] * n[0] + M[5] * n[1] + M[9] * n[2], M[2] * n[0] + M[6] * n[1] + M[10] * n[2]]); DOM.push(-1); }
      C.push([c[0], c[1], c[2]]);
    }
    for (let i = 0; i < ix.getCount(); i++) TRI.push(base + ix.getScalar(i));
  };
  if (skin) {
    const joints = skin.listJoints(), ibm = skin.getInverseBindMatrices(), e16 = new Array(16), jm = joints.map((jn, i) => { ibm.getElement(i, e16); return mul(jn.getWorldMatrix(), e16); });
    names = joints.map((jn) => jn.getName().replace(/^tripo::/, '').replace(/^mixamorig:/, '')); par = joints.map((jn) => joints.indexOf(jn.getParentNode()));
    for (const node of root.listNodes()) if (node.getMesh() && node.getSkin() === skin) for (const prim of node.getMesh().listPrimitives()) add(prim, null, jm);
  } else for (const node of root.listNodes()) if (node.getMesh()) for (const prim of node.getMesh().listPrimitives()) add(prim, node.getWorldMatrix(), null);
  // to the common frame
  const yaw = rig.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw), c0 = rig.c0 || null;
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < P.length; i++) { let p = P[i]; if (c0) p = [p[0] - c0[0], p[1] - c0[1], p[2] - c0[2]]; P[i] = [p[0] * cy + p[2] * sy, p[1], -p[0] * sy + p[2] * cy]; const n = N[i], l = Math.hypot(n[0] * cy + n[2] * sy, n[1], -n[0] * sy + n[2] * cy) || 1; N[i] = [(n[0] * cy + n[2] * sy) / l, n[1] / l, (-n[0] * sy + n[2] * cy) / l]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i][k]); hi[k] = Math.max(hi[k], P[i][k]); } }
  const L = hi[2] - lo[2], zc = (hi[2] + lo[2]) / 2, xc = c0 ? 0 : (hi[0] + lo[0]) / 2;
  for (let i = 0; i < P.length; i++) P[i] = [(P[i][0] - xc) / L, (P[i][1] - lo[1]) / L, (P[i][2] - zc) / L];
  const kids = names.map(() => []); par.forEach((p, i) => { if (p >= 0) kids[p].push(i); });
  const under = (roots) => { const set = new Set(); const go = (i) => { set.add(i); kids[i].forEach(go); }; roots.forEach(go); return set; };
  return { id, P, N, C, TRI, DOM, names, par, rig, under, H: (hi[1] - lo[1]) / L, W: (hi[0] - lo[0]) / L, bone: (n) => names.indexOf(n) };
}

// ---- cutting
function cut(D, pick, opt = {}) {
  const sel = D.P.map((p, i) => pick(p, i)), map = new Int32Array(D.P.length).fill(-1), P = [], N = [], C = [], T = [];
  const key = (p) => Math.round(p[0] * 4000) + ',' + Math.round(p[1] * 4000) + ',' + Math.round(p[2] * 4000), edge = new Map();
  for (let i = 0; i + 2 < D.TRI.length; i += 3) {
    const a = D.TRI[i], b = D.TRI[i + 1], c = D.TRI[i + 2], n = (sel[a] ? 1 : 0) + (sel[b] ? 1 : 0) + (sel[c] ? 1 : 0);
    if (n === 3) for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = P.length; P.push(D.P[v].slice()); N.push(D.N[v]); C.push(D.C[v]); } T.push(map[v]); }
    // an edge between kept and dropped skin lies on the cut
    else if (n > 0) for (const [u, v] of [[a, b], [b, c], [c, a]]) if (sel[u] && sel[v]) { edge.set(key(D.P[u]), D.P[u]); edge.set(key(D.P[v]), D.P[v]); }
  }
  if (!P.length) throw new Error('nothing picked');
  // loose crumbs (a toe, a feather tip that fell inside the region) go: keep the pieces that hold a fair share of the skin
  { const k2 = (p) => Math.round(p[0] * 4000) + ',' + Math.round(p[1] * 4000) + ',' + Math.round(p[2] * 4000), ids = new Map(), node = P.map((p) => { const k = k2(p); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); }), up = Array.from({ length: ids.size }, (_, i) => i);
    const find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    for (let i = 0; i + 2 < T.length; i += 3) { const a = find(node[T[i]]), b = find(node[T[i + 1]]), c = find(node[T[i + 2]]); up[b] = a; up[find(c)] = a; }
    const cnt = new Map(); for (let v = 0; v < P.length; v++) { const r = find(node[v]); cnt.set(r, (cnt.get(r) || 0) + 1); }
    const big = Math.max(...cnt.values()), keepR = new Set([...cnt].filter(([, c]) => c >= (opt.keep || 0.12) * big).map(([r]) => r)), re = new Int32Array(P.length).fill(-1), P2 = [], N2 = [], C2 = [], T2 = [];
    for (let i = 0; i + 2 < T.length; i += 3) { if (!keepR.has(find(node[T[i]]))) continue; for (let q = 0; q < 3; q++) { const v = T[i + q]; if (re[v] < 0) { re[v] = P2.length; P2.push(P[v]); N2.push(N[v]); C2.push(C[v]); } T2.push(re[v]); } }
    const kept = new Set(P2.map(k2)); for (const k of [...edge.keys()]) if (!kept.has(k)) edge.delete(k);
    P.length = 0; N.length = 0; C.length = 0; T.length = 0; P.push(...P2); N.push(...N2); C.push(...C2); T.push(...T2); }
  let an = [0, 0, 0]; const E = [...edge.values()];
  if (E.length >= 3 && !opt.anchor) { for (const p of E) for (let k = 0; k < 3; k++) an[k] += p[k] / E.length; }
  else if (opt.anchor) an = opt.anchor(P);
  else { for (const p of P) for (let k = 0; k < 3; k++) an[k] += p[k] / P.length; }
  if (opt.ax0) an[0] = 0; // a part that sits on the middle of the body
  for (const p of P) for (let k = 0; k < 3; k++) p[k] -= an[k];
  let r = 0; for (const p of P) r = Math.max(r, Math.hypot(p[0], p[1], p[2]));
  return { P, N, C, T, anchor: an.map((x) => +x.toFixed(4)), cutN: E.length, r: +r.toFixed(3) };
}

// ---- the parts. Regions are in body lengths: x left, y up from the ground, z forward from the middle (-0.5 tail tip … 0.5 nose).
const D = {}; const get = async (id) => (D[id] ||= await donor(id));
const OUT = {};
const part = (name, subs) => { OUT[name] = subs; console.log(name.padEnd(14), subs.map((s) => `${s.tag || '-'}: ${s.g.P.length} v, cut ${s.g.cutN}, at ${s.g.anchor.join(',')}, r ${s.g.r}`).join(' | ')); };
const sides = (Dn, pick, opt) => [1, -1].map((s) => ({ tag: s > 0 ? 'L' : 'R', side: s, g: cut(Dn, (p, i) => p[0] * s > 0 && pick(p, i), opt) }));

for (const id of ['macaw', 'eagle', 'ptera']) { const d = await get(id), x0 = d.rig.side.x0 / (d.rig.size[2]); part('wings_' + id, sides(d, (p) => Math.abs(p[0]) > x0)); }
{ const d = await get('plesio'), s = d.rig.side, L = d.rig.size[2], x0 = s.x0 / L, zs = s.z / L; part('fins_plesio', [...sides(d, (p) => Math.abs(p[0]) > x0 && p[2] > zs).map((q) => ({ ...q, tag: 'F' + q.tag, front: true })), ...sides(d, (p) => Math.abs(p[0]) > x0 && p[2] <= zs).map((q) => ({ ...q, tag: 'H' + q.tag, front: false }))]); }
{ const d = await get('penguin'), arms = d.under([d.bone('LeftArm'), d.bone('RightArm')]); part('fins_penguin', sides(d, (p, i) => arms.has(d.DOM[i]) && Math.abs(p[0]) > 0.2)); }
{ const d = await get('shark'); part('tail_shark', [{ g: cut(d, (p) => p[2] < -0.36, { ax0: true }) }]); }
{ const d = await get('orca'); part('tail_orca', [{ g: cut(d, (p) => p[2] < -0.39, { ax0: true }) }]); }
{ const d = await get('mosa'); part('tail_mosa', [{ g: cut(d, (p) => p[2] < -0.27, { ax0: true, keep: 0.4 }) }]); }
{ const d = await get('fox'), t = d.under(d.rig.tail.slice(0, 1)); part('tail_fox', [{ g: cut(d, (p, i) => t.has(d.DOM[i]), { ax0: true }) }]); }
{ const d = await get('hare'); part('head_hare', [{ g: cut(d, (p) => p[1] > 0.775 * d.H && p[2] > 0, { ax0: true }) }]); }
{ const d = await get('maral'); part('head_deer', [{ g: cut(d, (p) => p[1] > 0.74 * d.H, { ax0: true }) }]); }
{ const d = await get('rhino'); part('head_rhino', [{ g: cut(d, (p) => p[2] > 0.3 && p[1] > 0.585 * d.H && Math.abs(p[0]) < 0.045, { ax0: true, keep: 0.05 }) }]); }
{ const d = await get('trike'), e = d.under(d.rig.ears.map((a) => a.i)); part('head_trike', [{ g: cut(d, (p, i) => e.has(d.DOM[i]) && p[1] > 0.5 * d.H, { ax0: true }) }]); }
{ const d = await get('lion'); part('head_lion', [{ g: cut(d, (p) => p[2] > 0.17 && p[2] < 0.385 && p[1] > 0.4 * d.H, { ax0: true }) }]); }
{ const d = await get('croc'); part('jaws_croc', [{ g: cut(d, (p) => p[2] > 0.3, { ax0: true }) }]); }
{ const d = await get('trex'); part('jaws_trex', [{ g: cut(d, (p) => p[2] > 0.3 && p[1] > 0.5 * d.H, { ax0: true }) }]); }
{ const d = await get('elephant'), t = d.under(d.rig.trunk.slice(0, 1)); part('jaws_elephant', [{ g: cut(d, (p, i) => t.has(d.DOM[i]) || (p[2] > 0.37 && p[1] < 0.56 * d.H && p[1] > 0.28 * d.H && Math.abs(p[0]) > 0.035 && Math.abs(p[0]) < 0.13), { ax0: true, keep: 0.04 }) }]); }
{ const d = await get('piranha'); part('jaws_piranha', [{ g: cut(d, (p) => p[2] > 0.4 && p[1] < 0.27, { ax0: true }) }]); }
{ const d = await get('turtle'); part('back_turtle', [{ g: cut(d, (p) => p[1] > 0.5 * d.H && p[2] < 0.27 && p[2] > -0.38, { ax0: true }) }]); }
{ const d = await get('dolphin'); part('back_dolphin', [{ g: cut(d, (p) => p[1] > 0.7 * d.H && Math.abs(p[2]) < 0.22 && Math.abs(p[0]) < 0.03, { ax0: true }) }]); }
{ const d = await get('camel'); part('back_camel', [{ g: cut(d, (p) => p[1] > 0.77 * d.H && p[2] < 0.18 && p[2] > -0.3, { ax0: true }) }]); }

// ---- where the parts go on the symbiote: sockets on its own body, in the same frame, each with the bone that carries that place
{ const d = await get('symbiote'), R = d.rig, P = d.P, legSet = d.under(R.legs.map((g) => g.a)), head = d.under([R.head]), tail = d.under(R.tail.slice(0, 1));
  const body = (i) => !legSet.has(d.DOM[i]) && !head.has(d.DOM[i]) && !tail.has(d.DOM[i]);
  const pickMax = (pred, f) => { let b = -1, bv = -1e9; for (let i = 0; i < P.length; i++) if (pred(P[i], i) && f(P[i]) > bv) { bv = f(P[i]); b = i; } return b; };
  const zF = R.legs.filter((g) => g.front).reduce((s, g) => s + g.z, 0) / 2 / R.size[2], zH = R.legs.filter((g) => !g.front).reduce((s, g) => s + g.z, 0) / 2 / R.size[2];
  const S = {}, put = (name, i, mid) => { if (i < 0) return; S[name] = { p: [mid ? 0 : +P[i][0].toFixed(4), +P[i][1].toFixed(4), +P[i][2].toFixed(4)], bone: d.DOM[i] }; };
  const top = (z, w, pred) => pickMax((p, i) => Math.abs(p[2] - z) < w && Math.abs(p[0]) < 0.03 && (!pred || pred(i)), (p) => p[1]);
  put('snout', pickMax((p, i) => head.has(d.DOM[i]) && Math.abs(p[0]) < 0.03, (p) => p[2]), true);
  const zs = S.snout.p[2], hb = P.map((p, i) => (head.has(d.DOM[i]) ? p : null)).filter(Boolean), hz0 = Math.min(...hb.map((p) => p[2]));
  // the skull is the front part of what the head bone moves (behind it come the tendrils and the nape)
  put('brow', top(zs - 0.07, 0.02), true); put('crown', top(zs - 0.13, 0.02), true); put('nape', top(zs - 0.2, 0.025), true);
  put('chin', pickMax((p, i) => head.has(d.DOM[i]) && Math.abs(p[0]) < 0.03 && Math.abs(p[2] - (zs - 0.05)) < 0.02, (p) => -p[1]), true);
  put('withers', top(zF, 0.03, body), true); put('back', top((zF + zH) / 2, 0.03, body), true); put('rump', top(zH, 0.03, body), true);
  for (const [nm, z] of [['shoulder', zF + 0.02], ['hip', zH]]) { const yb = S[nm === 'shoulder' ? 'withers' : 'rump'].p[1]; for (const s of [1, -1]) put(nm + (s > 0 ? 'L' : 'R'), pickMax((p, i) => !head.has(d.DOM[i]) && !tail.has(d.DOM[i]) && Math.abs(p[2] - z) < 0.04 && Math.abs(p[1] - yb * 0.82) < 0.05, (p) => p[0] * s)); }
  put('tailRoot', pickMax((p, i) => tail.has(d.DOM[i]) && Math.abs(p[0]) < 0.04, (p) => p[2]), true); put('tailTip', pickMax((p, i) => true, (p) => -p[2]), true);
  for (const k of ['shoulderL', 'shoulderR']) if (S[k]) S[k].bone = S.withers.bone; for (const k of ['hipL', 'hipR']) if (S[k]) S[k].bone = S.rump.bone;
  S.tailRoot.bone = R.tail[0]; S.tailTip.bone = R.tail[R.tail.length - 1]; for (const k of ['brow', 'crown', 'nape', 'snout', 'chin']) S[k].bone = R.head;
  S.neck = { p: [0, +((S.nape.p[1] + S.withers.p[1]) / 2 - 0.06).toFixed(4), +((S.nape.p[2] + S.withers.p[2]) / 2).toFixed(4)], bone: R.neck.length ? R.neck[R.neck.length - 1] : R.head };
  R.sockets = S; R.shH = S.withers.p[1]; fs.writeFileSync(path.join(ROOT, 'assets/models/symbiote.rig.json'), JSON.stringify(R));
  console.log('symbiote sockets:', Object.entries(S).map(([k, v]) => `${k} ${v.p.join(',')} b${v.bone}`).join(' | ')); }

// ---- one file with every part
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), meta = {};
for (const name in OUT) {
  meta[name] = [];
  OUT[name].forEach((s, k) => {
    const g = s.g, n = g.P.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) { pos[i * 3 + q] = g.P[i][q]; nor[i * 3 + q] = g.N[i][q]; col[i * 3 + q] = Math.round(Math.max(0, Math.min(1, g.C[i][q])) * 255); }
    const prim = doc.createPrimitive().setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf)).setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buf))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(col).setNormalized(true).setBuffer(buf)).setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? new Uint32Array(g.T) : new Uint16Array(g.T)).setBuffer(buf));
    const nm = name + ':' + k; scene.addChild(doc.createNode(nm).setMesh(doc.createMesh(nm).addPrimitive(prim)));
    meta[name].push({ mesh: nm, anchor: g.anchor, r: g.r, ...(s.side ? { side: s.side } : {}), ...(s.front != null ? { front: s.front } : {}) });
  });
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(path.join(ROOT, 'assets/parts.glb'), doc);
fs.writeFileSync(path.join(ROOT, 'assets/parts.meta.json'), JSON.stringify(meta));
console.log('parts:', Object.keys(OUT).length, 'file', (fs.statSync(path.join(ROOT, 'assets/parts.glb')).size / 1024).toFixed(0), 'KB');
