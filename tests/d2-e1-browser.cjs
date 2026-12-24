// D2 海湾隧道试点 + E1 单圈本地复盘：桌面 Chrome + Playwright 完整浏览器验收。
// 离线 game.invalid + 模拟 SDK + 合成存档；真实连续驾驶与 [探针] 注入位置/轨迹严格区分。
// 基线 76d381e 与当前源码同条件性能对比；不读写真实账号与云存档，不构建/提交/推送/部署。
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = '/tmp/d2-baseline-overdrive.html';
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d2-e1');
const BASELINE_SHA = '8b6dbbdd0816b610428c1f35eeee961b0f4b8896b3fb6c2dc5b7952892049fff';
const SYNTH = { token: 'SYNTH-D2E1-10007', no: 10007, user: 'd2_e1_recap' };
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
   shelter:+shelterAt(hero.d).toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
   traceLen:trace.length,trialBestTime:trialBest?+trialBest.time.toFixed(3):null,
   finishCalls:window.__finishCalls,rewardCalls:JSON.parse(JSON.stringify(window.__rewardCalls)),
   msg,notice:$('notice').textContent,caption:$('caption').textContent,result:$('result').textContent,
   stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
   recap:[...$('stats').querySelectorAll('.raceRecap')].map(n=>n.textContent),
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
 driveBatch(n=3){for(let i=0;i<n;i++)update(1/60);const s=this.state(),h=this.steerHint();
  return {phase:s.phase,d:s.hero.d,x:s.hero.x,v:s.hero.v,k:h.k,L:s.L,elapsed:s.elapsed,impacts:s.drive.impacts,carsRaw:s.carsRaw,shelter:s.shelter,exposure:s.exposure}},
 setView(v){view=v;dirty=true;return view},
 setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});dirty=true;return reduced.matches},
 setScale(v){scale3D=v;resize();dirty=true;return scale3D},
 home(){home()},
 background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
 foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return document.hidden},
 // 隧道投影、净空、帧缓冲亮度、天气与音频遮蔽；返回当前真实驾驶位置或 [探针] 注入位置。
 tunnelMeasure(){
  camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{
   cursor=0;bayPassage(.56,.64);upload(true);const tunnel=uploads.pop();
   cursor=0;landmarks();upload(true);const scene=uploads.pop();
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   const center=track.filter((_,i)=>i%3===0).map(({p,r,u})=>({p,r,u}));
   let close=0,onscreen=0,minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
   const verts=[];
   for(let i=0;i<tunnel.length;i+=13){
    const v=tunnel.slice(i,i+3);verts.push(v);
    const q=proj(v);if(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H){onscreen++;minX=Math.min(minX,q.x);maxX=Math.max(maxX,q.x);minY=Math.min(minY,q.y);maxY=Math.max(maxY,q.y)}
    let nearest=null,dist=Infinity;
    for(const t of center){const dd=Math.hypot(v[0]-t.p[0],v[2]-t.p[2]);if(dd<dist){dist=dd;nearest=t}}
    const rel=v.map((x,j)=>x-nearest.p[j]);
    const x=rel.reduce((a,z,j)=>a+z*nearest.r[j],0),y=rel.reduce((a,z,j)=>a+z*nearest.u[j],0);
    if(Math.abs(x)<10.3&&y>-.5&&y<5.5)close++;
   }
   let kind13=0;for(let i=12;i<scene.length;i+=13)if(scene[i]===13)kind13++;
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
   const X0=Math.floor(w*.25),X1=Math.ceil(w*.75),Y0=Math.floor(h*.30),Y1=Math.ceil(h*.70);
   const px=new Uint8Array((X1-X0)*(Y1-Y0)*4);
   gl.readPixels(X0,Y0,X1-X0,Y1-Y0,gl.RGBA,gl.UNSIGNED_BYTE,px);
   let lum=0,dark=0,bright=0,maxL=0,n=0;
   for(let i=0;i<px.length;i+=4){const r=px[i],g=px[i+1],b=px[i+2],v=.2126*r+.7152*g+.0722*b;
    lum+=v;n++;maxL=Math.max(maxL,v);if(r<12&&g<12&&b<12)dark++;if(r>245&&g>245&&b>245)bright++}
   const cover=shelterAt(hero.d),outside=1-cover*.89;
   const rainAmount=Math.max(weather.rain,weather.snow,weather.dust,weather.stars,weather.ash)*(1-cover);
   const layerOrder=[...document.querySelectorAll('canvas')].map(c=>c.id);
   return {mode:'tunnel-measure',W,H,d:+hero.d.toFixed(1),frac:+(hero.d/L).toFixed(4),view,reduced:!!reduced.matches,weather:weather.mode,
    shelter:+cover.toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
    rainAmount:+rainAmount.toFixed(4),lensRainActive:!(reduced.matches||weather.rain<.04||hero.v<12||cover>.6),
    audioCover:+cover.toFixed(4),audioOutside:+outside.toFixed(4),audioEchoGain:+(cover*.25).toFixed(4),
    tunnel:{vertices:verts.length/13,onScreen:onscreen,clearanceViolations:close,minX:onscreen?Math.round(minX):null,maxX:onscreen?Math.round(maxX):null,minY:onscreen?Math.round(minY):null,maxY:onscreen?Math.round(maxY):null,kind13},
    frame:{meanLum:+(lum/n).toFixed(2),maxLum:+maxL.toFixed(1),darkPx:dark,brightPx:bright,px:n},
    hudText:this.hud(),layerOrder,glError:gl.getError(),
    shaderStatus:JSON.parse(JSON.stringify(window.__glShaderStats||{})),
    hudCanvasOnTop:layerOrder.indexOf('hud')>layerOrder.indexOf('scene')};
  }finally{gl.bufferData=orig;cursor=0}
 },
 // [探针] 注入位置：仅用于天气/动态效果/视角静态矩阵，不代表真实连续驾驶。
 place(frac,v,climate,red){
  loadCourse(1);selections.set('bay',climate||'clear');resetRace();phase='race';controls();
  hero.d=L*frac;hero.x=0;hero.v=72;view=v;elapsed=40;
  Object.defineProperty(reduced,'matches',{value:!!red,configurable:true});dirty=true;
  return this.tunnelMeasure();
 },
 curveSetup(climate){loadCourse(1);selections.set('bay',climate||'rain');resetRace();phase='race';controls();return this.state()},
 curvePoint(frac){hero.d=L*frac;hero.x=0;hero.v=72;
  return {frac:+frac.toFixed(4),shelter:+shelterAt(hero.d).toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
   rain:+(weather.rain*(1-shelterAt(hero.d))).toFixed(4),outside:+(1-shelterAt(hero.d)*.89).toFixed(4),
   echo:+(shelterAt(hero.d)*.25).toFixed(4)}},
 // [探针] 音频增益随遮蔽的过渡曲线（使用真实 synth.update 与 AudioParam.setTargetAtTime 记录）。
 audioCurve(){
  const saved={d:hero.d,x:hero.x,v:hero.v},out=[];
  synth.enable(true);
  for(const frac of [.52,.565,.60,.635,.68]){
   hero.d=L*frac;hero.x=0;hero.v=72;
   window.__audioCapture=[];
   synth.update(.5,false,0,true,0);
   const vals=window.__audioCapture.slice();
   out.push({frac,shelter:+shelterAt(hero.d).toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
    echoGain:vals[0]!==undefined?+vals[0].toFixed(4):null,airGain:vals[6]!==undefined?+vals[6].toFixed(4):null,
    rainGain:vals[7]!==undefined?+vals[7].toFixed(4):null,captured:vals.length});
  }
  hero.d=saved.d;hero.x=saved.x;hero.v=saved.v;window.__audioCapture=null;
  return out;
 },
 // E1 探针：可核对的隔离轨迹与真实结算函数（不修改真实存档）。
 e1Loss(current,reference,step){return trialLossWindow(current,reference,step)},
 e1Trace(){return trace.map(r=>r.slice())},
 e1Best(){return trialBest?{time:trialBest.time,samples:trialBest.samples.map(r=>r.slice())}:null},
 e1SetBest(b){trialBest=b;return !!trialBest},
 e1SetTrace(t){trace=t.map(r=>r.slice());return trace.length},
 e1SetFinish(sec){hero.finish=sec;return hero.finish},
 e1Settle(){timeTrialResult();return this.state()},
 e1Key(rule,id){return trialKey(rule,id)},
 e1Keys(){
  const v2=trialKey(2),v1=trialKey(1),v2rain=trialKey(2,'rain'),v1rain=trialKey(1,'rain');
  loadCourse(2);const ice=trialKey(2);loadCourse(0);
  return {v2,v1,v2rain,v1rain,ice}},
 e1ZoneKeys(){return {v2:trialKey(2),v1:trialKey(1),v2rain:trialKey(2,'rain'),v1rain:trialKey(1,'rain')}},
 e1Read(key){records.delete(key);return readBest(key)},
 e1Write(key,best){saveBest(key,best);return localStorage.getItem(key)},
 e1RunSynthetic({best,now,finish,rule=2,daily=false,mapCode='R1-TEST',callback=null}){
  activeTrialRule=rule;trialBest=best;trace=now.map(r=>r.slice());
  hero.finish=finish!==undefined?finish:now[now.length-1][0]/1000;
  dailyRun=daily?{mapCode,callback:callback||(x=>{window.__dailySent=x})}:null;
  if(daily)course.code=mapCode;else course.code=null;
  window.__dailySent=null;
  const s=this.state();timeTrialResult();
  return {before:s,after:this.state(),dailySent:window.__dailySent||null};
 },
 snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
 rpc(){return window.__rpcCalls||[]},
 compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
  cup:validCup(readBest(cupKey(3)),3),key1:trialKey(1),key2:trialKey(2),
  key1Weather:trialKey(1,'rain'),key2Weather:trialKey(2,'rain'),
  homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),chapterKey:chapterProgressKey,
  sampleStep,shelterBay:shelters.bay}},
 seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),
  six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),
  r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
 randomRouteNoTunnel(){const g=generateCourse(0x4d534847);selectRoute(g);
  const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{cursor=0;barriers();const all=uploads.pop();const colors=new Set();
   for(let i=0;i<all.length;i+=13)colors.add(all.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','));
   return {code:g.code,lantern:colors.has('255,243,173'),red:colors.has('201,83,67'),
    kelp:colors.has('68,180,150'),vertices:all.length/13,dCover:shelterAt(L*.6),exposure:bayTunnelExposure(L*.6)};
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
 perfSetup(startD,startV,climate,viewVal){loadCourse(1);selections.set('bay',climate||'clear');resetRace();phase='race';controls();
  scale3D=1;resize();hero.d=startD;hero.x=0;hero.v=startV;elapsed=0;view=viewVal||0;dirty=true;
  return {L,barriers:rails.count,road:road.count,scale3D,W,H}},
 perfFrame(n,mode){const times=[];
  for(let i=0;i<n;i++){
   keys.clear();
   if(mode==='tunnel'){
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
 glStats(){return JSON.parse(JSON.stringify(window.__glStats))},
 shaderStatus(){return JSON.parse(JSON.stringify(window.__glShaderStats||{}))}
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
    if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'd2_e1_recap' } };
    if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
    if (name === 'claim_entry') return { data: { token: 'local-d2e1-token' } };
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
  const gs = { programs: 0, linked: 0, linkFailures: 0 };
  window.__glShaderStats = gs;
  const LP = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (p) {
    LP.call(this, p); gs.programs++;
    if (this.getProgramParameter(p, this.LINK_STATUS)) gs.linked++; else gs.linkFailures++;
  };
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
  window.__audioCapture = null;
  if (window.AudioParam) {
    const ST = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (v, t, tc) {
      if (window.__audioCapture) window.__audioCapture.push(v);
      return ST.apply(this, arguments);
    };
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
    'nightshift-daily-player': 'D2E1-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-d2e1-1', challenge_id: 1, created_at: Date.now() }]),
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
  if (opts.glCounter || !opts.baseline) await ctx.addInitScript(glCounter);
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
async function selectWeather(page, cdp, vp, mode) {
  for (let i = 0; i < 8; i++) {
    if ((await st(page)).weather === mode) return true;
    await clickReal(page, cdp, vp, '#weather');
  }
  return (await st(page)).weather === mode;
}

