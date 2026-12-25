// 注入候选连续失败，验证真实生成器走受检回退，并保留不同地图码身份。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const source=part('const courseCatalog=','// ENGINE'),hook='function r2Accept(candidate,style){';assert(source.includes(hook));
const modified=source.replace(hook,'let forcedFailures=32;function r2Accept(candidate,style){if(forcedFailures>0){forcedFailures--;return false}');
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),modified,`({generateCourseV2,clearRoute,reset:()=>{forcedFailures=32}})`].join('\n'));
for(const style of ['H','T','M']){api.reset();const c=api.generateCourseV2(123,style);assert.equal(c.tries,33,'必须实际进入回退');assert(api.clearRoute(c.points,c.turns),'回退路线不能跳过安全验证');assert.equal(c.style,style);assert.equal(c.code,'R2-'+style+'-000003F')}
console.log('通过：强制 32 次失败后，三风格实际进入安全回退');
