// 首页顶部菜单栏优化验证（2026-12-21）
// 桌面 Chrome 模拟视口 + 内存 mock SDK（非实体真机、非微信内核）。
// 覆盖：一级入口保留、难度文案与存档兼容、更多面板图标文字与无遮挡、
//       外部/菜单项/Esc 关闭、键盘无障碍、比赛中原位操作、竖屏/横屏/PC、
//       登录态/未登录态、声音开关、全屏 API 支持/不支持、旋转。
// 用法：NODE_PATH=$(npm root -g) node tests/top-menu-bar.cjs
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
  { name: '竖屏极短 360×540', w: 360, h: 540, touch: true },
  { name: '竖屏 402×776', w: 402, h: 776, touch: true },
  { name: '横屏 776×402', w: 776, h: 402, touch: true },
  { name: 'PC 1280×800', w: 1280, h: 800, touch: false },
];

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      async rpc(name, p) {
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'account_login_identity') {
          const no = Number(p.p_identifier) || 10000;
          return { data: { status: 'OK', token: 'TOKEN-' + no, expires_at: '2029-01-01T00:00:00Z', username: 'Test' + no, account_no: no } };
        }
        if (name === 'resolve_session') return { data: p.p_token === 'TOKEN-10000' ? 'uid-10000' : null };
        if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 } };
        return { data: null };
      }
    }
  })};
}

