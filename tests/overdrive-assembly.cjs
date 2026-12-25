// node tests/overdrive-assembly.cjs
// HTML 解构第一阶段一致性测试：模板 + 4 个源码块内存重组与根入口逐字节一致，
// 并验证缺失/重复/乱序占位符、危险闭合片段、源码与入口不同步、写入失败保护等失败路径。
// 本测试只在系统临时目录创建合成夹具，不修改真实源码，不触发生成或部署构建。
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TOOL = path.join(ROOT, 'tools/assemble-overdrive.cjs');
const SRC_DIR = path.join(ROOT, 'src/overdrive');
const TEMPLATE = path.join(SRC_DIR, 'template.html');
const ROOT_HTML = path.join(ROOT, 'overdrive.html');
const PHASE1_BASELINE_SHA256 = '692ad1a5e5e925aafef283605b19d66a20a03ef802b693a52ccd16fc1a476607';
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
  for (const f of ['template.html', ...PLACEHOLDERS.map(p => p.file)]) {
    fs.copyFileSync(path.join(SRC_DIR, f), path.join(dir, 'src/overdrive', f));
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

check('四个源码文件存在、为有效 UTF-8、以 LF 结尾且对应根入口标签正文', () => {
  const rootBuf = fs.readFileSync(ROOT_HTML);
  const blocks = parseBlocks(rootBuf.toString('utf8'));
  assert.equal(blocks.length, 4);
  const details = [];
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
    const expectedBody = '\n' + text;
    assert(bufOf(blocks[i].body).equals(bufOf(expectedBody)), p.file + ' 与根入口对应标签正文不一致');
    assert.equal(sha256(raw), sha256(bufOf(expectedBody.slice(1))), p.file + ' 内容哈希不一致');
    details.push(p.file + '=' + raw.length);
  }
  return details.join(' ');
});

check('内存重组与拆分前基线及根入口逐字节一致', () => {
  needTool();
  const assembled = tool.assembleOverdrive();
  assert.equal(typeof assembled, 'string', 'assembleOverdrive 应返回字符串');
  const rootBuf = fs.readFileSync(ROOT_HTML);
  assert(bufOf(assembled).equals(rootBuf), '内存重组与根入口不一致');
  assert.equal(sha256(bufOf(assembled)), PHASE1_BASELINE_SHA256, '内存重组与第一阶段基线哈希不一致');
  return sha256(bufOf(assembled));
});

// ---- 2. --check 只读与不同工作目录 ----
check('--check 在仓库目录与系统临时目录只读通过且不修改文件', () => {
  const before = Object.fromEntries([ROOT_HTML, TEMPLATE, ...PLACEHOLDERS.map(p => path.join(SRC_DIR, p.file))]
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
check('build-deploy.prepareDeploy 只读预检：不写产物、四个受保护块与源码逐字节一致', () => {
  needBuild();
  const deployPath = path.join(ROOT, '.deploy-overdrive/index.html');
  const pre = fs.existsSync(deployPath) ? { sha: sha256(fs.readFileSync(deployPath)), mtime: fs.statSync(deployPath).mtimeMs } : null;
  const r = buildDeploy.prepareDeploy();
  if (pre) {
    assert.equal(sha256(fs.readFileSync(deployPath)), pre.sha, 'prepareDeploy 不应写入部署产物');
    assert.equal(fs.statSync(deployPath).mtimeMs, pre.mtime, 'prepareDeploy 不应触碰部署产物');
  }
  const srcBlocks = parseBlocks(fs.readFileSync(ROOT_HTML, 'utf8'));
  const outBlocks = parseBlocks(r.html);
  assert.equal(outBlocks.length, 4, '部署 HTML 应保留 4 个块');
  for (let i = 0; i < 4; i++) {
    assert.equal(outBlocks[i].tag, srcBlocks[i].tag);
    assert.equal(outBlocks[i].body, srcBlocks[i].body, '部署块正文应与源码逐字节一致 #' + i);
    assert.equal(outBlocks[i].tagText, srcBlocks[i].tagText, '部署块标签应保持不变 #' + i);
  }
  assert.equal(r.sourceBytes, fs.statSync(ROOT_HTML).size, 'sourceBytes 应为根入口大小');
  assert.equal(r.deployBytes, Buffer.byteLength(r.html));
  assert.equal(r.sha256, sha256(bufOf(r.html)));
  assert(r.gzipBytes > 0);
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

const failed = results.filter(r => !r.ok);
console.log('SUMMARY ' + (results.length - failed.length) + '/' + results.length + ' passed, ' + failed.length + ' failed');
if (failed.length) {
  console.log('FAILED: ' + failed.map(r => r.name).join(' | '));
  process.exit(1);
}
