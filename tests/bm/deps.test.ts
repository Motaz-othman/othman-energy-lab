// Immediate model with preliminary assumptions: classification, height priority and inheritance, conflicts,
// confirmation (single and bulk), and dependency of quantities on their inputs. True north stays missing (it is never
// assumed) and only the quantities that depend on it wait.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { essentialQuestions } from '../../src/lib/bm/questions';
import { buildingSummary, roomQ, surfaceRow, notApplicable, register, confirmItem, requirements, floorSummary, categorySummary, grossFloorArea } from '../../src/lib/bm/schedule';
import { classifySpace } from '../../src/lib/bm/classify';
import { buildWorkbook } from '../../src/lib/bm/excel';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { DEFAULT_SETTINGS, FALLBACK } from '../../src/lib/bm/types';

const FILE = 'BFP-TP-04-clean.dxf';
const load = (f: string) => { const t = fs.readFileSync(path.join(__dirname, 'real', f), 'utf8'); return coordinate([readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })]); };
const c = load(FILE);
const clone = (a: Answers): Answers => structuredClone(a);

describe('space classification', () => {
  const cases: [string, string][] = [
    ['OFFICE 03', 'office'], ['OFF-2', 'office'], ['Admin', 'office'], ['CONF. RM', 'meeting'], ['Meeting Room 2', 'meeting'],
    ['BR2', 'bedroom'], ['MASTER BEDROOM', 'bedroom'], ['Living', 'living'], ['LOUNGE', 'living'], ['RECEPTION', 'lobby'], ['Lobby', 'lobby'],
    ['CORRIDOR', 'circulation'], ['CORR. 1', 'circulation'], ['WC', 'toilet'], ['W.C. 2', 'toilet'], ['Restroom', 'toilet'], ['POWDER', 'toilet'],
    ['KITCHEN', 'kitchen'], ['PANTRY', 'kitchen'], ['Restaurant', 'dining'], ['DINING', 'dining'], ['SHOP 4', 'retail'], ['Classroom 12', 'classroom'],
    ['Patient Room', 'healthcare'], ['SERVER ROOM', 'server'], ['UPS', 'server'], ['LV ROOM', 'electrical'], ['ELEC.', 'electrical'], ['AHU ROOM', 'mechanical'],
    ['STORE', 'storage'], ['STORAGE', 'storage'], ['WALK-IN CLOSET', 'storage'], ['STAIRCASE 1', 'stair'], ['PARKING', 'parking'], ['RISER', 'shaft'],
    ['SHAFT', 'shaft'], ['COLD ROOM', 'cold'], ['FREEZER', 'cold'], ['ATRIUM', 'atrium'], ['WAREHOUSE', 'warehouse'],
  ];
  it.each(cases)('%s → %s', (name, id) => expect(classifySpace(name).cat.id).toBe(id));
  it('no evidence: unclassified, flagged for review', () => {
    const r = classifySpace('ROOM 17'); expect(r.cat.id).toBe('other'); expect(r.review).toBeTruthy();
    expect(classifySpace('').cat.id).toBe('other');
  });
  it('ambiguous or weak evidence is flagged, not hidden', () => {
    expect(classifySpace('HALL').review).toMatch(/weak/);
    expect(classifySpace('STORE / OFFICE').cat.id).toBe('other');
    expect(classifySpace('STORE / OFFICE').review).toMatch(/storage, office/);
    expect(classifySpace('BEDROOM 3').review).toBeUndefined();
  });
});

