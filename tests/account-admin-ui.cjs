// 账号管理后台 · 前端 UI 逻辑浏览器验证（模拟 SDK，不发真实云端请求）
// 拦截 CDN 注入可编排的云客户端：验证登录态/权限态、四个管理操作、凭证一次性展示、URL 卫生与回调清理。
// 用法：node tests/account-admin-ui.cjs（需 Playwright + Chrome）
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const HTML = 'file://' + path.join(__dirname, '../account-admin.html');
const STUB = `
window.__calls=[];
window.__session = window.__initSession || null;
window.__rpcResponses = window.__initResponses || {};
window.__callbackHandled=false;
window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
  auth:{
    getSession:async()=>({data:window.__session,error:null}),
    signInWithOAuth:async()=>({data:{url:'https://example.invalid/oauth'},error:null}),
    handleWorkBuddyCallback:async()=>{window.__callbackHandled=true;window.__session={user:{id:'uid-admin-001'}};return {data:window.__session,error:null}},
    signOut:async()=>{window.__session=null;return {error:null}}
  },
  database:{rpc:async(name,params)=>{
    window.__calls.push({name,params:params||{}});
    const r=window.__rpcResponses[name];
    return r?{data:r,error:null}:{data:null,error:{message:'unexpected rpc '+name}};
  }}
})};
`;

