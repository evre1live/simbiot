// Smoke: the title screen, then the first frames of play (two pictures).
console.log('title', JSON.stringify(await ev('G.step(3, 0.033)')));
await shot('p_title');
await ev('G.hooks.start(true)');
console.log('play', JSON.stringify(await ev('G.step(20, 0.033)')));
await shot('p_play');
