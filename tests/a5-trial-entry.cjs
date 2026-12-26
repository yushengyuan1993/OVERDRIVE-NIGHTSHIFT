// A5：以合成状态执行真实计时入口、重开及返回逻辑，不访问浏览器或玩家数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 `const startWorldTour=()=>{};let tour=null;const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{open:false,hidden:false,onclick:null,close(){this.open=false},click(){this.onclick?.()}});return nodes.get(id)};
 let dailyRun=null,activeTrialRule=1,phase='home',trial=false,cup=null,elimination=null,pursuit=null,checkpointRun=null,chapterRun=null,descentReturn=null,course={},returnGenerated=null,courseIndex=0,returnCourse=0,lastTime=0,acc=0,lastRead=null;
 const readRecord=v=>{lastRead=v},release=()=>{},resetRace=(timed,rule)=>{trial=timed;activeTrialRule=timed?(dailyRun?1:rule):1},controls=()=>{},announce=()=>{},loadCourse=()=>{},performance={now:()=>0},synth={cue(){},update(){}};`,
 part('function trialRuleFor(', 'function trialKey('),part('function start(timed=', '// 锦标赛只保存'),part("$('start').onclick=", "$('resume').onclick="),
 `({nodes,start,home,click:id=>$(id).click(),setPhase:v=>{phase=v},state:()=>({daily:dailyRun,rule:activeTrialRule,phase,trial,lastRead})})`
].join('\n'));
api.click('trial');assert.equal(api.state().rule,2,'单圈计时默认使用新规则');assert.equal(api.state().lastRead,2,'新规则加载 v2 成绩');
api.setPhase('paused');api.click('again');assert.equal(api.state().rule,2,'新规则重开保持版本');
api.home();assert.equal(api.state().lastRead,2,'返回首页重新展示新规则成绩');
assert(api.nodes.has('legacyTrial'),'更多菜单应提供旧规则入口');api.click('legacyTrial');assert.equal(api.state().rule,1,'旧规则入口使用 v1');assert.equal(api.state().lastRead,1,'旧规则读取旧影子');
api.setPhase('paused');api.click('again');assert.equal(api.state().rule,1,'旧规则重开保持版本');
api.home();assert.equal(api.state().lastRead,2,'旧规则退出后首页恢复新规则预览');
api.start(true,{climate:'clear'},2);assert.equal(api.state().rule,1,'每日挑战忽略 v2 选择');assert.equal(api.state().lastRead,1,'每日只读取 v1 影子');
api.setPhase('paused');api.click('again');assert.equal(api.state().rule,1,'每日重开继续 v1');api.home();assert.equal(api.state().lastRead,2,'每日退出恢复新规则预览');
console.log('通过：新旧入口、成绩读取、重开、返回与每日版本隔离');
