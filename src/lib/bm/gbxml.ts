// gbXML 0.37 export (from the same unified model as the Excel schedules) and gbXML import (spaces → plan footprint +
// planar top, openings → wall positions), so an exported file can be read back and checked against the model.
import type { P2, P3, Project, Space, Surface, RawImport, RawRoom, RawOpening, RawFloor, Conditioning, Top } from './types';
import { CONDITIONING_LABEL } from './types';
import { parseXml, kid, kids, txt, esc, type XNode } from './xml';
import * as G from './geom';
import { parseLabel } from './classify';

const COND: Record<Conditioning, string> = { ac: 'HeatedAndCooled', heating: 'Heated', cooling: 'Cooled', special: 'Cooled', ventilated: 'Vented', unconditioned: 'Unconditioned', excluded: 'Unconditioned' };
const storeyId = (id: string) => 'L-' + id.replace(/[^A-Za-z0-9_.-]/g, '_');
const openingType = (type: string) => type === 'window' ? 'FixedWindow' : type === 'door' ? 'NonSlidingDoor' : 'Air';

function rotation(deg: number) {
  const th = deg * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
  return ([x, y, z]: P3): P3 => [x * cs - y * sn, x * sn + y * cs, z];
}

export interface TransferNote { item: string; detail: string }
export interface GbxmlResult { xml: string; notes: TransferNote[]; surfaces: number; openings: number }

export function surfaceType(s: Surface, belowGrade: boolean): string {
  // a virtual division (no wall drawn) is an air boundary: surfaceType "Air" (in both the 0.37 and 7.03 schemas)
  if (s.origin === 'virtual-division') return 'Air';
  if (s.kind === 'wall') return s.boundary === 'exterior' ? 'ExteriorWall' : s.boundary === 'ground' ? 'UndergroundWall' : 'InteriorWall';
  if (s.kind === 'floor') return s.boundary === 'ground' ? (belowGrade ? 'UndergroundSlab' : 'SlabOnGrade') : s.boundary === 'exterior' ? 'RaisedFloor' : 'InteriorFloor';
  if (s.kind === 'roof') return 'Roof';
  return s.boundary === 'exterior' ? 'Roof' : s.boundary === 'interior' ? 'InteriorFloor' : 'Ceiling';
}

// surfaces exported once per physical element: interior pairs from one side
export function exportedSurfaces(p: Project): Surface[] {
  const groups = new Map<string, Surface[]>();
  for (const s of p.building.spaces.flatMap((x) => x.surfaces)) groups.set(s.physicalId, [...(groups.get(s.physicalId) || []), s]);
  const out: Surface[] = [];
  for (const [, l] of groups) {
    if (l.length === 1) { out.push(l[0]); continue; }
    // slabs: the ceiling of the lower space (same polygon as the floor above); partitions: the smaller side, i.e. the face
    // overlap (the other side may include wall-end strips at T-junctions) - independent of the room order
    const pick = l.find((s) => s.kind === 'ceiling') || [...l].sort((a, b) => a.grossArea - b.grossArea || (a.spaceId < b.spaceId ? -1 : 1))[0];
    out.push(pick);
  }
  return out;
}

export function openingPolygon(s: Surface, o: { t0: number; width: number; sill: number; height: number }, floorElev: number): P3[] {
  const v0 = s.vertices[0], v1 = s.vertices[1];
  const u = G.unit([v1[0] - v0[0], v1[1] - v0[1]]);
  const e = s.edge!;
  const a = o.t0 - e.t0, b = a + o.width, z0 = floorElev + o.sill, z1 = z0 + o.height;
  const P = (t: number, z: number): P3 => [v0[0] + u[0] * t, v0[1] + u[1] * t, z];
  return [P(a, z0), P(b, z0), P(b, z1), P(a, z1)];
}

// xsd:decimal never accepts exponent notation (JS writes 1e-7) or non-finite values; 1 nm resolution, trailing zeros dropped
export function dec(x: number): string {
  if (!Number.isFinite(x)) throw new Error('gbXML export: a non-finite number reached the file.');
  const t = x.toFixed(9).replace(/\.?0+$/, '');
  return t === '-0' || t === '' ? '0' : t;
}

