// 上海单程赛道结构与旧六图兼容；不访问真实玩家数据。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
  `({courses,forestCourse,getCourseById,setTrack,snap:()=>({L,track,pads,bends})})`].join('\n'));
assert.equal(api.courses.map(c=>c.id).join(','),'port,bay,ice,mesa,orbit,rift');
const sh=api.getCourseById('shanghai-dawn');
assert(sh&&sh.open,'上海必须是独立单程图');
api.setTrack(0,sh);
const {L,track,pads}=api.snap();
assert(L>=4000&&L<=5000,'上海赛道应为 4–5 km');
assert(Math.hypot(track[0].p[0]-track[L].p[0],track[0].p[2]-track[L].p[2])>1000,'单程端点不能闭合');
assert(pads.some(([d,x])=>d>L*.4&&d<L*.85&&Math.abs(x)>2),'中后段需有偏置加速带');
assert(html.includes('id="descentSelect"'),'单程赛道应可切换');
assert(html.includes('function shanghaiLandmarks(')&&html.includes('function shanghaiLandscape('),'上海应具有独立景观');
const physics=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({run(speed,x,target=2500){
 setTrack(0,getCourseById('shanghai-dawn'));selections.set(course.id,'clear');cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
 cars=[hero];hero.d=2200;hero.v=speed;let hitPad=false;
 while(hero.d<target&&elapsed<30){hero.x=x;hero.dx=0;simulate(1/120);if(hero.pad>0)hitPad=true}
 return {seconds:elapsed,speed:hero.v,pad:hitPad,collisions:drive.impacts,distance:hero.d};
},full(){
 setTrack(0,getCourseById('shanghai-dawn'));selections.set(course.id,'clear');cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
 while(!hero.finish&&elapsed<180)simulate(1/120);return {time:hero.finish,distance:hero.d,length:L,laps:LAPS};
}})`].join('\n'));
const full=physics.full();assert(full.time>0&&full.time<180&&full.distance>=full.length&&full.laps===1,'实际物理应可抵达上海单程终点');
for(const speed of [55,80]){
 const inner=physics.run(speed,5),outer=physics.run(speed,-5);
 assert(!inner.pad&&outer.pad,'外线命中加速带，内线未命中');
 assert.equal(inner.collisions+outer.collisions,0,'固定横向位置的测量不能碰撞');
 assert(inner.seconds<outer.seconds&&inner.speed<outer.speed,'弯后测量点应出现内线省时、外线带速的取舍');
 console.log('固定横向位置模型，入弯速度 '+speed+' m/s：',JSON.stringify({inner,outer}));
 const bridgeInner=physics.run(speed,5,3400),bridgeOuter=physics.run(speed,-5,3400);
 console.log('同条件至桥塔附近 3400 m：',JSON.stringify({bridgeInner,bridgeOuter}));
}
console.log('上海无输入连续模拟完赛：',JSON.stringify(full));
console.log('通过：上海独立路线、长度、端点、偏置加速带、入口和独立景观');
