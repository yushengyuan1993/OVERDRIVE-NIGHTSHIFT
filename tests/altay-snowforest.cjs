// 阿勒泰独立单程与旧赛事兼容：执行真实组装代码，使用隔离数据。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const engine=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 `({courses,courseCatalog,getCourseById,setTrack,snap:()=>({L,track,bends,pads,sections}),surface:()=>({outside:pavementAt(500),ice:pavementAt(1450)}),run(){
 setTrack(0,getCourseById('altay-snowforest'));cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';
 const count=cars.length,climate=weather.id;while(!hero.finish&&elapsed<180)simulate(1/120);
 return {time:hero.finish,distance:hero.d,length:L,cars:count,laps:LAPS,climate};
 }})`].join('\n'));
assert.equal(engine.courses.map(x=>x.id).join(','),'port,bay,ice,mesa,orbit,rift');
assert.equal(engine.courseCatalog.slice(0,8).map(c=>c.id).join(','),'port,bay,ice,mesa,orbit,rift,mist-descent,shanghai-dawn');
const course=engine.getCourseById('altay-snowforest');assert(course&&course.open,'阿勒泰应是独立单程图');
assert.equal(course.deck,2);assert.equal(course.forecast.join(','),'snow,snow,snow');assert(course.ranges.length>0,'冰面应使用本图分段');
engine.setTrack(0,course);const {L,track,bends}=engine.snap();
assert(L>=4000&&L<=5000,'路线长度应在 4–5 km');
assert.equal(engine.surface().outside,0,'普通路段不应进入冰面分段');
assert.equal(engine.surface().ice,1,'冰面中段应达到完整分段效果');
assert(bends.length>=4&&new Set(Array.from(bends,b=>b.dir)).size===2,'应包含可识别的左右连续弯');
assert(Math.hypot(track[0].p[0]-track[L].p[0],track[0].p[2]-track[L].p[2])>1000,'终点不得闭合');
const r=engine.run();assert(r.time>0&&r.time<180&&r.distance>=r.length&&r.cars===6&&r.laps===1&&r.climate==='snow','实际物理应可抵达终点');
assert(html.includes('value="altay-snowforest"')&&html.includes('function altayLandscape('),'应有选图入口和独立地貌');
console.log('通过：阿勒泰独立身份、旧图顺序、冰雪分段、连续弯和物理单程完赛',JSON.stringify({length:L,bends:bends.length,time:r.time}));
