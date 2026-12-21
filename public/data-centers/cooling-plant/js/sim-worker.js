// ---------- Cooling Plant Selector: the startup simulation in a Web Worker ----------
// Loads the same model files as the page and runs the same simulate(WX, P, DES), so the results are identical; the page
// stays responsive while the 8,760-hour simulation runs. Each result's option object (r.o) is sent back as its id and
// relinked to OPTIONS on the page, which keeps object identity and key order.
const SRC = ['../../../shared/js/cities.js', '../../../shared/js/psychro.js', '../../../shared/js/weather.js', '../../../shared/js/cooling-model.js', 'systems.js'];
// the model files are requested together (one round trip instead of one after another), then each runs as its own script in
// the same order, as importScripts(...SRC) would run them; if that fails, importScripts(...SRC) loads them as before
const LOAD = Promise.all(SRC.map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.text(); })))
  .then((t) => { importScripts(...t.map((x) => URL.createObjectURL(new Blob([x], { type: 'text/javascript' })))); })
  .catch(() => { importScripts(...SRC); });
onmessage = e => LOAD.then(() => {
  const { seq, wx, p, des } = e.data;
  try {
    const r = simulate(wx, p, des);
    for (const k in r) if (r[k] && r[k].o) r[k].o = r[k].o.id;
    postMessage({ seq, r });
  } catch (err) { postMessage({ seq, err: String(err && err.message || err) }); }
}, (err) => postMessage({ seq: e.data.seq, err: String(err && err.message || err) }));
