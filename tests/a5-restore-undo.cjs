// A5 云恢复撤销：执行实际存档函数，只使用内存存储及合成数据。
const fs=require('fs'),vm=require('vm'),assert=require('assert').strict;
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 `const values=new Map();let failure=null;
 function fault(op,k){if(failure&&failure.op===op&&failure.key===k){if(!failure.persistent)failure=null;throw Error('模拟存储异常')}}
 const localStorage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>{fault('get',k);return values.has(k)?values.get(k):null},setItem:(k,v)=>{fault('set',k);values.set(k,String(v))},removeItem:k=>{fault('remove',k);values.delete(k)}};
 function parse(v){try{return v?JSON.parse(v):null}catch(e){return null}}`,
 part('const LS_SESSION=','let cloud=null'),part('function collectSave(){','// 写入前先校验'),part('function applySave(','// 本机存档摘要'),
 part('function writeBackup(', 'function esc('),
 `({localStorage,collectSave,applySave,writeBackup,getBackup,completeBackup,undoSave:typeof undoSave==='function'?undoSave:null,fail:(op,key)=>{failure={op,key}},failPersistent:(op,key)=>{failure={op,key,persistent:true}},clearFailure:()=>{failure=null}})`
].join('\n'));
assert.equal(typeof api.undoSave,'function','应提供能够安全处理恢复新增键的撤销');
const ls=api.localStorage,old='nightshift-trial-v1-port',newKey='nightshift-trial-v2-bay',other='nightshift-trial-v2-ice',session='nightshift-account-session';
ls.setItem(old,'original');ls.setItem(session,'secret');
const cloud={format:'nightshift-save-v1',data:{[old]:'cloud-old',[newKey]:'cloud-new'}};
const backup=api.writeBackup(7,cloud);assert(backup,'备份必须成功');assert.equal(api.getBackup(),null,'恢复成功前备份不能作为可撤销操作');api.applySave(cloud,()=>api.completeBackup(backup));ls.setItem(other,'played-later');
let out=api.undoSave(api.getBackup());assert.equal(ls.getItem(old),'original','恢复覆盖的旧值');assert.equal(ls.getItem(newKey),null,'删除本次恢复引入且未被修改的键');assert.equal(ls.getItem(other),'played-later','保留恢复后新增进度');assert.equal(ls.getItem(session),'secret','保留登录身份');assert.equal(out.preserved,0);
assert.equal(api.getBackup(),null,'成功撤销后该备份不可重复撤销');
assert.throws(()=>api.undoSave(backup),'已经使用的备份不能再次撤销');
const backup2=api.writeBackup(8,cloud);api.applySave(cloud,()=>api.completeBackup(backup2));ls.setItem(newKey,'played-after-restore');out=api.undoSave(backup2);assert.equal(ls.getItem(newKey),'played-after-restore','恢复后被修改的新增键必须保留');assert.equal(out.preserved,1,'报告未删除的新增进度');
const legacy={snapshot:backup.snapshot};ls.setItem(newKey,'legacy-keep');out=api.undoSave(legacy);assert.equal(ls.getItem(newKey),'legacy-keep','旧备份无引入清单时不猜测删除');assert.equal(out.legacy,true);
ls.removeItem(newKey);const backup3=api.writeBackup(9,cloud);api.applySave(cloud,()=>api.completeBackup(backup3));ls.setItem(other,'independent');api.fail('remove',newKey);assert.throws(()=>api.undoSave(backup3),'删除失败应整体回滚');assert.equal(ls.getItem(old),'cloud-old','失败回滚已经覆盖的键');assert.equal(ls.getItem(newKey),'cloud-new','失败保留新增键');assert.equal(ls.getItem(other),'independent');
api.fail('get',old);assert.equal(api.writeBackup(10,cloud),null,'备份读取不完整不能开始恢复');
const stale=api.writeBackup(11,cloud);const latest=api.writeBackup(12,cloud);assert.throws(()=>api.undoSave(stale),'备份已被新恢复取代时禁止撤销旧副本');
api.applySave(cloud,()=>api.completeBackup(latest));api.fail('set','nightshift-save-backup-v1');assert.throws(()=>api.undoSave(latest),'单次使用标记失败要回滚全部修改');assert.equal(ls.getItem(old),'cloud-old');assert.equal(ls.getItem(newKey),'cloud-new');
ls.setItem(old,'before-failed-restore');ls.removeItem(newKey);
const pending=api.writeBackup(13,cloud);api.fail('set','nightshift-save-backup-v1');
assert.throws(()=>api.applySave(cloud,()=>api.completeBackup(pending)),'确认备份失败时恢复应回滚');
assert.equal(ls.getItem(old),'before-failed-restore');assert.equal(ls.getItem(newKey),null);assert.equal(api.getBackup(),null,'失败的恢复不能留下可撤销的引入键记录');
api.failPersistent('set',old);let rollbackError;try{api.applySave(cloud)}catch(e){rollbackError=e}api.clearFailure();
assert(rollbackError?.rollbackFailed,'回滚再次失败必须显式报告，不能声称已回滚');
assert.throws(()=>api.undoSave({snapshot:backup.snapshot,introduced:{[session]:'secret'}}),'不能通过备份元数据删除登录身份');
assert.throws(()=>api.undoSave({snapshot:backup.snapshot,introduced:{[old]:'original'}}),'不能把备份已有键伪装为新增键');
console.log('通过：新增键撤销、修改保留、重复/旧备份、身份保护、存储失败回滚和不完整备份保护');
