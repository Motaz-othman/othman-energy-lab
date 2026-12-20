// Step 6 control drawings and charts (Figs 6.1A–6.10A): architecture, instrumented circuits, set points, DP control, pump staging,
// chiller train, heat rejection modes, CDU controls, load step and plant modes. Same symbol set and palette as step-5.mjs.
// Run: node tools/figures/step-6.mjs, then crop: node --experimental-websocket tools/figures/fit-viewbox.mjs 14 <svgs>, and update img sizes in tools/lessons/step-6.html.
// Numbers come from Steps 3–5 (Dallas): set points, flows, pump curve, staging points and transport times given in tools/lessons/step-6.html.
// Conventions: facility water = dashed, condenser water = solid, TCS = teal; blue = cooler supply, red = warmer return; thin dashed grey = control signal.
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
const OUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..','public','learn','data-center-cooling-roadmap','step-6-controls-monitoring');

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

// ---------- Step 6 additions ----------
const INST2=(x,y,a,b,o={})=>`<circle cx="${n(x)}" cy="${n(y)}" r="17" fill="${C.w}" stroke="${C[o.c||'eq']}" stroke-width="1.5"/>`
  +T(x,y-1.5,a,{size:10.5,a:'middle',b:1,c:o.c||'eq'})+T(x,y+10,b,{size:9.5,a:'middle',c:'mu'});
const SIG=(pts,o={})=>L(pts,'mu',{w:1.3,dash:'5 4',end:o.end===false?undefined:'mu'});
const VFD=(x,y)=>BOX(x-20,y-10,40,20,{f:'w',w:1.4})+T(x,y+4.5,'VFD',{size:10.5,a:'middle',b:1,c:'eq'});
const CTRL=(x,y,w,h,lines,o={})=>BOX(x,y,w,h,{f:o.f||'#eef2f5',s:o.s||'eq',w:1.6,rx:3})+T(x+w/2,y+(o.ty||20),lines,{size:o.size||12.5,a:'middle',b:o.b,c:o.c||'eq'});
const OUTSET=s=>s; // placeholder for symmetry
// pump curve model (Step 5)
const Qd=352.0,Hd=252.85,Hs=70.1,Qb=123.51,Hb=315.56,em=0.954*0.97;
const spd=(q,H)=>Math.sqrt((H+0.20*Hb*(q/Qb)**2)/(1.20*Hb));
const prun=(f,hs,nP)=>{const Q=Qd*f,H=hs+(Hd-hs)*f*f,q=Q/nP,N=spd(q,H),x=q/(Qb*N),eta=0.85*Math.max(0.05,2*x-x*x);return {N,x,P:Q/1000*H/eta/em};};

// Fig 6.1A — control architecture
figs['1A']=()=>{let b='';const W=960;
  const lay=[[40,'Supervisory'],[150,'Plant and hall control'],[262,'Equipment controllers'],[372,'Field devices']];
  for(const [y,t] of lay){b+=T(24,y+30,t,{size:13,b:1,c:'mu'});}
  b+=BOX(180,28,W-200,86,{f:'#eef2f5',s:'ln',w:1})+BOX(180,138,W-200,90,{f:'#eef2f5',s:'ln',w:1})+BOX(180,250,W-200,92,{f:'#eef2f5',s:'ln',w:1})+BOX(180,362,W-200,58,{f:'#eef2f5',s:'ln',w:1});
  b+=CTRL(196,40,236,62,['BMS servers and workstations','redundant · trends · alarms'],{f:'w',ty:26});
  b+=CTRL(462,40,220,62,['DCIM','IT load, rack power, inlet temperatures'],{f:'w',ty:26,size:12});
  b+=CTRL(712,40,228,62,['EPMS','UPS, switchgear and generator status'],{f:'w',ty:26,size:12});
  b+=L([[432,71],[462,71]],'mu',{w:1.4})+T(447,62,'data',{size:10.5,a:'middle',c:'mu'});
  b+=CTRL(196,150,360,66,['Plant controllers A / B (redundant)','liquid and air loop sequences: pumps, chillers,','exchangers, heat rejection, operating modes'],{f:'w',ty:20,size:12});
  b+=CTRL(586,150,354,66,['Hall controllers','fan wall and CRAH groups: supply air','temperature and containment pressure'],{f:'w',ty:20,size:12});
  const eq=[['Chiller panels','4 liquid + 3 air'],['Pump VFDs','14: FWS and CW'],['Heat rejection','dry coolers, towers'],['CDU controllers','15, group per zone'],['Fan wall and CRAH','13 + 10 units']];
  eq.forEach(([a,c],i)=>{const x=196+i*150;b+=CTRL(x,264,138,62,[a,c],{f:'w',ty:28,size:12});});
  b+=CTRL(196,372,744,38,['Sensors TT · PT · DPT · FT · outdoor dry-bulb and wet-bulb · valve actuators with position feedback · leak detection'],{f:'w',ty:24,size:12});
  // links
  for(const x of [314,763]) b+=L([[x,102],[x,150]],'eq',{w:1.6});
  b+=PILL(400,127,'BACnet/IP, redundant network',11,'mu');
  for(let i=0;i<5;i++){const x=265+i*150;b+=L([[x,216],[x,264]],'eq',{w:1.6});}
  b+=PILL(560,240,'hardwired interlocks and analogue I/O, plus BACnet or Modbus TCP data',11,'mu');
  for(let i=0;i<5;i++){const x=265+i*150;b+=L([[x,326],[x,372]],'eq',{w:1.6});}
  b+=PILL(560,350,'hardwired I/O, local to each controller',11,'mu');
  b+=NOTE(940,438,'end');
  return svg(W,448,'Control architecture: BMS, DCIM and EPMS at the supervisory level; redundant plant controllers and hall controllers; chiller, VFD, heat rejection, CDU and fan wall controllers; field sensors and actuators',b);};

