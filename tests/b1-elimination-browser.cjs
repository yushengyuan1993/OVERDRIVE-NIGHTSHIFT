// B1 末位淘汰赛：离线隔离页 + 模拟 SDK + 合成存档，桌面 Chrome 模拟移动端与 PC。
// 真实页面按钮负责入口、暂停、继续、重开、退出与模式切换；注入探针负责布置过线边界和读取内部状态。
// 不访问线上，不读写真实玩家数据，不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/b1-elimination');
const SYNTH = { token: 'SYNTH-B1-10007', no: 10007, user: 'b1_verify' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'save_upload', 'save_download', 'claim_entry', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__audioTargets=[];
const __origSetTarget=AudioParam.prototype.setTargetAtTime;
AudioParam.prototype.setTargetAtTime=function(v,t,c){window.__audioTargets.push(v);return __origSetTarget.call(this,v,t,c)};
const __origText=text;
text=function(v){if(window.__captureText)window.__captureText.push(String(v));return __origText.apply(null,arguments)};
const __origDot2=dot2;
dot2=function(x,y,r,col){if(window.__captureDots)window.__captureDots.push(r);return __origDot2.apply(null,arguments)};
const __origDrawRacer=drawRacer;
drawRacer=function(){if(window.__captureDraw)window.__captureDraw.push({model:arguments[0],number:arguments[8],eliminated:cars.some(c=>c.eliminated&&(modelOf(c)===arguments[0]||c.id===arguments[8]))});return __origDrawRacer.apply(null,arguments)};
window.__probe={
  ghost(len,sec){const n=Math.round(len/sampleStep),a=[];for(let i=0;i<=n;i++)a.push([Math.round(sec*1000*i/n),0,0,0]);return {time:sec,samples:a}},
  installSynth(){
    if(window.__installShadows===false||localStorage.getItem('__b1_probe')==='1')return {installed:false,keys:[]};
    const len=makeTrack(courses[0].knots).length,keys=[];
    const put=(k,v)=>{localStorage.setItem(k,JSON.stringify(v));keys.push(k)};
    put('nightshift-trial-v1-port',this.ghost(len,61.1));
    put('nightshift-trial-v2-port',this.ghost(len,92.2));
    localStorage.setItem('__b1_probe','1');
    return {installed:true,keys,len};
  },
  state(){
    return {phase,mode:elimination?'elimination':'race',alive:elimination?elimination.active.size:null,
      round:elimination?elimination.round:null,result:elimination?elimination.result:null,
      eliminated:cars.filter(c=>c.eliminated).map(c=>c.id),danger:!!elimination?.danger,
      cars:cars.map(c=>({id:c.id,d:c.d,x:c.x,v:c.v,eliminated:!!c.eliminated,finish:c.finish})),
      msg,notice:$('notice').textContent,caption:$('caption').textContent,resultText:$('result').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      keys:[...keys],held:[...held.entries()],steering:[...steeringPointers.keys()],downCodes:[...downCodes],
      rank,trial:!!trial,cup:!!cup,daily:!!dailyRun,sprint,preferred:activeTrialRule,
      courseId:course.id,courseName:course.name,laps:LAPS,elapsed,
      pb,lapRecord,recordKey:recordKey(),trialBest:trialBest?trialBest.time:null,
      loggedIn:!document.getElementById('accountLoggedIn').hidden,
      profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
      panelOpen:$('panel').open,modesOpen:$('modes').open,
      dailyStatusHidden:$('dailyStatus').hidden,advanceHidden:$('advance').hidden};
  },
  layout(sel){
    const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const hit=document.elementFromPoint(cx,cy);
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2,hit2=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,180),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit2===el||el.contains(hit2)),
      hit:hit===el||el.contains(hit),font:cs.fontSize,color:cs.color,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,overflowY:cs.overflowY,
      open:el.open===true,hidden:el.hidden};
  },
  hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
  captureDraw(){window.__captureDraw=[];let out=[];try{render()}finally{out=window.__captureDraw;window.__captureDraw=null}return out},
  captureMinimap(){window.__captureDots=[];let out=[];try{minimap(0,0,1)}finally{out=window.__captureDots;window.__captureDots=null}return out},
  placeNearLine(){resetRace(false,1,'elimination');phase='race';elapsed=0;cars.forEach((c,i)=>{c.d=L-30-i*2;c.v=0;c.x=i*3-7.5});return this.state()},
  crossLine(){events.length=0;cars.forEach(c=>{if(!c.eliminated){c.d=L-(c.id===5?10:.15);c.v=80;c.x=c.id*3-7.5}});simulate(1/120);const evs=[...events];update(0);return {events:evs,state:this.state()}},
  round(kind){
    resetRace(false,1,'elimination');phase='race';elapsed=0;const counts=[elimination.active.size];
    for(let r=1;r<=5;r++){
      const active=[...elimination.active].sort((a,b)=>a-b);
      const loser=r<5?active[active.length-1]:(kind==='second'?0:active[active.length-1]);
      for(const c of cars)if(!c.eliminated){c.d=r*L-(c.id===loser?10:.15);c.v=80;c.x=c.id*3-7.5}
      simulate(1/120);counts.push(elimination.active.size);
    }
    const result=elimination.result,ids=cars.map(c=>c.id),out=this.state();update(0);
    return {counts,result,ids,state:out,after:this.state()};
  },
  firstOut(){
    resetRace(false,1,'elimination');phase='race';elapsed=0;
    for(const c of cars){c.d=L-(c.id===0?10:.15);c.v=80;c.x=c.id*3-7.5}
    simulate(1/120);const out=this.state(),evs=[...events];update(0);return {state:out,events:evs,after:this.state()};
  },
  finalOut(){
    resetRace(false,1,'elimination');phase='race';elapsed=0;const counts=[elimination.active.size];
    for(let r=1;r<=5;r++){
      const loser=r<5?6-r:0;
      for(const c of cars)if(!c.eliminated){c.d=r*L-(c.id===loser?10:.15);c.v=80;c.x=c.id*3-7.5}
      simulate(1/120);counts.push(elimination.active.size);
    }
    const out=this.state();update(0);return {counts,state:out,after:this.state()};
  },
  danger(){
    resetRace(false,1,'elimination');phase='race';elapsed=0;
    cars.forEach((c,i)=>{c.d=100+i*20;c.v=0;c.x=i*3-7.5});events.length=0;
    simulate(1/120);update(0);
    return {msg,notice:$('notice').textContent,danger:!!elimination?.danger,rank,alive:elimination.active.size,events:[...events]};
  },
  tieOrder(){
    const s=createElimination([0,1,2,3,4,5],100);
    const moves=[5,4,3,2,1,0].map(id=>({id,from:99,to:101}));
    advanceElimination(s,moves,0,1);
    const before=s.eliminated.length;advanceElimination(s,[],2,1);
    return {loser:s.eliminated[0]?.id,time:s.eliminated[0]?.time,count:s.eliminated.length,afterRepeat:s.eliminated.length,stable:before===s.eliminated.length};
  },
  isolation(){
    resetRace(false,1,'elimination');phase='race';elapsed=0;
    const s=elimination;s.active.delete(5);s.eliminated.push({id:5,position:6,time:0});s.round=2;cars[5].eliminated=true;
    cars.forEach((c,i)=>{c.d=c.id===0?100:c.id===5?1000:100-10-i*5;c.v=0;c.x=i*3-7.5});hero.v=0;hero.dx=0;
    simulate(1/120);const rankIgnored=rank;
    cars.forEach((c,i)=>{c.v=0;c.d=c.eliminated?100:-1000-i*20;c.x=0});hero.v=0;hero.d=100;hero.dx=0;slip=0;
    const impacts=drive.impacts;simulate(1/120);
    const collisionIgnored=drive.impacts===impacts&&cars[5].d===100&&slip===0;
    const wakeIgnored=slip===0;
    cars[5].d=hero.d+.2;cars[5].x=hero.x;hero.v=80;events.length=0;simulate(1/120);
    const passIgnored=!events.includes('pass');
    synth.enable(true);
    cars[5].d=100;cars.forEach((c,i)=>{if(!c.eliminated)c.d=-1000-i*20;c.v=0});hero.v=0;
    window.__audioTargets=[];synth.update(.5,false,0,true,0);const near=window.__audioTargets.slice();
    cars[5].d=1000;window.__audioTargets=[];synth.update(.5,false,0,true,0);const far=window.__audioTargets.slice();
    const audioIgnored=near.length>0&&JSON.stringify(near)===JSON.stringify(far);
    const model5=modelOf(cars[5]),draws=this.captureDraw(),dots=this.captureMinimap();
    return {rankIgnored,collisionIgnored,wakeIgnored,passIgnored,audioIgnored,model5,
      drawnEliminated:draws.filter(d=>d.eliminated).length,draws:draws.length,
      aiDots:dots.filter(r=>Math.abs(r-4)<1e-9||Math.abs(r-2.9)<1e-9).length,
      heroDots:dots.filter(r=>Math.abs(r-6)<1e-9||Math.abs(r-4.5)<1e-9).length,
      audioSamples:near.length};
  },
  snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden},
  runLap(){
    if(!trial)throw new Error('runLap requires trial');
    phase='race';keys.clear();held.clear();hero.d=0;hero.x=0;hero.v=78;hero.dx=0;hero.finish=0;elapsed=0;
    while(!hero.finish&&elapsed<300)simulate(1/120);
    if(!hero.finish)throw new Error('lap not finished');
    finish();
    const cb=window.__dailyResult||null;
    return {time:hero.finish,rule:activeTrialRule,key:trialKey(activeTrialRule),caption:$('caption').textContent,result:$('result').textContent,callback:cb};
  },
  runRace(){
    if(trial||cup||dailyRun||elimination)throw new Error('runRace requires ordinary race');
    phase='race';keys.clear();held.clear();hero.d=0;hero.x=0;hero.v=78;hero.dx=0;hero.finish=0;elapsed=0;
    while(!hero.finish&&elapsed<400)simulate(1/120);
    if(!hero.finish)throw new Error('race not finished');
    finish();
    return {time:hero.finish,pb,recordKey:recordKey(),caption:$('caption').textContent,result:$('result').textContent,
      career:readBest('nightshift-career-v1')};
  },
  captureDaily(){
    if(!dailyRun||typeof dailyRun.callback!=='function')throw new Error('daily callback missing');
    window.__dailyResult=null;const cb=dailyRun.callback;dailyRun.callback=r=>{window.__dailyResult=r;cb(r)};
    return {rule:activeTrialRule,key:trialKey(activeTrialRule),daily:!!dailyRun};
  },
  saveProbe(){return window.__saveProbe?{collect:window.__saveProbe.collectSave()}:null}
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
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'b1_verify' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        if (name === 'claim_entry') return { data: { token: 'local-b1-token' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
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
const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
const st = page => ev(page, 'state');
const near = (a, b, eps) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < eps;

function baseSave(loggedIn) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
    'nightshift-garage-v1': JSON.stringify({ owned: [], equipped: [0, 0, 0] }),
    'nightshift-daily-player': 'B1-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-b1-1', challenge_id: 1, created_at: Date.now() }]),
  };
  if (loggedIn) {
    save['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    save['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.user });
  }
  return save;
}

