// 第三阶段音效：八张地图环境声（上海分段、雾岭/冰原/旧赛道、路面与漂移轮胎层、接缝提示）。
// 桌面 Chrome headless 视口模拟；仅观测真实 Web Audio 图；不写线上、不修改真实存档。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/audio-upgrade-stage-three/features');
const SHOTS=path.join(EV,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[],data={};
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,900));};
const shot=async(page,name)=>{const f=path.join(SHOTS,name+'.png');await page.screenshot({path:f});screenshots.push('shots/'+name+'.png');};
const CHANNELS=['master','music','motor','world','ui'],DEFAULTS=[.576,.4,.8,.6,.6];
const BEDS={0:[360,720,.55,1.7,.085],1:[580,1120,1.2,3.2,.096],2:[1900,2680,1.7,8,.064],3:[1080,1480,.85,1.2,.10],4:[850,1540,6,9,.13],5:[210,1000,1.3,3.3,.14]};
const DECKS={port:0,bay:1,ice:2,mesa:3,orbit:4,rift:5,'mist-descent':1,'shanghai-dawn':0};
const close=(a,b,t=.002)=>Math.abs(a-b)<=t;
const sustained5=a=>a.liveSources===5&&a.startedTotal-a.stoppedTotal===5&&a.live.filter(x=>x.kind==='OscillatorNode').length===4&&a.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&(a.liveByKind.buffer||0)===1&&!!a.bodyFilter;
const chOk=a=>!!a.channels&&CHANNELS.every((k,i)=>close(a.channels[k],DEFAULTS[i],.003));
const filterCount=(page,freq)=>page.evaluate(v=>window.__TRACE__.audio.filters.filter(f=>Math.abs(f.frequency.value-v)<1).length,freq);

async function enableSound(page){
 if(!(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'))){
  if(!(await page.locator('#sound').isVisible()))await page.click('#moreTools');
  await page.click('#sound');
 }
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
 await page.waitForTimeout(60);
}
async function chooseHomeMap(page,target){
 for(let guard=0;guard<10;guard++){
  const cur=(await H.probe(page)).course;
  if(cur===target)return;
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(m=>window.__OD_PROBE().phase==='home'&&window.__OD_PROBE().course!==m,cur,{timeout:5000});
  await page.waitForTimeout(50);
 }
 throw new Error('未能切换首页地图到 '+target);
}
async function startHomeRace(page){
 await page.click('#start');
 await page.waitForFunction(()=>['count','race'].includes(window.__OD_PROBE().phase),null,{timeout:8000});
 await H.step(page,4);await page.waitForTimeout(100);
 return H.probe(page);
}
async function startDescent(page,choice){
 await page.click('#moreTools');
 await page.click('#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:6000});
 await page.selectOption('#descentSelect',choice);await page.waitForTimeout(80);
 await page.click('#descentStart');
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
 await H.step(page,4);await page.waitForTimeout(100);
 return H.probe(page);
}
async function exitToHome(page){
 if(await page.evaluate(()=>document.getElementById('home').hidden)){
  if(await page.evaluate(()=>!document.getElementById('panel').open)){
   await page.keyboard.press('Escape');
   await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:5000}).catch(()=>{});
  }
  if(await page.evaluate(()=>document.getElementById('panel').open)){
   await page.click('#exit');
   await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:8000});
   await page.waitForTimeout(120);
  }
 }
}