// 真实键盘连续驾驶，按路程阈值采样隧道入口前/入口/内部/出口/出口后；thresholds 与 view 对应。
async function driveThroughTunnel(page, { thresholds, shotDir, tag, view }) {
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
    for (let i = 0; i < 1400; i++) {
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
        const frac = thresholds[t], key = String(frac);
        if (!fired.has(key) && info.d >= info.L * frac) {
          fired.add(key);
          const m = await ev(page, 'tunnelMeasure');
          let shot = null;
          if (shotDir) {
            shot = path.join(shotDir, `d2-${tag}-${view}-${String(Math.round(frac * 1000))}.png`);
            await page.screenshot({ path: shot });
          }
          samples.push({ frac, savedShot: shot, measure: m });
        }
      }
      if (fired.size >= thresholds.length && info.d > info.L * Math.max(...thresholds) + 30) break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  return { state: await st(page), samples };
}

// D2-1 / D2-2 / D2-3：真实连续驾驶覆盖 6 组合 × 晴天跟车、雨天车头、雨天跟车+减少动态效果。
async function verifyD2Driving(browser, opts) {
  const shotDir = opts.shots ? path.join(OUT, 'real-driving') : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const thresholds = [0.52, 0.565, 0.60, 0.635, 0.68];
  const driveLog = [];
  const conditions = [
    { name: '晴-跟车', climate: 'clear', view: 0, reduced: false },
    { name: '雨-车头', climate: 'rain', view: 1, reduced: false },
    { name: '雨-跟车-减少动态', climate: 'rain', view: 0, reduced: true },
  ];
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      for (const cond of conditions) {
        const tag = `${vp.name}-${loggedIn ? 'login' : 'guest'}-${cond.name}`;
        console.log(`[D2 真实连续驾驶 ${tag}]`);
        const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn, { reducedMotion: cond.reduced ? 'reduce' : 'no-preference' });
        try {
          const boot = await st(page);
          await clickReal(page, cdp, vp, '#next');
          const bayHome = await st(page);
          const weatherOk = await selectWeather(page, cdp, vp, cond.climate);
          if (!weatherOk) throw new Error('真实天气按钮未切到 ' + cond.climate);
          await clickReal(page, cdp, vp, '#start');
          const started = await st(page);
          await ev(page, 'countdown');
          if (cond.view === 1) await clickReal(page, cdp, vp, '#view');
          const viewState = await st(page);
          const saveSnap = await ev(page, 'snapshot');
          const run = await driveThroughTunnel(page, { thresholds, shotDir, tag, view: cond.view === 1 ? 'hood' : 'chase' });
          const ss = run.samples, inside = ss.find(x => x.frac === 0.60), pre = ss.find(x => x.frac === 0.52), post = ss.find(x => x.frac === 0.68);
          const okBoot = boot.loggedIn === loggedIn && boot.phase === 'home' && boot.courseId === 'port' &&
            (!loggedIn || boot.profile?.account_no === 10007) && bayHome.courseId === 'bay' &&
            started.courseId === 'bay' && started.L === 1998 && started.weather === cond.climate &&
            viewState.view === cond.view && started.reduced === cond.reduced && !started.trial && !started.cup && !started.daily && !started.chapterRun;
          add(`${tag} 真实入口与天气/视角/动态效果设置正确`, okBoot,
            { loggedIn: boot.loggedIn, profile: boot.profile, course: started.courseId, L: started.L, weather: started.weather, view: viewState.view, reduced: started.reduced }, '真实按钮');
          add(`${tag} 入口前/入口/内部/出口/出口后五点真实驾驶采样齐全且通道几何无穿模`,
            ss.length === thresholds.length && ss.every(s => s.measure.tunnel.clearanceViolations === 0 && s.measure.tunnel.kind13 > 0 &&
              s.measure.glError === 0 && s.measure.shaderStatus.linkFailures === 0 && s.measure.hudCanvasOnTop && s.measure.hudText.length > 0),
            ss.map(s => ({ frac: s.frac, d: s.measure.d, shelter: s.measure.shelter, exposure: s.measure.exposure,
              tunnel: s.measure.tunnel, glError: s.measure.glError, shaders: s.measure.shaderStatus })), '真实按键连续驾驶');
          const lumSeq = ss.map(s => s.measure.frame.meanLum);
          const maxStep = Math.max(...lumSeq.slice(1).map((v, i) => Math.abs(v - lumSeq[i])));
          add(`${tag} 洞口亮度平顺、无黑屏/闪白，雨粒与音频遮蔽按通道过渡`,
            !!inside && pre.measure.exposure === 1 && post.measure.exposure === 1 &&
            inside.measure.shelter > .99 && inside.measure.exposure > 1.13 &&
            inside.measure.frame.darkPx < 0.02 * inside.measure.frame.px &&
            ss.every(s => s.measure.frame.meanLum > 18 && s.measure.frame.meanLum < 235 &&
              s.measure.frame.darkPx < 0.02 * s.measure.frame.px &&
              s.measure.frame.brightPx < 0.12 * s.measure.frame.px) &&
            maxStep < 45 &&
            (cond.climate !== 'rain' || (pre.measure.rainAmount > 0 && inside.measure.rainAmount === 0 && post.measure.rainAmount > 0 &&
              inside.measure.audioEchoGain > pre.measure.audioEchoGain && inside.measure.audioOutside < pre.measure.audioOutside)) &&
            (cond.reduced || ss.every(s => s.measure.lensRainActive === (cond.climate === 'rain' ? s.measure.shelter <= .6 : false))),
            { lumSeq, maxStep: +maxStep.toFixed(2), frames: ss.map(s => ({ frac: s.frac, meanLum: s.measure.frame.meanLum, dark: s.measure.frame.darkPx, bright: s.measure.frame.brightPx,
              rainAmount: s.measure.rainAmount, lensRain: s.measure.lensRainActive, echo: s.measure.audioEchoGain, outside: s.measure.audioOutside, exposure: s.measure.exposure })) }, '真实驾驶+帧缓冲/遮蔽曲线');
          add(`${tag} 真实驾驶未污染旧存档且无云覆盖写入与脚本错误`,
            (await ev(page, 'snapshot')) === saveSnap &&
            !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
            blocked.length === 0 && errs.length === 0,
            { rpc: (await ev(page, 'rpc')).map(c => c.name), blocked, errs }, '合成存档快照+模拟SDK');
          driveLog.push({ tag, climate: cond.climate, view: cond.view, reduced: cond.reduced,
            samples: ss.map(s => ({ frac: s.frac, d: s.measure.d, shelter: s.measure.shelter, exposure: s.measure.exposure,
              meanLum: s.measure.frame.meanLum, rain: s.measure.rainAmount, onScreen: s.measure.tunnel.onScreen,
              clearance: s.measure.tunnel.clearanceViolations, shot: s.savedShot })) });
        } finally { await ctx.close(); }
      }
    }
  }
  return driveLog;
}

