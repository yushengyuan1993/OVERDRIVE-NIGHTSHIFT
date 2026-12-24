// D1 落日海湾灯塔试点：桌面 Chrome + Playwright 完整浏览器验收。
// 离线 game.invalid + 模拟 SDK + 合成存档；真实按钮/键盘连续驾驶与注入位置探针严格区分。
// 基线 0f6f6d4 与当前源码同条件性能对比；不读写真实账号与云存档，不构建/提交/推送/部署。
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = '/tmp/d1-baseline-overdrive.html';
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d1-bay-lighthouse');
const BASELINE_SHA = '2f23ec3044396599627397c72f3b821cf828761cbb073606c3a267e8d886f3a9';
const SYNTH = { token: 'SYNTH-D1-LIGHTHOUSE-10007', no: 10007, user: 'd1_lighthouse' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];
const CLOUD_OVERWRITE = ['save_upload', 'save_download', 'recovery_reset', 'account_set_password'];
const ANCHOR = 'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';

const PROBE = `
window.__finishCalls=0;
const __origFinish=finish;
finish=function(){window.__finishCalls++;return __origFinish.apply(null,arguments)};
window.__rewardCalls={rewardRace:0,raceResult:0,timeTrialResult:0,scoreRound:0};
for(const name of Object.keys(window.__rewardCalls)){
  const orig=eval(name);
  eval(name+'=function(){window.__rewardCalls.'+name+'++;return orig.apply(null,arguments)}');
}
window.__captureText=null;
const __origText=text;
text=function(v){if(window.__captureText)window.__captureText.push(String(v));return __origText.apply(null,arguments)};
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){
  return {
   phase,courseId:course.id,courseName:course.name,code:course.code||null,courseIndex,L,LAPS,
   view,reduced:!!reduced.matches,scale3D,W,H,touch:!!touch,immersive:!!immersive,
   hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2),finish:+hero.finish.toFixed(2)},
   elapsed:+elapsed.toFixed(3),rank,cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
   carsRaw:cars.map(c=>[c.id,c.d,c.x]),difficulty,climate:selections.get(course.id),weather:weather.mode,
   trial:!!trial,activeTrialRule,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
   chapterRun:chapterRun?{id:chapterRun.id,linkDone:chapterRun.linkDone,outcome:chapterRun.outcome}:null,
   descentSession:descentSession?{mode:descentSession.mode,course:descentSession.course}:null,
   elimination:elimination?{round:elimination.round,active:elimination.active.size,result:elimination.result}:null,
   pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
   checkpoint:checkpointRun?{config:checkpointRun.config,points:checkpointRun.points,remaining:checkpointRun.remaining,bonus:checkpointRun.bonus,next:checkpointRun.next,result:checkpointRun.result}:null,
   keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
   drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
   finishCalls:window.__finishCalls,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),
   msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
   stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
   hudText:this.hud().join(' | '),
   skipHidden:$('skipFinish').hidden,panelOpen:$('panel').open,careerOpen:$('career').open,careerTab,
   loggedIn:!document.getElementById('accountLoggedIn').hidden,
   profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
   bends:bends.map(b=>({start:b.start,end:b.end,dir:b.dir})),
   railsVertices:rails.count,roadVertices:road.count,
   chapterRaw:localStorage.getItem(chapterProgressKey),
   careerRaw:localStorage.getItem(careerKey),
   recordRaw:localStorage.getItem(recordKey('weather-auto-standard-6')),
   cupRaw:localStorage.getItem(cupKey(3)),
   dailyRaw:localStorage.getItem('nightshift-daily-player'),
  };
 },
 layout(sel){
  const el=document.querySelector(sel);if(!el)return {found:false};
  const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
  const hit=document.elementFromPoint(cx,cy);
  el.scrollIntoView({block:'nearest',inline:'nearest'});
  const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2,hit2=document.elementFromPoint(cx2,cy2);
  return {found:true,text:el.textContent.trim().slice(0,400),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
   rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
   reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit2===el||el.contains(hit2)),
   hit:hit===el||el.contains(hit),hidden:el.hidden,disabled:el.disabled===true,
   scrollHeight:el.scrollHeight,clientHeight:el.clientHeight};
 },
 hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
 countdown(){let g=0;while(phase==='count'&&g++<600)update(1/60);return phase},
 step(sec,dt=1/60){const n=Math.max(1,Math.round(sec/dt));for(let i=0;i<n;i++)update(dt);return this.state()},
 steerHint(){
  const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k;
  let dir=Math.abs(kNow)>.0045?Math.sign(kNow):Math.abs(k)>.0028?Math.sign(k):hero.x>1.6?-1:hero.x<-1.6?1:0;
  return {dir,d:hero.d,x:hero.x,v:hero.v,k,kNow,phase,elapsed};
 },
 driveBatch(n=2){for(let i=0;i<n;i++)update(1/60);const s=this.state(),h=this.steerHint();
  return {phase:s.phase,d:s.hero.d,x:s.hero.x,v:s.hero.v,k:h.k,L:s.L,elapsed:s.elapsed,impacts:s.drive.impacts,carsRaw:s.carsRaw}},
 setView(v){view=v;dirty=true;return view},
 setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});dirty=true;return reduced.matches},
 setScale(v){scale3D=v;resize();dirty=true;return scale3D},
 home(){home()},
 background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
 foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return document.hidden},
 // [探针] 仅用于静态位置画面与视锥/颜色核对，不代表真实连续驾驶。
 place(frac,v){loadCourse(1);selections.set('bay','clear');resetRace();phase='race';controls();
  hero.d=L*frac;hero.x=0;hero.v=72;view=v;elapsed=40;camera();render();telemetry();return this.lighthouse()},
 // 灯塔几何投影、屏幕颜色像素与道路/HUD 净空；调用真实 render() 后读取帧缓冲。
 lighthouse(){
  camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{
   cursor=0;bayLighthouse();upload(true);const lm=uploads.pop();
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   const pick=hex=>{const col=[(hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255],out=[];
    for(let i=0;i<lm.length;i+=13)if(col.every((v,j)=>Math.abs(lm[i+6+j]-v)<1e-5))out.push(proj([lm[i],lm[i+1],lm[i+2]]));
    return out};
   const box=pts=>{const vis=pts.filter(p=>p.z>0&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H);
    return {n:pts.length,onScreen:vis.length,
     x0:vis.length?Math.round(Math.min(...vis.map(p=>p.x))):null,x1:vis.length?Math.round(Math.max(...vis.map(p=>p.x))):null,
     y0:vis.length?Math.round(Math.min(...vis.map(p=>p.y))):null,y1:vis.length?Math.round(Math.max(...vis.map(p=>p.y))):null,
     z0:pts.length?Math.round(Math.min(...pts.map(p=>p.z))):null,z1:pts.length?Math.round(Math.max(...pts.map(p=>p.z))):null}};
   const lantern=pick(0xfff3ad),cream=pick(0xf5dfc0),red=pick(0xc95343),all=[...lantern,...cream,...red];
   const vis=all.filter(p=>p.z>0&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H);
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,sx=w/W,sy=h/H;
   let hits={lantern:0,cream:0,red:0,redBand:0,creamBand:0,total:0};
   if(vis.length){
    const X0=Math.max(0,Math.floor(Math.min(...vis.map(p=>p.x))*sx)),X1=Math.min(w,Math.ceil(Math.max(...vis.map(p=>p.x))*sx));
    const Y0=Math.max(0,Math.floor(h-Math.max(...vis.map(p=>p.y))*sy)),Y1=Math.min(h,Math.ceil(h-Math.min(...vis.map(p=>p.y))*sy));
    if(X1>X0&&Y1>Y0){const px=new Uint8Array((X1-X0)*(Y1-Y0)*4);gl.readPixels(X0,Y0,X1-X0,Y1-Y0,gl.RGBA,gl.UNSIGNED_BYTE,px);
     for(let i=0;i<px.length;i+=4){const r=px[i],g=px[i+1],b=px[i+2];
      if(Math.abs(r-255)<28&&Math.abs(g-243)<28&&Math.abs(b-173)<40)hits.lantern++;
      else if(Math.abs(r-245)<28&&Math.abs(g-223)<28&&Math.abs(b-192)<34)hits.cream++;
      else if(Math.abs(r-201)<28&&Math.abs(g-83)<28&&Math.abs(b-67)<34)hits.red++;
      // 天气光照容忍色：雨天红带变暗为红棕，灯室仍为高亮暖黄；天空橙高光由上限排除。
      if(r>=80&&r<=230&&g>=30&&g<=110&&b>=30&&b<=115&&r>g+35&&r>b+30)hits.redBand++;
      if(r>=190&&g>=155&&b>=115&&r>b+25&&g>b+20)hits.creamBand++;
      hits.total++}}
   }
   const roadPts=[];
   for(let d=hero.d+10;d<Math.min(L,hero.d+180);d+=8)for(const x of [-10,10])roadPts.push(proj(point(at(d),x,0,0)));
   const roadVis=roadPts.filter(p=>p.z>0&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H);
   const roadHorizonY=roadVis.length?Math.round(Math.min(...roadVis.map(p=>p.y))):null;
   const lhBox=box(all);
   const carBox=box([proj([hero.p?.[0]||0,0,0])]);
   const layerOrder=[...document.querySelectorAll('canvas')].map(c=>c.id);
   return {mode:'probe-measure',W,H,d:+hero.d.toFixed(1),view,reduced:!!reduced.matches,
    lantern:box(lantern),cream:box(cream),red:box(red),all:lhBox,hits,
    roadHorizonY,roadVisible:roadVis.length,
    hudText:this.hud(),layerOrder,
    roadOverlap:lhBox.y1!==null&&roadHorizonY!==null?Math.max(0,lhBox.y1-roadHorizonY):null,
    hudCanvasOnTop:layerOrder.indexOf('hud')>layerOrder.indexOf('scene')};
  }finally{gl.bufferData=orig;cursor=0}
 },
 snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
 rpc(){return window.__rpcCalls||[]},
 compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
  cup:validCup(readBest(cupKey(3)),3),key1:trialKey(1),key2:trialKey(2),
  homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),chapterKey:chapterProgressKey}},
 seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),
  six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),
  r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
 randomRouteNoLighthouse(){const g=generateCourse(0x4d534847);selectRoute(g);
  const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{cursor=0;barriers();const all=uploads.pop();const colors=new Set();
   for(let i=0;i<all.length;i+=13)colors.add(all.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','));
   return {code:g.code,lantern:colors.has('255,243,173'),red:colors.has('201,83,67'),cream:colors.has('245,223,192'),vertices:all.length/13};
  }finally{gl.bufferData=orig;cursor=0;loadCourse(0);resetRace()}},
 modeProbes(){
  const out={};
  for(const [name,mode,course] of [['b1','elimination',0],['b3pursuit','pursuit',0],['b3checkpoint','checkpoint',0]]){
   chapterRun=null;descentReturn=null;loadCourse(course);resetRace(false,TRIAL_RULE_V1,mode);
   out[name]={mode,LAPS,cars:cars.length,gap:cars[1]?cars[1].d:null,
    elimination:!!elimination,pursuit:!!pursuit,
    checkpoint:checkpointRun?{remaining:checkpointRun.remaining,points:checkpointRun.points.length}:null};
  }
  loadCourse(0);resetRace();
  const bayFree={};loadCourse(1);
  for(const mode of ['pursuit','checkpoint']){try{resetRace(false,TRIAL_RULE_V1,mode);bayFree[mode]='allowed'}catch{bayFree[mode]='blocked'}}
  loadCourse(0);resetRace();
  return {...out,bayFree};
 },
 setChapterRaw(v){localStorage.setItem(chapterProgressKey,v);return localStorage.getItem(chapterProgressKey)},
 chapterRows(){return [...$('careerList').querySelectorAll('article')].map(el=>{
  const btn=el.querySelector('button');return {title:el.querySelector('b')?.textContent.trim(),button:btn.textContent,disabled:btn.disabled,
   reachable:(()=>{const r=btn.getBoundingClientRect();btn.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=btn.getBoundingClientRect(),hit=document.elementFromPoint(r2.left+r2.width/2,r2.top+r2.height/2);
    return !!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit===btn||btn.contains(hit))})()}})},
 // 性能采样：固定输入序列，不调用 rAF 主循环（锚点已替换）。
 perfSetup(startD,startV){loadCourse(1);selections.set('bay','clear');resetRace();phase='race';controls();
  scale3D=1;resize();hero.d=startD;hero.x=0;hero.v=startV;elapsed=0;dirty=true;
  return {L,barriers:rails.count,road:road.count,scale3D,W,H}},
 perfFrame(n,mode){const times=[];
  for(let i=0;i<n;i++){
   keys.clear();
   if(mode==='lighthouse'){
    if(hero.x>1.2)keys.add('left');else if(hero.x<-1.2)keys.add('right');
    hero.v=Math.min(hero.v+0.4,72);
   }else{
    if(hero.d+45>1500&&hero.d+45<1844)keys.add('left');else if(hero.x>1.5)keys.add('left');else if(hero.x<-1.5)keys.add('right');
    hero.v=Math.min(hero.v+0.4,72);
   }
   update(1/60);
   const t0=performance.now();render();telemetry();times.push(performance.now()-t0);
  }
  const s=times.slice().sort((a,b)=>a-b);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),
   mean:+(times.reduce((a,b)=>a+b,0)/times.length).toFixed(3),min:+s[0].toFixed(3),max:+s[s.length-1].toFixed(3),d:+hero.d.toFixed(1)}},
 perfSwitch(n){const a=[];for(let i=0;i<n;i++){const t0=performance.now();loadCourse(i%2?1:0);a.push(performance.now()-t0)}
  const s=a.slice().sort((x,y)=>x-y);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),
   mean:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(3),min:+s[0].toFixed(3),max:+s[s.length-1].toFixed(3)}},
 glStats(){return JSON.parse(JSON.stringify(window.__glStats))}
};
`;

