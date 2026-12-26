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
function instrumentHtml(baseHtml){
 if(!baseHtml.includes(PROBE_LINE))throw new Error('根入口启动锚点未找到');
 if(!baseHtml.includes('function render(){'))throw new Error('根入口 render 锚点未找到');
 return baseHtml
 .replace('function render(){','function render(){if(window.__SKIP_RENDER__)return;')
 .replace('function update(dt){','function update(dt){if(window.__OD_FREEZE__)return;')
 .replace('function loop(now){','function loop(now){if(window.__OD_LOOP_PAUSED__){lastTime=now;requestAnimationFrame(loop);return;}')
 .replace('return {enable,update,cue,sync,level,volumes};\n})();','return {enable,update,cue,sync,level,volumes};\n})();\nwindow.__OD_CUES__=[];window.__OD_CUE_STATS__=[];(()=>{const c=synth.cue;synth.cue=(name,delay)=>{const before=window.__TRACE__.audio.startedTotal;const r=c(name,delay);const after=window.__TRACE__.audio.startedTotal;window.__OD_CUES__.push(String(name));window.__OD_CUE_STATS__.push({name:String(name),delay:delay||0,newSources:after-before});return r}})();')
 .replace(PROBE_LINE,`window.__OD_PAD_HITS__=0;
 window.__OD_PROBE=()=>({phase,elapsed,d:hero?.d,x:hero?.x,v:hero?.v,finish:hero?.finish,L,
  weather:weather?.id,weatherName:weather?.mode,course:course?.id,code:course?.code,impacts:drive?.impacts,
  pad:hero?.pad,padHits:window.__OD_PAD_HITS__,energy:drive?.energy,boostLeft:drive?.left,
  aheadK:hero?ahead(hero.d+35).k:0,shelter:hero?shelterAt(hero.d):0,
  cars:cars?.length,scale3D,timeLeft,trial,cup:!!cup,selected,model:cars?.length?modelOf(cars[0]):null,
  boost:hero?.boost??0,drift:drift?{dir:drift.dir,angle:drift.angle,distance:drift.distance,time:drift.time}:null,
  bends:bends?.map(b=>({start:b.start,end:b.end,dir:b.dir}))||[],
  garage:phase==='garage'?{model:garageView.model}:null,theme,deck:course?.deck??theme,
  descentReturn:descentReturn?JSON.parse(JSON.stringify(descentReturn)):null,
  padList:pads?.map(p=>Array.from(p)),bendCount:bends?.length,
  cues:window.__OD_CUES__||[],cueStats:window.__OD_CUE_STATS__||[]});
 window.__OD_STEP=(seconds,step=1/60)=>{const prev=window.__SKIP_RENDER__;window.__SKIP_RENDER__=true;
  const n=Math.round(seconds/step);let lastPad=hero.pad;
  for(let i=0;i<n;i++){update(step);if(hero.pad>lastPad){window.__OD_PAD_HITS__++;lastPad=hero.pad}}
  window.__SKIP_RENDER__=prev;return window.__OD_PROBE()};
 window.__OD_SEEK=(d,x,v)=>{hero.d=d;if(x!==undefined)hero.x=x;if(v!==undefined)hero.v=v;return window.__OD_PROBE()};
 window.__OD_SET_ENERGY=v=>{drive.energy=v;return drive.energy};
 window.__OD_SOLO=()=>{cars=[hero];return cars.length};
 window.__OD_RENDER=()=>{render();return true};
 window.__OD_TELEMETRY=()=>{telemetry();return true};
 ${PROBE_LINE}`);
}
const INSTRUMENTED_HTML=instrumentHtml(BASE_HTML);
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
 const T={frames:[],recordFrames:false,glErrors:[],audio:{sources:new Set(),maxSources:0,startedTotal:0,stoppedTotal:0,notes:[],gains:[],filters:[],setTargets:[],ctxStates:[],ctx:null,nodes:new Map()},webgl:[],contextLost:0};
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
  const tag=n=>{if(!meta.has(n)){const m={id:nextId++,kind:n.constructor.name,node:n,type:n.type,freq:n.frequency?.value};meta.set(n,m);T.audio.nodes.set(m.id,n);}return meta.get(n)};
  const origCreateGain=AC.prototype.createGain;
  AC.prototype.createGain=function(){if(!T.audio.ctx)T.audio.ctx=this;const g=origCreateGain.call(this);const m=tag(g);m.gain=g.gain;g.gain.__ownerId=m.id;T.audio.gains.push(m);return g};
  const origCreateFilter=AC.prototype.createBiquadFilter;
  AC.prototype.createBiquadFilter=function(){const f=origCreateFilter.call(this);tag(f);T.audio.filters.push(f);return f};
  const wrapStart=(proto)=>{const orig=proto.start;if(typeof orig!=='function')return;
   proto.start=function(...a){if(!this.__odStarted){this.__odStarted=true;T.audio.startedTotal++;T.audio.sources.add(this);
     T.audio.maxSources=Math.max(T.audio.maxSources,T.audio.sources.size)}return orig.apply(this,a)}};
  const wrapStop=(proto)=>{const orig=proto.stop;if(typeof orig!=='function')return;
   proto.stop=function(...a){if(this.__odStarted&&!this.__odStopped){this.__odStopped=true;T.audio.stoppedTotal++;T.audio.sources.delete(this)}return orig.apply(this,a)}};
  // OscillatorNode 继承 AudioScheduledSourceNode.start；AudioBufferSourceNode 有自己的 start/stop 覆盖。
  wrapStart(AudioScheduledSourceNode.prototype);wrapStop(AudioScheduledSourceNode.prototype);
  if(window.AudioBufferSourceNode){wrapStart(AudioBufferSourceNode.prototype);wrapStop(AudioBufferSourceNode.prototype)}
  const origConnect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(dest,...a){if(dest&&typeof dest==='object'){
    if(this.context&&dest===this.context.destination)T.audio.destSource=this;
    const from=tag(this),to=tag(dest);edges.push({from:from.id,to:to.id,kind:from.kind,toKind:to.kind,
     type:typeof this.type==='string'?this.type:from.type,freq:this.frequency?this.frequency.value:from.freq});
    if(edges.length>20000)edges.splice(0,10000);
   }return origConnect.call(this,dest,...a)};
  // 可选的真实输出采样：仅测试调用 __OD_CAP_START__ 时接入压缩器输出，不进入产品路径。
  const cap={proc:null,sink:null,recording:false,chunks:[],frames:0,peak:0,sumSq:0,clip:0,sampleRate:0};
  T.cap=cap;
  window.__OD_CAP_START__=()=>{
   const ctx=T.audio.ctx;if(!ctx||!T.audio.destSource)return false;
   if(!cap.proc||cap.ctx!==ctx){
    const proc=ctx.createScriptProcessor(2048,1,1);
    proc.onaudioprocess=e=>{if(!cap.recording)return;const d=e.inputBuffer.getChannelData(0);let p=0,s=0,c=0;
     for(let i=0;i<d.length;i++){const v=d[i],a=v<0?-v:v;if(a>p)p=a;if(a>0.999)c++;s+=v*v}
     cap.peak=Math.max(cap.peak,p);cap.sumSq+=s;cap.frames+=d.length;cap.clip+=c;cap.chunks.push(new Float32Array(d))};
    const sink=origCreateGain.call(ctx);sink.gain.value=0;
    origConnect.call(T.audio.destSource,proc);origConnect.call(proc,sink);origConnect.call(sink,ctx.destination);
    cap.proc=proc;cap.sink=sink;cap.ctx=ctx;
   }
   cap.chunks=[];cap.frames=0;cap.peak=0;cap.sumSq=0;cap.clip=0;cap.recording=true;cap.sampleRate=ctx.sampleRate;
   return true;
  };
  window.__OD_CAP_STAMP__=()=>({recording:cap.recording,frames:cap.frames,seconds:+(cap.frames/(cap.sampleRate||1)).toFixed(2),
   peak:+cap.peak.toFixed(4),rms:cap.frames?+Math.sqrt(cap.sumSq/cap.frames).toFixed(4):0,clip:cap.clip,sampleRate:cap.sampleRate});
  window.__OD_CAP_STOP__=()=>{
   cap.recording=false;const sr=cap.sampleRate||ctx.sampleRate,total=cap.chunks.reduce((n,c)=>n+c.length,0);
   const buf=new ArrayBuffer(44+total*2),v=new DataView(buf);
   const str=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
   str(0,'RIFF');v.setUint32(4,36+total*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);
   v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);
   v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,total*2,true);
   let off=44;for(const c of cap.chunks)for(let i=0;i<c.length;i++){const x=Math.max(-1,Math.min(1,c[i]));v.setInt16(off,Math.round(x*32767),true);off+=2}
   const bytes=new Uint8Array(buf);let bin='';const step=0x8000;for(let i=0;i<bytes.length;i+=step)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+step));
   return {wavBase64:btoa(bin),sampleRate:sr,frames:total,seconds:+(total/sr).toFixed(2),peak:+cap.peak.toFixed(4),rms:total?+Math.sqrt(cap.sumSq/total).toFixed(4):0,clip:cap.clip};
  };
  const paramTargets=new WeakMap();
  const origSet=AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime=function(v,t,tc){paramTargets.set(this,v);if(this.__ownerId!==undefined){
    const m=T.audio.gains.find(g=>g.id===this.__ownerId);if(m){m.value=v;m.lastTime=t}
   }T.audio.setTargets.push({v,t,tc});if(T.audio.setTargets.length>6000)T.audio.setTargets.splice(0,3000);return origSet.call(this,v,t,tc)};
  const origSetVal=AudioParam.prototype.setValueAtTime;
  AudioParam.prototype.setValueAtTime=function(v,t){T.audio.notes.push({v,t});if(T.audio.notes.length>6000)T.audio.notes.splice(0,3000);return origSetVal.call(this,v,t)};
  T.audio.edges=edges;T.audio.tagNode=tag;T.audio.paramTarget=p=>paramTargets.get(p);
 }
 window.__AUDIO_SUMMARY__=()=>{
  const A=T.audio,edges=A.edges||[];
  const nodeOf=id=>A.nodes.get(id);
  // 声道拓扑：compressor <- master(总音量) <- out <- [music, motor, world, ui]（按创建顺序）。
  const compEdge=edges.find(e=>e.kind==='DynamicsCompressorNode'&&e.toKind==='AudioDestinationNode');
  const compId=compEdge?compEdge.from:null;
  const masterEdge=compId?edges.find(e=>e.to===compId&&e.kind==='GainNode'):null;
  const masterId=masterEdge?masterEdge.from:null;
  const outEdge=masterId?edges.filter(e=>e.to===masterId&&e.kind==='GainNode').sort((a,b)=>b.from-a.from)[0]:null;
  const outId=outEdge?outEdge.from:null;
  const chIds=outId?[...new Set(edges.filter(e=>e.to===outId&&e.kind==='GainNode').map(e=>e.from))].sort((a,b)=>a-b):[];
  const chNames=['music','motor','world','ui'],channelId={},channelById={};
  chIds.forEach((id,i)=>{if(chNames[i]){channelId[chNames[i]]=id;channelById[id]=chNames[i]}});
  const gainVal=id=>{const g=A.gains.find(x=>x.id===id),n=nodeOf(id);if(g&&g.lastTime!==undefined)return Number(Number(g.value).toFixed(5));const v=n&&n.gain?n.gain.value:g&&g.value;return typeof v==='number'?Number(v.toFixed(5)):null};
  const incomingOf=id=>edges.filter(e=>e.to===id);
  // 江风增益：当前 world 声道下的增益，其上游为 480Hz 带通滤波器（不匹配旧场景遗留节点）。
  let river=null;
  if(channelId.world)for(const e of incomingOf(channelId.world).filter(x=>x.kind==='GainNode')){
    if(incomingOf(e.from).some(x=>x.kind==='BiquadFilterNode'&&x.type==='bandpass'&&Math.abs(x.freq-480)<1)){river=A.gains.find(g=>g.id===e.from);break}
  }
  // 隧道回声增益：当前 motor 声道下的增益，上游为低通滤波器且其上游存在 DelayNode。
  let echo=null;
  if(channelId.motor)for(const e of incomingOf(channelId.motor).filter(x=>x.kind==='GainNode')){
    if(incomingOf(e.from).some(x=>x.kind==='BiquadFilterNode'&&x.type==='lowpass'&&incomingOf(x.from).some(d=>d.kind==='DelayNode'))){echo=A.gains.find(g=>g.id===e.from);break}
  }
  const channels=chIds.length===4?{master:gainVal(masterId),out:gainVal(outId),music:gainVal(chIds[0]),motor:gainVal(chIds[1]),world:gainVal(chIds[2]),ui:gainVal(chIds[3])}:null;
  // 从每个活动声源沿连线可达的声道。
  const adj=new Map();
  for(const e of edges){if(!adj.has(e.from))adj.set(e.from,[]);adj.get(e.from).push(e.to)}
  const reachChannels=n=>{
    const seen=new Set([n]),q=[n],out=new Set();
    while(q.length){for(const to of adj.get(q.shift())||[]){if(channelById[to])out.add(channelById[to]);if(!seen.has(to)){seen.add(to);q.push(to)}}}
    return [...out].sort();
  };
  const paramVal=p=>{const t=A.paramTarget?A.paramTarget(p):undefined;return t!==undefined?t:p.value};
  const live=[...A.sources].map(n=>{
    const m=A.tagNode?A.tagNode(n):{id:-1,kind:n.constructor.name},osc=m.kind==='OscillatorNode';
    return {id:m.id,kind:m.kind,type:osc?n.type:null,freq:n.frequency?Number(Number(paramVal(n.frequency)).toFixed(2)):null,
      channels:reachChannels(m.id)};
  });
  const liveByKind={};for(const s of live){const k=s.kind==='OscillatorNode'?'osc:'+(s.type||'?'):'buffer';liveByKind[k]=(liveByKind[k]||0)+1}
  // 接到环境声道的各分支增益与滤波器实时状态（江风/雨/路噪/漂移轮胎/风声）。
  const worldBranches=[];
  if(channelId.world)for(const e of edges.filter(x=>x.to===channelId.world&&x.kind==='GainNode')){
    const fEdge=edges.find(x=>x.to===e.from&&x.kind==='BiquadFilterNode');
    const fNode=fEdge?nodeOf(fEdge.from):null;
    const srcEdge=fEdge?edges.find(x=>x.to===fEdge.from):null;
    worldBranches.push({gainId:e.from,value:gainVal(e.from),filterType:fNode?fNode.type:null,
      filterFreq:fNode?Number(paramVal(fNode.frequency).toFixed(2)):null,filterQ:fNode?Number(paramVal(fNode.Q).toFixed(3)):null,
      sourceKind:srcEdge?srcEdge.kind:null});
  }
  // 机身滤波：当前活动引擎主振荡器直接接入的低通滤波器（与转子/低频层共用）。
  let bodyFilter=null;
  const liveIds=new Set(live.map(x=>x.id));
  const bodyEdge=edges.filter(e=>e.kind==='OscillatorNode'&&e.toKind==='BiquadFilterNode'&&liveIds.has(e.from))
   .find(e=>{const n=nodeOf(e.to);return n&&n.type==='lowpass'});
  const bodyNode=bodyEdge?nodeOf(bodyEdge.to):null;
  if(bodyNode)bodyFilter={id:bodyEdge.to,freq:Number(paramVal(bodyNode.frequency).toFixed(2)),q:Number(paramVal(bodyNode.Q).toFixed(3))};
  // 低频层：非主振荡器的正弦半频振荡器经增益送入同一机身低通滤波器，记录其增益目标。
  let subGain=null,subToBody=false;
  if(bodyNode&&bodyEdge){
   const core=live.find(x=>x.kind==='OscillatorNode'&&x.id===bodyEdge.from);
   if(core){
    for(const src of live){
     if(src.kind!=='OscillatorNode'||src.id===core.id||src.type!=='sine')continue;
     if(Math.abs(src.freq-core.freq/2)>Math.max(2,core.freq*.04))continue;
     const gEdge=edges.find(e=>e.from===src.id&&e.toKind==='GainNode');
     if(gEdge&&edges.some(e=>e.from===gEdge.to&&e.to===bodyEdge.to)){
      subGain=gainVal(gEdge.to);subToBody=true;break;
     }
    }
   }
  }
  return {liveSources:A.sources.size,maxSources:A.maxSources,gainCount:A.gains.length,
   startedTotal:A.startedTotal,stoppedTotal:A.stoppedTotal,
   ctxState:A.ctx?A.ctx.state:null,ctxTime:A.ctx?Number(A.ctx.currentTime.toFixed(2)):null,
   channels,live,liveByKind,worldBranches,bodyFilter,subGain,subToBody,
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
async function newPage(browser,{viewport,loggedIn=false,offline=false,fileUrl=false,seedSave=null,html=null,rawHtml=false,sdkHeader=SDK_HEADER}){
 const pageHtml=rawHtml?html:(html?instrumentHtml(html):INSTRUMENTED_HTML);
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
  if(u.hostname==='game.invalid')return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:pageHtml});
  if(u.hostname==='cdn.jsdelivr.net'&&!offline)return r.fulfill({status:200,contentType:'application/javascript',body:sdkHeader});
  return r.abort();
 });
 if(fileUrl){
  await page.route('file://**',r=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:pageHtml}));
  await page.goto('file:///Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html',{waitUntil:'domcontentloaded'});
 }else{
  await page.goto('https://game.invalid/',{waitUntil:'domcontentloaded'});
 }
 await page.waitForFunction(rawHtml?()=>!document.getElementById('start').hidden:()=>!document.getElementById('start').hidden&&!!window.__OD_PROBE,null,{timeout:20000});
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
module.exports={ROOT,HTML_PATH,BASE_HTML,INSTRUMENTED_HTML,instrumentHtml,INIT_SCRIPT,SDK_HEADER,launch,newPage,hitInfo,probe,step,audio,frames};