// D2-2 / D2-3 / D2-4：[探针] 注入位置矩阵与音频/曝光/雨量逐点曲线（与真实连续驾驶分开）。
async function verifyD2Probe(browser) {
  const shotDir = path.join(OUT, 'probe-positions');
  fs.mkdirSync(shotDir, { recursive: true });
  for (const vp of VIEWPORTS) {
    console.log(`[D2 探针位置矩阵 ${vp.name}]`);
    const samples = [];
    for (const climate of ['clear', 'rain']) {
      for (const reduced of [false, true]) {
        for (const view of [0, 1]) {
          const { ctx, page, errs } = await makePage(browser, vp, false, { reducedMotion: reduced ? 'reduce' : 'no-preference' });
          try {
            const m = await ev(page, 'place', 0.60, view, climate, reduced);
            if (vp.name === '竖屏402x776' && climate === 'rain' && !reduced) {
              await page.screenshot({ path: path.join(shotDir, `probe-${vp.name}-${climate}-v${view}-60.png`) });
            }
            samples.push({ climate, reduced, view, shelter: m.shelter, exposure: m.exposure,
              rainAmount: m.rainAmount, lensRainActive: m.lensRainActive,
              onScreen: m.tunnel.onScreen, clearance: m.tunnel.clearanceViolations, kind13: m.tunnel.kind13,
              meanLum: m.frame.meanLum, dark: m.frame.darkPx, bright: m.frame.brightPx, glError: m.glError, shaders: m.shaderStatus, errs });
          } finally { await ctx.close(); }
        }
      }
    }
    add(`${vp.name} [探针] 晴/雨 × 两种视角 × 正常/减少动态效果下隧道几何与着色器一致`,
      samples.length === 8 && samples.every(s => s.shelter > .99 && s.exposure > 1.13 &&
        s.clearance === 0 && s.kind13 > 0 && s.onScreen > 0 && s.glError === 0 &&
        s.shaders.linkFailures === 0 && s.shaders.linked === s.shaders.programs && s.errs.length === 0 &&
        s.dark === 0 && s.bright < 0.12 * (vp.w * vp.h * .2) && s.meanLum > 18 && s.meanLum < 235),
      samples, '[探针] 注入位置');
    add(`${vp.name} [探针] 雨粒与减少动态效果在通道内正确收敛`,
      samples.every(s => s.climate !== 'clear' || s.rainAmount === 0) &&
      samples.every(s => s.climate !== 'rain' || s.rainAmount === 0 || (s.reduced && s.lensRainActive === false)) &&
      samples.filter(s => s.climate === 'rain' && !s.reduced).every(s => s.lensRainActive === false),
      samples.map(s => ({ climate: s.climate, reduced: s.reduced, view: s.view, rain: s.rainAmount, lensRain: s.lensRainActive })), '[探针] 注入位置');
    // 曝光/雨量/音频遮蔽连续曲线
    const { ctx, page } = await makePage(browser, vp, false, { glCounter: true });
    try {
      await ev(page, 'curveSetup', 'rain');
      const curve = [];
      for (let i = 0; i <= 100; i++) curve.push(await ev(page, 'curvePoint', .54 + i * .0014));
      const audio = await ev(page, 'audioCurve');
      const maxExpStep = Math.max(...curve.slice(1).map((x, i) => Math.abs(x.exposure - curve[i].exposure)));
      const maxRainStep = Math.max(...curve.slice(1).map((x, i) => Math.abs(x.rain - curve[i].rain)));
      add(`${vp.name} [探针] 洞口 17 m 遮蔽与曝光/雨量/音频增益连续过渡`,
        curve[0].exposure === 1 && curve.at(-1).exposure === 1 && curve.some(x => x.shelter > .99 && x.exposure > 1.13) &&
        maxExpStep < .04 && maxRainStep < .08 &&
        audio.length === 5 && audio[0].echoGain === 0 && audio[2].echoGain > .2 &&
        audio[2].rainGain < audio[0].rainGain && audio[0].captured >= 8 && audio[2].captured >= 8,
        { maxExpStep: +maxExpStep.toFixed(4), maxRainStep: +maxRainStep.toFixed(4), audio, curveHead: curve.slice(0, 6), curveTail: curve.slice(-4) }, '[探针] 遮蔽曲线+真实 synth.update');
    } finally { await ctx.close(); }
  }
}

