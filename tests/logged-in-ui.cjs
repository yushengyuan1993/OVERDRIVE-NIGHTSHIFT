// 登录态 UI 分支验证（2026-12-18）— 本地模拟登录态，不接触真实账号与云端
// 更新约定：桌面 Chrome + 模拟移动视口替代手机真机，竖横屏/PC 覆盖，如实记录环境。
// 本脚本用本地 overdrive.html + 内存 SDK 桩 + 合成会话（10099/SYNTHETIC），仅验证登录态/未登录态 UI 分支：
//  - 未登录：三标签表单、凭证常驻、关闭；
//  - 登录态：accountMeta/编号用户名、改用户名、上传/恢复/导出/退出按钮可达可点、覆盖确认、
//            退出后回到未登录分支；会话过期分支（resolve_session 返回 null 自动清除）。
// 真机、真实云端账号（含测试账号 10007）不参与；合成凭证不写 URL/日志。
// 用法：NODE_PATH=$(npm root -g) node tests/logged-in-ui.cjs
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SYNTH = { no: 10099, user: 'SynthUser01', pass: 'SYNTH9A', token: 'SYNTH-TOKEN-10099' };
const VIEWPORTS = [
  { key: 'portrait-short', name: '竖屏短 360x540', width: 360, height: 540, touch: true },
  { key: 'portrait', name: '竖屏 402x776', width: 402, height: 776, touch: true },
  { key: 'landscape', name: '横屏 776x402', width: 776, height: 402, touch: true },
  { key: 'pc', name: 'PC 1280x800', width: 1280, height: 800, touch: false },
];

// 内存 SDK：合成会话常驻；仅记录调用，不触网
function fakeSdk(expires) {
  window.rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.rpcCalls.push({ name, params: p });
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'rain', challenge_date: '2026-12-18' } };
        if (name === 'resolve_session') return { data: p.p_token === SYNTH_TOKEN && !SYNTH_EXPIRED ? 'uid-synth-10099' : null };
        // 返回一份合成云端存档，令恢复流程进入覆盖确认分支；payload 符合 applySave 校验
        if (name === 'save_download') return { data: { status: 'OK', version: 1, payload: { format: 'nightshift-save-v1', exported_at: '2026-12-18T00:00:00Z', data: { 'nightshift-career-v1': '{"level":7}' } } } };
        if (name === 'save_upload') return { data: { status: 'OK', version: 1 } };
        if (name === 'account_set_username') return { data: true };
        if (name === 'session_revoke') return { data: true };
        return { data: null };
      }
    }
  }) };
}

async function hit(page, sel) {
  return await page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { ok: false, why: 'missing' };
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.hidden) return { ok: false, why: 'hidden' };
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { ok: false, why: 'zero-size' };
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: !!top && (top === el || el.contains(top)), why: top ? 'hit' : 'offscreen' };
  }, sel);
}

