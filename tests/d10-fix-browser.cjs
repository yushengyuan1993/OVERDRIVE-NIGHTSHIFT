// D10 修复复验：桌面 Chrome + Playwright 完整浏览器复验（新证据独立保存，不覆盖首轮）。
// 离线 game.invalid + 模拟 SDK + 合成存档/账号 10007；真实入口连续驾驶与 [探针] 注入检查严格区分。
// 基线 a2659f5 同条件性能对比；不构建、不提交、不推送、不部署，不描述为实体手机实测。
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML = path.join(ROOT, 'overdrive.html');
const BASELINE_HTML = '/tmp/d10-baseline-overdrive.html';
const BASELINE_SHA = execFileSync('git', ['show', 'a2659f5:overdrive.html'], { encoding: 'utf8' });
fs.writeFileSync(BASELINE_HTML, BASELINE_SHA);
const OUT = process.env.D10_OUT ? path.join(ROOT, process.env.D10_OUT) : path.join(ROOT, 'docs/superpowers/evidence/d10-fix');
const SHOTS = path.join(OUT, 'shots');
const BASELINE_HASH = crypto.createHash('sha256').update(BASELINE_SHA).digest('hex');
const SYNTH = { token: 'SYNTH-D10-10007', no: 10007, user: 'd10_scene_verify' };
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
  return {
   phase,courseId:course.id,courseIndex:courses.findIndex(c=>c.id===course.id),courseName:course.name,
   code:course.code||null,theme:course.theme,deck:course.deck,L,activeLAPS:LAPS,configuredLAPS:raceLaps(),
   hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2),finish:+hero.finish.toFixed(2)},
   elapsed:+elapsed.toFixed(3),rank,cars:cars.length,difficulty,climate:selections.get(course.id),
   weather:weather.mode,trial:!!trial,activeTrialRule,daily:!!dailyRun,cup:cup?{size:cup.size,rounds:cup.rounds.length}:null,
   chapterRun:chapterRun?{id:chapterRun.id}:null,elimination:!!elimination,pursuit:!!pursuit,checkpoint:!!checkpointRun,
   drive:{best:drive.best,impacts:drive.impacts,uses:drive.uses,perfect:drive.perfect},
   railsVertices:rails.count,roadVertices:road.count,view,reduced:reduced.matches,
   bookStars:typeof stars!=='undefined'?[...stars]:null,bookRecent:typeof recent!=='undefined'?[...recent]:null,
   bookRaw:localStorage.getItem(bookKey),trialWeather:$('trialWeather').textContent,
   msg,notice:$('notice').textContent,routeNote:$('routeNote').textContent,dailyMeta:$('dailyMeta').textContent,
   dailyPreviewHidden:$('dailyPreview').hidden,dailyRoutePath:$('dailyRoute').getAttribute('d'),
   dailyStatus:$('dailyStatus').textContent,stage:$('stage').textContent,mapLabel:$('mapLabel').textContent,
   previewPath:$('route').getAttribute('d'),bookPath:$('bookPath').getAttribute('d'),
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
   hidden:el.hidden,disabled:el.disabled===true};
 },
 frameHash(disableEvent){
  if(disableEvent&&typeof scenicEvent!=='undefined')scenicEvent=null;
  camera();render();telemetry();
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,a=new Uint8Array(w*h*4);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
  let hv=2166136261;for(let i=0;i<a.length;i++){hv^=a[i];hv=Math.imul(hv,16777619)}
  return {hash:(hv>>>0).toString(16),w,h,event:typeof scenicEvent!=='undefined'&&!!scenicEvent,phase,heroD:+hero.d.toFixed(2),fog:+weather.fog.toFixed(3),view};
 },
 occluderDiag(){
  camera();
  const e=typeof scenicEvent==='undefined'?null:scenicEvent;if(!e)return null;
  const pose=scenicEventPose(e,hero.d,L,reduced.matches,weather.fog);
  const info=this.eventInfo();
  if(!window.__occMeshes){
   const read=m=>{const arr=new Float32Array(m.count*13);gl.bindBuffer(gl.ARRAY_BUFFER,m.buf);
    gl.getBufferSubData(gl.ARRAY_BUFFER,0,arr);gl.bindBuffer(gl.ARRAY_BUFFER,null);return {count:m.count,parts:m.parts,arr}};
   window.__occMeshes={rail:read(barriers()),land:read(landscape())};
  }
  const ed=new Float32Array(e.mesh.count*13);
  gl.bindBuffer(gl.ARRAY_BUFFER,e.mesh.buf);gl.getBufferSubData(gl.ARRAY_BUFFER,0,ed);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const rayHit=(target,mesh)=>{
   const dir=sub(target,eye);let best={t:2};
   for(const part of mesh.parts){
    let tmin=0,tmax=1;
    for(let axis=0;axis<3;axis++){
     if(Math.abs(dir[axis])<1e-9){if(eye[axis]<part.lo[axis]||eye[axis]>part.hi[axis]){tmin=2;break}}
     else{let x=(part.lo[axis]-eye[axis])/dir[axis],y=(part.hi[axis]-eye[axis])/dir[axis];
      if(x>y){const z=x;x=y;y=z}tmin=Math.max(tmin,x);tmax=Math.min(tmax,y);if(tmin>tmax)break}
    }
    if(tmin>tmax||tmin>=1)continue;
    const end=Math.min(part.first+1080,mesh.count);
    for(let i=part.first*13;i+38<end*13;i+=39){
     const A=[mesh.arr[i],mesh.arr[i+1],mesh.arr[i+2]],B=[mesh.arr[i+13],mesh.arr[i+14],mesh.arr[i+15]],C=[mesh.arr[i+26],mesh.arr[i+27],mesh.arr[i+28]];
     const e1=sub(B,A),e2=sub(C,A),pv=cross(dir,e2),det=dot(e1,pv);if(Math.abs(det)<1e-8)continue;
     const inv=1/det,s=sub(eye,A),u=dot(s,pv)*inv;if(u<0||u>1)continue;
     const q=cross(s,e1),v=dot(dir,q)*inv;if(v<0||u+v>1)continue;
     const t=dot(e2,q)*inv;if(t>.001&&t<.999&&t<best.t)best={t,tri:[A,B,C],type:mesh.arr[i+12],part:part.first};
    }
   }
   return best.t<2?best:null;
  };
  let sampled=0,onScreen=0,blocked=0,rail=0,land=0,hits={};
  const center=e.center.map((v,i)=>v+pose.offset[i]);
  for(let i=0;i<ed.length;i+=13*7){
   const p=[ed[i]+pose.offset[0],ed[i+1]+pose.offset[1],ed[i+2]+pose.offset[2]];
   const q=project(p);sampled++;
   if(!(q[2]>2&&q[0]>=0&&q[0]<=W&&q[1]>=0&&q[1]<=H))continue;
   onScreen++;
   const hr=rayHit(p,window.__occMeshes.rail),hl=rayHit(p,window.__occMeshes.land);
   const b=hr||hl;
   if(b){blocked++;if(hr&&(!hl||hr.t<=hl.t))rail++;else land++;
    const key=(hr&&(!hl||hr.t<=hl.t)?'rail':'land')+':'+b.type+':'+Math.round(b.tri[0][1]);
    hits[key]=(hits[key]||0)+1;
   }
  }
  const centerProj=project(center),centerRail=rayHit(center,window.__occMeshes.rail),centerLand=rayHit(center,window.__occMeshes.land);
  return {box:info.box,front:info.front,inView:info.inView,eye:eye.map(v=>+v.toFixed(2)),focal:+cam.focal?.toFixed?.(3),
   ex:+cam.ex.toFixed(4),ey:+cam.ey.toFixed(4),sceneLeft,sceneWidth,W,H,
   center:center.map(v=>+v.toFixed(1)),centerProj:centerProj.map(v=>+v.toFixed(1)),
   centerHit:{rail:centerRail&&{t:+centerRail.t.toFixed(3),type:centerRail.type,tri:centerRail.tri.map(p=>p.map(v=>+v.toFixed(1)))},
    land:centerLand&&{t:+centerLand.t.toFixed(3),type:centerLand.type,tri:centerLand.tri.map(p=>p.map(v=>+v.toFixed(1)))}},
   sampled,onScreen,blocked,rail,land,hits};
 },
 candidateScan(cands){
  const orig=typeof scenicEvent==='undefined'?null:scenicEvent;if(!orig)return null;
  const out=[];
  try{
   for(const c of cands){
    const [distance,side,offset,height]=c,a=at(distance),center=point(a,side*offset,height);
    let minClear=1e9;for(let k=0;k<L;k+=6)minClear=Math.min(minClear,Math.hypot(track[k].p[0]-center[0],track[k].p[2]-center[2]));
    const e={...orig,distance,side,offset,height,center,mesh:buildScenicEvent({...orig,distance,side,offset,height,center})};
    scenicEvent=e;
    const ab=this.eventAB(),info=this.eventInfo();
    // 网格级净空（当前 pose）
    const data=new Float32Array(e.mesh.count*13),pose=scenicEventPose(e,hero.d,L,reduced.matches,weather.fog);
    gl.bindBuffer(gl.ARRAY_BUFFER,e.mesh.buf);gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);gl.bindBuffer(gl.ARRAY_BUFFER,null);
    let meshClear=1e9;for(let i=0;i<data.length;i+=13*3){const x=data[i]+pose.offset[0],z=data[i+2]+pose.offset[2];
     for(let k=0;k<L;k+=6)meshClear=Math.min(meshClear,Math.hypot(track[k].p[0]-x,track[k].p[2]-z))}
    gl.deleteVertexArray(e.mesh.vao);gl.deleteBuffer(e.mesh.buf);
    out.push({c,minCenterClear:+minClear.toFixed(1),meshClear:+meshClear.toFixed(1),box:info.box,inView:info.inView,
     boxDiff:ab.boxDiff,total:ab.total,roadDiff:ab.roadDiff,carDiff:ab.carDiff,blowout:ab.blowout,hudSame:ab.hudSame});
   }
  }finally{scenicEvent=orig;camera();render();telemetry()}
  return out;
 },
 renderNow(){camera();render();telemetry();return gl.getError()},
 countdown(){let g=0;while(phase==='count'&&g++<600)update(1/60);return phase},
 driveBatch(n=2){for(let i=0;i<n;i++)update(1/60);const s=this.state();
  return {phase:s.phase,d:s.hero.d,x:s.hero.x,v:s.hero.v,k:this.steerHint().k,L:s.L,elapsed:s.elapsed,impacts:s.drive.impacts,glError:s.glError}},
 steerHint(){
  const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k,kFar=ahead(hero.d+90).k;
  let dir=Math.abs(kNow)>.0045?Math.sign(kNow):Math.abs(k)>.0028?Math.sign(k):hero.x>1.6?-1:hero.x<-1.6?1:0;
  return {dir,d:hero.d,x:hero.x,v:hero.v,k,kNow,kFar,phase,elapsed};
 },
 setReduced(v){Object.defineProperty(reduced,'matches',{value:!!v,configurable:true});dirty=true;return reduced.matches},
 setClimate(v){selections.set(course.id,v);resetRace();controls();return weather.mode},
 home(){home()},
 rpc(){return JSON.parse(JSON.stringify(window.__rpcCalls))},
 glStats(){return JSON.parse(JSON.stringify(window.__glStats))},
 shaderStatus(){return {...JSON.parse(JSON.stringify(window.__glShaderStats||{})),
  eventOpacityUniform:!!gl.getUniformLocation(city.p,'eventOpacity'),
  cityLinked:gl.getProgramParameter(city.p,gl.LINK_STATUS)}},
 glState(){return {blend:gl.isEnabled(gl.BLEND),depthTest:gl.isEnabled(gl.DEPTH_TEST),
  depthMask:gl.getParameter(gl.DEPTH_WRITEMASK),src:gl.getParameter(gl.BLEND_SRC_RGB),
  dst:gl.getParameter(gl.BLEND_DST_RGB),error:gl.getError()}},
 eventInfo(){
  const e=typeof scenicEvent==='undefined'?null:scenicEvent;if(!e)return null;
  camera();
  const pose=scenicEventPose(e,hero.d,L,reduced.matches,weather.fog);
  const data=new Float32Array(e.mesh.count*13);
  gl.bindBuffer(gl.ARRAY_BUFFER,e.mesh.buf);
  gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);
  gl.bindBuffer(gl.ARRAY_BUFFER,null);
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,front=0,inView=0;
  for(let i=0;i<data.length;i+=13){
   const q=project([data[i]+pose.offset[0],data[i+1]+pose.offset[1],data[i+2]+pose.offset[2]]);
   if(q[2]<=2)continue;front++;
   x0=min(x0,q[0]);y0=min(y0,q[1]);x1=max(x1,q[0]);y1=max(y1,q[1]);
   if(q[0]>=0&&q[0]<=W&&q[1]>=0&&q[1]<=H)inView++;
  }
  return {kind:e.kind,distance:e.distance,L,center:e.center.map(v=>+v.toFixed(1)),clearance:e.clearance,weatherFog:+weather.fog.toFixed(3),
   meshCount:e.mesh.count,pose:{visible:pose.visible,opacity:+pose.opacity.toFixed(4),offset:pose.offset.map(v=>+v.toFixed(2))},
   box:front?{x0:+x0.toFixed(1),y0:+y0.toFixed(1),x1:+x1.toFixed(1),y1:+y1.toFixed(1)}:null,
   front,inView,view,reduced:reduced.matches,weather:weather.mode,heroD:+hero.d.toFixed(2),glError:gl.getError()};
 },
 meshDiag(){
  const e=scenicEvent;if(!e)return null;
  camera();
  const pose=scenicEventPose(e,hero.d,L,reduced.matches,weather.fog);
  const data=new Float32Array(e.mesh.count*13);
  gl.bindBuffer(gl.ARRAY_BUFFER,e.mesh.buf);gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9],zmin=1e9,zmax=-1e9,bad=0,minClear=1e9;
  for(let i=0;i<data.length;i+=13){
   const q=[data[i]+pose.offset[0],data[i+1]+pose.offset[1],data[i+2]+pose.offset[2]];
   for(let k=0;k<3;k++){if(!Number.isFinite(q[k]))bad++;mn[k]=Math.min(mn[k],q[k]);mx[k]=Math.max(mx[k],q[k])}
   const z=dot(sub(q,eye),cam.f);zmin=Math.min(zmin,z);zmax=Math.max(zmax,z);
   for(let d=0;d<L;d+=6)minClear=Math.min(minClear,Math.hypot(track[d].p[0]-q[0],track[d].p[2]-q[2]));
  }
  return {kind:e.kind,distance:e.distance,center:e.center.map(v=>+v.toFixed(2)),count:e.mesh.count,
   pose,mn:mn.map(v=>+v.toFixed(1)),mx:mx.map(v=>+v.toFixed(1)),zmin:+zmin.toFixed(1),zmax:+zmax.toFixed(1),
   minClear:+minClear.toFixed(2),bad,eye:eye.map(v=>+v.toFixed(1)),focal:[cam.ex.toFixed(3),cam.ey.toFixed(3)]};
 },
 eventSamples(){
  if(!scenicEvent)return null;
  const e=scenicEvent,out=[];
  for(const delta of [200,190,184,180,174,160,140,120,104,98,94,92,80,60,30,0]){
   const pose=scenicEventPose(e,e.distance-delta,L,reduced.matches,weather.fog);
   out.push({delta,visible:pose.visible,opacity:+pose.opacity.toFixed(3),offset:+pose.offset[0].toFixed(2)});
  }
  return out;
 },
 // 像素来源诊断：同帧分离「直接投影 / 倒影 pass / 后处理泛光」贡献，保留 A/B 对照。
 pixelDiag(){
  camera();render();telemetry();
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  const grab=()=>{const a=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);return a};
  const A=grab(),info=this.eventInfo(),saved=typeof scenicEvent==='undefined'?null:scenicEvent;
  if(typeof scenicEvent!=='undefined')scenicEvent=null;render();const B=grab();if(typeof scenicEvent!=='undefined')scenicEvent=saved;
  const origScene=scenePass,origSampler=sampler;
  const black=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,black);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  let C,D,E;
  try{
   scenePass=function(r){const s=typeof scenicEvent==='undefined'?null:scenicEvent;if(r&&typeof scenicEvent!=='undefined')scenicEvent=null;try{return origScene.call(this,r)}finally{if(r&&typeof scenicEvent!=='undefined')scenicEvent=s}};
   render();C=grab();
   sampler=function(loc,tex,unit){return origSampler.call(this,loc,loc===tone.u.glow?black:tex,unit)};
   render();D=grab();
   if(typeof scenicEvent!=='undefined')scenicEvent=null;
   render();E=grab();
  }finally{scenePass=origScene;sampler=origSampler;gl.deleteTexture(black);if(typeof scenicEvent!=='undefined')scenicEvent=saved;render();telemetry()}
  const left=[],right=[],roadQuads=[];
  for(let d=hero.d;d<=hero.d+90;d+=2){const t=at(d),l=project(point(t,-5.2,.05)),r=project(point(t,5.2,.05));
   if(!(l[2]>1&&r[2]>1)){left.push(null);right.push(null);continue}
   left.push([l[0],h-1-l[1]]);right.push([r[0],h-1-r[1]])}
  for(let i=0;i+1<left.length;i++)if(left[i]&&right[i]&&left[i+1]&&right[i+1])roadQuads.push([left[i],right[i],right[i+1],left[i+1]]);
  const cross2=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  const inRoad2=(x,y)=>{for(const q of roadQuads){let ok=true,fs=0;for(let k=0;k<4;k++){
   const s=cross2(q[k],q[(k+1)%4],x,y);if(k===0)fs=s;else if((s<0)!==(fs<0)){ok=false;break}}if(ok)return true}return false};
  const car=project(point(at(hero.d),hero.x,.6));
  const carBox=car[2]>1?[Math.max(0,Math.floor(car[0]-34)),Math.max(0,Math.floor(h-1-car[1]-34)),Math.min(w-1,Math.ceil(car[0]+34)),Math.min(h-1,Math.ceil(h-1-car[1]+34))]:null;
  const box=info?.box?[Math.max(0,Math.floor(info.box.x0)),Math.max(0,Math.floor(h-1-info.box.y1)),Math.min(w-1,Math.ceil(info.box.x1)),Math.min(h-1,Math.ceil(h-1-info.box.y0))]:null;
  const diff=(a,b,i)=>Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
  const evGlow=(a,b,c,d,i)=>{let mx=0;for(let k=0;k<3;k++){const g=(a[i+k]-b[i+k])-(c[i+k]-d[i+k]);mx=Math.max(mx,Math.abs(g),g)}return mx};
  const out={total:0,road:0,car:0,blow:0,roadMirror:0,roadBloom:0,roadDirect:0,carMirror:0,carBloom:0,carDirect:0,
   blowMirror:0,blowBloom:0,blowDirect:0,brighter:0,darker:0,roadBox:0,roadY:[0,0,0],box,carBox,roadQuads:roadQuads.length,roadPolyY:[Math.min(...left.filter(Boolean).map(p=>p[1])),Math.max(...left.filter(Boolean).map(p=>p[1]))],samples:[]};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,d=diff(A,B,i);if(d<=4)continue;
   out.total++;
   if((A[i]+A[i+1]+A[i+2])>(B[i]+B[i+1]+B[i+2])+4)out.brighter++;else if((A[i]+A[i+1]+A[i+2])<(B[i]+B[i+1]+B[i+2])-4)out.darker++;
   const m=diff(A,C,i)>4,bl=evGlow(A,D,B,E,i)>4;
   const inRoad=inRoad2(x,y),inCar=!!carBox&&x>=carBox[0]&&x<=carBox[2]&&y>=carBox[1]&&y<=carBox[3];
   const inB=!!box&&x>=box[0]&&x<=box[2]&&y>=box[1]&&y<=box[3];
   const blow=(A[i]>250||A[i+1]>250||A[i+2]>250)&&d>20;
   if(inRoad){out.road++;if(m)out.roadMirror++;if(bl)out.roadBloom++;if(!m&&!bl)out.roadDirect++;if(inB)out.roadBox++;
    out.roadY[y<h/3?0:y<2*h/3?1:2]++;
    if(out.samples.length<8&&(x%37===0))out.samples.push({x,y,A:[A[i],A[i+1],A[i+2]],B:[B[i],B[i+1],B[i+2]],C:[C[i],C[i+1],C[i+2]],D:[D[i],D[i+1],D[i+2]],m,bl,inB})}
   if(inCar){out.car++;if(m)out.carMirror++;if(bl)out.carBloom++;if(!m&&!bl)out.carDirect++}
   if(blow){out.blow++;if(m)out.blowMirror++;if(bl)out.blowBloom++;if(!m&&!bl)out.blowDirect++}
  }
  return out;
 },
 // 事件有/无同帧 A/B 像素差：量化可辨性、渐变平顺、行车走廊与 HUD 净空、叠亮。
 eventAB(){
  camera();render();telemetry();
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  const a=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
  const info=this.eventInfo(),hudBefore=document.getElementById('hud').toDataURL();
  const saved=typeof scenicEvent==='undefined'?null:scenicEvent;if(typeof scenicEvent!=='undefined')scenicEvent=null;render();
  const b=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,b);
  if(typeof scenicEvent!=='undefined')scenicEvent=saved;render();telemetry();
  const hudAfter=document.getElementById('hud').toDataURL();
  // 行车空间：近 90 m 真实路面（按相机前方逐段四边形并集，避免弯道自交与相机后方点翻折） + 自车屏幕包围盒；Y 由底向上翻转。
  const left=[],right=[],roadQuads=[];
  for(let d=hero.d;d<=hero.d+90;d+=2){
   const t=at(d),l=project(point(t,-5.2,.05)),r=project(point(t,5.2,.05));
   if(!(l[2]>1&&r[2]>1)){left.push(null);right.push(null);continue}
   left.push([l[0],h-1-l[1]]);right.push([r[0],h-1-r[1]]);
  }
  for(let i=0;i+1<left.length;i++)if(left[i]&&right[i]&&left[i+1]&&right[i+1])
   roadQuads.push([left[i],right[i],right[i+1],left[i+1]]);
  const cross=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  const inRoad=x=>{ // x=[px,py]
   for(const q of roadQuads){let ok=true;for(let k=0;k<4;k++){
    const s=cross(q[k],q[(k+1)%4],x[0],x[1]);
    if(k===0?false:(s<0)!==(firstSign<0)){ok=false;break}
    if(k===0)var firstSign=s;
   }if(ok)return true}
   return false};
  const car=project(point(at(hero.d),hero.x,.6));
  const carBox=car[2]>1?[Math.max(0,Math.floor(car[0]-34)),Math.max(0,Math.floor(h-1-car[1]-34)),Math.min(w-1,Math.ceil(car[0]+34)),Math.min(h-1,Math.ceil(h-1-car[1]+34))]:null;
  const box=info?.box?[Math.max(0,Math.floor(info.box.x0)),Math.max(0,Math.floor(h-1-info.box.y1)),Math.min(w-1,Math.ceil(info.box.x1)),Math.min(h-1,Math.ceil(h-1-info.box.y0))]:null;
  let total=0,boxDiff=0,boxPixels=0,roadDiff=0,carDiff=0,maxDelta=0,blowout=0,saturatedDelta=0,darker=0,brighter=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
   if(d>4){total++;if(d>maxDelta)maxDelta=d;
    const lumA=(a[i]+a[i+1]+a[i+2])/3,lumB=(b[i]+b[i+1]+b[i+2])/3;
    if(lumA>lumB+4)brighter++;else if(lumA<lumB-4)darker++;
    if((a[i]>250||a[i+1]>250||a[i+2]>250)&&d>20){saturatedDelta++;if(lumA>lumB+4)blowout++}
    if(inRoad([x,y]))roadDiff++;
    if(carBox&&x>=carBox[0]&&x<=carBox[2]&&y>=carBox[1]&&y<=carBox[3])carDiff++;
   }
   if(box&&x>=box[0]&&x<=box[2]&&y>=box[1]&&y<=box[3]){boxPixels++;if(d>4)boxDiff++}
  }
  return {w,h,opacity:info?.pose.opacity,visible:info?.pose.visible,box,carBox,total,boxDiff,boxPixels,
   roadDiff,carDiff,maxDelta,blowout,saturatedDelta,brighter,darker,roadQuads:roadQuads.length,hudSame:hudBefore===hudAfter,glError:gl.getError()};
 },
 weatherInfo(){return {mode:weather.mode,id:weather.id,fog:+weather.fog.toFixed(3),rain:+weather.rain.toFixed(3),cloud:+weather.cloud.toFixed(3)}},
 fogCurve(){
  if(typeof scenicEvent==='undefined'||!scenicEvent)return null;
  const vals=[0,.2,.4,.5,.52,.55,.58,.6,.64,.68,.7,.8,1];
  return vals.map(fog=>{const p=scenicEventPose(scenicEvent,scenicEvent.distance-140,L,reduced.matches,fog);
   return {fog,opacity:+p.opacity.toFixed(4),visible:p.visible}});
 },
 perfFrameEvent(n,d0){const times=[];
  for(let i=0;i<n;i++){
   hero.d=d0;hero.v=58;hero.x=0;keys.clear();
   const t0=performance.now();camera();render();telemetry();times.push(performance.now()-t0);
  }
  const s=times.slice().sort((a,b)=>a-b);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3),
   mean:+(times.reduce((a,b)=>a+b,0)/times.length).toFixed(3),d:d0};
 },
 perfSetup(courseIndex,startD,startV,climate,viewVal){loadCourse(courseIndex);selections.set(course.id,climate||'clear');resetRace();phase='race';controls();
  scale3D=1;resize();hero.d=startD;hero.x=0;hero.v=startV;elapsed=0;view=viewVal||0;dirty=true;
  return {L,barriers:rails.count,road:road.count,scale3D,W,H,course:course.id,event:typeof scenicEvent!=='undefined'&&scenicEvent?scenicEvent.kind:null}},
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
 perfSwitch(n){const a=[];for(let i=0;i<n;i++){const t0=performance.now();loadCourse(i%2?1:0);a.push(performance.now()-t0)}
  const s=a.slice().sort((x,y)=>x-y);
  return {n,median:+s[Math.floor(s.length/2)].toFixed(3),p95:+s[Math.floor(s.length*.95)].toFixed(3)}},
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
    hashes:[rd,rl,dt,lm,ls].map(a=>this.hashArr(a)),counts:[rd,rl,dt,lm,ls].map(a=>a.length/13),
    event:typeof scenicEvent!=='undefined'&&scenicEvent?scenicEvent.kind:null};
  }finally{gl.bufferData=orig;cursor=0;loadCourse(0);resetRace()}
 },
 hashArr(a){let h=2166136261>>>0;for(let i=0;i<a.length;i++){const v=Math.round(a[i]*1e4)|0;h^=v;h=Math.imul(h,16777619)>>>0}return h.toString(16).padStart(8,'0')+':'+a.length},
 assignments(){return {validCode:[validCode('R1-0000001'),validCode('R2-H-0000002'),validCode('R2-T-0000003')],
  isDailyRouteCode:[isDailyRouteCode('R1-0000001'),isDailyRouteCode('R2-H-0000002')],
  parse:[parseRouteCode('R1-0000001'),parseRouteCode('R2-H-0000002')]}},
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
 seasonIndices(){const three=Array.from({length:3},(_,i)=>stageIndex({start:5,size:3},i));
  const six=Array.from({length:6},(_,i)=>stageIndex({start:5,size:6},i));
  return {three,six,r1:isDailyRouteCode('R2-H-0000002')===false}},
 dailyProbe(){
  const r1='R1-0000001',r2='R2-H-0000002',out={};
  try{window.OD.previewChallenge(r2,'clear');out.previewR2='allowed'}catch(e){out.previewR2='rejected:'+e.message}
  out.startR2=window.OD.startChallenge(r2,'clear',1,()=>{});
  try{window.OD.previewChallenge(r1,'clear');out.previewR1='allowed';out.previewCode=previewRoute?.code;
   out.previewPath=$('dailyRoute').getAttribute('d');out.previewVisible=!$('dailyPreview').hidden}
  catch(e){out.previewR1='rejected:'+e.message}
  out.startR1=window.OD.startChallenge(r1,'clear',1,()=>{});
  out.startedCourse=course.code;
  out.shareLink=typeof shareUrlFor==='function'?shareUrlFor({id:1,version:1}):null;
  out.shareText=typeof shareTextFor==='function'?shareTextFor({id:1,version:1,map_code:'R1-0000001',climate:'clear'},out.shareLink,null):null;
  home();return out;
 },
 cloudProbe(){const api=window.__cloudProbe,snap=api.collectSave();
  return {snapshot:snap,backup:api.getBackup(),applied:localStorage.getItem(bookKey),failed:snap.failed}},
 bookProbe(){return {stars:[...stars],recent:[...recent],raw:localStorage.getItem(bookKey)}},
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
    if (name === 'account_login_identity') return { data: { status: 'OK', token: window.__synthToken, expires_at: '2030-01-01T00:00:00.000Z', account_no: 10007, username: 'd10_scene_verify' } };
    if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-24' } };
    if (name === 'claim_entry') return { data: { token: 'local-d10-token' } };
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
    ['buffer', 'createBuffer', 'deleteBuffer'], ['vertexArray', 'createVertexArray', 'deleteVertexArray'],
    ['texture', 'createTexture', 'deleteTexture'], ['framebuffer', 'createFramebuffer', 'deleteFramebuffer'],
    ['program', 'createProgram', 'deleteProgram'], ['shader', 'createShader', 'deleteShader'],
  ]) {
    const C = WebGL2RenderingContext.prototype[create], D = WebGL2RenderingContext.prototype[del];
    WebGL2RenderingContext.prototype[create] = function () { s[kind]++; s.created++; return C.apply(this, arguments); };
    WebGL2RenderingContext.prototype[del] = function () { s[kind]--; s.deleted++; return D.apply(this, arguments); };
  }
}

