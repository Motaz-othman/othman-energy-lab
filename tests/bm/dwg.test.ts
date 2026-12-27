// DWG version gate (the LibreDWG conversion itself runs in the browser worker and is checked end to end)
import { describe, it, expect } from 'vitest';
import { dwgVersion, dwgRejection } from '../../src/lib/bm/dwg';
const head = (s: string) => new TextEncoder().encode(s + '\0\0\0\0\0\0').buffer;
describe('DWG version gate', () => {
  it('accepts the AutoCAD 2018 format only', () => {
    expect(dwgVersion(head('AC1032'))).toMatchObject({ code: 'AC1032', accepted: true, label: 'AutoCAD 2018 or later' });
    for (const c of ['AC1027', 'AC1024', 'AC1021', 'AC1018', 'AC1015', 'AC1014']) expect(dwgVersion(head(c))!.accepted).toBe(false);
  });
  it('names the saved version and the remedy when refusing', () => {
    const m = dwgRejection('plan.dwg', dwgVersion(head('AC1027')));
    expect(m).toContain('AutoCAD 2013–2017'); expect(m).toContain('AutoCAD 2018 Drawing'); expect(m).toContain('DXF');
  });
  it('refuses a file without a DWG header', () => {
    expect(dwgVersion(head('PK\x03\x04xx'))).toBeNull();
    expect(dwgRejection('x.dwg', null)).toContain('not a DWG file');
  });
});
