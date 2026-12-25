// 海湾试点的遮蔽渐变、几何净空、固定路线接入与旧物理隔离。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),{execFileSync}=require('child_process');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const before=execFileSync('git',['show','76d381e:overdrive.html'],{encoding:'utf8'});
function part(s,a,b){if(a==='const courseCatalog='&&!s.includes(a))a='const courses=';const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)}
assert(html.includes('function bayPassage('),'海湾应提供专属隧道几何');
assert(html.includes('function bayTunnelExposure('),'海湾洞口应提供连续亮度渐变');
const build=vm.runInNewContext([part(html,'const PI=','// AUDIO AND MESH'),part(html,'const courseCatalog=','// ENGINE'),`const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){globalThis.last=Array.from(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part(html,'const palette=new Map()', 'function drawRoute('),`(()=>{setTrack(1);relief();const old=JSON.stringify({track,pads,bends});const samples=Array.from({length:101},(_,i)=>{const d=L*(.54+i*.0012);return {d,shelter:shelterAt(d),exposure:bayTunnelExposure(d)}});bayPassage(.56,.64);upload(true);const tunnel=last;landmarks();upload(true);const scene=last;return {samples,tunnel,scene,old,after:JSON.stringify({track,pads,bends}),center:track.filter((_,i)=>i%3===0).map(({p,r,u})=>({p,r,u})),L}})()`].join('\n'));
assert.equal(build.old,build.after,'生成几何不能改变地图或驾驶数据');assert(build.tunnel.length>0&&build.tunnel.every(Number.isFinite));
assert(build.samples[0].exposure===1&&build.samples.at(-1).exposure===1,'洞口外亮度不变');assert(build.samples.some(s=>s.shelter>.99&&s.exposure>1),'洞内遮蔽和曝光生效');
for(let i=1;i<build.samples.length;i++)assert(Math.abs(build.samples[i].exposure-build.samples[i-1].exposure)<.04,'亮度须连续平滑变化');
let close=0;for(let i=0;i<build.tunnel.length;i+=13){const p=build.tunnel.slice(i,i+3);let nearest=null,dist=Infinity;for(const t of build.center){const d=Math.hypot(p[0]-t.p[0],p[2]-t.p[2]);if(d<dist){dist=d;nearest=t}}const rel=p.map((x,j)=>x-nearest.p[j]),x=rel.reduce((a,v,j)=>a+v*nearest.r[j],0),y=rel.reduce((a,v,j)=>a+v*nearest.u[j],0);if(Math.abs(x)<10.3&&y>-.5&&y<5.5)close++}assert.equal(close,0,'隧道顶点不得侵入行车净空');
assert(build.scene.some((v,i)=>i%13===12&&v===13),'海湾场景必须实际包含专用隧道材质');
const isolation=vm.runInNewContext([part(html,'const PI=','// AUDIO AND MESH'),part(html,'const courseCatalog=','// ENGINE'),`(()=>{setTrack(0);const port=bayTunnelExposure(L*.6);setTrack(2);const ice=bayTunnelExposure(L*.6);setTrack(1,generateCourse(4));const random=bayTunnelExposure(L*.6),randomCover=shelterAt(L*.6);setTrack(0,forestCourse);return {port,ice,random,randomCover,forest:bayTunnelExposure(L*.65)}})()`].join('\n'));
for(const key of ['port','ice','random','forest'])assert.equal(isolation[key],1,key+' 不能继承海湾亮度');assert.equal(isolation.randomCover,0,'海湾主题 R1 保持原有无隧道');
function drive(){setTrack(1);selections.set(course.id,'rain');selected=0;difficulty=1;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'race');phase='race';for(let i=0;i<2000;i++)simulate(1/120);return JSON.stringify({hero,cars,elapsed,rank,weather,charge,drive,lapTimes})}
function engine(s){return vm.runInNewContext([part(s,'const PI=','// AUDIO AND MESH'),part(s,'const courseCatalog=','// ENGINE'),part(s,'function steerTap(','function release('),'('+drive+')'].join('\n'))}
assert.equal(engine(html)(),engine(before)(),'海湾雨天物理与上线版本须完全一致');
console.log('通过：海湾隧道平滑遮蔽、行车净空、场景接入与物理隔离');
