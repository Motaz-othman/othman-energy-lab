// Tank simulation for the Peak Shaving Tank and Ride-Through Tank tools (React island): the BMS plant screen with a
// stratified chilled-water tank, played on a timeline. The tool's app.js sets SIM_TANK (peak: the hottest design day,
// hour by hour) or SIM_RT (ride-through: the power changeover, minute by minute) and fires "oel:run".
import { useEffect, useState } from 'react';
import BmsPlant from './BmsPlant.jsx';
import { Timeline } from './ResultsApp.jsx';
import './lv.css';

const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const MW = (kw) => `${fmt(kw / 1000, 2)} MW`;
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const RM = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function TankSim({ kind }) {
  const [d, setD] = useState(null), [i, setI] = useState(0), [play, setPlay] = useState(!RM());
  useEffect(() => {
    const on = () => { const x = G(kind === 'peak' ? 'SIM_TANK' : 'SIM_RT'); if (x) { setD({ ...x, t: Date.now() }); setI(0); setPlay(!RM()); } };
    window.addEventListener('oel:run', on); on(); return () => window.removeEventListener('oel:run', on); }, []);
  const ride = kind !== 'peak', M = d && ride ? Math.ceil(d.min) : 0, PRE = 2, N = !d ? 1 : ride ? PRE + M + 4 : d.hrs.length;
  const ms = ride ? 600 : 800;
  useEffect(() => { if (!play || !d) return undefined;
    const t = setInterval(() => setI((k) => { if (k >= N - 1) { setPlay(false); return k; } return k + 1; }), ms); return () => clearInterval(t); }, [play, d && d.t, N]);
  if (!d) return <div className="rx-empty" style={{ padding: 16 }}>Calculating…</div>;
  const k = Math.min(i, N - 1), dT = Math.max(1, d.Tr - d.Ts), flow = (q) => q / (4.18 * dT);
  let v, pos, lab, title;
  if (!ride) {   // hottest design day, 06:00 to 05:00
    const s = d.hrs[k], level = d.E > 0 ? s.soc / d.E : 1, dis = s.dis > 1e-6, chg = !dis && s.chg > 1e-6, out = s.q - s.dis + s.chg;
    pos = hh(s.h); title = `Hottest day · ${hh(s.h)}`;
    lab = (j) => (j % 3 === 0 ? hh(d.hrs[j].h) : '');
    v = { kind: 'tank', id: 'tank', fc: false, air: false, hallT: `CDUs · ${fmt(s.q / 1000, 1)} MW`, outT: '', ambT: 'Ambient (design day)', amb: { db: s.db, wb: s.wb },
      chOn: true, chT: '', T: { ret: d.Tr, sup: d.Ts }, F: { loop: flow(s.q), ch: flow(out) },
      tank: { level, dis: s.dis, chg: s.chg, volT: `${fmt(d.V)} m³`, rateT: dis ? `−${MW(s.dis)}` : chg ? `+${MW(s.chg)}` : '', flowT: `${fmt(flow(dis ? s.dis : s.chg))} L/s` },
      panels: [
        { t: 'System mode', rows: [['Mode', dis ? 'Tank discharging' : chg ? 'Tank charging' : 'Chillers only'], ['Hour', hh(s.h)], ['IT load', s.day ? 'Day (full)' : 'Night'], ['Valve V-7 (tank)', dis || chg ? 'open' : 'closed', dis || chg]] },
        { t: 'Plant points', rows: [['Plant power', MW(s.P)], ['Without tank', MW(s.P0)], ['Rated limit', MW(d.Prated)], ['Cut now', MW(Math.max(0, s.P0 - s.P))]] },
        { t: 'TES · Tank', rows: [['Status', dis ? 'Discharging' : chg ? 'Charging' : 'Holding', dis || chg], ['Level (usable)', `${fmt(level * 100)} %`], [dis ? 'Discharge' : 'Charge', MW(dis ? s.dis : s.chg)], ['Volume', `${fmt(d.V)} m³`]] },
        { t: 'CH · Chillers', rows: [['Status', 'ON', true], ['Cooling output', MW(out)], ['Load', MW(s.q)]] },
        { t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Flow', `${fmt(flow(s.q))} L/s`]] }] };
  } else {   // power changeover: PRE minutes before, the ride-through, then the chillers back
    const t = k - PRE, out = t >= 0 && t < d.min, cap = d.E * (1 + d.margin), used = (d.Q * Math.max(0, Math.min(t, d.min))) / 60, level = Math.max(0, 1 - used / cap);
    const rem = (level * cap * 60) / d.Q, back = t >= d.min;
    pos = `${t >= 0 ? '+' : ''}${t} min`; title = t < 0 ? 'Normal operation' : out ? 'Power failure · the tank carries the cooling' : 'Chillers back on the generator';
    lab = (j) => { const x = j - PRE; return x === 0 || x % (M > 20 ? 5 : 2) === 0 ? `${x >= 0 ? '+' : ''}${x}` : ''; };
    v = { kind: 'tank', id: 'tank', fc: false, air: false, hallT: `CDUs · ${fmt(d.Q / 1000, 1)} MW`, outT: '', amb: null,
      power: t < 0 ? { src: 'Grid', note: 'Normal operation', ok: true } : out ? { src: t < 1 ? 'Grid lost' : 'Generator starting', note: 'Pumps and CDUs on UPS', ok: false } : { src: 'Generator', note: 'Chillers restarted', ok: true },
      chOn: !out, chT: out ? 'restarting' : '', T: { ret: d.Tr, sup: d.Ts }, F: { loop: flow(d.Q), ch: flow(d.Q) },
      tank: { level, dis: out ? d.Q : 0, chg: 0, volT: `${fmt(d.V)} m³`, rateT: out ? `−${MW(d.Q)}` : '', flowT: `${fmt(flow(d.Q))} L/s` },
      panels: [
        { t: 'System mode', rows: [['Event', t < 0 ? 'Normal' : out ? 'Power failure' : 'Recovered'], ['Time', pos], ['Valve V-7 (tank)', out ? 'open' : 'closed', out]] },
        { t: 'Power', rows: [['Supply', t < 0 ? 'Grid' : out ? (t < 1 ? 'Grid lost' : 'Generator starting') : 'Generator', !out], ['Pumps, CDUs', out ? 'UPS' : t < 0 ? 'Grid' : 'Generator', true]] },
        { t: 'TES · Tank', rows: [['Status', out ? 'Discharging' : back ? 'Holding (recharges later)' : 'Full, standby', out], ['Level', `${fmt(level * 100)} %`], ['Cooling left', `${fmt(rem, 1)} min`], ['Volume', `${fmt(d.V)} m³`]] },
        { t: 'CH · Chillers', rows: [['Status', out ? 'OFF (restarting)' : 'ON', !out], ['Restart after', `${fmt(d.min, 1)} min`]] },
        { t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Flow', `${fmt(flow(d.Q))} L/s`], ['Supply', out ? 'UPS' : t < 0 ? 'Grid' : 'Generator']] }] };
  }
  return (
    <div className="lv">
      <div className="lv-head"><span className="lv-nav"><b>{title}</b></span></div>
      <BmsPlant v={v} />
      <Timeline N={N} i={k} seek={setI} lab={lab} pos={pos} ms={ms} what={ride ? 'minute' : 'hour'} play={play} stop={() => setPlay(false)}
        toggle={() => { if (!play && k >= N - 1) setI(0); setPlay(!play); }} />
    </div>);
}
