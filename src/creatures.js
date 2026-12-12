// Procedural creatures: archetype builders (quadruped, biped, bird, fish), skin and fur material, procedural animation.
import * as THREE from 'three';
import { patchMaterial } from './atmos.js';
import { clamp01, lerp, sstep } from './noise.js';
import { D2R, PI, SHELLS, mix3, mul3, Rig, GB, loft, strip, grid, orb, mass, horn, limb, addEyes } from './mesh.js';

function makeBodyCol(d) {
  const s0 = d.shade ? d.shade[0] : -0.5, s1 = d.shade ? d.shade[1] : 0.15;
  return (s, sa, ca) => { let c = mix3(d.cBelly, d.cBack, sstep(s0, s1, sa)); const o = d.paint && d.paint(s, sa, ca, c); if (o) c = o; return mul3(c, 0.84 + 0.16 * sstep(-1, 0.1, sa)); };
}
function finish(gb, rig, meta, d) {
  const geo = gb.geometry(d && d._shells ? SHELLS : 0, d && d.res), bb = geo.boundingBox;
  meta.len = bb.max.z - bb.min.z; meta.h = bb.max.y; meta.w = bb.max.x - bb.min.x; meta.zc = (bb.max.z + bb.min.z) / 2; meta.minY = bb.min.y;
  return { geo, rig, meta };
}

// Three-bone wing pair along +-X with a strip surface and a tapered arm.
function addWings(gb, rig, W, x0, wy, wz, parent, d) {
  const wings = [];
  for (const s of [-1, 1]) {
    const sx = x0 * s, nm = s < 0 ? 'L' : 'R';
    const b1 = rig.add('w1' + nm, parent, sx, wy, wz), b2 = rig.add('w2' + nm, 'w1' + nm, sx + s * W.span * 0.3, wy, wz + W.span * 0.03), b3 = rig.add('w3' + nm, 'w2' + nm, sx + s * W.span * 0.62, wy, wz - W.span * 0.02);
    const rows = [], ch = W.chord, nr = ch.length;
    for (let k = 0; k < nr; k++) {
      const f = k / (nr - 1), x = sx + s * W.span * f, lz = wz + W.span * (0.03 * Math.sin(PI * f) - (W.sweep || 0) * f * f), bn = f < 0.3 ? b1 : f < 0.62 ? b2 : b3;
      rows.push({ a: [x, wy, lz], b: [x, wy - (W.droop || 0) * ch[k], lz - ch[k]], bn, bn2: f < 0.3 ? b2 : b3, w: f < 0.3 ? sstep(0.18, 0.3, f) : f < 0.62 ? sstep(0.5, 0.62, f) : 0 });
    }
    strip(gb, rows, { col: (t, e) => (W.col ? W.col(t, e) : d.cBack), mat: W.mat || 0, pw: 0 });
    loft(gb, [0, 0.3, 0.62, 0.96].map((f, k) => ({ x: sx + s * W.span * f, y: wy, z: wz + W.span * (0.03 * Math.sin(PI * f) - (W.sweep || 0) * f * f), rx: W.arm * (1 - f * 0.75), rt: W.arm * (1 - f * 0.75), rb: W.arm * (1 - f * 0.75), b: [b1, b2, b3, b3][k] })), { seg: 6, sub: 2, col: () => (W.armCol || d.cBack), pw: 0, sharp: true, side: [0, 1, 0], hard: true });
    wings.push([b1, b2, b3]);
  }
  return wings;
}
// Paddle fin / flipper with its own bone.
function addFin(gb, rig, f, parent, s, name, fc) {
  const bi = rig.add(name, parent, f.x * s, f.y, f.z), rows = [], n = 5, dn = Math.sin((f.down || 0) * D2R), ot = Math.cos((f.down || 0) * D2R), swp = f.sweep == null ? 0.5 : f.sweep;
  for (let k = 0; k <= n; k++) { const t = k / n, w = f.w * Math.sin(PI * (0.2 + t * 0.78)) * 0.5 * (1 - t * 0.3), px = (f.x + f.len * t * ot) * s, py = f.y - f.len * t * dn, pz = f.z - f.len * t * swp; rows.push({ a: [px, py, pz + w], b: [px, py, pz - w], bn: bi }); }
  strip(gb, rows, { col: f.col || fc, colB: mul3(f.col || fc, 0.85) });
  return bi;
}
function addCaudal(gb, c, zt, y0, bone, fc) {
  const rows = [], n = 8;
  for (let k = 0; k <= n; k++) {
    const t = k / n * 2 - 1, e = (t > 0 ? c.up : c.lo) * Math.abs(t) * (t > 0 ? 1 : -1), ch = c.chord * (1 - Math.abs(t) * 0.8), sw = c.sweep * Math.abs(e), z = zt + c.chord * 0.35 - sw;
    rows.push(c.type === 'h' ? { a: [e, y0, z], b: [e, y0, z - ch], bn: bone } : { a: [0, y0 + e, z], b: [0, y0 + e, z - ch], bn: bone });
  }
  strip(gb, rows, { col: fc, colB: mul3(fc, 0.8) });
}
function addDorsal(gb, f, bone, fc) {
  strip(gb, [{ a: [0, f.y - 0.02 * Math.abs(f.h), f.z + f.len * 0.5], b: [0, f.y - 0.02 * Math.abs(f.h), f.z - f.len * 0.5], bn: bone }, { a: [0, f.y + f.h * 0.6, f.z + f.len * 0.1 - f.sweep * 0.6], b: [0, f.y + f.h * 0.5, f.z - f.len * 0.45 - f.sweep * 0.3], bn: bone }, { a: [0, f.y + f.h, f.z - f.len * 0.25 - f.sweep], b: [0, f.y + f.h, f.z - f.len * 0.3 - f.sweep], bn: bone }], { col: f.col || fc, colB: f.col || fc });
}

function quadLeg(front, s, lg, H, x, z) {
  const r = lg.r, pr = lg.paw ? lg.paw[1] : r * 0.55, pl = lg.paw ? lg.paw[0] : r * 1.3, m = lg.musc == null ? 1 : lg.musc, X = x * s;
  if (lg.type === 'pillar') return { J: [[X, H, z], [X, H * 0.5, z + (front ? -0.02 : 0.04) * H], [X, H * 0.16, z], [X, pr * 0.3, z + pl * 0.12]],
    Rd: [[r * 1.1, r * 1.28 * m, r * 1.32 * m], r * 0.92, r * 0.86, [pr, pr * 1.12, pr * 0.95]], mid: { 0: { r: [r * 1.0, r * 1.08, r * 1.12] } }, cap: pr * 0.28 };
  if (lg.type === 'sprawl') { const o = lg.out == null ? H * 1.2 : lg.out, fz = (front ? 0.3 : 0.12) * o; return { J: [[X, H, z], [(x + o * 0.72) * s, H * (lg.knee == null ? 0.85 : lg.knee), z + (front ? 0.12 : -0.14) * o], [(x + o) * s, pr * 1.1, z + fz], [(x + o) * s, pr * 0.5, z + fz + pl]], Rd: [r, r * 0.72, r * 0.5, pr * 0.55] }; }
  if (front) return { J: [[X, H, z], [X, H * 0.52, z - 0.07 * H], [X, H * 0.14, z + 0.02 * H], [X, pr * 0.8, z + 0.05 * H], [X, pr * 0.5, z + 0.05 * H + pl]],
    Rd: [[r * 0.95, r * 1.25 * m, r * 1.45 * m], [r * 0.66, r * 0.7, r * 0.92], r * 0.4, pr, pr * 0.68], mid: { 0: { r: [r * 0.9, r * 1.05 * m, r * 1.28 * m] }, 1: { t: 0.38, r: [r * 0.5, r * 0.56, r * 0.64] } } };
  return { J: [[X, H, z], [X, H * 0.55, z + 0.16 * H], [X, H * 0.26, z - 0.13 * H], [X, pr * 0.8, z - 0.04 * H], [X, pr * 0.5, z - 0.04 * H + pl]],
    Rd: [[r * 1.05, r * 1.55 * m, r * 1.85 * m], [r * 0.74, r * 0.84, r * 0.95], [r * 0.42, r * 0.42, r * 0.5], pr, pr * 0.68], mid: { 0: { r: [r * 1.0, r * 1.3 * m, r * 1.62 * m] }, 1: { t: 0.35, r: [r * 0.56, r * 0.56, r * 0.86], dz: -0.012 * H }, 2: { r: [r * 0.34, r * 0.34, r * 0.37] } } };
}

