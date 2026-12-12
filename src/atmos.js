// Atmosphere: shared uniforms, fog/cloud GLSL, material patching, sky dome, sun and moon lights.
import * as THREE from 'three';
import { sstep, lerp, clamp01 } from './noise.js';

export const GU = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
  uSkyZenith: { value: new THREE.Color(0.1, 0.27, 0.62) },
  uSkyHorizon: { value: new THREE.Color(0.5, 0.68, 0.9) },
  uFogColor: { value: new THREE.Color(0.5, 0.65, 0.85) },
  uFogSunColor: { value: new THREE.Color(0.9, 0.8, 0.65) },
  uWaterFogColor: { value: new THREE.Color(0.015, 0.11, 0.15) },
  uFogP: { value: new THREE.Vector4(0.0004, 0.012, 0, 0.05) },
  uCloudP: { value: new THREE.Vector4(0.5, 0.45, 1, 0) },
  uNoiseTex: { value: null },
  uCausticTex: { value: null },
  uPlayer: { value: new THREE.Vector4(0, 0, 0, 1) },
  uWind: { value: 1 },
};

export const ATMOS_FRAG = /* glsl */`
uniform float uTime;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyZenith; uniform vec3 uSkyHorizon;
uniform vec3 uFogColor; uniform vec3 uFogSunColor; uniform vec3 uWaterFogColor;
uniform vec4 uFogP; uniform vec4 uCloudP;
uniform sampler2D uNoiseTex; uniform sampler2D uCausticTex;
float cloudDens(vec2 cp){ return texture2D(uNoiseTex, cp).r * 0.6 + texture2D(uNoiseTex, cp * 2.7 + 0.31).g * 0.4; }
float cloudShadeAt(vec3 wp){
  vec2 cp = (wp.xz + uSunDir.xz * (1400.0 - wp.y) / max(uSunDir.y, 0.18)) * 0.000157 + uTime * vec2(0.0037, 0.0013);
  return 1.0 - uCloudP.y * smoothstep(uCloudP.x, uCloudP.x + 0.2, cloudDens(cp));
}
vec3 atmosPre(vec3 col, vec3 wp, vec3 alb){
  col *= cloudShadeAt(wp);
  if (wp.y < 0.0) {
    float d = -wp.y;
    float ca = min(texture2D(uCausticTex, wp.xz * 0.085 + uTime * 0.031).r, texture2D(uCausticTex, wp.xz * 0.11 - uTime * 0.027 + 0.5).r);
    col += alb * uSunColor * ca * 0.9 * exp(-d * 0.11) * smoothstep(0.0, 0.5, d) * uCloudP.z;
    col *= exp(-d * vec3(0.15, 0.045, 0.028));
  }
  return col;
}
vec3 applyAtmos(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition; float d = length(v); vec3 dir = v / max(d, 0.001);
  if (uFogP.z > 0.5) {
    float fu = 1.0 - exp(-d * uFogP.w);
    return mix(col, uWaterFogColor * (0.55 + 0.45 * clamp(dir.y * 0.5 + 0.5, 0.0, 1.0)), fu);
  }
  float t = clamp(uFogP.y * d * dir.y, -40.0, 40.0);
  float k = abs(t) < 0.001 ? 1.0 : (1.0 - exp(-t)) / t;
  float od = uFogP.x * exp(-max(cameraPosition.y, -5.0) * uFogP.y) * d * k;
  float f = 1.0 - exp(-od);
  float sd = max(dot(dir, uSunDir), 0.0);
  return mix(col, mix(uFogColor, uFogSunColor, pow(sd, 6.0)), f);
}
`;

// Adds world position, global uniforms, cloud shadows, caustics and height fog to a built-in material.
export function patchMaterial(mat, o = {}) {
  mat.onBeforeCompile = (sh) => {
    for (const k in GU) sh.uniforms[k] = GU[k];
    if (o.uniforms) for (const k in o.uniforms) sh.uniforms[k] = o.uniforms[k];
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = vs.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\nuniform sampler2D uNoiseTex;\nuniform vec4 uPlayer;\nuniform float uWind;\n' + (o.vPars || ''));
    if (o.vNormal) vs = vs.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + o.vNormal);
    if (o.vBegin) vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + o.vBegin);
    vs = vs.replace('#include <fog_vertex>', `vec4 wp_ = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wp_ = instanceMatrix * wp_;
#endif
vWPos = (modelMatrix * wp_).xyz;
` + (o.vEnd || ''));
    fs = fs.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + ATMOS_FRAG + (o.fPars || ''));
    if (o.fMap) fs = fs.replace('#include <map_fragment>', o.fMap);
    if (o.fNormal) fs = fs.replace('#include <normal_fragment_maps>', o.fNormal);
    if (o.fRough) fs = fs.replace('#include <roughnessmap_fragment>', o.fRough);
    if (o.fEmissive) fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + o.fEmissive);
    fs = fs.replace('#include <opaque_fragment>', (o.fLight || '') + '\noutgoingLight = atmosPre(outgoingLight, vWPos, diffuseColor.rgb);\n#include <opaque_fragment>');
    fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyAtmos(gl_FragColor.rgb, vWPos);');
    sh.vertexShader = vs; sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => 'sym_' + (o.key || 'base');
  return mat;
}

