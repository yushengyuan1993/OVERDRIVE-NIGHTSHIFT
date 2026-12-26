// 对手近距离横切控制 · 部署后精简线上验证
// 桌面 Chrome 视口模拟（非实体手机）：竖屏 375x667 / 横屏 667x375 / PC 1280x800 × 登录/未登录。
// 覆盖：线上 HTML 与压缩产物一致、压缩后横切保护逻辑存在、阿勒泰/上海/雾岭入口与启停继续返回、旧六图切换、声音开关与音量设置。
// 只读边界：不修改真实账号资料/密码/云端存档/成绩；登录态仅使用测试账号 10007 界面登录并随后界面退出撤销临时会话。
// 音频观测仅通过 addInitScript 注入 Web Audio 只读探针，不改写线上 HTML；不代表主观听感通过。
// 运行：NODE_PATH="$(npm root -g)" node tests/rival-lane-safety-online-check.cjs
'use strict';
const crypto=require('crypto'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const H=require('./shanghai-browser-harness.cjs');
const LIVE='https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ORIGIN='https://overdrive-nightshift-63026.app.workbuddy.host';
const ACCOUNT_NO=10007,PASSWORD='H6FBx8';
const ROOT=path.join(__dirname,'..');
const OUTDIR=path.join(ROOT,'docs/superpowers/evidence/rival-lane-safety/online');
const SHOTS=path.join(OUTDIR,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const VIEWPORTS=[
 {key:'p375',name:'竖屏375x667',w:375,h:667,touch:true},
 {key:'l667',name:'横屏667x375',w:667,h:375,touch:true},
 {key:'pc',name:'PC1280x800',w:1280,h:800,touch:false},
];
const FORBIDDEN_WRITES=['submit_result','submit_result_with_ghost','claim_entry','save_upload','create_friend_target',
 'revoke_public_ghost','recovery_reset','account_set_username','account_set_password','account_create'];
const sha256=v=>crypto.createHash('sha256').update(v).digest('hex');
const results=[];
const env={date:'2026-12-26',liveUrl:LIVE,
 sourceSha256:sha256(fs.readFileSync(path.join(ROOT,'overdrive.html'))),
 artifactSha256:null,liveHtmlSha256:null,liveHttpStatus:null,browser:null,
 viewports:VIEWPORTS.map(v=>`${v.name}(${v.w}x${v.h}${v.touch?',触控视口模拟':',桌面视口'})`),
 account:ACCOUNT_NO,sessionTokenHashes:[],
 notes:['桌面 Chrome 视口模拟，非实体手机；真实部署页面与真实云端 SDK/RPC/PostgreSQL。',
  '音频观测仅通过 Web Audio 只读探针（内存注入，不改写线上 HTML）；不代表实体扬声器/人工试听通过。',
  '登录态使用测试账号 10007 界面登录，验证后界面退出并撤销本次临时会话；仅记录 token SHA-256 前 12 位，不保存明文。',
  '阿勒泰/上海/雾岭仅启动、暂停、继续、退出，未冲线或提交成绩；不点击上传/恢复/保存用户名/改密码/每日开始/分享。']};
function check(item,ok,detail=''){
 const d=typeof detail==='string'?detail:JSON.stringify(detail);
 results.push({item,ok:!!ok,detail:d});
 console.log((ok?'OK   ':'FAIL ')+item+(ok?'':' :: '+d.slice(0,800)));
}
const safeErr=e=>({error:String(e&&e.message||e).slice(0,500)});
const sustained5=s=>s.liveSources===5&&s.startedTotal-s.stoppedTotal===5&&s.live.filter(x=>x.kind==='OscillatorNode').length===4&&s.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1;
const audio=page=>page.evaluate(()=>window.__AUDIO_SUMMARY__());
async function waitReady(page){
 await page.waitForFunction(()=>!!window.OD&&!document.getElementById('dailyButton').hidden&&!!document.getElementById('accountButton'),null,{timeout:60000});
}
async function hitInfo(page,sel){
 try{await page.locator(sel).scrollIntoViewIfNeeded({timeout:8000})}catch(_){}
 await page.waitForTimeout(40);
 return page.evaluate(s=>{const e=document.querySelector(s);if(!e||e.hidden)return {hit:false};
  const r=e.getBoundingClientRect(),top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {hit:!!top&&(top===e||e.contains(top)),w:Math.round(r.width),h:Math.round(r.height),
   inView:r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.left>=-1};},sel);
}
async function clickSafe(page,vp,sel){
 const l=page.locator(sel);await l.scrollIntoViewIfNeeded({timeout:10000});
 if(vp.touch)await l.tap({timeout:10000});else await l.click({timeout:10000});
 await page.waitForTimeout(80);
}
async function openAccount(s){
 if(!(await s.page.evaluate(()=>document.getElementById('account').open))){
  await clickSafe(s.page,s.vp,'#accountButton');
  await s.page.waitForFunction(()=>document.getElementById('account').open,null,{timeout:10000});
 }
 await s.page.waitForTimeout(100);
}
async function closeAccount(s){
 if(await s.page.evaluate(()=>document.getElementById('account').open)){
  await s.page.locator('#accountClose').click();
  await s.page.waitForFunction(()=>!document.getElementById('account').open,null,{timeout:5000});
 }
}
async function uiLogin(s){
 await openAccount(s);
 await s.page.selectOption('#acLoginType','ACCOUNT_NO');
 await s.page.fill('#acIdentity',String(ACCOUNT_NO));
 await s.page.fill('#acCode',PASSWORD);
 await s.page.locator('#acLogin').click();
 await s.page.waitForFunction(no=>{
  const m=document.getElementById('accountMeta')?.textContent||'';
  const p=JSON.parse(localStorage.getItem('nightshift-account-profile')||'null');
  const sess=JSON.parse(localStorage.getItem('nightshift-account-session')||'null');
  return m.startsWith('已登录')&&p&&p.account_no===no&&sess&&sess.token;
 },ACCOUNT_NO,{timeout:25000});
 await s.page.waitForTimeout(120);
 const info=await s.page.evaluate(()=>({meta:document.getElementById('accountMeta').textContent,
  label:document.getElementById('accountLabel').textContent,myNo:document.getElementById('acMyNo').textContent,
  hasSession:!!localStorage.getItem('nightshift-account-session'),
  token:JSON.parse(localStorage.getItem('nightshift-account-session')||'null')?.token||null}));
 const tokenHash=info.token?sha256(info.token).slice(0,12):null;
 if(tokenHash&&!env.sessionTokenHashes.includes(tokenHash))env.sessionTokenHashes.push(tokenHash);
 delete info.token;
 return {info,tokenHash};
}
async function uiLogout(s){
 await openAccount(s);
 await s.page.locator('#acLogout').click();
 await s.page.waitForFunction(()=>document.getElementById('accountMeta')?.textContent.startsWith('未登录')&&!localStorage.getItem('nightshift-account-session'),null,{timeout:15000});
 const out=await s.page.evaluate(()=>({meta:document.getElementById('accountMeta').textContent,
  label:document.getElementById('accountLabel').textContent,hasSession:!!localStorage.getItem('nightshift-account-session')}));
 await closeAccount(s);
 return out;
}
async function openTools(page,vp){
 if(await page.evaluate(()=>document.getElementById('moreTools').getAttribute('aria-expanded'))!=='true')await clickSafe(page,vp,'#moreTools');
}
async function toggleSound(page,vp){
 await openTools(page,vp);
 await clickSafe(page,vp,'#sound');
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
}
async function openModes(page,vp){
 await page.evaluate(()=>{const m=document.getElementById('modes');if(m.open)m.close()});
 await openTools(page,vp);
 await clickSafe(page,vp,'#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:8000});
}
async function chooseDescent(page,vp,choice){
 await openModes(page,vp);
 await page.selectOption('#descentSelect',choice);
 await page.waitForTimeout(80);
 return page.evaluate(()=>({value:document.getElementById('descentSelect').value,
  details:document.getElementById('descentDetails').textContent.trim(),
  desc:document.getElementById('descentDescription').textContent.trim(),
  btn:document.getElementById('descentStart').textContent.trim(),
  path:document.getElementById('forestPreview').getAttribute('d')||'',
  aria:document.getElementById('forestPreview').parentElement.getAttribute('aria-label')||''}));
}
async function pause(page,vp){
 await clickSafe(page,vp,'#pause');
 await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:8000});
}
async function resume(page,vp){
 await clickSafe(page,vp,'#resume');
 await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:8000});
}
async function exitHome(page,vp){
 if(await page.evaluate(()=>document.getElementById('home').hidden)){
  if(!(await page.evaluate(()=>document.getElementById('panel').open)))await pause(page,vp);
  await clickSafe(page,vp,'#exit');
  await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:10000});
  await page.waitForTimeout(100);
 }
}
async function waitSustained(page,timeout=90000){
 await page.waitForFunction(()=>{
  const s=window.__AUDIO_SUMMARY__();
  return s.liveSources===5&&!!s.subToBody&&!!s.bodyFilter&&Math.abs(s.bodyFilter.freq-350)>1;
 },null,{timeout});
}
async function startDescent(page,vp,choice){
 const preview=await chooseDescent(page,vp,choice);
 await clickSafe(page,vp,'#descentStart');
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
 await waitSustained(page,90000);
 return preview;
}