// Shared head / neck / tail assembly for quadrupeds, bipeds and birds. Returns the head frame helper.
function spineParts(gb, rig, d, st, tailFrom, neckFrom, chestR) {
  const T = d.tail; let te = null;
  if (T && T.len > 0) {
    const ta = T.ang * D2R, tdz = -Math.cos(ta), tdy = -Math.sin(ta), n = T.n || 3, tby = tailFrom.y, tbz = tailFrom.z;
    for (let k = 1; k <= n; k++) rig.add('tail' + k, k === 1 ? 'hips' : 'tail' + (k - 1), 0, tby + tdy * T.len * (k - 1) / n, tbz + tdz * T.len * (k - 1) / n);
    const tipR = T.r * (T.tip == null ? 0.22 : T.tip), fl = T.flat || 1, pre = [];
    pre.push({ x: 0, y: tby + tdy * (T.len + tipR), z: tbz + tdz * (T.len + tipR), rx: tipR * 0.3, rt: tipR * 0.3 * fl, rb: tipR * 0.3 * fl, b: rig.m['tail' + n] });
    for (let k = n; k >= 1; k--) { const f = k / n, r = lerp(T.r, tipR, Math.pow(f, T.pow || 0.8)) * (1 + (T.bush || 0) * Math.sin(PI * Math.min(1, f * 1.1))); pre.push({ x: 0, y: tby + tdy * T.len * f, z: tbz + tdz * T.len * f, rx: r, rt: r * fl, rb: r * fl, b: rig.m['tail' + k] }); }
    st.unshift(...pre); te = { y: tby + tdy * T.len, z: tbz + tdz * T.len, b: rig.m['tail' + n] };
    if (T.tuft) { const tc = d.cAcc || mul3(d.cBack, 0.4), tr = [0.45, 1, 0.8, 0.15]; loft(gb, [-0.6, 0.5, 1.8, 2.6].map((f, k) => ({ x: 0, y: te.y + tdy * T.tuft * f, z: te.z + tdz * T.tuft * f, rx: T.tuft * tr[k], rt: T.tuft * tr[k], rb: T.tuft * tr[k], b: te.b })), { sub: 2, col: () => tc, pw: 0, fur: 1.6, k: T.tuft * 0.3 }); }
  }
  const nk = d.neck, na = nk.ang * D2R, ndz = Math.cos(na), ndy = Math.sin(na), nn = nk.n || 2, nby = neckFrom.y, nbz = neckFrom.z, cv = nk.curve || 0;
  const npos = (f) => ({ y: nby + ndy * nk.len * f - ndz * cv * nk.len * Math.sin(PI * f), z: nbz + ndz * nk.len * f + ndy * cv * nk.len * Math.sin(PI * f) });
  for (let k = 0; k < nn; k++) { const p = npos(k / nn); rig.add('neck' + (k + 1), k ? 'neck' + k : 'chest', 0, p.y, p.z); }
  const r0 = nk.r0 || [lerp(chestR[0], nk.r[0], 0.55), lerp(chestR[1], nk.r[1], 0.55), lerp(chestR[2], nk.r[1], 0.6)], r1 = nk.r1 || nk.r;
  st.push({ x: 0, y: nby, z: nbz, rx: r0[0], rt: r0[1], rb: r0[2] == null ? r0[1] : r0[2], b: rig.m.neck1 });
  for (let k = 1; k < nn; k++) { const p = npos(k / nn), f = k / nn; st.push({ x: 0, y: p.y, z: p.z, rx: lerp(nk.r[0], r1[0], f), rt: lerp(nk.r[1], r1[1], f), rb: lerp(nk.r[1], r1[1], f), b: rig.m['neck' + (k + 1)] }); }
  const hp = npos(1), hd = d.head, ha = hd.ang * D2R, fz = Math.cos(ha), fy = Math.sin(ha), uy = fz, uz = -fy;
  const hb = rig.add('head', 'neck' + nn, 0, hp.y, hp.z);
  const HP = (x, u, f) => [x, hp.y + uy * u + fy * f, hp.z + uz * u + fz * f];
  const hr = hd.r, sn = hd.snout, hl = hd.len, sr = sn.r, tot = hl + sn.len + sr[0] * 0.5, dr = sn.drop || 0;
  const hs = (f, rx, rt, rb, up) => { const p = HP(0, up || 0, f); st.push({ x: 0, y: p[1], z: p[2], rx, rt, rb, b: hb, hf: Math.max(0, f / tot) }); };
  hs(-hl * 0.02, lerp(r1[0], hr[0], 0.5), lerp(r1[1], hr[1], 0.5), lerp(r1[1], hr[2], 0.5));
  hs(hl * 0.4, hr[0], hr[1], hr[2]);
  hs(hl * 0.8, hr[0] * 0.92, hr[1] * 0.9, hr[2] * 0.92);
  hs(hl, lerp(hr[0], sr[0], 0.72), lerp(hr[1], sr[1], 0.72), lerp(hr[2], sr[2], 0.72), -dr * 0.3);
  hs(hl + sn.len * 0.55, sr[0] * 1.06, sr[1] * 1.04, sr[2] * 1.04, -dr * 0.7);
  hs(hl + sn.len, sr[0] * 0.92, sr[1] * 0.9, sr[2] * 0.9, -dr);
  hs(tot, sr[0] * 0.4, sr[1] * 0.4, sr[2] * 0.4, -dr * 1.05);
  // soft head shapes: jaw muscles, brow ridges, whisker pads
  const hm = hd.mass == null ? (d.bird ? 0.5 : 0.85) : hd.mass, br = hd.brow == null ? 1 : hd.brow;
  for (const s of [-1, 1]) {
    if (hm > 0) mass(gb, HP(s * hr[0] * 0.56, -hr[2] * 0.3, hl * 0.32), [hr[0] * 0.52 * hm, hr[2] * 0.62 * hm, hl * 0.4], hr[0] * 0.2, -ha);
    if (hm > 0 && br > 0) mass(gb, HP(s * hr[0] * 0.5, hr[1] * 0.74, hl * 0.6), [hr[0] * 0.3 * br, hr[1] * 0.24 * br, hl * 0.24], hr[0] * 0.12, -ha);
    if (hd.pads) mass(gb, HP(s * sr[0] * 0.52, -sr[2] * 0.12 - dr * 0.8, hl + sn.len * 0.66), [sr[0] * 0.62 * hd.pads, sr[2] * 0.62 * hd.pads, sn.len * 0.36], sr[0] * 0.25, -ha);
  }
  if (hd.nose) gb.after.push((fld) => {
    const s0 = HP(0, sr[1] * 0.15 - dr, hl + sn.len * 0.4); let t = sn.len * 0.6 + sr[0] * 0.45;
    if (fld) { const q = fld.hit(s0[0], s0[1], s0[2], 0, fy, fz, sn.len * 2 + sr[0] * 3); if (q > 0) t = q; }
    orb(gb, [0, s0[1] + fy * (t - hd.nose * 0.3) + uy * hd.nose * 0.15, s0[2] + fz * (t - hd.nose * 0.3) + uz * hd.nose * 0.15], hd.nose * 0.78, [0.02, 0.02, 0.02], 1, hb, [1.25, 0.85, 0.75]);
  });
  else if (!d.bird && hd.nostril !== 0) gb.after.push((fld) => {
    const nr = Math.max(sr[0] * 0.11, 0.0015) * (hd.nostril || 1);
    for (const s of [-1, 1]) {
      const s0 = HP(s * sr[0] * 0.3, sr[1] * 0.25 - dr, hl + sn.len * 0.55), dx = s * 0.42, dy = fy * 0.86 + uy * 0.28, dz = fz * 0.86 + uz * 0.28; let t = sn.len * 0.45;
      if (fld) { const q = fld.hit(s0[0], s0[1], s0[2], dx, dy, dz, sn.len * 2 + sr[0] * 3); if (q > 0) t = q; }
      orb(gb, [s0[0] + dx * (t - nr * 0.5), s0[1] + dy * (t - nr * 0.5), s0[2] + dz * (t - nr * 0.5)], nr, [0.025, 0.02, 0.018], 0, hb);
    }
  });
  return { hb, HP, hp, hl, hr, sn, fz, fy, uy, uz, te, ha };
}

