// 3D analytical model (three.js, loaded on demand): the same room-side surfaces that go to Excel and gbXML.
// Colour by thermal boundary; windows and doors drawn on their parent walls; click a surface to select it.
// Surfaces are merged into a few buffers per slice of rooms and drawn as each slice is ready, so the first picture
// appears at once on large models; selecting a room or surface only redraws a small overlay, never the whole model.
import { useEffect, useRef, useState } from 'react';
import { emptyMesh, addSpaces, isFaint, triangulate3 } from '../../lib/bm/mesh3d';
import { VIEWER_RESIZE } from './ModelNavigation.jsx';
import { ZoomBox } from './WorkspaceUi.jsx';

const COL = { exterior: 0x8aa4bd, ground: 0x8d7b68, interior: 0xd9dee4, 'unconditioned-external': 0xc9b98f, adiabatic: 0xc5d7c7, unresolved: 0xe03131 };
const OPEN = { window: 0x4dabf7, door: 0x82c91e };
const SLICE = 300;   // rooms per drawing step

export function preloadThree() { return Promise.all([import('three'), import('three/examples/jsm/controls/OrbitControls.js')]); }

export default function ModelView({ project, selSpace, selSurface, onPick, floorOnly, camera, v2, onlyFloor }) {
  const host = useRef(null), st = useRef(null);
  const [ready, setReady] = useState(false), [built, setBuilt] = useState(0), [progress, setProgress] = useState(null);
  useEffect(() => {
    let dead = false, cleanup = () => {};
    (async () => {
      const [THREE, { OrbitControls }] = await preloadThree();
      if (dead || !host.current) return;
      const el = host.current, W = el.clientWidth, H = el.clientHeight || 400;
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.setSize(W, H); renderer.setClearColor(0xf6f8fa);
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
      const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(-30, -50, 80); scene.add(dl);
      const cam = new THREE.PerspectiveCamera(40, W / H, 0.1, 5000); cam.up.set(0, 0, 1);
      const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true;
      const base = new THREE.Group(), overlay = new THREE.Group(); scene.add(base, overlay);
      const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
      // draw only when something changed (camera, damping, new geometry): an idle model costs no GPU time
      let raf = 0, dirty = true;
      const loop = () => { raf = requestAnimationFrame(loop); if (ctl.update() || dirty) { renderer.render(scene, cam); dirty = false; } };
      ctl.addEventListener('change', () => { dirty = true; if (camera && st.current?.camKey) camera.current = { key: st.current.camKey, pos: cam.position.toArray(), target: ctl.target.toArray() }; });
      loop();
      const onResize = () => { const w = el.clientWidth, h = el.clientHeight || 400; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); dirty = true; };
      const ro = new ResizeObserver(onResize); ro.observe(el);
      window.addEventListener(VIEWER_RESIZE, onResize);
      let down = null;
      const onDown = (e) => { down = [e.clientX, e.clientY]; };
      const onUp = (e) => {
        if (!down || Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]) > 4) return;
        const r = renderer.domElement.getBoundingClientRect();
        mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(mouse, cam);
        const hit = ray.intersectObjects([...overlay.children, ...base.children], false).find((h) => h.object.userData.pick);
        if (hit) { const s = hit.object.userData.pick(hit.faceIndex); if (s) st.current.pick(s.space, s.surface); }
      };
      renderer.domElement.addEventListener('pointerdown', onDown); renderer.domElement.addEventListener('pointerup', onUp);
      // one material per colour group, shared by every slice
      const mats = new Map();
      const mat = (key, make) => { let m = mats.get(key); if (!m) mats.set(key, (m = make())); return m; };
      const lambert = (color, o = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...o });
      const geo = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals(); return g; };
      st.current = { THREE, scene, cam, ctl, base, overlay, mats, mat, lambert, geo, fitted: false, pick: onPick, touch: () => { dirty = true; } };
      setReady(true);
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener(VIEWER_RESIZE, onResize); ctl.dispose(); for (const g of [base, overlay]) g.children.forEach((c) => c.geometry?.dispose()); mats.forEach((m) => m.dispose()); renderer.dispose(); el.removeChild(renderer.domElement); };
    })();
    return () => { dead = true; cleanup(); };
  }, []);

  const selFloor = project.building.spaces.find((x) => x.id === selSpace)?.floorId;
  const floorKey = onlyFloor || (floorOnly ? selFloor || '' : '');
  // the model: rebuilt only when the project or the floor filter changes, in slices drawn as they are ready
  useEffect(() => {
    const s = st.current; if (!ready || !s) return;
    const { THREE, base, mat, lambert, geo } = s;
    base.children.slice().forEach((c) => { base.remove(c); c.geometry?.dispose(); });
    const spaces = project.building.spaces.filter((sp) => !floorKey || sp.floorId === floorKey);
    const tri2 = (p) => THREE.ShapeUtils.triangulateShape(p.map(([x, y]) => new THREE.Vector2(x, y)), []);
    let cancelled = false, i = 0;
    // camera fitted once, on the whole model, before the first slice is drawn
    // (the camera the engineer left, for the same building, is kept: tab switches and the separate window keep the view)
    const bounds = () => { const b = new THREE.Box3();
      for (const sp of spaces) for (const x of sp.surfaces) for (const v of x.vertices) b.expandByPoint(new THREE.Vector3(v[0], v[1], v[2])); return b; };
    // distance factor along the viewing direction: fixed in V1; in V2 every corner of the building is inside the view, whatever its shape
    const back = (b, c, r) => { if (!v2) return r; const d = new THREE.Vector3(-0.6, -0.9, 0.7), L = d.length(); d.normalize();
      const right = new THREE.Vector3(0, 0, 1).cross(d).normalize(), up = d.clone().cross(right), tv = Math.tan((s.cam.fov * Math.PI) / 360), th = tv * s.cam.aspect; let m = 0;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const q = new THREE.Vector3(x, y, z).sub(c); m = Math.max(m, q.dot(d) + Math.max(Math.abs(q.dot(right)) / th, Math.abs(q.dot(up)) / tv)); }
      return (m * 1.12) / L; };
    s.frame = () => { if (!spaces.length) return; const b = bounds(), c = b.getCenter(new THREE.Vector3()), r = back(b, c, b.getSize(new THREE.Vector3()).length()); s.ctl.target.copy(c); s.cam.position.set(c.x - r * 0.6, c.y - r * 0.9, c.z + r * 0.7); s.ctl.update(); s.touch(); };
    if (!s.fitted && spaces.length) {
      const b = bounds();
      const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length();
      s.camKey = spaces.length + ':' + [...b.min.toArray(), ...b.max.toArray()].map((v) => v.toFixed(1)).join(',');
      s.cam.near = r / 1000; s.cam.far = r * 20;
      const kept = camera?.current?.key === s.camKey ? camera.current : null;
      if (kept) { s.ctl.target.fromArray(kept.target); s.cam.position.fromArray(kept.pos); }
      else { const k = back(b, c, r); s.ctl.target.copy(c); s.cam.position.set(c.x - k * 0.6, c.y - k * 0.9, c.z + k * 0.7); }
      s.cam.updateProjectionMatrix(); s.ctl.update(); s.fitted = true;
    }
    const step = () => {
      if (cancelled) return;
      const m = emptyMesh();
      addSpaces(m, project, spaces.slice(i, i + SLICE), tri2);
      for (const b of m.buckets.values()) {
        const mesh = new THREE.Mesh(geo(b.pos), mat('s:' + b.key, () => lambert(COL[b.boundary] ?? 0xcccccc, b.faint ? { transparent: true, opacity: 0.12, depthWrite: false } : {})));
        const surf = b.surf, list = m.surfaces;
        mesh.userData.pick = (f) => list[surf[f]];
        base.add(mesh);
      }
      if (m.lines.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(m.lines, 3)); base.add(new THREE.LineSegments(g, mat('lines', () => new THREE.LineBasicMaterial({ color: 0x51606f, transparent: true, opacity: 0.5 })))); }
      for (const [type, arr] of m.openings) base.add(new THREE.Mesh(geo(arr), mat('o:' + type, () => lambert(OPEN[type] ?? 0xadb5bd, { polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))));
      i += SLICE; s.touch();
      if (i < spaces.length) { setProgress([i, spaces.length]); setTimeout(step, 0); } else { setProgress(null); setBuilt((n) => n + 1); }
    };
    step();
    return () => { cancelled = true; };
  }, [ready, project, floorKey]);

  // selection: the selected room drawn fully (its partitions and slabs too) and the selected surface highlighted
  useEffect(() => {
    const s = st.current; if (!ready || !s) return;
    s.pick = onPick;
    const { THREE, overlay, lambert, geo } = s;
    overlay.children.slice().forEach((c) => { overlay.remove(c); c.geometry?.dispose(); c.material?.dispose(); });
    const sp = project.building.spaces.find((x) => x.id === selSpace);
    if (sp) {
      const tri2 = (p) => THREE.ShapeUtils.triangulateShape(p.map(([x, y]) => new THREE.Vector2(x, y)), []);
      for (const x of sp.surfaces) {
        const isSel = Array.isArray(selSurface) ? selSurface.includes(x.id) : x.id === selSurface;
        if (!isSel && !v2 && !isFaint(x)) continue;   // its envelope surfaces are already drawn opaque
        const pos = [];
        for (const t of triangulate3(x.vertices, tri2)) for (const k of t) pos.push(...x.vertices[k]);
        const mesh = new THREE.Mesh(geo(pos), lambert(isSel ? 0xd9480f : v2 ? 0xc43210 : COL[x.boundary] ?? 0xcccccc, v2 && !isSel ? { transparent: true, opacity: 0.5, polygonOffsetFactor: -1, polygonOffsetUnits: -1 } : isSel ? { polygonOffsetFactor: -1, polygonOffsetUnits: -1 } : { transparent: true, opacity: 0.85 }));
        mesh.userData.pick = () => ({ space: sp.id, surface: x.id });
        overlay.add(mesh);
        const e = []; for (let i = 0; i < x.vertices.length; i++) e.push(...x.vertices[i], ...x.vertices[(i + 1) % x.vertices.length]);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(e, 3));
        overlay.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: isSel ? 0xa33a0c : v2 ? 0xc43210 : 0x51606f })));
      }
    }
    s.touch();
  }, [ready, built, project, selSpace, String(selSurface)]);

  return <div className="bm-3d" ref={host}>
    {!ready && <p className="bm-note">Loading 3D view…</p>}
    {ready && progress && <p className="bm-note bm-3d-progress" role="status">Drawing the model: {progress[0].toLocaleString()} of {progress[1].toLocaleString()} rooms</p>}
    {v2 && ready && <ZoomBox onZoom={(f) => { const s = st.current; s.cam.position.sub(s.ctl.target).multiplyScalar(f).add(s.ctl.target); s.ctl.update(); s.touch(); }} onFit={() => st.current.frame?.()} />}
  </div>;
}
