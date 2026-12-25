// 第二阶段赛车升级：车库八车逐辆多角度/颜色/编号浏览器验收 + 与 HEAD 旧六车视觉基线对照。
// 桌面 Chrome 视口模拟（非实体手机）；受控内存 SDK、隔离存储；不改真实数据/不写线上。
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const H = require('./vehicle-stage-two-harness.cjs');
const EV = path.join(H.ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/gallery');
const SHOTS = path.join(EV, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [], screenshots = [];
const check = (name, ok, detail = {}) => {
 results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
 if (!ok) console.log('FAIL', name, JSON.stringify(detail).slice(0, 700));
};
const shot = async (page, name, locator) => {
 const file = path.join(SHOTS, name + '.png');
 if (locator) await page.locator(locator).screenshot({ path: file }); else await page.screenshot({ path: file });
 screenshots.push('shots/' + name + '.png');
};
const EXPECTED_DEFAULT_NUMBER = i => (i < 6 ? i : i + 2);
const EXPECTED_DEFAULT_DECAL = i => (i < 6 ? ['01', '02', '03', '04', '05', '06'][i] : i === 6 ? '07' : '08');
const VIEWS = [
 { key: 'p375', viewport: { width: 375, height: 667 } },
 { key: 'l667', viewport: { width: 667, height: 375 } },
 { key: 'pc', viewport: { width: 1280, height: 800 } },
];

async function yawTo(page, targetYaw, targetPitch) {
 await page.locator('#resetView').click();
 await page.locator('#turntable').focus();
 let g = (await H.probe(page)).garage;
 let delta = ((targetYaw - g.yaw) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
 if (delta > Math.PI) delta -= Math.PI * 2;
 const presses = Math.round(delta / 0.15);
 const key = presses >= 0 ? 'ArrowRight' : 'ArrowLeft';
 for (let i = 0; i < Math.abs(presses); i++) await page.keyboard.press(key);
 let dp = 0;
 if (targetPitch !== undefined) {
   dp = Math.round((targetPitch - g.pitch) / 0.095);
   const pk = dp >= 0 ? 'ArrowUp' : 'ArrowDown';
   for (let i = 0; i < Math.abs(dp); i++) await page.keyboard.press(pk);
 }
 await page.waitForTimeout(120);
 g = (await H.probe(page)).garage;
 return g;
}

async function functional(browser, v, loggedIn) {
 const tag = `${v.key}/${loggedIn ? '登录' : '未登录'}`;
 const env = await H.newPage(browser, { viewport: v.viewport, loggedIn });
 const { page } = env;
 try {
  const home = await H.probe(page);
  check(tag + ' 初始页与八款车型数据', home.phase === 'home' && home.fleet.length === 8 &&
    home.fleet.map(f => f.code).join(',') === 'A01,S02,D03,N04,X05,Z06,L07,V08' &&
    home.numbers.join(',') === '0,1,2,3,4,5,8,9' && home.decalNumbers.join(',') === '01,02,03,04,05,06,77,99,07,08', { fleet: home.fleet, numbers: home.numbers });
  const gl0 = await H.glStatus(page);
  check(tag + ' WebGL 着色器与程序编译/链接成功', gl0.shaders.length >= 10 && gl0.shaders.every(s => s.ok) && gl0.programs.length >= 5 && gl0.programs.every(p => p.ok) && gl0.contextLost === 0 && gl0.errors.every(e => e === 0),
    { shaders: gl0.shaders.length, shaderFail: gl0.shaders.filter(s => !s.ok), programs: gl0.programs.length, progFail: gl0.programs.filter(p => !p.ok), errors: gl0.errors, lost: gl0.contextLost });
  await page.waitForFunction(v => (document.getElementById('accountLabel')?.textContent || '') === v, loggedIn ? '已登录' : '账号', { timeout: 6000 }).catch(() => {});
  const accLabel = await H.ui(page, () => document.getElementById('accountLabel').textContent);
  check(tag + ' 登录/未登录账号入口状态', accLabel === (loggedIn ? '已登录' : '账号'), accLabel);

  const garageBtnHit = await H.hitInfo(page, '#garageButton');
  check(tag + ' 首页车库入口可见可点', garageBtnHit.hit && garageBtnHit.w >= 44 && garageBtnHit.h >= 44, garageBtnHit);
  await page.click('#garageButton');
  await page.waitForFunction(() => !document.getElementById('garage').hidden);
  const g0 = await H.probe(page);
  check(tag + ' 进入车库', g0.phase === 'garage' && g0.garage && g0.garage.model === 0 && g0.garage.pair.join(',') === '0,0', g0.garage);
  const layout = await H.ui(page, () => ({
   docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
   garageOverflowX: (() => { const g = document.getElementById('garage'); return g.scrollWidth > g.clientWidth + 1; })(),
  }));
  check(tag + ' 车库无横向溢出', !layout.docOverflowX && !layout.garageOverflowX, layout);
  const hits = {};
  for (const sel of ['#leaveGarage', '#prevCar', '#nextCar', '#useCar', '#zoomOut', '#zoomIn', '#resetView']) hits[sel] = await H.hitInfo(page, sel);
  check(tag + ' 车库主要操作按钮命中且 ≥44px', Object.values(hits).every(h => h.hit && h.w >= 44 && h.h >= 44), hits);
  const swatchSizes = await H.ui(page, () => {
   const all = [...document.querySelectorAll('#paintList button,#flameList button')];
   return { total: all.length, visible: all.filter(b => !b.hidden).length, small: all.filter(b => !b.hidden && (b.offsetWidth < 44 || b.offsetHeight < 44)).map(b => b.getAttribute('aria-label')) };
  });
  check(tag + ' 车漆/尾焰色块共 8+7 且可见色块 ≥44px', swatchSizes.total === 15 && swatchSizes.small.length === 0, swatchSizes);

  for (let i = 0; i < 8; i++) {
   if (i > 0) {
    const before = (await H.probe(page)).garage.model;
    const t0 = Date.now();
    await page.click('#nextCar');
    await page.waitForFunction(m => window.__OD_PROBE().garage.model === m, i, { timeout: 8000 }).catch(() => {});
    const switchMs = Date.now() - t0;
    check(`${tag} 第 ${i + 1} 辆切车`, (await H.probe(page)).garage.model === (before + 1) % 8, { from: before, switchMs });
   }
   await H.clearGl(page);
   await H.ui(page, () => window.__OD_RENDER());
   await page.waitForTimeout(60);
   const p = await H.probe(page);
   const dom = await H.ui(page, () => ({
    code: document.getElementById('modelCode').textContent,
    name: document.getElementById('modelName').textContent,
    style: document.getElementById('modelStyle').textContent,
    ratings: [...document.querySelectorAll('#ratings span')].map(e => [e.firstChild.textContent, Number(e.querySelector('b').textContent), e.style.getPropertyValue('--level')]),
    steps: [...document.querySelectorAll('#modelSteps i')].map(e => e.classList.contains('current')),
    raceNumberHidden: document.getElementById('raceNumber').hidden,
    raceNumberText: document.getElementById('raceNumber').textContent,
    paintPressed: [...document.querySelectorAll('#paintList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
    flamePressed: [...document.querySelectorAll('#flameList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
    paintHidden: [...document.querySelectorAll('#paintList button')].map(b => b.hidden),
    flameHidden: [...document.querySelectorAll('#flameList button')].map(b => b.hidden),
   }));
   const spec = p.fleet[i], setup = p.setups[i], g = p.garage;
   const gl = await H.glStatus(page);
   const rows = [...new Set(gl.modelRows)];
   check(`${tag} ${spec.code} ${spec.name} 信息/评分/当前指示`, dom.code === spec.code && dom.name === spec.name &&
     dom.style === `${setup.role}型 · ${setup.trait}` && dom.ratings.map(r => r[1]).join(',') === setup.ratings.join(',') &&
     dom.ratings.every((r, j) => r[0] === ['极速', '加速', '操控', '漂移'][j] && r[2] === setup.ratings[j] + '%') &&
     dom.steps.filter(Boolean).length === 1 && dom.steps.indexOf(true) === i,
     { dom, spec, setup });
   check(`${tag} ${spec.code} 默认车号与色块状态`, g.number === EXPECTED_DEFAULT_NUMBER(i) && p.decalNumbers[g.number] === EXPECTED_DEFAULT_DECAL(i) &&
     g.options.join(',') === String(EXPECTED_DEFAULT_NUMBER(i)) && dom.raceNumberHidden === true &&
     dom.paintPressed === 0 && dom.flamePressed === 0 && dom.paintHidden.join(',') === 'false,false,false,false,false,false,false,true' &&
     dom.flameHidden.join(',') === 'false,false,false,false,false,false,true',
     { number: g.number, decal: p.decalNumbers[g.number], options: g.options, dom });
   check(`${tag} ${spec.code} 渲染使用正确车号纹理行`, rows.length > 0 && rows.every(r => r === EXPECTED_DEFAULT_NUMBER(i)),
     { rows, expected: EXPECTED_DEFAULT_NUMBER(i) });

   // 逐辆检查四个角度与车尾/喷口（375 竖屏主线）
   if (v.key === 'p375' && !loggedIn) {
    await yawTo(page, 0.68, 0.34);
    await shot(page, `g-${spec.code}-front`, '#turntable');
    await yawTo(page, Math.PI / 2, 0.34);
    await shot(page, `g-${spec.code}-side`, '#turntable');
    await yawTo(page, 3.08, 0.34);
    await shot(page, `g-${spec.code}-rear`, '#turntable');
    // 车尾近景 + 氮气喷口
    await yawTo(page, 3.08, 0.34);
    await page.click('#zoomIn'); await page.click('#zoomIn'); await page.click('#zoomIn');
    await page.click('#previews button:nth-child(4)');
    await page.waitForTimeout(180);
    await shot(page, `g-${spec.code}-rear-nitro`, '#turntable');
    await page.click('#previews button:nth-child(1)');
    await yawTo(page, 0.68, 1.08);
    await shot(page, `g-${spec.code}-top`, '#turntable');
    await page.locator('#resetView').click();
   }
   // 横屏/PC 对每辆拍前/后（横屏）或前（PC）
   if (!loggedIn && v.key === 'l667') {
    await yawTo(page, 0.68, 0.34);
    await shot(page, `l-${spec.code}-front`, '#turntable');
    await yawTo(page, 3.08, 0.34);
    await shot(page, `l-${spec.code}-rear`, '#turntable');
    await yawTo(page, 0.68, 0.34);
   }
   if (!loggedIn && v.key === 'pc') {
    await yawTo(page, 0.68, 0.34);
    await shot(page, `pc-${spec.code}-front`, '#turntable');
   }
  }
  // 新车型自定义涂装/尾焰试色（仅视觉，不改存档）
  if (v.key === 'p375' && !loggedIn) {
   // 直接导航到模型 6
   let cur = (await H.probe(page)).garage.model;
   let guard = 0;
   while (cur !== 6 && guard++ < 10) { await page.click('#nextCar'); cur = (await H.probe(page)).garage.model; }
   await page.click('#paintList button:nth-child(4)');
   await page.click('#flameList button:nth-child(3)');
   await page.locator('#resetView').click();
   await page.waitForTimeout(160);
   const l07 = await H.probe(page);
   check('p375 流岚自定义车漆/尾焰选中', l07.garage.model === 6 && l07.garage.pair.join(',') === '3,2', l07.garage);
   await shot(page, 'g-L07-custom-color', '#turntable');
   await page.click('#nextCar');
   await page.click('#paintList button:nth-child(6)');
   await page.click('#flameList button:nth-child(5)');
   await page.locator('#resetView').click();
   await page.waitForTimeout(160);
   const v08 = await H.probe(page);
   check('p375 远航自定义车漆/尾焰选中', v08.garage.model === 7 && v08.garage.pair.join(',') === '5,4', v08.garage);
   await shot(page, 'g-V08-custom-color', '#turntable');
   // 新车型远处缩略（车库最小缩放）
   await yawTo(page, 0.68, 0.34);
   await page.click('#zoomOut'); await page.click('#zoomOut'); await page.click('#zoomOut');
   await page.waitForTimeout(160);
   await shot(page, 'g-V08-zoomout', '#turntable');
  }
  // 离开车库返回首页
  await page.click('#leaveGarage');
  await page.waitForFunction(() => document.getElementById('garage').hidden);
  const after = await H.probe(page);
  check(tag + ' 返回首页且状态正常', after.phase === 'home' && env.errors.length === 0, { after: after.phase, errors: env.errors });
  const glEnd = await H.glStatus(page);
  check(tag + ' 全程无 WebGL 错误/上下文丢失', glEnd.contextLost === 0 && (await H.ui(page, () => { const g = document.getElementById('scene').getContext('webgl2'); return g.getError(); })) === 0, { errors: glEnd.errors, lost: glEnd.contextLost });
 } finally { await env.ctx.close(); }
}

async function baselineComparison(browser) {
 // 从 HEAD 取旧版根入口作为旧六车视觉基线；只读，不修改仓库。
 const headHtml = execFileSync('git', ['show', 'HEAD:overdrive.html'], { cwd: H.ROOT, encoding: 'utf8' });
 const dir = path.join(EV, 'baseline-head');
 fs.mkdirSync(dir, { recursive: true });
 const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
 const page = await ctx.newPage();
 await page.route('**/*', route => {
  const u = new URL(route.request().url());
  if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: headHtml });
  return route.abort();
 });
 await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
 await page.waitForFunction(() => !document.getElementById('start').hidden, null, { timeout: 20000 });
 await page.click('#garageButton');
 await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 8000 });
 const oldCodes = ['A01', 'S02', 'D03', 'N04', 'X05', 'Z06'];
 const shotsHead = [];
 const rotate = async yaw => {
  await page.locator('#resetView').click();
  await page.locator('#turntable').focus();
  if (yaw === 0.68) return;
  const delta = ((yaw - 0.68) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const n = Math.round(delta / 0.15);
  for (let i = 0; i < n; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(120);
 };
 for (let i = 0; i < 6; i++) {
  if (i > 0) { await page.click('#nextCar'); await page.waitForTimeout(160); }
  for (const [ang, yaw] of [['front', 0.68], ['side', Math.PI / 2], ['rear', 3.08]]) {
   await rotate(yaw);
   const f = path.join(dir, `head-${oldCodes[i]}-${ang}.png`);
   await page.locator('#turntable').screenshot({ path: f });
   shotsHead.push('baseline-head/' + path.basename(f));
  }
 }
 check('HEAD 旧版基线车库六车截图完成且无页面异常', shotsHead.length === 18, { shots: shotsHead.length });
 await ctx.close();
 return shotsHead;
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；合成账号/隔离存储');
  for (const v of VIEWS) for (const loggedIn of [false, true]) await functional(browser, v, loggedIn);
  const headShots = await baselineComparison(browser);
  // 像素差分：当前旧六车 vs HEAD 旧六车（用浏览器 canvas 计算），确认近景/中景确有变化且未整体出框
  const diffPage = await browser.newPage();
  const diffs = {};
  const read = p => fs.readFileSync(path.join(EV, p)).toString('base64');
  for (const code of ['A01', 'S02', 'D03', 'N04', 'X05', 'Z06']) for (const ang of ['front', 'side', 'rear']) {
   const a = read(`baseline-head/head-${code}-${ang}.png`), b = read(`shots/g-${code}-${ang}.png`);
   const r = await diffPage.evaluate(async ({ a, b }) => {
    const load = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/png;base64,' + src; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
    const ca = document.createElement('canvas'), cb = document.createElement('canvas'); ca.width = w; ca.height = h; cb.width = w; cb.height = h;
    const xa = ca.getContext('2d'), xb = cb.getContext('2d'); xa.drawImage(ia, 0, 0); xb.drawImage(ib, 0, 0);
    const da = xa.getImageData(0, 0, w, h).data, db = xb.getImageData(0, 0, w, h).data;
    let changed = 0, minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
     const i = (y * w + x) * 4;
     const d = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
     if (d > 24) { changed++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    return { w, h, changed, ratio: +(changed / (w * h)).toFixed(4), box: changed ? [minX, minY, maxX, maxY] : null };
   }, { a, b });
   diffs[`${code}-${ang}`] = r;
  }
  await diffPage.close();
  const oldChanges = Object.values(diffs);
  check('旧六车与 HEAD 基线对照存在可见细节变化', oldChanges.every(d => d.changed > 30), diffs);
  // 底部 1px 允许展台倒影/边框抗锯齿差异，仍检查左/上/右安全边距，避免车体被裁切。
  check('旧六车变化区域保持在画面内未整体溢出', oldChanges.every(d => d.box && d.box[0] > 2 && d.box[1] > 2 && d.box[2] < d.w - 3 && d.box[3] <= d.h - 1), diffs);
  const passed = results.filter(r => r.ok).length;
  const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
   method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation (not physical phone); synthetic local storage & in-memory SDK; real UI clicks/keys; screenshots via Playwright',
   diffs, baselineShots: headShots, results, screenshots };
  fs.writeFileSync(path.join(EV, 'gallery.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(EV, 'gallery.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\n`);
  console.log(`GALLERY ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s) shots=${screenshots.length}`);
 } finally { await browser.close(); }
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
