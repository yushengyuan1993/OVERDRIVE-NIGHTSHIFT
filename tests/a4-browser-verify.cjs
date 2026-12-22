// A4 第一项「滑回中线停舵」浏览器验证：离线隔离页 + 本地源码 + 模拟 SDK。
// 触屏使用 CDP 真实多触点与 touchMove，PC 使用真实键盘事件；物理步由注入探针按 1/120 秒固定推进。
// 不访问线上、不领取凭证、不提交成绩、不修改真实玩家存档；桌面模拟不写作实体设备实测，玩家体验不标通过。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a4-neutral-steering';
const SYNTH = { token: 'SYNTH-A4-VERIFY', no: 10099, user: 'a4_verify' };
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
    pointers:[...steeringPointers.entries()].map(([k,p])=>[k,{zone:p.zone,within:p.within,neutral:p.neutral,ticks:p.ticks}]),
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
  syncLights(){if(steeringLightsDirty){for(const id of ['left','right'])$(id).classList.toggle('lit',[...held.values()].includes(id));steeringLightsDirty=false}return this.lit()},
  // 游戏坐标（相对 #steering 中心）→ 屏幕坐标，严格使用 gamePoint 的逆变换
  screenForDx(dx,dy){const box=gameBox($('steering'));const gx=box.left+box.width/2+dx,gy=box.top+box.height/2+(dy||0);
    return rotation===1?{x:H-gy,y:gx}:rotation===-1?{x:gy,y:W-gx}:{x:gx,y:gy};},
  dxOf(x,y){const box=gameBox($('steering'));return gamePoint(x,y).x-box.left-box.width/2},
  steeringBox(){return {...gameBox($('steering')),W,H,rotation}},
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

// 触屏：从方向键真实按下，以同一指针 id 滑到游戏坐标 dx（屏幕坐标由 gamePoint 逆变换得出）。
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
// 中性态 held 值为 'neutral'，需按原方向指针找到 pid 与起手按钮再派发单指事件。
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
// Chrome 触摸 pointerId 与 CDP touch id 存在偏移，统一按 held 中的方向动作取值。
function steerOf(s) { return s.held.find(([, a]) => a === 'left' || a === 'right' || a === 'neutral')?.[1]; }
function otherOf(s) { return s.held.find(([, a]) => a === 'nitro' || a === 'brake')?.[1]; }

