// 章节对现有赛制的使用：海湾扩展只允许对应任务，指定 S 弯必须由真实物理事件触发。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');function part(a,b){const i=h.indexOf(a),j=h.indexOf(b,i+1);assert(i>=0&&j>i,a);return h.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),part('function steerTap(','function release('),`({bay(id,mode){setTrack(1);cup=null;dailyRun=null;chapterRun=id?{id}:null;try{resetRace(false,1,mode);return {ok:true,laps:LAPS,cars:cars.length}}catch(e){return {ok:false}}},link(){
 setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;cup=null;dailyRun=null;chapterRun={id:'port-link'};keys.clear();held.clear();resetRace(false,1,'race');phase='race';cars.length=1;let last=0;
 while(hero.d<735&&elapsed<20){const s=hero.d+4,dir=s<172?0:s<466?1:s<700?-1:0;if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}simulate(1/120)}return {link:chapterRun.linkDone,best:drive.best,impacts:drive.impacts};
}})`].join('\n'));
assert.equal(api.bay(null,'checkpoint').ok,false,'海湾续时不对自由赛开放');assert.equal(api.bay('bay-time','checkpoint').ok,true);assert.equal(api.bay(null,'pursuit').ok,false,'海湾追击不对自由赛开放');assert.equal(api.bay('bay-pursuit','pursuit').ok,true);assert.equal(api.bay('bay-clean','race').laps,1);
const r=api.link();assert(r.link,'指定夜港 S 弯完成连漂应记录本局事件');assert.equal(r.best,2);assert.equal(r.impacts,0);console.log('通过：任务地图/赛制隔离、单圈和真实 S 弯事件');