// Fig 6.2A — liquid loop instrumented circuit
figs['2A']=()=>{let b='';const yR=70,yP=230,yS=380;
  // return from zones to plant
  b+=FWS([[930,yR],[60,yR],[60,yP]],'r');FA;
  b+=FA(500,yR,180,'r');
  // HX
  b+=FWS([[60,yP],[110,yP]],'r')+HX(110,yP-30,90,60)+T(155,yP-56,['PHE-L1–4','3 + 1'],{size:11.5,a:'middle',b:1});
  b+=CWL([[130,yP+30],[130,yP+58]],'s')+CWL([[180,yP+58],[180,yP+30]],'r')+T(155,yP+76,'condenser water',{size:10.5,a:'middle',c:'mu'});
  b+=FWS([[200,yP],[310,yP]],'r');
  b+=INST2(228,yP+44,'TT','2')+L([[228,yP+27],[228,yP+2]],'eq',{w:1});
  b+=INST2(84,yP-56,'TT','1')+L([[67,yP-56],[61,yP-56]],'eq',{w:1});
  // evaporator bypass
  b+=FWS([[250,yP],[250,yP-62],[480,yP-62],[480,yP]],'r',{w:3});
  b+=CV(365,yP-62)+T(300,yP-72,'evaporator bypass',{size:11,a:'middle',c:'mu'});
  b+=INST2(282,yP+44,'FT','3')+L([[282,yP+27],[282,yP+2]],'eq',{w:1});
  b+=BOX(310,yP-28,120,56,{f:'w'})+T(370,yP-6,'CH-L1–4',{size:12,a:'middle',b:1})+T(370,yP+12,'evaporators, 3 + 1',{size:11,a:'middle',c:'mu'});
  b+=FWS([[430,yP],[480,yP]],'s')+FWS([[480,yP],[600,yP]],'s');
  b+=INST2(455,yP+44,'TT','4')+L([[455,yP+27],[455,yP+2]],'eq',{w:1});
  b+=INST2(505,yP-44,'TT','5')+L([[505,yP-27],[505,yP-2]],'eq',{w:1})+T(527,yP-56,'plant supply',{size:10.5,c:'mu'});
  b+=STRAINER(522,yP)+PUMP(555,yP)+VFD(555,yP+40)+L([[555,yP+14],[555,yP+30]],'eq',{w:1})+T(555,yP-22,'P-L1–4',{size:11,a:'middle',b:1});
  // min flow bypass
  b+=FWS([[620,yP],[620,yR]],'s',{w:3})+CV(620,150,1)+T(632,128,['minimum-flow','bypass'],{size:11,c:'mu'});
  b+=FWS([[600,yP],[660,yP],[660,yS],[930,yS]],'s');b+=FA(800,yS,0,'s');
  b+=INST2(690,yS-42,'FT','6')+L([[690,yS-25],[690,yS-2]],'eq',{w:1})+T(690,yS+20,'loop flow',{size:10.5,a:'middle',c:'mu'});
  // zones
  const zx=[740,790,840,890,930-10];
  [740,790,840,890].forEach((x,i)=>{});
  for(let i=0;i<5;i++){const x=730+i*48;b+=FWS([[x,yS],[x,262]],'s',{w:2.6})+FWS([[x,198],[x,yR]],'r',{w:2.6});
    b+=BOX(x-18,198,36,64,{f:'w',w:1.4})+T(x,226,'Z'+(i+1),{size:11,a:'middle',b:1})+T(x,242,'3 CDU',{size:9.5,a:'middle',c:'mu'});
    b+=INST2(x,312,'DPT',String(i+1),{c:i===2?'amb':'eq'});}
  b+=PILL(826,178,'CDU valves hold TCS supply 35 °C',10.5,'mu');
  b+=T(826,52,'Mains A and B feed both ends of the header (Fig. 5.3B)',{size:10.5,a:'middle',c:'mu'});
  // signals
  b+=SIG([[826,329],[826,430],[555,430],[555,yP+52]]);
  b+=T(690,446,'lowest margin of DPT 1–5 to its set point → common speed of the running pumps',{size:11,c:'mu',a:'middle'});
  b+=SIG([[282,yP+61],[282,yP+92],[342,yP+92],[342,yP-48],[358,yP-56]]);
  b+=T(300,yP+108,'evaporator flow ≤ rated, ≥ manufacturer minimum',{size:10.5,c:'mu'});
  b+=SIG([[505,yP-61],[505,yP-118],[400,yP-118],[400,yP-30]]);
  b+=T(452,yP-126,'chiller leaving set point so the mix is 30 °C',{size:10.5,c:'mu',a:'middle'});
  b+=LEG(20,476,[['fws-s','facility supply'],['fws-r','facility return'],['cv','control valve'],['strainer','strainer'],['pump','pump']],16)+SIG([[640,476],[676,476]],{end:false})+T(682,481,'control signal',{size:12.5,c:'mu'})+NOTE(950,476,'end');
  return svg(960,490,'Liquid loop with instruments: loop return, exchanger leaving, evaporator flow, chiller leaving and plant supply temperatures; evaporator bypass; pumps with VFDs; minimum-flow bypass; loop flow; differential pressure at each of five zone branches',b);};

