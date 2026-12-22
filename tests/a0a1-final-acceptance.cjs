// A1 最后浏览器验收（离线隔离，桌面模拟视口，不修改产品代码）：
// 1) 竖屏/横屏 CDP 多触点：右指持续按氮气，方向指从右跨中线滑向左；记录事件链与状态。
// 2) 受控低帧：有头桌面 Chrome（硬件加速），用定时器按固定间隔投递 rAF 回调，实测帧时间；
//    真实 CDP 触屏完成换向/氮气/暂停/恢复，留画面与交互证据。无头 SwiftShader 基线波动大，仅作环境限制留档。
// 3) 触发有效“连续漂移 ×2”，保存比赛画面，分别记录截图观察与状态断言能证明的内容。
// 4) T10 各距离边界左右镜像覆盖核对：本脚本执行 drift-link.cjs 并核对镜像断言输出。
// 证据类型逐条标注：CDP多触点 / 受控低帧实测 / 注入探针 / 截图观察 / Node单元测试。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT';
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a0a1-browser');

// 注入游戏 IIFE 末尾的探针：仅暴露只读状态、场景布置、手动步进、绘图与事件记录，不改判定逻辑。
const PROBE = `
window.__probe={
  state(){return {phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d??0,x:hero?.x??0,v:hero?.v??0,dx:hero?.dx??0,
    held:[...held.entries()],keys:[...keys],tapDir,tapLeft,
    effSteer:running('right')&&!running('left')?1:running('left')&&!running('right')?-1:tapLeft>0?tapDir:0,
    energy:drive?.energy??0,charge,
    boost:hero?.boost??0,impacts:drive?.impacts??0,elapsed,msgEnd,driftDir:drift?.dir??0,tier:driftTier(),
    rotation,immersive,reverse,turn:turnAhead(),bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir}))};},
  setup(o){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=null;dailyRun=null;keys.clear();held.clear();downCodes.clear();resetRace(false);phase='race';cars.length=1;
    hero.d=(o.pos??466)-4;hero.v=78;hero.x=0;
    drift.dir=1;drift.time=.6;drift.bend=165;drift.distance=48;drive.energy=.1;charge=.2;events.length=0;controls();},
  setCharge(v){charge=v},
  step(n){let out=[];for(let i=0;i<(n||1);i++){events.length=0;simulate(1/120);if(events.includes('say'))out.push(msg)}return out},
  logEvents(){window.__ptrLog=[];for(const t of ['pointerdown','pointermove','pointerup','pointercancel'])
    document.addEventListener(t,e=>window.__ptrLog.push({type:t,id:e.pointerId,target:e.target?.id||'',
      x:Math.round(e.clientX),y:Math.round(e.clientY),held:[...held.entries()]}));},
  ptrLog(){return window.__ptrLog?.slice()||[]},
  // 跑到“连续漂移 ×2”提示刚发出的那一帧，保持现场并绘制，供截图与状态核对。
  driveToLink(){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
    keys.clear();held.clear();resetRace(false);phase='race';cars.length=1;controls();let last=0;
    for(let i=0;i<2400;i++){
      const s=hero.d+4,dir=s<172?0:s<466?1:s<700?-1:0;
      if(dir!==last){keys.clear();if(dir){const k=dir>0?'right':'left';keys.add(k);steerTap(k)}last=dir}
      events.length=0;simulate(1/120);
      if(events.includes('say')&&msg.indexOf('连续漂移')===0){
        render();telemetry();
        return {found:true,msg,chain:drive.chain,best:drive.best,d:hero.d,elapsed,msgEnd,
          turn:turnAhead(),driftDir:drift.dir,tier:driftTier(),phase,energy:drive.energy,charge,impacts:drive.impacts};
      }
    }
    return {found:false,msg,chain:drive.chain,best:drive.best,d:hero.d,phase};},
  draw(){render();telemetry()},
};
`;

