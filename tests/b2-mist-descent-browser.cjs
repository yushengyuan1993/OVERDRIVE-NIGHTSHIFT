// B2 雾岭下行：离线隔离页 + 模拟 SDK + 合成存档，桌面 Chrome 模拟移动端与 PC。
// 真实页面入口/按钮/键盘/CDP 触点负责交互与连续驾驶；注入探针负责读取内部状态、布置视觉/边界检查与统计几何。
// 不访问线上，不读写真实玩家数据，不构建/提交/推送/部署。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
// --out=<evidence子目录> 用于复验写入独立证据目录，不覆盖首轮报告与截图。
const EVIDENCE_SUBDIR = process.argv.find(a => a.startsWith('--out='))?.split('=')[1] || 'b2-mist-descent';
const OUT = path.join(ROOT, 'docs/superpowers/evidence', EVIDENCE_SUBDIR);
const SYNTH = { token: 'SYNTH-B2-10007', no: 10007, user: 'b2_verify' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'save_upload', 'save_download', 'claim_entry', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__finishCalls=0;
const __origFinish=finish;
finish=function(){window.__finishCalls++;return __origFinish.apply(null,arguments)};
window.__audioTargets=[];
const __origSetTarget=AudioParam.prototype.setTargetAtTime;
AudioParam.prototype.setTargetAtTime=function(v,t,c){window.__audioTargets.push(v);return __origSetTarget.call(this,v,t,c)};
const __origText=text;
text=function(v){if(window.__captureText)window.__captureText.push(String(v));return __origText.apply(null,arguments)};
const __origDot2=dot2;
dot2=function(x,y,r,col){if(window.__captureDots)window.__captureDots.push(r);return __origDot2.apply(null,arguments)};
const __origDrawRacer=drawRacer;
drawRacer=function(){if(window.__captureDraw)window.__captureDraw.push({model:arguments[0],number:arguments[8]});return __origDrawRacer.apply(null,arguments)};
window.__probe={
  state(){
    return {
      phase,mode:course.open?'descent':elimination?'elimination':'race',
      courseId:course.id,courseName:course.name,open:!!course.open,
      L,LAPS,elapsed,hero:{d:hero.d,x:hero.x,v:hero.v,finish:hero.finish},rank,
      cars:cars.length,carDistances:cars.map(c=>+c.d.toFixed(2)),
      descent:descentSession?JSON.parse(JSON.stringify(descentSession)):null,
      elimination:elimination?{round:elimination.round,alive:elimination.active.size,result:elimination.result}:null,
      keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
      trial:!!trial,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
      preferred:activeTrialRule,trialBest:trialBest?trialBest.time:null,
      view,scale3D,reduced:!!reduced.matches,finishCalls:window.__finishCalls,
      msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
      stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
      hudText:this.hud().join(' | '),
      skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,modesOpen:$('modes').open,
      loggedIn:!document.getElementById('accountLoggedIn').hidden,
      profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
      drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
      bend:turnAhead(),shelter:shelterAt(hero.d),
    };
  },
  layout(sel){
    const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const hit=document.elementFromPoint(cx,cy);
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2,hit2=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,200),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit2===el||el.contains(hit2)),
      hit:hit===el||el.contains(hit),font:cs.fontSize,color:cs.color,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,overflowY:cs.overflowY,
      open:el.open===true,hidden:el.hidden,
      attrs:Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]))};
  },
  hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
  captureDraw(){window.__captureDraw=[];let out=[];try{render()}finally{out=window.__captureDraw;window.__captureDraw=null}return out},
  captureMinimap(){window.__captureDots=[];let out=[];try{minimap(0,0,1)}finally{out=window.__captureDots;window.__captureDots=null}return out},
  preview(){
    return {details:$('descentDetails').textContent.trim(),text:$('modes').textContent.replace(/\\s+/g,' ').trim(),
      path:$('forestPreview').getAttribute('d'),origin:[$('forestOrigin').getAttribute('cx'),$('forestOrigin').getAttribute('cy')],
      finish:[$('forestFinish').getAttribute('cx'),$('forestFinish').getAttribute('cy')],
      completed:forestPreviewReady,length:makeOpenTrack(forestCourse.knots).length-1};
  },
  geometry(){
    setTrack(0,forestCourse);
    const start=at(0).p,finish=at(L).p,past=at(L+50).p,before=at(-50).p,buffer=visualTrackAt(L+120).p;
    return {L,LAPS,start,finish,past,before,buffer,preview:path2D,points:track.length,
      bends:bends.map(b=>({...b})),courses:courses.map(c=>c.id),tunnels:forestCourse.tunnels,
      gateClearance:{start:gantryHeightCheck(0),finish:gantryHeightCheck(L)}};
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
  // 探针布置视觉采样位置：仅用于地标/隧道/视野截图，不用于连续驾驶成绩。
  placeAt(frac,viewIndex,scale){
    if(viewIndex!==undefined)view=viewIndex;
    if(scale!==undefined){scale3D=scale;resize()}
    hero.d=L*frac;hero.x=0;hero.v=72;hero.finish=0;phase='race';elapsed=40;
    camera();render();telemetry();
    let lum=null;
    try{
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,px=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);
      let sum=0,n=0,peak=0;
      for(let y=Math.floor(h*.28);y<Math.floor(h*.72);y+=3)for(let x=Math.floor(w*.25);x<Math.floor(w*.75);x+=3){
        const i=(y*w+x)*4,v=.2126*px[i]+.7152*px[i+1]+.0722*px[i+2];sum+=v;n++;if(v>peak)peak=v;
      }
      lum={mean:+(sum/n).toFixed(2),peak:+peak.toFixed(2),samples:n};
    }catch(e){lum={error:String(e)}}
    return {d:hero.d,frac,view,scale3D,lum,bend:turnAhead(),shelter:shelterAt(hero.d),hud:this.hud().join(' | ')};
  },
  // 沿实际网格顶点检查道路走廊净空：记录侵入 |x|<10.5 的顶点及其离地高度。
  clearance(){
    setTrack(0,forestCourse);
    const uploads=[],orig=gl.bufferData;
    gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
    try{cursor=0;forestLandmarks();upload(true);const lm=uploads.pop();cursor=0;forestLandscape();const ls=uploads.pop();
      return {landmarkVertices:lm.length/13,landscapeVertices:ls.length/13,
        vertices:lm.concat(ls),centerline:track.filter((_,i)=>i%5===0).map((p,idx)=>({p:p.p,d:idx*5}))};
    }finally{gl.bufferData=orig;cursor=0}
  },
  bufferView(dd,L){
    hero.d=dd;hero.x=0;hero.v=72;camera();render();telemetry();
    const t=visualTrackAt(visualDistance(hero)),s=at(0).p,f=at(L).p;
    return {d:dd,camEye:eye.map(x=>+x.toFixed(2)),frame:t.p.map(x=>+x.toFixed(2)),
      distToStart:+Math.hypot(t.p[0]-s[0],t.p[2]-s[2]).toFixed(2),
      distToFinish:+Math.hypot(t.p[0]-f[0],t.p[2]-f[2]).toFixed(2)};
  },
  nextBendSweep(){
    setTrack(0,forestCourse);hero.v=72;
    const out=[];
    for(const frac of [0,.14,.2,.28,.4,.5,.6,.65,.72,.8,.9,.99,1]){
      hero.d=L*frac;out.push({frac,bend:turnAhead(),next:nextBend()?{...nextBend()}:null});
    }
    return out;
  },
  // 探针布置的两组 S 弯边界，与 tests/b2-drift.cjs 相同；不等于玩家从起点完整驾驶。
  driftBoundary(first,last,begin,switchAt){
    setTrack(0,forestCourse);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();
    resetRace(false,TRIAL_RULE_V1,'descent');phase='race';cars.length=1;
    hero.d=first.start-130;hero.v=78;hero.x=4;let previous=0,boosts=0;
    while(hero.d<last.end+60&&elapsed<20){
      const s=hero.d+4,dir=s<first.start+begin?0:s<first.end+switchAt?first.dir:s<last.end-2?last.dir:0;
      if(dir!==previous){keys.clear();if(dir){const key=dir>0?'right':'left';keys.add(key);steerTap(key)}previous=dir}
      events.length=0;simulate(1/120);boosts+=events.filter(e=>e==='boost').length;
    }
    return {distance:hero.d,best:drive.best,impacts:drive.impacts,boosts,elapsed};
  },
  regionColor(x0,y0,x1,y1,W,H){
    camera();render();telemetry();
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,sx=w/W,sy=h/H;
    const X0=Math.max(0,Math.floor(x0*sx)),X1=Math.min(w,Math.ceil(x1*sx));
    const Y0=Math.max(0,Math.floor(h-y1*sy)),Y1=Math.min(h,Math.ceil(h-y0*sy));
    if(X1<=X0||Y1<=Y0)return null;
    const px=new Uint8Array((X1-X0)*(Y1-Y0)*4);gl.readPixels(X0,Y0,X1-X0,Y1-Y0,gl.RGBA,gl.UNSIGNED_BYTE,px);
    let r=0,g=0,b=0,n=0;for(let i=0;i<px.length;i+=4){r+=px[i];g+=px[i+1];b+=px[i+2];n++}
    return {n,r:+(r/n).toFixed(1),g:+(g/n).toFixed(1),b:+(b/n).toFixed(1)};
  },
  // 地标屏幕投影，用于核对瀑布/大坝/湖面/小镇是否落在视野中且不遮挡道路与 HUD。
  landmarkProject(frac,view,load){
    setTrack(0,forestCourse);
    const uploads=[],orig=gl.bufferData;
    gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
    try{cursor=0;forestLandmarks();upload(true);const lm=uploads.pop();cursor=0;forestLandscape();const ls=uploads.pop();
      hero.d=L*frac;hero.x=0;hero.v=72;hero.finish=0;phase='race';elapsed=40;camera();
      const pick=(data,hex)=>{const col=[(hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255],out=[];
        for(let i=0;i<data.length;i+=13)if(col.every((v,j)=>Math.abs(data[i+6+j]-v)<1e-5)){
          const q=project([data[i],data[i+1],data[i+2]]);out.push({x:q[0],y:q[1],z:q[2]})}return out};
      const box=pts=>pts.length?{n:pts.length,x0:Math.min(...pts.map(p=>p.x)),x1:Math.max(...pts.map(p=>p.x)),
        y0:Math.min(...pts.map(p=>p.y)),y1:Math.max(...pts.map(p=>p.y)),z0:Math.min(...pts.map(p=>p.z)),z1:Math.max(...pts.map(p=>p.z)),
        onScreen:pts.filter(p=>p.z>0&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H).length}:{n:0,onScreen:0};
      return {W,H,fall:box(pick(lm,0x5abdeb)),cliff:box(pick(lm,0x244651)),lake:box(pick(ls,0x38758b)),
        roof:box(pick(lm,0xc46642)),dam:box(pick(lm,0xd8c395)),damWall:box(pick(lm,0x718994)),
        hud:{top:120,bottom:H-135}};
    }finally{gl.bufferData=orig;cursor=0}
  },
  snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
  rpc(){return window.__rpcCalls||[]},
  ready(){return !document.getElementById('accountButton').hidden},
  setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});return reduced.matches},
  home(){home()},
  background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
  foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))},
  crossFinish(L){
    hero.d=L+.2;hero.v=82;simulate(1/120);update(1/120);
    return {phase,skipHidden:$('skipFinish').hidden,finishCalls:window.__finishCalls,panelOpen:$('panel').open,result:descentSession?.result};
  },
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
    const cb=window.__dailyResult||null;
    return {time:hero.finish,rule:activeTrialRule,key:trialKey(activeTrialRule),caption:$('caption').textContent,callback:cb};
  },
  eliminationRound(){
    resetRace(false,TRIAL_RULE_V1,'elimination');phase='race';elapsed=0;const counts=[elimination.active.size];
    for(let r=1;r<=5;r++){
      const active=[...elimination.active].sort((a,b)=>a-b),loser=r<5?active[active.length-1]:active[active.length-1];
      for(const c of cars)if(!c.eliminated){c.d=r*L-(c.id===loser?10:.15);c.v=80;c.x=c.id*3-7.5}
      simulate(1/120);counts.push(elimination.active.size);
    }
    const result=elimination.result;update(0);return {counts,result,phase};
  },
  seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
  seriesInfo(){const saved=seasons.get(3);return {open:$('series').open,title:$('cupTitle').textContent,info:$('cupInfo').textContent,race:$('cupRace').textContent,boardSize,savedRounds:saved?.rounds?.length??0,nextIndex:stageIndex(saved||{start:5,size:3},saved?.rounds?.length||0)}}
};
function gantryHeightCheck(d){
  const a=at(d);return {p:a.p,u:a.u,f:a.f,roadY:a.p[1],gateY:a.p[1]+8};
}
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.__rpcCalls.push({ name, p });
        if (name === 'resolve_session') return { data: p.p_token === window.__synthToken ? 'uid-synth' : null };
        if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'b2_verify' } };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
        if (name === 'claim_entry') return { data: { token: 'local-b2-token' } };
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
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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
    'nightshift-daily-player': 'B2-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-b2-1', challenge_id: 1, created_at: Date.now() }]),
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
    if (localStorage.getItem('__b2_boot') !== '1') {
      for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
      localStorage.setItem('__b2_boot', '1');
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
  await page.waitForTimeout(40);
}
async function openModes(page) {
  await page.locator('#moreModes').click();
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
}
async function startDescent(page) {
  await openModes(page);
  await page.locator('#descentStart').click();
  await page.waitForTimeout(50);
}

