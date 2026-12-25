// 变更前六景观 R1 的护栏与地标缓冲区哈希；全程使用隔离的 WebGL 桩。
const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('assert').strict;
const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function p(a,b){let i=h.indexOf(a),j=h.indexOf(b,i+1);assert(i>=0&&j>i);return h.slice(i,j)}
const run=vm.runInNewContext([p('const PI=','// AUDIO AND MESH'),p('const courseCatalog=','// ENGINE'),`const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){globalThis.last=Array.from(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,p('const palette=new Map()','function drawRoute('),`(seed=>{const c=generateCourse(seed);setTrack(0,c);relief();barriers();return new Float32Array(globalThis.last)})`].join('\n'));
for(const [seed,expected] of [
 [1,'d99333a5dcec48270ae60314df483092fd6e4e90df1133fbe028d05909ce08eb'],[4,'a654f504286c3d285ad201d5901a285342618f96551fb86b7515a39a3ca03521'],
 [17,'a0b20cfe53af54066320ada6e0b80a8426e8fbf58d616ee63292556a9855d5c3'],[16,'7beab6208987b2be1465a9fd8aca512308d99c52dc6a462321c980a2bca54da5'],
 [48,'85af76a70c6c1b0703734ff9ac376a6148a24e47633743cdfe57285a640ad16e'],[8,'766f5c99f5312cb0f63c836aeaca821035394c50387199ae42ce29b9d199d159']]){
 const vertices=run(seed),actual=crypto.createHash('sha256').update(Buffer.from(vertices.buffer)).digest('hex');assert.equal(actual,expected,'R1 '+seed+' 几何缓冲区须保持不变');
}
console.log('通过：六景观 R1 护栏及地标几何与变更前一致');
