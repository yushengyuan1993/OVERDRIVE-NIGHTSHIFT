// 只在确认选车时写入。历史成绩始终按原赛道、赛程和天气读取。
const garageKey='nightshift-garage-v1';
const validIndex=(i,list)=>Number.isInteger(i)&&i>=0&&i<list.length;
const careerKey='nightshift-career-v1',levelKey='nightshift-difficulty-v1';
const catalog=[
 {id:'no77',name:'车号 77',item:'车身编号',cost:120,number:6},
 {id:'sun',name:'日冕金',item:'推进尾焰',cost:250,color:flames[6][1]},
 {id:'jade',name:'星芒金线',item:'专属条纹涂装',cost:480,color:finishes[7][1]},
 {id:'no99',name:'车号 99',item:'车身编号',cost:700,number:7}
];
// 奖励只在冲线时结算。累计使用整数米、千米每小时和积分，避免坏数据污染统计。
const career={xp:0,credits:0,races:0,trials:0,wins:0,cups:0,meters:0,drift:0,peak:0,passes:0,perfect:0,
 clean:0,wet:0,sweep:0,expert:0,owned:[]};
let careerSaved=true,careerTab=0;
{
 const saved=readBest(careerKey),level=readBest(levelKey);
 if(validIndex(level,levels))difficulty=level;
 for(const key of Object.keys(career)){
   if(key==='owned')continue;
   if(Number.isSafeInteger(saved?.[key])&&saved[key]>=0)career[key]=saved[key];
 }
 career.wins=min(career.wins,career.races);
 if(Array.isArray(saved?.owned))career.owned=catalog.filter(o=>saved.owned.includes(o.id)).map(o=>o.id);
}
// 章节进度与奖励放在同一版本化记录中，损坏或未来版本不自动覆盖。
function newChapterProgress(){return {version:1,stages:{},awarded:[]}}
function validChapterProgress(value){
 const id=s=>typeof s==='string'&&/^[a-z0-9-]{1,64}$/.test(s);
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||!value.stages||typeof value.stages!=='object'||Array.isArray(value.stages)||!Array.isArray(value.awarded))return false;
 if(value.awarded.some(x=>!id(x))||new Set(value.awarded).size!==value.awarded.length)return false;
 return Object.entries(value.stages).every(([key,row])=>id(key)&&row&&typeof row==='object'&&!Array.isArray(row)&&Number.isInteger(row.stars)&&row.stars>=1&&row.stars<=3&&(row.bestTimeMs===undefined||Number.isSafeInteger(row.bestTimeMs)&&row.bestTimeMs>0));
}
function completeChapterStage(progress,stageId,stars,timeMs,rewardId){
 const id=s=>typeof s==='string'&&/^[a-z0-9-]{1,64}$/.test(s);
 if(!validChapterProgress(progress)||!id(stageId)||!id(rewardId)||!Number.isInteger(stars)||stars<1||stars>3||!Number.isSafeInteger(timeMs)||timeMs<=0)throw new Error('Invalid chapter progress');
 const next=JSON.parse(JSON.stringify(progress)),old=next.stages[stageId];
 next.stages[stageId]={...old,stars:Math.max(old?.stars||0,stars),bestTimeMs:Math.min(old?.bestTimeMs??timeMs,timeMs)};
 const granted=!next.awarded.includes(rewardId);
 if(granted)next.awarded.push(rewardId);
 return {progress:next,granted};
}
// C CHAPTER PROGRESS END
const chapterProgressKey='nightshift-chapters-v1';
function loadChapterProgress(){
 let raw;try{raw=localStorage.getItem(chapterProgressKey)}catch{return {status:'unavailable'}}
 if(raw===null)return {status:'empty',progress:newChapterProgress()};
 let progress;try{progress=JSON.parse(raw)}catch{return {status:'invalid'}}
 return validChapterProgress(progress)?{status:'ok',progress}:{status:'invalid'};
}
function commitChapterProgress(stageId,stars,timeMs,rewardId){
 const current=loadChapterProgress();
 if(!current.progress)return {saved:false,granted:false,status:current.status};
 const next=completeChapterStage(current.progress,stageId,stars,timeMs,rewardId),raw=JSON.stringify(next.progress);
 try{
   localStorage.setItem(chapterProgressKey,raw);
   // 读回失败或不一致时不宣称发奖，重试前必须重新读取真实存档。
   if(localStorage.getItem(chapterProgressKey)!==raw)return {saved:false,granted:false,status:'unverified'};
 }catch{return {saved:false,granted:false,status:'unavailable'}}
 try{
   let m={};try{m=JSON.parse(localStorage.getItem('nightshift-save-meta-v1')||'{}')||{}}catch{}
   if(!m.keys||typeof m.keys!=='object')m.keys={};
   m.keys[chapterProgressKey]=new Date().toISOString();localStorage.setItem('nightshift-save-meta-v1',JSON.stringify(m));
 }catch{}
 return {saved:true,granted:next.granted,progress:next.progress};
}
// C CHAPTER STORAGE END