// Fig 6.3A — set point ladder
figs['3A']=()=>{let b='';const Y=t=>360-(t-10)*6;const x1=150,x2=360;
  for(let t=10;t<=60;t+=10){b+=L([[60,Y(t)],[520,Y(t)]],'grey',{w:1})+T(52,Y(t)+4,t+' °C',{size:11.5,a:'end',c:'mu'});}
  b+=L([[60,Y(15)],[520,Y(15)]],'amb',{w:1.6,dash:'6 4'})+T(518,Y(15)-6,'room dew point ceiling 15 °C',{size:11.5,a:'end',c:'amb',b:1});
  const bar=(x,t0,t1)=>`<rect x="${x-7}" y="${n(Y(t1))}" width="14" height="${n(Y(t0)-Y(t1))}" fill="url(#g${x})"/>`+`<defs><linearGradient id="g${x}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${C.s}"/><stop offset="1" stop-color="${C.r}"/></linearGradient></defs>`;
  b+=bar(x1,20,30)+bar(x2,30,54.6);
  const tick=(x,t,s,c='eq')=>L([[x-11,Y(t)],[x+11,Y(t)]],c,{w:2})+T(x+18,Y(t)+4,s,{size:12,c});
  b+=tick(x1,20,'air loop supply 20')+tick(x1,24,'supply air 24.0 (fan wall)')+tick(x1,30,'air loop return 30','r');
  b+=tick(x2,30,'liquid loop supply 30')+tick(x2,35,'TCS supply 35 (CDU)')+tick(x2,40,'liquid loop return 40','r')+tick(x2,54.6,'TCS return 54.6 at full load','r');
  b+=T(x1,378,'Air path',{size:12.5,a:'middle',b:1})+T(x2,378,'Liquid path',{size:12.5,a:'middle',b:1});
  return svg(540,390,'Design set points: air loop 20 / 30 °C with 24.0 °C supply air; liquid loop 30 / 40 °C; TCS 35 °C supply and 54.6 °C return at full load; room dew point ceiling 15 °C',b);};

