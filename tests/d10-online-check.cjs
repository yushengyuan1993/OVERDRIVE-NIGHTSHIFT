// D10 提交部署后线上只读核查：真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成存档。
// 不登录、不提交成绩、不覆盖真实玩家存档、不写真实云端；写类 RPC 拦截计数应为 0。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const URL = 'https://overdrive-nightshift-63026.app.workbuddy.host/?sharecode=QRQW5M6N5G';
const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const ONLINE_PATH = '/tmp/d10-online-after.html';
const DEPLOY_PATH = path.join(ROOT, '.deploy-overdrive/index.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/d10-release');
const WRITE_RPC = ['submit_result', 'claim_entry', 'save_upload', 'save_download', 'recovery_reset', 'account_set_password'];

const PROBE = `
window.__rpcCalls=window.__rpcCalls||[];
window.__probe={
 ready(){return !document.getElementById('accountButton').hidden},
 state(){return {phase,courseId:course.id,courseIndex:courses.findIndex(c=>c.id===course.id),courseName:course.name,L,LAPS,view,reduced:reduced.matches,
  hero:{d:+hero.d.toFixed(2),x:+hero.x.toFixed(2),v:+hero.v.toFixed(2)},weather:weather.mode,
  railsVertices:rails.count,roadVertices:road.count,glError:gl.getError(),
  shader:JSON.parse(JSON.stringify(window.__glShaderStats||{})),
  loggedIn:!document.getElementById('accountLoggedIn').hidden}},
 layout(sel){const el=document.querySelector(sel);if(!el)return {found:false};
  const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
  return {found:true,text:el.textContent.trim().slice(0,160),visible:cs.display!=='none'&&cs.visibility!=='hidden'&&cs.opacity!=='0',
   reachable:!!r.width&&!!r.height&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}},
 eventInfo(){const e=typeof scenicEvent==='undefined'?null:scenicEvent;if(!e)return null;
  camera();const pose=scenicEventPose(e,hero.d,L,reduced.matches,weather.fog);
  const data=new Float32Array(e.mesh.count*13);gl.bindBuffer(gl.ARRAY_BUFFER,e.mesh.buf);
  gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);gl.bindBuffer(gl.ARRAY_BUFFER,null);
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,front=0,inView=0,minClear=1e9;
  for(let i=0;i<data.length;i+=13){const q=project([data[i]+pose.offset[0],data[i+1]+pose.offset[1],data[i+2]+pose.offset[2]]);
   for(let d=0;d<L;d+=6)minClear=Math.min(minClear,Math.hypot(track[d].p[0]-data[i],track[d].p[2]-data[i+2]));
   if(q[2]<=2)continue;front++;x0=min(x0,q[0]);y0=min(y0,q[1]);x1=max(x1,q[0]);y1=max(y1,q[1]);
   if(q[0]>=0&&q[0]<=W&&q[1]>=0&&q[1]<=H)inView++}
  return {kind:e.kind,distance:e.distance,L,center:e.center.map(v=>+v.toFixed(1)),meshCount:e.mesh.count,
   pose:{visible:pose.visible,opacity:+pose.opacity.toFixed(4)},minClear:+minClear.toFixed(2),
   box:front?{x0:+x0.toFixed(1),y0:+y0.toFixed(1),x1:+x1.toFixed(1),y1:+y1.toFixed(1)}:null,front,inView,
   eventTintUniform:!!gl.getUniformLocation(city.p,'eventTint'),eventOpacityUniform:!!gl.getUniformLocation(city.p,'eventOpacity'),
   view,reduced:reduced.matches,heroD:+hero.d.toFixed(2),glError:gl.getError()}},
 fogCurve(){const e=typeof scenicEvent==='undefined'?null:scenicEvent;if(!e)return null;
  return [0,.5,.55,.68,.7,.8,1].map(fog=>{const p=scenicEventPose(e,e.distance-140,L,reduced.matches,fog);
   return {fog,opacity:+p.opacity.toFixed(4),visible:p.visible}})},
 eventAB(){camera();render();telemetry();
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
  const a=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,a);
  const info=this.eventInfo(),hudBefore=document.getElementById('hud').toDataURL();
  const saved=typeof scenicEvent==='undefined'?null:scenicEvent;if(typeof scenicEvent!=='undefined')scenicEvent=null;render();
  const b=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,b);
  if(typeof scenicEvent!=='undefined')scenicEvent=saved;render();telemetry();
  const hudAfter=document.getElementById('hud').toDataURL();
  const left=[],right=[],roadQuads=[];
  for(let d=hero.d;d<=hero.d+90;d+=2){const t=at(d),l=project(point(t,-5.2,.05)),r=project(point(t,5.2,.05));
   if(!(l[2]>1&&r[2]>1)){left.push(null);right.push(null);continue}
   left.push([l[0],h-1-l[1]]);right.push([r[0],h-1-r[1]])}
  for(let i=0;i+1<left.length;i++)if(left[i]&&right[i]&&left[i+1]&&right[i+1])roadQuads.push([left[i],right[i],right[i+1],left[i+1]]);
  const cross=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  const inRoad=x=>{for(const q of roadQuads){let ok=true,fs=0;for(let k=0;k<4;k++){
   const s=cross(q[k],q[(k+1)%4],x[0],x[1]);if(k===0)fs=s;else if((s<0)!==(fs<0)){ok=false;break}}if(ok)return true}return false};
  const car=project(point(at(hero.d),hero.x,.6));
  const carBox=car[2]>1?[Math.max(0,Math.floor(car[0]-34)),Math.max(0,Math.floor(h-1-car[1]-34)),Math.min(w-1,Math.ceil(car[0]+34)),Math.min(h-1,Math.ceil(h-1-car[1]+34))]:null;
  const box=info?.box?[Math.max(0,Math.floor(info.box.x0)),Math.max(0,Math.floor(h-1-info.box.y1)),Math.min(w-1,Math.ceil(info.box.x1)),Math.min(h-1,Math.ceil(h-1-info.box.y0))]:null;
  let total=0,boxDiff=0,roadDiff=0,carDiff=0,blowout=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
   if(d>4){total++;const lumA=(a[i]+a[i+1]+a[i+2])/3,lumB=(b[i]+b[i+1]+b[i+2])/3;
    if((a[i]>250||a[i+1]>250||a[i+2]>250)&&d>20&&lumA>lumB+4)blowout++;
    if(inRoad([x,y]))roadDiff++;
    if(carBox&&x>=carBox[0]&&x<=carBox[2]&&y>=carBox[1]&&y<=carBox[3])carDiff++}
   if(box&&x>=box[0]&&x<=box[2]&&y>=box[1]&&y<=box[3]&&d>4)boxDiff++}
  return {opacity:info?.pose.opacity,visible:info?.pose.visible,boxDiff,total,roadDiff,carDiff,blowout,
   hudSame:hudBefore===hudAfter,glError:gl.getError()}},
 renderNow(){camera();render();telemetry();return gl.getError()},
 countdown(){let g=0;while(phase==='count'&&g++<600)update(1/60);return phase},
 driveBatch(n=2){for(let i=0;i<n;i++)update(1/60);const k=ahead(hero.d+45).k,kNow=ahead(hero.d+6).k,kFar=ahead(hero.d+90).k;
  return {phase,d:hero.d,x:hero.x,v:hero.v,k,kNow,kFar,elapsed,glError:gl.getError()}},
 home(){home()},rpc(){return JSON.parse(JSON.stringify(window.__rpcCalls))},
 dailyProbe(){const r1='R1-0000001',r2='R2-H-0000002',out={};
  try{window.OD.previewChallenge(r2,'clear');out.previewR2='allowed'}catch(e){out.previewR2='rejected'}
  out.startR2=window.OD.startChallenge(r2,'clear',1,()=>{});
  try{window.OD.previewChallenge(r1,'clear');out.previewR1='allowed'}catch(e){out.previewR1='rejected'}
  out.startR1=window.OD.startChallenge(r1,'clear',1,()=>{});out.startedCode=course.code;
  home();return out}
};
window.__probeReady=1;
`;

