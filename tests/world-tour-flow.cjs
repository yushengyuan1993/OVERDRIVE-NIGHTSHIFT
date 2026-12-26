// 执行真实赛事 UI 逻辑，使用内存 DOM、存储和虚拟车辆，不连接云端。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function fixture(initial={},fail=false){return vm.runInNewContext([
 `const storage=new Map(Object.entries(${JSON.stringify(initial)}));let failing=${fail};
 const localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>{if(failing)throw Error('full');storage.set(k,v)}};
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{open:false,hidden:false,textContent:'',className:'',close(){this.open=false},showModal(){this.open=true}});return nodes.get(id)};
 const routes=['shanghai-dawn','altay-snowforest','mist-descent'].map(id=>({id,name:id,open:true}));
 const getCourseById=id=>routes.find(c=>c.id===id),selections=new Map([['random-test','rain']]);
 let difficulty=2,courseIndex=2,course={id:'random-test',code:'R2-TEST'},descentReturn=null,chapterRun=null,cup=null,returnGenerated=null,returnCourse=0;
 let phase='home',dailyRun=null,activeTrialRule=1,lastTime=0,acc=0,trial=false,rank=1,L=4800,hero={finish:60},descentSession=null,elimination=null,checkpointRun=null,pursuit=null,reduced={matches:true};
 const cars=Array.from({length:6},(_,id)=>({id,finish:id===0?60:0,d:5000-id}));
 const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,performance={now:()=>0},synth={cue(){},update(){}};
 const trialRuleFor=(r,p=1)=>p,readRecord=()=>{},release=()=>{},controls=()=>{},announce=()=>{},updateLevel=()=>{},fmt=x=>String(x),showStats=rows=>{globalThis.rows=rows};
 const loadCourse=(i,c)=>{if(course.code)selections.delete(course.id);courseIndex=i;course=c||{id:'fixed'}},resetRace=(timed,rule,mode)=>{descentSession=mode==='descent'?{result:null}:null};`,
 part('// WORLD TOUR RULES','// 锦标赛只保存'),part('function descentResult(){','function pursuitResult(){'),part('function finish(){','function showPodium(){'),
 part("$('advance').onclick=", "$('start').onclick="),part("$('again').onclick=", "$('resume').onclick="),
 `({startWorldTour,finish,home,readTour,next:()=>$('advance').onclick(),restart:()=>$('again').onclick(),setPhase:v=>{phase=v},setFail:v=>{failing=v},get:(k)=>storage.get(k),
 state:()=>({tour,course:course.id,difficulty,phase,climate:selections.get('random-test'),caption:$('caption').textContent,advance:$('advance').textContent,rows:globalThis.rows})})`
 ].join('\n'))}
const api=fixture();api.startWorldTour();
assert.equal(api.state().course,'shanghai-dawn');assert.equal(api.state().climate,'rain');
api.setPhase('paused');api.restart();assert.equal(api.state().tour.rounds.length,0,'暂停重开不计分');
api.finish();api.finish();assert.equal(api.state().tour.rounds.length,1,'重复触发完成不重复计分');assert.match(api.state().advance,/altay/);
api.next();assert.equal(api.state().course,'altay-snowforest');api.finish();
api.next();assert.equal(api.state().course,'mist-descent');api.finish();
assert.equal(api.state().tour.rounds.length,3);assert.match(api.state().caption,/3 \/ 3/);
api.home();assert.equal(api.state().course,'random-test');assert.equal(api.state().difficulty,2);assert.equal(api.state().climate,'rain');
const resume=fixture({'nightshift-world-tour-v1':JSON.stringify({version:1,level:0,rounds:[{order:[0,1,2,3,4,5],time:60}]})});
resume.startWorldTour();assert.equal(resume.state().course,'altay-snowforest');assert.equal(resume.state().difficulty,0);
const bad='{"version":99}',invalid=fixture({'nightshift-world-tour-v1':bad});invalid.startWorldTour();
assert.equal(invalid.get('nightshift-world-tour-v1'),bad);assert.equal(invalid.state().course,'random-test');
const volatile=fixture({},true);volatile.startWorldTour();volatile.finish();
assert.match(volatile.state().rows[2][1],/仅本页/);volatile.home();volatile.startWorldTour();assert.equal(volatile.state().course,'altay-snowforest');
console.log('通过：三站实际流程、保存与续赛、存储故障、坏档保护和返回原地图');
