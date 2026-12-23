// 检查点与超时共享物理步，按实际事件时刻排序。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const i=html.indexOf('function createCheckpointRace('),j=html.indexOf('// B3 CHECKPOINT END',i);assert(i>=0&&j>i,'应有独立续时判定核心');
const api=vm.runInNewContext(html.slice(i,j)+'\n({createCheckpointRace,advanceCheckpointRace})');
const race=(remaining=1)=>api.createCheckpointRace(100,[25,50,75],remaining,2);
function step(s,from,to,start=0,dt=1){return api.advanceCheckpointRace(s,{from,to},start,dt)}
let s=race(.5);step(s,20,30);assert.equal(s.next,1,'恰好超时过点时先续时');assert.equal(s.result,null);assert(Math.abs(s.remaining-1.5)<1e-9);
s=race(.49);step(s,20,30);assert.equal(s.result.reason,'timeout','先超时不能领取检查点');assert.equal(s.next,0);assert(Math.abs(s.result.distance-24.9)<1e-9);assert.equal(s.result.nextTarget,25);
s=race(1);step(s,20,55);assert.equal(s.next,2,'同一物理步跨多个检查点分别领取');assert(Math.abs(s.remaining-4)<1e-9);step(s,55,55,1);assert.equal(s.next,2,'重复推进不得重复领取');assert(Math.abs(s.remaining-3)<1e-9);
s=race(.5);s.next=3;step(s,90,110,10);assert.equal(s.result.reason,'finished','到终点恰好超时按完成处理');assert.equal(s.result.time,10.5);assert.equal(s.result.distance,100);
s=race(.49);s.next=3;step(s,90,110,10);assert.equal(s.result.reason,'timeout');assert.equal(s.result.nextTarget,100);assert(s.result.distance<100);
s=race(2);step(s,0,0,0);assert.equal(s.remaining,1);step(s,0,0,1);assert.equal(s.result.reason,'timeout');const old=JSON.stringify(s.result);step(s,0,30,2);assert.equal(JSON.stringify(s.result),old,'结束后不会重复处理');
console.log('通过：过点与超时先后、恰好相等、多个检查点及幂等');
