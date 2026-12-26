// 第三阶段音效优化 · 部署后精简线上验证
// 桌面 Chrome 视口模拟（非实体手机）：竖屏 375x667 / 横屏 667x375 / PC 1280x800 × 登录/未登录。
// 覆盖：线上 HTML 与压缩产物一致、声音开关、音量设置、开赛/暂停/继续、上海/雾岭入口与持续声源不累积。
// 只读边界：不修改真实账号资料/密码/云端存档/成绩；登录态仅使用测试账号 10007 界面登录并随后界面退出撤销临时会话。
// 音频观测仅通过 addInitScript 注入 Web Audio 只读探针，不改写线上 HTML；不代表主观听感通过。
// 运行：NODE_PATH="$(npm root -g)" node tests/audio-stage-three-online-check.cjs
'use strict';
const crypto = require('crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const H = require('./shanghai-browser-harness.cjs');

const LIVE = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ORIGIN = 'https://overdrive-nightshift-63026.app.workbuddy.host';
const ACCOUNT_NO = 10007;
const PASSWORD = 'H6FBx8';
const ROOT = path.join(__dirname, '..');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/audio-upgrade-stage-three/online');
const SHOTS = path.join(OUTDIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'p375', name: '竖屏375x667', w: 375, h: 667, touch: true },
  { key: 'l667', name: '横屏667x375', w: 667, h: 375, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const LABELS = ['总音量', '背景音乐', '赛车音效', '环境音效', '界面音效'];
const CHANNELS = ['master', 'music', 'motor', 'world', 'ui'];
const DEFAULTS = [80, 40, 80, 60, 60];
const DEFAULTS_CH = [.576, .4, .8, .6, .6];
const FORBIDDEN_WRITES = [
  'submit_result', 'submit_result_with_ghost', 'claim_entry', 'save_upload',
  'create_friend_target', 'revoke_public_ghost', 'recovery_reset',
  'account_set_username', 'account_set_password', 'account_create',
];
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const results = [];
const env = {
  date: '2026-12-26',
  liveUrl: LIVE,
  sourceSha256: sha256(fs.readFileSync(path.join(ROOT, 'overdrive.html'))),
  artifactSha256: null,
  liveHtmlSha256: null,
  liveHttpStatus: null,
  browser: null,
  viewports: VIEWPORTS.map(v => `${v.name}(${v.w}x${v.h}${v.touch ? ',触控视口模拟' : ',桌面视口'})`),
  account: ACCOUNT_NO,
  sessionTokenHashes: [],
  notes: [
    '桌面 Chrome 视口模拟，非实体手机；真实部署页面与真实云端 SDK/RPC/PostgreSQL。',
    '音频观测仅通过 Web Audio 只读探针（内存注入，不改写线上 HTML）；不代表实体扬声器/人工试听通过。',
    '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；仅记录 token SHA-256 前 12 位，不保存明文。',
    '不点击上传/恢复/保存用户名/改密码/每日开始/分享/提交成绩；比赛仅启动、暂停、继续、退出，未冲线或提交成绩。',
  ],
};

function check(item, ok, detail = '') {
  const d = typeof detail === 'string' ? detail : JSON.stringify(detail);
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 800)));
}
const safeErr = e => ({ error: String(e && e.message || e).slice(0, 500) });
const close = (a, b, t = .003) => typeof a === 'number' && Math.abs(a - b) <= t;
const chOk = s => !!s && !!s.channels && CHANNELS.every((k, i) => close(s.channels[k], DEFAULTS_CH[i]));
const sustained5 = s => {
  const osc = s.live.filter(x => x.kind === 'OscillatorNode');
  const buf = s.live.filter(x => x.kind === 'AudioBufferSourceNode');
  const low = osc.filter(x => x.type === 'sine').find(o => osc.some(c => c !== o && Math.abs(c.freq - 2 * o.freq) <= Math.max(.8, c.freq * .02)));
  return s.liveSources === 5 && s.startedTotal - s.stoppedTotal === 5 && osc.length === 4 && buf.length === 1 &&
    (s.liveByKind.buffer || 0) === 1 && !!low && !!s.bodyFilter &&
    osc.every(o => o.channels.includes('motor')) && buf[0].channels.includes('motor') && buf[0].channels.includes('world');
};
const audio = page => page.evaluate(() => window.__AUDIO_SUMMARY__());

