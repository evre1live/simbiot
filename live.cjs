const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|GL Driver/.test(m.text()))) logs.push(m.type() + ': ' + m.text().slice(0, 900)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + String(e.stack || e).slice(0, 900)));
  const t0 = Date.now(); await page.goto('http://localhost:8765/index.html');
  await page.waitForFunction('!document.getElementById("btnStart").disabled', null, { timeout: 180000 });
  console.log('load ms', Date.now() - t0); console.log('btn', await page.evaluate('document.getElementById("btnStart").textContent'), 'quality', await page.evaluate('document.getElementById("selQ").value'));
  await page.selectOption('#selQ', 'low');
  await page.waitForTimeout(1500);
  await page.click('#btnStart');
  await page.waitForTimeout(2500);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyQ'); await page.waitForTimeout(800);
  await page.keyboard.press('Tab'); await page.waitForTimeout(600);
  console.log('genome open', await page.evaluate('[!document.getElementById("codex").hidden, document.querySelectorAll("#slots .slot").length, document.querySelectorAll("#grid .card").length, document.getElementById("q2").textContent]'));
  await page.keyboard.press('Tab'); await page.waitForTimeout(500);
  await page.setViewportSize({ width: 800, height: 450 }); await page.waitForTimeout(1500);
  console.log('hud', await page.evaluate('[document.getElementById("hud").hidden, document.getElementById("fN").textContent, document.getElementById("hpV").textContent, document.getElementById("xpV").textContent, document.getElementById("region").textContent, JSON.parse(localStorage.getItem("symbiot.save.v1") || "null") && "saved"]'));
  await page.screenshot({ path: 'shots/live.jpg', type: 'jpeg', quality: 70, timeout: 120000 }).catch((e) => console.log('shot fail'));
  const seen = new Set(); for (const l of logs) { if (/404|agent-proxy|fonts\.g|ERR_/.test(l) || seen.has(l)) continue; seen.add(l); if (seen.size > 12) break; console.log(l); }
  await browser.close();
})();
