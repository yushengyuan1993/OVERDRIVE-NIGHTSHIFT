// A4 渐进转向对比度专项浏览器复验：实际渲染色、关键舵量点、颜色切换边界连续滑动。
// 复用原 A4 浏览器验证脚本的 PROBE 与模拟 SDK；不修改、不替代原 634 项断言。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(__dirname, 'a4-progressive-browser-verify.cjs'), 'utf8');
const PROBE = SRC.match(/const PROBE = `([\s\S]*?)`;/)[1];
const fakeSdk = new Function('return ' + SRC.match(/function fakeSdk\(\) \{[\s\S]*?\n\}/)[0])();
const HTML = fs.readFileSync(path.join(ROOT, 'overdrive.html'), 'utf8')
  .replace('loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);',
    PROBE + '\nloadCourse(0);resetRace();resize();controls();window.__probeReady=1;')
  .replace("if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);",
    "window.__dailyProbe={playerKey:()=>playerKey()};\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadSdk);");
const OUT = path.join(ROOT, 'docs/superpowers/evidence/a4-progressive-steering');
fs.mkdirSync(OUT, { recursive: true });

const LEVELS = [0.25, 0.40, 0.42, 0.43, 0.44, 0.50, 0.55, 0.56, 1.00];
const VP = [
  { name: '竖屏402x776', w: 402, h: 776, touch: true, loggedIn: false },
  { name: '竖屏402x776/登录', w: 402, h: 776, touch: true, loggedIn: true },
  { name: '横屏776x402', w: 776, h: 402, touch: true, loggedIn: false },
  { name: 'PC1280x800', w: 1280, h: 800, touch: false, loggedIn: true },
];
const DARK = [16, 35, 58], BRIGHT = [102, 250, 255];
const checks = [];
function add(name, ok, detail, env) { checks.push({ env, name, ok: !!ok, detail }); }
function rgbOf(s) {
  if (Array.isArray(s)) return s.length === 3 ? s : null;
  const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(String(s || ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function lum([r, g, b]) {
  const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * f(r) + .7152 * f(g) + .0722 * f(b);
}
function contrast(bg, fg) {
  const a = rgbOf(bg), b = rgbOf(fg);
  if (!a || !b) return null;
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}
const expectedBg = strength => DARK.map((v, k) => Math.round(v * (1 - strength) + BRIGHT[k] * strength));

async function open(browser, vp) {
  const ctx = await browser.newContext({
    offline: true, hasTouch: vp.touch, isMobile: vp.touch,
    viewport: { width: vp.w, height: vp.h }, reducedMotion: 'reduce',
  });
  await ctx.addInitScript(loggedIn => {
    if (loggedIn) {
      localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'SYNTH-A4-PROG' }));
      localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10099, username: 'a4_prog_verify' }));
    }
  }, vp.loggedIn);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.hostname === 'game.invalid') return r.fulfill({ contentType: 'text/html', body: HTML });
    if (u.hostname === 'cdn.jsdelivr.net') return r.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
    return r.abort();
  });
  await page.goto('https://game.invalid/');
  await page.waitForFunction(() => window.__probeReady, { timeout: 15000 });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errs };
}
const touch = (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', {
  type, touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })),
});
const centerOf = (page, sel) => page.evaluate(s => {
  const b = document.querySelector(s).getBoundingClientRect();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}, sel);
