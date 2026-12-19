// node tests/daily-share-autoopen.cjs
// 接收方体验验证：从「直接打开带 share 参数的链接」开始，不点击左上角挑战入口，
// 断言每日面板自动展示并给出核对状态。覆盖有效/过期/无效参数、刷新、云慢加载/失败、
// 关闭返回、竖屏/横屏/PC、登录态与未登录态。系统 Chrome + 桌面模拟视口 + 内存 SDK 桩，
// 不访问真实账号、不连真实云端、不自动开赛、不提交成绩、不生成构建产物。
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
const results = [];
const add = (vp, item, ok, why) => {
  results.push({ vp, item, ok, why });
  if (!ok) console.log(`FAIL [${vp}] ${item}${why ? ' — ' + why : ''}`);
};

function fakeSdk() {
  window.__rpcLog = [];
  window.__delayCfg = window.__OD_TEST_CFG || {};
  function table() {
    return {
      select() { return this }, eq() { return this }, order() { return this },
      limit() { return { data: [] } }
    };
  }
  window.WorkBuddyCloud = {
    createWorkBuddyCloud: () => ({
      database: {
        from: () => table(),
        async rpc(name, params) {
          window.__rpcLog.push(name);
          const cfg = window.__delayCfg;
          if (cfg.sdkDelayMs) await new Promise(r => setTimeout(r, cfg.sdkDelayMs));
          if (name === 'current_challenge') {
            if (cfg.currentError) return { error: new Error('offline') };
            return { data: cfg.current || null };
          }
          if (name === 'my_rank') return { data: { rank: null, total: 0 } };
          if (name === 'resolve_session') return { data: null };
          return { data: null };
        }
      }
    })
  };
}

async function makePage(browser, vp, opts = {}) {
  const cfg = {
    current: opts.current || { id: 1, version: 1, map_code: 'R1-000LFVI', climate: 'rain' },
    currentError: !!opts.currentError,
    // 云慢场景：脚本延迟加载，且 RPC 延迟返回，便于捕获「正在核对」中间态。
    sdkDelayMs: opts.sdkDelayMs || ((opts.sdkMode === 'delay') ? 1500 : 0)
  };
  const page = await browser.newPage({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1
  });
  if (opts.logged) {
    await page.addInitScript(() => {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-TOKEN' }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10099, username: 'SynthUser01' }));
    });
  }
  await page.addInitScript((c) => { window.__OD_TEST_CFG = c }, cfg);

  // sdkMode: ok(默认) | fail(脚本加载失败) | delay(脚本加载延迟后成功)
  let sdkMode = opts.sdkMode || 'ok';
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') {
      const body = '(' + fakeSdk + ')()';
      if (sdkMode === 'fail') return route.abort();
      if (sdkMode === 'delay') await new Promise(r => setTimeout(r, 2000));
      return route.fulfill({ contentType: 'text/javascript', body });
    }
    return route.abort();
  });
  // 直接打开分享链接；不点击任何挑战入口。
  const share = opts.share === undefined ? '1.1' : opts.share;
  const url = 'https://game.invalid/?sharecode=' + SHARECODE + '&share=' + share;
  await page.goto(url);
  return page;
}

const text = (page, sel) => page.locator(sel).textContent();
const act = (page, vp, sel) => vp.touch ? page.tap(sel) : page.click(sel);

