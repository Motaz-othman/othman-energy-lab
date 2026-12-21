// Cooling Plant Selector: helpers shared by the comparison (ResultsApp.jsx) and the views loaded on request (cpMore.jsx)
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { G, fmt } from './cpUtil.js';

// compact names for tables, lists and charts (the full name is shown in System details and on wide screens)
export const SH = { acc: 'Air-cooled', accfc: 'AC + dry coolers', acad: 'AC + adiabatic', adia: 'WC + adiabatic', wcc: 'WC + towers', hyb: 'WC + hybrid', wcdc: 'WC + dry coolers' };
// plant ID (fixed, outlined chip) and rank on the weighted score (#n): drawn differently so one is never read as the other
export const Pid = ({ M, id }) => <span className="cp-pid" title={`Plant ID ${M.pid[id]}`}>{M.pid[id]}</span>;
export const Nm = ({ id, r }) => <span className="cp-nm"><span className="nm-l">{r.o.short}</span><span className="nm-s">{SH[id]}</span></span>;

// ---------- workspace settings kept per browser ----------
const KEY = 'oel-cp-ws';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
export function useKept(k, d) {
  const [v, setV] = useState(() => { const s = load()[k]; return s ?? d; });
  const set = (x) => { setV(x); try { localStorage.setItem(KEY, JSON.stringify({ ...load(), [k]: x })); } catch (e) { /* private mode */ } };
  return [v, set];
}
export const useMq = (q) => { const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q), on = () => setM(mq.matches); mq.addEventListener?.('change', on); return () => mq.removeEventListener?.('change', on); }, [q]); return m; };

// ---------- units: tables and charts with data-nounits convert their own numbers; the rest of the text is converted by units.js ----------
export function useUnits() { const [, set] = useState(0); useEffect(() => { const on = () => set((x) => x + 1); addEventListener('oel:units', on); return () => removeEventListener('oel:units', on); }, []); }
export const UF = (u) => {   // display factor and unit for an SI unit (no offsets: no temperatures in the charts)
  const U = typeof window !== 'undefined' && window.UNITS; if (!U || U.sys === 'si') return { f: 1, u };
  const m = String(U.text(`1000 ${u}`)).match(/^([\d,.]+)\s*(.*)$/); return m ? { f: parseFloat(m[1].replace(/,/g, '')) / 1000, u: m[2] } : { f: 1, u };
};
export const niceStep = (x) => { const p = Math.pow(10, Math.floor(Math.log10(x || 1))), m = x / p; return p * (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10); };
export const dec = (v) => (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
export function useWidth() {
  const ref = useRef(null), [w, setW] = useState(0);
  useLayoutEffect(() => { const el = ref.current; if (!el) return undefined; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  return [ref, w];
}

// ---------- ⓘ tooltip (hover, focus, tap) ----------
export function Tip({ t, label = 'About this' }) {
  const [o, setO] = useState(false), ref = useRef(null), bub = useRef(null);
  useEffect(() => { if (!o) return undefined; const off = (e) => { if (!ref.current?.contains(e.target)) setO(false); }; const k = (e) => { if (e.key === 'Escape') setO(false); }, sc = () => setO(false);
    document.addEventListener('pointerdown', off); addEventListener('keydown', k); addEventListener('scroll', sc, true);
    return () => { document.removeEventListener('pointerdown', off); removeEventListener('keydown', k); removeEventListener('scroll', sc, true); }; }, [o]);
  useLayoutEffect(() => { const b = bub.current, a = ref.current; if (!o || !b || !a) return; const r = a.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    b.style.left = `${Math.min(Math.max(12, r.left - 14), innerWidth - w - 12)}px`; b.style.top = `${r.bottom + 8 + h > innerHeight - 8 ? r.top - h - 8 : r.bottom + 8}px`; }, [o]);
  return <span className="cp-tip" ref={ref} onMouseEnter={() => setO(true)} onMouseLeave={() => setO(false)}>
    <button type="button" className="cp-i" aria-label={label} aria-expanded={o} onClick={() => setO(true)} onFocus={() => setO(true)} onBlur={() => setO(false)}>i</button>
    {o && <span className="cp-tipb" role="tooltip" ref={bub}>{t}</span>}</span>;
}

// notes of one plant (warnings and limits that the engineer must see)
export function notesOf(st, id) {
  const { P, RES, DES } = st, r = RES[id], d = DES[id], mlc = G('mlcLim')?.();
  return [...r.warns, ...(d.warns || []).map((w) => (typeof w === 'string' ? w : '')).filter(Boolean),
    mlc != null && r.mlc > mlc ? `Exceeds the ASHRAE 90.4 maximum MLC (${r.mlc.toFixed(3)} > ${mlc.toFixed(2)}).` : '',
    r.dryH > 0 && !r.excluded ? `Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr.` : '',
    r.shortH > 0 && !r.excluded ? `Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX - 1) * 100)} % over); size them for dry operation.` : ''].filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i).map((x) => (P && x.endsWith('.') ? x : `${x}.`));
}

// the essential quantities of the comparison (lower is better in each)
export const CMP = [
  { k: 'E', l: 'Energy', ll: 'Electricity', u: 'GWh/yr', v: (r) => r.E / 1000, d: 1 },
  { k: 'ppue', l: 'pPUE', ll: 'pPUE', u: 'cooling', v: (r) => r.ppue, d: 3, fix: true, base: 1 },
  { k: 'W', l: 'Water', ll: 'Water', u: 'k m³/yr', v: (r) => r.W / 1000, wat: true },
  { k: 'run', l: 'OPEX', ll: 'Operating cost', u: 'M$/yr', v: (r) => r.run / 1e6, d: 2 },
  { k: 'cap', l: 'CAPEX', ll: 'Capital cost', u: 'M$', v: (r) => r.capMid / 1e6, d: 1, rng: (r) => `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)}` },
  { k: 'co2', l: 'CO₂', ll: 'Carbon emissions', u: 'kt/yr', v: (r) => r.co2 / 1000, d: 1 }];
export const PEAK = { k: 'peak', l: 'Peak power', ll: 'Peak power', u: 'MW', v: (r) => r.peak / 1000, d: 2 };
export function useCmpUnits() { useUnits(); const wu = UF('k m³/yr'), wd = UF('m³/day'), wl = UF('L/kWh'); return (c) => (c.wat ? wu : c.watd ? wd : c.k === 'wue' ? wl : { f: 1, u: c.u }); }
export const show = (c, x, f) => (c.wat && x < 0.001 ? '0' : c.fix ? (x * f).toFixed(c.d) : fmt(x * f, c.d ?? dec(x * f)));
