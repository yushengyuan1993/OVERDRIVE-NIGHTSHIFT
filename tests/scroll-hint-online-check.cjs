// 非比赛界面滚动提示修复 · 部署后精简线上验证
// 桌面 Chrome（Playwright headless）视口模拟竖屏 375x667 / 短屏 320x568 / 横屏 667x375 / PC 1280x800 × 登录/未登录。
// 真实线上页面与云端 SDK/RPC；登录态仅用测试账号 10007 界面登录并随后界面退出撤销临时会话。
// 只读边界：不修改真实账号资料/密码/存档/成绩，不启动比赛，不点击分享/上传/保存用户名。
'use strict';
const crypto = require('crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const LIVE = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ORIGIN = 'https://overdrive-nightshift-63026.app.workbuddy.host';
const ACCOUNT_NO = 10007;
const PASSWORD = 'H6FBx8';
const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/scroll-hint-verification/online');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true },
  { key: 's320', name: '短屏320x568', w: 320, h: 568, touch: true },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create',
];
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const results = [];
let browser, started;
const env = {
  liveUrl: LIVE,
  browser: null,
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面）'}`),
  account: ACCOUNT_NO,
  sessionTokenHashes: [],
  notes: [
    '桌面 Chrome 视口模拟，非实体手机；真实线上页面与真实云 SDK/RPC。',
    '仅用测试账号 10007 界面登录并随后界面退出；不修改真实账号资料、密码、存档或成绩。',
    '仅记录临时会话 token 的 SHA-256 前 12 位，不保存明文；不启动比赛、不提交成绩。',
  ],
};
function check(tag, name, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ tag, name, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + tag + '] ' + name + (ok ? '' : ' :: ' + d.slice(0, 700)));
}
async function hitInfo(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 6000 }); } catch (_) {}
  await page.waitForTimeout(40);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return { hidden: true };
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { w: Math.round(r.width), h: Math.round(r.height), hit: !!top && (top === el || el.contains(top)),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 };
  }, sel);
}
const measure = (page, sel, lastSel) => page.evaluate(({ sel, lastSel }) => {
  const e = document.querySelector(sel), cs = getComputedStyle(e), after = getComputedStyle(e, '::after');
  const r = e.getBoundingClientRect(), last = document.querySelector(lastSel), lr = last ? last.getBoundingClientRect() : null;
  const hit = id => {
    const b = document.getElementById(id).getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { hit: !!top && (top.id === id || document.getElementById(id).contains(top)),
      w: Math.round(b.width), h: Math.round(b.height),
      inViewport: b.top >= -1 && b.bottom <= innerHeight + 1 && b.left >= -1 && b.right <= innerWidth + 1 };
  };
  return {
    clientH: e.clientHeight, scrollH: e.scrollHeight, scrollTop: e.scrollTop, overflow: e.scrollHeight - e.clientHeight,
    scrollbarWidth: cs.scrollbarWidth, scrollbarColor: cs.scrollbarColor,
    hintOpacity: Number(after.opacity), hintText: after.content,
    rectBottom: Math.round(r.bottom), lastBottom: lr ? Math.round(lr.bottom) : null,
    hits: Object.fromEntries(sel === '#guideBody' ? [['understood', hit('understood')], ['guideMix', hit('guideMix')]] : [['careerClose', hit('careerClose')]]),
    docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
  };
}, { sel, lastSel });
async function scrollToEnd(page, vp, sel) {
  const box = await page.locator(sel).boundingBox();
  if (vp.touch) {
    const x = box.x + box.width / 2, y = box.y + box.height * 0.8;
    const lift = Math.min(box.height * 0.65, 260);
    for (let k = 0; k < 7; k++) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - lift * i / 10 }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.waitForTimeout(140);
      const done = await page.evaluate(s => { const e = document.querySelector(s); return e.scrollTop + e.clientHeight >= e.scrollHeight - 2; }, sel);
      if (done) break;
    }
  } else {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let k = 0; k < 10; k++) {
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(60);
      const done = await page.evaluate(s => { const e = document.querySelector(s); return e.scrollTop + e.clientHeight >= e.scrollHeight - 2; }, sel);
      if (done) break;
    }
  }
  await page.waitForTimeout(120);
  return page.evaluate(s => { const e = document.querySelector(s); return { top: e.scrollTop, max: e.scrollHeight - e.clientHeight }; }, sel);
}

