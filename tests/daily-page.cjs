// node tests/daily-page.cjs（需 Playwright 和 Chrome）。断网运行，用本地赛题替代整个云 SDK。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.submissions = [];
  window.claims = 0;
  const database = {
    from() {
      return { select(){return this}, eq(){return this}, order(){return this},
        limit(){return {data:[55123,59999,60000].map((time_ms,i)=>({player_key:'driver'+i,time_ms}))}} };
    },
    async rpc(name, params) {
      if (name === 'current_challenge') return {data:{id:1,version:1,map_code:'R1-0000001',climate:'rain'}};
      if (name === 'my_rank') return {data:null};
      if (name === 'claim_entry') {
        if (window.delayClaim) await new Promise(resolve=>window.releaseClaim=resolve);
        return {data:{token:'local-'+ ++window.claims}};
      }
      if (name === 'submit_result') {
        window.submissions.push(params);
        return window.disconnect ? {error:'offline'} : {data:{rank:1}};
      }
      throw Error(name);
    }
  };
  window.WorkBuddyCloud = {createWorkBuddyCloud:()=>({database})};
}

async function verify(browser) {
  const page = await browser.newPage({offline:true,hasTouch:true,isMobile:true,viewport:{width:402,height:776},reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  // 只在内存里接管帧循环，让原游戏的物理步进和结算跑完一圈。
  const html = fs.readFileSync(process.env.OD_HTML||path.join(__dirname,'../overdrive.html'),'utf8')
    .replace('controls();requestAnimationFrame(loop);','controls();window.runLap=()=>{for(let i=0;i<1200&&phase!=="finish";i++)update(.2);return phase};');
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.hostname==='game.invalid') return route.fulfill({contentType:'text/html',body:html});
    if (url.hostname==='cdn.jsdelivr.net') return route.fulfill({contentType:'text/javascript',body:'('+fakeSdk+')()'});
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  assert.equal(await page.evaluate(()=>window.claims),0);
  const tap = id=>page.tap('#'+id,{timeout:12000});
  const check = (value,label)=>{if(!value)errors.push(label)};
  const start = async()=>{await tap('dailyButton');await tap('dailyStart');await page.waitForSelector('#pause')};
  const finish = async()=>assert.equal(await page.evaluate(()=>runLap()),'finish');
  const count = ()=>page.evaluate(()=>submissions.length);
  for(const width of [320,390,402]){
    await page.setViewportSize({width,height:776});
    await page.waitForFunction(()=>document.querySelector('#app').offsetWidth===innerWidth);
    check(await page.evaluate(()=>[...document.querySelectorAll('.tools button')].every(b=>{
      const r=b.getBoundingClientRect();
      return !r.width || (r.left>=0 && r.right<=innerWidth && r.height<=44 && r.width>=44);
    })),width+'px 首页工具栏溢出或断行');
  }
  await tap('dailyButton');
  await page.waitForSelector('#dailyStart');
  const preview = await page.locator('#dailyRoute').getAttribute('d');
  check(await page.evaluate(()=>dailyMeta.textContent.includes('小雨')),'没有展示赛题天气');
  check(await page.evaluate(()=>dailyTitle.offsetHeight<=parseFloat(getComputedStyle(dailyTitle).lineHeight)+1 &&
    dailyClose.offsetWidth===44),'挑战标题或关闭按钮布局异常');
  await tap('dailyStart');
  check(preview && preview===await page.locator('#route').getAttribute('d'),'挑战预览与实际路线不一致');
  check(!await page.isVisible('#dailyButton'),'比赛中仍显示挑战入口');
  await tap('pause');await tap('exit');
  check(await page.innerText('#trialWeather')==='新规则 · 晴朗','退出仍沿用挑战天气');
  await tap('trial');await finish();
  check(await count()===0,'普通单圈提交了挑战成绩');
  await tap('exit');

  await page.evaluate(()=>window.disconnect=true);
  await start();await tap('pause');await tap('again');await finish();
  const queue = ()=>page.evaluate(()=>JSON.parse(localStorage.getItem('nightshift-daily-queue-v1')).length);
  assert.equal(await queue(),1);
  await page.evaluate(()=>{window.disconnect=false;dispatchEvent(new Event('online'));dispatchEvent(new Event('online'))});
  assert.equal(await queue(),0);
  const result = await page.innerText('#panel');
  check(result.includes('第 1 名')&&!result.includes('重试'),'成功后仍提示重试');
  const ids = await page.evaluate(()=>submissions.map(x=>x.p_submission_id));
  check(ids.length===2,'初次提交或重试次数不符');
  assert.equal(ids.at(-2),ids.at(-1));
  await tap('again');
  assert(await page.isVisible('#daily'));
  await tap('dailyStart');await finish();
  const last = await page.evaluate(()=>submissions.at(-1));
  assert.notEqual(last.p_submission_id,ids.at(-1));
  assert.equal(last.p_token,'local-3');
  await tap('exit');

  await page.evaluate(()=>window.delayClaim=true);
  await tap('dailyButton');await tap('dailyStart');await tap('dailyClose');
  await page.evaluate(()=>window.releaseClaim());
  check(await page.isVisible('#start'),'关闭弹窗后迟到的凭证启动了比赛');
  assert.deepEqual(errors,[]);
  console.log('每日挑战页面回归通过');
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--host-resolver-rules=MAP * ~NOTFOUND']});
  try { await verify(browser); } finally { await browser.close(); }
// macOS 的 Chrome 后台更新进程有时继承输出管道，浏览器关闭后显式结束测试。
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)});
