// D5 星环天际距离参照 + D6 熔芯裂谷熔岩配色：桌面 Chrome + Playwright 合并浏览器验收。
// 离线 game.invalid + 模拟 SDK + 合成存档；真实连续驾驶与 [探针] 注入位置严格区分。
// 基线 01d6db4 与当前源码同条件性能对比；不读写真实账号与云存档，不构建/提交/推送/部署。
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = '/tmp/d5-d6-baseline-overdrive.html';
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d5-d6');
const BASELINE_SHA = '7980504ca031a89e4faa08a795ff601cbcde1f58c32bbd3d132f3df058c6b1a6';
const SYNTH = { token: 'SYNTH-D5D6-10007', no: 10007, user: 'd5_d6_scene' };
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
   phase,courseId:course.id,courseIndex:courses.findIndex(c=>c.id===course.id),courseName:course.name,code:course.code||null,L,LAPS,
   view,reduced:!!reduced.matches,scale3D,W,H,touch:!!touch,immersive:!!immersive,
   hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2),finish:+hero.finish.toFixed(2)},
   elapsed:+elapsed.toFixed(3),rank,cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
   carsRaw:cars.map(c=>[c.id,c.d,c.x]),difficulty,climate:selections.get(course.id),weather:weather.mode,
   trial:!!trial,activeTrialRule,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,daily:!!dailyRun,
   chapterRun:chapterRun?{id:chapterRun.id,linkDone:chapterRun.linkDone,outcome:chapterRun.outcome}:null,
   elimination:elimination?{round:elimination.round,active:elimination.active.size,result:elimination.result}:null,
   pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
   checkpoint:checkpointRun?{config:checkpointRun.config,points:checkpointRun.points,remaining:checkpointRun.remaining,bonus:checkpointRun.bonus,next:checkpointRun.next,result:checkpointRun.result}:null,
   keys:[...keys],held:[...held.entries()],downCodes:[...downCodes],steering:[...steeringPointers.keys()],
   drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
   surface:pavements[course.id==='ice'?2:3].ranges,
   iceStart:pavements[2].ranges[0][0],
   orbitOffsets:orbitRingOffsets(),lavaTint:lavaTint('#ff4404','#d88727'),
   aiBrake:cars.filter(c=>c.id).map(c=>clamp(abs(c.steer)*1.5-.72)),
   turnCue:turnAhead(),
   traceLen:trace.length,trialBestTime:trialBest?+trialBest.time.toFixed(3):null,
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
 driveBatch(n=3){for(let i=0;i<n;i++)update(1/60);const s=this.state();
  return {phase:s.phase,d:s.hero.d,x:s.hero.x,v:s.hero.v,k:this.steerHint().k,L:s.L,elapsed:s.elapsed,impacts:s.drive.impacts,carsRaw:s.carsRaw}},
 steerHint(){
  const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k;
  let dir=Math.abs(kNow)>.0045?Math.sign(kNow):Math.abs(k)>.0028?Math.sign(k):hero.x>1.6?-1:hero.x<-1.6?1:0;
  return {dir,d:hero.d,x:hero.x,v:hero.v,k,kNow,phase,elapsed};
 },
 setView(v){view=v;dirty=true;return view},
 setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});dirty=true;return reduced.matches},
 setScale(v){scale3D=v;resize();dirty=true;return scale3D},
 home(){home()},
 background(){Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));pause();return document.hidden},
 foreground(){Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));return document.hidden},
 // 在当前真实驾驶位置对场景网格做只读重建与像素测量；仅重建上传数组，不改变赛况/位置。
 sceneMeasure(kind){
  camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{
   cursor=0;scenicDetails();upload(true);const feat=uploads.pop();
   cursor=0;landmarks();upload(true);const scene=uploads.pop();
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   const center=track.filter((_,i)=>i%3===0).map(({p,r,u,f},j)=>({p,r,u,f,d:j*3}));
   const colorOf=(arr,i)=>arr.slice(i+6,i+9).map(x=>Math.round(x*255)).join(',');
   const isOrbit=kind==='orbit';
   const ringColors=new Set(['69,38,113','206,145,255','66,235,255','167,137,255']);
   const amberColors=new Set(['216,135,39','230,161,73']);
   const anchors=isOrbit?[90,L*.42,L*.79].flatMap(s=>orbitRingOffsets().map(o=>s+o)):null;
   const all=[];
   for(const [arr,src] of [[feat,'feat'],[scene,'scene']])
    for(let i=0;i<arr.length;i+=13)all.push({v:arr.slice(i,i+3),col:colorOf(arr,i),src});
   const legacy=kind==='ice'?'80,190,210':kind==='mesa'?'165,87,61':null;
   const target=v=>isOrbit?ringColors.has(v.col):legacy?v.col===legacy:amberColors.has(v.col);
   let onScreen=0,featureColor=0,sceneFeatureColor=0,clearanceViolations=0,hudOverlap=0,roadOverlap=0,roadOcclusion=0,otherRoadOcclusion=0;
   let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,anchorErr=0;
   const hudImg=ctx.getImageData(0,0,hud.width,hud.height).data;
   const sx=hud.width/W,sy=hud.height/H;
   const blank=()=>({onScreen:0,featureColor:0,minAbsX:Infinity,maxAbsX:-Infinity,
     minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,sumX:0,sumY:0});
   const groups={},worldGroups={};
   if(isOrbit)for(let g=0;g<3;g++)for(let r=0;r<3;r++){
     groups['g'+g+'r'+r]=blank();worldGroups['g'+g+'r'+r]=blank();
   }else for(const key of ['l200','l450','l800','l1100']){groups[key]=blank();worldGroups[key]=blank()}
   for(const {v,col,src} of all){
    const isTarget=target({col});
    let nearest=null,dist=Infinity;
    for(const t of center){const dd=Math.hypot(v[0]-t.p[0],v[2]-t.p[2]);if(dd<dist){dist=dd;nearest=t}}
    const rel=v.map((x,j)=>x-nearest.p[j]);
    const x=rel.reduce((a,z,j)=>a+z*nearest.r[j],0),y=rel.reduce((a,z,j)=>a+z*nearest.u[j],0);
    if(Math.abs(x)<10.1&&y>-.5&&y<5.5)clearanceViolations++;
    const key=isOrbit?(a=>a>=0?'g'+Math.floor(a/3)+'r'+(a%3):null)(anchors.findIndex(d=>Math.abs(nearest.d-d)<6)):
      (nearest.d<300?'l200':nearest.d<600?'l450':nearest.d<950?'l800':nearest.d<1300?'l1100':null);
    if(isOrbit&&key){const ae=Math.min(...anchors.map(d=>Math.hypot(...v.map((z,j)=>z-point(at(d),14,0)[j]))));
     if(ae<anchorErr||anchorErr===0)anchorErr=ae}
    if(key){const o=worldGroups[key];o.onScreen++;o.minAbsX=Math.min(o.minAbsX,Math.abs(x));o.maxAbsX=Math.max(o.maxAbsX,Math.abs(x));
     if(isTarget)o.featureColor++}
    const q=proj(v);
    if(!(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H))continue;
    onScreen++;if(isTarget){if(src==='feat')featureColor++;else sceneFeatureColor++}
    minX=Math.min(minX,q.x);maxX=Math.max(maxX,q.x);minY=Math.min(minY,q.y);maxY=Math.max(maxY,q.y);
    // 局部道路行驶面投影（沿前后各 6 m 的路面四边形），避免弯道路带自交与切线带误判
    const poly=[proj(point(nearest,-10,0,-6)),proj(point(nearest,10,0,-6)),
      proj(point(nearest,10,0,6)),proj(point(nearest,-10,0,6))];
    const Cp=proj(point(nearest,0,0,0));
    let signs=0;
    for(let k=0;k<4;k++){
      const a=poly[k],b=poly[(k+1)%4];
      const cross=(b.x-a.x)*(q.y-a.y)-(b.y-a.y)*(q.x-a.x);
      if(cross>1e-6)signs|=1;else if(cross<-1e-6)signs|=2;
    }
    if(signs===1||signs===2){
     if(isTarget){roadOverlap++;if(q.z<Cp.z-1)roadOcclusion++}
     else if(q.z<Cp.z-1)otherRoadOcclusion++;
    }
    const px=Math.min(hud.width-1,Math.max(0,Math.round(q.x*sx))),py=Math.min(hud.height-1,Math.max(0,Math.round(q.y*sy)));
    if(isTarget&&hudImg[(py*hud.width+px)*4+3]>24)hudOverlap++;
    if(key){const o=groups[key];o.onScreen++;o.sumX+=q.x;o.sumY+=q.y;
     o.minAbsX=Math.min(o.minAbsX,Math.abs(x));o.maxAbsX=Math.max(o.maxAbsX,Math.abs(x));
     o.minX=Math.min(o.minX,q.x);o.maxX=Math.max(o.maxX,q.x);o.minY=Math.min(o.minY,q.y);o.maxY=Math.max(o.maxY,q.y);
     if(isTarget)o.featureColor++}
   }
   for(const g of [groups,worldGroups])for(const [k,o] of Object.entries(g)){
    for(const f of ['minX','minY','minAbsX'])if(o[f]===Infinity)o[f]=null;
    for(const f of ['maxX','maxY','maxAbsX'])if(o[f]===-Infinity)o[f]=null;
    if(o.onScreen){o.cx=Math.round(o.sumX/o.onScreen);o.cy=Math.round(o.sumY/o.onScreen)}
    delete o.sumX;delete o.sumY;
   }
   const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
   const px=new Uint8Array(w*h*4);
   gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,px);
   const pxs=w/W,pys=h/H;
   let lum=0,dark=0,bright=0,cyan=0,purple=0,amber=0,amberL=0,gold=0,goldL=0,red=0,redL=0,maxL=0,n=0;
   for(let i=0;i<px.length;i+=4){
    const r=px[i],g=px[i+1],b=px[i+2],v=.2126*r+.7152*g+.0722*b;
    lum+=v;n++;maxL=Math.max(maxL,v);if(r<12&&g<12&&b<12)dark++;if(r>245&&g>245&&b>245)bright++;
    if(b>110&&g>105&&r<150&&b>r+40&&g>r+30)cyan++;
    if(r>110&&b>150&&g<r-30)purple++;
    if(r>=120&&r<=235&&g>=80&&g<=185&&b<=95&&r>g*1.25&&g>b*1.8){amber++;amberL+=v}
    if(r>235&&g>165&&g<225&&b<130){gold++;goldL+=v}
    if(r>150&&g<70&&b<95&&r>g*2.3&&r>b*2.0){red++;redL+=v}
   }
   // 玩家与 AI 车辆投影框内的刹车灯红色像素
   const boxes=[];
   for(const c of cars){
    const q=proj(point(at(c.d),c.x,.6,0));
    if(!(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H))continue;
    const cx=Math.round(q.x*pxs),cy=Math.round(h-q.y*pys);
    const bw=Math.max(24,Math.min(90,Math.round(70*pxs))),bh=Math.max(18,Math.min(70,Math.round(50*pys)));
    let count=0;
    for(let yy=Math.max(0,cy-bh);yy<Math.min(h,cy+bh);yy++)for(let xx=Math.max(0,cx-bw);xx<Math.min(w,cx+bw);xx++){
     const i=(yy*w+xx)*4,r=px[i],g=px[i+1],b=px[i+2];
     if(r>150&&g<70&&b<95&&r>g*2.3&&r>b*2.0)count++;
    }
    boxes.push({id:c.id,d:+c.d.toFixed(1),redPx:count});
   }
   let hudGold=0,hudGoldL=0;
   for(let i=0;i<hudImg.length;i+=4){
    const r=hudImg[i],g=hudImg[i+1],b=hudImg[i+2],a=hudImg[i+3];
    if(a>24&&r>235&&g>170&&b<130){hudGold++;hudGoldL+=.2126*r+.7152*g+.0722*b}
   }
   const layerOrder=[...document.querySelectorAll('canvas')].map(c=>c.id);
   return {mode:'scene-measure',kind,W,H,d:+hero.d.toFixed(1),frac:+(hero.d/L).toFixed(4),view,reduced:!!reduced.matches,weather:weather.mode,
    feature:{vertices:feat.length/13,sceneVertices:scene.length/13,onScreen,featureColor,sceneFeatureColor,clearanceViolations,
     roadOverlap,roadOcclusion,otherRoadOcclusion,hudOverlap,anchorVertices:anchors?anchors.length:null,anchorErr:isOrbit?+anchorErr.toFixed(4):null,
     minX:onScreen?Math.round(minX):null,maxX:onScreen?Math.round(maxX):null,minY:onScreen?Math.round(minY):null,maxY:onScreen?Math.round(maxY):null,groups,worldGroups},
    frame:{meanLum:+(lum/n).toFixed(2),maxLum:+maxL.toFixed(1),darkPx:dark,brightPx:bright,cyanPx:cyan,purplePx:purple,
     amberPx:amber,amberMeanLum:amber?+(amberL/amber).toFixed(1):null,
     goldPx:gold,goldMeanLum:gold?+(goldL/gold).toFixed(1):null,
     redPx:red,redMeanLum:red?+(redL/red).toFixed(1):null,brakeBoxes:boxes,px:n},
    hud:{goldCuePx:hudGold,goldCueMeanLum:hudGold?+(hudGoldL/hudGold).toFixed(1):null,text:this.hud()},
    layerOrder,glError:gl.getError(),shaderStatus:JSON.parse(JSON.stringify(window.__glShaderStats||{})),
    hudCanvasOnTop:layerOrder.indexOf('hud')>layerOrder.indexOf('scene')};
  }finally{gl.bufferData=orig;cursor=0}
 },
 // [探针] 注入位置：仅用于条件矩阵，不代表真实连续驾驶。
 place(courseIndex,d,climate,viewVal,red,brakeState){
  loadCourse(courseIndex);selections.set(course.id,climate||'clear');resetRace();phase='race';controls();
  hero.d=d;hero.x=0;hero.v=72;view=viewVal;elapsed=40;
  Object.defineProperty(reduced,'matches',{value:!!red,configurable:true});dirty=true;
  if(brakeState){keys.add('brake');for(let i=0;i<14;i++)update(1/60);keys.delete('brake')}
  return this.sceneMeasure(courseIndex===2?'ice':courseIndex===3?'mesa':courseIndex===4?'orbit':'rift');
 },
 resetHome(){loadCourse(0);resetRace();home();return courseIndex},
 ringAnchors(){const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{cursor=0;scenicDetails();upload(true);const d=uploads.pop();
   const ringVerts=[];for(let i=0;i<d.length;i+=13)
    if(d.slice(i+6,i+9).map(x=>Math.round(x*255)).join(',')==='69,38,113')ringVerts.push(d.slice(i,i+3));
   const anchors=[90,L*.42,L*.79].flatMap(s=>orbitRingOffsets().map(o=>s+o));
   return {offsets:orbitRingOffsets(),anchors:anchors.map(dd=>({d:+dd.toFixed(1),
    err:+Math.min(...ringVerts.map(p=>Math.hypot(...p.map((v,j)=>v-point(at(dd),14,0)[j])))).toFixed(4)}))};
  }finally{gl.bufferData=orig;cursor=0}},
 meshCounts(){const uploads=[],orig=gl.bufferData;
  gl.bufferData=function(t,arr,usage){uploads.push(arr.length/13);return orig.call(this,t,arr,usage)};
  try{cursor=0;scenicDetails();upload(true);const detail=uploads.pop();
   cursor=0;landmarks();upload(true);const landmark=uploads.pop();
   return {rails:rails.count,road:road.count,detail,landmark,total:rails.count+road.count+detail+landmark};
  }finally{gl.bufferData=orig;cursor=0}},
 snapshot(){return Object.keys(localStorage).sort().map(k=>k+'='+localStorage.getItem(k)).join('\\n')},
 rpc(){return window.__rpcCalls||[]},
 compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
  cup:validCup(readBest(cupKey(3)),3),key1:trialKey(1),key2:trialKey(2),
  key1Weather:trialKey(1,'rain'),key2Weather:trialKey(2,'rain'),
  homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),chapterKey:chapterProgressKey,
  sampleStep,shelterBay:shelters.bay,iceRanges:pavements[2].ranges}},
 seasonIndices(){return {three:Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i)),
  six:Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i)),
  r1:clearRoute(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[])}},
 randomRouteNoFixed(){const g=generateCourse(0x4d534847);selectRoute(g);
  const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{cursor=0;routeLandmarks();upload(true);const all=uploads.pop();const colors=new Set();
   for(let i=0;i<all.length;i+=13)colors.add(all.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','));
   return {code:g.code,lantern:colors.has('255,243,173'),red:colors.has('201,83,67'),
    iceMarker:colors.has('80,190,210'),mesaContour:colors.has('165,87,61'),
    vertices:all.length/13,dCover:shelterAt(L*.6),exposure:bayTunnelExposure(L*.6)};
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
 randomRouteCheck(){
  const out={};
  for(const seed of [48,8]){
   const g=generateCourse(seed);selectRoute(g);
   const offsets=orbitRingOffsets(),tint=lavaTint('#ff4404','#d88727');
   const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,a,usage){uploads.push(Array.from(a));return orig.call(this,t,a,usage)};
   const colors=new Set();
   try{
    cursor=0;scenicDetails();upload(true);const d=uploads.pop();
    cursor=0;landmarks();upload(true);const l=uploads.pop();
    for(const a of [d,l])for(let i=0;i<a.length;i+=13)colors.add(a.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','));
    if(g.theme===4){
     const ringVerts=[];for(let i=0;i<d.length;i+=13)if(colorOfRing(d,i))ringVerts.push(d.slice(i,i+3));
     const anchors=[90,L*.42,L*.79].flatMap(s=>[0,24,48].map(o=>s+o));
     out.orbitAnchorHits=anchors.map(dd=>Math.min(...ringVerts.map(p=>Math.hypot(...p.map((v,j)=>v-point(at(dd),14,0)[j]))))<.01);
    }
    function colorOfRing(a,i){return a.slice(i+6,i+9).map(x=>Math.round(x*255)).join(',')==='69,38,113'}
    out['seed'+seed]={theme:g.theme,code:g.code,offsets,tint,amber:colors.has('216,135,39'),
     amber2:colors.has('230,161,73'),red:colors.has('255,80,10')||colors.has('255,89,12')||colors.has('255,72,10'),
     vertices:d.length/13+l.length/13};
   }finally{gl.bufferData=orig;cursor=0;loadCourse(0);resetRace()}
  }
  return out;
 },
 setChapterRaw(v){localStorage.setItem(chapterProgressKey,v);return localStorage.getItem(chapterProgressKey)},
 perfSetup(courseIndex,startD,startV,climate,viewVal){loadCourse(courseIndex);selections.set(course.id,climate||'clear');resetRace();phase='race';controls();
  scale3D=1;resize();hero.d=startD;hero.x=0;hero.v=startV;elapsed=0;view=viewVal||0;dirty=true;
  return {L,barriers:rails.count,road:road.count,scale3D,W,H,course:course.id}},
 perfFrame(n,mode){const times=[];
  for(let i=0;i<n;i++){
   keys.clear();
   if(hero.x>1.2)keys.add('left');else if(hero.x<-1.2)keys.add('right');
   hero.v=Math.min(hero.v+0.35,72);
   update(1/60);
   const t0=performance.now();render();telemetry();times.push(performance.now()-t0);
  }
  const s=times.slice().sort((a,b)=>a-b);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),
   mean:+(times.reduce((a,b)=>a+b,0)/times.length).toFixed(3),min:+s[0].toFixed(3),max:+s[s.length-1].toFixed(3),d:+hero.d.toFixed(1)}},
 perfSwitch(n){const a=[];for(let i=0;i<n;i++){const t0=performance.now();loadCourse(i%2?5:4);a.push(performance.now()-t0)}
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
    if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'd5_d6_scene' } };
    if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
    if (name === 'claim_entry') return { data: { token: 'local-d5d6-token' } };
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
    'nightshift-daily-player': 'D5D6-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-d5d6-1', challenge_id: 1, created_at: Date.now() }]),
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
async function setReducedMedia(cdp, reduced) {
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
  });
}

