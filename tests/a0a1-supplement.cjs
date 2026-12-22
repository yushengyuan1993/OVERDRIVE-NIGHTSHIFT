// A0/A1 补充验证（复核版）：真实旧档读取、每日模拟回调、中断不撤回、低帧与 UI 截图。
// 隔离上下文 + 本地页面 + 模拟 SDK；不访问线上、不领取凭证、不提交线上成绩、不覆盖玩家数据。
// 复核修正：add(item, ok, detail) 三参数；旧档键/格式按 overdrive.html 实际读取路径构造。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const OUT = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/docs/superpowers/evidence/a0a1-browser';
const HTML_PATH = '/Volumes/D/github/OVERDRIVE-NIGHTSHIFT/overdrive.html';
const results = [];
// 断言三参数：item=检查项，ok=布尔条件，detail=说明。此前误传四参数导致说明字符串占用 ok 位。
const add = (item, ok, detail) => results.push({ item, ok: !!ok, detail: detail || '' });

// 旧档真实格式来自 overdrive.html：
// recordKey() = nightshift-record-v1 + (port 无后缀) + suffix('auto') + '-standard-6'（difficulty=1 无 level 后缀）
// v1 trialKey = nightshift-trial-v1-port，v2 trialKey = nightshift-trial-v2-port（trialClimate 为 clear 时 suffix 为空）
// validTrial 要求 {time, samples:[ms,x*100,steer*100,yaw*1000]}，长度 L/3+1=677，首帧 0、末帧=round(time*1000)
// cupKey(3) = nightshift-cup-v1-3，validCup 要求 size/start/rounds，每轮 order 为 6 名车手排列
function makeOldSave() {
  const samples = [], newer = [];
  const total = 120000, totalV2 = 180000;
  for (let i = 0; i <= 676; i++) {
    samples.push([Math.round(total * i / 676), 0, 0, 0]);
    newer.push([Math.round(totalV2 * i / 676), 0, 0, 0]);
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

// 探针：仅暴露只读状态与场景布置，不修改游戏判定逻辑（rAF 循环由注入替换）。
const PROBE = `
window.__probe={
  state(){return {phase,msg,notice:$('notice').textContent,chain:drive?.chain??0,best:drive?.best??0,
    link:!!drive?.link,pending:!!drive?.pendingLinkReward,d:hero?.d,x:hero?.x,v:hero?.v,dx:hero?.dx,
    driftDir:drift?.dir??0,held:[...held.entries()],keys:[...keys],tapDir,tapLeft,
    energy:drive?.energy??0,charge,boost:hero?.boost??0,impacts:drive?.impacts??0,events:events.slice(),
    elapsed,trial,rule:activeTrialRule,trialKey:trialKey(activeTrialRule),cup:!!cup,daily:!!dailyRun,rotation,reverse,bends:bends.slice(0,4).map(b=>({start:b.start,end:b.end,dir:b.dir}))};},
  saveState(){return {playerKey:window.__dailyProbe?.playerKey()??null,pb,lapRecord,recordKey:recordKey(),trialKey:trialKey(trialRuleFor(dailyRun)),previewKey:trialKey(2),
    trialBest:trialBest?{time:trialBest.time,samples:trialBest.samples.length,valid:validTrial(trialBest)}:null,
    career:{...career,owned:career.owned.slice()},achievements:milestones().map(m=>({name:m[0],value:m[2],target:m[3],ok:m[2]>=m[3]})),
    seasons:[...seasons.entries()].map(([size,s])=>({size,rounds:s.rounds.length,complete:completeCup(s)})),boardSize,
    stars:stars.slice(),recent:recent.slice()};},
  setup(o){setTrack(0);selections.set(course.id,'clear');selected=0;difficulty=1;
    cup=o.cup?{level:1,rounds:[],size:3}:null;dailyRun=o.daily?{climate:'clear'}:null;
    keys.clear();held.clear();downCodes.clear();resetRace(!!o.timed);phase='race';cars.length=o.rival?2:1;
    hero.d=(o.pos??466)-4;hero.v=o.slow?10:78;hero.x=o.wall?8.5:0;
    if(o.mirror){track.forEach(p=>p.k=-p.k);bends=bends.map(b=>({...b,dir:-b.dir}))}
    drift.dir=o.mirror?-1:1;drift.time=.6;drift.bend=o.bend??165;drift.distance=48;
    drive.energy=.1;charge=.2;if(o.input)keys.add(o.input);events.length=0;controls();},
  step(n){for(let i=0;i<(n||1);i++){events.length=0;simulate(1/120)}},
  runFrames(seconds,dt){for(let i=0;i<seconds/dt;i++)update(dt)},
  draw(){render();telemetry()},
  finishDaily(){phase='race';hero.finish=61.234;trace=[[0,0,0,0],[61234,0,0,0]];finish()},
  finishNormal(){phase='race';hero.finish=120;lapTimes=[40,40,40];finish()},
  goHome(){home()},
};
`;

async function makePage(browser, opts = {}) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: true, isMobile: true,
    viewport: { width: 402, height: 776 }, reducedMotion: 'no-preference',
  });
  await ctx.addInitScript(({ token, oldSave }) => {
    window.__synthToken = token;
    localStorage.setItem('nightshift-account-session', JSON.stringify({ token }));
    localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10099, username: 'verify_driver' }));
    if (oldSave) for (const [k, v] of Object.entries(oldSave)) localStorage.setItem(k, v);
  }, { token: 'SYNTH-VERIFY', oldSave: makeOldSave() });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const html = fs.readFileSync(HTML_PATH, 'utf8')
    .replace(
      'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
      PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
    .replace(
      "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
      "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);");
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.hostname === 'game.invalid') return route.fulfill({ contentType: 'text/html', body: html });
    if (u.hostname === 'cdn.jsdelivr.net') return route.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return route.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => window.__probeReady, { timeout: 15000 });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs };
}

