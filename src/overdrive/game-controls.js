// INPUT
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let lastTime=0,acc=0,dirty=true;
const downCodes=new Set();
function steerTap(action){
 if(phase!=='race'||action!=='left'&&action!=='right')return;
 if(drive)drive.exitRelease=null;
 tapDir=action==='left'?-1:1;tapLeft=.075;
}
function release(){
 keys.clear();held.clear();steeringPointers.clear();steeringLightsDirty=false;downCodes.clear();swipe=null;tapLeft=0;
 if(drive){if(drift?.brakeTicks)endDrift(false);drive.tap=false;drive.link=null;drive.pendingLinkReward=null;drive.exitRelease=null;drive.exitResult=null}
 for(const btn of $('touch').querySelectorAll('button'))btn.classList.remove('lit');
}
function controls(){
 const home=phase==='home',playing=phase==='race'||phase==='count';
 if(!home)closeMoreTools();
 const onTrack=playing||phase==='paused';
 if(driving!==onTrack){driving=onTrack;resize()}
 $('garage').hidden=phase!=='garage';$('garageButton').hidden=$('difficulty').hidden=$('careerButton').hidden=!home;
 $('legacyTrial').hidden=!home;
 app.querySelector('.top').hidden=phase==='garage';
 $('home').hidden=$('brand').hidden=$('shade').hidden=$('help').hidden=!home;
 $('pause').hidden=$('view').hidden=!playing;
 $('sound').hidden=phase==='finish';
 $('immerse').hidden=!home||!mobileInput();
 $('flipScreen').hidden=!home||!rotation;
 $('pauseTools').hidden=phase!=='paused';
 $('pauseImmerse').hidden=!mobileInput();
 $('pauseFlip').hidden=!rotation;
 const label=immersive?'退出沉浸':'横屏沉浸';
 $('immerse').title=$('pauseImmerse').textContent=label;
 $('immerse').setAttribute('aria-label',label);
 $('immerse').setAttribute('aria-pressed',String(immersive));
 if(!home)$('screenTip').hidden=true;
 $('touch').hidden=!(touch&&playing);
 previewSpace=null;
 if(home&&H>W){
   const hint=gameBox($('home').querySelector('.hint'));
   const bottom=hint.height?hint.top:gameBox($('distanceMode')).top;
   const top=gameBox($('weather')).bottom;
   if(bottom-top>68)previewSpace={portrait:true,top,bottom};
 }else if(home&&immersive&&W>H&&H<=585){
   const left=gameBox($('picker')).right,right=W-safeRight;
   previewSpace={center:(left+right)*.5,width:right-left};
 }
 if(touch&&playing){
   const left=gameBox($('steering')),right=gameBox($('brake'));
   padTop=left.top;padGap=right.left-left.right;
   throttleX=(right.left+gameBox($('nitro')).right)*.5;
   sideHud=immersive&&W-safeLeft-safeRight>=480&&W>H&&padTop-safeTop>155;
 }
 app.classList.toggle('active',!home);
 synth.sync();
 if(home){
   const legacy=!pb&&raceClimate()==='auto'?readBest(recordKey('clear'))?.pb:0;
   const best=pb||(Number.isFinite(legacy)&&legacy>0?legacy:0);
   $('pb').hidden=!best;
   $('pb').innerHTML=best?'<small>'+(pb?'个人最佳':'晴朗最佳')+'</small>'+fmt(best):'';
 }
 dirty=true;
}
function announce(v){$('notice').textContent=v}
