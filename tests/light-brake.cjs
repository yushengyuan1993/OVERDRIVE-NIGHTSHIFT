// A2 轻刹测试：仅在 VM 中调用游戏真实物理，不访问网络或玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function run(opts={}){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
 cup=opts.cup?{level:1,rounds:[],size:3}:null;dailyRun=opts.daily?{climate:'clear'}:null;
 keys.clear();held.clear();resetRace(!!opts.timed);phase='race';cars.length=1;
 elapsed=1;hero.d=206;hero.v=78;hero.x=3;hero.dx=-5;hero.power=1;hero.steer=1;
 drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=60;drift.total=60;drift.insideTime=.3;drift.apex=.3;
 drive.energy=1;drive.tap=true;keys.add('right');keys.add('brake');
 const before={v:hero.v,time:drift.time,distance:drift.distance,total:drift.total,inside:drift.insideTime,apex:drift.apex};
 function step(){human(hero,1/120)}
 for(let i=0;i<opts.steps;i++)step();
 const heldState={v:hero.v,dir:drift.dir,time:drift.time,distance:drift.distance,total:drift.total,inside:drift.insideTime,apex:drift.apex,power:hero.power,tap:drive.tap,uses:drive.uses,boost:hero.boost};
 keys.delete('brake');
 if(opts.reverse){keys.delete('right');keys.add('left')}
 if(opts.cool)hero.cool=.5;
 if(opts.slow)hero.v=20;
 step();
 const released={dir:drift.dir,time:drift.time,distance:drift.distance,chain:drive.chain,uses:drive.uses,power:hero.power};
 if(opts.again){keys.add('brake');step()}
 return {before,held:heldState,released,afterAgain:drift.dir};
}
const runCase=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+run.toString()+')'].join('\n'));
for(const n of [1,14]){
 const r=runCase({steps:n});
 assert.equal(r.held.dir,1,n+' 步轻刹期间保留漂移');
 assert.equal(r.held.time,r.before.time,n+' 步冻结漂移蓄力');
 assert.equal(r.held.distance,r.before.distance,n+' 步冻结漂移距离');
 assert.equal(r.held.total,r.before.total,n+' 步冻结累计漂移距离');
 assert.equal(r.held.inside,r.before.inside,n+' 步冻结内线计时');
 assert.equal(r.held.apex,r.before.apex,n+' 步冻结最佳内线计时');
 assert(r.held.v<r.before.v,'立即减速');
 assert.equal(r.held.power,0,'刹车取消已有冲刺');
 assert.equal(r.held.uses,0,'刹车期间不能点火超频');
 assert.equal(r.released.dir,1,n+' 步松刹应续漂');
}
for(const n of [15,60]){
 const r=runCase({steps:n});
 assert.equal(r.held.dir,0,n+' 步长刹必须中断原漂移');
 assert(r.released.dir===0||r.released.time<=1/120+1e-7,n+' 步松刹后若重新入漂必须从零开始');
}
for(const flag of ['reverse','cool','slow'])assert.equal(runCase({steps:1,[flag]:true}).released.dir,0,flag+' 不可续漂');
assert.equal(runCase({steps:1,again:true}).afterAgain,0,'同一漂移不能靠连续轻刹无限保留');
for(const mode of [{timed:true},{timed:true,daily:true},{cup:true}])assert.equal(runCase({steps:1,...mode}).held.dir,0,'计时、每日和锦标赛保持原刹车规则');
console.log('A2 轻刹窗口、冻结、优先级、异常与模式隔离通过');
function iceRun(brakeSteps){
 setTrack(2);selections.set(course.id,'clear');selected=0;difficulty=1;
 keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
 hero.d=696;hero.v=78;hero.x=0;hero.dx=-8;hero.steer=1;
 drift.dir=1;drift.bend=554;drift.time=.8;drift.distance=60;drift.total=60;drift.apex=0;drift.insideTime=0;
 keys.add('right');let ticks=0;
 while(hero.d+4<780&&ticks<600){
   if(ticks<brakeSteps)keys.add('brake');else keys.delete('brake');
   simulate(1/120);ticks++;
 }
 return {d:hero.d,x:hero.x,v:hero.v,impacts:drive.impacts,ticks,dir:drift.dir};
}
const ice=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+iceRun.toString()+')'].join('\n'));
const iceNo=ice(0),iceShort=ice(14),iceLong=ice(60);
console.log('冰原同位置对比',JSON.stringify({none:iceNo,short:iceShort,long:iceLong}));
assert.equal(iceNo.impacts+iceShort.impacts+iceLong.impacts,0,'冰原对照不得碰撞干扰');
assert(iceShort.x>iceNo.x,'轻刹应减少向弯外的位移');
assert(iceShort.v<iceNo.v,'轻刹不得凭空加速');
assert(iceLong.v<iceShort.v,'长刹应有更强减速');
function inputPriority(){
 setTrack(0);selections.set(course.id,'clear');keys.clear();held.clear();resetRace(false);phase='race';elapsed=1;
 drive.energy=1;drive.tap=true;drive.left=2;hero.power=1;
 brakePress();keys.add('brake');nitroPress();
 const during={tap:drive.tap,power:hero.power,left:drive.left};
 keys.delete('brake');human(hero,1/120);
 return {during,after:{uses:drive.uses,left:drive.left,power:hero.power}};
}
const priority=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+inputPriority.toString()+')'].join('\n'))();
assert.equal(JSON.stringify(priority.during),JSON.stringify({tap:false,power:0,left:0}),'刹车按下即时取消冲刺、超频与缓存点火');
assert.equal(JSON.stringify(priority.after),JSON.stringify({uses:0,left:0,power:0}),'松刹不能重放氮气点按');
console.log('通过：物理步之间点按刹车和氮气不会重放点火');
function collisionBrake(rival){
 setTrack(0);selections.set(course.id,'clear');keys.clear();held.clear();resetRace(false);phase='race';elapsed=1;
 cars.length=rival?2:1;hero.d=206;hero.v=78;hero.x=rival?0:8.5;hero.steer=1;
 drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=60;drift.apex=0;
 if(rival){cars[1].d=hero.d;cars[1].x=0;cars[1].v=78}
 keys.add('right');keys.add('brake');simulate(1/120);
 return {dir:drift.dir,ticks:drift.brakeTicks,impacts:drive.impacts,chain:drive.chain};
}
const collide=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+collisionBrake.toString()+')'].join('\n'));
for(const rival of [false,true]){const r=collide(rival);assert.equal(r.impacts,1,'必须真实发生碰撞');assert.equal(r.dir,0,'碰撞立即中断漂移');assert.equal(r.ticks,0,'碰撞清除轻刹资格');assert.equal(r.chain,0,'碰撞不产生奖励')}
console.log('通过：轻刹期间撞墙与撞车中断');
function cancelBrake(){
 setTrack(0);selections.set(course.id,'clear');keys.clear();held.clear();resetRace(false);phase='race';elapsed=1;cars.length=1;
 hero.d=206;hero.v=78;drift.dir=1;drift.bend=165;drift.time=.8;keys.add('right');keys.add('brake');human(hero,1/120);
 const before={dir:drift.dir,ticks:drift.brakeTicks};release();
 return {before,after:{dir:drift.dir,ticks:drift.brakeTicks,held:held.size,keys:keys.size}};
}
const cancel=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 'const $=()=>({querySelectorAll:()=>[]});const downCodes=new Set();let swipe=null;',part('function steerTap(','function controls('),'('+cancelBrake.toString()+')'].join('\n'))();
assert.equal(cancel.before.dir,1);assert.equal(cancel.before.ticks,1);
assert.equal(JSON.stringify(cancel.after),JSON.stringify({dir:0,ticks:0,held:0,keys:0}),'暂停/失焦释放输入不能保留轻刹资格');
console.log('通过：系统释放输入中断轻刹资格');
// 对计时、每日与锦标赛，含刹车输入时与发布前 A1 版本逐字段比较。
function protectedMode(mode){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
 cup=mode==='cup'?{level:1,rounds:[],size:3}:null;dailyRun=mode==='daily'?{climate:'clear'}:null;
 keys.clear();held.clear();resetRace(mode!=='cup');phase='race';cars.length=1;
 let last=0;
 while(!hero.finish&&elapsed<200){
   const pos=mod(hero.d+4,L),dir=pos<172?0:pos<466?1:pos<700?-1:0;
   if(dir!==last){keys.delete('left');keys.delete('right');if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
   if(pos>=250&&pos<260)keys.add('brake');else keys.delete('brake');
   simulate(1/120);
 }
 return JSON.stringify({finish:hero.finish,trace,charge,energy:drive.energy,best:drive.best,impacts:drive.impacts,lapTimes});
}
const original=require('child_process').execFileSync('git',['cat-file','blob','60f03a50bddee416211d4f7362f3b4ba0cbd9ecc'],{encoding:'utf8'});
function engine(source,fn){
 const section=(a,b)=>{if(a==='const courseCatalog='&&!source.includes(a))a='const courses=';const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j)};
 return vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function steerTap(','function release('),'('+fn.toString()+')'].join('\n'));
}
for(const mode of ['trial','daily','cup']){
 assert.equal(engine(html,protectedMode)(mode),engine(original,protectedMode)(mode),mode+' 有刹车固定输入应与 A1 基线一致');
 console.log('通过：'+mode+' 含刹车固定输入与 A1 发布基线一致');
}
function brakingPad(){
 setTrack(0);selections.set(course.id,'clear');keys.clear();held.clear();resetRace(false);phase='race';elapsed=1;cars.length=1;
 const [p,x]=pads[0];hero.d=p;hero.x=x;hero.v=78;keys.add('brake');simulate(1/120);
 return {power:hero.power,pad:events.includes('pad')};
}
const pad=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+brakingPad.toString()+')'].join('\n'))();
assert(pad.pad,'测试必须实际经过加速带');
assert.equal(pad.power,0,'踩刹车经过加速带时不能保留冲刺至松刹');
console.log('通过：刹车优先于同一步经过的加速带');
function brakeLink(){
 setTrack(0);selections.set(course.id,'clear');keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=1;
 hero.d=516;hero.v=78;hero.x=0;hero.steer=-1;drift.dir=-1;drift.bend=509;drift.time=.8;
 drive.chain=1;drive.best=1;drive.bend=165;drive.until=5;
 drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true};
 keys.add('left');keys.add('brake');simulate(1/120);
 return {link:drive.link,dir:drift.dir,chain:drive.chain,best:drive.best,ticks:drift.brakeTicks};
}
const link=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+brakeLink.toString()+')'].join('\n'))();
assert.equal(link.link,null,'刹车取消 A1 待衔接');assert.equal(link.dir,-1,'合法轻刹仍可保留 B 弯漂移');
assert.equal(link.chain,1);assert.equal(link.best,1);assert.equal(link.ticks,1);
console.log('通过：刹车取消 A1 衔接但不撤回已结算奖励');
