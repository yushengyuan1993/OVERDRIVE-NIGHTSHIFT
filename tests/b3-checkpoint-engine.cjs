// 使用真实比赛物理验证过点、超时、终点和重开。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({run(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'checkpoint');phase='race';
 const initial={cars:cars.length,laps:LAPS,remaining:checkpointRun.remaining,next:checkpointRun.next};
 hero.d=checkpointRun.points[0]-.1;hero.v=80;simulate(1/120);const crossed={next:checkpointRun.next,remaining:checkpointRun.remaining};
 checkpointRun.remaining=.001;const before=hero.d;simulate(1/120);const expired=checkpointRun.result,heroFinish=hero.finish;
 resetRace(false,1,'checkpoint');phase='race';checkpointRun.next=3;hero.d=L-.1;hero.v=80;simulate(1/120);const finished=checkpointRun.result;
 resetRace(false,1,'checkpoint');phase='race';checkpointRun.next=3;checkpointRun.remaining=.0001;hero.d=L-.1;hero.v=80;simulate(1/120);const expiredAtFinish={result:checkpointRun.result,lapTimes:lapTimes.slice(),events:events.slice()};resetRace(false,1,'checkpoint');return {initial,crossed,before,expired,heroFinish,finished,expiredAtFinish,reset:{next:checkpointRun.next,remaining:checkpointRun.remaining,result:checkpointRun.result}};
}})`].join('\n'));
const r=api.run();assert.equal(r.initial.cars,1);assert.equal(r.initial.laps,1);assert.equal(r.initial.remaining,9);assert.equal(r.crossed.next,1);assert(r.crossed.remaining>15.9);assert.equal(r.expired.reason,'timeout');assert(r.expired.distance>=r.before&&r.expired.distance<r.before+1);assert.equal(r.heroFinish,0,'超时不伪装冲线');assert.equal(r.finished.reason,'finished');assert.equal(r.expiredAtFinish.result.reason,'timeout');assert.equal(r.expiredAtFinish.lapTimes.length,0,'先超时后冲线不能记录完成圈');assert(!r.expiredAtFinish.events.includes('lap'),'超时后不得播放过线提示');assert.equal(r.reset.next,0);assert.equal(r.reset.remaining,9);assert.equal(r.reset.result,null);
console.log('通过：检查点续时、真实物理超时/完赛和重开');
