// 非游戏中界面布局：全界面可达性诊断（2026-12-18）
// 系统 Chrome + 本地 HTML + 内存 SDK，纯模拟视口，非实体真机。
// 遍历首页工具栏与各非游戏中弹窗，测量：溢出、关闭入口/关键按钮是否可滚动到达、
// 中心点是否被遮挡、dialog 与内部滚动容器。输出诊断数据供定位，不作为通过断言。
// 用法：NODE_PATH=$(npm root -g) node tests/nonrace-layout-diagnose.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from(){return {select(){return this},eq(){return this},order(){return this},limit(){return {data:[]}}}},
      async rpc(name){ if(name==='current_challenge')return{data:{id:1,version:1,map_code:'R1-0000001',climate:'rain',challenge_date:'2026-12-18'}}; if(name==='my_rank')return{data:null}; return{data:null}; }
    }
  })};
}

// 弹窗 -> 打开方式 + 关键按钮
const DIALOGS = [
  {id:'account', open:'accountButton', btns:['accountClose','acCreate','acLogin','acRecover']},
  {id:'daily',   open:'dailyButton',   btns:['dailyClose','dailyStart','dailyRetry']},
  {id:'career',  open:'careerButton',  btns:['careerClose']},
  {id:'guide',   open:'help',          btns:['understood','guideMix']},
  {id:'mixer',   open:'guideMix',      btns:['mixClose'], via:'guide'},
  {id:'panel',   open:'__panel',       btns:['resume','again','exit']},
  {id:'series',  open:'cupButton',     btns:['cupQuit','cupRace']},
  {id:'routes',  open:'mapBook',       btns:['routesClose']},
  {id:'acConfirm',open:'__confirm',    btns:['acConfirmOk','acConfirmCancel']},
];

async function measure(page, dlgId, btnIds) {
  return await page.evaluate(({dlgId, btnIds}) => {
    const d=document.getElementById(dlgId);
    if(!d||!d.open) return {notOpen:true};
    const dr=d.getBoundingClientRect(), cs=getComputedStyle(d);
    const scrollers=[];
    for(const c of d.querySelectorAll('*')){
      const s=getComputedStyle(c);
      if((s.overflowY==='auto'||s.overflowY==='scroll')&&c.scrollHeight>c.clientHeight+1)
        scrollers.push({id:c.id||c.className||c.tagName, sh:c.scrollHeight, ch:c.clientHeight});
    }
    const canScrollSelf=d.scrollHeight>d.clientHeight+1;
    const btns=btnIds.map(id=>{
      const b=document.getElementById(id);
      if(!b) return {id,missing:true};
      const r=b.getBoundingClientRect();
      const hiddenByCss=getComputedStyle(b).display==='none'||getComputedStyle(b).visibility==='hidden'||b.hidden;
      const inside=r.top>=dr.top-1&&r.bottom<=dr.bottom+1;
      const cx=r.left+r.width/2, cy=r.top+r.height/2;
      const hit=document.elementFromPoint(cx,cy);
      return {id,hiddenByCss,inside,hitSelf:!!hit&&(hit===b||b.contains(hit)),
        top:Math.round(r.top),bottom:Math.round(r.bottom),h:Math.round(r.height)};
    });
    return {overflowY:cs.overflowY,sh:d.scrollHeight,ch:d.clientHeight,maxH:cs.maxHeight,
      dTop:Math.round(dr.top),dBottom:Math.round(dr.bottom),canScrollSelf,scrollers,btns};
  },{dlgId,btnIds});
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const VIEWPORTS=[
    {name:'竖屏短 360x540',width:360,height:540},
    {name:'竖屏 402x776',width:402,height:776},
    {name:'横屏 776x402',width:776,height:402},
    {name:'PC 1280x800',width:1280,height:800},
  ];
  for(const vp of VIEWPORTS){
    const page=await browser.newPage({offline:true,hasTouch:true,isMobile:vp.width<800,viewport:{width:vp.width,height:vp.height},reducedMotion:'reduce'});
    const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.hostname==='game.invalid')return route.fulfill({contentType:'text/html',body:html});
      if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'text/javascript',body:'('+fakeSdk+')()'});
      return route.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(()=>!document.getElementById('accountButton').hidden,{timeout:12000});
    console.log('\n############ '+vp.name+' ############');

    // 首页工具栏按钮可见性（非游戏中）
    const homeBtns=await page.evaluate(()=>{
      const ids=['dailyButton','accountButton','careerButton','difficulty','garageButton','sound','help','start','trial','cupButton','mapBook','shuffle'];
      return ids.map(id=>{const b=document.getElementById(id);if(!b)return{id,missing:true};
        const r=b.getBoundingClientRect(),s=getComputedStyle(b);
        return{id,display:s.display,visible:r.width>0&&r.height>0&&s.visibility!=='hidden',w:Math.round(r.width)};});
    });
    console.log('首页工具栏: '+homeBtns.map(b=>`${b.id}=${b.visible?'见':b.display==='none'?'隐藏':'?'}`.replace('=见','')).join(' '));
    const homeHidden=homeBtns.filter(b=>b.display==='none').map(b=>b.id);
    if(homeHidden.length)console.log('  display:none 的工具栏按钮: '+homeHidden.join(','));

    for(const cfg of DIALOGS){
      // 打开弹窗（特殊：panel/confirm/mixer 直接 showModal，其余点入口）
      try{
        if(cfg.open==='__panel') await page.evaluate(()=>document.getElementById('panel').showModal());
        else if(cfg.open==='__confirm') await page.evaluate(()=>document.getElementById('acConfirm').showModal());
        else if(cfg.via){ await page.evaluate(id=>document.getElementById(id).showModal(),cfg.via); await page.click('#'+cfg.open); }
        else await page.click('#'+cfg.open);
        await page.waitForTimeout(60);
        const m=await measure(page,cfg.id,cfg.btns);
        if(m.notOpen){console.log(`  [${cfg.id}] 未打开`);}
        else{
          const overflow=m.canScrollSelf||m.scrollers.length>0;
          const problems=m.btns.filter(b=>!b.missing&&!b.hiddenByCss&&(!b.inside||!b.hitSelf));
          const flag=problems.length?' <== '+problems.map(b=>b.id+(b.inside?'':'[出界]')+(b.hitSelf?'':'[遮挡]')).join(','):'';
          console.log(`  [${cfg.id}] sh=${m.sh} ch=${m.ch} maxH=${m.maxH} 可滚动=${overflow} 滚动容器=${m.scrollers.map(s=>s.id).join('|')||'无'}${flag}`);
        }
        await page.evaluate(id=>{const d=document.getElementById(id);if(d&&d.open)d.close()},cfg.id);
        if(cfg.via) await page.evaluate(id=>{const d=document.getElementById(id);if(d&&d.open)d.close()},cfg.via);
      }catch(e){console.log(`  [${cfg.id}] 打开/测量失败: ${String(e.message).split('\n')[0]}`);
        await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));}
    }
    await page.close();
  }
  await browser.close();
})().catch(e=>{console.error('FATAL',e);process.exit(1)});
