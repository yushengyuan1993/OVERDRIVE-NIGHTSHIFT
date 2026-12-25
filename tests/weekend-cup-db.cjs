// 临时回环 PostgreSQL；以合成赛题/成绩验证服务端时间与积分，不访问云库。
'use strict';
const assert=require('assert').strict,fs=require('fs'),os=require('os'),path=require('path');
const {execFileSync}=require('child_process');
const pg=require('/tmp/od-public-ghost-pg-test/node_modules/pg');
const root=path.join(__dirname,'..'),db=path.join(root,'docs/superpowers/database'),migration=path.join(db,'011_weekend_cup.sql');
assert(fs.existsSync(migration),'需要周末杯只读查询迁移');
const bin='/tmp/od-public-ghost-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'od-weekend-cup-'));let started=false;
const run=(name,args)=>execFileSync(path.join(bin,name),args,{stdio:'pipe'});
async function main(){
 run('initdb',['-D',dir,'--auth=trust','-U','postgres','--no-locale','-E','UTF8']);
 run('pg_ctl',['-D',dir,'-o',`-p 55628 -h 127.0.0.1 -k ${dir}`,'-l',path.join(dir,'server.log'),'start']);started=true;
 const c=new pg.Client({host:'127.0.0.1',port:55628,user:'postgres'});await c.connect();
 try{
  await c.query('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN');
  await c.query(fs.readFileSync(path.join(db,'001_tables_and_rls.sql'),'utf8'));
  await c.query(fs.readFileSync(migration,'utf8'));
  for(let i=0;i<3;i++)await c.query(`INSERT INTO challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at)
    VALUES(DATE '2026-12-25'+$1::integer,1,$2,'clear',1,(DATE '2026-12-25'+$1::integer)::timestamp AT TIME ZONE 'Asia/Shanghai',(DATE '2026-12-26'+$1::integer)::timestamp AT TIME ZONE 'Asia/Shanghai')`,[i,'R1-000000'+(i+1)]);
  const ids=(await c.query('SELECT id FROM challenges ORDER BY challenge_date')).rows.map(r=>r.id);
  const players=['PLAYER_A_0000000001','PLAYER_B_0000000002','PLAYER_C_0000000003'];
  for(const [day,index,ms] of [[0,0,30000],[0,1,30000],[0,2,31000],[1,0,40000],[1,1,45000],[1,2,30000]])
   await c.query('INSERT INTO daily_best(challenge_id,player_key,time_ms) VALUES($1,$2,$3)',[ids[day],players[index],ms]);
  async function snapshot(time,key=players[0]){return (await c.query('SELECT public.weekend_cup_snapshot($1::timestamptz,$2) AS data',[time,key])).rows[0].data}
  let data=await snapshot('2026-12-25T00:00:00+08:00');
  assert.equal(data.week_start,'2026-12-25');assert.equal(data.stages[0].status,'ongoing');assert.equal(data.stages[1].status,'scheduled');
  assert.deepEqual(data.leaderboard.map(x=>x.points),[10,10,6]);assert.equal(data.leaderboard[0].rank,1);assert.equal(data.leaderboard[1].rank,1);assert.equal(data.leaderboard[2].rank,3);
  assert(!JSON.stringify(data).includes(players[0]),'响应不能返回游客 key');
  data=await snapshot('2026-12-26T00:10:00+08:00');assert.equal(data.stages[0].status,'grace','旧提交在恰好 600 秒仍被接受');
  data=await snapshot('2026-12-26T00:10:01+08:00');assert.equal(data.stages[0].status,'complete');assert.equal(data.stages[1].status,'ongoing');
  assert.equal(data.mine.points,18);assert.equal(data.mine.completed,2);assert.equal(data.mine.rank,1);
  assert.equal(data.leaderboard[1].points,16);assert.equal(data.leaderboard[1].total_time_ms,61000,'总分相同时按完成站数、总时间比较');
  data=await snapshot('2026-12-28T00:10:01+08:00');assert.equal(data.status,'finished');assert.equal(data.week_start,'2026-12-25');
  data=await snapshot('2026-12-28T00:10:00+08:00');assert.equal(data.status,'grace','恰好宽限末秒仍可提交');
  for(let i=0;i<12;i++)await c.query('INSERT INTO daily_best(challenge_id,player_key,time_ms) VALUES($1,$2,$3)',[ids[0],'SYNTHETIC_PLAYER_'+String(i).padStart(4,'0'),40000+i]);
  data=await snapshot('2026-12-28T00:10:01+08:00','SYNTHETIC_PLAYER_0011');assert.equal(data.leaderboard.length,10);assert(data.mine.rank>10,'前十以外的本人名次依然可见');assert.equal(data.mine.completed,1);
  data=await snapshot('2026-12-28T00:10:01+08:00','NO_PLAYER_000000000');assert.equal(data.mine,null,'未参加者没有虚构成绩');
  data=await snapshot('2027-01-01T00:00:00+08:00');assert.equal(data.week_start,'2027-01-01');assert.equal(data.status,'incomplete','新年缺赛题不得伪装为正式赛事');
  assert.deepEqual(data.leaderboard,[]);assert.equal(data.mine,null,'缺赛题和空榜不虚构玩家');
  await c.query('UPDATE challenges SET version=2 WHERE id=$1',[ids[2]]);
  data=await snapshot('2026-12-28T00:10:01+08:00');assert.equal(data.status,'incomplete');assert.equal(data.stages[2].status,'missing');
  await c.query('UPDATE challenges SET version=1 WHERE id=$1',[ids[2]]);
  await c.query("UPDATE challenges SET end_at=end_at+interval '1 hour' WHERE id=$1",[ids[2]]);
  data=await snapshot('2026-12-28T00:10:01+08:00');assert.equal(data.status,'incomplete');assert.equal(data.stages[2].status,'invalid');
  assert.equal((await c.query("SELECT has_function_privilege('anon','public.weekend_cup_snapshot(timestamptz,text)','EXECUTE') AS p")).rows[0].p,false);
  assert.equal((await c.query("SELECT has_function_privilege('authenticated','public.weekend_cup_snapshot(timestamptz,text)','EXECUTE') AS p")).rows[0].p,false);
  assert.equal((await c.query("SELECT has_function_privilege('anon','public.get_weekend_cup(text)','EXECUTE') AS p")).rows[0].p,true);
  const before=(await c.query('SELECT count(*)::int AS n FROM daily_best')).rows[0].n;
  await c.query('SET ROLE anon');try{const r=await c.query('SELECT public.get_weekend_cup($1) AS data',[players[0]]);assert(r.rows[0].data);await assert.rejects(()=>c.query('SELECT public.weekend_cup_snapshot(now(),NULL)'),e=>e.code==='42501')}finally{await c.query('RESET ROLE')}
  assert.equal((await c.query('SELECT count(*)::int AS n FROM daily_best')).rows[0].n,before);
  await c.query(fs.readFileSync(path.join(db,'011_weekend_cup_rollback.sql'),'utf8'));
  assert.equal((await c.query("SELECT to_regprocedure('public.get_weekend_cup(text)') AS fn")).rows[0].fn,null);
  assert.equal((await c.query('SELECT count(*)::int AS n FROM daily_best')).rows[0].n,before,'回滚不得改动成绩');
  console.log('通过：北京时间跨周跨年、宽限边界、并列积分、缺失配置、隐私与权限');
 }finally{await c.end()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(started)try{run('pg_ctl',['-D',dir,'-m','immediate','stop'])}catch(e){console.error(e);process.exitCode=1}fs.rmSync(dir,{recursive:true,force:true})});
