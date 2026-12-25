// 第二阶段赛车升级浏览器验收共用夹具：只在内存中改写返回给测试页的 HTML，不改仓库根入口。
// 提供只读状态探针、固定步长推进、WebGL 着色器/车号 uniform、帧耗时与 Audio 振荡器观测；
// 云 SDK 使用内存桩，不访问真实网络或真实账号数据。
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const BASE_HTML = fs.readFileSync(HTML_PATH, 'utf8');
const PROBE_LINE = 'loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);';
if (!BASE_HTML.includes(PROBE_LINE)) throw new Error('根入口启动锚点未找到');
if (!BASE_HTML.includes('function render(){')) throw new Error('根入口 render 锚点未找到');

const PROBE_BLOCK = `globalThis.__OD_PAD_HITS__=0;
globalThis.__OD_SOLO__=0;
globalThis.__OD_PROBE=()=>({phase,elapsed,d:hero?.d,x:hero?.x,v:hero?.v,finish:hero?.finish,L,LAPS,
 weather:weather?.id,course:course?.id,open:!!course?.open,code:course?.code||null,
 view,trial,activeTrialRule,pb,lapRecord,trialBest:trialBest?{time:trialBest.time}:null,
 descentReturn:descentReturn?JSON.parse(JSON.stringify(descentReturn)):null,
 dailyRun:dailyRun?{id:dailyRun.id,version:dailyRun.version,mapCode:dailyRun.map_code||dailyRun.mapCode,climate:dailyRun.climate}:null,
 selected,numbers:[...numbers],custom:custom.map(p=>[...p]),decalNumbers:[...decalNumbers],
 fleet:fleet.map(s=>({code:s.code,name:s.name,style:s.style,jets:s.jets.length})),
 setups:setups.map(s=>({role:s.role,trait:s.trait,ratings:[...s.ratings],speed:s.speed,accel:s.accel,turn:s.turn,slide:s.slide,armor:s.armor,energy:s.energy})),
 garage:phase==='garage'?{model:garageView.model,pair:[...garageView.pair],number:garageView.number,
   options:[...garageView.options],ids:[...garageView.ids],yaw:+garageView.yaw.toFixed(4),pitch:+garageView.pitch.toFixed(4),
   zoom:+garageView.zoom.toFixed(4),mode:garageView.mode}:null,
 hero:cars?.length?{model:modelOf(cars[0]),setupRole:cars[0].setup.role}:null,
 lineup:cars?.map(c=>({id:c.id,model:modelOf(c),setupRole:c.setup.role,d:c.d,x:c.x,v:c.v,finish:c.finish}))||null,
 padList:pads?.map(p=>Array.from(p)),bendCount:bends?.length,
 impacts:drive?.impacts,padHits:globalThis.__OD_PAD_HITS__,energy:drive?.energy,boostLeft:drive?.left,
 aheadK:hero?ahead(hero.d+35).k:0,
 prize:prizeView?{model:prizeView.model,number:prizeView.number,zoom:prizeView.zoom}:null,
 cup:cup?{size:cup.size,start:cup.start,rounds:cup.rounds.map(r=>({order:[...r.order],time:r.time,car:r.car,paint:r.paint,flame:r.flame,number:r.number}))}:null,
 finishProgress});
globalThis.__OD_STEP=(seconds,step=1/60)=>{const prev=window.__SKIP_RENDER__;window.__SKIP_RENDER__=true;
 const n=Math.round(seconds/step);let lastPad=hero.pad;
 for(let i=0;i<n;i++){update(step);if(hero.pad>lastPad){globalThis.__OD_PAD_HITS__++;lastPad=hero.pad}}
 window.__SKIP_RENDER__=prev;return globalThis.__OD_PROBE()};
globalThis.__OD_SEEK=(d,x,v)=>{hero.d=d;if(x!==undefined)hero.x=x;if(v!==undefined)hero.v=v;return globalThis.__OD_PROBE()};
globalThis.__OD_SET_ENERGY=v=>{drive.energy=v;return drive.energy};
globalThis.__OD_SOLO=()=>{cars=[hero];return cars.length};
globalThis.__OD_BENCH__=(seconds,step=1/120)=>{
 const prev=window.__SKIP_RENDER__;window.__SKIP_RENDER__=true;
 const oldCars=cars,oldPads=pads;cars=[hero];pads=[];
 const marks=[0.5,1,2,4,6,8,10].filter(m=>m<=seconds+1e-9),samples=[];let mi=0,t=0;
 const steps=Math.round(seconds/step);
 for(let i=0;i<steps;i++){hero.x=0;hero.dx=0;update(step);t+=step;
  while(mi<marks.length&&t+1e-9>=marks[mi]){samples.push({t:marks[mi],v:+hero.v.toFixed(3),d:+hero.d.toFixed(1)});mi++}}
 cars=oldCars;pads=oldPads;window.__SKIP_RENDER__=prev;
 return samples};
globalThis.__OD_RENDER=()=>{render();return true};
globalThis.__OD_GARAGE_SHOT=()=>{return globalThis.__OD_PROBE().garage};`;

