// 上海第一阶段实驾验收：真实键盘事件驱动、画面/帧耗时/WebGL 观测、完整单程与内外线对比。
// 桌面 Chrome 视口模拟（SwiftShader WebGL2，非实体手机）；长距离对比用游戏自身固定步长推进并跳过绘制以缩短耗时，
// 完整渲染的画面与帧耗时另在独立段落采集；不修改根入口、不写线上数据。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/shanghai-stage-one');
const SHOTS=path.join(EV,'drive-shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,600));};
const shot=async(page,name)=>{const file=path.join(SHOTS,name+'.png');await page.screenshot({path:file});screenshots.push('drive-shots/'+name+'.png')};
const ui=(page,fn,arg)=>page.evaluate(fn,arg);
const setFrames=(page,on)=>page.evaluate(v=>{window.__TRACE__.recordFrames=v;if(v)window.__TRACE__.frames=[]},on);
const VIEWS=[
 {key:'p375',viewport:{width:375,height:667},loggedIn:false},
 {key:'l667',viewport:{width:667,height:375},loggedIn:false},
 {key:'pc',viewport:{width:1280,height:800},loggedIn:false},
 {key:'p375-login',viewport:{width:375,height:667},loggedIn:true},
];
const SEGMENTS=[
 {name:'riverside',d:120,desc:'滨江起点与对岸轮廓'},
 {name:'tunnel-entry',d:1600,desc:'隧道入口'},
 {name:'tunnel-inside',d:1860,desc:'隧道内'},
 {name:'curve-pad',d:2330,desc:'隧道出口长弯与外侧加速带'},
 {name:'bridge-tower',d:3400,desc:'桥塔与拉索'},
 {name:'finish',d:4730,desc:'终点前'},
 {name:'after-finish',d:4900,desc:'终点后延伸段'},
];

async function startDescent(env,choice){
 const {page}=env;
 await page.click('#moreTools');await page.click('#moreModes');
 await page.selectOption('#descentSelect',choice);
 const t0=Date.now();
 await page.click('#descentStart');
 await page.waitForFunction(c=>window.__OD_PROBE()?.course===c,choice,{timeout:15000});
 return Date.now()-t0;
}
async function driveKeys(page,targetX,dt){
 // 仅通过真实键盘事件控制方向，读取游戏自身探针作为反馈。
 const p=await H.probe(page);
 const err=targetX-p.x;
 if(err>0.45){await page.keyboard.up('ArrowLeft');await page.keyboard.down('ArrowRight')}
 else if(err<-0.45){await page.keyboard.up('ArrowRight');await page.keyboard.down('ArrowLeft')}
 else{await page.keyboard.up('ArrowLeft');await page.keyboard.up('ArrowRight')}
 return p;
}
async function fullNaturalDrive(browser,choice){
 const tag='自然完赛/'+choice;
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
 const {page,errors}=env;
 try{
  const switchMs=await startDescent(env,choice);
  await setFrames(page,true);
  const t0=Date.now();let steerOps=0,maxAbsX=0,padHits=0,lastPad=-999;
  while(Date.now()-t0<300000){
   const p=await H.probe(page);
   maxAbsX=Math.max(maxAbsX,Math.abs(p.x));
   if(p.pad>lastPad){padHits++;lastPad=p.pad}
   if(p.phase==='finish'||p.finish>0)break;
   if(p.phase==='race'){
    const k=p.aheadK||0;
    const target=Math.max(-5,Math.min(5,-k*260));
    const err=target-p.x;
    if(err>0.6){await page.keyboard.up('ArrowLeft');await page.keyboard.down('ArrowRight');steerOps++}
    else if(err<-0.6){await page.keyboard.up('ArrowRight');await page.keyboard.down('ArrowLeft');steerOps++}
    else{await page.keyboard.up('ArrowLeft');await page.keyboard.up('ArrowRight')}
    if(p.energy>=1){await page.keyboard.press('Space')}
   }
   await page.waitForTimeout(90);
  }
  await page.keyboard.up('ArrowLeft');await page.keyboard.up('ArrowRight');
  const p=await H.probe(page);
  const f=await H.frames(page);
  await setFrames(page,false);
  const wallMs=Date.now()-t0;
  check(tag+' 自然驾驶抵达终点',p.finish>0&&p.phase==='finish'||p.finish>0,{p,wallMs,switchMs});
  check(tag+' 实际比赛时长与 WebGL 无错误',p.finish>30&&p.finish<180&&f.glErrors.every(e=>e===0)&&f.contextLost===0,{finish:p.finish,frames:f});
  await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:15000}).catch(()=>{});
  if(!(await ui(page,()=>document.getElementById('panel').open))){
   await page.locator('#skipFinish').click().catch(()=>{});
   await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:15000}).catch(()=>{});
  }
  const panel=await ui(page,()=>({open:document.getElementById('panel').open,result:document.getElementById('result').textContent,
   caption:document.getElementById('caption').textContent,again:!document.getElementById('again').hidden,exit:!document.getElementById('exit').hidden}));
  check(tag+' 完赛结算与再试/返回入口',panel.open&&/完成 · 第/.test(panel.result)&&panel.again&&panel.exit,panel);
  await shot(page,`finish-${choice}`);
  await page.click('#again');
  const again=await H.probe(page);
  check(tag+' 再试保持同一路线与天气',again.course===choice&&again.weather==='clear'&&again.d<50,again);
  await H.step(page,3);await page.keyboard.press('Escape');await page.click('#exit');
  check(tag+' 返回首页且无页面异常',errors.length===0,{errors});
  return {finish:p.finish,wallMs,switchMs,frames:f,impacts:p.impacts,padHits,steerOps,maxAbsX};
 }finally{await env.ctx.close()}
}

