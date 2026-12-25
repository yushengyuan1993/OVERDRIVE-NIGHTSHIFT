// 非比赛界面截图细节调整复验（2026-12-25）
// 复验 Codex 依据既有截图所做的两处 CSS 调整：
//   1) 短横屏每日挑战预览缩小 SVG，让地图码与里程同一行显示且预览清晰、按钮可用；
//   2) 登录态账号面板缩小「保存用户名」按钮，给长用户名输入框留出更多空间。
// 并回归未登录状态、竖屏每日挑战，检查文字遮挡、横向溢出与功能变化。
// 桌面 Chrome 视口模拟（非实体手机）+ 离线隔离页 + 合成账号/内存 SDK；不访问真实云端或账号。
// 用法：NODE_PATH="$(npm root -g)" node tests/nonrace-screenshot-polish.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/nonrace-screenshot-polish');
fs.mkdirSync(OUTDIR, { recursive: true });
const HTML = fs.readFileSync(HTML_PATH, 'utf8');
const HTML_SHA = crypto.createHash('sha256').update(HTML).digest('hex');

const VIEWPORTS = [
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true, land: true },
  { key: 'l844', name: '横屏844x390', w: 844, h: 390, touch: true, land: true },
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true, land: false },
  { key: 'p390', name: '竖屏390x844', w: 390, h: 844, touch: true, land: false },
  { key: 'n360', name: '短屏360x560', w: 360, h: 560, touch: true, land: false },
  { key: 'n320', name: '窄屏320x568', w: 320, h: 568, touch: true, land: false },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false, land: false },
];
const SYNTH = { no: 10007, password: 'H6FBx8', token: 'SYNTH-POLISH-TOKEN-10007', username: 'LongDriverName16' };
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create', 'session_revoke',
];

function seedSave(loggedIn) {
  const o = {
    'nightshift-career-v1': JSON.stringify({ xp: 5230, credits: 48250, races: 53, trials: 11, wins: 18, cups: 2, meters: 186400, drift: 840, peak: 447, passes: 120, perfect: 56, wet: 3, clean: 21, expert: 5, sweep: 1, owned: ['no77', 'no88', 'no99', 'ns1', 'ns2'] }),
    'nightshift-difficulty-v1': '1',
    'nightshift-garage-v1': JSON.stringify({ owned: ['no77', 'no88', 'no99', 'ns1', 'ns2'], equipped: [2, 2, 2], numbers: [7, 88, 99] }),
    'nightshift-daily-player': 'NONRACE_UI_AUDIT_01',
  };
  if (loggedIn) {
    o['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    o['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.username });
  }
  return o;
}

function fakeSdk() {
  return `(() => {
    window.__polishRpc = [];
    window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: {
      from() { return { select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return Promise.resolve({ data: [] }); } }; },
      async rpc(name, p) {
        window.__polishRpc.push(name);
        if (name === 'resolve_session') return { data: p.p_token === ${JSON.stringify(SYNTH.token)} ? 'uid-10007' : null };
        if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 } };
        if (name === 'account_login_identity') return { data: { status: 'OK', token: ${JSON.stringify(SYNTH.token)}, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: ${JSON.stringify(SYNTH.username)} } };
        if (name === 'list_my_public_ghosts') return { data: { valid: true, items: [], next_offset: null } };
        if (name === 'current_challenge') return { data: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' } };
        if (name === 'my_rank') return { data: null };
        return { data: null };
      }
    } }) };
  })()`;
}

const results = [];
function check(item, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 1200)));
}
const clean = s => s.clipped.length === 0 && s.small.length === 0 && s.overlap.length === 0;

async function newContext(browser, vp, loggedIn) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(save => {
    for (const [k, v] of Object.entries(save)) { try { localStorage.setItem(k, v); } catch (_) {} }
    // 无头 Chrome 的 navigator.share 会返回永不 settle 的 Promise；模拟普通桌面浏览器无系统分享，走复制/手动路径。
    try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (_) {}
  }, seedSave(loggedIn));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: fakeSdk() });
    return route.abort();
  });
  return { ctx, page, errors };
}

async function ready(page, loggedIn) {
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden && !document.getElementById('dailyButton').hidden, null, { timeout: 15000 });
  if (loggedIn) await page.waitForFunction(() => (document.getElementById('accountLabel')?.textContent || '') === '已登录', null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(120);
}

async function act(page, vp, sel) {
  const l = page.locator(sel);
  await l.scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  if (vp.touch) await l.tap({ timeout: 8000 }); else await l.click({ timeout: 8000 });
  await page.waitForTimeout(80);
}

async function hitInfo(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(40);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return { hidden: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = document.elementFromPoint(cx, cy);
    return {
      w: Math.round(r.width), h: Math.round(r.height),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: !!top && (top === el || el.contains(top)), hitEl: top && (top.id || top.tagName || String(top.className)),
    };
  }, sel);
}