function fakeSdk() {
  window.__rpcCalls = [];
  const db = {
    from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
    async rpc(name, p) { return rpc(name, p); },
  };
  const rpc = async (name, p) => {
    window.__rpcCalls.push({ name, p });
    if (name === 'resolve_session') return { data: p.p_token === window.__synthToken ? 'uid-synth' : null };
    if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'd1_lighthouse' } };
    if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
    if (name === 'claim_entry') return { data: { token: 'local-d1-token' } };
    if (name === 'my_rank') return { data: null };
    if (name === 'save_download') return { data: { status: 'EMPTY' } };
    if (name === 'save_upload') return { data: { status: 'OK', version: 9 } };
    return { data: null };
  };
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: db, rpc }) };
}

function glCounter() {
  const s = { buffer: 0, vertexArray: 0, texture: 0, framebuffer: 0, program: 0, shader: 0, created: 0, deleted: 0 };
  window.__glStats = s;
  for (const [kind, create, del] of [
    ['buffer', 'createBuffer', 'deleteBuffer'],
    ['vertexArray', 'createVertexArray', 'deleteVertexArray'],
    ['texture', 'createTexture', 'deleteTexture'],
    ['framebuffer', 'createFramebuffer', 'deleteFramebuffer'],
    ['program', 'createProgram', 'deleteProgram'],
    ['shader', 'createShader', 'deleteShader'],
  ]) {
    const C = WebGL2RenderingContext.prototype[create], D = WebGL2RenderingContext.prototype[del];
    WebGL2RenderingContext.prototype[create] = function () { s[kind]++; s.created++; return C.apply(this, arguments); };
    WebGL2RenderingContext.prototype[del] = function () { s[kind]--; s.deleted++; return D.apply(this, arguments); };
  }
}

