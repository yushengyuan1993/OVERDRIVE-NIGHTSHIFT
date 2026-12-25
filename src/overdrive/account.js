// 账号与云存档模块：与游戏引擎、每日挑战模块解耦。凭证只经 RPC body 传输，不写 URL/控制台；
// 会话令牌仅存本机 localStorage；所有覆盖操作先弹窗确认并提供本地导出退路。SDK 不可用时入口隐藏，离线照常游玩。
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const PUB={
  endpoint:'https://overdrive-nightshift-63026.app.workbuddy.host',
  oauthRelayBaseUrl:'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey:'wbpk_pq3cvTrWXlXG5n1SZoB8z1_HpP6F7TzOi9qHOKGcmHRqm3ur7c3CShL'
};
const SDK_SRC='https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@0.1.4/lib/index.global.js';
const LS_SESSION='nightshift-account-session', LS_PROFILE='nightshift-account-profile';
const SAVE_PREFIX='nightshift-', SAVE_FORMAT='nightshift-save-v1';
const LS_META='nightshift-save-meta-v1', LS_BACKUP='nightshift-save-backup-v1';
// 不参与云快照的键：登录信息、游客榜单身份、待提交队列、存档元信息与恢复备份。
// 元信息/备份虽是 nightshift- 前缀，但属于设备本地状态，不得被快照收集或覆盖。
const NON_SAVE_KEYS=[LS_SESSION,LS_PROFILE,'nightshift-daily-player','nightshift-daily-queue-v1',LS_META,LS_BACKUP];
const isNoSave=k=>NON_SAVE_KEYS.indexOf(k)>=0;
let cloud=null, ready=false, session=null, profile=null,sessionCheckUnavailable=false,sessionCheckSeq=0;

