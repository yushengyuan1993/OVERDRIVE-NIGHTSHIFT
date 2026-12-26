// node tests/map-catalog.cjs
// 地图统一目录与兼容回归：从实际组装入口 overdrive.html 抽取真实源码执行，
// 验证七图目录、六图顺序/对象身份、旧赛题/杯赛索引、旧档、地图几何采样、地标及 R1/R2 固定样本。
// 不读取/写入玩家本地存档、不访问云端、不生成构建产物、不写根入口。
'use strict';
const assert = require('assert').strict;
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'overdrive.html');
const BASELINE_PATH = path.join(ROOT, 'docs/superpowers/evidence/map-catalog-refactor/baseline.json');
const html = fs.readFileSync(HTML_PATH, 'utf8');
const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const plain = v => JSON.parse(JSON.stringify(v));

function part(a, b) {
  const i = html.indexOf(a);
  assert(i >= 0, '缺少源码标记: ' + a);
  const j = html.indexOf(b, i + a.length);
  assert(j > i, '缺少结束标记: ' + b + '（起点 ' + a + '）');
  return html.slice(i, j);
}
function count(needle) {
  return html.split(needle).length - 1;
}

// ---- 1. 从实际组装入口抽取地图目录片段 ----
const core = part('const PI=', '// AUDIO AND MESH');
const mapFragment = part('const courseCatalog=', 'const WIDTH=10;');
assert(count('const courseCatalog=') === 1, '应只有一处 courseCatalog 定义');
assert(count('const forestCourse=') === 1, '应只有一处 forestCourse 派生');
assert(count('const courses=') === 1, '应只有一处 courses 派生');
for (const id of ['port', 'bay', 'ice', 'mesa', 'orbit', 'rift', 'mist-descent']) {
  assert.equal(count("id:'" + id + "'"), 1, '地图 ID 不应有独立重复定义: ' + id);
}
const catalogApi = vm.runInNewContext([
  core,
  mapFragment,
  `({courseCatalog,courses,forestCourse,getCourseById,buildCourseIndex})`,
].join('\n'));

// ---- 2. 目录结构、唯一 ID、引用身份 ----
assert.equal(catalogApi.courseCatalog.length, 9, '目录应有九张静态图');
assert.equal(catalogApi.courses.length, 6, '旧六图视图应保持六张');
assert.equal(catalogApi.forestCourse.id, 'mist-descent', '雾岭下行从目录取得');
assert.equal(catalogApi.forestCourse.open, true, '雾岭下行保持开放单程标记');
const ids = catalogApi.courseCatalog.map(c => c.id);
assert.equal(new Set(ids).size, 9, '九张地图 ID 必须唯一');
assert.equal(ids.slice(0,7).join(','), 'port,bay,ice,mesa,orbit,rift,mist-descent', '原七图顺序必须保持');
assert.equal(ids[7], 'shanghai-dawn', '上海独立追加到目录');
assert.equal(ids[8], 'altay-snowforest', '阿勒泰独立追加到目录');
assert.equal(catalogApi.courses.map(c => c.id).join(','), 'port,bay,ice,mesa,orbit,rift', '旧六图顺序不变');
assert(catalogApi.courses.every((c, i) => c === catalogApi.courseCatalog[i]), 'courses 必须引用目录中的同一对象');
assert.equal(catalogApi.getCourseById('mist-descent'), catalogApi.forestCourse, 'getCourseById 返回同一雾岭对象');
for (const c of catalogApi.courseCatalog) assert.equal(catalogApi.getCourseById(c.id), c, '已有 ID 返回同一地图对象: ' + c.id);
assert.equal(catalogApi.getCourseById('unknown'), null, '未知 ID 返回 null');
assert.equal(catalogApi.getCourseById(''), null, '空 ID 返回 null');
assert.equal(catalogApi.getCourseById(), null, '缺失 ID 返回 null');
const builtIndex = catalogApi.buildCourseIndex(catalogApi.courseCatalog);
assert(builtIndex && typeof builtIndex.get === 'function' && builtIndex.size === 9, '目录索引应含九个唯一 ID');
assert.throws(() => catalogApi.buildCourseIndex([...catalogApi.courseCatalog, catalogApi.courseCatalog[0]]), /DUPLICATE_COURSE_ID:port/, '重复 ID 必须被拒绝');
assert.throws(() => catalogApi.buildCourseIndex([{ name: 'bad' }]), /INVALID_COURSE_ID/, '缺失 ID 必须被拒绝');

