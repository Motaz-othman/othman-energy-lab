// Duct Sizing Calculator (React island). The engine (src/lib/ductcalc) works in SI; this component converts for
// display and input. Lock any two of airflow, velocity, friction rate and diameter; the other two are calculated.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MATERIALS, CUSTOM_ID, CONFIG, context, solve, rectFromDe, rectState, roundState, neighbours, SIZES_SI, SIZES_IP,
  runLoss, lock, unit, toSI, fromSI,
} from '../lib/ductcalc';
import './duct.css';

const KEY_UNITS = 'oel-units';   // shared with the other tools: 'si' | 'us'
const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };

const FIELDS = [
  { k: 'Q', q: 'Q', name: 'Airflow' },
  { k: 'S', q: 'S', name: 'Friction rate' },
  { k: 'V', q: 'V', name: 'Velocity' },
  { k: 'D', q: 'D', name: 'Diameter' },
];
// default decimals by quantity and system (the "Auto" setting)
const DEC = { SI: { Q: 0, V: 2, S: 2, D: 0, L: 1, T: 1, Z: 0, P: 1, Pt: 0, eps: 3, rho: 3 }, IP: { Q: 0, V: 0, S: 3, D: 1, L: 0, T: 1, Z: 0, P: 3, Pt: 2, eps: 5, rho: 4 } };
const DEFAULTS = { SI: { Q: 1, S: 1 }, IP: { Q: 2000 * 0.00047194745, S: 0.1 * 249.0889 / 30.48 } };

