// 第三阶段音效：八款车引擎低频层、漂移/氮气/碰撞/加速带/界面反馈、旧版对照与静音可视反馈。
// 桌面 Chrome headless 视口模拟；合成存档/隔离存储/内存 SDK；仅观测与录制真实 Web Audio 图，不代表主观听感。
'use strict';
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/audio-upgrade-stage-three/features');
const SHOTS=path.join(EV,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[],data={};
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,900));};
const shot=async(page,name)=>{const f=path.join(SHOTS,name+'.png');await page.screenshot({path:f});screenshots.push('shots/'+name+'.png');return f;};
const CODES=['A01','S02','D03','N04','X05','Z06','L07','V08'];
const MODEL_NAMES=['白昼','赤焰','幻影','雷霆','极光','奇点','流岚','远航'];
const ENGINES=[[44,2.018,'triangle','sawtooth'],[56,2.97,'sawtooth','triangle'],[49,1.51,'triangle','square'],[32,1.025,'sawtooth','sawtooth'],[62,2.52,'sine','triangle'],[38,3.98,'triangle','sine'],[53,2.36,'triangle','sine'],[40,1.74,'triangle','sawtooth']];
const CHANNELS=['master','music','motor','world','ui'];
const DEFAULTS=[.576,.4,.8,.6,.6];
const GARAGE_KEY='nightshift-garage-v1';
const seedFor=model=>({[GARAGE_KEY]:JSON.stringify({selected:model,numbers:[0,1,2,3,4,5,8,9],custom:Array.from({length:8},()=>[0,0])})});
const HEAD=execFileSync('git',['rev-parse','--short','HEAD'],{cwd:H.ROOT,encoding:'utf8'}).trim();
const OLD_HTML=execFileSync('git',['show','HEAD:overdrive.html'],{cwd:H.ROOT,encoding:'utf8',maxBuffer:8e6});
const close=(a,b,t=.002)=>Math.abs(a-b)<=t;
const chOk=(ch,vals= DEFAULTS)=>!!ch&&CHANNELS.every((k,i)=>close(ch[k],vals[i],.003));
const sustained5=a=>a.liveSources===5&&a.startedTotal-a.stoppedTotal===5&&a.live.filter(x=>x.kind==='OscillatorNode').length===4&&a.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&(a.liveByKind.buffer||0)===1&&!!a.bodyFilter;
const lastCue=(p,name)=>[...(p.cueStats||[])].reverse().find(c=>c.name===name)||null;

async function enableSound(page){
 if(!(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'))){
  if(!(await page.locator('#sound').isVisible()))await page.click('#moreTools');
  await page.click('#sound');
 }
 await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
 await page.waitForTimeout(80);
 const a=await H.audio(page);
 return a;
}
async function startRace(page){
 await page.click('#start');
 await page.waitForFunction(()=>['count','race'].includes(window.__OD_PROBE().phase),null,{timeout:8000});
 await H.step(page,4);await page.waitForTimeout(120);
 return H.probe(page);
}
async function exitRace(page){
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:5000});
 await page.click('#exit');
 await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:8000});
 await page.waitForTimeout(100);
}
function analyzeEngine(a,p,model,isNew){
 const [base,ratio,coreWave,rotorWave]=ENGINES[model];
 const s=Math.max(0,p.v/98),power=p.boost||p.boostLeft>0?1:0;
 const expectedCore=base*(1+2.06*s+.54*power);
 const oscs=a.live.filter(x=>x.kind==='OscillatorNode');
 const buffers=a.live.filter(x=>x.kind==='AudioBufferSourceNode');
 const coreCandidates=oscs.filter(o=>o.type===coreWave).map(o=>({...o,diff:Math.abs(o.freq-expectedCore)})).sort((x,y)=>x.diff-y.diff);
 const core=coreCandidates[0]&&coreCandidates[0].diff<Math.max(6,expectedCore*.14)?coreCandidates[0]:null;
 let rotor=null;
 if(core){
  const cands=oscs.filter(o=>o.id!==core.id&&o.type===rotorWave).map(o=>({...o,ratio:o.freq/core.freq})).filter(o=>Math.abs(o.ratio-ratio)<.35).sort((x,y)=>Math.abs(x.ratio-ratio)-Math.abs(y.ratio-ratio));
  rotor=cands[0]||null;
 }
 let sub=null;
 const sines=oscs.filter(o=>o.type==='sine');
 if(core)sub=sines.find(o=>o.id!==core.id&&Math.abs(o.freq-core.freq/2)<=Math.max(1.5,core.freq*.025))||null;
 const bodyFreq=225+615*s+430*power;
 const bodyOk=!!a.bodyFilter&&a.bodyFilter.q!==undefined&&Math.abs(a.bodyFilter.freq-bodyFreq)<=Math.max(30,bodyFreq*.1);
 return {base,ratio,coreWave,rotorWave,s:+s.toFixed(3),power,expectedCore:+expectedCore.toFixed(2),core,rotor,sub,body:a.bodyFilter,bodyExpected:+bodyFreq.toFixed(2),bodyOk,
  subGain:a.subGain,subToBody:a.subToBody,subGainExpected:+(.16+.08*s+.08*power).toFixed(3),buffers,oscCount:oscs.length};
}