async function waitPanel(page, timeout = 15000) {
  await page.waitForFunction(() => document.getElementById('daily').open, { timeout });
}
async function waitState(page, timeout = 15000) {
  await page.waitForFunction(() => {
    const el = document.getElementById('dailyShareState');
    if (!el) return false;
    const t = el.textContent || '';
    // 等待核对完成：不是"正在核对"或空
    return !!el.className && !t.includes('正在核对');
  }, { timeout });
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    // ---- A. 直接打开有效链接：自动展示面板并核对为「仍可参与」（未登录态，四视口）----
    for (const vp of VIEWPORTS) {
      const page = await makePage(browser, vp);
      await waitPanel(page);
      add(vp.name, '直接打开链接后面板自动展示（未点入口）', true);
      await waitState(page);
      const state = await text(page, '#dailyShareState');
      add(vp.name, '核对结果为仍可参与', /仍可参与/.test(state), state);
      const startHidden = await page.evaluate(() => document.getElementById('dailyStart').hidden);
      add(vp.name, '可进入挑战（开始按钮可见）', startHidden === false);
      const rpc = await page.evaluate(() => window.__rpcLog || []);
      add(vp.name, '未自动开赛/提交成绩', !rpc.includes('claim_entry') && !rpc.includes('submit_result'), JSON.stringify(rpc));
      await page.close();
    }

    // ---- B. 过期链接：提示已过期且不冒充 ----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp, {
        share: '1.1', current: { id: 2, version: 1, map_code: 'R1-0000002', climate: 'clear' }
      });
      await waitPanel(page);
      await waitState(page);
      const state = await text(page, '#dailyShareState');
      add('过期链接', '自动展示并提示已过期', /已过期或与当前赛题不一致/.test(state), state);
      add('过期链接', '不冒充原赛题（提示未自动替换）', /未自动替换/.test(state), state);
      await page.close();
    }

    // ---- C. 无效参数：明确提示，不拿当天赛题冒充 ----
    for (const bad of ['abc', '', '0.0', '1']) {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp, { share: bad });
      await waitPanel(page);
      const state = await text(page, '#dailyShareState');
      add('无效参数 ' + JSON.stringify(bad), '自动展示并提示参数无效', /参数无效|无法识别/.test(state), state);
      add('无效参数 ' + JSON.stringify(bad), '未冒充当天赛题为原赛题', /未自动打开任何挑战|没有用今日赛题冒充/.test(state), state);
      await page.close();
    }

    // ---- D. 关闭与返回首页：可关闭面板、离线首页仍可玩 ----
    for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
      const page = await makePage(browser, vp);
      await waitPanel(page);
      await waitState(page);
      await act(page, vp, '#dailyClose');
      const closed = await page.evaluate(() => !document.getElementById('daily').open);
      add(vp.name + '-关闭', '面板可关闭', closed);
      add(vp.name + '-关闭', '关闭后返回首页可离线游玩', await page.locator('#start').isVisible());
      await page.close();
    }

    // ---- E. 页面刷新：刷新后再次直接打开链接仍自动展示 ----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp);
      await waitPanel(page);
      await waitState(page);
      await page.reload();
      await waitPanel(page);
      await waitState(page);
      const state = await text(page, '#dailyShareState');
      add('页面刷新', '刷新后仍自动展示并核对', /仍可参与/.test(state), state);
      await page.close();
    }

    // ---- F. 云脚本加载失败：自动展示并给出「无法确认」，保留离线与关闭 ----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp, { sdkMode: 'fail' });
      await waitPanel(page);
      const state = await text(page, '#dailyShareState');
      add('云加载失败', '自动展示面板', true);
      add('云加载失败', '提示暂时无法确认', /暂时无法确认|无法确认/.test(state), state);
      add('云加载失败', '不冒充当天赛题为原赛题', !/仍可参与/.test(state), state);
      add('云加载失败', '离线首页仍可见', await page.locator('#start').isVisible());
      await act(page, vp, '#dailyClose');
      add('云加载失败', '关闭按钮可用（云失败也能关）', await page.evaluate(() => !document.getElementById('daily').open));
      await page.close();
    }

    // ---- G. 云脚本加载慢：先显示核对中，加载完成后自动核对 ----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp, { sdkMode: 'delay' });
      await waitPanel(page);
      const early = await text(page, '#dailyShareState');
      add('云加载慢', '加载期间显示正在核对', /正在核对/.test(early), early);
      await waitState(page, 20000);
      const state = await text(page, '#dailyShareState');
      add('云加载慢', '加载完成后核对为可参与', /仍可参与/.test(state), state);
      await page.close();
    }

    // ---- H. 云端 RPC 失败（脚本已加载）：自动展示并给出无法确认 ----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp, { currentError: true });
      await waitPanel(page);
      await waitState(page);
      const state = await text(page, '#dailyShareState');
      add('云端读取失败', '提示无法确认', /无法确认/.test(state), state);
      await page.close();
    }

    // ---- I. 登录态：从直接打开链接开始，自动展示且不泄漏账号/会话 ----
    for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
      const page = await makePage(browser, vp, { logged: true });
      await waitPanel(page);
      await waitState(page);
      const state = await text(page, '#dailyShareState');
      add(vp.name + '-登录态', '登录态下自动核对可参与', /仍可参与/.test(state), state);
      const leak = await page.evaluate(() => ({
        state: document.getElementById('dailyShareState').textContent,
        url: location.href
      }));
      add(vp.name + '-登录态', '不泄漏账号/用户名/令牌', !/10099|SynthUser01|SYNTH-TOKEN/.test(leak.state + leak.url), JSON.stringify(leak));
      await page.close();
    }

    // ---- J. 有 sharecode：分享链接状态区保留平台 sharecode（不因自动打开丢失）----
    {
      const vp = VIEWPORTS[1];
      const page = await makePage(browser, vp);
      await waitPanel(page);
      await waitState(page);
      const url = await page.evaluate(() => location.href);
      add('sharecode 保留', 'URL 保留平台 sharecode', url.includes('sharecode=' + SHARECODE), url);
      await page.close();
    }

    console.log('\n=== 汇总 ===');
    const byVp = {};
    for (const r of results) (byVp[r.vp] ||= []).push(r);
    for (const [vp, rs] of Object.entries(byVp)) {
      console.log(`${vp}: ${rs.filter(r => r.ok).length}/${rs.length}`);
    }
    const failed = results.filter(r => !r.ok);
    console.log(`总计 ${results.length - failed.length}/${results.length} 通过`);
    if (failed.length) { console.error('存在失败项'); process.exitCode = 1; }
    else console.log('分享链接自动打开验证全部通过（桌面 Chrome 模拟视口，非实体真机）');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1 });