function headExtras(gb, rig, d, H) {
  const { hb, HP, hl, hr, sn } = H, hd = d.head;
  const er = hd.eye == null ? hr[0] * 0.2 : hd.eye, ep = HP(hr[0] * (hd.eyeX == null ? 0.8 : hd.eyeX), hr[1] * (hd.eyeY == null ? 0.38 : hd.eyeY), hl * (hd.eyeZ == null ? 0.5 : hd.eyeZ));
  addEyes(gb, hb, ep, er, hd.eyeCol);
  if (hd.eyes2) addEyes(gb, hb, HP(hr[0] * 0.86, hr[1] * 0.62, hl * 0.3), er * 0.6, hd.eyeCol, 0);
  if (d.ears) {
    // cupped ears: an outer skin and an inner one a hair apart
    const e = d.ears, NR = 6, NC = 4, rnd = e.round || 0, cup = e.cup == null ? 0.4 : e.cup, cA = e.col || d.cBack, cB = e.colB || mul3(cA, 0.5);
    for (const s of [-1, 1]) {
      let ax = [s * (e.out == null ? 0.3 : e.out), 1, -(e.back == null ? 0.2 : e.back)], fd = [s * (e.face == null ? 0.6 : e.face), 0, 1];
      const al = Math.hypot(ax[0], ax[1], ax[2]); ax = [ax[0] / al, ax[1] / al, ax[2] / al];
      let rt = [ax[1] * fd[2] - ax[2] * fd[1], ax[2] * fd[0] - ax[0] * fd[2], ax[0] * fd[1] - ax[1] * fd[0]]; const rl = Math.hypot(rt[0], rt[1], rt[2]); rt = [rt[0] / rl, rt[1] / rl, rt[2] / rl];
      fd = [rt[1] * ax[2] - rt[2] * ax[1], rt[2] * ax[0] - rt[0] * ax[2], rt[0] * ax[1] - rt[1] * ax[0]];
      for (const layer of [0, 1]) {
        const P = [], off = layer ? e.len * 0.02 + 0.001 : 0;
        for (let r = 0; r <= NR; r++) {
          const t = r / NR, wh = e.w * 0.5 * lerp(Math.pow(1 - t, 0.7), Math.sqrt(Math.max(0, 1 - t * t)), rnd) * (0.7 + 0.3 * Math.sin(Math.min(1, t * 3.5) * PI / 2));
          for (let c = 0; c <= NC; c++) { const q = c / NC * 2 - 1, cu = (q * q - 1) * cup * wh + off, lt = e.len * (t - 0.12); P.push(HP(s * e.x + ax[0] * lt + rt[0] * wh * q + fd[0] * cu, e.y + ax[1] * lt + rt[1] * wh * q + fd[1] * cu, e.z + ax[2] * lt + rt[2] * wh * q + fd[2] * cu)); }
        }
        grid(gb, P, NR, NC, hb, layer ? (t, c) => mix3(cB, cA, Math.min(1, Math.pow(Math.abs(c * 2 - 1), 2.5) + t * t * 0.6)) : () => cA);
      }
    }
  }
  if (d.bigEars) {
    // big ear flaps are part of the soft body: thin slabs hanging from the side of the skull, angled away from the shoulder
    const e = d.bigEars, ph = (e.ang == null ? 36 : e.ang) * D2R;
    for (const s of [-1, 1]) {
      const hc = HP(s * hr[0] * 0.9, hr[1] * 0.3, hl * 0.22), bi = rig.add(s < 0 ? 'earL' : 'earR', 'head', hc[0], hc[1], hc[2]), th = e.w * 0.03, pts = [];
      for (let r = 0; r <= 6; r++) { const t = r / 6, w = e.w * (t < 0.3 ? lerp(0.55, 1, Math.sin(t / 0.3 * PI / 2)) : lerp(1, 0.18, Math.pow((t - 0.3) / 0.7, 1.5))); pts.push({ x: hc[0] + s * e.w * 0.03, y: hc[1] + e.h * (0.4 - t), z: hc[2], rx: th, rt: th * 1.6, rb: w, b: bi }); }
      loft(gb, pts, { sub: 2, side: [Math.cos(ph), 0, s * Math.sin(ph)], col: (q, sa) => mul3(d.cBack, 0.78 + 0.2 * sstep(-1, -0.3, sa) + 0.02), pw: 1, fur: 0, k: e.w * 0.025, cap: th, sq: true });
    }
  }
  for (const h of d.horns || []) for (const s of (h.x ? [-1, 1] : [1])) {
    const p = HP(s * h.x, h.y, h.z), q = HP(s * (h.x + h.d[0]), h.y + h.d[1], h.z + h.d[2]), dl = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) || 1;
    const c = h.curve ? (() => { const o = HP(0, 0, 0), k = HP(s * h.curve[0], h.curve[1], h.curve[2]); return [k[0] - o[0], k[1] - o[1], k[2] - o[2]]; })() : null;
    horn(gb, p, [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl, (q[2] - p[2]) / dl], h.len, h.r, hb, h.col || [0.82, 0.78, 0.66], c, h.mat == null ? 2 : h.mat, 7);
    if (h.glow) orb(gb, [p[0] + (q[0] - p[0]) / dl * h.len + (c ? c[0] * h.len : 0), p[1] + (q[1] - p[1]) / dl * h.len + (c ? c[1] * h.len : 0), p[2] + (q[2] - p[2]) / dl * h.len + (c ? c[2] * h.len : 0)], h.glow, [0.02, 0.02, 0.02], 1, hb);
  }
  if (d.trunk) {
    const t = d.trunk, n = 5, J = [], Rd = [], b = HP(0, -hr[2] * (t.y == null ? 0.25 : t.y), hl + sn.len * 0.6);
    for (let k = 0; k <= n; k++) { const f = k / n; J.push([0, b[1] - t.len * f * (1 - 0.12 * f), b[2] + t.len * (0.1 * Math.sin(PI * f) + 0.16 * f * f * f)]); Rd.push(lerp(t.r0, t.r1, Math.pow(f, 0.8))); }
    d._trunk = limb(gb, rig, 'trunk', 'head', J, Rd, { nb: n, col: () => d.cBack, seg: 9, anchor: false, pw: 1, fur: 0.3, k: t.r0 * 0.4 });
  }
  if (d.tusks) {
    const t = d.tusks;
    for (const s of [-1, 1]) {
      const b = HP(s * t.x, t.y, t.z), pts = [];
      for (let k = 0; k <= 4; k++) { const f = k / 4, rr = t.r * (1 - f * 0.85); pts.push({ x: b[0] + s * t.out * Math.sin(PI * f * 0.9) * t.len, y: b[1] - t.len * (t.down * Math.sin(PI * f * (t.arc || 0.75))) + t.len * t.up * f * f, z: b[2] + t.len * t.fwd * f * (1 - 0.25 * f), rx: rr, rt: rr, rb: rr, b: hb }); }
      loft(gb, pts, { seg: 8, sub: 3, col: () => [0.88, 0.84, 0.7], mat: 2, pw: 0, capA: false, fur: 0 });
    }
  }
  if (d.antlers) {
    const a = d.antlers, col = [0.5, 0.4, 0.28];
    for (const s of [-1, 1]) {
      const b = HP(s * hr[0] * 0.5, hr[1] * 0.9, hl * 0.15), beam = [];
      for (let k = 0; k <= 4; k++) { const f = k / 4; beam.push([b[0] + s * a.spread * (f * 0.7 + 0.3 * f * f), b[1] + a.len * (f * 0.95 - 0.12 * f * f), b[2] - a.len * 0.38 * f + a.len * 0.22 * f * f]); }
      loft(gb, beam.map((p, k) => ({ x: p[0], y: p[1], z: p[2], rx: a.r * (1 - k * 0.19), rt: a.r * (1 - k * 0.19), rb: a.r * (1 - k * 0.19), b: hb })), { seg: 6, sub: 2, col: () => col, mat: 2, pw: 0, fur: 0 });
      for (let k = 0; k < 4; k++) { const p = beam[k]; horn(gb, p, [s * 0.18, 0.62, 0.76], a.len * (0.42 - k * 0.07), a.r * 0.62, hb, col, [0, 0.25, -0.15], 2, 5); }
    }
  }
  if (d.teeth) {
    const n = d.teeth, tl = sn.r[2] * (d.teethLen || 0.55);
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const f = (k + 0.5) / n, p = HP(s * lerp(hr[0] * 0.7, sn.r[0] * 0.75, f), -lerp(hr[2], sn.r[2], f) * 0.62 - (sn.drop || 0) * f, hl * 0.45 + (hl * 0.55 + sn.len) * f); horn(gb, p, [0, -1, 0.05], tl, tl * 0.3, hb, [0.92, 0.9, 0.82], null, 2, 4); }
  }
}

