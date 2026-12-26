// 超限环线 · 地图统一目录第二阶段浏览器验收
// 环境：Playwright + 桌面 Chrome headless；竖屏/横屏视口模拟移动端、PC 常规；登录/未登录；
//       受控内存 SDK/路由桩，合成存档与合成 10007/H6FBx8 账号；不访问真实云端/玩家数据，不写线上。
// 覆盖：首页六图切换、雾岭预览→进入→结束/退出、旧杯赛继续与重开、R1/R2 地图码与收藏、每日/账号入口；
//       以及本地 file:// + 断网下闭环比赛、雾岭下行启动/暂停/退出。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/map-catalog-refactor');
const SHOTS = path.join(OUTDIR, 'shots');
const OUT_JSON = path.join(OUTDIR, process.env.OUT_NAME || 'browser-verification.json');
const BASELINE = JSON.parse(fs.readFileSync(path.join(OUTDIR, 'baseline.json'), 'utf8'));
fs.mkdirSync(SHOTS, { recursive: true });

const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const BASE_URL = 'https://game.invalid/';
const SYNTH = { no: '10007', code: 'H6FBx8', token: 'SYNTH-TOKEN-10007', username: 'verify_10007' };
const MARKER = 'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
const OLD_CUP_ROUND = { order: [0, 1, 2, 3, 4, 5], time: 61.234, car: 0, paint: 0, flame: 0, number: 0 };
const OLD_SAVE = {
  'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
  'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001'], recent: [] }),
  'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 5, level: 1, rounds: [OLD_CUP_ROUND] }),
  'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [OLD_CUP_ROUND] }),
};
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const rawHtml = fs.readFileSync(HTML_PATH, 'utf8');
const htmlSha = sha256(Buffer.from(rawHtml));

const results = [];
let browser;
let startedAt;
const environment = {
  browser: 'Playwright + 桌面 Chrome（channel=chrome, headless），视口模拟，非实体手机',
  viewports: VIEWPORTS.map(v => `${v.name}${v.touch ? '（触控模拟）' : '（桌面）'}`),
  entry: { path: HTML_PATH, bytes: Buffer.byteLength(rawHtml), sha256: htmlSha },
  mock: '页面路由拦截 + 受控内存 SDK；无真实云端/账号/线上访问',
  testAccount: '合成 10007 / H6FBx8 仅由受控 SDK 校验；合成旧档/收藏/杯赛样本；不触碰真实玩家数据',
  notes: '雾岭冲线由注入探针设置真实 finish() 触发结算面板；未做整段自然驾驶；本地 file:// 使用无探针实际入口',
};

function check(section, item, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ section, item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + '[' + section + '] ' + item + (ok ? '' : ' :: ' + (d || '').slice(0, 900)));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

function fakeSdk() {
  const S = window.__sdkLog;
  const token = 'SYNTH-TOKEN-10007';
  const safe = v => { try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); } };
  async function rpc(name, params) {
    params = params || {};
    S.rpcs.push({ name, params: safe(params) });
    if (name === 'resolve_session') return params.p_token === token ? { data: 'uid-synth-10007', error: null } : { data: null, error: null };
    if (name === 'account_login_identity') {
      if (params.p_login_type === 'ACCOUNT_NO' && params.p_identifier === '10007' && params.p_access_code === 'H6FBx8') {
        return { data: { status: 'OK', token, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'verify_10007' }, error: null };
      }
      return { data: { status: 'INVALID_CREDENTIAL' }, error: null };
    }
    if (name === 'session_revoke') return { data: true, error: null };
    if (name === 'save_download') return { data: { status: 'EMPTY', version: 0 }, error: null };
    if (name === 'current_challenge') return { data: { id: 11, version: 1, map_code: 'R1-000LFVQ', climate: 'rain', challenge_date: '2026-12-25' }, error: null };
    if (name === 'my_rank') return { data: { rank: null, total: 0, best_ms: null }, error: null };
    if (name === 'claim_entry') return { data: { token: 'SYNTH-CLAIM-TOKEN' }, error: null };
    if (name === 'get_weekend_cup') return { data: null, error: new Error('NOT_IN_SCOPE') };
    if (name === 'list_my_public_ghosts') return { data: { valid: true, items: [], next_offset: null }, error: null };
    return { data: null, error: null };
  }
  function from(table) {
    const st = { table };
    const b = { select() { return b; }, eq() { return b; }, order() { return b; }, limit(n) { st.limit = n; S.restCalls.push(st); return Promise.resolve({ data: [], error: null }); } };
    return b;
  }
  window.WorkBuddyCloud = { createWorkBuddyCloud() { S.creates++; return { database: { rpc, from } }; } };
}

