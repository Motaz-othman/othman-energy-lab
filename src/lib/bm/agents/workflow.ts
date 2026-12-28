import { buildProject, type Answers } from '../build';
import { classifySpace } from '../classify';
import type { Coordinated } from '../coordinate';
import type { Project, Space } from '../types';
import { runAgent, type Ledger, type ModelAdapter, type ModelTurn, type Proposal, type Role, type Tier } from '../ai/controller';
import { EvidenceIndex, geometryOK, type Evidence } from './retrieval';

type Subject = { id: string; tier: Tier };
type Change = { category: string } | { clearHeight: number };
type Edit = { room: string; evidence: string; change: Change };
type Context = {
  owner: Subject; project: string; revision: string; sample?: boolean;
  // Supplied by server session/storage code, never taken from the request body.
  canAccess: (owner: Subject, project: string) => boolean;
  source: Coordinated; answers: Answers; evidence?: Evidence[];
};
const totals = (s: Space) => ({ area: s.floorArea, volume: s.airVolume, height:s.clearHeight,
  category:s.category, conditioning:s.conditioning });
type Preview = { id: string; revision: string; room: string; before: ReturnType<typeof totals>;
  after: ReturnType<typeof totals>; evidence: string[]; exclusions: string[] };
type Event = { traceId:string; role:Role; outcome:'cached'|'review'|'failed'|'completed'|'approved'|'declined'|'rollback';
  ms:number; calls:number; tokens:number; usd:number; entities:number; rejected:number };

// Scripted adapter exercises the real tool loop, including one bounded second look
// at ambiguous labels. No network, secrets, dynamic code or live model selection.
function fixture(role: Role, ids: string[], edits: Edit[], ambiguous: boolean): ModelAdapter {
  let step = 0;
  return { async call(req) {
    const usage = { input: new TextEncoder().encode(JSON.stringify(req.messages)).length, output: 120 };
    const tool = (name:string,input:object,id='read'): ModelTurn => ({
      usage, text:'', stop:'tool_use', toolCalls:[{name,input,id}] });
    if (step++ === 0) return tool(role === 'architect' ? 'get_entities' : 'get_rooms',
      { ids: role === 'architect' ? ids.map(id => 'plan:'+id) : ids });
    const results = req.messages.at(-1).content;
    if (step === 2 && ambiguous) return tool('find_text',{phrase:'schedule'},'check');
    if (results.some((r: { content:string }) => r.content.includes('"missing":true')))
      return {usage,stop:'end',text:'Insufficient evidence',toolCalls:[]};
    if (step === (ambiguous ? 3 : 2) && edits.length) return {
      usage, text:'', stop:'tool_use', toolCalls:edits.map((e,i) => ({
        id:'edit'+i, name:role === 'architect' ? 'propose' : 'preview_edit',
        input:{ ...(role === 'architect' ? {kind:'classify-room'} : {}), targets:[e.room],
          evidence:[e.evidence], change:e.change, reason: role === 'architect' ? 'Drawing label' : 'Engineer request' }
      })) };
    return {usage,stop:'end',text:edits.length ? 'Review proposed edits' : 'Insufficient evidence',toolCalls:[]};
  }};
}

// One private workspace per project. The authoritative model is rebuilt by
// the existing engine. The adapter never receives this workspace or its source.
export class AgentWorkspace {
  #ctx: Context;
  #index: EvidenceIndex;
  #model: Project;
  #epoch = 0;
  #consent = false;
  #deleted = false;
  #pending = new Map<string,{preview:Preview; answers:Answers; role:Role}>();
  #history: Answers[] = [];
  #events: Event[] = [];
  #cache = new Map<string,Preview[]>();
  #active = new Set<AbortController>();
  #ledger: Ledger;

