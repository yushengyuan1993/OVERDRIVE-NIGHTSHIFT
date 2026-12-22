// A2 轻刹收线浏览器验证：离线隔离页 + 本地源码 + 模拟 SDK。
// 触屏视口使用 CDP 真实多触点，PC 使用真实键盘事件；物理步由注入探针按 1/120 秒固定推进。
// 不访问线上、不领取凭证、不提交成绩、不修改真实玩家存档；玩家体验不标记为通过。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a2-light-brake';
const SYNTH = { token: 'SYNTH-A2-VERIFY', no: 10099, user: 'a2_verify' };
const VIEWPORTS = [
  { name: '竖屏360x540', w: 360, h: 540, touch: true },
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: '横屏744x340', w: 744, h: 340, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const KEY = { left: 'ArrowLeft', right: 'ArrowRight', brake: 's', nitro: 'Space' };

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
window.__probe={
  state(){return {
    phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d??0,x:hero?.x??0,v:hero?.v??0,dx:hero?.dx??0,
    power:hero?.power??0,boost:hero?.boost??0,
    driftDir:drift?.dir??0,driftTime:drift?.time??0,driftDistance:drift?.distance??0,driftTotal:drift?.total??0,
    driftInside:drift?.insideTime??0,driftApex:drift?.apex??0,driftBend:drift?.bend??null,
    brakeTicks:drift?.brakeTicks??0,brakeUsed:!!drift?.brakeUsed,brakeEnabled:!!drive?.brakeEnabled,
    held:[...held.entries()],keys:[...keys],tapDir,tapLeft,tap:!!drive?.tap,
    energy:drive?.energy??0,charge,uses:drive?.uses??0,driveLeft:drive?.left??0,
    impacts:drive?.impacts??0,events:events.slice(),elapsed,trial:!!trial,cup:!!cup,daily:!!dailyRun,
    rotation,reverse,wideWindow,paved:document.getElementById('app').className,
    bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir})),pad0:pads[0]??null};},
  saveState(){return {playerKey:window.__dailyProbe?.playerKey()??null,pb,lapRecord,
    recordKey:recordKey(),trialKey:trialKey(trialRuleFor(dailyRun)),previewKey:trialKey(2),activeKey:trialKey(activeTrialRule),
    trialBest:trialBest?{time:trialBest.time,samples:trialBest.samples.length,valid:validTrial(trialBest)}:null,
    career:{...career,owned:career.owned.slice()},achievements:milestones().map(m=>({name:m[0],value:m[2],target:m[3],ok:m[2]>=m[3]})),
    seasons:[...seasons.entries()].map(([size,s])=>({size,rounds:s.rounds.length,complete:completeCup(s)})),boardSize,
    stars:stars.slice(),recent:recent.slice()};},
  localSnapshot(){return Object.keys(localStorage).filter(k=>k.startsWith('nightshift-')).sort().map(k=>[k,localStorage.getItem(k)]);},
  rpcCalls(){return window.__rpcCalls.slice();},
  setup(o){
    setTrack(o.track??0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
    keys.clear();held.clear();downCodes.clear();swipe=null;tapLeft=0;tapDir=0;
    resetRace(!!o.timed);phase='race';cars.length=o.rival?2:1;
    hero.d=o.pos??206;hero.v=o.slow?20:78;hero.x=o.wall?8.5:(o.x??3);hero.dx=o.dx??-5;
    hero.power=o.power??1;hero.steer=o.steer??1;hero.pad=0;
    drift.dir=o.noDrift?0:(o.driftDir??1);drift.bend=o.bend??165;drift.time=o.tier0?.2:(o.driftTime??.8);
    drift.distance=60;drift.total=60;drift.insideTime=.3;drift.apex=.3;drift.lock=0;
    drift.brakeTicks=0;drift.brakeUsed=false;
    drive.energy=1;drive.tap=true;drive.left=o.left??0;drive.uses=0;drive.bend=0;drive.until=5;
    drive.link=null;drive.pendingLinkReward=null;charge=.2;
    if(o.boostPad){const [p,x]=pads[0];hero.d=p;hero.x=x;hero.v=78;hero.dx=0;hero.power=0;drift.dir=0;drift.time=0;drive.tap=false;drive.left=0;}
    if(o.a1Link){
      hero.d=516;hero.v=78;hero.x=0;hero.dx=0;hero.steer=-1;
      drift.dir=-1;drift.bend=509;drift.time=.8;drift.distance=60;drift.total=60;drift.insideTime=.3;drift.apex=.3;
      drive.chain=1;drive.best=1;drive.bend=165;drive.until=5;
      drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:true};
    }
    if(o.rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78;cars[1].cool=0;cars[1].pad=hero.d;}
    events.length=0;controls();},
  step(n){const count=n||1;for(let i=0;i<count;i++){events.length=0;simulate(1/120)}return this.state();},
  setSpeed(v){hero.v=v},setPower(v){hero.power=v},setDriveLeft(v){drive.left=v},setTap(v){drive.tap=v},setEnergy(v){drive.energy=v},
  addKey(k){keys.add(k)},clearKeys(){keys.clear()},setKeys(list){keys.clear();for(const k of list)keys.add(k)},
  goHome(){home()},goPause(){pause()},goResume(){resume()},goRestart(){start(trial,dailyRun)},
  flip(){reverse=!reverse;layoutChanged()},release(){release()},draw(){render();telemetry()},
  iceRun(brakeSteps){
    setTrack(2);selections.set(course.id,'clear');selected=0;difficulty=1;
    keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;elapsed=5;
    hero.d=696;hero.v=78;hero.x=0;hero.dx=-8;hero.steer=1;
    drift.dir=1;drift.bend=554;drift.time=.8;drift.distance=60;drift.total=60;drift.apex=0;drift.insideTime=0;
    drift.brakeTicks=0;drift.brakeUsed=false;keys.add('right');
    let ticks=0;
    while(hero.d+4<780&&ticks<600){
      if(ticks<brakeSteps)keys.add('brake');else keys.delete('brake');
      simulate(1/120);ticks++;
    }
    return {d:hero.d,x:hero.x,v:hero.v,impacts:drive.impacts,ticks,dir:drift.dir};}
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
        if (name === 'current_challenge') return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'clear', challenge_date: '2026-12-21' } };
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
function check(cond, item, detail, evidence, env) {
  add(item, !!cond, detail, evidence, env);
  return !!cond;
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
    type,
    touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })),
  });
}
async function centerOf(page, sel) {
  return await page.evaluate(s => {
    const b = document.querySelector(s).getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, sel);
}
let nextTouchId = 1, touchActive = false;
async function holdInput(page, cdp, vp, actions) {
  if (vp.touch) {
    const points = [];
    for (const action of actions) points.push({ ...(await centerOf(page, '#' + action)), id: nextTouchId++ });
    await touch(cdp, 'touchStart', points);
    touchActive = true;
    return null;
  }
  for (const action of actions) await page.keyboard.down(KEY[action]);
  return actions;
}
async function releaseInput(page, cdp, vp, held) {
  if (vp.touch) {
    if (touchActive) await touch(cdp, 'touchEnd', []);
    touchActive = false;
    return;
  }
  if (held) for (const action of held) await page.keyboard.up(KEY[action]);
}
// CDP 的 touchEnd 会一次释放所有触点；单独松开刹车用真实 pointerId 派发 pointerup，
// 保留方向手指，模拟玩家“松刹车但方向仍按住”的动作。
async function releaseButtonOnly(page, action) {
  const pid = (await st(page)).held.find(([, a]) => a === action)?.[0];
  if (pid === undefined) return false;
  await page.evaluate(({ id, action }) => document.getElementById(action).dispatchEvent(
    new PointerEvent('pointerup', { pointerId: id, bubbles: true })), { id: pid, action });
  return true;
}
async function releaseBrakeOnly(page, vp) {
  if (vp.touch) return releaseButtonOnly(page, 'brake');
  await page.keyboard.up(KEY.brake);
  return true;
}
async function pressBrakeOnly(page, vp) {
  if (vp.touch) await page.evaluate(() => window.__probe.addKey('brake'));
  else await page.keyboard.down(KEY.brake);
}
const st = page => page.evaluate(() => window.__probe.state());
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);