(async () => {
  started = Date.now();
  const artBuf = fs.readFileSync(path.join(ROOT, '.deploy-overdrive/index.html'));
  env.artifactSha256 = sha256(artBuf);
  const resp = await fetch(LIVE, { redirect: 'follow' });
  env.liveHttpStatus = resp.status;
  const liveBuf = Buffer.from(await resp.text());
  env.liveHtmlSha256 = sha256(liveBuf);
  env.liveHtmlBytes = liveBuf.length;
  check('部署', '线上 HTTP 200 且与压缩产物字节一致',
    resp.status === 200 && liveBuf.equals(artBuf),
    { status: resp.status, bytes: liveBuf.length, sha256: env.liveHtmlSha256 });

  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
  env.browser = `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless（视口模拟，非实体手机）`;
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.key}/${loggedIn ? '登录' : '未登录'}`;
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
        });
        await ctx.addInitScript(key => {
          try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
        }, `SCROLL_HINT_ONLINE_${vp.key}_${loggedIn ? 'IN' : 'OUT'}_01`);
        const page = await ctx.newPage();
        page.setDefaultTimeout(45000);
        const errors = [], rpcCalls = [];
        page.on('pageerror', e => errors.push(String(e && e.message || e)));
        page.on('request', r => {
          const m = r.url().match(/\/rpc\/([A-Za-z0-9_]+)/);
          if (r.url().startsWith(ORIGIN) && m) rpcCalls.push(m[1]);
        });
        let logged = false, tokenHash = null;
        try {
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForFunction(() => !!window.OD && !document.getElementById('accountButton').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 60000 });
          const home = await page.evaluate(() => ({
            sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
            course: document.getElementById('courseName').textContent.trim(),
            steps: document.querySelectorAll('#steps i').length,
            label: document.getElementById('accountLabel').textContent.trim(),
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          }));
          const hits = {};
          for (const id of ['start', 'trial', 'moreModes', 'careerButton', 'garageButton', 'mapBook', 'dailyButton', 'accountButton']) hits[id] = await hitInfo(page, '#' + id);
          check(tag, '首页：云 SDK 就绪、六图起点、入口可达、无横向溢出',
            home.sdk && home.course === '夜港高架' && home.steps === 6 && home.label === '账号' && !home.overflowX &&
            Object.values(hits).every(h => h.hit && h.w >= 44 && h.h >= 44),
            { home, hits });
          await page.locator('#next').click();
          const nextCourse = await page.evaluate(() => document.getElementById('courseName').textContent.trim());
          await page.locator('#prev').click();
          check(tag, '首页选图切换正常', nextCourse === '落日海湾', { nextCourse });

          // 登录态（仅 10007 界面登录，不改任何资料）
          if (loggedIn) {
            await page.locator('#accountButton').click();
            await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
            await page.fill('#acIdentity', String(ACCOUNT_NO));
            await page.fill('#acCode', PASSWORD);
            await page.locator('#acLogin').click();
            await page.waitForFunction(no => document.getElementById('accountLabel').textContent.includes('已登录') &&
              document.getElementById('acMyNo').textContent === String(no), ACCOUNT_NO, { timeout: 25000 });
            logged = true;
            const rawToken = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || '');
            tokenHash = sha256(rawToken).slice(0, 12);
            if (!env.sessionTokenHashes.includes(tokenHash)) env.sessionTokenHashes.push(tokenHash);
            check(tag, '测试账号 10007 界面登录成功（未修改资料/密码/存档/成绩）', true, { tokenSha256Prefix: tokenHash });
            await page.locator('#accountClose').click();
            await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
          }

          // 驾驶指南
          await page.locator('#moreTools').click();
          await page.waitForFunction(() => document.getElementById('help').offsetWidth > 0, null, { timeout: 8000 });
          await page.locator('#help').click();
          await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 10000 });
          await page.waitForTimeout(180);
          const gTop = await measure(page, '#guideBody', '#guideBody section:last-child p');
          const gHintOk = gTop.overflow > 1 ? gTop.hintOpacity === 1 && /向下滚动/.test(gTop.hintText) : gTop.hintOpacity === 0;
          check(tag, '驾驶指南：溢出提示可辨、细滚动条样式、无横向溢出',
            gHintOk && gTop.scrollbarWidth === 'thin' && /rgb\(109, 168, 195\)/.test(gTop.scrollbarColor) && !gTop.docOverflowX, gTop);
          await page.screenshot({ path: path.join(SHOTS, `${vp.key}-${loggedIn ? 'in' : 'out'}-guide-top.png`) });
          const gScroll = await scrollToEnd(page, vp, '#guideBody');
          const gEnd = await measure(page, '#guideBody', '#guideBody section:last-child p');
          check(tag, '驾驶指南：可滚动到底、末段文字与底部按钮不被遮挡',
            gEnd.scrollTop + gEnd.clientH >= gEnd.scrollH - 2 &&
            (gEnd.overflow <= 1 || (gEnd.lastBottom <= gEnd.rectBottom + 2 && gEnd.hintOpacity === 0)) &&
            Object.values(gEnd.hits).every(h => h.hit && h.inViewport && h.w >= 44 && h.h >= 44),
            { scroll: gScroll, end: gEnd });
          await page.screenshot({ path: path.join(SHOTS, `${vp.key}-${loggedIn ? 'in' : 'out'}-guide-bottom.png`) });
          await page.locator('#understood').click();
          await page.waitForFunction(() => !document.getElementById('guide').open, null, { timeout: 8000 });

          // 生涯章节列表
          await page.locator('#careerButton').click();
          await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 10000 });
          await page.locator('#careerTabs button:nth-child(4)').click();
          await page.waitForTimeout(180);
          const cTop = await measure(page, '#careerList', '#careerList article:last-child');
          const cHintOk = cTop.overflow > 1 ? cTop.hintOpacity === 1 && /向下滚动/.test(cTop.hintText) : cTop.hintOpacity === 0;
          check(tag, '生涯章节：溢出提示可辨、细滚动条样式、无横向溢出',
            cHintOk && cTop.scrollbarWidth === 'thin' && /rgb\(109, 168, 195\)/.test(cTop.scrollbarColor) && !cTop.docOverflowX, cTop);
          await page.screenshot({ path: path.join(SHOTS, `${vp.key}-${loggedIn ? 'in' : 'out'}-career-top.png`) });
          const cScroll = await scrollToEnd(page, vp, '#careerList');
          const cEnd = await measure(page, '#careerList', '#careerList article:last-child');
          const hintTextVisible = await page.evaluate(() => {
            const b = document.getElementById('careerHint').getBoundingClientRect();
            return b.height > 0 && b.bottom <= innerHeight + 1;
          });
          check(tag, '生涯章节：可滚动到底、末项/底部文字/关闭按钮不被遮挡',
            cEnd.scrollTop + cEnd.clientH >= cEnd.scrollH - 2 &&
            (cEnd.overflow <= 1 || (cEnd.lastBottom <= cEnd.rectBottom + 2 && cEnd.hintOpacity === 0)) &&
            cEnd.hits.careerClose.hit && cEnd.hits.careerClose.inViewport && cEnd.hits.careerClose.w >= 44 && hintTextVisible && !cEnd.docOverflowX,
            { scroll: cScroll, end: cEnd, hintTextVisible });
          await page.screenshot({ path: path.join(SHOTS, `${vp.key}-${loggedIn ? 'in' : 'out'}-career-bottom.png`) });
          await page.locator('#careerTabs button:nth-child(1)').click();
          await page.waitForTimeout(100);
          const summary = await measure(page, '#careerList', '#careerList div:last-child');
          check(tag, '生涯档案（未溢出）：无滚动提示、布局正常',
            (summary.hintText === 'none' || summary.hintOpacity === 0) && summary.overflow <= 1 && !summary.docOverflowX && summary.hits.careerClose.hit, summary);
          await page.locator('#careerClose').click();
          await page.waitForFunction(() => !document.getElementById('career').open, null, { timeout: 8000 });

          // 键盘与原有操作回归
          await page.locator('#moreTools').click();
          await page.locator('#help').click();
          await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 8000 });
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.getElementById('guide').open, null, { timeout: 8000 });
          check(tag, '键盘 Escape 关闭指南、首页入口仍可达', !!(await hitInfo(page, '#start')).hit, { errors });
          const writes = rpcCalls.filter(x => FORBIDDEN_WRITES.includes(x));
          check(tag, '无写类 RPC、无页面脚本异常', writes.length === 0 && errors.length === 0, { rpcCalls, writes, errors });
        } finally {
          if (logged) {
            try {
              if (!(await page.evaluate(() => document.getElementById('account').open))) {
                await page.locator('#accountButton').click();
                await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
              }
              await page.locator('#acLogout').click();
              await page.waitForFunction(() => !localStorage.getItem('nightshift-account-session') &&
                (document.getElementById('accountMeta')?.textContent || '').startsWith('未登录'), null, { timeout: 15000 });
              check(tag, '退出并撤销临时会话', true, { tokenSha256Prefix: tokenHash });
            } catch (e) { check(tag, '退出并撤销临时会话', false, String(e && e.message || e)); }
          }
          await ctx.close();
        }
      }
    }
  } finally { await browser.close(); }
  const passed = results.filter(r => r.ok).length;
  const report = { ...env, elapsedMs: Date.now() - started, passed, total: results.length, failed: results.length - passed,
    screenshots: fs.readdirSync(SHOTS).filter(f => f.endsWith('.png')).sort(), results };
  fs.writeFileSync(path.join(OUTDIR, 'online-check.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nSUMMARY ${passed}/${results.length} passed, ${report.failed} failed, ${(report.elapsedMs / 1000).toFixed(1)}s`);
  process.exitCode = passed === results.length ? 0 : 1;
})();
