// Creature geometry: bodies are smooth unions of lofted chains and ellipsoids (an implicit surface meshed with surface nets);
// horns, eyes, wings and fins stay explicit polygons. Everything is skinned.
import * as THREE from 'three';
import { lerp, sstep } from './noise.js';

export const D2R = Math.PI / 180, PI = Math.PI, BIG = 1e9, SHELLS = 6;
export const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

export class Rig {
  constructor() { this.b = []; this.m = {}; }
  add(name, parent, x, y, z) { const i = this.b.length; this.b.push({ name, p: parent == null ? -1 : this.m[parent], x, y, z }); this.m[name] = i; return i; }
}

export class GB {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.mt = []; this.si = []; this.sw = []; this.i = []; this.fr = []; this.hd = []; this.cf = 1; this.soft = { ch: [], el: [] }; this.after = []; this.field = null; }
  v(x, y, z, nx, ny, nz, col, u, v, mat, pw, b0, b1, w1) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.uv.push(u, v); this.mt.push(mat, pw);
    this.si.push(b0, b1, 0, 0); this.sw.push(1 - w1, w1, 0, 0); this.fr.push(mat === 0 ? this.cf : 0); this.hd.push(-1, 0);
    return this.p.length / 3 - 1;
  }
  // shells > 0: the mesh is drawn 1 + shells times (instancing); the vertex shader pushes furry skin outward per layer.
  geometry(shells, res) {
    softMesh(this, res);
    const g = shells > 0 ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
    if (shells > 0) g.instanceCount = shells + 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c.map((v) => Math.pow(Math.max(v, 0), 2.2)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mt, 2));
    g.setAttribute('aFur', new THREE.Float32BufferAttribute(this.fr, 1));
    g.setAttribute('aHead', new THREE.Float32BufferAttribute(this.hd, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.i); g.computeBoundingBox(); g.computeBoundingSphere(); g.boundingSphere.radius *= 1.4;
    return g;
  }
}

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

