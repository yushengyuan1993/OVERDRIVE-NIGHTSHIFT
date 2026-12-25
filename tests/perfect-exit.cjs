// A3：提取实际游戏物理；仅内存模拟，不访问云端或真实玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function scenario(o={}){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
 cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
 keys.clear();held.clear();resetRace(!!o.timed);phase='race';cars.length=o.rival?2:1;elapsed=5;
 hero.d=(o.pos??460)-4;hero.v=78;hero.x=o.wall?8.5:0;hero.steer=o.mirror?-1:1;
 if(o.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
 drift.dir=o.mirror?-1:1;drift.bend=165;drift.time=o.underTier?.2:.8;drift.distance=60;drift.total=60;
 drift.insideTime=0;drift.apex=0;keys.add(o.mirror?'left':'right');
 if(o.rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78}
 if(o.cool)hero.cool=.5;
 if(o.brake)keys.add('brake');
 if(o.auto)ahead(hero.d+4).k=0;
 if(o.link){hero.d=676;hero.steer=-1;drift.dir=-1;drift.bend=509;keys.clear();keys.add('left');
  drive.chain=1;drive.best=1;drive.until=9;drive.bend=165;
  drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true}}
 if(!o.auto){const key=o.link||o.mirror?'left':'right';keys.delete(key);if(typeof steerRelease==='function')steerRelease(key)}
 if(o.repress)keys.add('right');
 events.length=0;simulate(1/120);
 return {msg,best:drive.best,energy:drive.energy,power:hero.power,charge,impacts:drive.impacts,events:[...events],dir:drift.dir};
}
const run=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function steerTap(','function release('),'('+scenario.toString()+')'].join('\n'));
for(const pos of [459,460,474])for(const mirror of [false,true])assert.match(run({pos,mirror}).msg,/完美出弯/,pos+' 米应提示完美出弯');
for(const pos of [458,475])assert(!/完美出弯/.test(run({pos,mirror:true}).msg),'镜像窗口外不应提示');
for(const o of [{pos:458},{pos:475},{underTier:true},{brake:true},{cool:true},{wall:true},{rival:true},{auto:true},{repress:true},{timed:true},{timed:true,daily:true},{cup:true}]){
 const r=run(o);assert(!/完美出弯/.test(r.msg),'不得误判 '+JSON.stringify(o));
}
assert.equal(run({auto:true}).dir,0,'曲率降低应真实触发自然出漂');
for(const hit of [{wall:true},{rival:true}])assert.equal(run(hit).impacts,1,'必须真实发生碰撞');
const linked=run({link:true});
assert.match(linked.msg,/连续漂移.*×2/,'已衔接的目标弯优先连漂提示');
assert(!/完美出弯/.test(linked.msg),'同一弯不显示两个主要结果');
console.log('A3 主动释放窗口、异常及模式隔离通过');
function guideCase(o={}){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=o.cup?{level:1,rounds:[],size:3}:null;
 keys.clear();held.clear();resetRace(!!o.timed);phase='race';cars.length=1;elapsed=5;
 hero.d=(o.pos??460)-4;hero.v=78;hero.x=0;drift.dir=1;drift.bend=165;drift.time=o.underTier?.2:.8;
 if(o.brake)keys.add('brake');if(o.cool)hero.cool=.4;
 if(o.link)drive.link={entered:true,switched:true};
 const z=exitZone(hero);return z?{ready:z.ready,start:z.bend.start,end:z.bend.end}:null;
}
const guide=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function steerTap(','function release('),'('+guideCase.toString()+')'].join('\n'));
assert.equal(guide({pos:428}),null,'距弯尾超过 45 米不显示');
assert.equal(guide({pos:429}).ready,false,'提前 45 米预告');
assert.equal(guide({pos:458}).ready,false,'距弯尾 16 米为预告');
assert.equal(guide({pos:459}).ready,true,'距弯尾 15 米进入释放窗口');
for(const o of [{pos:475},{underTier:true},{brake:true},{cool:true},{link:true},{timed:true},{cup:true}])assert.equal(guide(o),null,'无效条件不显示 '+JSON.stringify(o));
console.log('通过：路肩预告及窗口边界');
function cueCase(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
 hero.d=454;hero.v=78;hero.steer=1;hero.x=0;drift.dir=1;drift.bend=165;drift.time=.8;keys.add('right');
 let count=0;for(let i=0;i<20;i++){events.length=0;simulate(1/120);count+=events.filter(e=>e==='exitReady').length}
 return count;
}
const cues=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function steerTap(','function release('),'('+cueCase.toString()+')'].join('\n'));
assert.equal(cues(),1,'每弯进入窗口只发一次提示音');
console.log('通过：窗口提示音一次');
// 同一操作与 A2 发布版比较实际物理和奖励；A3 只改变反馈。
function physicsScenario(o={}){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
 hero.d=456;hero.v=78;hero.x=0;hero.steer=1;drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=60;drift.total=60;drift.insideTime=0;drift.apex=0;
 drive.energy=.2;charge=.3;keys.add('right');keys.delete('right');
 if(!o.legacy&&typeof steerRelease==='function')steerRelease('right');
 for(let i=0;i<120;i++)simulate(1/120);
 return JSON.stringify({d:hero.d,x:hero.x,v:hero.v,dx:hero.dx,power:hero.power,energy:drive.energy,charge,chain:drive.chain,best:drive.best,perfect:drive.perfect,drift:drift.total,impacts:drive.impacts,elapsed});
}
const old=require('child_process').execFileSync('git',['cat-file','blob','84c0b0f07b434f9108efc055f58c66eab2d4e730'],{encoding:'utf8'});
function engine(source,fn){const part=(a,b)=>{if(a==='const courseCatalog='&&!source.includes(a))a='const courses=';const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i,a);return source.slice(i,j)};
 return vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+fn.toString()+')'].join('\n'))}
assert.equal(engine(html,physicsScenario)({}),engine(old,physicsScenario)({legacy:true}),'完美出弯不改变原物理、奖励或速度');
console.log('通过：主动松手物理与 A2 基线一致');
function systemRelease(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
 hero.d=456;hero.v=78;drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=60;keys.add('right');
 keys.delete('right');steerRelease('right');const before=!!drive.exitRelease;
 release();simulate(1/120);
 return {before,after:!!drive.exitRelease,msg};
}
const system=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),
 'const $=()=>({querySelectorAll:()=>[]});const downCodes=new Set();let swipe=null;',section('function steerTap(','function controls('),'('+systemRelease.toString()+')'].join('\n'))();
