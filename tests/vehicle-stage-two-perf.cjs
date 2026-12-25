// 第二阶段补充性能观测：三视口新车实际渲染回调耗时（SwiftShader 软件渲染，非真实 GPU）。
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./vehicle-stage-two-harness.cjs');
const EV = path.join(H.ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/race');
const results = [];
const check = (name, ok, detail = {}) => {
 results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
 if (!ok) console.log('FAIL', name, JSON.stringify(detail).slice(0, 800));
};
const perfs = {};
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
async function measureRace(browser, key, viewport, model, mapChoice) {
 const tag = `${key}/${model === 6 ? '流岚' : '远航'}/${mapChoice || 'port'}`;
 const env = await H.newPage(browser, { viewport, loggedIn: false });
 const { page } = env;
 try {
  await selectViaGarage(page, model);
  let switchMs = 0;
  if (mapChoice) {
   await page.click('#moreTools'); await page.click('#moreModes');
   await page.selectOption('#descentSelect', mapChoice);
   const t0 = Date.now(); await page.click('#descentStart');
   await page.waitForFunction(id => window.__OD_PROBE().course === id, mapChoice, { timeout: 10000 });
   switchMs = Date.now() - t0;
  } else await page.click('#start');
  await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  let p = await H.probe(page);
  if (p.phase === 'count') p = await H.step(page, 4);
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = false; return true; });
  await H.startFrames(page, true);
  await page.waitForFunction(n => window.__TRACE__.work.length >= n, viewport.width >= 900 ? 3 : 4, { timeout: 12000 }).catch(() => {});
  await H.startFrames(page, false);
  const f = await H.frameStats(page);
  const gl = await H.glStatus(page);
  perfs[tag] = { viewport, model, mapChoice: mapChoice || 'port', switchMs, frames: f,
   shaders: gl.shaders.length, programs: gl.programs.length, contextLost: gl.contextLost, errors: gl.errors };
  check(`性能 ${tag} 实际渲染工作耗时已采集`, f.workN >= 1 && f.workMedian > 0 && gl.shaders.every(s => s.ok) && gl.programs.every(x => x.ok) && gl.contextLost === 0,
   { workN: f.workN, workMedian: f.workMedian, workP95: f.workP95, switchMs, shaders: gl.shaders.length, programs: gl.programs.length, lost: gl.contextLost });
  check(`性能 ${tag} 无页面异常`, env.errors.length === 0, env.errors);
 } finally { await env.ctx.close(); }
}
(async () => {
 const t0 = Date.now();
 const browser = await H.launch();
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）');
  await measureRace(browser, 'p375', { width: 375, height: 667 }, 6, null);
  await measureRace(browser, 'l667', { width: 667, height: 375 }, 7, null);
  await measureRace(browser, 'pc', { width: 1280, height: 800 }, 6, null);
  await measureRace(browser, 'p375', { width: 375, height: 667 }, 6, 'shanghai-dawn');
  await measureRace(browser, 'p375', { width: 375, height: 667 }, 7, 'mist-descent');
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation; frame work = performance.now around rAF game loop callback (update+GL commands) during live race; non-physical phone GPU; software rendering',
  perf: perfs, results };
 fs.writeFileSync(path.join(EV, 'perf.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'perf.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\nPERF ${JSON.stringify(perfs)}\n`);
 console.log(`PERF ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s)`);
 process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
