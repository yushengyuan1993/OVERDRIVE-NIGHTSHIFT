// C 双章节生涯线上只读核查：真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage。
// 不登录、不提交成绩、不领取凭证、不覆盖真实玩家存档；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = '/tmp/c-career-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/c-career-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password', 'score_round'];

const PROBE = `
window.__probe={
  ready(){return !document.getElementById('accountButton').hidden},
  state(){return {phase,mode:course.open?'descent':elimination?'elimination':pursuit?'pursuit':checkpointRun?'checkpoint':'race',
    courseId:course.id,open:!!course.open,L,LAPS,cars:cars.length,carD:cars.map(c=>+c.d.toFixed(2)),
    trial:!!trial,cup:!!cup,daily:!!dailyRun,
    chapter:chapterRun?{id:chapterRun.id,linkDone:!!chapterRun.linkDone}:null,
    returnChapter:descentReturn?{chapter:descentReturn.chapter,weather:descentReturn.weather,level:descentReturn.level}:null,
    chapterRaw:localStorage.getItem(chapterProgressKey),
    hud:(()=>{window.__t=[];const o=text;text=function(v){window.__t.push(String(v));return o.apply(null,arguments)};try{camera();telemetry()}finally{text=o}return window.__t.join(' | ')})()}},
  layout(sel){const el=document.querySelector(sel);if(!el)return {found:false};
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),cx=r.left+r.width/2,cy=r.top+r.height/2;
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r2=el.getBoundingClientRect(),cx2=r2.left+r2.width/2,cy2=r2.top+r2.height/2;
    const hit=document.elementFromPoint(cx2,cy2);
    return {found:true,text:el.textContent.trim().slice(0,120),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
      rect:{x:r.x,y:r.y,w:r.width,h:r.height},inViewport:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
      hit:hit===el||el.contains(hit),font:cs.fontSize,hidden:el.hidden};},
  chapterRows(){return [...document.querySelectorAll('#careerList article')].map(a=>({
    title:a.querySelector('b')?.textContent.trim(),detail:a.querySelector('small')?.textContent.trim(),
    button:a.querySelector('button')?.textContent.trim(),disabled:a.querySelector('button')?.disabled}))},
  chapterHeadings(){return [...document.querySelectorAll('#careerList h3')].map(h=>h.textContent.trim())},
  compat(){readBest();return {pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
    cup:validCup(readBest(cupKey(3)),3),
    key1:trialKey(1),key2:trialKey(2),
    homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),
    chapterKey:chapterProgressKey,chapterRaw:localStorage.getItem(chapterProgressKey),
    stageCount:chapterStages.length,stageIds:chapterStages.map(s=>s.id)}},
  step(sec,dt=1/60){for(let i=0;i<Math.round(sec/dt);i++)update(dt);return this.state()},
  countdown(){let n=0;while(phase==='count'&&n++<600)update(1/60);return this.state()},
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
    'nightshift-daily-player': 'C-CAREER-ONLINE-READONLY-SYNTH',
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
    careerTabs: online.includes('id="careerTabs"') && online.includes('<button>章节</button>'),
    chapterProgressKey: online.includes("chapterProgressKey='nightshift-chapters-v1'"),
    validChapterProgress: online.includes('function validChapterProgress('),
    completeChapterStage: online.includes('function completeChapterStage('),
    loadChapterProgress: online.includes('function loadChapterProgress('),
    commitChapterProgress: online.includes('function commitChapterProgress('),
    chapterStages: online.includes('const chapterStages=['),
    chapterUnlocked: online.includes('function chapterUnlocked('),
    chapterStars: online.includes('function chapterStars('),
    startChapter: online.includes('function startChapter('),
    chapterResult: online.includes('function chapterResult('),
    chapterRun: online.includes('chapterRun=null'),
    checkpointStart: online.includes('id="checkpointStart"'),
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
  add('线上产物含 C 章节存储/判定核心与 B3/B2/B1/A5 既有标记',
    Object.values(source).every(Boolean), JSON.stringify(source), 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  const stageIds = ['port-podium', 'port-link', 'port-elimination', 'bay-time', 'bay-clean', 'bay-pursuit'];
  add('线上旧成绩/影子键/杯赛与每日 v1 保持兼容，章节独立键且无章节档',
    compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 31 && compat.cup === true &&
    compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
    compat.homeRule === 2 && compat.dailyRule === 1 &&
    compat.chapterKey === 'nightshift-chapters-v1' && compat.chapterRaw === null &&
    compat.stageCount === 6 && compat.stageIds.join(',') === stageIds.join(','),
    JSON.stringify(compat), '只读函数评估+合成存档');

  const homeEntries = {};
  for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes', 'careerButton']) {
    homeEntries[id] = await page.evaluate(s => window.__probe.layout('#' + s), id);
  }
  add('线上首页原有入口与生涯/更多赛制入口可见可达',
    Object.values(homeEntries).every(x => x.found && x.visible && x.inViewport && x.hit),
    JSON.stringify(Object.fromEntries(Object.entries(homeEntries).map(([k, v]) => [k, { visible: v.visible, inViewport: v.inViewport, hit: v.hit }]))), 'DOM 几何+命中');

  await page.locator('#careerButton').click();
  await page.waitForFunction(() => document.getElementById('career').open, null, { timeout: 5000 });
  const chapterTab = await page.evaluate(() => window.__probe.layout('#careerTabs button:nth-child(4)'));
  add('线上生涯弹窗含「章节」标签且可见可达',
    chapterTab.found && chapterTab.text === '章节' && chapterTab.visible && chapterTab.inViewport && chapterTab.hit,
    JSON.stringify({ text: chapterTab.text, visible: chapterTab.visible, hit: chapterTab.hit }), 'DOM 几何+命中');
  await page.locator('#careerTabs button:nth-child(4)').click();
  await page.waitForTimeout(120);

  const headings = await page.evaluate(() => window.__probe.chapterHeadings());
  const rows = await page.evaluate(() => window.__probe.chapterRows());
  const hint = await page.evaluate(() => document.getElementById('careerHint').textContent.trim());
  const tabsPressed = await page.evaluate(() => [...document.querySelectorAll('#careerTabs button')].map(b => b.getAttribute('aria-pressed')));
  const expectedGoals = [
    ['冲上领奖台', '竞速前三', '连漂 ×2', '无碰撞'],
    ['连续弯道', '首组 S 弯完成连漂并完赛', '至少 1 次完美漂移', '无碰撞'],
    ['最后车手', '淘汰赛夺冠', '连漂 ×2', '无碰撞'],
    ['争分夺秒', '限时抵达终点', '完成 1 次漂移', '完赛剩余至少 2 秒'],
    ['雨中驰行', '雨中无碰撞完赛', '完成 1 次漂移', '竞速前三'],
    ['追上烈风', '追击获胜', '完成 1 次漂移', '无碰撞'],
  ];
  const chaptersOk = headings.join(',') === '夜港高架,落日海湾';
  const rowsOk = rows.length === 6 && expectedGoals.every(([name, goal, bonus, extra], i) =>
    rows[i].title.startsWith(name) && rows[i].title.includes('未通关') &&
    rows[i].detail.includes(goal + ' · 二星：' + bonus + ' · 三星：' + extra) &&
    rows[i].detail.includes('称号「' + name + '」') &&
    (i === 0 || i === 3 ? rows[i].button === '开始' && !rows[i].disabled : rows[i].button === '未解锁' && rows[i].disabled));
  add('线上章节页两章六关、目标文案、星级/称号与顺序解锁正确',
    chaptersOk && rowsOk && tabsPressed.join(',') === 'false,false,false,true' && hint.includes('每章依次解锁任务'),
    JSON.stringify({ headings, rows, hint, tabsPressed }), '真实页面文本+DOM');

  const chapterBtns = [];
  for (let i = 1; i <= 6; i++) {
    chapterBtns.push(await page.evaluate(n => window.__probe.layout(`#careerList article:nth-of-type(${n}) button`), i));
  }
  const closeBtn = await page.evaluate(() => window.__probe.layout('#careerClose'));
  add('线上章节页六关按钮与关闭按钮在 PC 视口可见可达',
    chapterBtns.every(b => b.visible && b.inViewport && b.hit) && closeBtn.visible && closeBtn.hit,
    JSON.stringify({ buttons: chapterBtns.map(b => ({ text: b.text, visible: b.visible, hit: b.hit, h: b.rect.h })), close: { visible: closeBtn.visible, hit: closeBtn.hit } }), 'DOM 几何+命中');

  await page.locator('#careerList article:nth-of-type(1) button').click();
  await page.waitForTimeout(120);
  const race = await page.evaluate(() => window.__probe.state());
  add('线上真实入口进入章节首关且隔离常规赛制',
    ['count', 'race'].includes(race.phase) && race.chapter?.id === 'port-podium' && race.chapter?.linkDone === false &&
    race.mode === 'race' && race.courseId === 'port' && race.LAPS === 1 &&
    race.trial === false && race.cup === false && race.daily === false &&
    race.returnChapter?.chapter?.difficulty === 1 && race.returnChapter?.chapter?.weatherKey === 'port' &&
    race.chapterRaw === null,
    JSON.stringify({ phase: race.phase, chapter: race.chapter, courseId: race.courseId, LAPS: race.LAPS, returnChapter: race.returnChapter, chapterRaw: race.chapterRaw }), '真实按钮+只读探针');

  const launched = await page.evaluate(() => window.__probe.countdown());
  add('线上章节首关倒计时后开跑且 HUD 正常输出',
    launched.phase === 'race' && launched.carD[0] >= 0 && launched.hud.length > 0 && launched.chapterRaw === null,
    JSON.stringify({ phase: launched.phase, carD: launched.carD, hud: launched.hud.slice(0, 160) }), '只读主循环推进+HUD文本');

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
  await mpage.locator('#careerButton').click();
  await mpage.locator('#careerTabs button:nth-child(4)').click();
  const mBtns = [];
  for (let i = 1; i <= 6; i++) {
    mBtns.push(await mpage.evaluate(n => window.__probe.layout(`#careerList article:nth-of-type(${n}) button`), i));
  }
  const mClose = await mpage.evaluate(() => window.__probe.layout('#careerClose'));
  const mTab = await mpage.evaluate(() => window.__probe.layout('#careerTabs button:nth-child(4)'));
  add('线上竖屏章节页滚动/按钮与关闭按钮可见可达',
    mTab.visible && mTab.hit && mClose.visible && mClose.hit &&
    mBtns.every(b => b.visible && b.hit && b.rect.h >= 30) && merrs.length === 0,
    JSON.stringify({ tab: { visible: mTab.visible, hit: mTab.hit }, close: { visible: mClose.visible, hit: mClose.hit },
      buttons: mBtns.map(b => ({ text: b.text, visible: b.visible, hit: b.hit, h: b.rect.h })), errs: merrs }), 'DOM 几何+命中');

  const badCtx = await browser.newContext({ viewport: { width: 402, height: 776 }, hasTouch: true, isMobile: true, offline: false });
  const badPage = await badCtx.newPage();
  await guard(badCtx);
  await badCtx.addInitScript(save => {
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
    localStorage.setItem('nightshift-chapters-v1', JSON.stringify({ version: 99, stages: {}, awarded: [] }));
  }, syntheticSave());
  await badPage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await badPage.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await badPage.locator('#careerButton').click();
  await badPage.locator('#careerTabs button:nth-child(4)').click();
  const badRows = await badPage.evaluate(() => window.__probe.chapterRows());
  const badRaw = await badPage.evaluate(() => localStorage.getItem('nightshift-chapters-v1'));
  const badText = await badPage.evaluate(() => document.getElementById('careerList').textContent.trim());
  add('线上未来版本章节档不覆盖且提示无法读取',
    badRows.length === 0 && badText.includes('章节存档无法读取') && badRaw.includes('"version":99'),
    JSON.stringify({ rows: badRows.length, text: badText.slice(0, 120), raw: badRaw }), '合成坏档+真实页面文本');
  await badCtx.close();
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