// D2-6：基线 76d381e 与当前源码同条件性能对比。
function median(arr) { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
async function verifyD2Performance(browser) {
  const baseSha = crypto.createHash('sha256').update(fs.readFileSync(BASELINE_HTML)).digest('hex');
  add('基线源码为 76d381e 提交中的 overdrive.html', baseSha === BASELINE_SHA, { baselineSha: baseSha, expected: BASELINE_SHA }, 'git show 只读比对');
  const perf = { method: {
    browser: '桌面 Chrome 159 (Playwright channel=chrome, SwiftShader WebGL2)',
    network: '离线 game.invalid + 模拟 SDK + 合成存档',
    controls: '替换 rAF 主循环，以固定 1/60 物理步 + 固定按键序列驱动；reducedMotion=reduce；scale3D=1；海湾 clear 天气；同设备/视口/起始位置/输入',
    frameSampling: '每轮 60 帧预热后采样 300 帧（起跑段）与 240 帧（隧道段 d=1120, v=72），对每帧 render()+telemetry() 墙钟耗时取中位数与 P95',
    switchSampling: '连续 loadCourse(1/0) 12 次与 24 次，取耗时中位数/P95；WebGL2 原型 create/delete 计数记录活动对象数',
    caveat: 'SwiftShader CPU 光栅化，不代表真实 GPU；动态画质自适应关闭以保证可比性；每视口基线与当前交替重复 3 轮取中位数',
  }, viewports: {} };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    console.log(`[D2 性能对比 ${vp.name}]`);
    const trials = { baseline: [], current: [] };
    for (let t = 0; t < 7; t++) {
      for (const kind of t % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline']) {
        const { ctx, page, errs } = await makePage(browser, vp, false, { baseline: kind === 'baseline', glCounter: true });
        try {
          const setup = await ev(page, 'perfSetup', 0, 0, 'clear', 0);
          await ev(page, 'perfFrame', 60, 'start');
          const startF = await ev(page, 'perfFrame', 300, 'start');
          const g0 = await ev(page, 'glStats');
          const sw12 = await ev(page, 'perfSwitch', 12);
          const g1 = await ev(page, 'glStats');
          const sw24 = await ev(page, 'perfSwitch', 24);
          const g2 = await ev(page, 'glStats');
          await ev(page, 'perfSetup', 1120, 72, 'clear', 0);
          await ev(page, 'perfFrame', 30, 'tunnel');
          const tunF = await ev(page, 'perfFrame', 240, 'tunnel');
          const glShader = await ev(page, 'shaderStatus');
          trials[kind].push({ setup, startF, tunF, sw12, sw24, g0, g1, g2, glShader, errs });
        } finally { await ctx.close(); }
      }
    }
    const summary = {};
    for (const kind of ['baseline', 'current']) {
      const arr = trials[kind];
      summary[kind] = {
        barriers: arr[0].setup.barriers,
        startMedian: median(arr.map(x => x.startF.median)), startP95: median(arr.map(x => x.startF.p95)),
        tunnelMedian: median(arr.map(x => x.tunF.median)), tunnelP95: median(arr.map(x => x.tunF.p95)),
        switch12Median: median(arr.map(x => x.sw12.median)), switch12P95: median(arr.map(x => x.sw12.p95)),
        switch24Median: median(arr.map(x => x.sw24.median)),
        gl0: arr[0].g0, gl12: arr[0].g1, gl24: arr[0].g2, glShader: arr[0].glShader,
        trials: arr.map(x => ({ start: x.startF, tunnel: x.tunF, sw12: x.sw12, sw24: x.sw24 })),
      };
    }
    perf.viewports[vp.name] = summary;
    const b = summary.baseline, c = summary.current;
    add(`${vp.name} 帧时间中位数/P95 与基线相当（隧道无性能明显退化）`,
      c.startMedian <= b.startMedian + .35 && c.tunnelMedian <= b.tunnelMedian + .35 &&
      c.startP95 <= b.startP95 + 1.2 && c.tunnelP95 <= b.tunnelP95 + 1.2,
      { baseline: { start: [b.startMedian, b.startP95], tunnel: [b.tunnelMedian, b.tunnelP95] },
        current: { start: [c.startMedian, c.startP95], tunnel: [c.tunnelMedian, c.tunnelP95] } }, '同条件 3 轮交替采样');
    add(`${vp.name} 切图耗时与基线相当`,
      c.switch12Median <= b.switch12Median * 1.35 + 8 && c.switch24Median <= b.switch24Median * 1.35 + 8,
      { baseline: [b.switch12Median, b.switch24Median], current: [c.switch12Median, c.switch24Median] }, '12/24 次切图');
    const d2Stable = ['buffer', 'vertexArray', 'texture', 'framebuffer', 'program', 'shader'].every(k =>
      c.gl0[k] === c.gl12[k] && c.gl12[k] === c.gl24[k]);
    const d2Persistent = c.gl0.buffer === b.gl0.buffer + 1 && c.gl0.vertexArray === b.gl0.vertexArray + 1 &&
      c.gl0.texture === b.gl0.texture && c.gl0.framebuffer === b.gl0.framebuffer &&
      c.gl0.program === b.gl0.program && c.gl0.shader === b.gl0.shader;
    const d2Paired = (c.gl24.created - c.gl0.created) === (c.gl24.deleted - c.gl0.deleted);
    add(`${vp.name} 反复切图后 WebGL 活动资源稳定无泄漏（相对基线仅常驻 +1 事件网格）且着色器正常`,
      d2Stable && d2Persistent && d2Paired &&
      c.glShader.linkFailures === 0 && c.glShader.linked === c.glShader.programs,
      { baseline: [b.gl0, b.gl12, b.gl24], current: [c.gl0, c.gl12, c.gl24], shaders: c.glShader,
        note: '固定夜港/海湾的常驻事件网格为 +1 buffer/+1 VAO；12/24 次切图活动对象零增长、create/delete 等量配对' }, 'WebGL2 create/delete 计数');
    add(`${vp.name} 隧道仅增加固定海湾护栏网格 189 顶点`,
      c.barriers - b.barriers === 189 && b.barriers === 79800,
      { baseline: b.barriers, current: c.barriers, delta: c.barriers - b.barriers }, 'rails.count');
  }
  fs.writeFileSync(path.join(OUT, 'performance.json'), JSON.stringify(perf, null, 2));
  return perf;
}

