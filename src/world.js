// World definition: biome regions, analytic height field, baked biome maps.
import { makeNoise2D, fbm, ridged, clamp01, smooth, sstep } from './noise.js';

export const SEED = 77123;
export const WORLD_SIZE = 10240, WORLD_HALF = 5120, PLAY_R = 4900;
export const BIOME = { MEADOW: 0, JUNGLE: 1, DESERT: 2, SAVANNA: 3, SNOW: 4, PREHIST: 5 };
export const BIOME_NAMES = ['Луга', 'Джунгли', 'Пустыня', 'Саванна', 'Снежные холмы', 'Затерянная долина'];
export const BIOME_COLORS = [[104, 150, 62], [38, 98, 44], [214, 180, 112], [176, 150, 78], [236, 242, 248], [72, 98, 58]];

// x, z, biome, name, distance scale (larger = smaller region)
export const REGIONS = [
  [0, 0, 0, 'Тихие луга', 1.0],
  [-1350, -750, 0, 'Оленьи холмы', 1.05],
  [1500, -1300, 0, 'Северный бор', 1.1],
  [-300, -2400, 4, 'Ледяные холмы', 0.95],
  [-2100, -2100, 4, 'Белые хребты', 1.0],
  [1600, -2900, 4, 'Морозный предел', 1.0],
  [2100, 300, 1, 'Изумрудные джунгли', 0.95],
  [3200, -900, 1, 'Туманная сельва', 1.0],
  [900, 1500, 1, 'Южные заросли', 1.2],
  [2700, 2150, 5, 'Затерянная долина', 0.9],
  [1500, 3200, 5, 'Древние топи', 1.05],
  [-250, 2500, 2, 'Золотые дюны', 0.95],
  [-1900, 3000, 2, 'Красная пустошь', 1.0],
  [-3300, -500, 2, 'Соляная пустыня', 1.1],
  [-2000, 650, 3, 'Янтарная саванна', 0.95],
  [-3200, 1750, 3, 'Сухие равнины', 1.0],
];
export const VOLCANO = { x: 2850, z: 2350 };

const nWarp = makeNoise2D(SEED + 1), nCoast = makeNoise2D(SEED + 2), nHill = makeNoise2D(SEED + 3),
  nRidge = makeNoise2D(SEED + 4), nDet = makeNoise2D(SEED + 5), nRiver = makeNoise2D(SEED + 6),
  nLake = makeNoise2D(SEED + 7), nDune = makeNoise2D(SEED + 8), nForest = makeNoise2D(SEED + 9);

const NR = REGIONS.length;
const RX = new Float32Array(NR), RZ = new Float32Array(NR), RS = new Float32Array(NR), RB = new Uint8Array(NR);
for (let i = 0; i < NR; i++) { RX[i] = REGIONS[i][0]; RZ[i] = REGIONS[i][1]; RB[i] = REGIONS[i][2]; RS[i] = REGIONS[i][4]; }
const _d = new Float32Array(NR);
const BLEND = 240;
export const lastSample = { region: 0 };

// Biome weights (sum = 1) at a world position.
export function biomeAt(x, z, out) {
  const wx = x + 260 * nWarp(x * 0.00065, z * 0.00065) + 55 * nWarp(x * 0.003 + 9.1, z * 0.003 - 4.2);
  const wz = z + 260 * nWarp(x * 0.00065 + 31.7, z * 0.00065 - 11.3) + 55 * nWarp(x * 0.003 - 17.3, z * 0.003 + 8.8);
  let dmin = 1e9, imin = 0;
  for (let i = 0; i < NR; i++) {
    const dx = wx - RX[i], dz = wz - RZ[i];
    const d = Math.sqrt(dx * dx + dz * dz) * RS[i];
    _d[i] = d; if (d < dmin) { dmin = d; imin = i; }
  }
  out[0] = out[1] = out[2] = out[3] = out[4] = out[5] = 0;
  let sum = 0;
  for (let i = 0; i < NR; i++) {
    const t = 1 - (_d[i] - dmin) / BLEND;
    if (t > 0) { const w = t * t * (3 - 2 * t); out[RB[i]] += w; sum += w; }
  }
  const inv = 1 / sum;
  out[0] *= inv; out[1] *= inv; out[2] *= inv; out[3] *= inv; out[4] *= inv; out[5] *= inv;
  lastSample.region = imin;
  return out;
}

