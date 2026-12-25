const WIDTH=10;
// 顺序与六种景观一致。每段用米标记，头尾各留 48 米渐变，避免弯心突然换抓地力。
const pavements=[
 {name:'沥青',extra:'防滑板',response:1,section:1,ranges:[[228,420],[1122,1356]]},
 {name:'混凝土',extra:'桥面钢板',response:1.02,section:1,ranges:[[102,426],[462,810]]},
 {name:'压雪',extra:'冰湖',response:.98,section:.94,ranges:[[942,1248]]},
 {name:'夯土',extra:'风积沙',response:.99,section:.96,ranges:[[516,978],[1266,1656]]},
 {name:'合金',extra:'能量桥',response:1.02,section:1.02,ranges:[[312,696],[1572,1944]]},
 {name:'黑曜岩',extra:'冷却钢板',response:1,section:1,ranges:[[1140,1434],[2034,2208]]}
];
let pavement,sections;
// 规则版本与地图码、云快照格式分别管理；v2 暂只供隔离验证。
const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2;
let activeTrialRule=TRIAL_RULE_V1;
const modernHandling=()=>!trial||activeTrialRule===TRIAL_RULE_V2;
function pavementAt(d,lead=0){
 const s=mod(d,L);
 for(const [a,b] of sections){
   if(s<a-lead||s>b)continue;
   const u=clamp(min(s-a+lead,b-s)/48);
   return u*u*(3-2*u);
 }
 return 0;
}
function handlingAt(d){
 // 旧图计时保持原有影子物理。天气愈严苛，路面影响愈弱，暴雪完全沿用原值。
 if(trial&&!modernHandling()&&!course.code)return weather.grip;
 const grip=mix(pavement.response,pavement.section,pavementAt(d));
 return clamp(weather.grip*mix(1,grip,clamp((weather.grip-.76)/.24)),.76,1.02);
}
let course,courseIndex,theme,track,L,LAPS,pads,path2D,road,rails,buildings,bends,scenicEvent;
let sprint=false,cup=null,difficulty=1,elimination=null,descentSession=null,pursuit=null,checkpointRun=null,chapterRun=null;
const levels=['休闲','专业','极限'];
// 计时赛始终沿用原规则。锦标赛报名时固定难度，旧赛季按专业级继续。
const raceLevel=()=>trial?1:cup?cup.level??1:difficulty;
const shelters={port:[[.135,.242],[.55,.642]],bay:[[.56,.64]],ice:[[.32,.432],[.713,.79]],orbit:[[.602,.73]],rift:[[.424,.504],[.758,.854]]};
function shelterAt(d){
 const p=mod(d,L);
 for(const [a,b] of course.tunnels||shelters[course.id]||[]){
   if(p>=a*L&&p<=b*L)return clamp(min(p-a*L,b*L-p)/17);
 }
 return 0;
}
// 海湾隧道的曝光仅作用于画面；曲线在洞口内外平滑过渡，不影响抓地或计时。
function bayTunnelExposure(d){
 if(course.id!=='bay'||course.code||course.open)return 1;
 const t=shelterAt(d);return 1+.14*t*t*(3-2*t);
}
const raceLaps=()=>sprint&&!cup?course.short:course.laps;
const raceLabel=()=>cup?'锦标赛 · 第 '+(cup.rounds.length+1)+' 站':sprint?'短局':'标准赛';
let blue,pink;
// 天气只在固定物理步进中演变。所有车手共享路况，暂停、换视角、画质变化均不改变赛程。
const climates={
 clear:   {name:'晴朗'},
 rain:    {name:'小雨',rain:.48,fog:.24,cloud:.52,wind:.22,grip:.92,entry:148,bonus:.10},
 storm:   {name:'雷暴',rain:1,fog:.56,cloud:1,wind:.78,storm:1,grip:.85,entry:140,bonus:.20},
 fog:     {name:'浓雾',fog:1,cloud:.63,wind:.08},
 snow:    {name:'飘雪',snow:.55,fog:.32,cloud:.3,wind:.32,grip:.80,entry:130,bonus:.25},
 blizzard:{name:'暴雪',snow:1,fog:.76,cloud:.75,wind:1,grip:.76,entry:125,bonus:.28},
 sand:    {name:'沙尘',dust:1,fog:.72,cloud:.85,wind:1,grip:.95,entry:150,bonus:.05},
 stars:   {name:'星尘',stars:.58,fog:.12,wind:.15},
 ion:     {name:'离子风暴',stars:1,fog:.45,cloud:.42,wind:.75,storm:1,grip:.92,entry:148,bonus:.10},
 ash:     {name:'火山灰',ash:.6,fog:.42,cloud:.65,wind:.42,grip:.96,entry:152,bonus:.05},
 fire:    {name:'炽热风暴',ash:1,heat:1,fog:.65,cloud:.8,wind:.95,grip:.91,entry:146,bonus:.12}
};
const conditions=['rain','snow','dust','stars','ash','heat','storm','fog','cloud','wind','bonus'];
const selections=new Map();
const raceClimate=()=>cup?'auto':selections.get(course.id)||'auto';
// 天气和提交回调只属于当前挑战。退出、切换到普通比赛时一起释放。
let dailyRun=null;
const trialClimate=()=>dailyRun?.climate||(raceClimate()==='auto'?'clear':raceClimate());
const weatherName=id=>id==='auto'?'动态天气':climates[id].name;
const forecastText=()=>course.forecast.map(weatherName).join(' → ');
let weather;
function resetWeather(){
 const mode=trial?trialClimate():raceClimate();
 weather={mode,wet:0,flash:0,nextBolt:4.6,thunder:Infinity,bolt:0,time:0,travel:0};
 updateWeather(0);
}
function updateWeather(dt){
 const w=weather,path=course.forecast,progress=hero.d/(L*LAPS);
 // 先预留一段稳定路况，再跨圈渐变。计时赛只读取选定的固定天气。
 const stage=progress<.5?0:1;
 const a=w.mode==='auto'?path[stage]:w.mode,b=w.mode==='auto'?path[stage+1]:a;
 const t=clamp((progress-(stage ? .54 : .2))/.19),k=t*t*(3-2*t);
 const from=climates[a],to=climates[b];
 const id=k<.5?a:b;
 if(id!==w.id)w.changedAt=elapsed;
 w.id=id;
 for(const key of conditions)w[key]=mix(from[key]||0,to[key]||0,k);
 // 降雨时立即积水，雨停后水膜缓慢消退，抓地力随之恢复。
 w.wet=dt?max(w.rain,mix(w.wet,w.rain,dt*.26)-.005*dt):w.rain;
 w.grip=mix(from.grip??1,to.grip??1,k)-(w.wet-w.rain)*.15;
 w.entry=mix(from.entry??158.4,to.entry??158.4,k)/3.6;
 moveWeather(dt);
 w.gust=w.dust*(sin(elapsed*1.7)+.4*sin(elapsed*3.1))*.72;
 if(w.storm>.55&&elapsed>=w.nextBolt){
   w.bolt=elapsed;w.nextBolt=elapsed+8.5+sin(elapsed)*1.4;w.thunder=elapsed+.52;
 }
 const age=elapsed-w.bolt;
 w.flash=w.bolt?clamp(age/.09)*clamp(1-age/.68)**2*w.storm:0;
 if(elapsed>=w.thunder){events.push('thunder');w.thunder=Infinity}
}
// 对风速积分，天气变化时粒子不会因已运行时间过长而突然跳位。
function moveWeather(dt){
 weather.time+=dt;weather.travel+=dt*weather.wind;
}
// 每米等弧长采样 Catmull-Rom 闭环，再根据曲率计算超高和侧向基向量。
function curve(knots,t){
 const i=floor(t),u=t-i,p=n=>knots[mod(i+n,knots.length)];
 return [0,1,2].map(k=>{
   const a=p(-1)[k],b=p(0)[k],c=p(1)[k],d=p(2)[k];
   return b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*(b-c)+d-a)));
 });
}
function makeTrack(knots){
 const raw=[{d:0,p:curve(knots,0)}];
 for(let i=1;i<=knots.length*100;i++){
   const a=raw[raw.length-1],p=curve(knots,i/100);
   raw.push({p,d:a.d+Math.hypot(...sub(p,a.p))});
 }
 const len=raw[raw.length-1].d,n=Math.round(len/6)*6,pts=[];
 let k=1;
 for(let i=0;i<n;i++){
   const d=i*len/n;
   while(raw[k].d<d)k++;
   pts.push(lerp(raw[k-1].p,raw[k].p,(d-raw[k-1].d)/(raw[k].d-raw[k-1].d)));
 }
 const dir=i=>unit(sub(pts[mod(i+2,n)],pts[mod(i-2,n)]));
 return pts.map((p,i)=>{
   const f=dir(i),k=cross(dir(i-14),dir(i+14))[1]/28;
   const r=unit(mv(unit(cross(UP,f)),UP,-clamp(k*20,-.31,.31)));
   return {p,f,r,u:cross(f,r),k};
 });
}
// B2 开放路线单独采样，起终点不参与闭环插值；每米保留一个采样点。
function makeOpenTrack(knots){
 if(!Array.isArray(knots)||knots.length<2)throw new Error('Invalid open track');
 const n=knots.length,raw=[{d:0,p:knots[0].slice()}];
 const sample=t=>{
   const i=min(floor(t),n-2),u=t-i,p=j=>knots[clamp(i+j,0,n-1)];
   return [0,1,2].map(k=>{
     const a=p(-1)[k],b=p(0)[k],c=p(1)[k],d=p(2)[k];
     return b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*(b-c)+d-a)));
   });
 };
 for(let i=1;i<=(n-1)*100;i++){
   const prev=raw[raw.length-1],p=sample(i/100);
   raw.push({p,d:prev.d+Math.hypot(...sub(p,prev.p))});
 }
 const length=raw[raw.length-1].d,count=Math.max(1,Math.ceil(length)),pts=[];
 let j=1;
 for(let i=0;i<=count;i++){
   const d=length*i/count;
   while(j<raw.length-1&&raw[j].d<d)j++;
   const a=raw[j-1],b=raw[j],span=b.d-a.d;
   pts.push(lerp(a.p,b.p,span?(d-a.d)/span:0));
 }
 const dir=i=>unit(sub(pts[clamp(i+2,0,count)],pts[clamp(i-2,0,count)]));
 return pts.map((p,i)=>{
   const f=dir(i),k=cross(dir(i-14),dir(i+14))[1]/28;
   const r=unit(mv(unit(cross(UP,f)),UP,-clamp(k*20,-.31,.31)));
   return {p,f,r,u:cross(f,r),k};
 });
}
// 预览和小地图采用同一投影，按最长边等比缩放，给车标和轮廓留边。
function mapRoute(line=track,open=!!(course?.open&&line===track)){
 const points=line.filter((_,i)=>i%6===0||(open&&i===line.length-1)).map(({p})=>[p[0],-p[2]]);
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const cx=(min(...xs)+max(...xs))/2,cy=(min(...ys)+max(...ys))/2;
 const span=max(max(...xs)-min(...xs),max(...ys)-min(...ys))/.88;
 return points.map(([x,y])=>[.5+(x-cx)/span,.5+(y-cy)/span]);
}
function setTrack(index,generated){
 // courseIndex 始终指向固定关卡，随机路线有独立的存档身份、景观和路面。
 courseIndex=mod(index,courses.length);course=generated||courses[courseIndex];
 theme=course.theme??courseIndex;
 pavement=pavements[course.deck??theme];sections=course.ranges||pavement.ranges;
 track=course.points||(course.open?makeOpenTrack(course.knots):makeTrack(course.knots));L=track.length-(course.open?1:0);LAPS=raceLaps();
 pads=course.pads||course.lanes.map((x,i)=>[72+Math.round(i*L/course.lanes.length),x]);
 [blue,pink]=course.lights;
 path2D=course.outline||mapRoute();bends=course.turns||findBends();
}
// 用连续曲率识别整段弯道。过滤只持续几米的波动，防止预告在弯心来回闪烁。
function findBends(points=track){
 const list=[];
 for(let d=0;d<points.length;){
   if(abs(points[d].k)<.005){d++;continue}
   const start=d,dir=Math.sign(points[d].k);
   let peak=0;
   while(d<points.length&&points[d].k*dir>.0035){peak=max(peak,abs(points[d].k));d++}
   if(d-start>=24)list.push({start,end:d,dir,sharp:peak>.013});
 }
 return list;
}
// 用不同相位的宽弧和凹弯生成环线，固定起点朝向，允许顺、逆时针行驶。
function courseKnots(rand){
 const n=16+floor(rand()*4),sign=rand()<.5?1:-1,aspect=.85+rand()*.36;
 const a=TAU*rand(),b=TAU*rand(),c=TAU*rand(),h=TAU*rand(),order=rand()<.83?3:4;
 const points=[];
 for(let i=0;i<n;i++){
   const t=TAU*i/n;
   const r=1+.18*cos(order*t+a)+.115*sin(2*t+b)+.066*cos(5*t+c)+.05*(rand()-.5);
   const x=sign*aspect*(1-r*cos(t)),z=r*sin(t)/aspect;
   const y=30+11*sin(2*t+h)+6*cos(3*t+c);
   if(!i)points.push([0,30,0]);
   else if(i===1||i===n-1)points.push([0,30,i===1?.38:-.38]);
   else points.push([x,y,z]);
 }
 let length=0;
 for(let i=0;i<n;i++){
   const [x,,z]=points[i],[u,,v]=points[(i+1)%n];
   length+=Math.hypot(x-u,z-v);
 }
 const scale=(rand()<.6?2110+rand()*158:2480+rand()*148)/length;
 return points.map(([x,y,z])=>[Math.round(x*scale),Math.round(y),Math.round(z*scale)]);
}
// 采样步长与现有赛道一致。非相邻路段每隔 12 米检查，余量覆盖两侧路肩和采样误差。
function clearRoute(points,turns){
 const n=points.length;
 if(n<2000||n>2700||turns.length<6||turns.length>9||turns[0].start<60||turns.at(-1).end>n-48)return false;
 for(let i=0;i<n;i++){
   const a=points[i];
   if(abs(a.k)>.0235||abs(a.f[1])>.205||a.p[1]<10)return false;
   if(i%6)continue;
   const b=points[(i+6)%n];
   // 内侧边界也必须沿行驶方向前进，防止过急弯把路面三角形翻折。
   if(dot(sub(b.p,a.p),a.f)<=WIDTH*abs(dot(sub(b.r,a.r),a.f))+2)return false;
   if(i%12)continue;
   for(let j=i+96;j<min(n,n+i-96);j+=12){
     const q=points[j].p;
     if((a.p[0]-q[0])**2+(a.p[2]-q[2])**2<64**2)return false;
   }
 }
 return true;
}
// 材质变化放在相对平直的路段，加速带优先靠近出弯，避开过渡区。
function routeFeatures(points,rand){
 const n=points.length,ranges=[],pads=[];
 function transition(ratio){
   const mid=Math.round(n*ratio/6)*6;
   let best=Infinity,at=mid;
   for(let d=mid-90;d<=mid+90;d+=6){
     let cost=abs(d-mid)*.000013;
     for(let j=-24;j<=24;j+=6)cost+=abs(points[d+j].k);
     if(cost<best){best=cost;at=d}
   }
   return at;
 }
 for(const a of [.115+rand()*.06,.535+rand()*.09]){
   ranges.push([transition(a)-24,transition(a+.17+rand()*.045)+24]);
 }
 const count=Math.round(n/218);
 for(let i=0;i<count;i++){
   const mid=Math.round(72+i*n/count);
   let best=Infinity,at=mid;
   for(let d=max(60,mid-64);d<=mid+64;d+=4){
     if(ranges.some(([a,b])=>d+16>a&&d<a+48||d+16>b-48&&d<b))continue;
     const cost=abs(points[d+7].k)+abs(d-mid)*.00006+rand()*.002;
     if(cost<best){best=cost;at=d}
   }
   pads.push([at,(floor(rand()*3)-1)*4]);
 }
 return {ranges,pads};
}
const routeCode=seed=>'R1-'+seed.toString(36).toUpperCase().padStart(7,'0');
// 每种景观搭配三套路面，天气取自对应气候。种子只生成数据，不读取当前赛道或比赛状态。
const regions=[
 [[0,0,'霓虹都市'],[2,2,'冰封都市'],[4,4,'星光都会']],
 [[1,1,'夕照海峡'],[5,5,'熔岩海岸'],[0,0,'风暴海湾']],
 [[2,2,'极光冰湖'],[4,2,'冰晶天桥'],[1,2,'雪境栈道']],
 [[3,3,'赤砂荒原'],[5,5,'炽岩峡谷'],[0,3,'沙海公路']],
 [[4,4,'星海遗迹'],[2,2,'霜星轨道'],[0,4,'月影环线']],
 [[5,5,'地心裂隙'],[3,5,'灰烬荒漠'],[4,5,'熔核回廊']]
];
function regionFor(rand){
 const theme=floor(rand()*regions.length);
 return [theme,...regions[theme][floor(rand()*3)]];
}
const routeRandom=seed=>random(Math.imul(seed^0x85ebca6b,0x9e3779b1));
function generateCourse(seed){
 const rand=routeRandom(seed),[theme,deck,climate,name]=regionFor(rand);
 const base=courses[theme],clime=courses[climate],code=routeCode(seed);
 let knots,points,turns,tries=0;
 while(tries++<20){
   knots=courseKnots(rand);
   points=makeTrack(knots);turns=findBends(points);
   if(clearRoute(points,turns))break;
 }
 if(tries>20){
   // 最后用已通过检查的轮廓，按种子改变尺度和方向，避免持续重试。
   const scale=1+rand()*.04,side=rand()<.5?-1:1;
   knots=courseKnots(random(0)).map(([x,y,z])=>[x*side*scale,y*scale,z*scale]);
   points=makeTrack(knots);turns=findBends(points);
 }
 const n=points.length,{ranges,pads}=routeFeatures(points,rand);
 const forecast=[...clime.forecast];
 if(rand()<.5)[forecast[0],forecast[1]]=[forecast[1],forecast[0]];
 if(rand()<.5)forecast[2]='clear';
 const tunnels=theme===1?[]:ranges.slice(0,rand()<.5?1:2).map(([a,b])=>[(a+30)/n,(b-60)/n]);
 const sharp=turns.filter(b=>b.sharp).length;
 return {id:'random-'+code,code,seed,theme,deck,name,knots,ranges,pads,tunnels,tries,points,turns,outline:mapRoute(points),
   level:sharp<3?'入门':sharp<5?'进阶':'挑战',pace:min(5,sharp),laps:Math.round(13300/n),short:n<2320?3:2,
   forecast,extra:[...new Set([...clime.forecast,...(clime.extra||[])])],
   horizon:lerp(base.horizon,clime.horizon,.34),zenith:lerp(base.zenith,clime.zenith,.34),
   lights:[base.lights[0],clime.lights[1]]};
}
// R2 风格和种子都编码进地图码；R1 的生成函数及随机流保持原样。
const r2Styles={H:{name:'高速',salt:0x1f3a92d5,x:.90,z:1.10,y:1},T:{name:'技术',salt:0x5b61d827,x:1.10,z:.90,y:1},M:{name:'山地',salt:0xa9c347b1,x:1,z:1,y:1.25}};
function parseRouteCode(code){
 if(typeof code!=='string')return null;
 let m=/^R1-([0-9A-Z]{7})$/.exec(code);
 if(m){const seed=parseInt(m[1],36);return seed<=0xffffffff?{version:1,seed}:null}
 m=/^R2-([HTM])-([0-9A-Z]{7})$/.exec(code);
 if(!m)return null;const seed=parseInt(m[2],36);
 return seed<=0xffffffff?{version:2,style:m[1],seed}:null;
}
function isDailyRouteCode(code){return parseRouteCode(code)?.version===1}
function r2Candidate(rand,style){
 const c=r2Styles[style],knots=courseKnots(rand).map(([x,y,z])=>[Math.round(x*c.x),37+(y-30)*c.y,Math.round(z*c.z)]);
 const points=makeTrack(knots),turns=findBends(points);return {knots,points,turns};
}
function r2Accept(candidate,style){
 const {points,turns}=candidate;if(!clearRoute(points,turns))return false;
 const sharp=turns.filter(t=>t.sharp).length;
 if(style==='H')return sharp<=2;
 if(style==='T')return sharp>=3;
 const ys=points.map(p=>p.p[1]);return max(...ys)-min(...ys)>=31;
}
// 回退仍执行全部几何与风格检查；绝不返回未验证的路线。
function r2Fallback(style){
 if(!Object.hasOwn(r2Styles,style))throw new Error('Unsupported R2 style');
 const rand=routeRandom(r2Styles[style].salt);
 for(let i=0;i<256;i++){const c=r2Candidate(rand,style);if(r2Accept(c,style))return c.knots}
 throw new Error('No safe R2 fallback');
}
function generateCourseV2(seed,style){
 if(!Number.isInteger(seed)||seed<0||seed>0xffffffff||!Object.hasOwn(r2Styles,style))throw new Error('Invalid R2 route');
 const cfg=r2Styles[style],rand=routeRandom((seed^cfg.salt)>>>0),[theme,deck,climate,name]=regionFor(rand);
 const base=courses[theme],clime=courses[climate],code='R2-'+style+'-'+seed.toString(36).toUpperCase().padStart(7,'0');
 let candidate,tries=0;
 for(;tries<32;tries++){const c=r2Candidate(rand,style);if(r2Accept(c,style)){candidate=c;break}}
 if(!candidate){const knots=r2Fallback(style),points=makeTrack(knots),turns=findBends(points);candidate={knots,points,turns}}
 const {knots,points,turns}=candidate,n=points.length,{ranges,pads}=routeFeatures(points,rand),forecast=[...clime.forecast];
 if(rand()<.5)[forecast[0],forecast[1]]=[forecast[1],forecast[0]];
 if(rand()<.5)forecast[2]='clear';
 const tunnels=theme===1?[]:ranges.slice(0,rand()<.5?1:2).map(([a,b])=>[(a+30)/n,(b-60)/n]);
 const sharp=turns.filter(t=>t.sharp).length;
 return {id:'random-'+code,code,seed,style,theme,deck,name:cfg.name+' · '+name,knots,ranges,pads,tunnels,tries:tries+1,points,turns,outline:mapRoute(points),
   level:sharp<3?'入门':sharp<5?'进阶':'挑战',pace:min(5,sharp),laps:Math.round(13300/n),short:n<2320?3:2,
   forecast,extra:[...new Set([...clime.forecast,...(clime.extra||[])])],horizon:lerp(base.horizon,clime.horizon,.34),zenith:lerp(base.zenith,clime.zenith,.34),lights:[base.lights[0],clime.lights[1]]};
}
function generateRouteByCode(code){
 const parsed=parseRouteCode(code);if(!parsed)throw new Error('Invalid route code');
 return parsed.version===1?generateCourse(parsed.seed):generateCourseV2(parsed.seed,parsed.style);
}
function routeNameByCode(code){
 const p=parseRouteCode(code);if(!p)return '';
 const rand=p.version===1?routeRandom(p.seed):routeRandom((p.seed^r2Styles[p.style].salt)>>>0);
 return (p.version===2?r2Styles[p.style].name+' · ':'')+regionFor(rand)[3];
}
function nextBend(){
 if(hero.v<24)return null;
 const pos=mod(hero.d,L),lead=clamp(hero.v*.78,28,86);
 for(const bend of bends){
   if(bend.end<=pos+7)continue;
   return bend.start-pos<=lead?bend:null;
 }
 return null;
}
function turnAhead(){
 const bend=nextBend();
 if(!bend)return null;
 const gap=bend.start-mod(hero.d,L);
 return {dir:bend.dir,sharp:bend.sharp,metres:gap>hero.v*.16?Math.ceil(gap/10)*10:0};
}
// 场景事件独立随机流，选址覆盖全赛道采样，整个运动范围远离行车空间。
function scenicEventSpec(){
 if(course.code||course.open||!['port','bay'].includes(course.id))return null;
 // 采用对真实固定场景网格做过遮挡射线筛选的位置；事件随机流独立于游戏逻辑。
 const kind=course.id==='port'?'train':'whales',rand=random(kind==='train'?0x7a61f3:0x2b57e9);
 const [distance,side,offset,height]=kind==='train'?[1100,-1,75,32]:[1680,1,68,14];
 const a=at(distance),center=point(a,side*offset,height),clearance=58;
 for(let i=0;i<L;i+=6)if(Math.hypot(track[i].p[0]-center[0],track[i].p[2]-center[2])<clearance)return null;
 return {kind,distance,length:L,center,forward:a.f,right:a.r,up:a.u,clearance,travel:(kind==='train'?4:24)+rand()*4};
}
function scenicEventPose(event,distance,length,lessMotion,fog=0){
 const delta=mod(event.distance-distance+length/2,length)-length/2;
 // 事件在仍可见的行驶窗口内渐显、渐隐；浓雾中逐渐隐藏避免低对比干扰。
 const opacity=clamp((185-delta)/15)*clamp((delta-90)/15)**.6*(1-clamp((fog-.5)/.2)),visible=opacity>1e-6;
 const t=lessMotion?.5:clamp((185-delta)/95);
 return {visible,opacity,offset:mul(event.forward,(t-.5)*event.travel)};
}
// SCENIC EVENT END
// TRACK SAMPLE
function at(d){
 d=course.open?clamp(d,0,L):mod(d,L);const i=floor(d),t=d-i,a=track[i],b=track[course.open?min(i+1,L):(i+1)%L];
 return {p:lerp(a.p,b.p,t),r:lerp(a.r,b.r,t),f:lerp(a.f,b.f,t),u:lerp(a.u,b.u,t),k:mix(a.k,b.k,t)};
}
// 单程的可视缓冲只用于道路与镜头，不改变比赛里程或 AI 的终点。
function visualTrackAt(d){
 const a=at(d);
 if(!course.open||d>=0&&d<=L)return a;
 return {...a,p:mv(a.p,a.f,clamp(d<0?d:d-L,-120,120))};
}
const ahead=d=>track[course.open?clamp(Math.round(d),0,L):mod(Math.round(d),L)];
const point=(a,x=0,y=0,z=0)=>mv(mv(mv(a.p,a.r,x),a.u,y),a.f,z);
