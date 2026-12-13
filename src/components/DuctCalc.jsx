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
  { k: 'Q', q: 'Q', name: 'Flow rate' },
  { k: 'S', q: 'S', name: 'Head loss' },
  { k: 'V', q: 'V', name: 'Velocity' },
  { k: 'D', q: 'D', name: 'Equivalent diameter' },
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
  const [ra, setRa] = useState(NaN), [rb, setRb] = useState(NaN), [rround, setRround] = useState(false);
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
      const S = p.get('u') === 'ip' ? 'IP' : 'SI', n = (k, d) => (p.has(k) && p.get(k) !== '' && isFinite(+p.get(k)) ? +p.get(k) : d);
      setSys(S); setM3h(p.get('qh') === '1'); setMat(p.get('m') || CONFIG.material); setEpsMm(n('e', 0.09)); setTempC(n('t', CONFIG.tempC)); setAltM(n('z', 0));
      const l = (p.get('l') || 'QS').split('').filter((x) => 'QVSD'.includes(x)).slice(0, 2); if (l.length === 2 && l[0] !== l[1]) setLocks(l);
      const v = {}; ['Q', 'V', 'S', 'D'].forEach((k) => { if (p.has(k)) v[k] = +p.get(k); }); setVals(v);
      setTab(['round', 'rect', 'fit'].includes(p.get('tab')) ? p.get('tab') : 'round');
      setRmode(p.get('rm') === 'AB' ? 'AB' : 'A'); setRa(n('ra', NaN)); setRb(n('rb', NaN)); setRround(p.get('rr') === '1'); setLenM(n('L', 30)); setPvFrom(p.get('pv') === 'rect' ? 'rect' : 'round');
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
      if (!(ra > 0)) { /* no duct size: results for the round duct */ }
      else if (rmode === 'A') o.rect = rectFromDe(o.r.D, ra, o.r.Q, ctx, rround ? (sys === 'SI' ? CONFIG.roundStepSI : CONFIG.roundStepIP) : undefined);
      else if (rb > 0) o.rect = rectState(ra, rb, o.r.Q, ctx);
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
    else if (k === 'rb') { if (String(text).trim() === '') { setRmode('A'); setRb(NaN); } else { setRmode('AB'); setRb(isFinite(v) ? toSI(sys, 'D', v) : NaN); } }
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


  // ---- air presets (dropdown), as in a classic duct calculator; "Custom" opens temperature and altitude ----
  const AIR_T = [0, 10, 20, 30, 40, 50, 60];
  const airSel = altM === 0 && AIR_T.includes(Math.round(tempC * 1e6) / 1e6) ? `t${tempC}` : 'custom';
  const [custom, setCustom] = useState(false);
  const airName = (t) => (sys === 'SI' ? `${t} °C air, sea level${t === 20 ? ' (standard)' : ''}` : `${Math.round(t * 1.8 + 32)} °F air, sea level${t === 20 ? ' (standard)' : ''}`);
  const CP = 1006;   // J/(kg·K), dry air
  const clearAll = () => { setVals({}); setRa(NaN); setRb(NaN); setRmode('A'); setEdit({}); };

  // result list: for the rectangle when a duct size is entered, else for the round duct
  const res = rc ? { De: rc.De, area: rc.area, V: rc.V, Re: rc.Re, f: rc.f, Pv: rc.Pv, S: rc.S } : r ? { De: r.D, area: r.area, V: r.V, Re: r.Re, f: r.f, Pv: r.Pv, S: r.S } : null;
  const msgs = [out.err, ...(r ? r.warnings : []), ...(rc ? rc.warnings.filter((w) => !(r && r.warnings.includes(w))) : [])].filter(Boolean);

  const row = ({ k, q, name }) => {
    const on = locks.includes(k);
    return (
      <div key={k} className={`dz-r${on ? ' on' : ''}`}>
        <label className="dz-fix"><input type="checkbox" checked={on} onChange={() => doLock(k)} aria-label={`Fix ${name.toLowerCase()}`} /><span>{name}</span></label>
        {numIn(k, q, on ? vals[k] : r ? r[k] : NaN, {
          id: `dc-${k}`, readOnly: !on, className: 'dz-v', 'aria-label': `${name} (${U(q)})`,
          title: on ? 'Fixed value' : 'Calculated: tick the box (or click here) to fix it',
          onClick: on ? undefined : () => doLock(k), onKeyDown: on ? undefined : (e) => { if (e.key === 'Enter') doLock(k); },
        })}
        {k === 'Q' && sys === 'SI'
          ? <select className="dz-us" aria-label="Airflow unit" value={m3h ? 'h' : 's'} onChange={(e) => { setM3h(e.target.value === 'h'); setEdit({}); }}><option value="s">L/s</option><option value="h">m³/h</option></select>
          : <span className="dz-u">{U(q)}</span>}
      </div>);
  };
  const prop = (name, v, u) => <div className="dz-p"><span>{name}</span><b>{v}</b><i>{u}</i></div>;
  const resRow = (name, v, u) => <div className="dz-p dz-res"><span>{name}</span><b>{v}</b><i>{u}</i></div>;
  const bVal = edit.rb != null ? edit.rb : rmode === 'AB' ? plain(show('D', rb), D('D') + 1) : rc ? plain(show('D', rc.b), D('D') + 1) : '';

  return (
    <div className="dz-wrap">
      <div className="dz">
        <div className="dz-title"><b>Duct Sizing Calculator</b><span className="dc-note" role="status" aria-live="polite">{note}</span></div>
        <nav className="dz-menu" aria-label="Calculator menu">
          <button type="button" onClick={() => window.print()} disabled={!r}>Print</button>
          <button type="button" onClick={clearAll}>Clear</button>
          <button type="button" onClick={() => changeSys(sys === 'SI' ? 'IP' : 'SI')} aria-label={`Units: ${sys === 'SI' ? 'SI' : 'I-P'}. Switch to ${sys === 'SI' ? 'I-P' : 'SI'}`}>Units: <u>{sys === 'SI' ? 'SI' : 'I-P'}</u></button>
          <button type="button" onClick={() => copy(lines(), 'Results copied')} disabled={!r}>Copy</button>
          <button type="button" onClick={() => copy(link(), 'Link copied')}>Share</button>
        </nav>

        <div className="dz-sec">
          <select className="dz-air" aria-label="Air condition" value={custom ? 'custom' : airSel}
            onChange={(e) => { const v = e.target.value; if (v === 'custom') setCustom(true); else { setCustom(false); setTempC(+v.slice(1)); setAltM(0); setEdit((p) => { const n = { ...p }; delete n.T; delete n.Z; return n; }); } }}>
            {AIR_T.map((t) => <option key={t} value={`t${t}`}>{airName(t)}</option>)}
            <option value="custom">Custom: temperature and altitude</option>
          </select>
          {(custom || airSel === 'custom') && <div className="dz-cus">
            <label>Temperature<span className="dz-iu">{numIn('T', 'T', tempC, { 'aria-label': 'Air temperature' })}<span>{U('T')}</span></span></label>
            <label>Altitude<span className="dz-iu">{numIn('Z', 'Z', altM, { 'aria-label': 'Altitude' })}<span>{U('Z')}</span></span></label>
          </div>}
          {out.ctx && <div className="dz-props">
            {prop('Air density', fmt('rho', out.ctx.rho), U('rho'))}
            {prop('Air viscosity', sys === 'SI' ? nf(out.ctx.mu * 1e6, 2) : nf(out.ctx.mu * 2419.088, 4), sys === 'SI' ? 'µPa·s' : 'lb/ft·h')}
            {prop('Specific heat', sys === 'SI' ? nf(CP / 1000, 3) : nf(CP / 4186.8, 3), sys === 'SI' ? 'kJ/kg·K' : 'Btu/lb·°F')}
            {prop('Energy factor', sys === 'SI' ? nf(out.ctx.rho * CP / 1000, 3) : nf(out.ctx.rho / 16.018463 * (CP / 4186.8) * 60, 3), sys === 'SI' ? 'W/(L/s)·K' : 'Btu/h·°F·cfm')}
          </div>}
          <div className="dz-matrow">
            <select id="dc-mat" aria-label="Duct material" value={mat} onChange={(e) => setMat(e.target.value)}>
              {MATERIALS.map((m) => <option key={m.id} value={m.id}>{m.name} (ε {sys === 'SI' ? `${m.epsMm} mm` : `${nf(m.epsMm / 304.8, 5)} ft`})</option>)}
              <option value={CUSTOM_ID}>Custom roughness</option>
            </select>
            {mat === CUSTOM_ID && <span className="dz-iu">{numIn('eps', 'eps', epsMm / 1000, { 'aria-label': 'Absolute roughness' })}<span>{U('eps')}</span></span>}
          </div>
        </div>

        <div className="dz-sec dz-inputs">
          {FIELDS.map((f) => row(f))}
          <div className="dz-r dz-size">
            <span className="dz-fixsp">Duct size</span>
            <span className="dz-ab">
              {numIn('ra', 'D', ra, { className: 'dz-v', 'aria-label': `Duct side A (${U('D')})`, placeholder: 'A' })}
              <span className="dz-x">{U('D')} ×</span>
              <input type="text" inputMode="decimal" autoComplete="off" className={`dz-v${rmode === 'AB' ? '' : ' calc'}`} aria-label={`Duct side B (${U('D')}); leave empty to calculate it`} placeholder="B"
                value={bVal} onChange={(e) => onType('rb', 'D', e.target.value)} onBlur={() => onBlur('rb', 'D')} />
              <span className="dz-u">{U('D')}</span>
            </span>
          </div>
          <div className="dz-sizehelp">
            Enter side A: side B gives the same friction as the round duct. Type side B too to check a rectangle.
            {rmode === 'A' && ra > 0 && <label><input type="checkbox" checked={rround} onChange={(e) => setRround(e.target.checked)} /> round B up to {sys === 'SI' ? '50 mm' : '2 in'}</label>}
          </div>
        </div>

        <div className="dz-sec dz-out" aria-label="Results">
          {resRow('Equivalent diameter', res ? fmt('D', res.De) : '', U('D'))}
          {resRow('Flow area', res ? nf(sys === 'SI' ? res.area : res.area / 0.09290304, sys === 'SI' ? 4 : 3) : '', sys === 'SI' ? 'm²' : 'ft²')}
          {resRow('Air velocity', res ? fmt('V', res.V) : '', U('V'))}
          {resRow('Reynolds number', res ? nf(res.Re, 0) : '', '')}
          {resRow('Friction factor', res ? nf(res.f, 5) : '', '')}
          {resRow('Velocity pressure', res ? fmt('P', res.Pv) : '', U('P'))}
          {resRow('Head loss', res ? fmt('S', res.S) : '', U('S'))}
          {rc && resRow('Aspect ratio', `${nf(rc.aspect, 1)} : 1`, rc.aspect > CONFIG.maxAspect ? 'above 4:1' : '')}
          <p className="dz-for">{res ? (rc ? `For the ${fmt('D', rc.a)} × ${fmt('D', rc.b)} ${U('D')} duct.` : 'For the round duct.') : 'Tick two values and enter them.'}</p>
        </div>
        {msgs.length > 0 && <ul className={`dz-msg${out.err ? ' err' : ''}`} role="alert">{msgs.map((m) => <li key={m}>{m}</li>)}</ul>}
        <div className="dz-foot">oenergylab.com</div>
      </div>

      <div className="dz-side">
        <section className="dz-box">
          <h2>Standard round sizes</h2>
          <table className="dz-tb"><thead><tr><th>Diameter</th><th>Velocity<small>{U('V')}</small></th><th>Head loss<small>{U('S')}</small></th><th>Vel. pressure<small>{U('P')}</small></th></tr></thead>
            <tbody>{(out.nb || []).map((n) => <tr key={n.D}><td>{roundTxt(n.D)}</td><td>{fmt('V', n.V)}</td><td>{fmt('S', n.S)}</td><td>{fmt('P', n.Pv)}</td></tr>)}</tbody></table>
          <p className="dz-hint">{sys === 'SI' ? 'EN 1506 metric spiral sizes' : 'US round duct sizes'} at the same airflow.</p>
        </section>
        <section className="dz-box">
          <h2>Duct run and fittings</h2>
          <div className="dz-radio" role="radiogroup" aria-label="Duct for the run">
            <label><input type="radio" name="dz-pv" checked={pvFrom === 'round'} onChange={() => setPvFrom('round')} /> Round duct</label>
            <label><input type="radio" name="dz-pv" checked={pvFrom === 'rect'} disabled={!rc} onChange={() => setPvFrom('rect')} /> Duct size A × B</label>
          </div>
          <label className="dz-len">Straight length<span className="dz-iu">{numIn('L', 'L', lenM, { 'aria-label': 'Straight duct length' })}<span>{U('L')}</span></span></label>
          <table className="dz-tb dz-ft"><thead><tr><th>Fitting</th><th>C</th><th>Qty</th><th>Loss<small>{U('P')}</small></th><th><span className="vh">Remove</span></th></tr></thead>
            <tbody>{fits.map((f, i) => {
              const up = (k, v) => setFits((a) => a.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
              return <tr key={f.id}>
                <td><input type="text" value={f.name} aria-label={`Fitting ${i + 1} name`} onChange={(e) => up('name', e.target.value)} /></td>
                <td><input type="text" inputMode="decimal" defaultValue={f.C} aria-label={`Fitting ${i + 1} loss coefficient C`} onChange={(e) => up('C', Math.max(0, parse(e.target.value) || 0))} /></td>
                <td><input type="text" inputMode="decimal" defaultValue={f.qty} aria-label={`Fitting ${i + 1} quantity`} onChange={(e) => up('qty', Math.max(0, parse(e.target.value) || 0))} /></td>
                <td>{fitPv != null ? fmt('P', f.C * f.qty * fitPv) : '–'}</td>
                <td><button type="button" className="dz-xb" aria-label={`Remove fitting ${i + 1}`} onClick={() => setFits((a) => a.filter((_, j) => j !== i))}>×</button></td></tr>; })}</tbody></table>
          <button type="button" className="dz-add" onClick={() => setFits((a) => [...a, { id: Math.random(), name: 'Fitting', C: 0, qty: 1 }])}>+ Add fitting</button>
          <div className="dz-tot">
            <span>Straight duct <b>{out.run && !out.run.err ? fmt('P', out.run.straight) : '–'}</b></span>
            <span>Fittings (C × Pv) <b>{out.run && !out.run.err ? fmt('P', out.run.fittings) : '–'}</b></span>
            <span className="hi">Total <b>{out.run && !out.run.err ? fmt('P', out.run.total) : '–'}</b> {U('P')}</span>
          </div>
        </section>
      </div>

      {r && <section className="dc-print" aria-hidden="true">
        <h2>Duct sizing results</h2>
        <pre>{lines()}</pre>
        <table className="dz-tb"><thead><tr><th>Fitting</th><th>C</th><th>Qty</th><th>Loss ({U('P')})</th></tr></thead><tbody>{fits.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.C}</td><td>{f.qty}</td><td>{fitPv != null ? fmt('P', f.C * f.qty * fitPv) : '–'}</td></tr>)}</tbody></table>
        <p>Screening-level calculation, ASHRAE Fundamentals duct design method. oenergylab.com</p>
      </section>}
    </div>);
}
