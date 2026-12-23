// B3：胜负仅由终点事件决定，逐步插值，不连接浏览器与真实存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const start=html.indexOf('function createPursuit('),end=html.indexOf('// B3 PURSUIT END',start);
assert(start>=0&&end>start,'应有独立追击判定核心');
const api=vm.runInNewContext(html.slice(start,end)+'\n({createPursuit,advancePursuit})');
const race=()=>api.createPursuit(100);const step=(s,p,q,t=0)=>api.advancePursuit(s,[{id:0,from:p[0],to:p[1]},{id:1,from:q[0],to:q[1]}],t,1);
let s=race();step(s,[90,95],[80,85]);assert.equal(s.result,null,'途中领先不应提前判胜');step(s,[96,99],[98,101],1);assert.equal(s.result.reason,'lost','被反超且对手先到终点应失败');assert(Math.abs(s.result.time-(1+2/3))<1e-9,'按对手插值计算结束时间');
s=race();step(s,[99,101],[98,100.5],10);assert.equal(s.result.reason,'won','同一步玩家较早到达获胜');assert.equal(s.result.time,10.5);
s=race();step(s,[99,101],[99,101],20);assert.equal(s.result.reason,'draw','完全同刻为平局');assert.equal(s.result.time,20.5);
s=race();step(s,[90,90],[99,101],10);assert.equal(s.result.reason,'lost');assert.equal(s.result.distance,90,'失败距离按结束时刻插值而非伪装冲线');const snapshot=JSON.stringify(s.result);step(s,[99,101],[99,101],11);assert.equal(JSON.stringify(s.result),snapshot,'重复调用不改变结果');
console.log('通过：追击先后、同刻平局、被反超、失败距离和幂等');
