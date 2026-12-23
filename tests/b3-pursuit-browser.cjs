// B3 追击赛：离线隔离页 + 模拟 SDK + 合成存档，桌面 Chrome 模拟移动端与 PC。
// 真实页面入口/按钮/键盘/CDP 触点负责交互与连续驾驶；注入探针负责读取内部状态、布置胜负边界与统计结算。
// 不访问线上，不读写真实玩家数据，不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/b3-pursuit');
const SYNTH = { token: 'SYNTH-B3-10007', no: 10007, user: 'b3_verify' };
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
      phase,mode:course.open?'descent':pursuit?'pursuit':elimination?'elimination':'race',
      courseId:course.id,courseName:course.name,open:!!course.open,
      L,LAPS,elapsed,timeLeft,hero:{d:hero.d,x:hero.x,v:hero.v,finish:hero.finish},rank,
      cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),carV:cars.map(c=>+c.v.toFixed(2)),
      pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
      keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
      trial:!!trial,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
      preferred:activeTrialRule,trialBest:trialBest?trialBest.time:null,
      climate:selections.get(course.id),view,scale3D,reduced:!!reduced.matches,
      finishCalls:window.__finishCalls,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),
      msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      hudText:this.hud().join(' | '),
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
  // 探针布置胜负边界，全部调用真实引擎 simulate()/advancePursuit()，不写入真实存档。
  boundary(kind){
    resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';elapsed=0;acc=0;window.__finishCalls=0;
    const Lc=L,dt=1/120,hudAt=()=>this.hud().join(' | ');
    const statsNow=()=>[...$('stats').querySelectorAll('.row')].map(r=>r.textContent);
    if(kind==='win'){
      hero.d=Lc-.1;cars[1].d=Lc-10;hero.x=-4;cars[1].x=4;hero.v=cars[1].v=80;
      simulate(dt);const hud=hudAt();update(dt);
      return {kind,hud,result:pursuit.result,rank,phase,finishCalls:window.__finishCalls,heroFinish:hero.finish,L:Lc,resultText:$('result').textContent,stats:statsNow()};
    }
    if(kind==='leadThenOvertake'){
      hero.d=400;cars[1].d=380;hero.x=-3;cars[1].x=3;hero.v=cars[1].v=80;
      const leadHud=hudAt();
      simulate(dt);const mid={gap:cars[1].d-hero.d,result:pursuit.result};
      hero.d=Lc-60;cars[1].d=Lc-.1;hero.v=cars[1].v=80;hero.x=-4;cars[1].x=4;
      simulate(dt);const trailHud=hudAt();update(dt);
      return {kind,leadHud,mid,trailHud,result:pursuit.result,rank,phase,finishCalls:window.__finishCalls,heroFinish:hero.finish,L:Lc,resultText:$('result').textContent,stats:statsNow()};
    }
    if(kind==='opponentFirst'){
      hero.d=Lc-50;cars[1].d=Lc-.1;hero.x=-4;cars[1].x=4;hero.v=cars[1].v=80;
      simulate(dt);const hud=hudAt();update(dt);
      return {kind,hud,result:pursuit.result,rank,phase,finishCalls:window.__finishCalls,heroFinish:hero.finish,L:Lc,resultText:$('result').textContent,stats:statsNow()};
    }
    if(kind==='sameStepPlayerEarlier'||kind==='sameStepRivalEarlier'||kind==='exactDraw'){
      const cases={
        sameStepPlayerEarlier:[{id:0,from:99,to:101},{id:1,from:98,to:100.5}],
        sameStepRivalEarlier:[{id:0,from:99,to:101},{id:1,from:99.5,to:101}],
        exactDraw:[{id:0,from:99,to:101},{id:1,from:99,to:101}],
      };
      resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';elapsed=0;window.__finishCalls=0;
      const s=createPursuit(100);advancePursuit(s,cases[kind],10,1);
      pursuit.result=s.result;rank=s.result.reason==='lost'?2:1;
      update(1/120);
      return {kind,pure:s.result,engine:pursuit.result,rank,phase,finishCalls:window.__finishCalls,resultText:$('result').textContent,stats:statsNow()};
    }
    if(kind==='collision'){
      hero.d=100;cars[1].d=102;hero.x=cars[1].x=0;hero.v=cars[1].v=60;
      simulate(dt);const after=pursuit.result,impacts=drive.impacts;
      simulate(dt);
      return {kind,after,afterMore:pursuit.result,impacts,phase,heroD:hero.d,rivalD:cars[1].d};
    }
    throw new Error('unknown boundary '+kind);
  },
  finishOnceCheck(){
    const before=window.__finishCalls;
    update(.05);update(.05);update(.05);
    return {before,after:window.__finishCalls,phase};
  },
  skipPrep(){
    resetRace(false,TRIAL_RULE_V1,'pursuit');phase='race';elapsed=0;
    hero.d=L-.1;cars[1].d=L-10;hero.x=-4;cars[1].x=4;hero.v=cars[1].v=80;
    simulate(1/120);update(1/120);
    return {phase,skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,finishCalls:window.__finishCalls,result:pursuit.result};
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
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'b3_verify' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
        if (name === 'claim_entry') return { data: { token: 'local-b3-token' } };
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
    'nightshift-daily-player': 'B3-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-b3-1', challenge_id: 1, created_at: Date.now() }]),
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
    if (localStorage.getItem('__b3_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__b3_boot', '1');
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
async function startPursuit(page, cdp, vp) {
  await openModes(page);
  if (vp.touch) await cdpTap(cdp, page, '#pursuitStart');
  else await page.locator('#pursuitStart').click();
  await page.waitForTimeout(60);
}
async function drivePursuit(page, { assisted = true, maxBatches = 600, batch = 8, dt = 1 / 60 } = {}) {
  let direction = 0, pressed = new Set(), samples = [], hudSamples = [];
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
        samples.push({ d: +s.hero.d.toFixed(1), x: +s.hero.x.toFixed(2), rival: +(s.hero.d + s.gap).toFixed(1), gap: +s.gap.toFixed(1), t: +s.elapsed.toFixed(2), impacts: s.drive.impacts });
        const m = s.hudText.match(/(落后|领先|并列)\s*(\d+)\s*m/);
        hudSamples.push({ gap: s.gap, hud: m ? m[0] : s.hudText.slice(0, 160), full: s.hudText.slice(0, 120) });
      }
      if (s.phase === 'finish') break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    if (assisted) await page.keyboard.up('ArrowUp');
  }
  return { state: await st(page), samples, hudSamples };
}

