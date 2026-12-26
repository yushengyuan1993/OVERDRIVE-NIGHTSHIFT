// 阿勒泰雪林压缩部署产物冒烟：压缩后的单 HTML 仍保持第九图目录、阿勒泰选图/预览/开赛/暂停/继续/返回与 5 持续声源。
// 仅通过页面真实 UI 与 Web Audio 只读观测注入（INIT_SCRIPT）验证，不改写压缩产物；不写线上、不修改真实存档。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/altay-snowforest-stage-four');
fs.mkdirSync(EV,{recursive:true});
const DEPLOY=fs.readFileSync(path.join(H.ROOT,'.deploy-overdrive/index.html'),'utf8');
const results=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,700));};
const sustained5=s=>s.liveSources===5&&s.startedTotal-s.stoppedTotal===5&&s.live.filter(x=>x.kind==='OscillatorNode').length===4&&s.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&!!s.bodyFilter&&!!s.subToBody;
async function enableSound(page){
 if(!(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'))){
  if(!(await page.locator('#sound').isVisible()))await page.click('#moreTools');
  await page.click('#sound');
 }
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
 await page.waitForTimeout(60);
}
async function act(page,sel){const l=page.locator(sel);await l.scrollIntoViewIfNeeded();await l.click();await page.waitForTimeout(80);}
(async()=>{
 const t0=Date.now(),browser=await H.launch();
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,html:DEPLOY,rawHtml:true});
 const {page,errors}=env;
 try{
  await enableSound(page);
  await act(page,'#moreTools');await act(page,'#moreModes');
  await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:6000});
  const opts=await page.evaluate(()=>[...document.querySelectorAll('#descentSelect option')].map(o=>o.value));
  await page.selectOption('#descentSelect','altay-snowforest');await page.waitForTimeout(80);
  const preview=await page.evaluate(()=>({details:document.getElementById('descentDetails').textContent.trim(),
   desc:document.getElementById('descentDescription').textContent.trim(),btn:document.getElementById('descentStart').textContent.trim(),
   path:document.getElementById('forestPreview').getAttribute('d')||''}));
  check('压缩产物 单程选项含阿勒泰且预览/说明/路径正确',
   opts.join(',')==='mist-descent,shanghai-dawn,altay-snowforest'&&/4\.83 km/.test(preview.details)&&/冰面/.test(preview.desc)&&
   preview.btn==='开始阿勒泰 · 雪林穿越'&&preview.path.length>500&&!/Z$/i.test(preview.path),{opts,preview});
  await act(page,'#descentStart');
  await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden&&window.__AUDIO_SUMMARY__().liveSources===5,null,{timeout:20000});
  await page.waitForFunction(()=>{const s=window.__AUDIO_SUMMARY__();return !!s.subToBody&&!!s.bodyFilter&&Math.abs(s.bodyFilter.freq-350)>1},null,{timeout:20000});
  const a=await H.audio(page);
  check('压缩产物 阿勒泰开赛：5 持续声源（4 振荡器+1 buffer，含半频低频层）',sustained5(a),{live:a.live,by:a.liveByKind,body:a.bodyFilter});
  await act(page,'#pause');await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:6000});
  const aP=await H.audio(page);
  check('压缩产物 阿勒泰暂停：声源清零',aP.liveSources===0&&aP.startedTotal===aP.stoppedTotal,{live:aP.liveSources,started:aP.startedTotal,stopped:aP.stoppedTotal});
  await act(page,'#resume');await page.waitForFunction(()=>!document.getElementById('panel').open&&window.__AUDIO_SUMMARY__().liveSources===5,null,{timeout:20000});
  await page.waitForFunction(()=>{const s=window.__AUDIO_SUMMARY__();return !!s.subToBody&&!!s.bodyFilter&&Math.abs(s.bodyFilter.freq-350)>1},null,{timeout:20000});
  const aR=await H.audio(page);
  check('压缩产物 阿勒泰继续：恢复 5 持续声源',sustained5(aR),{live:aR.liveSources,by:aR.liveByKind});
  await act(page,'#pause');
  await act(page,'#exit');await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:10000});await page.waitForTimeout(100);
  const aE=await H.audio(page);
  check('压缩产物 返回首页：仅剩 ambience 且无页面异常',aE.liveSources===1&&aE.liveByKind.buffer===1&&!aE.live.some(x=>x.kind==='OscillatorNode')&&errors.length===0,{live:aE.live,errors});
 }finally{await env.ctx.close();await browser.close();}
 const passed=results.filter(r=>r.ok).length;
 fs.writeFileSync(path.join(EV,'deploy-audio-smoke.json'),JSON.stringify({passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  env:{browser:'desktop Chrome '+await browser.version()+' headless + Playwright viewport simulation (not physical phone)',deployHtmlSha256:require('crypto').createHash('sha256').update(DEPLOY).digest('hex')},results},null,2)+'\n');
 console.log(`SUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(passed!==results.length)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e&&e.stack||e);process.exitCode=1;});
