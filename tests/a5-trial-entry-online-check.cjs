// A5 新旧计时入口线上只读核查：真实线上 HTML + 模拟 SDK + 合成 localStorage。
// 不登录、不提交成绩、不领取凭证、不覆盖真实玩家存档；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a5-trial-entry-release';
const HTML_PATH = '/tmp/a5-trial-entry-online-after.html';
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

// 游戏脚本是 IIFE；只在线上原始 HTML 末尾追加只读探针，不修改任何产品逻辑。
const PROBE = `
window.__probe={
  ready(){return !document.getElementById('accountButton').hidden},
  rules(){return {rule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),key1:trialKey(1),key2:trialKey(2)}},
  compat(){readBest();const k1=trialKey(1),k2=trialKey(2),r1=readBest(k1),r2=readBest(k2);readRecord(1);const v1=trialBest;readRecord(2);const v2=trialBest;return {
    courseId:course.id,L,sampleStep,keys:[k1,k2],raw1:r1?{time:r1.time,len:r1.samples?.length,valid:validTrial(r1)}:null,
    raw2:r2?{time:r2.time,len:r2.samples?.length,valid:validTrial(r2)}:null,
    pb,lapRecord,careerRaces:readBest('nightshift-career-v1').races,
    cup:validCup(readBest(cupKey(3)),3),
    v1:v1?{time:v1.time,valid:validTrial(v1),samples:v1.samples.length}:null,
    v2:v2?{time:v2.time,valid:validTrial(v2),samples:v2.samples.length}:null};},
  state(){return {phase,rule:activeTrialRule,key:trialKey(activeTrialRule),time:trialBest?trialBest.time:null,trial:!!trial}},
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
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        return { data: null };
      }
    }
  }) };
}

function oldSave() {
  const samples = [], newer = [];
  for (let i = 0; i <= 676; i++) {
    samples.push([Math.round(120000 * i / 676), 0, 0, 0]);
    newer.push([Math.round(180000 * i / 676), 0, 0, 0]);
  }
  return {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-trial-v1-port': JSON.stringify({ time: 120, samples }),
    'nightshift-trial-v2-port': JSON.stringify({ time: 180, samples: newer }),
    'nightshift-career-v1': JSON.stringify({ xp: 4200, credits: 9000, races: 31, trials: 6, wins: 12, cups: 2, meters: 126000, drift: 1800, peak: 470, passes: 40, perfect: 60, clean: 5, wet: 3, sweep: 1, expert: 2, owned: ['no77'] }),
    'nightshift-cup-v1-3': JSON.stringify({ size: 3, start: 0, level: 1, rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 125000, car: 0, paint: 0, flame: 0 }] }),
    'nightshift-daily-player': 'ONLINE-READONLY-SYNTH',
    'nightshift-daily-queue-v1': '[]'
  };
}

const results = [];
const add = (item, ok, detail, evidence = '线上只读页面') => results.push({ item, ok: !!ok, detail, evidence });

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, offline: false });
  const page = await ctx.newPage();
  const errs = [];
  const blocked = [];
  page.on('pageerror', e => errs.push(e.message));
  const sourceHtml = fs.readFileSync(HTML_PATH, 'utf8');
  // 主游戏逻辑位于第二个 IIFE，结束于第一个 </script> 前；必须注入到该 IIFE 内。
  const marker = /\}\)\(\);\s*<\/script>\s*<script>/;
  if (!marker.test(sourceHtml)) throw new Error('probe injection point not found');
  const probeHtml = sourceHtml.replace(marker, PROBE + '\n})();\n</script>\n<script>');
  const source = {
    legacy: sourceHtml.includes('id="legacyTrial"'),
    v2: sourceHtml.includes('nightshift-trial-v2-'),
    supported: sourceHtml.includes('SUPPORTED_VERSION=1')
  };

  await ctx.route('**/*', route => {
    const req = route.request();
    const u = req.url();
    if (req.resourceType() === 'document') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: probeHtml });
    }
    if (/cdn\.jsdelivr\.net/.test(u)) {
      return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    }
    const body = req.postData() || '';
    if (WRITE_RPC.some(n => u.includes(n) || body.includes(n))) {
      blocked.push({ url: u, method: req.method() });
      return route.abort();
    }
    return route.continue();
  });
  await ctx.addInitScript(save => {
    for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
  }, oldSave());

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await page.waitForTimeout(300);

  const rules = await page.evaluate(() => window.__probe.rules());
  const boot = {
    ...rules,
    trialText: await page.locator('#trialBest').textContent(),
    trialWeather: await page.locator('#trialWeather').textContent(),
    legacyHidden: await page.locator('#legacyTrial').isHidden(),
    legacyText: (await page.locator('#legacyTrial').textContent()).trim(),
    source
  };
  add('线上首页普通计时规则为 v2', boot.rule === 2 && boot.key2 === 'nightshift-trial-v2-port' && boot.trialWeather.includes('新规则'), JSON.stringify(boot), '只读页面状态');
  add('线上每日规则固定 v1', boot.dailyRule === 1 && boot.key1 === 'nightshift-trial-v1-port', JSON.stringify({ dailyRule: boot.dailyRule, key1: boot.key1 }), '只读探针');
  add('线上经典入口存在且默认折叠', boot.source.legacy && boot.legacyText.includes('经典规则计时') && boot.legacyHidden, JSON.stringify({ legacy: boot.source.legacy, text: boot.legacyText, hidden: boot.legacyHidden }), 'DOM 只读');
  add('线上仍保留 SUPPORTED_VERSION=1', boot.source.supported && boot.source.v2, JSON.stringify(boot.source), 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  add('线上旧纪录/生涯/杯赛兼容', compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 31 && compat.cup, JSON.stringify(compat), '合成旧档注入，未读真实存档');
  add('线上 v1/v2 影子分别读取', compat.v1?.valid && compat.v2?.valid && compat.v1.time === 120 && compat.v2.time === 180, JSON.stringify(compat), '合成旧档注入，未读真实存档');

  async function home() {
    if (!(await page.evaluate(() => document.getElementById('panel').open))) await page.locator('#pause').click();
    await page.locator('#exit').click();
    await page.waitForTimeout(100);
  }

  await page.locator('#trial').click();
  await page.waitForTimeout(120);
  const v2Run = await page.evaluate(() => window.__probe.state());
  add('首页真实入口进入 v2', v2Run.phase === 'count' && v2Run.rule === 2 && v2Run.key === 'nightshift-trial-v2-port' && v2Run.time === 180, JSON.stringify(v2Run), '真实按钮');
  await home();

  await page.locator('#moreTools').click();
  await page.waitForTimeout(80);
  const legacyVisible = await page.locator('#legacyTrial').isVisible();
  await page.locator('#legacyTrial').click();
  await page.waitForTimeout(120);
  const v1Run = await page.evaluate(() => window.__probe.state());
  add('经典入口真实按钮进入 v1', legacyVisible && v1Run.phase === 'count' && v1Run.rule === 1 && v1Run.key === 'nightshift-trial-v1-port' && v1Run.time === 120, JSON.stringify({ legacyVisible, ...v1Run }), '真实按钮');
  await home();

  await page.locator('#dailyButton').click();
  await page.waitForTimeout(120);
  const dailyRules = await page.evaluate(() => window.__probe.rules());
  const daily = { open: await page.evaluate(() => document.getElementById('daily').open), rule: dailyRules.dailyRule, key: dailyRules.key1, text: (await page.locator('#daily').textContent()).slice(0, 120) };
  add('每日面板只读且规则 v1', daily.open && daily.rule === 1 && daily.key === 'nightshift-trial-v1-port' && daily.text.includes('单圈计时'), JSON.stringify(daily), '只读打开面板，未点开始');

  const rpcCalls = await page.evaluate(() => window.__rpcCalls || []);
  const writes = rpcCalls.filter(c => WRITE_RPC.includes(c.name));
  add('写类 RPC 为 0', writes.length === 0 && blocked.length === 0, JSON.stringify({ writes, blocked, readOnly: rpcCalls.map(c => c.name) }), '模拟 SDK + 路由拦截');
  add('页面脚本错误为 0', errs.length === 0, JSON.stringify(errs), '页面事件');

  fs.mkdirSync(OUT, { recursive: true });
  const report = {
    meta: {
      url: URL,
      time: new Date().toISOString(),
      runtime: 'system Chrome + Playwright, desktop viewport 1280x800',
      isolation: 'fresh context, fake SDK from CDN route, synthetic localStorage, no login, no write RPC, read-only probe appended to served live HTML',
      note: '线上核查只验证页面产物与入口/规则/旧档兼容；产品代码未改，仅追加只读探针。未读取或覆盖真实玩家数据，未验证平台 payload 上限。'
    },
    summary: { pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length },
    results,
    rpcCalls,
    pageErrors: errs,
    blockedRoutes: blocked
  };
  fs.writeFileSync(path.join(OUT, 'online-check.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${report.summary.pass}/${report.summary.pass + report.summary.fail} 通过，${report.summary.fail} 失败`);
  console.log('报告：' + path.join(OUT, 'online-check.json'));
  await browser.close();
  if (report.summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
