// 两组松林 S 弯：从弯前实际向前行驶并按键，不注入漂移状态。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function scenario(first,last,begin,switchAt){
 setTrack(0,forestCourse);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();resetRace(false,1,'descent');phase='race';cars.length=1;
 hero.d=first.start-130;hero.v=78;hero.x=4;let previous=0,boosts=0;
 while(hero.d<last.end+60&&elapsed<20){
   const s=hero.d+4,dir=s<first.start+begin?0:s<first.end+switchAt?first.dir:s<last.end-2?last.dir:0;
   if(dir!==previous){keys.clear();if(dir){const key=dir>0?'right':'left';keys.add(key);steerTap(key)}previous=dir}
   events.length=0;simulate(1/120);boosts+=events.filter(e=>e==='boost').length;
 }
 return {distance:hero.d,best:drive.best,impacts:drive.impacts,boosts};
}
const run=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+scenario.toString()+')'].join('\n'));
for(const [first,last,begin] of [[{start:773,end:886,dir:-1},{start:911,end:1030,dir:1},-20],[{start:1103,end:1222,dir:-1},{start:1247,end:1366,dir:1},-50]]){
 const result=run(first,last,begin,-18);assert(result.distance>=last.end+60,'需实际驶过两个弯');assert.equal(result.impacts,0,'无碰撞');assert.equal(result.best,2,'达到两弯连漂');assert.equal(result.boosts,2,'每弯各结算一次');
}
console.log('通过：两组松林 S 弯连续物理行驶和按键连漂');