// 真实单圈键盘驾驶到终点，返回结算后的 state 与真实 trace。
async function driveTrialLap(page, { shotDir, tag }) {
  let direction = 0, pressed = new Set(), braking = false, nitroOn = false;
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
    for (let i = 0; i < 1800; i++) {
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
      info = await ev(page, 'driveBatch', 3);
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  const s = await st(page);
  if (shotDir) await page.screenshot({ path: path.join(shotDir, `e1-${tag}.png`) });
  return { state: s, trace: await ev(page, 'e1Trace'), best: await ev(page, 'e1Best') };
}

// E1-1 / E1-3：真实单圈入口首圈、新纪录、非新纪录与面板布局。
async function verifyE1Real(browser, opts) {
  const shotDir = opts.shots ? path.join(OUT, 'e1-settlement') : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const log = [];
  const cases = [
    { name: '首圈', seed: null },
    { name: '非新纪录', seed: 'fast' },
    { name: '新纪录', seed: 'slow' },
  ];
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      for (const c of cases) {
        const tag = `${vp.name}-${loggedIn ? 'login' : 'guest'}-${c.name}`;
        console.log(`[E1 真实单圈 ${tag}]`);
        const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
        try {
          const start = await st(page);
          if (c.seed) {
            const key = await ev(page, 'e1Key', 2);
            const base = c.seed === 'fast'
              ? Array.from({ length: 677 }, (_, i) => [i * 30, 0, 0, 0])
              : Array.from({ length: 677 }, (_, i) => [i * 60, 0, 0, 0]);
            await ev(page, 'e1Write', key, { time: base.at(-1)[0] / 1000, samples: base });
          }
          await clickReal(page, cdp, vp, '#trial');
          const started = await st(page);
          await ev(page, 'countdown');
          const res = await driveTrialLap(page, { shotDir, tag });
          const s = res.state;
          const key = await ev(page, 'e1Key', 2);
          const saved = await ev(page, 'e1Read', key);
          const statLayout = await ev(page, 'layout', '#stats');
          const btnAgain = await ev(page, 'layout', '#again');
          const btnExit = await ev(page, 'layout', '#exit');
          const layoutOk = statLayout.found && statLayout.visible && btnAgain.reachable && btnExit.reachable &&
            s.stats.length === 6 && s.stats[0].includes('本圈用时') && s.stats[1].includes('计时最佳') &&
            s.stats.slice(3).some(x => x.includes('第 1 段')) && s.stats.slice(3).some(x => x.includes('第 2 段')) && s.stats.slice(3).some(x => x.includes('第 3 段'));
          add(`${tag} 真实单圈入口与结算三段统计/按钮可达`,
            started.trial && started.activeTrialRule === 2 && started.LAPS === 1 && started.cars === 1 &&
            s.phase === 'finish' && s.finishCalls === 1 && s.rewardCalls.timeTrialResult === 1 && layoutOk &&
            !(await ev(page, 'rpc')).some(x => CLOUD_OVERWRITE.includes(x.name)) && blocked.length === 0 && errs.length === 0,
            { rule: started.activeTrialRule, phase: s.phase, finishCalls: s.finishCalls, result: s.result, stats: s.stats, recap: s.recap,
              layout: { stats: statLayout.visible, again: btnAgain.reachable, exit: btnExit.reachable }, blocked, errs }, '真实按钮+键盘连续驾驶');
          const oldTime = c.seed === 'fast' ? 20.28 : c.seed === 'slow' ? 40.38 : null;
          const expectedLoss = oldTime ? await ev(page, 'e1Loss', res.trace, c.seed === 'fast' ? Array.from({ length: 677 }, (_, i) => [i * 30, 0, 0, 0]) : Array.from({ length: 677 }, (_, i) => [i * 60, 0, 0, 0]), 3) : null;
          if (c.name === '首圈') {
            add(`${tag} 首圈不显示失时区间且保存影子`,
              s.result.includes('首圈完成') && s.recap.length === 0 && !!saved && saved.samples.length === res.trace.length && !/碰撞|刹车|原因/.test(s.stats.join(' ')),
              { result: s.result, recap: s.recap, saved: !!saved, traceLen: res.trace.length, savedLen: saved?.samples.length }, '真实连续驾驶');
          } else if (c.name === '新纪录') {
            add(`${tag} 新纪录只显示纪录庆祝且不显示失时区间`,
              s.result.includes('新纪录') && s.recap.length === 0 && !!saved && Math.abs(saved.time - s.hero.finish) < 0.01 && !/碰撞|刹车|原因/.test(s.stats.join(' ')),
              { result: s.result, recap: s.recap, time: s.hero.finish, saved: saved?.time }, '真实连续驾驶+注入较慢参照影子');
          } else {
            const wantText = expectedLoss ? `本圈失时最多：${expectedLoss.start}–${expectedLoss.end} m · 比最佳慢 ${(expectedLoss.lossMs / 1000).toFixed(3)} 秒` : null;
            add(`${tag} 非新纪录最多显示一段 120 m 失时且数值与真实轨迹计算一致`,
              s.result.includes('比最佳慢') && s.recap.length <= 1 && (wantText ? (s.recap.length === 1 && s.recap[0] === wantText) : s.recap.length === 0) &&
              !/碰撞|刹车|原因/.test(s.recap.join(' ')) && saved.time === 20.28,
              { result: s.result, recap: s.recap, expected: wantText, expectedLoss, resultTime: s.hero.finish, bestKept: saved.time }, '真实连续驾驶+注入较快参照影子');
          }
          log.push({ tag, result: s.result, recap: s.recap, time: s.hero.finish, traceLen: res.trace.length });
        } finally { await ctx.close(); }
      }
    }
  }
  return log;
}

