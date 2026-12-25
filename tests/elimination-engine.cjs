// B1：调用真实比赛物理，验证隔离、淘汰后退出模拟及玩家结束。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function run(playerLast){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'elimination');phase='race';
 const active=typeof elimination==='undefined'?null:elimination;if(!active)return {enabled:false};
 cars.forEach((c,i)=>{c.d=(i===(playerLast?0:5)?L-10:L-.15);c.v=80;c.x=i*3-7.5});
 simulate(1/120);
 const removed=cars[playerLast?0:5],at=removed.d,activeCount=active.active.size,result=active.result;
 let ignored=true;
 if(!playerLast){
   for(const c of cars)if(c!==hero&&c!==removed)c.d=hero.d+100+c.id*20;
   removed.d=hero.d;removed.x=hero.x;hero.cool=0;const impact=drive.impacts,previous=removed.d;
   simulate(1/120);ignored=drive.impacts===impact&&removed.d===previous;
   removed.d=hero.d+10;removed.x=hero.x;slip=0;simulate(1/120);ignored=ignored&&slip===0;
 }
 return {enabled:true,ignored,activeCount,removed:removed.eliminated===true,unchanged:playerLast||ignored,result,identities:cars.map(c=>c.id),laps:LAPS};
}
function full(second){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'elimination');phase='race';
 const counts=[elimination.active.size];
 for(let round=1;round<=5;round++){
   const loser=round<5?6-round:(second?0:1);
   cars.forEach(c=>{if(!c.eliminated){c.d=round*L-(c.id===loser?10:.15);c.v=80;c.x=c.id*3-7.5}});
   simulate(1/120);counts.push(elimination.active.size);
 }
 const result=elimination.result,ids=cars.map(c=>c.id);resetRace(false,1,'elimination');
 return {counts,result,ids,restarted:elimination.active.size,clean:cars.every(c=>!c.eliminated)};
}
function continuous(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'elimination');phase='race';
 for(let i=0;i<48000&&!elimination.result;i++)simulate(1/120);
 return {result:elimination.result,round:elimination.round,alive:elimination.active.size};
}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({run:${run},full:${full},continuous:${continuous}})`].join('\n'));
const ai=api.run(false);assert(ai.enabled,'淘汰赛应建立独立状态');assert.equal(ai.activeCount,5);assert(ai.removed&&ai.unchanged&&ai.ignored,'淘汰车退出物理、碰撞及尾流');assert.equal(ai.identities.join(','),'0,1,2,3,4,5','稳定车手 ID');assert.equal(ai.laps,5);
const player=api.run(true);assert(player.result&&player.result.position===6&&player.result.reason==='eliminated','玩家末位立即产生失败结果');
for(const [second,position] of [[false,1],[true,2]]){
 const result=api.full(second);assert.equal(result.counts.join(','),'6,5,4,3,2,1','五轮真实物理淘汰');assert.equal(result.result.position,position);assert.equal(result.restarted,6);assert(result.clean,'重开复位所有车');assert.equal(result.ids.join(','),'0,1,2,3,4,5');
}
const continuousResult=api.continuous();assert(continuousResult.result,'连续比赛应在 400 秒内结束');assert(continuousResult.result.position>=1&&continuousResult.result.position<=6);assert(Number.isFinite(continuousResult.result.time));
console.log('通过：连续比赛、真实物理五轮、淘汰车隔离、玩家冠亚军及重开复位');
