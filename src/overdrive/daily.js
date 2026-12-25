// 每日挑战云端模块：与游戏引擎解耦；SDK 不可达、初始化失败或云端故障均降级，
// 离线游戏与本地结算不受影响。待提交成绩持久化，网络恢复或手动触发均可重试。
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const PUB={
  endpoint:'https://overdrive-nightshift-63026.app.workbuddy.host',
  oauthRelayBaseUrl:'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey:'wbpk_pq3cvTrWXlXG5n1SZoB8z1_HpP6F7TzOi9qHOKGcmHRqm3ur7c3CShL'
};
// 固定到已验证的稳定版本；原 @dev 标签指向可变构建，不利于复现。
const SDK_SRC='https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@0.1.4/lib/index.global.js';
const SUPPORTED_VERSION=1;
const LS_PLAYER='nightshift-daily-player',LS_QUEUE='nightshift-daily-queue-v1';
const QUEUE_CAP=10,QUEUE_TTL=7*86400000;
const pad2=n=>String(n).padStart(2,'0');
// 与游戏内 fmt 统一为 mm:ss.mmm，避免榜单与结算显示口径不一致。
const fmt=ms=>{if(!Number.isFinite(ms))return'—';const t=Math.round(Math.max(0,ms));return pad2(Math.floor(t/60000))+':'+pad2(Math.floor(t/1000)%60)+'.'+String(t%1000).padStart(3,'0')};
// ---- 每日挑战分享：链接只携带公开挑战标识(id/version/map_code 展示用)，绝不携带身份/凭证/成绩凭证 ----
const SHARE_PARAM='share';
// 读取原始 share 参数：区分「没有分享参数」与「有参数但格式非法」，供接收方自动打开与无效提示使用。
function rawShareParam(){try{return new URLSearchParams(location.search).get(SHARE_PARAM)}catch(e){return null}}
// 从当前 URL 读取平台 sharecode（原样保留）与分享标识；格式 id.version，均为正整数。
function sharedChallengeFromUrl(){
  let q;
  try{q=new URLSearchParams(location.search)}catch(e){return null}
  const raw=q.get(SHARE_PARAM);
  if(!raw||!/^\d+\.\d+$/.test(raw))return null;
  const [id,version]=raw.split('.').map(Number);
  if(!Number.isSafeInteger(id)||!Number.isSafeInteger(version)||id<=0||version<=0)return null;
  return {id,version,sharecode:q.get('sharecode')};
}
// 生成分享链接：使用当前应用 HTTPS 地址，保留 sharecode，仅追加公开挑战标识。
function shareUrlFor(ch){
  try{
    const current=new URL(location.href),u=new URL(current.origin+current.pathname);
    // 仅保留平台公开分享码；所有回调、身份与未知参数均不传播。
    const sharecode=current.searchParams.get('sharecode');
    if(sharecode!==null)u.searchParams.set('sharecode',sharecode);
    u.searchParams.set(SHARE_PARAM,ch.id+'.'+ch.version);
    if(ch.sharecode==null&&sharecode!==null)ch.sharecode=sharecode;
    return u.toString();
  }catch(e){return null}
}
function shareTextFor(ch,url,bestMs){
  const name=ch.climate&&({clear:'晴朗',rain:'小雨',storm:'暴雨',snow:'小雪',fog:'浓雾'})[ch.climate]||'';
  const head='超限环线 · 每日挑战 #'+ch.id;
  const body=['赛题 '+(ch.map_code||ch.mapCode||'—')+(name?' · '+name:'')+' · 单圈计时 · 取今日最快圈'];
  if(Number.isFinite(bestMs)&&bestMs>0)body.push('我的最好圈 '+fmt(bestMs)+'（仅展示，不代表排名）');
  body.push('打开挑战：'+url);
  return [head,...body].join('\n');
}
// 目标引用只是公开读取标识；成绩和规则始终以服务端返回为准。
function rawTargetParam(){try{return new URLSearchParams(location.search).get('target')}catch(e){return null}}
function friendTargetFromUrl(){
 try{const q=new URLSearchParams(location.search),a=q.getAll('target');return a.length===1&&/^[0-9a-f]{32}$/.test(a[0])?a[0]:null}catch(e){return null}
}
function friendTargetUrl(ch,ref){
 if(!/^[0-9a-f]{32}$/.test(ref))return null;
 const base=shareUrlFor(ch);if(!base)return null;
 const u=new URL(base);u.searchParams.set('target',ref);return u.toString();
}
function rawPublicGhostParam(){try{return new URLSearchParams(location.search).get('ghost')}catch(e){return null}}
function publicGhostFromUrl(){
 try{const a=new URLSearchParams(location.search).getAll('ghost');return a.length===1&&/^[0-9a-f]{32}$/.test(a[0])?a[0]:null}catch(e){return null}
}
function publicGhostUrl(ref){
 if(!/^[0-9a-f]{32}$/.test(ref))return null;
 try{const old=new URL(location.href),u=new URL(old.origin+old.pathname),sharecode=old.searchParams.get('sharecode');if(sharecode!==null)u.searchParams.set('sharecode',sharecode);u.searchParams.set('ghost',ref);return u.toString()}catch(e){return null}
}
function validPublicGhostMetadata(data,ref,current){
 return !!data&&data.valid===true&&data.ref===ref&&!!current&&data.challenge_id===current.id&&data.version===current.version&&
  data.map_code===(current.map_code||current.mapCode)&&data.climate===current.climate&&Number.isSafeInteger(data.time_ms)&&data.time_ms>0&&data.time_ms<=600000&&
  typeof data.expires_at==='string'&&Number.isFinite(Date.parse(data.expires_at))&&Array.isArray(data.samples);
}
function friendTargetSummary(target,best){
 let text='榜单目标 '+fmt(target.time_ms);
 if(Number.isFinite(best)&&best>0)text+=best<target.time_ms?' · 你的已提交最佳已超越目标':best===target.time_ms?' · 你的已提交最佳与目标持平':' · 你的已提交最佳尚未超越目标';
 if(Number.isFinite(Date.parse(target.expires_at))){
  try{text+=' · 有效期至 '+new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(target.expires_at))+'（北京时间）'}
  catch(e){text+=' · 有效期至 '+target.expires_at}
 }
 return text;
}
function validFriendTarget(data,ref,current){
 return !!data&&data.valid===true&&data.ref===ref&&Number.isSafeInteger(data.time_ms)&&data.time_ms>0&&
   typeof data.expires_at==='string'&&Number.isFinite(Date.parse(data.expires_at))&&
   data.challenge_id===current.id&&data.version===current.version&&data.map_code===(current.map_code||current.mapCode)&&data.climate===current.climate;
}
async function loadFriendTarget(ref){
 const current=today,{data,error}=await cloud.database.rpc('get_friend_target',{p_target_ref:ref});
 if(error)throw error;if(!current||!validFriendTarget(data,ref,current))throw new Error('TARGET_UNAVAILABLE');return data;
}
async function createFriendTarget(bestId){
 const current=today;if(!current||!Number.isSafeInteger(bestId)||bestId<=0)throw new Error('TARGET_UNAVAILABLE');
 const {data,error}=await cloud.database.rpc('create_friend_target',{p_best_id:bestId,p_challenge_id:current.id});
 if(error)throw error;if(!data||!/^[0-9a-f]{32}$/.test(data.ref)||!validFriendTarget(data,data.ref,current))throw new Error('TARGET_UNAVAILABLE');return data;
}
let cachedKey=null,keyVolatile=false;
function playerKey(){
  if(cachedKey)return cachedKey;
  let id=null;
  try{id=localStorage.getItem(LS_PLAYER)}catch(e){}
  if(!id||!/^[A-Za-z0-9_-]{16,64}$/.test(id)){
    const b=new Uint8Array(16);(window.crypto||crypto).getRandomValues(b);
    id=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
    try{localStorage.setItem(LS_PLAYER,id)}catch(e){keyVolatile=true}
  }
  cachedKey=id;
  return id;
}
function alias(key){const a=['夜隼','弧光','烈风','铁壁','流星','霜刃','赤瞳','零号'];let h=0;for(let i=0;i<key.length;i++)h=(h*33^key.charCodeAt(i))>>>0;return a[h%a.length]+'·'+key.slice(-2).toUpperCase()}
function uuid(){const c=window.crypto||crypto;if(c.randomUUID)return c.randomUUID();const b=new Uint8Array(16);c.getRandomValues(b);b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)}
let cloud=null,ready=false,today=null,inited=false,visit=0,cloudSettled=false,shareAutoShown=false,activePublicGhost=null;
const submitting=new Set();
const invalidEntry='本次成绩无法计入，请返回挑战榜重新参赛。';
function note(msg){$('dailyNote').textContent=msg||''}
function errText(e){return String((e&&e.message)||e||'')}
function fatalSubmitError(t){return/CHALLENGE_NOT_FOUND|PAST_GRACE|BEFORE_WINDOW|MAP_MISMATCH|SAMPLES_INVALID|SAMPLES_NONMONOTONIC|SAMPLES_TIME_MISMATCH|TIME_OUT_OF_RANGE|INVALID_PLAYER_KEY|RULE_VERSION_MISMATCH|OUTSIDE_WINDOW|SUBMISSION_ID_CONFLICT|TOKEN_EXPIRED|INVALID_TOKEN|TOKEN_CONSUMED/.test(t)}
function resultMessage(data){
  if(!data)return'成绩已提交。';
  if(data.status==='rejected')return'成绩异常，未计入排行榜。';
  let msg=data.rank?'提交成功 · 当前第 '+data.rank+' 名':'成绩已提交。';
  if(data.ghost_state_unknown)msg+=' · 无法确认影子状态，请重新登录查看';
  else if(data.ghost)msg+=' · 影子已公开，可在挑战榜管理';
  else if(Object.prototype.hasOwnProperty.call(data,'ghost'))msg+=' · 影子未公开或已失效';
  return msg;
}
// ---- 待提交队列：完赛即持久化完整记录（固定 submission_id），失败可恢复 ----
function readQueue(){
  try{const a=JSON.parse(localStorage.getItem(LS_QUEUE)||'[]');return Array.isArray(a)?a.filter(r=>r&&r.submission_id&&r.challenge_id):[]}
  catch(e){return[]}
}
function writeQueue(q){
  try{localStorage.setItem(LS_QUEUE,JSON.stringify(q));return true}
  catch(e){keyVolatile=true;note('本机存储不可用，待提交成绩可能无法保留。');return false}
}
function updateRetryButton(){
  const b=$('dailyRetry');if(!b)return;
  const n=readQueue().length;b.hidden=n===0;b.textContent='重试提交（'+n+'）';
}
function queueAdd(rec){
  let q=readQueue().filter(r=>r.submission_id!==rec.submission_id);
  q.push(rec);
  let dropped=false;
  if(q.length>QUEUE_CAP){q.shift();dropped=true}
  const saved=writeQueue(q);updateRetryButton();
  return {saved,dropped};
}
function queueRemove(sid){writeQueue(readQueue().filter(r=>r.submission_id!==sid));updateRetryButton()}
function pruneQueue(){writeQueue(readQueue().filter(r=>Date.now()-(r.created_at||0)<QUEUE_TTL));updateRetryButton()}
async function callSubmit(rec,token){
  return cloud.database.rpc('submit_result',{
    p_submission_id:rec.submission_id,p_token:token,p_challenge_id:rec.challenge_id,
    p_player_key:rec.player_key,p_time_ms:rec.time_ms,p_map_code:rec.map_code,p_samples:rec.samples
  });
}
// 会话只从现有账号模块的本机记录读取，不复制到待提交队列或分享链接。
function publicGhostConsent(checked){
  if(checked!==true)return null;
  try{
    const session=JSON.parse(localStorage.getItem('nightshift-account-session')||'null');
    const profile=JSON.parse(localStorage.getItem('nightshift-account-profile')||'null');
    return session&&typeof session.token==='string'&&session.token&&Number.isSafeInteger(profile?.account_no)?
      {publish_ghost:true,consent_account_no:profile.account_no}:null;
  }catch(e){return null}
}
function publicGhostSession(rec){
  if(rec.publish_ghost!==true||!Number.isSafeInteger(rec.consent_account_no))return null;
  try{
    const session=JSON.parse(localStorage.getItem('nightshift-account-session')||'null');
    const profile=JSON.parse(localStorage.getItem('nightshift-account-profile')||'null');
    return session&&typeof session.token==='string'&&session.token&&profile?.account_no===rec.consent_account_no?session.token:null;
  }catch(e){return null}
}
async function submitRecord(rec){
  // 资格规则：凭证是"先领再跑"的准入凭据，过期/无效/已消费都不允许用新凭证补交旧圈。
  // 因此这里只用原 submission_id + 原 token 提交：RPC 对同一 submission_id 幂等，
  // 已处理但响应丢失的请求会拿到首次结果；凭证类业务错误一律不可恢复，交给上层出队并提示重赛。
  // 网络层错误（无业务错误码）才保留队列重试。
  const session=publicGhostSession(rec);
  if(session){
    const {data,error}=await cloud.database.rpc('submit_result_with_ghost',{
      p_submission_id:rec.submission_id,p_token:rec.token,p_challenge_id:rec.challenge_id,
      p_player_key:rec.player_key,p_time_ms:rec.time_ms,p_map_code:rec.map_code,p_samples:rec.samples,
      p_publish_ghost:true,p_session_token:session,p_consent_account_no:rec.consent_account_no
    });
    if(!error)return data;
    if(!/\b(?:AUTH_REQUIRED|CONSENT_ACCOUNT_MISMATCH)\b/.test(errText(error)))throw error;
  }
  const {data,error}=await callSubmit(rec,rec.token);
  if(error)throw error;
  // 首次响应可能丢失：旧接口成功不能证明之前的影子未创建。
  return rec.publish_ghost===true?Object.assign({},data,{ghost_state_unknown:true}):data;
}
async function flushQueue(){
  if(!ready)return;
  const q=readQueue().filter(r=>!submitting.has(r.submission_id));
  if(!q.length){updateRetryButton();return}
  for(const r of q)submitting.add(r.submission_id);
  note('正在重试提交 '+q.length+' 条成绩…');
  let done=0,invalid=0;
  for(const rec of q){
    try{
      const data=await submitRecord(rec);
      queueRemove(rec.submission_id);done++;
      window.OD._afterChallenge(resultMessage(data),rec.submission_id);
    }catch(e){
      if(fatalSubmitError(errText(e))){
        queueRemove(rec.submission_id);invalid++;
        window.OD._afterChallenge(invalidEntry,rec.submission_id);
      }
      console.warn('retry submit failed',e);
    }finally{submitting.delete(rec.submission_id)}
  }
  pruneQueue();
  if($('daily').open&&today)await refresh();
  const left=readQueue().length;
  note([done&&'已补交 '+done+' 条',invalid&&invalid+' 条已失效，请重新参赛',left&&left+' 条待重试'].filter(Boolean).join(' · '));
}
async function onFinish(result,entry){
  const rec={
    ...entry,time_ms:result.timeMs,map_code:result.mapCode,samples:result.samples,created_at:Date.now()
  };
  const {saved,dropped}=queueAdd(rec);
  const report=msg=>window.OD._afterChallenge(msg,rec.submission_id);
  submitting.add(rec.submission_id);
  report('正在提交成绩…');
  try{
    const data=await submitRecord(rec);
    queueRemove(rec.submission_id);
    report(resultMessage(data));
    if($('daily').open&&today)refresh();
  }catch(e){
    console.warn('submit failed',e);
    const t=errText(e);
    if(fatalSubmitError(t)){
      // 资格/规则类业务错误不可重试：用新凭证补交旧圈会绕过准入规则，直接出队。
      queueRemove(rec.submission_id);
      report(invalidEntry);
    }else{
      // 网络层错误：仅当确实写入 localStorage 才能承诺"已保存"。
      report(saved
        ? '成绩已在本机保存，联网后自动重试或点“重试提交”。'
        : '成绩提交失败，且本机存储不可用，未能保存；请勿关闭页面。');
    }
    if(dropped&&$('dailyNote'))note('待提交队列已满，较早的一条已被移除。');
  }finally{submitting.delete(rec.submission_id)}
}
function bind(){
  $('dailyButton').onclick=openDaily;
  $('dailyClose').onclick=()=>$('daily').close();
  $('dailyRetry').onclick=()=>flushQueue();
  window.addEventListener('online',()=>{if(ready&&readQueue().length)flushQueue()});
}
// 关闭按钮不依赖云：云初始化失败时分享面板仍要能关闭、返回首页继续离线游玩。
$('dailyClose').onclick=()=>$('daily').close();
// 云初始化结算后，若链接带 share 参数则自动展示每日面板，让接收方无需手动点左上角入口。
// 只触发一次；面板已开或不在首页时不打扰。forceCloudFail 用于云加载失败/超时时给出明确的"无法确认"。
function autoOpenShared(cloudFail){
  if(shareAutoShown)return;
  if(rawShareParam()===null&&rawTargetParam()===null&&rawPublicGhostParam()===null)return;
  shareAutoShown=true;
  if($('daily').open||$('home').hidden)return;
  openDaily({auto:true,cloudFail:!!cloudFail});
}
function settleCloud(cloudFail){
  if(cloudSettled)return;
  cloudSettled=true;
  autoOpenShared(cloudFail);
}
function init(){
  if(inited)return;
  if(!window.WorkBuddyCloud||!window.WorkBuddyCloud.createWorkBuddyCloud){settleCloud(true);return}
  inited=true;
  try{
    cloud=window.WorkBuddyCloud.createWorkBuddyCloud({endpoint:PUB.endpoint,oauthRelayBaseUrl:PUB.oauthRelayBaseUrl,publishableKey:PUB.publishableKey});
    ready=true;
    $('dailyButton').hidden=false;
    bind();pruneQueue();
  }catch(e){console.warn('cloud init failed',e)}
  settleCloud(false);
}
async function loadToday(){
  // 优先由服务端按 now() 返回当前挑战；RPC 不可用则回退到日期查询，
  // 窗口仍由 claim_entry / submit_result 的服务端 now() 权威校验。
  try{
    const {data,error}=await cloud.database.rpc('current_challenge');
    if(!error&&data&&data.id)return data;
  }catch(e){}
  const d=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const {data,error}=await cloud.database.from('challenges')
    .select('id,version,map_code,climate,difficulty,challenge_date,start_at,end_at')
    .eq('challenge_date',d).order('id',{ascending:false}).limit(1);
  if(error)throw error;
  if(!data||!data.length)throw new Error('NO_CHALLENGE');
  return data[0];
}
async function loadBoard(today){
  const {data,error}=await cloud.database.from('daily_best').select('id,player_key,time_ms,updated_at').eq('challenge_id',today.id).order('time_ms',{ascending:true}).order('updated_at',{ascending:true}).limit(10);
  if(error)throw error;
  const me=await cloud.database.rpc('my_rank',{p_challenge_id:today.id,p_player_key:playerKey()});
  return {list:data||[],mine:me.data};
}
// 好友通过分享链接进入时，记录 URL 中的挑战标识与本次会话取得的个人最好圈。
let incomingShare=null,myBestMs=null,activeFriendTarget=null,preparedFriendTarget=null,friendRequest=0;
function setShareState(kind,msg){
  const el=$('dailyShareState');el.className=kind||'';
  el.textContent=msg||'';
}
// 核对分享的挑战是否仍是当前可参与赛题：仅用服务端权威 current_challenge 数据比对 id/version，
// 不据 URL 显示文本放行，也不把过期挑战悄悄替换成当天赛题。
function checkIncomingShare(current){
  if(!incomingShare||!current)return;
  const same=current.id===incomingShare.id&&current.version===incomingShare.version;
  if(same){
    setShareState('isShare','好友分享的每日挑战 #'+incomingShare.id+' 仍可参与，点「开始挑战」进入。');
  }else{
    setShareState('isError','好友分享的每日挑战 #'+incomingShare.id+' 已过期或与当前赛题不一致；当前可参与的是 #'+current.id+'，未自动替换。');
  }
}
function renderBoard(board){
  const key=playerKey(),list=$('dailyList');list.replaceChildren();
  const mine=board.mine;
  myBestMs=mine&&Number.isFinite(mine.best_ms)?mine.best_ms:null;
  if(activeFriendTarget)$('dailyTargetState').textContent=friendTargetSummary(activeFriendTarget,myBestMs);
  if(!board.list.length){const p=document.createElement('div');p.className='dailyNote';p.textContent='今天还没有成绩，抢占榜首。';list.append(p)}
  board.list.forEach((r,i)=>{
    const row=document.createElement('div');row.className='row'+(r.player_key===key?' me':'');
    const rk=document.createElement('span');rk.textContent='#'+(i+1);
    const nm=document.createElement('span');nm.textContent=alias(r.player_key)+(r.player_key===key?'（你）':'');
    const tm=document.createElement('span');tm.className='t';tm.textContent=fmt(r.time_ms);
    row.append(rk,nm,tm);
    if(Number.isSafeInteger(r.id)&&r.id>0){
      const button=document.createElement('button');button.type='button';button.textContent='目标';button.setAttribute('aria-label','分享第 '+(i+1)+' 名榜单目标');
      button.onclick=async()=>{
        const session=visit,current=today,request=++friendRequest;preparedFriendTarget=null;$('dailyTargetShare').hidden=true;$('dailyShareText').hidden=true;$('dailyShareText').value='';button.disabled=true;$('dailyTargetState').textContent='正在生成榜单目标…';
        try{
          const target=await createFriendTarget(r.id);if(session!==visit||request!==friendRequest||current!==today||!$('daily').open)return;
          const url=friendTargetUrl(current,target.ref);if(!url)throw new Error('TARGET_UNAVAILABLE');
          preparedFriendTarget={url,text:'超限环线 · 榜单目标 '+fmt(target.time_ms)+'\n打开挑战：'+url};
          $('dailyTargetState').textContent='榜单目标 '+fmt(target.time_ms)+' 已准备好，点击分享。';$('dailyTargetShare').hidden=false;
        }catch(e){if(session===visit&&request===friendRequest&&$('daily').open){preparedFriendTarget=null;$('dailyTargetShare').hidden=true;$('dailyTargetState').textContent='目标暂不可用，请稍后重试或分享赛题。'}}
        finally{button.disabled=false}
      };row.append(button);
    }
    list.append(row);
  });
  if(board.mine&&board.mine.rank!=null){
    const m=$('dailyMine');m.hidden=false;
    m.textContent='我的排名 #'+board.mine.rank+' / '+board.mine.total+' · 最佳 '+fmt(board.mine.best_ms);
  }else{$('dailyMine').hidden=true}
}
async function refresh(){
  const current=today;
  try{
    const board=await loadBoard(current);
    if(current===today)renderBoard(board);
  }catch(e){
    if(current===today)$('dailyList').textContent='排行榜暂时不可用，稍后再试。';
    console.warn(e);
  }
}
async function openDaily(opts){
  const auto=!!(opts&&opts.auto),cloudFail=!!(opts&&opts.cloudFail);
  // 自动打开允许云尚未就绪，以便明确告知"暂时无法确认"；手动入口仍要求 ready。
  if(!auto&&(!ready||$('home').hidden||$('daily').open))return;
  if(auto&&($('home').hidden||$('daily').open))return;
  const session=++visit;
  today=null;myBestMs=null;incomingShare=sharedChallengeFromUrl();activeFriendTarget=null;preparedFriendTarget=null;activePublicGhost=null;
  const requestedTarget=rawTargetParam()!==null,targetRef=friendTargetFromUrl(),requestedGhost=rawPublicGhostParam()!==null,ghostRef=publicGhostFromUrl();
  $('dailyGhostConsent').checked=false;$('dailyGhostConsentWrap').hidden=!publicGhostConsent(true);$('dailyGhostManage').hidden=!publicGhostConsent(true);$('dailyGhostList').replaceChildren();$('dailyGhostMore').hidden=true;$('dailyGhostState').textContent='';
  $('weekendCupButton').hidden=!ready;$('weekendCupButton').setAttribute('aria-expanded','false');$('weekendCupPanel').hidden=true;
  $('dailyTargetShare').hidden=true;$('dailyTargetState').textContent='';
  // 链接带 share 参数但格式非法：不把它当成有效分享，也不拿当天赛题冒充原赛题。
  const badParam=auto&&rawShareParam()!==null&&!incomingShare;
  $('daily').showModal();
  $('dailyStart').hidden=true;$('dailyStart').disabled=false;$('dailyShare').hidden=true;$('dailyMine').hidden=true;$('dailyList').replaceChildren();
  $('dailyPreview').hidden=true;
  $('dailyShareText').hidden=true;$('dailyShareText').value='';
  setShareState('','');
  updateRetryButton();$('dailyMeta').textContent='正在获取今日赛道…';note('');
  if(badParam)setShareState('isError','分享链接参数无效，无法识别好友分享的赛题；未自动打开任何挑战，也没有用今日赛题冒充原赛题。');
  else if(incomingShare)setShareState('isShare','正在核对好友分享的每日挑战 #'+incomingShare.id+'…');
  // 云初始化已失败/超时：不再等待云端，直接给出无法确认状态。
  if(cloudFail||!cloud){
    if(!badParam&&incomingShare)setShareState('isError','暂时无法确认好友分享的每日挑战 #'+incomingShare.id+'：云服务未加载完成，可稍后重试或离线游玩。');
    else if(!badParam&&rawShareParam()!==null)setShareState('isError','暂时无法确认分享赛题：云服务未加载完成，可稍后重试或离线游玩。');
    $('dailyMeta').textContent='云服务暂不可用，今日挑战未加载';
    $('dailyStart').hidden=true;$('dailyShare').hidden=true;
    note('当前离线，不影响正常游玩；联网后重新打开链接可继续核对。');
    return;
  }
  try{
    const data=await loadToday();
    if(session!==visit||!$('daily').open)return;
    if(data.version!==SUPPORTED_VERSION)throw new Error('RULE_VERSION_MISMATCH');
    window.OD.previewChallenge(data.map_code||data.mapCode,data.climate);
    today=data;
    if(keyVolatile)$('dailyMeta').textContent+='（本机存储不可用，刷新后身份可能变更）';
    $('dailyStart').hidden=requestedTarget||requestedGhost;
    $('dailyShare').hidden=false;
    if(requestedGhost){
      if(!ghostRef||requestedTarget||rawShareParam()!==null){$('dailyGhostState').textContent='影子链接无效，无法进入该挑战。'}
      else try{
        const {data:ghost,error}=await cloud.database.rpc('get_public_ghost',{p_ref:ghostRef});
        if(error)throw error;if(session!==visit||!$('daily').open||today!==data)return;
        if(!validPublicGhostMetadata(ghost,ghostRef,data)||!window.OD.canPlayPublicGhost(data.map_code||data.mapCode,ghost))throw new Error('GHOST_UNAVAILABLE');
        activePublicGhost=ghost;$('dailyGhostState').textContent='公开影子 '+fmt(ghost.time_ms)+' · 个人差距仍以本机最佳为准';$('dailyStart').hidden=false;
      }catch(e){if(session!==visit||!$('daily').open)return;$('dailyGhostState').textContent='影子已失效或暂不可用，未切换其他赛题。'}
    }else if(requestedTarget){
      if(!targetRef||badParam){$('dailyTargetState').textContent='榜单目标链接无效，无法进入该目标。'}
      else try{
        const target=await loadFriendTarget(targetRef);
        if(session!==visit||!$('daily').open||today!==data)return;
        if(incomingShare&&(incomingShare.id!==data.id||incomingShare.version!==data.version))throw new Error('TARGET_UNAVAILABLE');
        activeFriendTarget=target;$('dailyTargetState').textContent=friendTargetSummary(target,null);$('dailyStart').hidden=false;
      }catch(e){if(session!==visit||!$('daily').open)return;$('dailyTargetState').textContent='榜单目标已过期或暂不可用，未切换为其他赛题。'}
    }else checkIncomingShare(data);
    $('dailyList').textContent='正在读取排行榜…';
    refresh();
  }catch(e){
    if(session!==visit||!$('daily').open)return;
    $('dailyMeta').textContent='今日挑战暂不可用';
    $('dailyStart').hidden=true;
    $('dailyShare').hidden=true;
    if(incomingShare)setShareState('isError','无法确认好友分享的每日挑战 #'+incomingShare.id+' 是否仍有效：当前赛题读取失败。');
    note(e&&e.message==='NO_CHALLENGE'?'今天的挑战尚未发布。':e&&e.message==='RULE_VERSION_MISMATCH'?'客户端版本过旧，请更新后再挑战。':'网络连接失败，请稍后重试。');
    console.warn(e);
  }
}
let weekendCupRequest=0;
$('weekendCupButton').onclick=async()=>{
  const panel=$('weekendCupPanel'),request=++weekendCupRequest,session=visit;
  panel.hidden=!panel.hidden;$('weekendCupButton').setAttribute('aria-expanded',String(!panel.hidden));
  if(panel.hidden)return;
  $('weekendCupTitle').textContent='周末三站杯';$('weekendCupStatus').textContent='正在读取赛事…';
  $('weekendCupStages').replaceChildren();$('weekendCupBoard').replaceChildren();$('weekendCupMine').textContent='';
  try{
    const {data,error}=await cloud.database.rpc('get_weekend_cup',{p_player_key:playerKey()});
    if(session!==visit||request!==weekendCupRequest||!$('daily').open||panel.hidden)return;
    if(error||!data||!/^\d{4}-\d{2}-\d{2}$/.test(data.week_start)||!Array.isArray(data.stages)||data.stages.length!==3||!Array.isArray(data.leaderboard)||data.leaderboard.length>10)throw error||new Error('INVALID_WEEKEND_CUP');
    const cupStates={in_progress:'赛事进行中 · 积分暂定',grace:'等待最后一站补交 · 积分暂定',finished:'赛事已结束 · 结果按当前榜单汇总',incomplete:'赛事配置不完整 · 积分仅供参考'};
    const stageStates={missing:'赛题未发布',invalid:'赛题配置异常',scheduled:'尚未开始',ongoing:'进行中',grace:'等待补交',complete:'已结束'};
    if(!Object.prototype.hasOwnProperty.call(cupStates,data.status))throw new Error('INVALID_WEEKEND_CUP');
    if(data.mine&&!Array.isArray(data.mine.results))throw new Error('INVALID_WEEKEND_CUP');
    $('weekendCupTitle').textContent='周末三站杯 · '+data.week_start+' 起';$('weekendCupStatus').textContent=cupStates[data.status];
    for(const stage of data.stages){
      if(!stage||!Number.isSafeInteger(stage.stage)||stage.stage<1||stage.stage>3||!/^\d{4}-\d{2}-\d{2}$/.test(stage.date)||!Object.prototype.hasOwnProperty.call(stageStates,stage.status))throw new Error('INVALID_WEEKEND_CUP');
      const own=data.mine?.results.find(r=>r&&r.stage===stage.stage);
      if(own&&(!Number.isSafeInteger(own.points)||own.points<0||!Number.isSafeInteger(own.time_ms)||own.time_ms<=0))throw new Error('INVALID_WEEKEND_CUP');
      const line=document.createElement('div');line.textContent='第 '+stage.stage+' 站 · '+stage.date+' · '+stageStates[stage.status]+(own?' · 本机 '+fmt(own.time_ms)+' / '+own.points+' 分':' · 本机暂无成绩');$('weekendCupStages').append(line);
    }
    for(const item of data.leaderboard){
      if(!item||!Number.isSafeInteger(item.rank)||item.rank<1||!Number.isSafeInteger(item.points)||item.points<0||typeof item.tag!=='string'||!/^[0-9A-F]{8}$/.test(item.tag))throw new Error('INVALID_WEEKEND_CUP');
      const row=document.createElement('div'),rank=document.createElement('span'),name=document.createElement('span'),points=document.createElement('span');
      rank.textContent='#'+item.rank;name.textContent='车手 '+item.tag+(item.is_me?'（你）':'');points.textContent=item.points+' 分';row.append(rank,name,points);$('weekendCupBoard').append(row);
    }
    if(!data.leaderboard.length)$('weekendCupBoard').textContent='本届暂时没有成绩。';
    const mine=data.mine;
    $('weekendCupMine').textContent=mine&&Number.isSafeInteger(mine.rank)&&Number.isSafeInteger(mine.points)&&Number.isSafeInteger(mine.completed)?
      '本机 #'+mine.rank+' · '+mine.points+' 分 · 已完成 '+mine.completed+'/3 站':'本机本届尚无成绩。';
  }catch(e){
    if(session!==visit||request!==weekendCupRequest||!$('daily').open||panel.hidden)return;
    $('weekendCupStatus').textContent='赛事暂不可用，请稍后重试。';$('weekendCupStages').replaceChildren();$('weekendCupBoard').replaceChildren();$('weekendCupMine').textContent='';
  }
};
let ghostListRequest=0,ghostShareRequest=0,ghostNextOffset=null;
async function loadMyPublicGhosts(offset=0){
  const consent=publicGhostConsent(true),token=consent&&publicGhostSession(consent),session=visit,request=++ghostListRequest;
  if(!token){$('dailyGhostState').textContent='请先登录后管理公开影子。';return}
  if(offset===0){ghostShareRequest++;$('dailyShareText').hidden=true;$('dailyShareText').value=''}
  $('dailyGhostState').textContent='正在读取我的公开影子…';$('dailyGhostMore').hidden=true;
  try{
    const {data,error}=await cloud.database.rpc('list_my_public_ghosts',{p_session_token:token,p_offset:offset});
    if(session!==visit||request!==ghostListRequest||!$('daily').open||publicGhostSession(consent)!==token)return;
    if(error||!data||data.valid!==true||!Array.isArray(data.items))throw error||new Error('GHOST_UNAVAILABLE');
    if(offset===0)$('dailyGhostList').replaceChildren();
    for(const item of data.items){
      if(!item||!/^[0-9a-f]{32}$/.test(item.ref)||!Number.isSafeInteger(item.time_ms)||item.time_ms<=0)continue;
      const row=document.createElement('div'),label=document.createElement('span'),share=document.createElement('button'),revoke=document.createElement('button');
      label.textContent='影子 '+fmt(item.time_ms)+' ';share.textContent='分享';revoke.textContent='撤销';
      share.onclick=async()=>{
        const url=publicGhostUrl(item.ref),shareRequest=++ghostShareRequest;if(!url)return;
        const live=()=>session===visit&&shareRequest===ghostShareRequest&&$('daily').open;
        const text='超限环线 · 每日挑战影子\n'+url;
        $('dailyShareText').hidden=true;$('dailyShareText').value='';
        try{if(navigator.share){await navigator.share({title:'超限环线 · 每日挑战影子',text});return}}catch(e){if(e&&e.name==='AbortError')return}
        if(!live())return;
        try{if(!navigator.clipboard?.writeText)throw new Error('NO_CLIPBOARD');await navigator.clipboard.writeText(text);if(live())$('dailyGhostState').textContent='影子链接已复制。'}
        catch(e){if(live()){const ta=$('dailyShareText');ta.value=text;ta.hidden=false;ta.focus();ta.select();$('dailyGhostState').textContent='请手动复制下方链接。'}}
      };
      revoke.onclick=async()=>{
        if(!window.confirm('撤销后，其他玩家将无法再打开此影子。确定撤销？'))return;
        const current=publicGhostSession(consent);if(current!==token){$('dailyGhostState').textContent='账号已变化，请重新打开影子管理。';return}
        revoke.disabled=true;
        try{
          const {data:result,error:err}=await cloud.database.rpc('revoke_public_ghost',{p_ref:item.ref,p_session_token:current});
          if(err||!result?.revoked)throw err||new Error('GHOST_UNAVAILABLE');
          if(session===visit&&$('daily').open){ghostShareRequest++;$('dailyShareText').hidden=true;$('dailyShareText').value='';await loadMyPublicGhosts(0)}
        }catch(e){if(session===visit&&$('daily').open)$('dailyGhostState').textContent='撤销失败，请稍后重试。'}
        finally{revoke.disabled=false}
      };
      row.append(label,share,revoke);$('dailyGhostList').append(row);
    }
    ghostNextOffset=Number.isSafeInteger(data.next_offset)&&data.next_offset>offset?data.next_offset:null;
    $('dailyGhostMore').hidden=ghostNextOffset===null;
    $('dailyGhostState').textContent=$('dailyGhostList').children.length?'可分享或撤销已公开影子。':'当前没有有效的公开影子。';
  }catch(e){if(session===visit&&request===ghostListRequest&&$('daily').open)$('dailyGhostState').textContent='影子管理暂不可用，请稍后重试。'}
}
$('dailyGhostManage').onclick=()=>loadMyPublicGhosts(0);
$('dailyGhostMore').onclick=()=>{if(ghostNextOffset!==null)loadMyPublicGhosts(ghostNextOffset)};
$('dailyStart').onclick=async()=>{
  if(!today||!window.OD||!$('daily').open||$('dailyStart').disabled)return;
  const session=visit;
  const consent=publicGhostConsent($('dailyGhostConsent').checked===true);$('dailyGhostConsent').checked=false;
  $('dailyStart').disabled=true;note('正在领取参赛凭证…');
  try{
    const key=playerKey();
    // 不依赖设备时钟判断窗口；由 claim_entry 服务端 now() 权威校验。
    const {data,error}=await cloud.database.rpc('claim_entry',{p_challenge_id:today.id,p_player_key:key});
    // 已关闭或重新打开的弹窗不能被上一次请求带入比赛。
    if(session!==visit||!$('daily').open)return;
    if(error)throw error;
    if(!data||!data.token)throw new Error('NO_TOKEN');
    const entry={submission_id:uuid(),player_key:key,token:data.token,challenge_id:today.id,rule_version:today.version,...(consent||{})};
    if(window.OD.startChallenge(today.map_code||today.mapCode,today.climate,entry.submission_id,result=>onFinish(result,entry),activePublicGhost))$('daily').close();
  }catch(e){
    if(session!==visit||!$('daily').open)return;
    note('领取凭证失败：'+(e&&e.message||'网络错误'));
    console.warn(e);
  }finally{if(session===visit)$('dailyStart').disabled=false}
};
// 分享当前赛题：优先系统分享；不支持/取消/失败时复制；复制失败则展示可选中的文本框手动复制。
// 分享文本不写入未转义 HTML，链接不带身份/凭证/成绩提交信息。
$('dailyShare').onclick=async()=>{
  if(!today)return;
  const session=visit;
  const ch={id:today.id,version:today.version,map_code:today.map_code||today.mapCode,climate:today.climate};
  const url=shareUrlFor(ch);
  if(!url){setShareState('isError','无法生成分享链接：当前地址不可用。');return}
  const text=shareTextFor(ch,url,myBestMs);
  const manual=why=>{
    if(session!==visit||!$('daily').open)return;
    const ta=$('dailyShareText');ta.value=text;ta.hidden=false;ta.focus();ta.select();
    setShareState('isError',why+' 已在下方给出文本，可手动复制发送给朋友。');
  };
  if(navigator.share){
    try{
      await navigator.share({title:'超限环线 · 每日挑战',text,url});
      if(session!==visit||!$('daily').open)return;
      setShareState('isShare','已通过系统分享发送。');return;
    }catch(e){
      if(e&&e.name==='AbortError'){// 主动取消：回到面板，不报错
        if(session===visit&&$('daily').open)setShareState('','已取消分享。');
        return;
      }
      // 分享失败：继续尝试复制
    }
  }
  try{
    if(!navigator.clipboard||!navigator.clipboard.writeText)throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    if(session!==visit||!$('daily').open)return;
    $('dailyShareText').hidden=true;
    setShareState('isShare','分享文本已复制，可发送给朋友。');
  }catch(e){
    manual('自动复制不可用。');
  }
};
$('dailyTargetShare').onclick=async()=>{
  const prepared=preparedFriendTarget,session=visit;if(!prepared)return;
  if(navigator.share){
    try{await navigator.share({title:'超限环线 · 榜单目标',text:prepared.text});if(session===visit){$('dailyShareText').hidden=true;$('dailyShareText').value='';setShareState('isShare','已分享榜单目标。')}return}
    catch(e){if(e&&e.name==='AbortError')return}
  }
  try{
    if(!navigator.clipboard||!navigator.clipboard.writeText)throw new Error('no clipboard');
    await navigator.clipboard.writeText(prepared.text);if(session===visit){$('dailyShareText').hidden=true;$('dailyShareText').value='';setShareState('isShare','榜单目标已复制。')}
  }catch(e){
    if(session===visit&&$('daily').open){const ta=$('dailyShareText');ta.value=prepared.text;ta.hidden=false;ta.focus();ta.select();setShareState('isError','自动分享不可用，可手动复制下方文本。')}
  }
};
// SDK 动态加载：不阻塞游戏脚本；超时或失败仅隐藏云端入口，离线核心照常运行。
function loadSdk(){
  const s=document.createElement('script');
  s.src=SDK_SRC;s.async=true;
  s.onload=init;
  s.onerror=()=>{console.info('cloud sdk unavailable; offline play only');settleCloud(true)};
  document.head.appendChild(s);
  setTimeout(()=>{if(!ready){console.info('cloud sdk timeout or unavailable; offline play only');settleCloud(true)}},8000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);
else loadSdk();
})();
