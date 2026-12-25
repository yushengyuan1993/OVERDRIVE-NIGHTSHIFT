// 使用真实账号模块与受控时间/SDK 事件，测试迟到加载；不联网、不访问真实玩家数据。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
const src=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('账号与云存档模块'));
assert(src,'必须找到真实账号模块');
const cut=src.lastIndexOf('})();');assert(cut>0);
const runnable=src.slice(0,cut)+'globalThis.accountTest={saveSession};'+src.slice(cut);
function create(initial=false,options={}){
 let clock=0,id=0,created=0;const timers=[],listeners=new Map(),windowEvents=new Map(),elements=new Map(),storage=new Map();
 class ClockDate extends Date{static now(){return clock}}
 const script={addEventListener(type,fn,opts){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push({fn,once:!!opts?.once})},fire(type){const items=[...(listeners.get(type)||[])];listeners.set(type,items.filter(x=>!x.once));for(const x of items)x.fn()}};
 const node=()=>({hidden:true,textContent:'',value:'',firstChild:{textContent:''},setAttribute(){},addEventListener(){},classList:{toggle(){},add(){},remove(){}}});
 const el=k=>{if(!elements.has(k))elements.set(k,node());return elements.get(k)};
 const doc={readyState:'complete',getElementById:el,querySelector:sel=>sel==='script[src="https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@0.1.4/lib/index.global.js"]'?script:null,addEventListener(){},createElement:node,head:{appendChild(){}}};
 const store={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 if(options.saved){store.setItem('nightshift-account-session',JSON.stringify({token:'saved-token'}));store.setItem('nightshift-account-profile',JSON.stringify({account_no:10007,username:'Tester'}))}
 const win={addEventListener(type,fn){windowEvents.set(type,fn)},WorkBuddyCloud:undefined};
 const ctx={document:doc,window:win,localStorage:store,console:{info(){},warn(){}},Date:ClockDate,JSON,URL,Blob,Promise,
  setTimeout(fn,delay){const t={id:++id,at:clock+delay,fn};timers.push(t);return t.id},clearTimeout(n){const i=timers.findIndex(x=>x.id===n);if(i>=0)timers.splice(i,1)}};
 function install(){win.WorkBuddyCloud={createWorkBuddyCloud(){created++;return{database:{rpc:options.rpc|| (async()=>({data:'uid',error:null}))}}}}}
 function advance(ms){const end=clock+ms;while(true){timers.sort((a,b)=>a.at-b.at);if(!timers.length||timers[0].at>end)break;const t=timers.shift();clock=t.at;t.fn()}clock=end}
 if(initial)install();vm.runInNewContext(runnable,ctx);return{el,script,advance,install,created:()=>created,timers,store,api:ctx.accountTest,online:()=>windowEvents.get('online')?.()};
}
{
 const e=create(true);assert.equal(e.el('accountButton').hidden,false,'SDK 已可用时立即启用账号');assert.equal(e.created(),1);
}
{
 const e=create();e.advance(3000);e.install();e.advance(150);assert.equal(e.el('accountButton').hidden,false,'10 秒内加载可启用账号');assert.equal(e.created(),1);
}
{
 const e=create();e.advance(1000);e.install();e.script.fire('load');e.advance(1500);assert.equal(e.created(),1,'load 事件与定时器竞争时只能初始化一次');assert.equal(e.timers.length,0);
}
{
 const e=create();e.advance(12000);assert.equal(e.el('accountButton').hidden,true,'SDK 未就绪时不启用');assert.equal(e.timers.length,0,'超时后不无限轮询');
 e.install();e.script.fire('load');assert.equal(e.el('accountButton').hidden,false,'SDK 在超时后成功加载时应自动恢复账号入口');assert.equal(e.created(),1);
 e.script.fire('load');e.advance(1000);assert.equal(e.created(),1,'重复通知不能重复初始化');
}
(async()=>{
 const failed=create(false,{saved:true,rpc:async()=>({data:null,error:new Error('network unavailable')})});failed.advance(12000);failed.install();failed.script.fire('load');
 await new Promise(resolve=>setImmediate(resolve));
 assert(failed.store.getItem('nightshift-account-session'),'网络错误不应清除已有登录会话');
 assert(failed.el('accountMeta').textContent.includes('待验证'),'网络失败应明确表明会话尚未验证');
 const expired=create(false,{saved:true,rpc:async()=>({data:null,error:null})});expired.advance(12000);expired.install();expired.script.fire('load');
 await new Promise(resolve=>setImmediate(resolve));assert.equal(expired.store.getItem('nightshift-account-session'),null,'服务端明确返回无效会话时应清除旧登录');
 const malformed=create(true,{saved:true,rpc:async()=>({error:null})});await new Promise(resolve=>setImmediate(resolve));assert(malformed.store.getItem('nightshift-account-session'),'异常空响应不能误判为会话失效');
 let connected=false;const recovered=create(true,{saved:true,rpc:async()=>connected?{data:'uid',error:null}:{data:null,error:new Error('network')}});
 await new Promise(resolve=>setImmediate(resolve));assert(recovered.el('accountMeta').textContent.includes('待验证'));connected=true;recovered.online();
 await new Promise(resolve=>setImmediate(resolve));assert(recovered.el('accountMeta').textContent.includes('已登录'),'联网后重新验证成功应恢复已登录状态');
 let finishOld;const changing=create(true,{saved:true,rpc:()=>new Promise(resolve=>{finishOld=resolve})});changing.api.saveSession({token:'new-session'});finishOld({data:null,error:null});
 await new Promise(resolve=>setImmediate(resolve));assert(JSON.parse(changing.store.getItem('nightshift-account-session')).token==='new-session','旧校验迟到不得清除新会话');
 console.log('通过：快速、正常与超时后 SDK 加载；离线保护、无效会话与幂等初始化');
})().catch(e=>{console.error(e);process.exitCode=1});
