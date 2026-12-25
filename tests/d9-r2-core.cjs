// R2 的固定种子、三种风格、安全回退及独立几何约束；不接触玩家存档或云端。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('function generateCourseV2('),'应实现 R2 三风格生成器');assert(html.includes('function parseRouteCode('),'地图码需要版本化解析');
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`({generateCourse,generateCourseV2,parseRouteCode,r2Fallback,makeTrack,findBends,clearRoute})`].join('\n'));
const specs=[['H',0],['T',1],['M',2]],sharpStats={H:[],T:[],M:[]},heights={H:[],T:[],M:[]};
for(const [style,n] of specs)for(let i=0;i<40;i++){
 const seed=(Math.imul(i+1,2654435761)+n)>>>0,c=api.generateCourseV2(seed,style),parsed=api.parseRouteCode(c.code);
 assert.equal(parsed.version,2);assert.equal(parsed.style,style);assert.equal(parsed.seed,seed);assert.equal(c.id,'random-'+c.code);assert.equal(c.style,style);
 assert(c.points.length>=2000&&c.points.length<=2700&&c.points.length%6===0);assert(c.turns.length>=6&&c.turns.length<=9);
 assert(c.outline.length>3&&c.pads.length>0);assert(c.points.every(p=>p.p.every(Number.isFinite)&&p.f.every(Number.isFinite)&&p.r.every(Number.isFinite)));
 let minHeight=Infinity,maxHeight=-Infinity;for(let j=0;j<c.points.length;j+=3){const p=c.points[j];assert(Math.abs(p.k)<=.0235&&Math.abs(p.f[1])<=.205&&p.p[1]>=10,'曲率、坡度、高度');minHeight=Math.min(minHeight,p.p[1]);maxHeight=Math.max(maxHeight,p.p[1]);}
 for(let j=0;j<c.points.length;j+=12)for(let k=j+96;k<c.points.length;k+=12){if(c.points.length-(k-j)<96)continue;const a=c.points[j].p,b=c.points[k].p;assert(Math.hypot(a[0]-b[0],a[2]-b[2])>=64,'非邻段净空')}
 assert(api.clearRoute(c.points,c.turns),'内侧道路边界不可翻折');const count=c.turns.filter(t=>t.sharp).length;sharpStats[style].push(count);heights[style].push(maxHeight-minHeight);
 assert.equal(JSON.stringify(c),JSON.stringify(api.generateCourseV2(seed,style)),'相同码必须完全复现');
}
assert(Math.max(...sharpStats.H)<=2,'高速风格急弯上限');assert(Math.min(...sharpStats.T)>=3,'技术风格应有足够急弯');assert(Math.min(...heights.M)>=30,'山地风格有可见高差');
for(const [style] of specs){const k=api.r2Fallback(style),p=api.makeTrack(k),b=api.findBends(p);assert(api.clearRoute(p,b),'回退必须自身通过完整安全检查');assert(p.every(x=>Number.isFinite(x.p[0])));const sharp=b.filter(t=>t.sharp).length,ys=p.map(x=>x.p[1]);if(style==='H')assert(sharp<=2);if(style==='T')assert(sharp>=3);if(style==='M')assert(Math.max(...ys)-Math.min(...ys)>=31)}
for(const x of ['R2-X-0000001','R2-H-ZZZZZZZ','R1-XYZ','R2-H-000000!'])assert.equal(api.parseRouteCode(x),null,'非法或溢出码必须拒绝');
assert.equal(api.parseRouteCode('R1-0000001').version,1);assert.equal(api.generateCourse(1).code,'R1-0000001');
console.log('通过：120 个 R2 种子、三风格、独立几何约束、复现和安全回退');
