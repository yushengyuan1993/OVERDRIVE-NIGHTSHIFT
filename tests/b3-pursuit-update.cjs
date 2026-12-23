// 驾驶主循环必须在对手先冲线时结束，不伪造玩家完成。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const i=html.indexOf('function update(dt){',html.indexOf('function start(timed=')),j=html.indexOf('// 连续低帧',i);assert(i>=0&&j>i);
const run=vm.runInNewContext([`let phase='race',acc=0,hero={finish:0,v:0},elimination=null,checkpointRun=null,pursuit={result:null},steeringLightsDirty=false,events=[],msg='',held=new Map(),drive={left:0},drift={angle:0},steps=0,finishes=0;const abs=Math.abs,synth={cue(){},update(){}},announce=()=>{},simulate=()=>{steps++;pursuit.result={reason:'lost'}},finish=()=>{finishes++;phase='finish'};`,html.slice(i,j),`(()=>{update(.05);return {steps,finishes,heroFinish:hero.finish}})()`].join('\n'));
assert.equal(run.steps,1,'对手到达终点后立即停止物理步');assert.equal(run.finishes,1,'只结算一次');assert.equal(run.heroFinish,0,'失败不伪装成玩家冲线');console.log('通过：追击结束立即停止更新并结算');