// Lofts an elliptical tube through stations {x,y,z,rx,rt,rb,b,hf}; rt/rb are the radii toward the frame's up / down.
// Skin (mat 0) becomes part of the soft body unless o.hard; other materials are emitted as polygons.
export function loft(gb, pts, o) {
  const sub = o.sub || 3, n = pts.length, S = [];
  for (let k = 0; k < n - 1; k++) {
    const p0 = pts[Math.max(k - 1, 0)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(k + 2, n - 1)];
    const steps = k === n - 2 ? sub + 1 : sub, h1 = p1.hf == null ? -1 : p1.hf, h2 = p2.hf == null ? -1 : p2.hf;
    for (let s = 0; s < steps; s++) {
      const t = s / sub;
      S.push({ x: cr(p0.x, p1.x, p2.x, p3.x, t), y: cr(p0.y, p1.y, p2.y, p3.y, t), z: cr(p0.z, p1.z, p2.z, p3.z, t),
        rx: Math.max(1e-4, cr(p0.rx, p1.rx, p2.rx, p3.rx, t)), rt: Math.max(1e-4, cr(p0.rt, p1.rt, p2.rt, p3.rt, t)), rb: Math.max(1e-4, cr(p0.rb, p1.rb, p2.rb, p3.rb, t)),
        b0: p1.b, b1: p2.b, w: p1.b === p2.b ? 0 : (o.sharp ? sstep(0.5, 1, t) : t * t * (3 - 2 * t)), u: (k + t) / (n - 1), hf: h1 < 0 && h2 < 0 ? -1 : lerp(Math.max(h1, 0), Math.max(h2, 0), t) });
    }
  }
  const m = S.length, T = new Float32Array(m * 3), Sd = new Float32Array(m * 3), Up = new Float32Array(m * 3), UL = new Float32Array(m);
  let sx = o.side ? o.side[0] : 1, sy = o.side ? o.side[1] : 0, sz = o.side ? o.side[2] : 0, ulen = 0;
  for (let i = 0; i < m; i++) {
    const a = S[Math.max(i - 1, 0)], b = S[Math.min(i + 1, m - 1)], s = S[i], q = i * 3;
    let tx = b.x - a.x, ty = b.y - a.y, tz = b.z - a.z; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let d = sx * tx + sy * ty + sz * tz; sx -= tx * d; sy -= ty * d; sz -= tz * d;
    let sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-4) { if (Math.abs(tx) < 0.9) { sx = 1; sy = 0; sz = 0; } else { sx = 0; sy = 0; sz = 1; } d = sx * tx + sy * ty + sz * tz; sx -= tx * d; sy -= ty * d; sz -= tz * d; sl = Math.hypot(sx, sy, sz); }
    sx /= sl; sy /= sl; sz /= sl;
    T[q] = tx; T[q + 1] = ty; T[q + 2] = tz; Sd[q] = sx; Sd[q + 1] = sy; Sd[q + 2] = sz;
    Up[q] = ty * sz - tz * sy; Up[q + 1] = tz * sx - tx * sz; Up[q + 2] = tx * sy - ty * sx;
    if (i > 0) ulen += Math.hypot(s.x - S[i - 1].x, s.y - S[i - 1].y, s.z - S[i - 1].z); UL[i] = ulen;
  }
  if (!o.hard && !(o.mat > 0)) {
    const P = new Float32Array(m * 3), R = new Float32Array(m * 3), Tg = new Float32Array(m * 3), Ls = new Float32Array(m), bb = [BIG, BIG, BIG, -BIG, -BIG, -BIG]; let rk = 0, rmax = 0;
    for (let i = 0; i < m; i++) {
      const s = S[i], q = i * 3, r = Math.max(s.rx, s.rt, s.rb); P[q] = s.x; P[q + 1] = s.y; P[q + 2] = s.z; R[q] = s.rx; R[q + 1] = s.rt; R[q + 2] = s.rb;
      rk = Math.max(rk, Math.min(s.rx, (s.rt + s.rb) / 2)); rmax = Math.max(rmax, r);
      bb[0] = Math.min(bb[0], s.x - r); bb[1] = Math.min(bb[1], s.y - r); bb[2] = Math.min(bb[2], s.z - r); bb[3] = Math.max(bb[3], s.x + r); bb[4] = Math.max(bb[4], s.y + r); bb[5] = Math.max(bb[5], s.z + r);
    }
    for (let i = 0; i < m - 1; i++) { const q = i * 3, dx = P[q + 3] - P[q], dy = P[q + 4] - P[q + 1], dz = P[q + 5] - P[q + 2], L = Math.hypot(dx, dy, dz) || 1e-9; Ls[i] = L; Tg[q] = dx / L; Tg[q + 1] = dy / L; Tg[q + 2] = dz / L; }
    gb.soft.ch.push({ n: m, P, R, Sd, Up, Tg, Ls, S, UL, col: o.col, fur: o.fur, pw: o.pw, k: o.k == null ? rk * 0.5 : o.k, cap: o.cap == null ? BIG : o.cap, sq: !!o.sq, bb, rmax });
    return;
  }
  const seg = o.seg || 12, R1 = seg + 1, P = new Float32Array(m * R1 * 3);
  for (let i = 0; i < m; i++) {
    const s = S[i], q3 = i * 3;
    for (let j = 0; j < R1; j++) {
      const an = -PI / 2 + (j % seg) / seg * PI * 2, ca = Math.cos(an), sa = Math.sin(an), ry = sa >= 0 ? s.rt : s.rb, q = (i * R1 + j) * 3;
      P[q] = s.x + Sd[q3] * ca * s.rx + Up[q3] * sa * ry; P[q + 1] = s.y + Sd[q3 + 1] * ca * s.rx + Up[q3 + 1] * sa * ry; P[q + 2] = s.z + Sd[q3 + 2] * ca * s.rx + Up[q3 + 2] * sa * ry;
    }
  }
  const base = gb.p.length / 3, mat = o.mat || 0; gb.cf = 0;
  for (let i = 0; i < m; i++) {
    const s = S[i], i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, m - 1), circ = PI * (s.rx + (s.rt + s.rb) / 2);
    for (let j = 0; j < R1; j++) {
      const jj = j % seg, a = (i * R1 + (jj - 1 + seg) % seg) * 3, b = (i * R1 + (jj + 1) % seg) * 3, c = (i0 * R1 + jj) * 3, d = (i1 * R1 + jj) * 3, q = (i * R1 + j) * 3;
      const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[d] - P[c], by = P[d + 1] - P[c + 1], bz = P[d + 2] - P[c + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-10) { const g = i < m / 2 ? -1 : 1; nx = T[i * 3] * g; ny = T[i * 3 + 1] * g; nz = T[i * 3 + 2] * g; nl = 1; }
      const an = -PI / 2 + jj / seg * PI * 2;
      gb.v(P[q], P[q + 1], P[q + 2], nx / nl, ny / nl, nz / nl, o.col(s, Math.sin(an), Math.cos(an)), UL[i], j / seg * circ, mat, o.pw != null ? o.pw : 0, s.b0, s.b1, s.w);
    }
  }
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < seg; j++) { const a = base + i * R1 + j, b = a + 1, c = a + R1, d = c + 1; gb.i.push(a, b, c, b, d, c); }
  const pwc = o.pw != null ? o.pw : 0;
  if (o.capA !== false) { const s = S[0], ci = gb.v(s.x, s.y, s.z, -T[0], -T[1], -T[2], o.col(s, 0, 0), 0, 0, mat, pwc, s.b0, s.b1, s.w); for (let j = 0; j < seg; j++) gb.i.push(ci, base + j + 1, base + j); }
  if (o.capB !== false) { const s = S[m - 1], e = base + (m - 1) * R1, k = (m - 1) * 3, ci = gb.v(s.x, s.y, s.z, T[k], T[k + 1], T[k + 2], o.col(s, 0, 0), UL[m - 1], 0, mat, pwc, s.b0, s.b1, s.w); for (let j = 0; j < seg; j++) gb.i.push(ci, e + j, e + j + 1); }
}

// ---------- soft body ----------
let _F = null, _T = null, _C = null, _t = 0, _e1 = 0, _e2 = 0;

