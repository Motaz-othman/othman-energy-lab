// Step 5 engineering drawings and charts (Figs 5.1A–5.10A): loads, flows, pipe sizing, friction, critical circuit, pumps, failures, schedules.
// Plain SVG, same symbol set and palette as tools/figures/step-4.mjs. Run: node tools/figures/step-5.mjs   (writes into the Step 5 lesson folder)
// Then crop: node --experimental-websocket tools/figures/fit-viewbox.mjs 14 <the .svg files>, and update the img width/height in tools/lessons/step-5.html.
// Numbers come from the Step 5 calculation (Darcy–Weisbach with Colebrook, Crane K values, Dallas loads) given in tools/lessons/step-5.html.
// Conventions: facility water = dashed, condenser water = solid; blue = cooler supply, red = warmer return.
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
const OUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..','public','learn','data-center-cooling-roadmap','step-5-calculations-verification');

const C={s:'#00689c',r:'#ad3422',ink:'#19364b',eq:'#173349',mu:'#5b6b80',ln:'#8d9aa6',bg:'#f6f9fa',w:'#ffffff',sa:'#5f9fc4',ra:'#d27a68',
  grey:'#e4e9ee',tray:'#edf1f4',fluid:'#f3e6c0',amb:'#a8650b',plate:'#d6e6ee',teal:'#006e60'};
const n=v=>Math.round(v*10)/10;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
const fmt=v=>v.toLocaleString('en-US');