export function exportGbxml(p: Project): GbxmlResult {
  const R = rotation(p.north.deg);
  // Preserve model precision, including small pieces of tessellated slabs.
  const loop = (v: P3[], ind: string) => `${ind}<PolyLoop>\n${v.map((q) => { const r = R(q); return `${ind}  <CartesianPoint><Coordinate>${dec(r[0])}</Coordinate><Coordinate>${dec(r[1])}</Coordinate><Coordinate>${dec(r[2])}</Coordinate></CartesianPoint>`; }).join('\n')}\n${ind}</PolyLoop>`;
  const B = p.building, floors = new Map(B.floors.map((f) => [f.id, f]));
  const sid = new Map(B.spaces.map((s) => [s.id, s]));
  const notes: TransferNote[] = [];
  const coverage = p.findings.filter((f) => !f.resolved && (f.severity === 'error' || f.code === 'floor-coverage'));
  notes.push({ item: 'Preliminary model', detail: `${p.id} · ${p.createdAt} · ${B.floors.length} floors. North ${p.north.deg}° (${p.basis.north}) applied to coordinates. ${coverage.length ? 'Check coverage and open issues (' + coverage.length + '). ' : ''}Review assumptions in Excel.` });
  for (const f of coverage) notes.push({ item: f.id, detail: f.message });
  let nOpen = 0, nCurved = 0;
  const usedTypes = new Set<string>(); // one placeholder construction per surface type (schema requires constructionIdRef)
  const L: string[] = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<gbXML xmlns="http://www.gbxml.org/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" temperatureUnit="C" lengthUnit="Meters" areaUnit="SquareMeters" volumeUnit="CubicMeters" useSIUnitsForResults="true" version="0.37">');
  L.push(`  <Campus id="campus-${esc(p.id)}">`);
  L.push(`    <Name>${esc(p.name)}</Name>`);
  L.push(`    <Description>${esc(notes[0].detail)} Preliminary export.</Description>`);
  const totalArea = B.spaces.reduce((q, s) => q + s.floorArea, 0);
  L.push(`    <Building id="${esc(B.id)}" buildingType="Unknown">`);
  L.push(`      <Name>${esc(B.name)}</Name>`);
  L.push(`      <Area>${dec(totalArea)}</Area>`);
  for (const f of B.floors) L.push(`      <BuildingStorey id="${esc(storeyId(f.id))}"><Name>${esc(f.name)}</Name><Level>${dec(f.elevation)}</Level></BuildingStorey>`);
  const exp = exportedSurfaces(p);
  const expBy = new Map(exp.map((e) => [e.physicalId, e]));
  for (const s of B.spaces) {
    const f = floors.get(s.floorId)!;
    L.push(`      <Space id="${esc(s.id)}" conditionType="${COND[s.conditioning]}" buildingStoreyIdRef="${esc(storeyId(f.id))}">`);
    L.push(`        <Name>${esc([s.number, s.name].filter(Boolean).join(' '))}</Name>`);
    L.push(`        <Description>${esc(`${CONDITIONING_LABEL[s.conditioning]}; clear height ${s.clearHeight} m; clear air volume ${s.airVolume} m3; enclosed air volume ${s.enclosedStatus === 'missing' ? 'missing' : s.enclosedVolume + ' m3'} (${s.enclosedStatus}); ACH basis ${s.achBasis}`)}</Description>`);
    L.push(`        <Area>${dec(s.floorArea)}</Area>`);
    L.push(`        <Volume>${dec(s.shellVolume)}</Volume>`);
    L.push(`        <ShellGeometry id="sh-${esc(s.id)}" unit="Meters"><ClosedShell>`);
    for (const x of s.surfaces) L.push(loop(x.vertices, '          '));
    L.push('        </ClosedShell></ShellGeometry>');
    for (const x of s.surfaces) {
      const ex = expBy.get(x.physicalId);
      if (ex) L.push(`        <SpaceBoundary isSecondLevelBoundary="false" surfaceIdRef="${esc(ex.id)}"><PlanarGeometry>\n${loop(x.vertices, '          ')}\n        </PlanarGeometry></SpaceBoundary>`);
    }
    L.push('      </Space>');
  }
  L.push('    </Building>');
  for (const s of exp) {
    const sp = sid.get(s.spaceId)!, f = floors.get(sp.floorId)!;
    const type = surfaceType(s, f.belowGrade);
    const adj = [s.spaceId, ...(s.boundary === 'interior' && s.adjacentSpaceId ? [s.adjacentSpaceId] : [])];
    const sun = s.boundary === 'exterior';
    usedTypes.add(type);
    L.push(`  <Surface id="${esc(s.id)}" surfaceType="${type}" constructionIdRef="con-${type}" exposedToSun="${sun}">`);
    L.push(`    <Name>${esc(`${sp.number} ${s.kind}${s.adjacentSpaceId ? ' / ' + (sid.get(s.adjacentSpaceId)?.number ?? '') : ''}`)}</Name>`);
    for (const a of adj) L.push(`    <AdjacentSpaceId spaceIdRef="${esc(a)}"/>`);
    if (s.kind === 'wall') {
      const w = Math.hypot(s.vertices[1][0] - s.vertices[0][0], s.vertices[1][1] - s.vertices[0][1]);
      const zs = s.vertices.map((v) => v[2]); const r0 = R(s.vertices[0]);
      L.push(`    <RectangularGeometry><Azimuth>${dec(s.azimuth)}</Azimuth><CartesianPoint><Coordinate>${dec(r0[0])}</Coordinate><Coordinate>${dec(r0[1])}</Coordinate><Coordinate>${dec(r0[2])}</Coordinate></CartesianPoint><Tilt>90</Tilt><Width>${dec(w)}</Width><Height>${dec(Math.max(...zs) - Math.min(...zs))}</Height></RectangularGeometry>`);
    }
    L.push(`    <PlanarGeometry>\n${loop(s.vertices, '      ')}\n    </PlanarGeometry>`);
    for (const o of s.openings) {
      nOpen++;
      L.push(`    <Opening id="${esc(o.id + '-' + s.id)}" openingType="${openingType(o.type)}"><Name>${esc(o.source.entity)}</Name><PlanarGeometry>\n${loop(openingPolygon(s, o, f.elevation), '      ')}\n    </PlanarGeometry></Opening>`);
    }
    L.push('  </Surface>');
  }
  L.push('  </Campus>');
  // the air boundary's construction is named as such and carries no layers and no U-value: no fictitious resistance
  if (usedTypes.delete('Air')) L.push('  <Construction id="con-Air"><Name>Air boundary</Name><Description>Virtual division between rooms where no wall is drawn: no layers, no thermal resistance. Treat as an air wall in the receiving tool.</Description></Construction>');
  for (const t of [...usedTypes].sort()) L.push(`  <Construction id="con-${t}"><Name>Unassigned ${t.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}</Name><Description>Placeholder: no construction data in this export. Assign the construction in the receiving software.</Description></Construction>`);
  L.push(`  <DocumentHistory><ProgramInfo id="oel-bm"><CompanyName>OEnergy Lab</CompanyName><ProductName>AI Building Model and Area Schedule Generator</ProductName><Version>Stage 1 beta</Version><Platform>Web browser</Platform></ProgramInfo><CreatedBy programId="oel-bm" date="${new Date().toISOString().slice(0, 19)}" personId="user"/><PersonInfo id="user"><FirstName>OEL</FirstName><LastName>User</LastName></PersonInfo></DocumentHistory>`);
  L.push('</gbXML>');

  // what the target software receives differently (reported, never hidden)
  const cnt = (b: string) => exp.filter((s) => s.boundary === b).length;
  if (cnt('unconditioned-external')) notes.push({ item: 'Unconditioned zones not drawn as rooms', detail: `${cnt('unconditioned-external')} surfaces exported with one adjacent space (${'InteriorWall/InteriorFloor/Ceiling'}). Set the adjacent temperature in the target software.` });
  const nAir = exp.filter((s) => s.origin === 'virtual-division').length;
  if (nAir) notes.push({ item: 'Virtual divisions', detail: `${nAir} boundaries between rooms where no wall is drawn (inferred divisions) exported as surfaceType "Air" with an "Air boundary" construction (no layers, no U-value): no opaque area, no resistance. "Air" is a gbXML surface type in 0.37 and 7.03 (also used for room-separation lines). If the receiving tool does not support air walls, join the rooms or confirm a wall.` });
  if (cnt('adiabatic')) notes.push({ item: 'Adiabatic boundaries', detail: `${cnt('adiabatic')} surfaces stated as facing conditioned areas not modelled: exported with one adjacent space. Most tools treat them as adiabatic; check after import.` });
  if (cnt('unresolved')) notes.push({ item: 'Unresolved boundaries', detail: `${cnt('unresolved')} surfaces still have an unknown boundary.` });
  for (const s of B.spaces) if (s.rings[0].length > 16) nCurved++;
  if (nCurved) notes.push({ item: 'Curved walls', detail: `${nCurved} spaces with curved or many-sided outlines are exported as planar segments (chord deviation ≤ ${(p.settings.arcTol * 1000).toFixed(0)} mm).` });
  for (const s of B.spaces) if (s.conditioning === 'excluded' || s.conditioning === 'special')
    notes.push({ item: s.id, detail: `${CONDITIONING_LABEL[s.conditioning]} mapped to ${COND[s.conditioning]}. Review in the receiving tool.` });
  notes.push({ item: 'Air volume', detail: 'gbXML carries the analytical (floor-to-floor) volume. The clear-height air volume is in each space Description and in the Excel schedule.' });
  notes.push({ item: 'Wall reference', detail: 'Walls are at the room-side face. Partition thickness is not represented.' });
  notes.push({ item: 'Constructions', detail: 'No construction or material data (outside Stage 1). Each surface type refers to an empty placeholder construction named "Unassigned …"; assign constructions in the target software.' });
  return { xml: L.join('\n'), notes, surfaces: exp.length, openings: nOpen };
}

