// 阿勒泰雪林场景落地校验：雪松树干的树根与终点木屋墙底应贴合路侧雪面局部高度 y=-3，不悬空。
'use strict';
const assert=require('assert').strict,fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 part('const PI=','// AUDIO AND MESH'),
 part('const courseCatalog=','// ENGINE').replace('const point=','var point='),
 `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,
 part('const palette=new Map()','function drawRoute(').replace('const block=','var block='),
 `(()=>{
   setTrack(0,getCourseById('altay-snowforest'));
   const snowYs=[],blocks=[],localYs=[],pointYs=[];
   const origPoint=point,origQuad=quad,origBlock=block;
   point=function(a,x=0,y=0,z=0){if(record){localYs.push(y);pointYs.push(y)}return origPoint(a,x,y,z)};
   let record=false;
   quad=function(a,b,c,d,color,...rest){if(color==='#b9d5df')snowYs.push(1);return origQuad(a,b,c,d,color,...rest)};
   block=function(a,x,y,z,w,h,d,col,e){blocks.push({x,y,z,w,h,d,col,bottom:y-h/2});return origBlock(a,x,y,z,w,h,d,col,e)};
   record=true;landscape();record=false;barriers();
   point=origPoint;quad=origQuad;block=origBlock;
   const planeYs=[].concat(...snowYs);
   const trunks=blocks.filter(b=>b.col==='#5a5046');
   const cabins=blocks.filter(b=>b.col==='#735844');
   const windows=blocks.filter(b=>b.col==='#ffe0a5');
   return {snowQuads:snowYs.length,snowPlaneY:localYs.includes(-3)?-3:null,
     trunks:trunks.length,cabins:cabins.length,windows:windows.length,
     trunkBottom:trunks.length?Math.min(...trunks.map(b=>b.bottom)):null,
     cabinBottom:cabins.length?Math.min(...cabins.map(b=>b.bottom)):null,
     trunkGap:trunks.length?Math.max(...trunks.map(b=>Math.abs(b.bottom+3))):null,
     cabinGap:cabins.length?Math.max(...cabins.map(b=>Math.abs(b.bottom+3))):null};
 })()`
].join('\n'));
console.log('GROUNDING',JSON.stringify(api));
assert(api.snowQuads>0&&api.snowPlaneY===-3,'路侧雪面应位于局部 y=-3');
assert(api.trunks>=20&&api.cabins===5&&api.windows===5,'雪松与终点木屋数量应符合设计');
assert(api.trunkGap<=.01,'雪松树干底部应贴合雪面，不得悬空（实际间隙 '+api.trunkGap+'）');
assert(api.cabinGap<=.01,'终点木屋墙底应贴合雪面，不得悬空（实际间隙 '+api.cabinGap+'）');
console.log('通过：阿勒泰雪松/木屋贴合雪面',JSON.stringify(api));
