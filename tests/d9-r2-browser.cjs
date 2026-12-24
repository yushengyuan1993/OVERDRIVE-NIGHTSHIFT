// R2 随机赛道首批：桌面 Chrome + Playwright 完整浏览器验收。
// 离线 game.invalid + 模拟 SDK + 合成存档/账号 10007；真实入口驾驶与 [探针] 注入检查严格区分。
// 基线 fd58bbe 与当前源码同条件性能对比；不构建、不提交、不推送、不部署，不描述为实体手机实测。
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = '/tmp/d9-r2-baseline-overdrive.html';
const BASELINE_SHA = execFileSync('git', ['show', 'fd58bbe:overdrive.html'], { encoding: 'utf8' });
fs.writeFileSync(BASELINE_HTML, BASELINE_SHA);
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d9-r2');
const SHOTS = path.join(OUT, 'shots');
const EXPECT_BASE_SHA = crypto.createHash('sha256').update(BASELINE_SHA).digest('hex');
const SYNTH = { token: 'SYNTH-D9R2-10007', no: 10007, user: 'r2_scene_verify' };
const VIEWPORTS = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];
const CLOUD_OVERWRITE = ['save_upload', 'save_download', 'recovery_reset', 'account_set_password'];
const ANCHOR = 'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
const CLOUD_ANCHOR = "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));";
const CLOUD_PROBE = "window.__cloudProbe={collectSave,applySave,writeBackup,completeBackup,undoSave,getBackup,LS_BACKUP};\n";

