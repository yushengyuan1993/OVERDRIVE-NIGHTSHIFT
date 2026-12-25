// 真实赛车网格生成逻辑 + 隔离 WebGL 上传；不启动浏览器。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const result=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const fleet=','const courseCatalog='),
 `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};const showEye=[-2.12,2.58,-7.65];`,
 part('const palette=new Map()','function drawRoute('),
 `fleet.map((_,i)=>[0,1,2].map(lod=>{const mesh=makeRacer(i,lod),data=uploads.pop();return {count:mesh.count,finite:data.every(Number.isFinite),portrait:lod===2?!!mesh.portrait:true}}))`].join('\n'));
for(const [i,lods] of result.entries())for(const [lod,m] of lods.entries())assert(m.count>0&&m.count<100000&&m.finite&&m.portrait,`车型 ${i} 级别 ${lod} 网格无效`);
console.log('通过：八款赛车三个 LOD 网格均有限且大小有界',JSON.stringify(result.map(x=>x.map(y=>y.count))));