// Approximate signed distance from a point to segment i of a chain; leaves t and the cross-section coordinates in _t, _e1, _e2.
function segD(c, i, x, y, z, rmin) {
  const P = c.P, R = c.R, Sd = c.Sd, Up = c.Up, a = i * 3, b = a + 3, L = c.Ls[i];
  const px = x - P[a], py = y - P[a + 1], pz = z - P[a + 2]; let t = (px * c.Tg[a] + py * c.Tg[a + 1] + pz * c.Tg[a + 2]) / L, qa = 0;
  if (t < 0) { qa = t * L; t = 0; } else if (t > 1) { qa = (t - 1) * L; t = 1; }
  const qx = px - (P[b] - P[a]) * t, qy = py - (P[b + 1] - P[a + 1]) * t, qz = pz - (P[b + 2] - P[a + 2]) * t;
  const qs = qx * (Sd[a] + (Sd[b] - Sd[a]) * t) + qy * (Sd[a + 1] + (Sd[b + 1] - Sd[a + 1]) * t) + qz * (Sd[a + 2] + (Sd[b + 2] - Sd[a + 2]) * t);
  const qu = qx * (Up[a] + (Up[b] - Up[a]) * t) + qy * (Up[a + 1] + (Up[b + 1] - Up[a + 1]) * t) + qz * (Up[a + 2] + (Up[b + 2] - Up[a + 2]) * t);
  let rx = R[a] + (R[b] - R[a]) * t, ry = qu >= 0 ? R[a + 1] + (R[b + 1] - R[a + 1]) * t : R[a + 2] + (R[b + 2] - R[a + 2]) * t;
  if (rx < rmin) rx = rmin; if (ry < rmin) ry = rmin;
  const ra = rx < ry ? rx : ry, rc = ra < c.cap ? ra : Math.max(c.cap, rmin * 0.6);
  const e1 = qs / rx, e2 = qu / ry, e3 = qa / rc;
  _t = t; _e1 = e1; _e2 = e2;
  if (c.sq) { // slab with a rounded rim
    const a1 = e1 * e1 * e1, a2 = e2 * e2 * e2, a3 = e3 * e3 * e3, n4 = Math.sqrt(Math.sqrt(a1 * e1 + a2 * e2 + a3 * e3));
    return n4 > 1 ? (n4 - 1) * n4 * n4 * n4 / Math.sqrt(a1 * a1 / (rx * rx) + a2 * a2 / (ry * ry) + a3 * a3 / (rc * rc)) : (n4 - 1) * ra;
  }
  const nn = Math.sqrt(e1 * e1 + e2 * e2 + e3 * e3);
  if (nn > 1) return (nn - 1) * nn / Math.sqrt(e1 * e1 / (rx * rx) + e2 * e2 / (ry * ry) + e3 * e3 / (rc * rc));
  return (nn - 1) * ra;
}

