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
