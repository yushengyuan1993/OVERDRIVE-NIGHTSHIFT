// 运行真实计时结算函数，使用隔离合成存储，核对新旧纪录与每日回调。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 `const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2;let activeTrialRule=1,dailyRun=null,trialBest=null,trace=[],hero={finish:0};
 let course={id:'port',name:'夜港',code:null},weather={mode:'clear'},drift={total:0},rows=null,callback=null;
 const store={},nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',className:'',hidden:false});return nodes.get(id)};
 const trialClimate=()=>dailyRun?.climate||'clear',suffix=id=>id==='clear'?'':'-weather-'+id;
 const weatherName=x=>x,showTrialTime=()=>{},abs=Math.abs,fmt=x=>String(x),showStats=x=>{rows=x};
 const saveBest=(key,value)=>{store[key]=JSON.stringify(value)};`,
 part('function trialKey(', 'const records='),part('function timeTrialResult(){','function raceResult()'),
 `({store,nodes,run:(rule,best,time,daily=false)=>{activeTrialRule=rule;trialBest=best;hero.finish=time;trace=[[0,0,0,0],[Math.round(time*500),0,0,0],[Math.round(time*1000),0,0,0]];course.code=daily?'R1-0000001':null;dailyRun=daily?{climate:'clear',mapCode:course.code,callback:x=>{callback=x}}:null;callback=null;timeTrialResult();return {rows,caption:$('caption').textContent,callback}}})`
].join('\n'));
const old={time:3,samples:[[0,0,0,0],[1500,0,0,0],[3000,0,0,0]]},fresh={time:4,samples:[[0,0,0,0],[2000,0,0,0],[4000,0,0,0]]};
api.store['nightshift-trial-v1-port']=JSON.stringify(old);api.store['nightshift-trial-v2-port']=JSON.stringify(fresh);
const v2=api.run(2,fresh,2);assert.equal(JSON.parse(api.store['nightshift-trial-v2-port']).time,2);assert.equal(api.store['nightshift-trial-v1-port'],JSON.stringify(old),'新纪录不覆盖旧影子');assert(v2.caption.includes('新规则'));assert.equal(v2.rows.length,6,'保留三段比较');assert.equal(v2.callback,null);
const legacy=api.run(1,old,2.5);assert.equal(JSON.parse(api.store['nightshift-trial-v1-port']).time,2.5);assert.equal(JSON.parse(api.store['nightshift-trial-v2-port']).time,2);assert(legacy.caption.includes('经典规则'));
const before=api.store['nightshift-trial-v2-port'];const daily=api.run(1,old,2.6,true);assert(daily.caption.includes('每日挑战'));assert.equal(daily.callback.timeMs,2600);assert.equal(api.store['nightshift-trial-v2-port'],before,'每日结果不得写入 v2');
console.log('通过：新旧成绩分别结算、显示、三段比较和每日回调隔离');
