// 非比赛界面滚动提示调整 · 浏览器复验
// 桌面 Chrome（Playwright headless）+ 视口模拟竖屏/短屏/横屏/PC × 登录/未登录；
// 受控内存 SDK + 合成会话，不访问真实云端/账号、不写线上、不构建部署。
// 覆盖驾驶指南正文与生涯章节列表：溢出提示可辨、真实滚动到底、底部文字与按钮不被遮挡、
// 未溢出时布局正常，以及键盘、触控滚动与首页入口回归。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const ROOT_HTML = path.join(ROOT, 'overdrive.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/scroll-hint-verification');
fs.mkdirSync(OUTDIR, { recursive: true });
const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true, shots: true },
  { key: 's320', name: '短屏320x568', w: 320, h: 568, touch: true, shots: true },
  { key: 's360', name: '短屏360x560', w: 360, h: 560, touch: true, shots: false },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true, shots: true },
  { key: 'l776', name: '横屏776x402', w: 776, h: 402, touch: true, shots: false },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false, shots: true },
];
const results = [];
let browser, started;
const env = {
  browser: 'Playwright + 桌面 Chrome（channel=chrome, headless）；视口模拟，非实体手机实测',
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面键盘/滚轮）'}`),
  sdk: '受控内存 SDK + 合成会话 10007，无真实云端/账号/线上写入',
  scroll: '触控视口使用 CDP 真实 touchStart/touchMove/touchEnd 滑动；PC 使用鼠标滚轮',
  rootSha256: crypto.createHash('sha256').update(fs.readFileSync(ROOT_HTML)).digest('hex'),
};

function check(tag, name, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ tag, name, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + tag + '] ' + name + (ok ? '' : ' :: ' + (d || '').slice(0, 700)));
}
function fakeSdk() {
  const token = 'SYNTH-TOKEN-10007';
  async function rpc(name, params) {
    params = params || {};
    if (name === 'resolve_session') return { data: params.p_token === token ? 'uid-synth-10007' : null, error: null };
    if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 }, error: null };
    if (name === 'current_challenge') return { data: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }, error: null };
    if (name === 'my_rank') return { data: { rank: null, total: 0, best_ms: null }, error: null };
    return { data: null, error: null };
  }
  function from() {
    const b = { select() { return b; }, eq() { return b; }, order() { return b; }, limit() { return Promise.resolve({ data: [], error: null }); } };
    return b;
  }
  window.WorkBuddyCloud = { createWorkBuddyCloud() { return { database: { rpc, from } }; } };
}
async function open(vp, loggedIn) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(loggedIn => {
    if (loggedIn) {
      try {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-TOKEN-10007', expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: 'verify_10007' }));
      } catch (_) {}
    }
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  }, loggedIn);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  const html = fs.readFileSync(ROOT_HTML);
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '(' + fakeSdk.toString() + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('dailyButton').hidden && !document.getElementById('accountButton').hidden, null, { timeout: 15000 });
  return { ctx, page, errors };
}
const measure = (page, sel, lastSel) => page.evaluate(({ sel, lastSel }) => {
  const e = document.querySelector(sel), cs = getComputedStyle(e), after = getComputedStyle(e, '::after');
  const r = e.getBoundingClientRect();
  const last = lastSel ? document.querySelector(lastSel) : null;
  const lr = last ? last.getBoundingClientRect() : null;
  const hit = (id) => {
    const b = document.getElementById(id).getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const top = document.elementFromPoint(x, y);
    return { hit: !!top && (top.id === id || document.getElementById(id).contains(top)), w: b.width, h: b.height,
      inViewport: b.top >= -1 && b.bottom <= innerHeight + 1 && b.left >= -1 && b.right <= innerWidth + 1 };
  };
  return {
    clientH: e.clientHeight, scrollH: e.scrollHeight, scrollTop: e.scrollTop,
    overflow: e.scrollHeight - e.clientHeight,
    scrollbarWidth: cs.scrollbarWidth, scrollbarColor: cs.scrollbarColor,
    hintOpacity: Number(after.opacity), hintText: after.content,
    rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
    lastBottom: lr ? lr.bottom : null,
    hits: Object.fromEntries(sel === '#guideBody' ? [['understood', hit('understood')], ['guideMix', hit('guideMix')]] : [['careerClose', hit('careerClose')]]),
    docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
  };
}, { sel, lastSel });
async function scrollToEnd(page, vp, sel) {
  const box = await page.locator(sel).boundingBox();
  if (vp.touch) {
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2, y = box.y + box.height * 0.8;
    const lift = Math.min(box.height * 0.65, 260);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - lift * i / 10 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(150);
    // 多次滑动确保到达底部（上限 6 次）
    for (let k = 0; k < 6; k++) {
      const st = await page.evaluate(s => { const e = document.querySelector(s); return e.scrollTop + e.clientHeight >= e.scrollHeight - 2; }, sel);
      if (st) break;
      const c2 = await page.context().newCDPSession(page);
      await c2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await c2.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - lift * i / 10 }] });
        await page.waitForTimeout(16);
      }
      await c2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await c2.detach();
      await page.waitForTimeout(150);
    }
  } else {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let k = 0; k < 8; k++) {
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(60);
      const st = await page.evaluate(s => { const e = document.querySelector(s); return e.scrollTop + e.clientHeight >= e.scrollHeight - 2; }, sel);
      if (st) break;
    }
    await page.waitForTimeout(150);
  }
  return page.evaluate(s => { const e = document.querySelector(s); return { top: e.scrollTop, max: e.scrollHeight - e.clientHeight }; }, sel);
}

