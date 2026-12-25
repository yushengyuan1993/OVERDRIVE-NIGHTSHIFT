// 调用真实引擎验证双车、前置距离、过线结束和碰撞不判胜。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({run(winner){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'pursuit');phase='race';
 const initial={count:cars.length,gap:cars[1].d-hero.d,laps:LAPS};
 hero.d=100;cars[1].d=102;hero.x=cars[1].x=0;hero.v=cars[1].v=60;simulate(1/120);const afterCollision=pursuit.result;
 hero.d=L-(winner==='player'?.1:10);cars[1].d=L-(winner==='player'?10:.1);hero.v=cars[1].v=80;hero.x=-4;cars[1].x=4;simulate(1/120);
 const result=pursuit.result,length=L,resultRank=rank;resetRace(false,1,'pursuit');return {initial,afterCollision,result,length,resultRank,restart:{count:cars.length,gap:cars[1].d-hero.d,clean:pursuit.result===null}};
}})`].join('\n'));
for(const [winner,reason] of [['player','won'],['rival','lost']]){const r=api.run(winner);assert.equal(r.initial.count,2);assert.equal(r.initial.gap,80);assert.equal(r.initial.laps,1);assert.equal(r.afterCollision,null,'碰撞不产生胜负');assert.equal(r.result.reason,reason);assert.equal(r.resultRank,winner==='player'?1:2,'胜负结束后排名与结果一致');assert.equal(r.restart.count,2);assert.equal(r.restart.gap,80);assert(r.restart.clean,'重开清除结果');if(winner==='rival')assert(r.result.distance<r.length,'对手先到时不得伪装玩家冲线');}
console.log('通过：追击双车、80 米领先、碰撞隔离、胜负与重开');
// 同一步对手先过线而玩家稍后过线，不得产生玩家过线记录或音效。
const simultaneous=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`(()=>{
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'pursuit');phase='race';
 hero.d=L-.3;cars[1].d=L-.1;hero.v=cars[1].v=80;hero.x=-4;cars[1].x=4;simulate(1/120);
 return {reason:pursuit.result?.reason,heroDistance:hero.d,length:L,laps:lapTimes.length,events:events.slice()};})()`].join('\n'));
assert.equal(simultaneous.reason,'lost');assert(simultaneous.heroDistance>=simultaneous.length,'覆盖同一步双方跨线');assert.equal(simultaneous.laps,0);assert(!simultaneous.events.includes('lap'));console.log('通过：同一步对手先到时玩家无伪造过线记录');
