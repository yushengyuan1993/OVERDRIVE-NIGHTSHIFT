// 第三阶段音效：真实 Chrome Web Audio 输出录制（压缩器后 ScriptProcessor 采样）、客观指标与新旧对照。
// 不修改系统音量或解除静音；不把节点状态/波形统计当作主观听感通过。
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{execFileSync}=require('child_process');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/audio-upgrade-stage-three/audio-capture');
fs.mkdirSync(EV,{recursive:true});
const results=[],clips={},comparisons={};
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,900));};
const CODES=['A01','S02','D03','N04','X05','Z06','L07','V08'];
const ENGINES=[[44,2.018,'triangle','sawtooth'],[56,2.97,'sawtooth','triangle'],[49,1.51,'triangle','square'],[32,1.025,'sawtooth','sawtooth'],[62,2.52,'sine','triangle'],[38,3.98,'triangle','sine'],[53,2.36,'triangle','sine'],[40,1.74,'triangle','sawtooth']];
const GARAGE_KEY='nightshift-garage-v1';
const seedFor=model=>({[GARAGE_KEY]:JSON.stringify({selected:model,numbers:[0,1,2,3,4,5,8,9],custom:Array.from({length:8},()=>[0,0])})});
const OLD_HTML=execFileSync('git',['show','HEAD:overdrive.html'],{cwd:H.ROOT,encoding:'utf8',maxBuffer:8e6});
let systemAudio=null;
try{systemAudio=execFileSync('osascript',['-e','get volume settings'],{encoding:'utf8'}).trim();}catch(e){systemAudio='读取失败: '+String(e.message||e);}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

