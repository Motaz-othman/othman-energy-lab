// Targeted browser test of the automatic AI workflow (Fix 01) on a local build made with a FAKE sign-in address.
// The AI endpoint and the sign-in service are intercepted: responses are test stand-ins, never a real AI or account.
// Every request the page sends is recorded (role, task, skill, image or not) as the request trace.
// usage: node wf-e2e.mjs <out dir> <scenario> <drawing> <shot.png>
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
const trace = []; let allowState = SC === 'low' ? 'low' : 'ok', verifierCalls = 0;
const allow = () => ({ enabled: true, tier: 'free', quick: { used: 2, limit: 100 }, advanced: { used: 0, limit: 20 }, month: { usedPct: allowState === 'exhausted' ? 100 : allowState === 'low' ? 85 : 10 }, paused: false, state: allowState, resets: { daily: '2027-01-02T00:00:00.000Z', monthly: '2027-02-01T00:00:00.000Z' } });
await pg.route('**/api/bm-v1/ai/', async (r) => {
  const q = r.request(); const json = (status, body, delay = 0) => setTimeout(() => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }), delay);
  if (q.method() === 'GET') return json(200, allow());
  const body = JSON.parse(q.postData() || '{}');
  trace.push({ role: body.role, task: body.task || body.kind, skill: body.skill, image: !!body.image || !!body.images?.length, items: body.items?.length, step: body.step });
  if (SC === 'down') return json(503, { error: 'AI is not enabled.' });
  if (body.role === 'interpreter') {
    if (body.task === 'conventions') return json(200, { ok: true, result: { layers: [], notes: 'test stand-in' }, usd: 0.0011, model: 'test' });
    if (body.task === 'visual') return json(200, { ok: true, result: { transform: body.payload.transform, rooms: [], walls: [], open: [], separate: [] }, usd: 0.0042, model: 'test' });
    return json(200, { ok: true, result: { rooms: [], openings: [], levels: [] }, usd: 0.001, model: 'test' });
  }
  if (body.role === 'verifier') {
    verifierCalls++;
    // credits run out in the middle of the run: the first verification batch is refused for the user's daily allowance
    if (SC === 'exhaust') { allowState = 'exhausted'; return json(429, { error: 'Daily AI allowance used up; it renews tomorrow.', code: 'daily-allowance' }); }
    return json(200, { ok: true, decisions: [], usd: 0.002, trace: {} }, SC === 'preserve' && body.skill !== 'geometry' ? 6000 : 0);
  }
  if (body.role === 'investigator') return json(200, { ok: true, content: [{ type: 'text', text: 'Test stand-in: no correction proposed.' }], stop: 'end_turn', usd: 0.003, model: 'test' });
  return json(200, { ok: true, reply: 'test', usd: 0 });
});
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
const out = { scenario: SC };
try {
  await pg.goto('http://localhost:4393/hvac/building-model/?engine=v2'); await pg.waitForLoadState('networkidle');
  await pg.waitForFunction(() => !!document.querySelector('[data-ai-state]'), null, { timeout: 20000 });
  await pg.waitForFunction(() => document.querySelector('[data-ai-state]')?.getAttribute('data-ai-state') !== 'checking', null, { timeout: 20000 }).catch(() => {});
  out.uploadIndicator = await pg.$eval('[data-ai-state]', (e) => [e.getAttribute('data-ai-state'), e.textContent.trim()]);
  out.checkboxes = await pg.$$eval('.bm-upload input[type=checkbox]', (l) => l.length);
  out.button = await pg.$eval('.bm-upload button[type=submit]', (e) => e.textContent.trim());
  await pg.screenshot({ path: SHOT.replace(/\.png$/, '-upload.png') });
  await pg.setInputFiles('.bm-upload input[type=file]', FILE);
  await pg.click('.bm-upload button[type=submit]');
  const dlg = await pg.waitForSelector('[role=dialog][aria-label="Use AI for this project?"]', { timeout: 5000 }).catch(() => null);
  out.consentAsked = !!dlg;
  if (dlg) await pg.click(SC === 'decline' ? 'text=Use standard modelling' : 'text=Allow AI for this project');
  await pg.waitForSelector('.bm-ws', { timeout: 90000 });
  if (SC === 'preserve') {
    // an engineer input while the AI is still checking: the floor height of the first floor
    const inp = await pg.waitForSelector('.bm-sched input', { timeout: 10000 });
    out.editedFrom = await inp.inputValue(); await inp.fill('4.2'); await inp.press('Enter'); await pg.waitForTimeout(800);
  }
  // wait until every stage is settled (or 120 s)
  await pg.waitForFunction(() => window.__bmWorkflow && window.__bmWorkflow.stages.every((s) => s.status !== 'pending'), null, { timeout: 120000 }).catch(() => {});
  await pg.waitForTimeout(1500);
  out.workflow = await pg.evaluate(() => window.__bmWorkflow);
  out.indicatorAfter = await pg.evaluate(() => { const e = document.querySelector('[data-ai-state]'); return e ? [e.getAttribute('data-ai-state'), e.textContent.trim()] : null; });
  out.messages = await pg.$$eval('.bm-msg', (l) => l.map((m) => m.textContent.trim().replace(/\s+/g, ' ').slice(0, 260)).filter((t) => /AI|credits|unavailable|changed|standard/i.test(t)));
  if (SC === 'preserve') out.editedNow = await pg.$eval('.bm-sched input', (e) => e.value).catch(() => null);
  out.requests = trace;
  await pg.click('.bm-fab').catch(() => {}); await pg.waitForTimeout(400);
  await pg.screenshot({ path: SHOT });
} catch (e) { out.error = String(e); await pg.screenshot({ path: SHOT }).catch(() => {}); }
finally { out.pageErrors = errs; console.log(JSON.stringify(out, null, 1)); await b.close(); srv.close(); }
