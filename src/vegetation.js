// Vegetation: procedural trees, plants and rocks (instanced, two detail tiers), far impostors and grass.
import * as THREE from 'three';
import { heightAt, slopeAt, forestAt } from './world.js';
import { patchMaterial, GU, ATMOS_FRAG } from './atmos.js';
import { TEX, atlasUV } from './textures.js';
import { mulberry32, hash2i, clamp01, lerp } from './noise.js';

const V3 = THREE.Vector3;
class VB {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.s = []; this.i = []; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}
const _t = new V3(), _side = new V3(), _up = new V3();
function tube(vb, pts, radii, seg, col) {
  const base = vb.p.length / 3, n = pts.length; let vlen = 0;
  _side.set(1, 0, 0);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    _t.copy(pts[Math.min(i + 1, n - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    _side.addScaledVector(_t, -_side.dot(_t));
    if (_side.lengthSq() < 1e-6) { _side.set(0, 0, 1); _side.addScaledVector(_t, -_side.dot(_t)); }
    _side.normalize(); _up.crossVectors(_t, _side);
    if (i > 0) vlen += p.distanceTo(pts[i - 1]);
    for (let j = 0; j <= seg; j++) {
      const a = j / seg * 6.2832, ca = Math.cos(a), sa = Math.sin(a), r = radii[i];
      const nx = _side.x * ca + _up.x * sa, ny = _side.y * ca + _up.y * sa, nz = _side.z * ca + _up.z * sa;
      vb.p.push(p.x + nx * r, p.y + ny * r, p.z + nz * r); vb.n.push(nx, ny, nz);
      vb.uv.push(j / seg * 2, vlen * 0.35); vb.c.push(col[0], col[1], col[2]); vb.s.push(0);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const a = base + i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1;
    vb.i.push(a, b, c, b, d, c);
  }
}
// Quad from origin o spanning right r (half width) and up u (full height); normal n; atlas cell.
function card(vb, o, r, u, cell, n, col, s0, s1) {
  const b = vb.p.length / 3;
  const P = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const a = P[k][0], h = P[k][1];
    vb.p.push(o.x + r.x * a + u.x * h, o.y + r.y * a + u.y * h, o.z + r.z * a + u.z * h);
    vb.n.push(n.x, n.y, n.z);
    const uv = atlasUV(cell, a * 0.5 + 0.5, h); vb.uv.push(uv[0], uv[1]);
    const k2 = h ? 1 : 0.8; vb.c.push(col[0] * k2, col[1] * k2, col[2] * k2); vb.s.push(h ? s1 : s0);
  }
  vb.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
const _o = new V3(), _r = new V3(), _u = new V3(), _n = new V3(), _d = new V3();
function canopy(vb, R, c, rad, count, size, cell, cA, cB) {
  for (let i = 0; i < count; i++) {
    const th = R() * 6.2832, y = R() * 1.55 - 0.55, q = Math.sqrt(Math.max(0, 1 - y * y)), rr = 0.55 + 0.45 * R();
    _d.set(Math.cos(th) * q, y, Math.sin(th) * q);
    const ph = R() * 6.2832, s = size * (0.75 + R() * 0.5);
    _r.set(Math.cos(ph), (R() - 0.5) * 0.5, Math.sin(ph)).normalize().multiplyScalar(s * 0.5);
    _u.set((R() - 0.5) * 0.9 + _d.x * 0.4, 0.75 + R() * 0.4, (R() - 0.5) * 0.9 + _d.z * 0.4).normalize().multiplyScalar(s);
    _o.set(c.x + _d.x * rad.x * rr, c.y + _d.y * rad.y * rr - s * 0.5, c.z + _d.z * rad.z * rr);
    _n.set(_d.x, _d.y + 0.4, _d.z).normalize();
    const k = clamp01((_d.y * 0.5 + 0.5) * 0.75 + R() * 0.3);
    card(vb, _o, _r, _u, cell, _n, [lerp(cA[0], cB[0], k), lerp(cA[1], cB[1], k), lerp(cA[2], cB[2], k)], 0.6, 1);
  }
}
function fronds(vb, R, c, count, len, wid, cell, droop, lift, col, segs) {
  for (let i = 0; i < count; i++) {
    const a = i / count * 6.2832 + R() * 0.5, l = len * (0.8 + R() * 0.4), dx = Math.cos(a), dz = Math.sin(a), up0 = lift * (0.6 + R() * 0.8);
    const b = vb.p.length / 3;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, hw = wid * 0.5 * (t < 0.15 ? 0.5 + t * 3.3 : 1 - (t - 0.15) * 0.75);
      const px = c.x + dx * l * t, py = c.y + l * (up0 * t - droop * t * t), pz = c.z + dz * l * t;
      for (const sd of [-1, 1]) {
        vb.p.push(px - dz * hw * sd, py - Math.abs(sd) * 0.0, pz + dx * hw * sd);
        vb.n.push(dx * 0.3, 0.95, dz * 0.3);
        const uv = atlasUV(cell, sd * 0.5 + 0.5, t); vb.uv.push(uv[0], uv[1]);
        const kk = 0.75 + 0.35 * t; vb.c.push(col[0] * kk, col[1] * kk, col[2] * kk); vb.s.push(t);
      }
    }
    for (let k = 0; k < segs; k++) { const q = b + k * 2; vb.i.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
}
const P3 = (x, y, z) => new V3(x, y, z);
const BARK = [1, 1, 1];

// Each builder returns { bark, leaf, w, h } for a tree of natural size; lod 0 = full, 1 = reduced.
const TREES = [
  { name: 'oak', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 5 + R() * 1.5;
    tube(bark, [P3(0, -0.4, 0), P3(0.05, 0.6, 0), P3(0.1, h * 0.5, 0.05), P3(0.25, h, 0.1), P3(0.3, h + 2.2, 0.2)], [0.62, 0.42, 0.34, 0.27, 0.12], lod ? 5 : 8, BARK);
    const nb = lod ? 2 : 5;
    for (let i = 0; i < nb; i++) { const a = i / nb * 6.28 + R(), l = 3 + R() * 1.5; tube(bark, [P3(0.2, h - 0.6, 0.1), P3(Math.cos(a) * l * 0.5, h + 1.2, Math.sin(a) * l * 0.5), P3(Math.cos(a) * l, h + 2.6, Math.sin(a) * l)], [0.2, 0.13, 0.05], 4, BARK); }
    canopy(leaf, R, P3(0.2, h + 2.6, 0.1), P3(4.6, 3.4, 4.6), lod ? 30 : 92, 3.3, 0, [0.5, 0.62, 0.4], [1.0, 1.08, 0.82]);
    return { bark, leaf, w: 11, h: h + 7 };
  } },
  { name: 'jungle', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 17 + R() * 4;
    tube(bark, [P3(0, -0.5, 0), P3(0, 0.4, 0), P3(0.1, 2.2, 0), P3(0.3, h * 0.5, 0.2), P3(0.2, h, 0.1), P3(0.2, h + 3, 0)], [1.7, 1.25, 0.66, 0.55, 0.42, 0.15], lod ? 6 : 9, [0.82, 0.86, 0.78]);
    const nb = lod ? 3 : 6;
    for (let i = 0; i < nb; i++) { const a = i / nb * 6.28 + R(), l = 6 + R() * 3; tube(bark, [P3(0.2, h - 1, 0.1), P3(Math.cos(a) * l * 0.5, h + 1.4, Math.sin(a) * l * 0.5), P3(Math.cos(a) * l, h + 2.4, Math.sin(a) * l)], [0.3, 0.2, 0.07], 4, [0.82, 0.86, 0.78]); }
    canopy(leaf, R, P3(0.2, h + 2.6, 0.1), P3(8.6, 3.9, 8.6), lod ? 40 : 120, 5.4, 1, [0.5, 0.62, 0.45], [1.0, 1.1, 0.85]);
    if (!lod) {
      canopy(leaf, R, P3(0.3, h * 0.55, 0.2), P3(2.2, 2.6, 2.2), 12, 2.6, 1, [0.5, 0.6, 0.4], [0.9, 1.0, 0.75]);
      for (let i = 0; i < 7; i++) { const a = R() * 6.28, r = 3 + R() * 4.5, l = 5 + R() * 8; tube(bark, [P3(Math.cos(a) * r, h + 1.5, Math.sin(a) * r), P3(Math.cos(a) * r * 1.05, h + 1.5 - l * 0.5, Math.sin(a) * r * 1.05 + 0.3), P3(Math.cos(a) * r, h + 1.5 - l, Math.sin(a) * r)], [0.045, 0.04, 0.03], 3, [0.5, 0.62, 0.36]); }
    }
    return { bark, leaf, w: 20, h: h + 7.5 };
  } },
  { name: 'palm', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 8 + R() * 3, ln = 1.2 + R() * 1.5;
    const pts = [], rad = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(P3(ln * t * t, -0.3 + (h + 0.3) * t, 0)); rad.push(0.36 - 0.14 * t + (i === 0 ? 0.14 : 0)); }
    tube(bark, pts, rad, lod ? 5 : 7, [0.95, 0.9, 0.8]);
    fronds(leaf, R, P3(ln, h, 0), lod ? 8 : 15, 4.6, 1.7, 3, 0.85, 0.75, [0.9, 1.0, 0.75], lod ? 3 : 5);
    return { bark, leaf, w: 10, h: h + 3.4 };
  } },
  { name: 'spruce', snow: false, build(R, lod) { return conifer(R, lod, false); } },
  { name: 'snowspruce', build(R, lod) { return conifer(R, lod, true); } },
  { name: 'acacia', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 3.6 + R();
    tube(bark, [P3(0, -0.3, 0), P3(0.1, h * 0.5, 0), P3(0.3, h, 0.1)], [0.42, 0.3, 0.24], lod ? 5 : 7, [0.9, 0.82, 0.72]);
    for (let i = 0; i < 3; i++) { const a = i / 3 * 6.28 + R(), l = 3.4 + R() * 1.2; tube(bark, [P3(0.3, h, 0.1), P3(Math.cos(a) * l * 0.6, h + 1.7, Math.sin(a) * l * 0.6), P3(Math.cos(a) * l, h + 2.5, Math.sin(a) * l)], [0.2, 0.13, 0.06], 4, [0.9, 0.82, 0.72]); }
    canopy(leaf, R, P3(0.2, h + 2.7, 0.1), P3(5.6, 0.9, 5.6), lod ? 24 : 66, 3.0, 4, [0.6, 0.7, 0.42], [1.0, 1.05, 0.7]);
    return { bark, leaf, w: 13, h: h + 4.4 };
  } },
  { name: 'cactus', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 4.5 + R() * 2.5, G = [0.62, 1.22, 0.9], sg = lod ? 5 : 8;
    tube(bark, [P3(0, -0.3, 0), P3(0, h * 0.5, 0), P3(0, h - 0.3, 0), P3(0, h, 0)], [0.36, 0.38, 0.34, 0.12], sg, G);
    const na = 1 + Math.floor(R() * 3);
    for (let i = 0; i < na; i++) { const a = R() * 6.28, y = h * (0.35 + R() * 0.25), l = 0.9 + R() * 0.4, t = 1.2 + R() * 1.4, cx = Math.cos(a), cz = Math.sin(a); tube(bark, [P3(cx * 0.25, y, cz * 0.25), P3(cx * l, y + 0.1, cz * l), P3(cx * (l + 0.15), y + 0.6, cz * (l + 0.15)), P3(cx * (l + 0.15), y + t, cz * (l + 0.15)), P3(cx * (l + 0.15), y + t + 0.25, cz * (l + 0.15))], [0.22, 0.24, 0.24, 0.22, 0.08], sg, G); }
    return { bark, leaf, w: 4, h: h + 0.4 };
  } },
  { name: 'cycad', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 2.4 + R() * 1.6;
    tube(bark, [P3(0, -0.3, 0), P3(0, h * 0.5, 0), P3(0.05, h, 0)], [0.5, 0.42, 0.36], lod ? 5 : 8, [0.7, 0.62, 0.5]);
    fronds(leaf, R, P3(0.05, h, 0), lod ? 9 : 18, 3.4, 1.35, 5, 0.6, 0.9, [0.85, 1.0, 0.7], lod ? 3 : 4);
    return { bark, leaf, w: 7.4, h: h + 3 };
  } },
  { name: 'araucaria', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 26 + R() * 6;
    tube(bark, [P3(0, -0.5, 0), P3(0, 1, 0), P3(0.1, h * 0.5, 0.1), P3(0, h, 0)], [1.1, 0.8, 0.55, 0.12], lod ? 6 : 9, [0.75, 0.7, 0.66]);
    const tiers = lod ? 4 : 7;
    for (let k = 0; k < tiers; k++) {
      const y = h * (0.52 + 0.46 * k / (tiers - 1)), rr = 7.5 * (1 - 0.6 * (k / (tiers - 1)) ** 1.5), nb = lod ? 5 : 7;
      for (let i = 0; i < nb; i++) {
        const a = i / nb * 6.28 + k * 0.5, cx = Math.cos(a), cz = Math.sin(a);
        if (!lod) tube(bark, [P3(0, y, 0), P3(cx * rr * 0.6, y + 0.5, cz * rr * 0.6), P3(cx * rr, y + 1.6, cz * rr)], [0.16, 0.1, 0.04], 3, [0.75, 0.7, 0.66]);
        _o.set(cx * rr * 0.25, y + 0.1, cz * rr * 0.25); _r.set(-cz, 0, cx).multiplyScalar(rr * 0.42); _u.set(cx * rr * 0.9, 1.9, cz * rr * 0.9); _n.set(cx * 0.3, 0.95, cz * 0.3);
        card(leaf, _o, _r, _u, 2, _n, [0.75, 0.9, 0.7], 0.2, 1);
      }
    }
    return { bark, leaf, w: 17, h: h + 2 };
  } },
  { name: 'dead', build(R, lod) {
    const bark = new VB(), leaf = new VB(), h = 2.2 + R() * 1.4, D = [1.25, 1.15, 1.0];
    tube(bark, [P3(0, -0.2, 0), P3(0.1, h * 0.6, 0), P3(0.25, h, 0.1)], [0.2, 0.14, 0.09], 5, D);
    for (let i = 0; i < (lod ? 3 : 6); i++) { const a = R() * 6.28, l = 1 + R() * 1.4, y = h * (0.4 + R() * 0.6); tube(bark, [P3(0.1, y, 0), P3(Math.cos(a) * l * 0.6, y + 0.5, Math.sin(a) * l * 0.6), P3(Math.cos(a) * l, y + 0.9 + R() * 0.6, Math.sin(a) * l)], [0.07, 0.045, 0.012], 3, D); }
    return { bark, leaf, w: 5, h: h + 1.6 };
  } },
];
function conifer(R, lod, snow) {
  const bark = new VB(), leaf = new VB(), h = 12 + R() * 5;
  tube(bark, [P3(0, -0.4, 0), P3(0, 1, 0), P3(0.05, h * 0.6, 0), P3(0, h, 0)], [0.5, 0.34, 0.2, 0.03], lod ? 5 : 7, [0.8, 0.72, 0.66]);
  const tiers = lod ? 6 : 11;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1), y = 1.6 + (h - 1.2) * t, rr = 3.9 * (1 - t * 0.9) + 0.35, nb = lod ? 5 : 7;
    for (let i = 0; i < nb; i++) {
      const a = i / nb * 6.28 + k * 0.9 + R() * 0.3, cx = Math.cos(a), cz = Math.sin(a);
      _o.set(cx * 0.1, y, cz * 0.1); _r.set(-cz, 0, cx).multiplyScalar(rr * 0.5); _u.set(cx * rr, -rr * 0.36, cz * rr); _n.set(cx * 0.45, 0.85, cz * 0.45);
      const s = snow ? 1.25 + 0.5 * R() : 1; card(leaf, _o, _r, _u, 2, _n, snow ? [1.5 * s, 1.75 * s, 2.0 * s] : [0.95, 1.05, 0.9], 0.1, 1);
    }
  }
  return { bark, leaf, w: 8.6, h: h + 0.8 };
}

