// 上海 · 浦江破晓第一阶段浏览器验收：三视口 × 登录/未登录、切图与返回、离线、音频图与旧内容合成回归。
// 桌面 Chrome 视口模拟，非实体手机实测；仅合成账号与受控内存 SDK，无真实云端写入。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/shanghai-stage-one');
const SHOTS=path.join(EV,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,600));};
const shot=async(page,name)=>{const file=path.join(SHOTS,name+'.png');await page.screenshot({path:file});screenshots.push('shots/'+name+'.png')};
const ui=(page,fn,arg)=>page.evaluate(fn,arg);
const homeInfo=page=>ui(page,()=>({course:document.getElementById('courseName').textContent,
 stage:document.getElementById('stage').textContent,distance:document.getElementById('distance').textContent,
 weather:document.getElementById('weatherMode').textContent,label:document.getElementById('accountLabel').textContent,
 overflowX:document.documentElement.scrollWidth>innerWidth+1}));
const modesInfo=page=>ui(page,()=>({open:document.getElementById('modes').open,
 select:document.getElementById('descentSelect').value,details:document.getElementById('descentDetails').textContent,
 desc:document.getElementById('descentDescription').textContent,btn:document.getElementById('descentStart').textContent,
 aria:document.getElementById('forestPreview').parentElement.getAttribute('aria-label'),
 pathLen:(document.getElementById('forestPreview').getAttribute('d')||'').length,
 finish:document.getElementById('forestFinish').getAttribute('cx')+','+document.getElementById('forestFinish').getAttribute('cy'),
 overflowX:document.documentElement.scrollWidth>innerWidth+1}));
const pauseInfo=page=>ui(page,()=>({panel:document.getElementById('panel').open,caption:document.getElementById('caption').textContent,
 result:document.getElementById('result').textContent,resume:!document.getElementById('resume').hidden,
 again:!document.getElementById('again').hidden,exit:!document.getElementById('exit').hidden}));
const VIEWPORTS=[
 {key:'p375',viewport:{width:375,height:667}},
 {key:'l667',viewport:{width:667,height:375}},
 {key:'pc',viewport:{width:1280,height:800}},
 {key:'s320',viewport:{width:320,height:568}},
];
const FORBIDDEN=['save_upload','account_set_username','account_login','submit_result','session_revoke','daily_submit','chapter_reward'];

