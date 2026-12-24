// 每日榜目标：隔离 DOM/SDK，验证分享数据、冻结引用和旧链接兼容，不访问真实云端。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
const source=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('每日挑战云端模块'));
assert(source&&source.includes('function friendTargetFromUrl('),'应实现公开目标链接解析');
const inject=`globalThis.friendTest={friendTargetFromUrl,friendTargetUrl,friendTargetSummary,shareUrlFor,loadFriendTarget,createFriendTarget,validFriendTarget,setCtx:o=>{cloud=o.cloud;today=o.today;visit=1},getCtx:()=>({today})};`;
const els=new Map(),el=id=>{if(!els.has(id))els.set(id,{open:true,hidden:false,disabled:false,textContent:'',value:'',className:'',append(){},replaceChildren(){},showModal(){this.open=true},close(){this.open=false}});return els.get(id)};
const s={URL,URLSearchParams,location:{href:'https://game.invalid/?sharecode=PLATFORM&code=SECRET&access_token=HIDDEN&player_key=PRIVATE',search:'?sharecode=PLATFORM&share=4.1'},document:{getElementById:el,createElement:()=>el('tmp'),addEventListener(){},head:{appendChild(){}},readyState:'loading'},window:{addEventListener(){},crypto:{getRandomValues:a=>a}},localStorage:{getItem(){return null},setItem(){}},console:{warn(){},info(){}},setTimeout(){},clearTimeout(){},navigator:{},Date,Math,JSON,Promise};
vm.runInNewContext(source.slice(0,source.lastIndexOf('})();'))+inject+'})();',s);
const t=s.friendTest,ref='0123456789abcdef0123456789abcdef';
assert.equal(t.friendTargetFromUrl(),null);s.location.search='?share=4.1&target='+ref;assert.equal(t.friendTargetFromUrl(),ref);
s.location.search='?share=4.1&target='+ref+'&target='+ref;assert.equal(t.friendTargetFromUrl(),null,'重复参数须拒绝');
const u=new URL(t.friendTargetUrl({id:4,version:1},ref));assert.equal(u.searchParams.get('sharecode'),'PLATFORM');assert.equal(u.searchParams.get('target'),ref);assert(!u.searchParams.has('code'));assert(!u.searchParams.has('access_token'));assert(!u.searchParams.has('player_key'));assert(!u.searchParams.has('time'));
s.location.href=u.toString();assert(!new URL(t.shareUrlFor({id:4,version:1})).searchParams.has('target'),'普通赛题分享不沿用旧目标');
assert(t.friendTargetSummary({time_ms:50000},45000).includes('已超越'));assert(t.friendTargetSummary({time_ms:50000},null).includes('50.000'));assert(t.friendTargetSummary({time_ms:50000,expires_at:'2026-12-25T00:00:00+08:00'},null).includes('有效期'));
(async()=>{let calls=[];const cloud={database:{rpc:async(n,p)=>{calls.push([n,p]);return {data:{valid:true,ref,challenge_id:4,version:1,map_code:'R1-0000001',climate:'clear',time_ms:50000,expires_at:'2026-12-25T00:00:00+08:00'},error:null}}}};t.setCtx({cloud,today:{id:4,version:1,map_code:'R1-0000001',climate:'clear'}});
const target=await t.loadFriendTarget(ref);assert.equal(target.time_ms,50000);await t.createFriendTarget(42);assert.equal(calls[1][1].p_best_id,42);assert(!('p_time_ms' in calls[1][1]));
await assert.rejects(()=>t.createFriendTarget(0));await assert.rejects(()=>t.createFriendTarget(1.5));
const expected={id:4,version:1,map_code:'R1-0000001',climate:'clear'},good={valid:true,ref,challenge_id:4,version:1,map_code:'R1-0000001',climate:'clear',time_ms:50000,expires_at:'2026-12-25T00:00:00+08:00'};
for(const mutation of [{valid:false},{ref:'forged'},{challenge_id:5},{version:2},{map_code:'R1-0000002'},{climate:'rain'},{time_ms:0},{time_ms:1.5},{expires_at:'invalid'}])assert.equal(t.validFriendTarget({...good,...mutation},ref,expected),false,'不得信任不匹配或无效的服务端响应');

console.log('通过：目标链接、服务端时间、无敏感参数与旧分享隔离');})().catch(e=>{console.error(e);process.exitCode=1});