function softMesh(gb, res) {
  const ch = gb.soft.ch, el = gb.soft.el;
  if (!ch.length) { for (const f of gb.after) f(null); return; }
  let x0 = BIG, y0 = BIG, z0 = BIG, x1 = -BIG, y1 = -BIG, z1 = -BIG, kmax = 0;
  for (const c of ch) { const b = c.bb; x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); z0 = Math.min(z0, b[2]); x1 = Math.max(x1, b[3]); y1 = Math.max(y1, b[4]); z1 = Math.max(z1, b[5]); kmax = Math.max(kmax, c.k); }
  for (const e of el) { const r = Math.max(e.r[0], e.r[1], e.r[2]), c = e.c; x0 = Math.min(x0, c[0] - r); y0 = Math.min(y0, c[1] - r); z0 = Math.min(z0, c[2] - r); x1 = Math.max(x1, c[0] + r); y1 = Math.max(y1, c[1] + r); z1 = Math.max(z1, c[2] + r); kmax = Math.max(kmax, e.k); }
  const xm = Math.max(-x0, x1); let h = Math.max(2 * xm, y1 - y0, z1 - z0) / (res || 110), nx, ny, nz;
  for (;;) { nx = 2 * Math.ceil(xm / h + 3) + 1; ny = Math.ceil((y1 - y0) / h) + 7; nz = Math.ceil((z1 - z0) / h) + 7; if (nx * ny * nz <= 1.5e6) break; h *= 1.1; }
  const nxy = nx * ny, tot = nxy * nz, ox = -(nx - 1) / 2 * h, oy = y0 - 3 * h, oz = z0 - 3 * h, rmin = 0.75 * h, pad = Math.min(kmax, 6 * h) + 2 * h;
  if (!_F || _F.length < tot) { _F = new Float32Array(tot); _T = new Float32Array(tot); _C = new Int32Array(tot); }
  const F = _F, tmp = _T, cellV = _C; F.fill(BIG, 0, tot); tmp.fill(BIG, 0, tot); cellV.fill(-1, 0, tot);
  const fl = Math.floor, ce = Math.ceil;

  for (const c of ch) {
    const P = c.P, R = c.R, Tg = c.Tg, ns = c.n - 1; let bx0 = nx, by0 = ny, bz0 = nz, bx1 = -1, by1 = -1, bz1 = -1;
    for (let i = 0; i < ns; i++) {
      const a = i * 3, b = a + 3, ax = P[a], ay = P[a + 1], az = P[a + 2], bx = P[b], by = P[b + 1], bz = P[b + 2], L = c.Ls[i]; if (L < 1e-7) continue;
      const tx = Tg[a], ty = Tg[a + 1], tz = Tg[a + 2];
      const rm = Math.max(R[a], R[a + 1], R[a + 2], R[b], R[b + 1], R[b + 2], rmin) + pad, mm = rm * 0.4 + h, m0 = i === 0 ? rm : mm, m1 = i === ns - 1 ? rm : mm;
      const ex = rm * Math.sqrt(Math.max(0, 1 - tx * tx)), ey = rm * Math.sqrt(Math.max(0, 1 - ty * ty)), ez = rm * Math.sqrt(Math.max(0, 1 - tz * tz));
      const ix0 = Math.max(0, fl((Math.min(ax - tx * m0, bx + tx * m1) - ex - ox) / h)), ix1 = Math.min(nx - 1, ce((Math.max(ax - tx * m0, bx + tx * m1) + ex - ox) / h));
      const iy0 = Math.max(0, fl((Math.min(ay - ty * m0, by + ty * m1) - ey - oy) / h)), iy1 = Math.min(ny - 1, ce((Math.max(ay - ty * m0, by + ty * m1) + ey - oy) / h));
      const iz0 = Math.max(0, fl((Math.min(az - tz * m0, bz + tz * m1) - ez - oz) / h)), iz1 = Math.min(nz - 1, ce((Math.max(az - tz * m0, bz + tz * m1) + ez - oz) / h));
      if (ix0 < bx0) bx0 = ix0; if (iy0 < by0) by0 = iy0; if (iz0 < bz0) bz0 = iz0; if (ix1 > bx1) bx1 = ix1; if (iy1 > by1) by1 = iy1; if (iz1 > bz1) bz1 = iz1;
      for (let z = iz0; z <= iz1; z++) {
        const pz = oz + z * h;
        for (let y = iy0; y <= iy1; y++) {
          const py = oy + y * h; let idx = ix0 + nx * y + nxy * z;
          for (let x = ix0; x <= ix1; x++, idx++) {
            const px = ox + x * h, ta = (px - ax) * tx + (py - ay) * ty + (pz - az) * tz;
            // beyond an inner joint a point belongs to the neighbour, except in the wedge on the outside of a bend
            if (ta < 0) { if (i > 0) { if (ta < -mm || (px - ax) * Tg[a - 3] + (py - ay) * Tg[a - 2] + (pz - az) * Tg[a - 1] <= 0) continue; } else if (ta < -rm) continue; }
            else if (ta > L) { if (i < ns - 1) { if (ta > L + mm || (px - bx) * Tg[b] + (py - by) * Tg[b + 1] + (pz - bz) * Tg[b + 2] >= 0) continue; } else if (ta > L + rm) continue; }
            const d = segD(c, i, px, py, pz, rmin); if (d < tmp[idx]) tmp[idx] = d;
          }
        }
      }
    }
    const k = c.k;
    for (let z = bz0; z <= bz1; z++) for (let y = by0; y <= by1; y++) {
      let idx = bx0 + nx * y + nxy * z;
      for (let x = bx0; x <= bx1; x++, idx++) { const d = tmp[idx]; if (d < BIG) { tmp[idx] = BIG; const f = F[idx], hh = k - Math.abs(f - d); F[idx] = (f < d ? f : d) - (hh > 0 ? hh * hh / (4 * k) : 0); } }
    }
  }
  for (const e of el) {
    const cx = e.c[0], cy = e.c[1], cz = e.c[2], rx = Math.max(e.r[0], rmin), ry = Math.max(e.r[1], rmin), rz = Math.max(e.r[2], rmin), ra = Math.min(rx, ry, rz), k = e.k, co = Math.cos(e.rot), si = Math.sin(e.rot), rm = Math.max(rx, ry, rz) + pad;
    const ix0 = Math.max(0, fl((cx - rm - ox) / h)), ix1 = Math.min(nx - 1, ce((cx + rm - ox) / h)), iy0 = Math.max(0, fl((cy - rm - oy) / h)), iy1 = Math.min(ny - 1, ce((cy + rm - oy) / h)), iz0 = Math.max(0, fl((cz - rm - oz) / h)), iz1 = Math.min(nz - 1, ce((cz + rm - oz) / h));
    for (let z = iz0; z <= iz1; z++) for (let y = iy0; y <= iy1; y++) {
      let idx = ix0 + nx * y + nxy * z; const q0 = oy + y * h - cy, q1 = oz + z * h - cz, qy = q0 * co + q1 * si, qz = -q0 * si + q1 * co;
      for (let x = ix0; x <= ix1; x++, idx++) {
        const qx = ox + x * h - cx, e1 = qx / rx, e2 = qy / ry, e3 = qz / rz, nn = Math.sqrt(e1 * e1 + e2 * e2 + e3 * e3);
        const d = nn > 1 ? (nn - 1) * nn / Math.sqrt(e1 * e1 / (rx * rx) + e2 * e2 / (ry * ry) + e3 * e3 / (rz * rz)) : (nn - 1) * ra;
        const f = F[idx], hh = k - Math.abs(f - d); F[idx] = (f < d ? f : d) - (hh > 0 ? hh * hh / (4 * k) : 0);
      }
    }
  }

  const samp = (x, y, z) => {
    const fx = (x - ox) / h, fy = (y - oy) / h, fz = (z - oz) / h;
    if (!(fx >= 0 && fy >= 0 && fz >= 0 && fx < nx - 1 && fy < ny - 1 && fz < nz - 1)) return BIG;
    const ix = fx | 0, iy = fy | 0, iz = fz | 0, tx = fx - ix, ty = fy - iy, tz = fz - iz, i = ix + nx * iy + nxy * iz;
    const a = F[i] + (F[i + 1] - F[i]) * tx, b = F[i + nx] + (F[i + nx + 1] - F[i + nx]) * tx, c = F[i + nxy] + (F[i + nxy + 1] - F[i + nxy]) * tx, d = F[i + nxy + nx] + (F[i + nxy + nx + 1] - F[i + nxy + nx]) * tx;
    return (a + (b - a) * ty) * (1 - tz) + (c + (d - c) * ty) * tz;
  };
  // distance from an inside point to the surface along a direction (0 if the start is outside)
  const hit = (x, y, z, dx, dy, dz, maxd) => { const st = h * 0.5; let t = 0, f0 = samp(x, y, z); if (f0 >= 0) return 0; while (t < maxd) { const f1 = samp(x + dx * (t + st), y + dy * (t + st), z + dz * (t + st)); if (f1 >= 0) return t + st * f0 / (f0 - f1); f0 = f1; t += st; } return maxd; };

  // surface nets
  const V = [], I = [];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) {
    let i0 = nx * y + nxy * z;
    for (let x = 0; x < nx - 1; x++, i0++) {
      const v0 = F[i0], v1 = F[i0 + 1], v2 = F[i0 + nx], v3 = F[i0 + nx + 1], v4 = F[i0 + nxy], v5 = F[i0 + nxy + 1], v6 = F[i0 + nxy + nx], v7 = F[i0 + nxy + nx + 1];
      const s0 = v0 < 0, s1 = v1 < 0, s2 = v2 < 0, s3 = v3 < 0, s4 = v4 < 0, s5 = v5 < 0, s6 = v6 < 0, s7 = v7 < 0;
      if (s0 === s1 && s0 === s2 && s0 === s3 && s0 === s4 && s0 === s5 && s0 === s6 && s0 === s7) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      if (s0 !== s1) { sx += v0 / (v0 - v1); cnt++; } if (s2 !== s3) { sx += v2 / (v2 - v3); sy += 1; cnt++; } if (s4 !== s5) { sx += v4 / (v4 - v5); sz += 1; cnt++; } if (s6 !== s7) { sx += v6 / (v6 - v7); sy += 1; sz += 1; cnt++; }
      if (s0 !== s2) { sy += v0 / (v0 - v2); cnt++; } if (s1 !== s3) { sy += v1 / (v1 - v3); sx += 1; cnt++; } if (s4 !== s6) { sy += v4 / (v4 - v6); sz += 1; cnt++; } if (s5 !== s7) { sy += v5 / (v5 - v7); sx += 1; sz += 1; cnt++; }
      if (s0 !== s4) { sz += v0 / (v0 - v4); cnt++; } if (s1 !== s5) { sz += v1 / (v1 - v5); sx += 1; cnt++; } if (s2 !== s6) { sz += v2 / (v2 - v6); sy += 1; cnt++; } if (s3 !== s7) { sz += v3 / (v3 - v7); sx += 1; sy += 1; cnt++; }
      cellV[i0] = V.length / 3; V.push(ox + (x + sx / cnt) * h, oy + (y + sy / cnt) * h, oz + (z + sz / cnt) * h);
    }
  }
  const quad = (A, B, C, D, ccw) => { if (ccw) I.push(A, B, C, A, C, D); else I.push(A, C, B, A, D, C); };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) {
    let i0 = 1 + nx * y + nxy * z;
    for (let x = 1; x < nx - 1; x++, i0++) {
      const a = F[i0] < 0;
      if (a !== (F[i0 + 1] < 0)) quad(cellV[i0], cellV[i0 - nx], cellV[i0 - nx - nxy], cellV[i0 - nxy], a);
      if (a !== (F[i0 + nx] < 0)) quad(cellV[i0], cellV[i0 - nxy], cellV[i0 - nxy - 1], cellV[i0 - 1], a);
      if (a !== (F[i0 + nxy] < 0)) quad(cellV[i0], cellV[i0 - 1], cellV[i0 - 1 - nx], cellV[i0 - nx], a);
    }
  }
  // pull vertices onto the surface, then normals
  const nv = V.length / 3, e = h * 0.5, N = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const q = i * 3, x = V[q], y = V[q + 1], z = V[q + 2], f = samp(x, y, z); if (f > 1e6) continue;
    const gx = (samp(x + e, y, z) - samp(x - e, y, z)) / h, gy = (samp(x, y + e, z) - samp(x, y - e, z)) / h, gz = (samp(x, y, z + e) - samp(x, y, z - e)) / h, g2 = gx * gx + gy * gy + gz * gz;
    if (g2 > 1e-4 && g2 < 1e6) { let s = f / g2; const lim = 0.5 * h / Math.sqrt(g2); if (s > lim) s = lim; else if (s < -lim) s = -lim; V[q] -= s * gx; V[q + 1] -= s * gy; V[q + 2] -= s * gz; }
  }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    N[a] += cx; N[a + 1] += cy; N[a + 2] += cz; N[b] += cx; N[b + 1] += cy; N[b + 2] += cz; N[c] += cx; N[c + 1] += cy; N[c + 2] += cz;
  }
  // attributes from the nearest chains
  const vb = gb.p.length / 3, ids = new Int32Array(8), ws = new Float32Array(8); let nb = 0;
  const addB = (id, w) => { if (w <= 0) return; for (let k = 0; k < nb; k++) if (ids[k] === id) { ws[k] += w; return; } ids[nb] = id; ws[nb++] = w; };
  const bones = (A, B, t, w) => { addB(A.b0, (1 - A.w) * (1 - t) * w); addB(A.b1, A.w * (1 - t) * w); addB(B.b0, (1 - B.w) * t * w); addB(B.b1, B.w * t * w); };
  const stn = (A, B, t) => ({ x: lerp(A.x, B.x, t), y: lerp(A.y, B.y, t), z: lerp(A.z, B.z, t), rx: lerp(A.rx, B.rx, t), rt: lerp(A.rt, B.rt, t), rb: lerp(A.rb, B.rb, t), u: lerp(A.u, B.u, t), hf: A.hf < 0 && B.hf < 0 ? -1 : lerp(Math.max(A.hf, 0), Math.max(B.hf, 0), t) });
  const furOf = (c, s, sa) => (c.fur == null ? 1 : typeof c.fur === 'function' ? c.fur(s, sa) : c.fur);
  for (let i = 0; i < nv; i++) {
    const q = i * 3, x = V[q], y = V[q + 1], z = V[q + 2];
    let nl = Math.hypot(N[q], N[q + 1], N[q + 2]) || 1; const nx_ = N[q] / nl, ny_ = N[q + 1] / nl, nz_ = N[q + 2] / nl;
    let d1 = BIG, d2 = BIG, c1 = null, c2 = null, i1 = 0, t1 = 0, a1 = 0, b1 = 0, i2 = 0, t2 = 0, a2 = 0, b2 = 0, alt1 = BIG;
    for (const c of ch) {
      const bb = c.bb, mg = c.k + 3 * h; if (x < bb[0] - mg || x > bb[3] + mg || y < bb[1] - mg || y > bb[4] + mg || z < bb[2] - mg || z > bb[5] + mg) continue;
      let bd = BIG, bi = 0, bt = 0, be1 = 0, be2 = 0; const Tg = c.Tg, P = c.P, Ls = c.Ls, ns = c.n - 1, mg2 = c.rmax + mg;
      // a vertex belongs to the segment it projects onto; clamped ends only count when nothing else fits (chain ends, outside of bends)
      for (let pass = 0; pass < 2 && bd >= BIG; pass++) for (let s = 0; s < ns; s++) {
        const a = s * 3, L = Ls[s], ta = (x - P[a]) * Tg[a] + (y - P[a + 1]) * Tg[a + 1] + (z - P[a + 2]) * Tg[a + 2]; if (L < 1e-7) continue;
        if (pass === 0 ? (ta < -L * 0.02 || ta > L * 1.02) : (ta < -mg2 || ta > L + mg2)) continue;
        const d = segD(c, s, x, y, z, rmin); if (d < bd) { bd = d; bi = s; bt = _t; be1 = _e1; be2 = _e2; }
      }
      // the same chain folding back on itself (throat, tail root): nearest surface that is not a neighbour along the chain
      let alt = BIG; const gap = Math.max(3, (c.rmax * 1.2 / (Ls[bi] || 1)) | 0);
      for (let s = 0; s < ns; s++) { if (Math.abs(s - bi) <= gap) continue; const a = s * 3, L = Ls[s], ta = (x - P[a]) * Tg[a] + (y - P[a + 1]) * Tg[a + 1] + (z - P[a + 2]) * Tg[a + 2]; if (L < 1e-7 || ta < -L * 0.02 || ta > L * 1.02) continue; const d = segD(c, s, x, y, z, rmin); if (d < alt) alt = d; }
      if (bd < d1) { d2 = d1; c2 = c1; i2 = i1; t2 = t1; a2 = a1; b2 = b1; d1 = bd; c1 = c; i1 = bi; t1 = bt; a1 = be1; b1 = be2; alt1 = alt; } else if (bd < d2) { d2 = bd; c2 = c; i2 = bi; t2 = bt; a2 = be1; b2 = be2; }
    }
    if (!c1) { c1 = ch[0]; }
    const en = Math.hypot(a1, b1), ca = en > 1e-6 ? a1 / en : 1, sa = en > 1e-6 ? b1 / en : 0, A = c1.S[i1], B = c1.S[i1 + 1], st = stn(A, B, t1);
    let col = c1.col(st, sa, ca), fur = furOf(c1, st, sa), pw = c1.pw != null ? c1.pw : sstep(-0.5, 0.15, sa), al = 0;
    if (c2) { const kb = Math.max(c1.k, c2.k) * 1.5 + h, u = 1 - (d2 - d1) / kb; if (u > 0) al = 0.5 * u * u; }
    pw *= sstep(0.4 * h, 3 * h, Math.min(alt1, d2) - d1);
    nb = 0; bones(A, B, t1, 1 - al);
    if (al > 0) {
      const A2 = c2.S[i2], B2 = c2.S[i2 + 1], s2 = stn(A2, B2, t2), en2 = Math.hypot(a2, b2), ca2 = en2 > 1e-6 ? a2 / en2 : 1, sa2 = en2 > 1e-6 ? b2 / en2 : 0;
      col = mix3(col, c2.col(s2, sa2, ca2), al); fur = lerp(fur, furOf(c2, s2, sa2), al); pw = lerp(pw, c2.pw != null ? c2.pw : sstep(-0.5, 0.15, sa2), al); bones(A2, B2, t2, al);
    }
    for (let k = 0; k < 4; k++) { let m = k; for (let j = k + 1; j < nb; j++) if (ws[j] > ws[m]) m = j; if (m !== k && m < nb) { const ti = ids[k], tw = ws[k]; ids[k] = ids[m]; ws[k] = ws[m]; ids[m] = ti; ws[m] = tw; } }
    const cnt = Math.min(nb, 4); let wsum = 0; for (let k = 0; k < cnt; k++) wsum += ws[k];
    for (let k = 0; k < 4; k++) { gb.si.push(k < cnt ? ids[k] : 0); gb.sw.push(k < cnt ? ws[k] / wsum : 0); }
    // cavity shading: how open the space in front of the surface is
    const ao = 0.58 + 0.42 * sstep(0.1, 0.85, Math.min(1, samp(x + nx_ * 3 * h, y + ny_ * 3 * h, z + nz_ * 3 * h) / (3 * h)));
    gb.p.push(x, y, z); gb.n.push(nx_, ny_, nz_); gb.c.push(col[0] * ao, col[1] * ao, col[2] * ao);
    // length along the body: a smooth blend of the nearby stations' straight-line estimates, so bends neither stretch nor tear it
    let su = 0, sw = 0; const P1 = c1.P, S1 = c1.Sd, U1 = c1.Up, cp = i1 + t1;
    for (let j = Math.max(0, i1 - 7), je = Math.min(c1.n - 1, i1 + 8); j <= je; j++) {
      const q3 = j * 3, dx = x - P1[q3], dy = y - P1[q3 + 1], dz = z - P1[q3 + 2], f = 1 - (j - cp) * (j - cp) / 72.25; if (f <= 0) continue;
      const w = f * f / ((dx * dx + dy * dy + dz * dz) ** 2 + 1e-12);
      su += w * (c1.UL[j] + dx * (S1[q3 + 1] * U1[q3 + 2] - S1[q3 + 2] * U1[q3 + 1]) + dy * (S1[q3 + 2] * U1[q3] - S1[q3] * U1[q3 + 2]) + dz * (S1[q3] * U1[q3 + 1] - S1[q3 + 1] * U1[q3])); sw += w;
    }
    gb.uv.push(sw > 0 ? su / sw : lerp(c1.UL[i1], c1.UL[i1 + 1], t1), Math.atan2(Math.abs(a1), b1) * 0.5 * (st.rx + (st.rt + st.rb) / 2));
    gb.mt.push(0, pw); gb.fr.push(fur); gb.hd.push(st.hf, sa);
  }
  for (let t = 0; t < I.length; t++) gb.i.push(vb + I[t]);
  gb.field = { samp, hit, h };
  for (const f of gb.after) f(gb.field);
}