// Small plants and rocks: single-material instanced geometry.
function rockGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2), R = mulberry32(seed), p = g.attributes.position;
  const ax = [0.7 + R() * 0.6, 0.5 + R() * 0.4, 0.7 + R() * 0.6], ph = [R() * 6, R() * 6, R() * 6];
  const uv = [], col = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = 1 + 0.16 * Math.sin(x * 3.1 + ph[0]) * Math.sin(y * 2.7 + ph[1]) + 0.12 * Math.sin(z * 4.3 + ph[2] + x * 2);
    x *= ax[0] * d; y *= ax[1] * d; z *= ax[2] * d; if (y < -0.25) y = -0.25 + (y + 0.25) * 0.3;
    p.setXYZ(i, x, y, z); uv.push(x * 0.4 + z * 0.17, y * 0.4 + z * 0.23); const k = 0.82 + 0.25 * (y + 0.3); col.push(k, k, k);
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
function plantGeo(kind) {
  const vb = new VB(), R = mulberry32(50 + kind.length * 7);
  if (kind === 'fern') fronds(vb, R, P3(0, 0.05, 0), 9, 1.25, 0.6, 5, 0.55, 0.95, [0.9, 1.0, 0.75], 3);
  else if (kind === 'bush') canopy(vb, R, P3(0, 0.55, 0), P3(0.8, 0.5, 0.8), 20, 0.8, 0, [0.5, 0.6, 0.4], [0.95, 1.0, 0.78]);
  else if (kind === 'flower') canopy(vb, R, P3(0, 0.22, 0), P3(0.45, 0.16, 0.45), 6, 0.62, 7, [0.8, 0.85, 0.7], [1.15, 1.15, 1.1]);
  else {
    const n = kind === 'kelp' ? 5 : 6, hh = kind === 'reed' ? 1.9 : kind === 'kelp' ? 5.5 : 0.95, ww = kind === 'kelp' ? 0.9 : hh * 0.55;
    for (let i = 0; i < n; i++) {
      const a = i / n * 3.1416 + R() * 0.4;
      _o.set((R() - 0.5) * ww * 0.6, -0.05, (R() - 0.5) * ww * 0.6); _r.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(ww * 0.5); _u.set((R() - 0.5) * 0.25, 1, (R() - 0.5) * 0.25).multiplyScalar(hh * (0.8 + R() * 0.4)); _n.set(0, 1, 0);
      card(vb, _o, _r, _u, 6, _n, [1, 1, 1], 0, kind === 'kelp' ? 3 : 1);
    }
  }
  return vb.geometry();
}
const SMALLS = ['fern', 'bush', 'flower', 'reed', 'dry', 'kelp', 'rock1', 'rock2'];
const SM = { FERN: 0, BUSH: 1, FLOWER: 2, REED: 3, DRY: 4, KELP: 5, ROCK1: 6, ROCK2: 7 };

