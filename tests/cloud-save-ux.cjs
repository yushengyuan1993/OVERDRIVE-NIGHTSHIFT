// 云存档使用体验优化 · 前端隔离验证
// 内存 mock SDK + 合成存档，桌面 Chrome 模拟视口（非实体真机、非微信内核）。
// 覆盖：空云档/首次上传/两设备分歧/并发更新/断网/存储不足/恢复及撤销/部分写入回滚/
//       敏感键保护/登录态与未登录态/竖屏横屏 PC 布局。不使用真实玩家存档。
// 用法：NODE_PATH=$(npm root -g) node tests/cloud-save-ux.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '../overdrive.html'), 'utf8');
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

// 可控 mock SDK：账号 + save_download/upload，支持场景注入。
function fakeSdk() {
  window.__t = {
    saves: {},                 // uid -> {version, updated_at, payload}
    nextNo: 10000,
    sessions: {},
    staleOnce: false,          // 下一次 save_upload 返回 STALE_EXPORT（并升级云端版本）
    failCall: null,            // 指定 RPC 名抛错（模拟断网）
    callLog: [],
  };
  const T = window.__t;
  const uidOf = tok => T.sessions[tok] || null;
  const db = {
    async rpc(name, p) {
      T.callLog.push({ name, params: p });
      if (T.failCall === name) throw new Error('NETWORK_OFFLINE');
      if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear' } };
      if (name === 'my_rank') return { data: null };
      if (name === 'account_create') {
        const no = T.nextNo++, acc = 'ACC-' + no, rec = 'REC-' + no;
        return { data: { account_no: no, access_code: acc, recovery_code: rec } };
      }
      if (name === 'account_login_identity') {
        const no = p.p_login_type === 'ACCOUNT_NO' ? Number(p.p_identifier) : 10000;
        const tok = 'TOKEN-' + no + '-' + Math.random().toString(36).slice(2);
        T.sessions[tok] = 'uid-' + no;
        return { data: { status: 'OK', token: tok, expires_at: '2029-01-01T00:00:00Z', username: 'Test' + no, account_no: no } };
      }
      if (name === 'resolve_session') return { data: uidOf(p.p_token) ? uidOf(p.p_token) : null };
      if (name === 'account_set_username') return { data: !!uidOf(p.p_token) };
      if (name === 'session_revoke') { delete T.sessions[p.p_token]; return { data: true }; }
      if (name === 'save_download') {
        const uid = uidOf(p.p_token); if (!uid) throw new Error('UNAUTHORIZED');
        const s = T.saves[uid];
        return s ? { data: { status: 'OK', payload: s.payload, version: s.version, updated_at: s.updated_at } }
                 : { data: { status: 'EMPTY', version: 0 } };
      }
      if (name === 'save_upload') {
        const uid = uidOf(p.p_token); if (!uid) throw new Error('UNAUTHORIZED');
        if (T.staleOnce) {
          T.staleOnce = false;
          const prev = T.saves[uid] || { version: 0, payload: { format: 'nightshift-save-v1', data: {} } };
          T.saves[uid] = { version: prev.version + 1, updated_at: new Date().toISOString(), payload: prev.payload };
          return { data: { status: 'STALE_EXPORT', cloud_version: T.saves[uid].version } };
        }
        const cur = T.saves[uid] ? T.saves[uid].version : 0;
        if (p.p_expected_version !== cur) return { data: { status: 'STALE_EXPORT', cloud_version: cur } };
        const v = cur + 1;
        T.saves[uid] = { version: v, updated_at: new Date().toISOString(), payload: p.p_payload };
        return { data: { status: 'OK', version: v } };
      }
      throw new Error('UNKNOWN_RPC_' + name);
    }
  };
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: db }) };
}

const SAVE_KEYS = {
  career: 'nightshift-career-v1',
  garage: 'nightshift-garage-v1',
  maps: 'nightshift-maps-v1',
  recordA: 'nightshift-record-v1-port-clear',
  trialA: 'nightshift-trial-v1-port-clear',
  session: 'nightshift-account-session',
  profile: 'nightshift-account-profile',
  player: 'nightshift-daily-player',
  queue: 'nightshift-daily-queue-v1',
};
function career(lv, races, wins, credits) {
  return JSON.stringify({ xp: Math.max(0, (lv - 1) * 500), races, wins, credits, owned: ['no77', 'sun'], meters: 0 });
}
function garage() { return JSON.stringify({ selected: 0, custom: [], numbers: [6] }); }

