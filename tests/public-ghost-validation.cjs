// 仅使用合成轨迹，检查将来接收公开影子时的严格回放边界。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const start=html.indexOf('function validPublicGhost('),end=html.indexOf('// PUBLIC GHOST VALIDATION END',start);
assert(start>=0&&end>start,'需要公开影子的独立校验函数');
const validate=vm.runInNewContext('const sampleStep=3;'+html.slice(start,end)+';validPublicGhost');
const valid=[[0,0,0,0],[100,850,-100,630],[200,-850,100,-630]];
assert.equal(validate(valid,200,6),true,'匹配赛道且完整的合成轨迹可回放');
assert.equal(validate(valid,201,6),false,'终点必须精确匹配成绩');
assert.equal(validate(valid,200,9),false,'采样数必须匹配实际赛道长度');
assert.equal(validate(valid,200,7),false,'赛道长度须匹配采样步长');
assert.equal(validate([[0,0,0,0],[0,0,0,0],[200,0,0,0]],200,6),false,'时间必须严格递增');
assert.equal(validate([[1,0,0,0],[100,0,0,0],[200,0,0,0]],200,6),false,'首点必须为零');
for(const row of [[100,851,0,0],[100,0,101,0],[100,0,0,631],[100,0.5,0,0],[100,'0',0,0],[100,0,0,0,1]]){
 assert.equal(validate([valid[0],row,valid[2]],200,6),false,'拒绝范围或类型异常');
}
assert.equal(validate(valid,0,6),false);assert.equal(validate(valid,600001,6),false);
assert.equal(validate(valid,200,Infinity),false);assert.equal(validate(null,200,6),false);
const huge=Array.from({length:2049},(_,i)=>[i,0,0,0]);
assert.equal(validate(huge,2048,6144),false,'拒绝超过轨迹行数上限');
assert.deepEqual(valid,[[0,0,0,0],[100,850,-100,630],[200,-850,100,-630]],'校验不得修改原始轨迹');
console.log('通过：公开影子严格回放校验、异常轨迹拒绝和原始数据不变');
