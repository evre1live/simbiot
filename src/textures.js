// Procedural textures: terrain layers, noise, foliage atlas, bark, water normals, caustics.
import * as THREE from 'three';
import { tn, tfbm, tcell, clamp01, sstep, mulberry32 } from './noise.js';

const S = 512;
export const NL = 8; // grass, jungle floor, sand, savanna, snow, prehistoric soil, rock, beach
const cc = [0, 0, 0];

function ramp(t, st, o) {
  let i = 1;
  while (i < st.length - 1 && t > st[i][0]) i++;
  const a = st[i - 1], b = st[i], k = clamp01((t - a[0]) / (b[0] - a[0]));
  o[0] = a[1] + (b[1] - a[1]) * k; o[1] = a[2] + (b[2] - a[2]) * k; o[2] = a[3] + (b[3] - a[3]) * k;
}
function mixTo(o, r, g, b, k) { o[0] += (r - o[0]) * k; o[1] += (g - o[1]) * k; o[2] += (b - o[2]) * k; }

const GRASS = [[0.22, 44, 62, 24], [0.48, 70, 90, 34], [0.7, 98, 114, 46], [0.95, 126, 130, 60]];
const JSOIL = [[0.2, 38, 28, 17], [0.6, 62, 47, 28], [0.9, 82, 64, 38]];
const ROCK = [[0.2, 80, 75, 68], [0.5, 114, 107, 96], [0.8, 144, 136, 122]];

const LAYERS = [
  (u, v, o) => { // grass
    const a = tfbm(u, v, 9, 9, 4, 11), b = tfbm(u, v, 24, 24, 3, 12), c = tfbm(u, v, 96, 32, 2, 13);
    ramp(clamp01(a * 0.3 + b * 0.4 + c * 0.35 - 0.02), GRASS, o); o[3] = b * 0.5 + c * 0.5;
  },
  (u, v, o) => { // jungle floor
    const a = tfbm(u, v, 4, 4, 5, 21), b = tfbm(u, v, 20, 20, 3, 22); tcell(u, v, 22, 23, cc);
    ramp(b, JSOIL, o);
    mixTo(o, 42 * (0.8 + 0.4 * b), 72 * (0.8 + 0.4 * b), 25, sstep(0.48, 0.62, a) * 0.9);
    if (cc[2] > 0.55 && cc[0] < 0.36) mixTo(o, 112, 86, 42, sstep(0.36, 0.2, cc[0]) * 0.8);
    o[3] = b * 0.6 + (1 - cc[0]) * 0.4;
  },
  (u, v, o) => { // sand
    const a = tfbm(u, v, 3, 3, 4, 31), g = tfbm(u, v, 128, 128, 2, 32);
    const rip = Math.sin((u * 14 + a * 1.6) * 6.2832) * 0.5 + 0.5, k = 0.9 + 0.14 * a + 0.06 * g;
    o[0] = 208 * k; o[1] = 172 * k; o[2] = 110 * k; o[3] = rip * 0.3 + g * 0.4 + a * 0.3;
  },
  (u, v, o) => { // savanna
    const a = tfbm(u, v, 4, 4, 5, 41), b = tfbm(u, v, 48, 16, 3, 42), k = 0.85 + 0.3 * b;
    o[0] = 146 * k; o[1] = 112 * k; o[2] = 66 * k;
    mixTo(o, 188 * k, 160 * k, 82 * k, sstep(0.35, 0.7, a * 0.6 + b * 0.5)); o[3] = b;
  },
  (u, v, o) => { // snow
    const a = tfbm(u, v, 3, 3, 4, 51), g = tfbm(u, v, 64, 64, 2, 52), d = (a - 0.5) * 16;
    o[0] = 226 + d; o[1] = 234 + d; o[2] = 246 + d * 0.5; o[3] = a * 0.7 + g * 0.3;
  },
  (u, v, o) => { // prehistoric soil
    const a = tfbm(u, v, 4, 4, 5, 61), b = tfbm(u, v, 28, 28, 3, 62); tcell(u, v, 18, 63, cc);
    const k = 0.8 + 0.5 * b;
    o[0] = 52 * k; o[1] = 44 * k; o[2] = 36 * k;
    mixTo(o, 54 * k, 84 * k, 34 * k, sstep(0.5, 0.66, a) * 0.85);
    const pb = sstep(0.28, 0.2, cc[0]);
    mixTo(o, 70 * (0.7 + 0.6 * cc[2]), 66 * (0.7 + 0.6 * cc[2]), 62 * (0.7 + 0.6 * cc[2]), pb);
    o[3] = b * 0.5 + pb * 0.5;
  },
  (u, v, o) => { // rock
    const a = tfbm(u, v, 3, 3, 5, 71), st = tfbm(u, v, 2, 24, 4, 72); tcell(u, v, 13, 73, cc);
    const crack = sstep(0.05, 0.0, cc[1] - cc[0]), t = a * 0.5 + st * 0.5;
    ramp(t, ROCK, o); const k = 1 - 0.25 * crack; o[0] *= k; o[1] *= k; o[2] *= k;
    o[3] = t * 0.7 + (1 - crack) * 0.3;
  },
  (u, v, o) => { // beach / sediment
    const a = tfbm(u, v, 4, 4, 4, 81), g = tfbm(u, v, 128, 128, 2, 82); tcell(u, v, 26, 83, cc);
    const k = 0.9 + 0.16 * a + 0.05 * g;
    o[0] = 196 * k; o[1] = 182 * k; o[2] = 146 * k;
    const pb = cc[2] > 0.45 ? sstep(0.24, 0.16, cc[0]) : 0, pk = 0.6 + 0.7 * cc[2];
    mixTo(o, 120 * pk, 116 * pk, 110 * pk, pb);
    o[3] = g * 0.5 + pb * 0.5;
  },
];
const NSTR = [2.2, 3.0, 0.8, 2.4, 0.8, 3.0, 3.0, 1.8];

