// 使用真实每日面板逻辑与隔离 SDK，检查目标验证和旧链接行为。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');const src=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('每日挑战云端模块'));
const inject=`globalThis.testApi={openDaily,renderBoard,setCloud:c=>{cloud=c;ready=true},getTarget:()=>activeFriendTarget};`;
function create(search,target){
 const node=()=>({open:false,hidden:false,disabled:false,textContent:'',value:'',className:'',children:[],setAttribute(){},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},showModal(){this.open=true},close(){this.open=false},focus(){},select(){}}),map=new Map(),el=id=>{if(!map.has(id))map.set(id,node());return map.get(id)};
 const calls=[],challenge={id:4,version:1,map_code:'R1-0000001',climate:'clear'};
 const db={rpc:async(name,params)=>{calls.push(name);if(name==='current_challenge')return {data:challenge};if(name==='get_friend_target')return {data:target};if(name==='my_rank')return {data:{rank:null,best_ms:null}};throw Error('unexpected RPC '+name)},from(){return {select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[],error:null})}}};
 const ctx={URL,URLSearchParams,location:{href:'https://game.invalid/'+search,search},document:{getElementById:el,createElement:()=>node(),addEventListener(){},head:{appendChild(){}},readyState:'loading'},window:{addEventListener(){},crypto:{getRandomValues:a=>a},OD:{previewChallenge(){}}},localStorage:{getItem(){return null},setItem(){}},console:{warn(){},info(){}},setTimeout(){},clearTimeout(){},navigator:{},Uint8Array,Date,Math,JSON,Promise};
 vm.runInNewContext(src.slice(0,src.lastIndexOf('})();'))+inject+'})();',ctx);ctx.testApi.setCloud({database:db});return {api:ctx.testApi,el,calls,db,nav:ctx.navigator};
}
const ref='0123456789abcdef0123456789abcdef',valid={valid:true,ref,challenge_id:4,version:1,map_code:'R1-0000001',climate:'clear',time_ms:50000,expires_at:'2026-12-25T00:00:00+08:00'};
(async()=>{
 let x=create('?share=4.1&target='+ref,valid);await x.api.openDaily({auto:true});assert.equal(x.el('dailyStart').hidden,false);assert(x.el('dailyTargetState').textContent.includes('00:50.000'));assert(!x.calls.includes('claim_entry'));
 x=create('?share=4.1&target='+ref,{valid:false});await x.api.openDaily({auto:true});assert.equal(x.el('dailyStart').hidden,true);assert(x.el('dailyTargetState').textContent.includes('不可用'));
 x=create('?share=4.1&target='+ref,{...valid,challenge_id:5});await x.api.openDaily({auto:true});assert.equal(x.el('dailyStart').hidden,true);
 x=create('?share=wrong&target='+ref,valid);await x.api.openDaily({auto:true});assert.equal(x.el('dailyStart').hidden,true);assert(!x.calls.includes('get_friend_target'));
 x=create('?share=4.1',null);await x.api.openDaily({auto:true});assert.equal(x.el('dailyStart').hidden,false);assert(!x.calls.includes('get_friend_target'));
 x=create('?share=4.1&target='+ref,valid);await x.api.openDaily({auto:true,cloudFail:true});assert.equal(x.el('dailyStart').hidden,true);assert(x.el('dailyMeta').textContent.includes('不可用'));
 x=create('?share=4.1',null);await x.api.openDaily({auto:true});
 const pending=new Map();x.db.rpc=(name,p)=>new Promise(resolve=>pending.set(p.p_best_id,resolve));
 x.api.renderBoard({list:[{id:1,player_key:'one',time_ms:50000},{id:2,player_key:'two',time_ms:51000}],mine:{}});
 const first=x.el('dailyList').children[0].children[3],second=x.el('dailyList').children[1].children[3];const a=first.onclick(),b=second.onclick();
 pending.get(2)({data:{...valid,ref:'22222222222222222222222222222222',time_ms:51000}});await b;
 pending.get(1)({data:{...valid,ref:'11111111111111111111111111111111',time_ms:50000}});await a;
 assert(x.el('dailyTargetState').textContent.includes('51.000'),'后发选择必须优先，较晚返回的旧请求不得覆盖');
 let copied='';x.nav.share=async()=>{throw Error('share unavailable')};x.nav.clipboard={writeText:async text=>{copied=text}};await x.el('dailyTargetShare').onclick();assert(copied.includes('22222222222222222222222222222222'),'原生分享失败须回退复制最新目标');
 x.nav.clipboard.writeText=async()=>{throw Error('clipboard unavailable')};await x.el('dailyTargetShare').onclick();assert.equal(x.el('dailyShareText').hidden,false);assert(x.el('dailyShareText').value.includes('22222222222222222222222222222222'),'复制失败须提供手动文本');

 console.log('通过：有效/过期/不匹配/错误链接、旧分享与离线降级');
})().catch(e=>{console.error(e);process.exitCode=1});
