// 非游戏中界面 · 桌面 Chrome 模拟移动视口可视化验证（2026-12-18）
// 更新后项目约定：允许 Browser Use / Computer Use 操作桌面 Chrome、模拟移动视口替代手机真机。
// 本脚本用 Playwright 驱动系统 Google Chrome（真实浏览器渲染），本地 HTML + 内存 SDK 桩 +
// page.route 离线拦截，执行真实 tap / 输入 / 滚动 / 旋转 / 视口收缩，并逐屏截图供人工查看。
// 环境标注：桌面 Chrome + 模拟视口，非实体手机真机、非真实软键盘、非真实硬件旋转。
// 用法：NODE_PATH=$(npm root -g) node tests/nonrace-visual-validate.cjs
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'docs', 'superpowers', 'evidence', '2026-12-18-visual');
fs.mkdirSync(OUT, { recursive: true });

function fakeSdk() {
  window.rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.rpcCalls.push({ name, params: p });
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'rain', challenge_date: '2026-12-18' } };
        return { data: null };
      }
    }
  }) };
}

const VIEWPORTS = [
  { key: 'portrait-short', name: '竖屏短屏 360x540', width: 360, height: 540, portrait: true },
  { key: 'portrait', name: '竖屏常见 402x776', width: 402, height: 776, portrait: true },
  { key: 'landscape', name: '横屏 776x402', width: 776, height: 402, portrait: false },
  { key: 'pc', name: 'PC 1280x800', width: 1280, height: 800, portrait: false },
];

// 真实命中检测：滚动到可见后取中心点 elementFromPoint，判断是否命中元素本身或其后代
async function hit(page, sel) {
  return await page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, why: 'missing' };
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.hidden) return { ok: false, why: 'hidden' };
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { ok: false, why: 'zero-size' };
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { ok: !!top && (top === el || el.contains(top)), why: top ? 'covered-or-hit' : 'offscreen', rect: { x: Math.round(x), y: Math.round(y) } };
  }, sel);
}

async function shot(page, vp, label) {
  const file = path.join(OUT, `${vp.key}__${label}.png`);
  await page.screenshot({ path: file });
  return path.basename(file);
}