(async()=>{
 const t0=Date.now();
 const artBuf=fs.readFileSync(path.join(ROOT,'.deploy-overdrive/index.html'));
 const smoke=JSON.parse(fs.readFileSync(path.join(ROOT,'docs/superpowers/evidence/rival-lane-safety/deploy/deploy-smoke.json'),'utf8'));
 env.artifactSha256=sha256(artBuf);
 const resp=await fetch(LIVE,{redirect:'follow'});
 env.liveHttpStatus=resp.status;
 const liveBuf=Buffer.from(await resp.arrayBuffer());
 env.liveHtmlSha256=sha256(liveBuf),env.liveHtmlBytes=liveBuf.length;
 check('部署版本：线上 HTTP 200 且 HTML 与压缩部署产物逐字节一致',
  env.liveHttpStatus===200&&liveBuf.equals(artBuf),
  {status:env.liveHttpStatus,bytes:env.liveHtmlBytes,artifact:env.artifactSha256,live:env.liveHtmlSha256});
 const liveText=liveBuf.toString('utf8');
 const cutInGuard=/\.finish\|\|\w+\.eliminated\|\|\w+\(\w+\.d-\w+\.d\)>=12\|\|/.test(liveText)
  &&/\((\w+\.x-\w+\.x)\)\*\(/.test(liveText);
 const ringTrafficGuard=/\.some\(\w+=>\w+!==\w+&&\w+!==\w+&&!/.test(liveText);
 check('部署版本：压缩后包含近距离横切保护与环线车流条件，且对应本轮源码/冒烟哈希',
  cutInGuard&&ringTrafficGuard&&env.sourceSha256===smoke.source.sha256&&env.artifactSha256===smoke.deploy.sha256,
  {source:env.sourceSha256,artifact:env.artifactSha256,smokeSource:smoke.source.sha256,smokeDeploy:smoke.deploy.sha256,
   cutInGuard,ringTrafficGuard});

 const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--autoplay-policy=no-user-gesture-required']});
 env.browser=`Playwright ${require('playwright/package.json').version} + 桌面 Chrome ${await browser.version()} headless (视口模拟，非实体手机)`;
 try{
  for(const vp of VIEWPORTS)for(const loggedIn of [false,true]){
   const tag=`${vp.key}/${loggedIn?'登录':'未登录'}`,stateTag=loggedIn?'in':'out';
   const ctx=await browser.newContext({viewport:{width:vp.w,height:vp.h},hasTouch:vp.touch,isMobile:vp.touch,reducedMotion:'reduce'});
   await ctx.addInitScript(H.INIT_SCRIPT);
   await ctx.addInitScript(key=>{try{if(!localStorage.getItem('nightshift-daily-player'))localStorage.setItem('nightshift-daily-player',key)}catch(_){}},
    `RIVAL_LANE_SAFETY_ONLINE_${vp.key.toUpperCase()}_${stateTag.toUpperCase()}_01`);
   const page=await ctx.newPage();page.setDefaultTimeout(45000);
   const errors=[],rpcCalls=[];
   page.on('pageerror',e=>errors.push(String(e&&e.message||e)));
   page.on('console',m=>{if(m.type()==='error'&&!/net::ERR|Failed to load resource/.test(m.text()))errors.push('console:'+m.text())});
   page.on('request',r=>{const u=r.url();if(u.startsWith(ORIGIN)){const m=u.match(/\/rpc\/([A-Za-z0-9_]+)/);if(m)rpcCalls.push(m[1])}});
   const shot=n=>page.screenshot({path:path.join(SHOTS,`${vp.key}-${stateTag}-${n}.png`)});
   let logged=false;
   try{
    await page.goto(LIVE,{waitUntil:'domcontentloaded',timeout:60000});
    await waitReady(page);
    const home=await page.evaluate(()=>({sdk:!!(window.WorkBuddyCloud&&window.WorkBuddyCloud.createWorkBuddyCloud),
     course:document.getElementById('courseName').textContent.trim(),label:document.getElementById('accountLabel').textContent.trim(),
     steps:document.querySelectorAll('#steps i').length,overflowX:document.documentElement.scrollWidth>innerWidth+1}));
    check(`${tag} 首页：SDK 就绪、夜港高架、账号态、无横向溢出`,
     home.sdk&&home.course==='夜港高架'&&home.label==='账号'&&home.steps===6&&!home.overflowX,home);
    if(loggedIn){
     const {info,tokenHash}=await uiLogin({page,vp});logged=true;
     check(`${tag} 测试账号 10007 界面登录：已登录/编号 10007、仅记录 token 哈希`,
      info.meta.startsWith('已登录')&&info.meta.includes('编号 10007')&&info.myNo==='10007'&&info.hasSession&&!!tokenHash,{...info,tokenHash});
     await closeAccount({page,vp});
    }
    await toggleSound(page,vp);
    let a=await audio(page);
    check(`${tag} 声音开关：AudioContext running、默认五路增益、首页 ambience 1 buffer`,
     a.ctxState==='running'&&a.channels&&a.liveSources===1&&a.liveByKind.buffer===1&&
     [['master',.576],['music',.4],['motor',.8],['world',.6],['ui',.6]].every(([k,v])=>Math.abs(a.channels[k]-v)<=.003),
     {state:a.ctxState,channels:a.channels,live:a.live});
    await openTools(page,vp);await clickSafe(page,vp,'#help');
    await page.waitForFunction(()=>document.getElementById('guide').open,null,{timeout:8000});
    await clickSafe(page,vp,'#guideMix');
    await page.waitForFunction(()=>document.getElementById('mixer').open,null,{timeout:8000});
    const mix=await page.evaluate(()=>({rows:[...document.querySelectorAll('#mixLevels label')].map(l=>({name:l.firstChild.textContent.trim(),val:+l.querySelector('input').value})),
     scrollX:document.getElementById('mixer').scrollWidth<=document.getElementById('mixer').clientWidth+1}));
    await page.evaluate(()=>{const el=document.querySelectorAll('#mixLevels input')[0];el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.waitForTimeout(70);
    a=await audio(page);
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('nightshift-mix-v1')||'null'));
    check(`${tag} 音量设置：五路滑块与总音量调零/持久化`,
     mix.rows.length===5&&mix.scrollX&&mix.rows[0].name==='总音量'&&mix.rows[0].val===80&&
     a.channels&&Math.abs(a.channels.master)<=.003&&stored&&stored.volumes[0]===0,{mix,master:a.channels&&a.channels.master,stored});
    await page.evaluate(()=>{const el=document.querySelectorAll('#mixLevels input')[0];el.value='80';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.waitForTimeout(70);
    await clickSafe(page,vp,'#mixClose');
    if(await page.evaluate(()=>document.getElementById('guide').open))await clickSafe(page,vp,'#understood');
    const oldCycle=[];
    for(let i=0;i<6;i++){await clickSafe(page,vp,'#next');oldCycle.push((await page.evaluate(()=>document.getElementById('courseName').textContent.trim())));}
    check(`${tag} 旧六图切换顺序不变`,oldCycle.join(',')==='落日海湾,极光冰原,赤岩峡谷,星环天际,熔芯裂谷,夜港高架',oldCycle);
    await openModes(page,vp);
    const opts=await page.evaluate(()=>[...document.querySelectorAll('#descentSelect option')].map(o=>o.value));
    check(`${tag} 单程选项顺序：雾岭/上海/阿勒泰`,opts.join(',')==='mist-descent,shanghai-dawn,altay-snowforest',opts);
    const sh=await chooseDescent(page,vp,'shanghai-dawn');
    check(`${tag} 上海旧入口预览：4.79 km/说明/按钮`,/4\.79 km/.test(sh.details)&&/沿江穿过隧道/.test(sh.desc)&&sh.btn==='开始上海 · 浦江破晓',sh);
    const mist=await chooseDescent(page,vp,'mist-descent');
    check(`${tag} 雾岭旧入口预览：4.63 km/说明/按钮`,/4\.63 km/.test(mist.details)&&/观测站驶向湖畔/.test(mist.desc)&&mist.btn==='开始雾岭下行',mist);
    const altai=await chooseDescent(page,vp,'altay-snowforest');
    const hStart=await hitInfo(page,'#descentStart');
    check(`${tag} 阿勒泰入口预览：4.83 km/冰面说明/按钮/预览路径/控件可达`,
     /4\.83 km/.test(altai.details)&&/雪林连续弯道/.test(altai.desc)&&/冰面/.test(altai.desc)&&
     altai.btn==='开始阿勒泰 · 雪林穿越'&&altai.path.length>500&&!/Z$/i.test(altai.path)&&
     /阿勒泰 · 雪林穿越单程路线预览/.test(altai.aria)&&hStart.hit&&hStart.h>=44,{altai,hStart});
    await clickSafe(page,vp,'#descentStart');
    await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
    await waitSustained(page,90000);
    a=await audio(page);
    check(`${tag} 阿勒泰启动：5 持续声源（4 振荡器+1 buffer，含半频低频层）`,sustained5(a),{live:a.live,by:a.liveByKind,body:a.bodyFilter});
    await shot('altay-race');
    await pause(page,vp);a=await audio(page);
    check(`${tag} 阿勒泰暂停：声源清零`,a.liveSources===0&&a.startedTotal===a.stoppedTotal,{live:a.liveSources,started:a.startedTotal,stopped:a.stoppedTotal});
    await resume(page,vp);await waitSustained(page,90000);
    a=await audio(page);
    check(`${tag} 阿勒泰继续：恢复 5 持续声源且不累积`,sustained5(a),{live:a.liveSources,by:a.liveByKind});
    await exitHome(page,vp);a=await audio(page);
    check(`${tag} 返回首页：仅剩 ambience 且无比赛声源残留`,a.liveSources===1&&a.liveByKind.buffer===1&&!a.live.some(x=>x.kind==='OscillatorNode'),{live:a.live});
    await startDescent(page,vp,'shanghai-dawn');
    await pause(page,vp);await exitHome(page,vp);
    await startDescent(page,vp,'mist-descent');
    await pause(page,vp);await exitHome(page,vp);
    check(`${tag} 上海/雾岭旧单程可启动、暂停、返回`,true);
    if(logged){
     const out=await uiLogout({page,vp});logged=false;
     check(`${tag} 界面退出登录并清除本地会话`,/未登录/.test(out.meta)&&!out.hasSession,out);
    }
    const writes=rpcCalls.filter(n=>FORBIDDEN_WRITES.includes(n));
    check(`${tag} 全程只读边界：无写类 RPC、无页面异常`,writes.length===0&&errors.length===0,
     {rpcCalls:[...new Set(rpcCalls)],writes,errors});
   }catch(e){
    check(`${tag} 流程异常`,false,Object.assign(safeErr(e),{errors,rpcCalls:[...new Set(rpcCalls)]}));
    try{await shot('failure')}catch(_){}
    if(logged){try{const out=await uiLogout({page,vp});console.log('CLEANUP '+tag+' logout '+JSON.stringify(out))}
     catch(e2){console.log('CLEANUP-FAIL '+tag+' '+JSON.stringify(safeErr(e2)))}}
   }finally{await ctx.close().catch(()=>{})}
  }
 }finally{await browser.close().catch(()=>{})}
 const failed=results.filter(r=>!r.ok);
 const summary={env,startedAt:new Date(t0).toISOString(),elapsedSec:+((Date.now()-t0)/1000).toFixed(1),
  total:results.length,passed:results.length-failed.length,failed:failed.length,results};
 fs.writeFileSync(path.join(OUTDIR,'online-check.json'),JSON.stringify(summary,null,2)+'\n');
 console.log(`\nSUMMARY ${summary.passed}/${summary.total} passed (${summary.elapsedSec}s)`);
 if(failed.length)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e&&e.stack||e);process.exitCode=1});
