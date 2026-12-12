// Usage: node gal.cjs <outfile> '<js expression returning value>' [width height]
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const out = process.argv[2], expr = process.argv[3], w = +(process.argv[4] || 1600), h = +(process.argv[5] || 900);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall/.test(m.text()))) logs.push(m.type() + ': ' + m.text().slice(0, 1800)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + String(e.stack || e).slice(0, 1800)));
  await page.goto('http://localhost:8765/dev.html?w=' + w + '&h=' + h);
  try { await page.waitForFunction('window.__ready || window.__err', null, { timeout: 120000 }); } catch (e) { logs.push('TIMEOUT'); }
  const err = await page.evaluate('window.__err'); if (err) console.log('ERR', err);
  const r = await page.evaluate(expr).catch((e) => 'EVALERR ' + String(e));
  console.log(typeof r === 'string' ? r : JSON.stringify(r));
  await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
  for (const l of logs.filter((l) => !/404|agent-proxy/.test(l)).slice(0, 12)) console.log(l);
  await browser.close();
})();
