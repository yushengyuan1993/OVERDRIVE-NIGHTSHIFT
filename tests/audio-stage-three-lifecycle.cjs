// 第三阶段音效优化：三视口 × 登录/未登录 的混音控件、静音、暂停/重开/隐藏、上海分段与声源生命周期验收。
// 桌面 Chrome headless 视口模拟（非实体手机）；合成会话/隔离存储/内存 SDK；不访问真实云端或写入。
'use strict';
const fs=require('fs'),path=require('path');
const H=require('./shanghai-browser-harness.cjs');
const EV=path.join(H.ROOT,'docs/superpowers/evidence/audio-upgrade-stage-three/lifecycle');
const SHOTS=path.join(EV,'shots');
fs.mkdirSync(SHOTS,{recursive:true});
const results=[],screenshots=[];
const check=(name,ok,detail={})=>{results.push({name,ok:!!ok,detail:typeof detail==='string'?detail:JSON.stringify(detail)});if(!ok)console.log('FAIL',name,JSON.stringify(detail).slice(0,900));};
const shot=async(page,name)=>{const f=path.join(SHOTS,name+'.png');await page.screenshot({path:f});screenshots.push('shots/'+name+'.png');};
const VIEWPORTS=[
 {key:'p375',name:'竖屏375x667',viewport:{width:375,height:667}},
 {key:'l667',name:'横屏667x375',viewport:{width:667,height:375}},
 {key:'pc',name:'PC1280x800',viewport:{width:1280,height:800}},
];
const LABELS=['总音量','背景音乐','赛车音效','环境音效','界面音效'];
const CHANNELS=['master','music','motor','world','ui'];
const DEFAULTS=[80,40,80,60,60];
const DEFAULTS_CH=[.576,.4,.8,.6,.6]; // 与 CHANNELS 同序：master/music/motor/world/ui
const FORBIDDEN=['save_upload','account_set_username','account_login_identity','submit_result','session_revoke','daily_submit','chapter_reward','claim_entry'];

const close=(a,b)=>Math.abs(a-b)<0.002;
const chOk=(ch,vals)=>ch&&CHANNELS.every((k,i)=>close(ch[k],vals[i]));

async function setSlider(page,i,v){
 return page.evaluate(({i,v})=>{const el=document.querySelectorAll('#mixLevels input')[i];el.value=String(v);
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return +el.value;},{i,v});
}
async function openMixer(page,vp){
 if(!(await page.evaluate(()=>document.getElementById('guide').open))){
  const exp=await page.evaluate(()=>document.getElementById('moreTools').getAttribute('aria-expanded'));
  if(exp!=='true'){const loc=page.locator('#moreTools');if(vp.key!=='pc')await loc.tap();else await loc.click();await page.waitForTimeout(80);}
  const help=page.locator('#help');await help.scrollIntoViewIfNeeded();if(vp.key!=='pc')await help.tap();else await help.click();
  await page.waitForFunction(()=>document.getElementById('guide').open,null,{timeout:8000});
 }
 const gm=page.locator('#guideMix');await gm.scrollIntoViewIfNeeded();if(vp.key!=='pc')await gm.tap();else await gm.click();
 await page.waitForFunction(()=>document.getElementById('mixer').open,null,{timeout:8000});
 await page.waitForTimeout(120);
}
async function closeMixer(page,vp){
 if(await page.evaluate(()=>document.getElementById('mixer').open)){
  const l=page.locator('#mixClose');if(vp.key!=='pc')await l.tap();else await l.click();
  await page.waitForFunction(()=>!document.getElementById('mixer').open,null,{timeout:5000});
 }
 if(await page.evaluate(()=>document.getElementById('guide').open)){
  const l=page.locator('#understood');await l.scrollIntoViewIfNeeded();if(vp.key!=='pc')await l.tap();else await l.click();
  await page.waitForFunction(()=>!document.getElementById('guide').open,null,{timeout:5000});
 }
 await page.waitForTimeout(80);
}
async function toggleSound(page,vp){
 const exp=await page.evaluate(()=>document.getElementById('moreTools').getAttribute('aria-expanded'));
 if(exp!=='true'){const m=page.locator('#moreTools');if(vp.key!=='pc')await m.tap();else await m.click();await page.waitForTimeout(80);}
 const s=page.locator('#sound');await s.scrollIntoViewIfNeeded();if(vp.key!=='pc')await s.tap();else await s.click();
 await page.waitForTimeout(120);
}
async function openModesSelect(page,vp,choice){
 await toggleMore(page,vp,'#moreModes');
 await page.waitForFunction(()=>document.getElementById('modes').open,null,{timeout:8000});
 await page.selectOption('#descentSelect',choice);
 await page.waitForTimeout(100);
 const b=page.locator('#descentStart');await b.scrollIntoViewIfNeeded();if(vp.key!=='pc')await b.tap();else await b.click();
 await page.waitForFunction(()=>document.getElementById('home').hidden&&!document.getElementById('pause').hidden,null,{timeout:12000});
}
async function toggleMore(page,vp,sel){
 if(sel==='#moreModes')await page.evaluate(()=>{const m=document.getElementById('modes');if(m.open)m.close()});
 const l=page.locator(sel);await l.scrollIntoViewIfNeeded();if(vp.key!=='pc')await l.tap();else await l.click();
}
const sustained5=s=>{
 const osc=s.live.filter(x=>x.kind==='OscillatorNode');
 const buf=s.live.filter(x=>x.kind==='AudioBufferSourceNode');
 const low=osc.filter(x=>x.type==='sine').find(o=>osc.some(c=>c!==o&&Math.abs(c.freq-2*o.freq)<=Math.max(.8,c.freq*.02)));
 return s.liveSources===5&&s.startedTotal-s.stoppedTotal===5&&osc.length===4&&buf.length===1&&
  (s.liveByKind['buffer']||0)===1&&!!low&&!!s.bodyFilter&&
  osc.every(o=>o.channels.includes('motor'))&&buf[0].channels.includes('motor')&&buf[0].channels.includes('world');
};
async function pauseVisible(page){await page.waitForFunction(()=>document.getElementById('panel').open,null,{timeout:8000});await page.waitForTimeout(100);}