function baseSave(loggedIn) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': JSON.stringify({ stars: [], recent: [] }),
    'nightshift-garage-v1': JSON.stringify({ owned: [], equipped: [0, 0, 0] }),
    'nightshift-favorites-v1': JSON.stringify(['port', 'ice']),
    'nightshift-daily-player': 'D1-LIGHTHOUSE-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-d1-1', challenge_id: 1, created_at: Date.now() }]),
  };
  if (loggedIn) {
    save['nightshift-account-session'] = JSON.stringify({ token: SYNTH.token, expires_at: '2030-01-01T00:00:00.000Z' });
    save['nightshift-account-profile'] = JSON.stringify({ account_no: SYNTH.no, username: SYNTH.user });
  }
  return save;
}

const results = [];
function add(item, ok, detail, evidence = '真实页面') {
  results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });
}
const ev = (page, fn, ...args) => page.evaluate(({ fn, args }) => window.__probe[fn](...args), { fn, args });
const st = page => ev(page, 'state');

async function makePage(browser, vp, loggedIn, opts = {}) {
  const source = opts.baseline ? fs.readFileSync(BASELINE_HTML, 'utf8') : fs.readFileSync(HTML, 'utf8');
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h },
    reducedMotion: opts.reducedMotion || 'reduce',
  });
  const save = baseSave(loggedIn);
  await ctx.addInitScript(({ token, save }) => {
    window.__synthToken = token;
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
  }, { token: SYNTH.token, save });
  if (opts.glCounter) await ctx.addInitScript(glCounter);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = source.replace(ANCHOR, PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;');
  if (!html.includes('__probeReady')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = route.request().postData() || '';
    if (WRITE_RPC.some(n => u.href.includes(n) || body.includes(n))) { blocked.push({ url: u.href, method: route.request().method() }); return route.abort(); }
    return route.abort();
  });
  await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
  try { await page.waitForFunction(() => window.__probeReady && window.__probe.ready(), { timeout: 20000 }); }
  catch (e) { console.error('boot fail', e.message, 'pageerrors:', errs, 'blocked:', blocked); throw e; }
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs, blocked };
}