async function main() {
  started = Date.now();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = `${vp.key}/${loggedIn ? '登录' : '未登录'}`;
      const shotTag = tag.replace('/', '_');
      const { ctx, page, errors } = await open(vp, loggedIn);
      try {
        const home = await page.evaluate(() => {
          const ids = ['start', 'trial', 'moreModes', 'careerButton', 'garageButton', 'mapBook', 'cupButton', 'dailyButton', 'accountButton'];
          const hidden = ids.filter(id => document.getElementById(id).hidden || document.getElementById(id).offsetWidth <= 0);
          return { hidden, overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            label: document.getElementById('accountLabel').textContent.trim() };
        });
        check(tag, '首页入口可见、无横向溢出', home.hidden.length === 0 && !home.overflowX && home.label.startsWith(loggedIn ? '已登录' : '账号'), home);

        // 驾驶指南（真实入口：更多工具 -> 驾驶说明）
        await page.locator('#moreTools').click();
        await page.waitForFunction(() => document.getElementById('help').offsetWidth > 0, null, { timeout: 8000 });
        await page.locator('#help').click();
        await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 8000 });
        await page.waitForTimeout(200); // scroll-state 容器查询在下一帧更新
        const gTop = await measure(page, '#guideBody', '#guideBody section:last-child p');
        const gHintOk = gTop.overflow > 1 ? gTop.hintOpacity === 1 && /向下滚动/.test(gTop.hintText) : gTop.hintOpacity === 0;
        check(tag, '驾驶指南：溢出提示与细滚动条样式一致', gHintOk && gTop.scrollbarWidth === 'thin' && /rgb\(109, 168, 195\)/.test(gTop.scrollbarColor) && !gTop.docOverflowX, gTop);
        if (vp.shots) await page.screenshot({ path: path.join(OUTDIR, `${shotTag}__guide-top.png`) });
        const gScroll = await scrollToEnd(page, vp, '#guideBody');
        const gEnd = await measure(page, '#guideBody', '#guideBody section:last-child p');
        check(tag, '驾驶指南：可滚动到最后，末段文字与底部按钮不被遮挡',
          gEnd.scrollTop + gEnd.clientH >= gEnd.scrollH - 2 &&
          (gEnd.overflow <= 1 || (gEnd.lastBottom <= gEnd.rect.bottom + 2 && gEnd.hintOpacity === 0)) &&
          Object.values(gEnd.hits).every(h => h.hit && h.inViewport && h.w >= 44 && h.h >= 44),
          { scroll: gScroll, end: gEnd });
        if (vp.shots) await page.screenshot({ path: path.join(OUTDIR, `${shotTag}__guide-bottom.png`) });
        await page.locator('#understood').click();
        await page.waitForFunction(() => !document.getElementById('guide').open, null, { timeout: 8000 });
        check(tag, '驾驶指南：准备好了按钮关闭弹窗', true);

        // 键盘 Esc 关闭指南回归
        await page.locator('#moreTools').click();
        await page.locator('#help').click();
        await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 8000 });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('guide').open, null, { timeout: 8000 });
        check(tag, '键盘 Escape 关闭驾驶指南', true);

        // 生涯章节列表（长列表）
        await page.locator('#careerButton').click();
        await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 8000 });
        await page.locator('#careerTabs button:nth-child(4)').click();
        await page.waitForTimeout(200); // scroll-state 容器查询在下一帧更新
        const cTop = await measure(page, '#careerList', '#careerList article:last-child');
        const cHintOk = cTop.overflow > 1 ? cTop.hintOpacity === 1 && /向下滚动/.test(cTop.hintText) : cTop.hintOpacity === 0;
        check(tag, '生涯章节列表：溢出提示与细滚动条样式一致', cHintOk && cTop.scrollbarWidth === 'thin' && /rgb\(109, 168, 195\)/.test(cTop.scrollbarColor) && !cTop.docOverflowX, cTop);
        if (vp.shots) await page.screenshot({ path: path.join(OUTDIR, `${shotTag}__career-top.png`) });
        const cScroll = await scrollToEnd(page, vp, '#careerList');
        const cEnd = await measure(page, '#careerList', '#careerList article:last-child');
        const hintVisible = await page.evaluate(() => { const b = document.getElementById('careerHint').getBoundingClientRect(); return b.bottom <= innerHeight + 1 && b.height > 0; });
        check(tag, '生涯章节列表：可滚动到最后，末项、提示文字与关闭按钮不被遮挡',
          cEnd.scrollTop + cEnd.clientH >= cEnd.scrollH - 2 &&
          (cEnd.overflow <= 1 || (cEnd.lastBottom <= cEnd.rect.bottom + 2 && cEnd.hintOpacity === 0)) &&
          cEnd.hits.careerClose.hit && cEnd.hits.careerClose.inViewport && cEnd.hits.careerClose.w >= 44 && hintVisible && !cEnd.docOverflowX,
          { scroll: cScroll, end: cEnd, hintVisible });
        if (vp.shots) await page.screenshot({ path: path.join(OUTDIR, `${shotTag}__career-bottom.png`) });

        // 内容未溢出时布局正常：档案摘要标签
        await page.locator('#careerTabs button:nth-child(1)').click();
        await page.waitForTimeout(100);
        const summary = await measure(page, '#careerList', '#careerList div:last-child');
        check(tag, '生涯档案（未溢出）：无滚动提示、两列网格正常',
          (summary.hintText === 'none' || summary.hintOpacity === 0) && summary.overflow <= 1 && !summary.docOverflowX && summary.hits.careerClose.hit, summary);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('career').open, null, { timeout: 8000 });
        check(tag, '键盘 Escape 关闭生涯', true);

        check(tag, '全组无页面脚本异常', errors.length === 0, errors);
      } finally { await ctx.close(); }
    }
  }
}
main().catch(e => { console.error('HARNESS ERROR ' + (e && e.stack || e)); process.exitCode = 1; })
  .finally(async () => {
    if (browser) await browser.close();
    const failed = results.filter(r => !r.ok);
    const report = {
      env, elapsedMs: Date.now() - started,
      passed: results.length - failed.length, total: results.length, failed: failed.length,
      screenshots: (function walk(d){return fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):(e.name.endsWith('.png')?[path.relative(OUTDIR,path.join(d,e.name))]:[]))})(OUTDIR).sort(),
      results,
    };
    fs.writeFileSync(path.join(OUTDIR, 'verification.json'), JSON.stringify(report, null, 2));
    console.log('SUMMARY ' + report.passed + '/' + report.total + ' passed, ' + failed.length + ' failed, ' + report.elapsedMs + 'ms');
    if (failed.length) console.log('FAILED: ' + failed.map(r => r.tag + ' ' + r.name).join(' | '));
  });