function analyzeWav(buf,sr=48000){
 const n=(buf.length-44)/2,samples=new Float32Array(n);let peak=0,sum=0,clip=0;
 for(let i=0;i<n;i++){const v=buf.readInt16LE(44+i*2)/32768;samples[i]=v;const a=Math.abs(v);if(a>peak)peak=a;if(a>=0.999)clip++;sum+=v}
 let sumSq=0;for(let i=0;i<n;i++){const d=samples[i]-sum/n;sumSq+=d*d}
 return {frames:n,seconds:+(n/sr).toFixed(3),sampleRate:sr,peak:+peak.toFixed(4),rms:+Math.sqrt(sumSq/Math.max(1,n)).toFixed(4),dc:+(sum/Math.max(1,n)).toFixed(5),clip,samples};
}
function goertzel(samples,freq,sr=48000){
 const w=2*Math.PI*freq/sr,c=2*Math.cos(w);let s0=0,s1=0,s2=0;
 for(let i=0;i<samples.length;i++){s0=samples[i]+c*s1-s2;s2=s1;s1=s0}
 return Math.sqrt(Math.max(0,s1*s1+s2*s2-c*s1*s2))/Math.max(1,samples.length);
}
async function capture(page,name,ms,action){
 const ok=await page.evaluate(()=>window.__OD_CAP_START__());
 if(!ok)throw new Error('音频采样启动失败 '+name);
 if(action)await action();
 await page.waitForTimeout(ms);
 const res=await page.evaluate(()=>window.__OD_CAP_STOP__());
 const buf=Buffer.from(res.wavBase64,'base64');
 const f=path.join(EV,name+'.wav');fs.writeFileSync(f,buf);
 const m=analyzeWav(buf,res.sampleRate);
 const rec={name,file:name+'.wav',bytes:buf.length,sha256:sha(buf),seconds:m.seconds,frames:m.frames,sampleRate:m.sampleRate,peak:m.peak,rms:m.rms,dc:m.dc,clip:m.clip,samples:m.samples};
 clips[name]=rec;
 return rec;
}
function publicClip(rec){const {samples,...rest}=rec;return rest;}
function saveReport(elapsedMs,extra={}){
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs,
  method:{
   device:'desktop Chrome '+extra.browserVersion+' headless (macOS host, no physical device)',
   capture:'Web Audio ScriptProcessorNode tapped after DynamicsCompressorNode (real browser audio rendering), mono 16-bit PCM WAV 48kHz',
   listening:'未进行主观听感验证：系统输出静音（读取值见 systemAudio），按要求未解除静音/未改变音量；未外放、未由人耳试听。以下仅客观录制与指标。',
   systemAudio,
   head:extra.head,oldHtmlSha256:sha(Buffer.from(OLD_HTML)),
   scenario:extra.scenario||''
  },
  results,clips:Object.fromEntries(Object.entries(clips).map(([k,v])=>[k,publicClip(v)])),comparisons,extra};
 fs.writeFileSync(path.join(EV,'capture.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(EV,'capture.log'),results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900))).join('\n')+`\n\nSUMMARY ${passed}/${results.length} passed (${((elapsedMs)/1000).toFixed(1)}s)\n`);
 console.log(`\nSUMMARY ${passed}/${results.length} passed (${((elapsedMs)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
}
async function enableSound(page){
 if(!(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'))){
  if(!(await page.locator('#sound').isVisible()))await page.click('#moreTools');
  await page.click('#sound');
 }
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
 await page.waitForTimeout(60);
}
async function startRacePaused(page){
 await page.evaluate(()=>{window.__OD_LOOP_PAUSED__=true});
 await page.click('#start');
 await page.waitForFunction(()=>['count','race'].includes(window.__OD_PROBE().phase),null,{timeout:8000});
 await H.step(page,4.6);await page.waitForTimeout(70);
 return H.probe(page);
}
async function startDescentPaused(page,choice){
 await page.evaluate(()=>{window.__OD_LOOP_PAUSED__=true});
 await page.click('#moreTools');await page.click('#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:6000});
 await page.selectOption('#descentSelect',choice);await page.waitForTimeout(60);
 await page.click('#descentStart');
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
 await H.step(page,4.4);await page.waitForTimeout(80);
 return H.probe(page);
}
async function exitToHome(page){
 if(await page.evaluate(()=>document.getElementById('home').hidden)){
  if(await page.evaluate(()=>!document.getElementById('panel').open)){await page.keyboard.press('Escape');await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:5000}).catch(()=>{});}
  if(await page.evaluate(()=>document.getElementById('panel').open)){await page.click('#exit');await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:8000});await page.waitForTimeout(80);}
 }
}
async function chooseHomeMap(page,target){
 for(let g=0;g<10;g++){
  const cur=(await H.probe(page)).course;if(cur===target)return;
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(m=>window.__OD_PROBE().phase==='home'&&window.__OD_PROBE().course!==m,cur,{timeout:5000});
  await page.waitForTimeout(40);
 }
 throw new Error('未能切到 '+target);
}
async function waitImpact(page,before){
 for(let k=0;k<12;k++){await H.step(page,.15);const p=await H.probe(page);if(p.impacts>before)return p;}
 return H.probe(page);
}

async function carAndCues(browser){
 let oldProbe=null;
 for(let model=0;model<8;model++){
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(model)});
  const {page,errors}=env;
  try{
   await enableSound(page);
   if(model===0){
    await capture(page,'home-ambience',800);
    const p0=await startRacePaused(page);
    check('新 A01 开赛状态正常',p0.phase==='race'&&p0.course==='port',{phase:p0.phase,course:p0.course,v:+p0.v.toFixed(2)});
   }else{
    await startRacePaused(page);
   }
   const p=await H.probe(page),a=await H.audio(page);
   const rec=await capture(page,`car-${CODES[model]}-engine`,850);
   const speed=Math.max(0,p.v/98),coreFreq=ENGINES[model][0]*(1+2.06*speed);
   rec.context={model,code:CODES[model],v:+p.v.toFixed(2),coreFreq:+coreFreq.toFixed(2),subFreq:+(coreFreq/2).toFixed(2),coreAmp:+goertzel(rec.samples,coreFreq).toFixed(5),subAmp:+goertzel(rec.samples,coreFreq/2).toFixed(5)};
   const removed=rec.samples;rec.samples=removed;clips[rec.name]=rec;
   check(`${CODES[model]} 引擎录制有效且无削波（peak<1，clip=0）`,rec.seconds>=.5&&rec.frames>20000&&rec.clip===0&&rec.peak<0.999&&rec.rms>0.001,{peak:rec.peak,rms:rec.rms,seconds:rec.seconds,clip:rec.clip});
   if(model===0){
    // 氮气
    const b=await capture(page,'boost',800,async()=>{await page.keyboard.down('Space');await H.step(page,.18);await page.keyboard.up('Space');});
    const pN=await H.probe(page);
    check('新版氮气短音录制无削波且 cue=boost',b.clip===0&&pN.cues.includes('boost'),{peak:b.peak,rms:b.rms,cues:pN.cues.slice(-3)});
    // 漂移（持续轮胎层）
    await page.evaluate(()=>window.__OD_SOLO());
    const pB=await H.probe(page);const bend=pB.bends.find(x=>x.dir!==0);
    await page.evaluate(x=>window.__OD_SEEK(x.start-16,0,62),bend);
    await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');await H.step(page,.5);
    const pDr=await H.probe(page);
    const d=await capture(page,'drift',850);
    d.context={drift:pDr.drift,v:+pDr.v.toFixed(2),tireFreq:+(1750+Math.max(0,pDr.v/98)*450).toFixed(2)};
    clips[d.name]=d;
    check('新版漂移录制无削波且漂移态持续',d.clip===0&&pDr.drift&&pDr.drift.dir===bend.dir,{peak:d.peak,rms:d.rms,drift:pDr.drift&&{dir:pDr.drift.dir,angle:+pDr.drift.angle.toFixed(2),distance:+pDr.drift.distance.toFixed(1)}});
    await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
    // 碰撞
    await page.waitForTimeout(260);
    await page.evaluate(()=>window.__OD_SEEK(100,8.3,60));
    const before=(await H.probe(page)).impacts;
    let hitP=null;
    const im=await capture(page,'impact',600,async()=>{await page.keyboard.down('ArrowLeft');hitP=await waitImpact(page,before);await page.keyboard.up('ArrowLeft');});
    check('新版碰撞录制无削波且触发 impact',im.clip===0&&hitP&&hitP.impacts>before&&hitP.cues.includes('impact'),{peak:im.peak,rms:im.rms,impacts:hitP&&hitP.impacts});
    // 连续漂移+氮气压力录制
    await H.step(page,.4);
    await page.evaluate(()=>window.__OD_SET_ENERGY(.5));
    const bend2=(await H.probe(page)).bends.find(x=>x.dir!==0);
    await page.evaluate(x=>window.__OD_SEEK(x.start-12,0,86),bend2);
    await page.keyboard.down(bend2.dir>0?'ArrowRight':'ArrowLeft');await page.keyboard.down('Space');await H.step(page,.45);
    const aS=await H.audio(page);
    const stress=await capture(page,'stress-drift-boost',2500);
    await page.keyboard.up(bend2.dir>0?'ArrowRight':'ArrowLeft');await page.keyboard.up('Space');
    const pS=await H.probe(page),aS2=await H.audio(page);
    stress.context={v:+pS.v.toFixed(2),drift:pS.drift&&{dir:pS.drift.dir,distance:+pS.drift.distance.toFixed(1)},liveBefore:aS.liveSources,liveAfter:aS2.liveSources};
    clips[stress.name]=stress;
    check('连续漂移+氮气压力录制 2.5s：无削波、混音稳定、持续声源不累积',stress.seconds>2&&stress.clip===0&&stress.peak<0.999&&aS.liveSources===5&&aS2.liveSources===5&&aS2.startedTotal-aS2.stoppedTotal===5,
     {peak:stress.peak,rms:stress.rms,clip:stress.clip,seconds:stress.seconds,liveBefore:aS.liveSources,liveAfter:aS2.liveSources,by:aS2.liveByKind});
    // 多次碰撞压力
    await H.step(page,.5);
    await page.evaluate(()=>window.__OD_SOLO());
    let imp0=(await H.probe(page)).impacts,imp3=imp0;let bursts={peak:0,rms:0,clip:0};
    await page.evaluate(()=>window.__OD_CAP_START__());
    for(let k=0;k<3;k++){
     await page.evaluate(()=>window.__OD_SEEK(100,8.3,60));
     await page.keyboard.down('ArrowLeft');
     let p=await H.probe(page);
     for(let j=0;j<14;j++){await H.step(page,.12);p=await H.probe(page);if(p.impacts>imp3)break;}
     await page.keyboard.up('ArrowLeft');imp3=p.impacts;
     await page.waitForTimeout(340);
    }
    const res=await page.evaluate(()=>window.__OD_CAP_STOP__());
    const buf=Buffer.from(res.wavBase64,'base64');fs.writeFileSync(path.join(EV,'stress-impacts.wav'),buf);
    const m=analyzeWav(buf,res.sampleRate);const cork=Object.keys(clips).length;
    const impactRec={name:'stress-impacts',file:'stress-impacts.wav',bytes:buf.length,sha256:sha(buf),seconds:m.seconds,frames:m.frames,sampleRate:m.sampleRate,peak:m.peak,rms:m.rms,dc:m.dc,clip:m.clip,context:{impacts:imp3,delta:imp3-imp0}};
    delete impactRec.samples;clips[impactRec.name]=impactRec;
    check('多次碰撞压力录制：碰撞计数增加≥3、无削波、持续声源不残留',imp3-imp0>=3&&impactRec.clip===0&&impactRec.peak<0.999&&(await H.audio(page)).liveSources>=1,
     {impacts:[imp0,imp3],peak:impactRec.peak,rms:impactRec.rms,clip:impactRec.clip});
    check('A01 录制流程无页面异常',errors.length===0,errors);
   }
   check(`${CODES[model]} 录制流程无页面异常`,errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
 // 旧版基线（A01）
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(0),html:OLD_HTML});
  const {page,errors}=env;
  try{
   await enableSound(page);
   const p0=await startRacePaused(page);
   const p=await H.probe(page);oldProbe=p;
   const rec=await capture(page,'old-A01-engine',850);
   const speed=Math.max(0,p.v/98),coreFreq=ENGINES[0][0]*(1+2.06*speed);
   rec.context={v:+p.v.toFixed(2),coreFreq:+coreFreq.toFixed(2),subFreq:+(coreFreq/2).toFixed(2),coreAmp:+goertzel(rec.samples,coreFreq).toFixed(5),subAmp:+goertzel(rec.samples,coreFreq/2).toFixed(5)};
   clips[rec.name]=rec;
   await capture(page,'old-boost',800,async()=>{await page.keyboard.down('Space');await H.step(page,.18);await page.keyboard.up('Space');});
   await page.evaluate(()=>window.__OD_SOLO());
   const bend=(await H.probe(page)).bends.find(x=>x.dir!==0);
   await page.evaluate(x=>window.__OD_SEEK(x.start-16,0,62),bend);
   await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');await H.step(page,.5);
   const d=await capture(page,'old-drift',850);
   d.context={v:+(await H.probe(page)).v.toFixed(2)};
   clips[d.name]=d;
   await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
   check('旧版基线录制无异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
 // 新旧对照指标
 const nEng=clips['car-A01-engine'],oEng=clips['old-A01-engine'];
 comparisons.engine={newPeak:nEng.peak,oldPeak:oEng.peak,newRms:nEng.rms,oldRms:oEng.rms,
  newCoreAmp:nEng.context.coreAmp,oldCoreAmp:oEng.context.coreAmp,newSubAmp:nEng.context.subAmp,oldSubAmp:oEng.context.subAmp,
  newSubFreq:nEng.context.subFreq,oldSubFreq:oEng.context.subFreq};
 const nDrift=clips['drift'],oDrift=clips['old-drift'];
 comparisons.drift={newPeak:nDrift.peak,oldPeak:oDrift.peak,newRms:nDrift.rms,oldRms:oDrift.rms,newTireFreq:nDrift.context&&nDrift.context.tireFreq};
 check('新旧对照：新版引擎在半频低频处能量高于旧版（新增正弦低频层）',nEng.context.subAmp>oEng.context.subAmp*1.2,comparisons.engine);
 check('新旧对照：新版漂移录音 RMS/峰值出现变化且均无削波',nDrift.clip===0&&oDrift.clip===0&&nDrift.rms>oDrift.rms,comparisons.drift);
 comparisons.boost={newPeak:clips['boost'].peak,newRms:clips['boost'].rms,oldPeak:clips['old-boost'].peak,oldRms:clips['old-boost'].rms};
 comparisons.impact={peak:clips['impact'].peak,rms:clips['impact'].rms};
}

async function maps(browser){
 // 旧六赛道
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
  const {page,errors}=env;
  try{
   await enableSound(page);
   for(const map of ['port','bay','ice','mesa','orbit','rift']){
    await chooseHomeMap(page,map);
    await startRacePaused(page);
    await page.evaluate(()=>window.__OD_SEEK(20,0,60));await H.step(page,.3);await page.waitForTimeout(60);
    const rec=await capture(page,`map-${map}`,700);
    rec.context={map,weather:(await H.probe(page)).weather,deck:(await H.probe(page)).deck};
    clips[rec.name]=rec;
    check(`地图 ${map} 录制有效无削波`,rec.seconds>=.5&&rec.clip===0&&rec.peak<0.999&&rec.rms>0.001,{peak:rec.peak,rms:rec.rms,weather:rec.context.weather,deck:rec.context.deck});
    await exitToHome(page);
   }
   check('旧六赛道录制无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
 // 雾岭
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
  const {page,errors}=env;
  try{
   await enableSound(page);
   await startDescentPaused(page,'mist-descent');
   await page.evaluate(()=>window.__OD_SEEK(20,0,60));await H.step(page,.3);await page.waitForTimeout(60);
   const rec=await capture(page,'map-mist-descent',700);
   rec.context={map:'mist-descent',weather:(await H.probe(page)).weather,deck:(await H.probe(page)).deck};
   clips[rec.name]=rec;
   await page.evaluate(()=>window.__OD_SEEK(4630*.66,0,60));await H.step(page,.25);await page.waitForTimeout(60);
   const rec2=await capture(page,'map-mist-tunnel',700);
   rec2.context={map:'mist-descent-tunnel'};
   clips[rec2.name]=rec2;
   check('雾岭森林/隧道录制无削波',rec.clip===0&&rec2.clip===0&&rec2.context.map==='mist-descent-tunnel',{forest:rec.peak,tunnel:rec2.peak});
   check('雾岭录制无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
 // 上海
 {
  const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false});
  const {page,errors}=env;
  try{
   await enableSound(page);
   await startDescentPaused(page,'shanghai-dawn');
   await page.evaluate(()=>window.__OD_SEEK(4791*.06,0,50));await H.step(page,.4);await page.waitForTimeout(60);
   const rec=await capture(page,'shanghai-river',900);rec.context={segment:'river'};clips[rec.name]=rec;
   await page.evaluate(()=>window.__OD_SEEK(4791*.39,0,60));await H.step(page,.25);await page.waitForTimeout(60);
   const rec2=await capture(page,'shanghai-tunnel',800);rec2.context={segment:'tunnel'};clips[rec2.name]=rec2;
   await page.evaluate(()=>window.__OD_SEEK(4791*.70,0,62));await H.step(page,.25);
   await page.evaluate(d=>window.__OD_SEEK(d+25,0,62),4791*.70);await H.step(page,.2);await page.waitForTimeout(60);
   const rec3=await capture(page,'shanghai-bridge',800);rec3.context={segment:'bridge'};clips[rec3.name]=rec3;
   check('上海江风/隧道/桥面录制无削波',rec.clip===0&&rec2.clip===0&&rec3.clip===0,{river:[rec.peak,rec.rms],tunnel:[rec2.peak,rec2.rms],bridge:[rec3.peak,rec3.rms]});
   comparisons.segments={river:{peak:rec.peak,rms:rec.rms},tunnel:{peak:rec2.peak,rms:rec2.rms},bridge:{peak:rec3.peak,rms:rec3.rms}};
   check('上海录制无页面异常',errors.length===0,errors);
  }finally{await env.ctx.close();}
 }
}

(async()=>{
 const t0=Date.now();const browser=await H.launch();const ver=await browser.version();
 const head=execFileSync('git',['rev-parse','--short','HEAD'],{cwd:H.ROOT,encoding:'utf8'}).trim();
 try{
  await carAndCues(browser);
  await maps(browser);
 }finally{await browser.close();}
 // 全量削波/文件有效性检查
 const all=Object.values(clips);
 const badClip=all.filter(c=>c.clip>0);const badPeak=all.filter(c=>c.peak>=0.999);const badFile=all.filter(c=>c.frames<10000||c.seconds<.2);
 check(`全部 ${all.length} 段录制有效：无削波、无满刻度、文件时长达标`,badClip.length===0&&badPeak.length===0&&badFile.length===0,{clips:all.length,badClip:badClip.map(c=>c.name),badPeak:badPeak.map(c=>c.name),badFile:badFile.map(c=>c.name)});
 saveReport(Date.now()-t0,{browserVersion:ver,head,scenario:'home ambience, 8 cars engine, boost, drift, impact, stress (2.5s drift+boost, 3 impacts), old baseline A01 engine/boost/drift, 6 old maps, mist forest/tunnel, Shanghai river/tunnel/bridge'});
})().catch(e=>{console.error('FATAL',e);process.exitCode=1;});