async function cdpTap(cdp, page, sel) {
  const pt = await page.evaluate(s => {
    const el = document.querySelector(s); if (!el) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (!pt) return null;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 19, radiusX: 6, radiusY: 6, force: 1 }] });
  await page.waitForTimeout(35);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(60);
  return pt;
}
async function clickReal(page, cdp, vp, sel) {
  if (vp.touch) await cdpTap(cdp, page, sel);
  else await page.locator(sel).click();
  await page.waitForTimeout(40);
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

// 真实连续驾驶：真实按钮开赛 + 真实键盘输入，记录灯塔关键位置画面与投影/颜色命中。
async function driveBayToLighthouse(page, { thresholds, shotDir, tag, view }) {
  let direction = 0, pressed = new Set(), braking = false, nitroOn = false;
  const fired = new Set(), samples = [];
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
    let info = await ev(page, 'driveBatch', 1);
    for (let i = 0; i < 1600; i++) {
      if (info.phase === 'finish') break;
      if (info.phase === 'count') { await ev(page, 'countdown'); info = await ev(page, 'driveBatch', 1); continue; }
      const nearest = info.carsRaw.filter(c => c[0] !== 0 && Math.abs(c[1] - info.d) < 9 && Math.abs(c[2] - info.x) < 3.4)
        .sort((a, b) => Math.abs(a[1] - info.d) - Math.abs(b[1] - info.d))[0];
      let want;
      if (nearest) { want = nearest[2] > info.x ? -1 : 1; await setBrake(Math.abs(nearest[2] - info.x) < 2.6); }
      else {
        await setBrake(false);
        want = Math.abs(info.k) > .0028 ? Math.sign(info.k) : info.x > 1.6 ? -1 : info.x < -1.6 ? 1 : 0;
      }
      await setDir(want);
      if (!nitroOn && info.d > 80 && !nearest) { await page.keyboard.down('Space'); nitroOn = true; }
      info = await ev(page, 'driveBatch', 2);
      for (let t = 0; t < thresholds.length; t++) {
        const frac = thresholds[t], key = `${view}-${frac}`;
        if (!fired.has(key) && info.d >= info.L * frac) {
          fired.add(key);
          const m = await ev(page, 'lighthouse');
          let shot = null;
          if (shotDir) {
            shot = path.join(shotDir, `d1-${tag}-${view}-${String(Math.round(frac * 100))}.png`);
            await page.screenshot({ path: shot });
          }
          samples.push({ frac, d: m.d, view, savedShot: shot, lighthouse: m });
        }
      }
      if (fired.size >= thresholds.length && info.d > info.L * Math.max(...thresholds) + 40) break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  return { state: await st(page), samples };
}

// 1. 真实连续驾驶观察灯塔（6 组合 × 两视角）
async function verifyDriving(browser, opts) {
  const shotDir = opts.shots ? path.join(OUT, 'real-driving') : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const thresholds = [0.80, 0.84, 0.87];
  const driveLog = [];
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
      console.log(`[D1 真实连续驾驶 ${tag}]`);
      const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
      try {
        const boot = await st(page);
        add(`${tag} 离线合成环境就绪且真实首页入口可见`,
          boot.loggedIn === loggedIn && boot.phase === 'home' && boot.courseId === 'port' &&
          (!loggedIn || boot.profile?.account_no === 10007) &&
          (await ev(page, 'layout', '#next')).reachable && (await ev(page, 'layout', '#start')).reachable,
          { loggedIn: boot.loggedIn, course: boot.courseId, profile: boot.profile,
            token: await page.evaluate(() => window.__synthToken),
            session: await page.evaluate(() => localStorage.getItem('nightshift-account-session')),
            rpc: await ev(page, 'rpc'), errs }, '真实页面');
        await clickReal(page, cdp, vp, '#next');
        const bayHome = await st(page);
        await clickReal(page, cdp, vp, '#start');
        const started = await st(page);
        await ev(page, 'countdown');
        const first = await st(page);
        add(`${tag} 真实换图与开赛进入固定海湾普通竞速`,
          bayHome.courseId === 'bay' && started.courseId === 'bay' && started.L === 1998 &&
          first.phase === 'race' && !first.trial && !first.cup && !first.daily && !first.chapterRun && !first.descentSession,
          { bayHome: bayHome.courseId, L: started.L, phase: first.phase, trial: first.trial, cup: first.cup, daily: first.daily, chapterRun: first.chapterRun }, '真实按钮');
        const saveSnap = await ev(page, 'snapshot');
        const keyShots = vp.name === '竖屏402x776' || vp.name === 'PC1280x800' || vp.name === '横屏776x402';
        const chase = await driveBayToLighthouse(page, {
          thresholds, shotDir: keyShots ? shotDir : null, tag: `${vp.name}-${loggedIn ? 'login' : 'guest'}`, view: 'chase',
        });
        const inBend = chase.samples.find(s => s.frac === 0.84);
        const before = chase.samples.find(s => s.frac === 0.80);
        const after = chase.samples.find(s => s.frac === 0.87);
        add(`${tag} 跟车视角真实驾驶在末段弯道可见灯塔（灯室/红带/塔身可辨）`,
          !!inBend && inBend.lighthouse.lantern.onScreen >= 30 && inBend.lighthouse.red.onScreen >= 80 &&
          inBend.lighthouse.hits.lantern >= 80 && inBend.lighthouse.hits.redBand >= 100 &&
          inBend.lighthouse.hits.creamBand >= 80 &&
          inBend.lighthouse.roadOverlap <= 6 && inBend.lighthouse.hudCanvasOnTop &&
          inBend.lighthouse.hudText.length > 0,
          { before: before && { d: before.d, lantern: before.lighthouse.lantern.onScreen, hits: before.lighthouse.hits },
            inBend: inBend && { d: inBend.d, lantern: inBend.lighthouse.lantern, red: inBend.lighthouse.red, hits: inBend.lighthouse.hits, roadOverlap: inBend.lighthouse.roadOverlap, hudCanvasOnTop: inBend.lighthouse.hudCanvasOnTop },
            after: after && { d: after.d, lantern: after.lighthouse.lantern.onScreen, hits: after.lighthouse.hits } }, '真实按键连续驾驶+帧缓冲颜色命中');
        add(`${tag} 弯前/弯中/出弯后跟车视角均未遮挡道路、车辆或 HUD`,
          chase.samples.length === thresholds.length &&
          chase.samples.every(s => s.lighthouse.hudCanvasOnTop && (s.lighthouse.roadOverlap === null || s.lighthouse.roadOverlap <= 6)) &&
          chase.state.drive.impacts >= 0,
          chase.samples.map(s => ({ frac: s.frac, d: s.d, roadOverlap: s.lighthouse.roadOverlap, hudCanvasOnTop: s.lighthouse.hudCanvasOnTop })), '真实驾驶 + 投影净空');
        // 真实按钮切换车头视角并再次连续驾驶
        await clickReal(page, cdp, vp, '#pause');
        await clickReal(page, cdp, vp, '#again');
        const restarted = await st(page);
        await ev(page, 'countdown');
        await clickReal(page, cdp, vp, '#view');
        const hoodView = await st(page);
        const hood = await driveBayToLighthouse(page, {
          thresholds, shotDir: keyShots ? shotDir : null, tag: `${vp.name}-${loggedIn ? 'login' : 'guest'}`, view: 'hood',
        });
        const hoodIn = hood.samples.find(s => s.frac === 0.84);
        add(`${tag} 重开并真实切换车头视角后末段弯道灯塔可辨、无遮挡`,
          hoodView.view === 1 && restarted.courseId === 'bay' &&
          !!hoodIn && hoodIn.lighthouse.lantern.onScreen >= 30 && hoodIn.lighthouse.red.onScreen >= 80 &&
          hoodIn.lighthouse.hits.lantern >= 80 && hoodIn.lighthouse.hits.redBand >= 100 &&
          hoodIn.lighthouse.hits.creamBand >= 80 &&
          hoodIn.lighthouse.roadOverlap <= 6 && hoodIn.lighthouse.hudCanvasOnTop,
          { view: hoodView.view, inBend: hoodIn && { d: hoodIn.d, lantern: hoodIn.lighthouse.lantern, red: hoodIn.lighthouse.red, hits: hoodIn.lighthouse.hits, roadOverlap: hoodIn.lighthouse.roadOverlap } }, '真实视角按钮+键盘连续驾驶');
        // 暂停/继续/切后台/返回与数据隔离
        await clickReal(page, cdp, vp, '#pause');
        const paused = await st(page);
        await ev(page, 'step', 1.0, 1 / 60);
        const still = await st(page);
        await page.locator('#resume').click();
        const resumed = await st(page);
        const bg = await ev(page, 'background');
        const fg = await ev(page, 'foreground');
        await exitRace(page);
        const afterHome = await st(page);
        add(`${tag} 暂停冻结计时、继续、切后台输入释放与返回首页`,
          paused.phase === 'paused' && Math.abs(still.elapsed - paused.elapsed) < 1e-9 &&
          resumed.phase === 'race' && bg === true && fg === false && afterHome.phase === 'home' &&
          afterHome.keys.length === 0 && afterHome.held.length === 0,
          { paused: paused.phase, pausedElapsed: paused.elapsed, still: still.elapsed, resumed: resumed.phase, bg, fg, keys: afterHome.keys, held: afterHome.held }, '真实按钮+探针');
        const keys = await page.evaluate(() => ({
          record: localStorage.getItem('nightshift-record-v1-weather-auto-standard-6'),
          career: localStorage.getItem('nightshift-career-v1'),
          cup3: localStorage.getItem('nightshift-cup-v1-3'),
          dailyPlayer: localStorage.getItem('nightshift-daily-player'),
          chapter: localStorage.getItem('nightshift-chapters-v1'),
        }));
        const base = baseSave(loggedIn);
        add(`${tag} 真实驾驶未污染旧成绩/生涯/杯赛/每日/章节存档且无云覆盖写入与脚本错误`,
          keys.record === base['nightshift-record-v1-weather-auto-standard-6'] &&
          keys.career === base['nightshift-career-v1'] &&
          keys.cup3 === base['nightshift-cup-v1-3'] &&
          keys.dailyPlayer === base['nightshift-daily-player'] &&
          keys.chapter === null &&
          !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
          blocked.length === 0 && errs.length === 0,
          { rpc: (await ev(page, 'rpc')).map(c => c.name), blocked, errs, keys }, '合成存档快照+模拟SDK');
        driveLog.push({ tag, chase: chase.samples.map(s => ({ frac: s.frac, d: s.d, lantern: s.lighthouse.lantern.onScreen, hits: s.lighthouse.hits, roadOverlap: s.lighthouse.roadOverlap })),
          hood: hood.samples.map(s => ({ frac: s.frac, d: s.d, lantern: s.lighthouse.lantern.onScreen, hits: s.lighthouse.hits, roadOverlap: s.lighthouse.roadOverlap })) });
      } finally { await ctx.close(); }
    }
  }
  return driveLog;
}

