// A1：加载游戏真实物理，在隔离 VM 中验证固定步长的 S 弯操作。
const assert = require('assert').strict;
const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync(require('path').join(__dirname, '../overdrive.html'), 'utf8');
function part(a,b) {
  const i=html.indexOf(a), j=html.indexOf(b,i+1);
  assert(i>=0 && j>i, '核对代码锚点 '+a);
  return html.slice(i,j);
}
function scenario(switchAt) {
  setTrack(0); selections.set(course.id,'clear');
  selected=0; difficulty=1; keys.clear(); held.clear(); resetRace(false); phase='race'; cars.length=1;
  let lastDir=0, boosts=0;
  while(hero.d<735 && elapsed<20) {
    const s=hero.d+4, dir=s<172?0:s<switchAt?1:s<700?-1:0;
    if(dir!==lastDir) {
      keys.clear();
      if(dir) { const key=dir>0?'right':'left'; keys.add(key); steerTap(key); }
      lastDir=dir;
    }
    events.length=0;simulate(1/120);
    boosts+=events.filter(e=>e==='boost').length;
  }
  return {best:drive.best,impacts:drive.impacts,boosts};
}
const run=vm.runInNewContext([
  part('const PI=','// AUDIO AND MESH'), part('const courseCatalog=','// ENGINE'),
  part('function steerTap(','function release('), '('+scenario.toString()+')'
].join('\n'));
for (const [position,expected] of [[466,2],[430,1],[490,2]]) {
  const result=run(position);
  assert.equal(result.impacts,0,position+' 米路线不应碰撞');
  assert.equal(result.best,expected,position+' 米最高连击');
  assert.equal(result.boosts,expected,position+' 米不得重复结算');
  console.log('通过：'+position+' 米，最高连击 '+result.best);
}

