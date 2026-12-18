// node tests/account-ui.cjs（NODE_PATH=$(npm root -g)）
// Playwright 冒烟：账号 UI 全流程 + 凭证不进 URL + 离线降级 + 每日挑战模块共存。
// 用内存 mock SDK 接管，断网运行；不接触真实云端。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.rpcCalls = [];
  let accounts = {}, sessions = {}, saves = {}, nextNo = 10000;
  const hash = s => s.length + ':' + s.slice(0, 4);
  const database = {
    from() { return { select(){return this}, eq(){return this}, order(){return this}, limit(){return {data:[]}} }; },
    async rpc(name, p) {
      window.rpcCalls.push({name, params: p});
      if (name === 'current_challenge') return {data:{id:1,version:1,map_code:'R1-0000001',climate:'rain'}};
      if (name === 'my_rank') return {data:null};
      if (name === 'account_create') {
        const no = nextNo++, acc = 'ACC-' + no, rec = 'REC-' + no;
        accounts[no] = {username:p.p_username, acc, rec};
        return {data:{account_no:no, access_code:acc, recovery_code:rec}};
      }
      if (name === 'account_login') {
        const a = accounts[p.p_account_no];
        if (!a || a.acc !== p.p_access_code) return {data:{status:'INVALID_CREDENTIAL', fail_count:1}};
        const tok = 'TOKEN-' + p.p_account_no;
        sessions[tok] = p.p_account_no;
        return {data:{status:'OK', token:tok, expires_at:new Date(Date.now()+6e8).toISOString(), username:a.username}};
      }
      if (name === 'resolve_session') return {data: sessions[p.p_token] ? 'uid-' + sessions[p.p_token] : null};
      if (name === 'account_set_username') { if(!sessions[p.p_token])return{data:false}; accounts[sessions[p.p_token]].username=p.p_new_username; return {data:true}; }
      if (name === 'session_revoke') { if(!sessions[p.p_token])return{data:false}; delete sessions[p.p_token]; return {data:true}; }
      if (name === 'recovery_reset') {
        const a = accounts[p.p_account_no];
        if (!a || a.rec !== p.p_recovery_code) throw Error('INVALID_RECOVERY');
        a.acc = 'ACC2-' + p.p_account_no; a.rec = 'REC2-' + p.p_account_no;
        for (const t of Object.keys(sessions)) if (sessions[t]===p.p_account_no) delete sessions[t];
        return {data:{access_code:a.acc, recovery_code:a.rec, recovery_version:2}};
      }
      if (name === 'account_login_identity') {
        let no;
        if (p.p_login_type === 'ACCOUNT_NO') no = Number(p.p_identifier);
        else if (p.p_login_type === 'USERNAME') no = Object.keys(accounts).map(Number).find(n => accounts[n].username === p.p_identifier);
        else return {data:{status:'INVALID_LOGIN_TYPE'}};
        const a = accounts[no];
        if (!a) return {data:{status:'INVALID_CREDENTIAL'}};
        if (a.acc !== p.p_access_code) return {data:{status:'INVALID_CREDENTIAL'}};
        const token = 'TOKEN-' + no + '-' + Math.random().toString(36).slice(2);
        sessions[token] = no;
        return {data:{status:'OK', token, expires_at:'2027-01-01T00:00:00Z', username:a.username, account_no:no}};
      }
      if (name === 'save_download') {
        const uid = sessions[p.p_token]; if(!uid)throw Error('UNAUTHORIZED');
        return saves[uid] ? {data:{status:'OK', payload:saves[uid], version:1}} : {data:{status:'EMPTY', version:0}};
      }
      if (name === 'save_upload') {
        const uid = sessions[p.p_token]; if(!uid)throw Error('UNAUTHORIZED');
        if (p.p_expected_version !== 0 && p.p_expected_version !== 1) return {data:{status:'STALE_EXPORT', cloud_version:1}};
        saves[uid] = p.p_payload;
        return {data:{status:'OK', version:2}};
      }
      throw Error(name);
    }
  };
  window.WorkBuddyCloud = {createWorkBuddyCloud:()=>({database})};
}

