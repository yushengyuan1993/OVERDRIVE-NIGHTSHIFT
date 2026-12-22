// A5 云存档恢复撤销修复：离线隔离页 + 模拟 SDK + 合成存档，真实页面按钮操作。
// 保留原 A5 报告；本脚本只测 undoSave 的真实 UI 路径，不访问线上、不读写真实玩家数据。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a5-restore-undo');
const VIEWS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const K = {
  v1: 'nightshift-trial-v1-port',
  career: 'nightshift-career-v1',
  v2: 'nightshift-trial-v2-bay-weather-storm',
  v2b: 'nightshift-trial-v2-ice-weather-storm',
  other: 'nightshift-trial-v2-ice',
  guest: 'nightshift-daily-player',
  queue: 'nightshift-daily-queue-v1',
  session: 'nightshift-account-session',
  profile: 'nightshift-account-profile',
  backup: 'nightshift-save-backup-v1',
};
const BASE_TIME = 12.3, CLOUD_TIME = 45.6;
function ghost(sec) {
  const n = 677, a = []; // 夜港 L=2028，L/sampleStep+1=677
  for (let i = 0; i < n; i++) a.push([Math.round(sec * 1000 * i / (n - 1)), 0, 0, 0]);
  return JSON.stringify({ time: sec, samples: a });
}
const BASE_DATA = {
  [K.v1]: ghost(BASE_TIME),
  [K.career]: JSON.stringify({ xp: 500, credits: 1111, races: 5, wins: 1, owned: [] }),
};
const CLOUD_DATA = {
  [K.v1]: ghost(CLOUD_TIME),
  [K.career]: JSON.stringify({ xp: 900, credits: 9999, races: 9, wins: 4, owned: [] }),
  [K.v2]: 'v2-cloud-value',
};
const CLOUD2_DATA = { ...CLOUD_DATA, [K.v2b]: 'v2b-cloud-value' };

