// A5 新旧单圈计时入口与纪录全链路：离线隔离页 + 模拟 SDK + 合成存档，真实页面按钮验证。
// 不访问线上、不读写真实玩家数据、不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a5-trial-entry');
const SYNTH = { token: 'SYNTH-A5-ENTRY', no: 10098, user: 'a5_entry_verify' };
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
  lenFor(id){
    if(id==='port')return makeTrack(courses[0].knots).length;
    if(id==='bay')return makeTrack(courses[1].knots).length;
    return generateCourse(parseInt(id.slice(10),36)).points.length;
  },
  ghostSamples(len,sec){
    const n=Math.round(len/sampleStep),a=[];
    for(let i=0;i<=n;i++)a.push([Math.round(sec*1000*i/n),0,0,0]);
    return {time:sec,samples:a};
  },
  installSynth(){
    if(localStorage.getItem('__a5_entry_probe')==='1')return {installed:false};
    const put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
    const trials=[
      ['port','clear',1,61.1],['port','clear',2,92.2],
      ['port','rain',1,63.3],['port','rain',2,94.4],
      ['bay','clear',1,65.5],['bay','clear',2,96.6],
      ['random-R1-0000001','clear',1,67.7],['random-R1-0000001','clear',2,98.8],
      ['random-R1-0000002','clear',1,69.9],['random-R1-0000002','clear',2,100.1]
    ];
    for(const [id,climate,rule,time] of trials)put(this.keyFor(rule,id,climate),this.ghostSamples(this.lenFor(id),time));
    localStorage.setItem('__a5_entry_probe','1');
    return {installed:true,keys:trials.map(([id,climate,rule])=>this.keyFor(rule,id,climate)),
      lengths:{port:this.lenFor('port'),bay:this.lenFor('bay'),random:this.lenFor('random-R1-0000001')}};
  },
  state(){
    const rows=[...$('stats').querySelectorAll('.row')].map(r=>({text:r.textContent,delta:r.querySelector('.delta')?.textContent||null}));
    return {phase,msg:msg,notice:$('notice').textContent,daily:!!dailyRun,rule:activeTrialRule,trial:!!trial,
      trialKey:trialKey(activeTrialRule),previewKey:trialKey(2),trialBest:trialBest?trialBest.time:null,
      trialValid:trialBest?validTrial(trialBest):false,pb,lapRecord,
      courseId:course.id,courseCode:course.code||null,climate:raceClimate(),trialClimate:trialClimate(),
      trialText:$('trialBest').textContent,trialWeather:$('trialWeather').textContent,
      caption:$('caption').textContent,result:$('result').textContent,rows,
      cupValid:validCup(readBest(cupKey(3)),3),career:readBest('nightshift-career-v1')?.credits??null,
      recordKey:recordKey(),record:readBest(recordKey())||null,
      mapStars:[...stars],mapRecent:[...recent],
      accountNote:$('accountNote').textContent,undoHidden:$('acUndoFoot').hidden,
      loggedIn:!document.getElementById('accountLoggedIn').hidden,
      localSummaryText:$('acLocalSummary').textContent,cloudSummaryText:$('acCloudSummary').textContent};
  },
  preview(rule){readRecord(rule);return this.state()},
  get(k){return localStorage.getItem(k)},
  set(o){localStorage.setItem(o.k,o.v)},
  del(k){localStorage.removeItem(k)},
  clearCache(k){records.delete(k)},
  clearAllCache(){records.clear()},
  keys(){return Object.keys(localStorage)},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden},
  runLap(o){
    o=o||{};
    if(!trial)throw new Error('runLap requires trial');
    phase='race';keys.clear();held.clear();
    hero.d=0;hero.x=0;hero.v=o.speed===undefined?78:o.speed;hero.dx=0;hero.finish=0;
    elapsed=0;trace=[[0,0,0,0]];ghost=null;
    let mid=null,i=0;
    while(!hero.finish&&elapsed<300){
      if(i++>20&&o.nitro)keys.add('nitro');
      simulate(1/120);
      if(!mid&&hero.d>=L/2){
        const g=sampleGhost();
        mid={ghost:!!g,d:hero.d,elapsed:elapsed,delta:trialBest?trialDelta():null};
      }
    }
    if(!hero.finish)throw new Error('lap not finished: d='+hero.d+' elapsed='+elapsed);
    finish();
    const rows=trace.map(r=>r.slice());
    const segments=[0,1,2].map(k=>rows[Math.round((k+1)*(rows.length-1)/3)][0]-rows[Math.round(k*(rows.length-1)/3)][0]);
    const out={time:hero.finish,valid:validTrial({time:hero.finish,samples:rows}),len:rows.length,
      expected:L/sampleStep+1,first:rows[0],last:rows[rows.length-1],segments,mid,
      rule:activeTrialRule,key:trialKey(activeTrialRule),
      caption:$('caption').textContent,result:$('result').textContent,
      rows:[...$('stats').querySelectorAll('.row')].map(r=>({text:r.textContent,delta:r.querySelector('.delta')?.textContent||null}))};
    keys.clear();held.clear();
    return out;
  },
  captureDaily(){
    if(!dailyRun||typeof dailyRun.callback!=='function')throw new Error('daily callback missing');
    window.__dailyResult=null;
    const cb=dailyRun.callback;
    dailyRun.callback=r=>{window.__dailyResult=r;cb(r)};
    return {rule:activeTrialRule,key:trialKey(activeTrialRule),daily:!!dailyRun};
  },
  dailyResult(){return window.__dailyResult||null},
  collect(){return window.__saveProbe.collectSave()},
  localSummary(){return window.__saveProbe.localSummary()},
  cloudSummary(p){return window.__saveProbe.cloudSummary(p)},
  summaryLine(s){return window.__saveProbe.summaryLine(s)},
  summaryText(s){return window.__saveProbe.summaryText(s)},
  fullDiff(a,b){return window.__saveProbe.fullSaveDiff(a,b)},
  buildCloudPayload(){
    const snap=this.collect(),data={...snap.data};
    const k1=trialKey(1),k2=trialKey(2),extra='nightshift-trial-v2-bay-weather-storm';
    data[k1]=JSON.stringify(this.ghostSamples(L,71.123));
    data[k2]=JSON.stringify(this.ghostSamples(L,72.234));
    data[extra]=JSON.stringify(this.ghostSamples(this.lenFor('bay'),73.345));
    return {format:window.__saveProbe.SAVE_FORMAT,exported_at:'2026-12-22T12:00:00.000Z',data,currentKeys:[k1,k2,extra]};
  },
  menuLayout(){
    const b=document.getElementById('legacyTrial'),r=b.getBoundingClientRect(),label=b.querySelector('span');
    const cs=getComputedStyle(b),cx=r.left+r.width/2,cy=r.top+r.height/2,hit=document.elementFromPoint(cx,cy);
    return {expanded:document.getElementById('moreTools').getAttribute('aria-expanded'),
      visible:cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0,
      label:label?getComputedStyle(label).display!=='none'&&label.textContent.trim():'',
      inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      hit:hit===b||b.contains(hit),rect:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{w:innerWidth,h:innerHeight}};
  }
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
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10098, username: 'a5_entry_verify' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        if (name === 'claim_entry') return { data: { token: 'local-a5-entry-token' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') {
          if (!window.__cloudPayload) return { data: { status: 'EMPTY' } };
          return { data: { status: 'OK', version: 7, updated_at: '2026-12-22T12:00:00.000Z', payload: window.__cloudPayload } };
        }
        if (name === 'save_upload') return { data: { status: 'OK', version: 8 } };
        return { data: null };
      }
    }
  }) };
}

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '真实页面按钮' });
}
const near = (a, b, eps) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < eps;
const clockSec = t => { const m = String(t || '').match(/(\d+):(\d+)\.(\d+)/); return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 1000 : NaN; };
const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
const st = page => ev(page, 'state');
const keyVal = (page, k) => ev(page, 'get', k);

