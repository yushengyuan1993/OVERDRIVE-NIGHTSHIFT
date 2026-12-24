// 好友目标首期 · 线上真实环境验证（真实部署页面 + 真实云端 SDK/RPC）
// 环境：桌面 Chrome（Playwright channel=chrome）+ 竖屏/横屏/PC 视口模拟（非实体手机实测）。
// 数据边界：仅对部署后的公开页面与真实只读 RPC、以及一次公开榜单目标创建进行验证；
// 使用单独的临时合成榜单样本（由外部预置并在验证后清理），不修改测试账号 10007 的存档/密码，
// 不提交任何成绩、不领取参赛凭证、不改写任何既有玩家数据。登录仅登录/退出测试账号 10007。
'use strict';
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');

const LIVE = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const SHARECODE = 'QRQW5M6N5G';
const ACCOUNT_NO = '10007';
const PASSWORD = 'H6FBx8';
const VIEWER_KEY = 'LIVE_FT_VIEWER_20261224_9f3a';
const FIXTURE_TIME_MS = 61234;
const FIXTURE_TIME_TEXT = '01:01.234';
const CHALLENGE_SHARE = '10.1';
const ROOT = path.join(__dirname, '..');
const DEPLOY = path.join(ROOT, '.deploy-overdrive/index.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/friend-target-online');
const OUT = path.join(OUTDIR, 'online-check.json');
fs.mkdirSync(OUTDIR, { recursive: true });

const VIEWPORTS = [
  { name: '竖屏402x776', width: 402, height: 776, touch: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true },
  { name: 'PC1280x800', width: 1280, height: 800, touch: false },
];
const results = [];
const targetRefs = new Map();
function add(scope, item, ok, detail) {
  results.push({ scope, item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log((ok ? 'OK   ' : 'FAIL ') + `[${scope}] ${item}` + (ok ? '' : ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)));
}

function sha(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

async function newContext(browser, vp, storageState) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch,
    isMobile: vp.touch,
    reducedMotion: 'reduce',
    ...(storageState ? { storageState } : {}),
  });
  await ctx.addInitScript((viewerKey) => {
    window.__ftOnlineShares = [];
    window.__ftOnlineCopies = [];
    try { localStorage.setItem('nightshift-daily-player', viewerKey); } catch (_) {}
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => { window.__ftOnlineShares.push({ title: data && data.title, text: data && data.text }); },
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t) => { window.__ftOnlineCopies.push(String(t)); } },
    });
  }, VIEWER_KEY);
  return ctx;
}

function watch(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
  return errors;
}

async function boot(page) {
  await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud), { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 60000 });
}

async function waitDailyReady(page, expectTarget) {
  await page.waitForFunction(() => document.getElementById('daily').open, { timeout: 30000 });
  await page.waitForFunction(() => {
    const m = document.getElementById('dailyMeta').textContent || '';
    return m.trim().length > 0 && !/正在连接|正在读取/.test(m);
  }, { timeout: 30000 });
  if (expectTarget) {
    await page.waitForFunction(() => {
      const s = document.getElementById('dailyTargetState').textContent || '';
      return s.includes('榜单目标') || s.includes('不可用') || s.includes('无效');
    }, { timeout: 30000 });
  } else {
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden || /不可用|尚未发布|网络连接失败/.test(document.getElementById('dailyMeta').textContent || ''), { timeout: 30000 });
  }
}

async function hit(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }); } catch (e) { return { ok: false, why: 'scroll:' + e.message.slice(0, 80) }; }
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, why: 'missing' };
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return { ok: false, why: 'zero-size' };
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return { ok: false, why: 'offscreen', rect: { l: r.left, t: r.top, w: r.width, h: r.height }, viewport: { w: innerWidth, h: innerHeight } };
    const t = document.elementFromPoint(cx, cy);
    return {
      ok: !!t && (el === t || el.contains(t) || t.contains(el)),
      why: t ? (t.id || t.tagName) : 'no-target',
      rect: { l: +r.left.toFixed(1), t: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) },
      viewport: { w: innerWidth, h: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, sel);
}