function stateCase(options) {
  setTrack(0); selections.set(course.id,'clear');
  selected=0; difficulty=1; cup=options.cup?{level:1}:null;
  dailyRun=options.daily?{climate:'clear'}:null;
  keys.clear(); held.clear(); resetRace(!!options.timed); phase='race'; cars.length=options.rival?2:1;
  hero.d=(options.pos??466)-4; hero.v=options.slow?10:78; hero.x=options.wall?8.5:0;
  if(options.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
  drift.dir=options.mirror?-1:1; drift.time=options.tier0?.2:.6; drift.bend=options.bend??165; drift.distance=48;
  drive.energy=.1;charge=.2;
  if(options.cool)hero.cool=.4;
  if(options.brake)keys.add('brake');
  if(options.rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78}
  if(options.bends)bends=options.bends;
  if(options.overlap){keys.add('left');keys.add('right')}else keys.add(options.mirror?'right':'left');
  simulate(1/120);
  return {chain:drive.chain,link:!!drive.link,impacts:drive.impacts,power:hero.power,energy:drive.energy,charge,boosts:events.filter(e=>e==='boost').length};
}
const state=vm.runInNewContext([
  part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
  part('function steerTap(','function release('),'('+stateCase.toString()+')'
].join('\n'));
for(const options of [{wall:true},{rival:true}]) {
  const result=state(options);
  assert.equal(result.impacts,1,'应发生碰撞');
  assert.equal(result.chain,0,'同一步碰撞不能结算连漂');
  assert.equal(result.link,false,'碰撞后清除待衔接');
  assert.equal(result.boosts,0,'同一步碰撞不能发放漂移冲刺');
}
console.log('通过：同一步碰撞不发漂移奖励');
for(const [options,expected,label] of [
  [{pos:456},true,'提前 18 米'], [{pos:455},false,'提前 19 米'],
  [{mirror:true,pos:456},true,'镜像提前 18 米'], [{mirror:true,pos:455},false,'镜像提前 19 米'],
  [{tier0:true},false,'未达一级'], [{brake:true},false,'刹车'],
  [{cool:true},false,'冷却'], [{slow:true},false,'掉速'], [{timed:true},false,'计时'],
  [{daily:true,timed:true},false,'每日'], [{cup:true},false,'锦标赛'],
  [{overlap:true},false,'左右同时按下'],
  [{bends:[{start:165,end:474,dir:1},{start:534,end:694,dir:-1}]},true,'间隔 60 米'],
  [{bends:[{start:165,end:474,dir:1},{start:535,end:694,dir:-1}]},false,'间隔 61 米'],
  [{mirror:true,bends:[{start:165,end:474,dir:-1},{start:534,end:694,dir:1}]},true,'镜像间隔 60 米'],
  [{mirror:true,bends:[{start:165,end:474,dir:-1},{start:535,end:694,dir:1}]},false,'镜像间隔 61 米'],
  [{bends:[{start:165,end:474,dir:1},{start:509,end:694,dir:1}]},false,'同向弯'],
  [{mirror:true,bends:[{start:165,end:474,dir:-1},{start:509,end:694,dir:-1}]},false,'镜像同向弯'],
  [{pos:1050,bend:721},false,'第三与第四弯间隔 175 米'],
  [{mirror:true,pos:1050,bend:721},false,'镜像第三与第四弯间隔 175 米']
]) {
  assert.equal(state(options).link,expected,label);
  console.log('通过：'+label);
}
function threeBends(secondTurn=686) {
  setTrack(0); selections.set(course.id,'clear'); selected=0; difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  let last=0,boosts=0,links=0;
  while(hero.d<1100&&elapsed<25){
    const s=hero.d+4,dir=s<172?0:s<466?1:s<secondTurn?-1:s<1070?1:0;
    if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
    events.length=0;simulate(1/120);
    boosts+=events.filter(e=>e==='boost').length;
    if(events.includes('say')&&msg.startsWith('连续漂移'))links++;
  }
  return {best:drive.best,boosts,links,impacts:drive.impacts};
}
const engineFromTriple=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+threeBends.toString()+')'].join('\n'));
const triple=engineFromTriple();
assert.equal(triple.impacts,0,'三弯路线无碰撞');
assert.equal(triple.best,3,'三弯应依次结算一次');
assert.equal(triple.boosts,3,'三个弯各一次冲刺');
assert.equal(triple.links,2,'第二、第三弯分别提示连漂');
console.log('通过：三个弯依次衔接');
const naturalTriple=engineFromTriple(710);
assert.equal(naturalTriple.impacts,0,'自然结束三弯路线无碰撞');
assert.equal(naturalTriple.best,3,'第二弯自然结束后仍可衔接第三弯');
assert.equal(naturalTriple.boosts,3,'自然结束的三弯各结算一次');
assert.equal(naturalTriple.links,2,'自然结束的两个衔接各一次提示');
console.log('通过：第二弯自然结束后衔接第三弯');
function targetCase(options) {
  setTrack(0); selections.set(course.id,'clear'); selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  if(options.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
  hero.d=options.pos-4;hero.v=78;hero.steer=options.mirror?1:-1;drift.lock=.2;
  drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:false};
  if(options.neutral){}else keys.add(options.mirror?'right':'left');
  if(options.brake)keys.add('brake');
  if(options.reverse) { keys.clear();keys.add(options.mirror?'left':'right'); }
  if(options.lap)hero.d+=L;
  simulate(1/120);
  return {entered:!!drive.link?.entered,link:!!drive.link,dir:drift.dir};
}
const target=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+targetCase.toString()+')'].join('\n'));
assert.equal(target({pos:533}).entered,true,'B 起点后 24 米允许入漂');
assert.equal(target({pos:534}).link,false,'B 起点后 25 米取消候选');
console.log('通过：B 起点后 24 米允许入漂、25 米取消候选');
assert.equal(target({mirror:true,pos:533}).entered,true,'镜像 B 起点后 24 米允许入漂');
assert.equal(target({mirror:true,pos:534}).link,false,'镜像 B 起点后 25 米取消候选');
console.log('通过：镜像 B 起点后 24 米允许入漂、25 米取消候选');
for(const flag of ['brake','reverse','lap']) {
  assert.equal(target({pos:520,[flag]:true}).link,false,flag+' 清除候选');
  assert.equal(target({mirror:true,pos:520,[flag]:true}).link,false,'镜像 '+flag+' 清除候选');
}
console.log('通过：入弯截止位置和中断（含左右镜像）');
function failTarget() {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  hero.d=700-4;hero.v=78;hero.steer=-1;
  drive.chain=1;drive.best=1;drive.until=elapsed+3;drive.bend=bends[0].start;
  drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true};
  drift.dir=-1;drift.bend=bends[1].start;drift.time=.2;drift.distance=8;
  keys.add('left');simulate(1/120);
  return {link:!!drive.link,chain:drive.chain,boosts:events.filter(e=>e==='boost').length};
}
const failed=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+failTarget.toString()+')'].join('\n'))();
assert.equal(failed.link,false,'B 未达一级不能留下候选');
assert.equal(failed.chain,1,'已获得的 A 奖励保留');
assert.equal(failed.boosts,0,'B 未达一级不发奖励');
console.log('通过：目标弯未达一级不补发');
// 比较当前代码和版本库基线的固定输入；不连接云端、不读写玩家存档。
function isolatedRace(mode) {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  cup=mode==='cup'?{level:1,rounds:[],size:3}:null;
  dailyRun=mode==='daily'?{climate:'clear'}:null;
  keys.clear();held.clear();resetRace(mode!=='cup');phase='race';cars.length=1;
  let last=0;
  while(!hero.finish&&elapsed<200){
    const pos=mod(hero.d+4,L),dir=pos<172?0:pos<466?1:pos<700?-1:0;
    if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
    simulate(1/120);
  }
  return JSON.stringify({finish:hero.finish,trace,charge,energy:drive.energy,best:drive.best,impacts:drive.impacts,lapTimes});
}
const original=require('child_process').execFileSync('git',['cat-file','blob','9e1ddd5a8048ed03cf4e5566bbd8e4cecfe64d6b'],{encoding:'utf8'});
function engineFrom(source,fn) {
  const extract=(a,b)=>{if(a==='const courseCatalog='&&!source.includes(a))a='const courses=';const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j)};
  return vm.runInNewContext([extract('const PI=','// AUDIO AND MESH'),extract('const courseCatalog=','// ENGINE'),extract('function steerTap(','function release('),'('+fn.toString()+')'].join('\n'));
}
for(const mode of ['trial','daily','cup']) {
  assert.equal(engineFrom(html,isolatedRace)(mode),engineFrom(original,isolatedRace)(mode),mode+' 原版物理和结果应一致');
  console.log('通过：'+mode+' 与原版固定输入完全一致');
}

