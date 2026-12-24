// R2 随机赛道首批 · 线上只读核查：真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成存档。
// 不登录、不提交成绩、不覆盖真实玩家存档、不写真实云端；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = '/tmp/r2-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d9-r2-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__rpcCalls=window.__rpcCalls||[];
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){
  const p=typeof parseRouteCode==='function'?parseRouteCode(course.code):null;
  return {phase,courseId:course.id,courseName:course.name,code:course.code||null,style:course.style||null,
   parsed:p,L,LAPS,activeLAPS:LAPS,configuredLAPS:raceLaps(),bendCount:bends.length,
   sharpBends:bends.filter(b=>b.sharp).length,hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2)},
   elapsed:+elapsed.toFixed(3),trial:!!trial,activeTrialRule,daily:!!dailyRun,cup:!!cup,chapterRun:!!chapterRun,
   railsVertices:rails.count,roadVertices:road.count,
   bookStars:typeof stars!=='undefined'?[...stars]:null,bookRecent:typeof recent!=='undefined'?[...recent]:null,
   bookRaw:localStorage.getItem(bookKey),trialWeather:$('trialWeather').textContent,
   routeNote:$('routeNote').textContent,codeText:$('bookCode').textContent,
   previewPath:$('route').getAttribute('d'),bookPath:$('bookPath').getAttribute('d'),
   dailyMeta:$('dailyMeta').textContent,dailyRoutePath:$('dailyRoute').getAttribute('d'),
   glError:gl.getError(),shader:JSON.parse(JSON.stringify(window.__glShaderStats||{}))};
 },
 layout(sel){const el=document.querySelector(sel);if(!el)return {found:false};
  const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
  el.scrollIntoView({block:'nearest',inline:'nearest'});
  const r2=el.getBoundingClientRect(),cx=r2.left+r2.width/2,cy=r2.top+r2.height/2,hit=document.elementFromPoint(cx,cy);
  return {found:true,text:el.textContent.trim().slice(0,200),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
   reachable:!!r2.width&&!!r2.height&&r2.left>=0&&r2.top>=0&&r2.right<=innerWidth&&r2.bottom<=innerHeight&&(hit===el||el.contains(hit)),
   hidden:el.hidden,disabled:el.disabled===true}},
 assignments(){return {validCode:typeof validCode==='function'?[validCode('R1-0000001'),validCode('R2-H-0000002'),validCode('R2-T-0000003'),validCode('R2-M-0000004'),validCode('R2-X-0000004')]:null,
  isDailyRouteCode:typeof isDailyRouteCode==='function'?[isDailyRouteCode('R1-0000001'),isDailyRouteCode('R2-H-0000002')]:null,
  parse:typeof parseRouteCode==='function'?[parseRouteCode('R1-0000001'),parseRouteCode('R2-H-0000002'),parseRouteCode('R2-T-000003F'),parseRouteCode('R2-M-0000001')]:null}},
 compat(){readBest();return {pb:readBest('nightshift-record-v1-weather-auto-standard-6').pb,
  lapRecord:readBest('nightshift-record-v1-weather-auto-standard-6').lap,
  key1:trialKey(1),key2:trialKey(2),homeRule:trialRuleFor(null),dailyRule:trialRuleFor({climate:'clear'}),
  chapterRaw:localStorage.getItem(chapterProgressKey),sampleStep,
  orbitRingOffsets:typeof orbitRingOffsets==='function',iceWarning:typeof iceWarning==='function',
  mesaContours:typeof mesaContours==='function',bayPassage:typeof bayPassage==='function',
  bayLighthouse:typeof bayLighthouse==='function',trialLossWindow:typeof trialLossWindow==='function',
  portBendMarkers:typeof portBendMarkers==='function',fixedRiftVisual:typeof fixedRiftVisual==='function',
  fixedRiftUniform:!!gl.getUniformLocation(city.p,'fixedRift'),
  generateCourseV2:typeof generateCourseV2==='function',generateRouteByCode:typeof generateRouteByCode==='function',
  r2Accept:typeof r2Accept==='function',bookKey}},
 dailyProbe(){
  const r1='R1-0000001',r2='R2-H-0000002',out={};
  try{window.OD.previewChallenge(r2,'clear');out.previewR2='allowed'}catch(e){out.previewR2='rejected:'+e.message}
  out.startR2=window.OD.startChallenge(r2,'clear',1,()=>{});
  try{window.OD.previewChallenge(r1,'clear');out.previewR1='allowed';out.previewCode=previewRoute?.code;out.previewPath=$('dailyRoute').getAttribute('d')}
  catch(e){out.previewR1='rejected:'+e.message}
  out.startR1=window.OD.startChallenge(r1,'clear',1,()=>{});out.startedCode=course.code;
  out.sharecode=new URLSearchParams(location.search).get('sharecode');
  home();return out},
 bookProbe(){return {stars:[...stars],recent:[...recent],raw:localStorage.getItem(bookKey),
  labels:[...document.querySelectorAll('#savedRoutes button,#recentRoutes button')].map(b=>b.textContent.trim())}},
 renderNow(){camera();render();telemetry();return gl.getError()},
 countdown(){let g=0;while(phase==='count'&&g++<600)update(1/60);return phase},
 driveBatch(n=3){for(let i=0;i<n;i++)update(1/60);return this.state()},
 home(){home()},
 rpc(){return JSON.parse(JSON.stringify(window.__rpcCalls))},
 sceneTag(){return {portMarkers:bends.slice(0,2).map(b=>({start:b.start,anchor:b.start-45,dir:b.dir})),
  fixedRift:typeof fixedRiftVisual==='function'?fixedRiftVisual():null,
  lavaTint:typeof lavaTint==='function'?lavaTint('#ff4404','#d88727'):null}}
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
      if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-24' } };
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
    'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002'], recent: ['R2-T-0000004', 'R1-0000005'] }),
    'nightshift-daily-player': 'R2-ONLINE-READONLY-SYNTH',
    'nightshift-daily-queue-v1': '[]'
  };
}

