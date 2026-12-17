// Canvas 2D drawing for the Data Hall Airflow Simulation: plan view at a height and a section across the rows.
// Pure functions of (context, size, model, run record, options) so the report can redraw them off screen.
// Model frame: x normal to the fan wall (fan wall on the left of the plan), y along it, z up.
import { colour, sampleT, sampleVel } from '../lib/airflowsim/field';
import { colourOf, levels } from '../lib/airflowsim/scalars';

const RACK = '#3b4a5e';
const LIGHT = { ink: '#0f1b2d', grey: '#687588', empty: '#e9edf3', mesh: 'rgba(15,27,45,.22)' };
/** Dark viewport (ParaView / CFD style): the canvas is transparent over a dark background set in CSS. */
const DARK = { ink: '#dfe6ee', grey: '#a3b3c6', empty: '#2a3544', mesh: 'rgba(223,230,238,.18)' };
const PAD0 = { l: 34, r: 36, t: 32, b: 24 };
/** Margins: dimension lines on the top and right, and room on the right for the second fan wall's labels. */
const pads = (model) => (model.sides === 2 ? { ...PAD0, r: PAD0.l + 30 } : PAD0);

/** Canvas size (CSS px) that fits a view into W × H without distortion: the hall as large as the box allows. */
export function fitSize(model, view, W, H) {
  const g = viewGeom(model, view, 0), P = pads(model);
  const s = Math.max(0.1, Math.min((W - P.l - P.r) / g.H, (H - P.t - P.b) / g.V));
  return { w: Math.max(120, Math.floor(g.H * s + P.l + P.r)), h: Math.max(120, Math.floor(g.V * s + P.t + P.b)) };
}

/** Fill of a rack for its cold-to-hot pressure difference (Pa): ink when the cold side is higher, red when not. */
export function dpFill(dp) {
  if (!Number.isFinite(dp) || dp >= 0) return RACK;
  const a = Math.min(1, -dp / 4);
  return `rgb(${Math.round(59 + (198 - 59) * a)},${Math.round(74 + (40 - 74) * a)},${Math.round(94 + (40 - 94) * a)})`;
}

/** Plane of the view: the two in-plane axes and how a model box maps to them. */
export function viewGeom(model, view, cut) {
  if (view === 'plan') return { ha: 'x', va: 'y', H: model.Lx, V: model.Ly, cutAxis: 'z', cut };
  const alongX = model.input.orientation === 'perpendicular';
  // elevation along a row: perpendicular rows -> plane y = cut (x horizontal); parallel -> plane x = cut (y horizontal)
  if (view === 'elevation') return alongX ? { ha: 'x', va: 'z', H: model.Lx, V: model.Lz, cutAxis: 'y', cut } : { ha: 'y', va: 'z', H: model.Ly, V: model.Lz, cutAxis: 'x', cut };
  // section across the rows: perpendicular rows run along x -> plane x = cut (y horizontal); parallel -> plane y = cut
  return alongX ? { ha: 'y', va: 'z', H: model.Ly, V: model.Lz, cutAxis: 'x', cut } : { ha: 'x', va: 'z', H: model.Lx, V: model.Lz, cutAxis: 'y', cut };
}

/** Canvas height for a width, keeping the aspect of the view. */
export function viewHeight(model, view, width, maxH = 640) {
  const g = viewGeom(model, view, 0), PAD = pads(model);
  const s = (width - PAD.l - PAD.r) / g.H;
  return Math.min(maxH, Math.max(160, Math.round(g.V * s + PAD.t + PAD.b)));
}

const lo = (b, a) => b[a + '0'], hi = (b, a) => b[a + '1'];
const hits = (b, g) => lo(b, g.cutAxis) <= g.cut + 1e-9 && hi(b, g.cutAxis) >= g.cut - 1e-9;

