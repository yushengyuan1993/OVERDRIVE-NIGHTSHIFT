// 固定冰原预告与峡谷地貌，隔离 WebGL；连续三角面和实车视野仍需浏览器验证。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),cp=require('child_process');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8'),base=cp.execFileSync('git',['show','9420bc5:overdrive.html'],{encoding:'utf8'});
function part(s,a,b){if(a==='const courseCatalog='&&!s.includes(a))a='const courses=';const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)}
assert(html.includes('function iceWarning('),'应提供冰湖路段预告');assert(html.includes('function mesaContours('),'应提供峡谷空间轮廓');
const api=vm.runInNewContext([part(html,'const PI=','// AUDIO AND MESH'),part(html,'const courseCatalog=','// ENGINE'),`const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){globalThis.last=Array.from(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part(html,'const palette=new Map()', 'function drawRoute('),`({build(index){setTrack(index);relief();const before=JSON.stringify({track,pads,bends,sections});if(index===2)iceWarning();else mesaContours();upload(true);const vertices=last;landmarks();upload(true);return {vertices,scene:last,before,after:JSON.stringify({track,pads,bends,sections}),anchors:index===2?[870,906].flatMap(d=>[-1,1].map(side=>point(at(d),side*11.45,3,-.15))):[570,690,810].flatMap((d,i)=>[-1,1].map(side=>point(at(d),side*(i===1?23:35),-6))),points:track.filter((_,i)=>i%3===0).map(({p,r,u})=>({p,r,u})),length:L}},data(index){setTrack(index);return {length:L,sections}}})`].join('\n'));
for(const index of [2,3]){
 const r=api.build(index);assert.equal(r.before,r.after,'地标不能改变赛道数据');assert(r.vertices.length>0&&r.vertices.every(Number.isFinite));assert(r.vertices.length/13<5000,'新增网格量应受限');
 let intrusive=0;for(let i=0;i<r.vertices.length;i+=13){const p=r.vertices.slice(i,i+3);let nearest=null,dist=Infinity;for(const t of r.points){const d=Math.hypot(p[0]-t.p[0],p[2]-t.p[2]);if(d<dist){dist=d;nearest=t}}const v=p.map((x,j)=>x-nearest.p[j]),x=v.reduce((sum,n,j)=>sum+n*nearest.r[j],0),y=v.reduce((sum,n,j)=>sum+n*nearest.u[j],0);if(Math.abs(x)<10.1&&y>-.5&&y<5.5)intrusive++}
 assert.equal(intrusive,0,'新增地标顶点不得侵入任一段行车净空');
 const palette=a=>{const set=new Set();for(let i=0;i<a.length;i+=13)set.add(a.slice(i+6,i+9).map(v=>Math.round(v*255)).join(','));return set};
 const color=index===2?'80,190,210':'165,87,61';assert(palette(r.vertices).has(color));assert(palette(r.scene).has(color),'必须接入对应固定地图');
 const matching=[];for(let i=0;i<r.vertices.length;i+=13)if(r.vertices.slice(i+6,i+9).map(v=>Math.round(v*255)).join(',')===color)matching.push(r.vertices.slice(i,i+3));
 for(const anchor of r.anchors)assert(Math.min(...matching.map(v=>Math.hypot(...v.map((x,j)=>x-anchor[j]))))<(index===2?.6:.01),index===2?'冰湖两侧预告应在路段前正确位置':'峡谷应按 35→23→35 m 收放');
}
assert.equal(api.data(2).sections[0][0],942,'冰面提示必须关联实际路段');
function sample(index){setTrack(index);selections.set(course.id,index===2?'snow':'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'race');phase='race';for(let i=0;i<1600;i++)simulate(1/120);return JSON.stringify({hero,cars,elapsed,rank,weather,charge,drive,lapTimes})}
function engine(s){return vm.runInNewContext([part(s,'const PI=','// AUDIO AND MESH'),part(s,'const courseCatalog=','// ENGINE'),part(s,'function steerTap(','function release('),'('+sample+')'].join('\n'))}
for(const i of [2,3])assert.equal(engine(html)(i),engine(base)(i),'固定输入物理必须与发布基线一致');
console.log('通过：冰湖预告、峡谷轮廓、采样净空及原驾驶物理隔离');