function glCounter() {
  const gs = { programs: 0, linked: 0, linkFailures: 0 };
  window.__glShaderStats = gs;
  const LP = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (p) {
    LP.call(this, p); gs.programs++;
    if (this.getProgramParameter(p, this.LINK_STATUS)) gs.linked++; else gs.linkFailures++;
  };
}

const results = [];
const add = (item, ok, detail, evidence = '线上只读页面') => results.push({ item, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail), evidence });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const online = fs.readFileSync(HTML_PATH, 'utf8');
  const deploy = fs.readFileSync(DEPLOY_PATH, 'utf8');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(e.message));

  const marker = /\}\)\(\);\s*<\/script>\s*<script>/;
  if (!marker.test(online)) throw new Error('probe injection point not found');
  const probeHtml = online.replace(marker, PROBE + '\n})();\n</script>\n<script>');

  const guard = context => context.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (req.resourceType() === 'document') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: probeHtml });
    if (/cdn\.jsdelivr\.net/.test(u)) return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = req.postData() || '';
    if (WRITE_RPC.some(n => u.includes(n) || body.includes(n))) { blocked.push({ url: u, method: req.method() }); return route.abort(); }
    return route.continue();
  });
  await guard(ctx);
  await ctx.addInitScript(glCounter);
  await ctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await page.waitForTimeout(250);

  const source = {
    r2Generate: online.includes('function generateCourseV2('),
    r2ByCode: online.includes('function generateRouteByCode('),
    r2Accept: online.includes('function r2Accept('),
    r2MapBook: online.includes('id="routeStyleH"') && online.includes('id="routeStyleT"') && online.includes('id="routeStyleM"'),
  r2CodePrefix: online.includes('R2-'),
  collectSave: online.includes('function collectSave('),
    portBendMarkers: online.includes('function portBendMarkers('),
    fixedRiftVisual: online.includes('function fixedRiftVisual('),
    fixedRiftUniform: online.includes('uniform bool fixedRift;'),
    orbitRingOffsets: online.includes('function orbitRingOffsets('),
    iceWarning: online.includes('function iceWarning('),
    mesaContours: online.includes('function mesaContours('),
    bayPassage: online.includes('function bayPassage('),
    bayLighthouse: online.includes('function bayLighthouse('),
    trialLossWindow: online.includes('function trialLossWindow('),
    chapterTabs: online.includes('id="careerTabs"') && online.includes('<button>章节</button>'),
    checkpointStart: online.includes('id="checkpointStart"'),
    pursuitStart: online.includes('id="pursuitStart"'),
    descentStart: online.includes('id="descentStart"'),
    legacyTrial: online.includes('id="legacyTrial"'),
    v2: online.includes('nightshift-trial-v2-'),
  };
  add('线上原始 HTML 与部署产物字节一致', sha(online) === sha(deploy), { online: sha(online), deploy: sha(deploy) }, 'sha256 只读比对');
  add('线上产物含 R2 与 D1–D8/E1/C/B1–B3/A5 全部标记', Object.values(source).every(Boolean), source, 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  add('线上旧成绩/影子键/每日 v1 兼容且无章节档',
    compat.pb === 55000 && compat.lapRecord === 27000 && compat.key1 === 'nightshift-trial-v1-port' &&
    compat.key2 === 'nightshift-trial-v2-port' && compat.homeRule === 2 && compat.dailyRule === 1 &&
    compat.chapterRaw === null && Object.entries(compat).filter(([k]) => typeof compat[k] === 'boolean').every(([, v]) => v) &&
    compat.sampleStep === 3,
    compat, '只读函数评估+合成存档');

  const assign = await page.evaluate(() => window.__probe.assignments());
  add('线上 R2 地图码解析接受 R1/R2-H/T/M 并拒绝非法风格、每日仅接受 R1',
    JSON.stringify(assign.validCode) === '[true,true,true,true,false]' &&
    JSON.stringify(assign.isDailyRouteCode) === '[true,false]' &&
    assign.parse[0].version === 1 && assign.parse[1].version === 2 && assign.parse[1].style === 'H' &&
    assign.parse[2].seed === 123 && assign.parse[3].style === 'M',
    assign, '[只读探针] 线上解析函数');

  const homeEntries = {};
  for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes', 'careerButton', 'mapBook', 'next', 'start'])
    homeEntries[id] = await page.evaluate(s => window.__probe.layout('#' + s), id);
  add('线上首页原有入口与 R2 地图册入口可见可达',
    Object.values(homeEntries).every(x => x.found && x.visible && x.reachable),
    Object.fromEntries(Object.entries(homeEntries).map(([k, v]) => [k, { visible: v.visible, reachable: v.reachable }])), 'DOM 几何+命中');

  await page.locator('#mapBook').click();
  const styleBtns = [];
  for (const s of ['#routeStyleH', '#routeStyleT', '#routeStyleM']) styleBtns.push(await page.evaluate(sel => window.__probe.layout(sel), s));
  const book0 = await page.evaluate(() => window.__probe.bookProbe());
  add('线上地图册三风格按钮可达且混合 R1/R2 收藏与最近记录显示',
    styleBtns.every(b => b.found && b.visible && b.reachable) &&
    book0.stars.join(',') === 'R1-0000001,R2-H-0000002' &&
    book0.recent.join(',') === 'R2-T-0000004,R1-0000005' &&
    book0.labels.some(t => t.includes('R2-H-0000002')),
    { styleBtns, book0 }, '真实地图册按钮');

  await page.locator('#routesClose').click();
  const styles = [];
  for (const [sel, expect] of [['#routeStyleH', 'H'], ['#routeStyleT', 'T'], ['#routeStyleM', 'M']]) {
    await page.locator('#mapBook').click();
    await page.locator(sel).click(); // selectRoute 生成后关闭地图册
    await page.locator('#mapBook').click(); // 重新打开以触发 renderBook 刷新预览
    const s = await page.evaluate(() => window.__probe.state());
    styles.push({ expect, code: s.code, style: s.style, preview: !!s.previewPath, bookMatch: s.bookPath === s.previewPath,
      road: s.roadVertices, rails: s.railsVertices, glError: s.glError, L: s.L, sharp: s.sharpBends });
    await page.locator('#routesClose').click();
  }
  add('线上真实点击三风格生成 R2 路线，预览/起终点/道路护栏正常',
    styles.every(s => s.code?.startsWith('R2-' + s.expect + '-') && s.style === s.expect && s.preview &&
      s.bookMatch && s.road > 0 && s.rails > 0 && s.glError === 0 && s.L > 2000),
    styles, '真实按钮+只读探针');

  // 真实地图码复制、输入载入、非法码拒绝、换一张保持风格
  await page.locator('#mapBook').click();
  await page.locator('#savedRoutes button').nth(1).click();
  const loaded = await page.evaluate(() => window.__probe.state());
  await page.locator('#mapBook').click();
  await page.locator('#copyRoute').click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const copiedNote = (await page.evaluate(() => window.__probe.state())).routeNote;
  add('线上混合收藏载入 R2-H-0000002 与复制地图码正常',
    loaded.code === 'R2-H-0000002' && loaded.style === 'H' && clip === 'R2-H-0000002' &&
    copiedNote.includes('R2-H-0000002'),
    { code: loaded.code, clip, note: copiedNote }, '真实列表与复制按钮');
  await page.locator('#routesClose').click();

  for (const [code, expectStyle] of [['R2-T-0000007', 'T'], ['R1-0000001', null]]) {
    await page.locator('#mapBook').click();
    await page.locator('#routeInput').fill(code);
    await page.locator('#importRoute').click();
    await page.locator('#mapBook').click();
    const s = await page.evaluate(() => window.__probe.state());
    add(`线上输入地图码 ${code} 载入路线正确`,
      s.code === code && s.style === expectStyle && s.previewPath && s.bookPath === s.previewPath,
      { code: s.code, style: s.style, bookMatch: s.bookPath === s.previewPath }, '真实表单提交');
    await page.locator('#routesClose').click();
  }
  await page.locator('#mapBook').click();
  await page.locator('#routeInput').fill('R2-X-0000001');
  await page.locator('#importRoute').click();
  const bad = await page.evaluate(() => window.__probe.state());
  add('线上非法 R2 风格码被拒绝且保留当前路线',
    bad.code === 'R1-0000001' && bad.routeNote.includes('无效'), { code: bad.code, note: bad.routeNote }, '真实表单提交');
  await page.locator('#routesClose').click();

  await page.locator('#mapBook').click();
  await page.locator('#routeStyleM').click();
  const before = await page.evaluate(() => window.__probe.state());
  await page.locator('#mapBook').click();
  await page.locator('#newRoute').click();
  const after = await page.evaluate(() => window.__probe.state());
  add('线上 R2 换一张保持山地风格且生成新码',
    /^R2-M-/.test(before.code) && /^R2-M-/.test(after.code) && before.code !== after.code && after.style === 'M',
    { before: before.code, after: after.code }, '真实换一张按钮');

  // 真实开赛进入 R2 单圈并键盘驾驶一段，确认视野、道路护栏与 HUD
  await page.locator('#trial').click();
  await page.waitForSelector('#pause');
  await page.evaluate(() => window.__probe.countdown());
  const driveStart = await page.evaluate(() => window.__probe.state());
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowLeft');
  await page.evaluate(() => window.__probe.driveBatch(90));
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('ArrowRight');
  await page.evaluate(() => window.__probe.driveBatch(90));
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  const driven = await page.evaluate(() => window.__probe.state());
  add('线上真实入口开赛 R2 单圈并键盘驾驶，道路/护栏/GL 正常',
    driveStart.code === after.code && driveStart.trial === true && driveStart.activeLAPS === 1 &&
    driven.hero.d > driveStart.hero.d && driven.roadVertices > 0 && driven.railsVertices > 0 &&
    driven.glError === 0 && driven.shader.linkFailures === 0,
    { code: driven.code, phase: driven.phase, d0: driveStart.hero.d, d1: driven.hero.d,
      road: driven.roadVertices, rails: driven.railsVertices, glError: driven.glError, shader: driven.shader },
    '真实按钮+键盘驾驶');
  await page.locator('#pause').click();
  await page.locator('#exit').click();
  await page.evaluate(() => window.__probe.home());

  // 每日挑战 R1 隔离与原有功能回归
  const daily = await page.evaluate(() => window.__probe.dailyProbe());
  add('线上每日挑战预览与开赛仍只接受 R1、拒绝 R2',
    daily.previewR2.startsWith('rejected:') && daily.startR2 === false &&
    daily.previewR1 === 'allowed' && daily.startR1 === true &&
    daily.previewCode === 'R1-0000001' && daily.startedCode === 'R1-0000001' &&
    daily.sharecode === 'QRQW5M6N5G',
    daily, '[只读探针] 每日接口+分享码');

  await page.locator('#dailyButton').click();
  const dailyMeta = await page.locator('#dailyMeta').textContent();
  await page.locator('#dailyClose').click();
  for (let i = 0; i < 8; i++) {
    if ((await page.evaluate(() => window.__probe.state())).courseId === 'port') break;
    await page.locator('#next').click();
  }
  await page.locator('#start').click();
  const portState = await page.evaluate(() => window.__probe.state());
  const portScene = await page.evaluate(() => window.__probe.sceneTag());
  add('线上每日弹窗与固定夜港 D7 方向标仍正常',
    dailyMeta.includes('单圈计时') && dailyMeta.includes('晴朗') &&
    portState.courseId === 'port' && portScene.portMarkers.map(x => `${x.anchor}:${x.dir}`).join(',') === '120:1,464:-1',
    { dailyMeta, course: portState.courseId, markers: portScene.portMarkers }, '真实按钮+只读探针');
  await page.evaluate(() => window.__probe.home());
  for (let i = 0; i < 5; i++) await page.locator('#next').click();
  await page.locator('#start').click();
  const riftState = await page.evaluate(() => window.__probe.state());
  const riftScene = await page.evaluate(() => window.__probe.sceneTag());
  add('线上固定熔芯 D8 琥珀分支与 fixedRift 保持',
    riftState.courseId === 'rift' && riftScene.fixedRift === true && riftScene.lavaTint === '#d88727',
    { course: riftState.courseId, fixedRift: riftScene.fixedRift, lavaTint: riftScene.lavaTint }, '真实换图开赛+只读探针');
  await page.evaluate(() => window.__probe.home());

  await page.locator('#moreModes').click();
  const modesText = (await page.locator('#modes').textContent()).replace(/\s+/g, ' ');
  await page.locator('#modesClose').click();
  await page.locator('#careerButton').click();
  await page.locator('#careerTabs button:nth-child(4)').click();
  const chapterRows = await page.evaluate(() => [...document.querySelectorAll('#careerList article')].map(a => a.querySelector('b')?.textContent.trim()));
  add('线上更多赛制与生涯章节入口保持',
    modesText.includes('雾岭下行') && modesText.includes('追击赛') && modesText.includes('检查点续时') &&
    chapterRows.length === 6 && chapterRows[0].includes('冲上领奖台') && chapterRows[5].includes('追上烈风'),
    { modes: ['雾岭下行', '追击赛', '检查点续时'].map(x => modesText.includes(x)), chapterRows }, '真实面板');

  const calls = await page.evaluate(() => window.__probe.rpc());
  add('线上核查未触发写类云请求、写类拦截为 0、无脚本错误',
    !calls.some(c => WRITE_RPC.includes(c.name)) && blocked.length === 0 && errs.length === 0,
    { rpc: calls.map(c => c.name), blocked, errs }, '模拟SDK+拦截+控制台');
  await ctx.close();

  // 竖屏模拟视口复核 R2 入口与三风格按钮
  const mctx = await browser.newContext({ viewport: { width: 402, height: 776 }, hasTouch: true, isMobile: true });
  const mpage = await mctx.newPage();
  const merrs = [];
  mpage.on('pageerror', e => merrs.push(e.message));
  await guard(mctx);
  await mctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await mpage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await mpage.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  const mBook = await mpage.evaluate(() => window.__probe.layout('#mapBook'));
  await mpage.locator('#mapBook').click();
  const mStyles = [];
  for (const s of ['#routeStyleH', '#routeStyleT', '#routeStyleM']) mStyles.push(await mpage.evaluate(sel => window.__probe.layout(sel), s));
  add('线上竖屏 R2 地图册入口与三风格按钮可见可达',
    mBook.visible && mBook.reachable && mStyles.every(b => b.visible && b.reachable) && merrs.length === 0,
    { book: { visible: mBook.visible, reachable: mBook.reachable }, styles: mStyles.map(b => ({ visible: b.visible, reachable: b.reachable })), errs: merrs },
    '桌面 Chrome 模拟视口，非实体手机');
  await mctx.close();

  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), node: process.version, url: URL,
      onlineSha256: sha(online), deploySha256: sha(deploy), rawEqDeploy: sha(online) === sha(deploy),
      mode: '真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage；未登录、未提交成绩、未覆盖真实存档、未写真实云端',
      isolation: 'fresh context, document route fulfilled with online HTML + probe, SDK from CDN route stub, write RPC blocked',
      device: '桌面 Chrome 159 + Playwright，WebGL2/SwiftShader；竖屏为桌面模拟，非实体手机实测',
    },
    source, compat, assign, summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'online-check.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  await browser.close();
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