// Soft ellipsoid merged into the body (muscle, cheek, toe). rot tilts its long (y) axis toward +z.
export function mass(gb, c, r, k, rot) { gb.soft.el.push({ c, r, k: k == null ? Math.min(r[0], r[1], r[2]) * 0.6 : k, rot: rot || 0 }); }

// Flat double-sided surface from rows of (leading a, trailing b) points.
export function strip(gb, rows, o) {
  const base = gb.p.length / 3, n = rows.length; let ul = 0, lx = 0, ly = 1, lz = 0; gb.cf = 0;
  for (let i = 0; i < n; i++) {
    const r = rows[i], p = rows[Math.max(i - 1, 0)], q = rows[Math.min(i + 1, n - 1)];
    const dx = q.a[0] + q.b[0] - p.a[0] - p.b[0], dy = q.a[1] + q.b[1] - p.a[1] - p.b[1], dz = q.a[2] + q.b[2] - p.a[2] - p.b[2];
    const cx = r.b[0] - r.a[0], cy = r.b[1] - r.a[1], cz = r.b[2] - r.a[2];
    const nx = dy * cz - dz * cy, ny = dz * cx - dx * cz, nz = dx * cy - dy * cx, nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-9) { lx = nx / nl; ly = ny / nl; lz = nz / nl; }
    if (i > 0) ul += Math.hypot(r.a[0] - rows[i - 1].a[0], r.a[1] - rows[i - 1].a[1], r.a[2] - rows[i - 1].a[2]);
    const t = i / (n - 1), ca = typeof o.col === 'function' ? o.col(t, 0) : o.col, cb = typeof o.col === 'function' ? o.col(t, 1) : (o.colB || o.col);
    const b2 = r.bn2 != null ? r.bn2 : r.bn, w = r.w || 0;
    gb.v(r.a[0], r.a[1], r.a[2], lx, ly, lz, ca, ul, 0, o.mat || 0, o.pw || 0, r.bn, b2, w);
    gb.v(r.b[0], r.b[1], r.b[2], lx, ly, lz, cb, ul, Math.hypot(cx, cy, cz), o.mat || 0, o.pw || 0, r.bn, b2, w);
  }
  for (let i = 0; i < n - 1; i++) { const a = base + i * 2; gb.i.push(a, a + 2, a + 1, a + 2, a + 3, a + 1); }
}

