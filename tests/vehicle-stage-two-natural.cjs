// 第二阶段赛车升级：两款新车在上海 4.791km 单程的真实键盘驾驶完整完赛（含暂停/继续或暂停/重开）。
// 完整渲染运行（SwiftShader 软件渲染，非实体手机/真实 GPU）；测试仅观测探针与截图，不改成绩。
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./vehicle-stage-two-harness.cjs');
const EV = path.join(H.ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/race');
const SHOTS = path.join(EV, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [], screenshots = [];
const check = (name, ok, detail = {}) => {
 results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
 if (!ok) console.log('FAIL', name, JSON.stringify(detail).slice(0, 900));
};
const shot = async (page, name) => { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); screenshots.push('shots/' + name + '.png'); };
const VIEW = { width: 375, height: 667 };

async function selectViaGarage(page, model) {
 await page.click('#garageButton');
 await page.waitForFunction(() => !document.getElementById('garage').hidden);
 let guard = 0;
 while ((await H.probe(page)).garage.model !== model && guard++ < 10) {
  const cur = (await H.probe(page)).garage.model;
  await page.click('#nextCar');
  await page.waitForFunction(m => window.__OD_PROBE().garage.model === m, (cur + 1) % 8, { timeout: 5000 });
 }
 await page.click('#useCar');
 await page.waitForFunction(() => document.getElementById('garage').hidden);
}

async function natural(browser, cfg) {
 const { tag, model, loggedIn, pauseMode } = cfg;
 const env = await H.newPage(browser, { viewport: VIEW, loggedIn });
 const { page } = env;
 try {
  await selectViaGarage(page, model);
  const home = await H.probe(page);
  const before = { course: home.course, weather: home.weather };
  await page.click('#moreTools'); await page.click('#moreModes');
  await page.selectOption('#descentSelect', 'shanghai-dawn');
  const tSwitch = Date.now();
  await page.click('#descentStart');
  await page.waitForFunction(() => window.__OD_PROBE().course === 'shanghai-dawn', null, { timeout: 8000 });
  const switchMs = Date.now() - tSwitch;
  await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
  await H.startFrames(page, true);
  const t0 = Date.now();
  let held = 0, steerOps = 0, maxAbsX = 0, lastPad = -999, padHits = 0, pausedDone = false, restartedDone = false;
  const snaps = {};
  let finish = null;
  while (Date.now() - t0 < 240000) {
   const p = await H.probe(page);
   maxAbsX = Math.max(maxAbsX, Math.abs(p.x || 0));
   if (p.pad > lastPad) { padHits++; lastPad = p.pad; }
   if (p.phase === 'finish' || p.finish > 0) { finish = p; break; }
   if (p.phase === 'race') {
    if (!snaps.start && p.d > 120) { snaps.start = p.d; await shot(page, `natural-${tag}-start`); }
    if (!snaps.mid && p.d > 2400) { snaps.mid = p.d; await shot(page, `natural-${tag}-bridge`); }
    if (!snaps.late && p.d > 4300) { snaps.late = p.d; await shot(page, `natural-${tag}-late`); }
    if (pauseMode === 'resume' && !pausedDone && p.elapsed > 4) {
     if (held) { await page.keyboard.up(held > 0 ? 'ArrowRight' : 'ArrowLeft'); held = 0; }
     await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
     await page.keyboard.press('Escape');
     await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused' && document.getElementById('panel').open, null, { timeout: 6000 });
     const paused = await H.probe(page);
     const cap = await H.ui(page, () => document.getElementById('result').textContent);
     check(`${tag} 自然驾驶中暂停面板`, paused.phase === 'paused' && cap.includes('暂停'), { phase: paused.phase, cap, d: paused.d });
     await page.click('#resume');
     await page.waitForFunction(() => ['race', 'count'].includes(window.__OD_PROBE().phase), null, { timeout: 6000 });
     const resumed = await H.probe(page);
     check(`${tag} 自然驾驶继续比赛保持里程`, resumed.d >= paused.d - 1 && ['race', 'count'].includes(resumed.phase), { before: paused.d, after: resumed.d });
     pausedDone = true;
    }
    if (pauseMode === 'restart' && !restartedDone && p.elapsed > 3) {
     if (held) { await page.keyboard.up(held > 0 ? 'ArrowRight' : 'ArrowLeft'); held = 0; }
     await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
     await page.keyboard.press('Escape');
     await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 6000 });
     await page.click('#again');
     await page.waitForFunction(() => window.__OD_PROBE().phase === 'count', null, { timeout: 6000 });
     const re = await H.probe(page);
     check(`${tag} 自然驾驶暂停后重开重置里程/时间`, re.phase === 'count' && re.elapsed < 0.5 && re.d < 30 && re.hero.model === model && re.course === 'shanghai-dawn', { phase: re.phase, elapsed: re.elapsed, d: re.d, hero: re.hero });
     await page.waitForFunction(() => window.__OD_PROBE().phase === 'race', null, { timeout: 12000 });
     restartedDone = true;
     continue;
    }
    const k = p.aheadK || 0;
    const target = Math.max(-5, Math.min(5, -k * 260));
    const err = target - p.x;
    const want = err > 0.6 ? 1 : err < -0.6 ? -1 : 0;
    if (want !== held) {
     if (held === 1) await page.keyboard.up('ArrowRight');
     if (held === -1) await page.keyboard.up('ArrowLeft');
     if (want === 1) await page.keyboard.down('ArrowRight');
     if (want === -1) await page.keyboard.down('ArrowLeft');
     held = want; if (want !== 0) steerOps++;
    }
    if (p.energy >= 1) await page.keyboard.press('Space');
   }
   await page.waitForTimeout(85);
  }
  if (held === 1) await page.keyboard.up('ArrowRight');
  if (held === -1) await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowLeft');
  await H.startFrames(page, false);
  const frames = await H.frameStats(page);
  const wallMs = Date.now() - t0;
  const p = await H.probe(page);
  const gl = await H.glStatus(page);
  check(`${tag} 完整自然驾驶抵达终点`, !!finish && finish.finish > 20 && finish.course === 'shanghai-dawn' && finish.hero.model === model,
   { finish: finish && { finish: finish.finish, d: finish.d, hero: finish.hero, impacts: finish.impacts }, wallMs, switchMs, snaps });
  check(`${tag} 自然驾驶使用新车属性且无 WebGL 错误`, p.hero.model === model && p.hero.setupRole === p.setups[model].role &&
   gl.contextLost === 0 && gl.shaders.every(s => s.ok) && gl.programs.every(s => s.ok), { hero: p.hero, gl: { shaders: gl.shaders.length, programs: gl.programs.length, lost: gl.contextLost } });
  await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 10000 }).catch(() => {});
  const panel = await H.ui(page, () => ({ open: document.getElementById('panel').open, result: document.getElementById('result').textContent,
   caption: document.getElementById('caption').textContent, stats: document.getElementById('stats').textContent,
   again: document.getElementById('again').textContent, exit: !document.getElementById('exit').hidden }));
  check(`${tag} 完赛结算显示完成与距离`, panel.open && panel.result.includes('完成') && panel.caption.includes('上海') &&
   panel.stats.includes('4.79') && panel.exit, panel);
  await shot(page, `natural-${tag}-finish`);
  // 结算后再试
  await page.click('#again');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'count', null, { timeout: 6000 });
  const again = await H.probe(page);
  check(`${tag} 完赛后再试保持上海与新车`, again.phase === 'count' && again.course === 'shanghai-dawn' && again.hero.model === model && again.LAPS === 1, { phase: again.phase, course: again.course, hero: again.hero });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  await H.step(page, 4);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 6000 });
  await page.click('#exit');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 6000 });
  const back = await H.probe(page);
  check(`${tag} 返回首页恢复原地图/天气并保持新车`, back.course === before.course && back.weather === before.weather && back.selected === model && back.numbers[model] === (model === 6 ? 8 : 9),
   { before, back: { course: back.course, weather: back.weather, selected: back.selected } });
  check(`${tag} 自然驾驶无页面异常`, env.errors.length === 0, env.errors);
  return { tag, model, loggedIn, finish: finish && finish.finish, gameTime: finish && finish.finish, wallMs, switchMs,
   frames, impacts: finish && finish.impacts, padHits, steerOps, maxAbsX, snaps, pauseMode,
   pausedDone: pauseMode === 'resume' ? pausedDone : undefined, restartedDone: pauseMode === 'restart' ? restartedDone : undefined };
 } finally { await env.ctx.close(); }
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 const naturalData = [];
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；真实键盘事件 + 完整渲染');
  naturalData.push(await natural(browser, { tag: 'L07-loginout-resume', model: 6, loggedIn: false, pauseMode: 'resume' }));
  naturalData.push(await natural(browser, { tag: 'V08-login-restart', model: 7, loggedIn: true, pauseMode: 'restart' }));
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation 375x667 (not physical phone); real keyboard events steering/nitro; full rendering; natural full single-lap run; test probes only observed, no physics/score override',
  natural: naturalData, results, screenshots };
 fs.writeFileSync(path.join(EV, 'natural.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'natural.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\nNATURAL ${JSON.stringify(naturalData)}\n`);
 console.log(`NATURAL ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s)`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
