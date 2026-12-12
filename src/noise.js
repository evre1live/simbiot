// Seeded noise utilities: simplex 2D for the world, tileable value/cell noise for textures.
export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function hash2i(x, y, s) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const GR = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1]);

export function makeNoise2D(seed) {
  const rnd = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512), pm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) { perm[i] = p[i & 255]; pm[i] = (perm[i] % 12) * 2; }
  return function (x, y) {
    const s = (x + y) * F2;
    const i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, tt = 0.5 - x0 * x0 - y0 * y0;
    if (tt > 0) { const g = pm[ii + perm[jj]]; tt *= tt; n += tt * tt * (GR[g] * x0 + GR[g + 1] * y0); }
    tt = 0.5 - x1 * x1 - y1 * y1;
    if (tt > 0) { const g = pm[ii + i1 + perm[jj + j1]]; tt *= tt; n += tt * tt * (GR[g] * x1 + GR[g + 1] * y1); }
    tt = 0.5 - x2 * x2 - y2 * y2;
    if (tt > 0) { const g = pm[ii + 1 + perm[jj + 1]]; tt *= tt; n += tt * tt * (GR[g] * x2 + GR[g + 1] * y2); }
    return 70 * n;
  };
}

export function fbm(n, x, y, oct) {
  let a = 1, f = 1, s = 0, norm = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); norm += a; a *= 0.5; f *= 2.03; }
  return s / norm;
}

export function ridged(n, x, y, oct) {
  let a = 1, f = 1, s = 0, norm = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(n(x * f, y * f)); v *= v;
    s += v * a * prev; prev = v; norm += a; a *= 0.5; f *= 2.07;
  }
  return s / norm;
}

// Tileable value noise on an integer lattice with period (px, py).
export function tn(x, y, px, py, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash2i(x0, y0, seed), b = hash2i(x1, y0, seed), c = hash2i(x0, y1, seed), d = hash2i(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// u, v in [0,1); fbm that tiles with the texture.
export function tfbm(u, v, px, py, oct, seed) {
  let a = 1, s = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * tn(u * px, v * py, px, py, seed + i * 17);
    norm += a; a *= 0.5; px *= 2; py *= 2;
  }
  return s / norm;
}

// Tileable cellular noise; writes F1, F2 into out[0], out[1] and a per-cell random into out[2].
export function tcell(u, v, per, seed, out) {
  const x = u * per, y = v * per, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = xi + dx, cy = yi + dy;
    const wx = ((cx % per) + per) % per, wy = ((cy % per) + per) % per;
    const px = cx + hash2i(wx, wy, seed), py = cy + hash2i(wx, wy, seed + 7);
    const d = (px - x) * (px - x) + (py - y) * (py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash2i(wx, wy, seed + 13); } else if (d < f2) f2 = d;
  }
  out[0] = Math.sqrt(f1); out[1] = Math.sqrt(f2); out[2] = id;
  return out;
}

export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const sstep = (a, b, x) => smooth((x - a) / (b - a));