const C = (r, g, b) => new THREE.Color(r, g, b);
const NIGHT_Z = C(0.009, 0.015, 0.038), NIGHT_H = C(0.022, 0.034, 0.07);
const TWI_Z = C(0.10, 0.15, 0.34), TWI_H = C(0.85, 0.42, 0.18);
const DAY_Z = C(0.10, 0.27, 0.62), DAY_H = C(0.50, 0.68, 0.90);
const SUN_LOW = C(1.0, 0.5, 0.2), SUN_HIGH = C(1.0, 0.95, 0.86), MOON = C(0.55, 0.68, 1.0);

export class Atmosphere {
  constructor(scene) {
    this.tod = 9.4;         // hours
    this.dayRate = 0.02;    // game hours per real second
    this.day = 1;
    this.sunPos = new THREE.Vector3(); this.moonPos = new THREE.Vector3(); this.lightDir = new THREE.Vector3();
    this.sun = new THREE.DirectionalLight(0xffffff, 4);
    this.sun.castShadow = true; this.sun.layers.enableAll();
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.2;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 800;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); this.hemi.layers.enableAll();
    scene.add(this.sun, this.sun.target, this.hemi);
    this.shadowR = 0;

    this.skyU = Object.assign({
      uSunPos: { value: this.sunPos }, uMoonPos: { value: this.moonPos }, uNight: { value: 0 },
      uSunGlow: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() },
    }, GU);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false,
      vertexShader: /* glsl */`varying vec3 vDir;
void main(){ vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position * 8000.0 + cameraPosition, 1.0); gl_Position = p.xyww; gl_Position.z *= 0.99999; }`,
      fragmentShader: /* glsl */`varying vec3 vDir;
uniform vec3 uSunPos; uniform vec3 uMoonPos; uniform float uNight; uniform vec3 uSunGlow; uniform vec3 uCloudLit;
${ATMOS_FRAG}
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main(){
  vec3 dir = normalize(vDir);
  if (uFogP.z > 0.5) { gl_FragColor = vec4(uWaterFogColor * (0.55 + 0.45 * clamp(dir.y * 0.5 + 0.5, 0.0, 1.0)), 1.0); return; }
  float y = max(dir.y, 0.0);
  vec3 col = mix(uSkyHorizon, uSkyZenith, 1.0 - pow(1.0 - y, 3.2));
  float sd = max(dot(dir, uSunPos), 0.0);
  float sunVis = smoothstep(-0.07, 0.02, uSunPos.y);
  col += uSunGlow * (pow(sd, 10.0) * 0.05 + pow(sd, 120.0) * 0.3) * sunVis;
  float md = max(dot(dir, uMoonPos), 0.0);
  col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.9993, 0.9996, md) * 1.4 + pow(md, 400.0) * 0.1) * uNight;
  if (uNight > 0.01 && dir.y > 0.0) {
    vec3 sp = dir * 190.0; float h = hash13(floor(sp)); float d = length(fract(sp) - 0.5);
    col += vec3(0.9, 0.95, 1.0) * step(0.982, h) * smoothstep(0.22, 0.0, d) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 80.0)) * uNight * 1.3 * smoothstep(0.0, 0.15, dir.y);
  }
  float disc = smoothstep(0.99962, 0.99985, sd) * sunVis;
  if (dir.y > 0.005) {
    vec2 cp = (cameraPosition.xz + dir.xz / (dir.y + 0.07) * 1400.0) * 0.000157 + uTime * vec2(0.0037, 0.0013);
    float dn = cloudDens(cp) * 0.82 + texture2D(uNoiseTex, cp * 7.3).b * 0.18;
    float cov = smoothstep(uCloudP.x, uCloudP.x + 0.22, dn) * smoothstep(0.005, 0.11, dir.y) * 0.95;
    float dn2 = cloudDens(cp + uSunDir.xz * 0.012);
    float shade = clamp(0.62 + (dn - dn2) * 3.2, 0.25, 1.0);
    vec3 lit = uCloudLit * shade + uSkyZenith * 0.45 + uSunGlow * pow(sd, 6.0) * 0.4 * (1.0 - cov * 0.6);
    col = mix(col, lit, cov);
    disc *= 1.0 - cov;
  }
  col += uSunGlow * disc * 40.0;
  col = mix(mix(uFogColor, uFogSunColor, pow(sd, 6.0)), col, smoothstep(-0.01, 0.085, dir.y));
  gl_FragColor = vec4(col, 1.0);
}`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -1000;
    scene.add(this.sky);
    this._c = new THREE.Color(); this._c2 = new THREE.Color();
    this._lx = new THREE.Vector3(); this._ly = new THREE.Vector3(); this._ctr = new THREE.Vector3();
  }

  // focus: point shadows are centred on; radius: half-size of the shadowed area; fogDensity varies by biome
  update(dt, focus, radius, fogDensity, underwater) {
    const e0 = this.sunPos.y;
    this.tod = (this.tod + dt * this.dayRate * (e0 < -0.1 ? 3 : 1)) % 24;
    const a = (this.tod / 24) * Math.PI * 2 - Math.PI / 2;
    this.sunPos.set(Math.cos(a), Math.sin(a) * 0.9, Math.sin(a) * 0.42 + 0.12).normalize();
    this.moonPos.set(-this.sunPos.x, -this.sunPos.y, -this.sunPos.z + 0.3).normalize();
    const e = this.sunPos.y;
    const zen = GU.uSkyZenith.value, hor = GU.uSkyHorizon.value;
    if (e < 0) { const t = sstep(-0.22, 0, e); zen.lerpColors(NIGHT_Z, TWI_Z, t); hor.lerpColors(NIGHT_H, TWI_H, t); }
    else { const t = sstep(0, 0.32, e); zen.lerpColors(TWI_Z, DAY_Z, t); hor.lerpColors(TWI_H, DAY_H, t); }
    const sunI = sstep(-0.04, 0.12, e) * (2.6 + 2.2 * sstep(0, 0.5, e));
    const moonI = 0.55 * sstep(0.0, -0.18, e);
    this.day = sstep(-0.05, 0.2, e);
    const sunCol = this._c.lerpColors(SUN_LOW, SUN_HIGH, sstep(0.0, 0.35, e));
    this.skyU.uSunGlow.value.copy(sunCol).multiplyScalar(sunI / 4.8 * 1.25);
    this.skyU.uNight.value = sstep(0.02, -0.18, e);
    if (sunI >= moonI) { this.lightDir.copy(this.sunPos); this.sun.color.copy(sunCol); this.sun.intensity = sunI; }
    else { this.lightDir.copy(this.moonPos); this.sun.color.copy(MOON); this.sun.intensity = moonI; }
    if (this.lightDir.y < 0.06) { this.lightDir.y = 0.06; this.lightDir.normalize(); }
    GU.uSunDir.value.copy(this.lightDir);
    GU.uSunColor.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI);
    this.skyU.uCloudLit.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.27).add(this._c2.copy(hor).multiplyScalar(0.25));
    this.hemi.color.copy(zen).lerp(hor, 0.45).multiplyScalar(1.0);
    this.hemi.groundColor.copy(this.sun.color).multiply(this._c2.setRGB(0.3, 0.26, 0.2)).multiplyScalar(0.25 + 0.75 * this.day);
    this.hemi.intensity = lerp(1.7, 2.3, this.day) * (underwater ? 0.8 : 1);
    GU.uFogColor.value.copy(hor).multiplyScalar(0.94);
    GU.uFogSunColor.value.copy(hor).lerp(this._c2.copy(sunCol).multiplyScalar(0.5 + sunI * 0.22), 0.55 * clamp01(sunI));
    GU.uFogP.value.x = fogDensity * (1 + 0.9 * (1 - sstep(0.02, 0.3, Math.abs(e))));
    GU.uFogP.value.z = underwater ? 1 : 0;
    GU.uCloudP.value.x = 0.5 + 0.07 * Math.sin(GU.uTime.value * 0.011);
    GU.uCloudP.value.y = 0.5 * clamp01(this.sun.intensity / 2);
    GU.uCloudP.value.z = this.day;
    GU.uWaterFogColor.value.setRGB(0.012, 0.1, 0.14).multiplyScalar(0.12 + 0.88 * this.day);

    // shadow frustum follows the focus, snapped to shadow texels
    const sc = this.sun.shadow.camera;
    if (Math.abs(radius - this.shadowR) > 0.5) {
      this.shadowR = radius; sc.left = -radius; sc.right = radius; sc.top = radius; sc.bottom = -radius; sc.updateProjectionMatrix();
    }
    const lz = this.lightDir, lx = this._lx.set(0, 1, 0).cross(lz).normalize(), ly = this._ly.copy(lz).cross(lx);
    const texel = (2 * radius) / this.sun.shadow.mapSize.x;
    const sx = Math.round(focus.dot(lx) / texel) * texel, sy = Math.round(focus.dot(ly) / texel) * texel;
    this._ctr.copy(lx).multiplyScalar(sx).addScaledVector(ly, sy).addScaledVector(lz, focus.dot(lz));
    this.sun.target.position.copy(this._ctr);
    this.sun.position.copy(this._ctr).addScaledVector(lz, 400);
    this.sun.target.updateMatrixWorld();
  }
}