export function coastParam(x, z) {
  return Math.sqrt(x * x + z * z) + 380 * nCoast(x * 0.0005, z * 0.0005) + 90 * nCoast(x * 0.0021 + 5.5, z * 0.0021 + 1.7);
}

// base, hills (n1), ridges (n2), detail (n3)
const HPAR = [
  [13, 15, 8, 1.4],
  [11, 13, 30, 2.2],
  [15, 9, 5, 0.4],
  [14, 7, 4, 0.8],
  [38, 36, 190, 3.2],
  [20, 18, 85, 2.6],
];
const RIVER_W = [0.03, 0.034, 0.012, 0.022, 0.02, 0.03];
const _hb = new Float32Array(6);

export function heightAt(x, z, bwOut) {
  const bw = biomeAt(x, z, bwOut || _hb);
  const n1 = fbm(nHill, x * 0.0011, z * 0.0011, 4);
  let n2 = ridged(nRidge, x * 0.0012, z * 0.0012, 4); n2 = Math.pow(n2, 1.4) * 1.25;
  const n3 = fbm(nDet, x * 0.011, z * 0.011, 3);
  let base = 0, a1 = 0, a2 = 0, a3 = 0, rw = 0;
  for (let k = 0; k < 6; k++) {
    const w = bw[k];
    if (w > 0) { const p = HPAR[k]; base += w * p[0]; a1 += w * p[1]; a2 += w * p[2]; a3 += w * p[3]; rw += w * RIVER_W[k]; }
  }
  let h = base + a1 * n1 + a2 * n2 + a3 * n3;
  if (bw[2] > 0.001) {
    const dq = x * 0.819 + z * 0.574, dp = -x * 0.574 + z * 0.819;
    const d1 = 1 - Math.abs(nDune(dq * 0.0075 + n1 * 1.4, dp * 0.0022));
    const d2 = 1 - Math.abs(nDune(dq * 0.019 + 7.7, dp * 0.006 + 3.1));
    h += bw[2] * (9 * d1 * d1 + 2.2 * d2 * d2 - 3.5);
  }
  // volcano
  const vdx = x - VOLCANO.x, vdz = z - VOLCANO.z, vr2 = vdx * vdx + vdz * vdz;
  if (vr2 < 1960000) {
    h += (400 * Math.exp(-vr2 / 217800) - 150 * Math.exp(-vr2 / 9800)) * (0.88 + 0.12 * n3);
  }
  // rivers and lakes fade out on high ground
  const hf = h > 40 ? Math.max(0, 1 - (h - 40) / 50) : 1;
  if (hf > 0) {
    const rv = Math.abs(nRiver(x * 0.00042 + 0.25 * n1, z * 0.00042 - 0.25 * n1));
    let rm = 1 - rv / rw;
    if (rm > 0) { rm = rm * rm * (3 - 2 * rm) * hf; h = h * (1 - rm) - 5.5 * rm; }
    const lk = nLake(x * 0.00055 + 3.3, z * 0.00055 - 7.1);
    if (lk > 0.56) { const lm = smooth((lk - 0.56) / 0.2) * hf; h = h * (1 - lm) + (-13 + 3 * n3) * lm; }
  }
  // starting pond
  const pdx = x - 150, pdz = z + 130, pd = Math.sqrt(pdx * pdx + pdz * pdz);
  if (pd < 150) { const lm = smooth((150 - pd) / 85); h = h * (1 - lm) - 4.2 * lm; }
  // coast and ocean floor
  const cr = coastParam(x, z);
  if (cr > 3730) {
    const land = smooth((4250 - cr) / 520);
    const off = Math.max(0, cr - 3990);
    let floor = -2.5 - Math.min(off * 0.075, 26) - Math.min(Math.max(0, off - 420) * 0.11, 62) + 3 * n3 + 5 * n1;
    const isl = nLake(x * 0.0013 + 50.5, z * 0.0013 + 50.5);
    if (isl > 0.56 && cr < 4850) floor += (isl - 0.56) * 240 * Math.min(1, off / 250) * smooth((4850 - cr) / 200);
    h = h * land + floor * (1 - land);
  }
  return h;
}

const _nb = new Float32Array(6);
// Returns slope (0 flat .. 1 vertical) and writes the normal into out (if given).
export function slopeAt(x, z, e, out) {
  e = e || 1.5;
  const hx = heightAt(x - e, z, _nb) - heightAt(x + e, z, _nb);
  const hz = heightAt(x, z - e, _nb) - heightAt(x, z + e, _nb);
  const l = Math.sqrt(hx * hx + 4 * e * e + hz * hz);
  if (out) { out.x = hx / l; out.y = 2 * e / l; out.z = hz / l; }
  return 1 - 2 * e / l;
}

