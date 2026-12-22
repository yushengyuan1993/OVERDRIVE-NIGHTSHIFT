// A5 计时规则与纪录键隔离：离线隔离页 + 模拟 SDK + 合成存档浏览器验证。
// 不访问线上、不读写真实玩家数据、不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a5-rule-isolation');
const SYNTH = { token: 'SYNTH-A5-RULE', no: 10098, user: 'a5_rule_verify' };

const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];

const PROBE = `
window.__probe={
  keyFor(rule,id,climate){
    const old=course;course={id};
    const k=trialKey(rule,climate==='auto'?'clear':climate);course=old;return k;
  },
  recordKeyFor(id,climate,laps){
    return 'nightshift-record-v1'+(id==='port'?'':'-'+id)+(climate==='clear'?'':'-weather-'+climate)+'-standard-'+laps;
  },
  ghostSamples(len,sec){
    const n=Math.round(len/3),a=[];
    for(let i=0;i<=n;i++)a.push([Math.round(sec*1000*i/n),0,0,0]);
    return {time:sec,samples:a};
  },
  installSynth(){
    const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
    const lenFor=id=>id==='port'?makeTrack(courses[0].knots).length:id==='bay'?makeTrack(courses[1].knots).length:generateCourse(parseInt(id.slice(10),36)).points.length;
    const trials=[
      ['port','clear',1,11.1],['port','clear',2,22.2],
      ['port','rain',1,33.3],['port','rain',2,44.4],
      ['bay','clear',1,55.5],['bay','clear',2,66.6],
      ['random-R1-0000001','clear',1,77.7],['random-R1-0000001','clear',2,88.8],
      ['random-R1-0000002','clear',1,99.9],['random-R1-0000002','clear',2,100.1]
    ];
    for(const [id,climate,rule,time] of trials){
      put(this.keyFor(rule,id,climate),this.ghostSamples(lenFor(id),time));
    }
    put(this.recordKeyFor('port','auto',6),{pb:61000,lap:29500});
    put(this.recordKeyFor('port','rain',6),{pb:63000,lap:30500});
    put(this.recordKeyFor('bay','clear',7),{pb:71000,lap:34500});
    const rnd=generateCourse(parseInt('R1-0000001'.slice(3),36));
    put(this.recordKeyFor('random-R1-0000001','clear',rnd.laps),{pb:81000,lap:39500});
    return {lengths:{port:makeTrack(courses[0].knots).length,bay:makeTrack(courses[1].knots).length,random:rnd.points.length},
      keys:trials.map(([id,climate,rule])=>this.keyFor(rule,id,climate))};
  },
  state(){
    return {phase,msg,notice:$('notice').textContent,daily:!!dailyRun,rule:activeTrialRule,
      trialKey:trialKey(activeTrialRule),previewKey:trialKey(2),trialBest:trialBest?trialBest.time:null,
      trialValid:trialBest?validTrial(trialBest):false,pb,lapRecord,
      courseId:course.id,courseCode:course.code,climate:raceClimate(),trialClimate:trialClimate(),
      trialText:$('trialBest').textContent,trialWeather:$('trialWeather').textContent,
      stars:[...stars],recent:[...recent],
      cupValid:validCup(readBest(cupKey(3)),3),career:readBest('nightshift-career-v1')?.credits??null};
  },
  read(rule){readRecord(rule);return this.state()},
  startTrial(){start(true)},restart(){start(trial,dailyRun,activeTrialRule)},home(){home()},
  weather(){ $('weather').click() },next(){choose(1)},prev(){choose(-1)},
  loadRandom(code){selectRoute(generateCourse(parseInt(code.slice(3),36)));return course.id},
  setBook(o){stars.splice(0,stars.length,...o.s);recent.splice(0,recent.length,...o.r);
    saveBest('nightshift-maps-v1',{stars:stars.slice(),recent:recent.slice()})},
  rememberRoute(){return rememberRoute()},
  collect(){return window.__saveProbe.collectSave()},apply(s){return window.__saveProbe.applySave(s)},
  localSummary(){return window.__saveProbe.localSummary()},cloudSummary(p){return window.__saveProbe.cloudSummary(p)},
  fullDiff(a,b){return window.__saveProbe.fullSaveDiff(a,b)},
  get(k){return localStorage.getItem(k)},set(o){localStorage.setItem(o.k,o.v)},del(k){localStorage.removeItem(k)},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden}
};
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.__rpcCalls.push({ name, p });
        if (name === 'resolve_session') return { data: p.p_token === window.__synthToken ? 'uid-synth' : null };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        if (name === 'claim_entry') return { data: { token: 'local-a5-token' } };
        if (name === 'submit_result') return { data: { rank: 1 } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        if (name === 'save_upload') return { data: { status: 'OK', version: 1 } };
        return { data: null };
      }
    }
  }) };
}

function makeCupSave() {
  const samples = [];
  for (let i = 0; i <= 676; i++) samples.push([Math.round(111000 * i / 676), 0, 0, 0]);
  return {
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
    'nightshift-daily-player': 'A5-SYNTH-TOURIST',
    'nightshift-daily-queue-v1': '[]',
    'nightshift-save-backup-v1': JSON.stringify({ at: '2026-12-22T00:00:00.000Z', snapshot: { format: 'nightshift-save-v1', data: {} } }),
    'nightshift-trial-v1-port': JSON.stringify({ time: 111, samples }),
  };
}

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '注入探针' });
}

async function makePage(browser, vp, loggedIn) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ synth, loggedIn, save, token }) => {
    window.__synthToken = token;
    if (loggedIn) {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: synth.no, username: synth.user }));
    }
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
  }, { synth: SYNTH, loggedIn, save: makeCupSave(), token: SYNTH.token });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML_PATH, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nwindow.__synthInfo=window.__probe.installSynth();\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
      "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);")
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));",
      "window.__saveProbe={collectSave,applySave,localSummary,cloudSummary,fullSaveDiff};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));");
  if (!html.includes('__probeReady')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  try {
    await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
  } catch (e) {
    throw new Error(`探针未就绪 ${vp.name}/${loggedIn ? '登录' : '未登录'}：${JSON.stringify(errs)}`);
  }
  await page.waitForFunction(() => window.__probe.ready(), { timeout: 20000 }).catch(() => {});
  return { ctx, page, errs };
}

const st = page => page.evaluate(() => window.__probe.state());
const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
async function openLegacy(page) {
  const expanded = await page.locator('#moreTools').getAttribute('aria-expanded');
  if (expanded !== 'true') await page.locator('#moreTools').click();
  await page.waitForTimeout(50);
  await page.locator('#legacyTrial').click();
  await page.waitForTimeout(80);
}
async function restartViaButton(page) {
  await page.locator('#pause').click();
  await page.waitForTimeout(50);
  await page.locator('#again').click();
  await page.waitForTimeout(80);
}

async function verifyCombo(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const log = s => console.log(`[A5 ${tag}] ${s}`);
  log('page ready');
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const info = await page.evaluate(() => window.__synthInfo);
    const boot = await st(page);
    add(`${tag} 预置新旧键均写入`, info.keys.filter(k => k.includes('-v2-')).length === 5 && info.keys.length === 10,
      JSON.stringify(info.lengths) + ' keys=' + info.keys.length, '注入探针');
    add(`${tag} 首页固定 v2 新规则预览`, boot.previewKey === 'nightshift-trial-v2-port' &&
      boot.trialBest === 22.2 && boot.trialValid && boot.trialWeather.includes('新规则'),
      JSON.stringify({ key: boot.previewKey, time: boot.trialBest, valid: boot.trialValid, weather: boot.trialWeather }), '注入探针');
    add(`${tag} v1 影子未混入首页`, boot.trialBest !== 11.1, 'time=' + boot.trialBest, '注入探针');
    add(`${tag} 旧存档杯赛与生涯可读`, boot.cupValid === true && boot.career === 12345,
      JSON.stringify({ cup: boot.cupValid, credits: boot.career }), '注入探针');
    add(`${tag} PB 读取 v1 纪录`, boot.pb === 61000 && boot.lapRecord === 29500,
      JSON.stringify({ pb: boot.pb, lap: boot.lapRecord }), '注入探针');

    log('boot checked');
    // 首页天气切换：auto -> clear -> rain，各自对应独立 v1 键。
    await ev(page, 'weather');
    const clear = await st(page);
    await ev(page, 'weather');
    const rain = await st(page);
    add(`${tag} 天气切换读取 v2 雨战新影子`, rain.climate === 'rain' && rain.previewKey === 'nightshift-trial-v2-port-weather-rain' &&
      rain.trialBest === 44.4 && rain.trialValid && rain.trialWeather.includes('新规则'),
      JSON.stringify({ climate: rain.climate, key: rain.previewKey, time: rain.trialBest, clear: clear.trialBest }), '注入探针');
    add(`${tag} 天气切换不读 v1 雨战`, rain.trialBest !== 33.3, 'time=' + rain.trialBest, '注入探针');
    add(`${tag} 雨战 PB 来自 v1 纪录`, rain.pb === 63000 && rain.lapRecord === 30500,
      JSON.stringify({ pb: rain.pb, lap: rain.lapRecord }), '注入探针');

    log('weather checked');
    // 普通计时进入与重开：首页默认 v2；经典入口保留 v1。
    await page.locator('#trial').click();
    await page.waitForTimeout(80);
    const trial = await st(page);
    add(`${tag} 普通计时进入保持 v2`, ['count', 'race'].includes(trial.phase) && trial.rule === 2 &&
      trial.trialKey === 'nightshift-trial-v2-port-weather-rain' && trial.trialBest === 44.4,
      JSON.stringify({ phase: trial.phase, rule: trial.rule, key: trial.trialKey, time: trial.trialBest }), '真实按钮');
    await restartViaButton(page);
    const again = await st(page);
    add(`${tag} 普通计时重开仍用 v2`, again.rule === 2 && again.trialKey === trial.trialKey && again.trialBest === 44.4,
      JSON.stringify({ rule: again.rule, key: again.trialKey, time: again.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    const back = await st(page);
    add(`${tag} 退出计时回首页读 v2`, back.phase === 'home' && !back.daily &&
      back.previewKey === 'nightshift-trial-v2-port-weather-rain' && back.trialBest === 44.4 &&
      back.trialWeather.includes('新规则'),
      JSON.stringify({ phase: back.phase, key: back.previewKey, time: back.trialBest, weather: back.trialWeather }), '真实按钮');

    await openLegacy(page);
    const legacy = await st(page);
    add(`${tag} 经典入口进入保持 v1`, ['count', 'race'].includes(legacy.phase) && legacy.rule === 1 &&
      legacy.trialKey === 'nightshift-trial-v1-port-weather-rain' && legacy.trialBest === 33.3,
      JSON.stringify({ phase: legacy.phase, rule: legacy.rule, key: legacy.trialKey, time: legacy.trialBest }), '真实按钮');
    await restartViaButton(page);
    const legacyAgain = await st(page);
    add(`${tag} 经典入口重开仍用 v1`, legacyAgain.rule === 1 && legacyAgain.trialKey === legacy.trialKey && legacyAgain.trialBest === 33.3,
      JSON.stringify({ rule: legacyAgain.rule, key: legacyAgain.trialKey, time: legacyAgain.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    const legacyBack = await st(page);
    add(`${tag} 经典退出回首页恢复 v2 预览`, legacyBack.phase === 'home' &&
      legacyBack.previewKey === 'nightshift-trial-v2-port-weather-rain' && legacyBack.trialBest === 44.4 &&
      legacyBack.trialWeather.includes('新规则'),
      JSON.stringify({ phase: legacyBack.phase, key: legacyBack.previewKey, time: legacyBack.trialBest }), '真实按钮');

    log('trial checked');
    // 地图切换：固定图 bay 的 v1/v2 不混淆。
    await page.locator('#next').click();
    const bay = await st(page);
    add(`${tag} 地图切换读取 v2 海湾影子`, bay.courseId === 'bay' && bay.previewKey === 'nightshift-trial-v2-bay' &&
      bay.trialBest === 66.6 && bay.trialValid,
      JSON.stringify({ id: bay.courseId, key: bay.previewKey, time: bay.trialBest, valid: bay.trialValid }), '真实按钮');
    add(`${tag} 海湾不读 v1 影子`, bay.trialBest !== 55.5, 'time=' + bay.trialBest, '注入探针');
    await openLegacy(page);
    const bayLegacy = await st(page);
    add(`${tag} 经典入口读取 v1 海湾影子`, bayLegacy.rule === 1 && bayLegacy.trialKey === 'nightshift-trial-v1-bay' &&
      bayLegacy.trialBest === 55.5 && bayLegacy.trialValid,
      JSON.stringify({ rule: bayLegacy.rule, key: bayLegacy.trialKey, time: bayLegacy.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    await page.locator('#prev').click();
    const port = await st(page);
    add(`${tag} 返回夜港恢复 v2 雨战影子`, port.courseId === 'port' && port.previewKey === 'nightshift-trial-v2-port-weather-rain' &&
      port.trialBest === 44.4,
      JSON.stringify({ id: port.courseId, key: port.previewKey, time: port.trialBest }), '真实按钮');

    log('map checked');
    // 随机地图：不同地图码与版本互不混淆。
    await ev(page, 'loadRandom', 'R1-0000001');
    const rnd1 = await st(page);
    add(`${tag} 随机地图按码取首页 v2 影子`, rnd1.courseId === 'random-R1-0000001' &&
      rnd1.previewKey === 'nightshift-trial-v2-random-R1-0000001' && rnd1.trialBest === 88.8 && rnd1.trialValid,
      JSON.stringify({ key: rnd1.previewKey, time: rnd1.trialBest }), '注入探针');
    add(`${tag} 随机地图首页不读 v1 影子`, rnd1.trialBest !== 77.7, 'time=' + rnd1.trialBest, '注入探针');
    await openLegacy(page);
    const rnd1Legacy = await st(page);
    add(`${tag} 经典入口随机地图取 v1 影子`, rnd1Legacy.rule === 1 &&
      rnd1Legacy.trialKey === 'nightshift-trial-v1-random-R1-0000001' && rnd1Legacy.trialBest === 77.7,
      JSON.stringify({ rule: rnd1Legacy.rule, key: rnd1Legacy.trialKey, time: rnd1Legacy.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    await ev(page, 'loadRandom', 'R1-0000002');
    const rnd2 = await st(page);
    add(`${tag} 另一随机地图按码取首页 v2 影子`, rnd2.courseId === 'random-R1-0000002' &&
      rnd2.previewKey === 'nightshift-trial-v2-random-R1-0000002' && rnd2.trialBest === 100.1 && rnd2.trialValid &&
      rnd2.trialBest !== 99.9,
      JSON.stringify({ key: rnd2.previewKey, time: rnd2.trialBest }), '注入探针');
    await openLegacy(page);
    const rnd2Legacy = await st(page);
    add(`${tag} 经典入口另一随机地图取 v1 影子`, rnd2Legacy.rule === 1 &&
      rnd2Legacy.trialKey === 'nightshift-trial-v1-random-R1-0000002' && rnd2Legacy.trialBest === 99.9,
      JSON.stringify({ rule: rnd2Legacy.rule, key: rnd2Legacy.trialKey, time: rnd2Legacy.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();

    log('random checked');
    // 每日挑战：真实 UI 进入，服务端版本仍为 1，读取随机图 v1 影子。
    await page.evaluate(() => window.__probe.home());
    await page.locator('#dailyButton').click();
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, { timeout: 15000 });
    await page.locator('#dailyStart').click();
    await page.waitForTimeout(150);
    const daily = await st(page);
    add(`${tag} 每日挑战进入固定 v1`, daily.daily === true && daily.rule === 1 &&
      daily.trialKey === 'nightshift-trial-v1-random-R1-0000001' && daily.trialBest === 77.7,
      JSON.stringify({ daily: daily.daily, rule: daily.rule, key: daily.trialKey, time: daily.trialBest }), '注入探针');
    add(`${tag} 每日挑战不读 v2 影子`, daily.trialBest !== 88.8, 'time=' + daily.trialBest, '注入探针');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    const afterDaily = await st(page);
    // 退出后仍停留在每日地图，这是当前产品行为；首页预览恢复 v2，而日赛本身仍固定 v1。
    add(`${tag} 每日挑战退出恢复首页 v2 预览`, afterDaily.phase === 'home' && !afterDaily.daily &&
      afterDaily.previewKey === 'nightshift-trial-v2-random-R1-0000001' && afterDaily.trialBest === 88.8,
      JSON.stringify({ phase: afterDaily.phase, daily: afterDaily.daily, key: afterDaily.previewKey, time: afterDaily.trialBest }), '真实按钮');
    const calls = await ev(page, 'rpc');
    add(`${tag} 模拟 SDK 未见成绩提交`, !calls.some(c => c.name === 'submit_result'),
      JSON.stringify(calls.map(c => c.name)), '模拟SDK');

    log('daily checked');
    // 云快照：真实收集/摘要/完整比较/恢复函数。
    const snap = await ev(page, 'collect');
    const snapKeys = Object.keys(snap.data);
    add(`${tag} 云快照收集 v1+v2 且排除身份键`,
      snapKeys.includes('nightshift-trial-v1-port') && snapKeys.includes('nightshift-trial-v2-port') &&
      !snapKeys.includes('nightshift-account-session') && !snapKeys.includes('nightshift-account-profile') &&
      !snapKeys.includes('nightshift-daily-player') && !snapKeys.includes('nightshift-daily-queue-v1') &&
      !snapKeys.includes('nightshift-save-backup-v1') && !snapKeys.includes('nightshift-save-meta-v1'),
      JSON.stringify(snapKeys), '注入探针');
    const ls = await ev(page, 'localSummary');
    const cs = await ev(page, 'cloudSummary', snap);
    add(`${tag} 本机与云端摘要计数含 v2`, ls.trials === '10' && cs.trials === '10' && ls.records === '4' && cs.records === '4',
      JSON.stringify({ local: ls, cloud: cs }), '注入探针');
    const same = await ev(page, 'fullDiff', snap, snap);
    const changedPayload = { format: snap.format, data: { ...snap.data, 'nightshift-trial-v2-port': 'changed-v2' } };
    const diff = await ev(page, 'fullDiff', snap, changedPayload);
    add(`${tag} 完整差异比较识别 v2`, same?.same === true && diff?.diff.includes('nightshift-trial-v2-port'),
      JSON.stringify({ same: same?.same, diff: diff?.diff }), '注入探针');
    await ev(page, 'set', { k: 'nightshift-trial-v1-port', v: 'changed-v1' });
    await ev(page, 'set', { k: 'nightshift-trial-v2-port', v: 'changed-v2' });
    const n = await ev(page, 'apply', snap);
    const restored1 = await ev(page, 'get', 'nightshift-trial-v1-port');
    const restored2 = await ev(page, 'get', 'nightshift-trial-v2-port');
    const session = await ev(page, 'get', 'nightshift-account-session');
    add(`${tag} 已有 v1/v2 键恢复且不覆盖身份`, n > 0 && restored1 === snap.data['nightshift-trial-v1-port'] &&
      restored2 === snap.data['nightshift-trial-v2-port'] && (loggedIn ? !!session : session === null),
      JSON.stringify({ n, same1: restored1 === snap.data['nightshift-trial-v1-port'], same2: restored2 === snap.data['nightshift-trial-v2-port'], identity: !!session }), '注入探针');

    log('cloud checked');
    // 随机地图淘汰：只清目标图的 v1/v2 键与既有 v1 纪录，收藏和其他地图保留。
    const stale = 'R1-0000001', other = 'R1-0000002', fav = 'R1-0000003';
    await ev(page, 'setBook', { s: [fav], r: [other, 'R1-0000004', 'R1-0000005', 'R1-0000006', 'R1-0000007', 'R1-0000008', 'R1-0000009', 'R1-000000A', stale] });
    const targetKeys = [
      'nightshift-trial-v1-random-' + stale, 'nightshift-trial-v2-random-' + stale,
      'nightshift-record-v1-random-' + stale + '-weather-clear-standard-4',
      'nightshift-trial-v1-random-' + stale + '-weather-rain',
    ];
    for (const k of targetKeys) await ev(page, 'set', { k, v: 'stale-value' });
    await ev(page, 'set', { k: 'nightshift-trial-v2-random-' + stale + 'X', v: 'boundary-value' });
    await ev(page, 'set', { k: 'nightshift-trial-v1-random-' + fav, v: 'favorite-value' });
    await ev(page, 'rememberRoute');
    const leftover = [];
    for (const k of targetKeys) if ((await ev(page, 'get', k)) !== null) leftover.push(k);
    const boundary = await ev(page, 'get', 'nightshift-trial-v2-random-' + stale + 'X');
    const otherV1 = await ev(page, 'get', 'nightshift-trial-v1-random-' + other);
    const otherV2 = await ev(page, 'get', 'nightshift-trial-v2-random-' + other);
    const favValue = await ev(page, 'get', 'nightshift-trial-v1-random-' + fav);
    const cupStill = await ev(page, 'get', 'nightshift-cup-v1-3');
    add(`${tag} 淘汰仅清目标图 v1/v2 纪录`, leftover.length === 0, JSON.stringify(leftover), '注入探针');
    add(`${tag} 收藏/其他图/杯赛保留`, boundary === 'boundary-value' && !!otherV1 && !!otherV2 &&
      favValue === 'favorite-value' && !!cupStill,
      JSON.stringify({ boundary: !!boundary, otherV1: !!otherV1, otherV2: !!otherV2, fav: !!favValue, cup: !!cupStill }), '注入探针');

    log('elimination checked');
    // 撤销限制：复现“恢复引入备份不存在的 v2 键后撤销仍留该键”，不判为完整回滚通过。
    const before = await ev(page, 'collect');
    const inserted = 'nightshift-trial-v2-bay-weather-storm';
    await ev(page, 'del', inserted);
    const withNew = { format: before.format, data: { ...before.data, [inserted]: 'new-after-backup' } };
    await ev(page, 'apply', withNew);
    const afterRestore = await ev(page, 'get', inserted);
    await ev(page, 'apply', before);
    const afterUndo = await ev(page, 'get', inserted);
    const afterDiff = await ev(page, 'fullDiff', await ev(page, 'collect'), before);
    add(`${tag} 撤销限制已复现（非完整回滚通过）`, afterRestore === 'new-after-backup' && afterUndo === 'new-after-backup' && afterDiff?.same === false,
      JSON.stringify({ afterRestore, afterUndo, completeRollback: false, diff: afterDiff?.diff }), '注入探针');

    if (screenshots && vp.name === '竖屏402x776') {
      await page.screenshot({ path: path.join(OUT, `a5-${loggedIn ? 'login' : 'guest'}-home.png`) });
    }
    add(`${tag} 无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally {
    await ctx.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let chrome = 'unknown';
  try { chrome = execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version'], { encoding: 'utf8' }).trim(); } catch (_) {}
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  const one = process.argv.includes('--one');
  try {
    for (const vp of (one ? VIEWPORTS.slice(0, 1) : VIEWPORTS)) {
      for (const loggedIn of (one ? [false] : [false, true])) await verifyCombo(browser, vp, loggedIn, true);
    }
  } finally {
    await browser.close();
  }
  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, chrome,
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；桌面 Chrome 模拟视口，非实体手机',
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录',
    },
    summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'a5-browser-report.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
