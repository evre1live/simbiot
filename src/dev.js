// Development harness: renders single frames of the world for visual checks.
import * as THREE from 'three';
import { buildTextures, TEX } from './textures.js';
import { GU, Atmosphere } from './atmos.js';
import { Terrain } from './terrain.js';
import { Water } from './water.js';
import { Post } from './post.js';
import { Vegetation } from './vegetation.js';
import { Creature, buildSpec } from './creatures.js';
import { symbioteSpecies, sizeOf } from './symbiote.js';
import { loadTripo, tripo, makeTripo, loadParts, parts } from './tripo.js';
import { SymBody } from './symbody.js';
import { SPECIES, BY_ID } from './species.js';
import { heightAt, findSpawn } from './world.js';

(async () => {
  const canvas = document.getElementById('c');
  const W = canvas.width, H = canvas.height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const t0 = performance.now();
  await buildTextures(() => {});
  const t1 = performance.now();
  GU.uNoiseTex.value = TEX.noise; GU.uCausticTex.value = TEX.caustic;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, W / H, 0.3, 9500);
  const atmos = new Atmosphere(scene);
  const terrain = new Terrain(scene);
  const t2 = performance.now();
  const water = new Water(scene);
  const veg = new Vegetation(scene, renderer, { treeFar: true, impostors: 60000, impRange: 2200, farSlots: 10, grassPerCell: 420 });
  window.__veg = veg;
  const post = new Post(renderer); post.setSize(W, H);
  window.__info = { tex: t1 - t0, terrain: t2 - t1, spawn: findSpawn() };
  window.__shot = (x, z, alt, yaw, pitch, tod) => {
    const h = Math.max(heightAt(x, z), 0);
    camera.position.set(x, h + alt, z); camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    for (let i = 0; i < 60; i++) { if (!terrain.update(camera.position, 1e9)) break; }
    veg.gMax = 1000; for (let i = 0; i < 400; i++) { if (!veg.update(camera.position, h, 1e9)) break; }
    GU.uPlayer.value.set(x, h, z, 0.5);
    atmos.tod = tod; atmos.update(0, camera.position, 90, 0.0004, camera.position.y < 0);
    water.update(camera.position);
    GU.uTime.value += 0.5;
    const t = performance.now();
    post.adaptInit = false; post.render(scene, camera, water.uniforms, 0.016);
    renderer.getContext().finish();
    return { ms: performance.now() - t, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, h };
  };
  window.__gallery = (ids, cols, rows, yaw, mode, speed, head, elev) => {
    const Wc = canvas.width, Hc = canvas.height;
    const gs = new THREE.Scene();
    gs.add(new THREE.HemisphereLight(0xffffff, 0x777766, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 3.5); dl.position.set(3, 6, 4); gs.add(dl);
    const fx = GU.uFogP.value.x; GU.uFogP.value.x = 0; GU.uCloudP.value.y = 0; GU.uFogP.value.z = 0;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setRenderTarget(null); renderer.autoClear = false; renderer.setScissorTest(true); renderer.setClearColor(0x8fa3b5, 1);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 800), out = [];
    ids.forEach((id, i) => {
      let sp = BY_ID[id], c;
      if (id[0] === 'B') { // the Tripo symbiote: "B<level>:slot=id,slot=id"
        const mm = /^B(\d+):?(.*)$/.exec(id), A = {}; for (const kv of mm[2].split(',')) { const [k, v] = kv.split('='); if (k) A[k] = v; }
        c = new SymBody(+mm[1], A); sp = { arche: 'quad' }; c.B = {}; c.spec.geo = { attributes: { position: { count: 0 } } };
      } else
      if (id[0] === 'T') { sp = BY_ID[id.slice(2)]; c = makeTripo(sp); const M0 = c.meta; c.meta = Object.assign({}, M0, { h: M0.h, minY: M0.minY }); c.B = {}; c.spec.geo = c.spec.geo || { attributes: { position: { count: 0 } } }; }
      else
      if (!sp) { // symbiote: "S<level>:slot=id,slot=id"
        const m = /^S(\d+):?(.*)$/.exec(id), A = {}; for (const kv of m[2].split(',')) { const [k, v] = kv.split('='); if (k) A[k] = v; }
        sp = symbioteSpecies(+m[1], A); c = new Creature(sp, false, buildSpec(sp)); c.fx.x = 1;
      } else c = new Creature(sp);
      const md = mode || (sp.arche === 'fish' ? 'swim' : 'ground');
      for (let k = 0; k < 40; k++) c.update(0.05, { speed: speed || 0, run: speed ? 0.5 : 0, mode: md });
      gs.add(c.mesh);
      const M = c.meta, size = Math.max(M.len, (M.h - M.minY) * 1.5, M.w * 0.9), tw = Wc / cols, th = Hc / rows, cx = i % cols, cy = Math.floor(i / cols);
      renderer.setViewport(cx * tw, Hc - (cy + 1) * th, tw, th); renderer.setScissor(cx * tw, Hc - (cy + 1) * th, tw, th);
      cam.aspect = tw / th; cam.updateProjectionMatrix();
      const d = size * 2.1, my = (M.h + M.minY) * 0.5;
      if (head && head.length) { const dz = size * head[3]; cam.position.set(head[0] + Math.sin(yaw) * dz, head[1] + dz * 0.2, head[2] + Math.cos(yaw) * dz); cam.lookAt(head[0], head[1], head[2]); }
      else if (head && c.B.head != null) { c.mesh.updateMatrixWorld(true); const hp = new THREE.Vector3().setFromMatrixPosition(c.bones[c.B.head].matrixWorld), hb = c.spec.rig.b[c.B.head], nb = c.spec.rig.b[hb.p], hs = Math.max(0.05, Math.hypot(hb.y - nb.y, hb.z - nb.z)) * head; cam.position.set(hp.x + Math.sin(yaw) * hs * 4, hp.y + hs * 0.6, hp.z + hs * 0.6 + Math.cos(yaw) * hs * 4); cam.lookAt(hp.x, hp.y, hp.z + hs * 0.6); }
      else { const el = elev == null ? 0.16 : elev, dd = d / Math.hypot(1, el); cam.position.set(Math.sin(yaw) * dd, my + dd * el, M.zc + Math.cos(yaw) * dd); cam.lookAt(0, my, M.zc); }
      renderer.clear(); renderer.render(gs, cam); gs.remove(c.mesh);
      out.push(id + ':' + M.len.toFixed(2) + 'x' + M.h.toFixed(2) + ' v' + c.spec.geo.attributes.position.count);
    });
    renderer.setScissorTest(false); renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.setViewport(0, 0, Wc, Hc); renderer.setClearColor(0, 1); GU.uFogP.value.x = fx;
    return out.join(' ');
  };
  window.__ids = SPECIES.map((s) => s.id);
  window.__tload = async (ids) => { await loadTripo(ids); return ids.map((i) => i + ':' + (tripo[i] ? tripo[i].kind : 'MISSING')).join(' '); };
  // every borrowed part as it was on its donor: the sub-meshes at their own anchors, a small red ball at each anchor
  window.__parts = async (names, cols, rows, yaw, elev) => {
    await loadParts(); const Wc = canvas.width, Hc = canvas.height, gs = new THREE.Scene(); names = names || Object.keys(parts);
    gs.add(new THREE.HemisphereLight(0xffffff, 0x777766, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 3.5); dl.position.set(3, 6, 4); gs.add(dl);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setRenderTarget(null); renderer.autoClear = false; renderer.setScissorTest(true); renderer.setClearColor(0x8fa3b5, 1);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 800), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), out = [];
    names.forEach((nm, i) => {
      const grp = new THREE.Group(), box = new THREE.Box3(); if (!parts[nm]) { out.push(nm + ':MISSING'); return; }
      for (const s of parts[nm]) { if (!s.geo) { out.push(nm + ':nogeo'); continue; } const m = new THREE.Mesh(s.geo, mat); m.position.fromArray(s.anchor); grp.add(m); const b = new THREE.Mesh(new THREE.SphereGeometry(0.012), new THREE.MeshBasicMaterial({ color: 0xff2020 })); b.position.fromArray(s.anchor); grp.add(b); }
      gs.add(grp); box.setFromObject(grp); const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length(), tw = Wc / cols, th = Hc / rows, cx = i % cols, cy = Math.floor(i / cols);
      renderer.setViewport(cx * tw, Hc - (cy + 1) * th, tw, th); renderer.setScissor(cx * tw, Hc - (cy + 1) * th, tw, th); cam.aspect = tw / th; cam.updateProjectionMatrix();
      const d = size * 1.9, el = elev == null ? 0.25 : elev, dd = d / Math.hypot(1, el); cam.position.set(c.x + Math.sin(yaw) * dd, c.y + dd * el, c.z + Math.cos(yaw) * dd); cam.lookAt(c);
      renderer.clear(); renderer.render(gs, cam); gs.remove(grp); out.push(nm);
    });
    renderer.setScissorTest(false); renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.setViewport(0, 0, Wc, Hc); renderer.setClearColor(0, 1);
    return out.join(' ');
  };
  window.__ready = true;
})().catch((e) => { console.error('BOOT', e && e.stack || e); window.__err = String(e && e.stack || e); });
