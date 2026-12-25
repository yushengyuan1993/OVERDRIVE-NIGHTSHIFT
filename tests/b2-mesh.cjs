// 调用真实场景网格生成，隔离 WebGL 上传并检查顶点数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const run=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(target,arr){uploads.push(Array.from(arr))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part('const palette=new Map()', 'function drawRoute('),`(()=>{setTrack(0,forestCourse);relief();const meshes=[makeRoad(),barriers(),landscape()];return {meshes,uploads}})()`].join('\n'));
assert.equal(run.meshes.length,3);for(const [i,mesh] of run.meshes.entries()){assert(mesh.count>0,'道路、护栏和场景均有几何');assert(run.uploads[i].every(Number.isFinite),'网格顶点必须有限');assert(mesh.count<1e6,'试点几何数量应有界');}
console.log('通过：单程道路、护栏与森林场景真实网格生成');
