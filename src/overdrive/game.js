(()=>{
'use strict';
const $=id=>document.getElementById(id),app=$('app'),scene=$('scene'),hud=$('hud'),ctx=hud.getContext('2d');
// 旧版内核没有尺寸容器时保留普通屏幕断点和原生全屏。
const canRotate=window.CSS?.supports('container-type:size')&&CSS.supports('width:1cqw');
if(!canRotate){
 const sheet=document.querySelector('style');
 sheet.textContent=sheet.textContent.replace(/@container ([^{]+)/g,(_,query)=>
   '@media '+query.replace(/\(\(([^{}]*?)\)\)/g,'($1)').replace(/ or /g,',')).replace(/(\d)cq([wh])/g,'$1v$2');
}
const PI=Math.PI,TAU=PI*2,{min,max,abs,sin,cos,sqrt,floor}=Math;
const clamp=(x,a=0,b=1)=>max(a,min(b,x)),mix=(x,y,t)=>x*(1-t)+y*t;
const mod=(x,m)=>((x%m)+m)%m;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a,k)=>[a[0]*k,a[1]*k,a[2]*k];
const mv=(a,b,k)=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(Math.hypot(...a)||1)),lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const UP=[0,1,0],AX=[1,0,0],AZ=[0,0,1],ORIGIN=[0,0,0];
function random(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
// AUDIO AND MESH
const synth=(()=>{
  let ctx,master,noise,rig,channels,enabled=false,stage='',clock,step=0,next=0;
  const recent=new Map(),sources=new Set(),volumes=[80,40,80,60,60];
  const hz=n=>440*2**((n-69)/12);
  // 车型依次对应基频、转子倍频、两个波形与转子强度。车库试听和比赛共用。
  const engines=[
    [44,2.018,'triangle','sawtooth',.38],[56,2.97,'sawtooth','triangle',.49],
    [49,1.51,'triangle','square',.22],[32,1.025,'sawtooth','sawtooth',.35],
    [62,2.52,'sine','triangle',.64],[38,3.98,'triangle','sine',.58]
  ];
  function gain(out,value=1){
    const g=ctx.createGain();g.gain.value=value;g.connect(out);return g;
  }
  function filter(out,type,freq,q=.7){
    const f=ctx.createBiquadFilter();f.type=type;f.frequency.value=freq;
    f.Q.value=q;f.connect(out);return f;
  }
  function play(src,t,offset){
    sources.add(src);
    src.onended=()=>sources.delete(src);
    if(offset===undefined)src.start(t);else src.start(t,offset);
    return src;
  }
  function level(i,v){
    volumes[i]=v;
    if(!channels)return;
    const node=[master,channels.music,channels.motor,channels.world,channels.ui][i];
    node.gain.setTargetAtTime(v*(i?.01:.0072),ctx.currentTime,.016);
  }
  function wake(){
    if(enabled&&ctx&&ctx.state!=='running'&&!document.hidden)ctx.resume().catch(()=>{});
  }
  function enable(on){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return false;
    if(on&&!ctx){
      try{ctx=new Audio()}catch{return false}
      const comp=ctx.createDynamicsCompressor();
      comp.threshold.value=-12;comp.ratio.value=5;comp.knee.value=9;
      comp.attack.value=.003;comp.release.value=.14;comp.connect(ctx.destination);
      master=gain(comp,0);
      noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
      const samples=noise.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    }
    enabled=!!on;
    wake();sync();
    return enabled;
  }
  // 同一时间只有一组声部和一个节拍时钟。切场景时也撤销已经排队的短音。
  function sync(){
    if(!ctx)return;
    const mode=enabled&&!document.hidden?phase:'';
    if(mode===stage)return;
    const t=ctx.currentTime;
    clearInterval(clock);
    if(channels)channels.out.gain.setTargetAtTime(0,t,.018);
    for(const src of sources)src.stop(t+.09);
    sources.clear();recent.clear();rig=null;channels=null;
    stage=mode;
    if(!mode){master.gain.setTargetAtTime(0,t,.009);return}
    const out=gain(master);
    channels={out,music:gain(out,0),motor:gain(out,0),world:gain(out,0),ui:gain(out,0)};
    volumes.forEach((v,i)=>level(i,v));
    channels.score=gain(channels.music);
    if(mode==='race')motor();
    if(mode==='home'||mode==='garage'){
      const air=ctx.createBufferSource();
      air.buffer=noise;air.loop=true;
      const ambience=filter(gain(channels.world,.074),'bandpass',320,1);
      air.connect(ambience);play(air,t);
      channels.ambience=ambience;
      if(mode==='garage'){
        const idle=ctx.createOscillator();
        idle.type='triangle';idle.connect(gain(channels.motor,.066));
        idle.frequency.value=engines[garageView.model][0]*2;
        play(idle,t);channels.idle=idle;
      }
    }
    if(mode==='race'||mode==='home'||mode==='garage'){
      step=0;next=t+.035;tickMusic();
      clock=setInterval(tickMusic,50);
    }
  }
  function tickMusic(){
    if(!channels||ctx.state!=='running')return;
    const t=ctx.currentTime,racing=stage==='race',last=racing&&!trial&&lapTimes.length===LAPS-1;
    if(channels.ambience){
      const target=stage==='garage'?235:[425,680,1550,950,230,145][theme]+weather.rain*1100;
      if(channels.tone!==target){
        channels.tone=target;channels.ambience.frequency.setTargetAtTime(target,t,.24);
      }
    }
    if(next<t)next=t+.006;
    while(next<t+.16){
      if(racing)beat(next,last);else lounge(next);
      next+=15/(racing?(last?142:124):stage==='garage'?81:92);
      step=(step+1)%256;
    }
  }
  // 十六小节的和声，首页用稀疏、慢起音的旋律，比赛时保留同调的低音线。
  const chords=[33,29,36,31,33,29,38,31,29,36,31,33,38,29,31,28];
  function lounge(t){
    const k=step%16,bar=step>>4,root=chords[bar],bus=channels.music;
    if(k===0){
      for(const n of [0,12,19,root===29||root===36||root===31?28:27]){
        const f=hz(root+n);note(bus,t,'sine',f,f*1.003,3.35,n?.095:.16,.43);
      }
    }
    if(stage==='garage')return;
    if(k===0||k===8)note(bus,t,'sine',93,45,.29,.11,.016);
    if(k===2||k===7||k===12){
      const f=hz(root+24+[7,12,0,14,7,0][(k+bar)%6]);
      note(bus,t,'triangle',f,f,.8,.06,.07);
      note(bus,t+.325,'sine',f,f,.73,.032,.09);
    }
  }
  function note(bus,t,type,a,b,len,volume,attack=.008){
    const envelope=gain(bus,0),p=envelope.gain;
    p.setValueAtTime(0,t);
    p.linearRampToValueAtTime(volume,t+attack);
    p.exponentialRampToValueAtTime(.0001,t+len);
    let src;
    if(type==='noise'){
      src=ctx.createBufferSource();src.buffer=noise;
      src.connect(filter(envelope,'bandpass',a,b));
      play(src,t,Math.random());
    }else{
      src=ctx.createOscillator();src.type=type;
      src.frequency.setValueAtTime(a,t);src.frequency.exponentialRampToValueAtTime(b,t+len);
      src.connect(envelope);play(src,t);
    }
    src.stop(t+len+.01);
  }
  function motor(){
    const bus=channels.motor,pan=ctx.createStereoPanner();
    pan.connect(bus);
    const level=gain(pan,0),air=gain(pan,0);
    const body=filter(level,'lowpass',350),wind=filter(air,'bandpass',640,.46);
    const core=ctx.createOscillator(),rotor=ctx.createOscillator(),rush=ctx.createBufferSource();
    const [base,ratio,wave,rotorWave,level2]=engines[selected];
    core.type=wave;core.connect(body);
    rotor.type=rotorWave;rotor.connect(gain(body,level2));
    const echo=gain(bus,0);
    for(const delay of [.069,.141]){
      const tap=ctx.createDelay(.2);tap.delayTime.value=delay;
      pan.connect(tap);tap.connect(filter(echo,'lowpass',delay<.1?1800:950));
    }
    rush.buffer=noise;rush.loop=true;rush.connect(wind);
    const rain=gain(channels.world,0),gust=gain(channels.world,0),road=gain(channels.world,0);
    rush.connect(filter(rain,'highpass',2800));
    rush.connect(filter(gust,'bandpass',270,.6));
    const bed=filter(road,'bandpass',520);
    rush.connect(bed);
    const other=ctx.createOscillator(),side=ctx.createStereoPanner(),near=gain(bus,0);
    other.type='triangle';other.connect(side);side.connect(near);
    for(const src of [core,rotor,rush,other])play(src,ctx.currentTime);
    rig={pan,level,air,body,wind,core,rotor,rain,gust,base,ratio,echo,road,bed,other,near,side};
  }
  // 主路和分段的中心频率、共振、底噪强度。频率和音量共用车底的路面过渡权重。
  const beds=[
    [360,720,.55,1.7,.085],[580,1120,1.2,3.2,.096],[1900,2680,1.7,8,.064],
    [1080,1480,.85,1.2,.10],[850,1540,6,9,.13],[210,1000,1.3,3.3,.14]
  ];
  function surroundings(s,slide,set){
    const deck=course.deck??theme,section=pavementAt(hero.d);
    const [lo,hi,q1,q2,amount]=beds[deck];
    set(rig.bed.frequency,mix(lo,hi,section)*(.64+.53*s+slide*.23));
    set(rig.bed.Q,mix(q1,q2,section));
    set(rig.road.gain,amount*s*(1+.5*slide)*(1-weather.rain*.46));
    const seam=floor(hero.d/(deck===1?12:7));
    if(seam!==rig.seam&&rig.seam!==undefined&&s>.24){
      if(deck===1)note(channels.world,ctx.currentTime,'sine',175,73,.078,.052*s);
      if(deck===3||deck===2)note(channels.world,ctx.currentTime,'noise',deck===2?3300:1300,2,.065,.032*s);
    }
    rig.seam=seam;
    // 最近的对手复用一个振荡器，距离和相对速度分别控制声像与多普勒变化。
    let rival,nearest=28;
    for(const car of cars){
      if(!car.id||car.finish||car.eliminated)continue;
      const gap=abs(car.d-hero.d);
      if(gap<nearest){rival=car;nearest=gap}
    }
    set(rig.near.gain,rival?.077*s*(1-nearest/28)**2:0);
    if(!rival)return;
    const approach=(hero.v-rival.v)*clamp((rival.d-hero.d)/6,-1,1);
    set(rig.side.pan,clamp((rival.x-hero.x)/4,-.92,.92));
    set(rig.other.frequency,engines[modelOf(rival)][0]*(1.55+rival.v*.025)*clamp(1+approach/340,.78,1.22));
  }
  function beat(t,lastLap){
    const k=step%16,bar=step>>4,root=chords[bar],bus=channels.score;
    if(lastLap&&k%2===0){
      const lead=hz(root+24+[0,7,12,10,7,14,12,7][k/2]);
      note(bus,t,'triangle',lead,lead*1.007,.19,.085);
      if(k%4===2)note(bus,t,'noise',5700,.7,.08,.055);
    }
    if(drive.left>0){
      const pitch=hz(root+24+[0,7,12,15,12,7,19,12][k%8]);
      note(bus,t,'triangle',pitch,pitch,.17,k%2?.054:.11);
      if(k%4===0)note(bus,t,'sine',pitch/4,pitch/4,.29,.17);
    }
    if(k%4===0)note(bus,t,'sine',133,39,.19,.32,.003);
    if(k%8===4)note(bus,t,'noise',1900,.62,.16,.14,.002);
    if(k%4===2||k===15)note(bus,t,'noise',7800,.9,.058,k===15?.035:.075,.002);
    if([1,3,6,9,10,14].includes(k)){
      const f=hz(root+([3,10].includes(k)?12:k===14?7:0));
      note(bus,t,'triangle',f*1.04,f,.24,.17);
      note(bus,t,'sine',f*2,f*2,.13,.055);
    }
    if(k===2||k===11){
      const f=hz(root+(k===11?31:24));
      note(bus,t,'sine',f,f,.48,.055,.028);
      note(bus,t+.18,'sine',f,f,.32,.018);
    }
    if(bar%4===3&&k===14)note(bus,t,'noise',3200,1,.17,.065);
    if(drive.chain>=2&&k%4===1){
      const f=hz(root+24+(k<8?7:12));
      note(bus,t,'sine',f,f,.3,.072);
    }
  }
  function update(speed,boost,steer,playing,slide=0){
    sync();
    if(!playing||!rig)return;
    const t=ctx.currentTime,s=Math.min(1.2,Math.max(0,speed)),power=boost?1:0;
    const set=(p,v)=>p.setTargetAtTime(v,t,.061);
    const f=rig.base*(1+2.06*s+.54*power);
    const cover=shelterAt(hero.d),outside=1-cover*.89;
    set(rig.echo.gain,cover*.25);
    set(rig.core.frequency,f);set(rig.rotor.frequency,rig.ratio*f+steer*2.4);
    set(rig.body.frequency,225+615*s+430*power);
    set(rig.level.gain,.06+.044*s+.022*power);
    set(rig.wind.frequency,370+1480*s+800*power+1300*slide-210*weather.snow);
    set(rig.air.gain,(s*s*.108+.06*power+.17*slide)*(1-.34*cover));
    set(rig.rain.gain,outside*(weather.rain*(.07+.026*s)+weather.wet*slide*.055));
    set(rig.gust.gain,outside*(weather.wind*(.38+.13*sin(elapsed*1.6)+.09*s)+weather.snow*.16));
    set(rig.pan.pan,.18*steer);
    surroundings(s,slide,set);
  }
  const phrases={tick:[69],go:[69,76,81],pad:[76,83],lap:[74,78,81,86],finish:[69,73,76,81,83,88],click:[84],
    saved:[69,81],load:[64,71],random:[57,64,76],unlock:[64,71,76,83],record:[81,88,93],
    victory:[62,66,69,74,78,81,86,81,86],tier1:[69],tier2:[73,76],tier3:[76,81,85],ready:[81,88,93],exitReady:[78,83]};
  function cue(name,delay=0){
    if(!enabled)return;
    sync();
    if(!channels)return;
    const t=ctx.currentTime+delay;
    const bus=stage==='race'||name==='ignite'?channels.motor:channels.ui;
    if(t-(recent.get(name)??-1)<(name==='impact'?.16:.055))return;
    recent.set(name,t);
    if(name.startsWith('tier')||name==='overdrive'||name==='ready'){
      const volume=channels.score.gain;
      volume.cancelScheduledValues(t);
      volume.setTargetAtTime(name==='overdrive'?.23:.58,t,.025);
      volume.setTargetAtTime(1,t+(name==='overdrive'?.54:.2),.12);
    }
    if(name==='ignite'&&channels.idle){
      const [base,ratio,wave]=engines[garageView.model];
      channels.idle.frequency.setTargetAtTime(base*2,t,.06);
      note(bus,t,wave,base*1.6,base*3.6,.44,.11,.08);
      note(bus,t+.09,'sine',base*ratio*3.6,base*ratio*2,.56,.085);
    }else if(phrases[name]){
      const duration=name==='click' ? .057 : (name==='tick'||name.startsWith('tier')) ? .18 : .52;
      phrases[name].forEach((n,i)=>{
        const at=t+i*(name==='victory'?.132:name==='finish'?.103:.065),f=hz(n);
        if(name==='victory')note(bus,at,'triangle',f/2,f/2,.44,.14);
        note(bus,at,'sine',f,f,duration,name==='click'?.09:.18);
        note(bus,at,'triangle',2*f,2*f,duration*.5,.045);
      });
    }else if(name==='overdrive'){
      note(bus,t,'sine',175,34,.55,.37,.02);
      note(bus,t+.07,'triangle',83,1328,.92,.23,.08);
      note(bus,t+.1,'noise',4600,.6,.8,.24,.18);
    }else if(name==='thunder'&&rig){
      note(channels.world,t,'noise',155,.55,2.4,1.15,.08);
      note(channels.world,t+.09,'sine',82,29,1.5,.12,.11);
      note(channels.world,t+.36,'noise',93,.48,2.65,.86,.21);
    }else if(name==='boost'){
      note(bus,t,'triangle',108,1000,.67,.24,.08);
      note(bus,t,'noise',3300,.5,.72,.19,.045);
    }else if(name==='impact'){
      note(bus,t,'noise',980,.65,.28,.43,.002);
      note(bus,t,'sine',155,38,.31,.42,.002);
    }else if(name==='flyby'){
      const pan=ctx.createStereoPanner();pan.connect(bus);
      pan.pan.setValueAtTime(drive.flyby*.85,t);pan.pan.linearRampToValueAtTime(0,t+.29);
      note(pan,t,'noise',680,.65,.29,.35,.03);
      note(pan,t,'sine',205,56,.26,.095);
    }else if(name==='pass'){
      note(bus,t,'noise',2400,.9,.42,.19,.105);
      note(bus,t,'triangle',590,116,.36,.105,.06);
    }
  }
  return {enable,update,cue,sync,level,volumes};
})();
// 车身和尾焰共用喷口坐标。每个喷口按横向位置、高度、纵向位置、半宽、半高定义。
const fleet=[
 {code:'A01',name:'白昼',style:'双涡轮 · 分体尾翼',jets:[[-1.02,.43,-2.12,.35,.275],[1.02,.43,-2.12,.35,.275]]},
 {code:'S02',name:'赤焰',style:'单核涡轮 · 三角翼',jets:[[0,.55,-2.28,.54,.47]]},
 {code:'D03',name:'幻影',style:'宽体双舱 · 桥式尾翼',jets:[[-1.13,.45,-2.13,.39,.20],[1.13,.45,-2.13,.39,.20]]},
 {code:'N04',name:'雷霆',style:'四联推进器 · 重型装甲',jets:[[-1.28,.47,-2.18,.235,.26],[-.72,.47,-2.18,.235,.26],[.72,.47,-2.18,.235,.26],[1.28,.47,-2.18,.235,.26]]},
 {code:'X05',name:'极光',style:'水滴座舱 · 弧形光翼',jets:[[-.88,.39,-1.94,.34,.34],[.88,.39,-1.94,.34,.34]]},
 {code:'Z06',name:'奇点',style:'悬浮环翼 · 环形能量核',jets:[[0,.67,-2.22,.615,.605]]}
];
// 车身顶点仍沿用场景的 13 浮点布局。材质和关节编号交给车辆着色器，整车一次绘制。
function makeRacer(id,lod){
 const detail=lod===2,near=lod>0;
 const white=0,red=1,violet=2,heavy=3,aqua=4,black=5;
 const paint=1,trim=2,glass=3,carbon=4,titanium=5,ion=6,stop=7,head=8,core=9,blade=10;
 const alloy='#95a6bf',dark='#182236',base='#ffffff';
 const shade=m=>m===carbon?dark:m===titanium?alloy:base;
 const face=(a,b,c,m,j=0,p)=>tri(a,b,c,shade(m),j,m,p,p,p);
 function panel(a,b,c,d,m,j=0,p){
   face(a,b,c,m,j,p);face(a,c,d,m,j,p);
 }
 function cap(points,m,j,p){
   for(let k=2;k<points.length;k++)face(points[0],points[k-1],points[k],m,j,p);
 }
 function join(a,b,m,j,p){
   for(let k=0;k<a.length;k++){
     const next=(k+1)%a.length;panel(a[k],a[next],b[next],b[k],m,j,p);
   }
 }
 function plate(top,h,m,j=0){
   const low=top.map(([x,y,z])=>[x,y-h,z]);
   cap(top,m,j);join(top,low,m===carbon?carbon:titanium,j);cap(low,carbon,j);
 }
 function line(a,b,w,m,j=0,dir=UP){
   const r=mul(unit(cross(sub(b,a),dir)),w/2);
   panel(sub(a,r),add(a,r),add(b,r),sub(b,r),m,j);
 }
 // 沿车身放样圆角截面，按相邻切线计算平滑法线。各行依次为 z、中心 x、半宽、底和顶。
 function shell(rows,m,power=.55){
   const n=detail?24:near?12:8;
   const curve=v=>Math.sign(v)*abs(v)**power;
   const rings=rows.map(([z,x,w,lo,hi])=>Array.from({length:n},(_,k)=>{
     const a=(k+.5)*TAU/n;
     return [x+w*curve(cos(a)),mix(lo,hi,.5+.5*curve(sin(a))),z];
   }));
   const normals=rings.map((ring,i)=>ring.map((v,k)=>{
     const tangent=sub(ring[(k+1)%n],ring[mod(k-1,n)]);
     return unit(cross(tangent,sub(rings[min(i+1,rings.length-1)][k],rings[max(0,i-1)][k])));
   }));
   for(let i=1;i<rings.length;i++)for(let k=0;k<n;k++){
     const next=(k+1)%n,at=cursor;
     panel(rings[i-1][k],rings[i][k],rings[i][next],rings[i-1][next],m);
     if(near){
       const a=normals[i-1],b=normals[i];
       [a[k],b[k],b[next],a[k],b[next],a[next]].forEach((v,j)=>data.set(v,at+j*13+3));
     }
   }
   cap(rings[0],m===glass?glass:carbon);cap(rings.at(-1),m);
 }
 const central=id===red||id===black;
 const tail=central?-1.66:-1.92,nose=[2.46,2.74,2.28,2.24,2.63,2.55][id];
 const width=[.73,.57,.65,.86,.67,.52][id];
 shell([[-1.8,0,.68,.08,.37],[-1.1,0,1.22,.01,.43],[.33,0,1.26,.02,.31],[1.82,0,.88,.1,.25]],carbon);
 shell([[tail,0,width*.82,.18,.61],[-1.32,0,width,.1,.75],[-.45,0,width*1.09,.16,.72],
   [.7,0,width*.96,.13,.64],[nose*.8,0,width*.62,.095,.4],[nose,0,width*.41,.16,.26]],paint,id===aqua?.84:.46);
 // 玻璃外壳、座舱边框和贯穿前鼻的纵向拉花。
 const hood=id===aqua?1.23:heavy===id?1.14:1.06;
 const cab=[[-1.29,0,width*.45,.56,.76],[-.77,0,width*.71,.59,hood-.12],[-.23,0,width*.79,.55,hood],
   [.35,0,width*.77,.53,hood-.025],[1.03,0,width*.59,.43,.82],[1.67,0,width*.32,.36,.493]];
 shell(cab.map(([z,x,w,l,h])=>[z,x,w+.042,l-.04,h-.05]),carbon,.8);
 shell(cab,glass,id===heavy?.42:.84);
 for(let k=1;k<cab.length;k++){
   const [z,,w,,h]=cab[k-1],[v,,r,,y]=cab[k];
   if(id!==aqua&&id!==black)line([0,h+.012,z],[0,y+.012,v],id===heavy?.2:.085,trim);
   if(near)for(const s of [-1,1])line([s*w*.87,h-(h-cab[k-1][3])*.24,z],[s*r*.87,y-(y-cab[k][3])*.24,v],.021,titanium);
 }
 line([0,.52,1.5],[0,.267,nose],id===red?.22:.115,trim);
 // 让散热鳍片靠在独立的背脊上，不穿过驾驶舱。
 shell([[-1.93,0,.22,.52,.676],[-1.45,0,.353,.57,.796],[-.86,0,.256,.676,hood-.092]],carbon,.42);
 if(id!==white&&id!==heavy)line([-.19,.257,nose+.01],[.19,.257,nose+.01],.045,head,0,AZ);
 for(const s of [-1,1]){
   const p=(x,y,z)=>[s*x,y,z];
   const wing=(pts,h,m,j=0)=>plate(pts.map(v=>p(...v)),h,m,j);
   const strip=(a,b,w,m,j=0,dir=UP)=>line(p(...a),p(...b),w,m,j,dir);
   const pod=(rows,m,round)=>shell(rows.map(([z,x,...rest])=>[z,x*s,...rest]),m,round);
   // 不同的前轮廓与独立侧舱。高精度模型增加翼面、鳍片、风道及装饰条。
   if(id===white){
     pod([[-2,1.02,.39,.11,.77],[-1.42,1.05,.465,.06,.87],[-.56,1.04,.39,.12,.75],[-.15,1.01,.24,.21,.48]],paint);
     pod([[.05,1.04,.25,.18,.4],[.78,1.08,.4,.08,.68],[1.51,1,.36,.09,.54],[2.23,.88,.19,.14,.245]],paint);
     wing([[1.08,.68,-.45],[1.36,.84,-1.23],[1.5,1.18,-2.03],[1.37,.68,-1.94]],.07,paint,1);
     wing([[.63,.86,-1.48],[1.34,1.08,-1.69],[1.5,1.18,-2.03],[.74,.95,-1.88]],.048,carbon,1);
     strip([.74,.95,-1.883],[1.5,1.18,-2.033],.033,stop,1,AZ);
     strip([.9,.776,-2],[1.08,.878,-1.42],.185,trim);
     strip([1.08,.878,-1.42],[1.16,.76,-.56],.12,trim);
     strip([1.11,.686,.78],[.96,.545,1.51],.13,trim);
     strip([.96,.545,1.51],[.83,.25,2.23],.12,trim);
   }else if(id===red){
     wing([[.18,.32,2.46],[.44,.6,.42],[1.58,.73,-1.88],[1.23,.38,-2.03],[.45,.28,-1.6]],.105,paint);
     pod([[-2.04,1.175,.25,.21,.57],[-1.06,1.06,.42,.09,.66],[.5,.83,.24,.16,.58],[2.31,.44,.065,.22,.31]],paint,.43);
     wing([[.65,.72,-.49],[1.4,.72,-1.15],[1.58,.94,-2.15],[.74,.72,-1.73]],.052,carbon,1);
     strip([1.57,.94,-2.15],[.74,.72,-1.73],.05,trim,1);
     wing([[.32,.69,-.44],[.48,1.29,-1.62],[.51,1.32,-1.81],[.63,.71,-1.62]],.055,trim,1);
     strip([1.34,.7,-1.55],[.51,.445,1.52],.05,carbon);
   }else if(id===violet){
     pod([[-2.04,1.13,.42,.15,.72],[-1.04,1.15,.42,.1,.74],[-.24,1.22,.29,.28,.6],[.18,1.28,.13,.33,.49]],paint,.44);
     pod([[.18,1.09,.27,.23,.46],[.78,1.12,.37,.08,.57],[1.68,1.19,.26,.08,.33],[2.26,1.25,.045,.12,.2]],trim);
     wing([[.81,.41,-.38],[.96,.72,-1.24],[1.17,.99,-2.04],[1.34,.53,-1.73]],.085,carbon);
     wing([[0,1.04,-1.67],[1.46,.98,-1.55],[1.6,1.13,-2.17],[0,1.13,-2.015]],.075,paint,1);
     strip([0,1.11,-2.023],[1.6,1.11,-2.18],.042,ion,1,AZ);
     wing([[1.44,.68,-.84],[1.55,1.26,-1.54],[1.62,1.36,-1.99],[1.51,.46,-1.85]],.065,trim,1);
   }else if(id===heavy){
     pod([[-2.09,1,.55,.11,.84],[-1.04,1.04,.54,.06,.9],[-.38,1.09,.42,.13,.69]],carbon,.29);
     pod([[-1.91,1,.54,.56,.86],[-1.05,1.06,.53,.53,.95],[-.45,1.06,.415,.47,.75]],paint,.3);
     pod([[-.22,1.15,.35,.06,.51],[.66,1.13,.415,.035,.79],[1.66,1.12,.36,.08,.61],[2.02,1.06,.27,.09,.31]],paint,.29);
     wing([[.24,1.01,-1.23],[1.48,1.05,-1.46],[1.48,1.08,-1.99],[.24,1.06,-1.82]],.1,trim,1);
     strip([.82,.68,-1.2],[.82,1.07,-1.6],.16,titanium,1,AZ);
     for(let i=0;i<4;i++)strip([.8+.145*i,1.071,-1.57],[.94+.145*i,1.09,-1.91],.07,carbon,1);
   }else if(id===aqua){
     pod([[-1.85,.88,.36,.02,.77],[-1.2,1.02,.425,.02,.79],[-.42,1.13,.31,.06,.59],[.42,1.18,.17,.17,.46],[1.54,1.04,.29,.11,.53],[2.38,.52,.07,.16,.245]],paint,.94);
     for(let i=0;i<(near?8:4);i++){
       const edge=(k,r)=>{const t=k/(near?8:4);return [.79+.72*sin(t*2.08)+r,.56+.68*t*t,-.14-2.11*t+r*.68]};
       wing([edge(i,0),edge(i,.14),edge(i+1,.14),edge(i+1,0)],.055,trim,1);
       strip(edge(i,0),edge(i+1,0),.044,ion,1);
     }
     strip([.63,.26,2.28],[1.07,.536,1.54],.042,ion);
   }else{
     pod([[-1.97,1.26,.17,.22,.45],[-1.35,1.12,.32,.08,.61],[.21,.97,.38,.105,.65],[1.57,.78,.26,.16,.43],[2.31,.64,.09,.21,.27]],paint,.4);
     wing([[.63,.61,.54],[1.16,.87,-.44],[1.64,1.235,-2.28],[1.17,.66,-1.46]],.074,paint,1);
     wing([[.75,.73,-.26],[1.12,.77,-.76],[1.58,1.21,-2.2],[1.33,1.09,-1.89]],.028,trim,1);
     strip([1.32,.45,-1.97],[.64,.29,2.28],.044,trim);
     strip([.71,.71,-1.9],[1.51,1.15,-2.18],.073,ion,1,AZ);
   }
   // 复合材料底板与分流器，制动灯的轮廓跟随车尾宽度。
   const x=id===red?.57:id===black?.72:.02;
   const end=central?1.38:id===heavy?.405:id===aqua?.48:.63;
   const y=central?.46:.355,z=central?-2.06:-1.952;
   const tip=y+(id===violet?-.07:id===heavy?0:central?.14:.087);
   strip([x,y,z],[end,tip,z],.163,carbon,0,AZ);
   strip([x,y+.025,z-.012],[end,tip+.025,z-.012],.052,stop,0,AZ);
   strip([x+.04,y-.057,z-.016],[end-.05,tip-.058,z-.016],.021,stop,0,AZ);
   const fx=[.86,.55,1.18,1.08,.77,.67][id],fz=[2.12,2.06,1.92,1.954,2.14,2.09][id];
   const lampY=[.318,.361,.264,.367,.332,.327][id];
   wing([[fx-.19,lampY,fz],[fx+.17,lampY,fz-.085],[fx+.175,lampY+.09,fz-.27],[fx-.13,lampY+.089,fz-.18]],.06,carbon);
   strip([fx-.18,lampY+.009,fz+.008],[fx+.16,lampY+.011,fz-.076],.036,head,0,AZ);
   wing([[.46,.19,1.02],[1.35,.18,1.14],[1.415,.155,1.83],[fx-.13,.141,fz+.14]],.062,carbon);
   if(near){
     strip([.51,.105,1.54],[1.24,.1,.6],.047,ion);
     strip([1.25,.1,.6],[1.46,.105,-1.58],.065,ion);
     wing([[.71,.185,1.29],[1.36,.225,.51],[1.5,.218,-1.65],[.59,.16,-1.4]],.083,carbon);
     for(let k=0;k<3;k++){
       const x=.11+k*.145;
       wing([[x,.24,-1.93],[x+.04,.24,-1.93],[x+.04,.14,-1.5],[x,.14,-1.5]],.172,titanium);
     }
     for(let i=0;i<(detail?6:3);i++){
       const z=-1.459+i*.108,y=.811+(hood-.888)*i*.108/.59;
       strip([.034,y,z],[.32-i*.018,y,z],.075,titanium,2);
       strip([.05,y+.006,z],[.277-i*.016,y+.006,z],.016,ion,2);
     }
   }
 }
 // 分层喷口：外壳、可扩张喷瓣、光环、涡轮和内凹核心。悬浮环翼留出中心孔。
 for(const [x,y,z,w,h] of fleet[id].jets){
   const count=id===violet?8:detail?32:near?16:8;
   const ring=(scale,d,spin=0)=>Array.from({length:count},(_,k)=>{
     const a=TAU*(k+.5)/count+spin,round=id===violet?.42:1;
     const q=f=>Math.sign(f)*abs(f)**round;
     return [x+w*scale*q(cos(a)),y+h*scale*q(sin(a)),z+d];
   });
   const origin=[x,y],rim=ring(1,0),lip=ring(.92,-.045),bore=ring(.78,-.044);
   join(ring(1.08,.23),rim,carbon,3,origin);join(rim,lip,titanium,3,origin);
   join(lip,ring(.84,-.05),ion,3,origin);join(ring(.84,-.05),bore,carbon,3,origin);
   join(bore,ring(.68,.081),titanium,3,origin);
   cap(ring(.692,.079),carbon);
   if(near){
     const a=ring(.7,.052),b=ring(.372,.024,.18);
     for(let k=0;k<count;k+=2)panel(a[k],a[k+1],b[k+1],b[k],titanium,4,origin);
     join(ring(.51,.014),ring(.47,.013),ion);
   }
   join(ring(.37,.028),ring(.3,-.015),ion);cap(ring(.304,-.016),core);
   if(id===black||id===aqua){
     join(ring(1.17,-.08),ring(1.24,-.08),trim);
     join(ring(1.18,-.095),ring(1.204,-.095),ion);
     join(ring(1.24,-.08),ring(1.24,.035),carbon);
   }
   // 尾焰的根与尖使用独立关节，停机收回，车头方向由深度缓存遮挡。
   const root=ring(.275,-.018),tip=ring(.036,-.86);
   for(let k=0;k<count;k++){
     const next=(k+1)%count;
     // panel 生成两组三角形，按顶点设置尖端关节，避免细喷口的根部随尾焰一起拉长。
     const at=cursor;
     panel(root[k],root[next],tip[next],tip[k],blade,5,origin);
     for(const j of [2,4,5])data[at+j*13+9]=6;
   }
 }
 // 上传前记录竖屏展示视角下的车身轮廓，跳过尾焰。每款车仅在首次生成时计算。
 let portrait;
 if(detail){
   let left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
   for(let i=0;i<cursor;i+=13){
     if(data[i+9]>=5)continue;
     const x=data[i]-showEye[0],y=data[i+1]+.31-showEye[1],z=data[i+2]-showEye[2];
     const u=x/z,v=y/sqrt(x*x+z*z);
     left=min(left,u);right=max(right,u);low=min(low,v);high=max(high,v);
   }
   const yaw=(Math.atan(left)+Math.atan(right))*.5;
   portrait={yaw,width:2*Math.tan(Math.atan(right)-yaw),low:Math.atan(low),high:Math.atan(high)};
 }
 const mesh=upload();
 mesh.portrait=portrait;
 return mesh;
}
// 控制点以米为单位，依次为横向、高度、纵向。起跑区前后保留直道。
const courses=[
 {id:'port',name:'夜港高架',laps:6,short:3,level:'入门',pace:-2,forecast:['clear','rain','storm'],extra:['fog'],
  horizon:[.24,.23,.49],zenith:[.028,.054,.163],lights:['#20edff','#ff2874'],
  knots:[
   [0,19,0],[0,19,125],[29,21,213],[128,31,264],[215,34,220],
   [252,19,116],[355,12,106],[442,21,168],[551,36,114],[546,39,-5],
   [442,22,-85],[358,17,-182],[367,20,-289],[297,32,-365],[174,38,-337],
   [120,24,-216],[21,15,-144]
  ],
  pads:[[74,4.5],[283,-4],[472,4],[661,-4],[826,3.6],[1031,0],[1236,-4],[1464,4.2],[1650,0],[1862,4.4]]},
 {id:'bay',name:'落日海湾',laps:7,short:2,level:'入门',pace:-1,forecast:['rain','fog','clear'],
  horizon:[1,.48,.30],zenith:[.15,.11,.38],lights:['#ffad68','#ff5483'],
  knots:[
   [0,16,0],[0,16,170],[-55,20,284],[-185,25,337],[-357,20,320],[-540,13,241],
   [-610,11,135],[-553,12,31],[-389,16,15],[-282,29,-36],[-248,33,-171],
   [-164,21,-266],[-48,15,-228],[0,16,-133]
  ],lanes:[-4,2,4,-3,0,-4,4,0,-3]},
 {id:'ice',name:'极光冰原',laps:6,short:2,level:'进阶',pace:1,forecast:['clear','snow','blizzard'],
  horizon:[.18,.65,.75],zenith:[.015,.05,.21],lights:['#57ffdc','#8b84ff'],
  knots:[
   [0,23,0],[0,23,125],[59,32,202],[207,47,236],[285,52,320],[370,41,390],
   [507,22,352],[544,15,235],[448,17,123],[444,33,19],[552,47,-100],
   [541,42,-212],[440,28,-270],[339,19,-223],[273,24,-109],[157,35,-128],
   [65,29,-202],[-7,23,-151]
  ],lanes:[4,0,-4,4,0,4,-4,0,4,-4,0]},
 {id:'mesa',name:'赤岩峡谷',laps:6,short:3,level:'进阶',pace:2,forecast:['clear','sand','clear'],
  horizon:[1,.65,.39],zenith:[.14,.30,.53],lights:['#ffd271','#ff6449'],
  knots:[
   [0,14,0],[0,14,126],[-82,24,175],[-222,41,144],[-304,49,216],[-397,43,318],
   [-512,24,303],[-554,17,202],[-475,20,87],[-348,34,38],[-329,31,-59],
   [-439,15,-158],[-415,14,-248],[-300,19,-270],[-134,42,-242],[-22,19,-138]
  ],lanes:[-3,-4,4,0,-4,2,-4,0,4,-3]},
 {id:'orbit',name:'星环天际',laps:5,short:3,level:'挑战',pace:4,forecast:['clear','stars','ion'],
  horizon:[.46,.23,.65],zenith:[.025,.016,.112],lights:['#ce91ff','#42ebff'],
  knots:[
   [0,36,0],[0,36,110],[73,49,214],[220,63,272],[340,51,233],[344,37,142],
   [244,24,61],[247,18,-30],[351,20,-75],[458,31,16],[562,46,35],[635,59,-68],
   [610,44,-181],[472,21,-252],[273,16,-244],[175,31,-327],[72,49,-377],
   [-19,40,-299],[-4,36,-153]
  ],lanes:[0,4,-4,2,0,-4,3,4,-3,0,4,-4]},
 {id:'rift',name:'熔芯裂谷',laps:5,short:3,level:'挑战',pace:6,forecast:['clear','ash','fire'],
  horizon:[.81,.19,.13],zenith:[.075,.027,.11],lights:['#ff8661','#ff386b'],
  knots:[
   [0,27,0],[0,27,114],[83,40,197],[182,45,181],[221,28,77],[308,16,63],
   [381,20,200],[465,38,310],[568,52,278],[586,44,159],[522,24,25],
   [554,16,-77],[666,29,-137],[672,37,-243],[570,41,-290],[444,32,-193],
   [339,22,-174],[246,15,-295],[132,26,-349],[33,33,-269],[0,27,-130]
  ],lanes:[-4,4,0,-4,4,-3,0,4,-4,4,0,-3,4]}
];
// 独立身份，不追加旧六图数组，避免改变已有锦标赛站次。
const forestCourse={id:'mist-descent',name:'雾岭下行',open:true,theme:1,deck:1,laps:1,short:1,level:'试点',pace:0,
 forecast:['clear','fog','clear'],tunnels:[[.62,.72]],horizon:[.45,.63,.64],zenith:[.07,.18,.24],lights:['#8df2d2','#bdd9ed'],
 knots:[[0,260,0],[0,258,150],[75,249,340],[200,238,500],
 ...Array.from({length:21},(_,i)=>{const z=600+i*60;return [80+35*sin((z-600)*TAU/300),230-(z-600)*.062,z]}),
 [0,146,1840],[0,136,2040],[20,125,2240],[45,115,2440],[15,104,2640],[-45,92,2840],[-125,81,3040],
 [-110,70,3240],[-20,59,3440],[15,48,3640],[15,37,3840],[15,26,4040],[15,18,4240]],
 lanes:[-4,4,0,-4,4,0,-4,4,0,-4,4,0]};
const WIDTH=10;
// 顺序与六种景观一致。每段用米标记，头尾各留 48 米渐变，避免弯心突然换抓地力。
const pavements=[
 {name:'沥青',extra:'防滑板',response:1,section:1,ranges:[[228,420],[1122,1356]]},
 {name:'混凝土',extra:'桥面钢板',response:1.02,section:1,ranges:[[102,426],[462,810]]},
 {name:'压雪',extra:'冰湖',response:.98,section:.94,ranges:[[942,1248]]},
 {name:'夯土',extra:'风积沙',response:.99,section:.96,ranges:[[516,978],[1266,1656]]},
 {name:'合金',extra:'能量桥',response:1.02,section:1.02,ranges:[[312,696],[1572,1944]]},
 {name:'黑曜岩',extra:'冷却钢板',response:1,section:1,ranges:[[1140,1434],[2034,2208]]}
];
let pavement,sections;
// 规则版本与地图码、云快照格式分别管理；v2 暂只供隔离验证。
const TRIAL_RULE_V1=1,TRIAL_RULE_V2=2;
let activeTrialRule=TRIAL_RULE_V1;
const modernHandling=()=>!trial||activeTrialRule===TRIAL_RULE_V2;
function pavementAt(d,lead=0){
 const s=mod(d,L);
 for(const [a,b] of sections){
   if(s<a-lead||s>b)continue;
   const u=clamp(min(s-a+lead,b-s)/48);
   return u*u*(3-2*u);
 }
 return 0;
}
function handlingAt(d){
 // 旧图计时保持原有影子物理。天气愈严苛，路面影响愈弱，暴雪完全沿用原值。
 if(trial&&!modernHandling()&&!course.code)return weather.grip;
 const grip=mix(pavement.response,pavement.section,pavementAt(d));
 return clamp(weather.grip*mix(1,grip,clamp((weather.grip-.76)/.24)),.76,1.02);
}
let course,courseIndex,theme,track,L,LAPS,pads,path2D,road,rails,buildings,bends,scenicEvent;
let sprint=false,cup=null,difficulty=1,elimination=null,descentSession=null,pursuit=null,checkpointRun=null,chapterRun=null;
const levels=['休闲','专业','极限'];
// 计时赛始终沿用原规则。锦标赛报名时固定难度，旧赛季按专业级继续。
const raceLevel=()=>trial?1:cup?cup.level??1:difficulty;
const shelters={port:[[.135,.242],[.55,.642]],bay:[[.56,.64]],ice:[[.32,.432],[.713,.79]],orbit:[[.602,.73]],rift:[[.424,.504],[.758,.854]]};
function shelterAt(d){
 const p=mod(d,L);
 for(const [a,b] of course.tunnels||shelters[course.id]||[]){
   if(p>=a*L&&p<=b*L)return clamp(min(p-a*L,b*L-p)/17);
 }
 return 0;
}
// 海湾隧道的曝光仅作用于画面；曲线在洞口内外平滑过渡，不影响抓地或计时。
function bayTunnelExposure(d){
 if(course.id!=='bay'||course.code||course.open)return 1;
 const t=shelterAt(d);return 1+.14*t*t*(3-2*t);
}
const raceLaps=()=>sprint&&!cup?course.short:course.laps;
const raceLabel=()=>cup?'锦标赛 · 第 '+(cup.rounds.length+1)+' 站':sprint?'短局':'标准赛';
let blue,pink;
// 天气只在固定物理步进中演变。所有车手共享路况，暂停、换视角、画质变化均不改变赛程。
const climates={
 clear:   {name:'晴朗'},
 rain:    {name:'小雨',rain:.48,fog:.24,cloud:.52,wind:.22,grip:.92,entry:148,bonus:.10},
 storm:   {name:'雷暴',rain:1,fog:.56,cloud:1,wind:.78,storm:1,grip:.85,entry:140,bonus:.20},
 fog:     {name:'浓雾',fog:1,cloud:.63,wind:.08},
 snow:    {name:'飘雪',snow:.55,fog:.32,cloud:.3,wind:.32,grip:.80,entry:130,bonus:.25},
 blizzard:{name:'暴雪',snow:1,fog:.76,cloud:.75,wind:1,grip:.76,entry:125,bonus:.28},
 sand:    {name:'沙尘',dust:1,fog:.72,cloud:.85,wind:1,grip:.95,entry:150,bonus:.05},
 stars:   {name:'星尘',stars:.58,fog:.12,wind:.15},
 ion:     {name:'离子风暴',stars:1,fog:.45,cloud:.42,wind:.75,storm:1,grip:.92,entry:148,bonus:.10},
 ash:     {name:'火山灰',ash:.6,fog:.42,cloud:.65,wind:.42,grip:.96,entry:152,bonus:.05},
 fire:    {name:'炽热风暴',ash:1,heat:1,fog:.65,cloud:.8,wind:.95,grip:.91,entry:146,bonus:.12}
};
const conditions=['rain','snow','dust','stars','ash','heat','storm','fog','cloud','wind','bonus'];
const selections=new Map();
const raceClimate=()=>cup?'auto':selections.get(course.id)||'auto';
// 天气和提交回调只属于当前挑战。退出、切换到普通比赛时一起释放。
let dailyRun=null;
const trialClimate=()=>dailyRun?.climate||(raceClimate()==='auto'?'clear':raceClimate());
const weatherName=id=>id==='auto'?'动态天气':climates[id].name;
const forecastText=()=>course.forecast.map(weatherName).join(' → ');
let weather;
function resetWeather(){
 const mode=trial?trialClimate():raceClimate();
 weather={mode,wet:0,flash:0,nextBolt:4.6,thunder:Infinity,bolt:0,time:0,travel:0};
 updateWeather(0);
}
function updateWeather(dt){
 const w=weather,path=course.forecast,progress=hero.d/(L*LAPS);
 // 先预留一段稳定路况，再跨圈渐变。计时赛只读取选定的固定天气。
 const stage=progress<.5?0:1;
 const a=w.mode==='auto'?path[stage]:w.mode,b=w.mode==='auto'?path[stage+1]:a;
 const t=clamp((progress-(stage ? .54 : .2))/.19),k=t*t*(3-2*t);
 const from=climates[a],to=climates[b];
 const id=k<.5?a:b;
 if(id!==w.id)w.changedAt=elapsed;
 w.id=id;
 for(const key of conditions)w[key]=mix(from[key]||0,to[key]||0,k);
 // 降雨时立即积水，雨停后水膜缓慢消退，抓地力随之恢复。
 w.wet=dt?max(w.rain,mix(w.wet,w.rain,dt*.26)-.005*dt):w.rain;
 w.grip=mix(from.grip??1,to.grip??1,k)-(w.wet-w.rain)*.15;
 w.entry=mix(from.entry??158.4,to.entry??158.4,k)/3.6;
 moveWeather(dt);
 w.gust=w.dust*(sin(elapsed*1.7)+.4*sin(elapsed*3.1))*.72;
 if(w.storm>.55&&elapsed>=w.nextBolt){
   w.bolt=elapsed;w.nextBolt=elapsed+8.5+sin(elapsed)*1.4;w.thunder=elapsed+.52;
 }
 const age=elapsed-w.bolt;
 w.flash=w.bolt?clamp(age/.09)*clamp(1-age/.68)**2*w.storm:0;
 if(elapsed>=w.thunder){events.push('thunder');w.thunder=Infinity}
}
// 对风速积分，天气变化时粒子不会因已运行时间过长而突然跳位。
function moveWeather(dt){
 weather.time+=dt;weather.travel+=dt*weather.wind;
}
// 每米等弧长采样 Catmull-Rom 闭环，再根据曲率计算超高和侧向基向量。
function curve(knots,t){
 const i=floor(t),u=t-i,p=n=>knots[mod(i+n,knots.length)];
 return [0,1,2].map(k=>{
   const a=p(-1)[k],b=p(0)[k],c=p(1)[k],d=p(2)[k];
   return b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*(b-c)+d-a)));
 });
}
function makeTrack(knots){
 const raw=[{d:0,p:curve(knots,0)}];
 for(let i=1;i<=knots.length*100;i++){
   const a=raw[raw.length-1],p=curve(knots,i/100);
   raw.push({p,d:a.d+Math.hypot(...sub(p,a.p))});
 }
 const len=raw[raw.length-1].d,n=Math.round(len/6)*6,pts=[];
 let k=1;
 for(let i=0;i<n;i++){
   const d=i*len/n;
   while(raw[k].d<d)k++;
   pts.push(lerp(raw[k-1].p,raw[k].p,(d-raw[k-1].d)/(raw[k].d-raw[k-1].d)));
 }
 const dir=i=>unit(sub(pts[mod(i+2,n)],pts[mod(i-2,n)]));
 return pts.map((p,i)=>{
   const f=dir(i),k=cross(dir(i-14),dir(i+14))[1]/28;
   const r=unit(mv(unit(cross(UP,f)),UP,-clamp(k*20,-.31,.31)));
   return {p,f,r,u:cross(f,r),k};
 });
}
// B2 开放路线单独采样，起终点不参与闭环插值；每米保留一个采样点。
function makeOpenTrack(knots){
 if(!Array.isArray(knots)||knots.length<2)throw new Error('Invalid open track');
 const n=knots.length,raw=[{d:0,p:knots[0].slice()}];
 const sample=t=>{
   const i=min(floor(t),n-2),u=t-i,p=j=>knots[clamp(i+j,0,n-1)];
   return [0,1,2].map(k=>{
     const a=p(-1)[k],b=p(0)[k],c=p(1)[k],d=p(2)[k];
     return b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(3*(b-c)+d-a)));
   });
 };
 for(let i=1;i<=(n-1)*100;i++){
   const prev=raw[raw.length-1],p=sample(i/100);
   raw.push({p,d:prev.d+Math.hypot(...sub(p,prev.p))});
 }
 const length=raw[raw.length-1].d,count=Math.max(1,Math.ceil(length)),pts=[];
 let j=1;
 for(let i=0;i<=count;i++){
   const d=length*i/count;
   while(j<raw.length-1&&raw[j].d<d)j++;
   const a=raw[j-1],b=raw[j],span=b.d-a.d;
   pts.push(lerp(a.p,b.p,span?(d-a.d)/span:0));
 }
 const dir=i=>unit(sub(pts[clamp(i+2,0,count)],pts[clamp(i-2,0,count)]));
 return pts.map((p,i)=>{
   const f=dir(i),k=cross(dir(i-14),dir(i+14))[1]/28;
   const r=unit(mv(unit(cross(UP,f)),UP,-clamp(k*20,-.31,.31)));
   return {p,f,r,u:cross(f,r),k};
 });
}
// 预览和小地图采用同一投影，按最长边等比缩放，给车标和轮廓留边。
function mapRoute(line=track,open=!!(course?.open&&line===track)){
 const points=line.filter((_,i)=>i%6===0||(open&&i===line.length-1)).map(({p})=>[p[0],-p[2]]);
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const cx=(min(...xs)+max(...xs))/2,cy=(min(...ys)+max(...ys))/2;
 const span=max(max(...xs)-min(...xs),max(...ys)-min(...ys))/.88;
 return points.map(([x,y])=>[.5+(x-cx)/span,.5+(y-cy)/span]);
}
function setTrack(index,generated){
 // courseIndex 始终指向固定关卡，随机路线有独立的存档身份、景观和路面。
 courseIndex=mod(index,courses.length);course=generated||courses[courseIndex];
 theme=course.theme??courseIndex;
 pavement=pavements[course.deck??theme];sections=course.ranges||pavement.ranges;
 track=course.points||(course.open?makeOpenTrack(course.knots):makeTrack(course.knots));L=track.length-(course.open?1:0);LAPS=raceLaps();
 pads=course.pads||course.lanes.map((x,i)=>[72+Math.round(i*L/course.lanes.length),x]);
 [blue,pink]=course.lights;
 path2D=course.outline||mapRoute();bends=course.turns||findBends();
}
// 用连续曲率识别整段弯道。过滤只持续几米的波动，防止预告在弯心来回闪烁。
function findBends(points=track){
 const list=[];
 for(let d=0;d<points.length;){
   if(abs(points[d].k)<.005){d++;continue}
   const start=d,dir=Math.sign(points[d].k);
   let peak=0;
   while(d<points.length&&points[d].k*dir>.0035){peak=max(peak,abs(points[d].k));d++}
   if(d-start>=24)list.push({start,end:d,dir,sharp:peak>.013});
 }
 return list;
}
// 用不同相位的宽弧和凹弯生成环线，固定起点朝向，允许顺、逆时针行驶。
function courseKnots(rand){
 const n=16+floor(rand()*4),sign=rand()<.5?1:-1,aspect=.85+rand()*.36;
 const a=TAU*rand(),b=TAU*rand(),c=TAU*rand(),h=TAU*rand(),order=rand()<.83?3:4;
 const points=[];
 for(let i=0;i<n;i++){
   const t=TAU*i/n;
   const r=1+.18*cos(order*t+a)+.115*sin(2*t+b)+.066*cos(5*t+c)+.05*(rand()-.5);
   const x=sign*aspect*(1-r*cos(t)),z=r*sin(t)/aspect;
   const y=30+11*sin(2*t+h)+6*cos(3*t+c);
   if(!i)points.push([0,30,0]);
   else if(i===1||i===n-1)points.push([0,30,i===1?.38:-.38]);
   else points.push([x,y,z]);
 }
 let length=0;
 for(let i=0;i<n;i++){
   const [x,,z]=points[i],[u,,v]=points[(i+1)%n];
   length+=Math.hypot(x-u,z-v);
 }
 const scale=(rand()<.6?2110+rand()*158:2480+rand()*148)/length;
 return points.map(([x,y,z])=>[Math.round(x*scale),Math.round(y),Math.round(z*scale)]);
}
// 采样步长与现有赛道一致。非相邻路段每隔 12 米检查，余量覆盖两侧路肩和采样误差。
function clearRoute(points,turns){
 const n=points.length;
 if(n<2000||n>2700||turns.length<6||turns.length>9||turns[0].start<60||turns.at(-1).end>n-48)return false;
 for(let i=0;i<n;i++){
   const a=points[i];
   if(abs(a.k)>.0235||abs(a.f[1])>.205||a.p[1]<10)return false;
   if(i%6)continue;
   const b=points[(i+6)%n];
   // 内侧边界也必须沿行驶方向前进，防止过急弯把路面三角形翻折。
   if(dot(sub(b.p,a.p),a.f)<=WIDTH*abs(dot(sub(b.r,a.r),a.f))+2)return false;
   if(i%12)continue;
   for(let j=i+96;j<min(n,n+i-96);j+=12){
     const q=points[j].p;
     if((a.p[0]-q[0])**2+(a.p[2]-q[2])**2<64**2)return false;
   }
 }
 return true;
}
// 材质变化放在相对平直的路段，加速带优先靠近出弯，避开过渡区。
function routeFeatures(points,rand){
 const n=points.length,ranges=[],pads=[];
 function transition(ratio){
   const mid=Math.round(n*ratio/6)*6;
   let best=Infinity,at=mid;
   for(let d=mid-90;d<=mid+90;d+=6){
     let cost=abs(d-mid)*.000013;
     for(let j=-24;j<=24;j+=6)cost+=abs(points[d+j].k);
     if(cost<best){best=cost;at=d}
   }
   return at;
 }
 for(const a of [.115+rand()*.06,.535+rand()*.09]){
   ranges.push([transition(a)-24,transition(a+.17+rand()*.045)+24]);
 }
 const count=Math.round(n/218);
 for(let i=0;i<count;i++){
   const mid=Math.round(72+i*n/count);
   let best=Infinity,at=mid;
   for(let d=max(60,mid-64);d<=mid+64;d+=4){
     if(ranges.some(([a,b])=>d+16>a&&d<a+48||d+16>b-48&&d<b))continue;
     const cost=abs(points[d+7].k)+abs(d-mid)*.00006+rand()*.002;
     if(cost<best){best=cost;at=d}
   }
   pads.push([at,(floor(rand()*3)-1)*4]);
 }
 return {ranges,pads};
}
const routeCode=seed=>'R1-'+seed.toString(36).toUpperCase().padStart(7,'0');
// 每种景观搭配三套路面，天气取自对应气候。种子只生成数据，不读取当前赛道或比赛状态。
const regions=[
 [[0,0,'霓虹都市'],[2,2,'冰封都市'],[4,4,'星光都会']],
 [[1,1,'夕照海峡'],[5,5,'熔岩海岸'],[0,0,'风暴海湾']],
 [[2,2,'极光冰湖'],[4,2,'冰晶天桥'],[1,2,'雪境栈道']],
 [[3,3,'赤砂荒原'],[5,5,'炽岩峡谷'],[0,3,'沙海公路']],
 [[4,4,'星海遗迹'],[2,2,'霜星轨道'],[0,4,'月影环线']],
 [[5,5,'地心裂隙'],[3,5,'灰烬荒漠'],[4,5,'熔核回廊']]
];
function regionFor(rand){
 const theme=floor(rand()*regions.length);
 return [theme,...regions[theme][floor(rand()*3)]];
}
const routeRandom=seed=>random(Math.imul(seed^0x85ebca6b,0x9e3779b1));
function generateCourse(seed){
 const rand=routeRandom(seed),[theme,deck,climate,name]=regionFor(rand);
 const base=courses[theme],clime=courses[climate],code=routeCode(seed);
 let knots,points,turns,tries=0;
 while(tries++<20){
   knots=courseKnots(rand);
   points=makeTrack(knots);turns=findBends(points);
   if(clearRoute(points,turns))break;
 }
 if(tries>20){
   // 最后用已通过检查的轮廓，按种子改变尺度和方向，避免持续重试。
   const scale=1+rand()*.04,side=rand()<.5?-1:1;
   knots=courseKnots(random(0)).map(([x,y,z])=>[x*side*scale,y*scale,z*scale]);
   points=makeTrack(knots);turns=findBends(points);
 }
 const n=points.length,{ranges,pads}=routeFeatures(points,rand);
 const forecast=[...clime.forecast];
 if(rand()<.5)[forecast[0],forecast[1]]=[forecast[1],forecast[0]];
 if(rand()<.5)forecast[2]='clear';
 const tunnels=theme===1?[]:ranges.slice(0,rand()<.5?1:2).map(([a,b])=>[(a+30)/n,(b-60)/n]);
 const sharp=turns.filter(b=>b.sharp).length;
 return {id:'random-'+code,code,seed,theme,deck,name,knots,ranges,pads,tunnels,tries,points,turns,outline:mapRoute(points),
   level:sharp<3?'入门':sharp<5?'进阶':'挑战',pace:min(5,sharp),laps:Math.round(13300/n),short:n<2320?3:2,
   forecast,extra:[...new Set([...clime.forecast,...(clime.extra||[])])],
   horizon:lerp(base.horizon,clime.horizon,.34),zenith:lerp(base.zenith,clime.zenith,.34),
   lights:[base.lights[0],clime.lights[1]]};
}
// R2 风格和种子都编码进地图码；R1 的生成函数及随机流保持原样。
const r2Styles={H:{name:'高速',salt:0x1f3a92d5,x:.90,z:1.10,y:1},T:{name:'技术',salt:0x5b61d827,x:1.10,z:.90,y:1},M:{name:'山地',salt:0xa9c347b1,x:1,z:1,y:1.25}};
function parseRouteCode(code){
 if(typeof code!=='string')return null;
 let m=/^R1-([0-9A-Z]{7})$/.exec(code);
 if(m){const seed=parseInt(m[1],36);return seed<=0xffffffff?{version:1,seed}:null}
 m=/^R2-([HTM])-([0-9A-Z]{7})$/.exec(code);
 if(!m)return null;const seed=parseInt(m[2],36);
 return seed<=0xffffffff?{version:2,style:m[1],seed}:null;
}
function isDailyRouteCode(code){return parseRouteCode(code)?.version===1}
function r2Candidate(rand,style){
 const c=r2Styles[style],knots=courseKnots(rand).map(([x,y,z])=>[Math.round(x*c.x),37+(y-30)*c.y,Math.round(z*c.z)]);
 const points=makeTrack(knots),turns=findBends(points);return {knots,points,turns};
}
function r2Accept(candidate,style){
 const {points,turns}=candidate;if(!clearRoute(points,turns))return false;
 const sharp=turns.filter(t=>t.sharp).length;
 if(style==='H')return sharp<=2;
 if(style==='T')return sharp>=3;
 const ys=points.map(p=>p.p[1]);return max(...ys)-min(...ys)>=31;
}
// 回退仍执行全部几何与风格检查；绝不返回未验证的路线。
function r2Fallback(style){
 if(!Object.hasOwn(r2Styles,style))throw new Error('Unsupported R2 style');
 const rand=routeRandom(r2Styles[style].salt);
 for(let i=0;i<256;i++){const c=r2Candidate(rand,style);if(r2Accept(c,style))return c.knots}
 throw new Error('No safe R2 fallback');
}
function generateCourseV2(seed,style){
 if(!Number.isInteger(seed)||seed<0||seed>0xffffffff||!Object.hasOwn(r2Styles,style))throw new Error('Invalid R2 route');
 const cfg=r2Styles[style],rand=routeRandom((seed^cfg.salt)>>>0),[theme,deck,climate,name]=regionFor(rand);
 const base=courses[theme],clime=courses[climate],code='R2-'+style+'-'+seed.toString(36).toUpperCase().padStart(7,'0');
 let candidate,tries=0;
 for(;tries<32;tries++){const c=r2Candidate(rand,style);if(r2Accept(c,style)){candidate=c;break}}
 if(!candidate){const knots=r2Fallback(style),points=makeTrack(knots),turns=findBends(points);candidate={knots,points,turns}}
 const {knots,points,turns}=candidate,n=points.length,{ranges,pads}=routeFeatures(points,rand),forecast=[...clime.forecast];
 if(rand()<.5)[forecast[0],forecast[1]]=[forecast[1],forecast[0]];
 if(rand()<.5)forecast[2]='clear';
 const tunnels=theme===1?[]:ranges.slice(0,rand()<.5?1:2).map(([a,b])=>[(a+30)/n,(b-60)/n]);
 const sharp=turns.filter(t=>t.sharp).length;
 return {id:'random-'+code,code,seed,style,theme,deck,name:cfg.name+' · '+name,knots,ranges,pads,tunnels,tries:tries+1,points,turns,outline:mapRoute(points),
   level:sharp<3?'入门':sharp<5?'进阶':'挑战',pace:min(5,sharp),laps:Math.round(13300/n),short:n<2320?3:2,
   forecast,extra:[...new Set([...clime.forecast,...(clime.extra||[])])],horizon:lerp(base.horizon,clime.horizon,.34),zenith:lerp(base.zenith,clime.zenith,.34),lights:[base.lights[0],clime.lights[1]]};
}
function generateRouteByCode(code){
 const parsed=parseRouteCode(code);if(!parsed)throw new Error('Invalid route code');
 return parsed.version===1?generateCourse(parsed.seed):generateCourseV2(parsed.seed,parsed.style);
}
function routeNameByCode(code){
 const p=parseRouteCode(code);if(!p)return '';
 const rand=p.version===1?routeRandom(p.seed):routeRandom((p.seed^r2Styles[p.style].salt)>>>0);
 return (p.version===2?r2Styles[p.style].name+' · ':'')+regionFor(rand)[3];
}
function nextBend(){
 if(hero.v<24)return null;
 const pos=mod(hero.d,L),lead=clamp(hero.v*.78,28,86);
 for(const bend of bends){
   if(bend.end<=pos+7)continue;
   return bend.start-pos<=lead?bend:null;
 }
 return null;
}
function turnAhead(){
 const bend=nextBend();
 if(!bend)return null;
 const gap=bend.start-mod(hero.d,L);
 return {dir:bend.dir,sharp:bend.sharp,metres:gap>hero.v*.16?Math.ceil(gap/10)*10:0};
}
// 场景事件独立随机流，选址覆盖全赛道采样，整个运动范围远离行车空间。
function scenicEventSpec(){
 if(course.code||course.open||!['port','bay'].includes(course.id))return null;
 // 采用对真实固定场景网格做过遮挡射线筛选的位置；事件随机流独立于游戏逻辑。
 const kind=course.id==='port'?'train':'whales',rand=random(kind==='train'?0x7a61f3:0x2b57e9);
 const [distance,side,offset,height]=kind==='train'?[1100,-1,75,32]:[1680,1,68,14];
 const a=at(distance),center=point(a,side*offset,height),clearance=58;
 for(let i=0;i<L;i+=6)if(Math.hypot(track[i].p[0]-center[0],track[i].p[2]-center[2])<clearance)return null;
 return {kind,distance,length:L,center,forward:a.f,right:a.r,up:a.u,clearance,travel:(kind==='train'?4:24)+rand()*4};
}
function scenicEventPose(event,distance,length,lessMotion,fog=0){
 const delta=mod(event.distance-distance+length/2,length)-length/2;
 // 事件在仍可见的行驶窗口内渐显、渐隐；浓雾中逐渐隐藏避免低对比干扰。
 const opacity=clamp((185-delta)/15)*clamp((delta-90)/15)**.6*(1-clamp((fog-.5)/.2)),visible=opacity>1e-6;
 const t=lessMotion?.5:clamp((185-delta)/95);
 return {visible,opacity,offset:mul(event.forward,(t-.5)*event.travel)};
}
// SCENIC EVENT END
// TRACK SAMPLE
function at(d){
 d=course.open?clamp(d,0,L):mod(d,L);const i=floor(d),t=d-i,a=track[i],b=track[course.open?min(i+1,L):(i+1)%L];
 return {p:lerp(a.p,b.p,t),r:lerp(a.r,b.r,t),f:lerp(a.f,b.f,t),u:lerp(a.u,b.u,t),k:mix(a.k,b.k,t)};
}
// 单程的可视缓冲只用于道路与镜头，不改变比赛里程或 AI 的终点。
function visualTrackAt(d){
 const a=at(d);
 if(!course.open||d>=0&&d<=L)return a;
 return {...a,p:mv(a.p,a.f,clamp(d<0?d:d-L,-120,120))};
}
const ahead=d=>track[course.open?clamp(Math.round(d),0,L):mod(Math.round(d),L)];
const point=(a,x=0,y=0,z=0)=>mv(mv(mv(a.p,a.r,x),a.u,y),a.f,z);
// SIMULATION
const colors=[
 ['#e9f5fc','#f62c43','#31eeff'],['#f22332','#261e2d','#ff872e'],
 ['#7140e8','#d6bbff','#fa56ff'],['#ffaa25','#273046','#35bfff'],
 ['#27d7c4','#d2fcfa','#53ffcf'],['#26283b','#e5ad51','#ffc75c']
];
// 车库展示与竞速物理共用一组评分。计时赛锁定白昼的基准参数，保留原有影子。
let selected=0;
const gridModel=(id,player)=>!id?player:id===player?0:id;
const modelOf=c=>gridModel(c.id,selected);
const setups=[
 ['均衡','稳定易上手',85,85,85,85],
 ['极速','直道极速高',99,88,74,79],
 ['漂移','漂移升档快',82,85,90,99],
 ['重装','碰撞损速少',92,80,78,76],
 ['灵活','转向更灵敏',83,90,99,88],
 ['超频','超频蓄能快',95,96,77,82]
].map(([role,trait,v,a,h,d])=>({
 role,trait,ratings:[v,a,h,d],speed:(v-85)*.21,accel:1+(a-85)*.015,
 turn:1+(h-85)*.015,slide:1+(d-85)*.018,
 armor:role==='重装'?.46:1,energy:role==='超频'?1.18:1
}));
const drivers=[
 {name:'你',style:'自由'},
 {name:'烈风',style:'进攻',lane:-2.2,pace:1.2,reach:42},
 {name:'弧光',style:'漂移',lane:2.1,pace:-.7,reach:24},
 {name:'铁壁',style:'防守',lane:0,pace:.6,reach:32},
 {name:'流星',style:'抢带',lane:-3.6,pace:-1.4,reach:30},
 {name:'夜隼',style:'追击',lane:3.6,pace:1,reach:26}
];
const keys=new Set(),held=new Map(),steeringPointers=new Map();
let steeringLightsDirty=false;
function running(key){
 if(keys.has(key))return true;
 for(const action of held.values())if(action===key)return true;
 return false;
}
// 多个同向输入取最大舵量，键盘始终保留离散满舵。
function steeringStrength(action){
 if(keys.has(action))return 1;
 let value=0;
 for(const [id,heldAction] of held)if(heldAction===action)value=max(value,steeringPointers.get(id)?.strength??1);
 return value;
}
let cars,hero,rank,lapTimes,elapsed,charge,burst,slip,hit,timeLeft,msg,msgEnd,phase='home',previous='race',view=0,pb=0,lapRecord=0;
const events=[];
let drift,tapDir=0,tapLeft=0;
const driftReady=.4;
const tierTimes=[driftReady,1.2,2.2],tierColors=['#ffab55','#49cdff','#ffcf43','#d992ff'];
const overdriveDuration=5;
let drive,finishProgress=-1;
function driftTier(){
 if(!drift.dir||drift.time+1e-7<driftReady)return 0;
 if(trial)return 1;
 return drift.time+1e-7>=tierTimes[2]?3:drift.time+1e-7>=tierTimes[1]?2:1;
}
function gainEnergy(amount){
 if(trial||drive.left>0||drive.energy>=1)return;
 drive.energy=clamp(drive.energy+amount*hero.setup.energy);
 if(drive.energy===1){events.push('ready');say('超频就绪 · 再按氮气',1.55)}
}
// 只接受一次新的按下。提前长按不能抢起步，氮气用尽也能主动点燃已满的超频。
function nitroPress(){
 if(trial||running('nitro')||drive.brakeEnabled&&running('brake'))return;
 if(phase==='race'||phase==='count'&&timeLeft<=.23)drive.tap=true;
}
// 消费刹车按下前缓存的氮气动作，避免同一物理步内点按后松刹误点火。
function brakePress(){
 if(!drive?.brakeEnabled||phase!=='race'&&phase!=='count')return;
 drive.tap=false;
 if(hero){hero.power=0;drive.left=0}
}
function updateDrive(c,dt,brake){
 drive.left=max(0,drive.left-dt);
 if(drive.left<1e-7)drive.left=0;
 if(drive.tap&&!brake){
   if(elapsed<=.25&&!drive.start){
     drive.start=true;c.power=1.28;gainEnergy(.12);events.push('boost');
   }else if(drive.energy===1&&!drive.left){
     drive.left=overdriveDuration;drive.energy=0;drive.uses++;
     events.push('overdrive');say('OVERDRIVE',.85);
   }
 }
 drive.tap=false;
 drive.fx=mix(drive.fx,drive.left>0?1:0,dt*9);
 if(!drift.dir&&elapsed>drive.until)drive.chain=0;
}
function breakChain(){
 drive.chain=0;drive.until=0;drive.link=null;drive.pendingLinkReward=null;drive.exitRelease=null;drive.exitResult=null;
}
function rewardDrift(tier,linked=false,perfectExit=false){
 // 每段弯道最多结算一次。连续贴近内线且无碰撞才计入完美漂移。
 const perfect=drift.apex>=.24;
 if(drive.bend!==drift.bend){
   if(chapterRun?.id==='port-link'&&linked&&bends.length>=2&&drift.bend%L===bends[1].start)chapterRun.linkDone=true;
   drive.bend=drift.bend;drive.chain++;drive.until=elapsed+3.8;
   drive.best=max(drive.best,drive.chain);
   if(perfect){drive.perfect++;charge=clamp(charge+.09)}
   const multiplier=1+.15*min(4,drive.chain-1);
   gainEnergy((.052*tier+(perfect?.05:0))*multiplier);
   hero.power=max(hero.power,[0,.48,.86,1.32][tier]);
   events.push('boost');
   if(perfectExit)drive.exitResult=true;
   else say(linked&&drive.chain>1?'连续漂移  ×'+drive.chain:(perfect?'完美漂移':'出弯冲刺')+(drive.chain>1?'  ×'+drive.chain:'  '+Math.round(drift.distance)+' m'),1);
 }
}
function checkPasses(){
 for(const rival of cars){
   if(!rival.id||rival.eliminated)continue;
   const gap=rival.d-hero.d,side=abs(rival.x-hero.x);
   // 必须从后方超过，碰撞挤过不计。每圈每位对手最多奖励一次。
   if(rival.gap>0&&gap<=0&&!hero.cool&&!rival.cool&&!rival.finish&&rival.passed!==lapTimes.length){
     rival.passed=lapTimes.length;
     const close=side>=2.83&&side<4.8;
     if(close){
       drive.close++;charge=clamp(charge+.11);say('极限超车  +11%',1);
       drive.flyby=Math.sign(rival.x-hero.x);events.push('flyby');
     }
     gainEnergy(close?.17:.065);
   }
   rival.gap=gap;
 }
}
let trial=false,trialBest=null,trace=[],ghost=null,publicRaceGhost=null;
const sampleStep=3;
const yawOf=c=>clamp(c.dx*.009+c.steer*.052,-.21,.21)+(c.id?c.slide*.33:drift.angle*.41);
// 按距离存储通过时刻、横向位置、转向和车身偏航。每条赛道只保留最快一圈。
// 赛道长度均为 6 的倍数，最后一个采样点恰好是终点。
function sampleTrial(last,lastX,dt){
 const d=trace.length*sampleStep;
 if(hero.d<d)return;
 const t=(d-last)/(hero.d-last);
 trace.push([Math.round((elapsed-dt*(1-t))*1000),Math.round(mix(lastX,hero.x,t)*100),
   Math.round(hero.steer*100),Math.round(yawOf(hero)*1000)]);
}
function validTrial(value){
 const a=value?.samples;
 return Number.isFinite(value?.time)&&value.time>0&&Array.isArray(a)&&a.length===L/sampleStep+1&&
   a.every((row,i)=>Array.isArray(row)&&row.length===4&&row.every(Number.isInteger)&&
     (i?row[0]>a[i-1][0]:row[0]===0)&&abs(row[1])<=850&&abs(row[2])<=100&&abs(row[3])<=630)&&
   a[a.length-1][0]===Math.round(value.time*1000);
}
// 公开轨迹来自网络，先按当前赛道严格校验；不能修补采样或覆盖本机纪录。
function validPublicGhost(samples,timeMs,length){
 if(!Number.isSafeInteger(timeMs)||timeMs<1||timeMs>600000||
    !Number.isSafeInteger(length)||length<=0||length%sampleStep!==0||
    !Array.isArray(samples)||samples.length<2||samples.length>2048||samples.length!==length/sampleStep+1)return false;
 for(let i=0;i<samples.length;i++){
   const row=samples[i];
   if(!Array.isArray(row)||row.length!==4||!row.every(Number.isSafeInteger)||
      (i===0?row[0]!==0:row[0]<=samples[i-1][0])||row[0]>timeMs||
      Math.abs(row[1])>850||Math.abs(row[2])>100||Math.abs(row[3])>630)return false;
 }
 return samples[samples.length-1][0]===timeMs&&JSON.stringify(samples).length<=65536;
}
// PUBLIC GHOST VALIDATION END
// 影子只供绘制，不进入碰撞、尾流、加速带或排名计算。
function sampleGhost(){
 const source=publicRaceGhost||trialBest;
 if(!trial||!source||elapsed>=source.time||hero.finish)return null;
 const a=source.samples,ms=elapsed*1000;
 let i=0,j=a.length-1;
 while(j-i>1){
   const mid=(i+j)>>1;
   if(a[mid][0]<=ms)i=mid;else j=mid;
 }
 const t=clamp((ms-a[i][0])/(a[j][0]-a[i][0]));
 const value=k=>mix(a[i][k],a[j][k],t);
 return {id:0,d:(i+t)*sampleStep,x:value(1)/100,steer:value(2)/100,yaw:value(3)/1000};
}
function trialDelta(){
 const a=trialBest.samples,p=clamp(hero.d/sampleStep,0,a.length-1),i=min(floor(p),a.length-2);
 return (hero.finish||elapsed)-mix(a[i][0],a[i+1][0],p-i)/1000;
}
function say(s,d=1.15){msg=s;msgEnd=elapsed+d;events.push('say')}
function resetRace(timed=false,rule=TRIAL_RULE_V1,mode='race'){
 if(timed&&rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 // 日赛版本由服务端限定，任何调用均不能将其切换到 v2。
 activeTrialRule=timed&&!dailyRun?rule:TRIAL_RULE_V1;
 if(mode!=='race'&&mode!=='elimination'&&mode!=='descent'&&mode!=='pursuit'&&mode!=='checkpoint')throw new Error('Unsupported race mode');
 if((mode==='descent')!==!!course.open||(course.open&&(timed||dailyRun||cup)))throw new Error('Invalid open course mode');
 if(mode==='elimination'&&(timed||dailyRun||cup||course.id!=='port'))throw new Error('Invalid elimination mode');
 const chapterBay=course.id==='bay'&&((mode==='pursuit'&&chapterRun?.id==='bay-pursuit')||(mode==='checkpoint'&&chapterRun?.id==='bay-time'));
 if(mode==='pursuit'&&(timed||dailyRun||cup||(course.id!=='port'&&!chapterBay)))throw new Error('Invalid pursuit mode');
 if(mode==='checkpoint'&&(timed||dailyRun||cup||(course.id!=='port'&&!chapterBay)))throw new Error('Invalid checkpoint mode');
 publicRaceGhost=null;
 elimination=mode==='elimination'?createElimination([0,1,2,3,4,5],L):null;
 descentSession=mode==='descent'?{mode,course:course.id,rule:'ordinary-current',participants:[0,1,2,3,4,5],distance:L,result:null}:null;
 pursuit=mode==='pursuit'?createPursuit(L):null;
 if(pursuit)pursuit.config={mode:'pursuit',course:course.id,rule:'ordinary-current',participants:[0,1],distance:L};
 checkpointRun=mode==='checkpoint'?createCheckpointRace(L,[L*.25,L*.5,L*.75],9,7):null;
 if(checkpointRun)checkpointRun.config={mode:'checkpoint',course:course.id,rule:'ordinary-current',participants:[0],distance:L};
 if(elimination)elimination.config={mode:'elimination',course:course.id,rule:'ordinary-current',participants:[0,1,2,3,4,5],distance:L*5};
 steeringPointers.clear();steeringLightsDirty=false;
 finishProgress=-1;
 if(chapterRun)chapterRun.linkDone=false;
 trial=timed;LAPS=elimination?5:trial||course.open||pursuit||checkpointRun||chapterRun?1:raceLaps();
 trace=trial?[[0,0,0,0]]:[];ghost=null;tapDir=tapLeft=0;
 cars=(trial||checkpointRun?colors.slice(0,1):pursuit?colors.slice(0,2):colors).map((_,i)=>({id:i,d:[0,8,13,19,26,31][i],x:[0,-4.5,4,0,-4,4][i],
   v:0,dx:0,steer:0,power:0,cool:0,push:0,pad:-999,finish:0,boost:false,aim:0,slide:0,exitBoost:0}));
 if(pursuit)cars[1].d=chapterRun?.id==='bay-pursuit'?25:80;
 for(const c of cars)c.setup=setups[trial?0:modelOf(c)];
 hero=cars[0];elapsed=0;rank=cars.length;lapTimes=[];slip=hit=burst=0;
 drive={energy:0,left:0,fx:0,brake:0,uses:0,tap:false,start:false,chain:0,best:0,until:0,bend:null,perfect:0,close:0,
   rush:0,kick:0,flyby:0,peak:0,passes:0,impacts:0,wetWin:false,
   linkEnabled:!timed&&!cup&&!dailyRun,brakeEnabled:!timed&&!cup&&!dailyRun,exitEnabled:!timed&&!cup&&!dailyRun,
   neutralEnabled:!timed&&!cup&&!dailyRun,
   link:null,pendingLinkReward:null,exitRelease:null,exitResult:null,exitCueBend:null};
 resetWeather();
 drift={dir:0,angle:0,time:0,distance:0,total:0,lock:0,inside:0,guide:0,apex:0,bend:0};
 charge=.64;msg='';msgEnd=0;events.length=0;timeLeft=3;
}
function pilot(c,dt){
 const i=c.id,driver=drivers[i],s=c.setup,k=ahead(c.d+38).k,now=ahead(c.d).k;
 const level=raceLevel(),expert=level===2;
 const bend=max(abs(k),abs(ahead(c.d+64).k)*.9,abs(now)*.65);
 let target=driver.lane+sin(c.d*.023+i*4)*1.24+clamp(k*208,-2.6,2.6);
 // 每种策略先选线再避让。防守车只在后车还没接近时守内线，不横切并排车辆。
 let front=null,back=null;
 for(const o of cars){
   if(c===o||o.finish||o.eliminated)continue;
   if(o.d>c.d&&(!front||o.d<front.d))front=o;
   if(o.d<c.d&&(!back||o.d>back.d))back=o;
 }
 const gap=front?front.d-c.d:Infinity;
 const attack=driver.style==='进攻'&&gap<42&&bend<.007;
 const chase=driver.style==='追击',collect=driver.style==='抢带';
 const tow=chase&&gap<38&&gap>14&&bend<.006;
 if(driver.style==='漂移'||expert){
   const specialist=driver.style==='漂移';
   const sliding=abs(now)>(specialist?.005:.008)&&c.v>weather.entry&&!c.cool;
   if(sliding)target=Math.sign(now)*4.8;
   if(!sliding&&abs(c.slide)>.85&&abs(now)<.004)c.exitBoost=specialist?.8:.53;
   c.slide=mix(c.slide,sliding?Math.sign(now):0,dt*6);
 }
 c.exitBoost=max(0,c.exitBoost-dt);
 if(driver.style==='防守'&&back&&c.d-back.d>10&&c.d-back.d<38)target=abs(k)>.003?Math.sign(k)*3.6:back.x*.75;
 const lane=mod(c.d,L);
 for(const [p,x] of pads){
   if(lane>p-(collect?92:expert?73:52)&&lane<p+10&&abs(c.x-x)<(collect?10:expert?7:4.8))target=x;
 }
 if(tow)target=front.x;
 else if(gap<driver.reach&&abs(target-front.x)<3.65){
   const side=c.x>front.x?1:-1;
   target=front.x+side*4.3;
   if(abs(target)>7.5)target=front.x-side*4.3;
 }
 // 并排时保持横向间距，前车封住去路时提前收油。
 for(const o of cars){
   if(o===c||o.finish||o.eliminated||abs(c.d-o.d)>8||abs(target-o.x)>3.5)continue;
   target=o.x+(c.x>o.x?3.5:-3.5);
 }
 c.aim=clamp(target,-7,7);
 c.steer=clamp((c.aim-c.x)*.26,-1,1);
 c.dx=mix(c.dx,c.steer*(attack?14:12)+weather.gust,dt*4.6*handlingAt(c.d)*s.turn);
 // 追击只调整目标速度。没有瞬移，弯道、天气和碰撞仍然限制车速。
 const affinity=cos((i-theme)*TAU/(drivers.length-1));
 const pursuit=clamp((hero.d-c.d-(chase?28:46)+affinity*26)/110);
 const sprinting=attack||c.exitBoost>0||bend<.0047&&sin((elapsed+i*3)*.57)>.68&&elapsed>6;
 c.boost=sprinting||pursuit>.24;
 const goal=(expert?92:level===0?77:84)+course.pace+driver.pace+affinity*2+s.speed*.55+2.6*sin(c.d*.018+i*1.62);
 const corner=min(21,bend*1020)*(1.2-s.turn*.2-abs(c.slide)*.34);
 const desired=goal-corner+max(sprinting?11:tow?6:0,pursuit*30)+(c.power>0?19:0)-min(30,bend*1900)*(1-weather.grip);
 const blocked=gap<11&&abs(c.x-front.x)<3.15;
 c.v+=clamp(((blocked?min(desired,front.v-3):desired)-c.v)*2,-30,(expert?25:21)*s.accel)*dt;
}
// 仅同圈相邻反向真实弯道允许衔接；弯道标识沿用漂移结算的圈号和起点。
function linkTarget(c){
 const lap=floor((c.d+4)/L);
 const i=bends.findIndex(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir);
 if(i<0||i+1>=bends.length)return null;
 const a=bends[i],b=bends[i+1],gap=b.start-a.end;
 return b.dir===-a.dir&&gap>=0&&gap<=60?{lap,from:a,to:b,switched:false,entered:false}:null;
}
// 使用已有真实弯道与前视里程，避免用屏幕像素或分段猜测判定窗口。
function exitZone(c){
 if(!drive.exitEnabled||!drift.dir||!driftTier()||c.cool||drift.brakeTicks||running('brake')||
    drive.link?.entered&&drive.link.switched)return null;
 const lap=floor((c.d+4)/L),pos=mod(c.d+4,L);
 const bend=bends.find(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir);
 if(!bend||pos<bend.end-45||pos>bend.end)return null;
 return {bend,lap,pos,ready:pos>=bend.end-15};
}
// 只在真实键盘松开或正常 pointerup 后调用；取消与暂停不得制造主动松手。
function steerRelease(action){
 const sign=action==='right'?1:action==='left'?-1:0;
 if(phase!=='race'||!sign||sign!==drift.dir||running('left')||running('right'))return;
 const zone=exitZone(hero);
 if(zone?.ready)drive.exitRelease={bend:drift.bend,lap:zone.lap};
}
function endDrift(clean,perfectExit=false){
 if(!drift.dir)return;
 const tier=driftTier();
 if(clean&&tier){
   if(trial){
     hero.power=max(hero.power,min(.78,.26+drift.time*.23));
     events.push('boost');say('出弯冲刺  ·  '+Math.round(drift.distance)+' m',.85);
   }else if(drive.link&&drive.link.entered&&drive.link.switched&&drift.bend===drive.link.lap*L+drive.link.to.start){
     // 结算等本步碰撞检测结束，避免同一步受撞仍提示成功。
     drive.pendingLinkReward={tier,drift:{...drift},linked:true};
     drive.link=null;
   }else rewardDrift(tier,false,perfectExit);
 }
 if(!clean){breakChain();drive.link=null;drive.pendingLinkReward=null}
 else if(!tier&&drive.link?.entered)drive.link=null;
 drift.dir=0;drift.lock=.24;drift.brakeTicks=0;drive.exitRelease=null;
}
function human(c,dt){
 // 仅在中线持续停留约 60ms 才停舵；保留触点以便滑出后继续控制。
 for(const [id,pointer] of steeringPointers){
   if(pointer.within&&!pointer.neutral&&++pointer.ticks>=8){
     pointer.neutral=true;pointer.analog=true;pointer.strength=0;held.set(id,'neutral');tapLeft=0;steeringLightsDirty=true;
   }
 }
 const s=c.setup;
 const brake=running('brake'),left=running('left'),right=running('right');
 if(brake&&drive.brakeEnabled){c.power=0;drive.left=0}
 drive.brake=mix(drive.brake,Number(brake),dt*12);
 if(!trial)updateDrive(c,dt,brake);
 // 同一帧内按下又松开的点按也能完成一次微调，长按和反向输入直接生效。
 const steer=left||right?Number(right)-Number(left):[...held.values()].includes('neutral')?0:tapLeft>0?tapDir:0;
 tapLeft=max(0,tapLeft-dt);
 const k=ahead(c.d+4).k;
 if(drive.exitRelease&&(left||right||brake||c.cool))drive.exitRelease=null;
 // 正常按住仍用原来的入漂节奏。松手快速回正，反打只在消除旧方向时提速。
 // 计时赛沿用旧响应，确保相同输入可复现已有影子。
 let turnRate=10;
 if(modernHandling()){
   if(!steer)turnRate=28;
   else if(steer*c.steer<0)turnRate=32;
 }
 const steerAmount=left||right?(steer?steer*steeringStrength(steer<0?'left':'right'):0):steer;
 c.steer=mix(c.steer,steerAmount,dt*turnRate*s.turn);
 // 入弯需要连续同向输入。较低的退出阈值可防止曲率波动造成反复切换。
 drift.lock=max(0,drift.lock-dt);
 const completedLink=!!(drive.link&&drive.link.entered&&drive.link.switched&&drift.bend===drive.link.lap*L+drive.link.to.start);
 if(drive.link){
   const link=drive.link,pos=mod(c.d+4,L);
   if(brake||c.cool||c.v<weather.entry-6||floor((c.d+4)/L)!==link.lap||
      !link.entered&&pos>link.to.start+24||link.switched&&steer===link.from.dir)drive.link=null;
   else if(!link.entered&&steer===link.to.dir&&!(left&&right))link.switched=true;
 }
 if(drift.dir){
   const lap=floor((c.d+4)/L),pos=mod(c.d+4,L);
   const current=bends.find(b=>lap*L+b.start===drift.bend&&b.dir===drift.dir&&pos>=b.start-8&&pos<b.end+8);
   // 每段漂移只允许一次轻刹资格，最多 14 个固定物理步；中断必须立即生效。
   if(brake){
     if(drive.brakeEnabled&&!c.cool&&c.v>=weather.entry&&steer===drift.dir&&current&&k*drift.dir>=.0025&&
        (drift.brakeTicks>0||!drift.brakeUsed)){
       drift.brakeUsed=true;drift.brakeTicks=(drift.brakeTicks||0)+1;
       if(drift.brakeTicks>14)endDrift(false);
     }else endDrift(false);
   }else if(drift.brakeTicks){
     if(c.cool||c.v<weather.entry||steer!==drift.dir||!current||k*drift.dir<.0025)endDrift(false);
     else drift.brakeTicks=0;
   }
   if(drift.dir&&!brake&&(c.cool>0||c.v<weather.entry-6))endDrift(false);
   else if(drift.dir&&!brake&&steer===-drift.dir){
     const link=drive.linkEnabled&&driftTier()?linkTarget(c):null,pos=mod(c.d+4,L);
     if(link&&pos>=link.from.end-18&&pos<=link.from.end&&!(left&&right)){
       link.switched=true;
       // 提前出弯奖励也延后到碰撞判定，且仅结算一次。
       drive.pendingLinkReward={tier:driftTier(),drift:{...drift},linked:completedLink};
       drift.dir=0;drift.lock=.24;drive.link=link;
     }else endDrift(false);
   }else if(drift.dir&&!brake&&(!steer||k*drift.dir<.0025)){
     const link=drive.linkEnabled&&steer===drift.dir&&driftTier()?linkTarget(c):null;
     const release=drive.exitRelease;
     const linked=drive.link?.entered&&drive.link.switched;
     const perfectExit=!steer&&release&&release.bend===drift.bend&&release.lap===floor((c.d+4)/L)&&!linked;
     endDrift(true,!!perfectExit);
     if(link){
       if(drive.pendingLinkReward)drive.pendingLinkReward.next=link;else drive.link=link;
     }
   }
 }else{
   const d=mod(c.d+4,L),lap=floor((c.d+4)/L);
   const bend=bends.find(b=>b.dir===steer&&d>=b.start-8&&d<b.end+8);
   const link=drive.link,linkEntry=link&&link.switched&&!link.entered&&bend===link.to&&lap===link.lap&&d<=link.to.start+24;
   if(!brake&&!c.cool&&(!drift.lock||linkEntry)&&c.v>=weather.entry&&k*steer>.0045&&c.steer*steer>.74){
     drift.dir=steer;drift.time=drift.distance=drift.apex=drift.insideTime=0;
     drift.brakeTicks=0;drift.brakeUsed=false;
     drift.bend=lap*L+(bend?.start??floor(d/80)*80);
     if(linkEntry)link.entered=true;
   }
 }
 const holdingBrake=brake&&drift.dir&&drift.brakeTicks>0;
 if(drift.dir&&!holdingBrake){
   const prev=driftTier();
   drift.time+=dt*s.slide;drift.distance+=c.v*dt;drift.total+=c.v*dt;
   const inside=c.x*drift.dir;
   drift.insideTime=inside>=2.3&&inside<=7.6?drift.insideTime+dt:0;
   drift.apex=max(drift.apex,drift.insideTime);
   if(!trial&&prev!==driftTier())events.push('tier'+driftTier());
 }
 const response=handlingAt(c.d);
 drift.angle=mix(drift.angle,drift.dir,dt*(drift.dir?8:6*response));
 const slide=abs(drift.angle);
 const wake=!trial&&cars.some(o=>!o.finish&&!o.eliminated&&o.d-c.d>4&&o.d-c.d<28&&abs(o.x-c.x)<2.7);
 slip=mix(slip,wake?1:0,dt*5);
 const overdrive=drive.left>0&&!brake;
 const nitro=!overdrive&&running('nitro')&&!brake&&charge>(c.boost?.002:.14);
 if(nitro&&!c.boost)events.push('boost');
 c.boost=nitro;
 charge=clamp(charge+dt*((nitro?-.244:.023+slip*.15)+(drift.dir&&!holdingBrake?.105*(1+weather.bonus):0)));
 gainEnergy(dt*(slip*.034+(drift.dir&&!holdingBrake?.019:0)));
 const boost=nitro||c.power>0||overdrive;
 // 用固定时间步平滑镜头反馈，暂停或改变渲染帧率时，视野和加速脉冲都不会跳变。
 drive.rush=mix(drive.rush,clamp((c.v-48)/76),dt*4.5);
 drive.kick=boost&&burst<.1?1:max(0,drive.kick-dt*3.4);
 drive.flyby*=Math.exp(-7*dt);
 burst=mix(burst,boost?1:0,dt*6);
 const desired=brake?22:(overdrive?134.4:boost?(nitro&&c.power>0?112:103):78+slip*5)+s.speed-slide*(4/s.slide);
 const acceleration=overdrive?64:drive.start&&elapsed<.86?52:boost?37:21;
 c.v+=clamp((desired-c.v)*1.52,brake?-47:-19,acceleration*s.accel)*dt;
 // 漂移时保留侧向惯性，车头朝弯内偏转。靠近内侧护栏时减小转向，松手后平滑恢复抓地力。
 const sideForce=clamp(k*c.v*c.v*.083,-15.6,15.6);
 // 高速时只收敛小幅修正，持续转向保留满舵能力。
 const trim=modernHandling()?1-.18*clamp((c.v-78)/38)*(1-abs(c.steer)):1;
 const grip=c.steer*trim*(10.2+min(7,c.v*.078))*sqrt(s.turn)-sideForce;
 const carve=c.steer*(10.5-8*clamp(c.steer*c.x/6))-.62*sideForce;
 let lateral=mix(grip,carve,slide)+weather.gust;
 // 按预告提前转向时，越接近弯内护栏，转向增量越小。出弯留少许松手时间。
 if(steer&&(drift.dir===steer||nextBend()?.dir===steer)){
   drift.inside=steer;drift.guide=.48;
 }else drift.guide=max(0,drift.guide-dt);
 if(drift.guide>0&&lateral*drift.inside>0){
   lateral*=1-clamp((c.x*drift.inside-2.75)/3.55);
 }
 const level=raceLevel();
 if(level===0){
   // 松手时减小弯道离心效应，接近护栏时才逐步介入，不替玩家选线。
   if(!steer)lateral=lateral*.42-c.x*.48;
   if(c.x*lateral>0)lateral*=1-clamp((abs(c.x)-5.6)/2.4);
   lateral-=Math.sign(c.x)*max(0,abs(c.x)-7)*5;
 }else if(modernHandling()&&level===1&&c.x*steer>=0&&c.x*lateral>0){
   // 专业仅在最后约 1.6 米减缓向护栏的侧移，包括松手后的外滑，反打时不介入。
   lateral*=1-.5*clamp((abs(c.x)-6.8)/1.6);
 }
 // 刚按下时快速响应，持续转向逐步回到原有惯性，避免长弯过早贴到内侧。
 let rate=6.8;
 if(modernHandling()){
   if(!steer)rate=20;
   else if(steer*c.dx<0)rate=26;
   else rate=mix(16,rate,abs(c.steer));
 }
 // 刹车至少维持原来的抓地响应，不能拖慢同时进行的反打。
 const lateralRate=mix(rate,3.8,slide)*response*s.turn;
 c.dx=mix(c.dx,lateral,dt*(brake?max(9,lateralRate):lateralRate));
 // 轻刹逐步削弱朝弯外的速度，不将车辆强制吸向道路中心。
 if(holdingBrake&&c.dx*drift.dir<0)c.dx*=max(0,1-dt*6);
}
function simulate(dt){
 const last=hero.d,lastX=hero.x,moves=[];let eliminatedThisStep=0;
 elapsed+=dt;hit=max(0,hit-dt*2.6);
 updateWeather(dt);
 for(const c of cars){
   if(c.eliminated)continue;
   c.power=max(0,c.power-dt);c.cool=max(0,c.cool-dt);
   if(c.id)pilot(c,dt);else human(c,dt);
   c.x+=(c.dx+c.push)*dt;c.push*=Math.exp(-7*dt);
   if(abs(c.x)>8.42){
     c.x=Math.sign(c.x)*8.4;
     if(!c.cool){
       c.v*=1-.24*c.setup.armor;c.cool=.8;c.push=-Math.sign(c.x)*11;
       if(!c.id){drive.impacts++;endDrift(false);breakChain();hit=1;events.push('impact');c.power=0}
     }
     c.dx*=-.3;
   }
   const was=c.d;
   c.d+=c.v*dt/clamp(1-ahead(c.d).k*c.x,.88,1.12);
   const t=mod(c.d,L);
   for(const [p,x] of pads){
     if(t>=p&&t<p+14&&abs(c.x-x)<2.8&&c.d-c.pad>18){
       c.power=!c.id&&drive.brakeEnabled&&running('brake')?0:1.12;c.pad=c.d;
       if(!c.id){charge=min(1,charge+.19);events.push('pad');say('加速带  +19%')}
     }
   }
   if(elimination||pursuit||checkpointRun)moves.push({id:c.id,from:was,to:c.d});
   else if(!c.finish && c.d>=L*LAPS)c.finish=elapsed-dt*(c.d-L*LAPS)/(c.d-was);
 }
 if(checkpointRun){
   const passed=checkpointRun.next,move=moves.find(m=>m.id===0);
   advanceCheckpointRace(checkpointRun,move,elapsed-dt,dt);
   if(checkpointRun.next>passed)say('检查点  +'+checkpointRun.bonus+' 秒',1.2);
 }
 if(pursuit){
   advancePursuit(pursuit,moves,elapsed-dt,dt);
   if(pursuit.result)rank=pursuit.result.reason==='lost'?2:1;
 }
 if(elimination){
   const count=elimination.eliminated.length;
   advanceElimination(elimination,moves,elapsed-dt,dt);
   for(const row of elimination.eliminated.slice(count))cars.find(c=>c.id===row.id).eliminated=true;
   eliminatedThisStep=elimination.eliminated.length-count;
   if(elimination.result)rank=elimination.result.position;
   else if(elimination.eliminated.length>count)say('剩余 '+elimination.active.size+' 位车手',1);
 }
 for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
   const a=cars[i],b=cars[j],z=b.d-a.d,x=b.x-a.x;
   if(a.finish||b.finish||a.eliminated||b.eliminated||abs(z)>4.1||abs(x)>2.83)continue;
   const push=(x>0?1:-1)*(2.83-abs(x))*.47;
   a.x=clamp(a.x-push,-8.4,8.4);b.x=clamp(b.x+push,-8.4,8.4);
   if(a.cool<=0&&b.cool<=0){
     const trailing=z>0?a:b;
     trailing.v*=1-.095*trailing.setup.armor;a.cool=b.cool=.5;
     if(!i){drive.impacts++;endDrift(false);breakChain();events.push('impact');hit=.42}
   }
 }
 // 路肩提示只在入窗口时响一次；受撞步不播放提示或完美出弯结果。
 const exit=exitZone(hero);
 if(exit?.ready&&drive.exitCueBend!==drift.bend){drive.exitCueBend=drift.bend;events.push('exitReady')}
 if(drive.exitResult){drive.exitResult=null;say('完美出弯',1)}
 // 撞墙或撞车已在上方清除待结算；成功时复用原奖励入口。
 if(drive.pendingLinkReward){
   const pending=drive.pendingLinkReward;drive.pendingLinkReward=null;
   const current=drift;drift=pending.drift;
   rewardDrift(pending.tier,pending.linked);
   drift=current;
   if(pending.next)drive.link=pending.next;
 }
 drive.peak=max(drive.peak,hero.v);
 if(weather.rain>.35)drive.wetWin=true;
 if(trial)sampleTrial(last,lastX,dt);
 else if(!elimination?.result&&!pursuit?.result&&!checkpointRun?.result){
   checkPasses();
   const oldRank=rank;
   rank=1+cars.filter(o=>!o.eliminated&&(hero.finish?o.finish&&o.finish<hero.finish:o.d>hero.d)).length;
   if(elimination){
     const danger=rank===elimination.active.size;
     if(danger&&!elimination.danger)say('危险 · 当前末位',.9);
     elimination.danger=danger;
   }
   if(rank<oldRank&&!eliminatedThisStep){drive.passes+=oldRank-rank;events.push('pass')}
 }
 if(checkpointRun?.result?.reason!=='timeout'&&pursuit?.result?.reason!=='lost'&&floor(hero.d/L)>floor(last/L)){
   const crossing=elapsed-dt*(hero.d%L)/(hero.d-last);
   lapTimes.push(crossing-lapTimes.reduce((a,x)=>a+x,0));
   if(!hero.finish&&!elimination&&!pursuit&&!checkpointRun){events.push('lap');say(lapTimes.length===LAPS-1?'最后一圈':'第 '+(lapTimes.length+1)+' 圈',1.65)}
 }
}
// B1 淘汰核心独立于界面和渲染；过线事件按时间及稳定车手 ID 排序。
function createElimination(ids,lapLength){
 if(!Array.isArray(ids)||ids.length<2||new Set(ids).size!==ids.length||!ids.includes(0)||!(lapLength>0))throw new Error('Invalid elimination configuration');
 return {active:new Set(ids),crossings:new Map(ids.map(id=>[id,new Map()])),lapLength,round:1,eliminated:[],result:null,lastDecision:0};
}
function advanceElimination(state,moves,start,dt){
 if(state.result)return;
 const events=[];
 for(const move of moves){
   if(!state.active.has(move.id)||!Number.isFinite(move.from)||!Number.isFinite(move.to)||move.to<=move.from)continue;
   for(let lap=Math.floor(move.from/state.lapLength)+1;lap*state.lapLength<=move.to;lap++){
     events.push({id:move.id,lap,time:start+dt*(lap*state.lapLength-move.from)/(move.to-move.from)});
   }
 }
 events.sort((a,b)=>a.time-b.time||a.id-b.id||a.lap-b.lap);
 for(const event of events){
   if(!state.active.has(event.id))continue;
   const crossed=state.crossings.get(event.id);
   if(!crossed.has(event.lap))crossed.set(event.lap,event.time);
   while(!state.result&&state.active.size>1){
     const count=state.active.size;
     const passed=[...state.active].filter(id=>state.crossings.get(id).has(state.round))
       .map(id=>({id,time:state.crossings.get(id).get(state.round)})).sort((a,b)=>a.time-b.time||a.id-b.id);
     if(passed.length<count-1)break;
     const safe=new Set(passed.slice(0,count-1).map(x=>x.id));
     const loser=[...state.active].find(id=>!safe.has(id));
     const when=Math.max(state.lastDecision,passed[count-2].time);
     state.lastDecision=when;state.active.delete(loser);state.eliminated.push({id:loser,position:count,time:when});state.round++;
     if(loser===0||state.active.size===1){
       const move=moves.find(m=>m.id===0),t=dt>0?Math.max(0,Math.min(1,(when-start)/dt)):0;
       const distance=move?move.from+(move.to-move.from)*t:0;
       state.result={position:loser===0?count:1,reason:loser===0?'eliminated':'win',won:loser!==0,time:when,distance};
     }
   }
   if(state.result)break;
 }
}
// B1 ELIMINATION END
// B3：只按终点过线时刻决胜，碰撞和途中排名不能结束比赛。
function createPursuit(length){
 if(!Number.isFinite(length)||length<=0)throw new Error('Invalid pursuit distance');
 return {length,result:null};
}
function advancePursuit(state,moves,start,dt){
 if(state.result)return;
 const crossings=moves.filter(m=>m.from<state.length&&m.to>=state.length&&m.to>m.from)
   .map(m=>({id:m.id,time:start+dt*(state.length-m.from)/(m.to-m.from)}))
   .sort((a,b)=>a.time-b.time||a.id-b.id);
 if(!crossings.length)return;
 const first=crossings[0],draw=crossings.length>1&&crossings[1].time===first.time;
 const player=moves.find(m=>m.id===0),fraction=dt?Math.max(0,Math.min(1,(first.time-start)/dt)):0;
 state.result={reason:draw?'draw':first.id===0?'won':'lost',won:draw?null:first.id===0,
   time:first.time,distance:player?Math.min(state.length,player.from+(player.to-player.from)*fraction):0};
}
// B3 PURSUIT END
// 续时、终点和超时共用物理步内的时间轴；同一时刻优先过点或完赛。
function createCheckpointRace(length,points,initial,bonus){
 if(!Number.isFinite(length)||length<=0||!Array.isArray(points)||points.some((x,i)=>!Number.isFinite(x)||x<=0||x>=length||(i&&x<=points[i-1]))||!Number.isFinite(initial)||initial<=0||!Number.isFinite(bonus)||bonus<=0)throw new Error('Invalid checkpoint configuration');
 return {length,points:points.slice(),remaining:initial,bonus,next:0,result:null};
}
function advanceCheckpointRace(state,move,start,dt){
 if(state.result)return;
 let offset=0;
 const timeout=when=>{
   const fraction=dt?Math.max(0,Math.min(1,when/dt)):0;
   state.result={reason:'timeout',won:false,time:start+when,distance:Math.max(0,Math.min(state.length,move.from+(move.to-move.from)*fraction)),nextTarget:state.points[state.next]??state.length};
   state.remaining=0;
 };
 while(move.to>move.from){
   const finish=state.next===state.points.length,target=finish?state.length:state.points[state.next];
   if(!(move.from<target&&move.to>=target))break;
   const event=dt*(target-move.from)/(move.to-move.from),wait=event-offset;
   if(wait>state.remaining){timeout(offset+state.remaining);return}
   state.remaining-=wait;offset=event;
   if(finish){state.result={reason:'finished',won:true,time:start+event,distance:state.length};return}
   state.next++;state.remaining+=state.bonus;
 }
 if(state.remaining<=dt-offset){timeout(offset+state.remaining);return}
 state.remaining-=dt-offset;
}
// B3 CHECKPOINT END


// ENGINE
const moreTools=$('moreTools'),toolsBar=moreTools.parentElement;
function closeMoreTools(){toolsBar.classList.remove('more-open');moreTools.setAttribute('aria-expanded','false')}
moreTools.onclick=()=>{const open=toolsBar.classList.toggle('more-open');moreTools.setAttribute('aria-expanded',String(open))};
// 除“更多”按钮自身（由 onclick 切换）外，点击面板项、工具栏其他按钮或页面空白都关闭菜单。
document.addEventListener('click',event=>{if(!event.target.closest||!event.target.closest('#moreTools'))closeMoreTools()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&toolsBar.classList.contains('more-open')){closeMoreTools();moreTools.focus()}});
const gl=scene.getContext('webgl2',{antialias:false,alpha:false,powerPreference:'high-performance'});
if(!gl){
 $('home').innerHTML='<p style="margin:22vh 10vw">这条赛道需要 WebGL 2。请在浏览器中开启硬件加速后刷新。</p>';
 $('help').onclick=()=>$('guide').showModal();$('understood').onclick=()=>$('guide').close();
 $('guideMix').hidden=true;
 $('sound').hidden=$('garageButton').hidden=$('difficulty').hidden=$('careerButton').hidden=true;
 return;
}
function program(vs,fs){
 const p=gl.createProgram();
 for(const [source,type] of [[vs,gl.VERTEX_SHADER],[fs,gl.FRAGMENT_SHADER]]){
   const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+source);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
   gl.attachShader(p,s);gl.deleteShader(s);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const u={};
 for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const {name}=gl.getActiveUniform(p,i);u[name.split('[')[0]]=gl.getUniformLocation(p,name);
 }
 return {p,u};
}
const screenVS=`
out vec2 uv;
void main(){
 uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
 gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const atmosphere=`
uniform vec3 horizon,zenith;
uniform int zone;
uniform vec3 front; // 云量、雾量、闪电亮度
uniform vec3 mistTint;
uniform sampler2D weatherMap;
float field(vec2 p){return texture(weatherMap,p).r;}
float hash(vec2 p){
 vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
vec3 haze(vec3 ray){
 float f=clamp(ray.y,0.,1.);
 vec3 base=mix(horizon,zenith,smoothstep(.0,.59,f));
 float glow=pow(max(0.,dot(ray,normalize(vec3(-.45,.12,.94)))),5.);
 base+=(zone==0?vec3(.46,.015,.156):horizon*.24)*glow*exp(-f*3.);
 base=mix(base,mistTint,front.y*(.96-.75*smoothstep(.0,.65,f)));
 return base+front.z*vec3(.19,.22,.31);
}`;
const sky=program(screenVS,`
in vec2 uv;uniform mat3 cam;uniform vec2 extent;uniform float time;out vec4 frag;
uniform float strike,cloudShift;
`+atmosphere+`
void main(){
 vec3 ray=normalize(cam*vec3((uv*2.-1.)*extent,1.));
 vec3 sky=haze(ray);
 vec3 moon=normalize(zone==0?vec3(-.33,.42,1.):vec3(.48,.225,1.));
 vec3 delta=ray-moon;
 float d=length(delta);
 if(zone==0||zone==2||zone==4){
   vec2 p=(ray.xy+ray.z*.35)*240.;
   float star=step(.992,hash(floor(p)))*(1.-smoothstep(.0,.23,length(fract(p)-.5)));
   sky+=star*smoothstep(.075,.34,ray.y)*.8;
 }
 if(zone==2){
   float arc=ray.x*7.+ray.z*4.+time*.2;
   float band=ray.y-.22-.09*sin(arc)-.042*cos(arc*2.7+time*.17);
   float wave=.57+.18*cos(ray.x*50.+ray.z*80.+time*.4)+.16*sin(ray.z*180.+ray.x*216.+band*8.);
   sky+=vec3(.08,.95,.59)*exp(-abs(band)*7.)*wave*smoothstep(-.04,.018,band);
   sky+=vec3(.38,.21,.86)*exp(-abs(band-.12)*10.)*wave;
   sky+=vec3(.08,.58,.45)*wave*exp(-abs(band)*45.);
 }else if(zone==4){
   vec2 q=vec2(dot(delta,normalize(vec3(1.,0.,-.48))),delta.y);
   float rings=length(vec2(q.x,q.y*5.-q.x*1.25));
   float band=smoothstep(.23,.235,rings)*(1.-smoothstep(.36,.365,rings));
   sky=mix(sky,vec3(.89,.61,1.)*(.68+.18*sin(rings*272.)),band*step(0.,q.y-q.x*.25));
   vec3 planet=mix(vec3(.12,.045,.26),vec3(.69,.44,.94),smoothstep(-.14,.12,q.y+q.x*.7));
   float lat=q.y+q.x*.18+.012*sin(q.x*27.+time*.15);
   planet*=.86+.09*sin(lat*175.)+.18*field(vec2(q.x*.05+time*.001,lat*2.6));
   sky=mix(sky,planet,1.-smoothstep(.175,.178,d));
   sky+=vec3(.65,.47,1.)*.6*exp(-abs(d-.177)*110.);
   sky+=vec3(.91,.62,1.)*band*(.68+.18*sin(rings*272.))*step(q.y-q.x*.25,0.);
 }else{
   vec3 light=zone==0?vec3(.74,.96,1.):zone==5?vec3(1.,.36,.12):vec3(1.,.93,.61);
   float radius=zone==3?.064:.122;
   sky+=light*(.28*exp(-d*4.)+.25*exp(-abs(d-radius)*49.));
   float disc=1.-smoothstep(radius-.002,radius,d);
   if(zone==1&&delta.y<0.)disc*=smoothstep(.12,.23,fract(delta.y*52.));
   sky=mix(sky,light,disc);
 }
 // 天空与镜面共用世界方向，云层和闪电在倒影中保持一致。
 if(front.x>.001){
   vec2 p=ray.xz*.027/max(.09,ray.y+.12)+vec2(cloudShift,0.);
   float n=.56*field(p)+.28*field(p*2.6)+.16*field(p*5.8);
   float cover=front.x*smoothstep(.54-front.x*.34,.74,n)*smoothstep(-.03,.16,ray.y);
   vec3 clouds=mistTint*(1.13-n*.85)+vec3(.32,.41,.6)*front.z;
   sky=mix(sky,clouds,cover);
   sky=mix(sky,mistTint,front.y*front.y*.58);
 }
 if(front.z>.001&&ray.y>0.){
   float h=ray.y;
   float jag=field(vec2(h*.28,strike))-.5;
   float arc=sin(atan(ray.x,ray.z)*3.+strike+h*.57+jag*.13+.03*field(vec2(h*1.4,strike)));
   vec3 bolt=zone==4?vec3(.57,.39,1.):vec3(.64,.82,1.);
   sky+=bolt*front.z*(1.-smoothstep(.2,.6,h))*(2.1*exp(-abs(arc)*108.)+.46*exp(-abs(arc)*7.));
 }
 frag=vec4(sky,1.);
}`);
const city=program(`
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 col;
layout(location=3)in vec2 tex;layout(location=4)in float category;
uniform mat3 axes,cam;uniform vec3 origin,eye;uniform vec2 extent;
uniform float worldTime;
out vec3 N,P;out vec4 C;out vec2 uv;flat out int kind;
void main(){
 P=origin+axes*p;N=axes*n;C=col;uv=tex;kind=int(category+.5);
 if(kind==9){
   float a=worldTime*.72;
   P.xy=tex+mat2(cos(a),sin(a),-sin(a),cos(a))*(P.xy-tex);
 }else if(kind==10){
   P.xz+=tex*(fract(worldTime*.17+C.a)-.5);
 }else if(kind==11){
   float a=fract(worldTime*.43+C.a);
   P+=vec3(tex.x*a,154.*a*(1.-a),tex.y*a);
 }
 vec3 v=(P-eye)*cam;
 gl_Position=vec4(v.xy/extent,1.00053*v.z-.4001,v.z);
}`,`
in vec3 N,P;in vec4 C;in vec2 uv;flat in int kind;
uniform vec3 eye;uniform vec2 size;uniform sampler2D mirror,atlas;
uniform float t,trackLen,eventOpacity,eventTint;uniform vec3 spots[6];uniform int carCount,openRoute;
uniform vec3 surface; // 路面水量、降雨强度、积雪
uniform int deck;
uniform bool fixedRift;
uniform float roadDetail;
out vec4 frag;
`+atmosphere+`
float stripe(float v,float r,float aa){return 1.-smoothstep(r-aa,r+aa,abs(v));}
float windows(vec2 z){
 vec2 id=floor(z);
 float h=hash(id);
 vec2 pixel=abs(fract(z)-.5);
 vec2 edge=smoothstep(vec2(.24,.21),vec2(.36,.34),pixel);
 return (1.-edge.x)*(1.-edge.y)*step(.36,h)*(.25+.68*hash(floor(id/vec2(3,5))))*(.25+h*.77);
}
void main(){
 vec3 delta=P-eye;float dist=length(delta);
 vec3 V=-normalize(delta),normal=normalize(N);
 if(dot(normal,V)<0.)normal=-normal;
 vec3 c=C.rgb;
 if(kind==1){
   float x=uv.x,z=uv.y,ax=abs(x);
   vec2 noise=vec2(hash(floor(uv*vec2(41.,21.))),hash(floor(uv*vec2(9.,30.))))-.5;
   vec2 sampleAt=gl_FragCoord.xy/size+noise*vec2(.0032,.022)/(1.+dist*.022);
   float pool=0.,frost=0.;
   if(surface.x+surface.z>.001){
     float patchiness=field(uv*vec2(.005,.002))*.74+field(uv*.014)*.26;
     pool=surface.x*smoothstep(.19,.78,patchiness);
     frost=surface.z*clamp(.06+.72*smoothstep(5.8,9.5,ax)+.35*patchiness,0.,1.);
     sampleAt.y+=surface.y*(field(uv*.03+vec2(0.,t*.09))-.5)*.018;
   }
   vec3 refl=texture(mirror,sampleAt).rgb;
   float aa=clamp(fwidth(x)*.65,.005,.18);
   float lane=abs(mod(x+2.5,5.)-2.5);
   float markings=stripe(lane,.055,aa)*step(5.,mod(z,12.))*(1.-smoothstep(6.,9.,ax));
   float az=clamp(.6*fwidth(z),.01,.32);
   float joint=stripe(mod(z+3.,6.)-3.,.045,az);
   float white=stripe(ax-8.85,.062,aa);
   float edge=stripe(ax-9.45,.09,aa);
   // 材质沿赛道展开，车辙和裂隙不会随车移动。先算干燥基底，再统一覆盖天气与指引。
   float section=mix(C.r,C.g,smoothstep(5.,9.,ax));
   float detail=1.-smoothstep(12.,68.*roadDetail,dist);
   float grain=noise.x*detail;
   float mottling=field(uv*vec2(.005,.002))-.5;
   float tracks=abs(abs(mod(x+.14*mottling+2.5,5.)-2.5)-1.04);
   float rut=1.-smoothstep(.12,.48,tracks);
   float reflectivity=.38;
   float seam=stripe(lane,.032,aa);
   vec3 paint=vec3(.49,.60,.63);
   if(deck==0){
     float tar=abs(field(uv*vec2(.002,.0008))-.46);
     float rib=stripe(mod(z+.25,.5)-.25,.045,az)*detail;
     c=vec3(.062,.081,.12)+grain*.047+.04*mottling-.02*rut;
     c+=section*(vec3(.067,.078,.096)-.074*rib-.042*joint);
     c*=1.-.35*stripe(tar,.007,.012)*detail;
     reflectivity=.38-section*.16;
   }else if(deck==1){
     float slab=hash(floor(vec2(x/5.,z/6.)));
     float tooth=stripe(mod(z+.42,.84)-.42,.085,az)*detail;
     vec3 concrete=vec3(.41,.375,.35)+.05*slab+.062*grain+.04*mottling-.045*rut;
     vec3 bridge=vec3(.188,.202,.238)+.05*grain-.053*tooth;
     c=mix(concrete,bridge,section)*(1.-.44*max(joint,seam)*detail);
     c+=section*.09*stripe(mod(z+2.84,6.)-3.,.055,az)*detail;
     reflectivity=.135+.24*section;
     paint=vec3(.55,.48,.34);
   }else if(deck==2||deck==5){
     // 扰动两层脉络，冰面保留深浅层次，火山岩的熔光集中在路肩。
     vec2 p=uv*vec2(1.14,.83)+.34*mottling;
     float vein=abs(sin(p.x*.86+p.y*.52)+.72*cos(p.y*1.35-p.x*.41)+.26*mottling);
     float line=stripe(vein,.022,clamp(fwidth(vein)*.6,.012,.13))*detail;
     float rim=exp(-vein*6.);
     if(deck==2){
       vec3 snow=vec3(.39,.53,.65)+grain*.074+mottling*.10-rut*.084;
       vec3 ice=vec3(.045,.265,.395)+vec3(.33,.62,.69)*(line*.65+rim*.28)+.12*mottling;
       c=mix(snow,ice,section);
       reflectivity=.105+.36*section;
       markings*=.72-.29*section;
     }else{
       vec3 rock=vec3(.083,.048,.077)+.069*mottling+.048*grain;
       rock+=vec3(1.,.24,.03)*(line+.34*rim)*smoothstep(.0,.31,mottling+.1)*smoothstep(1.,8.,ax);
       vec3 steel=vec3(.214,.18,.192)*(1.-.48*max(joint,seam))+.046*grain;
       c=mix(rock,steel,section);
       reflectivity=.22+.17*section;
       paint=vec3(.85,.52,.33);
     }
   }else if(deck==3){
     float sand=field(uv*vec2(.018,.028))-.5;
     float ripple=sin(z*7.6+sin(x*1.9)*1.4+x*2.+mottling);
     float tread=stripe(mod(z+x*.36+.22,.44)-.22,.045,az);
     c=mix(vec3(.46,.195,.089),vec3(.73,.407,.18),section);
     c+=grain*.09+.14*mottling+.066*sand+.048*detail*section*ripple;
     c*=1.-rut*(.22+.11*tread*detail);
     reflectivity=.068;
     paint=vec3(.62,.48,.29);
     markings*=.6+.35*sand;
   }else{
     vec2 cell=vec2(1.73205,1.)*2.;
     vec2 a=abs(mod(uv,cell)-.5*cell),b=abs(mod(uv+.5*cell,cell)-.5*cell);
     vec2 h=dot(a,a)<dot(b,b)?a:b;
     float hex=1.-max(h.y,dot(h,vec2(.866025,.5)));
     float grid=stripe(hex,.024,max(.012,fwidth(hex)*.55))*detail;
     c=mix(vec3(.112,.105,.206),vec3(.11,.041,.274),section);
     c+=vec3(.27,.4,.79)*grid*(.3+.44*section);
     c+=vec3(.05,.25,.42)*section*(.5+.5*cos(x*1.28+z*.47));
     c*=1.-.33*max(seam,joint)*(1.-section);
     reflectivity=.36+.15*section;
   }
   c=c*(1.-pool*.68)+refl*(reflectivity*(1.+.45*smoothstep(3.,35.,dist)+grain*.24)+.48*pool);
   c=mix(c,vec3(.53,.67,.79)+grain*.105,frost);
   // 雪地压低大面积高光，车道线和路肩仍保留高对比度。
   if(deck==2)c-=max(c-.54,vec3(0.))*.46;
   c+=paint*(markings+white);
   c+=vec3(.08,.57,.88)*(edge+.17*exp(-abs(9.45-ax)));
   // 棋盘线横跨首尾两段，覆盖非周期纹理的接缝，浅色雪地也能看清终点。
   float finish=openRoute==1?z-trackLen:(z>trackLen*.5?z-trackLen:z);
   if(abs(finish)<2.){
     float tile=mod(floor(finish/.75)+floor(x/.75),2.);
     vec3 flag=mix(vec3(.033,.056,.10),vec3(.84,.9,.98),tile);
     float border=smoothstep(1.5-az,1.5+az,abs(finish));
     flag=mix(flag,vec3(.09,.16,.24),border);
     c=mix(c,flag,1.-smoothstep(1.68,1.68+az,abs(finish)));
   }
   for(int i=0;i<6;i++){
     if(i>=carCount)break;
     vec3 s=spots[i];vec2 q=vec2(x-s.x,openRoute==1?z-s.y:mod(z-s.y+trackLen*.5,trackLen)-trackLen*.5);
     if(abs(q.x)<5.5&&abs(q.y)<14.){
       float occlusion=1.-smoothstep(.44,1.5,length(q*vec2(.57,.4)));
       c*=1.-.86*occlusion;
       float light=deck==2?.50:1.;
       c+=vec3(.016,.5,.85)*exp(-.42*dot(q,q))*.58*light;
       c+=vec3(.03,.64,.99)*exp(-abs(abs(q.x)-1.05)*2.4-abs(q.y+2.45)*.56)*(.51+s.z*.64)*light;
       c+=vec3(.16,.21,.24)*exp(-abs(q.x)*.5-abs(q.y-4.)*.15)*smoothstep(1.,4.,q.y)*light;
       float beam=abs(abs(q.x)-.78)/(.32+max(q.y,0.)*.21);
       c+=vec3(.24,.39,.49)*front.y*exp(-beam*beam)*smoothstep(1.,3.,q.y)*(1.-smoothstep(4.,14.,q.y));
     }
   }
 }else if(kind==6){
   // 海面和熔岩沿世界坐标采样，不随摄像机移动。
   vec2 p=P.xz;
   float wave=sin(p.x*.56+sin(p.y*.32)+t)*sin(p.y*.81-t*.76);
   if(openRoute==1){
     c=mix(vec3(.035,.22,.30),vec3(.12,.58,.64),.45+.3*wave);
   }else if(zone==5){
     float crack=abs(sin(p.x*.31+wave*.4)+cos(p.y*.41)+wave*.5);
     c=mix(fixedRift?vec3(.29,.11,.025):vec3(.36,.032,.01),fixedRift?vec3(.78,.42,.10):vec3(1.,.48,.04),exp(-crack*3.2));
   }else if(zone==0){
     c=vec3(.018,.054,.13)+vec3(.07,.37,.57)*(.5+.5*wave)*pow(1.-abs(V.y),3.);
   }else{
     c=mix(vec3(.048,.12,.26),horizon,(.14+.62*pow(1.-abs(V.y),3.)));
     c+=vec3(.91,.50,.18)*pow(max(0.,dot(-V.xz,normalize(vec2(.48,1.)))),16.)*(.44+.46*wave);
     float foam=smoothstep(.69,.94,wave)*smoothstep(.03,.21,abs(V.y));
     c+=vec3(.65,.66,.72)*foam;
   }
 }else if(kind==7){
   // 洞壁的纵向光路沿里程连续采样，经过弯道时不会在网格接缝处跳动。
   float lane=fract(uv.x),seam=fract(uv.y/12.);
   float line=1.-smoothstep(.012,.041,abs(lane-.5));
   float pulse=pow(.5+.5*cos(uv.y*.083-t*2.3),5.);
   float facet=.58+.31*abs(normal.y)+.16*normal.x;
   c*=facet*(.75+.25*field(uv*vec2(.013,.002)));
   if(zone==2||zone==5){
     float veins=abs(field(uv*vec2(.10,.007))-.52);
     c+=exp(-veins*40.)*(zone==2?vec3(.48,.95,1.):fixedRift?vec3(.78,.39,.08):vec3(1.,.26,.014))*(.42+pulse*.65);
   }else if(zone==4){
     float cell=fract(uv.x*9.);
     float stream=smoothstep(.86,.99,cell)*pow(fract(uv.y*.022+t*.74+hash(vec2(floor(uv.x*9.),0.))),5.);
     c=vec3(.053,.023,.17)+vec3(.17,.045,.36)*pulse;
     c+=vec3(.52,.73,1.)*(line+stream)+vec3(.28,.08,.62)*smoothstep(.91,1.,seam);
   }else{
     c*=.74+.26*smoothstep(.0,.09,seam);
     c+=mix(vec3(.1,.9,1.),vec3(.82,.24,1.),step(.5,fract(uv.x*.5)))*line*(.57+.75*pulse);
     c+=vec3(.36,.58,.94)*(1.-smoothstep(.02,.03,seam));
     if(zone==0){
       float dash=fract(uv.y/8.-t*.53-abs(lane-.5)*1.3);
       c+=vec3(.17,.84,1.)*smoothstep(.78,.88,dash)*stripe(lane-.5,.21,.02)*(.3+.7*pulse);
     }
   }
 }else if(kind==13){
   // 海湾水下风格的静态洞壁：以路程渐变衔接洞口与内部，避免闪烁。
   float s=uv.y/trackLen;
   float interior=smoothstep(.56,.575,s)*(1.-smoothstep(.625,.64,s));
   float lane=fract(uv.x),seam=fract(uv.y/24.);
   float light=1.-smoothstep(.025,.07,abs(lane-.5));
   c=mix(vec3(.42,.66,.67),vec3(.075,.22,.29),interior);
   c+=vec3(.18,.54,.58)*light+vec3(.04,.16,.18)*(1.-smoothstep(.015,.035,seam));
 }else if(kind==8){
   float streams=field(vec2(uv.x*.19,(uv.y-t*.64)*.085))*.65+.35*field(vec2(uv.x*.52,uv.y*.22-t*.35));
   c*=.52+streams*.86;
   c+=smoothstep(.45,.9,streams)*(openRoute==1?vec3(.24,.7,1.):zone==5?vec3(.64,.58,.06):zone==2?vec3(.34,.7,1.):vec3(.64,.37,.14));
 }else if(kind==12){
   vec2 p=P.xz;
   float fault=abs(sin(p.x*.077+sin(p.y*.13)*.31)+cos(p.y*.052)+.13*field(p*.025));
   c=mix(vec3(.055,.17,.32),vec3(.32,.68,.82),smoothstep(.02,.16,fault));
   c+=vec3(.42,.77,.85)*exp(-abs(fault-.12)*41.);
 }else if(kind==10||kind==11){
   c=C.rgb;
 }else if(kind==2){
   vec2 grid=uv*vec2(.61,.31);
   float l=windows(grid);
   float section=hash(floor(grid/vec2(6.,11.)));
   float bars=step(.88,fract(grid.y))*.05;
   c=vec3(.03,.054,.11)*(1.+section*.42)+bars*C.rgb;
   c+=l*mix(C.rgb,vec3(.86,.7,.53),step(.88,section))*.86;
   c+=step(.975,fract(grid.x/8.))*.12*C.rgb;
 }else if(kind==3){
   vec4 sign=texture(atlas,uv);
   c=sign.rgb*(.88+.1*sin(uv.y*3900.+t*5.));
   if(zone==0)c+=vec3(.14,.35,.46)*pow(.5+.5*sin(uv.y*32.+t*2.),12.);
 }else if(kind==4){
   float h=fract(uv.y*3.-t*1.7-abs(uv.x-.5)*.92);
   c=mix(vec3(.015,.24,.33),vec3(.26,1.,1.),step(.5,h));
   c+=vec3(.06,.46,.39)*step(.465,abs(uv.x-.5));
 }else{
   float rim=pow(1.-max(0.,dot(normal,V)),3.);
   float diffuse=max(0.,dot(normal,normalize(vec3(-.4,.9,-.34))));
   vec3 highlight=reflect(-V,normal);
   float shine=pow(max(0.,dot(highlight,normalize(vec3(.32,.72,.5)))),18.);
   vec3 lit=c*(vec3(.28,.34,.51)+diffuse*vec3(.62,.6,.58));
   lit+=rim*vec3(.08,.16,.23)+shine*vec3(.54,.68,.84);
   c=mix(lit,C.rgb,C.a);
 }
 float mist=smoothstep(mix(24.,10.,front.y),mix(395.,79.,front.y),dist);
 c+=front.z*(c*.28+vec3(.05,.07,.12));
 c=mix(c,haze(-V),mist*(.92+.08*front.y));
 frag=vec4(c*mix(1.,.55,eventTint),mix(1.,clamp(eventOpacity,0.,1.),eventTint));
}`);
// 单独的车身程序让场景继续使用原有材质。关节在局部空间运动，倒影、车库与赛道共享同一姿态。
const racer=program(`
layout(location=0)in vec3 p;layout(location=1)in vec3 n;layout(location=2)in vec4 col;
layout(location=3)in vec2 pivot;layout(location=4)in float category;
uniform mat3 axes,cam;uniform vec3 origin,eye;uniform vec2 extent,offset;
uniform vec4 motion; // 速度、制动、侧滑方向、推进功率
uniform float clockTime,over;
out vec3 N,P,local;out float trail;flat out int mat;
mat2 rotateBy(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 vec3 q=p,normal=n;mat=int(category+.5);
 int joint=int(col.a+.5);
 trail=0.;
 if(joint==1){
   float deployment=motion.y*.48+abs(motion.z)*.14+motion.z*sign(p.x)*.12+over*.31;
   mat2 turn=rotateBy(deployment-motion.x*.058);
   vec2 hinge=vec2(.7,-1.14);
   q.yz=hinge+turn*(q.yz-hinge);normal.yz=turn*normal.yz;
   q.x*=1.+over*.07;
 }else if(joint==2){
   q.y+=over*(.048+.08*fract((p.z+1.5)/.108));
 }else if(joint==3){
   q.xy=pivot+(p.xy-pivot)*(1.+motion.w*.083+over*.052);
 }else if(joint==4){
   mat2 turn=rotateBy(clockTime*1.4);
   q.xy=pivot+turn*(p.xy-pivot);normal.xy=turn*normal.xy;
 }else if(joint>=5){
   float len=motion.w*(.87+.09*sin(clockTime*48.))+over*.68;
   trail=joint==6?1.:0.;
   q.z+=trail*(.842-len);
   q.xy=pivot+(p.xy-pivot)*(.14+.86*motion.w);
 }
 local=p;P=origin+axes*q;N=axes*normal;
 vec3 v=(P-eye)*cam;
 gl_Position=vec4(v.xy/extent+offset*v.z,1.00053*v.z-.4001,v.z);
}`,`
in vec3 N,P,local;in float trail;flat in int mat;
uniform vec3 eye,paint,trim,plasma,lightA,lightB;
uniform sampler2D decals;uniform float modelRow;uniform mat3 axes;uniform bool iridescent,signature;
uniform vec4 motion;uniform float clockTime,over,ghostAlpha;
uniform vec2 deposits;uniform bool studio;out vec4 frag;
`+atmosphere+`
void main(){
 vec3 v=normalize(eye-P),n=normalize(N);
 if(dot(n,v)<0.)n=-n;
 float facing=max(0.,dot(n,v)),fresnel=pow(1.-facing,4.);
 if(ghostAlpha>0.){
   if(mat==10)discard;
   float scan=.5+.5*sin(P.y*38.-clockTime*5.);
   frag=vec4(vec3(.12,.88,1.)*(.7+.3*scan)+vec3(.55,1.,1.)*(fresnel+step(5.5,float(mat))*.5),ghostAlpha*(.62+.38*scan));return;
 }
 vec3 glow=mix(plasma,vec3(.66,.27,1.),over);
 float fire=motion.w;
 float pulse=.5+.5*sin(clockTime*3.8+local.z*3.);
 vec3 c;
 if(mat>=6){
   // 刹车灯、左右喷口和导光条分开控制，降低待机亮度以保留涡轮细节。
   float bias=clamp(1.-sign(local.x)*motion.z*.33,.6,1.35);
   c=glow*(.69+pulse*.12+.24*fire)*bias;
   if(mat==7)c=vec3(1.,.018,.085)*(.72+.21*step(.57,fract(abs(local.x)*5.-clockTime*.83)))+motion.y*vec3(.5,.19,.21);
   if(mat==8)c=vec3(.72,.92,1.)*(.88+.6*front.y);
   if(mat==9)c=mix(glow,vec3(1.),.34+.38*fire)*(.82+pulse*.16+.24*fire);
   if(mat==10){
     if(fire<.03)discard;
     c=mix(glow,vec3(.9,.97,1.),(1.-trail)*.84)*(.56+.78*fire)*(1.-.64*trail);
   }
 }else{
   vec3 albedo=mat==1?paint:mat==2?trim:mat==3?vec3(.031,.083,.16):mat==4?vec3(.06,.076,.11):vec3(.37,.43,.54);
   vec3 localN=abs(n*axes);
   if(mat==1){
     if(iridescent)albedo=mix(paint,vec3(.08,.89,.92),pow(1.-facing,1.6));
     float ax=abs(local.x),z=local.z,y=local.y;
     if(signature){
       float band=abs(fract(z*.79+ax*.46+.1)-.5);
       albedo=mix(albedo,band<.056?vec3(.99,.76,.25):vec3(.1,.055,.24),1.-smoothstep(.12,.14,band));
     }
     // 标识按局部坐标投射到曲面，两侧保持可读，切换细节层次也不会滑动。
     vec2 mark=vec2(.5+sign(local.x)*(z-.93)*1.04,.5-(y-.345)*5.2);
     if(ax>.74&&localN.x>.44&&all(greaterThanEqual(mark,vec2(0.)))&&all(lessThanEqual(mark,vec2(1.)))){
       float ink=texture(decals,vec2(mark.x,(mark.y+modelRow)/8.)).r;
       vec3 contrast=dot(paint,vec3(.299,.587,.114))>.56?vec3(.024,.043,.092):vec3(.95,.97,1.);
       albedo=mix(paint,contrast,ink);
     }
     if(ax>.65&&localN.x>.4){
       float sill=y-.14-.065*abs(z-.1);
       if(sill<.0)albedo=vec3(.046,.064,.105);
       else if(sill<.028)albedo=trim;
     }
     if(ax>.77&&localN.y>.5&&z>.52&&z<1.28){
       float vent=mod(z-ax*.27,.124);
       if(vent<.051&&ax>1.14&&ax<1.335)albedo=vec3(.045,.066,.097);
     }
   }
   vec3 r=reflect(-v,n);
   float diffuse=.26+.43*max(0.,dot(n,normalize(vec3(-.4,.93,-.32))));
   float gloss=mat==3?1.:mat==4?.19:mat==5?.69:.87;
   vec3 env=studio?mix(vec3(.09,.135,.22),vec3(.69,.79,.95),smoothstep(.05,1.,r.y)):haze(r);
   float stripe=.54*r.x+.82*r.z;
   float bar=1.-smoothstep(.035,.088,abs(abs(stripe)-.57));
   float roof=smoothstep(.66,.78,r.y)*(1.-smoothstep(.90,.94,r.y));
   float edge=pow(1.-abs(r.y),7.);
   vec3 neon=mix(lightA,lightB,smoothstep(-.55,.55,r.x));
   vec3 reflected=env*(.19+.24*gloss)+vec3(.82,.91,1.)*(bar*.44+roof*.48)*gloss;
   reflected+=neon*(edge*.48+.21*abs(r.x))*(.8+.2*sin(P.z*1.6+P.x));
   // 车漆与舱盖掠过护栏时产生连续的窄高光，反射方向与车身姿态一致。
   float rail=1.-smoothstep(.018,.095,abs(r.y-.18+.08*r.x));
   reflected+=neon*rail*gloss*(.32+.26*bar);
   c=albedo*(diffuse+.038)+reflected*(.05+.32*fresnel+.21*gloss*gloss);
   c+=neon*pow(1.-facing,2.)*.18;
   if(mat==3)c=albedo*(.3+.51*n.y)+reflected*(.45+.48*fresnel)+vec3(.13,.02,.19)*abs(r.x);
   if(mat==4){
     vec2 q=(local.xz+vec2(.4,.7)*local.y)*120.;
     float weave=sin(q.x+q.y)*cos(q.x-q.y);
     c+=.034*weave*(1.-smoothstep(.7,3.,length(fwidth(q))));
   }
   if((deposits.x+deposits.y)>.01&&n.y>0.){
     vec2 q=local.xz+local.y*.37;
     float fleck=field(q*.5);
     c+=deposits.x*n.y*(.13*reflected+.39*smoothstep(.81,.96,fleck));
     c=mix(c,vec3(.8,.92,1.),deposits.y*n.y*smoothstep(.45,.94,field(q*.044))*(.21+fresnel));
   }
   c+=glow*.14*over*(.35+fresnel);
   if(mat==1||mat==2)c*=.68+.32*smoothstep(.1,.72,local.y);
 }
 if(!studio){
   c+=front.z*vec3(.16,.18,.24);
   float mist=smoothstep(mix(24.,10.,front.y),mix(395.,79.,front.y),length(P-eye));
   c=mix(c,haze(-v),mist*(.92+.08*front.y));
 }
 frag=vec4(c,1.);
}`);
// 车库展台以真实地面交点绘制灯带、分度和接触阴影，复用赛道的半分辨率倒影。
const studioFloor=program(screenVS,`
in vec2 uv;uniform mat3 cam;uniform vec3 eye,accent;
uniform vec2 extent,offset;uniform sampler2D reflection;out vec4 frag;
void main(){
 vec3 ray=normalize(cam*vec3((uv*2.-1.-offset)*extent,1.));
 vec3 base=vec3(.026,.055,.108);
 float horizon=exp(-abs(ray.y)*7.);
 vec3 c=base+vec3(.099,.165,.235)*horizon;
 float angle=atan(ray.x,ray.z);
 float strip=pow(max(0.,cos(angle*14.)),16.);
 c+=vec3(.09,.21,.3)*strip*horizon*.57;
 if(ray.y<-.002){
   vec2 p=eye.xz-ray.xz*eye.y/ray.y;
   float d=length(p);
   float a=max(.004,fwidth(d));
   float ring=1.-smoothstep(.012,.012+a,abs(d-3.32));
   float rim=1.-smoothstep(.026,.026+a,abs(d-3.48));
   float ticks=step(.74,fract(atan(p.x,p.y)*28.648))*step(3.12,d)*step(d,3.24);
   vec2 grid=abs(fract(p*.5)-.5)/max(vec2(.0003),fwidth(p*.5));
   c+=vec3(.029,.062,.09)*exp(-min(grid.x,grid.y)*2.)*smoothstep(3.6,4.,d)*(1.-smoothstep(12.,38.,d));
   c+=vec3(.05,.08,.105)*(1.-smoothstep(3.35,3.6,d));
   c+=vec3(.35,.55,.7)*ticks*.58+vec3(.22,.4,.52)*ring;
   c+=accent*(.6*rim*step(.22,fract(atan(p.x,p.y)*1.27324))+.105*exp(-abs(d-3.44)*6.));
   c+=accent*.36*exp(-2.2*length(p+vec2(0.,1.92)));
   c*=1.-.81*exp(-dot(p*vec2(.55,.33),p*vec2(.55,.33)));
   vec3 refl=texture(reflection,uv).rgb;
   c+=refl*.28*(1.-smoothstep(1.6,3.42,d));
 }
 frag=vec4(c,1.);
}`);
// 粒子以世界坐标循环铺在镜头四周。一次实例绘制，深度测试让车、路和建筑自然遮挡。
const particles=program(`
uniform mat3 cam;uniform vec3 eye,velocity;uniform vec2 extent;
uniform float time,wind,travel,amount;uniform highp int type;
out vec2 corner;out vec4 color;
vec3 seed(float id){
 vec3 p=fract(vec3(id)*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yzx+33.33);
 return fract((p.xxy+p.yzz)*p.zyx);
}
void main(){
 float id=float(gl_InstanceID)+.5;
 vec3 r=seed(id),s=seed(id+5241.5);
 corner=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
 vec3 box=vec3(54.,23.,54.);
 vec3 flow=vec3(wind*6.,-2.,wind*1.3);
 float radius=.043;
 vec3 tint=vec3(.87,.96,1.);
 if(type==0){flow.y=-21.;radius=.022;tint=vec3(.68,.84,1.);}
 if(type==2){flow=vec3(16.,-.8,5.);radius=.036;tint=vec3(1.,.72,.37);}
 if(type==3){flow.y=.75;radius=.061;tint=mix(vec3(.28,1.,1.),vec3(1.,.47,1.),s.y);}
 if(type==4){
   flow.y=s.y<.45?-1.9:3.9;
   tint=s.y<.45?vec3(.42,.36,.4):vec3(1.,.32+s.z*.34,.08);
 }
 flow*=.75+.54*s.x;
 vec3 shift=flow*time;
 if(type!=2)shift.xz=vec2(6.,1.3)*travel*(.75+.54*s.x);
 if(type!=0)shift.xz+=vec2(sin(time+id),cos(time*1.7+id))*.74;
 vec3 delta=mod(r*box+shift-eye,box)-box*.5;
 vec3 p=delta*cam;
 if(p.z<.55||p.z>27.||any(greaterThan(abs(p.xy),extent*p.z+1.5))){
   gl_Position=vec4(2.,2.,2.,1.);return;
 }
 vec3 motion=(flow-velocity)*cam;
 vec2 tail=(motion.xy-p.xy/p.z*motion.z)*(type==0?.012:type==2?.007:.001);
 vec2 axis=normalize(tail+vec2(.00001,.00001));
 float width=(radius*(.5+s.z)+.0008*p.z);
 p.xy+=axis*corner.y*(width+min(length(tail),.65))+vec2(-axis.y,axis.x)*corner.x*width;
 float fade=smoothstep(.7,3.,p.z)*(1.-smoothstep(17.,27.,length(delta)));
 fade*=1.-smoothstep(9.,11.5,abs(delta.y));
 color=vec4(tint,fade*amount*(.51+.49*s.y));
 if(type==3||type==4)color.a*=.8+.2*sin(id+time*4.);
 gl_Position=vec4(p.xy/extent,1.00053*p.z-.4001,p.z);
}`,`
in vec2 corner;in vec4 color;uniform highp int type;out vec4 frag;
void main(){
 float edge=1.-smoothstep(.09,1.,dot(corner,corner));
 if(type==3)edge+=.37*exp(-abs(corner.x*corner.y)*41.);
 frag=vec4(color.rgb,color.a*edge);
}`);
function drawWeather(){
 const w=weather,amount=max(w.rain,w.snow,w.dust,w.stars,w.ash)*(1-shelterAt(hero.d));
 if(amount<.01)return;
 const u=particles.u,type=w.rain?0:w.snow?1:w.dust?2:w.stars?3:4;
 const quality=scale3D*(reduced.matches?.35:1);
 const count=Math.round((touch?3600:5600)*quality*(.4+.6*amount));
 gl.useProgram(particles.p);gl.bindVertexArray(null);
 gl.uniformMatrix3fv(u.cam,false,cols(cam.r,cam.u,cam.f));
 gl.uniform2f(u.extent,cam.ex,cam.ey);gl.uniform3fv(u.eye,eye);
 gl.uniform3fv(u.velocity,mul(frame3D.f,hero.v));
 gl.uniform1i(u.type,type);gl.uniform1f(u.time,w.time);gl.uniform1f(u.travel,w.travel);
 gl.uniform1f(u.wind,w.wind);gl.uniform1f(u.amount,sqrt(amount)*(type===0?.78:1));
 gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,type===3?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);
 gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,count);
 gl.disable(gl.BLEND);gl.depthMask(true);
}
// POST
const blur=program(screenVS,`
in vec2 uv;uniform sampler2D src;uniform vec2 stepSize;uniform bool first;out vec4 frag;
void main(){
 vec3 a=vec3(0.);
 for(int i=-4;i<=4;i++){
   vec3 b=texture(src,uv+stepSize*float(i)).rgb;
   if(first)b*=smoothstep(.56,1.,max(b.r,max(b.g,b.b)));
   a+=b*float(5-abs(i))*.04;
 }
 frag=vec4(a,1.);
}`);
const tone=program(screenVS,`
in vec2 uv;uniform sampler2D src,glow;uniform float power;out vec4 frag;
uniform vec3 rush;
uniform float heat,time,tunnelGain;
void main(){
 vec2 p=uv-.5;
 vec2 coord=uv;
 // 超频脉冲只扭曲画面边缘，赛道中心和独立绘制的仪表保持清晰。
 if(rush.y>.001){
   float radius=length(p);
   float wave=sin(radius*52.-time*20.)*smoothstep(.24,.64,radius);
   coord+=p*wave*rush.y*.009;
 }
 if(heat>.001)coord.x+=.0024*heat*sin(uv.y*132.+time*6.+sin(uv.x*28.+time))*exp(-abs(uv.y-.56)*13.);
 vec3 color=texture(src,coord).rgb;
 if(power>.025){
   vec2 ray=p-vec2(rush.x,.07);
   vec2 q=ray*power*smoothstep(.18,.66,length(ray))*.38;
   color.r=texture(src,coord+q*.016).r;color.b=texture(src,coord-q*.016).b;
   for(int i=1;i<=4;i++)color+=texture(src,coord-q*float(i)*.024).rgb*.065;
   color/=1.26;
 }
 vec3 b=texture(glow,uv).rgb;
 color+=b*.39;
 color+=vec3(.14,.055,.22)*rush.z*smoothstep(.32,.67,length(p));
 color*=(1.06-.56*dot(p,p))*tunnelGain;
 color=pow(max(color,vec3(0.)),vec3(1.015,1.025,1.01));
 frag=vec4(color,1.);
}`);
function texture(){
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
 for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
 return tex;
}
function target(depth){
 return {tex:texture(),fb:gl.createFramebuffer(),depth:depth?gl.createRenderbuffer():null};
}
const mirror=target(true),lightA=target(),lightB=target(),colorPass=target(true),screen=colorPass.tex;
function targetSize(a,w,h){
 a.w=w;a.h=h;
 gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,a.fb);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,a.tex,0);
 if(a.depth){
   gl.bindRenderbuffer(gl.RENDERBUFFER,a.depth);
   gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
   gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,a.depth);
 }
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}
function output(a){
 gl.bindFramebuffer(gl.FRAMEBUFFER,a?.fb||null);
 gl.viewport(0,0,a?a.w:scene.width,a?a.h:scene.height);
}
function sampler(location,tex,unit=0){
 gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(location,unit);
}
function post(){
 gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(null);
 gl.useProgram(blur.p);
 for(let i=0;i<2;i++){
   output(i?lightB:lightA);
   sampler(blur.u.src,i?lightA.tex:screen);gl.uniform1i(blur.u.first,i===0);
   gl.uniform2f(blur.u.stepSize,i?0:1/lightA.w,i?1/lightA.h:0);
   gl.drawArrays(gl.TRIANGLES,0,3);
 }
 output(null);gl.useProgram(tone.p);
 sampler(tone.u.src,screen);sampler(tone.u.glow,lightB.tex,1);
 const studio=phase==='garage'||!!prizeView;
 gl.uniform1f(tone.u.tunnelGain,studio||phase==='home'?1:bayTunnelExposure(hero.d));
 gl.uniform1f(tone.u.time,seconds);gl.uniform1f(tone.u.heat,reduced.matches||studio?0:weather.heat);
 const motion=reduced.matches||studio||phase==='home'||phase==='finish'?0:1;
 const shift=motion*drift.angle*.058;
 gl.uniform3f(tone.u.rush,shift,motion*drive.fx,motion*drive.kick);
 gl.uniform1f(tone.u.power,motion*(burst*.92+drive.fx*.36));gl.drawArrays(gl.TRIANGLES,0,3);
}
function createAtlas(){
 const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024;
 const c=canvas.getContext('2d'),ads=[
 ['NIGHTSHIFT','#d7ff28','#0b1623'],['极 速 快 线','#0c1739','#56faff'],
 ['VOLT // 09','#ea175c','#ffffff'],['NEON 海','#09214b','#fb4ca0'],
 ['>>>','#102543','#62fff2'],['FORMULA  ∞','#181650','#afa0ff'],
 ['空 中 回 廊','#0e1c30','#fece44'],['OVERDRIVE','#072d40','#80fffc']
 ];
 for(const [i,[text,paper,fg]] of ads.entries()){
   c.save();c.translate(i%2*1024,floor(i/2)*256);
   c.fillStyle=paper;c.fillRect(0,0,1024,256);c.strokeStyle=fg;c.lineWidth=6;c.strokeRect(9,9,1006,238);
   c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';
   c.font='italic 1000 '+(i===4?238:136)+'px Arial, "PingFang SC", sans-serif';
   c.translate(512,136);c.transform(1,0,-.06,1,0,0);
   c.fillText(text,0,0,874);
   for(let j=0;j<8;j++)c.fillRect(-474+j*14,-106,9,12);
   for(let j=0;j<8;j++)c.fillRect(365+j*14,86,9,12);
   c.restore();
 }
 const tex=texture();
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D);
 return tex;
}
const atlas=createAtlas();
const decalNumbers=[...fleet.map(s=>s.code.slice(1)),'77','99'];
const decals=(()=>{
 const canvas=document.createElement('canvas');
 canvas.width=512;canvas.height=96*decalNumbers.length;
 const c=canvas.getContext('2d');
 c.fillStyle='black';c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='white';
 decalNumbers.forEach((number,i)=>{
   const y=i*96;
   c.font='italic 1000 94px Arial';c.fillText(number,8,y+82);
   c.font='italic 900 49px Arial';c.fillText('NIGHTSHIFT',138,y+59);
   c.fillRect(137,y+69,315,7);
   for(let j=0;j<3;j++)c.fillRect(462+j*14,y+69,8,7);
 });
 const tex=texture();
 gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
 gl.generateMipmap(gl.TEXTURE_2D);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 return tex;
})();
// 共享一张可平铺的单通道噪声纹理，替代逐像素生成多层随机数。
const weatherMap=texture();
{
 const r=random(2036),pixels=Uint8Array.from({length:128*128},()=>floor(r()*256));
 gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,128,128,0,gl.RED,gl.UNSIGNED_BYTE,pixels);
 for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.REPEAT);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D);
}
// WORLD GEOMETRY
const palette=new Map(),I=[...AX,...UP,...AZ];
function rgb(hex){
 if(!palette.has(hex)){
   const n=parseInt(hex.slice(1),16);
   palette.set(hex,[(n>>16)/255,((n>>8)&255)/255,(n&255)/255]);
 }
 return palette.get(hex);
}
// 直接写入交错顶点缓冲，切关时避免构造数百万个普通数组元素再复制。
let data=new Float32Array(65536),cursor=0;
function vertex(p,n,col,e,uv,kind){
 data[cursor++]=p[0];data[cursor++]=p[1];data[cursor++]=p[2];
 data[cursor++]=n[0];data[cursor++]=n[1];data[cursor++]=n[2];
 data[cursor++]=col[0];data[cursor++]=col[1];data[cursor++]=col[2];data[cursor++]=e;
 data[cursor++]=uv[0];data[cursor++]=uv[1];data[cursor++]=kind;
}
function tri(a,b,c,t,e=0,kind=0,u=[0,0],v=[0,0],w=[0,0]){
 const col=rgb(t),N=unit(cross(sub(b,a),sub(c,a)));
 if(cursor+39>data.length){
   const larger=new Float32Array(data.length*2);larger.set(data);data=larger;
 }
 vertex(a,N,col,e,u,kind);vertex(b,N,col,e,v,kind);vertex(c,N,col,e,w,kind);
}
function quad(a,b,c,d,color,lit=0,kind=0,uv=[0,0,1,1]){
 const [x,y,X,Y]=uv,A=[x,y],B=[X,y],C=[X,Y],D=[x,Y];
 tri(a,b,c,color,lit,kind,A,B,C);tri(a,c,d,color,lit,kind,A,C,D);
}
function upload(batched=false){
 const vao=gl.createVertexArray(),buf=gl.createBuffer();gl.bindVertexArray(vao);
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,cursor),gl.STATIC_DRAW);
 let offset=0;[3,3,4,2,1].forEach((n,i)=>{
   gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,52,offset*4);offset+=n;
 });
 gl.bindVertexArray(null);
 const count=cursor/13,parts=[];
 // 护栏和地貌的三角形按空间顺序生成，分段预计算包围盒，供主视角和倒影各自剔除。
 if(batched)for(let first=0;first<count;first+=1080){
   const end=min(count,first+1080),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
   for(let i=first*13;i<end*13;i+=13){
     // 风机、飞车和喷发碎片由顶点着色器移动，包围盒需要覆盖整个运动范围。
     const type=data[i+12],margin=type===9?62:type===10?53:type===11?39:0;
     for(let j=0;j<3;j++){
       lo[j]=min(lo[j],data[i+j]-margin);hi[j]=max(hi[j],data[i+j]+margin);
     }
   }
   parts.push({first,lo,hi});
 }
 cursor=0;return {vao,buf,count,parts};
}
// BLOCKS
function box(center,side,up,front,col,e=0,kind=0){
 const p=(x,y,z)=>mv(mv(mv(center,side,x),up,y),front,z);
 const a=p(-1,-1,-1),b=p(1,-1,-1),c=p(1,-1,1),d=p(-1,-1,1);
 const A=p(-1,1,-1),B=p(1,1,-1),C=p(1,1,1),D=p(-1,1,1);
 const h=Math.hypot(...up)*2,w=Math.hypot(...side)*2,z=Math.hypot(...front)*2;
 const s=[0,0,w,h],t=[.1,0,.1+z,h];
 quad(a,b,B,A,col,e,kind,s);quad(b,c,C,B,col,e,kind,t);
 quad(c,d,D,C,col,e,kind,s);quad(d,a,A,D,col,e,kind,t);
 quad(A,B,C,D,kind?'#152338':col,e);if(!kind)quad(d,c,b,a,col,e);
}
const block=(a,x,y,z,w,h,d,col,e=0)=>box(point(a,x,y,z),mul(a.r,w/2),mul(a.u,h/2),mul(a.f,d/2),col,e);
function ad(a,x,y,z,w,h,i,rot=0){
 const center=point(a,x,y,z),r=add(mul(a.r,cos(rot)),mul(a.f,sin(rot)));
 const p=(u,v)=>mv(mv(center,r,u*w/2),a.u,v*h/2);
 const left=i%2*.5,top=floor(i/2)*.25;
 quad(p(-1,1),p(1,1),p(1,-1),p(-1,-1),'#ffffff',1,3,[left+.001,top+.001,left+.499,top+.249]);
}
// ROUTE
const steel='#21304b',black='#101a2d',gold='#ffbd38';
function strip(a,b,x,y,X,Y,color,e=0,kind=0,uv){
 quad(point(a,x,y),point(a,X,Y),point(b,X,Y),point(b,x,y),color,e,kind,uv);
}
function makeRoad(){
 for(let d=0;d<L+(course.open?120:0);d+=6){
   const a=course.open?visualTrackAt(d):track[d],b=course.open?visualTrackAt(d+6):ahead(d+6),start=cursor;
   strip(a,b,-WIDTH,0,WIDTH,0,black,0,1,[-WIDTH,d,WIDTH,d+6]);
   // 路面不使用顶点颜色。复用前两个通道存放里程权重，让路肩提前 24 米提示变化。
   for(let i=start;i<cursor;i+=13){
     const s=data[i+11];
     data[i+6]=pavementAt(s);data[i+7]=pavementAt(s,24);
   }
 }
 for(const [d,x] of pads){
   for(let i=0;i<3;i++)strip(ahead(d+i*5),ahead(d+(i+1)*5),x-2.4,.105,x+2.4,.105,blue,1,4,[0,i/3,1,(i+1)/3]);
 }
 return upload();
}
function gantry(a,start,n){
 const h=start?8.2:6.9,c=start?'#d6ff36':n%2?pink:blue;
 for(const v of [-1,1]){
   block(a,10.75*v,h*.5,0,1.25,h,1.5,steel);
   block(a,10.7*v,h*.5,-.765,.3,h,.04,c,1);
   block(a,10.1*v,h*.46,0,.09,h*.9,.48,c,.95);
   block(a,9.1*v,h-.39,0,3.2,1.2,1.35,black);
   for(let j=0;j<3;j++)block(a,v*(8.1+.72*j),h-.47,-.7,.32,.76,.16,c,1);
 }
 block(a,0,h,0,23,1.04,1.45,steel);
 block(a,0,h-.55,0,19,.11,.18,'#b7f6ff',1);
 block(a,0,h+.47,-.76,22,.16,.07,c,1);
 block(a,0,h+.12,-.04,13.3,3.33,.92,black);
 ad(a,0,h+.12,-.85,13.1,3.12,start?0:n%2?7:1);
}
function barriers(){
 for(let d=0;d<L+(course.open?120:0);d+=6){
   const a=course.open?visualTrackAt(d):track[d],b=course.open?visualTrackAt(d+6):ahead(d+6),k=ahead(d+10).k;
   for(const sign of [-1,1]){
     const h=10*sign,outer=k*sign<-.006;
     const ne=outer?gold:floor(d/162)%2?pink:blue;
     strip(a,b,h,-1.6,h,1.18,steel);
     strip(a,b,h,1.18,h+sign*.59,1.18,'#607399');
     strip(a,b,h-sign*.026,.89,h-sign*.026,1.085,ne,.98);
     strip(a,b,h-sign*.028,.115,h-sign*.028,.21,d%12===0?'#f2fbff':ne,.94);
     if(d%12===0){
       block(a,sign*10.28,.56,0,.84,1.6,.37,black);
       block(a,sign*9.84,.61,0,.085,.51,.39,ne,1);
     }
     if(outer){
       const atD=at(d+3);
       block(atD,sign*10.39,1.85,0,.25,1.6,6.02,black);
       for(let z=-2;z<=2;z+=2){
         const p=(y,dz)=>point(atD,sign*10.18,y+1.9,z+dz);
         for(const y of [1,-1])quad(p(0,.74),p(.58*y,-.19),p(.58*y,-.73),p(0,.18),gold,1);
       }
     }
     if(d%42===0&&!shelterAt(d)){
       block(a,sign*11,3.13,0,.25,6.5,.38,steel);
       block(a,sign*9.64,6.37,0,3.05,.22,.5,black);
       block(a,sign*9.56,6.22,0,2.8,.091,.45,'#b4f9ff',1);
       block(a,sign*10.82,4.16,0,.14,3.87,.16,'#60ddff',.83);
     }
     if(d%96===0&&abs(k)<.012&&!shelterAt(d)&&theme!==1){
       const i=mod(floor(d/96)+sign*2,8);
       block(a,sign*15.5,6,4,.5,12,.62,steel);
       ad(a,sign*15.5,7.6,4,10.1,3.1,i,-sign*.86);
     }
   }
   if(d%42===0)block(a,0,-22,0,5,41,4,steel);
 }
 gantry(at(course.open?0:46),true,0);
 if(course.open)gantry(at(L),false,1);
 for(let n=1;n<8&&!course.open;n++){
   const d=46+L*n/8;
   if(!shelterAt(d)&&theme!==1&&theme!==3)gantry(at(d),false,n);
 }
 if(course.open)forestLandmarks();else{landmarks();scenicDetails()}
 return upload(true);
}
// 里程和曲率沿用原采样。只抬高展示网格的坡顶，再从新切线重算道路局部坐标系。
function relief(){
 if(course.code||course.open)return; // 随机及开放赛道的高度已体现在几何中。
 const peaks=[[.455,.797],[.238,.718],[.20,.572],[.24,.85],[.158,.54],[.118,.367]];
 for(let i=0;i<L;i++){
   for(const crest of peaks[courseIndex]){
     const s=abs(i/L-crest)/.102;
     if(s<1)track[i].p[1]+=(1+cos(s*PI))*(courseIndex===1?9:7);
   }
 }
 for(let i=0;i<L;i++){
   const a=track[i];
   a.f=unit(sub(ahead(i+2).p,ahead(i-2).p));
   a.r=unit(cross(a.u,a.f));a.u=cross(a.f,a.r);
 }
}
function beam(p,q,width,color,lit=0){
 const f=sub(q,p),r=mul(unit(cross(abs(f[1])>Math.hypot(...f)*.96?AX:UP,f)),width/2);
 box(lerp(p,q,.5),r,cross(unit(f),r),mul(f,.5),color,lit);
}
function passage(first,last){
 const ice=theme===2||course.deck===2,rift=theme===5||course.deck===5,rock=ice||rift,orbit=theme===4;
 const colors=ice?['#489ace','#92e6ff','#47bad8']:rift?['#311322','#542133','#190f22']:['#0f203f','#213660','#191c3b'];
 const parts=Math.ceil((last-first)*L/6),rand=random(396+parts);
 const outline=[[-12,-1],[-12,5],[-9,9],[-4,11],[4,11],[9,9],[12,5],[12,-1]];
 let prev;
 for(let i=0;i<=parts;i++){
   const d=mix(first,last,i/parts)*L,a=at(d);
   const edge=outline.map(([x,y])=>point(a,x*(rock?1+rand()*.19:1),y+(rock?rand()*3:0)));
   if(prev)for(let j=0;j<edge.length-1;j++){
     quad(prev[j],prev[j+1],edge[j+1],edge[j],colors[(rock?floor(rand()*3):j)%3],0,7,[j,d-(last-first)*L/parts,j+1,d]);
   }
   if(i===0||i===parts||!rock&&i%(orbit?2:3)===0){
     const col=rock?(ice?'#82ffff':'#ff621c'):i%4?blue:pink;
     for(let j=0;j<edge.length-1;j++){
       beam(edge[j],edge[j+1],.47,black);
       beam(mv(edge[j],a.f,-.28),mv(edge[j+1],a.f,-.28),.17,col,1);
     }
   }
   if(ice&&i%2===0)for(const x of [-8,-3,5,9]){
     const tip=point(a,x,5.9+rand()*2.4);
     const ends=[point(a,x-1,13),point(a,x+1,13),point(a,x,13,1.5)];
     for(let j=0;j<3;j++)tri(ends[j],ends[(j+1)%3],tip,j===1?'#faffff':'#68e7ff',.47);
   }
   prev=edge;
 }
}
// 高架交通沿横跨赛道的独立车道移动，主画面和倒影由同一时间驱动。
function crossing(d){
 const a=at(d),f=unit([a.f[0],0,a.f[2]]),axis={p:a.p,f,u:UP,r:cross(UP,f)};
 block(axis,0,14,0,112,1.2,8,steel);
 for(const sign of [-1,1]){
   block(axis,0,14,sign*4,112,.31,.18,sign===1?blue:pink,1);
   block(axis,sign*23,0,0,2.8,28,5,black);
   for(let k=0;k<4;k++){
     const velocity=[axis.r[0]*105*sign,axis.r[2]*105*sign];
     const start=cursor;
     block(axis,0,15.9,sign*1.85,6,1.15,2.4,steel);
     block(axis,0,16.54,sign*1.85,4,.68,2.15,'#446296');
     block(axis,-sign*4,15.91,sign*1.85,5,.26,2.51,sign>0?pink:blue);
     for(let n=start;n<cursor;n+=13){
       data[n+9]=k/4+sign*.08;data[n+10]=velocity[0];data[n+11]=velocity[1];data[n+12]=10;
     }
   }
 }
}
function windmill(x,z,h){
 const p=[x,h,z];
 box([x,h*.5,z],[1,0,0],[0,h*.5,0],[0,0,1],'#ccced9');
 box(p,[2,0,0],[0,2,0],[0,0,3],'#fff2d9');
 const pivot=[x,h];
 for(let j=0;j<3;j++){
   const angle=x+j*TAU/3;
   const blade=(r,s)=>[x+r*cos(angle)-s*sin(angle),h+r*sin(angle)+s*cos(angle),z-3.1];
   const face=(a,b,c,col)=>tri(a,b,c,col,.45,9,pivot,pivot,pivot);
   const a=blade(0,-.5),b=blade(7,-1.75),c=blade(27,.18),d=blade(26,1.02);
   face(a,b,c,'#ffe3cd');face(a,c,d,'#fff2db');face(c,blade(31,.82),d,pink);
 }
}
function viaduct(start,end){
 const steps=32;
 for(const sign of [-1,1]){
   let prev;
   for(let i=0;i<=steps;i++){
     const a=at(mix(start,end,i/steps)*L),x=sign*12.6;
     const h=6+28*cos(i/16*PI)**2,top=point(a,x,h);
     if(i%16===0){
       block(a,x,17,0,2,36,2.5,'#e46c4c');
       block(a,x,35,0,2.1,.36,2.6,'#ffe8aa',1);
       if(sign===1)for(const y of [17,31])block(a,0,y,0,26,1.32,2,'#dc6041');
     }else beam(point(a,x,0),top,.19,'#ffd5b5',.56);
     if(prev)beam(prev,top,.44,'#ffbe78',.65);
     prev=top;
   }
 }
}
function liner(x,z,rotation){
 const a={p:[x,0,z],f:[sin(rotation),0,cos(rotation)],r:[cos(rotation),0,-sin(rotation)],u:UP};
 block(a,0,1.5,0,15,5,62,'#21385b');
 for(let j=0;j<4;j++){
   block(a,0,5+j*2.75,-j*2,15-j,2.8,59-j*8,'#ffebce',.63);
   block(a,0,5+j*2.75,-j*2,15.15-j,1.15,59.1-j*8,'#385c74');
   for(const side of [-1,1])block(a,side*(7.55-j*.5),6+j*2.75,-j*2,.16,.21,58-j*8,'#fff2ab',1);
 }
 for(let j=0;j<2;j++)block(a,0,17,-17+j*9,4,7,5,'#d4442c');
 for(const s of [-1,1])quad(point(a,s*7.5,0,31),point(a,s*7.5,4,31),point(a,0,4,43),point(a,0,0,39),steel);
}
// 固定熔芯的熔岩偏琥珀色，保留随机路线原色；刹车灯与预警色不改。
function fixedRiftVisual(){return course.id==='rift'&&!course.code&&!course.open}
function lavaTint(original,fixed){return fixedRiftVisual()?fixed:original}
function orbitRingOffsets(){return course.code?[0,24,48]:[0,32,56]}
function falls(p,side,height,width){
 for(let i=0;i<9;i++){
   const a=mv(p,side,width*(i/9-.5)),b=mv(a,side,width/9);
   const low=-height*(1+.16*sin(i*4));
   quad(a,b,mv(b,UP,low),mv(a,UP,low),theme===5?lavaTint('#ff500a','#d88727'):theme===2||course.open?'#5abdeb':'#d88248',0,8,[i/9,0,(i+1)/9,height/36]);
 }
}
function escarpment(d,sign,ice){
 const a=at(d),rand=random(floor(d));
 for(let j=0;j<7;j++){
   const b=at(d+j*10),x=sign*(17+rand()*4),height=9+rand()*22;
   const col=ice?'#4daed8':theme===3?'#ab422a':'#391827';
   const face=sign*(abs(x)-4);
   const lip=y=>point(b,face-sign*rand()*.9,y,-6.6);
   let p=lip(-30),q=point(b,face,-30,6.6);
   for(let n=1;n<=5;n++){
     const y=mix(-30,height,n/5);
     const r=lip(y),s=point(b,face+rand()*sign,y,6.6);
     quad(p,q,s,r,col,n%2?.12:.32);
     p=r;q=s;
   }
   block(b,x+sign*2,height*.5-14,0,8,height+28,13,col);
   block(b,x,height-1,0,8.5,1.6,13,ice?'#bdffff':theme===3?'#ff9055':lavaTint('#ff590c','#d88727'),.77);
   if(ice){
     const tip=point(b,x+sign*4,height+9);
     for(let k=0;k<5;k++){
       const base=n=>point(b,x+3*cos(TAU*n/5),height,3*sin(TAU*n/5));
       tri(base(k),base(k+1),tip,k%2?'#b4f8ff':'#47c7f9',.48);
     }
   }
 }
 // 瀑布朝来车方向斜切，避免被侧壁遮住或与侧壁共面。
 const ledge=point(a,sign*17.4,12,-6.9);
 const span=unit(mv(a.r,a.f,sign*-.45));
 beam(mv(ledge,span,-4),mv(ledge,span,4),1.4,ice?'#c2fbff':'#59232a',.36);
 falls(ledge,span,ledge[1]+6,7.8);
}
function arch(d){
 const a=at(d),rand=random(d);
 for(const sign of [-1,1]){
   let prev=point(a,sign*21,-22);
   for(let i=0;i<7;i++){
     const angle=PI*.5*i/6,p=point(a,sign*19*cos(angle),21*sin(angle),rand()*2);
     beam(prev,p,7+rand()*3,i%2?'#ad472a':'#d56034');
     beam(mv(prev,a.f,-4.1),mv(p,a.f,-4.1),1.6,'#f09150',.26);
     prev=p;
   }
 }
}
function station(d,side){
 const a=at(d),p=point(a,side*57,40),r=30;
 const rim=(i,r)=>mv(mv(p,a.r,r*cos(TAU*i/36)),a.u,r*sin(TAU*i/36));
 for(let i=0;i<36;i++){
   beam(rim(i,r),rim(i+1,r),4.6,i%3?steel:'#a8b9df');
   beam(rim(i,r-2.6),rim(i+1,r-2.6),.84,blue,1);
   if(i%6===0)beam(p,rim(i,r),1.6,'#7791bd');
 }
 block(a,side*57,40,0,12,12,38,steel);block(a,side*57,40,-19,10,10,1,pink,1);
}
function volcano(p){
 const rand=random(358);
 const cone=(i,h,r)=>[p[0]+r*cos(i*TAU/16),h,p[2]+r*sin(i*TAU/16)];
 for(let j=0;j<16;j++){
   const rim=i=>cone(i,83+3*sin(i*4),14);
   quad(cone(j,0,59),cone(j+1,0,59),rim(j+1),rim(j),'#411323');
   beam(rim(j),rim(j+1),2.1,lavaTint('#ff821b','#e6a149'),1);
   if(j%2===0)beam(rim(j),cone(j,0,61),1.8,lavaTint('#ff4404','#d88727'),1);
 }
 for(let j=0;j<105;j++){
   const a=cone(j,83,rand()*11),v=[(rand()-.5)*68,(rand()-.5)*68];
   tri(a,mv(a,UP,rand()*4+1),mv(a,AX,rand()*1.6+.5),j%3?lavaTint('#ff8035','#d88727'):lavaTint('#ffea83','#e6a149'),rand(),11,v,v,v);
 }
}
function routeLandmarks(){
 const rand=random(course.seed^0x5c234fc9);
 for(const tunnel of course.tunnels)passage(...tunnel);
 if(theme===1)for(const [a,b] of sections)viaduct(a/L,b/L);
 for(let i=0;i<9;i++){
   const d=(i+.34+rand()*.34)*L/9,a=at(d);
   if(shelterAt(d)||shelterAt(d+64))continue;
   const side=a.k>0?-1:1;
   // 大型地标只落在有足够空间的外弯，避免侵入折返路段。
   const free=(p,r)=>track.every(({p:q},j)=>j%10||(p[0]-q[0])**2+(p[2]-q[2])**2>r*r);
   if(theme===0||theme===4&&i%2){
     if(abs(a.k)<.012)crossing(d);
   }else if(theme===1||theme===5&&i%3===0){
     const p=point(a,side*(theme===1?95:143));
     if(theme===1&&free(p,66))liner(p[0],p[2],Math.atan2(a.f[0],a.f[2]));
     if(theme===5&&free(p,92))volcano([p[0],0,p[2]]);
   }else if(theme===4){
     if(free(point(a,side*57,40),47))station(d,side);
   }else if(theme===3&&i%2)arch(d);
   else escarpment(d,side,theme===2);
 }
}
// 山路地标都布置在护栏之外；隧道内维持原始道路净空。
function forestLandmarks(){
 const station=at(L*.045);
 block(station,-44,6,0,18,12,17,'#405e6b');
 block(station,-44,13,0,20,2,19,'#789ca3');
 block(station,-44,21,0,2,16,2,'#c6edf0',.3);
 block(station,-44,29,0,9,1,9,'#a7d7d8',.4);
 viaduct(.455,.525);
 const fall=at(L*.49);
 // 面向来车的瀑布和深色崖壁分层，留在护栏之外。
 block(fall,25,6,4,18,52,4,'#244651');
 falls(point(fall,25,26,0),fall.r,46,14);
 passage(.62,.72);
 // 大坝与湖岸建筑位于道路两侧，不横切比赛路线。
 const dam=at(L*.83);
 for(const side of [-1,1]){
   block(dam,side*44,-9,0,62,22,12,'#718994');
   block(dam,side*44,3,0,62,2,12,'#b7c9ca');
   // 塔柱与横梁轮廓标记大坝，横梁在行车净空上方。
   block(dam,side*15.5,8.5,0,6,16,5,'#d8c395');
   block(dam,side*15.5,15, -2.6,4,.8,.2,'#67dfe4',.8);
 }
 block(dam,0,17,0,37,1.5,4,'#d8c395');
 for(let i=0;i<5;i++){
   const a=at(L*(.89+i*.018)),side=i%2?1:-1,x=side*(27+i*2);
   block(a,x,4,0,12,8,12,i%2?'#d8c5a7':'#a9c8bd');
   const base=[point(a,x-6.6,8,-6.6),point(a,x+6.6,8,-6.6),point(a,x+6.6,8,6.6),point(a,x-6.6,8,6.6)],peak=point(a,x,14,0);
   for(let j=0;j<4;j++)tri(base[j],base[(j+1)%4],peak,'#c46642');
   for(const offset of [-3,3])block(a,x+offset,4.5,-6.1,2,2,.2,'#ffe5a1',.55);
 }
}
function forestLandscape(){
 const rand=random(42681);
 // 松林近景沿 15%–42% 布置，固定种子使切图重建一致。
 for(let d=L*.15;d<L*.42;d+=35){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*(22+rand()*22),h=12+rand()*12;
     block(a,x,h*.25,0,.8,h*.5,.8,'#3c5143');
     const base=[point(a,x-4,h*.4,-3),point(a,x+4,h*.4,-3),point(a,x+4,h*.4,3),point(a,x-4,h*.4,3)];
     const top=point(a,x,h,0);
     for(let i=0;i<4;i++)tri(base[i],base[(i+1)%4],top,i%2?'#245a4c':'#34765e');
   }
 }
 const a=at(L*.91);
 quad(point(a,13,-2,-210),point(a,200,-2,-210),point(a,200,-2,210),point(a,13,-2,210),'#38758b',.1,6);
 return upload(true);
}
// 固定海湾最后弯道外侧的灯塔只生成静态场景网格，不触碰赛道及随机路线。
function bayLighthouse(){
 const a=at(L*.89),x=32;
 block(a,x,2,0,11,4,11,'#633849');
 block(a,x,8,0,8,8,8,'#f5dfc0');
 block(a,x,14,0,7,4,7,'#c95343');
 block(a,x,20,0,6.5,8,6.5,'#f5dfc0');
 block(a,x,25,0,6.8,2,6.8,'#c95343');
 block(a,x,29,0,5,6,5,'#fff3ad',.8);
 block(a,x,33,0,7,2,7,'#c95343');
}
// 固定海湾专用隧道，不生成可碰撞实体，不更改赛道中心线。
function bayPassage(first,last){
 const steps=Math.ceil((last-first)*L/6),shape=[[-12,-1],[-12,5],[-9,9],[-4,11],[4,11],[9,9],[12,5],[12,-1]];
 let previous;
 for(let i=0;i<=steps;i++){
   const d=mix(first,last,i/steps)*L,a=at(d),edge=shape.map(([x,y])=>point(a,x,y));
   if(previous)for(let j=0;j<edge.length-1;j++)quad(previous[j],previous[j+1],edge[j+1],edge[j],'#ffffff',0,13,[j,d-(last-first)*L/steps,j+1,d]);
   if(i===0||i===steps)for(let j=0;j<edge.length-1;j++)beam(edge[j],edge[j+1],.45,'#b7eee7',.8);
   previous=edge;
 }
}
// 冰湖实际路段前设置低亮度雪花标记，位置随路面分段定义，不改变抓地。
function iceWarning(){
 const start=pavements[2].ranges[0][0];
 for(const d of [start-72,start-36]){
   const a=at(d);
   for(const side of [-1,1]){
     const x=side*11.45,z=-.15;
     block(a,x,3,0,1.3,2,.16,'#163b53');
     for(const angle of [0,PI/3,2*PI/3]){
       const dx=.42*cos(angle),dy=.42*sin(angle);
       beam(point(a,x-dx,3-dy,z),point(a,x+dx,3+dy,z),.12,'#50bed2',.55);
     }
   }
 }
}
// 固定峡谷路肩外的静态岩壁由远及近再展开，留出原有完整车道。
function mesaContours(){
 const first=570,last=810,steps=12;
 for(const side of [-1,1]){
   let prev;
   for(let i=0;i<=steps;i++){
     const d=mix(first,last,i/steps),a=at(d),width=35-12*sin(PI*i/steps),height=12+9*sin(PI*i/steps);
     const p=point(a,side*width,-6),q=point(a,side*width,height);
     if(prev)quad(prev[0],p,q,prev[1],'#a5573d',.12);
     prev=[p,q];
   }
 }
}
// 固定夜港前两弯各提前 45 米设置方向标，位于护栏外且不改变赛道数据。
function portBendMarkers(){
 for(const bend of bends.slice(0,2)){
   const a=at(bend.start-45),dir=bend.dir;
   for(const side of [-1,1]){
     const x=side*11.4,z=-.15;
     block(a,x,3,0,1.3,1.6,.16,'#123546');
     const start=point(a,x-dir*.28,2.65,z),mid=point(a,x+dir*.28,3,z),end=point(a,x-dir*.28,3.35,z);
     beam(start,mid,.12,'#40bfca',.6);beam(mid,end,.12,'#40bfca',.6);
   }
 }
}
function landmarks(){
 if(course.code)return routeLandmarks();
 for(const section of shelters[course.id]||[]){if(course.id==='bay')bayPassage(...section);else passage(...section)}
 switch(course.id){
   case 'port':
     portBendMarkers();
     for(const s of [.054,.315,.43,.739,.914])crossing(s*L);
     for(const s of [.135,.55]){
       const a=at(s*L);
       for(const side of [-1,1])box(point(a,side*25,31),mul(a.r,13),mul(a.u,42),mul(a.f,10),'#426fbf',0,2);
       box(point(a,0,41),mul(a.r,12),mul(a.u,29),mul(a.f,10),'#885fea',0,2);
       ad(a,0,16,-10.1,23,5,7);
     }
     break;
   case 'bay':
     viaduct(.038,.185);viaduct(.218,.404);
     liner(-69,149,.4);liner(-411,101,1.2);liner(-159,-159,-.8);
     bayLighthouse();
     break;
   case 'ice':
     for(const s of [.052,.18,.462,.637,.867])escarpment(s*L,s<.4?1:-1,true);
     iceWarning();
     break;
   case 'mesa':
     for(const s of [.047,.20,.22,.43,.676,.81,.93])arch(s*L);
     mesaContours();
     for(const s of [.104,.345,.5,.76])escarpment(s*L,s<.42?-1:1,false);
     break;
   case 'orbit':
     station(.075*L,1);station(.282*L,-1);station(.482*L,-1);station(.898*L,1);
     for(const s of [.052,.39,.825])crossing(s*L);
     break;
   case 'rift':
     volcano([34,0,324]);volcano([775,0,-68]);volcano([148,0,-460]);
     for(const s of [.05,.205,.318,.564,.706,.9])escarpment(s*L,s<.36?1:-1,false);
     break;
 }
}
// 地标使用独立的种子流，随护栏上传和分段剔除，不改变赛道生成或驾驶采样。
function scenicDetails(){
 const rand=random((course.seed??theme)^0x647ca3);
 if(theme===0){
   // 斜拉索沿道路逐段收束，跨过弯道时也不横切车道。
   for(const d of [course.code?120:164,L*.8]){
     if(shelterAt(d))continue;
     const a=at(d);
     for(const sign of [-1,1]){
       const x=sign*14,accent=sign<0?blue:pink;
       const head=point(a,x,33);
       beam(point(a,x,-18),head,1.8,steel);
       beam(point(a,x-sign,1),point(a,x-sign,33),.34,accent,1);
       beam(head,point(a,0,21),1.4,'#4e6393');
       beam(point(a,x,32,-.8),point(a,0,20,-.8),.26,accent,1);
       for(const dir of [-1,1])for(let i=1;i<=7;i++){
         const foot=point(at(d+dir*i*6),x,0),top=point(a,x,13+i*2.6);
         quad(foot,top,mv(top,a.r,.16),mv(foot,a.r,.16),i%2?accent:'#d1eaff',.9);
       }
     }
   }
   return;
 }
 if(theme===4){
   // 断开的双层光环留出天空，暗色分段给高速驶过的玩家提供距离参照。
   for(const start of [90,L*.42,L*.79]){
     for(let i=0;i<3;i++){
       const d=start+orbitRingOffsets()[i];
       if(shelterAt(d))continue;
       const a=at(d),rim=(n,r,z)=>point(a,r*cos(n*PI/18),r*sin(n*PI/18),z);
       for(let j=0;j<18;j++){
         const end=j+.94,col=(j+i)%3?blue:pink;
         quad(rim(j,14,0),rim(end,14,0),rim(end,15.8,0),rim(j,15.8,0),'#452671');
         quad(rim(j,14,0),rim(end,14,0),rim(end,14,1.2),rim(j,14,1.2),'#a789ff',.48);
         quad(rim(j,14.2,-.05),rim(end,14.2,-.05),rim(end,14.6,-.05),rim(j,14.6,-.05),col,1);
         if(j%3===1)quad(rim(j,16.3,0),rim(end,16.3,0),rim(end,16.6,0),rim(j,16.6,0),col,1);
       }
     }
   }
   return;
 }
 // 以赛道局部坐标布置近景，避开隧道和折返道路。远处仍保留原有地貌。
 for(let i=0;i<14;i++){
   const d=92+i*L/14;
   if(shelterAt(d)||shelterAt(d+12))continue;
   const a=at(d),side=a.k>0?-1:1;
   const x=side*(theme===1?21:17),p=point(a,x);
   if(track.some(({p:q},j)=>j%10===0&&(p[0]-q[0])**2+(p[2]-q[2])**2<15*15))continue;
   const h=9+rand()*9;
   if(theme===1){
     // 海崖顶部的弯曲树干和折叶，全由几何面构成。
     const base=point(a,x,2),elbow=point(a,x-side*.45,6),crown=point(a,x-side*2,h);
     const cliff=(y,r)=>Array.from({length:7},(_,j)=>{
       const angle=j*TAU/7;
       return point(a,x+r*cos(angle),y,1.35*r*sin(angle));
     });
     const shore=cliff(-42,9),ledge=cliff(.72,5.6),cap=cliff(2,5);
     for(let j=0;j<7;j++){
       const k=(j+1)%7;
       quad(shore[j],shore[k],ledge[k],ledge[j],j%2?'#67304b':'#813c54');
       quad(ledge[j],ledge[k],cap[k],cap[j],'#ef8952',.28);
       tri(cap[j],cap[k],base,'#eeab6c');
     }
     beam(base,elbow,.66,'#492339');beam(elbow,crown,.46,'#3c2139');
     for(let j=0;j<10;j++){
       const angle=j*TAU/10,dir=mv(mul(a.r,cos(angle)),a.f,sin(angle));
       const crossDir=cross(a.u,dir),mid=mv(mv(crown,dir,2.4),a.u,j%2?1.9:.88);
       const tip=mv(mv(crown,dir,5+rand()*1.4),a.u,j%2?.3:-2.4);
       for(const sign of [-1,1]){
         const edge=mv(mv(mid,crossDir,sign*.88),a.u,-.44);
         quad(crown,edge,tip,mid,sign>0?'#247469':'#183747',.28);
       }
     }
   }else{
     // 多边形截面沿高度变化，分别形成冰晶、风蚀石柱和发光玄武岩。
     const ice=theme===2,lava=theme===5;
     const rock=ice?'#4085bd':lava?'#321832':'#9c3929';
     const light=ice?'#81ffec':lava?lavaTint('#ff5e12','#d88727'):'#ffb066';
     const ring=(y,r)=>Array.from({length:6},(_,j)=>point(a,x+side*y*.084+r*cos(j*PI/3),y,r*sin(j*PI/3)));
     let base=ring(-24,3.2);
     function band(y,r,c,lit=0){
       const next=ring(y,r);
       for(let j=0;j<6;j++){
         const k=(j+1)%6;
         quad(base[j],base[k],next[k],next[j],c,lit);
       }
       base=next;
     }
     band(h*.58,3.8,rock);band(h*.62,3.9,light,lava?1:.56);
     if(ice){
       const tip=point(a,x+side*5,h*1.75);
       for(let j=0;j<6;j++)tri(base[j],base[(j+1)%6],tip,j%2?'#a4ecff':light,.46);
     }else{
       band(h-.6,lava?3.6:2.3,rock);band(h,4.6,light,.66);
       band(h+1.7,4.4,lava?'#502136':'#cc6736');
       for(let j=1;j<5;j++)tri(base[0],base[j],base[j+1],rock);
       if(lava)falls(point(a,x+side*h*.084,h,-4.7),a.r,h+16,4.1);
     }
   }
 }
}
// CITY
function blocks(){
 const rand=random(course.seed??29261),lines=track.filter((_,i)=>i%10===0);
 const neon=['#ff3482','#39f6ff','#714fff','#ff7139','#60c4ff','#c158fc'];
 const light=['#328bbf','#4475c6','#a366a9','#48cfed','#8aa7ec','#e79577'];
 const xs=lines.map(a=>a.p[0]/29),zs=lines.map(a=>a.p[2]/29);
 const [x0,x1,z0,z1]=course.code?[floor(min(...xs))-10,floor(max(...xs))+10,floor(min(...zs))-10,floor(max(...zs))+10]:[-10,29,-22,19];
 quad([x0*29,0,z0*29],[x1*29,0,z0*29],[x1*29,0,z1*29],[x0*29,0,z1*29],black,0,6);
 for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
   const x=i*29+rand()*4,z=j*29+rand()*4;
   let dist=Infinity;
   for(const {p} of lines)dist=min(dist,(p[0]-x)**2+(p[2]-z)**2);
   if(dist>285*285||dist<(course.code?36*36:31*31))continue;
   const high=35+rand()**2*141+(dist>10000?27:0);
   const W=12+rand()*14,D=12+rand()*14;
   const B=(u,v,y,w,h,d,c,e=0,k=0)=>box([x+u,y,z+v],[w/2,0,0],[0,h/2,0],[0,0,d/2],c,e,k);
   const accent=neon[floor(rand()*neon.length)];
   B(0,0,(high-32)/2,W,high+32,D,light[floor(rand()*light.length)],0,2);
   B(0,0,high,W+.5,1.1,D+.5,steel);
   if(rand()>.45){
     B(0,0,high+3,W*.61,6,D*.63,steel);
     B(0,0,high+8,.35,14,.35,black);B(0,0,high+15,.5,.74,.5,pink,1);
   }
   if(rand()>.27)B(0,0,high-2.5,W+.4,.45,D+.42,accent,1);
// SKYLINE
   if(dist<120*120){
     B(-W*.49,-D*.5,high*.53,.49,high*.82,.51,accent,.95);
     B(W*.5,D*.49,high*.46,.38,high*.96,.48,accent,.94);
     if(rand()>.55){
       for(let l=0;l<3;l++)B(0,0,high-6-l*1.5,W+.6,.39,D+.6,accent,.94);
     }
     if(dist<80*80){
       const index=floor(rand()*8);
       const a={r:AX,f:AZ,u:UP,p:[x,high*.59,z]};
       for(let j=0;j<4;j++)ad(a,j%2?(j===1?1:-1)*(W/2+.38):0,0,j%2?0:(j===2?1:-1)*(D/2+.4),j%2?D*.9:W*.9,5.7,index,j*PI/2);
     }
   }
 }
 return upload(true);
}
// 事件网格随地图创建一次；仅在行驶到对应里程时平移绘制。
function buildScenicEvent(event){
 const a={p:event.center,r:event.right,u:event.up,f:event.forward};
 if(event.kind==='train'){
   const s=.85;
   for(const z of [-13*s,0,13*s]){
     block(a,0,1.8*s,z,4.8*s,3.6*s,12*s,'#516f83');
     block(a,0,3.8*s,z,4*s,.6*s,10.8*s,'#c9d7d9');
     for(const side of [-1,1])for(const dz of [-4,-1,2,5])block(a,side*2.42*s,2.2*s,z+dz*s,.05*s,1.1*s,2*s,'#72c7d0',.25);
   }
 }else{
   // 低多边形鲸体与尾鳍组成两只鲸，颜色柔和且无闪烁。
   for(const [x,y,z,size] of [[-3,0,0,1],[4,1,-9,.68]]){
     const pos=(u,v,w)=>point(a,x+u*size,y+v*size,z+w*size);
     for(let i=0;i<6;i++)for(let j=0;j<10;j++){
       const v0=-PI/2+i*PI/6,v1=-PI/2+(i+1)*PI/6,w0=j*TAU/10,w1=(j+1)*TAU/10;
       const q=(v,w)=>pos(2.1*cos(v)*cos(w),1.7*sin(v),5*cos(v)*sin(w));
       quad(q(v0,w0),q(v0,w1),q(v1,w1),q(v1,w0),i<3?'#829da8':'#4f8399');
     }
     tri(pos(0,0,-4),pos(-3,.3,-7),pos(0,.4,-6),'#628a9e');
     tri(pos(0,0,-4),pos(0,.4,-6),pos(3,.3,-7),'#628a9e');
     tri(pos(0,1.3,0),pos(0,3,-1),pos(0,1.2,-2),'#628a9e');
   }
 }
 return upload();
}
// 不同赛道使用各自的地貌。沿赛道抽样检查净空，避免把山体和塔架放进弯道。
function landscape(){
 if(course.open)return forestLandscape();
 if(theme===0)return blocks();
 const rand=random(course.seed??(7081+theme)),lines=track.filter((_,i)=>i%10===0);
 const xs=lines.map(a=>a.p[0]),zs=lines.map(a=>a.p[2]);
 const x0=min(...xs)-300,x1=max(...xs)+300,z0=min(...zs)-300,z1=max(...zs)+300;
 const bay=theme===1,ice=theme===2,rift=theme===5;
 if(bay||rift)quad([x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1],black,0,6);
 if(ice)quad([x0,0,z0],[x1,0,z0],[x1,0,z1],[x0,0,z1],black,0,12);
 const step=bay?90:ice?55:43;
 for(let i=x0;i<x1;i+=step)for(let j=z0;j<z1;j+=step){
   const x=i+rand()*step*.52,z=j+rand()*step*.52;
   let dist=Infinity;
   for(const {p} of lines)dist=min(dist,(p[0]-x)**2+(p[2]-z)**2);
   dist=sqrt(dist);
   if(dist>290||dist<37)continue;
   const radius=min(dist-21,step*(.35+.38*rand()));
   const B=(y,w,h,d,c,e=0)=>box([x,y,z],[w/2,0,0],[0,h/2,0],[0,0,d/2],c,e);
   if((bay||theme===3)&&dist<185&&(bay||rand()<.16)){
     if(dist<56||rand()<.43)continue;
     windmill(x,z,46+rand()*41);
   }else if(theme===4){
     if(rand()<.35)continue;
     const y=12+rand()*85,h=29+rand()*107,w=9+rand()*14,c=rand()<.5?blue:pink;
     B(y,w,h,w,'#2c194d');B(y+h*.51,w+.6,1,w+.6,c,1);
     B(y-h*.48,w+.6,2,w+.6,c,1);B(y+h*.5+7,1,14,1,c,.87);
     for(const v of [-1,1])box([x+v*w*.5,y,z+v*w*.5],[.32,0,0],[0,h*.48,0],[0,0,.32],c,.92);
   }else{
     // 共用不规则多边形截面，分别收成冰峰、层状台地和玄武岩柱。
     const h=bay?27+rand()*48:ice?38+rand()*115:10+rand()**2*(rift?100:82)*clamp((dist-25)/85,.25,1);
     const shape=Array.from({length:7},(_,n)=>{
       const r=radius*(.75+.25*rand());
       return [r*cos(TAU*n/7),r*sin(TAU*n/7)];
     });
     const ring=(s,y)=>shape.map(([u,v])=>[x+u*s,y,z+v*s]);
     let base=ring(1,-38);
     const layer=(s,y,c,e=0)=>{
       const next=ring(s,y);
       for(let n=0;n<7;n++)quad(base[n],base[(n+1)%7],next[(n+1)%7],next[n],c,e);
       base=next;
     };
     if(ice||bay){
       layer(.34,h*.65,ice?'#508cb5':'#643354');
       const tip=[x+radius*.17,h,z];
       for(let n=0;n<7;n++)tri(base[n],base[(n+1)%7],tip,ice?'#baffff':'#894763',.17);
     }else{
       layer(.91,h*.55,rift?'#281729':'#a04228');
       layer(.89,h*.58,rift?lavaTint('#ff480a','#d88727'):'#fe9354',rift?.98:.25);
       layer(.76,h*.89,rift?'#361928':'#cd5c31');
       layer(.8,h,rift?'#4a202b':'#ff9856');
       for(let n=1;n<6;n++)tri(base[0],base[n],base[n+1],rift?'#201525':'#ffa465');
     }
   }
 }
 return upload(true);
}
function drawRoute(path,origin,points,open=!!course.open){
 path.setAttribute('d','M'+points.map(([x,y])=>(x*100).toFixed(1)+','+(y*100).toFixed(1)).join('L')+(open?'':'Z'));
 origin.setAttribute('cx',points[0][0]*100);origin.setAttribute('cy',points[0][1]*100);
}
// 切关时只重建当前地图，车辆、着色器及帧缓冲复用。
function loadCourse(index,generated){
 if(course?.code&&!cup&&!generated?.open&&!stars.includes(course.code)&&!recent.includes(course.code)&&course.id!==generated?.id){
   selections.delete(course.id);
 }
 for(const mesh of [road,rails,buildings,scenicEvent?.mesh]){
   if(mesh){gl.deleteVertexArray(mesh.vao);gl.deleteBuffer(mesh.buf)}
 }
 setTrack(index,generated);relief();
 road=makeRoad();rails=barriers();buildings=landscape();
 scenicEvent=scenicEventSpec();if(scenicEvent)scenicEvent.mesh=buildScenicEvent(scenicEvent);
 data=new Float32Array(65536);
 scene.setAttribute('aria-label',course.name+'赛道');
 $('picker').style.setProperty('--accent',blue);
 showRouteLabel();
 $('courseName').textContent=course.name;
 $('steps').replaceChildren(...courses.map((_,i)=>{
   const step=document.createElement('i');step.classList.toggle('current',!course.code&&i===courseIndex);return step;
 }));
 $('steps').hidden=!!course.code;
 drawRoute($('route'),$('origin'),path2D);
 readRecord(trialRuleFor(dailyRun));
}
// 只在第一次需要某一级细节时上传网格。换色与切换车辆不创建新缓冲区。
const bodies=fleet.map(()=>[]),showEye=[-2.12,2.58,-7.65];
const bodyFor=(model,lod)=>bodies[model][lod]??=makeRacer(model,lod);
const finishes=[['原厂',null],['冰川白','#eaf1fa'],['曜石黑','#191d2b'],['绯红','#ee1b36'],['钴蓝','#176bfa'],['幻彩紫','#9846ed'],['流金','#ffb439']];
const flames=[['原厂',null],['冰蓝','#36caff'],['熔橙','#ff6318'],['霓紫','#ce60ff'],['薄荷','#40ffbd'],['桃红','#ff2787']];
finishes.push(['星芒金线','#15c3ae']);
flames.push(['日冕金','#ffe855']);
let custom=fleet.map(()=>[0,0]),numbers=fleet.map((_,i)=>i);
const finishOf=(i,pair)=>finishes[pair[0]][1]||colors[i][0];
const flameOf=(i,pair)=>flames[pair[1]][1]||colors[i][2];
function setRacerPass(pos,basis,studio=false){
 const u=racer.u;
 gl.useProgram(racer.p);setAtmosphere(u);
 sampler(u.decals,decals,3);
 gl.uniform3fv(u.eye,pos);gl.uniformMatrix3fv(u.cam,false,basis);
 gl.uniform2f(u.extent,cam.ex,cam.ey);gl.uniform2f(u.offset,cam.ox||0,cam.oy||0);
 gl.uniform1i(u.studio,studio);gl.uniform1f(u.clockTime,reduced.matches?0:seconds);
 gl.uniform3fv(u.lightA,rgb(studio?'#5dcaff':blue));gl.uniform3fv(u.lightB,rgb(studio?'#b599ff':pink));
 gl.uniform2f(u.deposits,studio?0:weather.wet,studio?0:weather.snow);
 gl.uniform1f(u.ghostAlpha,0);
}
function drawRacer(model,lod,a,pair,speed,brake,slide,thrust,over,number=model){
 const u=racer.u,mesh=bodyFor(model,lod);
 gl.uniform1f(u.modelRow,number);
 gl.uniform1i(u.signature,pair[0]===7);
 gl.uniform1i(u.iridescent,pair[0]===5);
 gl.uniform3fv(u.paint,rgb(finishOf(model,pair)));gl.uniform3fv(u.trim,rgb(colors[model][1]));
 gl.uniform3fv(u.plasma,rgb(flameOf(model,pair)));
 gl.uniform4f(u.motion,speed,brake,slide,thrust);gl.uniform1f(u.over,over);
 gl.uniform3fv(u.origin,a.p);gl.uniformMatrix3fv(u.axes,false,cols(a.r,a.u,a.f));
 gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}
function renderGarage(g=garageView){
 const b=g.box,model=g.model,brake=g.mode===1?1:0;
 const wave=reduced.matches?1:sin(seconds*1.62);
 const slide=g.mode===2?wave:0,over=g.mode===4?1:0;
 const thrust=g.mode>=3?1:g.mode===2?.55:0;
 const focal=min(b.width/(6.75+thrust*.82),b.height/(4.43+thrust*.47))*7.6*g.zoom;
 const ox=(2*b.left+b.width)/W-1,oy=1-(2*b.top+b.height)/H;
 const target=[0,.80,0],reach=7.6*cos(g.pitch);
 eye=[-sin(g.yaw)*reach,target[1]+7.6*sin(g.pitch),-cos(g.yaw)*reach];
 const f=unit(sub(target,eye)),r=unit(cross(UP,f)),u=cross(f,r);
 cam={f,r,u,ex:W/(2*focal),ey:H/(2*focal),ox,oy};
 const bob=reduced.matches?0:.045*sin(seconds*2.4);
 const a={p:[0,.35+bob,0],f:AZ,r:unit([1,-slide*.15,0])};
 a.u=cross(a.f,a.r);
 const basis=cols(r,u,f),flip=([x,y,z])=>[x,-y,z];
 const draw=lod=>drawRacer(model,lod,a,g.pair,g.mode?1:0,brake,slide,thrust,over,g.number);
 output(mirror);gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,1);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 setRacerPass(flip(eye),cols(flip(r),flip(u),flip(f)),true);draw(1);
 output(colorPass);gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);
 gl.useProgram(studioFloor.p);gl.bindVertexArray(null);
 const loc=studioFloor.u;
 gl.uniform3fv(loc.eye,eye);gl.uniformMatrix3fv(loc.cam,false,basis);
 gl.uniform2f(loc.extent,cam.ex,cam.ey);gl.uniform2f(loc.offset,ox,oy);
 gl.uniform3fv(loc.accent,rgb(flameOf(model,g.pair)));sampler(loc.reflection,mirror.tex);
 gl.drawArrays(gl.TRIANGLES,0,3);
 gl.enable(gl.DEPTH_TEST);setRacerPass(eye,basis,true);draw(2);post();
}
let W,H,DPR,seconds=0,scale3D=1,eye,cam,frame3D,anchors=[],touch=false,activeAudio=false;
// 只有赛道画布收窄。W、H 始终表示完整操作区，仪表和触控沿用全屏坐标。
let driving=false,sceneWidth=0,sceneLeft=0,edgeShade=null;
const cols=(a,b,c)=>[...a,...b,...c];
// 冲线镜头只向前推演绘制位置。计时、排名、车辆物理和存档均停在过线瞬间。
const visualDistance=c=>finishProgress<0?c.d:c.d+c.v*.135*(1-(1-finishProgress)**2);
const noseView=()=>view===1&&phase!=='home'&&finishProgress<0;
function carMatrix(c){
 const a=visualTrackAt(visualDistance(c));
 const sway=c.steer;
 const yaw=c.yaw??yawOf(c);
 const f=unit(mv(a.f,a.r,yaw));
 const r=unit(mv(unit(cross(a.u,f)),a.u,-sway*.155));
 const u=unit(cross(f,r));
 const floating=reduced.matches?0:.046*sin(seconds*3.4+c.id*2);
 const p=point(a,c.x,.31+floating-.062*clamp((c.v||0)/105));
 return {p,r,u,f};
}
function camera(){
 const d=visualDistance(hero),t=visualTrackAt(d),angle=clamp((H/W-.8)*2.4);
 let forward,right,skyUp=t.u,focal;
 if(phase==='home'){
   const sway=reduced.matches?0:sin(seconds*.28);
   const offset=mix(-4.2,-1.55,angle);
   eye=point(t,offset+sway*.3,mix(2.43,2.3,angle),mix(-6.16,-max(7.18,H/W*2.55+2.15),angle));
   const target=point(t,mix(-2.17,.23,angle),mix(1.48,2.15,angle),0);
   forward=unit(sub(target,eye));focal=mix(1.09,.715,angle);
   if(previewSpace?.portrait){
     // 将实测轮廓放进天气栏和操作提示之间，给车身悬浮、尾翼和投影留余量。
     const {top,bottom}=previewSpace,{yaw,width,low,high}=bodyFor(selected,2).portrait;
     const gap=max(1,bottom-top);
     const px=min(W*.79/width,gap*.78/(high-low),H*.91);
     const tilt=(low+high)*.5+Math.atan((top+gap*.54-H*.5)/px);
     eye=point(t,...showEye);
     forward=unit(mv(mv(mul(t.f,cos(yaw)),t.r,sin(yaw)),t.u,Math.tan(tilt)));
     focal=px/H;
   }else if(previewSpace){
     // 将赛车对准选图卡右边的空位。只改变视线与焦距，保留模型比例。
     const {center,width}=previewSpace,pivot=point(t,0,.8);
     // 窗口偏窄时沿观察方向后退，避免最近的尾翼被侧栏裁切。
     eye=mv(pivot,sub(eye,pivot),max(1,1.13*H/width));
     const v=sub(pivot,eye);
     const axis=unit(cross(skyUp,forward));
     const yaw=Math.atan2(dot(v,axis),dot(v,forward))-Math.atan((center-.14*width-W*.5)/(focal*H));
     forward=unit(mv(forward,axis,Math.tan(yaw)));
   }
 }else if(finishProgress>=0){
   const pan=1-(1-finishProgress)**3,side=hero.x>0?-1:1;
   eye=point(t,hero.x+side*pan*mix(4.7,3.6,angle),3.3-pan*1.72,-8.35+pan*3.9-angle*1.4);
   forward=unit(sub(point(t,hero.x,1.23,0),eye));focal=mix(1.02,min(.62,1.4*W/H),angle);
 }else{
   const nose=noseView();
   // 跟车镜头向弯外移动，保持看向出弯点。车头视角不做横向摆动。
   const motion=reduced.matches?0:1,slide=nose?0:drift.angle*motion;
   const speed=drive.rush*motion,shake=motion*(drive.kick*.038+drive.fx*.012+hit*.14);
   const wide=immersive?clamp((W/H-2.1)/.7):0;
   const z=nose?1.68:-8.35-motion*burst*(.72-.36*wide)-angle*1.65-abs(slide)*.88+.26*wide;
   const side=hero.x*(nose?1:.9)-slide*mix(1.33,.79,angle)-drive.flyby*.16*motion;
   const height=(nose?1.37:3.36+wide*.36)+.24*angle-speed*(nose?.1:.35);
   eye=point(t,side+shake*sin(elapsed*104),height+shake*sin(elapsed*78),z);
   const look=visualTrackAt(d+(nose?18:15-angle*3));
   const target=point(look,hero.x*.73+slide*.84,nose?.53-wide*.18:touch&&H<535?-.55-wide*.78:.52,0);
   forward=unit(sub(target,eye));skyUp=unit(mv(lerp(UP,t.u,.7),t.r,slide*.043));
   focal=mix(.96,.73,angle)-(speed*.077+motion*(.067*burst+.046*drive.fx+.028*drive.kick))*(1-wide*.38);
 }
 right=unit(cross(skyUp,forward));
 const vertical=cross(forward,right);
 cam={r:right,u:vertical,f:forward,ex:sceneWidth/(2*H*focal),ey:1/(2*focal)};
 frame3D=t;anchors=cars.map(carMatrix);
}
function project(p){
 const rel=sub(p,eye),z=dot(cam.f,rel);
 return [sceneLeft+sceneWidth*.5*(1+dot(cam.r,rel)/z/cam.ex),H*.5*(1-dot(cam.u,rel)/z/cam.ey),z];
}
function drawMesh(mesh,p=ORIGIN,axes=I){
 gl.uniform3fv(city.u.origin,p);gl.uniformMatrix3fv(city.u.axes,false,axes);
 gl.bindVertexArray(mesh.vao);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}
function drawScenery(pos,basis,reflect=false){
 const planes=[];
 for(const [axis,extent] of [[0,cam.ex],[3,cam.ey]])for(const sign of [-1,1]){
   const n=[0,1,2].map(j=>extent*basis[j+6]+sign*basis[j+axis]);
   planes.push([...n,-dot(pos,n)]);
 }
 function visible({lo,hi}){
   for(const [x,y,z,d] of planes){
     if(x*(x>0?hi:lo)[0]+y*(y>0?hi:lo)[1]+z*(z>0?hi:lo)[2]+d<0)return false;
   }
   return true;
 }
 gl.uniform3fv(city.u.origin,ORIGIN);gl.uniformMatrix3fv(city.u.axes,false,I);
 for(const mesh of [rails,buildings]){
   gl.bindVertexArray(mesh.vao);
   // 合并相邻可见区间，减少移动端绘制调用。
   let first=-1;
   for(const part of mesh.parts){
     if(visible(part)){
       if(first<0)first=part.first;
     }else if(first>=0){
       gl.drawArrays(gl.TRIANGLES,first,part.first-first);first=-1;
     }
   }
   if(first>=0)gl.drawArrays(gl.TRIANGLES,first,mesh.count-first);
 }
 if(!reflect&&scenicEvent&&(phase==='race'||phase==='count'||phase==='paused'||phase==='finish')){
   const pose=scenicEventPose(scenicEvent,hero.d,L,reduced.matches,weather.fog);
   if(pose.visible){
     // 先写最近表面的深度，避免半透明模型内外层反复叠亮。
     gl.uniform1f(city.u.eventTint,1);gl.colorMask(false,false,false,false);gl.depthMask(true);drawMesh(scenicEvent.mesh,pose.offset);
     gl.colorMask(true,true,true,true);gl.depthFunc(gl.EQUAL);gl.depthMask(false);
     gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
     gl.uniform1f(city.u.eventOpacity,pose.opacity);drawMesh(scenicEvent.mesh,pose.offset);
     gl.uniform1f(city.u.eventOpacity,1);gl.uniform1f(city.u.eventTint,0);gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);
   }
 }
}
const spots=new Float32Array(18);
const mistTints=[[.39,.48,.67],[.67,.59,.61],[.57,.72,.83],[.86,.47,.21],[.45,.29,.76],[.64,.27,.18]];
function setAtmosphere(u){
 gl.uniform3fv(u.horizon,course.horizon);gl.uniform3fv(u.zenith,course.zenith);
 gl.uniform1i(u.zone,theme);
 gl.uniform3fv(u.mistTint,mistTints[theme]);
 gl.uniform3f(u.front,weather.cloud,weather.fog,reduced.matches?0:weather.flash);
 sampler(u.weatherMap,weatherMap,2);
}
function scenePass(reflect){
 const n=frame3D.u;
 const invert=v=>mv(v,n,-2*dot(v,n));
 const pos=reflect?mv(eye,n,-2*dot(sub(eye,frame3D.p),n)):eye;
 const basis=reflect?cols(invert(cam.r),invert(cam.u),invert(cam.f)):cols(cam.r,cam.u,cam.f);
 output(reflect?mirror:colorPass);
 gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);
 gl.useProgram(sky.p);gl.bindVertexArray(null);
 setAtmosphere(sky.u);gl.uniform1f(sky.u.time,reduced.matches?0:seconds);
 gl.uniform1f(sky.u.strike,weather.bolt);
 gl.uniform1f(sky.u.cloudShift,weather.time*.0007+weather.travel*.002);
 gl.uniformMatrix3fv(sky.u.cam,false,basis);gl.uniform2f(sky.u.extent,cam.ex,cam.ey);
 gl.drawArrays(gl.TRIANGLES,0,3);
 gl.useProgram(city.p);const u=city.u;
 setAtmosphere(u);
 gl.uniform1f(u.eventOpacity,1);gl.uniform1f(u.eventTint,0);
 gl.uniform3f(u.surface,weather.wet,weather.rain,weather.snow);
 gl.uniform1i(u.deck,course.deck??theme);gl.uniform1i(u.fixedRift,Number(fixedRiftVisual()));gl.uniform1f(u.roadDetail,scale3D);
 gl.enable(gl.DEPTH_TEST);gl.uniformMatrix3fv(u.cam,false,basis);
 gl.uniform3fv(u.eye,pos);gl.uniform2f(u.extent,cam.ex,cam.ey);
 gl.uniform1f(u.t,reduced.matches?0:seconds);gl.uniform1f(u.worldTime,reduced.matches?0:seconds);gl.uniform1f(u.trackLen,L);gl.uniform1i(u.openRoute,Number(!!course.open));
 gl.uniform2f(u.size,scene.width,scene.height);
 gl.uniform3fv(u.spots,spots);gl.uniform1i(u.carCount,cars.length);
 sampler(u.mirror,reflect?atlas:mirror.tex);sampler(u.atlas,atlas,1);
 if(!reflect)drawMesh(road);
 drawScenery(pos,basis,reflect);
 setRacerPass(pos,basis);
 for(const car of cars){
   if(car.eliminated||!car.id&&noseView())continue;
   const a=anchors[car.id],distance=dot(sub(a.p,pos),cam.f);
   if(distance< -3||distance>395)continue;
   const model=modelOf(car),lod=reflect?0:!car.id?2:distance<36*scale3D?1:0;
   const od=car.id?0:drive.fx,brake=car.id?clamp(abs(car.steer)*1.5-.72):drive.brake;
   const thrust=car.boost||car.power>0?1:max(od,clamp(car.v*.0027));
   drawRacer(model,lod,a,car.id?[0,0]:custom[model],car.v/112,brake,car.id?car.steer*.24+car.slide*.7:drift.angle,thrust,od,car.id?model:numbers[model]);
 }
 if(!reflect&&ghost)drawGhost();
}
function drawGhost(){
 const gap=ghost.d-hero.d;
 if(gap< -3||gap>125)return;
 // 两车重叠时淡出。先写入最近表面的深度，避免半透明车身的背面和内部零件叠亮。
 const alpha=.78*clamp((Math.hypot(gap,ghost.x-hero.x)-1.65)/3)*clamp((125-gap)/45);
 if(alpha<=.01)return;
 const a=carMatrix(ghost);
 gl.uniform1f(racer.u.ghostAlpha,alpha);
 gl.colorMask(false,false,false,false);
 drawRacer(selected,1,a,custom[selected],0,0,ghost.steer,0,0);
 gl.colorMask(true,true,true,true);gl.depthFunc(gl.EQUAL);
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 gl.drawArrays(gl.TRIANGLES,0,bodyFor(selected,1).count);
 gl.uniform1f(racer.u.ghostAlpha,0);gl.disable(gl.BLEND);gl.depthFunc(gl.LESS);
}
function render(){
 if(prizeView){
   const t=seconds-prizeView.start;
   prizeView.yaw=reduced.matches?.78:1.12-.55*cos(t*.62)+.32*(1-Math.exp(-t));
   renderGarage(prizeView);return;
 }
 if(phase==='garage'){renderGarage();return}
 ghost=sampleGhost();camera();
 for(const c of cars)spots.set(c.eliminated?[1e6,1e6,0]:[c.x,visualDistance(c),Number(c.boost||c.power>0||!c.id&&drive.left>0)],c.id*3);
 scenePass(true);scenePass(false);drawWeather();post();
}
let safeTop=0,safeLeft=0,safeRight=0,padTop=0,padGap=0;
let previewSpace=null,sideHud=false,throttleX=0;
let immersive=false,rotation=0,reverse=false,wideWindow,screenOwned=false,locking=false,tipTimer;
let screenRequested=false,requestId=0;
const root=document.documentElement,flipKey='nightshift-screen-flip-v1';
const fullscreenNode=()=>document.fullscreenElement||document.webkitFullscreenElement;
const displayOrientation=window.screen.orientation;
const mobileInput=()=>matchMedia('(any-pointer:coarse)').matches||navigator.maxTouchPoints>0;
function gamePoint(x,y){
 // 按钮由浏览器命中。只有手势和读取到的屏幕矩形需要逆变换。
 return rotation===1?{x:y,y:H-x}:rotation===-1?{x:W-y,y:x}:{x,y};
}
function gameBox(el){
 const rect=el.getBoundingClientRect();
 if(!rotation)return rect;
 const a=gamePoint(rect.left,rect.top),b=gamePoint(rect.right,rect.bottom);
 return {left:min(a.x,b.x),top:min(a.y,b.y),right:max(a.x,b.x),bottom:max(a.y,b.y),width:rect.height,height:rect.width};
}
function screenLayout(){
 const keyboard=$('routes').open&&document.activeElement===$('routeInput');
 const wide=keyboard&&wideWindow!==undefined?wideWindow:root.clientWidth>=root.clientHeight;
 const turn=immersive&&canRotate&&!wide?(reverse?-1:1):0;
 const changed=wideWindow!==undefined&&(wide!==wideWindow||rotation!==turn);
 wideWindow=wide;rotation=turn;
 app.classList.toggle('immersive',immersive);
 app.classList.toggle('twisted',!!rotation);
 app.classList.toggle('reverse',rotation<0);
 const names=['top','right','bottom','left'],style=getComputedStyle(root);
 for(let i=0;i<4;i++){
   const name='--'+names[i];
   if(rotation)app.style.setProperty(name,style.getPropertyValue('--'+names[(i+rotation+4)%4]));
   else app.style.removeProperty(name);
 }
 if(changed){
   release();garageView.points.clear();
   if(phase==='race'||phase==='count')pause();
 }
}
function layoutChanged(){
 screenLayout();resize();controls();fitKeyboard();
}
// 软键盘会缩小可视视口。只移动输入所在的弹窗，避免键盘触发二次转向。
let routeShift=0;
function fitKeyboard(){
 const v=window.visualViewport,book=$('routes');
 let shift=0;
 if(v&&book.open&&document.activeElement===$('routeInput')){
   const box=$('routeForm').getBoundingClientRect();
   const low=v.offsetTop+6-(box.top-routeShift),high=v.offsetTop+v.height-6-(box.bottom-routeShift);
   shift=low>high?low:clamp(0,low,high);
 }
 if(shift!==routeShift){
   book.style.translate=shift?'0 '+shift+'px':'';
   routeShift=shift;
 }
}
window.visualViewport?.addEventListener('resize',fitKeyboard);
window.visualViewport?.addEventListener('scroll',fitKeyboard);
$('routeInput').addEventListener('focus',fitKeyboard);
$('routeInput').addEventListener('blur',()=>{requestAnimationFrame(fitKeyboard);if(rotation)requestAnimationFrame(layoutChanged)});
function screenMessage(){
 const tip=$('screenTip');
 tip.textContent=rotation?'请横握手机 · 可点 ↻ 翻转':screenOwned?'已全屏':wideWindow?'已开启横屏布局':'请横握手机';
 tip.hidden=!immersive||phase!=='home';
 clearTimeout(tipTimer);tipTimer=setTimeout(()=>tip.hidden=true,1700);
}
function leaveScreen(){
 if(locking){
   locking=false;
   try{displayOrientation.unlock()}catch{}
 }
 if(!screenRequested||fullscreenNode()!==root)return;
 screenRequested=false;
 try{(document.exitFullscreen||document.webkitExitFullscreen)?.call(document)?.catch(()=>{})}catch{}
}
function syncFullscreen(){
 const active=fullscreenNode()===root;
 if(active&&!screenRequested)return;
 if(active&&!immersive){leaveScreen();return}
 if(active===screenOwned)return;
 screenOwned=active;
 if(!active){
   immersive=false;screenRequested=false;leaveScreen();pause();
 }else{
   // 申请可能比玩家的下一次点击更晚完成。仅在全屏真正生效后锁方向。
   if(displayOrientation?.lock){
     locking=true;
     try{displayOrientation.lock('landscape').then(()=>{
       if(!immersive||!screenOwned)displayOrientation.unlock();
     }).catch(()=>{locking=false})}catch{locking=false}
   }
   // 新进入的全屏元素可能覆盖已打开的原生弹窗。
   const modal=app.querySelector('dialog[open]');
   if(modal){modal.close();modal.showModal()}
 }
 layoutChanged();screenMessage();
}
function toggleImmersion(){
 immersive=!immersive;
 if(immersive){
   // 在点击调用栈里申请，拒绝或无回调都不阻塞下面的布局。
   const request=root.requestFullscreen||root.webkitRequestFullscreen;
   if(request&&!fullscreenNode()){
     const n=++requestId;
     screenRequested=true;
     try{
       request.call(root,{navigationUI:'hide'})?.then(syncFullscreen,()=>{
         if(n===requestId&&!screenOwned)screenRequested=false;
       });
     }catch{screenRequested=false}
   }
 }else{
   screenOwned=false;leaveScreen();
 }
 layoutChanged();screenMessage();
}
$('immerse').onclick=$('pauseImmerse').onclick=toggleImmersion;
$('pauseFlip').append($('flipScreen').firstElementChild.cloneNode(true));
$('flipScreen').onclick=$('pauseFlip').onclick=()=>{
 reverse=!reverse;saveBest(flipKey,reverse);layoutChanged();$('screenTip').hidden=true;
};
for(const name of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(name,syncFullscreen);
function fitDrivingFrame(){
 // 以 2.2:1 为渐变中线。轻微超宽只压暗边缘，极宽时跳过完全遮住的 3D 像素。
 const side=driving?max(0,(W-H*2.2)*.5):0;
 sceneLeft=Math.round(max(0,side-H*.2));
 sceneWidth=W-2*sceneLeft;
 scene.style.left=sceneLeft?sceneLeft+'px':'';
 scene.style.width=sceneLeft?sceneWidth+'px':'';
 edgeShade=null;
 if(!side)return;
 const end=2*side-sceneLeft,opacity=clamp(side/(H*.1));
 const gradient=ctx.createLinearGradient(0,0,W,0);
 const dark='rgba(3,6,12,'+opacity+')';
 gradient.addColorStop(sceneLeft/W,dark);
 gradient.addColorStop(end/W,'#03060c00');
 gradient.addColorStop(1-end/W,'#03060c00');
 gradient.addColorStop(1-sceneLeft/W,dark);
 edgeShade={gradient,end};
}
function resize(){
 W=max(1,app.clientWidth);H=max(1,app.clientHeight);
 if(prizeView)prizeView.box=gameBox($('prizeCar'));
 if(phase==='garage')garageView.box=gameBox($('turntable'));
 touch=mobileInput()||W<780;
 const style=getComputedStyle(app);
 const inset=name=>parseFloat(style.getPropertyValue('--'+name))||0;
 safeTop=inset('top');safeLeft=inset('left');safeRight=inset('right');
 const pixelRatio=min(2,devicePixelRatio||1);
 if(DPR!==pixelRatio||hud.width!==Math.round(W*DPR)||hud.height!==Math.round(H*DPR)){
   DPR=pixelRatio;hud.width=Math.round(W*DPR);hud.height=Math.round(H*DPR);
   ctx.setTransform(DPR,0,0,DPR,0,0);
 }
 fitDrivingFrame();
 const ratio=min(DPR,sqrt((touch?980000:1760000)/(sceneWidth*H)))*scale3D;
 const w=Math.ceil(sceneWidth*ratio),h=Math.ceil(H*ratio);
 if(colorPass.w===w&&colorPass.h===h)return;
 scene.width=w;scene.height=h;
 gl.activeTexture(gl.TEXTURE0);targetSize(colorPass,w,h);
 const mirrorScale=scale3D<.75?.34:.49;
 targetSize(mirror,Math.ceil(w*mirrorScale),Math.ceil(h*mirrorScale));
 targetSize(lightA,Math.ceil(w*.26),Math.ceil(h*.26));
 targetSize(lightB,lightA.w,lightA.h);
}
// DISPLAY
const acid='#d3ff37',cyan='#63faff',white='#f7fbff',dim='#c1d3e5';
const two=n=>String(n).padStart(2,'0');
function fmt(t){
 const ms=Math.round(max(0,t)*1000);
 return two(floor(ms/60000))+':'+two(floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0');
}
function text(v,x,y,size,color=white,align='left',weight=750,italic=false){
 ctx.fillStyle=color;ctx.font=(italic?'italic ':'')+weight+' '+size+'px Arial, "PingFang SC", sans-serif';
 ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(v,x,y);
}
function poly(p,col,width=0){
 ctx.beginPath();p.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
 if(width){ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke()}
 else{ctx.closePath();ctx.fillStyle=col;ctx.fill()}
}
function dot2(x,y,r,col){
 ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=col;ctx.fill();
}
function glow(x,y,r,col){
 const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
 ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
}
const streaks=Array.from({length:82},(_,i)=>{const r=random(4123*i);return [r()*TAU,r(),r()]});
// 雨滴只经过镜头两侧，避开前方赛道、弯道提示和转向区域。
function lensRain(){
 if(reduced.matches||weather.rain<.04||hero.v<12||shelterAt(hero.d)>.6)return;
 ctx.save();ctx.lineCap='round';
 for(let i=0;i<24*scale3D;i++){
   const [a,b,c]=streaks[i],d=mod(elapsed*(.45+b*.54)+c,1);
   const x=sceneLeft+(i%2?sceneWidth:0)+(i%2?-1:1)*sceneWidth*(.018+b*.14)*(1-d*d);
   const y=H*(.14+a*.087+d*(.23-hero.v*.003));
   const r=(.9+c*2.5)*min(1.3,H/520);
   ctx.globalAlpha=sin(d*PI)*weather.rain*clamp(hero.v/55);
   dot2(x,y,r,'#12254254');
   ctx.beginPath();ctx.arc(x,y,r,.3,2.4);ctx.lineWidth=1;ctx.strokeStyle='#c6edffc4';ctx.stroke();
   dot2(x-r*.3,y-r*.45,r*.25,'#ffffffcc');
 }
 ctx.restore();
}
function drawSpray(x,y,size,side,c,slide){
 const spray=weather.wet*clamp((c.v-12)/62);
 if(spray<.02||size<12||reduced.matches)return;
 const width=size*(.65+slide*.46);
 const px=x+side*size*.23,py=y+size*.33;
 ctx.globalAlpha=spray;
 glow(px,py,width,'#85d7ff52');
 for(let i=0;i<14*scale3D;i++){
   const [a,b,r]=streaks[i+c.id*8],t=mod(seconds*(2.8+b*1.8)+r,1);
   const dx=(side*(.17+b*.65)-c.dx*.05)*width;
   const dy=size*(.52*t*t-sin(t*PI)*(.09+a*.069));
   ctx.globalAlpha=(1-t)*spray;
   dot2(px+t*dx,py+dy,(.008+t*.024)*size,'#b6e7ffb5');
 }
 ctx.globalAlpha=1;
}
function exhaust(){
 ctx.save();ctx.globalCompositeOperation='lighter';
 const tier=driftTier(),spark=tierColors[tier];
 for(const c of cars){
   if(c.eliminated||!c.id&&noseView())continue;
   const od=!c.id&&drive.left>0;
   const a=anchors[c.id],fast=c.power>0||c.boost||od;
   if(dot(sub(eye,a.p),a.f)>0)continue;
   const model=modelOf(c),exhaustColor=c.id?colors[model][2]:flameOf(model,custom[model]);
   for(const [jx,jy,jz,width] of fleet[model].jets){
     const v=Math.sign(jx)||1,scale=width/.35;
     const [x,y,z]=project(point(a,jx,jy,jz-.052));
     if(z<1||z>90||x<-10||x>W+10)continue;
     const slide=c.id?abs(c.slide):abs(drift.angle);
     const size=H/(cam.ey*z*2)*scale,col=od?'#b265ff':!c.id&&slide>.18?spark:exhaustColor;
     drawSpray(x,y,size,v,c,slide);
     const l=(od?2.34:fast?1.47:.25+c.v*.0037+slide*.88)*(.96+.12*sin(seconds*54+v+c.id));
     const [u,b]=project(point(a,jx,jy,jz-.052-l));
     const q=size*.096;
     glow(x,y,size*(fast?.81:.53),col+(fast?'78':'2d'));
     const g=ctx.createLinearGradient(x,y,u,b);g.addColorStop(0,col+(fast?'75':'25'));g.addColorStop(1,col+'00');
     poly([[x-q*1.6,y-q*.61],[x+q*1.6,y-q*.61],[u+q*.52,b],[u-q*.52,b]],g);
     if(od||!c.id&&tier===3){
       if(od)poly([[x-q*.66,y],[x+q*.66,y],[u,b]],'#6dbbffc7');
       // 电弧随着两侧推进器的投影移动，降低动态效果时只保留尾焰。
       if(!reduced.matches){
         const arc=[];
         for(let j=0;j<=9;j++){
           const t=j/9,wave=sin(j*82+v*7+floor(seconds*20))*sin(PI*t);
           arc.push([mix(x,u,t)+q*wave,mix(y,b,t)+q*wave*.74]);
         }
         poly(arc,'#953effaa',4);poly(arc,'#e7c9ff',1.25);
       }
     }
     if(!c.id&&slide>.1){
       // 从两侧喷口沿弯道外侧甩出火花，方向跟随车身偏航。
       glow(x,y,size*.92*slide,spark+'75');
       for(let j=0;j<12;j++){
         const t=mod(seconds*2.6+j*.19,1);
         const px=x+size*t*(sin(j*44+v)*.59-drift.angle)*slide;
         const py=y+size*t*(.42+.69*streaks[j][1]);
         ctx.globalAlpha=(1-t)*slide;
         poly([[px,py],[mix(px,x,.16),mix(py,y,.16)]],j%2?spark:'#fff6eb',1.8);
       }
       ctx.globalAlpha=1;
     }
     if(z<26)poly([[x-q*3.6,y],[x,y-.011*size],[x+q*3.6,y],[x,y+.011*size]],col+'8f');
   }
 }
 if(phase!=='home'){
   const speed=reduced.matches?0:drive.rush+burst*.32+.58*drive.fx;
   if(drive.fx>.01){
     ctx.globalAlpha=drive.fx*.36;
     for(const side of [sceneLeft,W-sceneLeft])glow(side,H*.55,min(sceneWidth*.35,H*.6),'#752fffaa');
   }
   // 从弯道消失点向两侧拉出气流。加速瞬间延长，擦肩时只在对手一侧加强。
   if(speed>.1){
     const cx=W*.5+sceneWidth*drift.angle*.055,cy=H*.43;
     for(const [a,r,b] of streaks){
       const slant=cos(a);
       if(abs(slant)<.55)continue;
       const side=Math.sign(slant),k=mod(seconds*(1+b)*1.1+r,1);
       const pass=max(0,side*drive.flyby),kick=drive.kick+pass;
       const x=slant*sceneWidth,y=sin(a)*H*.53;
       const d=.29+k*.32,len=.02+.12*speed*k+.088*kick;
       ctx.globalAlpha=clamp((.2+k)*b*(speed*.47+.38*kick)*min(1,k*8));
       ctx.beginPath();ctx.moveTo(cx+x*d,cy+y*d);ctx.lineTo(cx+x*(d+len),cy+y*(d+len));
       ctx.strokeStyle=drive.left&&b<.66?'#cf97ff':pass>.18?'#ffdb88':b>.55?'#acfaff':'#fff';
       ctx.lineWidth=.6+b+kick*.54;ctx.stroke();
     }
   }
   ctx.globalAlpha=1;
   if(hit>.01){
     const x=hero.x>0?W-sceneLeft:sceneLeft,y=H*.7;
     glow(x,y,H*.75,'#ff431c'+Math.round(130*hit).toString(16).padStart(2,'0'));
     for(const [a,r,b] of streaks.slice(0,25)){
       const s=hero.x>0?-1:1,l=H*(1-hit)*b*.56;
       poly([[x+l*s,y+l*sin(a)],[x+(l+22*r)*s,y+(l+22*r)*sin(a)]],'#ffbb57',2*hit);
     }
   }
 }
 ctx.restore();
}
function minimap(x,y,size){
 ctx.save();ctx.translate(x,y);ctx.scale(size,size);
 ctx.lineJoin='round';ctx.lineCap='round';
 const line=course.open?path2D:[...path2D,path2D[0]];
 const position=d=>course.open?clamp(d,0,L):mod(d,L);
 poly(line,'#030818cc',8/size);poly(line,'#d2e3ffce',3.5/size);
 poly(line.slice(0,1+floor(position(hero.d)/6)),acid,3.5/size);
 if(course.open){const [sx,sy]=line[0],[ex,ey]=line[line.length-1];dot2(sx,sy,3.5/size,cyan);dot2(ex,ey,3.5/size,'#ffb95a')}
 if(ghost){
   const [px,py]=path2D[floor(position(ghost.d)/6)];
   dot2(px,py,5/size,'#061225');dot2(px,py,3.5/size,cyan);
 }
 for(const c of [...cars].reverse()){
   if(c.eliminated)continue;
   const [px,py]=path2D[floor(position(c.d)/6)];
   dot2(px,py,(c.id?4:6)/size,'#0a1021');
   dot2(px,py,(c.id?2.9:4.5)/size,c.id?colors[modelOf(c)][2]:acid);
 }
 ctx.restore();
}
// TELEMETRY
function finishBanner(){
 const size=clamp(min(W*.14,H*.128),34,82);
 const y=max(safeTop+size*.66,H*.22),x=W*.5-W*.55*max(0,1-finishProgress*5)**3;
 ctx.save();
 ctx.translate(x,y);
 const col=rank===1?acid:cyan;
 ctx.transform(1,0,-.19,1,0,0);
 const w=size*2.5;
 ctx.fillStyle='#050e24eb';ctx.fillRect(-w,-size*.66,w*2,size*1.22);
 ctx.fillStyle=col;ctx.fillRect(-w,size*.56,w*2,3);
 const a=size*.19;
 for(const sign of [-1,1])for(let i=0;i<4;i++)for(let j=0;j<6;j++){
   if((i+j)%2)continue;
   ctx.fillStyle=col;ctx.globalAlpha=1-i*.22;
   ctx.fillRect(sign*(w-(i+1)*a),-size*.62+j*a,sign*a,a);
 }
 ctx.globalAlpha=1;
 text(chapterRun?(chapterRun.outcome.stars?'任务完成':'任务未达成'):checkpointRun?(checkpointRun.result.won?'挑战完成':'时间耗尽'):pursuit?(pursuit.result.reason==='won'?'追击成功':pursuit.result.reason==='lost'?'未追上':'平局'):rank===1?'冠军':'第 '+rank+' 名',0,-size*.055,size*.64,col,'center',950);
 text(fmt(chapterRun?chapterRun.outcome.time:checkpointRun?checkpointRun.result.time:pursuit?pursuit.result.time:hero.finish),0,size*.4,size*.29,white,'center',850);
 ctx.restore();
}
function powerGauge(x,y,mini){
 const active=drive.left>0,ready=drive.energy>=1,width=mini?123:174;
 const ratio=active?drive.left/overdriveDuration:drive.energy;
 const label=active?'OVERDRIVE  '+drive.left.toFixed(1)+' s':ready?'超频就绪 · 再按氮气':'超频  '+floor(100*ratio)+'%';
 const color=active?'#f4dcff':ready?'#dfb2ff':'#cc92ff';
 poly([[x-5,y-13],[x+width+9,y-13],[x+width+3,y+12],[x-5,y+12]],'#080d24b3');
 text(label,x,y,mini?12:15,color,'left',850,true);
 ctx.fillStyle='#66517a';ctx.fillRect(x,y+5,width,4);
 ctx.fillStyle=active?'#dcafff':'#be69ff';ctx.fillRect(x,y+5,width*ratio,4);
}
// 仅标出前方最近的一名对手。越靠近车身、转弯提示或屏幕边缘，标识越淡。
function rivalTag(mini,top){
 let rival;
 for(const car of cars){
   if(!car.id||car.finish||car.d<=hero.d||rival&&car.d>=rival.d)continue;
   rival=car;
 }
 if(!rival)return;
 const gap=rival.d-hero.d;
 if(gap<7||gap>66)return;
 const [x,y,z]=project(point(anchors[rival.id],0,1.95));
 if(z<=0)return;
 const w=mini?37:44,h=mini?10:12;
 const fade=min((gap-7)/7,(66-gap)/20,(min(x,W-x)-sceneLeft-w)/25,(y-top-2*h)/15);
 if(fade<=0||y>H*.57)return;
 const driver=drivers[rival.id];
 ctx.save();ctx.globalAlpha=clamp(fade);ctx.shadowBlur=0;
 poly([[x-w+4,y-2*h],[x+w,y-2*h],[x+w-4,y],[x-w,y]],'#071327df');
 text(driver.name+' · '+driver.style,x,y-h,mini?11:13,white,'center',750);
 poly([[x-4,y+1],[x+4,y+1],[x,y+5]],colors[modelOf(rival)][2]);
 ctx.restore();
}
// 短路肩灯贴近真实赛道投影：预告为单线，释放窗口为双线，不依赖闪烁或颜色区分。
function drawExitGuide(){
 if(phase!=='race')return;
 const zone=exitZone(hero);
 if(!zone)return;
 ctx.save();ctx.shadowBlur=0;ctx.lineCap='round';
 for(const side of [-1,1])for(let d=zone.bend.end-15;d<zone.bend.end;d+=3){
   const a=project(point(at(d),side*(WIDTH-.38),.18));
   const b=project(point(at(min(d+2,zone.bend.end)),side*(WIDTH-.38),.18));
   if(a[2]<=3||b[2]<=3||a[2]>130||b[2]>130)continue;
   ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);
   ctx.lineWidth=clamp(90/min(a[2],b[2]),2,6);ctx.strokeStyle='#061729';ctx.stroke();
   ctx.lineWidth=max(1,ctx.lineWidth-2);ctx.strokeStyle=zone.ready?'#f4ffff':'#4dd8e6';ctx.stroke();
   if(zone.ready){
     const x=side*3;ctx.beginPath();ctx.moveTo(a[0]+x,a[1]);ctx.lineTo(b[0]+x,b[1]);
     ctx.lineWidth=1.5;ctx.strokeStyle='#f4ffff';ctx.stroke();
   }
 }
 ctx.restore();
}
// 用投影线框标出下一检查点，结果判定仍只由物理里程决定。
function drawCheckpointGate(){
 if(!checkpointRun||phase!=='race'||checkpointRun.next>=checkpointRun.points.length)return;
 const d=checkpointRun.points[checkpointRun.next]-hero.d;
 if(d<=0||d>200)return;
 const a=at(checkpointRun.points[checkpointRun.next]);
 const p=[project(point(a,-9.5,.2)),project(point(a,-9.5,6.6)),project(point(a,9.5,6.6)),project(point(a,9.5,.2))];
 if(p.some(v=>v[2]<=3))return;
 ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
 poly(p,'#081c30',5);poly(p,'#71f6e6',2.5);
 const x=(p[1][0]+p[2][0])/2,y=(p[1][1]+p[2][1])/2;
 text('检查点',x,y-9,clamp(180/p[1][2],11,20),'#d8fffa','center',900);
 ctx.restore();
}
function telemetry(){
 ctx.clearRect(0,0,W,H);
 if(phase==='garage'||prizeView)return;
 exhaust();lensRain();drawExitGuide();drawCheckpointGate();
 // 先遮住赛道和粒子，再画仪表。左右按键是独立的 DOM 层，完全不受遮罩影响。
 if(edgeShade){
   const {gradient,end}=edgeShade;
   ctx.fillStyle=gradient;
   ctx.fillRect(0,0,end,H);ctx.fillRect(W-end,0,end,H);
 }
 if(phase==='home')return;
 if(finishProgress>=0){finishBanner();return}
 const narrow=W<660,low=H<535,mini=sideHud||narrow||low||touch&&W<950;
 const m=max(safeLeft,mini?16:30),offset=max(0,safeTop-10);
 if(sideHud){
   // 只给两边的文字压暗背景，保留弯道出口和正下方车尾的亮度。
   for(const x of [m,W-max(14,safeRight)]){
     const g=ctx.createRadialGradient(x,offset+56,14,x,offset+56,226);
     g.addColorStop(0,'#020817ed');g.addColorStop(1,'#02081700');
     ctx.fillStyle=g;ctx.fillRect(x-226,0,452,offset+282);
   }
 }else{
   const h=low?55:100;
   let g=ctx.createLinearGradient(0,0,0,h*1.52);
   g.addColorStop(0,'#030a18e8');g.addColorStop(1,'#030a1800');
   ctx.fillStyle=g;ctx.fillRect(0,0,W,h*1.52);
   g=ctx.createLinearGradient(0,H,0,H-h*1.74);
   g.addColorStop(0,'#050919d2');g.addColorStop(1,'#04091600');
   ctx.fillStyle=g;ctx.fillRect(0,H-h*1.74,W,h*1.74);
 }
 ctx.save();ctx.shadowBlur=6;ctx.shadowColor='#030910';
 const top=(mini?35:52)+offset;
 if(checkpointRun){
   const target=checkpointRun.points[checkpointRun.next]??L,remaining=max(0,target-hero.d);
   text('剩余 '+checkpointRun.remaining.toFixed(1)+' 秒',m,top-8,mini?20:29,checkpointRun.remaining<3?'#ffb373':acid,'left',900,true);
   text((checkpointRun.next<checkpointRun.points.length?'检查点 '+(checkpointRun.next+1)+'/3':'终点')+' · '+Math.ceil(remaining)+' m',m,top+(mini?16:25),mini?13:16,white,'left',750);
 }else if(trial){
   text('单圈计时',m,top-8,mini?20:29,acid,'left',900,true);
   text('第 '+min(3,1+floor(hero.d*3/L))+' 段  /  3',m,top+(mini?16:25),mini?13:16,white,'left',750);
 }else{
   text(rank,m,top,mini?43:68,acid,'left',950,true);
   text('/ '+(pursuit?2:elimination?elimination.active.size:6),m+(mini?32:48),top+5,mini?16:24,white,'left',800,true);
   const lx=m+(mini?76:120),lap=min(LAPS,1+floor(hero.d/L));
   text(pursuit?'追击赛':course.open?'单程 · 剩余 '+(max(0,L-hero.d)/1000).toFixed(1)+' km':elimination?'存活 '+elimination.active.size+' · 淘汰轮':cup?'第 '+(cup.rounds.length+1)+'/'+cup.size+' 站':'LAP',lx,top-9,12,dim,'left',800,true);
   const gap=pursuit?cars[1].d-hero.d:0;
   text(pursuit?(gap>0?'落后 ':gap<0?'领先 ':'并列 ')+Math.round(abs(gap))+' m':(elimination?min(5,elimination.round):lap)+' / '+LAPS+(cup?' 圈':''),lx,top+11,mini?19:25,white,'left',900,true);
 }
 const leftTime=narrow||sideHud,tx=leftTime?m:W*.5,ty=leftTime?72+offset:top-6;
 text(fmt(hero.finish||elapsed),tx,ty,leftTime?17:low?20:28,white,leftTime?'left':'center',800,true);
 const wx=leftTime?m+96:m,wy=leftTime?ty:top+(mini?36:51);
 if(!sideHud||elapsed-weather.changedAt<3)text(weatherName(weather.id),wx,wy,mini?12:15,cyan,'left',750);
 if(!trial)powerGauge(m,wy+(mini?22:29),mini);
 if(trial){
   const delta=trialBest&&hero.d>=6?trialDelta():0;
   const comparison=!trialBest?'首次计时':abs(delta)<.005?'与最佳持平':(delta<0?'领先 ':'落后 ')+abs(delta).toFixed(2)+' s';
   text(comparison,tx,ty+(mini?21:28),mini?13:16,delta>.005?'#ffb373':delta<-.005?acid:cyan,leftTime?'left':'center',800);
 }else if(!mini&&!checkpointRun)text('单圈  '+fmt(elapsed-lapTimes.reduce((a,v)=>a+v,0)),tx,ty+27,13,dim,'center');
 const split=sideHud&&padTop-offset<211;
 const s=split?60:mini?min(87,H*.225):clamp(H*.205,120,172);
 if(touch)minimap(W-s-max(10,safeRight)-(split?122:0),offset+(low?58:75),s);
 else minimap(m,H-s-m,s);
 // 沉浸时把速度表放到氮气键上方，极矮时与小地图并排。
 const stacked=touch&&!sideHud&&padGap<138,compact=touch&&stacked&&H<660;
 const center=sideHud?(split?W-max(16,safeRight)-55:throttleX):touch?W*.5:W-m-106;
 const cy=sideHud?(split?offset+87:padTop-36):touch?(stacked?padTop-(compact?26:51):padTop+(H-padTop)*.36):H-92;
 const span=sideHud?(split?108:119):touch?min(162,compact?115:stacked?146:padGap-18):212;
 if(sideHud){
   const a=span/2+7;
   poly([[center-a+8,cy-22],[center+a,cy-22],[center+a-8,cy+25],[center-a,cy+25]],'#030b1e78');
 }
 const speedX=compact?center-71:center,barX=compact?center+54:center;
 text(Math.round(hero.v*3.6),speedX+span*.11,cy-4,compact?30:sideHud?31:mini?36:62,white,'right',950,true);
 text('KM/H',speedX+span*.18,cy+2,mini?10:14,dim,'left',850,true);
 const y=compact?cy-12:cy+(sideHud?13:mini?19:35);
 for(let i=0;i<18;i++){
   const l=barX-span*.5+i*span/18,r=l+span/18-2;
   poly([[l,y+7],[l+3,y],[r+3,y],[r,y+7]],charge*18>i?(hero.boost?white:cyan):'#75899d99');
 }
 if(!low&&!sideHud)text('N₂O    '+Math.round(charge*100)+'%',barX,y+20,12,cyan,'center',800,true);
 if(touch){
   const ready=drive.energy>=1||drive.left>0,label=ready?'超频':'氮气';
   $('nitro').classList.toggle('empty',!hero.boost&&charge<=.14&&!ready);
   $('nitro').classList.toggle('ready',ready);
   if($('nitroLabel').textContent!==label)$('nitroLabel').textContent=label;
 }
 if(phase==='count'){
   const font=min(145,H*.25);
   text(clamp(Math.ceil(timeLeft),1,3),W*.5,H*.34,font,white,'center',950,true);
   // 结算页直接进入下一关时，也能在发车前看到完整预报。
   const forecast=weather.mode==='auto'?forecastText():weatherName(weather.mode);
   const x=W*.5,y=H*.34+font*.52+10,r=mini?118:145;
   poly([[x-r+7,y-13],[x+r,y-13],[x+r-7,y+13],[x-r,y+13]],'#061225dc');
   const tip=!trial&&timeLeft<=1;
   text(tip?'GO! 时点按氮气 · 完美起步':course.name+' · '+forecast,x,y,mini?12:15,tip?acid:white,'center',750);
 }else if(phase==='race'){
   const turn=turnAhead();
   const cue=turn?(turn.dir>0?'右':'左')+(turn.sharp?'急弯':'弯')+(turn.metres?'  '+turn.metres+' m':''):'';
   let banner=(!sideHud&&cue)||(slip>.58?'尾流充能':hero.boost?'氮气推进':'');
   if(elapsed<msgEnd&&(sideHud||!turn?.metres))banner=msg;
   const tier=driftTier();
   if(drift.dir)banner=exitZone(hero)?.ready?'松手出弯':(trial||!tier?'漂移':['','Ⅰ  漂移','Ⅱ  漂移','Ⅲ  漂移'][tier])+'  '+Math.round(drift.distance)+' m';
   const clearance=mini&&(!trial||narrow)?36:51;
   const by=sideHud?offset+132:max(top+clearance,H*(mini?.23:.205),touch&&W<540?offset+94+s:0);
   if(!trial&&elapsed>1&&!sideHud)rivalTag(mini,by+(mini?21:26));
   if(sideHud&&turn&&elapsed>=.85){
     const x=W/2,y=offset+29,sign=turn.dir;
     poly([[x-56,y-15],[x+62,y-15],[x+56,y+15],[x-62,y+15]],'#040c21cf');
     text(cue,x,y,15,turn.sharp?'#ffc14f':white,'center',850,true);
     for(let i=0;i<(turn.sharp?3:2);i++){
       const u=x+sign*(63+10*i);
       poly([[u,y-8],[u+sign*6,y],[u,y+8]],turn.sharp?'#ffc14f':cyan,3);
     }
   }
   if(elapsed<.85)text(drive.start?'完美起步':'GO!',W*.5,H*.32,drive.start?min(42,W*.095,H*.10):min(H*.16,94),acid,'center',950,true);
   else if(banner){
     const x=sideHud?m+76:W*.5,r=mini?78:108,h=mini?15:20;
     if(sideHud){
       ctx.fillStyle=drift.dir?tierColors[tier]:cyan;
       ctx.fillRect(m,by-7,3,14);
       // 弯道箭头可能正好也是金色，仅给文字描暗边，不盖住整片侧景。
       ctx.lineWidth=3;ctx.lineJoin='round';ctx.strokeStyle='#040c20d9';
       ctx.font='italic 900 15px Arial, "PingFang SC", sans-serif';
       ctx.textAlign='center';ctx.strokeText(banner,x,by);
     }else poly([[x-r+9,by-h],[x+r,by-h],[x+r-9,by+h],[x-r,by+h]],'#061225c9');
     text(banner,x,by,mini?15:20,drift.dir?tierColors[tier]:banner===cue?white:cyan,'center',900,true);
     // 弯道方向独立于文字提示，漂移和加速消息出现时也能看见。
     if(turn&&!sideHud){
       const sign=turn.dir;
       for(let j=0;j<(turn.sharp?3:2);j++){
         const u=x+sign*(r+4+j*9);
         poly([[u,by-8],[u+sign*6,by],[u,by+8]],turn.sharp?'#ffc14f':cyan,3);
       }
     }
     if(drift.dir){
       const count=trial?1:3,width=(r*2-12)/count;
       for(let i=0;i<count;i++){
         const from=tierTimes[i-1]||0,progress=clamp((drift.time-from)/(tierTimes[i]-from));
         const left=x-r+6+i*width;
         ctx.fillStyle='#505973';ctx.fillRect(left,by+h-2,width-3,4);
         ctx.fillStyle=tierColors[i+1];ctx.fillRect(left,by+h-2,(width-3)*progress,4);
       }
     }
   }
 }
 ctx.restore();
}
// INPUT
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let lastTime=0,acc=0,dirty=true;
const downCodes=new Set();
function steerTap(action){
 if(phase!=='race'||action!=='left'&&action!=='right')return;
 if(drive)drive.exitRelease=null;
 tapDir=action==='left'?-1:1;tapLeft=.075;
}
function release(){
 keys.clear();held.clear();steeringPointers.clear();steeringLightsDirty=false;downCodes.clear();swipe=null;tapLeft=0;
 if(drive){if(drift?.brakeTicks)endDrift(false);drive.tap=false;drive.link=null;drive.pendingLinkReward=null;drive.exitRelease=null;drive.exitResult=null}
 for(const btn of $('touch').querySelectorAll('button'))btn.classList.remove('lit');
}
function controls(){
 const home=phase==='home',playing=phase==='race'||phase==='count';
 if(!home)closeMoreTools();
 const onTrack=playing||phase==='paused';
 if(driving!==onTrack){driving=onTrack;resize()}
 $('garage').hidden=phase!=='garage';$('garageButton').hidden=$('difficulty').hidden=$('careerButton').hidden=!home;
 $('legacyTrial').hidden=!home;
 app.querySelector('.top').hidden=phase==='garage';
 $('home').hidden=$('brand').hidden=$('shade').hidden=$('help').hidden=!home;
 $('pause').hidden=$('view').hidden=!playing;
 $('sound').hidden=phase==='finish';
 $('immerse').hidden=!home||!mobileInput();
 $('flipScreen').hidden=!home||!rotation;
 $('pauseTools').hidden=phase!=='paused';
 $('pauseImmerse').hidden=!mobileInput();
 $('pauseFlip').hidden=!rotation;
 const label=immersive?'退出沉浸':'横屏沉浸';
 $('immerse').title=$('pauseImmerse').textContent=label;
 $('immerse').setAttribute('aria-label',label);
 $('immerse').setAttribute('aria-pressed',String(immersive));
 if(!home)$('screenTip').hidden=true;
 $('touch').hidden=!(touch&&playing);
 previewSpace=null;
 if(home&&H>W){
   const hint=gameBox($('home').querySelector('.hint'));
   const bottom=hint.height?hint.top:gameBox($('distanceMode')).top;
   const top=gameBox($('weather')).bottom;
   if(bottom-top>68)previewSpace={portrait:true,top,bottom};
 }else if(home&&immersive&&W>H&&H<=585){
   const left=gameBox($('picker')).right,right=W-safeRight;
   previewSpace={center:(left+right)*.5,width:right-left};
 }
 if(touch&&playing){
   const left=gameBox($('steering')),right=gameBox($('brake'));
   padTop=left.top;padGap=right.left-left.right;
   throttleX=(right.left+gameBox($('nitro')).right)*.5;
   sideHud=immersive&&W-safeLeft-safeRight>=480&&W>H&&padTop-safeTop>155;
 }
 app.classList.toggle('active',!home);
 synth.sync();
 if(home){
   const legacy=!pb&&raceClimate()==='auto'?readBest(recordKey('clear'))?.pb:0;
   const best=pb||(Number.isFinite(legacy)&&legacy>0?legacy:0);
   $('pb').hidden=!best;
   $('pb').innerHTML=best?'<small>'+(pb?'个人最佳':'晴朗最佳')+'</small>'+fmt(best):'';
 }
 dirty=true;
}
function announce(v){$('notice').textContent=v}
// 短局保留原圈数及历史纪录。标准赛按圈数隔离，单圈计时与两种赛程无关。
const suffix=id=>id==='clear'?'':'-weather-'+id;
const recordKey=(id=raceClimate())=>'nightshift-record-v1'+(course.id==='port'?'':'-'+course.id)+suffix(id)+(sprint?'':'-standard-'+course.laps)+(difficulty===1?'':'-level-'+difficulty);
// 每日赛固定 v1；普通计时默认 v2，也可从经典入口选择 v1。
function trialRuleFor(run,preferred=TRIAL_RULE_V2){
 if(run)return TRIAL_RULE_V1;
 if(preferred!==TRIAL_RULE_V1&&preferred!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 return preferred;
}
function trialKey(rule,id=trialClimate()){
 if(rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 return 'nightshift-trial-v'+rule+'-'+course.id+suffix(id);
}
const records=new Map();
function readBest(key){
 if(records.has(key))return records.get(key);
 try{return JSON.parse(localStorage.getItem(key))}catch{return null}
}
function saveBest(key,best){
 records.set(key,best);
 try{
  localStorage.setItem(key,JSON.stringify(best));
  // 记录该存档键的最近写入时刻，供账号面板展示“本机最近保存时间”。失败不影响存档本身。
  try{
   let m={};try{m=JSON.parse(localStorage.getItem('nightshift-save-meta-v1')||'{}')||{}}catch{}
   if(!m.keys||typeof m.keys!=='object')m.keys={};
   m.keys[key]=new Date().toISOString();
   localStorage.setItem('nightshift-save-meta-v1',JSON.stringify(m));
  }catch{}
  return true;
 }catch{return false}
}
// 地图册只记录版本化地图码。只有完赛才更新游玩顺序，已收藏的成绩不占八个历史名额。
const bookKey='nightshift-maps-v1',bookData=readBest(bookKey);
function validCode(code){return !!parseRouteCode(code)}
const codes=list=>Array.isArray(list)?[...new Set(list.filter(validCode))]:[];
const stars=codes(bookData?.stars).slice(0,12);
let recent=codes(bookData?.recent).slice(0,20);
function rememberRoute(code){
 if(code)recent=[code,...recent.filter(c=>c!==code)];
 const stale=recent.filter(c=>!stars.includes(c)).slice(8);
 recent=recent.filter(c=>!stale.includes(c));
 for(const old of stale){
   // 严格限定为对应随机图的两个键前缀，绝不删除固定关卡或其他应用存档。
   const belongs=(k,prefix)=>k===prefix||k.startsWith(prefix+'-');
   const owned=k=>belongs(k,'nightshift-record-v1-random-'+old)||
     [TRIAL_RULE_V1,TRIAL_RULE_V2].some(rule=>belongs(k,'nightshift-trial-v'+rule+'-random-'+old));
   selections.delete('random-'+old);
   for(const key of records.keys())if(owned(key))records.delete(key);
   try{for(const key of Object.keys(localStorage))if(owned(key))localStorage.removeItem(key)}catch{}
 }
 return saveBest(bookKey,{stars,recent});
}
function showRouteLabel(){
 const saved=stars.includes(course.code);
 $('stage').textContent=course.code||two(courseIndex+1)+' / '+two(courses.length)+' · '+pavement.name;
 $('mapLabel').textContent=saved?'★ 收藏':course.code?'地图码':'地图册';
 $('mapBook').classList.toggle('saved',saved);
 $('shuffle').querySelector('span').textContent=course.code?'换一张':'随机';
}
function routeList(id,list){
 const box=$(id);box.replaceChildren();
 for(const code of list){
   const button=document.createElement('button'),label=document.createElement('small');
   button.setAttribute('aria-current',String(code===course.code));
   label.textContent=code;button.append(routeNameByCode(code),label);
   button.onclick=()=>selectRoute(generateRouteByCode(code));
   box.append(button);
 }
}
function renderBook(){
 const generated=!!course.code,saved=stars.includes(course.code);
 $('bookPath').setAttribute('d',$('route').getAttribute('d'));
 $('bookPath').setAttribute('stroke',blue);
 for(const key of ['cx','cy'])$('bookOrigin').setAttribute(key,$('origin').getAttribute(key));
 $('bookCode').textContent=course.code||'STAGE '+two(courseIndex+1);
 $('bookName').textContent=course.name;
 $('bookSurface').textContent=pavement.name+' · '+pavement.extra+' · '+bends.length+' 弯';
 $('bookLength').textContent=(L/1000).toFixed(2)+' km × '+raceLaps()+' 圈 · '+course.level;
 $('starRoute').hidden=$('copyRoute').hidden=!generated;
 $('starRoute').textContent=saved?'★ 取消收藏':'☆ 收藏';
 $('starRoute').setAttribute('aria-pressed',String(saved));
 $('newRoute').textContent=generated?'换一张':'生成随机赛道';
 $('routeNote').textContent=generated?'分享地图码可重现路线。车辆、赛程和天气可另选。':'随机生成新路线，或用朋友的地图码挑战同一条赛道。';
 $('savedTitle').textContent='我的收藏 · '+stars.length+' / 12';
 const history=recent.filter(c=>!stars.includes(c));
 routeList('savedRoutes',stars);routeList('recentRoutes',history);
 if(!stars.length)$('savedRoutes').textContent='还没有收藏';
 $('recentTitle').hidden=!history.length;
}
$('mapBook').onclick=()=>{
 release();$('routeInput').value='';renderBook();$('routes').showModal();
 $('routes').scrollTop=$('routeLibrary').scrollTop=0;
};
$('routesClose').onclick=()=>$('routes').close();
$('starRoute').onclick=()=>{
 const code=course.code,i=stars.indexOf(code);
 if(!code)return;
 if(i>=0)stars.splice(i,1);
 else if(stars.length<12)stars.unshift(code);
 else{$('routeNote').textContent='收藏已满，请先选择一张旧地图取消收藏。';return}
 const stored=rememberRoute();synth.cue(i<0?'saved':'click');
 renderBook();showRouteLabel();
 $('routeNote').textContent=(i<0?'已收藏':'已取消收藏')+(stored?'。':'，存储不可用，仅本次有效，请记下地图码。');
};
$('copyRoute').onclick=async()=>{
 const code=course.code;
 try{
   await navigator.clipboard.writeText(code);
   if(course.code===code)$('routeNote').textContent='已复制地图码 '+code;
 }catch{
   if(course.code!==code||!$('routes').open)return;
   $('routeInput').value=code;$('routeInput').select();
   $('routeNote').textContent='已选中地图码，请手动复制。';
 }
};
$('routeForm').onsubmit=e=>{
 e.preventDefault();
 const code=$('routeInput').value.trim().toUpperCase();
 if(!validCode(code)){$('routeNote').textContent='地图码无效，请检查 R1- 或 R2-H/T/M- 与后面的 7 位数字或字母。';return}
 selectRoute(generateRouteByCode(code));
};
function selectRoute(next,sound='load'){
 if($('routes').open)$('routes').close();
 loadCourse(courseIndex,next);resetRace();controls();synth.cue(sound);
 announce(course.name+'，'+pavement.name+'与'+pavement.extra+'，地图码 '+course.code);
}
function shuffleRoute(){
 // 只在换图时排除相似轮廓。直接输入地图码永远使用原种子，不依赖上一张图。
 const seed=crypto.getRandomValues(new Uint32Array(1))[0],current=parseRouteCode(course.code);
 let next;
 for(let i=0;i<5;i++){
   let candidate=(seed+Math.imul(i,0x9e3779b1))>>>0;
   if(current?.version===2&&candidate===current.seed)candidate=(candidate+1)>>>0;
   next=current?.version===2?generateCourseV2(candidate,current.style):generateCourse(candidate);
   const {turns,outline}=next;
   const sameTurns=turns.length===bends.length&&turns.every((b,j)=>b.dir===bends[j].dir&&abs(b.start/next.points.length-bends[j].start/L)<.05);
   let delta=0;
   for(let j=0;j<24;j++){
     const [x,y]=path2D[floor(j*path2D.length/24)],[u,v]=outline[floor(j*outline.length/24)];
     delta+=Math.hypot(x-u,y-v);
   }
   if(!sameTurns&&delta/24>.08&&next.name!==course.name)break;
 }
 selectRoute(next,'random');
}
$('shuffle').onclick=$('newRoute').onclick=shuffleRoute;
for(const style of ['H','T','M'])$('routeStyle'+style).onclick=()=>{
 const seed=crypto.getRandomValues(new Uint32Array(1))[0];selectRoute(generateCourseV2(seed,style),'random');
};
// 只在确认选车时写入。历史成绩始终按原赛道、赛程和天气读取。
const garageKey='nightshift-garage-v1';
const validIndex=(i,list)=>Number.isInteger(i)&&i>=0&&i<list.length;
const careerKey='nightshift-career-v1',levelKey='nightshift-difficulty-v1';
const catalog=[
 {id:'no77',name:'车号 77',item:'车身编号',cost:120,number:6},
 {id:'sun',name:'日冕金',item:'推进尾焰',cost:250,color:flames[6][1]},
 {id:'jade',name:'星芒金线',item:'专属条纹涂装',cost:480,color:finishes[7][1]},
 {id:'no99',name:'车号 99',item:'车身编号',cost:700,number:7}
];
// 奖励只在冲线时结算。累计使用整数米、千米每小时和积分，避免坏数据污染统计。
const career={xp:0,credits:0,races:0,trials:0,wins:0,cups:0,meters:0,drift:0,peak:0,passes:0,perfect:0,
 clean:0,wet:0,sweep:0,expert:0,owned:[]};
let careerSaved=true,careerTab=0;
{
 const saved=readBest(careerKey),level=readBest(levelKey);
 if(validIndex(level,levels))difficulty=level;
 for(const key of Object.keys(career)){
   if(key==='owned')continue;
   if(Number.isSafeInteger(saved?.[key])&&saved[key]>=0)career[key]=saved[key];
 }
 career.wins=min(career.wins,career.races);
 if(Array.isArray(saved?.owned))career.owned=catalog.filter(o=>saved.owned.includes(o.id)).map(o=>o.id);
}
// 章节进度与奖励放在同一版本化记录中，损坏或未来版本不自动覆盖。
function newChapterProgress(){return {version:1,stages:{},awarded:[]}}
function validChapterProgress(value){
 const id=s=>typeof s==='string'&&/^[a-z0-9-]{1,64}$/.test(s);
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||!value.stages||typeof value.stages!=='object'||Array.isArray(value.stages)||!Array.isArray(value.awarded))return false;
 if(value.awarded.some(x=>!id(x))||new Set(value.awarded).size!==value.awarded.length)return false;
 return Object.entries(value.stages).every(([key,row])=>id(key)&&row&&typeof row==='object'&&!Array.isArray(row)&&Number.isInteger(row.stars)&&row.stars>=1&&row.stars<=3&&(row.bestTimeMs===undefined||Number.isSafeInteger(row.bestTimeMs)&&row.bestTimeMs>0));
}
function completeChapterStage(progress,stageId,stars,timeMs,rewardId){
 const id=s=>typeof s==='string'&&/^[a-z0-9-]{1,64}$/.test(s);
 if(!validChapterProgress(progress)||!id(stageId)||!id(rewardId)||!Number.isInteger(stars)||stars<1||stars>3||!Number.isSafeInteger(timeMs)||timeMs<=0)throw new Error('Invalid chapter progress');
 const next=JSON.parse(JSON.stringify(progress)),old=next.stages[stageId];
 next.stages[stageId]={...old,stars:Math.max(old?.stars||0,stars),bestTimeMs:Math.min(old?.bestTimeMs??timeMs,timeMs)};
 const granted=!next.awarded.includes(rewardId);
 if(granted)next.awarded.push(rewardId);
 return {progress:next,granted};
}
// C CHAPTER PROGRESS END
const chapterProgressKey='nightshift-chapters-v1';
function loadChapterProgress(){
 let raw;try{raw=localStorage.getItem(chapterProgressKey)}catch{return {status:'unavailable'}}
 if(raw===null)return {status:'empty',progress:newChapterProgress()};
 let progress;try{progress=JSON.parse(raw)}catch{return {status:'invalid'}}
 return validChapterProgress(progress)?{status:'ok',progress}:{status:'invalid'};
}
function commitChapterProgress(stageId,stars,timeMs,rewardId){
 const current=loadChapterProgress();
 if(!current.progress)return {saved:false,granted:false,status:current.status};
 const next=completeChapterStage(current.progress,stageId,stars,timeMs,rewardId),raw=JSON.stringify(next.progress);
 try{
   localStorage.setItem(chapterProgressKey,raw);
   // 读回失败或不一致时不宣称发奖，重试前必须重新读取真实存档。
   if(localStorage.getItem(chapterProgressKey)!==raw)return {saved:false,granted:false,status:'unverified'};
 }catch{return {saved:false,granted:false,status:'unavailable'}}
 try{
   let m={};try{m=JSON.parse(localStorage.getItem('nightshift-save-meta-v1')||'{}')||{}}catch{}
   if(!m.keys||typeof m.keys!=='object')m.keys={};
   m.keys[chapterProgressKey]=new Date().toISOString();localStorage.setItem('nightshift-save-meta-v1',JSON.stringify(m));
 }catch{}
 return {saved:true,granted:next.granted,progress:next.progress};
}
// C CHAPTER STORAGE END

// 六关使用稳定 ID，所有判定只取本局实时事件，不推断历史行为。
const chapterStages=[
 {id:'port-podium',chapter:'夜港高架',name:'冲上领奖台',course:0,mode:'race',reward:'title-port-podium',goal:'竞速前三',bonus:'连漂 ×2',extra:'无碰撞'},
 {id:'port-link',chapter:'夜港高架',name:'连续弯道',course:0,mode:'race',reward:'title-port-link',goal:'首组 S 弯完成连漂并完赛',bonus:'至少 1 次完美漂移',extra:'无碰撞'},
 {id:'port-elimination',chapter:'夜港高架',name:'最后车手',course:0,mode:'elimination',reward:'title-port-elimination',goal:'淘汰赛夺冠',bonus:'连漂 ×2',extra:'无碰撞'},
 {id:'bay-time',chapter:'落日海湾',name:'争分夺秒',course:1,mode:'checkpoint',reward:'title-bay-time',goal:'限时抵达终点',bonus:'完成 1 次漂移',extra:'完赛剩余至少 2 秒'},
 {id:'bay-clean',chapter:'落日海湾',name:'雨中驰行',course:1,mode:'race',weather:'rain',reward:'title-bay-clean',goal:'雨中无碰撞完赛',bonus:'完成 1 次漂移',extra:'竞速前三'},
 {id:'bay-pursuit',chapter:'落日海湾',name:'追上烈风',course:1,mode:'pursuit',reward:'title-bay-pursuit',goal:'追击获胜',bonus:'完成 1 次漂移',extra:'无碰撞'}
];
function chapterUnlocked(progress,id){
 const i=chapterStages.findIndex(s=>s.id===id);if(i<0)return false;
 return i%3===0||Number(progress?.stages?.[chapterStages[i-1].id]?.stars)>0;
}
function chapterStars(id,m){
 let goal=false,bonus=false,extra=false;
 switch(id){
   case 'port-podium':goal=m.finished&&m.rank<=3;bonus=m.best>=2;extra=m.impacts===0;break;
   case 'port-link':goal=m.finished&&m.link===true;bonus=m.perfect>=1;extra=m.impacts===0;break;
   case 'port-elimination':goal=m.won===true;bonus=m.best>=2;extra=m.impacts===0;break;
   case 'bay-time':goal=m.finished;bonus=m.best>=1;extra=m.remaining>=2;break;
   case 'bay-clean':goal=m.finished&&m.impacts===0;bonus=m.best>=1;extra=m.rank<=3;break;
   case 'bay-pursuit':goal=m.won===true;bonus=m.best>=1;extra=m.impacts===0;break;
 }
 return !goal?0:!bonus?1:!extra?2:3;
}
// C CHAPTER RULES END
const owned=id=>career.owned.includes(id);
const availableNumber=(model,value)=>value===model||catalog.some(o=>o.number!==undefined&&o.number===value&&owned(o.id));
const driverLevel=()=>1+floor(career.xp/500);
function milestones(){
 return [
   ['初登领奖台','首次赢得竞速赛',career.wins,1],
   ['漂移大师','累计完美漂移 50 次',career.perfect,50],
   ['极速之王','时速达到 450 km/h',career.peak,450],
   ['雨战专家','在有降雨的比赛中获胜',career.wet,1],
   ['无损冲线','无碰撞完成一场竞速',career.clean,1],
   ['极限车手','在极限难度获胜',career.expert,1],
   ['六站全冠','世界锦标赛六站全胜',career.sweep,1]
 ];
}
function updateLevel(){
 $('levelLabel').textContent='难度 · '+levels[difficulty];
 $('difficulty').dataset.level=difficulty;
 const note=['转向辅助，减轻贴墙风险','标准操控与对手','对手更快，会漂移抢线'][difficulty];
 $('difficulty').title=levels[difficulty]+' · '+note+' · 点击切换难度';
 $('difficulty').setAttribute('aria-label',$('difficulty').title);
 $('levelChip').textContent='LV.'+driverLevel();
}
updateLevel();
$('difficulty').onclick=()=>{
 if(phase!=='home')return;
 difficulty=(difficulty+1)%levels.length;saveBest(levelKey,difficulty);
 updateLevel();resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');announce($('difficulty').title);
};
function rewardRace(){
 const before=milestones(),win=!trial&&rank===1,clean=!trial&&!drive.impacts;
 const final=cup&&completeCup(cup),champion=final&&!standings(cup)[0].id;
 const tier=[.85,1,1.25][raceLevel()],duration=trial?.25:sprint&&!cup?.5:1;
 const skill=min(70,drive.perfect*3+min(10,drive.passes)*3)+(clean?25:0);
 const base=trial?100:[160,130,110,95,85,75][rank-1];
 const xp=Math.round(duration*(base+skill)*tier)+(champion?cup.size*45:0);
 const credits=Math.round(xp*.78);
 const level=driverLevel();
 career.xp+=xp;career.credits+=credits;
 career.meters+=L*LAPS;career.drift+=Math.round(drift.total);
 career.peak=max(career.peak,Math.round(drive.peak*3.6));
 career.passes+=drive.passes;career.perfect+=drive.perfect;
 if(trial)career.trials++;else career.races++;
 if(clean)career.clean++;
 if(win){
   career.wins++;if(drive.wetWin)career.wet++;
   if(raceLevel()===2)career.expert++;
 }
 if(champion){
   career.cups++;
   if(cup.size===6&&cup.rounds.every(r=>r.order[0]===0))career.sweep++;
 }
 const badges=milestones().filter(([, ,value,target],i)=>value>=target&&before[i][2]<target);
 const extra=badges.length?' · '+badges[0][0]+(badges.length>1?' 等 '+badges.length+' 项':''):
   level!==driverLevel()?' · 升至 LV.'+driverLevel():'';
 careerSaved=saveBest(careerKey,career);updateLevel();
 return '+'+xp+' XP  +'+credits+' CR'+(careerSaved?extra:' · 仅本页保存');
}
function showCareer(tab){
 careerTab=tab;
 const list=$('careerList'),c=career;
 $('driverLevel').textContent='LV. '+two(driverLevel());
 $('wallet').textContent=c.credits+' CR';
 $('xpText').textContent=(c.xp%500)+' / 500 XP  ·  距下一级 '+(500-c.xp%500)+' XP';
 $('xpTrack').firstElementChild.style.width=(c.xp%500)/5+'%';
 [...$('careerTabs').children].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===tab)));
 list.replaceChildren();list.className=tab===0?'summary':'';
 const label=(name,value,tag='strong')=>{
   const box=document.createElement('div'),title=document.createElement(tag),note=document.createElement('small');
   title.textContent=name;note.textContent=value;box.append(title,note);return box;
 };
 if(tab===0){
   const stats=[[c.races+' 场','竞速完赛'],[c.wins+' 胜 · '+(c.races?Math.round(c.wins*100/c.races):0)+'%','竞速胜率'],
     [(c.meters/1000).toFixed(2)+' km','累计里程'],[c.peak+' km/h','最高时速'],
     [(c.drift/1000).toFixed(2)+' km','漂移距离'],[c.passes+' 次','超车'],
     [c.trials+' 圈','单圈计时'],[c.cups+' 次','锦标赛总冠军']];
   for(const [value,name] of stats)list.append(label(value,name));
 }else if(tab===1){
   for(const [name,detail,value,target] of milestones()){
     const row=document.createElement('article'),progress=document.createElement('span');
     row.classList.toggle('earned',value>=target);
     progress.textContent=value>=target?'✓ 达成':value+' / '+target;
     row.append(label(name,detail,'b'),progress);list.append(row);
   }
 }else if(tab===2)for(const item of catalog){
   const row=document.createElement('article'),chip=document.createElement('i'),button=document.createElement('button');
   if(item.number)chip.textContent=decalNumbers[item.number];
   else chip.style.background='linear-gradient(140deg,#ffffffad,transparent 55%),'+item.color;
   button.textContent=owned(item.id)?'已解锁':item.cost+' CR';
   button.disabled=owned(item.id)||c.credits<item.cost;
   button.setAttribute('aria-label',item.name+' '+button.textContent);
   button.onclick=()=>{
     if(owned(item.id)||c.credits<item.cost)return;
     c.credits-=item.cost;c.owned.push(item.id);careerSaved=saveBest(careerKey,c);
     synth.cue('unlock');showCareer(2);announce(item.name+' 已解锁，前往车库装备');
   };
   row.append(chip,label(item.name,item.item,'b'),button);list.append(row);
 }else{
   const saved=loadChapterProgress();
   if(!saved.progress){
     const notice=document.createElement('p');notice.textContent='章节存档无法读取，暂不能开始任务。请检查本地存储或恢复可用存档。';list.append(notice);
   }else for(const stage of chapterStages){
     if(stage.id==='port-podium'||stage.id==='bay-time'){
       const heading=document.createElement('h3');heading.textContent=stage.chapter;list.append(heading);
     }
     const row=document.createElement('article'),button=document.createElement('button');
     const stars=saved.progress.stages[stage.id]?.stars||0,unlocked=chapterUnlocked(saved.progress,stage.id);
     button.textContent=unlocked?(stars?'再挑战':'开始'):'未解锁';button.disabled=!unlocked;
     button.setAttribute('aria-label',stage.name+' '+button.textContent);
     button.onclick=()=>startChapter(stage.id);
     row.append(label(stage.name+'  '+('★'.repeat(stars)||'未通关'),stage.goal+' · 二星：'+stage.bonus+' · 三星：'+stage.extra+' · 称号「'+stage.name+'」'+(saved.progress.awarded.includes(stage.reward)?' 已获得':''),'b'),button);list.append(row);
   }
 }
 const tips=['完赛获得经验和奖金。名次、完美漂移、超车和无碰撞都会增加奖励。','成绩在本机保存。单圈计时计入里程和极速，单独统计完赛圈数。','用奖金解锁外观，前往车库装备。所有赛车通用。','每章依次解锁任务；达成目标获得一星，依次完成额外条件可获得更多星。章节称号在此展示。'];
 $('careerHint').textContent=(careerSaved?'':'仅本页保存，刷新后进度会丢失。')+tips[tab];
}
$('careerButton').onclick=()=>{release();showCareer(careerTab);$('career').showModal()};
$('careerClose').onclick=()=>$('career').close();
[...$('careerTabs').children].forEach((b,i)=>b.onclick=()=>showCareer(i));
const garageView={model:0,pair:[0,0],mode:0,points:new Map()};
{
 const saved=readBest(garageKey);
 if(validIndex(saved?.selected,fleet))selected=saved.selected;
 numbers=numbers.map((id,i)=>availableNumber(i,saved?.numbers?.[i])?saved.numbers[i]:id);
 custom=custom.map((fallback,i)=>{
   const pair=saved?.custom?.[i];
   return Array.isArray(pair)&&validIndex(pair[0],finishes)&&validIndex(pair[1],flames)&&
     (pair[0]!==7||owned('jade'))&&(pair[1]!==6||owned('sun'))?pair.slice(0,2):fallback;
 });
}
function resetOrbit(){
 Object.assign(garageView,{yaw:.68,pitch:.34,zoom:1});
 dirty=true;
}
function setPreview(mode){
 garageView.mode=mode;
 [...$('previews').children].forEach((btn,i)=>btn.setAttribute('aria-pressed',String(mode===i)));
 dirty=true;
}
function updateTuning(){
 const g=garageView,i=g.model;
 $('paintName').textContent=finishes[g.pair[0]][0];
 $('flameName').textContent=flames[g.pair[1]][0];
 for(const [channel,id] of ['paintList','flameList'].entries()){
   [...$(id).children].forEach((btn,j)=>btn.setAttribute('aria-pressed',String(j===g.pair[channel])));
 }
 $('useCar').textContent='选用 '+fleet[i].name;
 $('raceNumber').hidden=g.options.length<2;
 $('raceNumber').textContent='车号 '+decalNumbers[g.number]+' ⇄';
 dirty=true;
}
function chooseCar(index){
 const g=garageView,i=mod(index,fleet.length),spec=fleet[i];
 g.model=i;g.pair=g.drafts[i];
 g.options=decalNumbers.map((_,j)=>j).filter(j=>availableNumber(i,j));
 g.number=g.ids[i];
 $('modelCode').textContent=spec.code;
 $('modelName').textContent=spec.name;
 const s=setups[i];
 $('modelStyle').textContent=s.role+'型 · '+s.trait;
 $('modelName').title=spec.style;
 $('ratings').replaceChildren(...s.ratings.map((value,j)=>{
   const bar=document.createElement('span'),score=document.createElement('b');
   score.textContent=value;bar.append(['极速','加速','操控','漂移'][j],score);
   bar.style.setProperty('--level',value+'%');bar.classList.toggle('best',value>=95);
   return bar;
 }));
 $('modelSteps').replaceChildren(...fleet.map((_,k)=>{
   const bar=document.createElement('i');bar.classList.toggle('current',k===i);return bar;
 }));
 [finishes,flames].forEach((choices,channel)=>{
   const list=$(channel?'flameList':'paintList');
   list.replaceChildren(...choices.map(([label,hex],j)=>{
     const btn=document.createElement('button');
     btn.hidden=channel===0?j===7&&!owned('jade'):j===6&&!owned('sun');
     btn.title=label;btn.setAttribute('aria-label',label);
     btn.style.setProperty('--color',hex||colors[i][channel?2:0]);
     btn.onclick=()=>{g.pair[channel]=j;updateTuning();synth.cue('click')};
     return btn;
   }));
 });
 updateTuning();g.box=gameBox($('turntable'));synth.cue('ignite');
}
function closeGarage(save){
 const g=garageView;
 if(save){
   selected=g.model;custom[selected]=[...g.pair];
   numbers[selected]=g.number;saveBest(garageKey,{selected,custom,numbers});
   announce('已选用 '+fleet[selected].name);
 }
 g.points.clear();phase='home';controls();$('garageButton').focus({preventScroll:true});synth.cue('click');
}
$('garageButton').onclick=()=>{
 if(phase!=='home')return;
 release();phase='garage';controls();
 garageView.drafts=custom.map(pair=>[...pair]);garageView.ids=numbers.slice();resetOrbit();setPreview(0);chooseCar(selected);
 $('turntable').focus({preventScroll:true});
};
$('leaveGarage').onclick=()=>closeGarage(false);
$('raceNumber').onclick=()=>{
 const g=garageView;
 g.number=g.ids[g.model]=g.options[(g.options.indexOf(g.number)+1)%g.options.length];
 updateTuning();synth.cue('click');
};
$('useCar').onclick=()=>closeGarage(true);
$('prevCar').onclick=()=>chooseCar(garageView.model-1);
$('nextCar').onclick=()=>chooseCar(garageView.model+1);
[...$('previews').children].forEach((btn,i)=>btn.onclick=()=>{setPreview(i);synth.cue('click')});
function zoomCar(factor){
 garageView.zoom=clamp(garageView.zoom*factor,.7,1.72);dirty=true;
}
$('zoomOut').onclick=()=>zoomCar(.875);
$('zoomIn').onclick=()=>zoomCar(1/.875);
$('resetView').onclick=resetOrbit;
function orbit(dx,dy){
 const g=garageView;
 g.yaw=mod(g.yaw+dx,TAU);g.pitch=clamp(g.pitch+dy,.045,1.31);dirty=true;
}
{
 const area=$('turntable'),points=garageView.points;
 const span=()=>{
   const [a,b]=points.values();
   return max(8,Math.hypot(a.x-b.x,a.y-b.y));
 };
 area.addEventListener('wheel',e=>{e.preventDefault();zoomCar(Math.exp(-clamp(e.deltaY,-150,150)*.0018))},{passive:false});
 area.addEventListener('pointerdown',e=>{
   if(e.button||points.size>=2)return;
   area.setPointerCapture(e.pointerId);points.set(e.pointerId,gamePoint(e.clientX,e.clientY));
 });
 area.addEventListener('pointermove',e=>{
   const p=points.get(e.pointerId);if(!p)return;
   const pos=gamePoint(e.clientX,e.clientY);
   const previous=points.size===2?span():0,dx=pos.x-p.x,dy=pos.y-p.y;
   p.x=pos.x;p.y=pos.y;
   if(previous)zoomCar(span()/previous);else orbit(dx*.012,dy*.008);
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(event,e=>points.delete(e.pointerId));
}
function readRecord(rule){
 if(rule!==TRIAL_RULE_V1&&rule!==TRIAL_RULE_V2)throw new Error('Unsupported trial rule');
 $('distance').textContent=course.level+' · '+(L/1000).toFixed(2)+' km × '+raceLaps()+' 圈';
 showForecast();
 const best=readBest(recordKey()),run=readBest(trialKey(rule));
 trialBest=validTrial(run)?run:null;
 showTrialTime();
 pb=Number.isFinite(best?.pb)&&best.pb>0?best.pb:0;
 lapRecord=Number.isFinite(best?.lap)&&best.lap>0?best.lap:0;
}
function showTrialTime(){
 $('trialBest').textContent=trialBest?fmt(trialBest.time):'';
}
const weatherIcons={
 auto:'M6 17a4.5 4.5 0 1 1 1-9 6 6 0 0 1 11 1 4 4 0 0 1 0 8H6zM4 4 3 3m8 0V1M1 10h1',
 clear:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 rain:'M5 14a4 4 0 0 1 1-8 6 6 0 0 1 12 1 3.6 3.6 0 0 1 1 7M9 13l-3 6m8-6-4 9m8-7-2 4',
 storm:'M6 16a5 5 0 0 1 0-10 6 6 0 0 1 12 1 4.5 4.5 0 0 1 1 9M14 9l-6 7h5l-2 6 6-8h-5z',
 snow:'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l3-2-1-4m12 0-1 4 3 2M4 13l3 2-1 4m12 0-1-4 3-2',
 stars:'M10 3q1 9 8 10-7 1-8 9-1-8-8-9 7-1 8-10zM19 2v6m-3-3h6',
 wind:'M3 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-2-5M4 16h10a3 3 0 1 1-3 3'
};
function showForecast(){
 const mode=raceClimate(),p=climates[mode],icon=p?.storm?'storm':p?.snow?'snow':mode;
 const detail=p?'抓地 '+Math.round((p.grip??1)*100)+'% · '+Math.round(p.entry??158)+' km/h 起漂':
   forecastText();
 $('weatherMode').textContent=weatherName(mode);$('forecast').textContent=detail;
 $('weatherIcon').setAttribute('d',weatherIcons[icon]||weatherIcons.wind);
 $('weather').setAttribute('aria-label',weatherName(mode)+'，'+detail+'。点击切换天气');
 $('trialWeather').textContent='新规则 · '+weatherName(trialClimate());
}
function setLength(short){
 if(phase!=='home'||sprint===short)return;
 sprint=short;
 $('standard').setAttribute('aria-pressed',String(!short));
 $('sprint').setAttribute('aria-pressed',String(short));
 resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');
 announce(raceLabel()+'，'+raceLaps()+' 圈');
}
$('standard').onclick=()=>setLength(false);
$('sprint').onclick=()=>setLength(true);
$('weather').onclick=()=>{
 if(phase!=='home')return;
 const options=[...new Set(['auto','clear',...course.forecast,...(course.extra||[])])];
 selections.set(course.id,options[(options.indexOf(raceClimate())+1)%options.length]);
 resetRace();readRecord(trialRuleFor(dailyRun));controls();synth.cue('click');
};
function choose(delta){
 if(phase!=='home'||$('guide').open||$('series').open||$('career').open||$('routes').open)return;
 loadCourse(courseIndex+(course.code&&delta<0?0:delta));resetRace();controls();synth.cue('click');
}
function startChapter(id){
 if(phase!=='home')return;
 const stage=chapterStages.find(s=>s.id===id),saved=loadChapterProgress();
 if(!stage||!saved.progress||!chapterUnlocked(saved.progress,id)){showCareer(3);return}
 const old=course,climate=old.code?selections.get(old.id):undefined,target=courses[stage.course];
 descentReturn={index:courseIndex,generated:old.code?old:null,chapter:{difficulty,weatherKey:target.id,weatherValue:selections.get(target.id)}};
 $('career').close();loadCourse(stage.course);
 if(old.code&&climate!==undefined)selections.set(old.id,climate);
 selections.set(target.id,stage.weather||'clear');difficulty=stage.id==='bay-pursuit'?0:1;updateLevel();
 chapterRun={id,linkDone:false};start(false,null,TRIAL_RULE_V1,stage.mode);
}
function start(timed=false,run=null,preferred=TRIAL_RULE_V2,mode='race'){
 if($('panel').open)$('panel').close();
 dailyRun=run;activeTrialRule=trialRuleFor(run,preferred);readRecord(activeTrialRule);
 $('dailyStatus').hidden=true;
 release();resetRace(timed,activeTrialRule,mode);phase='count';lastTime=performance.now();acc=0;
 controls();synth.cue('tick');announce('倒计时，准备起跑');
}
function home(){
 $('panel').close();release();
 dailyRun=null;
 $('dailyStatus').hidden=true;
 if(descentReturn){
   const saved=descentReturn;descentReturn=null;
   if(saved.chapter){
     const c=saved.chapter;if(c.weatherValue===undefined)selections.delete(c.weatherKey);else selections.set(c.weatherKey,c.weatherValue);
     difficulty=c.difficulty;updateLevel();chapterRun=null;
   }
   loadCourse(saved.index,saved.generated);
 }else if(cup){
   cup=null;
   if(returnGenerated||courseIndex!==returnCourse)loadCourse(returnCourse,returnGenerated);else readRecord(trialRuleFor(dailyRun));
   returnGenerated=null;
 }else readRecord(trialRuleFor(null));
 resetRace();phase='home';
 synth.update(0,false,0,false);controls();
}
// 锦标赛只保存各站的最终顺序，积分和同分顺序每次重算。两种赛制独立续赛。
const cupPoints=[10,7,5,3,2,1],seasons=new Map(),temporary=new Set();
let boardSize=3,returnCourse=0,returnGenerated=null,descentReturn=null,prizeView=null;
const cupKey=size=>'nightshift-cup-v1-'+size;
const stageIndex=(series,n)=>mod(series.start+n*(series.size===3?2:1),courses.length);
const completeCup=series=>series.rounds.length===series.size;
function validCup(value,size){
 return value?.size===size&&(value.level===undefined||validIndex(value.level,levels))&&validIndex(value.start,courses)&&Array.isArray(value.rounds)&&
   value.rounds.length<=size&&value.rounds.every(r=>
     Array.isArray(r?.order)&&r.order.length===drivers.length&&new Set(r.order).size===drivers.length&&
     r.order.every(id=>validIndex(id,drivers))&&Number.isFinite(r.time)&&r.time>0&&
     validIndex(r.car,fleet)&&validIndex(r.paint,finishes)&&validIndex(r.flame,flames));
}
function newSeason(size){
 return {size,start:cup?returnCourse:courseIndex,level:difficulty,rounds:[]};
}
function updateCupBadge(){
 const pending=[...seasons.values()].some(s=>!completeCup(s));
 $('cupButton').classList.toggle('saved',pending);
 $('cupButton').title=pending?'锦标赛 · 继续赛程':'锦标赛 · 3 站 / 6 站';
 for(const size of [3,6]){
   const s=seasons.get(size);
   const status=!s?(size===3?'6–9 分钟':'12–18 分钟'):completeCup(s)?'已完赛':'续赛第 '+(s.rounds.length+1)+' 站';
   $(size===3?'miniCup':'worldCup').querySelector('small').textContent=size+' 站 · '+status;
 }
}
for(const size of [6,3]){
 const saved=readBest(cupKey(size));
 if(validCup(saved,size)){
   seasons.set(size,saved);
   if(!completeCup(saved))boardSize=size;
 }
}
updateCupBadge();
function saveCup(){
 seasons.set(cup.size,cup);
 if(saveBest(cupKey(cup.size),cup))temporary.delete(cup.size);else temporary.add(cup.size);
 updateCupBadge();
}
function standings(series){
 const table=drivers.map((driver,id)=>({id,total:0,gain:0}));
 for(const round of series.rounds){
   round.order.forEach((id,place)=>{
     table[id].gain=cupPoints[place];table[id].total+=cupPoints[place];
   });
 }
 return table.sort((a,b)=>b.total-a.total||b.gain-a.gain);
}
function scoreRound(){
 // 玩家过线时锁定本站。已经过线的按插值时间排位，未过线的按赛道进度排位。
 const order=cars.slice().sort((a,b)=>{
   if(a.finish&&b.finish)return a.finish-b.finish;
   return a.finish?-1:b.finish?1:b.d-a.d;
 }).map(c=>c.id);
 const [paint,flame]=custom[selected];
 cup.rounds.push({order,time:hero.finish,car:selected,paint,flame,number:numbers[selected]});
 saveCup();
}
function showSeries(size){
 boardSize=size;
 const panel=$('series'),series=seasons.get(size)||newSeason(size);
 const n=series.rounds.length,last=series.rounds[n-1],done=completeCup(series);
 const table=standings(series),place=table.findIndex(row=>!row.id)+1;
 const next=courses[done?newSeason(size).start:stageIndex(series,n)];
 $('miniCup').setAttribute('aria-pressed',String(size===3));
 $('worldCup').setAttribute('aria-pressed',String(size===6));
 $('cupTitle').textContent=done?'赛季结束 · 总排名第 '+place+' 名':
   n?'第 '+n+' 站完成 · 总排名第 '+place+' 名':'第 1 站 · '+next.name;
 $('cupInfo').textContent=levels[series.level??1]+' · '+(last?
   courses[stageIndex(series,n-1)].name+' · 第 '+(last.order.indexOf(0)+1)+' 名 · '+fmt(last.time):
   fleet[selected].name+' · 标准圈数 · 动态天气 · 每站保存');
 if(cup===series&&drive.payout)$('cupInfo').append(rewardLine());
 $('cupRoute').replaceChildren(...Array.from({length:size},(_,i)=>{
   const node=document.createElement('span');
   node.textContent=(i<n?'✓ ':two(i+1)+' ')+courses[stageIndex(series,i)].name;
   node.className=i<n?'done':i===n?'upcoming':'';
   return node;
 }));
 $('scores').replaceChildren(...table.map(({id,total,gain},i)=>{
   const row=document.createElement('tr'),driver=drivers[id];
   if(!id)row.classList.add('player');
   if(!i&&n)row.classList.add('leader');
   for(const text of [n?two(i+1):'–',driver.name,id?driver.style:setups[last?.car??selected].role,n?'+'+gain:'–',total]){
     const td=document.createElement('td');td.textContent=text;row.append(td);
   }
   return row;
 }));
 const storage=temporary.has(size)?'仅本页保存，刷新会丢失进度。':n?'本届成绩已保存。':'';
 $('cupNote').textContent=storage+'各名次得 '+cupPoints.join(' / ')+' 分。你冲线时锁定排名，同分看最近一站。';
 $('cupRace').textContent=(done?'新一届':n?'下一站':'开始比赛')+' · '+next.name;
 panel.classList.toggle('award',done);
 $('winner').hidden=!done;prizeView=null;
 app.classList.toggle('celebrating',done);
 if(!panel.open)panel.showModal();
 if(done){
   const id=table[0].id,model=gridModel(id,last.car);
   $('champion').textContent='总冠军 · '+drivers[id].name+' / '+fleet[model].name;
   const number=!id&&validIndex(last.number,decalNumbers)?last.number:model;
   prizeView={model,number,pair:id?[0,0]:[last.paint,last.flame],mode:0,pitch:.32,zoom:1.04,
     start:seconds,box:gameBox($('prizeCar'))};
 }
 panel.scrollTop=$('board').scrollTop=0;
 announce($('cupTitle').textContent);dirty=true;
}
function leaveSeries(){
 $('series').close();app.classList.remove('celebrating');prizeView=null;dirty=true;
 if(cup)home();
 $('cupButton').focus({preventScroll:true});
}
function startRound(){
 const saved=seasons.get(boardSize);
 if(!cup){returnCourse=courseIndex;returnGenerated=course.code?course:null}
 $('series').close();app.classList.remove('celebrating');prizeView=null;
 cup=saved&&!completeCup(saved)?saved:newSeason(boardSize);
 if(!cup.rounds.length)saveCup();
 const index=stageIndex(cup,cup.rounds.length);
 if(course.code||index!==courseIndex)loadCourse(index);
 start();
}
$('cupButton').onclick=()=>{release();showSeries(boardSize)};
$('miniCup').onclick=()=>showSeries(3);
$('worldCup').onclick=()=>showSeries(6);
$('cupRace').onclick=startRound;
$('cupQuit').onclick=leaveSeries;
$('series').addEventListener('cancel',e=>{e.preventDefault();leaveSeries()});
function showStats(rows){
 const el=$('stats');el.replaceChildren();
 for(const [key,val,diff] of rows){
   const line=document.createElement('div'),b=document.createElement('strong');
   line.className='row';b.textContent=val;line.append(key);
   if(Number.isFinite(diff)){
     const delta=document.createElement('span');delta.className='delta';
     delta.textContent=(diff>0?'+':'')+diff.toFixed(3);
     delta.style.color=diff<0?acid:diff>0?'#ffb373':dim;
     line.append(delta);
   }
   line.append(b);el.append(line);
 }
}
// DIALOG
function pause(){
 if(phase!=='race'&&phase!=='count')return;
 previous=phase;phase='paused';release();synth.update(0,false,0,false);
 $('advance').hidden=true;
 $('caption').textContent=course.name+' · '+weatherName(weather.id)+' · '+(course.open?'单程穿越':checkpointRun?'检查点续时':pursuit?'追击赛':elimination?'末位淘汰赛':dailyRun?'每日挑战':trial?'单圈计时 · '+(activeTrialRule===TRIAL_RULE_V1?'经典规则':'新规则'):levels[raceLevel()]+' · '+raceLabel());$('result').textContent='比赛已暂停';
 $('resume').hidden=false;$('again').className='secondary';$('again').textContent=trial?'重新计时':'重新比赛';
 showStats([checkpointRun?['剩余时间',checkpointRun.remaining.toFixed(1)+' 秒']:trial?['计时最佳',trialBest?fmt(trialBest.time):'首次计时']:['当前排名',rank+' / '+(pursuit?2:elimination?elimination.active.size:6)],['已行驶',(hero.d/1000).toFixed(2)+' km'],['比赛用时',fmt(elapsed)]]);
 controls();$('panel').showModal();
}
function resume(){
 if(phase!=='paused')return;
 $('panel').close();release();phase=previous;lastTime=performance.now();
 synth.cue('click');controls();
}
// 按距离而非累计时间比较同一段；只报告最大正失时，不推断驾驶原因。
function trialLossWindow(current,reference,step){
 if(!Array.isArray(current)||!Array.isArray(reference)||current.length!==reference.length||!Number.isFinite(step)||step<=0||120%step!==0)return null;
 const width=120/step;if(current.length<=width)return null;
 for(const samples of [current,reference])for(let i=0;i<samples.length;i++){
   const t=samples[i]?.[0];if(!Number.isSafeInteger(t)||t<0||(i===0&&t!==0)||(i>0&&t<=samples[i-1][0]))return null;
 }
 let best=null;
 for(let i=0;i+width<current.length;i++){
   const j=i+width,lossMs=(current[j][0]-current[i][0])-(reference[j][0]-reference[i][0]);
   if(lossMs>0&&(!best||lossMs>best.lossMs))best={start:i*step,end:j*step,lossMs};
 }
 return best;
}
// E1 TRIAL RECAP END
function timeTrialResult(){
 const old=trialBest,record=!old||hero.finish<old.time;
 if(record){
   trialBest={time:hero.finish,samples:trace};
   saveBest(trialKey(activeTrialRule),trialBest);showTrialTime();
 }
 $('caption').textContent=course.name+' · '+weatherName(weather.mode)+' · 单圈计时 · '+(activeTrialRule===TRIAL_RULE_V1?'经典规则':'新规则');
 const diff=old?(Math.round(hero.finish*1000)-Math.round(old.time*1000))/1000:0;
 $('result').textContent=!old?'首圈完成 · 影子已保存':diff===0?'与最佳持平':
   (record?'新纪录 · 快 ':'比最佳慢 ')+abs(diff).toFixed(3)+' 秒';
 const rows=[['本圈用时',fmt(hero.finish)],['计时最佳',fmt(trialBest.time)],['漂移距离',Math.round(drift.total)+' m']];
 // 三段共享相同的距离边界，比较各段用时而非累计差值。
 for(let i=0;i<3;i++){
   const a=Math.round(i*(trace.length-1)/3),b=Math.round((i+1)*(trace.length-1)/3);
   const duration=s=>s[b][0]-s[a][0],ms=duration(trace);
   rows.push(['第 '+(i+1)+' 段',fmt(ms/1000),old?(ms-duration(old.samples))/1000:null]);
 }
 showStats(rows);
 if(old&&!record&&trace.length>120/sampleStep){
   const loss=trialLossWindow(trace,old.samples,sampleStep);
   if(loss){
     const note=document.createElement('p');note.className='raceRecap';
     note.textContent='本圈失时最多：'+loss.start+'–'+loss.end+' m · 比最佳慢 '+(loss.lossMs/1000).toFixed(3)+' 秒';
     $('stats').append(note);
   }
 }
 $('advance').hidden=true;$('again').textContent='再跑一圈';$('again').className='primary';
 if(dailyRun&&course.code===dailyRun.mapCode){
   $('caption').textContent=course.name+' · '+weatherName(weather.mode)+' · 每日挑战';
   $('again').textContent='返回挑战榜';
   dailyRun.callback({mapCode:course.code,timeMs:Math.round(hero.finish*1000),samples:trace.map(r=>r.slice())});
 }
}
function raceResult(){
 const bestLap=min(...lapTimes),record=pb===0||hero.finish<pb;
 pb=record?hero.finish:pb;lapRecord=lapRecord?min(lapRecord,bestLap):bestLap;
 saveBest(recordKey(),{pb,lap:lapRecord});
 $('caption').textContent=levels[raceLevel()]+' · '+raceLabel()+' · '+course.name+' · '+weatherName(weather.mode)+(record?' · 新纪录':'');
 $('result').textContent=rank===1?'冠军 · 第 1 名':'冲线 · 第 '+rank+' 名';
 $('again').textContent='再跑一场';$('again').className='secondary';
 $('advance').hidden=false;
 $('advance').textContent=courseIndex===courses.length-1?'回到首关 · '+courses[0].name:'下一关 · '+courses[courseIndex+1].name;
 showStats([['总用时',fmt(hero.finish)],['个人最佳',fmt(pb)],['漂移距离',Math.round(drift.total)+' m']]);
 const laps=document.createElement('div'),recap=document.createElement('div');
 laps.className='lapGrid';recap.className='raceRecap';
 lapTimes.forEach((v,i)=>{
   const cell=document.createElement('span'),number=document.createElement('b');
   number.textContent=i+1;cell.append(number,fmt(v));
   if(v===bestLap)cell.className='fastest';
   cell.setAttribute('aria-label','第 '+(i+1)+' 圈 '+fmt(v)+(v===bestLap?' 最快':''));
   laps.append(cell);
 });
 recap.textContent='完美漂移 '+drive.perfect+'  ·  最佳连击 ×'+drive.best+'  ·  超频 '+drive.uses+' 次';
 $('stats').append(laps,recap);
}
function eliminationResult(){
 const result=elimination.result;
 $('caption').textContent=course.name+' · 末位淘汰赛';
 $('result').textContent=result.reason==='win'?'获胜 · 第 1 名':'已淘汰 · 第 '+result.position+' 名';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function descentResult(){
 descentSession.result={won:rank===1,position:rank,time:hero.finish,distance:L};
 $('caption').textContent=course.name+' · 单程穿越';
 $('result').textContent='完成 · 第 '+rank+' 名';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(hero.finish)],['行驶距离',(L/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function pursuitResult(){
 const result=pursuit.result;
 $('caption').textContent=course.name+' · 追击赛';
 $('result').textContent=result.reason==='won'?'追击成功':result.reason==='lost'?'未追上对手':'平局 · 再试一次';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 showStats([['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km'],['说明','本局不计生涯奖励']]);
}
function checkpointResult(){
 const result=checkpointRun.result;
 $('caption').textContent=course.name+' · 检查点续时';
 $('result').textContent=result.won?'挑战完成':'时间耗尽';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 const rows=[['本局用时',fmt(result.time)],['已行驶',(result.distance/1000).toFixed(2)+' km']];
 if(!result.won)rows.push(['下一目标',(checkpointRun.next<checkpointRun.points.length?'检查点':'终点')+' · '+Math.ceil(Math.max(0,result.nextTarget-result.distance))+' m']);
 rows.push(['说明','本局不计生涯奖励']);showStats(rows);
}
function rewardLine(){
 const line=document.createElement('span');
 line.className='prizeLine';line.textContent=drive.payout;
 return line;
}
function chapterResult(){
 const stage=chapterStages.find(s=>s.id===chapterRun.id),result=elimination?.result||checkpointRun?.result||pursuit?.result;
 const time=result?.time||hero.finish,stars=chapterStars(stage.id,{
   finished:result?result.reason==='finished'||result.won===true:!!hero.finish,won:result?.won,
   rank,link:chapterRun.linkDone,best:drive.best,perfect:drive.perfect,impacts:drive.impacts,remaining:checkpointRun?.remaining||0
 });
 const saved=stars?commitChapterProgress(stage.id,stars,Math.max(1,Math.round(time*1000)),stage.reward):null;
 chapterRun.outcome={stars,time};
 $('caption').textContent=stage.chapter+' · '+stage.name;
 $('result').textContent=stars?'任务完成 · '+stars+' 星':'任务未达成';
 $('again').textContent='再试一次';$('again').className='primary';$('advance').hidden=true;
 const rows=[['本局用时',fmt(time)],['本局评价',stars?'★'.repeat(stars):'未达成']];
 if(saved?.saved){
   rows.push(['历史最高','★'.repeat(saved.progress.stages[stage.id].stars)]);
   rows.push(['称号「'+stage.name+'」',saved.granted?'已获得':'此前已获得']);
 }else if(stars)rows.push(['存档','保存失败，请检查本地存储后重试']);
 rows.push(['说明','章节任务不计入常规竞速奖励']);showStats(rows);
}
function finish(){
 if(phase==='finish')return;
 phase='finish';release();synth.update(0,false,0,false);
 $('resume').hidden=true;
 if(chapterRun){chapterResult();announce($('result').textContent);controls();if(elimination||reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(elimination){eliminationResult();announce($('result').textContent);controls();$('panel').showModal();return}
 if(checkpointRun){checkpointResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(pursuit){pursuitResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(course.open){descentResult();announce($('result').textContent);controls();if(reduced.matches)$('panel').showModal();else{finishProgress=0;$('skipFinish').hidden=false}return}
 if(course.code)rememberRoute(course.code);
 const newRecord=!cup&&(trial?trialBest&&hero.finish<trialBest.time:pb&&hero.finish<pb);
 if(cup)scoreRound();else if(trial)timeTrialResult();else raceResult();
 if(course.code){
   $('advance').hidden=false;$('advance').textContent='换一张随机赛道';
   $('advance').className=dailyRun?'secondary':'primary';
   $('again').className=dailyRun?'primary':'secondary';
 }else{
   $('advance').className='primary';
 }
 const levelBefore=driverLevel();
 drive.payout=rewardRace();
 if(!cup)$('caption').append(rewardLine());
 const won=cup&&completeCup(cup)?standings(cup)[0].id===0:rank===1;
 const victory=!trial&&won;
 synth.cue(victory?'victory':'finish');
 if(newRecord||driverLevel()>levelBefore)synth.cue(newRecord?'record':'unlock',victory?1.36:.86);
 announce(cup?'本站第 '+rank+' 名':$('result').textContent);controls();
 if(trial||reduced.matches){
   if(cup)showSeries(cup.size);else $('panel').showModal();
   return;
 }
 finishProgress=0;$('skipFinish').hidden=false;
}
function showPodium(){
 $('skipFinish').hidden=true;finishProgress=1;
 if(cup)showSeries(cup.size);else if(!$('panel').open)$('panel').showModal();
 dirty=true;
}
$('skipFinish').onclick=showPodium;
function changeView(){
 view=1-view;dirty=true;
 $('view').setAttribute('aria-pressed',String(!!view));announce(view?'车头视角':'跟车视角');
}
$('prev').onclick=()=>choose(-1);$('next').onclick=()=>choose(1);
$('advance').onclick=()=>{
 if(course.code){home();shuffleRoute();return}
 loadCourse(courseIndex+1);start();
};
$('start').onclick=()=>start();$('trial').onclick=()=>start(true);
let forestPreviewReady=false;
$('moreModes').onclick=()=>{
 if(phase!=='home')return;
 if(!forestPreviewReady){
   const points=makeOpenTrack(forestCourse.knots),outline=mapRoute(points,true),end=outline[outline.length-1];
   drawRoute($('forestPreview'),$('forestOrigin'),outline,true);
   $('forestFinish').setAttribute('cx',end[0]*100);$('forestFinish').setAttribute('cy',end[1]*100);
   $('descentDetails').textContent='雾岭森林 · '+((points.length-1)/1000).toFixed(2)+' km · 约 1 分钟';forestPreviewReady=true;
 }
 $('modes').showModal();
};
$('modesClose').onclick=()=>$('modes').close();
$('eliminationStart').onclick=()=>{if(phase!=='home')return;$('modes').close();loadCourse(0);start(false,null,TRIAL_RULE_V1,'elimination')};
$('descentStart').onclick=()=>{if(phase!=='home')return;descentReturn={index:courseIndex,generated:course.code?course:null};$('modes').close();loadCourse(0,forestCourse);start(false,null,TRIAL_RULE_V1,'descent')};
$('pursuitStart').onclick=()=>{if(phase!=='home')return;const old=course,climate=old.code?selections.get(old.id):undefined;descentReturn={index:courseIndex,generated:old.code?old:null};$('modes').close();loadCourse(0);if(old.code&&climate!==undefined)selections.set(old.id,climate);start(false,null,TRIAL_RULE_V1,'pursuit')};
$('checkpointStart').onclick=()=>{if(phase!=='home')return;const old=course,climate=old.code?selections.get(old.id):undefined;descentReturn={index:courseIndex,generated:old.code?old:null};$('modes').close();loadCourse(0);if(old.code&&climate!==undefined)selections.set(old.id,climate);start(false,null,TRIAL_RULE_V1,'checkpoint')};
$('legacyTrial').onclick=()=>{if(phase==='home')start(true,null,TRIAL_RULE_V1)};
$('again').onclick=()=>{
 // 暂停重开仍是同一次未提交的挑战。完成后回榜，下一次开赛需重新领取凭证。
 if(phase==='finish'&&dailyRun){home();$('dailyButton').click();return}
 start(trial,dailyRun,activeTrialRule,course.open?'descent':checkpointRun?'checkpoint':pursuit?'pursuit':elimination?'elimination':'race');
};
$('resume').onclick=resume;
$('exit').onclick=home;$('view').onclick=changeView;
$('pause').onclick=pause;$('help').onclick=()=>$('guide').showModal();
$('understood').onclick=()=>$('guide').close();
// 音量偏好与成绩分开保存。恢复网页时等一次真实操作再请求播放。
const soundKey='nightshift-mix-v1',mixPrefs=readBest(soundKey);
const defaultMix=synth.volumes.slice();
function saveMix(){
 saveBest(soundKey,{on:activeAudio,volumes:synth.volumes.slice()});
}
function soundLabel(){
 $('sound').setAttribute('aria-pressed',String(activeAudio));
 $('sound').title=$('sound').ariaLabel=activeAudio?'关闭声音':'开启声音';
 $('mixMute').textContent=activeAudio?'静音':'开启声音';
 $('mixMute').setAttribute('aria-pressed',String(activeAudio));
}
function switchAudio(){
 activeAudio=synth.enable(!activeAudio);
 synth.cue('click');soundLabel();saveMix();
}
const sliders=['总音量','背景音乐','赛车音效','环境音效','界面音效'].map((name,i)=>{
 const row=document.createElement('label'),slider=document.createElement('input'),value=document.createElement('output');
 slider.type='range';slider.min=0;slider.max=100;
 slider.setAttribute('aria-label',name);
 const stored=mixPrefs?.volumes?.[i];
 slider.value=Number.isInteger(stored)?clamp(stored,0,100):defaultMix[i];
 function apply(){
   synth.level(i,slider.valueAsNumber);
   value.textContent=slider.value+'%';
 }
 apply();
 slider.oninput=()=>{apply();saveMix()};
 slider.onchange=()=>synth.cue('click');
 // 部分内核仍按物理横轴识别滑块拖动。内部旋转时用游戏坐标补上触摸拖动。
 slider.onpointermove=e=>{
   if(!rotation||e.pointerType!=='touch'||!e.buttons)return;
   const box=gameBox(slider),x=gamePoint(e.clientX,e.clientY).x;
   const percent=Math.round(100*clamp((x-box.left)/box.width));
   if(slider.valueAsNumber===percent)return;
   slider.value=percent;slider.oninput();
 };
 row.append(name,slider,value);$('mixLevels').append(row);
 return slider;
});
$('mixReset').onclick=()=>{
 sliders.forEach((slider,i)=>{slider.value=defaultMix[i];slider.oninput()});
 synth.cue('click');
};
$('sound').onclick=$('mixMute').onclick=switchAudio;
$('guideMix').onclick=$('pauseMix').onclick=()=>$('mixer').showModal();
$('mixClose').onclick=()=>$('mixer').close();
activeAudio=mixPrefs?.on===true;soundLabel();
function wakeSound(e){
 if(!activeAudio||e.target.closest?.('#sound,#mixMute'))return;
 synth.enable(true);
}
document.addEventListener('pointerup',wakeSound,true);
document.addEventListener('keydown',wakeSound,true);
$('panel').addEventListener('cancel',ev=>{ev.preventDefault();if(phase==='paused')resume();else home()});
const bind={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyS:'brake',ArrowDown:'brake',Space:'nitro',ShiftLeft:'nitro',ShiftRight:'nitro'};
document.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.altKey||e.metaKey||$('daily').open||$('mixer').open||$('guide').open||$('series').open||$('career').open||$('routes').open)return;
 const k=e.code;
 if(phase==='garage'){
   if(k==='Escape'){e.preventDefault();closeGarage(false)}
   else if(k==='ArrowLeft'||k==='ArrowRight'){
     e.preventDefault();const sign=k==='ArrowLeft'?-1:1;
     if(e.target===$('turntable'))orbit(sign*.15,0);else if(!e.repeat)chooseCar(garageView.model+sign);
   }else if(k==='ArrowUp'||k==='ArrowDown'){
     e.preventDefault();orbit(0,k==='ArrowUp'?.095:-.095);
   }
   return;
 }
 if(phase==='home'){
   if((k==='ArrowLeft'||k==='ArrowRight')&&!e.repeat){
     e.preventDefault();choose(k==='ArrowLeft'?-1:1);
   }
   if((k==='Enter'||k==='Space')&&!e.repeat&&!e.target.closest('button')){e.preventDefault();start()}
   return;
 }
 if(phase==='paused'){
   if(k==='KeyP'&&!e.repeat){e.preventDefault();resume()}
   return;
 }
 if(phase==='finish'){
   if(!$('skipFinish').hidden&&['Escape','Enter','Space'].includes(k)){
     e.preventDefault();if(!e.repeat)showPodium();
   }
   return;
 }
 const action=bind[k];
 if(action){
   e.preventDefault();
   if(!e.repeat){steerTap(action);if(action==='brake')brakePress();if(action==='nitro')nitroPress()}
   downCodes.add(k);keys.add(action);
 }else if(!e.repeat&&(k==='Escape'||k==='KeyP')){
   e.preventDefault();pause();
 }else if(!e.repeat&&k==='KeyC')changeView();
});
document.addEventListener('keyup',e=>{
 const wasDown=downCodes.delete(e.code);
 const action=bind[e.code];
 if(action&&![...downCodes].some(code=>bind[code]===action))keys.delete(action);
 if(wasDown&&(action==='left'||action==='right'))steerRelease(action);
});
// 首页单指横滑选关。按钮保留原生点击，避免滑动结束又切换一关。
let swipe=null;
app.addEventListener('pointerdown',ev=>{
 if(phase==='home'&&ev.isPrimary&&!ev.target.closest('button,dialog')){
   swipe={id:ev.pointerId,...gamePoint(ev.clientX,ev.clientY)};
   app.setPointerCapture(ev.pointerId);
 }
});
app.addEventListener('pointerup',ev=>{
 if(swipe?.id!==ev.pointerId)return;
 const pos=gamePoint(ev.clientX,ev.clientY),dx=pos.x-swipe.x,dy=pos.y-swipe.y;
 swipe=null;
 if(abs(dx)>44&&abs(dx)>abs(dy)*1.4)choose(dx<0?1:-1);
});
app.addEventListener('pointercancel',()=>{swipe=null});
// 每根手指独立捕获。左拇指可跨过中线直接换向，右拇指可同时按住氮气。
function hold(id,action){
 const before=held.get(id);
 if(before===action)return;
 if(action==='brake')brakePress();
 if(action==='nitro')nitroPress();
 if(action)held.set(id,action);else held.delete(id);
 if(before==='left'||before==='right'||action==='left'||action==='right')steeringLightsDirty=true;
 if(before&&before!=='neutral')$(before).classList.toggle('lit',[...held.values()].includes(before));
 if(action){steerTap(action);$(action).classList.add('lit')}
}
for(const id of ['left','right','brake','nitro']){
 const button=$(id);
 button.addEventListener('pointerdown',ev=>{
   if(ev.button!==0)return;
   ev.preventDefault();button.setPointerCapture(ev.pointerId);hold(ev.pointerId,id);
   if((id==='left'||id==='right')&&drive?.neutralEnabled)steeringPointers.set(ev.pointerId,{zone:false,within:false,neutral:false,analog:false,strength:1,ticks:0});
 });
 if(id==='left'||id==='right')button.addEventListener('pointermove',ev=>{
   if(!held.has(ev.pointerId))return;
   const box=gameBox($('steering')),dx=gamePoint(ev.clientX,ev.clientY).x-box.left-box.width/2;
   const pointer=steeringPointers.get(ev.pointerId),distance=abs(dx);
   if(!pointer){if(distance>4)hold(ev.pointerId,dx<0?'left':'right');return}
   if(distance<=4){pointer.zone=true;pointer.within=true;return}
   pointer.within=false;pointer.ticks=0;
   // 进入中线后采用更大的退出阈值，避免边缘抖动反复切换。
   if(distance>(pointer.zone?8:4)){
     const action=dx<0?'left':'right',changed=held.get(ev.pointerId)!==action;
     pointer.zone=false;pointer.neutral=false;
     if(pointer.analog)pointer.strength=clamp(distance/max(1,box.width/2));
     hold(ev.pointerId,action);
     // 滑动改变方向不应再次产生满舵的点按补偿。
     if(pointer.analog&&changed)tapLeft=0;
     if(pointer.analog)steeringLightsDirty=true;
   }else if(pointer.analog&&!pointer.neutral){
     pointer.strength=clamp(distance/max(1,box.width/2));steeringLightsDirty=true;
   }
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,ev=>{
   if(!held.has(ev.pointerId))return;
   if(type!=='pointerup'){
     if(drive){drive.exitRelease=null;drive.exitResult=null}
     if(drift?.brakeTicks)endDrift(false);
     if(id==='left'||id==='right'){tapLeft=0;if(drive){drive.link=null;drive.pendingLinkReward=null}}
   }
   const action=held.get(ev.pointerId);
   steeringPointers.delete(ev.pointerId);hold(ev.pointerId,null);
   if(type==='pointerup'&&(action==='left'||action==='right'))steerRelease(action);
 });
}
window.addEventListener('blur',()=>{release();pause()});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){release();pause()}
 synth.sync();lastTime=0;dirty=true;
});
window.addEventListener('resize',layoutChanged);
// 仅输入控件、分享文本框与地图码允许系统文字选择/长按菜单，其余区域一律禁止。
// 微信等移动浏览器长按文字会弹出“搜一搜/翻译”气泡，遮挡驾驶按键，需全局拦截。
const maySelectText=e=>!!(e.target&&e.target.closest&&e.target.closest('input,textarea,#bookCode,#routeCard em'));
// iOS 的手势事件独立于指针事件，禁止页面捏合时仍能用两指看车。
for(const name of ['gesturestart','gesturechange','dblclick']){
 app.addEventListener(name,e=>{
   if(!maySelectText(e)&&e.cancelable)e.preventDefault();
 },{passive:false});
}
// selectstart 与 contextmenu 是移动浏览器文字选择气泡的两条触发路径，均需拦截。
for(const name of ['selectstart','contextmenu']){
 document.addEventListener(name,e=>{
   if(!maySelectText(e)&&e.cancelable)e.preventDefault();
 },{passive:false});
}
// 微信 X5/WKWebView 内核无视 -webkit-touch-callout 与 user-select，长按仍弹“搜一搜/翻译”。
// 唯一可靠路径是在 touchstart 阶段阻止系统手势。不能全局 preventDefault（会让依赖 click 的
// 工具栏按钮失效）：驾驶键用 pointerdown（先于 touchstart 派发），拦截不影响漂移；
// 比赛中画布/HUD 空白处也无 click 需求，一并拦截。输入控件、地图码与弹窗保留系统长按复制。
app.addEventListener('touchstart',e=>{
 const t=e.target;
 if(!t||!t.closest||maySelectText(e))return;
 const driving=!!t.closest('#touch');
 const racing=phase==='count'||phase==='race';
 const bareCanvas=racing&&t.closest('#app')&&!t.closest('button,dialog,input,textarea');
 if((driving||bareCanvas)&&e.cancelable)e.preventDefault();
},{passive:false});
function update(dt){
 const frameStep=1/120;
 if(phase==='count'){
   const digit=Math.ceil(timeLeft);timeLeft-=dt;
   if(timeLeft<=0){phase='race';synth.cue('go');announce('出发');dt=-timeLeft}
   else if(digit!==Math.ceil(timeLeft))synth.cue('tick');
 }
 if(phase!=='race')return;
 acc+=dt;
 while(acc>=frameStep&&!hero.finish&&!elimination?.result&&!pursuit?.result&&!checkpointRun?.result){simulate(frameStep);acc-=frameStep}
 if(steeringLightsDirty){
   for(const id of ['left','right']){
     const button=$(id),strength=steeringStrength(id);
     button.classList.toggle('lit',[...held.values()].includes(id));
     button.style.setProperty('--steer-level',`${strength*100}%`);
     button.style.setProperty('--steer-ink',strength>.55?'#061020':strength>.43?'#000000':'#ffffff');
   }
   steeringLightsDirty=false;
 }
 for(const event of events){if(event==='say')announce(msg);else synth.cue(event)}
 events.length=0;
 if(hero.finish||elimination?.result||pursuit?.result||checkpointRun?.result){finish();return}
 synth.update(hero.v/98,hero.boost||hero.power>0||drive.left>0,hero.steer,true,abs(drift.angle));
}
// 连续低帧优先降低倒影和远车细节，持续流畅后分级恢复，避免临界帧率反复切换。
let slowFrames=0,qualityTime=0,fastTime=0;
function loop(now){
 requestAnimationFrame(loop);
 if(document.hidden)return;
 const active=phase==='count'||phase==='race';
 const dt=lastTime?max(0,(now-lastTime)/1000):0;
 const shot=phase==='finish'&&finishProgress>=0&&finishProgress<1;
 if(!active&&!shot&&!dirty&&((phase!=='home'&&phase!=='garage'&&!prizeView)||reduced.matches||dt<1/30))return;
 lastTime=now;
 // 超频点火瞬间短暂放缓光效和镜头动画，比赛时钟和车辆仍按固定物理步长运行。
 const ignition=reduced.matches?0:clamp(1-(overdriveDuration-drive.left)/.35);
 seconds+=min(.1,dt)*(shot ? .16 : 1-.72*ignition);
 if(shot){
   finishProgress=clamp(finishProgress+dt/1.35);
   if(finishProgress===1||reduced.matches)showPodium();
 }
 if(phase==='home'||phase==='count')moveWeather(min(.1,dt));
 if(active){
   update(min(dt,.24));
   if(now-qualityTime>1800&&dt>0&&dt<.3){
     slowFrames=dt>.037?min(12,slowFrames+(dt>.1?3:1)):max(slowFrames-.35,0);
     fastTime=dt<.023?min(8,fastTime+dt):max(0,fastTime-dt*4);
     const next=slowFrames>=9?max(.55,scale3D*.79):fastTime>7?min(1,scale3D+.1):scale3D;
     if(next!==scale3D){
       scale3D=next;resize();qualityTime=now;slowFrames=fastTime=0;
     }
   }
 }
 render();telemetry();dirty=false;
}
reverse=readBest(flipKey)===true;screenLayout();
// 每日挑战桥接：仅暴露必要能力给独立的云模块脚本，保持离线核心不变。
let previewRoute=null;
window.OD={
  previewChallenge(mapCode,climate){
    if(!isDailyRouteCode(mapCode))throw new Error('bad map code');
    // 弹窗只生成路线数据，不切换首页地图；开赛时复用同一条路线。
    if(previewRoute?.code!==mapCode)previewRoute=generateCourse(parseInt(mapCode.slice(3),36));
    drawRoute($('dailyRoute'),$('dailyOrigin'),previewRoute.outline);
    $('dailyName').textContent=previewRoute.name;
    $('dailyCode').textContent=mapCode+' · '+(previewRoute.points.length/1000).toFixed(2)+' km';
    $('dailyMeta').textContent=[climates[climate]?.name,'单圈计时','取今日最快圈'].filter(Boolean).join(' · ');
    $('dailyPreview').hidden=false;
  },
  canPlayPublicGhost(mapCode,sharedGhost){
    return !!sharedGhost&&previewRoute?.code===mapCode&&validPublicGhost(sharedGhost.samples,sharedGhost.time_ms,previewRoute.points.length);
  },
  startChallenge(mapCode,climate,id,callback,sharedGhost=null){
    if(!isDailyRouteCode(mapCode)||phase!=='home'||previewRoute?.code!==mapCode)return false;
    if(sharedGhost&&!this.canPlayPublicGhost(mapCode,sharedGhost))return false;
    selectRoute(previewRoute);
    start(true,{mapCode,climate:climates[climate]?climate:null,id,callback});
    if(sharedGhost)publicRaceGhost={time:sharedGhost.time_ms/1000,samples:sharedGhost.samples};
    return true;
  },
  _afterChallenge(msg,id){
    if(phase!=='finish'||dailyRun?.id!==id)return;
    $('dailyStatus').hidden=false;
    $('dailyStatus').textContent=msg;
  }
};
loadCourse(0);resetRace();resize();controls();requestAnimationFrame(loop);
})();
