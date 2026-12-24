// NODE_PATH=$(npm root -g) node tests/device-verification.cjs
// 每日挑战「设备真机验证清单」的 Playwright 自动化回归（非实体真机）。
//
// 边界（如实区分，勿把它当真机通过）：
// - 用系统 Chrome（channel:'chrome'）+ 模拟视口 + 触摸 + 断网 + 本地 SDK 替身。
// - 覆盖清单 A–H 中可自动化的布局/交互/降级/队列/幂等/设置隔离/旋转适配。
// - 不写真实云端成绩（fake SDK）；G 组跨日/服务端时钟只做受控模拟，不计真机。
// - H2 渲染用 WebGL 上下文与画面非空近似检查，不等同真机 GPU 性能。
// 真机项（真实成绩写入云端、真实跨日、真机 GPU/帧率）仍需按清单在实体设备执行。
//
// 依赖：全局 playwright + 系统 Chrome；运行：NODE_PATH=$(npm root -g) node tests/device-verification.cjs

'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G&autoverify=1';
// 今日赛题（仅 2026-12-17 当天）：与云端 current_challenge 一致。改日期需同步这里。
const TODAY = { id: 3, version: 1, map_code: 'R1-000LFVI', climate: 'clear',
  challenge_date: '2026-12-17', start_at: '2026-12-17T00:00:00+08:00', end_at: '2026-12-18T00:00:00+08:00' };

function fakeSdkSource(today) {
  // 注入到页面：用本地对象替换整个云 SDK，绝不访问真实云端。
  return `(() => {
    window.__net = true;
    window.__submissions = [];
    window.__claims = 0;
    window.__board = [];
    const today = ${JSON.stringify(today)};
    const database = {
      from(t){ return {
        select(){return this}, eq(){return this}, order(){return this},
        limit(){ return { data: t==='daily_best' ? window.__board.slice() : [today] , error:null }; }
      };},
      async rpc(name,p){
        if(name==='current_challenge') return {data: window.__clock==='tomorrow'
          ? {...today, id:10, map_code:'R1-000LFVP', challenge_date:'2026-12-24'} : today, error:null};
        if(name==='claim_entry'){ window.__claims++; return {data:{token:'tok-'+window.__claims, submission_id:p&&p.submission_id||''},error:null}; }
        if(name==='submit_result'){
          if(!window.__net) return {error:'offline'};
          window.__submissions.push(p);
          return {data:{rank:1,status:'accepted'},error:null};
        }
        if(name==='my_rank') return {data: window.__board.length?{rank:1,total:1,best_ms:window.__board[0].time_ms}:null, error:null};
        return {data:null,error:null};
      }
    };
    window.WorkBuddyCloud={createWorkBuddyCloud:()=>({database})};
  })();`;
}

function makeRunner(browser, orientation) {
  const viewport = orientation === 'portrait' ? {width:402,height:776} : {width:776,height:402};
  return {viewport};
}

