// Step 7 deliverable drawings (Figs 7.1A–7.9A): deliverables map, P&ID excerpt and tag anatomy, plant piping single-line diagram,
// electrical path coordination, specification structure and submittal review. Same symbol set and palette as step-5.mjs / step-6.mjs.
// Run: node tools/figures/step-7.mjs, then crop: node --experimental-websocket tools/figures/fit-viewbox.mjs 14 <svgs>, and update img sizes in tools/lessons/step-7.html.
// Numbers come from Steps 3–6 (Dallas) as given in tools/lessons/step-7.html.
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
const OUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..','public','learn','data-center-cooling-roadmap','step-7-design-deliverables');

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

// ---------- Step 6/7 additions ----------
const INST2=(x,y,a,b,o={})=>`<circle cx="${n(x)}" cy="${n(y)}" r="17" fill="${C.w}" stroke="${C[o.c||'eq']}" stroke-width="1.5"/>`
  +T(x,y-1.5,a,{size:10.5,a:'middle',b:1,c:o.c||'eq'})+T(x,y+10,b,{size:9.5,a:'middle',c:'mu'});
const SIG=(pts,o={})=>L(pts,'mu',{w:1.3,dash:'5 4',end:o.end===false?undefined:'mu'});
const VFD=(x,y)=>BOX(x-20,y-10,40,20,{f:'w',w:1.4})+T(x,y+4.5,'VFD',{size:10.5,a:'middle',b:1,c:'eq'});
const CTRL=(x,y,w,h,lines,o={})=>BOX(x,y,w,h,{f:o.f||'#eef2f5',s:o.s||'eq',w:1.6,rx:3})+T(x+w/2,y+(o.ty||20),lines,{size:o.size||12.5,a:'middle',b:o.b,c:o.c||'eq'});
const ARW=(pts,c='eq',o={})=>L(pts,c,{w:o.w||1.6,end:c,dash:o.dash});
const EQB=(x,y,w,h,lines,o={})=>BOX(x,y,w,h,{f:o.f||'w',s:o.s||'eq',w:1.6,rx:3})+lines.map((s,i)=>T(x+w/2,y+(o.ty||19)+i*16,s,{size:i?12:13,a:'middle',b:i?0:1,c:i?'mu':(o.c||'eq')})).join('');

// Fig 7.1A — deliverables map
figs['1A']=()=>{let b='';const W=960;
  b+=T(20,26,'Design steps',{size:13,b:1,c:'mu'})+T(300,26,'Deliverables',{size:13,b:1,c:'mu'})+T(720,26,'Issue and verification',{size:13,b:1,c:'mu'});
  const st=[['Step 1','Basis of design'],['Step 2','Air distribution'],['Step 3','Liquid cooling'],['Step 4','Plant and heat rejection'],['Step 5','Calculations and schedules'],['Step 6','Controls and monitoring']];
  st.forEach(([a,c],i)=>{const y=42+i*62;b+=EQB(20,y,220,48,[a,c],{ty:19});b+=L([[240,y+24],[262,y+24]],'eq',{w:1.4});});
  b+=L([[262,66],[262,376]],'eq',{w:1.4})+ARW([[262,224],[296,224]]);
  const dl=[['7.2','Basis of design report','Steps 1–6'],['7.3','P&IDs','Steps 3–6'],['7.4','Layouts and single-line diagrams','Steps 2–6'],['7.5','Equipment schedules','Steps 2–5'],['7.6','Technical specifications','Steps 2–6'],['7.7','Coordinated layouts and CFD report','Steps 2, 5'],['7.8','Sequence and cause-and-effect matrix','Step 6']];
  dl.forEach(([nn,t,s],i)=>{const y=42+i*52;b+=BOX(300,y,340,42,{f:'w',w:1.6,rx:3})+T(312,y+26,nn,{size:13,b:1,c:'s'})+T(346,y+26,t,{size:13,b:1,c:'eq'})+T(628,y+26,s,{size:11.5,a:'end',c:'mu'});
    b+=L([[640,y+21],[662,y+21]],'eq',{w:1.4});});
  b+=L([[662,63],[662,375]],'eq',{w:1.4})+ARW([[662,118],[716,118]]);
  b+=EQB(720,42,220,152,['Issued for construction','drawings and schedules','specifications','sequence of operation','basis of design report'],{ty:30,f:'#eef2f5'});
  b+=ARW([[830,194],[830,228]])+EQB(720,232,220,56,['7.9 Submittal review','certified data against the design'],{ty:22});
  b+=ARW([[830,288],[830,322]])+EQB(720,326,220,56,['Commissioning','functional tests, Step 6.10'],{ty:22});
  b+=L([[720,272],[668,272]],'amb',{w:1.6,dash:'6 4',end:'amb'})+T(694,262,'deviation',{size:10.5,a:'middle',c:'amb'});
  b+=T(20,420,'Gate before issue: the vendor submittals must match the design (roadmap, Step 7).',{size:12,c:'mu'});
  return svg(W,432,'Design deliverables map: Steps 1 to 6 feed seven deliverables, issued as one construction package, then checked through submittal review and commissioning, with deviations fed back to the design',b);};

