// DWG import: version check, then DWG → DXF in the browser with LibreDWG (GPL-3.0, @mlightcad/libredwg-web),
// loaded as a separate module only when a DWG is uploaded; the DXF text goes to the existing DXF reader.
// Only the AutoCAD 2018 file format (AC1032, written by AutoCAD 2018 and every later release so far) is accepted.

const VERSIONS: Record<string, string> = {
  AC1032: 'AutoCAD 2018 or later', AC1027: 'AutoCAD 2013–2017', AC1024: 'AutoCAD 2010–2012', AC1021: 'AutoCAD 2007–2009',
  AC1018: 'AutoCAD 2004–2006', AC1015: 'AutoCAD 2000–2002', AC1014: 'AutoCAD R14', AC1012: 'AutoCAD R13',
};
export const DWG_ACCEPTED = 'AC1032';

export interface DwgVersion { code: string; label: string; accepted: boolean }

// the first six bytes of a DWG name its file format (e.g. AC1032)
export function dwgVersion(buf: ArrayBuffer): DwgVersion | null {
  const b = new Uint8Array(buf, 0, Math.min(6, buf.byteLength));
  const code = String.fromCharCode(...b);
  if (!/^AC\d{4}$/.test(code)) return null;
  // a newer format than 2018 (none exists yet) is tried as well: LibreDWG reports a failure if it cannot read it
  return { code, label: VERSIONS[code] || (code > DWG_ACCEPTED ? 'a newer AutoCAD release' : 'an old AutoCAD release'), accepted: code >= DWG_ACCEPTED };
}

export function dwgRejection(file: string, v: DwgVersion | null): string {
  if (!v) return `${file}: not a DWG file (no AutoCAD version header). Save it again from your CAD program as DWG or DXF.`;
  return `${file}: saved as ${v.label} (format ${v.code}). This tool reads DWG in the AutoCAD 2018 format only, the format every AutoCAD release since 2018 writes. In AutoCAD use Save As → "AutoCAD 2018 Drawing (*.dwg)", or save as DXF.`;
}

let mod: any = null;
async function lib() {
  if (!mod) { const { LibreDwg } = await import('@mlightcad/libredwg-web'); mod = (await LibreDwg.create()).wasmInstance; }
  return mod;
}

// LibreDWG returns 0 on success, a value below 128 for recoverable issues (unknown objects skipped) and 128 or more
// for a critical error; a DXF that it could not write is a failure either way
export async function dwgToDxf(buf: ArrayBuffer, file: string): Promise<{ bytes: Uint8Array; skipped: boolean }> {
  const w = await lib();
  const inp = '/in.dwg', out = '/out.dxf';
  try {
    w.FS.writeFile(inp, new Uint8Array(buf));
    const err: number = w.dwg_write_dxf(inp, out);
    const ok = w.FS.analyzePath(out, false).exists;
    if (err >= 128 || !ok) throw new Error(`${file}: the DWG could not be converted (LibreDWG error ${err}). Save it as DXF from your CAD program and upload the DXF.`);
    const bytes: Uint8Array = w.FS.readFile(out);   // kept as bytes: the DXF reader works line by line on them
    if (!hasEntities(bytes)) throw new Error(`${file}: the DWG converted without any drawing entities. Save it as DXF from your CAD program and upload the DXF.`);
    return { bytes, skipped: err > 0 };
  } finally {
    for (const f of [inp, out]) if (w.FS.analyzePath(f, false).exists) w.FS.unlink(f);
  }
}

const ENT = [69, 78, 84, 73, 84, 73, 69, 83];   // ENTITIES
function hasEntities(b: Uint8Array): boolean {
  for (let i = b.indexOf(69); i >= 0 && i + ENT.length <= b.length; i = b.indexOf(69, i + 1)) { let k = 1; while (k < ENT.length && b[i + k] === ENT[k]) k++; if (k === ENT.length) return true; }
  return false;
}