describe('nothing answered: a usable model at once', () => {
  const p = buildProject(c, emptyAnswers());
  const sm = buildingSummary(p);
  it('heights are preliminary assumptions: fallback floor-to-floor, category clear heights', () => {
    const f = p.building.floors[0];
    expect(f.floorToFloor).toBe(FALLBACK.floorToFloor); expect(f.st.floorToFloor).toBe('assumed');
    for (const s of p.building.spaces) {
      expect(s.st.clearHeight).toBe('assumed');
      expect(s.clearHeight).toBeLessThanOrEqual(f.floorToFloor);
      expect(s.clearBasis).toMatch(/space type/);
      expect(s.rawName).toBe(s.name);
    }
  });
  it('volumes and wall areas are calculated from assumed inputs and marked assumed (never zero, never missing)', () => {
    for (const s of p.building.spaces) {
      const r = roomQ(p, s);
      expect(r.airVolume.v).toBeCloseTo(s.floorArea * s.clearHeight, 9); expect(r.airVolume.st).toBe('assumed');
      expect(r.shellVolume.v).toBeCloseTo(s.floorArea * FALLBACK.floorToFloor, 6);
    }
    expect(sm.extWallGross.v).toBeGreaterThan(0); expect(sm.extWallGross.st).toBe('assumed');
    expect(sm.roof.v).toBeCloseTo(sm.grossArea.v!, 6); expect(sm.roof.st).toBe('assumed');
    expect(sm.groundFloor.v).toBeCloseTo(sm.grossArea.v!, 6);
  });
  it('no north evidence: plan up is assumed (0°), directions are given and marked assumed', () => {
    expect(p.basis.north).toBe('assumed'); expect(p.north.deg).toBe(0);
    const s = p.building.spaces[0].surfaces.find((x) => x.kind === 'wall' && x.boundary === 'exterior')!;
    const w = surfaceRow(p, s);
    expect(w.azimuth.v).toBe(s.azimuth); expect(w.azimuth.st).toBe('assumed'); expect(w.orientation).toMatch(/^(N|NE|E|SE|S|SW|W|NW) /);
  });
  it('register lists every assumption; questions only ask what cannot be assumed', () => {
    const r = register(p), keys = r.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(['north', 'below', 'above', 'ftf:' + FILE, 'win', 'door']));
    expect(keys.some((k) => k.startsWith('catc:'))).toBe(true);
    expect(keys.some((k) => k.startsWith('cath:'))).toBe(true);
    expect(essentialQuestions(c, emptyAnswers(), p).map((q) => q.kind)).toEqual(['north', 'assumptions']);
  });
  it('gbXML and Excel export at once (north assumed plan up is listed, not blocking)', async () => {
    expect(requirements(p, 'excel').ready).toBe(true);
    const g = requirements(p, 'gbxml');
    expect(g.blockers).toEqual([]);
    const wb = buildWorkbook(ExcelJS, p);
    const back = new ExcelJS.Workbook(); await back.xlsx.load(await wb.xlsx.writeBuffer());
    const rooms = back.getWorksheet('Rooms')!;
    const head = (rooms.getRow(1).values as any[]).map(String), air = head.indexOf('Air volume (m³)');
    const cell = rooms.getRow(2).getCell(air);
    expect(typeof cell.value).toBe('number'); expect((cell.fill as any).fgColor.argb).toBe('FFFFF6CC');
    const reg = back.getWorksheet('Assumptions register')!;
    expect(reg.rowCount).toBe(register(p).length + 1);
    expect(back.getWorksheet('Space types')!.rowCount).toBe(categorySummary(p, emptyAnswers()).length + 1);
  });
  it('gross floor area (outline) exceeds the summed room areas', () => {
    const f = p.building.floors[0], g = grossFloorArea(p, f), fsm = floorSummary(p, f);
    expect(g.v!).toBeGreaterThan(fsm.roomArea.v!);
    expect(g.v!).toBeLessThan(fsm.roomArea.v! * 1.6);
  });
});

describe('height priority and inheritance', () => {
  const base = emptyAnswers();
  const p0 = buildProject(c, base);
  const ids = p0.building.spaces.map((s) => s.id);
  it('project default beats category defaults; floor-to-floor change rescales walls', () => {
    const a = clone(base); a.defaults = { floorToFloor: 3.0, ceilingHeight: 2.6 };
    const p = buildProject(c, a);
    expect(p.building.floors[0].st.floorToFloor).toBe('confirmed');
    for (const s of p.building.spaces) if (s.clearBasis.startsWith('floor')) { expect(s.clearHeight).toBeCloseTo(2.6, 9); expect(s.st.clearHeight).toBe('confirmed'); }
    expect(buildingSummary(p).extWallGross.v!).toBeCloseTo(buildingSummary(p0).extWallGross.v! * 3.0 / 3.6, 6);
    expect(p.building.spaces.map((s) => s.floorArea)).toEqual(p0.building.spaces.map((s) => s.floorArea));
  });
  it('category height beats project default; room override survives a category change', () => {
    const cat = p0.building.spaces[0].category;
    const a = clone(base); a.defaults = { ceilingHeight: 2.6 }; a.catHeight = { [cat]: 2.4 }; a.spaces[ids[0]] = { clearHeight: 2.9 };
    const p = buildProject(c, a);
    expect(p.building.spaces[0].clearHeight).toBe(2.9); expect(p.building.spaces[0].clearBasis).toMatch(/room/);
    const same = p.building.spaces.filter((s, i) => i > 0 && s.category === cat);
    for (const s of same) expect(s.clearHeight).toBe(2.4);
    a.catHeight = { [cat]: 2.5 };
    expect(buildProject(c, a).building.spaces[0].clearHeight).toBe(2.9);
  });
  it('a stated clear height above floor-to-floor is a conflict, kept and flagged', () => {
    const a = clone(base); a.floors[FILE] = { floorToFloor: 3.0 }; a.spaces[ids[0]] = { clearHeight: 3.4 };
    const p = buildProject(c, a), s = p.building.spaces[0];
    expect(s.st.clearHeight).toBe('conflict'); expect(roomQ(p, s).airVolume.st).toBe('conflict');
    expect(p.findings.some((f) => f.code === 'height-conflict')).toBe(true);
    expect(register(p).some((r) => r.key === 'rch:' + s.id && r.st === 'conflict')).toBe(true);
  });
  it('assumed clear heights never exceed floor-to-floor', () => {
    const a = clone(base); a.floors[FILE] = { floorToFloor: 2.5 };
    for (const s of buildProject(c, a).building.spaces) expect(s.clearHeight).toBeLessThanOrEqual(2.5 + 1e-9);
  });
  it('opening heads above the clear height are conflicts', () => {
    const a = clone(base); a.defaults = { ceilingHeight: 2.0 };
    const p = buildProject(c, a);
    expect(p.building.spaces.some((s) => s.surfaces.some((x) => x.openings.some((o) => o.conflict)))).toBe(true);
  });
});