const PROBE = `
window.__rpcCalls=window.__rpcCalls||[];
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){
  const p=typeof parseRouteCode==='function'?parseRouteCode(course.code):null;
  const ys=track.map(s=>s.p[1]);
  return {
   phase,courseId:course.id,courseIndex:courses.findIndex(c=>c.id===course.id),courseName:course.name,
   code:course.code||null,style:course.style||null,seed:course.seed??null,tries:course.tries??null,
   parsed:p,theme:course.theme,deck:course.deck,L,activeLAPS:LAPS,configuredLAPS:raceLaps(),short:course.short,
   sharpBends:bends.filter(b=>b.sharp).length,bendCount:bends.length,
   heightRange:+(Math.max(...ys)-Math.min(...ys)).toFixed(2),
   hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2),finish:+hero.finish.toFixed(2)},
   elapsed:+elapsed.toFixed(3),rank,cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
   difficulty,climate:selections.get(course.id),weather:weather.mode,trial:!!trial,activeTrialRule,
   daily:!!dailyRun,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,
   chapterRun:chapterRun?{id:chapterRun.id}:null,
   elimination:!!elimination,pursuit:!!pursuit,checkpoint:!!checkpointRun,
   drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
   railsVertices:rails.count,roadVertices:road.count,
   bookStars:typeof stars!=='undefined'?[...stars]:null,
   bookRecent:typeof recent!=='undefined'?[...recent]:null,
   bookRaw:localStorage.getItem(bookKey),trialWeather:$('trialWeather').textContent,
   msg,notice:$('notice').textContent,routeNote:$('routeNote').textContent,
   codeText:$('bookCode').textContent,bookName:$('bookName').textContent,
   bookLength:$('bookLength').textContent,bookSurface:$('bookSurface').textContent,
   stage:$('stage').textContent,mapLabel:$('mapLabel').textContent,
   previewPath:$('route').getAttribute('d'),bookPath:$('bookPath').getAttribute('d'),
   dailyPreviewHidden:$('dailyPreview').hidden,dailyRoutePath:$('dailyRoute').getAttribute('d'),
   dailyMeta:$('dailyMeta').textContent,dailyStatus:$('dailyStatus').textContent,
   loggedIn:!document.getElementById('accountLoggedIn').hidden,
   profile:JSON.parse(localStorage.getItem('nightshift-account-profile')||'null'),
   glError:gl.getError(),
  };
 },
 layout(sel){
  const el=document.querySelector(sel);if(!el)return {found:false};
  const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
  el.scrollIntoView({block:'nearest',inline:'nearest'});
  const r2=el.getBoundingClientRect(),cx=r2.left+r2.width/2,cy=r2.top+r2.height/2,hit=document.elementFromPoint(cx,cy);
  return {found:true,text:el.textContent.trim().slice(0,300),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
   rect:{x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)},
   inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
   reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit===el||el.contains(hit)),
   hidden:el.hidden,disabled:el.disabled===true,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight};
 },
 hud(){window.__captureText=[];let out=[];try{camera();telemetry()}finally{out=window.__captureText;window.__captureText=null}return out},
 renderNow(){camera();render();telemetry();return gl.getError()},
 countdown(){let g=0;while(phase==='count'&&g++<600)update(1/60);return phase},
 driveBatch(n=3){for(let i=0;i<n;i++)update(1/60);const s=this.state();
  return {phase:s.phase,d:s.hero.d,x:s.hero.x,v:s.hero.v,k:this.steerHint().k,L:s.L,elapsed:s.elapsed,impacts:s.drive.impacts,
   carsRaw:cars.map(c=>[c.id,c.d,c.x]),glError:s.glError}},
 steerHint(){
  const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k,kFar=ahead(hero.d+90).k;
  let dir=Math.abs(kNow)>.0045?Math.sign(kNow):Math.abs(k)>.0028?Math.sign(k):hero.x>1.6?-1:hero.x<-1.6?1:0;
  return {dir,d:hero.d,x:hero.x,v:hero.v,k,kNow,kFar,phase,elapsed};
 },
 setView(v){view=v;dirty=true;return view},
 setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});dirty=true;return reduced.matches},
 home(){home()},
 background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
 foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return document.hidden},
 rpc(){return JSON.parse(JSON.stringify(window.__rpcCalls))},
 glStats(){return JSON.parse(JSON.stringify(window.__glStats))},
 shaderStatus(){return {...JSON.parse(JSON.stringify(window.__glShaderStats||{})),
  fixedRiftUniform:!!gl.getUniformLocation(city.p,'fixedRift'),
  cityLinked:gl.getProgramParameter(city.p,gl.LINK_STATUS)}},
 hashArr(a){let h=2166136261>>>0;for(let i=0;i<a.length;i++){const v=Math.round(a[i]*1e4)|0;h^=v;h=Math.imul(h,16777619)>>>0}return h.toString(16).padStart(8,'0')+':'+a.length},
 // 生成指定地图码并读取路线/网格/起终点几何；只作只读重建，不改变赛况。
 routeMeasure(code){
  const gen=generateRouteByCode(code),uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,a,u){uploads.push(Array.from(a));return orig.call(this,t,a,u)};
  try{
   loadCourse(0,gen);resetRace();phase='race';hero.d=20;hero.v=60;update(1/60);camera();render();telemetry();
   const uploaded=uploads.splice(0,uploads.length);
   cursor=0;makeRoad();const rd=uploads.pop();
   cursor=0;barriers();const rl=uploads.pop();
   cursor=0;scenicDetails();upload(true);const dt=uploads.pop();
   cursor=0;landmarks();upload(true);const lm=uploads.pop();
   cursor=0;landscape();const ls=uploads.pop();
   const arrays=[rd,rl,dt,lm,ls],hashes=arrays.map(a=>this.hashArr(a));
   const ys=track.map(s=>s.p[1]);
   let nan=0;for(const a of arrays)for(let i=0;i<a.length;i++)if(!Number.isFinite(a[i]))nan++;
   const start=track[0],finish=track[track.length-1];
   const closure=Math.hypot(start.p[0]-finish.p[0],start.p[2]-finish.p[2]);
   const startAlign=Math.max(Math.abs(start.f[0]),Math.abs(start.f[1]),Math.abs(start.f[2]-1));
   let roadXMax=0;
   for(let i=0;i<rd.length;i+=13){
    if(Math.abs(rd[i+10])<9.9)continue;
    const p=rd.slice(i,i+3),a=at(rd[i+11]);
    roadXMax=Math.max(roadXMax,Math.abs((p[0]-a.p[0])*a.r[0]+(p[2]-a.p[2])*a.r[2]));
   }
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   let onScreenRoad=0,onScreenRail=0;
   for(const [a,key] of [[rd,'road'],[rl,'rail']])for(let i=0;i<a.length;i+=13*3){
    const q=proj(a.slice(i,i+3));if(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H){if(key==='road')onScreenRoad++;else onScreenRail++}
   }
   const px=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
   gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,px);
   let lum=0,colored=0;for(let i=0;i<px.length;i+=64){const r=px[i],g=px[i+1],b=px[i+2];lum+=(r+g+b)/3;if(r+g+b>90)colored++}
   return {code:gen.code,style:gen.style,seed:gen.seed,tries:gen.tries,theme:gen.theme,name:gen.name,
    L,bends:bends.length,sharp:bends.filter(b=>b.sharp).length,heightRange:+(Math.max(...ys)-Math.min(...ys)).toFixed(2),
    knots:gen.knots.length,road:road.count,rails:rails.count,hashes,nan,closure:+closure.toFixed(3),
    startAlign:+startAlign.toFixed(3),startP:start.p.map(v=>+v.toFixed(1)),finishP:finish.p.map(v=>+v.toFixed(1)),
    onScreenRoad,onScreenRail,meanLum:+(lum/(px.length/64)).toFixed(1),coloredRatio:+(colored/(px.length/64)).toFixed(3),
    glError:gl.getError(),outlineLen:(gen.outline||[]).length,pads:gen.pads.length,tunnels:gen.tunnels.length,
    roadXMax:+roadXMax.toFixed(2),clearRoute:clearRoute(gen.points,gen.turns),safeFallback:gen.tries<=33};
  }finally{gl.bufferData=orig;cursor=0;loadCourse(0);resetRace()}
 },
 styleSample(style,count){
  const out=[];
  for(let i=1;i<=count;i++){
   const seed=(i*0x1f3a92d5)>>>0,code='R2-'+style+'-'+seed.toString(36).toUpperCase().padStart(7,'0');
   const g=generateCourseV2(seed,style),ys=g.points.map(p=>p.p[1]);
   out.push({code,tries:g.tries,sharp:g.turns.filter(t=>t.sharp).length,bends:g.turns.length,
    height:+(Math.max(...ys)-Math.min(...ys)).toFixed(1),theme:g.theme,length:g.points.length});
  }
  return out;
 },
 r1Fingerprint(index){
  loadCourse(index);resetRace();camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,a,u){uploads.push(Array.from(a));return orig.call(this,t,a,u)};
  try{
   cursor=0;makeRoad();const rd=uploads.pop();
   cursor=0;barriers();const rl=uploads.pop();
   cursor=0;scenicDetails();upload(true);const dt=uploads.pop();
   cursor=0;landmarks();upload(true);const lm=uploads.pop();
   cursor=0;landscape();const ls=uploads.pop();
   return {id:course.id,L,bends:bends.map(b=>[b.start,b.end,b.dir]),
    hashes:[rd,rl,dt,lm,ls].map(a=>this.hashArr(a)),counts:[rd,rl,dt,lm,ls].map(a=>a.length/13)};
  }finally{gl.bufferData=orig;cursor=0;loadCourse(0);resetRace()}
 },
 assignments(){return {validCode:typeof validCode==='function'?[validCode('R1-0000001'),validCode('R2-H-0000002'),validCode('R2-T-0000003'),validCode('R2-M-0000004'),validCode('R2-X-0000004'),validCode('R1-ZZZZZZZ')]:null,
  isDailyRouteCode:typeof isDailyRouteCode==='function'?[isDailyRouteCode('R1-0000001'),isDailyRouteCode('R2-H-0000002')]:null,
  parse:typeof parseRouteCode==='function'?[parseRouteCode('R1-0000001'),parseRouteCode('R2-H-0000002'),parseRouteCode('R2-T-000003F'),parseRouteCode('R2-M-0000001')]:null}},
 dailyProbe(){
  const r1='R1-0000001',r2='R2-H-0000002',out={};
  try{window.OD.previewChallenge(r2,'clear');out.previewR2='allowed'}catch(e){out.previewR2='rejected:'+e.message}
  out.startR2=window.OD.startChallenge(r2,'clear',1,()=>{});
  const before=previewRoute?.code||null;
  try{window.OD.previewChallenge(r1,'clear');out.previewR1='allowed';out.previewCode=previewRoute?.code;out.previewPath=$('dailyRoute').getAttribute('d');out.previewVisible=!$('dailyPreview').hidden}
  catch(e){out.previewR1='rejected:'+e.message}
  out.startR1=window.OD.startChallenge(r1,'clear',1,()=>{});
  out.startedCourse=course.code;out.previewUnchanged=(previewRoute?.code===before);
  out.shareLink=typeof shareLinkFor==='function'?shareLinkFor({id:1,version:1},'clear'):null;
  out.shareText=typeof shareTextFor==='function'?shareTextFor({id:1,version:1},'https://game.invalid/?sharecode=QRQW5M6N5G',null):null;
  home();return out;
 },
 rememberOne(code){return rememberRoute(code)},
 bookProbe(){
  return {stars:[...stars],recent:[...recent],raw:localStorage.getItem(bookKey),
   labels:[...document.querySelectorAll('#savedRoutes button,#recentRoutes button')].map(b=>({text:b.textContent,current:b.getAttribute('aria-current')}))};
 },
 cleanupProbe(){
  // 合成混合地图册，触发真实 rememberRoute 的定向清理，检查旧 R1/R2 成绩键与收藏边界。
  const mixed=['R1-0000001','R2-H-0000002','R2-T-0000003','R2-M-0000004','R2-H-0000005','R2-T-0000006','R2-M-0000007','R2-H-0000008','R2-T-0000009','R2-M-000000A'];
  stars.splice(0,stars.length,'R1-0000001','R2-H-0000002');
  recent.splice(0,recent.length,...mixed);
  const keys=['nightshift-record-v1-random-R2-T-0000009','nightshift-trial-v1-random-R2-M-000000A',
   'nightshift-record-v1-random-R2-H-0000002','nightshift-record-v1-weather-auto-standard-6'];
  for(const k of keys)localStorage.setItem(k,'synth-cleanup');
  rememberRoute('R2-M-000000B');
  const out={stars:[...stars],recent:[...recent],raw:localStorage.getItem(bookKey),
   keys:Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))};
  for(const k of keys)if(k!=='nightshift-record-v1-weather-auto-standard-6')localStorage.removeItem(k);
  return out;
 },
 cloudProbe(){
  const api=window.__cloudProbe,snap=api.collectSave();
  return {snapshot:snap,backup:api.getBackup(),
   applied:localStorage.getItem(bookKey),failed:snap.failed};
 },
 perfSetup(courseIndex,startD,startV,climate,viewVal){loadCourse(courseIndex);selections.set(course.id,climate||'clear');resetRace();phase='race';controls();
  scale3D=1;resize();hero.d=startD;hero.x=0;hero.v=startV;elapsed=0;view=viewVal||0;dirty=true;
  return {L,barriers:rails.count,road:road.count,scale3D,W,H,course:course.id,code:course.code||null}},
 perfFrame(n){const times=[];
  for(let i=0;i<n;i++){
   keys.clear();
   if(hero.x>1.2)keys.add('left');else if(hero.x<-1.2)keys.add('right');
   hero.v=Math.min(hero.v+0.35,72);
   update(1/60);
   const t0=performance.now();render();telemetry();times.push(performance.now()-t0);
  }
  const s=times.slice().sort((a,b)=>a-b);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),
   mean:+(times.reduce((a,b)=>a+b,0)/times.length).toFixed(3),d:+hero.d.toFixed(1)}},
 perfSwitch(n){const a=[];for(let i=0;i<n;i++){const t0=performance.now();loadCourse(i%2?5:0);a.push(performance.now()-t0)}
  const s=a.slice().sort((x,y)=>x-y);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3)}},
 perfSwitchR2(n){const codes=['R2-H-000003F','R2-T-0000007','R2-M-000000B'],a=[];
  // 首次 R2 渲染会按需缓存车辆 LOD 网格（bodies[model][lod] ??= makeRacer），先预热一次再计时。
  loadCourse(0,generateRouteByCode(codes[0]));resetRace();render();
  const glBefore=JSON.parse(JSON.stringify(window.__glStats));
  for(let i=0;i<n;i++){const t0=performance.now();loadCourse(0,generateRouteByCode(codes[i%3]));resetRace();render();a.push(performance.now()-t0)}
  const s=a.slice().sort((x,y)=>x-y);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),glBefore,
   glAfter:JSON.parse(JSON.stringify(window.__glStats))}},
 modeProbes(){
  const out={};loadCourse(0);resetRace(false,TRIAL_RULE_V1,'elimination');
  out.b1={elimination:!!elimination,LAPS,cars:cars.length};
  loadCourse(0);resetRace(false,TRIAL_RULE_V1,'pursuit');
  out.pursuit={pursuit:!!pursuit,cars:cars.length,gap:+(cars[1].d-cars[0].d).toFixed(1)};
  loadCourse(0);resetRace(false,TRIAL_RULE_V1,'checkpoint');
  out.checkpoint={checkpoint:!!checkpointRun,remaining:checkpointRun?.remaining,points:checkpointRun?.points.length};
  loadCourse(1);const bayFree={};for(const m of ['pursuit','checkpoint']){try{resetRace(false,TRIAL_RULE_V1,m);bayFree[m]='allowed'}catch{bayFree[m]='blocked'}}
  out.bayFree=bayFree;loadCourse(0);resetRace();return out;
 },
 seasonIndices(){
  const three=Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i));
  const six=Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i));
  return {three,six,r1:isDailyRouteCode('R2-H-0000002')===false,r2Rejected:!isDailyRouteCode('R2-H-0000002')};
 },
 setChapterRaw(v){localStorage.setItem(chapterProgressKey,v);return localStorage.getItem(chapterProgressKey)},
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
    if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'r2_scene_verify' } };
    if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-24' } };
    if (name === 'claim_entry') return { data: { token: 'local-d9r2-token' } };
    if (name === 'my_rank') return { data: null };
    if (name === 'save_download') return { data: window.__cloudSave ? { status: 'OK', version: 7, updated_at: '2026-12-24T00:00:00.000Z', payload: window.__cloudSave } : { status: 'EMPTY' } };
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
}

const BASE_MAPS = JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000005'] });
function baseSave(loggedIn, maps = BASE_MAPS) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': maps,
    'nightshift-garage-v1': JSON.stringify({ owned: [], equipped: [0, 0, 0] }),
    'nightshift-favorites-v1': JSON.stringify(['port', 'ice']),
    'nightshift-daily-player': 'D9R2-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-d9r2-1', challenge_id: 1, created_at: Date.now() }]),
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
  const source = opts.baseline ? BASELINE_SHA : fs.readFileSync(HTML, 'utf8');
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h },
    reducedMotion: opts.reducedMotion || 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const save = opts.save || baseSave(loggedIn, opts.maps);
  await ctx.addInitScript(({ token, save, cloud }) => {
    window.__synthToken = token;
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
    if (cloud) window.__cloudSave = cloud;
    // 无头 Chrome 自带 navigator.share 会挂起，禁用以走已由 daily-share.cjs 覆盖的复制回退分支。
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  }, { token: SYNTH.token, save, cloud: opts.cloud || null });
  if (opts.glCounter || !opts.baseline) await ctx.addInitScript(glCounter);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = source.replace(ANCHOR, PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace(CLOUD_ANCHOR, CLOUD_PROBE + CLOUD_ANCHOR);
  if (!html.includes('__probeReady') || !html.includes('__cloudProbe')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = route.request().postData() || '';
    if (WRITE_RPC.some(n => u.href.includes(n) || body.includes(n))) { blocked.push({ url: u.href, method: route.request().method() }); return route.abort(); }
    return route.abort();
  });
  await page.goto('https://game.invalid/?sharecode=QRQW5M6N5G', { waitUntil: 'domcontentloaded' });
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
  await page.waitForTimeout(30);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(50);
  return pt;
}
async function clickReal(page, cdp, vp, sel) {
  if (vp.touch) await cdpTap(cdp, page, sel);
  else await page.locator(sel).click();
  await page.waitForTimeout(35);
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

// 真实键盘输入 + 浏览器物理单圈；保留每采样点画面截图与几何/GL 读数。
async function driveLap(page, { code, tag, shotDir, vp, cdp }) {
  // 通过真实地图码表单载入
  await clickReal(page, cdp, vp, '#mapBook');
  await page.locator('#routeInput').fill(code);
  await clickReal(page, cdp, vp, '#importRoute');
  const loaded = await st(page);
  if (loaded.code !== code) throw new Error('地图码载入失败: ' + code + ' -> ' + loaded.code);
  await clickReal(page, cdp, vp, '#trial'); // 单圈计时，1 车，完赛写入最近记录
  await ev(page, 'countdown');
  let direction = 0, pressed = new Set(), braking = false, nitroOn = false;
  const setDir = async dir => {
    if (dir === direction) return;
    const opp = dir > 0 ? 'ArrowLeft' : 'ArrowRight', want = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
    if (dir === 0) { for (const k of [...pressed]) await page.keyboard.up(k); pressed.clear(); }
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
  const thresholds = [0.02, 0.25, 0.5, 0.75, 0.94].map(r => +(loaded.L * r).toFixed(0));
  const fired = new Set(), samples = [];
  let stuck = 0, prevD = 0, maxImpacts = 0;
  try {
    let info = await ev(page, 'driveBatch', 1);
    for (let i = 0; i < 9000; i++) {
      if (info.phase === 'finish') break;
      const sharp = Math.abs(info.k) > .008 || Math.abs(info.kFar) > .008;
      let want = Math.abs(info.kNow) > .0042 ? Math.sign(info.kNow) :
        Math.abs(info.k) > .0026 ? Math.sign(info.k) :
        info.x > 1.4 ? -1 : info.x < -1.4 ? 1 : 0;
      await setBrake(sharp && info.v > 66);
      await setDir(want);
      if (!nitroOn && info.d > 100 && !sharp) { await page.keyboard.down('Space'); nitroOn = true; }
      if (sharp && nitroOn) { await page.keyboard.up('Space'); nitroOn = false; }
      info = await ev(page, 'driveBatch', 2);
      if (info.d - prevD < .05) stuck++; else stuck = 0;
      prevD = info.d;
      maxImpacts = Math.max(maxImpacts, info.impacts);
      if (stuck > 400) break;
      for (let t = 0; t < thresholds.length; t++) {
        const d = thresholds[t], key = String(d);
        if (!fired.has(key) && info.d >= d) {
          fired.add(key);
          let shot = null;
          if (shotDir) {
            shot = path.join(shotDir, `r2-${tag}-${code}-p${Math.round(d / loaded.L * 100)}.png`);
            await ev(page, 'renderNow');
            await page.screenshot({ path: shot });
          }
          samples.push({ d, savedShot: shot, state: await st(page) });
        }
      }
    }
  } finally {
    for (const k of pressed) await page.keyboard.up(k);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  return { code, L: loaded.L, final: await st(page), samples, stuck, maxImpacts };
}

async function verifyLayout(browser) {
  for (const vp of VIEWPORTS) for (const loggedIn of [false, true]) {
    const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
    console.log(`[R2 布局 ${tag}]`);
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
    try {
      const bookBtn = await ev(page, 'layout', '#mapBook');
      await clickReal(page, cdp, vp, '#mapBook');
      const styleBtns = [];
      for (const s of ['#routeStyleH', '#routeStyleT', '#routeStyleM']) styleBtns.push({ sel: s, ...await ev(page, 'layout', s) });
      const dialog = await ev(page, 'layout', '#routes');
      const form = await ev(page, 'layout', '#routeForm');
      const bar = await ev(page, 'layout', '#routeInput');
      const reach = bookBtn.reachable && dialog.found && styleBtns.every(b => b.found && b.visible && b.reachable) &&
        form.reachable && bar.reachable;
      add(`${tag} R2 地图册入口与三风格按钮可达`, reach,
        { bookBtn, dialog: { reachable: dialog.reachable, inViewport: dialog.inViewport }, styleBtns, form: form.reachable, input: bar.reachable }, '真实触摸/点击');
      if (vp.name === '竖屏402x776' || vp.name === '横屏776x402') {
        const shot = path.join(SHOTS, `book-${vp.name}-${loggedIn ? 'login' : 'guest'}.png`);
        await page.screenshot({ path: shot });
      }
      await clickReal(page, cdp, vp, '#routesClose');
      // 风格按钮选中后关闭地图册；再次打开触发 renderBook() 刷新书内预览与地图码。
      const states = [];
      for (const [sel, expect] of [['#routeStyleH', 'H'], ['#routeStyleT', 'T'], ['#routeStyleM', 'M']]) {
        await clickReal(page, cdp, vp, '#mapBook');
        await clickReal(page, cdp, vp, sel);
        await clickReal(page, cdp, vp, '#mapBook');
        states.push({ expect, ...await st(page) });
        await clickReal(page, cdp, vp, '#routesClose');
      }
      const [h, t, m] = states;
      const stylesOk = [h, t, m].every((s) => s.code?.startsWith('R2-' + s.expect + '-') && s.style === s.expect &&
        s.previewPath && s.bookPath === s.previewPath && s.codeText === s.code && s.roadVertices > 0 && s.railsVertices > 0 &&
        s.glError === 0 && s.L > 2000 && s.bendCount >= 6);
      add(`${tag} 三风格按钮真实生成、预览、起终点与道路护栏基础正常`, stylesOk,
        [h, t, m].map(s => ({ code: s.code, style: s.style, L: s.L, bends: s.bendCount, sharp: s.sharpBends,
          height: s.heightRange, road: s.roadVertices, rails: s.railsVertices, preview: !!s.previewPath, bookMatch: s.bookPath === s.previewPath, glError: s.glError })),
        '真实按钮+探针');
      await exitRace(page);
      add(`${tag} R2 布局阶段无写类 RPC、无脚本错误`, errs.length === 0 && blocked.length === 0 &&
        !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
        { errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '模拟SDK+拦截');
    } finally { await ctx.close(); }
  }
}

async function verifyStyles(browser) {
  console.log('[R2 三风格可辨性与几何]');
  const { ctx, page, errs, blocked } = await makePage(browser, VIEWPORTS[2], false);
  try {
    const a = await ev(page, 'assignments');
    add('R2 地图码解析支持 R1/R2-H/T/M 并拒绝非法风格与越界种子',
      JSON.stringify(a.validCode) === '[true,true,true,true,false,false]' &&
      a.isDailyRouteCode[0] === true && a.isDailyRouteCode[1] === false &&
      a.parse[0].version === 1 && a.parse[1].version === 2 && a.parse[1].style === 'H' &&
      a.parse[2].seed === 123 && a.parse[3].style === 'M',
      a, '[探针] 解析函数');
    for (const style of ['H', 'T', 'M']) {
      const sample = await ev(page, 'styleSample', style, 20);
      const sharp = sample.map(s => s.sharp), height = sample.map(s => s.height), tries = sample.map(s => s.tries);
      const ok = sample.length === 20 &&
        (style === 'H' ? sharp.every(v => v <= 2) : style === 'T' ? sharp.every(v => v >= 3) : height.every(v => v >= 31)) &&
        tries.every(v => v <= 33);
      add(`R2 ${style} 风格 20 个确定种子满足风格与受检候选约束`, ok,
        { sharpMin: Math.min(...sharp), sharpMax: Math.max(...sharp), heightMin: Math.min(...height), heightMax: Math.max(...height),
          fallbackCount: tries.filter(v => v === 33).length, sample: sample.slice(0, 5) }, '[探针] 真实生成器');
    }
    const codes = ['R2-H-000003F', 'R2-T-0000007', 'R2-M-000000B'];
    const measures = [];
    for (const code of codes) {
      const m = await ev(page, 'routeMeasure', code);
      measures.push(m);
      const ok = m.code === code && m.nan === 0 && m.glError === 0 && m.clearRoute && m.safeFallback &&
        m.closure < 1.05 && m.startAlign < .02 && m.roadXMax <= 10.3 &&
        m.road > 0 && m.rails > 0 && m.outlineLen > 0 && m.onScreenRoad > 0 && m.onScreenRail > 0 &&
        m.coloredRatio > .5 && m.meanLum > 30;
      add(`R2 ${code} 起终点闭合、道路护栏、驾驶视野与画面正常`, ok, m, '[探针] 真实网格+像素');
    }
    const same = JSON.stringify(measures[0].hashes) === JSON.stringify((await ev(page, 'routeMeasure', codes[0])).hashes);
    add('R2 同码复现网格逐字节一致', same, { code: codes[0] }, '[探针] 同码重建');
    const distinct = new Set(measures.map(m => m.hashes.join('|'))).size === 3;
    add('R2 高速/技术/山地三风格网格互不相同', distinct, measures.map(m => ({ code: m.code, hash: m.hashes[0], sharp: m.sharp, height: m.heightRange })), '[探针] 网格哈希');
    add('R2 风格可辨性指标差异符合设计（高速急弯少、技术急弯多、山地高差大）',
      measures[0].sharp <= 2 && measures[1].sharp >= 3 && measures[2].heightRange >= 31,
      measures.map(m => ({ code: m.code, sharp: m.sharp, height: m.heightRange })), '[探针] 真实生成');
    add('风格检查无脚本错误与云写入', errs.length === 0 && blocked.length === 0, { errs, blocked }, '模拟SDK');
  } finally { await ctx.close(); }
}

async function verifyRealLaps(browser) {
  const specs = [
    { code: 'R2-H-000003F', vp: VIEWPORTS[2], tag: 'PC-高速' },
    { code: 'R2-T-0000007', vp: VIEWPORTS[2], tag: 'PC-技术' },
    { code: 'R2-M-000000B', vp: VIEWPORTS[2], tag: 'PC-山地' },
    { code: 'R2-M-000000B', vp: VIEWPORTS[0], tag: '竖屏-山地' },
  ];
  for (const spec of specs) {
    console.log(`[R2 真实单圈 ${spec.tag} ${spec.code}]`);
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, spec.vp, false);
    try {
      const lap = await driveLap(page, { code: spec.code, tag: spec.tag, shotDir: SHOTS, vp: spec.vp, cdp });
      const f = lap.final;
      const checks = {
        finished: f.phase === 'finish' && f.code === spec.code && f.elapsed > 5 && f.trial === true && f.activeLAPS === 1,
        physics: f.drive.impacts <= 120 && lap.stuck === 0,
        gl: f.glError === 0 && lap.samples.every(s => s.state.glError === 0),
        meshes: lap.samples.length === 5 && lap.samples.every(s => s.state.roadVertices > 0 && s.state.railsVertices > 0),
        recent: !!(f.bookRaw && JSON.parse(f.bookRaw).recent.includes(spec.code)),
        clean: errs.length === 0 && blocked.length === 0,
      };
      const ok = Object.values(checks).every(Boolean);
      add(`${spec.tag} ${spec.code} 真实浏览器内键盘单圈完赛、画面与最近记录正常`, ok,
        { checks, activeLAPS: f.activeLAPS, configuredLAPS: f.configuredLAPS, glError: f.glError, bookRaw: f.bookRaw,
          phase: f.phase, code: f.code, elapsed: f.elapsed, L: lap.L, impacts: f.drive.impacts, stuck: lap.stuck,
          samples: lap.samples.map(s => ({ d: s.d, v: s.state.hero.v, road: s.state.roadVertices, rails: s.state.railsVertices, shot: s.savedShot })),
          recent: f.bookRecent, errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) },
        '真实按钮+键盘驾驶+截图');
    } finally { await ctx.close(); }
  }
}

async function verifyBook(browser) {
  for (const vp of VIEWPORTS) for (const loggedIn of [false, true]) {
    const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
    console.log(`[R2 地图册 ${tag}]`);
    const mixed = JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002'], recent: ['R2-T-0000004', 'R1-0000005'] });
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn, { maps: mixed });
    try {
      await clickReal(page, cdp, vp, '#mapBook');
      const book0 = await ev(page, 'bookProbe');
      const labels = book0.labels.map(b => b.text);
      add(`${tag} 旧 R1 收藏与混合 R1/R2 收藏、最近记录显示与载入可用`,
        book0.stars.join(',') === 'R1-0000001,R2-H-0000002' &&
        book0.recent.join(',') === 'R2-T-0000004,R1-0000005' &&
        labels.some(t => t.includes('R2-H-0000002')) && labels.some(t => t.includes('R2-T-0000004')),
        book0, '真实地图册');
      // 点击收藏中的 R2 条目，验证定向载入
      await page.locator('#savedRoutes button').nth(1).click();
      const loaded = await st(page);
      add(`${tag} 点击混合地图册 R2 收藏可还原同一路线`, loaded.code === 'R2-H-0000002' && loaded.style === 'H',
        { code: loaded.code, style: loaded.style, name: loaded.courseName }, '真实列表按钮');
      // 复制地图码
      await clickReal(page, cdp, vp, '#mapBook');
      await clickReal(page, cdp, vp, '#copyRoute');
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      add(`${tag} 复制 R2 地图码与提示正确`, clip === 'R2-H-0000002' &&
        (await st(page)).routeNote.includes('R2-H-0000002'), { clip, note: (await st(page)).routeNote }, '真实复制按钮');
      await clickReal(page, cdp, vp, '#routesClose');
      // 输入载入 R2 与 R1、非法码
      for (const [code, expectStyle] of [['R2-T-0000007', 'T'], ['R1-0000001', null]]) {
        await clickReal(page, cdp, vp, '#mapBook');
        await page.locator('#routeInput').fill(code);
        await clickReal(page, cdp, vp, '#importRoute');
        await clickReal(page, cdp, vp, '#mapBook'); // renderBook 刷新书内预览
        const s = await st(page);
        add(`${tag} 输入地图码 ${code} 载入路线正确`, s.code === code && s.style === expectStyle &&
          s.previewPath && s.bookPath === s.previewPath,
          { code: s.code, style: s.style, name: s.courseName, preview: !!s.previewPath, bookMatch: s.bookPath === s.previewPath,
            dialogOpen: await page.evaluate(() => document.getElementById('routes').open) }, '真实表单提交');
        await clickReal(page, cdp, vp, '#routesClose');
      }
      await clickReal(page, cdp, vp, '#mapBook');
      await page.locator('#routeInput').fill('R2-X-0000001');
      await clickReal(page, cdp, vp, '#importRoute');
      const bad = await st(page);
      add(`${tag} 非法 R2 风格码被拒绝且提示更新`, bad.code === 'R1-0000001' && bad.routeNote.includes('无效'),
        { code: bad.code, note: bad.routeNote }, '真实表单提交');
      await clickReal(page, cdp, vp, '#routesClose');
      // 换一张保持风格
      await clickReal(page, cdp, vp, '#mapBook');
      await clickReal(page, cdp, vp, '#routeStyleM');
      const before = await st(page);
      await clickReal(page, cdp, vp, '#mapBook');
      await clickReal(page, cdp, vp, '#newRoute');
      const after = await st(page);
      add(`${tag} R2 换一张保持山地风格且生成新码`,
        /^R2-M-/.test(before.code) && /^R2-M-/.test(after.code) && before.code !== after.code && after.style === 'M',
        { before: before.code, after: after.code }, '真实换一张按钮');
      // 收藏与取消收藏
      await clickReal(page, cdp, vp, '#mapBook');
      await clickReal(page, cdp, vp, '#starRoute');
      const starred = await ev(page, 'bookProbe');
      await clickReal(page, cdp, vp, '#starRoute');
      const unstarred = await ev(page, 'bookProbe');
      add(`${tag} R2 收藏与取消收藏正确持久化`,
        starred.stars.includes(after.code) && !unstarred.stars.includes(after.code) &&
        JSON.parse(unstarred.raw).stars.includes('R1-0000001'),
        { starred: starred.stars, unstarred: unstarred.stars }, '真实收藏按钮');
      // 最近记录与定向清理
      const cln = await ev(page, 'cleanupProbe');
      const clnOk = cln.stars.length === 2 && cln.stars.includes('R1-0000001') && cln.stars.includes('R2-H-0000002') &&
        cln.recent.length === 10 && cln.recent[0] === 'R2-M-000000B' && cln.recent.includes('R2-H-0000002') &&
        !cln.recent.includes('R2-M-000000A') &&
        cln.keys['nightshift-trial-v1-random-R2-M-000000A'] === null &&
        cln.keys['nightshift-record-v1-random-R2-T-0000009'] === 'synth-cleanup' &&
        cln.keys['nightshift-record-v1-random-R2-H-0000002'] === 'synth-cleanup' &&
        cln.keys['nightshift-record-v1-weather-auto-standard-6'] === 'synth-cleanup';
      add(`${tag} 混合最近记录定向清理仅删除过期随机图成绩键、保留收藏与固定成绩`, clnOk, cln, '[探针] 真实 rememberRoute');
      await ev(page, 'home');
      add(`${tag} 地图册操作无写类 RPC、无云覆盖与脚本错误`, errs.length === 0 && blocked.length === 0 &&
        !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
        { errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '模拟SDK+拦截');
    } finally { await ctx.close(); }
  }
}

async function verifyCloud(browser) {
  console.log('[R2 混合地图册云快照/恢复/撤销]');
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) for (const loggedIn of [false, true]) {
    const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
    const localMaps = JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002', 'R2-M-0000003'], recent: ['R2-T-0000004', 'R1-0000005'] });
    const cloudMaps = JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000005'] });
    const cloud = { format: 'nightshift-save-v1', exported_at: '2026-12-24T00:00:00.000Z',
      data: { 'nightshift-maps-v1': cloudMaps, 'nightshift-career-v1': baseSave(false)['nightshift-career-v1'] } };
    const save = baseSave(loggedIn, localMaps);
    const { ctx, page, errs, blocked } = await makePage(browser, vp, loggedIn, { save, cloud });
    try {
      const pre = await ev(page, 'cloudProbe');
      add(`${tag} 混合 R1/R2 地图册完整进入云快照且无读取失败`,
        pre.snapshot.data['nightshift-maps-v1'] === localMaps && pre.snapshot.failed.length === 0,
        { maps: pre.snapshot.data['nightshift-maps-v1'], failed: pre.snapshot.failed }, '[探针] collectSave');
      await page.locator('#accountButton').click();
      await page.waitForTimeout(60);
      if (!loggedIn) {
        await page.locator('#acIdentity').fill('10007');
        await page.locator('#acCode').fill('synth-code');
        await page.locator('#acLogin').click();
        await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('登录成功'), null, { timeout: 10000 });
      }
      await page.locator('#acRestore').click();
      await page.waitForFunction(() => document.getElementById('acConfirm').open, null, { timeout: 5000 });
      await page.locator('#acConfirmOk').click();
      await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已恢复云端存档'), null, { timeout: 10000 });
      const restored = await ev(page, 'cloudProbe');
      add(`${tag} 恢复旧 R1 云档覆盖本地混合地图册并生成可撤销备份`,
        restored.applied === cloudMaps && restored.backup?.snapshot?.data?.['nightshift-maps-v1'] === localMaps &&
        restored.backup?.pending === false,
        { applied: restored.applied, backupMaps: restored.backup?.snapshot?.data?.['nightshift-maps-v1'], pending: restored.backup?.pending },
        '真实恢复按钮+确认弹窗');
      await page.locator('#acUndo').click();
      await page.waitForFunction(() => document.getElementById('acConfirm').open, null, { timeout: 5000 });
      await page.locator('#acConfirmOk').click();
      await page.waitForFunction(() => document.getElementById('accountNote').textContent.includes('已撤销恢复'), null, { timeout: 10000 });
      const undone = await ev(page, 'cloudProbe');
      add(`${tag} 撤销逐字节恢复本地 R1/R2 混合地图册与身份键`,
        undone.applied === localMaps &&
        (await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-account-profile') || 'null')?.account_no)) === 10007 &&
        (await page.evaluate(() => localStorage.getItem('nightshift-daily-player'))) === save['nightshift-daily-player'],
        { applied: undone.applied, identity: await page.evaluate(() => localStorage.getItem('nightshift-account-profile')) },
        '真实撤销按钮');
      add(`${tag} 云恢复/撤销无写类 RPC 放行、无脚本错误`,
        errs.length === 0 && blocked.length === 0 &&
        !(await ev(page, 'rpc')).some(c => c.name === 'save_upload' || c.name === 'submit_result'),
        { errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '模拟SDK+拦截');
    } finally { await ctx.close(); }
  }
}

async function verifyDailyAndRegression(browser) {
  const baseFp = [];
  const bp = await makePage(browser, VIEWPORTS[2], false, { baseline: true });
  try { for (let i = 0; i < 6; i++) baseFp.push(await ev(bp.page, 'r1Fingerprint', i)); }
  finally { await bp.ctx.close(); }
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) for (const loggedIn of [false, true]) {
    const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
    console.log(`[R2 每日与回归 ${tag}]`);
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
    try {
      const d = await ev(page, 'dailyProbe');
      add(`${tag} 每日挑战预览与开赛入口仅接受 R1、拒绝 R2`,
        d.previewR2.startsWith('rejected:') && d.startR2 === false &&
        d.previewR1 === 'allowed' && /^R1-/.test(d.previewCode || '') && d.previewVisible &&
        d.startR1 === true && /^R1-/.test(d.startedCourse || ''),
        d, '[探针] OD 预览与开赛');
      await ev(page, 'home');
      await clickReal(page, cdp, vp, '#dailyButton');
      await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 8000 });
      const preview = await page.locator('#dailyRoute').getAttribute('d');
      await clickReal(page, cdp, vp, '#dailyStart');
      const ds = await st(page);
      add(`${tag} 每日真实入口预览与实际路线一致且为 R1`,
        ds.daily && ds.activeTrialRule === 1 && /^R1-/.test(ds.code || '') && ds.previewPath === preview,
        { daily: ds.daily, rule: ds.activeTrialRule, code: ds.code, match: ds.previewPath === preview }, '真实每日按钮');
      await exitRace(page);
      add(`${tag} 退出每日后单圈天气文案回到晴朗`, ds.code && (await st(page)).trialWeather === '新规则 · 晴朗',
        (await st(page)).trialWeather, '真实退出按钮');
      // 分享流程
      await clickReal(page, cdp, vp, '#dailyButton');
      await page.waitForFunction(() => !document.getElementById('dailyShare').hidden, null, { timeout: 8000 });
      await clickReal(page, cdp, vp, '#dailyShare');
      await page.waitForTimeout(80);
      const share = await page.evaluate(async () => ({
        text: document.getElementById('dailyShareText').value || await navigator.clipboard.readText().catch(() => ''),
        state: document.getElementById('dailyShareState').textContent,
      }));
      add(`${tag} 每日分享文本保留 R1 赛题与平台 sharecode`,
        share.text.includes('sharecode=QRQW5M6N5G') && share.text.includes('1.1') && !share.text.includes('R2-'),
        share, '真实分享按钮');
      await page.locator('#dailyClose').click();
      // R1 六景观固定图与基线指纹一致（当前源码）
      const fp = [];
      for (let i = 0; i < 6; i++) fp.push(await ev(page, 'r1Fingerprint', i));
      add(`${tag} R1 六景观坐标、弯道与网格与基线 fd58bbe 一致`,
        JSON.stringify(fp) === JSON.stringify(baseFp),
        fp.map((x, i) => ({ id: x.id, L: x.L, hashes: x.hashes, baseHashes: baseFp[i].hashes,
          match: JSON.stringify(x.hashes) === JSON.stringify(baseFp[i].hashes) && JSON.stringify(x.bends) === JSON.stringify(baseFp[i].bends) })),
        '[探针] 网格哈希');
      // A5 新旧单圈入口
      await clickReal(page, cdp, vp, '#trial');
      const v2 = await st(page);
      add(`${tag} A5 新规则 v2 单圈入口保持不变`, v2.trial && v2.activeTrialRule === 2 && v2.activeLAPS === 1 && v2.cars === 1,
        { trial: v2.trial, rule: v2.activeTrialRule, LAPS: v2.activeLAPS, cars: v2.cars }, '真实按钮');
      await exitRace(page);
      const expanded = await page.evaluate(() => document.getElementById('moreTools').getAttribute('aria-expanded'));
      if (expanded !== 'true') await clickReal(page, cdp, vp, '#moreTools');
      await clickReal(page, cdp, vp, '#legacyTrial');
      const v1 = await st(page);
      add(`${tag} A5 旧规则 v1 单圈入口保持不变`, v1.trial && v1.activeTrialRule === 1 && v1.activeLAPS === 1 && v1.cars === 1,
        { trial: v1.trial, rule: v1.activeTrialRule, LAPS: v1.activeLAPS, cars: v1.cars }, '真实按钮');
      await exitRace(page);
      const modes = await ev(page, 'modeProbes');
      add(`${tag} B1/B3 赛制与自由海湾禁入规则保持不变`,
        modes.b1.elimination && modes.b1.LAPS === 5 && modes.b1.cars === 6 &&
        modes.pursuit.pursuit && modes.pursuit.cars === 2 && modes.pursuit.gap === 80 &&
        modes.checkpoint.checkpoint && modes.checkpoint.remaining === 9 && modes.checkpoint.points === 3 &&
        modes.bayFree.pursuit === 'blocked' && modes.bayFree.checkpoint === 'blocked',
        modes, '[探针] 规则');
      await ev(page, 'home');
      await clickReal(page, cdp, vp, '#moreModes');
      const mt = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
      add(`${tag} B2 雾岭下行与 B3 赛制面板入口可见`,
        mt.includes('雾岭下行') && mt.includes('追击赛') && mt.includes('检查点续时') &&
        (await ev(page, 'layout', '#descentStart')).reachable, { text: mt.slice(0, 160) }, '真实面板');
      await page.locator('#modesClose').click();
      await ev(page, 'setChapterRaw', JSON.stringify({ version: 1,
        stages: Object.fromEntries(['port-podium', 'port-link', 'port-elimination', 'bay-time', 'bay-clean', 'bay-pursuit'].map(id => [id, { stars: 3, bestTimeMs: 30000 }])),
        awarded: [] }));
      await clickReal(page, cdp, vp, '#careerButton');
      await clickReal(page, cdp, vp, '#careerTabs button:nth-child(4)');
      await clickReal(page, cdp, vp, '#careerList article:nth-of-type(4) button');
      const ch = await st(page);
      add(`${tag} C 生涯海湾关卡真实入口与赛制保持`,
        ch.chapterRun?.id === 'bay-time' && ch.courseId === 'bay' && ch.activeLAPS === 1 && ch.cars === 1,
        { id: ch.chapterRun?.id, course: ch.courseId, LAPS: ch.activeLAPS, cars: ch.cars }, '真实章节按钮');
      await exitRace(page);
      if (await page.evaluate(() => document.getElementById('career').open)) await page.locator('#careerClose').click();
      const si = await ev(page, 'seasonIndices');
      add(`${tag} 三站/六站杯赛顺序与 R1 校验不变`, si.three.join(',') === '5,1,3' && si.six.join(',') === '5,0,1,2,3,4' && si.r1 === true && si.r2Rejected === true,
        si, '[探针] 只读');
      const keys = await page.evaluate(() => ({
        record: localStorage.getItem('nightshift-record-v1-weather-auto-standard-6'),
        career: localStorage.getItem('nightshift-career-v1'),
        cup3: localStorage.getItem('nightshift-cup-v1-3'),
        dailyPlayer: localStorage.getItem('nightshift-daily-player'),
      }));
      const base = baseSave(loggedIn);
      add(`${tag} 回归期间旧存档未污染、无写类 RPC 与脚本错误`,
        keys.record === base['nightshift-record-v1-weather-auto-standard-6'] &&
        keys.career === base['nightshift-career-v1'] && keys.cup3 === base['nightshift-cup-v1-3'] &&
        keys.dailyPlayer === base['nightshift-daily-player'] &&
        errs.length === 0 && blocked.length === 0 &&
        !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
        { keys, errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '合成快照+模拟SDK');
    } finally { await ctx.close(); }
  }
}

const median = arr => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
async function verifyPerformance(browser) {
  console.log('[R2 性能对比 基线 fd58bbe]');
  const perf = { method: {
    browser: '桌面 Chrome 159 (Playwright channel=chrome, WebGL2/SwiftShader)',
    network: '离线 game.invalid + 模拟 SDK + 合成存档',
    controls: '替换 rAF 主循环，固定 1/60 物理步与转向/加速序列；reducedMotion=reduce；scale3D=1；相同视口、起始路程与画质',
    frameSampling: '固定夜港 20 m 与熔芯 60 m 起点，各 120 帧预热 + 240 帧 render()+telemetry() 墙钟耗时取中位数/P95',
    switchSampling: '12/24 次 loadCourse(0/5) 切图耗时中位数/P95；当前额外记录 12/24 次 R2-H/T/M 生成切图；WebGL2 create/delete 计数跟踪活动资源',
    caveat: 'SwiftShader CPU 光栅化不代表真实 GPU；动态画质自适应关闭；基线与当前交替 7 轮取中位数',
  }, viewports: {} };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    const trials = { baseline: [], current: [] };
    for (let t = 0; t < 7; t++) {
      for (const kind of t % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline']) {
        const { ctx, page, errs } = await makePage(browser, vp, false, { baseline: kind === 'baseline', glCounter: true });
        try {
          const portSetup = await ev(page, 'perfSetup', 0, 20, 60, 'clear', 0);
          await ev(page, 'perfFrame', 120);
          const portF = await ev(page, 'perfFrame', 240);
          const g0 = await ev(page, 'glStats');
          const sw12 = await ev(page, 'perfSwitch', 12);
          const g1 = await ev(page, 'glStats');
          const sw24 = await ev(page, 'perfSwitch', 24);
          const g2 = await ev(page, 'glStats');
          const riftSetup = await ev(page, 'perfSetup', 5, 60, 60, 'clear', 0);
          await ev(page, 'perfFrame', 120);
          const riftF = await ev(page, 'perfFrame', 240);
          const shader = await ev(page, 'shaderStatus');
          const swR2 = kind === 'current' ? await ev(page, 'perfSwitchR2', 24) : null;
          const gR2 = kind === 'current' ? await ev(page, 'glStats') : null;
          trials[kind].push({ portSetup, riftSetup, portF, riftF, sw12, sw24, swR2, g0, g1, g2, gR2, shader, errs });
        } finally { await ctx.close(); }
      }
    }
    const summary = {};
    for (const kind of ['baseline', 'current']) {
      const arr = trials[kind];
      summary[kind] = {
        portMedian: median(arr.map(x => x.portF.median)), portP95: median(arr.map(x => x.portF.p95)),
        riftMedian: median(arr.map(x => x.riftF.median)), riftP95: median(arr.map(x => x.riftF.p95)),
        switch12Median: median(arr.map(x => x.sw12.median)), switch24Median: median(arr.map(x => x.sw24.median)),
        switchR2Median: arr[0].swR2 ? median(arr.map(x => x.swR2.median)) : null,
        switchR2P95: arr[0].swR2 ? median(arr.map(x => x.swR2.p95)) : null,
        gl0: arr[0].g0, gl12: arr[0].g1, gl24: arr[0].g2, glR2: arr[0].gR2, shader: arr[0].shader,
        trials: arr.map(x => ({ portMedian: x.portF.median, portP95: x.portF.p95,
          riftMedian: x.riftF.median, riftP95: x.riftF.p95,
          switch12: x.sw12.median, switch24: x.sw24.median, switchR2: x.swR2?.median ?? null })),
      };
    }
    perf.viewports[vp.name] = summary;
    const b = summary.baseline, c = summary.current;
    add(`${vp.name} R1 夜港/熔芯帧时间中位数与 P95 相对 fd58bbe 无明显退化`,
      c.portMedian <= b.portMedian + .5 && c.riftMedian <= b.riftMedian + .5 &&
      c.portP95 <= b.portP95 + 1.5 && c.riftP95 <= b.riftP95 + 1.5,
      { baseline: { port: [b.portMedian, b.portP95], rift: [b.riftMedian, b.riftP95] },
        current: { port: [c.portMedian, c.portP95], rift: [c.riftMedian, c.riftP95] } }, '7 轮交替同条件采样');
    add(`${vp.name} 固定图切图耗时与基线相当`,
      c.switch12Median <= b.switch12Median * 1.35 + 8 && c.switch24Median <= b.switch24Median * 1.35 + 8,
      { baseline: [b.switch12Median, b.switch24Median], current: [c.switch12Median, c.switch24Median] }, '12/24 次切图');
    add(`${vp.name} 固定图反复切图后 WebGL 活动资源无泄漏且与基线一致`,
      JSON.stringify(c.gl0) === JSON.stringify(b.gl0) && JSON.stringify(c.gl12) === JSON.stringify(b.gl12) &&
      JSON.stringify(c.gl24) === JSON.stringify(b.gl24) &&
      c.gl0.buffer === c.gl24.buffer && c.gl0.vertexArray === c.gl24.vertexArray &&
      c.gl0.texture === c.gl24.texture && c.gl0.framebuffer === c.gl24.framebuffer &&
      c.shader.linkFailures === 0 && c.shader.linked === c.shader.programs && c.shader.cityLinked === true,
      { baseline: [b.gl0, b.gl12, b.gl24], current: [c.gl0, c.gl12, c.gl24, c.shader] }, 'WebGL2 create/delete 计数');
    add(`${vp.name} R2 三风格 24 次切换后 WebGL 活动资源无泄漏`,
      c.glR2 && c.glR2.buffer - c.gl24.buffer >= 0 && c.glR2.buffer - c.gl24.buffer <= 2 &&
      c.glR2.vertexArray - c.gl24.vertexArray >= 0 && c.glR2.vertexArray - c.gl24.vertexArray <= 2 &&
      c.glR2.texture === c.gl24.texture && c.glR2.framebuffer === c.gl24.framebuffer &&
      trials.current[0].swR2.glBefore.buffer === trials.current[0].swR2.glAfter.buffer &&
      trials.current[0].swR2.glBefore.vertexArray === trials.current[0].swR2.glAfter.vertexArray &&
      c.switchR2Median !== null && c.switchR2Median > 0,
      { switchR2: [c.switchR2Median, c.switchR2P95], gl24: c.gl24, glR2: c.glR2,
        note: '首次 R2 渲染按需缓存车辆 LOD 网格（makeRacer）一次性 +2 buffer/VAO，其后 24 次切换零增长',
        before24: trials.current[0].swR2.glBefore, after24: trials.current[0].swR2.glAfter },
      'R2 生成切图+WebGL2 计数');
  }
  fs.writeFileSync(path.join(OUT, 'performance.json'), JSON.stringify(perf, null, 2));
  return perf;
}

async function verifyFallback(browser) {
  console.log('[R2 回退旧客户端混合地图册保护]');
  const mixed = JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002', 'R2-M-0000003'], recent: ['R2-T-0000004', 'R1-0000005'] });
  const save = baseSave(false, mixed);
  // 1. 旧客户端只读打开：不改变本地混合地图册，但 validCode 过滤 R2
  const old1 = await makePage(browser, VIEWPORTS[2], false, { baseline: true, save });
  let oldInfo;
  try {
    oldInfo = await ev(old1.page, 'bookProbe');
    oldInfo.valid = (await ev(old1.page, 'assignments')).validCode.slice(0, 3);
    oldInfo.memoryStars = oldInfo.stars;
    oldInfo.memoryRecent = oldInfo.recent;
  } finally { await old1.ctx.close(); }
  add('旧客户端只读加载不改写混合地图册，但内存过滤 R2 条目',
    JSON.stringify(oldInfo.valid) === '[true,false,false]' &&
    oldInfo.memoryStars.join(',') === 'R1-0000001' && oldInfo.memoryRecent.join(',') === 'R1-0000005' &&
    oldInfo.raw === mixed,
    oldInfo, '旧客户端 fd58bbe 隔离页');
  // 2. 旧客户端发生写入（rememberRoute）：R2 条目被永久过滤
  const old2 = await makePage(browser, VIEWPORTS[2], false, { baseline: true, save });
  let afterWrite;
  try {
    await ev(old2.page, 'rememberOne', 'R1-0000006');
    afterWrite = await ev(old2.page, 'bookProbe');
  } finally { await old2.ctx.close(); }
  add('旧客户端写入会过滤并覆盖混合地图册中的 R2 条目（确认回退风险）',
    !afterWrite.raw.includes('R2-') && JSON.parse(afterWrite.raw).recent[0] === 'R1-0000006',
    afterWrite, '旧客户端写入模拟');
  // 3. 回退保护：发布前留存全量可恢复快照；在旧客户端写入前/后恢复完整存档，新客户端可原样读回
  const cur = await makePage(browser, VIEWPORTS[2], false, { save });
  let snap, restored;
  try {
    snap = await ev(cur.page, 'cloudProbe');
    await cur.page.evaluate(raw => { localStorage.setItem('nightshift-maps-v1', raw); }, afterWrite.raw);
    await cur.page.evaluate(s => {
      for (const [k, v] of Object.entries(s.data)) localStorage.setItem(k, v);
    }, snap.snapshot);
    restored = await ev(cur.page, 'bookProbe');
  } finally { await cur.ctx.close(); }
  const back = await makePage(browser, VIEWPORTS[2], false, { save: Object.fromEntries(Object.entries(snap.snapshot.data).map(([k, v]) => [k, v])) });
  let reloaded;
  try {
    reloaded = await ev(back.page, 'bookProbe');
    const measure = await ev(back.page, 'routeMeasure', 'R2-H-0000002');
    add('全量快照恢复后新客户端完整读回 R2 收藏、最近记录与路线',
      reloaded.raw === mixed && reloaded.stars.includes('R2-H-0000002') &&
      reloaded.recent.includes('R2-T-0000004') && measure.code === 'R2-H-0000002' && measure.nan === 0,
      { reloaded, measureCode: measure.code, nan: measure.nan }, '全量快照恢复');
  } finally { await back.ctx.close(); }
  add('回退保护前提已核实：快照含完整 nightshift-maps-v1（非只读检查或 CSV 导出）',
    snap.snapshot.data['nightshift-maps-v1'] === mixed && snap.snapshot.failed.length === 0 &&
    restored.raw === mixed,
    { snapshotMaps: snap.snapshot.data['nightshift-maps-v1'], failed: snap.snapshot.failed, keys: Object.keys(snap.snapshot.data).length },
    '[探针] collectSave');
}

function verifyLocalSuites() {
  const suites = [
    'd9-r2-core', 'd9-r2-fallback', 'd9-r2-play', 'd9-r2-book', 'd9-r2-cloud', 'd9-r2-daily',
    'd1-r1-baseline', 'd1-r1-mesh-baseline', 'd7-d8-port-rift', 'd5-d6-orbit-rift', 'd3-d4-scene',
    'd2-bay-tunnel', 'e1-trial-recap', 'd1-bay-lighthouse',
    'c-chapter-progress', 'c-chapter-storage', 'c-chapter-objectives', 'c-chapter-engine', 'c-chapter-flow', 'c-chapter-continuous',
    'a5-trial-entry', 'a5-trial-result', 'a5-rule-isolation', 'a5-cloud-rule-isolation', 'a5-restore-undo',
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
  fs.mkdirSync(SHOTS, { recursive: true });
  const part = (process.argv.find(a => a.startsWith('--part=')) || '--part=all').slice(7);
  const browser = await chromium.launch({ channel: 'chrome' });
  const started = Date.now();
  try {
    let perf = null, local = null;
    if (part === 'all' || part === 'layout') await verifyLayout(browser);
    if (part === 'all' || part === 'styles') await verifyStyles(browser);
    if (part === 'all' || part === 'drive') await verifyRealLaps(browser);
    if (part === 'all' || part === 'book') await verifyBook(browser);
    if (part === 'all' || part === 'cloud') await verifyCloud(browser);
    if (part === 'all' || part === 'daily') await verifyDailyAndRegression(browser);
    if (part === 'all' || part === 'perf') perf = await verifyPerformance(browser);
    if (part === 'all' || part === 'fallback') await verifyFallback(browser);
    if (part === 'all' || part === 'local') local = verifyLocalSuites();
    const pass = results.filter(r => r.ok).length, fail = results.length - pass;
    const report = {
      meta: {
        at: new Date().toISOString(), elapsedMs: Date.now() - started, node: process.version,
        browser: '桌面 Chrome 159 via Playwright channel=chrome（WebGL2/SwiftShader）',
        env: '离线 game.invalid + 模拟 SDK + 合成存档；合成账号 10007；桌面模拟不描述为实体手机实测',
        part,
        productSha256: crypto.createHash('sha256').update(fs.readFileSync(HTML)).digest('hex'),
        baselineSha256: EXPECT_BASE_SHA,
      },
      summary: { total: results.length, pass, fail },
      results, perf, local,
    };
    const name = part === 'all' ? 'd9-r2-browser-report.json' : `d9-r2-${part}-report.json`;
    fs.writeFileSync(path.join(OUT, name), JSON.stringify(report, null, 2));
    console.log(`汇总 [${part}]：${pass}/${results.length} 通过，${fail} 失败`);
    for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
    if (fail) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
