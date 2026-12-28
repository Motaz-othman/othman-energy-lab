import { expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { PostgresLedger } from '../../src/lib/bm/agents/postgres';
import { DEFAULT_CAPS, runAgent, type Admission, type RunInput, type ModelAdapter } from '../../src/lib/bm/ai/controller';

it('admits workflows atomically, maintains holds and counters on disk, and never redispatches',async()=>{
  const path=mkdtempSync(process.cwd()+'/.bm-ledger-');
  let db=new PGlite(path);
  try {
    await db.exec(readFileSync('db/bm/0001_bm_ai_ledger.sql','utf8'));
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(readFileSync('db/bm/0004_bm_admission.sql','utf8'));
    let ledger=new PostgresLedger(db);
    const inp:RunInput={role:'assistant',kind:'quick',user:{id:'owner',tier:'registered'},project:'p1',
      requestId:'same-req',model:'claude-haiku-5-5',system:'',task:'',documents:[],
      view:{revision:'r',entities:new Map(),rooms:new Map()},consent:true};
    let calls=0;
    const adapter:ModelAdapter={async call(){calls++;return {stop:'end',text:'done',usage:{input:200,output:20},toolCalls:[]}}};
    await db.exec('update bm_ai_settings set killed=false');
    expect((await runAgent(inp,adapter,ledger)).ok).toBe(false);
    expect(calls).toBe(0);
    await db.exec("update bm_ai_settings set verified_month=date_trunc('month', now() at time zone 'UTC')::date");
    const race=await Promise.all([runAgent(inp,adapter,ledger),runAgent(inp,adapter,ledger)]);
    expect(race.map(r=>r.ok).sort()).toEqual([false,true]);
    expect(calls).toBe(1);
    const reserve=(key:string,user='u',credits=0)=>ledger.reserve({key,user,project:'p',product:'building-model',
      maxUsd:.25,kind:'advanced',tier:'registered',credits} satisfies Admission,DEFAULT_CAPS);
    await db.exec('update bm_ai_settings set other_committed_usd=199.49');
    const all=await Promise.all(Array.from({length:8},(_,i)=>reserve('parallel'+i+'#0','u'+i)));
    expect(all.filter(a=>a.ok)).toHaveLength(2);
    await db.close();
    db=new PGlite(path); ledger=new PostgresLedger(db);
    expect(await reserve('restart#0')).toMatchObject({error:'product-month-cap'});
    expect((await runAgent(inp,adapter,ledger)).ok).toBe(false);
    expect(calls).toBe(1);
    await db.exec('update bm_ai_settings set other_committed_usd=0');
    expect((await reserve('credit#0','user',500)).ok).toBe(true);
    await ledger.settle('credit#0',.02);
    expect((await reserve('credit#1','user')).ok).toBe(true);
    expect(await reserve('credit2#0','user',1)).toMatchObject({error:'monthly-credits'});
    await db.exec("update bm_ai_reservations set created_at=created_at-interval '1 month' where user_id='user'");
    expect((await reserve('credit3#0','user',100)).ok).toBe(true);
    expect(await reserve('credit4#0','user')).toMatchObject({error:'busy'});
    await db.exec('update bm_ai_settings set day_usd=.01');
    expect(await reserve('newuser#0','other')).toMatchObject({error:'day-cap'});
    await db.exec('delete from bm_ai_settings');
    expect((await reserve('nothing#0')).ok).toBe(false);
  } finally {
    await db.close();
    rmSync(path,{recursive:true,force:true});
  }
},90000);
