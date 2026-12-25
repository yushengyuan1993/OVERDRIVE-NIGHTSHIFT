// ENGINE
const moreTools=$('moreTools'),toolsBar=moreTools.parentElement;
function closeMoreTools(){toolsBar.classList.remove('more-open');moreTools.setAttribute('aria-expanded','false')}
moreTools.onclick=()=>{const open=toolsBar.classList.toggle('more-open');moreTools.setAttribute('aria-expanded',String(open))};
// 除“更多”按钮自身（由 onclick 切换）外，点击面板项、工具栏其他按钮或页面空白都关闭菜单。
document.addEventListener('click',event=>{if(!event.target.closest||!event.target.closest('#moreTools'))closeMoreTools()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&toolsBar.classList.contains('more-open')){closeMoreTools();moreTools.focus()}});
const gl=scene.getContext('webgl2',{antialias:false,alpha:false,powerPreference:'high-performance'});
if(!gl){
 $('home').innerHTML='<p style="margin:22vh 10vw">这条赛道需要 WebGL 2。请在浏览器中开启硬件加速后刷新。</p>';
 $('help').onclick=()=>$('guide').showModal();$('understood').onclick=()=>$('guide').close();
 $('guideMix').hidden=true;
 $('sound').hidden=$('garageButton').hidden=$('difficulty').hidden=$('careerButton').hidden=true;
 return;
}
function program(vs,fs){
 const p=gl.createProgram();
 for(const [source,type] of [[vs,gl.VERTEX_SHADER],[fs,gl.FRAGMENT_SHADER]]){
   const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+source);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
   gl.attachShader(p,s);gl.deleteShader(s);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const u={};
 for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const {name}=gl.getActiveUniform(p,i);u[name.split('[')[0]]=gl.getUniformLocation(p,name);
 }
 return {p,u};
}
const screenVS=`
out vec2 uv;
void main(){
 uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
 gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const atmosphere=`
