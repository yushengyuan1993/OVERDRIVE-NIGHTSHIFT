// 音量偏好与成绩分开保存。恢复网页时等一次真实操作再请求播放。
const soundKey='nightshift-mix-v1',mixPrefs=readBest(soundKey);
const defaultMix=synth.volumes.slice();
function saveMix(){
 saveBest(soundKey,{on:activeAudio,volumes:synth.volumes.slice()});
}
function soundLabel(){
 $('sound').setAttribute('aria-pressed',String(activeAudio));
 $('sound').title=$('sound').ariaLabel=activeAudio?'关闭声音':'开启声音';
 $('mixMute').textContent=activeAudio?'静音':'开启声音';
 $('mixMute').setAttribute('aria-pressed',String(activeAudio));
}
function switchAudio(){
 activeAudio=synth.enable(!activeAudio);
 synth.cue('click');soundLabel();saveMix();
}
const sliders=['总音量','背景音乐','赛车音效','环境音效','界面音效'].map((name,i)=>{
 const row=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
 slider.type='range';slider.min=0;slider.max=100;
 slider.setAttribute('aria-label',name);
 const stored=mixPrefs?.volumes?.[i];
 slider.value=Number.isInteger(stored)?clamp(stored,0,100):defaultMix[i];
 function apply(){
   synth.level(i,slider.valueAsNumber);
   value.textContent=slider.value+'%';
 }
 apply();
 slider.oninput=()=>{apply();saveMix()};
 slider.onchange=()=>synth.cue('click');
 // 部分内核仍按物理横轴识别滑块拖动。内部旋转时用游戏坐标补上触摸拖动。
 slider.onpointermove=e=>{
   if(!rotation||e.pointerType!=='touch'||!e.buttons)return;
   const box=gameBox(slider),x=gamePoint(e.clientX,e.clientY).x;
   const percent=Math.round(100*clamp((x-box.left)/box.width));
   if(slider.valueAsNumber===percent)return;
   slider.value=percent;slider.oninput();
 };
 row.append(name,slider,value);$('mixLevels').append(row);
 return slider;
});
$('mixReset').onclick=()=>{
 sliders.forEach((slider,i)=>{slider.value=defaultMix[i];slider.oninput()});
 synth.cue('click');
};
$('sound').onclick=$('mixMute').onclick=switchAudio;
$('guideMix').onclick=$('pauseMix').onclick=()=>$('mixer').showModal();
$('mixClose').onclick=()=>$('mixer').close();
activeAudio=mixPrefs?.on===true;soundLabel();
function wakeSound(e){
 if(!activeAudio||e.target.closest?.('#sound,#mixMute'))return;
 synth.enable(true);
}
document.addEventListener('pointerup',wakeSound,true);
document.addEventListener('keydown',wakeSound,true);
$('panel').addEventListener('cancel',ev=>{ev.preventDefault();if(phase==='paused')resume();else home()});
const bind={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyS:'brake',ArrowDown:'brake',Space:'nitro',ShiftLeft:'nitro',ShiftRight:'nitro'};
document.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||$('daily').open||$('mixer').open||$('guide').open||$('series').open||$('career').open||$('routes').open)return;
 const k=e.code;
 if(phase==='garage'){
   if(k==='Escape'){e.preventDefault();closeGarage(false)}
   else if(k==='ArrowLeft'||k==='ArrowRight'){
     e.preventDefault();const sign=k==='ArrowLeft'?-1:1;
     if(e.target===$('turntable'))orbit(sign*.15,0);else if(!e.repeat)chooseCar(garageView.model+sign);
   }else if(k==='ArrowUp'||k==='ArrowDown'){
     e.preventDefault();orbit(0,k==='ArrowUp'?.095:-.095);
   }
   return;
 }
 if(phase==='home'){
   if((k==='ArrowLeft'||k==='ArrowRight')&&!e.repeat){
     e.preventDefault();choose(k==='ArrowLeft'?-1:1);
   }
   if((k==='Enter'||k==='Space')&&!e.repeat&&!e.target.closest('button')){e.preventDefault();start()}
   return;
 }
 if(phase==='paused'){
   if(k==='KeyP'&&!e.repeat){e.preventDefault();resume()}
   return;
 }
 if(phase==='finish'){
   if(!$('skipFinish').hidden&&['Escape','Enter','Space'].includes(k)){
     e.preventDefault();if(!e.repeat)showPodium();
   }
   return;
 }
 const action=bind[k];
 if(action){
   e.preventDefault();
   if(!e.repeat){steerTap(action);if(action==='brake')brakePress();if(action==='nitro')nitroPress()}
   downCodes.add(k);keys.add(action);
 }else if(!e.repeat&&(k==='Escape'||k==='KeyP')){
   e.preventDefault();pause();
 }else if(!e.repeat&&k==='KeyC')changeView();
});
document.addEventListener('keyup',e=>{
 const wasDown=downCodes.delete(e.code);
 const action=bind[e.code];
 if(action&&![...downCodes].some(code=>bind[code]===action))keys.delete(action);
 if(wasDown&&(action==='left'||action==='right'))steerRelease(action);
});
// 首页单指横滑选关。按钮保留原生点击，避免滑动结束又切换一关。
let swipe=null;
app.addEventListener('pointerdown',ev=>{
 if(phase==='home'&&ev.isPrimary&&!ev.target.closest('button,dialog')){
   swipe={id:ev.pointerId,...gamePoint(ev.clientX,ev.clientY)};
   app.setPointerCapture(ev.pointerId);
 }
});
app.addEventListener('pointerup',ev=>{
 if(swipe?.id!==ev.pointerId)return;
 const pos=gamePoint(ev.clientX,ev.clientY),dx=pos.x-swipe.x,dy=pos.y-swipe.y;
 swipe=null;
 if(abs(dx)>44&&abs(dx)>abs(dy)*1.4)choose(dx<0?1:-1);
});
app.addEventListener('pointercancel',()=>{swipe=null});
// 每根手指独立捕获。左拇指可跨过中线直接换向，右拇指可同时按住氮气。
function hold(id,action){
 const before=held.get(id);
 if(before===action)return;
 if(action==='brake')brakePress();
 if(action==='nitro')nitroPress();
 if(action)held.set(id,action);else held.delete(id);
 if(before==='left'||before==='right'||action==='left'||action==='right')steeringLightsDirty=true;
 if(before&&before!=='neutral')$(before).classList.toggle('lit',[...held.values()].includes(before));
 if(action){steerTap(action);$(action).classList.add('lit')}
}
for(const id of ['left','right','brake','nitro']){
 const button=$(id);
 button.addEventListener('pointerdown',ev=>{
   if(ev.button!==0)return;
   ev.preventDefault();button.setPointerCapture(ev.pointerId);hold(ev.pointerId,id);
   if((id==='left'||id==='right')&&drive?.neutralEnabled)steeringPointers.set(ev.pointerId,{zone:false,within:false,neutral:false,analog:false,strength:1,ticks:0});
 });
 if(id==='left'||id==='right')button.addEventListener('pointermove',ev=>{
   if(!held.has(ev.pointerId))return;
   const box=gameBox($('steering')),dx=gamePoint(ev.clientX,ev.clientY).x-box.left-box.width/2;
   const pointer=steeringPointers.get(ev.pointerId),distance=abs(dx);
   if(!pointer){if(distance>4)hold(ev.pointerId,dx<0?'left':'right');return}
   if(distance<=4){pointer.zone=true;pointer.within=true;return}
   pointer.within=false;pointer.ticks=0;
   // 进入中线后采用更大的退出阈值，避免边缘抖动反复切换。
   if(distance>(pointer.zone?8:4)){
     const action=dx<0?'left':'right',changed=held.get(ev.pointerId)!==action;
     pointer.zone=false;pointer.neutral=false;
     if(pointer.analog)pointer.strength=clamp(distance/max(1,box.width/2));
     hold(ev.pointerId,action);
     // 滑动改变方向不应再次产生满舵的点按补偿。
     if(pointer.analog&&changed)tapLeft=0;
     if(pointer.analog)steeringLightsDirty=true;
   }else if(pointer.analog&&!pointer.neutral){
     pointer.strength=clamp(distance/max(1,box.width/2));steeringLightsDirty=true;
   }
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,ev=>{
   if(!held.has(ev.pointerId))return;
   if(type!=='pointerup'){
     if(drive){drive.exitRelease=null;drive.exitResult=null}
     if(drift?.brakeTicks)endDrift(false);
     if(id==='left'||id==='right'){tapLeft=0;if(drive){drive.link=null;drive.pendingLinkReward=null}}
   }
   const action=held.get(ev.pointerId);
   steeringPointers.delete(ev.pointerId);hold(ev.pointerId,null);
   if(type==='pointerup'&&(action==='left'||action==='right'))steerRelease(action);
 });
}
window.addEventListener('blur',()=>{release();pause()});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){release();pause()}
 synth.sync();lastTime=0;dirty=true;
});
window.addEventListener('resize',layoutChanged);
// 仅输入控件、分享文本框与地图码允许系统文字选择/长按菜单，其余区域一律禁止。
// 微信等移动浏览器长按文字会弹出“搜一搜/翻译”气泡，遮挡驾驶按键，需全局拦截。
const maySelectText=e=>!!(e.target&&e.target.closest&&e.target.closest('input,textarea,#bookCode,#routeCard em'));
// iOS 的手势事件独立于指针事件，禁止页面捏合时仍能用两指看车。
for(const name of ['gesturestart','gesturechange','dblclick']){
 app.addEventListener(name,e=>{
   if(!maySelectText(e)&&e.cancelable)e.preventDefault();
 },{passive:false});
}
// selectstart 与 contextmenu 是移动浏览器文字选择气泡的两条触发路径，均需拦截。
for(const name of ['selectstart','contextmenu']){
 document.addEventListener(name,e=>{
   if(!maySelectText(e)&&e.cancelable)e.preventDefault();
 },{passive:false});
}
// 微信 X5/WKWebView 内核无视 -webkit-touch-callout 与 user-select，长按仍弹“搜一搜/翻译”。
// 唯一可靠路径是在 touchstart 阶段阻止系统手势。不能全局 preventDefault（会让依赖 click 的
// 工具栏按钮失效）：驾驶键用 pointerdown（先于 touchstart 派发），拦截不影响漂移；
// 比赛中画布/HUD 空白处也无 click 需求，一并拦截。输入控件、地图码与弹窗保留系统长按复制。
app.addEventListener('touchstart',e=>{
 const t=e.target;
 if(!t||!t.closest||maySelectText(e))return;
 const driving=!!t.closest('#touch');
 const racing=phase==='count'||phase==='race';
 const bareCanvas=racing&&t.closest('#app')&&!t.closest('button,dialog,input,textarea');
 if((driving||bareCanvas)&&e.cancelable)e.preventDefault();
},{passive:false});
function update(dt){
 const frameStep=1/120;
 if(phase==='count'){
   const digit=Math.ceil(timeLeft);timeLeft-=dt;
   if(timeLeft<=0){phase='race';synth.cue('go');announce('出发');dt=-timeLeft}
   else if(digit!==Math.ceil(timeLeft))synth.cue('tick');
 }
 if(phase!=='race')return;
 acc+=dt;
 while(acc>=frameStep&&!hero.finish&&!elimination?.result&&!pursuit?.result&&!checkpointRun?.result){simulate(frameStep);acc-=frameStep}
 if(steeringLightsDirty){
   for(const id of ['left','right']){
     const button=$(id),strength=steeringStrength(id);
     button.classList.toggle('lit',[...held.values()].includes(id));
     button.style.setProperty('--steer-level',`${strength*100}%`);
     button.style.setProperty('--steer-ink',strength>.55?'#061020':strength>.43?'#000000':'#ffffff');
   }
   steeringLightsDirty=false;
 }
 for(const event of events){if(event==='say')announce(msg);else synth.cue(event)}
 events.length=0;
 if(hero.finish||elimination?.result||pursuit?.result||checkpointRun?.result){finish();return}
 synth.update(hero.v/98,hero.boost||hero.power>0||drive.left>0,hero.steer,true,abs(drift.angle));
}
// 连续低帧优先降低倒影和远车细节，持续流畅后分级恢复，避免临界帧率反复切换。
let slowFrames=0,qualityTime=0,fastTime=0;
function loop(now){
 requestAnimationFrame(loop);
 if(document.hidden)return;
 const active=phase==='count'||phase==='race';
 const dt=lastTime?max(0,(now-lastTime)/1000):0;
 const shot=phase==='finish'&&finishProgress>=0&&finishProgress<1;
 if(!active&&!shot&&!dirty&&((phase!=='home'&&phase!=='garage'&&!prizeView)||reduced.matches||dt<1/30))return;
 lastTime=now;
 // 超频点火瞬间短暂放缓光效和镜头动画，比赛时钟和车辆仍按固定物理步长运行。
 const ignition=reduced.matches?0:clamp(1-(overdriveDuration-drive.left)/.35);
 seconds+=min(.1,dt)*(shot ? .16 : 1-.72*ignition);
 if(shot){
   finishProgress=clamp(finishProgress+dt/1.35);
   if(finishProgress===1||reduced.matches)showPodium();
 }
 if(phase==='home'||phase==='count')moveWeather(min(.1,dt));
 if(active){
   update(min(dt,.24));
   if(now-qualityTime>1800&&dt>0&&dt<.3){
     slowFrames=dt>.037?min(12,slowFrames+(dt>.1?3:1)):max(slowFrames-.35,0);
     fastTime=dt<.023?min(8,fastTime+dt):max(0,fastTime-dt*4);
     const next=slowFrames>=9?max(.55,scale3D*.79):fastTime>7?min(1,scale3D+.1):scale3D;
     if(next!==scale3D){
       scale3D=next;resize();qualityTime=now;slowFrames=fastTime=0;
     }
   }
 }
 render();telemetry();dirty=false;
}
reverse=readBest(flipKey)===true;screenLayout();
// 每日挑战桥接：仅暴露必要能力给独立的云模块脚本，保持离线核心不变。
let previewRoute=null;
window.OD={
  previewChallenge(mapCode,climate){
    if(!isDailyRouteCode(mapCode))throw new Error('bad map code');
    // 弹窗只生成路线数据，不切换首页地图；开赛时复用同一条路线。
    if(previewRoute?.code!==mapCode)previewRoute=generateCourse(parseInt(mapCode.slice(3),36));
    drawRoute($('dailyRoute'),$('dailyOrigin'),previewRoute.outline);
    $('dailyName').textContent=previewRoute.name;
    $('dailyCode').textContent=mapCode+' · '+(previewRoute.points.length/1000).toFixed(2)+' km';
    $('dailyMeta').textContent=[climates[climate]?.name,'单圈计时','取今日最快圈'].filter(Boolean).join(' · ');
    $('dailyPreview').hidden=false;
  },
  canPlayPublicGhost(mapCode,sharedGhost){
    return !!sharedGhost&&previewRoute?.code===mapCode&&validPublicGhost(sharedGhost.samples,sharedGhost.time_ms,previewRoute.points.length);
  },
  startChallenge(mapCode,climate,id,callback,sharedGhost=null){
    if(!isDailyRouteCode(mapCode)||phase!=='home'||previewRoute?.code!==mapCode)return false;
    if(sharedGhost&&!this.canPlayPublicGhost(mapCode,sharedGhost))return false;
    selectRoute(previewRoute);
    start(true,{mapCode,climate:climates[climate]?climate:null,id,callback});
    if(sharedGhost)publicRaceGhost={time:sharedGhost.time_ms/1000,samples:sharedGhost.samples};
    return true;
  },
  _afterChallenge(msg,id){
    if(phase!=='finish'||dailyRun?.id!==id)return;
    $('dailyStatus').hidden=false;
    $('dailyStatus').textContent=msg;
  }
};
// 指南正文与生涯列表的滚动提示：仅在还有未显示内容时显示底部渐隐提示，
// 容差 2px 避免触控/分数像素取整导致已经到底仍提示。
{
 const syncScrollHint=el=>el.classList.toggle('at-scroll-end',el.scrollTop+el.clientHeight>=el.scrollHeight-2);
 for(const el of [$('guideBody'),$('careerList')]){
   el.addEventListener('scroll',()=>syncScrollHint(el),{passive:true});
   syncScrollHint(el);
 }
 for(const entry of [['help','guideBody'],['careerButton','careerList'],['careerTabs','careerList']]){
   $(entry[0]).addEventListener('click',()=>requestAnimationFrame(()=>syncScrollHint($(entry[1]))));
 }
}
loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);