// Tree density 0..1 for a biome mix.
export function forestAt(x, z, bw) {
  const f = clamp01(0.5 + 0.95 * nForest(x * 0.0016, z * 0.0016));
  return bw[0] * f * f * 0.85 + bw[1] * (0.72 + 0.28 * f) + bw[2] * 0.015 + bw[3] * 0.11 * f + bw[4] * f * 0.6 + bw[5] * (0.3 + 0.5 * f);
}

export function isSea(x, z) { return coastParam(x, z) > 3960; }
// 0 warm sea, 1 cold sea, 2 ancient sea
export function seaZone(x, z) { if (x > 700 && z > 700) return 2; if (z < -700) return 1; return 0; }

export function regionAt(x, z) {
  const h = heightAt(x, z, _nb);
  const ri = lastSample.region;
  if (h < -1.2) {
    if (isSea(x, z)) return { name: ['Тёплое море', 'Холодное море', 'Древнее море'][seaZone(x, z)], biome: -1, water: true, sea: true };
    return { name: 'Воды: ' + REGIONS[ri][3], biome: REGIONS[ri][2], water: true, sea: false };
  }
  return { name: REGIONS[ri][3], biome: REGIONS[ri][2], water: false, sea: false };
}

export function dominantBiome(bw) {
  let b = 0, m = bw[0];
  for (let k = 1; k < 6; k++) if (bw[k] > m) { m = bw[k]; b = k; }
  return b;
}

export function findSpawn() {
  const bw = new Float32Array(6);
  for (let r = 20; r < 600; r += 14) {
    for (let a = 0; a < 6.28; a += 0.5) {
      const x = Math.cos(a + r) * r, z = Math.sin(a + r) * r;
      const h = heightAt(x, z, bw);
      if (h > 3 && h < 30 && bw[0] > 0.9 && slopeAt(x, z, 3) < 0.03) return { x, z, h };
    }
  }
  return { x: 30, z: 30, h: heightAt(30, 30) };
}

// Bakes biome weights into two RGBA8 maps: A = jungle, desert, savanna, snow; B = prehist, forest, 0, 1.
export function bakeBiomeMaps(n) {
  const A = new Uint8Array(n * n * 4), Bm = new Uint8Array(n * n * 4), bw = new Float32Array(6);
  for (let j = 0; j < n; j++) {
    const z = (j + 0.5) / n * WORLD_SIZE - WORLD_HALF;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * WORLD_SIZE - WORLD_HALF;
      biomeAt(x, z, bw);
      const o = (j * n + i) * 4;
      A[o] = bw[1] * 255; A[o + 1] = bw[2] * 255; A[o + 2] = bw[3] * 255; A[o + 3] = bw[4] * 255;
      Bm[o] = bw[5] * 255; Bm[o + 1] = clamp01(forestAt(x, z, bw)) * 255; Bm[o + 2] = 0; Bm[o + 3] = 255;
    }
  }
  return { A, B: Bm };
}

// Paints a top-down map (biome colors, water, hill shading) into an ImageData-like RGBA array.
export function paintMap(data, n) {
  const bw = new Float32Array(6);
  const step = WORLD_SIZE / n;
  for (let j = 0; j < n; j++) {
    const z = (j + 0.5) * step - WORLD_HALF;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * step - WORLD_HALF;
      const h = heightAt(x, z, bw);
      const hl = heightAt(x - step * 0.6, z - step * 0.6, _nb);
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < 6; k++) { const c = BIOME_COLORS[k], w = bw[k]; r += c[0] * w; g += c[1] * w; b += c[2] * w; }
      if (h > 210 && bw[5] < 0.5) { const s = sstep(210, 270, h); r += (238 - r) * s; g += (243 - g) * s; b += (250 - b) * s; }
      const sh = clamp01(0.5 + (h - hl) / (step * 0.9)) * 0.7 + 0.55;
      r *= sh; g *= sh; b *= sh;
      if (h < 0) {
        const d = clamp01(-h / 40);
        r = 46 - 26 * d; g = 128 - 62 * d; b = 168 - 58 * d;
      }
      const o = (j * n + i) * 4;
      data[o] = r > 255 ? 255 : r; data[o + 1] = g > 255 ? 255 : g; data[o + 2] = b > 255 ? 255 : b; data[o + 3] = 255;
    }
  }
}
