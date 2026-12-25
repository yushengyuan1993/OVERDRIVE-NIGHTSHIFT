// 场景事件使用真实轨道数据：独立种子、行车空间、进程窗口与减少动态效果。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('function scenicEventSpec('),'应有独立的场景事件选址');
assert(html.includes('function scenicEventPose('),'应按赛程确定事件状态');
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function relief(){','function beam('),part('function scenicEventSpec(', '// SCENIC EVENT END'),`({select:(i,g)=>{setTrack(i,g);relief();return scenicEventSpec()},pose:scenicEventPose,generateCourse,track:()=>track,at,point})`].join('\n'));
for(const [i,type] of [[0,'train'],[1,'whales']]){
 const e=api.select(i);assert(e&&e.kind===type,'固定路线应有事件');assert.equal(JSON.stringify(e),JSON.stringify(api.select(i)),'独立种子与轨道决定事件');
 let visibleSamples=0;
 for(let delta=20;delta<=180;delta+=20){const a=api.at(e.distance-delta),target=api.point(api.at(e.distance-delta+15),0,.52),eye=api.point(a,0,3.36,-8.35);const f=target.map((v,k)=>v-eye[k]),n=Math.hypot(...f),forward=f.map(v=>v/n),right=[forward[2],0,-forward[0]],rn=Math.hypot(...right),r=right.map(v=>v/rn),offset=api.pose(e,e.distance-delta,e.length,false).offset,rel=e.center.map((v,k)=>v+offset[k]-eye[k]),z=rel.reduce((v,x,k)=>v+x*forward[k],0),x=rel.reduce((v,x,k)=>v+x*r[k],0);if(z>10&&Math.abs(x/z)<.30)visibleSamples++}
 assert(visibleSamples>=3,'竖屏跟车近似下应有至少 60 米的可见窗口');
 const dot=(a,b)=>a.reduce((v,x,k)=>v+x*b[k],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>{const n=Math.hypot(...a);return a.map(v=>v/n)};
 for(const reduced of [false,true]){let span=0,longest=0;for(let delta=190;delta>=-35;delta-=2){const a=api.at(e.distance-delta),eye=api.point(a,0,3.6,-10),target=api.point(api.at(e.distance-delta+12),0,.52),f=unit(target.map((v,k)=>v-eye[k])),sky=unit(a.u.map((v,k)=>[0,1,0][k]*.3+v*.7)),right=unit(cross(sky,f)),up=cross(f,right),pose=api.pose(e,e.distance-delta,e.length,reduced),rel=e.center.map((v,k)=>v+pose.offset[k]-eye[k]),z=dot(rel,f);if(pose.opacity>.3&&z>10&&Math.abs(dot(rel,right)/z)<.31&&Math.abs(dot(rel,up)/z)<.60){span+=2;longest=Math.max(longest,span)}else span=0}assert(longest>=60,`${type} reduced=${reduced} 可见窗口=${longest}m，要求至少 60 米`)}

 for(const p of api.track().filter((_,j)=>j%6===0))assert(Math.hypot(p.p[0]-e.center[0],p.p[2]-e.center[2])>=e.clearance,'事件的整个活动范围不得接近其他赛道');
 const before=api.pose(e,e.distance-210,e.length,false),active=api.pose(e,e.distance-110,e.length,false),after=api.pose(e,e.distance+45,e.length,false);
 assert.equal(before.visible,false);assert.equal(active.visible,true);assert.equal(after.visible,false);
 const edge=api.pose(e,e.distance-184,e.length,false),inner=api.pose(e,e.distance-130,e.length,false);assert(edge.opacity>0&&edge.opacity<inner.opacity&&inner.opacity===1,'进入窗口应平滑淡入');
 const tail=api.pose(e,e.distance-91,e.length,true),mid=api.pose(e,e.distance-110,e.length,true);assert(tail.opacity>0&&tail.opacity<mid.opacity&&mid.opacity===1,'减少动态效果时也应平滑淡出');
 const a=api.pose(e,e.distance-150,e.length,false),b=api.pose(e,e.distance-110,e.length,false);assert.notDeepEqual(a.offset,b.offset,'事件应随里程推进');
 assert.deepEqual(api.pose(e,e.distance-150,e.length,true).offset,api.pose(e,e.distance-110,e.length,true).offset,'减少动态效果时保持静止');
 assert.deepEqual(api.pose(e,e.distance-110,e.length,false),api.pose(e,e.distance-110+e.length,e.length,false),'每圈进程一致');
 assert.equal(api.pose(e,e.distance-110,e.length,false,1).visible,false,'浓雾时禁止绘制不清晰事件');
}
assert.equal(api.select(0,api.generateCourse(1)),null,'随机图不能继承固定图事件');assert.equal(api.select(2),null,'未实施的场景不可出现事件');
console.log('通过：夜港列车与海湾鲸群独立选址、净空、进程窗口与减少动态效果');
// 几何和资源生命周期走生产函数与 WebGL 桩；不加载浏览器或访问存档。
assert(html.includes('function buildScenicEvent('),'事件需生成可绘制网格');
const meshApi=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){globalThis.last=Array.from(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part('const palette=new Map()','function drawRoute('),`({build:i=>{setTrack(i);relief();const e=scenicEventSpec(),mesh=buildScenicEvent(e);return {e,mesh,vertices:last,points:track.filter((_,j)=>j%6===0).map(x=>x.p)}}})`].join('\n'));
for(const i of [0,1]){const {e,mesh,vertices,points}=meshApi.build(i);assert(mesh.count>0&&mesh.count<6000&&vertices.every(Number.isFinite));for(let j=0;j<vertices.length;j+=13){const x=vertices[j],z=vertices[j+2];for(const sign of [-1,1]){const X=x+sign*16*e.forward[0],Z=z+sign*16*e.forward[2];assert(points.every(p=>Math.hypot(p[0]-X,p[2]-Z)>=10.5),'事件运动包围范围不能侵入道路')}}}
assert(html.includes('scenicEvent?.mesh'),'切图时必须释放旧事件网格');
console.log('通过：事件网格有限、运动净空及切图资源释放接线');
// 切图实际函数以桩验证销毁旧资源并对非试点图停止创建事件。
const lifecycle=vm.runInNewContext([`let scenicEvent={mesh:{vao:'oldVao',buf:'oldBuffer'}},road=null,rails=null,buildings=null,course=null,cup=null,stars=[],recent=[],courseIndex=0,track=[],L=1,data;const deleted=[],gl={deleteVertexArray:v=>deleted.push(v),deleteBuffer:v=>deleted.push(v)};const Float32Array=globalThis.Float32Array;const setTrack=()=>{course={name:'stub'}},relief=()=>{},makeRoad=()=>({vao:'road',buf:'roadB'}),barriers=()=>({vao:'rails',buf:'railsB'}),landscape=()=>({vao:'buildings',buf:'buildingsB'}),scenicEventSpec=()=>null,buildScenicEvent=()=>{throw Error('should not create')},scene={setAttribute(){}},$=()=>({style:{setProperty(){}},replaceChildren(){},set hidden(v){},set textContent(v){}}),blue='',showRouteLabel=()=>{},courses=[],path2D=[],drawRoute=()=>{},readRecord=()=>{},trialRuleFor=()=>1,dailyRun=null;`,part('function loadCourse(', '// 只在第一次需要'),`(()=>{loadCourse(0);return {deleted,scenicEvent}})()`].join('\n'));
assert.deepEqual(Array.from(lifecycle.deleted),['oldVao','oldBuffer']);assert.equal(lifecycle.scenicEvent,null);
// 同样输入下两个试点固定地图的轨道和驾驶物理与上线基线完全一致。
const cp=require('child_process'),base=cp.execFileSync('git',['show','a2659f5:overdrive.html'],{encoding:'utf8'});
function extract(s,a,b){if(a==='const courseCatalog='&&!s.includes(a))a='const courses=';const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i);return s.slice(i,j)}
function drive(i){setTrack(i);relief();selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'race');phase='race';for(let j=0;j<900;j++)simulate(1/120);return JSON.stringify({track,pads,bends,hero,cars,elapsed,weather,drive})}
function engine(s){return vm.runInNewContext([extract(s,'const PI=','// AUDIO AND MESH'),extract(s,'const courseCatalog=','// ENGINE'),extract(s,'function relief(){','function beam('),extract(s,'function steerTap(','function release('),'('+drive+')'].join('\n'))}
const before=engine(base),after=engine(html);for(const i of [0,1])assert.equal(after(i),before(i),'事件不可改变轨道或物理');
console.log('通过：真实切图函数资源释放和两条路线轨道/物理基线');
// 通过真实 drawScenery 和 GL 桩验证半透明事件先写深度、再混合并恢复状态。
const rendering=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('function scenicEventPose(', '// SCENIC EVENT END'),`const calls=[],gl={TRIANGLES:4,BLEND:1,SRC_ALPHA:2,ONE_MINUS_SRC_ALPHA:3,EQUAL:4,LESS:5,uniform3fv(){},uniformMatrix3fv(){},bindVertexArray(){},drawArrays(){calls.push('draw')},colorMask:(...x)=>calls.push('color:'+x[0]),depthMask:x=>calls.push('depth:'+x),depthFunc:x=>calls.push('func:'+x),enable:()=>calls.push('blend:on'),disable:()=>calls.push('blend:off'),blendFunc(){},uniform1f:(u,x)=>calls.push(u===1?'tint:'+x:'alpha:'+x)},city={u:{origin:0,axes:0,eventOpacity:0,eventTint:1}},I=[1,0,0,0,1,0,0,0,1],rails={vao:1,count:0,parts:[]},buildings={vao:2,count:0,parts:[]},cam={ex:1,ey:1},scenicEvent={distance:0,length:2000,forward:[0,0,1],travel:24,mesh:{vao:3,count:6}},hero={d:1822.5},L=2000,reduced={matches:false},weather={fog:0},phase='race';`,part('function drawMesh(', 'const spots='),`(()=>{drawScenery([0,0,0],I);let result=calls.slice();calls.length=0;weather.fog=1;drawScenery([0,0,0],I);return {result,fog:calls}})()`].join('\n'));
assert.deepEqual(Array.from(rendering.result),['tint:1','color:false','depth:true','draw','color:true','func:4','depth:false','blend:on','alpha:0.5','draw','alpha:1','tint:0','blend:off','depth:true','func:5']);
assert(!rendering.fog.includes('draw'),'浓雾事件不可绘制');
console.log('通过：透明事件深度预通道、混合及 GL 状态恢复');