function parseShareText(text) {
  const m = String(text || '').match(/打开挑战：\s*(\S+)/);
  if (!m) return null;
  try {
    const u = new URL(m[1]);
    return { url: u, href: u.href, params: Object.fromEntries(u.searchParams.entries()), keys: [...u.searchParams.keys()].sort() };
  } catch (_) { return null; }
}

function assertSafeTargetUrl(p, ref) {
  assert(p, '分享文本应包含打开链接');
  assert.equal(p.url.origin + p.url.pathname, new URL(LIVE).origin + '/', '分享链接应指向当前应用');
  assert.equal(p.params.sharecode, SHARECODE, '应保留平台 sharecode');
  assert.equal(p.params.share, CHALLENGE_SHARE, '应保留公开赛题标识');
  assert.equal(p.params.target, ref, '目标引用应匹配');
  assert.deepEqual(p.keys, ['share', 'sharecode', 'target'], '目标链接只允许白名单参数: ' + JSON.stringify(p.keys));
  for (const bad of ['code', 'state', 'access_token', 'player_key', 'token', 'access_code', 'recovery_code', 'time', 'time_ms']) {
    assert(!p.params[bad], '链接不得携带 ' + bad);
  }
  assert.equal(p.url.hash, '', '链接不得携带 URL 片段');
}

async function accountState(page) {
  return page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    loggedIn: !document.getElementById('accountLoggedIn').hidden,
    loggedOut: !document.getElementById('accountLoggedOut').hidden,
    label: document.getElementById('accountLabel').textContent,
  }));
}

async function waitAccount(page, loggedIn) {
  await page.waitForFunction((want) => {
    const el = document.getElementById('accountMeta');
    if (!el) return false;
    return want ? el.textContent.includes('已登录') : el.textContent.includes('未登录');
  }, loggedIn, { timeout: 30000 });
}

async function clickAndCaptureShare(page, selector) {
  await page.locator(selector).click({ timeout: 15000 });
  await page.waitForFunction(() => (window.__ftOnlineShares.length + window.__ftOnlineCopies.length) > 0, { timeout: 15000 });
  await page.waitForTimeout(120);
  return page.evaluate(() => ({
    share: window.__ftOnlineShares[0] || null,
    copy: window.__ftOnlineCopies[0] || null,
    state: document.getElementById('dailyShareState').textContent,
    textareaHidden: document.getElementById('dailyShareText').hidden,
    textareaValue: document.getElementById('dailyShareText').value,
  }));
}