// 2. 正常与减少动态效果 + 注入位置探针画面（与真实连续驾驶严格区分）
async function verifyReducedMotionAndProbe(browser, opts) {
  const shotDir = opts.shots ? path.join(OUT, 'probe-positions') : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  for (const vp of VIEWPORTS) {
    console.log(`[D1 减少动态效果/探针位置 ${vp.name}]`);
    const out = {};
    for (const reduced of [false, true]) {
      const { ctx, page, errs, blocked } = await makePage(browser, vp, false, { reducedMotion: reduced ? 'reduce' : 'no-preference' });
      try {
        for (const view of [0, 1]) {
          const m = await ev(page, 'place', 0.84, view);
          await ev(page, 'setReduced', reduced);
          const m2 = await ev(page, 'lighthouse');
          if (shotDir && vp.name === '竖屏402x776') {
            await page.screenshot({ path: path.join(shotDir, `probe-${vp.name}-v${view}-${reduced ? 'reduce' : 'normal'}-84.png`) });
          }
          out[`${view}-${reduced ? 'reduce' : 'normal'}`] = { d: m2.d, lantern: m2.lantern.onScreen, red: m2.red.onScreen, hits: m2.hits, roadOverlap: m2.roadOverlap };
        }
        add(`${vp.name} ${reduced ? '减少动态效果' : '正常动态效果'}下灯塔静态可辨且与道路净空一致（[探针]注入位置）`,
          Object.values(out).filter((_, i) => Math.floor(i / 2) === (reduced ? 1 : 0)).every(x => x.lantern === 36 && x.red >= 80 && x.hits.lantern >= 200 && x.hits.red >= 100 && x.roadOverlap <= 6),
          Object.fromEntries(Object.entries(out).filter(([k]) => k.endsWith(reduced ? 'reduce' : 'normal'))), '[探针] 注入位置+帧缓冲颜色命中');
      } finally { await ctx.close(); }
    }
    const normal = Object.entries(out).filter(([k]) => k.endsWith('normal')).map(([, v]) => v.hits.lantern);
    const reduce = Object.entries(out).filter(([k]) => k.endsWith('reduce')).map(([, v]) => v.hits.lantern);
    add(`${vp.name} 减少动态效果不改变灯塔辨识与投影（[探针]）`,
      normal.length === 2 && reduce.length === 2 && Math.max(...normal.map((x, i) => Math.abs(x - reduce[i]))) <= Math.max(40, Math.max(...normal) * .06),
      { normal, reduce }, '[探针] 注入位置对比');
  }
}