// 触摸视口用真实 tap，非触摸（PC）用 click；统一入口避免 page.tap 在 hasTouch=false 上下文报错
async function tapOrClick(page, vp, sel) {
  if (vp.width < 800) await page.tap(sel);
  else await page.click(sel);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const report = [];
  const problems = [];
  try {

  for (const vp of VIEWPORTS) {
    const checks = [];
    const page = await browser.newPage({
      offline: true, hasTouch: vp.width < 800, isMobile: vp.width < 800,
      viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce',
      deviceScaleFactor: 1,
    });
    const html = fs.readFileSync(path.join(__dirname, '..', 'overdrive.html'), 'utf8');
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
      if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
      return route.abort();
    });
    const tap = sel => tapOrClick(page, vp, sel);
    await page.goto('https://game.invalid/');
    await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 });

    // 1) 首页：截图 + 工具栏 10 个入口真实命中
    await shot(page, vp, '01-home');
    // 首页声音/说明已收进“更多工具”，一级入口用 moreTools 验证；help 展开后单独验证。
    for (const id of ['start', 'trial', 'cupButton', 'mapBook', 'shuffle', 'garageButton', 'careerButton', 'dailyButton', 'accountButton', 'moreTools']) {
      const h = await hit(page, '#' + id);
      checks.push({ item: `首页入口 ${id}`, ok: h.ok, why: h.why });
    }

    // 2) 账号弹窗：登录 / 创建 / 恢复码三标签，真实切换 + 输入 + 截图
    await tap('#accountButton');
    await shot(page, vp, '02-account-login');
    checks.push({ item: '账号弹窗默认登录面板', ok: (await page.locator('#acPaneLogin').isVisible()) && !(await page.locator('#acPaneCreate').isVisible()) });
    // 登录标签：真实输入编号与密码，确认 acLogin 可达
    await page.fill('#acIdentity', '10000');
    await page.fill('#acCode', 'ABC123');
    let h = await hit(page, '#acLogin');
    checks.push({ item: '登录标签：输入后"登录"按钮可达', ok: h.ok, why: h.why });
    await tap('#acTabCreate');
    await shot(page, vp, '03-account-create');
    h = await hit(page, '#acNewUser'); h = await hit(page, '#acCreate');
    checks.push({ item: '创建账号标签：用户名输入 + "创建账号"可达', ok: h.ok, why: h.why });
    await tap('#acTabRecover');
    await shot(page, vp, '04-account-recover');
    await page.fill('#acRecoverNo', '10000');
    await page.fill('#acRecoverCode', 'REC123');
    h = await hit(page, '#acRecover');
    checks.push({ item: '恢复码标签：输入后"重置密码"可达', ok: h.ok, why: h.why });
    // 三个标签始终可见
    const tabsVisible = await Promise.all(['acTabLogin', 'acTabCreate', 'acTabRecover'].map(id => page.locator('#' + id).isVisible()));
    checks.push({ item: '账号三标签始终可见', ok: tabsVisible.every(Boolean) });
    // 凭证常驻：注入后切标签不丢失
    await page.evaluate(() => { document.getElementById('accountNote').textContent = '账号编号：10000\n登录密码（6 位）：ABC123\n恢复码：REC123'; });
    await tap('#acTabLogin'); await tap('#acTabCreate'); await tap('#acTabRecover');
    checks.push({ item: '切换标签凭证提示不丢失', ok: (await page.locator('#accountNote').textContent()).includes('ABC123') });
    // 关闭按钮
    h = await hit(page, '#accountClose');
    checks.push({ item: '账号弹窗关闭按钮可达', ok: h.ok, why: h.why });
    await tap('#accountClose');

    // 3) 驾驶说明：首页需先展开“更多工具”再点击（比赛中仍可直接点）
    if (await page.locator('#moreTools').isVisible() && await page.locator('#help').isHidden()) {
      await tap('#moreTools');
    }
    await tap('#help');
    await page.evaluate(() => { const b = document.getElementById('guideBody'); if (b) b.scrollTop = b.scrollHeight; });
    await shot(page, vp, '05-guide-bottom');
    const mix = await hit(page, '#guideMix'), okb = await hit(page, '#understood');
    checks.push({ item: '驾驶说明底部"声音设置/准备好了"可达', ok: mix.ok && okb.ok, why: `mix=${mix.why} ok=${okb.why}` });
    await tap('#understood');

    // 4) 生涯：滚到底 + 关闭
    await tap('#careerButton');
    await page.evaluate(() => { const l = document.getElementById('careerList'); if (l) l.scrollTop = l.scrollHeight; });
    await shot(page, vp, '06-career-bottom');
    h = await hit(page, '#careerClose');
    checks.push({ item: '生涯列表滚动 + 关闭可达', ok: h.ok, why: h.why });
    await tap('#careerClose');

    // 5) 赛道详情 / 锦标赛 / 每日 / 结果面板：关闭与操作
    await tap('#mapBook');
    h = await hit(page, '#routesClose');
    checks.push({ item: '赛道详情关闭可达', ok: h.ok, why: h.why });
    await shot(page, vp, '07-routes');
    await tap('#routesClose');

    await tap('#cupButton');
    const cupQuit = await hit(page, '#cupQuit'), cupRace = await hit(page, '#cupRace');
    checks.push({ item: '锦标赛"返回首页/开赛"可达', ok: cupQuit.ok && cupRace.ok, why: `quit=${cupQuit.why} race=${cupRace.why}` });
    await shot(page, vp, '08-cup');
    await page.evaluate(() => { const d = document.getElementById('series'); if (d.open) d.close(); });

    await page.evaluate(() => document.getElementById('daily').showModal());
    h = await hit(page, '#dailyClose');
    checks.push({ item: '每日挑战关闭可达', ok: h.ok, why: h.why });
    await shot(page, vp, '09-daily');
    await page.evaluate(() => document.getElementById('daily').close());

    await page.evaluate(() => document.getElementById('panel').showModal());
    const resButtons = [];
    for (const id of ['resume', 'again', 'exit']) { const r = await hit(page, '#' + id); resButtons.push(r.ok); }
    checks.push({ item: '结果面板"继续/重赛/返回"可达', ok: resButtons.every(Boolean) });
    await shot(page, vp, '10-result-panel');
    await page.evaluate(() => document.getElementById('panel').close());

    // 6) 软键盘可模拟部分：视口高度收缩后重新打开账号，登录按钮仍可达 + 输入焦点
    await page.setViewportSize({ width: vp.width, height: Math.max(300, vp.height - 180) });
    await tap('#accountButton');
    await page.fill('#acIdentity', '10000');
    h = await hit(page, '#acLogin');
    checks.push({ item: '视口收缩(软键盘模拟)+输入后"登录"可达', ok: h.ok, why: h.why });
    await shot(page, vp, '11-account-keyboard-shrink');
    await tap('#accountClose');

    // 7) 视口变化 / 横竖屏切换：账号面板打开状态下旋转，标签与按钮仍可达
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await tap('#accountButton');
    await page.setViewportSize({ width: vp.height, height: vp.width });
    h = await hit(page, '#acLogin');
    const tabsAfterRotate = await Promise.all(['acTabLogin', 'acTabCreate', 'acTabRecover'].map(id => page.locator('#' + id).isVisible()));
    checks.push({ item: '账号面板打开时旋转：登录按钮 + 三标签仍可达', ok: h.ok && tabsAfterRotate.every(Boolean), why: h.why });
    await shot(page, vp, '12-account-rotated');
    await page.evaluate(() => { const d = document.getElementById('account'); if (d.open) d.close(); });
    // 旋转回原方向，首页账号入口可见
    await page.setViewportSize({ width: vp.width, height: vp.height });
    checks.push({ item: '旋转回归后账号入口可见', ok: await page.locator('#accountButton').isVisible() });

    const failed = checks.filter(c => !c.ok);
    report.push({ vp: vp.name, total: checks.length, passed: checks.length - failed.length, failed });
    for (const c of checks) if (!c.ok) problems.push(`${vp.name} :: ${c.item} (${c.why || '-'})`);
    console.log(`\n[${vp.name}] ${checks.length - failed.length}/${checks.length}`);
    for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'} ${c.item}${c.why ? ' — ' + c.why : ''}`);
    await page.close();
  }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ browser: 'Google Chrome (system channel via Playwright)', viewports: VIEWPORTS, report, problems }, null, 2));
  console.log('\n=== 汇总 ===');
  for (const r of report) console.log(`${r.vp}: ${r.passed}/${r.total}${r.failed.length ? ' FAIL: ' + r.failed.map(f => f.item).join('; ') : ''}`);
  console.log(`截图目录: ${OUT}`);
  if (problems.length) { console.log('\n发现问题:\n' + problems.map(p => ' - ' + p).join('\n')); process.exitCode = 2; }
  else console.log('\n全部可视化验证通过（桌面 Chrome 模拟视口，非实体真机）');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1 });