// 保留真实 rAF 循环的轻量状态探针（供受控低帧场景读取真实状态）。
const LIVE_PROBE = `
window.__live={state(){return {phase,held:[...held.entries()],keys:[...keys],boost:hero?.boost??0,
  charge,d:hero?.d??0,dx:hero?.dx??0,energy:drive?.energy??0,link:!!drive?.link,best:drive?.best??0,
  chain:drive?.chain??0,panel:document.getElementById('panel')?.open??false}}};
`;

const results = [];
function add(item, ok, detail, evidence) {
  results.push({ item, ok: !!ok, status: ok ? 'PASS' : 'FAIL', detail: detail || '', evidence: evidence || '注入探针' });
}
// 环境无法满足前提时标为“未执行”，既不算通过也不算失败。
function skip(item, reason, evidence) {
  results.push({ item, ok: null, status: '未执行', detail: reason, evidence: evidence || '环境限制' });
}

async function makePage(browser, vp, opts = {}) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch && !opts.desktop,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  if (opts.timerFrame) {
    // 桌面 Chrome：用定时器按固定间隔投递 rAF 回调。真实输入/物理/渲染照常执行，
    // 只把帧间隔稳定控制在 __target 毫秒；记录每次投递时间戳以供实测帧率。
    await ctx.addInitScript(() => {
      const native = window.requestAnimationFrame.bind(window);
      window.__ft = []; window.__target = 0;
      window.requestAnimationFrame = cb => {
        if (!window.__target) return native(cb);
        return setTimeout(() => { const ts = performance.now(); window.__ft.push(ts); cb(ts); }, window.__target);
      };
    });
  }
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  let html = fs.readFileSync(HTML_PATH, 'utf8');
  if (opts.liveLoop) {
    html = html.replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      LIVE_PROBE + '\nloadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);window.__probeReady=1;');
  } else {
    html = html.replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;');
  }
  if (!html.includes('__probeReady')) throw new Error('注入锚点未命中');
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => window.__probeReady, { timeout: 15000 });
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
  return page.evaluate(s => {
    const b = document.querySelector(s).getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, sel);
}
const st = page => page.evaluate(() => window.__probe.state());
const live = page => page.evaluate(() => window.__live.state());
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);