const PROBE_INJECT = `loadCourse(0);resetRace();resize();controls();
window.__probeReady=true;
window.__probe={
  state(){
    return {
      phase, course:{id:course.id,name:course.name,code:course.code||null,open:!!course.open,level:course.level,laps:course.laps}, courseIndex,
      trial:!!trial, daily:!!dailyRun, cup:cup?{size:cup.size,start:cup.start,rounds:cup.rounds.length}:null,
      descent:descentSession?JSON.parse(JSON.stringify(descentSession)):null,
      previewCode:previewRoute?previewRoute.code:null,
      maps:{courses:courses.map(c=>c.id),catalog:courseCatalog.map(c=>c.id),forest:forestCourse.id,forestOpen:!!forestCourse.open,
        forestSame:getCourseById('mist-descent')===forestCourse,unknownNull:getCourseById('__none__')===null}
    };
  },
  finishDescent(){ if(phase!=='race'&&phase!=='count')return {ok:false,phase}; hero.finish=Math.max(1,elapsed||25); hero.d=L; finish(); return {ok:true,phase}; }
};
requestAnimationFrame(loop);`;
if (rawHtml.split(MARKER).length - 1 !== 1) throw new Error('探针注入点数量异常');
const instrumented = rawHtml.replace(MARKER, () => PROBE_INJECT);

async function newPage(vp, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1, reducedMotion: 'reduce',
  });
  const cfg = { loggedIn: !!opts.loggedIn, seedOld: opts.seedOld !== false };
  await ctx.addInitScript(({ cfg, oldSave, synth, token }) => {
    window.__sdkLog = { creates: 0, rpcs: [], restCalls: [], scriptAt: null };
    window.__mockCfg = cfg;
    try {
      if (cfg.seedOld) for (const k of Object.keys(oldSave)) localStorage.setItem(k, oldSave[k]);
      if (cfg.loggedIn) {
        localStorage.setItem('nightshift-account-session', JSON.stringify({ token, expires_at: '2030-01-01T00:00:00.000Z' }));
        localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: +synth.no, username: synth.username }));
      }
      localStorage.setItem('nightshift-daily-player', 'ODMAP_' + Math.random().toString(36).slice(2, 12));
    } catch (_) {}
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {}, readText: async () => '' } });
  }, { cfg, oldSave: OLD_SAVE, synth: SYNTH, token: SYNTH.token });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: instrumented });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '(' + fakeSdk.toString() + ')()' });
    return route.abort();
  });
  return { ctx, page, errors };
}

async function act(page, vp, sel) {
  const loc = page.locator(sel);
  await loc.scrollIntoViewIfNeeded({ timeout: 5000 });
  if (vp.touch) await loc.tap({ timeout: 8000 }); else await loc.click({ timeout: 8000 });
  await page.waitForTimeout(50);
}
async function waitReady(page, timeout = 20000) {
  await page.waitForFunction(() => window.__probeReady && window.__probe && document.getElementById('dailyButton') && !document.getElementById('dailyButton').hidden && !document.getElementById('accountButton').hidden, null, { timeout });
}
async function shot(page, name) { try { const file = name.endsWith('.png') ? name : name + '.png'; await page.screenshot({ path: path.join(SHOTS, file), fullPage: false }); } catch (_) {} }
async function overflowInfo(page) {
  await page.waitForTimeout(40);
  return page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('dialog[open]')].map(d => {
      const r = d.getBoundingClientRect();
      return { id: d.id, inViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, scrollW: d.scrollWidth, clientW: d.clientWidth };
    });
    return { docOverflow: document.documentElement.scrollWidth > innerWidth + 1, dialogs };
  });
}
const overflowOk = ov => !ov.docOverflow && ov.dialogs.every(d => d.inViewport && d.scrollW <= d.clientW + 1);
async function hitInfo(page, sel) {
  await page.locator(sel).scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(40);
  return page.evaluate(s => {
    const el = document.querySelector(s); if (!el) return { missing: true };
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, hit = document.elementFromPoint(cx, cy);
    return { hidden: !!el.hidden, w: Math.round(r.width), h: Math.round(r.height), hit: hit === el || (!!hit && el.contains(hit)) };
  }, sel);
}
async function openAccount(page, vp) {
  if (!(await page.evaluate(() => document.getElementById('account').open))) await act(page, vp, '#accountButton');
  await page.waitForFunction(() => document.getElementById('account').open, null, { timeout: 8000 });
  await page.waitForTimeout(120);
}
async function closeDialog(page, vp, id, sel) {
  if (await page.evaluate(i => document.getElementById(i).open, id)) {
    await act(page, vp, sel);
    await page.waitForFunction(i => !document.getElementById(i).open, id, { timeout: 6000 });
  }
}
async function waitDailyLoaded(page) {
  await page.waitForFunction(() => {
    const d = document.getElementById('daily');
    if (!d || !d.open) return false;
    const meta = document.getElementById('dailyMeta')?.textContent || '', list = document.getElementById('dailyList')?.textContent || '';
    return !document.getElementById('dailyPreview').hidden && !/正在/.test(meta) && /今天还没有成绩/.test(list);
  }, null, { timeout: 12000 });
}
async function openDaily(page, vp) {
  if (await page.evaluate(() => document.getElementById('daily').open)) await closeDialog(page, vp, 'daily', '#dailyClose');
  await act(page, vp, '#dailyButton');
  await page.waitForFunction(() => document.getElementById('daily').open, null, { timeout: 8000 });
  await waitDailyLoaded(page);
}

