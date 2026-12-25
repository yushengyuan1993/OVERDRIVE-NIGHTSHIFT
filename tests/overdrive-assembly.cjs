// node tests/overdrive-assembly.cjs
// HTML 解构第一阶段一致性测试：模板 + 4 个源码块内存重组与根入口逐字节一致，
// 并验证缺失/重复/乱序占位符、危险闭合片段、源码与入口不同步、写入失败保护等失败路径。
// 本测试只在系统临时目录创建合成夹具，不修改真实源码，不触发生成或部署构建。
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const vm = require('vm');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TOOL = path.join(ROOT, 'tools/assemble-overdrive.cjs');
const SRC_DIR = path.join(ROOT, 'src/overdrive');
const TEMPLATE = path.join(SRC_DIR, 'template.html');
const ROOT_HTML = path.join(ROOT, 'overdrive.html');
// 当前阶段（上海 · 浦江破晓第一阶段）授权内容批次的根入口基线哈希。
// 注意：此处不是源码完整拆分前的 6246824e… 历史基线；拆分前逐字节一致的验收记录保留在
// docs/superpowers/evidence/full-decomposition/ 历史报告中，后续功能批次会随授权重组更新本常量。
const EXPECTED_STAGE_ENTRY_SHA256 = '2074e49aae13d3bbb056ce6be890765b328379acd56366c5ae4fb94eb83192ae';
const NESTED = { token: '{{OVERDRIVE:maps.js}}', file: 'maps.js', host: 'game.js' };
// 完整拆分总计划的固定、有序嵌套片段清单；顺序即原 game.js 闭包内的执行顺序。
const FRAGMENTS = [
  { token: '{{OVERDRIVE:game-bootstrap.js}}', file: 'game-bootstrap.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-audio.js}}', file: 'game-audio.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-vehicles.js}}', file: 'game-vehicles.js', host: 'game.js' },
  NESTED,
  { token: '{{OVERDRIVE:game-track.js}}', file: 'game-track.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-simulation.js}}', file: 'game-simulation.js', host: 'game.js' },
  { token: '{{OVERDRIVE:race-modes.js}}', file: 'race-modes.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-render-engine.js}}', file: 'game-render-engine.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-world.js}}', file: 'game-world.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-render-scene.js}}', file: 'game-render-scene.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-layout-hud.js}}', file: 'game-layout-hud.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-controls.js}}', file: 'game-controls.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-records.js}}', file: 'game-records.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-career-garage.js}}', file: 'game-career-garage.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-race-ui.js}}', file: 'game-race-ui.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-bindings-loop.js}}', file: 'game-bindings-loop.js', host: 'game.js' },
];
const GAME_SKELETON_HEAD = "(()=>{\n'use strict';\n";
const GAME_SKELETON_TAIL = '})();\n';
const PLACEHOLDERS = [
  { token: '{{OVERDRIVE:game.css}}', file: 'game.css', tag: 'style' },
  { token: '{{OVERDRIVE:game.js}}', file: 'game.js', tag: 'script' },
  { token: '{{OVERDRIVE:daily.js}}', file: 'daily.js', tag: 'script' },
  { token: '{{OVERDRIVE:account.js}}', file: 'account.js', tag: 'script' },
];

let tool = null;
let toolError = null;
try { tool = require(TOOL); } catch (e) { toolError = e; }
let buildDeploy = null;
let buildDeployError = null;

const results = [];
function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail === undefined ? '' : String(detail) });
    console.log('OK   ' + name + (detail ? ' :: ' + detail : ''));
  } catch (e) {
    results.push({ name, ok: false, detail: e.message });
    console.log('FAIL ' + name + ' :: ' + e.message);
  }
}
function needTool() {
  assert(!toolError, '组装器模块不可用: ' + (toolError && toolError.message));
  assert(tool && typeof tool.assembleOverdrive === 'function', '缺少 assembleOverdrive 导出');
}
function needBuild() {
  if (!buildDeploy && !buildDeployError) {
    try { buildDeploy = require(path.join(ROOT, 'tests/build-deploy.cjs')); } catch (e) { buildDeployError = e; }
  }
  assert(!buildDeployError, 'build-deploy 模块不可用: ' + (buildDeployError && buildDeployError.message));
  assert(buildDeploy && typeof buildDeploy.prepareDeploy === 'function', '缺少 prepareDeploy 导出');
}
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const bufOf = s => Buffer.from(s, 'utf8');

function parseBlocks(html) {
  const out = [];
  const re = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    out.push({ tag: m[1].toLowerCase(), tagText: m[0].slice(0, m[0].indexOf('>') + 1), body: m[2], start: m.index, end: re.lastIndex });
  }
  return out;
}

