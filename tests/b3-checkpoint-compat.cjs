// B3：相同固定输入对照发布前版本，确保已有赛制的物理与成绩未变化。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const current=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const original=require('child_process').execFileSync('git',['cat-file','blob','a2f7231af7cd3fb96ec4abb708f321f0f9ec4806'],{encoding:'utf8'});
function part(s,a,b){if(a==='const courseCatalog='&&!s.includes(a))a='const courses=';const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)}
function run(mode){
 setTrack(0,mode==='descent'?forestCourse:undefined);selections.set(course.id,'clear');selected=0;difficulty=1;cup=mode==='cup'?{level:1,rounds:[],size:3}:null;dailyRun=mode==='daily'?{climate:'clear'}:null;
 keys.clear();held.clear();resetRace(mode==='trial'||mode==='daily',1,mode==='elimination'?'elimination':mode==='descent'?'descent':mode==='pursuit'?'pursuit':'race');phase='race';let last=0,eventCounts={};
 for(let step=0;step<1800&&!hero.finish&&!pursuit?.result;step++){
   const dir=step<300?0:step<700?1:step<1000?-1:0;
   if(dir!==last){keys.delete('left');keys.delete('right');if(dir){const key=dir>0?'right':'left';keys.add(key);steerTap(key)}last=dir}
   if(step===800)keys.add('brake');if(step===810)keys.delete('brake');
   simulate(1/120);for(const e of events)eventCounts[e]=(eventCounts[e]||0)+1;events.length=0;
 }
 return JSON.stringify({elapsed,rank,hero:{d:hero.d,x:hero.x,v:hero.v,dx:hero.dx,steer:hero.steer,finish:hero.finish},cars:cars.map(c=>({id:c.id,d:c.d,x:c.x,v:c.v,finish:c.finish})),charge,energy:drive.energy,chain:drive.chain,impacts:drive.impacts,lapTimes,trace,eventCounts});
}
function engine(source){return vm.runInNewContext([part(source,'const PI=','// AUDIO AND MESH'),part(source,'const courseCatalog=','// ENGINE'),part(source,'function steerTap(','function release('),'('+run+')'].join('\n'))}
for(const mode of ['race','trial','daily','cup','elimination','descent','pursuit'])assert.equal(engine(current)(mode),engine(original)(mode),mode+' 固定输入应与上线基线完全一致');
console.log('通过：普通竞速、计时、每日、锦标赛、B1、B2 和追击固定输入与追击发布基线一致');
