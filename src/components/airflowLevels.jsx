// Analysis levels UI for the Data Hall Airflow Simulation (2026-12-20): the analysis record (one collapsible line in
// the results panel, direct access to any level) and the OpenFOAM Handover (Level 3: model preparation for external
// detailed CFD; export readiness, export history, export of the selected scenarios). Shared by desktop and phone.
import { inputKey } from '../lib/airflowsim/project';
import { LEVEL_NAME } from '../lib/airflowsim/levels';

const RDY_CLS = { ready: 'ok', note: 'warn', blocked: 'bad', invalid: 'bad' };
const when = (at) => at.slice(0, 16).replace('T', ' ');

/** Analysis record of the active scenario: collapsed to one line; open, one row per level. A row opens that level. */
export function LevelRecord({ record, level, open, setOpen, setLevel }) {
  return <div className={`ws-rec${open ? ' open' : ''}`}>
    <button type="button" className="ws-rech" aria-expanded={open} onClick={() => setOpen(!open)}>
      <svg className="ws-recc" viewBox="0 0 10 10" aria-hidden="true"><path d={open ? 'M2 3.5 5 6.5 8 3.5' : 'M3.5 2 6.5 5 3.5 8'} /></svg>
      <span className="ws-recl">Analysis record</span>
      {!open && <span className="ws-recss">{[1, 2, 3].map((n) => <span key={n} className={`ws-recs s-${record[n].cls}${n === level ? ' on' : ''}`}><i>{n}</i>{record[n].sh ?? record[n].st}</span>)}</span>}
    </button>
    {open && <table className="ws-rect"><tbody>{[1, 2, 3].map((n) => <tr key={n} className={n === level ? 'on' : ''}>
      <th><button type="button" onClick={() => setLevel(n)} aria-current={n === level ? 'true' : undefined}>{n} {LEVEL_NAME[n]}</button><small className="ws-recd">{record[n].d}</small>{record[n].items && <small className="ws-recd ws-reci">{record[n].items}</small>}</th>
      <td className={`ws-st s-${record[n].cls}`}>{record[n].st}</td></tr>)}</tbody></table>}
  </div>;
}

/** OpenFOAM Handover: readiness per scenario (existing restriction and consistency check), the exports recorded in the
 *  project, and the export of the selected scenarios. It does not run, track or report detailed CFD. */
export function Handover({ rows, sel, setSel, onExport, onClose, log, scen, phone = false }) {
  const can = (r) => r.rdy.state === 'ready' || r.rdy.state === 'note';
  const pick = (id) => setSel((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const n = sel.filter((id) => rows.some((r) => r.x.id === id && can(r))).length;
  const hist = log.filter((e) => e.kind === 'openfoam').slice().reverse();
  const matchOf = (e) => { const x = scen.find((s) => s.id === e.scenario); if (!x) return ['scenario removed', 'na']; return e.inputKey === inputKey(x.inp, e.grid) ? ['matches', 'ok'] : ['inputs changed', 'warn']; };
  const exTxt = (r) => (r.ex.length ? <>{r.ex.length} export{r.ex.length > 1 ? 's' : ''} · <span className={`s-${r.ex[0].matches ? 'ok' : 'warn'}`}>{r.ex[0].matches ? 'matches inputs' : 'inputs changed'}</span></> : 'not exported');
  const reasons = rows.filter((r) => sel.includes(r.x.id) && r.reasons.length);
  const btns = <div className="ws-hob"><button type="button" className="ws-hox" onClick={onExport} disabled={!n}>Export CFD Case{n ? ` (${n} selected)` : ''}</button><button type="button" className="ws-hoc" onClick={onClose}>Close</button></div>;
  if (phone) return <div className="m-ho">
    <div className="m-hol">{rows.map((r) => <label key={r.x.id} className={`m-hoi${can(r) ? '' : ' off'}`}>
      <input type="checkbox" checked={sel.includes(r.x.id) && can(r)} disabled={!can(r)} onChange={() => pick(r.x.id)} />
      <span><b>S{r.n + 1} {r.x.name}</b>
        <small className={`s-${RDY_CLS[r.rdy.state]}`}>{r.rdy.text}</small>
        <small>{r.latest.t} · {exTxt(r)}{r.ex.length ? ` · last ${when(r.ex[0].at)}` : ''}</small></span></label>)}</div>
    {reasons.length > 0 && <><span className="m-lh">Reasons for detailed CFD, from the results</span><ul className="m-hor">{reasons.flatMap((r) => r.reasons.map((t) => <li key={r.x.id + t}>S{r.n + 1}: {t}</li>))}</ul></>}
    <span className="m-lh">Export history · {hist.length} export{hist.length === 1 ? '' : 's'}</span>
    {hist.length > 0 && <ul className="m-hoh">{hist.slice(0, 6).map((e, i) => { const [t, c] = matchOf(e); return <li key={i}><b>{when(e.at)}</b> S{Math.max(1, scen.findIndex((s) => s.id === e.scenario) + 1)} {e.scenarioName} · {e.check?.ok ? 'check passed' : 'check not recorded'} · <span className={`s-${c}`}>{t}</span></li>; })}</ul>}
    {btns}
  </div>;
  return <div className="ws-ho">
    <table className="ws-hot2"><thead><tr><th /><th>Scenario</th><th>Latest result</th><th>Export readiness</th><th>Exported</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.x.id} className={can(r) ? '' : 'off'}>
        <td><input type="checkbox" aria-label={`Select S${r.n + 1} ${r.x.name}`} checked={sel.includes(r.x.id) && can(r)} disabled={!can(r)} onChange={() => pick(r.x.id)} /></td>
        <td>S{r.n + 1} {r.x.name}</td><td className={`s-${r.latest.c}`}>{r.latest.t}</td><td className={`s-${RDY_CLS[r.rdy.state]}`}>{r.rdy.text}</td><td>{exTxt(r)}</td></tr>)}</tbody></table>
    {reasons.length > 0 && <><h3 className="ws-rh">Reasons for detailed CFD, from the results</h3><ul className="ws-hor">{reasons.flatMap((r) => r.reasons.map((t) => <li key={r.x.id + t}>S{r.n + 1}: {t}</li>))}</ul></>}
    <h3 className="ws-rh">Export history</h3>
    {hist.length ? <table className="ws-hot2"><thead><tr><th>Date</th><th>Scenario</th><th>File</th><th>Check</th><th>Against current inputs</th></tr></thead>
      <tbody>{hist.map((e, i) => { const [t, c] = matchOf(e); return <tr key={i}><td>{when(e.at)}</td><td>{e.scenarioName}</td><td className="ws-hof">{e.file}</td>
        <td className={e.check?.ok ? 's-ok' : 's-na'}>{e.check ? `${e.check.ok ? 'passed' : 'failed'} · ${Math.round(e.check.itKW + e.check.equipKW)} kW · ${e.check.supply_m3s.toFixed(1)} m³/s` : 'not recorded'}</td><td className={`s-${c}`}>{t}</td></tr>; })}</tbody></table>
      : <p className="ws-hon">No OpenFOAM case exported in this project.</p>}
    {btns}
  </div>;
}
