// Parse in the existing import worker. PDF instructions are data only. No embedded
// scripts, remote resources, attachments, image tracing or guessed scale.
import { detectRooms, parseLength, type Prims } from './arch/detect';
import { DEFAULT_SETTINGS, type P2, type RawImport, type RawRoom } from './types';
import { classifySpace } from './classify';

export function sheetScale(labels:string[], userUnit:number) {
  const ratios = new Set(Array.from(labels.join(' ').matchAll(/\b1\s*:\s*(\d+(?:\.\d+)?)\b/g),m=>Number(m[1])));
  const n = [...ratios][0];
  return ratios.size === 1 && n >= 1 && n <= 5000 ? n * userUnit * .0254 / 72 : null;
}

// Scale from the drawing's own dimension strings: a horizontal or vertical dimension text next to a dimension line
// (collinear pieces joined across the text gap; the nearest such line within 3.5 text heights) gives metres per PDF unit.
// Only explicit feet-inch values or plain millimetre integers (300-100000) count. At least two dimensions, and at least
// half of all candidates, must agree within 1.5 %; the engineer still confirms the scale.
export function dimensionScale(lines: [P2, P2][], labels: { str: string; transform: number[]; width: number; height: number }[]): { scale: number; n: number } | null {
  const ks: number[] = [];
  const value = (t: string) => { const x = t.trim(); if (/^\d+(?:\.\d+)?\s*'/.test(x)) return parseLength(x); const mm = x.match(/^(\d{3,6})$/); if (mm) { const v = +mm[1]; return v >= 300 && v <= 100000 ? v / 1000 : null; } return null; };
  const hor = lines.filter(([a, b]) => Math.abs(a[1] - b[1]) < 0.3), ver = lines.filter(([a, b]) => Math.abs(a[0] - b[0]) < 0.3);
  for (const l of labels) {
    const v = value(l.str); if (!v || v < 0.3) continue;
    const [a, b, , , x, y] = l.transform, h = Math.max(1, l.height || Math.hypot(a, b)), w = Math.max(l.width || 0, h);
    const vertical = Math.abs(a) < 1e-6 && Math.abs(b) > 0;
    if (!vertical && Math.abs(b) > 1e-6) continue;
    // in the text's own frame: u along the text, n across it
    const U = (q: P2) => (vertical ? q[1] : q[0]), N = (q: P2) => (vertical ? -q[0] : q[1]);
    const u0 = vertical ? y : x, u1 = u0 + w * (vertical ? Math.sign(b) : 1), uc = (u0 + u1) / 2, nc = vertical ? -x - h / 2 : y + h / 2;
    const cand = (vertical ? ver : hor).filter(([p, q]) => Math.abs(N(p) - nc) <= 3.5 * h);
    const rows = new Map<number, [number, number][]>();
    for (const [p, q] of cand) { const k = Math.round(N(p) * 2); const lo = Math.min(U(p), U(q)), hi = Math.max(U(p), U(q)); rows.set(k, [...(rows.get(k) || []), [lo, hi]]); }
    let best = 0, bestD = Infinity;
    for (const [row, pieces] of rows) {
      const d = Math.abs(row / 2 - nc);
      pieces.sort((p, q) => p[0] - q[0]);
      let s0 = pieces[0][0], s1 = pieces[0][1];
      const chains: [number, number][] = [];
      for (const [lo, hi] of pieces.slice(1)) { if (lo - s1 <= Math.max(1.5 * w, 2 * h)) s1 = Math.max(s1, hi); else { chains.push([s0, s1]); s0 = lo; s1 = hi; } }
      chains.push([s0, s1]);
      for (const [c0, c1] of chains) if (c0 <= uc && c1 >= uc && c1 - c0 > w && d < bestD) { best = c1 - c0; bestD = d; }
    }
    if (best > 0) ks.push(v / best);
  }
  if (ks.length < 2) return null;
  ks.sort((p, q) => p - q);
  let top: number[] = [];
  for (let i = 0; i < ks.length; i++) { const g = ks.filter((k) => Math.abs(k / ks[i] - 1) <= 0.015); if (g.length > top.length) top = g; }
  if (top.length < 2 || top.length < 0.5 * ks.length) return null;
  return { scale: top[Math.floor(top.length / 2)], n: top.length };
}

export function extractLines(ops:any, O:any, bounds:number[]) {
  let m = new DOMMatrix(), lw = 1;
  const stack:DOMMatrix[] = [], widths:number[] = [], segments: [P2,P2][] = [];
  // paint style per segment: -1 = edge of a filled area (wall poché, solid symbol), otherwise the stroke width in sheet units
  const style:number[] = [];
  let paint = 0;
  const map = (x:number,y:number):P2 => [m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
  for(let i=0;i<ops.fnArray.length;i++){
    const fn=ops.fnArray[i], a=ops.argsArray[i];
    if(fn===O.save || fn===O.paintFormXObjectBegin) {
      stack.push(m); widths.push(lw);
      if(fn===O.paintFormXObjectBegin && a[0]) m=m.multiply(new DOMMatrix(a[0]));
    } else if(fn===O.restore || fn===O.paintFormXObjectEnd) { m=stack.pop() || new DOMMatrix(); lw=widths.pop() ?? 1; }
    else if(fn===O.setLineWidth) lw=a[0];
    else if(fn===O.transform) m=m.multiply(new DOMMatrix(a));
    else if(fn===O.constructPath && a[0]!==O.endPath){
      const data=a[1]?.[0]; if(!data) continue;
      const stroked=a[0]===O.stroke||a[0]===O.closeStroke;
      paint=stroked?(lw||1)*Math.sqrt(Math.abs(m.a*m.d-m.b*m.c)):-1;
      let p:P2|undefined, first:P2|undefined, j=0;
      const point=()=>map(data[j++],data[j++]);
      const line=(b:P2)=>{
        if(!b.every(Number.isFinite)) throw Error('Invalid vector coordinate');
        if(p && Math.hypot(b[0]-p[0],b[1]-p[1])>1e-5 &&
          [p,b].every(([x,y])=>x>=bounds[0] && x<=bounds[2] && y>=bounds[1] && y<=bounds[3])) { segments.push([p,b]); style.push(paint); }
        if(segments.length>150000) throw Error('Too many vectors. Crop to one floor and retry.');
        p=b;
      };
      while(j<data.length){
        const op=data[j++];
        if(op===0) first=p=point();
        else if(op===1) line(point());
        else if(op===4 && first) line(first);
        else if((op===2 || op===3) && p){
          const start=p, c=point(), d=op===2?point():null, end=point();
          for(let step=1;step<=24;step++){
            const t=step/24,u=1-t;
            line([0,1].map(k=>d?u**3*start[k]+3*u*u*t*c[k]+3*u*t*t*d[k]+t**3*end[k]:u*u*start[k]+2*u*t*c[k]+t*t*end[k]) as P2);
          }
        } else throw Error('Unsupported vector path');
      }
    }
  }
  (segments as any).style = style;
  return segments;
}

// ---------- sheets with several views ----------
// A sheet usually carries a border and title block and several views (plans, elevations, sections, details, schedules).
// The frame is removed, the linework is split into views at the whitespace between them, and each view is judged on
// its own: only views whose detected rooms carry recognisable room names are read as floor plans. Every skipped page
// and view is reported.
type Seg = [P2, P2];
export interface SheetView { segs: number[]; texts: number[]; box: [number, number, number, number] }
export function splitViews(lines: Seg[], textAt: P2[], bounds: number[]): SheetView[] {
  const W = bounds[2] - bounds[0], H = bounds[3] - bounds[1], diag = Math.hypot(W, H);
  const edge = 0.06, gap = 0.012 * diag;
  // the sheet frame: long straight lines in the outer band of the sheet
  const frame = (l: Seg) => {
    const [a, b] = l, dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
    const nearX = (x: number) => x - bounds[0] < edge * W || bounds[2] - x < edge * W, nearY = (y: number) => y - bounds[1] < edge * H || bounds[3] - y < edge * H;
    return (dy < 0.5 && dx > 0.4 * W && nearY(a[1])) || (dx < 0.5 && dy > 0.4 * H && nearX(a[0]));
  };
  const keep = lines.map((l, i) => (frame(l) ? -1 : i)).filter((i) => i >= 0);
  const parent = new Int32Array(lines.length).map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const cell = gap * 4, grid = new Map<string, number[]>();
  const box = (i: number) => { const [a, b] = lines[i]; return [Math.min(a[0], b[0]) - gap, Math.min(a[1], b[1]) - gap, Math.max(a[0], b[0]) + gap, Math.max(a[1], b[1]) + gap]; };
  for (const i of keep) {
    const [x0, y0, x1, y1] = box(i);
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
      const k = gx + ',' + gy, l = grid.get(k);
      if (l) { for (const j of l) { const b = box(j); if (b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0) { const ri = find(i), rj = find(j); if (ri !== rj) parent[ri] = rj; } } l.push(i); }
      else grid.set(k, [i]);
    }
  }
  const groups = new Map<number, number[]>();
  for (const i of keep) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(i); }
  // views of 30 segments or more; a small sheet with one simple plan keeps its largest group (12 segments or more)
  let chosen = [...groups.values()].filter((g) => g.length >= 30);
  if (!chosen.length) { const big = [...groups.values()].sort((a, b) => b.length - a.length)[0]; if (big && big.length >= 12) chosen = [big]; }
  const views: SheetView[] = chosen.map((g) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of g) for (const q of lines[i]) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    return { segs: g, texts: [], box: [x0, y0, x1, y1] as [number, number, number, number] };
  });
  // texts belong to the view whose (slightly enlarged) extent holds them; the nearest view otherwise within 3 gaps
  textAt.forEach((t, k) => {
    let best: SheetView | null = null, bd = Infinity;
    for (const v of views) { const dx = Math.max(v.box[0] - t[0], 0, t[0] - v.box[2]), dy = Math.max(v.box[1] - t[1], 0, t[1] - v.box[3]); const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = v; } }
    if (best && bd <= 3 * gap) best.texts.push(k);
  });
  return views;
}
const isRoomName = (name?: string) => !!name && classifySpace(name).cat.id !== 'other';
// linework readings of one view: as drawn; without the lightest stroke class; filled wall outlines (poché) only
export interface LineworkSet { ids: number[]; basis: string }
export function lineworkSets(ids: number[], style?: number[]): LineworkSet[] {
  const out: LineworkSet[] = [{ ids, basis: '' }];
  if (!style) return out;
  const strokes = ids.filter((i) => style[i] > 0), fills = ids.filter((i) => style[i] < 0);
  if (strokes.length) {
    // the thinnest stroke weight carrying at least 15 % of the stroked linework
    const count = new Map<number, number>(); for (const i of strokes) { const w = Math.round(style[i] * 100) / 100; count.set(w, (count.get(w) || 0) + 1); }
    const thin = [...count].sort((a, b) => a[0] - b[0]).find(([, n]) => n >= 0.15 * strokes.length)?.[0];
    const heavy = thin ? ids.filter((i) => style[i] < 0 || style[i] > thin * 1.25) : [];
    if (thin && heavy.length >= 40 && heavy.length < ids.length) out.push({ ids: heavy, basis: `walls read from the heavier linework; light strokes (${thin.toFixed(2)} pt: furniture, dimensions, notes) ignored for room boundaries` });
  }
  if (fills.length >= 40 && fills.length < ids.length) out.push({ ids: fills, basis: 'walls read from the filled wall outlines (poché); stroked linework (furniture, dimensions, notes, door swings) ignored for room boundaries' });
  return out;
}
// agreement between detected rooms and the drawing's own labels: named rooms count, merged names and unnamed areas cost,
// and stated size tags confirm or contradict the boundary
export function nameFit(rooms: RawRoom[]) {
  let fit = 0;
  for (const r of rooms) { const k = (r.labels || []).filter((l) => l.kind === 'name' && isRoomName(l.text)).length; fit += k === 0 ? (r.name ? 0 : -0.25) : k === 1 ? 1 : 1 - 1.5 * (k - 1);
    // a stated size tag in the room (12'-0" x 10'-0", 9.5 m2): agreement within 5 % confirms the boundary
    if (r.nominal?.area) fit += Math.abs(Math.abs(ringArea(r.ring)) / r.nominal.area - 1) <= 0.05 ? 0.5 : -0.5; }
  return fit;
}
export function planViewScore(rooms: RawRoom[]) { const named = rooms.filter((r) => isRoomName(r.name)).length; return { rooms: rooms.length, named, plan: rooms.length >= 2 && (named >= 3 || named / rooms.length >= 0.4) }; }

