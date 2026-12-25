// 开赛桥接只接受与预览赛道长度完全匹配的轨迹，不覆盖个人最佳。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const api=vm.runInNewContext(`let phase='home',previewRoute={code:'R1-0000001',points:Array(6)},publicRaceGhost=null,trialBest={time:1},started=0;
 const sampleStep=3,window={},climates={clear:{}},isDailyRouteCode=x=>x==='R1-0000001',selectRoute=()=>{},start=()=>{started++;publicRaceGhost=null};
 ${part('function validPublicGhost(', '// PUBLIC GHOST VALIDATION END')}
 ${part('window.OD={','loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);')}
 ({od:window.OD,get:()=>({publicRaceGhost,trialBest,started})})`);
const samples=[[0,0,0,0],[100,0,0,0],[200,0,0,0]],good={time_ms:200,samples};
assert.equal(api.od.canPlayPublicGhost('R1-0000001',good),true);
assert.equal(api.od.canPlayPublicGhost('R1-0000001',{time_ms:200,samples:samples.slice(1)}),false);
assert.equal(api.od.startChallenge('R1-0000001','clear','x',()=>{},good),true);
assert.equal(api.get().publicRaceGhost.time,.2);assert.equal(api.get().trialBest.time,1);
assert.equal(api.od.startChallenge('R1-0000001','clear','x',()=>{},{time_ms:200,samples:samples.slice(1)}),false,'损坏影子不能开赛或替换为个人影子');
assert.equal(api.get().started,1);
console.log('通过：开赛前轨迹长度及格式校验，个人纪录保留');
