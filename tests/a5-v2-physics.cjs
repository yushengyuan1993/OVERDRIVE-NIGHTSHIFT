// A5 v2：独立 VM 中对照真实物理，不连接浏览器、网络或真实玩家数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function scenario(mode,kind,options={}){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=mode==='daily'?{climate:'clear'}:null;
 keys.clear();held.clear();resetRace(mode!=='race',mode==='v2'||mode==='daily'?2:1);phase='race';cars.length=1;hero.v=options.speed??78;hero.d=0;hero.x=options.start??0;ahead(4).k=0;
 keys.add('right');steerTap('right');for(let i=0;i<24;i++){human(hero,1/120);hero.x+=hero.dx/120;hero.v=options.speed??78}
 const before=hero.x;keys.clear();if(kind==='reverse'){keys.add('left');steerTap('left')}
 for(let i=0;i<40;i++){human(hero,1/120);hero.x+=hero.dx/120;hero.v=options.speed??78}
 return {x:hero.x,extra:hero.x-before,steer:hero.steer,dx:hero.dx,setup:hero.setup.role,trial,rule:typeof activeTrialRule==='undefined'?1:activeTrialRule,energy:drive.energy};
}
function frames(hz){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(true,2);phase='race';cars.length=1;let step=0,last=0;
 for(let frame=0;frame<8*hz;frame++)for(let n=0;n<120/hz;n++){
  const dir=step<120?1:step<240?-1:0;if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}simulate(1/120);step++;
 }
 return JSON.stringify({d:hero.d,x:hero.x,v:hero.v,steer:hero.steer,trace});
}
function flags(rule,daily){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=daily?{climate:'clear'}:null;keys.clear();held.clear();resetRace(true,rule);
 return {rule:activeTrialRule,link:drive.linkEnabled,brake:drive.brakeEnabled,exit:drive.exitEnabled,neutral:drive.neutralEnabled};
}
function surfaces(mode){
 setTrack(2);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(mode!=='race',mode==='v2'?2:1);
 return {response:handlingAt(1100),setup:hero.setup.role};
}
function finishTrial(rule){
 setTrack(0);selections.set(course.id,'clear');selected=5;difficulty=0;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(true,rule);phase='race';cars.length=1;
 let i=0;while(!hero.finish&&elapsed<200){if(i++>20){keys.add('nitro');nitroPress()}simulate(1/120)}
 const best={time:hero.finish,samples:trace},valid=validTrial(best),finished=hero.finish;
 const segments=[0,1,2].map(i=>{const a=Math.round(i*(trace.length-1)/3),b=Math.round((i+1)*(trace.length-1)/3);return trace[b][0]-trace[a][0]});
 trialBest=best;hero.finish=0;hero.d=L/2;elapsed=finished/2;const ghost=sampleGhost(),delta=trialDelta();
 return {valid,finish:finished,length:trace.length,expected:L/sampleStep+1,first:trace[0],last:trace.at(-1),energy:drive.energy,overdrive:drive.left,setup:hero.setup.role,level:raceLevel(),segments,ghost:!!ghost,delta};
}
const original=require('child_process').execFileSync('git',['cat-file','blob','8ffb94f0ca3c53ae35b18db715c3fe475072c934'],{encoding:'utf8'});
function oldPart(a,b){const i=original.indexOf(a),j=original.indexOf(b,i+1);assert(i>=0&&j>i,a);return original.slice(i,j)}
const oldApi=vm.runInNewContext([oldPart('const PI=','// AUDIO AND MESH'),oldPart('const courses=','// ENGINE'),oldPart('function steerTap(','function release('),`({scenario:${scenario}})`].join('\n'));
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({scenario:${scenario},surfaces:${surfaces},finishTrial:${finishTrial},flags:${flags},frames:${frames}})`].join('\n'));
for(const kind of ['release','reverse']){
 const race=api.scenario('race',kind),v2=api.scenario('v2',kind),v1=api.scenario('v1',kind),daily=api.scenario('daily',kind);
 assert.equal(v2.rule,2,'v2 独立规则应生效');
 for(const k of ['x','extra','steer','dx'])assert(Math.abs(race[k]-v2[k])<1e-9,kind+' 基础操控 '+k+' 对齐普通竞速');
 assert(Math.abs(v1.x-v2.x)>.05,kind+' v1 保留原物理');
 assert.equal(daily.rule,1,'每日即使传入 v2 仍强制 v1');assert.equal(daily.x,v1.x,'每日原物理');
 assert.equal(JSON.stringify(v1),JSON.stringify(oldApi.scenario('v1',kind)),'v1 固定输入与已发布基线一致');
 assert.equal(JSON.stringify(daily),JSON.stringify(oldApi.scenario('daily',kind)),'每日固定输入与已发布基线一致');
}
for(const options of [{speed:120},{start:7},{start:-7}])for(const kind of ['release','reverse']){
 const race=api.scenario('race',kind,options),v2=api.scenario('v2',kind,options);
 for(const k of ['x','extra','steer','dx'])assert(Math.abs(race[k]-v2[k])<1e-9,JSON.stringify(options)+' '+kind+' '+k);
}
const featureFlags=api.flags(2,false);assert.equal(featureFlags.rule,2);for(const key of ['link','brake','exit','neutral'])assert.equal(featureFlags[key],false,'v2 不擅自引入 '+key+' 技巧');
assert.equal(api.flags(2,true).rule,1,'每日无条件使用 v1');assert.throws(()=>api.flags(3,false),'未知规则不得静默回退');
assert.equal(api.surfaces('v2').response,api.surfaces('race').response,'v2 路面响应对齐普通竞速');
assert.equal(api.surfaces('v1').response,1,'旧固定图计时继续使用旧路面');
for(const rule of [1,2]){
 const r=api.finishTrial(rule);assert(r.finish>0&&r.valid,'计时能完赛且采样可校验');assert.equal(r.length,r.expected);assert.equal(r.first[0],0);assert.equal(r.last[0],Math.round(r.finish*1000));assert.equal(r.energy,0);assert.equal(r.overdrive,0);assert.equal(r.setup,'均衡');assert.equal(r.level,1);assert(r.ghost&&Number.isFinite(r.delta),'影子和实时差距可读取');assert(r.segments.every(n=>n>0),'三段时间正数');assert.equal(r.segments.reduce((a,b)=>a+b,0),r.last[0]);
}
for(const hz of [30,60])assert.equal(api.frames(hz),api.frames(120),hz+'Hz 分组保持相同固定步轨迹');
console.log('通过：v2 基础操控与路面对照、v1/每日隔离、基准车、禁超频及完整轨迹');