const payout=state({});
assert.equal(payout.boosts,1,'前弯只发一次冲刺');
assert(Math.abs(payout.energy-.152)<1e-10,'前弯只获得原有一级结算能量');
assert(Math.abs(payout.charge-(.2+.023/120))<1e-10,'结算不额外增加氮气');
console.log('通过：提前出弯结算增量不重复');
function frameSequence(hz) {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  let last=0;
  for(let frame=0;frame<12*hz;frame++)for(let i=0;i<120/hz;i++){
    const pos=hero.d+4,dir=pos<172?0:pos<466?1:pos<700?-1:0;
    if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
    simulate(1/120);
  }
  return JSON.stringify({d:hero.d,x:hero.x,v:hero.v,best:drive.best,charge,energy:drive.energy});
}
const frames=engineFrom(html,frameSequence),ref=frames(120);
for(const hz of [30,60])assert.equal(frames(hz),ref,hz+' Hz 应保持相同固定步结果');
console.log('通过：30/60/120 Hz 渲染分组的物理步一致');
function dualInput() {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  hero.d=462;hero.v=78;drift.dir=1;drift.bend=165;drift.time=.6;drift.distance=40;
  held.set(1,'left');held.set(2,'nitro');simulate(1/120);
  return {link:!!drive.link,nitro:hero.boost,held:[...held.values()]};
}
const dual=engineFrom(html,dualInput)();
assert(dual.link&&dual.nitro,'跨向时氮气仍然生效');
assert.equal(dual.held.join(','),'left,nitro','两个触点各自保持');
console.log('通过：两个独立输入同时换向和氮气');
function targetCollision(rival) {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=rival?2:1;
  hero.d=696;hero.v=78;hero.steer=-1;hero.x=rival?0:8.5;
  if(rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78}
  drive.chain=drive.best=1;drive.until=3;drive.bend=165;drive.energy=.2;
  drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true};
  drift.dir=-1;drift.bend=509;drift.time=.6;drift.distance=48;
  keys.add('left');simulate(1/120);
  return {chain:drive.chain,best:drive.best,energy:drive.energy,impacts:drive.impacts,link:!!drive.link,boosts:events.filter(e=>e==='boost').length};
}
const targetHit=engineFrom(html,targetCollision);
for(const rival of [false,true]) {
  const result=targetHit(rival);
  assert.equal(result.impacts,1,'目标弯出弯当步发生碰撞');
  assert.equal(result.best,1,'不计入第二弯，保留第一弯历史');
  assert.equal(result.boosts,0,'碰撞不发目标弯冲刺');
  assert.equal(result.link,false,'碰撞清除候选');
  assert(Math.abs(result.energy-.2)<1e-10,'保留已获得能量，不发目标弯奖励');
}
console.log('通过：目标弯结算当步碰撞不重复奖励');
function released() {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  resetRace(false);phase='race';keys.add('left');held.set(1,'nitro');downCodes.add('KeyA');
  drive.chain=1;drive.best=1;drive.energy=.25;
  drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:false};
  drive.pendingLinkReward={tier:1,drift:{...drift}};
  release();
  const before={keys:keys.size,held:held.size,down:downCodes.size,link:drive.link,pending:drive.pendingLinkReward,chain:drive.chain,best:drive.best,energy:drive.energy};
  resetRace(false);
  return {before,after:{link:drive.link,pending:drive.pendingLinkReward,chain:drive.chain}};
}
const releaseTest=vm.runInNewContext([
  part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
  'const $=()=>({querySelectorAll:()=>[]});const downCodes=new Set();let swipe=null;',
  part('function steerTap(','function controls('),'('+released.toString()+')'
].join('\n'))();
assert.equal(JSON.stringify(releaseTest.before),JSON.stringify({keys:0,held:0,down:0,link:null,pending:null,chain:1,best:1,energy:.25}),'清理输入和候选，保留已结算奖励');
assert.equal(JSON.stringify(releaseTest.after),JSON.stringify({link:null,pending:null,chain:0}),'重开清理跨局状态');
console.log('通过：释放输入与重开清理临时衔接状态');
function repeatedBend() {
  setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
  keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
  function earlyTurn(){
    hero.d=462;hero.v=78;hero.x=0;hero.dx=0;hero.cool=0;
    drift.dir=1;drift.bend=165;drift.time=.6;drift.distance=40;
    keys.clear();keys.add('left');events.length=0;simulate(1/120);
    return {chain:drive.chain,energy:drive.energy,boosts:events.filter(e=>e==='boost').length};
  }
  const first=earlyTurn(),second=earlyTurn();
  return {first,second};
}
const repeat=engineFrom(html,repeatedBend)();
assert.equal(repeat.first.boosts,1,'首次出弯结算');
assert.equal(repeat.second.boosts,0,'同弯反复拨动不重复结算');
assert.equal(repeat.second.chain,repeat.first.chain,'同弯不增加连击');
assert.equal(repeat.second.energy,repeat.first.energy,'同弯不重复增加能量');
console.log('通过：同弯重复反打不能刷奖');
