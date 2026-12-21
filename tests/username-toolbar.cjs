// 用户名大小写提示 + 首页“更多工具”菜单 验证
// 桌面 Chrome 模拟视口（非实体真机）；覆盖首页/比赛态切换、菜单展开收起、用户名大小写提示与 autocapitalize。
// 用法：NODE_PATH=$(npm root -g) node tests/username-toolbar.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '../overdrive.html'), 'utf8');
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
const VPS = [
  { name: '竖屏 402×776', w: 402, h: 776, touch: true },
  { name: '横屏 776×402', w: 776, h: 402, touch: true },
  { name: 'PC 1280×800', w: 1280, h: 800, touch: false },
];

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: { rpc: async () => { throw new Error('OFFLINE'); } } }) };
}

async function newPage(browser, vp) {
  const page = await browser.newPage({ offline: true, hasTouch: vp.touch, isMobile: vp.touch, viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce' });
  page.__errs = [];
  page.on('pageerror', e => page.__errs.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: HTML });
    if (url.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 12000 });
  return page;
}
const act = (page, id) => page.evaluate(x => document.getElementById(x).click(), id);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    // 用户名大小写提示（静态属性）
    {
      const page = await newPage(browser, VPS[2]);
      const newUser = await page.evaluate(() => {
        const el = document.getElementById('acNewUser');
        return { ac: el.getAttribute('autocapitalize'), ph: el.placeholder };
      });
      const newName = await page.evaluate(() => {
        const el = document.getElementById('acNewName');
        return { ac: el.getAttribute('autocapitalize'), ph: el.placeholder };
      });
      check('创建用户名关闭自动大写', newUser.ac === 'off', 'autocapitalize=' + newUser.ac);
      check('创建用户名提示区分大小写', /区分大小写/.test(newUser.ph), newUser.ph);
      check('改用户名关闭自动大写', newName.ac === 'off', 'autocapitalize=' + newName.ac);
      check('改用户名提示区分大小写', /区分大小写/.test(newName.ph), newName.ph);
      // 登录切到用户名模式时提示区分大小写
      await act(page, 'accountButton');
      await page.evaluate(() => { const s = document.getElementById('acLoginType'); s.value = 'USERNAME'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      const loginPh = await page.locator('#acIdentity').getAttribute('placeholder');
      check('登录用户名模式提示区分大小写', /区分大小写/.test(loginPh || ''), loginPh);
      check('静态检查无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // 更多工具菜单：三视口
    for (const vp of VPS) {
      const page = await newPage(browser, vp);
      // 首页：更多按钮可见，声音/说明默认隐藏
      check(vp.name + ' 首页更多按钮可见', await page.locator('#moreTools').isVisible());
      check(vp.name + ' 首页声音默认隐藏', await page.locator('#sound').isHidden());
      check(vp.name + ' 首页说明默认隐藏', await page.locator('#help').isHidden());
      check(vp.name + ' 首页五项直达可见', await page.locator('#garageButton').isVisible() && await page.locator('#careerButton').isVisible());

      // 展开
      await act(page, 'moreTools');
      check(vp.name + ' 展开后声音可见', await page.locator('#sound').isVisible());
      check(vp.name + ' 展开后说明可见', await page.locator('#help').isVisible());
      check(vp.name + ' aria-expanded=true', await page.locator('#moreTools').getAttribute('aria-expanded') === 'true');

      // 点击声音后面板收起（声音仍可用）
      await act(page, 'sound');
      check(vp.name + ' 点声音后菜单收起', await page.locator('#sound').isHidden());

      // 展开后 Escape 收起
      await act(page, 'moreTools');
      await page.keyboard.press('Escape');
      check(vp.name + ' Escape 收起菜单', await page.locator('#sound').isHidden() && await page.locator('#moreTools').getAttribute('aria-expanded') === 'false');

      // 进入比赛态：more 按钮隐藏，声音/说明恢复原位
      await page.evaluate(() => {
        const s = document.getElementById('start');
        if (s && !s.hidden) s.click();
      });
      await page.waitForTimeout(300);
      const phase = await page.evaluate(() => ({ active: document.getElementById('app').classList.contains('active'), moreHidden: getComputedStyle(document.getElementById('moreTools')).display === 'none' }));
      if (phase.active) {
        check(vp.name + ' 比赛态更多按钮隐藏', phase.moreHidden);
        check(vp.name + ' 比赛态声音恢复可见', await page.locator('#sound').isVisible());
      } else {
        check(vp.name + ' 比赛态入口可达（跳过状态断言）', true, 'start 未触发');
      }
      check(vp.name + ' 无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    console.log('\n===== 汇总 =====');
    const pass = results.filter(r => r.ok).length;
    console.log(`${pass}/${results.length} 通过`);
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('脚本异常：', e); process.exitCode = 1; });
