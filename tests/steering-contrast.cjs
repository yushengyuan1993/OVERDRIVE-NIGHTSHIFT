// 基于实际色值和按钮前景选择，检查渐进舵量 0～100% 的 WCAG 对比度。
// 浏览器渲染、过渡与视觉表现另交 WorkBuddy 验证。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
const match=html.match(/setProperty\('--steer-ink',\s*([^;]+)\);/);
assert(match,'找到游戏实际图标颜色表达式');
const ink=vm.runInNewContext(`strength=>(${match[1]})`);
function rgb(hex){assert(/^#[0-9a-f]{6}$/i.test(hex),hex);return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function luminance(c){const v=c.map(n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]}
function contrast(a,b){const [lo,hi]=[luminance(a),luminance(b)].sort((x,y)=>x-y);return (hi+.05)/(lo+.05)}
const cyan=html.match(/--cyan:(#[0-9a-f]{6})/i),mix=html.match(/background:color-mix\(in srgb,var\(--cyan\) var\(--steer-level,100%\),(#[0-9a-f]{6})\)/i);
assert(cyan&&mix,'找到实际渐进背景色');
const bright=rgb(cyan[1]),dark=rgb(mix[1]);
let min=Infinity,minAt=0;
for(let i=0;i<=10000;i++){
 const strength=i/10000;
 const bg=dark.map((v,k)=>Math.round(v*(1-strength)+bright[k]*strength));
 const value=contrast(bg,rgb(ink(strength)));
 if(value<min){min=value;minAt=strength}
 assert(value>=4.5,`舵量 ${(strength*100).toFixed(2)}% 对比度 ${value.toFixed(3)} 低于 4.5:1`);
}
assert(/#touch #steering button\{[^}]*transition\s*:\s*none/.test(html),'方向按钮颜色应立即切换，避免背景过渡时对比度降低');
console.log(`通过：0～100% 舵量对比度最低 ${min.toFixed(3)}:1（${(minAt*100).toFixed(2)}%）`);