const parse = (s) => { const t = String(s).trim().replace(/\s/g, ''); const v = parseFloat(/^-?\d*,\d+$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '')); return isFinite(v) ? v : NaN; };
const nf = (x, d) => (x == null || !isFinite(x) ? '–' : Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const plain = (x, d) => (x == null || !isFinite(x) ? '' : String(+Number(x).toFixed(d)));
const sig = (x) => (x == null || !isFinite(x) ? '' : String(+Number(x).toPrecision(7)));

export default function DuctCalc() {
  const [sys, setSys] = useState('SI');
  const [m3h, setM3h] = useState(false);
  const [mat, setMat] = useState(CONFIG.material);
  const [epsMm, setEpsMm] = useState(0.09);
  const [tempC, setTempC] = useState(CONFIG.tempC);
  const [altM, setAltM] = useState(CONFIG.altitudeM);
  const [dec, setDec] = useState('auto');
  const [locks, setLocks] = useState(['Q', 'S']);
  const [vals, setVals] = useState({ ...DEFAULTS.SI });
  const [edit, setEdit] = useState({});           // text being typed, by field
  const [tab, setTab] = useState('round');
  const [rmode, setRmode] = useState('A');        // 'A': fix side A, solve B; 'AB': both sides entered
  const [ra, setRa] = useState(0.5), [rb, setRb] = useState(0.3), [rround, setRround] = useState(true);
  const [lenM, setLenM] = useState(30);
  const [fits, setFits] = useState([{ id: 1, name: 'Elbow, 90°', C: 0.3, qty: 2 }]);
  const [pvFrom, setPvFrom] = useState('round');
  const [note, setNote] = useState('');
  const timers = useRef({});

  // first load: the shared unit choice, then a shared link (if any)
  useEffect(() => {
    const u = store.get(KEY_UNITS) === 'us' ? 'IP' : 'SI';
    const p = new URLSearchParams(location.search);
    if (p.has('l')) {
      const S = p.get('u') === 'ip' ? 'IP' : 'SI', n = (k, d) => (p.has(k) && isFinite(+p.get(k)) ? +p.get(k) : d);
      setSys(S); setM3h(p.get('qh') === '1'); setMat(p.get('m') || CONFIG.material); setEpsMm(n('e', 0.09)); setTempC(n('t', CONFIG.tempC)); setAltM(n('z', 0));
      const l = (p.get('l') || 'QS').split('').filter((x) => 'QVSD'.includes(x)).slice(0, 2); if (l.length === 2 && l[0] !== l[1]) setLocks(l);
      const v = {}; ['Q', 'V', 'S', 'D'].forEach((k) => { if (p.has(k)) v[k] = +p.get(k); }); setVals(v);
      setTab(['round', 'rect', 'fit'].includes(p.get('tab')) ? p.get('tab') : 'round');
      setRmode(p.get('rm') === 'AB' ? 'AB' : 'A'); setRa(n('ra', 0.5)); setRb(n('rb', 0.3)); setRround(p.get('rr') !== '0'); setLenM(n('L', 30)); setPvFrom(p.get('pv') === 'rect' ? 'rect' : 'round');
      if (p.has('f')) setFits(p.get('f').split('|').filter(Boolean).map((s) => { const [name, C, qty] = s.split('~'); return { id: Math.random(), name: decodeURIComponent(name || ''), C: +C || 0, qty: +qty || 0 }; }));
      if (p.has('d')) setDec(p.get('d'));
    } else if (u === 'IP') { setSys('IP'); setVals({ ...DEFAULTS.IP }); }
  }, []);

  const changeSys = (s) => { setSys(s); setEdit({}); store.set(KEY_UNITS, s === 'IP' ? 'us' : 'si'); };
  const D = (q) => (dec === 'auto' ? DEC[sys][q] : +dec);
  const U = (q) => unit(sys, q, m3h).label;
  const show = (q, x) => fromSI(sys, q, x, m3h);
  const fmt = (q, x, d = D(q)) => nf(show(q, x), d);

  // ---- calculation (cheap; inputs are debounced while typing) ----
  const out = useMemo(() => {
    const o = { err: null, r: null, rect: null, rectErr: null, nb: null, run: null };
    let ctx;
    try { ctx = context(mat, tempC, altM, mat === CUSTOM_ID ? epsMm : undefined); } catch (e) { o.err = e.message; return o; }
    o.ctx = ctx;
    try { o.r = solve(locks, vals, ctx); } catch (e) { o.err = e.message; return o; }
    const sizes = sys === 'SI' ? SIZES_SI : SIZES_IP, nb = neighbours(o.r.D, sizes);
    o.nb = [nb.smaller, nb.larger].filter((x) => x != null).map((d) => roundState(o.r.Q, d, ctx));
    try {
      if (!(ra > 0)) throw new Error('Enter side A.');
      if (rmode === 'A') o.rect = rectFromDe(o.r.D, ra, o.r.Q, ctx, rround ? (sys === 'SI' ? CONFIG.roundStepSI : CONFIG.roundStepIP) : undefined);
      else { if (!(rb > 0)) throw new Error('Enter side B.'); o.rect = rectState(ra, rb, o.r.Q, ctx); }
    } catch (e) { o.rectErr = e.message; }
    const src = pvFrom === 'rect' && o.rect ? o.rect : o.r;
    try { o.run = { ...runLoss(src.S, lenM, fits, src.Pv), src: pvFrom === 'rect' && o.rect ? 'rect' : 'round', Pv: src.Pv, S: src.S }; } catch (e) { o.run = { err: e.message }; }
    return o;
  }, [mat, epsMm, tempC, altM, locks, vals, ra, rb, rmode, rround, lenM, fits, pvFrom, sys]);

  // ---- field editing ----
  const commit = (k, q, text) => {
    const v = parse(text);
    if (k === 'T') setTempC(isFinite(v) ? toSI(sys, 'T', v) : NaN);
    else if (k === 'Z') setAltM(isFinite(v) ? toSI(sys, 'Z', v) : NaN);
    else if (k === 'eps') setEpsMm(isFinite(v) ? toSI(sys, 'eps', v) * 1000 : NaN);
    else if (k === 'ra') setRa(isFinite(v) ? toSI(sys, 'D', v) : NaN);
    else if (k === 'rb') setRb(isFinite(v) ? toSI(sys, 'D', v) : NaN);
    else if (k === 'L') setLenM(isFinite(v) ? toSI(sys, 'L', v) : NaN);
    else setVals((p) => ({ ...p, [k]: isFinite(v) ? toSI(sys, q, v, m3h) : NaN }));
  };
  const onType = (k, q, text) => {
    setEdit((p) => ({ ...p, [k]: text }));
    clearTimeout(timers.current[k]); timers.current[k] = setTimeout(() => commit(k, q, text), 180);
  };
  const onBlur = (k, q) => { if (edit[k] == null) return; clearTimeout(timers.current[k]); commit(k, q, edit[k]); setEdit((p) => { const n = { ...p }; delete n[k]; return n; }); };
  const doLock = (k) => {
    if (locks.includes(k)) return;
    // keep the field's current (calculated) value as the fixed value
    if (out.r) setVals((p) => ({ ...p, [k]: out.r[k] }));
    setLocks((l) => lock(l, k));
  };
  const val = (k, q, si) => (edit[k] != null ? edit[k] : plain(show(q, si), D(q) + (q === 'D' && sys === 'SI' ? 0 : 1)));
  const numIn = (k, q, si, props = {}) => (
    <input type="text" inputMode="decimal" autoComplete="off" spellCheck="false" value={val(k, q, si)}
      onChange={(e) => onType(k, q, e.target.value)} onBlur={() => onBlur(k, q)} {...props} />);

  // ---- outputs ----
  const r = out.r, rc = out.rect;
  const fitPv = out.run && !out.run.err ? out.run.Pv : null;
  const roundTxt = (d) => (sys === 'SI' ? `${nf(d * 1000, 0)} mm` : `${nf(d / 0.0254, 0)} in`);

  const lines = () => {
    if (!r) return '';
    const L = [`Duct sizing (${sys === 'SI' ? 'SI' : 'I-P'}) · Othman Energy Lab`,
      `Air: ${fmt('T', tempC)} ${U('T')}, altitude ${fmt('Z', altM)} ${U('Z')}, density ${fmt('rho', out.ctx.rho)} ${U('rho')}`,
      `Material: ${mat === CUSTOM_ID ? `custom, roughness ${nf(show('eps', epsMm / 1000), D('eps'))} ${U('eps')}` : MATERIALS.find((x) => x.id === mat).name}`,
      `Fixed: ${locks.map((k) => FIELDS.find((f) => f.k === k).name.toLowerCase()).join(' and ')}`,
      `Round duct: ${fmt('D', r.D)} ${U('D')} · airflow ${fmt('Q', r.Q)} ${U('Q')} · velocity ${fmt('V', r.V)} ${U('V')} · friction ${fmt('S', r.S)} ${U('S')} · velocity pressure ${fmt('P', r.Pv)} ${U('P')}`];
    if (rc) L.push(`Rectangular: ${fmt('D', rc.a)} × ${fmt('D', rc.b)} ${U('D')} (De ${fmt('D', rc.De)} ${U('D')}, aspect ${nf(rc.aspect, 1)}:1) · velocity ${fmt('V', rc.V)} ${U('V')} · friction ${fmt('S', rc.S)} ${U('S')}`);
    if (out.run && !out.run.err) L.push(`Duct run: ${fmt('L', lenM)} ${U('L')} straight ${fmt('P', out.run.straight)} + fittings ${fmt('P', out.run.fittings)} = ${fmt('P', out.run.total)} ${U('P')}`);
    return L.join('\n');
  };
  const link = () => {
    const p = new URLSearchParams({ u: sys === 'IP' ? 'ip' : 'si', m: mat, t: sig(tempC), z: sig(altM), l: locks.join(''), tab, rm: rmode, ra: sig(ra), rb: sig(rb), rr: rround ? '1' : '0', L: sig(lenM), pv: pvFrom, d: dec });
    if (m3h) p.set('qh', '1'); if (mat === CUSTOM_ID) p.set('e', sig(epsMm));
    locks.forEach((k) => p.set(k, sig(vals[k])));
    p.set('f', fits.map((f) => `${encodeURIComponent(f.name)}~${f.C}~${f.qty}`).join('|'));
    return `${location.origin}${location.pathname}?${p}`;
  };
  const copy = async (text, msg) => {
    try { await navigator.clipboard.writeText(text); setNote(msg); }
    catch (e) { window.prompt('Copy:', text); }
    setTimeout(() => setNote(''), 2500);
  };

  // ---- one row of the round-duct box: label, value, unit, Fix ----
  const row = ({ k, q, name }) => {
    const on = locks.includes(k);
    return (
      <div key={k} className={`dz-r${on ? ' on' : ''}`}>
        <label htmlFor={`dc-${k}`}>{name}</label>
        {numIn(k, q, on ? vals[k] : r ? r[k] : NaN, {
          id: `dc-${k}`, readOnly: !on, className: 'dz-v', 'aria-describedby': 'dc-help',
          title: on ? 'Fixed value' : 'Calculated: click to fix it',
          onClick: on ? undefined : () => doLock(k), onKeyDown: on ? undefined : (e) => { if (e.key === 'Enter') doLock(k); },
        })}
        <span className="dz-u">{U(q)}</span>
        <label className="dz-fix" title={on ? 'Fixed: fix another value to free this one' : 'Fix this value'}>
          <input type="checkbox" checked={on} onChange={() => doLock(k)} aria-label={`Fix ${name.toLowerCase()}`} /><span>Fix</span>
        </label>
      </div>);
  };
  const outRow = (name, value, u, cls = '') => (
    <div className={`dz-r dz-o ${cls}`}><span className="dz-l">{name}</span><output className="dz-v">{value}</output><span className="dz-u">{u}</span><span /></div>);
  const inRow = (id, name, k, q, si, u) => (
    <div className="dz-r dz-i"><label htmlFor={id}>{name}</label>{numIn(k, q, si, { id, className: 'dz-v' })}<span className="dz-u">{u}</span><span /></div>);
  const msgs = [out.err, ...(r ? r.warnings : []), out.rectErr && r ? out.rectErr : null, ...(rc ? rc.warnings.filter((w) => !(r && r.warnings.includes(w))) : [])].filter(Boolean);

  return (
    <div className="dz">
      <div className="casebar dz-title">
        <b className="cbtitle">Duct Sizing Calculator</b>
        <div className="unitsw" role="group" aria-label="Units"><span>Units</span>
          <button type="button" aria-pressed={sys === 'SI'} onClick={() => changeSys('SI')} title="SI: L/s, m/s, Pa/m, mm">SI</button>
          <button type="button" aria-pressed={sys === 'IP'} onClick={() => changeSys('IP')} title="I-P: cfm, fpm, in. wg/100 ft, in">I-P</button></div>
        <span className="cbact">
          <button type="button" onClick={() => copy(lines(), 'Results copied')} disabled={!r}>Copy results</button>
          <button type="button" onClick={() => copy(link(), 'Link copied')}>Share link</button>
          <button type="button" onClick={() => window.print()} disabled={!r}>Print / PDF</button>
        </span>
        <span className="dc-note" role="status" aria-live="polite">{note}</span>
      </div>

      <div className="dz-tools" aria-label="Air and duct">
        <div className="dz-t dz-mat"><label htmlFor="dc-mat">Duct material</label>
          <select id="dc-mat" value={mat} onChange={(e) => setMat(e.target.value)}>
            {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.name} (ε {sys === 'SI' ? `${m.epsMm} mm` : `${nf(m.epsMm / 304.8, 5)} ft`})</option>)}
            <option value={CUSTOM_ID}>Custom roughness</option>
          </select></div>
        {mat === CUSTOM_ID && <div className="dz-t"><label htmlFor="dc-eps">Roughness ε</label><span className="dz-iu">{numIn('eps', 'eps', epsMm / 1000, { id: 'dc-eps' })}<span>{U('eps')}</span></span></div>}
        <div className="dz-t"><label htmlFor="dc-T">Air temperature</label><span className="dz-iu">{numIn('T', 'T', tempC, { id: 'dc-T' })}<span>{U('T')}</span></span></div>
        <div className="dz-t"><label htmlFor="dc-Z">Altitude</label><span className="dz-iu">{numIn('Z', 'Z', altM, { id: 'dc-Z' })}<span>{U('Z')}</span></span></div>
        {sys === 'SI' && <div className="dz-t"><label htmlFor="dc-qu">Airflow in</label><select id="dc-qu" value={m3h ? 'h' : 's'} onChange={(e) => { setM3h(e.target.value === 'h'); setEdit({}); }}><option value="s">L/s</option><option value="h">m³/h</option></select></div>}
        <div className="dz-t"><label htmlFor="dc-dec">Decimals</label><select id="dc-dec" value={dec} onChange={(e) => { setDec(e.target.value); setEdit({}); }}><option value="auto">Auto</option>{[0, 1, 2, 3, 4].map((d) => <option key={d} value={d}>{d}</option>)}</select></div>
      </div>

      <div className="dz-body">
        <fieldset className="dz-box">
          <legend>Round duct</legend>
          <p className="dz-hint" id="dc-help">Fix any two values; the other two are calculated.</p>
          {FIELDS.map((f) => row(f))}
          <div className="dz-sep" />
          {outRow('Velocity pressure', r ? fmt('P', r.Pv) : '–', U('P'))}
          {outRow('Area', r ? nf(sys === 'SI' ? r.area : r.area / 0.09290304, sys === 'SI' ? 4 : 3) : '–', sys === 'SI' ? 'm²' : 'ft²')}
          {outRow('Reynolds number', r ? nf(r.Re, 0) : '–', r ? r.regime : '')}
          {outRow('Friction factor f', r ? nf(r.f, 5) : '–', '')}
        </fieldset>

        <fieldset className="dz-box">
          <legend>Rectangular duct</legend>
          <div className="dz-radio" role="radiogroup" aria-label="Rectangle input">
            <label><input type="radio" name="dz-rm" checked={rmode === 'A'} onChange={() => setRmode('A')} /> Fix side A, size side B</label>
            <label><input type="radio" name="dz-rm" checked={rmode === 'AB'} onChange={() => setRmode('AB')} /> Check both sides</label>
          </div>
          {outRow('Airflow', r ? fmt('Q', r.Q) : '–', U('Q'))}
          {inRow('dc-ra', 'Side A', 'ra', 'D', ra, U('D'))}
          {rmode === 'AB'
            ? inRow('dc-rb', 'Side B', 'rb', 'D', rb, U('D'))
            : outRow('Side B', rc ? fmt('D', rc.b) : '–', U('D'), 'hi')}
          {rmode === 'A' && <div className="dz-r dz-chk"><span /><label><input type="checkbox" checked={rround} onChange={(e) => setRround(e.target.checked)} /> Round side B up to {sys === 'SI' ? '50 mm' : '2 in'}{rc && rround && Math.abs(rc.b - rc.bExact) > 1e-9 ? ` (exact ${fmt('D', rc.bExact, D('D') + 1)})` : ''}</label></div>}
          <div className="dz-sep" />
          {outRow('Equivalent diameter', rc ? fmt('D', rc.De) : '–', U('D'))}
          {outRow('Velocity', rc ? fmt('V', rc.V) : '–', U('V'))}
          {outRow('Friction rate', rc ? fmt('S', rc.S) : '–', U('S'))}
          {outRow('Velocity pressure', rc ? fmt('P', rc.Pv) : '–', U('P'))}
          {outRow('Aspect ratio', rc ? `${nf(rc.aspect, 1)} : 1` : '–', rc ? (rc.aspect > CONFIG.maxAspect ? 'above 4:1' : '') : '', rc && rc.aspect > CONFIG.maxAspect ? 'bad' : '')}
          <p className="dz-hint">Equal friction to the round duct at the same airflow. Velocity uses the actual area A × B.</p>
        </fieldset>

        <fieldset className="dz-box">
          <legend>Standard round sizes</legend>
          <table className="dz-tb"><thead><tr><th>Diameter</th><th>Velocity<small>{U('V')}</small></th><th>Friction<small>{U('S')}</small></th><th>Vel. pressure<small>{U('P')}</small></th></tr></thead>
            <tbody>{(out.nb || []).map((n) => <tr key={n.D}><td>{roundTxt(n.D)}</td><td>{fmt('V', n.V)}</td><td>{fmt('S', n.S)}</td><td>{fmt('P', n.Pv)}</td></tr>)}</tbody></table>
          <p className="dz-hint">{sys === 'SI' ? 'EN 1506 metric spiral sizes' : 'US round duct sizes'} at the same airflow.</p>
        </fieldset>

        <fieldset className="dz-box">
          <legend>Duct run and fittings</legend>
          <div className="dz-radio" role="radiogroup" aria-label="Duct for the run">
            <label><input type="radio" name="dz-pv" checked={pvFrom === 'round'} onChange={() => setPvFrom('round')} /> Round duct</label>
            <label><input type="radio" name="dz-pv" checked={pvFrom === 'rect'} disabled={!rc} onChange={() => setPvFrom('rect')} /> Rectangular duct</label>
          </div>
          {inRow('dc-L', 'Straight length', 'L', 'L', lenM, U('L'))}
          <table className="dz-tb dz-ft"><thead><tr><th>Fitting</th><th>C</th><th>Qty</th><th>Loss<small>{U('P')}</small></th><th><span className="vh">Remove</span></th></tr></thead>
            <tbody>{fits.map((f, i) => {
              const up = (k, v) => setFits((a) => a.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
              return <tr key={f.id}>
                <td><input type="text" value={f.name} aria-label={`Fitting ${i + 1} name`} onChange={(e) => up('name', e.target.value)} /></td>
                <td><input type="text" inputMode="decimal" defaultValue={f.C} aria-label={`Fitting ${i + 1} loss coefficient C`} onChange={(e) => up('C', Math.max(0, parse(e.target.value) || 0))} /></td>
                <td><input type="text" inputMode="decimal" defaultValue={f.qty} aria-label={`Fitting ${i + 1} quantity`} onChange={(e) => up('qty', Math.max(0, parse(e.target.value) || 0))} /></td>
                <td>{fitPv != null ? fmt('P', f.C * f.qty * fitPv) : '–'}</td>
                <td><button type="button" className="dz-x" aria-label={`Remove fitting ${i + 1}`} onClick={() => setFits((a) => a.filter((_, j) => j !== i))}>×</button></td></tr>; })}</tbody></table>
          <button type="button" className="dz-add" onClick={() => setFits((a) => [...a, { id: Math.random(), name: 'Fitting', C: 0, qty: 1 }])}>+ Add fitting</button>
          <div className="dz-sep" />
          {outRow('Straight duct', out.run && !out.run.err ? fmt('P', out.run.straight) : '–', U('P'))}
          {outRow('Fittings (Δp = C × Pv)', out.run && !out.run.err ? fmt('P', out.run.fittings) : '–', U('P'))}
          {outRow('Total', out.run && !out.run.err ? fmt('P', out.run.total) : '–', U('P'), 'hi')}
        </fieldset>
      </div>

      <div className="dz-status" role="status" aria-live="polite">
        {out.ctx && <span>Air {fmt('T', tempC)} {U('T')} · {fmt('Z', altM)} {U('Z')} · ρ {fmt('rho', out.ctx.rho)} {U('rho')} · μ {nf(out.ctx.mu * 1e6, 2)} µPa·s · ε {mat === CUSTOM_ID ? nf(show('eps', epsMm / 1000), D('eps')) : nf(show('eps', out.ctx.eps), D('eps'))} {U('eps')}</span>}
        {msgs.length > 0 ? <ul className={out.err ? 'err' : 'warn'}>{msgs.map((m) => <li key={m}>{m}</li>)}</ul> : r && <span className="ok">Ready</span>}
      </div>

      {r && <section className="dc-print" aria-hidden="true">
        <h2>Duct sizing results</h2>
        <pre>{lines()}</pre>
        <table className="dz-tb"><thead><tr><th>Fitting</th><th>C</th><th>Qty</th><th>Loss ({U('P')})</th></tr></thead><tbody>{fits.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.C}</td><td>{f.qty}</td><td>{fitPv != null ? fmt('P', f.C * f.qty * fitPv) : '–'}</td></tr>)}</tbody></table>
        <p>Screening-level calculation, ASHRAE Fundamentals duct design method. oenergylab.com</p>
      </section>}
    </div>);
}
