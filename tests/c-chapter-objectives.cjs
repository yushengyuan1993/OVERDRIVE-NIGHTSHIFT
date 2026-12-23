// 各章节目标只根据本局事件判断，低星不能凭旧统计推断。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');const i=h.indexOf('const chapterStages='),j=h.indexOf('// C CHAPTER RULES END',i);assert(i>=0&&j>i,'应提供六关目标规则');
const api=vm.runInNewContext(h.slice(i,j)+'\n({chapterStages,chapterStars,chapterUnlocked})');assert.equal(api.chapterStages.length,6);
const m={finished:true,rank:1,link:false,best:0,perfect:0,impacts:0,remaining:0,won:false};
assert.equal(api.chapterStars('port-podium',{...m,rank:3}),1);assert.equal(api.chapterStars('port-podium',{...m,rank:4}),0);assert.equal(api.chapterStars('port-podium',{...m,best:2}),3);
assert.equal(api.chapterStars('port-link',{...m,best:9}),0,'累计连击不能代替指定 S 弯事件');assert.equal(api.chapterStars('port-link',{...m,link:true,perfect:1}),3);
assert.equal(api.chapterStars('port-elimination',{...m,won:false,best:5}),0);assert.equal(api.chapterStars('port-elimination',{...m,won:true,best:2}),3);
assert.equal(api.chapterStars('bay-time',{...m,finished:false,remaining:9}),0);assert.equal(api.chapterStars('bay-time',{...m,best:1,remaining:2}),3);
assert.equal(api.chapterStars('bay-clean',{...m,impacts:1,best:4}),0);assert.equal(api.chapterStars('bay-clean',{...m,best:1,rank:2}),3);
assert.equal(api.chapterStars('bay-pursuit',{...m,won:false,best:2}),0);assert.equal(api.chapterStars('bay-pursuit',{...m,won:true,best:1}),3);
const blank={stages:{}};assert(api.chapterUnlocked(blank,'port-podium'));assert(!api.chapterUnlocked(blank,'port-link'));assert(api.chapterUnlocked(blank,'bay-time'));assert(api.chapterUnlocked({stages:{'port-podium':{stars:1}}},'port-link'));assert(!api.chapterUnlocked(blank,'invalid'));
console.log('通过：六关目标、指定 S 弯、三星层级和章节内顺序');
