// Full game regression: growth, safe / risky / rejected absorbing, death and restart, diving, traits, predators, save and load, map, pause, quality.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
const J = async (label, code) => console.log(label, JSON.stringify(await ev(code)));
// absorb with enough waiting for the cooldown between absorptions
await J('3 frogs -> level 2', '(() => { const p = G.player, l0 = p.len; for (let k = 0; k < 3; k++) { const a = G.spawn("frog", 0.9); a.stun = 99; G.step(2); p.tryAbsorb(); G.step(60, 0.033); } G.step(80, 0.033); return { lvl: p.level, xp: p.xp, eaten: p.eaten, len0: +l0.toFixed(2), len: +p.len.toFixed(2), hp: Math.round(p.hp) + "/" + p.maxHp, genome: p.genome, banner: document.getElementById("bnT").textContent, lvlN: document.getElementById("lvlN").textContent, xpV: document.getElementById("xpV").textContent }; })()');
await J('walk/sprint', '(() => { const p = G.player; G.keys.KeyW = true; const a = G.step(40, 0.033); const v1 = p.speed; G.keys.ShiftLeft = true; const b = G.step(40, 0.033); const v2 = p.speed; G.keys.KeyW = false; G.keys.ShiftLeft = false; G.step(10, 0.033); return [a.pos, b.pos, +v1.toFixed(2), +v2.toFixed(2), +p.stamina.toFixed(0)]; })()');
await J('jump with frog legs', '(() => { const p = G.player, y0 = p.pos.y; window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })); let top = 0; for (let k = 0; k < 40; k++) { G.step(1, 0.033); top = Math.max(top, p.pos.y - y0); } window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })); return { top: +top.toFixed(2), bodyH: +p.bodyH.toFixed(2), mode: p.mode, onGround: p.onGround }; })()');
await J('hare (L2 at E2) safe + trait', '(() => { const p = G.player; const a = G.spawn("hare", 1.2); a.stun = 99; G.step(2); const c = p.compat(a.sp); p.tryAbsorb(); G.step(60, 0.033); return [c, p.active, p.xp, p.level, p.mods.sense]; })()');
await J('risky fox (L3 at E2): chip', '(() => { const p = G.player; const a = G.spawn("fox", 1.6); a.stun = 99; G.step(3); return [p.compat(a.sp), document.getElementById("tChip").textContent, document.getElementById("tDist").textContent, document.getElementById("tTrait").textContent]; })()');
await J('reject wolf (L4 at E2)', '(() => { const p = G.player; G.fauna.clear(); const a = G.spawn("wolf", 2.0); a.stun = 99; G.step(3); const c = p.compat(a.sp), chip = document.getElementById("tChip").textContent; p.tryAbsorb(); const r = G.step(40, 0.033); return [c, chip, r.state, p.dead]; })()');
await J('death screen', '(() => { const r = G.step(70, 0.033); return [r.state, G.ui.open, document.getElementById("dT").textContent, document.getElementById("dS").textContent.slice(0, 120), document.getElementById("dStats").textContent]; })()');
await shot('x_death');
await J('restart', '(() => { G.hooks.restart(); const r = G.step(5, 0.033); const p = G.player; return [r.state, r.level, p.genome.length, Object.keys(p.active).length, +p.len.toFixed(2), p.hp, G.fauna.list.length]; })()');
// diving
await J('no dive without aquatic genes', '(() => { const p = G.player; G.tp(150, -130); G.step(10, 0.033); G.keys.KeyC = true; G.keys.KeyW = true; const b = G.step(60, 0.033); G.keys.KeyC = false; G.keys.KeyW = false; return [p.st.canDive, b.mode, b.pos, p.submerged]; })()');
await J('dive with frog genes', '(() => { const p = G.player; G.give("frog"); G.tp(150, -130); G.step(10, 0.033); G.keys.KeyC = true; G.keys.KeyW = true; const b = G.step(60, 0.033); G.keys.KeyC = false; G.keys.KeyW = false; return [p.st.canDive, b.mode, b.pos, p.submerged, document.getElementById("q3").className]; })()');
await ev('G.step(2, 0.033, true)'); await shot('x_dive');
// trait effects
await J('wolf legs speed', '(() => { const p = G.player; const r0 = p.st.run; G.give("wolf"); return [+r0.toFixed(2), +p.st.run.toFixed(2)]; })()');
await J('armor (turtle)', '(() => { const p = G.player; G.setLevel(5); const h0 = p.hp; p.damage(20, null); const d1 = h0 - p.hp; G.give("turtle"); p.hp = p.maxHp; const h1 = p.hp; p.damage(20, null); return [d1, +(h1 - p.hp).toFixed(1)]; })()');
await J('predator attacks (wolf vs E4)', '(() => { const p = G.player; G.setLevel(4); G.tp(40, 60); G.fauna.clear(); const a = G.spawn("wolf", 6); const h0 = p.hp; G.step(150, 0.033); return [a.state, Math.round(h0), Math.round(p.hp)]; })()');
await J('mane stops same-level predator', '(() => { const p = G.player; G.give("lion"); p.hp = p.maxHp; G.fauna.clear(); const a = G.spawn("wolf", 6); const h0 = p.hp; G.step(150, 0.033); return [p.mods.mane, a.state, Math.round(h0), Math.round(p.hp)]; })()');
// save / load
await J('save+load', '(() => { const p = G.player; const s = JSON.parse(JSON.stringify(p.save())); const before = [p.level, p.genome.slice(), JSON.stringify(p.active), +p.len.toFixed(2)]; p.reset({ x: 0, z: 0, h: 0 }); p.load(s); return [before, [p.level, p.genome, JSON.stringify(p.active), +p.len.toFixed(2)]]; })()');
await J('old save migrates', '(() => { const p = G.player; p.load({ level: 5, xp: 12, forms: ["symbiote", "frog", "hare", "eagle"], form: "eagle", hp: 50, x: 10, y: 0, z: 10, eaten: 9, time: 100 }); return [p.level, p.genome, JSON.stringify(p.active), p.st.canFly, p.st.canDive]; })()');
await page.keyboard.press('KeyM'); await ev('G.step(1, 0.033, true)'); await J('map', '[G.S.state, G.ui.open]'); await page.keyboard.press('KeyM');
await page.keyboard.press('Escape'); await J('pause', '[G.S.state, G.ui.open, document.getElementById("keys").textContent.includes("геном")]'); await page.keyboard.press('Escape');
await J('quality low', '(() => { G.hooks.setQuality("low"); const r = G.step(5, 0.033, true); return [G.cfg.quality, r.state, r.animals]; })()');
await J('final', 'G.step(10, 0.033, true)');