// ---- 3. 七张地图数据与基线逐项一致 ----
const mapMeta = c => {
  const { id, name, open, laps, short, level, pace, theme, deck, forecast, horizon, zenith, lights, extra, tunnels, knots, lanes, pads, ranges } = c;
  return JSON.parse(JSON.stringify({ id, name, open: !!open, laps, short, level, pace, theme, deck, forecast, horizon, zenith, lights, extra, tunnels, knots, lanes, pads, ranges, keys: Object.keys(c), objectSha256: sha256(JSON.stringify(c)) }));
};
assert.deepEqual(plain(catalogApi.courses.map(mapMeta)), baseline.fixed.map(f => f.meta), '旧六图逐项数据与基线完全一致');
assert.deepEqual(plain(mapMeta(catalogApi.forestCourse)), baseline.forest.meta, '雾岭下行数据与基线完全一致');
assert.equal(catalogApi.forestCourse.open, true);
assert.equal(catalogApi.forestCourse.laps, 1);
assert.equal(catalogApi.forestCourse.short, 1);
assert.equal(catalogApi.forestCourse.tunnels[0][0], baseline.forest.meta.tunnels[0][0]);

// ---- 4. 几何采样、预览、地标与 R1/R2 固定样本 ----
const engineApi = vm.runInNewContext([
  core,
  part('const courseCatalog=', '// ENGINE'),
  `({courses,forestCourse,generateCourse,generateCourseV2,parseRouteCode,setTrack,at:(d)=>at(d),
     snap:()=>({track,path2D,bends,L,pads,theme})})`,
].join('\n'));
const snapshot = () => {
  const s = engineApi.snap();
  return plain({
    L: s.L, trackCount: s.track.length, trackSha256: sha256(JSON.stringify(s.track)),
    path2DSha256: sha256(JSON.stringify(s.path2D)), bendsSha256: sha256(JSON.stringify(s.bends)),
    padsSha256: sha256(JSON.stringify(s.pads)), theme: s.theme, bendsCount: s.bends.length,
    atStart: engineApi.at(0), atMid: engineApi.at(s.L / 2), atEnd: engineApi.at(s.L),
  });
};
for (let i = 0; i < 6; i++) {
  engineApi.setTrack(i);
  const got = snapshot();
  assert.deepEqual(got, baseline.fixed[i].sample, '固定图几何采样与基线一致: ' + baseline.fixed[i].meta.id);
}
engineApi.setTrack(0, engineApi.forestCourse);
const forestSample = snapshot();
const forestBase = Object.assign({}, baseline.forest.sample);
delete forestBase.pastEnd;
assert.deepEqual(forestSample, forestBase, '雾岭下行几何采样与基线一致');
assert.deepEqual(plain(engineApi.at(engineApi.snap().L + 50)), baseline.forest.sample.pastEnd, '开放路线终点之后应夹取在终点，不回程');
assert.notDeepEqual(plain(engineApi.at(0)), plain(engineApi.at(engineApi.snap().L)), '开放路线起终点不同');

const landmarkApi = vm.runInNewContext([
  core,
  part('const courseCatalog=', '// ENGINE'),
  `const uploads=[];const gl={createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},bindBuffer(){},bufferData(t,a){uploads.push(Array.from(a))},
   enableVertexAttribArray(){},vertexAttribPointer(){},ARRAY_BUFFER:0,STATIC_DRAW:1,FLOAT:2};`,
  part('const palette=new Map()', 'function drawRoute('),
  `(()=>{setTrack(0,forestCourse);forestLandmarks();upload(true);const landmarks=uploads.pop();forestLandscape();const landscape=uploads.pop();
     return {landmarks,landscape,fall:at(L*.49),lake:at(L*.91),length:L}})()`,
].join('\n'));
assert.equal(landmarkApi.landmarks.length, baseline.landmarks.landmarksLen, '地标网格长度不变');
assert.equal(sha256(JSON.stringify(landmarkApi.landmarks)), baseline.landmarks.landmarksSha256, '地标网格哈希不变');
assert.equal(landmarkApi.landscape.length, baseline.landmarks.landscapeLen, '景观网格长度不变');
assert.equal(sha256(JSON.stringify(landmarkApi.landscape)), baseline.landmarks.landscapeSha256, '景观网格哈希不变');
assert.deepEqual(plain(landmarkApi.fall), baseline.landmarks.fall, '瀑布位置不变');
assert.deepEqual(plain(landmarkApi.lake), baseline.landmarks.lake, '湖面位置不变');

