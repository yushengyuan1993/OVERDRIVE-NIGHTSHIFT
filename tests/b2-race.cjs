// 使用实际比赛物理和合成数据，验证单程试点的终点与模式隔离。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function steerTap(','function release('),`({run(){
 setTrack(0,forestCourse);selections.set(course.id,'clear');cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
 const n=cars.length;hero.d=L-.1;hero.v=80;cars.slice(1).forEach((c,i)=>{c.d=L-200-i*20;c.v=30});simulate(1/120);
 return {length:L,laps:LAPS,finish:hero.finish,distance:hero.d,cars:n,course:course.id,lapTimes};
},full(){
 setTrack(0,forestCourse);selections.set(course.id,'clear');cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
 while(!hero.finish&&elapsed<180)simulate(1/120);return {time:hero.finish,distance:hero.d,length:L};
}})`].join('\n'));
const r=api.run();assert.equal(r.course,'mist-descent');assert.equal(r.laps,1);assert(r.finish>0,'到达单程终点应结束');assert(r.distance>=r.length);assert.equal(r.cars,6);assert.equal(r.lapTimes.length,1);
const full=api.full();assert(full.time>0&&full.time<180,'真实物理连续行驶应到达终点');assert(full.distance>=full.length);
console.log('通过：单程比赛距离、六车、连续行驶与独立终点物理');
