// Pictures of the Tripo symbiote in flight, under water and when hurt.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
const J = async (label, code) => console.log(label, JSON.stringify(await ev(code)));
await ev('G.loadAll()');
const view = async (name, code, opt = {}) => { await J(name, `(() => { const p = G.player; ${code}; G.atmos.tod = 9.6; p.camPitch = ${opt.pitch != null ? opt.pitch : 0.12}; p.zoom = ${opt.zoom || 0.7}; p.morphT = 0; G.fauna.clear(); G.step(${opt.steps || 8}, 0.033); p.camYaw = p.yaw + ${opt.yaw != null ? opt.yaw : 1.9}; p.camInit = false; G.step(2, 0.033); p.morphT = 0; document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return [p.level, +p.len.toFixed(2), Object.values(p.active), p.mode, +(p.pos.y).toFixed(1), +p.speed.toFixed(1)]; })()`); await shot(name); };
await view('z_fly', "G.tp(-250, 2500); G.setLevel(6); G.give('eagle'); G.give('wolf'); G.give('lion'); p.yaw = 0.5; p.mode = 'fly'; p.onGround = false; p.pos.y += 9; G.keys.KeyW = true", { steps: 45, zoom: 0.8, pitch: 0.05 });
await view('z_fly2', "G.give('macaw'); G.give('fox')", { steps: 20, zoom: 0.8, pitch: 0.05, yaw: 2.6 });
await J('land', "(() => { const p = G.player; G.keys.KeyW = false; G.keys.KeyC = true; G.step(90, 0.033); G.keys.KeyC = false; G.step(20, 0.033); return [p.mode, p.onGround]; })()");
await view('z_swim', "G.setLevel(7); p.active = {}; G.give('plesio'); G.give('shark'); G.give('dolphin'); G.give('polarbear'); G.tp(-4200, 1900, -6); p.mode = 'swim'; p.yaw = 0.5; G.keys.KeyW = true", { steps: 40, zoom: 0.8, pitch: 0.1 });
await J('swim state', "(() => { const p = G.player; G.keys.KeyW = false; return [p.mode, p.submerged, +p.pos.y.toFixed(1), p.st.canDive]; })()");
await view('z_hurt', "G.tp(-250, 2500); p.mode = 'ground'; G.setLevel(5); p.active = {}; G.give('rhino'); G.give('turtle'); G.give('lizard'); G.give('frog'); p.damage(10, null); ", { steps: 2, zoom: 0.6 });
await J('final', 'G.step(3, 0.033, true)');
