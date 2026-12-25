// 第二阶段赛车升级：合成旧档兼容、77/99 权限、新车保存/刷新/合成快照恢复与车号映射。
// 隔离上下文 localStorage + 内存 SDK；不接触真实账号 10007 的云端存档，不写线上。
'use strict';
const fs = require('fs'), path = require('path');
const H = require('./vehicle-stage-two-harness.cjs');
const EV = path.join(H.ROOT, 'docs/superpowers/evidence/vehicle-upgrade-stage-two/data');
fs.mkdirSync(EV, { recursive: true });
const results = [];
const check = (name, ok, detail = {}) => {
 results.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
 if (!ok) console.log('FAIL', name, JSON.stringify(detail).slice(0, 900));
};
const GARAGE_KEY = 'nightshift-garage-v1', CAREER_KEY = 'nightshift-career-v1';
const VIEW = { width: 375, height: 667 };
const waitReady = page => page.waitForFunction(() => !document.getElementById('start').hidden && !!window.__OD_PROBE, null, { timeout: 20000 });
const openGarage = async page => { await page.click('#garageButton'); await page.waitForFunction(() => !document.getElementById('garage').hidden); };
const gotoModel = async (page, idx) => {
 let guard = 0;
 while ((await H.probe(page)).garage.model !== idx && guard++ < 10) {
   const cur = (await H.probe(page)).garage.model;
   await page.click('#nextCar');
   await page.waitForFunction(m => window.__OD_PROBE().garage.model === m, (cur + 1) % 8, { timeout: 5000 });
 }
 return H.probe(page);
};
const renderAndGl = async page => {
 await H.clearGl(page);
 await H.ui(page, () => window.__OD_RENDER());
 await page.waitForTimeout(60);
 const gl = await H.glStatus(page);
 return { gl, rows: [...new Set(gl.modelRows)] };
};