async function scan(page, scopeSel) {
  return page.evaluate(scopeSel => {
    const isVis = el => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0;
    };
    const root = scopeSel ? document.querySelector(scopeSel) : null;
    const scoped = el => !root || root === el || root.contains(el);
    const clipped = [], small = [], overlap = [];
    const textEls = document.querySelectorAll('button,label,span,div,p,h1,h2,h3,strong,small,b,em,a,output,li,article');
    for (const el of textEls) {
      if (!scoped(el) || !isVis(el)) continue;
      if ([...el.children].some(ch => ['DIV', 'P', 'SECTION', 'ARTICLE', 'FORM', 'TABLE'].includes(ch.tagName) && ch.textContent.trim())) continue;
      const cs = getComputedStyle(el);
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0)) continue;
      if (el.scrollWidth > el.clientWidth + 1 && (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.whiteSpace === 'nowrap')) {
        clipped.push({ tag: el.tagName, id: el.id || String(el.className).slice(0, 26), text: el.textContent.trim().slice(0, 34), sw: el.scrollWidth, cw: el.clientWidth });
      }
    }
    for (const el of document.querySelectorAll('button,input,select,textarea,[role="button"],[role="tab"]')) {
      if (!scoped(el) || !isVis(el) || el.id === 'dailyGhostConsent') continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w < 44 || h < 44) small.push({ id: el.id || el.tagName, w, h });
    }
    const buttons = [...document.querySelectorAll('button')].filter(b => scoped(b) && isVis(b));
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 1 && oy > 1) overlap.push({ a: a.id || a.textContent.trim().slice(0, 12), b: b.id || b.textContent.trim().slice(0, 12), ox: Math.round(ox), oy: Math.round(oy) });
    }
    return { clipped, small, overlap };
  }, scopeSel);
}

async function checkDialogClean(page, sel, label) {
  const s = await scan(page, sel);
  const d = await page.evaluate(sel => {
    const el = document.querySelector(sel), r = el.getBoundingClientRect();
    return {
      open: el.tagName === 'DIALOG' ? el.open : !el.hidden,
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      overflowX: el.scrollWidth > el.clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    };
  }, sel);
  check(`${label} 无文字裁切/小目标/按钮重叠/横向溢出`,
    clean(s) && d.open && d.inViewport && !d.overflowX && !d.docOverflowX,
    { scan: s, dialog: d });
}

