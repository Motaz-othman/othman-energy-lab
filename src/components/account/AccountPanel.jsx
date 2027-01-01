// The personal area, shared by the site's account page and the Building Model sidebar: sign-in (the OEnergy Studio
// account), cloud projects (open, favourite, delete), recent work on this device, storage use, the AI allowance and
// account settings. Projects and files are private to the account (enforced by the database); favourites and the
// recent list are kept in this browser only.
import { useEffect, useState } from 'react';
import * as cloud from '../../lib/bm/cloud';
import { useAccount } from '../bm/Cloud.jsx';

const BM = '/hvac/building-model/';
const mb = (b) => (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + ' MB';
const when = (t) => { const d = new Date(t), s = (Date.now() - d) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
const favKey = (u) => 'oel-fav-' + u;
export const RECENT_KEY = 'oel-recent';
// recent work on this device: names and times only (never drawing contents)
export function remember(item) {
  try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x) => (item.id ? x.id !== item.id : x.name !== item.name)); l.unshift({ ...item, at: Date.now() }); localStorage.setItem(RECENT_KEY, JSON.stringify(l.slice(0, 12))); } catch {}
}
const recents = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };

export function SignInBox({ intro }) {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(''), [err, setErr] = useState('');
  if (!cloud.cloudConfigured()) return <p className="acc-note">Accounts are not available on this site yet.</p>;
  return <div className="acc-signin">
    {intro && <p>{intro}</p>}
    <button type="button" className="acc-primary" onClick={() => cloud.signInGoogle().catch((e) => setErr(e.message))}>Continue with Google</button>
    <form onSubmit={(e) => { e.preventDefault(); setErr(''); cloud.signInEmail(email.trim()).then(() => setSent(email.trim())).catch((x) => setErr(x.message)); }}>
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" placeholder="Email" />
      <button disabled={!email.includes('@')}>Email me a link</button>
    </form>
    {sent && <p className="acc-note">Sign-in link sent to {sent}. Open it in this browser.</p>}
    {err && <p className="acc-err">{err}</p>}
    <p className="acc-note">One account for OEnergy Lab and OEnergy Studio. New here? The same buttons create a free account.</p>
  </div>;
}

