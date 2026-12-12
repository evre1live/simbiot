// Render pipeline: opaque scene -> copy (colour + linear depth) -> water/transparents -> bloom -> grade -> FXAA.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const sm = (fs, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, defines: defines || {}, depthTest: false, depthWrite: false });

const COPY_FS = /* glsl */`
#include <packing>
uniform sampler2D tColor; uniform sampler2D tDepth; uniform float uNear; uniform float uFar; varying vec2 vUv;
void main(){ float d = texture2D(tDepth, vUv).x; gl_FragColor = vec4(texture2D(tColor, vUv).rgb, -perspectiveDepthToViewZ(d, uNear, uFar)); }`;

const DOWN_FS = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c = min(c / 8.0, vec3(48.0));
#ifdef PREFILTER
  float br = max(c.r, max(c.g, c.b));
  c *= max(br - uThresh, 0.0) / max(br, 1e-4);
#endif
  gl_FragColor = vec4(c, 1.0);
}`;

const UP_FS = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
  c += (texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb) * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

const FINAL_FS = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tLum; uniform vec4 uFx; uniform vec4 uFx2; varying vec2 vUv;
vec3 fit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return clamp(O * fit(I * c), 0.0, 1.0);
}
void main(){
  vec2 uv = vUv;
  if (uFx.z > 0.0) uv += vec2(sin(uv.y * 34.0 + uFx.w * 2.1), cos(uv.x * 28.0 + uFx.w * 1.7)) * 0.0022 * uFx.z;
  vec3 c = texture2D(tScene, uv).rgb + texture2D(tBloom, uv).rgb * uFx.y;
  float ev = clamp(0.2 / exp(texture2D(tLum, vec2(0.5)).r), 0.5, 4.5);
  c = aces(c * uFx.x * ev);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.08 - uFx2.y * 0.9);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  c += vec3(-0.012, 0.004, 0.02) * (1.0 - l) + vec3(0.015, 0.006, -0.012) * l;
  vec2 q = vUv - 0.5; float vg = 1.0 - smoothstep(0.2, 0.85, dot(q, q) * 1.9);
  c *= mix(1.0, vg, uFx2.w);
  c = mix(c, vec3(0.62, 0.02, 0.02), uFx2.x * (1.0 - vg) * 0.85);
  c += vec3(0.0, 0.22, 0.28) * (1.0 - vg) * uFx2.z;
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c += (fract(sin(dot(gl_FragCoord.xy + uFx.w, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 170.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const LUM_FS = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec2 acc = vec2(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(float(i), float(j)) - 1.5) * uTexel;
#ifdef FIRST
    vec3 c = texture2D(tSrc, uv).rgb;
    vec2 q = uv - vec2(0.5, 0.42);
    float w = exp(-dot(q, q) * 5.0);
    acc += vec2(log(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.002)) * w, w);
#else
    acc += texture2D(tSrc, uv).rg;
#endif
  }
  gl_FragColor = vec4(acc / 16.0, 0.0, 1.0);
}`;
const ADAPT_FS = /* glsl */`
uniform sampler2D tCur; uniform sampler2D tPrev; uniform float uK; varying vec2 vUv;
void main(){ vec2 c = texture2D(tCur, vec2(0.5)).rg; float l = c.r / max(c.g, 1e-4); float p = texture2D(tPrev, vec2(0.5)).r; gl_FragColor = vec4(mix(p, l, uK), 0.0, 0.0, 1.0); }`;

