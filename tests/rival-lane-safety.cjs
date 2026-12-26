// 对手临近时避免穿越玩家路线，拥挤环线不能因此挤压其他对手。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const source=fs.readFileSync(path.join(__dirname,'../src/overdrive/game-simulation.js'),'utf8');
const start=source.indexOf('function avoidPlayerCutIn('),end=source.indexOf('\nfunction pilot(',start);
assert(start>=0&&end>start,'应提供可单独验证的对手横切判断');
const avoid=vm.runInNewContext(source.slice(start,end)+'\navoidPlayerCutIn',{abs:Math.abs});
const car={d:100,x:2},player={d:104,x:0,finish:0,eliminated:false},others=[car,player];
assert.equal(avoid(car,player,-4,others,true),2,'近距离跨越玩家时保持当前路线');
assert.equal(avoid({d:100,x:-2},player,4,others,true),-2,'两侧对称');
assert.equal(avoid(car,player,4,others,true),4,'同侧正常变线不受影响');
assert.equal(avoid(car,{...player,d:112},-4,others,true),-4,'距离达到阈值后允许超车');
assert.equal(avoid(car,{...player,finish:1},-4,others,true),-4,'已完赛玩家不干预');
assert.equal(avoid(car,{...player,eliminated:true},-4,others,true),-4,'已淘汰玩家不干预');
assert.equal(avoid({d:100,x:0},player,-4,others,true),-4,'横向重合时允许脱离');
const rival={d:103,x:4,finish:0,eliminated:false};
assert.equal(avoid(car,player,-4,[...others,rival],false),-4,'拥挤环线保持原有车群避让');
assert.equal(avoid(car,player,-4,[...others,{...rival,d:113}],false),2,'远处对手不妨碍避让');
console.log('对手横切判断通过');
