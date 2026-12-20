// Crop the viewBox of lesson SVGs to their drawn content plus a margin (removes leftover whitespace).
// Usage: node --experimental-websocket tools/figures/fit-viewbox.mjs [pad] file.svg ...
// Measures every visible element in headless Edge or Chrome; the full-size background rect is resized to the new viewBox.
// Run after node tools/figures/step-3.mjs, which writes uncropped drawings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

let args = process.argv.slice(2), pad = 14;
if (args.length && /^\d+$/.test(args[0])) pad = +args.shift();
if (!args.length) throw new Error('give one or more SVG files');
const browser = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(p => fs.existsSync(p));
if (!browser) throw new Error('no Edge or Chrome found: set BROWSER');
const port = 9300 + Math.floor(Math.random() * 500), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fitvb-'));
const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let t; for (let i = 0; i < 60 && !t; i++) { await sleep(250); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch {} }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const P = {}; ws.onmessage = e => { const m = JSON.parse(e.data); if (P[m.id]) { P[m.id](m); delete P[m.id]; } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; P[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });

const measure = svgText => `(()=>{document.body.style.margin=0;document.body.innerHTML=${JSON.stringify(svgText)};
const svg=document.querySelector('svg'),vb=svg.viewBox.baseVal;svg.setAttribute('width',vb.width);svg.setAttribute('height',vb.height);svg.style.display='block';
const o=svg.getBoundingClientRect();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
for(const e of svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,text,image,use')){
 if(e.closest('defs,marker,pattern,clipPath,mask,symbol,title,desc'))continue;
 if(e.tagName==='rect'){const w=e.getAttribute('width'),h=e.getAttribute('height');if(w==='100%'||(+w>=vb.width-1&&+h>=vb.height-1))continue;}
 const cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden')continue;
 const r=e.getBoundingClientRect();if(!r.width&&!r.height)continue;
 x0=Math.min(x0,r.left);y0=Math.min(y0,r.top);x1=Math.max(x1,r.right);y1=Math.max(y1,r.bottom);}
return JSON.stringify({vb:[vb.x,vb.y,vb.width,vb.height],bb:[x0-o.left+vb.x,y0-o.top+vb.y,x1-o.left+vb.x,y1-o.top+vb.y]});})()`;

for (const file of args) {
  let s = fs.readFileSync(file, 'utf8');
  const r = await send('Runtime.evaluate', { expression: measure(s), returnByValue: true });
  const { vb, bb } = JSON.parse(r.result.result.value);
  const nx = Math.max(vb[0], Math.floor(bb[0] - pad)), ny = Math.max(vb[1], Math.floor(bb[1] - pad));
  const nw = Math.min(vb[0] + vb[2], Math.ceil(bb[2] + pad)) - nx, nh = Math.min(vb[1] + vb[3], Math.ceil(bb[3] + pad)) - ny;
  const nv = `${nx} ${ny} ${nw} ${nh}`;
  s = s.replace(/(<svg\b[^>]*?)viewBox="[^"]*"/, `$1viewBox="${nv}"`)
       .replace(/(<svg\b[^>]*?)\swidth="[\d.]+"/, `$1 width="${nw}"`).replace(/(<svg\b[^>]*?)\sheight="[\d.]+"/, `$1 height="${nh}"`);
  // background: the first rect that covered the old canvas now covers the new viewBox
  const bgRe = new RegExp(`<rect (?:x="[^"]*" y="[^"]*" )?width="(?:100%|${vb[2]})" height="(?:100%|${vb[3]})"`);
  s = s.replace(bgRe, `<rect x="${nx}" y="${ny}" width="${nw}" height="${nh}"`);
  fs.writeFileSync(file, s);
  console.log(`${path.basename(path.dirname(file))}/${path.basename(file)}  ${vb.join(' ')}  ->  ${nv}`);
}
ws.close(); proc.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
