// 超限环线 · 单 HTML 组装器（完整源码拆分：固定有序嵌套片段 + 4 个顶层块）
// 将 src/overdrive/template.html 的 4 个占位符按固定顺序替换为独立源码正文；
// 组装前先在 game.js 的固定有序嵌套占位符处按原闭包顺序展开 16 个源码片段，
// 再在内存中还原 overdrive.html。片段是原位置、原文本切片，不是独立模块作用域。
// 用法：
//   node tools/assemble-overdrive.cjs --check   只读校验根入口与源码一致（不写文件）
//   node tools/assemble-overdrive.cjs --write   显式授权后生成根入口（先写临时文件再原子替换）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 仓库根目录由脚本自身位置决定，不依赖调用时 cwd。
const REPO_ROOT = path.resolve(__dirname, '..');
const TEMPLATE_REL = 'src/overdrive/template.html';
const ROOT_HTML_REL = 'overdrive.html';

const PLACEHOLDERS = [
  { token: '{{OVERDRIVE:game.css}}', file: 'game.css', tag: 'style' },
  { token: '{{OVERDRIVE:game.js}}', file: 'game.js', tag: 'script' },
  { token: '{{OVERDRIVE:daily.js}}', file: 'daily.js', tag: 'script' },
  { token: '{{OVERDRIVE:account.js}}', file: 'account.js', tag: 'script' },
];
// 固定、可审计的嵌套片段清单：顺序即原始闭包内的执行顺序，禁止自动发现或任意路径包含。
const FRAGMENTS = [
  { token: '{{OVERDRIVE:game-bootstrap.js}}', file: 'game-bootstrap.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-audio.js}}', file: 'game-audio.js', host: 'game.js' },
  { token: '{{OVERDRIVE:game-vehicles.js}}', file: 'game-vehicles.js', host: 'game.js' },
  { token: '{{OVERDRIVE:maps.js}}', file: 'maps.js', host: 'game.js' },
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
// 兼容既有 maps.js 调用方：保留仅含 maps.js 的历史导出；完整清单由 FRAGMENTS 提供。
const NESTED_PLACEHOLDERS = [FRAGMENTS.find(f => f.file === 'maps.js')];
const KNOWN_TOKENS = new Set(PLACEHOLDERS.map(p => p.token));
const KNOWN_NESTED_TOKENS = new Set(FRAGMENTS.map(p => p.token));
const ALL_KNOWN_TOKENS = new Set([...KNOWN_TOKENS, ...KNOWN_NESTED_TOKENS]);
const PLACEHOLDER_SCAN = /\{\{OVERDRIVE:[^{}]*\}\}/g;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readExactUtf8(absPath, label) {
  let buf;
  try {
    buf = fs.readFileSync(absPath);
  } catch (e) {
    throw new Error(`读取失败: ${label} (${e.code || 'ERROR'})`);
  }
  const text = buf.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(buf)) {
    throw new Error(`文件不是有效 UTF-8: ${label}`);
  }
  return { buf, text };
}

function validateTemplate(template, templateLabel) {
  const unknown = [];
  let m;
  PLACEHOLDER_SCAN.lastIndex = 0;
  while ((m = PLACEHOLDER_SCAN.exec(template))) {
    if (!KNOWN_TOKENS.has(m[0])) unknown.push(m[0]);
  }
  if (unknown.length) {
    throw new Error(`模板包含未知占位符: ${unknown.join(', ')}（文件 ${templateLabel}）`);
  }
  const positions = new Map();
  let lastPos = -1;
  for (const p of PLACEHOLDERS) {
    const count = template.split(p.token).length - 1;
    if (count === 0) throw new Error(`占位符缺失: ${p.token}（文件 ${templateLabel}）`);
    if (count > 1) throw new Error(`占位符重复: ${p.token}（文件 ${templateLabel}，出现 ${count} 次）`);
    const pos = template.indexOf(p.token);
    const lineStart = pos === 0 || template[pos - 1] === '\n';
    const lineEnd = template[pos + p.token.length] === '\n';
    if (!lineStart || !lineEnd) {
      throw new Error(`占位符必须独占一行: ${p.token}（文件 ${templateLabel}）`);
    }
    if (pos <= lastPos) {
      throw new Error(`占位符顺序错误: ${p.token} 必须位于前一占位符之后（文件 ${templateLabel}）`);
    }
    positions.set(p.token, pos);
    lastPos = pos;
  }
  return positions;
}