function buildQuad(d) {
  const gb = new GB(), rig = new Rig(), L = d.L, hz = -L / 2, sz = L / 2, hipH = d.hipH, shH = d.shH, hip = d.hip, chest = d.chest;
  const belly = d.bellyR || [(hip[0] + chest[0]) * 0.53, (hip[1] + chest[1]) * 0.5, (hip[2] + chest[2]) * 0.54];
  rig.add('root', null, 0, (hipH + shH) / 2, 0); rig.add('hips', 'root', 0, hipH, hz); rig.add('chest', 'root', 0, shH, sz);
  const st = [];
  if (!(d.tail && d.tail.len > 0)) st.push({ x: 0, y: hipH, z: hz - hip[0] * 0.95, rx: hip[0] * 0.25, rt: hip[1] * 0.25, rb: hip[2] * 0.25, b: rig.m.hips });
  else st.push({ x: 0, y: hipH + hip[1] * (d.tail.up == null ? 0.2 : d.tail.up), z: hz - hip[0] * 0.8, rx: d.tail.r * 1.12, rt: d.tail.r * 1.12 * (d.tail.flat || 1), rb: d.tail.r * 1.12 * (d.tail.flat || 1), b: rig.m.hips });
  st.push({ x: 0, y: hipH - hip[1] * 0.06, z: hz - hip[0] * 0.45, rx: hip[0] * 0.84, rt: hip[1] * 0.88, rb: hip[2] * 0.82, b: rig.m.hips });
  st.push({ x: 0, y: hipH, z: hz, rx: hip[0], rt: hip[1], rb: hip[2], b: rig.m.hips });
  for (const bk of d.back || [[0.5, 0, belly[0], belly[1], belly[2]]]) st.push({ x: 0, y: lerp(hipH, shH, bk[0]) + bk[1], z: lerp(hz, sz, bk[0]), rx: bk[2], rt: bk[3], rb: bk[4], b: bk[0] < 0.3 ? rig.m.hips : bk[0] > 0.7 ? rig.m.chest : rig.m.root });
  st.push({ x: 0, y: shH, z: sz, rx: chest[0], rt: chest[1], rb: chest[2], b: rig.m.chest });
  const H = spineParts(gb, rig, d, st, { y: hipH + hip[1] * (d.tail && d.tail.up != null ? d.tail.up : 0.2), z: hz - hip[0] * 0.8 }, { y: shH + chest[1] * (d.neck.y == null ? 0.3 : d.neck.y), z: sz + chest[0] * (d.neck.z == null ? 0.4 : d.neck.z) }, chest);
  const col = makeBodyCol(d), tf = d.tail && d.tail.bush ? 1.8 : 1, fk = d.furK == null ? 1 : d.furK;
  loft(gb, st, { seg: d.seg || 18, sub: 4, col, fur: (s, sa) => fk * (s.hf >= 0 ? Math.max(0.1, 0.6 - s.hf * 0.65) : s.z < hz - hip[0] * 0.7 ? tf : 1) * (sa < -0.6 ? 0.75 : 1) });
  const midY = (hipH + shH) / 2, fc = d.cFin || mul3(d.cBack, 0.8);
  if (d.mane) {
    const m = d.mane, nb = { y: shH + chest[1] * 0.3, z: sz + chest[0] * 0.2 }, mh = m.head == null ? 1 : m.head, e = H.HP(0, 0, H.hl * (m.z == null ? 0.25 : m.z)), mid = { y: (nb.y + e[1]) / 2, z: (nb.z + e[2]) / 2 }, mc = () => m.col;
    loft(gb, [{ x: 0, y: shH, z: sz - chest[0] * 0.3, rx: chest[0] * 0.8, rt: chest[1] * 0.85, rb: chest[2] * 0.7, b: rig.m.chest }, { x: 0, y: nb.y, z: nb.z, rx: chest[0] * m.r, rt: chest[1] * m.r, rb: chest[2] * m.r * 0.95, b: rig.m.neck1 },
      { x: 0, y: mid.y, z: mid.z, rx: H.hr[0] * m.r * 1.5, rt: H.hr[1] * m.r * 1.6, rb: H.hr[2] * m.r * 1.6, b: rig.m.neck2 || rig.m.neck1 }, { x: 0, y: e[1], z: e[2], rx: H.hr[0] * 1.32 * mh, rt: H.hr[1] * 1.4 * mh, rb: H.hr[2] * 1.3 * mh, b: H.hb }], { sub: 3, col: mc, pw: 1, fur: m.fur || 4, k: chest[0] * 0.25, cap: chest[0] * 0.2 });
  }
  if (d.frill) {
    const R = d.frill.r, c = H.HP(0, H.hr[1] * 0.3 + 0.48 * R, -H.hl * 0.05 - 0.36 * R), o = H.HP(0, 0, 0), t1 = H.HP(0, 0.6, 0.8), tx = [t1[0] - o[0], t1[1] - o[1], t1[2] - o[2]], fcol = d.frill.col || d.cBack;
    const fs = (tau, rx, rt, rb) => ({ x: 0, y: c[1] + tx[1] * tau, z: c[2] + tx[2] * tau, rx, rt, rb, b: H.hb });
    loft(gb, [fs(-0.14 * R, R * 0.3, R * 0.3, R * 0.2), fs(-0.06 * R, R * 0.96, R, R * 0.5), fs(0.02 * R, R, R * 1.04, R * 0.5), fs(0.09 * R, R * 0.4, R * 0.4, R * 0.2)], { sub: 2, col: (s, sa) => mix3(mul3(fcol, 0.8), d.frill.rim || fcol, sstep(0.55, 0.95, Math.abs(sa))), pw: 1, fur: 0, cap: R * 0.05, k: R * 0.12 });
  }
  headExtras(gb, rig, d, H);
  if (d.shell) {
    const s = d.shell, sc = () => s.col;
    loft(gb, [[-0.62, 0.3], [-0.42, 0.85], [0, 1], [0.38, 0.9], [0.6, 0.35]].map(([f, k]) => ({ x: 0, y: midY + belly[1] * 0.15, z: f * L, rx: belly[0] * 1.2 * k, rt: belly[1] * 1.45 * k, rb: belly[1] * 0.15 * k, b: f < -0.3 ? rig.m.hips : f > 0.3 ? rig.m.chest : rig.m.root })), { sub: 3, col: (q, sa) => mul3(s.col, 0.75 + 0.3 * sstep(-0.2, 0.8, sa)), pw: 1, fur: 0, k: belly[0] * 0.08 });
  }
  if (d.scutes) for (let k = 0; k < d.scutes; k++) for (const s of [-1, 1]) { const f = k / (d.scutes - 1), z = lerp(hz - hip[0] * 0.5, sz, f), y = lerp(hipH, shH, f) + belly[1] * 0.92; horn(gb, [s * belly[0] * 0.3, y, z], [0, 1, -0.25], belly[1] * 0.28, belly[0] * 0.13, f < 0.3 ? rig.m.hips : f > 0.7 ? rig.m.chest : rig.m.root, mul3(d.cBack, 0.7), null, 0, 5); }
  if (d.nodes) for (let k = 0; k < d.nodes; k++) { const f = (k + 0.5) / d.nodes, z = lerp(hz, sz, f), top = lerp(hip[1], chest[1], f); orb(gb, [0, lerp(hipH, shH, f) + top * 0.98, z], Math.max(chest[0] * 0.11, 0.004), [0.02, 0.02, 0.02], 1, f < 0.3 ? rig.m.hips : f > 0.7 ? rig.m.chest : rig.m.root); }
  if (d.dorsal) addDorsal(gb, { z: d.dorsal.z == null ? 0 : d.dorsal.z, y: midY + belly[1] * 0.95, h: d.dorsal.h, len: d.dorsal.len, sweep: d.dorsal.sweep, col: d.dorsal.col }, rig.m.root, fc);
  if (d.caudal && H.te) addCaudal(gb, d.caudal, H.te.z, H.te.y, H.te.b, d.caudal.col || fc);
  const wings = d.wings ? addWings(gb, rig, d.wings, chest[0] * 0.55, shH + chest[1] * 0.78, sz - L * 0.14, 'chest', d) : null, fins = [];
  for (const f of d.flippers || []) for (const s of [-1, 1]) fins.push({ b: addFin(gb, rig, f, f.z > 0 ? 'chest' : 'hips', s, 'fin' + fins.length, f.col || fc), side: s, row: true, front: f.z > 0 });
  const legs = [], lc = d.cLeg || d.cBack, legCol = (s) => (d.cFoot && s.u > 0.72 ? d.cFoot : mix3(d.cBack, lc, clamp01(s.u * 2.2)));
  for (const front of [true, false]) {
    const lg = front ? d.legF : d.legH, H0 = front ? shH - chest[2] * (lg.top == null ? 0.42 : lg.top) : hipH - hip[2] * (lg.top == null ? 0.38 : lg.top), z = front ? sz - L * 0.05 : hz + L * 0.07;
    for (const s of [-1, 1]) {
      const q = quadLeg(front, s, lg, H0, lg.x, z);
      const bi = limb(gb, rig, (front ? 'lf' : 'lh') + (s < 0 ? 'L' : 'R'), front ? 'chest' : 'hips', q.J, q.Rd, { col: legCol, fb: lg.fb, flat: lg.flat, mid: q.mid, cap: q.cap, fur: fk === 1 ? null : (q2) => fk * (0.75 - 0.6 * q2.u), seg: lg.seg || 10, inx: lg.type === 'sprawl' ? 0.7 : 0.82, iny: lg.type === 'sprawl' ? 0 : 0.5, side: lg.type === 'sprawl' ? [0, 0, 1] : null });
      legs.push({ u: bi[0], l: bi[1], f: bi.length > 2 ? bi[2] : -1, front, side: s, sprawl: lg.type === 'sprawl', len: H0 });
      const e = q.J[q.J.length - 1], lb = bi[bi.length - 1], pr = lg.paw ? lg.paw[1] : lg.r * 0.55;
      if (lg.claws) for (let k = -1; k <= 1; k++) horn(gb, [e[0] + k * pr * 0.55, e[1] * 0.9, e[2] - (lg.paw ? lg.paw[0] : pr) * 0.15], [k * 0.15, -0.12, 1], lg.claws, lg.claws * 0.32, lb, [0.15, 0.13, 0.11], null, 2, 4);
      else if (lg.toes !== 0 && lg.type !== 'pillar' && !d.cFoot) for (let k = -1; k <= 1; k++) mass(gb, [e[0] + k * pr * 0.62, pr * 0.42, e[2] - pr * 0.1 + (k ? 0 : pr * 0.22)], [pr * 0.44, pr * 0.38, pr * 0.58], pr * 0.1);
      else if (lg.type === 'pillar') for (let k = -1; k <= 1; k++) orb(gb, [e[0] + k * pr * 0.6, pr * 0.2, e[2] + pr * 0.98 - Math.abs(k) * pr * 0.22], pr * 0.24, [0.75, 0.72, 0.62], 2, lb, [1, 0.8, 0.7]);
    }
  }
  return finish(gb, rig, { kind: 'quad', legs, tailN: d.tail && d.tail.len > 0 ? d.tail.n || 3 : 0, neckN: d.neck.n || 2, trunk: d._trunk || null, legLen: Math.min(shH, hipH), gait: d.gait || 'walk', wings, fins, tailFin: d.caudal ? d.caudal.type : null, flapAmp: d.flapAmp || 0.85, glide: d.glide || 0.4 }, d);
}