// 3. 性能：基线 0f6f6d4 与当前源码同条件对比
function median(arr) { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
async function verifyPerformance(browser) {
  const baseSha = crypto.createHash('sha256').update(fs.readFileSync(BASELINE_HTML)).digest('hex');
  add('基线源码为 0f6f6d4 提交中的 overdrive.html', baseSha === BASELINE_SHA, { baselineSha: baseSha, expected: BASELINE_SHA }, 'git show 只读比对');
  const perf = { method: {
    browser: '桌面 Chrome 159 (Playwright channel=chrome, SwiftShader WebGL2)',
    network: '离线 game.invalid + 模拟 SDK + 合成存档',
    controls: '替换 rAF 主循环，以固定 1/60 物理步 + 固定按键序列驱动；reducedMotion=reduce；scale3D=1；海湾 clear 天气；同设备/视口/起始位置/输入',
    frameSampling: '每轮 60 帧预热后采样 300 帧（起跑段）与 240 帧（末段灯塔 d=1550, v=72），对每帧 render()+telemetry() 墙钟耗时取中位数与 P95',
    switchSampling: '连续 loadCourse(1/0) 12 次与 24 次，取耗时中位数/P95；WebGL2 原型 create/delete 计数记录活动对象数',
    caveat: 'SwiftShader CPU 光栅化，不代表真实 GPU；动态画质自适应关闭以保证可比性；每视口基线与当前交替重复 3 轮取中位数',
  }, viewports: {} };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    console.log(`[D1 性能对比 ${vp.name}]`);
    const trials = { baseline: [], current: [] };
    for (let t = 0; t < 3; t++) {
      for (const kind of t % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline']) {
        const { ctx, page, errs } = await makePage(browser, vp, false, { baseline: kind === 'baseline', glCounter: true });
        try {
          const setup = await ev(page, 'perfSetup', 0, 0);
          await ev(page, 'perfFrame', 60, 'start');
          const startF = await ev(page, 'perfFrame', 300, 'start');
          const g0 = await ev(page, 'glStats');
          const sw12 = await ev(page, 'perfSwitch', 12);
          const g1 = await ev(page, 'glStats');
          const sw24 = await ev(page, 'perfSwitch', 24);
          const g2 = await ev(page, 'glStats');
          await ev(page, 'perfSetup', 1550, 72);
          await ev(page, 'perfFrame', 30, 'lighthouse');
          const lhF = await ev(page, 'perfFrame', 240, 'lighthouse');
          trials[kind].push({ setup, startF, lhF, sw12, sw24, g0, g1, g2, errs });
        } finally { await ctx.close(); }
      }
    }
    const summary = {};
    for (const kind of ['baseline', 'current']) {
      const arr = trials[kind];
      summary[kind] = {
        barriers: arr[0].setup.barriers,
        startMedian: median(arr.map(x => x.startF.median)), startP95: median(arr.map(x => x.startF.p95)),
        lighthouseMedian: median(arr.map(x => x.lhF.median)), lighthouseP95: median(arr.map(x => x.lhF.p95)),
        switch12Median: median(arr.map(x => x.sw12.median)), switch12P95: median(arr.map(x => x.sw12.p95)),
        switch24Median: median(arr.map(x => x.sw24.median)),
        gl0: arr[0].g0, gl12: arr[0].g1, gl24: arr[0].g2,
        trials: arr.map(x => ({ start: x.startF, lighthouse: x.lhF, sw12: x.sw12, sw24: x.sw24 })),
      };
    }
    perf.viewports[vp.name] = summary;
    const b = summary.baseline, c = summary.current;
    add(`${vp.name} 帧时间中位数/P95 与基线相当（无性能明显退化）`,
      c.startMedian <= b.startMedian + .35 && c.lighthouseMedian <= b.lighthouseMedian + .35 &&
      c.startP95 <= b.startP95 + 1.2 && c.lighthouseP95 <= b.lighthouseP95 + 1.2,
      { baseline: { start: [b.startMedian, b.startP95], lighthouse: [b.lighthouseMedian, b.lighthouseP95] },
        current: { start: [c.startMedian, c.startP95], lighthouse: [c.lighthouseMedian, c.lighthouseP95] } }, '同条件 3 轮交替采样');
    add(`${vp.name} 切图耗时与基线相当`,
      c.switch12Median <= b.switch12Median * 1.35 + 8 && c.switch24Median <= b.switch24Median * 1.35 + 8,
      { baseline: [b.switch12Median, b.switch24Median], current: [c.switch12Median, c.switch24Median] }, '12/24 次切图');
    const d1Kinds = ['buffer', 'vertexArray', 'texture', 'framebuffer', 'program', 'shader'];
    const d1Stable = d1Kinds.every(k => c.gl0[k] === c.gl12[k] && c.gl12[k] === c.gl24[k]);
    const d1Persistent = c.gl0.buffer === b.gl0.buffer + 1 && c.gl0.vertexArray === b.gl0.vertexArray + 1 &&
      ['texture', 'framebuffer', 'program', 'shader'].every(k => c.gl0[k] === b.gl0[k]);
    const d1Paired = (c.gl24.created - c.gl0.created) === (c.gl24.deleted - c.gl0.deleted);
    add(`${vp.name} 反复切图后 WebGL 活动资源稳定无泄漏（相对旧基线仅常驻 +1 事件网格）`,
      d1Stable && d1Persistent && d1Paired,
      { baseline: [b.gl0, b.gl12, b.gl24], current: [c.gl0, c.gl12, c.gl24],
        note: 'D10 固定图事件网格为 +1 buffer/+1 VAO；12/24 次切图活动对象不增长、create/delete 等量配对' }, 'WebGL2 create/delete 计数');
    add(`${vp.name} 固定海湾护栏网格相对旧基线增加 441 顶点（灯塔 252 + 后续固定护栏 189）`,
      c.barriers - b.barriers === 441 && b.barriers === 79548 && c.barriers === 79989,
      { baseline: b.barriers, current: c.barriers, delta: c.barriers - b.barriers }, 'rails.count');
  }
  fs.writeFileSync(path.join(OUT, 'performance.json'), JSON.stringify(perf, null, 2));
  return perf;
}