function fakeSdk() {
  window.__rpcCalls = [];
  const db = {
    from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
    async rpc(name) {
      window.__rpcCalls.push({ name });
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
    'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001', 'R2-H-0000002'], recent: ['R2-T-0000004', 'R1-0000005'] }),
    'nightshift-daily-player': 'D10-ONLINE-READONLY-SYNTH',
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
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function driveTo(page, targetD, maxSteps = 3000) {
  const direction = { value: 0 }, pressed = new Set();
  let braking = false, nitro = false;
  const setDir = async dir => {
    if (dir === direction.value) return;
    const opp = dir > 0 ? 'ArrowLeft' : 'ArrowRight', want = dir > 0 ? 'ArrowRight' : 'ArrowLeft';
    if (dir === 0) { for (const k of [...pressed]) await page.keyboard.up(k); pressed.clear(); }
    else {
      if (pressed.has(opp)) { await page.keyboard.up(opp); pressed.delete(opp); }
      if (!pressed.has(want)) { await page.keyboard.down(want); pressed.add(want); }
    }
    direction.value = dir;
  };
  try {
    await page.keyboard.down('ArrowUp');
    for (let i = 0; i < maxSteps; i++) {
      const info = await page.evaluate(() => window.__probe.driveBatch(2));
      if (info.phase !== 'race' || info.d >= targetD) return info;
      const sharp = Math.abs(info.k) > .008 || Math.abs(info.kFar) > .008;
      const want = Math.abs(info.kNow) > .0042 ? Math.sign(info.kNow) :
        Math.abs(info.k) > .0026 ? Math.sign(info.k) : info.x > 1.4 ? -1 : info.x < -1.4 ? 1 : 0;
      await setDir(want);
      if (sharp !== braking) { await page.keyboard[sharp ? 'down' : 'up']('ArrowDown'); braking = sharp; }
      if (!nitro && info.d > 100 && !sharp) { await page.keyboard.down('Space'); nitro = true; }
      if (nitro && sharp) { await page.keyboard.up('Space'); nitro = false; }
    }
    return await page.evaluate(() => window.__probe.driveBatch(0));
  } finally {
    for (const k of pressed) await page.keyboard.up(k);
    await page.keyboard.up('ArrowUp');
    if (braking) await page.keyboard.up('ArrowDown');
    if (nitro) await page.keyboard.up('Space');
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const online = fs.readFileSync(ONLINE_PATH, 'utf8');
  const deploy = fs.readFileSync(DEPLOY_PATH, 'utf8');
  add('线上原始 HTML 与部署产物 SHA-256 逐字节一致', sha(online) === sha(deploy), { online: sha(online), deploy: sha(deploy) }, 'sha256 只读比对');
  const markers = {
    scenicEventSpec: online.includes('function scenicEventSpec('),
    scenicEventPose: online.includes('function scenicEventPose('),
    buildScenicEvent: online.includes('function buildScenicEvent('),
    eventTint: online.includes('uniform float t,trackLen,eventOpacity,eventTint;'),
    eventTintScope: online.includes('gl.uniform1f(city.u.eventTint,1)') && online.includes('gl.uniform1f(city.u.eventTint,0)'),
    reflectSkip: online.includes('if(!reflect&&scenicEvent'),
    r2Routes: online.includes('function generateCourseV2('),
    dailyV1: online.includes('nightshift-trial-v1') && online.includes('nightshift-trial-v2-'),
    chapters: online.includes('id="careerTabs"') && online.includes('<button>章节</button>'),
    sharecode: URL.includes('sharecode=QRQW5M6N5G'),
  };
  add('线上产物含 D10 事件实现与既有 R2/每日/生涯标记', Object.values(markers).every(Boolean), markers, 'HTML 源码只读');

  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errs = [], blocked = [];
  page.on('pageerror', e => errs.push(e.message));
  const marker = /\}\)\(\);\s*<\/script>\s*<script>/;
  const probeHtml = online.replace(marker, PROBE + '\n})();\n</script>\n<script>');
  await ctx.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (req.resourceType() === 'document') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: probeHtml });
    if (/cdn\.jsdelivr\.net/.test(u)) return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = req.postData() || '';
    if (WRITE_RPC.some(n => u.includes(n) || body.includes(n))) { blocked.push({ url: u, method: req.method() }); return route.abort(); }
    return route.continue();
  });
  await ctx.addInitScript(glCounter);
  await ctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  await page.waitForTimeout(200);

  const shader = await page.evaluate(() => window.__probe.state().shader);
  add('线上着色器链接 7/7、0 失败', shader.linked === 7 && shader.programs === 7 && shader.linkFailures === 0, shader, '只读 GL 计数');

  for (const [map, kind] of [['port', 'train'], ['bay', 'whales']]) {
    const cur = await page.evaluate(() => window.__probe.state());
    if (cur.courseId !== map) {
      const idx = map === 'port' ? 0 : 1, steps = (idx - cur.courseIndex + 6) % 6;
      for (let i = 0; i < steps; i++) await page.locator('#next').click();
    }
    const info = await page.evaluate(() => window.__probe.eventInfo());
    const curve = await page.evaluate(() => window.__probe.fogCurve());
    add(`线上 ${map}（${kind}）事件规格、净空与浓雾隐藏`,
      info && info.kind === kind && info.minClear >= 50 && info.eventTintUniform && info.eventOpacityUniform &&
      curve.filter(x => x.fog <= .5).every(x => x.opacity === 1 && x.visible) &&
      curve.filter(x => x.fog >= .7).every(x => x.opacity === 0 && !x.visible),
      { info, curve }, '只读探针');
    await page.locator('#start').click();
    await page.evaluate(() => window.__probe.countdown());
    await driveTo(page, info.distance - 140);
    const ab = await page.evaluate(() => window.__probe.eventAB());
    add(`线上 ${map} 真实入口连续驾驶至全显阶段，同帧 A/B 可辨且无行车空间侵入`,
      ab.opacity === 1 && ab.visible && ab.boxDiff > 40 && ab.roadDiff === 0 && ab.carDiff === 0 &&
      ab.blowout < 60 && ab.hudSame && ab.glError === 0,
      { target: info.distance, ...ab }, '真实入口+键盘驾驶+同帧像素 A/B');
    await page.locator('#pause').click();
    await page.locator('#exit').click();
  }

  const daily = await page.evaluate(() => window.__probe.dailyProbe());
  add('线上每日挑战仍只接受 R1、拒绝 R2', daily.previewR2 === 'rejected' && daily.previewR1 === 'allowed' && daily.startedCode === 'R1-0000001', daily, '真实预览接口');
  const book = await page.evaluate(() => window.__probe.layout('#mapBook'));
  await page.locator('#mapBook').click();
  const styles = [];
  for (const s of ['#routeStyleH', '#routeStyleT', '#routeStyleM']) styles.push(await page.evaluate(sel => window.__probe.layout(sel), s));
  add('线上 R2 地图册入口与三风格按钮可达', book.visible && book.reachable && styles.every(s => s.visible && s.reachable), { book, styles }, '真实面板');
  await page.locator('#routesClose').click();
  await page.locator('#careerButton').click();
  await page.locator('#careerTabs button:nth-child(4)').click();
  const chapterRows = await page.evaluate(() => [...document.querySelectorAll('#careerList article')].map(a => a.querySelector('b')?.textContent.trim()));
  add('线上生涯「章节」入口保持', chapterRows.length === 6 && chapterRows[0].includes('冲上领奖台') && chapterRows[5].includes('追上烈风'), chapterRows, '真实面板');

  // 竖屏模拟视口入口可达性
  const mctx = await browser.newContext({ viewport: { width: 402, height: 776 }, hasTouch: true, isMobile: true });
  const mpage = await mctx.newPage();
  const merrs = [];
  mpage.on('pageerror', e => merrs.push(e.message));
  await mctx.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (req.resourceType() === 'document') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: probeHtml });
    if (/cdn\.jsdelivr\.net/.test(u)) return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    const body = req.postData() || '';
    if (WRITE_RPC.some(n => u.includes(n) || body.includes(n))) { blocked.push({ url: u, method: req.method() }); return route.abort(); }
    return route.continue();
  });
  await mctx.addInitScript(save => { for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v); }, syntheticSave());
  await mpage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await mpage.waitForFunction(() => window.__probe && window.__probe.ready(), { timeout: 30000 });
  const mStart = await mpage.evaluate(() => window.__probe.layout('#start'));
  const mEvent = await mpage.evaluate(() => window.__probe.eventInfo());
  add('线上竖屏模拟视口开赛入口与夜港事件可用', mStart.visible && mStart.reachable && mEvent.kind === 'train' && merrs.length === 0, { mStart, kind: mEvent.kind, errs: merrs }, '桌面 Chrome 模拟视口，非实体手机');
  await mctx.close();

  const calls = await page.evaluate(() => window.__probe.rpc());
  add('线上核查未触发写类云请求、写类拦截为 0、无脚本错误',
    !calls.some(c => WRITE_RPC.includes(c.name)) && blocked.length === 0 && errs.length === 0,
    { rpc: calls.map(c => c.name), blocked, errs }, '模拟SDK+拦截+控制台');
  await ctx.close();

  const summary = { total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length };
  const report = {
    meta: {
      at: new Date().toISOString(), url: URL,
      onlineSha256: sha(online), deploySha256: sha(deploy), rawEqDeploy: sha(online) === sha(deploy),
      mode: '真实线上 HTML + 注入只读探针 + 模拟 SDK + 合成 localStorage；未登录、未提交成绩、未覆盖真实存档、未写真实云端',
      device: '桌面 Chrome 159 + Playwright，WebGL2/SwiftShader；竖屏为桌面模拟，非实体手机实测',
    },
    summary, results,
  };
  fs.writeFileSync(path.join(OUT, 'online-check.json'), JSON.stringify(report, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.item, r.detail);
  await browser.close();
  if (summary.fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