// Fig 7.3A — P&ID excerpt, liquid loop plant train
figs['3A']=()=>{let b='';const W=990;
  // return main from zones (top, right to left)
  b+=FWS([[975,90],[250,90],[250,150]],'r');b+=FA(700,90,180,'r')+FA(250,128,90,'r');
  b+=T(975,72,['from zones, return 40 °C'],{size:12.5,a:'end',c:'r',b:1})+PILL(820,90,'NPS18-FWR-L-001',11.5,'r');
  b+=INST(560,58,'TT')+T(560,38,'101',{size:11,a:'middle',c:'mu'})+L([[560,72],[560,90]],'mu',{w:1.2});
  b+=CV(250,120,1)+T(270,124,'MV 111 · FL',{size:11.5,b:1,c:'amb'});
  // exchanger with condenser stubs on the left
  b+=HX(215,150,70,110)+T(262,282,'HX-L-01',{size:12.5,b:1})+T(262,298,'typical of 4',{size:11,c:'mu'});
  b+=CWL([[215,172],[120,172]],'s',{end:undefined})+FA(160,172,0,'s')+CWL([[120,238],[215,238]],'r')+FA(170,238,180,'r');
  b+=T(30,160,['condenser water,','liquid circuit'],{size:12,c:'mu'});
  // to chiller
  b+=FWS([[250,260],[250,330],[380,330]],'s');b+=FA(320,330,0,'s');
  b+=INST(330,300,'TT')+T(330,280,'102',{size:11,a:'middle',c:'mu'})+L([[330,314],[330,330]],'mu',{w:1.2});
  // evaporator bypass
  b+=FWS([[380,330],[380,210],[650,210],[650,330]],'s');b+=CV(515,210)+T(515,184,'TV 105 · FL',{size:11.5,a:'middle',b:1,c:'amb'})+FA(590,210,0,'s');
  b+=T(515,236,'evaporator bypass',{size:11.5,a:'middle',c:'mu'});
  // chiller branch
  b+=FWS([[380,330],[490,330]],'s')+CV(420,330)+T(420,362,'MV 112 · FL',{size:11.5,a:'middle',b:1,c:'amb'});
  b+=INST(458,300,'FT')+T(458,280,'103',{size:11,a:'middle',c:'mu'})+L([[458,314],[458,330]],'mu',{w:1.2});
  b+=BOX(490,308,100,44,{f:'plate',w:1.8})+T(540,335,'CH-L-01',{size:12.5,a:'middle',b:1})+T(540,370,['evaporator,','typical of 4'],{size:11,a:'middle',c:'mu'});
  b+=FWS([[590,330],[760,330],[760,420]],'s');b+=INST(615,300,'TT')+T(615,280,'104',{size:11,a:'middle',c:'mu'})+L([[615,314],[615,330]],'mu',{w:1.2});
  b+=INST(720,300,'TT')+T(720,280,'106',{size:11,a:'middle',c:'mu'})+L([[720,314],[720,330]],'mu',{w:1.2});
  // pump train
  b+=FWS([[760,420],[975,420]],'s');b+=STRAINER(782,420)+PUMP(815,420,0,13)+VFD(815,388)+CHECK(848,420)+VALVE(874,420);
  b+=T(815,456,['P-L-01','typical of 4'],{size:11.5,a:'middle',b:0,c:'mu'});b+=FA(950,420,0,'s');
  b+=T(975,474,'to zones, 30 °C',{size:12.5,a:'end',c:'s',b:1})+PILL(935,446,'NPS18-FWS-L-002',11.5,'s');
  // minimum-flow bypass
  b+=FWS([[892,420],[892,90]],'s',{dash:'5 4'});b+=CV(892,250,1)+T(880,254,'FV 107 · FC',{size:11.5,a:'end',b:1,c:'amb'});
  b+=INST(857,330,'FT')+T(857,310,'108',{size:11,a:'middle',c:'mu'})+L([[871,330],[892,330]],'mu',{w:1.2});
  b+=T(880,200,['minimum-flow','bypass'],{size:11.5,a:'end',c:'mu'});
  b+=LEG(30,498,[['fws-s','facility water supply'],['fws-r','return'],['cw-s','condenser water'],['cv','actuated valve'],['valve','manual valve'],['check','check valve']],16);
  b+=T(30,526,'Fail positions (ISA-5.1): FO fail open · FC fail closed · FL fail in last position',{size:12.5,c:'amb',b:1});
  b+=NOTE(960,526,'end');
  return svg(W,536,'P&ID excerpt of one liquid loop plant train: return main with temperature transmitter, exchanger isolation valve, plate exchanger, evaporator bypass with control valve, chiller evaporator with isolation valve and flow transmitter, plant supply temperature, pump with strainer, VFD, check and isolation valves, and the minimum-flow bypass, each actuated valve marked with its fail position',b);};

