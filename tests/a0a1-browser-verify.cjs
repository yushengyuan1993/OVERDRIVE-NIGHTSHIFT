// A0/A1 浏览器验证（复核版）：5 视口 × 登录/未登录 × 干净/旧档 全 20 组合。
// 隔离上下文 + 本地页面 + 模拟 SDK；CDP 真正多触点驱动驾驶输入；不访问线上、不领取凭证、不提交成绩。
// 证据类型在每条结果中标注：CDP多触点 / 注入探针 / 截图观察 / Node单元测试；玩家体验一律标未执行。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a0a1-browser';
const SYNTH = { token: 'SYNTH-VERIFY', no: 10099, user: 'verify_driver' };

// 与 supplement 相同的真实旧档格式（recordKey/trialKey/validTrial/cupKey 按 overdrive.html 构造）。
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
      drift: 1800, peak: 470, passes: 40, perfect: 60, clean: 5, wet: 3, sweep: 1, expert: 2, owned: ['no77']
    }),
    'nightshift-cup-v1-3': JSON.stringify({
      size: 3, start: 0, level: 1,
      rounds: [{ order: [0, 1, 2, 3, 4, 5], time: 125000, car: 0, paint: 0, flame: 0 }]
    }),
    'nightshift-maps-v1': JSON.stringify({ stars: ['R1-0000001'], recent: ['R1-0000001'] }),
    'nightshift-daily-player': 'LEGACY-TOURIST-0001',
    'nightshift-daily-queue-v1': '[]',
  };
}

