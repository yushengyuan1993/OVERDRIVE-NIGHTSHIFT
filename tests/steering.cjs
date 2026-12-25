// node tests/steering.cjs
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// 从单文件游戏加载实际物理和点按逻辑，跳过 WebGL、音频和界面初始化。
const html = fs.readFileSync(path.join(__dirname, '../overdrive.html'), 'utf8');
function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert(a >= 0 && b > a, start);
  return html.slice(a, b);
}
const simulateInput = vm.runInNewContext([
  section('const PI=', '// AUDIO AND MESH'),
  section('const courseCatalog=', '// ENGINE'),
  section('function steerTap(', 'function release('),
  'setTrack(0); selections.set(course.id, "clear");',
  '(' + run.toString() + ')'
].join('\n'));

function run({frames, reverse=false, timed=false, car=0, level=1, speed=78, dir=1, bend=false, start=0, brake=false}) {
  selected=car; difficulty=level; resetRace(timed); phase='race';
  // 固定采样点，隔离坡度、弯道变化、对手碰撞与加速带。
  cars.length=1; hero.d=bend?210:0; hero.v=speed; hero.x=start;
  if(!bend) ahead(4).k=0;
  function press(sign) {
    keys.clear();
    if(!sign)return;
    const action=sign>0?'right':'left';
    keys.add(action); steerTap(action);
  }
  function step() {
    human(hero,1/120);
    hero.x+=hero.dx/120;
  }
  press(dir);
  for(let i=0;i<frames;i++)step();
  const x=(dir||1)*hero.x, sliding=drift.dir;
  press(reverse?-dir:0);
  if(brake)keys.add('brake');
  let ticks=0;
  do { step(); ticks++; } while(ticks<240 && (!reverse || hero.dx*dir>0));
  return {x, extra:(dir||1)*hero.x-x, ms:reverse?ticks*1000/120:null, sliding, boost:hero.power};
}

const tap = simulateInput({frames:0});
const turn = simulateInput({frames:24});
const reverse = simulateInput({frames:36, reverse:true});
console.table({tap, turn, reverse});
assert(tap.extra>0.2 && tap.extra<1, '帧间点按应产生小幅微调');
assert(turn.x>1 && turn.extra>0 && turn.extra<1.25, '0.2 秒短按起效及时，松手后少滑');
assert(reverse.ms<110 && reverse.extra<0.65, '反打及时抵消原方向侧移');
assert(simulateInput({frames:36,reverse:true,brake:true}).ms<110, '同时刹车仍可及时反打');
const nearWall = {frames:12,start:7};
const edge = [0,1,2].map(level=>simulateInput({...nearWall,level}).x);
assert(edge[0]<edge[1] && edge[1]<edge[2], '朝护栏转向时，休闲辅助最强，极限不干预');
assert.equal(simulateInput({...nearWall,dir:-1}).x,simulateInput({...nearWall,dir:-1,level:2}).x);
const coast = {frames:12,start:-7,dir:0,bend:true};
assert(simulateInput(coast).x>simulateInput({...coast,level:2}).x, '松手后也要减缓朝外侧护栏的滑动');
assert(simulateInput({frames:0,speed:120}).extra<tap.extra, '高速点按保持稳定');
for(let car=0;car<6;car++) {
  for(let level=0;level<3;level++) {
    for(const speed of [78,120]) {
      const args={frames:36, reverse:true, car, level, speed};
      const right=simulateInput(args), left=simulateInput({...args,dir:-1});
      assert.equal(right.x,left.x);
      assert.equal(right.ms,left.ms);
      assert(right.ms<=140 && right.x>1 && right.extra<0.9, JSON.stringify(args));
    }
  }
  assert.equal(simulateInput({frames:10,car,bend:true}).sliding,0);
  assert(simulateInput({frames:90,car,bend:true}).boost>0);
  assert.equal(simulateInput({frames:90,car,bend:true,reverse:true}).boost,0);
}
const trial = simulateInput({frames:24,timed:true});
assert(Math.abs(trial.x-0.786923)<0.00001 && Math.abs(trial.extra-2.469873)<0.00001);
console.log('转向、换向、漂移和计时赛检查通过');