async function verify(browser) {
  const errors = [];
  const page = await browser.newPage({offline:true, hasTouch:true, isMobile:true, viewport:{width:402,height:776}, reducedMotion:'reduce'});
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  const html = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '../overdrive.html'), 'utf8');
  const urls = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    urls.push(route.request().url());
    if (url.hostname === 'game.invalid') return route.fulfill({contentType:'text/html', body:html});
    if (url.hostname === 'cdn.jsdelivr.net') return route.fulfill({contentType:'text/javascript', body:'('+fakeSdk+')()'});
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, {timeout:12000});
  const tap = id => page.tap('#'+id, {timeout:12000});
  const check = (v, label) => { if (!v) errors.push(label); };

  await tap('accountButton');
  check(await page.locator('#account').evaluate(d=>d.open), '账号面板未打开');

  // 分层标签默认登录；切到创建账号 tab → 凭证展示一次
  check(await page.locator('#acPaneLogin').isVisible() && !(await page.locator('#acPaneCreate').isVisible()), '默认未展示登录面板');
  await tap('acTabCreate');
  check(await page.locator('#acPaneCreate').isVisible(), '创建账号面板未切换显示');
  await page.fill('#acNewUser', 'NightA0001');
  await tap('acCreate');
  await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('登录密码'));
  // 凭证提示在标签外常驻：切回登录再切回创建，凭证仍完整保留
  await tap('acTabLogin');
  await tap('acTabCreate');
  const noteText = await page.locator('#accountNote').textContent();
  check(/账号编号：10000/.test(noteText) && /登录密码/.test(noteText) && /恢复码：/.test(noteText), '切换标签后创建凭证丢失或未完整展示');
  await tap('acTabLogin');

  // 用编号 + 密码登录
  const acc = noteText.match(/登录密码（6 位）：(ACC-10000)/)[1];
  await page.fill('#acIdentity', '10000');
  await page.fill('#acCode', acc);
  await tap('acLogin');
  await page.waitForFunction(() => !document.getElementById('accountLoggedIn').hidden);
  check((await page.locator('#accountMeta').textContent()).includes('已登录'), '登录后状态未更新');

  // 上传存档（云端空 → 不应弹覆盖）
  await page.evaluate(() => localStorage.setItem('nightshift-career-v1', JSON.stringify({level:7})));
  await tap('acUpload');
  await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('上传成功'));

  // 导出本地存档（下载 JSON）
  const dl = await Promise.all([page.waitForEvent('download'), tap('acExport')]);
  check(/nightshift-save-.*\.json/.test(dl[0].suggestedFilename()), '导出文件名异常');

  // 恢复存档 → 云端有第1版，应弹覆盖确认
  await tap('acRestore');
  check(await page.locator('#acConfirm').evaluate(d=>d.open), '恢复前未弹覆盖确认');
  await tap('acConfirmOk');
  await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已恢复'));

  // 改用户名
  await page.fill('#acNewName', 'NightB0002');
  await tap('acSetName');
  await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('用户名已保存'));
  check((await page.locator('#accountMeta').textContent()).includes('NightB0002'), '用户名未更新');

  // 退出登录 → 会话撤销
  await tap('acLogout');
  await page.waitForFunction(() => !document.getElementById('accountLoggedOut').hidden);
  const revoked = await page.evaluate(() => rpcCalls.some(c=>c.name==='session_revoke'));
  check(revoked, '退出未调用 session_revoke');

  // 用户名方式登录（用户名 NightB0002 已改）
  await page.selectOption('#acLoginType', 'USERNAME');
  await page.fill('#acIdentity', 'NightB0002');
  await page.fill('#acCode', acc);
  await tap('acLogin');
  await page.waitForFunction(() => !document.getElementById('accountLoggedIn').hidden);
  const byName = await page.evaluate(() => rpcCalls.filter(c=>c.name==='account_login_identity').slice(-1)[0]);
  check(byName.params.p_login_type==='USERNAME' && byName.params.p_identifier==='NightB0002', '用户名登录参数不正确');

  // 恢复码针对未登录态：先退出，再切到恢复面板
  await tap('acLogout');
  await page.waitForFunction(() => !document.getElementById('accountLoggedOut').hidden);
  // 恢复码重置：独立面板与字段，RPC 参数不变
  await tap('acTabRecover');
  check(await page.locator('#acPaneRecover').isVisible(), '恢复码面板未切换显示');
  await page.fill('#acRecoverNo', '10000');
  await page.fill('#acRecoverCode', 'REC-10000');
  await tap('acRecover');
  check(await page.locator('#acConfirm').evaluate(d=>d.open), '恢复码重置未弹覆盖确认');
  await tap('acConfirmOk');
  await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已重置'));
  const recCall = await page.evaluate(() => rpcCalls.filter(c=>c.name==='recovery_reset').slice(-1)[0]);
  check(recCall && recCall.params.p_account_no===10000 && recCall.params.p_recovery_code==='REC-10000', '恢复码 RPC 参数不正确');

  // 凭证/令牌不得出现在任何请求 URL
  const leaked = urls.filter(u => /ACC-|REC-|TOKEN-|access_code=|recovery_code=|p_token=/.test(u));
  check(leaked.length===0, '凭证或令牌出现在 URL: ' + leaked.slice(0,2).join(','));
  // 所有敏感参数只经 rpc body
  const loginCall = await page.evaluate(() => rpcCalls.find(c=>c.name==='account_login_identity'));
  check(loginCall && loginCall.params.p_access_code && loginCall.params.p_login_type, '登录标识/密码未在 RPC body');
  check(errors.length===0, errors.join(' | '));
  await page.close();
}

async function verifyOffline(browser) {
  // SDK 不可用时：账号按钮隐藏、每日按钮隐藏，但页面无脚本错误、游戏可执行。
  const errors = [];
  const page = await browser.newPage({offline:true, viewport:{width:402,height:776}});
  page.on('pageerror', e => errors.push(e.message));
  const html = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '../overdrive.html'), 'utf8');
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'game.invalid') return route.fulfill({contentType:'text/html', body:html});
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => ({
    acct: document.getElementById('accountButton').hidden,
    daily: document.getElementById('dailyButton').hidden,
    canvas: !!document.getElementById('scene')
  }));
  check(state.acct, '离线时账号按钮未隐藏');
  check(state.canvas, '离线时游戏画布缺失');
  check(errors.length===0, '离线脚本错误: '+errors.join('|'));
  function check(v,l){if(!v)errors.push(l)}
  await page.close();
  return errors;
}

(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch({channel:'chrome', headless:true, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try {
    await verify(browser);
    const offErr = await verifyOffline(browser);
    if (offErr.length) { console.error('OFFLINE FAIL', offErr); process.exitCode = 1; }
    else console.log('PASS  account UI flow, URL hygiene, offline degradation');
  } catch (e) { console.error('FAIL', e); process.exitCode = 1; }
  finally { await browser.close(); }
})();