async function runCombo(browser,vp,loggedIn){
 const tag=`${vp.key}/${loggedIn?'登录':'未登录'}`;
 const env=await H.newPage(browser,{viewport:vp.viewport,loggedIn});
 const {page,errors}=env;
 try{
  const h0=await homeInfo(page);
  check(tag+' 首页加载与账号态',h0.course==='夜港高架'&&h0.label===(loggedIn?'已登录':'账号')&&!h0.overflowX,h0);
  const hitStart=await H.hitInfo(page,'#start');
  check(tag+' 首页开始按钮可点且 ≥44px',hitStart.hit&&hitStart.w>=44&&hitStart.h>=44,hitStart);
  await shot(page,`${tag.replace('/','_')}__home`);

  // 固定图切换 + 天气切换，记录返回基准
  await page.click('#next');
  await page.click('#weather');
  const fixed=await homeInfo(page);
  check(tag+' 固定图切换与天气记录',fixed.course!=='夜港高架'&&fixed.weather!=='动态天气',fixed);

  // 更多赛制与两图切换
  await page.click('#moreTools');await page.click('#moreModes');
  let m=await modesInfo(page);
  check(tag+' 更多赛制默认雾岭预览',m.open&&m.select==='mist-descent'&&/雾岭森林/.test(m.details)&&/4\.63 km/.test(m.details)&&m.pathLen>100,m);
  const hitSel=await H.hitInfo(page,'#descentSelect'),hitClose=await H.hitInfo(page,'#modesClose');
  const modesScroll=await ui(page,()=>{const d=document.getElementById('modes');return {scrollable:d.scrollHeight>d.clientHeight+1,delta:d.scrollHeight-d.clientHeight}});
  await ui(page,()=>{const d=document.getElementById('modes');d.scrollTop=d.scrollHeight});
  const hitBtn=await H.hitInfo(page,'#descentStart');
  await ui(page,()=>{const d=document.getElementById('modes');d.scrollTop=0});
  check(tag+' 选图/开始/关闭按钮命中且 ≥44px',
   hitSel.hit&&hitSel.h>=44&&hitBtn.hit&&hitBtn.h>=44&&hitBtn.inView&&hitClose.hit&&hitClose.h>=44&&!m.overflowX,{hitSel,hitBtn,hitClose,modesScroll});
  await page.selectOption('#descentSelect','shanghai-dawn');
  m=await modesInfo(page);
  check(tag+' 上海预览/距离/文案/按钮/无障碍',m.select==='shanghai-dawn'&&/上海 · 浦江破晓 · 4\.79 km/.test(m.details)&&
   /隧道/.test(m.desc)&&/开始上海/.test(m.btn)&&/上海 · 浦江破晓单程路线预览/.test(m.aria)&&m.pathLen>1000&&m.finish!==',',m);
  await shot(page,`${tag.replace('/','_')}__modes-shanghai`);
  await page.selectOption('#descentSelect','mist-descent');
  m=await modesInfo(page);
  check(tag+' 切回雾岭不串图',m.select==='mist-descent'&&/雾岭森林/.test(m.details)&&/雾岭下行/.test(m.btn)&&m.pathLen>100,m);
  await page.selectOption('#descentSelect','shanghai-dawn');

  // 从固定图进入上海：开赛、暂停、重开、返回
  await page.click('#descentStart');
  let p=await H.probe(page);
  check(tag+' 固定图进入上海：地图与晴天',p.course==='shanghai-dawn'&&p.weather==='clear'&&p.L>4700&&p.L<4900&&p.cars===6,p);
  if(vp.viewport.width<900){
   const touch={};
   for(const id of ['left','right','nitro','brake'])touch[id]=await H.hitInfo(page,'#'+id);
   check(tag+' 驾驶触控按钮命中且 ≥44px',Object.values(touch).every(x=>x.hit&&x.w>=44&&x.h>=44),touch);
  }else{
   const touchHidden=await ui(page,()=>document.getElementById('touch').hidden);
   check(tag+' PC 隐藏触控层并保留键盘驾驶',touchHidden);
  }
  await H.step(page,4);
  await shot(page,`${tag.replace('/','_')}__shanghai-start`);
  await page.keyboard.press('KeyP');
  const pa=await pauseInfo(page);
  check(tag+' 暂停面板与恢复/重开/返回入口',pa.panel&&/比赛已暂停/.test(pa.result)&&pa.resume&&pa.again&&pa.exit,pa);
  await page.click('#again');
  p=await H.probe(page);
  check(tag+' 重开保持上海单程',p.course==='shanghai-dawn'&&p.weather==='clear'&&p.d<50,p);
  await H.step(page,4);await page.keyboard.press('Escape');
  await page.click('#exit');
  const back=await homeInfo(page);
  check(tag+' 从固定图返回：原地图与天气不变',back.course===fixed.course&&back.weather===fixed.weather,{fixed,back});

  // 随机图进入雾岭与上海，检查返回后的地图码和天气
  await page.click('#shuffle');
  await page.click('#weather');
  const rnd=await homeInfo(page);
  const rndWeather=rnd.weather;
  check(tag+' 生成随机图并切换天气',/R[12]-/.test(rnd.stage)&&rnd.stage!==fixed.stage&&rndWeather!=='动态天气',{rnd,rndWeather});
  for(const choice of ['mist-descent','shanghai-dawn']){
   await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect',choice);await page.click('#descentStart');
   p=await H.probe(page);
   check(tag+' 随机图进入 '+choice,p.course===choice&&p.weather==='clear'&&p.cars===6,p);
   await H.step(page,3);await page.keyboard.press('KeyP');await page.click('#exit');
   const backRnd=await homeInfo(page);
   check(tag+' 随机图 '+choice+' 返回后地图与天气不变',backRnd.course===rnd.course&&backRnd.weather===rndWeather&&backRnd.stage===rnd.stage,{rnd,rndWeather,backRnd});
  }

  // 键盘回归
  const beforeKey=(await homeInfo(page)).course;
  await page.keyboard.press('ArrowRight');
  const afterKey=(await homeInfo(page)).course;
  check(tag+' 首页键盘 ArrowRight 选图',beforeKey!==afterKey,{beforeKey,afterKey});
  await page.click('#moreTools');await page.click('#moreModes');await page.keyboard.press('Escape');
  check(tag+' Escape 关闭更多赛制',!(await modesInfo(page)).open);
  const rpcs=await env.rpc();
  check(tag+' 无写类 RPC 与页面异常',
   errors.length===0&&rpcs.filter(x=>FORBIDDEN.includes(x.name)).length===0,{errors,rpcNames:rpcs.map(x=>x.name)});
 }finally{await env.ctx.close()}
}

