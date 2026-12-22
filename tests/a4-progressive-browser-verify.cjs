// A4 渐进转向试验浏览器验证：离线隔离页 + 本地源码 + 模拟 SDK。
// 触屏使用 CDP 真实多触点与 touchMove，PC 使用真实键盘事件；物理步由注入探针按 1/120 秒固定推进。
// 不访问线上、不领取凭证、不提交成绩、不修改真实玩家存档；桌面模拟不写作实体设备实测，玩家体验不标通过。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a4-progressive-steering';
const SYNTH = { token: 'SYNTH-A4-PROG', no: 10099, user: 'a4_prog_verify' };
const VIEWPORTS = [
  { name: '竖屏360x540', w: 360, h: 540, touch: true },
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: '横屏744x340', w: 744, h: 340, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const KEY = { left: 'ArrowLeft', right: 'ArrowRight', brake: 's', nitro: 'Space' };
const QUICK = process.argv.includes('--quick');
fs.mkdirSync(OUT, { recursive: true });

function makeOldSave() {
  const samples = [], newer = [];
  for (let i = 0; i <= 676; i++) {
    samples.push([Math.round(120000 * i / 676), 0, 0, 0]);
    newer.push([Math.round(180000 * i / 676), 0, 0, 0]);
  }
  return {
    'nightshift-record-v1-weather-auto-standard-6': JSON.stringify({ pb: 55000, lap: 27000 }),
    'nightshift-trial-v1-port': JSON.stringify({ time: 120, samples }),
    'nightshift-trial-v2-port': JSON.stringify({ time: 180, samples: newer }),
    'nightshift-career-v1': JSON.stringify({
      xp: 4200, credits: 9000, races: 31, trials: 6, wins: 12, cups: 2, meters: 126000,
      drift: 1800, peak: 470, passes: 40, perfect: 60, clean: 5, wet: 3, sweep: 1, expert: 2, owned: ['no77'],
    }),
    'nightshift-cup-v1-3': JSON.stringify({
      size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 125000, car: 0, paint: 0, flame: 0 }],
    }),
    'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000001'] }),
    'nightshift-daily-player': 'LEGACY-TOURIST-0001',
    'nightshift-daily-queue-v1': '[]',
  };
}

