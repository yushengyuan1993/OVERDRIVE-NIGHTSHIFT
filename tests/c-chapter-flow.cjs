// 使用合成 UI 与本地存储检查真实章节入口、结算、重试和退出；不接触玩家数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 `const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,nodes=new Map(),data=new Map(),localStorage={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,v)};
 const $=id=>{if(!nodes.has(id))nodes.set(id,{open:true,hidden:false,textContent:'',className:'',close(){this.open=false},showModal(){this.open=true},click(){this.onclick?.()},append(){}});return nodes.get(id)};
 const courses=[{id:'port',name:'夜港高架'},{id:'bay',name:'落日海湾'},{id:'ice',name:'极光冰原'}],selections=new Map([['ice','snow'],['bay','storm']]);
 let phase='home',courseIndex=2,course=courses[2],difficulty=2,chapterRun=null,descentReturn=null,dailyRun=null,activeTrialRule=1,trial=false,cup=null,returnCourse=0,returnGenerated=null,lastTime=0,acc=0,elimination=null,pursuit=null,checkpointRun=null,hero={finish:25},rank=1,drive={best:2,perfect:1,impacts:0},reduced={matches:true},legacyWrites=0,shown=[];
 const readRecord=()=>{},release=()=>{},resetRace=(timed,rule,mode='race')=>{trial=timed;elimination=mode==='elimination'?{result:{won:true,reason:'win',time:80}}:null;pursuit=mode==='pursuit'?{result:{won:true,reason:'won',time:25}}:null;checkpointRun=mode==='checkpoint'?{result:{won:true,reason:'finished',time:25},remaining:3}:null;if(chapterRun)chapterRun.linkDone=false},controls=()=>{},announce=()=>{},loadCourse=i=>{courseIndex=i;course=courses[i]},updateLevel=()=>{},performance={now:()=>0},synth={cue(){},update(){}},fmt=String,showStats=rows=>{shown=rows},rewardRace=()=>{legacyWrites++},raceResult=()=>{legacyWrites++},timeTrialResult=()=>{legacyWrites++},scoreRound=()=>{legacyWrites++},showCareer=()=>{};`,
 part('function newChapterProgress()', '// C CHAPTER RULES END'),
 part('function trialRuleFor(', 'function trialKey('),part('function startChapter(', '// 锦标赛只保存'),
 part('function chapterResult()', 'function showPodium()'),
 `({startChapter,finish,home,progress:()=>loadChapterProgress().progress,state:()=>({phase,course:course.id,difficulty,chapterRun,weather:selections.get('bay'),legacyWrites,shown,result:$('result').textContent}),phase:v=>{phase=v},finishTime:v=>{hero.finish=v},drive:v=>{drive=v},again:()=>start(false,null,1,'race')})`
].join('\n'));
api.startChapter('port-link');assert.equal(api.state().phase,'home','未解锁不能开始');
api.startChapter('port-podium');assert.equal(api.state().phase,'count');assert.equal(api.state().course,'port');assert.equal(api.state().difficulty,1);
api.phase('race');api.finish();assert.equal(api.progress().stages['port-podium'].stars,3);assert.equal(api.progress().awarded.length,1);assert.equal(api.state().legacyWrites,0);
api.phase('race');api.drive({best:0,perfect:0,impacts:1});api.finishTime(30);api.finish();assert.equal(api.progress().stages['port-podium'].stars,3);assert.equal(api.progress().awarded.length,1);
api.home();assert.equal(api.state().course,'ice');assert.equal(api.state().difficulty,2);assert.equal(api.state().weather,'storm');assert.equal(api.state().chapterRun,null);
api.startChapter('bay-time');api.phase('race');api.drive({best:1,perfect:0,impacts:0});api.finish();assert.equal(api.progress().stages['bay-time'].stars,3);api.home();
api.startChapter('bay-clean');assert.equal(api.state().weather,'rain');api.phase('race');api.finish();api.home();assert.equal(api.state().weather,'storm');
api.startChapter('bay-pursuit');api.phase('race');api.finish();assert.equal(api.progress().stages['bay-pursuit'].stars,3);assert.equal(api.state().legacyWrites,0);api.home();
console.log('通过：章节解锁、结算、重复奖励、旧数据隔离和退出恢复设置');
