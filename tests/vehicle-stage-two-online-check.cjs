// 上海 · 浦江破晓第一阶段 + 赛车升级第二阶段 · 部署后精简线上验证
// 桌面 Chrome 视口模拟（非实体手机）：竖屏 375x667 / 横屏 667x375 / PC 1280x800 × 登录/未登录。
// 覆盖：线上 HTML 与压缩产物一致、上海/雾岭单程入口、八款赛车与新车本地选用、基本布局与登录态。
// 只读边界：不修改真实账号资料/密码/云端存档/成绩；登录态仅使用测试账号 10007 界面登录并随后界面退出撤销临时会话。
// 本地车库选用只写入当前隔离浏览器上下文的 localStorage，不点击上传/保存云端，不启动每日挑战或提交成绩。
// 运行：NODE_PATH="$(npm root -g)" node tests/vehicle-stage-two-online-check.cjs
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
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/online');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true, land: false },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true, land: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false, land: false },
];
const FLEET = [['A01', '白昼'], ['S02', '赤焰'], ['D03', '幻影'], ['N04', '雷霆'], ['X05', '极光'], ['Z06', '奇点'], ['L07', '流岚'], ['V08', '远航']];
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
    '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；仅记录 token SHA-256 前 12 位，不保存明文。',
    '不点击上传/恢复/保存用户名/改密码/每日开始/分享/提交成绩；上海单程仅启动、暂停、退出，未冲线。',
    '车库八车与两款新车选用仅写入隔离浏览器上下文的 localStorage，不上传云端、不修改真实账号存档。',
  ],
};

function check(item, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 900)));
}
const safeErr = e => ({ error: String(e && e.message || e).slice(0, 500) });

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

async function clickSafe(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 8000 });
  if (vp.touch) await loc.tap({ timeout: 10000 }); else await loc.click({ timeout: 10000 });
  await page.waitForTimeout(80);
}

async function waitReady(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('dailyButton');
    return !!window.OD && d && !d.hidden;
  }, null, { timeout: 60000 });
  await page.waitForFunction(() => {
    const a = document.getElementById('accountButton');
    return !!a && !a.hidden;
  }, null, { timeout: 45000 });
}

async function openAccount(s) {
  if (!(await s.page.evaluate(() => document.getElementById('account').open))) {
    const hit = await hitInfo(s.page, '#accountButton');
    if (!hit.hit) throw new Error('accountButton not hit: ' + JSON.stringify(hit));
    await clickSafe(s.page, s.vp, '#accountButton');
    await s.page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
  }
  await s.page.waitForTimeout(120);
}
async function closeAccount(s) {
  if (await s.page.evaluate(() => document.getElementById('account').open)) {
    await s.page.locator('#accountClose').click();
    await s.page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
  }
}
async function uiLogin(s) {
  await openAccount(s);
  await s.page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await s.page.fill('#acIdentity', String(ACCOUNT_NO));
  await s.page.fill('#acCode', PASSWORD);
  await s.page.locator('#acLogin').click();
  await s.page.waitForFunction(no => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    const sess = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
    return m.startsWith('已登录') && p && p.account_no === no && sess && typeof sess.token === 'string' && sess.token.length > 0;
  }, ACCOUNT_NO, { timeout: 25000 });
  await s.page.waitForTimeout(150);
  const info = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    inHidden: document.getElementById('accountLoggedIn').hidden,
    outHidden: document.getElementById('accountLoggedOut').hidden,
    myNo: document.getElementById('acMyNo').textContent,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
    token: JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null,
  }));
  const tokenHash = info.token ? sha256(info.token).slice(0, 12) : null;
  if (tokenHash && !env.sessionTokenHashes.includes(tokenHash)) env.sessionTokenHashes.push(tokenHash);
  delete info.token;
  return { info, tokenHash };
}
async function uiLogout(s) {
  await openAccount(s);
  await s.page.locator('#acLogout').click();
  await s.page.waitForFunction(() => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    return m.startsWith('未登录') && !localStorage.getItem('nightshift-account-session') && !localStorage.getItem('nightshift-account-profile');
  }, null, { timeout: 15000 });
  const out = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
  }));
  await closeAccount(s);
  return out;
}