// Fig 6.4A — DP control loop
figs['4A']=()=>{let b='';
  for(let i=0;i<5;i++){const y=40+i*44;b+=INST2(52,y,'DPT',String(i+1),{c:i===2?'amb':'eq'})+L([[69,y],[120,y]],'mu',{w:1.3,dash:'5 4'});
    b+=BOX(120,y-15,150,30,{f:'w',w:1.3})+T(195,y+4.5,i===2?'Z3: 139.0 if a CDU is off':'Z'+(i+1)+': 70.1 kPa',{size:11,a:'middle',c:i===2?'amb':'eq'});
    b+=SIG([[270,y],[318,y],[330,150]],{end:false});}
  b+=CTRL(330,118,150,64,['Lowest margin','DP − set point'],{ty:28,b:1});
  b+=SIG([[480,150],[520,150]]);
  b+=CTRL(520,118,118,64,['PID','speed command'],{ty:28,b:1});
  b+=SIG([[638,150],[676,150]]);
  for(let i=0;i<3;i++){const y=104+i*46;b+=VFD(700,y)+L([[720,y],[742,y]],'eq',{w:1})+PUMP(756,y);}
  b+=SIG([[676,104],[676,196]],{end:false});
  b+=T(756,248,'running pumps, same speed',{size:11,a:'middle',c:'mu'});
  b+=CTRL(820,104,124,92,['Staging','pump count from','loop flow (Fig. 6.5A)'],{ty:24,size:11.5});
  b+=SIG([[820,150],[778,150]]);
  b+=CTRL(330,236,308,58,['Trim and respond (per zone)','CDU valve requests lower or raise each set point'],{ty:24,size:11.5});
  b+=SIG([[330,265],[290,265],[290,236]]);
  b+=T(52,272,['DP across','each zone branch'],{size:11,a:'middle',c:'mu'});
  b+=NOTE(944,330,'end');
  return svg(960,340,'Differential pressure control: five zone DP transmitters, each compared with its own set point (70.1 kPa, or 139.0 kPa with a CDU isolated); the lowest margin drives one PID speed command to the running pumps; staging sets the pump count; trim and respond adjusts each set point from CDU valve requests',b);};

// Fig 6.5A — pump staging map
figs['5A']=()=>{let b='';const X=f=>70+(f-0.1)/0.9*470,Y=x=>300-(x-0.4)/1.6*260;
  b+=`<rect x="${X(0.1)}" y="${n(Y(1.2))}" width="${n(X(1)-X(0.1))}" height="${n(Y(0.7)-Y(1.2))}" fill="#e6f0e9"/>`+T(X(1)-6,Y(0.7)-7,'preferred operating region 70–120 % of BEP',{size:11,a:'end',c:'teal'});
  for(let v=0.4;v<=2.0001;v+=0.2){b+=L([[X(0.1),Y(v)],[X(1),Y(v)]],'grey',{w:0.8})+T(X(0.1)-6,Y(v)+4,Math.round(v*100)+' %',{size:11,a:'end',c:'mu'});}
  for(let f=0.1;f<=1.0001;f+=0.1){b+=T(X(f),318,Math.round(f*100)+' %',{size:11,a:'middle',c:'mu'});}
  b+=T(305,340,'Liquid loop flow, % of 352.0 L/s',{size:12,a:'middle',c:'mu'});
  b+=`<text transform="translate(20 170) rotate(-90)" font-size="12" text-anchor="middle" fill="${C.mu}">Flow per pump, % of BEP</text>`;
  const col={1:'mu',2:'s',3:'r'},sel={1:[0.1,0.22],2:[0.22,0.527],3:[0.527,1]};
  for(const np of [1,2,3]){let pts=[],hi=[];for(let f=0.1;f<=1.0001;f+=0.005){const r=prun(f,Hs,np);if(r.N>1||r.x>2.0||r.x<0.4) continue;pts.push([X(f),Y(r.x)]);if(f>=sel[np][0]-1e-9&&f<=sel[np][1]+1e-9) hi.push([X(f),Y(r.x)]);}
    b+=L(pts,col[np],{w:1.4,op:0.6})+L(hi,col[np],{w:4});}
  b+=T(X(0.16),Y(1.62),'1 pump',{size:12,b:1,c:'mu'})+T(X(0.42),Y(1.36),'2 pumps',{size:12,b:1,c:'s'})+T(X(0.72),Y(0.86),'3 pumps',{size:12,b:1,c:'r'});
  for(const [f,s] of [[0.22,'22 %'],[0.527,'52.7 %']]){b+=L([[X(f),Y(2.0)],[X(f),Y(0.4)]],'amb',{w:1.4,dash:'5 4'})+T(X(f)+4,Y(1.95),'stage at '+s,{size:11.5,c:'amb',b:1});}
  b+=T(X(0.1),Y(2.0)-10,'DP set point 70.1 kPa per zone · thick line = pumps running',{size:11.5,c:'mu'});
  return svg(560,350,'Pump staging map: flow per pump as a percentage of BEP against loop flow for one, two and three pumps; stage between one and two pumps at 22 % flow (operating-region limit) and between two and three at 52.7 % (equal power)',b);};

