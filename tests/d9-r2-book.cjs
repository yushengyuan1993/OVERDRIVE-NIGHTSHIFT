// 使用隔离内存存档和真实地图册函数验证 R1/R2 兼容、载入与淘汰边界。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function part(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
assert(html.includes('function generateRouteByCode('),'地图码应按版本载入');assert(html.includes('function isDailyRouteCode('),'每日赛须单独限制 R1');
const api=vm.runInNewContext([part('const PI=','// AUDIO AND MESH'),part('const courseCatalog=','// ENGINE'),`const values={'nightshift-maps-v1':JSON.stringify({stars:['R1-0000001','R2-H-0000001'],recent:['R2-T-0000002']})},localStorage=values;
Object.defineProperties(values,{getItem:{value:k=>Object.hasOwn(values,k)?values[k]:null},setItem:{value:(k,v)=>{values[k]=String(v)}},removeItem:{value:k=>{delete values[k]}}});
setTrack(0);const crypto={getRandomValues:a=>{a[0]=42;return a}};const boxes=new Map(),$=id=>{if(!boxes.has(id))boxes.set(id,{children:[],replaceChildren(){this.children=[]},append(v){this.children.push(v)}});return boxes.get(id)};
const document={createElement:()=>({children:[],setAttribute(){},append(...v){this.children.push(...v)},onclick:null})};let chosenRoute=null;const selectRoute=v=>{chosenRoute=v};`,part('const suffix=id=>','function showRouteLabel()'),part('function routeList(', 'function renderBook()'),part('function shuffleRoute()',"$('shuffle').onclick"),`({validCode,isDailyRouteCode,generateRouteByCode,routeList,rememberRoute,stars,recent,values,setRecent:v=>{recent=v},boxes,getSelected:()=>chosenRoute,shuffleRoute,setCourse:c=>setTrack(0,generateRouteByCode(c))})`].join('\n'));
assert(api.validCode('R1-0000001')&&api.validCode('R2-H-0000001')&&api.validCode('R2-T-0000002')&&api.validCode('R2-M-0000003'));
assert(api.isDailyRouteCode('R1-0000001'));assert(!api.isDailyRouteCode('R2-H-0000001'),'每日不接受 R2');assert.equal(api.stars.length,2,'保留 R1/R2 收藏');assert.equal(api.recent[0],'R2-T-0000002');
api.setCourse('R2-T-0000002');api.shuffleRoute();assert.equal(api.getSelected().style,'T','换一张应保留当前 R2 风格');
assert.equal(api.generateRouteByCode('R1-0000001').code,'R1-0000001');assert.equal(api.generateRouteByCode('R2-M-0000003').style,'M');assert.throws(()=>api.generateRouteByCode('R2-Z-0000001'));
api.routeList('list',['R1-0000001','R2-H-0000001','R2-T-0000002']);const buttons=api.boxes.get('list').children;assert.equal(buttons.length,3);buttons[1].onclick();assert.equal(api.getSelected().code,'R2-H-0000001');
const stale='R2-T-0000002';api.values.setItem('nightshift-trial-v1-random-'+stale,'OLD');api.values.setItem('nightshift-trial-v2-random-'+stale+'-weather-rain','OLD2');api.values.setItem('nightshift-trial-v2-random-'+stale+'X','KEEP');
api.setRecent(['R1-0000002','R1-0000003','R1-0000004','R1-0000005','R1-0000006','R1-0000007','R1-0000008','R1-0000009',stale]);api.rememberRoute();assert(api.values.getItem('nightshift-trial-v1-random-'+stale)===null);assert(api.values.getItem('nightshift-trial-v2-random-'+stale+'-weather-rain')===null);assert.equal(api.values.getItem('nightshift-trial-v2-random-'+stale+'X'),'KEEP');
console.log('通过：R1/R2 地图册、地图码载入、每日赛隔离及定向清理');
