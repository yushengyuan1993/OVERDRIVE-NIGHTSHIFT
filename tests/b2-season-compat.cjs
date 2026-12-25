// 新路线不可改变既有三站、六站锦标赛索引和旧 R1 校验。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const stage=part('const stageIndex=', 'const completeCup=');
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),stage,`({indices:size=>Array.from({length:size},(_,i)=>stageIndex({start:5,size},i)),r1:clearRoute})`].join('\n'));
assert.equal(api.indices(3).join(','),'5,1,3');assert.equal(api.indices(6).join(','),'5,0,1,2,3,4');
assert.equal(api.r1(Array.from({length:2800},()=>({p:[0,0,0],k:0})),[]),false,'R1 原有长度上限不能放宽');
console.log('通过：旧三站/六站顺序与 R1 校验边界');
