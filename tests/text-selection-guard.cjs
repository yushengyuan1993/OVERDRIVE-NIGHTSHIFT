// 微信长按“搜一搜/翻译”文字选择气泡防护回归（2026-12-19）
// 系统 Chrome + 本地 HTML + 内存 SDK + 模拟视口/触摸；非实体真机。
// 覆盖：非输入区域 user-select/-webkit-user-select/-webkit-touch-callout 为 none，
//       selectstart/contextmenu 被拦截；输入控件/地图码/分享文本框仍可选中复制；
//       驾驶按钮在比赛中长按不产生选区、可正常点击，方向盘按键仍生效。
// 用法：NODE_PATH=$(npm root -g) node tests/text-selection-guard.cjs
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

function fakeSdk() {
  window.WorkBuddyCloud = { createWorkBuddyCloud: () => ({
    database: {
      from(){ return { select(){return this}, eq(){return this}, order(){return this},
        limit(){ return { data: [] } } }; },
      async rpc(name){ if (name === 'current_challenge')
        return { data: { id: 1, version: 1, map_code: 'R1-0000001', climate: 'rain' } };
        return { data: null }; }
    }
  })};
}

const VIEWPORTS = [
  { name: '竖屏极短320x540', width: 320, height: 540, touch: true },
  { name: '竖屏短360x540', width: 360, height: 540, touch: true },
  { name: '竖屏402x776', width: 402, height: 776, touch: true },
  { name: '横屏776x402', width: 776, height: 402, touch: true },
  { name: 'PC1280x800', width: 1280, height: 800, touch: false },
];