const PROBE = `
window.__probe={
  state(){
    return {phase,notice:$('notice').textContent,daily:!!dailyRun,rule:activeTrialRule,
      trialKey:trialKey(activeTrialRule),trialBest:trialBest?trialBest.time:null,
      trialValid:trialBest?validTrial(trialBest):false,pb,lapRecord,
      career:readBest('nightshift-career-v1')?.credits??null,
      accountNote:$('accountNote').textContent,undoHidden:$('acUndoFoot').hidden,
      restoreVisible:!document.getElementById('accountLoggedIn').hidden&&!document.getElementById('acRestore').hidden,
      loggedOutVisible:!document.getElementById('accountLoggedOut').hidden};
  },
  get(k){return localStorage.getItem(k)},
  set(k,v){localStorage.setItem(k,v)},
  del(k){localStorage.removeItem(k)},
  readRule(rule){readRecord(rule);return this.state()},
  keys(){return Object.keys(localStorage)},
  rpc(){return window.__rpcCalls||[]}
};
window.__probeReady=1;
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.__rpcCalls.push({ name, p });
        if (name === 'resolve_session') return { data: p.p_token === window.__synthToken ? 'uid-synth' : null };
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10098, username: 'a5_undo_verify' } };
        if (name === 'save_download') return { data: { status: 'OK', version: window.__cloudVersion || 7, updated_at: '2026-12-22T00:00:00.000Z', payload: window.__cloudPayload } };
        if (name === 'save_upload') return { data: { status: 'OK', version: 8 } };
        if (name === 'my_rank') return { data: null };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        return { data: null };
      }
    }
  }) };
}

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '真实页面按钮' });
}

async function makePage(browser, vp, loggedIn) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  const base = { ...BASE_DATA, [K.guest]: 'A5-UNDO-TOURIST', [K.queue]: JSON.stringify([{ submission_id: 'synth-1', challenge_id: 1, created_at: Date.now() }]) };
  await ctx.addInitScript(({ loggedIn, base, cloud, cloud2 }) => {
    window.__synthToken = 'SYNTH-A5-UNDO';
    window.__defaultCloud = { format: 'nightshift-save-v1', exported_at: '2026-12-22T00:00:00.000Z', data: cloud };
    window.__cloud2 = { format: 'nightshift-save-v1', exported_at: '2026-12-22T00:00:00.000Z', data: cloud2 };
    window.__cloudPayload = window.__defaultCloud;
    window.__cloudVersion = 7;
    window.__faults = [];
    const map = { set: 'setItem', get: 'getItem', remove: 'removeItem' };
    for (const [op, method] of Object.entries(map)) {
      const orig = Storage.prototype[method];
      Storage.prototype[method] = function (...args) {
        const key = args[0];
        for (const f of (window.__faults || []).slice()) {
          if (f.op === op && f.key === key) {
            f.count = (f.count || 0) + 1;
            if (f.count >= (f.after || 1)) {
              if (!f.persistent) window.__faults = window.__faults.filter(x => x !== f);
              throw new Error('模拟存储异常:' + op + ':' + key);
            }
          }
        }
        return orig.apply(this, args);
      };
    }
    if (localStorage.getItem('__a5_undo_boot') !== '1') {
      for (const [k, v] of Object.entries(base)) localStorage.setItem(k, v);
      if (loggedIn) {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10098, username: 'a5_undo_verify' }));
      }
      localStorage.setItem('__a5_undo_boot', '1');
    }
  }, { loggedIn, base, cloud: CLOUD_DATA, cloud2: CLOUD2_DATA });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));",
      "window.__saveProbe={collectSave,applySave,getBackup,fullSaveDiff};\nwindow.__undoProbe={undoSave,getBackup,LS_BACKUP};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));");
  if (!html.includes('__probeReady') || !html.includes('__undoProbe')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 20000 });
  return { ctx, page, errs };
}

const note = page => page.evaluate(() => document.getElementById('accountNote').textContent);
const waitNote = (page, text) => page.waitForFunction(t => document.getElementById('accountNote').textContent.includes(t), text, { timeout: 10000 });
async function openAccount(page) {
  if (await page.evaluate(() => document.getElementById('account').open)) return;
  await page.locator('#accountButton').click();
  await page.waitForTimeout(80);
}
async function confirmDialog(page) {
  await page.waitForFunction(() => document.getElementById('acConfirm').open, null, { timeout: 5000 });
  await page.locator('#acConfirmOk').click();
}
async function doRestore(page) {
  await page.evaluate(() => { document.getElementById('accountNote').textContent = ''; });
  await page.locator('#acRestore').click();
  await confirmDialog(page);
}
async function doUndo(page) {
  await page.evaluate(() => { document.getElementById('accountNote').textContent = ''; document.getElementById('acUndoFoot').hidden = false; });
  await page.locator('#acUndo').click();
  await confirmDialog(page);
}
async function reset(page) {
  await page.evaluate(() => {
    const keep = new Set(['nightshift-account-session', 'nightshift-account-profile', 'nightshift-daily-player', 'nightshift-daily-queue-v1']);
    for (const k of Object.keys(localStorage)) if (!keep.has(k)) localStorage.removeItem(k);
    localStorage.removeItem('__a5_undo_boot');
    window.__faults = [];
    window.__cloudPayload = window.__defaultCloud;
    window.__cloudVersion = 7;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 20000 });
}
const vals = page => page.evaluate(k => ({
  v1: localStorage.getItem(k.v1), career: localStorage.getItem(k.career), v2: localStorage.getItem(k.v2),
  v2b: localStorage.getItem(k.v2b), other: localStorage.getItem(k.other), guest: localStorage.getItem(k.guest),
  queue: localStorage.getItem(k.queue), session: localStorage.getItem(k.session), profile: localStorage.getItem(k.profile),
  backup: localStorage.getItem(k.backup),
}), K);
const identityOk = v => v.guest === 'A5-UNDO-TOURIST' && JSON.parse(v.queue).length === 1 && JSON.parse(v.queue)[0].submission_id === 'synth-1';
const careerCredits = v => { try { return JSON.parse(v)?.credits ?? null; } catch { return null; } };
const syntheticIdentityOk = v => {
  try { return JSON.parse(v.session)?.token === 'SYNTH-A5-UNDO' && JSON.parse(v.profile)?.account_no === 10098; }
  catch { return false; }
};

async function verifyCombo(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    await openAccount(page);
    const ui = await page.evaluate(() => ({
      loggedOut: !document.getElementById('accountLoggedOut').hidden,
      loggedIn: !document.getElementById('accountLoggedIn').hidden,
      restoreVisible: !document.getElementById('accountLoggedIn').hidden && !document.getElementById('acRestore').hidden,
      undoHidden: document.getElementById('acUndoFoot').hidden,
    }));
    add(`${tag} 面板初始状态`, loggedIn ? (ui.loggedIn && ui.restoreVisible && ui.undoHidden) : (ui.loggedOut && !ui.loggedIn && !ui.restoreVisible), JSON.stringify(ui));
    if (!loggedIn) {
      await page.locator('#acIdentity').fill('10098');
      await page.locator('#acCode').fill('synth-code');
      await page.locator('#acLogin').click();
      await waitNote(page, '登录成功');
      const afterLogin = await page.evaluate(() => ({
        loggedIn: !document.getElementById('accountLoggedIn').hidden,
        restoreVisible: !document.getElementById('accountLoggedIn').hidden && !document.getElementById('acRestore').hidden,
      }));
      add(`${tag} 未登录态经真实登录进入恢复界面`, afterLogin.loggedIn && afterLogin.restoreVisible, JSON.stringify(afterLogin));
    }

    // 1. 恢复引入 v2 键 → 立即撤销。
    await doRestore(page);
    await waitNote(page, '已恢复云端存档');
    const r1 = await vals(page);
    add(`${tag} 恢复写入备份外 v2 键并覆盖旧值`, r1.v2 === 'v2-cloud-value' && r1.v1 === ghost(CLOUD_TIME) && identityOk(r1),
      JSON.stringify({ v2: r1.v2, v1Cloud: r1.v1 === ghost(CLOUD_TIME), identity: identityOk(r1) }));
    add(`${tag} 恢复不影响身份与游客队列`, syntheticIdentityOk(r1) && identityOk(r1),
      JSON.stringify({ session: !!r1.session, profile: !!r1.profile, guest: r1.guest, queue: r1.queue }));
    await doUndo(page);
    await waitNote(page, '已撤销恢复');
    const n1 = await note(page), u1 = await vals(page);
    add(`${tag} 撤销移除引入键并恢复备份原值`, u1.v2 === null && u1.v1 === ghost(BASE_TIME) && careerCredits(u1.career) === 1111 && identityOk(u1),
      JSON.stringify({ v2: u1.v2, v1Base: u1.v1 === ghost(BASE_TIME), career: u1.career }));
    add(`${tag} 撤销提示准确且一次性`, n1.includes('移除 1 项') && n1.includes('需刷新页面生效') && !n1.includes('完整还原') &&
      (await page.evaluate(() => document.getElementById('acUndoFoot').hidden)), n1);
    add(`${tag} 撤销后身份与游客队列不变`, syntheticIdentityOk(u1) && identityOk(u1),
      JSON.stringify({ session: !!u1.session, identity: identityOk(u1), guest: u1.guest, queue: u1.queue }));
    const backupGone = await page.evaluate(() => window.__saveProbe.getBackup() === null);
    add(`${tag} 撤销标记为一次性`, backupGone, 'backup=' + (backupGone ? 'null' : 'still available'));
    if (screenshots && vp.name === '竖屏402x776') await page.screenshot({ path: path.join(OUT, `undo-${loggedIn ? 'login' : 'guest'}-portrait.png`) });
    await page.evaluate(() => { document.getElementById('acUndoFoot').hidden = false; });
    await page.locator('#acRefresh').click();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
    const cache = await page.evaluate(() => window.__probe.readRule(1));
    add(`${tag} 刷新后游戏内缓存读取撤销值`, cache.trialBest === BASE_TIME && cache.trialValid && cache.career === 1111,
      JSON.stringify({ trialBest: cache.trialBest, valid: cache.trialValid, career: cache.career }));

    // 2. 恢复后修改引入键 / 新增其他键 → 撤销保留。
    await reset(page); await openAccount(page);
    await doRestore(page); await waitNote(page, '已恢复云端存档');
    await page.evaluate(k => { localStorage.setItem(k.v2, 'played-after-restore'); localStorage.setItem(k.other, 'played-later'); }, K);
    await doUndo(page); await waitNote(page, '已撤销恢复');
    const n2 = await note(page), u2 = await vals(page);
    add(`${tag} 撤销保留恢复后修改与新增`, u2.v2 === 'played-after-restore' && u2.other === 'played-later' && n2.includes('已保留 1 项') && !n2.includes('移除 1 项'),
      JSON.stringify({ v2: u2.v2, other: u2.other, note: n2 }));
    add(`${tag} 提示准确说明仅计入引入键`, n2.includes('已保留 1 项恢复后修改的新增进度') && !n2.includes('已保留 2 项'), n2);

    // 3. 旧备份无引入清单：不猜测删除，明确提示。
    await reset(page); await openAccount(page);
    const legacy = { at: '2026-12-22T00:00:00.000Z', cloud_version: 5, snapshot: { format: 'nightshift-save-v1', data: { ...BASE_DATA } } };
    await page.evaluate(({ legacy, v2 }) => { localStorage.setItem('nightshift-save-backup-v1', JSON.stringify(legacy)); localStorage.setItem(v2, 'legacy-keep'); }, { legacy, v2: K.v2 });
    await doUndo(page); await waitNote(page, '已撤销恢复');
    const n3 = await note(page), u3 = await vals(page);
    add(`${tag} 旧备份保留备份外键且提示无法完整识别`, u3.v2 === 'legacy-keep' && n3.includes('旧备份没有新增键清单'),
      JSON.stringify({ v2: u3.v2, note: n3 }));

    // 4a. 重复撤销：已被一次性标记拒绝，不会打开确认框。
    await page.evaluate(() => { document.getElementById('accountNote').textContent = ''; document.getElementById('acUndoFoot').hidden = false; });
    await page.locator('#acUndo').click();
    await page.waitForTimeout(120);
    const n4 = await note(page);
    add(`${tag} 重复撤销被拒绝`, n4.includes('没有可用的本机恢复备份'), n4);

    // 4b. 备份被新恢复替换：只撤销最近一次。
    await reset(page); await openAccount(page);
    await doRestore(page); await waitNote(page, '已恢复云端存档');
    const back1 = await page.evaluate(() => window.__saveProbe.getBackup());
    add(`${tag} 首次恢复生成含引入清单的备份`, !!back1 && back1.introduced && back1.introduced[K.v2] === 'v2-cloud-value' && !back1.pending,
      JSON.stringify({ at: back1?.at, introduced: Object.keys(back1?.introduced || {}), pending: back1?.pending }));
    await page.evaluate(() => { window.__cloudPayload = window.__cloud2; window.__cloudVersion = 8; });
    await doRestore(page); await waitNote(page, '已恢复云端存档');
    const back2 = await page.evaluate(() => window.__saveProbe.getBackup());
    add(`${tag} 新恢复替换备份`, !!back2 && back2.at !== back1.at && back2.introduced[K.v2b] === 'v2b-cloud-value',
      JSON.stringify({ at: back2?.at, introduced: Object.keys(back2?.introduced || {}) }));
    await doUndo(page); await waitNote(page, '已撤销恢复');
    const u4 = await vals(page);
    add(`${tag} 撤销仅作用于最近一次恢复`, u4.v2b === null && u4.v2 === 'v2-cloud-value' && u4.v1 === ghost(CLOUD_TIME),
      JSON.stringify({ v2b: u4.v2b, v2: u4.v2, v1Cloud: u4.v1 === ghost(CLOUD_TIME) }));
    let staleErr = '';
    try { await page.evaluate(b => window.__undoProbe.undoSave(b), back1); } catch (e) { staleErr = String(e.message || e); }
    add(`${tag} 旧备份副本不能再次撤销`, /备份已变化|该备份已撤销/.test(staleErr), staleErr);

    // 4c. 恢复前备份失败。
    await reset(page); await openAccount(page);
    await page.evaluate(k => { window.__faults = [{ op: 'set', key: k }]; }, K.backup);
    await doRestore(page); await waitNote(page, '备份失败');
    const n5 = await note(page), u5 = await vals(page);
    add(`${tag} 备份失败中止恢复`, u5.v2 === null && u5.v1 === ghost(BASE_TIME) && n5.includes('未执行恢复'),
      JSON.stringify({ v2: u5.v2, v1Base: u5.v1 === ghost(BASE_TIME), note: n5 }));

    // 4d. 恢复写入失败回滚 / 回滚再次失败提示。
    await reset(page); await openAccount(page);
    await page.evaluate(k => { window.__faults = [{ op: 'set', key: k }]; }, K.v2);
    await doRestore(page); await waitNote(page, '恢复失败且已回滚');
    const u6 = await vals(page);
    add(`${tag} 恢复写入失败整体回滚`, u6.v1 === ghost(BASE_TIME) && u6.v2 === null,
      JSON.stringify({ v1Base: u6.v1 === ghost(BASE_TIME), v2: u6.v2 }));
    await reset(page); await openAccount(page);
    await page.evaluate(k => { window.__faults = [{ op: 'set', key: k.v2 }, { op: 'set', key: k.v1, after: 2 }]; }, K);
    await doRestore(page); await waitNote(page, '回滚未完全成功');
    const n6 = await note(page);
    add(`${tag} 恢复回滚失败提示检查本机存档`, n6.includes('请检查本机存档'), n6);

    // 4e. 撤销写入失败回滚 / 回滚再次失败提示。
    await reset(page); await openAccount(page);
    await doRestore(page); await waitNote(page, '已恢复云端存档');
    await page.evaluate(k => { window.__faults = [{ op: 'remove', key: k }]; }, K.v2);
    await doUndo(page); await waitNote(page, '撤销失败');
    const u7 = await vals(page);
    add(`${tag} 撤销删除失败回滚未改动`, u7.v2 === 'v2-cloud-value' && u7.v1 === ghost(CLOUD_TIME),
      JSON.stringify({ v2: u7.v2, v1Cloud: u7.v1 === ghost(CLOUD_TIME) }));
    await reset(page); await openAccount(page);
    await doRestore(page); await waitNote(page, '已恢复云端存档');
    await page.evaluate(k => { window.__faults = [{ op: 'remove', key: k.v2 }, { op: 'set', key: k.v1, after: 2 }]; }, K);
    await doUndo(page); await waitNote(page, '回滚未完全成功');
    const n7 = await note(page);
    add(`${tag} 撤销回滚失败提示检查本机存档`, n7.includes('请检查本机存档'), n7);

    const calls = await page.evaluate(() => window.__rpcCalls || []);
    add(`${tag} 未见成绩提交或真实写入`, !calls.some(c => ['submit_result', 'save_upload', 'claim_entry'].includes(c.name)),
      JSON.stringify(calls.map(c => c.name)));
    add(`${tag} 无页面脚本错误`, errs.length === 0, JSON.stringify(errs));
  } finally {
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let chrome = 'unknown';
  try { chrome = execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version'], { encoding: 'utf8' }).trim(); } catch (_) {}
  const html = fs.readFileSync(HTML, 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  const one = process.argv.includes('--one');
  try {
    for (const vp of (one ? VIEWS.slice(0, 1) : VIEWS)) {
      for (const loggedIn of (one ? [true] : [false, true])) await verifyCombo(browser, vp, loggedIn, true);
    }
  } finally {
    await browser.close();
  }
  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, chrome,
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；真实页面按钮；桌面 Chrome 模拟视口，非实体手机',
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      environment: VIEWS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录(经真实登录按钮)',
    },
    summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'a5-restore-undo-browser-report.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