// Curved double-sided surface from a (nr+1) x (nc+1) grid of points; col(r, c) gives vertex colours.
export function grid(gb, P, nr, nc, bone, col, mat, pw, size) {
  const base = gb.p.length / 3, W = nc + 1; gb.cf = 0; let lx = 0, ly = 1, lz = 0;
  for (let r = 0; r <= nr; r++) for (let c = 0; c <= nc; c++) {
    const p = P[r * W + c], a = P[Math.max(r - 1, 0) * W + c], b = P[Math.min(r + 1, nr) * W + c], l = P[r * W + Math.max(c - 1, 0)], q = P[r * W + Math.min(c + 1, nc)];
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = q[0] - l[0], by = q[1] - l[1], bz = q[2] - l[2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-12) { lx = nx / nl; ly = ny / nl; lz = nz / nl; }
    gb.v(p[0], p[1], p[2], lx, ly, lz, col(r / nr, c / nc), r / nr * (size ? size[0] : 1), c / nc * (size ? size[1] : 1), mat || 0, pw || 0, bone, bone, 0);
  }
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { const a = base + r * W + c, b = a + W; gb.i.push(a, b, a + 1, b, b + 1, a + 1); }
}

// Polygon sphere / ellipsoid (eyes, nose, nails, glowing nodes).
export function orb(gb, c, r, col, mat, bone, sc) {
  const base = gb.p.length / 3, RN = 6, SN = 10, s = sc || [1, 1, 1]; gb.cf = 0;
  for (let i = 0; i <= RN; i++) {
    const ph = i / RN * PI, y = Math.cos(ph), q = Math.sin(ph);
    for (let j = 0; j <= SN; j++) { const th = j / SN * PI * 2, x = Math.cos(th) * q, z = Math.sin(th) * q; gb.v(c[0] + x * r * s[0], c[1] + y * r * s[1], c[2] + z * r * s[2], x, y, z, col, 0, 0, mat, 0, bone, bone, 0); }
  }
  for (let i = 0; i < RN; i++) for (let j = 0; j < SN; j++) { const a = base + i * (SN + 1) + j, b = a + 1, c2 = a + SN + 1, d = c2 + 1; gb.i.push(a, c2, b, b, c2, d); }
}