// 六关使用稳定 ID，所有判定只取本局实时事件，不推断历史行为。
const chapterStages=[
 {id:'port-podium',chapter:'夜港高架',name:'冲上领奖台',course:0,mode:'race',reward:'title-port-podium',goal:'竞速前三',bonus:'连漂 ×2',extra:'无碰撞'},
 {id:'port-link',chapter:'夜港高架',name:'连续弯道',course:0,mode:'race',reward:'title-port-link',goal:'首组 S 弯完成连漂并完赛',bonus:'至少 1 次完美漂移',extra:'无碰撞'},
 {id:'port-elimination',chapter:'夜港高架',name:'最后车手',course:0,mode:'elimination',reward:'title-port-elimination',goal:'淘汰赛夺冠',bonus:'连漂 ×2',extra:'无碰撞'},
 {id:'bay-time',chapter:'落日海湾',name:'争分夺秒',course:1,mode:'checkpoint',reward:'title-bay-time',goal:'限时抵达终点',bonus:'完成 1 次漂移',extra:'完赛剩余至少 2 秒'},
 {id:'bay-clean',chapter:'落日海湾',name:'雨中驰行',course:1,mode:'race',weather:'rain',reward:'title-bay-clean',goal:'雨中无碰撞完赛',bonus:'完成 1 次漂移',extra:'竞速前三'},
 {id:'bay-pursuit',chapter:'落日海湾',name:'追上烈风',course:1,mode:'pursuit',reward:'title-bay-pursuit',goal:'追击获胜',bonus:'完成 1 次漂移',extra:'无碰撞'}
];
function chapterUnlocked(progress,id){
 const i=chapterStages.findIndex(s=>s.id===id);if(i<0)return false;
 return i%3===0||Number(progress?.stages?.[chapterStages[i-1].id]?.stars)>0;
}
function chapterStars(id,m){
 let goal=false,bonus=false,extra=false;
 switch(id){
   case 'port-podium':goal=m.finished&&m.rank<=3;bonus=m.best>=2;extra=m.impacts===0;break;
   case 'port-link':goal=m.finished&&m.link===true;bonus=m.perfect>=1;extra=m.impacts===0;break;
   case 'port-elimination':goal=m.won===true;bonus=m.best>=2;extra=m.impacts===0;break;
   case 'bay-time':goal=m.finished;bonus=m.best>=1;extra=m.remaining>=2;break;
   case 'bay-clean':goal=m.finished&&m.impacts===0;bonus=m.best>=1;extra=m.rank<=3;break;
   case 'bay-pursuit':goal=m.won===true;bonus=m.best>=1;extra=m.impacts===0;break;
 }
 return !goal?0:!bonus?1:!extra?2:3;
}
// C CHAPTER RULES END
const owned=id=>career.owned.includes(id);
const availableNumber=(model,value)=>value===modelNumber(model)||catalog.some(o=>o.number!==undefined&&o.number===value&&owned(o.id));
const driverLevel=()=>1+floor(career.xp/500);
function milestones(){
 return [
   ['初登领奖台','首次赢得竞速赛',career.wins,1],
   ['漂移大师','累计完美漂移 50 次',career.perfect,50],
   ['极速之王','时速达到 450 km/h',career.peak,450],
   ['雨战专家','在有降雨的比赛中获胜',career.wet,1],
   ['无损冲线','无碰撞完成一场竞速',career.clean,1],
   ['极限车手','在极限难度获胜',career.expert,1],
   ['六站全冠','世界锦标赛六站全胜',career.sweep,1]
 ];
}
function updateLevel(){
 $('levelLabel').textContent='难度 · '+levels[difficulty];
 $('difficulty').dataset.level=difficulty;
 const note=['转向辅助，减轻贴墙风险','标准操控与对手','对手更快，会漂移抢线'][difficulty];
 $('difficulty').title=levels[difficulty]+' · '+note+' · 点击切换难度';
 $('difficulty').setAttribute('aria-label',$('difficulty').title);
 $('levelChip').textContent='LV.'+driverLevel();
}
updateLevel();
$('difficulty').onclick=()=>{
 if(phase!=='home')return;
 difficulty=(difficulty+1)%levels.length;saveBest(levelKey,difficulty);
 updateLevel();resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');announce($('difficulty').title);
};
function rewardRace(){
 const before=milestones(),win=!trial&&rank===1,clean=!trial&&!drive.impacts;
 const final=cup&&completeCup(cup),champion=final&&!standings(cup)[0].id;
 const tier=[.85,1,1.25][raceLevel()],duration=trial?.25:sprint&&!cup?.5:1;
 const skill=min(70,drive.perfect*3+min(10,drive.passes)*3)+(clean?25:0);
 const base=trial?100:[160,130,110,95,85,75][rank-1];
 const xp=Math.round(duration*(base+skill)*tier)+(champion?cup.size*45:0);
 const credits=Math.round(xp*.78);
 const level=driverLevel();
 career.xp+=xp;career.credits+=credits;
 career.meters+=L*LAPS;career.drift+=Math.round(drift.total);
 career.peak=max(career.peak,Math.round(drive.peak*3.6));
 career.passes+=drive.passes;career.perfect+=drive.perfect;
 if(trial)career.trials++;else career.races++;
 if(clean)career.clean++;
 if(win){
   career.wins++;if(drive.wetWin)career.wet++;
   if(raceLevel()===2)career.expert++;
 }
 if(champion){
   career.cups++;
   if(cup.size===6&&cup.rounds.every(r=>r.order[0]===0))career.sweep++;
 }
 const badges=milestones().filter(([, ,value,target],i)=>value>=target&&before[i][2]<target);
 const extra=badges.length?' · '+badges[0][0]+(badges.length>1?' 等 '+badges.length+' 项':''):
   level!==driverLevel()?' · 升至 LV.'+driverLevel():'';
 careerSaved=saveBest(careerKey,career);updateLevel();
 return '+'+xp+' XP  +'+credits+' CR'+(careerSaved?extra:' · 仅本页保存');
}
function showCareer(tab){
 careerTab=tab;
 const list=$('careerList'),c=career;
 $('driverLevel').textContent='LV. '+two(driverLevel());
 $('wallet').textContent=c.credits+' CR';
 $('xpText').textContent=(c.xp%500)+' / 500 XP  ·  距下一级 '+(500-c.xp%500)+' XP';
 $('xpTrack').firstElementChild.style.width=(c.xp%500)/5+'%';
 [...$('careerTabs').children].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===tab)));
 list.replaceChildren();list.className=tab===0?'summary':'';
 const label=(name,value,tag='strong')=>{
   const box=document.createElement('div'),title=document.createElement(tag),note=document.createElement('small');
   title.textContent=name;note.textContent=value;box.append(title,note);return box;
 };
 if(tab===0){
   const stats=[[c.races+' 场','竞速完赛'],[c.wins+' 胜 · '+(c.races?Math.round(c.wins*100/c.races):0)+'%','竞速胜率'],
     [(c.meters/1000).toFixed(2)+' km','累计里程'],[c.peak+' km/h','最高时速'],
     [(c.drift/1000).toFixed(2)+' km','漂移距离'],[c.passes+' 次','超车'],
     [c.trials+' 圈','单圈计时'],[c.cups+' 次','锦标赛总冠军']];
   for(const [value,name] of stats)list.append(label(value,name));
 }else if(tab===1){
   for(const [name,detail,value,target] of milestones()){
     const row=document.createElement('article'),progress=document.createElement('span');
     row.classList.toggle('earned',value>=target);
     progress.textContent=value>=target?'✓ 达成':value+' / '+target;
     row.append(label(name,detail,'b'),progress);list.append(row);
   }
 }else if(tab===2)for(const item of catalog){
   const row=document.createElement('article'),chip=document.createElement('i'),button=document.createElement('button');
   if(item.number)chip.textContent=decalNumbers[item.number];
   else chip.style.background='linear-gradient(140deg,#ffffffad,transparent 55%),'+item.color;
   button.textContent=owned(item.id)?'已解锁':item.cost+' CR';
   button.disabled=owned(item.id)||c.credits<item.cost;
   button.setAttribute('aria-label',item.name+' '+button.textContent);
   button.onclick=()=>{
     if(owned(item.id)||c.credits<item.cost)return;
     c.credits-=item.cost;c.owned.push(item.id);careerSaved=saveBest(careerKey,c);
     synth.cue('unlock');showCareer(2);announce(item.name+' 已解锁，前往车库装备');
   };
   row.append(chip,label(item.name,item.item,'b'),button);list.append(row);
 }else{
   const saved=loadChapterProgress();
   if(!saved.progress){
     const notice=document.createElement('p');notice.textContent='章节存档无法读取，暂不能开始任务。请检查本地存储或恢复可用存档。';list.append(notice);
   }else for(const stage of chapterStages){
     if(stage.id==='port-podium'||stage.id==='bay-time'){
       const heading=document.createElement('h3');heading.textContent=stage.chapter;list.append(heading);
     }
     const row=document.createElement('article'),button=document.createElement('button');
     const stars=saved.progress.stages[stage.id]?.stars||0,unlocked=chapterUnlocked(saved.progress,stage.id);
     button.textContent=unlocked?(stars?'再挑战':'开始'):'未解锁';button.disabled=!unlocked;
     button.setAttribute('aria-label',stage.name+' '+button.textContent);
     button.onclick=()=>startChapter(stage.id);
     row.append(label(stage.name+'  '+('★'.repeat(stars)||'未通关'),stage.goal+' · 二星：'+stage.bonus+' · 三星：'+stage.extra+' · 称号「'+stage.name+'」'+(saved.progress.awarded.includes(stage.reward)?' 已获得':''),'b'),button);list.append(row);
   }
 }
 const tips=['完赛获得经验和奖金。名次、完美漂移、超车和无碰撞都会增加奖励。','成绩在本机保存。单圈计时计入里程和极速，单独统计完赛圈数。','用奖金解锁外观，前往车库装备。所有赛车通用。','每章依次解锁任务；达成目标获得一星，依次完成额外条件可获得更多星。章节称号在此展示。'];
 $('careerHint').textContent=(careerSaved?'':'仅本页保存，刷新后进度会丢失。')+tips[tab];
}
$('careerButton').onclick=()=>{release();showCareer(careerTab);$('career').showModal()};
$('careerClose').onclick=()=>$('career').close();
[...$('careerTabs').children].forEach((b,i)=>b.onclick=()=>showCareer(i));
const garageView={model:0,pair:[0,0],mode:0,points:new Map()};
{
 const saved=readBest(garageKey);
 if(validIndex(saved?.selected,fleet))selected=saved.selected;
 numbers=numbers.map((id,i)=>availableNumber(i,saved?.numbers?.[i])?saved.numbers[i]:id);
 custom=custom.map((fallback,i)=>{
   const pair=saved?.custom?.[i];
   return Array.isArray(pair)&&validIndex(pair[0],finishes)&&validIndex(pair[1],flames)&&
     (pair[0]!==7||owned('jade'))&&(pair[1]!==6||owned('sun'))?pair.slice(0,2):fallback;
 });
}
function resetOrbit(){
 Object.assign(garageView,{yaw:.68,pitch:.34,zoom:1});
 dirty=true;
}
function setPreview(mode){
 garageView.mode=mode;
 [...$('previews').children].forEach((btn,i)=>btn.setAttribute('aria-pressed',String(mode===i)));
 dirty=true;
}
function updateTuning(){
 const g=garageView,i=g.model;
 $('paintName').textContent=finishes[g.pair[0]][0];
 $('flameName').textContent=flames[g.pair[1]][0];
 for(const [channel,id] of ['paintList','flameList'].entries()){
   [...$(id).children].forEach((btn,j)=>btn.setAttribute('aria-pressed',String(j===g.pair[channel])));
 }
 $('useCar').textContent='选用 '+fleet[i].name;
 $('raceNumber').hidden=g.options.length<2;
 $('raceNumber').textContent='车号 '+decalNumbers[g.number]+' ⇄';
 dirty=true;
}
function chooseCar(index){
 const g=garageView,i=mod(index,fleet.length),spec=fleet[i];
 g.model=i;g.pair=g.drafts[i];
 g.options=decalNumbers.map((_,j)=>j).filter(j=>availableNumber(i,j));
 g.number=g.ids[i];
 $('modelCode').textContent=spec.code;
 $('modelName').textContent=spec.name;
 const s=setups[i];
 $('modelStyle').textContent=s.role+'型 · '+s.trait;
 $('modelName').title=spec.style;
 $('ratings').replaceChildren(...s.ratings.map((value,j)=>{
   const bar=document.createElement('span'),score=document.createElement('b');
   score.textContent=value;bar.append(['极速','加速','操控','漂移'][j],score);
   bar.style.setProperty('--level',value+'%');bar.classList.toggle('best',value>=95);
   return bar;
 }));
 $('modelSteps').replaceChildren(...fleet.map((_,k)=>{
   const bar=document.createElement('i');bar.classList.toggle('current',k===i);return bar;
 }));
 [finishes,flames].forEach((choices,channel)=>{
   const list=$(channel?'flameList':'paintList');
   list.replaceChildren(...choices.map(([label,hex],j)=>{
     const btn=document.createElement('button');
     btn.hidden=channel===0?j===7&&!owned('jade'):j===6&&!owned('sun');
     btn.title=label;btn.setAttribute('aria-label',label);
     btn.style.setProperty('--color',hex||colors[i][channel?2:0]);
     btn.onclick=()=>{g.pair[channel]=j;updateTuning();synth.cue('click')};
     return btn;
   }));
 });
 updateTuning();g.box=gameBox($('turntable'));synth.cue('ignite');
}
function closeGarage(save){
 const g=garageView;
 if(save){
   selected=g.model;custom[selected]=[...g.pair];
   numbers[selected]=g.number;saveBest(garageKey,{selected,custom,numbers});
   announce('已选用 '+fleet[selected].name);
 }
 g.points.clear();phase='home';controls();$('garageButton').focus({preventScroll:true});synth.cue('click');
}
$('garageButton').onclick=()=>{
 if(phase!=='home')return;
 release();phase='garage';controls();
 garageView.drafts=custom.map(pair=>[...pair]);garageView.ids=numbers.slice();resetOrbit();setPreview(0);chooseCar(selected);
 $('turntable').focus({preventScroll:true});
};
$('leaveGarage').onclick=()=>closeGarage(false);
$('raceNumber').onclick=()=>{
 const g=garageView;
 g.number=g.ids[g.model]=g.options[(g.options.indexOf(g.number)+1)%g.options.length];
 updateTuning();synth.cue('click');
};
$('useCar').onclick=()=>closeGarage(true);
$('prevCar').onclick=()=>chooseCar(garageView.model-1);
$('nextCar').onclick=()=>chooseCar(garageView.model+1);
[...$('previews').children].forEach((btn,i)=>btn.onclick=()=>{setPreview(i);synth.cue('click')});
function zoomCar(factor){
 garageView.zoom=clamp(garageView.zoom*factor,.7,1.72);dirty=true;
}
$('zoomOut').onclick=()=>zoomCar(.875);
$('zoomIn').onclick=()=>zoomCar(1/.875);
$('resetView').onclick=resetOrbit;
function orbit(dx,dy){
 const g=garageView;
 g.yaw=mod(g.yaw+dx,TAU);g.pitch=clamp(g.pitch+dy,.045,1.31);dirty=true;
}
{
 const area=$('turntable'),points=garageView.points;
 const span=()=>{
   const [a,b]=points.values();
   return max(8,Math.hypot(a.x-b.x,a.y-b.y));
 };
 area.addEventListener('wheel',e=>{e.preventDefault();zoomCar(Math.exp(-clamp(e.deltaY,-150,150)*.0018))},{passive:false});
 area.addEventListener('pointerdown',e=>{
   if(e.button||points.size>=2)return;
   area.setPointerCapture(e.pointerId);points.set(e.pointerId,gamePoint(e.clientX,e.clientY));
 });
 area.addEventListener('pointermove',e=>{
   const p=points.get(e.pointerId);if(!p)return;
   const pos=gamePoint(e.clientX,e.clientY);
   const previous=points.size===2?span():0,dx=pos.x-p.x,dy=pos.y-p.y;
   p.x=pos.x;p.y=pos.y;
   if(previous)zoomCar(span()/previous);else orbit(dx*.012,dy*.008);
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(event,e=>points.delete(e.pointerId));
}
