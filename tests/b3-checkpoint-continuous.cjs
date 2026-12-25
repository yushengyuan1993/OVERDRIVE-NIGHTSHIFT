// 从静止发车持续模拟，不注入中途位置；分开验证正常控制与不操作。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
function race(assist){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;keys.clear();held.clear();cup=null;dailyRun=null;resetRace(false,1,'checkpoint');phase='race';let prev=0;const moments=[];let last=0;
 while(!checkpointRun.result&&elapsed<120){if(assist){const v=-hero.x*.3-hero.dx*.3,dir=v>.4?1:v<-.4?-1:0;if(dir!==prev){keys.delete('left');keys.delete('right');if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}prev=dir}}simulate(1/120);if(checkpointRun.next>last){moments.push(elapsed);last=checkpointRun.next}}
 return {result:checkpointRun.result,moments,impacts:drive.impacts,length:L};}
const run=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),'('+race+')'].join('\n'));
const controlled=run(true),idle=run(false);assert(controlled.result&&controlled.result.reason==='finished','方向控制应可在初始计时与续时内完赛');assert.equal(controlled.moments.length,3);assert.equal(controlled.result.distance,controlled.length);assert(idle.result&&idle.result.reason==='timeout','持续不操作应超时');assert(idle.result.distance<idle.length);
console.log('通过：从静止发车的连续完赛及不操作超时',JSON.stringify(controlled.moments.map(x=>+x.toFixed(2))));
