// Pictures of animals standing in their own regions: meadow, savanna, snow, valley, jungle.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
await ev('G.loadAll()'); // models of later species arrive in the background; wait for all of them
const view = async (name, x, z, tod, ids, lvl, pitch) => {
  console.log(name, JSON.stringify(await ev(`(() => { const p = G.player; G.setLevel(${lvl}); G.atmos.tod = ${tod}; G.tp(${x}, ${z}); p.yaw = 0; p.camYaw = 0; p.camPitch = ${pitch || 0.32}; p.zoom = 1.5; p.morphT = 0; G.S.hintT = 0; document.getElementById('hints').hidden = true; G.fauna.clear(); G.ui.bannerT = 0; document.getElementById('banner').classList.remove('on'); const out = []; const ids = ${JSON.stringify(ids)}; ids.forEach((id, i) => { const sp = G.BY[id], d = 3 + p.len * 1.5 + sp.level * 0.9 + i * 0, a = G.fauna.add(sp, p.pos.x + (i - (ids.length - 1) / 2) * (2.2 + sp.level * 1.3), p.pos.z + d, 0); a.stun = 99; a.yaw = -1.1; out.push(id); }); G.step(6, 0.033); G.step(2, 0.033, true); return out; })()`)));
  await shot(name);
};
await view('w1_meadow', 40, 60, 10.5, ['hare', 'fox', 'wolf', 'deer'], 3);
await view('w2_savanna', -2000, 650, 16.5, ['lion', 'rhino', 'elephant'], 6);
await view('w3_snow', -300, -2400, 12, ['lemming', 'penguin', 'polarbear', 'mammoth'], 6);
await view('w4_valley', 2700, 2150, 9.5, ['raptor', 'trike', 'trex'], 8);
await view('w5_jungle', 2100, 300, 13, ['macaw', 'jaguar', 'croc', 'turtle'], 4);
