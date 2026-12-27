// Minimal ASCII DXF writer for synthetic validation drawings (rooms, window/door blocks, north arrow, texts, level marks).
type P = [number, number];
export interface DxfRoom { pts: P[]; bulges?: number[]; label: string[]; layer?: string }
export interface DxfIns { block: string; at: P; rot?: number; sx?: number; attrs?: Record<string, string>; layer?: string }
export interface DxfDoc { units?: number; rooms: DxfRoom[]; inserts?: DxfIns[]; texts?: { at: P; text: string; layer?: string }[]; lines?: [P, P, string][]; raw?: string[]; blocks?: { name: string; ents: string[] }[] }

let h = 0x100;
const H = () => (h++).toString(16).toUpperCase();
const g = (c: number, v: string | number) => `${c}\n${v}\n`;

export const lwpoly = (pts: P[], layer: string, closed = true, bulges: number[] = []) =>
  g(0, 'LWPOLYLINE') + g(5, H()) + g(8, layer) + g(90, pts.length) + g(70, closed ? 1 : 0) + pts.map((p, i) => g(10, p[0]) + g(20, p[1]) + (bulges[i] ? g(42, bulges[i]) : '')).join('');
export const line = (a: P, b: P, layer: string) => g(0, 'LINE') + g(5, H()) + g(8, layer) + g(10, a[0]) + g(20, a[1]) + g(11, b[0]) + g(21, b[1]);
export const arc = (c: P, r: number, a0: number, a1: number, layer: string) => g(0, 'ARC') + g(5, H()) + g(8, layer) + g(10, c[0]) + g(20, c[1]) + g(40, r) + g(50, a0) + g(51, a1);
export const text = (at: P, s: string, layer = 'A-TEXT', ht = 200) => g(0, 'TEXT') + g(5, H()) + g(8, layer) + g(10, at[0]) + g(20, at[1]) + g(40, ht) + g(1, s);

// standard blocks in mm: a window 1 unit long along X (scaled by sx = width), a 900 door (leaf + swing), a north arrow pointing +Y
export const STD_BLOCKS = [
  { name: 'WIN-1', ents: [line([0, 0], [1, 0], '0'), line([0, 100], [1, 100], '0'), line([0, 200], [1, 200], '0')] },
  { name: 'DOOR-900', ents: [line([0, 0], [0, 900], '0'), arc([0, 0], 900, 0, 90, '0'), line([0, 0], [900, 0], '0')] },
  { name: 'NORTH-ARROW', ents: [line([0, 0], [0, 1000], '0'), line([0, 1000], [-200, 700], '0'), line([0, 1000], [200, 700], '0')] },
];

export function dxf(doc: DxfDoc): string {
  let s = g(0, 'SECTION') + g(2, 'HEADER') + g(9, '$ACADVER') + g(1, 'AC1015') + (doc.units !== undefined ? g(9, '$INSUNITS') + g(70, doc.units) : '') + g(0, 'ENDSEC');
  s += g(0, 'SECTION') + g(2, 'BLOCKS');
  for (const b of [...STD_BLOCKS, ...(doc.blocks || [])]) s += g(0, 'BLOCK') + g(5, H()) + g(8, '0') + g(2, b.name) + g(70, 0) + g(10, 0) + g(20, 0) + g(3, b.name) + b.ents.join('') + g(0, 'ENDBLK') + g(5, H()) + g(8, '0');
  s += g(0, 'ENDSEC') + g(0, 'SECTION') + g(2, 'ENTITIES');
  for (const r of doc.rooms) {
    s += lwpoly(r.pts, r.layer || 'A-AREA-ROOM', true, r.bulges);
    const cx = r.pts.reduce((q, p) => q + p[0], 0) / r.pts.length, cy = r.pts.reduce((q, p) => q + p[1], 0) / r.pts.length;
    r.label.forEach((t, i) => { s += text([cx, cy - i * 300], t, 'A-AREA-IDEN'); });
  }
  for (const i of doc.inserts || []) {
    const attrs = Object.entries(i.attrs || {});
    s += g(0, 'INSERT') + g(5, H()) + g(8, i.layer || (i.block.startsWith('WIN') ? 'A-GLAZ' : i.block.startsWith('DOOR') ? 'A-DOOR' : 'A-SYMB')) + (attrs.length ? g(66, 1) : '') + g(2, i.block) + g(10, i.at[0]) + g(20, i.at[1]) + g(41, i.sx ?? 1) + g(42, 1) + g(50, i.rot ?? 0);
    for (const [k, v] of attrs) s += g(0, 'ATTRIB') + g(5, H()) + g(8, 'A-GLAZ') + g(10, i.at[0]) + g(20, i.at[1]) + g(40, 100) + g(1, v) + g(2, k) + g(70, 0);
    if (attrs.length) s += g(0, 'SEQEND') + g(5, H()) + g(8, 'A-GLAZ');
  }
  for (const t of doc.texts || []) s += text(t.at, t.text, t.layer || 'A-ANNO-LEVL');
  for (const [a, b, l] of doc.lines || []) s += line(a, b, l);
  for (const r of doc.raw || []) s += r;
  return s + g(0, 'ENDSEC') + g(0, 'EOF');
}

export const rect = (x0: number, y0: number, x1: number, y1: number): P[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
