// 合成等距离采样，运行产品中的真实区间算法与计时结算，不访问玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('function trialLossWindow('),'必须提供等距离区间比较');
const api=vm.runInNewContext([
 `const sampleStep=3,TRIAL_RULE_V1=1;let activeTrialRule=1,dailyRun=null,trialBest=null,trace=[],hero={finish:0};
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',className:'',hidden:false,children:[],append(v){this.children.push(v)}});return nodes.get(id)};
 const document={createElement:()=>({textContent:'',className:''})},course={id:'port',name:'夜港'},weather={mode:'clear'},drift={total:0};let rows=null,saves=0;
 const weatherName=x=>x,showTrialTime=()=>{},abs=Math.abs,fmt=x=>String(x),showStats=x=>{rows=x;$('stats').children=[]},saveBest=()=>{saves++},trialKey=()=>'';`,
 part('function trialLossWindow(', '// E1 TRIAL RECAP END'),part('function timeTrialResult(){','function raceResult()'),
 `({trialLossWindow,run:(old,now,daily=false)=>{trialBest=old;trace=now;hero.finish=now[now.length-1][0]/1000;dailyRun=daily?{mapCode:'R1-TEST',callback:x=>{globalThis.sent=x}}:null;course.code=daily?'R1-TEST':null;globalThis.sent=null;timeTrialResult();return {rows,notes:$('stats').children.map(n=>n.textContent),result:$('result').textContent,sent:globalThis.sent,saves}}})`
].join('\n'));
const trace=(n,fn)=>Array.from({length:n},(_,i)=>[fn(i),0,0,0]);
const old=trace(101,i=>i*100),now=trace(101,i=>i*100+Math.min(Math.max(i-20,0),40)*10);
let r=api.trialLossWindow(now,old,3);assert.equal(r.start,60);assert.equal(r.end,180);assert.equal(r.lossMs,400,'应比较 120 m 区间用时而非终点累计差');
const tie=trace(101,i=>i*101);r=api.trialLossWindow(tie,old,3);assert.equal(r.start,0,'同等失时取最早区间');assert.equal(r.lossMs,40);
assert.equal(api.trialLossWindow(trace(101,i=>i*90),old,3),null,'每段都更快时不应报告失时');
assert.equal(api.trialLossWindow(old,old,3),null,'持平不应虚构失时');assert.equal(api.trialLossWindow(old,null,3),null);assert.equal(api.trialLossWindow(now,old.slice(1),3),null);assert.equal(api.trialLossWindow(trace(10,i=>i*100),trace(10,i=>i*100),3),null);
const broken=now.map(x=>x.slice());broken[50][0]=NaN;assert.equal(api.trialLossWindow(broken,old,3),null,'异常轨迹不能产生结论');
const baseline=JSON.stringify(old),current=JSON.stringify(now);let outcome=api.run({time:10,samples:old},now);assert.equal(outcome.rows.length,6,'原三段和统计保留');assert.equal(outcome.notes.length,1);assert(outcome.notes[0].includes('60')&&outcome.notes[0].includes('180')&&outcome.notes[0].includes('0.400'));assert(!/碰撞|刹车|原因/.test(outcome.notes[0]),'轨迹没有原因数据，不得猜测');assert.equal(JSON.stringify(old),baseline);assert.equal(JSON.stringify(now),current);
outcome=api.run(null,old);assert.equal(outcome.notes.length,0,'首圈没有可比较影子');assert(outcome.result.includes('首圈'));
const faster=trace(101,i=>i*90);outcome=api.run({time:10,samples:old},faster);assert.equal(outcome.notes.length,0,'新纪录优先庆祝');assert(outcome.result.includes('新纪录'));
outcome=api.run({time:10,samples:old},now,true);assert.equal(outcome.notes.length,1);assert.equal(outcome.sent.timeMs,10400);assert.equal(outcome.sent.mapCode,'R1-TEST');
console.log('通过：120 米失时区间、异常数据、首圈/新纪录、旧三段与每日回调');
