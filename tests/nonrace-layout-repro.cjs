// 非游戏中界面布局：问题复现与诊断脚本（2026-12-18）
// 用系统 Chrome + 本地 HTML + 内存 SDK，纯模拟视口，不接触真实云端、非实体真机。
// 目的：先复现竖屏下账号弹窗按钮不可见/不可达，测量每个按钮是否被 dialog 内容区裁切、
//       是否可滚动到达、点击是否生效；同时检查首页工具栏与结果面板按钮的可达性。
// 用法：NODE_PATH=$(npm root -g) node tests/nonrace-layout-repro.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from(){return {select(){return this},eq(){return this},order(){return this},limit(){return {data:[]}}}},
      async rpc(name){ if(name==='current_challenge')return{data:{id:1,version:1,map_code:'R1-0000001',climate:'rain'}}; if(name==='my_rank')return{data:null}; return{data:null}; }
    }
  })};
}

const VIEWPORTS = [
  {name:'竖屏-宽402高776', width:402, height:776},
  {name:'竖屏-窄360高640', width:360, height:640},
  {name:'竖屏-短360高540', width:360, height:540},
  {name:'横屏-776x402', width:776, height:402},
  {name:'PC-1280x800', width:1280, height:800},
];

// 账号弹窗中应可触达的按钮
const ACCOUNT_BTNS = ['accountClose','acCreate','acLogin','acRecover'];

async function measureDialog(page, sel, buttonIds) {
  return await page.evaluate(({sel, buttonIds}) => {
    const d = document.querySelector(sel);
    const cs = getComputedStyle(d);
    const dr = d.getBoundingClientRect();
    // 找到实际滚动容器：dialog 自身或内部 overflow:auto 子元素
    const scrollers = [];
    const collect = el => {
      for (const c of el.querySelectorAll('*')) {
        const s = getComputedStyle(c);
        if ((s.overflowY==='auto'||s.overflowY==='scroll') && c.scrollHeight > c.clientHeight+1) {
          scrollers.push({tag:c.id||c.className||c.tagName, sh:c.scrollHeight, ch:c.clientHeight});
        }
      }
    };
    collect(d);
    if (d.scrollHeight > d.clientHeight+1) scrollers.unshift({tag:'DIALOG(self)', sh:d.scrollHeight, ch:d.clientHeight});
    const btns = buttonIds.map(id=>{
      const b = document.getElementById(id);
      if (!b) return {id, missing:true};
      const r = b.getBoundingClientRect();
      const visible = r.width>0 && r.height>0 && getComputedStyle(b).visibility!=='hidden' && getComputedStyle(b).display!=='none';
      const insideDialog = r.top >= dr.top-1 && r.bottom <= dr.bottom+1;
      return {id, visible, insideDialog, top:Math.round(r.top), bottom:Math.round(r.bottom), dTop:Math.round(dr.top), dBottom:Math.round(dr.bottom), h:Math.round(r.height)};
    });
    return {open:d.open, dialogOverflowY:cs.overflowY, dialogSH:d.scrollHeight, dialogCH:d.clientHeight,
      dialogMaxH:cs.maxHeight, scrollers, btns};
  }, {sel, buttonIds});
}

(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({offline:true, hasTouch:true, isMobile:vp.width<800, viewport:{width:vp.width,height:vp.height}, reducedMotion:'reduce'});
    const html = fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.hostname==='game.invalid') return route.fulfill({contentType:'text/html', body:html});
      if (u.hostname==='cdn.jsdelivr.net') return route.fulfill({contentType:'text/javascript', body:'('+fakeSdk+')()'});
      return route.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(()=>!document.getElementById('accountButton').hidden,{timeout:12000});
    await page.tap('#accountButton');
    await page.waitForTimeout(200);
    const m = await measureDialog(page,'#account',ACCOUNT_BTNS);
    console.log('\n===== '+vp.name+' =====');
    console.log('dialog overflowY='+m.dialogOverflowY+' maxH='+m.dialogMaxH+' scrollH='+m.dialogSH+' clientH='+m.dialogCH);
    console.log('滚动容器:', JSON.stringify(m.scrollers));
    for (const b of m.btns) {
      const flag = (!b.visible||!b.insideDialog) ? ' <== 问题' : '';
      console.log(`  ${b.id}: visible=${b.visible} insideDialog=${b.insideDialog} top=${b.top} bottom=${b.bottom} (dialog ${b.dTop}~${b.dBottom})${flag}`);
    }
    // 诊断：按钮中心点实际命中的元素（是否被遮挡）
    const hit = await page.evaluate(()=>{
      const b=document.getElementById('acRecover'); const r=b.getBoundingClientRect();
      const x=r.left+r.width/2, y=r.top+r.height/2;
      const el=document.elementFromPoint(x,y);
      return {x:Math.round(x),y:Math.round(y),hit:el?(el.id||el.className||el.tagName):'null',
        isSelf:el===b||b.contains(el)};
    });
    console.log('  acRecover 中心命中: '+JSON.stringify(hit));
    // 尝试直接点击 acRecover（底部按钮），看是否被遮挡/不可点
    try { await page.tap('#acRecover',{timeout:2000}); console.log('  acRecover 点击: 成功'); }
    catch(e){ console.log('  acRecover 点击: 失败 — '+String(e.message).split('\n')[0]); }
    await page.close();
  }
  await browser.close();
})().catch(e=>{console.error('FATAL',e);process.exit(1)});
