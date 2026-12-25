// 第二阶段赛车升级：锦标赛续赛、新车记分保存、冠军领奖画面车号（07/08/77/99）与刷新持久化。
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
const GARAGE_KEY = 'nightshift-garage-v1', CAREER_KEY = 'nightshift-career-v1', CUP3 = 'nightshift-cup-v1-3';
const twoRounds = () => [0, 1].map((i) => ({ order: [0, 1, 2, 3, 4, 5], time: 30.5 - i * .3, car: 0, paint: 0, flame: 0, number: 0 }));

async function scenario(browser, cfg) {
 const { tag, model, number, owned, paint, flame, reloadCheck } = cfg;
 const numbers = [0, 1, 2, 3, 4, 5, 8, 9]; numbers[model] = number;
 const custom = Array.from({ length: 8 }, () => [0, 0]); custom[model] = [paint, flame];
 const cupSeed = { size: 3, start: 0, level: 1, rounds: twoRounds() };
 const env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: model, numbers, custom }),
  [CAREER_KEY]: JSON.stringify({ owned }),
  [CUP3]: JSON.stringify(cupSeed),
 } });
 const { page } = env;
 try {
  await page.waitForFunction(() => document.getElementById('cupButton').title.includes('继续赛程'), null, { timeout: 6000 }).catch(() => {});
  const btnTitle = await H.ui(page, () => document.getElementById('cupButton').title);
  check(`${tag} 首页锦标赛显示可续赛`, btnTitle.includes('继续赛程'), { btnTitle });
  await page.click('#cupButton');
  await page.waitForFunction(() => document.getElementById('series').open, null, { timeout: 5000 });
  const series = await H.ui(page, () => ({
   title: document.getElementById('cupTitle').textContent, info: document.getElementById('cupInfo').textContent,
   race: document.getElementById('cupRace').textContent, winnerHidden: document.getElementById('winner').hidden,
   mine: document.getElementById('scores').textContent, routes: document.getElementById('cupRoute').textContent,
  }));
  check(`${tag} 续赛面板显示第 2 站完成与下一站`, series.title.includes('第 2 站完成') && series.winnerHidden === true &&
   /下一站/.test(series.race) && series.info.includes('极光冰原'), series);
  if (reloadCheck) await shot(page, `cup-continue-${tag}`);
  await page.click('#cupRace');
  await page.waitForFunction(() => ['count', 'race'].includes(window.__OD_PROBE().phase), null, { timeout: 8000 });
  await H.ui(page, () => { window.__OD_LOOP_PAUSED__ = true; return true; });
  let p = await H.probe(page);
  if (p.phase === 'count') p = await H.step(page, 4);
  const lineup = p.lineup.map(c => c.model);
  check(`${tag} 续赛第 3 站使用第 5 张图并保持所选新车`, p.cup && p.cup.size === 3 && p.cup.rounds.length === 2 && p.course === 'orbit' &&
   p.hero.model === model && p.hero.setupRole === p.setups[model].role && lineup.join(',') === `${model},1,2,3,4,5`, { cup: p.cup && { size: p.cup.size, rounds: p.cup.rounds.length }, course: p.course, hero: p.hero, lineup });
  // 冲线
  await H.ui(page, d => window.__OD_SEEK(d, 0, 85), p.L * p.LAPS - 8);
  await H.step(page, 0.4);
  await page.waitForFunction(() => window.__OD_PROBE().phase === 'finish', null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(150);
  const fin = await H.probe(page);
  const dom = await H.ui(page, () => ({
   seriesOpen: document.getElementById('series').open, winnerHidden: document.getElementById('winner').hidden,
   champion: document.getElementById('champion').textContent, title: document.getElementById('cupTitle').textContent,
   cupRace: document.getElementById('cupRace').textContent, celebrating: document.getElementById('app').classList.contains('celebrating'),
   scores: document.getElementById('scores').textContent,
  }));
  const savedCup = JSON.parse(await H.ui(page, k => localStorage.getItem(k), CUP3));
  const last = savedCup.rounds[savedCup.rounds.length - 1];
  const fleetName = p.fleet[model].name;
  check(`${tag} 完赛结算保存第 3 站新车/车号/涂装`, savedCup.rounds.length === 3 && last.car === model && last.number === number &&
   last.paint === paint && last.flame === flame && savedCup.size === 3, { last, len: savedCup.rounds.length });
  check(`${tag} 冠军领奖画面显示新车与冠军`, fin.phase === 'finish' && fin.cup && fin.cup.rounds.length === 3 &&
   dom.seriesOpen && !dom.winnerHidden && dom.champion.includes('总冠军') && dom.champion.includes(fleetName) &&
   dom.celebrating && dom.cupRace.includes('新一届') && dom.title.includes('赛季结束'),
   { phase: fin.phase, prize: fin.prize, dom, champion: dom.champion });
  check(`${tag} 领奖视图 prizView 使用保存的车号`, fin.prize && fin.prize.model === model && fin.prize.number === number, fin.prize);
  // 在暂停 rAF 下手动渲染领奖视图并核对车号纹理行
  await H.clearGl(page);
  await H.ui(page, () => window.__OD_RENDER());
  await page.waitForTimeout(80);
  const gl = await H.glStatus(page);
  const rows = [...new Set(gl.modelRows)].sort((a, b) => a - b);
  check(`${tag} 领奖画面实际渲染车号纹理行匹配（不串号）`, rows.length === 1 && rows[0] === number && gl.shaders.every(s => s.ok) && gl.contextLost === 0, { rows, expected: number, shaders: gl.shaders.length });
  await shot(page, `cup-prize-${tag}`);
  check(`${tag} 全程无页面异常`, env.errors.length === 0, env.errors);
  if (reloadCheck) {
   // 退出并刷新，再从锦标赛入口查看已完赛冠军展示
   await page.click('#cupQuit');
   await page.waitForFunction(() => window.__OD_PROBE().phase === 'home', null, { timeout: 5000 });
   await page.reload({ waitUntil: 'domcontentloaded' });
   await page.waitForFunction(() => !document.getElementById('start').hidden && !!window.__OD_PROBE, null, { timeout: 15000 });
   await page.waitForFunction(() => document.getElementById('cupButton').title.includes('锦标赛'), null, { timeout: 5000 }).catch(() => {});
   await page.click('#cupButton');
   await page.waitForFunction(() => document.getElementById('series').open, null, { timeout: 5000 });
   await page.waitForTimeout(180);
   const after = await H.ui(page, () => ({ championHidden: document.getElementById('winner').hidden, champion: document.getElementById('champion').textContent,
    title: document.getElementById('cupTitle').textContent, cupOpen: document.getElementById('series').open }));
   const pr = await H.probe(page);
   check(`${tag} 刷新后仍保留冠军展示与新车车号`, !after.championHidden && after.champion.includes(fleetName) && after.title.includes('赛季结束') &&
    pr.prize && pr.prize.model === model && pr.prize.number === number, { after, prize: pr.prize });
   await H.clearGl(page); await H.ui(page, () => window.__OD_RENDER()); await page.waitForTimeout(80);
   const gl2 = await H.glStatus(page);
   const rows2 = [...new Set(gl2.modelRows)].sort((a, b) => a - b);
   check(`${tag} 刷新后领奖渲染车号仍正确`, rows2.length === 1 && rows2[0] === number, { rows: rows2 });
   await shot(page, `cup-prize-${tag}-reload`);
  }
 } finally { await env.ctx.close(); }
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；合成存档/隔离存储');
  await scenario(browser, { tag: 'L07-07', model: 6, number: 8, owned: [], paint: 3, flame: 2, reloadCheck: true });
  await scenario(browser, { tag: 'V08-08', model: 7, number: 9, owned: [], paint: 5, flame: 4 });
  await scenario(browser, { tag: 'L07-77', model: 6, number: 6, owned: ['no77'], paint: 1, flame: 5 });
  await scenario(browser, { tag: 'V08-99', model: 7, number: 7, owned: ['no99'], paint: 6, flame: 1 });
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation; synthetic localStorage/in-memory cup saves; cup round 3 crossing accelerated via test-only seek near finish then real physics update; screenshot/GL uniform observation', results, screenshots };
 fs.writeFileSync(path.join(EV, 'cup.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'cup.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\n`);
 console.log(`CUP ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s) shots=${screenshots.length}`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