const INSTRUMENTED_HTML = BASE_HTML
 .replace('function render(){', 'function render(){if(window.__SKIP_RENDER__)return;')
 .replace('function update(dt){', 'function update(dt){if(window.__OD_FREEZE__)return;')
 .replace('function loop(now){', 'function loop(now){if(window.__OD_LOOP_PAUSED__){lastTime=now;requestAnimationFrame(loop);return;}')
 .replace(PROBE_LINE, `${PROBE_BLOCK}\n${PROBE_LINE}`);
if (INSTRUMENTED_HTML === BASE_HTML) throw new Error('探针注入失败');

const SDK_HEADER = `globalThis.__SDK_RPC__=[];
window.WorkBuddyCloud={createWorkBuddyCloud:()=>({
 database:{
  from(){return {select(){return this},eq(){return this},order(){return this},limit(){return Promise.resolve({data:[]})}}},
  async rpc(name,params){
   globalThis.__SDK_RPC__.push({name,params:params?Object.keys(params):[]});
   if(name==='resolve_session')return{data:params&&params.p_token?'uid-synthetic':null};
   if(name==='account_login_identity')return{data:{uid:1,account_no:10007,username:'合成车手',signature:'合成账号'}};
   if(name==='current_challenge')return{data:{id:11,version:1,map_code:'R1-000LFVQ',climate:'clear',challenge_date:'2026-12-25'}};
   if(name==='my_rank')return{data:null};
   if(name==='claim_entry')return{data:{token:'synthetic-daily-token'}};
   if(name==='submit_result')return{data:{rank:1}};
   if(name==='get_public_ghost')return{data:null};
   if(name==='list_my_public_ghosts')return{data:{items:[],next_offset:null}};
   return{data:null}}},
 auth:{async getSession(){return{access_token:null}}}
})}`;