export async function readPdf(buf:ArrayBuffer, filename:string, calibrate:(x:any)=>Promise<number|null>, cancelled:()=>boolean,pref=DEFAULT_SETTINGS.wallPref){
  // legacy build: includes the compatibility code, so older Safari/Chrome (no Uint8Array.toHex, Promise.try) can read PDFs
  const pdf:any=await import('pdfjs-dist/legacy/build/pdf.mjs');
  // PDF.js uses an in-process port when hosted inside our dedicated worker.
  (globalThis as any).pdfjsWorker=await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const bytes=buf.byteLength;
  const task=pdf.getDocument({data:new Uint8Array(buf),isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,useSystemFonts:false, useWasm:false});
  const parts:RawImport[]=[],errors:string[]=[],notes:string[]=[];
  const seen:{names:string[];level:string;key:string;fit:number;at:number;copies:string[]}[]=[];
  // fallback when no view in the whole file carries room names: the view with most rooms per page, flagged
  const fallback:{part:RawImport;rooms:number;key:string}[]=[];
  try{
    const doc=await task.promise;
    const textOnly:number[]=[];
    for(let n=1;n<=doc.numPages;n++){
      if(cancelled()){errors.push(filename+' stopped at page '+n);break;}
      const pageKey=filename+' · page '+n;
      let page;
      try{
        page=await doc.getPage(n);
        const lines=extractLines(await page.getOperatorList(),pdf.OPS,page.view) as Seg[];
        if(lines.length<12){ if(lines.length===0 && !(await page.getTextContent()).items.length) errors.push(pageKey+' — No vector paths. Scans require tracing.'); else textOnly.push(n); continue; }
        const labels=(await page.getTextContent()).items.filter((a:any)=>a.str?.trim()) as any[];
        const views=splitViews(lines,labels.map((x)=>[x.transform[4],x.transform[5]] as P2),page.view);
        if(!views.length){ textOnly.push(n); continue; }
        // scale evidence: the drawing's dimension strings first, then a single stated ratio (1:100) on the sheet
        const ratio=sheetScale(labels.map(x=>x.str),page.userUnit);
        const dims=dimensionScale(lines,labels);
        const suggested=dims?.scale ?? ratio;
        const scaleBasis=dims?`${dims.n} dimension strings agree${ratio&&Math.abs(ratio/dims.scale-1)>0.02?' (the stated sheet ratio disagrees and was not used)':''}`:ratio?'stated sheet ratio':'';
        const detectAll=(scale:number)=>views.map((v,k)=>{
          const xy=([x,y]:number[]):P2=>[(x-page.view[0])*scale,(y-page.view[1])*scale];
          const texts=v.texts.map((i)=>({text:labels[i].str,at:xy(labels[i].transform.slice(4)),h:labels[i].height*scale,layer:'TEXT',ref:'T'+i}));
          const prims=(ids:number[]):Prims=>({segs:ids.map((i)=>({a:xy(lines[i][0]),b:xy(lines[i][1]),ref:'L'+i,layer:'0'})),texts,polys:[],inserts:[],arcs:[]});
          // a PDF has no layers: the linework is read as drawn, and again without the light strokes (furniture, dimensions,
          // notes, hatching) where the walls are drawn heavier or filled. The reading whose rooms agree best with the
          // drawing's own room names is kept (each name in one room, no names merged, few unnamed areas).
          let best:{r:ReturnType<typeof detectRooms>;set:LineworkSet;fit:number}|null=null;
          for(const set of lineworkSets(v.segs,(lines as any).style)){
            const r=detectRooms(prims(set.ids),pageKey+'#v'+k,pageKey+'#v'+k,{pref,arcTol:DEFAULT_SETTINGS.arcTol,units:'m'});
            const fit=nameFit(r.rooms);
            if(!best||fit>best.fit+1e-9) best={r,set,fit};
          }
          const {r,set}=best!;
          if(set.basis) r.findings.push({severity:'info',code:'pdf-linework',message:`${pageKey}: ${set.basis}`,source:{file:pageKey,entity:'linework'}} as any);
          return {v,k,primitives:prims(v.segs),r,score:planViewScore(r.rooms),fit:best!.fit};
        });
        // judge the views with the suggested scale first, so only sheets with plan views ask the engineer for a scale
        let found=suggested?detectAll(suggested):null;
        if(found && !found.some((f)=>f.score.plan) && !found.some((f)=>f.r.rooms.length>=2)){ notes.push(`page ${n}: ${views.length} view${views.length>1?'s':''} without rooms (elevation, section, detail or schedule)`); continue; }
        const planLines=(found?found.filter((f)=>f.score.plan||f.r.rooms.length>=2).flatMap((f)=>f.v.segs):views.flatMap((v)=>v.segs)).map((i)=>lines[i]);
        const scale=await calibrate({key:pageKey,lines:planLines.length?planLines:lines,bounds:page.view,suggested,basis:scaleBasis});
        if(!scale || scale<=0 || !Number.isFinite(scale)) throw Error('Scale unverified. Sheet skipped.');
        if(!found || scale!==suggested) found=detectAll(scale);
        const plans=found.filter((f)=>f.score.plan);
        for(const f of found) if(!f.score.plan && f.r.rooms.length) notes.push(`page ${n} view ${f.k+1}: ${f.r.rooms.length} enclosed area${f.r.rooms.length>1?'s':''} without room names, not read as a floor plan`);
        const toPart=(f:typeof found[number],key:string):RawImport=>{
          for(const r of f.r.rooms){ r.floorKey=key; }
          for(const o of f.r.openings) (o as any).floorKey=key;
          return {floors:[],rooms:f.r.rooms,openings:f.r.openings,levelMarks:[],findings:f.r.findings,
            sources:[{file:key,kind:'PDF',role:'plan',bytes:parts.length===0?bytes:0}],arch:[{...f.r.arch,floorKey:key} as any],maxWallHint:f.r.maxWall,
            drawing:[{floorKey:key,file:key,segs:f.primitives.segs,texts:f.primitives.texts}]};
        };
        if(!plans.length){ const best=[...found].sort((a,b)=>b.r.rooms.length-a.r.rooms.length)[0]; if(best?.r.rooms.length) fallback.push({part:toPart(best,pageKey),rooms:best.r.rooms.length,key:pageKey}); else errors.push(pageKey+' — No enclosed rooms detected. Check scale and wall lines.'); continue; }
        plans.forEach((f,j)=>{
          const key=plans.length>1?pageKey+' · view '+(j+1):pageKey;
          // the same plan printed again (another sheet size or a repeated sheet) is read once
          // the room-name labels printed in the view: identical on every copy of a plan, whatever the detection found
          const names=[...new Set(f.primitives.texts.map((t)=>t.text.trim().toUpperCase()).filter(isRoomName))];
          const level=levelIdentity([...f.primitives.texts.map((t)=>t.text),...labels.map((x)=>x.str)]);
          const dup=seen.find((x)=>x.level===level && overlap(x.names,names)>=0.8);
          if(dup){
            // the copy whose rooms agree best with its labels is read (a clean edition over an annotated one)
            if(f.fit>dup.fit+1e-9){ dup.copies.push(dup.key); parts[dup.at]=toPart(f,key); Object.assign(dup,{names,level,key,fit:f.fit}); }
            else dup.copies.push(key);
            return;
          }
          seen.push({names,level,key,fit:f.fit,at:parts.length,copies:[]});
          parts.push(toPart(f,key));
        });
      } catch(e:any){errors.push(pageKey+' — '+e.message);}
      finally{page?.cleanup();}
    }
    if(!parts.length && fallback.length){ for(const f of fallback){ f.part.findings.push({severity:'warning',code:'pdf-no-names',message:`${f.key}: no room names recognised; the drawing with most enclosed areas (${f.rooms}) was read as a floor plan. Check that it is a plan and not an elevation or detail.`,source:{file:f.key,entity:'page'}} as any); parts.push(f.part); } }
    const short=(k:string)=>k.replace(filename+' · ','');
    for(const x of seen) if(x.copies.length) notes.push(`${x.copies.length} cop${x.copies.length>1?'ies':'y'} of the plan read from ${short(x.key)} skipped (${listCopies(x.copies.map(short))}: same room labels${x.level?', '+x.level:''}); the copy whose rooms agree best with its labels was read`);
    if(textOnly.length) notes.unshift(`${textOnly.length} page${textOnly.length>1?'s':''} without plan linework skipped (${compactPages(textOnly)})`);
    if(notes.length && parts.length) parts[0].findings.push({severity:'info',code:'pdf-sheets',message:`${filename}: ${notes.join('; ')}.`,source:{file:filename,entity:'sheets'}} as any);
    else if(notes.length) errors.push(filename+' — '+notes.join('; ')+'.');
  } finally{await task.destroy();}
  return {parts,errors};
}
// typical floors carry different level titles and are kept; copies of one plan (other sheet sizes, annotated copies) are not
export function levelIdentity(texts:string[]){const re=/\b(?:(BASEMENT|GROUND|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|TOP|ROOF|MEZZANINE|UPPER|LOWER)\s+(?:FLOOR|LEVEL)|LEVEL\s*-?\d+|FLOOR\s*-?\d+|\d+(?:ST|ND|RD|TH)\s+FLOOR|[LB]\d{1,2})\b/gi;const s=new Set<string>();for(const t of texts)for(const m of t.matchAll(re))s.add(m[0].toUpperCase().replace(/\s+/g,' '));return [...s].sort().join(',');}
export function overlap(a:string[],b:string[]){const A=new Set(a),B=new Set(b);if(A.size<2||B.size<2)return 0;let i=0;for(const x of A)if(B.has(x))i++;return i/Math.min(A.size,B.size);}
const ringArea=(r:P2[])=>{let a=0;for(let i=0,j=r.length-1;i<r.length;j=i++)a+=(r[j][0]+r[i][0])*(r[j][1]-r[i][1]);return a/2;};
function listCopies(keys:string[]){const n=keys.map((k)=>k.match(/^page (\d+)$/)?.[1]);return n.every(Boolean)?compactPages(n.map(Number).sort((a,b)=>a-b)):keys.join(', ');}
function compactPages(l:number[]){const out:string[]=[];for(let i=0;i<l.length;){let j=i;while(j+1<l.length&&l[j+1]===l[j]+1)j++;out.push(j>i?l[i]+'–'+l[j]:String(l[i]));i=j+1;}return (l.length>1?'pages ':'page ')+out.join(', ');}