async function garageAndSwitching(browser){
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(0)});
 const {page,errors}=env;
 try{
  const a0=await enableSound(page);
  check('车库切换 首页开启声音：默认通道与 ambience',a0.channels&&chOk(a0.channels)&&a0.liveSources===1&&a0.liveByKind.buffer===1,{channels:a0.channels,live:a0.live});
  await page.click('#garageButton');
  await page.waitForFunction(()=>!document.getElementById('garage').hidden);
  await page.waitForTimeout(200);
  const records=[];
  for(let model=0;model<8;model++){
   if(model>0){
    const cur=(await H.probe(page)).garage.model;
    await page.click('#nextCar');
    await page.waitForFunction(m=>window.__OD_PROBE().garage&&window.__OD_PROBE().garage.model===m,(cur+1)%8,{timeout:5000});
   }
   await page.waitForTimeout(140);
   const p=await H.probe(page),a=await H.audio(page);
   const expectIdle=ENGINES[model][0]*2;
   const oscs=a.live.filter(x=>x.kind==='OscillatorNode');
   const rec={model,code:CODES[model],name:MODEL_NAMES[model],expectIdle,idleFreq:oscs[0]?oscs[0].freq:null,type:oscs[0]?oscs[0].type:null,
    live:a.liveSources,started:a.startedTotal,stopped:a.stoppedTotal,channels:a.channels,cues:p.cues.slice(-1),newestCue:p.cueStats.slice(-1)};
   records.push(rec);
   check(`车库 ${CODES[model]} ${MODEL_NAMES[model]}：怠速三角波 ${expectIdle}Hz、2 持续源（ambience+idle）且无累积`,
    p.garage&&p.garage.model===model&&a.liveSources===2&&a.startedTotal-a.stoppedTotal===2&&(a.liveByKind.buffer||0)===1&&(a.liveByKind['osc:triangle']||0)===1&&oscs.length===1&&Math.abs(oscs[0].freq-expectIdle)<=6&&chOk(a.channels)&&a.live.every(x=>x.channels.includes('world')||x.channels.includes('motor')),
    {rec,channels:a.channels});
  }
  await shot(page,'garage-last-car');
  await page.click('#useCar');
  await page.waitForFunction(()=>document.getElementById('garage').hidden);
  await page.waitForTimeout(180);
  const pAfter=await H.probe(page),aAfter=await H.audio(page);
  check('车库连续切换八车后选用：返回首页仅剩 ambience，怠速振荡器无残留',
   pAfter.garage===null&&aAfter.liveSources===1&&aAfter.liveByKind.buffer===1&&!aAfter.live.some(x=>x.kind==='OscillatorNode')&&aAfter.live[0].channels.includes('world')&&aAfter.startedTotal-aAfter.stoppedTotal===1,
   {selected:pAfter.selected,live:aAfter.live,started:aAfter.startedTotal,stopped:aAfter.stoppedTotal});
  data.garage=records;
  check('车库切换无页面异常、无写类 RPC',errors.length===0&&(await env.rpc()).filter(r=>['save_upload','account_set_username','submit_result'].includes(r.name)).length===0,{errors});
 }finally{await env.ctx.close();}
}