const INIT_SCRIPT = () => {
 const T = { frames: [], work: [], recordFrames: false, lastFrame: 0,
  gl: { shaders: [], programs: [], modelRows: [], ctxs: [], contextLost: 0 },
  audio: { oscs: [], live: new Set(), maxLive: 0, edges: 0 } };
 window.__TRACE__ = T;
 const raf = window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame = cb => raf(t => {
   if (T.recordFrames && T.lastFrame) T.frames.push(t - T.lastFrame);
   T.lastFrame = t;
   if (T.recordFrames) { const s = performance.now(); const out = cb(t); T.work.push(performance.now() - s); return out; }
   return cb(t);
 });
 const getContext = HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
   const c = getContext.call(this, type, ...rest);
   if (c && /webgl/i.test(type)) {
     T.gl.ctxs.push(c);
     this.addEventListener('webglcontextlost', () => T.gl.contextLost++);
   }
   return c;
 };
 const G = window.WebGL2RenderingContext || window.WebGLRenderingContext;
 if (G && G.prototype && G.prototype.compileShader) {
   const P = G.prototype;
   const oc = P.compileShader, ogsp = P.getShaderParameter, ogsl = P.getShaderInfoLog;
   P.compileShader = function (s) {
     const r = oc.call(this, s);
     let ok = null, log = '';
     try { ok = ogsp.call(this, s, this.COMPILE_STATUS); if (!ok) log = ogsl.call(this, s) || ''; } catch (_) {}
     T.gl.shaders.push({ ok, log: String(log).slice(0, 300) });
     return r;
   };
   const ol = P.linkProgram, ogpp = P.getProgramParameter, ogpl = P.getProgramInfoLog;
   P.linkProgram = function (p) {
     const r = ol.call(this, p);
     let ok = null, log = '';
     try { ok = ogpp.call(this, p, this.LINK_STATUS); if (!ok) log = ogpl.call(this, p) || ''; } catch (_) {}
     T.gl.programs.push({ ok, log: String(log).slice(0, 300) });
     return r;
   };
   const oul = P.getUniformLocation;
   const locMap = new Map();
   P.getUniformLocation = function (prog, name) {
     const loc = oul.call(this, prog, name);
     if (loc) locMap.set(loc, name);
     return loc;
   };
   const ou1f = P.uniform1f;
   P.uniform1f = function (loc, v) {
     if (locMap.get(loc) === 'modelRow') {
       T.gl.modelRows.push(v);
       if (T.gl.modelRows.length > 900) T.gl.modelRows.splice(0, 450);
     }
     return ou1f.call(this, loc, v);
   };
 }
 const AC = window.AudioContext || window.webkitAudioContext;
 if (AC) {
   const oco = AC.prototype.createOscillator;
   AC.prototype.createOscillator = function () {
     const o = oco.call(this);
     const rec = { osc: o, created: T.audio.oscs.length, started: false, stopped: false };
     T.audio.oscs.push(rec);
     return o;
   };
   const ost = AudioScheduledSourceNode.prototype.start;
   AudioScheduledSourceNode.prototype.start = function (...a) {
     const rec = T.audio.oscs.find(r => r.osc === this);
     if (rec) rec.started = true;
     T.audio.live.add(this); T.audio.maxLive = Math.max(T.audio.maxLive, T.audio.live.size);
     this.addEventListener('ended', () => T.audio.live.delete(this));
     return ost.apply(this, a);
   };
   const osp = AudioScheduledSourceNode.prototype.stop;
   AudioScheduledSourceNode.prototype.stop = function (...a) {
     const rec = T.audio.oscs.find(r => r.osc === this);
     if (rec) rec.stopped = true;
     return osp.apply(this, a);
   };
   const ocon = AudioNode.prototype.connect;
   AudioNode.prototype.connect = function (...a) {
     T.audio.edges++; return ocon.apply(this, a);
   };
 }
 window.__GL_STATUS__ = () => ({
   shaders: T.gl.shaders.slice(),
   programs: T.gl.programs.slice(),
   contextLost: T.gl.contextLost,
   errors: T.gl.ctxs.map(g => { try { return g.getError(); } catch (e) { return -1 } }),
   modelRows: T.gl.modelRows.slice(),
 });
 window.__CLEAR_GL_TRACE__ = () => { T.gl.modelRows = []; return true; };
 window.__AUDIO_PROBE__ = () => ({
   active: T.audio.live.size, maxActive: T.audio.maxLive, totalOscs: T.audio.oscs.length, edges: T.audio.edges,
   oscs: T.audio.oscs.filter(r => r.started).map(r => ({
     type: r.osc.type, freq: Number(r.osc.frequency.value.toFixed(2)),
     stopped: r.stopped, active: T.audio.live.has(r.osc), created: r.created,
   })),
 });
 window.__FRAME_STATS__ = () => {
   const a = T.frames.slice().sort((x, y) => x - y);
   const w = T.work.slice().sort((x, y) => x - y);
   const q = (arr, p) => arr.length ? +arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(1) : null;
   return { n: a.length, median: a.length ? a[Math.floor(a.length / 2)] : null,
     p95: a.length ? a[Math.floor(a.length * .95)] : null, max: a.length ? a[a.length - 1] : null,
     workN: w.length, workMedian: q(w, .5), workP95: q(w, .95), workMax: w.length ? +w[w.length - 1].toFixed(1) : null };
 };
};

