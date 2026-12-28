"""From lab run python -B tests/bm/test_export_integrity.py (openpyxl, lxml).
Set GBXML_037_XSD to an available local schema to include XSD validation.
All DXF imports and exports stay in memory. Heights are benchmark inputs.
"""
import base64
import io
import json
import math
import os
import subprocess
import unittest
from collections import Counter, defaultdict
from pathlib import Path

from lxml import etree as ET
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
DRIVER = r"""
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import {dxf,rect} from './tests/bm/dxf-writer';
import {readDxf} from './src/lib/bm/dxf';
import {coordinate} from './src/lib/bm/coordinate';
import {buildProject,emptyAnswers} from './src/lib/bm/build';
import {exportGbxml,verifyRoundTrip} from './src/lib/bm/gbxml';
import {buildWorkbook} from './src/lib/bm/excel';
import {register} from './src/lib/bm/schedule';
import {DEFAULT_SETTINGS} from './src/lib/bm/types';
async function run(){
  const file=process.argv[2], synthetic=file==='swap.dxf';
  const text=synthetic ? dxf({units:4, rooms:[
    {pts:rect(0,0,2000,5000),label:['101','OFFICE']},
    {pts:rect(2125,0,6125,5000),label:['102','OFFICE']}],
    inserts:[{block:'WIN-1',at:[500,-100],sx:1000}]}) : fs.readFileSync('tests/bm/real/'+file,'utf8');
  const ans={...emptyAnswers(), floors:{[file]:{elevation:0,floorToFloor:3,ceilingHeight:2.7}},
             below:'ground',above:'exterior'};
  if(process.argv[3]) ans.north=Number(process.argv[3]);
  const c=coordinate([readDxf(text,file,file,{arcTol:DEFAULT_SETTINGS.arcTol,bytes:text.length})]);
  if(synthetic) ans.categories.office='heating';
  const p=buildProject(c,ans);
  const before=JSON.stringify(p);
  const {xml}=exportGbxml(p);
  const data=await buildWorkbook(ExcelJS,p,{answers:ans}).xlsx.writeBuffer();
  if(xml.includes('SurfaceReferenceLocation=')) throw Error('Invalid gbXML 0.37 attribute');
  if(JSON.stringify(p)!==before) throw Error('export mutated the model');
  const errors=x=>verifyRoundTrip(p,x).rows.filter(r=>!(r.diff<1e-4));
  const bad=fs.readFileSync(0,'utf8');
  console.log(JSON.stringify({p,xml,xlsx:Buffer.from(data).toString('base64'),register:register(p),
    errors:errors(xml),mutations:bad ? JSON.parse(bad).map(errors) : []}));
}
run().catch(e=>{console.error(e);process.exitCode=1});
"""


def export(file, angle='', mutations=None):
    code = """const js=require('esbuild').buildSync({stdin:{contents:%s,resolveDir:process.cwd()},
        platform:'node',packages:'external',bundle:true,write:false}).outputFiles[0].text;
        new Function('require',js)(require)""" % json.dumps(DRIVER)
    return json.loads(subprocess.check_output(
        ['node', '-e', code, '--', 'driver', file, str(angle)], cwd=ROOT,
        input=json.dumps(mutations).encode() if mutations else b''))


def parse(xml):
    tree = ET.fromstring(xml.encode(), ET.XMLParser(no_network=True, resolve_entities=False))
    if tree.tag != '{http://www.gbxml.org/schema}gbXML':
        raise ValueError(tree.tag)
    for node in tree.iter():
        node.tag = ET.QName(node).localname
    return tree


def vertices(loop):
    return [tuple(float(x.text) for x in pt.findall('Coordinate')) for pt in loop.findall('CartesianPoint')]


def minus(a, b):
    return tuple(x-y for x, y in zip(a, b))


def cross(a, b):
    x, y, z = a
    u, v, w = b
    return y*w-z*v, z*u-x*w, x*v-y*u