const PROBE = `
window.__probe={
  state(){return {phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d,x:hero?.x,v:hero?.v,dx:hero?.dx,
    driftDir:drift?.dir??0,driftTime:drift?.time??0,driftBend:drift?.bend??null,
    held:[...held.entries()],keys:[...keys],tapDir,tapLeft,energy:drive?.energy??0,charge,
    boost:hero?.boost??0,impacts:drive?.impacts??0,events:events.slice(),elapsed,trial,cup:!!cup,daily:!!dailyRun,
    rotation,immersive,reverse,paved:document.getElementById('app').className,
    lapTimes:lapTimes?.slice()??[],traceLen:trace?.length??0,
    bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir}))};},
  saveState(){return {playerKey:window.__dailyProbe?.playerKey()??null,pb,lapRecord,
    recordKey:recordKey(),trialKey:trialKey(trialRuleFor(dailyRun)),previewKey:trialKey(2),activeKey:trialKey(activeTrialRule),
    trialBest:trialBest?{time:trialBest.time,samples:trialBest.samples.length,valid:validTrial(trialBest)}:null,
    career:{...career,owned:career.owned.slice()},achievements:milestones().map(m=>({name:m[0],value:m[2],target:m[3],ok:m[2]>=m[3]})),
    seasons:[...seasons.entries()].map(([size,s])=>({size,rounds:s.rounds.length,complete:completeCup(s)})),boardSize,
    stars:stars.slice(),recent:recent.slice()};},
  setup(o){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
    keys.clear();held.clear();downCodes.clear();resetRace(!!o.timed);phase='race';cars.length=o.rival?2:1;
    hero.d=(o.pos??466)-4;hero.v=o.slow?10:78;hero.x=o.wall?8.5:0;
    if(o.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
    drift.dir=o.mirror?-1:1;drift.time=o.tier0?.2:.6;drift.bend=o.bend??165;drift.distance=48;
    drive.energy=.1;charge=.2;if(o.cool)hero.cool=.4;if(o.brake)keys.add('brake');
    if(o.rival){cars[1].d=hero.d;cars[1].x=hero.x;cars[1].v=78}
    if(o.bends)bends=o.bends;if(o.input)keys.add(o.input);events.length=0;controls();},
  step(n){let out=[];for(let i=0;i<(n||1);i++){events.length=0;simulate(1/120);if(events.includes('say'))out.push(msg)}return out},
  // 可配置路径：switches=[[from,to,dir],...]，用于直道交替、三弯、跨圈等场景。
  runPath(o){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
    keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;
    if(o.flat){track.forEach(p=>p.k=0);bends=[]}
    if(o.bends)bends=o.bends;
    let last=0,boosts=0,links=0;
    while(hero.d<(o.end??735)&&elapsed<(o.maxTime??25)){
      const s=hero.d+4;let dir=0;for(const [a,b,d] of o.switches)if(s>=a&&s<b)dir=d;
      if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
      events.length=0;simulate(1/120);boosts+=events.filter(e=>e==='boost').length;
      if(events.includes('say')&&msg.startsWith('连续漂移'))links++;
    }
    return {best:drive.best,boosts,links,impacts:drive.impacts,d:hero.d,link:!!drive.link,energy:drive.energy};},
  drivePath(switchAt){return this.runPath({switches:[[172,switchAt,1],[switchAt,700,-1]],end:735,maxTime:20})},
  // 同弯重复拨动：保留 drive 状态，仅重新摆位到同一弯，不用 resetRace 重置场景。
  rearm(){hero.d=462;hero.v=78;hero.x=0;hero.dx=0;hero.cool=0;drift.dir=1;drift.bend=165;
    drift.time=.6;drift.distance=40;keys.clear();keys.add('left');events.length=0;simulate(1/120);
    return {best:drive.best,chain:drive.chain,energy:drive.energy,delay:drive.energy,
      boosts:events.filter(e=>e==='boost').length,link:!!drive.link}},
  overlap(){keys.add('left');keys.add('right');simulate(1/120);return {link:!!drive.link,keys:[...keys]}},
  link(o){drive.link={lap:0,from:bends[0],to:bends[1],switched:true,entered:false,...o}},
  pose(d,v,x){hero.d=d;hero.v=v;hero.x=x||0},
  goHome(){home()},goPause(){pause()},goResume(){resume()},goRestart(){start(trial,dailyRun)},
  flip(){reverse=!reverse;layoutChanged()},immerse(on){if(typeof toggleImmersion==='function')toggleImmersion()},
  clearInput(){release()},draw(){render();telemetry()},
  flatten(){track.forEach(p=>p.k=0);bends=[];},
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

const VIEWPORTS = [
  { name: '竖屏360x540', w: 360, h: 540, touch: true },
  { name: '竖屏402x776', w: 402, h: 776, touch: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true },
  { name: '横屏744x340', w: 744, h: 340, touch: true },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false },
];

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, detail: detail || '', evidence: evidence || '注入探针' });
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
  if (!html.includes('__probeReady')) throw new Error('注入锚点未命中');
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
const st = page => page.evaluate(() => window.__probe.state());
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);

// 设备矩阵：全部 20 组合（视口 × 登录态 × 存档态），逐组合记录实际执行结果。
async function verifyMatrix(browser, vp, opts) {
  const { ctx, page, cdp, errs } = await makePage(browser, vp, opts);
  const tag = `${vp.name}/${opts.loggedIn ? '登录' : '未登录'}/${opts.oldSave ? '旧档' : '净档'}`;
  try {
    const layout = await page.evaluate(() => {
      const ids = ['dailyButton', 'accountButton', 'careerButton', 'difficulty', 'garageButton', 'moreTools'];
      const out = {};
      for (const id of ids) {
        const el = document.getElementById(id), r = el.getBoundingClientRect();
        out[id] = { vis: !!r.width && !!r.height && getComputedStyle(el).display !== 'none', w: r.width, h: r.height };
      }
      return out;
    });
    const allVis = Object.values(layout).every(x => x.vis);
    const minTouch = Math.min(...Object.values(layout).map(x => Math.min(x.w, x.h)));
    add(`矩阵 ${tag} 六个一级入口可见`, allVis, JSON.stringify(Object.keys(layout).filter(k => !layout[k].vis)), '注入探针');
    if (vp.touch) add(`矩阵 ${tag} 触控区≥44px`, minTouch >= 44, 'min=' + minTouch.toFixed(1), '注入探针');

    const startBtn = await centerOf(page, '#start');
    await touch(cdp, 'touchStart', [{ ...startBtn, id: 1 }]);
    await touch(cdp, 'touchEnd', []);
    await page.waitForFunction(() => ['count', 'race'].includes(window.__probe.state().phase), { timeout: 5000 }).catch(() => {});
    const racing = await st(page);
    add(`矩阵 ${tag} 开赛进入倒计时`, racing.phase === 'count' || racing.phase === 'race', 'phase=' + racing.phase,
      vp.touch ? 'CDP多触点' : '注入探针');
    await page.evaluate(() => window.__probe.goPause());
    const paused = await st(page);
    await page.evaluate(() => window.__probe.goResume());
    const resumed = await st(page);
    add(`矩阵 ${tag} 暂停/恢复`, paused.phase === 'paused' && resumed.phase !== 'paused',
      `pause=${paused.phase} resume=${resumed.phase}`, '注入探针');
    await page.evaluate(() => window.__probe.goHome());
    const home = await st(page);
    add(`矩阵 ${tag} 回首页清状态`, home.phase === 'home' && !home.link && !home.pending,
      `phase=${home.phase} link=${home.link} pending=${home.pending}`, '注入探针');

    if (vp.touch) {
      await setup(page, { pos: 466 });
      await page.evaluate(() => window.__probe.immerse(true));
      const rot0 = await st(page);
      await page.evaluate(() => window.__probe.flip());
      const rot1 = await st(page);
      const portrait = vp.h > vp.w;
      const rotOk = portrait ? (rot0.rotation !== rot1.rotation && rot1.reverse !== rot0.reverse)
        : (rot1.reverse !== rot0.reverse);
      add(`矩阵 ${tag} 旋转翻转状态`, rotOk, `rot ${rot0.rotation}→${rot1.rotation} reverse ${rot0.reverse}→${rot1.reverse}`, '注入探针');
      add(`矩阵 ${tag} 旋转后无残留方向`, rot1.held.length === 0 && rot1.tapDir === 0,
        `held=${JSON.stringify(rot1.held)} tapDir=${rot1.tapDir}`, '注入探针');
    }

    if (opts.oldSave) {
      const s = await page.evaluate(() => window.__probe.saveState());
      add(`矩阵 ${tag} 首页 v2 新纪录/影子被读取`, s.pb === 55000 && s.previewKey === 'nightshift-trial-v2-port' &&
        s.trialBest?.valid === true && s.trialBest.samples === 677 && s.trialBest.time === 180,
        `pb=${s.pb} preview=${s.previewKey} trialBest=${JSON.stringify(s.trialBest)}`, '注入探针');
      await page.evaluate(() => window.__probe.goHome());
      await page.click('#moreTools');
      await page.click('#legacyTrial');
      const legacy = await page.evaluate(() => window.__probe.saveState());
      add(`矩阵 ${tag} 经典入口读取 v1 旧影子`, legacy.activeKey === 'nightshift-trial-v1-port' &&
        legacy.trialBest?.valid === true && legacy.trialBest.samples === 677 && legacy.trialBest.time === 120,
        `key=${legacy.activeKey} trialBest=${JSON.stringify(legacy.trialBest)}`, '真实按钮');
      await page.evaluate(() => window.__probe.goHome());
      add(`矩阵 ${tag} 七项旧成就被读取`, s.achievements.length === 7 && s.achievements.every(a => a.ok),
        s.achievements.map(a => a.ok).join(','), '注入探针');
      add(`矩阵 ${tag} 未完成杯赛/游客身份保持`, s.boardSize === 3 && s.seasons.some(x => x.size === 3 && !x.complete) && s.playerKey === 'LEGACY-TOURIST-0001',
        `board=${s.boardSize} player=${s.playerKey}`, '注入探针');
    }
    if (opts.loggedIn) {
      await page.waitForFunction(() => window.__rpcCalls.some(c => c.name === 'resolve_session'), { timeout: 6000 }).catch(() => {});
      const calls = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'resolve_session'));
      add(`矩阵 ${tag} 会话解析走模拟 SDK`, calls.length >= 1 && calls[0]?.p?.p_token === SYNTH.token,
        JSON.stringify(calls), '注入探针');
    }
    add(`矩阵 ${tag} 无脚本错误`, errs.length === 0, errs.join(' | ') || 'none', '注入探针');
  } catch (e) {
    add(`矩阵 ${tag} 执行完成`, false, String(e && (e.stack || e.message || e)), '注入探针');
  } finally { await ctx.close() }
}

// T01–T03：真实触摸事件链 + 固定输入路径的精确连击数。
async function verifyDscenarios(page, cdp) {
  await setup(page, { pos: 466 });
  const L = await centerOf(page, '#left');
  await touch(cdp, 'touchStart', [{ ...L, id: 1 }]);
  const touched = await st(page);
  await step(page, 360);
  await touch(cdp, 'touchEnd', []);
  const afterTouch = await st(page);
  add('T01 真实触摸驱动连漂事件链', touched.held.some(([, a]) => a === 'left') && afterTouch.best >= 2,
    `held=${JSON.stringify(touched.held)} best=${afterTouch.best}`, 'CDP多触点');
  for (const [label, pos, expected, boosts] of [
    ['T01 466m 直接换向 best=2', 466, 2, 2],
    ['T02 430m 过早反打 best=1', 430, 1, 1],
    ['T03 490m 自然出漂后换向 best=2', 490, 2, 2],
  ]) {
    const r = await page.evaluate(x => window.__probe.drivePath(x), pos);
    add(label, r.best === expected && r.boosts === boosts && r.impacts === 0,
      `best=${r.best} boosts=${r.boosts} impacts=${r.impacts} d=${r.d.toFixed(0)}`, '注入探针');
  }
}

// T04–T06、T09、T10：模式隔离、直道交替、跨圈、边界、同弯防刷、三弯衔接。
async function verifyLogic(page) {
  for (const [mode, label] of [[{ timed: true }, '普通计时'], [{ timed: true, daily: true }, '每日'], [{ cup: true }, '锦标赛']]) {
    await setup(page, { pos: 466, input: 'left', ...mode });
    await step(page, 120);
    const s = await st(page);
    add(`T04/T09 ${label} 不启用连漂候选`, !s.link, `link=${s.link} best=${s.best}`, '注入探针');
  }
  for (const [o, label] of [[{ brake: true }, '刹车'], [{ cool: true }, '冷却'], [{ slow: true }, '掉速'], [{ tier0: true }, '未达一级']]) {
    await setup(page, { pos: 466, input: 'left', ...o });
    await step(page, 2);
    const s = await st(page);
    add(`T05 ${label} 不错误衔接`, !s.link, `link=${s.link}`, '注入探针');
  }
  // T04：直道快速左右交替不得产生 A1 特权（runPath 内把赛道曲率与弯道清空，确保真正在直道）。
  const alt = await page.evaluate(() => window.__probe.runPath({
    switches: [[40, 200, 1], [200, 360, -1], [360, 520, 1], [520, 700, -1]], flat: true, end: 700, maxTime: 20,
  }));
  add('T04 直道快速左右交替无 A1 特权', alt.boosts === 0 && !alt.link,
    `boosts=${alt.boosts} link=${alt.link} best=${alt.best}`, '注入探针');
  // T04：跨圈候选被清除（不附加反打输入，避免同一步新建候选）。
  await setup(page, { pos: 466 });
  await page.evaluate(() => window.__probe.link({ lap: 1 }));
  await step(page, 1);
  const cross = await st(page);
  add('T04 跨圈候选被清除', !cross.link, `link=${cross.link} best=${cross.best}`, '注入探针');
  // T06：同弯重复拨动，保留 drive 状态，仅重新摆位到同一弯（不 resetRace）。
  await setup(page, { pos: 462, input: 'left' });
  const first = await page.evaluate(() => window.__probe.rearm());
  const second = await page.evaluate(() => window.__probe.rearm());
  add('T06 同弯重复拨动不重复结算', first.boosts === 1 && second.boosts === 0 && second.best === first.best && second.energy === first.energy,
    `first=${JSON.stringify(first)} second=${JSON.stringify(second)}`, '注入探针');
  // T06：三弯顺次换向（浏览器真实引擎，每弯各一次）。
  const triple = await page.evaluate(() => window.__probe.runPath({
    switches: [[172, 466, 1], [466, 686, -1], [686, 1070, 1]], end: 1100, maxTime: 25,
  }));
  add('T06 三弯顺次换向各结算一次', triple.best === 3 && triple.boosts === 3 && triple.links === 2 && triple.impacts === 0,
    JSON.stringify(triple), '注入探针');
  // T10：18/19m 边界与镜像。
  for (const [pos, exp, label] of [[456, true, '提前18m允许'], [455, false, '提前19m拒绝']]) {
    await setup(page, { pos, input: 'left' });
    await step(page, 1);
    add(`T10 ${label}`, (await st(page)).link === exp, `pos=${pos}`, '注入探针');
  }
  await setup(page, { pos: 456, mirror: true, input: 'right' });
  await step(page, 1);
  add('T10 镜像提前18m允许', (await st(page)).link, 'mirror', '注入探针');
  await setup(page, { pos: 455, mirror: true, input: 'right' });
  await step(page, 1);
  add('T10 镜像提前19m拒绝', !(await st(page)).link, 'mirror', '注入探针');
  // T10：60/61m 间隔、24/25m 入弯截止、30/60/120Hz 由 drift-link.cjs Node 单元测试实际执行。
  // 这里检查该测试的真实输出，而不是无条件记 true。
  let nodeOut = '';
  try {
    nodeOut = execFileSync(process.execPath, [path.join(__dirname, 'drift-link.cjs')], { encoding: 'utf8' });
  } catch (e) {
    nodeOut = String(e && e.stdout || '') + String(e && e.stderr || '');
  }
  add('T10 60/61m 与 24/25m 边界（Node 单元测试实际执行）',
    /通过：间隔 60 米/.test(nodeOut) && /通过：入弯截止位置和中断/.test(nodeOut) && !/AssertionError/.test(nodeOut),
    'drift-link.cjs 输出含间隔 60/61m 与入弯截止断言', 'Node单元测试');
  add('T10 30/60/120Hz 固定步一致（Node 单元测试实际执行）',
    /通过：30\/60\/120 Hz 渲染分组的物理步一致/.test(nodeOut) && !/AssertionError/.test(nodeOut),
    'drift-link.cjs 输出含 30/60/120Hz 断言', 'Node单元测试');
}

// T07：CDP 双指同时换向+氮气、跨中线、键盘重叠。
async function verifyMultitouch(page, cdp) {
  const L = await centerOf(page, '#left'), N = await centerOf(page, '#nitro'), R = await centerOf(page, '#right');
  await setup(page, { pos: 466 });
  await touch(cdp, 'touchStart', [{ ...L, id: 1 }, { ...N, id: 2 }]);
  const dual = await st(page);
  await step(page, 240);
  const after = await st(page);
  add('T07 双指同时换向+氮气', dual.held.some(([, a]) => a === 'left') && dual.held.some(([, a]) => a === 'nitro') && after.boost > 0,
    `held=${JSON.stringify(dual.held)} boost=${after.boost}`, 'CDP多触点');
  await touch(cdp, 'touchEnd', []);
  await setup(page, { pos: 466 });
  await touch(cdp, 'touchStart', [{ ...L, id: 1 }]);
  await touch(cdp, 'touchMove', [{ ...R, id: 1 }]);
  const crossed = await st(page);
  add('T07 跨中线换向不粘键', crossed.held.some(([, a]) => a === 'right') && !crossed.held.some(([, a]) => a === 'left'),
    `held=${JSON.stringify(crossed.held)}`, 'CDP多触点');
  await touch(cdp, 'touchEnd', []);
  await setup(page, { pos: 466 });
  const overlap = await page.evaluate(() => window.__probe.overlap());
  add('T07 键盘左右重叠不判为反打', !overlap.link && overlap.keys.includes('left') && overlap.keys.includes('right'),
    JSON.stringify(overlap), '注入探针');
}

// T08：同一场景内比较各中断前后状态；先取得合法奖励，再验证取消不撤回。
async function verifyInterrupts(page, cdp) {
  const L = await centerOf(page, '#left');
  await setup(page, { pos: 466 });
  await step(page, 360);
  const earned = await st(page);
  add('T08 中断前已取得合法奖励', earned.best >= 1, `best=${earned.best}`, '注入探针');
  const reward = earned.best;

  // 每项中断前重新布置候选（不重置场景），比较 before/after。
  async function compare(label, action, expect) {
    await page.evaluate(() => { window.__probe.link({}); });
    const before = await st(page);
    await action();
    const after = await st(page);
    const ok = expect(before, after);
    add(`T08 ${label} 前后状态比较`, ok,
      `before{phase=${before.phase} link=${before.link} pending=${before.pending} best=${before.best} held=${before.held.length}} ` +
      `after{phase=${after.phase} link=${after.link} pending=${after.pending} best=${after.best} held=${after.held.length}}`, '注入探针');
    return after;
  }
  const cleaned = (before, after) => !after.link && !after.pending && after.held.length === 0 && after.best >= reward;
  await compare('暂停', () => page.evaluate(() => window.__probe.goPause()),
    (b, a) => cleaned(b, a) && a.phase === 'paused');
  await page.evaluate(() => window.__probe.goResume());
  // 恢复：先真实暂停，再恢复，比较恢复前后（候选在暂停时已被清理）。
  await page.evaluate(() => window.__probe.goPause());
  const pausedBeforeResume = await st(page);
  await page.evaluate(() => window.__probe.goResume());
  const resumed = await st(page);
  add('T08 恢复 前后状态比较',
    pausedBeforeResume.phase === 'paused' && resumed.phase === 'race' && !resumed.link && !resumed.pending && resumed.best >= reward,
    `before{phase=${pausedBeforeResume.phase} link=${pausedBeforeResume.link} best=${pausedBeforeResume.best}} ` +
    `after{phase=${resumed.phase} link=${resumed.link} best=${resumed.best}}`, '注入探针');
  await compare('重开', () => page.evaluate(() => window.__probe.goRestart()),
    (b, a) => !a.link && !a.pending && a.phase === 'count' && a.best === 0);
  await page.evaluate(() => window.__probe.setup({ pos: 466 }));
  await step(page, 360);
  await compare('回首页', () => page.evaluate(() => window.__probe.goHome()),
    (b, a) => !a.link && !a.pending && a.phase === 'home' && a.best === 0);
  await page.evaluate(() => window.__probe.setup({ pos: 466 }));
  await step(page, 360);
  await compare('旋转', () => page.evaluate(() => { window.__probe.immerse(true); window.__probe.flip(); }),
    (b, a) => !a.link && !a.pending && a.held.length === 0 && a.best >= reward);
  await page.evaluate(() => window.__probe.goResume());
  // 指针取消在独立的干净上下文执行，避免本页长场景中旋转/失焦后的指针捕获状态污染。
  await page.evaluate(() => window.__probe.setup({ pos: 466 }));
  await step(page, 360);
  await compare('失焦', () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    (b, a) => !a.link && !a.pending && a.held.length === 0 && a.phase === 'paused' && a.best >= reward);
  await page.evaluate(() => window.__probe.goResume());
  await page.evaluate(() => window.__probe.setup({ pos: 466 }));
  await step(page, 360);
  await compare('切后台', () => page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }), (b, a) => !a.link && !a.pending && a.held.length === 0 && a.phase === 'paused' && a.best >= reward);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    // 逻辑/触摸场景：竖屏 402x776 登录态。
    const scene = await makePage(browser, VIEWPORTS[1], { loggedIn: true });
    try {
      await verifyDscenarios(scene.page, scene.cdp);
      await verifyLogic(scene.page);
      await verifyMultitouch(scene.page, scene.cdp);
      await verifyInterrupts(scene.page, scene.cdp);
    } finally { await scene.ctx.close() }

    // UI 提示截图：独立干净页面，确保面板关闭、phase=race，仅作截图观察证据，不代替玩家体验。
    const ui = await makePage(browser, VIEWPORTS[1], { loggedIn: true });
    try {
      await setup(ui.page, { pos: 466 });
      await step(ui.page, 150);
      await ui.page.evaluate(() => {
        const panel = document.getElementById('panel');
        if (panel.open) panel.close();
        window.__probe.draw();
      });
      const uiState = await st(ui.page);
      const panelOpen = await ui.page.evaluate(() => document.getElementById('panel').open);
      const shot = path.join(OUT, 'drift-hud-402x776.png');
      await ui.page.screenshot({ path: shot });
      add('UI 提示 截图为比赛态且面板关闭', fs.existsSync(shot) && uiState.phase === 'race' && !panelOpen,
        `phase=${uiState.phase} panelOpen=${panelOpen} file=${path.basename(shot)}`, '截图观察');
      add('UI 提示 弯道预告数据同帧存在（视觉核对留档）', uiState.bends.length >= 2 && uiState.d > 0,
        `notice=${uiState.notice} bends=${JSON.stringify(uiState.bends.slice(0, 2))}`, '截图观察');
    } finally { await ui.ctx.close() }

    // T08 指针取消：独立上下文，先取得合法奖励，再真实触摸取得有效 pointerId 后取消。
    const pc = await makePage(browser, VIEWPORTS[1], { loggedIn: true });
    try {
      await setup(pc.page, { pos: 466 });
      await step(pc.page, 360);
      const earned = await st(pc.page);
      await pc.page.evaluate(() => window.__probe.link({}));
      const L = await centerOf(pc.page, '#left');
      await touch(pc.cdp, 'touchStart', [{ ...L, id: 1 }]);
      const held = await st(pc.page);
      const pid = held.held.find(([, a]) => a === 'left')?.[0];
      const beforeCancel = await st(pc.page);
      await pc.page.evaluate(id => document.getElementById('left').dispatchEvent(
        new PointerEvent('pointercancel', { pointerId: id, bubbles: true })), pid);
      const afterCancel = await st(pc.page);
      await touch(pc.cdp, 'touchEnd', []);
      add('T08 指针取消前后状态比较', earned.best >= 1 && pid !== undefined && !afterCancel.link && !afterCancel.pending &&
        afterCancel.held.length === 0 && afterCancel.best >= earned.best,
        `pid=${pid} best ${earned.best}→${beforeCancel.best}→${afterCancel.best} link ${beforeCancel.link}→${afterCancel.link}`, 'CDP多触点');
    } finally { await pc.ctx.close() }

    // 设备矩阵：5 视口 × 登录/未登录 × 干净/旧档 = 20 组合，全部实际执行。
    for (const vp of VIEWPORTS) for (const loggedIn of [true, false]) for (const oldSave of [true, false]) {
      await verifyMatrix(browser, vp, { loggedIn, oldSave });
    }
  } finally { await browser.close() }

  const pass = results.filter(r => r.ok).length, fail = results.filter(r => !r.ok);
  console.log('\n===== A0/A1 浏览器验证（复核版） =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} [${r.evidence}] ${r.item}${r.detail ? ' — ' + r.detail : ''}`);
  console.log(`\n汇总：${pass}/${results.length} 通过，${fail.length} 失败`);
  const byEvidence = {};
  for (const r of results) {
    byEvidence[r.evidence] ||= { pass: 0, fail: 0 };
    byEvidence[r.evidence][r.ok ? 'pass' : 'fail']++;
  }
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  fs.writeFileSync(path.join(OUT, 'a0a1-browser-report.json'), JSON.stringify(results, null, 2));
  process.exit(fail.length ? 2 : 0);
})().catch(e => { console.error(e); process.exit(1) });
