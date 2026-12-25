// 变更前固定六景观 R1 的完整生成结果，包含路线、材质、弯道、加速带与预览。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm'),crypto=require('crypto');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i);return html.slice(i,j)}
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),'({generateCourse})'].join('\n'));
const samples=[
 [1,0,'78b199fa6a760f0ba108d392d677c70364e26b45cdf5373b0796b0067c7ff064'],
 [4,1,'b46b3862cd2174eda449630e35b06b3515aa0b09a3ac25c4216dd595a473e2a3'],
 [17,2,'a4486ced5527592265f8a3cdc215a40088ea374debd80ea685544e429e4a4668'],
 [16,3,'946ea7e9b037d1f78d55ac17dd715b8ab65a9a5a8954c3429d3a938fb64dab77'],
 [48,4,'ef97a53bd1bc225320c0ef27d83db9f4de4c65b6b16f513d02ee899d992ea8b9'],
 [8,5,'cfe316f5130b517c2164e942ff103e735a63b60879e382a40736a57dfa129c46']
];
for(const [seed,theme,expected] of samples){const course=api.generateCourse(seed);assert.equal(course.theme,theme);assert.equal(crypto.createHash('sha256').update(JSON.stringify(course)).digest('hex'),expected,'R1 '+seed+' 完整生成数据必须与变更前一致')}
console.log('通过：六景观 R1 生成数据与变更前完整样本一致');