async function lineComparison(browser){
 const tag='内外线实驾';
 const rows=[];
 for(const speed of [55,80]){
  for(const [line,targetX] of [['inner',5],['outer',-5]]){
   const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
   const {page}=env;
   try{
    // 走线对比需要严格同条件：暂停 rAF 主循环，只用真实键盘事件 + 游戏自身 update/simulate 固定步长推进，避免实时循环并发注入不同步数。
    await page.evaluate(()=>{window.__OD_LOOP_PAUSED__=true});
    await startDescent(env,'shanghai-dawn');
    await H.step(page,4);
    await page.evaluate(v=>{window.__OD_SEEK(2200,0,v);window.__OD_SET_ENERGY(1);window.__OD_PAD_HITS__=0},speed);
    const base=await H.probe(page);
    // 相同氮气输入：入弯瞬间按一次 Space，两线完全一致
    await page.keyboard.press('Space');
    let steerOps=0,lastDir=0,t2500=null,v2500=null,t3400=null,v3400=null;
    const steps=Math.round(12/0.05);
    for(let i=0;i<steps;i++){
     const p=await driveKeys(page,targetX,0.05);
     const dir=p.x<targetX-0.45?1:p.x>targetX+0.45?-1:0;
     if(dir!==lastDir){steerOps++;lastDir=dir}
     await H.step(page,0.05);
     const q=await H.probe(page);
     if(t2500===null&&q.d>=2500){t2500=q.elapsed-base.elapsed;v2500=q.v}
     if(t3400===null&&q.d>=3400){t3400=q.elapsed-base.elapsed;v3400=q.v;break}
    }
    const mid=await H.probe(page);
    // 继续以中线控制到终点，确保同起终点
    for(let i=0;i<400&&(await H.probe(page)).finish===0;i++){
     await driveKeys(page,0,0.1);await H.step(page,0.1);
    }
    const end=await H.probe(page);
    const row={speed,line,targetX,t2500,v2500,t3400,v3400,finish:end.finish,endV:end.v,
     padHits:end.padHits,impacts:end.impacts,steerOps,midPadHits:mid.padHits};
    rows.push(row);
    check(`${tag} ${speed} m/s ${line} 完成同起终点对比`,
     t2500!==null&&t3400!==null&&end.finish>0&&Number.isFinite(v2500)&&Number.isFinite(v3400),row);
   }finally{await env.ctx.close()}
  }
  const inner=rows.find(r=>r.speed===speed&&r.line==='inner'),outer=rows.find(r=>r.speed===speed&&r.line==='outer');
  check(`${tag} ${speed} m/s 弯后与时间/速度取舍`,
   inner&&outer&&((inner.t2500<outer.t2500&&inner.v2500<outer.v2500)||(outer.t2500<inner.t2500&&outer.v2500<inner.v2500)),
   {inner,outer});
 }
 return rows;
}

