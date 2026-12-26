// 第四阶段「阿勒泰 · 雪林穿越」桌面 Chrome 视口模拟验收。
// 覆盖竖屏/横屏/PC × 登录/未登录（合成 10007/H6FBx8 + 隔离存储/内存 SDK），不访问真实云端、不写线上。
// 记录选图/预览/切换/开始/暂停/重开/返回、完整驾驶至终点、冰面/连续弯/视野/木屋/性能/可读性、旧图与存档回归。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/altay-snowforest-stage-four/browser');
const SHOTS=path.join(EV,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[],data={};
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,900));};
const shot=async(page,name)=>{const f=path.join(SHOTS,name+'.png');await page.screenshot({path:f});screenshots.push('shots/'+name+'.png');return f;};
const VIEWPORTS=[
 {key:'p375',name:'竖屏375x667',viewport:{width:375,height:667}},
 {key:'l667',name:'横屏667x375',viewport:{width:667,height:375}},
 {key:'pc',name:'PC1280x800',viewport:{width:1280,height:800}},
];
const DESCENTS=['mist-descent','shanghai-dawn','altay-snowforest'];
const SYNTH_SDK=H.SDK_HEADER.replace("return{data:{uid:1,account_no:10007,username:'SHTestDriver',signature:'合成账号'}};","return{data:{status:'OK',token:'synthetic-test-token',account_no:10007,username:'SHTestDriver',signature:'合成账号'}};");
const FORBIDDEN=['save_upload','account_set_username','account_create','account_set_password','submit_result','submit_result_with_ghost','daily_submit','chapter_reward','claim_entry','recovery_reset'];
const ALLOWED_RPC=['account_login_identity','save_download','session_revoke'];
const close=(a,b,t=.003)=>typeof a==='number'&&Math.abs(a-b)<=t;
const chOk=s=>!!s&&!!s.channels&&[['master',.576],['music',.4],['motor',.8],['world',.6],['ui',.6]].every(([k,v])=>close(s.channels[k],v));
const sustained5=s=>s.liveSources===5&&s.startedTotal-s.stoppedTotal===5&&s.live.filter(x=>x.kind==='OscillatorNode').length===4&&s.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&!!s.bodyFilter&&!!s.subToBody;

