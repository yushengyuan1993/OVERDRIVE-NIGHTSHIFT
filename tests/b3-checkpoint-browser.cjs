// B3 检查点续时赛：离线隔离页 + 模拟 SDK + 合成存档，桌面 Chrome 模拟移动端与 PC。
// 真实页面入口/按钮/键盘/CDP 触点负责交互与连续驾驶；注入探针负责读取内部状态、布置插值边界与统计结算。
// 不访问线上，不读写真实玩家数据，不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/b3-checkpoint');
const SYNTH = { token: 'SYNTH-B3CP-10007', no: 10007, user: 'b3_checkpoint' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'save_upload', 'save_download', 'claim_entry', 'recovery_reset', 'account_set_password'];
const CLOUD_OVERWRITE = ['save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__finishCalls=0;
const __origFinish=finish;
finish=function(){window.__finishCalls++;return __origFinish.apply(null,arguments)};
window.__rewardCalls={rewardRace:0,raceResult:0,timeTrialResult:0,scoreRound:0};
for(const name of Object.keys(window.__rewardCalls)){
  const orig=eval(name);
  eval(name+'=function(){window.__rewardCalls.'+name+'++;return orig.apply(null,arguments)}');
}
const __origText=text;
text=function(v){if(window.__captureText)window.__captureText.push(String(v));return __origText.apply(null,arguments)};
window.__probe={
  state(){
    return {
      phase,mode:course.open?'descent':checkpointRun?'checkpoint':pursuit?'pursuit':elimination?'elimination':'race',
      courseId:course.id,courseName:course.name,open:!!course.open,
      L,LAPS,elapsed,timeLeft,hero:{d:hero.d,x:hero.x,v:hero.v,finish:hero.finish},rank,
      cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
      checkpoint:checkpointRun?{config:checkpointRun.config,points:checkpointRun.points,remaining:checkpointRun.remaining,bonus:checkpointRun.bonus,next:checkpointRun.next,result:checkpointRun.result}:null,
      pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
      keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
      trial:!!trial,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
      preferred:activeTrialRule,trialBest:trialBest?trialBest.time:null,
      climate:selections.get(course.id),view,scale3D,reduced:!!reduced.matches,
      finishCalls:window.__finishCalls,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),
      msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      hudText:this.hud().join(' | '),
      gate:this.gateInfo(),
      skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,modesOpen:$('modes').open,
      loggedIn:!document.getElementById('accountLoggedIn').hidden,
      profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
      drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
      gap:cars[1]?cars[1].d-hero.d:0,
    };
  },
  layout(sel){
    const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const hit=document.elementFromPoint(cx,cy);
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2,hit2=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,300),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit2===el||el.contains(hit2)),
      hit:hit===el||el.contains(hit),font:cs.fontSize,color:cs.color,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,overflowY:cs.overflowY,
      open:el.open===true,hidden:el.hidden,attrs:Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]))};
  },
  hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
  // 真实 drawCheckpointGate 的屏幕投影与文字标签，验证标记可见且不遮挡 HUD 区。
  gateInfo(){
    if(!checkpointRun||checkpointRun.next>=checkpointRun.points.length)return {vis:false};
    const d=checkpointRun.points[checkpointRun.next]-hero.d;
    if(d<=0||d>200)return {vis:false,distance:+d.toFixed(1)};
    const a=at(checkpointRun.points[checkpointRun.next]);
    const p=[project(point(a,-9.5,.2)),project(point(a,-9.5,6.6)),project(point(a,9.5,6.6)),project(point(a,9.5,.2))];
    window.__captureText=[];let texts=[];
    try{camera();telemetry()}finally{texts=window.__captureText;window.__captureText=null}
    const label=texts.filter(t=>t==='检查点').length;
    const inFront=p.every(v=>v[2]>3);
    const onScreen=inFront&&p.every(v=>v[0]>=0&&v[0]<=W&&v[1]>=0&&v[1]<=H);
    const cx=p.reduce((s,v)=>s+v[0],0)/4,cy=p.reduce((s,v)=>s+v[1],0)/4;
    const narrow=W<660,low=H<535,mini=sideHud||narrow||low||touch&&W<950;
    const m=Math.max(safeLeft,mini?16:30),offset=Math.max(0,safeTop-10),hudTop=(mini?35:52)+offset;
    const hudBox={x0:m-6,y0:hudTop-36,x1:m+230,y1:hudTop+(mini?32:42)};
    const overlapsHud=onScreen&&cx>=hudBox.x0&&cx<=hudBox.x1&&cy>=hudBox.y0&&cy<=hudBox.y1;
    return {vis:!!label&&onScreen,label,distance:+d.toFixed(1),onScreen,inFront,overlapsHud,
      center:[+cx.toFixed(1),+cy.toFixed(1)],vertices:p.map(v=>[+v[0].toFixed(1),+v[1].toFixed(1)]),W,H,hudBox};
  },
  step(sec,dt=1/60){const n=Math.max(1,Math.round(sec/dt));for(let i=0;i<n;i++)update(dt);return this.state()},
  steerHint(){
    const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k;
    let dir=0;
    if(Math.abs(kNow)>.0045)dir=Math.sign(kNow);
    else if(Math.abs(k)>.0028)dir=Math.sign(k);
    else if(hero.x>1.6)dir=-1;
    else if(hero.x<-1.6)dir=1;
    return {dir,d:hero.d,x:hero.x,v:hero.v,elapsed,phase,finish:hero.finish,k,kNow};
  },
  // 探针布置插值边界：pure 用真实判定核心精确等刻；engine 用真实 simulate()/update() 复现。
  boundary(kind){
    const dt=1/120,statsNow=()=>[...$('stats').querySelectorAll('.row')].map(r=>r.textContent);
    const setup=()=>{resetRace(false,TRIAL_RULE_V1,'checkpoint');phase='race';elapsed=0;acc=0;window.__finishCalls=0;keys.clear();held.clear()};
    const hudAt=()=>this.hud().join(' | ');
    if(kind==='exactCheckpoint'||kind==='timeoutBeforeCheckpoint'||kind==='multiSameStep'){
      const cases={
        exactCheckpoint:{remaining:.5,move:{from:20,to:30},dt:1,start:0},
        timeoutBeforeCheckpoint:{remaining:.49,move:{from:20,to:30},dt:1,start:0},
        multiSameStep:{remaining:2,move:{from:20,to:55},dt:1,start:0},
      };
      const c=cases[kind],s=createCheckpointRace(100,[25,50,75],c.remaining,7);
      advanceCheckpointRace(s,c.move,c.start,c.dt);
      const after={next:s.next,remaining:s.remaining,result:s.result?{...s.result}:null};
      if(kind==='multiSameStep')advanceCheckpointRace(s,{from:55,to:55},1,1);
      return {kind,pure:after,repeatNext:s.next,repeatRemaining:s.remaining};
    }
    if(kind==='exactFinish'||kind==='timeoutBeforeFinish'){
      const cases={exactFinish:{remaining:.5,expect:'finished'},timeoutBeforeFinish:{remaining:.49,expect:'timeout'}};
      const c=cases[kind],s=createCheckpointRace(100,[25,50,75],c.remaining,7);
      s.next=3;advanceCheckpointRace(s,{from:90,to:110},10,1);
      return {kind,pure:{next:s.next,remaining:s.remaining,result:s.result}};
    }
    if(kind==='engineCheckpointExact'||kind==='engineCheckpointEarly'){
      setup();hero.d=checkpointRun.points[0]-.2;hero.v=80;hero.x=0;checkpointRun.remaining=100;
      const was=hero.d;simulate(dt);const to=hero.d;const event=dt*(checkpointRun.points[0]-was)/(to-was);
      setup();hero.d=was;hero.v=80;hero.x=0;checkpointRun.remaining=event+(kind==='engineCheckpointExact'?1e-9:-1e-5);
      simulate(dt);const hud=hudAt();update(dt);
      return {kind,event,result:checkpointRun.result?{...checkpointRun.result}:null,next:checkpointRun.next,
        remaining:checkpointRun.remaining,heroFinish:hero.finish,finishCalls:window.__finishCalls,
        hud,msg,resultText:$('result').textContent,stats:statsNow(),phase,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls))};
    }
    if(kind==='timeoutThenCrossFinish'){
      setup();checkpointRun.next=3;checkpointRun.remaining=.0001;hero.d=L-.1;hero.v=80;hero.x=0;
      simulate(dt);const res=checkpointRun.result?{...checkpointRun.result}:null;
      const snap={lapTimes:lapTimes.slice(),events:events.slice(),heroFinish:hero.finish,heroD:hero.d,heroV:hero.v};
      update(dt);
      return {kind,result:res,snap,finishCalls:window.__finishCalls,phase,resultText:$('result').textContent,stats:statsNow()};
    }
    if(kind==='pursuitSameStepRivalEarlier'){
      resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';elapsed=0;acc=0;window.__finishCalls=0;
      hero.d=L-.3;cars[1].d=L-.1;hero.v=cars[1].v=80;hero.x=-4;cars[1].x=4;
      simulate(dt);const snap={heroD:hero.d,heroFinish:hero.finish,lapTimes:lapTimes.slice(),events:events.slice(),result:pursuit.result?{...pursuit.result}:null};
      update(dt);
      return {kind,snap,L,finishCalls:window.__finishCalls,phase,resultText:$('result').textContent,stats:statsNow()};
    }
    throw new Error('unknown boundary '+kind);
  },
  finishOnceCheck(){
    const before=window.__finishCalls;
    update(.05);update(.05);update(.05);
    return {before,after:window.__finishCalls,phase};
  },
  skipPrep(){
    resetRace(false,TRIAL_RULE_V1,'checkpoint');phase='race';elapsed=0;acc=0;window.__finishCalls=0;
    checkpointRun.next=3;checkpointRun.remaining=2;hero.d=L-.1;hero.v=80;hero.x=0;
    simulate(1/120);update(1/120);
    return {phase,skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,finishCalls:window.__finishCalls,result:checkpointRun.result};
  },
  setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});return reduced.matches},
  snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden},
  home(){home()},
  background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
  foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))},
  captureDaily(){
    if(!dailyRun||typeof dailyRun.callback!=='function')return null;
    window.__dailyResult=null;const cb=dailyRun.callback;dailyRun.callback=r=>{window.__dailyResult=r;cb(r)};
    return {rule:activeTrialRule,key:trialKey(activeTrialRule),daily:!!dailyRun};
  },
  runLap(){
    if(!trial)throw new Error('runLap requires trial');
    phase='race';keys.clear();held.clear();hero.d=0;hero.x=0;hero.v=78;hero.dx=0;hero.finish=0;elapsed=0;
    while(!hero.finish&&elapsed<300)simulate(1/120);
    if(!hero.finish)throw new Error('lap not finished');
    finish();
    return {time:hero.finish,rule:activeTrialRule,key:trialKey(activeTrialRule),caption:$('caption').textContent,callback:window.__dailyResult||null};
  },
  eliminationRound(){
    resetRace(false,TRIAL_RULE_V1,'elimination');phase='race';elapsed=0;const counts=[elimination.active.size];
    for(let r=1;r<=5;r++){
      const active=[...elimination.active].sort((a,b)=>a-b),loser=active[active.length-1];
      for(const c of cars)if(!c.eliminated){c.d=r*L-(c.id===loser?10:.15);c.v=80;c.x=c.id*3-7.5}
      simulate(1/120);counts.push(elimination.active.size);
    }
    const result=elimination.result;update(0);return {counts,result,phase};
  },
  pursuitStartProbe(){
    resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';
    return {mode:pursuit?'pursuit':'race',cars:cars.length,carD:cars.map(c=>c.d),L,LAPS,config:pursuit?.config};
  },
  descentStartProbe(){
    resetRace(false,TRIAL_RULE_V1,'descent');phase='race';
    return {mode:course.open?'descent':'race',cars:cars.length,L,LAPS,session:descentSession};
  },
  seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
  seriesInfo(){const saved=seasons.get(3);return {open:$('series').open,title:$('cupTitle').textContent,info:$('cupInfo').textContent,race:$('cupRace').textContent,boardSize,savedRounds:saved?.rounds?.length??0,nextIndex:stageIndex(saved||{start:5,size:3},saved?.rounds?.length||0)}}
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
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'b3_checkpoint' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
        if (name === 'claim_entry') return { data: { token: 'local-b3cp-token' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        if (name === 'save_upload') return { data: { status: 'OK', version: 9 } };
        return { data: null };
      }
    }
  }) };
}

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '真实页面按钮' });
}
const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
const st = page => ev(page, 'state');
const near = (a, b, eps) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < eps;