let fixtureSeq = 0;
function fixture(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-assembly-test-' + (fixtureSeq++) + '-'));
  fs.mkdirSync(path.join(dir, 'src/overdrive'), { recursive: true });
  for (const f of new Set(['template.html', ...PLACEHOLDERS.map(p => p.file), NESTED.file, ...FRAGMENTS.map(p => p.file)])) {
    const src = path.join(SRC_DIR, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, 'src/overdrive', f));
  }
  fs.copyFileSync(ROOT_HTML, path.join(dir, 'overdrive.html'));
  if (mutate) mutate(dir);
  return dir;
}
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
function readSrc(dir, f) { return fs.readFileSync(path.join(dir, 'src/overdrive', f), 'utf8'); }
function writeSrc(dir, f, s) { fs.writeFileSync(path.join(dir, 'src/overdrive', f), s); }
function readTpl(dir) { return fs.readFileSync(path.join(dir, 'src/overdrive/template.html'), 'utf8'); }
function writeTpl(dir, s) { fs.writeFileSync(path.join(dir, 'src/overdrive/template.html'), s); }
function expectThrow(fn, re, label) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert(err, label + ' 应抛出错误但未抛出');
  if (re) assert(re.test(err.message), label + ' 错误信息不符: ' + err.message);
  return err.message;
}