async function makePage(browser, vp, html, opts = {}) {
  const page = await browser.newPage({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce',
  });
  const expired = !!opts.expired;
  await page.addInitScript(({ synth, expired }) => {
    window.SYNTH_TOKEN = synth.token;
    window.SYNTH_EXPIRED = expired;
    // 过期分支同样注入合成会话，令 checkSession 真实走到 resolve_session 并返回 null
    localStorage.setItem('nightshift-account-session', JSON.stringify({ token: synth.token }));
    localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: synth.no, username: synth.user }));
  }, { synth: SYNTH, expired });
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 });
  return page;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const html = fs.readFileSync(path.join(__dirname, '..', 'overdrive.html'), 'utf8');
  const results = [];
  const add = (vp, item, ok, why) => { results.push({ vp: vp.name, item, ok, why }); if (!ok) console.log(`FAIL [${vp.name}] ${item}${why ? ' — ' + why : ''}`); };
  const act = (page, vp, sel) => vp.touch ? page.tap(sel) : page.click(sel);
  try {
    for (const vp of VIEWPORTS) {
      // ---- A. 登录态分支（合成会话注入）----
      const page = await makePage(browser, vp, html);
      await act(page, vp, '#accountButton');
      add(vp, '登录态：accountMeta 显示已登录/编号/用户名',
        (await page.locator('#accountMeta').textContent()).includes('已登录') &&
        (await page.locator('#acMyNo').textContent()).includes(String(SYNTH.no)) &&
        (await page.locator('#acMyName').textContent()).includes(SYNTH.user));
      add(vp, '登录态：未登录表单整块隐藏', await page.locator('#accountLoggedOut').evaluate(d => d.hidden));
      add(vp, '登录态：登录面板整块显示', !(await page.locator('#accountLoggedIn').evaluate(d => d.hidden)));
      add(vp, '登录态：账号标签入口文本为已登录', (await page.locator('#accountLabel').textContent()).includes('已登录'));

      // 所有登录态操作按钮可达（含此前短屏易出界的底部退出按钮）
      for (const id of ['acSetName', 'acUpload', 'acRestore', 'acExport', 'acLogout']) {
        const h = await hit(page, '#' + id);
        add(vp, `登录态按钮 ${id} 可达`, h.ok, h.why);
      }
      // 改用户名 -> 显示更新
      await page.fill('#acNewName', 'SynthRenamed');
      await act(page, vp, '#acSetName');
      await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('用户名已保存'));
      add(vp, '登录态：改用户名后编号用户名区更新', (await page.locator('#acMyName').textContent()).includes('SynthRenamed'));
      // 恢复存档 -> 覆盖确认弹窗可达、确认后反馈
      await act(page, vp, '#acRestore');
      add(vp, '登录态：恢复存档弹出覆盖确认', await page.locator('#acConfirm').evaluate(d => d.open));
      const okHit = await hit(page, '#acConfirmOk'), cancelHit = await hit(page, '#acConfirmCancel');
      add(vp, '登录态：覆盖确认按钮可达', okHit.ok && cancelHit.ok, `ok=${okHit.why} cancel=${cancelHit.why}`);
      await act(page, vp, '#acConfirmCancel');
      // 退出登录 -> 回到未登录分支，三标签恢复
      await act(page, vp, '#acLogout');
      await page.waitForFunction(() => !document.getElementById('accountLoggedOut').hidden);
      add(vp, '登录态：退出后回到未登录分支', !(await page.locator('#acTabLogin').evaluate(d => !d.offsetParent)));
      add(vp, '登录态：退出调用 session_revoke', await page.evaluate(() => rpcCalls.some(c => c.name === 'session_revoke')));
      // 凭证不进 URL
      add(vp, '登录态：合成凭证不出现在 URL', !page.url().includes(SYNTH.pass));
      await page.close();

      // ---- B. 登录态视口收缩/旋转专测（保持合成会话）----
      const page2 = await makePage(browser, vp, html);
      await page2.setViewportSize({ width: vp.width, height: Math.max(300, vp.height - 180) });
      await act(page2, vp, '#accountButton');
      const hShrink = await hit(page2, '#acLogout');
      add(vp, '登录态：视口收缩后退出按钮可达', hShrink.ok, hShrink.why);
      await act(page2, vp, '#accountClose');
      await page2.setViewportSize({ width: vp.height, height: vp.width });
      await act(page2, vp, '#accountButton');
      const hRot = await hit(page2, '#acLogout');
      add(vp, '登录态：旋转后退出按钮可达', hRot.ok, hRot.why);
      await page2.close();

      // ---- C. 未登录分支 ----
      const page3 = await browser.newPage({
        offline: true, hasTouch: vp.touch, isMobile: vp.touch,
        viewport: { width: vp.width, height: vp.height }, reducedMotion: 'reduce',
      });
      await page3.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
        if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
        return route.abort();
      });
      await page3.goto('https://game.invalid/');
      await page3.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 });
      await act(page3, vp, '#accountButton');
      add(vp, '未登录：登录面板默认可见、登录态隐藏',
        (await page3.locator('#accountLoggedOut').isVisible()) && (await page3.locator('#accountLoggedIn').evaluate(d => d.hidden)));
      for (const id of ['acTabLogin', 'acTabCreate', 'acTabRecover']) {
        const h = await hit(page3, '#' + id);
        add(vp, `未登录标签 ${id} 可达`, h.ok, h.why);
      }
      add(vp, '未登录：accountMeta 显示未登录', (await page3.locator('#accountMeta').textContent()).includes('未登录'));
      await page3.close();

      // ---- D. 会话过期分支（合成 token 失效 → 自动清除、回落未登录）----
      const page4 = await makePage(browser, vp, html, { expired: true });
      await page4.waitForFunction(() => document.getElementById('accountMeta').textContent.includes('未登录'), { timeout: 15000 });
      add(vp, '会话过期：自动清除并回落未登录',
        !(await page4.locator('#accountLoggedOut').evaluate(d => d.hidden)) &&
        (await page4.locator('#accountLoggedIn').evaluate(d => d.hidden)));
      add(vp, '会话过期：调用 resolve_session 校验', await page4.evaluate(() => rpcCalls.some(c => c.name === 'resolve_session')));
      await page4.close();
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== 汇总 === 共 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (failed.length) {
    for (const f of failed) console.log(` - [${f.vp}] ${f.item} (${f.why || '-'})`);
    process.exitCode = 1;
  } else {
    console.log('全部登录态 UI 分支验证通过（本地模拟、合成账号，非真实账号/云端）');
  }
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exitCode = 1 });
