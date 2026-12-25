// B2：独立路线的几何与比赛终点不得回绕或改变旧赛季站次。
const assert=require('assert').strict,fs=require('fs'),vm=require('vm');
const html=fs.readFileSync(require('path').join(__dirname,'../overdrive.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+1);assert(i>=0&&j>i,a);return html.slice(i,j)}
const setup=vm.runInNewContext([section('const PI=','// AUDIO AND MESH'),section('const courseCatalog=','// ENGINE'),`(function(){
 const available=typeof forestCourse!=='undefined';
 if(!available)return {available};
 setTrack(0,forestCourse);
 const start=at(0).p,finish=at(L).p,past=at(L+50).p,before=at(-50).p,buffer=typeof visualTrackAt==='function'?visualTrackAt(L+50).p:null;
 return {available,length:L,start,finish,past,before,buffer,preview:path2D,points:track.length,courses:courses.map(c=>c.id),turns:bends};
})()`].join('\n'));
assert(setup.available,'应有独立雾岭路线定义');
assert(setup.length>=4000&&setup.length<=5000,'首版比赛距离为 4–5 km');
assert.deepEqual([...setup.past],[...setup.finish],'终点之后不得回到起点');
assert.deepEqual([...setup.before],[...setup.start],'起点之前不得回到终点');
assert(setup.buffer&&Math.hypot(...setup.buffer.map((x,i)=>x-setup.finish[i]))>49,'终点镜头和路面应有向前延伸的缓冲段');
assert(Math.hypot(...setup.start.map((x,i)=>x-setup.finish[i]))>100,'起点终点位置不同');
assert.equal(setup.courses.join(','),'port,bay,ice,mesa,orbit,rift','旧图顺序不变');
assert(setup.preview.length>2,'预览包含路线');
const links=setup.turns.slice(0,-1).filter((a,i)=>{const b=setup.turns[i+1],gap=b.start-a.end;return a.start>=setup.length*.15&&b.end<=setup.length*.42&&a.dir===-b.dir&&gap>=0&&gap<=60});
assert(links.length>=2,'15%–42% 的松林段应包含两组满足 A1 间隔的反向弯');
console.log('通过：独立 4–5 km 单程、端点夹取与旧地图身份');
