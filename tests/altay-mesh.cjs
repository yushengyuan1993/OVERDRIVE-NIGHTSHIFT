// 隔离 WebGL 上传，验证新地图道路与场景网格的有效性和规模。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const result=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,
 part('const palette=new Map()','function drawRoute('),
 `(()=>{setTrack(0,getCourseById('altay-snowforest'));const meshes=[makeRoad(),barriers(),landscape()].map((mesh,i)=>({count:mesh.count,finite:uploads[i].every(Number.isFinite)}));
 altayLandmarks();upload();const vertices=uploads[3];let clearance=Infinity;
 for(let i=0;i<vertices.length;i+=13)for(let j=0;j<track.length;j+=3){const p=track[j].p;clearance=Math.min(clearance,Math.hypot(vertices[i]-p[0],vertices[i+2]-p[2]))}
 return {meshes,clearance}})()`].join('\n'));
assert(result.meshes.every(m=>m.count>0&&m.finite),'道路、护栏和雪林场景应生成有效网格');
assert(result.meshes.reduce((sum,m)=>sum+m.count,0)<1000000,'静态网格规模应保持受控');
assert(result.clearance>12,'终点木屋顶点应远离赛道中心线');
console.log('通过：阿勒泰道路、护栏和雪林网格',JSON.stringify(result));