const WIND_V = /* glsl */`
#ifdef USE_INSTANCING
vec3 ipos_ = instanceMatrix[3].xyz;
#else
vec3 ipos_ = vec3(0.0);
#endif
float wph_ = uTime * 1.1 + ipos_.x * 0.05 + ipos_.z * 0.07;
vec2 wsw_ = vec2(sin(wph_) + 0.5 * sin(wph_ * 2.3 + 1.7), cos(wph_ * 0.8) + 0.5 * sin(wph_ * 1.9)) * uWind;
float hh_ = max(transformed.y, 0.0);
transformed.xz += wsw_ * hh_ * hh_ * 0.0011;
`;
const FLUTTER_V = WIND_V + /* glsl */`
transformed += vec3(sin(uTime * 3.3 + transformed.y * 1.7 + ipos_.x), sin(uTime * 2.9 + transformed.x * 1.3) * 0.5, cos(uTime * 3.1 + transformed.z * 1.5 + ipos_.z)) * aSway * 0.06 * uWind;
`;

const CELL = 32, RA = 3, RB = 8, FCELL = 128, GC = 8, GG = 12;
const _bw = new Float32Array(6);

function pickBiome(bw, r) { let acc = 0; for (let k = 0; k < 6; k++) { acc += bw[k]; if (r <= acc) return k; } return 0; }
function pickTree(bw, h, r) {
  const b = pickBiome(bw, r), q = (r * 7.13) % 1;
  if (h < 3.6 && b !== 4 && b !== 2) return q < 0.55 ? 2 : -1;
  switch (b) {
    case 0: return q < 0.78 ? 0 : 3;
    case 1: return q < 0.6 ? 1 : q < 0.85 ? 2 : 7;
    case 2: return h < 5 ? 2 : q < 0.6 ? 6 : q < 0.85 ? 9 : 2;
    case 3: return q < 0.75 ? 5 : 9;
    case 4: return 4;
    default: return q < 0.3 ? 8 : q < 0.75 ? 7 : 1;
  }
}
const GRASS_COL = [[0.058, 0.1, 0.022], [0.035, 0.075, 0.018], [0.26, 0.22, 0.09], [0.25, 0.21, 0.075], [0.16, 0.17, 0.11], [0.04, 0.085, 0.022]];
const GRASS_DENS = [1, 0.5, 0.03, 0.85, 0.05, 0.6], GRASS_H = [0.55, 0.42, 0.4, 0.95, 0.3, 0.5];

