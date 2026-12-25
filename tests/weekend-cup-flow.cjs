// 隔离每日面板与 SDK，验证三站杯显示、异常降级和不改原赛题。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('每日挑战云端模块'));
const injected=script.slice(0,script.lastIndexOf('})();'))+'globalThis.api={openDaily,setCloud:c=>{cloud=c;ready=true}};})();';
function make(data){
 const node=()=>({open:false,hidden:false,disabled:false,checked:false,textContent:'',value:'',className:'',children:[],setAttribute(){},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},showModal(){this.open=true},close(){this.open=false},focus(){},select(){}}),nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const calls=[],challenge={id:4,version:1,map_code:'R1-0000001',climate:'clear'},db={rpc:async(n,p)=>{calls.push([n,p]);if(n==='current_challenge')return{data:challenge};if(n==='get_weekend_cup')return{data};if(n==='my_rank')return{data:{rank:null}};throw Error(n)},from(){return{select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[],error:null})}}};
 const ctx={URL,URLSearchParams,location:{href:'https://game.invalid/',search:''},document:{getElementById:el,createElement:node,addEventListener(){},readyState:'loading'},window:{addEventListener(){},crypto:{getRandomValues:a=>a,randomUUID:()=> 'id'},OD:{previewChallenge(){}}},localStorage:{getItem(){return null},setItem(){}},console:{warn(){},info(){}},setTimeout(){},clearTimeout(){},navigator:{},Uint8Array,Date,Math,JSON,Promise};
 vm.runInNewContext(injected,ctx);ctx.api.setCloud({database:db});return{api:ctx.api,el,calls,db};
}
const valid={week_start:'2026-12-25',status:'in_progress',stages:[{stage:1,date:'2026-12-25',status:'complete'},{stage:2,date:'2026-12-26',status:'ongoing'},{stage:3,date:'2026-12-27',status:'scheduled'}],leaderboard:[{rank:1,tag:'A1234567',points:10,completed:1,total_time_ms:30000,is_me:true}],mine:{rank:1,points:10,completed:1,total_time_ms:30000,results:[{stage:1,points:10,time_ms:30000,rank:1}]}};
(async()=>{
 let e=make(valid);await e.api.openDaily({});assert.equal(e.calls.filter(x=>x[0]==='get_weekend_cup').length,0,'不自动查询');
 await e.el('weekendCupButton').onclick();assert.equal(e.el('weekendCupPanel').hidden,false);assert(e.el('weekendCupStatus').textContent.includes('暂定'));assert.equal(e.el('weekendCupStages').children.length,3);assert(e.el('weekendCupStages').children[0].textContent.includes('10 分'),'展示本人每站积分');assert.equal(e.el('weekendCupBoard').children.length,1);assert(e.el('weekendCupMine').textContent.includes('10'));assert(!e.calls.some(x=>x[0]==='claim_entry'));
 await e.el('weekendCupButton').onclick();assert.equal(e.el('weekendCupPanel').hidden,true,'点击可关闭');
 e=make({...valid,status:'incomplete',stages:[...valid.stages.slice(0,2),{stage:3,date:'2026-12-27',status:'missing'}]});await e.api.openDaily({});await e.el('weekendCupButton').onclick();assert(e.el('weekendCupStatus').textContent.includes('不完整'));
 e=make(null);await e.api.openDaily({});await e.el('weekendCupButton').onclick();assert(e.el('weekendCupStatus').textContent.includes('不可用'));assert.equal(e.el('dailyStart').hidden,false,'查询失败不禁用原每日开赛');
 e=make(valid);await e.api.openDaily({});let release;const old=e.db.rpc;e.db.rpc=(n,p)=>n==='get_weekend_cup'?new Promise(resolve=>{release=resolve}):old(n,p);const pending=e.el('weekendCupButton').onclick();await e.el('weekendCupButton').onclick();release({data:valid});await pending;assert.equal(e.el('weekendCupPanel').hidden,true);assert.equal(e.el('weekendCupBoard').children.length,0,'关闭后的迟到响应不能更新面板');
 console.log('通过：周末杯显式查询、暂定/缺失/失败状态与每日挑战隔离');
})().catch(e=>{console.error(e);process.exitCode=1});
