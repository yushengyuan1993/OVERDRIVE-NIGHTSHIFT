// 账号管理页视口布局验证（模拟视口，非真机；注入模拟 SDK，不发真实云端请求）
// 覆盖管理员已授权态在手机竖屏、手机横屏、PC 下的可读性、无横向溢出与控件可达性。
// 用法：node tests/account-admin-viewport.cjs（需 Playwright + Chrome）
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const HTML = 'file://' + path.join(__dirname, '../account-admin.html');
const STUB = `
window.__session = window.__initSession || null;
window.__rpcResponses = window.__initResponses || {};
window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
  auth:{getSession:async()=>({data:window.__session,error:null}),signInWithOAuth:async()=>({data:{url:'https://example.invalid/oauth'},error:null}),signOut:async()=>({error:null})},
  database:{rpc:async(name)=>{const r=window.__rpcResponses[name];return r?{data:r,error:null}:{data:null,error:{message:'unexpected rpc '+name}}}}
})};`;
const VIEWPORTS = [
  { name: '手机竖屏 390x844', w: 390, h: 844 },
  { name: '手机横屏 844x390', w: 844, h: 390 },
  { name: 'PC 1280x800', w: 1280, h: 800 }
];
const ADMIN_OK = {
  admin_probe: { status: 'OK', uid: 'uid-admin' },
  admin_account_lookup: { status: 'OK', account_no: 10000, username: '1', created_at: '2026-01-01', updated_at: '2026-01-01' }
};
const SUBMIT = { Lookup: 'adminLookupBtn', Create: 'adminCreateBtn', Rename: 'adminRenameBtn', Reset: 'adminResetBtn', SetPassword: 'adminSetPasswordBtn' };

(async () => {
  let pass = 0, total = 0;
  const ck = (n, ok, d = '') => { total++; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const noOverflow = page => page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.addInitScript((v) => { window.__initSession = v.session; window.__initResponses = v.responses; },
        { session: { user: { id: 'uid-admin' } }, responses: ADMIN_OK });
      await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
      await page.goto(HTML, { waitUntil: 'load' });
      await page.waitForFunction(() => !document.getElementById('adminPanel').hidden, { timeout: 10000 });

      const geo = await noOverflow(page);
      ck(`[${vp.name}] 无横向溢出`, geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);

      let reach = true, detail = '', minTouch = true, rendered = true;
      for (const tab of ['Lookup', 'Create', 'Rename', 'Reset', 'SetPassword']) {
        await page.click('#subBtn' + tab);
        const id = SUBMIT[tab];
        try {
          await page.locator('#' + id).scrollIntoViewIfNeeded({ timeout: 3000 });
          if (!(await page.locator('#' + id).isVisible())) { reach = false; detail += id + '不可见;'; }
          const box = await page.locator('#' + id).boundingBox();
          if (!box || box.height < 44) { minTouch = false; detail += id + '高度不足;'; }
          if (!box || box.width <= 0) rendered = false;
        } catch (e) { reach = false; detail += id + '异常;'; }
      }
      ck(`[${vp.name}] 五个管理操作按钮均已渲染`, rendered, detail);
      ck(`[${vp.name}] 管理按钮触摸高度≥44px`, minTouch, detail);
      ck(`[${vp.name}] 五个按钮均可滚动到达`, reach, detail);

      await page.click('#tabSelfBtn');
      await page.click('#selfBtnCreate');
      await page.locator('#selfCreateBtn').scrollIntoViewIfNeeded({ timeout: 3000 });
      ck(`[${vp.name}] 玩家自助入口按钮可达`, await page.locator('#selfCreateBtn').isVisible());
      const geo2 = await noOverflow(page);
      ck(`[${vp.name}] 玩家自助视图无横向溢出`, geo2.scrollW <= geo2.clientW + 1, `scrollW=${geo2.scrollW} clientW=${geo2.clientW}`);
      await ctx.close();
    }
  } finally { await browser.close(); }
  const passCount = pass;
  console.log(`\n${passCount}/${total} checks passed`);
  if (passCount !== total) process.exitCode = 1;
})().catch(e => { console.error('ERROR', e); process.exit(1); });
