// Smoke for the minified build: title, start, absorbing one frog.
console.log('min title', JSON.stringify(await ev('G.step(2, 0.033, true)')));
await ev('G.hooks.start(true)');
console.log('min play', JSON.stringify(await ev('(() => { const a = G.spawn("frog", 1.0); a.stun = 99; G.step(2); G.player.tryAbsorb(); return G.step(45, 0.033, false); })()')));