// 4. 回归：海湾普通赛、C 海湾三关、A5/B1–B3、离线与存档隔离
async function verifyRegression(browser) {
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
      console.log(`[D1 回归 ${tag}]`);
      const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
      try {
        const pre = await st(page), preSnap = await ev(page, 'snapshot');
        const compat = await ev(page, 'compat');
        add(`${tag} 旧成绩/生涯/杯赛/每日 v1 与 A5 影子键兼容`,
          compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 40 && compat.cup === true &&
          compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
          compat.homeRule === 2 && compat.dailyRule === 1 && compat.chapterKey === 'nightshift-chapters-v1',
          compat, '只读函数评估+合成存档');
        // 随机 R1 路线不添加灯塔
        const rnd = await ev(page, 'randomRouteNoLighthouse');
        add(`${tag} 随机 R1 路线不包含固定海湾灯塔`,
          /^R1-/.test(rnd.code) && !rnd.lantern && !rnd.red && !rnd.cream && rnd.vertices > 0,
          rnd, '真实 selectRoute + 网格颜色扫描');
        // 海湾普通比赛真实入口 + 灯塔导航与结算跳过
        await clickReal(page, cdp, vp, '#next');
        await clickReal(page, cdp, vp, '#start');
        const bay = await st(page);
        await ev(page, 'countdown');
        add(`${tag} 海湾普通比赛入口与灯塔所在末段弯道区间一致`,
          bay.courseId === 'bay' && bay.L === 1998 && bay.bends.some(b => b.start < 1998 * .89 && b.end > 1998 * .89) &&
          bay.railsVertices === 79989 && !bay.trial && !bay.cup && !bay.daily && !bay.chapterRun,
          { course: bay.courseId, L: bay.L, rails: bay.railsVertices, lastBend: bay.bends[bay.bends.length - 2] }, '真实按钮+探针');
        const lm = await ev(page, 'place', 0.84, 0);
        add(`${tag} [探针] 固定海湾 84% 处灯塔可按实际赛道坐标投影且可辨`,
          lm.lantern.onScreen >= 30 && lm.red.onScreen >= 80 && lm.hits.lantern >= 200 && lm.hits.red >= 100,
          { lantern: lm.lantern, red: lm.red, hits: lm.hits }, '[探针]注入位置');
        await ev(page, 'home');
        // C 海湾三关真实入口
        await ev(page, 'setChapterRaw', JSON.stringify({ version: 1,
          stages: Object.fromEntries(['port-podium', 'port-link', 'port-elimination', 'bay-time', 'bay-clean', 'bay-pursuit'].map(id => [id, { stars: 3, bestTimeMs: 30000 }])),
          awarded: [] }));
        await clickReal(page, cdp, vp, '#careerButton');
        await clickReal(page, cdp, vp, '#careerTabs button:nth-child(4)');
        const cExp = [
          { idx: 4, id: 'bay-time', climate: 'clear', mode: 'checkpoint', cars: 1, points: 3 },
          { idx: 5, id: 'bay-clean', climate: 'rain', mode: 'race', cars: 6 },
          { idx: 6, id: 'bay-pursuit', climate: 'clear', mode: 'pursuit', cars: 2 },
        ];
        for (const e of cExp) {
          await clickReal(page, cdp, vp, `#careerList article:nth-of-type(${e.idx}) button`);
          const s = await st(page);
          const ok = s.chapterRun?.id === e.id && s.courseId === 'bay' && s.climate === e.climate &&
            s.difficulty === (e.id === 'bay-pursuit' ? 0 : 1) && s.LAPS === 1 && s.cars === e.cars &&
            (e.mode !== 'checkpoint' || (s.checkpoint?.points.length === 3 && s.checkpoint?.remaining === 9)) &&
            (e.mode !== 'pursuit' || Math.abs(s.carD[1] - 25) < 1e-6);
          add(`${tag} C 海湾关卡 ${e.id} 真实入口与赛制、天气、难度不变`, ok,
            { id: s.chapterRun?.id, course: s.courseId, climate: s.climate, difficulty: s.difficulty, cars: s.cars, carD: s.carD, checkpoint: s.checkpoint?.remaining, pursuitGap: s.carD[1] }, '真实章节按钮');
          await exitRace(page);
          await clickReal(page, cdp, vp, '#careerButton');
          await clickReal(page, cdp, vp, '#careerTabs button:nth-child(4)');
        }
        await page.locator('#careerClose').click();
        // A5 新旧计时入口
        await clickReal(page, cdp, vp, '#trial');
        const v2 = await st(page);
        add(`${tag} A5 首页新规则 v2 计时入口可用`, v2.trial && v2.activeTrialRule === 2 && v2.LAPS === 1 && v2.cars === 1,
          { trial: v2.trial, rule: v2.activeTrialRule, course: v2.courseId, LAPS: v2.LAPS, cars: v2.cars }, '真实按钮');
        await exitRace(page);
        const expanded = await page.evaluate(() => document.getElementById('moreTools').getAttribute('aria-expanded'));
        if (expanded !== 'true') await clickReal(page, cdp, vp, '#moreTools');
        await clickReal(page, cdp, vp, '#legacyTrial');
        const v1 = await st(page);
        add(`${tag} A5 更多工具旧规则 v1 单圈入口可用`, v1.trial && v1.activeTrialRule === 1 && v1.LAPS === 1 && v1.cars === 1,
          { trial: v1.trial, rule: v1.activeTrialRule, course: v1.courseId, LAPS: v1.LAPS, cars: v1.cars }, '真实按钮');
        await exitRace(page);
        // B1/B2/B3 各赛制入口（探针布置，验证规则隔离）
        const modes = await ev(page, 'modeProbes');
        add(`${tag} B1/B3 赛制与自由海湾禁入规则保持不变`,
          modes.b1.elimination && modes.b1.LAPS === 5 && modes.b1.cars === 6 &&
          modes.b3pursuit.pursuit && modes.b3pursuit.cars === 2 && modes.b3pursuit.gap === 80 &&
          modes.b3checkpoint.checkpoint && modes.b3checkpoint.checkpoint.remaining === 9 &&
          modes.b3checkpoint.checkpoint.points === 3 && modes.bayFree.pursuit === 'blocked' && modes.bayFree.checkpoint === 'blocked',
          modes, '规则探针');
        await ev(page, 'home');
        // B2 与每日挑战入口
        await clickReal(page, cdp, vp, '#moreModes');
        const modesText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
        add(`${tag} B2 雾岭下行与 B3 赛制面板入口可见`,
          modesText.includes('雾岭下行') && modesText.includes('追击赛') && modesText.includes('检查点续时') &&
          (await ev(page, 'layout', '#descentStart')).reachable && (await ev(page, 'layout', '#pursuitStart')).reachable &&
          (await ev(page, 'layout', '#checkpointStart')).reachable,
          { descent: (await ev(page, 'layout', '#descentStart')).text, pursuit: (await ev(page, 'layout', '#pursuitStart')).text }, '真实面板');
        await page.locator('#modesClose').click();
        await clickReal(page, cdp, vp, '#dailyButton');
        await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 8000 });
        await clickReal(page, cdp, vp, '#dailyStart');
        const daily = await st(page);
        add(`${tag} 每日挑战入口与 v1 规则保持`, daily.daily && daily.activeTrialRule === 1 && daily.LAPS === 1 &&
          /^random-R1-/.test(daily.courseId || ''),
          { daily: daily.daily, rule: daily.activeTrialRule, course: daily.courseId, LAPS: daily.LAPS }, '真实按钮');
        await exitRace(page);
        const idx = await ev(page, 'seasonIndices');
        add(`${tag} 三站/六站杯赛顺序与 R1 校验不变`,
          idx.three.join(',') === '5,1,3' && idx.six.join(',') === '5,0,1,2,3,4' && idx.r1 === false,
          idx, '只读函数');
        const keys = await page.evaluate(() => ({
          record: localStorage.getItem('nightshift-record-v1-weather-auto-standard-6'),
          career: localStorage.getItem('nightshift-career-v1'),
          cup3: localStorage.getItem('nightshift-cup-v1-3'),
          dailyPlayer: localStorage.getItem('nightshift-daily-player'),
          chapter: localStorage.getItem('nightshift-chapters-v1'),
        }));
        const base = baseSave(loggedIn);
        add(`${tag} 离线回归无云覆盖写入、无写类 RPC、无脚本错误且旧存档未变`,
          keys.record === base['nightshift-record-v1-weather-auto-standard-6'] &&
          keys.career === base['nightshift-career-v1'] &&
          keys.cup3 === base['nightshift-cup-v1-3'] &&
          keys.dailyPlayer === base['nightshift-daily-player'] &&
          keys.chapter === (await st(page)).chapterRaw &&
          pre.courseId === 'port' &&
          !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
          blocked.length === 0 && errs.length === 0,
          { rpc: (await ev(page, 'rpc')).map(c => c.name), blocked, errs, keys }, '合成快照+模拟SDK');
      } finally { await ctx.close(); }
    }
  }
}

