// 使用隔离 DOM 夹具检查选图、单程入口、重开与返回，不连接云端。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([`const startWorldTour=()=>{};let tour=null;const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2,nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{open:false,hidden:false,value:'',onclick:null,onchange:null,textContent:'',className:'',parentElement:{setAttribute(){}},setAttribute(){},close(){this.open=false},showModal(){this.open=true},click(){this.onclick?.()},append(){}});return nodes.get(id)};
 let dailyRun=null,activeTrialRule=1,phase='home',trial=false,cup=null,returnGenerated=null,courseIndex=2,returnCourse=0,descentReturn=null,lastTime=0,acc=0,elimination=null,pursuit=null,checkpointRun=null,chapterRun=null,descentSession=null,course={id:'random-test',code:'R2-TEST'},L=4700;
 const forestCourse={id:'mist-descent',name:'雾岭下行',open:true},shanghai={id:'shanghai-dawn',name:'上海 · 浦江破晓',open:true},altay={id:'altay-snowforest',name:'阿勒泰 · 雪林穿越',open:true},original=course;
 let lastMode='';const getCourseById=id=>id===shanghai.id?shanghai:id===forestCourse.id?forestCourse:id===altay.id?altay:null;
 const makeOpenTrack=()=>[{},{}],mapRoute=()=>[[0,0],[1,1]],drawRoute=()=>{};
 const trialRuleFor=(run,preferred=1)=>preferred,readRecord=()=>{},release=()=>{},resetRace=(timed,rule,mode='race')=>{lastMode=mode;trial=timed},controls=()=>{},announce=()=>{},loadCourse=(i,g)=>{courseIndex=i;course=g||{id:'fixed'}},performance={now:()=>0},synth={cue(){},update(){}};`,
 part('function start(timed=', '// 锦标赛只保存'),part("$('start').onclick=", "$('resume').onclick="),
 `({select:id=>{$('descentSelect').value=id;$('descentSelect').onchange()},click:id=>$(id).click(),home,setPhase:v=>{phase=v},state:()=>({course:course.id,mode:lastMode,choice:descentChoice.id,button:$('descentStart').textContent,description:$('descentDescription').textContent})})`
].join('\n'));
api.click('moreModes');api.select('shanghai-dawn');
assert.match(api.state().button,/上海/);assert.match(api.state().description,/隧道/);
api.select('mist-descent');assert.match(api.state().button,/雾岭/);
api.select('shanghai-dawn');api.click('descentStart');assert.equal(api.state().course,'shanghai-dawn');assert.equal(api.state().mode,'descent');
api.setPhase('paused');api.click('again');assert.equal(api.state().course,'shanghai-dawn');assert.equal(api.state().mode,'descent');
api.home();assert.equal(api.state().course,'random-test','退出时恢复原随机地图');
api.select('altay-snowforest');assert.match(api.state().button,/阿勒泰/);assert.match(api.state().description,/冰面/);
api.click('descentStart');assert.equal(api.state().course,'altay-snowforest');assert.equal(api.state().mode,'descent');
api.setPhase('paused');api.click('again');assert.equal(api.state().course,'altay-snowforest');
api.home();assert.equal(api.state().course,'random-test','阿勒泰退出后恢复原随机地图');
api.select('mist-descent');api.click('descentStart');assert.equal(api.state().course,'mist-descent');
console.log('通过：三条单程路线切换、预览文案、重开、返回随机图及再次进入雾岭');
