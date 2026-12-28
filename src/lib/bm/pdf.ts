// Parse in the existing import worker. PDF instructions are data only. No embedded
// scripts, remote resources, attachments, image tracing or guessed scale.
import { detectRooms, type Prims } from './arch/detect';
import { DEFAULT_SETTINGS, type P2, type RawImport } from './types';

export function sheetScale(labels:string[], userUnit:number) {
  const ratios = new Set(Array.from(labels.join(' ').matchAll(/\b1\s*:\s*(\d+(?:\.\d+)?)\b/g),m=>Number(m[1])));
  const n = [...ratios][0];
  return ratios.size === 1 && n >= 1 && n <= 5000 ? n * userUnit * .0254 / 72 : null;
}

export function extractLines(ops:any, O:any, bounds:number[]) {
  let m = new DOMMatrix();
  const stack:DOMMatrix[] = [], segments: [P2,P2][] = [];
  const map = (x:number,y:number):P2 => [m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
  for(let i=0;i<ops.fnArray.length;i++){
    const fn=ops.fnArray[i], a=ops.argsArray[i];
    if(fn===O.save || fn===O.paintFormXObjectBegin) {
      stack.push(m);
      if(fn===O.paintFormXObjectBegin && a[0]) m=m.multiply(new DOMMatrix(a[0]));
    } else if(fn===O.restore || fn===O.paintFormXObjectEnd) m=stack.pop() || new DOMMatrix();
    else if(fn===O.transform) m=m.multiply(new DOMMatrix(a));
    else if(fn===O.constructPath && a[0]!==O.endPath){
      const data=a[1][0];
      let p:P2|undefined, first:P2|undefined, j=0;
      const point=()=>map(data[j++],data[j++]);
      const line=(b:P2)=>{
        if(!b.every(Number.isFinite)) throw Error('Invalid vector coordinate');
        if(p && Math.hypot(b[0]-p[0],b[1]-p[1])>1e-5 &&
          [p,b].every(([x,y])=>x>=bounds[0] && x<=bounds[2] && y>=bounds[1] && y<=bounds[3])) segments.push([p,b]);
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
  return segments;
}

export async function readPdf(buf:ArrayBuffer, filename:string, calibrate:(x:any)=>Promise<number|null>, cancelled:()=>boolean,pref=DEFAULT_SETTINGS.wallPref){
  const pdf=await import('pdfjs-dist');
  // PDF.js uses an in-process port when hosted inside our dedicated worker.
  (globalThis as any).pdfjsWorker=await import('pdfjs-dist/build/pdf.worker.mjs');
  const bytes=buf.byteLength;
  const task=pdf.getDocument({data:new Uint8Array(buf),isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,useSystemFonts:false, useWasm:false});
  const parts:RawImport[]=[],errors:string[]=[];
  try{
    const doc=await task.promise;
    for(let n=1;n<=doc.numPages;n++){
      if(cancelled()){errors.push(filename+' stopped at page '+n);break;}
      const key=filename+' · page '+n;
      let page;
      try{
        page=await doc.getPage(n);
        const lines=extractLines(await page.getOperatorList(),pdf.OPS,page.view);
        if(!lines.length) throw Error('No vector paths. Scans require tracing.');
        const labels=(await page.getTextContent()).items.filter((a:any)=>a.str?.trim()) as any[];
        const suggested=sheetScale(labels.map(x=>x.str),page.userUnit);
        const scale=await calibrate({key,lines,bounds:page.view,suggested});
        if(!scale || scale<=0 || !Number.isFinite(scale)) throw Error('Scale unverified. Sheet skipped.');
        const xy=([x,y]:number[]):P2=>[(x-page.view[0])*scale,(y-page.view[1])*scale];
        const primitives:Prims={segs:lines.map(([a,b],i)=>({a:xy(a),b:xy(b),ref:'L'+i,layer:'0'})),
          texts:labels.map((x,i)=>({text:x.str,at:xy(x.transform.slice(4)),h:x.height*scale,layer:'TEXT',ref:'T'+i})),
          polys:[],inserts:[],arcs:[]};
        const r=detectRooms(primitives,key,key,{pref,arcTol:DEFAULT_SETTINGS.arcTol,units:'m'});
        if(!r.rooms.length) throw Error('No enclosed rooms detected. Check scale and wall lines.');
        parts.push({floors:[],rooms:r.rooms,openings:r.openings,levelMarks:[],findings:r.findings,
          sources:[{file:key,kind:'PDF',role:'plan',bytes:n===1?bytes:0}],arch:[r.arch],maxWallHint:r.maxWall,
          drawing:[{floorKey:key,file:key,segs:primitives.segs,texts:primitives.texts}]});
      } catch(e:any){errors.push(key+' — '+e.message);}
      finally{page?.cleanup();}
    }
  } finally{await task.destroy();}
  return {parts,errors};
}
