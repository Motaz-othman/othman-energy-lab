// Progressive evidence (RAG layer 2: the drawing itself). Level 0 is the item row (facts only). Level 1 adds the room's
// simplified geometry: its outline in local coordinates (origin at the outline's lower-left corner, 0.1 m, at most 16
// points), the openings on each edge (type and width) and the texts written inside it. Level 2 is a drawing extract
// (image, browser rendered) and is sent only when the engineer allowed drawing extracts. Absolute coordinates, layer names,
// file names and entity ids never leave the device.
import type { Project, RawImport, Space } from '../../types';

type P = [number, number];
const r1 = (x: number) => Math.round(x * 10) / 10;

// Douglas-Peucker on a closed ring
function simplify(ring: P[], tol: number): P[] {
  if (ring.length <= 4) return ring;
  let a = 0, b = 0, far = -1;   // split the ring at its two farthest-apart points
  for (let i = 0; i < ring.length; i++) for (let j = i + 1; j < ring.length; j++) { const d = Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]); if (d > far) { far = d; a = i; b = j; } }
  const dp = (pts: P[]): P[] => {
    if (pts.length < 3) return pts;
    const [p, q] = [pts[0], pts[pts.length - 1]], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-9;
    let k = -1, dm = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((q[0] - p[0]) * (p[1] - pts[i][1]) - (p[0] - pts[i][0]) * (q[1] - p[1])) / L; if (d > dm) { dm = d; k = i; } }
    return dm <= tol ? [p, q] : [...dp(pts.slice(0, k + 1)).slice(0, -1), ...dp(pts.slice(k))];
  };
  const h1 = dp(ring.slice(a, b + 1)), h2 = dp([...ring.slice(b), ...ring.slice(0, a + 1)]);
  return [...h1.slice(0, -1), ...h2.slice(0, -1)];
}

export function outline(s: Space, maxPts = 16): P[] {
  let ring = s.rings[0] as P[], tol = 0.1;
  let out = simplify(ring, tol);
  while (out.length > maxPts && tol < 5) { tol *= 1.6; out = simplify(ring, tol); }
  const x0 = Math.min(...out.map((p) => p[0])), y0 = Math.min(...out.map((p) => p[1]));
  return out.map((p) => [r1(p[0] - x0), r1(p[1] - y0)] as P);
}

// texts written inside the room (names and size tags), from the reader's labels; at most 6, 60 characters each
export function roomTexts(s: Space, raw?: RawImport): string[] {
  const r = raw?.rooms.find((x) => x.ref.file === s.source.file && x.ref.entity === s.source.entity);
  return (r?.labels || []).map((l) => l.text.replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean).slice(0, 6);
}

// openings per wall run: "door 0.9" etc., with the neighbour it leads to
export function openingsList(s: Space, ref: (id: string) => string): string[] {
  const out: string[] = [];
  for (const f of s.surfaces) if (f.kind === 'wall') for (const o of f.openings) out.push(`${o.type} ${r1(o.width)} m to ${f.boundary === 'interior' && f.adjacentSpaceId ? ref(f.adjacentSpaceId) : f.boundary}`);
  return out.slice(0, 12);
}

export function geometryRow(s: Space, ref: (id: string) => string, raw?: RawImport): string {
  const t = roomTexts(s, raw);
  return `outline (m): ${outline(s).map((p) => p.join(',')).join(' ')} | openings: ${openingsList(s, ref).join('; ') || 'none'}${t.length ? ` | texts inside: ${t.map((x) => '"' + x.replace(/"/g, "'") + '"').join(', ')}` : ''}`;
}

// level 2: an SVG extract of the drawing around a room (linework and the room outline only; no texts beyond the window,
// no layer names). The browser turns it into a PNG; the server accepts PNG/JPEG only.
export function extractSvg(p: Project, roomId: string, px = 512): string | null {
  const s = p.building.spaces.find((x) => x.id === roomId); if (!s) return null;
  const ring = s.rings[0];
  let x0 = Math.min(...ring.map((q) => q[0])), y0 = Math.min(...ring.map((q) => q[1])), x1 = Math.max(...ring.map((q) => q[0])), y1 = Math.max(...ring.map((q) => q[1]));
  const m = Math.max(2, 0.35 * Math.max(x1 - x0, y1 - y0)); x0 -= m; y0 -= m; x1 += m; y1 += m;
  const w = x1 - x0, h = y1 - y0, k = px / Math.max(w, h), X = (x: number) => ((x - x0) * k).toFixed(1), Y = (y: number) => ((y1 - y) * k).toFixed(1);
  const layers = (p.drawing || []).filter((d) => d.floorKey === s.floorId);
  const segs = layers.flatMap((d) => d.segs).filter((g) => Math.max(g.a[0], g.b[0]) >= x0 && Math.min(g.a[0], g.b[0]) <= x1 && Math.max(g.a[1], g.b[1]) >= y0 && Math.min(g.a[1], g.b[1]) <= y1).slice(0, 6000);
  const texts = layers.flatMap((d) => d.texts).filter((t) => t.at[0] >= x0 && t.at[0] <= x1 && t.at[1] >= y0 && t.at[1] <= y1).slice(0, 80);
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * k)}" height="${Math.round(h * k)}"><rect width="100%" height="100%" fill="#fff"/>`
    + `<path d="${segs.map((g) => `M${X(g.a[0])} ${Y(g.a[1])}L${X(g.b[0])} ${Y(g.b[1])}`).join('')}" stroke="#222" stroke-width="1" fill="none"/>`
    + `<path d="M${ring.map((q) => `${X(q[0])} ${Y(q[1])}`).join('L')}Z" fill="rgba(220,40,40,0.12)" stroke="#d22" stroke-width="2"/>`
    + texts.map((t) => `<text x="${X(t.at[0])}" y="${Y(t.at[1])}" font-size="${Math.max(9, Math.min(16, (t.h || 0.2) * k))}" font-family="sans-serif">${esc(t.text.split(/\r?\n/)[0].slice(0, 30))}</text>`).join('')
    + '</svg>';
}
