// D3 冰原预告 + D4 峡谷轮廓线上只读核查：真实线上 HTML + 只读探针 + 模拟 SDK + 合成 localStorage。
// 不登录、不提交成绩、不领取凭证、不覆盖真实玩家存档；写类 RPC 被拦截并计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = '/tmp/d3-d4-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d3-d4-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){return {phase,courseId:course.id,courseIndex,L,LAPS,view,railsVertices:rails.count,
  weather:weather.mode,climate:selections.get(course.id),reduced:!!reduced.matches,
  activeTrialRule,trial:!!trial,cup:!!cup,daily:!!dailyRun,chapterRun:!!chapterRun,
  iceStart:pavements[2].ranges[0][0],surface:pavements[course.id==='ice'?2:3].ranges,
  glError:gl.getError(),shader:JSON.parse(JSON.stringify(window.__glShaderStats||{}))}},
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
  sampleStep,bayShelter:shelters.bay,iceRanges:pavements[2].ranges,
  bayLighthouse:typeof bayLighthouse==='function',bayTunnel:typeof bayPassage==='function',
  trialLossWindow:typeof trialLossWindow==='function'}},
 // [只读探针] 注入位置仅用于确认线上 D3 标记与 D4 岩壁几何、净空与着色器；不代表真实驾驶。
 sceneAt(courseIndex,d,climate,kind){
  loadCourse(courseIndex);selections.set(course.id,climate||'clear');resetRace();phase='race';controls();
  hero.d=d;hero.x=0;hero.v=72;view=0;elapsed=40;camera();render();telemetry();
  const uploads=[],orig=gl.bufferData;gl.bufferData=function(t,arr,usage){uploads.push(Array.from(arr));return orig.call(this,t,arr,usage)};
  try{
   cursor=0;if(kind==='ice')iceWarning();else mesaContours();upload(true);const feat=uploads.pop();
   cursor=0;landmarks();upload(true);const scene=uploads.pop();
   const proj=p=>{const q=project(p);return {x:q[0],y:q[1],z:q[2]}};
   const center=track.filter((_,i)=>i%3===0).map(({p,r,u,f},j)=>({p,r,u,f,d:j*3}));
   const targetColor=kind==='ice'?'80,190,210':'165,87,61';
   let onScreen=0,featureColor=0,sceneFeatureColor=0,clearanceViolations=0,roadOcclusion=0,hudOverlap=0;
   const groups=kind==='ice'?{m870:0,m906:0}:{b570:0,b690:0,b810:0};
   const narrow=kind==='ice'?{}:{b570:0,b690:0,b810:0};
   const hudImg=ctx.getImageData(0,0,hud.width,hud.height).data,sx=hud.width/W,sy=hud.height/H;
   for(let i=0;i<feat.length;i+=13){
    const v=feat.slice(i,i+3),col=feat.slice(i+6,i+9).map(x=>Math.round(x*255)).join(','),q=proj(v);
    let nearest=null,best=Infinity;for(const t of center){const dd=Math.hypot(v[0]-t.p[0],v[2]-t.p[2]);if(dd<best){best=dd;nearest=t}}
    const rel=v.map((x,j)=>x-nearest.p[j]);
    const x=rel.reduce((a,z,j)=>a+z*nearest.r[j],0),y=rel.reduce((a,z,j)=>a+z*nearest.u[j],0);
    if(Math.abs(x)<10.1&&y>-.5&&y<5.5)clearanceViolations++;
    const nearD=Math.round(nearest.d||0);
    const g=kind==='ice'?(Math.abs(nearD-870)<8?'m870':Math.abs(nearD-906)<8?'m906':null):
      (Math.abs(nearD-570)<45?'b570':Math.abs(nearD-690)<45?'b690':Math.abs(nearD-810)<45?'b810':null);
    if(g){narrow[g]=Math.max(narrow[g]||0,Math.abs(x))}
    if(q.z>0&&q.x>=0&&q.x<=W&&q.y>=0&&q.y<=H){
     onScreen++;if(col===targetColor)featureColor++;
     const poly=[proj(point(nearest,-10,0,-6)),proj(point(nearest,10,0,-6)),
       proj(point(nearest,10,0,6)),proj(point(nearest,-10,0,6))];
     const Cp=proj(point(nearest,0,0,0));
     let signs=0;
     for(let k=0;k<4;k++){
       const a=poly[k],b=poly[(k+1)%4];
       const cross=(b.x-a.x)*(q.y-a.y)-(b.y-a.y)*(q.x-a.x);
       if(cross>1e-6)signs|=1;else if(cross<-1e-6)signs|=2;
     }
     if(signs===1||signs===2){if(q.z<Cp.z-1)roadOcclusion++}
     const px=Math.min(hud.width-1,Math.max(0,Math.round(q.x*sx))),py=Math.min(hud.height-1,Math.max(0,Math.round(q.y*sy)));
     if(hudImg[(py*hud.width+px)*4+3]>24)hudOverlap++;
     if(g)groups[g]++;
    }
   }
   for(let i=6;i<scene.length;i+=13)if(scene.slice(i,i+3).map(x=>Math.round(x*255)).join(',')===targetColor)sceneFeatureColor++;
   return {d:+hero.d.toFixed(1),course:course.id,vertices:feat.length/13,onScreen,featureColor,sceneFeatureColor,
    clearanceViolations,roadOcclusion,hudOverlap,groups,narrow,glError:gl.getError(),
    shader:JSON.parse(JSON.stringify(window.__glShaderStats||{}))};
  }finally{gl.bufferData=orig;cursor=0}},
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
    'nightshift-daily-player': 'D3D4-ONLINE-READONLY-SYNTH',
    'nightshift-daily-queue-v1': '[]'
  };
}