async function runCombo(browser,vp,loggedIn){
 const tag=`${vp.key}/${loggedIn?'登录':'未登录'}`;
 const env=await H.newPage(browser,{viewport:vp.viewport,loggedIn,seedSave:{'nightshift-daily-player':`AUDIO_S3_${vp.key.toUpperCase()}_${loggedIn?'IN':'OUT'}`}});
 const {page,errors}=env;
 try{
  const home=await page.evaluate(()=>({
   label:document.getElementById('accountLabel').textContent.trim(),
   course:document.getElementById('courseName').textContent.trim(),
   overflow:document.documentElement.scrollWidth<=innerWidth+1,
  }));
  check(`${tag} 初始首页与账号态、无横向溢出`,home.label===(loggedIn?'已登录':'账号')&&home.course==='夜港高架'&&home.overflow,home);

  // 真实用户手势开启声音
  await toggleSound(page,vp);
  await page.waitForFunction(()=>document.getElementById('sound').getAttribute('aria-pressed')==='true'&&window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:6000});
  let a=await H.audio(page);
  check(`${tag} 用户手势开启声音：AudioContext running、默认五路增益、首页 ambience 1 buffer`,
   a.ctxState==='running'&&a.channels&&chOk(a.channels,DEFAULTS_CH)&&a.liveSources===1&&a.liveByKind.buffer===1&&a.live[0].channels.includes('world'),{state:a.ctxState,channels:a.channels,live:a.live});

  // 混音器布局与滑块
  await openMixer(page,vp);
  const mix=await page.evaluate(()=>{
   const d=document.getElementById('mixer'),r=d.getBoundingClientRect();
   const rows=[...document.querySelectorAll('#mixLevels label')].map(l=>{const inp=l.querySelector('input'),out=l.querySelector('output');const ir=inp.getBoundingClientRect();
    return {name:l.firstChild.textContent.trim(),val:+inp.value,out:out.textContent,min:inp.min,max:inp.max,aria:inp.getAttribute('aria-label'),w:Math.round(ir.width),h:Math.round(ir.height)}});
   const btn=id=>{const e=document.getElementById(id),b=e.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),inView:b.top>=-1&&b.bottom<=innerHeight+1}};
   return {open:d.open,inView:r.top>=-1&&r.bottom<=innerHeight+1,scrollX:d.scrollWidth<=d.clientWidth+1,docOverflowX:document.documentElement.scrollWidth<=innerWidth+1,
    rows,reset:btn('mixReset'),mute:btn('mixMute'),close:btn('mixClose')};
  });
  await shot(page,`${tag.replace('/','_')}__mixer`);
  check(`${tag} 声音设置弹窗：五路滑块/数值/可访问名称、按钮可达、不溢出`,
   mix.open&&mix.inView&&mix.scrollX&&mix.docOverflowX&&mix.rows.length===5&&
   mix.rows.every((r,i)=>r.name===LABELS[i]&&r.val===DEFAULTS[i]&&r.out===DEFAULTS[i]+'%'&&r.min==='0'&&r.max==='100'&&r.aria===LABELS[i]&&r.w>=80&&r.h>=20)&&
   mix.reset.h>=44&&mix.mute.h>=44&&mix.close.h>=44,
   mix);

  // 逐个滑块调零/恢复
  for(let i=0;i<5;i++){
   await setSlider(page,i,0);await page.waitForTimeout(60);
   a=await H.audio(page);
   const key=CHANNELS[i];const expCh=DEFAULTS_CH.slice();expCh[i]=0;
   const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('nightshift-mix-v1')||'null'));
   check(`${tag} ${LABELS[i]}单独调零只清零 ${key} 通道且写入设置`,
    a.channels&&chOk(a.channels,expCh)&&stored&&stored.volumes&&stored.volumes[i]===0&&stored.on===true,
    {channels:a.channels,stored});
   await setSlider(page,i,DEFAULTS[i]);await page.waitForTimeout(60);
   a=await H.audio(page);
   check(`${tag} ${LABELS[i]}恢复到默认后通道与设置恢复`,a.channels&&chOk(a.channels,DEFAULTS_CH)&&(await page.evaluate(i=>JSON.parse(localStorage.getItem('nightshift-mix-v1')).volumes[i],i))===DEFAULTS[i],{channels:a.channels});
  }

  // 自定义组合并刷新，验证持久化与唤醒后通道
  const CUSTOM=[55,0,75,40,65];
  for(let i=0;i<5;i++)await setSlider(page,i,CUSTOM[i]);
  await page.waitForTimeout(80);
  const savedMix=await page.evaluate(()=>JSON.parse(localStorage.getItem('nightshift-mix-v1')||'null'));
  check(`${tag} 自定义五路音量写入 nightshift-mix-v1`,savedMix&&savedMix.on===true&&JSON.stringify(savedMix.volumes)===JSON.stringify(CUSTOM),savedMix);
  await closeMixer(page,vp);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.OD&&!document.getElementById('start').hidden&&!!window.__AUDIO_SUMMARY__,null,{timeout:20000});
  const beforeWake=await H.audio(page);
  check(`${tag} 刷新后未操作前不自动创建/恢复声源`,beforeWake.liveSources===0&&(beforeWake.ctxState===null||beforeWake.ctxState==='suspended'),{state:beforeWake.ctxState,live:beforeWake.liveSources});
  // 真实手势唤醒（点在空白/非声音控件）
  await page.mouse.click(6,6);await page.waitForTimeout(150);
  await page.waitForFunction(()=>window.__AUDIO_SUMMARY__().ctxState==='running',null,{timeout:5000});
  a=await H.audio(page);
  check(`${tag} 刷新后用户手势唤醒按已存音量生效、首页 ambience 恢复`,
   a.ctxState==='running'&&a.channels&&chOk(a.channels,[CUSTOM[0]*.0072,CUSTOM[1]*.01,CUSTOM[2]*.01,CUSTOM[3]*.01,CUSTOM[4]*.01])&&a.liveSources===1,
   {channels:a.channels,live:a.live});
  await openMixer(page,vp);
  const persisted=await page.evaluate(()=>[...document.querySelectorAll('#mixLevels input')].map(i=>+i.value));
  check(`${tag} 刷新后混音器滑块保留自定义数值`,JSON.stringify(persisted)===JSON.stringify(CUSTOM),persisted);
  await page.locator('#mixReset').scrollIntoViewIfNeeded();
  if(vp.key!=='pc')await page.locator('#mixReset').tap();else await page.locator('#mixReset').click();
  await page.waitForTimeout(100);
  a=await H.audio(page);
  const afterReset=await page.evaluate(()=>({vals:[...document.querySelectorAll('#mixLevels input')].map(i=>+i.value),store:JSON.parse(localStorage.getItem('nightshift-mix-v1'))}));
  check(`${tag} 恢复默认按钮重置五路滑块、通道与设置`,JSON.stringify(afterReset.vals)===JSON.stringify(DEFAULTS)&&afterReset.store.volumes.join(',')===DEFAULTS.join(',')&&a.channels&&chOk(a.channels,DEFAULTS_CH),{afterReset,channels:a.channels});
  // 混音器静音开关
  await page.locator('#mixMute').scrollIntoViewIfNeeded();
  if(vp.key!=='pc')await page.locator('#mixMute').tap();else await page.locator('#mixMute').click();
  await page.waitForTimeout(120);
  a=await H.audio(page);
  const muteDom=await page.evaluate(()=>({press:document.getElementById('mixMute').getAttribute('aria-pressed'),text:document.getElementById('mixMute').textContent,sound:document.getElementById('sound').getAttribute('aria-pressed'),store:JSON.parse(localStorage.getItem('nightshift-mix-v1'))}));
  check(`${tag} 混音器静音关闭声音：主增益归零、声源停止、状态与“声音”同步`,
   muteDom.press==='false'&&muteDom.text==='开启声音'&&muteDom.sound==='false'&&muteDom.store.on===false&&a.liveSources===0&&a.channels&&a.channels.master===0,
   {muteDom,channels:a.channels,live:a.liveSources});
  if(vp.key!=='pc')await page.locator('#mixMute').tap();else await page.locator('#mixMute').click();
  await page.waitForTimeout(120);
  a=await H.audio(page);
  check(`${tag} 混音器取消静音恢复默认五路与首页 ambience`,
   a.liveSources===1&&a.channels&&chOk(a.channels,DEFAULTS_CH)&&(await page.evaluate(()=>document.getElementById('mixMute').getAttribute('aria-pressed')==='true')),{channels:a.channels,live:a.live});
  await closeMixer(page,vp);

  // 上海单程：分段环境声 + 生命周期
  await openModesSelect(page,vp,'shanghai-dawn');
  await H.step(page,4);await page.waitForTimeout(120);
  let p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 上海单程开赛：5 持续声源类型（4 振荡器+1 buffer）与默认通道`,
   p.phase==='race'&&p.course==='shanghai-dawn'&&sustained5(a)&&chOk(a.channels,DEFAULTS_CH),{p:{phase:p.phase,course:p.course,v:p.v},live:a.live,channels:a.channels});
  check(`${tag} 上海滨江江风增益生效`,a.riverGain!==null&&a.riverGain>0.005,{riverGain:a.riverGain});
  await shot(page,`${tag.replace('/','_')}__shanghai-race`);
  // 隧道
  await page.evaluate(()=>window.__OD_SEEK(4791*.39,0,60));
  await H.step(page,.2);await page.waitForTimeout(80);
  a=await H.audio(page);
  check(`${tag} 上海隧道回声提升、江风衰减、保持 5 持续声源`,a.echoGain>0.05&&a.riverGain<0.005&&sustained5(a),{echo:a.echoGain,river:a.riverGain,live:a.liveSources});
  // 桥面接缝
  const beforeSeam=a.seam145;
  await page.evaluate(()=>window.__OD_SEEK(4791*.72,0,70));
  await H.step(page,2);await page.waitForTimeout(100);
  a=await H.audio(page);
  check(`${tag} 上海桥面接缝短音触发、江风关闭并保持 5 持续声源`,a.seam145>beforeSeam&&a.riverGain<0.005&&sustained5(a),{beforeSeam,seam:a.seam145,river:a.riverGain,live:a.liveSources});
  // 回到滨江（有非零江风/引擎），验证暂停面板入口与比赛中静音
  await page.evaluate(()=>window.__OD_SEEK(4791*.06,0,50));
  await H.step(page,.4);await page.waitForTimeout(80);
  a=await H.audio(page);
  const activeEnv=a.riverGain;
  await toggleMore(page,vp,'#pause');await pauseVisible(page);
  let paused=await H.audio(page);
  const pm=page.locator('#pauseMix');await pm.scrollIntoViewIfNeeded();
  const pauseMixHit=await H.hitInfo(page,'#pauseMix');
  check(`${tag} 暂停面板：声音设置入口可达、比赛声源清零且无短音残留`,
   activeEnv>0.005&&pauseMixHit.hit&&pauseMixHit.h>=44&&paused.liveSources===0&&paused.live.length===0&&paused.startedTotal===paused.stoppedTotal,{activeEnv,pauseMixHit,paused});
  if(vp.key!=='pc')await pm.tap();else await pm.click();
  await page.waitForFunction(()=>document.getElementById('mixer').open,null,{timeout:5000});
  await page.waitForTimeout(80);
  const pmixed=await H.audio(page);
  check(`${tag} 暂停中打开声音设置仍无活动声源`,pmixed.liveSources===0,{live:pmixed.liveSources});
  // 比赛暂停中通过混音器静音：主增益归零、设置与“声音”同步
  const mm=page.locator('#mixMute');await mm.scrollIntoViewIfNeeded();if(vp.key!=='pc')await mm.tap();else await mm.click();
  await page.waitForTimeout(120);
  a=await H.audio(page);
  const inRaceMuteDom=await page.evaluate(()=>({press:document.getElementById('mixMute').getAttribute('aria-pressed'),text:document.getElementById('mixMute').textContent,sound:document.getElementById('sound').getAttribute('aria-pressed'),store:JSON.parse(localStorage.getItem('nightshift-mix-v1'))}));
  check(`${tag} 比赛中通过暂停面板静音：主增益归零、声源停止、状态与设置同步`,
   inRaceMuteDom.press==='false'&&inRaceMuteDom.text==='开启声音'&&inRaceMuteDom.sound==='false'&&inRaceMuteDom.store.on===false&&a.liveSources===0&&a.channels&&a.channels.master===0,
   {inRaceMuteDom,channels:a.channels,live:a.liveSources});
  const mc=page.locator('#mixClose');if(vp.key!=='pc')await mc.tap();else await mc.click();
  await page.waitForFunction(()=>!document.getElementById('mixer').open,null,{timeout:5000});
  // 静音状态继续比赛：仍处于 race 但无源、主增益 0
  let resume=page.locator('#resume');await resume.scrollIntoViewIfNeeded();if(vp.key!=='pc')await resume.tap();else await resume.click();
  await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:5000});
  await H.step(page,.3);await page.waitForTimeout(120);
  p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 静音状态继续比赛：保持 race 且无声源、主增益为 0`,
   p.phase==='race'&&a.liveSources===0&&a.live.length===0&&a.channels&&a.channels.master===0,{phase:p.phase,channels:a.channels,live:a.live});
  // 经暂停面板取消静音，继续后恢复 5 个持续声源
  await toggleMore(page,vp,'#pause');await pauseVisible(page);
  const pm2=page.locator('#pauseMix');await pm2.scrollIntoViewIfNeeded();if(vp.key!=='pc')await pm2.tap();else await pm2.click();
  await page.waitForFunction(()=>document.getElementById('mixer').open,null,{timeout:5000});
  await page.waitForTimeout(80);
  const mm2=page.locator('#mixMute');await mm2.scrollIntoViewIfNeeded();if(vp.key!=='pc')await mm2.tap();else await mm2.click();
  await page.waitForTimeout(120);
  const unmuteDom=await page.evaluate(()=>({press:document.getElementById('mixMute').getAttribute('aria-pressed'),store:JSON.parse(localStorage.getItem('nightshift-mix-v1'))}));
  const mc2=page.locator('#mixClose');if(vp.key!=='pc')await mc2.tap();else await mc2.click();
  await page.waitForFunction(()=>!document.getElementById('mixer').open,null,{timeout:5000});
  resume=page.locator('#resume');await resume.scrollIntoViewIfNeeded();if(vp.key!=='pc')await resume.tap();else await resume.click();
  await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:5000});
  await H.step(page,.2);await page.waitForTimeout(100);
  a=await H.audio(page);
  check(`${tag} 取消静音继续比赛恢复 5 持续声源`,
   unmuteDom.press==='true'&&unmuteDom.store.on===true&&sustained5(a)&&a.channels.master>0,
   {unmuteDom,channels:a.channels,live:a.live});
  // 连续重开 2 次
  const maxes=[];
  for(let i=0;i<2;i++){
   await toggleMore(page,vp,'#pause');await pauseVisible(page);
   const again=page.locator('#again');await again.scrollIntoViewIfNeeded();if(vp.key!=='pc')await again.tap();else await again.click();
   await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:5000});
   await H.step(page,3.2);await page.waitForTimeout(100);
   a=await H.audio(page);maxes.push(a.maxSources);
   check(`${tag} 第 ${i+1} 次重开保持 5 持续声源且峰值不增长`,sustained5(a)&&(i===0||a.maxSources<=maxes[0]),{live:a.live,by:a.liveByKind,max:a.maxSources,maxes});
  }
  // 页面隐藏/恢复（模拟 document.hidden + visibilitychange）
  const hid=await page.evaluate(()=>{try{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));return true}catch(e){return String(e)}});
  await page.waitForTimeout(180);
  p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 页面隐藏：自动暂停、声源清零`,hid===true&&p.phase==='paused'&&a.liveSources===0&&a.live.length===0,{hid,phase:p.phase,live:a.live});
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForTimeout(180);
  p=await H.probe(page);a=await H.audio(page);
  check(`${tag} 恢复可见：保持暂停且不自行叠声`,p.phase==='paused'&&a.liveSources===0,{phase:p.phase,live:a.live});
  const r2=page.locator('#resume');await r2.scrollIntoViewIfNeeded();if(vp.key!=='pc')await r2.tap();else await r2.click();
  await page.waitForFunction(()=>!document.getElementById('panel').open,null,{timeout:5000});
  await H.step(page,.2);await page.waitForTimeout(100);
  a=await H.audio(page);
  check(`${tag} 隐藏恢复后手动继续恢复 5 持续声源`,sustained5(a),{live:a.live});
  // 退出首页并切雾岭
  await page.keyboard.press('Escape');await pauseVisible(page);
  const ex=page.locator('#exit');await ex.scrollIntoViewIfNeeded();if(vp.key!=='pc')await ex.tap();else await ex.click();
  await page.waitForFunction(()=>!document.getElementById('home').hidden,null,{timeout:8000});
  await H.step(page,.2);await page.waitForTimeout(120);
  a=await H.audio(page);
  check(`${tag} 退出返回首页：比赛声源全部清理，仅留首页 ambience buffer`,
   a.liveSources===1&&a.liveByKind.buffer===1&&!a.live.some(x=>x.kind==='OscillatorNode')&&a.live[0].channels.includes('world'),{live:a.live});
  await openModesSelect(page,vp,'mist-descent');
  await H.step(page,4);await page.waitForTimeout(120);
  a=await H.audio(page);p=await H.probe(page);
  check(`${tag} 切换雾岭：保持 5 持续声源、无上海江风残留`,
   p.phase==='race'&&p.course==='mist-descent'&&sustained5(a)&&a.riverGain===0,{phase:p.phase,course:p.course,live:a.live,by:a.liveByKind,river:a.riverGain});
  await shot(page,`${tag.replace('/','_')}__mist-race`);
  const rpcs=await env.rpc();
  check(`${tag} 全程无写类 RPC、无页面异常`,errors.length===0&&rpcs.filter(r=>FORBIDDEN.includes(r.name)).length===0,{errors,rpcNames:[...new Set(rpcs.map(r=>r.name))]});
 }catch(e){
  check(`${tag} 流程异常`,false,{error:String(e&&e.stack||e).slice(0,900),errors});
  try{await shot(page,`${tag.replace('/','_')}__failure`)}catch(_){}
 }finally{await env.ctx.close()}
}

(async()=>{
 const t0=Date.now();
 const browser=await H.launch();
 try{
  console.log('环境: 桌面 Chrome '+await browser.version()+' headless + WebAudio（上行/下行都为真实 Chrome Web Audio，非实体手机）；视口模拟；合成会话/隔离存储/内存 SDK');
  for(const vp of VIEWPORTS)for(const loggedIn of [false,true]){
   try{await runCombo(browser,vp,loggedIn)}catch(e){check(`${vp.key}/${loggedIn?'登录':'未登录'} 段落异常`,false,{error:String(e&&e.stack||e)})}
  }
 }finally{await browser.close()}
 const passed=results.filter(r=>r.ok).length;
 const report={passed,total:results.length,failed:results.length-passed,elapsedMs:Date.now()-t0,
  env:{browser:'desktop Chrome headless + Playwright viewport simulation (not physical phone)',
   audio:'real Web Audio graph in headless Chrome; AudioContext state/sources/params observed via test-only init script; no physical speaker or listening verification',
   viewports:VIEWPORTS.map(v=>`${v.name} ${v.viewport.width}x${v.viewport.height}${v.key==='pc'?' 桌面':' 触控视口模拟'}`),
   account:'synthetic session 10007 + in-memory SDK + isolated localStorage; no real cloud/write'},
  results,screenshots};
 fs.writeFileSync(path.join(EV,'lifecycle.json'),JSON.stringify(report,null,2));
 fs.writeFileSync(path.join(EV,'lifecycle.log'),results.map(r=>(r.ok?'OK   ':'FAIL ')+r.name+(r.ok?'':' :: '+r.detail.slice(0,900))).join('\n')+`\n\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)\n`);
 console.log(`\nSUMMARY ${passed}/${results.length} passed (${((Date.now()-t0)/1000).toFixed(1)}s)`);
 if(report.failed)process.exitCode=1;
})().catch(e=>{console.error('FATAL',e);process.exitCode=1});
