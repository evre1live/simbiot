// Usage: node shot.cjs <page> <outPrefix> '<json array of [x,z,alt,yaw,pitch,tod]>'
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const page_ = process.argv[2] || 'dev.html', out = process.argv[3] || 'shots/s', views = JSON.parse(process.argv[4] || '[[0,0,3,0,-0.1,10]]');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + String(e.stack || e).slice(0, 1500)));
  await page.goto('http://localhost:8765/' + page_);
  try { await page.waitForFunction('window.__ready || window.__err', null, { timeout: 120000 }); } catch (e) { logs.push('TIMEOUT waiting ready'); }
  console.log('info', JSON.stringify(await page.evaluate('window.__info || window.__err')));
  let i = 0;
  for (const v of views) {
    const r = await page.evaluate((a) => window.__shot(...a), v).catch((e) => ({ err: String(e) }));
    console.log('view', i, JSON.stringify(r));
    await page.screenshot({ path: `${out}${i}.jpg`, type: 'jpeg', quality: 80 });
    i++;
  }
  for (const l of logs.slice(0, 30)) console.log(l);
  await browser.close();
})();