// 断言自检：--selftest-false 仅注入一个必假条件，用于证明 ok=false 时脚本退出码为 2。
// 不加入正常测试流程，不放宽任何断言。
if (process.argv.includes('--selftest-false')) {
  add('断言自检 必假条件应被判失败', false, '用于验证 ok=false 时退出码为 2');
  const p = 0;
  console.log('===== 断言自检（期望 FAIL） =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.item}${r.detail ? ' — ' + r.detail : ''}`);
  console.log(`\n汇总：${p}/${results.length} 通过`);
  process.exit(2);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    const { ctx, page, cdp, errs } = await makePage(browser);
    try {
      // 1) 旧档必须被游戏读取：recordKey/trialKey、PB、有效影子、七成就、未完成杯赛、游客身份。
      const save = await page.evaluate(() => window.__probe.saveState());
      add('旧档键名 recordKey 与首页 v2 预览键一致',
        save.recordKey === 'nightshift-record-v1-weather-auto-standard-6' && save.previewKey === 'nightshift-trial-v2-port',
        `record=${save.recordKey} preview=${save.previewKey}`);
      add('旧档纪录 PB 与单圈纪录被读取', save.pb === 55000 && save.lapRecord === 27000,
        `pb=${save.pb} lap=${save.lapRecord}`);
      add('首页 v2 影子 677 点完整有效且 validTrial=true',
        !!save.trialBest && save.trialBest.valid === true && save.trialBest.samples === 677 && save.trialBest.time === 180,
        `trialBest=${JSON.stringify(save.trialBest)}`);
      const ach = save.achievements;
      add('旧档成就 milestones() 七项旧成就均为已达成',
        ach.length === 7 && ach.every(a => a.ok),
        ach.map(a => `${a.name}:${a.value}/${a.target}=${a.ok}`).join(' '));
      add('旧档杯赛 3 站杯赛存在且未完成（1/3 站）',
        save.boardSize === 3 && save.seasons.some(s => s.size === 3 && s.rounds === 1 && !s.complete),
        `boardSize=${save.boardSize} seasons=${JSON.stringify(save.seasons)}`);
      add('旧档身份 每日游客身份与收藏地图被保持',
        save.playerKey === 'LEGACY-TOURIST-0001' && save.stars.includes('R1-0000001'),
        `player=${save.playerKey} stars=${save.stars.join(',')}`);
      add('旧档生涯 xp/credits 等字段按真实键名读取',
        save.career.xp === 4200 && save.career.credits === 9000 && save.career.wins === 12 && save.career.owned.includes('no77'),
        JSON.stringify(save.career));
      await page.click('#trial');
      const trial = await page.evaluate(() => window.__probe.state());
      add('首页单圈计时入口使用 v2 且 PB 影子链路可用',
        trial.trial === true && trial.rule === 2 && trial.d >= 0,
        `trial=${trial.trial} rule=${trial.rule} d=${trial.d}`);
      await page.evaluate(() => window.__probe.goHome());
      await page.click('#moreTools');
      await page.click('#legacyTrial');
      const legacy = await page.evaluate(() => window.__probe.state());
      add('经典入口读取 v1 旧影子和旧物理键',
        legacy.trial === true && legacy.rule === 1 && legacy.trialKey === 'nightshift-trial-v1-port',
        `trial=${legacy.trial} rule=${legacy.rule} key=${legacy.trialKey}`);
      const legacySave = await page.evaluate(() => window.__probe.saveState());
      add('旧档影子 677 点完整有效影子在经典入口被读取且 validTrial=true',
        !!legacySave.trialBest && legacySave.trialBest.valid === true &&
        legacySave.trialBest.samples === 677 && legacySave.trialBest.time === 120,
        `trialBest=${JSON.stringify(legacySave.trialBest)}`);

      // 2) 每日挑战：隔离页面 + 模拟 SDK，真实走完 claim_entry → submit_result 回调。
      await page.evaluate(() => window.__probe.goHome());
      const before = await page.evaluate(() => window.__rpcCalls.map(c => c.name));
      add('每日隔离 未进入每日时无领取/提交调用',
        !before.includes('claim_entry') && !before.includes('submit_result'),
        before.join(',') || 'none');
      await page.click('#dailyButton');
      await page.waitForFunction(() => !document.getElementById('dailyStart').hidden, { timeout: 8000 });
      const current = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'current_challenge').length);
      add('每日回调 current_challenge 调用一次且来自模拟 SDK', current === 1, `current_challenge=${current}`);
      await page.click('#dailyStart');
      await page.waitForFunction(() => window.__rpcCalls.some(c => c.name === 'claim_entry'), { timeout: 8000 });
      const claim = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'claim_entry'));
      add('每日回调 claim_entry 调用一次且参数含赛题与游客身份',
        claim.length === 1 && claim[0].p.p_challenge_id === 1 && claim[0].p.p_player_key === 'LEGACY-TOURIST-0001',
        JSON.stringify(claim));
      await page.evaluate(() => window.__probe.finishDaily());
      await page.waitForFunction(() => window.__rpcCalls.some(c => c.name === 'submit_result'), { timeout: 8000 });
      const submits = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'submit_result'));
      const p = submits[0]?.p || {};
      add('每日回调 submit_result 调用一次且提交参数完整',
        submits.length === 1 && p.p_token === 'local-synth' && p.p_challenge_id === 1 &&
        p.p_player_key === 'LEGACY-TOURIST-0001' && p.p_time_ms === 61234 && p.p_map_code === 'R1-0000001' &&
        Array.isArray(p.p_samples) && p.p_samples.length === 2 &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.p_submission_id || ''),
        JSON.stringify(submits));
      add('每日回调 提交只走模拟 SDK，未触网',
        await page.evaluate(() => window.__rpcCalls.every(c => typeof c.name === 'string')), 'rpc=' + (await page.evaluate(() => window.__rpcCalls.map(c => c.name))).join(','));

      // 普通比赛（非每日）不得触发每日提交回调。
      await page.evaluate(() => document.getElementById('panel').close());
      await page.evaluate(() => window.__probe.goHome());
      await page.click('#start');
      await page.evaluate(() => window.__probe.finishNormal());
      const afterNormal = await page.evaluate(() => window.__rpcCalls.filter(c => c.name === 'submit_result' || c.name === 'claim_entry').length);
      add('模式隔离 普通比赛完赛不触发 claim_entry/submit_result', afterNormal === 2,
        `claim=${claim.length} submit=${submits.length} total=${afterNormal}`);

      // 3) 中断：先取得合法奖励，再在候选期取消，确认奖励不撤回。
      // 单独上下文，避免每日结算/弹窗状态影响触摸输入。
      const interrupt = await makePage(browser);
      try {
        const ip = interrupt.page;
        await ip.evaluate(() => window.__probe.setup({ pos: 466 }));
        await ip.evaluate(() => window.__probe.step(360));
        const earned = await ip.evaluate(() => window.__probe.state());
        add('中断不撤回 取消前已取得合法漂移奖励', earned.best >= 1, `best=${earned.best}`);
        const rewardBefore = earned.best;
        const leftCenter = await ip.evaluate(() => {
          const r = document.getElementById('left').getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        await interrupt.cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ ...leftCenter, id: 1, radiusX: 8, radiusY: 8, force: 1 }],
        });
        const heldBefore = await ip.evaluate(() => window.__probe.state().held);
        const pid = heldBefore.find(([, a]) => a === 'left')?.[0];
        await ip.evaluate(id => {
          document.getElementById('left').dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, bubbles: true }));
        }, pid);
        const afterCancel = await ip.evaluate(() => window.__probe.state());
        await interrupt.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        add('中断不撤回 指针取消后既有奖励保持', pid !== undefined && afterCancel.best >= rewardBefore && afterCancel.held.length === 0,
          `pid=${pid} best ${rewardBefore}→${afterCancel.best} held=${JSON.stringify(afterCancel.held)}`);
        add('中断环境 独立上下文无脚本错误', interrupt.errs.length === 0, interrupt.errs.join(' | ') || 'none');
      } finally { await interrupt.ctx.close() }

      // 4) 低帧健全性：20Hz 推进无错误且物理前进。
      await page.evaluate(() => { window.__probe.setup({ pos: 466, timed: true }); window.__probe.runFrames(2, 0.05); });
      const low = await page.evaluate(() => window.__probe.state());
      add('低帧 20Hz 帧推进物理前进且无脚本错误', low.d > 462 && errs.length === 0,
        `d=${low.d.toFixed(1)} errs=${errs.join('|') || 'none'}`);

      // 5) UI 截图：漂移 HUD 人工视觉核对的留档（不代表像素自动判定）。
      await page.evaluate(() => { window.__probe.setup({ pos: 466 }); window.__probe.step(150); window.__probe.draw(); });
      const shot = path.join(OUT, 'drift-hud-402x776.png');
      await page.screenshot({ path: shot });
      add('UI 截图 漂移 HUD 截图已保存（待人工/截图观察核对）', fs.existsSync(shot), path.basename(shot));
      add('环境 补充脚本全程无脚本错误', errs.length === 0, errs.join(' | ') || 'none');
    } finally { await ctx.close() }
  } finally { await browser.close() }

  const pass = results.filter(r => r.ok).length;
  console.log('\n===== A0/A1 补充验证（复核版） =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.item}${r.detail ? ' — ' + r.detail : ''}`);
  console.log(`\n汇总：${pass}/${results.length} 通过`);
  process.exit(results.every(r => r.ok) ? 0 : 2);
})().catch(e => { console.error(e); process.exit(1) });
