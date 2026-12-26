// Chrome 模拟三种视口与合成登录状态，验证巡回赛真实界面和隔离存档。
'use strict';
const assert=require('assert').strict,fs=require('fs'),path=require('path'),H=require('./shanghai-browser-harness.cjs');
const shots=path.join(H.ROOT,'docs/superpowers/evidence/world-tour-scenery/shots');fs.mkdirSync(shots,{recursive:true});
const cases=[{w:375,h:667},{w:667,h:375},{w:1280,h:800}];
const anchor='loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
const html=H.BASE_HTML.replace(anchor,`window.__TOUR_TEST=()=>({tour:tour?JSON.parse(JSON.stringify(tour)):null,phase,course:course.id});${anchor}`);
(async()=>{const browser=await H.launch();let passed=0;try{
 for(const v of cases)for(const loggedIn of [false,true]){
  const env=await H.newPage(browser,{viewport:{width:v.w,height:v.h},loggedIn,offline:false,html});const {page,errors}=env;
  try{
   const session=await page.evaluate(()=>localStorage.getItem('nightshift-account-session'));
   assert.equal(!!session,loggedIn,'登录组应使用合成会话，未登录组不能带会话');
   if(loggedIn)await page.waitForFunction(()=>document.getElementById('accountLabel').textContent==='已登录',null,{timeout:10000});
   await page.click('#moreTools');await page.click('#moreModes');
   const button=page.locator('#tourStart');await button.scrollIntoViewIfNeeded();assert(await button.isVisible(),'巡回入口应可见');
   await button.click();
   for(const [i,id] of ['shanghai-dawn','altay-snowforest','mist-descent'].entries()){
    await page.waitForFunction(want=>window.__TOUR_TEST().course===want,id,{timeout:12000});
    await H.step(page,4.6);
    if(!loggedIn&&i<2){
     await page.evaluate(d=>{window.__OD_FREEZE__=true;window.__OD_SEEK(d,0,60);window.__OD_RENDER()},i===0?500:2400);
     await page.waitForTimeout(100);
     await page.screenshot({path:path.join(shots,`${v.w}x${v.h}-${id}.png`)});
     await page.evaluate(()=>{window.__OD_FREEZE__=false});
    }
    await page.evaluate(()=>{const p=window.__OD_PROBE();window.__OD_SEEK(p.L-3,0,65)});
    await H.step(page,1);
    await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:10000});
    const state=await page.evaluate(()=>window.__TOUR_TEST());assert.equal(state.tour.rounds.length,i+1);
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('nightshift-world-tour-v1')));
    assert.equal(stored.rounds.length,i+1);
    if(i<2){assert(await page.locator('#advance').isVisible());await page.click('#advance')}
    else{assert.match(await page.locator('#result').textContent(),/巡回赛完成/);await page.click('#again')}
   }
   assert.equal(await page.evaluate(()=>window.__TOUR_TEST().phase),'home');
   const data=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,gl:window.__FRAME_STATS__()}));
   assert(data.width<=data.viewport+1,'页面不能出现横向溢出');assert(data.gl.glErrors.every(e=>e===0));assert.equal(data.gl.contextLost,0);assert.deepEqual(errors,[]);
   console.log('通过',v.w+'x'+v.h,loggedIn?'合成登录':'未登录');passed++;
  }finally{await env.ctx.close()}
 }
 console.log('浏览器巡回赛通过',passed+'/6');
 const offline=await H.newPage(browser,{viewport:{width:1280,height:800},fileUrl:true,offline:true,html});
 try{
  await offline.page.click('#moreTools');await offline.page.click('#moreModes');await offline.page.locator('#tourStart').scrollIntoViewIfNeeded();await offline.page.click('#tourStart');
  await H.step(offline.page,4.6);assert.equal((await H.probe(offline.page)).course,'shanghai-dawn');assert.deepEqual(offline.errors,[]);
  console.log('通过 file:// 断网巡回赛入口');
 }finally{await offline.ctx.close()}
}finally{await browser.close()}})().catch(err=>{console.error(err);process.exitCode=1});
