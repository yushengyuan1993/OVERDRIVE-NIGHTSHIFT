// SIMULATION
const colors=[
 ['#e9f5fc','#f62c43','#31eeff'],['#f22332','#261e2d','#ff872e'],
 ['#7140e8','#d6bbff','#fa56ff'],['#ffaa25','#273046','#35bfff'],
 ['#27d7c4','#d2fcfa','#53ffcf'],['#26283b','#e5ad51','#ffc75c'],
 ['#c8f7f0','#247f8e','#8bfff0'],['#1f467a','#f6c883','#6fcaff']
];
// 车库展示与竞速物理共用一组评分。计时赛锁定白昼的基准参数，保留原有影子。
let selected=0;
const gridModel=(id,player)=>!id?player:id===player?0:id;
const modelOf=c=>gridModel(c.id,selected);
const setups=[
 ['均衡','稳定易上手',85,85,85,85],
 ['极速','直道极速高',99,88,74,79],
 ['漂移','漂移升档快',82,85,90,99],
 ['重装','碰撞损速少',92,80,78,76],
 ['灵活','转向更灵敏',83,90,99,88],
 ['超频','超频蓄能快',95,96,77,82],
 ['轻量','加速灵敏、极速适中',80,99,94,88],
 ['巡航','高速稳定、加速较缓',97,78,88,80]
].map(([role,trait,v,a,h,d])=>({
 role,trait,ratings:[v,a,h,d],speed:(v-85)*.21,accel:1+(a-85)*.015,
 turn:1+(h-85)*.015,slide:1+(d-85)*.018,
 armor:role==='重装'?.46:1,energy:role==='超频'?1.18:1
}));
const drivers=[
 {name:'你',style:'自由'},
 {name:'烈风',style:'进攻',lane:-2.2,pace:1.2,reach:42},
 {name:'弧光',style:'漂移',lane:2.1,pace:-.7,reach:24},
 {name:'铁壁',style:'防守',lane:0,pace:.6,reach:32},
 {name:'流星',style:'抢带',lane:-3.6,pace:-1.4,reach:30},
 {name:'夜隼',style:'追击',lane:3.6,pace:1,reach:26}
];
const keys=new Set(),held=new Map(),steeringPointers=new Map();
let steeringLightsDirty=false;
function running(key){
 if(keys.has(key))return true;
 for(const action of held.values())if(action===key)return true;
 return false;
}
// 多个同向输入取最大舵量，键盘始终保留离散满舵。
function steeringStrength(action){
 if(keys.has(action))return 1;
 let value=0;
 for(const [id,heldAction] of held)if(heldAction===action)value=max(value,steeringPointers.get(id)?.strength??1);
 return value;
}
let cars,hero,rank,lapTimes,elapsed,charge,burst,slip,hit,timeLeft,msg,msgEnd,phase='home',previous='race',view=0,pb=0,lapRecord=0;
const events=[];
let drift,tapDir=0,tapLeft=0;
const driftReady=.4;
const tierTimes=[driftReady,1.2,2.2],tierColors=['#ffab55','#49cdff','#ffcf43','#d992ff'];
const overdriveDuration=5;
let drive,finishProgress=-1;
function driftTier(){
 if(!drift.dir||drift.time+1e-7<driftReady)return 0;
 if(trial)return 1;
 return drift.time+1e-7>=tierTimes[2]?3:drift.time+1e-7>=tierTimes[1]?2:1;
}
function gainEnergy(amount){
 if(trial||drive.left>0||drive.energy>=1)return;
 drive.energy=clamp(drive.energy+amount*hero.setup.energy);
 if(drive.energy===1){events.push('ready');say('超频就绪 · 再按氮气',1.55)}
}
// 只接受一次新的按下。提前长按不能抢起步，氮气用尽也能主动点燃已满的超频。
function nitroPress(){
 if(trial||running('nitro')||drive.brakeEnabled&&running('brake'))return;
 if(phase==='race'||phase==='count'&&timeLeft<=.23)drive.tap=true;
}
// 消费刹车按下前缓存的氮气动作，避免同一物理步内点按后松刹误点火。
function brakePress(){
 if(!drive?.brakeEnabled||phase!=='race'&&phase!=='count')return;
 drive.tap=false;
 if(hero){hero.power=0;drive.left=0}
}
function updateDrive(c,dt,brake){
 drive.left=max(0,drive.left-dt);
 if(drive.left<1e-7)drive.left=0;
 if(drive.tap&&!brake){
   if(elapsed<=.25&&!drive.start){
     drive.start=true;c.power=1.28;gainEnergy(.12);events.push('boost');
   }else if(drive.energy===1&&!drive.left){
     drive.left=overdriveDuration;drive.energy=0;drive.uses++;
     events.push('overdrive');say('OVERDRIVE',.85);
   }
 }
 drive.tap=false;
 drive.fx=mix(drive.fx,drive.left>0?1:0,dt*9);
 if(!drift.dir&&elapsed>drive.until)drive.chain=0;
}
function breakChain(){
 drive.chain=0;drive.until=0;drive.link=null;drive.pendingLinkReward=null;drive.exitRelease=null;drive.exitResult=null;
}
function rewardDrift(tier,linked=false,perfectExit=false){
 // 每段弯道最多结算一次。连续贴近内线且无碰撞才计入完美漂移。
 const perfect=drift.apex>=.24;
 if(drive.bend!==drift.bend){
   if(chapterRun?.id==='port-link'&&linked&&bends.length>=2&&drift.bend%L===bends[1].start)chapterRun.linkDone=true;
   drive.bend=drift.bend;drive.chain++;drive.until=elapsed+3.8;
   drive.best=max(drive.best,drive.chain);
   if(perfect){drive.perfect++;charge=clamp(charge+.09)}
   const multiplier=1+.15*min(4,drive.chain-1);
   gainEnergy((.052*tier+(perfect?.05:0))*multiplier);
   hero.power=max(hero.power,[0,.48,.86,1.32][tier]);
   events.push('boost');
   if(perfectExit)drive.exitResult=true;
   else say(linked&&drive.chain>1?'连续漂移  ×'+drive.chain:(perfect?'完美漂移':'出弯冲刺')+(drive.chain>1?'  ×'+drive.chain:'  '+Math.round(drift.distance)+' m'),1);
 }
}
function checkPasses(){
 for(const rival of cars){
   if(!rival.id||rival.eliminated)continue;
   const gap=rival.d-hero.d,side=abs(rival.x-hero.x);
   // 必须从后方超过，碰撞挤过不计。每圈每位对手最多奖励一次。
   if(rival.gap>0&&gap<=0&&!hero.cool&&!rival.cool&&!rival.finish&&rival.passed!==lapTimes.length){
     rival.passed=lapTimes.length;
     const close=side>=2.83&&side<4.8;
     if(close){
       drive.close++;charge=clamp(charge+.11);say('极限超车  +11%',1);
       drive.flyby=Math.sign(rival.x-hero.x);events.push('flyby');
     }
     gainEnergy(close?.17:.065);
   }
   rival.gap=gap;
 }
}
let trial=false,trialBest=null,trace=[],ghost=null,publicRaceGhost=null;
const sampleStep=3;
const yawOf=c=>clamp(c.dx*.009+c.steer*.052,-.21,.21)+(c.id?c.slide*.33:drift.angle*.41);
// 按距离存储通过时刻、横向位置、转向和车身偏航。每条赛道只保留最快一圈。
// 赛道长度均为 6 的倍数，最后一个采样点恰好是终点。
function sampleTrial(last,lastX,dt){
 const d=trace.length*sampleStep;
 if(hero.d<d)return;
 const t=(d-last)/(hero.d-last);
 trace.push([Math.round((elapsed-dt*(1-t))*1000),Math.round(mix(lastX,hero.x,t)*100),
   Math.round(hero.steer*100),Math.round(yawOf(hero)*1000)]);
}
function validTrial(value){
 const a=value?.samples;
 return Number.isFinite(value?.time)&&value.time>0&&Array.isArray(a)&&a.length===L/sampleStep+1&&
   a.every((row,i)=>Array.isArray(row)&&row.length===4&&row.every(Number.isInteger)&&
     (i?row[0]>a[i-1][0]:row[0]===0)&&abs(row[1])<=850&&abs(row[2])<=100&&abs(row[3])<=630)&&
   a[a.length-1][0]===Math.round(value.time*1000);
}
// 公开轨迹来自网络，先按当前赛道严格校验；不能修补采样或覆盖本机纪录。
function validPublicGhost(samples,timeMs,length){
 if(!Number.isSafeInteger(timeMs)||timeMs<1||timeMs>600000||
    !Number.isSafeInteger(length)||length<=0||length%sampleStep!==0||
    !Array.isArray(samples)||samples.length<2||samples.length>2048||samples.length!==length/sampleStep+1)return false;
 for(let i=0;i<samples.length;i++){
   const row=samples[i];
   if(!Array.isArray(row)||row.length!==4||!row.every(Number.isSafeInteger)||
      (i===0?row[0]!==0:row[0]<=samples[i-1][0])||row[0]>timeMs||
      Math.abs(row[1])>850||Math.abs(row[2])>100||Math.abs(row[3])>630)return false;
 }
 return samples[samples.length-1][0]===timeMs&&JSON.stringify(samples).length<=65536;
}
// PUBLIC GHOST VALIDATION END
// 影子只供绘制，不进入碰撞、尾流、加速带或排名计算。
function sampleGhost(){
 const source=publicRaceGhost||trialBest;
 if(!trial||!source||elapsed>=source.time||hero.finish)return null;
 const a=source.samples,ms=elapsed*1000;
 let i=0,j=a.length-1;
 while(j-i>1){
   const mid=(i+j)>>1;
   if(a[mid][0]<=ms)i=mid;else j=mid;
 }
 const t=clamp((ms-a[i][0])/(a[j][0]-a[i][0]));
 const value=k=>mix(a[i][k],a[j][k],t);
 return {id:0,d:(i+t)*sampleStep,x:value(1)/100,steer:value(2)/100,yaw:value(3)/1000};
}
function trialDelta(){
 const a=trialBest.samples,p=clamp(hero.d/sampleStep,0,a.length-1),i=min(floor(p),a.length-2);
 return (hero.finish||elapsed)-mix(a[i][0],a[i+1][0],p-i)/1000;
}
function say(s,d=1.15){msg=s;msgEnd=elapsed+d;events.push('say')}
function resetRace(timed=false,rule=TRIAL_RULE_V1,mode='race'){
 if(timed&&rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 // 日赛版本由服务端限定，任何调用均不能将其切换到 v2。
 activeTrialRule=timed&&!dailyRun?rule:TRIAL_RULE_V1;
 if(mode!=='race'&&mode!=='elimination'&&mode!=='descent'&&mode!=='pursuit'&&mode!=='checkpoint')throw new Error('Unsupported race mode');
 if((mode==='descent')!==!!course.open||(course.open&&(timed||dailyRun||cup)))throw new Error('Invalid open course mode');
 if(mode==='elimination'&&(timed||dailyRun||cup||course.id!=='port'))throw new Error('Invalid elimination mode');
 const chapterBay=course.id==='bay'&&((mode==='pursuit'&&chapterRun?.id==='bay-pursuit')||(mode==='checkpoint'&&chapterRun?.id==='bay-time'));
 if(mode==='pursuit'&&(timed||dailyRun||cup||(course.id!=='port'&&!chapterBay)))throw new Error('Invalid pursuit mode');
 if(mode==='checkpoint'&&(timed||dailyRun||cup||(course.id!=='port'&&!chapterBay)))throw new Error('Invalid checkpoint mode');
 publicRaceGhost=null;
 elimination=mode==='elimination'?createElimination([0,1,2,3,4,5],L):null;
 descentSession=mode==='descent'?{mode,course:course.id,rule:'ordinary-current',participants:[0,1,2,3,4,5],distance:L,result:null}:null;
 pursuit=mode==='pursuit'?createPursuit(L):null;
 if(pursuit)pursuit.config={mode:'pursuit',course:course.id,rule:'ordinary-current',participants:[0,1],distance:L};
 checkpointRun=mode==='checkpoint'?createCheckpointRace(L,[L*.25,L*.5,L*.75],9,7):null;
 if(checkpointRun)checkpointRun.config={mode:'checkpoint',course:course.id,rule:'ordinary-current',participants:[0],distance:L};
 if(elimination)elimination.config={mode:'elimination',course:course.id,rule:'ordinary-current',participants:[0,1,2,3,4,5],distance:L*5};
 steeringPointers.clear();steeringLightsDirty=false;
 finishProgress=-1;
 if(chapterRun)chapterRun.linkDone=false;
 trial=timed;LAPS=elimination?5:trial||course.open||pursuit||checkpointRun||chapterRun?1:raceLaps();
 trace=trial?[[0,0,0,0]]:[];ghost=null;tapDir=tapLeft=0;
 cars=(trial||checkpointRun?colors.slice(0,1):pursuit?colors.slice(0,2):colors.slice(0,drivers.length)).map((_,i)=>({id:i,d:[0,8,13,19,26,31][i],x:[0,-4.5,4,0,-4,4][i],
   v:0,dx:0,steer:0,power:0,cool:0,push:0,pad:-999,finish:0,boost:false,aim:0,slide:0,exitBoost:0}));
 if(pursuit)cars[1].d=chapterRun?.id==='bay-pursuit'?25:80;
 for(const c of cars)c.setup=setups[trial?0:modelOf(c)];
 hero=cars[0];elapsed=0;rank=cars.length;lapTimes=[];slip=hit=burst=0;
 drive={energy:0,left:0,fx:0,brake:0,uses:0,tap:false,start:false,chain:0,best:0,until:0,bend:null,perfect:0,close:0,
   rush:0,kick:0,flyby:0,peak:0,passes:0,impacts:0,wetWin:false,
   linkEnabled:!timed&&!cup&&!dailyRun,brakeEnabled:!timed&&!cup&&!dailyRun,exitEnabled:!timed&&!cup&&!dailyRun,
   neutralEnabled:!timed&&!cup&&!dailyRun,
   link:null,pendingLinkReward:null,exitRelease:null,exitResult:null,exitCueBend:null};
 resetWeather();
 drift={dir:0,angle:0,time:0,distance:0,total:0,lock:0,inside:0,guide:0,apex:0,bend:0};
 charge=.64;msg='';msgEnd=0;events.length=0;timeLeft=3;
}
// 近距离避免横切玩家；环线车群密集时优先保留原有对手避让，避免夹车。
function avoidPlayerCutIn(c,player,target,traffic,open){
 if(player.finish||player.eliminated||abs(player.d-c.d)>=12||(c.x-player.x)*(target-player.x)>=0)return target;
 if(!open&&traffic.some(o=>o!==c&&o!==player&&!o.finish&&!o.eliminated&&abs(o.d-c.d)<12&&abs(o.x-c.x)<5))return target;
 return c.x;
}
function pilot(c,dt){
 const i=c.id,driver=drivers[i],s=c.setup,k=ahead(c.d+38).k,now=ahead(c.d).k;
 const level=raceLevel(),expert=level===2;
 const bend=max(abs(k),abs(ahead(c.d+64).k)*.9,abs(now)*.65);
 let target=driver.lane+sin(c.d*.023+i*4)*1.24+clamp(k*208,-2.6,2.6);
 // 每种策略先选线再避让。防守车只在后车还没接近时守内线，不横切并排车辆。
 let front=null,back=null;
 for(const o of cars){
   if(c===o||o.finish||o.eliminated)continue;
   if(o.d>c.d&&(!front||o.d<front.d))front=o;
   if(o.d<c.d&&(!back||o.d>back.d))back=o;
 }
 const gap=front?front.d-c.d:Infinity;
 const attack=driver.style==='进攻'&&gap<42&&bend<.007;
 const chase=driver.style==='追击',collect=driver.style==='抢带';
 const tow=chase&&gap<38&&gap>14&&bend<.006;
 if(driver.style==='漂移'||expert){
   const specialist=driver.style==='漂移';
   const sliding=abs(now)>(specialist?.005:.008)&&c.v>weather.entry&&!c.cool;
   if(sliding)target=Math.sign(now)*4.8;
   if(!sliding&&abs(c.slide)>.85&&abs(now)<.004)c.exitBoost=specialist?.8:.53;
   c.slide=mix(c.slide,sliding?Math.sign(now):0,dt*6);
 }
 c.exitBoost=max(0,c.exitBoost-dt);
 if(driver.style==='防守'&&back&&c.d-back.d>10&&c.d-back.d<38)target=abs(k)>.003?Math.sign(k)*3.6:back.x*.75;
 const lane=mod(c.d,L);
 for(const [p,x] of pads){
   if(lane>p-(collect?92:expert?73:52)&&lane<p+10&&abs(c.x-x)<(collect?10:expert?7:4.8))target=x;
 }
 if(tow)target=front.x;
 else if(gap<driver.reach&&abs(target-front.x)<3.65){
   const side=c.x>front.x?1:-1;
   target=front.x+side*4.3;
   if(abs(target)>7.5)target=front.x-side*4.3;
 }
 // 并排时保持横向间距，前车封住去路时提前收油。
 for(const o of cars){
   if(o===c||o.finish||o.eliminated||abs(c.d-o.d)>8||abs(target-o.x)>3.5)continue;
   target=o.x+(c.x>o.x?3.5:-3.5);
 }
 target=avoidPlayerCutIn(c,hero,target,cars,course.open);
 c.aim=clamp(target,-7,7);
 c.steer=clamp((c.aim-c.x)*.26,-1,1);
 c.dx=mix(c.dx,c.steer*(attack?14:12)+weather.gust,dt*4.6*handlingAt(c.d)*s.turn);
 // 追击只调整目标速度。没有瞬移，弯道、天气和碰撞仍然限制车速。
 const affinity=cos((i-theme)*TAU/(drivers.length-1));
 const pursuit=clamp((hero.d-c.d-(chase?28:46)+affinity*26)/110);
 const sprinting=attack||c.exitBoost>0||bend<.0047&&sin((elapsed+i*3)*.57)>.68&&elapsed>6;
 c.boost=sprinting||pursuit>.24;
 const goal=(expert?92:level===0?77:84)+course.pace+driver.pace+affinity*2+s.speed*.55+2.6*sin(c.d*.018+i*1.62);
 const corner=min(21,bend*1020)*(1.2-s.turn*.2-abs(c.slide)*.34);
 const desired=goal-corner+max(sprinting?11:tow?6:0,pursuit*30)+(c.power>0?19:0)-min(30,bend*1900)*(1-weather.grip);
 const blocked=gap<11&&abs(c.x-front.x)<3.15;
 c.v+=clamp(((blocked?min(desired,front.v-3):desired)-c.v)*2,-30,(expert?25:21)*s.accel)*dt;
}
// 仅同圈相邻反向真实弯道允许衔接；弯道标识沿用漂移结算的圈号和起点。
function linkTarget(c){
 const lap=floor((c.d+4)/L);
 const i=bends.findIndex(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir);
 if(i<0||i+1>=bends.length)return null;
 const a=bends[i],b=bends[i+1],gap=b.start-a.end;
 return b.dir===-a.dir&&gap>=0&&gap<=60?{lap,from:a,to:b,switched:false,entered:false}:null;
}
// 使用已有真实弯道与前视里程，避免用屏幕像素或分段猜测判定窗口。
function exitZone(c){
 if(!drive.exitEnabled||!drift.dir||!driftTier()||c.cool||drift.brakeTicks||running('brake')||
    drive.link?.entered&&drive.link.switched)return null;
 const lap=floor((c.d+4)/L),pos=mod(c.d+4,L);
 const bend=bends.find(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir);
 if(!bend||pos<bend.end-45||pos>bend.end)return null;
 return {bend,lap,pos,ready:pos>=bend.end-15};
}
// 只在真实键盘松开或正常 pointerup 后调用；取消与暂停不得制造主动松手。
function steerRelease(action){
 const sign=action==='right'?1:action==='left'?-1:0;
 if(phase!=='race'||!sign||sign!==drift.dir||running('left')||running('right'))return;
 const zone=exitZone(hero);
 if(zone?.ready)drive.exitRelease={bend:drift.bend,lap:zone.lap};
}
function endDrift(clean,perfectExit=false){
 if(!drift.dir)return;
 const tier=driftTier();
 if(clean&&tier){
   if(trial){
     hero.power=max(hero.power,min(.78,.26+drift.time*.23));
     events.push('boost');say('出弯冲刺  ·  '+Math.round(drift.distance)+' m',.85);
   }else if(drive.link&&drive.link.entered&&drive.link.switched&&drift.bend===drive.link.lap*L+drive.link.to.start){
     // 结算等本步碰撞检测结束，避免同一步受撞仍提示成功。
     drive.pendingLinkReward={tier,drift:{...drift},linked:true};
     drive.link=null;
   }else rewardDrift(tier,false,perfectExit);
 }
 if(!clean){breakChain();drive.link=null;drive.pendingLinkReward=null}
 else if(!tier&&drive.link?.entered)drive.link=null;
 drift.dir=0;drift.lock=.24;drift.brakeTicks=0;drive.exitRelease=null;
}
function human(c,dt){
 // 仅在中线持续停留约 60ms 才停舵；保留触点以便滑出后继续控制。
 for(const [id,pointer] of steeringPointers){
   if(pointer.within&&!pointer.neutral&&++pointer.ticks>=8){
     pointer.neutral=true;pointer.analog=true;pointer.strength=0;held.set(id,'neutral');tapLeft=0;steeringLightsDirty=true;
   }
 }
 const s=c.setup;
 const brake=running('brake'),left=running('left'),right=running('right');
 if(brake&&drive.brakeEnabled){c.power=0;drive.left=0}
 drive.brake=mix(drive.brake,Number(brake),dt*12);
 if(!trial)updateDrive(c,dt,brake);
 // 同一帧内按下又松开的点按也能完成一次微调，长按和反向输入直接生效。
 const steer=left||right?Number(right)-Number(left):[...held.values()].includes('neutral')?0:tapLeft>0?tapDir:0;
 tapLeft=max(0,tapLeft-dt);
 const k=ahead(c.d+4).k;
 if(drive.exitRelease&&(left||right||brake||c.cool))drive.exitRelease=null;
 // 正常按住仍用原来的入漂节奏。松手快速回正，反打只在消除旧方向时提速。
 // 计时赛沿用旧响应，确保相同输入可复现已有影子。
 let turnRate=10;
 if(modernHandling()){
   if(!steer)turnRate=28;
   else if(steer*c.steer<0)turnRate=32;
 }
 const steerAmount=left||right?(steer?steer*steeringStrength(steer<0?'left':'right'):0):steer;
 c.steer=mix(c.steer,steerAmount,dt*turnRate*s.turn);
 // 入弯需要连续同向输入。较低的退出阈值可防止曲率波动造成反复切换。
 drift.lock=max(0,drift.lock-dt);
 const completedLink=!!(drive.link&&drive.link.entered&&drive.link.switched&&drift.bend===drive.link.lap*L+drive.link.to.start);
 if(drive.link){
   const link=drive.link,pos=mod(c.d+4,L);
   if(brake||c.cool||c.v<weather.entry-6||floor((c.d+4)/L)!==link.lap||
      !link.entered&&pos>link.to.start+24||link.switched&&steer===link.from.dir)drive.link=null;
   else if(!link.entered&&steer===link.to.dir&&!(left&&right))link.switched=true;
 }
 if(drift.dir){
   const lap=floor((c.d+4)/L),pos=mod(c.d+4,L);
   const current=bends.find(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir&&pos>=b.start-8&&pos<b.end+8);
   // 每段漂移只允许一次轻刹资格，最多 14 个固定物理步；中断必须立即生效。
   if(brake){
     if(drive.brakeEnabled&&!c.cool&&c.v>=weather.entry&&steer===drift.dir&&current&&k*drift.dir>=.0025&&
        (drift.brakeTicks>0||!drift.brakeUsed)){
       drift.brakeUsed=true;drift.brakeTicks=(drift.brakeTicks||0)+1;
       if(drift.brakeTicks>14)endDrift(false);
     }else endDrift(false);
   }else if(drift.brakeTicks){
     if(c.cool||c.v<weather.entry||steer!==drift.dir||!current||k*drift.dir<.0025)endDrift(false);
     else drift.brakeTicks=0;
   }
   if(drift.dir&&!brake&&(c.cool>0||c.v<weather.entry-6))endDrift(false);
   else if(drift.dir&&!brake&&steer===-drift.dir){
     const link=drive.linkEnabled&&driftTier()?linkTarget(c):null,pos=mod(c.d+4,L);
     if(link&&pos>=link.from.end-18&&pos<=link.from.end&&!(left&&right)){
       link.switched=true;
       // 提前出弯奖励也延后到碰撞判定，且仅结算一次。
       drive.pendingLinkReward={tier:driftTier(),drift:{...drift},linked:completedLink};
       drift.dir=0;drift.lock=.24;drive.link=link;
     }else endDrift(false);
   }else if(drift.dir&&!brake&&(!steer||k*drift.dir<.0025)){
     const link=drive.linkEnabled&&steer===drift.dir&&driftTier()?linkTarget(c):null;
     const release=drive.exitRelease;
     const linked=drive.link?.entered&&drive.link.switched;
     const perfectExit=!steer&&release&&release.bend===drift.bend&&release.lap===floor((c.d+4)/L)&&!linked;
     endDrift(true,!!perfectExit);
     if(link){
       if(drive.pendingLinkReward)drive.pendingLinkReward.next=link;else drive.link=link;
     }
   }
 }else{
   const d=mod(c.d+4,L),lap=floor((c.d+4)/L);
   const bend=bends.find(b=>b.dir===steer&&d>=b.start-8&&d<b.end+8);
   const link=drive.link,linkEntry=link&&link.switched&&!link.entered&&bend===link.to&&lap===link.lap&&d<=link.to.start+24;
   if(!brake&&!c.cool&&(!drift.lock||linkEntry)&&c.v>=weather.entry&&k*steer>.0045&&c.steer*steer>.74){
     drift.dir=steer;drift.time=drift.distance=drift.apex=drift.insideTime=0;
     drift.brakeTicks=0;drift.brakeUsed=false;
     drift.bend=lap*L+(bend?.start??floor(d/80)*80);
     if(linkEntry)link.entered=true;
   }
 }
 const holdingBrake=brake&&drift.dir&&drift.brakeTicks>0;
 if(drift.dir&&!holdingBrake){
   const prev=driftTier();
   drift.time+=dt*s.slide;drift.distance+=c.v*dt;drift.total+=c.v*dt;
   const inside=c.x*drift.dir;
   drift.insideTime=inside>=2.3&&inside<=7.6?drift.insideTime+dt:0;
   drift.apex=max(drift.apex,drift.insideTime);
   if(!trial&&prev!==driftTier())events.push('tier'+driftTier());
 }
 const response=handlingAt(c.d);
 drift.angle=mix(drift.angle,drift.dir,dt*(drift.dir?8:6*response));
 const slide=abs(drift.angle);
 const wake=!trial&&cars.some(o=>!o.finish&&!o.eliminated&&o.d-c.d>4&&o.d-c.d<28&&abs(o.x-c.x)<2.7);
 slip=mix(slip,wake?1:0,dt*5);
 const overdrive=drive.left>0&&!brake;
 const nitro=!overdrive&&running('nitro')&&!brake&&charge>(c.boost?.002:.14);
 if(nitro&&!c.boost)events.push('boost');
 c.boost=nitro;
 charge=clamp(charge+dt*((nitro?-.244:.023+slip*.15)+(drift.dir&&!holdingBrake?.105*(1+weather.bonus):0)));
 gainEnergy(dt*(slip*.034+(drift.dir&&!holdingBrake?.019:0)));
 const boost=nitro||c.power>0||overdrive;
 // 用固定时间步平滑镜头反馈，暂停或改变渲染帧率时，视野和加速脉冲都不会跳变。
 drive.rush=mix(drive.rush,clamp((c.v-48)/76),dt*4.5);
 drive.kick=boost&&burst<.1?1:max(0,drive.kick-dt*3.4);
 drive.flyby*=Math.exp(-7*dt);
 burst=mix(burst,boost?1:0,dt*6);
 const desired=brake?22:(overdrive?134.4:boost?(nitro&&c.power>0?112:103):78+slip*5)+s.speed-slide*(4/s.slide);
 const acceleration=overdrive?64:drive.start&&elapsed<.86?52:boost?37:21;
 c.v+=clamp((desired-c.v)*1.52,brake?-47:-19,acceleration*s.accel)*dt;
 // 漂移时保留侧向惯性，车头朝弯内偏转。靠近内侧护栏时减小转向，松手后平滑恢复抓地力。
 const sideForce=clamp(k*c.v*c.v*.083,-15.6,15.6);
 // 高速时只收敛小幅修正，持续转向保留满舵能力。
 const trim=modernHandling()?1-.18*clamp((c.v-78)/38)*(1-abs(c.steer)):1;
 const grip=c.steer*trim*(10.2+min(7,c.v*.078))*sqrt(s.turn)-sideForce;
 const carve=c.steer*(10.5-8*clamp(c.steer*c.x/6))-.62*sideForce;
 let lateral=mix(grip,carve,slide)+weather.gust;
 // 按预告提前转向时，越接近弯内护栏，转向增量越小。出弯留少许松手时间。
 if(steer&&(drift.dir===steer||nextBend()?.dir===steer)){
   drift.inside=steer;drift.guide=.48;
 }else drift.guide=max(0,drift.guide-dt);
 if(drift.guide>0&&lateral*drift.inside>0){
   lateral*=1-clamp((c.x*drift.inside-2.75)/3.55);
 }
 const level=raceLevel();
 if(level===0){
   // 松手时减小弯道离心效应，接近护栏时才逐步介入，不替玩家选线。
   if(!steer)lateral=lateral*.42-c.x*.48;
   if(c.x*lateral>0)lateral*=1-clamp((abs(c.x)-5.6)/2.4);
   lateral-=Math.sign(c.x)*max(0,abs(c.x)-7)*5;
 }else if(modernHandling()&&level===1&&c.x*steer>=0&&c.x*lateral>0){
   // 专业仅在最后约 1.6 米减缓向护栏的侧移，包括松手后的外滑，反打时不介入。
   lateral*=1-.5*clamp((abs(c.x)-6.8)/1.6);
 }
 // 刚按下时快速响应，持续转向逐步回到原有惯性，避免长弯过早贴到内侧。
 let rate=6.8;
 if(modernHandling()){
   if(!steer)rate=20;
   else if(steer*c.dx<0)rate=26;
   else rate=mix(16,rate,abs(c.steer));
 }
 // 刹车至少维持原来的抓地响应，不能拖慢同时进行的反打。
 const lateralRate=mix(rate,3.8,slide)*response*s.turn;
 c.dx=mix(c.dx,lateral,dt*(brake?max(9,lateralRate):lateralRate));
 // 轻刹逐步削弱朝弯外的速度，不将车辆强制吸向道路中心。
 if(holdingBrake&&c.dx*drift.dir<0)c.dx*=max(0,1-dt*6);
}
function simulate(dt){
 const last=hero.d,lastX=hero.x,moves=[];let eliminatedThisStep=0;
 elapsed+=dt;hit=max(0,hit-dt*2.6);
 updateWeather(dt);
 for(const c of cars){
   if(c.eliminated)continue;
   c.power=max(0,c.power-dt);c.cool=max(0,c.cool-dt);
   if(c.id)pilot(c,dt);else human(c,dt);
   c.x+=(c.dx+c.push)*dt;c.push*=Math.exp(-7*dt);
   if(abs(c.x)>8.42){
     c.x=Math.sign(c.x)*8.4;
     if(!c.cool){
       c.v*=1-.24*c.setup.armor;c.cool=.8;c.push=-Math.sign(c.x)*11;
       if(!c.id){drive.impacts++;endDrift(false);breakChain();hit=1;events.push('impact');c.power=0}
     }
     c.dx*=-.3;
   }
   const was=c.d;
   c.d+=c.v*dt/clamp(1-ahead(c.d).k*c.x,.88,1.12);
   const t=mod(c.d,L);
   for(const [p,x] of pads){
     if(t>=p&&t<p+14&&abs(c.x-x)<2.8&&c.d-c.pad>18){
       c.power=!c.id&&drive.brakeEnabled&&running('brake')?0:1.12;c.pad=c.d;
       if(!c.id){charge=min(1,charge+.19);events.push('pad');say('加速带  +19%')}
     }
   }
   if(elimination||pursuit||checkpointRun)moves.push({id:c.id,from:was,to:c.d});
   else if(!c.finish && c.d>=L*LAPS)c.finish=elapsed-dt*(c.d-L*LAPS)/(c.d-was);
 }
 if(checkpointRun){
   const passed=checkpointRun.next,move=moves.find(m=>m.id===0);
   advanceCheckpointRace(checkpointRun,move,elapsed-dt,dt);
   if(checkpointRun.next>passed)say('检查点  +'+checkpointRun.bonus+' 秒',1.2);
 }
 if(pursuit){
   advancePursuit(pursuit,moves,elapsed-dt,dt);
   if(pursuit.result)rank=pursuit.result.reason==='lost'?2:1;
 }
 if(elimination){
   const count=elimination.eliminated.length;
   advanceElimination(elimination,moves,elapsed-dt,dt);
   for(const row of elimination.eliminated.slice(count))cars.find(c=>c.id===row.id).eliminated=true;
   eliminatedThisStep=elimination.eliminated.length-count;
   if(elimination.result)rank=elimination.result.position;
   else if(elimination.eliminated.length>count)say('剩余 '+elimination.active.size+' 位车手',1);
 }
 for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
   const a=cars[i],b=cars[j],z=b.d-a.d,x=b.x-a.x;
   if(a.finish||b.finish||a.eliminated||b.eliminated||abs(z)>4.1||abs(x)>2.83)continue;
   const push=(x>0?1:-1)*(2.83-abs(x))*.47;
   a.x=clamp(a.x-push,-8.4,8.4);b.x=clamp(b.x+push,-8.4,8.4);
   if(a.cool<=0&&b.cool<=0){
     const trailing=z>0?a:b;
     trailing.v*=1-.095*trailing.setup.armor;a.cool=b.cool=.5;
     if(!i){drive.impacts++;endDrift(false);breakChain();events.push('impact');hit=.42}
   }
 }
 // 路肩提示只在入窗口时响一次；受撞步不播放提示或完美出弯结果。
 const exit=exitZone(hero);
 if(exit?.ready&&drive.exitCueBend!==drift.bend){drive.exitCueBend=drift.bend;events.push('exitReady')}
 if(drive.exitResult){drive.exitResult=null;say('完美出弯',1)}
 // 撞墙或撞车已在上方清除待结算；成功时复用原奖励入口。
 if(drive.pendingLinkReward){
   const pending=drive.pendingLinkReward;drive.pendingLinkReward=null;
   const current=drift;drift=pending.drift;
   rewardDrift(pending.tier,pending.linked);
   drift=current;
   if(pending.next)drive.link=pending.next;
 }
 drive.peak=max(drive.peak,hero.v);
 if(weather.rain>.35)drive.wetWin=true;
 if(trial)sampleTrial(last,lastX,dt);
 else if(!elimination?.result&&!pursuit?.result&&!checkpointRun?.result){
   checkPasses();
   const oldRank=rank;
   rank=1+cars.filter(o=>!o.eliminated&&(hero.finish?o.finish&&o.finish<hero.finish:o.d>hero.d)).length;
   if(elimination){
     const danger=rank===elimination.active.size;
     if(danger&&!elimination.danger)say('危险 · 当前末位',.9);
     elimination.danger=danger;
   }
   if(rank<oldRank&&!eliminatedThisStep){drive.passes+=oldRank-rank;events.push('pass')}
 }
 if(checkpointRun?.result?.reason!=='timeout'&&pursuit?.result?.reason!=='lost'&&floor(hero.d/L)>floor(last/L)){
   const crossing=elapsed-dt*(hero.d%L)/(hero.d-last);
   lapTimes.push(crossing-lapTimes.reduce((a,x)=>a+x,0));
   if(!hero.finish&&!elimination&&!pursuit&&!checkpointRun){events.push('lap');say(lapTimes.length===LAPS-1?'最后一圈':'第 '+(lapTimes.length+1)+' 圈',1.65)}
 }
}
