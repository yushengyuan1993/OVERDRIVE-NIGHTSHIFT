// D2 海湾隧道 + E1 单圈复盘线上只读核查：真实线上 HTML + 只读探针 + 模拟 SDK + 合成 localStorage。
// 不登录、不提交成绩、不领取凭证、不覆盖真实玩家存档；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = '/tmp/d2-e1-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d2-e1-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){return {phase,courseId:course.id,L,LAPS,view,railsVertices:rails.count,
  activeTrialRule,trial:!!trial,cup:!!cup,daily:!!dailyRun,chapterRun:!!chapterRun,
  shelter:+shelterAt(hero.d).toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
  hud:(()=>{window.__t=[];const o=text;text=function(v){window.__t.push(String(v));return o.apply(null,arguments)};try{camera();telemetry()}finally{text=o}return window.__t.join(' | ')})()}},
 layout(sel){const el=document.querySelector(sel);if(!el)return {found:false};
  const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
  const hit=document.elementFromPoint(cx,cy);
  el.scrollIntoView({block:'nearest',inline:'nearest'});
  const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2;
  const hit2=document.elementFromPoint(cx2,cy2);
  return {found:true,text:el.textContent.trim().slice(0,120),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
   rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
   hit:hit===el||el.contains(hit),hit2:hit2===el||el.contains(hit2)}},
 compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
  cup:validCup(readBest(cupKey(3)),3),key1:trialKey(1),key2:trialKey(2),
  homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),chapterRaw:localStorage.getItem(chapterProgressKey),
  sampleStep,bayShelter:shelters.bay}},
 // [只读探针] 注入位置仅用于确认线上隧道几何、亮度与着色器；不代表真实驾驶。
 tunnelAt(frac){loadCourse(1);selections.set('bay','clear');resetRace();phase='race';controls();
  hero.d=L*frac;hero.x=0;hero.v=72;view=0;elapsed=40;camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{
   cursor=0;bayPassage(.56,.64);upload(true);const tunnel=uploads.pop();
   cursor=0;landmarks();upload(true);const scene=uploads.pop();
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   const center=track.filter((_,i)=>i%3===0).map(({p,r,u})=>({p,r,u}));
   let close=0,onScreen=0;
   for(let i=0;i<tunnel.length;i+=13){const v=tunnel.slice(i,i+3),q=proj(v);
    if(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H)onScreen++;
    let nearest=null,best=Infinity;for(const t of center){const d=Math.hypot(v[0]-t.p[0],v[2]-t.p[2]);if(d<best){best=d;nearest=t}}
    const rel=v.map((x,j)=>x-nearest.p[j]);
    const x=rel.reduce((a,z,j)=>a+z*nearest.r[j],0),y=rel.reduce((a,z,j)=>a+z*nearest.u[j],0);
    if(Math.abs(x)<10.3&&y>-.5&&y<5.5)close++}
   let kind13=0;for(let i=12;i<scene.length;i+=13)if(scene[i]===13)kind13++;
   return {d:+hero.d.toFixed(1),shelter:+shelterAt(hero.d).toFixed(4),exposure:+bayTunnelExposure(hero.d).toFixed(4),
    vertices:tunnel.length/13,onScreen,clearanceViolations:close,kind13,glError:gl.getError(),
    hud:(()=>{window.__t=[];const o=text;text=function(v){window.__t.push(String(v));return o.apply(null,arguments)};try{camera();telemetry()}finally{text=o}return window.__t.join(' | ')})()};
  }finally{gl.bufferData=orig;cursor=0}},
 // [只读探针] 合成轨迹调用真实结算函数，验证线上 E1 文案；保持慢于最佳且不写新纪录。
 recapProbe(){
  const old=Array.from({length:677},(_,i)=>[i*100,0,0,0]);
  const now=Array.from({length:677},(_,i)=>[i*100+Math.min(Math.max(i-20,0),40)*10,0,0,0]);
  trialBest={time:67.6,samples:old};trace=now;hero.finish=68.0;activeTrialRule=2;dailyRun=null;course.code=null;
  timeTrialResult();
  return {result:$('result').textContent,recap:[...$('stats').querySelectorAll('.raceRecap')].map(n=>n.textContent),
   stats:[...$('stats').querySelectorAll('.row')].map(r=>r.textContent),
   loss:trialLossWindow(now,old,3)};
 },
 home(){home()},
 rpc(){return window.__rpcCalls||[]}
};
window.__probeReady=1;
`;

function fakeSdk() {
  window.__rpcCalls = [];
  const db = {
    from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
    async rpc(name, p) {
      window.__rpcCalls.push({ name, p });
      if (name === 'resolve_session') return { data: null };
      if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
      if (name === 'my_rank') return { data: null };
      if (name === 'save_download') return { data: { status: 'EMPTY' } };
      return { data: null };
    }
  };
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({ database: db }) };
}

function syntheticSave() {
  return {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-career-v1': JSON.stringify({ xp: 4200, credits: 9000, races: 31, trials: 6, wins: 12, cups: 2, meters: 126000, owned: ['no77'] }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 125000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-daily-player': 'D2E1-ONLINE-READONLY-SYNTH',
    'nightshift-daily-queue-v1': '[]'
  };
}

const results = [];
const add = (item, ok, detail, evidence = '线上只读页面') => results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const online = fs.readFileSync(HTML_PATH, 'utf8');
  const deploy = fs.readFileSync(DEPLOY_PATH, 'utf8');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const rawEqDeploy = sha(online) === sha(deploy);
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, offline: false });
  const page = await ctx.newPage();
  const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(e.message));

  const marker = /\}\)\(\);\s*<\/script>\s*<script>/;
  if (!marker.test(online)) throw new Error('probe injection point not found');
  const probeHtml = online.replace(marker, PROBE + '\n})();\n</script>\n<script>');
  const source = {
    bayPassage: online.includes('function bayPassage('),
    bayExposure: online.includes('function bayTunnelExposure('),
    bayShelter: online.includes('bay:[[.56,.64]]'),
    tunnelKind13: online.includes('}else if(kind==13){'),
    tunnelGain: online.includes('tunnelGain'),
    trialLossWindow: online.includes('function trialLossWindow('),
    recapClass: online.includes('raceRecap'),
    bayLighthouse: online.includes('function bayLighthouse('),
    chapterTabs: online.includes('id="careerTabs"') && online.includes('<button>章节</button>'),
    chapterKey: online.includes("chapterProgressKey='nightshift-chapters-v1'"),
    checkpointStart: online.includes('id="checkpointStart"'),
    pursuitStart: online.includes('id="pursuitStart"'),
    descentStart: online.includes('id="descentStart"'),
    legacyTrial: online.includes('id="legacyTrial"'),
    v2: online.includes('nightshift-trial-v2-'),
    supported: online.includes('SUPPORTED_VERSION=1'),
  };

  const guard = context => context.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (req.resourceType() === 'document') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: probeHtml });
    if (/cdn\.jsdelivr\.net/.test(u)) return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = req.postData() || '';
    if (WRITE_RPC.some(n => u.includes(n) || body.includes(n))) { blocked.push({ url: u, method: req.method() }); return route.abort(); }
    return route.continue();
  });
  await guard(ctx);
  await ctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await page.waitForTimeout(300);

  add('线上原始 HTML 与部署产物字节一致', rawEqDeploy, { online: sha(online), deploy: sha(deploy) }, 'sha256 只读比对');
  add('线上产物含 D2 隧道、E1 复盘与 D1/C/B3/B2/B1/A5 既有标记', Object.values(source).every(Boolean), source, 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  add('线上旧成绩/影子键/杯赛与每日 v1 兼容且无章节档',
    compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 31 && compat.cup === true &&
    compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
    compat.homeRule === 2 && compat.dailyRule === 1 && compat.chapterRaw === null &&
    compat.sampleStep === 3 && JSON.stringify(compat.bayShelter) === '[[0.56,0.64]]',
    compat, '只读函数评估+合成存档');

  const homeEntries = {};
  for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes', 'careerButton', 'next', 'start']) {
    homeEntries[id] = await page.evaluate(s => window.__probe.layout('#' + s), id);
  }
  add('线上首页原有入口与换图/开赛/生涯/更多赛制入口可见可达',
    Object.values(homeEntries).every(x => x.found && x.visible && x.inViewport && x.hit),
    Object.fromEntries(Object.entries(homeEntries).map(([k, v]) => [k, { visible: v.visible, inViewport: v.inViewport, hit: v.hit }])), 'DOM 几何+命中');

  await page.locator('#next').click();
  const bayHome = await page.evaluate(() => window.__probe.state());
  await page.locator('#start').click();
  const race = await page.evaluate(() => window.__probe.state());
  add('线上真实换图与开赛进入固定海湾普通竞速且隧道网格生效',
    bayHome.courseId === 'bay' && race.courseId === 'bay' && race.L === 1998 && race.railsVertices === 79989 &&
    ['count', 'race'].includes(race.phase) && !race.trial && !race.cup && !race.daily && !race.chapterRun,
    { bayHome: bayHome.courseId, race: { course: race.courseId, L: race.L, rails: race.railsVertices, phase: race.phase } }, '真实按钮+只读探针');

  const tun = await page.evaluate(() => window.__probe.tunnelAt(0.60));
  add('线上 [只读探针] 固定海湾 60% 隧道几何、亮度与着色器正常',
    tun.shelter === 1 && tun.exposure === 1.14 && tun.vertices === 1638 && tun.onScreen > 0 &&
    tun.clearanceViolations === 0 && tun.kind13 > 0 && tun.glError === 0 && tun.hud.length > 0,
    tun, '[只读探针] 注入位置；非真实驾驶');

  await page.evaluate(() => window.__probe.home());
  await page.locator('#trial').click();
  const trialState = await page.evaluate(() => window.__probe.state());
  const recap = await page.evaluate(() => window.__probe.recapProbe());
  add('线上真实 v2 单圈入口与 E1 失时区间文案可用',
    trialState.trial && trialState.activeTrialRule === 2 && trialState.LAPS === 1 &&
    recap.recap.length === 1 && recap.recap[0].includes('60–180 m') && recap.recap[0].includes('0.400 秒') &&
    recap.stats.length === 6 && !/碰撞|刹车|原因/.test(recap.recap[0]),
    { rule: trialState.activeTrialRule, result: recap.result, recap: recap.recap, loss: recap.loss }, '真实按钮+[只读探针]合成轨迹');
  await page.evaluate(() => window.__probe.home());

  await page.locator('#moreModes').click();
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
  const modesText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
  add('线上更多赛制入口仍完整（雾岭下行/追击/续时）',
    modesText.includes('雾岭下行') && modesText.includes('追击赛') && modesText.includes('检查点续时') &&
    (await page.evaluate(() => window.__probe.layout('#descentStart'))).hit,
    { hasDescent: modesText.includes('雾岭下行'), hasPursuit: modesText.includes('追击赛'), hasCheckpoint: modesText.includes('检查点续时') }, '真实面板');
  await page.locator('#modesClose').click();

  await page.locator('#careerButton').click();
  await page.locator('#careerTabs button:nth-child(4)').click();
  const chapterTab = await page.evaluate(() => window.__probe.layout('#careerTabs button:nth-child(4)'));
  const chapterRows = await page.evaluate(() => [...document.querySelectorAll('#careerList article')].map(a => a.querySelector('b')?.textContent.trim()));
  add('线上生涯「章节」入口与两章六关正常',
    chapterTab.visible && chapterTab.hit && chapterRows.length === 6 && chapterRows[0].includes('冲上领奖台') && chapterRows[5].includes('追上烈风'),
    { visible: chapterTab.visible, hit: chapterTab.hit, rows: chapterRows }, '真实按钮+只读文本');

  const calls = await page.evaluate(() => window.__probe.rpc());
  add('线上核查未触发写类云请求', !calls.some(c => WRITE_RPC.includes(c.name)), calls.map(c => c.name), '模拟SDK');
  add('线上核查写类 RPC 拦截计数为 0', blocked.length === 0, blocked, '网络路由拦截');
  add('线上核查无页面脚本错误', errs.length === 0, errs, '控制台');

  const mctx = await browser.newContext({ viewport: { width: 402, height: 776 }, hasTouch: true, isMobile: true, offline: false });
  const mpage = await mctx.newPage();
  const merrs = [];
  mpage.on('pageerror', e => merrs.push(e.message));
  await guard(mctx);
  await mctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await mpage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await mpage.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  const mNext = await mpage.evaluate(() => window.__probe.layout('#next'));
  const mStart = await mpage.evaluate(() => window.__probe.layout('#start'));
  add('线上竖屏首页换图与开赛按钮可见可达',
    mNext.visible && mNext.hit && mStart.visible && mStart.hit && merrs.length === 0,
    { next: { visible: mNext.visible, hit: mNext.hit }, start: { visible: mStart.visible, hit: mStart.hit }, errs: merrs }, 'DOM 几何+命中');
  await mctx.close();

  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version,
      url: URL, onlineSha256: sha(online), deploySha256: sha(deploy), rawEqDeploy,
      mode: '真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage；未登录、未提交成绩、未覆盖真实存档、未写真实云端',
      isolation: 'fresh context, document route fulfilled with online HTML + probe, SDK from CDN route stub, write RPC blocked',
    },
    source, compat, summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'online-check.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  await browser.close();
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
