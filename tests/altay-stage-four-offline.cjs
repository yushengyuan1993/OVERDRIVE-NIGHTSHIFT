// 阿勒泰雪林 file:// 断网单程入口冒烟（桌面 Chrome 视口模拟，隔离存储，不写线上）。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/altay-snowforest-stage-four/browser');
fs.mkdirSync(EV,{recursive:true});
const results=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,700));};
const VIEWPORTS=[{key:'p375',viewport:{width:375,height:667}},{key:'l667',viewport:{width:667,height:375}},{key:'pc',viewport:{width:1280,height:800}}];
const act=async(page,vp,sel)=>{const l=page.locator(sel);await l.scrollIntoViewIfNeeded();if(vp.key!=='pc')await l.tap();else await l.click();await page.waitForTimeout(80)};
(async()=>{
 const t0=Date.now(),browser=await H.launch();
 for(const vp of VIEWPORTS){
  const env=await H.newPage(browser,{viewport:vp.viewport,fileUrl:true,offline:true});const {page,errors}=env;
  try{
   const home=await page.evaluate(()=>({course:document.getElementById('courseName').textContent.trim(),
    dailyHidden:document.getElementById('dailyButton').hidden,accountHidden:document.getElementById('accountButton').hidden,
    overflowX:document.documentElement.scrollWidth>innerWidth+1}));
   check(`${vp.key} file:// 断网首页：离线入口隐藏、无横向溢出`,home.course==='夜港高架'&&home.dailyHidden&&home.accountHidden&&!home.overflowX,home);
   await act(page,vp,'#moreTools');await act(page,vp,'#moreModes');
   await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:8000});
   await page.selectOption('#descentSelect','altay-snowforest');await page.waitForTimeout(60);
   await act(page,vp,'#descentStart');
   await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
   await H.step(page,4.6);await page.waitForTimeout(60);
   const p=await H.probe(page);
   check(`${vp.key} file:// 断网阿勒泰开赛：地图/天气/6 车`,p.phase==='race'&&p.course==='altay-snowforest'&&p.weather==='snow'&&p.cars===6,{phase:p.phase,course:p.course,weather:p.weather,cars:p.cars});
   await act(page,vp,'#pause');await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:8000});
   await act(page,vp,'#exit');await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:10000});
   const p2=await H.probe(page);
   check(`${vp.key} file:// 断网暂停/退出返回首页且无页面异常`,p2.phase==='home'&&p2.course==='port'&&errors.length===0,{phase:p2.phase,course:p2.course,errors});
  }finally{await env.ctx.close();}
 }
 await browser.close();
 const passed=results.filter(r=>r.ok).length;
 fs.writeFileSync(path.join(EV,'offline.json'),JSON.stringify({passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,results},null,2)+'\n');
 console.log(`SUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(passed!==results.length)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e);process.exitCode=1});