// Fig 7.3B — tag anatomy
figs['3B']=()=>{let b='';const W=560;
  const rows=[
   ['PDT 305',['P — measured variable: pressure','D — modifier: differential','T — function: transmitter','305 — loop: 3 = liquid loop zones, 05 = zone 5'],'Instrument (ISA-5.1)'],
   ['CH-L-02',['CH — equipment type: chiller','L — system: liquid loop (A air, C condenser)','02 — number within the system'],'Equipment (project rule)'],
   ['NPS18-FWS-L-002',['NPS18 — nominal pipe size','FWS — service: facility water supply','L — system · 002 — line number'],'Line (project rule)']];
  let y=20;
  rows.forEach(([tag,lines,kind])=>{const h=lines.length*20+28;
    b+=T(20,y+12,kind,{size:12,b:1,c:'mu'});
    b+=BOX(20,y+22,190,h-14,{f:'w',w:1.6,rx:3})+T(115,y+22+(h-14)/2+6,tag,{size:16,a:'middle',b:1,c:'s'});
    lines.forEach((s,i)=>{b+=T(230,y+40+i*20,s,{size:12.5});});
    y+=h+26;});
  return svg(W,y,'Tag anatomy: an ISA-5.1 instrument tag (PDT 305), a project equipment tag (CH-L-02) and a project line number (NPS18-FWS-L-002), each broken into its parts',b);};