async function offlineAndFile(browser){
 const tag='离线/file://';
 for(const mode of [{fileUrl:true,offline:true,label:'file://'},{fileUrl:false,offline:true,label:'HTTP 断网'}]){
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,...mode});
  const {page,errors}=env;
  try{
   await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect','shanghai-dawn');await page.click('#descentStart');
   let p=await H.probe(page);
   check(`${tag} ${mode.label} 上海开赛`,p.course==='shanghai-dawn'&&p.weather==='clear',p);
   await H.step(page,4);await page.keyboard.press('KeyP');await page.click('#again');await H.step(page,3);await page.keyboard.press('Escape');await page.click('#exit');
   check(`${tag} ${mode.label} 上海暂停/重开/返回`,(await homeInfo(page)).stage.startsWith('01 / 06'));
   await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect','mist-descent');await page.click('#descentStart');
   p=await H.probe(page);
   check(`${tag} ${mode.label} 雾岭开赛`,p.course==='mist-descent'&&p.weather==='clear',p);
   await H.step(page,3);await page.keyboard.press('KeyP');await page.click('#exit');
   check(`${tag} ${mode.label} 无页面异常`,errors.length===0,errors);
  }finally{await env.ctx.close()}
 }
}

async function audioChecks(browser){
 const tag='音频图';
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
 const {page,errors}=env;
 try{
  // 启用声音（引擎/环境声道）。音频图为程序化 WebAudio，非实体扬声器听感。
  await page.evaluate(()=>{document.getElementById('sound').click()});
  await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect','shanghai-dawn');await page.click('#descentStart');
  await H.step(page,4);
  const atStart=await H.audio(page);
  // 阶段三断言（原断言见 historical：先保留 run1 失败证据）
  // 旧版断言为 restarted.liveSources<=4 且 maxSources<=4；阶段三新增 1 个正弦低频振荡器，
  // 比赛持续声源实为 4 振荡器（核心/转子/低频/对手）+ 1 噪声 buffer（风噪/路噪/漂移复用）。
  // 原 run1（旧断言未改）结果 187/188：仅“重开声源不重复叠加”失败（liveSources=4, maxSources=5）。证据：evidence/audio-upgrade-stage-three/legacy-acceptance-run1/。
  const sustainedOk=s=>{
   const osc=s.live.filter(x=>x.kind==='OscillatorNode');
   const buf=s.live.filter(x=>x.kind==='AudioBufferSourceNode');
   const low=osc.filter(x=>x.type==='sine').find(o=>osc.some(c=>c!==o&&Math.abs(c.freq-2*o.freq)<=Math.max(.8,c.freq*.02)));
   return s.liveSources===5&&s.startedTotal-s.stoppedTotal===5&&osc.length===4&&buf.length===1&&
    (s.liveByKind['buffer']||0)===1&&!!low&&!!s.bodyFilter&&s.maxSources<=6&&
    osc.every(o=>o.channels.includes('motor'))&&buf[0].channels.includes('motor')&&buf[0].channels.includes('world');
  };
  check(tag+' 上海比赛持续声源为 4 振荡器 + 1 噪声 buffer（含半频正弦低频层，共 5）且短音不残留',sustainedOk(atStart),
   {live:atStart.live,by:atStart.liveByKind,body:atStart.bodyFilter,max:atStart.maxSources,started:atStart.startedTotal,stopped:atStart.stoppedTotal});
  await H.step(page,1);
  const riverside=await H.audio(page);
  check(tag+' 上海滨江江风声道生效',riverside.riverGain!==null&&riverside.riverGain>0.005,{atStart,riverside});
  // 隧道中段（0.34~0.44 L）
  await page.evaluate(()=>{window.__OD_SEEK(4791*.39,0,60)});
  await H.step(page,.2);
  const tunnel=await H.audio(page);
  check(tag+' 隧道回声增益提升、江风衰减',tunnel.echoGain!==null&&tunnel.echoGain>0.05&&tunnel.riverGain<0.005,{tunnel});
  // 桥面（>0.67 L）
  const beforeSeam=(await H.audio(page)).seam145;
  await page.evaluate(()=>{window.__OD_SEEK(4791*.72,0,70)});
  await H.step(page,2);
  const bridge=await H.audio(page);
  check(tag+' 桥面接缝短音触发且江风关闭',bridge.seam145>beforeSeam&&bridge.riverGain<0.005,{beforeSeam,bridge});
  // 静音（保留原断言，另验证主增益与声源清理；原状态位于桥面故江风/回声本身为 0）
  await page.evaluate(()=>{document.getElementById('sound').click()});
  await H.step(page,.2);
  const muted=await H.audio(page);
  check(tag+' 静音后环境增益归零、无活动声源',muted.riverGain===0&&muted.echoGain===0&&muted.liveSources===0&&muted.live.length===0&&muted.channels&&muted.channels.master===0&&muted.startedTotal===muted.stoppedTotal,muted);
  await page.evaluate(()=>{document.getElementById('sound').click()});
  await H.step(page,.2);
  const unmuted=await H.audio(page);
  check(tag+' 取消静音后恢复 5 个持续声源且无重复累积',sustainedOk(unmuted)&&unmuted.channels.master>0,{live:unmuted.liveSources,by:unmuted.liveByKind,max:unmuted.maxSources,channels:unmuted.channels});
  // 暂停/重开/退出
  await page.keyboard.press('KeyP');await H.step(page,.2);
  const paused=await H.audio(page);
  check(tag+' 暂停无残留声源',paused.liveSources===0&&paused.live.length===0&&paused.startedTotal===paused.stoppedTotal,paused);
  const restarts=[];
  for(let i=0;i<3;i++){
   await page.click('#again');await H.step(page,3.2);
   const r=await H.audio(page);
   restarts.push(r);
   check(`${tag} 第 ${i+1} 次重开保持 5 个持续声源（4 振荡器+1 buffer）且峰值不增长`,sustainedOk(r)&&r.liveSources===5&&(i===0||r.maxSources<=restarts[0].maxSources),
    {live:r.live,by:r.liveByKind,max:r.maxSources,firstMax:restarts[0].maxSources,started:r.startedTotal,stopped:r.stoppedTotal});
   if(i<2){await page.keyboard.press('KeyP');await H.step(page,.2);const pp=await H.audio(page);if(pp.liveSources!==0)check(`${tag} 第 ${i+1} 次暂停清理声源`,false,pp);}
  }
  await page.keyboard.press('Escape');await page.click('#exit');
  await H.step(page,.2);
  const exited=await H.audio(page);
  check(tag+' 退出返回首页清理比赛声源（仅保留首页环境 buffer）',exited.liveSources===1&&(exited.liveByKind['buffer']||0)===1&&!exited.live.some(o=>o.kind==='OscillatorNode')&&exited.live.every(o=>o.channels.includes('world')),{live:exited.live,by:exited.liveByKind,max:exited.maxSources});
  // 切换雾岭后无上海江风或桥面接缝残留
  const beforeMist=await H.audio(page);
  await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect','mist-descent');await page.click('#descentStart');
  await H.step(page,4);
  const mist=await H.audio(page);
  check(tag+' 切换雾岭后无江风残留与桥面接缝',mist.riverGain===0&&mist.seam145===beforeMist.seam145,{beforeMist,mist});
  check(tag+' 切换雾岭后保持 5 个持续声源且无累积',sustainedOk(mist),{live:mist.live,by:mist.liveByKind,max:mist.maxSources});
  check(tag+' 音频观测无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close()}
}

function syntheticSave(){
 return {
  'nightshift-best-v1':JSON.stringify({'port-clear':{pb:92.5},'bay-rain':{pb:101.2}}),
  'nightshift-progress-v1':JSON.stringify({chapters:[{id:'port-link',stars:2},{id:'bay-time',stars:3}],unlocked:4}),
  'nightshift-garage-v1':JSON.stringify({owned:[0,1,2,3,4,5],selected:2,numbers:[77,99],color:1,flame:2}),
  'nightshift-cup-v1':JSON.stringify({round:1,points:[12,8,5,3,2,1],active:true}),
  'nightshift-r2-v1':JSON.stringify({best:'R2-000LFVQ',time:88.4})
 };
}
async function regressions(browser){
 const tag='合成旧数据回归';
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:true,seedSave:syntheticSave()});
 const {page,errors}=env;
 try{
  const home=await homeInfo(page);
  check(tag+' 旧六图首页起点与登录态',home.course==='夜港高架'&&home.stage.startsWith('01 / 06')&&home.label==='已登录',home);
  // 六图顺序
  const order=[];
  for(let i=0;i<6;i++){order.push((await homeInfo(page)).course);await page.click('#next')}
  check(tag+' 旧六图顺序保持',order.join(',')==='夜港高架,落日海湾,极光冰原,赤岩峡谷,星环天际,熔芯裂谷',order);
  // 赛道册与 R1/R2 地图码
  await page.click('#mapBook');
  const bookFixed=await ui(page,()=>({open:document.getElementById('routes').open,code:document.getElementById('bookCode').textContent,
   rows:document.querySelectorAll('#routeLibrary>*').length}));
  check(tag+' 固定图册显示关卡码',bookFixed.open&&/STAGE 0[1-6]/.test(bookFixed.code)&&bookFixed.rows>0,bookFixed);
  await page.keyboard.press('Escape');
  await page.click('#shuffle');
  await page.click('#mapBook');
  const bookRnd=await ui(page,()=>({open:document.getElementById('routes').open,code:document.getElementById('bookCode').textContent}));
  check(tag+' 随机图册显示 R1/R2 地图码',bookRnd.open&&/R[12]-/.test(bookRnd.code),bookRnd);
  await page.keyboard.press('Escape');
  // 车库与已购/已装备状态
  await page.click('#garageButton');
  const garage=await ui(page,()=>({open:!document.getElementById('garage').hidden,name:document.getElementById('modelName').textContent,
   swatches:document.querySelectorAll('#paintList button,#flameList button').length}));
  check(tag+' 车库展示与色块',garage.open&&garage.name.length>0&&garage.swatches>=8,garage);
  await page.click('#leaveGarage');
  // 生涯
  await page.click('#careerButton');
  const career=await ui(page,()=>({open:document.getElementById('career').open,tabs:document.querySelectorAll('#careerTabs button').length}));
  check(tag+' 生涯面板',career.open&&career.tabs>=3,career);
  await page.keyboard.press('Escape');
  // 单圈计时与旧规则
  await page.click('#moreTools');
  await page.click('#legacyTrial');
  let p=await H.probe(page);
  check(tag+' 经典规则计时入口',p.trial===true&&p.cars===1,p);
  await H.step(page,1);await page.keyboard.press('KeyP');await page.click('#exit');
  // 锦标赛
  await page.click('#cupButton');
  const cup=await ui(page,()=>({open:document.getElementById('series').open,race:document.getElementById('cupRace').textContent}));
  check(tag+' 杯赛面板与续赛',cup.open&&cup.race.length>0,cup);
  await page.click('#cupQuit');
  // 每日挑战
  await page.click('#dailyButton');
  const daily=await ui(page,()=>({open:document.getElementById('daily').open,code:document.getElementById('dailyCode').textContent,
   consent:!document.getElementById('dailyGhostConsentWrap').hidden}));
  check(tag+' 每日挑战与公开影子授权',daily.open&&/R1-000LFVQ/.test(daily.code)&&daily.consent,daily);
  await page.click('#dailyClose');
  // 账号云存档界面
  await page.click('#accountButton');
  const acct=await ui(page,()=>({open:document.getElementById('account').open,
   logged:!document.getElementById('accountLoggedIn').hidden,
   meta:document.getElementById('accountMeta').textContent,
   sync:!document.getElementById('acSyncPair').hidden&&!document.getElementById('acSyncChoice').hidden}));
  check(tag+' 云存档界面与合成账号',acct.open&&acct.logged&&/10007/.test(acct.meta)&&acct.sync,acct);
  await page.click('#accountClose');
  const rpcs=await env.rpc();
  check(tag+' 无写类 RPC 与页面异常',errors.length===0&&rpcs.filter(x=>FORBIDDEN.includes(x.name)).length===0,{errors,rpcNames:rpcs.map(x=>x.name)});
 }finally{await env.ctx.close()}
}

