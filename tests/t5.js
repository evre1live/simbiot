// Pictures of four places with a grown symbiote: savanna, the lost valley, snow at night, the ancient sea.
await ev('G.hooks.start(true)'); await ev('G.step(3)');
await ev('G.loadAll()'); // models of later species arrive in the background; wait for all of them
await ev('document.getElementById("hints").hidden = true; G.S.hintT = 0; G.ui.bannerT = 0.01');
console.log('savanna', JSON.stringify(await ev('(() => { G.tp(-2000, 650); G.give("lion"); G.player.level = 9; G.atmos.tod = 16.2; G.player.camYaw = 0.6; G.step(4); G.spawn("elephant", 16).stun = 99; G.spawn("rhino", 9).stun = 99; return G.step(30, 0.033); })()')));
await ev('G.step(1, 0.033, true)'); await shot('w_sav');
console.log('valley', JSON.stringify(await ev('(() => { G.tp(2500, 1750); G.give("raptor"); G.atmos.tod = 11; G.player.camYaw = 2.2; G.step(4); G.spawn("trex", 22).stun = 99; G.spawn("trike", 14).stun = 99; return G.step(30, 0.033); })()')));
await ev('G.step(1, 0.033, true)'); await shot('w_val');
console.log('snow night', JSON.stringify(await ev('(() => { G.tp(-300, -2250); G.give("wolf"); G.atmos.tod = 22.5; G.player.camYaw = 1.0; G.step(4); G.spawn("mammoth", 15).stun = 99; return G.step(30, 0.033); })()')));
await ev('G.step(1, 0.033, true)'); await shot('w_snow');
console.log('sea', JSON.stringify(await ev('(() => { G.tp(3700, 3600, -6); G.give("shark"); G.atmos.tod = 13; G.player.camYaw = 0.3; G.player.pos.y = -8; G.step(4); G.spawn("mosa", 24); G.spawn("plesio", 14); return G.step(30, 0.033); })()')));
await ev('G.step(1, 0.033, true)'); await shot('w_sea');