// E1-2 / E1-4 / E1-5：探针合成轨迹 + 真实结算函数 + v1/v2/天气/赛道/每日隔离。
async function verifyE1Probe(browser) {
  for (const vp of VIEWPORTS) {
    console.log(`[E1 轨迹与隔离探针 ${vp.name}]`);
    const { ctx, page, errs, blocked } = await makePage(browser, vp, false);
    try {
      const trace = (n, fn) => Array.from({ length: n }, (_, i) => [fn(i), 0, 0, 0]);
      const old = trace(677, i => i * 100);
      const slowMiddle = trace(677, i => i * 100 + Math.min(Math.max(i - 60, 0), 40) * 10);
      const loss = await ev(page, 'e1Loss', slowMiddle, old, 3);
      add(`${vp.name} [探针] 120 m 等距离窗口算法与累计终点差分离`,
        loss && loss.start === 180 && loss.end === 300 && loss.lossMs === 400,
        { loss, finishDiffMs: 400 }, '[探针] trialLossWindow');
      const tie = trace(677, i => i * 101);
      const tieLoss = await ev(page, 'e1Loss', tie, old, 3);
      add(`${vp.name} [探针] 同值取最早区间、无正失时不虚构结论`,
        tieLoss && tieLoss.start === 0 && tieLoss.lossMs === 40 &&
        (await ev(page, 'e1Loss', trace(677, i => i * 90), old, 3)) === null &&
        (await ev(page, 'e1Loss', old, old, 3)) === null &&
        (await ev(page, 'e1Loss', old, null, 3)) === null &&
        (await ev(page, 'e1Loss', trace(10, i => i * 100), trace(10, i => i * 100), 3)) === null,
        { tieLoss }, '[探针] trialLossWindow');
      const broken = slowMiddle.map(x => x.slice()); broken[100][0] = NaN;
      const shuffled = old.slice().reverse();
      add(`${vp.name} [探针] 异常时间、非单调与长度不匹配影子不产生结论`,
        (await ev(page, 'e1Loss', broken, old, 3)) === null &&
        (await ev(page, 'e1Loss', shuffled, old, 3)) === null &&
        (await ev(page, 'e1Loss', slowMiddle, old.slice(1), 3)) === null,
        { brokenAt: 100 }, '[探针] trialLossWindow');
      const beforeOld = JSON.stringify(old), beforeNow = JSON.stringify(slowMiddle);
      const synth = await ev(page, 'e1RunSynthetic', { best: { time: 67.6, samples: old }, now: slowMiddle, rule: 2 });
      add(`${vp.name} [探针] 真实结算函数只生成一段明确失时提示且不推断原因、不修改轨迹`,
        synth.after.recap.length === 1 && synth.after.recap[0].includes('180–300 m') && synth.after.recap[0].includes('0.400 秒') &&
        !/碰撞|刹车|原因/.test(synth.after.recap[0]) && synth.after.stats.length === 6 &&
        JSON.stringify(old) === beforeOld && JSON.stringify(slowMiddle) === beforeNow,
        { recap: synth.after.recap, stats: synth.after.stats }, '[探针] timeTrialResult');
      const daily = await ev(page, 'e1RunSynthetic', { best: { time: 67.6, samples: old }, now: slowMiddle, rule: 1, daily: true, mapCode: 'R1-TEST' });
      add(`${vp.name} [探针] 每日挑战回调仍使用既有格式并触发同一失时提示`,
        daily.dailySent && daily.dailySent.mapCode === 'R1-TEST' && Math.abs(daily.dailySent.timeMs - 68000) < 1 &&
        daily.after.recap.length === 1 && daily.after.recap[0].includes('0.400 秒'),
        { dailySent: daily.dailySent, recap: daily.after.recap }, '[探针] timeTrialResult');
      const brokenSettle = await ev(page, 'e1RunSynthetic', { best: { time: 67.6, samples: old }, now: broken, rule: 2 });
      add(`${vp.name} [探针] 结算遇异常轨迹不虚构失时区间`,
        brokenSettle.after.recap.length === 0, { recap: brokenSettle.after.recap }, '[探针] timeTrialResult');
      const keys = await ev(page, 'e1Keys');
      add(`${vp.name} v1/v2、赛道与天气影子键隔离且旧格式兼容`,
        keys.v2 === 'nightshift-trial-v2-port' && keys.v1 === 'nightshift-trial-v1-port' &&
        keys.v2rain === 'nightshift-trial-v2-port-weather-rain' && keys.v1rain === 'nightshift-trial-v1-port-weather-rain' &&
        keys.ice === 'nightshift-trial-v2-ice' && errs.length === 0 && blocked.length === 0,
        { keys, errs, blocked }, '只读函数+模拟SDK');
    } finally { await ctx.close(); }
  }
}