function baseSave(loggedIn) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 61000, lap: 29500 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
    'nightshift-daily-player': 'A5-ENTRY-TOURIST',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-entry-1', challenge_id: 1, created_at: Date.now() }]),
  };
  if (loggedIn) {
    save['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    save['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.user });
  }
  return save;
}

async function makePage(browser, vp, loggedIn) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  const save = baseSave(loggedIn);
  await ctx.addInitScript(({ token, save }) => {
    window.__synthToken = token;
    if (localStorage.getItem('__a5_entry_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__a5_entry_boot', '1');
    }
  }, { token: SYNTH.token, save });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nwindow.__synthInfo=window.__probe.installSynth();\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
      "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);")
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));",
      "window.__saveProbe={collectSave,applySave,localSummary,cloudSummary,fullSaveDiff,summaryLine,summaryText,SAVE_FORMAT};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));");
  if (!html.includes('__probeReady') || !html.includes('__saveProbe')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
  await page.waitForFunction(() => window.__probe.ready(), { timeout: 20000 });
  return { ctx, page, errs };
}

async function restartViaButton(page) {
  await page.locator('#pause').click();
  await page.waitForTimeout(60);
  await page.locator('#again').click();
  await page.waitForTimeout(80);
}

async function exitViaButton(page) {
  if (!(await page.evaluate(() => document.getElementById('panel').open))) await page.locator('#pause').click();
  await page.locator('#exit').click();
  await page.waitForTimeout(80);
}