function buildBiped(d) {
  const gb = new GB(), rig = new Rig(), ba = (d.bodyAng || 0) * D2R, hipH = d.hipH, L = d.L, cz = Math.cos(ba) * L, cy = hipH + Math.sin(ba) * L, hip = d.hip, chest = d.chest;
  rig.add('root', null, 0, hipH, 0); rig.add('hips', 'root', 0, hipH, 0); rig.add('chest', 'root', 0, cy, cz);
  const st = [], bz = -Math.cos(ba), by = -Math.sin(ba);
  if (!(d.tail && d.tail.len > 0)) st.push({ x: 0, y: hipH + by * hip[0] * 0.9, z: bz * hip[0] * 0.9, rx: hip[0] * 0.3, rt: hip[1] * 0.3, rb: hip[2] * 0.3, b: rig.m.hips });
  else st.push({ x: 0, y: hipH + by * hip[0] * 0.75 + hip[1] * 0.1, z: bz * hip[0] * 0.75, rx: d.tail.r * 1.1, rt: d.tail.r * 1.1, rb: d.tail.r * 1.1, b: rig.m.hips });
  st.push({ x: 0, y: hipH, z: 0, rx: hip[0], rt: hip[1], rb: hip[2], b: rig.m.hips });
  const mr = d.midR || [(hip[0] + chest[0]) * 0.5, (hip[1] + chest[1]) * 0.5, (hip[2] + chest[2]) * 0.52];
  st.push({ x: 0, y: (hipH + cy) / 2, z: cz / 2, rx: mr[0], rt: mr[1], rb: mr[2], b: rig.m.root });
  st.push({ x: 0, y: cy, z: cz, rx: chest[0], rt: chest[1], rb: chest[2], b: rig.m.chest });
  const H = spineParts(gb, rig, d, st, { y: hipH + by * hip[0] * 0.75 + hip[1] * 0.1, z: bz * hip[0] * 0.75 }, { y: cy + Math.sin(ba) * chest[0] * 0.4 + chest[1] * 0.25 * Math.cos(ba), z: cz + Math.cos(ba) * chest[0] * 0.4 }, chest);
  loft(gb, st, { seg: d.seg || 18, sub: 4, col: makeBodyCol(d), fur: (s) => (s.hf >= 0 ? 0.3 : 1) });
  headExtras(gb, rig, d, H);
  const legs = [], lg = d.leg, H0 = hipH - hip[2] * 0.35, r = lg.r, pr = lg.paw[1], pl = lg.paw[0], lc = d.cLeg || d.cBack, up = lg.upright || 0;
  for (const s of [-1, 1]) {
    const x = lg.x * s, J = [[x, H0, 0], [x, H0 * 0.56, 0.2 * H0 * (1 - up)], [x, H0 * 0.24, -0.16 * H0 * (1 - up)], [x, pr * 0.8, -0.02 * H0], [x, pr * 0.5, -0.02 * H0 + pl]];
    const bi = limb(gb, rig, 'lh' + (s < 0 ? 'L' : 'R'), 'hips', J, [r * 1.3, r * 0.82, r * 0.42, pr, pr * 0.6], { col: (q) => (d.cFoot && q.u > 0.7 ? d.cFoot : mix3(d.cBack, lc, clamp01(q.u * 2))), fb: [1, 1.25], seg: 10 });
    legs.push({ u: bi[0], l: bi[1], f: bi[2], front: false, side: s, sprawl: false, len: H0 });
    if (lg.claws) for (let k = -1; k <= 1; k++) { horn(gb, [x + k * pr * 0.7, pr * 0.5, -0.02 * H0 + pl * 0.35], [k * 0.28, -0.02, 1], pl * 0.75, pr * 0.42, bi[2], d.cFoot || lc, null, 0, 6); horn(gb, [x + k * pr * 0.7 + k * 0.28 * pl * 0.7, pr * 0.45, -0.02 * H0 + pl * 1.05], [k * 0.2, -0.25, 1], lg.claws, lg.claws * 0.3, bi[2], [0.14, 0.12, 0.1], null, 2, 4); }
  }
  const arms = [];
  if (d.arm) {
    const a = d.arm;
    for (const s of [-1, 1]) {
      const x = chest[0] * 0.85 * s, y0 = cy - chest[2] * 0.45, z0 = cz + chest[0] * 0.15;
      const bi = limb(gb, rig, 'arm' + (s < 0 ? 'L' : 'R'), 'chest', [[x, y0, z0], [x * 1.08, y0 - a.len * 0.5, z0 + a.len * 0.12], [x * 1.05, y0 - a.len * 0.72, z0 + a.len * 0.55], [x, y0 - a.len * 0.8, z0 + a.len * 0.75]], [a.r, a.r * 0.75, a.r * 0.55, a.r * 0.3], { col: () => lc, seg: 7, nb: 2 });
      arms.push(bi[0]);
      if (a.claws) for (let k = -1; k <= 1; k++) horn(gb, [x + k * a.r * 0.5, y0 - a.len * 0.8, z0 + a.len * 0.75], [k * 0.3, -0.5, 0.8], a.claws, a.claws * 0.3, bi[1], [0.14, 0.12, 0.1], null, 2, 4);
    }
  }
  const flp = [];
  if (d.flipper) {
    const f = d.flipper;
    for (const s of [-1, 1]) {
      const x = chest[0] * 0.95 * s, y0 = cy - chest[2] * 0.1, z0 = cz - chest[0] * 0.1, bi = rig.add('fl' + (s < 0 ? 'L' : 'R'), 'chest', x, y0, z0), rows = [];
      for (let k = 0; k <= 4; k++) { const t = k / 4, w = f.w * Math.sin(PI * (0.18 + t * 0.8)) * 0.5; rows.push({ a: [x + s * f.len * t * 0.25, y0 - f.len * t, z0 + w], b: [x + s * f.len * t * 0.25, y0 - f.len * t, z0 - w], bn: bi }); }
      strip(gb, rows, { col: d.cBack, colB: d.cBack });
      flp.push(bi);
    }
  }
  return finish(gb, rig, { kind: 'biped', legs, arms, flippers: flp, tailN: d.tail && d.tail.len > 0 ? d.tail.n || 3 : 0, neckN: d.neck.n || 2, legLen: hipH, waddle: d.waddle || 0, bodyAng: ba }, d);
}

function buildBird(d) {
  const gb = new GB(), rig = new Rig(), L = d.L, br = d.body, y0 = d.legLen + br[2] * 0.8;
  rig.add('root', null, 0, y0, 0); rig.add('hips', 'root', 0, y0, -L * 0.3); rig.add('chest', 'root', 0, y0, L * 0.25);
  const st = [{ x: 0, y: y0, z: -L * 0.62, rx: br[0] * 0.25, rt: br[1] * 0.25, rb: br[2] * 0.2, b: rig.m.hips }, { x: 0, y: y0, z: -L * 0.3, rx: br[0] * 0.8, rt: br[1] * 0.8, rb: br[2] * 0.8, b: rig.m.hips },
    { x: 0, y: y0, z: 0, rx: br[0], rt: br[1], rb: br[2], b: rig.m.root }, { x: 0, y: y0 + br[1] * 0.1, z: L * 0.28, rx: br[0] * 0.9, rt: br[1] * 0.9, rb: br[2] * 0.95, b: rig.m.chest }];
  const dd = Object.assign({}, d, { tail: null, mouth: false, bird: true });
  const H = spineParts(gb, rig, dd, st, null, { y: y0 + br[1] * 0.35, z: L * 0.42 }, [br[0] * 0.9, br[1] * 0.9, br[2] * 0.9]);
  loft(gb, st, { seg: 14, sub: 4, col: makeBodyCol(dd), fur: 0 });
  const bk = d.beak, bp = H.HP(0, -(bk.y || 0), H.hl + H.sn.len * 0.6), o = H.HP(0, 0, 0), f1 = H.HP(0, 0, 1), fd = [0, f1[1] - o[1], f1[2] - o[2]];
  horn(gb, bp, fd, bk.len, bk.r, H.hb, bk.col, bk.hook ? [0, -bk.hook, 0] : null, 2, 8);
  if (d.crest) { const c = d.crest, p = H.HP(0, H.hr[1] * 0.5, H.hl * 0.2), b1 = H.HP(0, 0.35, -1), bd = [0, b1[1] - o[1], b1[2] - o[2]], pts = []; for (let k = 0; k <= 3; k++) { const t = k / 3; pts.push({ x: 0, y: p[1] + bd[1] * c.len * t, z: p[2] + bd[2] * c.len * t, rx: c.w * (1 - t * 0.8), rt: c.h * (1 - t * 0.85), rb: c.h * (1 - t * 0.85), b: H.hb }); } loft(gb, pts, { seg: 6, sub: 2, col: () => c.col || d.cBack, pw: 0, capA: false, fur: 0 }); }
  headExtras(gb, rig, d, H);
  const wings = addWings(gb, rig, d.wing, br[0] * 0.6, y0 + br[1] * 0.45, L * 0.2, 'chest', d);
  let tailB = -1;
  if (d.fan) { const f = d.fan; tailB = rig.add('tail1', 'hips', 0, y0, -L * 0.55); const rows = []; for (let k = 0; k <= 4; k++) { const t = k / 4 * 2 - 1; rows.push({ a: [t * br[0] * 0.3, y0 + 0.01, -L * 0.5], b: [t * f.w * 0.5, y0 - 0.02 * Math.abs(t), -L * 0.5 - f.len * (1 - 0.25 * t * t)], bn: tailB }); } strip(gb, rows, { col: (t, e) => (f.col ? f.col(t, e) : d.cBack) }); }
  const legs = [], lc = d.cLeg || [0.5, 0.42, 0.2];
  for (const s of [-1, 1]) {
    const x = br[0] * 0.5 * s, lt = y0 - br[2] * 0.7, z = -L * 0.08, fr = d.legR || 0.012, fl = d.foot || d.legLen * 0.5;
    const bi = limb(gb, rig, 'lh' + (s < 0 ? 'L' : 'R'), 'hips', [[x, lt, z], [x, lt * 0.5, z + 0.05 * lt], [x, fr, z], [x, fr * 0.7, z + fl]], [fr * 2.6, fr * 1.1, fr, fr * 0.8], { col: (q) => (q.u < 0.3 ? d.cBelly : lc), seg: 6, nb: 2, iny: 0.2, fur: 0, hard: true, pw: 0 });
    legs.push({ u: bi[0], l: bi[1], f: -1, front: false, side: s, sprawl: false, len: lt });
    for (const k of [-1, 1]) horn(gb, [x, fr, z], [k * 0.5, 0, 0.86], fl * 0.9, fr * 0.8, bi[1], lc, null, 2, 4);
  }
  return finish(gb, rig, { kind: 'bird', legs, wings, tailB, neckN: d.neck.n || 2, tailN: 0, legLen: d.legLen, stand: (d.stand == null ? 35 : d.stand) * D2R, flapAmp: d.flapAmp || 0.9, glide: d.glide || 0.3 }, d);
}