// 统一回归：D1 灯塔、C 章节、A5/B1–B3、每日挑战、R1 与存档隔离。
async function verifyRegression(browser) {
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
      console.log(`[D2/E1 回归 ${tag}]`);
      const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
      try {
        const pre = await st(page), preSnap = await ev(page, 'snapshot');
        const compat = await ev(page, 'compat');
        add(`${tag} 旧成绩/生涯/杯赛/每日 v1 与 A5 影子键兼容`,
          compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 40 && compat.cup === true &&
          compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
          compat.homeRule === 2 && compat.dailyRule === 1 && compat.chapterKey === 'nightshift-chapters-v1' &&
          compat.sampleStep === 3 && JSON.stringify(compat.shelterBay) === '[[0.56,0.64]]',
          compat, '只读函数评估+合成存档');
        const rnd = await ev(page, 'randomRouteNoTunnel');
        add(`${tag} 随机 R1 路线不包含固定海湾隧道或灯塔（保留 R1 自身隧道）`,
          /^R1-/.test(rnd.code) && !rnd.lantern && !rnd.red && !rnd.kelp && rnd.exposure === 1 && rnd.vertices > 0,
          rnd, '真实 selectRoute + 网格扫描');
        // 海湾普通比赛 + D1 灯塔
        await clickReal(page, cdp, vp, '#next');
        await clickReal(page, cdp, vp, '#start');
        const bay = await st(page);
        await ev(page, 'countdown');
        add(`${tag} 海湾普通比赛入口、护栏网格与 D1 灯塔兼容`,
          bay.courseId === 'bay' && bay.L === 1998 && bay.railsVertices === 79989 && !bay.trial && !bay.cup && !bay.daily && !bay.chapterRun &&
          bay.bends.some(b => b.start < 1998 * .89 && b.end > 1998 * .89),
          { course: bay.courseId, L: bay.L, rails: bay.railsVertices, lastBend: bay.bends[bay.bends.length - 2] }, '真实按钮+探针');
        await ev(page, 'home');
        // C 六关（重点海湾三关与顺序解锁）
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
            { id: s.chapterRun?.id, course: s.courseId, climate: s.climate, difficulty: s.difficulty, cars: s.cars, checkpoint: s.checkpoint?.remaining, pursuitGap: s.carD[1] }, '真实章节按钮');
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
        const modes = await ev(page, 'modeProbes');
        add(`${tag} B1/B3 赛制与自由海湾禁入规则保持不变`,
          modes.b1.elimination && modes.b1.LAPS === 5 && modes.b1.cars === 6 &&
          modes.b3pursuit.pursuit && modes.b3pursuit.cars === 2 && modes.b3pursuit.gap === 80 &&
          modes.b3checkpoint.checkpoint && modes.b3checkpoint.checkpoint.remaining === 9 &&
          modes.b3checkpoint.checkpoint.points === 3 && modes.bayFree.pursuit === 'blocked' && modes.bayFree.checkpoint === 'blocked',
          modes, '规则探针');
        await ev(page, 'home');
        await clickReal(page, cdp, vp, '#moreModes');
        const modesText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
        add(`${tag} B2 雾岭下行与 B3 赛制面板入口可见`,
          modesText.includes('雾岭下行') && modesText.includes('追击赛') && modesText.includes('检查点续时') &&
          (await ev(page, 'layout', '#descentStart')).reachable && (await ev(page, 'layout', '#pursuitStart')).reachable &&
          (await ev(page, 'layout', '#checkpointStart')).reachable,
          { descent: (await ev(page, 'layout', '#descentStart')).text }, '真实面板');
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
          (await ev(page, 'snapshot')).split('\n').filter(l => !l.startsWith('nightshift-chapters-v1=')).join('\n') === preSnap &&
          !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
          blocked.length === 0 && errs.length === 0,
          { rpc: (await ev(page, 'rpc')).map(c => c.name), blocked, errs, keys }, '合成快照+模拟SDK');
      } finally { await ctx.close(); }
    }
  }
}

