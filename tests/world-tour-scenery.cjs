// 对真实地图网格检查新增的城市、冰湖识别色与有限顶点，不使用浏览器或线上数据。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,
 part('const palette=new Map()','function drawRoute(').replace('const block=','var block='),
 `({scene(id){uploads.length=0;setTrack(0,getCourseById(id));const m=landscape();barriers();return {count:m.count,vertices:uploads[0],landmarks:uploads[1],center:track.filter((_,i)=>i%4===0).map(a=>a.p)}},
 gate(){setTrack(0,getCourseById('shanghai-dawn'));const out=[],original=block;block=(a,x,y,z,w,h,d,color,...rest)=>{if(color==='#b7654b')out.push({x,y,w,h});return original(a,x,y,z,w,h,d,color,...rest)};shanghaiLandmarks();block=original;cursor=0;return out}})`].join('\n'));
function hasColor(vertices,hex){const rgb=hex.match(/\w\w/g).map(v=>parseInt(v,16)/255);for(let i=0;i<vertices.length;i+=13)if(rgb.every((x,j)=>Math.abs(vertices[i+6+j]-x)<.001))return true;return false}
const city=api.scene('shanghai-dawn'),snow=api.scene('altay-snowforest');
for(const scene of [city,snow]){assert(scene.vertices.every(Number.isFinite),'场景顶点必须有限');assert(scene.count<120000,'场景顶点数受控')}
assert(hasColor(city.vertices,'f7d6a6'),'上海地标应有清晰暖色轮廓');
assert(hasColor(city.landmarks,'b7654b'),'上海终段应有独立的滨江迎宾门');
const gate=api.gate();assert.equal(gate.length,3,'迎宾门应由两个支柱和一根横梁组成');
assert(gate.filter(p=>p.x!==0).every(p=>Math.abs(p.x)-p.w/2>10),'支柱必须位于护栏外');
assert(gate.find(p=>p.x===0).y-gate.find(p=>p.x===0).h/2>=18,'横梁必须高于行车空间');
assert(hasColor(snow.vertices,'6dabc2'),'阿勒泰应有独立蓝冰湖景');
let clearance=Infinity;for(let i=0;i<snow.vertices.length;i+=13){
 const v=snow.vertices;if(Math.abs(v[i+6]-0x6d/255)>.001||Math.abs(v[i+7]-0xab/255)>.001||Math.abs(v[i+8]-0xc2/255)>.001)continue;
 for(const p of snow.center)clearance=Math.min(clearance,Math.hypot(v[i]-p[0],v[i+2]-p[2]));
}
assert(clearance>10,'冰湖与冰脊顶点不应侵入采样后的赛道中心行车范围');
let mountainClearance=Infinity;for(let i=0;i<snow.vertices.length;i+=13){
 const v=snow.vertices;if(Math.abs(v[i+6]-0x6d/255)>.001||Math.abs(v[i+7]-0x8c/255)>.001||Math.abs(v[i+8]-0x9d/255)>.001)continue;
 for(const p of snow.center)mountainClearance=Math.min(mountainClearance,Math.hypot(v[i]-p[0],v[i+2]-p[2]));
}
assert(Number.isFinite(mountainClearance)&&mountainClearance>20,'雪山应位于行车区域外，实际采样净距 '+mountainClearance);
console.log('通过：上海地标、阿勒泰冰湖雪山、网格有效性与规模',JSON.stringify({city:city.count,snow:snow.count,clearance,mountainClearance}));