// ---- 1. 源码与模板结构 ----
check('模板含 4 个唯一、顺序固定的占位符且标签属性保持', () => {
  assert(fs.existsSync(TEMPLATE), '缺少 src/overdrive/template.html');
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  let last = -1;
  const idxs = [];
  for (const p of PLACEHOLDERS) {
    const n = tpl.split(p.token).length - 1;
    assert.equal(n, 1, '模板中占位符出现次数异常: ' + p.token + ' = ' + n);
    const i = tpl.indexOf(p.token);
    assert(i > last, '占位符顺序异常: ' + p.token);
    idxs.push(i);
    last = i;
    assert(tpl[tpl.lastIndexOf('\n', i - 1) + 1] === '{' && tpl[i - 1] === '\n', '占位符未独占一行: ' + p.token);
  }
  const blocks = parseBlocks(tpl);
  assert.deepEqual(blocks.map(b => b.tag), ['style', 'script', 'script', 'script']);
  assert.deepEqual(blocks.map(b => b.tagText), ['<style>', '<script>', '<script>', '<script>']);
  assert(!/<script[^>]+(src|type\s*=\s*["']module)/i.test(tpl), '模板脚本标签不应带外部 src 或 module 属性');
  return '4 个占位符位置=' + idxs.join(',');
});

check('四个源码块与地图目录存在、为有效 UTF-8、以 LF 结尾且对应根入口标签正文（game.js 展开 maps.js）', () => {
  const rootBuf = fs.readFileSync(ROOT_HTML);
  const blocks = parseBlocks(rootBuf.toString('utf8'));
  assert.equal(blocks.length, 4);
  const mapsFile = path.join(SRC_DIR, NESTED.file);
  assert(fs.existsSync(mapsFile), '缺少源码文件: maps.js');
  const mapsRaw = fs.readFileSync(mapsFile);
  const mapsText = mapsRaw.toString('utf8');
  assert(Buffer.from(mapsText, 'utf8').equals(mapsRaw), 'maps.js 不是有效 UTF-8');
  assert(mapsText.length > 0, 'maps.js 为空');
  assert(mapsText.endsWith('\n'), 'maps.js 不以换行结尾');
  assert(!mapsText.includes('\r\n'), 'maps.js 含 CRLF');
  assert(!/<\/script/i.test(mapsText), 'maps.js 不应包含危险闭合片段');
  assert(!/\{\{OVERDRIVE:/.test(mapsText), 'maps.js 不应包含占位符标记');
  const details = ['maps.js=' + mapsRaw.length];
  for (let i = 0; i < PLACEHOLDERS.length; i++) {
    const p = PLACEHOLDERS[i];
    const file = path.join(SRC_DIR, p.file);
    assert(fs.existsSync(file), '缺少源码文件: ' + p.file);
    const raw = fs.readFileSync(file);
    const text = raw.toString('utf8');
    assert(Buffer.from(text, 'utf8').equals(raw), p.file + ' 不是有效 UTF-8');
    assert(text.length > 0, p.file + ' 为空');
    assert(text.endsWith('\n'), p.file + ' 不以换行结尾');
    assert(!text.includes('\r\n'), p.file + ' 含 CRLF');
    assert.equal(blocks[i].tag, p.tag, '块标签不匹配: ' + p.file);
    let expected = '\n' + text;
    if (p.file === NESTED.host) {
      const n = text.split(NESTED.token).length - 1;
      assert.equal(n, 1, 'game.js 应含唯一地图目录嵌套占位符');
      const pos = text.indexOf(NESTED.token);
      assert(pos === 0 || text[pos - 1] === '\n', 'game.js 嵌套占位符必须独占一行');
      assert.equal(text[pos + NESTED.token.length], '\n', 'game.js 嵌套占位符必须独占一行');
      // 完整拆分后：按固定清单把全部嵌套片段插回同一闭包，逐字节比对原始脚本正文。
      const list = tool && Array.isArray(tool.FRAGMENTS) ? tool.FRAGMENTS : [NESTED];
      let expanded = text;
      for (let j = list.length - 1; j >= 0; j--) {
        const f = list[j];
        const fp = path.join(SRC_DIR, f.file);
        assert(fs.existsSync(fp), '缺少嵌套片段文件: ' + f.file);
        const fb = fs.readFileSync(fp);
        const ft = fb.toString('utf8');
        assert(Buffer.from(ft, 'utf8').equals(fb), f.file + ' 不是有效 UTF-8');
        assert(ft.length > 0 && ft.endsWith('\n') && !ft.includes('\r\n'), f.file + ' 换行/空文件异常');
        assert(!/<\/script/i.test(ft), f.file + ' 不应包含危险闭合片段');
        assert(!/\{\{OVERDRIVE:/.test(ft), f.file + ' 不应包含占位符标记');
        const at = expanded.indexOf(f.token);
        assert(at >= 0 && expanded.indexOf(f.token, at + 1) === -1, 'game.js 嵌套标记应唯一: ' + f.token);
        expanded = expanded.slice(0, at) + ft + expanded.slice(at + f.token.length + 1);
      }
      expected = '\n' + expanded;
      assert.equal(bufOf(blocks[i].body).length, bufOf(expected).length, '展开后的 game.js 正文长度不一致');
    }
    assert(bufOf(blocks[i].body).equals(bufOf(expected)), p.file + ' 与根入口对应标签正文不一致');
    assert.equal(sha256(bufOf(expected)), sha256(bufOf(blocks[i].body)), p.file + ' 内容哈希不一致');
    details.push(p.file + '=' + raw.length);
  }
  return details.join(' ');
});

check('内存重组与当前阶段入口基线及根入口逐字节一致', () => {
  needTool();
  const assembled = tool.assembleOverdrive();
  assert.equal(typeof assembled, 'string', 'assembleOverdrive 应返回字符串');
  const rootBuf = fs.readFileSync(ROOT_HTML);
  assert(bufOf(assembled).equals(rootBuf), '内存重组与根入口不一致');
  assert.equal(sha256(bufOf(assembled)), EXPECTED_STAGE_ENTRY_SHA256, '内存重组与当前阶段入口基线哈希不一致');
  return sha256(bufOf(assembled));
});

// ---- 2. --check 只读与不同工作目录 ----
check('--check 在仓库目录与系统临时目录只读通过且不修改文件', () => {
  const before = Object.fromEntries([ROOT_HTML, TEMPLATE, path.join(SRC_DIR, NESTED.file), ...PLACEHOLDERS.map(p => path.join(SRC_DIR, p.file))]
    .map(f => [f, { sha: sha256(fs.readFileSync(f)), mtime: fs.statSync(f).mtimeMs }]));
  for (const cwd of [ROOT, os.tmpdir()]) {
    const r = spawnSync(process.execPath, [TOOL, '--check'], { cwd, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, '--check 失败 cwd=' + cwd + ' stderr=' + (r.stderr || '').trim());
    assert.equal(r.signal, null);
  }
  for (const f of Object.keys(before)) {
    assert.equal(sha256(fs.readFileSync(f)), before[f].sha, '--check 修改了文件: ' + path.basename(f));
    assert.equal(fs.statSync(f).mtimeMs, before[f].mtime, '--check 触碰了 mtime: ' + path.basename(f));
  }
  return 'cwd=repo/tmpdir 均 exit 0，文件未变';
});

check('--check 无参数或未知参数非零退出且不写入', () => {
  const rootBefore = sha256(fs.readFileSync(ROOT_HTML));
  for (const args of [[], ['--bogus']]) {
    const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: os.tmpdir(), encoding: 'utf8', timeout: 20000 });
    assert.notEqual(r.status, 0, '参数 ' + JSON.stringify(args) + ' 应非零退出');
    assert(!/敏感|SECRET_TOKEN/i.test(r.stderr || ''), '错误信息不应输出敏感内容');
  }
  assert.equal(sha256(fs.readFileSync(ROOT_HTML)), rootBefore);
  return '非法参数被拒';
});

// ---- 3. 失败路径（临时夹具） ----
check('缺失占位符报错并指明占位符', () => {
  needTool();
  const dir = fixture(d => writeTpl(d, readTpl(d).replace(PLACEHOLDERS[2].token + '\n', '')));
  try {
    expectThrow(() => tool.assembleOverdrive(dir), new RegExp(PLACEHOLDERS[2].token.replace(/[{}:.]/g, '\\$&')), '缺失占位符');
    return '缺失占位符失败路径已覆盖';
  } finally { cleanup(dir); }
});

check('重复占位符报错并指明占位符', () => {
  needTool();
  const dir = fixture(d => writeTpl(d, readTpl(d).replace(PLACEHOLDERS[0].token + '\n', PLACEHOLDERS[0].token + '\n' + PLACEHOLDERS[0].token + '\n')));
  try {
    expectThrow(() => tool.assembleOverdrive(dir), new RegExp(PLACEHOLDERS[0].token.replace(/[{}:.]/g, '\\$&')), '重复占位符');
    return '重复占位符失败路径已覆盖';
  } finally { cleanup(dir); }
});

check('占位符乱序报错并指明顺序/占位符', () => {
  needTool();
  const dir = fixture(d => {
    const t = readTpl(d);
    writeTpl(d, t.replace(PLACEHOLDERS[1].token, '__SWAP__').replace(PLACEHOLDERS[2].token, PLACEHOLDERS[1].token).replace('__SWAP__', PLACEHOLDERS[2].token));
  });
  try {
    expectThrow(() => tool.assembleOverdrive(dir), /顺序|order|daily\.js|game\.js/i, '乱序占位符');
    return '乱序占位符失败路径已覆盖';
  } finally { cleanup(dir); }
});

check('未知占位符报错并指明名称', () => {
  needTool();
  const dir = fixture(d => writeTpl(d, readTpl(d).replace(PLACEHOLDERS[3].token + '\n', PLACEHOLDERS[3].token + '\n{{OVERDRIVE:unknown.js}}\n')));
  try {
    expectThrow(() => tool.assembleOverdrive(dir), /\{\{OVERDRIVE:unknown\.js\}\}/, '未知占位符');
    return '未知占位符失败路径已覆盖';
  } finally { cleanup(dir); }
});

check('占位符未独占一行报错', () => {
  needTool();
  const dir = fixture(d => writeTpl(d, readTpl(d).replace(PLACEHOLDERS[0].token + '\n', 'x' + PLACEHOLDERS[0].token + '\n')));
  try {
    expectThrow(() => tool.assembleOverdrive(dir), /独占一行|placeholder|占位符/i, '非独立行占位符');
    return '占位符格式失败路径已覆盖';
  } finally { cleanup(dir); }
});

for (const [file, bad] of [['game.css', '</style>'], ['game.js', '</script>'], ['daily.js', '</SCRIPT >'], ['account.js', '</script>']]) {
  check('危险闭合片段阻止组装并指明文件: ' + file + ' ' + bad, () => {
    needTool();
    const dir = fixture(d => writeSrc(d, file, readSrc(d, file) + bad + '\n'));
    try {
      expectThrow(() => tool.assembleOverdrive(dir), new RegExp(file.replace('.', '\\.')), '危险闭合 ' + file);
      const rootBefore = sha256(fs.readFileSync(path.join(dir, 'overdrive.html')));
      expectThrow(() => tool.writeOverdrive(dir), /</, '危险闭合写入');
      assert.equal(sha256(fs.readFileSync(path.join(dir, 'overdrive.html'))), rootBefore, '写入失败应保留旧入口');
      const leftovers = fs.readdirSync(dir).filter(f => f.includes('.tmp'));
      assert.equal(leftovers.length, 0, '写入失败不应遗留临时文件: ' + leftovers.join(','));
      return '拒绝并保留旧入口';
    } finally { cleanup(dir); }
  });
}

check('缺失源码文件报错并指明文件', () => {
  needTool();
  const dir = fixture(d => fs.rmSync(path.join(d, 'src/overdrive/account.js')));
  try {
    expectThrow(() => tool.assembleOverdrive(dir), /account\.js/, '缺失源码');
    return '缺失源码失败路径已覆盖';
  } finally { cleanup(dir); }
});

check('源码末尾无换行或非 UTF-8 时拒绝组装', () => {
  needTool();
  const dir1 = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(/\n$/, '')));
  try { expectThrow(() => tool.assembleOverdrive(dir1), /game\.js/, '无末尾换行'); } finally { cleanup(dir1); }
  const dir2 = fixture(d => fs.writeFileSync(path.join(d, 'src/overdrive/daily.js'), Buffer.from([0xff, 0xfe, 0x0a])));
  try { expectThrow(() => tool.assembleOverdrive(dir2), /daily\.js/, '非法 UTF-8'); } finally { cleanup(dir2); }
  return '换行/编码失败路径已覆盖';
});

// ---- 3.1 嵌套地图片段失败路径（临时夹具） ----
check('嵌套占位符缺失/重复/非独占行/未知标记报错并指明 token 与 game.js', () => {
  needTool();
  const tokRe = new RegExp(NESTED.token.replace(/[{}:.]/g, '\\$&'));
  const dir1 = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(NESTED.token + '\n', '')));
  try { expectThrow(() => tool.assembleOverdrive(dir1), new RegExp('缺失.*maps\\.js|maps\\.js.*缺失'), '嵌套缺失'); } finally { cleanup(dir1); }
  const dir2 = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(NESTED.token + '\n', NESTED.token + '\n' + NESTED.token + '\n')));
  try { expectThrow(() => tool.assembleOverdrive(dir2), tokRe, '嵌套重复'); } finally { cleanup(dir2); }
  const dir3 = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(NESTED.token + '\n', 'x' + NESTED.token + '\n')));
  try { expectThrow(() => tool.assembleOverdrive(dir3), /独占一行|maps\.js/, '嵌套非独占行'); } finally { cleanup(dir3); }
  const dir4 = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js') + '{{OVERDRIVE:unknown.js}}\n'));
  try { expectThrow(() => tool.assembleOverdrive(dir4), /\{\{OVERDRIVE:unknown\.js\}\}/, '嵌套未知标记'); } finally { cleanup(dir4); }
  return '缺失/重复/非独占行/未知标记均失败';
});

