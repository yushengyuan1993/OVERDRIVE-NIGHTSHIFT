function readRecord(rule){
 if(rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 $('distance').textContent=course.level+' · '+(L/1000).toFixed(2)+' km × '+raceLaps()+' 圈';
 showForecast();
 const best=readBest(recordKey()),run=readBest(trialKey(rule));
 trialBest=validTrial(run)?run:null;
 showTrialTime();
 pb=Number.isFinite(best?.pb)&&best.pb>0?best.pb:0;
 lapRecord=Number.isFinite(best?.lap)&&best.lap>0?best.lap:0;
}
function showTrialTime(){
 $('trialBest').textContent=trialBest?fmt(trialBest.time):'';
}
const weatherIcons={
 auto:'M6 17a4.5 4.5 0 1 1 1-9 6 6 0 0 1 11 1 4 4 0 0 1 0 8H6zM4 4 3 3m8 0V1M1 10h1',
 clear:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 rain:'M5 14a4 4 0 0 1 1-8 6 6 0 0 1 12 1 3.6 3.6 0 0 1 1 7M9 13l-3 6m8-6-4 9m8-7-2 4',
 storm:'M6 16a5 5 0 0 1 0-10 6 6 0 0 1 12 1 4.5 4.5 0 0 1 1 9M14 9l-6 7h5l-2 6 6-8h-5z',
 snow:'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l3-2-1-4m12 0-1 4 3 2M4 13l3 2-1 4m12 0-1-4 3-2',
 stars:'M10 3q1 9 8 10-7 1-8 9-1-8-8-9 7-1 8-10zM19 2v6m-3-3h6',
 wind:'M3 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-2-5M4 16h10a3 3 0 1 1-3 3'
};
function showForecast(){
 const mode=raceClimate(),p=climates[mode],icon=p?.storm?'storm':p?.snow?'snow':mode;
 const detail=p?'抓地 '+Math.round((p.grip??1)*100)+'% · '+Math.round(p.entry??158)+' km/h 起漂':
   forecastText();
 $('weatherMode').textContent=weatherName(mode);$('forecast').textContent=detail;
 $('weatherIcon').setAttribute('d',weatherIcons[icon]||weatherIcons.wind);
 $('weather').setAttribute('aria-label',weatherName(mode)+'，'+detail+'。点击切换天气');
 $('trialWeather').textContent='新规则 · '+weatherName(trialClimate());
}
function setLength(short){
 if(phase!=='home'||sprint===short)return;
 sprint=short;
 $('standard').setAttribute('aria-pressed',String(!short));
 $('sprint').setAttribute('aria-pressed',String(short));
 resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');
 announce(raceLabel()+'，'+raceLaps()+' 圈');
}
$('standard').onclick=()=>setLength(false);
$('sprint').onclick=()=>setLength(true);
$('weather').onclick=()=>{
 if(phase!=='home')return;
 const options=[...new Set(['auto','clear',...course.forecast,...(course.extra||[])])];
 selections.set(course.id,options[(options.indexOf(raceClimate())+1)%options.length]);
 resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');
};
function choose(delta){
 if(phase!=='home'||$('guide').open||$('series').open||$('career').open||$('routes').open)return;
 loadCourse(courseIndex+(course.code&&delta<0?0:delta));resetRace();controls();synth.cue('click');
}
function startChapter(id){
 if(phase!=='home')return;
 const stage=chapterStages.find(s=>s.id===id),saved=loadChapterProgress();
 if(!stage||!saved.progress||!chapterUnlocked(saved.progress,id)){showCareer(3);return}
 const old=course,climate=old.code?selections.get(old.id):undefined,target=courses[stage.course];
 descentReturn={index:courseIndex,generated:old.code?old:null,chapter:{difficulty,weatherKey:target.id,weatherValue:selections.get(target.id)}};
 $('career').close();loadCourse(stage.course);
 if(old.code&&climate!==undefined)selections.set(old.id,climate);
 selections.set(target.id,stage.weather||'clear');difficulty=stage.id==='bay-pursuit'?0:1;updateLevel();
 chapterRun={id,linkDone:false};start(false,null,TRIAL_RULE_V1,stage.mode);
}
// WORLD TOUR RULES
const tourRoutes=['shanghai-dawn','altay-snowforest','mist-descent'],tourPoints=[10,7,5,3,2,1];
const tourNew=level=>({version:1,level,rounds:[]});
function tourValid(value){
 return value?.version===1&&Number.isInteger(value.level)&&value.level>=0&&value.level<3&&
   Array.isArray(value.rounds)&&value.rounds.length<=tourRoutes.length&&value.rounds.every(r=>
     Array.isArray(r?.order)&&r.order.length===6&&new Set(r.order).size===6&&
     r.order.every(id=>Number.isInteger(id)&&id>=0&&id<6)&&Number.isFinite(r.time)&&r.time>0);
}
function tourAdd(season,order,time){
 if(!tourValid(season)||season.rounds.length>=tourRoutes.length)return false;
 const candidate={version:1,level:season.level,rounds:[...season.rounds,{order:Array.from(order),time}]};
 if(!tourValid(candidate))return false;
 season.rounds.push(candidate.rounds[candidate.rounds.length-1]);return true;
}
function tourStandings(season){
 const table=Array.from({length:6},(_,id)=>({id,total:0,last:6}));
 for(const round of season.rounds)round.order.forEach((id,place)=>{table[id].total+=tourPoints[place];table[id].last=place});
 return table.sort((a,b)=>b.total-a.total||a.last-b.last||a.id-b.id);
}
// WORLD TOUR RULES END
const tourKey='nightshift-world-tour-v1';
let tour=null,tourMemory=null,tourOriginalDifficulty=null,tourSaved=true;
function readTour(){
 if(tourMemory)return {value:tourMemory,status:'memory'};
 try{
   const raw=localStorage.getItem(tourKey);
   if(raw===null)return {value:null,status:'empty'};
   let value;try{value=JSON.parse(raw)}catch{return {value:null,status:'invalid'}}
   return tourValid(value)?{value,status:'saved'}:{value:null,status:'invalid'};
 }catch{return {value:null,status:'unavailable'}}
}
function saveTour(){
 try{
   const raw=JSON.stringify(tour);localStorage.setItem(tourKey,raw);
   if(localStorage.getItem(tourKey)!==raw)throw new Error('save mismatch');
   // 与现有存档一样记录最近写入时间；元信息失败不影响已验证的赛事进度。
   try{
     let meta={};try{meta=JSON.parse(localStorage.getItem('nightshift-save-meta-v1')||'{}')||{}}catch{}
     if(!meta.keys||typeof meta.keys!=='object')meta.keys={};
     meta.keys[tourKey]=new Date().toISOString();localStorage.setItem('nightshift-save-meta-v1',JSON.stringify(meta));
   }catch{}
   tourMemory=null;tourSaved=true;
 }catch{tourMemory=tour;tourSaved=false}
}
function tourNext(){
 const route=getCourseById(tourRoutes[tour.rounds.length]);
 if(!route)return;
 loadCourse(0,route);start(false,null,TRIAL_RULE_V1,'descent');
}
function startWorldTour(){
 if(phase!=='home')return;
 const stored=readTour();
 if(stored.status==='invalid'){$('tourStatus').textContent='巡回赛存档无法读取，原数据已保留。';return}
 const old=course,climate=old.code?selections.get(old.id):undefined;
 tour=stored.value&&stored.value.rounds.length<tourRoutes.length?stored.value:tourNew(difficulty);
 tourSaved=stored.status!=='memory'&&stored.status!=='unavailable';
 tourOriginalDifficulty=difficulty;difficulty=tour.level;updateLevel();
 descentReturn={index:courseIndex,generated:course.code?course:null};
 $('modes').close();tourNext();
 if(old.code&&climate!==undefined)selections.set(old.id,climate);
}
function start(timed=false,run=null,preferred=TRIAL_RULE_V2,mode='race'){
 if($('panel').open)$('panel').close();
 dailyRun=run;activeTrialRule=trialRuleFor(run,preferred);readRecord(activeTrialRule);
 $('dailyStatus').hidden=true;
 release();resetRace(timed,activeTrialRule,mode);phase='count';lastTime=performance.now();acc=0;
 controls();synth.cue('tick');announce('倒计时，准备起跑');
}
function home(){
 $('panel').close();release();
 if(tour){tour=null;difficulty=tourOriginalDifficulty;tourOriginalDifficulty=null;updateLevel()}
 dailyRun=null;
 $('dailyStatus').hidden=true;
 if(descentReturn){
   const saved=descentReturn;descentReturn=null;
   if(saved.chapter){
     const c=saved.chapter;if(c.weatherValue===undefined)selections.delete(c.weatherKey);else selections.set(c.weatherKey,c.weatherValue);
     difficulty=c.difficulty;updateLevel();chapterRun=null;
   }
   loadCourse(saved.index,saved.generated);
 }else if(cup){
   cup=null;
   if(returnGenerated||courseIndex!==returnCourse)loadCourse(returnCourse,returnGenerated);else readRecord(trialRuleFor(dailyRun));
   returnGenerated=null;
 }else readRecord(trialRuleFor(null));
 resetRace();phase='home';
 synth.update(0,false,0,false);controls();
}
// 锦标赛只保存各站的最终顺序，积分和同分顺序每次重算。两种赛制独立续赛。
const cupPoints=[10,7,5,3,2,1],seasons=new Map(),temporary=new Set();
let boardSize=3,returnCourse=0,returnGenerated=null,descentReturn=null,prizeView=null;
const cupKey=size=>'nightshift-cup-v1-'+size;
const stageIndex=(series,n)=>mod(series.start+n*(series.size===3?2:1),courses.length);
const completeCup=series=>series.rounds.length===series.size;
function validCup(value,size){
 return value?.size===size&&(value.level===undefined||validIndex(value.level,levels))&&validIndex(value.start,courses)&&Array.isArray(value.rounds)&&
   value.rounds.length<=size&&value.rounds.every(r=>
     Array.isArray(r?.order)&&r.order.length===drivers.length&&new Set(r.order).size===drivers.length&&
     r.order.every(id=>validIndex(id,drivers))&&Number.isFinite(r.time)&&r.time>0&&
     validIndex(r.car,fleet)&&validIndex(r.paint,finishes)&&validIndex(r.flame,flames));
}
function newSeason(size){
 return {size,start:cup?returnCourse:courseIndex,level:difficulty,rounds:[]};
}
function updateCupBadge(){
 const pending=[...seasons.values()].some(s=>!completeCup(s));
 $('cupButton').classList.toggle('saved',pending);
 $('cupButton').title=pending?'锦标赛 · 继续赛程':'锦标赛 · 3 站 / 6 站';
 for(const size of [3,6]){
   const s=seasons.get(size);
   const status=!s?(size===3?'6–9 分钟':'12–18 分钟'):completeCup(s)?'已完赛':'续赛第 '+(s.rounds.length+1)+' 站';
   $(size===3?'miniCup':'worldCup').querySelector('small').textContent=size+' 站 · '+status;
 }
}
for(const size of [6,3]){
 const saved=readBest(cupKey(size));
 if(validCup(saved,size)){
   seasons.set(size,saved);
   if(!completeCup(saved))boardSize=size;
 }
}
updateCupBadge();
function saveCup(){
 seasons.set(cup.size,cup);
 if(saveBest(cupKey(cup.size),cup))temporary.delete(cup.size);else temporary.add(cup.size);
 updateCupBadge();
}
function standings(series){
 const table=drivers.map((driver,id)=>({id,total:0,gain:0}));
 for(const round of series.rounds){
   round.order.forEach((id,place)=>{
     table[id].gain=cupPoints[place];table[id].total+=cupPoints[place];
   });
 }
 return table.sort((a,b)=>b.total-a.total||b.gain-a.gain);
}
function scoreRound(){
 // 玩家过线时锁定本站。已经过线的按插值时间排位，未过线的按赛道进度排位。
 const order=cars.slice().sort((a,b)=>{
   if(a.finish&&b.finish)return a.finish-b.finish;
   return a.finish?-1:b.finish?1:b.d-a.d;
 }).map(c=>c.id);
 const [paint,flame]=custom[selected];
 cup.rounds.push({order,time:hero.finish,car:selected,paint,flame,number:numbers[selected]});
 saveCup();
}
function showSeries(size){
 boardSize=size;
 const panel=$('series'),series=seasons.get(size)||newSeason(size);
 const n=series.rounds.length,last=series.rounds[n-1],done=completeCup(series);
 const table=standings(series),place=table.findIndex(row=>!row.id)+1;
 const next=courses[done?newSeason(size).start:stageIndex(series,n)];
 $('miniCup').setAttribute('aria-pressed',String(size===3));
 $('worldCup').setAttribute('aria-pressed',String(size===6));
 $('cupTitle').textContent=done?'赛季结束 · 总排名第 '+place+' 名':
   n?'第 '+n+' 站完成 · 总排名第 '+place+' 名':'第 1 站 · '+next.name;
 $('cupInfo').textContent=levels[series.level??1]+' · '+(last?
   courses[stageIndex(series,n-1)].name+' · 第 '+(last.order.indexOf(0)+1)+' 名 · '+fmt(last.time):
   fleet[selected].name+' · 标准圈数 · 动态天气 · 每站保存');
 if(cup===series&&drive.payout)$('cupInfo').append(rewardLine());
 $('cupRoute').replaceChildren(...Array.from({length:size},(_,i)=>{
   const node=document.createElement('span');
   node.textContent=(i<n?'✓ ':two(i+1)+' ')+courses[stageIndex(series,i)].name;
   node.className=i<n?'done':i===n?'upcoming':'';
   return node;
 }));
 $('scores').replaceChildren(...table.map(({id,total,gain},i)=>{
   const row=document.createElement('tr'),driver=drivers[id];
   if(!id)row.classList.add('player');
   if(!i&&n)row.classList.add('leader');
   for(const text of [n?two(i+1):'–',driver.name,id?driver.style:setups[last?.car??selected].role,n?'+'+gain:'–',total]){
     const td=document.createElement('td');td.textContent=text;row.append(td);
   }
   return row;
 }));
 const storage=temporary.has(size)?'仅本页保存，刷新会丢失进度。':n?'本届成绩已保存。':'';
 $('cupNote').textContent=storage+'各名次得 '+cupPoints.join(' / ')+' 分。你冲线时锁定排名，同分看最近一站。';
 $('cupRace').textContent=(done?'新一届':n?'下一站':'开始比赛')+' · '+next.name;
 panel.classList.toggle('award',done);
 $('winner').hidden=!done;prizeView=null;
 app.classList.toggle('celebrating',done);
 if(!panel.open)panel.showModal();
 if(done){
   const id=table[0].id,model=gridModel(id,last.car);
   $('champion').textContent='总冠军 · '+drivers[id].name+' / '+fleet[model].name;
   const number=!id&&validIndex(last.number,decalNumbers)?last.number:model;
   prizeView={model,number,pair:id?[0,0]:[last.paint,last.flame],mode:0,pitch:.32,zoom:1.04,
     start:seconds,box:gameBox($('prizeCar'))};
 }
 panel.scrollTop=$('board').scrollTop=0;
 announce($('cupTitle').textContent);dirty=true;
}
function leaveSeries(){
 $('series').close();app.classList.remove('celebrating');prizeView=null;dirty=true;
 if(cup)home();
 $('cupButton').focus({preventScroll:true});
}
function startRound(){
 const saved=seasons.get(boardSize);
 if(!cup){returnCourse=courseIndex;returnGenerated=course.code?course:null}
 $('series').close();app.classList.remove('celebrating');prizeView=null;
 cup=saved&&!completeCup(saved)?saved:newSeason(boardSize);
 if(!cup.rounds.length)saveCup();
 const index=stageIndex(cup,cup.rounds.length);
 if(course.code||index!==courseIndex)loadCourse(index);
 start();
}
$('cupButton').onclick=()=>{release();showSeries(boardSize)};
$('miniCup').onclick=()=>showSeries(3);
$('worldCup').onclick=()=>showSeries(6);
$('cupRace').onclick=startRound;
$('cupQuit').onclick=leaveSeries;
$('series').addEventListener('cancel',e=>{e.preventDefault();leaveSeries()});
function showStats(rows){
 const el=$('stats');el.replaceChildren();
 for(const [key,val,diff] of rows){
   const line=document.createElement('div'),b=document.createElement('strong');
   line.className='row';b.textContent=val;line.append(key);
   if(Number.isFinite(diff)){
     const delta=document.createElement('span');delta.className='delta';
     delta.textContent=(diff>0?'+':'')+diff.toFixed(3);
     delta.style.color=diff<0?acid:diff>0?'#ffb373':dim;
     line.append(delta);
   }
   line.append(b);el.append(line);
 }
}
// DIALOG
function pause(){
 if(phase!=='race'&&phase!=='count')return;
 previous=phase;phase='paused';release();synth.update(0,false,0,false);
 $('advance').hidden=true;
 $('caption').textContent=course.name+' · '+weatherName(weather.id)+' · '+(course.open?'单程穿越':checkpointRun?'检查点续时':pursuit?'追击赛':elimination?'末位淘汰赛':dailyRun?'每日挑战':trial?'单圈计时 · '+(activeTrialRule===TRIAL_RULE_V1?'经典规则':'新规则'):levels[raceLevel()]+' · '+raceLabel());$('result').textContent='比赛已暂停';
 $('resume').hidden=false;$('again').className='secondary';$('again').textContent=trial?'重新计时':'重新比赛';
 showStats([checkpointRun?['剩余时间',checkpointRun.remaining.toFixed(1)+' 秒']:trial?['计时最佳',trialBest?fmt(trialBest.time):'首次计时']:['当前排名',rank+' / '+(pursuit?2:elimination?elimination.active.size:6)],['已行驶',(hero.d/1000).toFixed(2)+' km'],['比赛用时',fmt(elapsed)]]);
 controls();$('panel').showModal();
}
function resume(){
 if(phase!=='paused')return;
 $('panel').close();release();phase=previous;lastTime=performance.now();
 synth.cue('click');controls();
}
// 按距离而非累计时间比较同一段；只报告最大正失时，不推断驾驶原因。
function trialLossWindow(current,reference,step){
 if(!Array.isArray(current)||!Array.isArray(reference)||current.length!==reference.length||!Number.isFinite(step)||step<=0||120%step!==0)return null;
 const width=120/step;if(current.length<=width)return null;
 for(const samples of [current,reference])for(let i=0;i<samples.length;i++){
   const t=samples[i]?.[0];if(!Number.isSafeInteger(t)||t<0||(i===0&&t!==0)||(i>0&&t<=samples[i-1][0]))return null;
 }
 let best=null;
 for(let i=0;i+width<current.length;i++){
   const j=i+width,lossMs=(current[j][0]-current[i][0])-(reference[j][0]-reference[i][0]);
   if(lossMs>0&&(!best||lossMs>best.lossMs))best={start:i*step,end:j*step,lossMs};
 }
 return best;
}
// E1 TRIAL RECAP END
function timeTrialResult(){
 const old=trialBest,record=!old||hero.finish<old.time;
 if(record){
   trialBest={time:hero.finish,samples:trace};
   saveBest(trialKey(activeTrialRule),trialBest);showTrialTime();
 }
 $('caption').textContent=course.name+' · '+weatherName(weather.mode)+' · 单圈计时 · '+(activeTrialRule===TRIAL_RULE_V1?'经典规则':'新规则');
 const diff=old?(Math.round(hero.finish*1000)-Math.round(old.time*1000))/1000:0;
 $('result').textContent=!old?'首圈完成 · 影子已保存':diff===0?'与最佳持平':
   (record?'新纪录 · 快 ':'比最佳慢 ')+abs(diff).toFixed(3)+' 秒';
 const rows=[['本圈用时',fmt(hero.finish)],['计时最佳',fmt(trialBest.time)],['漂移距离',Math.round(drift.total)+' m']];
 // 三段共享相同的距离边界，比较各段用时而非累计差值。
 for(let i=0;i<3;i++){
   const a=Math.round(i*(trace.length-1)/3),b=Math.round((i+1)*(trace.length-1)/3);
   const duration=s=>s[b][0]-s[a][0],ms=duration(trace);
   rows.push(['第 '+(i+1)+' 段',fmt(ms/1000),old?(ms-duration(old.samples))/1000:null]);
 }
 showStats(rows);
 if(old&&!record&&trace.length>120/sampleStep){
   const loss=trialLossWindow(trace,old.samples,sampleStep);
   if(loss){
     const note=document.createElement('p');note.className='raceRecap';
     note.textContent='本圈失时最多：'+loss.start+'–'+loss.end+' m · 比最佳慢 '+(loss.lossMs/1000).toFixed(3)+' 秒';
     $('stats').append(note);
   }
 }
 $('advance').hidden=true;$('again').textContent='再跑一圈';$('again').className='primary';
 if(dailyRun&&course.code===dailyRun.mapCode){
   $('caption').textContent=course.name+' · '+weatherName(weather.mode)+' · 每日挑战';
   $('again').textContent='返回挑战榜';
   dailyRun.callback({mapCode:course.code,timeMs:Math.round(hero.finish*1000),samples:trace.map(r=>r.slice())});
 }
}
function raceResult(){
 const bestLap=min(...lapTimes),record=pb===0||hero.finish<pb;
 pb=record?hero.finish:pb;lapRecord=lapRecord?min(lapRecord,bestLap):bestLap;
 saveBest(recordKey(),{pb,lap:lapRecord});
 $('caption').textContent=levels[raceLevel()]+' · '+raceLabel()+' · '+course.name+' · '+weatherName(weather.mode)+(record?' · 新纪录':'');
 $('result').textContent=rank===1?'冠军 · 第 1 名':'冲线 · 第 '+rank+' 名';
 $('again').textContent='再跑一场';$('again').className='secondary';
 $('advance').hidden=false;
 $('advance').textContent=courseIndex===courses.length-1?'回到首关 · '+courses[0].name:'下一关 · '+courses[courseIndex+1].name;
 showStats([['总用时',fmt(hero.finish)],['个人最佳',fmt(pb)],['漂移距离',Math.round(drift.total)+' m']]);
 const laps=document.createElement('div'),recap=document.createElement('div');
 laps.className='lapGrid';recap.className='raceRecap';
 lapTimes.forEach((v,i)=>{
   const cell=document.createElement('span'),number=document.createElement('b');
   number.textContent=i+1;cell.append(number,fmt(v));
   if(v===bestLap)cell.className='fastest';
   cell.setAttribute('aria-label','第 '+(i+1)+' 圈 '+fmt(v)+(v===bestLap?' 最快':''));
   laps.append(cell);
 });
 recap.textContent='完美漂移 '+drive.perfect+'  ·  最佳连击 ×'+drive.best+'  ·  超频 '+drive.uses+' 次';
 $('stats').append(laps,recap);
}
function eliminationResult(){
 const result=elimination.result;
 $('caption').textContent=course.name+' · 末位淘汰赛';
 $('result').textContent=result.reason==='win'?'获胜 · 第 1 名':'已淘汰 · 第 '+result.position+' 名';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function descentResult(){
 descentSession.result={won:rank===1,position:rank,time:hero.finish,distance:L};
 if(tour){
   const order=cars.slice().sort((a,b)=>a.finish&&b.finish?a.finish-b.finish:a.finish?-1:b.finish?1:b.d-a.d).map(c=>c.id);
   if(tourAdd(tour,order,hero.finish))saveTour();
   const n=tour.rounds.length,table=tourStandings(tour),place=table.findIndex(row=>row.id===0)+1;
   $('caption').textContent='世界巡回 · 第 '+n+' / '+tourRoutes.length+' 站 · '+course.name;
   $('result').textContent=n===tourRoutes.length?'巡回赛完成 · 总排名第 '+place+' 名':'本站第 '+rank+' 名 · 总排名第 '+place+' 名';
   $('again').textContent='返回首页';$('again').className='secondary';
   $('advance').hidden=n===tourRoutes.length;$('advance').className='primary';
   if(n<tourRoutes.length)$('advance').textContent='下一站 · '+getCourseById(tourRoutes[n]).name;
   showStats([['本站用时',fmt(hero.finish)],['累计积分',String(table.find(row=>row.id===0).total)],['进度',tourSaved?'已保存':'仅本页保存，刷新后可能丢失']]);
   return;
 }
 $('caption').textContent=course.name+' · 单程穿越';
 $('result').textContent='完成 · 第 '+rank+' 名';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(hero.finish)],['行驶距离',(L/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function pursuitResult(){
 const result=pursuit.result;
 $('caption').textContent=course.name+' · 追击赛';
 $('result').textContent=result.reason==='won'?'追击成功':result.reason==='lost'?'未追上对手':'平局 · 再试一次';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function checkpointResult(){
 const result=checkpointRun.result;
 $('caption').textContent=course.name+' · 检查点续时';
 $('result').textContent=result.won?'挑战完成':'时间耗尽';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 const rows=[['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km']];
 if(!result.won)rows.push(['下一目标',(checkpointRun.next<checkpointRun.points.length?'检查点':'终点')+' · '+Math.ceil(Math.max(0,result.nextTarget-result.distance))+' m']);
 rows.push(['说明','本局不计生涯奖励']);showStats(rows);
}
function rewardLine(){
 const line=document.createElement('span');
 line.className='prizeLine';line.textContent=drive.payout;
 return line;
}
function chapterResult(){
 const stage=chapterStages.find(s=>s.id===chapterRun.id),result=elimination?.result||checkpointRun?.result||pursuit?.result;
 const time=result?.time||hero.finish,stars=chapterStars(stage.id,{
   finished:result?result.reason==='finished'||result.won===true:!!hero.finish,won:result?.won,
   rank,link:chapterRun.linkDone,best:drive.best,perfect:drive.perfect,impacts:drive.impacts,remaining:checkpointRun?.remaining||0
 });
 const saved=stars?commitChapterProgress(stage.id,stars,Math.max(1,Math.round(time*1000)),stage.reward):null;
 chapterRun.outcome={stars,time};
 $('caption').textContent=stage.chapter+' · '+stage.name;
 $('result').textContent=stars?'任务完成 · '+stars+' 星':'任务未达成';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 const rows=[['本局用时',fmt(time)],['本局评价',stars?'★'.repeat(stars):'未达成']];
 if(saved?.saved){
   rows.push(['历史最高','★'.repeat(saved.progress.stages[stage.id].stars)]);
   rows.push(['称号「'+stage.name+'」',saved.granted?'已获得':'此前已获得']);
 }else if(stars)rows.push(['存档','保存失败，请检查本地存储后重试']);
 rows.push(['说明','章节任务不计入常规竞速奖励']);showStats(rows);
}
function finish(){
 if(phase==='finish')return;
 phase='finish';release();synth.update(0,false,0,false);
 $('resume').hidden=true;
 if(chapterRun){chapterResult();announce($('result').textContent);controls();if(elimination||reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(elimination){eliminationResult();announce($('result').textContent);controls();$('panel').showModal();return}
 if(checkpointRun){checkpointResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(pursuit){pursuitResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(course.open){descentResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(course.code)rememberRoute(course.code);
 const newRecord=!cup&&(trial?trialBest&&hero.finish<trialBest.time:pb&&hero.finish<pb);
 if(cup)scoreRound();else if(trial)timeTrialResult();else raceResult();
 if(course.code){
   $('advance').hidden=false;$('advance').textContent='换一张随机赛道';
   $('advance').className=dailyRun?'secondary':'primary';
   $('again').className=dailyRun?'primary':'secondary';
 }else{
   $('advance').className='primary';
 }
 const levelBefore=driverLevel();
 drive.payout=rewardRace();
 if(!cup)$('caption').append(rewardLine());
 const won=cup&&completeCup(cup)?standings(cup)[0].id===0:rank===1;
 const victory=!trial&&won;
 synth.cue(victory?'victory':'finish');
 if(newRecord||driverLevel()>levelBefore)synth.cue(newRecord?'record':'unlock',victory?1.36:.86);
 announce(cup?'本站第 '+rank+' 名':$('result').textContent);controls();
 if(trial||reduced.matches){
   if(cup)showSeries(cup.size);else $('panel').showModal();
   return;
 }
 finishProgress=0;$('skipFinish').hidden=false;
}
function showPodium(){
 $('skipFinish').hidden=true;finishProgress=1;
 if(cup)showSeries(cup.size);else if(!$('panel').open)$('panel').showModal();
 dirty=true;
}
$('skipFinish').onclick=showPodium;
function changeView(){
 view=1-view;dirty=true;
 $('view').setAttribute('aria-pressed',String(!!view));announce(view?'车头视角':'跟车视角');
}
$('prev').onclick=()=>choose(-1);$('next').onclick=()=>choose(1);
$('advance').onclick=()=>{
 if(tour){tourNext();return}
 if(course.code){home();shuffleRoute();return}
 loadCourse(courseIndex+1);start();
};
$('start').onclick=()=>start();$('trial').onclick=()=>start(true);
let forestPreviewReady=false;
let descentChoice=null;
function showDescentPreview(){
 descentChoice=descentChoice||forestCourse;
 const points=makeOpenTrack(descentChoice.knots),outline=mapRoute(points,true),end=outline[outline.length-1];
 drawRoute($('forestPreview'),$('forestOrigin'),outline,true);
 $('forestFinish').setAttribute('cx',end[0]*100);$('forestFinish').setAttribute('cy',end[1]*100);
 $('descentDetails').textContent=(descentChoice===forestCourse?'雾岭森林':descentChoice.name)+' · '+((points.length-1)/1000).toFixed(2)+' km · 约 1 分钟';
 $('descentDescription').textContent=descentChoice.id==='shanghai-dawn'?'沿江穿过隧道，驶上大桥迎接晨光。':
   descentChoice.id==='altay-snowforest'?'穿越雪林连续弯道，留意分段冰面，驶向山间终点。':'从观测站驶向湖畔终点，完成单程穿越；结束后可以重试。';
 $('descentStart').textContent='开始'+descentChoice.name;
 $('forestPreview').parentElement.setAttribute('aria-label',descentChoice.name+'单程路线预览，青色为起点，橙色为终点');
}
$('descentSelect').onchange=()=>{
 descentChoice=getCourseById($('descentSelect').value)||forestCourse;
 showDescentPreview();
};
$('moreModes').onclick=()=>{
 if(phase!=='home')return;
 if(!forestPreviewReady){
   showDescentPreview();forestPreviewReady=true;
 }
 $('modes').showModal();
};
$('modesClose').onclick=()=>$('modes').close();
$('tourStart').onclick=startWorldTour;
$('eliminationStart').onclick=()=>{if(phase!=='home')return;$('modes').close();loadCourse(0);start(false,null,TRIAL_RULE_V1,'elimination')};
$('descentStart').onclick=()=>{if(phase!=='home')return;descentReturn={index:courseIndex,generated:course.code?course:null};$('modes').close();loadCourse(0,descentChoice||forestCourse);start(false,null,TRIAL_RULE_V1,'descent')};
$('pursuitStart').onclick=()=>{if(phase!=='home')return;const old=course,climate=old.code?selections.get(old.id):undefined;descentReturn={index:courseIndex,generated:old.code?old:null};$('modes').close();loadCourse(0);if(old.code&&climate!==undefined)selections.set(old.id,climate);start(false,null,TRIAL_RULE_V1,'pursuit')};
$('checkpointStart').onclick=()=>{if(phase!=='home')return;const old=course,climate=old.code?selections.get(old.id):undefined;descentReturn={index:courseIndex,generated:old.code?old:null};$('modes').close();loadCourse(0);if(old.code&&climate!==undefined)selections.set(old.id,climate);start(false,null,TRIAL_RULE_V1,'checkpoint')};
$('legacyTrial').onclick=()=>{if(phase==='home')start(true,null,TRIAL_RULE_V1)};
$('again').onclick=()=>{
 if(tour&&phase==='finish'){home();return}
 // 暂停重开仍是同一次未提交的挑战。完成后回榜，下一次开赛需重新领取凭证。
 if(phase==='finish'&&dailyRun){home();$('dailyButton').click();return}
 start(trial,dailyRun,activeTrialRule,course.open?'descent':checkpointRun?'checkpoint':pursuit?'pursuit':elimination?'elimination':'race');
};
$('resume').onclick=resume;
$('exit').onclick=home;$('view').onclick=changeView;
$('pause').onclick=pause;$('help').onclick=()=>$('guide').showModal();
$('understood').onclick=()=>$('guide').close();