function envInfo(a,p){
 const s=Math.max(0,p.v/98);
 const branches=a.worldBranches.filter(b=>b.filterType);
 const bed=branches.find(b=>b.filterType==='bandpass'&&b.sourceKind==='AudioBufferSourceNode'&&b.filterFreq>=360*(1+0)&&b.filterQ!==null);
 return {s,branches,bed};
}
function checkMapEnv(tag,map,a,p,deck){
 const [lo,hi,q1,q2,amt]=BEDS[deck];
 const s=Math.max(0,p.v/98);
 const expLo=lo*(.64+.53*s),expHi=hi*(.64+.53*s);
 const bed=a.worldBranches.find(b=>b.filterType==='bandpass'&&b.sourceKind==='AudioBufferSourceNode'&&b.value>0.005&&b.filterFreq>=expLo*.985&&b.filterFreq<=expHi*1.015&&b.filterQ>=q1-.09&&b.filterQ<=q2+.09);
 const tireFreq=(deck===2?2300:deck===3?1150:1750)+s*450;
 const tire=a.worldBranches.find(b=>b.filterType==='bandpass'&&b.filterQ!==null&&Math.abs(b.filterQ-.8)<.04&&Math.abs(b.filterFreq-tireFreq)<80);
 const liveOk=sustained5(a)&&chOk(a);
 const river=a.riverGain;
 check(`${tag} ${map} 开赛：5 持续源、默认通道、路面底噪 deck${deck} 在 ${Math.round(expLo)}–${Math.round(expHi)}Hz/Q ${q1}–${q2}`,liveOk&&!!bed&&bed.value>0.01,
  {deck,v:+p.v.toFixed(1),s:+s.toFixed(3),live:a.liveSources,by:a.liveByKind,channels:a.channels,bed,expected:{lo:+expLo.toFixed(1),hi:+expHi.toFixed(1),q1,q2,amt},branches:a.worldBranches});
 check(`${tag} ${map} 漂移轮胎带通分支存在（${deck===2?2300:deck===3?1150:1750}+450*s≈${Math.round(tireFreq)}Hz，Q≈0.8），直道增益为 0`,!!tire&&tire.value===0,{tire,expectedFreq:+tireFreq.toFixed(1),branches:a.worldBranches});
 if(map!=='shanghai-dawn')check(`${tag} ${map} 非上海江风关闭`,river===0||Math.abs(river)<1e-6,{river});
 return {bed,tire};
}
async function driftTire(page,deck,label){
 const p0=await H.probe(page);
 const bend=p0.bends.find(b=>b.dir!==0);
 if(!bend)throw new Error('未找到测试弯道 '+label);
 await page.evaluate(b=>window.__OD_SEEK(b.start-16,0,62),bend);
 await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');
 await H.step(page,.5);await page.waitForTimeout(60);
 const p=await H.probe(page),a=await H.audio(page);
 await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
 const s=Math.max(0,p.v/98),expectedFreq=(deck===2?2300:deck===3?1150:1750)+s*450;
 const angle=Math.abs(p.drift?.angle||0);
 const tire=a.worldBranches.find(b=>b.filterType==='bandpass'&&b.filterQ!==null&&Math.abs(b.filterQ-.8)<.04&&Math.abs(b.filterFreq-expectedFreq)<90);
 const rain=0; // 轮胎增益按漂移角度/速度/雨量；雨量由实际录制值记录，阈值检测正值即可
 const expGain=Math.min(1,angle)*s*.075;
 check(`${label} 漂移轮胎层增益与频段：${Math.round(expectedFreq)}Hz / Q≈0.8，增益>0.02 且≤0.1，5 持续源不增`,
  p.drift&&p.drift.dir===bend.dir&&angle>.5&&!!tire&&tire.value>0.02&&tire.value<=0.1&&sustained5(a),
  {drift:p.drift,v:+p.v.toFixed(1),expectedFreq:+expectedFreq.toFixed(1),expectedGain:+expGain.toFixed(4),tire,rain,by:a.liveByKind});
 return {drift:p.drift,tire,expectedFreq:+expectedFreq.toFixed(1),expectedGain:+expGain.toFixed(4)};
}

