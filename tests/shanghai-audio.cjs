// Web Audio 夹具检查环境声包络与生命周期；不代表真实听感验证。
'use strict';
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const source=fs.readFileSync(require('path').join(__dirname,'../src/overdrive/game-audio.js'),'utf8')
 .replace('return {enable,update,cue,sync,level,volumes};','return {enable,update,cue,sync,level,volumes,inspect:()=>({rig,stage,sources:sources.size})};');
const api=vm.runInNewContext([`
 class Param{constructor(){this.value=0}setTargetAtTime(v){this.value=v}setValueAtTime(v){this.value=v}linearRampToValueAtTime(v){this.value=v}exponentialRampToValueAtTime(v){this.value=v}}
 class Node{constructor(){this.gain=new Param();this.frequency=new Param();this.Q=new Param();this.pan=new Param();this.delayTime=new Param();this.threshold=new Param();this.ratio=new Param();this.knee=new Param();this.attack=new Param();this.release=new Param()}connect(){}start(){}stop(){}}
 class Audio{constructor(){this.currentTime=0;this.sampleRate=16;this.state='suspended';this.destination=new Node()}resume(){return Promise.resolve()}createGain(){return new Node()}createBiquadFilter(){return new Node()}createDynamicsCompressor(){return new Node()}createBuffer(){return {getChannelData(){return new Float32Array(32)}}}createBufferSource(){return new Node()}createOscillator(){return new Node()}createStereoPanner(){return new Node()}createDelay(){return new Node()}}
 const window={AudioContext:Audio},document={hidden:false},setInterval=()=>1,clearInterval=()=>{};
 const {min,max,abs,sin,floor}=Math;const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
 let phase='race',selected=0,theme=0,course={id:'shanghai-dawn',deck:0},hero={d:10,v:70,x:0},L=100,cars=[],weather={rain:0,wet:0,snow:0,wind:0},elapsed=0;
 const shelterAt=d=>d>=40&&d<=48?.5:0,pavementAt=()=>0,modelOf=()=>0;
`,source,`({synth,position:d=>{hero.d=d},course:id=>{course.id=id},phase:p=>{phase=p}})`].join('\n'));
api.synth.enable(true);api.synth.update(.7,false,0,true);
const early=api.synth.inspect().rig.river.gain.value;assert(early>0,'滨江应有环境声');
api.position(44);api.synth.update(.7,false,0,true);assert.equal(api.synth.inspect().rig.river.gain.value,0);assert(api.synth.inspect().rig.echo.gain.value>0,'隧道内回声应启用');
api.position(70);api.synth.update(.7,false,0,true);assert.equal(api.synth.inspect().rig.echo.gain.value,0,'离开隧道应复位回声');
api.course('mist-descent');api.position(10);api.synth.update(.7,false,0,true);assert.equal(api.synth.inspect().rig.river.gain.value,0,'切换雾岭后没有上海江风');
api.phase('paused');api.synth.sync();assert.equal(api.synth.inspect().rig,null,'暂停应释放比赛声部');
api.phase('race');api.synth.sync();assert(api.synth.inspect().rig,'重开应新建比赛声部');
api.synth.enable(false);assert.equal(api.synth.inspect().stage,'');assert.equal(api.synth.inspect().sources,0,'静音应清理声源');
console.log('通过：江风位置包络、隧道回声、切图、暂停、重开与静音生命周期（Web Audio 夹具）');
