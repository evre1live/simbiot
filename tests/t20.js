// The opening picture: the symbiote in the meadow right after the start.
await ev('G.hooks.start(true)'); await ev('G.step(30, 0.033)');
await ev('(() => { G.S.hintT = 0; G.ui.bannerT = 0; document.getElementById("banner").classList.remove("on"); const p = G.player; p.camYaw = p.yaw + 2.4; p.camPitch = 0.16; p.zoom = 0.6; p.camInit = false; G.step(4, 0.033); G.step(2, 0.033, true); })()');
await shot('start1');
console.log(JSON.stringify(await ev('[G.player.creature.constructor.name, G.player.len.toFixed(2), Object.keys(G.tripo).length]')));