check('maps.js 缺失、危险闭合、自身标记、无效 UTF-8、CRLF/无末尾换行均失败且保留旧入口', () => {
  needTool();
  const dir0 = fixture(d => fs.rmSync(path.join(d, 'src/overdrive/maps.js')));
  try { expectThrow(() => tool.assembleOverdrive(dir0), /maps\.js/, 'maps.js 缺失'); } finally { cleanup(dir0); }
  const dir1 = fixture(d => writeSrc(d, 'maps.js', readSrc(d, 'maps.js') + '</script>\n'));
  try {
    expectThrow(() => tool.assembleOverdrive(dir1), /maps\.js/, 'maps.js 危险闭合');
    const before = sha256(fs.readFileSync(path.join(dir1, 'overdrive.html')));
    expectThrow(() => tool.writeOverdrive(dir1), /maps\.js|<\/script/, 'maps.js 危险闭合写入');
    assert.equal(sha256(fs.readFileSync(path.join(dir1, 'overdrive.html'))), before, '写入失败应保留旧入口');
  } finally { cleanup(dir1); }
  const dir2 = fixture(d => writeSrc(d, 'maps.js', readSrc(d, 'maps.js') + NESTED.token + '\n'));
  try { expectThrow(() => tool.assembleOverdrive(dir2), /maps\.js/, 'maps.js 自身标记'); } finally { cleanup(dir2); }
  const dir3 = fixture(d => fs.writeFileSync(path.join(d, 'src/overdrive/maps.js'), Buffer.from([0xff, 0xfe, 0x0a])));
  try { expectThrow(() => tool.assembleOverdrive(dir3), /maps\.js/, 'maps.js 非 UTF-8'); } finally { cleanup(dir3); }
  const dir4 = fixture(d => writeSrc(d, 'maps.js', readSrc(d, 'maps.js').replace(/\n/g, '\r\n')));
  try { expectThrow(() => tool.assembleOverdrive(dir4), /maps\.js/, 'maps.js CRLF'); } finally { cleanup(dir4); }
  const dir5 = fixture(d => writeSrc(d, 'maps.js', readSrc(d, 'maps.js').replace(/\n$/, '')));
  try { expectThrow(() => tool.assembleOverdrive(dir5), /maps\.js/, 'maps.js 无末尾换行'); } finally { cleanup(dir5); }
  return 'maps.js 各失败路径已覆盖';
});