async function hitInfo(page, sel) {
  try { await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 8000 }); } catch (_) {}
  await page.waitForTimeout(50);
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return { missing: true };
    const cs = getComputedStyle(el);
    if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden') return { hidden: true };
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      w: Math.round(r.width), h: Math.round(r.height),
      inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      hit: !!top && (top === el || el.contains(top)), hitEl: top && (top.id || top.tagName || String(top.className)),
    };
  }, sel);
}
async function clickSafe(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 10000 });
  if (vp.touch) await loc.tap({ timeout: 10000 }); else await loc.click({ timeout: 10000 });
  await page.waitForTimeout(90);
}
async function waitReady(page) {
  await page.waitForFunction(() => !!window.OD && !document.getElementById('dailyButton').hidden && !!document.getElementById('accountButton'), null, { timeout: 60000 });
}
async function openTools(page, vp) {
  const exp = await page.evaluate(() => document.getElementById('moreTools').getAttribute('aria-expanded'));
  if (exp !== 'true') await clickSafe(page, vp, '#moreTools');
}
async function toggleSound(page, vp) {
  await openTools(page, vp);
  await clickSafe(page, vp, '#sound');
  await page.waitForFunction(() => document.getElementById('sound').getAttribute('aria-pressed') === 'true' && window.__AUDIO_SUMMARY__().ctxState === 'running', null, { timeout: 6000 });
}
async function openMixer(page, vp) {
  await openTools(page, vp);
  await clickSafe(page, vp, '#help');
  await page.waitForFunction(() => document.getElementById('guide').open, null, { timeout: 8000 });
  await clickSafe(page, vp, '#guideMix');
  await page.waitForFunction(() => document.getElementById('mixer').open, null, { timeout: 8000 });
  await page.waitForTimeout(100);
}
async function closeMixer(page, vp) {
  if (await page.evaluate(() => document.getElementById('mixer').open)) await clickSafe(page, vp, '#mixClose');
  if (await page.evaluate(() => document.getElementById('guide').open)) await clickSafe(page, vp, '#understood');
}
async function setSlider(page, i, v) {
  return page.evaluate(({ i, v }) => {
    const el = document.querySelectorAll('#mixLevels input')[i];
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return +el.value;
  }, { i, v });
}
async function openAccount(s) {
  if (!(await s.page.evaluate(() => document.getElementById('account').open))) {
    const hit = await hitInfo(s.page, '#accountButton');
    if (!hit.hit) throw new Error('accountButton not hit: ' + JSON.stringify(hit));
    await clickSafe(s.page, s.vp, '#accountButton');
    await s.page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 10000 });
  }
  await s.page.waitForTimeout(120);
}
async function closeAccount(s) {
  if (await s.page.evaluate(() => document.getElementById('account').open)) {
    await s.page.locator('#accountClose').click();
    await s.page.waitForFunction(() => !document.getElementById('account').open, null, { timeout: 5000 });
  }
}
async function uiLogin(s) {
  await openAccount(s);
  await s.page.selectOption('#acLoginType', 'ACCOUNT_NO');
  await s.page.fill('#acIdentity', String(ACCOUNT_NO));
  await s.page.fill('#acCode', PASSWORD);
  await s.page.locator('#acLogin').click();
  await s.page.waitForFunction(no => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    const p = JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null');
    const sess = JSON.parse(localStorage.getItem('nightshift-account-session') || 'null');
    return m.startsWith('已登录') && p && p.account_no === no && sess && typeof sess.token === 'string' && sess.token.length > 0;
  }, ACCOUNT_NO, { timeout: 25000 });
  await s.page.waitForTimeout(150);
  const info = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    inHidden: document.getElementById('accountLoggedIn').hidden,
    outHidden: document.getElementById('accountLoggedOut').hidden,
    myNo: document.getElementById('acMyNo').textContent,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
    token: JSON.parse(localStorage.getItem('nightshift-account-session') || 'null')?.token || null,
  }));
  const tokenHash = info.token ? sha256(info.token).slice(0, 12) : null;
  if (tokenHash && !env.sessionTokenHashes.includes(tokenHash)) env.sessionTokenHashes.push(tokenHash);
  delete info.token;
  return { info, tokenHash };
}
async function uiLogout(s) {
  await openAccount(s);
  await s.page.locator('#acLogout').click();
  await s.page.waitForFunction(() => {
    const m = document.getElementById('accountMeta')?.textContent || '';
    return m.startsWith('未登录') && !localStorage.getItem('nightshift-account-session') && !localStorage.getItem('nightshift-account-profile');
  }, null, { timeout: 15000 });
  const out = await s.page.evaluate(() => ({
    meta: document.getElementById('accountMeta').textContent,
    label: document.getElementById('accountLabel').textContent,
    hasSession: !!localStorage.getItem('nightshift-account-session'),
  }));
  await closeAccount(s);
  return out;
}
async function pauseRace(page, vp) {
  await clickSafe(page, vp, '#pause');
  await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
}
async function resumeRace(page, vp) {
  await clickSafe(page, vp, '#resume');
  await page.waitForFunction(() => !document.getElementById('panel').open, null, { timeout: 8000 });
}
async function exitRace(page, vp) {
  if (await page.evaluate(() => !document.getElementById('panel').open)) await pauseRace(page, vp);
  await clickSafe(page, vp, '#exit');
  await page.waitForFunction(() => !document.getElementById('home').hidden, null, { timeout: 10000 });
  await page.waitForTimeout(120);
}
async function waitSustained(page, timeout = 90000) {
  // 等待真实 rAF 一帧 synth.update 写入频率/滤波与低频层目标（软件渲染 PC 帧间隔可能超过 1s）。
  await page.waitForFunction(() => {
    const s = window.__AUDIO_SUMMARY__();
    return s.liveSources === 5 && !!s.subToBody && !!s.bodyFilter && Math.abs(s.bodyFilter.freq - 350) > 1;
  }, null, { timeout });
}
async function startDescent(page, vp, choice) {
  await openTools(page, vp);
  await clickSafe(page, vp, '#moreModes');
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
  await page.selectOption('#descentSelect', choice);
  await page.waitForTimeout(80);
  await clickSafe(page, vp, '#descentStart');
  await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 12000 });
  await waitSustained(page, 90000);
}

