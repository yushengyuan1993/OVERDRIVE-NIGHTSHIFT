// A5 v2 基础操控隔离物理：离线隔离页 + 模拟 SDK + 合成存档浏览器验证。
// 玩家入口由 a5-trial-entry-browser.cjs 覆盖；本脚本核对物理与规则隔离，不写真实云端、不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a5-v2-physics');
const SYNTH = { token: 'SYNTH-A5-V2', no: 10098, user: 'a5_v2_verify' };

const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];

const PROBE = `
window.__probe={
  installSynth(){
    const n=Math.round(makeTrack(courses[0].knots).length/sampleStep),a=[],b=[];
    for(let i=0;i<=n;i++){
      a.push([Math.round(12345*i/n),0,0,0]);
      b.push([Math.round(23456*i/n),0,0,0]);
    }
    const v1={time:12.345,samples:a},v2={time:23.456,samples:b};
    window.__v2Ghost={time:150,samples:a.map((r,j)=>[Math.round(150000*j/n),0,0,0])};
    localStorage.setItem('nightshift-trial-v1-port',JSON.stringify(v1));
    localStorage.setItem('nightshift-trial-v2-port',JSON.stringify(v2));
    localStorage.setItem('nightshift-record-v1-weather-auto-standard-6',JSON.stringify({pb:61000,lap:29500}));
    localStorage.setItem('nightshift-cup-v1-3',JSON.stringify({size:3,start:0,level:1,
      rounds:[{order:[0,1,2,3,4,5],time:126000,car:0,paint:0,flame:0}]}));
    localStorage.setItem('nightshift-career-v1',JSON.stringify({xp:5000,credits:7777,races:40,wins:15,owned:['no77']}));
    localStorage.setItem('nightshift-daily-player','A5-V2-TOURIST');
    localStorage.setItem('nightshift-daily-queue-v1','[]');
    localStorage.setItem('nightshift-save-backup-v1',JSON.stringify({at:'2026-12-22T00:00:00.000Z',snapshot:{format:'nightshift-save-v1',data:{}}}));
    return {samples:n+1,keys:['nightshift-trial-v1-port','nightshift-trial-v2-port']};
  },
  snapshot(){
    const keys=['nightshift-trial-v1-port','nightshift-trial-v2-port','nightshift-record-v1-weather-auto-standard-6',
      'nightshift-cup-v1-3','nightshift-career-v1','nightshift-account-session','nightshift-account-profile',
      'nightshift-daily-player','nightshift-daily-queue-v1','nightshift-save-backup-v1'];
    const out={};for(const k of keys)out[k]=localStorage.getItem(k);
    out.v2RecordKeys=Object.keys(localStorage).filter(k=>k.indexOf('nightshift-record-v2')===0);
    return out;
  },
  recordKeyNow(){return recordKey()},
  state(){
    return {phase:phase,rule:activeTrialRule,trial:!!trial,daily:!!dailyRun,
      trialKey:trialKey(activeTrialRule),previewKey:trialKey(2),trialBest:trialBest?trialBest.time:null,
      pb:pb,lapRecord:lapRecord,courseId:course.id,elapsed:elapsed,heroD:hero?hero.d:0,
      setup:hero?hero.setup.role:null,level:raceLevel(),energy:drive?drive.energy:0,left:drive?drive.left:0,
      flags:drive?{link:drive.linkEnabled,brake:drive.brakeEnabled,exit:drive.exitEnabled,neutral:drive.neutralEnabled}:null,
      cupValid:validCup(readBest(cupKey(3)),3),career:readBest('nightshift-career-v1')?.credits??null};
  },
  scenario(mode,kind,o){
    o=o||{};const oldDaily=dailyRun,oldCourse=courseIndex;
    setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;
    dailyRun=mode==='daily'?{climate:'clear',version:2}:null;
    keys.clear();held.clear();resetRace(mode!=='race',mode==='v2'||mode==='daily'?2:1);
    phase='race';cars.length=1;hero.v=o.speed===undefined?78:o.speed;hero.d=0;
    hero.x=o.start===undefined?0:o.start;ahead(4).k=0;
    keys.add('right');steerTap('right');
    for(let i=0;i<24;i++){human(hero,1/120);hero.x+=hero.dx/120;hero.v=o.speed===undefined?78:o.speed}
    const before=hero.x;keys.clear();
    if(kind==='reverse'){keys.add('left');steerTap('left')}
    for(let i=0;i<40;i++){human(hero,1/120);hero.x+=hero.dx/120;hero.v=o.speed===undefined?78:o.speed}
    const out={x:hero.x,extra:hero.x-before,steer:hero.steer,dx:hero.dx,setup:hero.setup.role,
      rule:activeTrialRule,trial:!!trial,energy:drive.energy};
    keys.clear();held.clear();dailyRun=oldDaily;setTrack(oldCourse);return out;
  },
  surface(mode){
    const oldCourse=courseIndex;
    setTrack(2);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;
    keys.clear();held.clear();resetRace(mode!=='race',mode==='v2'?2:1);
    const out={response:handlingAt(1100),setup:hero.setup.role,rule:activeTrialRule};
    setTrack(oldCourse);return out;
  },
  lap(rule,useGhost){
    const oldBest=trialBest,oldDaily=dailyRun,oldCourse=courseIndex;
    setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;
    keys.clear();held.clear();resetRace(true,rule);phase='race';cars.length=1;
    if(useGhost)trialBest=window.__v2Ghost;
    let i=0;while(!hero.finish&&elapsed<200){if(i++>20)keys.add('nitro');simulate(1/120)}
    const finished=hero.finish,rows=trace.map(r=>r.slice());
    const valid=validTrial({time:finished,samples:rows});
    const segments=[0,1,2].map(k=>rows[Math.round((k+1)*(rows.length-1)/3)][0]-rows[Math.round(k*(rows.length-1)/3)][0]);
    let ghost=null,delta=null;
    if(useGhost){trialBest={time:finished,samples:rows};hero.finish=0;hero.d=L/2;elapsed=finished/2;
      ghost=sampleGhost();delta=trialDelta()}
    keys.clear();held.clear();trialBest=oldBest;dailyRun=oldDaily;setTrack(oldCourse);
    return {finished:finished,valid:valid,len:rows.length,expected:L/sampleStep+1,
      first:rows[0],last:rows[rows.length-1],segments:segments,ghost:!!ghost,delta:delta,
      setup:hero.setup.role,level:raceLevel(),energy:drive.energy,left:drive.left,rule:activeTrialRule};
  },
  basicDrift(rule){
    const oldCourse=courseIndex;
    setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;
    keys.clear();held.clear();resetRace(true,rule);phase='race';cars.length=1;
    const b=bends.find(x=>x.dir>0)||bends[0],dir=b?b.dir:1;
    hero.d=b?b.start+20:200;hero.x=0;hero.v=92;hero.dx=0;
    const key=dir>0?'right':'left';keys.add(key);steerTap(key);
    for(let i=0;i<90;i++)simulate(1/120);
    const out={dir:drift.dir,total:drift.total,angle:drift.angle,rule:activeTrialRule};
    keys.clear();held.clear();setTrack(oldCourse);return out;
  },
  flags(rule,daily){
    setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;
    dailyRun=daily?{climate:'clear',version:2}:null;keys.clear();held.clear();resetRace(true,rule);
    return {rule:activeTrialRule,link:drive.linkEnabled,brake:drive.brakeEnabled,
      exit:drive.exitEnabled,neutral:drive.neutralEnabled};
  },
  unknownRule(){
    try{setTrack(0);resetRace(true,3);return false}catch(e){return true}
  },
  dailyV2(){
    const oldBest=trialBest;
    dailyRun={climate:'clear',version:2};start(true,dailyRun);
    const enter={rule:activeTrialRule,key:trialKey(activeTrialRule),daily:!!dailyRun};
    resetRace(true,2);
    const forced={rule:activeTrialRule,key:trialKey(activeTrialRule),daily:!!dailyRun};
    home();trialBest=oldBest;return {enter:enter,forced:forced};
  },
  prepareV2(){
    setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;
    keys.clear();held.clear();resetRace(true,2);phase='race';controls();
    return {rule:activeTrialRule,elapsed:elapsed,d:hero.d,phase:phase};
  },
  homeNow(){home();controls();return this.state()},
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
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        return { data: null };
      }
    }
  }) };
}

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '注入探针' });
}
const near = (a, b, eps) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < eps;

async function makePage(browser, vp, loggedIn) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ token, loggedIn }) => {
    window.__synthToken = token;
    if (loggedIn) {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10098, username: 'a5_v2_verify' }));
    }
  }, { token: SYNTH.token, loggedIn });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML_PATH, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nwindow.__synthInfo=window.__probe.installSynth();\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
      "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);");
  if (!html.includes('__probeReady')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
  await page.waitForFunction(() => window.__probe.ready(), { timeout: 20000 }).catch(() => {});
  return { ctx, page, errs };
}

const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
const st = page => ev(page, 'state');

async function verifyCombo(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[A5 v2 ${tag}] 开始`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const before = await ev(page, 'snapshot');
    const boot = await st(page);
    add(`${tag} 首页玩家入口预览读取 v2 新影子`, boot.previewKey === 'nightshift-trial-v2-port' &&
      near(boot.trialBest, 23.456, 1e-6) && boot.pb === 61000 && boot.lapRecord === 29500,
      JSON.stringify({ key: boot.previewKey, time: boot.trialBest, pb: boot.pb }), '注入探针');
    add(`${tag} 旧杯赛与生涯数据可读`, boot.cupValid === true && boot.career === 7777,
      JSON.stringify({ cup: boot.cupValid, credits: boot.career }), '注入探针');

    for (const kind of ['release', 'reverse']) {
      const race = await ev(page, 'scenario', 'race', kind);
      const v2 = await ev(page, 'scenario', 'v2', kind);
      const v1 = await ev(page, 'scenario', 'v1', kind);
      const daily = await ev(page, 'scenario', 'daily', kind);
      add(`${tag} v2 ${kind} 对齐普通竞速`, v2.rule === 2 && ['x', 'extra', 'steer', 'dx'].every(k => near(v2[k], race[k], 1e-9)),
        JSON.stringify({ race: race.x, v2: v2.x }), '注入探针');
      add(`${tag} v1 ${kind} 保留旧物理`, v1.rule === 1 && Math.abs(v1.x - v2.x) > 0.05,
        JSON.stringify({ v1: v1.x, v2: v2.x }), '注入探针');
      add(`${tag} 每日传入 v2 仍走 v1（${kind}）`, daily.rule === 1 && near(daily.x, v1.x, 1e-9),
        JSON.stringify({ rule: daily.rule, x: daily.x, v1: v1.x }), '注入探针');
    }
    for (const o of [{ speed: 120 }, { start: 7 }, { start: -7 }]) {
      const race = await ev(page, 'scenario', 'race', 'reverse', o);
      const v2 = await ev(page, 'scenario', 'v2', 'reverse', o);
      add(`${tag} 高速/偏线 ${JSON.stringify(o)} v2 对齐竞速`,
        ['x', 'extra', 'steer', 'dx'].every(k => near(v2[k], race[k], 1e-9)),
        JSON.stringify({ race: race.x, v2: v2.x }), '注入探针');
    }
    const surf2 = await ev(page, 'surface', 'v2'), surfRace = await ev(page, 'surface', 'race'), surf1 = await ev(page, 'surface', 'v1');
    add(`${tag} v2 路面响应对齐竞速且固定图 v1 保留旧路面`,
      surf2.rule === 2 && near(surf2.response, surfRace.response, 1e-12) && surf1.rule === 1 && surf1.response === 1,
      JSON.stringify({ v2: surf2.response, race: surfRace.response, v1: surf1.response }), '注入探针');

    const flags = await ev(page, 'flags', 2, false);
    add(`${tag} v2 未隐式开启 A1-A4 且保持基准车/专业难度`,
      flags.rule === 2 && !flags.link && !flags.brake && !flags.exit && !flags.neutral,
      JSON.stringify(flags), '注入探针');
    add(`${tag} v2 未知规则报错`, await ev(page, 'unknownRule'), 'resetRace(true,3) 抛出', '注入探针');
    const drift = await ev(page, 'basicDrift', 2);
    add(`${tag} v2 基础漂移仍可用`, drift.rule === 2 && drift.dir !== 0 && drift.total > 0 && drift.angle !== 0,
      JSON.stringify(drift), '注入探针');

    for (const rule of [1, 2]) {
      const lap = await ev(page, 'lap', rule, true);
      add(`${tag} v${rule} 完整单圈轨迹与三段时间`,
        lap.rule === rule && lap.finished > 0 && lap.valid && lap.len === lap.expected &&
        lap.first[0] === 0 && lap.last[0] === Math.round(lap.finished * 1000) &&
        lap.segments.every(n => n > 0) && lap.segments.reduce((a, b) => a + b, 0) === lap.last[0],
        JSON.stringify({ finish: lap.finished, len: lap.len, segments: lap.segments }), '注入探针');
      add(`${tag} v${rule} 影子与实时差距可读取`,
        lap.ghost === true && Number.isFinite(lap.delta) &&
        lap.setup === '均衡' && lap.level === 1 && lap.energy === 0 && lap.left === 0,
        JSON.stringify({ ghost: lap.ghost, delta: lap.delta, setup: lap.setup, level: lap.level, energy: lap.energy, left: lap.left }), '注入探针');
    }

    const paused = await ev(page, 'prepareV2');
    await page.locator('#pause').click();
    await page.waitForTimeout(80);
    const pauseState = await st(page);
    add(`${tag} v2 注入赛可暂停且规则不漂移`,
      paused.rule === 2 && pauseState.phase === 'paused' && pauseState.rule === 2 &&
      near(pauseState.elapsed, paused.elapsed, 1e-6) && near(pauseState.heroD, paused.d, 1e-6),
      JSON.stringify({ before: paused, after: { phase: pauseState.phase, rule: pauseState.rule, elapsed: pauseState.elapsed } }), '真实按钮');
    await page.locator('#resume').click();
    await page.waitForTimeout(80);
    const resumed = await st(page);
    add(`${tag} 继续后仍保留注入 v2`, ['count', 'race'].includes(resumed.phase) && resumed.rule === 2,
      JSON.stringify({ phase: resumed.phase, rule: resumed.rule }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#again').click();
    await page.waitForTimeout(100);
    const restarted = await st(page);
    add(`${tag} 暂停重开保持当前 v2 规则`, restarted.rule === 2 && ['count', 'race'].includes(restarted.phase) &&
      restarted.trialKey === 'nightshift-trial-v2-port',
      JSON.stringify({ phase: restarted.phase, rule: restarted.rule, key: restarted.trialKey }), '真实按钮');

    await ev(page, 'homeNow');
    await page.locator('#trial').click();
    await page.waitForTimeout(80);
    const uiTrial = await st(page);
    add(`${tag} 首页单圈计时真实入口为 v2`, uiTrial.rule === 2 && ['count', 'race'].includes(uiTrial.phase) &&
      uiTrial.trialKey === 'nightshift-trial-v2-port' && near(uiTrial.trialBest, 23.456, 1e-6),
      JSON.stringify({ phase: uiTrial.phase, rule: uiTrial.rule, key: uiTrial.trialKey, time: uiTrial.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    await page.locator('#moreTools').click();
    await page.waitForTimeout(40);
    await page.locator('#legacyTrial').click();
    await page.waitForTimeout(80);
    const uiLegacy = await st(page);
    add(`${tag} 经典规则计时真实入口为 v1`, uiLegacy.rule === 1 && ['count', 'race'].includes(uiLegacy.phase) &&
      uiLegacy.trialKey === 'nightshift-trial-v1-port' && near(uiLegacy.trialBest, 12.345, 1e-6),
      JSON.stringify({ phase: uiLegacy.phase, rule: uiLegacy.rule, key: uiLegacy.trialKey, time: uiLegacy.trialBest }), '真实按钮');
    await page.locator('#pause').click();
    await page.locator('#exit').click();

    const daily = await ev(page, 'dailyV2');
    add(`${tag} 每日挑战显式 v2 参数被强制 v1`,
      daily.enter.rule === 1 && daily.enter.key === 'nightshift-trial-v1-port' &&
      daily.forced.rule === 1 && daily.forced.key === 'nightshift-trial-v1-port',
      JSON.stringify(daily), '注入探针');
    await ev(page, 'homeNow');

    const after = await ev(page, 'snapshot');
    add(`${tag} v1 影子/PB/杯赛/身份未被 v2 试验改写`,
      JSON.stringify(after) === JSON.stringify(before) && after.v2RecordKeys.length === 0,
      JSON.stringify({ same: JSON.stringify(after) === JSON.stringify(before), v2RecordKeys: after.v2RecordKeys }), '注入探针');
    const calls = await ev(page, 'rpc');
    add(`${tag} 模拟 SDK 未见写类调用`, !calls.some(c => ['submit_result', 'claim_entry', 'save_upload'].includes(c.name)),
      JSON.stringify(calls.map(c => c.name)), '模拟SDK');
    if (screenshots && vp.name === '竖屏402x776') {
      await page.screenshot({ path: path.join(OUT, `v2-${loggedIn ? 'login' : 'guest'}-home.png`) });
    }
    add(`${tag} 无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
    console.log(`[A5 v2 ${tag}] 完成`);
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
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；物理场景使用测试注入，玩家入口使用真实按钮；桌面 Chrome 模拟视口，非实体手机',
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录',
    },
    summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'a5-v2-physics-browser-report.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
