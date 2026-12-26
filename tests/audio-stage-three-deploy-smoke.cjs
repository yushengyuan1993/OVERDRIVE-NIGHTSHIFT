// 第三阶段音效部署产物冒烟：压缩后的单 HTML 仍保持五路混音、5 持续声源与上海/雾岭入口行为。
// 仅通过页面真实 UI 与 Web Audio 只读观测注入（INIT_SCRIPT）验证，不改写压缩产物；不写线上、不修改真实存档。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/audio-upgrade-stage-three/delivery');
fs.mkdirSync(EV,{recursive:true});
const DEPLOY=fs.readFileSync(path.join(H.ROOT,'.deploy-overdrive/index.html'),'utf8');
const results=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,700));};
const CHANNELS=['master','music','motor','world','ui'],DEFAULTS=[.576,.4,.8,.6,.6];
const close=(a,b,t=.003)=>typeof a==='number'&&Math.abs(a-b)<=t;
const chOk=s=>!!s&&!!s.channels&&CHANNELS.every((k,i)=>close(s.channels[k],DEFAULTS[i]));
const sustained5=a=>a.liveSources===5&&a.startedTotal-a.stoppedTotal===5&&a.live.filter(x=>x.kind==='OscillatorNode').length===4&&a.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&(a.liveByKind.buffer||0)===1&&!!a.bodyFilter&&!!a.subToBody;

async function enableSound(page){
 if(!(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'))){
  if(!(await page.locator('#sound').isVisible()))await page.click('#moreTools');
  await page.click('#sound');
 }
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
 await page.waitForTimeout(60);
 return H.audio(page);
}
async function startDescent(page,choice){
 await page.click('#moreTools');await page.click('#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:6000});
 await page.selectOption('#descentSelect',choice);await page.waitForTimeout(60);
 await page.click('#descentStart');
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
 await page.waitForFunction(()=>window.__AUDIO_SUMMARY__().liveSources===5,null,{timeout:15000});
 await page.waitForTimeout(120);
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

(async()=>{
 const t0=Date.now();const browser=await H.launch();
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,html:DEPLOY,rawHtml:true});
 const {page,errors}=env;
 try{
  const a0=await enableSound(page);
  check('压缩产物 首页开启声音：默认五路增益与 1 个 ambience buffer',chOk(a0)&&a0.liveSources===1&&a0.liveByKind.buffer===1,{channels:a0.channels,live:a0.live});
  await startDescent(page,'shanghai-dawn');
  const aSh=await H.audio(page);
  check('压缩产物 上海滨江：5 持续源（4 振荡器+1 buffer，含半频低频层）与江风',sustained5(aSh)&&chOk(aSh)&&aSh.riverGain>0.005&&aSh.echoGain===0,
   {live:aSh.live,by:aSh.liveByKind,river:aSh.riverGain,echo:aSh.echoGain,body:aSh.bodyFilter});
  await page.keyboard.press('Escape');await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:5000});
  const aP=await H.audio(page);
  check('压缩产物 暂停：声源清零且无残留',aP.liveSources===0&&aP.startedTotal===aP.stoppedTotal,{live:aP.liveSources,started:aP.startedTotal,stopped:aP.stoppedTotal});
  await page.click('#resume');await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:5000});
  await page.waitForFunction(()=>window.__AUDIO_SUMMARY__().liveSources===5,null,{timeout:15000});
  await page.waitForTimeout(500); // 等待真实 rAF 一帧 synth.update 写入频率/滤波参数
  const aR=await H.audio(page);
  check('压缩产物 继续：恢复 5 持续源且不累积',sustained5(aR),{live:aR.liveSources,by:aR.liveByKind,max:aR.maxSources,started:aR.startedTotal,stopped:aR.stoppedTotal,body:aR.bodyFilter,subToBody:aR.subToBody,subGain:aR.subGain,liveArr:aR.live});
  await exitToHome(page);
  await page.click('#moreTools');await page.click('#moreModes');
  await page.selectOption('#descentSelect','mist-descent');await page.waitForTimeout(60);await page.click('#descentStart');
  await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
  await page.waitForFunction(()=>window.__AUDIO_SUMMARY__().liveSources===5,null,{timeout:15000});
  const aM=await H.audio(page);
  check('压缩产物 雾岭：5 持续源、无上海江风/回声残留',sustained5(aM)&&aM.riverGain===0&&aM.echoGain===0,{live:aM.liveSources,river:aM.riverGain,echo:aM.echoGain});
  await exitToHome(page);
  const aE=await H.audio(page);
  check('压缩产物 退出返回首页：仅剩 ambience',aE.liveSources===1&&aE.liveByKind.buffer===1&&!aE.live.some(x=>x.kind==='OscillatorNode'),{live:aE.live});
  check('压缩产物 音频冒烟无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close();await browser.close();}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  env:{browser:'desktop Chrome '+await browser.version()+' headless + Playwright viewport simulation (not physical phone)',deployHtmlSha256:require('crypto').createHash('sha256').update(DEPLOY).digest('hex')},
  results};
 fs.writeFileSync(path.join(EV,'deploy-audio-smoke.json'),JSON.stringify(report,null,2)+'\n');
 console.log(`SUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e);process.exitCode=1;});