// Tapered cone from p along d (len), optionally bending by curve*t^2; material 2 (horn) by default, 0 grows it out of the skin.
export function horn(gb, p, d, len, r, bone, col, curve, mat, seg) {
  const pts = [], c = curve || [0, 0, 0];
  for (let k = 0; k <= 3; k++) { const t = k / 3, rr = r * (1 - t * 0.9); pts.push({ x: p[0] + d[0] * len * t + c[0] * len * t * t, y: p[1] + d[1] * len * t + c[1] * len * t * t, z: p[2] + d[2] * len * t + c[2] * len * t * t, rx: rr, rt: rr, rb: rr, b: bone }); }
  loft(gb, pts, { seg: seg || 6, sub: 2, col: () => col, mat: mat == null ? 2 : mat, pw: 0, capA: false, fur: 0 });
}

// Jointed limb: bones at joints J[0..nb-1]; radii are numbers or [side, front, back]; o.mid adds shaping stations between joints.
export function limb(gb, rig, name, parent, J, Rd, o) {
  const nb = o.nb || Math.max(1, J.length - 2), bi = [], pi = rig.m[parent], fb = o.fb || [1, 1], fl = o.flat || 1;
  for (let k = 0; k < nb; k++) bi.push(rig.add(name + k, k ? name + (k - 1) : parent, J[k][0], J[k][1], J[k][2]));
  const rr = (r) => (typeof r === 'number' ? [r * fl, r * fb[0], r * fb[1]] : r), pts = [], R0 = rr(Rd[0]);
  if (o.anchor !== false) pts.push({ x: J[0][0] * (o.inx == null ? 0.8 : o.inx), y: J[0][1] + R0[0] * (o.iny == null ? 0.5 : o.iny), z: J[0][2], rx: R0[0] * 0.95, rt: R0[1] * 1.1, rb: R0[2] * 1.1, b: pi });
  for (let k = 0; k < J.length; k++) {
    const r = rr(Rd[k]), b = bi[Math.min(k, nb - 1)]; pts.push({ x: J[k][0], y: J[k][1], z: J[k][2], rx: r[0], rt: r[1], rb: r[2], b });
    const md = o.mid && o.mid[k];
    if (md && k < J.length - 1) { const q = rr(md.r), t = md.t == null ? 0.5 : md.t; pts.push({ x: lerp(J[k][0], J[k + 1][0], t), y: lerp(J[k][1], J[k + 1][1], t), z: lerp(J[k][2], J[k + 1][2], t) + (md.dz || 0), rx: q[0], rt: q[1], rb: q[2], b }); }
  }
  loft(gb, pts, { seg: o.seg || 10, sub: o.sub || 2, col: o.col, mat: o.mat || 0, pw: o.pw == null ? 1 : o.pw, sharp: true, side: o.side, hard: o.hard, k: o.k, cap: o.cap, fur: o.fur == null ? (s) => 0.75 - 0.6 * s.u : o.fur });
  return bi;
}

// Eyes sit on the finished surface: a dark lid ring, a glossy ball and, for coloured eyes, a pupil.
export function addEyes(gb, bone, pos, r, col, rim) {
  gb.after.push((fld) => {
    for (const s of [-1, 1]) {
      let x = pos[0] * s;
      if (fld) { const t = fld.hit(0, pos[1], pos[2], s, 0, 0, Math.abs(pos[0]) * 4 + r * 8); if (t > 0) x = s * (t - r * 0.45); }
      if (rim !== 0) orb(gb, [x - s * r * 0.5, pos[1], pos[2]], r * 1.2, [0.03, 0.025, 0.02], 0, bone);
      orb(gb, [x, pos[1], pos[2]], r, col || [0.02, 0.02, 0.02], 1, bone);
      if (col) orb(gb, [x + s * r * 0.62, pos[1], pos[2] + r * 0.2], r * 0.45, [0.01, 0.01, 0.01], 1, bone);
    }
  });
}