export class Vegetation {
  constructor(scene, renderer, quality) {
    this.scene = scene; this.q = quality; this.objs = [];
    this.near = new Map(); this.far = new Map();
    this.pcx = 1e9; this.pcz = 1e9; this.fcx = 1e9; this.fcz = 1e9; this.dirtyNear = true; this.dirtyFar = true;

    const leafMatOpts = { key: 'leaf', vPars: 'attribute float aSway;\n', vBegin: FLUTTER_V, fNormal: 'normal = normalize(vNormal);\n',
      fEmissive: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.88, 0.95), clamp((vColor.b - 1.15) * 1.2, 0.0, 0.85));\n',
      fLight: 'outgoingLight += diffuseColor.rgb * uSunColor * pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 4.0) * 0.7;\n' };
    this.leafMat = patchMaterial(new THREE.MeshLambertMaterial({ map: TEX.foliage, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true }), leafMatOpts);
    this.barkMat = patchMaterial(new THREE.MeshStandardMaterial({ map: TEX.bark, normalMap: TEX.barkN, vertexColors: true, roughness: 0.95, metalness: 0 }), { key: 'bark', vBegin: WIND_V });
    this.rockMat = patchMaterial(new THREE.MeshStandardMaterial({ map: TEX.rock, normalMap: TEX.rockN, vertexColors: true, roughness: 0.9, metalness: 0 }), { key: 'rock' });
    this.leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: TEX.foliage, alphaTest: 0.42 });

    // tree meshes: [type] -> { A: {bark, leaf}, B: {bark, leaf} }
    this.trees = [];
    const R = mulberry32(4242);
    const capA = 700, capB = quality.treeFar ? 4200 : 1800;
    TREES.forEach((def, ti) => {
      const l0 = def.build(mulberry32(100 + ti), 0), l1 = def.build(mulberry32(100 + ti), 1);
      const mk = (vb, mat, cap, shadow, isLeaf) => {
        if (!vb.p.length) return null;
        const m = new THREE.InstancedMesh(vb.geometry(), mat, cap);
        m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (isLeaf && shadow) m.customDepthMaterial = this.leafDepth;
        scene.add(m); this.objs.push(m); return m;
      };
      const A = { bark: mk(l0.bark, this.barkMat, capA, true, false), leaf: mk(l0.leaf, this.leafMat, capA, true, true) };
      const B = { bark: mk(l1.bark, this.barkMat, capB, false, false), leaf: mk(l1.leaf, this.leafMat, capB, false, true) };
      if (A.leaf && A.bark) A.leaf.instanceMatrix = A.bark.instanceMatrix;
      if (B.leaf && B.bark) B.leaf.instanceMatrix = B.bark.instanceMatrix;
      this.trees.push({ def, A, B, w: l0.w, h: l0.h, geo0: l0 });
    });
    this.smalls = SMALLS.map((k, i) => {
      const isRock = i >= 6;
      const m = new THREE.InstancedMesh(isRock ? rockGeo(7 + i) : plantGeo(k), isRock ? this.rockMat : this.leafMat, 2600);
      m.count = 0; m.frustumCulled = false; m.castShadow = isRock; m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(2600 * 3).fill(1), 3);
      scene.add(m); this.objs.push(m); return m;
    });
    this.bakeImpostors(renderer);
    this.initGrass();
  }

  dispose() { for (const o of this.objs) { this.scene.remove(o); o.geometry.dispose(); } this.impRT.dispose(); this.objs.length = 0; }

  bakeImpostors(renderer) {
    const NT = TREES.length, CW = 192, CH = 256;
    const rt = new THREE.WebGLRenderTarget(NT * CW, CH, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8a8a78, 2.6));
    const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(0.5, 1, 0.8); sc.add(dl);
    const fx = GU.uFogP.value.x, cy = GU.uCloudP.value.y; GU.uFogP.value.x = 0; GU.uCloudP.value.y = 0;
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x243c14, 0); renderer.clear();
    rt.scissorTest = true;
    const sizes = [];
    this.trees.forEach((t, i) => {
      const g = new THREE.Group();
      if (t.geo0.bark.p.length) g.add(new THREE.Mesh(t.A.bark.geometry, this.barkMat));
      if (t.geo0.leaf.p.length) g.add(new THREE.Mesh(t.A.leaf.geometry, this.leafMat));
      sc.add(g);
      cam.left = -t.w / 2; cam.right = t.w / 2; cam.bottom = -0.3; cam.top = t.h; cam.updateProjectionMatrix();
      cam.position.set(0, 0, 100); cam.lookAt(0, 0, 0); cam.position.y = 0; cam.updateMatrixWorld();
      rt.viewport.set(i * CW, 0, CW, CH); rt.scissor.set(i * CW, 0, CW, CH);
      renderer.setRenderTarget(rt); renderer.autoClear = false; renderer.render(sc, cam); renderer.autoClear = true;
      sc.remove(g); sizes.push(new THREE.Vector2(t.w, t.h + 0.3));
    });
    rt.scissorTest = false; rt.viewport.set(0, 0, NT * CW, CH);
    renderer.setRenderTarget(prev); renderer.setClearColor(0x000000, 1);
    GU.uFogP.value.x = fx; GU.uCloudP.value.y = cy;

    const cap = this.q.impostors;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.impData = new Float32Array(cap * 5);
    this.impAttr = new THREE.InstancedInterleavedBuffer(this.impData, 5); this.impAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.impAttr, 3, 0));
    g.setAttribute('iPar', new THREE.InterleavedBufferAttribute(this.impAttr, 2, 3));
    g.instanceCount = 0;
    this.impMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({ tAtlas: { value: rt.texture }, uSize: { value: sizes }, uRange: { value: this.q.impRange } }, GU),
      vertexShader: /* glsl */`
attribute vec3 iPos; attribute vec2 iPar; uniform vec2 uSize[${NT}]; uniform float uRange;
varying vec2 vUv; varying vec3 vWPos; varying float vFade;
void main(){
  int ty = int(iPar.y + 0.5);
  vec2 sz = uSize[ty] * iPar.x;
  vec2 tc = cameraPosition.xz - iPos.xz; float d = length(tc);
  vec2 rt = vec2(tc.y, -tc.x) / max(d, 0.001);
  vec3 wp = iPos + vec3(rt.x, 0.0, rt.y) * position.x * sz.x + vec3(0.0, position.y * sz.y - 0.3, 0.0);
  vFade = smoothstep(215.0, 275.0, d) * (1.0 - smoothstep(uRange * 0.8, uRange, d));
  vUv = vec2((float(ty) + position.x + 0.5) / ${NT}.0, position.y);
  vWPos = wp; gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  if (vFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
      fragmentShader: /* glsl */`