function heightToNormal(H, w, h, str, out, off) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const dx = (H[y * w + (x + 1) % w] - H[y * w + (x - 1 + w) % w]) * str * 4;
    const dy = (H[((y + 1) % h) * w + x] - H[((y - 1 + h) % h) * w + x]) * str * 4;
    const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    const o = off + i * 4;
    out[o] = (-dx * l * 0.5 + 0.5) * 255; out[o + 1] = (-dy * l * 0.5 + 0.5) * 255; out[o + 2] = (l * 0.5 + 0.5) * 255; out[o + 3] = clamp01(H[i]) * 255;
  }
}

function dataTex(data, w, h, srgb, fmt) {
  const t = new THREE.DataTexture(data, w, h, fmt || THREE.RGBAFormat, THREE.UnsignedByteType);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------- foliage atlas (4 x 2 cells of 512 px) ----------
function leafPath(ctx, len, wid) {
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wid, -len * 0.3, wid * 0.8, -len * 0.8, 0, -len);
  ctx.bezierCurveTo(-wid * 0.8, -len * 0.8, -wid, -len * 0.3, 0, 0); ctx.closePath();
}
function leaf(ctx, x, y, ang, len, wid, h, s, l) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const g = ctx.createLinearGradient(-wid, 0, wid, -len);
  g.addColorStop(0, `hsl(${h},${s}%,${l * 0.7}%)`); g.addColorStop(1, `hsl(${h + 8},${s}%,${l * 1.25}%)`);
  ctx.fillStyle = g; leafPath(ctx, len, wid); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.14)'; ctx.lineWidth = Math.max(1, wid * 0.05);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -len * 0.93); ctx.stroke();
  ctx.restore();
}
function frond(ctx, R, x0, y0, x1, y1, n, lenBase, wid, h, s, l, taper) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), ang = Math.atan2(dx, -dy);
  ctx.strokeStyle = `hsl(${h - 20},30%,${l * 0.6}%)`; ctx.lineWidth = Math.max(2, L * 0.012);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, px = x0 + dx * t, py = y0 + dy * t;
    const len = lenBase * (taper ? (1 - t * 0.85) : Math.sin(Math.PI * (0.15 + t * 0.85)) + 0.15) * (0.85 + R() * 0.3);
    for (const sd of [-1, 1]) leaf(ctx, px, py, ang + sd * (1.05 - t * 0.35 + R() * 0.15), len, wid * (0.8 + R() * 0.4), h + R() * 14, s, l * (0.75 + R() * 0.5));
  }
}
const CELL_PAINT = [
  (ctx, R) => { for (let i = 0; i < 300; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 228; leaf(ctx, 256 + Math.cos(a) * r, 256 + Math.sin(a) * r, a + 1.57 + (R() - 0.5) * 2.2, 26 + R() * 22, 10 + R() * 7, 84 + R() * 26, 30 + R() * 12, 9 + (i / 300) * 13 + R() * 4); } },
  (ctx, R) => { for (let i = 0; i < 110; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 200; leaf(ctx, 256 + Math.cos(a) * r, 256 + Math.sin(a) * r, a + 1.57 + (R() - 0.5) * 1.6, 54 + R() * 44, 17 + R() * 13, 104 + R() * 24, 32 + R() * 12, 7 + (i / 110) * 12 + R() * 4); } },
  (ctx, R) => { // conifer branch
    ctx.lineCap = 'round';
    const twig = (x0, y0, x1, y1, nl) => {
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
      ctx.strokeStyle = 'hsl(28,30%,16%)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      const n = Math.floor(L / 3.2);
      for (let i = 0; i < n; i++) for (const sd of [-1, 1]) {
        const t = i / n, px = x0 + dx * t, py = y0 + dy * t, a = ang + sd * (0.95 + R() * 0.3), l2 = nl * (0.7 + R() * 0.5) * (1 - t * 0.4);
        ctx.strokeStyle = `hsl(${138 + R() * 24},${30 + R() * 14}%,${11 + R() * 13}%)`; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * l2, py + Math.sin(a) * l2); ctx.stroke();
      }
    };
    twig(256, 505, 256, 14, 34);
    for (let i = 0; i < 8; i++) { const y = 470 - i * 54, l = 210 - i * 22; for (const sd of [-1, 1]) twig(256, y, 256 + sd * l * 0.92, y - l * 0.3, 28); }
  },
  (ctx, R) => { frond(ctx, R, 256, 508, 256, 8, 46, 150, 9, 96, 34, 19, false); },
  (ctx, R) => { for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283 + R() * 0.3, l = 150 + R() * 70; frond(ctx, R, 256, 256, 256 + Math.cos(a) * l, 256 + Math.sin(a) * l, 13, 17, 4.5, 80, 34, 28, false); } },
  (ctx, R) => { frond(ctx, R, 256, 508, 256, 10, 34, 150, 15, 108, 36, 19, true); },
  (ctx, R) => { // reeds / grass clump
    for (let i = 0; i < 30; i++) {
      const bx = 256 + (R() - 0.5) * 90, tx = 256 + (R() - 0.5) * 440, ty = 30 + R() * 190, w = 7 + R() * 7;
      ctx.fillStyle = `hsl(${68 + R() * 30},${34 + R() * 16}%,${20 + R() * 20}%)`;
      ctx.beginPath(); ctx.moveTo(bx - w, 512); ctx.quadraticCurveTo(bx + (tx - bx) * 0.25, 300, tx, ty); ctx.quadraticCurveTo(bx + (tx - bx) * 0.3 + w, 310, bx + w, 512); ctx.closePath(); ctx.fill();
    }
  },
  (ctx, R) => { // flowering bush
    for (let i = 0; i < 60; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * 190; leaf(ctx, 256 + Math.cos(a) * r * 0.6, 256 + Math.sin(a) * r * 0.6, a + 1.57 + (R() - 0.5) * 1.4, 44 + R() * 34, 18 + R() * 10, 96 + R() * 22, 40, 17 + R() * 15); }
    for (let i = 0; i < 26; i++) {
      const a = R() * 6.283, r = Math.sqrt(R()) * 200, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r, pr = 9 + R() * 6;
      ctx.fillStyle = 'rgb(246,244,238)';
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(x + Math.cos(k * 1.257) * pr, y + Math.sin(k * 1.257) * pr, pr * 0.85, 0, 6.283); ctx.fill(); }
      ctx.fillStyle = 'rgb(232,186,60)'; ctx.beginPath(); ctx.arc(x, y, pr * 0.6, 0, 6.283); ctx.fill();
    }
  },
];
export function atlasUV(cell, u, v) { return [((cell % 4) + u) / 4, (Math.floor(cell / 4) + 1 - v) / 2]; }