// Fig 6.6A — chiller train at Case B
figs['6A']=()=>{let b='';const yT=60,yB=300;
  b+=FWS([[20,180],[70,180]],'r')+HX(70,150,70,60)+T(105,138,'PHE',{size:11.5,a:'middle',b:1});
  b+=FWS([[140,180],[190,180]],'r');
  b+=PILL(45,160,'40.0 °C')+PILL(165,160,'33.7 °C');
  // headers
  b+=FWS([[190,yT],[190,yB]],'r',{w:3})+FWS([[450,yT],[450,yB]],'s',{w:3});
  const ch=[['CH-L1','running · 131.6 L/s',0],['CH-L2','running · 131.6 L/s',0],['CH-L3','off · standby',1],['CH-L4','off · lead/lag rotation',1]];
  ch.forEach(([t,s,off],i)=>{const y=yT+20+i*60;b+=FWS([[190,y],[262,y]],off?'ln':'r',{w:2.4})+(off?VALVE(226,y,{closed:1}):VALVE(226,y))
    +BOX(262,y-18,110,36,{f:off?'#eef2f5':'w',w:1.4})+T(317,y-2,t,{size:11.5,a:'middle',b:1,c:off?'mu':'eq'})+T(317,y+12,s,{size:9.8,a:'middle',c:'mu'})+FWS([[372,y],[450,y]],off?'ln':'s',{w:2.4});});
  b+=PILL(410,yT+6,'28.8 °C');
  // bypass
  b+=FWS([[190,yB],[450,yB]],'r',{w:3})+CV(320,yB)+T(336,yB+30,'bypass 88.8 L/s at 33.7 °C',{size:11.5,c:'mu'});
  b+=FWS([[450,180],[560,180]],'s')+FA(530,180,0,'s')+PILL(505,160,'30.0 °C')+T(505,206,'to pumps',{size:11,a:'middle',c:'mu'});
  b+=INST2(150,250,'FT','3')+L([[167,250],[190,250]],'eq',{w:1})+SIG([[150,267],[150,yB+40],[320,yB+40],[320,yB+18]]);
  b+=T(20,30,'Case B, liquid loop: 352.0 L/s, chiller load 5,385 kW on two chillers at 49 %',{size:12.5,b:1,c:'eq'});
  b+=NOTE(560,yB+64,'end');
  return svg(580,yB+74,'Chiller train at Case B: exchanger cools 40.0 to 33.7 °C; two chillers at their rated 131.6 L/s leave at 28.8 °C; 88.8 L/s bypasses at 33.7 °C; the mix is 30.0 °C; two chillers off, isolation valves closed',b);};

// Fig 6.7A — operating mode map
figs['7A']=()=>{let b='';const X=t=>70+(t+5)/37*520;
  for(let t=-5;t<=32;t+=5){b+=L([[X(t),40],[X(t),190]],'grey',{w:0.8})+T(X(t),210,t+' °C',{size:11,a:'middle',c:'mu'});}
  b+=T(X(13.5),232,'Outdoor wet-bulb',{size:12,a:'middle',c:'mu'});
  const band=(y,segs,lab)=>{let o=T(62,y+28,lab,{size:12,a:'end',b:1});for(const [a,z,f,s,h] of segs){o+=BOX(X(a),y,X(z)-X(a),46,{f,s:'w',w:1.5})+T((X(a)+X(z))/2,y+20,s,{size:11.5,a:'middle',b:1,c:'eq'})+T((X(a)+X(z))/2,y+36,h,{size:10.5,a:'middle',c:'mu'});}return o;};
  b+=band(50,[[-5,22.94,'#dcebdf','full free cooling','6,923 h'],[22.94,32,'#f3e6c0','partial','1,837 h']],'Liquid');
  b+=band(122,[[-5,12.94,'#dcebdf','full free cooling','3,301 h'],[12.94,22.94,'#f3e6c0','partial','3,622 h'],[22.94,32,'#f2d9d3','chillers only','1,837 h']],'Air');
  for(const [t,s] of [[26.6,'Case B 26.6'],[27.6,'peak 27.6']]) b+=L([[X(t),38],[X(t),50]],'r',{w:1.6})+L([[X(t),168],[X(t),190]],'r',{w:1.6});
  b+=T(X(26.6)-4,34,'26.6 / 27.6 °C design and peak',{size:10.5,a:'end',c:'r'});
  return svg(610,244,'Operating mode by outdoor wet-bulb: liquid loop full free cooling up to 22.9 °C (6,923 h) and partial above (1,837 h); air loop full free cooling up to 12.9 °C (3,301 h), partial to 22.9 °C (3,622 h) and chillers only above (1,837 h)',b);};