function validateSourceBody(text, rel, tag) {
  if (!text.length) throw new Error(`源码为空: ${rel}`);
  if (!text.endsWith('\n')) throw new Error(`源码缺少末尾换行: ${rel}`);
  if (text.includes('\r\n')) throw new Error(`源码包含 CRLF 换行: ${rel}`);
  const closingRe = new RegExp('</' + tag, 'i');
  if (closingRe.test(text)) {
    throw new Error(`源码包含危险闭合片段 </${tag}: ${rel}`);
  }
}

function findReservedTokens(text) {
  const out = [];
  let m;
  PLACEHOLDER_SCAN.lastIndex = 0;
  while ((m = PLACEHOLDER_SCAN.exec(text))) out.push(m[0]);
  return out;
}

function expandGameSource(rootDir, gameRaw) {
  const gameRel = 'src/overdrive/game.js';
  const unknown = findReservedTokens(gameRaw).filter(t => !KNOWN_NESTED_TOKENS.has(t));
  if (unknown.length) {
    throw new Error(`game.js 包含未知占位符: ${unknown.join(', ')}（文件 ${gameRel}）`);
  }
  // 先统一校验每个标记在宿主中出现且仅出现一次、独占一行，并按固定清单顺序排列。
  const positions = [];
  let lastPos = -1, prevFile = '';
  for (const f of FRAGMENTS) {
    const count = gameRaw.split(f.token).length - 1;
    if (count === 0) throw new Error(`嵌套片段占位符缺失: ${f.token}（文件 ${gameRel}，对应 ${f.file}）`);
    if (count > 1) throw new Error(`嵌套片段占位符重复: ${f.token}（文件 ${gameRel}，出现 ${count} 次）`);
    const pos = gameRaw.indexOf(f.token);
    const lineStart = pos === 0 || gameRaw[pos - 1] === '\n';
    const lineEnd = gameRaw[pos + f.token.length] === '\n';
    if (!lineStart || !lineEnd) {
      throw new Error(`嵌套片段占位符必须独占一行: ${f.token}（文件 ${gameRel}）`);
    }
    if (pos <= lastPos) {
      throw new Error(`嵌套片段顺序错误: ${f.token} 必须位于 ${prevFile} 的占位符之后（文件 ${gameRel}）`);
    }
    positions.push(pos);
    lastPos = pos;
    prevFile = f.file;
  }
  // 严格按固定清单展开：每个片段独占一行、只展开一次，禁止片段内出现任何占位符（递归/环）。
  const fragments = [];
  let expanded = gameRaw;
  for (let i = FRAGMENTS.length - 1; i >= 0; i--) {
    const f = FRAGMENTS[i];
    const rel = 'src/overdrive/' + f.file;
    const { buf, text } = readExactUtf8(path.join(rootDir, rel), rel);
    validateSourceBody(text, rel, 'script');
    const reserved = findReservedTokens(text);
    if (reserved.length) {
      throw new Error(`嵌套片段包含保留占位符 ${reserved[0]}（禁止递归/环形/跨宿主引用）: ${rel}`);
    }
    fragments.unshift({ ...f, rel, body: text, sha256: sha256(buf), bytes: buf.length });
    expanded = expanded.slice(0, positions[i]) + text + expanded.slice(positions[i] + f.token.length + 1);
  }
  const maps = fragments.find(f => f.file === 'maps.js');
  return {
    raw: gameRaw, text: expanded, rel: gameRel,
    mapsRel: maps.rel, mapsText: fragments[FRAGMENTS.findIndex(f => f.file === 'maps.js')].body,
    mapsSha256: maps.sha256, fragments,
  };
}

function readSources(rootDir) {
  const sources = [];
  for (const p of PLACEHOLDERS) {
    const rel = 'src/overdrive/' + p.file;
    const { buf, text } = readExactUtf8(path.join(rootDir, rel), rel);
    validateSourceBody(text, rel, p.tag);
    if (p.file === 'game.js') {
      const expanded = expandGameSource(rootDir, text);
      sources.push({ ...p, rel, buf, rawText: text, text: expanded.text, mapsRel: expanded.mapsRel, mapsSha256: expanded.mapsSha256, fragments: expanded.fragments, sha256: sha256(buf) });
    } else {
      const reserved = findReservedTokens(text);
      if (reserved.length) throw new Error(`源码包含保留占位符 ${reserved[0]}: ${rel}`);
      sources.push({ ...p, rel, buf, text, sha256: sha256(buf) });
    }
  }
  return sources;
}

/**
 * 内存组装完整 HTML；不写文件。
 * @param {string} [rootDir] 仓库根目录（默认由脚本路径推导）
 * @returns {string}
 */
