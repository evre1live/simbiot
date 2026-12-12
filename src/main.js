// Симбиот: bootstrap, main loop, input, saving, quality control.
import * as THREE from 'three';
import { buildTextures, TEX } from './textures.js';
import { GU, Atmosphere } from './atmos.js';
import { Terrain } from './terrain.js';
import { Water } from './water.js';
import { Post } from './post.js';
import { Vegetation } from './vegetation.js';
import { Fauna } from './fauna.js';
import { Player } from './player.js';
import { FX } from './fx.js';
import { AudioSys } from './audio.js';
import { UI, fmtDist } from './ui.js';
import { getSpec } from './creatures.js';
import { loadTripo, tripo, tripoIds, disableTripo, hasTripo, loadParts } from './tripo.js';
import { heightAt, biomeAt, findSpawn, regionAt, BIOME_NAMES } from './world.js';
import { BY_ID, SPECIES } from './species.js';
import { clamp } from './noise.js';

const QUAL = {
  low: { shadow: 1024, grassPerCell: 150, treeFar: false, impostors: 30000, impRange: 1400, farSlots: 7, bloom: false, maxPix: 1.1e6, animals: 45 },
  medium: { shadow: 2048, grassPerCell: 320, treeFar: true, impostors: 45000, impRange: 1900, farSlots: 9, bloom: true, maxPix: 1.9e6, animals: 60 },
  high: { shadow: 2048, grassPerCell: 540, treeFar: true, impostors: 60000, impRange: 2300, farSlots: 10, bloom: true, maxPix: 3.0e6, animals: 70 },
  ultra: { shadow: 4096, grassPerCell: 780, treeFar: true, impostors: 80000, impRange: 2800, farSlots: 12, bloom: true, maxPix: 5.2e6, animals: 85 },
};
const SAVE = 'symbiot.save.v1', CFG = 'symbiot.cfg.v1';
const FOG = [0.00042, 0.0009, 0.0004, 0.00042, 0.00055, 0.0007];
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } } };
const TEST = /[?&]test=1/.test(location.search);

