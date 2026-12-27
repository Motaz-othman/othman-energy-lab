// 3D analytical model (three.js, loaded on demand): the same room-side surfaces that go to Excel and gbXML.
// Colour by thermal boundary; windows and doors drawn on their parent walls; click a surface to select it.
import { useEffect, useRef, useState } from 'react';
import { openingPolygon } from '../../lib/bm/gbxml';

const COL = { exterior: 0x8aa4bd, ground: 0x8d7b68, interior: 0xd9dee4, 'unconditioned-external': 0xc9b98f, adiabatic: 0xc5d7c7, unresolved: 0xe03131 };

export default function ModelView({ project, selSpace, selSurface, onPick, floorOnly }) {
  const host = useRef(null), st = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let dead = false, cleanup = () => {};
    (async () => {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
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
      const group = new THREE.Group(); scene.add(group);
      const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
      let raf = 0;
      const loop = () => { raf = requestAnimationFrame(loop); ctl.update(); renderer.render(scene, cam); };
      loop();
      const onResize = () => { const w = el.clientWidth, h = el.clientHeight || 400; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
      const ro = new ResizeObserver(onResize); ro.observe(el);
      let down = null;
      const onDown = (e) => { down = [e.clientX, e.clientY]; };
      const onUp = (e) => {
        if (!down || Math.abs(e.clientX - down[0]) + Math.abs(e.clientY - down[1]) > 4) return;
        const r = renderer.domElement.getBoundingClientRect();
        mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(mouse, cam);
        const hit = ray.intersectObjects(group.children, false).find((h) => h.object.userData.surface);
        if (hit) st.current.pick(hit.object.userData.space, hit.object.userData.surface);
      };
      renderer.domElement.addEventListener('pointerdown', onDown); renderer.domElement.addEventListener('pointerup', onUp);
      st.current = { THREE, scene, cam, ctl, group, fitted: false, pick: onPick };
      setReady(true);
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); renderer.dispose(); el.removeChild(renderer.domElement); };
    })();
    return () => { dead = true; cleanup(); };
  }, []);

  useEffect(() => {
    const s = st.current; if (!ready || !s) return;
    s.pick = onPick;
    const { THREE, group } = s;
    group.children.slice().forEach((c) => { group.remove(c); c.geometry?.dispose(); c.material?.dispose(); });
    const floors = project.building.floors;
    const selFloor = project.building.spaces.find((x) => x.id === selSpace)?.floorId;
    const box = new THREE.Box3();
    const tri = (verts) => {
      // planar polygon → triangles in its own plane
      const n = new THREE.Vector3(); for (let i = 0; i < verts.length; i++) { const a = verts[i], b = verts[(i + 1) % verts.length]; n.x += (a[1] - b[1]) * (a[2] + b[2]); n.y += (a[2] - b[2]) * (a[0] + b[0]); n.z += (a[0] - b[0]) * (a[1] + b[1]); }
      n.normalize();
      const ref = Math.abs(n.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const u = new THREE.Vector3().crossVectors(ref, n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
      const p2 = verts.map((p) => new THREE.Vector2(p[0] * u.x + p[1] * u.y + p[2] * u.z, p[0] * v.x + p[1] * v.y + p[2] * v.z));
      const f = THREE.ShapeUtils.triangulateShape(p2, []);
      const pos = new Float32Array(f.length * 9);
      f.forEach((t, i) => t.forEach((k, j) => { pos.set(verts[k], i * 9 + j * 3); }));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
    };
    for (const sp of project.building.spaces) {
      if (floorOnly && selFloor && sp.floorId !== selFloor) continue;
      const fl = floors.find((f) => f.id === sp.floorId);
      for (const x of sp.surfaces) {
        const isSel = x.id === selSurface, inSel = sp.id === selSpace;
        // interior partitions and slabs drawn faintly so the envelope reads; the selected room is drawn fully
        const faint = !inSel && (x.boundary === 'interior' || x.kind === 'floor' || x.kind === 'ceiling');
        const m = new THREE.Mesh(tri(x.vertices), new THREE.MeshLambertMaterial({ color: isSel ? 0xd9480f : COL[x.boundary], side: THREE.DoubleSide, transparent: faint || (inSel && !isSel), opacity: faint ? 0.12 : inSel && !isSel ? 0.85 : 1, depthWrite: !faint, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
        m.userData = { surface: x.id, space: sp.id };
        group.add(m);
        if (!faint) { const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x51606f, transparent: true, opacity: 0.5 })); group.add(e); }
        if (x.kind === 'wall' && x.edge) for (const o of x.openings) {
          const q = openingPolygon(x, o, fl.elevation);
          const om = new THREE.Mesh(tri(q), new THREE.MeshLambertMaterial({ color: o.type === 'window' ? 0x4dabf7 : o.type === 'door' ? 0x82c91e : 0xadb5bd, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
          group.add(om);
        }
        x.vertices.forEach((v) => box.expandByPoint(new THREE.Vector3(...v)));
      }
    }
    if (!s.fitted && !box.isEmpty()) {
      const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length();
      s.ctl.target.copy(c); s.cam.position.set(c.x - r * 0.6, c.y - r * 0.9, c.z + r * 0.7); s.cam.near = r / 1000; s.cam.far = r * 20; s.cam.updateProjectionMatrix(); s.fitted = true;
    }
  }, [ready, project, selSpace, selSurface, floorOnly]);

  return <div className="bm-3d" ref={host}>{!ready && <p className="bm-note">Loading 3D view…</p>}</div>;
}
