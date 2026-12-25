// node tests/build-deploy.cjs —— 生成 .deploy-overdrive/index.html
// 先由 src/overdrive 源码内存组装，并校验根入口 overdrive.html 与源码逐字节一致；
// 再压缩：HTML 去除注释与标签间空白，内联 JS 使用 terser、CSS 使用 csso 做保守压缩
// （保留脚本顶层名称与浏览器语义；本地根入口 overdrive.html 仍是未压缩源码，可离线直开）。
// 构建期依赖见 package.json（terser/csso），首次需运行 npm install。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { assembleOverdrive, PLACEHOLDERS } = require('../tools/assemble-overdrive.cjs');

const ROOT = path.resolve(__dirname, '..');

let terserCliPath = null;
let cssoLib = null;

function loadMinifiers() {
  if (!terserCliPath) {
    try {
      terserCliPath = require.resolve('terser/bin/terser');
    } catch (e) {
      throw new Error('缺少构建期依赖 terser；请先在项目根目录运行 npm install（见 package.json）');
    }
  }
  if (!cssoLib) {
    try {
      cssoLib = require('csso');
    } catch (e) {
      throw new Error('缺少构建期依赖 csso；请先在项目根目录运行 npm install（见 package.json）');
    }
  }
}

function minifyJs(code) {
  loadMinifiers();
  const r = spawnSync(process.execPath, [terserCliPath, '--compress', '--mangle', '--format', 'comments=false'], {
    input: code,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    throw new Error('terser 压缩脚本失败: ' + String(r.stderr || r.stdout || '').trim().slice(0, 500));
  }
  const out = r.stdout.trim();
  if (!out) throw new Error('terser 输出为空');
  if (/<\/script/i.test(out)) throw new Error('压缩脚本包含危险闭合 </script');
  return out;
}

function minifyCss(code) {
  loadMinifiers();
  const r = cssoLib.minify(code, { restructure: false });
  if (r.errors && r.errors.length) {
    throw new Error('csso 压缩样式失败: ' + String(r.errors[0]).slice(0, 500));
  }
  const out = String(r.css || '').trim();
  if (!out) throw new Error('csso 输出为空');
  if (/<\/style/i.test(out)) throw new Error('压缩样式包含危险闭合 </style');
  return out;
}

function compressHtml(sourceHtml) {
  let html = sourceHtml;
  // 用占位符保护 <script> 与 <style>，逐个压缩正文后再嵌入；其余 HTML 按原规则压缩。
  const protectedBlocks = [];
  html = html.replace(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, tag) => {
    const open = m.match(/^<(script|style)\b[^>]*>/i)[0];
    const close = m.match(/<\/(script|style)>$/i)[0];
    const body = m.slice(open.length, m.length - close.length);
    const minifiedBody = tag.toLowerCase() === 'style' ? minifyCss(body) : minifyJs(body);
    const token = '\u0000BLOCK' + protectedBlocks.length + '\u0000';
    protectedBlocks.push(open + minifiedBody + close);
    return token;
  });
  if (protectedBlocks.length !== PLACEHOLDERS.length) {
    throw new Error('受保护脚本/样式块数量异常: 期望 ' + PLACEHOLDERS.length + '，实际 ' + protectedBlocks.length);
  }
  // 去 HTML 注释（应用不含条件注释兼容需求）
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  // 标签之间的空白折叠为单个空格，标签紧邻处去空格
  html = html.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
  // doctype 规范化
  html = html.replace(/^<!DOCTYPE html>/i, '<!doctype html>');
  // 还原受保护块（函数替换避免正文中的 $ 序列被当作替换模式）
  protectedBlocks.forEach((block, i) => {
    html = html.replace('\u0000BLOCK' + i + '\u0000', () => block);
  });
  return html;
}

/**
 * 只读准备部署 HTML：内存组装 → 校验根入口同步 → 压缩。不写任何文件。
 */
function prepareDeploy(options = {}) {
  const rootDir = options.rootDir || ROOT;
  const assembled = assembleOverdrive(rootDir);
  const rootPath = path.join(rootDir, 'overdrive.html');
  let rootBuf;
  try {
    rootBuf = fs.readFileSync(rootPath);
  } catch (e) {
    throw new Error('读取根入口 overdrive.html 失败: ' + (e.code || 'ERROR'));
  }
  const assembledBuf = Buffer.from(assembled, 'utf8');
  if (!rootBuf.equals(assembledBuf)) {
    throw new Error(
      '根入口 overdrive.html 与 src/overdrive 源码不一致，拒绝构建部署产物；' +
      '请获得授权后运行 node tools/assemble-overdrive.cjs --write'
    );
  }
  const html = compressHtml(assembled);
  return {
    rootDir,
    sourceBytes: assembledBuf.length,
    deployBytes: Buffer.byteLength(html),
    gzipBytes: zlib.gzipSync(Buffer.from(html)).length,
    sha256: crypto.createHash('sha256').update(html).digest('hex'),
    html,
  };
}

function main() {
  const result = prepareDeploy();
  const dst = path.join(ROOT, '.deploy-overdrive/index.html');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, result.html);
  console.log('src bytes:', result.sourceBytes);
  console.log('deploy bytes:', result.deployBytes);
  console.log('gzip bytes:', result.gzipBytes);
  console.log('sha256:', result.sha256);
}

if (require.main === module) main();

module.exports = { compressHtml, minifyJs, minifyCss, prepareDeploy, main, ROOT };
