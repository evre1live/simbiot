// Quadtree LOD terrain with skirts and a biome-splatted PBR material.
import * as THREE from 'three';
import { heightAt, WORLD_HALF, bakeBiomeMaps } from './world.js';
import { patchMaterial } from './atmos.js';
import { TEX } from './textures.js';

const N = 32, NV = N + 1, NE = N + 3;
const ROOT = 2560, MIN_SIZE = 40, SPLIT_K = 1.75;
const _H = new Float32Array(NE * NE);

function makeIndex() {
  const idx = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * NV + i, b = a + 1, c = a + NV, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const S = NV * NV;
  const edge = (main, sk) => {
    for (let k = 0; k < N; k++) {
      const a = main(k), b = main(k + 1), c = sk + k, d = sk + k + 1;
      idx.push(a, c, b, b, c, d, a, b, c, b, d, c);
    }
  };
  edge((k) => k, S); edge((k) => N * NV + k, S + NV); edge((k) => k * NV, S + 2 * NV); edge((k) => k * NV + N, S + 3 * NV);
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}
const INDEX = makeIndex();

function buildGeometry(x0, z0, size, info) {
  const s = size / N;
  for (let j = 0; j < NE; j++) { const z = z0 + (j - 1) * s; for (let i = 0; i < NE; i++) _H[j * NE + i] = heightAt(x0 + (i - 1) * s, z); }
  const nv = NV * NV + 4 * NV, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
  let minY = 1e9, maxY = -1e9;
  for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
    const h = _H[(j + 1) * NE + i + 1], k = (j * NV + i) * 3;
    pos[k] = i * s; pos[k + 1] = h; pos[k + 2] = j * s;
    const nx = _H[(j + 1) * NE + i] - _H[(j + 1) * NE + i + 2], nz = _H[j * NE + i + 1] - _H[(j + 2) * NE + i + 1], ny = 2 * s;
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    nor[k] = nx * l; nor[k + 1] = ny * l; nor[k + 2] = nz * l;
    if (h < minY) minY = h; if (h > maxY) maxY = h;
  }
  const drop = size * 0.05 + 1.5, S = NV * NV;
  const skirt = (src, dst) => {
    const a = src * 3, b = dst * 3;
    pos[b] = pos[a]; pos[b + 1] = pos[a + 1] - drop; pos[b + 2] = pos[a + 2];
    nor[b] = nor[a]; nor[b + 1] = nor[a + 1]; nor[b + 2] = nor[a + 2];
  };
  for (let k = 0; k < NV; k++) { skirt(k, S + k); skirt(N * NV + k, S + NV + k); skirt(k * NV, S + 2 * NV + k); skirt(k * NV + N, S + 3 * NV + k); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(INDEX);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (minY + maxY) / 2, size / 2), Math.hypot(size * 0.7072, (maxY - minY) / 2 + drop));
  info.minY = minY; info.maxY = maxY;
  return g;
}