// 真实键盘输入 + 产品 update() 主循环，连续驾驶到终点；不注入 hero.d / hero.v / hero.finish。
async function driveToFinish(page, { maxBatches = 900, batch = 8, dt = 1 / 60, driftInForest = true } = {}) {
  let direction = 0, pressed = new Set(), samples = [], collisions0 = 0;
  const setDir = async dir => {
    if (dir === direction) return;
    const release = d => { if (pressed.has(d)) { pressed.delete(d); return d; } return null; };
    const rel = [];
    if (dir === 0) { for (const d of [...pressed]) { await page.keyboard.up(d); rel.push(release(d)); } }
    else {
      const opp = dir > 0 ? 'ArrowLeft' : 'ArrowRight', want = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
      if (pressed.has(opp)) { await page.keyboard.up(opp); rel.push(release(opp)); }
      if (!pressed.has(want)) { await page.keyboard.down(want); pressed.add(want); }
    }
    direction = dir;
  };
  try {
    for (let i = 0; i < maxBatches; i++) {
      const h = await ev(page, 'steerHint');
      if (h.phase === 'finish') break;
      if (h.phase === 'count') { await ev(page, 'step', batch * dt, dt); continue; }
      // 松林 15%–42% 段跟随真实弯道方向完成 A1 连漂；其余路段中线修正为主。
      if (h.phase === 'race') {
        const frac = h.d / (await ev(page, 'state')).L;
        let want = h.dir;
        if (driftInForest && frac >= .15 && frac <= .42 && Math.abs(h.kNow) > .0045) want = Math.sign(h.kNow);
        else if (frac > .42 && Math.abs(h.k) < .003 && Math.abs(h.x) < 1.2) want = 0;
        await setDir(want);
      }
      const s = await ev(page, 'step', batch * dt, dt);
      if (i % 12 === 0) samples.push({ d: +s.hero.d.toFixed(1), x: +s.hero.x.toFixed(2), v: +s.hero.v.toFixed(1), t: +s.elapsed.toFixed(2), impacts: s.drive.impacts, best: s.drive.best });
      if (s.phase === 'finish') break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
  }
  const s = await st(page);
  return { state: s, samples, pressed: [...pressed] };
}

// 1. 面板入口、预览、滚动与触控命中
async function verifyEntry(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B2 入口 ${tag}]`);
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
    const start = await ev(page, 'layout', '#descentStart');
    const preview = await ev(page, 'preview');
    if (screenshots && vp.name === '竖屏402x776' && !loggedIn) await page.screenshot({ path: path.join(OUT, `b2-${loggedIn ? 'login' : 'guest'}-portrait-modes.png`) });
    const tr = title.rect, cr = close.rect;
    const overlap = !(tr.x + tr.w <= cr.x || cr.x + cr.w <= tr.x || tr.y + tr.h <= cr.y || cr.y + cr.h <= tr.y);
    add(`${tag} 赛制面板标题单行、关闭按钮 44×44 不重叠`, tr.h <= 40 && title.text === '更多赛制' && cr.w >= 40 && cr.w <= 50 && cr.h >= 40 && cr.h <= 50 && !overlap,
      JSON.stringify({ title: tr, close: cr, overlap }), 'DOM 几何');
    add(`${tag} 雾岭下行预览含地图/距离/预计时间/胜利条件/重试`,
      preview.text.includes('雾岭下行') && preview.details.includes('雾岭森林') && preview.details.includes('4.63 km') &&
      preview.details.includes('约 1 分钟') && preview.text.includes('从观测站驶向湖畔终点') && preview.text.includes('结束后可以重试'),
      preview.details + ' | ' + preview.text.slice(0, 220), '真实页面文本');
    add(`${tag} 路线预览开放不闭合、起终点标记分开`,
      !preview.path.endsWith('Z') && preview.path.startsWith('M') &&
      Math.hypot(+preview.origin[0] - +preview.finish[0], +preview.origin[1] - +preview.finish[1]) > 1,
      JSON.stringify({ pathEnd: preview.path.slice(-20), origin: preview.origin, finish: preview.finish }), 'SVG 属性');
    add(`${tag} 面板可滚动且开始/关闭按钮可见可达`,
      dialog.overflowY === 'auto' && start.visible && start.reachable && close.reachable,
      JSON.stringify({ overflow: dialog.overflowY, scroll: [dialog.scrollHeight, dialog.clientHeight], start: start.reachable, close: close.reachable }), 'DOM 几何+命中测试');
    if (vp.touch) {
      await page.locator('#modes').evaluate(el => { el.scrollTop = el.scrollHeight; });
      const afterScroll = await ev(page, 'layout', '#descentStart');
      add(`${tag} 滚动到底部后开始按钮仍可点击`, afterScroll.reachable && afterScroll.visible, JSON.stringify(afterScroll.rect), '滚动+命中测试');
      await page.locator('#modes').evaluate(el => { el.scrollTop = 0; });
      await cdpTap(cdp, page, '#descentStart');
      await page.waitForTimeout(60);
      const tapped = await st(page);
      add(`${tag} CDP 真实触点命中雾岭下行开始按钮`, tapped.courseId === 'mist-descent' && ['count', 'race'].includes(tapped.phase),
        JSON.stringify({ course: tapped.courseId, phase: tapped.phase }), 'CDP 真实触点');
      await exitRace(page);
      await openModes(page);
      await cdpTap(cdp, page, '#modesClose');
      add(`${tag} CDP 真实触点命中关闭按钮`, !(await page.evaluate(() => document.getElementById('modes').open)), '已关闭', 'CDP 真实触点');
      await openModes(page);
    } else {
      await page.locator('#descentStart').click();
      await page.waitForTimeout(60);
      const clicked = await st(page);
      add(`${tag} 真实点击开始雾岭下行`, clicked.courseId === 'mist-descent' && ['count', 'race'].includes(clicked.phase), clicked.courseId, '真实按钮');
      await exitRace(page);
      await openModes(page);
      await page.locator('#modesClose').click();
      add(`${tag} 关闭按钮关闭二级面板`, !(await page.evaluate(() => document.getElementById('modes').open)), '已关闭', '真实按钮');
      await openModes(page);
    }
    await page.keyboard.press('Escape');
    add(`${tag} Escape 关闭二级面板`, !(await page.evaluate(() => document.getElementById('modes').open)), '已关闭', '真实键盘');
    add(`${tag} 入口验证无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 2. 真实入口开赛 + 连续驾驶到终点 + 五处距离一致 + S 弯连漂区分
async function verifyDrive(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B2 连续驾驶 ${tag}]`);
  const { ctx, page, cdp, errs } = await makePage(browser, vp, loggedIn);
  try {
    await openModes(page); // 触发懒生成的路线预览（与真实入口一致）
    const geo = await ev(page, 'geometry');
    const preview = await ev(page, 'preview');
    await page.keyboard.press('Escape');
    const snapBefore = await ev(page, 'snapshot');
    const writeBefore = (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length;
    await startDescent(page);
    const entered = await st(page);
    add(`${tag} 真实入口开赛、六车发车、独立会话`,
      ['count', 'race'].includes(entered.phase) && entered.mode === 'descent' && entered.open && entered.LAPS === 1 &&
      entered.cars === 6 && entered.descent?.mode === 'descent' && entered.descent?.course === 'mist-descent' &&
      entered.descent?.rule === 'ordinary-current' && entered.descent?.participants?.length === 6 && entered.descent?.distance === geo.L,
      JSON.stringify({ phase: entered.phase, mode: entered.mode, L: entered.L, LAPS: entered.LAPS, cars: entered.cars, descent: entered.descent }), '真实按钮+探针');
    const previewMatch = Math.hypot(geo.start[0] - geo.finish[0], geo.start[1] - geo.finish[1], geo.start[2] - geo.finish[2]) > 100 &&
      dist3(geo.past, geo.finish) < 1e-6 && dist3(geo.before, geo.start) < 1e-6 &&
      near(dist3(geo.buffer, geo.finish), 120, 1) && near(preview.length, geo.L, 1e-6);
    add(`${tag} 起终点分离、端点夹取与 120m 视觉缓冲`, previewMatch,
      JSON.stringify({ start: geo.start, finish: geo.finish, past: geo.past, bufferDist: +dist3(geo.buffer, geo.finish).toFixed(2), previewLen: preview.length, L: geo.L }), '几何探针');
    // 预览几何与实际 path2D 一致
    const previewPts = preview.path.slice(1, -1).split('L').map(s => s.split(',').map(Number));
    add(`${tag} 面板预览与开赛实际路线一致`, previewPts.length === geo.preview.length &&
      previewPts.every((p, i) => near(p[0], geo.preview[i][0] * 100, .2) && near(p[1], geo.preview[i][1] * 100, .2)),
      JSON.stringify({ previewPoints: previewPts.length, actualPoints: geo.preview.length }), 'SVG 属性+探针');

    // 真实连续驾驶到终点（从起点，不注入位置/速度，使用真实键盘方向）
    const drive = await driveToFinish(page, { driftInForest: vp.name === '竖屏402x776' });
    const s = drive.state;
    const monotonic = drive.samples.every((p, i) => !i || p.d >= drive.samples[i - 1].d - 1e-6);
    const noOffRoad = drive.samples.every(p => Math.abs(p.x) <= 8.45);
    add(`${tag} 连续真实按键驾驶到终点且实际用时有效`,
      s.phase === 'finish' && s.hero.finish > 20 && s.hero.finish < 180 && s.hero.d >= geo.L && s.finishCalls === 1 &&
      monotonic && noOffRoad,
      JSON.stringify({ phase: s.phase, time: s.hero.finish, d: s.hero.d, L: geo.L, finishCalls: s.finishCalls, monotonic, noOffRoad,
        impacts: s.drive.impacts, best: s.drive.best, rank: s.rank, samples: drive.samples.length }), '真实键盘+产品主循环');
    const details = (await st(page)).stats.join(' | ');
    const hudCheck = near(geo.L / 1000, 4.63, .02) && preview.details.includes('4.63 km') &&
      details.includes((geo.L / 1000).toFixed(2) + ' km') && s.descent?.result?.distance === geo.L &&
      near(s.descent.result.time, s.hero.finish, 1e-6);
    add(`${tag} 预览/比赛距离/终点门/HUD/结算距离一致`, hudCheck,
      JSON.stringify({ preview: preview.details, L: geo.L, stats: details, result: s.descent?.result }), '真实文本+探针');
    add(`${tag} 结算只执行一次且不计旧成绩/生涯/杯赛/每日`,
      s.finishCalls === 1 && s.descent?.result && !s.trial && !s.cup && !s.daily &&
      s.stats.some(x => x.includes('本局不计生涯奖励')) &&
      (await ev(page, 'snapshot')) === snapBefore &&
      (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === writeBefore,
      JSON.stringify({ finishCalls: s.finishCalls, result: s.descent?.result, stats: s.stats }), '存储快照+模拟SDK');
    if (screenshots && vp.name === '竖屏402x776') await page.screenshot({ path: path.join(OUT, `b2-${loggedIn ? 'login' : 'guest'}-portrait-finish.png`) });
    // 连续驾驶中记录的 S 弯操作结果（如实记录，不冒充探针布置的边界结果）
    add(`${tag} 连续驾驶 S 弯操作结果已记录且区分探针边界`,
      drive.samples.some(p => p.d > geo.L * .15 && p.d < geo.L * .42) && Number.isFinite(s.drive.best),
      JSON.stringify({ continuousBest: s.drive.best, continuousImpacts: s.drive.impacts,
        sampleForest: drive.samples.filter(p => p.d > geo.L * .15 && p.d < geo.L * .42).slice(0, 6) }), '连续驾驶实测');
    add(`${tag} 连续驾驶无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 3. S 弯探针布置边界（与 b2-drift.cjs 同条件，明确标记为探针布置）
async function verifyDriftBoundary(browser, vp) {
  const tag = `${vp.name}/探针边界`;
  console.log(`[B2 S弯边界 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, false);
  try {
    const pairs = [
      [{ start: 773, end: 886, dir: -1 }, { start: 911, end: 1030, dir: 1 }, -20],
      [{ start: 1103, end: 1222, dir: -1 }, { start: 1247, end: 1366, dir: 1 }, -50],
    ];
    const out = [];
    for (const [first, last, begin] of pairs) {
      out.push(await ev(page, 'driftBoundary', first, last, begin, -18));
    }
    add(`${tag} 两组松林 S 弯达到两弯连漂、0 碰撞、各一次结算`,
      out.length === 2 && out.every(r => r.best === 2 && r.impacts === 0 && r.boosts === 2 && r.distance > 1000),
      JSON.stringify(out), '探针布置边界（非从起点完整驾驶）');
    add(`${tag} 边界探针无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 4. 视角 × 负载 × 地标 × 净空 × 弯道预告 × 终点视野
async function verifyVisuals(browser, vp, loggedIn, screenshots) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B2 视觉与净空 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    await startDescent(page);
    const geo = await ev(page, 'geometry');
    const sweep = await ev(page, 'nextBendSweep');
    const endBend = sweep.find(x => x.frac === 1);
    const maxS = sweep.find(x => x.frac === .99);
    add(`${tag} 开放路线弯道预告不回绕起点`,
      sweep.every(x => x.bend === null || x.bend.metres >= 0 || x.frac < .99) &&
      endBend.bend === null && (maxS.bend === null && maxS.next === null),
      JSON.stringify(sweep.map(x => ({ frac: x.frac, bend: x.bend }))), '探针');
    const badges = [[.045, '观测站'], [.2, '松林'], [.3, 'S弯'], [.49, '瀑布悬桥'], [.66, '隧道'], [.83, '大坝'], [.92, '湖畔小镇'], [.995, '终点门']];
    const views = [0, 1], loads = [1, .55];
    const shots = {};
    for (const view of views) for (const load of loads) {
      for (const [frac, label] of badges) {
        const r = await ev(page, 'placeAt', frac, view, load);
        const key = `v${view}-l${load}-${label}`;
        shots[key] = r;
        if (screenshots && (vp.name === '竖屏402x776' || vp.name === '横屏776x402') && view === 0 && load === 1 && (label === '观测站' || label === '松林' || label === '瀑布悬桥' || label === '隧道' || label === '大坝' || label === '终点门')) {
          await page.screenshot({ path: path.join(OUT, `b2-${vp.name}-${label}.png`) });
        }
        if (screenshots && vp.name === '竖屏402x776' && view === 1 && load === .55 && (label === 'S弯' || label === '隧道' || label === '终点门')) {
          await page.screenshot({ path: path.join(OUT, `b2-${vp.name}-nose-low-${label}.png`) });
        }
      }
    }
    const allShots = Object.values(shots);
    add(`${tag} 两视角×两负载×八地标共 32 组真实 WebGL 渲染完成且亮度有限`,
      allShots.length === 32 && allShots.every(r => r.lum && Number.isFinite(r.lum.mean) && Number.isFinite(r.lum.peak) && r.lum.mean > 0),
      JSON.stringify(allShots.filter(r => !r.lum || !Number.isFinite(r.lum.mean)).map(r => ({ frac: r.frac, lum: r.lum }))), '真实 WebGL 截图+像素统计');
    const tunnel = [.61, .65, .69, .719, .73, .75].map(f => ({ f, ...shots['v0-l1-隧道'] }));
    const tunnelLum = await Promise.all([.61, .64, .67, .70, .719, .73, .76].map(async f => ({ f, ...await ev(page, 'placeAt', f, 0, 1) })));
    const inside = tunnelLum.filter(x => x.f >= .64 && x.f <= .70).map(x => x.lum.mean);
    const outside = tunnelLum.filter(x => x.f >= .73).map(x => x.lum.mean);
    const entryLum = tunnelLum.find(x => x.f === .61).lum.mean;
    const exitSpike = Math.max(...tunnelLum.filter(x => x.f >= .71 && x.f <= .74).map(x => x.lum.mean));
    add(`${tag} 隧道入口/内部/出口亮度可测且出口无突发刺眼`,
      inside.length === 3 && outside.length === 2 && Math.max(...inside) < Math.max(...outside) * 1.6 &&
      exitSpike < Math.max(...inside) * 3.2 && entryLum > 0,
      JSON.stringify(tunnelLum.map(x => ({ f: x.f, mean: x.lum.mean, peak: x.lum.peak, shelter: +x.shelter.toFixed(2) }))), 'WebGL 像素亮度');
    // 终点视野与缓冲：在终点前/终点/冲线后缓冲检查镜头位置不回跳
    const bufferViews = [];
    for (const d of [geo.L - 30, geo.L - 5, geo.L, geo.L + 40, geo.L + 80, geo.L + 110]) bufferViews.push(await ev(page, 'bufferView', d, geo.L));
    add(`${tag} 终点视野与 120m 缓冲段连续、不回跳至起点`,
      bufferViews.every(v => v.distToStart > 100) && bufferViews.every((v, i) => !i || Math.hypot(v.frame[0] - bufferViews[i - 1].frame[0], v.frame[2] - bufferViews[i - 1].frame[2]) < 45),
      JSON.stringify(bufferViews), '视觉探针+截图');
    // 网格净空
    const clr = await ev(page, 'clearance');
    const center = clr.centerline;
    let intrusions = 0, minClear = Infinity;
    for (let i = 0; i < clr.vertices.length; i += 13) {
      const x = clr.vertices[i], y = clr.vertices[i + 1], z = clr.vertices[i + 2];
      let best = Infinity, bestD = 0;
      for (const c of center) {
        const dd = Math.hypot(x - c.p[0], z - c.p[2]);
        if (dd < best) { best = dd; bestD = c.d; }
      }
      if (best < 10.5 && bestD >= 10 && bestD <= geo.L - 10) {
        const roadY = clr.centerline[Math.round(bestD / 5)].p[1], h = y - roadY;
        if (h > -1 && h < 5.5) intrusions++;
        if (h >= -1) minClear = Math.min(minClear, h);
      }
    }
    add(`${tag} 地标与松林网格不侵入道路净空（护栏外或桥隧高架）`,
      clr.landmarkVertices > 0 && clr.landscapeVertices > 0 && intrusions === 0,
      JSON.stringify({ landmarkVertices: clr.landmarkVertices, landscapeVertices: clr.landscapeVertices, intrusions, minClear: +minClear.toFixed(2) }), '网格顶点几何探针');
    add(`${tag} 视觉验证无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 5. 暂停/继续/重开/返回/切后台/输入释放/结算动画跳过与数据隔离
async function verifyFlow(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B2 流程与隔离 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn, { reducedMotion: 'no-preference' });
  try {
    const before = await st(page);
    const save0 = await ev(page, 'snapshot');
    await startDescent(page);
    await ev(page, 'step', 4);
    const mid = await st(page);
    await page.locator('#pause').click();
    const paused = await st(page);
    await ev(page, 'step', 2);
    const pausedAfter = await st(page);
    add(`${tag} 暂停冻结物理并释放输入、显示里程与单程文案`,
      paused.phase === 'paused' && paused.panelOpen && paused.caption.includes('单程穿越') &&
      paused.stats.some(x => x.includes((mid.hero.d / 1000).toFixed(2))) &&
      pausedAfter.hero.d === paused.hero.d && pausedAfter.elapsed === paused.elapsed &&
      paused.keys.length === 0 && paused.held.length === 0 && paused.steering.length === 0,
      JSON.stringify({ phase: paused.phase, caption: paused.caption, d: [mid.hero.d, paused.hero.d, pausedAfter.hero.d], keys: paused.keys }), '真实按钮+探针');
    await page.locator('#resume').click();
    const resumed = await st(page);
    await ev(page, 'step', 1);
    const afterResume = await st(page);
    add(`${tag} 继续从原位置恢复且时钟继续`, resumed.phase === 'race' && !resumed.panelOpen &&
      near(resumed.hero.d, paused.hero.d, 1e-6) && afterResume.elapsed > resumed.elapsed,
      JSON.stringify({ phase: resumed.phase, d: [paused.hero.d, resumed.hero.d, afterResume.hero.d], elapsed: [paused.elapsed, resumed.elapsed, afterResume.elapsed] }), '真实按钮+探针');
    // 真实按键与切后台
    await page.keyboard.down('ArrowRight');
    await ev(page, 'step', .5);
    const hidden = await ev(page, 'background');
    const background = await st(page);
    await page.keyboard.up('ArrowRight');
    await ev(page, 'foreground');
    add(`${tag} 切后台暂停并释放按键，无粘键`, hidden && background.phase === 'paused' &&
      background.keys.length === 0 && background.held.length === 0 && background.downCodes.length === 0,
      JSON.stringify({ hidden, phase: background.phase, keys: background.keys, downCodes: background.downCodes }), '键盘+可见性探针');
    await page.locator('#resume').click();
    await page.locator('#pause').click();
    await page.locator('#again').click();
    const restarted = await st(page);
    add(`${tag} 暂停重开保留雾岭下行与六车复位`,
      restarted.courseId === 'mist-descent' && restarted.mode === 'descent' && restarted.LAPS === 1 &&
      restarted.cars === 6 && restarted.hero.d < 40 && restarted.descent?.result === null,
      JSON.stringify({ course: restarted.courseId, mode: restarted.mode, d: restarted.hero.d, cars: restarted.cars }), '真实按钮+探针');
    // 返回恢复原地图
    await page.locator('#pause').click();
    await page.locator('#exit').click();
    const back = await st(page);
    add(`${tag} 返回恢复赛前地图且清掉单程会话`, back.phase === 'home' && back.courseId === before.courseId && back.mode === 'race' && back.descent === null,
      JSON.stringify({ phase: back.phase, course: back.courseId, mode: back.mode, descent: back.descent }), '真实按钮+探针');
    // 结算动画跳过与 reducedMotion 直接弹面板
    await startDescent(page);
    await ev(page, 'step', 4);
    const descentL = (await st(page)).L;
    const skipCheck = await ev(page, 'crossFinish', descentL);
    add(`${tag} 冲线进入结算动画且显示跳过按钮`, skipCheck.phase === 'finish' && !skipCheck.skipHidden && !!skipCheck.result,
      JSON.stringify(skipCheck), '真实物理+探针');
    await page.locator('#skipFinish').click();
    const skipped = await st(page);
    add(`${tag} 结算动画跳过打开结算面板且不重复结算`, skipped.panelOpen && skipped.finishCalls === skipCheck.finishCalls,
      JSON.stringify({ panelOpen: skipped.panelOpen, finishCalls: skipped.finishCalls }), '真实按钮');
    await page.locator('#exit').click();
    const red = await ev(page, 'setReduced', true);
    await startDescent(page);
    await ev(page, 'step', 4);
    const reducedFinish = await ev(page, 'crossFinish', descentL);
    add(`${tag} 减少动态效果时跳过动画直接弹结算面板`, red && reducedFinish.phase === 'finish' && reducedFinish.panelOpen && reducedFinish.skipHidden,
      JSON.stringify(reducedFinish), '模拟减少动态效果+探针');
    if (reducedFinish.panelOpen) await page.locator('#exit').click();
    else await ev(page, 'home');
    const save1 = await ev(page, 'snapshot');
    add(`${tag} 完整流程不写旧成绩/生涯/杯赛/每日且无写类 RPC`,
      save1 === save0 && (await ev(page, 'rpc')).filter(c => WRITE_RPC.includes(c.name)).length === 0 && errs.length === 0,
      JSON.stringify({ saveEqual: save1 === save0, rpc: (await ev(page, 'rpc')).map(c => c.name), errs }), '存储快照+模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 6. 既有玩法回归
async function verifyRegression(browser, vp, loggedIn) {
  const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
  console.log(`[B2 回归 ${tag}]`);
  const { ctx, page, errs } = await makePage(browser, vp, loggedIn);
  try {
    const save0 = await ev(page, 'snapshot');
    const seasons = await ev(page, 'seasonIndices');
    add(`${tag} 旧三站/六站顺序与 R1 长度上限不变`,
      seasons.three.join(',') === '5,1,3' && seasons.six.join(',') === '5,0,1,2,3,4' && seasons.r1 === false,
      JSON.stringify(seasons), '探针');
    // B1 末位淘汰赛
    await openModes(page);
    await page.locator('#eliminationStart').click();
    await page.waitForTimeout(60);
    let s = await st(page);
    add(`${tag} B1 末位淘汰赛入口与六车发车`, s.mode === 'elimination' && s.cars === 6 && s.elimination?.alive === 6 && s.elimination?.round === 1,
      JSON.stringify({ mode: s.mode, cars: s.cars, elimination: s.elimination }), '真实按钮');
    const elim = await ev(page, 'eliminationRound');
    add(`${tag} B1 五轮淘汰计数 6→5→4→3→2→1`, elim.counts.join(',') === '6,5,4,3,2,1' && elim.result?.reason === 'win',
      JSON.stringify(elim), '探针');
    await exitRace(page);
    // 普通竞速
    await page.locator('#start').click();
    await page.waitForTimeout(50);
    s = await st(page);
    add(`${tag} 普通竞速仍为旧六图多圈`, s.mode === 'race' && !s.trial && !s.cup && !s.daily && s.LAPS >= 2 && s.courseId !== 'mist-descent',
      JSON.stringify({ mode: s.mode, laps: s.LAPS, course: s.courseId }), '真实按钮');
    await exitRace(page);
    // 首页 v2 与经典 v1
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
    // 每日挑战固定 v1 及回调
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
    // 锦标赛进入与旧档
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
    add(`${tag} 收藏与旧成就/生涯数据保留`, fav.favorites?.includes('port') && fav.favorites?.includes('ice') && (await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-career-v1')).races)) === 40,
      JSON.stringify({ favorites: fav.favorites, careerRaces: 40 }), '真实按钮+本地存储');
    await page.locator('#careerClose').click();
    const calls = await ev(page, 'rpc');
    add(`${tag} 回归无云覆盖写入且无脚本错误`,
      !calls.some(c => ['save_upload', 'save_download', 'recovery_reset', 'account_set_password'].includes(c.name)) && errs.length === 0,
      JSON.stringify({ rpc: calls.map(c => c.name), errs }), '模拟SDK+控制台');
  } finally { await ctx.close(); }
}

// 地标可辨认性专项画面扫描（辅助目视验收，不替代正式矩阵断言）
async function verifySweep(browser) {
  const vp = VIEWPORTS[0], tag = '竖屏402x776/地标扫描';
  const { ctx, page, errs } = await makePage(browser, vp, false);
  const dir = path.join(OUT, 'sweep');
  fs.mkdirSync(dir, { recursive: true });
  try {
    await startDescent(page);
    const fracs = [0, .02, .045, .08, .12, .15, .45, .47, .49, .51, .53, .78, .81, .83, .85, .87, .89, .91, .93, .95];
    const rows = [];
    for (const f of fracs) {
      const r = await ev(page, 'placeAt', f, 0, 1);
      const name = `sweep-${String(Math.round(f * 100)).padStart(2, '0')}.png`;
      await page.screenshot({ path: path.join(dir, name) });
      rows.push({ frac: f, file: name, lum: r.lum, bend: r.bend, shelter: r.shelter });
    }
    fs.writeFileSync(path.join(dir, 'sweep.json'), JSON.stringify(rows, null, 2));
    add(`${tag} 20 个进度点真实 WebGL 画面扫描完成`, rows.length === 20 && rows.every(r => r.lum && Number.isFinite(r.lum.mean)),
      JSON.stringify(rows.map(r => ({ f: r.frac, mean: r.lum.mean }))), '真实 WebGL 截图');
    add(`${tag} 扫描无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
  } finally { await ctx.close(); }
}

// 地标修复复验专项：两视角 × 常规/较低负载 × 竖屏/横屏/PC，记录投影可见性与画面色彩并留截图。
async function verifyLandmarkMatrix(browser) {
  const dir = path.join(OUT, 'matrix');
  fs.mkdirSync(dir, { recursive: true });
  const points = [[.475, '瀑布'], [.81, '大坝'], [.91, '湖畔小镇']];
  const rows = [];
  for (const vp of VIEWPORTS) {
    const tag = `${vp.name}/地标复验`;
    const { ctx, page, errs } = await makePage(browser, vp, false);
    try {
      await startDescent(page);
      for (const view of [0, 1]) for (const load of [1, .55]) for (const [frac, label] of points) {
        const r = await ev(page, 'placeAt', frac, view, load);
        const pj = await ev(page, 'landmarkProject', frac, view, load);
        const key = label === '瀑布' ? 'fall' : label === '大坝' ? 'dam' : 'roof';
        const box = pj[key];
        const color = box.onScreen ? await ev(page, 'regionColor', Math.max(0, box.x0), Math.max(0, box.y0), Math.min(pj.W, box.x1), Math.min(pj.H, box.y1), pj.W, pj.H) : null;
        const name = `lm-${vp.name}-v${view}-l${load}-${label}.png`;
        await page.screenshot({ path: path.join(dir, name) });
        rows.push({ vp: vp.name, view, load, frac, label, file: name, lum: r.lum, onScreen: box.onScreen, bounds: { x0: +box.x0.toFixed(1), x1: +box.x1.toFixed(1), y0: +box.y0.toFixed(1), y1: +box.y1.toFixed(1) }, lakeOnScreen: pj.lake.onScreen, color });
      }
      add(`${tag} 两视角×两负载×三地标共 12 组可见性/亮度/截图完成`,
        rows.filter(x => x.vp === vp.name).length === 12 && rows.filter(x => x.vp === vp.name).every(x => x.lum && Number.isFinite(x.lum.mean)),
        JSON.stringify(rows.filter(x => x.vp === vp.name).map(x => ({ label: x.label, v: x.view, l: x.load, on: x.onScreen, mean: x.lum.mean }))), '真实 WebGL 截图+投影');
      add(`${tag} 瀑布与坝湖小镇在视野内且不与太阳光晕同色`,
        rows.filter(x => x.vp === vp.name && x.label === '瀑布').every(x => x.onScreen > 0 && x.color && x.color.b > x.color.r * 1.1) &&
        rows.filter(x => x.vp === vp.name && x.label === '大坝').every(x => x.onScreen > 0 || x.lakeOnScreen > 0) &&
        rows.filter(x => x.vp === vp.name && x.label === '湖畔小镇').every(x => x.onScreen > 0 && x.lakeOnScreen > 0),
        JSON.stringify(rows.filter(x => x.vp === vp.name).map(x => ({ label: x.label, v: x.view, l: x.load, on: x.onScreen, lake: x.lakeOnScreen, color: x.color }))), '网格投影+WebGL 像素');
      add(`${tag} 地标矩阵无页面脚本错误`, errs.length === 0, JSON.stringify(errs), '控制台');
    } finally { await ctx.close(); }
  }
  fs.writeFileSync(path.join(OUT, 'landmark-visual.json'), JSON.stringify(rows, null, 2));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let chrome = 'unknown';
  try { chrome = execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version'], { encoding: 'utf8' }).trim(); } catch (_) {}
  const html = fs.readFileSync(HTML, 'utf8');
  const browser = await chromium.launch({ channel: 'chrome' });
  const one = process.argv.includes('--one');
  const shotsEnabled = !one || process.argv.includes('--shots');
  const part = process.argv.find(a => a.startsWith('--part='))?.split('=')[1] || 'all';
  const vps = one ? VIEWPORTS.slice(0, 1) : VIEWPORTS;
  const states = one ? [false] : [false, true];
  try {
    for (const vp of vps) for (const loggedIn of states) {
      if (part === 'all' || part === 'entry') await verifyEntry(browser, vp, loggedIn, shotsEnabled);
      if (part === 'all' || part === 'drive') await verifyDrive(browser, vp, loggedIn, shotsEnabled);
      if (part === 'all' || part === 'visuals') await verifyVisuals(browser, vp, loggedIn, shotsEnabled);
      if (part === 'all' || part === 'flow') await verifyFlow(browser, vp, loggedIn);
      if (part === 'all' || part === 'regression') await verifyRegression(browser, vp, loggedIn);
    }
    if (part === 'all' || part === 'drift') for (const vp of vps) await verifyDriftBoundary(browser, vp);
    if (part === 'sweep') await verifySweep(browser);
    if (part === 'landmark-matrix') await verifyLandmarkMatrix(browser);
  } finally { await browser.close(); }
  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, chrome,
      htmlSha256: crypto.createHash('sha256').update(html).digest('hex'),
      mode: '离线 game.invalid + 内存桩模拟 SDK + 合成存档；桌面 Chrome 模拟视口，非实体手机；未验证微信内置浏览器',
      environment: VIEWPORTS.map(v => `${v.name}${v.touch ? '触控' : 'PC'}`).join(' / ') + ' × 登录/未登录；账号 10007 为合成账号',
      evidencePolicy: '真实入口/按钮/键盘=Playwright；触点=CDP Input.dispatchTouchEvent；注入探针=读取真实内部函数状态或布置边界/视觉采样；截图=真实 WebGL 渲染；非实体手机实测；玩家主观体验未执行',
      noRealCloud: true, part,
    },
    summary, results,
  };
  const file = one ? 'b2-mist-descent-quick-report.json' : (part === 'all' ? 'b2-mist-descent-browser-report.json' : `b2-mist-descent-${part}-report.json`);
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败 -> ${file}`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