// 真实键盘连续驾驶，按路程阈值采样新增场景；thresholds 为绝对米数。
async function driveScene(page, { kind, thresholds, shotDir, tag, view }) {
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
    for (let i = 0; i < 2400; i++) {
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
      // 熔芯采样点附近给真实刹车输入，让刹车灯出现在实际驾驶画面中。
      const brakeSample = kind === 'rift' && thresholds.some(t => info.d >= t - 8 && info.d <= t + 4);
      if (brakeSample) await setBrake(true);
      await setDir(want);
      if (!nitroOn && info.d > 80 && !nearest && !brakeSample) { await page.keyboard.down('Space'); nitroOn = true; }
      info = await ev(page, 'driveBatch', 2);
      for (let t = 0; t < thresholds.length; t++) {
        const d = thresholds[t], key = String(d);
        if (!fired.has(key) && info.d >= d) {
          fired.add(key);
          const m = await ev(page, 'sceneMeasure', kind);
          let shot = null;
          if (shotDir) {
            shot = path.join(shotDir, `d${kind === 'orbit' ? '5' : '6'}-${tag}-${view}-${d}.png`);
            await page.screenshot({ path: shot });
          }
          samples.push({ d, savedShot: shot, measure: m });
        }
      }
      if (fired.size >= thresholds.length && info.d > Math.max(...thresholds) + 25) break;
    }
  } finally {
    for (const d of pressed) await page.keyboard.up(d);
    await setBrake(false);
    if (nitroOn) await page.keyboard.up('Space');
  }
  return { state: await st(page), samples };
}