export default function AccountPanel({ compact = false, onOpen, current }) {
  const user = useAccount();
  const [rows, setRows] = useState(null), [err, setErr] = useState(''), [allow, setAllow] = useState(null), [favs, setFavs] = useState([]), [tab, setTab] = useState('projects');
  const refresh = () => cloud.listProjects().then(setRows).catch((e) => setErr(e.message));
  useEffect(() => {
    if (!user) { setRows(null); setAllow(null); return; }
    refresh();
    try { setFavs(JSON.parse(localStorage.getItem(favKey(user.id)) || '[]')); } catch {}
    fetch('/api/bm-v1/ai/', { cache: 'no-store', headers: { authorization: 'Bearer ' + user.token } }).then((r) => r.json()).then((d) => setAllow(d.quick ? d : { off: !d.enabled })).catch(() => setAllow(null));
  }, [user?.id]);
  if (!user) return <div className={'acc' + (compact ? ' acc-compact' : '')}><SignInBox intro="Sign in to upload your own drawings, save projects to the cloud and open them on any device." /></div>;
  const fav = (id) => { const n = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]; setFavs(n); localStorage.setItem(favKey(user.id), JSON.stringify(n)); };
  const used = (rows || []).reduce((s, r) => s + r.model_bytes + r.originals_bytes, 0);
  const open = (r) => (onOpen ? onOpen(r) : (location.href = BM + '?project=' + encodeURIComponent(r.id)));
  const list = (rows || []).slice().sort((a, b) => (favs.includes(b.id) - favs.includes(a.id)) || (b.updated_at > a.updated_at ? 1 : -1));
  const rec = recents();
  const tabs = [['projects', 'My projects'], ['recent', 'Recent'], ['usage', 'Usage'], ['settings', 'Account']];
  const panels = {
    projects: <div role="tabpanel">
      {rows === null ? <p className="acc-note">Loading…</p> : !rows.length ? <p className="acc-note">No cloud projects yet. Open a drawing in the <a href={BM}>Building Model</a> and save it to the cloud.</p> :
        <ul className="acc-list">{list.map((r) => <li key={r.id} className={current?.id === r.id ? 'on' : ''}>
          <button type="button" className={'acc-star' + (favs.includes(r.id) ? ' on' : '')} aria-pressed={favs.includes(r.id)} aria-label={(favs.includes(r.id) ? 'Remove ' : 'Add ') + r.name + (favs.includes(r.id) ? ' from' : ' to') + ' favourites'} onClick={() => fav(r.id)}>★</button>
          <button type="button" className="acc-open" onClick={() => open(r)} title={'Open ' + r.name}><b>{r.name}</b><small>v{r.version} · {when(r.updated_at)} · {mb(r.model_bytes + r.originals_bytes)}{r.include_originals ? ' · with drawings' : ''}</small></button>
        </li>)}</ul>}
    </div>,
    recent: <div role="tabpanel">
      {!rec.length ? <p className="acc-note">Nothing yet on this device.</p> : <ul className="acc-list">{rec.map((r, i) => <li key={i}>
        {r.id ? <button type="button" className="acc-open" onClick={() => open({ id: r.id, name: r.name })}><b>{r.name}</b><small>{r.kind || 'Cloud project'} · {when(r.at)}</small></button>
          : <span className="acc-open static"><b>{r.name}</b><small>{r.kind || 'On this device'} · {when(r.at)}</small></span>}
      </li>)}</ul>}
      <p className="acc-note">Kept in this browser: names and times only.</p>
    </div>,
    usage: <div role="tabpanel" className="acc-usage">
      <label>Cloud storage <meter min="0" max={cloud.LIMITS.bytes} value={used} /> <span>{mb(used)} of {mb(cloud.LIMITS.bytes)} · {(rows || []).length} of {cloud.LIMITS.projects} projects</span></label>
      {allow?.quick ? <>
        <label>AI questions today <meter min="0" max={allow.quick.limit} value={allow.quick.used} low={allow.quick.limit * 0.6} high={allow.quick.limit * 0.8} optimum={0} /> <span>{Math.max(0, allow.quick.limit - allow.quick.used)} of {allow.quick.limit} left</span></label>
        <label>AI label checks today <meter min="0" max={allow.advanced.limit || 1} value={allow.advanced.used} /> <span>{Math.max(0, allow.advanced.limit - allow.advanced.used)} of {allow.advanced.limit} left</span></label>
        <label>Monthly AI allowance <meter min="0" max="100" value={allow.month.usedPct} low={60} high={80} optimum={0} /> <span>{allow.month.usedPct} % used</span></label>
        <p className="acc-note">{allow.state === 'exhausted' ? (allow.paused ? 'AI is paused while the monthly budget is checked. ' : 'AI allowance used up. ') : ''}Daily uses renew at 00:00 UTC; the monthly allowance renews on {new Date(allow.resets.monthly).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}. Drawings, schedules, checks and exports never use it.</p>
      </> : <p className="acc-note">{allow?.off ? 'AI is off on this site at the moment.' : 'AI usage not available.'}</p>}
    </div>,
    settings: <div role="tabpanel" className="acc-settings">
      <p>Signed in as <b>{user.email}</b>. The same account signs you in to OEnergy Studio.</p>
      <button type="button" onClick={() => cloud.signOut()}>Sign out</button>
      <button type="button" onClick={async () => { await (await cloud.sb()).auth.signOut({ scope: 'global' }); }} title="Sign out on every device and browser">Sign out everywhere</button>
      <p className="acc-note">Projects are private to your account. Drawings stay in your browser unless you choose to include them when saving. To delete a cloud project, open its menu in the Building Model (Cloud › Delete).</p>
    </div>,
  };
  return <div className={'acc' + (compact ? ' acc-compact' : '')}>
    <div className="acc-who"><span className="acc-av" aria-hidden="true">{(user.email || '?')[0].toUpperCase()}</span><span className="acc-mail" title={user.email}>{user.email}</span></div>
    {err && <p className="acc-err">{err}</p>}
    {compact ? <nav className="acc-stack">{tabs.map(([k, l]) => <div key={k} className="acc-sec">
      <button type="button" className="acc-item" aria-expanded={tab === k} onClick={() => setTab(tab === k ? '' : k)}>{l}</button>
      {tab === k && panels[k]}</div>)}</nav>
      : <><div className="acc-tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>{panels[tab]}</>}
  </div>;
}