async function legacyCompat(browser) {
 let r;
 let env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 5, numbers: [6, 7, 2, 3, 4, 5], custom: [[1, 2], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]] }),
  [CAREER_KEY]: JSON.stringify({ owned: [] }),
 } });
 let { page, errors } = env;
 try {
  const p = await H.probe(page);
  check('旧档兼容/未购 77/99：选中与旧车号回退', p.selected === 5 && p.numbers.join(',') === '0,1,2,3,4,5,8,9' &&
    p.custom[0].join(',') === '1,2' && p.custom.length === 8 && p.custom[6].join(',') === '0,0' && p.custom[7].join(',') === '0,0',
    { selected: p.selected, numbers: p.numbers, custom: p.custom });
  await openGarage(page);
  await gotoModel(page, 5);
  let r = await renderAndGl(page);
  check('旧档兼容：第六辆仍为 Z06 且使用车号 06', r.rows.length > 0 && r.rows.every(x => x === 5) && await page.locator('#modelCode').textContent() === 'Z06', { rows: r.rows });
  await gotoModel(page, 0);
  const customShown = await H.ui(page, () => ({ paint: [...document.querySelectorAll('#paintList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
   flame: [...document.querySelectorAll('#flameList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true') }));
  check('旧档兼容：模型 0 保留旧配色 [1,2]', customShown.paint === 1 && customShown.flame === 2, customShown);
  check('旧档兼容：未拥有特殊涂装/尾焰保持隐藏', await H.ui(page, () => [...document.querySelectorAll('#paintList button')][7].hidden && [...document.querySelectorAll('#flameList button')][6].hidden), {});
  check('旧档兼容：无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }

 // 已购 77/99 + 合法特殊配色/尾焰保留
 env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 2, numbers: [6, 7, 2, 3, 4, 5], custom: [[7, 6], [1, 0], [0, 0], [0, 0], [0, 0], [0, 0]] }),
  [CAREER_KEY]: JSON.stringify({ xp: 500, credits: 999, races: 6, wins: 2, owned: ['no77', 'no99', 'jade', 'sun'] }),
 } });
 ({ page, errors } = env);
 try {
  const p = await H.probe(page);
  check('已购 77/99 旧档：旧六车车号与特殊配色保留', p.selected === 2 && p.numbers.join(',') === '6,7,2,3,4,5,8,9' &&
    p.custom[0].join(',') === '7,6' && p.custom[1].join(',') === '1,0', { selected: p.selected, numbers: p.numbers, custom: p.custom });
  await openGarage(page);
  await gotoModel(page, 0);
  const vis = await H.ui(page, () => ({
   raceHidden: document.getElementById('raceNumber').hidden, raceText: document.getElementById('raceNumber').textContent,
   paint7Hidden: [...document.querySelectorAll('#paintList button')][7].hidden,
   flame6Hidden: [...document.querySelectorAll('#flameList button')][6].hidden,
   paintPressed: [...document.querySelectorAll('#paintList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
   flamePressed: [...document.querySelectorAll('#flameList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
  }));
  check('已购 77/99：车库显示 77、特殊涂装/尾焰可选', !vis.raceHidden && vis.raceText.includes('车号 77') && !vis.paint7Hidden && !vis.flame6Hidden && vis.paintPressed === 7 && vis.flamePressed === 6, vis);
  r = await renderAndGl(page);
  check('已购 77：模型 0 渲染车号纹理行 6', r.rows.length > 0 && r.rows.every(x => x === 6), { rows: r.rows });
  await page.click('#paintList button:nth-child(8)');
  await page.click('#flameList button:nth-child(7)');
  await page.click('#useCar');
  await page.waitForFunction(() => document.getElementById('garage').hidden);
  const saved = JSON.parse(await H.ui(page, () => localStorage.getItem('nightshift-garage-v1')));
  check('已购特殊外观保存到合成存档', saved.selected === 0 && saved.numbers[0] === 6 && saved.custom[0].join(',') === '7,6' && saved.custom.length === 8, saved);
  check('已购旧档/保存无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }

 // 旧档无新车项/损坏值/不同长度
 env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 99, numbers: ['x', -1, 999, 3, null], custom: [[99, 99], [1, -1], [0, 0]] }),
  [CAREER_KEY]: JSON.stringify({ owned: [] }),
 } });
 ({ page, errors } = env);
 try {
  const p = await H.probe(page);
  check('损坏旧档：选中回退 0，非法车号/配色回退默认', p.selected === 0 && p.numbers.join(',') === '0,1,2,3,4,5,8,9' &&
    p.custom.every(x => x.join(',') === '0,0') && p.phase === 'home', { selected: p.selected, numbers: p.numbers, custom: p.custom });
  await openGarage(page);
  await gotoModel(page, 6);
  r = await renderAndGl(page);
  check('损坏旧档后新车型仍正常选中且使用默认 07 行 8', r.rows.length > 0 && r.rows.every(x => x === 8), { rows: r.rows });
  check('损坏旧档无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }

 // 旧档已有新车型项但无权限：新车型 6/7 归零为默认 8/9
 env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 6, numbers: [0, 1, 2, 3, 4, 5, 6, 7], custom: [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [1, 1], [2, 2]] }),
  [CAREER_KEY]: JSON.stringify({ owned: [] }),
 } });
 ({ page, errors } = env);
 try {
  const p = await H.probe(page);
  check('未购 77/99 存档中的新车特殊号回落为 07/08，旧车不受影响', p.numbers.join(',') === '0,1,2,3,4,5,8,9' && p.selected === 6 && p.custom[6].join(',') === '1,1' && p.custom[7].join(',') === '2,2',
    { numbers: p.numbers, selected: p.selected, custom: p.custom });
  await openGarage(page);
  const ui = await H.ui(page, () => ({ name: document.getElementById('modelName').textContent, raceHidden: document.getElementById('raceNumber').hidden }));
  check('未购 77/99：流岚仍默认 07 且不显示切换按钮', ui.name === '流岚' && ui.raceHidden === true, ui);
  r = await renderAndGl(page);
  check('未购 77/99：流岚渲染行 8', r.rows.length > 0 && r.rows.every(x => x === 8), { rows: r.rows });
  check('无权限新档无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }
}

async function numberEntitlements(browser) {
 // 仅拥有 77
 let env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [CAREER_KEY]: JSON.stringify({ owned: ['no77'] }),
 } });
 let { page, errors } = env;
 try {
  await openGarage(page);
  const expect = async (model, expOptions) => {
   await gotoModel(page, model);
   const p = await H.probe(page);
   return { p, ok: p.garage.options.join(',') === expOptions.join(','), options: p.garage.options, number: p.garage.number };
  };
  let e = await expect(0, [0, 6]);
  check('仅购 77：模型 0 可用 [01,77]', e.ok, e);
  e = await expect(6, [6, 8]);
  check('仅购 77：流岚可用 [77,07] 默认 07', e.ok && e.p.garage.number === 8, e);
  e = await expect(7, [6, 9]);
  check('仅购 77：远航可用 [77,08] 默认 08', e.ok && e.p.garage.number === 9, e);
  // 流岚点击车号循环验证 77/07，不出现 99
  await gotoModel(page, 6);
  const seen = [];
  for (let k = 0; k < 3; k++) {
   const txt = await page.locator('#raceNumber').textContent();
   const p = await H.probe(page);
   seen.push({ text: txt, number: p.garage.number, decal: p.decalNumbers[p.garage.number] });
   await page.click('#raceNumber');
   await page.waitForTimeout(80);
  }
  const r = await renderAndGl(page);
  const pNow = await H.probe(page);
  check('仅购 77：流岚车号循环只含 77/07 且渲染跟随', seen.every(s => s.number === 6 || s.number === 8) &&
    seen.some(s => s.decal === '77') && seen.some(s => s.decal === '07') && seen.every(s => /^车号 (77|07) ⇄$/.test(s.text)) &&
    r.rows.length > 0 && r.rows.every(x => x === pNow.garage.number),
    { seen, rows: r.rows, now: pNow.garage.number });
  check('仅购 77 无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }

 // 同时拥有 77/99
 env = await H.newPage(browser, { viewport: VIEW, loggedIn: false, seedSave: {
  [GARAGE_KEY]: JSON.stringify({ selected: 6, numbers: [6, 7, 2, 3, 4, 5, 8, 9], custom: [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [3, 2], [5, 4]] }),
  [CAREER_KEY]: JSON.stringify({ owned: ['no77', 'no99'] }),
 } });
 ({ page, errors } = env);
 try {
  const p = await H.probe(page);
  check('已购 77/99 新档：旧车号 6/7 与新车 8/9 同时保留', p.numbers.join(',') === '6,7,2,3,4,5,8,9' && p.custom[6].join(',') === '3,2' && p.custom[7].join(',') === '5,4', { numbers: p.numbers, custom: p.custom });
  await openGarage(page);
  const cycle = async (model, presses) => {
   await gotoModel(page, model);
   const out = [];
   for (let k = 0; k < presses; k++) {
    const p = await H.probe(page);
    const txt = await page.locator('#raceNumber').textContent();
    const r = await renderAndGl(page);
    out.push({ number: p.garage.number, decal: p.decalNumbers[p.garage.number], text: txt, rows: r.rows });
    await page.click('#raceNumber');
    await page.waitForTimeout(80);
   }
   return out;
  };
  const old0 = await cycle(0, 3);
  check('已购 77/99：旧车模型 0 循环 77/99/01 且渲染行 6/7/0 对应无串号',
   old0.map(x => x.decal).join(',') === '77,99,01' && old0.every(x => x.rows.length > 0 && x.rows.every(r => r === x.number)), old0);
  const l07 = await cycle(6, 3);
  check('已购 77/99：流岚循环 07/77/99 且渲染行 8/6/7 与文字一致',
   l07.map(x => x.decal).join(',') === '07,77,99' && l07.every(x => x.rows.length > 0 && x.rows.every(r => r === x.number)) &&
   l07.every(x => x.text === '车号 ' + x.decal + ' ⇄'), l07);
  const v08 = await cycle(7, 3);
  check('已购 77/99：远航循环 08/77/99 且渲染行 9/6/7 与文字一致',
   v08.map(x => x.decal).join(',') === '08,77,99' && v08.every(x => x.rows.length > 0 && x.rows.every(r => r === x.number)) &&
   v08.every(x => x.text === '车号 ' + x.decal + ' ⇄'), v08);
  check('已购 77/99 循环无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }
}

async function persistence(browser, loggedIn, model) {
 const tag = `保存/刷新/快照 ${loggedIn ? '登录' : '未登录'}-${model === 6 ? 'L07流岚' : 'V08远航'}`;
 const env = await H.newPage(browser, { viewport: VIEW, loggedIn });
 let { page, errors } = env;
 try {
  await openGarage(page);
  await gotoModel(page, model);
  const paintIdx = model === 6 ? 3 : 5, flameIdx = model === 6 ? 2 : 4;
  await page.click(`#paintList button:nth-child(${paintIdx + 1})`);
  await page.click(`#flameList button:nth-child(${flameIdx + 1})`);
  await page.click('#previews button:nth-child(4)');
  const before = await H.probe(page);
  const glBefore = await renderAndGl(page);
  check(tag + ' 选车/涂装/尾焰/预览生效', before.garage.model === model && before.garage.pair.join(',') === `${paintIdx},${flameIdx}` &&
   before.garage.number === (model === 6 ? 8 : 9) && before.garage.mode === 3 &&
   glBefore.rows.length > 0 && glBefore.rows.every(x => x === (model === 6 ? 8 : 9)),
   { garage: before.garage, rows: glBefore.rows });
  await page.click('#useCar');
  await page.waitForFunction(() => document.getElementById('garage').hidden);
  const savedRaw = await H.ui(page, () => localStorage.getItem('nightshift-garage-v1'));
  const saved = JSON.parse(savedRaw);
  check(tag + ' 选用后写入合成 localStorage', saved.selected === model && saved.numbers[model] === (model === 6 ? 8 : 9) &&
   saved.custom[model].join(',') === `${paintIdx},${flameIdx}` && saved.numbers.length === 8 && saved.custom.length === 8 &&
   saved.numbers.slice(0, 6).join(',') === '0,1,2,3,4,5', saved);
  // 刷新
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const reloaded = await H.probe(page);
  check(tag + ' 刷新后保持选中与涂装', reloaded.selected === model && reloaded.numbers[model] === (model === 6 ? 8 : 9) &&
   reloaded.custom[model].join(',') === `${paintIdx},${flameIdx}`, { selected: reloaded.selected, numbers: reloaded.numbers, custom: reloaded.custom });
  await openGarage(page);
  const glAfter = await renderAndGl(page);
  const garageUI = await H.ui(page, () => ({
   code: document.getElementById('modelCode').textContent, name: document.getElementById('modelName').textContent,
   paint: [...document.querySelectorAll('#paintList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
   flame: [...document.querySelectorAll('#flameList button')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
  }));
  check(tag + ' 刷新后车库显示正确车型/涂装/车号渲染', garageUI.code === (model === 6 ? 'L07' : 'V08') &&
   garageUI.paint === paintIdx && garageUI.flame === flameIdx && glAfter.rows.length > 0 && glAfter.rows.every(x => x === (model === 6 ? 8 : 9)),
   { garageUI, rows: glAfter.rows });
  // 导出合成存档（只含 nightshift- 键，排除会话/测试标记），新上下文恢复
  const snapshot = await H.ui(page, () => {
   const out = {};
   for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('nightshift-') && !['nightshift-account-session', 'nightshift-account-profile'].includes(k)) out[k] = localStorage.getItem(k);
   }
   return out;
  });
  check(tag + ' 合成快照包含车库键', typeof snapshot[GARAGE_KEY] === 'string' && JSON.parse(snapshot[GARAGE_KEY]).selected === model, Object.keys(snapshot));
  const env2 = await H.newPage(browser, { viewport: VIEW, loggedIn, seedSave: snapshot });
  try {
   const restored = await H.probe(env2.page);
   check(tag + ' 新上下文从合成快照恢复', restored.selected === model && restored.numbers[model] === (model === 6 ? 8 : 9) &&
    restored.custom[model].join(',') === `${paintIdx},${flameIdx}`, { selected: restored.selected, numbers: restored.numbers, custom: restored.custom[model] });
   await openGarage(env2.page);
   const glRestore = await renderAndGl(env2.page);
   check(tag + ' 恢复后车库渲染车号正确', glRestore.rows.length > 0 && glRestore.rows.every(x => x === (model === 6 ? 8 : 9)), { rows: glRestore.rows });
   check(tag + ' 恢复上下文无页面异常', env2.errors.length === 0, env2.errors);
  } finally { await env2.ctx.close(); }
  check(tag + ' 无页面异常', errors.length === 0, errors);
 } finally { await env.ctx.close(); }
}

async function main() {
 const t0 = Date.now();
 const browser = await H.launch();
 try {
  console.log('环境: 桌面 Chrome ' + await browser.version() + ' headless + SwiftShader WebGL2 视口模拟（非实体手机）；隔离存储/内存 SDK');
  await legacyCompat(browser);
  await numberEntitlements(browser);
  for (const loggedIn of [false, true]) for (const model of [6, 7]) await persistence(browser, loggedIn, model);
 } finally { await browser.close(); }
 const passed = results.filter(r => r.ok).length;
 const report = { passed, total: results.length, failed: results.length - passed, elapsedMs: Date.now() - t0,
  method: 'desktop Chrome headless + SwiftShader WebGL2 viewport simulation; synthetic localStorage and in-memory SDK; no cloud writes',
  results };
 fs.writeFileSync(path.join(EV, 'data.json'), JSON.stringify(report, null, 2));
 fs.writeFileSync(path.join(EV, 'data.log'), results.map(r => (r.ok ? 'OK   ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + r.detail)).join('\n') + `\n\nSUMMARY ${passed}/${results.length}, ${(report.elapsedMs / 1000).toFixed(1)}s\n`);
 console.log(`DATA ${passed}/${results.length} (${(report.elapsedMs / 1000).toFixed(1)}s)`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