(async () => {
  const t0 = Date.now();
  const artPath = path.join(ROOT, '.deploy-overdrive/index.html');
  const artBuf = fs.readFileSync(artPath);
  env.artifactSha256 = sha256(artBuf);
  const resp = await fetch(LIVE, { redirect: 'follow' });
  env.liveHttpStatus = resp.status;
  const liveBuf = Buffer.from(await resp.arrayBuffer());
  env.liveHtmlSha256 = sha256(liveBuf);
  env.liveHtmlBytes = liveBuf.length;
  check('部署版本：线上 HTTP 200 且 HTML 与压缩部署产物逐字节一致',
    env.liveHttpStatus === 200 && liveBuf.equals(artBuf),
    { status: env.liveHttpStatus, bytes: env.liveHtmlBytes, artifact: env.artifactSha256, live: env.liveHtmlSha256 });

  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
  env.browser = `Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless (视口模拟，非实体手机)`;
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        const tag = `${vp.key}/${loggedIn ? '登录' : '未登录'}`;
        const stateTag = loggedIn ? 'in' : 'out';
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce',
        });
        await ctx.addInitScript(H.INIT_SCRIPT);
        await ctx.addInitScript(key => {
          try { if (!localStorage.getItem('nightshift-daily-player')) localStorage.setItem('nightshift-daily-player', key); } catch (_) {}
        }, `AUDIO_STAGE3_ONLINE_${vp.key.toUpperCase()}_${stateTag.toUpperCase()}_01`);
        const page = await ctx.newPage();
        page.setDefaultTimeout(45000);
        const errors = [], rpcCalls = [];
        page.on('pageerror', e => errors.push(String(e && e.message || e)));
        page.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console:' + m.text()); });
        page.on('request', r => {
          const u = r.url();
          if (u.startsWith(ORIGIN)) { const m = u.match(/\/rpc\/([A-Za-z0-9_]+)/); if (m) rpcCalls.push(m[1]); }
        });
        const shot = name => page.screenshot({ path: path.join(SHOTS, `${vp.key}-${stateTag}-${name}.png`) });
        let logged = false;
        try {
          await page.goto(LIVE, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await waitReady(page);
          const home = await page.evaluate(() => ({
            sdk: !!(window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud),
            course: document.getElementById('courseName').textContent.trim(),
            label: document.getElementById('accountLabel').textContent.trim(),
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          }));
          const hSound = await (async () => { await openTools(page, vp); return hitInfo(page, '#sound'); })();
          check(`${tag} 首页：SDK 就绪、夜港高架、账号态与声音入口可达、无横向溢出`,
            home.sdk && home.course === '夜港高架' && home.label === '账号' && !home.overflowX && hSound.hit && hSound.h >= 44,
            { home, hSound });
          await shot('home');

          if (loggedIn) {
            const { info, tokenHash } = await uiLogin({ page, vp });
            logged = true;
            check(`${tag} 测试账号 10007 界面登录：已登录/编号 10007、token 仅记录哈希`,
              info.meta.startsWith('已登录') && info.meta.includes('编号 10007') && info.myNo === '10007' && info.hasSession && !!tokenHash,
              { ...info, tokenHash });
            await closeAccount({ page, vp });
          }

          await toggleSound(page, vp);
          let a = await audio(page);
          check(`${tag} 声音开关：AudioContext running、默认五路增益与首页 1 个 ambience`,
            a.ctxState === 'running' && chOk(a) && a.liveSources === 1 && a.liveByKind.buffer === 1 && a.live[0].channels.includes('world'),
            { state: a.ctxState, channels: a.channels, live: a.live });

          await openMixer(page, vp);
          const mix = await page.evaluate(() => {
            const d = document.getElementById('mixer'), r = d.getBoundingClientRect();
            const rows = [...document.querySelectorAll('#mixLevels label')].map(l => {
              const inp = l.querySelector('input'), out = l.querySelector('output');
              return { name: l.firstChild.textContent.trim(), val: +inp.value, out: out.textContent, aria: inp.getAttribute('aria-label') };
            });
            const btn = id => { const e = document.getElementById(id), b = e.getBoundingClientRect(); return { h: Math.round(b.height), inView: b.top >= -1 && b.bottom <= innerHeight + 1 }; };
            return { open: d.open, inView: r.top >= -1 && r.bottom <= innerHeight + 1, scrollX: d.scrollWidth <= d.clientWidth + 1, rows,
              reset: btn('mixReset'), mute: btn('mixMute'), close: btn('mixClose') };
          });
          await shot('mixer');
          check(`${tag} 音量设置：五路滑块/标签/值、按钮可达、弹窗不溢出`,
            mix.open && mix.inView && mix.scrollX && mix.rows.length === 5 &&
            mix.rows.every((r, i) => r.name === LABELS[i] && r.val === DEFAULTS[i] && r.out === DEFAULTS[i] + '%' && r.aria === LABELS[i]) &&
            mix.reset.h >= 44 && mix.mute.h >= 44 && mix.close.h >= 44, mix);
          await setSlider(page, 0, 0);
          await page.waitForTimeout(80);
          a = await audio(page);
          const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-mix-v1') || 'null'));
          check(`${tag} 总音量调零：仅 master 通道归零并写入设置`,
            a.channels && close(a.channels.master, 0) && CHANNELS.slice(1).every((k, i) => close(a.channels[k], DEFAULTS_CH[i + 1])) &&
            stored && stored.volumes && stored.volumes[0] === 0 && stored.on === true,
            { channels: a.channels, stored });
          await setSlider(page, 0, DEFAULTS[0]);
          await page.waitForTimeout(80);
          a = await audio(page);
          check(`${tag} 总音量恢复默认：五路通道与设置恢复`,
            chOk(a) && (await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-mix-v1')).volumes[0])) === 80, a.channels);
          await closeMixer(page, vp);

          // 普通开赛 / 暂停 / 继续 / 退出
          await clickSafe(page, vp, '#start');
          await waitSustained(page, 90000);
          a = await audio(page);
          check(`${tag} 开赛：5 持续声源（4 振荡器+1 buffer，含半频低频层）与五路通道`,
            sustained5(a) && chOk(a), { live: a.liveSources, by: a.liveByKind, max: a.maxSources, body: a.bodyFilter, channels: a.channels });
          await pauseRace(page, vp);
          const aP = await audio(page);
          check(`${tag} 暂停：声源清零且无残留`, aP.liveSources === 0 && aP.startedTotal === aP.stoppedTotal, { live: aP.liveSources, started: aP.startedTotal, stopped: aP.stoppedTotal });
          await resumeRace(page, vp);
          await waitSustained(page, 90000);
          a = await audio(page);
          check(`${tag} 继续：恢复 5 持续声源且不累积`, sustained5(a), { live: a.liveSources, by: a.liveByKind, max: a.maxSources, started: a.startedTotal, stopped: a.stoppedTotal, body: a.bodyFilter, subToBody: a.subToBody, subGain: a.subGain });
          await shot('race');
          await exitRace(page, vp);
          a = await audio(page);
          check(`${tag} 退出返回首页：仅剩 ambience`, a.liveSources === 1 && a.liveByKind.buffer === 1 && !a.live.some(x => x.kind === 'OscillatorNode'), { live: a.live });

          // 上海入口
          await startDescent(page, vp, 'shanghai-dawn');
          a = await audio(page);
          check(`${tag} 上海入口：5 持续声源、滨江江风生效`,
            sustained5(a) && a.riverGain > 0.005 && a.echoGain === 0, { live: a.liveSources, river: a.riverGain, echo: a.echoGain });
          await pauseRace(page, vp);
          const aShP = await audio(page);
          check(`${tag} 上海暂停：声源清零`, aShP.liveSources === 0, { live: aShP.liveSources });
          await shot('shanghai');
          await exitRace(page, vp);

          // 雾岭入口
          await startDescent(page, vp, 'mist-descent');
          a = await audio(page);
          check(`${tag} 雾岭入口：5 持续声源、无上海江风/回声残留`,
            sustained5(a) && a.riverGain === 0 && a.echoGain === 0, { live: a.liveSources, river: a.riverGain, echo: a.echoGain });
          await pauseRace(page, vp);
          await exitRace(page, vp);
          a = await audio(page);
          check(`${tag} 雾岭退出：仅剩首页 ambience`, a.liveSources === 1 && !a.live.some(x => x.kind === 'OscillatorNode'), { live: a.live });

          if (logged) {
            const out = await uiLogout({ page, vp });
            logged = false;
            check(`${tag} 界面退出登录并清除本地会话`, /未登录/.test(out.meta) && !out.hasSession, out);
          }
          const writes = rpcCalls.filter(n => FORBIDDEN_WRITES.includes(n));
          check(`${tag} 全程只读边界：无写类 RPC、无页面异常`, writes.length === 0 && errors.length === 0,
            { rpcCalls: [...new Set(rpcCalls)], writes, errors });
        } catch (e) {
          check(`${tag} 流程异常`, false, Object.assign(safeErr(e), { errors, rpcCalls: [...new Set(rpcCalls)] }));
          try { await shot('failure'); } catch (_) {}
          if (logged) {
            try { const out = await uiLogout({ page, vp }); console.log('CLEANUP ' + tag + ' logout ' + JSON.stringify(out)); }
            catch (e2) { console.log('CLEANUP-FAIL ' + tag + ' ' + JSON.stringify(safeErr(e2))); }
          }
        } finally {
          await ctx.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = { env, startedAt: new Date(t0).toISOString(), elapsedSec: +((Date.now() - t0) / 1000).toFixed(1),
    total: results.length, passed: results.length - failed.length, failed: failed.length, results };
  fs.writeFileSync(path.join(OUTDIR, 'online-check.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(`\nSUMMARY ${summary.passed}/${summary.total} passed (${summary.elapsedSec}s)`);
  if (failed.length) process.exitCode = 1;
})().catch(e => {
  console.error('FATAL', e && e.stack || e);
  process.exitCode = 1;
});