function assembleOverdrive(rootDir = REPO_ROOT) {
  const tplPath = path.join(rootDir, TEMPLATE_REL);
  const { text: template } = readExactUtf8(tplPath, TEMPLATE_REL);
  const positions = validateTemplate(template, TEMPLATE_REL);
  const sources = readSources(rootDir);

  let out = '';
  let cursor = 0;
  for (const s of sources) {
    const pos = positions.get(s.token);
    out += template.slice(cursor, pos);
    out += s.text;
    cursor = pos + s.token.length + 1; // 占位符自身及其行尾换行被源码正文（自带末尾换行）替换
  }
  out += template.slice(cursor);

  // 组装后自检：标签块数量/顺序/属性不变，正文与（game.js 展开全部分片后的）源码逐字节一致。
  const blockRe = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const blocks = [];
  let bm;
  while ((bm = blockRe.exec(out))) blocks.push({ tag: bm[1].toLowerCase(), tagText: bm[0].slice(0, bm[0].indexOf('>') + 1), body: bm[2] });
  if (blocks.length !== sources.length) {
    throw new Error(`组装结果标签块数量异常: 期望 ${sources.length}，实际 ${blocks.length}`);
  }
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    if (blocks[i].tag !== s.tag) {
      throw new Error(`组装结果标签顺序异常: 期望 <${s.tag}>，实际 <${blocks[i].tag}>（文件 ${s.rel}）`);
    }
    if (blocks[i].tagText !== '<' + s.tag + '>') {
      throw new Error(`组装结果标签属性异常: ${blocks[i].tagText}（文件 ${s.rel}）`);
    }
    if (!Buffer.from(blocks[i].body, 'utf8').equals(Buffer.concat([Buffer.from('\n'), Buffer.from(s.text, 'utf8')]))) {
      throw new Error(`组装结果正文不一致: ${s.rel}`);
    }
  }
  const leftover = findReservedTokens(out);
  if (leftover.length) {
    throw new Error(`组装结果残留未展开占位符: ${leftover[0]}`);
  }
  return out;
}

/**
 * 只读比较内存组装结果与根入口。
 */
function checkOverdrive(rootDir = REPO_ROOT) {
  const assembled = assembleOverdrive(rootDir);
  const { buf: actual, text } = readExactUtf8(path.join(rootDir, ROOT_HTML_REL), ROOT_HTML_REL);
  const expected = Buffer.from(assembled, 'utf8');
  if (!actual.equals(expected)) {
    throw new Error(
      `根入口 overdrive.html 与 src/overdrive 源码不一致（期望 sha256=${sha256(expected)}，实际 sha256=${sha256(actual)}）；` +
      '请获得授权后运行 node tools/assemble-overdrive.cjs --write'
    );
  }
  return { ok: true, bytes: actual.length, sha256: sha256(actual), textLength: text.length };
}

/**
 * 组装并原子替换根入口（仅在显式授权后由 CLI --write 调用）。
 */
function writeOverdrive(rootDir = REPO_ROOT) {
  const assembled = assembleOverdrive(rootDir);
  const dst = path.join(rootDir, ROOT_HTML_REL);
  const tmp = path.join(rootDir, '.overdrive.html.tmp-' + process.pid + '-' + Date.now());
  try {
    fs.writeFileSync(tmp, assembled, 'utf8');
    const readBack = fs.readFileSync(tmp);
    if (!readBack.equals(Buffer.from(assembled, 'utf8'))) {
      throw new Error('临时文件回读不一致');
    }
    fs.renameSync(tmp, dst);
  } catch (e) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    throw new Error(`生成 overdrive.html 失败，旧入口保持不变: ${e.message}`);
  }
  return { wrote: true, path: dst, bytes: Buffer.byteLength(assembled, 'utf8'), sha256: sha256(Buffer.from(assembled, 'utf8')) };
}

function main(argv) {
  const args = argv.slice(2);
  if (args.length !== 1 || (args[0] !== '--check' && args[0] !== '--write')) {
    console.error('用法: node tools/assemble-overdrive.cjs --check|--write');
    process.exitCode = 2;
    return;
  }
  try {
    if (args[0] === '--check') {
      const r = checkOverdrive();
      console.log(`overdrive.html 与源码一致（${r.bytes} bytes，sha256 ${r.sha256}）`);
    } else {
      const r = writeOverdrive();
      console.log(`已生成 overdrive.html（${r.bytes} bytes，sha256 ${r.sha256}）`);
    }
  } catch (e) {
    console.error('[assemble-overdrive] ' + e.message);
    process.exitCode = 1;
  }
}

if (require.main === module) main(process.argv);

module.exports = { assembleOverdrive, checkOverdrive, writeOverdrive, PLACEHOLDERS, NESTED_PLACEHOLDERS, FRAGMENTS, REPO_ROOT };