function glCounter() {
  const s = { buffer: 0, vertexArray: 0, texture: 0, framebuffer: 0, program: 0, shader: 0, created: 0, deleted: 0 };
  window.__glStats = s;
  const gs = { programs: 0, linked: 0, linkFailures: 0 };
  window.__glShaderStats = gs;
  const LP = WebGL2RenderingContext.prototype.linkProgram;
  WebGL2RenderingContext.prototype.linkProgram = function (p) {
    LP.call(this, p); gs.programs++;
    if (this.getProgramParameter(p, this.LINK_STATUS)) gs.linked++; else gs.linkFailures++;
  };
  for (const [kind, create, del] of [
    ['buffer', 'createBuffer', 'deleteBuffer'],
    ['vertexArray', 'createVertexArray', 'deleteVertexArray'],
    ['texture', 'createTexture', 'deleteTexture'],
    ['framebuffer', 'createFramebuffer', 'deleteFramebuffer'],
    ['program', 'createProgram', 'deleteProgram'],
    ['shader', 'createShader', 'deleteShader'],
  ]) {
    const C = WebGL2RenderingContext.prototype[create], D = WebGL2RenderingContext.prototype[del];
    WebGL2RenderingContext.prototype[create] = function () { s[kind]++; s.created++; return C.apply(this, arguments); };
    WebGL2RenderingContext.prototype[del] = function () { s[kind]--; s.deleted++; return D.apply(this, arguments); };
  }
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
    iceWarning: online.includes('function iceWarning('),
    mesaContours: online.includes('function mesaContours('),
    iceMarkerColor: online.includes("'#50bed2'"),
    mesaWallColor: online.includes("'#a5573d'"),
    iceWarningCall: online.includes('iceWarning();'),
    mesaContoursCall: online.includes('mesaContours();'),
    bayPassage: online.includes('function bayPassage('),
    bayExposure: online.includes('function bayTunnelExposure('),
    bayShelter: online.includes('bay:[[.56,.64]]'),
    tunnelKind13: online.includes('}else if(kind==13){'),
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
  await ctx.addInitScript(glCounter);
  await ctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await page.waitForTimeout(300);

  add('线上原始 HTML 与部署产物字节一致', rawEqDeploy, { online: sha(online), deploy: sha(deploy) }, 'sha256 只读比对');
  add('线上产物含 D3/D4 与 D2/E1/D1/C/B3/B2/B1/A5 既有标记', Object.values(source).every(Boolean), source, 'HTML 源码只读');

  const compat = await page.evaluate(() => window.__probe.compat());
  add('线上旧成绩/影子键/杯赛与每日 v1 兼容且无章节档',
    compat.pb === 55000 && compat.lapRecord === 27000 && compat.careerRaces === 31 && compat.cup === true &&
    compat.key1 === 'nightshift-trial-v1-port' && compat.key2 === 'nightshift-trial-v2-port' &&
    compat.homeRule === 2 && compat.dailyRule === 1 && compat.chapterRaw === null &&
    compat.sampleStep === 3 && JSON.stringify(compat.bayShelter) === '[[0.56,0.64]]' &&
    JSON.stringify(compat.iceRanges) === '[[942,1248]]' &&
    compat.bayLighthouse && compat.bayTunnel && compat.trialLossWindow,
    compat, '只读函数评估+合成存档');

  const homeEntries = {};
  for (const id of ['standard', 'sprint', 'cupButton', 'trial', 'dailyButton', 'moreModes', 'careerButton', 'next', 'start']) {
    homeEntries[id] = await page.evaluate(s => window.__probe.layout('#' + s), id);
  }
  add('线上首页原有入口与换图/开赛/生涯/更多赛制入口可见可达',
    Object.values(homeEntries).every(x => x.found && x.visible && x.inViewport && x.hit),
    Object.fromEntries(Object.entries(homeEntries).map(([k, v]) => [k, { visible: v.visible, inViewport: v.inViewport, hit: v.hit }])), 'DOM 几何+命中');

  await page.locator('#next').click();
  await page.locator('#next').click();
  const iceHome = await page.evaluate(() => window.__probe.state());
  await page.locator('#start').click();
  const iceRace = await page.evaluate(() => window.__probe.state());
  add('线上真实换图开赛进入固定极光冰原且 942 m 冰段起点不变',
    iceHome.courseId === 'ice' && iceRace.courseId === 'ice' && iceRace.L === 2280 &&
    iceRace.iceStart === 942 && JSON.stringify(iceRace.surface) === '[[942,1248]]' &&
    ['count', 'race'].includes(iceRace.phase) && !iceRace.trial && !iceRace.cup && !iceRace.daily && !iceRace.chapterRun,
    { course: iceRace.courseId, L: iceRace.L, iceStart: iceRace.iceStart, surface: iceRace.surface, phase: iceRace.phase }, '真实按钮+只读探针');

  const ice = await page.evaluate(() => window.__probe.sceneAt(2, 830, 'snow', 'ice'));
  add('线上 [只读探针] 冰原 870/906 m 雪花标记几何、净空与着色器正常',
    ice.vertices === 576 && ice.onScreen > 0 && ice.featureColor > 0 && ice.sceneFeatureColor > 0 &&
    ice.clearanceViolations === 0 && ice.roadOcclusion === 0 && ice.hudOverlap === 0 &&
    ice.glError === 0 && ice.shader.linkFailures === 0 && ice.shader.linked === ice.shader.programs,
    ice, '[只读探针] 注入位置；非真实驾驶');

  await page.evaluate(() => window.__probe.home());
  await page.locator('#next').click();
  const mesaHome = await page.evaluate(() => window.__probe.state());
  await page.locator('#start').click();
  const mesaRace = await page.evaluate(() => window.__probe.state());
  add('线上真实换图开赛进入固定赤岩峡谷',
    mesaHome.courseId === 'mesa' && mesaRace.courseId === 'mesa' && mesaRace.L === 2082 &&
    ['count', 'race'].includes(mesaRace.phase) && !mesaRace.trial && !mesaRace.cup && !mesaRace.daily && !mesaRace.chapterRun,
    { course: mesaRace.courseId, L: mesaRace.L, phase: mesaRace.phase }, '真实按钮+只读探针');

  const mesa = await page.evaluate(() => window.__probe.sceneAt(3, 480, 'clear', 'mesa'));
  add('线上 [只读探针] 峡谷 570/690/810 m 岩壁轮廓 35→23→35 m、净空与着色器正常',
    mesa.vertices === 144 && mesa.onScreen > 0 && mesa.featureColor > 0 && mesa.sceneFeatureColor > 0 &&
    mesa.clearanceViolations === 0 && mesa.roadOcclusion === 0 && mesa.hudOverlap === 0 &&
    mesa.narrow.b570 >= 34 && mesa.narrow.b690 >= 22 && mesa.narrow.b690 <= 26 && mesa.narrow.b810 >= 34 &&
    mesa.glError === 0 && mesa.shader.linkFailures === 0 && mesa.shader.linked === mesa.shader.programs,
    mesa, '[只读探针] 注入位置；非真实驾驶');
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
  await ctx.close();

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
