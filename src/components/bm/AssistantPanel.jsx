// Assistant sidebar of the V2 workspace: model review (checks and assumptions with their counts), correction cards with
// Preview, Apply and Undo, the conversation, and one line for the AI status. The cards come from the same checks and AI
// proposals as before; previewing builds the changed model beside the open one and never alters it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ModelNavigation } from './ModelNavigation.jsx';
import { Ico } from './WorkspaceUi.jsx';
import { Tip, plural, until } from './bm-ui.jsx';
import { plainReply } from '../../lib/bm/corrections';

// long texts are cut to a few lines with the rest one click away
function Clamp({ text, tip }) {
  const [all, setAll] = useState(false), long = text.length > 190;
  return <p>{long && !all ? text.slice(0, 170).replace(/\s+\S*$/, '') + '… ' : text + ' '}{long && <button type="button" className="bw-a" onClick={() => setAll(!all)}>{all ? 'Less' : 'More'}</button>}{tip && <Tip text={tip} />}</p>;
}
function Msg({ m, onUndo, onResume, busy }) {
  return <div className={`bw-msg ${m.role === 'user' ? 'me' : m.error ? 'err' : 'it'}`}>
    {m.error && <Ico n="warn" s={16} />}<div>
      {m.text && <Clamp text={m.role === 'ai' ? plainReply(m.short || m.text) : m.short || m.text} tip={m.tip} />}
      {m.done && <p>{m.done} {m.undoAt && onUndo && <button type="button" className="bw-a" disabled={busy} onClick={() => onUndo(m)}>Undo</button>}</p>}
      {m.resume && onResume && <p><button type="button" className="bw-a" disabled={busy} onClick={() => onResume(m)}>Check the next rooms</button></p>}
      {m.errors?.map((e, i) => <p key={i}>{e}</p>)}
      {m.table?.length > 0 && <details><summary>{plural(m.table.length, 'detail')}</summary><table><tbody>{m.table.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></details>}
    </div></div>;
}
// what belongs in the conversation; every other line of the log is under Activity
const spoken = (m) => !!(m.error || m.done || m.resume || (m.role === 'user' ? m.text : m.role === 'ai' && m.text && !m.inventory && !m.verify));

function Card({ c, on, busy, onPreview, onApply, onDismiss }) {
  return <li className={'bw-card' + (on ? ' on' : '')}>
    <b>{c.title}{c.detail && <> <Tip text={c.detail} /></>}</b><button type="button" className="bw-x" aria-label={'Dismiss: ' + c.title} title="Dismiss" onClick={() => onDismiss(c)}><Ico n="close" s={14} /></button>
    <p>{c.text}</p>
    <div><button type="button" className="pv" aria-pressed={on} disabled={busy && !on} onClick={() => onPreview(c)}><Ico n="aim" s={16} />{on ? 'Hide preview' : 'Preview'}</button>
      {c.options ? c.options.map(([l, run]) => <button key={l} type="button" disabled={busy} onClick={run}>{l}</button>) : <button type="button" disabled={busy || c.wait} onClick={() => onApply(c)}>Apply</button>}</div>
  </li>;
}

function AiFoot({ ind, allow, consent, onToggle, canToggle }) {
  const st = ind.state, out = st === 'exhausted', idle = out || st === 'unavailable' || st === 'signin' || st === 'declined';
  const q = allow && Math.max(0, allow.quick.limit - allow.quick.used), reset = allow?.resets && ((allow.month?.usedPct ?? 0) >= 100 ? allow.resets.monthly : allow.resets.daily);
  const name = { exhausted: 'AI credits used up', low: 'AI credits running low', active: 'AI ready', analysing: 'AI is checking the model…', signin: 'Sign in to use AI', declined: 'AI is off for this project', unavailable: 'AI is not available', checking: 'Checking AI…' }[st];
  return <div className={'bw-ai ' + st} role="status" title={ind.tip}>
    <div><Ico n={idle ? 'aioff' : 'chat'} /><b>{name}</b>{out && reset ? <span>Resets in {until(reset)}</span> : !idle && allow && <span>{q} of {allow.quick.limit} left today</span>}</div>
    <p>{idle ? 'Modelling and exports remain available. ' : allow ? `${allow.month?.usedPct ?? 0}% of this month's allowance used. ` : ''}{canToggle && <button type="button" className="bw-a" onClick={onToggle}>{consent ? 'Turn off' : 'Turn on'}</button>}</p>
  </div>;
}

export default function AssistantPanel({ tab, setTab, collapse, grip, tree, summary, partial, checks, nChecks, checksReady, register, onRegister, page, setPage, units, cards, preview, onPreview, onApply, stale, onRefresh, applied, onUndoApplied, talk, ai, indicator, toggleConsent, canAsk, chips, onSend, user, scope }) {
  const [text, setText] = useState(''), [hidden, setHidden] = useState(() => new Set()), [all, setAll] = useState(false);
  const busy = !!talk.busy, log = talk.msgs.filter((m) => !m.hidden && !m.aiStatus), said = log.filter(spoken), rest = log.filter((m) => !spoken(m) && m.text);
  const end = useRef(null), seen = useRef(said.length);
  useEffect(() => { if (said.length > seen.current) end.current?.scrollIntoView({ block: 'nearest' }); seen.current = said.length; }, [said.length]);
  useEffect(() => setHidden(new Set()), [scope]);
  const open = cards.filter((c) => !hidden.has(c.id)), shown = all ? open : open.slice(0, 4);
  const groups = useMemo(() => { const g = new Map(); for (const r of register) { const k = r.item + '|' + r.st; if (!g.has(k)) g.set(k, { item: r.item, st: r.st, n: 0, at: r.target }); g.get(k).n++; } return [...g.values()].sort((a, b) => (a.st === 'assumed') - (b.st === 'assumed') || b.n - a.n); }, [register]);
  const urgent = register.some((r) => r.st === 'missing' || r.st === 'conflict');
  const back = (title, count) => <div className="bw-sub-h"><button type="button" onClick={() => setPage('')}><Ico n="left" />Back</button><b>{title}</b><em>{count}</em></div>;
  const submit = (e) => { e.preventDefault(); if (text.trim() && !busy) { onSend(text.trim(), 'assistant'); setText(''); } };
  return <aside className="bm-left bm-assist bw-side" aria-label="Assistant and rooms">
    {grip}
    <div className="bw-side-h">
      <span role="tablist" aria-label="Left panel">
        <button type="button" role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}><Ico n="chat" />Assistant</button>
        <button type="button" role="tab" aria-selected={tab === 'rooms'} onClick={() => setTab('rooms')}><Ico n="tree" />Rooms</button>
      </span>
      <button type="button" className="bw-hide" aria-label="Hide panel" title="Hide panel" onClick={collapse}><Ico n="panel" /></button>
    </div>
    {tab === 'rooms' ? <div className="bm-ltree"><ModelNavigation {...tree} /></div> : <>
      <div className="bw-scroll">
        {page === 'checks' ? <>{back('Model checks', nChecks)}
          {partial.length > 0 && <div className="bw-partial"><b><Ico n="warn" s={16} />Partial import</b>{partial.map((e) => <p key={e}>{e}</p>)}</div>}
          <div className="bw-checks">{checks}</div></>
        : page === 'assumptions' ? <>{back('Assumptions', register.length)}
          <ul className="bw-groups">{groups.map((g) => <li key={g.item + g.st}><button type="button" onClick={onRegister}><i className={'bw-dot ' + g.st} /><span>{g.item}<small>{g.n === 1 ? g.at : { assumed: 'Assumed', missing: 'Missing', conflict: 'Conflicting' }[g.st] || 'To confirm'}</small></span><em>{g.n}</em></button></li>)}</ul>
          {register.length ? <button type="button" className="bw-wide" onClick={onRegister}>Review and confirm</button> : <p className="bw-mut">Every input comes from the drawings or from you.</p>}</>
        : <>
          <section className="bw-review"><h2>Model review{partial.length > 0 && <button type="button" className="bw-chip" onClick={() => setPage('checks')}><Ico n="warn" s={16} />Partial import</button>}</h2>
            <p className="bw-mut">{summary}</p>
            <button type="button" className="bw-row" onClick={() => setPage('checks')}><Ico n="check" /><span>Model checks</span><em>{checksReady ? nChecks : '…'}</em><Ico n="right" s={16} /></button>
            <button type="button" className="bw-row" onClick={() => setPage('assumptions')}><Ico n="ask" /><span>Assumptions</span><em className={urgent ? 'bad' : register.length ? 'amb' : ''}>{register.length}</em><Ico n="right" s={16} /></button>
            {units}
          </section>
          <section className="bw-cards"><h2>Suggested corrections<em>{open.length}</em></h2>
            <p className="bw-mut">{open.length ? 'Preview each change on the plan before applying it.' : 'No correction to suggest for this model.'}</p>
            {applied && <p className="bw-applied" role="status"><Ico n="tick" s={16} /><span>{applied.title}: applied</span><button type="button" className="bw-a" disabled={busy} onClick={onUndoApplied}>Undo</button></p>}
            {stale && <p className="bw-stale"><span>The model changed since the last check.</span> <button type="button" className="bw-a" disabled={busy} onClick={onRefresh}>Check again</button></p>}
            <ul>{shown.map((c) => <Card key={c.id} {...{ c, busy, onPreview, onApply }} on={preview === c.id} onDismiss={(x) => { setHidden((s) => new Set([...s, x.id])); if (preview === x.id) onPreview(x); }} />)}</ul>
            {open.length > 4 && <button type="button" className="bw-wide" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${open.length}`}</button>}
          </section>
          {(said.length > 0 || rest.length > 0) && <section className="bw-talk"><h2>Conversation</h2>
            {said.map((m) => <Msg key={m.id} m={m} busy={busy} onUndo={talk.onUndo} onResume={talk.onResume} />)}
            {rest.length > 0 && <details className="bw-log"><summary><span>Activity</span><small>{rest.at(-1).short || rest.at(-1).text}</small></summary>{rest.map((m) => <Msg key={m.id} m={m} />)}</details>}
            <div ref={end} />
          </section>}
        </>}
      </div>
      {busy && <p className="bw-busy" role="status"><i />{talk.busy}{talk.onStop && <button type="button" className="bw-a" onClick={talk.onStop}>{talk.stopping ? 'Stop now' : 'Stop'}</button>}</p>}
      {canAsk && <form className="bw-ask" onSubmit={submit}>
        <div className="bw-chips">{chips.map(([l, q, role]) => <button key={l} type="button" disabled={busy} title={q} onClick={() => onSend(q, role || 'assistant')}>{l}</button>)}</div>
        <div className="bw-box"><textarea rows={2} value={text} aria-label="Ask the assistant" placeholder="Ask a question or for a change" disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); }} /><button type="submit" aria-label="Send" title="Send" disabled={busy || !text.trim()}><Ico n="send" /></button></div>
      </form>}
      <AiFoot ind={indicator} allow={ai.allow} consent={ai.consent === true} onToggle={toggleConsent} canToggle={ai.enabled && !!user && ['active', 'low', 'analysing', 'declined'].includes(indicator.state)} />
    </>}
  </aside>;
}

export function PanelRail({ unread, onOpen }) {
  return <nav className="bw-rail" aria-label="Side panel">
    <button type="button" aria-label={'Open the assistant' + (unread ? `, ${unread} new` : '')} title="Assistant" onClick={() => onOpen('chat')}><Ico n="chat" s={20} />{unread > 0 && <em>{unread}</em>}</button>
    <button type="button" aria-label="Open the room list" title="Rooms" onClick={() => onOpen('rooms')}><Ico n="tree" s={20} /></button>
  </nav>;
}