// ---------- primitives (as step-4.mjs) ----------
const markers=['s','r','ink','sa','ra','mu','amb','eq'].map(k=>`<marker id="a-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0.6L10 5L0 9.4z" fill="${C[k]}"/></marker>`).join('');
const svg=(w,h,title,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="Arial,Helvetica,sans-serif" font-size="15" role="img">
<title>${esc(title)}</title>
<defs>${markers}</defs>
<rect width="${w}" height="${h}" fill="${C.bg}"/>
${body}
</svg>
`;
const d=pts=>pts.map((p,i)=>(i?'L':'M')+n(p[0])+' '+n(p[1])).join('');
const L=(pts,c,o={})=>`<path d="${d(pts)}" fill="none" stroke="${C[c]||c}" stroke-width="${o.w||3.5}" stroke-linejoin="round" stroke-linecap="${o.cap||'butt'}"${o.dash?` stroke-dasharray="${o.dash}"`:''}${o.end?` marker-end="url(#a-${o.end})"`:''}${o.op?` opacity="${o.op}"`:''}/>`;
const CWL=(pts,c,o={})=>L(pts,c,{w:3.5,...o});
const FWS=(pts,c,o={})=>L(pts,c,{w:3.5,dash:'11 6',...o});
const FA=(x,y,deg,c)=>`<path d="M-7 -6.5L8 0L-7 6.5z" fill="${C[c]||c}" transform="translate(${n(x)} ${n(y)}) rotate(${deg})"/>`;
const T=(x,y,s,o={})=>{const lines=[].concat(s),sz=o.size||15;
  return `<text x="${n(x)}" y="${n(y)}" font-size="${sz}"${o.a?` text-anchor="${o.a}"`:''}${o.b?' font-weight="700"':''} fill="${C[o.c]||o.c||C.ink}"${o.ls?` letter-spacing="${o.ls}"`:''}>${lines.map((l,i)=>i?`<tspan x="${n(x)}" dy="${n(sz*1.22)}">${esc(l)}</tspan>`:esc(l)).join('')}</text>`;};
const tw=(s,sz)=>s.length*sz*0.56;
const TAG=(x,y,s,c,a='middle',sz=14)=>{const w=tw(s,sz)+14,x0=a==='middle'?x-w/2:a==='end'?x-w:x;
  return `<rect x="${n(x0)}" y="${n(y-12)}" width="${n(w)}" height="24" rx="3" fill="${C.w}" stroke="${C[c]||c}" stroke-width="1.5"/>`+T(x0+w/2,y+5,s,{size:sz,a:'middle',b:1,c});};
const PILL=(x,y,s,sz=12.5,c='eq')=>{const w=tw(s,sz)+10;return `<rect x="${n(x-w/2)}" y="${n(y-10)}" width="${n(w)}" height="20" rx="3" fill="${C.w}"/>`+T(x,y+4.5,s,{size:sz,a:'middle',c,b:1});};
const BOX=(x,y,w,h,o={})=>`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${o.rx?` rx="${o.rx}"`:''} fill="${C[o.f]||o.f||C.w}" stroke="${C[o.s]||o.s||C.eq}" stroke-width="${o.w||1.8}"${o.dash?` stroke-dasharray="${o.dash}"`:''}/>`;
const NOTE=(x,y,a='start',s='SCHEMATIC · NOT TO SCALE')=>T(x,y,s,{size:11.5,c:'mu',a,ls:'.06em'});
const VALVE=(x,y,o={})=>`<path d="M-9 -7L9 7L9 -7L-9 7z" fill="${o.closed?C.eq:C.w}" stroke="${C.eq}" stroke-width="1.6" stroke-linejoin="round" transform="translate(${n(x)} ${n(y)})${o.v?' rotate(90)':''}"/>`;
const CHECK=(x,y,deg=0)=>`<g transform="translate(${n(x)} ${n(y)}) rotate(${deg})"><path d="M-8 -8L7 0L-8 8z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.5 -8V8" stroke="${C.eq}" stroke-width="2"/></g>`;
const PUMP=(x,y,deg=0,r=14)=>`<g transform="translate(${n(x)} ${n(y)})"><circle r="${r}" fill="${C.w}" stroke="${C.eq}" stroke-width="1.8"/><path d="M${-r*0.45} ${-r*0.55}L${r*0.62} 0L${-r*0.45} ${r*0.55}z" fill="${C.eq}" transform="rotate(${deg})"/></g>`;
const HX=(x,y,w,h)=>{let p='';for(let i=1;i<6;i++){const xx=x+w*i/6;p+=`<path d="M${n(xx)} ${n(y+5)}V${n(y+h-5)}" stroke="${C.ln}" stroke-width="1.2"/>`;}
  return BOX(x,y,w,h,{w:1.8})+p+`<path d="M${n(x)} ${n(y)}L${n(x+w)} ${n(y+h)}" stroke="${C.eq}" stroke-width="1.2"/>`;};
const STRAINER=(x,y,v)=>`<g transform="translate(${n(x)} ${n(y)})${v?' rotate(90)':''}"><path d="M-10 -8H10V8H-10z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6"/><path d="M-6 -8L6 8" stroke="${C.eq}" stroke-width="1.3" stroke-dasharray="3 2"/></g>`;
const CV=(x,y,v)=>`<g transform="translate(${n(x)} ${n(y)})${v?' rotate(90)':''}"><path d="M-9 -7L9 7L9 -7L-9 7z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6" stroke-linejoin="round"/><path d="M0 0V-16M-7 -16H7" stroke="${C.eq}" stroke-width="1.6"/></g>`;
const INST=(x,y,tag)=>`<circle cx="${n(x)}" cy="${n(y)}" r="14" fill="${C.w}" stroke="${C.eq}" stroke-width="1.4"/>`+T(x,y+3.8,tag,{size:10.5,a:'middle',b:1,c:'eq'});
const LEG=(x,y,items,gap=22)=>{let o='',cx=x;for(const [k,lab] of items){let sym='',sw=34;
  if(k==='fws-s') sym=FWS([[cx,y],[cx+28,y]],'s',{dash:'7 4'}); else if(k==='fws-r') sym=FWS([[cx,y],[cx+28,y]],'r',{dash:'7 4'});
  else if(k==='cw-s') sym=CWL([[cx,y],[cx+28,y]],'s'); else if(k==='cw-r') sym=CWL([[cx,y],[cx+28,y]],'r');
  else if(k==='tcs') sym=L([[cx,y],[cx+28,y]],'teal',{w:3.5});
  else if(k==='valve'){sym=VALVE(cx+10,y);sw=24;} else if(k==='closed'){sym=VALVE(cx+10,y,{closed:1});sw=24;}
  else if(k==='check'){sym=CHECK(cx+10,y);sw=24;} else if(k==='pump'){sym=PUMP(cx+11,y,0,10);sw=26;} else if(k==='strainer'){sym=STRAINER(cx+11,y);sw=26;}
  else if(k==='cv'){sym=CV(cx+10,y+4);sw=24;} else if(k==='inst'){sym=INST(cx+14,y,'DP');sw=32;}
  else if(k==='crit') sym=L([[cx,y],[cx+28,y]],'amb',{w:7,op:0.35});
  o+=sym+T(cx+sw+2,y+5,lab,{size:12.5,c:'mu'});cx+=sw+2+tw(lab,12.5)+gap;}return o;};
const CT=(x,y,s,o={})=>T(x,y,s,{size:o.size||16,b:o.b??1,a:o.a,c:o.c||'eq'});
const figs={};

// ---------- hydraulics (same as the lesson) ----------
const WP=[[20,998.21,1.0016],[25,997.05,0.8900],[30,995.65,0.7972],[35,994.03,0.7191],[40,992.22,0.6527],[45,990.21,0.5958]];
const wp=t=>{for(let i=0;i<WP.length-1;i++){const a=WP[i],b=WP[i+1];if(t<=b[0]||i===WP.length-2){const k=(t-a[0])/(b[0]-a[0]);return {rho:a[1]+k*(b[1]-a[1]),mu:(a[2]+k*(b[2]-a[2]))/1000}}}};
const CS={6:154.1,8:202.7,10:254.5,12:304.8,14:336.6,16:387.4,18:438.1,20:489.0,24:590.5,30:742.9};
const colebrook=(Re,rr)=>{let f=0.02;for(let i=0;i<50;i++) f=Math.pow(-2*Math.log10(rr/3.7+2.51/(Re*Math.sqrt(f))),-2);return f;};
const perm=(Q,D,t=35,eps=0.046e-3)=>{const {rho,mu}=wp(t),v=Q/1000/(Math.PI*D*D/4),Re=rho*v*D/mu;return colebrook(Re,eps/D)/D*rho*v*v/2;};
// log axes helper
const LOGX=(v,a,b,x0,x1)=>x0+(Math.log10(v)-Math.log10(a))/(Math.log10(b)-Math.log10(a))*(x1-x0);

// ---------- 5.1A heat beyond the rack IT load ----------
figs['1A']=()=>{let b='';
  const R=[['UPS losses',768.4,'a'],['Switchgear, busway, PDUs',300,'a'],['Fan walls',245.8,'a'],['Liquid loop pumps',104.7,'l'],['Air loop pumps',56.1,'a'],
    ['Unassigned IT (50 kW)',50,'a'],['Electrical room fans',45.1,'a'],['CDU pumps',28.7,'l'],['Envelope',24.6,'a'],['Lighting',22.5,'a'],['CDU motor losses, people',5.0,'a']];
  const X0=280,W=470,mx=768.4;
  R.forEach(([l,v,k],i)=>{const y=20+i*30;b+=T(X0-12,y+16,l,{size:13.5,a:'end',c:'eq'})+`<rect x="${X0}" y="${y}" width="${n(Math.max(2,v/mx*W))}" height="21" fill="${k==='l'?C.teal:C.s}"/>`+T(X0+Math.max(2,v/mx*W)+8,y+16,fmt(Math.round(v*10)/10)+' kW',{size:13,b:1,c:'eq'});});
  const y=20+R.length*30+18;
  b+=`<rect x="${X0}" y="${y-11}" width="14" height="14" fill="${C.teal}"/>`+T(X0+20,y+1,'to the liquid loop',{size:12.5,c:'mu'});
  b+=`<rect x="${X0+170}" y="${y-11}" width="14" height="14" fill="${C.s}"/>`+T(X0+190,y+1,'to the air loop',{size:12.5,c:'mu'});
  b+=T(X0,y+28,'Total 1,651 kW above the 19,950 kW rack schedule',{size:14,b:1,c:'eq'});
  return svg(900,y+42,'Heat beyond the rack IT load by source: UPS losses 768 kW, distribution 300 kW, fan walls 246 kW, pumps, fans, lighting and envelope',b);};

// ---------- 5.2A circuits and design flows ----------
figs['2A']=()=>{let b='';
  const col=(x,w,title,lines,y=40,h=96)=>BOX(x,y,w,h,{w:1.8})+T(x+w/2,y+24,title,{size:13.5,b:1,a:'middle'})+T(x+w/2,y+46,lines,{size:12.5,a:'middle'});
  // liquid path (top)
  b+=col(20,170,'120 hybrid racks',['14,580 kW','5 zones × 24 racks']);
  b+=col(270,150,'15 CDUs',['5 banks of 3','N+1 per zone']);
  b+=col(500,170,'Liquid loop plant',['3 + 1 × 5,500 kW','exchangers 3 + 1']);
  b+=col(740,150,'Heat rejection',['dry coolers','then towers']);
  b+=L([[190,74],[270,74]],'teal')+L([[270,104],[190,104]],'teal',{op:0.55});
  b+=PILL(230,58,'178 L/s TCS',12,'teal');
  b+=FWS([[420,74],[500,74]],'r')+FWS([[500,104],[420,104]],'s');
  b+=PILL(460,124,'352 L/s',12,'eq');
  b+=CWL([[670,74],[740,74]],'r')+CWL([[740,104],[670,104]],'s');
  b+=PILL(705,124,'676 L/s',12,'eq');
  // air path (bottom)
  b+=col(20,170,'Hall + electrical rooms',['6,888 kW to air','13 fan walls, 10 CRAHs'],176,96);
  b+=col(500,170,'Air loop plant',['2 + 1 × 3,800 kW','exchangers 2 + 1'],176,96);
  b+=col(740,150,'Heat rejection',['dry coolers','then towers'],176,96);
  b+=FWS([[190,210],[500,210]],'r')+FWS([[500,240],[190,240]],'s');
  b+=PILL(345,260,'164.8 L/s',12,'eq')+T(345,196,'fan walls 136.2 + electrical rooms 28.6 L/s',{size:12,a:'middle',c:'mu'});
  b+=CWL([[670,210],[740,210]],'r')+CWL([[740,240],[670,240]],'s');
  b+=PILL(705,260,'326 L/s',12,'eq');
  b+=LEG(20,306,[['tcs','rack coolant (TCS)'],['fws-r','facility water'],['cw-r','condenser water']],22);
  b+=NOTE(890,306,'end');
  return svg(910,318,'Water circuits and design flows: TCS 178 L/s, liquid loop 352 L/s, air loop 164.8 L/s, condenser water 676 and 326 L/s',b);};

// ---------- 5.3A pipe selection chart ----------
figs['3A']=()=>{let b='';
  const x0=86,x1=860,y0=24,y1=330,qa=10,qb=2000,pa=10,pb=1000;
  const X=q=>LOGX(q,qa,qb,x0,x1),Y=p=>y1-(Math.log10(p)-Math.log10(pa))/(Math.log10(pb)-Math.log10(pa))*(y1-y0);
  // limits
  b+=`<rect x="${x0}" y="${n(y0)}" width="${x1-x0}" height="${n(Y(400)-y0)}" fill="#f3dcd6" opacity="0.6"/>`;
  for(const p of [10,20,50,100,200,500,1000]){b+=L([[x0,Y(p)],[x1,Y(p)]],'grey',{w:1})+T(x0-8,Y(p)+4.5,String(p),{size:12,a:'end',c:'mu'});}
  for(const q of [10,20,50,100,200,500,1000,2000]){b+=L([[X(q),y0],[X(q),y1]],'grey',{w:1})+T(X(q),y1+18,fmt(q),{size:12,a:'middle',c:'mu'});}
  b+=L([[x0,Y(400)],[x1,Y(400)]],'r',{w:1.6,dash:'6 4'})+T(x1-4,Y(400)-6,'400 Pa/m',{size:12.5,a:'end',c:'r',b:1});
  // size lines and the 2.4 m/s locus
  const vmax=[];
  for(const [s,D] of Object.entries(CS)){const Dm=D/1000,qmx=2.4*Math.PI*Dm*Dm/4*1000;const pts=[];for(let lq=Math.log10(qa);lq<=Math.log10(qb)+1e-9;lq+=0.02){const q=10**lq,p=perm(q,Dm);if(p>=pa&&p<=pb) pts.push([X(q),Y(p)]);}
    b+=L(pts,'ln',{w:1.6});const pl=perm(qmx,Dm);vmax.push([X(qmx),Y(pl)]);
    if(perm(qa,Dm)>=pa*1.15) b+=T(x0+6,Y(perm(qa,Dm))-8,s+'"',{size:12,c:'mu',b:1}); else {let ql=qa;for(let q=qa;q<qb;q*=1.01){if(perm(q,Dm)>=pa*1.15){ql=q;break;}}b+=T(X(ql)+5,Y(pa*1.15)+4,s+'"',{size:12,c:'mu',b:1});}}
  b+=L(vmax,'amb',{w:2,dash:'5 4'})+T(vmax[vmax.length-1][0]+8,vmax[vmax.length-1][1]+16,'2.4 m/s',{size:12.5,c:'amb',b:1});
  // selected segments
  const P=[['zone branch 8"',70.4,8],['pump branch 10"',117.3,10],['air loop main 12"',164.8,12],['liquid main 18"',352.0,18],['CW air main 18"',326.1,18],['CW liquid main 30"',676.1,30]];
  P.forEach(([l,q,s],i)=>{const D=CS[s]/1000,p=perm(q,D,s===30||l.startsWith('CW')?32.5:35);const x=X(q),y=Y(p);
    b+=`<circle cx="${n(x)}" cy="${n(y)}" r="5.5" fill="${C.eq}" stroke="${C.w}" stroke-width="1.5"/>`;
    const dy=[-14,-14,18,20,-14,-14][i],dx=[-52,54,0,0,0,0][i];b+=PILL(x+dx,y+dy,l,11.5);});
  b+=T((x0+x1)/2,y1+40,'Flow, L/s (log scale)',{size:13,a:'middle',c:'mu'});
  b+=T(24,(y0+y1)/2,'',{});b+=`<text transform="translate(30 ${(y0+y1)/2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${C.mu}">Friction, Pa/m (log scale)</text>`;
  b+=T(x0+8,y0+18,'carbon steel STD, water 35 °C, ε = 0.046 mm',{size:12,c:'mu'});
  return svg(900,384,'Pipe selection chart: friction per metre against flow for 6 to 30 inch pipe, with the 400 Pa/m and 2.4 m/s limits and the selected segments',b);};

// ---------- 5.3B liquid loop distribution plan ----------
const PLAN=(o={})=>{let b='';
  // building outlines
  b+=BOX(20,60,190,250,{f:'#eef2f5',s:'ln',w:1.2})+T(115,84,'Plant room',{size:13,b:1,a:'middle'});
  b+=BOX(250,30,640,330,{f:'w',s:'ln',w:1.2})+T(570,350,'Data hall',{size:13,b:1,a:'middle',c:'mu'});
  // header along the north side
  const yH=70,xW=300,xE=840,zx=[0,1,2,3,4].map(i=>392+i*104);
  const closedA=o.mainA;
  // main A: plant -> west end
  const pa=[[190,120],[270,120],[270,yH],[xW,yH]];
  b+=FWS(pa,'s',o.mainA?{op:0.35}:{});
  // main B: plant -> around the south -> east end
  const pb=[[190,250],[870,250],[870,yH],[xE,yH]];
  b+=FWS(pb,'s',o.mainA?{w:5}:{});
  b+=FWS([[xW,yH],[xE,yH]],'s');
  b+=PUMP(150,185,90,15)+T(128,190,'pumps 3 + 1',{size:12,a:'end',c:'mu'});
  b+=L([[150,170],[150,120],[190,120]],'s',{w:3.5,dash:'11 6'})+L([[150,200],[150,250],[190,250]],'s',{w:3.5,dash:'11 6'});
  b+=VALVE(232,120,{closed:closedA})+VALVE(232,250);
  b+=PILL(560,264,'Main B · 18" · 80 m',12);b+=PILL(226,146,'Main A · 18" · 40 m',12);
  // sectionalising valves between taps
  const sv=[xW+46,...zx.slice(0,4).map(x=>x+52),xE-30];
  sv.forEach(x=>{b+=VALVE(x,yH);});
  // zone taps and CDU banks
  zx.forEach((x,i)=>{const crit=o.crit===i+1;
    b+=FWS([[x,yH],[x,150]],'s',crit?{}:{});b+=VALVE(x,104,{v:1});
    b+=BOX(x-40,150,80,64,{w:crit?2.6:1.6,s:crit?'amb':'eq'})+T(x,172,'Zone '+(i+1),{size:12.5,b:1,a:'middle'})+T(x,190,'3 CDUs',{size:12,a:'middle',c:'mu'})+T(x,206,'8" branch',{size:11.5,a:'middle',c:'mu'});
    b+=FA(x,134,90,'s');});
  if(o.flowArrows) {b+=FA(560,250,0,'s')+FA(870,160,-90,'s')+[0,1,2,3].map(i=>FA(zx[i]+52,yH,180,'s')).join('');}
  b+=T(570,yH-14,'Supply header · 18" · sectionalising valve between zones',{size:12,a:'middle',c:'mu'});
  return b;};
figs['3B']=()=>{let b=PLAN({crit:3});
  b+=T(250,384,'Return pipework runs alongside at the same sizes (not shown).',{size:12.5,c:'mu'});
  b+=LEG(20,414,[['fws-s','facility water supply'],['valve','isolation valve'],['pump','pump']],22)+NOTE(890,414,'end');
  return svg(910,426,'Liquid loop distribution: Main A 40 m and Main B 80 m feed both ends of an 18 inch header with five zone taps and sectionalising valves',b);};

// ---------- 5.4A Moody chart excerpt ----------
figs['4A']=()=>{let b='';
  const x0=80,x1=860,y0=20,y1=300,ra=1e4,rb=1e7,fa=0.008,fb=0.04;
  const X=v=>LOGX(v,ra,rb,x0,x1),Y=f=>y1-(Math.log10(f)-Math.log10(fa))/(Math.log10(fb)-Math.log10(fa))*(y1-y0);
  for(const f of [0.008,0.01,0.015,0.02,0.03,0.04]) b+=L([[x0,Y(f)],[x1,Y(f)]],'grey',{w:1})+T(x0-8,Y(f)+4.5,String(f),{size:12,a:'end',c:'mu'});
  for(const e of [4,5,6,7]) b+=L([[X(10**e),y0],[X(10**e),y1]],'grey',{w:1})+T(X(10**e),y1+18,'10'+['⁴','⁵','⁶','⁷'][e-4],{size:13,a:'middle',c:'mu'});
  const rel=[[0.001,'0.001'],[0.0005,'0.0005'],[0.0002,'0.0002'],[0.0001,'0.0001'],[0.00005,'0.00005'],[0,'smooth']];
  rel.forEach(([rr,lab])=>{const pts=[];for(let lr=4;lr<=7.0001;lr+=0.02){const Re=10**lr;pts.push([X(Re),Y(colebrook(Re,rr))]);}b+=L(pts,rr===0?'mu':'ln',{w:1.6,dash:rr===0?'5 4':''});
    const fe=colebrook(1e7,rr);b+=T(x1+6,Y(fe)+4,lab,{size:11.5,c:'mu'});});
  const P=[['TCS row header, 4" stainless',346824,0.0155],['zone branch, 8"',611272,0.0154],['liquid main, 18"',1414115,0.0132]];
  P.forEach(([l,Re,f],i)=>{const x=X(Re),y=Y(f);b+=`<circle cx="${n(x)}" cy="${n(y)}" r="5.5" fill="${C.eq}" stroke="${C.w}" stroke-width="1.5"/>`;b+=PILL(x+[-110,70,60][i],y+[34,-30,24][i],l+' · f = '+f,11.5);});
  b+=T((x0+x1)/2,y1+40,'Reynolds number Re (log scale)',{size:13,a:'middle',c:'mu'});
  b+=`<text transform="translate(26 ${(y0+y1)/2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${C.mu}">Friction factor f</text>`;
  b+=T(x1+6,y0+8,'ε / D',{size:12,b:1,c:'mu'});
  return svg(940,352,'Moody chart excerpt: Colebrook friction factor against Reynolds number for relative roughness 0 to 0.001, with the three worked pipe segments',b);};

// ---------- 5.5A CDU branch detail ----------
figs['5A']=()=>{let b='';
  const yS=60,yR=290;
  b+=FWS([[20,yS],[880,yS]],'s')+FWS([[880,yR],[20,yR]],'r');
  b+=T(24,yS-14,'Supply header 18"',{size:12.5,c:'mu'})+T(24,yR+26,'Return header 18"',{size:12.5,c:'mu'});
  const xb=120;
  b+=FWS([[xb,yS],[xb,120],[820,120]],'s')+FWS([[820,232],[xb+40,232],[xb+40,yR]],'r');
  b+=VALVE(xb,92,{v:1})+VALVE(xb+40,262,{v:1});
  b+=T(xb+14,96,'zone isolation',{size:11.5,c:'mu'});
  b+=PILL(330,104,'branch 8" · 70.4 L/s',12);
  [300,520,740].forEach((x,i)=>{const iso=i===2;
    b+=FWS([[x,120],[x,150]],'s',iso?{op:0.35}:{})+VALVE(x,140,{v:1,closed:iso});
    b+=STRAINER(x,166,1);
    b+=BOX(x-46,182,92,36,{f:iso?'#eef2f5':'w',w:1.6})+T(x,205,'CDU '+(i+1),{size:12.5,b:1,a:'middle',c:iso?'mu':'eq'});
    b+=CV(x+46+18,232,0);
    b+=FWS([[x,218],[x,232]],'r',iso?{op:0.35}:{});
    b+=VALVE(x-24,232,{closed:iso});});
  b+=T(780,180,['CDU 3','isolated'],{size:12,b:1,c:'amb'});
  // annotations
  b+=T(586,166,'strainer 500 µm: 15 kPa at 35.2 L/s',{size:12,c:'eq',b:1});
  b+=T(380,258,'CDU facility side incl. control valve: 100 kPa at 35.2 L/s',{size:12,c:'eq',b:1});
  b+=INST(78,176,'DP')+L([[78,162],[78,120],[xb,120]],'mu',{w:1,dash:'3 3'})+L([[78,190],[78,232],[xb+40,232]],'mu',{w:1,dash:'3 3'});
  b+=T(56,176,['zone','DP'],{size:11.5,a:'end',c:'mu'});
  b+=LEG(20,336,[['fws-s','supply'],['fws-r','return'],['valve','isolation'],['closed','closed'],['strainer','strainer'],['cv','control valve'],['inst','DP sensor']],16);
  b+=NOTE(880,362,'end');
  return svg(900,374,'Zone branch to three CDUs with one isolated: branch 70.4 L/s, each operating CDU 35.2 L/s, strainer 15 kPa, CDU facility side 100 kPa',b);};

// ---------- 5.6A pressure profile along the critical path ----------
figs['6A']=()=>{let b='';
  // segments: [label, normal, cduIso]; pressure falls from the pump discharge (start = total head) to the suction (0)
  const segs=[['pump discharge pipework',5.9,5.9],['air separator',10,10],['free-cooling exchanger',50,50],['exchanger pipework',10.6,10.6],['evaporator',47.7,47.7],['evaporator pipework',10.6,10.6],
    ['plant header out',10.0,10.0],['main and header out',3.5,3.5],['zone branch out',9.5,12.0],['strainer',6.7,15],['CDU facility side',44.4,100],['zone branch back',9.5,12.0],['header and main back',3.5,3.5],['plant header back',10.0,10.0],['strainer, suction',15,15],['pump suction pipework',5.9,5.9]];
  const tot=k=>segs.reduce((s,x)=>s+x[k],0);
  const x0=86,x1=860,y0=20,y1=300,Hm=340,Y=p=>y1-p/Hm*(y1-y0),N=segs.length,X=i=>x0+i/N*(x1-x0);
  for(const p of [0,50,100,150,200,250,300]) b+=L([[x0,Y(p)],[x1,Y(p)]],'grey',{w:1})+T(x0-8,Y(p)+4.5,String(p),{size:12,a:'end',c:'mu'});
  const prof=k=>{let p=tot(k);const pts=[[X(0),Y(p)]];segs.forEach((s,i)=>{p-=s[k];pts.push([X(i+1),Y(p)]);});return pts;};
  b+=L(prof(2),'r',{w:2.6})+L(prof(1),'s',{w:2.6});
  // zone markers
  b+=`<rect x="${n(X(8))}" y="${y0}" width="${n(X(12)-X(8))}" height="${y1-y0}" fill="${C.amb}" opacity="0.08"/>`+T((X(8)+X(12))/2,y0+16,'zone 3 branch',{size:12,a:'middle',c:'amb',b:1});
  b+=`<rect x="${n(X(2))}" y="${y0}" width="${n(X(6)-X(2))}" height="${y1-y0}" fill="${C.mu}" opacity="0.06"/>`+T((X(2)+X(6))/2,y0+16,'plant',{size:12,a:'middle',c:'mu',b:1});
  b+=TAG(X(12)+12,Y(170),'one CDU isolated · 321.7 kPa','r','start',12.5)+TAG(X(12)+12,Y(130),'normal · 252.9 kPa','s','start',12.5);
  b+=PILL((X(8)+X(12))/2,Y(262),'DP across branch: 70.1 → 139.0 kPa',11.5);
  b+=T((x0+x1)/2,y1+22,'Along the critical path: pump → plant → main and header → zone 3 branch and CDU → back to the pump',{size:12.5,a:'middle',c:'mu'});
  b+=`<text transform="translate(28 ${(y0+y1)/2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${C.mu}">Pressure above pump suction, kPa</text>`;
  return svg(900,338,'Pressure profile along the critical circuit: 252.9 kPa in normal operation and 321.7 kPa with one CDU isolated in zone 3',b);};

// ---------- 5.7A pump curves and operating points ----------
const Qb=123.51,Hb=315.56,eb=0.85;
const pH=(q,s)=>Hb*(1.20*s*s-0.20*(q/Qb)**2);
figs['7A']=()=>{let b='';
  const x0=86,x1=830,y0=20,y1=320,Qm=200,Hm=420,X=q=>x0+q/Qm*(x1-x0),Y=h=>y1-h/Hm*(y1-y0);
  for(const h of [0,100,200,300,400]) b+=L([[x0,Y(h)],[x1,Y(h)]],'grey',{w:1})+T(x0-8,Y(h)+4.5,String(h),{size:12,a:'end',c:'mu'});
  for(const q of [0,50,100,150,200]) b+=L([[X(q),y0],[X(q),y1]],'grey',{w:1})+T(X(q),y1+18,String(q),{size:12,a:'middle',c:'mu'});
  // POR band 70-120 % BEP on the full-speed curve
  const por=[];for(let q=0.7*Qb;q<=1.2*Qb;q+=1) por.push([X(q),Y(pH(q,1))]);b+=L(por,'teal',{w:12,op:0.18});
  for(const [s,lab] of [[1,'100 % speed'],[0.905,'90.5 % speed']]){const pts=[];for(let q=0;q<=Qm;q+=2){const h=pH(q,s);if(h>0) pts.push([X(q),Y(h)]);}b+=L(pts,'eq',{w:2.4});b+=T(X(2),Y(pH(0,s))-8,lab,{size:12.5,c:'eq',b:1});}
  // system curves, per pump (3 duty pumps share the flow)
  const sysN=q=>70.1+182.75*(q/117.33)**2, sysI=q=>139.0+182.75*(q/117.33)**2, sysF=q=>252.9*(q*2/352)**2;
  [[sysN,'s','normal: 70.1 + 182.8 (Q/Qd)²'],[sysI,'r','one CDU isolated: 139.0 + 182.8 (Q/Qd)²']].forEach(([f,c,lab],i)=>{const pts=[];for(let q=0;q<=160;q+=2) pts.push([X(q),Y(f(q))]);b+=L(pts,c,{w:2.2,dash:'7 4'});b+=T(X(3),Y(f(0))+20,lab,{size:12,c,b:1});});
  const pt=(q,h,lab,c,dx,dy,a='start')=>`<circle cx="${n(X(q))}" cy="${n(Y(h))}" r="6" fill="${C[c]}" stroke="${C.w}" stroke-width="1.5"/>`+T(X(q)+dx,Y(h)+dy,lab,{size:12.5,b:1,c,a});
  b+=pt(117.33,321.7,'A','r',-10,-10,'end');
  b+=pt(117.33,252.9,'B','s',-10,20,'end');
  b+=pt(175.5,250.5,'C','amb',0,-14,'middle');
  b+=T(X(128),Y(120),['A  selection: 117.3 L/s at 321.7 kPa, full speed','B  normal: 117.3 L/s at 252.9 kPa, 90.5 % speed','C  one pump tripped: two at full speed, 142 % BEP'],{size:12.5,c:'eq',b:1})+L([[X(128),Y(66)],[X(136),Y(66)]],'teal',{w:10,op:0.25})+T(X(138),Y(66)+4,'preferred operating region, 70–120 % BEP',{size:12.5,c:'teal',b:1});
  b+=T(X(0.95*Qb),Y(pH(0.95*Qb,1))+50,'',{});
  
  b+=T((x0+x1)/2,y1+40,'Flow per pump, L/s',{size:13,a:'middle',c:'mu'});
  b+=`<text transform="translate(28 ${(y0+y1)/2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${C.mu}">Head, kPa</text>`;
  b+=T(x1,y1+40,'typical split-case curve shape · use the certified curve',{size:11.5,a:'end',c:'mu'});
  return svg(900,374,'Liquid loop pump curves at 100 and 90.5 % speed with the normal and CDU-isolated system curves: selection 117.3 L/s at 321.7 kPa',b);};

// ---------- 5.7B condenser water open circuit (elevation) ----------
figs['7B']=()=>{let b='';
  const gy=300;b+=L([[20,gy],[880,gy]],'ln',{w:1.5});T(24,gy+18,'grade');
  // basin and tower
  b+=BOX(640,120,180,150,{w:2})+T(730,146,'Cooling tower cell',{size:12.5,b:1,a:'middle'});
  b+=`<rect x="644" y="246" width="172" height="20" fill="${C.plate}"/>`+T(730,261,'basin',{size:11.5,a:'middle',c:'mu'});
  b+=`<rect x="652" y="126" width="156" height="10" fill="${C.plate}"/>`;
  // dry cooler
  b+=BOX(400,150,170,64,{w:2})+T(485,176,'Dry cooler module',{size:12.5,b:1,a:'middle'})+T(485,196,'coil ≤ 70 kPa',{size:12,a:'middle',c:'mu'});
  // chillers in plant
  b+=BOX(60,170,200,90,{f:'#eef2f5',s:'ln',w:1.2})+T(160,190,'Plant room',{size:12.5,b:1,a:'middle',c:'mu'});
  b+=BOX(84,204,150,40,{w:1.6})+T(159,229,'Chiller condenser',{size:12,b:1,a:'middle'});
  // pipes: basin -> pump -> condenser -> dry cooler -> tower top
  b+=CWL([[660,266],[660,284],[330,284]],'s')+PUMP(310,284,180,13)+CWL([[296,284],[200,284],[200,244]],'s');
  b+=CWL([[120,204],[120,110],[390,110],[390,182],[400,182]],'r')+CWL([[570,182],[600,182],[600,100],[730,100],[730,126]],'r');
  b+=FA(250,110,0,'r')+FA(665,100,0,'r')+FA(480,284,180,'s');
  b+=STRAINER(250,284)+CHECK(276,284,180);
  // static lift dimension
  b+=L([[850,256],[850,128]],'eq',{w:1.4,end:'eq'})+L([[850,128],[850,256]],'eq',{w:1.4,end:'eq'})+L([[820,256],[858,256]],'eq',{w:1})+L([[812,128],[858,128]],'eq',{w:1});
  b+=T(860,196,['static lift','5.0 m','48.8 kPa'],{size:12,b:1,c:'eq'});
  b+=PILL(330,302,'pumps 3 + 1 · 225.4 L/s each',11.5);
  b+=T(24,40,'Liquid loop condenser circuit, 676 L/s: pipework 33.1 + condenser 40.0 + dry cooler 80.0 + static lift 48.8 + tower valves 8 + strainer 15 = 224.9 kPa',{size:12.5,c:'eq',b:1});
  b+=LEG(20,338,[['cw-s','to the plant'],['cw-r','to the outdoor equipment'],['pump','pump'],['strainer','strainer'],['check','check valve']],18)+NOTE(880,338,'end');
  return svg(960,350,'Open condenser water circuit: basin, pumps, chiller condenser, dry cooler, then tower; static lift 5.0 m; head 224.9 kPa',b);};

// ---------- 5.8A part-load pump power ----------
figs['8A']=()=>{let b='';
  const F=[1,0.9,0.8,0.7,0.6,0.5,0.4,0.3,0.2];
  const S={worst:[127.2,102.7,82.3,64.3,48.6,36.5,27.6,19.0,11.8],fixed:[100,77.5,59.0,44.2,32.6,23.3,15.7,10.5,6.2],reset:[100,72.9,51.2,34.5,23.9,16.0,10.3,6.1,3.5]};
  const x0=86,x1=820,y0=20,y1=300,X=f=>x0+(f-0.2)/0.8*(x1-x0),Y=p=>y1-p/140*(y1-y0);
  for(const p of [0,20,40,60,80,100,120,140]) b+=L([[x0,Y(p)],[x1,Y(p)]],'grey',{w:1})+T(x0-8,Y(p)+4.5,String(p),{size:12,a:'end',c:'mu'});
  for(const f of [0.2,0.4,0.6,0.8,1]) b+=L([[X(f),y0],[X(f),y1]],'grey',{w:1})+T(X(f),y1+18,Math.round(f*100)+' %',{size:12,a:'middle',c:'mu'});
  const line=(k,c,lab,dy)=>{const pts=F.map((f,i)=>[X(f),Y(S[k][i])]);b+=L(pts,c,{w:2.6});pts.forEach(p=>{b+=`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="3.5" fill="${C[c]}"/>`;});b+=T(X(1)+10,Y(S[k][0])+dy,lab,{size:12.5,c,b:1});};
  line('worst','r',['setpoint fixed at','139 kPa (worst case)'],4);line('fixed','s',['per-zone setpoint','70.1 kPa'],4);line('reset','teal',['setpoint reset on','valve position'],40);
  b+=`<circle cx="${n(X(0.5))}" cy="${n(Y(30))}" r="7" fill="none" stroke="${C.amb}" stroke-width="2.4"/>`+L([[X(0.5)-40,Y(30)],[X(0.5)+40,Y(30)]],'amb',{w:2,dash:'4 3'});
  b+=L([[X(0.5),Y(30)-7],[X(0.5),Y(72)+6]],'amb',{w:1.2})+T(X(0.5),Y(72),'ASHRAE 90.1 criterion as modelled: 30 % at 50 % flow',{size:12,c:'amb',b:1,a:'middle'});
  b+=T((x0+x1)/2,y1+40,'Liquid loop flow, % of design',{size:13,a:'middle',c:'mu'});
  b+=`<text transform="translate(28 ${(y0+y1)/2}) rotate(-90)" font-size="13" text-anchor="middle" fill="${C.mu}">Pump power, % of 113.4 kW</text>`;
  return svg(1010,354,'Liquid loop pump power at part load for three control strategies; per-zone setpoint gives 23.3 % at 50 % flow, a fixed worst-case setpoint 36.5 %',b);};

// ---------- 5.9A Main A isolated ----------
figs['9A']=()=>{let b=PLAN({mainA:1,crit:1,flowArrows:1});
  b+=TAG(115,290,'head 283.1 kPa','r','middle',12.5);
  b+=T(250,384,'All flow on Main B; zone 1 becomes the critical zone. Every zone stays supplied.',{size:12.5,c:'mu'});
  b+=LEG(20,414,[['fws-s','facility water supply'],['valve','open'],['closed','closed for maintenance']],22)+NOTE(890,414,'end');
  return svg(910,426,'Main A isolated for maintenance: all flow through Main B to the east end; zone 1 is critical at 283.1 kPa',b);};

// ---------- 5.10A system overview ----------
figs['10A']=()=>{let b='';
  const bx=(x,w,title,lines)=>BOX(x,56,w,140,{f:'w',w:1.8})+T(x+w/2,80,title,{size:13,b:1,a:'middle'})+T(x+w/2,104,lines,{size:12.5,a:'middle'});
  b+=bx(20,190,'Data hall',['120 hybrid + 250 air racks','20.0 MW IT','15 CDUs, 13 fan walls']);
  b+=bx(20+190+90,210,'Facility water',['liquid 352 L/s, 18" mains','air 164.8 L/s, 12" mains','pumps 3+1 and 2+1']);
  b+=bx(20+190+90+210+90,190,'Plant',['4 × 5,500 kW liquid','3 × 3,800 kW air','exchangers N+1']);
  b+=BOX(20,226,860,40,{f:'#eef2f5',s:'ln',w:1})+T(450,251,'Heat rejected at Case B 22,625 kW · condenser water 676 + 326 L/s · dry coolers then towers, N+1 cells',{size:12.5,a:'middle',b:1});
  b+=FWS([[210,110],[300,110]],'r')+FWS([[300,140],[210,140]],'s')+FWS([[510,110],[600,110]],'r')+FWS([[600,140],[510,140]],'s');
  b+=CWL([[695,196],[695,226]],'r')+CWL([[715,226],[715,196]],'s');
  b+=T(20,32,'Design heat 21,601 kW: liquid loop 14,713 kW, air loop 6,888 kW',{size:13.5,b:1,c:'eq'});
  b+=BOX(800-14+14,56,80,140,{f:'#eef2f5',s:'ln',w:1})+T(840,90,['Annual','6,993','MWh'],{size:12.5,a:'middle',b:1})+T(840,160,['MLC','0.050'],{size:12.5,a:'middle',b:1});
  b+=LEG(20,296,[['fws-s','facility supply'],['fws-r','facility return'],['cw-s','condenser supply'],['cw-r','condenser return']],18)+NOTE(880,296,'end');
  return svg(900,308,'Verified system overview: 21,601 kW design heat, chillers 4 × 5,500 and 3 × 3,800 kW, 22,625 kW rejected at Case B',b);};

fs.mkdirSync(OUT,{recursive:true});
for(const [k,f] of Object.entries(figs)){ fs.writeFileSync(path.join(OUT,k+'.svg'),f()); }
console.log('figures:',Object.keys(figs).join(' '));