function buildFish(d) {
  const gb = new GB(), rig = new Rig(), S = d.st, zs = S.map((s) => s[0]), zmin = Math.min(...zs), zmax = Math.max(...zs);
  rig.add('root', null, 0, 0, d.rootZ == null ? zmax * 0.3 : d.rootZ);
  const sp = d.spine, nkz = d.neckZ || [];
  sp.forEach((z, k) => rig.add('s' + (k + 1), k ? 's' + k : 'root', 0, 0, z));
  nkz.forEach((z, k) => rig.add('n' + (k + 1), k ? 'n' + k : 'root', 0, d.neckY ? d.neckY(z) : 0, z));
  const boneAt = (z) => { let b = rig.m.root; for (let k = 0; k < sp.length; k++) if (z <= sp[k]) b = rig.m['s' + (k + 1)]; for (let k = 0; k < nkz.length; k++) if (z >= nkz[k]) b = rig.m['n' + (k + 1)]; return b; };
  const headB = nkz.length ? rig.m['n' + nkz.length] : rig.m.root, dd = Object.assign({ mouth: false }, d);
  const mz0 = d.mouthZ || zmax - (zmax - zmin) * 0.12, hz0 = (mz0 - 0.45 * zmax) / 0.55;
  loft(gb, S.map((s) => ({ x: 0, y: s[1], z: s[0], rx: s[2], rt: s[3], rb: s[4], b: boneAt(s[0]), hf: mz0 > zmax || s[0] < hz0 ? null : (s[0] - hz0) / (zmax - hz0) })), { sub: 4, fur: 0, col: makeBodyCol(dd) });
  const fc = d.cFin || mul3(d.cBack, 0.8), tailBone = rig.m['s' + sp.length];
  if (d.caudal) addCaudal(gb, d.caudal, zmin, 0, tailBone, fc);
  for (const f of d.dorsal || []) addDorsal(gb, f, boneAt(f.z), fc);
  const fins = [];
  for (const f of d.fins || []) for (const s of [-1, 1]) fins.push({ b: addFin(gb, rig, f, rig.b[boneAt(f.z)].name, s, 'fin' + fins.length, fc), side: s, row: !!f.row, front: f.z > 0 });
  const eye = d.eye; addEyes(gb, headB, [eye[0], eye[1], eye[2]], eye[3], eye[4]);
  if (d.teeth) { const t = d.teeth; for (let k = 0; k < t.n; k++) for (const s of [-1, 1]) { const f = k / (t.n - 1); horn(gb, [s * lerp(t.x0, t.x1, f), t.y, lerp(t.z0, t.z1, f)], [0, -1, 0], t.len, t.len * 0.3, headB, [0.92, 0.9, 0.84], null, 2, 4); } }
  return finish(gb, rig, { kind: 'fish', spineN: sp.length, neckN: nkz.length, fins, vertical: d.caudal ? d.caudal.type === 'h' : false, tailN: 0, legs: [], legLen: 0.3 }, d);
}

const BUILDERS = { quad: buildQuad, biped: buildBiped, bird: buildBird, fish: buildFish };
const cache = new Map();
export function buildSpec(sp) {
  sp.model._shells = sp.skin && sp.skin.fur ? 1 : 0;
  const s = BUILDERS[sp.arche](sp.model); s.sp = sp; s.shells = sp.model._shells ? SHELLS : 0; s.mat = makeCreatureMaterial(sp); return s;
}
export function getSpec(sp) { let s = cache.get(sp.id); if (!s) { s = buildSpec(sp); cache.set(sp.id, s); } return s; }

const SYMB_COL = new THREE.Color(0.1, 0.9, 0.8);
export function makeCreatureMaterial(sp) {
  const m = sp.skin || {}, fx = new THREE.Vector4(0, 0, 0, 0), fur = m.fur || [0, 100, 0, 0];
  const u = { uPat: { value: new THREE.Vector4(m.pat || 0, m.scale || 1, m.str == null ? 0.6 : m.str, m.bump == null ? 0.5 : m.bump) }, uPatCol: { value: new THREE.Color().setRGB(...(m.col || [0.05, 0.04, 0.03]), THREE.SRGBColorSpace) }, uFxA: { value: fx }, uSymbCol: { value: SYMB_COL },
    uFur: { value: new THREE.Vector4(fur[0], fur[1], fur[2] || 0, m.rim == null ? (fur[0] > 0 ? 0.5 : 0.08) : m.rim) }, uMouth: { value: sp.arche === 'bird' || sp.model.mouth === false ? 0 : 1 } };
  const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: m.rough == null ? 0.78 : m.rough, metalness: 0, side: THREE.DoubleSide }), {
    key: 'creature', uniforms: u,
    vPars: 'attribute vec2 aMat; attribute float aFur; attribute vec2 aHead; varying vec2 vSkinUv; varying vec2 vMatP; varying float vShell; varying float vFurF; varying vec2 vHead; uniform vec4 uFur;\n',
    // fur layers are instances of the same mesh; the layer index picks how far the skin is pushed out
    vBegin: `float si_ = float(gl_InstanceID); float sh_ = si_ < 0.5 ? 0.0 : (si_ < 3.5 ? si_ * 2.0 : si_ * 2.0 - 7.0) / 6.0;
float fl_ = sh_ * aFur * uFur.x; transformed += objectNormal * fl_; transformed.y -= sh_ * fl_ * uFur.z; transformed.z -= sh_ * fl_ * uFur.z * 0.6;\n`,
    vEnd: 'vSkinUv = uv; vMatP = aMat; vShell = sh_; vFurF = aFur; vHead = aHead;\n',
    fPars: 'varying vec2 vSkinUv; varying vec2 vMatP; varying float vShell; varying float vFurF; varying vec2 vHead; uniform vec4 uPat; uniform vec3 uPatCol; uniform vec4 uFxA; uniform vec3 uSymbCol; uniform vec4 uFur; uniform float uMouth;\n',
    fRough: 'float roughnessFactor = roughness; if (vMatP.x > 0.5) roughnessFactor = vMatP.x < 1.5 ? 0.06 : (vMatP.x < 2.5 ? 0.38 : roughness);\n',
    fNormal: /* glsl */`
{
  // where the skin parametrisation jumps (creases, limb joints) a triangle smears the pattern: fade it out there
  float ok_ = 1.0 - smoothstep(2.2, 4.0, length(fwidth(vSkinUv)) / (length(fwidth(vViewPosition)) + 1e-7));
  if (vShell > 0.001) {
    if (vFurF < 0.011) discard;
    vec2 fu_ = vSkinUv * uFur.y; float fh_ = fract(sin(dot(floor(fu_), vec2(12.9898, 78.233))) * 43758.5453);
    float fd_ = length(fract(fu_) - 0.5); float aa_ = max(clamp(fwidth(fu_.x) * 1.4, 0.0, 1.0), 1.0 - ok_);
    if (mix(fh_ * (1.0 - fd_ * 1.3), 0.62, aa_) < vShell * 0.8 + 0.1) discard;
    diffuseColor.rgb *= mix(0.7, 1.12, vShell) * (0.9 + 0.2 * fh_);
  } else if (uFur.x > 0.0 && vFurF > 0.05) diffuseColor.rgb *= 0.88;
  if (vHead.x > 0.36 && uMouth > 0.5) {
    float mw_ = fwidth(vHead.y) * 1.3 + 0.03;
    float ml_ = (1.0 - smoothstep(mw_ * 0.45, mw_, abs(vHead.y + 0.44 - 0.1 * smoothstep(0.45, 0.62, vHead.x)))) * smoothstep(0.4, 0.47, vHead.x) * (1.0 - smoothstep(0.955, 0.985, vHead.x));
    diffuseColor.rgb *= 1.0 - 0.8 * ml_;
  }
  float skin_ = step(vMatP.x, 0.5); float pw_ = vMatP.y * ok_;
  vec2 suv_ = vSkinUv * uPat.y;
  float cF_ = texture2D(uNoiseTex, suv_ * 2.1).b; float cN_ = texture2D(uNoiseTex, suv_ * 0.37).r;
  float pat_ = 0.0; float bh_ = cF_; int pt_ = int(uPat.x + 0.5);
  if (pt_ == 1) { float b_ = texture2D(uNoiseTex, suv_ * 0.95).g; pat_ = smoothstep(0.55, 0.59, b_) * (1.0 - smoothstep(0.65, 0.69, b_)); diffuseColor.rgb *= mix(1.0, 0.72, smoothstep(0.67, 0.71, b_) * pw_ * skin_); }
  else if (pt_ == 2) { pat_ = smoothstep(0.52, 0.78, sin(vSkinUv.x * uPat.y * 9.0 + cN_ * 5.0) * 0.5 + 0.5); }
  else if (pt_ == 3) { vec2 g_ = suv_ * 14.0; float fa_ = 1.0 - smoothstep(0.16, 0.45, max(fwidth(g_.x), fwidth(g_.y))); g_.x += step(1.0, mod(g_.y, 2.0)) * 0.5; vec2 f_ = fract(g_) - 0.5; bh_ = mix(0.5, smoothstep(0.25, 0.04, dot(f_, f_)), fa_); pat_ = (1.0 - bh_) * 0.5; }
  else if (pt_ == 4) { float fr_ = fract(vSkinUv.x * uPat.y * 5.0 + cF_ * 0.5); bh_ = fr_; pat_ = (1.0 - fr_) * 0.55; }
  else if (pt_ == 5) { float w_ = texture2D(uNoiseTex, vec2(suv_.x * 3.0, suv_.y * 0.5)).r * 0.6 + texture2D(uNoiseTex, vec2(suv_.x * 0.6, suv_.y * 2.5) + 0.3).g * 0.4; bh_ = w_; pat_ = smoothstep(0.5, 0.36, w_) * 0.55; }
  else if (pt_ == 6) { float f_ = texture2D(uNoiseTex, vec2(suv_.x * 0.6, suv_.y * 6.0)).a; bh_ = f_; pat_ = smoothstep(0.56, 0.3, f_) * 0.7; }
  diffuseColor.rgb *= mix(1.0, mix(0.84, 1.1, cF_), skin_);
  diffuseColor.rgb = mix(diffuseColor.rgb, uPatCol, clamp(pat_ * uPat.z * pw_ * skin_, 0.0, 1.0));
  float bs_ = uPat.w * skin_ * ok_ * (0.25 + 0.75 * vMatP.y) * 0.022 / uPat.y * (uFur.x > 0.0 ? 0.3 : 1.0);
  vec3 sx_ = dFdx(-vViewPosition), sy_ = dFdy(-vViewPosition);
  vec3 r1_ = cross(sy_, normal), r2_ = cross(normal, sx_); float det_ = dot(sx_, r1_);
  vec3 gr_ = sign(det_) * (dFdx(bh_) * r1_ + dFdy(bh_) * r2_);
  normal = normalize(abs(det_) * normal - gr_ * bs_);
}
`,
    fEmissive: /* glsl */`
float rim_ = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
float ok_e_ = 1.0 - smoothstep(2.2, 4.0, length(fwidth(vSkinUv)) / (length(fwidth(vViewPosition)) + 1e-7));
if (uFxA.x > 0.0) {
  float vn_ = abs(texture2D(uNoiseTex, vSkinUv * uFxA.w + uTime * 0.008).r - 0.5);
  float vein_ = smoothstep(0.022, 0.0, vn_) + smoothstep(0.01, 0.0, abs(texture2D(uNoiseTex, vSkinUv * uFxA.w * 2.9).g - 0.5)) * 0.5;
  totalEmissiveRadiance += uSymbCol * (vein_ * (0.9 + 0.6 * sin(uTime * 2.2 + vSkinUv.x * 2.0)) * 1.25 * step(vMatP.x, 0.5) * ok_e_ + rim_ * 0.16) * uFxA.x * (1.0 - vShell * 0.92);
  if (vMatP.x > 0.5 && vMatP.x < 1.5) totalEmissiveRadiance += uSymbCol * 3.2 * uFxA.x;
}
totalEmissiveRadiance += vec3(1.0, 0.08, 0.04) * uFxA.z;
if (uFxA.y > 0.0) { float dn_ = texture2D(uNoiseTex, vSkinUv * 0.8).b * 0.98 + 0.01; if (dn_ < uFxA.y) discard; totalEmissiveRadiance += uSymbCol * 5.0 * smoothstep(uFxA.y + 0.1, uFxA.y, dn_); }
`,
    fLight: 'outgoingLight += diffuseColor.rgb * (uSunColor * 0.7 + uSkyZenith * 0.5) * rim_ * uFur.w * step(vMatP.x, 0.5);\n',
  });
  mat.userData.fx = fx; fx.w = 0.45;
  return mat;
}

