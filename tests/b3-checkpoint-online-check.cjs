// B3 检查点续时线上只读核查：真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage。
// 不登录、不提交成绩、不领取凭证、不覆盖真实玩家存档；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = '/tmp/b3cp-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/b3-checkpoint-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password', 'score_round'];

// 主游戏逻辑位于 IIFE；只在线上原始 HTML 末尾追加只读探针，不改任何产品逻辑。
const PROBE = `
window.__probe={
  ready(){return !document.getElementById('accountButton').hidden},
  state(){return {phase,mode:course.open?'descent':checkpointRun?'checkpoint':pursuit?'pursuit':elimination?'elimination':'race',
    courseId:course.id,open:!!course.open,L,LAPS,cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
    trial:!!trial,cup:!!cup,daily:!!dailyRun,
    checkpoint:checkpointRun?{config:checkpointRun.config,points:checkpointRun.points,remaining:checkpointRun.remaining,bonus:checkpointRun.bonus,next:checkpointRun.next,result:checkpointRun.result}:null,
    pursuit:pursuit?{config:pursuit.config,result:pursuit.result}:null,
    hud:(()=>{window.__t=[];const o=text;text=function(v){window.__t.push(String(v));return o.apply(null,arguments)};try{camera();telemetry()}finally{text=o}return window.__t.join(' | ')})()}},
  layout(sel){const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2;
    const hit=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,100),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      hit:hit===el||el.contains(hit),font:cs.fontSize,hidden:el.hidden};},
  compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
    cup:validCup(readBest(cupKey(3)),3),
    key1:trialKey(1),key2:trialKey(2),
    homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'})}},
  step(sec,dt=1/60){for(let i=0;i<Math.round(sec/dt);i++)update(dt);return this.state()},
  rpc(){return window.__rpcCalls||[]}
};
window.__probeReady=1;
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.__rpcCalls.push({ name, p });
        if (name === 'resolve_session') return { data: null };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-23' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        return { data: null };
      }
    }
  }) };
}

function syntheticSave() {
  return {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-career-v1': JSON.stringify({ xp: 4200, credits: 9000, races: 31, trials: 6, wins: 12, cups: 2, meters: 126000, owned: ['no77'] }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 125000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-daily-player': 'B3CP-ONLINE-READONLY-SYNTH',
    'nightshift-daily-queue-v1': '[]'
  };
}

const results = [];
const add = (item, ok, detail, evidence = '线上只读页面') => results.push({ item, ok: !!ok, detail, evidence });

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
    moreModes: online.includes('id="moreModes"'),
    checkpointStart: online.includes('id="checkpointStart"'),
    createCheckpointRace: online.includes('function createCheckpointRace('),
    advanceCheckpointRace: online.includes('function advanceCheckpointRace('),
    checkpointResult: online.includes('function checkpointResult('),
    drawCheckpointGate: online.includes('function drawCheckpointGate('),
    checkpointText: online.includes('初始 9 秒') && online.includes('每过一个检查点增加 7 秒'),
    pursuitStart: online.includes('id="pursuitStart"'),
    descentStart: online.includes('id="descentStart"'),
    eliminationStart: online.includes('id="eliminationStart"'),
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

  add('线上原始 HTML 与部署产物字节一致', rawEqDeploy, JSON.stringify({ online: sha(online), deploy: sha(deploy) }), 'sha256 只读比对');
  add('线上产物含 B3 续时与 B3 追击/B2/B1/A5 既有标记', Object.values(source).every(Boolean), JSON.stringify(source), 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  add('线上旧成绩/影子键/杯赛与每日 v1 保持兼容',
    compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 31 && compat.cup === true &&
    compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
    compat.homeRule === 2 && compat.dailyRule === 1,
    JSON.stringify(compat), '只读函数评估+合成存档');

  const homeEntries = {};
  for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes']) homeEntries[id] = await page.evaluate(s => window.__probe.layout('#' + s), id);
  add('线上首页原有入口与更多赛制入口可见可达',
    Object.values(homeEntries).every(x => x.found && x.visible && x.inViewport && x.hit),
    JSON.stringify(Object.fromEntries(Object.entries(homeEntries).map(([k, v]) => [k, { visible: v.visible, inViewport: v.inViewport, hit: v.hit }]))), 'DOM 几何+命中');

  await page.locator('#moreModes').click();
  await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
  const title = await page.evaluate(() => window.__probe.layout('#modesTitle'));
  const close = await page.evaluate(() => window.__probe.layout('#modesClose'));
  const startBtn = await page.evaluate(() => window.__probe.layout('#checkpointStart'));
  const pursuitBtn = await page.evaluate(() => window.__probe.layout('#pursuitStart'));
  const previewText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
  const overlap = !(title.rect.x + title.rect.w <= close.rect.x || close.rect.x + close.rect.w <= title.rect.x ||
    title.rect.y + title.rect.h <= close.rect.y || close.rect.y + close.rect.h <= title.rect.y);
  add('线上赛制面板标题单行且关闭按钮 44px 位于右上角',
    !overlap && title.rect.h <= 40 && title.text === '更多赛制' && close.rect.w >= 40 && close.rect.w <= 50 &&
    close.rect.h >= 40 && close.rect.h <= 50 && close.inViewport && close.hit,
    JSON.stringify({ title: title.rect, close: close.rect, overlap }), 'DOM 几何+命中');
  add('线上续时赛预览、胜利条件与重试说明完整且开始按钮可达',
    previewText.includes('检查点续时') && previewText.includes('夜港高架 · 约 25–35 秒') &&
    previewText.includes('初始 9 秒') && previewText.includes('每过一个检查点增加 7 秒') &&
    previewText.includes('在时间耗尽前到达终点') && previewText.includes('失败后可以重试') &&
    startBtn.visible && startBtn.hit && pursuitBtn.visible,
    JSON.stringify({ text: startBtn.text, visible: startBtn.visible, hit: startBtn.hit, pursuitVisible: pursuitBtn.visible }), '真实页面文本+命中');

  await page.locator('#checkpointStart').click();
  await page.waitForTimeout(120);
  const race = await page.evaluate(() => window.__probe.state());
  add('线上真实入口进入续时赛、单车 9 秒起步与三点各续 7 秒',
    ['count', 'race'].includes(race.phase) && race.mode === 'checkpoint' && race.courseId === 'port' &&
    race.L === 2028 && race.LAPS === 1 && race.cars === 1 && race.carD[0] === 0 &&
    race.checkpoint?.config?.mode === 'checkpoint' && race.checkpoint?.remaining === 9 &&
    race.checkpoint?.bonus === 7 && race.checkpoint?.next === 0 &&
    race.checkpoint?.points?.join(',') === '507,1014,1521' &&
    race.trial === false && race.cup === false && race.daily === false,
    JSON.stringify({ phase: race.phase, mode: race.mode, L: race.L, laps: race.LAPS, cars: race.carD, checkpoint: race.checkpoint }), '真实按钮+只读探针');

  const launched = await page.evaluate(() => window.__probe.step(3.6));
  add('线上倒计时后开跑且 HUD 显示剩余时间与下一目标',
    launched.phase === 'race' && launched.carD[0] > 0 &&
    launched.hud.includes('剩余 ' + launched.checkpoint.remaining.toFixed(1) + ' 秒') &&
    launched.hud.includes('检查点 1/3 · ' + Math.ceil(launched.checkpoint.points[0] - launched.carD[0]) + ' m'),
    JSON.stringify({ d: launched.carD, remaining: launched.checkpoint.remaining, hud: launched.hud.slice(0, 160) }), '只读主循环推进+HUD文本');

  const calls = await page.evaluate(() => window.__probe.rpc());
  add('线上核查未触发写类云请求', !calls.some(c => WRITE_RPC.includes(c.name)), JSON.stringify(calls.map(c => c.name)), '模拟SDK');
  add('线上核查写类 RPC 拦截计数为 0', blocked.length === 0, JSON.stringify(blocked), '网络路由拦截');
  add('线上核查无页面脚本错误', errs.length === 0, JSON.stringify(errs), '控制台');

  const mctx = await browser.newContext({ viewport: { width: 402, height: 776 }, hasTouch: true, isMobile: true, offline: false });
  const mpage = await mctx.newPage();
  const merrs = [];
  mpage.on('pageerror', e => merrs.push(e.message));
  await guard(mctx);
  await mctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await mpage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await mpage.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await mpage.locator('#moreModes').click();
  await mpage.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 5000 });
  const mStart = await mpage.evaluate(() => window.__probe.layout('#checkpointStart'));
  const mClose = await mpage.evaluate(() => window.__probe.layout('#modesClose'));
  add('线上竖屏赛制面板关闭与续时赛开始按钮可见可达',
    mStart.visible && mStart.hit && mClose.visible && mClose.hit && merrs.length === 0,
    JSON.stringify({ start: { visible: mStart.visible, hit: mStart.hit, w: mStart.rect.w, h: mStart.rect.h }, close: { visible: mClose.visible, hit: mClose.hit, w: mClose.rect.w, h: mClose.rect.h }, errs: merrs }), 'DOM 几何+命中');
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
})().catch(e => { console.error(e); process.exitCode = 1; });