// Fig 6.7B — condenser water and heat rejection, liquid loop circuit
figs['7B']=()=>{let b='';const y0=250;
  // basin and tower
  b+=BOX(800,60,130,110,{f:'w'})+T(865,84,['Tower cells','N + 1'],{size:11.5,a:'middle',b:1})+VFD(865,126);
  b+=BOX(790,170,150,40,{f:'#e7f0f6',s:'eq',w:1.6})+T(865,195,'basin',{size:11.5,a:'middle',c:'mu'});
  b+=INST2(960,190,'TT','C3')+L([[943,190],[940,190]],'eq',{w:1});
  // pumps from basin
  b+=CWL([[800,210],[800,y0],[690,y0]],'s')+STRAINER(740,y0)+PUMP(660,y0,180)+VFD(660,y0+40)+L([[660,y0+14],[660,y0+30]],'eq',{w:1})+T(660,y0-24,'CW pumps 3 + 1',{size:11,a:'middle',b:1});
  b+=CWL([[646,y0],[560,y0]],'s')+INST2(600,y0+44,'TT','C1')+L([[600,y0+27],[600,y0+2]],'eq',{w:1});
  // split to condensers and HX
  b+=CWL([[560,y0],[560,200],[470,200]],'s')+CWL([[560,y0],[560,300],[470,300]],'s');
  b+=BOX(360,180,110,40,{f:'w'})+T(415,205,'chiller condensers',{size:11,a:'middle',b:1});
  b+=HX(380,280,70,40)+T(415,340,'PHE-L, free cooling',{size:11,a:'middle',b:1});
  b+=CV(505,200)+CV(505,300);
  b+=CWL([[360,200],[300,200],[300,y0]],'r')+CWL([[380,300],[300,300],[300,y0]],'r');
  b+=CWL([[300,y0],[240,y0],[240,110],[300,110]],'r');
  // dry cooler
  b+=BOX(300,80,200,60,{f:'w'})+T(400,104,['Dry cooler modules, N + 1'],{size:11.5,a:'middle',b:1})+VFD(400,124);
  b+=CWL([[500,110],[680,110],[680,80],[800,80]],'r')+FA(740,80,0,'r');
  b+=INST2(560,140,'TT','C2')+L([[560,123],[560,112]],'eq',{w:1});
  // tower bypass to basin
  b+=CWL([[720,80],[720,190],[790,190]],'r',{w:2.6})+CV(720,140,1)+T(712,160,['bypass','to basin'],{size:10.5,a:'end',c:'mu'});
  b+=CV(770,80);
  b+=T(400,52,'outdoor dry-bulb and wet-bulb sensors (MT) at the intake of each module',{size:11,a:'middle',c:'mu'});
  b+=T(20,30,'Condenser water target: loop supply − 1.5 K in free cooling (28.5 °C liquid, 18.5 °C air); 30 °C with chillers only',{size:12.5,b:1,c:'eq'});
  b+=LEG(20,382,[['cw-s','condenser supply'],['cw-r','condenser return'],['cv','control valve'],['pump','pump']],16)+NOTE(950,382,'end');
  return svg(990,396,'Condenser water circuit for the liquid loop: basin, CW pumps with VFDs, chiller condensers in parallel with the free-cooling exchanger, dry cooler modules first, then tower cells with a bypass to the basin; temperatures at the pump discharge, dry cooler leaving and basin',b);};

