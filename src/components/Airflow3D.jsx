// 3D view of the data hall (three.js, MIT), loaded only when the 3D tab opens.
// Model frame used directly: x normal to the fan wall, y along it, z up.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { colour, sampleT } from '../lib/airflowsim/field';

const rgb = (c) => new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255);

/** Horizontal temperature slice at height z as a texture (or null before a run). */
function sliceTexture(model, rec, z) {
  if (!rec?.field) return null;
  const W = 320, H = Math.max(32, Math.round((W * model.Ly) / model.Lx));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const t = sampleT(rec.field, ((i + 0.5) / W) * model.Lx, (1 - (j + 0.5) / H) * model.Ly, z), q = (j * W + i) * 4;
    if (Number.isNaN(t)) { img.data[q + 3] = 0; continue; }
    const k = colour(t); img.data[q] = k[0]; img.data[q + 1] = k[1]; img.data[q + 2] = k[2]; img.data[q + 3] = 165;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildScene(model, rec, z) {
  const scene = new THREE.Scene();
  { const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g2 = c.getContext('2d'), gr = g2.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#c5cedb'); gr.addColorStop(1, '#f4f6f9'); g2.fillStyle = gr; g2.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t; }   // ParaView-style gradient
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(model.Lx * 0.3, -model.Ly, model.Lz * 6); scene.add(sun);
  const add = (geo, mat, x, y, zz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, zz); scene.add(m); return m; };
  const edges = (geo, color, x, y, zz, dashed) => {
    const mat = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.3, gapSize: 0.18 }) : new THREE.LineBasicMaterial({ color });
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo), mat); l.position.set(x, y, zz);
    if (dashed) l.computeLineDistances();
    scene.add(l);
  };
  const boxAt = (b, mat, minT = 0.04) => {
    const sx = Math.max(minT, b.x1 - b.x0), sy = Math.max(minT, b.y1 - b.y0), sz = Math.max(minT, b.z1 - b.z0);
    const g = new THREE.BoxGeometry(sx, sy, sz);
    add(g, mat, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    return g;
  };
  // floor and hall outline
  add(new THREE.PlaneGeometry(model.Lx, model.Ly), new THREE.MeshLambertMaterial({ color: '#dfe5ec' }), model.Lx / 2, model.Ly / 2, 0);
  edges(new THREE.BoxGeometry(model.Lx, model.Ly, model.Lz), '#0f1b2d', model.Lx / 2, model.Ly / 2, model.Lz / 2);
  // racks, coloured by inlet temperature after a run
  model.racks.forEach((r, n) => {
    const t = rec?.sum?.racks[n]?.tIn;
    const g = boxAt(r.box, new THREE.MeshLambertMaterial({ color: t != null ? rgb(colour(t)) : new THREE.Color('#3b4a5e') }));
    edges(g, '#0f1b2d', (r.box.x0 + r.box.x1) / 2, (r.box.y0 + r.box.y1) / 2, (r.box.z0 + r.box.z1) / 2);
  });
  // columns and cable trays
  for (const b of model.obstructions || []) boxAt(b, new THREE.MeshLambertMaterial({ color: '#8a97aa' }));
  // fan wall units
  for (const u of model.units) { const x = u.box.x0, d = u.side === 1 ? -0.08 : 0.08; boxAt({ ...u.box, x0: Math.min(x, x + d), x1: Math.max(x, x + d) }, new THREE.MeshLambertMaterial({ color: u.failed ? '#b42318' : u.running ? '#0b5cad' : '#b8c2cf' })); }
  // returns
  for (const p of model.ports) if (p.kind === 'return') {
    const b = p.box, g = new THREE.BoxGeometry(Math.max(0.04, b.x1 - b.x0), Math.max(0.04, b.y1 - b.y0), Math.max(0.04, b.z1 - b.z0));
    edges(g, '#687588', (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2, true);
  }
  // containment: translucent panels, dashed edges
  const cm = new THREE.MeshBasicMaterial({ color: '#0f1b2d', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  for (const b of model.containment) {
    const g = boxAt(b, cm);
    edges(g, '#0f1b2d', (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2, true);
  }
  // temperature slice
  const tex = sliceTexture(model, rec, z);
  const sm = tex ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false })
    : new THREE.MeshBasicMaterial({ color: '#0b5cad', transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
  add(new THREE.PlaneGeometry(model.Lx, model.Ly), sm, model.Lx / 2, model.Ly / 2, z);
  return scene;
}

function camera(model, aspect) {
  const cam = new THREE.PerspectiveCamera(40, aspect, 0.1, 500);
  cam.up.set(0, 0, 1);
  const d = Math.max(model.Lx, model.Ly);
  cam.position.set(model.Lx * 0.5 + d * 0.55, -d * 0.75, d * 0.75);
  cam.lookAt(model.Lx / 2, model.Ly / 2, 0);
  return cam;
}

function dispose(scene) {
  scene.traverse((o) => { o.geometry?.dispose(); const m = o.material; if (m) { m.map?.dispose(); m.dispose(); } });
}

/** One rendered frame as a PNG data URL (for the report). */
export function snapshot3D(model, rec, z, w = 900, h = 560) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(w, h, false);
  const scene = buildScene(model, rec, z), cam = camera(model, w / h);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  dispose(scene); renderer.dispose();
  return url;
}

export default function Hall3D({ model, rec, z }) {
  const box = useRef(null), cv = useRef(null), st = useRef(null);
  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({ canvas: cv.current, antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const cam = camera(model, 1.6);
    const ctl = new OrbitControls(cam, cv.current);
    ctl.target.set(model.Lx / 2, model.Ly / 2, 0); ctl.enableDamping = false; ctl.update();
    const s = { renderer, cam, ctl, scene: null };
    s.draw = () => { if (s.scene) renderer.render(s.scene, cam); };
    ctl.addEventListener('change', s.draw);
    const fit = () => {
      const w = box.current.clientWidth, h = Math.round(Math.min(560, Math.max(260, w * 0.6)));
      renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); s.draw();
    };
    const ro = new ResizeObserver(fit); ro.observe(box.current);
    st.current = s; fit();
    return () => { ro.disconnect(); ctl.dispose(); if (s.scene) dispose(s.scene); renderer.dispose(); st.current = null; };
  }, [model]);
  useEffect(() => {
    const s = st.current; if (!s) return;
    if (s.scene) dispose(s.scene);
    s.scene = buildScene(model, rec, z); s.draw();
  }, [model, rec, z]);
  return <div className="af-3d" ref={box}><canvas ref={cv} role="img" aria-label="3D view of the data hall: racks coloured by inlet temperature, a temperature slice and the containment" /></div>;
}
