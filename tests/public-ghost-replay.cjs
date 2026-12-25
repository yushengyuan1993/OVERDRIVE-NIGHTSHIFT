// 合成影子仅参与绘制；个人最佳比较仍读取原纪录。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i);return html.slice(i,j)}
const api=vm.runInNewContext(`let trial=true,trialBest=null,publicRaceGhost=null,elapsed=.05,hero={finish:0,d:3};
 const sampleStep=3,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t,min=Math.min,floor=Math.floor;
 ${part('function sampleGhost(){','function say(')}
 ({set:(own,pub)=>{trialBest=own;publicRaceGhost=pub},sampleGhost,trialDelta})`);
const personal={time:.2,samples:[[0,0,0,0],[100,0,0,0],[200,0,0,0]]};
const shared={time:.2,samples:[[0,100,0,0],[100,100,0,0],[200,100,0,0]]};
api.set(personal,null);assert.equal(api.sampleGhost().x,0);
api.set(personal,shared);assert.equal(api.sampleGhost().x,1,'收到并验证的公开影子用于绘制');
assert.equal(api.trialDelta(),-.05,'实时个人差距仍以自己的最佳为准');
api.set(null,shared);assert.equal(api.sampleGhost().x,1,'没有个人影子时也可显示公开影子');
console.log('通过：公开影子绘制与个人最佳比较隔离');
