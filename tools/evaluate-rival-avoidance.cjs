// 隔离实验：在内存副本试验对手避让，不修改产品逻辑、存档或线上数据。
// 用法：node tools/evaluate-rival-avoidance.cjs --variant=wide|narrow|lanecheck|hold|rear|predictive [--details]
'use strict';
const assert=require('assert').strict,vm=require('vm');
const variant=(process.argv.find(s=>s.startsWith('--variant='))||'').slice('--variant='.length);
const variants={
 wide:`if(!hero.finish&&abs(hero.d-c.d)<18){const side=c.x>=hero.x?1:-1,away=hero.x+side*4.6;target=clamp(away,-7,7);}`,
 narrow:`if(!hero.finish&&abs(hero.d-c.d)<12&&abs(c.x-hero.x)<4&&abs(target-hero.x)<4){const side=c.x>=hero.x?1:-1,away=hero.x+side*4.6;target=clamp(away,-7,7);}`,
 lanecheck:`if(!hero.finish&&abs(hero.d-c.d)<12&&abs(c.x-hero.x)<4&&abs(target-hero.x)<4){const side=c.x>=hero.x?1:-1,candidate=clamp(hero.x+side*4.6,-7,7);if(!cars.some(o=>o!==c&&o.id!==0&&!o.finish&&!o.eliminated&&abs(o.d-c.d)<14&&abs(o.x-candidate)<3.8))target=candidate;}`,
 hold:`if(!hero.finish&&abs(hero.d-c.d)<15&&abs(c.x-hero.x)<5&&(c.x-hero.x)*(target-hero.x)<0)target=c.x;`,
 rear:`if(!hero.finish&&hero.d>c.d&&hero.d-c.d<12&&abs(c.x-hero.x)<4&&abs(target-hero.x)<4){const side=c.x>=hero.x?1:-1,candidate=clamp(hero.x+side*4.6,-7,7);if(!cars.some(o=>o!==c&&o.id!==0&&!o.finish&&!o.eliminated&&abs(o.d-c.d)<14&&abs(o.x-candidate)<3.8))target=candidate;}`
};
assert(Object.hasOwn(variants,variant)||variant==='predictive','请使用 --variant 指定已有候选');
const html=require('./assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
// 历史候选比较旧策略；如正式源码已加入横切保护，先从内存副本中移除调用。
const original=part('const courseCatalog=','// ENGINE').replace('target=avoidPlayerCutIn(c,hero,target,cars,course.open);','');
function replaceOnce(s,from,to){assert.equal(s.split(from).length,2,'实验插桩位置必须唯一：'+from);return s.replace(from,to)}
function createEngine(candidate){
 let code=original;
 if(candidate&&variant==='predictive'){
  code=replaceOnce(code,'const desired=goal-corner+','let desired=goal-corner+');
  const predictive=`const closing=c.v-hero.v,playerGap=hero.d-c.d;
 if(!hero.finish&&playerGap>0&&playerGap<45&&closing>0){const t=max(0,(playerGap-4.5)/closing);if(t<3&&abs((hero.x+hero.dx*t)-(c.x+c.dx*t))<4)desired=min(desired,max(0,hero.v-2));}`;
  code=replaceOnce(code,'const blocked=gap<11&&abs(c.x-front.x)<3.15;',predictive+'\n const blocked=gap<11&&abs(c.x-front.x)<3.15;');
 }else if(candidate)code=replaceOnce(code,'c.aim=clamp(target,-7,7);',variants[variant]+'\n c.aim=clamp(target,-7,7);');
 code=replaceOnce(code,'drive.impacts++;endDrift(false);breakChain();hit=1','drive.impacts++;globalThis.wall++;endDrift(false);breakChain();hit=1');
 code=replaceOnce(code,"drive.impacts++;endDrift(false);breakChain();events.push('impact');hit=.42","drive.impacts++;globalThis.vehicle++;endDrift(false);breakChain();events.push('impact');hit=.42");
 code=replaceOnce(code,'if(a.cool<=0&&b.cool<=0){','if(a.cool<=0&&b.cool<=0){if(a.id&&b.id)globalThis.aiAi++;if(!a.id&&b.id){if(z>0)globalThis.ahead++;else globalThis.behind++}');
 return vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),code,`({run({id,line,interval,level,model}){
   setTrack(0,getCourseById(id));cup=null;dailyRun=null;selected=model;difficulty=level;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
   globalThis.wall=globalThis.vehicle=globalThis.aiAi=globalThis.ahead=globalThis.behind=0;let next=0;
   while(!hero.finish&&elapsed<180){
     if(elapsed>=next){keys.delete('left');keys.delete('right');if(line!=='none'){
       const k=ahead(hero.d+35).k,target=clamp((line==='inner'?k:-k)*260,-5,5),err=target-hero.x;
       if(err>.6)keys.add('right');else if(err<-.6)keys.add('left');
     }next+=interval}
     simulate(1/120);
   }
   return {time:hero.finish,wall:globalThis.wall,vehicle:globalThis.vehicle,aiAi:globalThis.aiAi,ahead:globalThis.ahead,behind:globalThis.behind,rank:1+cars.filter(c=>c.id&&c.d>hero.d).length};
 }})`].join('\n'));
}
const baseline=createEngine(false),candidate=createEngine(true),rows=[];
const tracks=variant==='predictive'?['altay-snowforest','shanghai-dawn','mist-descent']:['altay-snowforest','shanghai-dawn'];
for(const id of tracks)for(const level of [1,2])for(const model of [0,6,7])
 for(const line of ['none','outer','inner'])for(const interval of [.12,.8]){
  if(line==='none'&&interval===.8)continue;
  const scenario={id,line,interval,level,model},before=baseline.run(scenario),after=candidate.run(scenario);
  assert(before.time>0&&after.time>0&&before.vehicle===before.ahead+before.behind&&after.vehicle===after.ahead+after.behind);
  rows.push({scenario,before,after});
 }
const summary={variant};
for(const id of tracks){
 const a=rows.filter(r=>r.scenario.id===id),sum=(key,version)=>a.reduce((n,r)=>n+r[version][key],0);
 summary[id]={cases:a.length,player:[sum('vehicle','before'),sum('vehicle','after')],aiToAi:[sum('aiAi','before'),sum('aiAi','after')],
  improved:a.filter(r=>r.after.vehicle<r.before.vehicle).length,worsened:a.filter(r=>r.after.vehicle>r.before.vehicle).length,
  aiWorsened:a.filter(r=>r.after.aiAi>r.before.aiAi).length};
}
console.log(JSON.stringify(process.argv.includes('--details')?{summary,rows}:summary,null,2));