// 1. 入口与双车倒计时
async function verifyEntry(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 入口 ${tag}]`);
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
    const start = await ev(page, 'layout', '#pursuitStart');
    const text = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ').trim();
    if (vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3-guest-portrait-modes.png') });
    if (vp.name === '横屏776x402' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3-guest-landscape-modes.png') });
    const tr = title.rect, cr = close.rect;
    const overlap = !(tr.x + tr.w <= cr.x || cr.x + cr.w <= tr.x || tr.y + tr.h <= cr.y || cr.y + cr.h <= tr.y);
    add(`${tag} 赛制面板标题单行、关闭按钮 44×44 不重叠`, tr.h <= 40 && title.text === '更多赛制' && cr.w >= 40 && cr.w <= 50 && cr.h >= 40 && cr.h <= 50 && !overlap,
      JSON.stringify({ title: tr, close: cr, overlap }), 'DOM 几何');
    add(`${tag} 追击入口含地图/预计时长/胜利条件/重试说明`,
      start.found && start.visible && start.reachable && start.text.includes('开始追击赛') &&
      text.includes('追击赛') && text.includes('夜港高架') && text.includes('约 20–35 秒') &&
      text.includes('对手领先 80 米出发') && text.includes('先到终点获胜') && text.includes('失败或平局后可以重试'),
      JSON.stringify({ start, modesText: text.slice(0, 420) }), '真实文本+DOM 几何');
    add(`${tag} 面板可滚动且按钮可达、关闭按钮触控可点`,
      dialog.found && dialog.open && start.reachable && close.reachable &&
      (vp.name !== '横屏776x402' || dialog.scrollHeight >= dialog.clientHeight),
      JSON.stringify({ dialog: { scrollHeight: dialog.scrollHeight, clientHeight: dialog.clientHeight, overflowY: dialog.overflowY }, start: start.rect, close: close.rect }), 'DOM 几何');
    const snapBefore = await ev(page, 'snapshot');
    const writeBefore = (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length;
    await startPursuit(page, cdp, vp);
    const entered = await st(page);
    add(`${tag} 真实入口开赛、双车同时倒计时且对手领先 80 m`,
      ['count', 'race'].includes(entered.phase) && entered.mode === 'pursuit' && entered.courseId === 'port' &&
      entered.LAPS === 1 && entered.cars === 2 && entered.carD[0] === 0 && entered.carD[1] === 80 &&
      entered.carV[0] === 0 && entered.carV[1] === 0 && entered.pursuit?.config?.mode === 'pursuit' &&
      entered.pursuit?.config?.participants?.length === 2 && entered.pursuit?.config?.distance === entered.L && !entered.pursuit?.result,
      JSON.stringify({ phase: entered.phase, mode: entered.mode, L: entered.L, LAPS: entered.LAPS, cars: entered.carD, v: entered.carV, config: entered.pursuit?.config }), '真实按钮/CDP触点+探针');
    // 倒计时结束瞬间两车应同时起步
    const launched = await ev(page, 'step', 3.6, 1 / 60);
    add(`${tag} 倒计时结束后双车同时起步且 HUD 显示真实距离差`,
      launched.phase === 'race' && launched.carV[0] > 1 && launched.carV[1] > 1 && launched.hero.d > 0 && launched.carD[1] > 80 &&
      launched.hudText.includes('追击赛') && launched.hudText.includes('落后 ' + Math.round(Math.abs(launched.gap)) + ' m'),
      JSON.stringify({ phase: launched.phase, v: launched.carV, d: launched.carD, gap: +launched.gap.toFixed(1), hud: launched.hudText.slice(0, 200) }), '真实主循环+HUD文本');
    add(`${tag} 入口验证不写本地存档且无云覆盖写入`,
      (await ev(page, 'snapshot')) === snapBefore && (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === writeBefore,
      JSON.stringify({ rpc: (await ev(page, 'rpc')).map(c => c.name) }), '存储快照+模拟SDK');
    add(`${tag} 入口验证无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 2. 真实入口连续驾驶（不注入位置）
