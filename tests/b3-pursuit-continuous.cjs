// 从倒计时后的静止发车连续跑到终点，不布置中途过线位置。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function race(assisted){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();cup=null;dailyRun=null;resetRace(false,1,'pursuit');phase='race';let previous=0;
 while(!pursuit.result&&elapsed<120){
   if(assisted){const v=-hero.x*.3-hero.dx*.3,dir=v>.4?1:v<-.4?-1:0;if(dir!==previous){keys.delete('left');keys.delete('right');if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}previous=dir}keys.add('nitro')}
   simulate(1/120);
 }
 return {result:pursuit.result,impacts:drive.impacts,gap:cars[1].d-hero.d,length:L};
}
const run=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+race.toString()+')'].join('\n'));
const win=run(true),lost=run(false);assert(win.result&&win.result.reason==='won','使用持续氮气与方向控制应可从起点追上并取胜');assert(lost.result&&lost.result.reason==='lost','不操作时应可正常结束且失败');assert.equal(win.result.distance,win.length);assert(lost.result.distance<lost.length);assert(win.result.time<120&&lost.result.time<120);
console.log('通过：从静止发车连续驾驶的追击胜利及失败');
