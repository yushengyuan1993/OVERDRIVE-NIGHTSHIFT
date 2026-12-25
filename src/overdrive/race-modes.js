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