async function openLegacy(page) {
  const expanded = await page.locator('#moreTools').getAttribute('aria-expanded');
  if (expanded !== 'true') await page.locator('#moreTools').click();
  await page.waitForTimeout(60);
  const layout = await ev(page, 'menuLayout');
  await page.locator('#legacyTrial').click();
  await page.waitForTimeout(80);
  return layout;
}

async function openAccount(page) {
  if (await page.evaluate(() => document.getElementById('account').open)) return;
  await page.locator('#accountButton').click();
  await page.waitForTimeout(100);
}

async function confirmDialog(page) {
  await page.waitForFunction(() => document.getElementById('acConfirm').open, null, { timeout: 5000 });
  await page.locator('#acConfirmOk').click();
}

async function verifyCombo(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[A5 入口 ${tag}] 开始`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const info = await page.evaluate(() => window.__synthInfo);
    const boot = await st(page);
    add(`${tag} 预置新旧键与旧存档`, info.installed && info.keys.length === 10 &&
      boot.cupValid === true && boot.career === 12345 && boot.pb === 61000 && boot.lapRecord === 29500 &&
      boot.recordKey === 'nightshift-record-v1-weather-auto-standard-6',
      JSON.stringify({ installed: info.installed, keys: info.keys.length, cup: boot.cupValid, career: boot.career, pb: boot.pb }), '注入探针');
    add(`${tag} 首页单圈计时使用 v2 新规则预览`,
      boot.previewKey === 'nightshift-trial-v2-port' && near(boot.trialBest, 92.2, 1e-6) &&
      boot.trialValid && boot.trialWeather.includes('新规则') && near(clockSec(boot.trialText), 92.2, .01),
      JSON.stringify({ key: boot.previewKey, time: boot.trialBest, text: boot.trialWeather, best: boot.trialText }), '真实页面');
    add(`${tag} v1 旧影子未混入首页`, boot.trialBest !== 61.1 && boot.trialBest !== 11.1,
      'time=' + boot.trialBest, '注入探针');
    if (screenshots && vp.name === '竖屏402x776') await page.screenshot({ path: path.join(OUT, `entry-${loggedIn ? 'login' : 'guest'}-home.png`) });

    // 1. 首页 v2 首次计时：删除 v2 键及缓存，v1 键保持不动。
    await ev(page, 'del', 'nightshift-trial-v2-port');
    await ev(page, 'clearCache', 'nightshift-trial-v2-port');
    const beforeV1 = await keyVal(page, 'nightshift-trial-v1-port');
    await page.locator('#trial').click();
    await page.waitForTimeout(80);
    const v2Enter = await st(page);
    add(`${tag} 首页单圈计时真实入口进入 v2`, ['count', 'race'].includes(v2Enter.phase) &&
      v2Enter.rule === 2 && v2Enter.trialKey === 'nightshift-trial-v2-port' && v2Enter.trialBest === null,
      JSON.stringify({ phase: v2Enter.phase, rule: v2Enter.rule, key: v2Enter.trialKey, best: v2Enter.trialBest }), '真实按钮');
    await restartViaButton(page);
    const v2Restart = await st(page);
    add(`${tag} v2 暂停重开保持版本与纪录键`, ['count', 'race'].includes(v2Restart.phase) &&
      v2Restart.rule === 2 && v2Restart.trialKey === 'nightshift-trial-v2-port',
      JSON.stringify({ phase: v2Restart.phase, rule: v2Restart.rule, key: v2Restart.trialKey }), '真实按钮');
    const v2First = await ev(page, 'runLap', { speed: 78 });
    const v2FirstStored = JSON.parse(await keyVal(page, 'nightshift-trial-v2-port'));
    add(`${tag} v2 首次完赛写入对应地图天气键`, v2First.valid && v2First.len === v2First.expected &&
      v2First.first[0] === 0 && v2First.last[0] === Math.round(v2First.time * 1000) &&
      near(v2FirstStored.time, v2First.time, 1e-6) && v2First.caption.includes('新规则') &&
      v2First.result.includes('首圈完成') && (await keyVal(page, 'nightshift-trial-v1-port')) === beforeV1,
      JSON.stringify({ time: v2First.time, len: v2First.len, expected: v2First.expected, result: v2First.result, caption: v2First.caption }), '真实按钮+完整单圈');
    add(`${tag} v2 首跑不改 v1 纪录`, (await keyVal(page, 'nightshift-trial-v1-port')) === beforeV1,
      'v1 unchanged=' + ((await keyVal(page, 'nightshift-trial-v1-port')) === beforeV1), '注入探针');

    // 2. v2 覆盖已有纪录：影子、实时差距、三段与再跑。
    const v2Cover = await ev(page, 'runLap', { speed: 120, nitro: true });
    const v2CoverStored = JSON.parse(await keyVal(page, 'nightshift-trial-v2-port'));
    add(`${tag} v2 已有纪录可被新成绩覆盖`, v2Cover.valid && v2Cover.rule === 2 &&
      v2CoverStored.time < v2FirstStored.time && near(v2CoverStored.time, v2Cover.time, 1e-6) &&
      v2Cover.result.includes('新纪录') && v2Cover.caption.includes('新规则'),
      JSON.stringify({ before: v2FirstStored.time, after: v2CoverStored.time, result: v2Cover.result }), '真实按钮+完整单圈');
    add(`${tag} v2 影子与实时差距可读`, !!v2Cover.mid && v2Cover.mid.ghost === true &&
      Number.isFinite(v2Cover.mid.delta) && v2Cover.mid.elapsed < 92.2,
      JSON.stringify(v2Cover.mid), '完整单圈');
    add(`${tag} v2 三段时间与结算行完整`, v2Cover.segments.every(n => n > 0) &&
      v2Cover.segments.reduce((a, b) => a + b, 0) === v2Cover.last[0] &&
      v2Cover.rows.length >= 6 && v2Cover.rows.slice(3, 6).every(r => r.text.includes('第 ')),
      JSON.stringify({ segments: v2Cover.segments, rows: v2Cover.rows.map(r => r.text) }), '真实结果面板');
    await page.locator('#again').click();
    await page.waitForTimeout(80);
    const v2Again = await st(page);
    add(`${tag} v2 完赛再跑保持版本`, ['count', 'race'].includes(v2Again.phase) && v2Again.rule === 2 &&
      v2Again.trialKey === 'nightshift-trial-v2-port' && near(v2Again.trialBest, v2Cover.time, 1e-6),
      JSON.stringify({ phase: v2Again.phase, rule: v2Again.rule, best: v2Again.trialBest }), '真实按钮');
    await exitViaButton(page);
    const v2Home = await st(page);
    add(`${tag} 返回首页恢复 v2 预览`, v2Home.phase === 'home' &&
      v2Home.previewKey === 'nightshift-trial-v2-port' && near(v2Home.trialBest, v2Cover.time, 1e-6) &&
      v2Home.trialWeather.includes('新规则'),
      JSON.stringify({ phase: v2Home.phase, key: v2Home.previewKey, best: v2Home.trialBest }), '真实按钮');

    // 3. 经典规则入口：首页更多菜单可发现、可操作，读写 v1 且不碰 v2。
    const beforeV2 = await keyVal(page, 'nightshift-trial-v2-port');
    await ev(page, 'del', 'nightshift-trial-v1-port');
    await ev(page, 'clearCache', 'nightshift-trial-v1-port');
    const layout = await openLegacy(page);
    add(`${tag} 经典入口短屏可发现可操作`, layout.expanded === 'true' && layout.visible &&
      layout.label.includes('经典规则计时') && layout.inViewport && layout.hit,
      JSON.stringify(layout), '真实按钮');
    const v1Enter = await st(page);
    add(`${tag} 经典规则计时真实入口进入 v1`, ['count', 'race'].includes(v1Enter.phase) && v1Enter.rule === 1 &&
      v1Enter.trialKey === 'nightshift-trial-v1-port' && v1Enter.trialBest === null,
      JSON.stringify({ phase: v1Enter.phase, rule: v1Enter.rule, key: v1Enter.trialKey, best: v1Enter.trialBest }), '真实按钮');
    await restartViaButton(page);
    const v1Restart = await st(page);
    add(`${tag} 经典规则暂停重开保持 v1`, ['count', 'race'].includes(v1Restart.phase) &&
      v1Restart.rule === 1 && v1Restart.trialKey === 'nightshift-trial-v1-port',
      JSON.stringify({ phase: v1Restart.phase, rule: v1Restart.rule, key: v1Restart.trialKey }), '真实按钮');
    const v1First = await ev(page, 'runLap', { speed: 78 });
    const v1FirstStored = JSON.parse(await keyVal(page, 'nightshift-trial-v1-port'));
    add(`${tag} v1 首跑写入旧键且标题为经典规则`, v1First.valid && v1First.rule === 1 &&
      near(v1FirstStored.time, v1First.time, 1e-6) && v1First.caption.includes('经典规则') &&
      v1First.result.includes('首圈完成') && (await keyVal(page, 'nightshift-trial-v2-port')) === beforeV2,
      JSON.stringify({ time: v1First.time, result: v1First.result, caption: v1First.caption }), '真实按钮+完整单圈');
    const v1Cover = await ev(page, 'runLap', { speed: 120, nitro: true });
    const v1CoverStored = JSON.parse(await keyVal(page, 'nightshift-trial-v1-port'));
    add(`${tag} v1 已有纪录可被新成绩覆盖`, v1Cover.valid && v1Cover.rule === 1 &&
      v1CoverStored.time < v1FirstStored.time && near(v1CoverStored.time, v1Cover.time, 1e-6) &&
      v1Cover.caption.includes('经典规则') && (await keyVal(page, 'nightshift-trial-v2-port')) === beforeV2,
      JSON.stringify({ before: v1FirstStored.time, after: v1CoverStored.time, result: v1Cover.result }), '真实按钮+完整单圈');
    add(`${tag} v1 影子、实时差距与三段可读`, !!v1Cover.mid && v1Cover.mid.ghost === true &&
      Number.isFinite(v1Cover.mid.delta) && v1Cover.segments.every(n => n > 0) &&
      v1Cover.segments.reduce((a, b) => a + b, 0) === v1Cover.last[0] && v1Cover.rows.length >= 6,
      JSON.stringify({ mid: v1Cover.mid, segments: v1Cover.segments }), '完整单圈');
    await page.locator('#again').click();
    await page.waitForTimeout(80);
    const v1Again = await st(page);
    add(`${tag} v1 完赛再跑保持经典规则`, ['count', 'race'].includes(v1Again.phase) &&
      v1Again.rule === 1 && v1Again.trialKey === 'nightshift-trial-v1-port' &&
      near(v1Again.trialBest, v1Cover.time, 1e-6),
      JSON.stringify({ phase: v1Again.phase, rule: v1Again.rule, best: v1Again.trialBest }), '真实按钮');
    await exitViaButton(page);
    const classicHome = await st(page);
    add(`${tag} 经典规则退出后首页仍恢复 v2 预览`, classicHome.phase === 'home' &&
      classicHome.previewKey === 'nightshift-trial-v2-port' && near(classicHome.trialBest, v2Cover.time, 1e-6) &&
      classicHome.trialWeather.includes('新规则'),
      JSON.stringify({ phase: classicHome.phase, key: classicHome.previewKey, best: classicHome.trialBest }), '真实按钮');

    // 4. 天气、固定地图、随机地图：v2 预览与经典入口分别读对应键。
    await page.locator('#weather').click();
    await page.locator('#weather').click();
    const rainV2 = await st(page);
    add(`${tag} 天气切换首页读 v2 雨战纪录`, rainV2.climate === 'rain' &&
      rainV2.previewKey === 'nightshift-trial-v2-port-weather-rain' && near(rainV2.trialBest, 94.4, 1e-6) &&
      rainV2.trialWeather.includes('新规则'),
      JSON.stringify({ climate: rainV2.climate, key: rainV2.previewKey, time: rainV2.trialBest }), '真实按钮');
    await openLegacy(page);
    const rainV1 = await st(page);
    add(`${tag} 经典入口读 v1 雨战旧纪录与影子`, rainV1.rule === 1 &&
      rainV1.trialKey === 'nightshift-trial-v1-port-weather-rain' && near(rainV1.trialBest, 63.3, 1e-6) && rainV1.trialValid,
      JSON.stringify({ rule: rainV1.rule, key: rainV1.trialKey, time: rainV1.trialBest }), '真实按钮');
    await exitViaButton(page);

    await page.locator('#next').click();
    const bayV2 = await st(page);
    add(`${tag} 切换地图首页读 v2 海湾纪录`, bayV2.courseId === 'bay' &&
      bayV2.previewKey === 'nightshift-trial-v2-bay' && near(bayV2.trialBest, 96.6, 1e-6) && bayV2.trialBest !== 65.5,
      JSON.stringify({ id: bayV2.courseId, key: bayV2.previewKey, time: bayV2.trialBest }), '真实按钮');
    await openLegacy(page);
    const bayV1 = await st(page);
    add(`${tag} 经典入口读 v1 海湾旧纪录与影子`, bayV1.rule === 1 &&
      bayV1.trialKey === 'nightshift-trial-v1-bay' && near(bayV1.trialBest, 65.5, 1e-6) && bayV1.trialValid,
      JSON.stringify({ rule: bayV1.rule, key: bayV1.trialKey, time: bayV1.trialBest }), '真实按钮');
    await exitViaButton(page);
    await page.locator('#prev').click();
    const backPort = await st(page);
    add(`${tag} 返回夜港仍读 v2 晴/雨对应纪录`, backPort.courseId === 'port' &&
      backPort.previewKey === 'nightshift-trial-v2-port-weather-rain' && near(backPort.trialBest, 94.4, 1e-6),
      JSON.stringify({ id: backPort.courseId, key: backPort.previewKey, time: backPort.trialBest }), '真实按钮');

    for (const [code, v2Time, v1Time] of [['R1-0000001', 98.8, 67.7], ['R1-0000002', 100.1, 69.9]]) {
      await page.locator('#mapBook').click();
      await page.locator('#routeInput').fill(code);
      await page.locator('#importRoute').click();
      await page.waitForTimeout(100);
      const rv2 = await st(page);
      add(`${tag} 随机赛道 ${code} 首页读 v2`, rv2.courseCode === code &&
        rv2.previewKey === 'nightshift-trial-v2-random-' + code && near(rv2.trialBest, v2Time, 1e-6) &&
        rv2.trialBest !== v1Time,
        JSON.stringify({ code: rv2.courseCode, key: rv2.previewKey, time: rv2.trialBest }), '真实按钮');
      await openLegacy(page);
      const rv1 = await st(page);
      add(`${tag} 随机赛道 ${code} 经典入口读 v1`, rv1.rule === 1 &&
        rv1.trialKey === 'nightshift-trial-v1-random-' + code && near(rv1.trialBest, v1Time, 1e-6),
        JSON.stringify({ rule: rv1.rule, key: rv1.trialKey, time: rv1.trialBest }), '真实按钮');
      await exitViaButton(page);
    }

    // 5. 每日挑战：真实 UI，版本固定 v1，回调不写 v2。
    const dailyV2Before = await keyVal(page, 'nightshift-trial-v2-random-R1-0000001');
    await page.locator('#dailyButton').click();
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, { timeout: 15000 });
    await page.locator('#dailyStart').click();
    await page.waitForTimeout(150);
    const dailyEnter = await ev(page, 'captureDaily');
    const dailyState = await st(page);
    add(`${tag} 每日挑战始终使用 v1 纪录键`, dailyEnter.rule === 1 &&
      dailyEnter.key === 'nightshift-trial-v1-random-R1-0000001' && dailyState.daily === true &&
      near(dailyState.trialBest, 67.7, 1e-6),
      JSON.stringify({ rule: dailyEnter.rule, key: dailyEnter.key, time: dailyState.trialBest }), '真实按钮');
    const dailyLap = await ev(page, 'runLap', { speed: 78 });
    const dailyCallback = await ev(page, 'dailyResult');
    add(`${tag} 每日挑战成绩回调完整且不进入 v2`, dailyCallback &&
      Number.isFinite(dailyCallback.timeMs) && dailyCallback.mapCode === 'R1-0000001' &&
      Array.isArray(dailyCallback.samples) && dailyCallback.samples.length === dailyLap.len &&
      (await keyVal(page, 'nightshift-trial-v2-random-R1-0000001')) === dailyV2Before &&
      dailyLap.caption.includes('每日挑战'),
      JSON.stringify({ timeMs: dailyCallback?.timeMs, samples: dailyCallback?.samples?.length, caption: dailyLap.caption }), '真实按钮+回调探针');
    await exitViaButton(page);
    const afterDaily = await st(page);
    add(`${tag} 每日退出恢复首页 v2 预览`, afterDaily.phase === 'home' && !afterDaily.daily &&
      afterDaily.previewKey === 'nightshift-trial-v2-random-R1-0000001' && near(afterDaily.trialBest, 98.8, 1e-6),
      JSON.stringify({ phase: afterDaily.phase, key: afterDaily.previewKey, best: afterDaily.trialBest }), '真实按钮');

    // 6. 旧杯赛、普通竞速与旧纪录键保持正常。
    const legacyRecordBefore = await keyVal(page, 'nightshift-record-v1-weather-auto-standard-6');
    const cupBefore = await keyVal(page, 'nightshift-cup-v1-3');
    await page.locator('#cupButton').click();
    await page.locator('#miniCup').click();
    await page.locator('#cupRace').click();
    await page.waitForTimeout(100);
    const cup = await st(page);
    add(`${tag} 旧杯赛入口保持 v1 且可读旧存档`, cup.cupValid === true && cup.rule === 1 && cup.career !== null &&
      ['count', 'race'].includes(cup.phase),
      JSON.stringify({ cup: cup.cupValid, rule: cup.rule, phase: cup.phase, career: cup.career }), '真实按钮');
    await exitViaButton(page);
    await page.locator('#start').click();
    await page.waitForTimeout(80);
    const race = await st(page);
    add(`${tag} 普通竞速不切入 v2 且旧纪录键正常`, race.trial === false && race.rule === 1 &&
      race.recordKey.startsWith('nightshift-record-v1-random-R1-0000001-weather-') && race.recordKey.includes('-standard-') &&
      (await keyVal(page, 'nightshift-cup-v1-3')) === cupBefore &&
      (await keyVal(page, 'nightshift-record-v1-weather-auto-standard-6')) === legacyRecordBefore,
      JSON.stringify({ trial: race.trial, rule: race.rule, recordKey: race.recordKey }), '真实按钮');
    await exitViaButton(page);

    // 7. 云快照：收集、摘要、完整差异、大小估算；真实按钮恢复/撤销/刷新。
    if (!loggedIn) {
      await openAccount(page);
      await page.locator('#acIdentity').fill('10098');
      await page.locator('#acCode').fill('synth-code');
      await page.locator('#acLogin').click();
      await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('登录成功'), null, { timeout: 10000 });
      add(`${tag} 未登录态经真实登录进入云存档面板`, (await st(page)).loggedIn, '登录成功', '真实按钮');
    }
    const cloud = await ev(page, 'buildCloudPayload');
    await page.evaluate(p => { window.__cloudPayload = p; window.__cloudVersion = 7; }, cloud);
    await openAccount(page);
    await page.locator('#acRefreshSync').click();
    await page.waitForFunction(() => document.getElementById('acCloudSummary').textContent.includes('计时'), null, { timeout: 10000 });
    const summaryUi = await st(page);
    add(`${tag} 账号面板摘要可见`, summaryUi.localSummaryText.includes('计时') &&
      summaryUi.cloudSummaryText.includes('计时'),
      JSON.stringify({ local: summaryUi.localSummaryText, cloud: summaryUi.cloudSummaryText }), '真实页面');
    const snap = await ev(page, 'collect');
    const snapKeys = Object.keys(snap.data);
    const v1Keys = snapKeys.filter(k => k.startsWith('nightshift-trial-v1-'));
    const v2Keys = snapKeys.filter(k => k.startsWith('nightshift-trial-v2-'));
    add(`${tag} 云快照收集新旧计时键并排除身份与本地状态`, v1Keys.length > 0 && v2Keys.length > 0 &&
      !snapKeys.some(k => ['nightshift-account-session', 'nightshift-account-profile', 'nightshift-daily-player',
        'nightshift-daily-queue-v1', 'nightshift-save-backup-v1', 'nightshift-save-meta-v1', '__a5_entry_probe', '__a5_entry_boot'].includes(k)),
      JSON.stringify({ v1: v1Keys.length, v2: v2Keys.length, total: snapKeys.length }), '注入探针');
    const ls = await ev(page, 'localSummary'), cs = await ev(page, 'cloudSummary', snap);
    add(`${tag} 本机与云端摘要统计 v1+v2 计时键`, ls.trials === cs.trials &&
      Number(ls.trials) === v1Keys.length + v2Keys.length && ls.records === cs.records,
      JSON.stringify({ local: ls, cloud: cs }), '注入探针');
    const same = await ev(page, 'fullDiff', snap, snap);
    const changedPayload = { format: snap.format, data: { ...snap.data, [v2Keys[0]]: 'changed-v2' } };
    const diff = await ev(page, 'fullDiff', snap, changedPayload);
    add(`${tag} 完整差异比较识别 v2 键变化`, same?.same === true && diff?.diff.includes(v2Keys[0]),
      JSON.stringify({ same: same?.same, diff: diff?.diff }), '注入探针');
    const snapSize = await page.evaluate(s => ({
      chars: JSON.stringify(s).length,
      bytes: new TextEncoder().encode(JSON.stringify(s)).length,
    }), snap);

    const [k1, k2, extra] = cloud.currentKeys;
    const pre1 = await keyVal(page, k1), pre2 = await keyVal(page, k2);
    const identityBefore = {
      session: await keyVal(page, 'nightshift-account-session'),
      profile: await keyVal(page, 'nightshift-account-profile'),
      guest: await keyVal(page, 'nightshift-daily-player'),
      queue: await keyVal(page, 'nightshift-daily-queue-v1'),
    };
    await page.evaluate(() => { document.getElementById('accountNote').textContent = ''; });
    await page.locator('#acRestore').click();
    await confirmDialog(page);
    await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已恢复云端存档'), null, { timeout: 10000 });
    const restored = { v1: await keyVal(page, k1), v2: await keyVal(page, k2), extra: await keyVal(page, extra) };
    add(`${tag} 真实恢复写入云端 v1+v2 与新增 v2 键`,
      restored.v1 === cloud.data[k1] && restored.v2 === cloud.data[k2] && restored.extra === cloud.data[extra],
      JSON.stringify({ v1: restored.v1 === cloud.data[k1], v2: restored.v2 === cloud.data[k2], extra: !!restored.extra }), '真实按钮');
    await ev(page, 'clearAllCache');
    const previewRestored = await ev(page, 'preview', 2);
    add(`${tag} 恢复后 v2 预览读取云端新值`, near(previewRestored.trialBest, 72.234, 1e-6) && previewRestored.trialValid,
      JSON.stringify({ time: previewRestored.trialBest, valid: previewRestored.trialValid }), '真实按钮+预览探针');
    const identityAfterRestore = {
      session: await keyVal(page, 'nightshift-account-session'),
      profile: await keyVal(page, 'nightshift-account-profile'),
      guest: await keyVal(page, 'nightshift-daily-player'),
      queue: await keyVal(page, 'nightshift-daily-queue-v1'),
    };
    add(`${tag} 恢复不改变身份与游客队列`,
      JSON.stringify(identityAfterRestore) === JSON.stringify(identityBefore),
      JSON.stringify(identityAfterRestore), '注入探针');
    await page.evaluate(() => { document.getElementById('accountNote').textContent = ''; });
    await page.locator('#acUndo').click();
    await confirmDialog(page);
    await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已撤销恢复'), null, { timeout: 10000 });
    const undone = { v1: await keyVal(page, k1), v2: await keyVal(page, k2), extra: await keyVal(page, extra) };
    add(`${tag} 真实撤销移除恢复引入的 v2 键并还原 v1+v2`,
      undone.v1 === pre1 && undone.v2 === pre2 && undone.extra === null,
      JSON.stringify({ v1: undone.v1 === pre1, v2: undone.v2 === pre2, extra: undone.extra }), '真实按钮');
    add(`${tag} 撤销不改变身份与游客队列`,
      JSON.stringify({
        session: await keyVal(page, 'nightshift-account-session'), profile: await keyVal(page, 'nightshift-account-profile'),
        guest: await keyVal(page, 'nightshift-daily-player'), queue: await keyVal(page, 'nightshift-daily-queue-v1'),
      }) === JSON.stringify(identityBefore), '身份未变', '注入探针');
    // 撤销成功后产品会收起刷新栏；测试临时展开以走真实刷新按钮，不断言该栏保持可见。
    await page.evaluate(() => { document.getElementById('acUndoFoot').hidden = false; });
    await page.locator('#acRefresh').click();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForFunction(() => window.__probeReady, { timeout: 20000 });
    await page.waitForFunction(() => window.__probe.ready(), { timeout: 20000 });
    const afterRefresh = await st(page);
    add(`${tag} 刷新后游戏缓存读取撤销后的 v2 纪录`, near(afterRefresh.trialBest, v2CoverStored.time, 1e-6) &&
      afterRefresh.trialValid && afterRefresh.previewKey === 'nightshift-trial-v2-port' &&
      afterRefresh.trialWeather.includes('新规则'),
      JSON.stringify({ time: afterRefresh.trialBest, valid: afterRefresh.trialValid, key: afterRefresh.previewKey }), '真实按钮');

    if (screenshots && vp.name === '横屏776x402') {
      await openAccount(page);
      await page.screenshot({ path: path.join(OUT, `entry-${loggedIn ? 'login' : 'guest'}-landscape-account.png`) });
    }
    const calls = await ev(page, 'rpc');
    add(`${tag} 模拟 SDK 未见成绩提交或云覆盖写入`,
      !calls.some(c => ['submit_result', 'save_upload'].includes(c.name)),
      JSON.stringify(calls.map(c => c.name)), '模拟SDK');
    add(`${tag} 无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
    return { snapSize, v1Keys: v1Keys.length, v2Keys: v2Keys.length };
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
  const sizeSamples = [];
  const one = process.argv.includes('--one');
  try {
    for (const vp of (one ? VIEWPORTS.slice(0, 1) : VIEWPORTS)) {
      for (const loggedIn of (one ? [false] : [false, true])) {
        const sample = await verifyCombo(browser, vp, loggedIn, !one);
        sizeSamples.push({ viewport: vp.name, login: loggedIn, ...sample.snapSize,
          trialKeys: { v1: sample.v1Keys, v2: sample.v2Keys } });
      }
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
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录（未登录经真实登录按钮进入云面板）',
      platformSnapshotLimitVerified: false,
      platformSnapshotLimitNote: '仅使用本地合成快照估算体积；未查询平台实际 payload 上限、版本保留容量、资源点或跨设备真实同步。',
    },
    summary, sizeSamples, results,
  };
  fs.writeFileSync(path.join(OUT, 'a5-trial-entry-browser-report.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  console.log('合成快照体积样本：' + JSON.stringify(sizeSamples));
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
