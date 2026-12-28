import {it,expect} from 'vitest';
import {sheetScale} from '../../src/lib/bm/pdf';
import {checkBatch,checkMemory} from '../../src/lib/bm/limits';
it('requires calibration for uncertain scales and respects user units',()=>{
 expect(sheetScale(['Plan 1:100','Section 1:50'],1)).toBeNull();
 expect(sheetScale(['Plan'],1)).toBeNull();
 expect(sheetScale(['1 : 100'],2)).toBeCloseTo(200*.0254/72,8);
});
it('preserves the current cap and rejects ambiguous filenames before reading',()=>{
 expect(()=>checkBatch([{name:'A.dxf',size:61e6}])).not.toThrow();
 expect(()=>checkBatch([{name:'A.dxf',size:500000001}])).toThrow(/500 MB/);
 expect(()=>checkBatch([{name:'A.dxf',size:10},{name:'a.dxf',size:20}])).toThrow(/duplicate/);
 expect(()=>checkMemory('a.dwg',35e6)).toThrow(/DXF/);
 expect(()=>checkMemory('a.dxf',10e6,{usedJSHeapSize:100e6,jsHeapSizeLimit:110e6})).toThrow();
});
import {measurement,nearestEdge} from '../../src/lib/bm/measure';
it('measures a calibrated outline and finds the nearest edge',()=>{
 expect(measurement('distance',[[0,0],[3,4]])).toBe('5.000 m');
 expect(measurement('area',[[0,0],[3,0],[3,4]])).toBe('6.00 m²');
 expect(measurement('angle',[[0,0],[3,0],[3,4]])).toBe('90.0°');
 expect(nearestEdge([3,2],[[0,0],[3,0],[3,4]])).toBe(1);
});