async function scenicAndPerf(browser){
 const perf={};
 for(const v of VIEWS){
  const env=await H.newPage(browser,{viewport:v.viewport,loggedIn:v.loggedIn});
  const {page,errors}=env;
  try{
   const switchMs=await startDescent(env,'shanghai-dawn');
   await page.waitForFunction(()=>window.__OD_PROBE()?.phase==='race',null,{timeout:20000});
   await setFrames(page,true);
   await page.waitForTimeout(2500);
   const f=await H.frames(page);
   await setFrames(page,false);
   perf[v.key]={switchMs,frames:f};
   check('画面/性能 '+v.key+' WebGL 无错误且无上下文丢失',
    f.glErrors.every(e=>e===0)&&f.contextLost===0&&f.n>0,{switchMs,frames:f});
   // 逐段定点渲染截图与画面检查（冻结物理推进，仅渲染画面）
   await page.evaluate(()=>{window.__OD_FREEZE__=true});
   for(const seg of SEGMENTS){
    await page.evaluate(d=>{window.__OD_SEEK(d,0,62)},seg.d);
    await page.waitForTimeout(350);
    const g=await ui(page,()=>{const gl=document.getElementById('scene').getContext('webgl2');return {err:gl.getError(),lost:gl.isContextLost(),w:document.getElementById('scene').width,h:document.getElementById('scene').height}});
    check(`画面 ${v.key} ${seg.name}（${seg.desc}）渲染正常`,g.err===0&&!g.lost&&g.w>0&&g.h>0,g);
    if(v.key==='p375'||v.key==='pc')await shot(page,`${v.key}__${seg.name}`);
   }
   // 后视镜/车头视角切换
   await page.keyboard.press('KeyC');
   await page.evaluate(()=>{window.__OD_SEEK(2330,-5,65)});
   await page.waitForTimeout(350);
   const g2=await ui(page,()=>{const gl=document.getElementById('scene').getContext('webgl2');return {err:gl.getError(),lost:gl.isContextLost(),pressed:document.getElementById('view').getAttribute('aria-pressed')}});
   check(`画面 ${v.key} 车头视角与反射/后视镜渲染`,g2.err===0&&!g2.lost&&g2.pressed==='true',g2);
   if(v.key==='p375')await shot(page,`${v.key}__nose-mirror`);
   await page.evaluate(()=>{window.__OD_FREEZE__=false});
   check('画面/性能 '+v.key+' 无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close()}
 }
 // 雾岭同配置帧耗时对照
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
 try{
  await startDescent(env,'mist-descent');
  await env.page.waitForFunction(()=>window.__OD_PROBE()?.phase==='race',null,{timeout:20000});
  await setFrames(env.page,true);await env.page.waitForTimeout(2500);
  perf['mist-descent-p375']=await H.frames(env.page);
  await setFrames(env.page,false);
 }finally{await env.ctx.close()}
 return perf;
}

(async()=>{
 const t0=Date.now();
 const LINES_ONLY=process.argv.includes('--lines-only');
 const browser=await H.launch();
 let perf={},natural={},lines=[];
 try{
  const ver=await browser.version();
  console.log('环境: 桌面 Chrome '+ver+' headless + SwiftShader WebGL2；视口模拟非实体手机');
  if(LINES_ONLY){
   const prev=JSON.parse(fs.readFileSync(path.join(EV,'drive.json'),'utf8'));
   for(const r of prev.results)if(!r.name.startsWith('内外线实驾'))results.push(r);
   perf=prev.perf;natural=prev.natural;screenshots.push(...prev.screenshots);
  }else{
   perf=await scenicAndPerf(browser);
   natural.shanghai=await fullNaturalDrive(browser,'shanghai-dawn');
   natural.mist=await fullNaturalDrive(browser,'mist-descent');
  }
  lines=await lineComparison(browser);
 }finally{await browser.close()}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  mode:LINES_ONLY?'lines-only':'full',
  method:'desktop Chrome headless + SwiftShader WebGL2; real keyboard events; full natural drives with full rendering; line comparison pauses the rAF loop and uses real keyboard events + game update/simulate at 0.05 s fixed step with WebGL draw skipped',
  perf,natural,lines,results,screenshots};
 fs.writeFileSync(path.join(EV,'drive.json'),JSON.stringify(report,null,2));
 const out=results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900)));
 out.push('','PERF '+JSON.stringify(perf),'NATURAL '+JSON.stringify(natural),'LINES '+JSON.stringify(lines));
 out.push('','SUMMARY '+passed+'/'+results.length+' passed, '+report.failed+' failed, '+(report.elapsedMs/1000).toFixed(1)+'s');
 fs.writeFileSync(path.join(EV,'drive.log'),out.join('\n')+'\n');
 console.log(out[out.length-1]);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
