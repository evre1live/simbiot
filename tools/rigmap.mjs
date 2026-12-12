// Reads a rigged game model (assets/models/<id>.glb) and works out which bones are what: legs, neck, head, tail,
// trunk, ears, arms. Tripo names its bones loosely (a tail can be called a limb, half the bones are "bone_N") and
// often hands the model over turned three-quarters, so the roles come from the skin itself: which part of the
// body each bone actually moves, and where the feet stand.
// Writes assets/models/<id>.rig.json; the build puts it next to the model, and the game moves the bones from code.
//   node tools/rigmap.mjs <id…> [--quiet] [--bones]
// Hand corrections per model live in art/rigs.json: { "<id>": { "yaw": deg, "legs": 2, "notLeg": ["bone_7"], "head": "Head_1" } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const args = process.argv.slice(2), ids = args.filter((a) => !a.startsWith('--')), quiet = args.includes('--quiet');
const FIX = fs.existsSync(path.join(ROOT, 'art/rigs.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'art/rigs.json'), 'utf8')) : {};
const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };

async function map(id) {
  const fix = FIX[id] || {};
  const doc = await io.read(path.join(ROOT, 'assets/models', id + '.glb')), root = doc.getRoot(), skin = root.listSkins()[0];
  if (!skin) throw new Error('no skeleton');
  const joints = skin.listJoints(), N = joints.length, ibm = skin.getInverseBindMatrices(), e16 = new Array(16);
  const JW = joints.map((j) => j.getWorldMatrix()), M = joints.map((j, i) => { ibm.getElement(i, e16); return mul(JW[i], e16); });
  const name = joints.map((j) => j.getName().replace(/^tripo::/, '').replace(/^mixamorig:/, '')), par = joints.map((j) => joints.indexOf(j.getParentNode())), kids = joints.map(() => []);
  par.forEach((p, i) => { if (p >= 0) kids[p].push(i); });
  const B = JW.map((m) => [m[12], m[13], m[14]]), rootBone = par.indexOf(-1), idx = (n) => name.indexOf(n);
  const order = []; (function walk(i) { order.push(i); kids[i].forEach(walk); })(rootBone);
  const isAnc = (a, i) => { while (i >= 0) { if (i === a) return true; i = par[i]; } return false; };
  // skinned vertices at rest
  const V = [], VJ = [], VW = [], TRI = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh || node.getSkin() !== skin) continue;
    for (const prim of mesh.listPrimitives()) {
      const ix = prim.getIndices(), base = V.length; if (ix) for (let i = 0; i < ix.getCount(); i++) TRI.push(base + ix.getScalar(i));
      const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0'), p = [0, 0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, p); J.getElement(i, j); Wt.getElement(i, w); let x = 0, y = 0, z = 0, sw = 0;
        for (let k = 0; k < 4; k++) { if (!w[k]) continue; const m = M[j[k]]; x += w[k] * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]); y += w[k] * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]); z += w[k] * (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]); sw += w[k]; }
        V.push([x / sw, y / sw, z / sw]); VJ.push(j.slice()); VW.push(w.map((q) => q / sw));
      }
    }
  }
  const nv = V.length;
  // ---- first guess of the facing: the line through the spine, head and tail bones
  const axial = name.map((n, i) => (/spine|head|tail|neck|hips/i.test(n) ? i : -1)).filter((i) => i >= 0), use = axial.length >= 3 ? axial : name.map((_, i) => i);
  let mx = 0, mz = 0; for (const i of use) { mx += B[i][0]; mz += B[i][2]; } mx /= use.length; mz /= use.length;
  let sxx = 0, szz = 0, sxz = 0; for (const i of use) { const x = B[i][0] - mx, z = B[i][2] - mz; sxx += x * x; szz += z * z; sxz += x * z; }
  let ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(ang), dz = Math.sin(ang);
  const heads = name.map((n, i) => (/head/i.test(n) ? i : -1)).filter((i) => i >= 0), tails = name.map((n, i) => (/tail/i.test(n) ? i : -1)).filter((i) => i >= 0);
  const alongAx = (set) => set.reduce((s, i) => s + (B[i][0] - mx) * dx + (B[i][2] - mz) * dz, 0) / (set.length || 1);
  if ((heads.length ? alongAx(heads) : -alongAx(tails)) < 0) { dx = -dx; dz = -dz; }
  let yaw = fix.yaw != null ? fix.yaw * Math.PI / 180 : Math.atan2(-dx, dz);
  if (fix.yaw == null) {
    // tune the guess so that the body is as mirror-symmetric as it can be (the feet settle it later, where they can be found)
    const sample = []; for (let i = 0; i < nv; i += Math.max(1, Math.floor(nv / 3000))) sample.push(V[i]);
    const ys = sample.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const asym = (th) => {
      const c = Math.cos(th), s = Math.sin(th), q = sample.map((p) => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
      const xm = (x0 + x1) / 2, hw = (x1 - x0) / 2 || 1, NX = 10, NY = 12, NZ = 18, h = new Float64Array(NX * NY * NZ);
      for (const p of q) { const a = Math.min(NX - 1, Math.floor(Math.abs(p[0] - xm) / hw * NX)), b = Math.min(NY - 1, Math.floor((p[1] - y0) / (y1 - y0 || 1) * NY)), d = Math.min(NZ - 1, Math.floor((p[2] - z0) / (z1 - z0 || 1) * NZ)); h[(a * NY + b) * NZ + d] += p[0] > xm ? 1 : -1; }
      let t = 0; for (const v of h) t += Math.abs(v); return t / q.length;
    };
    const s0 = asym(yaw); let best = yaw, bs = s0; for (let d = -10; d <= 10; d++) { const s = asym(yaw + d * Math.PI / 180) + Math.abs(d) * 0.002; if (s < bs) { bs = s; best = yaw + d * Math.PI / 180; } } if (bs < s0 * 0.93) yaw = best;
  }
  const spine = name.map((n, i) => (/spine|hips/i.test(n) ? i : -1)).filter((i) => i >= 0);
  let px = spine.length ? spine.reduce((s, i) => s + B[i][0], 0) / spine.length : mx, pz = spine.length ? spine.reduce((s, i) => s + B[i][2], 0) / spine.length : mz;
  const expect = fix.legs || (/^(raptor|trex|penguin)$/.test(id) ? 2 : 4);

  // ---- everything that depends on the frame: runs again once the feet have shown where the middle of the body is
  function analyse() {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), can = (p) => { const x = p[0] - px, z = p[2] - pz; return [x * cy + z * sy, p[1], -x * sy + z * cy]; };
    let Vc = V.map(can); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of Vc) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    const zm = (lo[2] + hi[2]) / 2, W = 2 * Math.max(hi[0], -lo[0]), H = hi[1] - lo[1], L = hi[2] - lo[2];
    Vc = Vc.map((p) => [p[0], p[1] - lo[1], p[2] - zm]); const Bc = B.map((p) => { const q = can(p); return [q[0], q[1] - lo[1], q[2] - zm]; });
    const c0 = [px - zm * sy, lo[1], pz + zm * cy];
    const inf = Array.from({ length: N }, () => ({ w: 0, c: [0, 0, 0], ymin: 1e9, ymax: -1e9, zmin: 1e9, zmax: -1e9, xabs: 0, pos: 0, neg: 0 }));
    const dom = new Int32Array(nv), side = Math.max(0.012 * W, 0.006 * L);
    for (let v = 0; v < nv; v++) {
      const p = Vc[v]; let bw = 0;
      for (let k = 0; k < 4; k++) {
        const w = VW[v][k]; if (!(w > 0)) continue; const f = inf[VJ[v][k]]; f.w += w; f.c[0] += w * p[0]; f.c[1] += w * p[1]; f.c[2] += w * p[2];
        if (p[0] > side) f.pos += w; else if (p[0] < -side) f.neg += w;
        if (w > 0.3) { f.ymin = Math.min(f.ymin, p[1]); f.ymax = Math.max(f.ymax, p[1]); f.zmin = Math.min(f.zmin, p[2]); f.zmax = Math.max(f.zmax, p[2]); f.xabs = Math.max(f.xabs, Math.abs(p[0])); }
        if (w > bw) { bw = w; dom[v] = VJ[v][k]; }
      }
    }
    const sub = inf.map((f) => ({ w: f.w, c: f.c.slice(), ymin: f.ymin, ymax: f.ymax, zmin: f.zmin, zmax: f.zmax, xabs: f.xabs, pos: f.pos, neg: f.neg }));
    for (let q = order.length - 1; q > 0; q--) { const i = order[q], a = sub[par[i]], b = sub[i]; a.w += b.w; for (let k = 0; k < 3; k++) a.c[k] += b.c[k]; a.ymin = Math.min(a.ymin, b.ymin); a.ymax = Math.max(a.ymax, b.ymax); a.zmin = Math.min(a.zmin, b.zmin); a.zmax = Math.max(a.zmax, b.zmax); a.xabs = Math.max(a.xabs, b.xabs); a.pos += b.pos; a.neg += b.neg; }
    const total = sub[rootBone].w, cen = (f) => (f.w > 0 ? f.c.map((x) => x / f.w) : [0, 0, 0]), bal = (f) => (f.pos + f.neg > 0 ? (f.pos - f.neg) / (f.pos + f.neg) : 0);
    const one = (i) => sub[i].w > total * 0.0015 && Math.abs(bal(sub[i])) > 0.82, own = (i) => bal(inf[i]);
    const stat = (r) => { const f = sub[r], c = cen(f); return { r, side: bal(f) > 0 ? 1 : -1, reach: f.ymin / H, top: f.ymax / H, lat: f.xabs / (W / 2), z: c[2] / L, zmax: f.zmax / L, w: f.w / total, cx: Math.abs(c[0]) / (W / 2), kind: 'part' }; };
    // limbs: the topmost bones whose whole subtree moves one side of the body only
    const roots = []; for (const i of order) if (par[i] >= 0 && one(i) && !roots.some((r) => isAnc(r, i))) roots.push(i);
    const limb = roots.map(stat), notLeg = new Set((fix.notLeg || []).map(idx));
    const lowest = Math.min(...limb.map((l) => l.reach), 1);
    const mirror = (l) => limb.find((m) => m !== l && m.side === -l.side && Math.abs(m.z - l.z) < 0.12 && m.w > l.w * 0.45 && m.w < l.w * 2.2);
    // feet first: one-sided pieces that touch the ground; then up the leg while the bones still move one side only
    const feet = limb.filter((l) => !notLeg.has(l.r) && l.reach < Math.min(0.12, lowest + 0.06) && l.w > 0.002);
    let legs = [];
    for (const f of feet) {
      let r = f.r, p = par[r];
      while (p >= 0 && par[p] >= 0 && !notLeg.has(p) && (inf[p].w < total * 0.002 || own(p) * f.side > 0.45) && !feet.some((g) => g !== f && isAnc(p, g.r)) && Bc[p][1] > Bc[r][1] - 0.03 * H) { r = p; p = par[r]; }
      if (!legs.some((g) => g.r === r)) legs.push({ ...stat(r), side: f.side, kind: 'leg', foot: f.r });
    }
    // a bird's tail feathers and the like also touch the ground: with more feet than legs, keep the longest chain on each side
    const depthBelow = (r) => { let d = 0; (function go(i, k) { d = Math.max(d, k); kids[i].forEach((c) => go(c, k + 1)); })(r, 1); return d; };
    if (expect === 2 && legs.length > 2) { const keep = []; for (const s of [-1, 1]) { const c = legs.filter((g) => g.side === s).sort((a, b) => depthBelow(b.r) - depthBelow(a.r) || b.w - a.w)[0]; if (c) keep.push(c); } legs = keep; }
    // a leg whose skin is split between two chains, and big folded legs that rest on the ground along their length
    for (const l of limb) {
      if (notLeg.has(l.r) || expect === 2 || legs.some((g) => isAnc(g.r, l.r) || isAnc(l.r, g.r)) || !(l.reach < 0.2 && l.top < 0.93 && l.top - l.reach > 0.3 && l.w > 0.025)) continue;
      const mate = legs.find((g) => g.side === l.side && Math.abs(g.z - l.z) < 0.15 && Math.abs(g.cx - l.cx) < 0.3), zs = legs.filter((g) => g.foot != null).map((g) => g.z);
      if (mate || (l.w > 0.05 && mirror(l) && legs.filter((g) => g.foot != null).length < 4 && (!zs.length || l.z < Math.min(...zs) - 0.2 || l.z > Math.max(...zs) + 0.2))) legs.push({ ...l, kind: 'leg' });
    }
    for (const l of limb) if (legs.some((g) => isAnc(g.r, l.r))) l.kind = 'leg';
    return { cy, sy, Vc, Bc, lo, hi, zm, W, H, L, c0, inf, sub, dom, total, cen, bal, one, own, stat, limb, legs, mirror };
  }
  let A = analyse();
  if (fix.yaw == null) for (let pass = 0; pass < 2; pass++) {
    // the middle of the body lies between each left foot and its right twin; two such pairs also give the facing
    const { legs, cy, sy, L, W, H } = A, mids = [];
    // where a foot stands: the middle of the skin near the ground that this leg's bones move
    const pt = (g) => { let x = 0, z = 0, n = 0; for (let v = 0; v < nv; v++) if (A.Vc[v][1] < 0.12 * H && isAnc(g.r, A.dom[v])) { x += A.Vc[v][0]; z += A.Vc[v][2]; n++; } return n ? [x / n, z / n] : [A.Bc[g.r][0], A.Bc[g.r][2]]; };
    const F = legs.filter((g) => g.foot != null); for (const a of F.filter((g) => g.side > 0)) { const b = F.filter((g) => g.side < 0).sort((p, q) => Math.abs(p.z - a.z) - Math.abs(q.z - a.z))[0]; if (b && Math.abs(b.z - a.z) < 0.25) { const pa = pt(a), pb = pt(b); mids.push([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]); } }
    if (!mids.length) break;
    mids.sort((a, b) => a[1] - b[1]); const h = mids[0], f = mids[mids.length - 1]; let dth = 0;
    if (mids.length >= 2 && f[1] - h[1] > 0.15 * L) dth = Math.atan2(f[0] - h[0], f[1] - h[1]);
    if (Math.abs(dth) > 0.45) dth = 0;
    const cxm = mids.reduce((s, m) => s + m[0], 0) / mids.length, czm = mids.reduce((s, m) => s + m[1], 0) / mids.length;
    if (Math.abs(dth) < 0.006 && Math.abs(cxm) < 0.004 * W) break;
    // back to model space: the new point on the mirror plane and the new facing
    const nx = px + cxm * cy - czm * sy, nz = pz + cxm * sy + czm * cy, ddx = Math.sin(dth) * cy - Math.cos(dth) * sy, ddz = Math.sin(dth) * sy + Math.cos(dth) * cy;
    px = nx; pz = nz; yaw = Math.atan2(-ddx, ddz); A = analyse();
  }
  const { Vc, Bc, lo, hi, zm, W, H, L, c0, inf, sub, dom, total, cen, bal, own, limb, legs, mirror } = A;
  const notes = [], nm = (i) => (i < 0 ? '-' : name[i]);
  const tipOf = (pred) => { const cnt = new Map(); for (let v = 0; v < nv; v++) if (pred(Vc[v])) cnt.set(dom[v], (cnt.get(dom[v]) || 0) + 1); let b = -1, bc = 0; for (const [k, c] of cnt) if (c > bc) { bc = c; b = k; } return b; };

  // ---- leg chains: from the limb's root down to the bone that reaches lowest
  const legOut = [];
  for (const l of legs) {
    let leaf = -1, ly = 1e9; for (const i of order) if (isAnc(l.r, i) && !kids[i].length) { const y = Math.min(Bc[i][1], inf[i].w > 0 ? inf[i].ymin : 1e9); if (y < ly) { ly = y; leaf = i; } }
    const chain = []; for (let i = leaf; i >= 0; i = par[i]) { chain.unshift(i); if (i === l.r) break; }
    while (chain.length > 2 && Math.hypot(...[0, 1, 2].map((k) => Bc[chain[1]][k] - Bc[chain[0]][k])) < 0.04 * H && inf[chain[0]].w < inf[chain[1]].w * 0.5) chain.shift();
    legOut.push({ side: l.side, zc: l.z, chain, leaf });
  }
  // a left leg and its right twin must start at the same height: where one chain could be followed further up than the other
  // (its upper bones also hold skin of the belly), the longer one is cut down to match — both legs then move the same way
  for (const g of legOut) { const tw = legOut.filter((q) => q.side === -g.side).sort((a, b) => Math.abs(a.zc - g.zc) - Math.abs(b.zc - g.zc))[0]; if (!tw || Math.abs(tw.zc - g.zc) > 0.2) continue; const yt = Bc[tw.chain[0]][1]; while (g.chain.length > 1 && Bc[g.chain[0]][1] > Math.max(yt * 1.3, yt + 0.04 * H)) g.chain.shift(); }
  for (const g of legOut) {
    const chain = g.chain, leaf = g.leaf, yT = Bc[chain[0]][1], yE = Math.min(Bc[leaf][1], yT - 0.02 * H), at = (f, from) => { let b = -1, bd = 1e9; for (let j = from; j < chain.length; j++) { const d = Math.abs(Bc[chain[j]][1] - (yE + f * (yT - yE))); if (d < bd) { bd = d; b = j; } } return b; };
    const jb = chain.length > 1 ? at(0.5, 1) : -1, jc = jb >= 0 && jb + 1 < chain.length ? at(0.18, jb + 1) : -1;
    Object.assign(g, { a: chain[0], b: jb >= 0 ? chain[jb] : -1, c: jc >= 0 ? chain[jc] : -1, z: Bc[chain[0]][2], len: Math.max(yT, 0.05 * H) });
  }
  if (expect === 4 && legOut.length >= 3) { const zs = legOut.map((g) => g.z), mid = (Math.min(...zs) + Math.max(...zs)) / 2; for (const g of legOut) g.front = g.z > mid; } else for (const g of legOut) g.front = false;
  for (const g of legOut) g.len = Math.max(...legOut.filter((q) => q.front === g.front && q.side === g.side).map((q) => q.len));
  // everything under a leg's limb root counts as that leg, also the upper bones a trimmed chain no longer uses
  const legBones = new Set(order.filter((i) => legs.some((l) => isAnc(l.r, i)))), bearsLeg = (i) => legOut.some((g) => isAnc(i, g.a)) || legs.some((l) => isAnc(i, l.r));
  const zHind = legOut.length ? Math.min(...legOut.map((g) => g.z)) : -0.2 * L;

  // ---- tail: the chain that ends in the rearmost tip (a hanging tail does not stick out: then the rearmost small chain)
  let tail = [];
  { const t = tipOf((p) => p[2] < lo[2] - zm + 0.012 * L), lm = t >= 0 ? limb.find((l) => isAnc(l.r, t)) : null;
    if (t >= 0 && !legBones.has(t) && cen(inf[t])[2] < zHind - 0.05 * L && !(lm && lm.w > 0.025 && mirror(lm))) {
      tail = [t]; let p = par[t];
      while (p >= 0 && par[p] >= 0 && !bearsLeg(p) && cen(sub[p])[2] < zHind + 0.02 * L && sub[p].w < total * 0.3 && tail.length < 10) { tail.unshift(p); p = par[p]; }
      let q = t; while (kids[q].length) { q = kids[q].reduce((a, b) => (Bc[a][2] < Bc[b][2] ? a : b)); tail.push(q); }
    }
    if (!tail.length) {
      let best = null, bz = 1e9;
      for (const i of order) { if (kids[i].length || legBones.has(i)) continue; const ch = [i]; let p = par[i]; while (p >= 0 && par[p] >= 0 && kids[p].length === 1 && !bearsLeg(p)) { ch.unshift(p); p = par[p]; } const f = sub[ch[0]], z = f.w > 0 ? cen(f)[2] : Bc[i][2], lm2 = limb.find((l) => isAnc(l.r, i)); if (z < zHind - 0.06 * L && f.w < total * 0.06 && Math.abs(f.w > 0 ? cen(f)[0] : Bc[i][0]) < 0.2 * W && !(lm2 && mirror(lm2)) && z < bz) { bz = z; best = ch; } }
      if (best) tail = best;
    } }
  for (const l of limb) if (tail.some((t) => isAnc(l.r, t)) && l.kind !== 'leg') l.kind = 'tail';
  const tailSet = new Set(tail);

  // ---- head, neck, trunk
  let head = -1, neck = [], trunk = [];
  { let t = fix.head ? idx(fix.head) : tipOf((p) => p[2] > hi[2] - zm - 0.012 * L);
    if (t >= 0 && (legBones.has(t) || tailSet.has(t))) t = tipOf((p) => p[1] > 0.93 * H); // an upright body: the head is the top
    if (t >= 0) {
      const pathUp = []; for (let i = t; i >= 0 && par[i] >= 0 && !bearsLeg(i) && !tailSet.has(i); i = par[i]) pathUp.unshift(i);
      while (pathUp.length > 1 && !fix.head) { const e = pathUp[pathUp.length - 1]; if (sub[e].w < total * 0.025 && Math.abs(cen(sub[e])[0]) > 0.15 * (W / 2)) pathUp.pop(); else break; }
      if (pathUp.length) {
        let h = pathUp.length - 1; if (!fix.head) for (let k = pathUp.length - 1; k >= Math.max(0, pathUp.length - 3); k--) if (inf[pathUp[k]].w > inf[pathUp[h]].w) h = k;
        head = pathUp[h]; neck = pathUp.slice(Math.max(0, h - 4), h);
        let best = null;
        for (const k of kids[head]) { if (legBones.has(k)) continue; const ch = [k]; let q = k; while (kids[q].length) { q = kids[q].reduce((a, b) => (Bc[a][1] < Bc[b][1] ? a : b)); ch.push(q); } const end = Math.min(Bc[q][1], sub[k].ymin), drop = Bc[head][1] - end; if (drop > 0.22 * H && end < 0.5 * H && sub[k].w < total * 0.12 && (!best || drop > best.drop)) best = { ch, drop }; }
        if (best) trunk = best.ch;
      }
    } }
  const used = new Set([...legBones, ...tail, ...neck, ...trunk, head]);
  // ---- the rest of the one-sided parts: ears on the head, arms on the body
  const arms = [], ears = [];
  for (const l of limb) {
    if (l.kind !== 'part' || used.has(l.r) || l.w < 0.004) continue;
    if (head >= 0 && isAnc(head, l.r)) { if (l.top > 0.55) ears.push({ i: l.r, side: l.side }); }
    else if (!tail.some((t) => isAnc(t, l.r))) { const chain = [l.r]; let q = l.r; while (kids[q].length) { q = kids[q].reduce((a, b) => (sub[a].w > sub[b].w ? a : b)); chain.push(q); } arms.push({ i: l.r, side: l.side, chain, w: l.w, z: l.z }); }
  }
  // ---- skin that hangs on the wrong limb: Tripo sometimes binds a hoof to the foot bone of another leg, and the hoof then
  // stretches across the body as the two legs move apart. Such skin goes to the nearest bone of the leg it sits on.
  const fixes = [];
  { const limbRoots = legs.map((l) => l.r), limbOf = (b) => limbRoots.findIndex((r) => isAnc(r, b)), segs = limbRoots.map((r) => { const s = []; for (const i of order) if (isAnc(r, i)) { if (i !== r) s.push([par[i], Bc[par[i]], Bc[i]]); if (!kids[i].length) s.push([i, Bc[i], Bc[i]]); } return s; });
    const dseg = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2)) : 0; return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t); };
    const near = (p, k) => { let bd = 1e9, bb = -1; for (const [b, a, c] of segs[k]) { const d = dseg(p, a, c); if (d < bd) { bd = d; bb = b; } } return [bd, bb]; };
    const mates = (a, b) => legs[a].side === legs[b].side && Math.abs(legs[a].z - legs[b].z) < 0.15, lim = joints.map((_, b) => limbOf(b));
    // which leg a point belongs to along the surface: spread out from the skin that sits right on each leg's own bones
    const key = (p) => Math.round(p[0] / (L * 2e-4)) + ',' + Math.round(p[1] / (L * 2e-4)) + ',' + Math.round(p[2] / (L * 2e-4)), node = new Int32Array(nv), ids2 = new Map();
    for (let v = 0; v < nv; v++) { const k = key(Vc[v]); if (!ids2.has(k)) ids2.set(k, ids2.size); node[v] = ids2.get(k); }
    const nn = ids2.size, adj = Array.from({ length: nn }, () => []), rep2 = new Int32Array(nn).fill(-1); for (let v = 0; v < nv; v++) if (rep2[node[v]] < 0) rep2[node[v]] = v;
    for (let i = 0; i + 2 < TRI.length; i += 3) for (let e = 0; e < 3; e++) { const a = TRI[i + e], b = TRI[i + (e + 1) % 3], na = node[a], nb = node[b]; if (na === nb) continue; const d = Math.hypot(Vc[a][0] - Vc[b][0], Vc[a][1] - Vc[b][1], Vc[a][2] - Vc[b][2]); adj[na].push(nb, d); adj[nb].push(na, d); }
    const dist = new Float64Array(nn).fill(1e18), label = new Int32Array(nn).fill(-1), heap = [];
    const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (let v = 0; v < nv; v++) { let k = -1, w = 0; for (let q = 0; q < 4; q++) if (lim[VJ[v][q]] >= 0 && VW[v][q] > 0) { if (k < 0 || lim[VJ[v][q]] === k) { k = lim[VJ[v][q]]; w += VW[v][q]; } } if (k >= 0 && w > 0.6 && near(Vc[v], k)[0] < 0.04 * H && dist[node[v]] > 0) { dist[node[v]] = 0; label[node[v]] = k; push(0, node[v]); } }
    while (heap.length) { const [d, n] = pop(); if (d > dist[n]) continue; const a = adj[n]; for (let i = 0; i < a.length; i += 2) { const m = a[i], nd = d + a[i + 1]; if (nd < dist[m]) { dist[m] = nd; label[m] = label[n]; push(nd, m); } } }
    for (let v = 0; v < nv; v++) {
      const js = VJ[v], ws = VW[v], G = label[node[v]]; if (G < 0 || !js.some((b, k) => ws[k] > 0.02 && lim[b] >= 0)) continue;
      const keep = ws.slice(); let cut = false;
      // a share held by a leg other than the one this skin grows from, whose bones are far away
      for (let k = 0; k < 4; k++) { const A2 = lim[js[k]]; if (!(ws[k] > 0.02) || A2 < 0 || A2 === G || mates(A2, G)) continue; if (near(Vc[v], A2)[0] > Math.max(2 * near(Vc[v], G)[0], 0.05 * H)) { keep[k] = 0; cut = true; } }
      if (!cut) continue; const sum = keep.reduce((s, x) => s + x, 0);
      if (sum < 0.15) fixes.push([v, near(Vc[v], G)[1], 0, 0, 0, 255, 0, 0, 0]); else fixes.push([v, ...js, ...keep.map((x) => Math.round(x / sum * 255))]);
    }
    if (fixes.length) notes.push(`skin moved to its own leg: ${fixes.length} points`); }
  // ---- report
  const pairs = new Set(legOut.map((g) => (g.front ? 'F' : 'H') + (g.side > 0 ? 'L' : 'R')));
  if (pairs.size !== expect) notes.push(`legs: ${[...pairs].join(' ') || 'none'} (expected ${expect})`);
  if (head < 0) notes.push('no head');
  let low = 0, lowFree = 0; for (let v = 0; v < nv; v++) if (Vc[v][1] < 0.2 * H && Math.abs(Vc[v][0]) > 0.06 * W) { low++; if (!legBones.has(dom[v])) lowFree++; }
  if (low && lowFree / low > 0.3 && !fix.sprawl) notes.push(`low sides not on leg bones: ${(lowFree / low * 100).toFixed(0)}%`);
  const r4 = (x) => +x.toFixed(4);
  const out = { yaw: r4(yaw), c0: c0.map(r4), size: [r4(W), r4(H), r4(L)], biped: expect === 2, legs: legOut.map((g) => ({ a: g.a, b: g.b, c: g.c, side: g.side, front: g.front, len: r4(g.len), z: r4(g.z) })), head, neck, tail, trunk, ears, arms: arms.map((a) => ({ i: a.i, side: a.side })), bones: N, verts: nv, ...(fixes.length ? { fix: fixes.flat() } : {}) };
  fs.writeFileSync(path.join(ROOT, 'assets/models', id + '.rig.json'), JSON.stringify(out));
  console.log(`${id}: yaw ${(yaw * 180 / Math.PI).toFixed(0)}° L ${L.toFixed(2)} W ${W.toFixed(2)} H ${H.toFixed(2)} | legs ${legOut.map((g) => (g.front ? 'F' : 'H') + (g.side > 0 ? 'L' : 'R') + '(' + [g.a, g.b, g.c].filter((x) => x >= 0).length + ')').join(' ')} | neck ${neck.length} head ${nm(head)} | tail ${tail.length} trunk ${trunk.length} ears ${ears.length} arms ${arms.length}${notes.length ? '  !! ' + notes.join('; ') : ''}`);
  if (args.includes('--bones')) for (const i of order) console.log(`    ${'  '.repeat(Math.min(6, (function d(k) { return par[k] < 0 ? 0 : 1 + d(par[k]); })(i)))}${nm(i).padEnd(18)} w ${(inf[i].w / total * 100).toFixed(1).padStart(5)}% own ${own(i).toFixed(2).padStart(5)} sub ${bal(sub[i]).toFixed(2).padStart(5)} c ${cen(inf[i]).map((x, k) => (x / [W / 2, H, L][k]).toFixed(2)).join(',')} y ${inf[i].w > 0 && inf[i].ymin < 1e8 ? (inf[i].ymin / H).toFixed(2) + '..' + (inf[i].ymax / H).toFixed(2) : '-'} pos ${Bc[i].map((x, k) => (x / [W / 2, H, L][k]).toFixed(2)).join(',')}`);
  if (!quiet) {
    for (const l of limb) console.log(`    ${l.kind.padEnd(5)} ${nm(l.r).padEnd(18)} side ${l.side > 0 ? 'L' : 'R'} reach ${l.reach.toFixed(2)} top ${l.top.toFixed(2)} lat ${l.lat.toFixed(2)} z ${l.z.toFixed(2)} w ${(l.w * 100).toFixed(1)}%`);
    for (const g of legOut) console.log(`    leg ${g.front ? 'F' : 'H'}${g.side > 0 ? 'L' : 'R'}: ${g.chain.map(nm).join(' > ')}  [a ${nm(g.a)}, b ${nm(g.b)}, c ${nm(g.c)}]`);
    console.log(`    neck ${neck.map(nm).join(' > ') || '-'} | head ${nm(head)} | trunk ${trunk.map(nm).join(' > ') || '-'} | tail ${tail.map(nm).join(' > ') || '-'}`);
    if (ears.length || arms.length) console.log(`    ears ${ears.map((x) => nm(x.i) + (x.side > 0 ? ':L' : ':R')).join(' ') || '-'} | arms ${arms.map((x) => x.chain.map(nm).join('>')).join('  ') || '-'}`);
  }
}
for (const id of ids) await map(id).catch((e) => console.log(`${id}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`));