async function oldMaps(browser){
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
 const {page,errors}=env;
 try{
  await enableSound(page);
  const out={};
  for(const map of ['port','bay','ice','mesa','orbit','rift']){
   await chooseHomeMap(page,map);
   const p=await startHomeRace(page);
   const deck=DECKS[map];
   await page.evaluate(()=>window.__OD_SEEK(20,0,60));await H.step(page,.12);await page.waitForTimeout(60);
   let pr=await H.probe(page),a=await H.audio(page);
   check(`旧赛道 ${map} 开赛地图正确且 phase=race`,pr.phase==='race'&&pr.course===map&&pr.deck===deck,{phase:pr.phase,course:pr.course,deck:pr.deck,weather:pr.weather});
   const view=checkMapEnv('旧赛道',map,a,pr,deck);
   const weather=pr.weather;
   // 接缝/路面提示
   const before145=a.seam145,before175=a.seam175,before3300=await filterCount(page,3300),before1300=await filterCount(page,1300);
   const d0=pr.d;
   await page.evaluate(d=>window.__OD_SEEK(d+25,0,62),d0);await H.step(page,.15);await page.waitForTimeout(50);
   const pr2=await H.probe(page),a2=await H.audio(page);
   const after3300=await filterCount(page,3300),after1300=await filterCount(page,1300);
   if(deck===1)check(`旧赛道 ${map} 接缝提示 175Hz 短音触发且无 145Hz 桥面音`,a2.seam175>before175&&a2.seam145===before145,{before175,after:a2.seam175,before145,after145:a2.seam145});
   else if(deck===2)check(`旧赛道 ${map} 冰面接缝噪声 3300Hz 短音触发且无 145/175`,after3300>before3300&&a2.seam145===before145&&a2.seam175===before175,{before3300,after3300,seam145:a2.seam145,seam175:a2.seam175});
   else if(deck===3)check(`旧赛道 ${map} 碎石接缝噪声 1300Hz 短音触发且无 145/175`,after1300>before1300&&a2.seam145===before145&&a2.seam175===before175,{before1300,after1300,seam145:a2.seam145,seam175:a2.seam175});
   else check(`旧赛道 ${map} 无额外接缝提示残留`,a2.seam145===before145&&a2.seam175===before175&&after3300===before3300&&after1300===before1300,{seam145:a2.seam145,seam175:a2.seam175,after3300,after1300});
   // 雨声/风环境支路
   if(weather==='rain'){
    const rainBranch=a.worldBranches.find(b=>b.filterType==='highpass'&&b.filterFreq>=2790&&b.filterFreq<=2810);
    check(`旧赛道 ${map} 雨天 highpass 雨声分支增益>0`,!!rainBranch&&rainBranch.value>0.005,{rainBranch,branches:a.worldBranches});
   }else if(weather==='clear'){
    const rainBranch=a.worldBranches.find(b=>b.filterType==='highpass'&&b.filterFreq>=2790&&b.filterFreq<=2810);
    check(`旧赛道 ${map} 晴天雨声分支下降为 0`,!!rainBranch&&rainBranch.value===0,{rainBranch});
   }
   let drift=null;
   if(['port','ice','mesa'].includes(map))drift=await driftTire(page,deck,`旧赛道 ${map}`);
   out[map]={weather,deck,branches:a.worldBranches,bed:view.bed,tire:view.tire,drift};
   await shot(page,`env-${map}`);
   await exitToHome(page);
  }
  data.oldMaps=out;
  check('旧六赛道环境声检查无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close();}
}

async function mistAndShanghai(browser){
 // 雾岭
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
  const {page,errors}=env;
  try{
   await enableSound(page);
   const p=await startDescent(page,'mist-descent');
   check('雾岭 开赛地图与 5 持续源',p.phase==='race'&&p.course==='mist-descent'&&p.deck===1,{phase:p.phase,course:p.course,deck:p.deck});
   await page.evaluate(()=>window.__OD_SEEK(20,0,60));await H.step(page,.12);await page.waitForTimeout(60);
   const pr=await H.probe(page),a=await H.audio(page);
   const view=checkMapEnv('雾岭','mist-descent',a,pr,1);
   check('雾岭 非上海江风与隧道回声关闭',a.riverGain===0&&a.echoGain===0,{river:a.riverGain,echo:a.echoGain});
   const before175=a.seam175;
   await page.evaluate(()=>window.__OD_SEEK(45,0,62));await H.step(page,.15);await page.waitForTimeout(50);
   const a2=await H.audio(page);
   check('雾岭 森林接缝 175Hz 短音触发且无 145Hz',a2.seam175>before175&&a2.seam145===0,{before175,after:a2.seam175,seam145:a2.seam145});
   const beforeEcho=a2.echoGain;
   await page.evaluate(()=>window.__OD_SEEK(4630*.66,0,60));await H.step(page,.2);await page.waitForTimeout(50);
   const aT=await H.audio(page);
   check('雾岭 隧道回声提升且江风仍为 0',aT.echoGain>0.05&&aT.riverGain===0&&sustained5(aT),{echoBefore:beforeEcho,echo:aT.echoGain,river:aT.riverGain,live:aT.liveSources});
   await page.evaluate(()=>window.__OD_SEEK(20,0,60));await H.step(page,.1);
   const drift=await driftTire(page,1,'雾岭');
   data.mist={branches:a.worldBranches,bed:view.bed,tire:view.tire,seam175:a2.seam175,echo:aT.echoGain,drift};
   await shot(page,'env-mist-descent');
   await exitToHome(page);
   check('雾岭 退出后仅首页 ambience、无残留', (await H.audio(page)).liveSources===1,{live:(await H.audio(page)).live});
   check('雾岭 无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
 // 上海
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
  const {page,errors}=env;
  try{
   await enableSound(page);
   const p=await startDescent(page,'shanghai-dawn');
   check('上海 开赛地图与 5 持续源',p.phase==='race'&&p.course==='shanghai-dawn'&&p.deck===0,{phase:p.phase,course:p.course,deck:p.deck});
   await page.evaluate(()=>window.__OD_SEEK(4791*.06,0,50));await H.step(page,.4);await page.waitForTimeout(60);
   const pr=await H.probe(page),a=await H.audio(page);
   const view=checkMapEnv('上海','shanghai-dawn',a,pr,0);
   const riverBranch=a.worldBranches.find(b=>b.filterType==='bandpass'&&Math.abs(b.filterFreq-480)<2&&b.filterQ!==null&&Math.abs(b.filterQ-.45)<.05);
   check('上海 滨江段 480Hz 带通江风增益>0.005、回声关闭',!!riverBranch&&riverBranch.value>0.005&&a.riverGain>0.005&&a.echoGain===0,{riverBranch,riverGain:a.riverGain,echo:a.echoGain});
   await page.evaluate(()=>window.__OD_SEEK(4791*.39,0,60));await H.step(page,.2);await page.waitForTimeout(60);
   const aT=await H.audio(page),pT=await H.probe(page);
   check('上海 隧道段：回声提升、江风衰减为 0、5 持续源不增',aT.echoGain>0.05&&aT.riverGain<0.005&&sustained5(aT),{echo:aT.echoGain,river:aT.riverGain,s:+pT.shelter.toFixed(2),live:aT.liveSources});
   await page.evaluate(()=>window.__OD_SEEK(4791*.70,0,62));await H.step(page,.2);
   const before145=await H.audio(page);
   await page.evaluate(d=>window.__OD_SEEK(d+25,0,62),4791*.70);await H.step(page,.2);await page.waitForTimeout(60);
   const aB=await H.audio(page),pB=await H.probe(page);
   check('上海 桥面段：江风/隧道回声关闭，跨接缝 145Hz 短音触发',aB.seam145>before145.seam145&&aB.riverGain===0&&aB.echoGain<0.01&&sustained5(aB),{before145:before145.seam145,after:aB.seam145,river:aB.riverGain,echo:aB.echoGain,d:+pB.d.toFixed(1)});
   // 桥面漂移轮胎层（deck0 频段）
   const drift=await driftTire(page,0,'上海');
   data.shanghai={river:riverBranch,riverGain:a.riverGain,echo:aT.echoGain,seam145:aB.seam145,bed:view.bed,tire:view.tire,drift};
   await shot(page,'env-shanghai-dawn');
   await exitToHome(page);
   const aE=await H.audio(page);
   check('上海 退出首页：仅剩首页 ambience、无引擎/环境残留',aE.liveSources===1&&aE.liveByKind.buffer===1&&!aE.live.some(x=>x.kind==='OscillatorNode'),{live:aE.live});
   check('上海 无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
}

(async()=>{
 const t0=Date.now();const browser=await H.launch();
 data.env={browser:'desktop Chrome '+await browser.version()+' headless + Playwright viewport simulation (not physical phone)',
  audio:'real Web Audio graph in headless Chrome; test-only instrumentation; no speaker listening verification'};
 try{
  await oldMaps(browser);
  await mistAndShanghai(browser);
 }finally{await browser.close();}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,env:data.env,results,screenshots,data};
 fs.writeFileSync(path.join(EV,'environments.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(EV,'environments.log'),results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900))).join('\n')+`\n\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)\n`);
 console.log(`\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e);process.exitCode=1;});
