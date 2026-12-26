// 续时入口、重开、结算和返回；只用隔离假数据，不访问玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('id="checkpointStart"'),'更多赛制应提供续时入口');
const api=vm.runInNewContext([
 `const startWorldTour=()=>{};let tour=null;const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{open:false,hidden:false,onclick:null,textContent:'',className:'',close(){this.open=false},showModal(){this.open=true},click(){this.onclick?.()},append(){}});return nodes.get(id)};
 let dailyRun=null,activeTrialRule=1,phase='home',trial=false,cup=null,returnGenerated=null,courseIndex=2,returnCourse=0,descentReturn=null,lastTime=0,acc=0,elimination=null,descentSession=null,pursuit=null,checkpointRun=null,chapterRun=null,reduced={matches:true},course={id:'ice',name:'极光冰原'},hero={d:4629,finish:58},rank=2,drive={},L=4629;
 const forestCourse={id:'mist-descent',name:'雾岭下行',open:true},originalCourse={id:'ice',name:'极光冰原'};let written=0,lastMode='';
 const readRecord=()=>{},release=()=>{},resetRace=(timed,rule,mode='race')=>{lastMode=mode;trial=timed;descentSession=mode==='descent'?{}:null;pursuit=mode==='pursuit'?{}:null;checkpointRun=mode==='checkpoint'?{result:{reason:'timeout',time:9,distance:400,nextTarget:507},next:0,remaining:0,points:[507,1014,1521]}:null;elimination=mode==='elimination'?{}:null},controls=()=>{},announce=()=>{},loadCourse=(i,g)=>{courseIndex=i;course=g||(i===0?{id:'port',name:'夜港高架'}:originalCourse)},performance={now:()=>0},synth={cue(){},update(){}},fmt=String,showStats=()=>{},rewardRace=()=>{written++},raceResult=()=>{written++},timeTrialResult=()=>{written++},scoreRound=()=>{written++};`,
 part('function trialRuleFor(', 'function trialKey('),part('function start(timed=', '// 锦标赛只保存'),part('function eliminationResult(', 'function rewardLine('),part('function finish(){','function showPodium()'),part("$('start').onclick=", "$('resume').onclick="),
 `({click:id=>$(id).click(),finish,home,setPhase:v=>{phase=v},state:()=>({phase,course:course.id,lastMode,written,caption:$('caption').textContent,result:$('result').textContent})})`
].join('\n'));
api.click('checkpointStart');assert.equal(api.state().course,'port');assert.equal(api.state().lastMode,'checkpoint');
api.setPhase('paused');api.click('again');assert.equal(api.state().lastMode,'checkpoint','重开保留续时模式');
api.finish();assert.equal(api.state().written,0,'续时不写旧成绩或生涯奖励');assert.equal(api.state().phase,'finish');assert(api.state().result.includes('时间耗尽'),'失败结果明确');api.finish();assert.equal(api.state().written,0);api.home();assert.equal(api.state().course,'ice','返回恢复赛前地图');
console.log('通过：续时入口、重开、独立结算与返回恢复');
