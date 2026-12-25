// 非比赛界面优化 · 部署后精简线上验证
// 桌面 Chrome 视口模拟（非实体手机）：竖屏 375x667 / 横屏 667x375 / PC 1280x800 × 登录/未登录。
// 重点核对首页、车库、更多赛制、账号用户名区域、每日挑战；真实线上页面与真实云端 SDK/RPC。
// 只读边界：不修改真实账号资料/密码/存档/成绩；登录态仅使用测试账号 10007 界面登录并随后退出撤销临时会话。
// 运行：NODE_PATH="$(npm root -g)" node tests/nonrace-online-check.cjs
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
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/nonrace-interface-optimization/online');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true, land: false },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true, land: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false, land: false },
];
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create',
];
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const results = [];
const env = {
  date: '2026-12-25',
  liveUrl: LIVE,
  sourceSha256: sha256(fs.readFileSync(path.join(ROOT, 'overdrive.html'))),
  artifactSha256: null,
  liveHtmlSha256: null,
  liveHttpStatus: null,
  browser: null,
  viewports: VIEWPORTS.map(v => `${v.name}(${v.w}x${v.h}${v.touch ? ',触控视口模拟' : ',桌面视口'})`),
  account: ACCOUNT_NO,
  sessionTokenHashes: [],
  notes: [
    '桌面 Chrome 视口模拟，非实体手机；真实部署页面与真实云端 SDK/RPC/PostgreSQL。',
    '不点击每日开始/分享/上传/保存用户名/改涂装/选择此车，不修改真实账号资料、密码、存档或成绩。',
    '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；仅记录 token SHA-256 前 12 位，不保存明文。',
  ],
};

function check(item, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 900)));
}

async function hitInfo(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }); } catch (_) {}
  await page.waitForTimeout(50);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return { hidden: true };
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      w: Math.round(r.width), h: Math.round(r.height),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: !!top && (top === el || el.contains(top)), hitEl: top && (top.id || top.tagName || String(top.className)),
    };
  }, sel);
}

async function dialogInfo(page, sel) {
  return page.evaluate(s => {
    const el = document.querySelector(s), r = el.getBoundingClientRect();
    return {
      open: el.tagName === 'DIALOG' ? el.open : !el.hidden,
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      scrollW: el.scrollWidth, clientW: el.clientWidth,
      overflowX: el.scrollWidth > el.clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    };
  }, sel);
}

async function scan(page, scopeSel) {
  return page.evaluate(scopeSel => {
    const root = document.querySelector(scopeSel);
    const isVis = el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0;
    };
    const scoped = el => root === el || root.contains(el);
    const clipped = [], small = [], overlap = [];
    for (const el of document.querySelectorAll('button,label,span,div,p,h1,h2,h3,strong,small,b,em')) {
      if (!scoped(el) || !isVis(el)) continue;
      if ([...el.children].some(ch => ['DIV', 'P', 'SECTION', 'ARTICLE', 'FORM', 'TABLE'].includes(ch.tagName) && ch.textContent.trim())) continue;
      const cs = getComputedStyle(el);
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0)) continue;
      if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.whiteSpace === 'nowrap')) {
        clipped.push({ id: el.id || String(el.className).slice(0, 24), text: el.textContent.trim().slice(0, 30) });
      }
    }
    for (const el of document.querySelectorAll('button,input')) {
      if (!scoped(el) || !isVis(el) || el.id === 'dailyGhostConsent') continue;
      if (el.offsetWidth < 44 || el.offsetHeight < 44) small.push({ id: el.id || el.tagName, w: el.offsetWidth, h: el.offsetHeight });
    }
    const buttons = [...document.querySelectorAll('button')].filter(b => scoped(b) && isVis(b));
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      if (Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 1 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 1) {
        overlap.push({ a: a.id || a.textContent.trim().slice(0, 12), b: b.id || b.textContent.trim().slice(0, 12) });
      }
    }
    return { clipped, small, overlap };
  }, scopeSel);
}