async function act(page,vp,sel){
 const l=page.locator(sel);await l.scrollIntoViewIfNeeded({timeout:8000});
 if(vp.key!=='pc')await l.tap({timeout:8000});else await l.click({timeout:8000});
 await page.waitForTimeout(80);
}
async function toggleMore(page,vp,sel){
 if(sel==='#moreModes')await page.evaluate(()=>{const m=document.getElementById('modes');if(m.open)m.close()});
 await act(page,vp,sel);
}
async function hitInfo(page,sel){
 return page.evaluate(s=>{const e=document.querySelector(s);if(!e||e.hidden)return {hit:false};
  const r=e.getBoundingClientRect(),top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {hit:!!top&&(top===e||e.contains(top)),w:Math.round(r.width),h:Math.round(r.height),
   inView:r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.left>=-1};},sel);
}
async function dialogOk(page,sel){
 return page.evaluate(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();
  return {open:e.open,inView:r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1,
   scrollX:e.scrollWidth<=e.clientWidth+1,docOverflowX:document.documentElement.scrollWidth<=innerWidth+1};},sel);
}
async function uiLogin(page,vp){
 await act(page,vp,'#accountButton');
 await page.waitForFunction(()=>document.getElementById('account').open,null,{timeout:8000});
 await page.selectOption('#acLoginType','ACCOUNT_NO');
 await page.fill('#acIdentity','10007');
 await page.fill('#acCode','H6FBx8');
 await act(page,vp,'#acLogin');
 await page.waitForFunction(()=>document.getElementById('accountMeta').textContent.startsWith('已登录'),null,{timeout:10000});
 const out=await page.evaluate(()=>({meta:document.getElementById('accountMeta').textContent,label:document.getElementById('accountLabel').textContent,
  myNo:document.getElementById('acMyNo').textContent,session:!!localStorage.getItem('nightshift-account-session')}));
 await act(page,vp,'#accountClose');
 return out;
}
async function uiLogout(page,vp){
 await act(page,vp,'#accountButton');
 await page.waitForFunction(()=>document.getElementById('account').open,null,{timeout:8000});
 await act(page,vp,'#acLogout');
 await page.waitForFunction(()=>document.getElementById('accountMeta').textContent.startsWith('未登录')&&!localStorage.getItem('nightshift-account-session'),null,{timeout:10000});
 const out=await page.evaluate(()=>({meta:document.getElementById('accountMeta').textContent,label:document.getElementById('accountLabel').textContent,session:!!localStorage.getItem('nightshift-account-session')}));
 await act(page,vp,'#accountClose');
 return out;
}
async function openModes(page,vp){
 await toggleMore(page,vp,'#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:8000});
}
async function chooseDescent(page,vp,choice){
 await openModes(page,vp);
 await page.selectOption('#descentSelect',choice);
 await page.waitForTimeout(90);
 return page.evaluate(()=>({value:document.getElementById('descentSelect').value,
  details:document.getElementById('descentDetails').textContent.trim(),
  desc:document.getElementById('descentDescription').textContent.trim(),
  btn:document.getElementById('descentStart').textContent.trim(),
  path:document.getElementById('forestPreview').getAttribute('d')||'',
  aria:document.getElementById('forestPreview').parentElement.getAttribute('aria-label')||''}));
}
async function startDescent(page,vp,choice){
 const m=await chooseDescent(page,vp,choice);
 const hits={select:await hitInfo(page,'#descentSelect'),start:await hitInfo(page,'#descentStart'),close:await hitInfo(page,'#modesClose')};
 const dlg=await dialogOk(page,'#modes');
 await act(page,vp,'#descentStart');
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
 await H.step(page,4.6);await page.waitForTimeout(80);
 return {m,hits,dlg,p:await H.probe(page)};
}
async function pause(page,vp){
 await act(page,vp,'#pause');
 await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:8000});
 await page.waitForTimeout(80);
}
async function resume(page,vp){
 await act(page,vp,'#resume');
 await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:8000});
 await page.waitForTimeout(80);
}
async function exitHome(page,vp){
 if(await page.evaluate(()=>document.getElementById('home').hidden)){
  if(!(await page.evaluate(()=>document.getElementById('panel').open)))await pause(page,vp);
  await act(page,vp,'#exit');
  await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:10000});
  await page.waitForTimeout(100);
 }
}
async function renderAt(page,d,v=72){
 await page.evaluate(({d,v})=>{window.__OD_SEEK(d,0,v);window.__OD_STEP(.05);window.__OD_RENDER();window.__OD_TELEMETRY();},{d,v});
 await page.waitForTimeout(70);
}
async function pixStats(page,file){
 const buf=fs.readFileSync(file);
 return page.evaluate(async b64=>{
  const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
  const c=document.createElement('canvas');c.width=160;c.height=90;const g=c.getContext('2d');g.drawImage(img,0,0,160,90);
  const d=g.getImageData(0,0,160,90).data;const colors=new Set();let bright=0;
  for(let i=0;i<d.length;i+=4){const lum=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];if(lum>14)bright++;colors.add((d[i]>>4)<<8|(d[i+1]>>4)<<4|(d[i+2]>>4));}
  return {brightRatio:+(bright/(160*90)).toFixed(3),colors:colors.size};
 },buf.toString('base64'));
}
async function frameSample(page,ms){
 await page.evaluate(()=>{window.__TRACE__.frames=[];window.__TRACE__.recordFrames=true});
 await page.waitForTimeout(ms);
 const st=await H.frames(page);
 await page.evaluate(()=>{window.__TRACE__.recordFrames=false});
 return st;
}

