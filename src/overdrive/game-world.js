// WORLD GEOMETRY
const palette=new Map(),I=[...AX,...UP,...AZ];
function rgb(hex){
 if(!palette.has(hex)){
   const n=parseInt(hex.slice(1),16);
   palette.set(hex,[(n>>16)/255,((n>>8)&255)/255,(n&255)/255]);
 }
 return palette.get(hex);
}
// 直接写入交错顶点缓冲，切关时避免构造数百万个普通数组元素再复制。
let data=new Float32Array(65536),cursor=0;
function vertex(p,n,col,e,uv,kind){
 data[cursor++]=p[0];data[cursor++]=p[1];data[cursor++]=p[2];
 data[cursor++]=n[0];data[cursor++]=n[1];data[cursor++]=n[2];
 data[cursor++]=col[0];data[cursor++]=col[1];data[cursor++]=col[2];data[cursor++]=e;
 data[cursor++]=uv[0];data[cursor++]=uv[1];data[cursor++]=kind;
}
function tri(a,b,c,t,e=0,kind=0,u=[0,0],v=[0,0],w=[0,0]){
 const col=rgb(t),N=unit(cross(sub(b,a),sub(c,a)));
 if(cursor+39>data.length){
   const larger=new Float32Array(data.length*2);larger.set(data);data=larger;
 }
 vertex(a,N,col,e,u,kind);vertex(b,N,col,e,v,kind);vertex(c,N,col,e,w,kind);
}
function quad(a,b,c,d,color,lit=0,kind=0,uv=[0,0,1,1]){
 const [x,y,X,Y]=uv,A=[x,y],B=[X,y],C=[X,Y],D=[x,Y];
 tri(a,b,c,color,lit,kind,A,B,C);tri(a,c,d,color,lit,kind,A,C,D);
}
function upload(batched=false){
 const vao=gl.createVertexArray(),buf=gl.createBuffer();gl.bindVertexArray(vao);
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,cursor),gl.STATIC_DRAW);
 let offset=0;[3,3,4,2,1].forEach((n,i)=>{
   gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,52,offset*4);offset+=n;
 });
 gl.bindVertexArray(null);
 const count=cursor/13,parts=[];
 // 护栏和地貌的三角形按空间顺序生成，分段预计算包围盒，供主视角和倒影各自剔除。
 if(batched)for(let first=0;first<count;first+=1080){
   const end=min(count,first+1080),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
   for(let i=first*13;i<end*13;i+=13){
     // 风机、飞车和喷发碎片由顶点着色器移动，包围盒需要覆盖整个运动范围。
     const type=data[i+12],margin=type===9?62:type===10?53:type===11?39:0;
     for(let j=0;j<3;j++){
       lo[j]=min(lo[j],data[i+j]-margin);hi[j]=max(hi[j],data[i+j]+margin);
     }
   }
   parts.push({first,lo,hi});
 }
 cursor=0;return {vao,buf,count,parts};
}
// BLOCKS
function box(center,side,up,front,col,e=0,kind=0){
 const p=(x,y,z)=>mv(mv(mv(center,side,x),up,y),front,z);
 const a=p(-1,-1,-1),b=p(1,-1,-1),c=p(1,-1,1),d=p(-1,-1,1);
 const A=p(-1,1,-1),B=p(1,1,-1),C=p(1,1,1),D=p(-1,1,1);
 const h=Math.hypot(...up)*2,w=Math.hypot(...side)*2,z=Math.hypot(...front)*2;
 const s=[0,0,w,h],t=[.1,0,.1+z,h];
 quad(a,b,B,A,col,e,kind,s);quad(b,c,C,B,col,e,kind,t);
 quad(c,d,D,C,col,e,kind,s);quad(d,a,A,D,col,e,kind,t);
 quad(A,B,C,D,kind?'#152338':col,e);if(!kind)quad(d,c,b,a,col,e);
}
const block=(a,x,y,z,w,h,d,col,e=0)=>box(point(a,x,y,z),mul(a.r,w/2),mul(a.u,h/2),mul(a.f,d/2),col,e);
function ad(a,x,y,z,w,h,i,rot=0){
 const center=point(a,x,y,z),r=add(mul(a.r,cos(rot)),mul(a.f,sin(rot)));
 const p=(u,v)=>mv(mv(center,r,u*w/2),a.u,v*h/2);
 const left=i%2*.5,top=floor(i/2)*.25;
 quad(p(-1,1),p(1,1),p(1,-1),p(-1,-1),'#ffffff',1,3,[left+.001,top+.001,left+.499,top+.249]);
}
// ROUTE
const steel='#21304b',black='#101a2d',gold='#ffbd38';
function strip(a,b,x,y,X,Y,color,e=0,kind=0,uv){
 quad(point(a,x,y),point(a,X,Y),point(b,X,Y),point(b,x,y),color,e,kind,uv);
}
function makeRoad(){
 for(let d=0;d<L+(course.open?120:0);d+=6){
   const a=course.open?visualTrackAt(d):track[d],b=course.open?visualTrackAt(d+6):ahead(d+6),start=cursor;
   strip(a,b,-WIDTH,0,WIDTH,0,black,0,1,[-WIDTH,d,WIDTH,d+6]);
   // 路面不使用顶点颜色。复用前两个通道存放里程权重，让路肩提前 24 米提示变化。
   for(let i=start;i<cursor;i+=13){
     const s=data[i+11];
     data[i+6]=pavementAt(s);data[i+7]=pavementAt(s,24);
   }
 }
 for(const [d,x] of pads){
   for(let i=0;i<3;i++)strip(ahead(d+i*5),ahead(d+(i+1)*5),x-2.4,.105,x+2.4,.105,blue,1,4,[0,i/3,1,(i+1)/3]);
 }
 return upload();
}
function gantry(a,start,n){
 const h=start?8.2:6.9,c=start?'#d6ff36':n%2?pink:blue;
 for(const v of [-1,1]){
   block(a,10.75*v,h*.5,0,1.25,h,1.5,steel);
   block(a,10.7*v,h*.5,-.765,.3,h,.04,c,1);
   block(a,10.1*v,h*.46,0,.09,h*.9,.48,c,.95);
   block(a,9.1*v,h-.39,0,3.2,1.2,1.35,black);
   for(let j=0;j<3;j++)block(a,v*(8.1+.72*j),h-.47,-.7,.32,.76,.16,c,1);
 }
 block(a,0,h,0,23,1.04,1.45,steel);
 block(a,0,h-.55,0,19,.11,.18,'#b7f6ff',1);
 block(a,0,h+.47,-.76,22,.16,.07,c,1);
 block(a,0,h+.12,-.04,13.3,3.33,.92,black);
 ad(a,0,h+.12,-.85,13.1,3.12,start?0:n%2?7:1);
}
function barriers(){
 for(let d=0;d<L+(course.open?120:0);d+=6){
   const a=course.open?visualTrackAt(d):track[d],b=course.open?visualTrackAt(d+6):ahead(d+6),k=ahead(d+10).k;
   for(const sign of [-1,1]){
     const h=10*sign,outer=k*sign<-.006;
     const ne=outer?gold:floor(d/162)%2?pink:blue;
     strip(a,b,h,-1.6,h,1.18,steel);
     strip(a,b,h,1.18,h+sign*.59,1.18,'#607399');
     strip(a,b,h-sign*.026,.89,h-sign*.026,1.085,ne,.98);
     strip(a,b,h-sign*.028,.115,h-sign*.028,.21,d%12===0?'#f2fbff':ne,.94);
     if(d%12===0){
       block(a,sign*10.28,.56,0,.84,1.6,.37,black);
       block(a,sign*9.84,.61,0,.085,.51,.39,ne,1);
     }
     if(outer){
       const atD=at(d+3);
       block(atD,sign*10.39,1.85,0,.25,1.6,6.02,black);
       for(let z=-2;z<=2;z+=2){
         const p=(y,dz)=>point(atD,sign*10.18,y+1.9,z+dz);
         for(const y of [1,-1])quad(p(0,.74),p(.58*y,-.19),p(.58*y,-.73),p(0,.18),gold,1);
       }
     }
     if(d%42===0&&!shelterAt(d)){
       block(a,sign*11,3.13,0,.25,6.5,.38,steel);
       block(a,sign*9.64,6.37,0,3.05,.22,.5,black);
       block(a,sign*9.56,6.22,0,2.8,.091,.45,'#b4f9ff',1);
       block(a,sign*10.82,4.16,0,.14,3.87,.16,'#60ddff',.83);
     }
     if(d%96===0&&abs(k)<.012&&!shelterAt(d)&&theme!==1&&course.id!=='shanghai-dawn'&&course.id!=='altay-snowforest'){
       const i=mod(floor(d/96)+sign*2,8);
       block(a,sign*15.5,6,4,.5,12,.62,steel);
       ad(a,sign*15.5,7.6,4,10.1,3.1,i,-sign*.86);
     }
   }
   if(d%42===0)block(a,0,-22,0,5,41,4,steel);
 }
 gantry(at(course.open?0:46),true,0);
 if(course.open)gantry(at(L),false,1);
 for(let n=1;n<8&&!course.open;n++){
   const d=46+L*n/8;
   if(!shelterAt(d)&&theme!==1&&theme!==3)gantry(at(d),false,n);
 }
 if(course.id==='shanghai-dawn')shanghaiLandmarks();
 else if(course.id==='altay-snowforest')altayLandmarks();
 else if(course.open)forestLandmarks();else{landmarks();scenicDetails()}
 return upload(true);
}
// 里程和曲率沿用原采样。只抬高展示网格的坡顶，再从新切线重算道路局部坐标系。
function relief(){
 if(course.code||course.open)return; // 随机及开放赛道的高度已体现在几何中。
 const peaks=[[.455,.797],[.238,.718],[.20,.572],[.24,.85],[.158,.54],[.118,.367]];
 for(let i=0;i<L;i++){
   for(const crest of peaks[courseIndex]){
     const s=abs(i/L-crest)/.102;
     if(s<1)track[i].p[1]+=(1+cos(s*PI))*(courseIndex===1?9:7);
   }
 }
 for(let i=0;i<L;i++){
   const a=track[i];
   a.f=unit(sub(ahead(i+2).p,ahead(i-2).p));
   a.r=unit(cross(a.u,a.f));a.u=cross(a.f,a.r);
 }
}
function beam(p,q,width,color,lit=0){
 const f=sub(q,p),r=mul(unit(cross(abs(f[1])>Math.hypot(...f)*.96?AX:UP,f)),width/2);
 box(lerp(p,q,.5),r,cross(unit(f),r),mul(f,.5),color,lit);
}
function passage(first,last){
 const ice=theme===2||course.deck===2,rift=theme===5||course.deck===5,rock=ice||rift,orbit=theme===4;
 const colors=ice?['#489ace','#92e6ff','#47bad8']:rift?['#311322','#542133','#190f22']:['#0f203f','#213660','#191c3b'];
 const parts=Math.ceil((last-first)*L/6),rand=random(396+parts);
 const outline=[[-12,-1],[-12,5],[-9,9],[-4,11],[4,11],[9,9],[12,5],[12,-1]];
 let prev;
 for(let i=0;i<=parts;i++){
   const d=mix(first,last,i/parts)*L,a=at(d);
   const edge=outline.map(([x,y])=>point(a,x*(rock?1+rand()*.19:1),y+(rock?rand()*3:0)));
   if(prev)for(let j=0;j<edge.length-1;j++){
     quad(prev[j],prev[j+1],edge[j+1],edge[j],colors[(rock?floor(rand()*3):j)%3],0,7,[j,d-(last-first)*L/parts,j+1,d]);
   }
   if(i===0||i===parts||!rock&&i%(orbit?2:3)===0){
     const col=rock?(ice?'#82ffff':'#ff621c'):i%4?blue:pink;
     for(let j=0;j<edge.length-1;j++){
       beam(edge[j],edge[j+1],.47,black);
       beam(mv(edge[j],a.f,-.28),mv(edge[j+1],a.f,-.28),.17,col,1);
     }
   }
   if(ice&&i%2===0)for(const x of [-8,-3,5,9]){
     const tip=point(a,x,5.9+rand()*2.4);
     const ends=[point(a,x-1,13),point(a,x+1,13),point(a,x,13,1.5)];
     for(let j=0;j<3;j++)tri(ends[j],ends[(j+1)%3],tip,j===1?'#faffff':'#68e7ff',.47);
   }
   prev=edge;
 }
}
// 高架交通沿横跨赛道的独立车道移动，主画面和倒影由同一时间驱动。
function crossing(d){
 const a=at(d),f=unit([a.f[0],0,a.f[2]]),axis={p:a.p,f,u:UP,r:cross(UP,f)};
 block(axis,0,14,0,112,1.2,8,steel);
 for(const sign of [-1,1]){
   block(axis,0,14,sign*4,112,.31,.18,sign===1?blue:pink,1);
   block(axis,sign*23,0,0,2.8,28,5,black);
   for(let k=0;k<4;k++){
     const velocity=[axis.r[0]*105*sign,axis.r[2]*105*sign];
     const start=cursor;
     block(axis,0,15.9,sign*1.85,6,1.15,2.4,steel);
     block(axis,0,16.54,sign*1.85,4,.68,2.15,'#446296');
     block(axis,-sign*4,15.91,sign*1.85,5,.26,2.51,sign>0?pink:blue);
     for(let n=start;n<cursor;n+=13){
       data[n+9]=k/4+sign*.08;data[n+10]=velocity[0];data[n+11]=velocity[1];data[n+12]=10;
     }
   }
 }
}
function windmill(x,z,h){
 const p=[x,h,z];
 box([x,h*.5,z],[1,0,0],[0,h*.5,0],[0,0,1],'#ccced9');
 box(p,[2,0,0],[0,2,0],[0,0,3],'#fff2d9');
 const pivot=[x,h];
 for(let j=0;j<3;j++){
   const angle=x+j*TAU/3;
   const blade=(r,s)=>[x+r*cos(angle)-s*sin(angle),h+r*sin(angle)+s*cos(angle),z-3.1];
   const face=(a,b,c,col)=>tri(a,b,c,col,.45,9,pivot,pivot,pivot);
   const a=blade(0,-.5),b=blade(7,-1.75),c=blade(27,.18),d=blade(26,1.02);
   face(a,b,c,'#ffe3cd');face(a,c,d,'#fff2db');face(c,blade(31,.82),d,pink);
 }
}
function viaduct(start,end){
 const steps=32;
 for(const sign of [-1,1]){
   let prev;
   for(let i=0;i<=steps;i++){
     const a=at(mix(start,end,i/steps)*L),x=sign*12.6;
     const h=6+28*cos(i/16*PI)**2,top=point(a,x,h);
     if(i%16===0){
       block(a,x,17,0,2,36,2.5,'#e46c4c');
       block(a,x,35,0,2.1,.36,2.6,'#ffe8aa',1);
       if(sign===1)for(const y of [17,31])block(a,0,y,0,26,1.32,2,'#dc6041');
     }else beam(point(a,x,0),top,.19,'#ffd5b5',.56);
     if(prev)beam(prev,top,.44,'#ffbe78',.65);
     prev=top;
   }
 }
}
function liner(x,z,rotation){
 const a={p:[x,0,z],f:[sin(rotation),0,cos(rotation)],r:[cos(rotation),0,-sin(rotation)],u:UP};
 block(a,0,1.5,0,15,5,62,'#21385b');
 for(let j=0;j<4;j++){
   block(a,0,5+j*2.75,-j*2,15-j,2.8,59-j*8,'#ffebce',.63);
   block(a,0,5+j*2.75,-j*2,15.15-j,1.15,59.1-j*8,'#385c74');
   for(const side of [-1,1])block(a,side*(7.55-j*.5),6+j*2.75,-j*2,.16,.21,58-j*8,'#fff2ab',1);
 }
 for(let j=0;j<2;j++)block(a,0,17,-17+j*9,4,7,5,'#d4442c');
 for(const s of [-1,1])quad(point(a,s*7.5,0,31),point(a,s*7.5,4,31),point(a,0,4,43),point(a,0,0,39),steel);
}
// 固定熔芯的熔岩偏琥珀色，保留随机路线原色；刹车灯与预警色不改。
function fixedRiftVisual(){return course.id==='rift'&&!course.code&&!course.open}
function lavaTint(original,fixed){return fixedRiftVisual()?fixed:original}
function orbitRingOffsets(){return course.code?[0,24,48]:[0,32,56]}
function falls(p,side,height,width){
 for(let i=0;i<9;i++){
   const a=mv(p,side,width*(i/9-.5)),b=mv(a,side,width/9);
   const low=-height*(1+.16*sin(i*4));
   quad(a,b,mv(b,UP,low),mv(a,UP,low),theme===5?lavaTint('#ff500a','#d88727'):theme===2||course.open?'#5abdeb':'#d88248',0,8,[i/9,0,(i+1)/9,height/36]);
 }
}
function escarpment(d,sign,ice){
 const a=at(d),rand=random(floor(d));
 for(let j=0;j<7;j++){
   const b=at(d+j*10),x=sign*(17+rand()*4),height=9+rand()*22;
   const col=ice?'#4daed8':theme===3?'#ab422a':'#391827';
   const face=sign*(abs(x)-4);
   const lip=y=>point(b,face-sign*rand()*.9,y,-6.6);
   let p=lip(-30),q=point(b,face,-30,6.6);
   for(let n=1;n<=5;n++){
     const y=mix(-30,height,n/5);
     const r=lip(y),s=point(b,face+rand()*sign,y,6.6);
     quad(p,q,s,r,col,n%2?.12:.32);
     p=r;q=s;
   }
   block(b,x+sign*2,height*.5-14,0,8,height+28,13,col);
   block(b,x,height-1,0,8.5,1.6,13,ice?'#bdffff':theme===3?'#ff9055':lavaTint('#ff590c','#d88727'),.77);
   if(ice){
     const tip=point(b,x+sign*4,height+9);
     for(let k=0;k<5;k++){
       const base=n=>point(b,x+3*cos(TAU*n/5),height,3*sin(TAU*n/5));
       tri(base(k),base(k+1),tip,k%2?'#b4f8ff':'#47c7f9',.48);
     }
   }
 }
 // 瀑布朝来车方向斜切，避免被侧壁遮住或与侧壁共面。
 const ledge=point(a,sign*17.4,12,-6.9);
 const span=unit(mv(a.r,a.f,sign*-.45));
 beam(mv(ledge,span,-4),mv(ledge,span,4),1.4,ice?'#c2fbff':'#59232a',.36);
 falls(ledge,span,ledge[1]+6,7.8);
}
function arch(d){
 const a=at(d),rand=random(d);
 for(const sign of [-1,1]){
   let prev=point(a,sign*21,-22);
   for(let i=0;i<7;i++){
     const angle=PI*.5*i/6,p=point(a,sign*19*cos(angle),21*sin(angle),rand()*2);
     beam(prev,p,7+rand()*3,i%2?'#ad472a':'#d56034');
     beam(mv(prev,a.f,-4.1),mv(p,a.f,-4.1),1.6,'#f09150',.26);
     prev=p;
   }
 }
}
function station(d,side){
 const a=at(d),p=point(a,side*57,40),r=30;
 const rim=(i,r)=>mv(mv(p,a.r,r*cos(TAU*i/36)),a.u,r*sin(TAU*i/36));
 for(let i=0;i<36;i++){
   beam(rim(i,r),rim(i+1,r),4.6,i%3?steel:'#a8b9df');
   beam(rim(i,r-2.6),rim(i+1,r-2.6),.84,blue,1);
   if(i%6===0)beam(p,rim(i,r),1.6,'#7791bd');
 }
 block(a,side*57,40,0,12,12,38,steel);block(a,side*57,40,-19,10,10,1,pink,1);
}
function volcano(p){
 const rand=random(358);
 const cone=(i,h,r)=>[p[0]+r*cos(i*TAU/16),h,p[2]+r*sin(i*TAU/16)];
 for(let j=0;j<16;j++){
   const rim=i=>cone(i,83+3*sin(i*4),14);
   quad(cone(j,0,59),cone(j+1,0,59),rim(j+1),rim(j),'#411323');
   beam(rim(j),rim(j+1),2.1,lavaTint('#ff821b','#e6a149'),1);
   if(j%2===0)beam(rim(j),cone(j,0,61),1.8,lavaTint('#ff4404','#d88727'),1);
 }
 for(let j=0;j<105;j++){
   const a=cone(j,83,rand()*11),v=[(rand()-.5)*68,(rand()-.5)*68];
   tri(a,mv(a,UP,rand()*4+1),mv(a,AX,rand()*1.6+.5),j%3?lavaTint('#ff8035','#d88727'):lavaTint('#ffea83','#e6a149'),rand(),11,v,v,v);
 }
}
function routeLandmarks(){
 const rand=random(course.seed^0x5c234fc9);
 for(const tunnel of course.tunnels)passage(...tunnel);
 if(theme===1)for(const [a,b] of sections)viaduct(a/L,b/L);
 for(let i=0;i<9;i++){
   const d=(i+.34+rand()*.34)*L/9,a=at(d);
   if(shelterAt(d)||shelterAt(d+64))continue;
   const side=a.k>0?-1:1;
   // 大型地标只落在有足够空间的外弯，避免侵入折返路段。
   const free=(p,r)=>track.every(({p:q},j)=>j%10||(p[0]-q[0])**2+(p[2]-q[2])**2>r*r);
   if(theme===0||theme===4&&i%2){
     if(abs(a.k)<.012)crossing(d);
   }else if(theme===1||theme===5&&i%3===0){
     const p=point(a,side*(theme===1?95:143));
     if(theme===1&&free(p,66))liner(p[0],p[2],Math.atan2(a.f[0],a.f[2]));
     if(theme===5&&free(p,92))volcano([p[0],0,p[2]]);
   }else if(theme===4){
     if(free(point(a,side*57,40),47))station(d,side);
   }else if(theme===3&&i%2)arch(d);
   else escarpment(d,side,theme===2);
 }
}
// 山路地标都布置在护栏之外；隧道内维持原始道路净空。
function shanghaiLandmarks(){
 // 隧道沿用道路净空；桥柱置于护栏外，拉索只连接桥柱及路外锚点。
 for(const tunnel of course.tunnels)passage(...tunnel);
 for(const fraction of [.71,.81]){
   const a=at(L*fraction);
   for(const side of [-1,1]){
     block(a,side*16,22,0,3,44,4,'#d4d4cf');
     for(const dz of [-70,-45,-20,20,45,70]){
       const b=at(clamp(L*fraction+dz,0,L));
       beam(point(a,side*16,42,0),point(b,side*11.5,2,0),.18,'#d8e1df');
     }
   }
   block(a,0,44,0,35,2,4,'#d4d4cf');
 }
 // 桥后设置一座滨江迎宾门，为最后长直线提供可见的目的地。
 // 支柱置于护栏外，横梁底部离路面约 19 米，不侵入车辆通道。
 const gate=at(L*.94);
 for(const side of [-1,1]){
   block(gate,side*15,10,0,3,20,3,'#b7654b');
   block(gate,side*15,10,-1.55,.45,17,.12,'#ffe1aa',.6);
   block(gate,side*15,20,0,5,1,4,'#f2c594',.25);
 }
 block(gate,0,20,0,33,2,3,'#b7654b');
 block(gate,0,19,-1.6,26,.25,.15,'#ffdb9b',.7);
}
function shanghaiLandscape(){
 // 低多边形城市轮廓和江面按道路局部坐标布置，不进入可行驶区域。
 for(let d=100;d<L*.36;d+=100){
   const a=at(d);
   quad(point(a,28,-6,-50),point(a,220,-6,-50),point(a,220,-6,50),point(a,28,-6,50),'#397989',.08,6);
   for(const side of [-1,1]){
     const x=side*(side>0?125:48),h=25+((d/100*37)%65);
     block(a,x,h/2-4,0,19,h,23,side>0?'#62788b':'#9d887e');
     if(d%300===100)block(a,x,h-1,0,2,14,2,'#e6bd97',.25);
     // 稀疏立面与楼顶灯带让近岸建筑有层次，不使用高密度窗户网格。
     for(let y=8;y<h-5;y+=18)block(a,x,y-4,-11.6,18,.45,.12,side>0?'#b2ccce':'#eac5a6',.36);
     block(a,x,h-3,0,19.3,.55,23.3,'#f7d6a6',.4);
   }
 }
 // 对岸塔楼采用球体、尖顶和错落的金融区轮廓，形成可辨认的滨江天际线。
 const a=at(L*.18),towerX=65;
 block(a,towerX,65,0,6,130,6,'#b99184');
 for(const [height,radius] of [[38,12],[85,15],[118,9]]){
   const rings=[[-1,0],[-.55,.84],[0,1],[.55,.84],[1,0]];
   for(let j=0;j<rings.length-1;j++)for(let i=0;i<8;i++){
     const p=(k,n)=>{const [y,r]=rings[k],ang=n*TAU/8;return point(a,towerX+cos(ang)*radius*r,height+y*radius,sin(ang)*radius*r)};
     quad(p(j,i),p(j,i+1),p(j+1,i+1),p(j+1,i),j%2?'#e9a88d':'#f7d6a6',.25);
   }
 }
 block(a,towerX,144,0,2,28,2,'#f7d6a6',.3);
 for(const [x,z,h,w] of [[112,-70,152,24],[145,28,188,25],[108,95,125,21]]){
   block(a,x,h/2-6,z,w,h,21,'#6f899a');
   block(a,x,h-6,z,w+1,1,22,'#f7d6a6',.45);
   for(let y=18;y<h-10;y+=22)block(a,x,y,z-10.6,w*.9,.55,.15,'#b6d6d6',.28);
 }
 // 远处江面上的小型游船提供尺度参照，位于护栏外且不参与碰撞。
 for(const d of [L*.09,L*.29]){
   const b=at(d);block(b,75,-3,10,9,3,30,'#e5ded1');
   block(b,75,0,8,7,3,17,'#597b8a');
   block(b,75,2,8,6,.5,14,'#f7d6a6',.35);
 }
 // 桥段的江面和远岸延续到终点，让跨江过程不落入空白背景。
 for(let d=L*.63;d<L;d+=120){
   const a=at(d),b=at(min(L,d+120));
   for(const side of [-1,1]){
     quad(point(a,side*20,-24),point(a,side*230,-24),point(b,side*230,-24),point(b,side*20,-24),'#397989',.08,6);
     if(floor(d/120)%2===0){
       const x=side*105,h=32+mod(floor(d/120)*23,58);
       block(a,x,h/2-24,0,22,h,20,'#9a9d9b');
       block(a,x,h-24,0,22,.7,20,'#f7d6a6',.3);
     }
   }
 }
 return upload(true);
}
function altayLandmarks(){
 // 木屋放在护栏外的雪面（局部 y=-3）上，屋顶和识别灯只用于场景，不参与碰撞。
 for(let i=0;i<5;i++){
   const a=at(L*(.87+i*.017)),side=i%2?1:-1,x=side*(38+i*3);
   block(a,x,0,0,12,6,12,'#735844');
   const base=[point(a,x-7,3,-7),point(a,x+7,3,-7),point(a,x+7,3,7),point(a,x-7,3,7)],top=point(a,x,8,0);
   for(let j=0;j<4;j++)tri(base[j],base[(j+1)%4],top,'#d8edf2');
   block(a,x,0,-6.05,2,2,.1,'#ffe0a5',.55);
 }
}
function altayLandscape(){
 const rand=random(20261226),lines=track.filter((_,i)=>i%12===0);
 for(let d=30;d<L-30;d+=42){
   const a=at(d),b=at(min(L,d+42));
   for(const side of [-1,1]){
     // 雪地贴着路侧，始终低于路面；树木需远离整条中心线。
     quad(point(a,side*20,-3),point(a,side*130,-3),point(b,side*130,-3),point(b,side*20,-3),'#b9d5df');
     const x=side*(27+rand()*22),pos=point(a,x,0);
     if(lines.some(({p})=>(p[0]-pos[0])**2+(p[2]-pos[2])**2<22**2))continue;
     const h=13+rand()*10,w=3.2+rand()*1.7;
     block(a,x,h*.2-3,0,.8,h*.4,.8,'#5a5046');
     // 分三层的针叶枝叶与雪冠替代单个三角锥，保持低多边形风格。
     for(let layer=0;layer<3;layer++){
       const width=w*(1-layer*.23),bottom=h*(.25+layer*.2)-3,top=point(a,x,h*(.69+layer*.13)-3,0);
       const base=[point(a,x-width,bottom,-width),point(a,x+width,bottom,-width),point(a,x+width,bottom,width),point(a,x-width,bottom,width)];
       for(let j=0;j<4;j++)tri(base[j],base[(j+1)%4],top,j%2?'#315d58':'#548a7e');
       const snow=base.map(p=>lerp(p,top,.58));
       for(let j=0;j<4;j++)tri(snow[j],snow[(j+1)%4],top,'#d5edf1');
     }
   }
 }
 // 赛道中段右侧展露一段冻湖：湖面、冰缝和远岸均位于赛道外。
 for(let d=L*.42;d<L*.61;d+=70){
   const a=at(d),b=at(min(L*.61,d+70));
   quad(point(a,37,-2.7),point(a,150,-2.7),point(b,150,-2.7),point(b,37,-2.7),'#6dabc2',.12);
   for(const x of [55,100])quad(point(a,x,-2.55),point(a,x+1,-2.55),point(b,x+8,-2.55),point(b,x+7,-2.55),'#d4f5f4',.25);
 }
 // 冰湖附近以路外冰脊标记地点，形状朝天空收尖，避免占用道路。
 for(let d=L*.43;d<L*.61;d+=105){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*(19+(floor(d/105)%3)*3),width=4,height=8+(floor(d/105)%4)*3;
     const base=[point(a,x-width,-3,-8),point(a,x+width,-3,-8),point(a,x+width,-3,8),point(a,x-width,-3,8)],top=point(a,x,height,0);
     for(let j=0;j<4;j++)tri(base[j],base[(j+1)%4],top,j%2?'#6dabc2':'#a3d8e2',.2);
   }
 }
 // 远山只做道路两侧的非碰撞轮廓，不覆盖行车走廊。
 for(let d=250;d<L;d+=420){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*115;
     tri(point(a,x-38,-15,-85),point(a,x+38,-15,-85),point(a,x,100,0),'#6d8c9d');
     tri(point(a,x-20,48,-37),point(a,x+20,48,-37),point(a,x,100,0),'#e0eff3');
   }
 }
 return upload(true);
}
function forestLandmarks(){
 const station=at(L*.045);
 block(station,-44,6,0,18,12,17,'#405e6b');
 block(station,-44,13,0,20,2,19,'#789ca3');
 block(station,-44,21,0,2,16,2,'#c6edf0',.3);
 block(station,-44,29,0,9,1,9,'#a7d7d8',.4);
 viaduct(.455,.525);
 const fall=at(L*.49);
 // 面向来车的瀑布和深色崖壁分层，留在护栏之外。
 block(fall,25,6,4,18,52,4,'#244651');
 falls(point(fall,25,26,0),fall.r,46,14);
 passage(.62,.72);
 // 大坝与湖岸建筑位于道路两侧，不横切比赛路线。
 const dam=at(L*.83);
 for(const side of [-1,1]){
   block(dam,side*44,-9,0,62,22,12,'#718994');
   block(dam,side*44,3,0,62,2,12,'#b7c9ca');
   // 塔柱与横梁轮廓标记大坝，横梁在行车净空上方。
   block(dam,side*15.5,8.5,0,6,16,5,'#d8c395');
   block(dam,side*15.5,15, -2.6,4,.8,.2,'#67dfe4',.8);
 }
 block(dam,0,17,0,37,1.5,4,'#d8c395');
 for(let i=0;i<5;i++){
   const a=at(L*(.89+i*.018)),side=i%2?1:-1,x=side*(27+i*2);
   block(a,x,4,0,12,8,12,i%2?'#d8c5a7':'#a9c8bd');
   const base=[point(a,x-6.6,8,-6.6),point(a,x+6.6,8,-6.6),point(a,x+6.6,8,6.6),point(a,x-6.6,8,6.6)],peak=point(a,x,14,0);
   for(let j=0;j<4;j++)tri(base[j],base[(j+1)%4],peak,'#c46642');
   for(const offset of [-3,3])block(a,x+offset,4.5,-6.1,2,2,.2,'#ffe5a1',.55);
 }
}
function forestLandscape(){
 const rand=random(42681);
 // 松林近景沿 15%–42% 布置，固定种子使切图重建一致。
 for(let d=L*.15;d<L*.42;d+=35){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*(22+rand()*22),h=12+rand()*12;
     block(a,x,h*.25,0,.8,h*.5,.8,'#3c5143');
     const base=[point(a,x-4,h*.4,-3),point(a,x+4,h*.4,-3),point(a,x+4,h*.4,3),point(a,x-4,h*.4,3)];
     const top=point(a,x,h,0);
     for(let i=0;i<4;i++)tri(base[i],base[(i+1)%4],top,i%2?'#245a4c':'#34765e');
   }
 }
 const a=at(L*.91);
 quad(point(a,13,-2,-210),point(a,200,-2,-210),point(a,200,-2,210),point(a,13,-2,210),'#38758b',.1,6);
 return upload(true);
}
// 固定海湾最后弯道外侧的灯塔只生成静态场景网格，不触碰赛道及随机路线。
function bayLighthouse(){
 const a=at(L*.89),x=32;
 block(a,x,2,0,11,4,11,'#633849');
 block(a,x,8,0,8,8,8,'#f5dfc0');
 block(a,x,14,0,7,4,7,'#c95343');
 block(a,x,20,0,6.5,8,6.5,'#f5dfc0');
 block(a,x,25,0,6.8,2,6.8,'#c95343');
 block(a,x,29,0,5,6,5,'#fff3ad',.8);
 block(a,x,33,0,7,2,7,'#c95343');
}
// 固定海湾专用隧道，不生成可碰撞实体，不更改赛道中心线。
function bayPassage(first,last){
 const steps=Math.ceil((last-first)*L/6),shape=[[-12,-1],[-12,5],[-9,9],[-4,11],[4,11],[9,9],[12,5],[12,-1]];
 let previous;
 for(let i=0;i<=steps;i++){
   const d=mix(first,last,i/steps)*L,a=at(d),edge=shape.map(([x,y])=>point(a,x,y));
   if(previous)for(let j=0;j<edge.length-1;j++)quad(previous[j],previous[j+1],edge[j+1],edge[j],'#ffffff',0,13,[j,d-(last-first)*L/steps,j+1,d]);
   if(i===0||i===steps)for(let j=0;j<edge.length-1;j++)beam(edge[j],edge[j+1],.45,'#b7eee7',.8);
   previous=edge;
 }
}
// 冰湖实际路段前设置低亮度雪花标记，位置随路面分段定义，不改变抓地。
function iceWarning(){
 const start=pavements[2].ranges[0][0];
 for(const d of [start-72,start-36]){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*11.45,z=-.15;
     block(a,x,3,0,1.3,2,.16,'#163b53');
     for(const angle of [0,PI/3,2*PI/3]){
       const dx=.42*cos(angle),dy=.42*sin(angle);
       beam(point(a,x-dx,3-dy,z),point(a,x+dx,3+dy,z),.12,'#50bed2',.55);
     }
   }
 }
}
// 固定峡谷路肩外的静态岩壁由远及近再展开，留出原有完整车道。
function mesaContours(){
 const first=570,last=810,steps=12;
 for(const side of [-1,1]){
   let prev;
   for(let i=0;i<=steps;i++){
     const d=mix(first,last,i/steps),a=at(d),width=35-12*sin(PI*i/steps),height=12+9*sin(PI*i/steps);
     const p=point(a,side*width,-6),q=point(a,side*width,height);
     if(prev)quad(prev[0],p,q,prev[1],'#a5573d',.12);
     prev=[p,q];
   }
 }
}
// 固定夜港前两弯各提前 45 米设置方向标，位于护栏外且不改变赛道数据。
function portBendMarkers(){
 for(const bend of bends.slice(0,2)){
   const a=at(bend.start-45),dir=bend.dir;
   for(const side of [-1,1]){
     const x=side*11.4,z=-.15;
     block(a,x,3,0,1.3,1.6,.16,'#123546');
     const start=point(a,x-dir*.28,2.65,z),mid=point(a,x+dir*.28,3,z),end=point(a,x-dir*.28,3.35,z);
     beam(start,mid,.12,'#40bfca',.6);beam(mid,end,.12,'#40bfca',.6);
   }
 }
}
function landmarks(){
 if(course.code)return routeLandmarks();
 for(const section of shelters[course.id]||[]){if(course.id==='bay')bayPassage(...section);else passage(...section)}
 switch(course.id){
   case 'port':
     portBendMarkers();
     for(const s of [.054,.315,.43,.739,.914])crossing(s*L);
     for(const s of [.135,.55]){
       const a=at(s*L);
       for(const side of [-1,1])box(point(a,side*25,31),mul(a.r,13),mul(a.u,42),mul(a.f,10),'#426fbf',0,2);
       box(point(a,0,41),mul(a.r,12),mul(a.u,29),mul(a.f,10),'#885fea',0,2);
       ad(a,0,16,-10.1,23,5,7);
     }
     break;
   case 'bay':
     viaduct(.038,.185);viaduct(.218,.404);
     liner(-69,149,.4);liner(-411,101,1.2);liner(-159,-159,-.8);
     bayLighthouse();
     break;
   case 'ice':
     for(const s of [.052,.18,.462,.637,.867])escarpment(s*L,s<.4?1:-1,true);
     iceWarning();
     break;
   case 'mesa':
     for(const s of [.047,.20,.22,.43,.676,.81,.93])arch(s*L);
     mesaContours();
     for(const s of [.104,.345,.5,.76])escarpment(s*L,s<.42?-1:1,false);
     break;
   case 'orbit':
     station(.075*L,1);station(.282*L,-1);station(.482*L,-1);station(.898*L,1);
     for(const s of [.052,.39,.825])crossing(s*L);
     break;
   case 'rift':
     volcano([34,0,324]);volcano([775,0,-68]);volcano([148,0,-460]);
     for(const s of [.05,.205,.318,.564,.706,.9])escarpment(s*L,s<.36?1:-1,false);
     break;
 }
}
// 地标使用独立的种子流，随护栏上传和分段剔除，不改变赛道生成或驾驶采样。
function scenicDetails(){
 const rand=random((course.seed??theme)^0x647ca3);
 if(theme===0){
   // 斜拉索沿道路逐段收束，跨过弯道时也不横切车道。
   for(const d of [course.code?120:164,L*.8]){
     if(shelterAt(d))continue;
     const a=at(d);
     for(const sign of [-1,1]){
       const x=sign*14,accent=sign<0?blue:pink;
       const head=point(a,x,33);
       beam(point(a,x,-18),head,1.8,steel);
       beam(point(a,x-sign,1),point(a,x-sign,33),.34,accent,1);
       beam(head,point(a,0,21),1.4,'#4e6393');
       beam(point(a,x,32,-.8),point(a,0,20,-.8),.26,accent,1);
       for(const dir of [-1,1])for(let i=1;i<=7;i++){
         const foot=point(at(d+dir*i*6),x,0),top=point(a,x,13+i*2.6);
         quad(foot,top,mv(top,a.r,.16),mv(foot,a.r,.16),i%2?accent:'#d1eaff',.9);
       }
     }
   }
   return;
 }
 if(theme===4){
   // 断开的双层光环留出天空，暗色分段给高速驶过的玩家提供距离参照。
   for(const start of [90,L*.42,L*.79]){
     for(let i=0;i<3;i++){
       const d=start+orbitRingOffsets()[i];
       if(shelterAt(d))continue;
       const a=at(d),rim=(n,r,z)=>point(a,r*cos(n*PI/18),r*sin(n*PI/18),z);
       for(let j=0;j<18;j++){
         const end=j+.94,col=(j+i)%3?blue:pink;
         quad(rim(j,14,0),rim(end,14,0),rim(end,15.8,0),rim(j,15.8,0),'#452671');
         quad(rim(j,14,0),rim(end,14,0),rim(end,14,1.2),rim(j,14,1.2),'#a789ff',.48);
         quad(rim(j,14.2,-.05),rim(end,14.2,-.05),rim(end,14.6,-.05),rim(j,14.6,-.05),col,1);
         if(j%3===1)quad(rim(j,16.3,0),rim(end,16.3,0),rim(end,16.6,0),rim(j,16.6,0),col,1);
       }
     }
   }
   return;
 }
 // 以赛道局部坐标布置近景，避开隧道和折返道路。远处仍保留原有地貌。
 for(let i=0;i<14;i++){
   const d=92+i*L/14;
   if(shelterAt(d)||shelterAt(d+12))continue;
   const a=at(d),side=a.k>0?-1:1;
   const x=side*(theme===1?21:17),p=point(a,x);
   if(track.some(({p:q},j)=>j%10===0&&(p[0]-q[0])**2+(p[2]-q[2])**2<15*15))continue;
   const h=9+rand()*9;
   if(theme===1){
     // 海崖顶部的弯曲树干和折叶，全由几何面构成。
     const base=point(a,x,2),elbow=point(a,x-side*.45,6),crown=point(a,x-side*2,h);
     const cliff=(y,r)=>Array.from({length:7},(_,j)=>{
       const angle=j*TAU/7;
       return point(a,x+r*cos(angle),y,1.35*r*sin(angle));
     });
     const shore=cliff(-42,9),ledge=cliff(.72,5.6),cap=cliff(2,5);
     for(let j=0;j<7;j++){
       const k=(j+1)%7;
       quad(shore[j],shore[k],ledge[k],ledge[j],j%2?'#67304b':'#813c54');
       quad(ledge[j],ledge[k],cap[k],cap[j],'#ef8952',.28);
       tri(cap[j],cap[k],base,'#eeab6c');
     }
     beam(base,elbow,.66,'#492339');beam(elbow,crown,.46,'#3c2139');
     for(let j=0;j<10;j++){
       const angle=j*TAU/10,dir=mv(mul(a.r,cos(angle)),a.f,sin(angle));
       const crossDir=cross(a.u,dir),mid=mv(mv(crown,dir,2.4),a.u,j%2?1.9:.88);
       const tip=mv(mv(crown,dir,5+rand()*1.4),a.u,j%2?.3:-2.4);
       for(const sign of [-1,1]){
         const edge=mv(mv(mid,crossDir,sign*.88),a.u,-.44);
         quad(crown,edge,tip,mid,sign>0?'#247469':'#183747',.28);
       }
     }
   }else{
     // 多边形截面沿高度变化，分别形成冰晶、风蚀石柱和发光玄武岩。
     const ice=theme===2,lava=theme===5;
     const rock=ice?'#4085bd':lava?'#321832':'#9c3929';
     const light=ice?'#81ffec':lava?lavaTint('#ff5e12','#d88727'):'#ffb066';
     const ring=(y,r)=>Array.from({length:6},(_,j)=>point(a,x+side*y*.084+r*cos(j*PI/3),y,r*sin(j*PI/3)));
     let base=ring(-24,3.2);
     function band(y,r,c,lit=0){
       const next=ring(y,r);
       for(let j=0;j<6;j++){
         const k=(j+1)%6;
         quad(base[j],base[k],next[k],next[j],c,lit);
       }
       base=next;
     }
     band(h*.58,3.8,rock);band(h*.62,3.9,light,lava?1:.56);
     if(ice){
       const tip=point(a,x+side*5,h*1.75);
       for(let j=0;j<6;j++)tri(base[j],base[(j+1)%6],tip,j%2?'#a4ecff':light,.46);
     }else{
       band(h-.6,lava?3.6:2.3,rock);band(h,4.6,light,.66);
       band(h+1.7,4.4,lava?'#502136':'#cc6736');
       for(let j=1;j<5;j++)tri(base[0],base[j],base[j+1],rock);
       if(lava)falls(point(a,x+side*h*.084,h,-4.7),a.r,h+16,4.1);
     }
   }
 }
}
// CITY
function blocks(){
 const rand=random(course.seed??29261),lines=track.filter((_,i)=>i%10===0);
 const neon=['#ff3482','#39f6ff','#714fff','#ff7139','#60c4ff','#c158fc'];
 const light=['#328bbf','#4475c6','#a366a9','#48cfed','#8aa7ec','#e79577'];
 const xs=lines.map(a=>a.p[0]/29),zs=lines.map(a=>a.p[2]/29);
 const [x0,x1,z0,z1]=course.code?[floor(min(...xs))-10,floor(max(...xs))+10,floor(min(...zs))-10,floor(max(...zs))+10]:[-10,29,-22,19];
 quad([x0*29,0,z0*29],[x1*29,0,z0*29],[x1*29,0,z1*29],[x0*29,0,z1*29],black,0,6);
 for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
   const x=i*29+rand()*4,z=j*29+rand()*4;
   let dist=Infinity;
   for(const {p} of lines)dist=min(dist,(p[0]-x)**2+(p[2]-z)**2);
   if(dist>285*285||dist<(course.code?36*36:31*31))continue;
   const high=35+rand()**2*141+(dist>10000?27:0);
   const W=12+rand()*14,D=12+rand()*14;
   const B=(u,v,y,w,h,d,c,e=0,k=0)=>box([x+u,y,z+v],[w/2,0,0],[0,h/2,0],[0,0,d/2],c,e,k);
   const accent=neon[floor(rand()*neon.length)];
   B(0,0,(high-32)/2,W,high+32,D,light[floor(rand()*light.length)],0,2);
   B(0,0,high,W+.5,1.1,D+.5,steel);
   if(rand()>.45){
     B(0,0,high+3,W*.61,6,D*.63,steel);
     B(0,0,high+8,.35,14,.35,black);B(0,0,high+15,.5,.74,.5,pink,1);
   }
   if(rand()>.27)B(0,0,high-2.5,W+.4,.45,D+.42,accent,1);
// SKYLINE
   if(dist<120*120){
     B(-W*.49,-D*.5,high*.53,.49,high*.82,.51,accent,.95);
     B(W*.5,D*.49,high*.46,.38,high*.96,.48,accent,.94);
     if(rand()>.55){
       for(let l=0;l<3;l++)B(0,0,high-6-l*1.5,W+.6,.39,D+.6,accent,.94);
     }
     if(dist<80*80){
       const index=floor(rand()*8);
       const a={r:AX,f:AZ,u:UP,p:[x,high*.59,z]};
       for(let j=0;j<4;j++)ad(a,j%2?(j===1?1:-1)*(W/2+.38):0,0,j%2?0:(j===2?1:-1)*(D/2+.4),j%2?D*.9:W*.9,5.7,index,j*PI/2);
     }
   }
 }
 return upload(true);
}
// 事件网格随地图创建一次；仅在行驶到对应里程时平移绘制。
function buildScenicEvent(event){
 const a={p:event.center,r:event.right,u:event.up,f:event.forward};
 if(event.kind==='train'){
   const s=.85;
   for(const z of [-13*s,0,13*s]){
     block(a,0,1.8*s,z,4.8*s,3.6*s,12*s,'#516f83');
     block(a,0,3.8*s,z,4*s,.6*s,10.8*s,'#c9d7d9');
     for(const side of [-1,1])for(const dz of [-4,-1,2,5])block(a,side*2.42*s,2.2*s,z+dz*s,.05*s,1.1*s,2*s,'#72c7d0',.25);
   }
 }else{
   // 低多边形鲸体与尾鳍组成两只鲸，颜色柔和且无闪烁。
   for(const [x,y,z,size] of [[-3,0,0,1],[4,1,-9,.68]]){
     const pos=(u,v,w)=>point(a,x+u*size,y+v*size,z+w*size);
     for(let i=0;i<6;i++)for(let j=0;j<10;j++){
       const v0=-PI/2+i*PI/6,v1=-PI/2+(i+1)*PI/6,w0=j*TAU/10,w1=(j+1)*TAU/10;
       const q=(v,w)=>pos(2.1*cos(v)*cos(w),1.7*sin(v),5*cos(v)*sin(w));
       quad(q(v0,w0),q(v0,w1),q(v1,w1),q(v1,w0),i<3?'#829da8':'#4f8399');
     }
     tri(pos(0,0,-4),pos(-3,.3,-7),pos(0,.4,-6),'#628a9e');
     tri(pos(0,0,-4),pos(0,.4,-6),pos(3,.3,-7),'#628a9e');
     tri(pos(0,1.3,0),pos(0,3,-1),pos(0,1.2,-2),'#628a9e');
   }
 }
 return upload();
}
// 不同赛道使用各自的地貌。沿赛道抽样检查净空，避免把山体和塔架放进弯道。
function landscape(){
 if(course.id==='shanghai-dawn')return shanghaiLandscape();
 if(course.id==='altay-snowforest')return altayLandscape();
 if(course.open)return forestLandscape();
 if(theme===0)return blocks();
 const rand=random(course.seed??(7081+theme)),lines=track.filter((_,i)=>i%10===0);
 const xs=lines.map(a=>a.p[0]),zs=lines.map(a=>a.p[2]);
 const x0=min(...xs)-300,x1=max(...xs)+300,z0=min(...zs)-300,z1=max(...zs)+300;
 const bay=theme===1,ice=theme===2,rift=theme===5;
 if(bay||rift)quad([x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1],black,0,6);
 if(ice)quad([x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1],black,0,12);
 const step=bay?90:ice?55:43;
 for(let i=x0;i<x1;i+=step)for(let j=z0;j<z1;j+=step){
   const x=i+rand()*step*.52,z=j+rand()*step*.52;
   let dist=Infinity;
   for(const {p} of lines)dist=min(dist,(p[0]-x)**2+(p[2]-z)**2);
   dist=sqrt(dist);
   if(dist>290||dist<37)continue;
   const radius=min(dist-21,step*(.35+.38*rand()));
   const B=(y,w,h,d,c,e=0)=>box([x,y,z],[w/2,0,0],[0,h/2,0],[0,0,d/2],c,e);
   if((bay||theme===3)&&dist<185&&(bay||rand()<.16)){
     if(dist<56||rand()<.43)continue;
     windmill(x,z,46+rand()*41);
   }else if(theme===4){
     if(rand()<.35)continue;
     const y=12+rand()*85,h=29+rand()*107,w=9+rand()*14,c=rand()<.5?blue:pink;
     B(y,w,h,w,'#2c194d');B(y+h*.51,w+.6,1,w+.6,c,1);
     B(y-h*.48,w+.6,2,w+.6,c,1);B(y+h*.5+7,1,14,1,c,.87);
     for(const v of [-1,1])box([x+v*w*.5,y,z+v*w*.5],[.32,0,0],[0,h*.48,0],[0,0,.32],c,.92);
   }else{
     // 共用不规则多边形截面，分别收成冰峰、层状台地和玄武岩柱。
     const h=bay?27+rand()*48:ice?38+rand()*115:10+rand()**2*(rift?100:82)*clamp((dist-25)/85,.25,1);
     const shape=Array.from({length:7},(_,n)=>{
       const r=radius*(.75+.25*rand());
       return [r*cos(TAU*n/7),r*sin(TAU*n/7)];
     });
     const ring=(s,y)=>shape.map(([u,v])=>[x+u*s,y,z+v*s]);
     let base=ring(1,-38);
     const layer=(s,y,c,e=0)=>{
       const next=ring(s,y);
       for(let n=0;n<7;n++)quad(base[n],base[(n+1)%7],next[(n+1)%7],next[n],c,e);
       base=next;
     };
     if(ice||bay){
       layer(.34,h*.65,ice?'#508cb5':'#643354');
       const tip=[x+radius*.17,h,z];
       for(let n=0;n<7;n++)tri(base[n],base[(n+1)%7],tip,ice?'#baffff':'#894763',.17);
     }else{
       layer(.91,h*.55,rift?'#281729':'#a04228');
       layer(.89,h*.58,rift?lavaTint('#ff480a','#d88727'):'#fe9354',rift?.98:.25);
       layer(.76,h*.89,rift?'#361928':'#cd5c31');
       layer(.8,h,rift?'#4a202b':'#ff9856');
       for(let n=1;n<6;n++)tri(base[0],base[n],base[n+1],rift?'#201525':'#ffa465');
     }
   }
 }
 return upload(true);
}
function drawRoute(path,origin,points,open=!!course.open){
 path.setAttribute('d','M'+points.map(([x,y])=>(x*100).toFixed(1)+','+(y*100).toFixed(1)).join('L')+(open?'':'Z'));
 origin.setAttribute('cx',points[0][0]*100);origin.setAttribute('cy',points[0][1]*100);
}
// 切关时只重建当前地图，车辆、着色器及帧缓冲复用。
function loadCourse(index,generated){
 if(course?.code&&!cup&&!generated?.open&&!stars.includes(course.code)&&!recent.includes(course.code)&&course.id!==generated?.id){
   selections.delete(course.id);
 }
 for(const mesh of [road,rails,buildings,scenicEvent?.mesh]){
   if(mesh){gl.deleteVertexArray(mesh.vao);gl.deleteBuffer(mesh.buf)}
 }
 setTrack(index,generated);relief();
 road=makeRoad();rails=barriers();buildings=landscape();
 scenicEvent=scenicEventSpec();if(scenicEvent)scenicEvent.mesh=buildScenicEvent(scenicEvent);
 data=new Float32Array(65536);
 scene.setAttribute('aria-label',course.name+'赛道');
 $('picker').style.setProperty('--accent',blue);
 showRouteLabel();
 $('courseName').textContent=course.name;
 $('steps').replaceChildren(...courses.map((_,i)=>{
   const step=document.createElement('i');step.classList.toggle('current',!course.code&&i===courseIndex);return step;
 }));
 $('steps').hidden=!!course.code;
 drawRoute($('route'),$('origin'),path2D);
 readRecord(trialRuleFor(dailyRun));
}