// ---------- 1) 竖屏/横屏：右指持续氮气 + 方向指跨中线右→左 ----------
async function verifyCrossNitro(browser, vp) {
  const tag = `${vp.name} 跨中线+氮气`;
  const { ctx, page, cdp, errs } = await makePage(browser, vp);
  try {
    await setup(page, { pos: 466 });
    await page.evaluate(() => window.__probe.logEvents());
    await page.evaluate(() => window.__probe.setCharge(0.9));
    const R = await centerOf(page, '#right'), L = await centerOf(page, '#left'), N = await centerOf(page, '#nitro');
    const mid = await page.evaluate(() => {
      const b = document.getElementById('steering').getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    // 方向指(id 1)从右开始，氮气指(id 2)在右侧持续按住。
    const eventBase = await page.evaluate(() => window.__probe.ptrLog().length);
    await touch(cdp, 'touchStart', [{ ...R, id: 1 }, { ...N, id: 2 }]);
    await page.waitForFunction(n => window.__probe.ptrLog().length >= n, eventBase + 2, { timeout: 5000 });
    const s0 = await st(page);
    await step(page, 6);
    const s1 = await st(page);
    // 方向指先滑到中线，再跨中线到左；氮气指保持不动。
    await touch(cdp, 'touchMove', [{ ...mid, id: 1 }, { ...N, id: 2 }]);
    // 等待 CDP touchMove 真正转为 pointermove 并由产品处理，避免固定延时下的投递竞态。
    await page.waitForFunction(n => window.__probe.ptrLog().length >= n, eventBase + 3, { timeout: 5000 });
    const sMid = await st(page);
    await touch(cdp, 'touchMove', [{ ...L, id: 1 }, { ...N, id: 2 }]);
    await page.waitForFunction(n => window.__probe.ptrLog().length >= n, eventBase + 4, { timeout: 5000 });
    const s2 = await st(page);
    await step(page, 12);
    const s3 = await st(page);
    // 松手：两指全部抬起。
    await touch(cdp, 'touchEnd', []);
    const s4 = await st(page);
    await step(page, 24);
    const s5 = await st(page);
    const log = await page.evaluate(() => window.__probe.ptrLog());

    add(`${tag} 双指按下分别命中右转与氮气`,
      s0.held.some(([, a]) => a === 'right') && s0.held.some(([, a]) => a === 'nitro'),
      `held=${JSON.stringify(s0.held)}`, 'CDP多触点');
    add(`${tag} 氮气持续生效`, s1.boost === true && s3.boost === true && s3.held.some(([, a]) => a === 'nitro'),
      `boost ${s1.boost}→${s3.boost} charge=${s3.charge.toFixed(3)} held=${JSON.stringify(s3.held)}`, 'CDP多触点');
    add(`${tag} 方向从右跨中线切到左`, !s2.held.some(([, a]) => a === 'right') && s2.held.some(([, a]) => a === 'left') &&
      s2.held.some(([, a]) => a === 'nitro'),
      `右=${JSON.stringify(s1.held)} 中线=${JSON.stringify(sMid.held)} 左=${JSON.stringify(s2.held)}`, 'CDP多触点');
    add(`${tag} 换向触发 A1 候选且氮气不丢`, s3.link === true && s3.held.some(([, a]) => a === 'nitro'),
      `link=${s3.link} held=${JSON.stringify(s3.held)}`, 'CDP多触点');
    add(`${tag} 松手后无粘键`, s4.held.length === 0 && s5.keys.length === 0 && s5.tapLeft === 0 && s5.effSteer === 0,
      `held=${JSON.stringify(s4.held)} keys=${JSON.stringify(s5.keys)} tapLeft=${s5.tapLeft} effSteer=${s5.effSteer} (tapDir=${s5.tapDir} 仅残值，tapLeft=0 时游戏不采信)`, 'CDP多触点');
    const kinds = log.map(e => e.type);
    add(`${tag} 事件链含按下/跨中线移动/抬起`,
      kinds.includes('pointerdown') && kinds.includes('pointermove') &&
      kinds.filter(k => k === 'pointerup').length >= 2 &&
      log.some(e => e.type === 'pointermove' && e.held.some(([, a]) => a === 'left')),
      `events=${kinds.join(',')} moves=${log.filter(e => e.type === 'pointermove').length}`, 'CDP多触点');
    add(`${tag} 无脚本错误`, errs.length === 0, errs.join(' | ') || 'none', '注入探针');
    return { log, states: { s0, s1, s2, s3, s4, s5 } };
  } finally { await ctx.close() }
}

// ---------- 2) 受控低帧：有头桌面 Chrome + 定时器投递 rAF + 真实 CDP 触屏 ----------
async function measureFrames(page, ms) {
  await page.evaluate(() => { window.__ft.length = 0 });
  await page.waitForTimeout(ms);
  const t = await page.evaluate(() => window.__ft.slice());
  const d = [];
  for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  d.sort((a, b) => a - b);
  const median = d.length ? d[Math.floor(d.length / 2)] : null;
  const p95 = d.length ? d[Math.min(d.length - 1, Math.floor(d.length * 0.95))] : null;
  return { frames: t.length, medianMs: median && +median.toFixed(1), p95Ms: p95 && +p95.toFixed(1),
    fps: median && +(1000 / median).toFixed(2) };
}

async function verifyLowFrame(browser, vp) {
  const tag = `受控低帧(${vp.name})`;
  const { ctx, page, cdp, errs } = await makePage(browser, vp, { liveLoop: true, timerFrame: true, desktop: true });
  try {
    // 先设定帧投递间隔，再用鼠标点击开赛（桌面上下文的开始按钮用鼠标；后续全部为 CDP 触屏）。
    await page.evaluate(() => { window.__target = 100 });
    await page.click('#start');
    await page.waitForFunction(() => window.__live.state().phase === 'race', { timeout: 30000 });
    const t100 = await measureFrames(page, 5000);
    await page.evaluate(() => { window.__target = 200 });
    const t200 = await measureFrames(page, 5000);
    // 两档目标帧间隔均需实测稳定：中位数贴近目标、p95 无长尾，且 200ms 档明确慢于 100ms 档。
    const controlled = t100.frames >= 25 && t100.medianMs >= 80 && t100.medianMs <= 130 &&
      t100.p95Ms <= 160 && t200.frames >= 15 && t200.medianMs >= 170 && t200.medianMs <= 240 &&
      t200.p95Ms <= 280 && t200.medianMs > t100.medianMs * 1.5;
    if (!controlled) {
      skip(`${tag} 帧率可测且节流有效`,
        `无法建立受控低帧：100ms目标=${JSON.stringify(t100)} 200ms目标=${JSON.stringify(t200)}；` +
        `按约定标未执行，不用物理步进替代体验检查。`);
      skip(`${tag} 触屏操作检查（换向/氮气/暂停/恢复）`,
        '受控低帧前提不成立，本项未执行；不以注入探针的物理步进结果冒充体验检查。');
      return { t100, t200, controlled, executed: false };
    }
    add(`${tag} 帧率可测且节流有效`, true,
      `100ms目标=${JSON.stringify(t100)} 200ms目标=${JSON.stringify(t200)}`, '受控低帧实测');

    // 在 200ms 帧间隔（约 5fps）下做真实触屏：换向（右→左）、氮气、暂停、恢复，均在同一 live 循环内。
    const R = await centerOf(page, '#right'), L = await centerOf(page, '#left'), N = await centerOf(page, '#nitro');
    await touch(cdp, 'touchStart', [{ ...R, id: 1 }]);
    await page.waitForTimeout(1200);
    const a = await live(page);
    await touch(cdp, 'touchMove', [{ ...L, id: 1 }]);
    await page.waitForTimeout(1200);
    const b = await live(page);
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(800);
    const c = await live(page);
    add(`${tag} 低帧下方向跨中线切换`,
      a.held.some(([, x]) => x === 'right') && b.held.some(([, x]) => x === 'left') &&
      !b.held.some(([, x]) => x === 'right') && c.held.length === 0,
      `before=${JSON.stringify(a.held)} after=${JSON.stringify(b.held)} released=${JSON.stringify(c.held)}`, '受控低帧实测');

    await touch(cdp, 'touchStart', [{ ...L, id: 2 }, { ...N, id: 3 }]);
    await page.waitForTimeout(1400);
    const nit = await live(page);
    add(`${tag} 低帧下氮气生效`, nit.boost === true && nit.held.some(([, x]) => x === 'nitro'),
      `boost=${nit.boost} charge=${nit.charge.toFixed(3)} held=${JSON.stringify(nit.held)}`, '受控低帧实测');
    const raceShot = path.join(OUT, 'lowframe-race-1280x800.png');
    await page.screenshot({ path: raceShot });
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(800);

    const pauseBtn = await centerOf(page, '#pause');
    await touch(cdp, 'touchStart', [{ ...pauseBtn, id: 4 }]);
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(1200);
    const p1 = await live(page);
    const pauseShot = path.join(OUT, 'lowframe-pause-1280x800.png');
    await page.screenshot({ path: pauseShot });
    const resumeBtn = await centerOf(page, '#resume');
    await touch(cdp, 'touchStart', [{ ...resumeBtn, id: 5 }]);
    await touch(cdp, 'touchEnd', []);
    await page.waitForTimeout(1200);
    const p2 = await live(page);
    add(`${tag} 低帧下暂停/恢复生效`,
      p1.phase === 'paused' && p1.panel === true && p2.phase === 'race' && p2.panel === false,
      `pause{phase=${p1.phase} panel=${p1.panel}} resume{phase=${p2.phase} panel=${p2.panel}}`, '受控低帧实测');
    add(`${tag} 画面留档（比赛/暂停）`,
      fs.existsSync(raceShot) && fs.existsSync(pauseShot),
      `${path.basename(raceShot)} + ${path.basename(pauseShot)}`, '截图观察');
    add(`${tag} 无脚本错误（桌面模拟环境）`, errs.length === 0, errs.join(' | ') || 'none', '受控低帧实测');
    return { t100, t200, controlled, executed: true, a, b, c, nit, p1, p2,
      raceShot: path.basename(raceShot), pauseShot: path.basename(pauseShot) };
  } finally { await ctx.close() }
}

// ---------- 3) 有效“连续漂移 ×2”与画面关系 ----------
async function verifyChainShot(browser, vp) {
  const tag = '连续漂移×2';
  const { ctx, page, cdp, errs } = await makePage(browser, vp);
  try {
    const onSay = await page.evaluate(() => window.__probe.driveToLink());
    add(`${tag} 触发有效×2（状态断言）`,
      onSay.found === true && onSay.msg.indexOf('连续漂移') === 0 && onSay.chain >= 2 && onSay.best >= 2 && onSay.impacts === 0,
      `found=${onSay.found} msg=${JSON.stringify(onSay.msg)} chain=${onSay.chain} best=${onSay.best} impacts=${onSay.impacts}`, '注入探针');
    const sayShot = path.join(OUT, 'chain-x2-say-402x776.png');
    await page.screenshot({ path: sayShot });
    const sayState = await st(page);
    add(`${tag} 提示帧现场可绘制且比赛态`,
      sayState.phase === 'race' && sayState.elapsed < sayState.msgEnd && fs.existsSync(sayShot),
      `phase=${sayState.phase} elapsed=${sayState.elapsed.toFixed(3)} msgEnd=${sayState.msgEnd.toFixed(3)}`, '截图观察');

    // 提示发出后取后两帧：此时弯道预告仍带距离，横幅优先显示弯道预告（telemetry 规则）。
    await step(page, 12); await page.evaluate(() => window.__probe.draw());
    const laterShot = path.join(OUT, 'chain-x2-later-402x776.png');
    await page.screenshot({ path: laterShot });
    const later = await st(page);
    add(`${tag} 后帧提示与预告同帧数据（供截图核对）`,
      fs.existsSync(laterShot) && later.phase === 'race' && later.bends.length >= 2,
      `msg=${JSON.stringify(later.msg)} turn=${JSON.stringify(later.turn)} bends=${JSON.stringify(later.bends.slice(0, 2))}`, '截图观察');
    // 再推进到弯道预告距离归零：横幅切换为“连续漂移 ×2”，保存实际可见提示画面。
    await step(page, 18); await page.evaluate(() => window.__probe.draw());
    const shownShot = path.join(OUT, 'chain-x2-visible-402x776.png');
    await page.screenshot({ path: shownShot });
    const shown = await st(page);
    add(`${tag} 提示可见帧（预告距离归零后横幅切为×2）`,
      shown.elapsed < shown.msgEnd && (!shown.turn || !shown.turn.metres) &&
      shown.msg.indexOf('连续漂移') === 0 && shown.phase === 'race' && fs.existsSync(shownShot),
      `elapsed=${shown.elapsed.toFixed(3)} msgEnd=${shown.msgEnd.toFixed(3)} turn=${JSON.stringify(shown.turn)} msg=${JSON.stringify(shown.msg)}`, '截图观察');
    const buttons = await page.evaluate(() => {
      const out = {};
      for (const id of ['left', 'right', 'nitro', 'brake']) {
        const b = document.getElementById(id).getBoundingClientRect();
        out[id] = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
      }
      return out;
    });
    add(`${tag} 触控键可见且在屏幕内`,
      Object.values(buttons).every(b => b.w >= 44 && b.h >= 44 && b.x >= 0 && b.y >= 0),
      JSON.stringify(buttons), '截图观察');
    add(`${tag} 无脚本错误`, errs.length === 0, errs.join(' | ') || 'none', '注入探针');
    return { onSay, sayState, later, shown, shownShot: path.basename(shownShot), sayShot: path.basename(sayShot),
      laterShot: path.basename(laterShot), buttons };
  } finally { await ctx.close() }
}

// ---------- 4) T10 边界左右镜像覆盖（执行 drift-link.cjs 并核对输出） ----------
function verifyMirrorCoverage() {
  let out = '';
  try { out = execFileSync(process.execPath, [path.join(__dirname, 'drift-link.cjs')], { encoding: 'utf8' }); }
  catch (e) { out = String(e && e.stdout || '') + String(e && e.stderr || ''); }
  const has = s => out.indexOf(s) >= 0;
  const pairs = [
    ['18/19m 提前反打', '镜像提前 18 米', '镜像提前 19 米'],
    ['60/61m 间隔', '镜像间隔 60 米', '镜像间隔 61 米'],
    ['24/25m 入弯截止', '通过：镜像 B 起点后 24 米允许入漂、25 米取消候选', null],
    ['同向弯拒绝', '镜像同向弯', null],
    ['175m 间隔', '镜像第三与第四弯间隔 175 米', null],
  ];
  for (const [label, yes, no] of pairs) {
    add(`T10 ${label} 左右镜像覆盖`, has(yes) && (!no || has(no)) && !/AssertionError/.test(out),
      `含“${yes}”=${has(yes)}${no ? ` 含“${no}”=${has(no)}` : ''}`, 'Node单元测试');
  }
  add('T10 30/60/120Hz 固定步一致', has('30/60/120 Hz 渲染分组的物理步一致') && !/AssertionError/.test(out),
    'drift-link.cjs 通过 30/60/120Hz 断言', 'Node单元测试');
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  // 受控低帧用有头桌面 Chrome（硬件加速），帧率可稳定设定与测量；无头 SwiftShader 基线波动大，不再采用。
  let desktopBrowser = null;
  try {
    desktopBrowser = await chromium.launch({ channel: 'chrome', headless: false,
      args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--host-resolver-rules=MAP * ~NOTFOUND'] });
  } catch (e) {
    skip('受控低帧(桌面1280x800) 帧率可测且节流有效', '有头桌面 Chrome 无法启动：' + e.message, '环境限制');
    skip('受控低帧(桌面1280x800) 触屏操作检查（换向/氮气/暂停/恢复）', '有头桌面 Chrome 无法启动，前提不成立', '环境限制');
  }
  const detail = {};
  try {
    for (const vp of [
      { name: '竖屏402x776', w: 402, h: 776, touch: true },
      { name: '横屏776x402', w: 776, h: 402, touch: true },
    ]) detail['cross_' + vp.name] = await verifyCrossNitro(browser, vp);
    if (desktopBrowser) detail.lowframe = await verifyLowFrame(desktopBrowser,
      { name: '桌面1280x800', w: 1280, h: 800, touch: true });
    detail.chain = await verifyChainShot(browser, { name: '竖屏402x776', w: 402, h: 776, touch: true });
    detail.mirror = verifyMirrorCoverage();
  } finally { await browser.close(); if (desktopBrowser) await desktopBrowser.close() }

  const pass = results.filter(r => r.ok === true).length;
  const fail = results.filter(r => r.ok === false);
  const skipped = results.filter(r => r.ok === null);
  console.log('\n===== A1 最后浏览器验收 =====');
  for (const r of results) console.log(`${r.status} [${r.evidence}] ${r.item}${r.detail ? ' — ' + r.detail : ''}`);
  console.log(`\n汇总：${pass} 通过 / ${fail.length} 失败 / ${skipped.length} 未执行（共 ${results.length} 项）`);
  const byEvidence = {};
  for (const r of results) {
    byEvidence[r.evidence] ||= { pass: 0, fail: 0, skipped: 0 };
    byEvidence[r.evidence][r.ok === null ? 'skipped' : r.ok ? 'pass' : 'fail']++;
  }
  console.log('证据类型汇总：' + JSON.stringify(byEvidence));
  fs.writeFileSync(path.join(OUT, 'a0a1-final-acceptance-report.json'),
    JSON.stringify({ results, detail: {
      cross: { '402x776': detail.cross_竖屏402x776, '776x402': detail.cross_横屏776x402 },
      lowframe: detail.lowframe, chain: { onSay: detail.chain.onSay, sayState: detail.chain.sayState,
        later: detail.chain.later, shown: detail.chain.shown, shownShot: detail.chain.shownShot,
        sayShot: detail.chain.sayShot, laterShot: detail.chain.laterShot, buttons: detail.chain.buttons },
    } }, null, 2));
  process.exit(fail.length ? 2 : 0);
})().catch(e => { console.error(e); process.exit(1) });
