// 用真实网格数据验证瀑布与湖面位于可见高度并避开车道；画面辨识仍须浏览器复验。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const result=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part('const palette=new Map()', 'function drawRoute('),`(()=>{setTrack(0,forestCourse);forestLandmarks();upload(true);const landmarks=uploads.pop();forestLandscape();const landscape=uploads.pop();return {landmarks,landscape,fall:at(L*.49),lake:at(L*.91),centerline:track.filter((_,i)=>i%5===0).map(({p},i)=>({p,d:i*5})),length:L}})()`].join('\n'));
function vertices(data,hex){const color=[(hex>>16&255)/255,(hex>>8&255)/255,(hex&255)/255],out=[];for(let i=0;i<data.length;i+=13)if(color.every((v,j)=>Math.abs(data[i+6+j]-v)<1e-5))out.push(data.slice(i,i+3));return out}
function local(p,a,axis){return p.reduce((v,x,i)=>v+(x-a.p[i])*a[axis][i],0)}
const falls=vertices(result.landmarks,0x5abdeb);assert(falls.length>0,'瀑布网格存在');
assert(falls.some(p=>{let x=local(p,result.fall,'r');return x>11&&x<30}),'瀑布应靠近可见视野且位于护栏外');
const firstSpanR=Math.abs(local(falls[1],result.fall,'r')-local(falls[0],result.fall,'r')),firstSpanF=Math.abs(local(falls[1],result.fall,'f')-local(falls[0],result.fall,'f'));
assert(firstSpanR>1.5&&firstSpanF<.01,'瀑布顶部展开方向应横向朝向来车');
const lake=vertices(result.landscape,0x38758b);assert(lake.length>=6,'湖面网格存在');
assert(lake.some(p=>local(p,result.lake,'u')>=-4),'湖面应接近道路高度，不能完全沉在道路下方');
assert(lake.every(p=>local(p,result.lake,'r')>10.5),'湖面不得侵入道路');
const roofs=vertices(result.landmarks,0xc46642);assert(roofs.length>=15,'湖畔小镇应有多座有色屋顶，便于区分建筑');
const towers=vertices(result.landmarks,0xd8c395);assert(towers.length>=24,'大坝应有可辨识的高塔与顶部横梁');
let intrusions=0;for(const data of [result.landmarks,result.landscape])for(let i=0;i<data.length;i+=13){
 const x=data[i],y=data[i+1],z=data[i+2];let best=Infinity,nearest=null;
 for(const c of result.centerline){const d=Math.hypot(x-c.p[0],z-c.p[2]);if(d<best){best=d;nearest=c}}
 if(best<10.5&&nearest.d>=10&&nearest.d<=result.length-10&&y-nearest.p[1]>-1&&y-nearest.p[1]<5.5)intrusions++;
}
assert.equal(intrusions,0,'地标顶点不得侵入道路行车净空');
console.log('通过：瀑布、湖面、大坝、小镇几何及道路净空');