function note(msg){const n=$('accountNote');if(n)n.textContent=msg||''}
function errText(e){return String((e&&e.message)||e||'')}
function readJSON(key,fb){try{const v=localStorage.getItem(key);return v?JSON.parse(v):fb}catch(e){return fb}}
function loadSession(){
  session=readJSON(LS_SESSION,null);
  profile=readJSON(LS_PROFILE,null);
  if(session&&(!session.token||typeof session.token!=='string'))session=null;
  sessionCheckUnavailable=!!session;
}
function saveSession(obj){session=obj;sessionCheckUnavailable=false;sessionCheckSeq++;try{localStorage.setItem(LS_SESSION,JSON.stringify(obj))}catch(e){}}
function saveProfile(obj){profile=obj;try{localStorage.setItem(LS_PROFILE,JSON.stringify(obj))}catch(e){}}
function clearSession(){session=null;profile=null;sessionCheckUnavailable=false;sessionCheckSeq++;try{localStorage.removeItem(LS_SESSION);localStorage.removeItem(LS_PROFILE)}catch(e){}}
// 只取存档类键，排除账号会话/每日身份与队列/元信息/备份（这些是身份与待提交状态或设备本地状态）。
// 逐键读取并记录失败键：任何读取失败都标记为不完整，禁止据此上传（避免不完整快照覆盖云端）。
function collectSave(){
  const data={},failed=[];
  let keys=[];
  try{for(let i=0;i<localStorage.length;i++)keys.push(localStorage.key(i))}
  catch(e){failed.push('*')}
  for(const k of keys){
    if(!k||!k.startsWith(SAVE_PREFIX)||isNoSave(k))continue;
    try{
      const v=localStorage.getItem(k);
      if(v!==null)data[k]=v;
    }catch(e){failed.push(k)}
  }
  return {format:SAVE_FORMAT,exported_at:new Date().toISOString(),data,failed};
}
// 写入前先校验全部键值，再逐键写入；任一键写入失败则回滚本次已写键，抛错让调用方提示失败。
// 只写快照中存在的键，不删除本机独有键；返回写入项数。绝不把部分写入报告为完整恢复。
function applySave(snap,afterWrite){
  if(!snap||snap.format!==SAVE_FORMAT||!snap.data||typeof snap.data!=='object')throw new Error('存档格式不受支持');
  const entries=[];
  for(const [k,v] of Object.entries(snap.data)){
    if(typeof k!=='string'||!k.startsWith(SAVE_PREFIX)||isNoSave(k))continue;
    if(typeof v!=='string')continue;
    entries.push([k,v]);
  }
  // 预检：读回能力（若 localStorage 完全不可用，会在首个 setItem 抛错并走回滚）。
  const undo=[];
  try{
    for(const [k,v] of entries){
      const before=localStorage.getItem(k);
      undo.push([k,before]);
      localStorage.setItem(k,v);
    }
    if(afterWrite)afterWrite();
  }catch(e){
    let failed=false;
    for(let i=undo.length-1;i>=0;i--){
      try{const [k,before]=undo[i];if(before===null)localStorage.removeItem(k);else localStorage.setItem(k,before)}catch(_){failed=true}
    }
    if(failed){const error=new Error('恢复失败且回滚未完全成功，请检查本机存档');error.rollbackFailed=true;throw error}
    throw e;
  }
  return entries.length;
}
// 本机存档摘要：读出各存档键并解析，提取生涯/车库/成绩可展示字段；无法解析的键计入 unreadable。
function localSummary(){
  const s={lv:'—',races:'—',wins:'—',credits:'—',garage:'—',records:'—',trials:'—',maps:'—',unreadable:0};
  let keys=[];
  try{for(let i=0;i<localStorage.length;i++)keys.push(localStorage.key(i))}catch(e){}
  const get=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
  const career=parse(get('nightshift-career-v1'));
  if(career&&typeof career==='object'){
    if(validInt(career.xp))s.lv='LV.'+(1+Math.floor(career.xp/500));
    if(validInt(career.races))s.races=String(career.races);
    if(validInt(career.wins))s.wins=String(career.wins);
    if(validInt(career.credits))s.credits=String(career.credits);
    if(Array.isArray(career.owned))s.garage=String(career.owned.length)+' 件外观';
  }
  const garage=parse(get('nightshift-garage-v1'));
  if(garage&&typeof garage==='object'&&Array.isArray(garage.numbers)&&garage.numbers.length)s.garage=s.garage==='—'?String(garage.numbers.length)+' 辆车':s.garage+' · '+garage.numbers.length+' 辆车';
  let rec=0,trial=0;
  const maps=parse(get('nightshift-maps-v1'));
  for(const k of keys){
    if(!k||isNoSave(k))continue;
    if(k.indexOf('nightshift-record-v1')===0){rec++;if(get(k)===null)s.unreadable++}
    else if((k.indexOf('nightshift-trial-v1')===0||k.indexOf('nightshift-trial-v2-')===0)){trial++;if(get(k)===null)s.unreadable++}
  }
  s.records=String(rec);s.trials=String(trial);
  if(maps&&Array.isArray(maps.stars))s.maps=String(maps.stars.length)+' 张收藏';
  return s;
}
function parse(v){try{return v?JSON.parse(v):null}catch(e){return null}}
function validInt(x){return Number.isSafeInteger(x)&&x>=0}
// 云端摘要：从 save_download 的 payload.data 解析（键→字符串值），结构与 localSummary 对齐。
function cloudSummary(payload){
  const s={lv:'—',races:'—',wins:'—',credits:'—',garage:'—',records:'—',trials:'—',maps:'—',unreadable:0};
  if(!payload||!payload.data||typeof payload.data!=='object')return s;
  const d=payload.data,get=k=>d[k];
  const career=parse(get('nightshift-career-v1'));
  if(career&&typeof career==='object'){
    if(validInt(career.xp))s.lv='LV.'+(1+Math.floor(career.xp/500));
    if(validInt(career.races))s.races=String(career.races);
    if(validInt(career.wins))s.wins=String(career.wins);
    if(validInt(career.credits))s.credits=String(career.credits);
    if(Array.isArray(career.owned))s.garage=String(career.owned.length)+' 件外观';
  }
  const garage=parse(get('nightshift-garage-v1'));
  if(garage&&typeof garage==='object'&&Array.isArray(garage.numbers)&&garage.numbers.length)s.garage=s.garage==='—'?String(garage.numbers.length)+' 辆车':s.garage+' · '+garage.numbers.length+' 辆车';
  let rec=0,trial=0;
  for(const k of Object.keys(d)){
    if(k.indexOf('nightshift-record-v1')===0)rec++;
    else if((k.indexOf('nightshift-trial-v1')===0||k.indexOf('nightshift-trial-v2-')===0))trial++;
  }
  s.records=String(rec);s.trials=String(trial);
  const maps=parse(get('nightshift-maps-v1'));
  if(maps&&Array.isArray(maps.stars))s.maps=String(maps.stars.length)+' 张收藏';
  return s;
}
function summaryLine(s){
  return '生涯 '+s.lv+' · '+s.races+' 场 · '+s.wins+' 胜 · '+s.credits+' CR<br>'+
    '车库 '+s.garage+' · 成绩 '+s.records+' 条 / 计时 '+s.trials+' 条 · 地图 '+s.maps;
}
function summaryText(s){
  return '生涯 '+s.lv+' · '+s.races+' 场 · '+s.wins+' 胜 · '+s.credits+' CR；车库 '+s.garage+
    '；成绩 '+s.records+' 条 / 计时 '+s.trials+' 条；地图 '+s.maps;
}
function summariesDiffer(a,b){
  return ['lv','races','wins','credits','garage','records','trials','maps'].some(k=>a[k]!==b[k]);
}
// 完整存档逐键比对：摘要只展示部分字段（如成绩“条数”而非具体值），不能据此判定两端进度一致。
// 只比 data 中的存档键/字符串值，排除敏感键与元信息；本机快照读取失败或云端格式异常时返回 null（无法可靠判断，禁止判一致）。
// 返回 {same,diff}：diff 为存在差异的键名数组（含一端缺失的键），空数组表示完整存档一致。
function fullSaveDiff(localSnap,cloudPayload){
  if(!localSnap||(localSnap.failed&&localSnap.failed.length))return null;
  const cd=cloudPayload&&cloudPayload.data;
  if(!cd||typeof cd!=='object')return null;
  const pick=obj=>{
    const out={};
    for(const k of Object.keys(obj||{})){
      if(!k||!k.startsWith(SAVE_PREFIX)||isNoSave(k))continue;
      const v=obj[k];
      if(typeof v==='string')out[k]=v;
    }
    return out;
  };
  const L=pick(localSnap.data),C=pick(cd);
  const keys=new Set([...Object.keys(L),...Object.keys(C)]);
  const diff=[];
  for(const k of keys){
    const a=Object.prototype.hasOwnProperty.call(L,k)?L[k]:null;
    const b=Object.prototype.hasOwnProperty.call(C,k)?C[k]:null;
    if(a!==b)diff.push(k);
  }
  return {same:diff.length===0,diff};
}
// 最近本机保存时间：meta 中记录的所有存档键时刻取最大值。
function lastLocalSave(){
  const m=parse(getMeta());
  let max='';
  if(m&&m.keys&&typeof m.keys==='object')for(const k of Object.keys(m.keys))if(typeof m.keys[k]==='string'&&m.keys[k]>max)max=m.keys[k];
  return max;
}
function getMeta(){try{return localStorage.getItem(LS_META)}catch(e){return null}}
async function sha256hex(str){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
function downloadSave(snap){
  const text=JSON.stringify(snap,null,2);
  const blob=new Blob([text],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download='nightshift-save-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function confirmOverride(text,okLabel){
  return new Promise(resolve=>{
    const dlg=$('acConfirm');$('acConfirmText').textContent=text;
    const ok=$('acConfirmOk'),cancel=$('acConfirmCancel');
    ok.textContent=okLabel||'确认覆盖';
    const done=v=>{ok.onclick=null;cancel.onclick=null;try{dlg.close()}catch(e){}resolve(v)};
    ok.onclick=()=>done(true);cancel.onclick=()=>done(false);
    dlg.showModal();
  });
}
// 先记录恢复前存档和本次引入的键；备份读回不一致或读取不完整时禁止恢复。
function writeBackup(cloudVer,cloudSnap){
  const snap=collectSave();
  if(snap.failed.length||!cloudSnap||cloudSnap.format!==SAVE_FORMAT||!cloudSnap.data||typeof cloudSnap.data!=='object'||Array.isArray(cloudSnap.data))return null;
  const introduced={};
  for(const [k,v] of Object.entries(cloudSnap.data)){
    if(k.startsWith(SAVE_PREFIX)&&!isNoSave(k)&&typeof v==='string'&&!Object.prototype.hasOwnProperty.call(snap.data,k))introduced[k]=v;
  }
  try{
    const raw=JSON.stringify({at:new Date().toISOString(),cloud_version:cloudVer||0,snapshot:snap,introduced,pending:true});
    localStorage.setItem(LS_BACKUP,raw);
    return localStorage.getItem(LS_BACKUP)===raw?parse(raw):null;
  }catch(e){return null}
}
// 恢复全部写入后才开放撤销；提交失败由 applySave 回滚本次恢复。
function completeBackup(back){
  const current=localStorage.getItem(LS_BACKUP);
  if(current!==JSON.stringify(back)||!back.pending)throw new Error('备份已变化，请重新恢复');
  const ready={...back,pending:false};
  localStorage.setItem(LS_BACKUP,JSON.stringify(ready));
  back.pending=false;
}
// 只删除恢复时引入且当前值仍与恢复值相同的键；保留不同值和其他新增键。
function undoSave(back){
  const snap=back?.snapshot,added=back?.introduced,legacy=added===undefined;
  const stored=parse(localStorage.getItem(LS_BACKUP));
  if(back?.pending)throw new Error('恢复尚未完成');
  if(back?.undone||back?.at&&stored?.undone&&stored.at===back.at)throw new Error('该备份已撤销');
  if(back?.at&&JSON.stringify(stored)!==JSON.stringify(back))throw new Error('备份已变化，请重新打开撤销');
  if(!snap||snap.format!==SAVE_FORMAT||!snap.data||typeof snap.data!=='object'||Array.isArray(snap.data)||
     !legacy&&(!added||typeof added!=='object'||Array.isArray(added)))throw new Error('备份格式不受支持');
  const entries=[];
  for(const [k,v] of Object.entries(snap.data)){
    if(k.startsWith(SAVE_PREFIX)&&!isNoSave(k)&&typeof v==='string')entries.push([k,v]);
  }
  const removals=[];let preserved=0;
  if(!legacy)for(const [k,v] of Object.entries(added)){
    if(!k.startsWith(SAVE_PREFIX)||isNoSave(k)||typeof v!=='string'||Object.prototype.hasOwnProperty.call(snap.data,k))throw new Error('备份引入键无效');
    const current=localStorage.getItem(k);
    if(current===v)removals.push(k);else if(current!==null)preserved++;
  }
  const rollback=[];let removed=0;
  try{
    for(const [k,v] of entries){rollback.push([k,localStorage.getItem(k)]);localStorage.setItem(k,v)}
    for(const k of removals){
      const current=localStorage.getItem(k);
      if(current===added[k]){rollback.push([k,current]);localStorage.removeItem(k);removed++}
      else if(current!==null)preserved++;
    }
    // 标记已使用，与存档更新一起回滚，防止反复撤销误删后续进度。
    rollback.push([LS_BACKUP,localStorage.getItem(LS_BACKUP)]);
    localStorage.setItem(LS_BACKUP,JSON.stringify({...back,undone:true}));
  }catch(e){
    let failed=false;
    for(let i=rollback.length-1;i>=0;i--)try{
      const [k,v]=rollback[i];if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
    }catch(_){failed=true}
    if(failed)throw new Error('撤销失败且回滚未完全成功，请检查本机存档');
    throw e;
  }
  back.undone=true;
  return {written:entries.length,removed,preserved,legacy};
}
function getBackup(){
  const b=parse(getKey(LS_BACKUP));
  if(b&&!b.pending&&!b.undone&&b.snapshot&&b.snapshot.format===SAVE_FORMAT&&b.snapshot.data)return b;
  return null;
}
function getKey(k){try{return localStorage.getItem(k)}catch(e){return null}}
function esc(s){return String(s==null?'':s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
// 渲染同步状态区。参数 cur 来自 save_download；offline 时给出离线提示且禁用覆盖按钮。
function renderSync(cur,offline){
  const pair=$('acSyncPair'),verdict=$('acSyncVerdict'),choice=$('acSyncChoice');
  const ls=localSummary();
  $('acLocalSummary').innerHTML=summaryLine(ls);
  $('acLocalTime').textContent='最近保存：'+(lastLocalSave()||'—');
  if(offline){
    pair.dataset.diff='0';verdict.dataset.offline='1';verdict.dataset.diff='0';
    verdict.textContent='当前离线，可继续游玩；联网后可检查并同步云存档。';
    $('acCloudSummary').textContent='—';$('acCloudTime').textContent='版本 — · 保存时间 —';
    choice.hidden=true;
    return;
  }
  verdict.dataset.offline='0';
  if(!cur||cur.status==='EMPTY'){
    pair.dataset.diff='0';verdict.dataset.diff='0';
    $('acCloudSummary').textContent='—';$('acCloudTime').textContent='版本 — · 保存时间 —';
    verdict.textContent='云端暂无存档。可用本机进度进行首次上传。';
    choice.hidden=false;
    return;
  }
  const cs=cloudSummary(cur.payload);
  $('acCloudSummary').innerHTML=summaryLine(cs);
  const at=cur.updated_at?new Date(cur.updated_at).toLocaleString():'—';
  $('acCloudTime').textContent='版本 '+(cur.version||0)+' · 保存时间 '+at;
  // 一致性以完整存档逐键比对为准，摘要仅用于展示；摘要相同但完整数据不同时也判为“不同”。
  const cmp=fullSaveDiff(collectSave(),cur.payload);
  const diff=cmp===null?true:!cmp.same;
  pair.dataset.diff=diff?'1':'0';verdict.dataset.diff=diff?'1':'0';
  verdict.dataset.unknown=cmp===null?'1':'0';
  if(cmp===null){
    verdict.textContent='本机存档读取不完整或云端数据异常，无法可靠判断两端是否一致（未做自动合并）。可导出备份后重试。';
  }else if(diff){
    verdict.textContent='本机与云端进度不同（完整存档逐键比对，'+cmp.diff.length+' 项数据不同；摘要仅作展示，未做自动合并）。请确认使用哪一方，覆盖前将展示双方摘要与后果。';
  }else{
    verdict.textContent='本机与云端完整存档一致（逐键比对，含未展示的成绩值/难度/杯赛等）。如需强制重新上传，可在下方操作。';
  }
  choice.hidden=false;
}
function render(){
  const logged=!!session;
  $('accountLoggedOut').hidden=logged;
  $('accountLoggedIn').hidden=!logged;
  $('accountMeta').textContent=logged
    ? (sessionCheckUnavailable?'已保存登录 · 待验证':'已登录')+' · 编号 '+(profile&&profile.account_no||'—')+' · '+((profile&&profile.username)||'—')
    : '未登录 · 离线游玩不受影响';
  $('accountLabel').textContent=logged?(sessionCheckUnavailable?'待验证':'已登录'):'账号';
  if(profile){$('acMyNo').textContent=profile.account_no||'—';$('acMyName').textContent=profile.username||'—';$('acNewName').value=profile.username||''}
}
async function rpc(name,params){
  const {data,error}=await cloud.database.rpc(name,params||{});
  if(error)throw error;
  return data;
}
function showCredentialOnce(title,obj){
  // 明文凭证仅在本次会话展示一次，不写入任何持久化存储、URL 或控制台。
  const lines=[title,'请立即复制保存，关闭后不再显示：',''];
  if(obj.account_no!=null)lines.push('账号编号：'+obj.account_no);
  if(obj.access_code)lines.push('登录密码（6 位）：'+obj.access_code);
  if(obj.recovery_code)lines.push('恢复码：'+obj.recovery_code);
  note(lines.join('\n'));
  // 凭证较长，短屏下提示区在滚动容器内：滚入视口确保可完整阅读，且不因切换标签丢失。
  const n=$('accountNote');
  if(n&&n.scrollIntoView)try{n.scrollIntoView({block:'nearest'})}catch(e){}
}
function handleAuthError(e){
  if(/UNAUTHORIZED|INVALID_TOKEN|TOKEN_EXPIRED|42501/.test(errText(e))){
    clearSession();render();note('登录已失效，请重新登录。');return true;
  }
  return false;
}

function bind(){
  // 账号操作分层：登录/创建/恢复码三标签，默认登录；仅切换面板，不触碰凭证提示 #accountNote。
  const acPanes={Login:'acPaneLogin',Create:'acPaneCreate',Recover:'acPaneRecover'};
  const acTab=which=>{
    for(const k of Object.keys(acPanes)){
      $('acTab'+k).setAttribute('aria-selected',String(k===which));
      $(acPanes[k]).hidden=(k!==which);
    }
  };
  $('acTabLogin').onclick=()=>acTab('Login');
  $('acTabCreate').onclick=()=>acTab('Create');
  $('acTabRecover').onclick=()=>acTab('Recover');
  $('accountClose').onclick=()=>$('account').close();
  $('acCreate').onclick=async()=>{
    const u=($('acNewUser').value||'').trim();
    if(!/^[A-Za-z0-9]{1,16}$/.test(u)){note('用户名须为 1–16 位字母或数字。');return}
    note('正在创建账号…');
    try{
      const r=await rpc('account_create',{p_username:u});
      showCredentialOnce('账号已创建',r);
      $('acNewUser').value='';
    }catch(e){note('创建失败：'+errText(e))}
  };
  // 登录方式切换：编号用数字键盘、用户名用文本；纯数字用户名必须由方式选择区分。
  $('acLoginType').onchange=()=>{
    const byNo=$('acLoginType').value==='ACCOUNT_NO';
    $('acIdentityLabel').firstChild.textContent=byNo?'用户编号 ':'用户名 ';
    $('acIdentity').inputMode=byNo?'numeric':'text';
    $('acIdentity').placeholder=byNo?'如 10000':'用户名区分大小写';
    $('acIdentity').value='';
  };
  $('acLogin').onclick=async()=>{
    const type=$('acLoginType').value, ident=($('acIdentity').value||'').trim(), code=($('acCode').value||'').trim();
    if(!ident||!code){note('请输入登录标识和密码 / 访问码。');return}
    if(type==='ACCOUNT_NO'&&!/^[0-9]+$/.test(ident)){note('用户编号只能输入数字；纯数字用户名请切换为“用户名”方式。');return}
    note('正在登录…');
    try{
      const r=await rpc('account_login_identity',{p_login_type:type,p_identifier:ident,p_access_code:code});
      if(r.status!=='OK'){
        note(r.status==='LOGIN_BLOCKED'?'尝试次数过多，请稍后再试。'
          :r.status==='AMBIGUOUS_USERNAME'?'该用户名对应多个账号，请改用“用户编号”登录。'
          :r.status==='INVALID_IDENTIFIER'?'登录标识格式不正确。'
          :'密码 / 访问码或登录标识不正确。');
        return;
      }
      saveSession({token:r.token,expires_at:r.expires_at});
      saveProfile({account_no:r.account_no,username:r.username});
      $('acCode').value='';render();note('登录成功。');
      refreshSync();
    }catch(e){note('登录失败：'+errText(e))}
  };
  $('acRecover').onclick=async()=>{
    // 恢复码重置使用独立字段，按用户编号定位；服务端 RPC 参数保持不变。
    const no=parseInt(($('acRecoverNo').value||'').trim(),10),rec=($('acRecoverCode').value||'').trim();
    if(!Number.isInteger(no)||!rec){note('请输入用户编号和恢复码。');return}
    if(!await confirmOverride('用恢复码重置后，旧密码 / 访问码与所有旧会话将立即失效。确认继续？'))return;
    note('正在重置…');
    try{
      const r=await rpc('recovery_reset',{p_account_no:no,p_recovery_code:rec});
      showCredentialOnce('已重置，旧密码 / 访问码与会话已失效',r);
      $('acRecoverCode').value='';clearSession();render();
    }catch(e){note('重置失败：'+errText(e))}
  };
  $('acSetName').onclick=async()=>{
    const u=($('acNewName').value||'').trim();
    if(!/^[A-Za-z0-9]{1,16}$/.test(u)){note('用户名须为 1–16 位字母或数字。');return}
    try{
      const ok=await rpc('account_set_username',{p_token:session.token,p_new_username:u});
      if(!ok){note('保存失败：登录已失效或用户名不合法。');return}
      saveProfile(Object.assign({},profile,{username:u}));render();note('用户名已保存。');
    }catch(e){if(!handleAuthError(e))note('保存失败：'+errText(e))}
  };
  // 拉取云端并刷新状态区；被各操作复用，避免重复代码。
  // 离线判定以 RPC 是否可用为准（navigator.onLine 在部分 WebView/offline 模拟下不可靠），
  // 不预先用 navigator.onLine 禁用按钮——RPC 失败时自然给出离线提示。
  async function refreshSync(){
    if(!session)return;
    try{
      const cur=await rpc('save_download',{p_token:session.token});
      renderSync(cur,false);
      return cur;
    }catch(e){
      verdictOffline(e);
    }
  }
  function verdictOffline(e){
    renderSync(null,true);
    if(!handleAuthError(e))note('同步状态检查失败：'+errText(e));
  }
  $('acRefreshSync').onclick=async()=>{note('正在检查同步状态…');await refreshSync()};
  $('acUpload').onclick=async()=>{
    note('正在检查云端存档…');
    try{
      let cur=await rpc('save_download',{p_token:session.token});
      const snap=collectSave();
      if(snap.failed.length){note('本机部分存档读取失败，已中止上传（避免不完整快照覆盖云端）：'+snap.failed.join('、'));return}
      const ls=localSummary();
      if(cur.status==='OK'){
        const cs=cloudSummary(cur.payload);
        const cmp=fullSaveDiff(snap,cur.payload);
        const same=cmp!==null&&cmp.same;
        const relation=cmp===null
          ? '两端无法可靠判断是否一致（本机读取不完整或云端数据异常）。'
          : (same?'两端完整存档一致（逐键比对）。':'两端进度不同（完整存档 '+cmp.diff.length+' 项数据不同）。');
        const text='【上传本机进度 · 覆盖云端】\n'+
          '云端：第 '+cur.version+' 版 · '+new Date(cur.updated_at).toLocaleString()+'\n'+
          '云端摘要：'+summaryText(cs)+'\n'+
          '本机摘要：'+summaryText(ls)+'\n'+
          relation+
          '\n后果：云端当前进度将被本机覆盖（旧版保留为历史版本，可恢复）；本机不受影响。'+
          '\n确认上传？';
        if(!await confirmOverride(text,'确认上传覆盖'))return;
      }
      const hash=await sha256hex(JSON.stringify(snap));
      note('正在上传…');
      const r=await rpc('save_upload',{p_token:session.token,p_expected_version:cur.status==='OK'?cur.version:0,p_payload_hash:hash,p_payload:snap});
      if(r.status==='STALE_EXPORT'){
        // 其他设备已更新：重新拉取最新信息，展示最新摘要并让玩家重新选择，不自动覆盖。
        const latest=await rpc('save_download',{p_token:session.token});
        renderSync(latest,false);
        const cs=cloudSummary(latest.payload);
        const text='云端存档已被其他设备更新到第 '+latest.version+' 版。\n'+
          '最新云端摘要：'+summaryText(cs)+'\n'+
          '本机摘要：'+summaryText(ls)+'\n'+
          '未执行覆盖。请重新检查两端进度后再次选择“上传”或“恢复”。';
        await confirmOverride(text,'我知道了');
        note('云端已更新至第 '+latest.version+' 版，未覆盖；请核对后重试。');
        return;
      }
      note('上传成功 · 云端第 '+r.version+' 版。');
      await refreshSync();
    }catch(e){if(!handleAuthError(e))note('上传失败：'+errText(e))}
  };
  $('acRestore').onclick=async()=>{
    note('正在读取云端存档…');
    try{
      const r=await rpc('save_download',{p_token:session.token});
      if(r.status==='EMPTY'){note('云端暂无存档可恢复。');return}
      const ls=localSummary(),cs=cloudSummary(r.payload);
      const text='【使用云端进度 · 覆盖本机】\n'+
        '云端：第 '+r.version+' 版 · '+new Date(r.updated_at).toLocaleString()+'\n'+
        '云端摘要：'+summaryText(cs)+'\n'+
        '本机摘要：'+summaryText(ls)+'\n'+
        '后果：本机现有进度将被云端覆盖；恢复前会先把本机完整备份到浏览器本地存储（'+LS_BACKUP+'），'+
        '确认备份成功才执行覆盖，之后可“撤销上次恢复”。\n确认恢复？';
      if(!await confirmOverride(text,'确认恢复'))return;
      // 先备份并读回校验；失败一律不覆盖。
      const back=writeBackup(r.version,r.payload);
      if(!back){note('备份失败（本地存储不可用或空间不足），本机未改动，未执行恢复。');return}
      let n;
      try{n=applySave(r.payload,()=>completeBackup(back))}
      catch(e){note(e.rollbackFailed?'恢复失败且回滚未完全成功，请检查本机存档：'+errText(e):'恢复失败且已回滚，本机未改动：'+errText(e));return}
      note('已恢复云端存档（'+n+' 项）。需刷新页面后游戏内数据才会生效；可点“撤销上次恢复”回滚。');
      $('acUndoFoot').hidden=false;
      await refreshSync();
    }catch(e){if(!handleAuthError(e))note('恢复失败：'+errText(e))}
  };
  $('acUndo').onclick=async()=>{
    const back=getBackup();
    if(!back){note('没有可用的本机恢复备份。');return}
    const text='【撤销上次恢复】\n'+
      '将用备份（'+new Date(back.at).toLocaleString()+' · 云端第 '+(back.cloud_version||0)+' 版时的本机进度）覆盖当前本机进度。\n'+
      '备份范围：本机存档快照（生涯/车库/成绩/地图/锦标赛等），不含登录信息、游客榜单身份与待提交队列。\n'+
      '后果：备份中已有的键将被覆盖；恢复引入且当前值未变化的键将被删除，之后新增或当前值已变化的键会保留；云端不受影响。\n确认撤销？';
    if(!await confirmOverride(text,'确认撤销'))return;
    try{
      const result=undoSave(back);
      const detail=result.legacy?'旧备份没有新增键清单，备份外的键已保留。':result.preserved?'已保留 '+result.preserved+' 项恢复后修改的新增进度。':'';
      note('已撤销恢复（覆盖 '+result.written+' 项，移除 '+result.removed+' 项）。'+detail+'需刷新页面生效。');
      $('acUndoFoot').hidden=true;
      await refreshSync();
    }catch(e){note('撤销失败，请检查本机存档：'+errText(e))}
  };
  $('acRefresh').onclick=()=>{try{location.reload()}catch(e){note('请手动刷新页面。')}};
  $('acExport').onclick=()=>{
    const snap=collectSave();
    if(snap.failed.length){note('导出失败：部分存档读取失败（'+snap.failed.join('、')+'）。');return}
    try{downloadSave(snap);note('已导出本机备份 JSON（不含登录信息、游客身份与待提交队列）。')}catch(e){note('导出失败：'+errText(e))}
  };
  $('acLogout').onclick=async()=>{
    try{if(session&&session.token)await rpc('session_revoke',{p_token:session.token})}catch(e){}
    clearSession();render();note('已退出登录。本机存档保持不变。');
  };
  // 首次打开面板时自动检查；联网恢复后提示（不自动覆盖）。
  $('accountButton').onclick=()=>{render();acTab('Login');$('account').showModal();if(session)refreshSync()};
  window.addEventListener('online',()=>{
    if(session){if(sessionCheckUnavailable)checkSession();else note('网络已恢复，可打开账号面板检查并同步云存档。')}
  });
}
async function checkSession(){
  if(!session){render();return}
  const token=session.token,seq=++sessionCheckSeq;
  try{
    const uid=await rpc('resolve_session',{p_token:token});
    if(seq!==sessionCheckSeq||session?.token!==token)return;
    if(uid===null){clearSession();note('登录已过期，请重新登录。')}
    else if(typeof uid==='string'&&uid){const wasPending=sessionCheckUnavailable;sessionCheckUnavailable=false;if(wasPending)note('登录状态已验证。')}
    else throw new Error('SESSION_CHECK_UNAVAILABLE');
  }catch(e){
    if(seq!==sessionCheckSeq||session?.token!==token)return;
    sessionCheckUnavailable=true;note('暂时无法验证登录状态，请联网后重试。');
  }
  render();
}
function waitForSdk(done){
  const started=Date.now();
  let finished=false,timer=null;
  const onReady=()=>{
    if(finished||!window.WorkBuddyCloud||!window.WorkBuddyCloud.createWorkBuddyCloud)return false;
    finished=true;if(timer!==null)clearTimeout(timer);done();return true;
  };
  // 每日模块负责插入 SDK；即使轮询超时，也要接收该脚本最终成功加载的事件。
  const sdkScript=typeof document.querySelector==='function'?document.querySelector('script[src="'+SDK_SRC+'"]'):null;
  if(sdkScript)sdkScript.addEventListener('load',onReady,{once:true});
  const tick=()=>{
    if(onReady())return;
    if(Date.now()-started>10000){console.info('cloud sdk unavailable; account features disabled');return}
    timer=setTimeout(tick,150);
  };
  tick();
}
function init(){
  if(ready)return;
  try{
    cloud=window.WorkBuddyCloud.createWorkBuddyCloud({endpoint:PUB.endpoint,oauthRelayBaseUrl:PUB.oauthRelayBaseUrl,publishableKey:PUB.publishableKey});
    ready=true;loadSession();bind();checkSession();
    $('accountButton').hidden=false;
  }catch(e){console.warn('account cloud init failed',e)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>waitForSdk(init));
else waitForSdk(init);
})();