uniform sampler2D tAtlas; varying vec2 vUv; varying vec3 vWPos; varying float vFade;
${ATMOS_FRAG}
void main(){
  vec4 t = texture2D(tAtlas, vUv);
  float dth = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  if (t.a < 0.5 || dth > vFade) discard;
  vec3 L = uSunColor * 0.62 * cloudShadeAt(vWPos) * (0.7 + 0.5 * vUv.y) + (uSkyZenith * 0.6 + uSkyHorizon * 0.4) * 0.42;
  gl_FragColor = vec4(applyAtmos(t.rgb * L, vWPos), 1.0);
}`,
    });
    this.impMesh = new THREE.Mesh(g, this.impMat); this.impMesh.frustumCulled = false; this.impRT = rt;
    this.scene.add(this.impMesh); this.objs.push(this.impMesh);
  }

  initGrass() {
    const pos = [], uv = [], idx = [];
    for (let b = 0; b < 3; b++) {
      const a = b * 2.094 + 0.3, c = Math.cos(a), s = Math.sin(a), ox = c * 0.07, oz = s * 0.07, o = pos.length / 3;
      const lean = 0.16;
      for (const [w, h] of [[1, 0], [0.78, 0.45], [0, 1]]) for (const sd of (w ? [-1, 1] : [0])) {
        pos.push(ox + (-s) * sd * 0.013 * w + c * lean * h * h, h, oz + c * sd * 0.013 * w + s * lean * h * h); uv.push(sd * 0.5 + 0.5, h);
      }
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    this.gPer = this.q.grassPerCell; this.gCap = GG * GG * this.gPer;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    this.gData = new Float32Array(this.gCap * 11);
    this.gBuf = new THREE.InstancedInterleavedBuffer(this.gData, 11); this.gBuf.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aInst', new THREE.InterleavedBufferAttribute(this.gBuf, 4, 0));
    g.setAttribute('aInst2', new THREE.InterleavedBufferAttribute(this.gBuf, 4, 4));
    g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(this.gBuf, 3, 8));
    g.instanceCount = this.gCap;
    this.gU = { uGrassR: { value: GC * GG / 2 - 3 } };
    const mat = patchMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), {
      key: 'grass', uniforms: this.gU,
      vPars: 'attribute vec4 aInst; attribute vec4 aInst2; attribute vec3 aCol; varying float vGH; varying vec3 vGCol; uniform float uGrassR;\n',
      vNormal: 'objectNormal = vec3(0.0, 1.0, 0.0);\n',
      vBegin: /* glsl */`