const PROBE = `
window.__btnByPtr=new Map();
document.addEventListener('pointerdown',e=>{if(e.target&&e.target.id)window.__btnByPtr.set(e.pointerId,e.target.id)},true);
document.addEventListener('pointerup',e=>window.__btnByPtr.delete(e.pointerId),true);
document.addEventListener('pointercancel',e=>window.__btnByPtr.delete(e.pointerId),true);
window.__probe={
  state(){const z=exitZone(hero);return {
    phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d??0,x:hero?.x??0,v:hero?.v??0,dx:hero?.dx??0,steer:hero?.steer??0,
    power:hero?.power??0,boost:hero?.boost??0,driftDir:drift?.dir??0,driftTime:drift?.time??0,
    driftDistance:drift?.distance??0,driftTotal:drift?.total??0,driftBend:drift?.bend??null,
    brakeTicks:drift?.brakeTicks??0,brakeEnabled:!!drive?.brakeEnabled,exitEnabled:!!drive?.exitEnabled,
    neutralEnabled:!!drive?.neutralEnabled,exitRelease:drive?.exitRelease?{...drive.exitRelease}:null,exitResult:!!drive?.exitResult,
    zone:z?{ready:z.ready,pos:z.pos,end:z.bend.end,start:z.bend.start,dir:z.bend.dir,bend:drift.bend}:null,
    held:[...held.entries()],keys:[...keys],downCodes:[...downCodes],
    pointers:[...steeringPointers.entries()].map(([k,p])=>[k,{zone:p.zone,within:p.within,neutral:p.neutral,analog:p.analog,strength:p.strength,ticks:p.ticks}]),
    leftStrength:steeringStrength('left'),rightStrength:steeringStrength('right'),
    tapDir,tapLeft,tap:!!drive?.tap,energy:drive?.energy??0,charge,uses:drive?.uses??0,impacts:drive?.impacts??0,
    events:events.slice(),elapsed,trial:!!trial,cup:!!cup,daily:!!dailyRun,rotation,reverse,immersive,
    soundPressed:$('sound').getAttribute('aria-pressed'),bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir}))};},
  saveState(){return {playerKey:window.__dailyProbe?.playerKey()??null,pb,lapRecord,
    recordKey:recordKey(),trialKey:trialKey(trialRuleFor(dailyRun)),previewKey:trialKey(2),activeKey:trialKey(activeTrialRule),
    trialBest:trialBest?{time:trialBest.time,samples:trialBest.samples.length,valid:validTrial(trialBest)}:null,
    career:{...career,owned:career.owned.slice()},achievements:milestones().map(m=>({name:m[0],value:m[2],target:m[3],ok:m[2]>=m[3]})),
    seasons:[...seasons.entries()].map(([size,s])=>({size,rounds:s.rounds.length,complete:completeCup(s)})),boardSize,
    stars:stars.slice(),recent:recent.slice()};},
  localSnapshot(){return Object.keys(localStorage).filter(k=>k.startsWith('nightshift-')).sort().map(k=>[k,localStorage.getItem(k)]);},
  rpcCalls(){return window.__rpcCalls.slice();},
  lit(){const o={};for(const id of ['left','right','brake','nitro'])o[id]=$(id).classList.contains('lit');return o},
  lightDetail(){
    const cv=document.createElement('canvas');cv.width=cv.height=1;const g=cv.getContext('2d');
    const toRgb=c=>{g.fillStyle='#000';g.fillStyle=c;g.fillRect(0,0,1,1);const d=g.getImageData(0,0,1,1).data;return 'rgb('+d[0]+', '+d[1]+', '+d[2]+')'};
    const o={};for(const id of ['left','right']){
      const b=$(id),cs=getComputedStyle(b),r=b.getBoundingClientRect();
      o[id]={lit:b.classList.contains('lit'),level:b.style.getPropertyValue('--steer-level'),ink:b.style.getPropertyValue('--steer-ink'),
        bg:toRgb(cs.backgroundColor),fg:toRgb(cs.color),bgCss:cs.backgroundColor,fgCss:cs.color,
        rect:{w:r.width,h:r.height,area:r.width*r.height},strength:steeringStrength(id)};
    }return o},
  // 直接调用产品真实 update(0) 的高亮同步，不复制逻辑；暂存事件避免重复消费与音效。
  syncLights(){const saved=events.splice(0);update(0);events.push(...saved);return this.lit()},
  screenForDx(dx,dy){const box=gameBox($('steering'));const gx=box.left+box.width/2+dx,gy=box.top+box.height/2+(dy||0);
    return rotation===1?{x:H-gy,y:gx}:rotation===-1?{x:gy,y:W-gx}:{x:gx,y:gy};},
  dxOf(x,y){const box=gameBox($('steering'));return gamePoint(x,y).x-box.left-box.width/2},
  steeringBox(){const b=gameBox($('steering'));return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height,W,H,rotation}},
  setup(o){
    if($('panel').open)$('panel').close();
    setTrack(o.track??0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
    keys.clear();held.clear();downCodes.clear();steeringPointers.clear();steeringLightsDirty=false;swipe=null;tapLeft=0;tapDir=0;
    resetRace(!!o.timed);phase='race';cars.length=o.rival?2:1;elapsed=5;
    hero.d=(o.pos??452)-4;hero.v=78;hero.x=o.wall?8.5:(o.x??0);hero.dx=0;
    hero.steer=o.mirror?-1:1;hero.power=o.power??0;hero.pad=0;
    if(o.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
    drift.dir=o.mirror?-1:1;drift.bend=165;drift.time=o.tier0?.2:(o.driftTime??.8);
    drift.distance=60;drift.total=60;drift.insideTime=.3;drift.apex=.3;drift.lock=0;
    drift.brakeTicks=0;drift.brakeUsed=false;
    drive.energy=1;drive.tap=false;drive.left=0;drive.uses=0;drive.bend=0;drive.until=5;
    drive.link=null;drive.pendingLinkReward=null;drive.exitRelease=null;drive.exitResult=null;drive.exitCueBend=null;
    charge=.2;msg='';msgEnd=0;$('notice').textContent='';
    if(o.noDrift){drift.dir=0;drift.lock=0;drift.time=drift.distance=drift.apex=drift.insideTime=0;drift.brakeTicks=0;drift.brakeUsed=false;drive.exitRelease=null}
    if(o.auto)ahead(hero.d+4).k=0;
    if(o.a1Link){
      hero.d=676;hero.v=78;hero.x=0;hero.dx=0;hero.steer=-1;
      drift.dir=-1;drift.bend=509;drift.time=.8;drift.distance=60;drift.total=60;drift.insideTime=.3;drift.apex=.3;
      drive.chain=1;drive.best=1;drive.until=9;drive.bend=165;
      drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true};
    }
    if(o.rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78;cars[1].cool=0;cars[1].pad=hero.d}
    if(o.cool)hero.cool=.5;
    events.length=0;controls();},
  syncKeysToHeld(){keys.clear();tapLeft=0;for(const code of downCodes)if(bind[code])keys.add(bind[code]);return this.state()},
  setKeys(list){keys.clear();for(const k of list)keys.add(k)},
  addKey(k){keys.add(k)},clearKeys(){keys.clear()},
  seek(pos){let n=0;while(hero.d+4<pos&&n<90){simulate(1/120);n++}return this.state()},
  step(n){const c=n||1;for(let i=0;i<c;i++)simulate(1/120);return this.state()},
  consume(){const before=events.slice();if(before.includes('say'))announce(msg);events.length=0;return {events:before,notice:$('notice').textContent}},
  goHome(){home()},goPause(){pause()},goResume(){resume()},goRestart(){start(trial,dailyRun)},
  release(){release()},draw(){render();telemetry()},
  setRotation(r){immersive=true;reverse=r<0;layoutChanged();return {rotation,reverse,immersive}},
  clearRotation(){immersive=false;reverse=false;layoutChanged();return {rotation,reverse,immersive}},
  soundToggle(){document.getElementById('sound').click();return $('sound').getAttribute('aria-pressed')}
};
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from() { return { select() { return this }, eq() { return this }, order() { return this }, limit() { return { data: [] } } } },
      async rpc(name, p) {
        window.__rpcCalls.push({ name, p });
        if (name === 'resolve_session') return { data: p.p_token === window.__synthToken ? 'uid-synth' : null };
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-22' } };
        if (name === 'claim_entry') return { data: { token: 'local-synth' } };
        if (name === 'submit_result') return { data: { rank: 1 } };
        if (name === 'my_rank') return { data: null };
        if (name === 'save_download') return { data: { status: 'EMPTY' } };
        if (name === 'save_upload') return { data: { status: 'OK', version: 1 } };
        return { data: null };
      }
    }
  }) };
}

const results = [];
const unexecuted = [];
function add(item, ok, detail, evidence, env) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '注入探针', env: env || '' });
}
function check(cond, item, detail, evidence, env) { add(item, !!cond, detail, evidence, env); return !!cond; }
function rgbOf(s) {
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(String(s || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function lum([r, g, b]) {
  const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * f(r) + .7152 * f(g) + .0722 * f(b);
}
function contrast(bg, fg) {
  const a = rgbOf(bg), b = rgbOf(fg);
  if (!a || !b) return null;
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}

async function makePage(browser, vp, opts = {}) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(({ synth, loggedIn, oldSave, token, save }) => {
    window.__synthToken = token;
    if (loggedIn) {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: synth.no, username: synth.user }));
    }
    if (oldSave) for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
  }, { synth: SYNTH, loggedIn: !!opts.loggedIn, oldSave: !!opts.oldSave, save: makeOldSave(), token: SYNTH.token });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML_PATH, 'utf8')
    .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
      "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);");
  if (!html.includes('__probeReady') || !html.includes('__dailyProbe')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => window.__probeReady, { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 }).catch(() => {});
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs };
}

async function touch(cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })),
  });
}
async function centerOf(page, sel) {
  return await page.evaluate(s => {
    const b = document.querySelector(s).getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, sel);
}
let nextTouchId = 1;
const st = page => page.evaluate(() => window.__probe.state());
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);
const seek = (page, pos) => page.evaluate(x => window.__probe.seek(x), pos);
const syncKeys = page => page.evaluate(() => window.__probe.syncKeysToHeld());
const lit = page => page.evaluate(() => window.__probe.syncLights());
const screenForDx = (page, dx, dy) => page.evaluate(([x, y]) => window.__probe.screenForDx(x, y), [dx, dy]);

async function touchSteerStart(page, cdp, action, dx0 = 0) {
  const c = await centerOf(page, '#' + action);
  const id = nextTouchId++;
  await touch(cdp, 'touchStart', [{ ...c, id }]);
  if (dx0 !== 0) {
    const p = await screenForDx(page, dx0);
    await touch(cdp, 'touchMove', [{ ...p, id }]);
    await page.waitForTimeout(30); // 等待 CDP touchMove 转为 pointermove 并由产品处理
  }
  return id;
}
async function touchSteerMove(page, cdp, id, dx, dy = 0) {
  const p = await screenForDx(page, dx, dy);
  await touch(cdp, 'touchMove', [{ ...p, id }]);
  await page.waitForTimeout(30); // 等待 CDP touchMove 转为 pointermove 并由产品处理
  return p;
}
async function touchOtherStart(page, cdp, action) {
  const c = await centerOf(page, '#' + action);
  const id = nextTouchId++;
  await touch(cdp, 'touchStart', [{ ...c, id }]);
  return id;
}
async function findSteerPtr(page, action) {
  return await page.evaluate(act => {
    const s = window.__probe.state();
    let entry = s.held.find(([, a]) => a === act);
    if (!entry && (act === 'left' || act === 'right')) entry = s.held.find(([, a]) => a === 'neutral');
    if (!entry) return null;
    return { pid: entry[0], btn: window.__btnByPtr.get(entry[0]) || act };
  }, action);
}
async function dispatchSteer(page, action, type) {
  const ptr = await findSteerPtr(page, action);
  if (!ptr) return false;
  await page.evaluate(({ id, btn, type }) => document.getElementById(btn).dispatchEvent(
    new PointerEvent(type, { pointerId: id, bubbles: true })), { id: ptr.pid, btn: ptr.btn, type });
  return true;
}
async function pointerRelease(page, action) { return await dispatchSteer(page, action, 'pointerup'); }
async function pointerCancel(page, action) { return await dispatchSteer(page, action, 'pointercancel'); }
async function pointerLost(page, action) { return await dispatchSteer(page, action, 'lostpointercapture'); }
async function endAllTouch(cdp) { await touch(cdp, 'touchEnd', []); }
async function keyDown(page, action) { await page.keyboard.down(KEY[action]); }
async function keyUp(page, action) { await page.keyboard.up(KEY[action]); }
function steerOf(s) { return s.held.find(([, a]) => a === 'left' || a === 'right' || a === 'neutral')?.[1]; }
function otherOf(s) { return s.held.find(([, a]) => a === 'nitro' || a === 'brake')?.[1]; }

// 起手 → 中线停舵 → 滑出到目标比例，等待物理舵量收敛，返回状态与灯光快照。
async function analogSession(page, cdp, dir, fraction, steps = 160) {
  await setup(page, { pos: 452 });
  const sign = dir === 'right' ? 1 : -1;
  const id = await touchSteerStart(page, cdp, dir, sign * 42);
  await touchSteerMove(page, cdp, id, sign * 2);
  await step(page, 8);
  const box = await page.evaluate(() => window.__probe.steeringBox());
  const dx = sign * fraction * (box.width / 2);
  if (process.env.A4_PROG_DEBUG) console.log('ANALOG', JSON.stringify({ dir, fraction, box, dx, p: await screenForDx(page, dx) }));
  await touchSteerMove(page, cdp, id, dx);
  const s = await step(page, steps);
  await lit(page); // 先用产品 update(0) 同步高亮变量，与真实帧循环一致
  await page.waitForTimeout(150); // 等待 CSS background .06s 过渡完成
  const lights = await page.evaluate(() => window.__probe.lightDetail());
  return { id, s, lights, box, dx };
}

// 20 组合矩阵：满舵/渐进舵量/高亮/命中面积/点按/反打/模式隔离/旧档/写类 RPC。
async function verifyMatrix(browser, vp, loggedIn, oldSave) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}`;
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  try {
    const snap0 = await page.evaluate(() => window.__probe.localSnapshot());
    await setup(page, { pos: 452 });
    const state = await st(page);
    check(state.neutralEnabled, `${env} 普通竞速启用 A4 中线停舵与渐进试验`, `neutralEnabled=${state.neutralEnabled}`, '注入探针', env);

    if (vp.touch) {
      // 静止按住方向键 = 满舵（左右各一次）
      for (const [dir, startDx] of [['right', 42], ['left', -42]]) {
        await setup(page, { pos: 452 });
        const id = await touchSteerStart(page, cdp, dir, startDx);
        const s = await step(page, 100);
        await lit(page); // 与真实帧循环一致同步高亮后再读取 CSS 变量
        const strength = dir === 'right' ? s.rightStrength : s.leftStrength;
        const lights = await page.evaluate(() => window.__probe.lightDetail());
        check(steerOf(s) === dir && strength === 1 && Math.abs(s.steer) > .98 &&
          lights[dir].lit && lights[dir].level === '100%' && lights[dir].ink === '#061020',
          `${env} ${dir} 静止按住仍为满舵`, `strength=${strength} steer=${s.steer.toFixed(3)} level=${lights[dir].level} ink=${lights[dir].ink}`, ev, env);
        await endAllTouch(cdp);
      }

      // 中线停舵后滑出：25% / 50% / 满舵三档渐进 + 高亮差异与命中面积
      const levels = [];
      let baseRect = null;
      let minContrast = Infinity;
      for (const [label, fraction] of [['25%', .25], ['50%', .5], ['满舵', 1]]) {
        const a = await analogSession(page, cdp, 'right', fraction);
        const l = a.lights.right;
        const cr = contrast(l.bg, l.fg);
        if (cr !== null) minContrast = Math.min(minContrast, cr);
        levels.push({ label, fraction, strength: a.s.rightStrength, steer: a.s.steer,
          level: l.level, ink: l.ink, bg: l.bg, fg: l.fg, contrast: cr, rect: l.rect });
        const expectStrength = Math.min(1, fraction);
        const okStrength = Math.abs(a.s.rightStrength - expectStrength) < .02 &&
          a.s.steer > 0 && Math.abs(a.s.steer - expectStrength) < .08;
        check(steerOf(a.s) === 'right' && okStrength && a.s.tapLeft === 0,
          `${env} 滑出 ${label} 渐进舵量且无满舵点按补偿`,
          `strength=${a.s.rightStrength.toFixed(3)} steer=${a.s.steer.toFixed(3)} tapLeft=${a.s.tapLeft}`, ev, env);
        check(l.lit && l.level === `${expectStrength * 100}%` && cr !== null,
          `${env} ${label} 高亮与文字对比度实测`,
          `level=${l.level} ink=${l.ink} bg=${l.bg} fg=${l.fg} contrast=${cr?.toFixed(2)}`, '截图观察 + 注入探针', env);
        check(cr !== null && cr >= 4.5,
          `${env} ${label} 高亮文字对比度达到 WCAG AA 4.5:1`,
          `level=${l.level} ink=${l.ink} bg=${l.bg} fg=${l.fg} contrast=${cr?.toFixed(2)}`, '截图观察 + 注入探针', env);
        if (!baseRect) baseRect = l.rect;
        check(Math.abs(l.rect.w - baseRect.w) < .01 && Math.abs(l.rect.h - baseRect.h) < .01,
          `${env} ${label} 方向键命中面积未缩小`, `${JSON.stringify(l.rect)} vs ${JSON.stringify(baseRect)}`,
          '注入探针', env);
        await page.waitForTimeout(120); // 等待 CSS 过渡结束
        await page.evaluate(() => window.__probe.draw());
        if (vp.name === '竖屏402x776') {
          await page.screenshot({ path: path.join(OUT, `a4-prog-${label === '满舵' ? 'full' : label.includes('25') ? '25' : '50'}-${vp.name}.png`) });
        }
        await endAllTouch(cdp);
      }
      check(levels[0].steer < levels[1].steer && levels[1].steer < levels[2].steer && levels[2].steer > .98,
        `${env} 25%/50%/满舵物理舵量严格递增并达满舵`,
        levels.map(x => `${x.label}:${x.steer.toFixed(3)}/${x.level}`).join(' '), '注入探针', env);
      check(new Set(levels.map(x => x.level)).size === 3 && new Set(levels.map(x => x.bg)).size === 3,
        `${env} 三档高亮深浅互不相同`, JSON.stringify(levels.map(x => [x.level, x.bg])), '截图观察 + 注入探针', env);

      // 左右镜像
      await setup(page, { pos: 452, mirror: true });
      const mId = await touchSteerStart(page, cdp, 'left', -42);
      await touchSteerMove(page, cdp, mId, -2);
      await step(page, 8);
      const mBox = await page.evaluate(() => window.__probe.steeringBox());
      await touchSteerMove(page, cdp, mId, -.25 * (mBox.width / 2));
      const mirror = await step(page, 160);
      check(Math.abs(mirror.leftStrength - .25) < .02 && mirror.steer < 0 && Math.abs(mirror.steer + .25) < .08,
        `${env} 左弯镜像 25% 渐进舵量`, `strength=${mirror.leftStrength.toFixed(3)} steer=${mirror.steer.toFixed(3)}`, ev, env);
      await endAllTouch(cdp);

      // 点按微调仍生效
      await setup(page, { pos: 452 });
      const cRight = await centerOf(page, '#right');
      const tapId = nextTouchId++;
      await touch(cdp, 'touchStart', [{ ...cRight, id: tapId }]);
      await touch(cdp, 'touchEnd', []);
      const tapState = await st(page);
      check(tapState.tapLeft > 0 && tapState.tapDir === 1, `${env} 原有点按微调仍生效`,
        `tapLeft=${tapState.tapLeft} tapDir=${tapState.tapDir}`, 'CDP多触点 + 注入探针', env);
      await step(page, 12);
      check((await st(page)).tapLeft === 0, `${env} 点按补偿自然结束`, '', '注入探针', env);

      // 中线停舵前快速跨中线立即反打
      await setup(page, { pos: 452 });
      const fId = await touchSteerStart(page, cdp, 'right', 40);
      await step(page, 2);
      await touchSteerMove(page, cdp, fId, -40);
      await step(page, 1);
      const fast = await st(page);
      check(steerOf(fast) === 'left' && (await lit(page)).left, `${env} 停舵前快速跨中线立即反打`,
        `held=${JSON.stringify(fast.held)}`, ev, env);
      await endAllTouch(cdp);

      // 渐进态跨区反打：不产生满舵点按补偿
      const a = await analogSession(page, cdp, 'right', .25, 1);
      await touchSteerMove(page, cdp, a.id, -.25 * (a.box.width / 2));
      const rev = await st(page);
      check(steerOf(rev) === 'left' && Math.abs(rev.leftStrength - .25) < .02 && rev.tapLeft === 0,
        `${env} 渐进态跨区立即反打且不补满舵`, `held=${JSON.stringify(rev.held)} left=${rev.leftStrength.toFixed(3)} tapLeft=${rev.tapLeft}`, ev, env);
      await endAllTouch(cdp);

      // 另一手氮气/刹车与渐进方向同时操作
      for (const other of ['nitro', 'brake']) {
        await setup(page, { pos: 452 });
        const dirId = await touchSteerStart(page, cdp, 'right', 42);
        await touchSteerMove(page, cdp, dirId, 2);
        await step(page, 8);
        const box = await page.evaluate(() => window.__probe.steeringBox());
        await touchSteerMove(page, cdp, dirId, .5 * (box.width / 2));
        await touchOtherStart(page, cdp, other);
        await step(page, 4);
        const both = await st(page);
        check(steerOf(both) === 'right' && otherOf(both) === other && Math.abs(both.rightStrength - .5) < .02,
          `${env} 渐进方向 + 另一手${other}并持正常`, `strength=${both.rightStrength.toFixed(3)} held=${JSON.stringify(both.held)}`, ev, env);
        await endAllTouch(cdp);
      }
    } else {
      // PC 键盘：离散满舵，不受渐进影响
      await setup(page, { pos: 452 });
      await keyDown(page, 'right');
      await syncKeys(page);
      await step(page, 100);
      const k = await st(page);
      check(k.keys.includes('right') && k.rightStrength === 1 && k.steer > .98,
        `${env} PC 键盘按住保持离散满舵`, `strength=${k.rightStrength} steer=${k.steer.toFixed(3)}`, ev, env);
      await keyUp(page, 'right');
      check((await st(page)).keys.length === 0, `${env} PC 键盘抬起无粘键`, '', ev, env);
    }

    // 三种受保护模式沿用原操控
    for (const [mode, label] of [[{ timed: true }, '普通计时'], [{ timed: true, daily: true }, '每日挑战'], [{ cup: true }, '锦标赛']]) {
      await setup(page, { pos: 452, ...mode });
      if (vp.touch) {
        const id = await touchSteerStart(page, cdp, 'right', 40);
        await touchSteerMove(page, cdp, id, 1);
        await step(page, 14);
        const s = await st(page);
        check(steerOf(s) === 'right' && !s.neutralEnabled && s.rightStrength === 1,
          `${env} ${label} 沿用原有满舵触控`, `held=${JSON.stringify(s.held)} strength=${s.rightStrength}`, ev, env);
        await endAllTouch(cdp);
      } else {
        await keyDown(page, 'right');
        await syncKeys(page);
        await step(page, 14);
        const s = await st(page);
        check(s.keys.includes('right') && s.rightStrength === 1, `${env} ${label} 保持原键盘满舵`, '', ev, env);
        await keyUp(page, 'right');
      }
    }

    if (oldSave) {
      const save = await page.evaluate(() => window.__probe.saveState());
      check(save.pb === 55000 && save.previewKey === 'nightshift-trial-v2-port' && save.trialBest?.valid === true &&
        save.trialBest.samples === 677 && save.trialBest.time === 180 &&
        save.achievements.length === 7 && save.achievements.every(a => a.ok) &&
        save.seasons.some(x => x.size === 3 && !x.complete) && save.playerKey === 'LEGACY-TOURIST-0001',
        `${env} 首页 v2 新纪录/影子/成就/杯赛/游客身份被读取`,
        JSON.stringify({ pb: save.pb, preview: save.previewKey, trial: save.trialBest, ach: save.achievements.length, cup: save.seasons, player: save.playerKey }),
        '注入探针', env);
      await page.evaluate(() => window.__probe.goHome());
      await page.click('#moreTools');
      await page.click('#legacyTrial');
      const legacy = await page.evaluate(() => window.__probe.saveState());
      check(legacy.activeKey === 'nightshift-trial-v1-port' && legacy.trialBest?.valid === true &&
        legacy.trialBest.samples === 677 && legacy.trialBest.time === 120,
        `${env} 经典入口读取 v1 旧影子`, JSON.stringify({ key: legacy.activeKey, trial: legacy.trialBest }), '真实按钮', env);
      await page.evaluate(() => window.__probe.goHome());
      const snap1 = await page.evaluate(() => window.__probe.localSnapshot());
      check(JSON.stringify(snap0) === JSON.stringify(snap1), `${env} 渐进验证过程未改写旧档键`,
        `keys=${snap0.length}`, '注入探针', env);
    }
    if (loggedIn) {
      await page.waitForFunction(() => window.__rpcCalls.some(c => c.name === 'resolve_session'), { timeout: 6000 }).catch(() => {});
      const calls = await page.evaluate(() => window.__probe.rpcCalls());
      check(calls.some(c => c.name === 'resolve_session' && c.p?.p_token === SYNTH.token), `${env} 合成登录会话经模拟 SDK 解析`,
        JSON.stringify(calls.filter(c => c.name === 'resolve_session')), '模拟SDK', env);
    }
    const calls = await page.evaluate(() => window.__probe.rpcCalls());
    check(!calls.some(c => ['submit_result', 'claim_entry', 'save_upload', 'save_download'].includes(c.name)),
      `${env} 未触发写类 RPC`, JSON.stringify(calls.map(c => c.name)), '模拟SDK', env);
    check(errs.length === 0, `${env} 无脚本错误`, JSON.stringify(errs), '注入探针', env);
  } finally { await ctx.close(); }
}

