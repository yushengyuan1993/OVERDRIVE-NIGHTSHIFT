// C：章节最高星级和一次性外观奖励以单一记录持久化；仅合成数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const i=h.indexOf('function newChapterProgress('),j=h.indexOf('// C CHAPTER PROGRESS END',i);assert(i>=0&&j>i,'应提供独立章节进度契约');
const api=vm.runInNewContext(h.slice(i,j)+'\n({newChapterProgress,validChapterProgress,completeChapterStage})');
let s=api.newChapterProgress();assert(api.validChapterProgress(s));
let r=api.completeChapterStage(s,'port-podium',3,36000,'title-port');assert.equal(r.progress.stages['port-podium'].stars,3);assert.equal(r.progress.stages['port-podium'].bestTimeMs,36000);assert.equal(r.granted,true);assert.equal(s.awarded.length,0,'原对象不得被意外修改');
s=r.progress;r=api.completeChapterStage(s,'port-podium',1,40000,'title-port');assert.equal(r.progress.stages['port-podium'].stars,3,'低星重跑保留最高星');assert.equal(r.progress.stages['port-podium'].bestTimeMs,36000,'保留较快成绩');assert.equal(r.granted,false,'奖励不能重复领取');assert.equal(r.progress.awarded.filter(x=>x==='title-port').length,1);
r=api.completeChapterStage(r.progress,'port-podium',2,35000,'title-port');assert.equal(r.progress.stages['port-podium'].stars,3);assert.equal(r.progress.stages['port-podium'].bestTimeMs,35000);
assert(!api.validChapterProgress({version:99,stages:{},awarded:[]}),'未知格式不能覆盖');assert(!api.validChapterProgress({version:1,stages:{x:{stars:5}},awarded:[]}),'损坏星级不能当有效档');assert.throws(()=>api.completeChapterStage({version:99},'port-podium',1,1,'title-port'));
console.log('通过：旧档空初始化、最高星、最佳时间、奖励幂等和损坏保护');
