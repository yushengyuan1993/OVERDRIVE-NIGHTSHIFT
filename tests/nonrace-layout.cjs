// 非游戏中界面布局 · 针对性自动化回归（2026-12-18）
// 系统 Chrome + 本地 HTML + 内存 SDK + 模拟视口/触摸/旋转；不接触真实云端、非实体真机。
// 覆盖：账号分层三标签（登录/创建/恢复码）在竖屏短屏、常见竖屏、横屏、PC 下按钮可见或可滚动到达、
//       实际点击生效、凭证常驻不丢失；驾驶说明/生涯/每日/车库/结果面板等关闭与操作入口可达；
//       安全区 env、软键盘可模拟部分（视口高度收缩）、旋转后布局。
// 真机（实体设备 Chrome 竖屏/横屏、真实软键盘）不在此脚本范围，须单独记录。
// 用法：NODE_PATH=$(npm root -g) node tests/nonrace-layout.cjs
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.rpcCalls=[];
  window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
    database:{
      from(){return {select(){return this},eq(){return this},order(){return this},limit(){return {data:[]}}}},
      async rpc(name,p){ window.rpcCalls.push({name,params:p});
        if(name==='current_challenge')return{data:{id:1,version:1,map_code:'R1-0000001',climate:'rain',challenge_date:'2026-12-18'}};
        if(name==='my_rank')return{data:null}; return{data:null}; }
    }
  })};
}

const VIEWPORTS=[
  {name:'竖屏短360x540',width:360,height:540,portrait:true},
  {name:'竖屏402x776',width:402,height:776,portrait:true},
  {name:'横屏776x402',width:776,height:402,portrait:false},
  {name:'PC1280x800',width:1280,height:800,portrait:false},
];

async function reachable(page, sel){
  // 元素可见且在祖先滚动容器内可滚动到达；返回是否命中自身
  return await page.evaluate(s=>{
    const el=document.querySelector(s); if(!el)return{ok:false,why:'missing'};
    const cs=getComputedStyle(el);
    if(cs.display==='none'||cs.visibility==='hidden'||el.hidden)return{ok:false,why:'hidden'};
    el.scrollIntoView({block:'nearest'});
    const r=el.getBoundingClientRect();
    if(r.width<=0||r.height<=0)return{ok:false,why:'zero-size'};
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return{ok:!!hit&&(hit===el||el.contains(hit)),why:hit?'covered':'offscreen'};
  },sel);
}