// 详细场景：多点松手顺序、取消/丢失捕获/暂停/失焦/旋转、A1/A2/A3 与小舵量漂移门槛。
async function verifyDetailed(browser, vp, loggedIn, oldSave, idx) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}详细`;
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  try {
    const tag = `${vp.name}-${idx}`;
    await setup(page, { pos: 452 });
    check((await st(page)).neutralEnabled, `${env} 普通竞速开启渐进试验`, '', '注入探针', env);

    if (vp.touch) {
      // 多点同时操作与不同松手顺序（渐进态）
      for (const other of ['nitro', 'brake']) {
        for (const order of ['dir-first', 'other-first']) {
          await setup(page, { pos: 452 });
          const dirId = await touchSteerStart(page, cdp, 'right', 42);
          await touchSteerMove(page, cdp, dirId, 2);
          await step(page, 8);
          const box = await page.evaluate(() => window.__probe.steeringBox());
          await touchSteerMove(page, cdp, dirId, .5 * (box.width / 2));
          await touchOtherStart(page, cdp, other);
          await step(page, 2);
          const mid = await st(page);
          const midLit = await lit(page);
          const midDetail = await page.evaluate(() => window.__probe.lightDetail());
          check(steerOf(mid) === 'right' && otherOf(mid) === other &&
            Math.abs(mid.rightStrength - .5) < .02 && midLit[other] && midDetail.right.level === '50%',
            `${env} 渐进 50% + 另一手${other}并持`, `held=${JSON.stringify(mid.held)} strength=${mid.rightStrength.toFixed(3)}`, ev, env);
          if (order === 'dir-first') {
            await pointerRelease(page, 'right');
            await pointerRelease(page, other === 'brake' ? 'brake' : 'nitro');
          } else {
            await pointerRelease(page, other === 'brake' ? 'brake' : 'nitro');
            await pointerRelease(page, 'right');
          }
          await endAllTouch(cdp);
          const after = await st(page);
          check(after.held.length === 0 && after.pointers.length === 0 && !(await lit(page))[other] && !(await lit(page)).right,
            `${env} ${other} 不同松手顺序无粘键（${order}）`, `held=${JSON.stringify(after.held)}`,
            'CDP多触点 + 单指释放 + 注入探针', env);
        }
      }

      // 小舵量低于原漂移门槛不入漂；满舵在同一弯道可入漂
      await setup(page, { pos: 160, noDrift: true });
      const lowId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, lowId, 2);
      await step(page, 8);
      const lBox = await page.evaluate(() => window.__probe.steeringBox());
      await touchSteerMove(page, cdp, lowId, .25 * (lBox.width / 2));
      const low = await step(page, 60);
      check(low.driftDir === 0 && Math.abs(low.rightStrength - .25) < .02 && Math.abs(low.steer) < .74,
        `${env} 25% 小舵量低于原漂移门槛不入漂`, `driftDir=${low.driftDir} steer=${low.steer.toFixed(3)} strength=${low.rightStrength.toFixed(3)}`,
        ev, env);
      await endAllTouch(cdp);
      await setup(page, { pos: 160, noDrift: true });
      const fullId = await touchSteerStart(page, cdp, 'right', 42);
      const full = await step(page, 60);
      check(full.driftDir === 1 && Math.abs(full.steer) > .74,
        `${env} 静止满舵在原门槛下正常入漂`, `driftDir=${full.driftDir} steer=${full.steer.toFixed(3)}`, ev, env);
      await endAllTouch(cdp);

      // 取消触点、丢失捕获、暂停、失焦：渐进态无粘键
      for (const mode of ['cancel', 'lost', 'pause', 'blur']) {
        await setup(page, { pos: 452 });
        const id = await touchSteerStart(page, cdp, 'right', 42);
        await touchSteerMove(page, cdp, id, 2);
        await step(page, 8);
        const box = await page.evaluate(() => window.__probe.steeringBox());
        await touchSteerMove(page, cdp, id, .5 * (box.width / 2));
        await step(page, 2);
        if (mode === 'cancel') await pointerCancel(page, 'right');
        else if (mode === 'lost') await pointerLost(page, 'right');
        else if (mode === 'pause') await page.evaluate(() => window.__probe.goPause());
        else await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        const s = await st(page);
        const l = await lit(page);
        const detail = await page.evaluate(() => window.__probe.lightDetail());
        check(s.held.length === 0 && s.pointers.length === 0 && !l.right && !detail.right.lit,
          `${env} 渐进态 ${mode} 后无粘键且高亮复位`,
          `phase=${s.phase} held=${JSON.stringify(s.held)} lit=${l.right} level=${detail.right.level}`,
          'CDP多触点 + 单指释放 + 注入探针', env);
        await endAllTouch(cdp);
        if (mode === 'pause' || mode === 'blur') await page.evaluate(() => window.__probe.goResume());
      }

      // 竖屏内旋转 +90° / −90°：坐标、触点归属与渐进舵量
      if (vp.name.startsWith('竖屏')) {
        for (const rot of [1, -1]) {
          await setup(page, { pos: 452 });
          const r = await page.evaluate(x => window.__probe.setRotation(x), rot);
          const r0 = await st(page);
          check(r.rotation === rot && r0.held.length === 0 && r0.pointers.length === 0,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 统一释放且无粘键`,
            `rotation=${r0.rotation} held=${JSON.stringify(r0.held)}`, '注入探针', env);
          await setup(page, { pos: 452 });
          const box = await page.evaluate(() => window.__probe.steeringBox());
          const g = await screenForDx(page, 0);
          const coord = await page.evaluate(([x, y]) => window.__probe.dxOf(x, y), [g.x, g.y]);
          check(Math.abs(coord) < .01, `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 屏幕↔游戏坐标换算正确`,
            `dx=${coord.toFixed(3)} box=${JSON.stringify(box)}`, '注入探针', env);
          for (const [dir, sign] of [['right', 1], ['left', -1]]) {
            const id = await touchSteerStart(page, cdp, dir, sign * 40);
            await step(page, 2);
            check(steerOf(await st(page)) === dir,
              `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} ${dir} 起手命中`, '', ev, env);
            await touchSteerMove(page, cdp, id, sign * 2);
            await step(page, 8);
            check(steerOf(await st(page)) === 'neutral',
              `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} ${dir} 中线停舵`, '', ev, env);
            await touchSteerMove(page, cdp, id, sign * .5 * (box.width / 2));
            const s = await step(page, 100);
            const str = dir === 'right' ? s.rightStrength : s.leftStrength;
            check(steerOf(s) === dir && Math.abs(str - .5) < .02 && s.pointers.length === 1 && s.tapLeft === 0,
              `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} ${dir} 滑出 50% 渐进与指针归属`,
              `held=${JSON.stringify(s.held)} strength=${str.toFixed(3)} ptr=${s.pointers.length}`, ev, env);
            await endAllTouch(cdp);
          }
          if (idx === 0) {
            await setup(page, { pos: 452 });
            const shotId = await touchSteerStart(page, cdp, 'right', 40);
            await touchSteerMove(page, cdp, shotId, 2);
            await step(page, 8);
            await touchSteerMove(page, cdp, shotId, .5 * (box.width / 2));
            await step(page, 100);
            await lit(page);
            await page.waitForTimeout(200);
            await page.evaluate(() => window.__probe.draw());
            await page.screenshot({ path: path.join(OUT, `a4-prog-rotation-${rot > 0 ? 'plus90' : 'minus90'}-402x776.png`) });
            await endAllTouch(cdp);
          }
        }
        await page.evaluate(() => window.__probe.clearRotation());
        check((await st(page)).rotation === 0 && (await st(page)).held.length === 0,
          `${env} 退出旋转后无粘键`, '', '注入探针', env);
      }

      // A3：中性松手不误报完美出弯；满舵主动松手在 15 m 窗口仍报完美出弯
      await setup(page, { pos: 452 });
      const neutralA3 = await touchSteerStart(page, cdp, 'right', 40);
      await touchSteerMove(page, cdp, neutralA3, 2);
      await step(page, 8);
      await pointerRelease(page, 'right');
      await step(page, 1);
      const nRel = await st(page);
      const nCon = await page.evaluate(() => window.__probe.consume());
      check(!nRel.exitRelease && !nRel.exitResult && !/完美出弯/.test(nRel.msg + nCon.notice),
        `${env} 中线停舵松手不误报完美出弯`, `msg=${nRel.msg} notice=${nCon.notice}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      await setup(page, { pos: 452 });
      const pA3 = await touchSteerStart(page, cdp, 'right', 42);
      await seek(page, 459);
      await touchSteerMove(page, cdp, pA3, 2);
      await step(page, 8);
      await pointerRelease(page, 'right');
      await step(page, 1);
      const pRel = await st(page);
      const pCon = await page.evaluate(() => window.__probe.consume());
      check(!/完美出弯/.test(pRel.msg + pCon.notice),
        `${env} 中性松手（窗口内）不误报完美出弯`, `msg=${pRel.msg} notice=${pCon.notice}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      await setup(page, { pos: 452 });
      const okA3 = await touchSteerStart(page, cdp, 'right', 42);
      await seek(page, 459);
      await pointerRelease(page, 'right');
      await step(page, 1);
      const okRel = await st(page);
      const okCon = await page.evaluate(() => window.__probe.consume());
      check(/完美出弯/.test(okRel.msg + okCon.notice), `${env} 满舵主动松手仍报完美出弯`,
        `msg=${okRel.msg} notice=${okCon.notice}`, 'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      // A2 轻刹：渐进满舵重新入漂后降至 50% 维持漂移，14 步轻刹仍正常
      await setup(page, { pos: 160, noDrift: true });
      const a2Id = await touchSteerStart(page, cdp, 'right', 42);
      await step(page, 40);
      const a2Box = await page.evaluate(() => window.__probe.steeringBox());
      await touchSteerMove(page, cdp, a2Id, 2);
      await step(page, 8);
      await touchSteerMove(page, cdp, a2Id, a2Box.width / 2);
      const reDrift = await step(page, 50);
      await touchSteerMove(page, cdp, a2Id, .5 * (a2Box.width / 2));
      await step(page, 10);
      await touchOtherStart(page, cdp, 'brake');
      await step(page, 14);
      const during = await st(page);
      await pointerRelease(page, 'brake');
      await step(page, 1);
      const after = await st(page);
      check(reDrift.driftDir === 1 && during.brakeTicks === 14 && during.driftDir === 1 &&
        Math.abs(during.rightStrength - .5) < .02 && after.driftDir === 1 && after.brakeTicks === 0,
        `${env} 渐进满舵入漂后 50% 维持漂移 A2 轻刹正常`,
        `reDrift=${reDrift.driftDir} strength=${during.rightStrength.toFixed(3)} ticks=${during.brakeTicks} dir=${during.driftDir}→${after.driftDir}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      // A1 连漂：保持衔接候选，渐进方向不破坏已结算奖励
      await setup(page, { pos: 452, a1Link: true });
      const a1Before = await st(page);
      check(a1Before.link && a1Before.chain === 1, `${env} A1 连漂候选已建立`, `chain=${a1Before.chain}`, '注入探针', env);
      const a1Id = await touchSteerStart(page, cdp, 'right', 42);
      await step(page, 10);
      const a1After = await st(page);
      check(a1After.held.some(([, a]) => a === 'right') && a1After.chain >= 1,
        `${env} A1 连漂期间渐进方向不干扰衔接`, `chain=${a1After.chain} strength=${a1After.rightStrength}`, ev, env);
      await endAllTouch(cdp);

      // 复现辅助：测量 ink 切换阈值 0.55 附近的对比度，供修复定位
      if (idx === 0 && vp.name === '竖屏402x776') {
        for (const f of [.5, .55, .56]) {
          const a = await analogSession(page, cdp, 'right', f, 20);
          const l = a.lights.right, cr = contrast(l.bg, l.fg);
          check(cr !== null, `${env} ink 切换临界 ${f * 100}% 对比度实测`,
            `level=${l.level} ink=${l.ink} bg=${l.bg} fg=${l.fg} contrast=${cr?.toFixed(2)}`, '截图观察 + 注入探针', env);
          await endAllTouch(cdp);
        }
      }
    } else {
      // PC：键盘 A2/A3/A1 与小舵量不适用（离散满舵）
      await setup(page, { pos: 452 });
      await keyDown(page, 'right');
      await keyDown(page, 'brake');
      await step(page, 14);
      const during = await st(page);
      await keyUp(page, 'brake');
      await step(page, 1);
      const after = await st(page);
      check(during.brakeTicks === 14 && during.driftDir === 1 && after.driftDir === 1,
        `${env} A2 轻刹仍正常`, `ticks=${during.brakeTicks} dir=${during.driftDir}→${after.driftDir}`, ev, env);
      await keyUp(page, 'right');

      await setup(page, { pos: 452 });
      await keyDown(page, 'right');
      await seek(page, 459);
      await keyUp(page, 'right');
      await step(page, 1);
      check(/完美出弯/.test((await st(page)).msg), `${env} A3 完美出弯仍正常`, '', ev, env);

      await setup(page, { pos: 452, a1Link: true });
      await keyDown(page, 'right');
      await step(page, 10);
      check((await st(page)).chain >= 1, `${env} A1 连漂衔接仍正常`, '', ev, env);
      await keyUp(page, 'right');
    }
    check(errs.length === 0, `${env} 详细场景无脚本错误`, JSON.stringify(errs), '注入探针', env);
  } finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const vp of VIEWPORTS) {
      for (const loggedIn of [false, true]) {
        for (const oldSave of [false, true]) {
          if (QUICK && !(vp.name === '竖屏402x776' && !loggedIn && !oldSave)) continue;
          await verifyMatrix(browser, vp, loggedIn, oldSave);
        }
      }
    }
    if (!QUICK) {
      await verifyDetailed(browser, VIEWPORTS[1], false, false, 0); // 竖屏 402×776 未登录净档
      await verifyDetailed(browser, VIEWPORTS[1], true, true, 1);   // 竖屏 402×776 登录旧档
      await verifyDetailed(browser, VIEWPORTS[2], true, false, 2);  // 横屏 776×402 登录净档
      await verifyDetailed(browser, VIEWPORTS[4], true, false, 3);  // PC 1280×800 登录净档
    }
  } finally { await browser.close(); }

  const pass = results.filter(r => r.ok).length;
  const fail = results.length - pass;
  const byEvidence = {};
  for (const r of results) {
    const k = r.evidence;
    byEvidence[k] ??= { pass: 0, fail: 0 };
    byEvidence[k][r.ok ? 'pass' : 'fail']++;
  }
  unexecuted.push('实体手机、手机默认 Chrome、微信内置浏览器、真实硬件旋转、真实设备低帧手感未执行');
  unexecuted.push('玩家主观手感、渐进幅度是否顺手、25%/50% 高亮主观辨识度与舒适度未执行');
  unexecuted.push('真实账号登录、真实云端跨设备端到端与真实成绩提交未执行');
  for (const vp of VIEWPORTS.filter(v => !v.touch)) unexecuted.push(`${vp.name} 触点取消、渐进与旋转：PC 无触控输入，未执行`);
  const report = {
    meta: {
      title: 'A4 渐进转向试验浏览器验证',
      at: new Date().toISOString(),
      node: process.version,
      source: HTML_PATH,
      quick: QUICK,
      evidencePolicy: 'CDP多触点=真实触摸事件与 touchMove；单指释放=向按钮派发 PointerEvent pointerup/cancel/lostpointercapture 保留其余触点；真实键盘事件=PC 键盘；注入探针=浏览器内真实引擎固定物理步、调用产品 update(0) 同步高亮；模拟SDK=内存桩无云端；对比度=按 getComputedStyle 实算 WCAG 比值；桌面模拟视口与竖屏内旋转不是实体设备实测；玩家体验未执行',
    },
    summary: { total: results.length, pass, fail, byEvidence, quick: QUICK, unexecuted },
    results,
  };
  const file = path.join(OUT, QUICK ? 'a4-progressive-browser-quick-report.json' : 'a4-progressive-browser-report.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`汇总：${pass}/${results.length} 通过，${fail} 失败`);
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  console.log('未执行：' + JSON.stringify(unexecuted));
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.env, r.evidence, r.item, r.detail);
  if (fail) process.exitCode = 1;
})().catch(err => { console.error(err); process.exitCode = 1; });