const BASE_MAPS = JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002', 'R2-M-0000003'], recent: ['R1-0000005', 'R2-T-0000004'] });
function baseSave(loggedIn, maps = BASE_MAPS) {
  const save = {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 126000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-cup-v1-6': JSON.stringify({ size: 6, start: 5, level: 1, rounds: [] }),
    'nightshift-career-v1': JSON.stringify({ xp: 5000, credits: 12345, races: 40, wins: 15, owned: ['no77'] }),
    'nightshift-maps-v1': maps,
    'nightshift-garage-v1': JSON.stringify({ owned: [], equipped: [0, 0, 0] }),
    'nightshift-favorites-v1': JSON.stringify(['port', 'bay']),
    'nightshift-daily-player': 'D10-TOURIST-00000001',
    'nightshift-daily-queue-v1': JSON.stringify([{ submission_id: 'synth-d10-1', challenge_id: 1, created_at: Date.now() }]),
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
    reducedMotion: opts.reduced === true ? 'reduce' : 'no-preference',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const save = opts.save || baseSave(loggedIn, opts.maps);
  await ctx.addInitScript(({ token, save, cloud }) => {
    window.__synthToken = token;
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
    if (cloud) window.__cloudSave = cloud;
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
  await page.waitForTimeout(30);
}
async function clickView(page) {
  // 真实可点击按钮；使用 Playwright 原生点击避免移动仿真触摸合成延迟导致视角二次切换误判。
  await page.locator('#view').click();
  await page.waitForTimeout(40);
}
async function exitRace(page, cdp, vp) {
  const s = await st(page);
  if (s.phase === 'home') return;
  if (s.phase === 'finish' || s.panelOpen) await clickReal(page, cdp, vp, '#exit');
  else {
    if (s.phase === 'count' || s.phase === 'race') await clickReal(page, cdp, vp, '#pause');
    await clickReal(page, cdp, vp, '#exit');
  }
  await page.waitForTimeout(30);
}

// 真实键盘连续驾驶至指定里程区间，在每个采样点拍摄真实画面并做事件 A/B 像素测量。
// 不使用位置注入；物理推进完全来自浏览器内 update(1/60) 与真实按键。
async function driveThrough(page, { stages, shotDir, tag, maxSteps = 3000 }) {
  const direction = { value: 0 }, pressed = new Set();
  let braking = false, nitro = false;
  const setDir = async dir => {
    if (dir === direction.value) return;
    const opp = dir > 0 ? 'ArrowLeft' : 'ArrowRight', want = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
    if (dir === 0) { for (const k of [...pressed]) await page.keyboard.up(k); pressed.clear(); }
    else {
      if (pressed.has(opp)) { await page.keyboard.up(opp); pressed.delete(opp); }
      if (!pressed.has(want)) { await page.keyboard.down(want); pressed.add(want); }
    }
    direction.value = dir;
  };
  const samples = [];
  let stageIdx = 0;
  try {
    await page.keyboard.down('ArrowUp');
    for (let i = 0; i < maxSteps && stageIdx < stages.length; i++) {
      const info = await ev(page, 'driveBatch', 2);
      if (info.phase !== 'race') break;
      const sharp = Math.abs(info.k) > .008 || Math.abs(info.kFar) > .008;
      const want = Math.abs(info.kNow) > .0042 ? Math.sign(info.kNow) :
        Math.abs(info.k) > .0026 ? Math.sign(info.k) : info.x > 1.4 ? -1 : info.x < -1.4 ? 1 : 0;
      await setDir(want);
      if (sharp !== braking) { await page.keyboard[sharp ? 'down' : 'up']('ArrowDown'); braking = sharp; }
      if (!nitro && info.d > 100 && !sharp) { await page.keyboard.down('Space'); nitro = true; }
      if (nitro && sharp) { await page.keyboard.up('Space'); nitro = false; }
      while (stageIdx < stages.length && info.d >= stages[stageIdx].d) {
        const stage = stages[stageIdx++];
        await ev(page, 'renderNow');
        const shot = shotDir ? path.join(shotDir, `${tag}-${stage.name}.png`) : null;
        if (shot) await page.screenshot({ path: shot });
        const ab = stage.ab === false ? null : await ev(page, 'eventAB');
        const diag = stage.diag === true ? await ev(page, 'pixelDiag') : null;
        const occ = stage.occ === true ? await ev(page, 'occluderDiag') : null;
        const scan = stage.scan === true && stage.cands ? await ev(page, 'candidateScan', stage.cands) : null;
        samples.push({ ...stage, diag, occ, scan, d: +info.d.toFixed(1), shot,
          event: await ev(page, 'eventInfo'), ab, state: await st(page), glState: await ev(page, 'glState') });
      }
    }
  } finally {
    for (const k of pressed) await page.keyboard.up(k);
    await page.keyboard.up('ArrowUp');
    if (braking) await page.keyboard.up('ArrowDown');
    if (nitro) await page.keyboard.up('Space');
  }
  return { samples, reached: stageIdx, total: stages.length, finalD: (await st(page)).hero.d };
}

async function verifyMatrix(browser) {
  console.log('[D10 修复 12 组矩阵：3 视口 × 登录/未登录 × 正常/减少动态效果；真实入口连续驾驶]');
  for (const vp of VIEWPORTS) for (const loggedIn of [false, true]) for (const reduced of [false, true]) {
    const tag = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${reduced ? '减少动态' : '正常动态'}`;
    const short = `${vp.name}-${loggedIn ? 'login' : 'guest'}-${reduced ? 'reduced' : 'normal'}`;
    console.log('  [矩阵]', tag);
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn, { reduced });
    try {
      // 1. 夜港：真实入口开赛，连续驾驶穿过列车渐变窗口（185→90 m），并在窗口内真实切换到车头视角。
      const portStart = await st(page);
      const portInfo = await ev(page, 'eventInfo');
      const portClear = await ev(page, 'meshDiag');
      add(`${tag} 夜港初始事件与布局正确、活动范围全赛道净空 ≥ 50 m`, portStart.courseId === 'port' &&
        portInfo?.kind === 'train' && portClear.minClear >= 50,
        { course: portStart.courseId, event: portInfo, minClear: portClear.minClear,
          layout: await ev(page, 'layout', '#start') }, '真实首页+探针');
      await clickReal(page, cdp, vp, '#start');
      await ev(page, 'countdown');
      const pTarget = portInfo.distance;
      const p1 = await driveThrough(page, { stages: [
        { name: 'port-o10', d: pTarget - 183 }, { name: 'port-o40', d: pTarget - 179 }, { name: 'port-o75', d: pTarget - 174 },
      ], shotDir: SHOTS, tag: `d10fix-${short}` });
      await clickView(page);
      const portViewAfterToggle = (await st(page)).view;
      const p2 = await driveThrough(page, { stages: [
        { name: 'port-o100', d: pTarget - 140 }, { name: 'port-out50', d: pTarget - 98 }, { name: 'port-out15', d: pTarget - 92 },
      ], shotDir: SHOTS, tag: `d10fix-${short}-nose`, maxSteps: 600 });
      const portSamples = [...p1.samples, ...p2.samples];
      const portReached = p1.reached + p2.reached;
      const op = portSamples.map(s => s.event?.pose.opacity ?? -1);
      const pVisible = portSamples.map(s => s.event?.pose.visible);
      const pDriveOk = portReached === 6 && portSamples.length === 6 &&
        op[0] > 0 && op[0] < op[1] && op[1] < op[2] && op[2] <= op[3] && op[3] === 1 &&
        op[4] > 0 && op[4] < 1 && op[5] > 0 && op[5] < op[4] &&
        pVisible.every(Boolean) && portSamples[0].event.view === 0 && portSamples[3].event.view === 1 &&
        portSamples[5].d - portSamples[0].d >= 80 &&
        portSamples.every(s => s.glState.error === 0 && s.glState.depthMask === true && !s.glState.blend);
      add(`${tag} 夜港真实连续驾驶穿过列车 185→90 m 完整渐显/全显/渐隐窗口且车头视角可见`,
        pDriveOk && portViewAfterToggle === 1,
        { target: pTarget, reached: portReached, viewAfterToggle: portViewAfterToggle,
          samples: portSamples.map(s => ({ name: s.name, d: s.d, opacity: s.event?.pose.opacity, visible: s.event?.pose.visible,
            view: s.event?.view, inView: s.event?.inView, box: s.event?.box, glState: s.glState })) },
        '真实键盘连续驾驶+#view 真实按钮+多帧截图');
      const portAB = portSamples.map(s => s.ab).filter(Boolean);
      add(`${tag} 夜港列车在全部渐变阶段可辨、不侵入近 90 m 路面/自车/HUD、无叠亮`,
        portAB.length === 6 && portAB.every(a => a.boxDiff > 0) && portAB[3].boxDiff > 40 &&
        portAB.every(a => a.roadDiff === 0 && a.carDiff === 0 && a.hudSame && a.blowout < 60),
        portAB.map(a => ({ opacity: a.opacity, boxDiff: a.boxDiff, boxPixels: a.boxPixels, total: a.total, roadDiff: a.roadDiff,
          carDiff: a.carDiff, maxDelta: a.maxDelta, blowout: a.blowout, hudSame: a.hudSame })),
        '同帧事件有/无 A/B 像素差');
      // 暂停/恢复/重开
      await clickReal(page, cdp, vp, '#pause');
      const paused = await st(page), dPause = paused.hero.d;
      await page.waitForTimeout(120);
      const pausedAfter = (await st(page)).hero.d;
      await clickReal(page, cdp, vp, '#resume');
      const resumed = await st(page);
      await clickReal(page, cdp, vp, '#pause');
      await clickReal(page, cdp, vp, '#again');
      await ev(page, 'countdown');
      const restarted = await st(page);
      add(`${tag} 暂停冻结进程、恢复与重开正常`,
        paused.phase === 'paused' && dPause === pausedAfter && resumed.phase === 'race' && restarted.hero.d < 40 && restarted.phase === 'race',
        { paused: paused.phase, dPause, pausedAfter, resumed: resumed.phase, restartD: restarted.hero.d }, '真实暂停/继续/重新比赛');
      await exitRace(page, cdp, vp);
      // 2. 落日海湾：真实 #next 切图，检查事件网格释放与鲸群完整窗口
      const glBefore = await ev(page, 'glStats');
      await clickReal(page, cdp, vp, '#next');
      const bayHome = await st(page);
      const bayEvent = await ev(page, 'eventInfo');
      const bayClear = await ev(page, 'meshDiag');
      add(`${tag} 切图至海湾释放夜港事件网格并创建鲸群、活动范围全赛道净空 ≥ 50 m`,
        bayHome.courseId === 'bay' && bayEvent?.kind === 'whales' && bayClear.minClear >= 50 &&
        (await ev(page, 'glStats')).vertexArray === glBefore.vertexArray,
        { course: bayHome.courseId, event: bayEvent, minClear: bayClear.minClear,
          glBefore, glAfter: await ev(page, 'glStats') }, '真实 #next 切图');
      await clickReal(page, cdp, vp, '#start');
      await ev(page, 'countdown');
      if ((await st(page)).view !== 0) await clickView(page);
      const bTarget = bayEvent.distance;
      const bayStages = [
        { name: 'bay-o10', d: bTarget - 183 }, { name: 'bay-o40', d: bTarget - 179 }, { name: 'bay-o75', d: bTarget - 174 },
        { name: 'bay-o100', d: bTarget - 140 }, { name: 'bay-out50', d: bTarget - 98 }, { name: 'bay-out15', d: bTarget - 92 },
      ];
      const bayDrive = await driveThrough(page, { stages: bayStages, shotDir: SHOTS, tag: `d10fix-${short}-bay`, maxSteps: 3200 });
      const bOp = bayDrive.samples.map(s => s.event?.pose.opacity ?? -1);
      add(`${tag} 海湾真实连续驾驶穿过鲸群 185→90 m 完整渐显/全显/渐隐窗口`,
        bayDrive.reached === 6 && bayDrive.samples.length === 6 &&
        bOp[0] > 0 && bOp[0] < bOp[1] && bOp[1] < bOp[2] && bOp[2] <= bOp[3] && bOp[3] === 1 &&
        bOp[4] > 0 && bOp[4] < 1 && bOp[5] > 0 && bOp[5] < bOp[4] &&
        bayDrive.samples.every(s => s.event?.pose.visible && s.glState.error === 0 && s.glState.depthMask === true && !s.glState.blend),
        bayDrive.samples.map(s => ({ name: s.name, d: s.d, opacity: s.event?.pose.opacity, visible: s.event?.pose.visible,
          inView: s.event?.inView, box: s.event?.box, glState: s.glState })),
        '真实键盘连续驾驶+多帧截图');
      const bayAB = bayDrive.samples.map(s => s.ab).filter(Boolean);
      add(`${tag} 海湾鲸群在全部渐变阶段可辨、不侵入近 90 m 路面/自车/HUD、无叠亮`,
        bayAB.length === 6 && bayAB.every(a => a.boxDiff > 0) && bayAB[3].boxDiff > 40 &&
        bayAB.every(a => a.roadDiff === 0 && a.carDiff === 0 && a.hudSame && a.blowout < 60),
        bayAB.map(a => ({ opacity: a.opacity, boxDiff: a.boxDiff, boxPixels: a.boxPixels, total: a.total, roadDiff: a.roadDiff,
          carDiff: a.carDiff, maxDelta: a.maxDelta, blowout: a.blowout, hudSame: a.hudSame })),
        '同帧事件有/无 A/B 像素差');
      // 减少动态效果时事件静止（offset 不随里程变化），正常动态时随里程平移。
      const samples = await ev(page, 'eventSamples');
      if (reduced) {
        const offsets = samples.filter(s => s.visible).map(s => s.offset);
        add(`${tag} 减少动态效果下事件静止且渐变仍随进程变化`,
          new Set(offsets).size === 1 && new Set(samples.map(s => s.opacity)).size > 3,
          samples, '[探针] 进程采样');
      } else {
        add(`${tag} 正常动态下事件随里程平移且进度复现`,
          new Set(samples.filter(s => s.visible).map(s => s.offset)).size > 3,
          samples, '[探针] 进程采样');
      }
      await exitRace(page, cdp, vp);
      add(`${tag} 无写类 RPC、无脚本错误与存档污染`,
        errs.length === 0 && blocked.length === 0 && !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)) &&
        (await page.evaluate(() => localStorage.getItem('nightshift-maps-v1'))) === BASE_MAPS,
        { errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '模拟SDK+拦截+合成存档');
    } finally { await ctx.close(); }
  }
}

async function verifyVisualDeep(browser) {
  console.log('[D10 修复深度视觉：3 视口 × 正常/减少动态效果 × 2 图 × 晴朗/小雨/浓雾 × 2 视角]');
  const report = [];
  for (const vp of VIEWPORTS) for (const reduced of [false, true]) {
    const loggedIn = !reduced; // 矩阵已覆盖 3 视口 × 登录/未登录 × 正常/减少动态效果；深度视觉按正常=登录、减少动态=未登录配对
    const short = `${vp.name}-${reduced ? 'reduced-guest' : 'normal-login'}`;
    console.log('  [深度视觉]', short);
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, loggedIn, { reduced });
    try {
      const fogCurve = await ev(page, 'fogCurve');
      add(`${short} 浓雾 0.5→0.7 事件透明度单调平滑衰减，0.7 起不再渲染`,
        fogCurve && fogCurve.filter(x => x.fog <= .5).every(x => x.opacity === 1 && x.visible) &&
        fogCurve.filter(x => x.fog >= .7).every(x => x.opacity === 0 && !x.visible) &&
        fogCurve.slice(3, 11).every((x, i, a) => i === 0 || x.opacity <= a[i - 1].opacity) &&
        fogCurve.slice(3, 11).every((x, i, a) => i === 0 || a[i - 1].opacity - x.opacity <= .26),
        fogCurve, '[探针] 天气雾值-事件透明度曲线');
      for (const map of ['port', 'bay']) {
        const cur = await st(page);
        if (cur.courseId !== map) {
          const targetIdx = map === 'port' ? 0 : 1;
          const steps = (targetIdx - cur.courseIndex + 6) % 6;
          for (let i = 0; i < steps; i++) await clickReal(page, cdp, vp, '#next');
        }
        for (const climate of ['clear', 'rain', 'fog']) {
          let guard = 0;
          while ((await st(page)).weather !== climate && guard++ < 12) await clickReal(page, cdp, vp, '#weather');
          const weatherNow = await ev(page, 'weatherInfo');
          const event0 = await ev(page, 'eventInfo');
          const target = event0.distance;
          for (const view of [0, 1]) {
            await clickReal(page, cdp, vp, '#start');
            await ev(page, 'countdown');
            if ((await st(page)).view !== view) await clickView(page);
            const stages = [
              { name: 'o10', d: target - 183 }, { name: 'o40', d: target - 179 }, { name: 'o75', d: target - 174 },
              { name: 'o100', d: target - 140 }, { name: 'out50', d: target - 98 }, { name: 'out15', d: target - 92 },
            ];
            const drive = await driveThrough(page, { stages, shotDir: SHOTS, tag: `d10fix-deep-${short}-${map}-${climate}-v${view}`, maxSteps: 3200 });
            const rows = drive.samples.map(s => ({ name: s.name, d: s.d, target, opacity: s.event?.pose.opacity,
              visible: s.event?.pose.visible, view: s.event?.view, inView: s.event?.inView,
              weatherFog: s.event?.weatherFog, boxDiff: s.ab?.boxDiff, boxPixels: s.ab?.boxPixels,
              total: s.ab?.total, roadDiff: s.ab?.roadDiff, carDiff: s.ab?.carDiff,
              blowout: s.ab?.blowout, maxDelta: s.ab?.maxDelta, hudSame: s.ab?.hudSame,
              brighter: s.ab?.brighter, darker: s.ab?.darker, glError: s.glState?.error, shot: s.shot }));
            report.push({ vp: vp.name, reduced, loggedIn, map, climate, view, weatherNow, rows });
            const full = rows.filter(r => r.opacity === 1);
            const semi = rows.filter(r => r.opacity > 0 && r.opacity < 1);
            let ok;
            if (climate === 'fog') {
              ok = drive.reached === stages.length && weatherNow.fog >= .7 &&
                rows.every(r => r.opacity === 0 && r.visible === false && r.boxDiff === 0 && r.total === 0 && r.glError === 0);
            } else {
              const fadeOk = drive.reached === stages.length && rows.length === stages.length &&
                rows[0].opacity > 0 && rows[0].opacity < rows[1].opacity && rows[1].opacity < rows[2].opacity &&
                rows[2].opacity <= rows[3].opacity && rows[3].opacity === 1 &&
                rows[4].opacity > 0 && rows[4].opacity < 1 && rows[5].opacity > 0 && rows[5].opacity < rows[4].opacity;
              ok = fadeOk && rows.every(r => r.visible && r.boxDiff > 0 && r.roadDiff === 0 && r.carDiff === 0 &&
                  r.hudSame && r.blowout < 60 && r.glError === 0) &&
                full.some(r => r.boxDiff > 40) &&
                semi.every(r => r.total > 0 && r.total <= Math.max(4000, (full[0]?.total || 0) * 1.5));
            }
            add(`${short} ${map}/${climate}/视角${view} ${climate === 'fog' ? '浓雾隐藏事件且无残留绘制' : '完整渐变可见且无行车净空侵入/叠亮'}`,
              ok, { weatherNow, rows }, '真实连续驾驶+同帧像素 A/B+截图');
            await clickReal(page, cdp, vp, '#pause');
            await clickReal(page, cdp, vp, '#exit');
          }
        }
      }
      add(`${short} 深度视觉驾驶期间无写类 RPC、无脚本错误`,
        errs.length === 0 && blocked.length === 0 && !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
        { errs, blocked, rpc: (await ev(page, 'rpc')).map(c => c.name) }, '模拟SDK+拦截');
    } finally { await ctx.close(); }
  }
  fs.writeFileSync(path.join(OUT, 'd10-fix-visual-deep.json'), JSON.stringify(report, null, 2));
}


// 精简专项：仅覆盖当前修复焦点（列车净空/车头早段遮挡/近路面像素重叠、鲸群叠亮与自车重叠、浓雾边界），
// 用于修改后的快速回归；完整矩阵仍以 --part=matrix 与 --part=deep 为准。
async function verifyFocus(browser) {
  console.log('[D10 修复焦点专项：3 组代表视口/动态效果 × 两图 × 两视角 × 晴朗；浓雾边界曲线]');
  const cases = [
    { vp: VIEWPORTS[2], loggedIn: false, reduced: true, tag: 'PC1280x800-reduced-guest' },
    { vp: VIEWPORTS[1], loggedIn: true, reduced: false, tag: '横屏776x402-normal-login' },
    { vp: VIEWPORTS[0], loggedIn: false, reduced: true, tag: '竖屏402x776-reduced-guest' },
  ];
  const focus = [];
  for (const c of cases) {
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, c.vp, c.loggedIn, { reduced: c.reduced });
    try {
      const fogCurve = await ev(page, 'fogCurve');
      const fogOk = fogCurve && fogCurve.filter(x => x.fog <= .5).every(x => x.opacity === 1 && x.visible) &&
        fogCurve.filter(x => x.fog >= .7).every(x => x.opacity === 0 && !x.visible) &&
        fogCurve.slice(3, 11).every((x, i, a) => i === 0 || x.opacity <= a[i - 1].opacity) &&
        fogCurve.slice(3, 11).every((x, i, a) => i === 0 || a[i - 1].opacity - x.opacity <= .26);
      add(`${c.tag} 焦点 浓雾 0.5→0.7 单调衰减且 0.7 起不渲染`, fogOk, fogCurve, '[探针] 雾值曲线');
      const diag = await ev(page, 'meshDiag');
      add(`${c.tag} 焦点 列车活动范围净空 ≥ 50 m`, diag.minClear >= 50, { minClear: diag.minClear }, '[探针] meshDiag');
      for (const map of ['port', 'bay']) {
        const cur = await st(page);
        if (cur.courseId !== map) {
          const targetIdx = map === 'port' ? 0 : 1;
          const steps = (targetIdx - cur.courseIndex + 6) % 6;
          for (let i = 0; i < steps; i++) await clickReal(page, cdp, c.vp, '#next');
        }
        let guard = 0;
        while ((await st(page)).weather !== 'clear' && guard++ < 12) await clickReal(page, cdp, c.vp, '#weather');
        const e0 = await ev(page, 'eventInfo');
        const target = e0.distance;
        for (const view of [0, 1]) {
          await clickReal(page, cdp, c.vp, '#start');
          await ev(page, 'countdown');
          if ((await st(page)).view !== view) await clickView(page);
          const stages = [
            { name: 'o10', d: target - 183 }, { name: 'o40', d: target - 179 }, { name: 'o75', d: target - 174 },
            { name: 'o100', d: target - 140 }, { name: 'out50', d: target - 98 }, { name: 'out15', d: target - 92 },
          ];
          const drive = await driveThrough(page, { stages, shotDir: SHOTS, tag: `d10fix-focus-${c.tag}-${map}-v${view}`, maxSteps: 3200 });
          const rows = drive.samples.map(s => ({
            name: s.name, d: s.d, opacity: s.event?.pose.opacity, visible: s.event?.pose.visible, view: s.event?.view,
            inView: s.event?.inView, boxDiff: s.ab?.boxDiff, total: s.ab?.total, roadDiff: s.ab?.roadDiff,
            carDiff: s.ab?.carDiff, blowout: s.ab?.blowout, maxDelta: s.ab?.maxDelta, hudSame: s.ab?.hudSame, glError: s.glState?.error,
          }));
          const ok = drive.reached === 6 && rows.length === 6 &&
            rows.every(r => r.visible && r.boxDiff > 0 && r.roadDiff === 0 && r.carDiff === 0 && r.hudSame && r.blowout < 60 && r.glError === 0);
          add(`${c.tag} 焦点 ${map}/视角${view} 完整渐变可辨且净空/叠亮达标`, ok, rows, '真实连续驾驶+同帧 A/B');
          focus.push({ tag: c.tag, map, view, rows });
          await clickReal(page, cdp, c.vp, '#pause');
          await clickReal(page, cdp, c.vp, '#exit');
        }
      }
      add(`${c.tag} 焦点 无写类 RPC 与脚本错误`, errs.length === 0 && blocked.length === 0, { errs, blocked }, '模拟SDK');
    } finally { await ctx.close(); }
  }
  fs.writeFileSync(path.join(OUT, 'd10-fix-focus.json'), JSON.stringify(focus, null, 2));
}


// 像素来源诊断：分开测量直接投影、倒影 pass、泛光对 roadDiff/carDiff/blowout 的贡献，
// 并对照 a2659f5 验证关闭事件时场景画面一致。
async function verifyDiag(browser) {
  console.log('[D10 像素来源诊断：PC 减少动态，事件直接/倒影/泛光分离 + 关闭事件场景基线对照]');
  const vp = VIEWPORTS[2], out = { baseline: null, diag: [] };
  const stagesOf = target => [
    { name: 'o40', d: target - 179 }, { name: 'o100', d: target - 140 }, { name: 'out50', d: target - 98 },
  ];
  const openAndDrive = async (page, cdp, map, view, target, stages, tag) => {
    const cur = await st(page);
    if (cur.courseId !== map) {
      const idx = map === 'port' ? 0 : 1, steps = (idx - cur.courseIndex + 6) % 6;
      for (let i = 0; i < steps; i++) await clickReal(page, cdp, vp, '#next');
    }
    let guard = 0;
    while ((await st(page)).weather !== 'clear' && guard++ < 12) await clickReal(page, cdp, vp, '#weather');
    await clickReal(page, cdp, vp, '#start');
    await ev(page, 'countdown');
    if ((await st(page)).view !== view) await clickView(page);
    const drive = await driveThrough(page, { stages, shotDir: SHOTS, tag, maxSteps: 3200 });
    return { target, drive };
  };
  // 1) 关闭事件时场景与基线逐像素一致（同状态同驾驶）
  {
    const cur = await makePage(browser, vp, false, { reduced: true });
    const base = await makePage(browser, vp, false, { reduced: true, baseline: true });
    try {
      const s1 = await openAndDrive(cur.page, cur.cdp, 'port', 0, 1720, [stagesOf(1720)[0]], 'd10fix-diag-base-cur');
      const s0 = await openAndDrive(base.page, base.cdp, 'port', 0, 1720, [stagesOf(1720)[0]], 'd10fix-diag-base-ref');
      const h1 = await ev(cur.page, 'frameHash', true), h0 = await ev(base.page, 'frameHash', true);
      out.baseline = { current: h1, baseline: h0, equal: h1.hash === h0.hash && h1.w === h0.w && h1.h === h0.h };
      add('关闭事件时场景画面与 a2659f5 基线逐像素一致', out.baseline.equal, out.baseline, '[探针] frameHash');
    } finally { await cur.ctx.close(); await base.ctx.close(); }
  }
  // 2) roadDiff / carDiff / blowout 像素来源分解
  {
    const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, false, { reduced: true });
    try {
      for (const [map, view] of [['port', 0], ['port', 1], ['bay', 1], ['bay', 0]]) {
        const { drive } = await openAndDrive(page, cdp, map, view, targetOf(map), stagesOf(targetOf(map)).map(x => ({ ...x, diag: true })), `d10fix-diag-${map}-v${view}`);
        for (const s of drive.samples) {
          const d = s.diag;
          const row = { map, view, stage: s.name, opacity: s.event?.pose.opacity, box: d.box, carBox: d.carBox,
            roadPolyY: d.roadPolyY, total: d.total, road: d.road, roadMirror: d.roadMirror, roadBloom: d.roadBloom,
            roadDirect: d.roadDirect, roadBox: d.roadBox, roadY: d.roadY,
            car: d.car, carMirror: d.carMirror, carBloom: d.carBloom, carDirect: d.carDirect,
            blow: d.blow, blowMirror: d.blowMirror, blowBloom: d.blowBloom, blowDirect: d.blowDirect, brighter: d.brighter, darker: d.darker, samples: d.samples };
          out.diag.push(row);
          console.log('  [diag]', map, 'v' + view, s.name, JSON.stringify({ road: row.road, rM: row.roadMirror, rB: row.roadBloom, rD: row.roadDirect, rBox: row.roadBox, roadY: row.roadY, car: row.car, blow: row.blow, bM: row.blowMirror, bB: row.blowBloom, bD: row.blowDirect, br: row.brighter, dk: row.darker }));
        }
        await clickReal(page, cdp, vp, '#pause'); await clickReal(page, cdp, vp, '#exit');
      }
      add('诊断阶段无写类 RPC 与脚本错误', errs.length === 0 && blocked.length === 0, { errs, blocked }, '模拟SDK');
    } finally { await ctx.close(); }
  }
  fs.writeFileSync(path.join(OUT, 'd10-fix-diag.json'), JSON.stringify(out, null, 2));
}
function targetOf(map){return map === 'port' ? 1720 : 1680}

// 竖屏减少动态车头视角遮挡物定位：记录事件投影框与生产网格射线命中。
async function verifyOcc(browser) {
  console.log('[D10 遮挡物定位：竖屏402x776 减少动态 夜港车头视角]');
  const vp=VIEWPORTS[0],out=[];
  const {ctx,page,cdp}=await makePage(browser,vp,false,{reduced:true});
  try{
    let guard=0;while((await st(page)).weather!=='clear'&&guard++<12)await clickReal(page,cdp,vp,'#weather');
    const target=(await ev(page,'eventInfo')).distance;
    await clickReal(page,cdp,vp,'#start');await ev(page,'countdown');
    const wantView=Number(process.env.D10_OCC_VIEW||1);if((await st(page)).view!==wantView)await clickView(page);
    const stages=[{name:'o10',d:target-183},{name:'o40',d:target-179},{name:'o75',d:target-174},
      {name:'o100',d:target-140},{name:'out50',d:target-98},{name:'out15',d:target-92}].map(x=>({...x,occ:true}));
    const drive=await driveThrough(page,{stages,shotDir:SHOTS,tag:'d10fix-occ-portrait-nose',maxSteps:3200});
    for(const sample of drive.samples){
      const d=sample.occ;
      out.push({stage:sample.name,d:sample.d,opacity:sample.event?.pose.opacity,boxDiff:sample.ab?.boxDiff,...d});
      console.log('  [occ]',sample.name,JSON.stringify({box:d.box,inView:d.inView,onScreen:d.onScreen,blocked:d.blocked,rail:d.rail,land:d.land,centerProj:d.centerProj,hits:d.hits}));
    }
  }finally{await ctx.close()}
  fs.writeFileSync(path.join(OUT,'d10-fix-occ.json'),JSON.stringify(out,null,2));
}

// 同帧候选网格扫描：保持真实驾驶帧，仅替换事件规格，评估可见性/净空/安全。
async function verifyScan(browser) {
  console.log('[D10 同帧候选扫描：竖屏402x776 减少动态 夜港车头视角]');
  const vp=VIEWPORTS[0],out=[];
  const cands=[];
  for(const distance of [260])for(const side of [-1])for(const offset of [55,60,65,70,75,80])
   for(const height of [24,36,48,60])cands.push([distance,side,offset,height]);
  const {ctx,page,cdp}=await makePage(browser,vp,false,{reduced:true});
  try{
    let guard=0;while((await st(page)).weather!=='clear'&&guard++<12)await clickReal(page,cdp,vp,'#weather');
    const target=(await ev(page,'eventInfo')).distance;
    await clickReal(page,cdp,vp,'#start');await ev(page,'countdown');
    if((await st(page)).view!==1)await clickView(page);
    const stages=[{name:'o10',d:target-183},{name:'o40',d:target-179},{name:'o75',d:target-174},{name:'o100',d:target-140},{name:'out50',d:target-98},{name:'out15',d:target-92}].map(x=>({...x,scan:true,cands}));
    const drive=await driveThrough(page,{stages,shotDir:null,tag:'d10fix-scan',maxSteps:3200});
    for(const sample of drive.samples){
      const rows=sample.scan;
      const good=rows.filter(r=>r.meshClear>=50&&r.inView>0&&r.boxDiff>0&&r.roadDiff===0&&r.carDiff===0&&r.blowout<60);
      out.push({stage:sample.name,d:sample.d,good:good.length,rows});
      console.log('  [scan]',sample.name,'d',sample.d,'good',good.length,'top',JSON.stringify(good.slice(0,10).map(x=>({c:x.c,meshClear:x.meshClear,inView:x.inView,boxDiff:x.boxDiff}))));
    }
  }finally{await ctx.close()}
  fs.writeFileSync(path.join(OUT,'d10-fix-scan.json'),JSON.stringify(out,null,2));
}
async function verifyLaps(browser) {
  console.log('[D10 多圈次真实单圈：夜港列车与海湾鲸群各两圈]');
  const vp = VIEWPORTS[2];
  const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, false, { reduced: false });
  try {
    for (const map of ['port', 'bay']) {
      const cur = await st(page);
      if (cur.courseId !== map) await clickReal(page, cdp, vp, '#next');
      const info0 = await ev(page, 'eventInfo');
      const laps = [];
      for (let lap = 1; lap <= 2; lap++) {
        await clickReal(page, cdp, vp, '#trial');
        await ev(page, 'countdown');
        const drive = await driveThrough(page, {
          stages: [{ name: `lap${lap}-window`, d: info0.distance - 120 }], shotDir: SHOTS, tag: `d10-lap-${map}`, maxSteps: 6000,
        });
        const pose = drive.samples[0]?.event?.pose;
        laps.push({ lap, reached: drive.reached, d: drive.samples[0]?.d, opacity: pose?.opacity, offset: pose?.offset,
          shot: drive.samples[0]?.shot, ab: drive.samples[0]?.ab, phase: (await st(page)).phase });
        await clickReal(page, cdp, vp, '#pause');
        await clickReal(page, cdp, vp, '#exit');
      }
      add(`${map} 连续两圈真实单圈驾驶中事件复现且状态一致`,
        laps.every(l => l.reached === 1 && l.opacity === 1) &&
        JSON.stringify(laps[0].offset) === JSON.stringify(laps[1].offset) &&
        laps[0].ab?.boxDiff > 40 && laps[1].ab?.boxDiff > 40 &&
        laps[0].ab.roadDiff === 0 && laps[1].ab.roadDiff === 0,
        laps, '真实 #trial 单圈连续驾驶两圈');
    }
    add('多圈次驾驶无写类 RPC 与脚本错误', errs.length === 0 && blocked.length === 0 &&
      !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
      { errs, blocked }, '模拟SDK+拦截');
  } finally { await ctx.close(); }
}

const median = arr => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
async function verifyPerformance(browser) {
  console.log('[D10 性能对比 基线 a2659f5]');
  const perf = { method: {
    browser: '桌面 Chrome 159 (Playwright channel=chrome, WebGL2/SwiftShader)',
    network: '离线 game.invalid + 模拟 SDK + 合成存档',
    controls: '替换 rAF 主循环，固定 1/60 物理步与相同转向/加速序列；reducedMotion=no-preference；scale3D=1；相同视口、起始路程与画质',
    frameSampling: '事件全显阶段：夜港 d=1580（相对事件 -140 m）与海湾 d=1540（相对事件 -140 m），固定相机位置与画质，各 120 帧预热 + 240 帧 render()+telemetry() 墙钟耗时取中位数/P95',
    switchSampling: '12/24 次 loadCourse(0/1) 切图耗时中位数/P95；WebGL2 create/delete 计数跟踪活动资源；着色器链接与绘制后 GL 状态检查',
    caveat: 'SwiftShader CPU 光栅化不代表真实 GPU；动态画质自适应关闭；渲染采样固定在事件全显窗口内以测到事件绘制开销；基线与当前交替 7 轮取中位数',
  }, viewports: {} };
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    const trials = { baseline: [], current: [] };
    for (let t = 0; t < 7; t++) {
      for (const kind of t % 2 === 0 ? ['baseline', 'current'] : ['current', 'baseline']) {
        const { ctx, page, errs } = await makePage(browser, vp, false, { baseline: kind === 'baseline', glCounter: true, reduced: false });
        try {
          const portSetup = await ev(page, 'perfSetup', 0, 1580, 58, 'clear', 0);
          await ev(page, 'perfFrameEvent', 120, 1580);
          const portF = await ev(page, 'perfFrameEvent', 240, 1580);
          const g0 = await ev(page, 'glStats');
          const sw12 = await ev(page, 'perfSwitch', 12);
          const g1 = await ev(page, 'glStats');
          const sw24 = await ev(page, 'perfSwitch', 24);
          const g2 = await ev(page, 'glStats');
          const baySetup = await ev(page, 'perfSetup', 1, 1540, 58, 'clear', 0);
          await ev(page, 'perfFrameEvent', 120, 1540);
          const bayF = await ev(page, 'perfFrameEvent', 240, 1540);
          const shader = await ev(page, 'shaderStatus');
          const glState = await ev(page, 'glState');
          trials[kind].push({ portSetup, baySetup, portF, bayF, sw12, sw24, g0, g1, g2, shader, glState, errs });
        } finally { await ctx.close(); }
      }
    }
    const summary = {};
    for (const kind of ['baseline', 'current']) {
      const arr = trials[kind];
      summary[kind] = {
        portMedian: median(arr.map(x => x.portF.median)), portP95: median(arr.map(x => x.portF.p95)),
        bayMedian: median(arr.map(x => x.bayF.median)), bayP95: median(arr.map(x => x.bayF.p95)),
        switch12Median: median(arr.map(x => x.sw12.median)), switch24Median: median(arr.map(x => x.sw24.median)),
        gl0: arr[0].g0, gl12: arr[0].g1, gl24: arr[0].g2, shader: arr[0].shader, glState: arr[0].glState,
        trials: arr.map(x => ({ portMedian: x.portF.median, portP95: x.portF.p95, bayMedian: x.bayF.median, bayP95: x.bayF.p95,
          switch12: x.sw12.median, switch24: x.sw24.median })),
      };
    }
    perf.viewports[vp.name] = summary;
    const b = summary.baseline, c = summary.current;
    add(`${vp.name} 事件窗口帧时间中位数与 P95 相对基线 a2659f5 无明显退化`,
      c.portMedian <= b.portMedian + .5 && c.bayMedian <= b.bayMedian + .5 &&
      c.portP95 <= b.portP95 + 1.5 && c.bayP95 <= b.bayP95 + 1.5,
      { baseline: { port: [b.portMedian, b.portP95], bay: [b.bayMedian, b.bayP95] },
        current: { port: [c.portMedian, c.portP95], bay: [c.bayMedian, c.bayP95] } }, '7 轮交替同条件采样');
    add(`${vp.name} 含事件固定图切图耗时与基线相当`,
      c.switch12Median <= b.switch12Median * 1.35 + 8 && c.switch24Median <= b.switch24Median * 1.35 + 8,
      { baseline: [b.switch12Median, b.switch24Median], current: [c.switch12Median, c.switch24Median] }, '12/24 次切图');
    add(`${vp.name} 反复切图后 WebGL 活动资源仅常驻 +1 事件网格且无泄漏、着色器链接与渲染状态正确`,
      ['buffer', 'vertexArray', 'texture', 'framebuffer', 'program', 'shader'].every(k =>
        c.gl0[k] === c.gl12[k] && c.gl12[k] === c.gl24[k]) &&
      c.gl0.buffer === b.gl0.buffer + 1 && c.gl0.vertexArray === b.gl0.vertexArray + 1 &&
      c.gl0.texture === b.gl0.texture && c.gl0.framebuffer === b.gl0.framebuffer &&
      c.gl0.program === b.gl0.program && c.gl0.shader === b.gl0.shader &&
      c.gl24.created - c.gl0.created === c.gl24.deleted - c.gl0.deleted &&
      c.shader.linkFailures === 0 && c.shader.linked === c.shader.programs && c.shader.cityLinked === true &&
      c.shader.eventOpacityUniform === true && c.glState.depthMask === true && !c.glState.blend && c.glState.error === 0,
      { baseline: [b.gl0, b.gl12, b.gl24], current: [c.gl0, c.gl12, c.gl24, c.shader, c.glState],
        note: '相对基线固定 +1 buffer/VAO 为常驻单张事件网格；12/24 次切图后活动对象零增长、create/delete 等量配对' },
      'WebGL2 create/delete 计数+GL 状态');
  }
  fs.writeFileSync(path.join(OUT, 'performance.json'), JSON.stringify(perf, null, 2));
}

async function verifyRegressions(browser) {
  console.log('[D10 全量回归：R1/R2/每日/旧地图/影子/杯赛/A/B/C/E1/存档/分享]');
  const vp = VIEWPORTS[2];
  const { ctx, page, cdp, errs, blocked } = await makePage(browser, vp, true, { reduced: true });
  try {
    // 1. R1 六景观网格哈希与基线 a2659f5 完全一致（事件不改变原有几何与轨道）
    const basePage = await makePage(browser, vp, true, { baseline: true, reduced: true });
    let baseFp;
    try { baseFp = []; for (let i = 0; i < 6; i++) baseFp.push(await ev(basePage.page, 'r1Fingerprint', i)); }
    finally { await basePage.ctx.close(); }
    const fp = []; for (let i = 0; i < 6; i++) fp.push(await ev(page, 'r1Fingerprint', i));
    const geom = arr => arr.map(x => ({ id: x.id, L: x.L, bends: x.bends, hashes: x.hashes, counts: x.counts }));
    add('R1 六景观坐标、弯道、网格与基线 a2659f5 一致且仅夜港/海湾有事件',
      JSON.stringify(geom(fp)) === JSON.stringify(geom(baseFp)) &&
      JSON.stringify(fp.map(x => x.event)) === JSON.stringify(['train', 'whales', null, null, null, null]),
      fp.map((x, i) => ({ id: x.id, event: x.event, hashes: x.hashes, baseHashes: baseFp[i].hashes,
        match: JSON.stringify(x.hashes) === JSON.stringify(baseFp[i].hashes) && JSON.stringify(x.bends) === JSON.stringify(baseFp[i].bends) })),
      '[探针] 网格哈希');
    // 2. R1/R2 地图码与地图册
    await clickReal(page, cdp, vp, '#mapBook');
    const styleBtns = [];
    for (const s of ['#routeStyleH', '#routeStyleT', '#routeStyleM']) styleBtns.push({ sel: s, ...await ev(page, 'layout', s) });
    await clickReal(page, cdp, vp, '#routeStyleH');
    await clickReal(page, cdp, vp, '#mapBook');
    const r2h = await st(page);
    const r2Event = await ev(page, 'eventInfo');
    await page.locator('#routeInput').fill('R1-0000001');
    await clickReal(page, cdp, vp, '#importRoute');
    const r1 = await st(page);
    const r1Event = await ev(page, 'eventInfo');
    add('R2 随机赛道与 R1 地图码载入正常且随机图不继承场景事件',
      styleBtns.every(b => b.reachable) && /^R2-H-/.test(r2h.code) && r2Event === null &&
      r1.code === 'R1-0000001' && r1Event === null && r1.previewPath && r1.roadVertices > 0,
      { styles: styleBtns.map(b => b.reachable), r2h: r2h.code, r2Event, r1: r1.code, r1Event }, '真实地图册表单');
    await exitRace(page, cdp, vp);
    // 3. 每日挑战仍只接受 R1
    await clickReal(page, cdp, vp, '#dailyButton');
    await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, null, { timeout: 8000 });
    const dailyMeta = (await st(page)).dailyMeta;
    const dailyPreview = await page.locator('#dailyRoute').getAttribute('d');
    const dp = await ev(page, 'dailyProbe');
    await clickReal(page, cdp, vp, '#dailyStart');
    const ds = await st(page);
    add('每日挑战预览与真实开赛仍只接受 R1，拒绝 R2 且分享文本可用',
      dp.previewR2.startsWith('rejected') && dp.startR2 === false && dp.previewR1 === 'allowed' &&
      dp.previewCode === 'R1-0000001' && dp.startedCourse === 'R1-0000001' &&
      ds.daily && ds.activeTrialRule === 1 && /^R1-/.test(ds.code || '') && ds.previewPath === dailyPreview,
      { dailyMeta, ...dp, dailyState: { daily: ds.daily, rule: ds.activeTrialRule, code: ds.code } }, '真实每日面板+开赛+只读探针');
    await exitRace(page, cdp, vp);
    await clickReal(page, cdp, vp, '#dailyButton');
    await page.waitForFunction(() => !document.getElementById('dailyShare').hidden, null, { timeout: 8000 });
    await clickReal(page, cdp, vp, '#dailyShare');
    await page.waitForTimeout(80);
    const share = await page.evaluate(async () => ({
      text: document.getElementById('dailyShareText').value || await navigator.clipboard.readText().catch(() => ''),
      state: document.getElementById('dailyShareState').textContent,
    }));
    add('每日分享文本保留 R1 赛题与平台 sharecode',
      share.text.includes('sharecode=QRQW5M6N5G') && share.text.includes('1.1') && !share.text.includes('R2-'),
      share, '真实分享按钮');
    await clickReal(page, cdp, vp, '#dailyClose');
    // 4. 影子/单圈入口与 A5 新旧规则
    await clickReal(page, cdp, vp, '#trial');
    const v2 = await st(page);
    await exitRace(page, cdp, vp);
    if ((await page.evaluate(() => document.getElementById('moreTools').getAttribute('aria-expanded'))) !== 'true') await clickReal(page, cdp, vp, '#moreTools');
    await clickReal(page, cdp, vp, '#legacyTrial');
    const v1 = await st(page);
    await exitRace(page, cdp, vp);
    add('A5 新规则/经典规则单圈与影子入口保持',
      v2.trial && v2.activeTrialRule === 2 && v2.activeLAPS === 1 && v2.cars === 1 &&
      v1.trial && v1.activeTrialRule === 1 && v1.activeLAPS === 1 && v1.cars === 1,
      { v2: { rule: v2.activeTrialRule, LAPS: v2.activeLAPS, cars: v2.cars }, v1: { rule: v1.activeTrialRule, LAPS: v1.activeLAPS, cars: v1.cars } }, '真实入口');
    // 5. B1/B2/B3 赛制与 E1 复盘
    const modes = await ev(page, 'modeProbes');
    add('B1 淘汰赛 / B3 追击与检查点 / 海湾禁入规则保持',
      modes.b1.elimination && modes.b1.LAPS === 5 && modes.b1.cars === 6 &&
      modes.pursuit.pursuit && modes.pursuit.cars === 2 && modes.pursuit.gap === 80 &&
      modes.checkpoint.checkpoint && modes.checkpoint.remaining === 9 && modes.checkpoint.points === 3 &&
      modes.bayFree.pursuit === 'blocked' && modes.bayFree.checkpoint === 'blocked',
      modes, '[探针] 规则');
    await clickReal(page, cdp, vp, '#moreModes');
    const mt = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
    add('B2 雾岭下行与 B3 赛制面板入口可见',
      mt.includes('雾岭下行') && mt.includes('追击赛') && mt.includes('检查点续时') && (await ev(page, 'layout', '#descentStart')).reachable,
      { text: mt.slice(0, 160) }, '真实面板');
    await clickReal(page, cdp, vp, '#modesClose');
    // 6. C 生涯/章节与 E1 复盘
    await ev(page, 'setChapterRaw', JSON.stringify({ version: 1,
      stages: Object.fromEntries(['port-podium', 'port-link', 'port-elimination', 'bay-time', 'bay-clean', 'bay-pursuit'].map(id => [id, { stars: 3, bestTimeMs: 30000 }])),
      awarded: [] }));
    await clickReal(page, cdp, vp, '#careerButton');
    await clickReal(page, cdp, vp, '#careerTabs button:nth-child(4)');
    await clickReal(page, cdp, vp, '#careerList article:nth-of-type(4) button');
    const ch = await st(page);
    add('C 生涯海湾关卡真实入口与赛制保持', ch.chapterRun?.id === 'bay-time' && ch.courseId === 'bay' && ch.activeLAPS === 1 && ch.cars === 1,
      { id: ch.chapterRun?.id, course: ch.courseId, LAPS: ch.activeLAPS, cars: ch.cars }, '真实章节按钮');
    await exitRace(page, cdp, vp);
    if (await page.evaluate(() => document.getElementById('career').open)) await clickReal(page, cdp, vp, '#careerClose');
    const si = await ev(page, 'seasonIndices');
    add('三站/六站杯赛顺序与 R1 校验不变', si.three.join(',') === '5,1,3' && si.six.join(',') === '5,0,1,2,3,4' && si.r1 === true,
      si, '[探针] 只读');
    // 7. 存档与分享
    const snap = await ev(page, 'cloudProbe');
    const keys = await page.evaluate(() => ({
      record: localStorage.getItem('nightshift-record-v1-weather-auto-standard-6'),
      career: localStorage.getItem('nightshift-career-v1'),
      cup3: localStorage.getItem('nightshift-cup-v1-3'),
      dailyPlayer: localStorage.getItem('nightshift-daily-player'),
      maps: localStorage.getItem('nightshift-maps-v1'),
    }));
    const base = baseSave(true);
    add('存档快照完整、旧数据未污染、无写类 RPC 与脚本错误',
      keys.record === base['nightshift-record-v1-weather-auto-standard-6'] &&
      keys.career === base['nightshift-career-v1'] && keys.cup3 === base['nightshift-cup-v1-3'] &&
      keys.dailyPlayer === base['nightshift-daily-player'] &&
      snap.snapshot.failed.length === 0 && snap.snapshot.data['nightshift-maps-v1'] === BASE_MAPS &&
      errs.length === 0 && blocked.length === 0 && !(await ev(page, 'rpc')).some(c => CLOUD_OVERWRITE.includes(c.name)),
      { keys, failed: snap.snapshot.failed, snapshotKeys: Object.keys(snap.snapshot.data).length, errs, blocked,
        rpc: (await ev(page, 'rpc')).map(c => c.name) }, 'collectSave+模拟SDK');
  } finally { await ctx.close(); }
}

function verifyLocalSuites() {
  const suites = [
    'd10-scenic-events', 'd10-scenic-occlusion', 'd9-r2-core', 'd9-r2-fallback', 'd9-r2-play', 'd9-r2-book', 'd9-r2-cloud', 'd9-r2-daily',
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

function verifyExistingPlaywright() {
  const suites = [
    'daily-page', 'device-verification', 'daily-share', 'daily-share-autoopen', 'top-menu-bar', 'nonrace-layout',
    'logged-in-ui', 'cloud-save-ux', 'a5-restore-undo-browser', 'a5-trial-entry-browser', 'a5-rule-isolation-browser',
    'a5-v2-physics-browser', 'portrait-zoom-button', 'text-selection-guard', 'wechat-longpress', 'account-ui', 'username-toolbar',
    'd1-bay-lighthouse-browser', 'd2-e1-browser', 'd3-d4-browser', 'd5-d6-browser', 'd7-d8-browser',
    'b1-elimination-browser', 'b3-checkpoint-browser', 'b3-pursuit-browser', 'b2-mist-descent-browser', 'c-career-browser',
  ];
  const rows = [];
  for (const s of suites) {
    let out = '', ok = false;
    const _t0 = Date.now();
    try {
      out = execFileSync(process.execPath, [path.join(ROOT, 'tests', s + '.cjs')], {
        cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 1800000,
        env: { ...process.env, NODE_PATH: execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim() },
      });
      ok = true;
    } catch (e) { out = (e.stdout || '') + '\n' + (e.stderr || ''); }
    rows.push({ name: s, ok, ms: Date.now() - _t0, tail: out.trim().split('\n').slice(-3).join(' | ') });
    console.log('  [existing]', ok ? 'OK  ' : 'FAIL', s, ((Date.now() - _t0) / 1000).toFixed(1) + 's', rows[rows.length - 1].tail.slice(0, 140));
    add(`既有 Playwright 回归 ${s} 通过`, ok, rows[rows.length - 1].tail, '浏览器回归');
  }
  return rows;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const part = (process.argv.find(a => a.startsWith('--part=')) || '--part=all').slice(7);
  const browser = await chromium.launch({ channel: 'chrome' });
  const started = Date.now();
  try {
    let perf = null, local = null, existing = null;
    if (part === 'all' || part === 'matrix') await verifyMatrix(browser);
    if (part === 'all' || part === 'deep') await verifyVisualDeep(browser);
    if (part === 'all' || part === 'scan') await verifyScan(browser);
    if (part === 'all' || part === 'occ') await verifyOcc(browser);
    if (part === 'all' || part === 'diag') await verifyDiag(browser);
    if (part === 'all' || part === 'focus') await verifyFocus(browser);
    if (part === 'all' || part === 'laps') await verifyLaps(browser);
    if (part === 'all' || part === 'perf') await verifyPerformance(browser);
    if (part === 'all' || part === 'regress') await verifyRegressions(browser);
    if (part === 'all' || part === 'local') local = verifyLocalSuites();
    if (part === 'all' || part === 'existing') existing = verifyExistingPlaywright();
    const pass = results.filter(r => r.ok).length, fail = results.length - pass;
    const report = {
      meta: {
        at: new Date().toISOString(), elapsedMs: Date.now() - started, node: process.version,
        browser: '桌面 Chrome 159 via Playwright channel=chrome（WebGL2/SwiftShader）',
        env: '离线 game.invalid + 模拟 SDK + 合成存档；合成账号 10007；桌面模拟不描述为实体手机实测',
        part,
        productSha256: crypto.createHash('sha256').update(fs.readFileSync(HTML)).digest('hex'),
        baselineSha256: BASELINE_HASH,
      },
      summary: { total: results.length, pass, fail },
      results, perf, local, existing,
    };
    const name = part === 'all' ? 'd10-fix-browser-report.json' : `d10-fix-${part}-report.json`;
    fs.writeFileSync(path.join(OUT, name), JSON.stringify(report, null, 2));
    console.log(`汇总 [${part}]：${pass}/${results.length} 通过，${fail} 失败`);
    for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
    if (fail) process.exitCode = 1;
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