async function runMainFlow(vp, loggedIn) {
  const section = 'A 主页面（六图/雾岭/旧杯赛/地图码/每日/账号）';
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const h = await newPage(vp, { loggedIn });
  const { page } = h;
  try {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitReady(page);
    if (loggedIn) {
      await page.waitForFunction(() => (document.getElementById('accountLabel')?.textContent || '') === '已登录', null, { timeout: 10000 });
    }
    const boot = await page.evaluate(() => ({
      state: window.__probe.state(),
      label: document.getElementById('accountLabel').textContent,
      dailyHidden: document.getElementById('dailyButton').hidden,
      accountHidden: document.getElementById('accountButton').hidden,
      steps: document.querySelectorAll('#steps i').length,
      courseName: document.getElementById('courseName').textContent,
      stage: document.getElementById('stage').textContent,
    }));
    const ovHome = await overflowInfo(page);
    check(section, `${tag} 启动：前八图目录/六图视图、账号态正确、首页无横向溢出`,
      boot.state.maps.courses.join(',') === 'port,bay,ice,mesa,orbit,rift' &&
      boot.state.maps.catalog.slice(0,8).join(',') === 'port,bay,ice,mesa,orbit,rift,mist-descent,shanghai-dawn' &&
      boot.state.maps.forest === 'mist-descent' && boot.state.maps.forestOpen === true && boot.state.maps.forestSame === true && boot.state.maps.unknownNull === true &&
      boot.state.course.id === 'port' && boot.steps === 6 && !boot.dailyHidden && !boot.accountHidden && overflowOk(ovHome) &&
      boot.label === (loggedIn ? '已登录' : '账号'),
      { boot, ovHome });
    check(section, `${tag} 目录第九张图：阿勒泰独立追加且旧八图顺序不变`,
      boot.state.maps.catalog.length === 9 && boot.state.maps.catalog[8] === 'altay-snowforest' &&
      boot.state.maps.catalog.slice(0,8).join(',') === 'port,bay,ice,mesa,orbit,rift,mist-descent,shanghai-dawn',
      { catalog: boot.state.maps.catalog });
    if (vp.key === 'portrait') await shot(page, `root-${loggedIn ? 'auth' : 'anon'}-home.png`);

    // 1) 首页六图切换顺序
    const cycle = [];
    for (let i = 0; i < 6; i++) {
      await act(page, vp, '#next');
      await page.waitForTimeout(80);
      const s = await page.evaluate(() => ({ id: window.__probe.state().course.id, name: document.getElementById('courseName').textContent, stage: document.getElementById('stage').textContent }));
      cycle.push(s);
    }
    const expectIds = ['bay', 'ice', 'mesa', 'orbit', 'rift', 'port'];
    const expectNames = BASELINE.fixed.map(f => f.meta.name);
    check(section, `${tag} 首页六图切换顺序与原名保持（port→bay→ice→mesa→orbit→rift→port）`,
      cycle.map(x => x.id).join(',') === expectIds.join(',') &&
      cycle.every((x, i) => x.name === expectNames[(i + 1) % 6]) &&
      cycle[5].stage.startsWith('01 / 06'),
      { cycle });
    await act(page, vp, '#prev');
    await page.waitForTimeout(60);
    const afterPrev = await page.evaluate(() => window.__probe.state().course.id);
    check(section, `${tag} 首页上一关切回 rift`, afterPrev === 'rift', { afterPrev });
    // 回到 port 便于后续检查
    await act(page, vp, '#next');
    await page.waitForTimeout(60);
    check(section, `${tag} 首页下一关回到 port`, (await page.evaluate(() => window.__probe.state().course.id)) === 'port');

    // 2) 雾岭下行预览 → 进入 → 结束 → 退出
    await act(page, vp, '#moreModes');
    await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 6000 });
    const preview = await page.evaluate(() => ({
      path: document.getElementById('forestPreview').getAttribute('d') || '',
      origin: [document.getElementById('forestOrigin').getAttribute('cx'), document.getElementById('forestOrigin').getAttribute('cy')],
      finish: [document.getElementById('forestFinish').getAttribute('cx'), document.getElementById('forestFinish').getAttribute('cy')],
      details: document.getElementById('descentDetails').textContent.trim(),
      text: document.querySelector('#modes')?.textContent || '',
    }));
    const ovModes = await overflowInfo(page);
    check(section, `${tag} 雾岭预览：单程路线 SVG 起点/终点不同、里程说明更新、无溢出`,
      preview.path.length > 20 && preview.origin.join(',') !== preview.finish.join(',') &&
      /雾岭森林 · \d+\.\d{2} km · 约 1 分钟/.test(preview.details) && preview.text.includes('从观测站驶向湖畔终点') && overflowOk(ovModes),
      { preview: { details: preview.details, pathLen: preview.path.length, origin: preview.origin, finish: preview.finish }, ovModes });
    if (vp.key === 'portrait') await shot(page, `root-${loggedIn ? 'auth' : 'anon'}-mist-preview.png`);
    await act(page, vp, '#descentStart');
    await page.waitForFunction(() => {
      const s = window.__probe.state();
      return (s.phase === 'count' || s.phase === 'race') && s.course.id === 'mist-descent' && s.course.open === true;
    }, null, { timeout: 15000 });
    const mistEnter = await page.evaluate(() => ({
      state: window.__probe.state(),
      modesOpen: document.getElementById('modes').open,
      homeHidden: document.getElementById('home').hidden,
      pauseHidden: document.getElementById('pause').hidden,
      active: document.getElementById('app').classList.contains('active'),
    }));
    check(section, `${tag} 雾岭进入：切为 mist-descent 单程、暂停入口可见、赛制对话框关闭`,
      mistEnter.state.course.id === 'mist-descent' && mistEnter.state.course.open === true && mistEnter.state.descent && mistEnter.state.descent.mode === 'descent' &&
      !mistEnter.modesOpen && mistEnter.homeHidden && !mistEnter.pauseHidden && mistEnter.active,
      mistEnter);
    const fin = await page.evaluate(() => window.__probe.finishDescent());
    await page.waitForFunction(() => window.__probe.state().phase === 'finish' && document.getElementById('panel').open, null, { timeout: 10000 });
    const end = await page.evaluate(() => ({
      state: window.__probe.state(),
      caption: document.getElementById('caption').textContent,
      result: document.getElementById('result').textContent,
      stats: [...document.querySelectorAll('#stats .row')].map(r => r.textContent),
      exitHidden: document.getElementById('exit').hidden,
      rpcs: window.__sdkLog.rpcs.map(r => r.name),
    }));
    check(section, `${tag} 雾岭冲线结算：显示单程穿越结果与行驶距离，不触发每日/云端提交`,
      fin.ok && end.state.phase === 'finish' && end.state.descent && end.state.descent.course === 'mist-descent' && end.state.descent.result &&
      end.caption.includes('雾岭下行 · 单程穿越') && /完成 · 第 \d+ 名/.test(end.result) &&
      end.stats.some(t => t.includes('行驶距离')) && end.exitHidden === false &&
      !end.rpcs.includes('claim_entry') && !end.rpcs.includes('submit_result') && !end.rpcs.includes('save_upload'),
      { fin, end });
    await act(page, vp, '#exit');
    await page.waitForFunction(() => window.__probe.state().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });
    const afterMist = await page.evaluate(() => ({ state: window.__probe.state(), homeHidden: document.getElementById('home').hidden, tail: document.getElementById('home').textContent.includes('开始比赛') }));
    check(section, `${tag} 雾岭退出返回首页并恢复原固定图`, afterMist.state.course.id === 'port' && afterMist.homeHidden === false,
      { course: afterMist.state.course, phase: afterMist.state.phase });

    // 3) 每日挑战入口（受控赛题）
    await openDaily(page, vp);
    const daily = await page.evaluate(() => ({
      meta: document.getElementById('dailyMeta').textContent,
      code: document.getElementById('dailyCode').textContent,
      startHidden: document.getElementById('dailyStart').hidden,
      shareHidden: document.getElementById('dailyShare').hidden,
      list: document.getElementById('dailyList').textContent,
      consentHidden: document.getElementById('dailyGhostConsentWrap').hidden,
      manageHidden: document.getElementById('dailyGhostManage').hidden,
      rpcs: window.__sdkLog.rpcs.map(r => r.name),
    }));
    const ovDaily = await overflowInfo(page);
    check(section, `${tag} 每日入口：R1 每日赛题加载、未受地图目录重构影响`,
      /小雨/.test(daily.meta) && /R1-000LFVQ/.test(daily.code) && !daily.startHidden && !daily.shareHidden && /今天还没有成绩/.test(daily.list) &&
      daily.rpcs.includes('current_challenge') && daily.rpcs.includes('my_rank') && !daily.rpcs.includes('claim_entry') && !daily.rpcs.includes('submit_result') &&
      (loggedIn ? (!daily.consentHidden && !daily.manageHidden) : (daily.consentHidden && daily.manageHidden)) && overflowOk(ovDaily),
      { daily, ovDaily });
    if (vp.key === 'portrait') await shot(page, `root-${loggedIn ? 'auth' : 'anon'}-daily.png`);
    await closeDialog(page, vp, 'daily', '#dailyClose');

    // 4) 旧杯赛继续（合成旧档：三站/六站 start=5，各完成 1 站）
    await act(page, vp, '#cupButton');
    await page.waitForFunction(() => document.getElementById('series').open, null, { timeout: 8000 });
    await act(page, vp, '#miniCup');
    await page.waitForFunction(() => document.getElementById('miniCup').getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
    const cup3 = await page.evaluate(() => ({
      title: document.getElementById('cupTitle').textContent,
      route: [...document.querySelectorAll('#cupRoute span')].map(s => s.textContent),
      info: document.getElementById('cupInfo').textContent,
      race: document.getElementById('cupRace').textContent,
    }));
    check(section, `${tag} 旧三站存档续赛：站次显示 熔芯裂谷→落日海湾→赤岩峡谷，下一站落日海湾`,
      cup3.route.length === 3 && cup3.route[0].includes('熔芯裂谷') && cup3.route[1].includes('落日海湾') && cup3.route[2].includes('赤岩峡谷') &&
      /第 1 站完成/.test(cup3.title) && cup3.race.includes('落日海湾'), cup3);
    await act(page, vp, '#worldCup');
    await page.waitForFunction(() => document.getElementById('worldCup').getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
    const cup6 = await page.evaluate(() => ({
      title: document.getElementById('cupTitle').textContent,
      route: [...document.querySelectorAll('#cupRoute span')].map(s => s.textContent),
      race: document.getElementById('cupRace').textContent,
    }));
    check(section, `${tag} 旧六站存档续赛：六站顺序 熔芯裂谷→夜港高架→落日海湾→极光冰原→赤岩峡谷→星环天际，下一站夜港高架`,
      cup6.route.length === 6 &&
      ['熔芯裂谷', '夜港高架', '落日海湾', '极光冰原', '赤岩峡谷', '星环天际'].every((n, i) => cup6.route[i].includes(n)) &&
      cup6.race.includes('夜港高架'), cup6);
    if (vp.key === 'portrait') await shot(page, `root-${loggedIn ? 'auth' : 'anon'}-cup.png`);
    await act(page, vp, '#cupRace');
    await page.waitForFunction(() => {
      const s = window.__probe.state();
      return (s.phase === 'count' || s.phase === 'race') && s.course.id === 'port' && s.cup && s.cup.size === 6;
    }, null, { timeout: 15000 });
    const cupStart = await page.evaluate(() => ({ state: window.__probe.state(), seriesOpen: document.getElementById('series').open }));
    check(section, `${tag} 继续旧六站：载入下一站夜港高架且杯赛 rounds 保持 1`,
      cupStart.state.course.id === 'port' && cupStart.state.cup.size === 6 && cupStart.state.cup.rounds === 1 && cupStart.state.cup.start === 5 && !cupStart.seriesOpen, cupStart);
    await act(page, vp, '#pause');
    await page.waitForFunction(() => document.getElementById('panel').open && window.__probe.state().phase === 'paused', null, { timeout: 8000 });
    await act(page, vp, '#again');
    await page.waitForFunction(() => {
      const s = window.__probe.state();
      return (s.phase === 'count' || s.phase === 'race') && s.course.id === 'port' && s.cup && s.cup.size === 6;
    }, null, { timeout: 10000 });
    const restart = await page.evaluate(() => ({ state: window.__probe.state(), stored: JSON.parse(localStorage.getItem('nightshift-cup-v1-6') || 'null'), career: localStorage.getItem('nightshift-career-v1') }));
    check(section, `${tag} 杯赛重开当前站仍使用相同地图且不增轮次、旧档不变`,
      restart.state.course.id === 'port' && restart.state.cup.rounds === 1 && restart.stored && restart.stored.start === 5 && restart.stored.rounds.length === 1 &&
      restart.career === OLD_SAVE['nightshift-career-v1'], { state: restart.state, storedStart: restart.stored && restart.stored.start, storedRounds: restart.stored && restart.stored.rounds.length });
    await act(page, vp, '#pause');
    await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
    await act(page, vp, '#exit');
    await page.waitForFunction(() => window.__probe.state().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });

    // 3 站续赛启动检查
    await act(page, vp, '#cupButton');
    await page.waitForFunction(() => document.getElementById('series').open, null, { timeout: 8000 });
    await act(page, vp, '#miniCup');
    await page.waitForFunction(() => document.getElementById('miniCup').getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
    await act(page, vp, '#cupRace');
    await page.waitForFunction(() => {
      const s = window.__probe.state();
      return (s.phase === 'count' || s.phase === 'race') && s.course.id === 'bay' && s.cup && s.cup.size === 3;
    }, null, { timeout: 15000 });
    const cup3Start = await page.evaluate(() => window.__probe.state());
    check(section, `${tag} 继续旧三站：载入下一站落日海湾（5→1）`, cup3Start.course.id === 'bay' && cup3Start.cup.size === 3 && cup3Start.cup.rounds === 1 && cup3Start.cup.start === 5, cup3Start);
    await act(page, vp, '#pause');
    await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
    await act(page, vp, '#exit');
    await page.waitForFunction(() => window.__probe.state().phase === 'home' && !document.getElementById('home').hidden, null, { timeout: 8000 });

    // 5) R1/R2 地图码载入与收藏（保留已有旧收藏）
    const r1Seed = BASELINE.seeds.r1.find(x => x.seed === 42);
    const r2Seed = BASELINE.seeds.r2.find(x => x.style === 'H');
    await act(page, vp, '#mapBook');
    await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 6000 });
    await page.fill('#routeInput', 'R1-0000016');
    await act(page, vp, '#importRoute');
    await page.waitForFunction(() => !document.getElementById('routes').open && window.__probe.state().course.code === 'R1-0000016', null, { timeout: 10000 });
    const r1Loaded = await page.evaluate(() => ({ state: window.__probe.state(), name: document.getElementById('courseName').textContent, stage: document.getElementById('stage').textContent }));
    check(section, `${tag} 载入 R1 地图码 R1-0000016：名称/代码/随机身份与原基线一致`,
      r1Loaded.state.course.code === 'R1-0000016' && r1Loaded.state.course.id === r1Seed.id && r1Loaded.name === r1Seed.name && r1Loaded.stage.includes('R1-0000016'), { r1Loaded, expectedName: r1Seed.name });
    await act(page, vp, '#mapBook');
    await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 6000 });
    const book1 = await page.evaluate(() => ({ code: document.getElementById('bookCode').textContent, name: document.getElementById('bookName').textContent, starHidden: document.getElementById('starRoute').hidden, starText: document.getElementById('starRoute').textContent, saved: document.getElementById('savedRoutes').textContent }));
    check(section, `${tag} 地图册展示 R1 地图码与原有收藏`,
      book1.code === 'R1-0000016' && book1.name === r1Seed.name && !book1.starHidden && book1.starText.includes('收藏') && book1.saved.includes('R1-0000001'), book1);
    await act(page, vp, '#starRoute');
    await page.waitForFunction(() => (document.getElementById('starRoute').textContent || '').includes('取消收藏'), null, { timeout: 6000 });
    const fav1 = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-maps-v1') || 'null'));
    check(section, `${tag} 收藏 R1 地图码写入旧档并保留原收藏`, fav1 && Array.isArray(fav1.stars) && fav1.stars.includes('R1-0000016') && fav1.stars.includes('R1-0000001'), fav1);
    await page.fill('#routeInput', 'R2-H-0000016');
    await act(page, vp, '#importRoute');
    await page.waitForFunction(() => !document.getElementById('routes').open && window.__probe.state().course.code === 'R2-H-0000016', null, { timeout: 10000 });
    const r2Loaded = await page.evaluate(() => ({ state: window.__probe.state(), name: document.getElementById('courseName').textContent, stage: document.getElementById('stage').textContent }));
    check(section, `${tag} 载入 R2-H-0000016：名称/代码/随机身份与原基线一致`,
      r2Loaded.state.course.code === 'R2-H-0000016' && r2Loaded.state.course.id === r2Seed.id && r2Loaded.name === r2Seed.name && r2Loaded.stage.includes('R2-H-0000016'), { r2Loaded, expectedName: r2Seed.name });
    await act(page, vp, '#mapBook');
    await page.waitForFunction(() => document.getElementById('routes').open, null, { timeout: 6000 });
    await act(page, vp, '#starRoute');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('nightshift-maps-v1') || '{}').stars?.includes('R2-H-0000016'), null, { timeout: 6000 });
    const fav2 = await page.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('nightshift-maps-v1') || 'null'), savedText: document.getElementById('savedRoutes').textContent, buttons: [...document.querySelectorAll('#savedRoutes button')].map(b => b.textContent) }));
    check(section, `${tag} 收藏 R2 地图码后两类地图码与旧收藏同时保留`,
      fav2.stored && fav2.stored.stars.includes('R2-H-0000016') && fav2.stored.stars.includes('R1-0000016') && fav2.stored.stars.includes('R1-0000001') &&
      fav2.savedText.includes('R2-H-0000016') && fav2.savedText.includes('R1-0000016') && fav2.buttons.length === 3, fav2);
    if (vp.key === 'landscape') await shot(page, `root-${loggedIn ? 'auth' : 'anon'}-mapbook.png`);
    await closeDialog(page, vp, 'routes', '#routesClose');

    // 6) 账号入口（未登录走合成登录/退出；登录态验证并退出）
    await openAccount(page, vp);
    if (loggedIn) {
      const acc = await page.evaluate(() => ({ meta: document.getElementById('accountMeta').textContent, label: document.getElementById('accountLabel').textContent, myNo: document.getElementById('acMyNo').textContent, myName: document.getElementById('acMyName').textContent, inHidden: document.getElementById('accountLoggedIn').hidden, outHidden: document.getElementById('accountLoggedOut').hidden }));
      check(section, `${tag} 账号面板（登录态）：合成会话资料正确`, acc.meta.startsWith('已登录') && acc.meta.includes('10007') && acc.label === '已登录' && acc.myNo === '10007' && acc.myName === SYNTH.username && !acc.inHidden && acc.outHidden, acc);
    } else {
      const anon = await page.evaluate(() => ({ meta: document.getElementById('accountMeta').textContent, label: document.getElementById('accountLabel').textContent, outHidden: document.getElementById('accountLoggedOut').hidden, inHidden: document.getElementById('accountLoggedIn').hidden }));
      check(section, `${tag} 账号面板（未登录）：登录表单可用`, /未登录 · 离线游玩不受影响/.test(anon.meta) && anon.label === '账号' && !anon.outHidden && anon.inHidden, anon);
      await page.selectOption('#acLoginType', 'ACCOUNT_NO');
      await page.fill('#acIdentity', SYNTH.no);
      await page.fill('#acCode', SYNTH.code);
      await act(page, vp, '#acLogin');
      await page.waitForFunction(() => {
        const m = document.getElementById('accountMeta')?.textContent || '';
        return m.startsWith('已登录') && m.includes('10007') && !!localStorage.getItem('nightshift-account-session');
      }, null, { timeout: 10000 });
      const loginState = await page.evaluate(() => ({ meta: document.getElementById('accountMeta').textContent, label: document.getElementById('accountLabel').textContent }));
      check(section, `${tag} 合成账号 10007/H6FBx8 登录成功`, loginState.meta.includes('编号 10007') && loginState.label === '已登录', loginState);
    }
    await act(page, vp, '#acLogout');
    await page.waitForFunction(() => document.getElementById('accountLabel')?.textContent === '账号' && !localStorage.getItem('nightshift-account-session'), null, { timeout: 8000 });
    const logoutState = await page.evaluate(() => ({ label: document.getElementById('accountLabel').textContent, session: localStorage.getItem('nightshift-account-session'), career: localStorage.getItem('nightshift-career-v1') }));
    check(section, `${tag} 退出登录清除会话且旧档保持不变`, logoutState.label === '账号' && logoutState.session === null && logoutState.career === OLD_SAVE['nightshift-career-v1'], logoutState);
    await closeDialog(page, vp, 'account', '#accountClose');

    await closeDialog(page, vp, 'routes', '#routesClose').catch(() => {});
    const ovEnd = await overflowInfo(page);
    check(section, `${tag} 全流程无脚本异常、无横向溢出`, h.errors.length === 0 && overflowOk(ovEnd), { errors: h.errors, ovEnd });
  } catch (e) {
    check(section, `${tag} 流程异常`, false, { error: e.message, stack: String(e.stack || '').split('\n').slice(1, 4), pageErrors: h.errors });
  } finally {
    await h.ctx.close().catch(() => {});
  }
}

