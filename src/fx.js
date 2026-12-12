// Effects: pooled particles (glow and dust), the symbiote tendril, shock rings, ambient weather particles.
import * as THREE from 'three';
import { TEX } from './textures.js';
import { GU } from './atmos.js';

const MAXP = 3200;
const V3 = THREE.Vector3;

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.p = new Float32Array(MAXP * 3); this.v = new Float32Array(MAXP * 3); this.c = new Float32Array(MAXP * 4); this.s = new Float32Array(MAXP * 2);
    this.life = new Float32Array(MAXP); this.max = new Float32Array(MAXP); this.grav = new Float32Array(MAXP); this.a0 = new Float32Array(MAXP); this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 2).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: TEX.sprite }, uScale: { value: 600 }, uSunColor: GU.uSunColor, uSkyZenith: GU.uSkyZenith },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`attribute vec4 aCol; attribute vec2 aSize; varying vec4 vCol; varying float vAdd; uniform float uScale;
void main(){ vCol = aCol; vAdd = aSize.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(aSize.x * uScale / max(-mv.z, 0.05), 220.0); }`,
      fragmentShader: /* glsl */`uniform sampler2D tMap; uniform vec3 uSunColor; uniform vec3 uSkyZenith; varying vec4 vCol; varying float vAdd;
void main(){ float a = texture2D(tMap, gl_PointCoord).a * vCol.a; if (a < 0.004) discard; vec3 lit = mix(vCol.rgb * (uSunColor * 0.8 + uSkyZenith * 0.6), vCol.rgb, vAdd); gl_FragColor = vec4(lit * a, a * (1.0 - vAdd)); }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.layers.set(1);
    scene.add(this.points);

    // tendril: a tapered tube rebuilt every frame while active
    const TS = 20, TR = 6;
    this.TS = TS; this.TR = TR;
    const tg = new THREE.BufferGeometry(), tp = new Float32Array((TS + 1) * TR * 3), idx = [];
    for (let i = 0; i < TS; i++) for (let j = 0; j < TR; j++) { const a = i * TR + j, b = i * TR + (j + 1) % TR, c = a + TR, d = b + TR; idx.push(a, b, c, b, d, c); }
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3).setUsage(THREE.DynamicDrawUsage)); tg.setIndex(idx);
    this.tMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 2.4, 2.0), side: THREE.DoubleSide });
    this.tendrilMesh = new THREE.Mesh(tg, this.tMat); this.tendrilMesh.frustumCulled = false; this.tendrilMesh.visible = false;
    scene.add(this.tendrilMesh);
    this.rings = [];
    this.ringGeo = new THREE.RingGeometry(0.86, 1, 48); this.ringGeo.rotateX(-Math.PI / 2);
    this.t = 0; this._a = new V3(); this._b = new V3(); this._c = new V3(); this._n = new V3(); this._s = new V3();
  }

  // add: 0 = lit dust/smoke, 1 = additive glow
  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, add, grav) {
    const i = this.next; this.next = (i + 1) % MAXP;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.c[i * 4] = r; this.c[i * 4 + 1] = g; this.c[i * 4 + 2] = b; this.c[i * 4 + 3] = a; this.s[i * 2] = size; this.s[i * 2 + 1] = add;
    this.life[i] = life; this.max[i] = life; this.grav[i] = grav || 0; this.a0[i] = a;
  }
  burst(p, n, speed, size, col, add, grav, life) {
    for (let k = 0; k < n; k++) {
      const th = Math.random() * 6.283, y = Math.random() * 2 - 1, q = Math.sqrt(1 - y * y), sp = speed * (0.3 + Math.random() * 0.7);
      this.spawn(p.x, p.y, p.z, Math.cos(th) * q * sp, y * sp + (grav ? speed * 0.5 : 0), Math.sin(th) * q * sp, (life || 0.8) * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), col[0], col[1], col[2], 1, add, grav || 0);
    }
  }
  ring(p, size, col, dur) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(col[0], col[1], col[2]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.copy(p); m.layers.set(1); this.scene.add(m); this.rings.push({ m, t: 0, dur: dur || 0.7, size });
  }

  tendril(a, b, k, bad) {
    const TS = this.TS, TR = this.TR, pos = this.tendrilMesh.geometry.attributes.position, arr = pos.array;
    this.tendrilMesh.visible = true; this.tMat.color.setRGB(bad ? 3.0 : 0.2, bad ? 0.25 : 2.4, bad ? 0.15 : 2.0);
    const d = this._c.copy(b).sub(a), len = d.length(); d.normalize();
    const s = this._s.set(d.z, 0, -d.x); if (s.lengthSq() < 1e-4) s.set(1, 0, 0); s.normalize(); const u = this._n.crossVectors(d, s);
    for (let i = 0; i <= TS; i++) {
      const f = i / TS * k, wob = Math.sin(f * 9 + this.t * 14) * 0.05 * len * Math.sin(Math.PI * Math.min(f / Math.max(k, 0.01), 1)), arc = Math.sin(Math.PI * f) * len * 0.12;
      const cx = a.x + d.x * len * f + s.x * wob, cy = a.y + d.y * len * f + arc + u.y * wob * 0.6, cz = a.z + d.z * len * f + s.z * wob;
      const r = (0.03 + len * 0.012) * (1 - 0.6 * i / TS) * (1 + 0.3 * Math.sin(i * 1.7 + this.t * 20));
      for (let j = 0; j < TR; j++) { const an = j / TR * 6.283, ca = Math.cos(an) * r, sa = Math.sin(an) * r, o = (i * TR + j) * 3; arr[o] = cx + s.x * ca + u.x * sa; arr[o + 1] = cy + s.y * ca + u.y * sa; arr[o + 2] = cz + s.z * ca + u.z * sa; }
    }
    pos.needsUpdate = true;
  }
  hideTendril() { this.tendrilMesh.visible = false; }

  // ambient particles around the camera, chosen by biome weights and medium
  ambient(cam, bw, underwater, night, dt) {
    const R = 16, rx = () => cam.x + (Math.random() - 0.5) * 2 * R, rz = () => cam.z + (Math.random() - 0.5) * 2 * R;
    this.acc = (this.acc || 0) + dt * 60;
    while (this.acc >= 1) {
      this.acc -= 1;
      if (underwater) { if (Math.random() < 0.5) this.spawn(rx(), cam.y + (Math.random() - 0.5) * 10, rz(), 0, 0.15 + Math.random() * 0.3, 0, 4, 0.05, 0.6, 0.85, 0.9, 0.35, 1, 0); continue; }
      if (cam.y < 320) {
        if (Math.random() < bw[4] * 2.2) this.spawn(rx(), cam.y + 6 + Math.random() * 6, rz(), 0.8, -1.6 - Math.random(), 0.3, 6, 0.06, 1, 1, 1, 0.9, 0, 0);
        if (Math.random() < bw[2] * 0.4) this.spawn(rx(), cam.y - 1 + Math.random() * 3, rz(), 3, 0.2, 1, 3, 0.35, 0.8, 0.65, 0.4, 0.07, 0, 0);
        if (Math.random() < (bw[1] + bw[5] + bw[0] * 0.5) * 0.35) { if (night > 0.6) this.spawn(rx(), cam.y - 1 + Math.random() * 4, rz(), (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6, 3.5, 0.07, 0.8, 1.0, 0.3, 0.9, 1, 0); else this.spawn(rx(), cam.y - 1 + Math.random() * 5, rz(), 0.3, 0.05, 0.2, 5, 0.035, 1, 0.95, 0.7, 0.5, 0, 0); }
      }
    }
  }

  update(dt) {
    this.t += dt;
    const p = this.p, v = this.v, c = this.c, life = this.life;
    for (let i = 0; i < MAXP; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { c[i * 4 + 3] = 0; p[i * 3 + 1] = -9999; continue; }
      v[i * 3 + 1] -= this.grav[i] * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const k = life[i] / this.max[i]; c[i * 4 + 3] = this.a0[i] * Math.min(1, k * 3) * Math.min(1, (1 - k) * 8 + 0.2);
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; const k = r.t / r.dur;
      if (k >= 1) { this.scene.remove(r.m); r.m.material.dispose(); this.rings.splice(i, 1); continue; }
      r.m.scale.setScalar(r.size * (0.2 + k * 1.2)); r.m.material.opacity = (1 - k) * (1 - k);
    }
  }
}
