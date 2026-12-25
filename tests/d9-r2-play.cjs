// R2 在合成 WebGL 和真实物理中完成完整单圈；不访问云端或玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function p(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const core=[p('const PI=','// AUDIO AND MESH'),p('const courseCatalog=','// ENGINE')];
const mesh=vm.runInNewContext([...core,`const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){globalThis.last=Array.from(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,p('const palette=new Map()','function drawRoute('),`(style=>{setTrack(0,generateCourseV2(42,style));relief();const out=[];for(const fn of [makeRoad,barriers,landscape]){const m=fn();out.push({count:m.count,finite:last.every(Number.isFinite)})}return out})`].join('\n'));
function drive(style,rule){
 setTrack(0,generateCourseV2(42,style));selections.set(course.id,'clear');cup=null;dailyRun=null;selected=0;difficulty=1;keys.clear();held.clear();resetRace(true,rule);phase='race';
 while(!hero.finish&&elapsed<180){keys.add('nitro');simulate(1/120)}
 return {time:hero.finish,d:hero.d,L,valid:validTrial({time:hero.finish,samples:trace}),count:trace.length,rule:activeTrialRule};
}
const run=vm.runInNewContext([...core,p('function steerTap(','function release('),'('+drive+')'].join('\n'));
for(const style of ['H','T','M']){for(const m of mesh(style)){assert(m.count>0&&m.count<1000000&&m.finite,'真实地图网格应有界且无非有限值')}for(const rule of [1,2]){const r=run(style,rule);assert(r.time>0&&r.d>=r.L&&r.valid,'真实物理应可从起点完成合法单圈');assert.equal(r.rule,rule);assert.equal(r.count,r.L/3+1)}}
console.log('通过：三风格道路/护栏/场景网格及新旧计时规则连续单圈');
