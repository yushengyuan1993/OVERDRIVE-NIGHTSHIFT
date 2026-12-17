// node tests/build-deploy.cjs —— 生成 .deploy-overdrive/index.html
// 保守压缩：剥离 HTML 注释与标签间空白，完整保留 <script>/<style> 内部文本（避免破坏 JS 模板字符串/CSS/正则）。
// 这样 gzip 前体积下降，且语义零改动；部署版用同一套浏览器回归验证。
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const src = path.join(__dirname, '../overdrive.html');
const dst = path.join(__dirname, '../.deploy-overdrive/index.html');
let html = fs.readFileSync(src, 'utf8');

// 用占位符保护 <script> 与 <style> 内容，压缩其余部分。
const protectedBlocks = [];
html = html.replace(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, tag, body) => {
  const token = '\u0000BLOCK' + protectedBlocks.length + '\u0000';
  protectedBlocks.push(m);
  return token;
});
// 去 HTML 注释（保留条件注释的兼容性不需要；该应用无 IE 兼容需求）
html = html.replace(/<!--[\s\S]*?-->/g, '');
// 标签之间的空白折叠为单个空格，标签紧邻处去空格
html = html.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
// doctype 规范化
html = html.replace(/^<!DOCTYPE html>/i, '<!doctype html>');
// 还原受保护块
protectedBlocks.forEach((block, i) => { html = html.replace('\u0000BLOCK' + i + '\u0000', block); });

fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, html);
const sha = crypto.createHash('sha256').update(html).digest('hex');
const gzipSize = require('zlib').gzipSync(Buffer.from(html)).length;
console.log('src bytes:', fs.statSync(src).size);
console.log('deploy bytes:', Buffer.byteLength(html));
console.log('gzip bytes:', gzipSize);
console.log('sha256:', sha);