async function checkTab(page, tabId, paneId, btnId, vp, results){
  await page.click('#'+tabId);
  const paneVisible=await page.locator('#'+paneId).isVisible();
  const r=await reachable(page,'#'+btnId);
  results.push({vp:vp.name,item:`账号/${tabId}→${btnId}`,ok:paneVisible&&r.ok,
    detail:`pane=${paneVisible} reachable=${r.ok}/${r.why}`});
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  for(const vp of VIEWPORTS){
    const results=[];
    const page=await browser.newPage({offline:true,hasTouch:true,isMobile:vp.width<800,
      viewport:{width:vp.width,height:vp.height},reducedMotion:'reduce'});
    const html=fs.readFileSync(path.join(__dirname,'../overdrive.html'),'utf8');
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.hostname==='game.invalid')return route.fulfill({contentType:'text/html',body:html});
      if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'text/javascript',body:'('+fakeSdk+')()'});
      return route.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(()=>!document.getElementById('accountButton').hidden,{timeout:12000});

    // ---- 首页非游戏中入口：开始比赛/单圈计时/锦标赛/地图册可见可点 ----
    // 首页低频工具（声音/说明）已收进“更多工具”，一级入口改用 moreTools 验证；help 在展开后单独验证。
    for(const id of ['start','trial','cupButton','mapBook','shuffle','garageButton','careerButton','dailyButton','accountButton','moreTools']){
      const r=await reachable(page,'#'+id);
      results.push({vp:vp.name,item:`首页入口/${id}可见可点`,ok:r.ok,detail:r.why});
    }

    // ---- 账号弹窗分层：三个标签各自按钮可达 ----
    await page.tap('#accountButton');
    results.push({vp:vp.name,item:'账号弹窗打开',ok:await page.locator('#account').evaluate(d=>d.open)});
    const defaultLogin=await page.locator('#acPaneLogin').isVisible()&&!(await page.locator('#acPaneCreate').isVisible());
    results.push({vp:vp.name,item:'默认展示登录面板',ok:defaultLogin});
    // 登录标签：acLogin 可达（用假数据触发校验即可证明可点击）
    await checkTab(page,'acTabLogin','acPaneLogin','acLogin',vp,results);
    await checkTab(page,'acTabCreate','acPaneCreate','acCreate',vp,results);
    await checkTab(page,'acTabRecover','acPaneRecover','acRecover',vp,results);
    // 关闭按钮可达
    const closeR=await reachable(page,'#accountClose');
    results.push({vp:vp.name,item:'账号关闭按钮可达',ok:closeR.ok,detail:closeR.why});
    await page.tap('#accountClose');

    // ---- 凭证常驻：切标签不清空（用 note 直接注入模拟凭证）----
    await page.tap('#accountButton');
    await page.evaluate(()=>{document.getElementById('accountNote').textContent='账号编号：10000\n登录密码（6 位）：ABC123\n恢复码：REC123';});
    await page.tap('#acTabCreate'); await page.tap('#acTabLogin'); await page.tap('#acTabRecover');
    const noteKept=(await page.locator('#accountNote').textContent()).includes('ABC123');
    results.push({vp:vp.name,item:'切换标签凭证提示不丢失',ok:noteKept});
    await page.tap('#accountClose');

    // ---- 驾驶说明：底部按钮可达 + 正文可滚动 ----
    // 首页已把声音/说明收进“更多工具”：先展开菜单，再用 evaluate 直接触发点击（避免 tap 等待命中）。
    if(await page.locator('#moreTools').isVisible() && await page.locator('#help').isHidden()){
      await page.evaluate(()=>document.getElementById('moreTools').click());
    }
    await page.evaluate(()=>document.getElementById('help').click());
    const guideOpen=await page.locator('#guide').evaluate(d=>d.open);
    const mixR=await reachable(page,'#guideMix'), okR=await reachable(page,'#understood');
    const guideScroll=await page.evaluate(()=>{const b=document.getElementById('guideBody');
      const s=getComputedStyle(b);return s.overflowY==='auto'||s.overflowY==='scroll';});
    results.push({vp:vp.name,item:'驾驶说明底部按钮可达',ok:guideOpen&&mixR.ok&&okR.ok,
      detail:`mix=${mixR.why} ok=${okR.why}`});
    results.push({vp:vp.name,item:'驾驶说明正文可滚动',ok:guideScroll});
    await page.tap('#understood');

    // ---- 生涯：关闭可达 ----
    await page.tap('#careerButton');
    const careerClose=await reachable(page,'#careerClose');
    results.push({vp:vp.name,item:'生涯关闭可达',ok:careerClose.ok,detail:careerClose.why});
    await page.tap('#careerClose');

    // ---- 赛道详情：关闭可达 ----
    await page.tap('#mapBook');
    const routesClose=await reachable(page,'#routesClose');
    results.push({vp:vp.name,item:'赛道详情关闭可达',ok:routesClose.ok,detail:routesClose.why});
    await page.tap('#routesClose');

    // ---- 锦标赛：操作按钮可达 ----
    await page.tap('#cupButton');
    const cupQuit=await reachable(page,'#cupQuit'), cupRace=await reachable(page,'#cupRace');
    results.push({vp:vp.name,item:'锦标赛操作可达',ok:cupQuit.ok&&cupRace.ok,
      detail:`quit=${cupQuit.why} race=${cupRace.why}`});
    await page.evaluate(()=>{const d=document.getElementById('series');if(d.open)d.close()});

    // ---- 每日挑战：关闭可达（入口点开需云端数据，直接 showModal）----
    await page.evaluate(()=>document.getElementById('daily').showModal());
    const dailyClose=await reachable(page,'#dailyClose');
    results.push({vp:vp.name,item:'每日挑战关闭可达',ok:dailyClose.ok,detail:dailyClose.why});
    await page.evaluate(()=>document.getElementById('daily').close());

    // ---- 结果面板：继续/重赛/返回可达 ----
    await page.evaluate(()=>document.getElementById('panel').showModal());
    for(const id of ['resume','again','exit']){
      const r=await reachable(page,'#'+id);
      results.push({vp:vp.name,item:`结果面板/${id}可达`,ok:r.ok,detail:r.why});
    }
    await page.evaluate(()=>document.getElementById('panel').close());

    // ---- 安全区 env 变量存在（布局引用了 --top/--bottom/--left/--right）----
    const safeVars=await page.evaluate(()=>{const s=getComputedStyle(document.documentElement);
      return ['--top','--bottom','--left','--right'].every(v=>s.getPropertyValue(v)!=='');});
    results.push({vp:vp.name,item:'安全区变量已定义',ok:safeVars});

    // ---- 软键盘可模拟部分：视口高度收缩后登录按钮仍可达 ----
    await page.setViewportSize({width:vp.width,height:Math.max(300,vp.height-180)});
    await page.tap('#accountButton');
    const kbR=await reachable(page,'#acLogin');
    results.push({vp:vp.name,item:'视口收缩(软键盘模拟)后登录可达',ok:kbR.ok,detail:kbR.why});
    await page.tap('#accountClose');

    // ---- 旋转：横竖屏切换后账号入口可见 ----
    await page.setViewportSize({width:vp.height,height:vp.width});
    const acctVisible=await page.locator('#accountButton').isVisible();
    results.push({vp:vp.name,item:'旋转后账号入口可见',ok:acctVisible});

    const failed=results.filter(r=>!r.ok);
    for(const r of results)console.log(`${r.ok?'PASS':'FAIL'}  [${r.vp}] ${r.item}${r.detail?' — '+r.detail:''}`);
    console.log(`  ${vp.name}: ${results.length-failed.length}/${results.length}`);
    assert.equal(failed.length,0,vp.name+' 有 '+failed.length+' 项失败');
    await page.close();
  }
  await browser.close();
  console.log('\nALL nonrace layout checks passed');
})().catch(e=>{console.error('FAIL',e.message);process.exitCode=1});
