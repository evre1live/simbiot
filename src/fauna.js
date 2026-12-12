// Fauna: streaming population around the player and simple behaviour (wander, graze, flee, hunt, charge, fly, swim).
import * as THREE from 'three';
import { Creature } from './creatures.js';
import { tripo, hasTripo, ensureTripo, makeTripo } from './tripo.js';
import { SPECIES } from './species.js';
import { heightAt, isSea, seaZone, dominantBiome, PLAY_R } from './world.js';
import { clamp, lerp } from './noise.js';

const V3 = THREE.Vector3;
const _bw = new Float32Array(6);
const rnd = Math.random;
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Animal {
  constructor(sp) {
    this.sp = sp; this.c = tripo[sp.id] ? makeTripo(sp) : new Creature(sp); this.mesh = this.c.mesh; this.mesh.rotation.order = 'YXZ';
    const M = this.c.meta; this.sc = 0.9 + rnd() * 0.22; this.mesh.scale.setScalar(this.sc);
    this.len = M.len * this.sc; this.h = (M.h - M.minY) * this.sc; this.cen = sp.arche === 'fish' && M.minY < -1e-3; // a body centred on its own height hangs in the water; the rest stand on their feet
    this.bodyH = this.cen ? this.h : Math.max(0.05, this.h * 0.55); this.foot = this.cen ? 0 : -M.minY * this.sc;
    this.pos = new V3(); this.home = new V3(); this.tgt = new V3(); this.yaw = rnd() * 6.28; this.pitch = 0; this.speed = 0; this.vy = 0;
    this.state = 'idle'; this.timer = rnd() * 4; this.mode = sp.env === 'water' ? 'swim' : 'ground'; this.cool = 0; this.atk = 0; this.hp = sp.hp; this.graze = 0;
    this.alive = true; this.dissolve = 0; this.stun = 0; this.frame = (rnd() * 6) | 0; this.turn = 0; this.seen = false; this.dist = 0; this.alt = 20 + rnd() * 35;
    this.sense = 5 + Math.min(14, this.len * 3); this.aggro = Math.min(60, 14 + this.len * 3);
  }
  center(out) { return out.set(this.pos.x, this.pos.y + (this.cen ? 0 : this.h * 0.5), this.pos.z); }
}

export class Fauna {
  constructor(scene, maxAnimals) {
    this.scene = scene; this.list = []; this.max = maxAnimals; this.spawnT = 0; this.counts = {};
    this.land = SPECIES.filter((s) => s.biome != null && !s.fresh && !s.shore);
    this.shore = SPECIES.filter((s) => s.shore);
    this.fresh = SPECIES.filter((s) => s.fresh || s.id === 'croc' || s.id === 'frog');
    this.sea = SPECIES.filter((s) => s.sea != null);
  }

  add(sp, x, z, y) {
    const a = new Animal(sp);
    a.pos.set(x, 0, z); a.home.set(x, 0, z);
    const g = heightAt(x, z);
    if (sp.env === 'water') { a.pos.y = y != null ? y : clamp(-1 - rnd() * 12, g + a.bodyH, -a.bodyH * 0.6 - 0.2); a.mode = 'swim'; }
    else if (sp.env === 'air' && rnd() < 0.55 && y !== 0) { a.pos.y = Math.max(g, 0) + a.alt; a.mode = 'fly'; a.state = 'fly'; a.speed = sp.fly; }
    else a.pos.y = Math.max(g, 0);
    a.home.y = a.pos.y; a.onAlert = (x) => this.onAlert && this.onAlert(x);
    this.scene.add(a.mesh); this.list.push(a); this.counts[sp.id] = (this.counts[sp.id] || 0) + 1;
    this.place(a); a.c.update(0.016, { speed: 0, mode: a.mode });
    return a;
  }

  remove(a) {
    const i = this.list.indexOf(a); if (i >= 0) this.list.splice(i, 1);
    this.scene.remove(a.mesh); a.c.dispose(); a.alive = false; this.counts[a.sp.id]--;
  }
  clear() { for (const a of this.list.slice()) this.remove(a); }

  candidates(x, z, h) {
    if (h < -1.5) {
      if (isSea(x, z)) { const zn = seaZone(x, z); return this.sea.filter((s) => (s.sea === zn || s.anySea) && -h > s.level * 0.9 + 1.5); }
      const b = dominantBiome(_bw); return this.fresh.filter((s) => s.biome === b && -h > 1.2);
    }
    const b = dominantBiome(_bw);
    if (h < 2.2) { const sh = this.shore.filter((s) => s.biome === b); if (sh.length && rnd() < 0.7) return sh; }
    return this.land.filter((s) => s.biome === b);
  }