assert(system.before,'测试须先创建主动松手候选');assert.equal(system.after,false,'系统释放须清除候选');
assert(!/完美出弯/.test(system.msg),'暂停／失焦不产生完美出弯');
console.log('通过：系统释放清除候选');
// 投影绘制的基础契约：预告为单线、窗口为双线；禁止依赖闪烁或颜色作为唯一差别。
function drawn(ready,phaseValue='race'){
 const strokes=[];
 const context={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},stroke(){strokes.push({color:this.strokeStyle,width:this.lineWidth})}};
 const src=section('function drawExitGuide(){','function telemetry(){');
 const env={phase:phaseValue,hero:{},exitZone:()=>({ready,bend:{end:100}}),ctx:context,WIDTH:10,
  at:d=>d,point:(d,x,y)=>[d,x,y],project:p=>[p[0],p[1],50],min:Math.min,max:Math.max,clamp:(x,a,b)=>Math.max(a,Math.min(b,x))};
 vm.runInNewContext(src+'\ndrawExitGuide()',env);return strokes;
}
const preview=drawn(false),ready=drawn(true);
assert.equal(preview.length,20,'预告五段双侧单线（含描边）');
assert.equal(ready.length,30,'可释放窗口五段双侧双线（含描边）');
assert(preview.some(s=>s.color==='#4dd8e6')&&ready.some(s=>s.color==='#f4ffff'),'颜色同步变化');
assert.equal(drawn(true,'paused').length,0,'暂停不绘制路肩提示');
console.log('通过：路肩提示单线与双线形状及颜色');
// 用事件处理器验证两个键映射同一方向时，只有最后一次真实松开才记为主动释放。
function keyboardCase(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
 hero.d=456;hero.v=78;hero.steer=1;drift.dir=1;drift.bend=165;drift.time=.8;drift.distance=60;
 const event=code=>({code,repeat:false,preventDefault(){},target:{closest(){return false}}});
 handlers.keydown(event('ArrowRight'));handlers.keydown(event('KeyD'));
 for(let i=0;i<12;i++)human(hero,1/120);
 handlers.keyup(event('ArrowRight'));const first=!!drive.exitRelease;
 handlers.keyup(event('KeyD'));const final=!!drive.exitRelease;
 simulate(1/120);return {first,final,msg};
}
const input=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),
 "const handlers={};const document={addEventListener:(name,fn)=>{handlers[name]=fn}};const $=()=>({open:false});let swipe=null;const downCodes=new Set();",
 section('function steerTap(','function release('),section('const bind={','// 首页单指横滑选关'),'('+keyboardCase.toString()+')'].join('\n'))();
assert.equal(input.first,false,'同方向另一按键仍按住时不能认定释放');
assert.equal(input.final,true,'最后一个方向键松开后产生候选');
assert.match(input.msg,/完美出弯/,'实际键盘处理器能触发出弯提示');
console.log('通过：键盘释放与同方向双键');
