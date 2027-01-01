// Account and cloud projects (OEnergy Studio sign-in), and the review card for AI proposals. Shown only when the site is
// configured for it: no sign-in button appears on a deployment without the Supabase settings.
import { useEffect, useRef, useState } from 'react';
import { Tip } from './bm-ui.jsx';
import * as cloud from '../../lib/bm/cloud';

const mb = (b) => (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB';

// in the application header these panels close like the menus beside them: an outside press, or Escape with the focus returned
function useDismiss(open, setOpen) {
  const root = useRef(null);
  useEffect(() => {
    if (!open || !root.current?.closest('.bm-ph')) return;
    const press = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', press); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', press); document.removeEventListener('keydown', key); };
  }, [open]);
  return root;
}

export function useAccount() {
  const [user, setUser] = useState(null);
  useEffect(() => {
    if (!cloud.cloudConfigured()) return;
    let off = () => {};
    cloud.currentUser().then((u) => { setUser(u); if (u) cloud.afterSignIn(); }).catch(() => {});
    cloud.onAuth((u) => { setUser(u); if (u) cloud.afterSignIn(); }).then((f) => { off = f; }).catch(() => {});
    return () => off();
  }, []);
  return user;
}

export function SignIn({ compact }) {
  const [open, setOpen] = useState(false), [email, setEmail] = useState(''), [sent, setSent] = useState(''), [err, setErr] = useState('');
  const root = useDismiss(open, setOpen);
  if (!cloud.cloudConfigured()) return null;
  return (
    <span className="bm-acct" ref={root}>
      <button type="button" className={compact ? 'bm-tool' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>Sign in</button>
      {open && <div className="bm-pop" role="dialog" aria-label="Sign in">
        <p>Sign in with your OEnergy Studio account to save up to {cloud.LIMITS.projects} projects (250 MB) in the cloud and use AI recognition. <Tip text="Same account as OEnergy Studio. Projects are private to your account. Drawings stay in your browser unless you choose to include them when saving." /></p>
        <button type="button" className="bm-primary" onClick={() => cloud.signInGoogle().catch((e) => setErr(e.message))}>Continue with Google</button>
        <form onSubmit={(e) => { e.preventDefault(); setErr(''); cloud.signInEmail(email.trim()).then(() => setSent(email.trim())).catch((x) => setErr(x.message)); }}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" placeholder="Email" />
          <button className="bm-tool" disabled={!email.includes('@')}>Email me a link</button>
        </form>
        {sent && <p>Sign-in link sent to {sent}. Open it in this browser.</p>}
        {err && <p className="bm-err">{err}</p>}
      </div>}
    </span>
  );
}

// signed in: the project list (open / delete) and, in the workspace, save with the originals option (unticked)
export function CloudProjects({ user, current, onOpen, getText, originals, onSaved, busy, say, trigger, toDevice }) {
  const [open, setOpen] = useState(false), [rows, setRows] = useState(null), [inc, setInc] = useState(false), [working, setWorking] = useState('');
  const refresh = () => cloud.listProjects().then(setRows).catch((e) => say?.({ role: 'checker', text: e.message, error: true }));
  useEffect(() => { if (open) refresh(); }, [open, user?.id]);
  const root = useDismiss(open, setOpen);
  if (!user) return null;
  const used = (rows || []).reduce((s, r) => s + r.model_bytes + r.originals_bytes, 0);
  async function save(asNew) {
    setWorking('Saving…');
    try {
      const text = getText();
      const row = await cloud.saveProject({ id: asNew ? undefined : current?.id, version: asNew ? undefined : current?.version, name: current?.name && !asNew ? current.name : (window.prompt('Project name', current?.name || 'Building model') || 'Building model'), text, originals, includeOriginals: inc });
      onSaved(row); say?.({ role: 'checker', text: `Saved to the cloud as "${row.name}" (version ${row.version}, ${mb(row.model_bytes + row.originals_bytes)}${row.include_originals ? ', with original drawings' : ', drawings not included'}).` });
      refresh();
    } catch (e) { say?.({ role: 'checker', text: e.message, error: true }); }
    setWorking('');
  }
  return (
    <span className="bm-acct" ref={root}>
      {trigger ? <button type="button" className="bm-ph-btn" aria-label="Save" aria-expanded={open} onClick={() => setOpen(!open)}>{trigger}</button>
        : <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={user.email}>Cloud{current ? ' · ' + current.name : ''}</button>}
      {open && <div className="bm-pop" role="dialog" aria-label="Cloud projects">
        {!trigger && <p className="bm-acct-who">{user.email} <button type="button" className="bm-link" onClick={() => cloud.signOut()}>Sign out</button></p>}
        {getText && <div className="bm-acct-save">
          <label className="bm-consent"><input type="checkbox" checked={inc} onChange={(e) => setInc(e.target.checked)} disabled={!originals?.length} /> Include original drawings in cloud storage <Tip text={originals?.length ? `Uploads ${originals.length} drawing file(s), ${mb(originals.reduce((s, f) => s + f.size, 0))}, to your private storage. Unchecked saves only model changes and keeps previously stored drawings.` : 'No local drawings. Saving preserves any originals already stored in this project.'} /></label>
          {current?.include_originals && !inc && <small>Save keeps stored drawings. Save as new copies only the model.</small>}
          <button type="button" className="bm-primary" disabled={!!busy || !!working} onClick={() => save(false)}>{current ? 'Save' : 'Save to cloud'}</button>
          {current && <button type="button" className="bm-tool" disabled={!!busy || !!working} onClick={() => save(true)}>Save as new</button>}
          {toDevice && <button type="button" className="bm-tool" disabled={!!busy} onClick={() => { setOpen(false); toDevice(); }}>Save to this device</button>}
        </div>}
        {working && <p>{working}</p>}
        {rows === null ? <p>Loading…</p> : <>
          <p>{rows.length} of {cloud.LIMITS.projects} projects · {mb(used)} of 250 MB</p>
          <ul className="bm-acct-list">{rows.map((r) => <li key={r.id}>
            <span>{r.name} <small>v{r.version} · {new Date(r.updated_at).toLocaleDateString()} · {mb(r.model_bytes + r.originals_bytes)}</small></span>
            <button type="button" className="bm-tool" disabled={!!busy || !!working} onClick={async () => { setWorking('Opening…'); try { const o = await cloud.openProject(r.id); setOpen(false); onOpen(o.text, o.row); } catch (e) { say?.({ role: 'checker', text: e.message, error: true }); } setWorking(''); }}>Open</button>
            <button type="button" className="bm-link" disabled={!!working} onClick={async () => { if (!window.confirm(`Delete "${r.name}" from the cloud? This cannot be undone.`)) return; try { await cloud.deleteProject(r.id); if (current?.id === r.id) onSaved(null); refresh(); } catch (e) { say?.({ role: 'checker', text: e.message, error: true }); } }}>Delete</button>
          </li>)}</ul>
        </>}
      </div>}
    </span>
  );
}

// AI proposals: nothing changes until the engineer ticks and applies; each row shows the rooms, the change and the reason
// each change shows the current value next to the proposed one; nothing changes until Apply, and Undo reverses it
const fmt = (v) => (typeof v === 'number' ? (Math.round(v * 100) / 100).toString() : String(v ?? '—'));
export function Proposals({ m, rooms, onApply, onUndo, disabled }) {
  const [pick, setPick] = useState(() => new Set(m.proposals.map((p) => p.id)));
  if (m.done) return <p className="bm-prop-done">{m.done}{m.undoAt && onUndo ? <> <button type="button" className="bm-link" disabled={disabled} onClick={() => onUndo(m)}>Undo</button></> : null}</p>;
  const now = (p, k) => { const v = [...new Set(p.targets.map((id) => fmt(rooms.get(id)?.[k])))]; return v.length === 1 ? v[0] : 'various'; };
  const label = (id) => { const r = rooms.get(id); return r ? [r.number, r.name].filter(Boolean).join(' ') || id : id; };
  return (
    <div className="bm-props">
      <table className="bm-mini"><tbody>{m.proposals.map((p) => <tr key={p.id}>
        <td><input type="checkbox" aria-label={'Approve ' + p.id} checked={pick.has(p.id)} onChange={(e) => setPick((s) => { const n = new Set(s); e.target.checked ? n.add(p.id) : n.delete(p.id); return n; })} /></td>
        <td>{p.targets.slice(0, 6).map(label).join(', ')}{p.targets.length > 6 ? ` +${p.targets.length - 6}` : ''}</td>
        <td>{Object.entries(p.change).map(([k, v]) => { const c = now(p, k); return <span key={k} className="bm-prop-chg">{k}: <s>{c}</s> → <b>{fmt(v)}</b>{c === fmt(v) ? ' (no change)' : ''}</span>; })}</td>
        <td>{p.reason}</td>
      </tr>)}</tbody></table>
      <button type="button" className="bm-primary" disabled={disabled || !pick.size} onClick={() => onApply(m, pick)}>Apply {pick.size} selected</button>
      <button type="button" className="bm-link" onClick={() => onApply(m, new Set())}>Discard</button>
    </div>
  );
}