async function dailyMetrics(page) {
  return page.evaluate(() => {
    const rect = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    const q = id => document.getElementById(id);
    const code = q('dailyCode'), svg = q('dailyPreview').querySelector('svg');
    const range = document.createRange();
    range.selectNodeContents(code);
    const tops = [];
    for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0 && !tops.some(t => Math.abs(t - r.top) < 2)) tops.push(r.top);
    const name = q('dailyName').getBoundingClientRect();
    const codeR = code.getBoundingClientRect();
    const svgR = svg.getBoundingClientRect();
    const meta = q('dailyMeta').getBoundingClientRect();
    const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    return {
      text: code.textContent, codeLines: tops.length, codeRect: rect(code), nameRect: rect(q('dailyName')),
      metaText: q('dailyMeta').textContent, metaRect: rect(q('dailyMeta')),
      svgRect: rect(svg), svgFilter: getComputedStyle(svg).filter,
      routePathLen: (q('dailyRoute').getAttribute('d') || '').length,
      previewRect: rect(q('dailyPreview')),
      textOverlapSvg: overlap(name, svgR) || overlap(codeR, svgR) || overlap(meta, svgR),
      nameOverlapCode: overlap(name, codeR),
      dlgOverflowX: q('daily').scrollWidth > q('daily').clientWidth + 1,
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
}

async function runMatrix(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const short = `${vp.key}-${loggedIn ? 'in' : 'out'}`;
  const { ctx, page, errors } = await newContext(browser, vp, loggedIn);
  try {
    await ready(page, loggedIn);
    const home = await page.evaluate(() => ({
      label: document.getElementById('accountLabel').textContent,
      dailyHidden: document.getElementById('dailyButton').hidden,
      accountHidden: document.getElementById('accountButton').hidden,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    check(`${tag} 首页：状态与入口完整、无横向溢出`,
      home.label === (loggedIn ? '已登录' : '账号') && !home.dailyHidden && !home.accountHidden && !home.overflowX,
      home);

    // 每日挑战
    await act(page, vp, '#dailyButton');
    await page.waitForFunction(() => /R1-000LFVQ/.test(document.getElementById('dailyCode')?.textContent || ''), null, { timeout: 15000 });
    await page.waitForTimeout(120);
    await checkDialogClean(page, '#daily', `${tag} 每日挑战`);
    const d = await dailyMetrics(page);
    const expectedCodeLines = (vp.land || vp.w >= 360) ? 1 : 2;
    const svgMin = vp.land ? 40 : 64;
    const svgMax = vp.land ? 56 : 64;
    check(`${tag} 每日挑战：地图码与里程同行可读、预览图清晰、无遮挡`,
      d.text === 'R1-000LFVQ · 2.60 km' && d.codeLines <= expectedCodeLines &&
      d.svgRect.w >= svgMin && d.svgRect.w <= svgMax && d.svgRect.h >= svgMin &&
      d.svgFilter.includes('drop-shadow') && d.routePathLen > 20 &&
      !d.textOverlapSvg && !d.nameOverlapCode && !d.dlgOverflowX && !d.docOverflowX && /2\.60 km/.test(d.text),
      d);
    await page.screenshot({ path: path.join(OUTDIR, `${short}__daily.png`) });
    const dailyHits = {};
    for (const sel of ['#dailyClose', '#dailyStart', '#dailyShare', '#daily #weekendCupButton']) dailyHits[sel] = await hitInfo(page, sel);
    if (loggedIn) dailyHits['#dailyGhostManage'] = await hitInfo(page, '#dailyGhostManage');
    check(`${tag} 每日挑战：开始/分享/周末杯/关闭按钮可达且≥44px`,
      Object.values(dailyHits).every(x => x.hit && x.h >= 44 && x.inViewport),
      dailyHits);
    // 功能回归：分享文本生成、公开影子勾选（登录态）
    const shareSel = '#dailyShare';
    await page.locator(shareSel).scrollIntoViewIfNeeded().catch(() => {});
    await page.locator(shareSel).click();
    await page.waitForTimeout(120);
    const shareText = await page.evaluate(() => {
      const t = document.getElementById('dailyShareText'), st = document.getElementById('dailyShareState');
      return { hidden: t.hidden, val: t.value.slice(0, 120), state: st.textContent.slice(0, 120) };
    });
    let consent = null;
    if (loggedIn) {
      await page.locator('#dailyGhostConsent').scrollIntoViewIfNeeded().catch(() => {});
      await page.locator('#dailyGhostConsent').click();
      const a = await page.locator('#dailyGhostConsent').isChecked();
      await page.locator('#dailyGhostConsent').click();
      const b = await page.locator('#dailyGhostConsent').isChecked();
      consent = { on: a, off: b };
    }
    check(`${tag} 每日挑战：分享文本与公开影子勾选功能正常`,
      ((!shareText.hidden && shareText.val.length > 10) || /分享文本已复制|手动复制/.test(shareText.state)) &&
      (!loggedIn || (consent.on === true && consent.off === false)),
      { shareText, consent });
    await page.locator('#dailyClose').click();
    await page.waitForFunction(() => !document.getElementById('daily').open, null, { timeout: 5000 });

    // 账号面板
    await act(page, vp, '#accountButton');
    await page.waitForTimeout(180);
    await checkDialogClean(page, '#account', `${tag} 账号面板`);
    if (!loggedIn) {
      const tabs = [];
      for (const [tab, pane, btn] of [['acTabLogin', 'acPaneLogin', 'acLogin'], ['acTabCreate', 'acPaneCreate', 'acCreate'], ['acTabRecover', 'acPaneRecover', 'acRecover']]) {
        await act(page, vp, '#' + tab);
        tabs.push({ tab, pane: await page.locator('#' + pane).isVisible(), btn: await hitInfo(page, '#' + btn) });
      }
      await act(page, vp, '#acTabLogin');
      const close = await hitInfo(page, '#accountClose');
      check(`${tag} 账号未登录：三标签切换、输入与关闭可达`,
        tabs.every(x => x.pane && x.btn.hit && x.btn.h >= 44) && close.hit, { tabs, close });
      await page.screenshot({ path: path.join(OUTDIR, `${short}__account.png`) });
    } else {
      await page.waitForFunction(() => {
        const x = document.getElementById('acLocalSummary')?.textContent || '';
        return x.includes('生涯') && !/—/.test(document.getElementById('acSyncVerdict')?.textContent || '正在');
      }, null, { timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(150);
      const a = await page.evaluate(() => {
        const q = id => document.getElementById(id);
        const rect = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
        const input = q('acNewName'), btn = q('acSetName'), dlg = q('account');
        const myName = q('acMyName');
        return {
          value: input.value, myName: myName.textContent,
          myNameClip: myName.scrollWidth > myName.clientWidth + 1,
          inputRect: rect(input), btnRect: rect(btn), rowRect: rect(document.querySelector('#accountLoggedIn .acRow')),
          dlgRect: rect(dlg), closeRect: rect(q('accountClose')),
          btnFont: getComputedStyle(btn).fontSize, btnPadInline: getComputedStyle(btn).paddingInline,
          inputScrollW: input.scrollWidth, inputClientW: input.clientWidth,
          dlgOverflowX: dlg.scrollWidth > dlg.clientWidth + 1,
          docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      const inputHit = await hitInfo(page, '#acNewName');
      const btnHit = await hitInfo(page, '#acSetName');
      const noOverlap = a.inputRect.right <= a.btnRect.x + 1 && a.btnRect.bottom <= a.dlgRect.bottom + 1;
      const inDialog = a.inputRect.x >= a.dlgRect.x - 1 && a.btnRect.right <= a.dlgRect.right + 1;
      check(`${tag} 账号登录态：用户名输入框与保存按钮布局合理、长用户名可查看`,
        a.value === SYNTH.username && a.myName === SYNTH.username && !a.myNameClip &&
        inputHit.hit && btnHit.hit && a.inputRect.h >= 44 && a.btnRect.h >= 44 &&
        a.btnRect.w <= 110 && parseFloat(a.btnFont) <= 14 &&
        noOverlap && inDialog && !a.dlgOverflowX && !a.docOverflowX &&
        a.inputScrollW - a.inputClientW <= 40,
        { a, inputHit, btnHit, noOverlap, inDialog });
      await page.screenshot({ path: path.join(OUTDIR, `${short}__account.png`) });

      // 长用户名可编辑：光标移到末尾可滚动查看尾部，输入可改写；恢复原值，不触发写类 RPC
      const edit = await page.evaluate(() => {
        const input = document.getElementById('acNewName');
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        return { scrollLeft: input.scrollLeft, maxScroll: input.scrollWidth - input.clientWidth };
      });
      await page.locator('#acNewName').fill('EditUser16');
      const edited = await page.locator('#acNewName').inputValue();
      await page.locator('#acNewName').fill(SYNTH.username);
      const restored = await page.locator('#acNewName').inputValue();
      // 点击保存按钮（故意使用非法用户名，只走前端校验，不发出任何写类 RPC）
      await page.locator('#acNewName').fill('bad name!');
      await page.locator('#acSetName').click();
      await page.waitForTimeout(120);
      const note = await page.locator('#accountNote').textContent();
      await page.locator('#acNewName').fill(SYNTH.username);
      check(`${tag} 账号登录态：长用户名可编辑、保存按钮可点击且前端校验生效`,
        edited === 'EditUser16' && restored === SYNTH.username &&
        (edit.maxScroll <= 1 || edit.scrollLeft >= edit.maxScroll - 2) &&
        /用户名须为 1–16 位字母或数字/.test(note),
        { edit, edited, restored, note });

      const closeHit = await hitInfo(page, '#accountClose');
      await page.locator('#account .dailyActions').evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.waitForTimeout(60);
      const bottom = {};
      for (const id of ['acUpload', 'acRestore', 'acRefreshSync', 'acExport', 'acLogout']) bottom[id] = await hitInfo(page, '#' + id);
      const closeAfterScroll = await hitInfo(page, '#accountClose');
      check(`${tag} 账号登录态：底部同步/退出操作与关闭入口可达`,
        closeHit.hit && closeAfterScroll.hit && Object.values(bottom).every(x => x.hit && x.h >= 44 && x.w >= 44),
        { closeHit, closeAfterScroll, bottom });
      await page.screenshot({ path: path.join(OUTDIR, `${short}__account-after-edit.png`) });
    }
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
    const rpc = await page.evaluate(() => window.__polishRpc || []);
    const writes = rpc.filter(x => FORBIDDEN_WRITES.includes(x));
    check(`${tag} 无写类 RPC、无页面异常`, writes.length === 0 && errors.length === 0, { rpcCount: rpc.length, writes, errors });
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const chromeVersion = browser.version();
  try {
    for (const vp of VIEWPORTS) for (const loggedIn of [false, true]) await runMatrix(browser, vp, loggedIn);
  } finally {
    await browser.close();
  }
  const passed = results.filter(r => r.ok).length;
  const report = {
    date: '2026-12-25',
    scope: '复验 Codex 两处截图细节调整（横屏每日挑战地图码/里程同行、登录态用户名输入框与保存按钮），回归未登录/竖屏每日挑战、遮挡/溢出/功能',
    browser: `Desktop Chrome ${chromeVersion} headless (viewport simulation, not real device)`,
    htmlPath: 'overdrive.html', htmlBytes: Buffer.byteLength(HTML), htmlSha256: HTML_SHA,
    syntheticAccount: { no: SYNTH.no, username: SYNTH.username, note: '内存 SDK 隔离，无真实账号/云端访问，无写类 RPC' },
    passed, total: results.length, results,
  };
  fs.writeFileSync(path.join(OUTDIR, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nSUMMARY ${passed}/${results.length} passed`);
  process.exitCode = passed === results.length ? 0 : 1;
})();