check('maps.js 修改后 check 失败，writeOverdrive 更新根入口并恢复一致', () => {
  needTool();
  const dir = fixture(d => writeSrc(d, 'maps.js', readSrc(d, 'maps.js') + '// nested maps changed\n'));
  try {
    assert.throws(() => tool.checkOverdrive(dir), /overdrive\.html|同步|一致/);
    const res = tool.writeOverdrive(dir);
    assert(res.bytes > 0);
    assert.equal(tool.checkOverdrive(dir).ok, true);
    assert(readSrc(dir, 'maps.js').includes('nested maps changed'));
    assert.equal(fs.readFileSync(path.join(dir, 'overdrive.html'), 'utf8').includes('nested maps changed'), true);
    return 'bytes=' + res.bytes;
  } finally { cleanup(dir); }
});

// ---- 4. 不同步检测与授权写入（临时夹具） ----
check('源码变化但根入口未同步时 check 失败并指明 overdrive.html', () => {
  needTool();
  const dir = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js') + '/* source changed */\n'));
  try {
    const msg = expectThrow(() => tool.checkOverdrive(dir), /overdrive\.html|同步|一致/, '不同步检查');
    assert(/overdrive\.html/.test(msg), '错误信息应包含 overdrive.html: ' + msg);
    return msg.slice(0, 120);
  } finally { cleanup(dir); }
});

check('writeOverdrive 原子更新临时根入口后 check 通过且无临时文件残留', () => {
  needTool();
  const dir = fixture(d => writeSrc(d, 'game.js', readSrc(d, 'game.js') + '/* source changed */\n'));
  try {
    assert.throws(() => tool.checkOverdrive(dir), /overdrive\.html|同步|一致/);
    const res = tool.writeOverdrive(dir);
    assert(res && res.bytes > 0, 'writeOverdrive 应返回元数据');
    assert.equal(tool.checkOverdrive(dir).ok, true, '写入后 check 应通过');
    assert(bufOf(fs.readFileSync(path.join(dir, 'overdrive.html'), 'utf8')).equals(bufOf(tool.assembleOverdrive(dir))));
    const leftovers = fs.readdirSync(dir).filter(f => f.includes('.tmp'));
    assert.equal(leftovers.length, 0, '不应遗留临时文件: ' + leftovers.join(','));
    return 'bytes=' + res.bytes;
  } finally { cleanup(dir); }
});

