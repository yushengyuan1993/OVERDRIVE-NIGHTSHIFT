// C 阶段双章节生涯样例：离线隔离页 + 模拟 SDK + 合成存档，桌面 Chrome 模拟移动端与 PC。
// 真实章节按钮/键盘/CDP 触点负责界面与连续驾驶；探针负责内部状态、星级/坏档/写入失败/云恢复边界。
// 不访问线上，不读写真实玩家数据，不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/c-career-chapters');
const SYNTH = { token: 'SYNTH-C-CAREER-10007', no: 10007, user: 'c_career' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'save_upload', 'save_download', 'claim_entry', 'recovery_reset', 'account_set_password'];
const CLOUD_OVERWRITE = ['save_upload', 'save_download', 'recovery_reset', 'account_set_password'];
const KEY = 'nightshift-chapters-v1';
const STAGES = [
  { id: 'port-podium', chapter: '夜港高架', name: '冲上领奖台', goal: '竞速前三', bonus: '连漂 ×2', extra: '无碰撞' },
  { id: 'port-link', chapter: '夜港高架', name: '连续弯道', goal: '首组 S 弯完成连漂并完赛', bonus: '至少 1 次完美漂移', extra: '无碰撞' },
  { id: 'port-elimination', chapter: '夜港高架', name: '最后车手', goal: '淘汰赛夺冠', bonus: '连漂 ×2', extra: '无碰撞' },
  { id: 'bay-time', chapter: '落日海湾', name: '争分夺秒', goal: '限时抵达终点', bonus: '完成 1 次漂移', extra: '完赛剩余至少 2 秒' },
  { id: 'bay-clean', chapter: '落日海湾', name: '雨中驰行', goal: '雨中无碰撞完赛', bonus: '完成 1 次漂移', extra: '竞速前三' },
  { id: 'bay-pursuit', chapter: '落日海湾', name: '追上烈风', goal: '追击获胜', bonus: '完成 1 次漂移', extra: '无碰撞' },
];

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
    const loaded=loadChapterProgress();
    return {
      phase,mode:course.open?'descent':chapterRun?(elimination?'elimination':checkpointRun?'checkpoint':pursuit?'pursuit':'race'):checkpointRun?'checkpoint':pursuit?'pursuit':elimination?'elimination':'race',
      courseId:course.id,courseName:course.name,open:!!course.open,
      L,LAPS,elapsed,hero:{d:hero.d,x:hero.x,v:hero.v,finish:hero.finish},rank,
      cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
      difficulty,level:levels[difficulty],climate:selections.get(course.id),weather:weather.mode,
      portClimate:selections.get('port'),bayClimate:selections.get('bay'),
      chapterRun:chapterRun?{id:chapterRun.id,linkDone:chapterRun.linkDone,outcome:chapterRun.outcome}:null,
      chapterProgress:loaded.progress||null,chapterLoadStatus:loaded.status,
      checkpoint:checkpointRun?{config:checkpointRun.config,points:checkpointRun.points,remaining:checkpointRun.remaining,bonus:checkpointRun.bonus,next:checkpointRun.next,result:checkpointRun.result}:null,
      pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
      elimination:elimination?{round:elimination.round,active:elimination.active.size,result:elimination.result}:null,
      keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
      trial:!!trial,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
      preferred:activeTrialRule,trialBest:trialBest?trialBest.time:null,
      view,scale3D,reduced:!!reduced.matches,
      finishCalls:window.__finishCalls,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),
      msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      hudText:this.hud().join(' | '),
      skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,careerOpen:$('career').open,careerTab,
      loggedIn:!document.getElementById('accountLoggedIn').hidden,
      profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
      drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
      gap:cars[1]?cars[1].d-hero.d:0,carsRaw:cars.map(c=>[c.id,c.d,c.x]),chapterRaw:localStorage.getItem(chapterProgressKey),
      descentReturn:descentReturn?{index:descentReturn.index,chapter:descentReturn.chapter||null,generated:descentReturn.generated?.id||null}:null,
    };
  },
  layout(sel){
    const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const hit=document.elementFromPoint(cx,cy);
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2,hit2=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,600),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit2===el||el.contains(hit2)),
      hit:hit===el||el.contains(hit),font:cs.fontSize,color:cs.color,
      scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,overflowY:cs.overflowY,
      open:el.open===true,hidden:el.hidden,disabled:el.disabled===true,
      attrs:Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]))};
  },
  chapterRows(){
    return [...$('careerList').querySelectorAll('article')].map(el=>{
      const btn=el.querySelector('button'),b=el.querySelector('b'),sm=el.querySelector('small');
      const r=btn.getBoundingClientRect();btn.scrollIntoView({block:'nearest',inline:'nearest'});
      const r2=btn.getBoundingClientRect(),hit=document.elementFromPoint(r2.left+r2.width/2,r2.top+r2.height/2);
      return {title:b?.textContent||'',detail:sm?.textContent||'',button:btn.textContent,disabled:btn.disabled,
        aria:btn.getAttribute('aria-label'),rect:{x:r.x,y:r.y,w:r.width,h:r.height},
        reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit===btn||btn.contains(hit))};
    });
  },
  chapterHeadings(){return [...$('careerList').querySelectorAll('h3')].map(h=>h.textContent)},
  hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
  countdown(){let g=0;while(phase==='count'&&g++<500)update(1/60);return phase},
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
  linkSteer(){
    const s=hero.d+4;
    let dir=0;
    if(s<172)dir=0;else if(s<466)dir=1;else if(s<700)dir=-1;
    else {const h=this.steerHint();dir=h.dir}
    return {dir,d:hero.d,x:hero.x,v:hero.v,elapsed,phase,finish:hero.finish,linkDone:chapterRun?.linkDone};
  },
  startChapter(id){startChapter(id);return this.state()},
  setPreRace(){difficulty=2;selections.set('bay','storm');selections.set('port','snow');updateLevel();controls();return this.state()},
  // 探针布置本局事件后调用真实 finish()，覆盖 0/1/2/3 星、失败与重跑。
  starCase(id,kind){
    const perStage={
      'port-podium':{one:[3,0,0,1],two:[3,2,0,1],three:[1,2,0,0]},
      'port-link':{one:[3,0,0,1],two:[3,1,1,1],three:[1,1,1,0]},
      'port-elimination':{one:[1,0,0,1],two:[1,2,0,1],three:[1,2,0,0]},
      'bay-time':{one:[1,0,0,1],two:[1,1,0,1],three:[1,1,0,0]},
      'bay-clean':{one:[4,0,0,0],two:[4,1,0,0],three:[3,1,0,0]},
      'bay-pursuit':{one:[1,0,0,1],two:[1,1,0,1],three:[1,1,0,0]},
    };
    const plan={fail:{rank:4,best:0,perfect:0,impacts:2,link:false,remaining:0,fin:false,win:false}};
    const [pRank,pBest,pPerfect,pImpacts]=perStage[id][kind]||[];
    if(kind!=='fail')plan[kind]={rank:pRank,best:pBest,perfect:pPerfect,impacts:pImpacts,link:true,remaining:kind==='one'?0:kind==='two'?1:3,fin:true,win:true};
    loadCourse(id.startsWith('bay')?1:0);
    const mode=id==='port-elimination'?'elimination':id==='bay-time'?'checkpoint':id==='bay-pursuit'?'pursuit':'race';
    chapterRun={id,linkDone:plan[kind].link};
    difficulty=id==='bay-pursuit'?0:1;
    resetRace(false,TRIAL_RULE_V1,mode);phase='race';elapsed=30;acc=0;window.__finishCalls=0;keys.clear();held.clear();
    chapterRun.linkDone=plan[kind].link;
    if(id==='port-elimination')elimination.result=plan[kind].win?{position:1,reason:'win',won:true,time:30,distance:L*5}:{position:6,reason:'eliminated',won:false,time:30,distance:100};
    if(id==='bay-time')checkpointRun.result=plan[kind].fin?{reason:'finished',won:true,time:30,distance:L}:{reason:'timeout',won:false,time:9,distance:400,nextTarget:507};
    if(id==='bay-pursuit')pursuit.result=plan[kind].win?{reason:'won',won:true,time:30,distance:L}:{reason:'lost',won:false,time:30,distance:1800};
    hero.finish=plan[kind].fin?30:0;rank=plan[kind].rank;
    drive.best=plan[kind].best;drive.perfect=plan[kind].perfect;drive.impacts=plan[kind].impacts;
    if(checkpointRun)checkpointRun.remaining=plan[kind].remaining;
    finish();
    const loaded=loadChapterProgress();
    return {kind,id,stars:chapterRun.outcome.stars,result:$('result').textContent,caption:$('caption').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      progress:loaded.progress,status:loaded.status,finishCalls:window.__finishCalls,
      rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),raw:localStorage.getItem(chapterProgressKey)};
  },
  setChapterRaw(v){localStorage.setItem(chapterProgressKey,v);return localStorage.getItem(chapterProgressKey)},
  chapterRaw(){return localStorage.getItem(chapterProgressKey)},
  setStorageFail(v){
    if(v){Object.defineProperty(localStorage,'setItem',{configurable:true,value:k=>{if(k===chapterProgressKey)throw new Error('quota');Storage.prototype.setItem.call(localStorage,k,arguments[1])}})}
    else delete localStorage.setItem;
    return typeof localStorage.setItem;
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
  freePursuitProbe(){chapterRun=null;descentReturn=null;loadCourse(0);resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';
    return {mode:pursuit?'pursuit':'race',cars:cars.length,carD:cars.map(c=>c.d),L,LAPS,difficulty,climate:selections.get('port')}},
  freeCheckpointProbe(){chapterRun=null;descentReturn=null;loadCourse(0);resetRace(false,TRIAL_RULE_V1,'checkpoint');phase='race';
    return {mode:checkpointRun?'checkpoint':'race',remaining:checkpointRun?.remaining,bonus:checkpointRun?.bonus,points:checkpointRun?.points}},
  bayFreeProbes(){chapterRun=null;descentReturn=null;loadCourse(1);const out={};for(const mode of ['pursuit','checkpoint']){try{resetRace(false,TRIAL_RULE_V1,mode);out[mode]='allowed'}catch(e){out[mode]='blocked'}}return out},
  snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden},
  home(){home()},
  background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
  foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))},
  setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});return reduced.matches},
  seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
  seriesInfo(){const saved=seasons.get(3);return {open:$('series').open,title:$('cupTitle').textContent,info:$('cupInfo').textContent,boardSize,savedRounds:saved?.rounds?.length??0,nextIndex:stageIndex(saved||{start:5,size:3},saved?.rounds?.length||0)}}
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
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'c_career' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
        if (name === 'claim_entry') return { data: { token: 'local-c-career-token' } };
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
    'nightshift-daily-player': 'C-CAREER-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-c-career-1', challenge_id: 1, created_at: Date.now() }]),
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
    if (localStorage.getItem('__c_career_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__c_career_boot', '1');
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
      "window.__saveProbe={collectSave,applySave,localSummary,cloudSummary,fullSaveDiff,summaryLine,summaryText,SAVE_FORMAT,cloudSave:()=>collectSave(),cloudApply:c=>{const back=writeBackup(1,c),n=applySave(c,()=>completeBackup(back));return {written:n,back:!!back}},cloudUndo:()=>undoSave(getBackup()),replacementCloud:o=>{const snap=collectSave(),data={...snap.data};data['nightshift-chapters-v1']=JSON.stringify({version:1,stages:o,awarded:[]});return {format:snap.format,data}}};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));");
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
async function openCareerChapter(page, cdp, vp) {
  const open = await page.evaluate(() => document.getElementById('career').open);
  if (open) {
    await page.locator('#careerClose').click();
    await page.waitForTimeout(30);
  }
  if (vp.touch) await cdpTap(cdp, page, '#careerButton');
  else await page.locator('#careerButton').click();
  await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 5000 });
  const tab = '#careerTabs button:nth-child(4)';
  if (vp.touch) await cdpTap(cdp, page, tab);
  else await page.locator(tab).click();
  await page.waitForTimeout(50);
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
async function startStage(page, cdp, vp, id) {
  await openCareerChapter(page, cdp, vp);
  const sel = `#careerList article:nth-of-type(${STAGES.findIndex(s => s.id === id) + 1}) button`;
  if (vp.touch) await cdpTap(cdp, page, sel);
  else await page.locator(sel).click();
  await page.waitForTimeout(60);
}
async function driveChapter(page, id, { maxBatches = 2400, shot = null, shotTaken = null } = {}) {
  let direction = 0, pressed = new Set(), braking = false, nitroOn = false, samples = [], fired = false;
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
  const setBrake = async v => {
    if (v === braking) return;
    if (v) await page.keyboard.down('ArrowDown'); else await page.keyboard.up('ArrowDown');
    braking = v;
  };
  try {
    if (id === 'port-link') { await page.keyboard.down('Space'); nitroOn = true; }
    for (let i = 0; i < maxBatches; i++) {
      const info = await page.evaluate(linkMode => {
        const s = window.__probe.state(), k = window.__probe.steerHint().k, ld = window.__probe.linkSteer().dir;
        return { phase: s.phase, d: s.hero.d, x: s.hero.x, v: s.hero.v, rank: s.rank, k, ld, carsRaw: s.carsRaw,
          elapsed: s.elapsed, impacts: s.drive.impacts, best: s.drive.best };
      }, id === 'port-link');
      if (info.phase === 'finish') break;
      if (info.phase === 'count') { await ev(page, 'countdown'); continue; }
      const nearest = info.carsRaw.filter(c => c[0] !== 0 && Math.abs(c[1] - info.d) < 9 && Math.abs(c[2] - info.x) < 3.4)
        .sort((a, b) => Math.abs(a[1] - info.d) - Math.abs(b[1] - info.d))[0];
      let want;
      if (nearest) {
        want = nearest[2] > info.x ? -1 : 1;
        await setBrake(Math.abs(nearest[2] - info.x) < 2.6);
      } else {
        await setBrake(false);
        want = id === 'port-link' && info.d < 700 ? info.ld :
          Math.abs(info.k) > .0028 ? Math.sign(info.k) : info.x > 1.6 ? -1 : info.x < -1.6 ? 1 : 0;
      }
      await setDir(want);
      if (!nitroOn && info.d > 80 && !nearest) { await page.keyboard.down('Space'); nitroOn = true; }
      const s = await ev(page, 'step', 1 / 45, 1 / 60);
      if (i % 60 === 0 || (samples.length && s.drive.impacts > samples[samples.length - 1].impacts)) samples.push({ d: +s.hero.d.toFixed(1), x: +s.hero.x.toFixed(2), t: +s.elapsed.toFixed(2), impacts: s.drive.impacts });
      if (shot && !fired && s.hero.d > shot) { await page.screenshot({ path: shotTaken }); fired = true; }
      if (s.phase === 'finish') break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  return { state: await st(page), samples };
}

// 1. 章节入口、两章六关、解锁、文案、布局与 CDP 触点
async function verifyEntry(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[C 章节入口 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const boot = await st(page);
    add(`${tag} 合成账号与旧档就绪且无章节档`, boot.loggedIn === loggedIn && (!loggedIn || boot.profile?.account_no === 10007) &&
      boot.courseId === 'port' && boot.phase === 'home' && boot.chapterLoadStatus === 'empty' && boot.chapterRaw === null,
      JSON.stringify({ loggedIn: boot.loggedIn, no: boot.profile?.account_no, course: boot.courseId, status: boot.chapterLoadStatus }), '合成上下文');
    const cb = await ev(page, 'layout', '#careerButton');
    add(`${tag} 首页生涯入口可达`, cb.found && cb.visible && cb.reachable, JSON.stringify(cb.rect), 'DOM 几何');
    await openCareerChapter(page, cdp, vp);
    const dialog = await ev(page, 'layout', '#career'), close = await ev(page, 'layout', '#careerClose');
    const tabs = await ev(page, 'layout', '#careerTabs');
    const tabBtn = await ev(page, 'layout', '#careerTabs button:nth-child(4)');
    const list = await ev(page, 'layout', '#careerList');
    const headings = await ev(page, 'chapterHeadings');
    const rows = await ev(page, 'chapterRows');
    const hint = await ev(page, 'layout', '#careerHint');
    if (vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'c-guest-portrait-chapters.png') });
    if (vp.name === '横屏776x402' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'c-guest-landscape-chapters.png') });
    add(`${tag} 生涯「章节」标签可达且四标签不溢出`,
      dialog.open && tabBtn.text === '章节' && tabBtn.attrs['aria-pressed'] === 'true' && close.reachable &&
      tabs.rect.w <= vp.w && tabs.rect.x >= 0 && tabs.rect.x + tabs.rect.w <= vp.w + 1,
      JSON.stringify({ tabs: tabs.rect, tabBtn: tabBtn.rect, close: close.rect, viewport: vp.w }), '真实触点+DOM 几何');
    add(`${tag} 两章六关顺序、目标文案与称号展示正确`,
      headings.length === 2 && headings[0] === '夜港高架' && headings[1] === '落日海湾' && rows.length === 6 &&
      STAGES.every((s, i) => rows[i].title.includes(s.name) && rows[i].title.includes('未通关') &&
        rows[i].detail.includes(s.goal) && rows[i].detail.includes('二星：' + s.bonus) &&
        rows[i].detail.includes('三星：' + s.extra) && rows[i].detail.includes('称号「' + s.name + '」')) &&
      hint.text.includes('每章依次解锁任务'),
      JSON.stringify({ headings, titles: rows.map(r => r.title), details: rows.map(r => r.detail), hint: hint.text }), '真实文本');
    add(`${tag} 关卡顺序解锁：空档仅两章首关可进入`,
      rows.every((r, i) => r.disabled === (i !== 0 && i !== 3)) &&
      rows[0].button === '开始' && rows[3].button === '开始' &&
      rows.filter(r => !r.disabled).every(r => r.reachable),
      JSON.stringify(rows.map(r => ({ title: r.title, button: r.button, disabled: r.disabled, reachable: r.reachable }))), 'DOM 几何+禁用态');
    add(`${tag} 章节面板可滚动、无按钮遮挡`,
      dialog.found && dialog.open && list.found && rows.every(r => r.reachable) &&
      (vp.name !== '横屏776x402' || list.scrollHeight >= list.clientHeight),
      JSON.stringify({ list: { scrollHeight: list.scrollHeight, clientHeight: list.clientHeight, overflowY: list.overflowY }, reachable: rows.map(r => r.reachable) }), 'DOM 几何');
    // 点击锁定关卡不得开赛
    await startStage(page, cdp, vp, 'port-link').catch(() => {});
    const locked = await st(page);
    add(`${tag} 锁定关卡点击不进入比赛`, locked.phase === 'home' && locked.careerTab === 3 && !locked.chapterRun,
      JSON.stringify({ phase: locked.phase, careerTab: locked.careerTab }), '真实触点');
    // 顺序解锁：完成本章前一关后解锁下一关，跨章首关独立
    await ev(page, 'starCase', 'port-podium', 'one');
    await ev(page, 'home');
    await openCareerChapter(page, cdp, vp);
    const afterFirst = await ev(page, 'chapterRows');
    await ev(page, 'starCase', 'port-link', 'one');
    await ev(page, 'home');
    await openCareerChapter(page, cdp, vp);
    const afterSecond = await ev(page, 'chapterRows');
    add(`${tag} 关卡顺序解锁：前关通过后本章下一关解锁且跨章独立`,
      afterFirst[0].button === '再挑战' && afterFirst[1].disabled === false && afterFirst[2].disabled === true &&
      afterFirst[3].button === '开始' && afterSecond[2].disabled === false,
      JSON.stringify({ afterFirst: afterFirst.map(r => ({ b: r.button, d: r.disabled })), afterSecond: afterSecond.map(r => ({ b: r.button, d: r.disabled })) }), '真实 finish()+章节页');
    add(`${tag} 入口验证无云覆盖写入/无脚本错误`,
      !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: (await ev(page, 'rpc')).map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 2. 六关真实入口开赛、流程与连续驾驶
async function verifyStages(browser, vp, loggedIn, fullDrive) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[C 六关流程 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    // 用真实完成第一关解锁后续关卡（避免探针跳关），验证顺序解锁与入口一致
    const allStages = Object.fromEntries(STAGES.map(s => [s.id, { stars: 1, bestTimeMs: 30000 }]));
    await ev(page, 'setChapterRaw', JSON.stringify({ version: 1, stages: allStages, awarded: [] }));
    await openCareerChapter(page, cdp, vp);
    const unlockedRows = await ev(page, 'chapterRows');
    add(`${tag} 前关通过后本章下一关解锁且跨章独立`,
      unlockedRows.every((r, i) => r.disabled === false) && unlockedRows[0].button === '再挑战',
      JSON.stringify(unlockedRows.map(r => ({ title: r.title, button: r.button, disabled: r.disabled }))), '真实章节页');
    const expectations = {
      'port-podium': { courseId: 'port', climate: 'clear', difficulty: 1, LAPS: 1, cars: 6, mode: 'race' },
      'port-link': { courseId: 'port', climate: 'clear', difficulty: 1, LAPS: 1, cars: 6, mode: 'race' },
      'port-elimination': { courseId: 'port', climate: 'clear', difficulty: 1, LAPS: 5, cars: 6, mode: 'elimination' },
      'bay-time': { courseId: 'bay', climate: 'clear', difficulty: 1, LAPS: 1, cars: 1, mode: 'checkpoint' },
      'bay-clean': { courseId: 'bay', climate: 'rain', difficulty: 1, LAPS: 1, cars: 6, mode: 'race' },
      'bay-pursuit': { courseId: 'bay', climate: 'clear', difficulty: 0, LAPS: 1, cars: 2, mode: 'pursuit' },
    };
    for (const stage of STAGES) {
      const exp = expectations[stage.id];
      // 先设置赛前地图/天气/难度，用于验证退出恢复
      await ev(page, 'home');
      await ev(page, 'setPreRace');
      const before = await st(page);
      const snapBefore = await ev(page, 'snapshot');
      const fc0 = (await st(page)).finishCalls;
      const writeBefore = (await ev(page, 'rpc')).filter(c => CLOUD_OVERWRITE.includes(c.name)).length;
      await startStage(page, cdp, vp, stage.id);
      const entered = await st(page);
      const cpEq = stage.id === 'bay-time' && entered.checkpoint &&
        near(entered.checkpoint.remaining, 9, 1e-9) && entered.checkpoint.bonus === 7 && entered.checkpoint.points.length === 3;
      const pursuitEq = stage.id === 'bay-pursuit' && entered.pursuit &&
        entered.cars === 2 && near(entered.carD[1], 25, 1e-6);
      add(`${tag} ${stage.name} 真实入口开赛与地图/天气/难度/赛制匹配`,
        ['count', 'race'].includes(entered.phase) && entered.chapterRun?.id === stage.id &&
        entered.courseId === exp.courseId && entered.climate === exp.climate && entered.difficulty === exp.difficulty &&
        entered.LAPS === exp.LAPS && entered.cars === exp.cars && entered.mode === exp.mode && !entered.trial &&
        !entered.cup && !entered.daily && (stage.id !== 'bay-time' || cpEq) && (stage.id !== 'bay-pursuit' || pursuitEq),
        JSON.stringify({ phase: entered.phase, course: entered.courseId, climate: entered.climate, difficulty: entered.difficulty,
          LAPS: entered.LAPS, cars: entered.cars, carD: entered.carD, mode: entered.mode, cp: entered.checkpoint, pursuit: entered.pursuit }), '真实章节按钮+探针');
      // 暂停/继续/重开/退出恢复
      const step1 = await ev(page, 'step', 3.6, 1 / 60);
      await page.locator('#pause').click();
      const paused = await st(page);
      const elapsedPaused = paused.elapsed;
      await ev(page, 'step', 1.0, 1 / 60);
      const stillPaused = await st(page);
      await page.locator('#resume').click();
      const resumed = await st(page);
      await page.locator('#pause').click();
      await page.locator('#again').click();
      const restarted = await st(page);
      add(`${tag} ${stage.name} 暂停冻结计时、继续、重开复位`,
        step1.phase === 'race' && paused.phase === 'paused' && near(stillPaused.elapsed, elapsedPaused, 1e-9) &&
        resumed.phase === 'race' && ['count', 'race'].includes(restarted.phase) && near(restarted.elapsed, 0, 1e-9) &&
        restarted.chapterRun?.id === stage.id && restarted.courseId === exp.courseId && restarted.difficulty === exp.difficulty,
        JSON.stringify({ step1: step1.phase, paused: paused.phase, elapsedPaused, stillPaused: stillPaused.elapsed,
          resumed: resumed.phase, restarted: { phase: restarted.phase, elapsed: restarted.elapsed, id: restarted.chapterRun?.id } }), '真实暂停/继续/重开按钮');
      await exitRace(page);
      const restored = await st(page);
      add(`${tag} ${stage.name} 退出恢复赛前地图/天气/难度、清除章节标记`,
        restored.phase === 'home' && restored.courseId === before.courseId && restored.difficulty === before.difficulty &&
        restored.bayClimate === before.bayClimate && restored.portClimate === before.portClimate &&
        restored.chapterRun === null && restored.descentReturn === null &&
        (await ev(page, 'snapshot')) === snapBefore &&
        (await ev(page, 'rpc')).filter(c => CLOUD_OVERWRITE.includes(c.name)).length === writeBefore,
        JSON.stringify({ before: { course: before.courseId, difficulty: before.difficulty, bay: before.bayClimate, port: before.portClimate },
          restored: { course: restored.courseId, difficulty: restored.difficulty, bay: restored.bayClimate, port: restored.portClimate, chapterRun: restored.chapterRun } }), '真实退出按钮+存储快照');
      if (fullDrive) {
        await startStage(page, cdp, vp, stage.id);
        const shot = (vp.name === '竖屏402x776' && !loggedIn && stage.id === 'bay-clean') ? path.join(OUT, 'c-guest-portrait-rain.png') : null;
        let drive, s, monotonic, noOffRoad, outcome, goalOk, attempts = 0, fcStart = fc0;
        const goalOf = x => stage.id === 'port-podium' ? x.rank <= 3 :
          stage.id === 'port-link' ? x.chapterRun?.linkDone :
          stage.id === 'port-elimination' ? x.elimination?.result?.won === true :
          stage.id === 'bay-time' ? x.checkpoint?.result?.won === true :
          stage.id === 'bay-clean' ? x.drive?.impacts === 0 : x.pursuit?.result?.won === true;
        for (let attempt = 0; attempt < 2; attempt++) {
          attempts++;
          drive = await driveChapter(page, stage.id, { maxBatches: stage.id === 'port-elimination' ? 7200 : 2400, shot, shotTaken: shot });
          s = drive.state; monotonic = drive.samples.every((p, i) => !i || p.d >= drive.samples[i - 1].d - 1e-6);
          noOffRoad = drive.samples.every(p => Math.abs(p.x) <= 8.45);
          outcome = s.chapterRun?.outcome; goalOk = goalOf(s);
          if (s.phase === 'finish' && !!outcome && outcome.stars >= 1 && goalOk && s.finishCalls === fcStart + 1) break;
          if (attempt === 0) {
            // 真实「再试一次」按钮重跑，保留首次失败尝试记录
            await page.locator('#again').click();
            fcStart = s.finishCalls;
          }
        }
        add(`${tag} ${stage.name} 连续真实按键驾驶完成比赛并判定本局事件`,
          s.phase === 'finish' && !!outcome && outcome.stars >= 1 && goalOk &&
          s.finishCalls === fcStart + 1 && monotonic && noOffRoad && s.elapsed > 5 && s.elapsed < 240 &&
          Object.values(s.rewardCalls).every(v => v === 0) && s.stats.some(x => x.includes('章节任务不计入常规竞速奖励')),
          JSON.stringify({ phase: s.phase, elapsed: +s.elapsed.toFixed(2), rank: s.rank, outcome, goalOk, attempts,
            stars: outcome?.stars, linkDone: s.chapterRun?.linkDone, drive: s.drive, checkpoint: s.checkpoint?.result,
            pursuit: s.pursuit?.result, elimination: s.elimination?.result, finishCalls: s.finishCalls,
            monotonic, noOffRoad, rewardCalls: s.rewardCalls, firstSamples: drive.samples.slice(0,3), impactSamples: drive.samples.filter((p,i)=>i&&p.impacts>drive.samples[i-1].impacts).slice(0,4), samples: drive.samples.length }), '真实键盘+产品主循环');
        await exitRace(page);
      }
    }
    add(`${tag} 六关流程无脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 3. 星级 0–3、失败、重跑不降星、不重复发奖、称号显示（探针布置本局事件 + 真实 finish）
async function verifyStars(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[C 星级与重跑 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const snapBefore = await ev(page, 'snapshot');
    const check = await ev(page, 'starCase', 'port-podium', 'fail');
    add(`${tag} [探针] 一星目标未达成时 0 星、不发奖、不写章节档`,
      check.stars === 0 && check.result.includes('任务未达成') && check.raw === null &&
      Object.values(check.rewardCalls).every(v => v === 0),
      JSON.stringify({ stars: check.stars, result: check.result, stats: check.stats, raw: check.raw }), '真实 finish()+探针');
    let last = null;
    for (const kind of ['one', 'two', 'three']) {
      const r = await ev(page, 'starCase', 'port-podium', kind);
      add(`${tag} [探针] ${kind} 条件对应 ${kind === 'one' ? 1 : kind === 'two' ? 2 : 3} 星与称号一次性发放`,
        r.stars === (kind === 'one' ? 1 : kind === 'two' ? 2 : 3) && r.result.includes('任务完成') &&
        r.stats.some(x => x.includes('称号「冲上领奖台」')) &&
        (r.stats.some(x => x.includes('已获得')) || kind !== 'one') &&
        r.progress.stages['port-podium'].stars === r.stars &&
        r.progress.awarded.filter(x => x === 'title-port-podium').length === 1 &&
        Object.values(r.rewardCalls).every(v => v === 0),
        JSON.stringify({ stars: r.stars, result: r.result, stats: r.stats, progress: r.progress }), '真实 finish()+探针');
      last = r;
    }
    const replay = await ev(page, 'starCase', 'port-podium', 'one');
    add(`${tag} [探针] 三星后一星重跑不降最高星、不重复发奖且显示此前已获得`,
      replay.stars === 1 && replay.progress.stages['port-podium'].stars === 3 &&
      replay.progress.stages['port-podium'].bestTimeMs === last.progress.stages['port-podium'].bestTimeMs &&
      replay.progress.awarded.length === 1 && replay.stats.some(x => x.includes('此前已获得')),
      JSON.stringify({ stars: replay.stars, progress: replay.progress, stats: replay.stats }), '真实 finish()+探针');
    // 六关星级层级与称号 ID 全覆盖
    for (const s of STAGES) {
      const r3 = await ev(page, 'starCase', s.id, 'three');
      const r1 = await ev(page, 'starCase', s.id, 'one');
      const f = await ev(page, 'starCase', s.id, 'fail');
      add(`${tag} [探针] ${s.name} 失败/一星/三星与称号「${s.name}」幂等`,
        f.stars === 0 && r3.stars === 3 && r1.stars === 1 &&
        r3.progress.stages[s.id].stars === 3 && r1.progress.stages[s.id].stars === 3 &&
        r3.progress.awarded.filter(x => x === 'title-' + s.id).length === 1 &&
        r1.progress.awarded.filter(x => x === 'title-' + s.id).length === 1,
        JSON.stringify({ fail: f.stars, one: r1.stars, three: r3.stars, awarded: r1.progress.awarded }), '真实 finish()+探针');
    }
    await ev(page, 'home');
    await openCareerChapter(page, cdp, vp);
    const rows = await ev(page, 'chapterRows');
    add(`${tag} 章节页显示六关最高星级与全部已获得称号`,
      rows.length === 6 && rows.every((r, i) => r.title.includes('★★★') && r.detail.includes('称号「' + STAGES[i].name + '」 已获得') && r.button === '再挑战'),
      JSON.stringify(rows.map(r => ({ title: r.title, tail: r.detail.slice(-24), button: r.button }))), '真实章节页');
    const after = await ev(page, 'snapshot');
    const legacyKeys = ['nightshift-career-v1', 'nightshift-record-v1-weather-auto-standard-6', 'nightshift-cup-v1-3',
      'nightshift-cup-v1-6', 'nightshift-favorites-v1', 'nightshift-daily-player'];
    add(`${tag} 章节进度不影响旧生涯/成绩/杯赛/收藏/每日且无云覆盖写入`,
      legacyKeys.every(k => after.split('\n').includes(k + '=' + baseSave(loggedIn)[k])) &&
      !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
      Object.values((await st(page)).rewardCalls).every(v => v === 0) && errs.length === 0,
      JSON.stringify({ legacyKeys, rpc: (await ev(page, 'rpc')).map(c => c.name), errs }), '存储快照+模拟SDK');
  } finally { await ctx.close(); }
}

// 4. 存档兼容、坏档、写入失败、离线、模拟云收集/恢复/撤销、自由赛制不变
async function verifyStorage(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[C 存储与兼容 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const snap0 = await ev(page, 'snapshot');
    await openCareerChapter(page, cdp, vp);
    const rows0 = await ev(page, 'chapterRows');
    add(`${tag} 旧档无章节键时视为空章节、旧成就与生涯不被迁移`,
      rows0.every(r => r.title.includes('未通关')) && (await ev(page, 'chapterRaw')) === null &&
      snap0.split('\n').includes('nightshift-career-v1=' + baseSave(loggedIn)['nightshift-career-v1']),
      JSON.stringify({ stars: rows0.map(r => r.title), raw: await ev(page, 'chapterRaw') }), '真实章节页');
    // 写入失败
    await ev(page, 'setStorageFail', true);
    const failed = await ev(page, 'starCase', 'port-podium', 'three');
    await ev(page, 'setStorageFail', false);
    add(`${tag} [探针] 本地存储写入失败时不宣称获得称号且保留原档`,
      failed.stars === 3 && failed.result.includes('任务完成') && failed.raw === null &&
      failed.stats.some(x => x.includes('保存失败，请检查本地存储后重试')) &&
      !failed.stats.some(x => x.includes('已获得')),
      JSON.stringify({ stars: failed.stars, stats: failed.stats, raw: failed.raw }), '真实 finish()+存储故障注入');
    // 损坏档
    await ev(page, 'home');
    await ev(page, 'setChapterRaw', '{broken');
    await openCareerChapter(page, cdp, vp);
    let list = await ev(page, 'layout', '#careerList');
    add(`${tag} 损坏章节档提示且不被覆盖`,
      list.text.includes('章节存档无法读取') && (await ev(page, 'chapterRaw')) === '{broken',
      JSON.stringify({ text: list.text, raw: await ev(page, 'chapterRaw') }), '真实章节页');
    const blockedCase = await ev(page, 'starCase', 'port-podium', 'three');
    add(`${tag} [探针] 损坏档下完成任务不覆盖原始数据且不宣称发奖`,
      blockedCase.stats.some(x => x.includes('保存失败')) && (await ev(page, 'chapterRaw')) === '{broken',
      JSON.stringify({ stats: blockedCase.stats, raw: await ev(page, 'chapterRaw') }), '真实 finish()+探针');
    // 未来版本
    const future = JSON.stringify({ version: 99, stages: {}, awarded: [] });
    await ev(page, 'home');
    await ev(page, 'setChapterRaw', future);
    await openCareerChapter(page, cdp, vp);
    list = await ev(page, 'layout', '#careerList');
    add(`${tag} 未来版本章节档提示且不被覆盖`,
      list.text.includes('章节存档无法读取') && (await ev(page, 'chapterRaw')) === future,
      JSON.stringify({ text: list.text, raw: await ev(page, 'chapterRaw') }), '真实章节页');
    // 正常进度 + 模拟云快照收集/恢复/撤销
    await ev(page, 'setChapterRaw', JSON.stringify({ version: 1, stages: {
      'port-podium': { stars: 3, bestTimeMs: 30000 } }, awarded: ['title-port-podium'] }));
    const cloud = await page.evaluate(() => window.__saveProbe.cloudSave());
    const chapterInCloud = cloud.data[KEY] === (await ev(page, 'chapterRaw'));
    const cloudPayload = await page.evaluate(() => window.__saveProbe.replacementCloud({ 'port-podium': { stars: 1, bestTimeMs: 50000 } }));
    const applied = await page.evaluate(c => window.__saveProbe.cloudApply(c), cloudPayload);
    await ev(page, 'home');
    await openCareerChapter(page, cdp, vp);
    const afterApply = await ev(page, 'chapterRows');
    const undone = await page.evaluate(() => window.__saveProbe.cloudUndo());
    await ev(page, 'home');
    await openCareerChapter(page, cdp, vp);
    const afterUndo = await ev(page, 'chapterRows');
    add(`${tag} 模拟云快照收集章节键、恢复与撤销后章节页从本地重读`,
      chapterInCloud && applied.written > 0 && applied.back &&
      afterApply[0].title.includes('★') && !afterApply[0].title.includes('★★★') &&
      undone.written > 0 && afterUndo[0].title.includes('★★★') && afterUndo[0].detail.includes('称号「冲上领奖台」 已获得'),
      JSON.stringify({ chapterInCloud, applied, undone, afterApply: afterApply[0], afterUndo: afterUndo[0] }), '模拟云存档+真实章节页');
    // 离线游玩与自由赛制不变
    await ev(page, 'home');
    const freeP = await ev(page, 'freePursuitProbe');
    const freeC = await ev(page, 'freeCheckpointProbe');
    const bayFree = await ev(page, 'bayFreeProbes');
    add(`${tag} 离线可玩且自由赛制设置未被章节改变`,
      freeP.mode === 'pursuit' && freeP.cars === 2 && near(freeP.carD[1], 80, 1e-6) &&
      freeC.mode === 'checkpoint' && near(freeC.remaining, 9, 1e-9) && freeC.bonus === 7 &&
      bayFree.pursuit === 'blocked' && bayFree.checkpoint === 'blocked',
      JSON.stringify({ freeP, freeC, bayFree }), '真实主循环+离线上下文');
    add(`${tag} 存储与兼容验证无云覆盖写入、无脚本错误`,
      !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: (await ev(page, 'rpc')).map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 5. 既有 B1-B3 / A5 / 旧档与未完成杯赛回归
async function verifyRegression(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[C 回归 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const snap0 = await ev(page, 'snapshot');
    const elim = await ev(page, 'eliminationRound');
    add(`${tag} B1 末位淘汰五轮 6→5→4→3→2→1 与旧成绩不变`,
      elim.counts.join(',') === '6,5,4,3,2,1' && elim.result?.reason === 'win' &&
      (await ev(page, 'snapshot')) === snap0,
      JSON.stringify(elim), '主循环');
    await ev(page, 'home');
    const mods = await page.evaluate(() => document.getElementById('modes').open);
    if (!mods) await page.locator('#moreModes').click();
    if (vp.touch) await cdpTap(cdp, page, '#pursuitStart'); else await page.locator('#pursuitStart').click();
    const p = await st(page);
    add(`${tag} B3 自由追击仍夜港 80 m 双车专业难度`,
      p.mode === 'pursuit' && p.courseId === 'port' && p.cars === 2 && near(p.carD[1], 80, 1e-6) && p.difficulty === 1 && !p.chapterRun,
      JSON.stringify({ mode: p.mode, course: p.courseId, carD: p.carD, difficulty: p.difficulty }), '真实入口');
    await exitRace(page);
    if (!(await page.evaluate(() => document.getElementById('modes').open))) await page.locator('#moreModes').click();
    if (vp.touch) await cdpTap(cdp, page, '#checkpointStart'); else await page.locator('#checkpointStart').click();
    const c = await st(page);
    add(`${tag} B3 自由续时仍夜港 9 秒 + 7 秒三点`,
      c.mode === 'checkpoint' && c.courseId === 'port' && near(c.checkpoint?.remaining, 9, 1e-9) &&
      c.checkpoint?.bonus === 7 && c.checkpoint?.points?.length === 3 && !c.chapterRun,
      JSON.stringify({ mode: c.mode, course: c.courseId, cp: c.checkpoint }), '真实入口');
    await exitRace(page);
    if (vp.touch) await cdpTap(cdp, page, '#moreTools'); else await page.locator('#moreTools').click();
    if (vp.touch) await cdpTap(cdp, page, '#legacyTrial'); else await page.locator('#legacyTrial').click();
    const v1 = await st(page);
    add(`${tag} A5 经典 v1 计时入口不变`,
      v1.trial === true && v1.preferred === 1 && !v1.chapterRun,
      JSON.stringify({ phase: v1.phase, trial: v1.trial, preferred: v1.preferred }), '真实入口');
    await exitRace(page);
    await page.locator('#trial').click();
    const v2 = await st(page);
    add(`${tag} A5 首页 v2 计时入口不变`,
      v2.trial === true && v2.preferred === 2 && !v2.chapterRun,
      JSON.stringify({ phase: v2.phase, trial: v2.trial, preferred: v2.preferred }), '真实入口');
    await exitRace(page);
    await page.locator('#cupButton').click();
    const series = await ev(page, 'seriesInfo');
    add(`${tag} 未完成锦标赛与旧档读取正常`,
      series.open && series.savedRounds === 1 && series.boardSize === 3 &&
      snap0.split('\n').includes('nightshift-cup-v1-3=' + baseSave(loggedIn)['nightshift-cup-v1-3']),
      JSON.stringify(series), '真实面板');
    await page.locator('#cupQuit').click();
    const idx = await ev(page, 'seasonIndices');
    add(`${tag} 旧三站与六站顺序及 R1 校验不变`,
      idx.three.join(',') === '5,1,3' && idx.six.join(',') === '5,0,1,2,3,4' && idx.r1 === false,
      JSON.stringify(idx), '核心函数');
    add(`${tag} 回归无云覆盖写入、无脚本错误`,
      !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: (await ev(page, 'rpc')).map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const vps = VIEWPORTS, states = [false, true];
  const partArg = (process.argv.find(a => a.startsWith('--part=')) || '').split('=')[1] || 'all';
  const one = process.argv.includes('--one');
  const useVps = one ? [vps[0]] : vps;
  const useStates = one ? [false] : states;
  try {
    if (partArg === 'all' || partArg === 'entry') for (const vp of useVps) for (const loggedIn of useStates) await verifyEntry(browser, vp, loggedIn);
    if (partArg === 'all' || partArg === 'stages') for (const vp of useVps) for (const loggedIn of useStates) await verifyStages(browser, vp, loggedIn, one || process.argv.includes('--drive'));
    if (partArg === 'all' || partArg === 'stars') for (const vp of useVps) for (const loggedIn of useStates) await verifyStars(browser, vp, loggedIn);
    if (partArg === 'all' || partArg === 'storage') for (const vp of useVps) for (const loggedIn of useStates) await verifyStorage(browser, vp, loggedIn);
    if (partArg === 'all' || partArg === 'regression') for (const vp of useVps) for (const loggedIn of useStates) await verifyRegression(browser, vp, loggedIn);
  } finally { await browser.close(); }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(HTML)).digest('hex');
  const report = {
    meta: { at: new Date().toISOString(), node: process.version, htmlSha256: sha, part: partArg, one,
      env: '桌面 Chrome Playwright 模拟 402×776 / 776×402 / 1280×800；离线 game.invalid + 内存桩 SDK + 合成存档 10007；非实体真机、非微信内核' },
    summary: { total: results.length, passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length },
    results,
  };
  fs.writeFileSync(path.join(OUT, one ? 'c-career-quick-report.json' : 'c-career-browser-report.json'), JSON.stringify(report, null, 2));
  console.log('C 章节浏览器验收：', report.summary, 'sha', sha.slice(0, 12));
  for (const r of results.filter(r => !r.ok)) console.log('FAIL', r.item, r.detail.slice(0, 600));
  if (report.summary.failed) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
