// All 30 Tripo animals in the world: load, line them up in the desert / in the sea / in the air, let them move, take pictures.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
const J = async (label, code) => console.log(label, JSON.stringify(await ev(code)));
await ev('G.loadAll()');
await J('loaded', 'Object.keys(G.tripo).filter((id) => G.BY[id]).length + " of 30 animals" + (G.tripo.symbiote ? ", and the symbiote" : "")');
const line = async (name, ids, dist, gap, lvl, opt = {}) => {
  await J(name, `(() => { const p = G.player; G.setLevel(${lvl}); G.atmos.tod = 9.6; G.tp(${(opt.tp || [-250, 2500])[0]}, ${(opt.tp || [-250, 2500])[1]}); p.yaw = 0.5; p.camYaw = 0; p.camPitch = ${opt.pitch != null ? opt.pitch : 0.12}; p.zoom = ${opt.zoom || 0.8}; p.morphT = 0; G.fauna.clear(); G.fauna.paused = true;
    const ids = ${JSON.stringify(ids)}, out = []; ids.forEach((id, i) => { const a = G.fauna.add(G.BY[id], p.pos.x + (i - (ids.length - 1) / 2) * ${gap} + ${opt.dx || 0}, p.pos.z + ${dist} + (i % 2) * ${gap * 0.3}, 0); a.stun = 99; a.yaw = -1.25; a.sc = 1; a.mesh.scale.setScalar(1); out.push([id, a.c.constructor.name, +a.len.toFixed(2), +a.h.toFixed(2)]); });
    G.step(6, 0.033); document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return out; })()`);
  await shot(name);
  await J(name + ' moving', `(() => { const out = []; const L = G.fauna.list.slice(0, ${ids.length}); for (const a of L) { a.stun = 0; a.state = 'wander'; a.tgt.set(a.pos.x - 60, 0, a.pos.z + 8); a.timer = 30; a.home.copy(a.tgt); } G.player.visible = false; G.step(${opt.steps || 30}, 0.033); for (const a of L) out.push([a.sp.id, a.state, a.mode, +a.speed.toFixed(1)]); document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return out; })()`);
  await shot(name + 'm');
};
await line('w_small', ['frog', 'lizard', 'lemming', 'hare', 'fox', 'penguin'], 1.9, 0.75, 1, { zoom: 0.55 });
await line('w_mid', ['wolf', 'raptor', 'deer', 'jaguar', 'turtle', 'croc', 'lion'], 8, 2.6, 6, { zoom: 0.9 });
await line('w_big', ['camel', 'polarbear', 'rhino', 'elephant', 'mammoth'], 15, 5.5, 9, { zoom: 1.0 });
await line('w_dino', ['trike', 'trex', 'brachio'], 34, 13, 12, { zoom: 1.2, pitch: 0.05 });
await J('final', 'G.step(3, 0.033, true)');
