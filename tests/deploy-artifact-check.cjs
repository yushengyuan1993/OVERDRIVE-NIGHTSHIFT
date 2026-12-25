// 部署产物压缩后的本地完整性与离线冒烟检查（不联网、不访问云端/玩家数据）。
// 运行：NODE_PATH="$(npm root -g)" node tests/deploy-artifact-check.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'overdrive.html');
const DEPLOY = path.join(ROOT, '.deploy-overdrive/index.html');
const OUTDIR = path.join(ROOT, 'docs/superpowers/evidence/map-catalog-release');
const OUT = path.join(OUTDIR, 'deploy-smoke.json');
const VIEWPORTS = [
  { key: 'portrait', name: '竖屏402x776', w: 402, h: 776, touch: true },
  { key: 'landscape', name: '横屏776x402', w: 776, h: 402, touch: true },
  { key: 'pc', name: 'PC1280x800', w: 1280, h: 800, touch: false },
];
const MONTH_NAMES = ['夜港高架', '落日海湾', '极光冰原', '赤岩峡谷', '星环天际', '熔芯裂谷'];
const results = [];
function check(item, ok, detail) {
  const d = detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
  results.push({ item, ok: !!ok, detail: d });
  console.log((ok ? 'OK   ' : 'FAIL ') + item + (ok ? '' : ' :: ' + d.slice(0, 500)));
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const blocks = s => [...s.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => ({ tag: m[1], body: m[2] }));

(async () => {
  fs.mkdirSync(OUTDIR, { recursive: true });
  const src = fs.readFileSync(SOURCE, 'utf8');
  const dep = fs.readFileSync(DEPLOY, 'utf8');
  const sb = blocks(src), db = blocks(dep);
  check('部署产物来源压缩前存在且四块保留', sb.length === 4 && db.length === 4 && sb.every((b, i) => b.tag === db[i].tag), { src: sb.map(b => b.tag), dep: db.map(b => b.tag) });
  check('部署块均实际压缩（小于根入口源码块）', db.every((b, i) => b.body.length > 0 && b.body.length < sb[i].body.length), db.map((b, i) => [b.tag, b.body.length, sb[i].body.length]));
  let scriptsOk = true;
  for (const b of db.filter(x => x.tag === 'script')) {
    try { new vm.Script(b.body); } catch (e) { scriptsOk = false; }
  }
  check('部署脚本语法均可解析', scriptsOk);
  const ids = s => [...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]).sort();
  check('部署 HTML 元素 id 与根入口完全一致', JSON.stringify(ids(dep)) === JSON.stringify(ids(src)), { srcIds: ids(src).length, depIds: ids(dep).length });
  check('部署 HTML 完整、单文件且无外链引用', /^<!doctype html>/i.test(dep) && dep.endsWith('</html>') && !/<!--/.test(dep) && !/<script\b[^>]+\bsrc\s*=/i.test(dep) && !/<link\b[^>]+stylesheet/i.test(dep), { depBytes: Buffer.byteLength(dep), srcBytes: Buffer.byteLength(src), sha256: sha(Buffer.from(dep)) });

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let chrome = 'unknown';
  try { chrome = await browser.version(); } catch (_) {}
  try {
    for (const vp of VIEWPORTS) {
      const tag = vp.name;
      const ctx = await browser.newContext({
        viewport: { width: vp.w, height: vp.h }, hasTouch: vp.touch, isMobile: vp.touch,
        reducedMotion: 'reduce', offline: true,
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(20000);
      const errors = [];
      const requests = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => requests.push(r.url()));
      try {
        await page.goto(pathToFileURL(DEPLOY).href, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => {
          const h = document.getElementById('home');
          return !!h && !h.hidden && document.getElementById('courseName')?.textContent?.trim() === '夜港高架';
        }, null, { timeout: 15000 });
        const boot = await page.evaluate(() => ({
          name: document.getElementById('courseName').textContent.trim(),
          stage: document.getElementById('stage').textContent.trim(),
          steps: document.querySelectorAll('#steps i').length,
          overflow: document.documentElement.scrollWidth <= innerWidth + 1,
          stylesheetLinks: document.querySelectorAll('link[rel="stylesheet"]').length,
          scriptSrcs: [...document.querySelectorAll('script[src]')].map(s => s.src),
          accountHidden: document.getElementById('accountButton').hidden,
          dailyHidden: document.getElementById('dailyButton').hidden,
        }));
        check(`${tag} file:// 断网加载部署产物：首页正常、无外链样式且仅动态云 SDK 尝试加载、离线状态隐藏账号/每日入口`,
          boot.name === '夜港高架' && boot.steps === 6 && boot.overflow && boot.stylesheetLinks === 0 &&
          boot.scriptSrcs.every(src => /cdn\.jsdelivr\.net\/.*workbuddy-cloud-sdk/.test(src)) &&
          boot.accountHidden && boot.dailyHidden && errors.length === 0,
          { boot, errors, requestCount: requests.filter(u => /^https?:/.test(u)).length });

        const names = [];
        for (let i = 0; i < 6; i++) {
          await page.locator('#next').scrollIntoViewIfNeeded();
          await page.locator('#next').click();
          await page.waitForTimeout(80);
          names.push(await page.evaluate(() => document.getElementById('courseName').textContent.trim()));
        }
        check(`${tag} 首页六图切换顺序与原名称正常（port→bay→ice→mesa→orbit→rift→port）`,
          names.join(',') === MONTH_NAMES.slice(1).concat(MONTH_NAMES[0]).join(','), { names });

        await page.locator('#moreModes').scrollIntoViewIfNeeded();
        await page.locator('#moreModes').click();
        await page.waitForFunction(() => document.getElementById('modes').open, null, { timeout: 8000 });
        const preview = await page.evaluate(() => ({
          details: document.getElementById('descentDetails').textContent.trim(),
          path: document.getElementById('forestPreview').getAttribute('d') || '',
          startVisible: !document.getElementById('descentStart').hidden,
        }));
        check(`${tag} 雾岭入口预览正常：单程路线与 4.63 km 说明可见`,
          preview.startVisible && preview.path.length > 20 && !/Z$/i.test(preview.path) && /雾岭森林 · 4\.63 km/.test(preview.details),
          preview);
        await page.locator('#descentStart').scrollIntoViewIfNeeded();
        await page.locator('#descentStart').click();
        await page.waitForFunction(() => document.getElementById('home').hidden && !document.getElementById('pause').hidden, null, { timeout: 12000 });
        const race = await page.evaluate(() => ({ homeHidden: document.getElementById('home').hidden, pauseHidden: document.getElementById('pause').hidden, active: document.getElementById('app').classList.contains('active') }));
        await page.locator('#pause').click();
        await page.waitForFunction(() => document.getElementById('panel').open, null, { timeout: 8000 });
        const paused = await page.evaluate(() => ({ open: document.getElementById('panel').open, exitVisible: !document.getElementById('exit').hidden, text: document.getElementById('panel').textContent.replace(/\s+/g, ' ').trim().slice(0, 160) }));
        check(`${tag} 雾岭下行离线可启动、暂停并显示退出/返回入口`, race.homeHidden && race.active && !race.pauseHidden && paused.open && paused.exitVisible && errors.length === 0,
          { race, paused, errors });
        await page.locator('#exit').click();
        await page.waitForFunction(() => !document.getElementById('home').hidden, null, { timeout: 8000 });
        const back = await page.evaluate(() => ({ name: document.getElementById('courseName').textContent.trim(), overflow: document.documentElement.scrollWidth <= innerWidth + 1 }));
        check(`${tag} 退出雾岭返回首页并恢复固定图`, back.name === '夜港高架' && back.overflow, back);
      } catch (e) {
        check(`${tag} 部署产物离线流程异常`, false, { error: String(e && e.message || e), errors });
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(OUT, JSON.stringify({
    at: new Date().toISOString(),
    env: { node: process.version, chrome, browser: '桌面 Chrome headless + Playwright 视口模拟（非实体手机）；file:// 断网', noCloud: true },
    source: { bytes: Buffer.byteLength(src), sha256: sha(Buffer.from(src)) },
    deploy: { bytes: Buffer.byteLength(dep), sha256: sha(Buffer.from(dep)) },
    total: results.length, passed: results.length - failed.length, failed: failed.length, results,
  }, null, 2));
  console.log(`SUMMARY ${results.length - failed.length}/${results.length}`);
  if (failed.length) process.exitCode = 1;
})();
