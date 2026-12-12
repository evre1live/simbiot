// The symbiote: one body that grows with evolution and mutates with every absorbed species; movement on land, in the air and under water.
import * as THREE from 'three';
import { Creature, buildSpec } from './creatures.js';
import { BY_ID, MAX_LEVEL, xpNeed } from './species.js';
import { SLOTS, symbioteSpecies, calcStats, sizeOf } from './symbiote.js';
import { SymBody, symReady } from './symbody.js';
import { heightAt, PLAY_R } from './world.js';
import { clamp, lerp } from './noise.js';

const V3 = THREE.Vector3, BASE_LEN = 1.05;
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Player {
  constructor(scene, camera, hooks) {
    this.scene = scene; this.cam = camera; this.hooks = hooks;
    this.pos = new V3(); this.vel = new V3(); this.yaw = 0; this.pitch = 0; this.camYaw = 0; this.camPitch = 0.22; this.zoom = 1; this.camPos = new V3(); this.camInit = false;
    this.group = new THREE.Group(); scene.add(this.group);
    this.level = 1; this.xp = 0; this.genome = []; this.active = {}; this.eaten = 0; this.time = 0;
    this.mode = 'ground'; this.onGround = true; this.submerged = false; this.sprinting = false; this.dead = false; this.visible = true;
    this.busy = null; this.cool = 0; this.morphT = 0; this.hurtT = 0; this.noDmg = 0; this.shake = 0; this.stamina = 100; this.speed = 0; this.boundT = 0; this.dirty = false;
    this.target = null; this.targetInRange = false; this.targetDist = 0; this._c = new V3(); this._d = new V3(); this._t = new V3(); this._cd = new V3();
    this.rebuild(); this.hp = this.maxHp;
  }

  get formLevel() { return this.level; }
  center(out) { return out.set(this.pos.x, this.pos.y + this.bodyH * 0.6, this.pos.z); }

  // Regrows the body from the evolution level and the active traits.
  rebuild() {
    const ratio = this.maxHp ? this.hp / this.maxHp : 1;
    if (this.creature) { this.group.remove(this.creature.mesh); this.creature.dispose(); }
    // the body from Tripo once its model has arrived; until then (or if it fails to load) the one built from code
    let c, sp, sc, shH;
    if (symReady()) { c = new SymBody(this.level, this.active); sp = { id: 'symbiote', name: 'Симбиот', voice: c.voice }; sc = sizeOf(this.level); shH = c.shH - 0.06; this.tripoBody = true; }
    else { sp = symbioteSpecies(this.level, this.active); c = new Creature(sp, false, buildSpec(sp)); sc = sizeOf(this.level) / BASE_LEN; shH = sp.model.shH; this.tripoBody = false; }
    const M = c.meta;
    c.fx.x = 1; c.mesh.rotation.order = 'YXZ'; this.creature = c; this.sp = sp; this.form = sp; this.sc = sc; this.group.add(c.mesh);
    this.st = calcStats(this.level, this.active, this.genome); this.mods = this.st.mods;
    this.len = M.len * sc; this.h = (M.h - M.minY) * sc; this.foot = -M.minY * sc;
    this.bodyH = Math.max(0.05, (shH + 0.11) * sc); this.lookH = (shH + 0.2) * sc;
    this.size = Math.max(this.len * 0.42, this.bodyH * 0.9);
    this.maxHp = this.st.hp; this.hp = clamp(ratio * this.maxHp, 1, this.maxHp);
    this.camDist = clamp(this.len * 2.1 + this.bodyH * 1.2 + 0.35, 1.0, 70);
    this.reach = (2.2 + this.size * 1.5) * this.mods.reach;
    this.dirty = false; this.morphT = 1;
    if (this.mode === 'fly' && !this.st.canFly) { this.mode = 'ground'; this.onGround = false; }
  }

  traitOf(slot) { const id = this.active[slot]; return id ? BY_ID[id] : null; }
  // Switches a borrowed trait on or off (genome screen).
  toggleTrait(id) {
    const sp = BY_ID[id]; if (!sp || !this.genome.includes(id) || this.busy || this.dead) return false;
    const slot = sp.trait.slot;
    if (this.active[slot] === id) delete this.active[slot]; else this.active[slot] = id;
    this.rebuild(); this.hooks.onMutate(sp, this.active[slot] === id, true);
    return true;
  }

  compat(sp) { return sp.level <= this.level ? 1 : sp.level === this.level + 1 ? 0.5 : 0; }

  findTarget(fauna) {
    const cam = this.cam, cd = cam.getWorldDirection(this._cd), pc = this.center(this._c);
    let best = null, bs = 1e9, inRange = false, bd = 0;
    for (const a of fauna.list) {
      if (a.dissolve > 0) continue;
      const ac = a.center(this._t), v = this._d.copy(ac).sub(cam.position), d = v.length(), ang = Math.acos(clamp(v.dot(cd) / d, -1, 1));
      const dp = ac.distanceTo(pc) - a.len * 0.4;
      if (dp < this.reach && ang < 1.2) { const s = dp * 0.2 + ang; if (!inRange || s < bs) { best = a; bs = s; inRange = true; bd = dp; } }
      else if (!inRange && d < 130 + a.len * 5) { const tol = 0.07 + Math.atan(a.len * 0.6 / d); if (ang < tol && ang < bs) { best = a; bs = ang; bd = dp; } }
    }
    this.target = best; this.targetInRange = inRange; this.targetDist = Math.max(0, bd);
  }

  tryAbsorb() {
    if (this.busy || this.dead || this.cool > 0) return;
    if (!this.target || !this.targetInRange) { this.hooks.notify(this.target ? 'Слишком далеко: подойдите ближе' : 'Наведите взгляд на животное'); this.cool = 0.35; return; }
    const a = this.target; a.stun = 2.2; a.state = 'absorbed';
    this.busy = { a, t: 0, res: null }; this.hooks.onAbsorbStart(a);
  }

  gainXp(n) {
    if (this.level >= MAX_LEVEL) { this.xp = 0; return; }
    this.xp += n;
    while (this.level < MAX_LEVEL && this.xp >= xpNeed(this.level)) { this.xp -= xpNeed(this.level); this.level++; this.dirty = true; this.hooks.onLevel(this.level); }
    if (this.level >= MAX_LEVEL) this.xp = 0;
  }

  damage(d, a) {
    if (this.dead || this.busy && this.busy.res === 'reject') return;
    this.hp -= d * this.mods.armor; this.hurtT = 1; this.noDmg = 0; this.shake = Math.min(1, this.shake + 0.5);
    this.hooks.onDamage(d, a);
    if (this.hp <= 0) { this.hp = 0; this.die('killed', a); }
  }
  die(reason, a) { if (this.dead) return; this.dead = true; this.busy = null; this.hooks.fx.hideTendril(); this.hooks.onDeath(reason, a); }

  reset(spawn) {
    this.level = 1; this.xp = 0; this.genome = []; this.active = {}; this.eaten = 0; this.time = 0; this.dead = false; this.busy = null; this.maxHp = 0; this.mode = 'ground';
    this.rebuild(); this.hp = this.maxHp; this.pos.set(spawn.x, spawn.h, spawn.z); this.vel.set(0, 0, 0); this.stamina = 100; this.camInit = false; this.group.visible = true; this.onGround = true;
  }
  save() { return { level: this.level, xp: this.xp, genome: this.genome, active: this.active, hp: this.hp, x: this.pos.x, y: this.pos.y, z: this.pos.z, eaten: this.eaten, time: this.time, cy: this.camYaw }; }
  load(s) {
    this.level = clamp(s.level | 0, 1, MAX_LEVEL); this.xp = +s.xp || 0;
    // saves made before mutations kept a list of forms: every one of them becomes a trait
    this.genome = (s.genome || (s.forms || []).filter((id) => id !== 'symbiote')).filter((id) => BY_ID[id]);
    this.active = {};
    if (s.active) { for (const slot of SLOTS) { const id = s.active[slot]; if (id && this.genome.includes(id) && BY_ID[id].trait.slot === slot) this.active[slot] = id; } }
    else for (const id of this.genome) this.active[BY_ID[id].trait.slot] = id;
    this.eaten = s.eaten | 0; this.time = +s.time || 0; this.pos.set(+s.x || 0, +s.y || 0, +s.z || 0); this.camYaw = +s.cy || 0;
    this.maxHp = 0; this.mode = 'ground'; this.rebuild(); this.hp = clamp(+s.hp || this.maxHp, 1, this.maxHp);
    const g = heightAt(this.pos.x, this.pos.z); this.pos.y = Math.max(g, Math.min(this.pos.y, Math.max(g, 0) + 0.01)); this.camInit = false;
  }

  update(dt, inp, fauna) {
    this.time += dt; this.cool -= dt; this.morphT = Math.max(0, this.morphT - dt * 1.6); this.hurtT = Math.max(0, this.hurtT - dt * 1.6); this.shake = Math.max(0, this.shake - dt * 2.5); this.noDmg += dt;
    if (this.dead) { this.updateCamera(dt); return; }
    if (this.dirty && !this.busy) { this.rebuild(); this.hooks.onGrow(); }
    if (this.noDmg > 6 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.02 * dt);
    this.camYaw -= inp.lookX; this.camPitch = clamp(this.camPitch + inp.lookY, -1.25, 1.4); this.zoom = clamp(this.zoom * (1 + inp.zoom), 0.5, 2.6);
    const f = this.st, cy = this.camYaw, cp = this.camPitch;
    const Fx = Math.sin(cy), Fz = Math.cos(cy), Rx = -Math.cos(cy), Rz = Math.sin(cy);
    let mx = inp.mx, mz = inp.mz; const busy = !!this.busy; if (busy) { mx = 0; mz = 0; }
    const moving = mx !== 0 || mz !== 0;
    const sprint = inp.sprint && moving && this.stamina > 1; this.sprinting = sprint;
    this.stamina = clamp(this.stamina + (sprint ? -14 * this.mods.stamina : 11) * dt, 0, 100);
    const p = this.pos, g0 = heightAt(p.x, p.z), bodyH = this.bodyH, deep = -g0 > bodyH * 0.75;
    let turnRate = 0, animSpeed = 0, climb = 0;

    // wings: a second press of Space in the air (or from the water) takes off
    if (f.canFly && this.mode !== 'fly' && inp.jumpPressed && !busy && (!this.onGround || this.mode === 'swim')) { this.mode = 'fly'; this.vel.y = Math.max(this.vel.y, 4 + this.len); this.onGround = false; this.hooks.onFlap(); inp.jumpPressed = false; }
    if (this.mode === 'fly') {
      const cpc = Math.cos(cp), dx = Fx * cpc, dy = -Math.sin(cp), dz = Fz * cpc;
      const sp = mz > 0 ? (sprint ? f.flyFast : f.fly) : mz < 0 ? f.fly * 0.25 : f.fly * 0.5;
      const k = Math.min(1, dt * 1.6);
      this.vel.x += (dx * sp + Rx * mx * f.fly * 0.35 - this.vel.x) * k; this.vel.z += (dz * sp + Rz * mx * f.fly * 0.35 - this.vel.z) * k;
      const vyT = dy * sp + (inp.up ? 7 + this.len : 0) - (inp.down ? 8 + this.len : 0) - (mz > 0 ? 0 : 1.5);
      this.vel.y += (vyT - this.vel.y) * Math.min(1, dt * 2.5);
      p.addScaledVector(this.vel, dt); if (p.y > 460) { p.y = 460; this.vel.y = Math.min(0, this.vel.y); }
      const g = heightAt(p.x, p.z), floor = Math.max(g, -bodyH * 0.3);
      const ty = Math.atan2(this.vel.x, this.vel.z), dyaw = wrapPi(ty - this.yaw); this.yaw += dyaw * Math.min(1, dt * 5); turnRate = dyaw * 5;
      const hs = Math.hypot(this.vel.x, this.vel.z); this.pitch = lerp(this.pitch, Math.atan2(this.vel.y, Math.max(hs, 1)), Math.min(1, dt * 4));
      animSpeed = hs; climb = clamp(this.vel.y / 6 + (inp.up ? 0.6 : 0), -1, 1); this.speed = hs;
      if (p.y <= floor + 0.05 && this.vel.y <= 0.5) { p.y = floor; this.mode = 'ground'; this.onGround = true; this.vel.set(0, 0, 0); this.pitch = 0; }
      this.submerged = false;
    } else if (deep && f.canDive) {
      // genes of a water dweller: free swimming in three dimensions
      this.mode = 'swim';
      const cpc = Math.cos(cp); let dx = (Fx * cpc) * mz + Rx * mx, dy = -Math.sin(cp) * mz + (inp.up ? 0.8 : 0) - (inp.down ? 0.8 : 0), dz = (Fz * cpc) * mz + Rz * mx;
      const dl = Math.hypot(dx, dy, dz), sp = dl > 0.01 ? (sprint ? f.swimFast : f.swim) : 0;
      if (dl > 0.01) { dx /= dl; dy /= dl; dz /= dl; }
      const k = Math.min(1, dt * 3);
      this.vel.x += (dx * sp - this.vel.x) * k; this.vel.y += (dy * sp - this.vel.y) * k; this.vel.z += (dz * sp - this.vel.z) * k;
      p.addScaledVector(this.vel, dt);
      const g = heightAt(p.x, p.z), top = -bodyH * 0.45, bot = g + bodyH * 0.3;
      if (p.y > top) { p.y = top; this.vel.y = Math.min(0, this.vel.y); } if (p.y < bot) { p.y = Math.min(bot, top); this.vel.y = Math.max(0, this.vel.y); }
      const hs = Math.hypot(this.vel.x, this.vel.z), sp3 = this.vel.length();
      if (sp3 > 0.3) { const dyaw = wrapPi(Math.atan2(this.vel.x, this.vel.z) - this.yaw); this.yaw += dyaw * Math.min(1, dt * 6); turnRate = dyaw * 6; this.pitch = lerp(this.pitch, Math.atan2(this.vel.y, Math.max(hs, 0.5)), Math.min(1, dt * 4)); }
      else this.pitch = lerp(this.pitch, 0, Math.min(1, dt * 2));
      animSpeed = sp3; this.speed = sp3; climb = clamp(this.vel.y / 3, -1, 1);
      this.submerged = p.y < -bodyH * 0.9 - 0.05; this.onGround = false;
      if (-g <= bodyH * 0.75) { this.mode = 'ground'; this.onGround = true; p.y = Math.max(g, p.y); this.vel.y = 0; this.pitch = 0; }
    } else {
      // on the ground; in deep water without aquatic genes the symbiote only paddles along the surface
      this.mode = deep ? 'swim' : 'ground'; this.submerged = false; this.pitch = lerp(this.pitch, 0, Math.min(1, dt * 6));
      let dx = Fx * mz + Rx * mx, dz = Fz * mz + Rz * mx; const dl = Math.hypot(dx, dz);
      let spT = moving ? (sprint ? f.run : lerp(f.walk, f.run, 0.5)) : 0;
      if (deep) spT *= 0.5; else if (g0 < 0) spT *= 0.8;
      this.speed += clamp(spT - this.speed, -30 * dt, (8 + f.run) * dt);
      if (dl > 0.01) { const dyaw = wrapPi(Math.atan2(dx, dz) - this.yaw), r = 10 / (1 + this.len * 0.22); const st = clamp(dyaw, -r * dt, r * dt); this.yaw += st; turnRate = st / Math.max(dt, 0.001); }
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), nx = p.x + fx * this.speed * dt, nz = p.z + fz * this.speed * dt;
      let g = heightAt(nx, nz);
      const rise = (g - g0) / Math.max(0.02, this.speed * dt);
      if (rise > 1.6 && this.onGround) { this.speed *= 0.6; g = g0; } else { p.x = nx; p.z = nz; }
      const floor = deep ? -bodyH * 0.62 : g;
      if (this.onGround || deep) {
        p.y = deep ? lerp(p.y, floor, Math.min(1, dt * 4)) : floor; this.vel.y = 0; this.onGround = true;
        if (inp.jumpPressed && !deep && !busy) { const jh = clamp(bodyH * 1.5 * this.mods.jump, 0.3, 6); this.vel.y = Math.sqrt(2 * 22 * jh); this.onGround = false; }
      } else { this.vel.y -= 22 * dt; p.y += this.vel.y * dt; if (p.y <= floor) { p.y = floor; this.onGround = true; this.vel.y = 0; if (g < -0.2) this.hooks.onSplash(p); } }
      animSpeed = this.speed; this.vel.x = fx * this.speed; this.vel.z = fz * this.speed;
    }
    this.boundT -= dt;
    const r = Math.hypot(p.x, p.z);
    if (r > PLAY_R) { p.x *= PLAY_R / r; p.z *= PLAY_R / r; if (this.boundT <= 0) { this.hooks.notify('Дальше только бескрайний океан'); this.boundT = 4; } }

    // absorption sequence
    if (this.busy) {
      const b = this.busy, a = b.a; b.t += dt;
      const pc = this.center(this._c), ac = a.center(this._t);
      this.hooks.fx.tendril(pc, ac, Math.min(1, b.t / 0.3), b.res === 'reject');
      if (b.t > 0.45 && !b.res) {
        const c = this.compat(a.sp), ok = c >= 1 || (c > 0 && Math.random() < c);
        b.res = ok ? 'ok' : 'reject'; b.risky = c < 1;
        if (ok) { a.dissolve = 0.01; this.hooks.onAbsorb(a); } else { a.stun = 1.5; a.atk = 1; this.hooks.onReject(a); }
      }
      if (b.res === 'ok' && b.t > 1.05) {
        this.busy = null; this.cool = 0.5; this.hooks.fx.hideTendril(); this.eaten++;
        const sp = a.sp, isNew = !this.genome.includes(sp.id), xp = Math.round(sp.xp * (b.risky ? 1.5 : 1) * this.mods.xp);
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3 * this.mods.heal);
        if (isNew) { this.genome.push(sp.id); this.active[sp.trait.slot] = sp.id; }
        this.gainXp(xp);
        if (isNew || this.dirty) this.rebuild();
        this.hooks.onAbsorbDone(sp, isNew, xp);
        if (isNew) this.hooks.onMutate(sp, true, false);
      } else if (b.res === 'reject' && b.t > 1.05) { this.hooks.fx.hideTendril(); this.die('reject', a); }
    }

    // pose: a mutation swells out of the old shape
    const gr = this.group; gr.position.set(p.x, p.y + this.foot, p.z);
    const mt = this.morphT, m = this.creature.mesh, fl = this.mode === 'fly', sw = this.mode === 'swim';
    m.rotation.y = this.yaw; m.rotation.x = -this.pitch; m.scale.setScalar(this.sc * (1 - mt * mt * 0.3 + Math.sin(mt * Math.PI) * 0.12));
    this.creature.update(dt, { speed: animSpeed / Math.max(this.sc, 0.2), run: animSpeed / (fl ? f.flyFast : sw ? f.swimFast : f.run), mode: this.mode, turn: turnRate, climb, attack: this.busy ? 1 : 0 });
    this.creature.fx.z = this.hurtT * 0.6; this.creature.fx.x = 1 + mt * 2.5;
    this.findTarget(fauna);
    this.updateCamera(dt);
  }

  updateCamera(dt) {
    const cam = this.cam, p = this.pos, cp = this.camPitch, cy = this.camYaw, cpc = Math.cos(cp);
    const dx = Math.sin(cy) * cpc, dy = -Math.sin(cp), dz = Math.cos(cy) * cpc;
    const ty = p.y + this.foot + this.lookH, dist = this.camDist * this.zoom;
    const t = this._t.set(p.x, ty, p.z), want = this._d.set(t.x - dx * dist, t.y - dy * dist, t.z - dz * dist);
    const g = heightAt(want.x, want.z), minY = g + 0.2 + this.size * 0.12;
    if (want.y < minY) want.y = minY;
    if (Math.abs(want.y) < 0.12) want.y = this.submerged ? -0.12 : 0.12;
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; } else this.camPos.lerp(want, 1 - Math.exp(-dt * 16));
    cam.position.copy(this.camPos);
    if (this.shake > 0) cam.position.add(this._c.set((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(this.shake * 0.12 * (1 + this.size * 0.3)));
    cam.lookAt(t);
    const near = clamp(dist * 0.035, 0.04, 0.45); if (Math.abs(near - cam.near) > 0.005) { cam.near = near; cam.updateProjectionMatrix(); }
  }
}