// Fig 6.8A — CDU controls
figs['8A']=()=>{let b='';const yS=120,yR=280;
  // facility side
  b+=FWS([[20,yS],[110,yS]],'s')+STRAINER(80,yS)+INST2(80,yS-42,'PDI','F')+L([[80,yS-25],[80,yS-8]],'eq',{w:1})+T(80,yS+30,'500 µm',{size:10.5,a:'middle',c:'mu'});
  b+=FWS([[110,yS],[160,yS]],'s')+CV(150,yS)+FWS([[160,yS],[240,yS],[240,160]],'s');
  b+=HX(220,160,90,80)+T(265,262,'HX',{size:11.5,a:'middle',b:1});
  b+=FWS([[240,240],[240,yR],[20,yR]],'r')+INST2(120,yR+40,'TT','F2')+L([[120,yR+23],[120,yR+2]],'eq',{w:1})+INST2(40,yS+40,'TT','F1')+L([[40,yS+23],[40,yS+2]],'eq',{w:1});
  b+=T(20,yS-62,'facility supply 30 °C',{size:11,c:'s'})+T(20,yR+22,'facility return',{size:11,c:'r'});
  // TCS side
  b+=L([[290,160],[290,yS],[380,yS]],'teal',{w:3.5});
  for(let i=0;i<3;i++){const y=yS-40+i*40;b+=L([[380,yS],[380,y],[400,y]],'teal',{w:2.4})+PUMP(414,y,0,11)+CHECK(442,y)+L([[452,y],[472,y],[472,yS]],'teal',{w:2.4});}
  b+=VFD(414,yS+82)+L([[414,yS+72],[414,yS+51]],'eq',{w:1})+T(414,yS+104,'pumps N + 1, VFD each',{size:10.5,a:'middle',c:'mu'});
  b+=L([[472,yS],[560,yS]],'teal',{w:3.5})+STRAINER(520,yS)+INST2(520,yS-42,'PDI','T')+L([[520,yS-25],[520,yS-8]],'eq',{w:1});
  b+=INST2(590,yS-42,'TT','×3')+L([[590,yS-25],[590,yS-2]],'eq',{w:1})+INST2(640,yS-42,'PT','×2')+L([[640,yS-25],[640,yS-2]],'eq',{w:1});
  b+=L([[560,yS],[760,yS]],'teal',{w:3.5})+FA(720,yS,0,'teal');
  b+=BOX(760,90,150,220,{f:'#eef2f5',s:'ln',w:1})+T(835,190,['racks','24 per zone'],{size:12,a:'middle',b:1});
  b+=L([[760,yR],[290,yR],[290,240]],'teal',{w:3.5})+FA(700,yR,180,'teal');
  b+=INST2(640,yR-42,'PT','×2')+L([[640,yR-25],[640,yR-2]],'eq',{w:1})+INST2(590,yR-42,'TT','R')+L([[590,yR-25],[590,yR-2]],'eq',{w:1});
  // controller
  b+=CTRL(360,330,230,62,['CDU controller','group control: 3 CDUs per zone'],{ty:26,b:1,size:12});
  b+=SIG([[590,yS-59],[590,yS-76],[150,yS-76],[150,yS-18]]);b+=T(370,yS-82,'TCS supply 35 °C → facility valve',{size:11,a:'middle',c:'mu'});
  b+=SIG([[657,yR-42],[690,yR-42],[690,350],[590,350]],{end:false})+SIG([[475,330],[475,yS+96],[434,yS+92]]);b+=T(326,yS+130,'TCS DP → pump speed',{size:11,c:'mu'});
  b+=INST2(700,370,'MT','RH')+SIG([[683,370],[590,370]]);b+=T(722,374,'room T and RH → dew point override',{size:11,c:'mu'});
  b+=INST2(300,370,'LD','')+SIG([[317,370],[360,370]]);b+=T(282,374,'leak detection',{size:11,a:'end',c:'mu'});
  b+=L([[475,392],[475,420]],'mu',{w:1.3})+T(475,436,'BMS: Modbus TCP, BACnet, SNMP, Redfish',{size:11,a:'middle',c:'mu'});
  b+=NOTE(940,436,'end');
  return svg(960,446,'CDU controls: 500 µm facility strainer with differential pressure indication; facility control valve driven by three TCS supply temperature sensors; N+1 TCS pumps with VFDs driven by TCS differential pressure; TCS filter monitoring; room temperature and humidity for dew point override; leak detection; group control and BMS interface',b);};

