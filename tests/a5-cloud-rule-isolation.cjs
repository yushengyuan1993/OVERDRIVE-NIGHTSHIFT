// A5：执行游戏内真实云存档函数，内存 localStorage 与合成数据，不连接任何云端。
const fs=require('fs'),vm=require('vm'),assert=require('assert').strict;
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext([
 `const values=new Map();const localStorage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};`,
 part("const LS_SESSION=",'let cloud=null'),part('function collectSave(){','// 写入前先校验'),part('function applySave(','// 本机存档摘要'),
 part('function localSummary(){','// 云端摘要：'),part('function cloudSummary(payload){','function summaryLine('),part('function fullSaveDiff(localSnap,cloudPayload){','// 最近本机保存时间'),
 '({localStorage,collectSave,applySave,localSummary,cloudSummary,fullSaveDiff})'
].join('\n'));
const data={
 'nightshift-trial-v1-port':'{"time":3}',
 'nightshift-trial-v2-port':'{"time":2}',
 'nightshift-trial-v2-random-R1-0000001-weather-rain':'{"time":4}',
 'nightshift-record-v1':'{"pb":90}',
 'nightshift-account-session':'secret',
 'nightshift-account-profile':'secret',
 'nightshift-daily-player':'secret',
 'nightshift-daily-queue-v1':'pending',
 'nightshift-save-meta-v1':'metadata',
 'nightshift-save-backup-v1':'backup'
};
for(const [k,v] of Object.entries(data))api.localStorage.setItem(k,v);
const snap=api.collectSave();
assert.equal(Object.keys(snap.data).length,4,'新旧记录都收集，身份、队列及备份排除');
assert.equal(snap.data['nightshift-trial-v1-port'],data['nightshift-trial-v1-port']);
assert.equal(snap.data['nightshift-trial-v2-port'],data['nightshift-trial-v2-port']);
assert.equal(api.localSummary().trials,'3','本机摘要统计 v1 和 v2');
assert.equal(api.cloudSummary(snap).trials,'3','云端摘要统计 v1 和 v2');
assert(api.fullSaveDiff(snap,snap).same,'相同新旧键快照完整比较一致');
const changed={data:{...snap.data,'nightshift-trial-v2-port':'different'}};
assert(api.fullSaveDiff(snap,changed).diff.includes('nightshift-trial-v2-port'),'完整快照比较识别 v2 差异');
api.localStorage.setItem('nightshift-trial-v1-port','changed');api.localStorage.setItem('nightshift-trial-v2-port','changed');
api.applySave(snap);
assert.equal(api.localStorage.getItem('nightshift-trial-v1-port'),data['nightshift-trial-v1-port']);
assert.equal(api.localStorage.getItem('nightshift-trial-v2-port'),data['nightshift-trial-v2-port']);
assert.equal(api.localStorage.getItem('nightshift-account-session'),'secret','恢复不能覆盖身份');
const inserted='nightshift-trial-v2-bay';
api.applySave({format:snap.format,data:{...snap.data,[inserted]:'new-after-backup'}});
api.applySave(snap);
assert.equal(api.localStorage.getItem(inserted),'new-after-backup','记录现有逐键撤销不删除新增键的行为');
assert(!api.fullSaveDiff(api.collectSave(),snap).same,'新增键仍存在时不得误判已完整撤销');
console.log('通过：新旧规则云快照收集、摘要、已有键恢复和差异比较；另确认现有撤销不删除新增键');