const sn = Math.sin, cs = Math.cos;
function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

// One animated creature instance. Motion is supplied through update(dt, m).
export class Creature {
  constructor(sp, ownMaterial, spec) {
    spec = spec || getSpec(sp); this.spec = spec; this.sp = sp; this.meta = spec.meta; this.ownSpec = !!arguments[2];
    this.bones = spec.rig.b.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
    spec.rig.b.forEach((b, i) => { const o = this.bones[i]; if (b.p >= 0) { const p = spec.rig.b[b.p]; o.position.set(b.x - p.x, b.y - p.y, b.z - p.z); this.bones[b.p].add(o); } else o.position.set(b.x, b.y, b.z); });
    this.rest = this.bones.map((b) => b.position.clone());
    this.material = ownMaterial ? makeCreatureMaterial(sp) : spec.mat;
    this.fx = this.material.userData.fx;
    this.mesh = new THREE.SkinnedMesh(spec.geo, this.material);
    this.mesh.add(this.bones[0]); this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.shell = spec.shells; // fur layers to draw (level of detail); shadows use the bare body
    if (spec.shells) { const g = spec.geo; this.mesh.onBeforeRender = () => { g.instanceCount = 1 + this.shell; }; this.mesh.onBeforeShadow = () => { g.instanceCount = 1; }; }
    this.B = spec.rig.m; this.t = Math.random() * 20; this.ph = Math.random(); this.wph = 0; this.amp = 0; this.fly = 0; this.swim = 0; this.graze = 0; this.flap = 0; this.bank = 0; this.pitch = 0; this.act = 0;
  }
  b(name) { return this.bones[this.B[name]]; }
  // An animal that is being absorbed gets a material of its own, so the dissolve does not touch the rest of its herd.
  isolate() { if (this.material === this.spec.mat) { this.material = makeCreatureMaterial(this.sp); this.mesh.material = this.material; this.fx = this.material.userData.fx; } }

  // m: { speed, run (0..1), mode: 'ground'|'fly'|'swim', turn (rad/s), climb (-1..1), graze (0..1), attack (0..1) }
  update(dt, m) {
    this.t += dt; const t = this.t, k = this.meta.kind, moving = m.speed > 0.05 ? 1 : 0;
    this.amp += (moving - this.amp) * Math.min(1, dt * 8);
    this.fly += ((m.mode === 'fly' ? 1 : 0) - this.fly) * Math.min(1, dt * 5);
    this.swim += ((m.mode === 'swim' ? 1 : 0) - this.swim) * Math.min(1, dt * 4);
    this.graze += ((m.graze || 0) - this.graze) * Math.min(1, dt * 2);
    this.bank += (clamp(m.turn || 0, -2, 2) - this.bank) * Math.min(1, dt * 4);
    this.pitch += ((m.climb || 0) - this.pitch) * Math.min(1, dt * 4);
    this.act += ((m.attack || 0) - this.act) * Math.min(1, dt * 12);
    if (k === 'quad') this.animQuad(dt, m, t); else if (k === 'biped') this.animBiped(dt, m, t); else if (k === 'bird') this.animBird(dt, m, t); else this.animFish(dt, m, t);
  }

  spineCommon(t, sway, swimA) {
    const M = this.meta, sw = this.swim, fin = M.tailFin;
    for (let i = 1; i <= M.tailN; i++) {
      const b = this.b('tail' + i), wv = swimA ? sn(swimA - i * 0.8) * (0.1 + i * 0.07) * sw : 0;
      b.rotation.y = sn(t * 2.1 - i * 0.7) * sway * (0.5 + i * 0.25) * (1 - sw * 0.7) - this.bank * 0.12 + (fin === 'h' ? 0 : wv);
      b.rotation.x = sn(t * 1.3 - i * 0.5) * 0.04 + (fin === 'h' ? wv : 0) - sw * 0.06 - this.fly * 0.05;
    }
    const g = this.graze, look = sn(t * 0.37 + this.ph * 9) * 0.35 * (1 - this.amp) * (1 - g);
    for (let i = 1; i <= M.neckN; i++) { const b = this.b('neck' + i); b.rotation.x = g * (this.sp.grazeAng || 0.5) + (this.fly + sw) * 0.12; b.rotation.y = look * 0.5 + this.bank * 0.15; }
    const h = this.b('head'); h.rotation.y = look * 0.6; h.rotation.x = -g * (this.sp.grazeAng || 0.5) * 0.4 + sn(t * 0.9) * 0.03 - this.act * 0.35 - (this.fly + sw) * 0.1;
  }

  wingPose(dt, m, g) {
    const M = this.meta, f = this.fly;
    const eff = clamp01(0.35 + (m.climb || 0) * 0.9 + (m.speed < 4 ? 0.5 : 0)) * f;
    this.flap += (eff - this.flap) * Math.min(1, dt * 3);
    this.wph += dt * lerp(0.6, this.sp.flapHz || 3, this.flap) * (f > 0.3 ? 1 : 0);
    const a = this.wph * PI * 2, k = M.flapAmp * (0.25 + 0.75 * this.flap), fl = sn(a) * k, fl2 = sn(a - 0.9) * k;
    M.wings.forEach((w, i) => {
      const s = i ? 1 : -1, b1 = this.bones[w[0]], b2 = this.bones[w[1]], b3 = this.bones[w[2]];
      b1.rotation.z = s * (f * (fl + M.glide * 0.35) - g * 0.25); b2.rotation.z = s * f * (fl2 * 0.55 - 0.05); b3.rotation.z = s * f * fl2 * 0.4;
      b1.rotation.y = s * g * 1.25; b2.rotation.y = -s * g * 2.5; b3.rotation.y = s * g * 2.45; b1.rotation.x = g * 0.35;
    });
    return a;
  }