(async () => {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  };
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  let page;
  const openPage = async (init = {}) => {
    if (page) await page.close();
    page = await context.newPage();
    page.on('dialog', d => d.accept());
    await page.addInitScript((v) => { window.__initSession = v.session; window.__initResponses = v.responses; },
      { session: init.session || null, responses: init.responses || {} });
    await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
    await page.goto(HTML + (init.query || ''), { waitUntil: 'load' });
    return page;
  };
  const txt = async (id) => (await page.locator('#' + id).textContent()) || '';

  try {
    // 1) 未登录：管理面板隐藏，玩家自助可见
    await openPage();
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('未登录'));
    check('未登录时明确提示且管理面板隐藏', await page.locator('#adminPanel').isHidden() && (await txt('authStatus')).includes('未登录'));
    check('玩家自助区在未登录时可用', await page.locator('#selfCreateBtn').isVisible());

    // 2) 已登录但不在 allowlist：服务端探针 FORBIDDEN，面板不显示
    await openPage({ session: { user: { id: 'uid-normal' } }, responses: { admin_probe: { status: 'FORBIDDEN', uid: 'uid-normal' } } });
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('不在管理员授权名单'));
    check('无权限时明确提示且管理面板隐藏', await page.locator('#adminPanel').isHidden());
    check('无权限时未发起任何管理操作 RPC',
      (await page.evaluate(() => window.__calls)).every(c => c.name === 'admin_probe'));
    check('无权限时显示自身 uid 供登记（解除死锁）',
      (await txt('adminUid')).includes('uid-normal') && await page.locator('#adminUid').isVisible());

    // 3) 管理员：四个操作 + 凭证展示
    const adminResponses = {
      admin_probe: { status: 'OK', uid: 'uid-admin-001' },
      admin_account_lookup: { status: 'OK', account_no: 10000, username: 'AdminA0002', created_at: '2026-12-18T00:00:00Z', updated_at: '2026-12-18T01:00:00Z' },
      admin_account_create: { status: 'OK', account_no: 10001, access_code: 'A'.repeat(43), recovery_code: 'B'.repeat(43) },
      admin_account_set_username: { status: 'OK', account_no: 10000, username: 'Renamed01' },
      admin_account_reset_access: { status: 'OK', account_no: 10000, access_code: 'C'.repeat(43), recovery_code: 'D'.repeat(43) }
    };
    await openPage({ session: { user: { id: 'uid-admin-001' } }, responses: adminResponses });
    await page.waitForFunction(() => !document.getElementById('adminPanel').hidden);
    check('allowlist 管理员看到管理面板与自身 uid',
      (await txt('adminUid')).includes('uid-admin-001') && await page.locator('#adminUid').isVisible() &&
      (await txt('authStatus')).includes('管理员已授权'));

    await page.fill('#lookupNo', '10000'); await page.click('#adminLookupBtn');
    await page.waitForFunction(() => (document.getElementById('lookupStatus').textContent || '').includes('查询完成'));
    check('查询结果只含展示字段', (await txt('lookupResult')).includes('创建时间') && !(await txt('lookupResult')).includes('访问码：'));

    await page.fill('#adminCreateName', 'AdminA0001'); await page.click('#adminCreateBtn');
    await page.waitForFunction(() => (document.getElementById('adminCreated').textContent || '').includes('恢复码：'));
    const createdText = await txt('adminCreated');
    check('创建成功后一次性展示访问码与恢复码',
      /访问码：[A-Za-z0-9_-]{43}/.test(createdText) && /恢复码：[A-Za-z0-9_-]{43}/.test(createdText));

    await page.fill('#renameNo', '10000'); await page.fill('#renameName', 'Renamed01'); await page.click('#adminRenameBtn');
    await page.waitForFunction(() => (document.getElementById('adminRenameStatus').textContent || '').includes('已修改'));
    const calls = await page.evaluate(() => window.__calls);
    check('改名走服务端 RPC 且参数正确',
      calls.some(c => c.name === 'admin_account_set_username' && c.params.p_new_username === 'Renamed01'));

    await page.fill('#resetTargetNo', '10000'); await page.fill('#resetExpectedName', 'Renamed01'); await page.click('#adminResetBtn');
    await page.waitForFunction(() => (document.getElementById('adminResetResult').textContent || '').includes('恢复码：'));
    check('重置经确认后展示新凭证并提示旧会话失效', (await txt('adminResetResult')).includes('旧会话已失效'));

    const hygiene = await page.evaluate(() => ({ url: location.href, storage: JSON.stringify(localStorage) }));
    const secrets = [...createdText.matchAll(/[A-Za-z0-9_-]{43}/g)].map(m => m[0]);
    check('凭证不进入 URL 或 localStorage',
      secrets.length > 0 && secrets.every(s => !hygiene.url.includes(s) && !hygiene.storage.includes(s)));
    check('管理 RPC 参数不含任何前端固定密码',
      calls.every(c => !('password' in c.params) && !('admin_password' in c.params)));

    // 4) 权限失败态：明确提示且不渲染数据
    await openPage({
      session: { user: { id: 'uid-admin-001' } },
      responses: { admin_probe: { status: 'OK', uid: 'uid-admin-001' }, admin_account_lookup: { status: 'FORBIDDEN' } }
    });
    await page.waitForFunction(() => !document.getElementById('adminPanel').hidden);
    await page.fill('#lookupNo', '10000'); await page.click('#adminLookupBtn');
    await page.waitForFunction(() => (document.getElementById('lookupStatus').textContent || '').includes('无管理权限'));
    check('服务端拒绝时页面显示明确权限错误且不渲染账号数据', (await txt('lookupResult')) === '');

    // 5) OAuth 回调：清理授权参数、保留业务参数
    await openPage({
      session: null,
      responses: { admin_probe: { status: 'FORBIDDEN' } },
      query: '?code=abc&state=xyz&provider=workbuddy&sharecode=KEEP'
    });
    await page.waitForFunction(() => window.__callbackHandled === true);
    const search = await page.evaluate(() => location.search);
    const params = new URLSearchParams(search);
    check('回调清理 code/state/provider 并保留业务参数',
      !params.has('code') && !params.has('state') && !params.has('provider') && params.get('sharecode') === 'KEEP', search);

    const pass = results.filter(r => r.ok).length;
    console.log(`\n${pass}/${results.length} checks passed`);
    if (pass !== results.length) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error('ERROR', e); process.exit(1); });