async function clickSafe(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 8000 });
  if (vp.touch) await loc.tap({ timeout: 10000 }); else await loc.click({ timeout: 10000 });
  await page.waitForTimeout(70);
}

(async () => {
  const t0 = Date.now();
  const artPath = path.join(ROOT, '.deploy-overdrive/index.html');
  const artBuf = fs.readFileSync(artPath);
  env.artifactSha256 = sha256(artBuf);
  const resp = await fetch(LIVE, { redirect: 'follow' });
  env.liveHttpStatus = resp.status;
  const liveBuf = Buffer.from(await resp.text());
  env.liveHtmlSha256 = sha256(liveBuf);
  env.liveHtmlBytes = liveBuf.length;
  check('部署版本：线上 HTTP 200 且 HTML 与压缩产物字节一致',
    env.liveHttpStatus === 200 && liveBuf.equals(artBuf),
    { status: env.liveHttpStatus, bytes: env.liveHtmlBytes, artifact: env.artifactSha256, live: env.liveHtmlSha256 });

  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
  env.browser = `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless (视口模拟，非实体手机)`;
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
        const stateTag = loggedIn ? 'in' : 'out';
        const playerKey = `NONRACE_ONLINE_${vp.key.toUpperCase()}_${stateTag}_01`;
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
        });
        await ctx.addInitScript(key => {
          try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
        }, playerKey);
        const page = await ctx.newPage();
        page.setDefaultTimeout(45000);
        const errors = [], rpcCalls = [], restUrls = [];
        page.on('pageerror', e => errors.push(String(e && e.message || e)));
        page.on('request', r => {
          const u = r.url();
          if (u.startsWith(ORIGIN)) {
            const m = u.match(/\/rpc\/([A-Za-z0-9_]+)/);
            if (m) rpcCalls.push(m[1]);
            if (u.includes('/rest/v1/')) restUrls.push(u.replace(ORIGIN, ''));
          }
        });
        const shot = async name => page.screenshot({ path: path.join(SHOTS, `${vp.key}-${stateTag}-${name}.png`) });
        let logged = false;
        let tokenHash = null;
        try {
          const tNav = Date.now();
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForFunction(() => !!window.OD && !document.getElementById('accountButton').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 60000 });
          await page.waitForTimeout(200);
          const home = await page.evaluate(() => ({
            sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
            course: document.getElementById('courseName').textContent.trim(),
            steps: document.querySelectorAll('#steps i').length,
            label: document.getElementById('accountLabel').textContent,
            docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
          }));
          const hitA = await hitInfo(page, '#accountButton'), hitD = await hitInfo(page, '#dailyButton');
          check(`${tag} 首页：SDK 就绪、六图起点、入口可见、无横向溢出`,
            home.sdk && home.course === '夜港高架' && home.steps === 6 && home.label === '账号' &&
            !home.docOverflowX && hitA.hit && hitD.hit && errors.length === 0,
            { readyMs: Date.now() - tNav, home, hitA, hitD, errors });
          await clickSafe(page, vp, '#next');
          const nextCourse = await page.evaluate(() => document.getElementById('courseName').textContent.trim());
          check(`${tag} 首页：地图切换正常`, nextCourse === '落日海湾', { nextCourse });
          await shot('home');

          // 车库
          await clickSafe(page, vp, '#garageButton');
          await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 10000 });
          const garage = await page.evaluate(() => {
            const sw = [...document.querySelectorAll('#paintList button,#flameList button')]
              .filter(b => !b.hidden && getComputedStyle(b).display !== 'none');
            return {
              count: sw.length,
              minW: Math.min(...sw.map(b => b.offsetWidth)), minH: Math.min(...sw.map(b => b.offsetHeight)),
              model: document.getElementById('modelName').textContent.trim(),
              docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
            };
          });
          const leaveHit = await hitInfo(page, '#leaveGarage');
          const gScan = await scan(page, '#garage');
          check(`${tag} 车库：涂装/尾焰色块 ≥44px、返回可达、无裁切重叠或横向溢出`,
            garage.count >= 8 && garage.minW >= 44 && garage.minH >= 44 && garage.model.length > 0 && !garage.docOverflowX &&
            leaveHit.hit && gScan.clipped.length === 0 && gScan.small.length === 0 && gScan.overlap.length === 0,
            { garage, leaveHit, scan: gScan });
          await shot('garage');
          await clickSafe(page, vp, '#leaveGarage');
          await page.waitForFunction(() => document.getElementById('garage').hidden, null, { timeout: 8000 });

          // 更多赛制
          await clickSafe(page, vp, '#moreModes');
          await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
          const modes = await page.evaluate(() => ({
            cards: document.querySelectorAll('#modes .modeCard').length,
            pathLen: (document.getElementById('forestPreview').getAttribute('d') || '').length,
            details: document.getElementById('descentDetails').textContent.trim(),
          }));
          const modesInfo = await dialogInfo(page, '#modes');
          const modesHits = { close: await hitInfo(page, '#modesClose'), descent: await hitInfo(page, '#descentStart') };
          const mScan = await scan(page, '#modes');
          check(`${tag} 更多赛制：四卡分组、雾岭预览与按钮可达、无溢出裁切`,
            modes.cards === 4 && modes.pathLen > 20 && /4\.63 km/.test(modes.details) &&
            modesInfo.open && modesInfo.inViewport && !modesInfo.overflowX && !modesInfo.docOverflowX &&
            modesHits.close.hit && modesHits.descent.hit && mScan.clipped.length === 0 && mScan.small.length === 0 && mScan.overlap.length === 0,
            { modes, modesInfo, modesHits, scan: mScan });
          await shot('modes');
          await page.locator('#modesClose').click();
          await page.waitForFunction(() => !document.getElementById('modes').open, null, { timeout: 5000 });

          // 每日挑战
          await clickSafe(page, vp, '#dailyButton');
          await page.waitForFunction(() => {
            const p = document.getElementById('dailyPreview'), meta = document.getElementById('dailyMeta')?.textContent || '';
            return p && !p.hidden && !/正在/.test(meta) && !/正在读取排行榜/.test(document.getElementById('dailyList')?.textContent || '');
          }, null, { timeout: 30000 });
          const daily = await page.evaluate(() => {
            const q = id => document.getElementById(id);
            const code = q('dailyCode'), svg = q('dailyPreview').querySelector('svg');
            const range = document.createRange(); range.selectNodeContents(code);
            const tops = [];
            for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0 && !tops.some(t => Math.abs(t - r.top) < 2)) tops.push(r.top);
            const sv = svg.getBoundingClientRect();
            return {
              code: code.textContent, lines: tops.length,
              svgW: Math.round(sv.width), svgH: Math.round(sv.height),
              meta: q('dailyMeta').textContent,
              consentHidden: q('dailyGhostConsentWrap').hidden,
            };
          });
          const dailyInfo = await dialogInfo(page, '#daily');
          const dailyHits = { close: await hitInfo(page, '#dailyClose'), start: await hitInfo(page, '#dailyStart'), share: await hitInfo(page, '#dailyShare') };
          const dScan = await scan(page, '#daily');
          check(`${tag} 每日挑战：赛题预览清晰、地图码/里程同行（横屏）、按钮可达、无遮挡溢出`,
            /R1-000LFVQ/.test(daily.code) && daily.lines === 1 &&
            daily.svgW >= (vp.land ? 40 : 64) && daily.svgH >= (vp.land ? 40 : 64) &&
            dailyInfo.open && dailyInfo.inViewport && !dailyInfo.overflowX && !dailyInfo.docOverflowX &&
            dailyHits.close.hit && dailyHits.start.hit && dailyHits.share.hit &&
            dailyHits.close.h >= 44 && dailyHits.start.h >= 44 && dailyHits.share.h >= 44 &&
            dScan.clipped.length === 0 && dScan.small.length === 0 && dScan.overlap.length === 0 &&
            daily.consentHidden === true,
            { daily, dailyInfo, dailyHits, scan: dScan });
          await shot('daily');
          await page.locator('#dailyClose').click();
          await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });

          // 账号与用户名区域
          await clickSafe(page, vp, '#accountButton');
          await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
          if (!loggedIn) {
            const tabs = [];
            for (const [tab, pane, btn] of [['acTabLogin', 'acPaneLogin', 'acLogin'], ['acTabCreate', 'acPaneCreate', 'acCreate'], ['acTabRecover', 'acPaneRecover', 'acRecover']]) {
              await clickSafe(page, vp, '#' + tab);
              tabs.push({ tab, pane: await page.locator('#' + pane).isVisible(), btn: await hitInfo(page, '#' + btn) });
            }
            const accInfo = await dialogInfo(page, '#account');
            const aScan = await scan(page, '#account');
            check(`${tag} 账号未登录：三标签切换、入口可达、无裁切溢出`,
              tabs.every(x => x.pane && x.btn.hit && x.btn.h >= 44) && accInfo.open && accInfo.inViewport &&
              !accInfo.overflowX && !accInfo.docOverflowX && aScan.clipped.length === 0 && aScan.small.length === 0 && aScan.overlap.length === 0,
              { tabs, accInfo, scan: aScan });
            await shot('account');
          } else {
            await page.selectOption('#acLoginType', 'ACCOUNT_NO');
            await page.fill('#acIdentity', String(ACCOUNT_NO));
            await page.fill('#acCode', PASSWORD);
            await page.locator('#acLogin').click();
            await page.waitForFunction(no => {
              const meta = document.getElementById('accountMeta')?.textContent || '';
              const prof = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
              const sess = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
              return meta.startsWith('已登录') && prof && prof.account_no === no && sess && typeof sess.token === 'string' && sess.token.length > 0;
            }, ACCOUNT_NO, { timeout: 25000 });
            logged = true;
            const rawToken = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || '');
            tokenHash = sha256(rawToken).slice(0, 12);
            if (!env.sessionTokenHashes.includes(tokenHash)) env.sessionTokenHashes.push(tokenHash);
            await page.waitForTimeout(200);
            const acc = await page.evaluate(() => {
              const q = id => document.getElementById(id);
              const r = el => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
              const inp = q('acNewName'), btn = q('acSetName'), my = q('acMyName');
              return {
                meta: q('accountMeta').textContent, myNo: q('acMyNo').textContent, myName: my.textContent,
                myNameClip: my.scrollWidth > my.clientWidth + 1,
                inputVal: inp.value, inputRect: r(inp), btnRect: r(btn),
                btnFont: getComputedStyle(btn).fontSize, btnPad: getComputedStyle(btn).paddingInline,
                inputScroll: inp.scrollWidth - inp.clientWidth,
                dlgRect: r(q('account')),
              };
            });
            const accInfo = await dialogInfo(page, '#account');
            const aScan = await scan(page, '#account');
            const inpHit = await hitInfo(page, '#acNewName'), btnHit = await hitInfo(page, '#acSetName'), closeHit = await hitInfo(page, '#accountClose');
            check(`${tag} 账号登录态：用户名区域布局合理、长用户名可查看、保存按钮可点击`,
              acc.meta.includes(String(ACCOUNT_NO)) && acc.myNo === String(ACCOUNT_NO) && acc.myName.length > 0 &&
              !acc.myNameClip && acc.inputVal === acc.myName && inpHit.hit && btnHit.hit && closeHit.hit &&
              inpHit.h >= 44 && btnHit.h >= 44 && acc.btnRect.w <= 110 &&
              acc.inputRect.right <= acc.btnRect.x + 1 &&
              acc.inputRect.x >= acc.dlgRect.x - 1 && acc.btnRect.right <= acc.dlgRect.right + 1 &&
              acc.inputScroll <= 40 && accInfo.inViewport && !accInfo.overflowX && !accInfo.docOverflowX &&
              aScan.clipped.length === 0 && aScan.small.length === 0 && aScan.overlap.length === 0,
              { acc, accInfo, inpHit, btnHit, closeHit, scan: aScan, tokenSha256Prefix: tokenHash });
            await shot('account');
            await page.locator('#account .dailyActions').evaluate(el => { el.scrollTop = el.scrollHeight; });
            await page.waitForTimeout(80);
            const bottom = {};
            for (const id of ['acUpload', 'acRestore', 'acRefreshSync', 'acExport', 'acLogout']) bottom[id] = await hitInfo(page, '#' + id);
            check(`${tag} 账号登录态：底部同步/退出操作可达`,
              Object.values(bottom).every(x => x.hit && x.h >= 44 && x.w >= 44), bottom);
            // 登录态每日挑战：公开影子授权区可见且复选框样式一致（只读检查，不点击开始/分享）
            await page.locator('#accountClose').click();
            await page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
            await clickSafe(page, vp, '#dailyButton');
            await page.waitForFunction(() => {
              const p = document.getElementById('dailyPreview'), meta = document.getElementById('dailyMeta')?.textContent || '';
              return p && !p.hidden && !/正在/.test(meta) && !/正在读取排行榜/.test(document.getElementById('dailyList')?.textContent || '');
            }, null, { timeout: 30000 });
            const consent = await page.evaluate(() => {
              const wrap = document.getElementById('dailyGhostConsentWrap'), cb = document.getElementById('dailyGhostConsent');
              const r = cb.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
              return {
                label: document.getElementById('accountLabel').textContent,
                hidden: wrap.hidden, wrapH: Math.round(wr.height),
                cbW: Math.round(r.width), cbH: Math.round(r.height),
                appearance: getComputedStyle(cb).appearance,
                manageHidden: document.getElementById('dailyGhostManage').hidden,
              };
            });
            const manageHit = consent.manageHidden ? null : await hitInfo(page, '#dailyGhostManage');
            const dInfo2 = await dialogInfo(page, '#daily');
            check(`${tag} 登录后每日挑战：公开影子授权区显示、24px 勾选框与入口可见、无溢出`,
              consent.label === '已登录' && !consent.hidden && consent.wrapH >= 44 &&
              consent.cbW >= 24 && consent.cbH >= 24 && consent.appearance === 'none' &&
              !consent.manageHidden && manageHit && manageHit.hit && manageHit.h >= 44 &&
              dInfo2.inViewport && !dInfo2.overflowX && !dInfo2.docOverflowX,
              { consent, manageHit, dInfo2 });
            await page.locator('#dailyClose').click();
            await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });
          }
          const writes = rpcCalls.filter(x => FORBIDDEN_WRITES.includes(x));
          check(`${tag} 无写类 RPC、无页面异常`, writes.length === 0 && errors.length === 0,
            { rpcCalls, restPaths: restUrls.length, writes, errors });
        } finally {
          if (logged) {
            try {
              if (!(await page.evaluate(() => document.getElementById('account').open))) {
                await clickSafe(page, vp, '#accountButton');
                await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
              }
              await page.locator('#acLogout').click();
              await page.waitForFunction(() => !localStorage.getItem('nightshift-account-session') && (document.getElementById('accountMeta')?.textContent || '').startsWith('未登录'), null, { timeout: 15000 });
              check(`${tag} 退出并撤销临时会话`, true, { tokenSha256Prefix: tokenHash });
            } catch (e) { check(`${tag} 退出并撤销临时会话`, false, String(e && e.message || e)); }
          }
          await ctx.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  const passed = results.filter(r => r.ok).length;
  const report = { ...env, elapsedMs: Date.now() - t0, passed, total: results.length, results };
  fs.writeFileSync(path.join(OUTDIR, 'online-check.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nSUMMARY ${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  process.exitCode = passed === results.length ? 0 : 1;
})();
