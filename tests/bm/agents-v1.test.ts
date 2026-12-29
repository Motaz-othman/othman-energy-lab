import { describe, expect, it } from 'vitest';
import { SIMPLE } from './fixtures';
import { coordinate } from '../../src/lib/bm/coordinate';
import { readDxf } from '../../src/lib/bm/dxf';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { AgentWorkspace } from '../../src/lib/bm/agents/workflow';
import { MemoryLedger, runAgent, type RunInput } from '../../src/lib/bm/ai/controller';
import { GET, POST } from '../../api/bm-v1/ai';

const file='Ground floor.dxf';
const source=coordinate([readDxf(SIMPLE,file,file,{arcTol:.005,bytes:SIMPLE.length})]);
source.rooms.find(r=>r.number==='101')!.name='Unidentified';
source.rooms.find(r=>r.number==='101')!.clearHeight=2.7;
const answers={...emptyAnswers(),floors:{[file]:{elevation:0,floorToFloor:3.5}},below:'ground' as const,above:'exterior' as const};
const room=buildProject(source,answers).building.spaces.find(s=>s.number==='101')!.id;
function setup(rev='r1',canAccess=(u:{id:string},p:string)=>u.id==='owner' && p==='p1') {
  const ledger=new MemoryLedger();
  const context={owner:{id:'owner',tier:'registered' as const},project:'p1',revision:'r1',canAccess,source,answers,
    evidence:[{id:'A101',revision:rev,room,kind:'schedule' as const,sheet:'Private.dxf',entity:'H1',text:'Office'},
      {id:'A102',revision:'r1',room,kind:'section' as const,sheet:'X',entity:'H2',text:'Ceiling',clearHeight:2.7}]};
  return {ledger,context,w:new AgentWorkspace(context,ledger)};
}
describe('two fixture agents on imported geometry',()=>{
  it('discloses snippets, rechecks the schedule, previews, caches, approves and undoes',async()=>{
    const {w,ledger}=setup();
    expect((await w.onImport([room])).error).toBe('consent');
    expect(ledger.rows.size).toBe(0);
    expect(JSON.stringify(w.disclosure([room]))).not.toMatch(/Private|rings|vertices|\.dxf/);
    w.consent(true);
    const r=await w.onImport([room]);
    expect(r.previews).toHaveLength(1);
    expect(r.previews[0].evidence).toEqual(['A101']);
    expect(ledger.rows.size).toBe(4);
    expect((await w.onImport([room])).previews).toEqual(r.previews);
    expect(ledger.rows.size).toBe(4);
    const edit=await w.assistant(room,{clearHeight:2.6});
    expect(edit.previews[0].after.volume).toBeCloseTo(93.6*2.6);
    expect(w.inspect(room).quantity.airVolumeM3).toBeCloseTo(93.6*2.7);
    w.decide(r.previews[0].id,true);
    expect(()=>w.decide(edit.previews[0].id,true)).toThrow('stale');
    expect(w.model().building.spaces.find(s=>s.id===room)?.category).toBe('office');
    const next=await w.assistant(room,{clearHeight:2.6});
    next.previews[0].after.height=99;
    expect(w.decide(next.previews[0].id,true).quantity.airVolumeM3).toBeCloseTo(93.6*2.6);
    expect((await w.assistant(room,{clearHeight:2.8})).previews).toHaveLength(0);
    w.undo();
    expect(w.inspect(room).quantity.clearHeightM).toBe(2.7);
    expect(JSON.stringify(w.metrics())).not.toMatch(/Private|Unidentified|owner|office|2\.7"/);
  });
  it('finds exact, semantic and adjacent evidence and rejects conflicting revisions',async()=>{
    const {w}=setup('old');
    w.consent(true);
    expect(w.search('101')[0].room).toBe(room);
    expect(w.search('glazing').some(e=>e.kind==='opening')).toBe(true);
    expect(w.inspect(room).adjacent).toHaveLength(2);
    expect(w.search('',room).some(e=>e.room!==room)).toBe(true);
    expect(w.inspect(room).section).toBe('conflict');
    expect((await w.onImport([room])).error).toBe('insufficient-evidence');
  });
  it('flags missing openings and mismatched sections, preserves code-only quantities',async()=>{
    const {context,ledger}=setup();
    const w=new AgentWorkspace({...context,evidence:[{...context.evidence[0],expectedOpenings:12},
      {...context.evidence[1],clearHeight:3}]},ledger);
    expect(w.inspect(room)).toMatchObject({schedule:'missing opening',section:'height mismatch',provisional:true});
    w.consent(true);
    expect((await w.onImport([room])).reviews).toEqual([room]);
    expect((await w.assistant(room,{clearHeight:7})).previews).toEqual([]);
    expect(w.inspect(room).quantity.floorAreaM2).toBeCloseTo(93.6);
  });
  it('isolates owners, declines, revokes and deletes',async()=>{
    const {context,w,ledger}=setup();
    expect(()=>new AgentWorkspace({...context,project:'p2'},ledger)).toThrow('forbidden');
    expect(()=>new AgentWorkspace({...context,owner:{...context.owner,id:'other'}},ledger)).toThrow('forbidden');
    w.consent(true);
    const edit=await w.assistant(room,{clearHeight:2.6});
    expect(w.decide(edit.previews[0].id,false).quantity.clearHeightM).toBe(2.7);
    const pending=w.onImport([room]);
    w.consent(false);
    expect((await pending).previews).toEqual([]);
    w.delete();
    expect(()=>w.model()).toThrow('forbidden');
    expect(()=>w.metrics()).toThrow('forbidden');
  });
  it('keeps the HTTP gateway closed unless every server setting is present',async()=>{
    expect((await (await GET(new Request('https://x/'))).json()).enabled).toBe(false);
    expect((await POST(new Request('https://x/',{method:'POST',body:'{}'}))).status).toBe(503);
  });
});

export const input=():RunInput=>({role:'assistant',kind:'quick',user:{id:'owner',tier:'registered'},project:'p1',
  requestId:crypto.randomUUID(),model:'claude-haiku-5-5',system:'',task:'',documents:[],
  view:{revision:'r',entities:new Map(),rooms:new Map()},consent:true});
it('stops on revocation after reserve, timeouts and malformed usage, redacts errors',async()=>{
  const l=new MemoryLedger();
  const blocked=await runAgent({...input(),authorized:()=>!l.rows.size},{async call(){throw Error()}},l);
  expect(blocked.error).toBe('consent');
  expect([...l.rows.values()][0].status).toBe('released');
  const slow=await runAgent({...input(),timeoutMs:10},{call:()=>new Promise(()=>{})},l);
  expect(slow.error).toBe('timeout');
  const bad=await runAgent(input(),{async call(){return {stop:'end',text:'secret',usage:{input:NaN,output:1},toolCalls:[]}}},l);
  expect(bad.error).toBe('invalid-usage');
  expect(l.committed(Date.now())).toBeGreaterThan(0);
  expect(JSON.stringify(bad.trace)).not.toContain('secret');
});
it('refuses AI requests from other websites', async () => {
  const r = await POST(new Request('https://x/', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' }));
  expect(r.status).toBe(403);
});