const TERRAIN_FRAG_PARS = /* glsl */`
uniform sampler2D uBiomeA; uniform sampler2D uBiomeB;
uniform highp sampler2DArray uTerA; uniform highp sampler2DArray uTerN;
varying vec3 vWNrm;
`;
const TERRAIN_MAP = /* glsl */`
vec3 Ng = normalize(vWNrm);
vec2 wuv = vWPos.xz;
float tdist = length(vWPos - cameraPosition);
vec4 nzA = texture2D(uNoiseTex, wuv * 0.0021);
vec4 nzB = texture2D(uNoiseTex, wuv * 0.019);
vec2 buv = (wuv + (nzA.xy - 0.5) * 70.0 + (nzB.zw - 0.5) * 16.0) / 10240.0 + 0.5;
vec4 bA = texture2D(uBiomeA, buv); vec4 bB = texture2D(uBiomeB, buv);
float wJ = bA.r, wD = bA.g, wV = bA.b, wS = bA.a, wP = bB.r;
float wM = max(0.0, 1.0 - wJ - wD - wV - wS - wP);
wM = pow(wM, 2.2); wJ = pow(wJ, 2.2); wD = pow(wD, 2.2); wV = pow(wV, 2.2); wS = pow(wS, 2.2); wP = pow(wP, 2.2);
float wsum = wM + wJ + wD + wV + wS + wP + 1e-5;
wM /= wsum; wJ /= wsum; wD /= wsum; wV /= wsum; wS /= wsum; wP /= wsum;
float hgt = vWPos.y;
float slope = 1.0 - Ng.y;
float alp = smoothstep(205.0, 265.0, hgt + (nzA.b - 0.5) * 70.0) * (1.0 - wP);
float snowW = max(wS, alp);
float oth = (1.0 - snowW) / max(1.0 - wS, 1e-4);
float rockW = smoothstep(0.26, 0.46, slope - 0.1 * snowW + (nzB.r - 0.5) * 0.16);
float beach = (1.0 - smoothstep(0.5, 3.0, hgt + (nzB.g - 0.5) * 1.5)) * (1.0 - snowW * 0.6);
float l6 = rockW * (1.0 - beach * 0.6);
float l7 = beach * (1.0 - l6);
float rest = 1.0 - l6 - l7;
float l0 = wM * oth * rest, l1 = wJ * oth * rest, l2 = wD * oth * rest, l3 = wV * oth * rest, l4 = snowW * rest, l5 = wP * oth * rest;
vec2 uv1 = wuv * 0.23, uv2 = wuv * 0.037;
vec2 dx1 = dFdx(uv1), dy1 = dFdy(uv1), dx2 = dFdx(uv2), dy2 = dFdy(uv2);
vec3 dpx = dFdx(vWPos) * 0.11, dpy = dFdy(vWPos) * 0.11;
float farMix = smoothstep(20.0, 130.0, tdist) * 0.8;
float nearN = 1.0 - smoothstep(110.0, 230.0, tdist);
vec3 alb = vec3(0.0); vec2 nacc = vec2(0.0); float rgh = 0.0;
#define TLAYER(idx, w, tint, r) if (w > 0.004) { vec3 c_ = mix(textureGrad(uTerA, vec3(uv1, idx), dx1, dy1).rgb, textureGrad(uTerA, vec3(uv2, idx), dx2, dy2).rgb, farMix); alb += c_ * (tint) * w; if (nearN > 0.0) nacc += (textureGrad(uTerN, vec3(uv1, idx), dx1, dy1).xy * 2.0 - 1.0) * w; rgh += r * w; }
TLAYER(0.0, l0, mix(vec3(0.82, 0.98, 0.72), vec3(1.12, 1.02, 0.86), nzA.r) * mix(0.85, 1.1, nzB.a), 0.95)
TLAYER(1.0, l1, mix(vec3(0.8, 0.95, 0.75), vec3(1.05), nzA.g), 0.9)
TLAYER(2.0, l2, mix(vec3(1.0, 0.93, 0.82), vec3(1.08, 1.0, 0.9), nzA.r), 0.93)
TLAYER(3.0, l3, mix(vec3(0.9, 0.92, 0.8), vec3(1.1, 1.0, 0.85), nzA.g), 0.95)
TLAYER(4.0, l4, vec3(1.0), 0.55)
TLAYER(5.0, l5, mix(vec3(0.8, 0.85, 0.8), vec3(1.05, 1.0, 0.9), nzA.r), 0.9)
TLAYER(7.0, l7, vec3(1.0), 0.8)
vec3 nW = Ng + vec3(nacc.x, 0.0, nacc.y) * 0.9 * nearN;
if (l6 > 0.004) {
  vec3 bl = pow(abs(Ng), vec3(4.0)); bl /= (bl.x + bl.y + bl.z);
  vec2 ux = vWPos.zy * 0.11, uy = wuv * 0.11, uz = vWPos.xy * 0.11;
  vec3 rc = textureGrad(uTerA, vec3(ux, 6.0), dpx.zy, dpy.zy).rgb * bl.x + textureGrad(uTerA, vec3(uy, 6.0), dpx.xz, dpy.xz).rgb * bl.y + textureGrad(uTerA, vec3(uz, 6.0), dpx.xy, dpy.xy).rgb * bl.z;
  vec3 rTint = vec3(mix(0.8, 1.1, nzA.a));
  rTint = mix(rTint, vec3(1.35, 0.98, 0.72), (wD + wV * 0.5) * 0.8);
  rTint = mix(rTint, vec3(0.62, 0.74, 0.55), wJ * 0.6);
  rTint = mix(rTint, vec3(0.42, 0.4, 0.42), wP * 0.75);
  alb += rc * rTint * l6; rgh += 0.85 * l6;
  if (nearN > 0.0) {
    vec2 nx = textureGrad(uTerN, vec3(ux, 6.0), dpx.zy, dpy.zy).xy * 2.0 - 1.0;
    vec2 ny = textureGrad(uTerN, vec3(uy, 6.0), dpx.xz, dpy.xz).xy * 2.0 - 1.0;
    vec2 nz = textureGrad(uTerN, vec3(uz, 6.0), dpx.xy, dpy.xy).xy * 2.0 - 1.0;
    nW += (vec3(0.0, nx.y, nx.x) * bl.x + vec3(ny.x, 0.0, ny.y) * bl.y + vec3(nz.x, nz.y, 0.0) * bl.z) * l6 * 1.1 * nearN;
  }
}
vec3 canopy = vec3(0.03, 0.075, 0.02) * (wJ + wP) + vec3(0.045, 0.095, 0.03) * wM + vec3(0.035, 0.06, 0.04) * snowW + vec3(0.07, 0.09, 0.03) * (wV + wD);
alb = mix(alb, canopy, bB.g * smoothstep(260.0, 800.0, tdist) * 0.8 * rest * step(1.0, hgt));
float wet = clamp(1.0 - hgt / 1.4, 0.0, 1.0);
alb *= mix(1.0, 0.62, wet);
rgh = mix(rgh, 0.3, wet * step(0.0, hgt));
diffuseColor.rgb = alb;
vec3 tNormalW = normalize(nW);
float tRough = rgh;
`;