// Fig 7.4A — plant piping single-line diagram
figs['4A']=()=>{let b='';const W=990,bw=158,xs=[30,222,414,606,798];
  const chain=(y,title,boxes,sup,ret,c1,c2,open)=>{let o=T(30,y,title,{size:13.5,b:1,c:'eq'});
    boxes.forEach((bx,i)=>{o+=EQB(xs[i],y+16,i===4?172:bx[3]||bw,76,bx.slice(0,3),{ty:22});});
    for(let i=0;i<4;i++){const x1=xs[i]+bw,x2=xs[i+1];o+=(sup==='cw'?CWL:FWS)([[x1,y+42],[x2-2,y+42]],c1)+FA(x2-8,y+42,0,c1);}
    if(open){o+=T(xs[4]+86,y+110,open,{size:11.5,a:'middle',c:'mu'});return o;}
    o+=(sup==='cw'?CWL:FWS)([[xs[4]+172,y+70],[xs[4]+184,y+70],[xs[4]+184,y+112],[18,y+112],[18,y+70],[xs[0],y+70]],c2)+FA(700,y+112,180,c2)+FA(24,y+70,0,c2);
    o+=T(500,y+106,ret,{size:11.5,a:'middle',c:c2});return o;};
  b+=chain(26,'Liquid loop · 30 / 40 °C · 14,713 kW · 352.0 L/s',[
    ['HX-L-01…04','plate exchangers 3 + 1','5,000 kW each'],['CH-L-01…04','chillers 3 + 1','5,500 kW each'],['P-L-01…04','pumps 3 + 1, VFD','117.3 L/s · 321.7 kPa'],
    ['Main A and Main B','NPS 18 each','ring header'],['Zones 1–5','CDU-Z1-A … CDU-Z5-C','15 × 1,600 kW']],'fws','return 40 °C, NPS 18','s','r');
  b+=chain(176,'Air loop · 20 / 30 °C · 6,888 kW · 164.8 L/s',[
    ['HX-A-01…03','plate exchangers 2 + 1','3,500 kW each'],['CH-A-01…03','chillers 2 + 1','3,800 kW each'],['P-A-01…03','pumps 2 + 1, VFD','82.4 L/s · 317.3 kPa'],
    ['Main A and Main B','NPS 12 each','ring header'],['FWU-01…13, CRAH','fan walls 12 + 1','CRAHs 2 × (4 + 1)']],'fws','return 30 °C, NPS 12','s','r');
  b+=chain(326,'Condenser water, liquid loop circuit (open) · 676.1 L/s · NPS 30 mains',[
    ['CT-L basin','cooling towers N + 1','15.7 MW, 26.6 °C wb'],['PC-L-01…04','pumps 3 + 1, VFD','225.4 L/s · 224.9 kPa'],['HX-L and CH-L','exchangers, then','chiller condensers'],
    ['DC-L','dry coolers N + 1','coil ≤ 70 kPa'],['CT-L distribution','to the tower fill','static lift ≤ 5.0 m']],'cw','','s','r','water falls through the fill to the basin');
  b+=T(30,484,'Air loop circuit, same arrangement: CT-A (7.6 MW) · PC-A-01…03, 2 + 1, 163.1 L/s at 269.5 kPa · HX-A and CH-A · DC-A · NPS 18 mains.',{size:12.5,c:'mu'});
  b+=LEG(30,512,[['fws-s','facility water supply'],['fws-r','facility water return'],['cw-s','condenser water, cooler'],['cw-r','warmer']],16);
  b+=NOTE(970,512,'end');
  return svg(W,524,'Plant piping single-line diagram: liquid loop exchangers, chillers, pumps, mains and five CDU zones; air loop exchangers, chillers, pumps, mains, fan walls and CRAHs; the open condenser water circuit through tower basin, pumps, exchangers and condensers, dry coolers and tower distribution; with tags, quantities, duties and main sizes',b);};

// Fig 7.4B — electrical path coordination for one CDU zone
figs['4B']=()=>{let b='';const W=560;
  const panel=(y0,title,ats)=>{let o=T(20,y0,title,{size:13.5,b:1,c:'eq'});
    const ya=y0+26,yb=y0+48;
    o+=L([[40,ya],[530,ya]],'ln',{w:3,dash:'8 5'})+T(530,ya-7,'path A · out for maintenance',{size:11.5,a:'end',c:'mu'});
    o+=L([[40,yb],[530,yb]],'eq',{w:3})+T(530,yb+17,'path B',{size:11.5,a:'end',c:'eq',b:1});
    const xs=[60,215,370];const feeds=['A','B','A'];
    xs.forEach((x,i)=>{const cx=x+60;let on;
      if(!ats){on=feeds[i]==='B';o+=L([[cx,feeds[i]==='A'?ya:yb],[cx,y0+96]],on?'eq':'ln',{w:1.8,dash:on?undefined:'5 4'});
        o+=EQB(x,y0+96,120,46,['CDU-Z1-'+'ABC'[i],'feed '+feeds[i]],{ty:19,f:on?'w':'grey',c:on?'eq':'mu'});}
      else{o+=L([[cx-10,ya],[cx-10,y0+88]],'ln',{w:1.8,dash:'5 4'})+L([[cx+10,yb],[cx+10,y0+88]],'eq',{w:1.8});
        o+=BOX(cx-24,y0+88,48,22,{f:'w',w:1.4,rx:2})+T(cx,y0+103,'ATS',{size:10.5,a:'middle',b:1})+L([[cx,y0+110],[cx,y0+124]],'eq',{w:1.8});
        o+=EQB(x,y0+124,120,46,['CDU-Z1-'+'ABC'[i],'A and B'],{ty:19});}});
    return o;};
  b+=panel(24,'Alternating single feeds',false);
  b+=T(20,196,'1 CDU running: 1,600 kW available, 2,916 kW needed',{size:13,b:1,c:'r'});
  b+=panel(238,'Each CDU through a transfer switch',true);
  b+=T(20,438,'3 CDUs running: 4,800 kW available, 2,916 kW needed',{size:13,b:1,c:'teal'});
  return svg(W,450,'Electrical path coordination for one CDU zone: with alternating single feeds, path A out leaves one CDU at 1,600 kW against 2,916 kW needed; with a transfer switch on each CDU, all three keep running',b);};