// ---------------- import ----------------
const LEN: Record<string, number> = { Meters: 1, Millimeters: 0.001, Centimeters: 0.01, Feet: 0.3048, Inches: 0.0254, Kilometers: 1000, Miles: 1609.344 };
const pts = (pl: XNode | undefined, k: number): P3[] => kids(pl, 'CartesianPoint').map((cp) => kids(cp, 'Coordinate').map((c) => parseFloat(txt(c)) * k) as P3);
const isH = (n: P3, t = 0.99) => Math.abs(n[2]) >= t;

export function readGbxml(text: string, file: string, bytes: number): RawImport & { conditions: Record<string, Conditioning> } {
  const root = parseXml(text), gb = kid(root, 'gbXML');
  if (!gb) throw new Error(`${file}: not a gbXML file.`);
  const k = LEN[gb.attrs.lengthUnit || 'Meters'] ?? 1;
  const campus = kid(gb, 'Campus'), bld = kid(campus, 'Building');
  if (!campus || !bld) throw new Error(`${file}: gbXML without Campus/Building.`);
  const findings: RawImport['findings'] = [];
  const floors: RawFloor[] = kids(bld, 'BuildingStorey').map((s) => ({ key: s.attrs.id, name: txt(kid(s, 'Name')) || s.attrs.id, elevation: parseFloat(txt(kid(s, 'Level')) || '0') * k, src: { elevation: `${file}: BuildingStorey ${s.attrs.id}` }, file }));
  floors.sort((a, b) => a.elevation! - b.elevation!);
  floors.forEach((f, i) => { f.order = i; });
  const surfaces = kids(campus, 'Surface');
  const bySpace = new Map<string, P3[][]>();
  for (const s of surfaces) {
    const poly = pts(kid(kid(s, 'PlanarGeometry'), 'PolyLoop'), k);
    for (const a of kids(s, 'AdjacentSpaceId')) { const id = a.attrs.spaceIdRef; if (!bySpace.has(id)) bySpace.set(id, []); bySpace.get(id)!.push(poly); }
  }
  const rooms: RawRoom[] = [], conditions: Record<string, Conditioning> = {};
  const spaceFloor = new Map<string, string>();
  const condMap: Record<string, Conditioning> = { HeatedAndCooled: 'ac', Cooled: 'cooling', Heated: 'heating', Vented: 'ventilated', NaturallyVentedOnly: 'ventilated', Unconditioned: 'unconditioned' };
  for (const sp of kids(bld, 'Space')) {
    const id = sp.attrs.id;
    const shell = kid(kid(sp, 'ShellGeometry'), 'ClosedShell');
    const polys = shell ? kids(shell, 'PolyLoop').map((pl) => pts(pl, k)) : bySpace.get(id) || [];
    const ref = { file, entity: id };
    if (!polys.length) { findings.push({ severity: 'error', code: 'gbxml-nogeom', message: `Space ${id} has no geometry.`, source: ref }); continue; }
    const z0 = Math.min(...polys.flat().map((p) => p[2]));
    const bottoms = polys.filter((q) => isH(G.newellNormal(q)) && q.every((p) => Math.abs(p[2] - z0) < 0.005));
    if (!bottoms.length) { findings.push({ severity: 'error', code: 'gbxml-nofloor', message: `Space ${id} has no horizontal floor at its lowest point.`, source: ref }); continue; }
    const fp = G.mpUnion(bottoms.map((q) => G.mpFromRings([G.cleanRing(q.map((p) => [p[0], p[1]] as P2), 1e-4)])));
    const fr = G.mpRings(fp);
    if (fr.length !== 1) findings.push({ severity: 'warning', code: 'gbxml-multipart', message: `Space ${id} floor has ${fr.length} separate parts; the largest is used.`, source: ref });
    const rings = fr.sort((a, b) => G.ringsArea(b) - G.ringsArea(a))[0];
    const tops = polys.filter((q) => { const n = G.newellNormal(q); return n[2] > 0.05; });
    let top: Top | undefined, hint: string | undefined;
    if (tops.length) {
      const tp = tops.flat();
      const zs = tp.map((p) => p[2]);
      if (Math.max(...zs) - Math.min(...zs) < 0.002) top = { kind: 'flat', z: Math.max(...zs) };
      else { const pl = G.fitPlane(tp); top = { kind: 'plane', a: pl.a, b: pl.b, c: pl.c }; if (pl.maxRes > 0.02) hint = `Space ${id}: the top is not one plane (deviation up to ${pl.maxRes.toFixed(2)} m); approximated by a single plane.`; }
    }
    const slanted = polys.some((q) => { const n = G.newellNormal(q); return n[2] < -0.05 && n[2] > -0.99; });
    if (slanted) hint = (hint ? hint + ' ' : '') + `Space ${id}: has inclined floor or wall faces; represented as vertical walls on its floor outline.`;
    const storeyRef = sp.attrs.buildingStoreyIdRef;
    const fl = floors.find((f) => f.key === storeyRef) || [...floors].reverse().find((f) => f.elevation! <= z0 + 0.1) || floors[0];
    if (!fl) continue;
    spaceFloor.set(id, fl.key);
    const label = parseLabel([txt(kid(sp, 'Name')) || id]);
    rooms.push({ ref, floorKey: fl.key, ring: rings[0], holes: rings.slice(1), number: label.number, name: label.name, z0, top, hint });
    const ct = condMap[sp.attrs.conditionType];
    if (ct) conditions[id] = ct;
  }
  if (!kids(bld, 'Space').length) findings.push({ severity: 'error', code: 'gbxml-nospaces', message: `${file}: this gbXML has no rooms or spaces. In Revit: File → Export → gbXML, choose Use Room/Space Volumes, export category Rooms; the rooms must be placed and bounded in the model.`, source: { file, entity: '-' } });
  // storey floor-to-floor: next level; top storey from its spaces' highest point
  floors.forEach((f, i) => {
    if (i + 1 < floors.length) f.floorToFloor = floors[i + 1].elevation! - f.elevation!;
    else { const tops = rooms.filter((r) => r.floorKey === f.key && r.top?.kind === 'flat').map((r) => (r.top as { z: number }).z); if (tops.length) { f.floorToFloor = Math.max(...tops) - f.elevation!; f.src.floorToFloor = `${file}: highest space top`; } }
    if (i + 1 < floors.length) f.src.floorToFloor = `${file}: storey levels`;
  });
  // openings in vertical surfaces
  const openings: RawOpening[] = [];
  let sky = 0, nAz = 0; const northEst: number[] = [];
  for (const s of surfaces) {
    const parent = pts(kid(kid(s, 'PlanarGeometry'), 'PolyLoop'), k);
    if (parent.length < 3) continue;
    const n = G.newellNormal(parent);
    const az = kid(kid(s, 'RectangularGeometry'), 'Azimuth');
    if (az && /Exterior/.test(s.attrs.surfaceType || '') && Math.abs(n[2]) < 0.05) { nAz++; northEst.push(G.norm360(G.planAzimuth([n[0], n[1]]) - parseFloat(txt(az)))); }
    const adjSpace = kids(s, 'AdjacentSpaceId')[0]?.attrs.spaceIdRef;
    for (const o of kids(s, 'Opening')) {
      const q = pts(kid(kid(o, 'PlanarGeometry'), 'PolyLoop'), k);
      if (q.length < 3) continue;
      if (Math.abs(n[2]) > 0.05) { sky++; continue; }
      const dir = G.unit([-n[1], n[0]]);
      const ts = q.map((p) => p[0] * dir[0] + p[1] * dir[1]), zs = q.map((p) => p[2]);
      const ctr: P2 = [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length];
      const fk = (adjSpace && spaceFloor.get(adjSpace)) || floors[0]?.key;
      const fl = floors.find((f) => f.key === fk)!;
      const ot = o.attrs.openingType || '', type: RawOpening['type'] = /Door/i.test(ot) ? 'door' : /^Air$/i.test(ot) ? 'passage' : 'window';
      openings.push({ ref: { file, entity: o.attrs.id, note: o.attrs.openingType }, floorKey: fk, type, at: ctr, dir, width: Math.max(...ts) - Math.min(...ts), height: Math.max(...zs) - Math.min(...zs), sill: Math.min(...zs) - (fl?.elevation ?? 0) });
    }
  }
  if (sky) findings.push({ severity: 'warning', code: 'skylights', message: `${file}: ${sky} openings in roofs or floors (skylights) are not transferred in Stage 1.` });
  let north: RawImport['north'];
  if (northEst.length) {
    const ref = northEst[0], spread = Math.max(...northEst.map((x) => Math.abs(((x - ref + 540) % 360) - 180)));
    if (spread < 1) north = { deg: G.round(ref, 3) % 360, ref: { file, entity: 'RectangularGeometry/Azimuth', note: `${nAz} exterior wall azimuths` } };
  }
  if (!north) {
    const cad = txt(kid(kid(campus, 'Location'), 'CADModelAzimuth'));
    if (cad) findings.push({ severity: 'info', code: 'gbxml-azimuth', message: `${file}: CADModelAzimuth ${cad}° is stated; true north is confirmed separately.` });
  }
  // original model linework (plan) for the comparison view: outlines of vertical surfaces
  const drawing = floors.map((f) => ({ floorKey: f.key, file, texts: [], segs: surfaces.flatMap((s) => {
    const q = pts(kid(kid(s, 'PlanarGeometry'), 'PolyLoop'), k);
    if (q.length < 3 || Math.abs(G.newellNormal(q)[2]) > 0.05) return [];
    const zmin = Math.min(...q.map((p) => p[2]));
    if (zmin < f.elevation! - 0.01 || zmin >= f.elevation! + (f.floorToFloor ?? 3) - 0.01) return [];
    const low = q.filter((p) => Math.abs(p[2] - zmin) < 0.005);
    return low.length >= 2 ? [{ a: [low[0][0], low[0][1]] as P2, b: [low[1][0], low[1][1]] as P2, ref: s.attrs.id, layer: s.attrs.surfaceType || '' }] : [];
  }) }));
  return { floors, rooms, openings, north, levelMarks: [], findings, drawing, sources: [{ file, kind: 'gbXML', role: 'model', bytes }], conditions };
}

