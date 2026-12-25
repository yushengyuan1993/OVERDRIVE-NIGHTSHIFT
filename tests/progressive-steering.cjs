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
 ({input,setup,step,state:()=>({held:[...held.entries()],steer:hero.steer,tapLeft,x:hero.x,exitRelease:drive.exitRelease,driftDir:drift.dir,brakeTicks:drift.brakeTicks,leftStrength:steeringStrength('left'),rightStrength:steeringStrength('right')}),release,pressKey:k=>keys.add(k),clearKeys:()=>keys.clear(),prepareExit:()=>{hero.d=462;hero.v=78;drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=40}})`
].join('\n'));
function measure(x,mode='race'){
 run.release();run.setup(mode);run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(8);run.input('right','pointermove',1,x);run.step(200);return run.state().steer;
}
const near=measure(125),middle=measure(150),far=measure(200);
assert(near>0&&near<middle&&middle<far&&far>.99,`滑出中线应渐进且能达到满舵：${near}, ${middle}, ${far}`);
assert(Math.abs(measure(75)+near)<1e-6,'左右镜像');
run.release();run.setup('race');run.input('right','pointerdown',1,110);run.step(100);assert(run.state().steer>.99,'起手静止按住为满舵');
run.release();run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(8);run.input('right','pointermove',1,125);run.pressKey('right');run.step(100);assert(run.state().steer>.99,'同向键盘保留满舵');
for(const mode of ['trial','daily','cup'])assert(measure(125,mode)>.99,mode+' 不使用渐进舵量');
run.release();run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(8);run.input('right','pointermove',1,125);
assert(Math.abs(run.state().rightStrength-.25)<1e-9,'中线滑出后的舵量按相对宽度变化');
assert.equal(run.state().tapLeft,0,'滑动恢复方向不制造满舵点按补偿');
run.input('nitro','pointerdown',2,0);run.input('right','pointermove',1,150);assert.equal(run.state().rightStrength,.5,'同向移动持续更新舵量');
run.input('right','pointermove',1,50);assert.equal(run.state().leftStrength,.5,'渐进状态跨区可立即反打');assert(run.state().held.some(x=>x[0]===2&&x[1]==='nitro'),'反打不吞另一触点');
run.input('right','pointerup',1,50);assert.equal(run.state().tapLeft,0,'渐进状态松手不残留点按补偿');run.release();
run.setup('race');run.input('right','pointerdown',1,160);run.input('right','pointermove',1,100);run.step(8);run.input('right','pointermove',1,150);run.prepareExit();
run.input('brake','pointerdown',2,0);run.step(3);assert.equal(run.state().driftDir,1,'渐进同向输入可保持轻刹漂移资格');assert.equal(run.state().brakeTicks,3);
run.input('brake','pointerup',2,0);run.step(1);assert.equal(run.state().driftDir,1,'松开轻刹后继续漂移');
run.input('right','pointerup',1,150);assert(run.state().exitRelease,'渐进转向正常主动松手仍可进入完美出弯候选');run.release();
console.log('通过：渐进舵量、镜像、满舵、键盘、多指、轻刹、主动出弯与模式隔离');
