// 隔离对照：移除内存副本中的正式横切保护作为基线，不修改源码或存档。
// 普通单程：node tools/evaluate-rival-lane-safety.cjs；环线：加 --rings。
'use strict';
const vm=require('vm'),html=require('./assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);if(i<0||j<i)throw Error(a);return html.slice(i,j)}
const original=part('const courseCatalog=','// ENGINE');
function make(changed){let engine=original;if(!changed){const marker='target=avoidPlayerCutIn(c,hero,target,cars,course.open);';if(engine.split(marker).length!==2)throw Error('生产策略标记必须唯一');engine=engine.replace(marker,'');}
engine=engine.replace("drive.impacts++;endDrift(false);breakChain();hit=1","drive.impacts++;globalThis.wall++;endDrift(false);breakChain();hit=1").replace("drive.impacts++;endDrift(false);breakChain();events.push('impact');hit=.42","drive.impacts++;globalThis.vehicle++;endDrift(false);breakChain();events.push('impact');hit=.42");
engine=engine.replace('if(a.cool<=0&&b.cool<=0){','if(a.cool<=0&&b.cool<=0){if(a.id&&b.id)globalThis.aiAi++;if(!a.id&&b.id){if(z>0)globalThis.ahead++;else globalThis.behind++}');
return vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),engine,`({run({id,line,interval,level,model}){setTrack(0,getCourseById(id));cup=null;dailyRun=null;selected=model;difficulty=level;keys.clear();held.clear();resetRace(false,1,id==='port'||id==='bay'?'race':'descent');phase='race';globalThis.wall=0;globalThis.vehicle=0;globalThis.aiAi=0;globalThis.ahead=0;globalThis.behind=0;let next=0;while(!hero.finish&&elapsed<400){if(elapsed>=next){keys.delete('left');keys.delete('right');if(line!=='none'){const k=ahead(hero.d+35).k,target=clamp((line==='inner'?k:-k)*260,-5,5),err=target-hero.x;if(err>.6)keys.add('right');else if(err<-.6)keys.add('left')}next+=interval}simulate(1/120)}return {time:hero.finish,wall:globalThis.wall,vehicle:globalThis.vehicle,aiAi:globalThis.aiAi,ahead:globalThis.ahead,behind:globalThis.behind,rank:1+cars.filter(c=>c.id&&c.d>hero.d).length,progress:cars.map(c=>Math.round(c.d))}}})`].join('\n'))}
const base=make(false),trial=make(true);let results=[];
const rings=process.argv.includes('--rings');
for(const id of (rings?['port','bay']:['altay-snowforest','shanghai-dawn','mist-descent']))for(const level of [1,2])for(const model of (rings?[0,7]:[0,6,7]))for(const line of ['none','outer','inner'])for(const interval of (rings?[.12]:[.12,.8])){if(line==='none'&&interval===.8)continue;const scenario={id,line,interval,level,model},before=base.run(scenario),after=trial.run(scenario);if(!before.time||!after.time)throw Error(`未完赛: ${JSON.stringify(scenario)}`);results.push({scenario,before,after})}
console.log(JSON.stringify(results,null,2));
