// 车身和尾焰共用喷口坐标。每个喷口按横向位置、高度、纵向位置、半宽、半高定义。
const fleet=[
 {code:'A01',name:'白昼',style:'双涡轮 · 分体尾翼',jets:[[-1.02,.43,-2.12,.35,.275],[1.02,.43,-2.12,.35,.275]]},
 {code:'S02',name:'赤焰',style:'单核涡轮 · 三角翼',jets:[[0,.55,-2.28,.54,.47]]},
 {code:'D03',name:'幻影',style:'宽体双舱 · 桥式尾翼',jets:[[-1.13,.45,-2.13,.39,.20],[1.13,.45,-2.13,.39,.20]]},
 {code:'N04',name:'雷霆',style:'四联推进器 · 重型装甲',jets:[[-1.28,.47,-2.18,.235,.26],[-.72,.47,-2.18,.235,.26],[.72,.47,-2.18,.235,.26],[1.28,.47,-2.18,.235,.26]]},
 {code:'X05',name:'极光',style:'水滴座舱 · 弧形光翼',jets:[[-.88,.39,-1.94,.34,.34],[.88,.39,-1.94,.34,.34]]},
 {code:'Z06',name:'奇点',style:'悬浮环翼 · 环形能量核',jets:[[0,.67,-2.22,.615,.605]]},
 {code:'L07',name:'流岚',style:'轻量双翼 · 快速出弯',jets:[[-1.02,.43,-2.12,.35,.275],[1.02,.43,-2.12,.35,.275]]},
 {code:'V08',name:'远航',style:'宽体长翼 · 高速巡航',jets:[[-1.13,.45,-2.13,.39,.20],[1.13,.45,-2.13,.39,.20]]}
];
// 前六个车型车号与 77/99 的历史索引固定，新车型车号排在特殊车号之后。
const modelNumber=model=>model<6?model:model+2;
// 车身顶点仍沿用场景的 13 浮点布局。材质和关节编号交给车辆着色器，整车一次绘制。
function makeRacer(id,lod){
 const originalId=id;
 if(id===6)id=0;else if(id===7)id=2;
 const detail=lod===2,near=lod>0;
 const white=0,red=1,violet=2,heavy=3,aqua=4,black=5;
 const paint=1,trim=2,glass=3,carbon=4,titanium=5,ion=6,stop=7,head=8,core=9,blade=10;
 const alloy='#95a6bf',dark='#182236',base='#ffffff';
 const shade=m=>m===carbon?dark:m===titanium?alloy:base;
 const face=(a,b,c,m,j=0,p)=>tri(a,b,c,shade(m),j,m,p,p,p);
 function panel(a,b,c,d,m,j=0,p){
   face(a,b,c,m,j,p);face(a,c,d,m,j,p);
 }
 function cap(points,m,j,p){
   for(let k=2;k<points.length;k++)face(points[0],points[k-1],points[k],m,j,p);
 }
 function join(a,b,m,j,p){
   for(let k=0;k<a.length;k++){
     const next=(k+1)%a.length;panel(a[k],a[next],b[next],b[k],m,j,p);
   }
 }
 function plate(top,h,m,j=0){
   const low=top.map(([x,y,z])=>[x,y-h,z]);
   cap(top,m,j);join(top,low,m===carbon?carbon:titanium,j);cap(low,carbon,j);
 }
 function line(a,b,w,m,j=0,dir=UP){
   const r=mul(unit(cross(sub(b,a),dir)),w/2);
   panel(sub(a,r),add(a,r),add(b,r),sub(b,r),m,j);
 }
 // 沿车身放样圆角截面，按相邻切线计算平滑法线。各行依次为 z、中心 x、半宽、底和顶。
 function shell(rows,m,power=.55){
   const n=detail?24:near?12:8;
   const curve=v=>Math.sign(v)*abs(v)**power;
   const rings=rows.map(([z,x,w,lo,hi])=>Array.from({length:n},(_,k)=>{
     const a=(k+.5)*TAU/n;
     return [x+w*curve(cos(a)),mix(lo,hi,.5+.5*curve(sin(a))),z];
   }));
   const normals=rings.map((ring,i)=>ring.map((v,k)=>{
     const tangent=sub(ring[(k+1)%n],ring[mod(k-1,n)]);
     return unit(cross(tangent,sub(rings[min(i+1,rings.length-1)][k],rings[max(0,i-1)][k])));
   }));
   for(let i=1;i<rings.length;i++)for(let k=0;k<n;k++){
     const next=(k+1)%n,at=cursor;
     panel(rings[i-1][k],rings[i][k],rings[i][next],rings[i-1][next],m);
     if(near){
       const a=normals[i-1],b=normals[i];
       [a[k],b[k],b[next],a[k],b[next],a[next]].forEach((v,j)=>data.set(v,at+j*13+3));
     }
   }
   cap(rings[0],m===glass?glass:carbon);cap(rings.at(-1),m);
 }
 const central=id===red||id===black;
 const tail=central?-1.66:-1.92,nose=[2.46,2.74,2.28,2.24,2.63,2.55][id];
 const width=[.73,.57,.65,.86,.67,.52][id];
 shell([[-1.8,0,.68,.08,.37],[-1.1,0,1.22,.01,.43],[.33,0,1.26,.02,.31],[1.82,0,.88,.1,.25]],carbon);
 shell([[tail,0,width*.82,.18,.61],[-1.32,0,width,.1,.75],[-.45,0,width*1.09,.16,.72],
   [.7,0,width*.96,.13,.64],[nose*.8,0,width*.62,.095,.4],[nose,0,width*.41,.16,.26]],paint,id===aqua?.84:.46);
 // 玻璃外壳、座舱边框和贯穿前鼻的纵向拉花。
 const hood=id===aqua?1.23:heavy===id?1.14:1.06;
 const cab=[[-1.29,0,width*.45,.56,.76],[-.77,0,width*.71,.59,hood-.12],[-.23,0,width*.79,.55,hood],
   [.35,0,width*.77,.53,hood-.025],[1.03,0,width*.59,.43,.82],[1.67,0,width*.32,.36,.493]];
 shell(cab.map(([z,x,w,l,h])=>[z,x,w+.042,l-.04,h-.05]),carbon,.8);
 shell(cab,glass,id===heavy?.42:.84);
 for(let k=1;k<cab.length;k++){
   const [z,,w,,h]=cab[k-1],[v,,r,,y]=cab[k];
   if(id!==aqua&&id!==black)line([0,h+.012,z],[0,y+.012,v],id===heavy?.2:.085,trim);
   if(near)for(const s of [-1,1])line([s*w*.87,h-(h-cab[k-1][3])*.24,z],[s*r*.87,y-(y-cab[k][3])*.24,v],.021,titanium);
 }
 line([0,.52,1.5],[0,.267,nose],id===red?.22:.115,trim);
 // 让散热鳍片靠在独立的背脊上，不穿过驾驶舱。
 shell([[-1.93,0,.22,.52,.676],[-1.45,0,.353,.57,.796],[-.86,0,.256,.676,hood-.092]],carbon,.42);
 if(id!==white&&id!==heavy)line([-.19,.257,nose+.01],[.19,.257,nose+.01],.045,head,0,AZ);
 for(const s of [-1,1]){
   const p=(x,y,z)=>[s*x,y,z];
   const wing=(pts,h,m,j=0)=>plate(pts.map(v=>p(...v)),h,m,j);
   const strip=(a,b,w,m,j=0,dir=UP)=>line(p(...a),p(...b),w,m,j,dir);
   const pod=(rows,m,round)=>shell(rows.map(([z,x,...rest])=>[z,x*s,...rest]),m,round);
   // 不同的前轮廓与独立侧舱。高精度模型增加翼面、鳍片、风道及装饰条。
   if(id===white){
     pod([[-2,1.02,.39,.11,.77],[-1.42,1.05,.465,.06,.87],[-.56,1.04,.39,.12,.75],[-.15,1.01,.24,.21,.48]],paint);
     pod([[.05,1.04,.25,.18,.4],[.78,1.08,.4,.08,.68],[1.51,1,.36,.09,.54],[2.23,.88,.19,.14,.245]],paint);
     wing([[1.08,.68,-.45],[1.36,.84,-1.23],[1.5,1.18,-2.03],[1.37,.68,-1.94]],.07,paint,1);
     wing([[.63,.86,-1.48],[1.34,1.08,-1.69],[1.5,1.18,-2.03],[.74,.95,-1.88]],.048,carbon,1);
     strip([.74,.95,-1.883],[1.5,1.18,-2.033],.033,stop,1,AZ);
     strip([.9,.776,-2],[1.08,.878,-1.42],.185,trim);
     strip([1.08,.878,-1.42],[1.16,.76,-.56],.12,trim);
     strip([1.11,.686,.78],[.96,.545,1.51],.13,trim);
     strip([.96,.545,1.51],[.83,.25,2.23],.12,trim);
   }else if(id===red){
     wing([[.18,.32,2.46],[.44,.6,.42],[1.58,.73,-1.88],[1.23,.38,-2.03],[.45,.28,-1.6]],.105,paint);
     pod([[-2.04,1.175,.25,.21,.57],[-1.06,1.06,.42,.09,.66],[.5,.83,.24,.16,.58],[2.31,.44,.065,.22,.31]],paint,.43);
     wing([[.65,.72,-.49],[1.4,.72,-1.15],[1.58,.94,-2.15],[.74,.72,-1.73]],.052,carbon,1);
     strip([1.57,.94,-2.15],[.74,.72,-1.73],.05,trim,1);
     wing([[.32,.69,-.44],[.48,1.29,-1.62],[.51,1.32,-1.81],[.63,.71,-1.62]],.055,trim,1);
     strip([1.34,.7,-1.55],[.51,.445,1.52],.05,carbon);
   }else if(id===violet){
     pod([[-2.04,1.13,.42,.15,.72],[-1.04,1.15,.42,.1,.74],[-.24,1.22,.29,.28,.6],[.18,1.28,.13,.33,.49]],paint,.44);
     pod([[.18,1.09,.27,.23,.46],[.78,1.12,.37,.08,.57],[1.68,1.19,.26,.08,.33],[2.26,1.25,.045,.12,.2]],trim);
     wing([[.81,.41,-.38],[.96,.72,-1.24],[1.17,.99,-2.04],[1.34,.53,-1.73]],.085,carbon);
     wing([[0,1.04,-1.67],[1.46,.98,-1.55],[1.6,1.13,-2.17],[0,1.13,-2.015]],.075,paint,1);
     strip([0,1.11,-2.023],[1.6,1.11,-2.18],.042,ion,1,AZ);
     wing([[1.44,.68,-.84],[1.55,1.26,-1.54],[1.62,1.36,-1.99],[1.51,.46,-1.85]],.065,trim,1);
   }else if(id===heavy){
     pod([[-2.09,1,.55,.11,.84],[-1.04,1.04,.54,.06,.9],[-.38,1.09,.42,.13,.69]],carbon,.29);
     pod([[-1.91,1,.54,.56,.86],[-1.05,1.06,.53,.53,.95],[-.45,1.06,.415,.47,.75]],paint,.3);
     pod([[-.22,1.15,.35,.06,.51],[.66,1.13,.415,.035,.79],[1.66,1.12,.36,.08,.61],[2.02,1.06,.27,.09,.31]],paint,.29);
     wing([[.24,1.01,-1.23],[1.48,1.05,-1.46],[1.48,1.08,-1.99],[.24,1.06,-1.82]],.1,trim,1);
     strip([.82,.68,-1.2],[.82,1.07,-1.6],.16,titanium,1,AZ);
     for(let i=0;i<4;i++)strip([.8+.145*i,1.071,-1.57],[.94+.145*i,1.09,-1.91],.07,carbon,1);
   }else if(id===aqua){
     pod([[-1.85,.88,.36,.02,.77],[-1.2,1.02,.425,.02,.79],[-.42,1.13,.31,.06,.59],[.42,1.18,.17,.17,.46],[1.54,1.04,.29,.11,.53],[2.38,.52,.07,.16,.245]],paint,.94);
     for(let i=0;i<(near?8:4);i++){
       const edge=(k,r)=>{const t=k/(near?8:4);return [.79+.72*sin(t*2.08)+r,.56+.68*t*t,-.14-2.11*t+r*.68]};
       wing([edge(i,0),edge(i,.14),edge(i+1,.14),edge(i+1,0)],.055,trim,1);
       strip(edge(i,0),edge(i+1,0),.044,ion,1);
     }
     strip([.63,.26,2.28],[1.07,.536,1.54],.042,ion);
   }else{
     pod([[-1.97,1.26,.17,.22,.45],[-1.35,1.12,.32,.08,.61],[.21,.97,.38,.105,.65],[1.57,.78,.26,.16,.43],[2.31,.64,.09,.21,.27]],paint,.4);
     wing([[.63,.61,.54],[1.16,.87,-.44],[1.64,1.235,-2.28],[1.17,.66,-1.46]],.074,paint,1);
     wing([[.75,.73,-.26],[1.12,.77,-.76],[1.58,1.21,-2.2],[1.33,1.09,-1.89]],.028,trim,1);
     strip([1.32,.45,-1.97],[.64,.29,2.28],.044,trim);
     strip([.71,.71,-1.9],[1.51,1.15,-2.18],.073,ion,1,AZ);
   }
   // 复合材料底板与分流器，制动灯的轮廓跟随车尾宽度。
   const x=id===red?.57:id===black?.72:.02;
   const end=central?1.38:id===heavy?.405:id===aqua?.48:.63;
   const y=central?.46:.355,z=central?-2.06:-1.952;
   const tip=y+(id===violet?-.07:id===heavy?0:central?.14:.087);
   strip([x,y,z],[end,tip,z],.163,carbon,0,AZ);
   strip([x,y+.025,z-.012],[end,tip+.025,z-.012],.052,stop,0,AZ);
   strip([x+.04,y-.057,z-.016],[end-.05,tip-.058,z-.016],.021,stop,0,AZ);
   const fx=[.86,.55,1.18,1.08,.77,.67][id],fz=[2.12,2.06,1.92,1.954,2.14,2.09][id];
   const lampY=[.318,.361,.264,.367,.332,.327][id];
   wing([[fx-.19,lampY,fz],[fx+.17,lampY,fz-.085],[fx+.175,lampY+.09,fz-.27],[fx-.13,lampY+.089,fz-.18]],.06,carbon);
   strip([fx-.18,lampY+.009,fz+.008],[fx+.16,lampY+.011,fz-.076],.036,head,0,AZ);
   wing([[.46,.19,1.02],[1.35,.18,1.14],[1.415,.155,1.83],[fx-.13,.141,fz+.14]],.062,carbon);
   // 新车型即使在远景也有独立剪影：流岚前掠翼，远航宽体桥翼。
   if(originalId===6){
     wing([[.72,.42,1.5],[1.3,.48,.68],[1.7,.5,.05],[1.25,.37,1.3]],.08,trim);
   }else if(originalId===7){
     wing([[.64,.72,-1.04],[1.66,.79,-1.14],[1.82,1.04,-2.03],[.68,.86,-1.91]],.12,paint,1);
   }
   if(near){
     // 近景加厚座舱与侧舱的过渡，远景仍沿用原有轻量轮廓。
     wing([[.49,.57,.63],[.83,.49,.45],[1.03,.56,-.58],[.51,.68,-.65]],.09,paint);
     strip([.55,.71,-.75],[.91,.59,-.93],.065,titanium);
     wing([[.63,.46,-1.02],[1.15,.48,-1.26],[1.32,.54,-1.91],[.68,.49,-1.9]],.11,carbon);
     strip([.7,.52,-1.9],[1.24,.55,-1.9],.045,stop,0,AZ);
     if(originalId>=6){
       wing([[.78,.77,-.65],[1.52,.88,-1.28],[1.57,1.03,-1.87],[.86,.85,-1.66]],.065,originalId===6?trim:carbon,1);
       strip([.85,.87,-1.66],[1.55,1.05,-1.87],.055,ion,1);
       if(originalId===6){
         wing([[.7,.42,1.52],[1.02,.51,.75],[1.42,.54,.15],[1.14,.39,1.36]],.045,trim);
         strip([.78,.46,1.5],[1.37,.58,.18],.043,ion);
       }else{
         wing([[.55,.82,-1.2],[1.58,1.08,-1.38],[1.68,1.16,-2.18],[.65,.94,-1.95]],.09,paint,1);
         strip([.68,.96,-1.96],[1.65,1.18,-2.19],.058,ion,1,AZ);
       }
     }
     strip([.51,.105,1.54],[1.24,.1,.6],.047,ion);
     strip([1.25,.1,.6],[1.46,.105,-1.58],.065,ion);
     wing([[.71,.185,1.29],[1.36,.225,.51],[1.5,.218,-1.65],[.59,.16,-1.4]],.083,carbon);
     if(originalId===3){
       // 雷霆重型侧舱体积较大：补充外侧护板、散热脊与红色识别条，避免近景细节被侧舱整体遮住。
       pod([[-1.88,1.44,.16,.5,.86],[-1.12,1.48,.18,.53,.93],[-.52,1.4,.13,.55,.78]],carbon,.36);
       strip([1.6,.55,-1.84],[1.64,.7,-1.12],.05,titanium,1);
       strip([1.608,.585,-1.78],[1.638,.675,-1.2],.022,stop,1,AZ);
       wing([[1.34,.9,-1.88],[1.58,.84,-1.84],[1.64,.94,-1.34],[1.4,.99,-1.28]],.05,trim,1);
       wing([[1.5,.45,1.46],[1.62,.54,1.3],[1.65,.63,.22],[1.54,.55,.06]],.045,trim,1);
       strip([1.12,.63,1.6],[1.08,.475,1.94],.05,titanium,1);
       strip([1.34,.52,1.7],[1.25,.45,1.92],.032,stop,1,AZ);
       strip([1.36,.975,-1.82],[1.56,.94,-1.36],.032,stop,1,AZ);
     }
     for(let k=0;k<3;k++){
       const x=.11+k*.145;
       wing([[x,.24,-1.93],[x+.04,.24,-1.93],[x+.04,.14,-1.5],[x,.14,-1.5]],.172,titanium);
     }
     for(let i=0;i<(detail?6:3);i++){
       const z=-1.459+i*.108,y=.811+(hood-.888)*i*.108/.59;
       strip([.034,y,z],[.32-i*.018,y,z],.075,titanium,2);
       strip([.05,y+.006,z],[.277-i*.016,y+.006,z],.016,ion,2);
     }
   }
 }
 // 分层喷口：外壳、可扩张喷瓣、光环、涡轮和内凹核心。悬浮环翼留出中心孔。
 for(const [x,y,z,w,h] of fleet[originalId].jets){
   const count=id===violet?8:detail?32:near?16:8;
   const ring=(scale,d,spin=0)=>Array.from({length:count},(_,k)=>{
     const a=TAU*(k+.5)/count+spin,round=id===violet?.42:1;
     const q=f=>Math.sign(f)*abs(f)**round;
     return [x+w*scale*q(cos(a)),y+h*scale*q(sin(a)),z+d];
   });
   const origin=[x,y],rim=ring(1,0),lip=ring(.92,-.045),bore=ring(.78,-.044);
   join(ring(1.08,.23),rim,carbon,3,origin);join(rim,lip,titanium,3,origin);
   join(lip,ring(.84,-.05),ion,3,origin);join(ring(.84,-.05),bore,carbon,3,origin);
   join(bore,ring(.68,.081),titanium,3,origin);
   cap(ring(.692,.079),carbon);
   if(near){
     const a=ring(.7,.052),b=ring(.372,.024,.18);
     for(let k=0;k<count;k+=2)panel(a[k],a[k+1],b[k+1],b[k],titanium,4,origin);
     join(ring(.51,.014),ring(.47,.013),ion);
   }
   join(ring(.37,.028),ring(.3,-.015),ion);cap(ring(.304,-.016),core);
   if(id===black||id===aqua){
     join(ring(1.17,-.08),ring(1.24,-.08),trim);
     join(ring(1.18,-.095),ring(1.204,-.095),ion);
     join(ring(1.24,-.08),ring(1.24,.035),carbon);
   }
   // 尾焰的根与尖使用独立关节，停机收回，车头方向由深度缓存遮挡。
   const root=ring(.275,-.018),tip=ring(.036,-.86);
   for(let k=0;k<count;k++){
     const next=(k+1)%count;
     // panel 生成两组三角形，按顶点设置尖端关节，避免细喷口的根部随尾焰一起拉长。
     const at=cursor;
     panel(root[k],root[next],tip[next],tip[k],blade,5,origin);
     for(const j of [2,4,5])data[at+j*13+9]=6;
   }
 }
 // 上传前记录竖屏展示视角下的车身轮廓，跳过尾焰。每款车仅在首次生成时计算。
 let portrait;
 if(detail){
   let left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
   for(let i=0;i<cursor;i+=13){
     if(data[i+9]>=5)continue;
     const x=data[i]-showEye[0],y=data[i+1]+.31-showEye[1],z=data[i+2]-showEye[2];
     const u=x/z,v=y/sqrt(x*x+z*z);
     left=min(left,u);right=max(right,u);low=min(low,v);high=max(high,v);
   }
   const yaw=(Math.atan(left)+Math.atan(right))*.5;
   portrait={yaw,width:2*Math.tan(Math.atan(right)-yaw),low:Math.atan(low),high:Math.atan(high)};
 }
 const mesh=upload();
 mesh.portrait=portrait;
 return mesh;
}