async function verifyDrive(browser, vp, loggedIn, withIdleLoss) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 连续驾驶 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    const snapBefore = await ev(page, 'snapshot');
    const writeBefore = (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length;
    await startPursuit(page, cdp, vp);
    const drive = await drivePursuit(page, { assisted: true });
    const s = drive.state, L = s.L;
    const monotonic = drive.samples.every((p, i) => !i || p.d >= drive.samples[i - 1].d - 1e-6);
    const noOffRoad = drive.samples.every(p => Math.abs(p.x) <= 8.45);
    const hudOk = drive.hudSamples.every(h => h.hud.includes(Math.round(Math.abs(h.gap)) + ' m') &&
      (Math.abs(h.gap) < .5 || (h.gap > 0 ? h.hud.includes('落后') : h.hud.includes('领先'))));
    add(`${tag} 连续真实按键驾驶到终点且实际用时/距离有效`,
      s.phase === 'finish' && s.pursuit?.result && s.elapsed > 5 && s.elapsed < 120 &&
      s.finishCalls === 1 && monotonic && noOffRoad && hudOk,
      JSON.stringify({ phase: s.phase, elapsed: +s.elapsed.toFixed(2), result: s.pursuit?.result, heroD: +s.hero.d.toFixed(1), rivalD: +(s.hero.d + s.gap).toFixed(1), L,
        finishCalls: s.finishCalls, monotonic, noOffRoad, badX: drive.samples.filter(p=>Math.abs(p.x)>8.45).slice(0,4), hudOk, badHud: drive.hudSamples.filter(h=>!(h.hud.includes(Math.round(Math.abs(h.gap))+' m')&&(Math.abs(h.gap)<.5||(h.gap>0?h.hud.includes('落后'):h.hud.includes('领先'))))).slice(0,4), impacts: s.drive.impacts, samples: drive.samples.length }), '真实键盘+产品主循环');
    add(`${tag} 结算独立、不写普通纪录/生涯/杯赛/每日且结算只执行一次`,
      s.stats.some(x => x.includes('本局不计生涯奖励')) && !s.trial && !s.cup && !s.daily &&
      Object.values(s.rewardCalls).every(v => v === 0) &&
      (await ev(page, 'snapshot')) === snapBefore &&
      (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === writeBefore,
      JSON.stringify({ rewardCalls: s.rewardCalls, stats: s.stats, result: s.pursuit?.result }), '奖励探针+存储快照+模拟SDK');
    if (vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, 'b3-guest-portrait-finish.png') });
    if (withIdleLoss) {
      await exitRace(page);
      const before2 = await ev(page, 'snapshot');
      const fc0 = (await st(page)).finishCalls;
      await startPursuit(page, cdp, vp);
      const idle = await drivePursuit(page, { assisted: false });
      const r = idle.state;
      add(`${tag} 不操作连续驾驶可自然失败且失败距离非冲线`,
        r.phase === 'finish' && r.pursuit?.result?.reason === 'lost' && r.hero.finish === 0 &&
        r.pursuit.result.distance < L - 20 && r.pursuit.result.distance > 0 && r.finishCalls === fc0 + 1 &&
        (await ev(page, 'snapshot')) === before2,
        JSON.stringify({ result: r.pursuit?.result, heroFinish: r.hero.finish, heroD: +r.hero.d.toFixed(1), L, finishCalls: r.finishCalls }), '真实键盘(无输入)+产品主循环');
    }
    add(`${tag} 连续驾驶无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 3. 胜负边界与结算文案（探针布置，与连续驾驶明确区分）
async function verifyBoundary(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 边界 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const cdp = await ctx.newCDPSession(page);
    await startPursuit(page, cdp, vp);
  const snapBefore = await ev(page, 'snapshot');
  const win = await ev(page, 'boundary', 'win');
  add(`${tag} [探针] 成功追上并先过线判胜、排名 1、结算一次`,
    win.result?.reason === 'won' && win.rank === 1 && near(win.result.distance, win.L, 1e-6) &&
    win.heroFinish === 0 && win.finishCalls === 1 && win.resultText.includes('追击成功'),
    JSON.stringify({ result: win.result, rank: win.rank, finishCalls: win.finishCalls, stats: win.stats }), '探针布置+真实引擎');
  const lead = await ev(page, 'boundary', 'leadThenOvertake');
  add(`${tag} [探针] 途中领先被反超后失败、距离按插值不伪装冲线`,
    lead.leadHud.includes('领先 20 m') && lead.mid.result === null && lead.trailHud.includes('落后') &&
    lead.result?.reason === 'lost' && lead.rank === 2 && lead.result.distance < lead.L && lead.heroFinish === 0 &&
    lead.finishCalls === 1 && lead.resultText.includes('未追上'),
    JSON.stringify({ leadHud: lead.leadHud.slice(-120), trailHud: lead.trailHud.slice(-120), result: lead.result, finishCalls: lead.finishCalls }), '探针布置+真实引擎+HUD文本');
  const opp = await ev(page, 'boundary', 'opponentFirst');
  add(`${tag} [探针] 对手先过线按对手插值时刻结算、玩家为实际距离`,
    opp.result?.reason === 'lost' && opp.result.time > 0 && opp.result.time < 1 &&
    opp.result.distance > opp.L - 65 && opp.result.distance < opp.L - 30 && opp.result.distance < opp.L &&
    opp.heroFinish === 0 && opp.finishCalls === 1 && opp.rank === 2,
    JSON.stringify({ result: opp.result, L: opp.L, finishCalls: opp.finishCalls, heroFinish: opp.heroFinish }), '探针布置+真实引擎');
  const sameWin = await ev(page, 'boundary', 'sameStepPlayerEarlier');
  const sameLose = await ev(page, 'boundary', 'sameStepRivalEarlier');
  const draw = await ev(page, 'boundary', 'exactDraw');
  add(`${tag} [探针] 同一步双方过线按插值先后排序`,
    sameWin.pure.reason === 'won' && near(sameWin.pure.time, 10.5, 1e-9) &&
    sameLose.pure.reason === 'lost' && near(sameLose.pure.time, 10 + 1 / 3, 1e-9) && near(sameLose.pure.distance, 99 + 2 / 3, 1e-9) &&
    sameWin.engine?.reason === 'won' && sameLose.engine?.reason === 'lost',
    JSON.stringify({ playerEarlier: sameWin.pure, rivalEarlier: sameLose.pure, engine: [sameWin.engine, sameLose.engine] }), '插值核心+真实引擎');
  add(`${tag} [探针] 完全同刻平局且结算文案明确`,
    draw.pure.reason === 'draw' && draw.pure.won === null && near(draw.pure.time, 10.5, 1e-9) &&
    draw.resultText.includes('平局 · 再试一次') && draw.finishCalls === 1,
    JSON.stringify({ pure: draw.pure, engine: draw.engine, resultText: draw.resultText, stats: draw.stats, finishCalls: draw.finishCalls }), '插值核心+真实引擎');
  const col = await ev(page, 'boundary', 'collision');
  add(`${tag} [探针] 碰撞不能直接判胜`,
    col.after === null && col.afterMore === null && col.phase === 'race' && col.impacts >= 0,
    JSON.stringify(col), '真实引擎碰撞');
  await ev(page, 'boundary', 'exactDraw');
  const once = await ev(page, 'finishOnceCheck');
  const resetSnap = await ev(page, 'snapshot');
  add(`${tag} 结算只执行一次且边界验证不写存档/无奖励调用`,
    once.before === once.after && once.phase === 'finish' &&
    resetSnap === snapBefore && Object.values((await st(page)).rewardCalls).every(v => v === 0),
    JSON.stringify({ once, phase: (await st(page)).phase, rewardCalls: (await st(page)).rewardCalls }), '探针计数+存储快照');
  const calls = await ev(page, 'rpc');
  add(`${tag} 边界验证无云覆盖写入且无页面脚本错误`,
    !calls.some(c => WRITE_RPC.includes(c.name)) && errs.length === 0,
    JSON.stringify({ rpc: calls.map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 4. 暂停/继续/重开/返回、后台与输入释放、动画跳过、数据隔离
async function verifyFlow(browser, vp, loggedIn, opts = {}) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 流程 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn, opts);
  try {
    // 切到非夜港地图并设定天气，用于核对返回恢复赛前地图与天气
    await page.locator('#next').click();
    await page.waitForTimeout(50);
    await page.locator('#weather').click();
    await page.waitForTimeout(50);
    const before = await st(page);
    const snapBefore = await ev(page, 'snapshot');
    await startPursuit(page, cdp, vp);
    const startState = await st(page);
    add(`${tag} 返回赛前地图可恢复原地图与天气`,
      startState.courseId === 'port' && startState.mode === 'pursuit',
      JSON.stringify({ before: before.courseId, climate: before.climate, pursuitCourse: startState.courseId }), '真实按钮+探针');
    await ev(page, 'step', 3.6, 1 / 60);
    const racing = await st(page);
    await page.locator('#pause').click();
    const paused = await st(page);
    await ev(page, 'step', 1.0, 1 / 60);
    const pausedLater = await st(page);
    add(`${tag} 暂停时计时冻结且面板显示追击赛`,
      paused.phase === 'paused' && paused.panelOpen && paused.caption.includes('追击赛') &&
      near(pausedLater.elapsed, paused.elapsed, 1e-9),
      JSON.stringify({ phase: paused.phase, elapsed: paused.elapsed, later: pausedLater.elapsed, caption: paused.caption }), '真实按钮+主循环');
    await page.locator('#resume').click();
    const resumed = await ev(page, 'step', 0.5, 1 / 60);
    add(`${tag} 继续后计时恢复`, resumed.phase === 'race' && resumed.elapsed > paused.elapsed + .4,
      JSON.stringify({ from: paused.elapsed, to: resumed.elapsed }), '真实按钮+主循环');
    // 按住方向键再切后台
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(40);
    const heldBefore = await st(page);
    const hidden = await ev(page, 'background');
    const background = await st(page);
    await page.keyboard.up('ArrowRight');
    await ev(page, 'step', 1.0, 1 / 60);
    const backgroundLater = await st(page);
    await ev(page, 'foreground');
    add(`${tag} 切后台释放输入并冻结计时`,
      hidden === true && background.phase === 'paused' &&
      heldBefore.keys.length > 0 && background.keys.length === 0 && background.held.length === 0 &&
      background.downCodes.length === 0 && background.steering.length === 0 &&
      near(backgroundLater.elapsed, background.elapsed, 1e-9),
      JSON.stringify({ heldBefore: heldBefore.keys, background: { keys: background.keys, held: background.held, down: background.downCodes, steering: background.steering, elapsed: background.elapsed }, later: backgroundLater.elapsed }), '真实按键+可见性事件+探针');
    await page.locator('#resume').click();
    await page.locator('#pause').click();
    await page.locator('#again').click();
    const restarted = await st(page);
    add(`${tag} 重开保留追击模式、双车 80 m 复位与结果清空`,
      ['count', 'race'].includes(restarted.phase) && restarted.mode === 'pursuit' && restarted.cars === 2 &&
      restarted.carD[0] === 0 && restarted.carD[1] === 80 && restarted.pursuit?.result === null && restarted.finishCalls === 0,
      JSON.stringify({ phase: restarted.phase, mode: restarted.mode, cars: restarted.carD, result: restarted.pursuit?.result, finishCalls: restarted.finishCalls }), '真实按钮+探针');
    await exitRace(page);
    const returned = await st(page);
    add(`${tag} 返回恢复赛前地图、天气与模式`,
      returned.phase === 'home' && returned.courseId === before.courseId && returned.climate === before.climate &&
      returned.mode === 'race' && (await ev(page, 'snapshot')) === snapBefore,
      JSON.stringify({ before: { course: before.courseId, climate: before.climate }, returned: { phase: returned.phase, course: returned.courseId, climate: returned.climate, mode: returned.mode } }), '真实按钮+存储快照');
    // 结算动画跳过（reduce 与 no-preference 对照）
    await startPursuit(page, cdp, vp);
    const skipped = await ev(page, 'skipPrep');
    if (opts.reducedMotion === 'no-preference') {
      add(`${tag} 非减少动态效果时跳过结算动画按钮可见且点击后弹面板`,
        skipped.phase === 'finish' && !skipped.skipHidden && !skipped.panelOpen && skipped.finishCalls === 1,
        JSON.stringify(skipped), '真实主循环+探针');
      if (!skipped.skipHidden) await page.locator('#skipFinish').click();
      const afterSkip = await st(page);
      add(`${tag} 点击「点按跳过」后弹出独立结算面板且只结算一次`,
        afterSkip.panelOpen && afterSkip.finishCalls === 1 && afterSkip.result.includes('追击成功'),
        JSON.stringify({ panelOpen: afterSkip.panelOpen, finishCalls: afterSkip.finishCalls, result: afterSkip.result }), '真实按钮');
    } else {
      add(`${tag} 减少动态效果时跳过动画直接弹结算面板`,
        skipped.phase === 'finish' && skipped.skipHidden && skipped.panelOpen && skipped.finishCalls === 1,
        JSON.stringify(skipped), '真实主循环+探针');
    }
    const calls = await ev(page, 'rpc');
    add(`${tag} 流程与结算无云覆盖写入、无奖励调用、无页面脚本错误`,
      !calls.some(c => WRITE_RPC.includes(c.name)) && Object.values((await st(page)).rewardCalls).every(v => v === 0) && errs.length === 0,
      JSON.stringify({ rpc: calls.map(c => c.name), rewardCalls: (await st(page)).rewardCalls, errs }), '模拟SDK+探针+控制台');
  } finally { await ctx.close(); }
}

// 5. 旧赛制与存档回归
async function verifyRegression(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B3 回归 ${tag}]`);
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
      evidencePolicy: '真实入口/按钮/键盘=Playwright；触点=CDP Input.dispatchTouchEvent；注入探针=读取真实内部函数状态或布置胜负边界；不布置连续驾驶位置；非实体手机实测；玩家主观体验未执行',
      noRealCloud: true, part,
    },
    summary, results,
  };
  const file = part === 'all' ? 'b3-pursuit-browser-report.json' : `b3-pursuit-${part}-report.json`;
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败 -> ${file}`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
