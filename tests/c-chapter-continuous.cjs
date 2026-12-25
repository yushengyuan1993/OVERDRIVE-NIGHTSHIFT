// 从静止发车在落日海湾完成连续物理模拟，验证赛道与赛制组合可通关。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function race(mode){
 setTrack(1);selections.set(course.id,'clear');selected=0;difficulty=mode==='pursuit'?0:1;keys.clear();held.clear();cup=null;dailyRun=null;chapterRun={id:mode==='pursuit'?'bay-pursuit':'bay-time'};resetRace(false,1,mode);phase='race';let previous=0;
 while(!(pursuit?.result||checkpointRun?.result)&&elapsed<120){
   const v=-hero.x*.3-hero.dx*.3,dir=v>.4?1:v<-.4?-1:0;
   if(dir!==previous){keys.delete('left');keys.delete('right');if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}previous=dir}keys.add('nitro');simulate(1/120);
 }
 return {result:pursuit?.result||checkpointRun?.result,remaining:checkpointRun?.remaining,impacts:drive.impacts};
}
const run=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+race.toString()+')'].join('\n'));
const timed=run('checkpoint'),pursuit=run('pursuit');assert(timed.result?.won,'落日海湾续时应可从起点通关');assert(timed.remaining>=2,'标定输入应可达成剩余时间条件');assert(pursuit.result?.won,'落日海湾追击应可从起点追上对手');console.log('通过：落日海湾续时与追击连续物理通关',JSON.stringify({time:timed.result.time,remaining:timed.remaining,pursuit:pursuit.result.time}));
