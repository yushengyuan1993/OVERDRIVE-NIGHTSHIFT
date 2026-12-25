// 只在第一次需要某一级细节时上传网格。换色与切换车辆不创建新缓冲区。
const bodies=fleet.map(()=>[]),showEye=[-2.12,2.58,-7.65];
const bodyFor=(model,lod)=>bodies[model][lod]??=makeRacer(model,lod);
const finishes=[['原厂',null],['冰川白','#eaf1fa'],['曜石黑','#191d2b'],['绯红','#ee1b36'],['钴蓝','#176bfa'],['幻彩紫','#9846ed'],['流金','#ffb439']];
const flames=[['原厂',null],['冰蓝','#36caff'],['熔橙','#ff6318'],['霓紫','#ce60ff'],['薄荷','#40ffbd'],['桃红','#ff2787']];
finishes.push(['星芒金线','#15c3ae']);
flames.push(['日冕金','#ffe855']);
let custom=fleet.map(()=>[0,0]),numbers=fleet.map((_,i)=>modelNumber(i));
const finishOf=(i,pair)=>finishes[pair[0]][1]||colors[i][0];
const flameOf=(i,pair)=>flames[pair[1]][1]||colors[i][2];
function setRacerPass(pos,basis,studio=false){
 const u=racer.u;
 gl.useProgram(racer.p);setAtmosphere(u);
 sampler(u.decals,decals,3);
 gl.uniform3fv(u.eye,pos);gl.uniformMatrix3fv(u.cam,false,basis);
 gl.uniform2f(u.extent,cam.ex,cam.ey);gl.uniform2f(u.offset,cam.ox||0,cam.oy||0);
 gl.uniform1i(u.studio,studio);gl.uniform1f(u.clockTime,reduced.matches?0:seconds);
 gl.uniform3fv(u.lightA,rgb(studio?'#5dcaff':blue));gl.uniform3fv(u.lightB,rgb(studio?'#b599ff':pink));
 gl.uniform2f(u.deposits,studio?0:weather.wet,studio?0:weather.snow);
 gl.uniform1f(u.ghostAlpha,0);
}
function drawRacer(model,lod,a,pair,speed,brake,slide,thrust,over,number=modelNumber(model)){
 const u=racer.u,mesh=bodyFor(model,lod);
 gl.uniform1f(u.modelRow,number);
 gl.uniform1i(u.signature,pair[0]===7);
 gl.uniform1i(u.iridescent,pair[0]===5);
 gl.uniform3fv(u.paint,rgb(finishOf(model,pair)));gl.uniform3fv(u.trim,rgb(colors[model][1]));
 gl.uniform3fv(u.plasma,rgb(flameOf(model,pair)));
 gl.uniform4f(u.motion,speed,brake,slide,thrust);gl.uniform1f(u.over,over);
 gl.uniform3fv(u.origin,a.p);gl.uniformMatrix3fv(u.axes,false,cols(a.r,a.u,a.f));
 gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}
