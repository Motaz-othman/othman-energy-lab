// Browser memory of the drawing reader and topology solver: each case in a fresh headless-Chromium page, all requests
// answered locally (no network, no analytics). Build: npx esbuild tools/bm-validate/browser-mem/entry.ts --bundle
// --format=iife --platform=browser --outfile=tools/bm-validate/browser-mem/bundle.js ; run: node run.mjs '[{"label":"10k","n":100},
// {"label":"plan","file":"plan.dxf","engine":"v2"}]' (Chromium from the local Playwright install; bundle.js is not committed)
import fs from 'node:fs'; import { chromium } from 'playwright-core';
const exe = process.env.HOME + '/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe';
const bundle = fs.readFileSync(new URL('./bundle.js', import.meta.url), 'utf8');
const cases = JSON.parse(process.argv[2]);
const b = await chromium.launch({ executablePath: exe, args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
for (const c of cases) {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.route('**/*', (r) => { const u = r.request().url();
    if (u.endsWith('/file.dxf')) return r.fulfill({ body: fs.readFileSync(c.file) });
    if (u === 'http://local/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><script>' + bundle.replace(/<\/script/g, '<\\/script') + '</script>' });
    return r.abort(); });
  p.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  await p.goto('http://local/');
  const cdp = await ctx.newCDPSession(p); await cdp.send('HeapProfiler.enable');
  let peak = 0; const poll = setInterval(async () => { try { const h = await cdp.send('Runtime.getHeapUsage'); peak = Math.max(peak, h.usedSize); } catch {} }, 50);
  const base = await cdp.send('Runtime.getHeapUsage');
  const res = c.n ? await p.evaluate((n) => globalThis.synth(n), c.n)
    : await p.evaluate(async (e) => { const buf = new Uint8Array(await (await fetch('/file.dxf')).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return globalThis.dxf(btoa(s), e); }, c.engine);
  clearInterval(poll);
  const after = await cdp.send('Runtime.getHeapUsage');
  await p.evaluate(() => { globalThis.gc?.(); }); const gc = await cdp.send('Runtime.getHeapUsage');
  const pm = await p.evaluate(() => performance.memory ? { total: performance.memory.totalJSHeapSize } : {});
  const MB = (x) => (x / 2 ** 20).toFixed(0);
  console.log(`${c.label}: ${JSON.stringify(res)} | JS heap used after ${MB(after.usedSize)} MB (retained after GC ${MB(gc.usedSize)} MB), heap allocated ${MB(pm.total || after.totalSize)} MB, base ${MB(base.usedSize)} MB`);
  await ctx.close();
}
await b.close();