const ORBIT_THRESHOLDS = [60, 122, 146, 1020, 1088, 1112, 1950, 2018, 2042];
const RIFT_THRESHOLDS = [80, 160, 300, 440, 620, 840, 1000];
const ORBIT_CONDITIONS = [
  { name: '晴-跟车', climate: 'clear', view: 0, reduced: false },
  { name: '星-车头', climate: 'stars', view: 1, reduced: false },
  { name: '晴-跟车-减少动态效果', climate: 'clear', view: 0, reduced: true },
];
const RIFT_CONDITIONS = [
  { name: '晴-跟车', climate: 'clear', view: 0, reduced: false },
  { name: '灰-车头', climate: 'ash', view: 1, reduced: false },
  { name: '晴-跟车-减少动态效果', climate: 'clear', view: 0, reduced: true },
];

async function verifyCourseDriving(browser, kind, opts) {
  const shotDir = opts.shots ? path.join(OUT, kind === 'orbit' ? 'd5-real-driving' : 'd6-real-driving') : null;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const thresholds = kind === 'orbit' ? ORBIT_THRESHOLDS : RIFT_THRESHOLDS;
  const conditions = kind === 'orbit' ? ORBIT_CONDITIONS : RIFT_CONDITIONS;
  const courseIndex = kind === 'orbit' ? 4 : 5;
  const driveLog = [];
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      for (const cond of conditions) {
        const tag = `${vp.name}-${loggedIn ? 'login' : 'guest'}-${cond.name}`;
        console.log(`[D${kind === 'orbit' ? '5' : '6'} 真实驾驶 ${tag}]`);
        const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
        try {
          await setReducedMedia(cdp, cond.reduced);
          for (let guard = 0; guard < 10; guard++) {
            const cur = await st(page);
            if (cur.courseIndex === courseIndex) break;
            await clickReal(page, cdp, vp, '#next');
          }
          if (!await selectWeather(page, cdp, vp, cond.climate)) throw new Error(`真实天气按钮未切到 ${cond.climate}`);
          const saveSnap = await ev(page, 'snapshot');
          const base = baseSave(loggedIn);
          await clickReal(page, cdp, vp, '#start');
          await ev(page, 'countdown');
          if (cond.view === 1) await clickReal(page, cdp, vp, '#view');
          const started = await st(page);
          const okBoot = started.courseId === kind && started.courseIndex === courseIndex &&
            started.weather === cond.climate && started.view === cond.view &&
            started.reduced === cond.reduced && !started.trial && !started.cup && !started.daily && !started.chapterRun &&
            started.L === (kind === 'orbit' ? 2514 : 2670) && started.cars === 6 &&
            started.orbitOffsets.join(',') === '0,32,56' &&
            started.lavaTint === (kind === 'rift' ? '#d88727' : '#ff4404');
          add(`${tag} 真实入口与天气/视角/动态效果设置正确`, okBoot,
            { loggedIn: started.loggedIn, course: started.courseId, L: started.L, weather: started.weather,
              view: started.view, reduced: started.reduced, offsets: started.orbitOffsets, tint: started.lavaTint }, '真实按钮+CDP媒体仿真');
          const viewName = cond.view === 1 ? 'hood' : 'chase';
          const run = await driveScene(page, { kind, thresholds, shotDir, tag, view: viewName });
          driveLog.push({ tag, course: started.courseId, climate: cond.climate, view: cond.view, reduced: cond.reduced,
            state: run.state, samples: run.samples.map(s => ({ d: s.d, savedShot: s.savedShot, measure: s.measure })) });
          const complete = run.samples.length === thresholds.length;
          add(`${tag} ${thresholds.length} 个关键位置真实驾驶采样齐全`, complete,
            { got: run.samples.map(s => s.d), heroD: run.state.hero.d, phase: run.state.phase }, '真实键盘连续驾驶');
          const ss = run.samples;
          const allOnTop = ss.every(s => s.measure.hudCanvasOnTop && s.measure.layerOrder.indexOf('hud') > s.measure.layerOrder.indexOf('scene'));
          const noGlitch = ss.every(s => s.measure.glError === 0 && s.measure.shaderStatus.linkFailures === 0 &&
            s.measure.shaderStatus.linked === s.measure.shaderStatus.programs &&
            s.measure.frame.meanLum > 18 && s.measure.frame.meanLum < 235 &&
            s.measure.frame.brightPx < s.measure.frame.px * .12 && s.measure.frame.darkPx < s.measure.frame.px * .02);
          // 每采样点均检查净空/道路遮挡/GL/亮度；目标特征可见性在各组接近点聚合检查
          // （驶过该组最后一环时环在镜头后方，画面中无该组网格属正常物理现象）。
          const safetyOk = m => m.feature.clearanceViolations === 0 && m.hudCanvasOnTop &&
            m.feature.roadOcclusion === 0 &&
            m.glError === 0 && m.shaderStatus.linkFailures === 0 &&
            m.shaderStatus.linked === m.shaderStatus.programs &&
            m.frame.meanLum > 18 && m.frame.meanLum < 235 &&
            m.frame.brightPx < m.frame.px * .12 && m.frame.darkPx < m.frame.px * .02 &&
            (kind === 'orbit' ? m.frame.purplePx + m.frame.cyanPx >= 40 : m.frame.amberPx >= 20);
          const noIntrusion = ss.every(s => safetyOk(s.measure));
          const targetVisible = n => ss.filter(s => s.measure.feature.featureColor + s.measure.feature.sceneFeatureColor > 0).length >= n;
          if (kind === 'orbit') {
            const groupsOk = [0, 1, 2].every(g => [0, 1, 2].every(r => {
              const key = `g${g}r${r}`;
              return ss.some(s => (s.measure.feature.groups[key]?.onScreen || 0) > 0 &&
                (s.measure.feature.groups[key]?.featureColor || 0) > 0);
            }));
            const approachOk = [60, 1020, 1950].every(d => {
              const s = ss.find(x => x.d === d);
              return s && s.measure.feature.featureColor > 0 && s.measure.feature.sceneFeatureColor > 0;
            });
            const sepOk = ss.some(s => {
              const g = s.measure.feature.groups;
              return ['g0r0', 'g0r1', 'g0r2'].every(k => (g[k]?.onScreen || 0) > 4) &&
                Math.abs(g.g0r1.cy - g.g0r0.cy) + Math.abs(g.g0r1.cx - g.g0r0.cx) >= 8 &&
                Math.abs(g.g0r2.cy - g.g0r1.cy) + Math.abs(g.g0r2.cx - g.g0r1.cx) >= 8;
            });
            add(`${tag} 三组 32/24 m 光环距离参照可辨且无遮挡`,
              groupsOk && approachOk && sepOk && targetVisible(6) && allOnTop && noGlitch && noIntrusion,
              { groupHits: Object.keys(ss[0]?.measure.feature.groups || {}).filter(k => ss.some(s => s.measure.feature.groups[k]?.onScreen > 0)),
                approachOk, sepOk, visibleSamples: ss.filter(s => s.measure.feature.featureColor + s.measure.feature.sceneFeatureColor > 0).length,
                purple: ss.map(s => s.measure.frame.purplePx), cyan: ss.map(s => s.measure.frame.cyanPx),
                hudOverlap: ss.map(s => s.measure.feature.hudOverlap), roadOcclusion: ss.map(s => s.measure.feature.roadOcclusion) },
              '真实驾驶+只读网格/像素测量');
          } else {
            const brakeSamples = ss.filter(s => s.measure.frame.brakeBoxes.some(b => b.redPx > 0));
            const aiBrakeSamples = ss.filter(s => s.measure.frame.brakeBoxes.some(b => b.id > 0 && b.redPx > 0));
            const amberWithBrake = brakeSamples.filter(s => s.measure.frame.amberPx > 0);
            const cueSamples = ss.filter(s => s.measure.hud.text.join(' ').includes('急弯'));
            // 车头视角按设计不渲染本车尾部，故仅在跟车视角断言刹车灯像素。
            const brkOk = cond.view === 0 ? brakeSamples.length >= 3 && amberWithBrake.length >= 3 :
              ss.filter(s => s.measure.frame.amberPx >= 20).length >= 3;
            const cueOk = cueSamples.length >= 1 && cueSamples.every(s => s.measure.hud.goldCuePx > 0);
            const lumOk = ss.every(s => s.measure.frame.amberMeanLum !== null &&
              (s.measure.frame.goldMeanLum === null || s.measure.frame.goldMeanLum - s.measure.frame.amberMeanLum > 10));
            add(`${tag} 琥珀熔岩与刹车灯/急弯警示可区分、不刺眼且不遮挡道路`,
              brkOk && cueOk && lumOk && targetVisible(4) && allOnTop && noGlitch && noIntrusion,
              { view: cond.view, brakeSamples: brakeSamples.length, aiBrakeSamples: aiBrakeSamples.length,
                amberWithBrake: amberWithBrake.length, cueSamples: cueSamples.length,
                visibleSamples: ss.filter(s => s.measure.feature.featureColor + s.measure.feature.sceneFeatureColor > 0).length,
                amberLum: ss.map(s => s.measure.frame.amberMeanLum), goldLum: ss.map(s => s.measure.frame.goldMeanLum),
                hudGold: ss.map(s => s.measure.hud.goldCuePx), bright: ss.map(s => s.measure.frame.brightPx),
                hudOverlap: ss.map(s => s.measure.feature.hudOverlap), roadOcclusion: ss.map(s => s.measure.feature.roadOcclusion) },
              '真实驾驶+只读网格/像素测量');
          }
          const after = await st(page);
          const afterSnap = await ev(page, 'snapshot');
          const diff = [...new Set([...saveSnap.split('\n'), ...afterSnap.split('\n')])]
            .filter(l => l && !saveSnap.includes(l) || l && !afterSnap.includes(l));
          const rpcNames = (await ev(page, 'rpc')).map(c => c.name);
          const legacyOk = {
            career: after.careerRaw === base['nightshift-career-v1'],
            cup: after.cupRaw === base['nightshift-cup-v1-3'],
            daily: after.dailyRaw === base['nightshift-daily-player'],
            chapter: after.chapterRaw === null,
            snapshotUnchanged: afterSnap === saveSnap,
          };
          add(`${tag} 真实驾驶未污染旧存档且无云覆盖写入与脚本错误`,
            Object.values(legacyOk).every(Boolean) &&
            !rpcNames.some(c => CLOUD_OVERWRITE.includes(c)) &&
            blocked.length === 0 && errs.length === 0,
            { legacyOk, diff, rpc: rpcNames, blocked, errs }, '合成存档快照+模拟SDK');
        } finally { await ctx.close(); }
      }
    }
  }
  const name = kind === 'orbit' ? 'd5-orbit-drive-log.json' : 'd6-rift-drive-log.json';
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(driveLog, null, 2));
  return driveLog;
}

