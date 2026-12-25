// 验证每日待提交记录的公开影子分流；仅使用合成账号与 RPC 替身。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('每日挑战云端模块'));
const pos=script.lastIndexOf('})();');assert(pos>0);
const src=script.slice(0,pos)+'globalThis.testApi={submitRecord,resultMessage,publicGhostConsent,setCloud:x=>{cloud=x}};'+script.slice(pos);
function env(fn){
 const store=new Map(),calls=[],el=()=>({hidden:false,open:false,addEventListener(){},replaceChildren(){}});
 const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
 const s={document:{getElementById:el,addEventListener(){},readyState:'loading'},window:{addEventListener(){}},localStorage,console,setTimeout(){},clearTimeout(){},URL,URLSearchParams};
 vm.createContext(s);vm.runInContext(src,s);
 s.testApi.setCloud({database:{rpc:async(n,p)=>{calls.push({n,p});return fn?fn(n,p):{data:{status:'accepted'},error:null}}}});
 return {api:s.testApi,store,calls};
}
const base={submission_id:'test',token:'entry',challenge_id:1,player_key:'TEST_PLAYER_KEY_001',time_ms:200,map_code:'R1-0000001',samples:[[0,0,0,0],[200,0,0,0]]};
const signed={...base,publish_ghost:true,consent_account_no:10007};
function login(e,no=10007){e.store.set('nightshift-account-session',JSON.stringify({token:'session-secret'}));e.store.set('nightshift-account-profile',JSON.stringify({account_no:no}))}
(async()=>{
 let e=env();login(e);await e.api.submitRecord(base);assert.equal(e.calls[0].n,'submit_result','旧队列记录只能走旧接口');
 e=env();login(e);await e.api.submitRecord(signed);assert.equal(e.calls[0].n,'submit_result_with_ghost');assert.equal(e.calls[0].p.p_session_token,'session-secret');assert.equal(e.calls[0].p.p_consent_account_no,10007,'服务端需核对同意时账号');
 e=env();login(e,10008);await e.api.submitRecord(signed);assert.equal(e.calls[0].n,'submit_result','切换账号不得公开');
 e=env();assert.equal(e.api.publicGhostConsent(false),null);assert.equal(e.api.publicGhostConsent(true),null,'未登录不允许授权');login(e);assert.equal(e.api.publicGhostConsent(true).consent_account_no,10007);assert.equal(e.api.publicGhostConsent(false),null,'必须逐次明确同意');
 e=env(n=>n==='submit_result_with_ghost'?{data:null,error:new Error('AUTH_REQUIRED')}:{data:{status:'accepted'},error:null});login(e);await e.api.submitRecord(signed);assert.deepEqual(e.calls.map(x=>x.n),['submit_result_with_ghost','submit_result']);
 e=env(()=>({data:null,error:new Error('network failed')}));login(e);await assert.rejects(()=>e.api.submitRecord(signed),/network failed/);assert.equal(e.calls.length,1,'网络错误不能擅自回退而丢失已授权的重试');
 assert(e.api.resultMessage({status:'accepted',ghost_state_unknown:true}).includes('无法确认影子'), '会话丢失时不能声称影子一定未公开');
 assert(e.api.resultMessage({status:'accepted',ghost:{ref:'abc'}}).includes('影子已公开'));
 console.log('通过：公开同意、账号切换、失效会话回退与网络重试分流');
})().catch(e=>{console.error(e);process.exitCode=1});
