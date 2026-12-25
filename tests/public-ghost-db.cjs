// 独立临时 PostgreSQL，仅使用合成账号和成绩；不连接托管云服务。
'use strict';
const assert=require('assert').strict,fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {execFileSync}=require('child_process');
let pg;try{pg=require('/tmp/od-friend-pg-test/node_modules/pg')}catch{pg=require('pg')}
const root=path.join(__dirname,'..'),db=path.join(root,'docs/superpowers/database');
const migration=path.join(db,'010_public_ghosts.sql');
assert(fs.existsSync(migration),'需要公开影子数据库迁移');
const bin='/tmp/od-friend-pg-test/node_modules/@embedded-postgres/darwin-x64/native/bin';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'od-public-ghost-'));
const port=55526,host='127.0.0.1';let started=false;
const run=(name,args)=>execFileSync(path.join(bin,name),args,{stdio:'pipe'});
const client=()=>new pg.Client({host,port,user:'postgres',database:'postgres'});
async function main(){
 run('initdb',['-D',dir,'--auth=trust','-U','postgres','--no-locale','-E','UTF8']);
 run('pg_ctl',['-D',dir,'-o',`-p ${port} -h ${host} -k ${dir}`,'-l',path.join(dir,'server.log'),'start']);started=true;
 const c=client();await c.connect();
 try{
  await c.query('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN');
  for(const f of ['001_tables_and_rls.sql','003_current_challenge.sql','002_rpc_functions.sql'])await c.query(fs.readFileSync(path.join(db,f),'utf8'));
  // 会话替身仅用于隔离授权测试，不声称验证线上账号实现。
  await c.query(`CREATE TABLE public.game_account(uid uuid PRIMARY KEY,account_no integer NOT NULL);
    CREATE FUNCTION public.resolve_session(text) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN $1='session-a' THEN '11111111-1111-4111-8111-111111111111'::uuid
                WHEN $1='session-b' THEN '22222222-2222-4222-8222-222222222222'::uuid ELSE NULL END $$;
    INSERT INTO public.game_account VALUES ('11111111-1111-4111-8111-111111111111',10007),('22222222-2222-4222-8222-222222222222',10008);`);
  await c.query(fs.readFileSync(migration,'utf8'));
  const cid=(await c.query("INSERT INTO challenges(challenge_date,version,map_code,climate,difficulty,start_at,end_at) VALUES ('2099-01-01',1,'R1-0000001','clear',1,now()-interval '1 hour',now()+interval '1 hour') RETURNING id")).rows[0].id;
  const player='TEST_PLAYER_123456789',samples=[[0,0,0,0],[100,1,2,3],[200,0,0,0]];
  async function entry(){return (await c.query('SELECT claim_entry($1,$2) AS v',[cid,player])).rows[0].v.token}
  async function submit(sid,token,s,session='session-a'){
   return (await c.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS v',[sid,token,cid,player,200,'R1-0000001',JSON.stringify(s),true,session,10007])).rows[0].v;
  }
  const id=crypto.randomUUID(),token=await entry();
  const first=await submit(id,token,samples);assert.equal(first.status,'accepted');assert.match(first.ghost.ref,/^[a-f0-9]{32}$/);
  const ref=first.ghost.ref;assert.equal((await submit(id,token,[[0,0,0,0],[200,1,1,1]])).ghost.ref,ref,'重试使用首次保存的轨迹与引用');
  const other=(await c.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,true,$8,$9) AS v',[id,token,cid,player,200,'R1-0000001',JSON.stringify(samples),'session-b',10008])).rows[0].v;
  assert.equal(other.ghost,null,'其他账号不能通过重复提交获取或认领该影子的引用');
  const publicResult=(await c.query('SELECT get_public_ghost($1) AS v',[ref])).rows[0].v;
  assert.equal(publicResult.valid,true);assert.deepEqual(publicResult.samples,samples);
  assert(!/player_key|submission_id|owner_uid|token/.test(JSON.stringify(publicResult)),'公开结果不得泄露身份及凭据');
  assert.equal((await c.query("SELECT revoke_public_ghost($1,'session-b') AS v",[ref])).rows[0].v.revoked,false);
  assert.equal((await c.query("SELECT revoke_public_ghost($1,'session-a') AS v",[ref])).rows[0].v.revoked,true);
  assert.equal((await c.query('SELECT get_public_ghost($1) AS v',[ref])).rows[0].v.valid,false);
  assert.equal((await submit(id,token,samples)).ghost,null,'撤销后重试不可重新公开');
  const bad=await submit(crypto.randomUUID(),await entry(),[[0,0,0,0],[0,0,0,0],[200,0,0,0]]);
  assert.equal(bad.status,'accepted');assert.equal(bad.ghost,null,'不可播放轨迹不影响普通成绩，不公开影子');
  for(const invalid of [null,{},[0,1],[[0,0,0,0],[200,0.5,0,0]],[[0,0,0,0],[199,0,0,0]],[[0,0,0,0],[200,851,0,0]]]){
   const valid=(await c.query('SELECT valid_public_ghost_samples($1::jsonb,200) AS v',[JSON.stringify(invalid)])).rows[0].v;
   assert.equal(valid,false,'无效轨迹应安全拒绝而非抛错或放行');
  }
  const oldid=crypto.randomUUID(),oldt=await entry();
  await c.query('SELECT submit_result($1,$2,$3,$4,$5,$6,$7)',[oldid,oldt,cid,player,200,'R1-0000001',JSON.stringify(samples)]);
  assert.equal((await submit(oldid,oldt,samples)).ghost,null,'历史成绩不能补充公开');
  const invalidToken=await entry(),invalidId=crypto.randomUUID();
  await assert.rejects(()=>submit(invalidId,invalidToken,samples,'bad-session'),/AUTH_REQUIRED/);
  await assert.rejects(()=>submit(invalidId,invalidToken,samples,'session-b'),/CONSENT_ACCOUNT_MISMATCH/);
  assert.equal((await c.query('SELECT count(*)::int AS n FROM submissions WHERE submission_id=$1',[invalidId])).rows[0].n,0,'无效会话不能创建成绩');
  await assert.rejects(()=>c.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,false,$8,$9)',[invalidId,invalidToken,cid,player,200,'R1-0000001',JSON.stringify(samples),'session-a',10007]),/CONSENT_REQUIRED/);
  const own=(await submit(invalidId,invalidToken,samples)).ghost.ref;
  const list=(await c.query("SELECT list_my_public_ghosts('session-a') AS v")).rows[0].v;
  assert(list.items.some(g=>g.ref===own));assert(!list.items.some(g=>g.ref===ref),'已撤销条目不能出现在有效列表');
  assert.equal((await c.query("SELECT list_my_public_ghosts('session-b') AS v")).rows[0].v.items.length,0);
  assert.equal((await c.query("SELECT revoke_public_ghost($1,'session-a') AS v",[ref])).rows[0].v.already_revoked,true);
  const sid=crypto.randomUUID(),tk=await entry(),workers=Array.from({length:6},client);
  await Promise.all(workers.map(w=>w.connect()));
  try{
   const calls=await Promise.all(workers.map(w=>w.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,true,$8,$9) AS v',[sid,tk,cid,player,200,'R1-0000001',JSON.stringify(samples),'session-a',10007])));
   const refs=calls.map(r=>r.rows[0].v.ghost.ref);assert.equal(new Set(refs).size,1,'并发重复提交只返回同一引用');
   assert.equal((await c.query('SELECT count(*)::int AS n FROM public_ghosts WHERE source_submission_id=$1',[sid])).rows[0].n,1);
  }finally{await Promise.all(workers.map(w=>w.end()))}
  // 旧、新接口使用相同 submission_id 和凭证竞争：旧路径获胜不得事后补建影子。
  for(let i=0;i<4;i++){
   const raceId=crypto.randomUUID(),raceToken=await entry(),otherToken=i>=2?await entry():raceToken,old=client(),fresh=client();
   await Promise.all([old.connect(),fresh.connect()]);
   try{
    const p=[raceId,raceToken,cid,player,200,'R1-0000001',JSON.stringify(samples)];
    const pNew=[raceId,otherToken,...p.slice(2)];
    const calls=i%2?[fresh.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,true,$8,$9) AS v',[...pNew,'session-a',10007]),old.query('SELECT submit_result($1,$2,$3,$4,$5,$6,$7) AS v',p)]:[old.query('SELECT submit_result($1,$2,$3,$4,$5,$6,$7) AS v',p),fresh.query('SELECT submit_result_with_ghost($1,$2,$3,$4,$5,$6,$7,true,$8,$9) AS v',[...pNew,'session-a',10007])];
    const values=(await Promise.all(calls)).map(r=>r.rows[0].v),newResult=values[i%2?0:1];
    const count=(await c.query('SELECT count(*)::int AS n FROM public_ghosts WHERE source_submission_id=$1',[raceId])).rows[0].n;
    assert.equal(count,newResult.ghost?1:0,'旧接口先提交时新接口不得事后公开');
    assert.equal((await c.query('SELECT count(*)::int AS n FROM submissions WHERE submission_id=$1',[raceId])).rows[0].n,1);
   }finally{await Promise.all([old.end(),fresh.end()])}
  }
  assert.equal((await c.query("SELECT has_table_privilege('anon','public.public_ghosts','SELECT') AS p")).rows[0].p,false);
  await c.query('SET ROLE anon');
  try{
   await assert.rejects(()=>c.query('SELECT * FROM public.public_ghosts'),e=>e.code==='42501');
   assert.equal((await c.query('SELECT get_public_ghost($1) AS v',[own])).rows[0].v.valid,true);
   await assert.rejects(()=>c.query("SELECT public_ghost_response($1,$2,'accepted',1)",[invalidId,'11111111-1111-4111-8111-111111111111']),e=>e.code==='42501');
  }finally{await c.query('RESET ROLE')}
  const before=(await c.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n;
  await c.query(fs.readFileSync(path.join(db,'010_public_ghosts_rollback.sql'),'utf8'));
  assert.equal((await c.query("SELECT to_regclass('public.public_ghosts') AS tbl")).rows[0].tbl,null);
  assert.equal((await c.query('SELECT count(*)::int AS n FROM submissions')).rows[0].n,before,'回滚不得删除旧成绩');
  assert.equal((await c.query("SELECT to_regprocedure('public.submit_result(uuid,text,bigint,text,integer,text,jsonb)') IS NOT NULL AS present")).rows[0].present,true);
  console.log('通过：隔离库授权发布、原轨迹重试、撤销、隐私、异常轨迹、旧成绩及权限');
 }finally{await c.end()}
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 if(started)try{run('pg_ctl',['-D',dir,'-m','immediate','stop'])}catch(e){console.error('临时数据库停止失败',e.message);process.exitCode=1}
 fs.rmSync(dir,{recursive:true,force:true});
});
