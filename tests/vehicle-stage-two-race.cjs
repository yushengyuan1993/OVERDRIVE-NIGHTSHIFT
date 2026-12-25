// 第二阶段赛车升级：三视口×登录/未登录下两款新车真实开赛/暂停/重开/完赛、六车阵容、车号与地图/离线流程。
// 桌面 Chrome 模拟视口（非实体手机）；合成账号/隔离存储/内存 SDK；完赛使用测试夹具定点推进到终点线，仅由游戏自身物理判定冲线。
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
const shot = async (page, name) => {
 await page.screenshot({ path: path.join(SHOTS, name + '.png') });
 screenshots.push('shots/' + name + '.png');
};
const VIEWS = [
 { key: 'p375', viewport: { width: 375, height: 667 } },
 { key: 'l667', viewport: { width: 667, height: 375 } },
 { key: 'pc', viewport: { width: 1280, height: 800 } },
];
const MODEL_NAMES = { 6: '流岚', 7: '远航' };
const expectedRow = m => (m < 6 ? m : m + 2);
async function selectViaGarage(page, model) {
 await page.click('#garageButton');
 await page.waitForFunction(() => !document.getElementById('garage').hidden);
 let guard = 0;
 const times = [];
 while ((await H.probe(page)).garage.model !== model && guard++ < 8) {
   const cur = (await H.probe(page)).garage.model;
   const ms = await H.ui(page, () => new Promise(res => {
     const t0 = performance.now();
     document.getElementById('nextCar').click();
     requestAnimationFrame(() => requestAnimationFrame(() => res(+(performance.now() - t0).toFixed(1))));
   }));
   times.push(ms);
   await page.waitForFunction(m => !window.__OD_PROBE().garage || window.__OD_PROBE().garage.model === m, (cur + 1) % 8, { timeout: 5000 }).catch(() => {});
 }
 const lastSwitch = await H.ui(page, () => new Promise(res => {
   const t0 = performance.now();
   document.querySelector('#useCar').click();
   requestAnimationFrame(() => requestAnimationFrame(() => res(+(performance.now() - t0).toFixed(1))));
 }));
 await page.waitForFunction(() => document.getElementById('garage').hidden);
 return { times, lastSwitch };
}
async function enterRace(page) {
 await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
 await page.click('#start');
 await page.waitForFunction(() => ['count', 'race', 'finish'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
 let p = await H.probe(page);
 if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
 await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
 await page.waitForTimeout(180);
 return H.probe(page);
}
async function crossFinish(page) {
 await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
 let p = await H.probe(page);
 if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
 if (p.phase === 'race') {
  await H.ui(page, (d) => window.__OD_SEEK(d, 0, 85), p.L * p.LAPS - 8);
  await H.step(page, 0.35);
 }
 await page.waitForFunction(() => window.__OD_PROBE().phase === 'finish', null, { timeout: 6000 }).catch(() => {});
 return H.probe(page);
}

async function flow(browser, v, loggedIn, model) {
 const tag = `${v.key}/${loggedIn ? '登录' : '未登录'}/${MODEL_NAMES[model]}`;
 const env = await H.newPage(browser, { viewport: v.viewport, loggedIn });
 const { page } = env;
 try {
  const init = await H.probe(page);
  check(tag + ' 初始首页/未登录或登录', init.phase === 'home' && init.selected === 0, { phase: init.phase, selected: init.selected });
  const sel = await selectViaGarage(page, model);
  const home = await H.probe(page);
  check(tag + ' 车库选车保存且切车耗时已记录', home.selected === model && home.numbers[model] === expectedRow(model) &&
   home.phase === 'home' && sel.times.length > 0 && sel.times.every(x => x > 0 && x < 15000), { selected: home.selected, numbers: home.numbers, switchMs: sel.times, useMs: sel.lastSwitch });
  const pre = await H.probe(page);
  const p0 = await enterRace(page);
  check(tag + ' 真实开赛进入竞速且同图同天气', ['race', 'count'].includes(p0.phase) && p0.course === pre.course && p0.weather === pre.weather,
   { phase: p0.phase, course: p0.course, weather: p0.weather });
  await H.startFrames(page, true);
  await page.waitForFunction(() => window.__TRACE__.frames.length >= 2, null, { timeout: 7000 }).catch(() => {});
  await H.clearGl(page);
  await page.waitForFunction(() => window.__GL_STATUS__().modelRows.length > 0, null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(40);
  await H.startFrames(page, false);
  const frames = await H.frameStats(page);
  const p = await H.probe(page);
  const gl = await H.glStatus(page);
  const rows = [...new Set(gl.modelRows)].sort((a, b) => a - b);
  const lineup = p.lineup || [];
  const models = lineup.map(c => c.model);
  const expectedModels = [model, 1, 2, 3, 4, 5];
  const expectedRows = [expectedRow(model), 1, 2, 3, 4, 5].sort((a, b) => a - b);
  check(tag + ' 六车阵容与所选新车属性生效', lineup.length === 6 && models.join(',') === expectedModels.join(',') &&
   new Set(models).size === 6 && p.hero.model === model && p.hero.setupRole === p.setups[model].role && lineup[0].id === 0,
   { models, hero: p.hero, role: p.hero.setupRole });
  check(tag + ' AI 四属性按各自车型设置', lineup.slice(1).every(c => c.setupRole === p.setups[c.model].role), lineup.map(c => [c.model, c.setupRole]));
  check(tag + ' 比赛画面车号纹理无串号（英雄默认 07/08，AI 01–06 对应行）', rows.length >= 1 &&
   rows.every(r => expectedRows.includes(r)) && rows.includes(expectedRow(model)) &&
   (rows.length === expectedRows.length || rows.length >= 4), { rows, expectedRows });
  check(tag + ' 比赛帧耗时与 WebGL 正常', frames.n > 0 && frames.median > 0 && gl.contextLost === 0 &&
   gl.shaders.every(s => s.ok) && gl.programs.every(x => x.ok), { frames, shaders: gl.shaders.length, programs: gl.programs.length, contextLost: gl.contextLost });
  await shot(page, `race-${v.key}-${loggedIn ? 'in' : 'out'}-${MODEL_NAMES[model]}`);
  // 暂停/继续
  const elapsedBefore = p.elapsed;
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('panel').open && window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
  const paused = await H.probe(page);
  const pauseDom = await H.ui(page, () => ({ open: document.getElementById('panel').open, result: document.getElementById('result').textContent, caption: document.getElementById('caption').textContent,
   resumeHidden: document.getElementById('resume').hidden, again: document.getElementById('again').textContent, exitHidden: document.getElementById('exit').hidden }));
  check(tag + ' Escape 暂停显示暂停面板', paused.phase === 'paused' && pauseDom.open && pauseDom.result.includes('暂停') && !pauseDom.resumeHidden && !pauseDom.exitHidden,
   { paused: paused.phase, pauseDom });
  await page.click('#resume');
  await page.waitForFunction(() => !document.getElementById('panel').open && ['race', 'count'].includes(window.__OD_PROBE().phase), null, { timeout: 5000 });
  const resumed = await H.probe(page);
  check(tag + ' 继续比赛恢复计时', ['race', 'count'].includes(resumed.phase) && resumed.elapsed >= elapsedBefore - 0.01, { elapsedBefore, elapsed: resumed.elapsed, phase: resumed.phase });
  // 暂停后重开
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
  await page.click('#again');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'count', null, { timeout: 5000 });
  const restarted = await H.probe(page);
  check(tag + ' 重开保持车型与地图并重置计时', restarted.phase === 'count' && restarted.elapsed < 0.5 &&
   restarted.course === pre.course && restarted.weather === pre.weather && restarted.hero.model === model && restarted.numbers[model] === expectedRow(model),
   { phase: restarted.phase, elapsed: restarted.elapsed, hero: restarted.hero, course: restarted.course, weather: restarted.weather });
  // 完赛
  const fin = await crossFinish(page);
  await page.waitForTimeout(120);
  const finDom = await H.ui(page, () => ({ panel: document.getElementById('panel').open, result: document.getElementById('result').textContent,
   caption: document.getElementById('caption').textContent, stats: document.getElementById('stats').textContent,
   again: document.getElementById('again').textContent, exit: !document.getElementById('exit').hidden }));
  check(tag + ' 冲线后打开结算面板', fin.phase === 'finish' && fin.finish > 0 && finDom.panel && /(冠军|冲线)/.test(finDom.result) && finDom.exit,
   { phase: fin.phase, finish: fin.finish, finDom });
  check(tag + ' 结算含总用时与新地图/天气说明', finDom.stats.includes('总用时') && finDom.caption.includes('夜港高架'), finDom);
  await shot(page, `finish-${v.key}-${loggedIn ? 'in' : 'out'}-${MODEL_NAMES[model]}`);
  // 结算后再跑一场
  await page.click('#again');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'count', null, { timeout: 5000 });
  const again = await H.probe(page);
  check(tag + ' 结算后再跑一场保留所选新车', again.phase === 'count' && again.hero.model === model && again.course === pre.course, { phase: again.phase, hero: again.hero });
  // 退出返回首页并检查地图/天气未变
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  await H.step(page, 4);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
  await page.click('#exit');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
  const back = await H.probe(page);
  check(tag + ' 返回首页保持原地图/天气/所选车', back.course === pre.course && back.weather === pre.weather && back.selected === model && back.numbers[model] === expectedRow(model),
   { course: back.course, weather: back.weather, selected: back.selected });
  check(tag + ' 全流程无页面异常', env.errors.length === 0, env.errors);
 } finally { await env.ctx.close(); }
}

async function mapsAndOffline(browser) {
 // 固定上海/雾岭/随机图（带 L07 新车）
 const tag = '地图流程';
 const env = await H.newPage(browser, { viewport: { width: 375, height: 667 }, loggedIn: false });
 const { page } = env;
 try {
  await selectViaGarage(page, 6);
  const before = await H.probe(page);
  for (const [choice, expectName, shotName] of [['shanghai-dawn', '上海 · 浦江破晓', 'shanghai-L07'], ['mist-descent', '雾岭森林', 'mist-L07']]) {
   await page.click('#moreTools'); await page.click('#moreModes');
   await page.waitForFunction(() => document.getElementById('modes').open);
   await page.selectOption('#descentSelect', choice);
   const preview = await H.ui(page, () => ({ details: document.getElementById('descentDetails').textContent,
    desc: document.getElementById('descentDescription').textContent, start: document.getElementById('descentStart').textContent,
    pathLen: (document.getElementById('forestPreview').getAttribute('d') || '').length, label: document.getElementById('forestPreview').parentElement.getAttribute('aria-label') }));
   check(`${tag} ${choice} 路线预览文案`, preview.pathLen > 100 && preview.details.includes(expectName) && /km/.test(preview.details) &&
    preview.start.includes(expectName === '雾岭森林' ? '雾岭' : '上海'), preview);
   const t0 = Date.now();
   await page.click('#descentStart');
   await page.waitForFunction(id => window.__OD_PROBE().course === id, choice, { timeout: 8000 });
   const switchMs = Date.now() - t0;
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let p = await H.probe(page);
   if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
   await H.startFrames(page, true);
   await page.waitForTimeout(650);
   await H.startFrames(page, false);
   const frames = await H.frameStats(page);
   await H.clearGl(page); await H.ui(page, () => window.__OD_RENDER()); await page.waitForTimeout(60);
   const gl = await H.glStatus(page);
   const rows = [...new Set(gl.modelRows)].sort((a, b) => a - b);
   check(`${tag} ${choice} 单程开赛/新车阵容/车号`, p.course === choice && p.open === true && p.LAPS === 1 && p.hero.model === 6 &&
    p.lineup.map(c => c.model).join(',') === '6,1,2,3,4,5' && rows.includes(8) && rows.every(r => [1, 2, 3, 4, 5, 8].includes(r)) &&
    gl.contextLost === 0 && gl.shaders.every(s => s.ok), { course: p.course, open: p.open, LAPS: p.LAPS, hero: p.hero, rows, switchMs, frames });
   check(`${tag} ${choice} 切图耗时与帧耗时记录`, switchMs > 0 && switchMs < 15000 && frames.n > 0, { switchMs, frames });
   await shot(page, `map-${shotName}`);
   // 暂停/重开/退出返回首页
   await page.keyboard.press('Escape');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
   await page.click('#resume');
   await page.waitForFunction(() => ['race', 'count'].includes(window.__OD_PROBE().phase), null, { timeout: 5000 });
   await page.keyboard.press('Escape');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
   await page.click('#exit');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
   const back = await H.probe(page);
   check(`${tag} ${choice} 退出恢复原地图/天气/选车`, back.course === before.course && back.weather === before.weather && back.selected === 6, { back: { course: back.course, weather: back.weather, selected: back.selected }, before: { course: before.course, weather: before.weather } });
  }
  // 随机图
  const homeBeforeRandom = await H.probe(page);
  await page.click('#shuffle');
  await page.waitForFunction(() => /^R[12]-/.test(window.__OD_PROBE().code || ''), null, { timeout: 8000 });
  const rnd = await H.probe(page);
  check('随机图：生成 R1/R2 地图码并保持所选车', /^R[12]-/.test(rnd.code) && rnd.selected === 6, { code: rnd.code, course: rnd.course, selected: rnd.selected });
  const t0 = Date.now();
  await page.click('#start');
  await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 5000 });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  let ps = await H.probe(page);
  if (ps.phase === 'count') { await H.step(page, 4); ps = await H.probe(page); }
  await H.step(page, 1.5);
  const rndRace = await H.probe(page);
  check('随机图新车上赛道并产生里程', rndRace.hero.model === 6 && rndRace.d > 0 && rndRace.v > 0 && rndRace.code === rnd.code && rndRace.lineup.length === 6, { code: rndRace.code, d: rndRace.d, v: rndRace.v, hero: rndRace.hero });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
  await page.waitForTimeout(250);
  await shot(page, 'random-L07-race');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
  await page.click('#exit');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
  const afterRandom = await H.probe(page);
  check('随机图退出首页保留地图码与选车', afterRandom.code === rnd.code && afterRandom.selected === 6 && afterRandom.course === rnd.course, { code: afterRandom.code, course: afterRandom.course });
  check('地图流程无页面异常', env.errors.length === 0, env.errors);
 } finally { await env.ctx.close(); }

 // 断网（HTTP 本地页、CDN 被阻断）+ V08
 {
  const env2 = await H.newPage(browser, { viewport: { width: 375, height: 667 }, loggedIn: false, offline: true });
  const { page } = env2;
  try {
   await selectViaGarage(page, 7);
   const home = await H.probe(page);
   const dailyHidden = await H.ui(page, () => document.getElementById('dailyButton').hidden);
   await page.click('#start');
   await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 5000 });
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let p = await H.probe(page);
   if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
   await H.step(page, 2);
   const race = await H.probe(page);
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
   await page.waitForTimeout(260);
   const gl = await H.glStatus(page);
   check('断网：车库选远航并正常开赛行驶', home.selected === 7 && dailyHidden === true && race.hero.model === 7 && race.d > 0 && race.v > 0 &&
    race.lineup.map(c => c.model).join(',') === '7,1,2,3,4,5' && gl.shaders.length > 0 && gl.shaders.every(s => s.ok) && gl.contextLost === 0,
    { selected: home.selected, dailyHidden, d: race.d, v: race.v, gl: { sh: gl.shaders.length, err: gl.errors } });
   await shot(page, 'offline-V08-race');
   // 断网下上海
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   await H.step(page, 4); await page.keyboard.press('Escape');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
   await page.click('#exit');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
   await page.click('#moreTools'); await page.click('#moreModes'); await page.selectOption('#descentSelect', 'shanghai-dawn');
   const t0 = Date.now(); await page.click('#descentStart');
   await page.waitForFunction(() => window.__OD_PROBE().course === 'shanghai-dawn', null, { timeout: 8000 });
   const switchMs = Date.now() - t0;
   await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let q = await H.probe(page);
   if (q.phase === 'count') { await H.step(page, 4); q = await H.probe(page); }
   await H.step(page, 1.5);
   const sh = await H.probe(page);
   check('断网：上海单程与远航可游玩', sh.course === 'shanghai-dawn' && sh.hero.model === 7 && sh.d > 0 && switchMs < 15000, { course: sh.course, d: sh.d, switchMs });
   check('断网流程无页面异常', env2.errors.length === 0, env2.errors);
  } finally { await env2.ctx.close(); }
 }
 // file:// 本地入口 + L07
 {
  const env3 = await H.newPage(browser, { viewport: { width: 375, height: 667 }, loggedIn: false, fileUrl: true, sdk: false });
  const { page } = env3;
  try {
   const proto = await H.ui(page, () => location.protocol);
   await selectViaGarage(page, 6);
   const home = await H.probe(page);
   const t0 = Date.now();
   await page.click('#moreTools'); await page.click('#moreModes'); await page.selectOption('#descentSelect', 'shanghai-dawn');
   await page.click('#descentStart');
   await page.waitForFunction(() => window.__OD_PROBE().course === 'shanghai-dawn', null, { timeout: 8000 });
   const switchMs = Date.now() - t0;
   await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let p = await H.probe(page);
   if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
   await H.step(page, 1.5);
   const race = await H.probe(page);
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
   await page.waitForTimeout(280);
   const gl = await H.glStatus(page);
   check('file:// 本地入口：L07 选车与上海可从本地打开游玩', proto === 'file:' && home.selected === 6 && race.course === 'shanghai-dawn' && race.hero.model === 6 &&
    race.d > 0 && race.lineup.length === 6 && gl.shaders.length > 0 && gl.shaders.every(s => s.ok) && gl.contextLost === 0, { proto, switchMs, selected: home.selected, d: race.d, gl: { sh: gl.shaders.length, programs: gl.programs.length, lost: gl.contextLost } });
   await shot(page, 'file-L07-shanghai');
   check('file:// 流程无页面异常', env3.errors.length === 0, env3.errors);
  } finally { await env3.ctx.close(); }
 }
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；合成账号/隔离存储/内存 SDK');
  const combos = [
   [VIEWS[0], false, 6], [VIEWS[0], true, 7],
   [VIEWS[1], false, 7], [VIEWS[1], true, 6],
   [VIEWS[2], false, 6], [VIEWS[2], true, 7],
  ];
  for (const [v, loggedIn, model] of combos) await flow(browser, v, loggedIn, model);
  await mapsAndOffline(browser);
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation (not physical phone); real DOM clicks/keyboard for start/pause/resume/restart/finish panel; finish crossing accelerated by test-only seek near line then real game physics update; screenshot/frames full render',
  results, screenshots };
 fs.writeFileSync(path.join(EV, 'race.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'race.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\n`);
 console.log(`RACE ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s) shots=${screenshots.length}`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
