// B1 入口和结果：加载真实控制函数，使用合成节点与数据，不访问玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('id="eliminationStart"'),'赛制选择二级面板应提供淘汰赛');
const api=vm.runInNewContext([
 `const startWorldTour=()=>{};let tour=null;const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{open:false,hidden:false,onclick:null,textContent:'',className:'',close(){this.open=false},showModal(){this.open=true},click(){this.onclick?.()},append(){}});return nodes.get(id)};
 let dailyRun=null,activeTrialRule=1,phase='home',trial=false,cup=null,returnGenerated=null,courseIndex=2,returnCourse=0,lastTime=0,acc=0,elimination=null,pursuit=null,checkpointRun=null,chapterRun=null,descentReturn=null,course={id:'ice',name:'夜港'},hero={d:12},rank=6,drive={},L=2000;
 let written=0;const readRecord=()=>{},release=()=>{},resetRace=(timed,rule,mode)=>{trial=timed;elimination=mode==='elimination'?{result:{reason:'eliminated',position:6,time:2,distance:40},active:new Set([1,2,3,4,5]),round:2}:null},controls=()=>{},announce=()=>{},loadCourse=i=>{courseIndex=i;course.id='port'},performance={now:()=>0},synth={cue(){},update(){}},fmt=String,showStats=()=>{},rewardRace=()=>{written++},raceResult=()=>{written++},timeTrialResult=()=>{written++},scoreRound=()=>{written++};`,
 part('function trialRuleFor(', 'function trialKey('),part('function start(timed=', '// 锦标赛只保存'),part('function eliminationResult(', 'function rewardLine('),part('function finish(){','function showPodium()'),part("$('start').onclick=", "$('resume').onclick="),
 `({click:id=>$(id).click(),finish,home,setPhase:v=>{phase=v},state:()=>({phase,trial,elimination,course:course.id,written,caption:$('caption').textContent,result:$('result').textContent})})`
].join('\n'));
api.click('eliminationStart');assert.equal(api.state().course,'port','原型固定夜港');assert(api.state().elimination,'进入淘汰赛');
api.setPhase('paused');api.click('again');assert(api.state().elimination,'重开保留淘汰赛');
api.finish();assert.equal(api.state().phase,'finish');assert.equal(api.state().written,0,'淘汰赛不写普通纪录、杯赛、计时或奖励');assert(api.state().result.includes('第 6 名'),'出局显示名次');
api.finish();assert.equal(api.state().written,0,'结束只执行一次');api.home();assert.equal(api.state().elimination,null,'返回清理局内模式');
console.log('通过：赛制入口、重开、独立结算、返回和历史数据隔离');