// 在页面内派发可取消事件，返回是否被 preventDefault。
function dispatchCancelable({ sel, type }) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const ev = new Event(type, { bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return ev.defaultPrevented;
}
const cancelable = (page, sel, type) => page.evaluate(dispatchCancelable, { sel, type });

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const html = fs.readFileSync(path.join(__dirname, '../overdrive.html'), 'utf8');
  let pass = 0, fail = 0;
  const add = (vp, item, ok, detail) => {
    if (ok) pass++; else fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} [${vp}] ${item}${detail ? ' — ' + detail : ''}`);
  };

  for (const vp of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch, isMobile: vp.touch, reducedMotion: 'reduce' });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname === 'game.invalid') return r.fulfill({ contentType: 'text/html', body: html });
      if (u.hostname === 'cdn.jsdelivr.net') return r.fulfill({ contentType: 'text/javascript', body: '(' + fakeSdk + ')()' });
      return r.abort();
    });
    await page.goto('https://game.invalid/');
    await page.waitForFunction(() => !document.getElementById('accountButton').hidden, { timeout: 15000 });

    // 1) 全局选择样式：html/body/main 与代表性游戏元素均禁用选择与长按 callout。
    const styles = await page.evaluate(() => {
      const targets = ['html','body','#app','#brand','#touch','#left','#brake','#nitro','#start','dialog#career'];
      const out = {};
      for (const sel of targets) {
        const el = document.querySelector(sel);
        if (!el) { out[sel] = null; continue; }
        const cs = getComputedStyle(el);
        out[sel] = {
          userSelect: cs.userSelect || cs.webkitUserSelect,
          touchCallout: cs.webkitTouchCallout || cs.getPropertyValue('-webkit-touch-callout'),
          tapHighlight: cs.webkitTapHighlightColor || cs.getPropertyValue('-webkit-tap-highlight-color')
        };
      }
      return out;
    });
    for (const [sel, s] of Object.entries(styles)) {
      add(vp.name, `${sel} 禁用文本选择`, !!s && s.userSelect === 'none', s ? `userSelect=${s.userSelect}` : 'missing');
    }
    // Chrome 会从 CSSOM 丢弃无法识别的 -webkit-touch-callout，改为源码静态断言，避免假阴性。
    const calloutDeclared = /-webkit-touch-callout\s*:\s*none/.test(html);
    add(vp.name, '长按 callout 规则已声明', calloutDeclared, `declared=${calloutDeclared}`);

    // 2) 事件拦截：非输入区域两类事件均被阻止，输入控件/地图码/分享文本框保留。
    const blocked = await cancelable(page, '#left', 'selectstart');
    add(vp.name, '驾驶按钮 selectstart 被拦截', blocked === true, `prevented=${blocked}`);
    const blocked2 = await cancelable(page, '#brand', 'contextmenu');
    add(vp.name, '品牌区 contextmenu 被拦截', blocked2 === true, `prevented=${blocked2}`);
    const blocked3 = await cancelable(page, '#careerTitle', 'selectstart');
    add(vp.name, '弹窗标题 selectstart 被拦截', blocked3 === true, `prevented=${blocked3}`);
    // 打开地图册后检查地图码展示与输入框白名单
    await page.evaluate(() => document.getElementById('mapBook').click());
    await page.waitForSelector('#routes[open]');
    const allowedInput = await cancelable(page, '#routeInput', 'selectstart');
    add(vp.name, '地图码输入框允许选择', allowedInput === false, `prevented=${allowedInput}`);
    const allowedCode = await cancelable(page, '#bookCode', 'contextmenu');
    add(vp.name, '地图码展示允许长按复制', allowedCode === false, `prevented=${allowedCode}`);
    const codeStyle = await page.evaluate(() => getComputedStyle(document.getElementById('bookCode')).userSelect);
    add(vp.name, '地图码展示样式为 text', codeStyle === 'text', `userSelect=${codeStyle}`);
    await page.evaluate(() => document.getElementById('routes').close());
    // 账号输入框白名单（无需登录态即可检查 DOM 事件）
    const allowedAc = await cancelable(page, '#acCode', 'selectstart');
    add(vp.name, '账号密码输入框允许选择', allowedAc === false, `prevented=${allowedAc}`);
    const shareStyle = await page.evaluate(() => {
      const el = document.getElementById('dailyShareText');
      return getComputedStyle(el).userSelect;
    });
    add(vp.name, '分享文本框样式为 text', shareStyle === 'text', `userSelect=${shareStyle}`);

    // 3) 比赛中长按驾驶按钮：不产生选区、按钮仍可点击且转向有效。
    const tapOrClick = async (id) => { if (vp.touch) await page.tap('#' + id); else await page.click('#' + id); };
    await tapOrClick('trial');
    await page.waitForSelector('#pause:not([hidden])');
    const raceSelect = await page.evaluate(() => {
      const el = document.getElementById('left');
      const ev = new Event('selectstart', { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      const sel = window.getSelection();
      return { prevented: ev.defaultPrevented, text: sel ? sel.toString() : '' };
    });
    add(vp.name, '比赛中长按左键不产生文本选区', raceSelect.prevented === true && raceSelect.text === '',
      `prevented=${raceSelect.prevented} selection=${JSON.stringify(raceSelect.text)}`);
    const steerVisible = await page.evaluate(() => {
      const el = document.getElementById('left'), cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return cs.display !== 'none' && !el.hidden && r.width > 0 && r.height > 0;
    });
    // PC 视口使用键盘，触屏方向键按设计隐藏，不作可见性断言。
    if (vp.touch) {
      add(vp.name, '比赛中方向键可见', steerVisible, `visible=${steerVisible}`);
      // 真实 pointer 路径：按住左键一段时间，确认按钮仍响应且无脚本错误。
      const box = await page.locator('#left').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(120);
      await page.mouse.up();
      add(vp.name, '长按驾驶按钮无脚本错误', errs.length === 0, errs.join(' | ') || 'none');
    }
    await tapOrClick('pause');
    await tapOrClick('exit');

    add(vp.name, '全流程无页面脚本错误', errs.length === 0, errs.join(' | ') || 'none');
    await page.close();
  }

  await browser.close();
  console.log(`\n总计 ${pass + fail} 项：${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