  animQuad(dt, m, t) {
    const M = this.meta, run = clamp01(m.run || 0), sw = this.swim, fy = this.fly, air = Math.max(sw, fy);
    const ampA = lerp(0.3, 0.6, run) * this.amp * (1 - air * 0.6);
    const stride = Math.max(0.12, 3.4 * M.legLen * lerp(0.3, 0.6, run));
    this.ph += dt * Math.min(m.speed / stride + sw * 0.6, 4.2) * (1 - fy * 0.8);
    const hop = M.gait === 'hop', gal = hop ? 1 : sstep(0.55, 0.9, run), trot = hop ? 0 : sstep(0.2, 0.5, run) * (1 - gal);
    const off = (front, side) => {
      const walk = front ? (side < 0 ? 0 : 0.5) : (side < 0 ? 0.75 : 0.25), tr = front ? (side < 0 ? 0 : 0.5) : (side < 0 ? 0.5 : 0), ga = front ? (side < 0 ? 0 : 0.1) : (side < 0 ? 0.5 : 0.6);
      return walk * (1 - trot - gal) + tr * trot + ga * gal;
    };
    for (const L of M.legs) {
      const a = (this.ph + off(L.front, L.side)) * PI * 2, s = sn(a), lift = Math.max(0, -cs(a));
      const u = this.bones[L.u], l = this.bones[L.l];
      if (L.sprawl) { u.rotation.y = -L.side * s * ampA * 1.3; u.rotation.z = L.side * lift * ampA * 0.6; l.rotation.z = -L.side * lift * ampA * 0.5; u.rotation.x = air * 0.9; }
      else {
        u.rotation.x = s * ampA * (L.front ? 1 : 0.9) + (L.front ? -1 : 1) * gal * 0.12 * this.amp + fy * (L.front ? 0.7 : 0.95);
        l.rotation.x = lift * ampA * (L.front ? 1.5 : 1.3) + sw * 0.5 + fy * 0.55;
        if (L.f >= 0) this.bones[L.f].rotation.x = (L.front ? lift * ampA * 0.9 : -lift * ampA * 1.2 + s * ampA * 0.3) + fy * 0.5;
      }
    }
    const root = this.bones[0], r0 = this.rest[0], bob = hop ? 0.22 : lerp(0.035, 0.09, run);
    root.position.y = r0.y + (Math.abs(sn(this.ph * PI * 2 * (gal > 0.5 ? 1 : 2))) - 0.5) * bob * M.legLen * this.amp * (1 - air) - sw * M.legLen * 0.25;
    root.rotation.x = sn(this.ph * PI * 2) * 0.07 * gal * this.amp * (hop ? 2.2 : 1) * (1 - air) - this.pitch * (0.3 + air * 0.25);
    root.rotation.z = -this.bank * (0.06 + air * 0.3);
    const hips = this.b('hips'), chest = this.b('chest'), flex = sn(this.ph * PI * 2 + 0.6) * gal * 0.1 * this.amp * (1 - air);
    const swA = this.wph2 = (this.wph2 || 0) + dt * (0.5 + 1.3 * run) * PI * 2 * (sw > 0.05 ? 1 : 0);
    const lat = (M.legs[0] && M.legs[0].sprawl ? sn(this.ph * PI * 2) * 0.16 * (this.amp + sw * 0.5) : 0) + (M.tailFin === 'v' || (!M.tailFin && sw > 0.05) ? sn(swA) * 0.07 * sw : 0);
    hips.rotation.x = flex + (M.tailFin === 'h' ? sn(swA) * 0.08 * sw : 0); hips.rotation.y = lat - this.bank * 0.08; chest.rotation.x = -flex; chest.rotation.y = -lat + this.bank * 0.1;
    const br = 1 + sn(t * 1.6) * 0.012; chest.scale.set(br, br, 1);
    this.spineCommon(t, 0.1 + Math.abs(lat) * 2.5, swA);
    if (M.trunk) M.trunk.forEach((bi, i) => { const b = this.bones[bi]; b.rotation.x = sn(t * 1.1 + i * 0.8) * 0.08 - this.act * 0.25 + (i > 2 ? 0.12 : 0) + air * 0.2; b.rotation.z = sn(t * 0.7 + i) * 0.07; });
    for (const e of ['earL', 'earR']) if (this.B[e] != null) this.b(e).rotation.y = (e === 'earL' ? -1 : 1) * (0.15 + sn(t * 1.4) * 0.22);
    if (M.wings) this.wingPose(dt, m, 1 - fy);
    for (const f of M.fins) { const b = this.bones[f.b], r = sn(swA * 0.8 + (f.front ? 0 : 1.6)); b.rotation.z = f.side * (sw * (r * 0.5 + 0.1) - (1 - sw) * 1.15); b.rotation.x = cs(swA * 0.8 + (f.front ? 0 : 1.6)) * 0.35 * sw + (1 - sw) * 0.3; }
  }

  animBiped(dt, m, t) {
    const M = this.meta, run = clamp01(m.run || 0), sw = this.swim, ampA = lerp(0.34, 0.66, run) * this.amp * (1 - sw);
    const stride = Math.max(0.12, 3.6 * M.legLen * lerp(0.3, 0.6, run));
    this.ph += dt * Math.min(m.speed / stride, 4.2) + dt * sw * 1.5;
    for (const L of M.legs) {
      const a = (this.ph + (L.side < 0 ? 0 : 0.5)) * PI * 2, s = sn(a), lift = Math.max(0, -cs(a));
      this.bones[L.u].rotation.x = s * ampA + sw * 1.2; this.bones[L.l].rotation.x = lift * ampA * 1.4; this.bones[L.f].rotation.x = -lift * ampA * 1.1 + s * ampA * 0.35 + sw * 0.8;
    }
    const root = this.bones[0], r0 = this.rest[0];
    root.position.y = r0.y + (Math.abs(sn(this.ph * PI * 2)) - 0.5) * lerp(0.03, 0.08, run) * M.legLen * this.amp;
    root.rotation.z = sn(this.ph * PI * 2) * M.waddle * this.amp - this.bank * 0.06;
    root.rotation.x = sw * (PI / 2 - M.bodyAng) * 0.92 - this.pitch * 0.4 * sw + sn(this.ph * PI * 4) * 0.02 * this.amp;
    root.rotation.y = sn(this.ph * PI * 2) * 0.05 * this.amp;
    this.b('chest').rotation.y = -sn(this.ph * PI * 2) * 0.06 * this.amp + this.bank * 0.1;
    for (const a of M.arms) this.bones[a].rotation.x = sn(t * 1.3 + a) * 0.1 - this.act * 0.6;
    M.flippers.forEach((f, i) => { const s = i ? 1 : -1; this.bones[f].rotation.z = s * (0.12 + sw * (0.9 + sn(this.ph * PI * 2) * 0.7) + (1 - sw) * this.amp * 0.25); this.bones[f].rotation.x = sn(this.ph * PI * 2) * 0.2 * this.amp; });
    const sw0 = this.swim; this.swim = 0; this.spineCommon(t, 0.08 + this.amp * 0.07, 0); this.swim = sw0;
  }

  animBird(dt, m, t) {
    const M = this.meta, f = this.fly, sw = this.swim, g = 1 - f;
    if (f <= 0.5) this.ph += dt * Math.min(m.speed / Math.max(0.1, M.legLen * 2.4), 5);
    const a = this.wingPose(dt, m, g);
    const root = this.bones[0], r0 = this.rest[0];
    root.rotation.x = -M.stand * g * (1 - sw) - this.pitch * 0.5 * f; root.rotation.z = -this.bank * 0.35 * f;
    root.position.y = r0.y + f * sn(a + 1.2) * 0.04 * this.flap - sw * M.legLen * 0.9;
    for (const L of M.legs) { const la = (this.ph + (L.side < 0 ? 0 : 0.5)) * PI * 2; this.bones[L.u].rotation.x = M.stand * g + f * 1.2 + sn(la) * 0.5 * this.amp * g; this.bones[L.l].rotation.x = f * 0.6 + Math.max(0, -cs(la)) * 0.5 * this.amp * g; }
    if (M.tailB >= 0) this.bones[M.tailB].rotation.x = g * 0.3 + sn(t * 1.7) * 0.04 + this.pitch * 0.2 * f;
    const look = sn(t * 0.5 + this.ph) * 0.4 * g;
    for (let i = 1; i <= M.neckN; i++) { const b = this.b('neck' + i); b.rotation.x = M.stand * g * 0.45 + this.graze * 0.5; b.rotation.y = look * 0.4; }
    const h = this.b('head'); h.rotation.x = M.stand * g * 0.2 + sn(this.ph * PI * 4) * 0.08 * this.amp * g; h.rotation.y = look * 0.6;
  }

  animFish(dt, m, t) {
    const M = this.meta, run = clamp01(m.run || 0), land = m.mode === 'ground' ? 1 : 0;
    this.ph += dt * (0.5 + (this.sp.swimHz || 1.4) * (0.35 + run) * (this.amp * 0.8 + 0.2));
    const a = this.ph * PI * 2, A = (this.sp.swimAmp || 0.2) * (0.3 + 0.7 * this.amp) * (0.6 + 0.6 * run);
    for (let i = 1; i <= M.spineN; i++) { const b = this.b('s' + i), v = sn(a - i * 0.85) * A * (0.35 + i * 0.3); if (M.vertical) { b.rotation.x = v + this.pitch * -0.08; b.rotation.y = -this.bank * 0.1; } else { b.rotation.y = v - this.bank * 0.12; b.rotation.x = 0; } }
    for (let i = 1; i <= M.neckN; i++) { const b = this.b('n' + i); b.rotation.y = sn(t * 0.6 - i * 0.6) * 0.07 + this.bank * 0.18; b.rotation.x = sn(t * 0.45 + i) * 0.04 - this.pitch * 0.12 - this.act * 0.1; }
    const root = this.bones[0];
    root.rotation.z = -this.bank * 0.3; root.rotation.y = M.vertical ? 0 : -sn(a) * A * 0.25; root.rotation.x = M.vertical ? -sn(a + 0.6) * A * 0.2 : 0;
    for (const f of M.fins) {
      const b = this.bones[f.b];
      if (f.row) { const r = sn(a * 0.8 + (f.front ? 0 : 1.6)); b.rotation.z = f.side * (r * 0.5 * (0.4 + 0.6 * this.amp) + 0.1) * (1 - land * 0.6); b.rotation.x = cs(a * 0.8 + (f.front ? 0 : 1.6)) * 0.35 * (0.4 + 0.6 * this.amp) + land * sn(a * 2 + (f.side > 0 ? 0 : PI)) * 0.5; }
      else { b.rotation.z = f.side * (0.12 + sn(t * 1.3 + f.b) * 0.08 + Math.abs(this.bank) * 0.2); b.rotation.x = sn(t * 0.9 + f.b) * 0.1; }
    }
  }

  dispose() { this.mesh.skeleton.dispose(); if (this.material !== this.spec.mat) this.material.dispose(); if (this.ownSpec) { this.spec.geo.dispose(); this.spec.mat.dispose(); } }
}