function baseSave(loggedIn) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
    'nightshift-garage-v1': JSON.stringify({ owned: [], equipped: [0, 0, 0] }),
    'nightshift-favorites-v1': JSON.stringify(['port', 'ice']),
    'nightshift-daily-player': 'B3CP-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-b3cp-1', challenge_id: 1, created_at: Date.now() }]),
  };
  if (loggedIn) {
    save['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    save['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.user });
  }
  return save;
}

async function makePage(browser, vp, loggedIn, opts = {}) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h },
    reducedMotion: opts.reducedMotion || 'reduce',
  });
  const save = baseSave(loggedIn);
  await ctx.addInitScript(({ token, save }) => {
    window.__synthToken = token;
    if (localStorage.getItem('__b3cp_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__b3cp_boot', '1');
    }
  }, { token: SYNTH.token, save });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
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
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs };
}

async function openModes(page) {
  if (await page.evaluate(() => document.getElementById('modes').open)) return;
  await page.locator('#moreModes').click();
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
  await page.waitForTimeout(40);
}
async function cdpTap(cdp, page, sel) {
  const pt = await page.evaluate(s => {
    const el = document.querySelector(s); if (!el) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (!pt) return null;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 21, radiusX: 6, radiusY: 6, force: 1 }] });
  await page.waitForTimeout(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(80);
  return pt;
}
async function exitRace(page) {
  const s = await st(page);
  if (s.phase === 'home') return;
  if (s.phase === 'finish' || s.panelOpen) await page.locator('#exit').click();
  else {
    if (s.phase === 'count' || s.phase === 'race') await page.locator('#pause').click();
    await page.locator('#exit').click();
  }
  await page.waitForTimeout(50);
}
async function startCheckpoint(page, cdp, vp) {
  await openModes(page);
  if (vp.touch) await cdpTap(cdp, page, '#checkpointStart');
  else await page.locator('#checkpointStart').click();
  await page.waitForTimeout(60);
}

