const $=id=>document.getElementById(id),app=$('app'),scene=$('scene'),hud=$('hud'),ctx=hud.getContext('2d');
// 旧版内核没有尺寸容器时保留普通屏幕断点和原生全屏。
const canRotate=window.CSS?.supports('container-type:size')&&CSS.supports('width:1cqw');
if(!canRotate){
 const sheet=document.querySelector('style');
 sheet.textContent=sheet.textContent.replace(/@container ([^{]+)/g,(_,query)=>
   '@media '+query.replace(/\(\(([^{}]*?)\)\)/g,'($1)').replace(/ or /g,',')).replace(/(\d)cq([wh])/g,'$1v$2');
}
const PI=Math.PI,TAU=PI*2,{min,max,abs,sin,cos,sqrt,floor}=Math;
const clamp=(x,a=0,b=1)=>max(a,min(b,x)),mix=(x,y,t)=>x*(1-t)+y*t;
const mod=(x,m)=>((x%m)+m)%m;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const mv=(a,b,k)=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(Math.hypot(...a)||1)),lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const UP=[0,1,0],AX=[1,0,0],AZ=[0,0,1],ORIGIN=[0,0,0];
function random(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