(async () => {
  const t0 = Date.now();
  const artPath = path.join(ROOT, '.deploy-overdrive/index.html');
  const artBuf = fs.readFileSync(artPath);
  env.artifactSha256 = sha256(artBuf);
  const resp = await fetch(LIVE, { redirect: 'follow' });
  env.liveHttpStatus = resp.status;
  const liveBuf = Buffer.from(await resp.arrayBuffer());
  env.liveHtmlSha256 = sha256(liveBuf);
  env.liveHtmlBytes = liveBuf.length;
  check('部署版本：线上 HTTP 200 且 HTML 与压缩部署产物逐字节一致',
    env.liveHttpStatus === 200 && liveBuf.equals(artBuf),
    { status: env.liveHttpStatus, bytes: env.liveHtmlBytes, artifact: env.artifactSha256, live: env.liveHtmlSha256 });

  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
  env.browser = `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless (视口模拟，非实体手机)`;
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
        const stateTag = loggedIn ? 'in' : 'out';
        const playerKey = `VEHICLE_STAGE2_ONLINE_${vp.key.toUpperCase()}_${stateTag}_01`;
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
        });
        await ctx.addInitScript(key => {
          try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
        }, playerKey);
        const page = await ctx.newPage();
        page.setDefaultTimeout(45000);
        const errors = [], rpcCalls = [];
        page.on('pageerror', e => errors.push(String(e && e.message || e)));
        page.on('request', r => {
          const u = r.url();
          if (u.startsWith(ORIGIN)) {
            const m = u.match(/\/rpc\/([A-Za-z0-9_]+)/);
            if (m) rpcCalls.push(m[1]);
          }
        });
        const shot = name => page.screenshot({ path: path.join(SHOTS, `${vp.key}-${stateTag}-${name}.png`) });
        let logged = false;
        try {
          const tNav = Date.now();
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          const readyMs = Date.now() - tNav;
          const home = await page.evaluate(() => ({
            sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
            course: document.getElementById('courseName').textContent.trim(),
            steps: document.querySelectorAll('#steps i').length,
            label: document.getElementById('accountLabel').textContent.trim(),
            homeVisible: !document.getElementById('home').hidden,
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          const hGarage = await hitInfo(page, '#garageButton'), hModes = await hitInfo(page, '#moreModes'), hAccount = await hitInfo(page, '#accountButton');
          check(`${tag} 首页：SDK 就绪、夜港高架起点、车库/更多赛制/账号入口可达、无横向溢出`,
            home.sdk && home.course === '夜港高架' && home.steps === 6 && home.homeVisible && home.docOverflowX &&
            hGarage.hit && hGarage.h >= 44 && hModes.hit && hModes.h >= 44 && hAccount.hit && hAccount.h >= 44 && errors.length === 0,
            { readyMs, home, hGarage, hModes, hAccount, errors });
          await shot('home');

          // 登录/未登录账号面板（只读，不修改资料）
          if (!loggedIn) {
            await openAccount({ page, vp });
            const acc = await page.evaluate(() => ({
              meta: document.getElementById('accountMeta').textContent,
              label: document.getElementById('accountLabel').textContent,
              outHidden: document.getElementById('accountLoggedOut').hidden,
              inHidden: document.getElementById('accountLoggedIn').hidden,
              hasSession: !!localStorage.getItem('nightshift-account-session'),
            }));
            const aInfo = await dialogInfo(page, '#account');
            const aHit = await hitInfo(page, '#acLogin');
            check(`${tag} 未登录账号入口：显示未登录、无会话、面板不溢出、登录按钮可达`,
              /未登录 · 离线游玩不受影响/.test(acc.meta) && acc.label === '账号' && acc.outHidden === false && acc.inHidden === true &&
              acc.hasSession === false && aInfo.open && aInfo.inViewport && !aInfo.overflowX && !aInfo.docOverflowX &&
              aHit.hit && aHit.h >= 44,
              { acc, aInfo, aHit });
            await closeAccount({ page });
          } else {
            const { info: acc, tokenHash } = await uiLogin({ page, vp });
            logged = true;
            const aInfo = await dialogInfo(page, '#account');
            check(`${tag} 测试账号 10007 界面登录：显示已登录/编号 10007、面板不溢出`,
              acc.meta.startsWith('已登录') && acc.meta.includes('编号 10007') && acc.label === '已登录' &&
              acc.inHidden === false && acc.outHidden === true && acc.myNo === '10007' && acc.hasSession &&
              !!tokenHash && aInfo.open && aInfo.inViewport && !aInfo.overflowX && !aInfo.docOverflowX,
              { acc, aInfo, tokenHash });
            await shot('account');
            await closeAccount({ page });
          }

          // 上海 / 雾岭单程入口
          await clickSafe(page, vp, '#moreModes');
          await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 10000 });
          const opts = await page.evaluate(() => [...document.querySelectorAll('#descentSelect option')].map(o => ({ value: o.value, text: o.textContent.trim() })));
          await page.selectOption('#descentSelect', 'shanghai-dawn');
          await page.waitForTimeout(120);
          const sh = await page.evaluate(() => ({
            value: document.getElementById('descentSelect').value,
            details: document.getElementById('descentDetails').textContent.trim(),
            desc: document.getElementById('descentDescription').textContent.trim(),
            btn: document.getElementById('descentStart').textContent.trim(),
            path: document.getElementById('forestPreview').getAttribute('d') || '',
            aria: document.getElementById('forestPreview').parentElement.getAttribute('aria-label'),
          }));
          const shHits = { select: await hitInfo(page, '#descentSelect'), start: await hitInfo(page, '#descentStart'), close: await hitInfo(page, '#modesClose') };
          const shInfo = await dialogInfo(page, '#modes');
          check(`${tag} 上海入口：选择项/4.79 km/说明/按钮/预览路径/控件可达与面板布局`,
            opts.length === 3 && opts[0].value === 'mist-descent' && opts[1].value === 'shanghai-dawn' && opts[2].value === 'altay-snowforest' &&
            sh.value === 'shanghai-dawn' && /上海 · 浦江破晓 · 4\.79 km · 约 1 分钟/.test(sh.details) &&
            /沿江穿过隧道，驶上大桥迎接晨光/.test(sh.desc) && sh.btn === '开始上海 · 浦江破晓' &&
            sh.path.length > 20 && !/Z$/i.test(sh.path) && /上海 · 浦江破晓单程路线预览/.test(sh.aria || '') &&
            shHits.select.hit && shHits.select.h >= 44 && shHits.start.hit && shHits.start.h >= 44 && shHits.close.hit &&
            shInfo.open && shInfo.inViewport && !shInfo.overflowX && !shInfo.docOverflowX,
            { opts, sh, shHits, shInfo });
          await shot('modes-shanghai');

          await page.selectOption('#descentSelect', 'mist-descent');
          await page.waitForTimeout(120);
          const mist = await page.evaluate(() => ({
            value: document.getElementById('descentSelect').value,
            details: document.getElementById('descentDetails').textContent.trim(),
            desc: document.getElementById('descentDescription').textContent.trim(),
            btn: document.getElementById('descentStart').textContent.trim(),
            path: document.getElementById('forestPreview').getAttribute('d') || '',
          }));
          check(`${tag} 雾岭入口：切换后 4.63 km/说明/按钮/未闭合预览正常`,
            mist.value === 'mist-descent' && /雾岭森林 · 4\.63 km · 约 1 分钟/.test(mist.details) &&
            /从观测站驶向湖畔终点/.test(mist.desc) && mist.btn === '开始雾岭下行' &&
            mist.path.length > 20 && !/Z$/i.test(mist.path),
            mist);

          // 从真实入口进入上海单程：启动、暂停、退出（不冲线、不提交成绩）
          await page.selectOption('#descentSelect', 'shanghai-dawn');
          await page.waitForTimeout(100);
          await clickSafe(page, vp, '#descentStart');
          await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 15000 });
          const racing = await page.evaluate(() => ({
            homeHidden: document.getElementById('home').hidden,
            pauseHidden: document.getElementById('pause').hidden,
            active: document.getElementById('app').classList.contains('active'),
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          await page.waitForTimeout(180);
          await clickSafe(page, vp, '#pause');
          await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 });
          const paused = await page.evaluate(() => ({
            open: document.getElementById('panel').open,
            exitVisible: !document.getElementById('exit').hidden,
            text: document.getElementById('panel').textContent.replace(/\s+/g, ' ').trim().slice(0, 120),
          }));
          await shot('shanghai-paused');
          await clickSafe(page, vp, '#exit');
          await page.waitForFunction(() => !document.getElementById('home').hidden && document.getElementById('courseName').textContent.trim() === '夜港高架', null, { timeout: 10000 });
          const back = await page.evaluate(() => ({
            homeVisible: !document.getElementById('home').hidden,
            courseName: document.getElementById('courseName').textContent.trim(),
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
          }));
          check(`${tag} 上海单程可启动、暂停并退出回首页恢复夜港高架`,
            racing.homeHidden && racing.pauseHidden === false && racing.active && racing.docOverflowX &&
            paused.open && paused.exitVisible && back.homeVisible && back.courseName === '夜港高架' && back.docOverflowX,
            { racing, paused, back });

          // 车库：八款车逐辆核对 + 两款新车本地选用
          await clickSafe(page, vp, '#garageButton');
          await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 10000 });
          await page.waitForTimeout(100);
          const gLayout = await page.evaluate(() => ({
            docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1,
            garageOverflowX: document.getElementById('garage').scrollWidth <= document.getElementById('garage').clientWidth + 1,
            steps: document.querySelectorAll('#modelSteps i').length,
          }));
          const gHits = { prev: await hitInfo(page, '#prevCar'), next: await hitInfo(page, '#nextCar'), use: await hitInfo(page, '#useCar'), leave: await hitInfo(page, '#leaveGarage') };
          const first = await page.evaluate(() => ({ code: document.getElementById('modelCode').textContent.trim(), name: document.getElementById('modelName').textContent.trim() }));
          const seen = [first];
          for (let i = 1; i < 8; i++) {
            await clickSafe(page, vp, '#nextCar');
            await page.waitForTimeout(90);
            seen.push(await page.evaluate(() => ({ code: document.getElementById('modelCode').textContent.trim(), name: document.getElementById('modelName').textContent.trim() })));
          }
          await clickSafe(page, vp, '#nextCar');
          await page.waitForTimeout(90);
          const wrapped = await page.evaluate(() => document.getElementById('modelCode').textContent.trim());
          const expected = FLEET.map(x => x.join('/')).join(',');
          check(`${tag} 车库八款车齐全并循环（A01–Z06、L07 流岚、V08 远航）、步骤 8 格、布局与操作可达`,
            seen.map(x => x.code + '/' + x.name).join(',') === expected && wrapped === first.code &&
            gLayout.steps === 8 && gLayout.docOverflowX && gLayout.garageOverflowX &&
            Object.values(gHits).every(h => h.hit && h.h >= 44 && h.w >= 44),
            { seen, wrapped, first, gLayout, gHits });

          async function chooseNew(code, idx, name) {
            if (await page.evaluate(() => document.getElementById('garage').hidden)) {
              await clickSafe(page, vp, '#garageButton');
              await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 8000 });
              await page.waitForTimeout(120);
            }
            for (let i = 0; i < 8; i++) {
              const cur = await page.evaluate(() => document.getElementById('modelCode').textContent.trim());
              if (cur === code) break;
              await clickSafe(page, vp, '#nextCar');
              await page.waitForTimeout(80);
            }
            const btnText = await page.evaluate(() => document.getElementById('useCar').textContent.trim());
            await shot(`garage-${code}`);
            await clickSafe(page, vp, '#useCar');
            await page.waitForFunction(() => document.getElementById('garage').hidden && !document.getElementById('home').hidden, null, { timeout: 8000 });
            const saved = await page.evaluate(() => {
              const g = JSON.parse(localStorage.getItem('nightshift-garage-v1') || 'null');
              return { selected: g && g.selected, hasGarage: !!g, docOverflowX: document.documentElement.scrollWidth <= innerWidth + 1 };
            });
            await clickSafe(page, vp, '#garageButton');
            await page.waitForFunction(() => !document.getElementById('garage').hidden, null, { timeout: 8000 });
            await page.waitForTimeout(120);
            const reopened = await page.evaluate(() => ({
              code: document.getElementById('modelCode').textContent.trim(),
              name: document.getElementById('modelName').textContent.trim(),
            }));
            await clickSafe(page, vp, '#leaveGarage');
            await page.waitForFunction(() => document.getElementById('garage').hidden, null, { timeout: 8000 });
            return { btnText, saved, reopened, ok: btnText === '选用 ' + name && saved.hasGarage && saved.selected === idx && reopened.code === code && reopened.name === name && saved.docOverflowX };
          }
          const l07 = await chooseNew('L07', 6, '流岚');
          check(`${tag} 新车流岚（L07）本地选用：保存 selected=6、重开车库保持、无横向溢出`, l07.ok, l07);
          const v08 = await chooseNew('V08', 7, '远航');
          check(`${tag} 新车远航（V08）本地选用：保存 selected=7、重开车库保持、无横向溢出`, v08.ok, v08);
          await shot('home-after-select');

          if (loggedIn) {
            const out = await uiLogout({ page, vp });
            logged = false;
            check(`${tag} 界面退出登录并清除本地会话`, /未登录/.test(out.meta) && out.label === '账号' && out.hasSession === false, out);
          }
          const writes = rpcCalls.filter(n => FORBIDDEN_WRITES.includes(n));
          check(`${tag} 全程只读边界：无写类 RPC、无页面异常`, writes.length === 0 && errors.length === 0,
            { rpcCalls: [...new Set(rpcCalls)], writes, errors });
        } catch (e) {
          check(`${tag} 流程异常`, false, Object.assign(safeErr(e), { errors, rpcCalls: [...new Set(rpcCalls)] }));
          try { await shot('failure'); } catch (_) {}
          if (logged) {
            try { const out = await uiLogout({ page, vp }); console.log('CLEANUP ' + tag + ' logout ' + JSON.stringify(out)); }
            catch (e2) { console.log('CLEANUP-FAIL ' + tag + ' ' + JSON.stringify(safeErr(e2))); }
          }
        } finally {
          await ctx.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = { env, startedAt: new Date(t0).toISOString(), elapsedSec: +((Date.now() - t0) / 1000).toFixed(1), total: results.length, passed: results.length - failed.length, failed: failed.length, results };
  fs.writeFileSync(path.join(OUTDIR, 'online-check.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(`\nSUMMARY ${summary.passed}/${summary.total} passed (${summary.elapsedSec}s)`);
  if (failed.length) process.exitCode = 1;
})().catch(e => {
  console.error('FATAL', e && e.stack || e);
  process.exitCode = 1;
});
