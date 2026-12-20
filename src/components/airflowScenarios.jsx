// Scenario manager UI for the Data Hall Airflow Simulation: scenario list (add, duplicate, rename, delete, compare),
// type-specific tools (worst-case unit failure, maximum rack density search, mitigation base) and the side-by-side
// comparison (plan maps, ΔT difference maps, KPIs, rack inlet chart).
import { useEffect, useRef, useState } from 'react';
import { SCEN_TYPES, kpis, rackIds } from '../lib/airflowsim/scenarios';
import { sampleT } from '../lib/airflowsim/field';
import { drawView, viewHeight } from './airflowDraw.js';

const TYPE = Object.fromEntries(SCEN_TYPES);
const fmtN = (v, d) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
export const SERIES = ['#0b5cad', '#c2410c', '#15803d'];

export function ScenarioBar({ scen, act, setAct, recOf, savedOf, cmp, setCmp, onAdd, onDup, onRename, onDelete, onType, busy, onRunMissing, children }) {
  const [edit, setEdit] = useState(null), [txt, setTxt] = useState(''), [newType, setNewType] = useState('failure');
  const toggleCmp = (id) => setCmp((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-3)));
  const cur = scen.find((s) => s.id === act) ?? scen[0];
  return <div className="af-scn">
    <div className="af-scnh"><b>Scenarios</b><span>{scen.length} · compare up to 3</span></div>
    <table className="af-scnt"><tbody>{scen.map((s, n) => { const r = recOf(s); return <tr key={s.id} className={s.id === act ? 'on' : ''}>
      <td className="c"><input type="checkbox" checked={cmp.includes(s.id)} onChange={() => toggleCmp(s.id)} aria-label={`Compare ${s.name}`} style={{ accentColor: SERIES[cmp.indexOf(s.id)] }} /></td>
      <td className="nm">{edit === s.id
        ? <input autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => { onRename(s.id, txt.trim() || s.name); setEdit(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEdit(null); }} aria-label="Scenario name" />
        : <button type="button" className="af-scnb" onClick={() => setAct(s.id)} disabled={!!busy} aria-pressed={s.id === act}>{s.name}</button>}</td>
      <td className="ty">{TYPE[s.type]}</td>
      {(() => { const v = !r && savedOf ? savedOf(s) : null;   // result kept in the project file: current (summary only) or outdated
        return v ? <td className={`st ${v.status.state === 'current' ? 'ok' : ''}`} title={v.status.reason}>{`${fmtN(v.summary.maxServer, 1)}° ${v.status.state === 'current' ? 'saved' : 'outdated'}`}</td>
          : <td className={`st ${r ? 'ok' : ''}`}>{r ? `${fmtN(kpis(r).maxServer, 1)}°` : 'not run'}</td>; })()}
    </tr>; })}</tbody></table>
    {(() => { const miss = cmp.filter((id) => { const x = scen.find((y) => y.id === id); return x && !recOf(x); }).length;
      return cmp.length > 1 && miss > 0 && onRunMissing ? <div className="af-scna"><span>{cmp.length} selected for the report comparison</span><button type="button" className="af-btn" onClick={onRunMissing} disabled={!!busy}>Run {miss} not run</button></div> : null; })()}
    <div className="af-scna">
      <select value={newType} onChange={(e) => setNewType(e.target.value)} aria-label="New scenario type">{SCEN_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <button type="button" className="af-btn" onClick={() => onAdd(newType)} disabled={!!busy}>+ Add</button>
      <button type="button" className="af-link" onClick={() => onDup(act)} disabled={!!busy}>Duplicate</button>
      <button type="button" className="af-link" onClick={() => { setEdit(act); setTxt(cur.name); }}>Rename</button>
      <button type="button" className="af-link" onClick={() => onDelete(act)} disabled={scen.length < 2 || !!busy}>Delete</button>
    </div>
    <div className="af-r af-segr"><label htmlFor="aScT">Type of “{cur.name}”</label>
      <select id="aScT" value={cur.type} onChange={(e) => onType(act, e.target.value)} disabled={!!busy}>{SCEN_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
    {children}
  </div>;
}

/** Type-specific tools of the active scenario. */
export function ScenarioTools({ s, scen, rec, lim, fT, busy, onWorst, onSearch, onBase }) {
  const ids = rackIds(s.inp);
  const hottest = rec?.sum?.res?.worst?.id;
  const [rack, setRack] = useState(s.rack ?? hottest ?? ids[0]);
  useEffect(() => { if (!ids.includes(rack)) setRack(ids[0]); }, [ids.length]);
  if (s.type === 'normal' || s.type === 'load') return null;
  if (s.type === 'failure') return <div className="af-scx">
    <button type="button" className="af-btn" onClick={onWorst} disabled={!!busy}>Find worst case</button>
    {s.worst && <table className="af-xl af-mini"><thead><tr><th>Unit off</th><th>Max server inlet</th></tr></thead>
      <tbody>{s.worst.map((w) => <tr key={w.unit} className={w.unit === s.worst.reduce((a, x) => (x.tMax > a.tMax ? x : a)).unit ? 'hl' : ''}><td>{w.name}</td><td className="v">{fT(w.tMax)}</td></tr>)}</tbody></table>}
  </div>;
  if (s.type === 'density') {
    const r = s.search;
    return <div className="af-scx">
      <div className="af-r af-segr"><label htmlFor="aDsR">Rack to load</label><select id="aDsR" value={rack} onChange={(e) => setRack(e.target.value)}>{ids.map((id) => <option key={id} value={id}>{id}{id === hottest ? ' (hottest)' : ''}</option>)}</select></div>
      <button type="button" className="af-btn" onClick={() => onSearch(rack)} disabled={!!busy}>Search max density (≤ {fT(lim.recMax, 0)})</button>
      {r && <><p className="af-check"><b>{r.status === 'fails-low' ? `${r.rack} fails even at low load` : r.status === 'cap' ? `${r.rack}: passes up to the ${r.kW} kW cap` : `${r.rack}: max ${fmtN(r.kW, 1)} kW`}</b> · {r.runs} runs · limit {fT(r.limit, 1)}</p>
        <table className="af-xl af-mini"><thead><tr><th>Run</th><th>Rack load</th><th>Max server inlet</th><th>Status</th></tr></thead>
          <tbody>{r.history.map((h, n) => <tr key={n}><td className="no">{n + 1}</td><td className="v">{fmtN(h.kW, 1)} kW</td><td className="v">{fT(h.tMax)}</td><td className={`st x-${h.pass ? 'ok' : 'fail'}`}>{h.pass ? 'PASS' : 'FAIL'}</td></tr>)}</tbody></table></>}
    </div>;
  }
  if (s.type === 'mitigation') return <div className="af-scx">
    <div className="af-r af-segr"><label htmlFor="aMB">Base scenario</label><select id="aMB" value={s.baseId ?? ''} onChange={(e) => onBase(+e.target.value)}>
      {scen.filter((x) => x.id !== s.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
  </div>;
  return null;
}

/** Small plan map of one run (temperature, or a difference field). */
function MiniMap({ rec, z, scalar, label, sys }) {
  const box = useRef(null), cv = useRef(null);
  const [w, setW] = useState(300);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(Math.max(160, Math.floor(el.clientWidth)))); ro.observe(el); return () => ro.disconnect(); }, []);
  const h = viewHeight(rec.model, 'plan', w);
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawView(ctx, w, h, rec.model, rec, { view: 'plan', cut: z, vectors: 0, scalar, theme: 'dark', triad: false, fmtT: (t) => `${fmtN(t, 1)}`, fmtL: (m) => `${fmtN(m, 1)} m`, scaleBar: sys === 'SI' ? { len: 5, label: '5 m' } : { len: 6.096, label: '20 ft' } });
  }, [rec, z, w, h, scalar, sys]);
  return <div className="af-mini-map" ref={box}><canvas ref={cv} style={{ width: `${w}px`, height: `${h}px` }} role="img" aria-label={label} /></div>;
}

