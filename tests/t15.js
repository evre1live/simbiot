// The four animals with baked clips (hare, fox, wolf, deer): standing, then moving; which clips play.
await ev('G.hooks.start(true)'); await ev('G.step(5)');
await ev('G.loadAll()'); // models of later species arrive in the background; wait for all of them
const J = async (label, code) => console.log(label, JSON.stringify(await ev(code)));
await J('scene', `(() => { const p = G.player; G.setLevel(3); G.atmos.tod = 9.6; G.tp(-250, 2500); p.yaw = 0.5; p.camYaw = 0; p.camPitch = 0.12; p.zoom = 0.75; p.morphT = 0; G.fauna.clear();
  const ids = ['hare', 'fox', 'wolf', 'deer'], xs = [-1.6, -0.5, 1.2, 3.6], zs = [3.2, 4.2, 5.2, 7.5], out = []; ids.forEach((id, i) => { const a = G.fauna.add(G.BY[id], p.pos.x + xs[i], p.pos.z + zs[i], 0); a.stun = 99; a.yaw = -1.25; a.sc = 1; a.mesh.scale.setScalar(1); out.push(id); });
  G.step(6, 0.033); document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return out; })()`);
await shot('p_tripo1');
await J('moving', `(() => { for (const a of G.fauna.list) { a.stun = 0; a.state = 'wander'; a.tgt.set(a.pos.x - 60, 0, a.pos.z + 8); a.timer = 30; a.home.copy(a.tgt); } G.player.visible = false; G.step(34, 0.033); const out = G.fauna.list.slice(0, 4).map((a) => [a.sp.id, a.state, +a.speed.toFixed(1), Object.entries(a.c.w || {}).filter((e) => e[1] > 0.05).map((e) => e[0] + ':' + e[1].toFixed(2)).join(',')]); document.getElementById('hud').hidden = true; G.step(2, 0.033, true); return out; })()`);
await shot('p_tripo2');
