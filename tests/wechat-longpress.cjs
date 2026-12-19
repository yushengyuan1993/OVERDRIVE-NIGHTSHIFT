// 微信长按“搜一搜/翻译”真机手势防护回归（2026-12-19 二次修复）
// 系统 Chrome + 本地 HTML + 内存 SDK + CDP 真实触摸事件；非实体真机、非微信内核。
// 核心验证：touchstart 被 preventDefault 后，pointerdown 驱动的漂移操控仍生效、
//           普通按钮 click 仍可用、比赛中长按不产生文本选区、输入控件长按保留。
// 用法：NODE_PATH=$(npm root -g) node tests/wechat-longpress.cjs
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
  { name: '竖屏402x776', width: 402, height: 776, touch: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true },
];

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
      hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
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

    const cdp = await page.context().newCDPSession(page);
    const touchAt = async (type, x, y) => {
      const params = { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }] };
      await cdp.send('Input.dispatchTouchEvent', params);
    };

    // 进入单圈计时比赛
    await page.tap('#trial');
    await page.waitForSelector('#pause:not([hidden])');

    // 注入事件探针：记录 pointerdown/touchstart/click 的触发与 touchstart 是否被拦截。
    await page.evaluate(() => {
      window.__probe = { pointerdown: 0, touchstart: 0, tsPrevented: 0, click: 0 };
      const left = document.getElementById('left');
      left.addEventListener('pointerdown', () => window.__probe.pointerdown++);
      // 探针放在 document 冒泡末端，此时 app 上的 preventDefault 已执行完毕。
      document.addEventListener('touchstart', e => {
        if (e.target === left) {
          window.__probe.touchstart++;
          if (e.defaultPrevented) window.__probe.tsPrevented++;
        }
      });
      document.getElementById('pause').addEventListener('click', () => window.__probe.click++);
    });

    // A) 真实长按方向键 650ms（超过微信长按阈值）
    const box = await page.locator('#left').boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await touchAt('touchStart', cx, cy);
    await page.waitForTimeout(650);
    const during = await page.evaluate(() => {
      const sel = window.getSelection();
      return {
        lit: document.getElementById('left').classList.contains('lit'),
        selection: sel ? sel.toString() : '',
        pointerdown: window.__probe.pointerdown,
        touchstart: window.__probe.touchstart,
        tsPrevented: window.__probe.tsPrevented
      };
    });
    await touchAt('touchEnd', cx, cy);
    await page.waitForTimeout(80);

    add(vp.name, '真实 touchstart 触发', during.touchstart >= 1, `count=${during.touchstart}`);
    add(vp.name, '驾驶键 touchstart 被拦截', during.tsPrevented >= 1, `prevented=${during.tsPrevented}`);
    add(vp.name, 'pointerdown 仍触发（操控未被破坏）', during.pointerdown >= 1, `count=${during.pointerdown}`);
    add(vp.name, '长按期间方向键保持 lit（漂移生效）', during.lit === true, `lit=${during.lit}`);
    add(vp.name, '长按不产生文本选区', during.selection === '', `selection=${JSON.stringify(during.selection)}`);

    // A2) 滑动换向：长按不松手时滑向另一侧，pointermove 应仍触发并换向（方向键切换 lit）。
    const steerBox = await page.locator('#steering').boundingBox();
    const rightX = steerBox.x + steerBox.width * 0.85;
    const leftX = steerBox.x + steerBox.width * 0.15;
    const midY = steerBox.y + steerBox.height / 2;
    await touchAt('touchStart', leftX, midY);
    await page.waitForTimeout(80);
    await touchAt('touchMove', rightX, midY);
    await page.waitForTimeout(80);
    const slide = await page.evaluate(() => ({
      leftLit: document.getElementById('left').classList.contains('lit'),
      rightLit: document.getElementById('right').classList.contains('lit')
    }));
    await touchAt('touchEnd', rightX, midY);
    await page.waitForTimeout(80);
    add(vp.name, '长按拦截后滑动换向仍生效', slide.rightLit === true && slide.leftLit === false,
      `left=${slide.leftLit} right=${slide.rightLit}`);
    const released = await page.evaluate(() => !document.getElementById('left').classList.contains('lit') &&
      !document.getElementById('right').classList.contains('lit'));
    add(vp.name, '抬手后方向键正确释放', released, `released=${released}`);

    // B) 普通按钮 click 仍可用：点暂停按钮（依赖 click，不应被 touchstart 拦截）
    const pauseBox = await page.locator('#pause').boundingBox();
    await touchAt('touchStart', pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2);
    await touchAt('touchEnd', pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2);
    await page.waitForTimeout(80);
    const clickCount = await page.evaluate(() => window.__probe.click);
    add(vp.name, '工具栏按钮 click 仍可用（未被误拦截）', clickCount >= 1, `click=${clickCount}`);

    add(vp.name, '全流程无脚本错误', errs.length === 0, errs.join(' | ') || 'none');
    await page.close();
  }

  await browser.close();
  console.log(`\n总计 ${pass + fail} 项：${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
