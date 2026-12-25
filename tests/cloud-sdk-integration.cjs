// 真实每日/账号模块共用一份隔离 SDK 脚本；验证加载超时、稍后成功及离线失败。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
const daily=scripts.find(x=>x.includes('每日挑战云端模块')),account=scripts.find(x=>x.includes('账号与云存档模块'));
assert(daily&&account);
function setup(){
 let now=0,next=0,appended=null,created=0;const timers=[],domEvents=new Map(),nodes=new Map(),store=new Map();
 class Clock extends Date{static now(){return now}}
 const element=()=>({hidden:true,open:false,textContent:'',value:'',firstChild:{textContent:''},setAttribute(){},addEventListener(){},replaceChildren(){},classList:{toggle(){},add(){},remove(){}}});
 const el=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 function scriptElement(){const listeners=[];return{addEventListener(type,fn){if(type==='load')listeners.push(fn)},fire(type){if(typeof this['on'+type]==='function')this['on'+type]();if(type==='load')for(const fn of listeners)fn()}}}
 const document={readyState:'loading',getElementById:el,createElement:t=>t==='script'?scriptElement():element(),querySelector:q=>appended&&q==='script[src="'+appended.src+'"]'?appended:null,head:{appendChild(x){appended=x}},addEventListener(type,fn){if(!domEvents.has(type))domEvents.set(type,[]);domEvents.get(type).push(fn)}};
 const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 store.set('nightshift-account-session',JSON.stringify({token:'synthetic-session'}));store.set('nightshift-account-profile',JSON.stringify({account_no:10007,username:'Tester'}));store.set('nightshift-career-v1','synthetic-career');
 const window={addEventListener(){},WorkBuddyCloud:undefined};
 const ctx={document,window,localStorage,console:{info(){},warn(){}},location:{search:'',href:'https://game.invalid/'},URL,URLSearchParams,Date:Clock,JSON,Promise,navigator:{},Uint8Array,
  setTimeout(fn,ms){const id=++next;timers.push({id,at:now+ms,fn});return id},clearTimeout(id){const i=timers.findIndex(x=>x.id===id);if(i>=0)timers.splice(i,1)}};
 vm.runInNewContext(daily,ctx);vm.runInNewContext(account,ctx);for(const fn of domEvents.get('DOMContentLoaded')||[])fn();
 function advance(ms){const end=now+ms;while(true){timers.sort((a,b)=>a.at-b.at);if(!timers.length||timers[0].at>end)break;const t=timers.shift();now=t.at;t.fn()}now=end}
 function install(){window.WorkBuddyCloud={createWorkBuddyCloud(){created++;return{database:{rpc:async()=>({data:'synthetic-uid',error:null})}}}}}
 return{el,store,advance,install,fire:type=>appended.fire(type),created:()=>created,timers};
}
(async()=>{
 const late=setup();late.advance(12000);assert.equal(late.el('dailyButton').hidden,true);assert.equal(late.el('accountButton').hidden,true);assert.equal(late.timers.length,0);
 late.install();late.fire('load');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(late.el('dailyButton').hidden,false,'每日模块应在迟到加载成功后初始化');assert.equal(late.el('accountButton').hidden,false,'账号模块应在迟到加载成功后初始化');
 assert.equal(late.created(),2,'两个模块各初始化一次');assert.equal(late.store.get('nightshift-career-v1'),'synthetic-career');assert(late.store.has('nightshift-account-session'));
 late.fire('load');assert.equal(late.created(),2,'重复 load 不得重复绑定');
 const offline=setup();offline.fire('error');offline.advance(12000);assert.equal(offline.el('dailyButton').hidden,true);assert.equal(offline.el('accountButton').hidden,true);assert.equal(offline.timers.length,0);assert.equal(offline.store.get('nightshift-career-v1'),'synthetic-career');assert(offline.store.has('nightshift-account-session'));
 console.log('通过：真实账号/每日模块共享迟到 SDK、离线失败及存档保护');
})().catch(e=>{console.error(e);process.exitCode=1});