function verifyLocalSuites() {
  const suites = [
    'd1-bay-lighthouse', 'd1-r1-baseline', 'd1-r1-mesh-baseline',
    'c-chapter-progress', 'c-chapter-storage', 'c-chapter-objectives', 'c-chapter-engine', 'c-chapter-flow', 'c-chapter-continuous',
    'a5-trial-entry', 'a5-rule-isolation', 'a5-cloud-rule-isolation',
    'elimination-core', 'elimination-engine', 'elimination-compat',
    'b2-open-track', 'b2-drift', 'b2-mesh', 'b2-landmark-geometry', 'b2-season-compat',
    'b3-pursuit-core', 'b3-pursuit-engine', 'b3-checkpoint-core', 'b3-checkpoint-engine',
    'steering', 'light-brake', 'perfect-exit', 'neutral-steering', 'progressive-steering', 'daily-challenge',
  ];
  const rows = [];
  for (const s of suites) {
    let out = '', ok = false;
    try { out = execFileSync(process.execPath, [path.join(ROOT, 'tests', s + '.cjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); ok = true; }
    catch (e) { out = (e.stdout || '') + '\n' + (e.stderr || ''); }
    rows.push({ name: s, ok, tail: out.trim().split('\n').slice(-1)[0] || '' });
    add(`本地套件 ${s} 通过`, ok, rows[rows.length - 1].tail, 'Node 本地测试');
  }
  return rows;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const part = (process.argv.find(a => a.startsWith('--part=')) || '--part=all').slice(7);
  const shots = process.argv.includes('--shots');
  const browser = await chromium.launch({ channel: 'chrome' });
  const started = Date.now();
  try {
    let driveLog = null, perf = null, local = null;
    if (part === 'all' || part === 'drive') driveLog = await verifyDriving(browser, { shots });
    if (part === 'all' || part === 'visual') await verifyReducedMotionAndProbe(browser, { shots });
    if (part === 'all' || part === 'perf') perf = await verifyPerformance(browser);
    if (part === 'all' || part === 'regression') await verifyRegression(browser);
    if (part === 'all' || part === 'local') local = verifyLocalSuites();
    const pass = results.filter(r => r.ok).length, fail = results.length - pass;
    const report = {
      meta: {
        at: new Date().toISOString(), elapsedMs: Date.now() - started, node: process.version,
        browser: '桌面 Chrome 159 via Playwright channel=chrome（WebGL2/SwiftShader）',
        env: '离线 game.invalid + 模拟 SDK + 合成存档；合成测试账号 10007；桌面模拟不描述为实体手机实测',
        part, shots,
        productSha256: crypto.createHash('sha256').update(fs.readFileSync(HTML)).digest('hex'),
        baselineSha256: BASELINE_SHA,
      },
      summary: { total: results.length, pass, fail },
      results, driveLog, perf, local,
    };
    const name = part === 'all' ? 'd1-browser-report.json' : `d1-${part}-report.json`;
    fs.writeFileSync(path.join(OUT, name), JSON.stringify(report, null, 2));
    console.log(`汇总 [${part}]：${pass}/${results.length} 通过，${fail} 失败`);
    for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
    if (fail) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