/** Draw a view. rec = { model, result, field, sum } or null (geometry preview). Returns the transform used. */
export function drawView(ctx, w, h, model, rec, o) {
  const g = viewGeom(model, o.view, o.cut), PAD = pads(model);
  const s = Math.min((w - PAD.l - PAD.r) / g.H, (h - PAD.t - PAD.b) / g.V);
  const ox = PAD.l, oy = PAD.t + g.V * s;           // model (0,0) at bottom-left
  const X = (v) => ox + v * s, Y = (v) => oy - v * s;
  const T = { s, ox, oy, X, Y, g };
  const C = o.theme === 'dark' ? DARK : LIGHT, INK = C.ink, GREY = C.grey, EMPTY = C.empty;
  ctx.clearRect(0, 0, w, h);
  const FONT = o.font || 'Barlow, system-ui, sans-serif';
  ctx.font = `600 11px ${FONT}`;
  ctx.textBaseline = 'middle';

  // temperature field (one sample per CSS pixel, bilinear within the plane)
  const pw = Math.max(1, Math.round(g.H * s)), ph = Math.max(1, Math.round(g.V * s));
  const sc = rec && rec.field ? o.scalar : null;
  if (rec && rec.field) {
    const img = new ImageData(pw, ph), d = img.data, tv = new Float32Array(pw * ph);
    for (let py = 0; py < ph; py++) {
      const vv = g.V * (1 - (py + 0.5) / ph);
      for (let px = 0; px < pw; px++) {
        const hh = g.H * ((px + 0.5) / pw);
        const p = { x: 0, y: 0, z: 0 };
        p[g.ha] = hh; p[g.va] = vv; p[g.cutAxis] = g.cut;
        const t = sc ? sc.at(p.x, p.y, p.z) : sampleT(rec.field, p.x, p.y, p.z), q = (py * pw + px) * 4;
        tv[py * pw + px] = t;
        if (Number.isNaN(t)) { d[q] = 59; d[q + 1] = 74; d[q + 2] = 94; d[q + 3] = 255; continue; }
        const c = sc ? colourOf(t, sc.lo, sc.hi, sc.bands) : colour(t);
        d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255;
      }
    }
    const off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(pw, ph) : Object.assign(document.createElement('canvas'), { width: pw, height: ph });
    off.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(off, X(0), Y(g.V), pw, ph);
    if (o.contours !== false) contours(ctx, tv, pw, ph, X(0), Y(g.V), sc ? levels(sc.lo, sc.hi, sc.bands) : null, o.theme === 'dark');
  } else {
    ctx.fillStyle = EMPTY; ctx.fillRect(X(0), Y(g.V), g.H * s, g.V * s);
  }

  if (o.mesh) {
    const fa = { x: model.fx, y: model.fy, z: model.fz };
    ctx.save(); ctx.strokeStyle = rec && rec.field ? 'rgba(255,255,255,.35)' : C.mesh; ctx.lineWidth = 0.6; ctx.beginPath();
    for (const v of fa[g.ha]) { ctx.moveTo(X(v), Y(0)); ctx.lineTo(X(v), Y(g.V)); }
    for (const v of fa[g.va]) { ctx.moveTo(X(0), Y(v)); ctx.lineTo(X(g.H), Y(v)); }
    ctx.stroke(); ctx.restore();
  }

  const rect = (b) => [X(lo(b, g.ha)), Y(hi(b, g.va)), Math.max(1, (hi(b, g.ha) - lo(b, g.ha)) * s), Math.max(1, (hi(b, g.va) - lo(b, g.va)) * s)];

  // return openings (dotted)
  ctx.save(); ctx.setLineDash([2, 3]); ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
  for (const p of model.ports) if (p.kind === 'return' && (o.view === 'plan' || hits(p.box, g))) {
    const b = { ...p.box };
    if (o.view === 'plan' && b.x1 - b.x0 < 1e-6) { b.x1 = b.x0 + 0.15; }          // fan wall return band: a thin strip
    ctx.strokeRect(...rect(b));
  }
  ctx.restore();

  // racks
  const lim = o.limits, sum = rec && rec.sum;
  model.racks.forEach((r, n) => {
    if (o.view !== 'plan' && !hits(r.box, g)) return;
    const [x, y, ww, hh] = rect(r.box);
    const above = o.view === 'plan' && g.cut > r.box.z1;
    const dp = o.rackLayer === 'dp' && sum?.dP ? sum.dP[n] : NaN;
    ctx.fillStyle = above ? 'rgba(59,74,94,.25)' : dpFill(dp);
    ctx.fillRect(x, y, ww, hh);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.8; ctx.strokeRect(x + 0.4, y + 0.4, ww - 0.8, hh - 0.8);
    // front face marker (cold side)
    ctx.fillStyle = '#9cc3ea';
    const f = r.facing, t = 2.2;
    if (o.view === 'plan') {
      if (f === '-y') ctx.fillRect(x, y + hh - t, ww, t); else if (f === '+y') ctx.fillRect(x, y, ww, t);
      else if (f === '-x') ctx.fillRect(x, y, t, hh); else ctx.fillRect(x + ww - t, y, t, hh);
    } else {
      const left = g.ha === 'y' ? f === '-y' : f === '-x', right = g.ha === 'y' ? f === '+y' : f === '+x';
      if (left) ctx.fillRect(x, y, t, hh); else if (right) ctx.fillRect(x + ww - t, y, t, hh);
    }
  });

  // equipment heat sources (PDU, CDU, other): amber blocks with the intake face marked
  for (const q of model.equip || []) {
    if (o.view !== 'plan' && !hits(q.box, g)) continue;
    const r = rect(q.box);
    ctx.fillStyle = '#b7791f'; ctx.fillRect(...r); ctx.strokeStyle = '#f6d58e'; ctx.lineWidth = 1; ctx.strokeRect(...r);
    if (r[2] > 18 && r[3] > 10) { ctx.fillStyle = '#fff'; ctx.font = '600 10px Barlow, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(q.kind, r[0] + r[2] / 2, r[1] + r[3] / 2 + 3.5); }
  }
  // obstructions: columns and cable trays (trays drawn as outlines in plan, they are above the racks)
  for (const b of model.obstructions || []) {
    if (o.view !== 'plan' && !hits(b, g)) continue;
    const r = rect(b), tray = b.z0 > 0.01;
    if (o.view === 'plan' && tray) { ctx.save(); ctx.strokeStyle = '#e3e9f0'; ctx.lineWidth = 1.6; ctx.setLineDash([2, 2]); ctx.strokeRect(...r); ctx.restore(); continue; }
    ctx.fillStyle = '#8a97aa'; ctx.fillRect(...r); ctx.strokeStyle = '#3b4a5e'; ctx.lineWidth = 1; ctx.strokeRect(...r);
  }

  // containment (dashed)
  ctx.save(); ctx.setLineDash([5, 3]); ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
  for (const b of model.containment) if (o.view === 'plan' ? b.z0 <= Math.max(g.cut, model.input.rackH) : hits(b, g)) ctx.strokeRect(...rect(b));
  ctx.restore();

  // rack identifiers (option): small labels inside the racks when they fit
  if (o.rackIds && (!Array.isArray(o.rackIds) || o.rackIds.length)) {
    ctx.save(); ctx.fillStyle = '#eef3f8'; ctx.strokeStyle = 'rgba(27,34,44,.85)'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.font = `600 10px ${FONT}`;
    const only = Array.isArray(o.rackIds) ? new Set(o.rackIds) : null;
    model.racks.forEach((r) => {
      if (o.view !== 'plan' && !hits(r.box, g)) return;
      if (only && !only.has(r.id)) return;
      const [x, y, ww, hh] = rect(r.box), full = r.id.replace(/^R/, ''), id = ctx.measureText(full).width + 6 <= Math.max(ww, hh) ? full : full.split('-').pop();
      if (ctx.measureText(id).width + 6 <= ww && hh >= 11) { ctx.strokeText(id, x + ww / 2, y + hh / 2 + 0.5); ctx.fillText(id, x + ww / 2, y + hh / 2 + 0.5); }
      else if (hh > ww && hh >= ctx.measureText(id).width + 6 && ww >= 11) { ctx.save(); ctx.translate(x + ww / 2, y + hh / 2); ctx.rotate(-Math.PI / 2); ctx.strokeText(id, 0, 0.5); ctx.fillText(id, 0, 0.5); ctx.restore(); }
    });
    ctx.restore();
  }
  if (rec && rec.field && o.vectors > 0) vectors(ctx, rec.field, g, T, o.vectors);
  // streamlines: plan shows every line projected; section and elevation show the parts within 0.75 m of the cut
  if (o.lines?.length) {
    const near = (p) => g.cutAxis === 'z' || Math.abs(p[g.cutAxis === 'x' ? 0 : 1] - g.cut) < 0.75;
    const ax = { x: 0, y: 1, z: 2 }, hi = ax[g.ha], vi = ax[g.va];
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const pass of [0, 1]) for (const ln of o.lines) {
      for (let n = 1; n < ln.pts.length; n++) {
        const a = ln.pts[n - 1], b = ln.pts[n]; if (!near(a) || !near(b)) continue;
        ctx.beginPath(); ctx.moveTo(X(a[hi]), Y(a[vi])); ctx.lineTo(X(b[hi]), Y(b[vi]));
        if (pass === 0) { ctx.strokeStyle = 'rgba(8,14,24,.55)'; ctx.lineWidth = 2.6; } else { ctx.strokeStyle = `rgb(${colour(ln.t[n]).join(',')})`; ctx.lineWidth = 1.2; }
        ctx.stroke();
        if (pass === 1 && n % 30 === 15) {   // flow direction
          const ang = Math.atan2(-(b[vi] - a[vi]), b[hi] - a[hi]), cx = X(b[hi]), cy = Y(b[vi]);
          ctx.beginPath(); ctx.moveTo(cx + 5 * Math.cos(ang), cy + 5 * Math.sin(ang)); ctx.lineTo(cx + 4 * Math.cos(ang + 2.5), cy + 4 * Math.sin(ang + 2.5)); ctx.lineTo(cx + 4 * Math.cos(ang - 2.5), cy + 4 * Math.sin(ang - 2.5)); ctx.closePath();
          ctx.fillStyle = ctx.strokeStyle; ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // fan wall units on the left wall (and the right wall with two fan walls), in plan and in views showing the wall
  if (g.ha === 'x') {
    for (const u of model.units) {
      const a0 = o.view === 'plan' ? u.box.y0 : u.box.z0, a1 = o.view === 'plan' ? u.box.y1 : u.box.z1;
      if (o.view !== 'plan' && !(u.box.y0 <= g.cut && u.box.y1 >= g.cut)) continue;
      const y0 = Y(a1), y1 = Y(a0), right = u.side === 1;
      const bx = right ? X(g.H) + 2 : PAD.l - 9, tx = right ? X(g.H) + 15 : PAD.l - 20;
      ctx.fillStyle = u.failed ? '#7d8693' : u.running ? '#0b5cad' : '#b8c2cf';
      ctx.fillRect(bx, y0 + 1, 7, y1 - y0 - 2);
      if (u.failed) { ctx.save(); ctx.strokeStyle = '#c62828'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(bx, y0 + 1); ctx.lineTo(bx + 7, y1 - 1); ctx.moveTo(bx + 7, y0 + 1); ctx.lineTo(bx, y1 - 1); ctx.stroke(); ctx.restore(); }
      ctx.save(); ctx.translate(tx, (y0 + y1) / 2); ctx.rotate(right ? Math.PI / 2 : -Math.PI / 2);
      ctx.fillStyle = u.failed ? '#c62828' : u.running ? INK : GREY; ctx.textAlign = 'center';
      // longest label that fits the unit as drawn (small units at large halls get the short name, or none)
      const room = y1 - y0 - 4, full = u.failed ? `${u.name} (failed)` : u.running ? u.name : `${u.name} (standby)`;
      const lab = [full, u.name, u.name.replace('FWU-', '')].find((t) => ctx.measureText(t).width <= room);
      if (lab) ctx.fillText(lab, 0, 0);
      ctx.restore();
    }
  }

  // hall outline
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.strokeRect(X(0), Y(g.V), g.H * s, g.V * s);

  // hot-spot labels: racks above the recommended maximum
  const hl = o.hotLabels ?? 'all';
  if (sum && lim && hl !== 'none') {
    ctx.textAlign = 'center';
    model.racks.forEach((r, n) => {
      const t = sum.racks[n].tIn;
      if (!(t > (hl === 'allow' ? lim.allMax : lim.recMax))) return;
      if (o.view !== 'plan' && !hits(r.box, g)) return;
      const [x, y, ww, hh] = rect(r.box);
      const txt = o.fmtT(t);
      const tw = ctx.measureText(txt).width + 8;
      const cx = x + ww / 2, cy = o.view === 'plan' ? (r.facing === '-y' ? y + hh + 9 : r.facing === '+y' ? y - 9 : y + hh / 2) : y - 9;
      ctx.fillStyle = t > lim.allMax ? '#c62828' : '#fff'; ctx.strokeStyle = '#c62828'; ctx.lineWidth = 1.2;
      ctx.fillRect(cx - tw / 2, cy - 8, tw, 16); ctx.strokeRect(cx - tw / 2, cy - 8, tw, 16);
      ctx.fillStyle = t > lim.allMax ? '#fff' : '#c62828'; ctx.fillText(txt, cx, cy + 0.5);
    });
  }

  // scale bar and axis note
  ctx.textAlign = 'left'; ctx.fillStyle = GREY; ctx.font = '500 11px Barlow, system-ui, sans-serif';
  // overall dimensions (option): extension lines, arrowheads, text clear of the line
  const fmtL = o.fmtL || ((v) => `${v.toFixed(1)} m`);
  if (o.dims !== false) {
    ctx.save(); ctx.strokeStyle = GREY; ctx.fillStyle = GREY; ctx.lineWidth = 1; ctx.font = `500 12.5px ${FONT}`;
    const dy = Y(g.V) - 14, dx = X(g.H) + (model.sides === 2 ? 40 : 16), A = 5;
    const arrow = (x, y, ang) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - A * Math.cos(ang - 0.38), y - A * Math.sin(ang - 0.38)); ctx.lineTo(x - A * Math.cos(ang + 0.38), y - A * Math.sin(ang + 0.38)); ctx.closePath(); ctx.fill(); };
    ctx.beginPath();
    ctx.moveTo(X(0), Y(g.V) - 3); ctx.lineTo(X(0), dy - 4); ctx.moveTo(X(g.H), Y(g.V) - 3); ctx.lineTo(X(g.H), dy - 4);   // extension lines
    ctx.moveTo(X(g.H) + 3, Y(g.V)); ctx.lineTo(dx + 4, Y(g.V)); ctx.moveTo(X(g.H) + 3, Y(0)); ctx.lineTo(dx + 4, Y(0));
    ctx.moveTo(X(0), dy); ctx.lineTo(X(g.H), dy); ctx.moveTo(dx, Y(g.V)); ctx.lineTo(dx, Y(0));
    ctx.stroke();
    arrow(X(0), dy, Math.PI); arrow(X(g.H), dy, 0); arrow(dx, Y(g.V), -Math.PI / 2); arrow(dx, Y(0), Math.PI / 2);
    const lh = fmtL(g.H), lv = fmtL(g.V);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(lh, (X(0) + X(g.H)) / 2, dy - 4);
    ctx.save(); ctx.translate(dx + 4, (Y(0) + Y(g.V)) / 2); ctx.rotate(Math.PI / 2); ctx.fillText(lv, 0, -2); ctx.restore();
    ctx.restore(); ctx.textBaseline = 'middle';
  }
  ctx.textAlign = 'left';
  const sb = o.scaleBar || { len: 5, label: '5 m' };
  const sx = X(0), sy = h - 9;
  ctx.strokeStyle = GREY; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(sx, sy - 3); ctx.lineTo(sx, sy); ctx.lineTo(sx + sb.len * s, sy); ctx.lineTo(sx + sb.len * s, sy - 3); ctx.stroke();
  ctx.fillText(sb.label, sx + sb.len * s + 6, sy - 1);
  if (o.triad !== false) triad(ctx, X(g.H) - 34, h - 8, g.ha, g.va, INK);
  return T;
}

/** Model coordinates (in the view plane) of a canvas point, or null outside the hall. */
/** Rack under a canvas point (plan and views that cut the rack), or null. */
export function rackAt(model, T, px, py) {
  const p = pick(T, px, py); if (!p) return null;
  const g = T.g;
  return model.racks.findIndex((r) => lo(r.box, g.ha) <= p[g.ha] && hi(r.box, g.ha) >= p[g.ha] && lo(r.box, g.va) <= p[g.va] && hi(r.box, g.va) >= p[g.va] && (g.cutAxis === 'z' || hits(r.box, g)));
}

/** Fan wall unit drawn at a canvas point (plan view), or -1. */
export function unitAt(model, T, px, py) {
  if (!T || T.g.ha !== 'x' || T.g.cutAxis !== 'z') return -1;
  const y = (T.oy - py) / T.s, xl = T.ox, xr = T.ox + T.g.H * T.s;
  return model.units.findIndex((u) => y >= u.box.y0 && y <= u.box.y1 && (u.side === 1 ? px >= xr - 2 && px <= xr + 24 : px >= xl - 24 && px <= xl + 2));
}

export function pick(T, px, py) {
  const hh = (px - T.ox) / T.s, vv = (T.oy - py) / T.s;
  if (hh < 0 || vv < 0 || hh > T.g.H || vv > T.g.V) return null;
  const p = { x: 0, y: 0, z: 0 };
  p[T.g.ha] = hh; p[T.g.va] = vv; p[T.g.cutAxis] = T.g.cut;
  return p;
}

/** Contour lines at every whole °C (marching squares on a 3 px lattice of the sampled field). */
function contours(ctx, tv, pw, ph, x0, y0, lv, dark) {
  const S = 3, nx = Math.floor((pw - 1) / S) + 1, ny = Math.floor((ph - 1) / S) + 1;
  const at = (i, j) => tv[Math.min(ph - 1, j * S) * pw + Math.min(pw - 1, i * S)];
  let lo = Infinity, hi = -Infinity;
  for (let n = 0; n < tv.length; n++) { const t = tv[n]; if (t === t) { if (t < lo) lo = t; if (t > hi) hi = t; } }
  if (!(hi > lo)) return;
  ctx.save(); ctx.lineWidth = 0.8; ctx.strokeStyle = dark ? 'rgba(10,14,20,.45)' : 'rgba(15,27,45,.38)'; ctx.beginPath();
  const list = lv || Array.from({ length: Math.max(0, Math.floor(hi) - Math.ceil(lo) + 1) }, (_, n) => Math.ceil(lo) + n);
  for (const L of list) {
    if (L < lo || L > hi) continue;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      if (a !== a || b !== b || c !== c || d !== d) continue;
      const k = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0);
      if (k === 0 || k === 15) continue;
      const px = x0 + i * S, py = y0 + j * S;
      const e = [                                   // crossing points on the four edges
        [px + S * (L - a) / (b - a), py], [px + S, py + S * (L - b) / (c - b)],
        [px + S * (L - d) / (c - d), py + S], [px, py + S * (L - a) / (d - a)],
      ];
      const seg = (m, n) => { ctx.moveTo(e[m][0], e[m][1]); ctx.lineTo(e[n][0], e[n][1]); };
      switch (k) {
        case 1: case 14: seg(3, 0); break; case 2: case 13: seg(0, 1); break; case 3: case 12: seg(3, 1); break;
        case 4: case 11: seg(1, 2); break; case 6: case 9: seg(0, 2); break; case 7: case 8: seg(3, 2); break;
        case 5: seg(3, 0); seg(1, 2); break; case 10: seg(0, 1); seg(2, 3); break;
      }
    }
  }
  ctx.stroke(); ctx.restore();
}

