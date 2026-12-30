// Minimal IFC4 STEP writer for a synthetic BIM test model: storeys, extruded spaces (one clipped by a sloped plane),
// windows with OverallWidth/OverallHeight, true north. Units: millimetres.
type P = [number, number];
export interface IfcSpaceDef { name: string; long: string; pts: P[]; height: number; slope?: { z0: number; dzdy: number } }
export interface IfcWinDef { at: P; dir: P; width: number; height: number; sill: number; depth: number; door?: boolean }
export interface IfcStoreyDef { name: string; elev: number; spaces: IfcSpaceDef[]; windows?: IfcWinDef[] }

// opts.siteZ: the building placed at a height (site / sea-level datum); opts.attr: the storeys' Elevation attribute as
// written (another datum, or null for none); opts.unlinked: spaces left out of the spatial structure
export function ifc(storeys: IfcStoreyDef[], trueNorth: P = [0, 1], opts: { siteZ?: number; attr?: (elev: number) => number | null; unlinked?: boolean } = {}): string {
  let n = 0; const L: string[] = [];
  const add = (s: string) => { n++; L.push(`#${n}=${s};`); return `#${n}`; };
  const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  let g = 0; const gid = () => { let s = ''; let v = ++g * 7919; for (let i = 0; i < 22; i++) { s += CH[(v + i * 13) % 64]; v = Math.floor(v / 3) + i; } return `'${s}'`; };
  const f = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  const pt3 = (x: number, y: number, z: number) => add(`IFCCARTESIANPOINT((${f(x)},${f(y)},${f(z)}))`);
  const pt2 = (x: number, y: number) => add(`IFCCARTESIANPOINT((${f(x)},${f(y)}))`);
  const dir3 = (x: number, y: number, z: number) => add(`IFCDIRECTION((${f(x)},${f(y)},${f(z)}))`);
  const person = add(`IFCPERSON($,$,'',$,$,$,$,$)`), org = add(`IFCORGANIZATION($,'OEL test',$,$,$)`);
  const po = add(`IFCPERSONANDORGANIZATION(${person},${org},$)`), app = add(`IFCAPPLICATION(${org},'1','test writer','tw')`);
  const oh = add(`IFCOWNERHISTORY(${po},${app},$,.ADDED.,$,$,$,0)`);
  const units = [add(`IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)`), add(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`), add(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`), add(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`)];
  const ua = add(`IFCUNITASSIGNMENT((${units.join(',')}))`);
  const zA = dir3(0, 0, 1), xA = dir3(1, 0, 0);
  const origin = add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, 0)},${zA},${xA})`);
  const tn = add(`IFCDIRECTION((${f(trueNorth[0])},${f(trueNorth[1])}))`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${origin},${tn})`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const proj = add(`IFCPROJECT(${gid()},${oh},'Synthetic test',$,$,$,$,(${ctx}),${ua})`);
  const sitePl = add(`IFCLOCALPLACEMENT($,${origin})`);
  const site = add(`IFCSITE(${gid()},${oh},'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bPl = add(`IFCLOCALPLACEMENT(${sitePl},${opts.siteZ ? add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, opts.siteZ)},${zA},${xA})`) : origin})`);
  const bld = add(`IFCBUILDING(${gid()},${oh},'Building',$,$,${bPl},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${gid()},${oh},$,$,${proj},(${site}))`);
  add(`IFCRELAGGREGATES(${gid()},${oh},$,$,${site},(${bld}))`);
  const sts: string[] = [];
  for (const s of storeys) {
    const sp = add(`IFCLOCALPLACEMENT(${bPl},${add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, s.elev)},${zA},${xA})`)})`);
    const st = add(`IFCBUILDINGSTOREY(${gid()},${oh},'${s.name}',$,$,${sp},$,$,.ELEMENT.,${(() => { const v = opts.attr ? opts.attr(s.elev) : s.elev; return v == null ? '$' : f(v); })()})`);
    sts.push(st);
    const spaces: string[] = [];
    for (const r of s.spaces) {
      const pts = [...r.pts, r.pts[0]].map((p) => pt2(p[0], p[1]));
      const prof = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${pts.join(',')}))`)})`);
      let solid = add(`IFCEXTRUDEDAREASOLID(${prof},${origin},${zA},${f(r.height)})`);
      let kind = 'SweptSolid';
      if (r.slope) {
        const l = Math.hypot(r.slope.dzdy, 1);
        const pl = add(`IFCPLANE(${add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, r.slope.z0)},${add(`IFCDIRECTION((0.,${-r.slope.dzdy / l},${1 / l}))`)},${xA})`)})`);
        const hs = add(`IFCHALFSPACESOLID(${pl},.F.)`);
        solid = add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${solid},${hs})`);
        kind = 'Clipping';
      }
      const rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','${kind}',(${solid}))`);
      const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
      const pl = add(`IFCLOCALPLACEMENT(${sp},${origin})`);
      spaces.push(add(`IFCSPACE(${gid()},${oh},'${r.name}',$,$,${pl},${shape},'${r.long}',.ELEMENT.,.INTERNAL.,$)`));
    }
    if (spaces.length && !opts.unlinked) add(`IFCRELAGGREGATES(${gid()},${oh},$,$,${st},(${spaces.join(',')}))`);
    const els: string[] = [];
    for (const w of s.windows || []) {
      const nx = -w.dir[1], ny = w.dir[0], hw = w.width / 2, hd = w.depth / 2;
      const c = (a: number, b: number): P => [w.at[0] + w.dir[0] * a + nx * b, w.at[1] + w.dir[1] * a + ny * b];
      const ps = [c(-hw, -hd), c(hw, -hd), c(hw, hd), c(-hw, hd), c(-hw, -hd)].map((p) => pt2(p[0], p[1]));
      const prof = add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${ps.join(',')}))`)})`);
      const pos = add(`IFCAXIS2PLACEMENT3D(${pt3(0, 0, w.sill)},${zA},${xA})`);
      const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${pos},${zA},${f(w.height)})`);
      const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`);
      const pl = add(`IFCLOCALPLACEMENT(${sp},${origin})`);
      els.push(w.door ? add(`IFCDOOR(${gid()},${oh},'D',$,$,${pl},${shape},$,${f(w.height)},${f(w.width)},.DOOR.,$,$)`) : add(`IFCWINDOW(${gid()},${oh},'W',$,$,${pl},${shape},$,${f(w.height)},${f(w.width)},.WINDOW.,$,$)`));
    }
    if (els.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${gid()},${oh},$,$,(${els.join(',')}),${st})`);
  }
  add(`IFCRELAGGREGATES(${gid()},${oh},$,$,${bld},(${sts.join(',')}))`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');\nFILE_NAME('synthetic.ifc','2026-12-27T00:00:00',(''),(''),'test','test','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${L.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

// two storeys; ground: office + corridor + store (thin walls, 0 mm gaps as BIM spaces often touch at wall centre lines);
// first: office under a mono-pitch roof (3.0 m at y = 0 rising to 4.0 m at y = 8 m), true north rotated 20° east
const deg = (20 * Math.PI) / 180;
export const IFC_MODEL = ifc([
  { name: 'Level 0', elev: 0, spaces: [
    { name: 'G01', long: 'Office', pts: [[0, 0], [8000, 0], [8000, 8000], [0, 8000]], height: 3500 },
    { name: 'G02', long: 'Corridor', pts: [[8000, 0], [10000, 0], [10000, 8000], [8000, 8000]], height: 3500 },
    { name: 'G03', long: 'Store', pts: [[10000, 0], [14000, 0], [14000, 8000], [10000, 8000]], height: 3500 },
  ], windows: [{ at: [4000, -100], dir: [1, 0], width: 2400, height: 1500, sill: 900, depth: 200 }, { at: [9000, -100], dir: [1, 0], width: 1000, height: 2100, sill: 0, depth: 200, door: true }] },
  { name: 'Level 1', elev: 3500, spaces: [
    { name: '101', long: 'Office', pts: [[0, 0], [8000, 0], [8000, 8000], [0, 8000]], height: 5000, slope: { z0: 3000, dzdy: 0.125 } },
  ] },
], [-Math.sin(deg), Math.cos(deg)]);