async function makePage(browser, vp, loggedIn, installShadows = true) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  const save = baseSave(loggedIn);
  await ctx.addInitScript(({ token, save, installShadows }) => {
    window.__synthToken = token;
    if (localStorage.getItem('__b1_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__b1_boot', '1');
    }
    window.__installShadows = installShadows;
  }, { token: SYNTH.token, save, installShadows });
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
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs };
}

async function exitRace(page) {
  if (await page.evaluate(() => window.__probe.state().phase) === 'finish') {
    await page.locator('#exit').click();
  } else {
    if (!(await page.evaluate(() => window.__probe.state().panelOpen))) await page.locator('#pause').click();
    await page.locator('#exit').click();
  }
  await page.waitForTimeout(50);
}
async function startElimination(page) {
  await page.locator('#moreModes').click();
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
  await page.locator('#eliminationStart').click();
  await page.waitForTimeout(60);
}
async function waitFinish(page) {
  await page.waitForFunction(() => window.__probe.state().phase === 'finish', null, { timeout: 5000 });
}

async function verifyMain(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B1 主矩阵 ${tag}] 开始`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const boot = await st(page);
    add(`${tag} 合成账号与旧档就绪`, boot.loggedIn === loggedIn &&
      (!loggedIn || boot.profile?.account_no === 10007) && boot.courseId === 'port' && boot.phase === 'home',
      JSON.stringify({ loggedIn: boot.loggedIn, no: boot.profile?.account_no, course: boot.courseId }), '合成上下文');
    const snapshotBefore = await ev(page, 'snapshot');

    // 1. 首页原有入口、更多赛制入口与二级面板。
    const entries = {};
    for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes']) {
      entries[id] = await ev(page, 'layout', '#' + id);
    }
    add(`${tag} 首页原有入口与更多赛制入口存在可达`,
      Object.values(entries).every(x => x.found && x.visible && x.reachable && parseFloat(x.font) >= 11),
      JSON.stringify(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, { visible: v.visible, reachable: v.reachable, font: v.font }]))), 'DOM 几何');
    const collapsed = await page.evaluate(() => ({
      expanded: document.getElementById('moreTools').getAttribute('aria-expanded'),
      panelDisplay: getComputedStyle(document.querySelector('.morePanel')).display,
      text: document.getElementById('legacyTrial').textContent.trim(),
    }));
    await page.locator('#moreTools').click();
    const legacyOpen = await ev(page, 'layout', '#legacyTrial');
    const expanded = await page.locator('#moreTools').getAttribute('aria-expanded');
    await page.locator('#moreTools').click();
    add(`${tag} 经典计时入口默认折叠但可展开操作`,
      collapsed.expanded === 'false' && collapsed.panelDisplay === 'none' && collapsed.text.includes('经典规则计时') &&
      expanded === 'true' && legacyOpen.reachable && legacyOpen.visible,
      JSON.stringify({ ...collapsed, expanded, reachable: legacyOpen.reachable }), 'DOM 几何+真实按钮');

    await page.locator('#moreModes').click();
    await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
    const dialog = await ev(page, 'layout', '#modes');
    const previewText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
    const startLayout = await ev(page, 'layout', '#eliminationStart');
    const closeLayout = await ev(page, 'layout', '#modesClose');
    const titleLayout = await ev(page, 'layout', '#modesTitle');
    const tr = titleLayout.rect, cr = closeLayout.rect;
    const overlap = !(tr.x + tr.w <= cr.x || cr.x + cr.w <= tr.x || tr.y + tr.h <= cr.y || cr.y + cr.h <= tr.y);
    add(`${tag} 赛制面板标题与关闭按钮布局不重叠`,
      !overlap && cr.w <= 60 && tr.h <= 40,
      JSON.stringify({ title: tr, close: cr, overlap, titleText: titleLayout.text }), 'DOM 几何+截图');
    add(`${tag} 赛制面板标题单行且关闭按钮为右上角 44px 图标`,
      tr.h <= 40 && titleLayout.text === '更多赛制' && cr.w >= 40 && cr.w <= 50 && cr.h >= 40 && cr.h <= 50 &&
      cr.x >= tr.x + tr.w - 1 && cr.y <= tr.y + 6,
      JSON.stringify({ title: tr, close: cr, titleText: titleLayout.text }), 'DOM 几何');
    add(`${tag} 赛制预览说明地图时长胜负与重试`,
      previewText.includes('末位淘汰赛') && previewText.includes('夜港高架') && previewText.includes('约 2–3 分钟') &&
      previewText.includes('坚持到最后获胜') && previewText.includes('出局后可以重试'),
      previewText.slice(0, 180), '真实页面文本');
    add(`${tag} 二级面板可滚动且操作按钮可达`, dialog.overflowY === 'auto' && startLayout.reachable &&
      closeLayout.reachable && startLayout.font >= '12px',
      JSON.stringify({ overflow: dialog.overflowY, scroll: [dialog.scrollHeight, dialog.clientHeight], start: startLayout.reachable, close: closeLayout.reachable }), 'DOM 几何');
    await page.locator('#modes').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const afterScroll = await ev(page, 'layout', '#eliminationStart');
    add(`${tag} 面板滚动后开始按钮仍可点击`, afterScroll.reachable, JSON.stringify(afterScroll.rect), '滚动+命中测试');
    if (screenshots && vp.name === '竖屏402x776') await page.screenshot({ path: path.join(OUT, `b1-${loggedIn ? 'login' : 'guest'}-portrait-modes.png`) });
    await page.locator('#modesClose').click();
    add(`${tag} 关闭按钮关闭二级面板`, !(await page.evaluate(() => document.getElementById('modes').open)), '已关闭', '真实按钮');
    await page.locator('#moreModes').click();
    await page.keyboard.press('Escape');
    add(`${tag} Escape 可关闭二级面板`, !(await page.evaluate(() => document.getElementById('modes').open)), '已关闭', '真实键盘');

    // 2. 从真实入口开赛。
    await startElimination(page);
    const entered = await st(page);
    add(`${tag} 真实入口开始淘汰赛并六车发车`, ['count', 'race'].includes(entered.phase) && entered.mode === 'elimination' &&
      entered.alive === 6 && entered.round === 1 && entered.cars.length === 6 &&
      entered.cars.every(c => !c.eliminated) && entered.courseId === 'port' && entered.laps === 5,
      JSON.stringify({ phase: entered.phase, alive: entered.alive, round: entered.round, laps: entered.laps, ids: entered.cars.map(c => c.id) }), '真实按钮');
    add(`${tag} 淘汰赛不进入计时、每日或杯赛`, entered.trial === false && entered.daily === false && entered.cup === false && entered.preferred === 1,
      JSON.stringify({ trial: entered.trial, daily: entered.daily, cup: entered.cup, rule: entered.preferred }), '真实按钮');
    const hudEnter = await ev(page, 'hud');
    add(`${tag} HUD 显示存活人数与淘汰轮`, hudEnter.some(t => t.includes('存活 6')) && hudEnter.some(t => t.includes('淘汰轮')) &&
      hudEnter.some(t => t.includes('1 / 5')) && hudEnter.some(t => t.includes('/ 6')),
      JSON.stringify(hudEnter.filter(t => t.includes('存活') || t.includes('淘汰') || t.includes('/'))), '画布文本捕获');

    // 3. 危险提示、在线前暂停、跨线淘汰反馈与重开。
    const danger = await ev(page, 'danger');
    add(`${tag} 末位危险提示可读`, danger.danger && danger.rank === 6 && danger.alive === 6 &&
      danger.msg.includes('危险 · 当前末位') && danger.notice.includes('危险 · 当前末位'),
      JSON.stringify(danger), '注入探针布置末位状态');
    await ev(page, 'placeNearLine');
    await page.locator('#pause').click();
    const paused = await st(page);
    add(`${tag} 过线前暂停保持六车且显示当前赛制`, paused.phase === 'paused' && paused.alive === 6 &&
      paused.caption.includes('末位淘汰赛') && paused.stats.some(s => s.includes('6')),
      JSON.stringify({ phase: paused.phase, alive: paused.alive, caption: paused.caption, stats: paused.stats }), '真实按钮');
    await page.locator('#resume').click();
    const crossed = await ev(page, 'crossLine');
    add(`${tag} 首轮淘汰后存活数变为五并发出反馈`, crossed.state.alive === 5 && crossed.state.round === 2 &&
      crossed.events.includes('say') && crossed.state.caption.includes('末位淘汰赛') && crossed.state.eliminated.length === 1,
      JSON.stringify({ alive: crossed.state.alive, round: crossed.state.round, msg: crossed.state.msg, eliminated: crossed.state.eliminated }), '注入探针布置过线');
    const hudAfter = await ev(page, 'hud');
    add(`${tag} 淘汰后 HUD 存活数更新`, hudAfter.some(t => t.includes('存活 5')) && hudAfter.some(t => t.includes('/ 5')),
      JSON.stringify(hudAfter.filter(t => t.includes('存活') || t.includes('/'))), '画布文本捕获');
    await page.locator('#pause').click();
    await page.locator('#again').click();
    const restarted = await st(page);
    add(`${tag} 暂停重开恢复六车且保留淘汰赛`, ['count', 'race'].includes(restarted.phase) && restarted.mode === 'elimination' &&
      restarted.alive === 6 && restarted.round === 1 && restarted.result === null &&
      restarted.cars.every(c => !c.eliminated) && restarted.cars.map(c => c.id).join(',') === '0,1,2,3,4,5',
      JSON.stringify({ phase: restarted.phase, alive: restarted.alive, ids: restarted.cars.map(c => c.id) }), '真实按钮');

    // 4. 切后台、失焦、方向变化与输入释放。
    if (vp.touch) {
      const center = await page.evaluate(() => {
        const r = document.getElementById('left').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...center, id: 11, radiusX: 8, radiusY: 8, force: 1 }] });
      await page.waitForTimeout(30);
      const holding = await st(page);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      const hidden = await st(page);
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      add(`${tag} 切后台释放触点并暂停`, holding.steering.length > 0 && hidden.phase === 'paused' &&
        hidden.steering.length === 0 && hidden.held.length === 0 && hidden.downCodes.length === 0,
        JSON.stringify({ heldBefore: holding.steering, phase: hidden.phase, heldAfter: hidden.steering }), 'CDP 触点+合成可见性事件');
      await page.locator('#resume').click();
    } else {
      await page.keyboard.down('ArrowLeft');
      const holding = await st(page);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      const blurred = await st(page);
      await page.keyboard.up('ArrowLeft');
      add(`${tag} 窗口失焦释放键盘并暂停`, holding.keys.includes('left') && blurred.phase === 'paused' &&
        !blurred.keys.includes('left') && blurred.downCodes.length === 0,
        JSON.stringify({ keysBefore: holding.keys, phase: blurred.phase, keysAfter: blurred.keys }), '真实键盘+失焦事件');
      await page.locator('#resume').click();
    }
    const beforeRotate = await st(page);
    await page.setViewportSize({ width: vp.h, height: vp.w });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(60);
    const rotated = await st(page);
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(60);
    let restored = await st(page);
    // 桌面 Chrome 在 setViewportSize 后会触发 blur；若产品因此暂停，则用真实按钮恢复后核对状态。
    if (restored.phase === 'paused') {
      await page.locator('#resume').click();
      restored = await st(page);
    }
    add(`${tag} 方向变化不改变淘汰赛状态且无残留输入`, beforeRotate.mode === 'elimination' && rotated.mode === 'elimination' &&
      restored.alive === beforeRotate.alive && restored.round === beforeRotate.round && restored.keys.length === 0 &&
      restored.held.length === 0 && restored.steering.length === 0 && restored.panelOpen === false,
      JSON.stringify({ before: [beforeRotate.phase, beforeRotate.alive], rotated: [rotated.phase, rotated.alive], restored: [restored.phase, restored.alive, restored.keys.length] }), '视口变化+真实 resize');

    // 5. 边界与隔离探针。
    const tie = await ev(page, 'tieOrder');
    add(`${tag} 同帧过线按插值与稳定 ID 排序`, tie.loser === 5 && near(tie.time, .5, 1e-9) && tie.stable,
      JSON.stringify(tie), '注入探针');
    const iso = await ev(page, 'isolation');
    add(`${tag} 出局车不影响名次、碰撞、尾流、超车与音效`,
      iso.rankIgnored === 1 && iso.collisionIgnored && iso.wakeIgnored && iso.passIgnored && iso.audioIgnored,
      JSON.stringify(iso), '注入探针布置淘汰车贴身');
    add(`${tag} 出局车不绘制于比赛画面和小地图`, iso.drawnEliminated === 0 && iso.aiDots === 8 && iso.heroDots === 2,
      JSON.stringify({ drawn: iso.drawnEliminated, totalDraws: iso.draws, aiDots: iso.aiDots, heroDots: iso.heroDots, model5: iso.model5 }), '注入探针画布调用捕获');

    // 6. 三种名次结算；每种从真实入口重开。
    const champ = await ev(page, 'round', 'win');
    add(`${tag} 五轮决胜存活数 6→5→4→3→2→1`, champ.counts.join(',') === '6,5,4,3,2,1' &&
      champ.ids.join(',') === '0,1,2,3,4,5', JSON.stringify({ counts: champ.counts, ids: champ.ids }), '注入探针布置真实物理过线');
    add(`${tag} 全程领先夺冠名次与结算`, champ.result?.position === 1 && champ.result?.reason === 'win' &&
      champ.after.phase === 'finish' && champ.after.resultText.includes('获胜 · 第 1 名') &&
      champ.after.advanceHidden === true && champ.after.stats.some(s => s.includes('本局不计生涯奖励')),
      JSON.stringify({ result: champ.result, text: champ.after.resultText, stats: champ.after.stats }), '注入探针+真实结算面板');
    if (screenshots && vp.name === '横屏776x402') await page.screenshot({ path: path.join(OUT, `b1-${loggedIn ? 'login' : 'guest'}-landscape-finish.png`) });
    await page.locator('#again').click();
    await page.waitForTimeout(50);
    await startEliminationViaAgain(page);
    const first = await ev(page, 'firstOut');
    add(`${tag} 玩家首轮出局显示第六名`, first.state.result?.position === 6 && first.state.result?.reason === 'eliminated' &&
      first.after.phase === 'finish' && first.after.resultText.includes('已淘汰 · 第 6 名'),
      JSON.stringify({ result: first.state.result, text: first.after.resultText }), '注入探针+真实结算面板');
    await page.locator('#again').click();
    await page.waitForTimeout(50);
    const second = await ev(page, 'finalOut');
    add(`${tag} 决赛出局显示第二名`, second.state.result?.position === 2 && second.state.result?.reason === 'eliminated' &&
      second.after.phase === 'finish' && second.after.resultText.includes('已淘汰 · 第 2 名'),
      JSON.stringify({ counts: second.counts, result: second.state.result, text: second.after.resultText }), '注入探针+真实结算面板');

    // 7. 返回首页、普通竞速对照与数据隔离。
    await page.locator('#exit').click();
    const home = await st(page);
    add(`${tag} 返回首页清除淘汰赛状态`, home.phase === 'home' && home.mode === 'race' && home.alive === null &&
      home.courseId === 'port' && home.modesOpen === false,
      JSON.stringify({ phase: home.phase, mode: home.mode, alive: home.alive, course: home.courseId }), '真实按钮');
    await page.locator('#start').click();
    await page.waitForTimeout(50);
    const ordinary = await st(page);
    const ordinaryHud = await ev(page, 'hud');
    add(`${tag} 淘汰赛后普通竞速恢复六车全程`, ordinary.mode === 'race' && ordinary.cars.length === 6 &&
      ordinary.cars.every(c => !c.eliminated) && ordinary.trial === false && ordinary.cup === false && ordinary.daily === false &&
      ordinaryHud.some(t => t.includes('/ 6')) && !ordinaryHud.some(t => t.includes('存活')),
      JSON.stringify({ mode: ordinary.mode, hud: ordinaryHud.filter(t => t.includes('/') || t.includes('存活')) }), '真实按钮+画布文本');
    await exitRace(page);

    const snapshotAfter = await ev(page, 'snapshot');
    add(`${tag} 淘汰赛未污染既有纪录、影子、杯赛、生涯、云存档与身份数据`, snapshotAfter === snapshotBefore,
      JSON.stringify({ before: snapshotBefore.length, after: snapshotAfter.length, equal: snapshotAfter === snapshotBefore }), '本地存储全量快照');
    const calls = await ev(page, 'rpc');
    add(`${tag} 模拟 SDK 未见写类或每日成绩请求`, !calls.some(c => WRITE_RPC.includes(c.name)),
      JSON.stringify(calls.map(c => c.name)), '模拟SDK');
    add(`${tag} 无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
    return { entries, iso, calls: calls.map(c => c.name) };
  } finally {
    await ctx.close();
  }
}

