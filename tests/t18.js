// The Tripo symbiote in the game: body at several levels, traits, flight, swimming, absorbing.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
const J = async (label, code) => console.log(label, JSON.stringify(await ev(code)));
await ev('G.loadAll()');
await J('body', '[G.player.tripoBody, G.player.creature.constructor.name, +G.player.len.toFixed(2), +G.player.h.toFixed(2), +G.player.bodyH.toFixed(2), +G.player.camDist.toFixed(2)]');
const view = async (name, code, opt = {}) => { await J(name, `(() => { const p = G.player; ${code}; G.atmos.tod = 9.6; p.camYaw = ${opt.yaw != null ? opt.yaw : 2.2}; p.camPitch = ${opt.pitch != null ? opt.pitch : 0.12}; p.zoom = ${opt.zoom || 0.7}; p.morphT = 0; G.fauna.clear(); G.step(${opt.steps || 8}, 0.033); p.morphT = 0; document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return [p.level, +p.len.toFixed(2), Object.values(p.active), p.mode, p.creature.constructor.name, p.creature.wings.length, p.creature.fins.length]; })()`); await shot(name); };
await view('y_l1', "G.tp(-250, 2500); p.yaw = 0.5");
await view('y_l4', "G.setLevel(4); G.give('wolf'); G.give('hare'); G.give('fox'); G.give('jaguar')");
await view('y_l8', "G.setLevel(8); G.give('eagle'); G.give('croc'); G.give('camel'); G.give('deer')");
await view('y_walk', "p.keysTest = 1; G.keys.KeyW = true", { steps: 40 });
await J('stop', "(() => { G.keys.KeyW = false; return 1; })()");
// a jump and a take-off need real key events: the game reads the press itself, not only the held key
await view('y_fly', "const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space' })); G.keys.Space = true; key('keydown'); G.step(6, 0.033); key('keyup'); key('keydown'); G.keys.KeyW = true", { steps: 50, zoom: 0.9 });
await J('fly state', "(() => { const p = G.player; window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); G.keys.Space = false; G.keys.KeyW = false; return [p.mode, +(p.pos.y - 17).toFixed(1), p.st.canFly, +p.creature.fly.toFixed(2)]; })()");
await view('y_l12', "p.mode = 'ground'; G.tp(-250, 2500); G.setLevel(12); G.give('trex'); G.give('trike'); G.give('brachio'); G.give('mosa'); G.give('ptera'); G.give('mammoth'); G.give('raptor'); G.give('plesio')", { zoom: 0.8 });
await J('absorb with the new body', `(() => { const p = G.player; G.setLevel(3); p.active = {}; p.genome = []; p.rebuild(); G.fauna.clear(); const a = G.spawn('lizard', 1.2); a.stun = 99; G.step(3, 0.033); const ok = p.tryAbsorb(); G.step(80, 0.033); return { ok, genome: p.genome, active: p.active, xp: p.xp, body: p.creature.constructor.name }; })()`);
await J('save / load', `(() => { const p = G.player; G.give('macaw'); const s = p.save(); p.active = {}; p.genome = []; p.rebuild(); p.load(s); return [p.genome, p.active, p.creature.wings.length]; })()`);
await J('final', 'G.step(3, 0.033, true)');
