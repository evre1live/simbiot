import { build } from 'esbuild';
import fs from 'node:fs';
const dev = process.argv.includes('--dev');
fs.mkdirSync('dist', { recursive: true });
const entries = dev ? { dev: 'src/dev.js' } : { game: 'src/main.js' };
for (const [name, entry] of Object.entries(entries)) {
  await build({ entryPoints: [entry], bundle: true, format: 'iife', outfile: `dist/${name}.js`, minify: !dev && !process.argv.includes('--nomin'), target: 'es2020', logLevel: 'warning' });
}
if (dev) fs.writeFileSync('dist/dev.html', '<!DOCTYPE html><html><body style="margin:0;background:#000"><canvas id="c"></canvas><script>var q=new URLSearchParams(location.search),c=document.getElementById("c");c.width=+(q.get("w")||960);c.height=+(q.get("h")||540);</script><script src="dev.js"></script></body></html>');
else if (fs.existsSync('src/index.html')) { fs.copyFileSync('src/index.html', 'dist/index.html'); fs.mkdirSync('dist/models', { recursive: true }); for (const f of fs.readdirSync('dist/models')) fs.unlinkSync('dist/models/' + f); for (const f of fs.readdirSync('assets/models')) if (f.endsWith('.glb')) { const side = 'assets/models/' + f.replace(/\.glb$/, '.rig.json'); fs.writeFileSync('dist/models/' + f.replace(/\.glb$/, '.json'), JSON.stringify({ glb: fs.readFileSync('assets/models/' + f).toString('base64'), ...(fs.existsSync(side) ? { rig: JSON.parse(fs.readFileSync(side, 'utf8')) } : {}) })); } }
if (!dev && fs.existsSync('assets/parts.glb')) fs.writeFileSync('dist/models/parts.json', JSON.stringify({ glb: fs.readFileSync('assets/parts.glb').toString('base64'), parts: JSON.parse(fs.readFileSync('assets/parts.meta.json', 'utf8')) }));
console.log('built', Object.keys(entries).join(','), dev ? '' : (fs.statSync('dist/game.js').size / 1024 | 0) + ' KB');