async function runOrientation(browser, orientation) {
  const viewport = orientation === 'portrait' ? {width:402,height:776} : {width:776,height:402};
  const page = await browser.newPage({ offline:true, hasTouch:true, isMobile:true, viewport, reducedMotion:'reduce' });
  const results = [];
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  const record = (id, desc, ok, detail) => results.push({id, desc, status: ok ? 'PASS' : 'FAIL', detail: detail||''});

  // 用内存接管帧循环以便快速跑完整圈；同时保持真实物理步进与结算。
  const html = fs.readFileSync(process.env.OD_HTML || path.join(__dirname, '..', 'overdrive.html'), 'utf8')
    .replace('controls();requestAnimationFrame(loop);',
      'controls();window.runLap=()=>{for(let i=0;i<1200&&phase!=="finish";i++)update(.2);return phase};');
  const sdk = fakeSdkSource(TODAY);
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'overdrive-nightshift-63026.app.workbuddy.host')
      return route.fulfill({contentType:'text/html', body:html});
    if (u.hostname === 'cdn.jsdelivr.net')
      return route.fulfill({contentType:'text/javascript', body:sdk});
    return route.abort();
  });
  await page.goto(APP_URL);
  await page.waitForFunction(() => !!document.querySelector('#dailyButton') && !document.querySelector('#dailyButton').hidden, {timeout:15000});

  const tap = id => page.tap('#'+id, {timeout:12000});
  const txt = sel => page.locator(sel).innerText();
  const visible = sel => page.isVisible(sel);
  const runLap = () => page.evaluate(() => runLap());
  const subs = () => page.evaluate(() => window.__submissions.length);

  // A 入口与降级
  record('A1','页面加载不空白、挑战入口出现', (await visible('#dailyButton')) && (await page.locator('#dailyButton').isEnabled()), '');
  // 断网普通比赛仍可开赛结算
  await tap('trial');
  record('A3a','断网时普通计时赛可开始', await visible('#pause'), '');
  await tap('pause'); await tap('exit');

  // 工具栏边界（F1）
  const toolsOk = await page.evaluate(() => [...document.querySelectorAll('.tools button')].every(b => {
    const r = b.getBoundingClientRect();
    return !r.width || (r.left >= -1 && r.right <= innerWidth + 1 && r.height <= 46 && r.width >= 43);
  }));
  record('F1','工具栏按钮不溢出、可点区域≥44', toolsOk, orientation);

  // B 弹窗与预览
  await tap('dailyButton');
  await page.waitForSelector('#dailyStart:not([hidden])');
  const previewD = await page.locator('#dailyRoute').getAttribute('d');
  const meta = await txt('#dailyMeta');
  const titleOk = await page.evaluate(() => {
    const t = document.querySelector('#dailyTitle'), c = document.querySelector('#dailyClose');
    return t.offsetHeight <= parseFloat(getComputedStyle(t).lineHeight) + 1 && c.offsetWidth >= 43;
  });
  record('B1','弹窗标题单行、关闭按钮≈44', titleOk, '');
  record('B2','赛题信息与当日一致', meta.includes('晴朗') && meta.includes('单圈计时') && (await txt('#dailyCode')).includes(TODAY.map_code), meta);
  await tap('dailyStart');
  await page.waitForSelector('#pause');
  const routeD = await page.locator('#route').getAttribute('d');
  record('B3','预览路线与实际路线一致', !!previewD && previewD === routeD, '');
  record('E1','比赛中隐藏挑战入口', !(await visible('#dailyButton')), '');

  // F2 旋转：比赛中切换视口，按键不出界
  const rotated = orientation === 'portrait' ? {width:776,height:402} : {width:402,height:776};
  await page.setViewportSize(rotated);
  await page.waitForTimeout(120);
  const rotatedOk = await page.evaluate(() => {
    const ids=['left','right','nitro','brake'];
    return ids.every(id=>{const e=document.getElementById(id); if(!e) return true; const r=e.getBoundingClientRect(); return !r.width || (r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1)});
  });
  record('F2','旋转后关键按键不出界', rotatedOk, `${orientation}→${orientation==='portrait'?'landscape':'portrait'}`);
  await page.setViewportSize(viewport);

  // E2 暂停/退出后普通比赛设置不被挑战污染
  // 旋转后比赛可能已进结算态（pause 隐藏）；按当前可见状态选择退出路径。
  const exitState = await page.evaluate(() => ({
    pauseHidden: document.querySelector('#pause').hidden,
    exitHidden: document.querySelector('#exit').hidden
  }));
  if (!exitState.pauseHidden) await tap('pause');
  await tap('exit');
  const trialWeather = await txt('#trialWeather');
  record('E2','退出后普通赛天气未被挑战污染', trialWeather.trim()==='新规则 · 晴朗', trialWeather);

  // E3 普通计时完赛不提交挑战成绩
  const before = await subs();
  await tap('trial'); await runLap();
  record('E3','普通计时不提交挑战成绩', (await subs())===before, '');
  await tap('exit');

  // C 完赛提交 + 榜单名次（fake SDK，不写真实云端）
  await tap('dailyButton');
  await page.waitForSelector('#dailyStart:not([hidden])');
  await tap('dailyStart'); await page.waitForSelector('#pause');
  await runLap();
  const afterC = await subs();
  record('C1','挑战完赛触发提交（本地替身）', afterC===before+1, `submissions ${before}→${afterC}`);
  const status = await txt('#dailyStatus');
  record('C2','完赛显示提交结果', /提交成功|成绩已提交|第/.test(status), status);
  await tap('exit');

  // D 断网入队 / 联网重试 / 同一 submission_id 幂等
  await page.evaluate(() => { window.__net=false; });
  await tap('dailyButton'); await page.waitForSelector('#dailyStart:not([hidden])');
  await tap('dailyStart'); await page.waitForSelector('#pause');
  await tap('pause'); await tap('again'); await runLap();
  const qLen = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-daily-queue-v1')||'[]').length);
  record('D1','断网完赛入队', qLen>=1, `queue=${qLen}`);
  const beforeRetry = await subs();
  await page.evaluate(() => { window.__net=true; dispatchEvent(new Event('online')); dispatchEvent(new Event('online')); });
  await page.waitForFunction(n => window.__submissions.length>n, beforeRetry, {timeout:8000}).catch(()=>{});
  const qAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('nightshift-daily-queue-v1')||'[]').length);
  record('D2','恢复网络后重试清空队列', qAfter===0, `queue=${qAfter}`);
  await tap('exit');

  // G 跨日：受控模拟服务端时钟切到下一题（非真机跨日）
  await page.evaluate(() => { window.__clock='tomorrow'; });
  await tap('dailyButton'); await page.waitForSelector('#dailyStart:not([hidden])');
  record('G1(模拟)','服务端返回新题时弹窗展示新赛道码', (await txt('#dailyCode')).includes('R1-000LFVP'), '受控模拟，不计真机');
  await tap('dailyClose');
  await page.evaluate(() => { window.__clock=null; });

  // H2 WebGL 渲染近似检查
  const glOk = await page.evaluate(() => {
    const c = document.querySelector('canvas'); if(!c) return false;
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  });
  record('H2','WebGL 上下文可用（渲染近似）', glOk, '非真机 GPU/帧率');

  record('PAGEERROR','无页面脚本错误', pageErrors.length===0, pageErrors.join(' | '));
  await page.close();
  return results;
}

(async () => {
  const browser = await chromium.launch({channel:'chrome', args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const all = [];
  try {
    for (const o of ['portrait','landscape']) {
      console.log(`\n=== ${o==='portrait'?'竖屏':'横屏'} (Playwright Chrome 模拟，非实体真机) ===`);
      const r = await runOrientation(browser, o);
      for (const x of r) console.log(`  [${x.status}] ${x.id} ${x.desc}${x.detail?' ('+x.detail+')':''}`);
      all.push(...r.map(x=>({...x, orientation:o})));
    }
  } finally { await browser.close(); }
  const fails = all.filter(x=>x.status==='FAIL');
  console.log(`\n=== 汇总：${all.length} 项，通过 ${all.length-fails.length}，失败 ${fails.length} ===`);
  if (fails.length) { console.log('失败项：'); fails.forEach(x=>console.log(`  - ${x.orientation}/${x.id} ${x.desc} ${x.detail}`)); }
  console.log('\n真机不可自动化（须按清单在实体设备执行）：真实成绩写入云端、真实跨日换题、真机 GPU 帧率与渲染。');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