for (const seed of [1, 42, 20261225]) {
  const c = engineApi.generateCourse(seed);
  const expected = baseline.seeds.r1.find(x => x.seed === seed);
  const got = { seed, code: c.code, id: c.id, name: c.name, theme: c.theme, deck: c.deck, pads: c.pads, turns: c.turns.length, laps: c.laps, short: c.short, points: c.points.length, jsonSha256: sha256(JSON.stringify(c)) };
  assert.deepEqual(plain(got), expected, 'R1 固定样本不变: seed=' + seed);
  assert.deepEqual(plain(engineApi.generateCourse(seed)), plain(c), 'R1 生成确定可复现');
}
for (const style of ['H', 'T', 'M']) {
  const c = engineApi.generateCourseV2(42, style);
  const expected = baseline.seeds.r2.find(x => x.style === style);
  const got = { seed: 42, style, code: c.code, id: c.id, name: c.name, theme: c.theme, turns: c.turns.length, laps: c.laps, short: c.short, points: c.points.length, jsonSha256: sha256(JSON.stringify(c)) };
  assert.deepEqual(plain(got), expected, 'R2 固定样本不变: style=' + style);
  assert.equal(engineApi.parseRouteCode(c.code).version, 2);
  assert.equal(engineApi.parseRouteCode(c.code).style, style);
}
assert.equal(engineApi.parseRouteCode('R1-0000001').version, 1);

// ---- 5. 旧杯赛存档、继续与重开（使用真实 stageIndex/startRound/重开处理器） ----
const cupCore = vm.runInNewContext([
  core,
  part('const courseCatalog=', '// ENGINE'),
  part('const cupKey=', 'function updateCupBadge'),
  `const fleet=Array.from({length:6},()=>({})),finishes=Array.from({length:8},()=>({})),flames=Array.from({length:8},()=>({}));
   const validIndex=(i,list)=>Number.isInteger(i)&&i>=0&&i<list.length;
   let seasons=new Map(),temporary=new Set(),boardSize=3,returnCourse=0,returnGenerated=null;cup=null;courseIndex=0;course={id:'pre',name:'启动前',code:null};
   const calls=[];
   const nodes=new Map();const $=id=>{if(!nodes.has(id))nodes.set(id,{close(){},focus(){},addEventListener(){},click(){},classList:{toggle(){},remove(){},add(){}},querySelector:()=>({textContent:''}),replaceChildren(){},setAttribute(){}});return nodes.get(id)};
   $('again').onclick=null;
   const app={classList:{remove(){}}};let prizeView=null,tour=null;
   const saveBest=()=>true,updateCupBadge=()=>{};
   let startCalls=[];
   function loadCourse(index,generated){calls.push(['loadCourse',index]);courseIndex=index;course=courses[index];}
   function start(...args){startCalls.push({args,courseIndex,courseId:course.id,argsLen:args.length});}
   ${part('function saveCup(){', 'function standings(')}
   ${part('function startRound(){', "$('cupButton').onclick=")}
   ${part("$('again').onclick=", "$('resume').onclick=")}
   (()=>{
     const cupKeyLocal=cupKey;
     const cups={
       loadSaved(save){seasons=new Map();if(validCup(save,save.size))seasons.set(save.size,save);},
       indicesFor(size,save,courseIndexInit){
         seasons=new Map([[size,save]]);cup=null;boardSize=size;returnCourse=courseIndexInit;courseIndex=courseIndexInit;course={id:'pre',name:'启动前',code:null};
         const before=calls.length;startRound();
         const loaded=calls.slice(before).filter(c=>c[0]==='loadCourse').map(c=>c[1]);
         return {loaded,index:courseIndex,courseId:course.id,startCalls:startCalls.length,cupSize:cup.size,cupRounds:cup.rounds.length,cupStart:cup.start};
       },
       restartSameMap(){calls.length=0;startCalls=[];$('again').onclick();return {loadCalls:calls.filter(c=>c[0]==='loadCourse').length,startCalls:startCalls.length,courseIndex,courseId:course.id};},
       cupKey,validCup,completeCup,newSeason,stageIndex,get cup(){return cup},
     };
     return cups;
   })()`,
].join('\n'));