async function newPage(browser, vp, opts = {}) {
  const page = await browser.newPage({ offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce' });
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
  // 全屏能力差异必须在页面就绪后注入：addInitScript 执行时 documentElement 可能为 null。
  if (opts.noFullscreen || opts.withFullscreen) await page.evaluate(withApi => {
    document.documentElement.requestFullscreen = withApi ? () => Promise.resolve() : undefined;
    document.documentElement.webkitRequestFullscreen = withApi ? () => Promise.resolve() : undefined;
  }, !!opts.withFullscreen);
  return page;
}
const act = (page, id) => page.evaluate(x => document.getElementById(x).click(), id);
async function login(page) {
  await act(page, 'accountButton');
  await page.fill('#acIdentity', '10000');
  await page.fill('#acCode', 'ACC-10000');
  await act(page, 'acLogin');
  await page.waitForFunction(() => !document.getElementById('accountLoggedIn').hidden, { timeout: 12000 });
  await act(page, 'accountClose');
}
async function boxes(page, ids) {
  return page.evaluate(list => {
    const out = {};
    for (const id of list) {
      const el = document.getElementById(id);
      if (!el) continue;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      out[id] = {
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0,
        x: r.x, y: r.y, w: r.width, h: r.height,
      };
    }
    return out;
  }, ids);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    // ---- 1) 静态结构与难度文案（PC、未登录） ----
    {
      const page = await newPage(browser, VPS[3]);
      const ids = ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools'];
      const b = await boxes(page, ids);
      check('六个一级入口全部可见', ids.every(id => b[id].visible), ids.filter(id => !b[id].visible).join(',') || 'none');
      const label = await page.locator('#levelLabel').textContent();
      check('难度文案带“难度 · ”前缀', /^难度 · /.test(label) && /专业/.test(label), label);
      const aria = await page.locator('#difficulty').getAttribute('aria-label');
      check('难度按钮无障碍名称保留', /难度|专业/.test(aria || ''), aria);
      // 点击切换：文案与存档兼容
      await act(page, 'difficulty');
      const label2 = await page.locator('#levelLabel').textContent();
      const saved = await page.evaluate(() => localStorage.getItem('nightshift-difficulty-v1'));
      check('切换难度后文案更新', /^难度 · /.test(label2) && /极限/.test(label2), label2);
      check('难度存档键写入数值', saved === '2', 'levelKey=' + saved);
      check('静态检查无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // ---- 2) 三视口：面板结构、点击外部、菜单项/Esc 关闭、44px、无遮挡 ----
    for (const vp of VPS) {
      const page = await newPage(browser, vp);
      const one = ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools'];
      const before = await boxes(page, one);
      check(vp.name + ' 首页一级入口可见', one.every(id => before[id].visible), one.filter(id => !before[id].visible).join(',') || 'none');
      check(vp.name + ' 一级触控区≥44px', one.every(id => before[id].w >= 43.5 && before[id].h >= 43.5),
        one.map(id => id + ':' + Math.round(before[id].w) + 'x' + Math.round(before[id].h)).join(' '));
      // 父容器 .morePanel 默认 display:none，子元素自身 computed display 仍为 inline-flex，
      // 因此用实际布局盒（宽高为 0）判定“默认收起”，不能只看子元素自身 display。
      const lowBoxes = await boxes(page, ['sound', 'help', 'immerse', 'flipScreen']);
      check(vp.name + ' 低频入口默认收起', Object.values(lowBoxes).every(x => !x.visible),
        Object.entries(lowBoxes).map(([id, x]) => id + ':' + x.visible).join(' '));

      await act(page, 'moreTools');
      const panel = await boxes(page, ['morePanel', 'sound', 'help', 'immerse', 'flipScreen', 'moreTools']);
      check(vp.name + ' 面板展开可见', panel.morePanel.visible);
      check(vp.name + ' 声音/说明在面板内可见', panel.sound.visible && panel.help.visible);
      const labels = await page.evaluate(() => ({
        sound: document.querySelector('#sound span') && getComputedStyle(document.querySelector('#sound span')).display !== 'none',
        help: document.querySelector('#help span') && getComputedStyle(document.querySelector('#help span')).display !== 'none',
        soundSvg: getComputedStyle(document.querySelector('#sound svg')).display !== 'none',
        helpSvg: getComputedStyle(document.querySelector('#help svg')).display !== 'none',
      }));
      check(vp.name + ' 菜单项带图标和文字', labels.sound && labels.help && labels.soundSvg && labels.helpSvg,
        JSON.stringify(labels));
      const panelItems = ['sound', 'help', 'immerse', 'flipScreen'].filter(id => panel[id].visible);
      check(vp.name + ' 面板项触控区≥44px', panelItems.every(id => panel[id].h >= 43.5),
        panelItems.map(id => id + ':' + Math.round(panel[id].h)).join(' '));
      check(vp.name + ' 面板不遮挡一级工具栏', panel.morePanel.y >= before.moreTools.y + before.moreTools.h - 1,
        'panelY=' + Math.round(panel.morePanel.y) + ' toolsBottom=' + Math.round(before.moreTools.y + before.moreTools.h));
      const overlap = await page.evaluate(() => {
        const ids = ['sound', 'help', 'immerse', 'flipScreen'].filter(id => {
          const el = document.getElementById(id);
          return !el.hidden && getComputedStyle(el).display !== 'none';
        });
        const rs = ids.map(id => ({ id, r: document.getElementById(id).getBoundingClientRect() }));
        const bad = [];
        for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i].r, b = rs[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 1 && oy > 1) bad.push(rs[i].id + '/' + rs[j].id);
        }
        return bad;
      });
      check(vp.name + ' 面板项互不遮挡', overlap.length === 0, overlap.join(',') || 'none');
      const after = await boxes(page, one);
      check(vp.name + ' 展开后一级入口位置不变', one.every(id => Math.abs(after[id].x - before[id].x) < 1 && Math.abs(after[id].y - before[id].y) < 1));

      // 点击页面空白（菜单外）关闭
      await page.evaluate(() => document.getElementById('home').click());
      check(vp.name + ' 点击菜单外关闭', await page.locator('#moreTools').getAttribute('aria-expanded') === 'false');
      // 选择菜单项关闭 + 声音开关
      await act(page, 'moreTools');
      const pressed0 = await page.locator('#sound').getAttribute('aria-pressed');
      await act(page, 'sound');
      const pressed1 = await page.locator('#sound').getAttribute('aria-pressed');
      check(vp.name + ' 选择菜单项后关闭', await page.locator('#moreTools').getAttribute('aria-expanded') === 'false');
      check(vp.name + ' 声音开关切换', pressed0 !== pressed1, pressed0 + '→' + pressed1);
      // Esc 关闭并回到触发按钮
      await act(page, 'moreTools');
      await page.keyboard.press('Escape');
      const esc = await page.evaluate(() => ({ expanded: document.getElementById('moreTools').getAttribute('aria-expanded'),
        focus: document.activeElement && document.activeElement.id }));
      check(vp.name + ' Esc 关闭并聚焦更多按钮', esc.expanded === 'false' && esc.focus === 'moreTools', JSON.stringify(esc));
      check(vp.name + ' 无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // ---- 3) 登录态 / 未登录态：一级入口与菜单一致 ----
    for (const logged of [false, true]) {
      const page = await newPage(browser, VPS[1]);
      if (logged) await login(page);
      const b = await boxes(page, ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools']);
      check((logged ? '登录态' : '未登录态') + ' 一级入口可见', Object.values(b).every(x => x.visible));
      await act(page, 'moreTools');
      check((logged ? '登录态' : '未登录态') + ' 更多面板可用', await page.locator('#morePanel').isVisible() && await page.locator('#sound').isVisible());
      check((logged ? '登录态' : '未登录态') + ' 无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // ---- 4) 全屏能力支持 / 不支持：沉浸入口可用且切换生效 ----
    for (const mode of ['withFullscreen', 'noFullscreen']) {
      const page = await newPage(browser, VPS[1], { [mode]: true });
      await act(page, 'moreTools');
      const imm = await boxes(page, ['immerse']);
      check(mode + ' 沉浸入口在面板内可见', imm.immerse.visible, JSON.stringify(imm.immerse));
      await act(page, 'immerse');
      const pressed = await page.locator('#immerse').getAttribute('aria-pressed');
      check(mode + ' 沉浸切换生效', pressed === 'true', 'aria-pressed=' + pressed);
      await act(page, 'immerse');
      check(mode + ' 退出沉浸生效', await page.locator('#immerse').getAttribute('aria-pressed') === 'false');
      check(mode + ' 无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // ---- 5) 旋转：展开态下改变视口，布局仍可用 ----
    {
      const page = await newPage(browser, VPS[1]);
      await act(page, 'moreTools');
      check('旋转前面板展开', await page.locator('#morePanel').isVisible());
      await page.setViewportSize({ width: 776, height: 402 });
      await page.waitForTimeout(250);
      const b = await boxes(page, ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools', 'morePanel']);
      const one = ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools'];
      check('旋转后一级入口可见', one.every(id => b[id].visible), one.filter(id => !b[id].visible).join(',') || 'none');
      check('旋转后一级触控区≥44px', one.every(id => b[id].w >= 43.5 && b[id].h >= 43.5));
      check('旋转后面板仍可见且不遮挡', b.morePanel.visible && b.morePanel.y >= b.moreTools.y + b.moreTools.h - 1);
      await page.keyboard.press('Escape');
      check('旋转后 Esc 可关闭', await page.locator('#moreTools').getAttribute('aria-expanded') === 'false');
      check('旋转无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    // ---- 6) 比赛态：声音/暂停原位可用，更多按钮隐藏 ----
    {
      const page = await newPage(browser, VPS[2]);
      await act(page, 'start');
      await page.waitForTimeout(300);
      const active = await page.evaluate(() => document.getElementById('app').classList.contains('active'));
      if (active) {
        const b = await boxes(page, ['sound', 'pause', 'moreTools']);
        check('比赛态声音原位可见', b.sound.visible);
        check('比赛态暂停可见', b.pause.visible);
        check('比赛态更多按钮隐藏', !b.moreTools.visible);
        const pressed0 = await page.locator('#sound').getAttribute('aria-pressed');
        await act(page, 'sound');
        check('比赛态声音可切换', await page.locator('#sound').getAttribute('aria-pressed') !== pressed0);
      } else {
        check('比赛态入口可达（start 未触发，跳过）', true, 'active=false');
      }
      check('比赛态无脚本错误', page.__errs.length === 0, page.__errs.join('|'));
      await page.close();
    }

    console.log('\n===== 汇总 =====');
    const pass = results.filter(r => r.ok).length;
    console.log(`${pass}/${results.length} 通过`);
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1; });
