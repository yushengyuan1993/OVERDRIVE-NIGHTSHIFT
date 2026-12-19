// node tests/daily-share.cjs
// 每日挑战分享功能验证：系统 Chrome + 桌面模拟视口 + 内存 SDK 桩，离线运行。
// 覆盖无成绩/有成绩分享、原生分享与复制回退、有效/过期/错误链接、跨日/断网、
// 敏感信息不进入链接与文本、登录态/未登录态，以及竖屏/横屏/PC 布局可达。
// 不访问真实账号、不连真实云端、不创建真实成绩、不生成构建产物。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'overdrive.html'), 'utf8');
const VIEWPORTS = [
  { name: '竖屏短360x540', width: 360, height: 540, touch: true },
  { name: '竖屏402x776', width: 402, height: 776, touch: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true },
  { name: 'PC1280x800', width: 1280, height: 800, touch: false }
];
const SHARECODE = 'QRQW5M6N5G';
const PLAYER_KEY = 'abcdef0123456789'; // 注入固定的 player_key，便于断言分享文本不含它
const results = [];
const add = (vp, item, ok, why) => {
  results.push({ vp, item, ok, why });
  if (!ok) console.log(`FAIL [${vp}] ${item}${why ? ' — ' + why : ''}`);
};

// SDK 桩：按测试配置返回当前赛题、排行榜与个人成绩，不触碰真实云端。
function fakeSdk() {
  const cfg = window.__OD_TEST_CFG || {};
  function table(name) {
    return {
      select() { return this }, eq() { return this }, order() { return this },
      limit() { return { data: name === 'daily_best' ? (cfg.board || []) : [] } }
    };
  }
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from: (name) => table(name),
      async rpc(name, params) {
        if (name === 'current_challenge') {
          if (cfg.currentError) return { error: new Error('offline') };
          return { data: cfg.current || null };
        }
        if (name === 'my_rank') return { data: cfg.mine || { rank: null, total: 0, best_ms: null } };
        if (name === 'resolve_session') return { data: cfg.logged ? 'uid-synth' : null };
        if (name === 'claim_entry') return { data: { token: 'tok-synth-never-shared' } };
        if (name === 'submit_result') return { data: { rank: 1 } };
        return { data: null };
      }
    }
  }) };
}

async function makePage(browser, vp, opts = {}) {
  const cfg = {
    current: opts.current || { id: 1, version: 1, map_code: 'R1-000LFVI', climate: 'rain' },
    mine: opts.mine || null,
    board: opts.board || [],
    currentError: !!opts.currentError,
    logged: !!opts.logged
  };
  const page = await browser.newPage({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce'
  });
  await page.addInitScript(({ cfg, opts, playerKey, sharecode }) => {
    window.__OD_TEST_CFG = cfg;
    localStorage.setItem('nightshift-daily-player', playerKey);
    if (opts.logged) {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-TOKEN-NEVER-SHARED' }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10099, username: 'SynthUser01' }));
    }
    // 原生分享与剪贴板模拟：记录调用参数供断言，按配置决定成功/取消/失败。
    window.__shareCalls = [];
    window.__copyCalls = [];
    const mode = opts.nativeShare || 'none';
    // 无头 Chrome 自带 navigator.share，必须无条件覆盖，避免调用真实原生分享导致挂起。
    Object.defineProperty(navigator, 'share', { configurable: true,
      value: mode === 'none' ? undefined : async (data) => {
        window.__shareCalls.push(data);
        if (mode === 'throw') throw new Error('share failed');
        if (mode === 'abort') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
      } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => {
        window.__copyCalls.push(text);
        if (opts.clipboard === 'throw') throw new Error('no clipboard');
      }
    } });
    window.__SHARECODE = sharecode;
  }, { cfg, opts, playerKey: PLAYER_KEY, sharecode: SHARECODE });

  let url = `https://game.invalid/?sharecode=${SHARECODE}`;
  if (opts.share) url += `&share=${opts.share}`;
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto(url);
  await page.waitForFunction(() => !document.getElementById('dailyButton').hidden, { timeout: 15000 });
  return page;
}

async function hit(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 4000 }); }
  catch (e) { return { ok: false, why: 'scroll:' + e.message.slice(0, 60) }; }
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, why: 'missing' };
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return { ok: false, why: 'zero-size' };
    const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: !!t && (el === t || el.contains(t) || t.contains(el)), why: t ? (t.id || t.tagName) : 'no-target' };
  }, sel);
}

const act = (page, vp, sel) => vp.touch ? page.tap(sel) : page.click(sel);
const text = (page, sel) => page.locator(sel).textContent();