async function carEngineForVersion(browser,model,isNew){
 const html=isNew?null:OLD_HTML;
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(model),html});
 const {page,errors}=env;
 try{
  await enableSound(page);
  const pStart=await startRace(page);
  const p=await H.probe(page),a=await H.audio(page);
  const info=analyzeEngine(a,p,model,isNew);
  const tag=isNew?'新版':'旧版';
  const code=`${CODES[model]} ${MODEL_NAMES[model]}`;
  if(isNew){
   check(`${code} ${tag} 比赛：5 持续源（4 振荡器+1 噪声 buffer）与默认五路通道`,sustained5(a)&&chOk(a.channels),{live:a.live,by:a.liveByKind,channels:a.channels});
   check(`${code} ${tag} 引擎核心 ${ENGINES[model][2]}≈${info.expectedCore}Hz / 转子 ${ENGINES[model][3]} 比例≈${ENGINES[model][1]}`,
    !!info.core&&!!info.rotor&&Math.abs(info.core.freq-info.expectedCore)<=Math.max(6,info.expectedCore*.14)&&info.core.channels.includes('motor')&&info.rotor.channels.includes('motor'),
    {core:info.core,rotor:info.rotor,expected:info.expectedCore,ratio:info.ratio});
   check(`${code} 新版低频层：正弦半频≈核心/2、接入机身低通、增益随速度/负载（期望 ${info.subGainExpected}）`,
    !!info.sub&&!!info.core&&Math.abs(info.sub.freq-info.core.freq/2)<=Math.max(1.5,info.core.freq*.025)&&info.sub.channels.includes('motor')&&info.subToBody===true&&close(info.subGain,info.subGainExpected,.045),
    {sub:info.sub,core:info.core,subGain:info.subGain,subExpected:info.subGainExpected,subToBody:info.subToBody});
   check(`${code} 新版机身低通截止≈${info.bodyExpected}Hz 且随速度/负载变化`,info.bodyOk,{body:info.body,expected:info.bodyExpected});
   check(`${code} 新版比赛无页面异常`,errors.length===0,errors);
  }else{
   check(`${code} ${tag} 比赛：4 持续源（3 振荡器+1 噪声 buffer），无第三阶段低频层`,
    a.liveSources===4&&a.startedTotal-a.stoppedTotal===4&&a.live.filter(x=>x.kind==='OscillatorNode').length===3&&a.live.filter(x=>x.kind==='AudioBufferSourceNode').length===1&&a.subToBody!==true&&a.subGain===null,
    {live:a.live,by:a.liveByKind,subGain:a.subGain,subToBody:a.subToBody});
   check(`${code} 旧版引擎核心/转子波形与比例一致（用于新旧对照）`,
    !!info.core&&!!info.rotor&&info.core.channels.includes('motor')&&info.rotor.channels.includes('motor')&&Math.abs(info.rotor.freq/info.core.freq-ENGINES[model][1])<.35,
    {core:info.core,rotor:info.rotor});
  }
  return {info,p:{phase:p.phase,v:+p.v.toFixed(2),elapsed:+p.elapsed.toFixed(2)},errors};
 }finally{await env.ctx.close();}
}

