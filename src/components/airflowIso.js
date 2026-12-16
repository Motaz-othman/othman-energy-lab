// Lightweight 3D view of the data hall on a plain 2D canvas (no WebGL, no extra download): orthographic
// projection, faces painted back to front. Works where WebGL is missing or streamed (e.g. remote browser
// isolation). Also used for the 3D image in the PDF report.
import { colour, sampleT } from '../lib/airflowsim/field';

const INK = '#0f1b2d';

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

/** Draw the hall. o = { az, el, z (slice height), zoom } */
export function drawIso(ctx, w, h, model, rec, o) {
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
  { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#c5cedb'); g.addColorStop(1, '#f4f6f9'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }   // ParaView-style gradient
  ctx.lineJoin = 'round';

  const poly = (pts, fill, stroke, lw = 1, dash) => {
    ctx.beginPath();
    pts.forEach((p, n) => { const [X, Y] = S(p); n ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.save(); if (dash) ctx.setLineDash(dash); ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); ctx.restore(); }
  };

  // floor
  poly([P(0, 0, 0), P(model.Lx, 0, 0), P(model.Lx, model.Ly, 0), P(0, model.Ly, 0)], '#dfe5ec', INK, 1);

  // temperature slice (translucent quads), drawn before the solids
  if (rec?.field) {
    const n = Math.min(90, Math.max(24, Math.round(Math.max(model.Lx, model.Ly) * 2)));
    const nx = Math.max(8, Math.round((n * model.Lx) / Math.max(model.Lx, model.Ly))), ny = Math.max(8, Math.round((n * model.Ly) / Math.max(model.Lx, model.Ly)));
    const dx = model.Lx / nx, dy = model.Ly / ny;
    ctx.save(); ctx.globalAlpha = 0.72;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const t = sampleT(rec.field, (i + 0.5) * dx, (j + 0.5) * dy, o.z);
      if (Number.isNaN(t)) continue;
      const x0 = i * dx, y0 = j * dy, c = colour(t);
      const pts = [P(x0, y0, o.z), P(x0 + dx, y0, o.z), P(x0 + dx, y0 + dy, o.z), P(x0, y0 + dy, o.z)];
      ctx.beginPath(); pts.forEach((p, k) => { const [X, Y] = S(p); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.closePath();
      ctx.fillStyle = `rgb(${c.join(',')})`; ctx.fill(); ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6; ctx.stroke();
    }
    ctx.restore();
  }

  // solids as faces, back to front
  const faces = [];
  const box = (b, rgb, kind) => {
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
      faces.push({ pts, d: pts.reduce((a, p) => a + p.d, 0) / 4, fill: rgb ? shade(rgb, f[4]) : null, kind });
    }
  };
  model.racks.forEach((r, n) => {
    const t = rec?.sum?.racks[n]?.tIn;
    box(r.box, t != null ? colour(t) : hex('#3b4a5e'), 'rack');
  });
  for (const b of model.obstructions || []) box(b, hex('#8a97aa'), 'obs');
  for (const u of model.units) {
    const xw = u.box.x0, b = { ...u.box, x0: xw === 0 ? 0 : xw - 0.12, x1: xw === 0 ? 0.12 : xw };
    box(b, hex(u.failed ? '#c62828' : u.running ? '#0b5cad' : '#b8c2cf'), 'unit');
  }
  for (const b of model.containment) box(b, null, 'cont');
  faces.sort((a, b) => b.d - a.d);
  for (const f of faces) {
    if (f.kind === 'cont') poly(f.pts, 'rgba(15,27,45,.07)', 'rgba(15,27,45,.55)', 0.8, [4, 3]);
    else poly(f.pts, f.fill, f.kind === 'rack' ? 'rgba(15,27,45,.7)' : 'rgba(15,27,45,.35)', 0.7);
  }

  // return openings and hall outline on top
  for (const p of model.ports) if (p.kind === 'return') {
    const b = p.box, z = model.Lz;
    poly([P(b.x0, b.y0, z), P(b.x1, b.y0, z), P(b.x1, b.y1, z), P(b.x0, b.y1, z)], null, '#687588', 1, [2, 3]);
  }
  const L = model.Lx, W = model.Ly, Hh = model.Lz;
  ctx.strokeStyle = INK; ctx.lineWidth = 1;
  for (const [a, b] of [[[0, 0, Hh], [L, 0, Hh]], [[L, 0, Hh], [L, W, Hh]], [[L, W, Hh], [0, W, Hh]], [[0, W, Hh], [0, 0, Hh]],
    [[0, 0, 0], [0, 0, Hh]], [[L, 0, 0], [L, 0, Hh]], [[L, W, 0], [L, W, Hh]], [[0, W, 0], [0, W, Hh]]]) {
    const [X0, Y0] = S(P(...a)), [X1, Y1] = S(P(...b));
    ctx.beginPath(); ctx.moveTo(X0, Y0); ctx.lineTo(X1, Y1); ctx.stroke();
  }
}

/** PNG data URL of the lightweight 3D view (for the report). */
export function isoImage(model, rec, z, w = 900, h = 560) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
  const ctx = c.getContext('2d'); ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawIso(ctx, w, h, model, rec, { az: -0.6, el: 0.62, z, zoom: 1 });
  return c.toDataURL('image/png');
}
