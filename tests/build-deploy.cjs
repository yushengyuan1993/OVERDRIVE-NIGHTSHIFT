// node tests/build-deploy.cjs —— 生成 .deploy-overdrive/index.html
// 先由 src/overdrive 源码内存组装，并校验根入口 overdrive.html 与源码逐字节一致；
// 再沿用保守压缩：剥离 HTML 注释与标签间空白，完整保留 <script>/<style> 内部文本
// （避免破坏 JS 模板字符串/CSS/正则）。这样 gzip 前体积下降，且语义零改动。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { assembleOverdrive, PLACEHOLDERS } = require('../tools/assemble-overdrive.cjs');

const ROOT = path.resolve(__dirname, '..');

function compressHtml(sourceHtml) {
  let html = sourceHtml;
  // 用占位符保护 <script> 与 <style> 内容，压缩其余部分。
  const protectedBlocks = [];
  html = html.replace(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, tag, body) => {
    const token = '\u0000BLOCK' + protectedBlocks.length + '\u0000';
    protectedBlocks.push(m);
    return token;
  });
  if (protectedBlocks.length !== PLACEHOLDERS.length) {
    throw new Error('受保护脚本/样式块数量异常: 期望 ' + PLACEHOLDERS.length + '，实际 ' + protectedBlocks.length);
  }
  // 去 HTML 注释（保留条件注释的兼容性不需要；该应用无 IE 兼容需求）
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

module.exports = { compressHtml, prepareDeploy, main, ROOT };
