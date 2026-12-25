// 第二阶段赛车升级：受控直道性能对比、Audio 振荡器音色、单圈计时/旧影子/每日挑战基准物理。
// 桌面 Chrome 模拟视口（非实体手机）；合成账号/隔离存储/内存 SDK；不提交成绩、不写线上。
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./vehicle-stage-two-harness.cjs');
const EV = path.join(H.ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/race');
fs.mkdirSync(EV, { recursive: true });
const results = [];
const check = (name, ok, detail = {}) => {
 results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
 if (!ok) console.log('FAIL', name, JSON.stringify(detail).slice(0, 1000));
};
const VIEW = { width: 375, height: 667 };
const GARAGE_KEY = 'nightshift-garage-v1', CAREER_KEY = 'nightshift-career-v1';
const defaultNumbers = [0, 1, 2, 3, 4, 5, 8, 9];
const defaultCustom = Array.from({ length: 8 }, () => [0, 0]);
const seedFor = (model, extra = {}) => ({
 [GARAGE_KEY]: JSON.stringify({ selected: model, numbers: defaultNumbers, custom: defaultCustom, ...extra.garage }),
 ...(extra.career ? { [CAREER_KEY]: JSON.stringify(extra.career) } : {}),
 ...extra.extraKeys,
});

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
async function startRaceWithModel(page, model, trial = false) {
 await selectViaGarage(page, model);
 await page.click(trial ? '#trial' : '#start');
 await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
 await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
 let p = await H.probe(page);
 if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
 return p;
}

async function bench(browser) {
 const data = {};
 for (const model of [0, 6, 7]) {
  const env = await H.newPage(browser, { viewport: VIEW, loggedIn: false });
  const { page } = env;
  try {
   const p = await startRaceWithModel(page, model, false);
   const gl = await H.glStatus(page);
   await H.ui(page, () => window.__OD_SEEK(0, 0, 0));
   const samples = await H.ui(page, () => window.__OD_BENCH__(10));
   const role = p.hero.setupRole;
   data[model] = { role, ratings: p.setups[model].ratings, samples };
   check(`直道性能 model${model}（${p.fleet[model].code}）受控测试完成`, p.hero.model === model && samples.length === 7 && gl.shaders.every(s => s.ok) && gl.contextLost === 0,
    { role, ratings: p.setups[model].ratings, samples, gl: { shaders: gl.shaders.length, programs: gl.programs.length } });
   check(`直道性能 model${model} 无页面异常`, env.errors.length === 0, env.errors);
  } finally { await env.ctx.close(); }
 }
 const v = (model, t) => data[model].samples.find(x => Math.abs(x.t - t) < 1e-6).v;
 check('流岚加速快于远航（0.5s/1s），远航极速高于流岚（10s）',
  v(6, 0.5) > v(7, 0.5) && v(6, 1) > v(7, 1) && v(7, 10) > v(6, 10) &&
  v(6, 1) > v(0, 1) && v(7, 10) > v(0, 10), {
   at05: [v(0, .5), v(6, .5), v(7, .5)], at1: [v(0, 1), v(6, 1), v(7, 1)],
   at4: [v(0, 4), v(6, 4), v(7, 4)], at10: [v(0, 10), v(6, 10), v(7, 10)], data });
 return data;
}

async function audio(browser) {
 const out = {};
 for (const model of [0, 6, 7]) {
  const env = await H.newPage(browser, { viewport: VIEW, loggedIn: false });
  const { page } = env;
  try {
   if (!(await page.locator('#sound').isVisible())) await page.click('#moreTools');
   await page.click('#sound');
   await page.waitForFunction(() => document.getElementById('sound').getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
   await page.click('#moreTools').catch(() => {});
   await page.click('#garageButton');
   await page.waitForFunction(() => !document.getElementById('garage').hidden);
   let guard = 0;
   while ((await H.probe(page)).garage.model !== model && guard++ < 10) {
    const cur = (await H.probe(page)).garage.model;
    await page.click('#nextCar');
    await page.waitForFunction(m => window.__OD_PROBE().garage.model === m, (cur + 1) % 8, { timeout: 5000 });
   }
   await page.waitForTimeout(700);
   const garageAudio = await H.audioProbe(page);
   const expectIdle = [44, 56, 49, 32, 62, 38, 53, 40][model] * 2;
   const activeGarage = garageAudio.oscs.filter(o => o.active && !o.stopped);
   out[model] = { expectIdle, garageActive: activeGarage, maxActiveGarage: garageAudio.maxActive };
   check(`音频 model${model} 车库怠速振荡器频率 ${expectIdle}Hz`, activeGarage.some(o => o.type === 'triangle' && Math.abs(o.freq - expectIdle) <= 6),
    { expectIdle, activeGarage, maxActive: garageAudio.maxActive });
   await page.click('#useCar');
   await page.waitForFunction(() => document.getElementById('garage').hidden);
   await page.click('#start');
   await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let p = await H.probe(page);
   if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
   await page.waitForTimeout(900);
   const raceP = await H.probe(page);
   const raceAudio = await H.audioProbe(page);
   const activeRace = raceAudio.oscs.filter(o => o.active && !o.stopped);
   const waves = { 0: ['triangle', 'sawtooth', 2.018], 6: ['triangle', 'sine', 2.36], 7: ['triangle', 'sawtooth', 1.74] }[model];
   const [coreWave, rotorWave, ratio] = waves;
   const rotors = activeRace.filter(o => o.type === rotorWave);
   let pair = null;
   for (const rotor of rotors) for (const core of activeRace.filter(o => o.type === coreWave)) {
    if (!pair && core.freq > 5 && rotor.freq / core.freq > ratio - 0.25 && rotor.freq / core.freq < ratio + 0.35) pair = { core, rotor, ratio: +(rotor.freq / core.freq).toFixed(3) };
   }
   out[model].race = { speed: raceP.v, activeRace, pair, maxActive: raceAudio.maxActive, totalOscs: raceAudio.totalOscs };
   check(`音频 model${model} 比赛引擎 core=${coreWave}/rotor=${rotorWave} 且频率比≈${ratio}`, !!pair, { pair, activeRace, speed: raceP.v });
   check(`音频 model${model} 声源未异常叠加`, raceAudio.maxActive > 0 && raceAudio.maxActive < 200, { maxActive: raceAudio.maxActive, activeNow: raceAudio.active, edges: raceAudio.edges });
   // 退出后引擎振荡器停止，主页不残留 motor
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   await H.step(page, 1); await page.keyboard.press('Escape');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
   await page.click('#exit');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
   await page.waitForTimeout(500);
   const homeAudio = await H.audioProbe(page);
   const activeHomeOsc = homeAudio.oscs.filter(o => o.active && !o.stopped);
   out[model].homeActive = activeHomeOsc;
   check(`音频 model${model} 返回首页无引擎振荡器残留`, activeHomeOsc.length === 0 && homeAudio.active < 80, { activeHomeOsc, activeSources: homeAudio.active, maxActive: homeAudio.maxActive });
   check(`音频 model${model} 无页面异常`, env.errors.length === 0, env.errors);
  } finally { await env.ctx.close(); }
 }
 // 音色对比：流岚 106/2.36/sine，远航 80/1.74/sawtooth；与旧车不同
 check('三款车怠速/引擎波形与频率比不同', out[6].race.pair && out[7].race.pair &&
  Math.abs(out[6].race.pair.ratio - 2.36) < 0.25 && Math.abs(out[7].race.pair.ratio - 1.74) < 0.25 &&
  out[6].expectIdle === 106 && out[7].expectIdle === 80 && out[0].expectIdle === 88, out);
 return out;
}

function ghostSamples(timeSec, n = 677) {
 const a = [];
 for (let i = 0; i < n; i++) a.push([Math.round(timeSec * 1000 * i / (n - 1)), 0, 0, 0]);
 return JSON.stringify({ time: timeSec, samples: a });
}

async function trialAndShadow(browser) {
 // 1) 旧影子 + 流岚默认 07：计时锁定基准物理；影子车号按车型默认 07
 const ghostTime = 28.5;
 const keyV2 = 'nightshift-trial-v2-port';
 const env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 6, numbers: defaultNumbers, custom: defaultCustom }),
  [keyV2]: ghostSamples(ghostTime),
 } });
 const { page } = env;
 try {
  const home = await H.probe(page);
  check('旧影子/流岚：载入合成最佳影子且选中流岚', home.selected === 6 && home.numbers[6] === 8 && home.course === 'port' && home.weather === 'clear', { selected: home.selected, course: home.course, weather: home.weather });
  await page.click('#trial');
  await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  let p = await H.probe(page);
  if (p.phase === 'count') { p = await H.step(page, 4); }
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
  await page.waitForTimeout(900);
  await H.clearGl(page);
  await page.waitForTimeout(280);
  const gl = await H.glStatus(page);
  const rows = [...new Set(gl.modelRows)].sort((a, b) => a - b);
  const p2 = await H.probe(page);
  check('单圈计时/流岚：使用原基准 setups[0] 且影子 28.5s 已载入', p2.trial === true && p2.hero.model === 6 && p2.hero.setupRole === p2.setups[0].role &&
   p2.trialBest && Math.abs(p2.trialBest.time - ghostTime) < 0.001 && p2.LAPS === 1 && p2.lineup.length === 1,
   { trial: p2.trial, hero: p2.hero, trialBest: p2.trialBest, lineup: p2.lineup });
  check('单圈计时/流岚：英雄与旧影子均以车号 07（行 8）绘制', rows.length === 1 && rows[0] === 8, { rows });
  // 基准物理直道样本
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  await H.ui(page, () => window.__OD_SEEK(0, 0, 0));
  const trial6 = await H.ui(page, () => window.__OD_BENCH__(4));
  check('单圈计时无页面异常', env.errors.length === 0, env.errors);
  // 退出后旧影子未被改写
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'paused', null, { timeout: 5000 });
  await page.click('#exit');
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
  const stored = await H.ui(page, k => localStorage.getItem(k), keyV2);
  check('单圈计时退出后合成旧影子记录保持原样', stored && Math.abs(JSON.parse(stored).time - ghostTime) < 0.001, { time: stored && JSON.parse(stored).time });

  // 2) 与旧基准车型 A01 的计时直道样本对比
  const env0 = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
   [GARAGE_KEY]: JSON.stringify({ selected: 0, numbers: defaultNumbers, custom: defaultCustom }),
   [keyV2]: ghostSamples(ghostTime),
  } });
  try {
   await env0.page.click('#trial');
   await env0.page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
   await H.ui(env0.page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let q = await H.probe(env0.page);
   if (q.phase === 'count') q = await H.step(env0.page, 4);
   await H.ui(env0.page, () => window.__OD_SEEK(0, 0, 0));
   const trial0 = await H.ui(env0.page, () => window.__OD_BENCH__(4));
   check('单圈计时/旧基准 A01 与新车型使用相同基准物理（直道 4s 样本一致）',
    trial0.every((s, i) => Math.abs(s.v - trial6[i].v) < 0.02 && Math.abs(s.d - trial6[i].d) < 0.1), { trial0, trial6 });
   check('单圈计时基准对照无页面异常', env0.errors.length === 0, env0.errors);
  } finally { await env0.ctx.close(); }
 } finally { await env.ctx.close(); }

 // 3) 已购 77 设置到流岚：英雄显示 77（行 6），旧影子仍按车型默认 07（行 8）
 const env2 = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 6, numbers: [0, 1, 2, 3, 4, 5, 6, 9], custom: defaultCustom }),
  [CAREER_KEY]: JSON.stringify({ owned: ['no77', 'no99'] }),
  [keyV2]: ghostSamples(ghostTime),
 } });
 try {
  const { page: p2 } = env2;
  await p2.click('#trial');
  await p2.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
  await H.ui(p2, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  let q = await H.probe(p2);
  if (q.phase === 'count') q = await H.step(p2, 4);
  await H.ui(p2, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
  await p2.waitForTimeout(900);
  await H.clearGl(p2); await p2.waitForFunction(() => window.__GL_STATUS__().modelRows.length > 0, null, { timeout: 6000 }).catch(() => {}); await p2.waitForTimeout(40);
  const gl = await H.glStatus(p2);
  const rows = [...new Set(gl.modelRows)].sort((a, b) => a - b);
  check('影子/自定义车号：流岚英雄 77（行 6），旧影子保持车型默认 07（行 8）', q.hero.model === 6 && q.numbers[6] === 6 && rows.join(',') === '6,8', { rows, number: q.numbers[6] });
  check('影子/自定义车号无页面异常', env2.errors.length === 0, env2.errors);
 } finally { await env2.ctx.close(); }
}

async function daily(browser) {
 const out = {};
 for (const model of [6, 7]) {
  const env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: seedFor(model) });
  const { page } = env;
  try {
   await page.waitForFunction(() => !document.getElementById('dailyButton').hidden, null, { timeout: 8000 });
   await page.click('#dailyButton');
   await page.waitForFunction(() => document.getElementById('daily').open && !document.getElementById('dailyStart').hidden, null, { timeout: 12000 });
   const preview = await H.ui(page, () => ({ meta: document.getElementById('dailyMeta').textContent,
    code: document.getElementById('dailyCode').textContent, pathLen: (document.getElementById('dailyRoute').getAttribute('d') || '').length,
    startHidden: document.getElementById('dailyStart').hidden }));
   check(`每日挑战/新车${model} 预览与客户端数据加载`, preview.pathLen > 100 && preview.code.includes('R1-000LFVQ') && preview.meta.includes('晴朗') && !preview.startHidden, preview);
   await page.click('#dailyStart');
   await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase) && !!window.__OD_PROBE().dailyRun, null, { timeout: 12000 });
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
   let p = await H.probe(page);
   if (p.phase === 'count') { await H.step(page, 4); p = await H.probe(page); }
   await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
   await page.waitForTimeout(450);
   await H.clearGl(page); await page.waitForFunction(() => window.__GL_STATUS__().modelRows.length > 0, null, { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(40);
   const gl = await H.glStatus(page);
   const rows = [...new Set(gl.modelRows)];
   const p2 = await H.probe(page);
   out[model] = { dailyRun: p2.dailyRun, hero: p2.hero, trial: p2.trial, rule: p2.activeTrialRule, code: p2.code, rows };
   check(`每日挑战/新车${model} 使用经典规则与基准物理`, typeof p2.dailyRun.id === 'string' && p2.dailyRun.id.length > 0 && p2.dailyRun.mapCode === 'R1-000LFVQ' && p2.dailyRun.climate === 'clear' &&
    p2.trial === true && p2.activeTrialRule === 1 && p2.hero.model === model && p2.hero.setupRole === p2.setups[0].role &&
    p2.code === 'R1-000LFVQ' && rows.length === 1 && rows[0] === (model === 6 ? 8 : 9),
    { dailyRun: p2.dailyRun, hero: p2.hero, rule: p2.activeTrialRule, code: p2.code, rows });
   check(`每日挑战/新车${model} 着色器与页面正常`, gl.shaders.every(s => s.ok) && gl.programs.every(x => x.ok) && gl.contextLost === 0 && env.errors.length === 0,
    { shaders: gl.shaders.length, programs: gl.programs.length, errors: env.errors });
   const rpcs = await H.ui(page, () => window.__SDK_RPC__.map(x => x.name));
   out[model].rpcs = [...new Set(rpcs)];
   check(`每日挑战/新车${model} 未提交成绩（仅内存只读/领证桩）`, !rpcs.includes('submit_result') && rpcs.includes('claim_entry'), { rpcs: [...new Set(rpcs)] });
  } finally { await env.ctx.close(); }
 }
 return out;
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 let benchData, audioData, dailyData;
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；隔离存储/内存 SDK');
  benchData = await bench(browser);
  audioData = await audio(browser);
  await trialAndShadow(browser);
  dailyData = await daily(browser);
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation; in-page fixed-step update bench with cleared pads/solo car; real keyboard/DOM UI for trial/daily/audio; synthetic localStorage & in-memory SDK; no online writes',
  bench: benchData, audio: audioData, daily: dailyData, results };
 fs.writeFileSync(path.join(EV, 'content.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'content.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\n`);
 console.log(`CONTENT ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s)`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
