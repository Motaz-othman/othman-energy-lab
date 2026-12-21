// Timeline under the plant screen (moved unchanged from cpViews.jsx; also used by the tank tools through ResultsApp.jsx)
import { useRef } from 'react';

// timeline under the plant screen: transport buttons, segmented track with labelled ticks, the steps played filled in,
// a playhead that glides between steps while playing; click or drag to seek, arrow keys / Home / End on the track
export function Timeline({ N, i, seek, lab, pos, ms, what, play, toggle, stop, hidePlay = false, speed = 1 }) {
  const tr = useRef(null), go = (k) => { stop(); seek(Math.max(0, Math.min(N - 1, k))); };
  const at = (e) => { const r = tr.current.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) / r.width) * N); };
  const x = ((i + 0.5) / N) * 100, ease = play ? `${ms / speed}ms linear` : '160ms ease-out';
  const key = (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) go(i + d); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(N - 1); else if (e.key === ' ') toggle(); else return; e.preventDefault(); };
  return (
    <div className="lv-tl2">
      <div className="lv-tx">
        <button type="button" className="lv-ib" aria-label="To the start" onClick={() => go(0)}><svg viewBox="0 0 16 16"><path d="M3 3h2v10H3zM13 3v10L6 8z" /></svg></button>
        <button type="button" className="lv-ib" aria-label={`Previous ${what}`} onClick={() => go(i - 1)}><svg viewBox="0 0 16 16"><path d="M11 3v10L4 8z" /></svg></button>
        {!hidePlay && <button type="button" className="lv-play" aria-label={play ? 'Pause' : `Play the ${what}s`} onClick={toggle}>{play ? <svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg> : <svg viewBox="0 0 16 16"><path d="M5 2.5v11L13.5 8z" /></svg>}</button>}
        <button type="button" className="lv-ib" aria-label={`Next ${what}`} onClick={() => go(i + 1)}><svg viewBox="0 0 16 16"><path d="M5 3v10l7-5z" /></svg></button>
      </div>
      <div className="lv-track" ref={tr} role="slider" tabIndex={0} aria-label={`Timeline, ${what}`} aria-valuemin={1} aria-valuemax={N} aria-valuenow={i + 1} aria-valuetext={pos}
        onKeyDown={key} onPointerDown={(e) => { tr.current.setPointerCapture(e.pointerId); go(at(e)); }} onPointerMove={(e) => { if (e.buttons & 1) go(at(e)); }}>
        <div className="lv-cells">{Array.from({ length: N }, (_, k) => <i key={k} className={k < i ? 'lv-done' : k === i ? 'lv-now' : ''} />)}</div>
        <div className="lv-fillb" style={{ width: `${x}%`, transition: `width ${ease}` }} />
        <div className="lv-head2" style={{ left: `${x}%`, transition: `left ${ease}` }}><span style={{ transform: `translateX(-${x}%)`, transition: `transform ${ease}` }}>{pos}</span></div>
        <div className="lv-ticks">{Array.from({ length: N }, (_, k) => { const t = lab(k); return t ? <span key={k} style={{ left: `${((k + 0.5) / N) * 100}%` }} className={k === i ? 'lv-on' : ''}>{t}</span> : null; })}</div>
      </div>
    </div>);
}