async function cuesAndDriveNew(browser){
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(0)});
 const {page,errors}=env;
 try{
  await enableSound(page);
  // 界面点击反馈（首页）
  await page.click('#difficulty');
  await page.waitForTimeout(80);
  let p=await H.probe(page);
  const homeClick=lastCue(p,'click');
  check('新版界面点击：短促噪声纹理 + 原提示（3 个短音源）',homeClick&&homeClick.newSources===3,homeClick);
  let pStart=await startRace(page);
  const baseProbe=await H.probe(page);
  // 氮气
  await page.keyboard.down('Space');await H.step(page,.2);await page.waitForTimeout(40);await page.keyboard.up('Space');
  p=await H.probe(page);let a=await H.audio(page);
  const boostCue=lastCue(p,'boost');
  check('新版氮气：boost 短促气流含低频气流噪声（3 个短音源）且持续声源仍为 5',!!boostCue&&boostCue.newSources===3&&sustained5(a),{boostCue,by:a.liveByKind,live:a.liveSources});
  data.nitro={cue:boostCue,v:p.v,subGain:a.subGain};
  await H.step(page,.3);
  // 后续单车测试：移除对手，避免超车提示覆盖漂移/刹车反馈文字（声源仍为完整比赛 5 持续源+单车对手静音层）
  await page.evaluate(()=>window.__OD_SOLO());
  // 漂移
  const bend=p.bends.find(b=>b.dir!==0);
  await page.evaluate(b=>window.__OD_SEEK(b.start-16,0,62),bend);
  await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');
  await H.step(page,.55);await page.waitForTimeout(80);
  p=await H.probe(page);a=await H.audio(page);
  const driftStart=p.drift,vDrift=p.v;
  const s=Math.max(0,vDrift/98);
  const tire=a.worldBranches.find(b=>b.filterType==='bandpass'&&b.filterQ!==null&&Math.abs(b.filterQ-.8)<.03&&b.filterFreq>1500&&b.filterFreq<3000);
  await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
  await H.step(page,.12);await page.waitForTimeout(80);
  const notice=await page.evaluate(()=>document.getElementById('notice').textContent);
  check('新版漂移：复用噪声源的轮胎带通层生效（≈1750+450*s Hz，Q≈0.8，环境通道）且持续声源仍为 5',
   driftStart&&driftStart.dir===bend.dir&&driftStart.angle>.5&&!!tire&&Math.abs(tire.filterFreq-(1750+s*450))<80&&tire.value>0.02&&tire.value<=.1&&sustained5(a),
   {drift:driftStart,v:vDrift,s:+s.toFixed(3),tire,expectedFreq:+(1750+s*450).toFixed(1),by:a.liveByKind});
  check('新版漂移：文字提示仍可见（#notice）',/漂移|出弯|冲刺/.test(notice),{notice});
  data.drift={drift:driftStart,tire,notice};
  // 刹车：声源保持 5，低频层与核心随速度下降
  await page.evaluate(()=>window.__OD_SEEK(100,0,72));await H.step(page,.08);await page.waitForTimeout(40);
  let b0=await H.audio(page),p0=await H.probe(page);
  await page.keyboard.down('ArrowDown');await H.step(page,.45);await page.waitForTimeout(40);await page.keyboard.up('ArrowDown');
  let b1=await H.audio(page),p1=await H.probe(page);
  const pickCore=(aud,pr)=>{
   const exp=ENGINES[0][0]*(1+2.06*Math.max(0,pr.v/98)+.54*((pr.boost||pr.boostLeft>0)?1:0));
   return aud.live.filter(x=>x.kind==='OscillatorNode'&&x.type===ENGINES[0][2]).map(x=>({...x,d:Math.abs(x.freq-exp)})).sort((x,y)=>x.d-y.d)[0]||null;
  };
  const oscCore0=pickCore(b0,p0),oscCore1=pickCore(b1,p1);
  check('新版刹车：速度下降、持续声源仍 5、核心与低频层频率随速度降低且无新增持续声源',
   p1.v<p0.v*.8&&sustained5(b1)&&b1.startedTotal-b1.stoppedTotal===5&&!!oscCore0&&!!oscCore1&&oscCore1.freq<oscCore0.freq&&b1.subGain<b0.subGain,
   {v0:+p0.v.toFixed(1),v1:+p1.v.toFixed(1),core0:oscCore0&&oscCore0.freq,core1:oscCore1&&oscCore1.freq,sub0:b0.subGain,sub1:b1.subGain});
  data.brake={v0:+p0.v.toFixed(1),v1:+p1.v.toFixed(1),sub0:b0.subGain,sub1:b1.subGain};
  // 加速带
  const pad=(p.padList&&p.padList[0])||[74,4.5];
  await page.evaluate(({d,x})=>window.__OD_SEEK(d,x,55),{d:pad[0]-6,x:pad[1]});
  await H.step(page,.05);const padBefore=await H.probe(page);
  await H.step(page,.4);await page.waitForTimeout(60);
  p=await H.probe(page);a=await H.audio(page);
  const padCue=lastCue(p,'pad');
  const padNotice=await page.evaluate(()=>document.getElementById('notice').textContent);
  check('新版加速带：触发提示与 pad 短音（4 源）且无持续声源累积',
   p.padHits>padBefore.padHits&&padCue&&padCue.newSources===4&&sustained5(a),{padHits:[padBefore.padHits,p.padHits],padCue,by:a.liveByKind});
  check('新版加速带：文字提示可见',/加速带/.test(padNotice),{padNotice});
  data.pad={padCue,padNotice,hits:[padBefore.padHits,p.padHits]};
  // 碰撞
  await page.evaluate(()=>window.__OD_SEEK(100,8.3,60));
  const impBefore=await H.probe(page);
  await page.keyboard.down('ArrowLeft');
  let hitP=impBefore;
  for(let i=0;i<12;i++){await H.step(page,.15);hitP=await H.probe(page);if(hitP.impacts>impBefore.impacts)break;}
  await page.keyboard.up('ArrowLeft');await page.waitForTimeout(50);
  a=await H.audio(page);
  const impCue=lastCue(hitP,'impact');
  const hitNotice=await page.evaluate(()=>document.getElementById('notice').textContent);
  check('新版碰撞：高频冲击短音（3 源）、碰撞计数增加且持续声源仍为 5',
   hitP.impacts>impBefore.impacts&&impCue&&impCue.newSources===3&&sustained5(a),{impacts:[impBefore.impacts,hitP.impacts],impCue,by:a.liveByKind});
  data.impact={impCue,impacts:[impBefore.impacts,hitP.impacts],notice:hitNotice};
  await exitRace(page);
  await page.click('#difficulty');await page.waitForTimeout(80);
  p=await H.probe(page);
  const aExit=await H.audio(page);
  check('新版退出比赛：仅剩首页 ambience，无引擎/漂移残留',aExit.liveSources===1&&aExit.liveByKind.buffer===1&&!aExit.live.some(x=>x.kind==='OscillatorNode'),{live:aExit.live,started:aExit.startedTotal,stopped:aExit.stoppedTotal});
  check('新版驾驶与提示无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close();}
}

async function cuesOldBaseline(browser){
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(0),html:OLD_HTML});
 const {page,errors}=env;
 try{
  await enableSound(page);
  await page.click('#difficulty');await page.waitForTimeout(80);
  let p=await H.probe(page);const homeClick=lastCue(p,'click');
  check('旧版基线 界面点击为 2 个短音源（无新增噪声纹理）',homeClick&&homeClick.newSources===2,homeClick);
  await startRace(page);
  await page.evaluate(()=>window.__OD_SOLO());
  await page.keyboard.down('Space');await H.step(page,.2);await page.waitForTimeout(40);await page.keyboard.up('Space');
  p=await H.probe(page);const boostCue=lastCue(p,'boost');
  check('旧版基线 氮气 boost 为 2 个短音源',boostCue&&boostCue.newSources===2,boostCue);
  await H.step(page,.3);
  const bend=p.bends.find(b=>b.dir!==0);
  await page.evaluate(b=>window.__OD_SEEK(b.start-16,0,62),bend);
  await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');await H.step(page,.55);await page.waitForTimeout(60);
  p=await H.probe(page);let a=await H.audio(page);
  const oldTire=a.worldBranches.find(b=>b.filterType==='bandpass'&&b.filterQ!==null&&Math.abs(b.filterQ-.8)<.03&&b.filterFreq>1500&&b.filterFreq<3000);
  check('旧版基线 漂移无轮胎带通层（world 分支仅旧 4 支路）',!oldTire&&a.worldBranches.filter(x=>x.filterType).length===4,{branches:a.worldBranches});
  data.oldDrift={drift:p.drift,branches:a.worldBranches};
  await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
  await page.waitForTimeout(320);
  await page.evaluate(()=>window.__OD_SEEK(100,8.3,60));
  const impBefore=await H.probe(page);
  await page.keyboard.down('ArrowLeft');let hitP=impBefore;
  for(let i=0;i<12;i++){await H.step(page,.15);hitP=await H.probe(page);if(hitP.impacts>impBefore.impacts)break;}
  await page.keyboard.up('ArrowLeft');await page.waitForTimeout(40);
  const impCue=lastCue(hitP,'impact');
  check('旧版基线 碰撞 impact 为 2 个短音源',hitP.impacts>impBefore.impacts&&impCue&&impCue.newSources===2,{impCue,impacts:[impBefore.impacts,hitP.impacts]});
  data.oldCues={homeClick,boostCue,impCue};
  check('旧版基线无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close();}
}

async function mutedVisual(browser){
 const env=await H.newPage(browser,{viewport:{width:375,height:667},loggedIn:false,seedSave:seedFor(0)});
 const {page,errors}=env;
 try{
  // 不开启声音：保持声音关闭（默认静音）
  const a0=await H.audio(page);
  await startRace(page);
  await page.evaluate(()=>window.__OD_SOLO());
  const p0=await H.probe(page);
  const bend=p0.bends.find(b=>b.dir!==0);
  await page.evaluate(b=>window.__OD_SEEK(b.start-16,0,62),bend);
  await page.keyboard.down(bend.dir>0?'ArrowRight':'ArrowLeft');
  await H.step(page,.55);await page.waitForTimeout(150);
  const p=await H.probe(page);const a=await H.audio(page);
  const driftStart=p.drift;
  const sceneFile=await shot(page,'muted-drift-scene');
  await page.keyboard.up(bend.dir>0?'ArrowRight':'ArrowLeft');
  await H.step(page,.12);await page.waitForTimeout(80);
  const notice=await page.evaluate(()=>document.getElementById('notice').textContent);
  const lit=await page.evaluate(()=>['left','right'].map(id=>({id,lit:document.getElementById(id).classList.contains('lit')})));
  await page.evaluate(()=>window.__OD_SET_ENERGY(1));
  await page.evaluate(()=>{window.__OD_RENDER();window.__OD_TELEMETRY();});
  await page.waitForTimeout(120);
  const nitro=await page.evaluate(()=>({label:document.getElementById('nitroLabel').textContent,cls:document.getElementById('nitro').className}));
  const fullFile=await shot(page,'muted-drift-full');
  // 截图非空校验（浏览器解码像素统计）
  const buf=fs.readFileSync(sceneFile);
  const pix=await page.evaluate(async b64=>{
   const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
   const c=document.createElement('canvas');c.width=160;c.height=90;const g=c.getContext('2d');g.drawImage(img,0,0,160,90);
   const d=g.getImageData(0,0,160,90).data;const colors=new Set();let bright=0;
   for(let i=0;i<d.length;i+=4){const lum=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];if(lum>14)bright++;colors.add((d[i]>>4)<<8|(d[i+1]>>4)<<4|(d[i+2]>>4));}
   return {brightRatio:+(bright/(160*90)).toFixed(3),colors:colors.size};
  },buf.toString('base64'));
  check('声音关闭： AudioContext 未创建、无活动声源（未解除静音）',(a0.ctxState===null||a0.ctxState==='suspended')&&a.liveSources===0&&(await page.evaluate(()=>document.getElementById('sound').getAttribute('aria-pressed')))==='false',
   {before:a0.ctxState,after:a.ctxState,live:a.liveSources});
  check('声音关闭：漂移/弯道反馈仍可视（漂移状态、#notice 漂移/出弯提示）',
   driftStart&&driftStart.dir===bend.dir&&driftStart.distance>10&&/漂移|出弯|冲刺/.test(notice),{drift:driftStart,notice,lit});
  check('声音关闭：氮气就绪按钮文字/状态仍更新',nitro.label==='超频'&&/ready/.test(nitro.cls),nitro);
  check('声音关闭：赛道与 HUD 画面实际渲染（截图非空、色彩与亮度分布有效）',pix.brightRatio>0.12&&pix.colors>24,{pix,scene:'shots/muted-drift-scene.png',full:'shots/muted-drift-full.png'});
  data.muted={drift:driftStart,notice,lit,nitro,pix};
  check('声音关闭驾驶无页面异常',errors.length===0,errors);
 }finally{await env.ctx.close();}
}