async function launch() {
 return chromium.launch({ channel: 'chrome', headless: true, args: [
   '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
}

async function newPage(browser, opts = {}) {
 const { viewport = { width: 375, height: 667 }, loggedIn = false, offline = false, fileUrl = false,
   seedSave = null, reducedMotion = 'reduce', html = INSTRUMENTED_HTML, probe = true, sdk = true } = opts;
 const touch = viewport.width < 900;
 const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion });
 await ctx.addInitScript(INIT_SCRIPT);
 if (loggedIn) {
   await ctx.addInitScript(() => {
     localStorage.setItem('nightshift-account-session', JSON.stringify({ token: 'synthetic-test-token', expires_at: '2030-01-01T00:00:00.000Z' }));
     localStorage.setItem('nightshift-account-profile', JSON.stringify({ account_no: 10007, username: '合成车手' }));
   });
 }
 if (seedSave) await ctx.addInitScript(save => {
   try {
     if (localStorage.getItem('__tw_seed_done__') === '1') return;
     for (const [k, v] of Object.entries(save)) localStorage.setItem(k, v);
     localStorage.setItem('__tw_seed_done__', '1');
   } catch (_) {}
 }, seedSave);
 const page = await ctx.newPage();
 const errors = [];
 page.on('pageerror', e => errors.push(String(e.message || e)));
 page.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console:' + m.text()); });
 await page.route('**/*', route => {
   const u = new URL(route.request().url());
   if (fileUrl) return route.abort();
   if (u.hostname === 'game.invalid') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
   if (u.hostname === 'cdn.jsdelivr.net' && sdk && !offline) return route.fulfill({ status: 200, contentType: 'application/javascript', body: SDK_HEADER });
   return route.abort();
 });
 if (fileUrl) {
   await page.route('file://**', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
   await page.goto('file:///Volumes/d/github/OVERDRIVE-NIGHTSHIFT/overdrive.html', { waitUntil: 'domcontentloaded' });
 } else {
   await page.goto('https://game.invalid/', { waitUntil: 'domcontentloaded' });
 }
 await page.waitForFunction(p => !document.getElementById('start').hidden && (!p || !!window.__OD_PROBE), probe, { timeout: 20000 });
 return { ctx, page, errors };
}

async function hitInfo(page, sel) {
 return page.evaluate(s => {
   const e = document.querySelector(s);
   if (!e || e.hidden) return { hit: false, w: 0, h: 0 };
   const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
   const top = document.elementFromPoint(x, y);
   return { hit: !!top && (top === e || e.contains(top) || top.contains(e)), w: Math.round(r.width), h: Math.round(r.height),
     inView: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1 };
 }, sel);
}
const probe = page => page.evaluate(() => window.__OD_PROBE());
const step = (page, s, dt) => page.evaluate(v => window.__OD_STEP(v), s);
const glStatus = page => page.evaluate(() => window.__GL_STATUS__());
const clearGl = page => page.evaluate(() => window.__CLEAR_GL_TRACE__());
const audioProbe = page => page.evaluate(() => window.__AUDIO_PROBE__());
const frameStats = page => page.evaluate(() => window.__FRAME_STATS__());
const startFrames = (page, on) => page.evaluate(v => {
 window.__TRACE__.recordFrames = v; if (v) { window.__TRACE__.frames = []; window.__TRACE__.work = []; }
}, on);
const ui = (page, fn, arg) => page.evaluate(fn, arg);

module.exports = { ROOT, HTML_PATH, BASE_HTML, INSTRUMENTED_HTML, INIT_SCRIPT, SDK_HEADER, launch, newPage,
 hitInfo, probe, step, glStatus, clearGl, audioProbe, frameStats, startFrames, ui };