function renderGarage(g=garageView){
 const b=g.box,model=g.model,brake=g.mode===1?1:0;
 const wave=reduced.matches?1:sin(seconds*1.62);
 const slide=g.mode===2?wave:0,over=g.mode===4?1:0;
 const thrust=g.mode>=3?1:g.mode===2?.55:0;
 const focal=min(b.width/(6.75+thrust*.82),b.height/(4.43+thrust*.47))*7.6*g.zoom;
 const ox=(2*b.left+b.width)/W-1,oy=1-(2*b.top+b.height)/H;
 const target=[0,.80,0],reach=7.6*cos(g.pitch);
 eye=[-sin(g.yaw)*reach,target[1]+7.6*sin(g.pitch),-cos(g.yaw)*reach];
 const f=unit(sub(target,eye)),r=unit(cross(UP,f)),u=cross(f,r);
 cam={f,r,u,ex:W/(2*focal),ey:H/(2*focal),ox,oy};
 const bob=reduced.matches?0:.045*sin(seconds*2.4);
 const a={p:[0,.35+bob,0],f:AZ,r:unit([1,-slide*.15,0])};
 a.u=cross(a.f,a.r);
 const basis=cols(r,u,f),flip=([x,y,z])=>[x,-y,z];
 const draw=lod=>drawRacer(model,lod,a,g.pair,g.mode?1:0,brake,slide,thrust,over,g.number);
 output(mirror);gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,1);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 setRacerPass(flip(eye),cols(flip(r),flip(u),flip(f)),true);draw(1);
 output(colorPass);gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);
 gl.useProgram(studioFloor.p);gl.bindVertexArray(null);
 const loc=studioFloor.u;
 gl.uniform3fv(loc.eye,eye);gl.uniformMatrix3fv(loc.cam,false,basis);
 gl.uniform2f(loc.extent,cam.ex,cam.ey);gl.uniform2f(loc.offset,ox,oy);
 gl.uniform3fv(loc.accent,rgb(flameOf(model,g.pair)));sampler(loc.reflection,mirror.tex);
 gl.drawArrays(gl.TRIANGLES,0,3);
 gl.enable(gl.DEPTH_TEST);setRacerPass(eye,basis,true);draw(2);post();
}
let W,H,DPR,seconds=0,scale3D=1,eye,cam,frame3D,anchors=[],touch=false,activeAudio=false;
// 只有赛道画布收窄。W、H 始终表示完整操作区，仪表和触控沿用全屏坐标。
let driving=false,sceneWidth=0,sceneLeft=0,edgeShade=null;
const cols=(a,b,c)=>[...a,...b,...c];
// 冲线镜头只向前推演绘制位置。计时、排名、车辆物理和存档均停在过线瞬间。
const visualDistance=c=>finishProgress<0?c.d:c.d+c.v*.135*(1-(1-finishProgress)**2);
const noseView=()=>view===1&&phase!=='home'&&finishProgress<0;
function carMatrix(c){
 const a=visualTrackAt(visualDistance(c));
 const sway=c.steer;
 const yaw=c.yaw??yawOf(c);
 const f=unit(mv(a.f,a.r,yaw));
 const r=unit(mv(unit(cross(a.u,f)),a.u,-sway*.155));
 const u=unit(cross(f,r));
 const floating=reduced.matches?0:.046*sin(seconds*3.4+c.id*2);
 const p=point(a,c.x,.31+floating-.062*clamp((c.v||0)/105));
 return {p,r,u,f};
}
function camera(){
 const d=visualDistance(hero),t=visualTrackAt(d),angle=clamp((H/W-.8)*2.4);
 let forward,right,skyUp=t.u,focal;
 if(phase==='home'){
   const sway=reduced.matches?0:sin(seconds*.28);
   const offset=mix(-4.2,-1.55,angle);
   eye=point(t,offset+sway*.3,mix(2.43,2.3,angle),mix(-6.16,-max(7.18,H/W*2.55+2.15),angle));
   const target=point(t,mix(-2.17,.23,angle),mix(1.48,2.15,angle),0);
   forward=unit(sub(target,eye));focal=mix(1.09,.715,angle);
   if(previewSpace?.portrait){
     // 将实测轮廓放进天气栏和操作提示之间，给车身悬浮、尾翼和投影留余量。
     const {top,bottom}=previewSpace,{yaw,width,low,high}=bodyFor(selected,2).portrait;
     const gap=max(1,bottom-top);
     const px=min(W*.79/width,gap*.78/(high-low),H*.91);
     const tilt=(low+high)*.5+Math.atan((top+gap*.54-H*.5)/px);
     eye=point(t,...showEye);
     forward=unit(mv(mv(mul(t.f,cos(yaw)),t.r,sin(yaw)),t.u,Math.tan(tilt)));
     focal=px/H;
   }else if(previewSpace){
     // 将赛车对准选图卡右边的空位。只改变视线与焦距，保留模型比例。
     const {center,width}=previewSpace,pivot=point(t,0,.8);
     // 窗口偏窄时沿观察方向后退，避免最近的尾翼被侧栏裁切。
     eye=mv(pivot,sub(eye,pivot),max(1,1.13*H/width));
     const v=sub(pivot,eye);
     const axis=unit(cross(skyUp,forward));
     const yaw=Math.atan2(dot(v,axis),dot(v,forward))-Math.atan((center-.14*width-W*.5)/(focal*H));
     forward=unit(mv(forward,axis,Math.tan(yaw)));
   }
 }else if(finishProgress>=0){
   const pan=1-(1-finishProgress)**3,side=hero.x>0?-1:1;
   eye=point(t,hero.x+side*pan*mix(4.7,3.6,angle),3.3-pan*1.72,-8.35+pan*3.9-angle*1.4);
   forward=unit(sub(point(t,hero.x,1.23,0),eye));focal=mix(1.02,min(.62,1.4*W/H),angle);
 }else{
   const nose=noseView();
   // 跟车镜头向弯外移动，保持看向出弯点。车头视角不做横向摆动。
   const motion=reduced.matches?0:1,slide=nose?0:drift.angle*motion;
   const speed=drive.rush*motion,shake=motion*(drive.kick*.038+drive.fx*.012+hit*.14);
   const wide=immersive?clamp((W/H-2.1)/.7):0;
   const z=nose?1.68:-8.35-motion*burst*(.72-.36*wide)-angle*1.65-abs(slide)*.88+.26*wide;
   const side=hero.x*(nose?1:.9)-slide*mix(1.33,.79,angle)-drive.flyby*.16*motion;
   const height=(nose?1.37:3.36+wide*.36)+.24*angle-speed*(nose?.1:.35);
   eye=point(t,side+shake*sin(elapsed*104),height+shake*sin(elapsed*78),z);
   const look=visualTrackAt(d+(nose?18:15-angle*3));
   const target=point(look,hero.x*.73+slide*.84,nose?.53-wide*.18:touch&&H<535?-.55-wide*.78:.52,0);
   forward=unit(sub(target,eye));skyUp=unit(mv(lerp(UP,t.u,.7),t.r,slide*.043));
   focal=mix(.96,.73,angle)-(speed*.077+motion*(.067*burst+.046*drive.fx+.028*drive.kick))*(1-wide*.38);
 }
 right=unit(cross(skyUp,forward));
 const vertical=cross(forward,right);
 cam={r:right,u:vertical,f:forward,ex:sceneWidth/(2*H*focal),ey:1/(2*focal)};
 frame3D=t;anchors=cars.map(carMatrix);
}
function project(p){
 const rel=sub(p,eye),z=dot(cam.f,rel);
 return [sceneLeft+sceneWidth*.5*(1+dot(cam.r,rel)/z/cam.ex),H*.5*(1-dot(cam.u,rel)/z/cam.ey),z];
}
function drawMesh(mesh,p=ORIGIN,axes=I){
 gl.uniform3fv(city.u.origin,p);gl.uniformMatrix3fv(city.u.axes,false,axes);
 gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}