// [探针] 注入位置矩阵：正常/减少动态效果 × 两视角 × 天气 × 三视口。
async function verifyProbeMatrix(browser, kind) {
  const courseIndex = kind === 'orbit' ? 4 : 5;
  const climates = kind === 'orbit' ? ['clear', 'stars'] : ['clear', 'ash'];
  const obsDs = kind === 'orbit' ? [30, 990, 1920] : [140, 300, 440];
  const sweep = kind === 'orbit' ? [40, 60, 90, 122, 146, 1000, 1020, 1056, 1088, 1112, 1930, 1950, 1986, 2018, 2042] :
    [80, 140, 300, 440, 620, 840, 1000];
  const shotDir = path.join(OUT, kind === 'orbit' ? 'd5-probe-positions' : 'd6-probe-positions');
  fs.mkdirSync(shotDir, { recursive: true });
  const measureOk = m => m.feature.clearanceViolations === 0 && m.hudCanvasOnTop &&
    m.feature.featureColor > 0 && m.feature.sceneFeatureColor > 0 &&
    m.feature.roadOcclusion === 0 &&
    m.glError === 0 && m.shaderStatus.linkFailures === 0 &&
    m.shaderStatus.linked === m.shaderStatus.programs &&
    m.frame.meanLum > 18 && m.frame.meanLum < 235 &&
    m.frame.brightPx < m.frame.px * .12 && m.frame.darkPx < m.frame.px * .02 &&
    (kind === 'orbit' ? m.frame.purplePx + m.frame.cyanPx >= 40 : m.frame.amberPx >= 20);
  for (const vp of VIEWPORTS) {
    let count = 0, okCount = 0, sweepRows = [];
    for (const climate of climates) for (const view of [0, 1]) for (const red of [false, true]) {
      const { ctx, page } = await makePage(browser, vp, false);
      try {
        const ms = [];
        for (const d of obsDs) ms.push(await ev(page, 'place', courseIndex, d, climate, view, red, kind === 'rift'));
        count += ms.length;
        if (ms.every(measureOk)) okCount += ms.length;
        else for (const m of ms) if (!measureOk(m)) add(`${vp.name} [探针] ${kind} ${climate} v${view} reduced=${red} 观测点 ${m.d} 校验`, false, m, '[探针] 注入位置');
        const visibleOk = kind === 'orbit' ?
          ms.some(m => ['g0r0', 'g0r1', 'g0r2'].every(k => (m.feature.groups[k]?.onScreen || 0) > 0)) &&
          ms.some(m => ['g1r0', 'g1r1', 'g1r2'].every(k => (m.feature.groups[k]?.onScreen || 0) > 0)) &&
          ms.some(m => ['g2r0', 'g2r1', 'g2r2'].every(k => (m.feature.groups[k]?.onScreen || 0) > 0)) :
          ms.every(m => m.frame.amberPx >= 20 && m.hud.goldCuePx > 0) &&
          (view === 1 || ms.some(m => m.frame.brakeBoxes.some(b => b.redPx > 0)));
        count++;
        if (visibleOk) okCount++;
        else add(`${vp.name} [探针] ${kind} ${climate} v${view} reduced=${red} 目标可辨/刹车灯与熔岩区分`, false,
          { obsDs, groups: ms.map(m => m.feature.groups), brake: ms.map(m => m.frame.brakeBoxes), amber: ms.map(m => m.frame.amberPx) }, '[探针] 注入位置');
        if (climate === climates[0] && view === 0 && !red) {
          await page.screenshot({ path: path.join(shotDir, `probe-${vp.name}-${climate}-v${view}-${obsDs[0]}.png`) });
        }
      } finally { await ctx.close(); }
    }
    const { ctx, page } = await makePage(browser, vp, false);
    let geometryOk = null;
    try {
      for (const d of sweep) {
        const m = await ev(page, 'place', courseIndex, d, climates[0], 0, false, false);
        sweepRows.push({ d, feature: m.feature, frame: m.frame });
        count++;
        const baseOk = m.feature.clearanceViolations === 0 && m.hudCanvasOnTop &&
          m.glError === 0 && m.shaderStatus.linkFailures === 0 &&
          m.shaderStatus.linked === m.shaderStatus.programs &&
          m.frame.meanLum > 18 && m.frame.meanLum < 235 &&
          m.frame.brightPx < m.frame.px * .12 && m.frame.darkPx < m.frame.px * .02;
        if (baseOk) okCount++;
        else add(`${vp.name} [探针] ${kind} 距离扫掠 d=${d} 校验`, false, m, '[探针] 注入位置');
      }
      geometryOk = kind === 'orbit' ? await ev(page, 'ringAnchors') : null;
      if (kind === 'orbit') {
        count++;
        if (geometryOk && geometryOk.offsets.join(',') === '0,32,56' &&
          geometryOk.anchors.length === 9 && geometryOk.anchors.every(a => a.err < .01)) okCount++;
        else add(`${vp.name} [探针] 星环 9 组锚点 32/24 m 间距校验`, false, geometryOk, '[探针] 注入网格');
      }
    } finally { await ctx.close(); }
    add(`${vp.name} [探针] ${kind === 'orbit' ? '星环距离参照' : '熔芯熔岩配色'} 条件矩阵与距离扫掠全部通过`,
      okCount === count && count > 0,
      { okCount, count, obsDs, climates, views: [0, 1], reduced: [false, true], sweep,
        anchorCheck: kind === 'orbit' ? geometryOk : null }, '[探针] 注入位置');
  }
}