(async()=>{
 const t0=Date.now();
 const browser=await H.launch();
 try{
  const ver=await browser.version();
  console.log('环境: 桌面 Chrome '+ver+' headless + SwiftShader WebGL2；视口模拟非实体手机；合成账号 10007 / SHTestDriver + 内存 SDK');
  const sections=[['视口组合',()=>runCombo(browser,VIEWPORTS[0],false)]];
  for(const vp of VIEWPORTS)for(const loggedIn of [false,true]){
   try{await runCombo(browser,vp,loggedIn)}catch(e){check(`${vp.key}/${loggedIn?'登录':'未登录'} 段落执行`,false,String(e&&e.stack||e))}
  }
  for(const [name,fn] of [['离线/file://',offlineAndFile],['音频图',audioChecks],['合成旧数据回归',regressions]]){
   try{await fn(browser)}catch(e){check(name+' 段落执行',false,String(e&&e.stack||e))}
  }
 }finally{await browser.close()}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  browser:'desktop Chrome headless + SwiftShader WebGL2 (viewport simulation, not physical phone)',
  htmlBytes:H.BASE_HTML.length,results,screenshots};
 fs.writeFileSync(path.join(EV,'acceptance.json'),JSON.stringify(report,null,2));
 const lines=results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900)));
 lines.push('','SUMMARY '+passed+'/'+results.length+' passed, '+report.failed+' failed, '+(report.elapsedMs/1000).toFixed(1)+'s');
 fs.writeFileSync(path.join(EV,'acceptance.log'),lines.join('\n')+'\n');
 console.log(lines[lines.length-1]);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
