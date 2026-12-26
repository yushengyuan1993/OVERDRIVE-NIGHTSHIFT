// 阿勒泰碰撞归因：只在隔离的内存代码中插桩，绝不更改产品代码或玩家存档。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
let engine=part('const courseCatalog=','// ENGINE');
const wall="drive.impacts++;endDrift(false);breakChain();hit=1";
const vehicle="drive.impacts++;endDrift(false);breakChain();events.push('impact');hit=.42";
for(const marker of [wall,vehicle])assert.equal(engine.split(marker).length,2,'碰撞统计插桩位置应唯一');
engine=engine.replace(wall,"drive.impacts++;globalThis.wall++;endDrift(false);breakChain();hit=1")
 .replace(vehicle,"drive.impacts++;globalThis.vehicle++;endDrift(false);breakChain();events.push('impact');hit=.42");
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),engine,`({run({line,interval,solo}){
 setTrack(0,getCourseById('altay-snowforest'));cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();
 resetRace(false,1,'descent');phase='race';if(solo)cars=[hero];globalThis.wall=0;globalThis.vehicle=0;let next=0;
 while(!hero.finish&&elapsed<180){
   if(elapsed>=next){keys.delete('left');keys.delete('right');
     if(line!=='none'){const k=ahead(hero.d+35).k,target=clamp((line==='inner'?k:-k)*260,-5,5),err=target-hero.x;
       if(err>.6)keys.add('right');else if(err<-.6)keys.add('left')}
     next+=interval;
   }
   simulate(1/120);
 }
 return {line,interval,solo,time:hero.finish,impacts:drive.impacts,wall:globalThis.wall,vehicle:globalThis.vehicle};
}})`].join('\n'));
const cases=[];
for(const line of ['none','outer','inner'])for(const solo of [false,true])cases.push({line,interval:.12,solo});
for(const line of ['outer','inner'])cases.push({line,interval:.8,solo:true});
for(const scenario of cases){
 const a=JSON.parse(JSON.stringify(api.run(scenario))),b=JSON.parse(JSON.stringify(api.run(scenario)));
 assert.deepEqual(a,b,'同一隔离输入应产生相同结果');
 assert(a.time>0&&a.time<180,'应抵达终点');assert.equal(a.impacts,a.wall+a.vehicle,'碰撞来源应完整');
 if(scenario.solo)assert.equal(a.vehicle,0,'单车场景没有车车碰撞');
 console.log(JSON.stringify(a));
}
