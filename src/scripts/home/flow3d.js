// Home page hero: 3D preview of a precomputed 400 kW data hall airflow example (public/shared/data/home-flow.json,
// written by tools/home-flow.js). It draws the result; it does not solve anything. Loaded on demand (see home.js).
import {
  Scene, OrthographicCamera, WebGLRenderer, BoxGeometry, Mesh, MeshStandardMaterial, MeshBasicMaterial,
  LineSegments, EdgesGeometry, LineBasicMaterial, AmbientLight, DirectionalLight, Color, DataTexture,
  SRGBColorSpace, PlaneGeometry, DoubleSide, Group, TubeGeometry, CatmullRomCurve3, Vector3, Float32BufferAttribute,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const RAMP = ['1249db', '00bafa', '1ce7af', 'c9ed44', 'ffb51b', 'ff4c19', 'c81c38'].map(h => new Color('#' + h));
// 20 °C to 38 °C in six 3 K bands, as the legend
const colorAt = t => { const s = Math.max(0, Math.min(5.999, (t - 20) / 3)), i = Math.floor(s); return RAMP[i].clone().lerp(RAMP[i + 1], s - i); };

function decode(d) {
  const bin = atob(d.heat), heat = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) heat[i] = bin.charCodeAt(i);
  const lines = d.lines.map(f => { const p = []; for (let i = 0; i < f.length; i += 4) p.push([f[i] / 100, f[i + 1] / 100, f[i + 2] / 100, f[i + 3] / 10]); return p; });
  return { ...d, heat, lines };
}

export function mountFlow(el, raw) {
  const { X, Y, heat, lines, racks, units } = decode(raw);
  const scene = new Scene(), camera = new OrthographicCamera(-9, 9, 7, -7, 0.1, 150);
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.setAttribute('aria-hidden', 'true');
  el.append(renderer.domElement);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { minPolarAngle: 0.18, maxPolarAngle: 1.45, enablePan: false, enableZoom: false });
  controls.target.set(X / 2, Y / 2, 1.65);
  camera.position.set(-9, -22, 17);
  controls.update();
  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h);
    camera.zoom = Math.min(0.99, 1.53 * h / w); camera.top = 9 * h / w; camera.bottom = -camera.top;
    camera.updateProjectionMatrix(); render();
  };
  controls.addEventListener('change', render);
  const ro = new ResizeObserver(resize); ro.observe(el);

  // boxes are batched by colour and merged into one mesh (and one outline) per colour: a few draw calls, not ~600
  const solids = new Map(), outlines = new Map(), push = (m, k, g) => { if (!m.has(k)) m.set(k, []); m.get(k).push(g); };
  const box = (x, y, z, w, d, h, color, edge) => {
    const g = new BoxGeometry(w, d, h).translate(x, y, z);
    push(solids, color, g);
    if (edge) push(outlines, edge, new EdgesGeometry(g));
  };
  scene.add(new AmbientLight(0xffffff, 1.3));
  const sun = new DirectionalLight(0xddeeff, 2.6); sun.position.set(5, -8, 20); scene.add(sun);
  box(X / 2, Y / 2, -0.12, X, Y, 0.24, 0x28405a, 0x7596b8);                        // floor
  for (const r of racks) {                                                          // racks, top and server faces
    const x = (r.x0 + r.x1) / 2, y = (r.y0 + r.y1) / 2;
    box(x, y, 1.1, 0.57, 1.17, 2.2, 0x21324a, 0x8aa6bf);
    box(x, y, 2.215, 0.41, 0.9, 0.03, 0x101c2c);
    for (let n = 0; n < 11; n++) box(x, y, 0.1 + n * 0.19, 0.43, 1.181, 0.045, 0x0b1421);
  }
  for (const u of units) box(-0.23, (u.y0 + u.y1) / 2, 1.8, 0.46, u.y1 - u.y0, 3.6, 0x355275, 0x9ab6c9);   // fan wall units
  for (const [color, gs] of solids) scene.add(new Mesh(mergeGeometries(gs), new MeshStandardMaterial({ color })));
  for (const [color, gs] of outlines) scene.add(new LineSegments(mergeGeometries(gs), new LineBasicMaterial({ color })));
  [...solids.values(), ...outlines.values()].flat().forEach(g => g.dispose());

  // temperature slice at 1.2 m (0.5 K steps)
  const px = new Uint8Array(256 * 256 * 4);
  heat.forEach((v, i) => { if (!v) return; const c = colorAt(20 + (v - 1) / 2).convertLinearToSRGB(); px.set([255 * c.r, 255 * c.g, 255 * c.b, 255], 4 * i); });
  const tex = new DataTexture(px, 256, 256); tex.colorSpace = SRGBColorSpace; tex.needsUpdate = true;
  const slice = new Mesh(new PlaneGeometry(X, Y), new MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9, side: DoubleSide, alphaTest: 0.1 }));
  slice.position.set(X / 2, Y / 2, 1.2); scene.add(slice);

  // streamlines coloured by air temperature
  const flow = new Group(); scene.add(flow);
  const white = new Color(0xffffff), tubes = [];
  for (const line of lines) {
    const geo = new TubeGeometry(new CatmullRomCurve3(line.map(p => new Vector3(p[0], p[1], p[2]))), line.length, 0.018, 5, false), col = [];
    for (let s = 0; s <= line.length; s++) { const c = colorAt(line[Math.min(s, line.length - 1)][3]).lerp(white, 0.065); for (let a = 0; a < 6; a++) col.push(c.r, c.g, c.b); }
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    tubes.push(geo);
  }
  flow.add(new Mesh(mergeGeometries(tubes), new MeshBasicMaterial({ vertexColors: true })));   // one draw call
  tubes.forEach(g => g.dispose());

  // direction dots: show where the air goes, not its speed
  const dots = new Group(); dots.visible = false; flow.add(dots);
  const dotGeo = new BoxGeometry(0.063, 0.063, 0.063), dotMat = new MeshBasicMaterial({ color: 0xffffff });
  const seeds = lines.filter((l, i) => l.length > 16 && i % 2 === 0).map(l => { const d = new Mesh(dotGeo, dotMat); dots.add(d); return [l, d]; });
  // The scene is drawn only on demand (drag, reset, contours). While "Play flow" runs, the frame loop stops
  // completely when the hero is off screen, hidden (cooling plant view) or the tab is in the background.
  let playing = false, onScreen = true, frame = 0;
  const active = () => playing && onScreen && !document.hidden && el.clientWidth > 0;
  const step = t => {
    frame = 0;
    if (!active()) return;
    seeds.forEach(([l, d], k) => { const p = (t * 0.012 + k * 7) % (l.length - 1), a = l[Math.floor(p)], b = l[Math.floor(p) + 1], f = p % 1; d.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f); });
    render();
    frame = requestAnimationFrame(step);
  };
  const wake = () => { if (active() && !frame) frame = requestAnimationFrame(step); };
  new IntersectionObserver(es => { onScreen = es[es.length - 1].isIntersecting; wake(); }).observe(el);
  document.addEventListener('visibilitychange', wake);

  // as in the approved design: contours add the slice under the streamlines
  const setContours = on => { slice.visible = on; render(); };
  setContours(false);
  resize();
  controls.saveState();
  return {
    setContours,
    setPlaying(on) { playing = on; dots.visible = on; if (on) wake(); else { cancelAnimationFrame(frame); frame = 0; render(); } },
    reset() { controls.reset(); },
  };
}
