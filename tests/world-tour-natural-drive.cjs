// 真实渲染与键盘事件驱动完整单程；桌面 Chrome 模拟视口，隔离账号/存储。
'use strict';
const assert=require('assert').strict,fs=require('fs'),path=require('path'),H=require('./shanghai-browser-harness.cjs');
const dir=path.join(H.ROOT,'docs/superpowers/evidence/world-tour-natural-drive');
const label=(process.env.WORLD_TOUR_RUN_LABEL||'').replace(/[^a-z0-9-]/gi,''),shotDir=label?'shots-'+label:'shots';
const resultsPath=path.join(dir,label?'results-'+label+'.json':'results.json');
fs.mkdirSync(path.join(dir,shotDir),{recursive:true});
const runs=[
 {id:'shanghai-dawn',view:'portrait',viewport:{width:375,height:667},loggedIn:false},
 {id:'altay-snowforest',view:'landscape',viewport:{width:667,height:375},loggedIn:true},
 {id:'shanghai-dawn',view:'landscape',viewport:{width:667,height:375},loggedIn:true},
 {id:'altay-snowforest',view:'portrait',viewport:{width:375,height:667},loggedIn:false}
];
const report={started:new Date().toISOString(),environment:'desktop Chrome headless / SwiftShader, simulated viewport, synthetic account',runs:[]};
const save=()=>fs.writeFileSync(resultsPath,JSON.stringify(report,null,2)+'\n');
(async()=>{const browser=await H.launch();try{
 for(const run of runs.filter(r=>!process.env.WORLD_TOUR_RUN_FILTER||`${r.id}:${r.view}`===process.env.WORLD_TOUR_RUN_FILTER)){
  const env=await H.newPage(browser,{viewport:run.viewport,loggedIn:run.loggedIn,offline:false}),{page,errors}=env;
  const entry={...run,status:'running',screenshots:[]};report.runs.push(entry);save();
  console.log('开始',run.id,run.view,run.loggedIn?'合成登录':'未登录');
  try{
   if(run.loggedIn)await page.waitForFunction(()=>document.getElementById('accountLabel').textContent==='已登录',null,{timeout:10000});
   await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect',run.id);
   await page.locator('#descentStart').scrollIntoViewIfNeeded();await page.click('#descentStart');
   await page.evaluate(()=>{window.__TRACE__.recordFrames=true;window.__TRACE__.frames=[]});
   const start=Date.now(),milestones=[.1,.35,.6,.85];let next=0,steers=0,last='';
   while(Date.now()-start<240000){
    const p=await H.probe(page);
    if(p.finish>0||p.phase==='finish')break;
    if(p.phase==='race'){
     const target=Math.max(-5,Math.min(5,-(p.aheadK||0)*260)),err=target-p.x;
     const key=err>.6?'ArrowRight':err<-.6?'ArrowLeft':'';
     if(key!==last){if(last)await page.keyboard.up(last);if(key)await page.keyboard.down(key);last=key;steers++}
     if(p.energy>=1)await page.keyboard.press('Space');
     if(next<milestones.length&&p.d/p.L>=milestones[next]){
      const name=`${run.id}-${run.view}-${Math.round(milestones[next]*100)}.png`;
      await page.screenshot({path:path.join(dir,shotDir,name)});entry.screenshots.push(name);next++;
      console.log('进度',run.id,run.view,Math.round(p.d/p.L*100)+'%');
     }
    }
    await page.waitForTimeout(120);
   }
   if(last)await page.keyboard.up(last);
   const state=await H.probe(page),frames=await H.frames(page);
   entry.finish=state.finish;entry.elapsedWallMs=Date.now()-start;entry.impacts=state.impacts;entry.steerChanges=steers;entry.frames=frames;entry.errors=errors;
   assert(state.finish>30&&state.finish<180,'应从起点行驶至终点并产生合理完成时间');
   assert(frames.n>0&&frames.glErrors.every(e=>e===0)&&frames.contextLost===0,'WebGL 应正常运行');
   assert.deepEqual(errors,[],'页面不应出现脚本异常');
   await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:10000});
   assert.match(await page.locator('#result').textContent(),/完成/,'应出现完赛结果');
   entry.status='passed';console.log('完成',run.id,run.view,JSON.stringify({finish:state.finish,wall:entry.elapsedWallMs,frames}));
  }catch(e){entry.status='failed';entry.error=String(e.stack||e);console.error('失败',run.id,run.view,entry.error);throw e}
  finally{save();await env.ctx.close()}
 }
}finally{report.ended=new Date().toISOString();save();await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