def dot(a, b):
    return math.fsum(x*y for x, y in zip(a, b))


def triangles(poly):
    for i in range(1, len(poly)-1):
        yield poly[0], poly[i], poly[i+1]


def area(poly):
    normals = [cross(minus(b, a), minus(c, a)) for a, b, c in triangles(poly)]
    return math.hypot(*(math.fsum(col) for col in zip(*normals))) / 2


def unmatched_edges(polys):
    # A wall can be split at a partition while its slab has one continuous edge.
    # Split at collinear vertices before requiring one reverse edge per segment.
    points = {tuple(round(x, 8) for x in pt) for poly in polys for pt in poly}
    edges = Counter()
    for poly in polys:
        for a, b in zip(poly, poly[1:]+poly[:1]):
            d = minus(b, a)
            length = math.hypot(*d)
            if length < 1e-8:
                continue
            cuts = []
            for q in points:
                v = minus(q, a)
                t = dot(v, d)/length
                if -1e-8 <= t <= length+1e-8 and math.hypot(*cross(v, d))/length < 1e-8:
                    cuts.append((t, q))
            cuts.sort()
            edges.update((u, v) for (_, u), (_, v) in zip(cuts, cuts[1:]))
    return [(a,b) for (a,b), n in edges.items() if n != 1 or edges[b,a] != 1]


def signed_volume(polys):
    origin = polys[0][0]
    return math.fsum(dot(minus(a, origin), cross(minus(b, origin), minus(c, origin)))
                     for poly in polys for a, b, c in triangles(poly)) / 6


def model_index(p):
    spaces = {s['id']: s for s in p['building']['spaces']}
    groups = defaultdict(list)
    for s in spaces.values():
        for x in s['surfaces']:
            groups[x['physicalId']].append(x)
    physical = {k: min(v, key=lambda x: (x['kind'] != 'ceiling', x['grossArea'], x['spaceId']))
                for k, v in groups.items()}
    return spaces, physical


