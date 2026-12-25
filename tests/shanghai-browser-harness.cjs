// 上海第一阶段浏览器验收共用夹具：仅在测试中改写内存里的 HTML 响应，不修改仓库根入口。
// 提供只读状态探针、固定步长推进、帧耗时/WebGL/AudioGraph 观测与合成账号 SDK。
'use strict';
const fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
const ROOT=path.join(__dirname,'..');
const HTML_PATH=path.join(ROOT,'overdrive.html');
const BASE_HTML=fs.readFileSync(HTML_PATH,'utf8');
const PROBE_LINE='loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
if(!BASE_HTML.includes(PROBE_LINE))throw new Error('根入口启动锚点未找到');
if(!BASE_HTML.includes('function render(){'))throw new Error('根入口 render 锚点未找到');
const INSTRUMENTED_HTML=BASE_HTML
 .replace('function render(){','function render(){if(window.__SKIP_RENDER__)return;')
 .replace('function update(dt){','function update(dt){if(window.__OD_FREEZE__)return;')
 .replace('function loop(now){','function loop(now){if(window.__OD_LOOP_PAUSED__){lastTime=now;requestAnimationFrame(loop);return;}')
 .replace(PROBE_LINE,`window.__OD_PAD_HITS__=0;
 window.__OD_PROBE=()=>({phase,elapsed,d:hero?.d,x:hero?.x,v:hero?.v,finish:hero?.finish,L,
  weather:weather?.id,weatherName:weather?.mode,course:course?.id,code:course?.code,impacts:drive?.impacts,
  pad:hero?.pad,padHits:window.__OD_PAD_HITS__,energy:drive?.energy,boostLeft:drive?.left,
  aheadK:hero?ahead(hero.d+35).k:0,shelter:hero?shelterAt(hero.d):0,
  cars:cars?.length,scale3D,timeLeft,trial,cup:!!cup,
  descentReturn:descentReturn?JSON.parse(JSON.stringify(descentReturn)):null,
  padList:pads?.map(p=>Array.from(p)),bendCount:bends?.length});
 window.__OD_STEP=(seconds,step=1/60)=>{const prev=window.__SKIP_RENDER__;window.__SKIP_RENDER__=true;
  const n=Math.round(seconds/step);let lastPad=hero.pad;
  for(let i=0;i<n;i++){update(step);if(hero.pad>lastPad){window.__OD_PAD_HITS__++;lastPad=hero.pad}}
  window.__SKIP_RENDER__=prev;return window.__OD_PROBE()};
 window.__OD_SEEK=(d,x,v)=>{hero.d=d;if(x!==undefined)hero.x=x;if(v!==undefined)hero.v=v;return window.__OD_PROBE()};
 window.__OD_SET_ENERGY=v=>{drive.energy=v;return drive.energy};
 window.__OD_SOLO=()=>{cars=[hero];return cars.length};
 ${PROBE_LINE}`);

const SDK_HEADER=`window.__SDK_RPC__=[];
window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
 database:{from(){return{select(){return this},eq(){return this},order(){return this},limit(){return Promise.resolve({data:[]})}}},
 async rpc(name,params){window.__SDK_RPC__.push({name,params});
  if(name==='resolve_session')return{data:params&&params.p_token?'10007':null};
  if(name==='account_login_identity')return{data:{uid:1,account_no:10007,username:'SHTestDriver',signature:'合成账号'}};
  if(name==='current_challenge')return{data:{id:11,version:1,map_code:'R1-000LFVQ',climate:'clear',challenge_date:'2026-12-25'}};
  return{data:null}}},
 auth:{async getSession(){return{access_token:null}}}
})}`;