async function boot(hot) {
  const cfg = Object.assign({ quality: (navigator.hardwareConcurrency || 8) <= 4 ? 'medium' : 'high', vol: 0.7, sens: 1, seen: {}, best: 1 }, store.get(CFG) || {}, hot && hot.cfg || {});
  if (TEST) { const m = /[?&]q=(\w+)/.exec(location.search); if (m && QUAL[m[1]]) cfg.quality = m[1]; }
  const S = { state: 'loading', senseT: 0, senseMax: 8, saveT: 0, infoT: 0, region: 'Тихие луга', biome: 'Луга', voiceT: 4, dyn: 1, ft: 0, fn: 0, shore: 0, won: false, hintT: 50, hintV: true };
  const canvas = document.getElementById('view');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) { document.getElementById('loadtxt').textContent = 'Не удалось запустить WebGL 2. Откройте игру в свежем Chrome, Edge, Safari или Firefox на компьютере.'; return; }
  renderer.setPixelRatio(1); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let ui; const hooks = {};
  ui = new UI(hooks); ui.settings(cfg.vol, cfg.sens);
  await buildTextures((p) => ui.loading(p * 0.45, 'Создаю текстуры'));
  GU.uNoiseTex.value = TEX.noise; GU.uCausticTex.value = TEX.caustic;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.2, 9500);
  let Q = QUAL[cfg.quality];
  const atmos = new Atmosphere(scene); atmos.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  ui.loading(0.5, 'Поднимаю рельеф'); await tick();
  const terrain = new Terrain(scene);
  ui.loading(0.62, 'Наполняю моря'); await tick();
  const water = new Water(scene), post = new Post(renderer); post.bloom = Q.bloom;
  ui.loading(0.68, 'Высаживаю леса'); await tick();
  let veg = new Vegetation(scene, renderer, Q);
  const fx = new FX(scene), fauna = new Fauna(scene, Q.animals), audio = new AudioSys(); audio.vol = cfg.vol;
  const spawn = findSpawn();
  const player = new Player(scene, camera, Object.assign(hooks, { fx }));
  const saved = hot && hot.p ? hot : store.get(SAVE);
  if (saved && saved.p) { player.load(saved.p); if (saved.tod != null) atmos.tod = saved.tod; } else player.reset(spawn);
  const bw = new Float32Array(6), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

  function resize() {
    const cw = canvas.clientWidth || window.innerWidth, ch = canvas.clientHeight || window.innerHeight;
    let pr = Math.min(window.devicePixelRatio || 1, 2); const pix = cw * ch * pr * pr; if (pix > Q.maxPix) pr *= Math.sqrt(Q.maxPix / pix);
    const w = Math.max(64, Math.round(cw * pr)), h = Math.max(64, Math.round(ch * pr));
    renderer.setSize(w, h, false); post.setSize(w * S.dyn, h * S.dyn); camera.aspect = w / h; camera.updateProjectionMatrix();
    fx.points.material.uniforms.uScale.value = h * S.dyn * 0.9;
  }
  window.addEventListener('resize', resize); resize();

  // ---------- input ----------
  const keys = {}, inp = { mx: 0, mz: 0, lookX: 0, lookY: 0, zoom: 0, sprint: false, jumpPressed: false, up: false, down: false };
  let lookX = 0, lookY = 0, zoomAcc = 0, jumpEdge = false, locked = false, dragging = false, lockFail = false;
  const lock = () => { if (lockFail || !canvas.requestPointerLock) return; try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { lockFail = true; ui.toast('Зажмите кнопку мыши и ведите, чтобы осмотреться'); }); } catch (e) { lockFail = true; } };
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; if (!locked && S.state === 'play' && !lockFail && !TEST) openOverlay('pause'); });
  document.addEventListener('pointerlockerror', () => { lockFail = true; ui.toast('Зажмите кнопку мыши и ведите, чтобы осмотреться'); });
  canvas.addEventListener('pointerdown', (e) => { canvas.focus(); audio.init(); if (S.state !== 'play') return; if (!locked) { if (lockFail) { dragging = true; canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } else lock(); } });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('pointermove', (e) => { if (S.state !== 'play') return; if (locked || dragging) { lookX += (e.movementX || 0) * 0.0024 * cfg.sens; lookY += (e.movementY || 0) * 0.0024 * cfg.sens; } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAcc += Math.sign(e.deltaY) * 0.1; }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab' || (e.code === 'Space' && S.state === 'play')) e.preventDefault();
    if (e.repeat) return; keys[e.code] = true;
    if (S.state === 'play') {
      if (e.code === 'Space') jumpEdge = true;
      else if (e.code === 'KeyE') player.tryAbsorb();
      else if (e.code === 'KeyQ') { if (S.senseT <= 0) { S.senseT = S.senseMax = 8 * player.mods.sense; audio.play('sense'); fx.ring(player.center(_v), 14 + player.size * 4, [0.1, 0.9, 0.8], 1.2); } }
      else if (e.code === 'KeyR') audio.voice(player.sp.voice, Math.max(0.3, player.len), 0.9, 0);
      else if (e.code === 'KeyH') { S.hintT = S.hintT > 0 ? 0 : 1e9; }
      else if (e.code === 'Tab') openOverlay('codex'); else if (e.code === 'KeyM') openOverlay('map'); else if (e.code === 'Escape' || e.code === 'KeyP') openOverlay('pause');
    } else if (ui.open === 'codex' && (e.code === 'Tab' || e.code === 'Escape')) hooks.resume();
    else if (ui.open === 'map' && (e.code === 'KeyM' || e.code === 'Escape')) hooks.resume();
    else if (ui.open === 'pause' && (e.code === 'Escape' || e.code === 'KeyP')) hooks.resume();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  function openOverlay(name) {
    if (S.state !== 'play') return;
    S.state = name; if (document.pointerLockElement) document.exitPointerLock();
    if (name === 'codex') ui.codex(player, cfg.seen); else if (name === 'map') ui.map(player); else { ui.show('pause'); document.getElementById('hud').hidden = false; }
    audio.play('ui'); save();
  }
  function save() { if (!player.dead && S.state !== 'loading' && S.state !== 'title') store.set(SAVE, { p: player.save(), tod: atmos.tod }); store.set(CFG, cfg); }

  Object.assign(hooks, {
    notify: (t) => ui.toast(t),
    start(fresh) {
      audio.init();
      if (fresh || player.dead) { store.del(SAVE); player.reset(spawn); fauna.clear(); fauna.update(0.016, player, camera, true); atmos.tod = 9.4; }
      player.zoom = 1; player.camPitch = 0.22; S.state = 'play'; ui.show(null); document.getElementById('hud').hidden = false; lock(); canvas.focus();
      if (player.eaten === 0 && !player.genome.length) ui.banner('Найдите первую добычу', 'Лягушки живут у пруда на северо-востоке. Подойдите вплотную, наведите взгляд и нажмите E.', false, 7);
    },
    resume() { if (S.state === 'codex' || S.state === 'map' || S.state === 'pause') { S.state = 'play'; ui.show(null); document.getElementById('hud').hidden = false; lock(); canvas.focus(); } },
    restart() { S.state = 'title'; hooks.start(true); },
    trait(id) { if (player.toggleTrait(id)) { ui.codex(player, cfg.seen); save(); } },
    setVolume(v) { cfg.vol = v; audio.setVolume(v); store.set(CFG, cfg); },
    setSens(v) { cfg.sens = v; store.set(CFG, cfg); },
    setQuality(q) {
      if (!QUAL[q] || q === cfg.quality) return; cfg.quality = q; Q = QUAL[q]; store.set(CFG, cfg);
      atmos.sun.shadow.mapSize.set(Q.shadow, Q.shadow); if (atmos.sun.shadow.map) { atmos.sun.shadow.map.dispose(); atmos.sun.shadow.map = null; }
      post.bloom = Q.bloom; fauna.max = Q.animals; veg.dispose(); veg = new Vegetation(scene, renderer, Q); S.dyn = 1; resize(); ui.ready(!!store.get(SAVE), q);
    },
    // a new trait grew in (after absorbing a new species) or was switched in the genome screen
    onMutate(sp, on, manual) {
      audio.play('form'); const c = player.center(_v); fx.burst(c, 46, 2.5 + player.size * 1.5, 0.05 + player.size * 0.05, [0.1, 1, 0.85], 1, 0, 0.9); fx.ring(c, 2 + player.size * 3, [0.1, 0.9, 0.8], 0.6);
      if (manual) ui.toast((on ? 'Черта включена: ' : 'Черта убрана: ') + sp.trait.name);
      else ui.banner('Мутация: ' + sp.trait.name, sp.trait.text, false, 5.5);
    },
    onGrow() { fx.ring(player.center(_v), 3 + player.size * 4, [0.1, 0.9, 0.8], 0.9); },
    onAbsorbStart() { audio.play('absorb'); },
    onAbsorb(a) { const c = a.center(_v); fx.burst(c, 70, 1.5 + a.len, 0.04 + a.len * 0.04, [0.1, 1, 0.85], 1, 0, 1.0); fx.ring(c, 1.5 + a.len * 1.5, [0.1, 0.9, 0.8], 0.7); },
    onReject(a) { audio.play('reject'); audio.voice(a.sp.voice, a.len, 0.9, 0); const c = player.center(_v); fx.burst(c, 80, 4 + player.size * 2, 0.06 + player.size * 0.05, [1, 0.12, 0.08], 1, 0, 1.1); fx.ring(c, 4 + a.len * 2, [1, 0.15, 0.1], 0.9); player.shake = 1; ui.banner('Отторжение', a.sp.name + ' слишком велик для вашего уровня эволюции', true, 3); },
    onAbsorbDone(sp, isNew, xp) {
      ui.toast('+' + xp + ' к эволюции · ' + sp.name + ' поглощён');
      if (!S.won && player.genome.length >= 30) { S.won = true; S.wonT = 6; }
      save();
    },
    onLevel(l) { audio.play('level'); if (l > cfg.best) cfg.best = l; S.levelMsg = [l, 1.2]; fx.ring(player.center(_v), 6 + player.size * 4, [0.1, 0.9, 0.8], 1.1); },
    onDamage(d, a) { audio.play('hurt'); if (a && a.sp.voice) audio.voice(a.sp.voice, a.len, 0.8, 0); },
    onDeath(reason, a) {
      S.state = 'dead'; audio.play('death'); if (player.level > cfg.best) cfg.best = player.level; store.del(SAVE); store.set(CFG, cfg);
      if (document.pointerLockElement) document.exitPointerLock();
      const c = player.center(_v); fx.burst(c, 120, 5 + player.size * 3, 0.07 + player.size * 0.06, reason === 'reject' ? [1, 0.12, 0.08] : [0.1, 1, 0.85], 1, 2, 1.6); player.group.visible = false;
      S.deathT = 1.8; S.deathInfo = [reason, a ? a.sp : null];
    },
    onFlap() { audio.play('flap', 1.2); },
    onSplash(p) { audio.play('splash'); fx.burst(p, 24, 3, 0.2, [0.85, 0.92, 1], 0, 9, 0.7); },
  });
  fauna.onAlert = (a) => { if (a.dist < 90 && a.sp.voice) audio.voice(a.sp.voice, a.len, clamp(1 - a.dist / 90, 0.1, 0.9), 0); };

  // ---------- pre-stream the world around the player ----------
  camera.position.set(player.pos.x, player.pos.y + 3, player.pos.z - 6);
  if (TEST) { const mo = /[?&]notripo=([\w,]+)/.exec(location.search); if (mo) disableTripo(mo[1] === 'all' ? tripoIds() : mo[1].split(',')); }
  // the small animals of the first levels come with the game; the rest arrive in the background, smallest first, and a species
  // shows up in the world once its model is there (one that fails to load is built from code instead)
  const early = SPECIES.filter((s) => s.level <= 3).map((s) => s.id), later = SPECIES.filter((s) => s.level > 3).map((s) => s.id);
  await loadTripo(early.concat(TEST && /[?&]oldbody=1/.test(location.search) ? [] : ['symbiote']), (p) => ui.loading(0.68 + p * 0.12, 'Загружаю модели животных'));
  // the symbiote's own Tripo body replaces the code-built one; the parts it borrows from animals follow in the background
  if (tripo.symbiote) { const mt = player.morphT; player.rebuild(); player.morphT = mt; loadParts().then(() => { if (Object.keys(player.active).length) { const t = player.morphT; player.rebuild(); player.morphT = t; } }); }
  for (let i = 0; i < SPECIES.length; i++) { if (hasTripo(SPECIES[i].id)) continue; getSpec(SPECIES[i]); ui.loading(0.8 + i * 0.0006, 'Леплю животных: ' + SPECIES[i].name.toLowerCase()); await tick(); }
  (async () => { for (const id of later) { await loadTripo([id]); await new Promise((r) => setTimeout(r, 120)); } })();
  for (let i = 0; i < 80; i++) { if (!terrain.update(camera.position, 60)) break; ui.loading(0.82 + i * 0.001, 'Поднимаю рельеф'); await tick(); }
  veg.gMax = 400;
  for (let i = 0; i < 200; i++) { if (!veg.update(camera.position, player.pos.y, 60)) break; ui.loading(0.86 + Math.min(0.12, i * 0.003), 'Высаживаю леса'); await tick(); }
  veg.gMax = 30;
  ui.loading(0.99, 'Расселяю животных'); await tick();
  fauna.update(0.016, player, camera, true);
  S.state = 'title'; ui.ready(!!(saved && saved.p), cfg.quality);

  function step(dt) {
    GU.uTime.value += dt;
    const st = S.state, sim = st === 'play' || st === 'title' || st === 'dead';
    inp.mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0); inp.mz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    inp.sprint = !!(keys.ShiftLeft || keys.ShiftRight); inp.up = !!keys.Space; inp.down = !!(keys.KeyC || keys.ControlLeft);
    inp.lookX = lookX; inp.lookY = lookY; inp.zoom = zoomAcc; inp.jumpPressed = jumpEdge; lookX = lookY = zoomAcc = 0; jumpEdge = false;
    if (st === 'play') { player.visible = true; player.update(dt, inp, fauna); fauna.update(dt, player, camera, false); }
    else if (st === 'title') { player.visible = false; player.camYaw += dt * 0.05; player.camPitch = 0.1; player.zoom = 2.4; player.updateCamera(dt); fauna.update(dt, player, camera, false); }
    else if (st === 'dead') { player.update(dt, inp, fauna); fauna.update(dt, player, camera, false); S.deathT -= dt; if (S.deathT <= 0 && ui.open !== 'death') ui.death(S.deathInfo[0], S.deathInfo[1], player, cfg.best); }
    const cp = camera.position, under = cp.y < 0, p = player;
    biomeAt(p.pos.x, p.pos.z, bw);
    if (sim) { fx.ambient(cp, bw, under, 1 - atmos.day, dt); fx.update(dt); }
    terrain.update(cp, 5); veg.update(cp, Math.max(heightAt(cp.x, cp.z), 0), 3); water.update(cp);
    let fog = 0; for (let k = 0; k < 6; k++) fog += bw[k] * FOG[k];
    atmos.update(sim ? dt : 0, p.pos, clamp(38 + p.size * 14 + p.camDist * p.zoom * 1.1, 50, 240), fog, under);
    GU.uPlayer.value.set(p.pos.x, p.pos.y, p.pos.z, p.size);
    S.senseT = Math.max(0, S.senseT - (sim ? dt : 0));
    post.fx.set(1.0, post.bloom ? 0.07 : 0, under ? 1 : 0, GU.uTime.value);
    post.fx2.set(Math.max(p.hurtT, p.hp / p.maxHp < 0.3 && !p.dead ? 0.35 : 0), st === 'dead' ? Math.min(1, 1 - S.deathT / 1.8 + 0.3) : 0, S.senseT > S.senseMax - 1 ? S.senseT - S.senseMax + 1 : 0, 0.35);
    if (!S.noRender) post.render(scene, camera, water.uniforms, dt);

    // interface
    if (st !== 'title' && st !== 'loading') {
      S.infoT -= dt;
      if (S.infoT <= 0) { S.infoT = 0.5; const r = regionAt(p.pos.x, p.pos.z); S.region = r.name; S.biome = r.water ? (r.sea ? 'Море' : 'Пресная вода') : BIOME_NAMES[r.biome]; let sh = 0; for (let a = 0; a < 6.28; a += 1.57) if (heightAt(p.pos.x + Math.cos(a) * 14, p.pos.z + Math.sin(a) * 14) < 0) sh += 0.25; S.shore = sh; }
      const fwd = camera.getWorldDirection(_v2), bearing = (Math.atan2(fwd.x, -fwd.z) * 180 / Math.PI + 360) % 360, hh = Math.floor(atmos.tod), mm = Math.floor((atmos.tod % 1) * 60);
      ui.update(dt, p, { region: S.region, biome: S.biome, bearing, clock: String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') });
      if (p.target && !cfg.seen[p.target.sp.id]) cfg.seen[p.target.sp.id] = 1;
      const mk = [];
      if (S.senseT > 0 && st === 'play') {
        const cw = canvas.clientWidth, chh = canvas.clientHeight;
        const rng = Math.min(420, 330 * p.mods.sense), pc = p.center(_v3);
        for (const a of fauna.list) {
          if (a.dist > rng || a.dissolve > 0) continue; const d = Math.max(0, a.center(_v).distanceTo(pc) - a.len * 0.4); _v.project(camera); if (_v.z > 1 || Math.abs(_v.x) > 1 || Math.abs(_v.y) > 1) continue;
          const c = p.compat(a.sp); cfg.seen[a.sp.id] = 1; mk.push({ x: (_v.x * 0.5 + 0.5) * cw, y: (0.5 - _v.y * 0.5) * chh, k: c >= 1 ? '' : c > 0 ? 'risk' : 'bad', t: a.sp.name + ' · ур. ' + a.sp.level, d: fmtDist(d), s: d });
        }
        mk.sort((a, b) => a.s - b.s); if (mk.length > 36) mk.length = 36;
        // crowded labels: the nearest keeps its name, the ones behind it show only the distance
        for (let i = 1; i < mk.length; i++) for (let j = 0; j < i; j++) if (mk[j].t && Math.abs(mk[i].y - mk[j].y) < 15 && mk[i].x - mk[j].x > -150 && mk[i].x - mk[j].x < 150) { mk[i].t = ''; break; }
      }
      ui.markers(mk);
    }
    // sound
    if (audio.ok) {
      audio.update(dt, { bw, underwater: under, shore: S.shore, alt: Math.max(0, cp.y - Math.max(heightAt(cp.x, cp.z), 0)), speed: p.speed, day: atmos.day, mode: p.mode, size: Math.max(0.2, p.len), moving: p.speed > 0.4 && st === 'play' && p.onGround, shallow: p.pos.y < 0.05 && p.mode === 'ground', flap: p.mode === 'fly' ? 0.6 + p.creature.flap * (p.sp.flapHz || 2.5) : 0 });
      S.voiceT -= dt;
      if (S.voiceT <= 0 && sim) { S.voiceT = 3 + Math.random() * 6; const near = fauna.list.filter((a) => a.dist < 70 && a.sp.voice !== 'none'); if (near.length) { const a = near[(Math.random() * near.length) | 0]; const dx = a.pos.x - cp.x, dz = a.pos.z - cp.z, r = camera.getWorldDirection(_v2); audio.voice(a.sp.voice, a.len, clamp(0.5 - a.dist / 160, 0.05, 0.5), clamp((dx * -r.z + dz * r.x) / (a.dist + 1), -1, 1)); } }
    }
    // banners that must not talk over each other: a mutation first, then the new level, then the finale
    if (st === 'play' && S.levelMsg && ui.bannerT < 0.4) { S.levelMsg[1] -= dt; if (S.levelMsg[1] <= 0) { const l = S.levelMsg[0]; S.levelMsg = null; ui.banner('Эволюция: уровень ' + l, (l < 12 ? 'Симбиот вырос. Теперь можно безопасно поглощать виды уровня ' + l : 'Вершина эволюции: вам подвластны все виды'), false, 4.5); } }
    if (st === 'play' && S.wonT > 0 && !S.levelMsg && ui.bannerT < 0.4) { S.wonT -= dt; if (S.wonT <= 0) { ui.banner('Эволюция завершена', 'Все 30 видов стали частью симбиота', false, 9); audio.play('level'); } }
    if (st === 'play') { S.saveT += dt; if (S.saveT > 8) { S.saveT = 0; save(); } S.hintT -= dt; const hv = S.hintT > 0; if (hv !== S.hintV) { S.hintV = hv; document.getElementById('hints').hidden = !hv; } }
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
    step(dt);
    S.ft += dt; S.fn++;
    if (S.fn >= 90) { const avg = S.ft / S.fn; S.ft = 0; S.fn = 0; let d = S.dyn; if (avg > 0.027 && d > 0.55) d = Math.max(0.55, d - 0.1); else if (avg < 0.0155 && d < 1) d = Math.min(1, d + 0.05); if (d !== S.dyn) { S.dyn = d; resize(); } }
  }
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ p: player.dead ? null : player.save(), tod: atmos.tod, cfg }));
  window.addEventListener('pagehide', save);
  if (TEST) {
    window.G = { S, player, fauna, atmos, ui, hooks, audio, cfg, camera, renderer, keys, BY: BY_ID, tripo, loadAll: () => Promise.all([loadTripo(tripoIds()), loadParts()]), step(n, dt, draw) { S.noRender = !draw; for (let i = 0; i < n; i++) step(dt || 0.033); S.noRender = false; step(0.001); renderer.getContext().finish(); return { state: S.state, pos: player.pos.toArray().map((v) => +v.toFixed(1)), traits: Object.values(player.active), level: player.level, xp: player.xp, hp: Math.round(player.hp), animals: fauna.list.length, mode: player.mode, calls: renderer.info.render.calls }; },
      tp(x, z, y) { player.pos.set(x, y == null ? Math.max(heightAt(x, z), 0) : y, z); player.camInit = false; for (let i = 0; i < 60; i++) { if (!terrain.update(_v.set(x, player.pos.y + 3, z), 1e9)) break; } veg.gMax = 1000; for (let i = 0; i < 300; i++) if (!veg.update(_v.set(x, player.pos.y + 3, z), player.pos.y, 1e9)) break; veg.gMax = 30; fauna.clear(); fauna.update(0.016, player, camera, true); },
      give(id) { const sp = BY_ID[id]; if (!player.genome.includes(id)) player.genome.push(id); player.active[sp.trait.slot] = id; player.rebuild(); return Object.values(player.active); },
      setLevel(l) { player.level = l; player.xp = 0; player.rebuild(); player.hp = player.maxHp; return player.len; },
      spawn(id, d) { const f = camera.getWorldDirection(_v2); return fauna.add(BY_ID[id], player.pos.x + f.x * d, player.pos.z + f.z * d, 0); } };
    window.__ready = true;
  } else requestAnimationFrame(frame);
}

const start = (data) => boot(data).catch((e) => { console.error(e); const t = document.getElementById('loadtxt'); if (t) t.textContent = 'Ошибка запуска: ' + (e && e.message || e); });
if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start(window.claude && window.claude.hot && window.claude.hot.data || {});
