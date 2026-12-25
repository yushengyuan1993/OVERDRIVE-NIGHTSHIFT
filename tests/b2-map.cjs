// 对真实 SVG 路线函数验证开放路线不闭合，旧环线仍闭合。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const run=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),section('function drawRoute(', '// 切关时只重建'),`(open)=>{const p={setAttribute(k,v){this[k]=v}},o={setAttribute(k,v){this[k]=v}};setTrack(0,open?forestCourse:undefined);drawRoute(p,o,path2D);return {d:p.d,first:path2D[0],last:path2D.at(-1),endpoint:at(L).p}}`].join('\n'));
const open=run(true),closed=run(false);assert(!open.d.endsWith('Z'),'单程预览不连接起点和终点');assert(closed.d.endsWith('Z'),'旧环线保持闭合');assert(Math.hypot(open.first[0]-open.last[0],open.first[1]-open.last[1])>.1,'预览起终点不同');
console.log('通过：开放路径不闭合，旧环线保留闭合');

const preview=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),`(()=>{setTrack(2);const pts=makeOpenTrack(forestCourse.knots),line=mapRoute(pts,true);setTrack(0,forestCourse);return {line,actual:path2D};})()`].join('\n'));assert.equal(JSON.stringify(preview.line),JSON.stringify(preview.actual),'面板预览必须和开赛后的实际路线一致');console.log('通过：首页预览与实际单程路线一致');
