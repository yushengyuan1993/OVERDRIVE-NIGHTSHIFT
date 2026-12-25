// A5 本地物理对照：仅在内存运行游戏真实物理，不访问浏览器、网络或玩家数据。
const fs=require('fs'),vm=require('vm'),assert=require('assert').strict;
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function probe({timed,dir=1,level=1,speed=78,courseNo=0,start=0,steps=24,reverse=false}){
 setTrack(courseNo);selections.set(course.id,'clear');selected=0;difficulty=level;cup=null;dailyRun=null;
 keys.clear();held.clear();resetRace(timed);phase='race';cars.length=1;
 hero.d=0;hero.v=speed;hero.x=start;ahead(4).k=0;
 const step=()=>{human(hero,1/120);hero.x+=hero.dx/120;hero.v=speed};
 const press=sign=>{keys.clear();if(sign){const k=sign>0?'right':'left';keys.add(k);steerTap(k)}};
 press(dir);for(let i=0;i<steps;i++)step();const atRelease=hero.x,atVelocity=hero.dx;
 press(reverse?-dir:0);let n=0;
 do{step();n++}while(n<720&&(reverse?hero.dx*dir>0:Math.abs(hero.dx)>.02));
 return {course:course.id,mode:timed?'trial':'race',level:raceLevel(),speed,start,setup:hero.setup.role,
   active:dir*(atRelease-start),extra:dir*(hero.x-atRelease),timeMs:n*1000/120,atVelocity:dir*atVelocity,
   converged:reverse?hero.dx*dir<=0:Math.abs(hero.dx)<=.02};
}
function surfaces(courseNo,at,climate,timed){
 setTrack(courseNo);selections.set(course.id,climate);selected=0;difficulty=1;cup=null;dailyRun=null;
 keys.clear();held.clear();resetRace(timed);return {course:course.id,climate,at,grip:weather.grip,response:handlingAt(at)};
}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({probe:${probe},surfaces:${surfaces}})`].join('\n'));
const paired=[];
for(const scenario of [
 {name:'短按后松手',steps:12}, {name:'持续转向后松手',steps:24},
 {name:'持续转向后反打',steps:36,reverse:true}, {name:'高速后松手',speed:120,steps:24},
 {name:'冰原直道后松手',courseNo:2,steps:24}, {name:'靠近护栏转向',start:7,steps:12},
]){
 const {name,...args}=scenario,race=api.probe({...args,timed:false}),trial=api.probe({...args,timed:true});
 assert(race.converged&&trial.converged,name+' 应在限定步数内收敛');
 assert.equal(race.setup,trial.setup,name+' 同一基准车');assert.equal(race.level,trial.level,name+' 同一难度');
 for(const k of ['active','extra','timeMs','atVelocity'])assert(Number.isFinite(race[k])&&Number.isFinite(trial[k]));
 paired.push({name,race,trial});
}
for(const timed of [false,true])for(const reverse of [false,true]){
 const a=api.probe({timed,reverse,dir:1}),b=api.probe({timed,reverse,dir:-1});
 assert(Math.abs(a.active-b.active)<1e-10&&Math.abs(a.extra-b.extra)<1e-10,'左右镜像');
}
const normal=api.probe({timed:false,steps:24}),old=api.probe({timed:true,steps:24});
assert(normal.extra<old.extra,'已发布竞速松手余移应小于旧计时');
const responses=[];
for(const [course,at,climate] of [[0,300,'clear'],[1,200,'clear'],[2,1100,'clear'],[2,1100,'snow'],[2,1100,'blizzard']]){
 const race=api.surfaces(course,at,climate,false),trial=api.surfaces(course,at,climate,true);
 responses.push({race,trial});assert.equal(race.grip,trial.grip,'同天气抓地力一致');
}
assert(Math.abs(responses[2].race.response-.94)<1e-9&&responses[2].trial.response===1,'晴朗冰湖应复现固定图计时旧路面规则');
assert.equal(responses[4].race.response,responses[4].trial.response,'暴雪路面响应一致');
for(const level of [0,1,2]){
 assert.equal(api.probe({timed:false,level}).level,level,'普通赛使用所选难度');
 assert.equal(api.probe({timed:true,level}).level,1,'旧计时固定专业难度');
}
assert.deepEqual(api.probe({timed:false,steps:24}),api.probe({timed:false,steps:24}),'相同输入可复现');
console.log(JSON.stringify({paired,responses},null,2));
