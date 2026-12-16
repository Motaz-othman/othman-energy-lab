// Lightweight 3D view of the data hall on a plain 2D canvas (no WebGL, no extra download): orthographic
// projection, faces painted back to front. Works where WebGL is missing or streamed (e.g. remote browser
// isolation). Also used for the 3D image in the PDF report.
import { colour, sampleT } from '../lib/airflowsim/field';
import { colourOf } from '../lib/airflowsim/scalars';

/** Projection for azimuth az and elevation el (radians) about the hall centre. */
function projector(model, az, el) {
  const cx = model.Lx / 2, cy = model.Ly / 2, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  return (x, y, z) => {
    const xr = (x - cx) * ca - (y - cy) * sa, yr = (x - cx) * sa + (y - cy) * ca;
    return { sx: xr, sy: -yr * se - z * ce, d: yr * ce - z * se };   // d: larger = farther from the viewer
  };
}

const shade = (rgb, f) => `rgb(${rgb.map((v) => Math.round(Math.min(255, v * f))).join(',')})`;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Draw the hall. o = { az, el, z (slice height), zoom, theme, scalar, lines }. Returns the screen faces (front last) for picking. */
export function drawIso(ctx, w, h, model, rec, o) {
  const dark = o.theme === 'dark', INK = dark ? '#dfe6ee' : '#0f1b2d';
  const P = projector(model, o.az, o.el);
  // fit: projected corners of the hall box
  const corners = [];
  for (const x of [0, model.Lx]) for (const y of [0, model.Ly]) for (const z of [0, model.Lz]) corners.push(P(x, y, z));
  const minX = Math.min(...corners.map((c) => c.sx)), maxX = Math.max(...corners.map((c) => c.sx));
  const minY = Math.min(...corners.map((c) => c.sy)), maxY = Math.max(...corners.map((c) => c.sy));
  const s = Math.min((w - 24) / (maxX - minX), (h - 24) / (maxY - minY)) * (o.zoom || 1);
  const ox = w / 2 - ((minX + maxX) / 2) * s, oy = h / 2 - ((minY + maxY) / 2) * s;
  const S = (p) => [ox + p.sx * s, oy + p.sy * s];
  ctx.clearRect(0, 0, w, h);
  { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, dark ? '#3a4352' : '#c5cedb'); g.addColorStop(1, dark ? '#12171e' : '#f4f6f9'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }   // ParaView-style gradient
  ctx.lineJoin = 'round';

  const poly = (pts, fill, stroke, lw = 1, dash) => {
    ctx.beginPath();
    pts.forEach((p, n) => { const [X, Y] = S(p); n ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.save(); if (dash) ctx.setLineDash(dash); ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); ctx.restore(); }
  };

  // floor
  poly([P(0, 0, 0), P(model.Lx, 0, 0), P(model.Lx, model.Ly, 0), P(0, model.Ly, 0)], dark ? '#2c3644' : '#dfe5ec', INK, 1);

  // temperature slice (translucent quads), drawn before the solids
  if (rec?.field) {
    const n = Math.min(90, Math.max(24, Math.round(Math.max(model.Lx, model.Ly) * 2)));
    const nx = Math.max(8, Math.round((n * model.Lx) / Math.max(model.Lx, model.Ly))), ny = Math.max(8, Math.round((n * model.Ly) / Math.max(model.Lx, model.Ly)));
    const dx = model.Lx / nx, dy = model.Ly / ny;
    ctx.save(); ctx.globalAlpha = 0.72;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const sc = o.scalar, t = sc ? sc.at((i + 0.5) * dx, (j + 0.5) * dy, o.z) : sampleT(rec.field, (i + 0.5) * dx, (j + 0.5) * dy, o.z);
      if (Number.isNaN(t)) continue;
      const x0 = i * dx, y0 = j * dy, c = sc ? colourOf(t, sc.lo, sc.hi, sc.bands) : colour(t);
      const pts = [P(x0, y0, o.z), P(x0 + dx, y0, o.z), P(x0 + dx, y0 + dy, o.z), P(x0, y0 + dy, o.z)];
      ctx.beginPath(); pts.forEach((p, k) => { const [X, Y] = S(p); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.closePath();
      ctx.fillStyle = `rgb(${c.join(',')})`; ctx.fill(); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6; ctx.stroke();
    }
    ctx.restore();
  }

  // solids as faces, back to front
  const faces = [];
  const box = (b, rgb, kind, id) => {
    const x0 = b.x0, x1 = Math.max(b.x1, b.x0 + 0.04), y0 = b.y0, y1 = Math.max(b.y1, b.y0 + 0.04), z0 = b.z0, z1 = Math.max(b.z1, b.z0 + 0.04);
    const v = (x, y, z) => P(x, y, z);
    const F = [
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 1.15],   // top
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0.9],    // -y
      [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], 0.8],    // +y
      [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], 0.75],   // -x
      [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 0.95],   // +x
    ];
    for (const f of F) {
      const pts = f.slice(0, 4).map((q) => v(...q));
      faces.push({ pts, d: pts.reduce((a, p) => a + p.d, 0) / 4, fill: rgb ? shade(rgb, f[4]) : null, kind, id });
    }
  };
  model.racks.forEach((r, n) => {
    const t = rec?.sum?.racks[n]?.tIn;
    box(r.box, t != null ? colour(t) : hex('#3b4a5e'), 'rack', n);
  });
  (model.obstructions || []).forEach((b, n) => box(b, hex('#8a97aa'), 'obs', n));
  (model.equip || []).forEach((q, n) => box(q.box, hex('#b7791f'), 'equip', n));
  for (const u of model.units) {
    const xw = u.box.x0, b = { ...u.box, x0: xw === 0 ? 0 : xw - 0.12, x1: xw === 0 ? 0.12 : xw };
    box(b, hex(u.failed ? '#7d8693' : u.running ? '#0b5cad' : '#b8c2cf'), 'unit', model.units.indexOf(u));
  }
  model.containment.forEach((b, n) => box(b, null, 'cont', n));
  faces.sort((a, b) => b.d - a.d);
  for (const f of faces) {
    if (f.kind === 'cont') poly(f.pts, dark ? 'rgba(223,230,238,.06)' : 'rgba(15,27,45,.07)', dark ? 'rgba(223,230,238,.5)' : 'rgba(15,27,45,.55)', 0.8, [4, 3]);
    else poly(f.pts, f.fill, f.kind === 'rack' ? 'rgba(15,27,45,.7)' : 'rgba(15,27,45,.35)', 0.7);
  }

  // streamlines from the fan wall units, coloured by temperature
  if (o.lines?.length) {
    ctx.save(); ctx.lineWidth = 1.3; ctx.globalAlpha = 0.9; ctx.lineCap = 'round';
    for (const ln of o.lines) for (let n = 1; n < ln.pts.length; n++) {
      const [X0, Y0] = S(P(...ln.pts[n - 1])), [X1, Y1] = S(P(...ln.pts[n]));
      ctx.strokeStyle = `rgb(${colour(ln.t[n]).join(',')})`; ctx.beginPath(); ctx.moveTo(X0, Y0); ctx.lineTo(X1, Y1); ctx.stroke();
    }
    ctx.restore();
  }

  // return openings and hall outline on top
  for (const p of model.ports) if (p.kind === 'return') {
    const b = p.box, z = model.Lz;
    poly([P(b.x0, b.y0, z), P(b.x1, b.y0, z), P(b.x1, b.y1, z), P(b.x0, b.y1, z)], null, dark ? '#a3b3c6' : '#687588', 1, [2, 3]);
  }
  const L = model.Lx, W = model.Ly, Hh = model.Lz;
  ctx.strokeStyle = INK; ctx.lineWidth = 1;
  for (const [a, b] of [[[0, 0, Hh], [L, 0, Hh]], [[L, 0, Hh], [L, W, Hh]], [[L, W, Hh], [0, W, Hh]], [[0, W, Hh], [0, 0, Hh]],
    [[0, 0, 0], [0, 0, Hh]], [[L, 0, 0], [L, 0, Hh]], [[L, W, 0], [L, W, Hh]], [[0, W, 0], [0, W, Hh]]]) {
    const [X0, Y0] = S(P(...a)), [X1, Y1] = S(P(...b));
    ctx.beginPath(); ctx.moveTo(X0, Y0); ctx.lineTo(X1, Y1); ctx.stroke();
  }

  // axis triad, bottom left
  { const cx0 = 30, cy0 = h - 28;
    ctx.save(); ctx.lineWidth = 1.6; ctx.font = '700 10px Barlow, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [v, c, t] of [[[1, 0, 0], '#d9534f', 'x'], [[0, 1, 0], '#3fae5a', 'y'], [[0, 0, 1], '#3b7dd8', 'z']]) {
      const p = P(model.Lx / 2 + v[0], model.Ly / 2 + v[1], v[2]), q = P(model.Lx / 2, model.Ly / 2, 0);
      let dx = p.sx - q.sx, dy = p.sy - q.sy; const m = Math.hypot(dx, dy) || 1; dx = (dx / m) * 18; dy = (dy / m) * 18;
      ctx.strokeStyle = c; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(cx0, cy0); ctx.lineTo(cx0 + dx, cy0 + dy); ctx.stroke();
      ctx.fillText(t, cx0 + dx * 1.45, cy0 + dy * 1.45);
    }
    ctx.restore(); }
  return faces.map((f) => ({ kind: f.kind, id: f.id, scr: f.pts.map(S) })).reverse();
}

/** Front-most face under a screen point (faces as returned by drawIso). */
export function pickFace(faces, x, y) {
  const hit = (f) => { let inside = false; const p = f.scr;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    return inside; };
  // solids first (racks seen through the translucent containment), then the containment panels
  return (faces || []).find((f) => f.kind !== 'cont' && hit(f)) || (faces || []).find((f) => f.kind === 'cont' && hit(f)) || null;
}
/** PNG data URL of the lightweight 3D view (for the report). */
export function isoImage(model, rec, z, w = 900, h = 560) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
  const ctx = c.getContext('2d'); ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawIso(ctx, w, h, model, rec, { az: -0.6, el: 0.62, z, zoom: 1 });
  return c.toDataURL('image/png');
}
