// 云存档函数使用隔离存储；混合版本地图册恢复与撤销不得损坏旧数据。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const h=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=h.indexOf(a),j=h.indexOf(b,i+1);assert(i>=0&&j>i,a);return h.slice(i,j)}
const api=vm.runInNewContext([
 `const values=new Map();const localStorage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};function parse(v){try{return v?JSON.parse(v):null}catch(e){return null}}`,
 part('const LS_SESSION=','let cloud=null'),part('function collectSave(){','// 写入前先校验'),part('function applySave(','// 本机存档摘要'),part('function writeBackup(', 'function esc('),
 `({localStorage,collectSave,applySave,writeBackup,completeBackup,undoSave,getBackup})`].join('\n'));
const ls=api.localStorage,key='nightshift-maps-v1',career='nightshift-career-v1';
const mixed=JSON.stringify({stars:['R1-0000001','R2-H-0000002','R2-M-0000003'],recent:['R2-T-0000004','R1-0000005']});
const old=JSON.stringify({stars:['R1-0000001'],recent:['R1-0000005']});ls.setItem(key,mixed);ls.setItem(career,'{"xp":100}');
const snap=api.collectSave();assert.equal(snap.data[key],mixed,'混合地图册应完整进入快照');assert.equal(snap.data[career],'{"xp":100}');
const cloud={format:'nightshift-save-v1',data:{[key]:old,[career]:'{"xp":50}'}};const backup=api.writeBackup(1,cloud);api.applySave(cloud,()=>api.completeBackup(backup));assert.equal(ls.getItem(key),old,'旧云档可恢复');api.undoSave(api.getBackup());assert.equal(ls.getItem(key),mixed,'撤销须逐字节恢复混合地图册');assert.equal(ls.getItem(career),'{"xp":100}');
console.log('通过：R1/R2 混合地图册云快照、旧档恢复与撤销');