async function newPage(browser, vp) {
  const page = await browser.newPage({ offline: true, hasTouch: vp.touch, isMobile: vp.touch, viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce' });
  page.on('pageerror', e => { page.__errs = page.__errs || []; page.__errs.push(e.message); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: HTML });
    if (url.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 12000 });
  return page;
}
async function login(page) {
  await page.evaluate(() => { document.getElementById('accountButton').click(); });
  await page.fill('#acIdentity', '10000');
  await page.fill('#acCode', 'ACC-10000');
  await page.evaluate(() => document.getElementById('acLogin').click());
  await page.waitForFunction(() => !document.getElementById('accountLoggedIn').hidden, { timeout: 12000 });
}
async function setLocal(page, obj) {
  await page.evaluate(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, obj);
}
async function note(page) { return page.locator('#accountNote').textContent(); }
async function confirmOk(page) {
  await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
  await page.evaluate(() => document.getElementById('acConfirmOk').click());
}
async function act(page, id) { await page.evaluate(x => document.getElementById(x).click(), id); }
async function waitNote(page, re, timeout = 8000) {
  await page.waitForFunction(r => new RegExp(r).test(document.getElementById('accountNote').textContent), re.source, { timeout });
}
async function waitVerdict(page, re, timeout = 8000) {
  await page.waitForFunction(r => new RegExp(r).test(document.getElementById('acSyncVerdict').textContent), re.source, { timeout });
}
function seeded() {
  return {
    [SAVE_KEYS.career]: career(3, 10, 4, 1200),
    [SAVE_KEYS.garage]: garage(),
    [SAVE_KEYS.maps]: JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000001'] }),
    [SAVE_KEYS.recordA]: JSON.stringify({ pb: 62000, lap: 30000 }),
    [SAVE_KEYS.trialA]: JSON.stringify({ time_ms: 58000 }),
  };
}

(async () => {
  const { chromium: pw } = require('playwright');
  const browser = await pw.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const VPS = [
    { name: '竖屏短 360×540', w: 360, h: 540, touch: true },
    { name: '竖屏 402×776', w: 402, h: 776, touch: true },
    { name: '横屏 776×402', w: 776, h: 402, touch: true },
    { name: 'PC 1280×800', w: 1280, h: 800, touch: false },
  ];
  try {
    // ===== 场景 1：空云档 + 首次上传（四视口）=====
    for (const vp of VPS) {
      const page = await newPage(browser, vp);
      await login(page);
      await waitVerdict(page, /云端暂无存档|进度摘要一致|进度不同/);
      check(`${vp.name} 空云档状态文案`, /云端暂无存档/.test(await page.locator('#acSyncVerdict').textContent()));

      await setLocal(page, seeded());
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /云端暂无存档/, 5000);
      await act(page, 'acUpload');
      await waitNote(page, /上传成功/);
      check(`${vp.name} 首次上传成功`, /上传成功 · 云端第 1 版/.test(await note(page)));
      check(`${vp.name} 上传后云端版本显示`, /版本 1/.test(await page.locator('#acCloudTime').textContent()));
      check(`${vp.name} 无脚本错误`, !(page.__errs || []).length, (page.__errs || []).join('|'));
      await page.close();
    }

    // ===== 场景 2：两设备分歧（本机 LV3 / 云端 LV7）=====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      // 注入云端存档：LV7
      await page.evaluate(() => {
        const uid = Object.keys(window.__t.sessions)[0] && window.__t.sessions[Object.keys(window.__t.sessions)[0]];
        const payload = { format: 'nightshift-save-v1', data: {
          'nightshift-career-v1': JSON.stringify({ xp: 3000, races: 30, wins: 20, credits: 9000, owned: ['no77', 'sun', 'jade'] }),
          'nightshift-garage-v1': JSON.stringify({ selected: 0, custom: [], numbers: [6] }),
          'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001', 'R1-0000002'], recent: [] }),
        } };
        window.__t.saves[uid] = { version: 5, updated_at: new Date().toISOString(), payload };
      });
      await setLocal(page, seeded()); // 本机 LV3
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /进度不同|同步状态检查失败/, 5000);
      check('分歧：状态标记 data-diff=1', await page.locator('#acSyncPair').getAttribute('data-diff') === '1');
      const verdict = await page.locator('#acSyncVerdict').textContent();
      check('分歧：提示未自动合并', /不同/.test(verdict) && /未做自动合并/.test(verdict));
      const localTxt = await page.locator('#acLocalSummary').textContent();
      const cloudTxt = await page.locator('#acCloudSummary').textContent();
      check('分歧：本机摘要 LV3', /LV\.3/.test(localTxt));
      check('分歧：云端摘要 LV7', /LV\.7/.test(cloudTxt));

      // 上传本机 → 覆盖前确认展示双方摘要与后果
      await act(page, 'acUpload');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
      const ctext = await page.locator('#acConfirmText').textContent();
      check('覆盖确认：展示云端版本与双方摘要', /第 5 版/.test(ctext) && /云端摘要/.test(ctext) && /本机摘要/.test(ctext));
      check('覆盖确认：说明后果', /后果/.test(ctext) && /历史版本/.test(ctext));
      await confirmOk(page);
      await waitNote(page, /上传成功/);
      check('分歧：上传本机后云端版本递增', /云端第 6 版/.test(await note(page)));
      check('分歧：无脚本错误', !(page.__errs || []).length, (page.__errs || []).join('|'));
      await page.close();
    }

    // ===== 场景 3：并发更新（STALE_EXPORT）→ 重新展示最新信息，不自动覆盖 =====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      await setLocal(page, seeded());
      await page.evaluate(() => { window.__t.staleOnce = true; });
      await act(page, 'acUpload');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 8000 });
      const ctext = await page.locator('#acConfirmText').textContent();
      check('并发：展示最新云端摘要', /其他设备更新/.test(ctext) && /最新云端摘要/.test(ctext));
      check('并发：未自动覆盖提示', /未执行覆盖/.test(ctext));
      await confirmOk(page);
      await waitNote(page, /云端已更新至第 \d+ 版，未覆盖/, 8000);
      check('并发：STALE 后未自动覆盖', /未覆盖/.test(await note(page)));
      check('并发：无脚本错误', !(page.__errs || []).length, (page.__errs || []).join('|'));
      await page.close();
    }

    // ===== 场景 4：恢复 + 撤销 + 敏感键保护 + 刷新后摘要 =====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      const seed = seeded();
      await setLocal(page, seed);
      // 注入云端 LV7（与本机不同）
      await page.evaluate(() => {
        const uid = Object.values(window.__t.sessions)[0];
        window.__t.saves[uid] = { version: 3, updated_at: new Date().toISOString(), payload: { format: 'nightshift-save-v1', data: {
          'nightshift-career-v1': JSON.stringify({ xp: 3000, races: 30, wins: 20, credits: 9000, owned: [] }),
          'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
        } } };
      });
      // 设敏感键为特定值
      const sensitive = {
        [SAVE_KEYS.session]: 'SESS-KEEP', [SAVE_KEYS.profile]: 'PROF-KEEP',
        [SAVE_KEYS.player]: 'PLAYER-KEEP', [SAVE_KEYS.queue]: 'QUEUE-KEEP',
      };
      await setLocal(page, sensitive);
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /进度不同|云端暂无存档/, 5000);
      await act(page, 'acRestore');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
      const ctext = await page.locator('#acConfirmText').textContent();
      check('恢复确认：说明备份位置与范围', /备份/.test(ctext) && /nightshift-save-backup-v1/.test(ctext) && /撤销/.test(ctext));
      await confirmOk(page);
      await waitNote(page, /已恢复云端存档/, 8000);
      check('恢复：备份键已写入', await page.evaluate(() => !!localStorage.getItem('nightshift-save-backup-v1')));
      check('恢复：显示撤销与刷新按钮', await page.locator('#acUndoFoot').isVisible());
      // 恢复后 career 应为云端 LV7
      check('恢复：本机 career 被覆盖为云端', JSON.parse(await page.evaluate(k => localStorage.getItem(k), SAVE_KEYS.career)).xp === 3000);
      // 敏感键不变
      const afterSensitive = await page.evaluate(o => { const r = {}; for (const k of Object.values(o)) r[k] = localStorage.getItem(k); return r; }, SAVE_KEYS);
      check('恢复：登录会话未被覆盖', afterSensitive[SAVE_KEYS.session] === 'SESS-KEEP');
      check('恢复：账号资料未被覆盖', afterSensitive[SAVE_KEYS.profile] === 'PROF-KEEP');
      check('恢复：游客榜单身份未被覆盖', afterSensitive[SAVE_KEYS.player] === 'PLAYER-KEEP');
      check('恢复：待提交队列未被覆盖', afterSensitive[SAVE_KEYS.queue] === 'QUEUE-KEEP');
      check('恢复：备份键未被快照收集', await page.evaluate(() => {
        const b = JSON.parse(localStorage.getItem('nightshift-save-backup-v1'));
        return !('nightshift-save-backup-v1' in b.snapshot.data) && !('nightshift-save-meta-v1' in b.snapshot.data);
      }));

      // 撤销恢复
      await act(page, 'acUndo');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
      await confirmOk(page);
      await waitNote(page, /已撤销恢复/, 8000);
      check('撤销：career 回到恢复前 LV3', JSON.parse(await page.evaluate(k => localStorage.getItem(k), SAVE_KEYS.career)).xp === 1000);
      check('撤销：敏感键仍不变', await page.evaluate(k => localStorage.getItem(k), SAVE_KEYS.player) === 'PLAYER-KEEP');
      check('恢复撤销：无脚本错误', !(page.__errs || []).length, (page.__errs || []).join('|'));
      await page.close();
    }

    // ===== 场景 5：存储不足 → 备份校验失败 → 不覆盖 =====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      await page.evaluate(() => {
        const uid = Object.values(window.__t.sessions)[0];
        window.__t.saves[uid] = { version: 2, updated_at: new Date().toISOString(), payload: { format: 'nightshift-save-v1', data: { 'nightshift-career-v1': JSON.stringify({ xp: 5000 }) } } };
      });
      await setLocal(page, seeded());
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /进度不同|云端暂无存档/, 5000);
      // 让备份键写入抛 QuotaExceeded
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'nightshift-save-backup-v1') throw new DOMException('quota', 'QuotaExceededError'); return orig.call(this, k, v); };
      });
      await act(page, 'acRestore');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
      await confirmOk(page);
      await waitNote(page, /备份失败/, 8000);
      check('存储不足：备份失败中止恢复', /备份失败.*未改动.*未执行恢复/.test(await note(page)));
      check('存储不足：本机未被覆盖', JSON.parse(await page.evaluate(k => localStorage.getItem(k), SAVE_KEYS.career)).xp === 1000);
      await page.close();
    }

    // ===== 场景 6：断网 → RPC 失败给离线提示，可继续游玩 =====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      await page.evaluate(() => { window.__t.failCall = 'save_download'; });
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /同步状态检查失败|离线/, 5000);
      check('断网：状态区显示离线提示', /离线/.test(await page.locator('#acSyncVerdict').textContent()));
      check('断网：游戏画布仍在', await page.locator('#scene').count() > 0);
      check('断网：无脚本错误', !(page.__errs || []).length, (page.__errs || []).join('|'));
      await page.close();
    }

    // ===== 场景 7：部分写入回滚 → 失败而非“已恢复” =====
    {
      const page = await newPage(browser, VPS[1]);
      await login(page);
      const before = seeded();
      await setLocal(page, before);
      await page.evaluate(() => {
        const uid = Object.values(window.__t.sessions)[0];
        // 云端含多个键，恢复时会按顺序写；让第二个键写入失败
        window.__t.saves[uid] = { version: 4, updated_at: new Date().toISOString(), payload: { format: 'nightshift-save-v1', data: {
          'nightshift-career-v1': JSON.stringify({ xp: 9999, races: 1 }),
          'nightshift-garage-v1': JSON.stringify({ selected: 1, numbers: [7] }),
          'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
        } } };
      });
      await act(page, 'acRefreshSync');
      await waitVerdict(page, /进度不同|云端暂无存档/, 5000);
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        let failed = false;
        Storage.prototype.setItem = function (k, v) {
          // 只在恢复写入时失败一次；回滚需要再次写回该键，仍保持原有“失败且回滚”断言语义。
          if (k === 'nightshift-garage-v1' && !failed) { failed = true; throw new Error('WRITE_FAIL'); }
          return orig.call(this, k, v);
        };
      });
      await act(page, 'acRestore');
      await page.waitForFunction(() => document.getElementById('acConfirm').open, { timeout: 5000 });
      await confirmOk(page);
      await waitNote(page, /恢复失败且已回滚/, 8000);
      check('部分写入：提示失败且回滚', /恢复失败且已回滚/.test(await note(page)));
      check('部分写入：首键已回滚为原值', JSON.parse(await page.evaluate(k => localStorage.getItem(k), SAVE_KEYS.career)).xp === 1000);
      await page.close();
    }

    // ===== 场景 8：未登录态 → 不显示状态区、不触发存档 RPC =====
    {
      const page = await newPage(browser, VPS[1]);
      await page.evaluate(() => document.getElementById('accountButton').click());
      check('未登录：登录面板可见', await page.locator('#accountLoggedOut').isVisible());
      check('未登录：登录态存档区隐藏', await page.locator('#accountLoggedIn').isHidden());
      const saveCalls = await page.evaluate(() => window.__t.callLog.filter(c => c.name === 'save_download' || c.name === 'save_upload').length);
      check('未登录：不触发存档 RPC', saveCalls === 0, `calls=${saveCalls}`);
      await page.close();
    }
  } catch (e) {
    console.error('EXCEPTION', e && e.stack || e);
    check('测试执行无异常', false, String(e && e.message || e));
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  console.log('边界：桌面 Chrome 模拟视口 + 内存 mock SDK，非实体真机/微信内核；未连接真实云端，未使用真实玩家存档。');
  if (failed.length) process.exitCode = 1;
})();