async function tapCenter(cdp, page, sel) {
  const pt = await page.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (!pt) throw new Error('touch target missing: ' + sel);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 21, radiusX: 6, radiusY: 6, force: 1 }] });
  await page.waitForTimeout(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(80);
  return pt;
}

async function verifyTouchHit(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  const input = vp.touch ? 'CDP 真实触点' : '真实鼠标点击';
  try {
    await page.locator('#moreModes').click();
    await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
    const closePt = vp.touch ? await tapCenter(cdp, page, '#modesClose') : null;
    if (!vp.touch) await page.locator('#modesClose').click();
    add(`${tag} ${input}命中关闭按钮并关闭面板`,
      !(await page.evaluate(() => document.getElementById('modes').open)),
      JSON.stringify({ point: closePt }), input);

    await page.locator('#moreModes').click();
    await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
    const startPt = vp.touch ? await tapCenter(cdp, page, '#eliminationStart') : null;
    if (!vp.touch) await page.locator('#eliminationStart').click();
    await page.waitForTimeout(60);
    const s = await st(page);
    add(`${tag} ${input}命中开始按钮并进入淘汰赛`,
      ['count', 'race'].includes(s.phase) && s.mode === 'elimination' && s.alive === 6 && s.round === 1,
      JSON.stringify({ point: startPt, phase: s.phase, mode: s.mode, alive: s.alive }), input);
    add(`${tag} 触控复核无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally {
    await ctx.close();
  }
}

async function startEliminationViaAgain(page) {
  // 从结算面板重开后仍在淘汰赛；为下一边界用例显式重置为干净一局。
  await ev(page, 'placeNearLine');
}

async function verifyRegression(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B1 既有功能 ${tag}] 开始`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn, false);
  try {
    const before = await ev(page, 'snapshot');
    // 普通竞速：入口、纪录与生涯仍写旧键。
    await page.locator('#start').click();
    await page.waitForTimeout(50);
    const raceEnter = await st(page);
    add(`${tag} 普通竞速入口保持六车标准赛`, raceEnter.phase === 'count' && raceEnter.mode === 'race' &&
      raceEnter.cars.length === 6 && raceEnter.trial === false && raceEnter.daily === false && raceEnter.cup === false,
      JSON.stringify({ phase: raceEnter.phase, mode: raceEnter.mode, cars: raceEnter.cars.length }), '真实按钮');
    const race = await ev(page, 'runRace');
    add(`${tag} 普通竞速仍写 v1 纪录并增加生涯场次`, near(race.pb, race.time, 1e-6) &&
      race.recordKey.startsWith('nightshift-record-v1-') && race.career.races === 41,
      JSON.stringify({ pb: race.pb, time: race.time, key: race.recordKey, races: race.career.races }), '真实入口+注入探针完赛');
    await exitRace(page);

    // 短局：入口与短程纪录键。
    await page.locator('#sprint').click();
    const sprintHome = await st(page);
    await page.locator('#start').click();
    await page.waitForTimeout(50);
    const sprint = await st(page);
    add(`${tag} 短局入口与赛程隔离保持`, sprintHome.sprint === true && sprint.sprint === true && sprint.mode === 'race' &&
      sprint.recordKey.startsWith('nightshift-record-v1-') && !sprint.recordKey.includes('-standard-'),
      JSON.stringify({ sprint: sprint.sprint, key: sprint.recordKey }), '真实按钮');
    await exitRace(page);
    await page.locator('#sprint').click();

    // 锦标赛：旧存档续赛，不进入淘汰赛。
    await page.locator('#cupButton').click();
    await page.locator('#miniCup').click();
    await page.locator('#cupRace').click();
    await page.waitForTimeout(50);
    const cup = await st(page);
    add(`${tag} 锦标赛入口读取旧赛季且不进入淘汰赛`, cup.cup === true && cup.mode === 'race' && cup.alive === null &&
      ['count', 'race'].includes(cup.phase),
      JSON.stringify({ cup: cup.cup, mode: cup.mode, phase: cup.phase }), '真实按钮');
    await exitRace(page);

    // 新旧单圈计时：首页 v2，更多工具经典 v1。
    await page.locator('#trial').click();
    await page.waitForTimeout(50);
    const v2 = await st(page);
    add(`${tag} 首页单圈计时仍为 v2`, v2.trial === true && v2.preferred === 2 && v2.mode === 'race' && v2.trialBest === null,
      JSON.stringify({ trial: v2.trial, rule: v2.preferred, best: v2.trialBest }), '真实按钮');
    await exitRace(page);
    await page.locator('#moreTools').click();
    await page.locator('#legacyTrial').click();
    await page.waitForTimeout(50);
    const v1 = await st(page);
    add(`${tag} 更多工具经典计时仍为 v1`, v1.trial === true && v1.preferred === 1 && v1.mode === 'race' && v1.trialBest === null,
      JSON.stringify({ trial: v1.trial, rule: v1.preferred, best: v1.trialBest }), '真实按钮');
    await exitRace(page);

    // 每日挑战：入口、v1 规则、回调和不写 v2。
    const v2Before = await page.evaluate(() => localStorage.getItem('nightshift-trial-v2-random-R1-0000001'));
    await page.locator('#dailyButton').click();
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 15000 });
    await page.locator('#dailyStart').click();
    await page.waitForTimeout(100);
    const daily = await ev(page, 'captureDaily');
    const dailyState = await st(page);
    add(`${tag} 每日挑战仍固定 v1 且不进入淘汰赛`, daily.daily === true && daily.rule === 1 &&
      daily.key === 'nightshift-trial-v1-random-R1-0000001' && dailyState.mode === 'race' && dailyState.alive === null,
      JSON.stringify({ ...daily, mode: dailyState.mode }), '真实按钮');
    const dailyLap = await ev(page, 'runLap');
    add(`${tag} 每日成绩回调完整且不写 v2 计时`, dailyLap.callback && Number.isFinite(dailyLap.callback.timeMs) &&
      dailyLap.callback.mapCode === 'R1-0000001' && Array.isArray(dailyLap.callback.samples) &&
      (await page.evaluate(() => localStorage.getItem('nightshift-trial-v2-random-R1-0000001'))) === v2Before,
      JSON.stringify({ timeMs: dailyLap.callback?.timeMs, samples: dailyLap.callback?.samples?.length }), '真实按钮+回调探针');
    await exitRace(page);

    const kept = await page.evaluate(() => ({
      career: JSON.parse(localStorage.getItem('nightshift-career-v1') || '{}'),
      cup: JSON.parse(localStorage.getItem('nightshift-cup-v1-3') || '{}'),
      guest: localStorage.getItem('nightshift-daily-player'),
      v1: localStorage.getItem('nightshift-trial-v1-port'),
      v2: localStorage.getItem('nightshift-trial-v2-port'),
      maps: localStorage.getItem('nightshift-maps-v1'),
    }));
    add(`${tag} 既有玩法仅产生预期存档变化且身份保持不变`,
      kept.career.races === 41 && kept.cup.rounds?.length === 1 &&
      kept.guest === 'B1-TOURIST-00000001' && kept.v1 === null && kept.v2 === null && !!kept.maps,
      JSON.stringify({ races: kept.career.races, rounds: kept.cup.rounds?.length, guest: kept.guest, v1: kept.v1, v2: kept.v2 }), '本地存储快照');
    const calls = await ev(page, 'rpc');
    add(`${tag} 既有功能未触发云覆盖写入或账号写请求`,
      !calls.some(c => ['save_upload', 'recovery_reset', 'account_set_password'].includes(c.name)),
      JSON.stringify(calls.map(c => c.name)), '模拟SDK');
    add(`${tag} 既有功能回归无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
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
    for (const vp of (one ? VIEWPORTS.slice(0, 1) : VIEWPORTS)) {
      for (const loggedIn of (one ? [false] : [false, true])) {
        await verifyMain(browser, vp, loggedIn, !one);
        await verifyTouchHit(browser, vp, loggedIn);
        await verifyRegression(browser, vp, loggedIn);
      }
    }
  } finally {
    await browser.close();
  }
  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, chrome,
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；桌面 Chrome 模拟视口，非实体手机；未验证微信内置浏览器',
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录；账号 10007 为合成账号',
      evidencePolicy: '真实入口/按钮=Playwright 点击；CDP 触点与键盘=浏览器输入事件；注入探针=在浏览器内布置边界和读取真实函数状态；画布文本/绘制计数=包装产品真实绘制函数；非实体手机实测；玩家主观体验未执行',
      noRealCloud: true,
    },
    summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'b1-elimination-browser-report.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
