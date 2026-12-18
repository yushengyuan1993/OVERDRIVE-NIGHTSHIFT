// 账号管理后台 · 前端 UI 逻辑浏览器验证（模拟 SDK，不发真实云端请求）
// 拦截 CDN 注入可编排的云客户端：验证三态登录/权限、分区与标签切换、四个管理操作、
// 玩家自助凭证要求、凭证一次性展示、URL 卫生、回调清理，以及加载/失败/网络/过期状态。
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
window.__sessionDelay = window.__initDelay || 0;
window.__callbackError = window.__initCallbackError || null;
window.__signInError = window.__initSignInError || null;
const wait = ms => new Promise(r=>setTimeout(r,ms));
window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
  auth:{
    getSession:async()=>{ if(window.__sessionDelay) await wait(window.__sessionDelay); return {data:window.__session,error:null}; },
    signInWithOAuth:async()=>{ if(window.__signInError) return {data:null,error:{message:window.__signInError}}; return {data:{url:'https://example.invalid/oauth'},error:null}; },
    handleWorkBuddyCallback:async()=>{ window.__callbackHandled=true; if(window.__callbackError) return {data:null,error:{message:window.__callbackError}}; window.__session={user:{id:'uid-admin-001'}}; return {data:window.__session,error:null}; },
    signOut:async()=>{window.__session=null;return {error:null}}
  },
  database:{rpc:async(name,params)=>{
    window.__calls.push({name,params:params||{}});
    const r=window.__rpcResponses[name];
    if(r && r.__throw) return {data:null,error:{message:r.__throw}};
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
  const openPage = async (init = {}, waitUntil = 'load') => {
    if (page) await page.close();
    page = await context.newPage();
    page.on('dialog', d => d.accept());
    await page.addInitScript((v) => {
      window.__initSession = v.session; window.__initResponses = v.responses;
      window.__initDelay = v.delay || 0; window.__initCallbackError = v.callbackError || null;
      window.__initSignInError = v.signInError || null;
    }, { session: init.session || null, responses: init.responses || {}, delay: init.delay || 0,
      callbackError: init.callbackError || null, signInError: init.signInError || null });
    await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
    await page.goto(HTML + (init.query || ''), { waitUntil });
    return page;
  };
  const txt = async (id) => (await page.locator('#' + id).textContent()) || '';
  const visible = async (id) => page.locator('#' + id).isVisible();

  try {
    // 1) 未登录：登录区为主、管理面板隐藏；玩家自助需通过独立入口进入
    await openPage();
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('未登录'));
    check('未登录时明确提示且管理面板隐藏', await page.locator('#adminPanel').isHidden() && (await txt('authStatus')).includes('未登录'));
    check('未登录时突出「使用 WorkBuddy 登录」', await visible('stateLoggedOut') && await visible('adminLogin'));
    check('默认只显示管理员入口，玩家自助分区隐藏', await visible('tabAdmin') && await page.locator('#tabSelf').isHidden());
    await page.click('#tabSelfBtn');
    check('切换到玩家自助后创建表单可见', await visible('tabSelf') && await visible('selfCreateBtn'));
    check('玩家自助内部一次只展开一个表单', await visible('selfPanelCreate') && await page.locator('#selfPanelRename').isHidden() && await page.locator('#selfPanelReset').isHidden());
    await page.click('#selfBtnRename');
    check('玩家自助标签切换到登录改名为准', await visible('selfPanelRename') && await page.locator('#selfPanelCreate').isHidden());

    // 2) 已登录但不在 allowlist：明确提示「尚未获得管理员权限」，退出/切换可用，面板隐藏
    await openPage({ session: { user: { id: 'uid-normal' } }, responses: { admin_probe: { status: 'FORBIDDEN', uid: 'uid-normal' } } });
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('尚未获得管理员权限'));
    check('未授权状态文案明确且管理面板隐藏', await visible('stateUnauthorized') && await page.locator('#adminPanel').isHidden());
    check('未授权时提供退出与切换账号', await visible('sessionStrip') && await visible('adminLogout') && await visible('adminSwitch'));
    check('未授权时未发起任何管理操作 RPC',
      (await page.evaluate(() => window.__calls)).every(c => c.name === 'admin_probe'));
    check('未授权时自动展开帮助区显示自身 uid 供登记（避免死锁）',
      (await txt('adminUid')).includes('uid-normal') && await visible('adminUid') && await page.locator('#helpBox').evaluate(d => d.open));

    // 3) 管理员：四操作走标签切换 + 凭证展示
    const adminResponses = {
      admin_probe: { status: 'OK', uid: 'uid-admin-001' },
      admin_account_lookup: { status: 'OK', account_no: 10000, username: 'AdminA0002', created_at: '2026-12-18T00:00:00Z', updated_at: '2026-12-18T01:00:00Z' },
      admin_account_create: { status: 'OK', account_no: 10001, access_code: 'A'.repeat(43), recovery_code: 'B'.repeat(43) },
      admin_account_set_username: { status: 'OK', account_no: 10000, username: 'Renamed01' },
      admin_account_reset_access: { status: 'OK', account_no: 10000, access_code: 'C'.repeat(43), recovery_code: 'D'.repeat(43) },
      admin_account_set_password: { status: 'OK', account_no: 10000, username: 'Renamed01' }
    };
    await openPage({ session: { user: { id: 'uid-admin-001' } }, responses: adminResponses });
    await page.waitForFunction(() => !document.getElementById('adminPanel').hidden);
    check('授权后直接显示管理面板与紧凑身份条', await visible('stateAuthorized') && await visible('sessionStrip') && (await txt('authStatus')).includes('管理员已授权'));
    check('管理操作默认只展开查询表单', await visible('subPanelLookup') && await page.locator('#subPanelCreate').isHidden());
    check('授权态帮助区（首次开通/uid/说明）默认折叠',
      !(await page.locator('#helpBox').evaluate(d => d.open)) && await page.locator('#adminUid').isHidden());
    await page.click('#helpBox summary');
    check('展开帮助区后可见自身 uid', (await txt('adminUid')).includes('uid-admin-001') && await visible('adminUid'));

    await page.click('#subBtnLookup');
    await page.fill('#lookupNo', '10000'); await page.click('#adminLookupBtn');
    await page.waitForFunction(() => (document.getElementById('lookupStatus').textContent || '').includes('查询完成'));
    check('查询结果只含展示字段', (await txt('lookupResult')).includes('创建时间') && !(await txt('lookupResult')).includes('访问码：'));

    await page.click('#subBtnCreate');
    await page.fill('#adminCreateName', 'AdminA0001'); await page.click('#adminCreateBtn');
    await page.waitForFunction(() => (document.getElementById('adminCreated').textContent || '').includes('恢复码：'));
    const createdText = await txt('adminCreated');
    check('创建成功后一次性展示登录密码与恢复码',
      /登录密码（6 位）：[A-Za-z0-9_-]{43}/.test(createdText) && /恢复码：[A-Za-z0-9_-]{43}/.test(createdText));

    await page.click('#subBtnRename');
    await page.fill('#renameNo', '10000'); await page.fill('#renameName', 'Renamed01'); await page.click('#adminRenameBtn');
    await page.waitForFunction(() => (document.getElementById('adminRenameStatus').textContent || '').includes('已修改'));
    let calls = await page.evaluate(() => window.__calls);
    check('改名走服务端 RPC 且参数正确',
      calls.some(c => c.name === 'admin_account_set_username' && c.params.p_new_username === 'Renamed01'));

    await page.click('#subBtnReset');
    await page.fill('#resetTargetNo', '10000'); await page.fill('#resetExpectedName', 'Renamed01'); await page.click('#adminResetBtn');
    await page.waitForFunction(() => (document.getElementById('adminResetResult').textContent || '').includes('恢复码：'));
    check('重置经确认后展示新凭证并提示旧会话失效', (await txt('adminResetResult')).includes('旧会话已失效'));

    await page.click('#subBtnSetPassword');
    await page.fill('#setPasswordNo', '10000'); await page.fill('#setPasswordValue', 'Ab3xY7'); await page.click('#adminSetPasswordBtn');
    await page.waitForFunction(() => (document.getElementById('adminSetPasswordStatus').textContent || '').includes('密码已设置'));
    calls = await page.evaluate(() => window.__calls);
    check('管理员设置密码走服务端 RPC（编号 + 6 位密码）',
      calls.some(c => c.name === 'admin_account_set_password' && c.params.p_account_no === 10000 && c.params.p_new_password === 'Ab3xY7'));
    check('设置密码成功后提示旧会话失效且不回显密码',
      (await txt('adminSetPasswordStatus')).includes('旧会话已失效') && !(await txt('adminSetPasswordStatus')).includes('Ab3xY7'));

    const hygiene = await page.evaluate(() => ({ url: location.href, storage: JSON.stringify(localStorage) }));
    const secrets = [...createdText.matchAll(/[A-Za-z0-9_-]{43}/g)].map(m => m[0]);
    check('凭证不进入 URL 或 localStorage',
      secrets.length > 0 && secrets.every(s => !hygiene.url.includes(s) && !hygiene.storage.includes(s)));
    check('管理 RPC 参数不含任何前端固定密码',
      calls.every(c => !('password' in c.params) && !('admin_password' in c.params)));

    // 4) 权限失败态与会话过期：明确提示且不渲染数据
    await openPage({ session: { user: { id: 'uid-admin-001' } },
      responses: { admin_probe: { status: 'OK', uid: 'uid-admin-001' }, admin_account_lookup: { status: 'FORBIDDEN' } } });
    await page.waitForFunction(() => !document.getElementById('adminPanel').hidden);
    await page.fill('#lookupNo', '10000'); await page.click('#adminLookupBtn');
    await page.waitForFunction(() => (document.getElementById('lookupStatus').textContent || '').includes('会话已失效'));
    check('操作返回 FORBIDDEN 时提示会话失效且不渲染账号数据', (await txt('lookupResult')) === '');

    await openPage({ session: { user: { id: 'uid-expired' } }, responses: { admin_probe: { status: 'FORBIDDEN' } } });
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('尚未获得管理员权限'));
    check('会话存在但服务端探针无权限时按未授权处理', await visible('stateUnauthorized') && await page.locator('#adminPanel').isHidden());

    // 5) 网络异常：探针失败进入独立状态并提供重新检查
    await openPage({ session: { user: { id: 'uid-admin-001' } }, responses: { admin_probe: { __throw: '模拟网络异常' } } });
    await page.waitForFunction(() => !document.getElementById('stateProblem').hidden);
    check('网络异常时显示独立错误态且不显示管理面板',
      (await txt('problemMsg')).includes('网络异常') && await page.locator('#adminPanel').isHidden() && await visible('problemRetry'));

    // 6) 加载中：会话恢复延迟时显示加载态
    await openPage({ session: { user: { id: 'uid-admin-001' } }, delay: 1800 }, 'domcontentloaded');
    await page.waitForFunction(() => !document.getElementById('stateLoading').hidden);
    check('会话恢复期间显示加载中状态', (await txt('authStatus')).includes('正在检查登录状态'));

    // 7) 登录失败：回调失败与发起登录失败均有明确提示
    await openPage({ query: '?code=abc&state=xyz&provider=workbuddy', callbackError: '模拟回调失败' });
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('登录失败'));
    check('OAuth 回调失败时显示登录失败并可重试登录', (await txt('authStatus')).includes('模拟回调失败') && await visible('adminLogin'));

    await openPage({ signInError: '模拟发起失败' });
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('未登录'));
    await page.click('#adminLogin');
    await page.waitForFunction(() => (document.getElementById('authStatus').textContent || '').includes('发起登录失败'));
    check('发起登录失败时显示明确错误', (await txt('authStatus')).includes('模拟发起失败'));

    // 8) OAuth 回调成功：清理授权参数、保留业务参数
    await openPage({ session: null, responses: { admin_probe: { status: 'FORBIDDEN' } },
      query: '?code=abc&state=xyz&provider=workbuddy&sharecode=KEEP' });
    await page.waitForFunction(() => window.__callbackHandled === true);
    const search = await page.evaluate(() => location.search);
    const params = new URLSearchParams(search);
    check('回调清理 code/state/provider 并保留业务参数',
      !params.has('code') && !params.has('state') && !params.has('provider') && params.get('sharecode') === 'KEEP', search);

    // 9) 玩家自助：凭证要求不变，操作仍走原有 RPC
    await openPage({ responses: {
      account_create: { status: 'OK', account_no: 10010, access_code: 'E'.repeat(43), recovery_code: 'F'.repeat(43) },
      account_login_identity: { status: 'OK', token: 't'.repeat(43), username: 'SelfA0001', account_no: 10010 },
      account_set_username: { status: 'OK' },
      session_revoke: { status: 'OK' },
      recovery_reset: { status: 'OK', account_no: 10010, access_code: 'G'.repeat(43), recovery_code: 'H'.repeat(43) }
    } });
    await page.click('#tabSelfBtn');
    await page.click('#selfBtnCreate');
    await page.fill('#selfCreateName', 'SelfA0001'); await page.click('#selfCreateBtn');
    await page.waitForFunction(() => (document.getElementById('selfCreated').textContent || '').includes('恢复码：'));
    check('玩家创建账号展示登录密码与恢复码', /恢复码：[A-Za-z0-9_-]{43}/.test(await txt('selfCreated')));
    await page.click('#selfBtnRename');
    await page.fill('#selfIdentity', '10010'); await page.fill('#selfAccessCode', 'E'.repeat(43)); await page.click('#selfLoginBtn');
    await page.waitForFunction(() => (document.getElementById('selfLoginStatus').textContent || '').includes('已登录账号'));
    check('玩家编号登录走双方式RPC并显示改名表单', await visible('selfLoggedIn') && await visible('selfRenameBtn'));
    calls = await page.evaluate(() => window.__calls);
    check('编号登录传 ACCOUNT_NO 与登录标识',
      calls.some(c => c.name === 'account_login_identity' && c.params.p_login_type === 'ACCOUNT_NO' && c.params.p_identifier === '10010'));
    // 用户名方式登录
    await page.click('#selfLogout');
    await page.selectOption('#selfLoginType', 'USERNAME');
    await page.fill('#selfIdentity', 'SelfA0001'); await page.fill('#selfAccessCode', 'E'.repeat(43)); await page.click('#selfLoginBtn');
    await page.waitForFunction(() => (document.getElementById('selfLoginStatus').textContent || '').includes('已登录账号'));
    calls = await page.evaluate(() => window.__calls);
    check('用户名登录传 USERNAME 与用户名标识',
      calls.some(c => c.name === 'account_login_identity' && c.params.p_login_type === 'USERNAME' && c.params.p_identifier === 'SelfA0001'));
    await page.fill('#selfNewName', 'SelfA0002'); await page.click('#selfRenameBtn');
    await page.waitForFunction(() => (document.getElementById('selfNameStatus').textContent || '').includes('已修改'));
    calls = await page.evaluate(() => window.__calls);
    check('玩家改名 token 来自登录，参数未变',
      calls.some(c => c.name === 'account_set_username' && c.params.p_token === 't'.repeat(43)));
    await page.click('#selfBtnReset');
    await page.fill('#selfResetNo', '10010'); await page.fill('#selfRecoveryCode', 'F'.repeat(43)); await page.click('#selfResetBtn');
    await page.waitForFunction(() => (document.getElementById('selfResetResult').textContent || '').includes('恢复码：'));
    check('玩家恢复码重置需确认并展示新凭证', (await txt('selfResetStatus')).includes('重置成功') && (await txt('selfResetResult')).includes('原凭证已失效'));
    calls = await page.evaluate(() => window.__calls);
    check('玩家重置走 recovery_reset 且携带恢复码',
      calls.some(c => c.name === 'recovery_reset' && c.params.p_recovery_code === 'F'.repeat(43)));

    const pass = results.filter(r => r.ok).length;
    console.log(`\n${pass}/${results.length} checks passed`);
    if (pass !== results.length) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error('ERROR', e); process.exit(1); });