  constructor(context: Context, ledger: Ledger) {
    this.#ctx = { ...structuredClone({...context,canAccess:undefined}),canAccess:context.canAccess };
    this.#ledger = ledger;
    this.#check();
    this.#model = buildProject(this.#ctx.source,this.#ctx.answers);
    this.#index = new EvidenceIndex(this.#model,context.revision,this.#ctx.evidence);
  }
  #access() {
    if (this.#deleted) return false;
    const {owner,project,canAccess,sample} = this.#ctx;
    return !this.#deleted && !!owner.id && !!project && (owner.tier === 'registered' || (owner.tier === 'guest' && sample === true))
      && canAccess({...owner},project) === true;
  }
  #check() { if (!this.#access()) throw Error('forbidden'); }
  #invalidate() {
    this.#epoch++;
    for (const ac of this.#active) ac.abort();
    this.#pending.clear(); this.#cache.clear();
  }
  consent(value:boolean) { this.#check(); this.#invalidate(); this.#consent = value === true; }
  delete() {
    this.#check(); this.#deleted = true; this.#invalidate(); this.#history = []; this.#events = [];
    this.#ctx = undefined!; this.#model = undefined!; this.#index = undefined!;
  }
  model() { this.#check(); return structuredClone(this.#model); }
  inspect(room:string) { this.#check(); return this.#index.inspect(room); }
  search(query:string, room?:string) { this.#check(); return structuredClone(this.#index.search(query,room)); }
  metrics() { this.#check(); return structuredClone(this.#events); }
  disclosure(ids:string[]) {
    this.#check();
    if (!ids.length || ids.length > 20 || new Set(ids).size !== ids.length) throw Error('invalid batch');
    const view = this.#index.view(ids);
    return { revision:view.revision, rooms:[...view.rooms], entities:[...view.entities] };
  }
  // Import hook, independent of chat. Limit each review batch to the disclosed rooms.
  onImport(ids:string[],signal?:AbortSignal) { return this.#run('architect',ids,undefined,signal); }
  assistant(room:string, change:Change, signal?:AbortSignal) {
    this.#check();
    if (!change || Object.keys(change).length !== 1 || !('category' in change || 'clearHeight' in change))
      throw Error('invalid action');
    return this.#run('assistant',[room],structuredClone(change),signal);
  }
  async #run(role:Role, ids:string[], change?:Change, signal?:AbortSignal) {
    this.#check();
    const start = performance.now(), traceId = crypto.randomUUID(), epoch = this.#epoch;
    const { owner,project } = this.#ctx;
    const info = this.disclosure(ids);
    const targets = info.rooms.map(([id]) => id);
    const reviews = ids.filter(id => !targets.includes(id));
    const event: Event = {traceId,role,outcome:'failed',ms:0,calls:0,tokens:0,usd:0,entities:info.entities.length,rejected:0};
    const finish = (outcome:Event['outcome'], previews:Preview[], error?:string) => {
      if (!this.#deleted) this.#events.push({...event,outcome,ms:performance.now()-start});
      return structuredClone({traceId,previews,reviews,error});
    };
    if (!this.#consent || signal?.aborted) return finish('failed',[],signal?.aborted?'cancelled':'consent');
    if (!targets.length) return finish('review',[],'insufficient-evidence');
    const key = JSON.stringify([role,targets,change]);
    const cached = this.#cache.get(key);
    if (cached) return finish('cached',cached);
    const edits:Edit[] = [];
    let recheck = false;
    for (const room of targets) {
      const s = this.#index.rooms.get(room)!;
      const match = classifySpace(s.rawName);
      if (change) edits.push({room,evidence:'plan:'+room,change});
      else {
        const check = this.#index.inspect(room);
        const schedules = this.#index.byRoom.get(room)!.filter(e => e.kind === 'schedule' && info.entities.some(([id])=>id===e.id));
        const matches = schedules.map(e => ({ id:e.id, category:classifySpace(e.text.slice(0,100)).cat.id }))
          .filter(m => m.category !== 'other');
        const categories = new Set(matches.map(m => m.category));
        if (match.cat.id !== 'other') categories.add(match.cat.id);
        if (match.review || categories.size !== 1) recheck = true;
        if (categories.size !== 1 || !geometryOK(s,this.#index.rooms)
          || check.section === 'height mismatch' || ['missing opening','unexpected opening'].includes(check.schedule)) reviews.push(room);
        else {
          const category = [...categories][0];
          if (category !== s.category) edits.push({room,evidence:matches[0]?.id ?? 'plan:'+room,change:{category}});
        }
      }
    }
    const ac = new AbortController();
    this.#active.add(ac);
    const current = () => this.#epoch === epoch && this.#consent && this.#access();
    try {
      const result = await runAgent({ role,kind:role === 'architect'?'advanced':'quick',user:owner,project,
        requestId:traceId, model:role === 'architect'?'claude-sonnet-5-6':'claude-haiku-5-5',
        system:'Review the selected rooms. Propose supported edits for approval only.',
        task:change ? JSON.stringify(change) : 'Match labels and check ambiguities.',
        documents: info.entities.map(([id,e]) => ({id,text:e.text ?? ''})), view:this.#index.view(targets),
        consent:true,authorized:current,maxSteps:4,signal:signal ? AbortSignal.any([signal,ac.signal]) : ac.signal,
        credits:role === 'architect' ? Math.min(200, 90 + targets.length * 2) : 0
      },fixture(role,targets,edits,recheck),this.#ledger);
      event.calls=result.steps; event.usd=result.usd; event.rejected=result.rejected.length;
      event.tokens=result.trace.reduce((sum,t)=>sum+(t.usage ? t.usage.input+t.usage.output : 0),0);
      if (!current() || !result.ok || signal?.aborted) return finish('failed',[],result.error ?? 'stale');
      const previews:Preview[]=[];
      for (const p of result.proposals) {
        const preview=this.#preview(p,edits);
        if (preview) previews.push(preview);
        else { reviews.push(p.targets[0]); event.rejected++; }
      }
      if (result.rejected.length) reviews.push(...targets);
      if (!reviews.length) this.#cache.set(key,previews);
      return finish(reviews.length?'review':'completed',previews);
    } finally { this.#active.delete(ac); }
  }
  #preview(p:Proposal, edits:Edit[]) {
    const room=p.targets[0], s=this.#index.rooms.get(room)!;
    if (p.targets.length !== 1 || p.revision !== this.#index.revision || !geometryOK(s,this.#index.rooms)
      || !edits.some(e => e.room===room && p.evidence.includes(e.evidence) && JSON.stringify(e.change)===JSON.stringify(p.change))) return;
    const fields=Object.keys(p.change);
    if (fields.length!==1 || !['category','clearHeight'].includes(fields[0])) return;
    const field=fields[0] as 'category'|'clearHeight';
    if (s.st[field]==='confirmed' || s.st[field]==='conflict' || s[field]===p.change[field]) return;
    const answers=structuredClone(this.#ctx.answers);
    answers.spaces[room]={...answers.spaces[room],...p.change};
    if (s.st.conditioning==='confirmed' && field==='category') answers.spaces[room].conditioning=s.conditioning;
    const next=buildProject(this.#ctx.source,answers);
    const rooms=new Map(next.building.spaces.map(r=>[r.id,r]));
    const after=rooms.get(room);
    if (!after || !geometryOK(after,rooms) || after[field]!==p.change[field] || after.floorArea!==s.floorArea
      || (s.st.clearHeight==='confirmed' && s.clearHeight!==after.clearHeight)) return;
    const preview={id:crypto.randomUUID(),revision:p.revision,room,before:totals(s),after:totals(after),
      evidence:p.evidence,exclusions:s.st.conditioning==='confirmed'?['confirmed conditioning']:[]};
    this.#pending.set(preview.id,{preview,answers,role:p.role});
    return preview;
  }
  #replace(answers:Answers) {
    const model=buildProject(this.#ctx.source,answers);
    const revision=crypto.randomUUID();
    const evidence=this.#ctx.evidence?.map(e=>e.revision===this.#index.revision ? {...e,revision} : e);
    const index=new EvidenceIndex(model,revision,evidence);
    this.#invalidate(); this.#ctx.answers=answers; this.#ctx.evidence=evidence;
    this.#model=model; this.#index=index;
  }
  decide(id:string, approve:boolean) {
    this.#check();
    const item=this.#pending.get(id);
    if (!item || item.preview.revision!==this.#index.revision) throw Error('stale');
    if (approve===true) {
      const previous=this.#ctx.answers;
      this.#replace(item.answers); this.#history.push(previous);
    } else { this.#pending.delete(id); this.#cache.clear(); }
    this.#record(item.role,approve===true?'approved':'declined');
    return this.inspect(item.preview.room);
  }
  undo() {
    this.#check();
    const old=this.#history.at(-1);
    if (!old) throw Error('no history');
    this.#replace(old); this.#history.pop(); this.#record('assistant','rollback');
  }
  #record(role:Role,outcome:Event['outcome']) {
    this.#events.push({traceId:crypto.randomUUID(),role,outcome,ms:0,calls:0,tokens:0,usd:0,entities:0,rejected:0});
  }
}
