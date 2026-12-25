// 短局保留原圈数及历史纪录。标准赛按圈数隔离，单圈计时与两种赛程无关。
const suffix=id=>id==='clear'?'':'-weather-'+id;
const recordKey=(id=raceClimate())=>'nightshift-record-v1'+(course.id==='port'?'':'-'+course.id)+suffix(id)+(sprint?'':'-standard-'+course.laps)+(difficulty===1?'':'-level-'+difficulty);
// 每日赛固定 v1；普通计时默认 v2，也可从经典入口选择 v1。
function trialRuleFor(run,preferred=TRIAL_RULE_V2){
 if(run)return TRIAL_RULE_V1;
 if(preferred!==TRIAL_RULE_V1&&preferred!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 return preferred;
}
function trialKey(rule,id=trialClimate()){
 if(rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 return 'nightshift-trial-v'+rule+'-'+course.id+suffix(id);
}
const records=new Map();
function readBest(key){
 if(records.has(key))return records.get(key);
 try{return JSON.parse(localStorage.getItem(key))}catch{return null}
}
function saveBest(key,best){
 records.set(key,best);
 try{
  localStorage.setItem(key,JSON.stringify(best));
  // 记录该存档键的最近写入时刻，供账号面板展示“本机最近保存时间”。失败不影响存档本身。
  try{
   let m={};try{m=JSON.parse(localStorage.getItem('nightshift-save-meta-v1')||'{}')||{}}catch{}
   if(!m.keys||typeof m.keys!=='object')m.keys={};
   m.keys[key]=new Date().toISOString();
   localStorage.setItem('nightshift-save-meta-v1',JSON.stringify(m));
  }catch{}
  return true;
 }catch{return false}
}
// 地图册只记录版本化地图码。只有完赛才更新游玩顺序，已收藏的成绩不占八个历史名额。
const bookKey='nightshift-maps-v1',bookData=readBest(bookKey);
function validCode(code){return !!parseRouteCode(code)}
const codes=list=>Array.isArray(list)?[...new Set(list.filter(validCode))]:[];
const stars=codes(bookData?.stars).slice(0,12);
let recent=codes(bookData?.recent).slice(0,20);
function rememberRoute(code){
 if(code)recent=[code,...recent.filter(c=>c!==code)];
 const stale=recent.filter(c=>!stars.includes(c)).slice(8);
 recent=recent.filter(c=>!stale.includes(c));
 for(const old of stale){
   // 严格限定为对应随机图的两个键前缀，绝不删除固定关卡或其他应用存档。
   const belongs=(k,prefix)=>k===prefix||k.startsWith(prefix+'-');
   const owned=k=>belongs(k,'nightshift-record-v1-random-'+old)||
     [TRIAL_RULE_V1,TRIAL_RULE_V2].some(rule=>belongs(k,'nightshift-trial-v'+rule+'-random-'+old));
   selections.delete('random-'+old);
   for(const key of records.keys())if(owned(key))records.delete(key);
   try{for(const key of Object.keys(localStorage))if(owned(key))localStorage.removeItem(key)}catch{}
 }
 return saveBest(bookKey,{stars,recent});
}
function showRouteLabel(){
 const saved=stars.includes(course.code);
 $('stage').textContent=course.code||two(courseIndex+1)+' / '+two(courses.length)+' · '+pavement.name;
 $('mapLabel').textContent=saved?'★ 收藏':course.code?'地图码':'地图册';
 $('mapBook').classList.toggle('saved',saved);
 $('shuffle').querySelector('span').textContent=course.code?'换一张':'随机';
}
function routeList(id,list){
 const box=$(id);box.replaceChildren();
 for(const code of list){
   const button=document.createElement('button'),label=document.createElement('small');
   button.setAttribute('aria-current',String(code===course.code));
   label.textContent=code;button.append(routeNameByCode(code),label);
   button.onclick=()=>selectRoute(generateRouteByCode(code));
   box.append(button);
 }
}
function renderBook(){
 const generated=!!course.code,saved=stars.includes(course.code);
 $('bookPath').setAttribute('d',$('route').getAttribute('d'));
 $('bookPath').setAttribute('stroke',blue);
 for(const key of ['cx','cy'])$('bookOrigin').setAttribute(key,$('origin').getAttribute(key));
 $('bookCode').textContent=course.code||'STAGE '+two(courseIndex+1);
 $('bookName').textContent=course.name;
 $('bookSurface').textContent=pavement.name+' · '+pavement.extra+' · '+bends.length+' 弯';
 $('bookLength').textContent=(L/1000).toFixed(2)+' km × '+raceLaps()+' 圈 · '+course.level;
 $('starRoute').hidden=$('copyRoute').hidden=!generated;
 $('starRoute').textContent=saved?'★ 取消收藏':'☆ 收藏';
 $('starRoute').setAttribute('aria-pressed',String(saved));
 $('newRoute').textContent=generated?'换一张':'生成随机赛道';
 $('routeNote').textContent=generated?'分享地图码可重现路线。车辆、赛程和天气可另选。':'随机生成新路线，或用朋友的地图码挑战同一条赛道。';
 $('savedTitle').textContent='我的收藏 · '+stars.length+' / 12';
 const history=recent.filter(c=>!stars.includes(c));
 routeList('savedRoutes',stars);routeList('recentRoutes',history);
 if(!stars.length)$('savedRoutes').textContent='还没有收藏';
 $('recentTitle').hidden=!history.length;
}
$('mapBook').onclick=()=>{
 release();$('routeInput').value='';renderBook();$('routes').showModal();
 $('routes').scrollTop=$('routeLibrary').scrollTop=0;
};
$('routesClose').onclick=()=>$('routes').close();
$('starRoute').onclick=()=>{
 const code=course.code,i=stars.indexOf(code);
 if(!code)return;
 if(i>=0)stars.splice(i,1);
 else if(stars.length<12)stars.unshift(code);
 else{$('routeNote').textContent='收藏已满，请先选择一张旧地图取消收藏。';return}
 const stored=rememberRoute();synth.cue(i<0?'saved':'click');
 renderBook();showRouteLabel();
 $('routeNote').textContent=(i<0?'已收藏':'已取消收藏')+(stored?'。':'，存储不可用，仅本次有效，请记下地图码。');
};
$('copyRoute').onclick=async()=>{
 const code=course.code;
 try{
   await navigator.clipboard.writeText(code);
   if(course.code===code)$('routeNote').textContent='已复制地图码 '+code;
 }catch{
   if(course.code!==code||!$('routes').open)return;
   $('routeInput').value=code;$('routeInput').select();
   $('routeNote').textContent='已选中地图码，请手动复制。';
 }
};
$('routeForm').onsubmit=e=>{
 e.preventDefault();
 const code=$('routeInput').value.trim().toUpperCase();
 if(!validCode(code)){$('routeNote').textContent='地图码无效，请检查 R1- 或 R2-H/T/M- 与后面的 7 位数字或字母。';return}
 selectRoute(generateRouteByCode(code));
};
function selectRoute(next,sound='load'){
 if($('routes').open)$('routes').close();
 loadCourse(courseIndex,next);resetRace();controls();synth.cue(sound);
 announce(course.name+'，'+pavement.name+'与'+pavement.extra+'，地图码 '+course.code);
}
function shuffleRoute(){
 // 只在换图时排除相似轮廓。直接输入地图码永远使用原种子，不依赖上一张图。
 const seed=crypto.getRandomValues(new Uint32Array(1))[0],current=parseRouteCode(course.code);
 let next;
 for(let i=0;i<5;i++){
   let candidate=(seed+Math.imul(i,0x9e3779b1))>>>0;
   if(current?.version===2&&candidate===current.seed)candidate=(candidate+1)>>>0;
   next=current?.version===2?generateCourseV2(candidate,current.style):generateCourse(candidate);
   const {turns,outline}=next;
   const sameTurns=turns.length===bends.length&&turns.every((b,j)=>b.dir===bends[j].dir&&abs(b.start/next.points.length-bends[j].start/L)<.05);
   let delta=0;
   for(let j=0;j<24;j++){
     const [x,y]=path2D[floor(j*path2D.length/24)],[u,v]=outline[floor(j*outline.length/24)];
     delta+=Math.hypot(x-u,y-v);
   }
   if(!sameTurns&&delta/24>.08&&next.name!==course.name)break;
 }
 selectRoute(next,'random');
}
$('shuffle').onclick=$('newRoute').onclick=shuffleRoute;
for(const style of ['H','T','M'])$('routeStyle'+style).onclick=()=>{
 const seed=crypto.getRandomValues(new Uint32Array(1))[0];selectRoute(generateCourseV2(seed,style),'random');
};