function verifyLocalSuites() {
  const suites = [
    'd2-bay-tunnel', 'e1-trial-recap',
    'd1-bay-lighthouse', 'd1-r1-baseline', 'd1-r1-mesh-baseline',
    'c-chapter-progress', 'c-chapter-storage', 'c-chapter-objectives', 'c-chapter-engine', 'c-chapter-flow', 'c-chapter-continuous',
    'a5-trial-entry', 'a5-trial-result', 'a5-rule-isolation', 'a5-cloud-rule-isolation',
    'elimination-core', 'elimination-engine', 'elimination-compat', 'elimination-entry',
    'b2-entry', 'b2-open-track', 'b2-drift', 'b2-mesh', 'b2-landmark-geometry', 'b2-season-compat',
    'b3-pursuit-core', 'b3-pursuit-engine', 'b3-pursuit-entry', 'b3-checkpoint-core', 'b3-checkpoint-engine', 'b3-checkpoint-entry',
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
    let d2DriveLog = null, d2Perf = null, e1DriveLog = null, local = null;
    if (part === 'all' || part === 'd2-drive') d2DriveLog = await verifyD2Driving(browser, { shots });
    if (part === 'all' || part === 'd2-probe') await verifyD2Probe(browser);
    if (part === 'all' || part === 'd2-perf') d2Perf = await verifyD2Performance(browser);
    if (part === 'all' || part === 'e1-real') e1DriveLog = await verifyE1Real(browser, { shots });
    if (part === 'all' || part === 'e1-probe') await verifyE1Probe(browser);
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
      results, d2DriveLog, d2Perf, e1DriveLog, local,
    };
    const name = part === 'all' ? 'd2-e1-browser-report.json' : `d2-e1-${part}-report.json`;
    fs.writeFileSync(path.join(OUT, name), JSON.stringify(report, null, 2));
    console.log(`汇总 [${part}]：${pass}/${results.length} 通过，${fail} 失败`);
    for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
    if (fail) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
