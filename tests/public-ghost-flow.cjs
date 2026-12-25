// 每日挑战面板的公开影子链接与逐次同意，使用隔离 SDK/存储。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const src=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('每日挑战云端模块'));
const inject='globalThis.api={openDaily,setCloud:c=>{cloud=c;ready=true}};';
function env(search,ghost,logged){
 const node=()=>({open:false,hidden:false,disabled:false,checked:false,textContent:'',value:'',className:'',children:[],setAttribute(){},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},showModal(){this.open=true},close(){this.open=false},focus(){},select(){}}),nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const calls=[],started=[],store=new Map(),challenge={id:4,version:1,map_code:'R1-0000001',climate:'clear'};
 if(logged){store.set('nightshift-account-session',JSON.stringify({token:'session'}));store.set('nightshift-account-profile',JSON.stringify({account_no:10007}))}
 const db={rpc:async(n,p)=>{calls.push(n);if(n==='current_challenge')return{data:challenge};if(n==='get_public_ghost')return{data:ghost};if(n==='claim_entry')return{data:{token:'entry'}};if(n==='my_rank')return{data:{rank:null}};if(n==='list_my_public_ghosts')return{data:{valid:true,items:ghost?[ghost]:[],next_offset:null}};if(n==='revoke_public_ghost')return{data:{revoked:true}};if(n==='submit_result'||n==='submit_result_with_ghost')return{data:{status:'accepted'}};throw Error('unexpected '+n)},from(){return{select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[],error:null})}}};
 const ctx={URL,URLSearchParams,location:{href:'https://example.test/'+search,search},document:{getElementById:el,createElement:node,addEventListener(){},readyState:'loading'},window:{addEventListener(){},confirm:()=>true,crypto:{getRandomValues:a=>a,randomUUID:()=> 'id'},OD:{previewChallenge(){},canPlayPublicGhost:(m,g)=>g.samples.length===3,startChallenge:(...p)=>{started.push(p);return true},_afterChallenge(){}}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},console:{warn(){},info(){}},setTimeout(){},clearTimeout(){},navigator:{},Uint8Array,Date,Math,JSON,Promise};
 vm.runInNewContext(src.slice(0,src.lastIndexOf('})();'))+inject+'})();',ctx);ctx.api.setCloud({database:db});return {api:ctx.api,el,calls,started,nav:ctx.navigator};
}
const ref='0123456789abcdef0123456789abcdef',g={valid:true,ref,challenge_id:4,version:1,map_code:'R1-0000001',climate:'clear',time_ms:200,expires_at:'2026-12-25T00:00:00Z',samples:[[0,0,0,0],[100,0,0,0],[200,0,0,0]]};
(async()=>{
 let e=env('?ghost='+ref,g,true);await e.api.openDaily({auto:true});assert.equal(e.el('dailyStart').hidden,false);assert(e.el('dailyGhostState').textContent.includes('影子'));assert(!e.calls.includes('claim_entry'));
 await e.el('dailyStart').onclick();assert.equal(e.started[0][4].ref,ref,'有效影子必须随主动开赛传入');
 e=env('?ghost='+ref,{...g,samples:g.samples.slice(1)},false);await e.api.openDaily({auto:true});assert.equal(e.el('dailyStart').hidden,true);assert(!e.calls.includes('claim_entry'));
 e=env('?ghost='+ref,{...g,challenge_id:8},false);await e.api.openDaily({auto:true});assert.equal(e.el('dailyStart').hidden,true);
 e=env('',g,true);await e.api.openDaily({});assert.equal(e.el('dailyGhostConsent').checked,false,'每次打开默认不勾选');assert.equal(e.el('dailyGhostConsentWrap').hidden,false);
 await e.el('dailyGhostManage').onclick();assert(e.calls.includes('list_my_public_ghosts'));assert.equal(e.el('dailyGhostList').children.length,1);const item=e.el('dailyGhostList').children[0];let copied='';e.nav.clipboard={writeText:async s=>{copied=s}};await item.children[1].onclick();assert(copied.includes('ghost='+ref));assert(!copied.includes('session'));e.nav.clipboard.writeText=async()=>{throw Error('no clipboard')};await item.children[1].onclick();assert.equal(e.el('dailyShareText').hidden,false,'复制失败提供手动文本');e.nav.clipboard.writeText=async()=>{};await item.children[1].onclick();assert.equal(e.el('dailyShareText').hidden,true,'分享成功清除旧手动文本');
 let rejectOld;e.nav.clipboard.writeText=()=>new Promise((resolve,reject)=>{rejectOld=reject});const earlier=item.children[1].onclick();e.nav.clipboard.writeText=async()=>{};await item.children[1].onclick();rejectOld(Error('late failure'));await earlier;assert.equal(e.el('dailyShareText').hidden,true,'较早分享失败不能覆盖较晚成功');
 e.nav.clipboard.writeText=async()=>{throw Error('copy failed')};await item.children[1].onclick();assert.equal(e.el('dailyShareText').hidden,false);await e.el('dailyGhostManage').onclick();assert.equal(e.el('dailyShareText').hidden,true,'重新读取列表时清除旧的手动分享文本');
 await item.children[2].onclick();assert(e.calls.includes('revoke_public_ghost'),'本人可撤销影子');
 e.el('dailyGhostConsent').checked=true;await e.el('dailyStart').onclick();await e.started[0][3]({timeMs:200,mapCode:g.map_code,samples:g.samples});assert(e.calls.includes('submit_result_with_ghost'),'本次明确同意才能使用公开提交');
 e=env('',null,false);await e.api.openDaily({});assert.equal(e.el('dailyGhostConsentWrap').hidden,true,'未登录不可公开');
 console.log('通过：公开影子链接匹配、损坏拒绝、主动开赛与逐次授权默认关闭');
})().catch(e=>{console.error(e);process.exitCode=1});
