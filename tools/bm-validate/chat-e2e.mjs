// Browser test of the chat before generation: send scans and replies (three headings), a plain message gets a reply only, values stated in the chat are used, Generate builds.
// Local build with a FAKE sign-in address; AI and sign-in intercepted, replies are fixed test stand-ins.
// usage: node chat-e2e.mjs <out dir> <adv|std> <drawing> <shot.png>
import { chromium } from 'playwright-core'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [OUT, SC, FILE, SHOT] = process.argv.slice(2);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.dxf': 'application/octet-stream' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(OUT, p);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(4393);
const root = path.join(process.env.LOCALAPPDATA, 'ms-playwright'); let exe = null;
for (const d of fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) { const e = path.join(root, d, 'chrome-win64/chrome.exe'); if (fs.existsSync(e)) { exe = e; break; } }
const b = await chromium.launch({ executablePath: exe }); const ctx = await b.newContext({ viewport: { width: 1500, height: 920 } }); const pg = await ctx.newPage();
const now = Math.floor(Date.now() / 1000);
await ctx.addInitScript((s) => { localStorage.setItem('sb-bmtest-auth-token', JSON.stringify(s)); }, { access_token: 'test-token', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'test-refresh', user: { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'tester@example.invalid', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
await pg.route(/google-analytics|googletagmanager|doubleclick|_vercel\/(insights|speed-insights)/, (r) => r.abort());
await pg.route(/bmtest\.supabase\.co/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
const trace = [];
await pg.route('**/api/bm-v1/ai/', (r) => { const q = r.request(); if (q.method() === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true, quick: { used: 2, limit: 100 }, advanced: { used: 0, limit: 20 }, month: { usedPct: 10 }, paused: false, state: 'ok', resets: { daily: '2027-01-02T00:00:00Z', monthly: '2027-02-01T00:00:00Z' } }) });
  const b = JSON.parse(q.postData() || '{}'); trace.push(b.role + '/' + (b.task || b.skill || '') + (b.message !== undefined ? ':msg=' + b.payload?.message : '') + (b.payload?.message !== undefined ? ':msg=' + b.payload.message : ''));
  if (b.task === 'inventory') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result: { reply: 'TEST STAND-IN reply: floor-to-floor 4 m will be used.', layout: [], sections: [], elevations: [] }, usd: 0.0004, model: 'test' }) });
  if (b.role === 'interpreter') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, result: b.task === 'visual' ? { transform: b.payload.transform, rooms: [], walls: [], open: [], separate: [] } : { layers: [] }, usd: 0.001 }) });
  if (b.role === 'investigator') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, content: [{ type: 'text', text: 'none' }], stop: 'end_turn', usd: 0.001 }) });
  return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reply: 'TEST STAND-IN assistant reply.', decisions: [], usd: 0.001, trace: {} }) }); });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
const S = SHOT.replace(/\.png$/, ''); const res = {}; const F2 = 'tests/bm/real/BFP-TP-03-gap.dxf';
const replies = () => pg.$$eval('.bm-msg:not(.user)', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').slice(0, 160)));
await pg.goto('http://localhost:4393/hvac/building-model/?engine=v2'); await pg.waitForLoadState('networkidle');
await pg.waitForFunction(() => !['checking', null].includes(document.querySelector('[data-ai-state]')?.getAttribute('data-ai-state')), null, { timeout: 20000 });
if (SC === 'std') { await pg.click('.bm-mode-btn'); await pg.click('.bm-mode-menu >> text=Standard model'); }
await pg.fill('.bm-upload textarea', 'Floor height 4 m');
await pg.setInputFiles('.bm-upload input[type=file]', FILE);
await pg.screenshot({ path: S + '-0.png', clip: { x: 300, y: 50, width: 900, height: 420 } }); await pg.click('.bm-send');
await pg.waitForSelector('.bm-convo .bm-inv', { timeout: 60000 }); await pg.waitForFunction(() => !document.querySelector('.bm-pending'), null, { timeout: 30000 });
res.reply1 = await replies(); res.dialogs = await pg.$$eval('.bm-consent-q', (l) => l.length);
await pg.screenshot({ path: S + '-1.png' });
await pg.setInputFiles('.bm-convo input[type=file]', F2); await pg.screenshot({ path: S + '-0.png', clip: { x: 300, y: 50, width: 900, height: 420 } }); await pg.click('.bm-send');
await pg.waitForFunction(() => document.querySelectorAll('.bm-convo .bm-inv').length === 2 && !document.querySelector('.bm-pending'), null, { timeout: 60000 });
res.reply2 = (await replies()).at(-1);
await pg.screenshot({ path: S + '-2.png' });
await pg.fill('.bm-convo textarea', 'i need to upload more drawings'); await pg.click('.bm-send');
await pg.waitForFunction(() => document.querySelectorAll('.bm-msg:not(.user)').length === 3 && !document.querySelector('.bm-pending'), null, { timeout: 60000 });
res.reply3 = await pg.$$eval('.bm-msg:not(.user)', (l) => { const x = l[l.length - 1]; return ({ text: x.textContent.replace(/\s+/g, ' ').slice(0, 200), card: !!x.querySelector('.bm-inv'), cta: !!x.querySelector('.bm-cta') }); });
await pg.screenshot({ path: S + '-2b.png' });
await pg.click('.bm-convo button:has-text("Generate model")');
await pg.waitForTimeout(700); res.duringGen = await pg.evaluate(() => ({ pause: /Pause after drawing/.test(document.body.textContent), busy: document.querySelector('.bm-busy')?.textContent }));
await pg.waitForSelector('.bm-top', { timeout: 90000 }); await pg.waitForTimeout(3000);
res.heights = await pg.$$eval('table tbody tr', (l) => l.slice(0, 2).map((r) => r.textContent.replace(/\s+/g, ' ').slice(0, 60)));
await pg.click('button:has-text("Assistant")').catch(() => {}); await pg.waitForTimeout(500);
res.chat = await pg.$$eval('.bm-msg', (l) => l.map((x) => x.className.replace('bm-msg ', '') + ': ' + x.textContent.replace(/\s+/g, ' ').slice(0, 90)));
await pg.screenshot({ path: S + '-3.png' });
console.log(JSON.stringify({ ...res, trace, errs }, null, 1)); await b.close(); srv.close();