describe('confirming assumptions', () => {
  it('bulk confirmation of routine assumptions leaves north for the engineer; exports work before and after it is set', () => {
    const p = buildProject(c, emptyAnswers());
    const a = emptyAnswers();
    for (const r of register(p).filter((x) => x.confirmable)) confirmItem(p, a, r.key);
    const p2 = buildProject(c, a);
    const manual = register(p).filter(x=>!x.confirmable).map(x=>x.key);
    expect(manual).toEqual(expect.arrayContaining(['north','underside','catc:62-kitchen']));
    expect(register(p2).map(x=>x.key)).toEqual(manual);
    expect(requirements(p2, 'gbxml').ready).toBe(true);
    // the values did not change, only their status
    expect(buildingSummary(p2).extWallGross.v).toBeCloseTo(buildingSummary(p).extWallGross.v!, 9);
    expect(buildingSummary(p2).conditionedArea.st).toBe('assumed');
    a.north = 0;
    const p3 = buildProject(c, a);
    expect(requirements(p3, 'gbxml').ready).toBe(true);
    expect(register(p3).map(x=>x.key)).toEqual(manual.filter(k=>k!=='north'));
    expect(verifyRoundTrip(p3, exportGbxml(p3).xml).ok).toBe(true);
  });
});

describe('internal surfaces between conditioned rooms', () => {
  it('are flagged only when both sides are air-conditioned or cooled, or both unconditioned', () => {
    // Isolate the partition rule from changes to the default category of a mixed-use room.
    const conditioned=emptyAnswers();
    for(const room of buildProject(c,conditioned).building.spaces) conditioned.spaces[room.id]={ conditioning:'ac' };
    const p = buildProject(c, conditioned);
    const S = p.building.spaces, by = (id: string) => S.find((x) => x.id === id)!;
    const comfort = (x: string) => x === 'ac' || x === 'cooling';
    let flagged = 0;
    for (const s of S) for (const x of s.surfaces) {
      const adj = x.adjacentSpaceId ? by(x.adjacentSpaceId) : undefined;
      const want = x.boundary === 'adiabatic' || x.boundary === 'interior' && !!adj && comfort(s.conditioning) && comfort(adj.conditioning);
      expect(notApplicable(p, x)).toBe(want);
      if (want) flagged++;
    }
    expect(flagged).toBeGreaterThan(0);
    // a special (process) neighbour keeps the partition listed
    const a = clone(conditioned); const t = S.find((s) => s.surfaces.some((x) => notApplicable(p, x)))!;
    const w = t.surfaces.find((x) => notApplicable(p, x))!;
    a.spaces[w.adjacentSpaceId!] = { conditioning: 'special' } as any;
    const p2 = buildProject(c, a);
    expect(notApplicable(p2, p2.building.spaces.find((s) => s.id === t.id)!.surfaces.find((x) => x.id === w.id)!)).toBe(false);
    // both sides unconditioned or ventilation only: no load either; one side conditioned keeps it
    const b = clone(conditioned); b.spaces[t.id] = { conditioning: 'unconditioned' } as any; b.spaces[w.adjacentSpaceId!] = { conditioning: 'ventilated' } as any;
    const p3 = buildProject(c, b), w3 = p3.building.spaces.find((s) => s.id === t.id)!.surfaces.find((x) => x.id === w.id)!;
    expect(w3.boundary).toBe('interior'); expect(notApplicable(p3, w3)).toBe(true);
    const d = clone(b); d.spaces[w.adjacentSpaceId!] = { conditioning: 'ac' } as any;
    const p4 = buildProject(c, d);
    expect(notApplicable(p4, p4.building.spaces.find((s) => s.id === t.id)!.surfaces.find((x) => x.id === w.id)!)).toBe(false);
  });
});
