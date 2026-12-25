// 使用真实网格生成逻辑和隔离 WebGL 夹具检查上海场景。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const result=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),
 `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,
 part('const palette=new Map()','function drawRoute('),
 `(()=>{setTrack(0,getCourseById('shanghai-dawn'));return [makeRoad(),barriers(),landscape()].map((mesh,i)=>({count:mesh.count,finite:uploads[i].every(Number.isFinite)}))})()`].join('\n'));
assert(result.every(m=>m.count>0&&m.finite),'道路、护栏和独立景观应生成有效网格');
console.log('通过：上海道路、地标和地貌网格生成',JSON.stringify(result));