  trySpawn(p, initial, camFwd) {
    const ang = rnd() * 6.283, d = initial ? 25 + Math.sqrt(rnd()) * 260 : lerp(120, 310, Math.sqrt(rnd()));
    const x = p.pos.x + Math.cos(ang) * d, z = p.pos.z + Math.sin(ang) * d;
    if (Math.hypot(x, z) > PLAY_R + 60) return;
    const h = heightAt(x, z, _bw);
    const cand = this.candidates(x, z, h); if (!cand.length) return;
    let tot = 0; const w = cand.map((s) => { const c = this.counts[s.id] || 0, cap = s.level >= 9 ? 4 : s.diet === 'pred' ? (s.group[1] > 2 ? 6 : 3) : 8; const v = c >= cap ? 0 : (1 / (1 + c)) * (Math.abs(s.level - p.level) <= 1 ? 2.2 : 1) * (s.diet === 'pred' ? 0.6 : 1); tot += v; return v; });
    if (tot <= 0) return;
    let r = rnd() * tot, sp = cand[0]; for (let i = 0; i < cand.length; i++) { r -= w[i]; if (r <= 0) { sp = cand[i]; break; } }
    if (hasTripo(sp.id) && !ensureTripo(sp.id)) return; // its model is still on the way
    const n = sp.group[0] + ((rnd() * (sp.group[1] - sp.group[0] + 1)) | 0), spread = 3 + sp.level * 2.2;
    for (let i = 0; i < n && this.list.length < this.max; i++) {
      const ax = x + (rnd() - 0.5) * spread * 2, az = z + (rnd() - 0.5) * spread * 2, ah = heightAt(ax, az);
      if (sp.env === 'water' ? ah > -sp.level * 0.8 - 1.2 : (sp.env === 'land' || sp.env === 'air') && ah < 0.3) continue;
      this.add(sp, ax, az);
    }
  }

  place(a) {
    const m = a.mesh;
    m.position.set(a.pos.x, a.pos.y + (a.cen && a.mode === 'ground' ? a.h * 0.35 : a.foot), a.pos.z); m.rotation.y = a.yaw; m.rotation.x = -a.pitch;
  }

