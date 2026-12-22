// B1 淘汰赛核心：合成位移，不连接浏览器、云端或玩家存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const start=html.indexOf('function createElimination('),end=html.indexOf('// B1 ELIMINATION END',start);
assert(start>=0&&end>start,'应提供独立的淘汰赛核心');
const api=vm.runInNewContext(html.slice(start,end)+'\n({createElimination,advanceElimination})');
function race(){return api.createElimination([0,1,2,3,4,5],100)}
function step(s,prev,next,time=0,dt=1){api.advanceElimination(s,prev.map((d,id)=>({id,from:d,to:next[id]})),time,dt)}
let s=race();
step(s,[99,99,99,99,99,99],[101,102,103,104,105,99]);
assert.equal(s.active.size,5);assert(!s.active.has(5),'第一轮末位淘汰');assert.equal(s.round,2);
step(s,[199,199,199,199,199,99],[201,202,203,204,199,99],1);
step(s,[299,299,299,299,199,99],[301,302,303,299,199,99],2);
step(s,[399,399,399,299,199,99],[401,402,399,299,199,99],3);
step(s,[499,499,399,299,199,99],[501,499,399,299,199,99],4);
assert.equal(s.active.size,1);assert(s.active.has(0));assert.equal(s.result.position,1);assert.equal(s.result.reason,'win');assert.equal(s.eliminated.length,5);
s=race();step(s,[99,99,99,99,99,99],[99,101,102,103,104,105]);assert.equal(s.result.position,6);assert.equal(s.result.reason,'eliminated');assert(!s.active.has(0));
s=race();const ties=[{id:5,from:99,to:101},{id:4,from:99,to:101},{id:3,from:99,to:101},{id:2,from:99,to:101},{id:1,from:99,to:101},{id:0,from:99,to:101}];api.advanceElimination(s,ties,0,1);assert(!s.active.has(5),'相同过线时刻按固定 ID 排序');
s=race();step(s,[99,99,99,99,99,99],[100,100,100,100,100,99]);assert.equal(s.active.size,5,'恰好跨线应登记');
s=race();step(s,[99,0,0,0,0,0],[101,0,0,0,0,0]);step(s,[199,99,99,99,99,99],[201,101,101,101,101,99],1);assert(s.crossings.get(0).has(2),'领先者提前过下一圈不能漏记');assert.equal(s.round,2);
s=race();
step(s,[99,99,99,99,99,99],[101,102,103,104,105,99]);
step(s,[199,199,199,199,199,99],[201,202,203,204,199,99],1);
step(s,[299,299,299,299,199,99],[301,302,303,299,199,99],2);
step(s,[399,399,399,299,199,99],[401,402,399,299,199,99],3);
step(s,[499,499,399,299,199,99],[499,501,399,299,199,99],4);
assert.equal(s.result.position,2,'决赛失利应为第二');assert.equal(s.result.reason,'eliminated');
s=race();step(s,[99,99,99,99,99,99],[101,101,101,101,101,101],10,1);
assert.equal(s.eliminated[0].time,10.5,'同一步以插值时刻淘汰');assert.equal(s.eliminated[0].id,5);
const done=s.eliminated.length;api.advanceElimination(s,[],11,1);assert.equal(s.eliminated.length,done,'重复调用不会重复淘汰');
console.log('通过：五轮决胜、首轮/决赛出局、同刻排序、插值及提前过线');