const LEVELS = 5;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.fsq = new FullScreenQuad(null);
    this.copyMat = sm(COPY_FS, { tColor: { value: null }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 1000 } });
    this.preMat = sm(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 1.0 } }, { PREFILTER: 1 });
    this.downMat = sm(DOWN_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 1.0 } });
    this.upMat = sm(UP_FS, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.lumFirst = sm(LUM_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { FIRST: 1 });
    this.lumDown = sm(LUM_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.adaptMat = sm(ADAPT_FS, { tCur: { value: null }, tPrev: { value: null }, uK: { value: 1 } });
    const lf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.lum = [64, 16, 4, 1].map((n) => new THREE.WebGLRenderTarget(n, n, lf));
    this.adapt = [new THREE.WebGLRenderTarget(1, 1, lf), new THREE.WebGLRenderTarget(1, 1, lf)]; this.adaptI = 0; this.adaptInit = false;
    this.finalMat = sm(FINAL_FS, { tScene: { value: null }, tBloom: { value: null }, tLum: { value: null }, uFx: { value: new THREE.Vector4(1, 0.3, 0, 0) }, uFx2: { value: new THREE.Vector4(0, 0, 0, 0.35) } });
    this.fxaaMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2() } }, vertexShader: VS, fragmentShader: FXAAShader.fragmentShader, depthTest: false, depthWrite: false });
    this.bloom = true; this.w = 0; this.h = 0;
    this.fx = this.finalMat.uniforms.uFx.value; this.fx2 = this.finalMat.uniforms.uFx2.value;
  }

  setSize(w, h) {
    w = Math.max(8, Math.floor(w)); h = Math.max(8, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const k of ['rtScene', 'rtCopy', 'rtLDR']) if (this[k]) this[k].dispose();
    if (this.down) for (const t of this.down.concat(this.up)) t.dispose();
    const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(w, h) });
    this.rtCopy = new THREE.WebGLRenderTarget(w, h, hf);
    this.rtLDR = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.down = []; this.up = [];
    let bw = w, bh = h;
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
      this.down.push(new THREE.WebGLRenderTarget(bw, bh, hf));
      if (i < LEVELS - 1) this.up.push(new THREE.WebGLRenderTarget(bw, bh, hf));
    }
  }

  pass(mat, target) { this.fsq.material = mat; this.renderer.setRenderTarget(target); this.fsq.render(this.renderer); }

  render(scene, camera, waterUniforms, dt) {
    const r = this.renderer;
    // A: opaque world
    camera.layers.set(0);
    r.setRenderTarget(this.rtScene); r.render(scene, camera);
    // B: copy colour + linear depth for refraction
    const cu = this.copyMat.uniforms;
    cu.tColor.value = this.rtScene.texture; cu.tDepth.value = this.rtScene.depthTexture; cu.uNear.value = camera.near; cu.uFar.value = camera.far;
    this.pass(this.copyMat, this.rtCopy);
    // C: water and transparents on top of the same depth buffer
    waterUniforms.tScene.value = this.rtCopy.texture; waterUniforms.uRes.value.set(this.w, this.h);
    camera.layers.set(1);
    const ac = r.autoClear, su = r.shadowMap.autoUpdate;
    r.autoClear = false; r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rtScene); r.render(scene, camera);
    r.autoClear = ac; r.shadowMap.autoUpdate = su;
    camera.layers.set(0);
    // bloom
    const fu = this.finalMat.uniforms;
    if (this.bloom) {
      let src = this.rtScene;
      for (let i = 0; i < LEVELS; i++) {
        const m = i === 0 ? this.preMat : this.downMat;
        m.uniforms.tSrc.value = src.texture; m.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this.pass(m, this.down[i]); src = this.down[i];
      }
      for (let i = LEVELS - 2; i >= 0; i--) {
        const u = this.upMat.uniforms;
        u.tSrc.value = src.texture; u.uTexel.value.set(1 / src.width, 1 / src.height); u.tAdd.value = this.down[i].texture;
        this.pass(this.upMat, this.up[i]); src = this.up[i];
      }
      fu.tBloom.value = src.texture;
    } else fu.tBloom.value = null;
    // auto exposure: centre-weighted log-average luminance, adapted over time
    this.lumFirst.uniforms.tSrc.value = this.rtScene.texture; this.lumFirst.uniforms.uTexel.value.set(1 / 256, 1 / 256);
    this.pass(this.lumFirst, this.lum[0]);
    for (let i = 1; i < 4; i++) { this.lumDown.uniforms.tSrc.value = this.lum[i - 1].texture; this.lumDown.uniforms.uTexel.value.set(1 / this.lum[i - 1].width, 1 / this.lum[i - 1].height); this.pass(this.lumDown, this.lum[i]); }
    const prev = this.adapt[this.adaptI], cur = this.adapt[1 - this.adaptI];
    this.adaptMat.uniforms.tCur.value = this.lum[3].texture; this.adaptMat.uniforms.tPrev.value = prev.texture;
    this.adaptMat.uniforms.uK.value = this.adaptInit ? 1 - Math.exp(-(dt || 0.016) * 1.6) : 1; this.adaptInit = true;
    this.pass(this.adaptMat, cur); this.adaptI = 1 - this.adaptI;
    fu.tLum.value = cur.texture;
    fu.tScene.value = this.rtScene.texture;
    this.pass(this.finalMat, this.rtLDR);
    this.fxaaMat.uniforms.tDiffuse.value = this.rtLDR.texture; this.fxaaMat.uniforms.resolution.value.set(1 / this.w, 1 / this.h);
    this.pass(this.fxaaMat, null);
  }
}
