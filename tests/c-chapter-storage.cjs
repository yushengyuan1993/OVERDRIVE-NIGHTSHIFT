// 使用真实存档/备份函数和内存 localStorage；不连接真实账号或云端。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=h.indexOf(a),j=h.indexOf(b,i+1);assert(i>=0&&j>i,a);return h.slice(i,j)}
const api=vm.runInNewContext([
 `const values=new Map();let fail=false;const localStorage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>{if(fail)throw Error('quota');values.set(k,String(v))},removeItem:k=>values.delete(k)};function parse(v){try{return v?JSON.parse(v):null}catch(e){return null}}`,
 part('function newChapterProgress(', '// C CHAPTER PROGRESS END'),part('const chapterProgressKey=', '// C CHAPTER STORAGE END'),
 part('const LS_SESSION=','let cloud=null'),part('function collectSave(){','// 写入前先校验'),part('function applySave(','// 本机存档摘要'),part('function writeBackup(', 'function esc('),
 `({localStorage,loadChapterProgress,commitChapterProgress,collectSave,applySave,writeBackup,completeBackup,undoSave,getBackup,fail:v=>{fail=v}})`].join('\n'));
const ls=api.localStorage,key='nightshift-chapters-v1',old='nightshift-career-v1';ls.setItem(old,'{"xp":100,"owned":["sun"]}');
assert.equal(api.loadChapterProgress().status,'empty');assert.equal(ls.getItem(key),null,'旧档读取不能写入新键');
let r=api.commitChapterProgress('port-podium',3,36000,'title-port');assert(r.saved&&r.granted);const original=ls.getItem(key);assert(api.collectSave().data[key]===original,'章节进度进入云快照');assert.equal(ls.getItem(old),'{"xp":100,"owned":["sun"]}','不改变原生涯档');
api.fail(true);r=api.commitChapterProgress('port-podium',3,30000,'title-port');assert.equal(r.saved,false);api.fail(false);assert.equal(ls.getItem(key),original,'写入失败保留原始记录');
const cloud={format:'nightshift-save-v1',data:{[key]:JSON.stringify({version:1,stages:{'port-podium':{stars:1,bestTimeMs:50000}},awarded:['title-port']})}};const back=api.writeBackup(1,cloud);api.applySave(cloud,()=>api.completeBackup(back));assert.equal(api.loadChapterProgress().progress.stages['port-podium'].stars,1,'恢复后从存储读取新值');api.undoSave(api.getBackup());assert.equal(ls.getItem(key),original,'撤销恢复原值');assert.equal(api.loadChapterProgress().progress.stages['port-podium'].stars,3,'撤销后读取旧值');
ls.setItem(key,'{broken');r=api.commitChapterProgress('port-podium',1,40000,'title-port');assert.equal(r.saved,false);assert.equal(ls.getItem(key),'{broken','损坏数据不得被静默覆盖');
ls.setItem(key,JSON.stringify({version:99,stages:{},awarded:[]}));r=api.commitChapterProgress('port-podium',1,40000,'title-port');assert.equal(r.saved,false);assert.equal(JSON.parse(ls.getItem(key)).version,99,'未知版本不得被覆盖');
console.log('通过：旧档保留、写入失败、损坏保护、云快照、恢复及撤销');