class Integrity(unittest.TestCase):
    def close(self, actual, expected, name):
        self.assertTrue(math.isclose(actual, expected, rel_tol=1e-8, abs_tol=1e-9),
                        f'{name}: {actual} vs {expected}')

    def verify_xml(self, p, root):
        spaces, physical = model_index(p)
        ids = root.xpath('//@id')
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(root.get('version'), '0.37')
        self.assertEqual(float(root.findtext('Campus/Location/CADModelAzimuth')), 0)
        angle = math.radians(p['north']['deg'])
        co, si = math.cos(angle), math.sin(angle)

        def check_poly(loop, face):
            v = vertices(loop)
            self.assertEqual(len(v), len(face['vertices']), face['id'])
            for (x, y, z), point in zip(face['vertices'], v):
                self.assertLess(math.dist((co*x-si*y, si*x+co*y, z), point), 1e-8, face['id'])
            self.close(area(v), face['grossArea'], face['id'])
            return v

        self.close(float(root.findtext('Campus/Building/Area')), sum(s['floorArea'] for s in spaces.values()), 'total area')
        rooms = {s.get('id'): s for s in root.findall('Campus/Building/Space')}
        self.assertEqual(rooms.keys(), spaces.keys())
        floors = {f['id']: f for f in p['building']['floors']}
        for sid, s in spaces.items():
            room = rooms[sid]
            conditions = dict(ac='HeatedAndCooled', heating='Heated', cooling='Cooled', special='Cooled',
                              unconditioned='Unconditioned', excluded='Unconditioned', ventilated='Vented')
            self.assertEqual(room.get('conditionType'), conditions[s['conditioning']], sid)
            self.close(float(room.findtext('Volume')), s['shellVolume'], sid+' volume')
            self.close(float(room.findtext('Area')), s['floorArea'], sid+' area')
            self.close(sum((1 if i == 0 else -1)*area([(x,y,0) for x,y in ring])
                           for i, ring in enumerate(s['rings'])), s['floorArea'], sid+' footprint')
            loops = room.findall('ShellGeometry/ClosedShell/PolyLoop')
            self.assertEqual(len(loops), len(s['surfaces']), sid)
            shell = [check_poly(loop, x) for loop, x in zip(loops, s['surfaces'])]
            self.assertFalse(unmatched_edges(shell), sid+' shell closure')
            self.close(signed_volume(shell), s['shellVolume'], sid+' shell')
            bounds = {b.get('surfaceIdRef'): b for b in room.findall('SpaceBoundary')}
            self.assertCountEqual([b.get('surfaceIdRef') for b in room.findall('SpaceBoundary')],
                                  [physical[x['physicalId']]['id'] for x in s['surfaces']], sid)
            for x in s['surfaces']:
                check_poly(bounds[physical[x['physicalId']]['id']].find('PlanarGeometry/PolyLoop'), x)

        faces = {x.get('id'): x for x in root.findall('Campus/Surface')}
        self.assertCountEqual(faces.keys(), [x['id'] for x in physical.values()])
        for x in physical.values():
            fid = x['id']
            face = faces[fid]
            adj = [x['spaceId']]
            if x['boundary'] == 'interior':
                adj.append(x['adjacentSpaceId'])
            self.assertCountEqual(face.xpath('AdjacentSpaceId/@spaceIdRef'), adj, fid)
            wall = check_poly(face.find('PlanarGeometry/PolyLoop'), x)
            if x['kind'] == 'wall':
                dx, dy, _ = minus(wall[1], wall[0])
                az = math.degrees(math.atan2(dy, -dx))
                stated = float(face.findtext('RectangularGeometry/Azimuth'))
                self.assertLess(abs(math.remainder(stated-az, 360)), .001, fid)
            expected = {o['id']+'-'+fid: o for o in x['openings']}
            self.assertCountEqual(face.xpath('Opening/@id'), expected.keys(), fid+' host')
            for op in face.findall('Opening'):
                oid = op.get('id')
                o = expected[oid]
                self.assertEqual(op.get('openingType'), dict(window='FixedWindow', door='NonSlidingDoor',
                                                              passage='Air')[o['type']], oid)
                poly = vertices(op.find('PlanarGeometry/PolyLoop'))
                self.close(area(poly), o['area'], oid)
                width = math.hypot(dx, dy)
                base = floors[spaces[x['spaceId']]['floorId']]['elevation'] + o['sill']
                start = o['t0']-x['edge']['t0']
                self.assertEqual(len(poly), 4)
                for q, i, j in zip(poly, (0,1,1,0), (0,0,1,1)):
                    u, v, _ = minus(q, wall[0])
                    t = (u*dx+v*dy)/width
                    self.close((u*dy-v*dx)/width, 0, oid+' plane')
                    self.close(t, start+i*o['width'], oid+' position')
                    self.close(q[2], base+j*o['height'], oid+' level')
                    self.assertTrue(-1e-8 <= t <= width+1e-8 and q[2] >= wall[0][2]-1e-8, oid)
                    # Test each top segment covering the jamb in wall-local coordinates.
                    for a, b in zip(wall[1:], wall[2:]+wall[:1]):
                        ta, tb = (dot(minus(pt, wall[0]), (dx,dy,0))/width for pt in (a,b))
                        if ta > tb and tb-1e-9 <= t <= ta+1e-9:
                            self.assertLessEqual(q[2], b[2]+(a[2]-b[2])*(t-tb)/(ta-tb)+1e-8, oid)

    def verify_excel(self, result, wb):
        p = result['p']
        spaces, physical = model_index(p)

        def table(name, *keys):
            rows = iter(wb[name].values)
            headers = next(rows)
            data = {}
            for row in rows:
                record = dict(zip(headers, row))
                key = tuple(record[k] for k in keys)
                self.assertNotIn(key, data, name)
                data[key] = record
            return data

        summary = {row[0]: row[1] for row in wb['Summary'].values}
        self.assertEqual(summary['Model created'], p['createdAt'])
        self.assertEqual(summary['True north (clockwise from plan up)'], p['north']['deg'])
        rooms = table('Rooms', 'Room ID')
        env = table('Envelope (all surfaces)', 'Surface ID')
        schemes = {'External walls': set(), 'Partitions': set(), 'Roofs, floors, ceilings': set()}
        for s in spaces.values():
            for x in s['surfaces']:
                name = 'Roofs, floors, ceilings' if x['kind'] != 'wall' else (
                    'External walls' if x['boundary'] in ('exterior', 'ground') else 'Partitions')
                schemes[name].add((x['id'],))
        for name, keys in schemes.items():
            rows = table(name, 'Surface ID')
            self.assertEqual(keys, rows.keys(), name)
            for key, row in rows.items():
                for col in ('Room ID', 'Gross (m²)', 'Net (m²)', 'gbXML type'):
                    self.assertEqual(row[col], env[key][col], str(key))
        openings = table('Openings', 'Opening ID', 'Parent surface')
        cats = table('Space categories', 'Category ID')
        reg = table('Assumptions register', 'Item key')
        self.assertCountEqual(reg.keys(), [(r['key'],) for r in result['register']])
        for r in result['register']:
            row = reg[r['key'],]
            self.assertEqual((row['Status'], row['Item'], row['Value used'] or ''),
                             (r['st'].capitalize(), r['item'], r['value']))
        self.assertCountEqual([r[1] for r in wb['Assumptions and findings'].values if r[0]=='Assumption'],
                              [a['id'] for a in p['assumptions']])
        areas = defaultdict(list)
        for sid, s in spaces.items():
            row = rooms.pop((sid,))
            areas[s['category']].append(s['floorArea'])
            self.assertEqual(row['Category ID'], s['category'])
            self.assertEqual(row['Floor ID'], s['floorId'])
            self.assertEqual(row['ACH basis'], s['achBasis'])
            for col, key in [('Floor area (m²)','floorArea'), ('Analytical volume (m³)','shellVolume'),
                             ('Air volume (m³)','airVolume'), ('Enclosed air volume (m³)','enclosedVolume'),
                             ('ACH volume (m³)', 'airVolume' if s['achBasis']=='clear' else 'enclosedVolume')]:
                self.close(row[col], s[key], sid+' '+col)
            for x in s['surfaces']:
                fid = x['id']
                row = env.pop((fid,))
                host = physical[x['physicalId']]['id']
                self.assertEqual(row['Room ID'], sid, fid)
                self.assertEqual(row['Adjacent room ID'] or None, x.get('adjacentSpaceId'), fid)
                self.assertEqual(row['gbXML surface ID'], host)
                self.assertEqual(row['Counted in building total']=='Yes', fid==host)
                self.close(row['Gross (m²)'], x['grossArea'], fid)
                self.close(row['Net (m²)'], x['netArea'], fid)
                if x['kind']=='wall':
                    self.close(row['Azimuth (°)'], x['azimuth'], fid)
                for o in x['openings']:
                    op = openings.pop((o['id'],fid))
                    self.assertEqual(op['Room ID'], sid)
                    self.assertEqual(op['gbXML host ID'], host)
                    self.assertEqual(op['gbXML opening ID'], o['id']+'-'+host)
                    for col,key in [('Width (m)','width'),('Height (m)','height'),('Sill (m)','sill'),('Area (m²)','area')]:
                        self.close(op[col], o[key], o['id'])
        for cat, values in areas.items():
            row = cats.pop((cat,))
            self.assertEqual(row['Spaces'], len(values))
            self.close(row['Total area (m²)'], sum(values), cat)
        self.assertFalse(rooms or env or openings or cats)

    def test_real(self):
        files = sorted((ROOT/'tests/bm/real').glob('*.dxf'))
        self.assertEqual(len(files), 4)
        for file in files:
            with self.subTest(file=file.name):
                result = export(file.name)
                self.assertFalse(result['errors'])
                p = result['p']
                spaces, physical = model_index(p)
                self.assertTrue(spaces)
                self.verify_xml(p, parse(result['xml']))
                with io.BytesIO(base64.b64decode(result['xlsx'])) as buf:
                    self.verify_excel(result, load_workbook(buf))
                print(file.name, len(spaces), 'rooms,', len(physical), 'surfaces,',
                      sum(len(x['openings']) for x in physical.values()), 'openings')
                if 'TP-01' in file.name:
                    roofs = [x['vertices'] for x in physical.values() if x['kind']=='roof']
                    self.close(sum(map(area, roofs)), 143.62809984, 'roof')
                    rounded = [[tuple(math.floor(v*1000+.5)/1000 for v in pt) for pt in poly] for poly in roofs]
                    self.close(sum(map(area, rounded)), 143.610747, 'historical mm rounding')
                del result, p, spaces, physical

    @unittest.skipUnless(os.getenv('GBXML_037_XSD'), 'No local GBXML_037_XSD supplied')
    def test_schema(self):
        schema = ET.XMLSchema(ET.parse(os.environ['GBXML_037_XSD'], ET.XMLParser(no_network=True)))
        for file in sorted((ROOT/'tests/bm/real').glob('*.dxf')):
            schema.assertValid(ET.fromstring(export(file.name)['xml'].encode()))

    def test_mutations(self):
        file = 'swap.dxf'
        result = export(file, 30)
        self.assertFalse(result['errors'])
        p = result['p']
        root = parse(result['xml'])
        self.verify_xml(p, root)
        self.assertEqual(sorted(float(v.text) for v in root.findall('.//Space/Volume')), [30,60])
        changes = []
        def reject(tree):
            with self.assertRaises(AssertionError):
                self.verify_xml(p, tree)
            changes.append(ET.tostring(tree, encoding='unicode'))

        a,b = root.findall('.//Space/Volume')
        a.text,b.text = b.text,a.text
        reject(root)
        root = parse(result['xml'])
        op = root.find('.//Opening')
        next(x for x in root.findall('.//Surface') if x is not op.getparent() and
             x.get('surfaceType')=='ExteriorWall').append(op)
        reject(root)
        root = parse(result['xml'])
        partition = root.find(".//Surface[@surfaceType='InteriorWall']")
        partition.getparent().remove(partition)
        reject(root)
        root = parse(result['xml'])
        root.find('.//AdjacentSpaceId').set('spaceIdRef','missing')
        reject(root)
        root = parse(result['xml'])
        root.find('.//ClosedShell/PolyLoop/CartesianPoint/Coordinate').text='99'
        reject(root)
        failures = export(file, 30, changes)['mutations']
        self.assertEqual(len(failures), len(changes))
        for error, reason in zip(failures, ['volume','hosted opening','Surface missing','adjacency','shell']):
            self.assertTrue(any(reason in row['check'] for row in error), error)
        wb = load_workbook(io.BytesIO(base64.b64decode(result['xlsx'])))
        self.verify_excel(result, wb)
        a,b = wb['Rooms']['L2'], wb['Rooms']['L3']
        a.value,b.value = b.value,a.value
        with self.assertRaisesRegex(AssertionError,'Analytical volume'):
            self.verify_excel(result, wb)
        a.value,b.value = b.value,a.value
        wb['Openings']['R2'] = 'wrong-host'
        with self.assertRaisesRegex(AssertionError, 'wrong-host'):
            self.verify_excel(result, wb)


if __name__ == '__main__':
    unittest.main(verbosity=2)