async function runFileOffline() {
  const section = 'B 本地 file:// + 断网';
  for (const vp of VIEWPORTS) {
    const tag = vp.name;
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    const aborted = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:\/\//, route => { aborted.push(route.request().url()); return route.abort(); });
    try {
      await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: 'load' });
      await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').hidden && !document.getElementById('home').hidden, null, { timeout: 15000 });
      await ctx.setOffline(true);
      await page.waitForTimeout(100);
      const boot = await page.evaluate(() => ({
        protocol: location.protocol, offline: navigator.onLine === false,
        homeHidden: document.getElementById('home').hidden, startHidden: document.getElementById('start').hidden,
        dailyHidden: document.getElementById('dailyButton').hidden, accountHidden: document.getElementById('accountButton').hidden,
        stylesheetLinks: document.querySelectorAll('link[rel="stylesheet"]').length,
        scriptSrcs: [...document.querySelectorAll('script[src]')].map(x => x.src),
        hasProbe: typeof window.__probe !== 'undefined',
      }));
      const hitStart = await hitInfo(page, '#start');
      // 闭环普通比赛
      await act(page, vp, '#start');
      await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden && document.getElementById('app').classList.contains('active'), null, { timeout: 15000 });
      const loopStart = await page.evaluate(() => ({ active: document.getElementById('app').classList.contains('active'), homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden }));
      await act(page, vp, '#pause');
      await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
      const loopPause = await page.evaluate(() => ({ panelOpen: document.getElementById('panel').open, caption: document.getElementById('caption').textContent, exitHidden: document.getElementById('exit').hidden }));
      await act(page, vp, '#exit');
      await page.waitForFunction(() => !document.getElementById('home').hidden && document.getElementById('pause').hidden, null, { timeout: 8000 });
      // 雾岭下行
      await act(page, vp, '#moreModes');
      await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 6000 });
      const preview = await page.evaluate(() => ({ path: document.getElementById('forestPreview').getAttribute('d') || '', details: document.getElementById('descentDetails').textContent.trim() }));
      await act(page, vp, '#descentStart');
      await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden && document.getElementById('app').classList.contains('active'), null, { timeout: 15000 });
      const mistStart = await page.evaluate(() => ({ active: document.getElementById('app').classList.contains('active'), homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden }));
      await act(page, vp, '#pause');
      await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
      const mistPause = await page.evaluate(() => ({ panelOpen: document.getElementById('panel').open, caption: document.getElementById('caption').textContent, exitHidden: document.getElementById('exit').hidden }));
      await act(page, vp, '#exit');
      await page.waitForFunction(() => !document.getElementById('home').hidden && document.getElementById('pause').hidden, null, { timeout: 8000 });
      const backHome = await page.evaluate(() => ({ homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden, courseName: document.getElementById('courseName').textContent }));
      const passed = boot.protocol === 'file:' && boot.offline && !boot.homeHidden && !boot.startHidden && boot.dailyHidden && boot.accountHidden && boot.stylesheetLinks === 0 && boot.hasProbe === false && hitStart.hit &&
        loopStart.active && loopStart.homeHidden && !loopStart.pauseHidden && loopPause.panelOpen && !loopPause.exitHidden && loopPause.caption.includes('夜港高架') &&
        preview.path.length > 20 && /雾岭森林 · \d+\.\d{2} km/.test(preview.details) &&
        mistStart.active && mistStart.homeHidden && !mistStart.pauseHidden && mistPause.panelOpen && mistPause.caption.includes('雾岭下行') && mistPause.caption.includes('单程穿越') && !mistPause.exitHidden &&
        !backHome.homeHidden && backHome.pauseHidden && backHome.courseName === '夜港高架' && errors.length === 0;
      check(section, `${tag} file:// 断网可打开：闭环比赛与雾岭下行启动/暂停/退出正常，无外链资源标签`,
        passed, { boot, hitStart, loopStart, loopPause, preview: { pathLen: preview.path.length, details: preview.details }, mistStart, mistPause, backHome, errors, abortedCount: aborted.length });
      if (vp.key === 'portrait') await shot(page, 'file-offline-portrait-home.png');
    } catch (e) {
      check(section, `${tag} file:// 流程异常`, false, { error: e.message, pageErrors: errors });
    } finally {
      await ctx.close().catch(() => {});
    }
  }
}

(async () => {
  startedAt = Date.now();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  environment.chromeVersion = browser.version();
  console.log('环境：' + JSON.stringify(environment));
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) await runMainFlow(vp, loggedIn);
    }
    await runFileOffline();
  } catch (e) {
    check('总控', '运行异常', false, { error: e.message, stack: String(e.stack || '').split('\n').slice(0, 6) });
  } finally {
    await browser.close().catch(() => {});
  }
  const failed = results.filter(r => !r.ok);
  const summary = { environment, startedAt: new Date(startedAt).toISOString(), durationMs: Date.now() - startedAt, total: results.length, passed: results.length - failed.length, failed: failed.length, results };
  fs.writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2));
  console.log(`\n=== ${summary.passed}/${summary.total} 通过，耗时 ${(summary.durationMs / 1000).toFixed(1)}s ===`);
  for (const r of failed) console.log('FAILED: [' + r.section + '] ' + r.item + ' :: ' + r.detail.slice(0, 500));
  if (failed.length) process.exitCode = 1;
  else console.log('地图统一目录第二阶段浏览器验收全部通过（桌面 Chrome 视口模拟，非实体手机）');
})().catch(e => { console.error('FATAL', e); process.exitCode = 1; });
