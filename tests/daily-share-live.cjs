// node tests/daily-share-live.cjs
// 每日挑战分享 · 线上真实环境验证（真实 SDK + 真实云端 + 真实测试账号 10007）。
// 严格只读边界：仅调用 resolve_session / current_challenge / my_rank 等只读 RPC；
// 登录仅创建会话、结束退出撤销会话；绝不调用 submit_result / claim_entry /
// save_upload / save_download / recovery_reset / account_set_password，
// 不提交真实成绩、不覆盖测试账号存档、不改密码、不创建账号。
// navigator.share / clipboard 仅被本地覆盖以「捕获」页面生成的文本，不触碰真实系统分享面板。
const { chromium } = require('playwright');

const LIVE = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const SHARECODE = 'QRQW5M6N5G';
const ACCOUNT_NO = '10007';
const PASSWORD = 'H6FBx8';
const VIEWPORTS = [
  { name: '竖屏短360x540', width: 360, height: 540, touch: true },
  { name: '竖屏402x776', width: 402, height: 776, touch: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true },
  { name: 'PC1280x800', width: 1280, height: 800, touch: false }
];
const results = [];
const add = (scope, item, ok, why) => {
  results.push({ scope, item, ok, why });
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${scope}] ${item}${why ? ' — ' + why : ''}`);
};
const act = (page, vp, sel) => vp.touch ? page.tap(sel) : page.click(sel);

// 捕获页面生成的分享文本/链接；不调用真实系统分享面板。
async function instrument(page, shareMode) {
  await page.addInitScript((mode) => {
    // 注入固定可识别的匿名 player key，用于严格断言其不进入分享文本；这是只读榜单查询键，不产生成绩。
    localStorage.setItem('nightshift-daily-player', 'LIVEprobeKey000001');
    window.__shareCalls = [];
    window.__copyCalls = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: mode === 'none' ? undefined : async (data) => {
      window.__shareCalls.push(data);
      if (mode === 'abort') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      if (mode === 'throw') throw new Error('share failed');
    } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (t) => { window.__copyCalls.push(t); }
    } });
  }, shareMode || 'ok');
}

async function newCtxPage(browser, vp) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce'
  });
  const page = await ctx.newPage();
  await instrument(page, 'ok');
  return { ctx, page };
}

async function boot(page) {
  await page.goto(LIVE, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForFunction(() => !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud), { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 30000 });
}

async function openDaily(page, vp) {
  // 带 share 参数的链接已由自动打开逻辑展示面板，重复点击会被弹窗拦截。
  const alreadyOpen = await page.evaluate(() => document.getElementById('daily').open);
  if (!alreadyOpen) await act(page, vp, '#dailyButton');
  await page.waitForFunction(() => !document.getElementById('dailyStart').hidden ||
    /不可用|尚未发布|网络连接失败/.test(document.getElementById('dailyMeta').textContent), { timeout: 60000 });
}

async function hit(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 5000 }); }
  catch (e) { return { ok: false, why: 'scroll:' + e.message.slice(0, 50) }; }
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, why: 'missing' };
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return { ok: false, why: 'zero-size' };
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: !!t && (el === t || el.contains(t) || t.contains(el)), why: t ? (t.id || t.tagName) : 'no-target' };
  }, sel);
}

function parseShare(text) {
  const m = (text || '').match(/share=(\d+)\.(\d+)/);
  return m ? { id: Number(m[1]), version: Number(m[2]) } : null;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let realShare = null;
  try {
    // ===== A. 未登录态：线上真实赛题分享，覆盖三视口 =====
    for (const vp of VIEWPORTS) {
      const { ctx, page } = await newCtxPage(browser, vp);
      try {
        await boot(page);
        await openDaily(page, vp);
        const ready = await page.evaluate(() => ({
          meta: document.getElementById('dailyMeta').textContent,
          shareVisible: !document.getElementById('dailyShare').hidden
        }));
        add(vp.name + '-未登录', '线上真实赛题已加载', !!ready.meta && !/不可用|尚未发布/.test(ready.meta), ready.meta);
        add(vp.name + '-未登录', '分享按钮可见', ready.shareVisible, ready.meta);
        const h = await hit(page, '#dailyShare');
        add(vp.name + '-未登录', '分享按钮可达', h.ok, h.why);
        await act(page, vp, '#dailyShare');
        await page.waitForFunction(() => window.__shareCalls.length + window.__copyCalls.length > 0, { timeout: 15000 });
        const r = await page.evaluate(() => ({
          share: window.__shareCalls[0] || null,
          copy: window.__copyCalls[0] || null,
          state: document.getElementById('dailyShareState').textContent,
          playerKey: localStorage.getItem('nightshift-daily-player')
        }));
        const body = r.share ? r.share.text : r.copy;
        const parsed = parseShare(body);
        if (vp.name === '竖屏402x776') realShare = parsed;
        add(vp.name + '-未登录', '分享文本含赛题编号与链接', /每日挑战 #\d+/.test(body) && /打开挑战：https:\/\//.test(body), (body || '').slice(0, 80));
        add(vp.name + '-未登录', '链接保留平台 sharecode', !!body && body.includes('sharecode=' + SHARECODE), (body || '').split('\n').pop());
        add(vp.name + '-未登录', '链接仅带公开赛题标识', !!parsed && parsed.id > 0 && parsed.version > 0, JSON.stringify(parsed));
        add(vp.name + '-未登录', '分享文本不含玩家 key/令牌/凭证', !!(body && !body.includes('LIVEprobeKey000001') && !/token|access_code|recovery|player_key|session/i.test(body)), (body || '').slice(0, 80));
        add(vp.name + '-未登录', '分享状态提示正常', /系统分享|已复制/.test(r.state), r.state);
      } finally { await ctx.close(); }
    }

    // ===== B. 登录态：真实账号 10007，登录一次，三视口复用会话 =====
    {
      const { ctx, page } = await newCtxPage(browser, VIEWPORTS[1]);
      try {
        await boot(page);
        await act(page, VIEWPORTS[1], '#accountButton');
        await page.selectOption('#acLoginType', 'ACCOUNT_NO');
        await page.fill('#acIdentity', ACCOUNT_NO);
        await page.fill('#acCode', PASSWORD);
        await act(page, VIEWPORTS[1], '#acLogin');
        await page.waitForFunction((no) => {
          const m = document.getElementById('accountMeta').textContent;
          return m.includes('已登录') && m.includes(no);
        }, ACCOUNT_NO, { timeout: 60000 });
        const meta = await page.textContent('#accountMeta');
        add('登录态-10007', '真实账号登录成功', meta.includes('已登录') && meta.includes(ACCOUNT_NO), meta);
        await act(page, VIEWPORTS[1], '#accountClose');

        for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
          // 同一 context 内切视口，会话由 localStorage 保留，不重复登录（避免限流）
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await openDaily(page, vp);
          const h = await hit(page, '#dailyShare');
          add(vp.name + '-登录态', '登录态分享按钮可达', h.ok, h.why);
          await act(page, vp, '#dailyShare');
          await page.waitForFunction(() => window.__shareCalls.length + window.__copyCalls.length > 0, { timeout: 15000 });
          const r = await page.evaluate(() => ({
            share: window.__shareCalls[0] || null, copy: window.__copyCalls[0] || null,
            state: document.getElementById('dailyShareState').textContent,
            meta: document.getElementById('accountMeta').textContent,
            url: location.href
          }));
          const body = r.share ? r.share.text : r.copy;
          add(vp.name + '-登录态', '会话仍为已登录', r.meta.includes('已登录') && r.meta.includes(ACCOUNT_NO), r.meta);
          add(vp.name + '-登录态', '分享链接保留 sharecode', !!body && body.includes('sharecode=' + SHARECODE), (body || '').split('\n').pop());
          add(vp.name + '-登录态', '分享文本不含账号/密码/令牌', !!(body && !body.includes(ACCOUNT_NO) && !body.includes(PASSWORD) && !/token|session|access_code|recovery/i.test(body)), (body || '').slice(0, 80));
          add(vp.name + '-登录态', 'URL 无敏感回调参数', !/token=|access_code=|recovery=|player_key=/i.test(r.url), r.url);
          // 关闭面板，回到首页以便下一个视口重新打开
          await act(page, vp, '#dailyClose');
          await page.waitForFunction(() => !document.getElementById('daily').open, { timeout: 8000 });
        }
        // 清理：退出登录，撤销本次会话（不动存档与密码）
        await page.setViewportSize({ width: VIEWPORTS[1].width, height: VIEWPORTS[1].height });
        await act(page, VIEWPORTS[1], '#accountButton');
        if (await page.locator('#acLogout').isVisible()) {
          await page.locator('#acLogout').scrollIntoViewIfNeeded();
          await act(page, VIEWPORTS[1], '#acLogout');
          await page.waitForFunction(() => document.getElementById('accountMeta').textContent.includes('未登录'), { timeout: 15000 });
          add('登录态-10007', '验证后已退出登录并撤销会话', (await page.textContent('#accountMeta')).includes('未登录'), '');
        } else {
          add('登录态-10007', '验证后已退出登录并撤销会话', false, '退出按钮不可见');
        }
      } finally { await ctx.close(); }
    }

    // ===== C. 有效链接 / 过期链接（未登录态，真实赛题权威比对）=====
    if (!realShare) {
      add('链接核对', '已从真实分享文本解析赛题标识', false, 'realShare 为空，跳过');
    } else {
      for (const sc of [
        { key: '有效链接', share: realShare.id + '.' + realShare.version, expect: /仍可参与/, notError: true },
        { key: '过期链接', share: (realShare.id + 99999) + '.' + realShare.version, expect: /已过期或与当前赛题不一致/, notError: false }
      ]) {
        const vp = VIEWPORTS[1];
        const { ctx, page } = await newCtxPage(browser, vp);
        try {
          await page.goto(LIVE + '&share=' + sc.share, { waitUntil: 'commit', timeout: 60000 });
          await page.waitForFunction(() => !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud), { timeout: 60000 });
          await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 30000 });
          await openDaily(page, vp);
          await page.waitForFunction(() => !document.getElementById('dailyShareState').textContent.includes('正在核对'), { timeout: 15000 });
          const state = await page.textContent('#dailyShareState');
          add(sc.key, '核对提示符合预期', sc.expect.test(state), state);
          add(sc.key, '有效/过期语义正确且不冒充', sc.notError
            ? !/已过期|未自动替换/.test(state)
            : /已过期|未自动替换/.test(state), state);
        } finally { await ctx.close(); }
      }
    }

    // ===== D. 原生分享成功 / 取消 / 失败回退复制（未登录态）=====
    for (const mode of ['ok', 'abort', 'throw']) {
      const vp = VIEWPORTS[1];
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await instrument(page, mode);
      try {
        await boot(page);
        await openDaily(page, vp);
        await act(page, vp, '#dailyShare');
        await page.waitForTimeout(600);
        const r = await page.evaluate(() => ({
          share: window.__shareCalls.length, copy: window.__copyCalls.length,
          state: document.getElementById('dailyShareState').textContent
        }));
        if (mode === 'ok') add('分享回退-成功', '调用系统分享且不复制', r.share === 1 && r.copy === 0 && /系统分享/.test(r.state), JSON.stringify(r));
        if (mode === 'abort') add('分享回退-取消', '取消不报错、不复制', r.share === 1 && r.copy === 0 && /取消/.test(r.state), JSON.stringify(r));
        if (mode === 'throw') add('分享回退-失败', '失败后回退复制', r.share === 1 && r.copy === 1 && /已复制/.test(r.state), JSON.stringify(r));
      } finally { await ctx.close(); }
    }

    console.log('\n=== 汇总 ===');
    const byScope = {};
    for (const r of results) (byScope[r.scope] ||= []).push(r);
    for (const [scope, rs] of Object.entries(byScope)) {
      console.log(`${scope}: ${rs.filter(r => r.ok).length}/${rs.length}`);
    }
    const failed = results.filter(r => !r.ok);
    console.log(`总计 ${results.length - failed.length}/${results.length} 通过`);
    if (failed.length) { console.error('存在失败项'); process.exitCode = 1; }
    else console.log('线上真实环境分享验证全部通过（真实账号 10007 只读登录；桌面 Chrome 模拟视口）');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1 });