const INIT_SCRIPT=()=>{
 const T={frames:[],recordFrames:false,glErrors:[],audio:{sources:new Set(),maxSources:0,notes:[],gains:[],filters:[],setTargets:[],ctxStates:[]},webgl:[],contextLost:0};
 window.__TRACE__=T;
 const raf=window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame=cb=>raf(t=>{if(T.recordFrames&&T.lastFrame)T.frames.push(t-T.lastFrame);T.lastFrame=t;return cb(t)});
 const getContext=HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext=function(type,...rest){
  const c=getContext.call(this,type,...rest);
  if(c&&/webgl/i.test(type)){T.webgl.push({type,canvas:this.id,gl:c});window.__GL__=c;
   this.addEventListener('webglcontextlost',()=>T.contextLost++);}
  return c;
 };
 const AC=window.AudioContext||window.webkitAudioContext;
 if(AC){
  const meta=new WeakMap(),edges=[];let nextId=1;
  const tag=n=>{if(!meta.has(n))meta.set(n,{id:nextId++,kind:n.constructor.name,type:n.type,freq:n.frequency?.value});return meta.get(n)};
  const origCreateGain=AC.prototype.createGain;
  AC.prototype.createGain=function(){const g=origCreateGain.call(this);const m=tag(g);m.gain=g.gain;g.gain.__ownerId=m.id;T.audio.gains.push(m);return g};
  const origCreateFilter=AC.prototype.createBiquadFilter;
  AC.prototype.createBiquadFilter=function(){return origCreateFilter.call(this)};
  const origStart=AudioScheduledSourceNode.prototype.start;
  AudioScheduledSourceNode.prototype.start=function(...a){T.audio.sources.add(this);T.audio.maxSources=Math.max(T.audio.maxSources,T.audio.sources.size);return origStart.apply(this,a)};
  const origStop=AudioScheduledSourceNode.prototype.stop;
  AudioScheduledSourceNode.prototype.stop=function(...a){T.audio.sources.delete(this);return origStop.apply(this,a)};
  const origConnect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(dest,...a){if(dest&&typeof dest==='object'){
    const from=tag(this),to=tag(dest);edges.push({from:from.id,to:to.id,kind:from.kind,type:from.type,freq:from.freq});
    if(edges.length>20000)edges.splice(0,10000);
   }return origConnect.call(this,dest,...a)};
  const origSet=AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime=function(v,t,tc){if(this.__ownerId!==undefined){
    const m=T.audio.gains.find(g=>g.id===this.__ownerId);if(m){m.value=v;m.lastTime=t}
   }T.audio.setTargets.push({v,t,tc});if(T.audio.setTargets.length>6000)T.audio.setTargets.splice(0,3000);return origSet.call(this,v,t,tc)};
  const origSetVal=AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime=function(v,t){T.audio.notes.push({v,t});if(T.audio.notes.length>6000)T.audio.notes.splice(0,3000);return origSetVal.call(this,v,t)};
  T.audio.edges=edges;
 }
 window.__AUDIO_SUMMARY__=()=>{
  const A=T.audio,edges=A.edges||[];
  // 江风增益：仅由 480Hz 带通滤波器接入的 world 声道增益。
  const riverFilter=edges.find(e=>e.kind==='BiquadFilterNode'&&e.type==='bandpass'&&Math.abs(e.freq-480)<1);
  const river=riverFilter?A.gains.find(g=>g.id===riverFilter.to):null;
  // 隧道回声增益：由低通滤波器接入，而其上游存在 DelayNode。
  const echoFilter=edges.find(e=>e.kind==='BiquadFilterNode'&&e.type==='lowpass'&&edges.some(d=>d.kind==='DelayNode'&&d.to===e.from));
  const echo=echoFilter?A.gains.find(g=>g.id===echoFilter.to):null;
  return {liveSources:A.sources.size,maxSources:A.maxSources,gainCount:A.gains.length,
   riverGain:river?river.value:null,echoGain:echo?echo.value:null,
   seam145:A.notes.filter(n=>Math.abs(n.v-145)<.001).length,
   seam175:A.notes.filter(n=>Math.abs(n.v-175)<.001).length,
   recentTargets:A.setTargets.slice(-12).map(x=>x.v)};
 };
 window.__FRAME_STATS__=()=>{const a=T.frames.slice().sort((x,y)=>x-y);return {n:a.length,
  median:a.length?a[Math.floor(a.length/2)]:null,p95:a.length?a[Math.floor(a.length*.95)]:null,max:a[a.length-1]||null,
  glErrors:T.webgl.map(w=>w.gl.getError()),contextLost:T.contextLost};};
};

async function launch(){
 return chromium.launch({channel:'chrome',headless:true,args:[
  '--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--autoplay-policy=no-user-gesture-required']});
}
async function newPage(browser,{viewport,loggedIn=false,offline=false,fileUrl=false,seedSave=null}){
 const ctx=await browser.newContext({viewport,hasTouch:viewport.width<900,isMobile:viewport.width<900,reducedMotion:'reduce'});
 await ctx.addInitScript(INIT_SCRIPT);
 if(loggedIn){
  await ctx.addInitScript(()=>{
   localStorage.setItem('nightshift-account-session',JSON.stringify({token:'synthetic-test-token'}));
   localStorage.setItem('nightshift-account-profile',JSON.stringify({account_no:10007,username:'SHTestDriver'}));
  });
 }
 if(seedSave)await ctx.addInitScript(save=>{for(const [k,v] of Object.entries(save)){try{localStorage.setItem(k,v)}catch(_){}}},seedSave);
 const page=await ctx.newPage();
 const errors=[],forbidden=[];
 page.on('pageerror',e=>errors.push(String(e.message||e)));
 page.on('console',m=>{if(m.type()==='error'&&!/net::ERR|Failed to load resource/.test(m.text()))errors.push('console:'+m.text())});
 const FORBIDDEN=['save_upload','account_set_username','account_login','submit_result','session_revoke','daily_submit','chapter_reward'];
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(fileUrl)return r.abort();
  if(u.hostname==='game.invalid')return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:INSTRUMENTED_HTML});
  if(u.hostname==='cdn.jsdelivr.net'&&!offline)return r.fulfill({status:200,contentType:'application/javascript',body:SDK_HEADER});
  return r.abort();
 });
 if(fileUrl){
  await page.route('file://**',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:INSTRUMENTED_HTML}));
  await page.goto('file:///Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html',{waitUntil:'domcontentloaded'});
 }else{
  await page.goto('https://game.invalid/',{waitUntil:'domcontentloaded'});
 }
 await page.waitForFunction(()=>!document.getElementById('start').hidden&&!!window.__OD_PROBE,null,{timeout:20000});
 return {ctx,page,errors,forbidden,rpc:async()=>page.evaluate(()=>window.__SDK_RPC__||[])};
}
async function hitInfo(page,sel){
 return page.evaluate(s=>{const e=document.querySelector(s);if(!e||e.hidden)return {hit:false,w:0,h:0};
  const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const top=document.elementFromPoint(x,y);
  return {hit:!!top&&(top===e||e.contains(top)||top.contains(e)),w:Math.round(r.width),h:Math.round(r.height),
   inView:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1};},sel);
}
async function probe(page){return page.evaluate(()=>window.__OD_PROBE())}
async function step(page,s){return page.evaluate(v=>window.__OD_STEP(v),s)}
async function audio(page){return page.evaluate(()=>window.__AUDIO_SUMMARY__())}
async function frames(page){return page.evaluate(()=>window.__FRAME_STATS__())}
module.exports={ROOT,HTML_PATH,BASE_HTML,INSTRUMENTED_HTML,INIT_SCRIPT,SDK_HEADER,launch,newPage,hitInfo,probe,step,audio,frames};
