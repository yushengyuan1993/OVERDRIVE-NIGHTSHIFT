// 使用模拟 Web Audio 检查连续音效、通道和生命周期，不证明真实听感。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const code=fs.readFileSync(require('path').join(__dirname,'../src/overdrive/game-audio.js'),'utf8')
 .replace('return {enable,update,cue,sync,level,volumes};','return {enable,update,cue,sync,level,volumes,inspect:()=>({ctx,rig,channels,stage,count:sources.size})};');
const api=vm.runInNewContext([`
 class Param{constructor(){this.value=0}setTargetAtTime(v){this.value=v}setValueAtTime(v){this.value=v}linearRampToValueAtTime(v){this.value=v}exponentialRampToValueAtTime(v){this.value=v}cancelScheduledValues(){}}
 class Node{constructor(){this.connections=[];this.gain=new Param();this.frequency=new Param();this.Q=new Param();this.pan=new Param();this.delayTime=new Param();this.threshold=new Param();this.ratio=new Param();this.knee=new Param();this.attack=new Param();this.release=new Param()}connect(node){this.connections.push(node)}start(){}stop(){}}
 class Audio{constructor(){this.currentTime=0;this.sampleRate=16;this.state='suspended';this.destination=new Node()}resume(){return Promise.resolve()}createGain(){return new Node()}createBiquadFilter(){return new Node()}createDynamicsCompressor(){return new Node()}createBuffer(){return {getChannelData(){return new Float32Array(32)}}}createBufferSource(){return new Node()}createOscillator(){return new Node()}createStereoPanner(){return new Node()}createDelay(){return new Node()}}
 const window={AudioContext:Audio},document={hidden:false},setInterval=()=>1,clearInterval=()=>{};
 const {min,max,abs,sin,floor}=Math;const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
 let phase='race',selected=0,theme=0,course={id:'shanghai-dawn',deck:0},hero={d:10,v:70,x:0},L=100,cars=[],weather={rain:0,wet:0,snow:0,wind:0},elapsed=0;
 const shelterAt=d=>d>=40&&d<=48?.5:0,pavementAt=()=>0,modelOf=()=>0;
`,code,`({synth,phase:p=>{phase=p},hidden:v=>{document.hidden=v},course:id=>{course.id=id},deck:i=>{course.deck=i},position:d=>{hero.d=d},clock:t=>{synth.inspect().ctx.currentTime=t}})`].join('\n'));
api.synth.enable(true);api.synth.update(.7,false,0,true,0);
let s=api.synth.inspect();assert(s.rig.sub&&s.rig.tire,'比赛声部应包含引擎低频与漂移纹理');
assert(s.rig.sub.connections.includes(s.rig.body),'低频应接入引擎通道');
assert(s.rig.tire.connections.includes(s.channels.world),'漂移纹理应接入环境通道');
assert(s.rig.sub.gain.value>0&&s.rig.tire.gain.value===0,'无漂移时轮胎音为零');
api.synth.update(.7,false,0,true,.8);s=api.synth.inspect();assert(s.rig.tire.gain.value>0,'漂移应增加轮胎音');
api.deck(2);api.synth.update(.7,false,0,true,.8);const iceTone=s.rig.tireBand.frequency.value;
api.deck(3);api.synth.update(.7,false,0,true,.8);assert(s.rig.tireBand.frequency.value<iceTone,'不同路面应产生不同漂移音色');
api.synth.update(0,false,0,true,.8);assert.equal(s.rig.tire.gain.value,0,'停车不应产生漂移音');
api.synth.level(2,0);assert.equal(s.channels.motor.gain.value,0);api.synth.level(3,0);assert.equal(s.channels.world.gain.value,0);
api.clock(1);const count=api.synth.inspect().count;api.synth.cue('impact');const after=api.synth.inspect().count;assert(after>count);api.synth.cue('impact');assert.equal(api.synth.inspect().count,after,'密集碰撞应受节流');
api.phase('paused');api.synth.sync();assert.equal(api.synth.inspect().rig,null);assert.equal(api.synth.inspect().count,0);
for(let i=0;i<4;i++){api.phase('race');api.synth.sync();assert.equal(api.synth.inspect().count,5,'每次开赛固定数量持续声源');api.phase('paused');api.synth.sync();assert.equal(api.synth.inspect().count,0)}
api.phase('race');api.synth.sync();api.hidden(true);api.synth.sync();assert.equal(api.synth.inspect().count,0,'隐藏页面释放声源');api.hidden(false);api.synth.sync();
api.phase('home');api.synth.sync();api.clock(3);const beforeClick=api.synth.inspect().count;api.synth.cue('click');const afterClick=api.synth.inspect().count;assert.equal(afterClick-beforeClick,3,'按钮反馈应包含短促纹理与原有提示');api.synth.cue('click');assert.equal(api.synth.inspect().count,afterClick,'按钮反馈应受节流');
api.synth.enable(false);assert.equal(api.synth.inspect().count,0);
const unsupported=vm.runInNewContext(`const window={};${code};synth.enable(true)`);assert.equal(unsupported,false,'不支持 Web Audio 时应安全降级');
console.log('通过：引擎低频、漂移纹理、音量通道、事件节流与重复启停生命周期（Web Audio 夹具）');