// Fig 7.6A — specification section structure
figs['6A']=()=>{let b='';const W=560;
  const parts=[['Part 1 · General','scope, references, submittals,','quality assurance, warranty'],['Part 2 · Products','performance, manufacturers,','materials, factory tests'],['Part 3 · Execution','installation, field tests, start-up,','commissioning, training']];
  parts.forEach((p,i)=>{const y=20+i*100;b+=BOX(20,y,300,80,{f:i===1?'#eef2f5':'w',w:1.6,rx:3})+T(36,y+26,p[0],{size:14,b:1,c:'eq'})+T(36,y+48,p[1],{size:12.5,c:'mu'})+T(36,y+65,p[2],{size:12.5,c:'mu'});});
  const ins=[[60,['Owner standards,','approved manufacturers']],[160,['Equipment schedule','and calculations (7.5)']],[260,['Sequence and','functional tests (6.10)']]];
  ins.forEach(([y,l])=>{b+=BOX(370,y-22,170,48,{f:'w',s:'ln',w:1.2,rx:3})+T(455,y-3,l,{size:12,a:'middle',c:'eq'});b+=ARW([[370,y+2],[324,y+2]],'mu');});
  return svg(W,320,'Specification section structure: Part 1 General, Part 2 Products and Part 3 Execution, with owner standards, the equipment schedule and the commissioning tests as inputs',b);};

// Fig 7.9A — submittal review loop
figs['9A']=()=>{let b='';const W=560;
  b+=EQB(20,16,280,46,['Submittal received','certified data, curves, drawings'],{ty:19});
  b+=ARW([[160,62],[160,84]])+EQB(20,86,280,46,['Compare with the design','schedule, specification, calculations'],{ty:19});
  b+=ARW([[160,132],[160,152]]);
  b+=`<path d="M160 154L250 194L160 234L70 194Z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6"/>`+T(160,190,'Within the',{size:13,a:'middle',b:1})+T(160,206,'design values?',{size:13,a:'middle',b:1});
  b+=ARW([[250,194],[320,194]])+T(284,186,'yes',{size:11.5,a:'middle',c:'teal',b:1});
  b+=EQB(322,160,220,68,['Approve','replace the allowance','with the certified value'],{ty:22});
  b+=ARW([[160,234],[160,258]])+T(172,250,'no',{size:11.5,c:'r',b:1});
  b+=EQB(20,260,280,46,['Recalculate','Step 5.5–5.8 and Step 6 limits'],{ty:19});
  b+=ARW([[160,306],[160,328]])+EQB(20,330,280,46,['Accept with a design change,','or reject and resubmit'],{ty:19,f:'w'});
  b+=ARW([[432,228],[432,258]])+ARW([[300,353],[432,353],[432,318]]);
  b+=EQB(322,260,220,56,['Update the record','BoD, schedules, sequence'],{ty:21});
  b+=L([[20,365],[6,365],[6,39],[18,39]],'amb',{w:1.5,dash:'6 4',end:'amb'})+'<text transform="translate(16 200) rotate(-90)" font-size="10.5" text-anchor="middle" fill="'+C.amb+'">resubmit</text>';
  return svg(W,388,'Submittal review loop: compare the submittal with the design; approve and replace the allowance, or recalculate and accept with a design change or reject for resubmission; update the basis of design, schedules and sequence',b);};

fs.mkdirSync(OUT,{recursive:true});
for(const [k,f] of Object.entries(figs)){ fs.writeFileSync(path.join(OUT,k+'.svg'),f()); }
console.log('figures:',Object.keys(figs).join(' '));
