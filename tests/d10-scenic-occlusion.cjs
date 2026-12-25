const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path'),h=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){let i=h.indexOf(a),j=h.indexOf(b,i+1);if(i<0||j<i)throw Error(a);return h.slice(i,j)}
const ctx=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`let last;const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){last=new Float32Array(a)},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,part('const palette=new Map()','function drawRoute('),`({scene:i=>{setTrack(i);relief();const rail=barriers(),rv=last;const land=landscape(),lv=last;return {rail,rv,land,lv,L}},at,point,spec:scenicEventSpec,pose:scenicEventPose})`].join('\n'));
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>{const n=Math.hypot(...a);return a.map(v=>v/n)};
function blocked(eye,target,mesh,arr){const dir=sub(target,eye);for(const block of mesh.parts){let tmin=0,tmax=1;for(let axis=0;axis<3;axis++){if(Math.abs(dir[axis])<1e-9){if(eye[axis]<block.lo[axis]||eye[axis]>block.hi[axis]){tmin=2;break}}else{let x=(block.lo[axis]-eye[axis])/dir[axis],y=(block.hi[axis]-eye[axis])/dir[axis];if(x>y)[x,y]=[y,x];tmin=Math.max(tmin,x);tmax=Math.min(tmax,y);if(tmin>tmax)break}}if(tmin>tmax||tmin>=1)continue;const end=Math.min(block.first+1080,mesh.count)*13;for(let i=block.first*13;i+38<end;i+=39){let A=[arr[i],arr[i+1],arr[i+2]],B=[arr[i+13],arr[i+14],arr[i+15]],C=[arr[i+26],arr[i+27],arr[i+28]],e1=sub(B,A),e2=sub(C,A),p=cross(dir,e2),det=dot(e1,p);if(Math.abs(det)<1e-8)continue;let inv=1/det,s=sub(eye,A),u=dot(s,p)*inv;if(u<0||u>1)continue;let q=cross(s,e1),v=dot(dir,q)*inv;if(v<0||u+v>1)continue;let t=dot(e2,q)*inv;if(t>.001&&t<.999)return true;}}return false}
// 使用生产网格三角面和深度射线，验证事件中心相对于现有建筑及护栏有未遮挡窗口。
for(const k of [0,1]){
 const scene=ctx.scene(k),e=ctx.spec();let clear=0;
 for(const gap of [150,130,110,90]){
   const frame=ctx.at(e.distance-gap),eye=ctx.point(frame,0,3.6,-10),target=ctx.point(ctx.at(e.distance-gap+12),0,.52),f=unit(sub(target,eye)),sky=unit(frame.u.map((v,i)=>[0,1,0][i]*.3+v*.7)),r=unit(cross(sky,f)),u=cross(f,r);
   const p=ctx.pose(e,e.distance-gap,scene.L,false),pos=e.center.map((v,i)=>v+p.offset[i]),rel=sub(pos,eye),z=dot(rel,f),x=dot(rel,r)/z,y=dot(rel,u)/z;
   if(p.opacity>.3&&z>10&&Math.abs(x)<.31&&Math.abs(y)<.60&&!blocked(eye,pos,scene.rail,scene.rv)&&!blocked(eye,pos,scene.land,scene.lv))clear++;
 }
 assert(clear>=2,`${e.kind} 至少两个采样点应穿过真实场景网格并位于竖屏视野`);
}
console.log('通过：列车与鲸群在真实场景网格中的遮挡射线回归');