async function driveCheckpoint(page, { assisted = true, maxBatches = 600, batch = 8, dt = 1 / 60, shotAtGate = null } = {}) {
  let direction = 0, pressed = new Set(), samples = [], hudSamples = [], gateHits = [], gateShot = false;
  const setDir = async dir => {
    if (dir === direction) return;
    const opp = dir > 0 ? 'ArrowLeft' : 'ArrowRight', want = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
    if (dir === 0) { for (const d of [...pressed]) await page.keyboard.up(d); pressed.clear(); }
    else {
      if (pressed.has(opp)) { await page.keyboard.up(opp); pressed.delete(opp); }
      if (!pressed.has(want)) { await page.keyboard.down(want); pressed.add(want); }
    }
    direction = dir;
  };
  try {
    if (assisted) await page.keyboard.down('ArrowUp');
    for (let i = 0; i < maxBatches; i++) {
      const h = await ev(page, 'steerHint');
      if (h.phase === 'finish') break;
      if (h.phase === 'count') { await ev(page, 'step', batch * dt, dt); continue; }
      if (h.phase === 'race' && assisted) await setDir(h.dir);
      const s = await ev(page, 'step', batch * dt, dt);
      if (i % 4 === 0) {
        samples.push({ d: +s.hero.d.toFixed(1), x: +s.hero.x.toFixed(2), remaining: +s.checkpoint.remaining.toFixed(3), next: s.checkpoint.next, t: +s.elapsed.toFixed(2), impacts: s.drive.impacts });
        hudSamples.push({ remaining: s.checkpoint.remaining, next: s.checkpoint.next, points: s.checkpoint.points, d: s.hero.d, L: s.L, hud: s.hudText });
      }
      if (s.gate?.vis) {
        gateHits.push({ next: s.checkpoint.next, d: +s.hero.d.toFixed(1), center: s.gate.center, overlapsHud: s.gate.overlapsHud });
        if (shotAtGate && !gateShot) { await page.screenshot({ path: shotAtGate }); gateShot = true; }
      }
      if (s.phase === 'finish') break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    if (assisted) await page.keyboard.up('ArrowUp');
  }
  return { state: await st(page), samples, hudSamples, gateHits };
}

const hudMatches = (s) => {
  const cp = s.checkpoint || s;
  const m = s.hud.match(/剩余\s*([\d.]+)\s*秒/);
  const target = cp.next < 3
    ? `检查点 ${cp.next + 1}/3 · ${Math.ceil(cp.points[cp.next] - s.d)} m`
    : `终点 · ${Math.ceil(s.L - s.d)} m`;
  return !!m && Math.abs(Number(m[1]) - Number(cp.remaining.toFixed(1))) < 0.051 && s.hud.includes(target);
};

// 1. 入口、规则预览、布局与真实开赛
async function verifyEntry(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 续时入口 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const boot = await st(page);
    add(`${tag} 合成账号与旧档就绪`, boot.loggedIn === loggedIn && (!loggedIn || boot.profile?.account_no === 10007) && boot.courseId === 'port' && boot.phase === 'home',
      JSON.stringify({ loggedIn: boot.loggedIn, no: boot.profile?.account_no, course: boot.courseId, phase: boot.phase }), '合成上下文');
    const more = await ev(page, 'layout', '#moreModes');
    add(`${tag} 首页更多赛制入口可达`, more.found && more.visible && more.reachable, JSON.stringify(more.rect), 'DOM 几何');
    await openModes(page);
    const dialog = await ev(page, 'layout', '#modes');
    const close = await ev(page, 'layout', '#modesClose');
    const title = await ev(page, 'layout', '#modesTitle');
    const start = await ev(page, 'layout', '#checkpointStart');
    const text = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ').trim();
    if (vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3cp-guest-portrait-modes.png') });
    if (vp.name === '横屏776x402' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3cp-guest-landscape-modes.png') });
    const tr = title.rect, cr = close.rect;
    const overlap = !(tr.x + tr.w <= cr.x || cr.x + cr.w <= tr.x || tr.y + tr.h <= cr.y || cr.y + cr.h <= tr.y);
    add(`${tag} 赛制面板标题单行、关闭按钮 44×44 不重叠`, tr.h <= 40 && title.text === '更多赛制' && cr.w >= 40 && cr.w <= 50 && cr.h >= 40 && cr.h <= 50 && !overlap,
      JSON.stringify({ title: tr, close: cr, overlap }), 'DOM 几何');
    add(`${tag} 续时入口含地图/预计时长/胜利条件/重试说明`,
      start.found && start.visible && start.reachable && start.text.includes('开始续时挑战') &&
      text.includes('检查点续时') && text.includes('夜港高架') && text.includes('约 25–35 秒') &&
      text.includes('初始 9 秒') && text.includes('每过一个检查点增加 7 秒') &&
      text.includes('在时间耗尽前到达终点') && text.includes('失败后可以重试'),
      JSON.stringify({ start, modesText: text.slice(0, 480) }), '真实文本+DOM 几何');
    add(`${tag} 面板可滚动且按钮可达、关闭按钮触控可点`,
      dialog.found && dialog.open && start.reachable && close.reachable &&
      (vp.name !== '横屏776x402' || dialog.scrollHeight >= dialog.clientHeight),
      JSON.stringify({ dialog: { scrollHeight: dialog.scrollHeight, clientHeight: dialog.clientHeight, overflowY: dialog.overflowY }, start: start.rect, close: close.rect }), 'DOM 几何');
    const snapBefore = await ev(page, 'snapshot');
    const writeBefore = (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length;
    await startCheckpoint(page, cdp, vp);
    const entered = await st(page);
    const cp = entered.checkpoint;
    add(`${tag} 真实入口开赛、单车 9 秒起步与三点各续 7 秒`,
      ['count', 'race'].includes(entered.phase) && entered.mode === 'checkpoint' && entered.courseId === 'port' &&
      entered.LAPS === 1 && entered.cars === 1 && entered.carD[0] === 0 &&
      cp?.config?.mode === 'checkpoint' && cp.config.participants?.length === 1 && cp.config.distance === entered.L &&
      near(cp.remaining, 9, 1e-9) && cp.bonus === 7 && cp.next === 0 && cp.result === null &&
      cp.points.length === 3 && near(cp.points[0], entered.L * .25, 1e-6) && near(cp.points[1], entered.L * .5, 1e-6) && near(cp.points[2], entered.L * .75, 1e-6),
      JSON.stringify({ phase: entered.phase, mode: entered.mode, L: entered.L, LAPS: entered.LAPS, cars: entered.cars, checkpoint: cp }), '真实按钮/CDP触点+探针');
    const launched = await ev(page, 'step', 3.6, 1 / 60);
    add(`${tag} 倒计时结束后开跑、HUD 显示剩余时间与下一目标`,
      launched.phase === 'race' && launched.hero.v > 1 && launched.hero.d > 0 &&
      launched.checkpoint.remaining < 9 && launched.checkpoint.remaining > 5 &&
      launched.hudText.includes('剩余 ' + launched.checkpoint.remaining.toFixed(1) + ' 秒') &&
      launched.hudText.includes('检查点 1/3 · ' + Math.ceil(launched.checkpoint.points[0] - launched.hero.d) + ' m'),
      JSON.stringify({ phase: launched.phase, v: launched.hero.v, remaining: launched.checkpoint.remaining, hud: launched.hudText.slice(0, 200) }), '真实主循环+HUD文本');
    add(`${tag} 入口验证不写本地存档且无云覆盖写入`,
      (await ev(page, 'snapshot')) === snapBefore && (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === writeBefore,
      JSON.stringify({ rpc: (await ev(page, 'rpc')).map(c => c.name) }), '存储快照+模拟SDK');
    add(`${tag} 入口验证无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 2. 真实入口连续驾驶（不注入位置）
async function verifyDrive(browser, vp, loggedIn, withIdleLoss) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 续时连续驾驶 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const snapBefore = await ev(page, 'snapshot');
    const writeBefore = (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length;
    await startCheckpoint(page, cdp, vp);
    const shotAtGate = (vp.name === '竖屏402x776' && !loggedIn) ? path.join(OUT, 'b3cp-guest-portrait-gate.png') : null;
    const drive = await driveCheckpoint(page, { assisted: true, shotAtGate });
    const s = drive.state, cp = s.checkpoint, L = s.L;
    const monotonic = drive.samples.every((p, i) => !i || p.d >= drive.samples[i - 1].d - 1e-6);
    const noOffRoad = drive.samples.every(p => Math.abs(p.x) <= 8.45);
    const hudOk = drive.hudSamples.every(hudMatches);
    const jumps = [];
    for (let i = 1; i < drive.samples.length; i++) {
      if (drive.samples[i].next > drive.samples[i - 1].next) {
        jumps.push(+(drive.samples[i].remaining - drive.samples[i - 1].remaining).toFixed(3));
      }
    }
    const gateOk = drive.gateHits.length > 0 && drive.gateHits.every(g => !g.overlapsHud);
    add(`${tag} 连续真实按键驾驶到终点、实际用时有效且结算一次`,
      s.phase === 'finish' && cp?.result?.reason === 'finished' && cp.result.won === true &&
      s.elapsed > 5 && s.elapsed < 120 && near(cp.result.distance, L, 1e-6) &&
      cp.next === 3 && cp.remaining > 0 && s.finishCalls === 1 && monotonic && noOffRoad && hudOk,
      JSON.stringify({ phase: s.phase, elapsed: +s.elapsed.toFixed(2), result: cp.result, next: cp.next, remaining: +cp.remaining.toFixed(2), L,
        finishCalls: s.finishCalls, monotonic, noOffRoad, badX: drive.samples.filter(p => Math.abs(p.x) > 8.45).slice(0, 4), hudOk,
        badHud: drive.hudSamples.filter(h => !hudMatches(h)).slice(0, 4), jumps, impacts: s.drive.impacts, samples: drive.samples.length }), '真实键盘+产品主循环');
    add(`${tag} 三个检查点各续 7 秒且赛道标记可见不遮挡 HUD`,
      jumps.length === 3 && jumps.every(j => j > 6.2 && j < 7.05) && gateOk,
      JSON.stringify({ jumps, gateHits: drive.gateHits.length, gateSamples: drive.gateHits.slice(0, 3) }), '真实主循环+HUD文本+投影探针');
    add(`${tag} 结算独立、不写普通纪录/生涯/杯赛/每日且结算只执行一次`,
      s.stats.some(x => x.includes('本局不计生涯奖励')) && !s.trial && !s.cup && !s.daily &&
      Object.values(s.rewardCalls).every(v => v === 0) &&
      (await ev(page, 'snapshot')) === snapBefore &&
      (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === writeBefore,
      JSON.stringify({ rewardCalls: s.rewardCalls, stats: s.stats, result: cp.result }), '奖励探针+存储快照+模拟SDK');
    if (vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3cp-guest-portrait-finish.png') });
    if (withIdleLoss) {
      await exitRace(page);
      const before2 = await ev(page, 'snapshot');
      const fc0 = (await st(page)).finishCalls;
      await startCheckpoint(page, cdp, vp);
      const idle = await driveCheckpoint(page, { assisted: false });
      const r = idle.state, icp = r.checkpoint;
      add(`${tag} 不操作连续驾驶自然超时、显示实际距离与下一目标且未伪装冲线`,
        r.phase === 'finish' && icp?.result?.reason === 'timeout' && icp.result.won === false &&
        r.hero.finish === 0 && icp.result.distance > 0 && icp.result.distance < icp.result.nextTarget &&
        icp.result.nextTarget === (icp.points[icp.next] ?? L) && near(icp.remaining, 0, 1e-9) &&
        r.finishCalls === fc0 + 1 && r.stats.some(x => x.includes('下一目标')) &&
        (await ev(page, 'snapshot')) === before2,
        JSON.stringify({ result: icp.result, heroFinish: r.hero.finish, heroD: +r.hero.d.toFixed(1), next: icp.next, L, stats: r.stats, finishCalls: r.finishCalls }), '真实键盘(无输入)+产品主循环');
      if (vp.name === '竖屏402x776') await page.screenshot({ path: path.join(OUT, 'b3cp-guest-portrait-timeout.png') });
    }
    add(`${tag} 连续驾驶无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 3. 插值边界与超时防护（探针布置，与连续驾驶明确区分）
async function verifyBoundary(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 续时边界 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const cdp = await ctx.newCDPSession(page);
    await startCheckpoint(page, cdp, vp);
    const snapBefore = await ev(page, 'snapshot');
    const L = (await st(page)).L;
    const exCp = await ev(page, 'boundary', 'exactCheckpoint');
    add(`${tag} [探针] 过点恰好超时优先过点并续时`,
      exCp.pure.next === 1 && exCp.pure.result === null && near(exCp.pure.remaining, 6.5, 1e-9),
      JSON.stringify(exCp), '插值核心');
    const earlyCp = await ev(page, 'boundary', 'timeoutBeforeCheckpoint');
    add(`${tag} [探针] 稍早超时按插值距离与下一目标结算、不领取检查点`,
      earlyCp.pure.result?.reason === 'timeout' && earlyCp.pure.next === 0 &&
      near(earlyCp.pure.result.distance, 24.9, 1e-9) && earlyCp.pure.result.nextTarget === 25 &&
      near(earlyCp.pure.remaining, 0, 1e-9),
      JSON.stringify(earlyCp), '插值核心');
    const multi = await ev(page, 'boundary', 'multiSameStep');
    add(`${tag} [探针] 同一步跨多个检查点按顺序领取且重复推进不重复加时`,
      multi.pure.next === 2 && near(multi.pure.remaining, 15, 1e-9) &&
      multi.repeatNext === 2 && near(multi.repeatRemaining, 14, 1e-9),
      JSON.stringify(multi), '插值核心');
    const exFin = await ev(page, 'boundary', 'exactFinish');
    add(`${tag} [探针] 到终点恰好超时优先完赛`,
      exFin.pure.result?.reason === 'finished' && exFin.pure.result.won === true &&
      near(exFin.pure.result.time, 10.5, 1e-9) && near(exFin.pure.result.distance, 100, 1e-9),
      JSON.stringify(exFin), '插值核心');
    const earlyFin = await ev(page, 'boundary', 'timeoutBeforeFinish');
    add(`${tag} [探针] 终点前稍早超时不冲线且下一目标为终点`,
      earlyFin.pure.result?.reason === 'timeout' && earlyFin.pure.result.won === false &&
      earlyFin.pure.result.nextTarget === 100 && earlyFin.pure.result.distance < 100,
      JSON.stringify(earlyFin), '插值核心');
    const engExact = await ev(page, 'boundary', 'engineCheckpointExact');
    add(`${tag} [探针] 真实物理同刻过点优先续时并弹出检查点提示`,
      engExact.result === null && engExact.next === 1 && engExact.remaining > 6.9 &&
      engExact.heroFinish === 0 && engExact.msg.includes('检查点  +7 秒'),
      JSON.stringify({ event: engExact.event, result: engExact.result, next: engExact.next, remaining: engExact.remaining, msg: engExact.msg }), '真实 simulate()+update()');
    const engEarly = await ev(page, 'boundary', 'engineCheckpointEarly');
    add(`${tag} [探针] 真实物理稍早超时按实际距离结算且不伪装冲线`,
      engEarly.result?.reason === 'timeout' && engEarly.next === 0 &&
      engEarly.result.distance < engEarly.result.nextTarget &&
      near(engEarly.remaining, 0, 1e-9) && engEarly.heroFinish === 0 &&
      engEarly.resultText.includes('时间耗尽') && engEarly.stats.some(x => x.includes('下一目标')) &&
      engEarly.finishCalls === 1,
      JSON.stringify({ event: engEarly.event, result: engEarly.result, next: engEarly.next, resultText: engEarly.resultText, stats: engEarly.stats, finishCalls: engEarly.finishCalls }), '真实 simulate()+update()');
    const timeoutFinish = await ev(page, 'boundary', 'timeoutThenCrossFinish');
    add(`${tag} [探针] 先超时、同一步稍后跨终点不记录圈数或播放过线音效`,
      timeoutFinish.result?.reason === 'timeout' && timeoutFinish.result.nextTarget === L &&
      timeoutFinish.result.distance < L && timeoutFinish.snap.heroFinish === 0 &&
      timeoutFinish.snap.lapTimes.length === 0 && !timeoutFinish.snap.events.includes('lap') &&
      timeoutFinish.finishCalls === 1 && timeoutFinish.resultText.includes('时间耗尽'),
      JSON.stringify({ result: timeoutFinish.result, snap: timeoutFinish.snap, finishCalls: timeoutFinish.finishCalls, stats: timeoutFinish.stats }), '真实 simulate()+update()');
    const pursuit = await ev(page, 'boundary', 'pursuitSameStepRivalEarlier');
    add(`${tag} [探针补测] 追击赛对手先到、玩家同一步稍后跨线不伪造玩家过线`,
      pursuit.snap.result?.reason === 'lost' && pursuit.snap.heroD >= pursuit.L &&
      pursuit.snap.heroFinish === 0 && pursuit.snap.lapTimes.length === 0 &&
      !pursuit.snap.events.includes('lap') && pursuit.finishCalls === 1,
      JSON.stringify({ snap: pursuit.snap, L: pursuit.L, finishCalls: pursuit.finishCalls, resultText: pursuit.resultText }), '真实 simulate()+update()');
    await ev(page, 'boundary', 'engineCheckpointEarly');
    const once = await ev(page, 'finishOnceCheck');
    const resetSnap = await ev(page, 'snapshot');
    add(`${tag} 结算只执行一次且边界验证不写存档/无奖励调用`,
      once.before === once.after && once.phase === 'finish' &&
      resetSnap === snapBefore && Object.values((await st(page)).rewardCalls).every(v => v === 0),
      JSON.stringify({ once, phase: (await st(page)).phase, rewardCalls: (await st(page)).rewardCalls }), '探针计数+存储快照');
    const calls = await ev(page, 'rpc');
    add(`${tag} 边界验证无云覆盖写入且无页面脚本错误`,
      !calls.some(c => CLOUD_OVERWRITE.includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: calls.map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 4. 暂停/继续/重开/返回、后台与输入释放、动画跳过、数据隔离
async function verifyFlow(browser, vp, loggedIn, opts = {}) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 续时流程 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn, opts);
  try {
    await page.locator('#next').click();
    await page.waitForTimeout(50);
    await page.locator('#weather').click();
    await page.waitForTimeout(50);
    const before = await st(page);
    const snapBefore = await ev(page, 'snapshot');
    await startCheckpoint(page, cdp, vp);
    const startState = await st(page);
    add(`${tag} 返回赛前地图可恢复原地图与天气`,
      startState.courseId === 'port' && startState.mode === 'checkpoint',
      JSON.stringify({ before: before.courseId, climate: before.climate, checkpointCourse: startState.courseId }), '真实按钮+探针');
    await ev(page, 'step', 3.6, 1 / 60);
    const racing = await st(page);
    await page.locator('#pause').click();
    const paused = await st(page);
    await ev(page, 'step', 1.0, 1 / 60);
    const pausedLater = await st(page);
    add(`${tag} 暂停不扣赛时且面板显示检查点续时与剩余时间`,
      paused.phase === 'paused' && paused.panelOpen && paused.caption.includes('检查点续时') &&
      paused.stats.some(x => x.includes('剩余时间') && x.includes(paused.checkpoint.remaining.toFixed(1))) &&
      near(pausedLater.elapsed, paused.elapsed, 1e-9) && near(pausedLater.checkpoint.remaining, paused.checkpoint.remaining, 1e-9),
      JSON.stringify({ phase: paused.phase, elapsed: paused.elapsed, remaining: paused.checkpoint.remaining,
        later: { elapsed: pausedLater.elapsed, remaining: pausedLater.checkpoint.remaining }, caption: paused.caption, stats: paused.stats }), '真实按钮+主循环');
    await page.locator('#resume').click();
    const resumed = await ev(page, 'step', 0.5, 1 / 60);
    add(`${tag} 继续后赛时恢复消耗`,
      resumed.phase === 'race' && resumed.elapsed > paused.elapsed + .4 &&
      resumed.checkpoint.remaining < paused.checkpoint.remaining - .4,
      JSON.stringify({ from: paused.checkpoint.remaining, to: resumed.checkpoint.remaining }), '真实按钮+主循环');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(40);
    const heldBefore = await st(page);
    const hidden = await ev(page, 'background');
    const background = await st(page);
    await page.keyboard.up('ArrowRight');
    await ev(page, 'step', 1.0, 1 / 60);
    const backgroundLater = await st(page);
    await ev(page, 'foreground');
    add(`${tag} 切后台释放输入并冻结赛时`,
      hidden === true && background.phase === 'paused' &&
      heldBefore.keys.length > 0 && background.keys.length === 0 && background.held.length === 0 &&
      background.downCodes.length === 0 && background.steering.length === 0 &&
      near(backgroundLater.checkpoint.remaining, background.checkpoint.remaining, 1e-9),
      JSON.stringify({ heldBefore: heldBefore.keys, background: { keys: background.keys, held: background.held, down: background.downCodes, steering: background.steering, remaining: background.checkpoint.remaining }, later: backgroundLater.checkpoint.remaining }), '真实按键+可见性事件+探针');
    await page.locator('#resume').click();
    await page.locator('#pause').click();
    await ev(page, 'step', 2.0, 1 / 60);
    await page.locator('#again').click();
    const restarted = await st(page);
    add(`${tag} 重开保留续时模式、9 秒与检查点复位、结果清空`,
      ['count', 'race'].includes(restarted.phase) && restarted.mode === 'checkpoint' && restarted.cars === 1 &&
      near(restarted.checkpoint.remaining, 9, 1e-9) && restarted.checkpoint.next === 0 &&
      restarted.checkpoint.result === null && restarted.finishCalls === 0,
      JSON.stringify({ phase: restarted.phase, mode: restarted.mode, checkpoint: restarted.checkpoint, finishCalls: restarted.finishCalls }), '真实按钮+探针');
    await exitRace(page);
    const returned = await st(page);
    add(`${tag} 返回恢复赛前地图、天气与模式`,
      returned.phase === 'home' && returned.courseId === before.courseId && returned.climate === before.climate &&
      returned.mode === 'race' && (await ev(page, 'snapshot')) === snapBefore,
      JSON.stringify({ before: { course: before.courseId, climate: before.climate }, returned: { phase: returned.phase, course: returned.courseId, climate: returned.climate, mode: returned.mode } }), '真实按钮+存储快照');
    await startCheckpoint(page, cdp, vp);
    const skipped = await ev(page, 'skipPrep');
    if (opts.reducedMotion === 'no-preference') {
      add(`${tag} 非减少动态效果时跳过结算动画按钮可见且点击后弹面板`,
        skipped.phase === 'finish' && !skipped.skipHidden && !skipped.panelOpen && skipped.finishCalls === 1,
        JSON.stringify(skipped), '真实主循环+探针');
      if (!skipped.skipHidden) await page.locator('#skipFinish').click();
      const afterSkip = await st(page);
      add(`${tag} 点击「点按跳过」后弹出独立结算面板且只结算一次`,
        afterSkip.panelOpen && afterSkip.finishCalls === 1 && afterSkip.result.includes('挑战完成'),
        JSON.stringify({ panelOpen: afterSkip.panelOpen, finishCalls: afterSkip.finishCalls, result: afterSkip.result }), '真实按钮');
    } else {
      add(`${tag} 减少动态效果时跳过动画直接弹结算面板`,
        skipped.phase === 'finish' && skipped.skipHidden && skipped.panelOpen && skipped.finishCalls === 1 && skipped.result?.reason === 'finished',
        JSON.stringify(skipped), '真实主循环+探针');
    }
    const calls = await ev(page, 'rpc');
    add(`${tag} 流程与结算无云覆盖写入、无奖励调用、无页面脚本错误`,
      !calls.some(c => CLOUD_OVERWRITE.includes(c.name)) && Object.values((await st(page)).rewardCalls).every(v => v === 0) && errs.length === 0,
      JSON.stringify({ rpc: calls.map(c => c.name), rewardCalls: (await st(page)).rewardCalls, errs }), '模拟SDK+探针+控制台');
  } finally { await ctx.close(); }
}

// 5. 旧赛制与存档回归
async function verifyRegression(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 续时回归 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const save0 = await ev(page, 'snapshot');
    const seasons = await ev(page, 'seasonIndices');
    add(`${tag} 旧三站/六站顺序与 R1 长度上限不变`,
      seasons.three.join(',') === '5,1,3' && seasons.six.join(',') === '5,0,1,2,3,4' && seasons.r1 === false,
      JSON.stringify(seasons), '探针');
    await openModes(page);
    await page.locator('#eliminationStart').click();
    await page.waitForTimeout(60);
    let s = await st(page);
    add(`${tag} B1 末位淘汰赛入口与六车发车`, s.mode === 'elimination' && s.cars === 6, JSON.stringify({ mode: s.mode, cars: s.cars }), '真实按钮');
    const elim = await ev(page, 'eliminationRound');
    add(`${tag} B1 五轮淘汰计数 6→5→4→3→2→1`, elim.counts.join(',') === '6,5,4,3,2,1' && elim.result?.reason === 'win', JSON.stringify(elim), '探针');
    await exitRace(page);
    await openModes(page);
    await page.locator('#descentStart').click();
    await page.waitForTimeout(60);
    const b2 = await ev(page, 'descentStartProbe');
    add(`${tag} B2 雾岭下行入口与开放路线仍有效`, b2.mode === 'descent' && b2.cars === 6 && b2.LAPS === 1 && b2.L > 4000, JSON.stringify(b2), '真实按钮+探针');
    await exitRace(page);
    await openModes(page);
    if (vp.touch) await cdpTap(cdp, page, '#pursuitStart');
    else await page.locator('#pursuitStart').click();
    await page.waitForTimeout(60);
    const b3p = await ev(page, 'pursuitStartProbe');
    add(`${tag} B3 追击赛入口与双车 80 m 发车仍有效`, b3p.mode === 'pursuit' && b3p.cars === 2 && b3p.carD[0] === 0 && b3p.carD[1] === 80 && b3p.LAPS === 1, JSON.stringify(b3p), '真实触点/按钮+探针');
    await exitRace(page);
    await page.locator('#start').click();
    await page.waitForTimeout(50);
    s = await st(page);
    add(`${tag} 普通竞速仍为旧六图多圈`, s.mode === 'race' && !s.trial && !s.cup && !s.daily && s.LAPS >= 2 && s.courseId !== 'mist-descent',
      JSON.stringify({ mode: s.mode, laps: s.LAPS, course: s.courseId }), '真实按钮');
    await exitRace(page);
    await page.locator('#trial').click();
    await page.waitForTimeout(50);
    s = await st(page);
    add(`${tag} 首页单圈计时仍为 v2`, s.trial && s.preferred === 2 && s.mode === 'race', JSON.stringify({ trial: s.trial, preferred: s.preferred }), '真实按钮');
    await exitRace(page);
    await page.locator('#moreTools').click();
    await page.locator('#legacyTrial').click();
    await page.waitForTimeout(50);
    s = await st(page);
    add(`${tag} 更多工具经典计时仍为 v1`, s.trial && s.preferred === 1 && s.mode === 'race', JSON.stringify({ trial: s.trial, preferred: s.preferred }), '真实按钮');
    await exitRace(page);
    await page.locator('#dailyButton').click();
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 15000 });
    await page.locator('#dailyStart').click();
    await page.waitForTimeout(80);
    const daily = await ev(page, 'captureDaily');
    const lap = await ev(page, 'runLap');
    add(`${tag} 每日挑战仍固定 v1 且回调完整`,
      daily?.daily && daily.rule === 1 && daily.key === 'nightshift-trial-v1-random-R1-0000001' &&
      lap.callback?.mapCode === 'R1-0000001' && Array.isArray(lap.callback?.samples),
      JSON.stringify({ daily, timeMs: lap.callback?.timeMs, samples: lap.callback?.samples?.length }), '真实按钮+回调探针');
    await exitRace(page);
    const cupBefore = await page.evaluate(() => localStorage.getItem('nightshift-cup-v1-3'));
    await page.locator('#cupButton').click();
    await page.waitForTimeout(80);
    const series = await ev(page, 'seriesInfo');
    add(`${tag} 未完成锦标赛与旧档读取正常`, series.open && series.boardSize === 3 && series.savedRounds === 1 &&
      series.nextIndex === 2 && cupBefore === save0.split('\n').find(x => x.startsWith('nightshift-cup-v1-3='))?.slice('nightshift-cup-v1-3='.length),
      JSON.stringify({ series, cupBefore: !!cupBefore }), '真实按钮+本地存储');
    await page.locator('#cupQuit').click();
    await page.locator('#careerButton').click();
    const fav = await page.evaluate(() => ({ text: document.getElementById('careerList').textContent, favorites: localStorage.getItem('nightshift-favorites-v1') }));
    add(`${tag} 收藏与旧成就/生涯数据保留`, fav.favorites?.includes('port') && fav.favorites?.includes('ice') &&
      (await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-career-v1')).races)) === 40,
      JSON.stringify({ favorites: fav.favorites, careerRaces: 40 }), '真实按钮+本地存储');
    await page.locator('#careerClose').click();
    const calls = await ev(page, 'rpc');
    add(`${tag} 回归无云覆盖写入且无脚本错误`,
      !calls.some(c => CLOUD_OVERWRITE.includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: calls.map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let chrome = 'unknown';
  try { chrome = execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version'], { encoding: 'utf8' }).trim(); } catch (_) {}
  const html = fs.readFileSync(HTML, 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  const one = process.argv.includes('--one');
  const part = process.argv.find(a => a.startsWith('--part='))?.split('=')[1] || 'all';
  const vps = one ? VIEWPORTS.slice(0, 1) : VIEWPORTS;
  const states = one ? [false] : [false, true];
  try {
    for (const vp of vps) for (const loggedIn of states) {
      if (part === 'all' || part === 'entry') await verifyEntry(browser, vp, loggedIn);
      if (part === 'all' || part === 'drive') await verifyDrive(browser, vp, loggedIn, one || (!loggedIn && vp.name === '竖屏402x776'));
      if (part === 'all' || part === 'boundary') await verifyBoundary(browser, vp, loggedIn);
      if (part === 'all' || part === 'flow' || part === 'skip') await verifyFlow(browser, vp, loggedIn, part === 'skip' ? { reducedMotion: 'no-preference' } : {});
      if (part === 'all' || part === 'regression') await verifyRegression(browser, vp, loggedIn);
    }
  } finally { await browser.close(); }
  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, chrome,
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；桌面 Chrome 模拟视口，非实体手机；未验证微信内置浏览器',
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录；账号 10007 为合成账号',
      evidencePolicy: '真实入口/按钮/键盘=Playwright；触点=CDP Input.dispatchTouchEvent；注入探针=读取真实内部状态或布置插值边界；不布置连续驾驶位置；非实体手机实测；玩家主观体验未执行',
      noRealCloud: true, part,
    },
    summary, results,
  };
  const file = part === 'all' ? 'b3-checkpoint-browser-report.json' : `b3-checkpoint-${part}-report.json`;
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败 -> ${file}`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