const median = arr => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
async function verifyPerformance(browser) {
  const baseSha = crypto.createHash('sha256').update(fs.readFileSync(BASELINE_HTML)).digest('hex');
  add('基线源码为 01d6db4 提交中的 overdrive.html', baseSha === BASELINE_SHA,
    { baselineSha: baseSha, expected: BASELINE_SHA }, 'git show 只读比对');
  const perf = { method: {
    browser: '桌面 Chrome 159 (Playwright channel=chrome, SwiftShader WebGL2)',
    network: '离线 game.invalid + 模拟 SDK + 合成存档',
    controls: '替换 rAF 主循环，以固定 1/60 物理步 + 固定按键序列驱动；reducedMotion=reduce；scale3D=1；星环 clear 60 m 起点与熔芯 clear 80 m 起点；同设备/视口/起始位置/输入',
    frameSampling: '每场景 60 帧预热后采样 240 帧（星环 60→约 350 m、熔芯 80→约 370 m），对每帧 render()+telemetry() 墙钟耗时取中位数与 P95',
    switchSampling: '连续 loadCourse(4/5) 12 次与 24 次，取耗时中位数/P95；WebGL2 原型 create/delete 计数记录活动对象数',
    caveat: 'SwiftShader CPU 光栅化，不代表真实 GPU；动态画质自适应关闭以保证可比性；每视口基线与当前交替重复 7 轮取中位数',
  }, viewports: {} };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    console.log(`[D5/D6 性能对比 ${vp.name}]`);
    const trials = { baseline: [], current: [] };
    for (let t = 0; t < 7; t++) {
      for (const kind of t % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline']) {
        const { ctx, page, errs } = await makePage(browser, vp, false, { baseline: kind === 'baseline', glCounter: true });
        try {
          const orbitSetup = await ev(page, 'perfSetup', 4, 60, 60, 'clear', 0);
          await ev(page, 'perfFrame', 60, 'orbit');
          const orbitF = await ev(page, 'perfFrame', 240, 'orbit');
          const orbitCounts = await ev(page, 'meshCounts');
          const g0 = await ev(page, 'glStats');
          const sw12 = await ev(page, 'perfSwitch', 12);
          const g1 = await ev(page, 'glStats');
          const sw24 = await ev(page, 'perfSwitch', 24);
          const g2 = await ev(page, 'glStats');
          const riftSetup = await ev(page, 'perfSetup', 5, 80, 60, 'clear', 0);
          await ev(page, 'perfFrame', 60, 'rift');
          const riftF = await ev(page, 'perfFrame', 240, 'rift');
          const riftCounts = await ev(page, 'meshCounts');
          const glShader = await ev(page, 'shaderStatus');
          trials[kind].push({ orbitSetup, riftSetup, orbitCounts, riftCounts, orbitF, riftF, sw12, sw24, g0, g1, g2, glShader, errs });
        } finally { await ctx.close(); }
      }
    }
    const summary = {};
    for (const kind of ['baseline', 'current']) {
      const arr = trials[kind];
      summary[kind] = {
        orbitBarriers: arr[0].orbitSetup.barriers, riftBarriers: arr[0].riftSetup.barriers,
        orbitCounts: arr[0].orbitCounts, riftCounts: arr[0].riftCounts,
        orbitMedian: median(arr.map(x => x.orbitF.median)), orbitP95: median(arr.map(x => x.orbitF.p95)),
        riftMedian: median(arr.map(x => x.riftF.median)), riftP95: median(arr.map(x => x.riftF.p95)),
        switch12Median: median(arr.map(x => x.sw12.median)), switch12P95: median(arr.map(x => x.sw12.p95)),
        switch24Median: median(arr.map(x => x.sw24.median)),
        gl0: arr[0].g0, gl12: arr[0].g1, gl24: arr[0].g2, glShader: arr[0].glShader,
        trials: arr.map(x => ({ orbit: x.orbitF, rift: x.riftF, sw12: x.sw12, sw24: x.sw24 })),
      };
    }
    perf.viewports[vp.name] = summary;
    const b = summary.baseline, c = summary.current;
    add(`${vp.name} 星环与熔芯帧时间中位数/P95 与基线相当（无明显性能退化）`,
      c.orbitMedian <= b.orbitMedian + .35 && c.riftMedian <= b.riftMedian + .35 &&
      c.orbitP95 <= b.orbitP95 + 1.2 && c.riftP95 <= b.riftP95 + 1.2,
      { baseline: { orbit: [b.orbitMedian, b.orbitP95], rift: [b.riftMedian, b.riftP95] },
        current: { orbit: [c.orbitMedian, c.orbitP95], rift: [c.riftMedian, c.riftP95] } }, '7 轮交替同条件采样');
    add(`${vp.name} 两图切图耗时与基线相当`,
      c.switch12Median <= b.switch12Median * 1.35 + 8 && c.switch24Median <= b.switch24Median * 1.35 + 8,
      { baseline: [b.switch12Median, b.switch24Median], current: [c.switch12Median, c.switch24Median] }, '12/24 次切图');
    const d56Kinds = ['buffer', 'vertexArray', 'texture', 'framebuffer', 'program', 'shader'];
    const d56Stable = d56Kinds.every(k => c.gl0[k] === c.gl12[k] && c.gl12[k] === c.gl24[k]);
    const d56Base = [c.gl0, c.gl12, c.gl24].every((g, i) => d56Kinds.every(k => g[k] === [b.gl0, b.gl12, b.gl24][i][k]));
    const d56Paired = [c.gl0, c.gl12, c.gl24].every((g, i) => {
      const bg = [b.gl0, b.gl12, b.gl24][i];
      return (g.created - bg.created) === (g.deleted - bg.deleted);
    });
    add(`${vp.name} 反复切图后 WebGL 活动资源无泄漏且与基线一致（初始固定图事件网格已配对释放）`,
      d56Stable && d56Base && d56Paired &&
      c.glShader.linkFailures === 0 && c.glShader.linked === c.glShader.programs,
      { baseline: [b.gl0, b.gl12, b.gl24], current: [c.gl0, c.gl12, c.gl24], shaders: c.glShader,
        note: '星环/熔芯无场景事件；初始固定图事件网格的创建与删除差在基线与当前间逐 snapshot 配对相等，活动对象与基线一致' }, 'WebGL2 create/delete 计数');
    add(`${vp.name} 星环与熔芯网格顶点数与基线一致（仅间距/配色改变，无额外几何）`,
      JSON.stringify(c.orbitCounts) === JSON.stringify(b.orbitCounts) &&
      JSON.stringify(c.riftCounts) === JSON.stringify(b.riftCounts),
      { baseline: [b.orbitCounts, b.riftCounts], current: [c.orbitCounts, c.riftCounts] }, 'rails/road/detail/landmark 顶点数');
  }
  fs.writeFileSync(path.join(OUT, 'performance.json'), JSON.stringify(perf, null, 2));
  return perf;
}