/** In-plane velocity arrows on a regular lattice (spacing in m); length by speed, 1 m/s = one spacing. */
function vectors(ctx, field, g, T, spacing) {
  const sp = spacing * T.s, vref = 1;
  ctx.save(); ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? '#0f1b2d' : 'rgba(255,255,255,.75)'; ctx.lineWidth = pass ? 1.1 : 2.6;
    ctx.beginPath();
    for (let h = spacing / 2; h < g.H; h += spacing) for (let v = spacing / 2; v < g.V; v += spacing) {
      const p = { x: 0, y: 0, z: 0 }; p[g.ha] = h; p[g.va] = v; p[g.cutAxis] = g.cut;
      const u = sampleVel(field, p.x, p.y, p.z); if (!u) continue;
      const comp = { x: u[0], y: u[1], z: u[2] }, a = comp[g.ha], b = comp[g.va], m = Math.hypot(a, b);
      if (m < 0.02) continue;
      const len = Math.min(0.95 * sp, (m / vref) * sp), dx = (a / m) * len, dy = -(b / m) * len;
      const x0 = T.X(h) - dx / 2, y0 = T.Y(v) - dy / 2, x1 = x0 + dx, y1 = y0 + dy, hd = Math.min(5, len * 0.4);
      const an = Math.atan2(dy, dx);
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - hd * Math.cos(an - 0.45), y1 - hd * Math.sin(an - 0.45));
      ctx.moveTo(x1, y1); ctx.lineTo(x1 - hd * Math.cos(an + 0.45), y1 - hd * Math.sin(an + 0.45));
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Small axis triad (model frame) at a corner: horizontal and vertical axes of the view. */
function triad(ctx, x, y, ha, va, ink) {
  const L = 18;
  ctx.save(); ctx.lineWidth = 1.4; ctx.font = '700 10px Barlow, system-ui, sans-serif'; ctx.textBaseline = 'middle';
  const col = { x: '#d9534f', y: '#3fae5a', z: '#3b7dd8' };
  const arrow = (dx, dy, c, t) => {
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke();
    const a = Math.atan2(dy, dx); ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx - 5 * Math.cos(a - 0.5), y + dy - 5 * Math.sin(a - 0.5)); ctx.lineTo(x + dx - 5 * Math.cos(a + 0.5), y + dy - 5 * Math.sin(a + 0.5)); ctx.fill();
    ctx.textAlign = 'center'; ctx.fillText(t, x + dx + Math.sign(dx) * 7, y + dy + Math.sign(dy) * 7);
  };
  arrow(L, 0, col[ha], ha); arrow(0, -L, col[va], va);
  ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill();
  ctx.restore();
}