(async()=>{
 const t0=Date.now();const browser=await H.launch();
 data.env={browser:'desktop Chrome '+await browser.version()+' headless + Playwright viewport simulation (not physical phone)',
  audio:'real Web Audio graph in headless Chrome; test-only instrumentation; no speaker listening verification'};
 data.baseline={head:HEAD,html:'git show HEAD:overdrive.html',sha256:require('crypto').createHash('sha256').update(OLD_HTML).digest('hex')};
 try{
  await garageAndSwitching(browser);
  const newEngines={},oldEngines={};
  for(let model=0;model<8;model++){
   newEngines[model]=await carEngineForVersion(browser,model,true);
   oldEngines[model]=await carEngineForVersion(browser,model,false);
  }
  data.newEngines=newEngines;data.oldEngines=oldEngines;
  const distinct=new Set(ENGINES.map(e=>e[0]+'/'+e[1]+'/'+e[2]+'/'+e[3]));
  check('八款车引擎波形/基频/转子比例两两不同，且新版均保留旧版核心与转子',distinct.size===8&&ENGINES.every((e,i)=>newEngines[i].info.core&&oldEngines[i].info.core&&newEngines[i].info.sub&&!oldEngines[i].info.sub),{distinct:distinct.size});
  await cuesAndDriveNew(browser);
  await cuesOldBaseline(browser);
  await mutedVisual(browser);
 }finally{await browser.close();}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  env:data.env,baseline:data.baseline,results,screenshots,data};
 fs.writeFileSync(path.join(EV,'vehicles.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(EV,'vehicles.log'),results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900))).join('\n')+`\n\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)\n`);
 console.log(`\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e);process.exitCode=1;});