function drawScenery(pos,basis,reflect=false){
 const planes=[];
 for(const [axis,extent] of [[0,cam.ex],[3,cam.ey]])for(const sign of [-1,1]){
   const n=[0,1,2].map(j=>extent*basis[j+6]+sign*basis[j+axis]);
   planes.push([...n,-dot(pos,n)]);
 }
 function visible({lo,hi}){
   for(const [x,y,z,d] of planes){
     if(x*(x>0?hi:lo)[0]+y*(y>0?hi:lo)[1]+z*(z>0?hi:lo)[2]+d<0)return false;
   }
   return true;
 }
 gl.uniform3fv(city.u.origin,ORIGIN);gl.uniformMatrix3fv(city.u.axes,false,I);
 for(const mesh of [rails,buildings]){
   gl.bindVertexArray(mesh.vao);
   // 合并相邻可见区间，减少移动端绘制调用。
   let first=-1;
   for(const part of mesh.parts){
     if(visible(part)){
       if(first<0)first=part.first;
     }else if(first>=0){
       gl.drawArrays(gl.TRIANGLES,first,part.first-first);first=-1;
     }
   }
   if(first>=0)gl.drawArrays(gl.TRIANGLES,first,mesh.count-first);
 }
 if(!reflect&&scenicEvent&&(phase==='race'||phase==='count'||phase==='paused'||phase==='finish')){
   const pose=scenicEventPose(scenicEvent,hero.d,L,reduced.matches,weather.fog);
   if(pose.visible){
     // 先写最近表面的深度，避免半透明模型内外层反复叠亮。
     gl.uniform1f(city.u.eventTint,1);gl.colorMask(false,false,false,false);gl.depthMask(true);drawMesh(scenicEvent.mesh,pose.offset);
     gl.colorMask(true,true,true,true);gl.depthFunc(gl.EQUAL);gl.depthMask(false);
     gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
     gl.uniform1f(city.u.eventOpacity,pose.opacity);drawMesh(scenicEvent.mesh,pose.offset);
     gl.uniform1f(city.u.eventOpacity,1);gl.uniform1f(city.u.eventTint,0);gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);
   }
 }
}
const spots=new Float32Array(18);
const mistTints=[[.39,.48,.67],[.67,.59,.61],[.57,.72,.83],[.86,.47,.21],[.45,.29,.76],[.64,.27,.18]];
function setAtmosphere(u){
 gl.uniform3fv(u.horizon,course.horizon);gl.uniform3fv(u.zenith,course.zenith);
 gl.uniform1i(u.zone,theme);
 gl.uniform3fv(u.mistTint,mistTints[theme]);
 gl.uniform3f(u.front,weather.cloud,weather.fog,reduced.matches?0:weather.flash);
 sampler(u.weatherMap,weatherMap,2);
}
function scenePass(reflect){
 const n=frame3D.u;
 const invert=v=>mv(v,n,-2*dot(v,n));
 const pos=reflect?mv(eye,n,-2*dot(sub(eye,frame3D.p),n)):eye;
 const basis=reflect?cols(invert(cam.r),invert(cam.u),invert(cam.f)):cols(cam.r,cam.u,cam.f);
 output(reflect?mirror:colorPass);
 gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);
 gl.useProgram(sky.p);gl.bindVertexArray(null);
 setAtmosphere(sky.u);gl.uniform1f(sky.u.time,reduced.matches?0:seconds);
 gl.uniform1f(sky.u.strike,weather.bolt);
 gl.uniform1f(sky.u.cloudShift,weather.time*.0007+weather.travel*.002);
 gl.uniformMatrix3fv(sky.u.cam,false,basis);gl.uniform2f(sky.u.extent,cam.ex,cam.ey);
 gl.drawArrays(gl.TRIANGLES,0,3);
 gl.useProgram(city.p);const u=city.u;
 setAtmosphere(u);
 gl.uniform1f(u.eventOpacity,1);gl.uniform1f(u.eventTint,0);
 gl.uniform3f(u.surface,weather.wet,weather.rain,weather.snow);
 gl.uniform1i(u.deck,course.deck??theme);gl.uniform1i(u.fixedRift,Number(fixedRiftVisual()));gl.uniform1f(u.roadDetail,scale3D);
 gl.enable(gl.DEPTH_TEST);gl.uniformMatrix3fv(u.cam,false,basis);
 gl.uniform3fv(u.eye,pos);gl.uniform2f(u.extent,cam.ex,cam.ey);
 gl.uniform1f(u.t,reduced.matches?0:seconds);gl.uniform1f(u.worldTime,reduced.matches?0:seconds);gl.uniform1f(u.trackLen,L);gl.uniform1i(u.openRoute,Number(!!course.open));
 gl.uniform2f(u.size,scene.width,scene.height);
 gl.uniform3fv(u.spots,spots);gl.uniform1i(u.carCount,cars.length);
 sampler(u.mirror,reflect?atlas:mirror.tex);sampler(u.atlas,atlas,1);
 if(!reflect)drawMesh(road);
 drawScenery(pos,basis,reflect);
 setRacerPass(pos,basis);
 for(const car of cars){
   if(car.eliminated||!car.id&&noseView())continue;
   const a=anchors[car.id],distance=dot(sub(a.p,pos),cam.f);
   if(distance< -3||distance>395)continue;
   const model=modelOf(car),lod=reflect?0:!car.id?2:distance<36*scale3D?1:0;
   const od=car.id?0:drive.fx,brake=car.id?clamp(abs(car.steer)*1.5-.72):drive.brake;
   const thrust=car.boost||car.power>0?1:max(od,clamp(car.v*.0027));
   drawRacer(model,lod,a,car.id?[0,0]:custom[model],car.v/112,brake,car.id?car.steer*.24+car.slide*.7:drift.angle,thrust,od,car.id?model:numbers[model]);
 }
 if(!reflect&&ghost)drawGhost();
}
function drawGhost(){
 const gap=ghost.d-hero.d;
 if(gap< -3||gap>125)return;
 // 两车重叠时淡出。先写入最近表面的深度，避免半透明车身的背面和内部零件叠亮。
 const alpha=.78*clamp((Math.hypot(gap,ghost.x-hero.x)-1.65)/3)*clamp((125-gap)/45);
 if(alpha<=.01)return;
 const a=carMatrix(ghost);
 gl.uniform1f(racer.u.ghostAlpha,alpha);
 gl.colorMask(false,false,false,false);
 drawRacer(selected,1,a,custom[selected],0,0,ghost.steer,0,0);
 gl.colorMask(true,true,true,true);gl.depthFunc(gl.EQUAL);
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 gl.drawArrays(gl.TRIANGLES,0,bodyFor(selected,1).count);
 gl.uniform1f(racer.u.ghostAlpha,0);gl.disable(gl.BLEND);gl.depthFunc(gl.LESS);
}
function render(){
 if(prizeView){
   const t=seconds-prizeView.start;
   prizeView.yaw=reduced.matches?.78:1.12-.55*cos(t*.62)+.32*(1-Math.exp(-t));
   renderGarage(prizeView);return;
 }
 if(phase==='garage'){renderGarage();return}
 ghost=sampleGhost();camera();
 for(const c of cars)spots.set(c.eliminated?[1e6,1e6,0]:[c.x,visualDistance(c),Number(c.boost||c.power>0||!c.id&&drive.left>0)],c.id*3);
 scenePass(true);scenePass(false);drawWeather();post();
}
let safeTop=0,safeLeft=0,safeRight=0,padTop=0,padGap=0;
let previewSpace=null,sideHud=false,throttleX=0;
let immersive=false,rotation=0,reverse=false,wideWindow,screenOwned=false,locking=false,tipTimer;
let screenRequested=false,requestId=0;