function makeFoliageAtlas() {
  const W = 2048, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  for (let c = 0; c < 8; c++) {
    ctx.save(); ctx.beginPath(); ctx.rect((c % 4) * 512, Math.floor(c / 4) * 512, 512, 512); ctx.clip();
    ctx.translate((c % 4) * 512, Math.floor(c / 4) * 512);
    CELL_PAINT[c](ctx, mulberry32(900 + c)); ctx.restore();
  }
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  for (let c = 0; c < 8; c++) { // give transparent texels the cell's mean colour so mip edges do not darken
    const x0 = (c % 4) * 512, y0 = Math.floor(c / 4) * 512; let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y0 + 512; y += 2) for (let x = x0; x < x0 + 512; x += 2) { const o = (y * W + x) * 4; if (d[o + 3] > 200) { r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; } }
    r /= n || 1; g /= n || 1; b /= n || 1;
    for (let y = y0; y < y0 + 512; y++) for (let x = x0; x < x0 + 512; x++) { const o = (y * W + x) * 4; if (d[o + 3] < 24) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 0; } }
  }
  const t = dataTex(new Uint8Array(d.buffer), W, H, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export const TEX = {};

// Async so the loading bar can repaint between heavy steps.
export async function buildTextures(progress) {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const alb = new Uint8Array(S * S * 4 * NL), nrm = new Uint8Array(S * S * 4 * NL), H = new Float32Array(S * S), o = [0, 0, 0, 0];
  for (let l = 0; l < NL; l++) {
    const off = l * S * S * 4, f = LAYERS[l];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      f(x / S, y / S, o); const i = y * S + x, p = off + i * 4;
      alb[p] = o[0] > 255 ? 255 : o[0]; alb[p + 1] = o[1] > 255 ? 255 : o[1]; alb[p + 2] = o[2] > 255 ? 255 : o[2]; alb[p + 3] = 255; H[i] = o[3];
    }
    heightToNormal(H, S, S, NSTR[l], nrm, off);
    progress((l + 1) / (NL + 3)); await tick();
  }
  const mkArr = (data, srgb) => {
    const t = new THREE.DataArrayTexture(data, S, S, NL);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
  };
  TEX.terA = mkArr(alb, true); TEX.terN = mkArr(nrm, false);
  const ro = 6 * S * S * 4;
  TEX.rock = dataTex(alb.slice(ro, ro + S * S * 4), S, S, true);
  TEX.rockN = dataTex(nrm.slice(ro, ro + S * S * 4), S, S, false);

  // shared RGBA noise
  const NS = 256, nd = new Uint8Array(NS * NS * 4);
  for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
    const u = x / NS, v = y / NS, p = (y * NS + x) * 4;
    nd[p] = tfbm(u, v, 4, 4, 5, 201) * 255; nd[p + 1] = tfbm(u, v, 4, 4, 5, 251) * 255;
    nd[p + 2] = tfbm(u, v, 8, 8, 4, 301) * 255; nd[p + 3] = tfbm(u, v, 16, 16, 3, 351) * 255;
  }
  TEX.noise = dataTex(nd, NS, NS, false);
  progress((NL + 1) / (NL + 3)); await tick();

  // bark
  const BS = 256, bd = new Uint8Array(BS * BS * 4), bn = new Uint8Array(BS * BS * 4), BH = new Float32Array(BS * BS);
  for (let y = 0; y < BS; y++) for (let x = 0; x < BS; x++) {
    const u = x / BS, v = y / BS, h = tfbm(u, v, 22, 3, 4, 401) * 0.75 + tfbm(u, v, 6, 6, 3, 421) * 0.25, p = (y * BS + x) * 4;
    ramp(h, [[0.2, 70, 58, 46], [0.6, 96, 82, 66], [0.9, 118, 104, 88]], o);
    bd[p] = o[0]; bd[p + 1] = o[1]; bd[p + 2] = o[2]; bd[p + 3] = 255; BH[y * BS + x] = h;
  }
  heightToNormal(BH, BS, BS, 1.8, bn, 0);
  TEX.bark = dataTex(bd, BS, BS, true); TEX.barkN = dataTex(bn, BS, BS, false);

  // water normals
  const wn = new Uint8Array(S * S * 4), WH = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    WH[y * S + x] = 0.6 * (1 - Math.abs(2 * tfbm(u, v, 5, 5, 4, 501) - 1)) + 0.4 * tfbm(u, v, 14, 14, 3, 521);
  }
  heightToNormal(WH, S, S, 2.6, wn, 0);
  TEX.waterN = dataTex(wn, S, S, false);

  // caustics
  const CS = 256, cd = new Uint8Array(CS * CS * 4);
  for (let y = 0; y < CS; y++) for (let x = 0; x < CS; x++) {
    const u = x / CS, v = y / CS, p = (y * CS + x) * 4;
    tcell(u, v, 7, 601, cc); let c = Math.pow(clamp01(1 - (cc[1] - cc[0]) * 4.2), 5);
    tcell(u, v, 12, 631, cc); c = Math.max(c, 0.6 * Math.pow(clamp01(1 - (cc[1] - cc[0]) * 4.2), 5));
    cd[p] = cd[p + 1] = cd[p + 2] = c * 255; cd[p + 3] = 255;
  }
  TEX.caustic = dataTex(cd, CS, CS, false);
  progress((NL + 2) / (NL + 3)); await tick();

  TEX.foliage = makeFoliageAtlas();

  const pc = document.createElement('canvas'); pc.width = pc.height = 64;
  const pg = pc.getContext('2d'), gr = pg.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  pg.fillStyle = gr; pg.fillRect(0, 0, 64, 64);
  TEX.sprite = new THREE.CanvasTexture(pc);
  progress(1); await tick();
  return TEX;
}
