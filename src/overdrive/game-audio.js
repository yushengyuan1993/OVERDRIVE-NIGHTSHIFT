// AUDIO AND MESH
const synth=(()=>{
  let ctx,master,noise,rig,channels,enabled=false,stage='',clock,step=0,next=0;
  const recent=new Map(),sources=new Set(),volumes=[80,40,80,60,60];
  const hz=n=>440*2**((n-69)/12);
  // 车型依次对应基频、转子倍频、两个波形与转子强度。车库试听和比赛共用。
  const engines=[
    [44,2.018,'triangle','sawtooth',.38],[56,2.97,'sawtooth','triangle',.49],
    [49,1.51,'triangle','square',.22],[32,1.025,'sawtooth','sawtooth',.35],
    [62,2.52,'sine','triangle',.64],[38,3.98,'triangle','sine',.58],
    [53,2.36,'triangle','sine',.42],[40,1.74,'triangle','sawtooth',.32]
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
    const core=ctx.createOscillator(),rotor=ctx.createOscillator(),subTone=ctx.createOscillator(),rush=ctx.createBufferSource();
    const [base,ratio,wave,rotorWave,level2]=engines[selected];
    core.type=wave;core.connect(body);
    rotor.type=rotorWave;rotor.connect(gain(body,level2));
    // 低频随负载变化，与主引擎共用车身滤波和音量通道。
    const sub=gain(body,0);subTone.type='sine';subTone.connect(sub);
    const echo=gain(bus,0);
    for(const delay of [.069,.141]){
      const tap=ctx.createDelay(.2);tap.delayTime.value=delay;
      pan.connect(tap);tap.connect(filter(echo,'lowpass',delay<.1?1800:950));
    }
    rush.buffer=noise;rush.loop=true;rush.connect(wind);
    const rain=gain(channels.world,0),gust=gain(channels.world,0),road=gain(channels.world,0),river=gain(channels.world,0);
    rush.connect(filter(rain,'highpass',2800));
    rush.connect(filter(gust,'bandpass',270,.6));
    rush.connect(filter(river,'bandpass',480,.45));
    // 轮胎纹理复用风噪源，不新增持续噪声声源。
    const tire=gain(channels.world,0),tireBand=filter(tire,'bandpass',1800,.8);
    rush.connect(tireBand);
    const bed=filter(road,'bandpass',520);
    rush.connect(bed);
    const other=ctx.createOscillator(),side=ctx.createStereoPanner(),near=gain(bus,0);
    other.type='triangle';other.connect(side);side.connect(near);
    for(const src of [core,rotor,subTone,rush,other])play(src,ctx.currentTime);
    rig={pan,level,air,body,wind,core,rotor,subTone,sub,tire,tireBand,rain,gust,base,ratio,echo,road,bed,other,near,side,river};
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
    set(rig.tireBand.frequency,(deck===2?2300:deck===3?1150:1750)+s*450);
    set(rig.tire.gain,clamp(slide)*s*.075*(1-weather.rain*.3));
    // 江风只在上海前段缓入缓出；隧道回声沿用 shelterAt 的连续包络。
    const shanghai=course.id==='shanghai-dawn',progress=hero.d/L;
    set(rig.river.gain,shanghai?clamp((.39-progress)/.08)*.065*(.45+s):0);
    const bridgeSeam=shanghai&&progress>.67?floor(hero.d/22):undefined;
    if(bridgeSeam!==undefined&&rig.bridgeSeam!==undefined&&bridgeSeam!==rig.bridgeSeam&&s>.24)
      note(channels.world,ctx.currentTime,'sine',145,75,.065,.035*s);
    rig.bridgeSeam=bridgeSeam;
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
    set(rig.subTone.frequency,f*.5);set(rig.sub.gain,.16+.08*s+.08*power);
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
      if(name==='click')note(bus,t,'noise',2500,.8,.045,.035,.002);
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
      note(bus,t,'noise',1250,.7,.24,.08,.012);
    }else if(name==='impact'){
      note(bus,t,'noise',980,.65,.28,.43,.002);
      note(bus,t,'sine',155,38,.31,.42,.002);
      note(bus,t,'noise',2600,1.1,.09,.11,.002);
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