const screenForDx = (page, dx) => page.evaluate(x => window.__probe.screenForDx(x, 0), dx);
const step = (page, n) => page.evaluate(x => window.__probe.step(x), n);
const setup = (page, o) => page.evaluate(x => window.__probe.setup(x), o);
const syncLights = page => page.evaluate(() => window.__probe.syncLights());
const readStyle = (page, btnId) => page.evaluate(id => {
  const b = document.getElementById(id), cs = getComputedStyle(b), r = b.getBoundingClientRect();
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const g = cv.getContext('2d');
  const toRgb = c => { g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
  return {
    lit: b.classList.contains('lit'), level: b.style.getPropertyValue('--steer-level'),
    ink: b.style.getPropertyValue('--steer-ink'), transitionDuration: cs.transitionDuration,
    bgCss: cs.backgroundColor, fgCss: cs.color, bg: toRgb(cs.backgroundColor), fg: toRgb(cs.color),
    rect: { w: r.width, h: r.height, area: r.width * r.height },
  };
}, btnId);
async function move(page, cdp, id, dx) {
  await touch(cdp, 'touchMove', [{ ...(await screenForDx(page, dx)), id }]);
  await page.waitForTimeout(30); // CDP touchMove → pointermove 由产品处理
}
async function startAnalog(page, cdp, dir) {
  const sign = dir === 'right' ? 1 : -1;
  await setup(page, { pos: 452, mirror: dir === 'left' });
  const c = await centerOf(page, '#' + dir), id = 11;
  await touch(cdp, 'touchStart', [{ ...c, id }]);
  await move(page, cdp, id, sign * 42);
  await move(page, cdp, id, sign * 2);
  await step(page, 8);
  const s = await page.evaluate(() => window.__probe.state());
  if (!s.pointers.some(([, p]) => p.neutral && p.analog)) throw new Error('未进入中线渐进态: ' + JSON.stringify(s.pointers));
  const box = await page.evaluate(() => window.__probe.steeringBox());
  return { id, sign, box };
}
async function settle(page, cdp, session, fraction) {
  await move(page, cdp, session.id, session.sign * fraction * (session.box.width / 2));
  await step(page, 160);
  await syncLights(page);
  return await readStyle(page, session.sign > 0 ? 'right' : 'left');
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const detail = [];
  const sweep = [];
  try {
    for (const vp of VP) {
      const env = vp.name + (vp.loggedIn ? '/登录' : '/未登录');
      const { ctx, page, cdp, errs } = await open(browser, vp);
      try {
        if (!vp.touch) {
          await setup(page, { pos: 452 });
          await page.keyboard.down('ArrowRight');
          await step(page, 30);
          await syncLights(page);
          const style = await readStyle(page, 'right');
          add(`${env} PC 按钮禁用颜色过渡`, style.transitionDuration === '0s', `transitionDuration=${style.transitionDuration}`, env);
          await page.keyboard.up('ArrowRight');
          add(`${env} 无脚本错误`, errs.length === 0, JSON.stringify(errs), env);
          continue;
        }
        for (const dir of ['right', 'left']) {
          const session = await startAnalog(page, cdp, dir);
          for (const f of LEVELS) {
            const st = await settle(page, cdp, session, f);
            const cr = contrast(st.bg, st.fg);
            const exp = expectedBg(f);
            const bgOk = st.bg.every((v, k) => Math.abs(v - exp[k]) <= 1);
            const state = await page.evaluate(() => window.__probe.state());
            const strength = dir === 'right' ? state.rightStrength : state.leftStrength;
            add(`${env} ${dir} ${(f * 100).toFixed(0)}% 图标对比度 ≥4.5:1`, cr !== null && cr >= 4.5,
              `level=${st.level} ink=${st.ink} bg=rgb(${st.bg}) fg=rgb(${st.fg}) contrast=${cr?.toFixed(2)}`, env);
            add(`${env} ${dir} ${(f * 100).toFixed(0)}% 背景无过渡残留/舵量准确`,
              bgOk && Math.abs(strength - f) < 0.02 && st.transitionDuration === '0s',
              `strength=${strength.toFixed(3)} bg=rgb(${st.bg}) expected=rgb(${exp}) transition=${st.transitionDuration}`, env);
            if (env === '竖屏402x776/未登录' && dir === 'right' && [0.42, 0.43, 0.44, 0.55, 0.56].includes(f)) {
              await page.evaluate(() => window.__probe.draw());
              await page.screenshot({ path: path.join(OUT, `contrast-${Math.round(f * 100)}-${env}.png`) });
            }
            detail.push({ env, dir, fraction: f, strength, level: st.level, ink: st.ink, bg: st.bg, fg: st.fg, contrast: cr, transitionDuration: st.transitionDuration, rect: st.rect });
          }
          await touch(cdp, 'touchEnd', []);
          const after = await page.evaluate(() => window.__probe.state());
          add(`${env} ${dir} 连续关键档位后清理无粘键`, after.held.length === 0 && after.pointers.length === 0,
            `held=${JSON.stringify(after.held)} pointers=${JSON.stringify(after.pointers)}`, env);
        }

        // 连续滑动跨越 43% 白→黑、55% 黑→深蓝切换边界，逐点立即读取渲染色
        for (const dir of ['right', 'left']) {
          const session = await startAnalog(page, cdp, dir);
          const percentages = [];
          for (let p = 0; p <= 100; p += 1) percentages.push(p / 100);
          for (let p = 100; p >= 0; p -= 1) percentages.push(p / 100);
          for (const f of [0.425, 0.43, 0.435, 0.44, 0.545, 0.55, 0.555]) percentages.push(f);
          let min = Infinity, minAt = 0, transitions = 0, lastInk = null, badBg = 0;
          for (const f of percentages) {
            await move(page, cdp, session.id, session.sign * f * (session.box.width / 2));
            // 调用产品 update(0) 同步当帧高亮变量，随即读取渲染色，不等 CSS 过渡
            await syncLights(page);
            const st = await readStyle(page, dir);
            const cr = contrast(st.bg, st.fg);
            if (cr !== null && cr < min) { min = cr; minAt = f; }
            // 背景必须立即等于当前 --steer-level 的目标色：中线滞回区内 level 保持上次值属既有设计
            const exp = expectedBg(parseFloat(st.level) / 100 || 0);
            if (st.lit && !st.bg.every((v, k) => Math.abs(v - exp[k]) <= 1)) badBg++;
            if (lastInk !== null && st.ink !== lastInk) transitions++;
            lastInk = st.ink;
            sweep.push({ env, dir, fraction: f, lit: st.lit, level: st.level, ink: st.ink, bg: st.bg, fg: st.fg, contrast: cr });
          }
          add(`${env} ${dir} 连续滑动跨边界全程对比度 ≥4.5:1`, min >= 4.5,
            `samples=${percentages.length} min=${min.toFixed(2)}@${(minAt * 100).toFixed(1)}% inkTransitions=${transitions} bgTransitionResidue=${badBg}`, env);
          add(`${env} ${dir} 连续滑动无背景过渡残留`, badBg === 0 && transitions >= 4,
            `badBg=${badBg} inkTransitions=${transitions}`, env);
          await touch(cdp, 'touchEnd', []);
        }
        add(`${env} 无脚本错误`, errs.length === 0, JSON.stringify(errs), env);
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); }
  const pass = checks.filter(c => c.ok).length, fail = checks.length - pass;
  const sampled = [...detail, ...sweep].map(x => x.contrast).filter(Number.isFinite);
  const minContrast = Math.min(...sampled);
  const report = {
    meta: {
      title: 'A4 渐进转向方向图标对比度复验（浏览器实渲染）',
      at: new Date().toISOString(), node: process.version,
      chrome: '系统 Chrome 159.0.8154.113，Playwright channel=chrome（桌面模拟视口，非实体设备）',
      source: path.join(ROOT, 'overdrive.html'),
      isolation: '离线 game.invalid + 内存桩模拟 SDK；合成登录令牌 SYNTH-A4-PROG；无云端、无真实玩家数据',
      evidence: 'CDP 真实多触点与 touchMove；getComputedStyle 实取渲染色并经 canvas 转 sRGB 计算 WCAG 对比度；边界连续滑动逐点即刻读取',
    },
    summary: { total: checks.length, pass, fail, minContrast },
    checks, detail, sweep,
  };
  const file = path.join(OUT, 'a4-steering-contrast-browser-report.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`对比度专项汇总：${pass}/${checks.length} 通过，${fail} 失败；最低实测 ${minContrast.toFixed(2)}:1`);
  for (const c of checks.filter(x => !x.ok)) console.log('FAIL', c.env, c.name, c.detail);
  if (fail) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
