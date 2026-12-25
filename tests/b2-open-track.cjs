// B2：检验开放道路的真实几何，而非浏览器或存档。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const core=section('const PI=','// AUDIO AND MESH');
const code=section('const courseCatalog=','// ENGINE');
const api=vm.runInNewContext([core,code,`({open:typeof makeOpenTrack==='function'?makeOpenTrack:null,makeTrack,courses})`].join('\n'));
assert(api.open,'应提供独立开放道路几何，不能把末端连接回起点');
const knots=[[0,10,0],[0,10,100],[0,10,200],[0,10,300]];
const track=api.open(knots);
assert(track.length>=300&&track.length<=302,'直线路径应按米采样');
assert(Math.abs(track[0].p[2])<1e-6&&Math.abs(track.at(-1).p[2]-300)<1e-6,'开放路线保留两个不同端点');
assert(track.every((p,i)=>Number.isFinite(p.p[2])&&(!i||p.p[2]>=track[i-1].p[2])),'末端不应折返');
assert(track.every(p=>p.f[2]>.99),'端点方向不能被闭环回程污染');
assert.equal(api.courses.length,6,'旧固定六图身份和锦标赛序列保持不变');
console.log('通过：单程采样、端点方向与旧六图隔离');