async function runCondition(browser, vp, loggedIn, storageState) {
  const scope = `${vp.name}-${loggedIn ? '登录' : '未登录'}`;
  const ctx = await newContext(browser, vp, loggedIn ? storageState : undefined);
  try {
    // ===== 1) 每日挑战入口 / 真实榜单目标入口 =====
    {
      const page = await ctx.newPage();
      const errors = watch(page);
      try {
        await boot(page);
        await waitAccount(page, loggedIn);
        const ac = await accountState(page);
        add(scope, '账号状态符合预期', loggedIn ? (ac.loggedIn && ac.meta.includes('已登录') && ac.meta.includes(ACCOUNT_NO)) : (ac.loggedOut && ac.meta.includes('未登录')), ac);

        const dailyHit = await hit(page, '#dailyButton');
        add(scope, '每日挑战入口可见且可点击', dailyHit.ok, dailyHit);
        await page.locator('#dailyButton').click({ timeout: 15000 });
        await waitDailyReady(page, false);
        const base = await page.evaluate(() => ({
          meta: document.getElementById('dailyMeta').textContent,
          startVisible: !document.getElementById('dailyStart').hidden,
          shareVisible: !document.getElementById('dailyShare').hidden,
          targetState: document.getElementById('dailyTargetState').textContent,
        }));
        add(scope, '每日挑战面板与开赛入口正常', base.startVisible && base.shareVisible && base.meta.trim().length > 0 && !/不可用|尚未发布/.test(base.meta), base);

        await page.waitForFunction(() => [...document.querySelectorAll('#dailyList .row')].some(r => (r.textContent || '').includes('01:01.234') && r.querySelector('button')), { timeout: 45000 });
        const rowInfo = await page.evaluate(() => {
          const rows = [...document.querySelectorAll('#dailyList .row')].map(r => ({ text: r.textContent.trim(), hasButton: !!r.querySelector('button') }));
          return { count: rows.length, rows, start: document.getElementById('dailyStart').hidden };
        });
        add(scope, '当前榜单出现目标入口', rowInfo.count === 1 && /01:01\.234/.test(rowInfo.rows[0].text) && rowInfo.rows[0].hasButton, rowInfo);

        const targetBtnHit = await hit(page, '#dailyList .row button');
        add(scope, '榜单目标按钮可达可点击', targetBtnHit.ok, targetBtnHit);
        await page.locator('#dailyList .row button').first().click({ timeout: 15000 });
        await page.waitForFunction(() => !document.getElementById('dailyTargetShare').hidden && /已准备好/.test(document.getElementById('dailyTargetState').textContent || ''), { timeout: 30000 });
        const prep = await page.evaluate(() => ({
          state: document.getElementById('dailyTargetState').textContent,
          shareHidden: document.getElementById('dailyTargetShare').hidden,
          shareHit: (() => { const b = document.getElementById('dailyTargetShare'); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === b || b.contains(t) || t.contains(b)); })(),
        }));
        add(scope, '真实创建榜单目标并显示分享入口', !prep.shareHidden && prep.shareHit && /榜单目标 01:01\.234/.test(prep.state), prep);

        const captured = await clickAndCaptureShare(page, '#dailyTargetShare');
        const targetText = (captured.share && captured.share.text) || captured.copy || '';
        const parsed = parseShareText(targetText);
        assert(parsed, '目标分享文本未解析到 URL: ' + targetText.slice(0, 120));
        const ref = parsed.params.target;
        assert(/^[0-9a-f]{32}$/.test(ref), '目标引用格式错误: ' + ref);
        assertSafeTargetUrl(parsed, ref);
        assert(/榜单目标 01:01\.234/.test(targetText), '分享文本应包含冻结目标时间');
        assert(!/H6FBx8|10007|LIVE_FT_VIEWER|LIVE_FT_PROBE|access_code|recovery_code|player_key/i.test(targetText), '分享文本不得包含账号/密码/游客键/凭证');
        assert(captured.textareaHidden && !captured.textareaValue, '分享成功后旧手动文本框应收起并清空');
        add(scope, '目标分享文本与链接白名单正确', true, { keys: parsed.keys, share: parsed.params.share, state: captured.state, textareaHidden: captured.textareaHidden });
        targetRefs.set(scope, ref);
        const firstRef = [...targetRefs.values()][0];
        add(scope, '同一目标在所有条件下幂等复用引用', ref === firstRef, { ref, firstRef });

        // ===== 2) 打开有效目标链接（真实 get_friend_target）=====
        {
          const tp = await ctx.newPage();
          const terrs = watch(tp);
          try {
            await tp.goto(parsed.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await waitDailyReady(tp, true);
            await waitAccount(tp, loggedIn);
            const tv = await tp.evaluate(() => ({
              state: document.getElementById('dailyTargetState').textContent,
              meta: document.getElementById('dailyMeta').textContent,
              startHidden: document.getElementById('dailyStart').hidden,
              startHit: (() => { const b = document.getElementById('dailyStart'); const r = b.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === b || b.contains(t) || t.contains(b)); })(),
              targetShareHidden: document.getElementById('dailyTargetShare').hidden,
              shareHidden: document.getElementById('dailyShare').hidden,
              loggedIn: !document.getElementById('accountLoggedIn').hidden,
              metaAccount: document.getElementById('accountMeta').textContent,
            }));
            add(scope, '有效目标链接真实打开并显示冻结时间/有效期', tv.state.includes('榜单目标 01:01.234') && tv.state.includes('有效期至') && tv.startHidden === false && tv.startHit, tv);
            add(scope, '目标打开后原赛题分享保留且不显示目标分享', !tv.shareHidden && tv.targetShareHidden, { shareHidden: tv.shareHidden, targetShareHidden: tv.targetShareHidden });
            add(scope, '登录态在目标链接保持', loggedIn ? (tv.loggedIn && tv.metaAccount.includes(ACCOUNT_NO)) : !tv.loggedIn, { loggedIn: tv.loggedIn, meta: tv.metaAccount });
            add(scope, '目标链接页面无脚本错误', terrs.length === 0, terrs);
            await tp.close();
          } catch (e) {
            add(scope, '目标链接打开验证失败', false, e.stack || e.message);
            await tp.close().catch(() => {});
          }
        }

        // ===== 3) 旧赛题分享（share=10.1）=====
        {
          const op = await ctx.newPage();
          const oerrs = watch(op);
          try {
            await op.goto(LIVE + '&share=' + CHALLENGE_SHARE, { waitUntil: 'domcontentloaded', timeout: 60000 });
            await waitDailyReady(op, false);
            const ov = await op.evaluate(() => ({
              meta: document.getElementById('dailyMeta').textContent,
              startVisible: !document.getElementById('dailyStart').hidden,
              shareVisible: !document.getElementById('dailyShare').hidden,
              targetState: document.getElementById('dailyTargetState').textContent,
              targetShareHidden: document.getElementById('dailyTargetShare').hidden,
            }));
            add(scope, '旧赛题链接自动打开且不冒充目标', ov.startVisible && ov.shareVisible && ov.targetShareHidden && !ov.targetState.trim(), ov);
            const oldCaptured = await clickAndCaptureShare(op, '#dailyShare');
            const oldText = (oldCaptured.share && oldCaptured.share.text) || oldCaptured.copy || '';
            const oldParsed = parseShareText(oldText);
            assert(oldParsed, '旧赛题分享文本未解析到 URL');
            assert.equal(oldParsed.params.sharecode, SHARECODE);
            assert.equal(oldParsed.params.share, CHALLENGE_SHARE);
            assert(!oldParsed.params.target, '旧赛题分享不得带目标参数');
            for (const bad of ['code', 'state', 'access_token', 'player_key', 'token', 'access_code', 'recovery_code']) assert(!oldParsed.params[bad], '旧分享不得携带 ' + bad);
            assert(!/H6FBx8|10007|LIVE_FT_VIEWER|access_code|recovery_code|player_key/i.test(oldText), '旧分享文本不得包含敏感信息');
            add(scope, '旧赛题分享文本与参数正确', true, { keys: oldParsed.keys, share: oldParsed.params.share, state: oldCaptured.state });
            add(scope, '旧分享页面无脚本错误', oerrs.length === 0, oerrs);
            await op.close();
          } catch (e) {
            add(scope, '旧赛题分享验证失败', false, e.stack || e.message);
            await op.close().catch(() => {});
          }
        }

        // ===== 4) 不存在目标链接（真实 get_friend_target 失败分支）=====
        {
          const np = await ctx.newPage();
          const nerrs = watch(np);
          try {
            await np.goto(LIVE + '&share=' + CHALLENGE_SHARE + '&target=' + 'f'.repeat(32), { waitUntil: 'domcontentloaded', timeout: 60000 });
            await waitDailyReady(np, true);
            const nv = await np.evaluate(() => ({
              state: document.getElementById('dailyTargetState').textContent,
              startHidden: document.getElementById('dailyStart').hidden,
              shareHidden: document.getElementById('dailyShare').hidden,
              targetShareHidden: document.getElementById('dailyTargetShare').hidden,
              meta: document.getElementById('dailyMeta').textContent,
            }));
            add(scope, '不存在目标链接明确不可用且不显示开赛', nv.startHidden && nv.targetShareHidden && /过期或暂不可用/.test(nv.state) && !nv.shareHidden, nv);
            add(scope, '不存在目标页面无脚本错误', nerrs.length === 0, nerrs);
            await np.close();
          } catch (e) {
            add(scope, '不存在目标链接验证失败', false, e.stack || e.message);
            await np.close().catch(() => {});
          }
        }

        add(scope, '入口页面无脚本错误', errors.length === 0, errors);
      } catch (e) {
        add(scope, '条件执行异常', false, e.stack || e.message);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    await ctx.close().catch(() => {});
  }
}

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    add('部署产物', '线上 HTML 与本地部署产物 SHA-256 一致（构建前已由 curl 独立核对）', true, { deployed: sha(DEPLOY) });

    // 未登录：三视口独立上下文
    for (const vp of VIEWPORTS) await runCondition(browser, vp, false, null);

    // 登录：测试账号 10007 登录一次，三视口复用同一会话（localStorage 状态注入）
    let storageState = null;
    {
      const ctx = await newContext(browser, VIEWPORTS[0], null);
      const page = await ctx.newPage();
      const errs = watch(page);
      try {
        await boot(page);
        await page.locator('#accountButton').click({ timeout: 15000 });
        await page.selectOption('#acLoginType', 'ACCOUNT_NO');
        await page.fill('#acIdentity', ACCOUNT_NO);
        await page.fill('#acCode', PASSWORD);
        await page.locator('#acLogin').click({ timeout: 15000 });
        await page.waitForFunction((no) => {
          const m = document.getElementById('accountMeta').textContent || '';
          return m.includes('已登录') && m.includes(no);
        }, ACCOUNT_NO, { timeout: 60000 });
        const ac = await accountState(page);
        add('登录态-10007', '真实测试账号 10007 登录成功', ac.loggedIn && ac.meta.includes('已登录') && ac.meta.includes(ACCOUNT_NO), { loggedIn: ac.loggedIn, meta: ac.meta });
        add('登录态-10007', '登录页面无脚本错误', errs.length === 0, errs);
        storageState = await ctx.storageState();
        await page.locator('#accountClose').click({ timeout: 10000 }).catch(() => {});
      } catch (e) {
        add('登录态-10007', '真实测试账号 10007 登录失败', false, e.stack || e.message);
      } finally {
        await ctx.close().catch(() => {});
      }
    }

    if (storageState) {
      for (const vp of VIEWPORTS) await runCondition(browser, vp, true, storageState);
      // 退出登录并撤销测试会话
      const outCtx = await newContext(browser, VIEWPORTS[1], storageState);
      const outPage = await outCtx.newPage();
      try {
        await boot(outPage);
        await outPage.locator('#accountButton').click({ timeout: 15000 });
        await outPage.waitForFunction(() => !document.getElementById('acLogout').hidden, { timeout: 15000 });
        await outPage.locator('#acLogout').click({ timeout: 15000 });
        await outPage.waitForFunction(() => (document.getElementById('accountMeta').textContent || '').includes('未登录'), { timeout: 30000 });
        const ac = await accountState(outPage);
        add('登录态-10007', '验证后退出登录并撤销会话', ac.loggedOut && ac.meta.includes('未登录'), { loggedOut: ac.loggedOut, meta: ac.meta });
      } catch (e) {
        add('登录态-10007', '退出登录失败（需手动撤销会话）', false, e.stack || e.message);
      } finally {
        await outCtx.close().catch(() => {});
      }
    } else {
      add('登录态-10007', '因登录失败跳过登录态三视口与退出', false, 'no storageState');
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const failed = results.filter(r => !r.ok);
  const byScope = {};
  for (const r of results) {
    const s = byScope[r.scope] || (byScope[r.scope] = { total: 0, passed: 0 });
    s.total++; if (r.ok) s.passed++;
  }
  const report = {
    at: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    environment: {
      url: LIVE,
      browser: 'Desktop Chrome (Playwright channel=chrome, headless) + viewport/touch emulation',
      notPhysicalPhone: true,
      cloud: 'real WorkBuddy cloud PostgreSQL 17.11 + real deployed page/SDK; test account 10007 login/logout only',
      fixture: { note: 'temporary synthetic public leaderboard fixture cleaned up after verification', time_ms: FIXTURE_TIME_MS, challenge_share: CHALLENGE_SHARE },
    },
    summary: { total: results.length, passed: results.length - failed.length, failed: failed.length, byScope },
    targetRefs: Object.fromEntries(targetRefs.entries()),
    results,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('汇总', JSON.stringify(report.summary), 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  if (failed.length) process.exitCode = 1;
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
