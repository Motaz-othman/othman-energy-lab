// Print edition of the roadmap lessons: writes Step-N.pdf beside each lesson page that links to one.
// Usage: node tools/lesson-pdf.mjs [lesson-slug]      (Node 22+, or Node 20 with --experimental-websocket)
// Run after node tools/learn.js. Uses an installed Edge or Chrome (or the BROWSER env var) through the DevTools protocol.
// Every link in the PDF is written as its public https://www.oenergylab.com/ address, never the local preview server.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SITE = 'https://www.oenergylab.com/';
const LESSONS = path.join(ROOT, 'learn', 'data-center-cooling-roadmap');
if (typeof WebSocket === 'undefined') throw new Error('needs a global WebSocket: use Node 22+, or run with node --experimental-websocket');

const BROWSERS = [process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'].filter(Boolean);
const browser = BROWSERS.find(p => fs.existsSync(p));
if (!browser) throw new Error('no Edge or Chrome found: set BROWSER to its executable');

// lessons that offer a print edition: their page links to Step-N.pdf
const want = process.argv[2];
const jobs = fs.readdirSync(LESSONS).filter(d => (!want || d === want) && fs.existsSync(path.join(LESSONS, d, 'index.html')))
  .map(d => ({ slug: d, pdf: (fs.readFileSync(path.join(LESSONS, d, 'index.html'), 'utf8').match(/href="(Step-\d+\.pdf)"/) || [])[1] }))
  .filter(j => j.pdf);
if (!jobs.length) throw new Error(want ? `${want} has no print edition link` : 'no lesson links to a print edition');

// local static server for public/ (the page is printed exactly as it will be published)
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}/`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-pdf-'));
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(browser, ['--headless=new', '--host-resolver-rules=MAP *.googletagmanager.com 127.0.0.1, MAP *.google-analytics.com 127.0.0.1, MAP analytics.google.com 127.0.0.1, MAP *.doubleclick.net 127.0.0.1', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const log = (...a) => process.env.DEBUG && console.error('[pdf]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let target;
for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {} }
if (!target) throw new Error('browser did not start');
log('browser', target.webSocketDebuggerUrl);
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const pending = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending[id] = m => m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;

try {
  await send('Network.enable'); await send('Network.setBlockedURLs',{urls:['*googletagmanager.com*','*google-analytics.com*','*analytics.google.com*','*doubleclick.net*','*/_vercel/insights/*','*/_vercel/speed-insights/*']});
  await send('Page.enable');
  for (const { slug, pdf } of jobs) {
    const page = `learn/data-center-cooling-roadmap/${slug}/`;
    log('open', local + page);
    await send('Page.navigate', { url: local + page });
    for (let i = 0; i < 60 && await evaluate('document.readyState') !== 'complete'; i++) await sleep(250);
    log('loaded');
    // load every figure, then give each link its public address
    const links = await evaluate(`(async () => {
      document.querySelectorAll('img').forEach(i => i.loading = 'eager');
      await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
      await document.fonts.ready;
      const base = ${JSON.stringify(SITE + page)};
      for (const a of document.querySelectorAll('a[href]')) {
        const u = new URL(a.getAttribute('href'), base);
        if (u.origin === new URL(base).origin) u.pathname = u.pathname.replace(/\\/index\\.html$/, '/');
        a.href = u.href;
      }
      return [...document.querySelectorAll('a[href]')].map(a => a.href);
    })()`);
    log('links', links.length);
    const bad = links.filter(h => !/^(https:|mailto:)/.test(h));
    if (bad.length) throw new Error(`${slug}: links not public: ${bad.join(', ')}`);
    // streamed: one large base64 message can stall the socket
    const { stream } = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, transferMode: 'ReturnAsStream' });
    const parts = [];
    for (;;) { const c = await send('IO.read', { handle: stream, size: 262144 }); parts.push(Buffer.from(c.data, c.base64Encoded ? 'base64' : 'binary')); if (c.eof) break; }
    await send('IO.close', { handle: stream });
    const buf = Buffer.concat(parts);
    log('pdf', buf.length);
    const leak = ['localhost', '127.0.0.1', local].find(s => buf.includes(s));
    if (leak) throw new Error(`${slug}: the PDF still contains "${leak}"`);
    fs.writeFileSync(path.join(LESSONS, slug, pdf), buf);
    console.log(`${page}${pdf}  ${(buf.length / 1048576).toFixed(1)} MB, ${links.length} links, all public`);
  }
} finally {
  ws.close(); proc.kill(); server.close();
  await sleep(500); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
