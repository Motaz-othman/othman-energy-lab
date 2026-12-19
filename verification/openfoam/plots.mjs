// Side-by-side sections for the V1 diagnosis: same colour scale, same section locations, velocity arrows.
// node plots.mjs out.html "Label=diag.json:browser|openfoam" ...
import fs from 'fs';
const [out, ...specs] = process.argv.slice(2);
const cols = specs.map((s) => { const [label, rest] = s.split('='); const [file, which] = rest.split(':'); return { label, d: JSON.parse(fs.readFileSync(file, 'utf8')), which }; });
const T0 = 20, T1 = 35;
const ramp = (t) => { // perceptual blue-to-red, fixed 20-35 degC
  const x = Math.max(0, Math.min(1, (t - T0) / (T1 - T0)));
  const stops = [[0, [49, 54, 149]], [0.25, [69, 117, 180]], [0.45, [171, 217, 233]], [0.6, [254, 224, 144]], [0.8, [244, 109, 67]], [1, [165, 0, 38]]];
  let i = 0; while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
  const [a, ca] = stops[i], [b, cb] = stops[i + 1], f = (x - a) / (b - a);
  return `rgb(${ca.map((v, k) => Math.round(v + f * (cb[k] - v))).join(',')})`;
};
function section(d, which, kind, idx) {
  const g = d.grid, col = which === 'browser' ? 2 : 3, ua = which === 'browser' ? 4 : 6;
  let pts, na, nb, A, Bl, title;
  if (kind === 'z') { const p = d.planes.z[idx]; pts = p.pts; na = g.nx; nb = g.ny; A = g.Lx; Bl = g.Ly; title = `z = ${p.z} m`; }
  else if (kind === 'x') { pts = d.planes.x.pts; na = g.ny; nb = g.nz; A = g.Ly; Bl = g.Lz; title = `x = ${d.planes.x.x} m (through R3-10)`; }
  else { pts = d.planes.y.pts; na = g.nx; nb = g.nz; A = g.Lx; Bl = g.Lz; title = `y = ${d.planes.y.y} m (in front of R3-10)`; }
  const W = 300, H = Math.round(W * Bl / A), sx = W / A, sy = H / Bl;
  const as = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b), bs = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b);
  const edges = (c, L) => c.map((v, i) => [i === 0 ? 0 : (c[i - 1] + v) / 2, i === c.length - 1 ? L : (v + c[i + 1]) / 2]);
  const ea = edges(as, A), eb = edges(bs, Bl);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="background:#555">`;
  pts.forEach((p) => { const i = as.indexOf(p[0]), j = bs.indexOf(p[1]); const v = p[col]; if (v == null) return;
    s += `<rect x="${(ea[i][0] * sx).toFixed(1)}" y="${(H - eb[j][1] * sy).toFixed(1)}" width="${((ea[i][1] - ea[i][0]) * sx + 0.4).toFixed(1)}" height="${((eb[j][1] - eb[j][0]) * sy + 0.4).toFixed(1)}" fill="${ramp(v)}"/>`; });
  pts.forEach((p) => { const u = p[ua], w = p[ua + 1]; if (u == null || w == null) return; const sp = Math.hypot(u, w); if (sp < 0.05) return;
    const L = Math.min(1, sp / 1.5) * 14, x = p[0] * sx, y = H - p[1] * sy, dx = (u / sp) * L, dy = -(w / sp) * L;
    s += `<line x1="${(x - dx / 2).toFixed(1)}" y1="${(y - dy / 2).toFixed(1)}" x2="${(x + dx / 2).toFixed(1)}" y2="${(y + dy / 2).toFixed(1)}" stroke="#111" stroke-width="1" marker-end="url(#a)"/>`; });
  // R3-10 outline on horizontal planes
  if (kind === 'z') { const b = d.rackBox; s += `<rect x="${b.x0 * sx}" y="${H - b.y1 * sy}" width="${(b.x1 - b.x0) * sx}" height="${(b.y1 - b.y0) * sy}" fill="none" stroke="#fff" stroke-width="2"/>`; }
  return { svg: s + '</svg>', title };
}
const rows = [['z', 0], ['z', 1], ['z', 2], ['x', 0], ['y', 0]];
let html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>V1 sections</title><style>body{font:13px system-ui,sans-serif;margin:16px;color:#222}td{padding:4px;vertical-align:top}th{text-align:left;padding:4px}.t{font-size:12px;color:#444}</style></head><body>
<svg width="0" height="0"><defs><marker id="a" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#111"/></marker></defs></svg>
<h2>V1 normal operation: temperature (fixed scale ${T0}–${T1} °C) and in-plane velocity</h2>
<div>${Array.from({ length: 16 }, (_, i) => `<span style="display:inline-block;width:28px;height:12px;background:${ramp(T0 + i)}"></span>`).join('')} ${T0} → ${T1} °C &nbsp; grey = solid (racks); white outline = R3-10; arrow length ∝ speed (full at 1.5 m/s)</div>
<table><tr>${cols.map((c) => `<th>${c.label}</th>`).join('')}</tr>`;
for (const [k, i] of rows) { const r = cols.map((c) => section(c.d, c.which, k, i)); html += `<tr>${r.map((x) => `<td><div class="t">${x.title}</div>${x.svg}</td>`).join('')}</tr>`; }
html += '</table></body></html>';
fs.writeFileSync(out, html); console.log('written', out);
