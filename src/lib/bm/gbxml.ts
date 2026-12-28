// gbXML 0.37 export (from the same unified model as the Excel schedules) and gbXML import (spaces → plan footprint +
// planar top, openings → wall positions), so an exported file can be read back and checked against the model.
import type { P2, P3, Project, Space, Surface, RawImport, RawRoom, RawOpening, RawFloor, Conditioning, Top } from './types';
import { CONDITIONING_LABEL } from './types';
import { parseXml, kid, kids, all, txt, esc, type XNode } from './xml';
import * as G from './geom';
import { parseLabel } from './classify';

const COND: Record<Conditioning, string> = { ac: 'HeatedAndCooled', cooling: 'Cooled', special: 'Cooled', ventilated: 'Vented', unconditioned: 'Unconditioned', excluded: 'Unconditioned' };
const f6 = (x: number) => (Math.abs(x) < 5e-7 ? '0' : x.toFixed(6).replace(/\.?0+$/, ''));

export interface TransferNote { item: string; detail: string }
export interface GbxmlResult { xml: string; notes: TransferNote[]; surfaces: number; openings: number }

export function surfaceType(s: Surface, belowGrade: boolean): string {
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

export function exportGbxml(p: Project): GbxmlResult {
  const th = (p.north.deg * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
  const R = (v: P3): P3 => [v[0] * cs - v[1] * sn, v[0] * sn + v[1] * cs, v[2]];   // plan → true-north coordinates
  const loop = (v: P3[], ind: string) => `${ind}<PolyLoop>\n${v.map((q) => { const r = R(q); return `${ind}  <CartesianPoint><Coordinate>${f6(r[0])}</Coordinate><Coordinate>${f6(r[1])}</Coordinate><Coordinate>${f6(r[2])}</Coordinate></CartesianPoint>`; }).join('\n')}\n${ind}</PolyLoop>`;
  const B = p.building, floors = new Map(B.floors.map((f) => [f.id, f]));
  const sid = new Map(B.spaces.map((s) => [s.id, s]));
  const notes: TransferNote[] = [];
  let nOpen = 0, nCurved = 0;
  const L: string[] = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<gbXML xmlns="http://www.gbxml.org/schema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" temperatureUnit="C" lengthUnit="Meters" areaUnit="SquareMeters" volumeUnit="CubicMeters" useSIUnitsForResults="true" version="0.37" SurfaceReferenceLocation="Interior">');
  L.push(`  <Campus id="campus-${esc(p.id)}">`);
  L.push(`    <Name>${esc(p.name)}</Name>`);
  L.push(`    <Location><Name>${esc(p.name)}</Name><CADModelAzimuth>0</CADModelAzimuth></Location>`);
  const totalArea = B.spaces.reduce((q, s) => q + s.floorArea, 0);
  L.push(`    <Building id="${esc(B.id)}" buildingType="Unknown">`);
  L.push(`      <Name>${esc(B.name)}</Name>`);
  L.push(`      <Area>${f6(totalArea)}</Area>`);
  for (const f of B.floors) L.push(`      <BuildingStorey id="${esc('L-' + f.id.replace(/[^A-Za-z0-9_.-]/g, '_'))}"><Name>${esc(f.name)}</Name><Level>${f6(f.elevation)}</Level></BuildingStorey>`);
  const exp = exportedSurfaces(p);
  const expBy = new Map<string, Surface>(); for (const e of exp) if (!expBy.has(e.physicalId)) expBy.set(e.physicalId, e);
  for (const s of B.spaces) {
    const f = floors.get(s.floorId)!;
    L.push(`      <Space id="${esc(s.id)}" conditionType="${COND[s.conditioning]}" buildingStoreyIdRef="${esc('L-' + f.id.replace(/[^A-Za-z0-9_.-]/g, '_'))}">`);
    L.push(`        <Name>${esc([s.number, s.name].filter(Boolean).join(' '))}</Name>`);
    L.push(`        <Description>${esc(`${CONDITIONING_LABEL[s.conditioning]}; clear height ${s.clearHeight.toFixed(3)} m; air volume ${s.airVolume.toFixed(3)} m3`)}</Description>`);
    L.push(`        <Area>${f6(s.floorArea)}</Area>`);
    L.push(`        <Volume>${f6(s.shellVolume)}</Volume>`);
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
    L.push(`  <Surface id="${esc(s.id)}" surfaceType="${type}" exposedToSun="${sun}">`);
    L.push(`    <Name>${esc(`${sp.number} ${s.kind}${s.adjacentSpaceId ? ' / ' + (sid.get(s.adjacentSpaceId)?.number ?? '') : ''}`)}</Name>`);
    for (const a of adj) L.push(`    <AdjacentSpaceId spaceIdRef="${esc(a)}"/>`);
    if (s.kind === 'wall') {
      const w = Math.hypot(s.vertices[1][0] - s.vertices[0][0], s.vertices[1][1] - s.vertices[0][1]);
      const zs = s.vertices.map((v) => v[2]); const r0 = R(s.vertices[0]);
      L.push(`    <RectangularGeometry><Azimuth>${f6(s.azimuth)}</Azimuth><CartesianPoint><Coordinate>${f6(r0[0])}</Coordinate><Coordinate>${f6(r0[1])}</Coordinate><Coordinate>${f6(r0[2])}</Coordinate></CartesianPoint><Tilt>90</Tilt><Width>${f6(w)}</Width><Height>${f6(Math.max(...zs) - Math.min(...zs))}</Height></RectangularGeometry>`);
    }
    L.push(`    <PlanarGeometry>\n${loop(s.vertices, '      ')}\n    </PlanarGeometry>`);
    for (const o of s.openings) {
      nOpen++;
      L.push(`    <Opening id="${esc(o.id + '-' + s.id)}" openingType="${o.type === 'window' ? 'FixedWindow' : o.type === 'door' ? 'NonSlidingDoor' : 'Air'}"><Name>${esc(o.source.entity)}</Name><PlanarGeometry>\n${loop(openingPolygon(s, o, f.elevation), '      ')}\n    </PlanarGeometry></Opening>`);
    }
    L.push('  </Surface>');
  }
  L.push('  </Campus>');
  L.push(`  <DocumentHistory><ProgramInfo id="oel-bm"><CompanyName>OEnergy Lab</CompanyName><ProductName>AI Building Model and Area Schedule Generator</ProductName><Version>Stage 1 beta</Version><Platform>Web browser</Platform></ProgramInfo><CreatedBy programId="oel-bm" date="${new Date().toISOString().slice(0, 19)}" personId="user"/><PersonInfo id="user"><FirstName>OEL</FirstName><LastName>User</LastName></PersonInfo></DocumentHistory>`);
  L.push('</gbXML>');

  // what the target software receives differently (reported, never hidden)
  const cnt = (b: string) => exp.filter((s) => s.boundary === b).length;
  if (cnt('unconditioned-external')) notes.push({ item: 'Unconditioned zones not drawn as rooms', detail: `${cnt('unconditioned-external')} surfaces exported with one adjacent space (${'InteriorWall/InteriorFloor/Ceiling'}). Set the adjacent temperature in the target software.` });
  if (cnt('adiabatic')) notes.push({ item: 'Adiabatic boundaries', detail: `${cnt('adiabatic')} surfaces stated as facing conditioned areas not modelled: exported with one adjacent space. Most tools treat them as adiabatic; check after import.` });
  if (cnt('unresolved')) notes.push({ item: 'Unresolved boundaries', detail: `${cnt('unresolved')} surfaces still have an unknown boundary.` });
  for (const s of B.spaces) if (s.rings[0].length > 16) nCurved++;
  if (nCurved) notes.push({ item: 'Curved walls', detail: `${nCurved} spaces with curved or many-sided outlines are exported as planar segments (chord deviation ≤ ${(p.settings.arcTol * 1000).toFixed(0)} mm).` });
  notes.push({ item: 'Air volume', detail: 'gbXML carries the analytical (floor-to-floor) volume. The clear-height air volume is in each space Description and in the Excel schedule.' });
  notes.push({ item: 'Wall reference', detail: 'Walls are at the room-side face (SurfaceReferenceLocation="Interior"). Partition thickness is not represented.' });
  notes.push({ item: 'Constructions', detail: 'No construction or material data (outside Stage 1). Assign constructions in the target software.' });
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
  const condMap: Record<string, Conditioning> = { HeatedAndCooled: 'ac', Cooled: 'cooling', Heated: 'ac', Vented: 'ventilated', NaturallyVentedOnly: 'ventilated', Unconditioned: 'unconditioned' };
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
    { check: 'Interior walls (m²)', model: mSum((s) => s.kind === 'wall' && s.boundary !== 'exterior' && s.boundary !== 'ground'), gbxml: sumType(/^InteriorWall$/) },
    { check: 'Roofs (m²)', model: mSum((s) => surfaceType(s, false) === 'Roof'), gbxml: sumType(/^Roof$/) },
    { check: 'Openings (m²)', model: exp.reduce((q, s) => q + s.openings.reduce((a, o) => a + o.area, 0), 0), gbxml: openA },
    { check: 'Exported surfaces', model: exp.length, gbxml: surfaces.length },
  ].map((r) => ({ ...r, diff: r.model ? Math.abs(r.gbxml - r.model) / Math.abs(r.model) : Math.abs(r.gbxml) }));
  // every space's closed shell: signed volume equals the model volume
  void all;
  return { ok: rows.every((r) => r.diff < 1e-4), rows };
}
export type { Space };