class Node {
  constructor(x0, z0, size, parent) {
    this.x0 = x0; this.z0 = z0; this.size = size; this.parent = parent;
    this.minY = parent ? parent.minY : -100; this.maxY = parent ? parent.maxY : 400;
    this.mesh = null; this.children = null; this.queued = false; this.dead = false; this.d = 0;
  }
  dist(c) {
    const dx = Math.max(this.x0 - c.x, 0, c.x - this.x0 - this.size);
    const dz = Math.max(this.z0 - c.z, 0, c.z - this.z0 - this.size);
    const dy = Math.max(this.minY - c.y, 0, c.y - this.maxY);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
}

export class Terrain {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    const bm = bakeBiomeMaps(1024);
    const mk = (d) => {
      const t = new THREE.DataTexture(d, 1024, 1024, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
    };
    this.biomeA = mk(bm.A); this.biomeB = mk(bm.B);
    this.uniforms = { uBiomeA: { value: this.biomeA }, uBiomeB: { value: this.biomeB }, uTerA: { value: TEX.terA }, uTerN: { value: TEX.terN } };
    this.material = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), {
      key: 'terrain', uniforms: this.uniforms,
      vPars: 'varying vec3 vWNrm;\n', vEnd: 'vWNrm = normalize(mat3(modelMatrix) * normal);\n',
      fPars: TERRAIN_FRAG_PARS, fMap: TERRAIN_MAP,
      fNormal: 'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);\n',
      fRough: 'float roughnessFactor = tRough;\n',
    });
    this.queue = [];
    this.roots = [];
    for (let z = -WORLD_HALF; z < WORLD_HALF; z += ROOT) for (let x = -WORLD_HALF; x < WORLD_HALF; x += ROOT) {
      const n = new Node(x, z, ROOT, null); this.build(n); this.roots.push(n);
    }
  }

  build(n) {
    const g = buildGeometry(n.x0, n.z0, n.size, n);
    const m = new THREE.Mesh(g, this.material);
    m.position.set(n.x0, 0, n.z0); m.matrixAutoUpdate = false; m.updateMatrix();
    m.receiveShadow = true; m.castShadow = n.size <= 160; m.visible = false;
    this.group.add(m); n.mesh = m; n.queued = false;
  }

  drop(n) {
    if (n.children) { for (const c of n.children) this.drop(c); n.children = null; }
    n.dead = true;
    if (n.mesh) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); n.mesh = null; }
  }

  visit(n, cam) {
    const d = n.dist(cam); n.d = d;
    const split = n.size > MIN_SIZE && d < n.size * SPLIT_K;
    if (split && !n.children) {
      const h = n.size / 2;
      n.children = [new Node(n.x0, n.z0, h, n), new Node(n.x0 + h, n.z0, h, n), new Node(n.x0, n.z0 + h, h, n), new Node(n.x0 + h, n.z0 + h, h, n)];
    }
    if (n.children) {
      if (!split && d > n.size * SPLIT_K * 1.15) { for (const c of n.children) this.drop(c); n.children = null; }
      else {
        let ready = true;
        for (const c of n.children) if (!c.mesh) { ready = false; if (!c.queued) { c.queued = true; this.queue.push(c); } c.d = c.dist(cam); }
        if (ready) { n.mesh.visible = false; for (const c of n.children) this.visit(c, cam); return; }
      }
    }
    n.mesh.visible = true;
  }

  // Refines around the camera; builds queued nodes within the time budget (ms).
  update(cam, budget) {
    for (const r of this.roots) this.visit(r, cam);
    if (!this.queue.length) return 0;
    const t0 = performance.now(); let built = 0;
    this.queue.sort((a, b) => b.d / b.size - a.d / a.size);
    while (this.queue.length) {
      const n = this.queue.pop();
      if (n.dead) continue;
      this.build(n); built++;
      if (performance.now() - t0 > budget) break;
    }
    return built;
  }

  get pending() { return this.queue.length; }
}
