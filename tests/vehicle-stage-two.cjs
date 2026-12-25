// 用实际组装源码验证旧车号与新车阵容；只使用隔离数据。
'use strict';
const assert=require('assert').strict,vm=require('vm');
const html=require('../tools/assemble-overdrive.cjs').assembleOverdrive();
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const engine=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const fleet=','// 车身顶点'),part('const courseCatalog=','// ENGINE'),
 part('const decalNumbers=','const decals='),
 `({fleet,colors,setups,drivers,decalNumbers,modelNumber,gridModel,resetRace,setTrack,select:i=>{selected=i},state:()=>({cars,hero,trial}),clear:()=>{dailyRun=null;cup=null;keys.clear();held.clear()},bench(i){
 setTrack(0);selections.set(course.id,'clear');selected=i;cup=null;dailyRun=null;keys.clear();held.clear();resetRace(false,1,'race');phase='race';cars=[hero];pads=[];
 let first=0;for(let n=0;n<1200;n++){hero.x=0;hero.dx=0;simulate(1/120);if(n===119)first=hero.v}return {first,last:hero.v};
 }})`].join('\n'));
assert.equal(engine.fleet.length,8,'应有六款旧车和两款新车');
assert.equal(engine.fleet.slice(0,6).map(x=>x.code).join(','),'A01,S02,D03,N04,X05,Z06');
assert.equal(engine.decalNumbers.join(','),'01,02,03,04,05,06,77,99,07,08','旧车号索引不可改变');
assert(html.includes('float(textureSize(decals,0).y)/96.'),'车号纹理采样行数必须随纹理高度变化');
assert.equal(engine.modelNumber(6),8);assert.equal(engine.modelNumber(7),9);
assert.equal(engine.colors.length,8);assert.equal(engine.setups.length,8);assert.equal(engine.drivers.length,6);
assert.equal(engine.setups.slice(0,6).map(s=>s.ratings.join('/')).join(','),'85/85/85/85,99/88/74/79,82/85/90/99,92/80/78/76,83/90/99/88,95/96/77/82','旧车四项评分不得改变');
const sounds=vm.runInNewContext(part('const engines=[','\n  function gain(')+'\nengines');
assert.equal(sounds.length,8,'每款车型须有完整引擎配置');
for(const selected of [0,5,6,7]){
 engine.select(selected);engine.setTrack(0);engine.clear();engine.resetRace(false,1,'race');
 assert.equal(engine.state().cars.length,6,'新增车型不能增加参赛车手');
 assert.equal(engine.state().hero.setup,engine.setups[selected]);
 engine.resetRace(true,1,'race');assert.equal(engine.state().hero.setup,engine.setups[0],'计时固定旧基准');
}
const light=engine.bench(6),cruiser=engine.bench(7);
assert(light.first>cruiser.first&&light.last<cruiser.last,'两款新车应体现加速与极速差异');
console.log('隔离直道性能对比 m/s（固定车位、无加速带）：',JSON.stringify({light,cruiser}));
function restore(saved,ownedIds){
 return vm.runInNewContext([part('const fleet=','// 车身顶点'),`
 let selected=0,custom=fleet.map(()=>[0,0]),numbers=fleet.map((_,i)=>modelNumber(i));
 const catalog=[{id:'no77',number:6},{id:'no99',number:7}],owned=id=>${JSON.stringify(ownedIds)}.includes(id);
 const validIndex=(i,list)=>Number.isInteger(i)&&i>=0&&i<list.length;
 const finishes=Array(8).fill(0),flames=Array(7).fill(0),garageKey='fixture',readBest=()=>(${JSON.stringify(saved)});
`,part('const availableNumber=', '\n',),part('const garageView=', 'function resetOrbit('),
 `({selected,numbers,custom})`].join('\n'));
}
const legacy=restore({selected:5,numbers:[6,7,2,3,4,5],custom:[[1,2],[0,0],[0,0],[0,0],[0,0],[0,0]]},['no77','no99']);
assert.equal(legacy.selected,5);assert.equal(legacy.numbers.join(','),'6,7,2,3,4,5,8,9');assert.equal(legacy.custom[0].join(','),'1,2');
const restricted=restore({selected:0,numbers:[6,7]},[]);assert.equal(restricted.numbers.join(','),'0,1,2,3,4,5,8,9');
const newSave=restore({selected:6,numbers:[0,1,2,3,4,5,8,9],custom:[[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[2,3],[1,4]]},[]);
assert.equal(newSave.selected,6);assert.equal(newSave.numbers[6],8);assert.equal(newSave.custom[6].join(','),'2,3');
const validCup=vm.runInNewContext([part('const fleet=','// 车身顶点'),`
 const levels=Array(3),courses=Array(6),drivers=Array(6),finishes=Array(8),flames=Array(7);
 const validIndex=(i,list)=>Number.isInteger(i)&&i>=0&&i<list.length;
`,part('function validCup(', 'function newSeason('),'validCup'].join('\n'));
for(const car of [0,5,6,7])assert(validCup({size:3,start:5,rounds:[{order:[0,1,2,3,4,5],time:100,car,paint:0,flame:0}]},3),'旧车和新车均应能保留杯赛记录');
console.log('通过：旧车型与车号索引、新车型资源、六车阵容及旧计时基准');
