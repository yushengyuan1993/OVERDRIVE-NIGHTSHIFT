// 将本轮独立截图拼成联系表，便于人工复查画面（非产品测试）。输出到本阶段证据目录。
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const EV = path.join(ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two');

async function sheet(browser, outFile, title, items, cols, width) {
 const cards = items.map(it => {
  if (!fs.existsSync(it.file)) return '';
  const b64 = fs.readFileSync(it.file).toString('base64');
  return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${it.label}</figcaption></figure>`;
 }).join('');
 const html = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;background:#0b1526;color:#e8f6ff;font-family:system-ui,'PingFang SC',sans-serif}
  h1{font-size:20px;margin:16px 18px 8px} .grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px;padding:0 18px 18px}
  figure{margin:0;background:#14243d;border:1px solid #35506e;border-radius:8px;padding:6px}
  img{display:block;width:100%;height:auto;border-radius:4px;background:#000}
  figcaption{font-size:12px;text-align:center;padding-top:4px;color:#bfe4ff;word-break:break-all}
 </style><h1>${title}</h1><div class="grid">${cards}</div>`;
 const page = await browser.newPage({ viewport: { width, height: 900 } });
 await page.setContent(html, { waitUntil: 'load' });
 await page.waitForTimeout(200);
 await page.screenshot({ path: outFile, fullPage: true });
 await page.close();
 console.log('sheet', path.relative(ROOT, outFile), items.filter(i => fs.existsSync(i.file)).length, 'items');
}

(async () => {
 const browser = await chromium.launch({ channel: 'chrome', headless: true });
 const G = path.join(EV, 'gallery/shots'), R = path.join(EV, 'race/shots');
 try {
  const gItems = [];
  for (const code of ['A01', 'S02', 'D03', 'N04', 'X05', 'Z06', 'L07', 'V08']) for (const ang of ['front', 'side', 'rear', 'rear-nitro', 'top']) {
   gItems.push({ label: `${code} ${ang}`, file: path.join(G, `g-${code}-${ang}.png`) });
  }
  await sheet(browser, path.join(EV, 'gallery/contact-current-all8.png'), '当前八款车 375×667 车库多角度（front/side/rear/rear-nitro/top）', gItems, 5, 1500);
  const cmpFront = [], cmpRear = [];
  for (const code of ['A01', 'S02', 'D03', 'N04', 'X05', 'Z06']) {
   cmpFront.push({ label: `HEAD ${code} front`, file: path.join(EV, 'gallery/baseline-head', `head-${code}-front.png`) });
   cmpFront.push({ label: `当前 ${code} front`, file: path.join(G, `g-${code}-front.png`) });
   cmpRear.push({ label: `HEAD ${code} rear`, file: path.join(EV, 'gallery/baseline-head', `head-${code}-rear.png`) });
   cmpRear.push({ label: `当前 ${code} rear`, file: path.join(G, `g-${code}-rear.png`) });
  }
  await sheet(browser, path.join(EV, 'gallery/contact-old6-head-vs-current-front.png'), '旧六车前视：HEAD 基线（左） vs 当前（右）', cmpFront, 4, 1400);
  await sheet(browser, path.join(EV, 'gallery/contact-old6-head-vs-current-rear.png'), '旧六车后视：HEAD 基线（左） vs 当前（右）', cmpRear, 4, 1400);
  const lItems = [];
  for (const code of ['A01', 'S02', 'D03', 'N04', 'X05', 'Z06', 'L07', 'V08']) for (const v of ['l', 'pc']) {
   lItems.push({ label: `${v === 'l' ? '横屏 667×375' : 'PC 1280×800'} ${code}`, file: path.join(G, `${v}-${code}-front.png`) });
  }
  await sheet(browser, path.join(EV, 'gallery/contact-landscape-pc-front.png'), '横屏与 PC 八车正视', lItems, 4, 1500);
  const prize = ['L07-07', 'V08-08', 'L07-77', 'V08-99'].map(tag => ({ label: tag, file: path.join(R, `cup-prize-${tag}.png`) }));
  await sheet(browser, path.join(EV, 'race/contact-cup-prizes.png'), '杯赛冠军领奖（07/08/77/99）', prize, 2, 900);
  const raceItems = [];
  for (const f of fs.readdirSync(R).filter(f => f.endsWith('.png')).sort()) raceItems.push({ label: f, file: path.join(R, f) });
  await sheet(browser, path.join(EV, 'race/contact-race-shots.png'), '比赛/地图/自然驾驶/领奖截图汇总', raceItems, 4, 1500);
 } finally { await browser.close(); }
 process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
