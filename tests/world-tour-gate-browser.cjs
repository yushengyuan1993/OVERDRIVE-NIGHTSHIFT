// 在三种视口抽查上海迎宾门的驾驶视野；使用位置探针，非完整实驾。
'use strict';
const assert=require('assert').strict,fs=require('fs'),path=require('path'),H=require('./shanghai-browser-harness.cjs');
const dir=path.join(H.ROOT,'docs/superpowers/evidence/world-tour-natural-drive/gate');fs.mkdirSync(dir,{recursive:true});
(async()=>{const browser=await H.launch(),results=[];try{
 for(const viewport of [{width:375,height:667},{width:667,height:375},{width:1280,height:800}]){
  const env=await H.newPage(browser,{viewport,offline:true}),{page,errors}=env;
  try{
   await page.click('#moreTools');await page.click('#moreModes');await page.selectOption('#descentSelect','shanghai-dawn');
   await page.locator('#descentStart').scrollIntoViewIfNeeded();await page.click('#descentStart');await H.step(page,4.6);
   for(const fraction of [.90,.925]){
    await page.evaluate(f=>{window.__OD_FREEZE__=true;const p=window.__OD_PROBE();window.__OD_SEEK(p.L*f,0,60);window.__OD_RENDER()},fraction);
    await page.waitForTimeout(120);const file=`${viewport.width}x${viewport.height}-${Math.round(fraction*1000)}.png`;
    await page.screenshot({path:path.join(dir,file)});
    const state=await H.probe(page),frames=await H.frames(page);
    assert.equal(state.course,'shanghai-dawn');assert(frames.glErrors.every(e=>e===0)&&frames.contextLost===0);assert.deepEqual(errors,[]);
    results.push({viewport,fraction,file,glErrors:frames.glErrors,errors});
   }
  }finally{await env.ctx.close()}
 }
 fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify({results},null,2)+'\n');console.log('通过：迎宾门三视口六个位置画面及 WebGL 检查');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
