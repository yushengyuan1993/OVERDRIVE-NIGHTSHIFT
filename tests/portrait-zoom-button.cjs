// 竖屏放大/沉浸入口回归（2026-12-19）
// 系统 Chrome + 本地 HTML + 内存 SDK + 模拟视口/触摸；非实体真机。
// 覆盖：首页四角展开/放大入口 #immerse 在竖屏窄屏可见可达（此前被 display:none 隐藏），
//       工具栏 8 个按钮无越界/无重叠/全部命中，沉浸点击生效与退出，
//       车库 #zoomIn/#zoomOut/#resetView 放大控件在竖/横/PC 可见可达，
//       #help 图标在窄屏保留（不再变空圈）。
// 用法：NODE_PATH=$(npm root -g) node tests/portrait-zoom-button.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from(){ return { select(){return this}, eq(){return this}, order(){return this},
        limit(){ return { data: [] } } }; },
      async rpc(name){ if (name === 'current_challenge')
        return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'rain' } };
        return { data: null }; }
    }
  })};
}

const VIEWPORTS = [
  { name: '竖屏极短320x540', width: 320, height: 540, touch: true, expectImmersive: true },
  { name: '竖屏短360x540', width: 360, height: 540, touch: true, expectImmersive: true },
  { name: '竖屏402x776', width: 402, height: 776, touch: true, expectImmersive: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true, expectImmersive: true },
  { name: 'PC1280x800', width: 1280, height: 800, touch: false, expectImmersive: false },
];

function boxOf(page, id) {
  return page.evaluate((id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const visible = cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0;
    const h = visible ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return { visible, hit: !!h && (h === el || el.contains(h)),
      x: r.x, y: r.y, w: r.width, h: r.height, display: cs.display };
  }, id);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const html = fs.readFileSync(path.join(__dirname, '../overdrive.html'), 'utf8');
  let pass = 0, fail = 0;
  const add = (vp, item, ok, detail) => {
    if (ok) pass++; else fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} [${vp}] ${item}${detail ? ' — ' + detail : ''}`);
  };

  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce' });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname === 'game.invalid') return r.fulfill({ contentType: 'text/html', body: html });
      if (u.hostname === 'cdn.jsdelivr.net') return r.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
      return r.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 });

    // 1) 放大/沉浸入口：按 2026-12-21 顶部菜单优化，首页默认收进“更多”面板；
    //    展开后移动端可见可达，PC 非触摸设备仍隐藏。
    const immClosed = await boxOf(page, 'immerse');
    add(vp.name, '沉浸入口首页默认收起', !immClosed.visible, `visible=${immClosed.visible}`);
    await page.evaluate(() => document.getElementById('moreTools').click());
    const imm = await boxOf(page, 'immerse');
    add(vp.name, '沉浸/放大入口在更多面板可见性符合设备', vp.expectImmersive ? (imm.visible && imm.hit) : (!imm.visible),
      `visible=${imm.visible} hit=${imm.hit} display=${imm.display}`);
    await page.evaluate(() => document.getElementById('moreTools').click());

    // 2) 首页工具栏按钮无越界、无重叠、全部命中
    const audit = await page.evaluate(() => {
      const ids = ['dailyButton','accountButton','careerButton','difficulty','garageButton','sound','help','immerse','flipScreen'];
      const vis = [];
      for (const id of ids) {
        const el = document.getElementById(id), cs = getComputedStyle(el), r = el.getBoundingClientRect();
        if (cs.display !== 'none' && !el.hidden && r.width > 0 && r.height > 0)
          vis.push({ id, x: r.x, y: r.y, w: r.width, h: r.height });
      }
      const outside = vis.filter(b => b.x < 0 || b.y < 0 || b.x + b.w > innerWidth + 0.5 || b.y + b.h > innerHeight + 0.5);
      const overlaps = [];
      for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
        const a = vis[i], b = vis[j];
        const ox = Math.min(a.x+a.w, b.x+b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y+a.h, b.y+b.h) - Math.max(a.y, b.y);
        if (ox > 1 && oy > 1) overlaps.push(a.id + '/' + b.id);
      }
      const covered = vis.filter(b => {
        const el = document.getElementById(b.id);
        const h = document.elementFromPoint(b.x + b.w/2, b.y + b.h/2);
        return !h || (h !== el && !el.contains(h));
      }).map(b => b.id);
      return { count: vis.length, outside: outside.map(b=>b.id), overlaps, covered };
    });
    add(vp.name, '工具栏按钮无越界', audit.outside.length === 0, audit.outside.join(',') || 'none');
    add(vp.name, '工具栏按钮无重叠', audit.overlaps.length === 0, audit.overlaps.join(',') || 'none');
    add(vp.name, '工具栏按钮全部可命中', audit.covered.length === 0, audit.covered.join(',') || 'none');

    // 3) help 图标在窄屏保留（不再空圈）——仅移动端窄屏相关
    const helpSvg = await page.evaluate(() => {
      const svg = document.querySelector('#help svg');
      return svg ? getComputedStyle(svg).display !== 'none' : false;
    });
    add(vp.name, '驾驶说明图标保留', helpSvg, `svgDisplay=${helpSvg ? 'visible' : 'none'}`);

    // 4) 沉浸点击生效：仅移动端，点击后 aria-pressed=true，再次点击恢复
    if (vp.expectImmersive) {
      await page.evaluate(() => { document.getElementById('immerse').click(); });
      await page.waitForTimeout(120);
      const pressed = await page.getAttribute('#immerse', 'aria-pressed');
      add(vp.name, '点击沉浸按钮切换生效', pressed === 'true', `aria-pressed=${pressed}`);
      await page.evaluate(() => { document.getElementById('immerse').click(); });
      await page.waitForTimeout(120);
      const released = await page.getAttribute('#immerse', 'aria-pressed');
      add(vp.name, '再次点击退出沉浸', released === 'false', `aria-pressed=${released}`);
    }

    // 5) 车库放大控件：进入车库后 zoom 三键可见可达
    if (vp.touch) await page.tap('#garageButton'); else await page.click('#garageButton');
    await page.waitForTimeout(200);
    for (const id of ['zoomIn', 'zoomOut', 'resetView']) {
      const b = await boxOf(page, id);
      add(vp.name, `车库${id}可见可达`, b.visible && b.hit, `visible=${b.visible} hit=${b.hit}`);
    }
    // 点击放大按钮确实改变缩放（通过 garageView 不可直接访问，改断言按钮可点且无异常）
    const before = await page.evaluate(() => document.getElementById('zoomIn').getBoundingClientRect().width);
    if (vp.touch) await page.tap('#zoomIn'); else await page.click('#zoomIn');
    add(vp.name, '车库放大按钮可点击', before > 0 && errs.length === 0, `errs=${errs.length}`);

    add(vp.name, '无页面脚本错误', errs.length === 0, errs.join(' | ') || 'none');
    await page.close();
  }

  await browser.close();
  console.log(`\n=== 汇总：${pass}/${pass + fail} ===`);
  if (fail) process.exitCode = 2;
  else console.log('全部通过（桌面 Chrome 模拟视口，非实体真机）');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1; });
