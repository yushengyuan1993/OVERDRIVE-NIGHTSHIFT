// A4：在隔离 VM 中运行实际方向键事件和固定步物理，不连接浏览器或玩家数据。
const assert=require('assert').strict;
const fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const run=vm.runInNewContext([
 part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 `const buttons=new Map();
 const $=id=>{if(!buttons.has(id))buttons.set(id,{handlers:{},classList:{add(){},remove(){},toggle(){}},setPointerCapture(){},addEventListener(type,fn){this.handlers[type]=fn},querySelectorAll(){return []}});return buttons.get(id)};
 const downCodes=new Set();let swipe=null;
 const gamePoint=(x,y)=>({x,y}),gameBox=()=>({left:0,width:200});`,
 part('function steerTap(','function controls('),part('function hold(id,action){',"window.addEventListener('blur'"),
 `function input(button,type,id,x){$(button).handlers[type]({button:0,pointerId:id,clientX:x,clientY:0,preventDefault(){}})}
 function setup(mode){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=mode==='cup'?{level:1}:null;dailyRun=mode==='daily'?{climate:'clear'}:null;keys.clear();held.clear();resetRace(mode==='trial'||mode==='daily');phase='race';cars.length=1;hero.v=78;}
 function step(n){for(let i=0;i<n;i++)human(hero,1/120)}
 ({input,setup,step,state:()=>({held:[...held.entries()],steer:hero.steer,tapLeft,x:hero.x,exitRelease:drive.exitRelease}),release,pressKey:k=>keys.add(k),prepareExit:()=>{hero.d=462;hero.v=78;drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=40}})`
].join('\n'));
function action(id){return run.state().held.find(x=>x[0]===id)?.[1]}
run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(7);
assert.equal(action(1),'right','停留不足约 60ms 保持原方向');
run.step(1);
assert.equal(action(1),'neutral','中线短暂停留后停舵并保留触点');
assert.equal(run.state().tapLeft,0,'中性不能被点按补偿重新转向');
const before=run.state().steer;run.step(1);assert(run.state().steer<before,'停舵后按物理惯性回正');
run.input('right','pointermove',1,106);assert.equal(action(1),'neutral','退出阈值避免中线抖动');
run.input('right','pointermove',1,89);assert.equal(action(1),'left','离开中线后同一触点恢复转向');
run.input('right','pointerup',1,89);assert.equal(action(1),undefined,'抬起后清理触点');
run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.input('right','pointermove',1,80);assert.equal(action(1),'left','快速跨越中线立即反打');
run.input('nitro','pointerdown',2,0);run.input('right','pointermove',1,100);run.step(8);assert.equal(action(2),'nitro','另一只手的氮气不受影响');
run.input('right','pointercancel',1,100);assert.equal(action(1),undefined);assert.equal(action(2),'nitro');
run.release();assert.equal(run.state().held.length,0,'暂停等统一释放全部触点');
for(const mode of ['trial','daily','cup']){run.setup(mode);run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(12);assert.equal(action(1),'right',mode+' 保持既有中线规则');run.release()}
run.setup('race');run.input('left','pointerdown',3,40);run.input('left','pointermove',3,100);run.step(8);assert.equal(action(3),'neutral','左侧起手同样停舵');
run.pressKey('left');const prior=run.state().steer;run.step(1);assert(run.state().steer<prior,'中性触点不能吞掉键盘输入');
run.input('left','lostpointercapture',3,100);assert.equal(action(3),undefined,'丢失捕获清理触点');run.release();
run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(6);run.input('right','pointermove',1,106);run.step(10);assert.equal(action(1),'right','离开进入区后重新计算停留时间');run.input('right','pointermove',1,100);run.step(8);assert.equal(action(1),'neutral');run.prepareExit();run.input('right','pointerup',1,100);assert.equal(run.state().exitRelease,null,'中性状态松手不伪造主动出弯');run.release();
run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(7);run.release();run.step(2);assert.equal(run.state().held.length,0,'统一释放后旧计时不应恢复触点');
console.log('通过：中线停舵、反打、键盘并用、独立触点、取消、释放和模式隔离');
