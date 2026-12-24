// A5：使用合成数据验证真实记录函数，不连接云端，不读写玩家数据。
const fs=require('fs'),vm=require('vm'),assert=require('assert').strict;
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const runtime=vm.runInNewContext([
 `const store={};const localStorage=store;
 Object.defineProperties(store,{getItem:{value:k=>Object.hasOwn(store,k)?store[k]:null},setItem:{value:(k,v)=>{store[k]=String(v)}},removeItem:{value:k=>{delete store[k]}}});
 let course={id:'port',level:'入门',laps:6},dailyRun=null,difficulty=1,sprint=true,L=6,trialBest=null,pb=0,lapRecord=0;
 const raceClimate=()=> 'clear',trialClimate=()=>dailyRun?.climate||'clear',raceLaps=()=>6;
 const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2;let activeTrialRule=1;
 const sampleStep=3,selections=new Map(),abs=Math.abs,showForecast=()=>{},showTrialTime=()=>{},$=()=>({textContent:''});`,
 part('function parseRouteCode(', 'function r2Candidate('),part('const suffix=id=>','function showRouteLabel()'),part('function validTrial(','function sampleGhost()'),part('function readRecord(','function showTrialTime()'),
 `({store,trialKey,readRecord,rememberRoute,readBest,saveBest,trialRuleFor:typeof trialRuleFor==='function'?trialRuleFor:null,
 getBest:()=>trialBest,setDaily:v=>{dailyRun=v},setCourse:v=>{course={...course,id:v}},
 setRecent:items=>{recent=items},setStars:items=>{stars.splice(0,stars.length,...items)},
 state:()=>({recent:[...recent],stars:[...stars],pb})})`
].join('\n'));
assert.equal(typeof runtime.trialRuleFor,'function','须显式区分每日和普通计时规则');
const old={time:3,samples:[[0,0,0,0],[1500,0,0,0],[3000,0,0,0]]};
const newer={time:2.4,samples:[[0,0,0,0],[1200,0,0,0],[2400,0,0,0]]};
assert.equal(runtime.trialKey(1,'clear'),'nightshift-trial-v1-port');
assert.equal(runtime.trialKey(2,'rain'),'nightshift-trial-v2-port-weather-rain');
assert.throws(()=>runtime.trialKey(3),'未知版本不得回退为现有纪录');
assert.throws(()=>runtime.readRecord(),'必须显式指定纪录规则');
runtime.store['nightshift-trial-v1-port']=JSON.stringify(old);
runtime.store['nightshift-trial-v2-port']=JSON.stringify(newer);
runtime.readRecord(1);assert.equal(runtime.getBest().time,3,'旧规则读取旧影子');
runtime.readRecord(2);assert.equal(runtime.getBest().time,2.4,'新规则独立读取新影子');
runtime.setDaily({climate:'clear'});assert.equal(runtime.trialRuleFor({climate:'clear'}),1,'每日赛固定旧规则');runtime.readRecord(runtime.trialRuleFor({climate:'clear'}));assert.equal(runtime.getBest().time,3);
runtime.setDaily({climate:'rain'});assert.equal(runtime.trialKey(1),'nightshift-trial-v1-port-weather-rain','每日天气隔离');
runtime.readRecord(1);assert.equal(runtime.getBest(),null,'另一天气不存在时不能读取晴天影子');
runtime.setDaily(null);assert.equal(runtime.trialRuleFor(null),2,'普通计时默认使用 v2');assert.equal(runtime.trialRuleFor(null,1),1,'经典规则入口继续使用 v1');assert.throws(()=>runtime.trialRuleFor(null,3),'未知版本不能用于普通计时');
runtime.setCourse('random-R1-0000001');assert.equal(runtime.trialKey(2,'clear'),'nightshift-trial-v2-random-R1-0000001');
const stale='R1-0000001',other='R1-0000002';
runtime.store['nightshift-trial-v1-random-'+stale]=JSON.stringify(old);
runtime.store['nightshift-trial-v2-random-'+stale+'-weather-rain']=JSON.stringify(newer);
runtime.store['nightshift-trial-v2-random-'+other]=JSON.stringify(newer);
runtime.store['nightshift-trial-v2-random-'+stale+'X']=JSON.stringify(newer);
runtime.setRecent([other,'R1-0000003','R1-0000004','R1-0000005','R1-0000006','R1-0000007','R1-0000008','R1-0000009',stale]);
runtime.rememberRoute();assert.equal(runtime.store['nightshift-trial-v1-random-'+stale],undefined);assert.equal(runtime.store['nightshift-trial-v2-random-'+stale+'-weather-rain'],undefined);
assert(runtime.store['nightshift-trial-v2-random-'+other]&&runtime.store['nightshift-trial-v2-random-'+stale+'X'],'不能删除其他地图或非目标键');
runtime.store['nightshift-trial-v1-random-'+stale]=JSON.stringify(old);runtime.store['nightshift-trial-v2-random-'+stale]=JSON.stringify(newer);
runtime.setStars([stale]);runtime.setRecent([other,'R1-0000003','R1-0000004','R1-0000005','R1-0000006','R1-0000007','R1-0000008','R1-0000009',stale]);runtime.rememberRoute();
assert(runtime.store['nightshift-trial-v1-random-'+stale]&&runtime.store['nightshift-trial-v2-random-'+stale],'收藏地图的新旧成绩必须保留');
console.log('通过：显式规则、旧影子、天气、新旧键隔离、每日固定 v1 和随机地图清理');