// ---- 5. 构建器预检（不写文件） ----
check('build-deploy.prepareDeploy 只读预检：不写产物、四块均压缩且语法/标签/id 完整', () => {
  needBuild();
  const deployPath = path.join(ROOT, '.deploy-overdrive/index.html');
  const pre = fs.existsSync(deployPath) ? { sha: sha256(fs.readFileSync(deployPath)), mtime: fs.statSync(deployPath).mtimeMs } : null;
  const r = buildDeploy.prepareDeploy();
  if (pre) {
    assert.equal(sha256(fs.readFileSync(deployPath)), pre.sha, 'prepareDeploy 不应写入部署产物');
    assert.equal(fs.statSync(deployPath).mtimeMs, pre.mtime, 'prepareDeploy 不应触碰部署产物');
  }
  const sourceHtml = fs.readFileSync(ROOT_HTML, 'utf8');
  const srcBlocks = parseBlocks(sourceHtml);
  const outBlocks = parseBlocks(r.html);
  assert.equal(outBlocks.length, 4, '部署 HTML 应保留 4 个块');
  for (let i = 0; i < 4; i++) {
    assert.equal(outBlocks[i].tag, srcBlocks[i].tag);
    assert.equal(outBlocks[i].tagText, srcBlocks[i].tagText, '部署块标签应保持不变 #' + i);
    assert(outBlocks[i].body.length > 0, '部署块正文不能为空 #' + i);
    assert(outBlocks[i].body.length < srcBlocks[i].body.length, '部署块应实际压缩并小于源码 #' + i);
    assert(!outBlocks[i].body.includes('\r\n'), '部署块不应含 CRLF #' + i);
    if (outBlocks[i].tag === 'script') {
      new vm.Script(outBlocks[i].body, { filename: 'deploy-block-' + i + '.js' });
    }
  }
  const ids = html => [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(ids(r.html), ids(sourceHtml), '部署 HTML 应保留全部元素 id');
  assert(!/<script\b[^>]+\bsrc\s*=/i.test(r.html), '部署 HTML 不应外链脚本');
  assert(!/<link\b[^>]+rel\s*=\s*["']?stylesheet/i.test(r.html), '部署 HTML 不应外链样式表');
  assert.equal(r.sourceBytes, fs.statSync(ROOT_HTML).size, 'sourceBytes 应为根入口大小');
  assert.equal(r.deployBytes, Buffer.byteLength(r.html));
  assert(r.deployBytes < r.sourceBytes, '部署产物应小于根入口');
  assert.equal(r.sha256, sha256(bufOf(r.html)));
  assert(r.gzipBytes > 0 && r.gzipBytes < r.deployBytes);
  assert(/^<!doctype html>/i.test(r.html), 'doctype 应规范化');
  assert(!/<!--/.test(r.html), '部署 HTML 应剥离 HTML 注释');
  return 'deploy=' + r.deployBytes + 'B gzip=' + r.gzipBytes + 'B sha=' + r.sha256.slice(0, 12);
});

check('build-deploy 在根入口与源码不同步时拒绝构建（不写文件）', () => {
  needBuild();
  const dir = fixture(d => writeSrc(d, 'daily.js', readSrc(d, 'daily.js') + '/* stale root guard */\n'));
  try {
    const msg = expectThrow(() => buildDeploy.prepareDeploy({ rootDir: dir }), /overdrive\.html|同步|一致/, '构建预检');
    assert(!fs.existsSync(path.join(dir, '.deploy-overdrive')), '预检失败不应创建部署目录');
    return msg.slice(0, 120);
  } finally { cleanup(dir); }
});

// ---- 6. 根入口自包含 ----
check('根入口为自包含单 HTML（无外部 CSS/JS 引入）', () => {
  const html = fs.readFileSync(ROOT_HTML, 'utf8');
  assert(/^<!doctype html>\n/i.test(html), '应以 doctype 开头');
  assert(html.endsWith('</html>\n'), '应以 </html>\\n 结尾');
  const blocks = parseBlocks(html);
  assert.equal(blocks.length, 4);
  assert.deepEqual(blocks.map(b => b.tagText), ['<style>', '<script>', '<script>', '<script>']);
  assert(!/<link\b[^>]+rel\s*=\s*["']?stylesheet/i.test(html), '不应引入外部样式表');
  assert(!/<script\b[^>]+\bsrc\s*=/i.test(html), '不应静态引入外部脚本');
  return '4 内联块，无外链样式/脚本标签';
});

// ---- 7. 完整拆分：固定有序嵌套片段清单与严格展开 ----
check('组装器导出固定 16 项嵌套片段清单，game.js 标记唯一、独占一行且顺序与清单一致', () => {
  needTool();
  assert(Array.isArray(tool.FRAGMENTS), '组装器缺少 FRAGMENTS 导出');
  assert.deepEqual(tool.FRAGMENTS.map(f => [f.token, f.file, f.host]), FRAGMENTS.map(f => [f.token, f.file, f.host]), 'FRAGMENTS 清单与计划不符');
  assert.deepEqual(tool.NESTED_PLACEHOLDERS.map(f => f.token), [NESTED.token], 'maps.js 兼容导出被破坏');
  const raw = readSrc(ROOT, 'game.js');
  let last = -1;
  for (const f of FRAGMENTS) {
    const n = raw.split(f.token).length - 1;
    assert.equal(n, 1, 'game.js 嵌套片段标记应唯一: ' + f.token + ' = ' + n);
    const i = raw.indexOf(f.token);
    assert(i > last, 'game.js 嵌套片段顺序错误: ' + f.token);
    assert(i === 0 || raw[i - 1] === '\n', 'game.js 嵌套标记未独占一行: ' + f.token);
    assert(raw[i + f.token.length] === '\n', 'game.js 嵌套标记未独占一行: ' + f.token);
    last = i;
  }
  const unknown = findReserved(raw).filter(t => !FRAGMENTS.some(f => f.token === t));
  assert.equal(unknown.length, 0, 'game.js 含未知嵌套标记: ' + unknown.join(','));
  return FRAGMENTS.length + ' 个有序片段';
});
function findReserved(text) {
  const out = [];
  const scan = /\{\{OVERDRIVE:[^{}]*\}\}/g;
  let m;
  while ((m = scan.exec(text))) out.push(m[0]);
  return out;
}

check('16 个嵌套片段文件有效、无占位符/危险闭合，按清单顺序展开后与当前根入口脚本正文逐字节一致', () => {
  needTool();
  const blocks = parseBlocks(fs.readFileSync(ROOT_HTML, 'utf8'));
  assert.equal(blocks.length, 4);
  const baselineScript = blocks[1].body.slice(1); // <script> 后的前导换行不属于 game.js 源码正文
  const raw = fs.readFileSync(path.join(SRC_DIR, 'game.js'));
  const gameSrc = raw.toString('utf8');
  assert(Buffer.from(gameSrc, 'utf8').equals(raw), 'game.js 不是有效 UTF-8');
  assert(gameSrc.startsWith(GAME_SKELETON_HEAD), 'game.js 闭包骨架头部变化');
  assert(gameSrc.endsWith(GAME_SKELETON_TAIL), 'game.js 闭包骨架尾部变化');
  assert.equal(gameSrc, GAME_SKELETON_HEAD + FRAGMENTS.map(f => f.token + '\n').join('') + GAME_SKELETON_TAIL, 'game.js 含未分类主体逻辑或标记顺序异常');
  let expected = GAME_SKELETON_HEAD;
  const sizes = [];
  for (const f of FRAGMENTS) {
    const file = path.join(SRC_DIR, f.file);
    assert(fs.existsSync(file), '缺少嵌套片段文件: ' + f.file);
    const buf = fs.readFileSync(file);
    const text = buf.toString('utf8');
    assert(Buffer.from(text, 'utf8').equals(buf), f.file + ' 不是有效 UTF-8');
    assert(text.length > 0 && text.endsWith('\n') && !text.includes('\r\n'), f.file + ' 换行/空文件异常');
    assert(!/<\/script/i.test(text), f.file + ' 含危险闭合片段');
    assert.equal(findReserved(text).length, 0, f.file + ' 含递归/循环占位符');
    expected += text;
    sizes.push(f.file + '=' + buf.length);
  }
  expected += GAME_SKELETON_TAIL;
  assert(bufOf(expected).equals(bufOf(baselineScript)), '片段顺序拼接与当前根入口脚本正文不一致');
  const assembled = tool.assembleOverdrive();
  assert(bufOf(assembled).equals(fs.readFileSync(ROOT_HTML)), '内存组装与当前根入口不一致');
  assert.equal(sha256(bufOf(assembled)), EXPECTED_STAGE_ENTRY_SHA256, '内存组装与当前阶段入口基线哈希不一致');
  return sizes.join(' ');
});

check('多片段缺失/重复/乱序/未知/非独占行标记均报错且不污染真实入口', () => {
  needTool();
  const rootBefore = sha256(fs.readFileSync(ROOT_HTML));
  const t1 = '缺失', t2 = '重复', t3 = '乱序', t4 = '未知', t5 = '非独占行';
  const dirs = [];
  const mutate = (fn) => {
    const d = fixture(fn);
    dirs.push(d);
    return d;
  };
  try {
    const d1 = mutate(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(FRAGMENTS[5].token + '\n', '')));
    expectThrow(() => tool.assembleOverdrive(d1), new RegExp('缺失.*' + FRAGMENTS[5].file.replace('.', '\\.')), t1);
    const d2 = mutate(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(FRAGMENTS[1].token + '\n', FRAGMENTS[1].token + '\n' + FRAGMENTS[1].token + '\n')));
    expectThrow(() => tool.assembleOverdrive(d2), new RegExp('重复.*' + FRAGMENTS[1].file.replace('.', '\\.')), t2);
    const d3 = mutate(d => {
      const a = FRAGMENTS[4].token, b = FRAGMENTS[6].token, s = readSrc(d, 'game.js');
      writeSrc(d, 'game.js', s.replace(a, '__SWAP__').replace(b, a).replace('__SWAP__', b));
    });
    expectThrow(() => tool.assembleOverdrive(d3), /顺序|order/, t3);
    const d4 = mutate(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(FRAGMENTS[15].token + '\n', FRAGMENTS[15].token + '\n{{OVERDRIVE:rogue.js}}\n')));
    expectThrow(() => tool.assembleOverdrive(d4), /\{\{OVERDRIVE:rogue\.js\}\}/, t4);
    const d5 = mutate(d => writeSrc(d, 'game.js', readSrc(d, 'game.js').replace(FRAGMENTS[0].token + '\n', 'x' + FRAGMENTS[0].token + '\n')));
    expectThrow(() => tool.assembleOverdrive(d5), /独占一行/, t5);
    assert.equal(sha256(fs.readFileSync(ROOT_HTML)), rootBefore, '失败路径不得触碰真实根入口');
    return t1 + '/' + t2 + '/' + t3 + '/' + t4 + '/' + t5 + ' 均拒绝';
  } finally { for (const d of dirs) cleanup(d); }
});

check('嵌套片段缺失、危险闭合、递归/循环引用、无效 UTF-8、CRLF、无末尾换行均失败且保留旧入口', () => {
  needTool();
  const dirs = [];
  const mutate = (fn) => { const d = fixture(fn); dirs.push(d); return d; };
  try {
    const d0 = mutate(d => fs.rmSync(path.join(d, 'src/overdrive/race-modes.js')));
    expectThrow(() => tool.assembleOverdrive(d0), /race-modes\.js/, '片段缺失');
    const d1 = mutate(d => writeSrc(d, 'race-modes.js', readSrc(d, 'race-modes.js') + '</script>\n'));
    expectThrow(() => tool.assembleOverdrive(d1), /race-modes\.js/, '片段危险闭合');
    const before1 = sha256(fs.readFileSync(path.join(d1, 'overdrive.html')));
    expectThrow(() => tool.writeOverdrive(d1), /race-modes\.js|<\/script/, '危险闭合写入');
    assert.equal(sha256(fs.readFileSync(path.join(d1, 'overdrive.html'))), before1, '写入失败应保留旧入口');
    assert.equal(fs.readdirSync(d1).filter(f => f.includes('.tmp')).length, 0, '不应遗留临时文件');
    const d2 = mutate(d => writeSrc(d, 'game-audio.js', readSrc(d, 'game-audio.js') + FRAGMENTS[1].token + '\n'));
    expectThrow(() => tool.assembleOverdrive(d2), /game-audio\.js|递归|循环|占位符/, '自身递归引用');
    const d3 = mutate(d => writeSrc(d, 'game-world.js', readSrc(d, 'game-world.js') + FRAGMENTS[9].token + '\n'));
    expectThrow(() => tool.assembleOverdrive(d3), /game-world\.js|递归|循环|占位符/, '跨片段循环引用');
    const d4 = mutate(d => fs.writeFileSync(path.join(d, 'src/overdrive/game-track.js'), Buffer.from([0xff, 0xfe, 0x0a])));
    expectThrow(() => tool.assembleOverdrive(d4), /game-track\.js/, '片段非 UTF-8');
    const d5 = mutate(d => writeSrc(d, 'game-controls.js', readSrc(d, 'game-controls.js').replace(/\n/g, '\r\n')));
    expectThrow(() => tool.assembleOverdrive(d5), /game-controls\.js/, '片段 CRLF');
    const d6 = mutate(d => writeSrc(d, 'game-records.js', readSrc(d, 'game-records.js').replace(/\n$/, '')));
    expectThrow(() => tool.assembleOverdrive(d6), /game-records\.js/, '片段无末尾换行');
    return '缺失/危险闭合/递归/循环/编码/换行失败路径均覆盖';
  } finally { for (const d of dirs) cleanup(d); }
});

check('任一嵌套片段修改后 check 失败，writeOverdrive 仅在夹具内更新且真实入口不变', () => {
  needTool();
  const rootBefore = sha256(fs.readFileSync(ROOT_HTML));
  const dir = fixture(d => writeSrc(d, 'game-vehicles.js', readSrc(d, 'game-vehicles.js') + '// nested fragment changed\n'));
  try {
    assert.throws(() => tool.checkOverdrive(dir), /overdrive\.html|同步|一致/);
    const res = tool.writeOverdrive(dir);
    assert(res.bytes > 0);
    assert.equal(tool.checkOverdrive(dir).ok, true);
    assert(fs.readFileSync(path.join(dir, 'overdrive.html'), 'utf8').includes('nested fragment changed'));
    assert.equal(sha256(fs.readFileSync(ROOT_HTML)), rootBefore, '夹具写入不得触碰真实入口');
    return 'bytes=' + res.bytes;
  } finally { cleanup(dir); }
});

const failed = results.filter(r => !r.ok);
console.log('SUMMARY ' + (results.length - failed.length) + '/' + results.length + ' passed, ' + failed.length + ' failed');
if (failed.length) {
  console.log('FAILED: ' + failed.map(r => r.name).join(' | '));
  process.exit(1);
}