/** Side-by-side comparison of up to 3 scenarios; the first one is the reference for the ΔT maps and the changes. */
export function ScenarioCompare({ list, z, lim, fT, fdT, fQ, fP, sys, onRunMissing, busy }) {
  const ran = list.filter((x) => x.rec);
  const missing = list.length - ran.length;
  const ref = ran[0];
  const K = ran.map((x) => kpis(x.rec));
  const rows = [
    ['Max rack inlet', (k) => fT(k.maxInlet), (k) => k.maxInlet, 'T'],
    ['Max server inlet', (k) => fT(k.maxServer), (k) => k.maxServer, 'T'],
    ['RCI HI', (k) => `${fmtN(Math.max(0, k.rciHi), 0)} %`, (k) => k.rciHi, '%'],
    ['RTI', (k) => `${fmtN(k.rti, 0)} %`, (k) => k.rti, '%'],
    ['Airflow ratio', (k) => fmtN(k.ar, 2), (k) => k.ar, ''],
    ['Units running', (k) => String(k.running), (k) => k.running, ''],
    ['Airflow per unit', (k) => fQ(k.qEach), (k) => k.qEach, 'Q'],
    ['Heat to room air', (k) => `${fmtN(k.heatKW, 0)} kW`, (k) => k.heatKW, 'kW'],
    ['Return air', (k) => fT(k.tRet), (k) => k.tRet, 'T'],
    ['Min cold-to-hot ΔP', (k) => fP(k.minDP), (k) => k.minDP, 'Pa'],
  ];
  const delta = (v, u) => (!Number.isFinite(v) ? '–' : u === 'T' ? `${v > 0 ? '+' : ''}${fdT(v)}` : u === 'Q' ? `${v > 0 ? '+' : ''}${fQ(v)}` : u === 'Pa' ? `${v > 0 ? '+' : ''}${fP(v)}` : `${v > 0 ? '+' : ''}${fmtN(v, u === '' ? 2 : 0)}${u === '%' ? ' %' : u === 'kW' ? ' kW' : ''}`);
  const diffSc = (x) => ({ kind: 'dT', at: (a, b, c) => sampleT(x.rec.field, a, b, c) - sampleT(ref.rec.field, a, b, c), lo: -4, hi: 4, bands: 16 });
  return <div className="af-sheet af-cmp">
    <div className="af-shead"><h3>Scenarios compared</h3><span>{list.map((x) => x.s.name).join(' · ')} · plan at {fmtN(z, 1)} m</span>
      {missing > 0 && <span className="af-xp"><button type="button" onClick={onRunMissing} disabled={!!busy}>Run {missing} not run</button></span>}</div>
    {ran.length > 0 && <>
      <div className="af-cmpmaps" style={{ gridTemplateColumns: `repeat(${ran.length}, minmax(0, 1fr))` }}>
        {ran.map((x, n) => <figure key={x.s.id}><figcaption><i style={{ background: SERIES[list.indexOf(x)] }} />{x.s.name}</figcaption><MiniMap rec={x.rec} z={z} scalar={null} sys={sys} label={`${x.s.name}: air temperature, plan`} /></figure>)}
      </div>
      {ran.length > 1 && <><div className="af-chartbar"><b>ΔT vs {ref.s.name} (blue cooler, red warmer, ±4 K)</b></div>
        <div className="af-cmpmaps" style={{ gridTemplateColumns: `repeat(${ran.length}, minmax(0, 1fr))` }}>
          {ran.map((x, n) => n === 0 ? <figure key={x.s.id} className="af-refcap"><figcaption>{x.s.name} = reference</figcaption></figure>
            : <figure key={x.s.id}><figcaption>{x.s.name} − {ref.s.name}</figcaption><MiniMap rec={x.rec} z={z} scalar={diffSc(x)} sys={sys} label={`Temperature difference ${x.s.name} minus ${ref.s.name}`} /></figure>)}
        </div></>}
      <table className="af-xl af-cmpt"><thead><tr><th>Parameter</th>{ran.map((x) => <th key={x.s.id}>{x.s.name}</th>)}{ran.length > 1 && ran.slice(1).map((x) => <th key={`d${x.s.id}`}>Δ {x.s.name}</th>)}</tr></thead>
        <tbody>{rows.map(([name, f, v, u]) => <tr key={name}><td>{name}</td>{K.map((k, n) => <td key={n} className="v">{f(k)}</td>)}
          {K.slice(1).map((k, n) => { const d = v(k) - v(K[0]); const worse = (u === 'T' && d > 0.05) || (name === 'RCI HI' && d < -0.5); const better = (u === 'T' && d < -0.05) || (name === 'RCI HI' && d > 0.5);
            return <td key={`d${n}`} className={`v ${worse ? 'x-fail' : better ? 'x-ok' : ''}`}>{delta(d, u)}</td>; })}</tr>)}
          <tr><td>Verdict</td>{ran.map((x) => <td key={x.s.id} className={`st x-${x.rec.sum.res.verdict === 'pass' ? 'ok' : x.rec.sum.res.verdict === 'warning' ? 'check' : 'fail'}`}>{x.rec.sum.res.verdict.toUpperCase()}</td>)}{ran.slice(1).map((x) => <td key={`d${x.s.id}`} />)}</tr>
        </tbody></table>
      <div className="af-chartbar"><b>Rack inlets, all racks</b></div>
      <InletChart ran={ran} list={list} lim={lim} fT={fT} />
    </>}
    {ran.length === 0 && <p className="af-note af-pad">Run the scenarios to compare them.</p>}
  </div>;
}