// round-trip check: the exported gbXML read back must reproduce the model's quantities
export function verifyRoundTrip(p: Project, xml: string): { ok: boolean; rows: { check: string; model: number; gbxml: number; diff: number }[] } {
  const root = parseXml(xml), gb = kid(root, 'gbXML')!, campus = kid(gb, 'Campus')!, bld = kid(campus, 'Building')!;
  const spaces = kids(bld, 'Space'), surfaces = kids(campus, 'Surface');
  const area = (pl: XNode | undefined) => G.polyArea3(pts(pl, 1));
  const sumType = (re: RegExp) => surfaces.filter((s) => re.test(s.attrs.surfaceType)).reduce((q, s) => q + area(kid(kid(s, 'PlanarGeometry'), 'PolyLoop')), 0);
  const openA = surfaces.flatMap((s) => kids(s, 'Opening')).reduce((q, o) => q + area(kid(kid(o, 'PlanarGeometry'), 'PolyLoop')), 0);
  const exp = exportedSurfaces(p);
  const mSum = (f: (s: Surface) => boolean) => exp.filter(f).reduce((q, s) => q + s.grossArea, 0);
  const rows = [
    { check: 'Spaces', model: p.building.spaces.length, gbxml: spaces.length },
    { check: 'Floor area (m²)', model: p.building.spaces.reduce((q, s) => q + s.floorArea, 0), gbxml: spaces.reduce((q, s) => q + parseFloat(txt(kid(s, 'Area'))), 0) },
    { check: 'Volume (m³)', model: p.building.spaces.reduce((q, s) => q + s.shellVolume, 0), gbxml: spaces.reduce((q, s) => q + parseFloat(txt(kid(s, 'Volume'))), 0) },
    { check: 'Exterior walls (m²)', model: mSum((s) => s.kind === 'wall' && s.boundary === 'exterior'), gbxml: sumType(/^ExteriorWall$/) },
    { check: 'Interior walls (m²)', model: mSum((s) => s.kind === 'wall' && s.boundary !== 'exterior' && s.boundary !== 'ground' && s.origin !== 'virtual-division'), gbxml: sumType(/^InteriorWall$/) },
    { check: 'Air boundaries (m²)', model: mSum((s) => s.origin === 'virtual-division'), gbxml: sumType(/^Air$/) },
    { check: 'Roofs (m²)', model: mSum((s) => surfaceType(s, false) === 'Roof'), gbxml: sumType(/^Roof$/) },
    { check: 'Openings (m²)', model: exp.reduce((q, s) => q + s.openings.reduce((a, o) => a + o.area, 0), 0), gbxml: openA },
    { check: 'Exported surfaces', model: exp.length, gbxml: surfaces.length },
  ].map((r) => ({ ...r, diff: r.model ? Math.abs(r.gbxml - r.model) / Math.abs(r.model) : Math.abs(r.gbxml) }));
  // Keep the existing aggregate safeguards. Only append failed element checks to the UI.
  const requireMatch = (check: string, valid: boolean) => {
    if (!valid) rows.push({ check, model: 1, gbxml: 0, diff: 1 });
  };
  const compare = (check: string, model: number, gbxml: number) => {
    const diff = Math.abs(gbxml - model) / (Math.abs(model) || 1);
    if (!Number.isFinite(diff) || diff >= 1e-4 || (!model && gbxml !== 0))
      rows.push({ check, model, gbxml, diff: Number.isFinite(diff) ? diff : 1 });
  };
  const number = (n: XNode | undefined, tag: string) => {
    const values = kids(n, tag);
    return values.length === 1 && txt(values[0]) ? Number(txt(values[0])) : NaN;
  };
  const index = (label: string, nodes: XNode[], ids: string[], key = 'id') => {
    const map = new Map(nodes.map((n) => [n.attrs[key], n]));
    const expected = new Set(ids);
    requireMatch(label + ' unique IDs', map.size === nodes.length && expected.size === ids.length);
    for (const id of ids) requireMatch(label + ' missing ' + id, map.has(id));
    for (const id of map.keys()) requireMatch(label + ' unexpected ' + id, expected.has(id));
    return map;
  };
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;   // opening sizes are the same physical value computed per side
  const rotate = rotation(p.north.deg);
  const checkLoop = (label: string, expected: P3[], pl?: XNode) => {
    const actual = kids(pl, 'CartesianPoint').map((cp) => kids(cp, 'Coordinate').map((c) => txt(c) ? Number(txt(c)) : NaN) as P3);
    requireMatch(label + ' coordinates', actual.length >= 3 && actual.length === expected.length &&
      actual.every((v, i) => v.length === 3 && rotate(expected[i]).every((x, j) => Math.abs(x - v[j]) <= 1e-8)));
    return actual;
  };
  const planar = (node: XNode) => {
    const plans = kids(node, 'PlanarGeometry'), loops = kids(plans[0], 'PolyLoop');
    return plans.length === 1 && loops.length === 1 ? loops[0] : undefined;
  };
  const B = p.building;
  const ids = new Set<string>();
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    const id = node.attrs.id;
    if (id !== undefined) {
      requireMatch('Unique XML ID ' + id, !!id && !ids.has(id));
      ids.add(id);
    }
    for (const child of node.children) pending.push(child);
  }
  requireMatch('gbXML 0.37 metric units', gb?.attrs.xmlns === 'http://www.gbxml.org/schema' && gb.attrs.version === '0.37' && gb.attrs.lengthUnit === 'Meters' &&
    gb.attrs.areaUnit === 'SquareMeters' && gb.attrs.volumeUnit === 'CubicMeters');
  requireMatch('Building ' + B.id, kids(root, 'gbXML').length === 1 && kids(gb, 'Campus').length === 1 &&
    kids(campus, 'Building').length === 1 && bld?.attrs.id === B.id && spaces.length > 0);
  // north is applied to the coordinates, so no further rotation may be stated (absent = 0, the gbXML default)
  const cadAz = kid(kid(campus, 'Location'), 'CADModelAzimuth');
  compare('CADModelAzimuth', 0, cadAz ? number(kid(campus, 'Location'), 'CADModelAzimuth') : 0);
  compare('Building area', B.spaces.reduce((sum, s) => sum + s.floorArea, 0), number(bld, 'Area'));
  const levels = index('Storey', kids(bld, 'BuildingStorey'), B.floors.map((f) => storeyId(f.id)));
  for (const f of B.floors) compare(f.id + ' level', f.elevation, number(levels.get(storeyId(f.id)), 'Level'));
  const floors = new Map(B.floors.map((f) => [f.id, f]));
  const rooms = index('Space', spaces, B.spaces.map((s) => s.id));
  const faces = index('Surface', surfaces, exp.map((s) => s.id));
  const physical = new Map(exp.map((s) => [s.physicalId, s]));
  const owners = new Map<string, string[]>();
  const roomFloor = new Map(B.spaces.map((s) => [s.id, floors.get(s.floorId)!]));
  for (const s of B.spaces) {
    const room = rooms.get(s.id);
    if (!room) continue;
    requireMatch(s.id + ' storey / conditioning', room.attrs.buildingStoreyIdRef === storeyId(s.floorId) && room.attrs.conditionType === COND[s.conditioning]);
    compare(s.id + ' area', s.floorArea, number(room, 'Area'));
    compare(s.id + ' volume', s.shellVolume, number(room, 'Volume'));
    const shells = kids(room, 'ShellGeometry'), closed = kids(shells[0], 'ClosedShell'), loops = kids(closed[0], 'PolyLoop');
    requireMatch(s.id + ' shell', shells.length === 1 && shells[0].attrs.id === 'sh-' + s.id && shells[0].attrs.unit === 'Meters' && closed.length === 1 && loops.length === s.surfaces.length);
    const boundaries = index(s.id + ' boundary', kids(room, 'SpaceBoundary'), s.surfaces.map((x) => physical.get(x.physicalId)!.id), 'surfaceIdRef');
    let volume = 0, floorArea = 0, shellArea = 0;
    const residual = [0, 0, 0];
    const origin = rotate([s.rings[0][0][0], s.rings[0][0][1], s.z0]);
    s.surfaces.forEach((x, i) => {
      const host = physical.get(x.physicalId)!;
      const id = host.id;
      requireMatch(x.id + ' owner', x.spaceId === s.id);
      if (x !== host) {
        requireMatch(x.id + ' paired with ' + id, x.boundary === 'interior' && x.adjacentSpaceId === host.spaceId &&
          x.openings.length === host.openings.length && x.openings.every((o) => host.openings.some((other) =>
            other.id === o.id && other.type === o.type && near(other.width, o.width) && near(other.height, o.height) && near(other.sill, o.sill))));
      }
      owners.set(id, [...(owners.get(id) || []), s.id]);
      const boundary = boundaries.get(id);
      if (boundary) checkLoop(x.id + ' boundary', x.vertices, planar(boundary));
      const v = checkLoop(x.id + ' shell', x.vertices, loops[i]);
      if (v.length < 3) return;
      const a = G.polyArea3(v), n = G.newellNormal(v);
      compare(x.id + ' shell area', x.grossArea, a);
      if (x.kind === 'floor') floorArea += a;
      shellArea += a;
      // Divergence theorem in local coordinates. Signed areas cancel on a closed shell.
      for (let k = 0; k < 3; k++) {
        residual[k] += n[k] * a;
        volume += (v[0][k] - origin[k]) * n[k] * a / 3;
      }
    });
    // 1 ppm of the shell area: rounding of micrometre-quantised vertices (Clipper integer geometry) stays far below it; a
    // real gap (the independent check allows 1 mm × the extent) far above
    requireMatch(s.id + ' shell closure', Math.hypot(...residual) < 1e-6 * Math.max(1, shellArea));
    compare(s.id + ' shell volume', s.shellVolume, volume);
    compare(s.id + ' floor polygons', s.floorArea, floorArea);
  }
  const openingIds = new Set<string>();
  const physOwners = new Map<string, Set<string>>();
  for (const sp of B.spaces) for (const x of sp.surfaces) { if (!physOwners.has(x.physicalId)) physOwners.set(x.physicalId, new Set()); physOwners.get(x.physicalId)!.add(sp.id); }
  for (const s of exp) {
    const face = faces.get(s.id), floor = roomFloor.get(s.spaceId);
    if (!face || !floor) continue;
    const adj = [s.spaceId];
    if (s.boundary === 'interior') adj.push(s.adjacentSpaceId!);
    const refs = kids(face, 'AdjacentSpaceId').map((a) => a.attrs.spaceIdRef);
    const sides = owners.get(s.id) || [];
    // the spaces whose shells contain this piece in the model must be exactly the ones that reference it in the file
    // (a wall-end strip at an angled junction is adjacent to two spaces but lies in one shell only)
    const shellOwners = [...(physOwners.get(s.physicalId) || [])];
    requireMatch(s.id + ' adjacency ' + adj.join('/'), refs.length === adj.length && new Set(adj).size === adj.length &&
      adj.every((id) => rooms.has(id) && refs.includes(id)) && sides.length === shellOwners.length && shellOwners.every((id) => sides.includes(id)) && sides.includes(s.spaceId));
    requireMatch(s.id + ' type', face.attrs.surfaceType === surfaceType(s, floor.belowGrade) && face.attrs.exposedToSun === String(s.boundary === 'exterior'));
    const v = checkLoop(s.id, s.vertices, planar(face));
    compare(s.id + ' area', s.grossArea, G.polyArea3(v));
    if (s.kind === 'wall' && v.length >= 3) {
      const rect = kid(face, 'RectangularGeometry');
      const zs = v.map((q) => q[2]);
      compare(s.id + ' azimuth', s.azimuth, number(rect, 'Azimuth'));
      compare(s.id + ' tilt', 90, number(rect, 'Tilt'));
      compare(s.id + ' width', Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]), number(rect, 'Width'));
      compare(s.id + ' height', Math.max(...zs) - Math.min(...zs), number(rect, 'Height'));
    }
    const openings = index(s.id + ' hosted opening', kids(face, 'Opening'), s.openings.map((o) => o.id + '-' + s.id));
    for (const o of s.openings) {
      const node = openings.get(o.id + '-' + s.id);
      if (!node) continue;
      const label = o.id + ' on ' + s.id;
      requireMatch(label + ' unique host', !openingIds.has(o.id));
      openingIds.add(o.id);
      requireMatch(label + ' type', node.attrs.openingType === openingType(o.type));
      const poly = checkLoop(label, openingPolygon(s, o, floor.elevation), planar(node));
      compare(label + ' area', o.area, G.polyArea3(poly));
      requireMatch(label + ' containment', containsOpening(v, poly));
    }
  }
  return { ok: rows.every((r) => r.diff < 1e-4), rows };
}

// Wall loops start with the bottom edge. Check both jambs and every roof break
// between them, including intermediate low points on a sloping wall.
function containsOpening(wall: P3[], opening: P3[]): boolean {
  if (wall.length < 3 || opening.length !== 4) return false;
  const [a, b] = wall, dx = b[0] - a[0], dy = b[1] - a[1], width = Math.hypot(dx, dy);
  const t = (v: P3) => ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / width;
  const left = t(opening[0]), right = t(opening[1]), head = opening[2][2], eps = 1e-7;
  if (!(left >= -eps && right <= width + eps && right > left && opening[0][2] >= a[2] - eps && head > opening[0][2])) return false;
  for (let i = 1; i < wall.length; i++) {
    const u = wall[i], v = wall[(i + 1) % wall.length], x = t(u), y = t(v);
    if (x <= y || x < left || y > right) continue;
    for (const q of [Math.max(left, y), Math.min(right, x)]) {
      if (q >= y && q <= x && head > v[2] + (u[2] - v[2]) * (q - y) / (x - y) + eps) return false;
    }
  }
  return true;
}
export type { Space };