// Fig 6.8B — what limits the response to a load step (computed transport times)
figs['8B']=()=>{let b='';const X=t=>90+t/180*470;
  for(let t=0;t<=180;t+=20){b+=L([[X(t),40],[X(t),230]],'grey',{w:0.8})+T(X(t),250,t+' s',{size:11,a:'middle',c:'mu'});}
  const row=(y,a,z,c,s)=>BOX(X(a),y,Math.max(3,X(z)-X(a)),22,{f:c,s:'w',w:1})+T(X(z)+6,y+15,s,{size:11.5,c:'eq'});
  b+=T(82,66,'TCS',{size:11.5,a:'end',b:1})+row(52,0,12.5,'#9fc9c2','12.5 s rack → CDU (zone piping)');
  b+=T(82,114,'Plant',{size:11.5,a:'end',b:1})+row(100,0,38,'#b8d3e6','38 s at 100 % loop flow');
  b+=row(130,0,126,'#d8e6f0','126 s at 30 % loop flow');
  b+=T(82,190,'Buffer',{size:11.5,a:'end',b:1})+T(X(0),194,'Unbuffered TCS piping: +0.56 K/s if the CDU valve did not open',{size:11.5,c:'r'});
  b+=T(325,272,'Time after the zone load step (30 → 100 %)',{size:12,a:'middle',c:'mu'});
  return svg(600,282,'Transport times after a zone load step: 12.5 s from the racks to the CDU; 38 s to 126 s from the zone to the plant depending on loop flow; unbuffered TCS piping would warm at 0.56 K/s if the CDU did not respond',b);};

// Fig 6.10A — plant operating modes, per loop
figs['10A']=()=>{let b='';
  const st=(x,y,w,t,c,f,lines)=>BOX(x,y,w,124,{f,rx:4,w:1.8})+T(x+w/2,y+22,t,{size:12.5,a:'middle',b:1})+T(x+w/2,y+44,c,{size:11,a:'middle',c:'mu'})+T(x+w/2,y+70,lines,{size:11.5,a:'middle',c:'eq'});
  b+=st(20,70,210,'Mode 1','dry coolers alone','#dcebdf',['dry-bulb + 5.56 K ≤ supply − 1.5 K','liquid: dry-bulb ≤ 22.9 °C','air: dry-bulb ≤ 12.9 °C']);
  b+=st(260,70,210,'Mode 2','towers + exchangers','#dcebdf',['wet-bulb + 5.56 K ≤ supply − 1.5 K','liquid: wet-bulb ≤ 22.9 °C','air: wet-bulb ≤ 12.9 °C']);
  b+=st(500,70,210,'Mode 3','exchangers + chillers in series','#f3e6c0',['wet-bulb + 7.06 K < return','liquid: wet-bulb < 32.9 °C','air: wet-bulb < 22.9 °C']);
  b+=st(740,70,210,'Mode 4','chillers only','#f2d9d3',['otherwise','liquid: not reached in Dallas','air: wet-bulb ≥ 22.9 °C']);
  for(const x of [230,470,710]){b+=L([[x+2,118],[x+28,118]],'eq',{w:1.6,end:'eq'})+L([[x+28,154],[x+2,154]],'eq',{w:1.6,end:'eq'});}
  b+=T(485,40,'Warmer weather moves right; each change waits for its deadband and minimum mode time, set at commissioning',{size:12,a:'middle',c:'mu'});
  b+=BOX(20,222,930,74,{f:'#eef2f5',s:'ln',w:1});
  b+=T(36,246,'Overrides from any mode',{size:12.5,b:1});
  b+=T(36,268,'chiller or exchanger fault → next unit in rotation · condenser water fault → stage heat rejection on the healthy circuit · loss of utility power →',{size:11.5,c:'eq'});
  b+=T(36,286,'CDU and liquid loop pumps continue on UPS, chillers restart on generator in the restart sequence',{size:11.5,c:'eq'});
  b+=T(20,316,'Supply and return set points: liquid 30 / 40 °C, air 20 / 30 °C; outdoor equipment approach 5.56 K, exchanger approach 1.5 K (Step 4)',{size:11,c:'mu'});
  b+=NOTE(950,336,'end');
  return svg(970,346,'Plant operating modes for each loop: dry coolers alone, towers and exchangers, exchangers and chillers in series, chillers only, with Dallas switching conditions; overrides for equipment faults and loss of utility power',b);};

fs.mkdirSync(OUT,{recursive:true});
for(const [k,f] of Object.entries(figs)){ fs.writeFileSync(path.join(OUT,k+'.svg'),f()); }
console.log('figures:',Object.keys(figs).join(' '));