function InletChart({ ran, list, lim, fT }) {
  const W = 640, H = 170, L = 40, B = 22, top = 10;
  const n = Math.max(...ran.map((x) => x.rec.sum.racks.length));
  const all = ran.flatMap((x) => x.rec.sum.racks.map((r) => r.tIn));
  const vMax = Math.max(lim.allMax + 1, ...all) + 0.5, vMin = Math.min(lim.recMin - 1, ...all) - 0.5;
  const y = (v) => top + (H - top - B) * (1 - (v - vMin) / (vMax - vMin)), px = (i) => L + ((W - L - 8) * (i + 0.5)) / n;
  const ticks = []; for (let t = Math.ceil(vMin / 2) * 2; t <= vMax; t += 2) ticks.push(t);
  const ids = ran[0].rec.sum.racks.map((r) => r.id);
  return <svg className="af-chart af-cmpchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rack inlet temperature of every rack, per scenario">
    {ticks.map((t) => <g key={t}><line x1={L} x2={W - 4} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 4} y={y(t) + 3} textAnchor="end">{fT(t, 0).replace(/ .*/, '')}</text></g>)}
    <line x1={L} x2={W - 4} y1={y(lim.recMax)} y2={y(lim.recMax)} className="lim" /><text x={W - 6} y={y(lim.recMax) - 4} textAnchor="end" className="limt">pass limit {fT(lim.recMax, 0)}</text>
    {ran.map((x) => <polyline key={x.s.id} fill="none" stroke={SERIES[list.indexOf(x)]} strokeWidth="1.6" points={x.rec.sum.racks.map((r, i) => `${px(i).toFixed(1)},${y(r.tIn).toFixed(1)}`).join(' ')} />)}
    {ids.map((id, i) => (i % Math.max(1, Math.ceil(n / 12)) === 0) && <text key={id} x={px(i)} y={H - 6} textAnchor="middle">{id}</text>)}
  </svg>;
}