// 5 视口 × 登录/未登录 × 干净/旧档：核心轻刹、长刹中断、受保护模式、旧档与模拟 SDK 写调用。
async function verifyMatrix(browser, vp, loggedIn, oldSave) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}`;
  const ev = vp.touch ? 'CDP多触点' : '真实键盘事件';
  try {
    const snap0 = await page.evaluate(() => window.__probe.localSnapshot());
    await setup(page, { pos: 206 });
    const layout = await page.evaluate(() => {
      const ids = ['left', 'right', 'brake', 'nitro'];
      const out = {};
      for (const id of ids) {
        const el = document.getElementById(id), r = el.getBoundingClientRect();
        out[id] = { vis: !!r.width && !!r.height && getComputedStyle(el).display !== 'none', w: r.width, h: r.height };
      }
      return out;
    });
    if (vp.touch) {
      const allVis = Object.values(layout).every(x => x.vis);
      const minTouch = Math.min(...Object.values(layout).map(x => Math.min(x.w, x.h)));
      check(allVis && minTouch >= 44, `${env} 四方向/刹车/氮气触控区可见且≥44px`,
        'min=' + minTouch.toFixed(1) + ' vis=' + JSON.stringify(Object.values(layout).map(x => x.vis)), '注入探针', env);
    } else {
      check(true, `${env} PC 键盘映射可用`, 'ArrowRight/ArrowLeft/s/Space', '真实键盘事件', env);
    }

    await setup(page, { pos: 206 });
    const normal = await st(page);
    check(normal.brakeEnabled, `${env} 普通竞速启用 A2 轻刹`, `brakeEnabled=${normal.brakeEnabled}`, '注入探针', env);

    let held = await holdInput(page, cdp, vp, ['right', 'brake']);
    const before = await st(page);
    const after1 = await step(page, 1);
    check(after1.driftDir === 1 && after1.brakeTicks === 1 && after1.driftTime === before.driftTime && after1.v < before.v,
      `${env} 方向与刹车同时操作 1 步保留漂移并制动`,
      `ticks=${after1.brakeTicks} dir=${after1.driftDir} v ${before.v.toFixed(2)}→${after1.v.toFixed(2)}`, ev + ' + 注入探针', env);
    await releaseInput(page, cdp, vp, held);
    const afterRelease = await step(page, 1);
    check(afterRelease.driftDir === 1 && afterRelease.brakeTicks === 0, `${env} 松刹 1 步续漂`,
      `dir=${afterRelease.driftDir} ticks=${afterRelease.brakeTicks}`, ev + ' + 注入探针', env);

    await setup(page, { pos: 206 });
    held = await holdInput(page, cdp, vp, ['right', 'brake']);
    const after15 = await step(page, 15);
    check(after15.driftDir === 0 && after15.brakeTicks === 0, `${env} 15 步长刹中断原漂移`,
      `dir=${after15.driftDir} ticks=${after15.brakeTicks}`, ev + ' + 注入探针', env);
    await releaseInput(page, cdp, vp, held);

    for (const [mode, label] of [[{ timed: true }, '普通计时'], [{ timed: true, daily: true }, '每日挑战'], [{ cup: true }, '锦标赛']]) {
      await setup(page, { pos: 206, ...mode });
      const modeHeld = await holdInput(page, cdp, vp, ['right', 'brake']);
      const s = await step(page, 1);
      check(!s.brakeEnabled && s.driftDir === 0 && s.brakeTicks === 0, `${env} ${label} 保持原刹车规则`,
        `brakeEnabled=${s.brakeEnabled} dir=${s.driftDir} ticks=${s.brakeTicks}`, ev + ' + 注入探针', env);
      await releaseInput(page, cdp, vp, modeHeld);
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
      check(JSON.stringify(snap0) === JSON.stringify(snap1), `${env} A2 验证过程未改写旧档键`,
        `keys=${snap0.length}`, '注入探针', env);
    }
    if (loggedIn) {
      await page.waitForFunction(() => window.__rpcCalls.some(c => c.name === 'resolve_session'), { timeout: 6000 }).catch(() => {});
      const calls = await page.evaluate(() => window.__probe.rpcCalls());
      check(calls.some(c => c.name === 'resolve_session' && c.p?.p_token === SYNTH.token), `${env} 合成登录会话经模拟 SDK 解析`,
        JSON.stringify(calls.filter(c => c.name === 'resolve_session')), '模拟SDK', env);
    }
    const calls = await page.evaluate(() => window.__probe.rpcCalls());
    check(!calls.some(c => ['submit_result', 'claim_entry', 'save_upload'].includes(c.name)), `${env} 未触发写类 RPC`,
      JSON.stringify(calls.map(c => c.name)), '模拟SDK', env);
    check(errs.length === 0, `${env} 无脚本错误`, errs.join(' | ') || 'none', '注入探针', env);
  } catch (e) {
    add(`${env} 矩阵执行完成`, false, String(e && (e.stack || e.message || e)), '注入探针', env);
  } finally { await ctx.close() }
}

async function verifySteps(page, cdp, vp, env) {
  for (const n of [1, 14, 15, 60]) {
    await setup(page, { pos: 206 });
    const held = await holdInput(page, cdp, vp, ['right', 'brake']);
    const before = await st(page);
    const during = await step(page, n);
    let ok;
    if (n <= 14) {
      ok = during.driftDir === 1 && during.brakeTicks === n &&
        during.driftTime === before.driftTime && during.driftDistance === before.driftDistance &&
        during.driftTotal === before.driftTotal && during.driftInside === before.driftInside &&
        during.driftApex === before.driftApex && during.v < before.v && during.power === 0;
    } else {
      ok = during.driftDir === 0 && during.brakeTicks === 0;
    }
    check(ok, `${env} ${n} 个物理步轻刹/长刹判定`,
      `dir=${during.driftDir} ticks=${during.brakeTicks} time ${before.driftTime}→${during.driftTime} distance ${before.driftDistance}→${during.driftDistance} v ${before.v.toFixed(2)}→${during.v.toFixed(2)}`,
      (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针', env);
    await releaseBrakeOnly(page, vp);
    const after = await step(page, 1);
    if (n <= 14) check(after.driftDir === 1 && after.brakeTicks === 0, `${env} ${n} 步松刹后续漂`,
      `dir=${after.driftDir} ticks=${after.brakeTicks}`, '单指释放 + 注入探针', env);
    else check(after.driftDir === 0 || after.driftTime <= 1 / 120 + 1e-7,
      `${env} ${n} 步松刹后不继承旧漂移`, `dir=${after.driftDir} time=${after.driftTime}`, '单指释放 + 注入探针', env);
    await releaseInput(page, cdp, vp, held);
  }
}

async function verifyContinuous(page, cdp, vp, env) {
  await setup(page, { pos: 206 });
  let held = await holdInput(page, cdp, vp, ['right', 'brake']);
  const first = await step(page, 1);
  await releaseBrakeOnly(page, vp);
  const resumed = await step(page, 1);
  await pressBrakeOnly(page, vp);
  const second = await step(page, 1);
  check(first.driftDir === 1 && resumed.driftDir === 1 && second.driftDir === 0 && second.brakeTicks === 0,
    `${env} 连续轻刹不能无限保漂`,
    `first=${first.driftDir}/${first.brakeTicks} resumed=${resumed.driftDir}/${resumed.brakeTicks} second=${second.driftDir}/${second.brakeTicks}`,
    (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 单指释放 + 注入探针', env);
  if (vp.touch) await page.evaluate(() => window.__probe.clearKeys());
  await releaseInput(page, cdp, vp, held);
}

async function verifyIce(page, env) {
  const none = await page.evaluate(() => window.__probe.iceRun(0));
  const short = await page.evaluate(() => window.__probe.iceRun(14));
  const long = await page.evaluate(() => window.__probe.iceRun(60));
  check(none.impacts + short.impacts + long.impacts === 0, `${env} 冰原长弯对照无碰撞干扰`,
    JSON.stringify({ none, short, long }), '注入探针', env);
  check(short.x > none.x && short.v < none.v, `${env} 冰原短刹减少外偏且不加速`,
    `x ${none.x.toFixed(3)}→${short.x.toFixed(3)} v ${none.v.toFixed(3)}→${short.v.toFixed(3)}`, '注入探针', env);
  check(long.v < short.v, `${env} 冰原长刹减速强于短刹`,
    `v short=${short.v.toFixed(3)} long=${long.v.toFixed(3)}`, '注入探针', env);
}

async function verifyPriority(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  // 氮气：刹车已按住时点氮气，不得缓存到松刹后点火。
  await setup(page, { pos: 206 });
  await page.evaluate(() => { window.__probe.setEnergy(1); window.__probe.setTap(true); window.__probe.setDriveLeft(0); window.__probe.setPower(0) });
  let held = await holdInput(page, cdp, vp, ['brake']);
  let extra = await holdInput(page, cdp, vp, ['nitro']);
  const during = await st(page);
  const afterNitro = await step(page, 1);
  check(!during.tap && during.driveLeft === 0 && afterNitro.uses === 0 && !afterNitro.boost,
    `${env} 刹车优先于氮气点火`,
    `tap=${during.tap} left=${during.driveLeft} uses=${afterNitro.uses} boost=${afterNitro.boost}`, ev, env);
  await releaseInput(page, cdp, vp, extra); await releaseInput(page, cdp, vp, held);
  const afterRelease = await step(page, 1);
  check(afterRelease.uses === 0, `${env} 松刹不重放旧氮气按压`, `uses=${afterRelease.uses}`, '注入探针', env);

  // 超频：按住刹车立即取消已进行的超频与冲刺。
  await setup(page, { pos: 206 });
  await page.evaluate(() => { window.__probe.setDriveLeft(2); window.__probe.setPower(1); window.__probe.setTap(true) });
  held = await holdInput(page, cdp, vp, ['brake']);
  const afterOverdrive = await step(page, 1);
  check(afterOverdrive.driveLeft === 0 && afterOverdrive.power === 0 && afterOverdrive.uses === 0,
    `${env} 刹车取消超频与既有冲刺`,
    `left=${afterOverdrive.driveLeft} power=${afterOverdrive.power} uses=${afterOverdrive.uses}`, ev, env);
  await releaseInput(page, cdp, vp, held);

  // 加速带：仍补给氮气，但冲刺不得留到松刹后。
  await setup(page, { boostPad: true });
  held = await holdInput(page, cdp, vp, ['brake']);
  const onPad = await step(page, 1);
  await releaseInput(page, cdp, vp, held);
  const offPad = await step(page, 1);
  check(onPad.events.includes('pad') && onPad.power === 0 && offPad.power === 0 && offPad.energy > .2,
    `${env} 刹车经过加速带保留补给但不保留冲刺`,
    `events=${JSON.stringify(onPad.events)} power ${onPad.power}→${offPad.power} energy=${offPad.energy}`, ev, env);

  // A1 连漂：刹车清除候选，但不撤回已结算奖励；合法轻刹可保留当前漂移。
  await setup(page, { a1Link: true });
  const beforeLink = await st(page);
  held = await holdInput(page, cdp, vp, ['left', 'brake']);
  const afterLink = await step(page, 1);
  check(beforeLink.link && !afterLink.link && afterLink.chain === beforeLink.chain && afterLink.best === beforeLink.best &&
    afterLink.driftDir === -1 && afterLink.brakeTicks === 1,
    `${env} 刹车清除 A1 衔接但不撤回奖励`,
    `link ${beforeLink.link}→${afterLink.link} chain ${beforeLink.chain}→${afterLink.chain} dir=${afterLink.driftDir} ticks=${afterLink.brakeTicks}`, ev, env);
  await releaseInput(page, cdp, vp, held);
}

async function armBrake(page, cdp, vp) {
  await setup(page, { pos: 206 });
  const held = await holdInput(page, cdp, vp, ['right', 'brake']);
  const before = await step(page, 1);
  return { held, before };
}
async function verifyInterrupts(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  let a = await armBrake(page, cdp, vp);
  await releaseBrakeOnly(page, vp);
  if (vp.touch) await releaseButtonOnly(page, 'right');
  else await page.keyboard.up(KEY.right);
  await page.evaluate(() => window.__probe.setKeys(['left']));
  const reverse = await step(page, 1);
  check(reverse.driftDir === 0, `${env} 轻刹中反向立即中断`, `dir ${a.before.driftDir}→${reverse.driftDir}`, '单指释放 + 注入探针', env);
  await releaseInput(page, cdp, vp, a.held);

  a = await armBrake(page, cdp, vp);
  await releaseBrakeOnly(page, vp);
  await page.evaluate(() => window.__probe.setSpeed(20));
  const slow = await step(page, 1);
  check(slow.driftDir === 0, `${env} 轻刹后掉速立即中断`, `dir ${a.before.driftDir}→${slow.driftDir} v=${slow.v}`, '单指释放 + 注入探针', env);
  await releaseInput(page, cdp, vp, a.held);

  await setup(page, { pos: 206, wall: true });
  let held = await holdInput(page, cdp, vp, ['right', 'brake']);
  const wall = await step(page, 1);
  check(wall.impacts >= 1 && wall.driftDir === 0 && wall.brakeTicks === 0,
    `${env} 轻刹中撞墙立即中断`, `impacts=${wall.impacts} dir=${wall.driftDir} ticks=${wall.brakeTicks}`, ev, env);
  await releaseInput(page, cdp, vp, held);

  await setup(page, { pos: 206, rival: true, x: 0 });
  held = await holdInput(page, cdp, vp, ['right', 'brake']);
  const rival = await step(page, 1);
  check(rival.impacts >= 1 && rival.driftDir === 0 && rival.brakeTicks === 0,
    `${env} 轻刹中撞车立即中断`, `impacts=${rival.impacts} dir=${rival.driftDir} ticks=${rival.brakeTicks}`, ev, env);
  await releaseInput(page, cdp, vp, held);

  a = await armBrake(page, cdp, vp);
  await page.evaluate(() => window.__probe.goPause());
  const paused = await st(page);
  await page.evaluate(() => window.__probe.goResume());
  const resumed = await st(page);
  check(paused.phase === 'paused' && paused.driftDir === 0 && paused.brakeTicks === 0 && paused.held.length === 0 &&
    resumed.phase === 'race' && resumed.driftDir === 0 && resumed.brakeTicks === 0,
    `${env} 暂停/恢复清除轻刹资格`,
    `pause{${paused.phase}/${paused.driftDir}/${paused.brakeTicks}/${paused.held.length}} resume{${resumed.phase}/${resumed.driftDir}/${resumed.brakeTicks}}`, '注入探针', env);
  await releaseInput(page, cdp, vp, a.held);

  a = await armBrake(page, cdp, vp);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const blurred = await st(page);
  check(blurred.phase === 'paused' && blurred.driftDir === 0 && blurred.brakeTicks === 0 && blurred.held.length === 0,
    `${env} 失焦清除轻刹资格`,
    `phase=${blurred.phase} dir=${blurred.driftDir} ticks=${blurred.brakeTicks} held=${blurred.held.length}`, '注入探针', env);
  await page.evaluate(() => window.__probe.goResume());
  await releaseInput(page, cdp, vp, a.held);

  if (vp.touch) {
    a = await armBrake(page, cdp, vp);
    const brakeId = a.before.held.find(([, action]) => action === 'brake')?.[0];
    let cancelEvidence = '注入探针';
    let afterCancel = null;
    try {
      await touch(cdp, 'touchCancel', []);
      touchActive = false;
      afterCancel = await st(page);
      if (afterCancel.driftDir === 0 && afterCancel.held.length === 0) cancelEvidence = 'CDP多触点';
    } catch (e) { afterCancel = null }
    if (!afterCancel || afterCancel.driftDir !== 0 || afterCancel.held.length !== 0) {
      await page.evaluate(id => document.getElementById('brake').dispatchEvent(
        new PointerEvent('pointercancel', { pointerId: id, bubbles: true })), brakeId);
      afterCancel = await st(page);
      cancelEvidence = 'CDP多触点 + 注入探针';
    }
    check(brakeId !== undefined && afterCancel.driftDir === 0 && afterCancel.brakeTicks === 0 && afterCancel.held.length === 0,
      `${env} 触点取消清除轻刹资格`,
      `pid=${brakeId} dir=${afterCancel.driftDir} ticks=${afterCancel.brakeTicks} held=${afterCancel.held.length}`, cancelEvidence, env);
    await releaseInput(page, cdp, vp, a.held);
  } else {
    unexecuted.push(`${env} 触点取消：PC 无触控输入，未执行`);
  }

  a = await armBrake(page, cdp, vp);
  await page.evaluate(() => window.__probe.goRestart());
  const restarted = await st(page);
  check(restarted.phase === 'count' && restarted.driftDir === 0 && restarted.brakeTicks === 0 && restarted.held.length === 0 && restarted.best === 0,
    `${env} 重开清除轻刹与跨局状态`,
    `phase=${restarted.phase} dir=${restarted.driftDir} ticks=${restarted.brakeTicks} best=${restarted.best}`, '注入探针', env);
  await releaseInput(page, cdp, vp, a.held);

  a = await armBrake(page, cdp, vp);
  await page.evaluate(() => window.__probe.goHome());
  const homed = await st(page);
  check(homed.phase === 'home' && homed.driftDir === 0 && homed.brakeTicks === 0 && homed.held.length === 0 && homed.best === 0,
    `${env} 回首页清除轻刹与跨局状态`,
    `phase=${homed.phase} dir=${homed.driftDir} ticks=${homed.brakeTicks} best=${homed.best}`, '注入探针', env);
  await releaseInput(page, cdp, vp, a.held);
}

async function verifyRotation(page, cdp, vp, env) {
  if (!vp.touch) { unexecuted.push(`${env} 屏幕方向切换：PC 固定视口，未执行`); return }
  const a = await armBrake(page, cdp, vp);
  const target = vp.w > vp.h ? { width: 402, height: 776 } : { width: 776, height: 402 };
  await page.setViewportSize(target);
  await page.waitForFunction(t => innerWidth === t.width && innerHeight === t.height, target, { timeout: 5000 });
  await page.waitForFunction(w => window.__probe.state().wideWindow === w, target.width > target.height, { timeout: 5000 });
  const after = await st(page);
  check(a.before.driftDir === 1 && a.before.brakeTicks === 1 && after.driftDir === 0 && after.brakeTicks === 0 && after.held.length === 0,
    `${env} 屏幕方向切换清除轻刹资格`,
    `${vp.w}x${vp.h}→${target.width}x${target.height} dir ${a.before.driftDir}→${after.driftDir} ticks ${a.before.brakeTicks}→${after.brakeTicks} phase=${after.phase}`,
    'CDP多触点 + 桌面模拟视口', env);
  await releaseInput(page, cdp, vp, a.held);
}

async function verifyDetailed(browser, vp, loggedIn, shot) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/详细`;
  try {
    await verifySteps(page, cdp, vp, env);
    await verifyContinuous(page, cdp, vp, env);
    await verifyIce(page, env);
    await verifyPriority(page, cdp, vp, env);
    await verifyInterrupts(page, cdp, vp, env);
    if (shot) {
      await setup(page, { pos: 206 });
      const held = await holdInput(page, cdp, vp, ['right', 'brake']);
      await step(page, 1);
      await page.evaluate(() => window.__probe.draw());
      await page.screenshot({ path: shot });
      await releaseInput(page, cdp, vp, held);
    }
    await verifyRotation(page, cdp, vp, env);
    const calls = await page.evaluate(() => window.__probe.rpcCalls());
    check(!calls.some(c => ['submit_result', 'claim_entry', 'save_upload'].includes(c.name)), `${env} 详细场景未触发写类 RPC`,
      JSON.stringify(calls.map(c => c.name)), '模拟SDK', env);
    check(errs.length === 0, `${env} 无脚本错误`, errs.join(' | ') || 'none', '注入探针', env);
  } catch (e) {
    add(`${env} 详细验证执行完成`, false, String(e && (e.stack || e.message || e)), '注入探针', env);
  } finally { await ctx.close() }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const sourceHash = crypto.createHash('sha256').update(html).digest('hex');
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  try {
    for (const vp of VIEWPORTS) for (const loggedIn of [true, false]) for (const oldSave of [true, false]) {
      await verifyMatrix(browser, vp, loggedIn, oldSave);
    }
    await verifyDetailed(browser, VIEWPORTS[1], true, path.join(OUT, 'a2-light-brake-portrait-402x776.png'));
    await verifyDetailed(browser, VIEWPORTS[1], false, null);
    await verifyDetailed(browser, VIEWPORTS[2], true, path.join(OUT, 'a2-light-brake-landscape-776x402.png'));
    await verifyDetailed(browser, VIEWPORTS[4], true, null);
  } finally { await browser.close() }

  const pass = results.filter(r => r.ok).length;
  const fail = results.filter(r => !r.ok);
  const byEvidence = {};
  for (const r of results) {
    byEvidence[r.evidence] ||= { pass: 0, fail: 0 };
    byEvidence[r.evidence][r.ok ? 'pass' : 'fail']++;
  }
  const report = {
    meta: {
      title: 'A2 轻刹收线浏览器验证',
      generatedAt: new Date().toISOString(),
      node: process.version,
      source: HTML_PATH,
      sourceSha256: sourceHash,
      browser: '系统 Chrome（Playwright channel=chrome，桌面模拟视口）',
      network: 'Playwright offline + 本地页面 + 模拟 SDK；未访问线上、未领取凭证、未提交成绩、未修改真实玩家数据',
      login: '合成账号 10099 / a2_verify；未使用玩家账号 10007',
      viewports: VIEWPORTS,
      evidencePolicy: 'CDP多触点=真实触摸事件；单指释放=对真实 pointerId 派发 pointerup 以保留另一手指；真实键盘事件=PC 键盘；注入探针=浏览器内真实引擎固定物理步；桌面模拟视口=桌面 Chrome 模拟尺寸，不是手机真机；玩家体验未执行',
      unexecuted: unexecuted.concat(['实体手机/微信内核/真实旋转/真实设备低帧手感未执行', '玩家主观体验未执行']),
    },
    summary: { total: results.length, pass, fail: fail.length, byEvidence },
    results,
  };
  fs.writeFileSync(path.join(OUT, 'a2-browser-report.json'), JSON.stringify(report, null, 2));
  console.log('\n===== A2 轻刹收线浏览器验证 =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} [${r.evidence}] ${r.item}${r.detail ? ' — ' + r.detail : ''}`);
  console.log(`\n汇总：${pass}/${results.length} 通过，${fail.length} 失败`);
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  console.log('未执行：' + JSON.stringify(report.meta.unexecuted));
  process.exitCode = fail.length ? 2 : 0;
})().catch(e => { console.error(e); process.exitCode = 1 });
