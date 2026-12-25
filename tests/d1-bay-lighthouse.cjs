// 真实场景几何，隔离 WebGL；净空只验证顶点，画面可辨性需浏览器实测。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('function bayLighthouse('),'应存在落日海湾灯塔几何');
const result=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part('const palette=new Map()', 'function drawRoute('),`(()=>{setTrack(1);relief();const before=JSON.stringify({track,pads,bends});bayLighthouse();upload(true);const light=uploads.pop(),after=JSON.stringify({track,pads,bends});landmarks();upload(true);const all=uploads.pop();const t=at(L*.84),eye=point(t,0,3.6,-10),forward=unit(sub(point(at(L*.84+12),0,.52),eye)),right=unit(cross(t.u,forward)),up=cross(forward,right);return {light,all,before,after,centerline:track.filter((_,i)=>i%5===0).map(t=>t.p),base:at(L*.89),view:{eye,forward,right,up},length:L}})()`].join('\n'));
assert.equal(result.before,result.after,'灯塔不得改变赛道或玩法数据');assert(result.light.length>0&&result.light.every(Number.isFinite));
const colors=data=>{let s=new Set;for(let i=0;i<data.length;i+=13)s.add(data.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','));return s};
// 用灯室色求实际几何中心，近似 402×776 竖屏静止跟车相机的视锥。
const lit=[];for(let i=0;i<result.light.length;i+=13)if(result.light.slice(i+6,i+9).map(x=>Math.round(x*255)).join(',')==='255,243,173')lit.push(result.light.slice(i,i+3));
assert(lit.length,'灯室应存在');const center=[0,1,2].map(j=>lit.reduce((sum,p)=>sum+p[j],0)/lit.length),v=center.map((x,j)=>x-result.view.eye[j]);
const dot=(a,b)=>a.reduce((sum,x,j)=>sum+x*b[j],0),depth=dot(v,result.view.forward);
assert(depth>0&&depth<395&&Math.abs(dot(v,result.view.right)/depth)<402/(2*776*.73)&&Math.abs(dot(v,result.view.up)/depth)<1/(2*.73),'灯室应进入末弯竖屏跟车视锥（不证明无遮挡）');
const c=colors(result.light),actual=colors(result.all);for(const color of ['245,223,192','201,83,67','255,243,173']){assert(c.has(color),'灯塔应有塔身、色带及灯室');assert(actual.has(color),'灯塔必须接入固定海湾场景')}
let nearest=Infinity,top=-Infinity;for(let i=0;i<result.light.length;i+=13){const [x,y,z]=result.light.slice(i,i+3);top=Math.max(top,y-result.base.p[1]);for(const p of result.centerline)nearest=Math.min(nearest,Math.hypot(x-p[0],z-p[2]))}
assert(nearest>15,'灯塔须远离全赛道中心线');assert(top>20,'灯塔应高于道路便于辨认');assert(result.light.length/13<5000,'地标网格数量应有界');
console.log('通过：落日海湾灯塔场景接入、几何净空和玩法数据隔离');