// 20 组合矩阵：左/右起手、7/8 步、滞回、快速反打、物理回正、模式隔离、旧档与写类 RPC。
async function verifyMatrix(browser, vp, loggedIn, oldSave) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}`;
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  try {
    const snap0 = await page.evaluate(() => window.__probe.localSnapshot());
    await setup(page, { pos: 452 });
    const state = await st(page);
    check(state.neutralEnabled, `${env} 普通竞速启用 A4 中线停舵`, `neutralEnabled=${state.neutralEnabled}`, '注入探针', env);

    if (vp.touch) {
      // 左右方向键分别起手，滑到中线 ±2 px 停留 7 步保持、第 8 步停舵。
      for (const [dir, startDx] of [['right', 46], ['left', -46]]) {
        await setup(page, { pos: 452 });
        const id = await touchSteerStart(page, cdp, dir, startDx);
        await step(page, 2);
        const before = await st(page);
        check(steerOf(before) === dir,
          `${env} ${dir} 起手后按住保持原方向`, `held=${JSON.stringify(before.held)} tapLeft=${before.tapLeft}`, ev, env);
        await touchSteerMove(page, cdp, id, dir === 'right' ? 2 : -2);
        await step(page, 7);
        const s7 = await st(page);
        await step(page, 1);
        const s8 = await st(page);
        check(steerOf(s7) === dir && steerOf(s8) === 'neutral' && s8.tapLeft === 0 && s8.pointers.length === 1,
          `${env} ${dir} 起手滑回中线 7/8 步停舵并保留指针`,
          `7步=${steerOf(s7)} 8步=${JSON.stringify(s8.held)} taps=${s8.tapLeft} ptr=${s8.pointers.length}`, ev, env);
        const li = await lit(page);
        check(!li.left && !li.right, `${env} ${dir} 中线停舵后方向键高亮熄灭`, JSON.stringify(li), 'CDP多触点 + 注入探针', env);
        const steerBefore = s8.steer;
        await step(page, 1);
        const s9 = await st(page);
        check(Math.abs(s9.steer) < Math.abs(steerBefore) && Math.abs(s9.x - s8.x) < 0.2,
          `${env} ${dir} 停舵按物理惯性回正且不瞬移`, `steer ${steerBefore}→${s9.steer} x ${s8.x}→${s9.x}`, '注入探针', env);
        // 边缘 ±6 px 抖动不反复切换
        await touchSteerMove(page, cdp, id, dir === 'right' ? 6 : -6);
        await step(page, 3);
        const j1 = await st(page);
        await touchSteerMove(page, cdp, id, dir === 'right' ? 2 : -2);
        await step(page, 3);
        const j2 = await st(page);
        check(steerOf(j1) === 'neutral' && steerOf(j2) === 'neutral',
          `${env} ${dir} 中线 ±6 px 抖动不反复切换`, `${steerOf(j1)}/${steerOf(j2)}`, ev, env);
        // 滑出 ±12 px 恢复同侧转向与高亮
        await touchSteerMove(page, cdp, id, dir === 'right' ? 12 : -12);
        await step(page, 1);
        const out = await st(page);
        const liOut = await lit(page);
        check(steerOf(out) === dir && liOut[dir],
          `${env} ${dir} 滑出中线恢复转向与高亮`, `held=${steerOf(out)} lit=${JSON.stringify(liOut)}`, ev, env);
        await endAllTouch(cdp);
        const after = await st(page);
        check(after.held.length === 0 && !(await lit(page))[dir], `${env} ${dir} 抬手清理触点与高亮`,
          `held=${JSON.stringify(after.held)}`, 'CDP多触点 + 注入探针', env);
      }
      // 快速跨中线立即反打
      await setup(page, { pos: 452 });
      const id = await touchSteerStart(page, cdp, 'right', 40);
      await step(page, 2);
      await touchSteerMove(page, cdp, id, -40);
      await step(page, 1);
      const fast = await st(page);
      check(steerOf(fast) === 'left' && (await lit(page)).left,
        `${env} 快速跨中线立即反打`, `held=${JSON.stringify(fast.held)}`, ev, env);
      await endAllTouch(cdp);
    } else {
      // PC 键盘：停舵为触控专属，键盘按住不应被中线停舵影响
      await setup(page, { pos: 452 });
      await keyDown(page, 'right');
      await syncKeys(page);
      await step(page, 20);
      const k = await st(page);
      check(k.keys.includes('right') && k.held.length === 0,
        `${env} PC 键盘按住保持原有转向`, `keys=${JSON.stringify(k.keys)} lit=${JSON.stringify(await lit(page))}（PC 键盘不驱动触控高亮）`, ev, env);
      await keyUp(page, 'right');
      check((await st(page)).keys.length === 0, `${env} PC 键盘抬起无粘键`, '', ev, env);
    }

    // 三种受保护模式保留原触控规则
    for (const [mode, label] of [[{ timed: true }, '普通计时'], [{ timed: true, daily: true }, '每日挑战'], [{ cup: true }, '锦标赛']]) {
      await setup(page, { pos: 452, ...mode });
      let mid;
      if (vp.touch) {
        const id = await touchSteerStart(page, cdp, 'right', 40);
        await touchSteerMove(page, cdp, id, 1);
        await step(page, 14);
        mid = await st(page);
        check(steerOf(mid) === 'right' && !mid.neutralEnabled,
          `${env} ${label} 中线停留保持原触控规则`, `held=${JSON.stringify(mid.held)} neutralEnabled=${mid.neutralEnabled}`, ev, env);
        await endAllTouch(cdp);
      } else {
        await keyDown(page, 'right');
        await syncKeys(page);
        await step(page, 14);
        mid = await st(page);
        check(mid.keys.includes('right'), `${env} ${label} 保持原键盘规则`, '', ev, env);
        await keyUp(page, 'right');
      }
    }

    if (oldSave) {
      const save = await page.evaluate(() => window.__probe.saveState());
      check(save.pb === 55000 && save.previewKey === 'nightshift-trial-v2-port' && save.trialBest?.valid === true &&
        save.trialBest.samples === 677 && save.trialBest.time === 180 &&
        save.achievements.length === 7 && save.achievements.every(a => a.ok) &&
        save.seasons.some(x => x.size === 3 && !x.complete) && save.playerKey === 'LEGACY-TOURIST-0001',
        `${env} 首页 v2 新纪录/影子/成就/杯赛/游客身份被读取`, JSON.stringify({
          pb: save.pb, preview: save.previewKey, trial: save.trialBest, ach: save.achievements.length, cup: save.seasons, player: save.playerKey,
        }), '注入探针', env);
      await page.evaluate(() => window.__probe.goHome());
      await page.click('#moreTools');
      await page.click('#legacyTrial');
      const legacy = await page.evaluate(() => window.__probe.saveState());
      check(legacy.activeKey === 'nightshift-trial-v1-port' && legacy.trialBest?.valid === true &&
        legacy.trialBest.samples === 677 && legacy.trialBest.time === 120,
        `${env} 经典入口读取 v1 旧影子`, JSON.stringify({ key: legacy.activeKey, trial: legacy.trialBest }), '真实按钮', env);
      await page.evaluate(() => window.__probe.goHome());
      const snap1 = await page.evaluate(() => window.__probe.localSnapshot());
      check(JSON.stringify(snap0) === JSON.stringify(snap1), `${env} A4 验证过程未改写旧档键`,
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

// 详细场景：触屏多点/顺序、取消与旋转、A1/A2/A3 交互、点按与按住。
async function verifyDetailed(browser, vp, loggedIn, oldSave, idx) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}详细`;
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  try {
    const tag = `${vp.name}-${idx}`;
    await setup(page, { pos: 452 });
    check((await st(page)).neutralEnabled, `${env} 普通竞速开启中线停舵`, '', '注入探针', env);

    if (vp.touch) {
      // 多点同时操作与不同松手顺序：方向在中线、另一手氮气或刹车
      for (const other of ['nitro', 'brake']) {
        for (const order of ['dir-first', 'other-first']) {
          await setup(page, { pos: 452 });
          const dirId = await touchSteerStart(page, cdp, 'right', 42);
          const otherId = await touchOtherStart(page, cdp, other);
          await step(page, 2);
          await touchSteerMove(page, cdp, dirId, 2);
          await step(page, 8);
          const mid = await st(page);
          const midLit = await lit(page);
          check(steerOf(mid) === 'neutral' && otherOf(mid) === other &&
            midLit[other] && !midLit.left && !midLit.right,
            `${env} 方向中线停舵 + 另一手${other}并持`, `held=${JSON.stringify(mid.held)} lit=${JSON.stringify(midLit)}`, ev, env);
          if (order === 'dir-first') {
            await pointerRelease(page, other === 'brake' ? 'brake' : 'nitro');
            await pointerRelease(page, 'right');
          } else {
            await pointerRelease(page, 'right');
            await pointerRelease(page, other === 'brake' ? 'brake' : 'nitro');
          }
          await endAllTouch(cdp);
          const after = await st(page);
          check(after.held.length === 0 && !(await lit(page))[other] && !(await lit(page)).right,
            `${env} ${other} 不同松手顺序无粘键（${order}）`, `held=${JSON.stringify(after.held)}`,
            'CDP多触点 + 单指释放 + 注入探针', env);
        }
      }

      // 点按微调与按住转向仍可用
      await setup(page, { pos: 452 });
      const cRight = await centerOf(page, '#right');
      const tapId = nextTouchId++;
      await touch(cdp, 'touchStart', [{ ...cRight, id: tapId }]);
      await touch(cdp, 'touchEnd', [{ ...cRight, id: tapId }].slice(0, 0));
      const tapState = await st(page);
      check(tapState.tapLeft > 0 && tapState.tapDir === 1, `${env} 原有点按微调仍生效`,
        `tapLeft=${tapState.tapLeft} tapDir=${tapState.tapDir}`, 'CDP多触点 + 注入探针', env);
      await step(page, 12);
      const tapAfter = await st(page);
      check(tapAfter.held.length === 0 && tapAfter.tapLeft === 0, `${env} 点按补偿自然结束无残留`,
        `held=${JSON.stringify(tapAfter.held)} tapLeft=${tapAfter.tapLeft}`, '注入探针', env);
      const holdId = await touchSteerStart(page, cdp, 'right', 42);
      await step(page, 12);
      const holdState = await st(page);
      check(steerOf(holdState) === 'right' && holdState.dx > 0,
        `${env} 静止按住右侧仍得到原有舵量`, `held=${steerOf(holdState)} dx=${holdState.dx}`, ev, env);
      await endAllTouch(cdp);

      // 取消触点、丢失捕获、暂停/恢复、失焦、旋转后无粘键
      await setup(page, { pos: 452 });
      const cId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, cId, 2);
      await step(page, 8);
      check(steerOf(await st(page)) === 'neutral', `${env} 取消前处于中性状态`, '', ev, env);
      await pointerCancel(page, 'right');
      const canceled = await st(page);
      check(canceled.held.length === 0 && canceled.pointers.length === 0 && !(await lit(page)).right,
        `${env} 触点取消清理中性指针与高亮`, `held=${JSON.stringify(canceled.held)}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      await setup(page, { pos: 452 });
      const lId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, lId, 2);
      await step(page, 8);
      await pointerLost(page, 'right');
      const lost = await st(page);
      check(lost.held.length === 0 && lost.pointers.length === 0, `${env} 丢失捕获清理指针`,
        `held=${JSON.stringify(lost.held)}`, 'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      await setup(page, { pos: 452 });
      const pId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, pId, 2);
      await step(page, 8);
      await page.evaluate(() => window.__probe.goPause());
      const paused = await st(page);
      check(paused.phase === 'paused' && paused.held.length === 0 && paused.pointers.length === 0 && !(await lit(page)).right,
        `${env} 暂停统一释放无粘键`, `phase=${paused.phase} held=${JSON.stringify(paused.held)}`,
        'CDP多触点 + 注入探针', env);
      await endAllTouch(cdp);
      await page.evaluate(() => window.__probe.goResume());

      await setup(page, { pos: 452 });
      const bId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, bId, 2);
      await step(page, 8);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      const blurred = await st(page);
      check(blurred.phase === 'paused' && blurred.held.length === 0 && blurred.pointers.length === 0 && !(await lit(page)).right,
        `${env} 失焦统一释放无粘键`, `phase=${blurred.phase} held=${JSON.stringify(blurred.held)}`,
        'CDP多触点 + 注入探针', env);
      await endAllTouch(cdp);
      await page.evaluate(() => window.__probe.goResume());

      // 竖屏内旋转 +90° / −90°：坐标与触点方向
      if (vp.name.startsWith('竖屏')) {
        for (const rot of [1, -1]) {
          await setup(page, { pos: 452 });
          const r = await page.evaluate(x => window.__probe.setRotation(x), rot);
          const afterRot = await st(page);
          check(r.rotation === rot && afterRot.held.length === 0 && afterRot.pointers.length === 0,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 触发统一释放且无粘键`,
            `rotation=${afterRot.rotation} held=${JSON.stringify(afterRot.held)}`, '注入探针', env);
          await setup(page, { pos: 452 });
          const curRot = await st(page);
          check(r.rotation === rot && curRot.rotation === rot,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 生效`, `rotation=${curRot.rotation}`, '注入探针', env);
          const box = await page.evaluate(() => window.__probe.steeringBox());
          const centerGame = await screenForDx(page, 0);
          const checkCoord = await page.evaluate(([x, y, dx]) => ({
            dx: window.__probe.dxOf(x, y), expected: dx,
          }), [centerGame.x, centerGame.y, 0]);
          check(Math.abs(checkCoord.dx) < 0.01,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 屏幕→游戏坐标换算正确`,
            `dx=${checkCoord.dx.toFixed(3)} box=${JSON.stringify(box)}`, '注入探针', env);
          // 旋转后用真实 DOM 中心命中方向键，并滑到游戏坐标中线 ±2 / 滑出 ±14
          const rightStart = await touchSteerStart(page, cdp, 'right', 40);
          await step(page, 2);
          if (process.env.A4_DEBUG && idx === 0) {
            const c = await centerOf(page, '#right');
            console.log('ROT_DEBUG', JSON.stringify({ rot, c, rightStart,
              held: (await st(page)).held,
              box: await page.evaluate(() => window.__probe.steeringBox()),
              at: await page.evaluate(({ x, y }) => ({ id: document.elementFromPoint(x, y)?.id,
                dx: window.__probe.dxOf(x, y) }), c),
              btnByPtr: await page.evaluate(() => [...window.__btnByPtr.entries()]),
            }));
          }
          check(steerOf(await st(page)) === 'right', `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 右侧起手命中`, '', ev, env);
          await touchSteerMove(page, cdp, rightStart, 2);
          await step(page, 8);
          const rMid = await st(page);
          check(steerOf(rMid) === 'neutral' && !(await lit(page)).right,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 滑回中线停舵`, `held=${JSON.stringify(rMid.held)}`, ev, env);
          await touchSteerMove(page, cdp, rightStart, 14);
          await step(page, 1);
          check(steerOf(await st(page)) === 'right' && (await lit(page)).right,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 滑出恢复右侧`, '', ev, env);
          await endAllTouch(cdp);
          const leftStart = await touchSteerStart(page, cdp, 'left', -40);
          await step(page, 2);
          await touchSteerMove(page, cdp, leftStart, -2);
          await step(page, 8);
          check(steerOf(await st(page)) === 'neutral',
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 左侧起手停舵`, '', ev, env);
          await touchSteerMove(page, cdp, leftStart, -14);
          await step(page, 1);
          check(steerOf(await st(page)) === 'left' && (await lit(page)).left,
            `${env} 旋转 ${rot > 0 ? '+90°' : '−90°'} 滑出恢复左侧`, '', ev, env);
          await endAllTouch(cdp);
          if (idx === 0 && vp.name === '竖屏402x776') {
            await setup(page, { pos: 452 });
            const shotId = await touchSteerStart(page, cdp, 'right', 40);
            await touchSteerMove(page, cdp, shotId, 2);
            await step(page, 8);
            await lit(page); // 与真实帧循环 update() 一致地同步高亮后再截图
            await page.waitForTimeout(250); // 等待 CSS 过渡结束
            await page.evaluate(() => window.__probe.draw());
            await page.screenshot({ path: path.join(OUT, `a4-rotation-${rot > 0 ? 'plus90' : 'minus90'}-402x776.png`) });
            await endAllTouch(cdp);
          }
        }
        await page.evaluate(() => window.__probe.clearRotation());
        check((await st(page)).rotation === 0 && (await st(page)).held.length === 0,
          `${env} 退出旋转后无粘键`, '', '注入探针', env);
      }
    }

    // A3：中线停舵后松手不误报主动完美出弯；正常保持方向在 15 m 窗口松手仍报完美出弯
    if (vp.touch) {
      await setup(page, { pos: 452, seek: 459 });
      const a3Id = await touchSteerStart(page, cdp, 'right', 40);
      await touchSteerMove(page, cdp, a3Id, 2);
      await step(page, 8);
      await pointerRelease(page, 'right');
      await step(page, 1);
      const neutralRelease = await st(page);
      const consumedN = await page.evaluate(() => window.__probe.consume());
      check(!neutralRelease.exitRelease && !neutralRelease.exitResult && !/完美出弯/.test(neutralRelease.msg + consumedN.notice),
        `${env} 中线停舵后松手不误报完美出弯`, `exitRelease=${JSON.stringify(neutralRelease.exitRelease)} msg=${neutralRelease.msg} notice=${consumedN.notice}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);

      await setup(page, { pos: 452 });
      const a3Ok = await touchSteerStart(page, cdp, 'right', 42);
      await seek(page, 459);
      await pointerRelease(page, 'right');
      await step(page, 1);
      const okRelease = await st(page);
      const consumedOk = await page.evaluate(() => window.__probe.consume());
      check(/完美出弯/.test(okRelease.msg + consumedOk.notice), `${env} A3 正常主动松手仍报完美出弯`,
        `msg=${okRelease.msg} notice=${consumedOk.notice}`, 'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);
    } else {
      await setup(page, { pos: 452 });
      await keyDown(page, 'right');
      await seek(page, 459);
      await keyUp(page, 'right');
      await step(page, 1);
      const okRelease = await st(page);
      await page.evaluate(() => window.__probe.consume());
      check(/完美出弯/.test(okRelease.msg), `${env} A3 正常主动松手仍报完美出弯`, `msg=${okRelease.msg}`, ev, env);
    }

    // A2 轻刹：停舵期间原漂移按物理自然结束（非误报完美出弯），恢复方向重新入漂后轻刹仍正常
    await setup(page, { pos: 452 });
    if (vp.touch) {
      const nId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, nId, 2);
      await step(page, 8);
      const neutralDrift = await st(page);
      const neutralNotice = await page.evaluate(() => window.__probe.consume());
      check(neutralDrift.driftDir === 0 && !/完美出弯/.test(neutralDrift.msg + neutralNotice.notice),
        `${env} 停舵自动出漂不误报完美出弯`, `dir=${neutralDrift.driftDir} msg=${neutralDrift.msg}`,
        'CDP多触点 + 注入探针', env);
      await touchSteerMove(page, cdp, nId, 42);
      await step(page, 1);
      check(steerOf(await st(page)) === 'right', `${env} 停舵后滑出恢复方向控制`, '', 'CDP多触点 + 注入探针', env);
      await endAllTouch(cdp);
      // 独立正常漂移中验证 A2 轻刹不受 A4 改动影响
      await setup(page, { pos: 452 });
      const dId = await touchSteerStart(page, cdp, 'right', 42);
      await step(page, 2);
      await touchOtherStart(page, cdp, 'brake');
      await step(page, 14);
      const during = await st(page);
      await pointerRelease(page, 'brake');
      await step(page, 1);
      const after = await st(page);
      check(during.brakeTicks === 14 && during.driftDir === 1 && after.driftDir === 1 && after.brakeTicks === 0,
        `${env} A2 轻刹仍正常`, `ticks=${during.brakeTicks} dir=${during.driftDir}→${after.driftDir}`,
        'CDP多触点 + 单指释放 + 注入探针', env);
      await endAllTouch(cdp);
    } else {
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
    }

    // A1 连漂：保留原有衔接判定，停舵不影响已建立的连漂状态
    await setup(page, { pos: 452, a1Link: true });
    const a1Before = await st(page);
    check(a1Before.link && a1Before.chain === 1, `${env} A1 连漂候选已建立`, `chain=${a1Before.chain}`, '注入探针', env);
    if (vp.touch) {
      const a1Id = await touchSteerStart(page, cdp, 'right', 42);
      await step(page, 10);
      const a1After = await st(page);
      check(a1After.held.some(([, a]) => a === 'right') && a1After.chain >= 1,
        `${env} A1 连漂期间按住方向不被停舵干扰`, `held=${JSON.stringify(a1After.held)} chain=${a1After.chain}`, ev, env);
      await endAllTouch(cdp);
    } else {
      await keyDown(page, 'right');
      await step(page, 10);
      await keyUp(page, 'right');
    }

    // 截图留证：中性停舵态高亮熄灭
    if (vp.touch) {
      await setup(page, { pos: 452 });
      const sId = await touchSteerStart(page, cdp, 'right', 42);
      await touchSteerMove(page, cdp, sId, 2);
      await step(page, 8);
      await lit(page); // 与真实帧循环 update() 一致地同步高亮后再截图
      await page.waitForTimeout(250); // 等待 CSS 过渡结束
      await page.evaluate(() => window.__probe.draw());
      await page.screenshot({ path: path.join(OUT, `a4-neutral-${tag}.png`) });
      await endAllTouch(cdp);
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
  unexecuted.push('玩家主观手感、滑回中线的舒适度与是否愿意继续使用未执行');
  unexecuted.push('真实账号登录、真实云端跨设备端到端与真实成绩提交未执行');
  for (const vp of VIEWPORTS.filter(v => !v.touch)) unexecuted.push(`${vp.name} 触点取消与旋转：PC 无触控输入，未执行`);
  const report = {
    meta: {
      title: 'A4 滑回中线停舵浏览器验证',
      at: new Date().toISOString(),
      node: process.version,
      source: HTML_PATH,
      quick: QUICK,
      evidencePolicy: 'CDP多触点=真实触摸事件与 touchMove；单指释放=向按钮派发 PointerEvent pointerup/cancel/lostpointercapture 保留其余触点；真实键盘事件=PC 键盘；注入探针=浏览器内真实引擎固定物理步；模拟SDK=内存桩无云端；桌面模拟视口与竖屏内旋转不是实体设备实测；玩家体验未执行',
    },
    summary: { total: results.length, pass, fail, byEvidence, quick: QUICK, unexecuted },
    results,
  };
  const file = path.join(OUT, QUICK ? 'a4-browser-quick-report.json' : 'a4-browser-report.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`汇总：${pass}/${results.length} 通过，${fail} 失败`);
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  console.log('未执行：' + JSON.stringify(unexecuted));
  for (const r of results.filter(x => !x.ok)) console.log('FAIL', r.env, r.evidence, r.item, r.detail);
  if (fail) process.exitCode = 1;
})().catch(err => { console.error(err); process.exitCode = 1; });