uniform vec3 horizon,zenith;
uniform int zone;
uniform vec3 front; // 云量、雾量、闪电亮度
uniform vec3 mistTint;
uniform sampler2D weatherMap;
float field(vec2 p){return texture(weatherMap,p).r;}
float hash(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
vec3 haze(vec3 ray){
 float f=clamp(ray.y,0.,1.);
 vec3 base=mix(horizon,zenith,smoothstep(.0,.59,f));
 float glow=pow(max(0.,dot(ray,normalize(vec3(-.45,.12,.94)))),5.);
 base+=(zone==0?vec3(.46,.015,.156):horizon*.24)*glow*exp(-f*3.);
 base=mix(base,mistTint,front.y*(.96-.75*smoothstep(.0,.65,f)));
 return base+front.z*vec3(.19,.22,.31);
}`;
const sky=program(screenVS,`
in vec2 uv;uniform mat3 cam;uniform vec2 extent;uniform float time;out vec4 frag;
uniform float strike,cloudShift;
`+atmosphere+`
void main(){
 vec3 ray=normalize(cam*vec3((uv*2.-1.)*extent,1.));
 vec3 sky=haze(ray);
 vec3 moon=normalize(zone==0?vec3(-.33,.42,1.):vec3(.48,.225,1.));
 vec3 delta=ray-moon;
 float d=length(delta);
 if(zone==0||zone==2||zone==4){
   vec2 p=(ray.xy+ray.z*.35)*240.;
   float star=step(.992,hash(floor(p)))*(1.-smoothstep(.0,.23,length(fract(p)-.5)));
   sky+=star*smoothstep(.075,.34,ray.y)*.8;
 }
 if(zone==2){
   float arc=ray.x*7.+ray.z*4.+time*.2;
   float band=ray.y-.22-.09*sin(arc)-.042*cos(arc*2.7+time*.17);
   float wave=.57+.18*cos(ray.x*50.+ray.z*80.+time*.4)+.16*sin(ray.z*180.+ray.x*216.+band*8.);
   sky+=vec3(.08,.95,.59)*exp(-abs(band)*7.)*wave*smoothstep(-.04,.018,band);
   sky+=vec3(.38,.21,.86)*exp(-abs(band-.12)*10.)*wave;
   sky+=vec3(.08,.58,.45)*wave*exp(-abs(band)*45.);
 }else if(zone==4){
   vec2 q=vec2(dot(delta,normalize(vec3(1.,0.,-.48))),delta.y);
   float rings=length(vec2(q.x,q.y*5.-q.x*1.25));
   float band=smoothstep(.23,.235,rings)*(1.-smoothstep(.36,.365,rings));
   sky=mix(sky,vec3(.89,.61,1.)*(.68+.18*sin(rings*272.)),band*step(0.,q.y-q.x*.25));
   vec3 planet=mix(vec3(.12,.045,.26),vec3(.69,.44,.94),smoothstep(-.14,.12,q.y+q.x*.7));
   float lat=q.y+q.x*.18+.012*sin(q.x*27.+time*.15);
   planet*=.86+.09*sin(lat*175.)+.18*field(vec2(q.x*.05+time*.001,lat*2.6));
   sky=mix(sky,planet,1.-smoothstep(.175,.178,d));
   sky+=vec3(.65,.47,1.)*.6*exp(-abs(d-.177)*110.);
   sky+=vec3(.91,.62,1.)*band*(.68+.18*sin(rings*272.))*step(q.y-q.x*.25,0.);
 }else{
   vec3 light=zone==0?vec3(.74,.96,1.):zone==5?vec3(1.,.36,.12):vec3(1.,.93,.61);
   float radius=zone==3?.064:.122;
   sky+=light*(.28*exp(-d*4.)+.25*exp(-abs(d-radius)*49.));
   float disc=1.-smoothstep(radius-.002,radius,d);
   if(zone==1&&delta.y<0.)disc*=smoothstep(.12,.23,fract(delta.y*52.));
   sky=mix(sky,light,disc);
 }
 // 天空与镜面共用世界方向，云层和闪电在倒影中保持一致。
 if(front.x>.001){
   vec2 p=ray.xz*.027/max(.09,ray.y+.12)+vec2(cloudShift,0.);
   float n=.56*field(p)+.28*field(p*2.6)+.16*field(p*5.8);
   float cover=front.x*smoothstep(.54-front.x*.34,.74,n)*smoothstep(-.03,.16,ray.y);
   vec3 clouds=mistTint*(1.13-n*.85)+vec3(.32,.41,.6)*front.z;
   sky=mix(sky,clouds,cover);
   sky=mix(sky,mistTint,front.y*front.y*.58);
 }
 if(front.z>.001&&ray.y>0.){
   float h=ray.y;
   float jag=field(vec2(h*.28,strike))-.5;
   float arc=sin(atan(ray.x,ray.z)*3.+strike+h*.57+jag*.13+.03*field(vec2(h*1.4,strike)));
   vec3 bolt=zone==4?vec3(.57,.39,1.):vec3(.64,.82,1.);
   sky+=bolt*front.z*(1.-smoothstep(.2,.6,h))*(2.1*exp(-abs(arc)*108.)+.46*exp(-abs(arc)*7.));
 }
 frag=vec4(sky,1.);
}`);
const city=program(`
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 col;
layout(location=3)in vec2 tex;layout(location=4)in float category;
uniform mat3 axes,cam;uniform vec3 origin,eye;uniform vec2 extent;
uniform float worldTime;
out vec3 N,P;out vec4 C;out vec2 uv;flat out int kind;
void main(){
 P=origin+axes*p;N=axes*n;C=col;uv=tex;kind=int(category+.5);
 if(kind==9){
   float a=worldTime*.72;
   P.xy=tex+mat2(cos(a),sin(a),-sin(a),cos(a))*(P.xy-tex);
 }else if(kind==10){
   P.xz+=tex*(fract(worldTime*.17+C.a)-.5);
 }else if(kind==11){
   float a=fract(worldTime*.43+C.a);
   P+=vec3(tex.x*a,154.*a*(1.-a),tex.y*a);
 }
 vec3 v=(P-eye)*cam;
 gl_Position=vec4(v.xy/extent,1.00053*v.z-.4001,v.z);
}`,`
in vec3 N,P;in vec4 C;in vec2 uv;flat in int kind;
uniform vec3 eye;uniform vec2 size;uniform sampler2D mirror,atlas;
uniform float t,trackLen,eventOpacity,eventTint;uniform vec3 spots[6];uniform int carCount,openRoute;
uniform vec3 surface; // 路面水量、降雨强度、积雪
uniform int deck;
uniform bool fixedRift;
uniform float roadDetail;
out vec4 frag;
`+atmosphere+`
float stripe(float v,float r,float aa){return 1.-smoothstep(r-aa,r+aa,abs(v));}
float windows(vec2 z){
 vec2 id=floor(z);
 float h=hash(id);
 vec2 pixel=abs(fract(z)-.5);
 vec2 edge=smoothstep(vec2(.24,.21),vec2(.36,.34),pixel);
 return (1.-edge.x)*(1.-edge.y)*step(.36,h)*(.25+.68*hash(floor(id/vec2(3,5))))*(.25+h*.77);
}
void main(){
 vec3 delta=P-eye;float dist=length(delta);
 vec3 V=-normalize(delta),normal=normalize(N);
 if(dot(normal,V)<0.)normal=-normal;
 vec3 c=C.rgb;
 if(kind==1){
   float x=uv.x,z=uv.y,ax=abs(x);
   vec2 noise=vec2(hash(floor(uv*vec2(41.,21.))),hash(floor(uv*vec2(9.,30.))))-.5;
   vec2 sampleAt=gl_FragCoord.xy/size+noise*vec2(.0032,.022)/(1.+dist*.022);
   float pool=0.,frost=0.;
   if(surface.x+surface.z>.001){
     float patchiness=field(uv*vec2(.005,.002))*.74+field(uv*.014)*.26;
     pool=surface.x*smoothstep(.19,.78,patchiness);
     frost=surface.z*clamp(.06+.72*smoothstep(5.8,9.5,ax)+.35*patchiness,0.,1.);
     sampleAt.y+=surface.y*(field(uv*.03+vec2(0.,t*.09))-.5)*.018;
   }
   vec3 refl=texture(mirror,sampleAt).rgb;
   float aa=clamp(fwidth(x)*.65,.005,.18);
   float lane=abs(mod(x+2.5,5.)-2.5);
   float markings=stripe(lane,.055,aa)*step(5.,mod(z,12.))*(1.-smoothstep(6.,9.,ax));
   float az=clamp(.6*fwidth(z),.01,.32);
   float joint=stripe(mod(z+3.,6.)-3.,.045,az);
   float white=stripe(ax-8.85,.062,aa);
   float edge=stripe(ax-9.45,.09,aa);
   // 材质沿赛道展开，车辙和裂隙不会随车移动。先算干燥基底，再统一覆盖天气与指引。
   float section=mix(C.r,C.g,smoothstep(5.,9.,ax));
   float detail=1.-smoothstep(12.,68.*roadDetail,dist);
   float grain=noise.x*detail;
   float mottling=field(uv*vec2(.005,.002))-.5;
   float tracks=abs(abs(mod(x+.14*mottling+2.5,5.)-2.5)-1.04);
   float rut=1.-smoothstep(.12,.48,tracks);
   float reflectivity=.38;
   float seam=stripe(lane,.032,aa);
   vec3 paint=vec3(.49,.60,.63);
   if(deck==0){
     float tar=abs(field(uv*vec2(.002,.0008))-.46);
     float rib=stripe(mod(z+.25,.5)-.25,.045,az)*detail;
     c=vec3(.062,.081,.12)+grain*.047+.04*mottling-.02*rut;
     c+=section*(vec3(.067,.078,.096)-.074*rib-.042*joint);
     c*=1.-.35*stripe(tar,.007,.012)*detail;
     reflectivity=.38-section*.16;
   }else if(deck==1){
     float slab=hash(floor(vec2(x/5.,z/6.)));
     float tooth=stripe(mod(z+.42,.84)-.42,.085,az)*detail;
     vec3 concrete=vec3(.41,.375,.35)+.05*slab+.062*grain+.04*mottling-.045*rut;
     vec3 bridge=vec3(.188,.202,.238)+.05*grain-.053*tooth;
     c=mix(concrete,bridge,section)*(1.-.44*max(joint,seam)*detail);
     c+=section*.09*stripe(mod(z+2.84,6.)-3.,.055,az)*detail;
     reflectivity=.135+.24*section;
     paint=vec3(.55,.48,.34);
   }else if(deck==2||deck==5){
     // 扰动两层脉络，冰面保留深浅层次，火山岩的熔光集中在路肩。
     vec2 p=uv*vec2(1.14,.83)+.34*mottling;
     float vein=abs(sin(p.x*.86+p.y*.52)+.72*cos(p.y*1.35-p.x*.41)+.26*mottling);
     float line=stripe(vein,.022,clamp(fwidth(vein)*.6,.012,.13))*detail;
     float rim=exp(-vein*6.);
     if(deck==2){
       vec3 snow=vec3(.39,.53,.65)+grain*.074+mottling*.10-rut*.084;
       vec3 ice=vec3(.045,.265,.395)+vec3(.33,.62,.69)*(line*.65+rim*.28)+.12*mottling;
       c=mix(snow,ice,section);
       reflectivity=.105+.36*section;
       markings*=.72-.29*section;
     }else{
       vec3 rock=vec3(.083,.048,.077)+.069*mottling+.048*grain;
       rock+=vec3(1.,.24,.03)*(line+.34*rim)*smoothstep(.0,.31,mottling+.1)*smoothstep(1.,8.,ax);
       vec3 steel=vec3(.214,.18,.192)*(1.-.48*max(joint,seam))+.046*grain;
       c=mix(rock,steel,section);
       reflectivity=.22+.17*section;
       paint=vec3(.85,.52,.33);
     }
   }else if(deck==3){
     float sand=field(uv*vec2(.018,.028))-.5;
     float ripple=sin(z*7.6+sin(x*1.9)*1.4+x*2.+mottling);
     float tread=stripe(mod(z+x*.36+.22,.44)-.22,.045,az);
     c=mix(vec3(.46,.195,.089),vec3(.73,.407,.18),section);
     c+=grain*.09+.14*mottling+.066*sand+.048*detail*section*ripple;
     c*=1.-rut*(.22+.11*tread*detail);
     reflectivity=.068;
     paint=vec3(.62,.48,.29);
     markings*=.6+.35*sand;
   }else{
     vec2 cell=vec2(1.73205,1.)*2.;
     vec2 a=abs(mod(uv,cell)-.5*cell),b=abs(mod(uv+.5*cell,cell)-.5*cell);
     vec2 h=dot(a,a)<dot(b,b)?a:b;
     float hex=1.-max(h.y,dot(h,vec2(.866025,.5)));
     float grid=stripe(hex,.024,max(.012,fwidth(hex)*.55))*detail;
     c=mix(vec3(.112,.105,.206),vec3(.11,.041,.274),section);
     c+=vec3(.27,.4,.79)*grid*(.3+.44*section);
     c+=vec3(.05,.25,.42)*section*(.5+.5*cos(x*1.28+z*.47));
     c*=1.-.33*max(seam,joint)*(1.-section);
     reflectivity=.36+.15*section;
   }
   c=c*(1.-pool*.68)+refl*(reflectivity*(1.+.45*smoothstep(3.,35.,dist)+grain*.24)+.48*pool);
   c=mix(c,vec3(.53,.67,.79)+grain*.105,frost);
   // 雪地压低大面积高光，车道线和路肩仍保留高对比度。
   if(deck==2)c-=max(c-.54,vec3(0.))*.46;
   c+=paint*(markings+white);
   c+=vec3(.08,.57,.88)*(edge+.17*exp(-abs(9.45-ax)));
   // 棋盘线横跨首尾两段，覆盖非周期纹理的接缝，浅色雪地也能看清终点。
   float finish=openRoute==1?z-trackLen:(z>trackLen*.5?z-trackLen:z);
   if(abs(finish)<2.){
     float tile=mod(floor(finish/.75)+floor(x/.75),2.);
     vec3 flag=mix(vec3(.033,.056,.10),vec3(.84,.9,.98),tile);
     float border=smoothstep(1.5-az,1.5+az,abs(finish));
     flag=mix(flag,vec3(.09,.16,.24),border);
     c=mix(c,flag,1.-smoothstep(1.68,1.68+az,abs(finish)));
   }
   for(int i=0;i<6;i++){
     if(i>=carCount)break;
     vec3 s=spots[i];vec2 q=vec2(x-s.x,openRoute==1?z-s.y:mod(z-s.y+trackLen*.5,trackLen)-trackLen*.5);
     if(abs(q.x)<5.5&&abs(q.y)<14.){
       float occlusion=1.-smoothstep(.44,1.5,length(q*vec2(.57,.4)));
       c*=1.-.86*occlusion;
       float light=deck==2?.50:1.;
       c+=vec3(.016,.5,.85)*exp(-.42*dot(q,q))*.58*light;
       c+=vec3(.03,.64,.99)*exp(-abs(abs(q.x)-1.05)*2.4-abs(q.y+2.45)*.56)*(.51+s.z*.64)*light;
       c+=vec3(.16,.21,.24)*exp(-abs(q.x)*.5-abs(q.y-4.)*.15)*smoothstep(1.,4.,q.y)*light;
       float beam=abs(abs(q.x)-.78)/(.32+max(q.y,0.)*.21);
       c+=vec3(.24,.39,.49)*front.y*exp(-beam*beam)*smoothstep(1.,3.,q.y)*(1.-smoothstep(4.,14.,q.y));
     }
   }
 }else if(kind==6){
   // 海面和熔岩沿世界坐标采样，不随摄像机移动。
   vec2 p=P.xz;
   float wave=sin(p.x*.56+sin(p.y*.32)+t)*sin(p.y*.81-t*.76);
   if(openRoute==1){
     c=mix(vec3(.035,.22,.30),vec3(.12,.58,.64),.45+.3*wave);
   }else if(zone==5){
     float crack=abs(sin(p.x*.31+wave*.4)+cos(p.y*.41)+wave*.5);
     c=mix(fixedRift?vec3(.29,.11,.025):vec3(.36,.032,.01),fixedRift?vec3(.78,.42,.10):vec3(1.,.48,.04),exp(-crack*3.2));
   }else if(zone==0){
     c=vec3(.018,.054,.13)+vec3(.07,.37,.57)*(.5+.5*wave)*pow(1.-abs(V.y),3.);
   }else{
     c=mix(vec3(.048,.12,.26),horizon,(.14+.62*pow(1.-abs(V.y),3.)));
     c+=vec3(.91,.50,.18)*pow(max(0.,dot(-V.xz,normalize(vec2(.48,1.)))),16.)*(.44+.46*wave);
     float foam=smoothstep(.69,.94,wave)*smoothstep(.03,.21,abs(V.y));
     c+=vec3(.65,.66,.72)*foam;
   }
 }else if(kind==7){
   // 洞壁的纵向光路沿里程连续采样，经过弯道时不会在网格接缝处跳动。
   float lane=fract(uv.x),seam=fract(uv.y/12.);
   float line=1.-smoothstep(.012,.041,abs(lane-.5));
   float pulse=pow(.5+.5*cos(uv.y*.083-t*2.3),5.);
   float facet=.58+.31*abs(normal.y)+.16*normal.x;
   c*=facet*(.75+.25*field(uv*vec2(.013,.002)));
   if(zone==2||zone==5){
     float veins=abs(field(uv*vec2(.10,.007))-.52);
     c+=exp(-veins*40.)*(zone==2?vec3(.48,.95,1.):fixedRift?vec3(.78,.39,.08):vec3(1.,.26,.014))*(.42+pulse*.65);
   }else if(zone==4){
     float cell=fract(uv.x*9.);
     float stream=smoothstep(.86,.99,cell)*pow(fract(uv.y*.022+t*.74+hash(vec2(floor(uv.x*9.),0.))),5.);
     c=vec3(.053,.023,.17)+vec3(.17,.045,.36)*pulse;
     c+=vec3(.52,.73,1.)*(line+stream)+vec3(.28,.08,.62)*smoothstep(.91,1.,seam);
   }else{
     c*=.74+.26*smoothstep(.0,.09,seam);
     c+=mix(vec3(.1,.9,1.),vec3(.82,.24,1.),step(.5,fract(uv.x*.5)))*line*(.57+.75*pulse);
     c+=vec3(.36,.58,.94)*(1.-smoothstep(.02,.03,seam));
     if(zone==0){
       float dash=fract(uv.y/8.-t*.53-abs(lane-.5)*1.3);
       c+=vec3(.17,.84,1.)*smoothstep(.78,.88,dash)*stripe(lane-.5,.21,.02)*(.3+.7*pulse);
     }
   }
 }else if(kind==13){
   // 海湾水下风格的静态洞壁：以路程渐变衔接洞口与内部，避免闪烁。
   float s=uv.y/trackLen;
   float interior=smoothstep(.56,.575,s)*(1.-smoothstep(.625,.64,s));
   float lane=fract(uv.x),seam=fract(uv.y/24.);
   float light=1.-smoothstep(.025,.07,abs(lane-.5));
   c=mix(vec3(.42,.66,.67),vec3(.075,.22,.29),interior);
   c+=vec3(.18,.54,.58)*light+vec3(.04,.16,.18)*(1.-smoothstep(.015,.035,seam));
 }else if(kind==8){
   float streams=field(vec2(uv.x*.19,(uv.y-t*.64)*.085))*.65+.35*field(vec2(uv.x*.52,uv.y*.22-t*.35));
   c*=.52+streams*.86;
   c+=smoothstep(.45,.9,streams)*(openRoute==1?vec3(.24,.7,1.):zone==5?vec3(.64,.58,.06):zone==2?vec3(.34,.7,1.):vec3(.64,.37,.14));
 }else if(kind==12){
   vec2 p=P.xz;
   float fault=abs(sin(p.x*.077+sin(p.y*.13)*.31)+cos(p.y*.052)+.13*field(p*.025));
   c=mix(vec3(.055,.17,.32),vec3(.32,.68,.82),smoothstep(.02,.16,fault));
   c+=vec3(.42,.77,.85)*exp(-abs(fault-.12)*41.);
 }else if(kind==10||kind==11){
   c=C.rgb;
 }else if(kind==2){
   vec2 grid=uv*vec2(.61,.31);
   float l=windows(grid);
   float section=hash(floor(grid/vec2(6.,11.)));
   float bars=step(.88,fract(grid.y))*.05;
   c=vec3(.03,.054,.11)*(1.+section*.42)+bars*C.rgb;
   c+=l*mix(C.rgb,vec3(.86,.7,.53),step(.88,section))*.86;
   c+=step(.975,fract(grid.x/8.))*.12*C.rgb;
 }else if(kind==3){
   vec4 sign=texture(atlas,uv);
   c=sign.rgb*(.88+.1*sin(uv.y*3900.+t*5.));
   if(zone==0)c+=vec3(.14,.35,.46)*pow(.5+.5*sin(uv.y*32.+t*2.),12.);
 }else if(kind==4){
   float h=fract(uv.y*3.-t*1.7-abs(uv.x-.5)*.92);
   c=mix(vec3(.015,.24,.33),vec3(.26,1.,1.),step(.5,h));
   c+=vec3(.06,.46,.39)*step(.465,abs(uv.x-.5));
 }else{
   float rim=pow(1.-max(0.,dot(normal,V)),3.);
   float diffuse=max(0.,dot(normal,normalize(vec3(-.4,.9,-.34))));
   vec3 highlight=reflect(-V,normal);
   float shine=pow(max(0.,dot(highlight,normalize(vec3(.32,.72,.5)))),18.);
   vec3 lit=c*(vec3(.28,.34,.51)+diffuse*vec3(.62,.6,.58));
   lit+=rim*vec3(.08,.16,.23)+shine*vec3(.54,.68,.84);
   c=mix(lit,C.rgb,C.a);
 }
 float mist=smoothstep(mix(24.,10.,front.y),mix(395.,79.,front.y),dist);
 c+=front.z*(c*.28+vec3(.05,.07,.12));
 c=mix(c,haze(-V),mist*(.92+.08*front.y));
 frag=vec4(c*mix(1.,.55,eventTint),mix(1.,clamp(eventOpacity,0.,1.),eventTint));
}`);
// 单独的车身程序让场景继续使用原有材质。关节在局部空间运动，倒影、车库与赛道共享同一姿态。
const racer=program(`
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 col;
layout(location=3)in vec2 pivot;layout(location=4)in float category;
uniform mat3 axes,cam;uniform vec3 origin,eye;uniform vec2 extent,offset;
uniform vec4 motion; // 速度、制动、侧滑方向、推进功率
uniform float clockTime,over;
out vec3 N,P,local;out float trail;flat out int mat;
mat2 rotateBy(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 vec3 q=p,normal=n;mat=int(category+.5);
 int joint=int(col.a+.5);
 trail=0.;
 if(joint==1){
   float deployment=motion.y*.48+abs(motion.z)*.14+motion.z*sign(p.x)*.12+over*.31;
   mat2 turn=rotateBy(deployment-motion.x*.058);
   vec2 hinge=vec2(.7,-1.14);
   q.yz=hinge+turn*(q.yz-hinge);normal.yz=turn*normal.yz;
   q.x*=1.+over*.07;
 }else if(joint==2){
   q.y+=over*(.048+.08*fract((p.z+1.5)/.108));
 }else if(joint==3){
   q.xy=pivot+(p.xy-pivot)*(1.+motion.w*.083+over*.052);
 }else if(joint==4){
   mat2 turn=rotateBy(clockTime*1.4);
   q.xy=pivot+turn*(p.xy-pivot);normal.xy=turn*normal.xy;
 }else if(joint>=5){
   float len=motion.w*(.87+.09*sin(clockTime*48.))+over*.68;
   trail=joint==6?1.:0.;
   q.z+=trail*(.842-len);
   q.xy=pivot+(p.xy-pivot)*(.14+.86*motion.w);
 }
 local=p;P=origin+axes*q;N=axes*normal;
 vec3 v=(P-eye)*cam;
 gl_Position=vec4(v.xy/extent+offset*v.z,1.00053*v.z-.4001,v.z);
}`,`
in vec3 N,P,local;in float trail;flat in int mat;
uniform vec3 eye,paint,trim,plasma,lightA,lightB;
uniform sampler2D decals;uniform float modelRow;uniform mat3 axes;uniform bool iridescent,signature;
uniform vec4 motion;uniform float clockTime,over,ghostAlpha;
uniform vec2 deposits;uniform bool studio;out vec4 frag;
`+atmosphere+`
void main(){
 vec3 v=normalize(eye-P),n=normalize(N);
 if(dot(n,v)<0.)n=-n;
 float facing=max(0.,dot(n,v)),fresnel=pow(1.-facing,4.);
 if(ghostAlpha>0.){
   if(mat==10)discard;
   float scan=.5+.5*sin(P.y*38.-clockTime*5.);
   frag=vec4(vec3(.12,.88,1.)*(.7+.3*scan)+vec3(.55,1.,1.)*(fresnel+step(5.5,float(mat))*.5),ghostAlpha*(.62+.38*scan));return;
 }
 vec3 glow=mix(plasma,vec3(.66,.27,1.),over);
 float fire=motion.w;
 float pulse=.5+.5*sin(clockTime*3.8+local.z*3.);
 vec3 c;
 if(mat>=6){
   // 刹车灯、左右喷口和导光条分开控制，降低待机亮度以保留涡轮细节。
   float bias=clamp(1.-sign(local.x)*motion.z*.33,.6,1.35);
   c=glow*(.69+pulse*.12+.24*fire)*bias;
   if(mat==7)c=vec3(1.,.018,.085)*(.72+.21*step(.57,fract(abs(local.x)*5.-clockTime*.83)))+motion.y*vec3(.5,.19,.21);
   if(mat==8)c=vec3(.72,.92,1.)*(.88+.6*front.y);
   if(mat==9)c=mix(glow,vec3(1.),.34+.38*fire)*(.82+pulse*.16+.24*fire);
   if(mat==10){
     if(fire<.03)discard;
     c=mix(glow,vec3(.9,.97,1.),(1.-trail)*.84)*(.56+.78*fire)*(1.-.64*trail);
   }
 }else{
   vec3 albedo=mat==1?paint:mat==2?trim:mat==3?vec3(.031,.083,.16):mat==4?vec3(.06,.076,.11):vec3(.37,.43,.54);
   vec3 localN=abs(n*axes);
   if(mat==1){
     if(iridescent)albedo=mix(paint,vec3(.08,.89,.92),pow(1.-facing,1.6));
     float ax=abs(local.x),z=local.z,y=local.y;
     if(signature){
       float band=abs(fract(z*.79+ax*.46+.1)-.5);
       albedo=mix(albedo,band<.056?vec3(.99,.76,.25):vec3(.1,.055,.24),1.-smoothstep(.12,.14,band));
     }
     // 标识按局部坐标投射到曲面，两侧保持可读，切换细节层次也不会滑动。
     vec2 mark=vec2(.5+sign(local.x)*(z-.93)*1.04,.5-(y-.345)*5.2);
     if(ax>.74&&localN.x>.44&&all(greaterThanEqual(mark,vec2(0.)))&&all(lessThanEqual(mark,vec2(1.)))){
       float rows=float(textureSize(decals,0).y)/96.;
       float ink=texture(decals,vec2(mark.x,(mark.y+modelRow)/rows)).r;
       vec3 contrast=dot(paint,vec3(.299,.587,.114))>.56?vec3(.024,.043,.092):vec3(.95,.97,1.);
       albedo=mix(paint,contrast,ink);
     }
     if(ax>.65&&localN.x>.4){
       float sill=y-.14-.065*abs(z-.1);
       if(sill<.0)albedo=vec3(.046,.064,.105);
       else if(sill<.028)albedo=trim;
     }
     if(ax>.77&&localN.y>.5&&z>.52&&z<1.28){
       float vent=mod(z-ax*.27,.124);
       if(vent<.051&&ax>1.14&&ax<1.335)albedo=vec3(.045,.066,.097);
     }
   }
   vec3 r=reflect(-v,n);
   float diffuse=.26+.43*max(0.,dot(n,normalize(vec3(-.4,.93,-.32))));
   float gloss=mat==3?1.:mat==4?.19:mat==5?.69:.87;
   vec3 env=studio?mix(vec3(.09,.135,.22),vec3(.69,.79,.95),smoothstep(.05,1.,r.y)):haze(r);
   float stripe=.54*r.x+.82*r.z;
   float bar=1.-smoothstep(.035,.088,abs(abs(stripe)-.57));
   float roof=smoothstep(.66,.78,r.y)*(1.-smoothstep(.90,.94,r.y));
   float edge=pow(1.-abs(r.y),7.);
   vec3 neon=mix(lightA,lightB,smoothstep(-.55,.55,r.x));
   vec3 reflected=env*(.19+.24*gloss)+vec3(.82,.91,1.)*(bar*.44+roof*.48)*gloss;
   reflected+=neon*(edge*.48+.21*abs(r.x))*(.8+.2*sin(P.z*1.6+P.x));
   // 车漆与舱盖掠过护栏时产生连续的窄高光，反射方向与车身姿态一致。
   float rail=1.-smoothstep(.018,.095,abs(r.y-.18+.08*r.x));
   reflected+=neon*rail*gloss*(.32+.26*bar);
   c=albedo*(diffuse+.038)+reflected*(.05+.32*fresnel+.21*gloss*gloss);
   c+=neon*pow(1.-facing,2.)*.18;
   if(mat==3)c=albedo*(.3+.51*n.y)+reflected*(.45+.48*fresnel)+vec3(.13,.02,.19)*abs(r.x);
   if(mat==4){
     vec2 q=(local.xz+vec2(.4,.7)*local.y)*120.;
     float weave=sin(q.x+q.y)*cos(q.x-q.y);
     c+=.034*weave*(1.-smoothstep(.7,3.,length(fwidth(q))));
   }
   if((deposits.x+deposits.y)>.01&&n.y>0.){
     vec2 q=local.xz+local.y*.37;
     float fleck=field(q*.5);
     c+=deposits.x*n.y*(.13*reflected+.39*smoothstep(.81,.96,fleck));
     c=mix(c,vec3(.8,.92,1.),deposits.y*n.y*smoothstep(.45,.94,field(q*.044))*(.21+fresnel));
   }
   c+=glow*.14*over*(.35+fresnel);
   if(mat==1||mat==2)c*=.68+.32*smoothstep(.1,.72,local.y);
 }
 if(!studio){
   c+=front.z*vec3(.16,.18,.24);
   float mist=smoothstep(mix(24.,10.,front.y),mix(395.,79.,front.y),length(P-eye));
   c=mix(c,haze(-v),mist*(.92+.08*front.y));
 }
 frag=vec4(c,1.);
}`);
// 车库展台以真实地面交点绘制灯带、分度和接触阴影，复用赛道的半分辨率倒影。
const studioFloor=program(screenVS,`
in vec2 uv;uniform mat3 cam;uniform vec3 eye,accent;
uniform vec2 extent,offset;uniform sampler2D reflection;out vec4 frag;
void main(){
 vec3 ray=normalize(cam*vec3((uv*2.-1.-offset)*extent,1.));
 vec3 base=vec3(.026,.055,.108);
 float horizon=exp(-abs(ray.y)*7.);
 vec3 c=base+vec3(.099,.165,.235)*horizon;
 float angle=atan(ray.x,ray.z);
 float strip=pow(max(0.,cos(angle*14.)),16.);
 c+=vec3(.09,.21,.3)*strip*horizon*.57;
 if(ray.y<-.002){
   vec2 p=eye.xz-ray.xz*eye.y/ray.y;
   float d=length(p);
   float a=max(.004,fwidth(d));
   float ring=1.-smoothstep(.012,.012+a,abs(d-3.32));
   float rim=1.-smoothstep(.026,.026+a,abs(d-3.48));
   float ticks=step(.74,fract(atan(p.x,p.y)*28.648))*step(3.12,d)*step(d,3.24);
   vec2 grid=abs(fract(p*.5)-.5)/max(vec2(.0003),fwidth(p*.5));
   c+=vec3(.029,.062,.09)*exp(-min(grid.x,grid.y)*2.)*smoothstep(3.6,4.,d)*(1.-smoothstep(12.,38.,d));
   c+=vec3(.05,.08,.105)*(1.-smoothstep(3.35,3.6,d));
   c+=vec3(.35,.55,.7)*ticks*.58+vec3(.22,.4,.52)*ring;
   c+=accent*(.6*rim*step(.22,fract(atan(p.x,p.y)*1.27324))+.105*exp(-abs(d-3.44)*6.));
   c+=accent*.36*exp(-2.2*length(p+vec2(0.,1.92)));
   c*=1.-.81*exp(-dot(p*vec2(.55,.33),p*vec2(.55,.33)));
   vec3 refl=texture(reflection,uv).rgb;
   c+=refl*.28*(1.-smoothstep(1.6,3.42,d));
 }
 frag=vec4(c,1.);
}`);
// 粒子以世界坐标循环铺在镜头四周。一次实例绘制，深度测试让车、路和建筑自然遮挡。
const particles=program(`
uniform mat3 cam;uniform vec3 eye,velocity;uniform vec2 extent;
uniform float time,wind,travel,amount;uniform highp int type;
out vec2 corner;out vec4 color;
vec3 seed(float id){
 vec3 p=fract(vec3(id)*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yzx+33.33);
 return fract((p.xxy+p.yzz)*p.zyx);
}
void main(){
 float id=float(gl_InstanceID)+.5;
 vec3 r=seed(id),s=seed(id+5241.5);
 corner=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
 vec3 box=vec3(54.,23.,54.);
 vec3 flow=vec3(wind*6.,-2.,wind*1.3);
 float radius=.043;
 vec3 tint=vec3(.87,.96,1.);
 if(type==0){flow.y=-21.;radius=.022;tint=vec3(.68,.84,1.);}
 if(type==2){flow=vec3(16.,-.8,5.);radius=.036;tint=vec3(1.,.72,.37);}
 if(type==3){flow.y=.75;radius=.061;tint=mix(vec3(.28,1.,1.),vec3(1.,.47,1.),s.y);}
 if(type==4){
   flow.y=s.y<.45?-1.9:3.9;
   tint=s.y<.45?vec3(.42,.36,.4):vec3(1.,.32+s.z*.34,.08);
 }
 flow*=.75+.54*s.x;
 vec3 shift=flow*time;
 if(type!=2)shift.xz=vec2(6.,1.3)*travel*(.75+.54*s.x);
 if(type!=0)shift.xz+=vec2(sin(time+id),cos(time*1.7+id))*.74;
 vec3 delta=mod(r*box+shift-eye,box)-box*.5;
 vec3 p=delta*cam;
 if(p.z<.55||p.z>27.||any(greaterThan(abs(p.xy),extent*p.z+1.5))){
   gl_Position=vec4(2.,2.,2.,1.);return;
 }
 vec3 motion=(flow-velocity)*cam;
 vec2 tail=(motion.xy-p.xy/p.z*motion.z)*(type==0?.012:type==2?.007:.001);
 vec2 axis=normalize(tail+vec2(.00001,.00001));
 float width=(radius*(.5+s.z)+.0008*p.z);
 p.xy+=axis*corner.y*(width+min(length(tail),.65))+vec2(-axis.y,axis.x)*corner.x*width;
 float fade=smoothstep(.7,3.,p.z)*(1.-smoothstep(17.,27.,length(delta)));
 fade*=1.-smoothstep(9.,11.5,abs(delta.y));
 color=vec4(tint,fade*amount*(.51+.49*s.y));
 if(type==3||type==4)color.a*=.8+.2*sin(id+time*4.);
 gl_Position=vec4(p.xy/extent,1.00053*p.z-.4001,p.z);
}`,`
in vec2 corner;in vec4 color;uniform highp int type;out vec4 frag;
void main(){
 float edge=1.-smoothstep(.09,1.,dot(corner,corner));
 if(type==3)edge+=.37*exp(-abs(corner.x*corner.y)*41.);
 frag=vec4(color.rgb,color.a*edge);
}`);
function drawWeather(){
 const w=weather,amount=max(w.rain,w.snow,w.dust,w.stars,w.ash)*(1-shelterAt(hero.d));
 if(amount<.01)return;
 const u=particles.u,type=w.rain?0:w.snow?1:w.dust?2:w.stars?3:4;
 const quality=scale3D*(reduced.matches?.35:1);
 const count=Math.round((touch?3600:5600)*quality*(.4+.6*amount));
 gl.useProgram(particles.p);gl.bindVertexArray(null);
 gl.uniformMatrix3fv(u.cam,false,cols(cam.r,cam.u,cam.f));
 gl.uniform2f(u.extent,cam.ex,cam.ey);gl.uniform3fv(u.eye,eye);
 gl.uniform3fv(u.velocity,mul(frame3D.f,hero.v));
 gl.uniform1i(u.type,type);gl.uniform1f(u.time,w.time);gl.uniform1f(u.travel,w.travel);
 gl.uniform1f(u.wind,w.wind);gl.uniform1f(u.amount,sqrt(amount)*(type===0?.78:1));
 gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,type===3?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);
 gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
 gl.disable(gl.BLEND);gl.depthMask(true);
}
// POST
const blur=program(screenVS,`
in vec2 uv;uniform sampler2D src;uniform vec2 stepSize;uniform bool first;out vec4 frag;
void main(){
 vec3 a=vec3(0.);
 for(int i=-4;i<=4;i++){
   vec3 b=texture(src,uv+stepSize*float(i)).rgb;
   if(first)b*=smoothstep(.56,1.,max(b.r,max(b.g,b.b)));
   a+=b*float(5-abs(i))*.04;
 }
 frag=vec4(a,1.);
}`);
const tone=program(screenVS,`
in vec2 uv;uniform sampler2D src,glow;uniform float power;out vec4 frag;
uniform vec3 rush;
uniform float heat,time,tunnelGain;
void main(){
 vec2 p=uv-.5;
 vec2 coord=uv;
 // 超频脉冲只扭曲画面边缘，赛道中心和独立绘制的仪表保持清晰。
 if(rush.y>.001){
   float radius=length(p);
   float wave=sin(radius*52.-time*20.)*smoothstep(.24,.64,radius);
   coord+=p*wave*rush.y*.009;
 }
 if(heat>.001)coord.x+=.0024*heat*sin(uv.y*132.+time*6.+sin(uv.x*28.+time))*exp(-abs(uv.y-.56)*13.);
 vec3 color=texture(src,coord).rgb;
 if(power>.025){
   vec2 ray=p-vec2(rush.x,.07);
   vec2 q=ray*power*smoothstep(.18,.66,length(ray))*.38;
   color.r=texture(src,coord+q*.016).r;color.b=texture(src,coord-q*.016).b;
   for(int i=1;i<=4;i++)color+=texture(src,coord-q*float(i)*.024).rgb*.065;
   color/=1.26;
 }
 vec3 b=texture(glow,uv).rgb;
 color+=b*.39;
 color+=vec3(.14,.055,.22)*rush.z*smoothstep(.32,.67,length(p));
 color*=(1.06-.56*dot(p,p))*tunnelGain;
 color=pow(max(color,vec3(0.)),vec3(1.015,1.025,1.01));
 frag=vec4(color,1.);
}`);
function texture(){
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
 for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
 return tex;
}
function target(depth){
 return {tex:texture(),fb:gl.createFramebuffer(),depth:depth?gl.createRenderbuffer():null};
}
const mirror=target(true),lightA=target(),lightB=target(),colorPass=target(true),screen=colorPass.tex;
function targetSize(a,w,h){
 a.w=w;a.h=h;
 gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,a.fb);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,a.tex,0);
 if(a.depth){
   gl.bindRenderbuffer(gl.RENDERBUFFER,a.depth);
   gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,a.depth);
 }
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
function output(a){
 gl.bindFramebuffer(gl.FRAMEBUFFER,a?.fb||null);
 gl.viewport(0,0,a?a.w:scene.width,a?a.h:scene.height);
}
function sampler(location,tex,unit=0){
 gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(location,unit);
}
function post(){
 gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(null);
 gl.useProgram(blur.p);
 for(let i=0;i<2;i++){
   output(i?lightB:lightA);
   sampler(blur.u.src,i?lightA.tex:screen);gl.uniform1i(blur.u.first,i===0);
   gl.uniform2f(blur.u.stepSize,i?0:1/lightA.w,i?1/lightA.h:0);
   gl.drawArrays(gl.TRIANGLES,0,3);
 }
 output(null);gl.useProgram(tone.p);
 sampler(tone.u.src,screen);sampler(tone.u.glow,lightB.tex,1);
 const studio=phase==='garage'||!!prizeView;
 gl.uniform1f(tone.u.tunnelGain,studio||phase==='home'?1:bayTunnelExposure(hero.d));
 gl.uniform1f(tone.u.time,seconds);gl.uniform1f(tone.u.heat,reduced.matches||studio?0:weather.heat);
 const motion=reduced.matches||studio||phase==='home'||phase==='finish'?0:1;
 const shift=motion*drift.angle*.058;
 gl.uniform3f(tone.u.rush,shift,motion*drive.fx,motion*drive.kick);
 gl.uniform1f(tone.u.power,motion*(burst*.92+drive.fx*.36));gl.drawArrays(gl.TRIANGLES,0,3);
}
function createAtlas(){
 const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024;
 const c=canvas.getContext('2d'),ads=[
 ['NIGHTSHIFT','#d7ff28','#0b1623'],['极 速 快 线','#0c1739','#56faff'],
 ['VOLT // 09','#ea175c','#ffffff'],['NEON 海','#09214b','#fb4ca0'],
 ['>>>','#102543','#62fff2'],['FORMULA  ∞','#181650','#afa0ff'],
 ['空 中 回 廊','#0e1c30','#fece44'],['OVERDRIVE','#072d40','#80fffc']
 ];
 for(const [i,[text,paper,fg]] of ads.entries()){
   c.save();c.translate(i%2*1024,floor(i/2)*256);
   c.fillStyle=paper;c.fillRect(0,0,1024,256);c.strokeStyle=fg;c.lineWidth=6;c.strokeRect(9,9,1006,238);
   c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';
   c.font='italic 1000 '+(i===4?238:136)+'px Arial, "PingFang SC", sans-serif';
   c.translate(512,136);c.transform(1,0,-.06,1,0,0);
   c.fillText(text,0,0,874);
   for(let j=0;j<8;j++)c.fillRect(-474+j*14,-106,9,12);
   for(let j=0;j<8;j++)c.fillRect(365+j*14,86,9,12);
   c.restore();
 }
 const tex=texture();
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D);
 return tex;
}
const atlas=createAtlas();
const decalNumbers=[...fleet.slice(0,6).map(s=>s.code.slice(1)),'77','99',...fleet.slice(6).map(s=>s.code.slice(1))];
const decals=(()=>{
 const canvas=document.createElement('canvas');
 canvas.width=512;canvas.height=96*decalNumbers.length;
 const c=canvas.getContext('2d');
 c.fillStyle='black';c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='white';
 decalNumbers.forEach((number,i)=>{
   const y=i*96;
   c.font='italic 1000 94px Arial';c.fillText(number,8,y+82);
   c.font='italic 900 49px Arial';c.fillText('NIGHTSHIFT',138,y+59);
   c.fillRect(137,y+69,315,7);
   for(let j=0;j<3;j++)c.fillRect(462+j*14,y+69,8,7);
 });
 const tex=texture();
 gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
 gl.generateMipmap(gl.TEXTURE_2D);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 return tex;
})();
// 共享一张可平铺的单通道噪声纹理，替代逐像素生成多层随机数。
const weatherMap=texture();
{
 const r=random(2036),pixels=Uint8Array.from({length:128*128},()=>floor(r()*256));
 gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,128,128,0,gl.RED,gl.UNSIGNED_BYTE,pixels);
 for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.REPEAT);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D);
}