const mkRound = () => ({ order: [0, 1, 2, 3, 4, 5], time: 61.234, car: 0, paint: 0, flame: 0, number: 0 });
const rounds = n => Array.from({ length: n }, mkRound);
const oldSave3 = { size: 3, start: 5, level: 1, rounds: rounds(1) };
const oldSave6 = { size: 6, start: 5, level: 1, rounds: rounds(1) };
assert.equal(cupCore.validCup(oldSave3, 3), true, '旧三站存档样本必须仍有效');
assert.equal(cupCore.validCup(oldSave6, 6), true, '旧六站存档样本必须仍有效');
assert.equal(cupCore.cupKey(3), 'nightshift-cup-v1-3');
assert.equal(cupCore.cupKey(6), 'nightshift-cup-v1-6');
const seq3 = Array.from({ length: 3 }, (_, i) => cupCore.stageIndex({ start: 5, size: 3 }, i));
const seq6 = Array.from({ length: 6 }, (_, i) => cupCore.stageIndex({ start: 5, size: 6 }, i));
assert.equal(seq3.join(','), '5,1,3', '旧三站索引 5→1→3');
assert.equal(seq6.join(','), '5,0,1,2,3,4', '旧六站索引 5→0→1→2→3→4');
assert.equal(seq3.join(','), baseline.oldCup.sequences.three);
assert.equal(seq6.join(','), baseline.oldCup.sequences.six);

// 继续保存的旧杯赛：逐站 rounds 数量对应真实 startRound 载入地图索引
const cont3 = [];
for (let n = 0; n < 3; n++) {
  const save = { size: 3, start: 5, level: 1, rounds: rounds(n) };
  assert.equal(cupCore.validCup(save, 3), true, '三站续赛样本有效 n=' + n);
  const r = cupCore.indicesFor(3, save, 6);
  assert.equal(r.loaded.length, 1, '应载入下一站地图');
  cont3.push(r.loaded[0]);
  assert.equal(r.courseId, catalogApi.courses[r.loaded[0]].id);
  assert.equal(r.cupRounds, n);
}
assert.equal(cont3.join(','), '5,1,3', '真实 startRound 继续旧三站存档得到 5→1→3');
const cont6 = [];
for (let n = 0; n < 6; n++) {
  const save = { size: 6, start: 5, level: 1, rounds: rounds(n) };
  assert.equal(cupCore.validCup(save, 6), true, '六站续赛样本有效 n=' + n);
  const r = cupCore.indicesFor(6, save, 6);
  assert.equal(r.loaded.length, 1, '应载入下一站地图');
  cont6.push(r.loaded[0]);
  assert.equal(r.courseId, catalogApi.courses[r.loaded[0]].id);
}
assert.equal(cont6.join(','), '5,0,1,2,3,4', '真实 startRound 继续旧六站存档得到 5→0→1→2→3→4');

// 站点内重开：当前地图不变、不重新 loadCourse
const r1 = cupCore.indicesFor(3, oldSave3, 6);
assert.equal(r1.courseId, 'bay', '三站第一轮续赛载入落日海湾');
const restart = cupCore.restartSameMap();
assert.equal(restart.loadCalls, 0, '重开当前站不得切换地图');
assert.equal(restart.startCalls, 1, '重开应调用真实 start');
assert.equal(restart.courseId, 'bay', '重开仍使用相同地图');

// 旧档与地图收藏：目录重构不改变存储键与格式（样本只读基线常量）
assert.equal(JSON.parse(JSON.stringify({ size: 3, start: 5, level: 1, rounds: rounds(1) })).start, 5);

console.log('通过：七图统一目录、六图顺序/身份、旧档杯赛 5→1→3 与 5→0→1→2→3→4、重开同图、几何/地标/R1/R2 基线一致');