  update(dt, p, camera, initial) {
    this.spawnT -= dt;
    if (initial) { for (let i = 0; i < 400 && this.list.length < this.max * 0.8; i++) this.trySpawn(p, true); }
    else if (this.spawnT <= 0) { this.spawnT = 0.2; if (this.list.length < this.max) this.trySpawn(p, false); }
    const px = p.pos.x, pz = p.pos.z, py = p.pos.y;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i], dx = px - a.pos.x, dz = pz - a.pos.z, dist = Math.hypot(dx, dz); a.dist = dist;
      if (dist > (a.sp.level >= 9 ? 560 : 400) && a.state !== 'absorbed') { this.remove(a); continue; }
      if (a.dissolve > 0) { a.c.isolate(); a.dissolve += dt * 1.5; a.c.fx.y = a.dissolve; a.mesh.scale.setScalar(a.sc * (1 - a.dissolve * 0.35)); if (a.dissolve >= 1) this.remove(a); continue; }
      a.frame++;
      if (a.stun > 0) { a.stun -= dt; a.speed = 0; a.c.update(dt, { speed: 0, mode: a.mode, attack: a.atk }); a.mesh.position.x = a.pos.x + Math.sin(a.frame * 1.9) * 0.02 * a.len; continue; }
      this.think(a, dt, p, dx, dz, dist, py);
      this.move(a, dt);
      this.place(a);
      const skip = dist > 300 ? 6 : dist > 170 ? 3 : dist > 90 ? 2 : 1;
      if (a.frame % skip === 0) a.c.update(dt * skip, { speed: a.speed, run: a.speed / (a.mode === 'fly' ? a.sp.flyFast : a.mode === 'swim' ? (a.sp.swimFast || a.sp.swim || a.sp.run) : a.sp.run || 1), mode: a.mode, turn: a.turn, climb: clamp(a.vy * 0.2, -1, 1), graze: a.graze, attack: a.atk });
      a.mesh.castShadow = dist < 110; a.c.shell = dist < 22 + a.len * 5 ? 6 : dist < 55 + a.len * 9 ? 3 : 0;
    }
  }

  think(a, dt, p, dx, dz, dist, py) {
    const sp = a.sp, pl = p.formLevel, pInWater = p.mode === 'swim', aWater = a.mode === 'swim';
    a.timer -= dt; a.cool -= dt; a.atk = Math.max(0, a.atk - dt * 3);
    const reachable = sp.env === 'water' ? pInWater : sp.env === 'land' ? !p.submerged : true;
    const mods = p.mods, alert = (a.sense + p.size * 1.5 + (p.sprinting ? 7 : 0) + (p.mode === 'fly' ? -3 : 0)) * mods.stealth;
    let want = null;
    if (!p.dead && p.visible) {
      if (sp.diet === 'pred' && pl >= Math.max(1, sp.level - (sp.level >= 8 ? 4 : sp.level >= 5 ? 2 : 1)) && pl <= sp.level - (mods.mane ? 1 : 0) && dist < a.aggro && reachable) want = 'chase';
      else if (sp.diet === 'terr' && !mods.horn && pl >= 1 && pl < sp.level && dist < 6 + a.len * 1.3 && reachable) want = 'chase';
      else if ((sp.diet === 'prey' && pl >= sp.level - 2 || sp.diet === 'pred' && pl > sp.level + 1 || sp.diet === 'calm' && pl >= sp.level && p.sprinting) && dist < alert) want = 'flee';
    }
    if (want === 'chase') { if (a.state !== 'chase') { a.state = 'chase'; if (a.cool < 0.5) a.cool = 0.5; a.onAlert && a.onAlert(a); } }
    else if (want === 'flee') { a.state = 'flee'; a.timer = 2.5 + rnd() * 2; }
    else if (a.state === 'chase') { a.state = 'idle'; a.timer = 1 + rnd() * 2; }
    else if (a.state === 'flee' && a.timer <= 0) { a.state = 'idle'; a.timer = 2 + rnd() * 4; a.home.copy(a.pos); }

    a.graze = 0;
    if (a.state === 'chase') {
      const reach = a.len * 0.45 + p.size * 0.6 + 0.5, dy = Math.abs(py - a.pos.y);
      a.tgt.set(p.pos.x, py, p.pos.z); a.want = sp.env === 'water' ? sp.swimFast : (aWater ? (sp.swimFast || sp.run * 0.5) : sp.run) * (sp.diet === 'terr' ? 0.95 : 1);
      a.want = Math.min(a.want, Math.max(0, (dist - reach * 0.6) * 3.5)); // ease in instead of running through the prey
      if (dist < reach && dy < a.h + p.size * 1.5 + 1) {
        if (a.cool <= 0) { a.cool = 1.4; a.atk = 1; p.damage(sp.dmg, a); }
      }
      if (dist > a.aggro * 1.7 || a.pos.distanceTo(a.home) > 260) { a.state = 'idle'; a.timer = 3; }
    } else if (a.state === 'flee') {
      const k = 1 / Math.max(dist, 0.01);
      a.tgt.set(a.pos.x - dx * k * 30, a.pos.y, a.pos.z - dz * k * 30);
      a.want = sp.env === 'water' ? sp.swimFast : aWater ? (sp.swimFast || sp.run * 0.5) : sp.run;
      if (sp.env === 'air' && a.mode !== 'fly') { a.mode = 'fly'; a.vy = 4; a.state = 'fly'; a.timer = 12 + rnd() * 10; a.want = sp.flyFast; }
      if (sp.env === 'water' || (sp.env === 'amph' && aWater)) a.tgt.y = a.pos.y - 3;
    } else if (a.state === 'fly') {
      if (a.timer <= 0 && !want) { a.state = 'land'; a.tgt.set(a.home.x + (rnd() - 0.5) * 40, 0, a.home.z + (rnd() - 0.5) * 40); }
      else if (a.pos.distanceTo(a.tgt) < 12 || a.cool < -6) { const an = rnd() * 6.283, r = 30 + rnd() * 70; a.tgt.set(a.home.x + Math.cos(an) * r, 0, a.home.z + Math.sin(an) * r); a.cool = 0; }
      a.want = sp.fly; a.tgt.y = Math.max(heightAt(a.pos.x, a.pos.z), 0) + a.alt;
    } else if (a.state === 'land') {
      a.want = sp.fly * 0.7; const g = Math.max(heightAt(a.pos.x, a.pos.z), 0); a.tgt.y = g;
      if (a.pos.y - g < 0.6) { a.mode = 'ground'; a.state = 'idle'; a.timer = 8 + rnd() * 16; a.pos.y = g; a.home.copy(a.pos); a.speed = 0; }
    } else if (a.state === 'wander') {
      a.want = sp.env === 'water' ? sp.swim : aWater ? (sp.swim || sp.walk) : sp.walk;
      const d2 = Math.hypot(a.tgt.x - a.pos.x, a.tgt.z - a.pos.z);
      if (d2 < a.len * 0.6 + 0.5 || a.timer <= 0) { a.state = 'idle'; a.timer = 2 + rnd() * 7; }
    } else { // idle
      a.want = 0;
      if (sp.grazeAng && a.timer > 1.5) a.graze = 1;
      if (a.timer <= 0) {
        if (sp.env === 'air' && rnd() < 0.35) { a.mode = 'fly'; a.state = 'fly'; a.vy = 4; a.timer = 15 + rnd() * 20; a.tgt.copy(a.pos); }
        else {
          const an = rnd() * 6.283, r = (6 + rnd() * 30) * (1 + a.len * 0.4);
          a.tgt.set(a.home.x + Math.cos(an) * r, a.pos.y, a.home.z + Math.sin(an) * r);
          if (sp.env === 'water' || aWater) a.tgt.y = clamp(a.pos.y + (rnd() - 0.5) * 10, -40, -a.bodyH);
          a.state = 'wander'; a.timer = 10 + rnd() * 10;
        }
      }
    }
  }

  move(a, dt) {
    const sp = a.sp;
    const tdx = a.tgt.x - a.pos.x, tdz = a.tgt.z - a.pos.z, hunt = a.state === 'chase', off = Math.abs(wrapPi(Math.atan2(tdx, tdz) - a.yaw));
    // a hunter brakes to turn toward its prey instead of circling it at full speed
    const want = hunt ? a.want * clamp(1.25 - off * 0.8, 0.2, 1) : a.want, acc = want > a.speed ? 6 + sp.run * 0.5 : hunt ? 30 : 10;
    a.speed += clamp(want - a.speed, -acc * dt, acc * dt);
    let turn = 0;
    if (a.speed > 0.02 || a.want > 0) {
      const dyaw = wrapPi(Math.atan2(tdx, tdz) - a.yaw), rate = (a.mode === 'fly' ? 1.2 : hunt ? 5 : 3.2) / (1 + a.len * 0.12);
      turn = clamp(dyaw, -rate * dt, rate * dt); a.yaw += turn; turn /= Math.max(dt, 0.001);
    }
    a.turn = turn;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    let nx = a.pos.x + fx * a.speed * dt, nz = a.pos.z + fz * a.speed * dt;
    const g = heightAt(nx, nz);
    if (a.mode === 'fly') {
      const ty = Math.max(a.tgt.y, Math.max(g, 0) + (a.state === 'land' ? 0 : 5));
      a.vy += clamp((ty - a.pos.y) * 0.8 - a.vy, -8 * dt, 8 * dt);
      a.pos.set(nx, a.pos.y + a.vy * dt, nz); a.pitch = lerp(a.pitch, clamp(a.vy * 0.06, -0.5, 0.5), Math.min(1, dt * 3));
      return;
    }
    if (sp.env === 'water') {
      if (g > -a.bodyH * 1.6 - 0.4 || Math.hypot(nx, nz) > PLAY_R + 40) { a.tgt.set(a.home.x, a.home.y, a.home.z); a.state = 'wander'; a.timer = 6; nx = a.pos.x; nz = a.pos.z; a.speed *= 0.5; }
      const ty = clamp(a.tgt.y, g + a.bodyH * 0.8 + 0.2, -a.bodyH * 0.55 - 0.15);
      a.vy = clamp((ty - a.pos.y) * 1.2, -sp.swim * 0.6, sp.swim * 0.6);
      a.pos.set(nx, clamp(a.pos.y + a.vy * dt, g + a.bodyH * 0.6, -a.bodyH * 0.5), nz); a.pitch = lerp(a.pitch, clamp(a.vy / Math.max(a.speed, 1) * 0.8, -0.6, 0.6), Math.min(1, dt * 3));
      return;
    }
    // land and amphibious
    const deep = g < -a.bodyH * 0.75;
    if (deep && sp.env === 'land' && a.state !== 'flee' && a.state !== 'chase') { a.tgt.set(a.home.x, 0, a.home.z); a.state = 'wander'; a.timer = 5; if (g < -a.bodyH * 1.5) { nx = a.pos.x; nz = a.pos.z; a.speed *= 0.3; } }
    if (Math.hypot(nx, nz) > PLAY_R + 40) { nx = a.pos.x; nz = a.pos.z; a.tgt.set(a.home.x, 0, a.home.z); }
    if (deep) {
      a.mode = 'swim';
      const surf = -a.bodyH * 0.62, ty = sp.env === 'amph' ? clamp(a.tgt.y, g + a.bodyH * 0.5, surf) : surf;
      a.pos.set(nx, lerp(a.pos.y, ty, Math.min(1, dt * 1.5)), nz); a.pitch = 0;
    } else {
      a.mode = 'ground'; a.pos.set(nx, g, nz);
      if (a.len > 1.2 && a.dist < 140 && (a.frame & 1)) { const hf = heightAt(nx + fx * a.len * 0.3, nz + fz * a.len * 0.3), hb = heightAt(nx - fx * a.len * 0.3, nz - fz * a.len * 0.3); a.pitch = lerp(a.pitch, clamp(Math.atan2(hf - hb, a.len * 0.6), -0.5, 0.5), 0.2); }
      else if (a.len <= 1.2) a.pitch = 0;
    }
  }
}
