// Census by region: which species the world itself settles around each place.
// Models of later species arrive in the background and a species appears only with its model, so all are loaded first.
await ev('G.hooks.start(true)'); await ev('G.loadAll()'); await ev('G.player.level = 6; G.step(2)');
const places = [['meadow pond', 150, -60], ['meadow', -1350, -750], ['jungle', 2100, 300], ['desert', -250, 2500], ['savanna', -2000, 650], ['snow', -300, -2400], ['snow coast', -2100, -3350], ['valley', 2700, 2150], ['warm sea', -4300, 2400], ['cold sea', 0, -4500], ['ancient sea', 3500, 3500]];
const all = new Set();
for (const [name, x, z] of places) {
  const r = await ev(`(() => { G.tp(${x}, ${z}); G.player.visible = false; const c = {}; for (let k = 0; k < 4; k++) { G.step(150, 0.05); for (const a of G.fauna.list) c[a.sp.id] = (c[a.sp.id] || 0) + 1; } const o = {}; for (const a of G.fauna.list) o[a.sp.id] = (o[a.sp.id] || 0) + 1; return [o, Object.keys(c)]; })()`);
  if (typeof r === 'string') { console.log(name, r); continue; }
  for (const id of r[1]) all.add(id);
  console.log(name.padEnd(12), JSON.stringify(r[0]));
}
console.log('species seen:', all.size, [...all].join(','));
const ids = await ev('G.fauna.land.concat(G.fauna.shore, G.fauna.fresh, G.fauna.sea).map((s) => s.id)');
console.log('never spawned:', [...new Set(ids)].filter((i) => !all.has(i)).join(',') || 'none');