async function runCombo(browser,vp,loggedIn){
 const tag=`${vp.key}/${loggedIn?'登录':'未登录'}`;
 const env=await H.newPage(browser,{viewport:vp.viewport,loggedIn:false,sdkHeader:SYNTH_SDK,seedSave:{'nightshift-daily-player':`ALTAY_S4_${vp.key.toUpperCase()}_${loggedIn?'IN':'OUT'}`}});
 const {page,errors}=env;
 try{
  const home=await page.evaluate(()=>({
   sdk:!!window.WorkBuddyCloud,course:document.getElementById('courseName').textContent.trim(),
   label:document.getElementById('accountLabel').textContent.trim(),
   steps:document.querySelectorAll('#steps i').length,
   overflowX:document.documentElement.scrollWidth>innerWidth+1,
  }));
  const hModes=await hitInfo(page,'#moreModes'),hAccount=await hitInfo(page,'#accountButton');
  check(`${tag} 首页：SDK 就绪、夜港高架、六图视图、入口可达、无横向溢出`,
   home.sdk&&home.course==='夜港高架'&&home.label==='账号'&&home.steps===6&&!home.overflowX&&hModes.hit&&hModes.h>=44&&hAccount.hit&&hAccount.h>=44,
   {home,hModes,hAccount});
  let login=null;
  if(loggedIn){
   login=await uiLogin(page,vp);
   check(`${tag} 测试账号 10007/H6FBx8 合成登录：显示已登录/编号 10007`,
    login.meta.startsWith('已登录')&&login.meta.includes('编号 10007')&&login.myNo==='10007'&&login.session,login);
  }

  await toggleMore(page,vp,'#moreTools');
  await act(page,vp,'#sound');
  await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
  const aHome=await H.audio(page);
  check(`${tag} 用户手势开启声音：默认五路增益与首页 1 个 ambience`,chOk(aHome)&&aHome.liveSources===1&&aHome.liveByKind.buffer===1,
   {channels:aHome.channels,live:aHome.live});

  // 更多赛制：三条单程与预览切换
  await openModes(page,vp);
  const opts=await page.evaluate(()=>[...document.querySelectorAll('#descentSelect option')].map(o=>({value:o.value,text:o.textContent.trim()})));
  check(`${tag} 单程选项顺序：雾岭、上海、阿勒泰`,
   opts.length===3&&opts[0].value==='mist-descent'&&opts[1].value==='shanghai-dawn'&&opts[2].value==='altay-snowforest'&&opts[2].text==='阿勒泰 · 雪林穿越',opts);
  await page.selectOption('#descentSelect','altay-snowforest');await page.waitForTimeout(90);
  const altai=await page.evaluate(()=>({details:document.getElementById('descentDetails').textContent.trim(),
   desc:document.getElementById('descentDescription').textContent.trim(),btn:document.getElementById('descentStart').textContent.trim(),
   path:document.getElementById('forestPreview').getAttribute('d')||'',aria:document.getElementById('forestPreview').parentElement.getAttribute('aria-label')||''}));
  const hits={select:await hitInfo(page,'#descentSelect'),start:await hitInfo(page,'#descentStart'),close:await hitInfo(page,'#modesClose')};
  const dlg=await dialogOk(page,'#modes');
  await shot(page,`${tag.replace('/','_')}-modes-altay`);
  check(`${tag} 阿勒泰选图/预览/说明/按钮/可达性与面板布局`,
   /阿勒泰 · 雪林穿越 · 4\.83 km · 约 1 分钟/.test(altai.details)&&
   /雪林连续弯道/.test(altai.desc)&&/冰面/.test(altai.desc)&&altai.btn==='开始阿勒泰 · 雪林穿越'&&
   altai.path.length>500&&!/Z$/i.test(altai.path)&&/阿勒泰 · 雪林穿越单程路线预览/.test(altai.aria)&&
   hits.select.hit&&hits.start.hit&&hits.start.h>=44&&hits.close.hit&&dlg.open&&dlg.inView&&dlg.scrollX&&dlg.docOverflowX,
   {altai,hits,dlg});
  // 与上海/雾岭切换后预览与描述互不串扰
  const sh=await chooseDescent(page,vp,'shanghai-dawn');
  const mist=await chooseDescent(page,vp,'mist-descent');
  const altai2=await chooseDescent(page,vp,'altay-snowforest');
  check(`${tag} 阿勒泰↔上海↔雾岭切换：里程/说明/按钮/预览各自更新不串扰`,
   /4\.79 km/.test(sh.details)&&/沿江穿过隧道/.test(sh.desc)&&sh.btn==='开始上海 · 浦江破晓'&&
   /4\.63 km/.test(mist.details)&&/观测站驶向湖畔/.test(mist.desc)&&mist.btn==='开始雾岭下行'&&
   /4\.83 km/.test(altai2.details)&&altai2.path===altai.path&&sh.path!==altai.path&&mist.path!==altai.path,
   {sh,mist,altai2});

  // 开始阿勒泰 / 暂停 / 继续 / 重开 / 返回
  const st=await startDescent(page,vp,'altay-snowforest');
  let p=st.p,a=await H.audio(page);
  check(`${tag} 阿勒泰开赛：地图/天气/6 车/12 弯/4830m/5 持续声源`,
   p.phase==='race'&&p.course==='altay-snowforest'&&p.weather==='snow'&&p.deck===2&&p.cars===6&&p.L===4830&&p.bendCount===12&&
   sustained5(a)&&chOk(a),{phase:p.phase,course:p.course,weather:p.weather,deck:p.deck,cars:p.cars,L:p.L,bends:p.bendCount,live:a.liveSources,channels:a.channels});
  await shot(page,`${tag.replace('/','_')}-start`);
  await pause(page,vp);
  let aP=await H.audio(page);
  check(`${tag} 阿勒泰暂停：声源清零且暂停面板入口可达`,
   aP.liveSources===0&&aP.startedTotal===aP.stoppedTotal&&(await hitInfo(page,'#resume')).hit&&(await hitInfo(page,'#again')).hit,
   {live:aP.liveSources,started:aP.startedTotal,stopped:aP.stoppedTotal});
  await resume(page,vp);
  await H.step(page,.2);await page.waitForTimeout(60);
  check(`${tag} 阿勒泰继续：恢复 5 持续声源且不累积`,sustained5(await H.audio(page)),{live:(await H.audio(page)).liveSources});
  await pause(page,vp);
  await act(page,vp,'#again');
  await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:8000});
  await H.step(page,4.6);await page.waitForTimeout(80);
  p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 阿勒泰重开：回到起点、6 车、5 持续声源不倍增`,
   p.phase==='race'&&p.course==='altay-snowforest'&&p.d<60&&p.cars===6&&sustained5(a)&&a.maxSources<=6,
   {phase:p.phase,d:+p.d.toFixed(1),cars:p.cars,live:a.liveSources,by:a.liveByKind,max:a.maxSources});
  await exitHome(page,vp);
  p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 返回首页：恢复夜港高架且无比赛声源残留`,
   p.phase==='home'&&p.course==='port'&&p.weather==='clear'&&a.liveSources===1&&a.liveByKind.buffer===1&&!a.live.some(x=>x.kind==='OscillatorNode'),
   {phase:p.phase,course:p.course,weather:p.weather,live:a.live});

  // 视觉/冰面/木屋/性能采样（真实渲染帧）
  const entry=await startDescent(page,vp,'altay-snowforest');
  const perf=[];
  for(const [name,d] of [['start',60],['bend1',620],['ice1',1450],['bend3',2250],['ice2',3000],['cabins',4300]]){
   await renderAt(page,d,72);
   const f=await shot(page,`${tag.replace('/','_')}-${name}`);
   const pix=await pixStats(page,f);
   const frame=await frameSample(page,650);
   perf.push({name,d,pix,frames:frame.n,median:frame.median,p95:frame.p95,glErrors:frame.glErrors,contextLost:frame.contextLost});
   check(`${tag} ${name}（d=${d}m）画面非空白且 WebGL 无错误`,
    pix.brightRatio>0.12&&pix.colors>24&&frame.glErrors.every(x=>x===0)&&frame.contextLost===0,
    {pix,frames:frame.n,median:frame.median,glErrors:frame.glErrors,contextLost:frame.contextLost});
  }
  const iceA=await H.audio(page);
  await renderAt(page,1450,72);
  const ice1Audio=await H.audio(page);
  const tire=ice1Audio.worldBranches.find(b=>b.filterType==='bandpass'&&b.filterQ!==null&&Math.abs(b.filterQ-.8)<.04&&Math.abs(b.filterFreq-(2300+72/98*450))<90);
  check(`${tag} 冰面分段：deck2 压雪/冰面轮胎频段与冰面接缝提示存在`,
   !!tire&&ice1Audio.seam145!==undefined&&sustained5(ice1Audio),{tire,seam145:ice1Audio.seam145,live:ice1Audio.liveSources});
  data[tag]={perf,iceAudio:{tire,seam145:ice1Audio.seam145,seam175:ice1Audio.seam175},frames:iceA.frames};

  // 完整驾驶至终点（固定无输入物理仿真，非真人驾驶手感）；先重开确保计时与起点一致
  await pause(page,vp);
  await act(page,vp,'#again');
  await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:8000});
  await H.step(page,4.6);
  const tDrive=Date.now();
  let driveP=null,steps=0,maxAbsX=0;
  for(let i=0;i<80;i++){
   driveP=await H.step(page,1);steps++;
   maxAbsX=Math.max(maxAbsX,Math.abs(driveP.x));
   if(driveP.phase==='finish')break;
  }
  const driveMs=Date.now()-tDrive;
  const finishUi=await page.evaluate(()=>({again:!document.getElementById('again').hidden,exit:!document.getElementById('exit').hidden,notice:document.getElementById('notice').textContent}));
  await shot(page,`${tag.replace('/','_')}-finish`);
  check(`${tag} 完整驾驶阿勒泰至终点：phase=finish、用时约 62s、未飞出赛道、结果与重试/退出入口可见`,
   driveP.phase==='finish'&&driveP.finish>55&&driveP.finish<75&&driveP.d>=4830&&maxAbsX<12&&finishUi.again&&finishUi.exit&&/完成/.test(finishUi.notice),
   {phase:driveP.phase,finish:+driveP.finish.toFixed(2),d:Math.round(driveP.d),maxAbsX:+maxAbsX.toFixed(2),steps,driveMs,finishUi});
  await act(page,vp,'#again');
  await H.step(page,4.6);await page.waitForTimeout(80);
  p=await H.probe(page);
  check(`${tag} 终点重试：重新回到阿勒泰起点且 6 车阵型恢复`,
   p.phase==='race'&&p.course==='altay-snowforest'&&p.d<60&&p.cars===6,{phase:p.phase,course:p.course,d:+p.d.toFixed(1),cars:p.cars});
  await exitHome(page,vp);

  if(loggedIn){
   const out=await uiLogout(page,vp);
   check(`${tag} 界面退出并清除临时会话`,/未登录/.test(out.meta)&&!out.session,out);
  }
  const rpc=await env.rpc(),writes=rpc.filter(r=>FORBIDDEN.includes(r.name)),names=[...new Set(rpc.map(r=>r.name))];
  check(`${tag} 全程只读边界：仅合成登录/存档读取/退出会话、无写类 RPC、无页面异常`,writes.length===0&&names.every(n=>ALLOWED_RPC.includes(n))&&errors.length===0,{rpc:names,writes,errors});
 }finally{await env.ctx.close();}
}

(async()=>{
 const t0=Date.now();const browser=await H.launch();
 data.env={browser:'desktop Chrome '+await browser.version()+' headless + Playwright viewport simulation (not physical phone)',
  rootHtmlSha256:require('crypto').createHash('sha256').update(H.BASE_HTML).digest('hex'),
  account:'合成 10007 / H6FBx8（内存 SDK），隔离 localStorage，不访问真实云端'};
 try{
  for(const vp of VIEWPORTS)for(const loggedIn of [false,true])await runCombo(browser,vp,loggedIn);
 }finally{await browser.close();}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,env:data.env,results,screenshots,data};
 fs.writeFileSync(path.join(EV,'altay-browser.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(EV,'altay-browser.log'),results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail)).join('\n')+`\n\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)\n`);
 console.log(`\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e&&e.stack||e);process.exitCode=1;});
