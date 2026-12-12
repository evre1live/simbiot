// Drives the real game page in test mode. Usage: node play.cjs '<script.js>'
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const script = fs.readFileSync(process.argv[2], 'utf8'), q = process.argv[3] || 'medium';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1120, height: 630 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver/.test(m.text()))) logs.push(m.type() + ': ' + m.text().slice(0, 1600)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + String(e.stack || e).slice(0, 1600)));
  await page.goto('http://localhost:8765/index.html?test=1&q=' + q);
  try { await page.waitForFunction('window.__ready', null, { timeout: 180000 }); } catch (e) { logs.push('TIMEOUT waiting ready: ' + await page.evaluate('document.getElementById("loadtxt").textContent')); }
  const shot = async (name) => page.screenshot({ path: 'shots/' + name + '.jpg', type: 'jpeg', quality: 78 });
  const ev = (code) => page.evaluate(code).catch((e) => 'EVALERR ' + String(e).slice(0, 600));
  try { await eval('(async () => {' + script + '})()'); } catch (e) { console.log('SCRIPT ERR', String(e.stack || e).slice(0, 800)); }
  const seen = new Set(); for (const l of logs) { if (/404|agent-proxy|fonts\.g/.test(l) || seen.has(l)) continue; seen.add(l); if (seen.size > 14) break; console.log(l); }
  await browser.close();
})();