async function verifyRegression(browser) {
  for (const vp of VIEWPORTS) {
    for (const loggedIn of [false, true]) {
      const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}`;
      console.log(`[D3/D4 回归 ${tag}]`);
      const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn);
      try {
        const pre = await st(page), preSnap = await ev(page, 'snapshot');
        const compat = await ev(page, 'compat');
        add(`${tag} 旧成绩/生涯/杯赛/每日 v1 与 A5 影子键兼容`,
          compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 40 && compat.cup === true &&
          compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
          compat.homeRule === 2 && compat.dailyRule === 1 && compat.chapterKey === 'nightshift-chapters-v1' &&
          compat.sampleStep === 3 && JSON.stringify(compat.shelterBay) === '[[0.56,0.64]]' &&
          JSON.stringify(compat.iceRanges) === '[[942,1248]]', compat, '只读函数评估+合成存档');
        const rnd = await ev(page, 'randomRouteNoFixed');
        add(`${tag} 随机 R1 路线不包含固定海湾隧道/灯塔或冰原/峡谷新增场景`,
          /^R1-/.test(rnd.code) && !rnd.lantern && !rnd.red && !rnd.iceMarker && !rnd.mesaContour &&
          rnd.exposure === 1 && rnd.vertices > 0, rnd, '真实 selectRoute + 网格扫描');
        const r1 = await ev(page, 'randomRouteCheck');
        add(`${tag} 随机 R1 星环保持 0/24/48 m 且熔芯保持原红配色`,
          r1.seed48.theme === 4 && r1.seed48.offsets.join(',') === '0,24,48' &&
          r1.seed48.tint === '#ff4404' && r1.orbitAnchorHits.every(Boolean) &&
          r1.seed8.theme === 5 && r1.seed8.tint === '#ff4404' &&
          !r1.seed8.amber && !r1.seed8.amber2 && r1.seed8.red, r1, '真实 selectRoute + 网格扫描');
        const d3m = await ev(page, 'place', 2, 840, 'clear', 0, false);
        const d4m = await ev(page, 'place', 3, 690, 'clear', 0, false);
        add(`${tag} D3 冰原雪花标记与 D4 峡谷轮廓保持`,
          d3m.feature.featureColor + d3m.feature.sceneFeatureColor > 0 && d3m.feature.clearanceViolations === 0 &&
          d4m.feature.featureColor + d4m.feature.sceneFeatureColor > 0 && d4m.feature.clearanceViolations === 0,
          { ice: d3m.feature, mesa: d4m.feature }, '[探针] 注入位置');
        await ev(page, 'resetHome');
        // 海湾普通比赛 + D1 灯塔 + D2 隧道
        await clickReal(page, cdp, vp, '#next');
        await clickReal(page, cdp, vp, '#start');
        const bay = await st(page);
        await ev(page, 'countdown');
        add(`${tag} 海湾普通比赛、D1 灯塔与 D2 隧道兼容`,
          bay.courseId === 'bay' && bay.L === 1998 && bay.railsVertices === 79989 && !bay.trial && !bay.cup && !bay.daily && !bay.chapterRun,
          { course: bay.courseId, L: bay.L, rails: bay.railsVertices }, '真实按钮+探针');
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
            { id: s.chapterRun?.id, course: s.courseId, climate: s.climate, difficulty: s.difficulty, cars: s.cars }, '真实章节按钮');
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
    'd5-d6-orbit-rift',
    'd3-d4-scene',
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
  const baseSha = execFileSync('git', ['show', '01d6db4:overdrive.html'], { encoding: 'utf8' });
  fs.writeFileSync(BASELINE_HTML, baseSha);
  const computedBase = crypto.createHash('sha256').update(baseSha).digest('hex');
  const part = (process.argv.find(a => a.startsWith('--part=')) || '--part=all').slice(7);
  const shots = process.argv.includes('--shots');
  const browser = await chromium.launch({ channel: 'chrome' });
  const started = Date.now();
  try {
    let d5Log = null, d6Log = null, perf = null, local = null;
    if (part === 'all' || part === 'd5-drive') d5Log = await verifyCourseDriving(browser, 'orbit', { shots });
    if (part === 'all' || part === 'd6-drive') d6Log = await verifyCourseDriving(browser, 'rift', { shots });
    if (part === 'all' || part === 'd5-probe') await verifyProbeMatrix(browser, 'orbit');
    if (part === 'all' || part === 'd6-probe') await verifyProbeMatrix(browser, 'rift');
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
        baselineSha256: computedBase,
      },
      summary: { total: results.length, pass, fail },
      results, d5Log, d6Log, perf, local,
    };
    const name = part === 'all' ? 'd5-d6-browser-report.json' : `d5-d6-${part}-report.json`;
    fs.writeFileSync(path.join(OUT, name), JSON.stringify(report, null, 2));
    console.log(`汇总 [${part}]：${pass}/${results.length} 通过，${fail} 失败`);
    for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
    if (fail) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