float gh_ = aInst2.x; float gc_ = cos(aInst.w), gs_ = sin(aInst.w);
vec3 lp_ = vec3(position.x * aInst2.y, position.y * gh_, position.z * aInst2.y);
lp_.xz = vec2(lp_.x * gc_ + lp_.z * gs_, -lp_.x * gs_ + lp_.z * gc_);
vec3 gb_ = aInst.xyz; float tip_ = position.y;
vec2 wn_ = texture2D(uNoiseTex, gb_.xz * 0.012 + uTime * vec2(0.05, 0.03)).rg - 0.5;
vec2 bend_ = (wn_ * 1.5 + vec2(sin(uTime * 1.7 + gb_.x * 0.4), cos(uTime * 1.3 + gb_.z * 0.4)) * 0.1) * uWind;
vec2 dp_ = gb_.xz - uPlayer.xz; float pd_ = length(dp_);
float push_ = (1.0 - smoothstep(0.0, uPlayer.w * 1.4 + 0.5, pd_)) * step(abs(gb_.y - uPlayer.y), uPlayer.w * 2.0 + 1.0);
bend_ += dp_ / max(pd_, 0.001) * push_ * 1.1;
lp_.xz += bend_ * tip_ * tip_ * gh_ * 0.55;
lp_.y -= (dot(bend_, bend_) * 0.16 + push_ * 0.45) * tip_ * gh_;
lp_.y *= 1.0 - smoothstep(uGrassR * 0.7, uGrassR, distance(gb_.xz, cameraPosition.xz));
transformed = gb_ + lp_;
vGH = tip_; vGCol = aCol;
`,
      fPars: 'varying float vGH; varying vec3 vGCol;\n', fNormal: 'normal = normalize(vNormal);\n',
      fMap: 'diffuseColor.rgb = vGCol * mix(0.45, 1.15, vGH);\n',
      fLight: 'outgoingLight += diffuseColor.rgb * uSunColor * 0.22 * vGH;\n',
    });
    this.grass = new THREE.Mesh(g, mat); this.grass.frustumCulled = false; this.grass.receiveShadow = true;
    this.scene.add(this.grass); this.objs.push(this.grass);
    this.gSlot = new Int32Array(GG * GG * 2).fill(1 << 30); this.gMax = 30;
    this.gH = new Float32Array(25); this.gB = new Float32Array(6);
  }

  genGrassCell(cx, cz, slot) {
    const x0 = cx * GC, z0 = cz * GC, D = this.gData, per = this.gPer, H = this.gH, bw = this.gB;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) H[j * 5 + i] = heightAt(x0 + i * 2, z0 + j * 2, j === 2 && i === 2 ? bw : _bw);
    let dens = 0, hh = 0, cr = 0, cg = 0, cb = 0;
    for (let k = 0; k < 6; k++) { const w = bw[k]; dens += w * GRASS_DENS[k]; hh += w * GRASS_H[k]; cr += w * GRASS_COL[k][0]; cg += w * GRASS_COL[k][1]; cb += w * GRASS_COL[k][2]; }
    const R = mulberry32((cx * 73856093) ^ (cz * 19349663));
    let o = slot * per * 11;
    for (let n = 0; n < per; n++, o += 11) {
      const fx = R() * 3.999, fz = R() * 3.999, r1 = R(), r2 = R(), r3 = R();
      const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
      const h00 = H[j * 5 + i], h10 = H[j * 5 + i + 1], h01 = H[j * 5 + 5 + i], h11 = H[j * 5 + 6 + i];
      const h = h00 + (h10 - h00) * tx + (h01 - h00) * tz + (h00 - h10 - h01 + h11) * tx * tz;
      const sl = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) * 0.5;
      const ok = r1 < dens && h > 0.7 && h < 200 && sl < 0.55;
      D[o] = x0 + fx * 2; D[o + 1] = h - 0.03; D[o + 2] = z0 + fz * 2; D[o + 3] = r2 * 6.283;
      D[o + 4] = ok ? hh * (0.6 + r3 * 0.8) * Math.min(1, (h - 0.5) * 0.8) : 0; D[o + 5] = 0.8 + r2 * 0.9; D[o + 6] = 0; D[o + 7] = 0;
      const v = 0.75 + r3 * 0.5; D[o + 8] = cr * v * (0.9 + r1 * 0.25); D[o + 9] = cg * v; D[o + 10] = cb * v;
    }
  }

  updateGrass(cam, groundY) {
    const show = cam.y - groundY < 70 && cam.y > -1;
    this.grass.visible = show; if (!show) return;
    const cx0 = Math.floor(cam.x / GC) - GG / 2, cz0 = Math.floor(cam.z / GC) - GG / 2;
    let built = 0;
    for (let j = 0; j < GG; j++) for (let i = 0; i < GG; i++) {
      const cx = cx0 + i, cz = cz0 + j, slot = (((cz % GG) + GG) % GG) * GG + (((cx % GG) + GG) % GG);
      if (this.gSlot[slot * 2] !== cx || this.gSlot[slot * 2 + 1] !== cz) {
        if (built >= this.gMax) continue;
        this.gSlot[slot * 2] = cx; this.gSlot[slot * 2 + 1] = cz; this.genGrassCell(cx, cz, slot);
        this.gBuf.addUpdateRange(slot * this.gPer * 11, this.gPer * 11); built++;
      }
    }
    if (built) this.gBuf.needsUpdate = true;
  }

  genNear(cx, cz) {
    const R = mulberry32((cx * 92821) ^ (cz * 68917) ^ 0x5bd1), trees = [], smalls = [], x0 = cx * CELL, z0 = cz * CELL, bw = _bw;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
      const x = x0 + (i + R()) * CELL / 5, z = z0 + (j + R()) * CELL / 5, r1 = R(), r2 = R(), r3 = R();
      const h = heightAt(x, z, bw);
      if (h < 0.7 || h > 230) continue;
      if (r1 > forestAt(x, z, bw)) continue;
      const ty = pickTree(bw, h, r2); if (ty < 0) continue;
      if (slopeAt(x, z, 2) > 0.3) continue;
      trees.push(x, h - 0.1, z, 0.72 + r3 * 0.6, r1 * 97, ty);
    }
    for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
      const x = x0 + (i + R()) * CELL / 7, z = z0 + (j + R()) * CELL / 7, r1 = R(), r2 = R(), r3 = R();
      const h = heightAt(x, z, bw), b = pickBiome(bw, r2);
      let ty = -1, sc = 0.7 + r3 * 0.7, cr = 1, cg = 1, cb = 1;
      if (h < -1.5) { if (h > -40) { if (r1 < 0.06) { ty = SM.KELP; cr = 0.5; cg = 0.75; cb = 0.4; } else if (r1 < 0.1) { ty = SM.ROCK1; sc = 0.4 + r3 * r3 * 2.4; } } }
      else if (h < 1.0) { if (b !== 2 && b !== 4 && r1 < 0.42) ty = SM.REED; }
      else if (h < 230) {
        const rockish = () => { ty = r3 > 0.5 ? SM.ROCK1 : SM.ROCK2; sc = 0.35 + r3 * r3 * r3 * 3.4; };
        if (b === 0) { if (r1 < 0.07) ty = SM.BUSH; else if (r1 < 0.2) { ty = SM.FLOWER; const q = (r2 * 31) % 1; if (q < 0.3) { cr = 1.2; cg = 0.75; cb = 0.4; } else if (q < 0.55) { cr = 1.1; cg = 0.6; cb = 1.0; } } else if (r1 < 0.225) rockish(); }
        else if (b === 1) { if (r1 < 0.42) ty = SM.FERN; else if (r1 < 0.55) ty = SM.BUSH; else if (r1 < 0.58) { rockish(); cr = 0.7; cg = 0.85; cb = 0.6; } }
        else if (b === 2) { if (r1 < 0.05) { ty = SM.DRY; cr = 1.7; cg = 1.35; cb = 0.7; } else if (r1 < 0.12) { rockish(); cr = 1.35; cg = 1.0; cb = 0.75; } }
        else if (b === 3) { if (r1 < 0.26) { ty = SM.DRY; cr = 1.8; cg = 1.5; cb = 0.7; sc *= 1.2; } else if (r1 < 0.3) ty = SM.BUSH; else if (r1 < 0.34) { rockish(); cr = 1.25; cg = 1.0; cb = 0.8; } }
        else if (b === 4) { if (r1 < 0.08) { rockish(); cr = 0.95; cg = 1.0; cb = 1.1; } }
        else { if (r1 < 0.36) ty = SM.FERN; else if (r1 < 0.44) ty = SM.BUSH; else if (r1 < 0.5) { rockish(); cr = 0.5; cg = 0.48; cb = 0.5; } }
      }
      if (ty >= 0) smalls.push(x, h - (ty >= 6 ? sc * 0.12 : 0.04), z, sc, r1 * 97, ty, cr, cg, cb);
    }
    return { trees, smalls };
  }

  genFar(cx, cz) {
    const R = mulberry32((cx * 39119) ^ (cz * 81173) ^ 0x1f3d), out = [], x0 = cx * FCELL, z0 = cz * FCELL, bw = _bw, n = this.q.farSlots;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = x0 + (i + R()) * FCELL / n, z = z0 + (j + R()) * FCELL / n, r1 = R(), r2 = R(), r3 = R();
      const h = heightAt(x, z, bw);
      if (h < 0.7 || h > 230 || r1 > forestAt(x, z, bw)) continue;
      const ty = pickTree(bw, h, r2); if (ty < 0) continue;
      out.push(x, h, z, (0.9 + r3 * 0.6) * 1.25, ty);
    }
    return new Float32Array(out);
  }

  rebuildNear(pcx, pcz) {
    const cntA = new Int32Array(TREES.length), cntB = new Int32Array(TREES.length), cntS = new Int32Array(SMALLS.length);
    const put = (arr, k, x, y, z, s, rot) => {
      const o = k * 16, c = Math.cos(rot) * s, sn = Math.sin(rot) * s;
      arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0; arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0; arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
    };
    for (let dz = -RB; dz <= RB; dz++) for (let dx = -RB; dx <= RB; dx++) {
      const cell = this.near.get((pcx + dx) + ',' + (pcz + dz)); if (!cell) continue;
      const ring = Math.max(Math.abs(dx), Math.abs(dz)), T = cell.trees;
      for (let i = 0; i < T.length; i += 6) {
        const ty = T[i + 5], t = this.trees[ty], tier = ring <= RA ? t.A : t.B, cnt = ring <= RA ? cntA : cntB;
        const m = tier.bark || tier.leaf; if (cnt[ty] >= m.instanceMatrix.count) continue;
        put(m.instanceMatrix.array, cnt[ty]++, T[i], T[i + 1], T[i + 2], T[i + 3], T[i + 4]);
      }
      if (ring <= RA + 1) {
        const S = cell.smalls;
        for (let i = 0; i < S.length; i += 9) {
          const ty = S[i + 5], m = this.smalls[ty]; if (cntS[ty] >= 2600) continue;
          const k = cntS[ty]++; put(m.instanceMatrix.array, k, S[i], S[i + 1], S[i + 2], S[i + 3], S[i + 4]);
          const ca = m.instanceColor.array; ca[k * 3] = S[i + 6]; ca[k * 3 + 1] = S[i + 7]; ca[k * 3 + 2] = S[i + 8];
        }
      }
    }
    this.trees.forEach((t, ty) => {
      for (const [tier, cnt] of [[t.A, cntA], [t.B, cntB]]) {
        if (tier.bark) { tier.bark.count = cnt[ty]; tier.bark.instanceMatrix.needsUpdate = true; }
        if (tier.leaf) { tier.leaf.count = cnt[ty]; tier.leaf.instanceMatrix.needsUpdate = true; }
      }
    });
    this.smalls.forEach((m, ty) => { m.count = cntS[ty]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
  }

  rebuildFar(fcx, fcz) {
    const RF = Math.ceil(this.q.impRange / FCELL), D = this.impData, cap = D.length / 5; let n = 0;
    for (let dz = -RF; dz <= RF; dz++) for (let dx = -RF; dx <= RF; dx++) {
      if (dx * dx + dz * dz > (RF + 0.5) * (RF + 0.5)) continue;
      const c = this.far.get((fcx + dx) + ',' + (fcz + dz)); if (!c) continue;
      const k = Math.min(c.length / 5, cap - n); D.set(k * 5 === c.length ? c : c.subarray(0, k * 5), n * 5); n += k;
    }
    this.impMesh.geometry.instanceCount = n; this.impAttr.needsUpdate = true;
  }

  // Streams cells around the camera; returns true while work is still pending.
  update(cam, groundY, budget) {
    const t0 = performance.now();
    const pcx = Math.floor(cam.x / CELL), pcz = Math.floor(cam.z / CELL);
    if (pcx !== this.pcx || pcz !== this.pcz) { this.pcx = pcx; this.pcz = pcz; this.dirtyNear = true; }
    let pending = false, made = false;
    if (this.dirtyNear) for (let ring = 0; ring <= RB && !pending; ring++) for (let dz = -ring; dz <= ring && !pending; dz++) for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
      const key = (pcx + dx) + ',' + (pcz + dz);
      if (!this.near.has(key)) { this.near.set(key, this.genNear(pcx + dx, pcz + dz)); made = true; if (performance.now() - t0 > budget) { pending = true; break; } }
    }
    if (made || this.dirtyNear) { this.rebuildNear(pcx, pcz); this.dirtyNear = pending; }
    const fcx = Math.floor(cam.x / FCELL), fcz = Math.floor(cam.z / FCELL);
    if (fcx !== this.fcx || fcz !== this.fcz) { this.fcx = fcx; this.fcz = fcz; this.dirtyFar = true; }
    if (!pending && this.dirtyFar) {
      const RF = Math.ceil(this.q.impRange / FCELL); let fmade = false, fp = false;
      for (let dz = -RF; dz <= RF && !fp; dz++) for (let dx = -RF; dx <= RF; dx++) {
        if (dx * dx + dz * dz > (RF + 0.5) * (RF + 0.5)) continue;
        const key = (fcx + dx) + ',' + (fcz + dz);
        if (!this.far.has(key)) { this.far.set(key, this.genFar(fcx + dx, fcz + dz)); fmade = true; if (performance.now() - t0 > budget) { fp = true; break; } }
      }
      if (fmade || this.dirtyFar) { this.rebuildFar(fcx, fcz); this.dirtyFar = fp; }
      pending = fp;
    }
    if (this.near.size > 3000) { for (const k of this.near.keys()) { this.near.delete(k); if (this.near.size < 2000) break; } this.dirtyNear = true; }
    if (this.far.size > 4000) { for (const k of this.far.keys()) { this.far.delete(k); if (this.far.size < 3000) break; } this.dirtyFar = true; }
    this.updateGrass(cam, groundY);
    return pending;
  }
}
