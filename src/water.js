// Water surface: refraction through a copy of the opaque scene, depth-based colour, sky reflection, foam.
import * as THREE from 'three';
import { GU, ATMOS_FRAG } from './atmos.js';
import { TEX } from './textures.js';

function radialGrid(rings, segs, R, pow) {
  const pos = [], idx = [];
  for (let r = 0; r <= rings; r++) {
    const rad = R * Math.pow(r / rings, pow);
    for (let s = 0; s < segs; s++) { const a = s / segs * Math.PI * 2; pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad); }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) {
    const a = r * segs + s, b = r * segs + (s + 1) % segs, c = a + segs, d = b + segs;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class Water {
  constructor(scene) {
    this.uniforms = Object.assign({
      tScene: { value: null }, uWaterN: { value: TEX.waterN }, uRes: { value: new THREE.Vector2(1, 1) },
    }, GU);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
varying vec3 vWPos; varying float vEyeZ; uniform float uTime;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float dist = length(wp.xz - cameraPosition.xz);
  float amp = 0.16 * (1.0 - smoothstep(60.0, 400.0, dist));
  wp.y += (sin(wp.x * 0.11 + uTime * 0.9) + sin(wp.z * 0.13 + wp.x * 0.05 + uTime * 0.7)) * amp;
  vWPos = wp.xyz; vec4 mv = viewMatrix * wp; vEyeZ = -mv.z; gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */`
uniform sampler2D tScene; uniform sampler2D uWaterN; uniform vec2 uRes;
varying vec3 vWPos; varying float vEyeZ;
${ATMOS_FRAG}
vec3 skyRefl(vec3 d){ return mix(uSkyHorizon, uSkyZenith, 1.0 - pow(1.0 - max(d.y, 0.0), 3.2)); }
void main(){
  vec2 suv = gl_FragCoord.xy / uRes;
  vec3 V = cameraPosition - vWPos; float dist = length(V); V /= dist;
  vec2 p = vWPos.xz;
  vec2 n1 = texture2D(uWaterN, p * 0.043 + uTime * vec2(0.013, 0.009)).xy * 2.0 - 1.0;
  vec2 n2 = texture2D(uWaterN, p * 0.117 + uTime * vec2(-0.017, 0.012)).xy * 2.0 - 1.0;
  vec2 n3 = texture2D(uWaterN, p * 0.0083 + uTime * vec2(0.004, -0.003)).xy * 2.0 - 1.0;
  float fade = 1.0 / (1.0 + dist * 0.006);
  vec2 nxy = (n1 + n2 * 0.7) * (0.25 + 0.75 * fade) * 0.55 + n3 * 0.25;
  vec3 N = normalize(vec3(nxy.x, 1.0, nxy.y));
  vec3 lightCol = uSunColor * 0.9 + uSkyZenith * 0.5;
  vec3 col;
  if (cameraPosition.y >= vWPos.y) {
    vec4 sc = texture2D(tScene, suv);
    float thick = max(sc.a - vEyeZ, 0.0);
    vec2 ruv = suv + nxy * 0.04 * clamp(thick * 0.4, 0.0, 1.0) / (1.0 + dist * 0.02);
    vec4 rc = texture2D(tScene, ruv);
    if (rc.a < vEyeZ) rc = sc;
    float th = max(rc.a - vEyeZ, 0.0);
    float vdepth = th * max(V.y, 0.08);
    vec3 trans = exp(-th * vec3(0.30, 0.085, 0.055));
    vec3 body = mix(uWaterFogColor * vec3(3.2, 2.7, 2.0), uWaterFogColor * 1.3, 1.0 - exp(-vdepth * 0.3));
    vec3 refr = rc.rgb * trans + body * (1.0 - trans);
    vec3 R = reflect(-V, N); R.y = abs(R.y);
    vec3 refl = skyRefl(R);
    float sd = max(dot(R, uSunDir), 0.0);
    vec2 cp = (vWPos.xz + R.xz / (R.y + 0.07) * 1400.0) * 0.000157 + uTime * vec2(0.0037, 0.0013);
    float cov = smoothstep(uCloudP.x, uCloudP.x + 0.22, cloudDens(cp)) * smoothstep(0.0, 0.12, R.y);
    refl = mix(refl, lightCol, cov * 0.8);
    vec3 spec = uSunColor * (pow(sd, 700.0) * 18.0 + pow(sd, 60.0) * 0.35) * (1.0 - cov * 0.7) * cloudShadeAt(vWPos);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    col = mix(refr, refl, F * 0.92) + spec;
    float fn = texture2D(uNoiseTex, p * 0.12 + uTime * 0.02).b;
    float foam = smoothstep(0.5, 0.0, th * max(V.y, 0.25) + (fn - 0.5) * 0.5);
    foam *= smoothstep(0.3, 0.62, texture2D(uNoiseTex, p * 0.31 - uTime * 0.015).a + foam * 0.45);
    col = mix(col, lightCol * 0.8, foam * 0.75);
  } else {
    float cosT = max(dot(-N, V), 0.0);
    float win = smoothstep(0.6, 0.76, cosT);
    vec3 up = vec3(-V.x, abs(V.y), -V.z);
    vec3 skyc = skyRefl(up) + uSunColor * pow(max(dot(normalize(up + vec3(nxy.x, 0.0, nxy.y) * 0.6), uSunDir), 0.0), 90.0) * 6.0;
    col = mix(uWaterFogColor * 0.7, skyc, win);
  }
  gl_FragColor = vec4(applyAtmos(col, vWPos), 1.0);
}`,
    });
    this.mesh = new THREE.Mesh(radialGrid(72, 128, 9000, 2.4), mat);
    this.mesh.frustumCulled = false; this.mesh.layers.set(1);
    scene.add(this.mesh);
  }

  update(camPos) { this.mesh.position.set(camPos.x, 0, camPos.z); }
}
