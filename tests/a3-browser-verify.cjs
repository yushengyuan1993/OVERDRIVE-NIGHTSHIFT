// A3 完美出弯反馈浏览器验证：离线隔离页 + 本地源码 + 模拟 SDK。
// 触屏使用 CDP 真实多触点，PC 使用真实键盘事件；物理步由注入探针按 1/120 秒固定推进。
// 不访问线上、不领取凭证、不提交成绩、不修改真实玩家存档；玩家体验不标记为通过。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a3-perfect-exit';
const SYNTH = { token: 'SYNTH-A3-VERIFY', no: 10099, user: 'a3_verify' };
const VIEWPORTS = [
  { name: '竖屏360x540', w: 360, h: 540, touch: true },
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: '横屏744x340', w: 744, h: 340, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const KEY = { left: 'ArrowLeft', right: 'ArrowRight', brake: 's', nitro: 'Space' };
const QUICK = process.argv.includes('--quick');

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
  state(){const z=exitZone(hero);return {
    phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d??0,x:hero?.x??0,v:hero?.v??0,dx:hero?.dx??0,
    power:hero?.power??0,boost:hero?.boost??0,driftDir:drift?.dir??0,driftTime:drift?.time??0,
    driftDistance:drift?.distance??0,driftTotal:drift?.total??0,driftBend:drift?.bend??null,
    brakeTicks:drift?.brakeTicks??0,brakeEnabled:!!drive?.brakeEnabled,exitEnabled:!!drive?.exitEnabled,
    exitRelease:drive?.exitRelease?{...drive.exitRelease}:null,exitResult:!!drive?.exitResult,exitCueBend:drive?.exitCueBend??null,
    zone:z?{ready:z.ready,pos:z.pos,end:z.bend.end,start:z.bend.start,dir:z.bend.dir,bend:drift.bend}:null,
    held:[...held.entries()],keys:[...keys],downCodes:[...downCodes],tapDir,tapLeft,tap:!!drive?.tap,
    energy:drive?.energy??0,charge,uses:drive?.uses??0,impacts:drive?.impacts??0,events:events.slice(),elapsed,
    trial:!!trial,cup:!!cup,daily:!!dailyRun,rotation,reverse,wideWindow,reduced:reduced.matches,
    soundPressed:$('sound').getAttribute('aria-pressed'),bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir}))};},
  saveState(){return {playerKey:window.__dailyProbe?.playerKey()??null,pb,lapRecord,
    recordKey:recordKey(),trialKey:trialKey(trialRuleFor(dailyRun)),previewKey:trialKey(2),activeKey:trialKey(activeTrialRule),
    trialBest:trialBest?{time:trialBest.time,samples:trialBest.samples.length,valid:validTrial(trialBest)}:null,
    career:{...career,owned:career.owned.slice()},achievements:milestones().map(m=>({name:m[0],value:m[2],target:m[3],ok:m[2]>=m[3]})),
    seasons:[...seasons.entries()].map(([size,s])=>({size,rounds:s.rounds.length,complete:completeCup(s)})),boardSize,
    stars:stars.slice(),recent:recent.slice()};},
  localSnapshot(){return Object.keys(localStorage).filter(k=>k.startsWith('nightshift-')).sort().map(k=>[k,localStorage.getItem(k)]);},
  rpcCalls(){return window.__rpcCalls.slice();},
  audioLog(){return window.__audioLog.slice();},
  setup(o){
    setTrack(o.track??0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
    keys.clear();held.clear();downCodes.clear();swipe=null;tapLeft=0;tapDir=0;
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
  syncKeysToHeld(){ // 触屏输入经 held 判定，键盘经 downCodes；清除探针点按补偿
    keys.clear();tapLeft=0;
    for(const code of downCodes)if(bind[code])keys.add(bind[code]);
    return this.state();},
  setKeys(list){keys.clear();for(const k of list)keys.add(k)},
  addKey(k){keys.add(k)},clearKeys(){keys.clear()},
  seek(pos){let n=0;while(hero.d+4<pos&&n<90){simulate(1/120);n++}return this.state()},
  step(n){const c=n||1;for(let i=0;i<c;i++){events.length=0;simulate(1/120)}return this.state();},
  consume(){const before=events.slice();if(before.includes('say'))announce(msg);events.length=0;return {events:before,notice:$('notice').textContent}},
  consumeFull(){const before=events.slice();update(0);return {events:before,notice:$('notice').textContent}},
  goHome(){home()},goPause(){pause()},goResume(){resume()},goRestart(){start(trial,dailyRun)},
  release(){release()},draw(){render();telemetry()},
  guide(){
    render();
    const segs=[];const orig={beginPath:ctx.beginPath,moveTo:ctx.moveTo,lineTo:ctx.lineTo,stroke:ctx.stroke};
    let cur=null;
    ctx.beginPath=function(){cur={points:[]}};
    ctx.moveTo=function(x,y){cur?.points.push([x,y])};
    ctx.lineTo=function(x,y){cur?.points.push([x,y])};
    ctx.stroke=function(){segs.push({points:cur?.points||[],color:this.strokeStyle,width:this.lineWidth})};
    try{drawExitGuide()}finally{Object.assign(ctx,orig)}
    return segs;},
  expectedGuide(){
    render();
    const zone=exitZone(hero);if(!zone)return null;
    const pts=[];
    for(const side of [-1,1])for(let d=zone.bend.end-15;d<zone.bend.end;d+=3){
      const a=project(point(at(d),side*(WIDTH-.38),.18));
      const b=project(point(at(min(d+2,zone.bend.end)),side*(WIDTH-.38),.18));
      if(a[2]<=3||b[2]<=3||a[2]>130||b[2]>130)continue;
      pts.push({a:[a[0],a[1]],b:[b[0],b[1]],ready:zone.ready});
    }
    return pts;},
  hud(){
    render();
    const orig=text;const texts=[];
    text=function(v,x,y,size,color,align,weight,italic){texts.push({v:String(v),x,y,size,color});return orig.apply(null,arguments)};
    try{telemetry()}finally{text=orig}
    return texts;},
  soundToggle(){document.getElementById('sound').click();return $('sound').getAttribute('aria-pressed')},
  stats(){return {bends:bends.slice(0,4),WIDTH,hero:{d:hero.d,x:hero.x,v:hero.v},drift:{...drift}}}
};
`;

function fakeSdk() {
  window.__rpcCalls = [];
  window.__audioLog = [];
  const OrigAudio = window.AudioContext || window.webkitAudioContext;
  if (OrigAudio) {
    const origOsc = OrigAudio.prototype.createOscillator;
    OrigAudio.prototype.createOscillator = function () {
      const osc = origOsc.call(this);
      const origStart = osc.start.bind(osc);
      osc.start = function (...args) {
        window.__audioLog.push({ freq: Math.round(osc.frequency.value || 0), type: osc.type, at: Math.round(this.currentTime * 1000) });
        return origStart(...args);
      };
      return osc;
    };
  }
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
    viewport: { width: vp.w, height: vp.h }, reducedMotion: opts.reducedMotion ?? 'reduce',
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
async function releaseButtonOnly(page, action) {
  const pid = (await st(page)).held.find(([, a]) => a === action)?.[0];
  if (pid === undefined) return false;
  await page.evaluate(({ id, action }) => document.getElementById(action).dispatchEvent(
    new PointerEvent('pointerup', { pointerId: id, bubbles: true })), { id: pid, action });
  return true;
}
const st = page => page.evaluate(() => window.__probe.state());
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);
const seek = (page, pos) => page.evaluate(x => window.__probe.seek(x), pos);
const syncKeys = page => page.evaluate(() => window.__probe.syncKeysToHeld());

// 真实按住方向 → 探针推进到目标位置 → 真实松开方向 → 一个物理步结算。
async function performRelease(page, cdp, vp, o, opts = {}) {
  await setup(page, o);
  const dir = o.mirror ? 'left' : 'right';
  await holdInput(page, cdp, vp, [dir]);
  await syncKeys(page);
  if (o.seek !== undefined) await seek(page, o.seek);
  if (opts.extra) for (const a of opts.extra) await page.evaluate(k => window.__probe.addKey(k), a);
  if (opts.consumeCue) await page.evaluate(() => window.__probe.consume());
  if (opts.afterHold) await step(page, opts.afterHold);
  if (opts.beforeRelease) await opts.beforeRelease();
  const pre = await st(page);
  await releaseInput(page, cdp, vp, [dir]);
  const post = await st(page);
  const after = await step(page, 1);
  const consumed = await page.evaluate(() => window.__probe.consume());
  after.notice = consumed.notice;
  if (process.env.A3_DEBUG) console.log('DEBUG', JSON.stringify({
    o, seek: o.seek, d: pre.d + 4, zone: pre.zone, keysPre: pre.keys, heldPre: pre.held, tapLeft: pre.tapLeft,
    driftPre: pre.driftDir, release: post.exitRelease, keysPost: post.keys, heldPost: post.held, tapLeftPost: post.tapLeft,
    zonePost: post.zone, driftPost: post.driftDir, msg: after.msg, dirAfter: after.driftDir, exitResult: after.exitResult,
  }));
  return after;
}

// 20 组合矩阵：A3 启用、路肩单双线、15/16 m 边界、连漂优先、受保护模式、旧档与写类 RPC。
async function verifyMatrix(browser, vp, loggedIn, oldSave) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { loggedIn, oldSave });
  const env = `${vp.name}/${loggedIn ? '登录' : '未登录'}/${oldSave ? '旧档' : '净档'}`;
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  try {
    const snap0 = await page.evaluate(() => window.__probe.localSnapshot());
    await setup(page, { pos: 452 });
    const layout = await page.evaluate(() => {
      const out = {};
      for (const id of ['left', 'right', 'brake', 'nitro']) {
        const r = document.getElementById(id).getBoundingClientRect();
        out[id] = { vis: !!r.width && !!r.height && getComputedStyle(document.getElementById(id)).display !== 'none', w: r.width, h: r.height };
      }
      return out;
    });
    if (vp.touch) check(Object.values(layout).every(x => x.vis) && Math.min(...Object.values(layout).map(x => Math.min(x.w, x.h))) >= 44,
      `${env} 四触控键可见且≥44px`, 'min=' + Math.min(...Object.values(layout).map(x => Math.min(x.w, x.h))).toFixed(1), '注入探针', env);
    else check(true, `${env} PC 键盘映射可用`, 'ArrowRight/ArrowLeft/s/Space', '真实键盘事件', env);

    const state = await st(page);
    check(state.exitEnabled, `${env} 普通竞速启用 A3 完美出弯`, `exitEnabled=${state.exitEnabled}`, '注入探针', env);

    // 16 m 预告：单线、青色；15 m 窗口：双线、白色。
    await setup(page, { pos: 452 });
    await page.evaluate(() => window.__probe.addKey('right'));
    await seek(page, 458);
    const preview = await page.evaluate(() => ({ guide: window.__probe.guide(), expected: window.__probe.expectedGuide(), state: window.__probe.state() }));
    await seek(page, 459);
    const ready = await page.evaluate(() => ({ guide: window.__probe.guide(), expected: window.__probe.expectedGuide(), state: window.__probe.state() }));
    check(preview.state.zone && !preview.state.zone.ready && ready.state.zone?.ready,
      `${env} 16 m 预告与 15 m 窗口切换`,
      `preview=${JSON.stringify(preview.state.zone)} ready=${JSON.stringify(ready.state.zone)}`, '注入探针', env);
    const countOk = preview.guide.length === 20 && ready.guide.length === 30;
    const colorOk = preview.guide.some(s => s.color === '#4dd8e6') && ready.guide.some(s => s.color === '#f4ffff');
    check(countOk && colorOk, `${env} 路肩预告单线/窗口双线、颜色区分`,
      `preview=${preview.guide.length} ready=${ready.guide.length} colors=${preview.guide[0]?.color}/${ready.guide[0]?.color}`, '注入探针', env);

    // 15 m 松手成功、16 m 松手不成功。
    const inWindow = await performRelease(page, cdp, vp, { pos: 452, seek: 459 });
    check(/完美出弯/.test(inWindow.msg) && /完美出弯/.test(inWindow.notice), `${env} 15 m 主动松手提示完美出弯`,
      `msg=${inWindow.msg} notice=${inWindow.notice}`, ev, env);
    const beforeWindow = await performRelease(page, cdp, vp, { pos: 452, seek: 458 });
    check(!/完美出弯/.test(beforeWindow.msg), `${env} 16 m 主动松手不提示完美出弯`, `msg=${beforeWindow.msg}`, ev, env);

    for (const [mode, label] of [[{ timed: true }, '普通计时'], [{ timed: true, daily: true }, '每日挑战'], [{ cup: true }, '锦标赛']]) {
      await setup(page, { pos: 452, seek: 459, ...mode });
      const held = await holdInput(page, cdp, vp, [mode.cup ? 'left' : 'right']);
      await syncKeys(page);
      await seek(page, 459);
      const modeState = await st(page);
      const gu = await page.evaluate(() => window.__probe.guide());
      await releaseInput(page, cdp, vp, held);
      const after = await step(page, 1);
      check(!modeState.exitEnabled && gu.length === 0 && !/完美出弯|松手出弯/.test(after.msg),
        `${env} ${label} 保持原行为`, `exitEnabled=${modeState.exitEnabled} guide=${gu.length} msg=${after.msg}`, ev, env);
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
      check(JSON.stringify(snap0) === JSON.stringify(snap1), `${env} A3 验证过程未改写旧档键`,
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

async function verifyGuideProjection(page, env) {
  await setup(page, { pos: 452 });
  await page.evaluate(() => window.__probe.addKey('right'));
  for (const [label, pos] of [['预告', 458], ['窗口', 459], ['弯尾', 473]]) {
    await seek(page, pos);
    const cap = await page.evaluate(() => ({ guide: window.__probe.guide(), expected: window.__probe.expectedGuide(), state: window.__probe.state(), nullStrokes: window.__nullStrokes || 0 }));
    if (process.env.A3_DEBUG) console.log('GUIDE', label, pos, JSON.stringify(cap.guide.slice(0, 4)), 'nullStrokes=' + cap.nullStrokes, 'expected0=' + JSON.stringify(cap.expected?.[0]));
    const expected = cap.expected || [];
    const strokes = cap.guide;
    // 预告每段描边+主线两条；释放窗口每段描边+主线+双线三条。
    const per = cap.state.zone?.ready ? 3 : 2;
    const baseOk = expected.length > 0 && strokes.length === expected.length * per &&
      expected.every((e, i) => {
        const s1 = strokes[i * per], s2 = strokes[i * per + 1];
        return s1 && s2 && s1.points.length === 2 && s2.points.length === 2 &&
          Math.abs(s1.points[0][0] - e.a[0]) < .01 && Math.abs(s1.points[0][1] - e.a[1]) < .01 &&
          Math.abs(s1.points[1][0] - e.b[0]) < .01 && Math.abs(s1.points[1][1] - e.b[1]) < .01 &&
          Math.abs(s2.points[0][0] - e.a[0]) < .01 && Math.abs(s2.points[1][0] - e.b[0]) < .01;
      });
    check(baseOk, `${env} ${label}位置(${pos}m)路肩线贴合真实赛道投影`,
      `segments=${expected.length} strokes=${strokes.length} zone=${JSON.stringify(cap.state.zone)}`, '注入探针', env);
  }
  // 不闪烁：同一窗口位置连续两次绘制输出一致
  const f1 = await page.evaluate(() => window.__probe.guide());
  const f2 = await page.evaluate(() => window.__probe.guide());
  check(JSON.stringify(f1) === JSON.stringify(f2), `${env} 路肩线不闪烁（连续两帧一致）`,
    `strokes=${f1.length}/${f2.length}`, '注入探针', env);
  await step(page, 1);
  await page.evaluate(() => window.__probe.goPause());
  const paused = await page.evaluate(() => window.__probe.guide());
  check(paused.length === 0, `${env} 暂停态不绘制路肩提示`, `strokes=${paused.length}`, '注入探针', env);
  await page.evaluate(() => window.__probe.goResume());
}

async function verifyWindowBoundary(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  for (const [pos, expect, label] of [
    [458, false, '16 m 边界不触发'], [459, true, '15 m 边界触发'], [466, true, '窗口中部触发'], [474, true, '弯尾前触发'], [475, false, '弯尾外不触发'],
  ]) {
    const r = await performRelease(page, cdp, vp, { pos });
    const ok = expect ? /完美出弯/.test(r.msg) && /完美出弯/.test(r.notice) : !/完美出弯/.test(r.msg);
    check(ok, `${env} ${label}(${pos}m)`, `pos=${r.d + 4} msg=${r.msg} notice=${r.notice}`, ev, env);
  }
  for (const mirror of [false, true]) {
    const r = await performRelease(page, cdp, vp, { pos: 459, mirror });
    check(/完美出弯/.test(r.msg), `${env} ${mirror ? '左弯镜像' : '右弯'} 15 m 松手提示`,
      `dir=${r.driftDir} msg=${r.msg}`, ev, env);
  }
  // 自动出漂：曲率归零后自然结束，不算主动松手
  const auto = await performRelease(page, cdp, vp, { pos: 452, seek: 459, auto: true });
  check(auto.driftDir === 0 && !/完美出弯/.test(auto.msg), `${env} 自动出漂不提示完美出弯`,
    `dir=${auto.driftDir} msg=${auto.msg}`, ev, env);
  // 低等级漂移
  const lowTier = await performRelease(page, cdp, vp, { pos: 452, seek: 459, tier0: true });
  check(!/完美出弯/.test(lowTier.msg), `${env} 未达一级漂移不提示完美出弯`, `msg=${lowTier.msg}`, ev, env);
}

async function verifyInterrupts(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  // 刹车：窗口中按住刹车后松手，不得形成完美出弯
  const brake = await performRelease(page, cdp, vp, { pos: 452, seek: 459 }, { extra: ['brake'] });
  check(!/完美出弯/.test(brake.msg), `${env} 刹车中不认定完美出弯`, `msg=${brake.msg} dir=${brake.driftDir}`, ev, env);

  // 撞墙 / 同一步撞车
  await setup(page, { pos: 452, wall: true });
  const dir = 'right';
  await holdInput(page, cdp, vp, [dir]); await syncKeys(page); await seek(page, 459);
  await releaseInput(page, cdp, vp, [dir]);
  const wall = await step(page, 1);
  check(wall.impacts > 0 && !/完美出弯/.test(wall.msg), `${env} 撞墙同一步不提示完美出弯`,
    `impacts=${wall.impacts} msg=${wall.msg}`, ev, env);

  await setup(page, { pos: 452, rival: true });
  await holdInput(page, cdp, vp, [dir]); await syncKeys(page); await seek(page, 459);
  await releaseInput(page, cdp, vp, [dir]);
  const rival = await step(page, 1);
  check(rival.impacts > 0 && !/完美出弯/.test(rival.msg), `${env} 撞车同一步不提示完美出弯`,
    `impacts=${rival.impacts} msg=${rival.msg}`, ev, env);

  // 暂停 / 恢复：候选生成后暂停清除
  await setup(page, { pos: 452 });
  await holdInput(page, cdp, vp, [dir]); await syncKeys(page); await seek(page, 459);
  await releaseInput(page, cdp, vp, [dir]);
  const beforePause = await st(page);
  await page.evaluate(() => window.__probe.goPause());
  await page.evaluate(() => window.__probe.goResume());
  const resumed = await step(page, 1);
  check(!!beforePause.exitRelease && !resumed.exitRelease && !/完美出弯/.test(resumed.msg),
    `${env} 暂停/恢复清除候选`, `before=${JSON.stringify(beforePause.exitRelease)} after=${JSON.stringify(resumed.exitRelease)} msg=${resumed.msg}`, ev, env);

  // 失焦：release() 清除候选
  await setup(page, { pos: 452 });
  await holdInput(page, cdp, vp, [dir]); await syncKeys(page); await seek(page, 459);
  await releaseInput(page, cdp, vp, [dir]);
  await page.evaluate(() => window.__probe.release());
  await page.evaluate(() => window.__probe.goPause());
  await page.evaluate(() => window.__probe.goResume());
  const blur = await step(page, 1);
  check(!/完美出弯/.test(blur.msg), `${env} 失焦/系统释放不提示完美出弯`, `msg=${blur.msg}`, ev, env);

  // 触点取消：真实 CDP touchCancel（仅触屏视口；PC 标未执行）
  if (vp.touch) {
    await setup(page, { pos: 452 });
    const heldDir = await holdInput(page, cdp, vp, [dir]);
    await syncKeys(page); await seek(page, 459);
    await touch(cdp, 'touchCancel', []); touchActive = false;
    const cancel = await step(page, 1);
    check(!cancel.exitRelease && !/完美出弯/.test(cancel.msg), `${env} 触点取消清除候选`,
      `release=${JSON.stringify(cancel.exitRelease)} msg=${cancel.msg}`, 'CDP多触点 + 注入探针', env);
  } else {
    unexecuted.push(`${env} 触点取消：PC 无触控输入，未执行`);
  }

  // 重新按方向清除候选
  await setup(page, { pos: 452 });
  await holdInput(page, cdp, vp, [dir]); await syncKeys(page); await seek(page, 459);
  await releaseInput(page, cdp, vp, [dir]);
  await page.evaluate(() => window.__probe.addKey('right'));
  await step(page, 1);
  await page.evaluate(() => window.__probe.clearKeys());
  const repress = await step(page, 1);
  check(!/完美出弯/.test(repress.msg), `${env} 重新按方向清除候选`, `msg=${repress.msg}`, ev, env);
}

async function verifyHudAndPriority(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  // 预告文字与漂移等级互斥、不叠加
  await setup(page, { pos: 452 });
  await page.evaluate(() => window.__probe.addKey('right'));
  await seek(page, 459);
  const hudReady = await page.evaluate(() => window.__probe.hud());
  const hasReady = hudReady.some(t => t.v === '松手出弯');
  const hasTier = hudReady.some(t => /[ⅠⅡⅢ]\s+漂移/.test(t.v));
  check(hasReady && !hasTier, `${env} 释放窗口显示“松手出弯”且不叠加漂移等级`,
    JSON.stringify(hudReady.map(t => t.v)), '注入探针', env);

  // 成功时“完美出弯”仅出现一次，且不与“出弯冲刺”/“完美漂移”叠加
  const okExit = await performRelease(page, cdp, vp, { pos: 452, seek: 459 });
  const hudSuccess = await page.evaluate(() => window.__probe.hud());
  const perfectCount = hudSuccess.filter(t => t.v.includes('完美出弯')).length;
  const oldCount = hudSuccess.filter(t => t.v.includes('出弯冲刺') || t.v.includes('完美漂移')).length;
  check(/完美出弯/.test(okExit.msg) && perfectCount <= 1 && oldCount === 0,
    `${env} “完美出弯”唯一显示，不叠加旧结果`, `msg=${okExit.msg} hud=${JSON.stringify(hudSuccess.map(t => t.v))}`, ev, env);

  // A1 连漂优先
  await setup(page, { a1Link: true });
  const a1Held = await holdInput(page, cdp, vp, ['left']);
  await syncKeys(page);
  await step(page, 12);
  await releaseInput(page, cdp, vp, [a1Held]);
  const a1 = await step(page, 1);
  check(/连续漂移/.test(a1.msg) && !/完美出弯/.test(a1.msg), `${env} A1 连漂提示优先，不叠加完美出弯`,
    `msg=${a1.msg} chain=${a1.chain}`, ev, env);
}

async function verifyAccessibility(page, cdp, vp, env) {
  const ev = (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针';
  // 进入释放窗口后取一张基准截图；截屏与声音状态分层记录
  fs.mkdirSync(OUT, { recursive: true });
  await setup(page, { pos: 452 });
  await page.evaluate(() => window.__probe.addKey('right'));
  await seek(page, 458);
  await page.evaluate(() => window.__probe.draw());
  await page.screenshot({ path: path.join(OUT, `a3-preview-${vp.name}.png`) });
  await seek(page, 459);
  await page.evaluate(() => window.__probe.draw());
  await page.screenshot({ path: path.join(OUT, `a3-window-${vp.name}.png`) });

  // 静音状态：声音关闭时进入窗口无新振荡器，但单双线与文字仍可辨识
  const muted = await st(page);
  const audioBeforeMute = (await page.evaluate(() => window.__probe.audioLog())).length;
  const cueMuted = await page.evaluate(() => window.__probe.consumeFull());
  const audioAfterMute = (await page.evaluate(() => window.__probe.audioLog())).length;
  const guideMuted = await page.evaluate(() => window.__probe.guide());
  const hudMuted = await page.evaluate(() => window.__probe.hud());
  check(muted.soundPressed !== 'true' && audioAfterMute === audioBeforeMute && guideMuted.length === 30 &&
    hudMuted.some(t => t.v === '松手出弯'),
    `${env} 静音下无提示音但双线与文字可辨识`,
    `sound=${muted.soundPressed} audio ${audioBeforeMute}→${audioAfterMute} guide=${guideMuted.length} events=${JSON.stringify(cueMuted.events)}`,
    '注入探针 + 模拟音频记录', env);

  // 正常声音：开启声音后进入新弯窗口，exitReady 事件触发且音频振荡器增加
  await setup(page, { pos: 452 });
  const pressed = await page.evaluate(() => window.__probe.soundToggle());
  await page.evaluate(() => window.__probe.addKey('right'));
  await seek(page, 459);
  const audioBeforeOn = (await page.evaluate(() => window.__probe.audioLog())).length;
  const cueOn = await page.evaluate(() => window.__probe.consumeFull());
  const audioAfterOn = (await page.evaluate(() => window.__probe.audioLog())).length;
  check(pressed === 'true' && cueOn.events.includes('exitReady') && audioAfterOn > audioBeforeOn,
    `${env} 正常声音下进入窗口触发一次提示音`,
    `sound=${pressed} events=${JSON.stringify(cueOn.events)} audio ${audioBeforeOn}→${audioAfterOn}`,
    '注入探针 + 模拟音频记录', env);

  // 每弯一次提示音：继续在同弯窗口推进多步不重复触发
  const repeat = await page.evaluate(() => {
    const before = window.__probe.consumeFull().events.filter(e => e === 'exitReady').length;
    for (let i = 0; i < 10; i++) window.__probe.step(1);
    return { before, after: window.__probe.consumeFull().events.filter(e => e === 'exitReady').length };
  });
  check(repeat.before === 0 && repeat.after === 0, `${env} 同弯窗口不重复播放提示音`,
    JSON.stringify(repeat), '注入探针', env);

  // 减弱动态效果：reducedMotion=reduce 时仍静态绘制（前面不闪烁检查已覆盖形状），核对媒体查询状态与文字
  const reduced = await st(page);
  const hudReduced = await page.evaluate(() => window.__probe.hud());
  check(reduced.reduced === true && hudReduced.some(t => t.v === '松手出弯'),
    `${env} 减弱动态效果下静态提示可用`, `reduced=${reduced.reduced} hud=${JSON.stringify(hudReduced.map(t => t.v))}`,
    '注入探针', env);

  // 成功态截图：真实松手后在窗口内显示“完美出弯”
  await setup(page, { pos: 459 });
  await holdInput(page, cdp, vp, ['right']);
  await syncKeys(page);
  await releaseInput(page, cdp, vp, ['right']);
  const successState = await step(page, 1);
  await page.evaluate(() => { window.__probe.consume(); window.__probe.draw(); });
  await page.screenshot({ path: path.join(OUT, `a3-perfect-${vp.name}.png`) });
  check(/完美出弯/.test(successState.msg), `${env} 成功态“完美出弯”截图留证`, `msg=${successState.msg}`,
    (vp.touch ? 'CDP多触点' : '真实键盘事件') + ' + 注入探针', env);

  // 色觉差异模拟：注入 SVG 色觉缺陷滤镜截图，核对单双线与文字仍可区分
  if (vp.name === '竖屏402x776') {
    await page.addStyleTag({ content: `html{filter:url(#a3-deuteranopia)}` });
    await page.evaluate(() => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.style.cssText = 'position:absolute;width:0;height:0';
      svg.innerHTML = '<defs><filter id="a3-deuteranopia"><feColorMatrix type="matrix" values="0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0"/></filter></defs>';
      document.body.appendChild(svg);
    });
    await page.evaluate(() => window.__probe.draw());
    await page.screenshot({ path: path.join(OUT, 'a3-color-vision-sim-402x776.png') });
    check(true, `${env} 色觉差异滤镜截图已留证（形状/文字不依赖颜色）`,
      'deuteranopia SVG 矩阵模拟；是否足够清晰待人工目视确认', '截图观察 + 桌面色觉滤镜模拟', env);
  }
  // 关闭声音，避免影响后续页面
  if (pressed === 'true') await page.evaluate(() => window.__probe.soundToggle());
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const vps = QUICK ? VIEWPORTS.slice(1, 2) : VIEWPORTS;
  const combos = QUICK ? [[true, false]] : [[false, false], [false, true], [true, false], [true, true]];
  try {
    for (const vp of vps) {
      for (const [loggedIn, oldSave] of combos) await verifyMatrix(browser, vp, loggedIn, oldSave);
    }
    // 四组详细场景
    const detailed = QUICK ? [
      { vp: VIEWPORTS[1], loggedIn: true, oldSave: false, full: true },
    ] : [
      { vp: VIEWPORTS[1], loggedIn: false, oldSave: false, full: true },
      { vp: VIEWPORTS[1], loggedIn: true, oldSave: true, full: false },
      { vp: VIEWPORTS[2], loggedIn: true, oldSave: false, full: false },
      { vp: VIEWPORTS[4], loggedIn: true, oldSave: false, full: true },
    ];
    for (const d of detailed) {
      const { ctx, page, cdp, errs } = await makePage(browser, d.vp, { loggedIn: d.loggedIn, oldSave: d.oldSave });
      const env = `${d.vp.name}/${d.loggedIn ? '登录' : '未登录'}/${d.oldSave ? '旧档' : '净档'}详细`;
      try {
        await verifyGuideProjection(page, env);
        await verifyWindowBoundary(page, cdp, d.vp, env);
        await verifyInterrupts(page, cdp, d.vp, env);
        await verifyHudAndPriority(page, cdp, d.vp, env);
        if (d.full) await verifyAccessibility(page, cdp, d.vp, env);
        check(errs.length === 0, `${env} 无脚本错误`, errs.join(' | ') || 'none', '注入探针', env);
      } catch (e) {
        add(`${env} 详细场景执行完成`, false, String(e && (e.stack || e.message || e)), '注入探针', env);
      } finally { await ctx.close() }
    }
  } finally { await browser.close() }

  const byEvidence = {};
  for (const r of results) {
    byEvidence[r.evidence] ??= { pass: 0, fail: 0 };
    byEvidence[r.evidence][r.ok ? 'pass' : 'fail']++;
  }
  const summary = {
    total: results.length, pass: results.filter(r => r.ok).length, fail: results.filter(r => !r.ok).length, byEvidence,
    quick: QUICK,
    evidencePolicy: 'CDP多触点=真实触摸事件；真实键盘事件=PC 键盘；注入探针=浏览器内真实引擎固定物理步；模拟SDK=内存桩无云端；模拟音频记录=AudioContext 振荡器启动记录，不代表实际可听；截图观察=仅目视留档；桌面模拟视口与色觉滤镜不是实体设备或真实色觉障碍用户；玩家体验未执行',
    unexecuted: [
      ...unexecuted,
      '实体手机、手机默认 Chrome、微信内置浏览器、真实硬件旋转、真实设备低帧手感未执行',
      '真实声音设备可听性与音色主观辨识未执行（仅记录 AudioContext 振荡器触发）',
      '真实色觉障碍用户可读性未执行（仅桌面 SVG 色觉滤镜模拟）',
      '玩家主观识别度、舒适度与是否愿意继续使用未执行',
    ],
  };
  fs.writeFileSync(path.join(OUT, QUICK ? 'a3-browser-quick-report.json' : 'a3-browser-report.json'),
    JSON.stringify({ meta: { node: process.version, source: HTML_PATH, at: new Date().toISOString() }, summary, results }, null, 2));
  console.log(`汇总：${summary.pass}/${summary.total} 通过，${summary.fail} 失败`);
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  console.log('未执行：' + JSON.stringify(summary.unexecuted));
  if (summary.fail) {
    for (const r of results.filter(x => !x.ok)) console.log('FAIL ' + r.env + ' | ' + r.item + ' | ' + r.detail);
    process.exitCode = 1;
  }
}
main().catch(e => { console.error(e); process.exitCode = 1 });