async function openPanel(page, vp) {
  // 带 share 参数的链接会在云初始化后自动打开面板；已打开则不再点入口。
  const autoOpened = await page.evaluate(() => document.getElementById('daily').open);
  if (!autoOpened) await act(page, vp, '#dailyButton');
  await page.waitForFunction(() => !document.getElementById('dailyStart').hidden ||
    !document.getElementById('dailyShareState').textContent.includes('正在核对'), { timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const base = VIEWPORTS[1]; // 竖屏常见尺寸用于内容/文本类断言
  try {
    // ---- A. 分享按钮、文本与链接内容（未登录态）----
    for (const vp of VIEWPORTS) {
      const page = await makePage(browser, vp);
      await openPanel(page, vp);
      const shareVisible = await page.locator('#dailyShare').isVisible();
      add(vp.name, '分享按钮在面板打开后显示', shareVisible);
      const btn = await hit(page, '#dailyShare');
      add(vp.name, '分享按钮可达', btn.ok, btn.why);
      await act(page, vp, '#dailyShare');
      await page.waitForFunction(() => window.__shareCalls.length + window.__copyCalls.length > 0, { timeout: 8000 });
      const payload = await page.evaluate(() => ({
        share: window.__shareCalls[0] || null,
        copy: window.__copyCalls[0] || null,
        state: document.getElementById('dailyShareState').textContent
      }));
      const body = payload.share ? payload.share.text : payload.copy;
      add(vp.name, '分享文本含赛题编号与赛道码', /#1/.test(body) && /R1-000LFVI/.test(body), body);
      add(vp.name, '分享文本含天气名称', /小雨/.test(body), body);
      add(vp.name, '分享链接保留 sharecode', /sharecode=QRQW5M6N5G/.test(body), body);
      add(vp.name, '分享链接仅带公开标识', /share=1\.1/.test(body), body);
      add(vp.name, '分享文本不含 player_key', !body.includes(PLAYER_KEY), body);
      add(vp.name, '分享文本不含凭证/令牌字样', !/tok-synth|SYNTH-TOKEN|access_code|recovery|player_key/i.test(body), body);
      add(vp.name, '无成绩时不附个人时间', !/我的最好圈/.test(body), body);
      add(vp.name, '复制回退成功提示', /已复制|系统分享/.test(payload.state), payload.state);
      await page.close();
    }

    // ---- B. 有成绩时附个人时间 ----
    {
      const vp = base;
      const page = await makePage(browser, vp, {
        mine: { rank: 3, total: 8, best_ms: 55123 },
        board: [{ player_key: PLAYER_KEY, time_ms: 55123, updated_at: '2026-12-18T00:00:00Z' }]
      });
      await openPanel(page, vp);
      await page.waitForFunction(() => !document.getElementById('dailyMine').hidden, { timeout: 8000 });
      await act(page, vp, '#dailyShare');
      await page.waitForFunction(() => window.__copyCalls.length > 0, { timeout: 8000 });
      const copy = await page.evaluate(() => window.__copyCalls[0]);
      add('有成绩', '分享文本附个人最好圈且标注仅展示', /我的最好圈 00:55\.123/.test(copy) && /不代表排名/.test(copy), copy);
      add('有成绩', '个人成绩不写入分享链接', !/55123/.test(copy.split('\n').find(l => l.startsWith('打开挑战')) || ''), copy);
      await page.close();
    }

    // ---- C. 原生分享成功 / 取消 / 失败回退 ----
    for (const mode of ['ok', 'abort', 'throw']) {
      const vp = base;
      const page = await makePage(browser, vp, { nativeShare: mode });
      await openPanel(page, vp);
      await act(page, vp, '#dailyShare');
      await page.waitForFunction(() => window.__shareCalls.length > 0, { timeout: 8000 });
      await page.waitForTimeout(300);
      const r = await page.evaluate(() => ({
        share: window.__shareCalls.length, copy: window.__copyCalls.length,
        state: document.getElementById('dailyShareState').textContent,
        manual: !document.getElementById('dailyShareText').hidden
      }));
      if (mode === 'ok') {
        add('原生分享-成功', '调用系统分享且不复制', r.share === 1 && r.copy === 0 && /系统分享/.test(r.state), JSON.stringify(r));
      } else if (mode === 'abort') {
        add('原生分享-取消', '取消后不复制、不报错', r.share === 1 && r.copy === 0 && /取消/.test(r.state), JSON.stringify(r));
      } else {
        add('原生分享-失败', '失败后回退到复制', r.share === 1 && r.copy === 1, JSON.stringify(r));
      }
      await page.close();
    }

    // ---- D. 复制失败时手动选择文本 ----
    {
      const vp = base;
      const page = await makePage(browser, vp, { clipboard: 'throw' });
      await openPanel(page, vp);
      await act(page, vp, '#dailyShare');
      await page.waitForFunction(() => !document.getElementById('dailyShareText').hidden, { timeout: 8000 });
      const r = await page.evaluate(() => ({
        value: document.getElementById('dailyShareText').value,
        state: document.getElementById('dailyShareState').textContent
      }));
      add('复制失败', '展示可手动复制的文本', /打开挑战/.test(r.value) && /手动复制/.test(r.state), JSON.stringify(r));
      const ta = await hit(page, '#dailyShareText');
      add('复制失败', '手动文本框可达', ta.ok, ta.why);
      await page.close();
    }

    // ---- E. 打开分享链接：有效 / 过期 / 跨日 / 格式错误 / 断网 ----
    for (const scenario of [
      { key: '有效链接', share: '1.1', current: { id: 1, version: 1, map_code: 'R1-000LFVI', climate: 'rain' }, expect: /仍可参与/, notError: true },
      { key: '过期链接', share: '1.1', current: { id: 2, version: 1, map_code: 'R1-0000002', climate: 'clear' }, expect: /已过期或与当前赛题不一致/, notError: false },
      { key: '跨日链接', share: '1.1', current: { id: 99, version: 1, map_code: 'R1-0000099', climate: 'clear' }, expect: /未自动替换/, notError: false }
    ]) {
      const vp = base;
      const page = await makePage(browser, vp, { share: scenario.share, current: scenario.current });
      await openPanel(page, vp);
      await page.waitForFunction(() => !document.getElementById('dailyShareState').textContent.includes('正在核对'), { timeout: 8000 });
      const state = await text(page, '#dailyShareState');
      add(scenario.key, '核对提示符合预期', scenario.expect.test(state), state);
      add(scenario.key, '分享按钮仍可用', await page.locator('#dailyShare').isVisible());
      add(scenario.key, 'URL 未自动替换赛题展示', !state.includes('R1-0000002') && !state.includes('R1-0000099'), state);
      await page.close();
    }
    {
      const vp = base;
      const page = await makePage(browser, vp, { share: 'abc' });
      await openPanel(page, vp);
      const state = await text(page, '#dailyShareState');
      add('错误格式链接', '提示参数无效且不冒充今日赛题', /参数无效|无法识别/.test(state) && !/仍可参与/.test(state), state);
      await page.close();
    }
    {
      const vp = base;
      const page = await makePage(browser, vp, { share: '1.1', currentError: true });
      await openPanel(page, vp);
      const state = await text(page, '#dailyShareState');
      add('断网链接', '明确无法确认且不冒充', /无法确认/.test(state), state);
      add('断网链接', '云端失败时隐藏分享按钮', !(await page.locator('#dailyShare').isVisible()));
      add('断网链接', '仍可离线游玩（首页可见）', await page.locator('#start').isVisible());
      await page.close();
    }

    // ---- F. 登录态：分享功能可用且不泄漏账号/会话 ----
    for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
      const page = await makePage(browser, vp, { logged: true, mine: { rank: 2, total: 5, best_ms: 60123 } });
      await act(page, vp, '#accountButton');
      add(vp.name + '-登录态', '账号面板显示已登录', (await text(page, '#accountMeta')).includes('已登录'));
      await act(page, vp, '#accountClose');
      await openPanel(page, vp);
      add(vp.name + '-登录态', '登录态分享按钮可见', await page.locator('#dailyShare').isVisible());
      await act(page, vp, '#dailyShare');
      await page.waitForFunction(() => window.__copyCalls.length > 0, { timeout: 8000 });
      const r = await page.evaluate(() => ({
        copy: window.__copyCalls[0],
        url: location.href,
        ls: Object.keys(localStorage).filter(k => /session|token|account|player/i.test(k))
      }));
      add(vp.name + '-登录态', '分享文本不含账号/用户名/令牌', !/10099|SynthUser01|SYNTH-TOKEN/.test(r.copy), r.copy);
      add(vp.name + '-登录态', 'URL 不含分享标识之外的敏感参数', !/token|player_key|account_no|recovery/i.test(r.url), r.url);
      await page.close();
    }

    // ---- G. 跨视口布局：分享按钮/状态区在竖屏短、横屏、PC 可达 ----
    for (const vp of VIEWPORTS) {
      const page = await makePage(browser, vp, { share: '1.1' });
      await openPanel(page, vp);
      for (const sel of ['#dailyShare', '#dailyShareState', '#dailyStart']) {
        const h = await hit(page, sel);
        add(vp.name + '-布局', `${sel} 可达`, h.ok, h.why);
      }
      await page.close();
    }

    console.log('\n=== 汇总 ===');
    const byVp = {};
    for (const r of results) (byVp[r.vp] ||= []).push(r);
    for (const [vp, rs] of Object.entries(byVp)) {
      const pass = rs.filter(r => r.ok).length;
      console.log(`${vp}: ${pass}/${rs.length}`);
    }
    const failed = results.filter(r => !r.ok);
    console.log(`总计 ${results.length - failed.length}/${results.length} 通过`);
    if (failed.length) { console.error('存在失败项'); process.exitCode = 1; }
    else console.log('每日挑战分享验证全部通过（桌面 Chrome 模拟视口，非实体真机）');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1 });
