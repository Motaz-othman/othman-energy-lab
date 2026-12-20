// Step 3 engineering drawings (Figs 3.1A, 3.1B, 3.2A, 3.3A, 3.5B, 3.6A, 3.7A, 3.8A, 3.8B, 3.9B).
// Plain SVG, one shared symbol set. Run: node tools/figures/step-3.mjs   (writes into the Step 3 lesson folder)
// Conventions: TCS = solid line, FWS = dashed line; blue = cooler supply, red = warmer return; air = light arrows.
// Arrangements follow Lenovo LP2357 (rack, manifolds, QDs, hoses, leak detection) and DOE §5.6 (immersion); the rest is schematic.
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
const OUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..','public','learn','data-center-cooling-roadmap','step-3-liquid-cooling-at-the-rack');

const C={s:'#00689c',r:'#ad3422',ink:'#19364b',eq:'#173349',mu:'#5b6b80',ln:'#8d9aa6',bg:'#f6f9fa',w:'#ffffff',sa:'#5f9fc4',ra:'#d27a68',
  grey:'#e4e9ee',tray:'#edf1f4',fluid:'#f3e6c0',amb:'#a8650b',plate:'#d6e6ee',teal:'#006e60'};
const n=v=>Math.round(v*10)/10;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');

// ---------- primitives ----------
const markers=['s','r','ink','sa','ra','mu','amb'].map(k=>`<marker id="a-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0.6L10 5L0 9.4z" fill="${C[k]}"/></marker>`).join('');
const svg=(w,h,title,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="Arial,Helvetica,sans-serif" font-size="15" role="img">
<title>${esc(title)}</title>
<defs>${markers}</defs>
<rect width="${w}" height="${h}" fill="${C.bg}"/>
${body}
</svg>
`;
const d=pts=>pts.map((p,i)=>(i?'L':'M')+n(p[0])+' '+n(p[1])).join('');
// line: pts, colour key or hex; o: w (width), dash, end (arrow), op
const L=(pts,c,o={})=>`<path d="${d(pts)}" fill="none" stroke="${C[c]||c}" stroke-width="${o.w||3.5}" stroke-linejoin="round" stroke-linecap="${o.cap||'butt'}"${o.dash?` stroke-dasharray="${o.dash}"`:''}${o.end?` marker-end="url(#a-${o.end})"`:''}${o.op?` opacity="${o.op}"`:''}/>`;
const TCS=(pts,c,o={})=>L(pts,c,{w:3.5,...o});
const FWS=(pts,c,o={})=>L(pts,c,{w:3.5,dash:'11 6',...o});
const AIR=(x1,y1,x2,y2,c)=>L([[x1,y1],[x2,y2]],c,{w:2.5,end:c});
// flow arrow on a pipe: centre x,y, direction in degrees (0 = right, 90 = down)
const FA=(x,y,deg,c)=>`<path d="M-7 -6.5L8 0L-7 6.5z" fill="${C[c]||c}" transform="translate(${n(x)} ${n(y)}) rotate(${deg})"/>`;
// text: s = string or array of lines; o: size, a (anchor), b (bold), c (colour), ls
const T=(x,y,s,o={})=>{const lines=[].concat(s),sz=o.size||15;
  return `<text x="${n(x)}" y="${n(y)}" font-size="${sz}"${o.a?` text-anchor="${o.a}"`:''}${o.b?' font-weight="700"':''} fill="${C[o.c]||o.c||C.ink}"${o.ls?` letter-spacing="${o.ls}"`:''}>${lines.map((l,i)=>i?`<tspan x="${n(x)}" dy="${n(sz*1.22)}">${esc(l)}</tspan>`:esc(l)).join('')}</text>`;};
const tw=(s,sz)=>s.length*sz*0.56;
// temperature or value tag on a pipe
const TAG=(x,y,s,c,a='middle',sz=14)=>{const w=tw(s,sz)+14,x0=a==='middle'?x-w/2:a==='end'?x-w:x;
  return `<rect x="${n(x0)}" y="${n(y-12)}" width="${n(w)}" height="24" rx="3" fill="${C.w}" stroke="${C[c]}" stroke-width="1.5"/>`+T(x0+w/2,y+5,s,{size:sz,a:'middle',b:1,c});};
const BOX=(x,y,w,h,o={})=>`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${o.rx?` rx="${o.rx}"`:''} fill="${C[o.f]||o.f||C.w}" stroke="${C[o.s]||o.s||C.eq}" stroke-width="${o.w||1.8}"${o.dash?` stroke-dasharray="${o.dash}"`:''}/>`;
const NOTE=(x,y,a='start')=>T(x,y,'SCHEMATIC · NOT TO SCALE',{size:11.5,c:'mu',a,ls:'.06em'});
// ---------- symbols ----------
// isolation valve (two triangles); vertical if v; closed = filled
const VALVE=(x,y,o={})=>`<path d="M-9 -7L9 7L9 -7L-9 7z" fill="${o.closed?C.eq:C.w}" stroke="${C.eq}" stroke-width="1.6" stroke-linejoin="round" transform="translate(${n(x)} ${n(y)})${o.v?' rotate(90)':''}"/>`;
// check valve: triangle points in the allowed flow direction, bar at its tip
const CHECK=(x,y,deg=0)=>`<g transform="translate(${n(x)} ${n(y)}) rotate(${deg})"><path d="M-8 -8L7 0L-8 8z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.5 -8V8" stroke="${C.eq}" stroke-width="2"/></g>`;
// centrifugal pump: circle, triangle towards the discharge
const PUMP=(x,y,deg=0,r=14)=>`<g transform="translate(${n(x)} ${n(y)})"><circle r="${r}" fill="${C.w}" stroke="${C.eq}" stroke-width="1.8"/><path d="M${-r*0.45} ${-r*0.55}L${r*0.62} 0L${-r*0.45} ${r*0.55}z" fill="${C.eq}" transform="rotate(${deg})"/></g>`;
// plate heat exchanger: frame with plates
const HX=(x,y,w,h)=>{let p='';for(let i=1;i<6;i++){const xx=x+w*i/6;p+=`<path d="M${n(xx)} ${n(y+5)}V${n(y+h-5)}" stroke="${C.ln}" stroke-width="1.2"/>`;}
  return BOX(x,y,w,h,{w:1.8})+p+`<path d="M${n(x)} ${n(y)}L${n(x+w)} ${n(y+h)}" stroke="${C.eq}" stroke-width="1.2"/>`;};
// filter: diamond with dashed screen
const FILTER=(x,y,r=13)=>`<g transform="translate(${n(x)} ${n(y)})"><path d="M0 ${-r}L${r} 0L0 ${r}L${-r} 0z" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6"/><path d="M0 ${-r+2}V${r-2}" stroke="${C.eq}" stroke-width="1.4" stroke-dasharray="3 2.5"/></g>`;
// quick disconnect coupling (two halves); vertical if v
const QD=(x,y,v)=>`<g transform="translate(${n(x)} ${n(y)})${v?' rotate(90)':''}"><rect x="-6.5" y="-6" width="5" height="12" fill="${C.eq}"/><rect x="1.5" y="-6" width="5" height="12" fill="${C.eq}"/></g>`;
// instrument bubble (ISA style)
const INST=(x,y,tag)=>`<circle cx="${n(x)}" cy="${n(y)}" r="14" fill="${C.w}" stroke="${C.eq}" stroke-width="1.4"/>`+T(x,y+3.8,tag,{size:10.5,a:'middle',b:1,c:'eq'});
const LEAD=(x1,y1,x2,y2)=>`<circle cx="${n(x1)}" cy="${n(y1)}" r="2.2" fill="${C.mu}"/>`+L([[x1,y1],[x2,y2]],'mu',{w:1});
const RACK=(x,y,w,h,o={})=>BOX(x,y,w,h,{f:o.f||'w',w:1.4,s:o.s||'eq'});
// legend entries: [kind, label]; kinds: tcs-s, tcs-r, fws-s, fws-r, air, valve, closed, check, pump, hx, filter, qd, inst, cable
const LEG=(x,y,items,gap=26)=>{let o='',cx=x;for(const [k,lab] of items){let sym='',sw=34;
  if(k==='tcs-s') sym=TCS([[cx,y],[cx+28,y]],'s'); else if(k==='tcs-r') sym=TCS([[cx,y],[cx+28,y]],'r');
  else if(k==='fws-s') sym=FWS([[cx,y],[cx+28,y]],'s',{dash:'7 4'}); else if(k==='fws-r') sym=FWS([[cx,y],[cx+28,y]],'r',{dash:'7 4'});
  else if(k==='air') sym=AIR(cx,y,cx+28,y,'sa'); else if(k==='valve'){sym=VALVE(cx+10,y);sw=24;} else if(k==='closed'){sym=VALVE(cx+10,y,{closed:1});sw=24;}
  else if(k==='check'){sym=CHECK(cx+10,y);sw=24;} else if(k==='pump'){sym=PUMP(cx+11,y,0,10);sw=26;} else if(k==='hx'){sym=HX(cx,y-10,26,20);sw=32;}
  else if(k==='filter'){sym=FILTER(cx+10,y,10);sw=24;} else if(k==='qd'){sym=QD(cx+9,y);sw=22;} else if(k==='inst'){sym=INST(cx+14,y,'PDI');sw=32;}
  else if(k==='cable') sym=L([[cx,y],[cx+28,y]],'amb',{w:2.5,dash:'2 4',cap:'round'});
  o+=sym+T(cx+sw+2,y+5,lab,{size:12.5,c:'mu'});cx+=sw+2+tw(lab,12.5)+gap;}return o;};

const figs={};

// ---------- 3.1A hybrid rack, two heat paths (side section) ----------
figs['1A']=()=>{let b='';
  b+=T(28,30,'Cold aisle',{b:1})+T(872,30,'Hot aisle',{b:1,a:'end'});
  b+=T(380,30,'135 kW hybrid rack · GB300 NVL72 example [3]',{b:1,a:'middle'});
  b+=RACK(170,48,420,250,{});
  for(let y=58;y<110;y+=10) b+=`<rect x="178" y="${y}" width="404" height="7" fill="${C.tray}" stroke="#d3dce3" stroke-width=".8"/>`;
  for(let y=232;y<292;y+=10) b+=`<rect x="178" y="${y}" width="404" height="7" fill="${C.tray}" stroke="#d3dce3" stroke-width=".8"/>`;
  b+=BOX(178,116,404,108,{w:1.6})+T(188,133,'One tray, enlarged',{size:12,c:'mu'});
  b+=BOX(192,146,128,62,{f:'grey',s:'ln',w:1})+T(256,166,['Air-cooled:','front options, drives,','M.2, PDB'],{size:12.5,a:'middle'});
  // coolant through the cold plates
  b+=TCS([[592,140],[378,140],[378,150]],'s')+FA(470,140,180,'s');
  ['CPU','GPU','GPU'].forEach((s,i)=>{const x=350+i*70;b+=BOX(x,150,56,30,{f:'plate',w:1.2})+T(x+28,170,s,{size:13,a:'middle',b:1,c:'eq'});});
  b+=L([[406,165],[420,165]],'eq',{w:2})+L([[476,165],[490,165]],'eq',{w:2});
  b+=TCS([[546,165],[566,165],[566,190],[592,190]],'r')+FA(579,190,0,'r');
  b+=T(448,201,'Cold plates on CPU, GPU, HBM and NICs [3]',{size:12,a:'middle',c:'mu'});
  b+=QD(592,140)+QD(592,190);
  // rear manifolds and TCS connection
  b+=TCS([[598,140],[612,140]],'s')+TCS([[598,190],[634,190]],'r');
  // top feed, as Fig. 3.2A: supply enters the top of the supply manifold, return leaves the top of the return manifold
  b+=TCS([[870,58],[612,58],[612,304]],'s')+TCS([[634,304],[634,74],[870,74]],'r');
  b+=FA(612,250,90,'s')+FA(634,250,-90,'r')+FA(760,58,180,'s')+FA(760,74,0,'r');
  b+=T(623,324,'Rear manifolds',{size:12.5,a:'middle',c:'mu'});
  b+=TAG(790,98,'TCS supply 35 °C','s')+TAG(790,126,'TCS return 54.6 °C','r');
  b+=T(662,262,'121.5 kW to liquid → CDU',{size:14,b:1,c:'eq'});
  // air path
  [160,178,196].forEach(y=>{b+=AIR(36,y,168,y,'sa');b+=AIR(650,y,858,y,'ra');});
  b+=L([[324,214],[576,214]],'ln',{w:1.6,end:'mu'});
  b+=T(28,228,['24 °C supply air','through the tray fans'],{size:12.5,c:'s'});
  b+=T(872,228,['36 °C exhaust','13.5 kW to air → Step 2'],{size:12.5,c:'r',a:'end'});
  b+=NOTE(14,352);
  return svg(900,360,'Fig. 3.1A hybrid rack heat paths',b);};

// ---------- 3.1B direct-to-chip versus single-phase immersion ----------
figs['1B']=()=>{let b='';
  b+=T(225,30,'Direct-to-chip cold plates · selected for Dallas',{b:1,a:'middle'})+T(675,30,'Single-phase immersion [6]',{b:1,a:'middle'});
  b+=L([[450,16],[450,272]],'#c9d6de',{w:1.2});
  // left: server with cold plate, rack manifold, CDU, FWS
  b+=BOX(24,60,190,150,{w:1.6})+T(34,78,'Air-cooled server chassis',{size:12,c:'mu'});
  b+=BOX(70,150,90,18,{f:'eq',s:'eq',w:1})+T(115,163,'GPU package',{size:11.5,a:'middle',c:'w',b:1});
  b+=BOX(70,128,90,22,{f:'plate',w:1.2})+T(115,143,'Cold plate',{size:12,a:'middle',b:1,c:'eq'});
  b+=AIR(30,192,206,192,'sa')+T(118,186,'fans: remaining heat to air',{size:11.5,a:'middle',c:'mu'});
  b+=TCS([[232,100],[150,100],[150,128]],'s')+TCS([[80,128],[80,112],[60,112],[60,90],[248,90]],'r');
  b+=QD(222,100)+QD(222,90)+BOX(232,72,22,124,{f:'w',w:1.4})+T(243,214,['Rack','manifold'],{size:11.5,a:'middle',c:'mu'});
  b+=TCS([[300,100],[254,100]],'s')+TCS([[254,90],[300,90]],'r')+FA(276,100,180,'s')+FA(276,90,0,'r');
  b+=BOX(300,62,90,78,{w:1.8})+T(345,56,'CDU',{size:13,a:'middle',b:1})+HX(340,76,36,36);
  b+=TCS([[300,90],[340,90]],'r')+TCS([[358,112],[358,128],[333,128]],'s')+PUMP(322,128,180,10)+TCS([[312,128],[311,128],[311,100],[300,100]],'s');
  b+=FWS([[376,84],[436,84]],'r')+FWS([[436,104],[376,104]],'s')+FA(414,84,0,'r')+FA(404,104,180,'s');
  b+=T(413,124,['Facility','water'],{size:12,a:'middle',c:'mu'});
  b+=TAG(255,252,'TCS 35 / 54.6 °C','ink','middle',13)+TAG(385,252,'FWS 30 / 40 °C','ink','middle',13);
  // right: tank with dielectric fluid, boards, CDU, FWS
  b+=`<path d="M488 70V230H690V70" fill="${C.fluid}" stroke="${C.eq}" stroke-width="2"/>`+`<rect x="490" y="70" width="198" height="14" fill="${C.bg}"/>`;
  b+=L([[488,84],[690,84]],'#c8a44a',{w:1.4,dash:'6 4'});
  [520,566,612,658].forEach(x=>{b+=BOX(x-9,104,18,110,{f:'w',w:1.2});});
  b+=T(589,250,'Immersed boards in dielectric fluid',{size:12,a:'middle',c:'mu'});
  b+=TCS([[690,96],[740,96]],'r')+TCS([[740,200],[690,200]],'s')+FA(716,96,0,'r')+FA(716,200,180,'s');
  b+=BOX(740,74,72,148,{w:1.8})+T(776,68,'CDU',{size:13,a:'middle',b:1})+HX(752,106,40,50);
  b+=TCS([[740,96],[772,96],[772,106]],'r')+TCS([[772,156],[772,190],[787,190]],'s');
  b+=PUMP(776,190,180,10)+TCS([[765,190],[752,190],[752,200],[740,200]],'s');
  b+=T(776,242,['pumps the fluid','through the exchanger'],{size:11.5,a:'middle',c:'mu'});
  b+=FWS([[792,116],[880,116]],'r')+FWS([[880,144],[792,144]],'s')+FA(850,116,0,'r')+FA(846,144,180,'s');
  b+=T(850,166,['Facility','water'],{size:12,a:'middle',c:'mu'});
  b+=LEG(24,300,[['tcs-s','IT loop supply'],['tcs-r','IT loop return'],['fws-s','facility supply'],['fws-r','facility return']],18);
  b+=NOTE(886,326,'end');
  return svg(900,336,'Fig. 3.1B direct-to-chip and single-phase immersion',b);};

// ---------- 3.2A rack rear elevation: manifolds, QDs, hoses (top feed) ----------
figs['2A']=()=>{let b='';
  const X0=270,X1=560,Y0=108,Y1=438,XM=(X0+X1)/2,XS=X0+18,XR=X1-18;
  b+=T(28,26,'Rear elevation · 48U MGX rack, top-feed manifolds [3]',{b:1});
  b+=BOX(X0,Y0,X1-X0,Y1-Y0,{w:2});
  b+=BOX(XM-6,Y0+6,12,Y1-Y0-12,{f:'#c3ccd4',s:'ln',w:1});
  b+=BOX(X0+40,Y0+8,X1-X0-80,40,{f:'grey',s:'ln',w:1})+BOX(X0+40,Y1-48,X1-X0-80,40,{f:'grey',s:'ln',w:1});
  b+=BOX(XM-6,Y0+8,12,40,{f:'#c3ccd4',s:'ln',w:1})+BOX(XM-6,Y1-48,12,40,{f:'#c3ccd4',s:'ln',w:1});
  b+=T((X0+40+XM-6)/2,Y0+33,'Power shelves',{size:12.5,a:'middle'})+T((X0+40+XM-6)/2,Y1-23,'Power shelves',{size:12.5,a:'middle'});
  const t0=Y0+58,t1=Y1-58,N=27,step=(t1-t0)/N;
  for(let i=0;i<N;i++){const y=t0+i*step;
    b+=`<rect x="${X0+40}" y="${n(y+1)}" width="${XM-6-X0-40}" height="${n(step-2)}" fill="${C.tray}" stroke="#c4cfd8" stroke-width=".8"/><rect x="${XM+6}" y="${n(y+1)}" width="${X1-40-XM-6}" height="${n(step-2)}" fill="${C.tray}" stroke="#c4cfd8" stroke-width=".8"/>`;
    b+=L([[X0+26,y+step/2],[X0+40,y+step/2]],'s',{w:1.6})+L([[X1-40,y+step/2],[X1-26,y+step/2]],'r',{w:1.6});}
  // manifolds
  b+=BOX(X0+10,Y0-6,16,Y1-Y0-6,{f:'#dcebf3',s:'s',w:2})+BOX(X1-26,Y0-6,16,Y1-Y0-6,{f:'#f6e1dc',s:'r',w:2});
  // bleed valves on the manifold tops (side stub), tri-clamp hose connections
  b+=L([[X0+10,Y0],[X0-2,Y0]],'s',{w:1.8})+VALVE(X0-10,Y0,{})+L([[X1-10,Y0],[X1+2,Y0]],'r',{w:1.8})+VALVE(X1+10,Y0,{});
  b+=`<rect x="${XS-8}" y="${Y0-14}" width="16" height="6" fill="${C.eq}"/><rect x="${XR-8}" y="${Y0-14}" width="16" height="6" fill="${C.eq}"/>`;
  // hoses: top feed to CDU
  const hs=54,hr=68;
  b+=TCS([[740,hs],[XS,hs],[XS,Y0-14]],'s')+TCS([[XR,Y0-14],[XR,hr],[740,hr]],'r');
  b+=FA(660,hs,180,'s')+FA(660,hr,0,'r')+FA(XS,86,90,'s')+FA(XR,86,-90,'r');
  b+=QD(746,hs)+QD(746,hr)+TCS([[752,hs],[812,hs]],'s')+TCS([[752,hr],[812,hr]],'r')+T(818,66,'to CDU',{size:13,b:1});
  b+=T(746,40,'1″ FD83 BSPP QD',{size:12,a:'middle',c:'mu'});
  b+=TAG(610,hs-16,'35 °C','s','middle',12.5)+TAG(610,hr+18,'54.6 °C','r','middle',12.5);
  b+=T(886,96,['Short hoses fixed to the rack,','intermediate hose pair, CDU'],{size:12,a:'end',c:'mu'});
  // left callouts
  const LC=236;
  b+=LEAD(XS-8,Y0-11,LC+4,74)+T(LC,78,'Tri-clamp hose connection',{size:12.5,a:'end'});
  b+=LEAD(X0-10,Y0-6,LC+4,102)+T(LC,106,'UQD04 bleed valve on top',{size:12.5,a:'end'});
  b+=LEAD(XS,180,LC+4,180)+T(LC,176,['Supply manifold','304L / 316L stainless'],{size:12.5,a:'end'});
  b+=LEAD(X0+33,270,LC+4,270)+T(LC,266,['UQDB04 quick','disconnect per tray'],{size:12.5,a:'end'});
  b+=LEAD(X0+70,350,LC+4,350)+T(LC,346,['18 compute trays +','9 NVL switch trays, 1U'],{size:12.5,a:'end'});
  // right callouts
  const RC=592;
  b+=LEAD(XR,150,RC-4,150)+T(RC,146,['Return manifold','304L / 316L stainless'],{size:12.5});
  b+=LEAD(XM,392,RC-4,392)+T(RC,396,'Bus bar, middle rear',{size:12.5});
  // detail A
  const DX=600,DY=186,DW=280,DH=176;
  b+=`<circle cx="${XR}" cy="262" r="18" fill="none" stroke="${C.mu}" stroke-width="1.2" stroke-dasharray="4 3"/>`+T(X1+4,252,'A',{size:13,b:1,c:'mu'});
  b+=BOX(DX,DY,DW,DH,{f:'w',s:'mu',w:1.2,dash:'5 4'})+T(DX+12,DY+20,'Detail A · tray connection, return side',{size:12.5,b:1,c:'mu'});
  b+=T(DX+12,DY+38,'Supply side mirrored. One QD pair per tray.',{size:11.5,c:'mu'});
  b+=BOX(DX+40,DY+52,22,98,{f:'#f6e1dc',s:'r',w:2})+T(DX+51,DY+166,'manifold',{size:11.5,a:'middle',c:'mu'});
  b+=TCS([[DX+150,DY+100],[DX+62,DY+100]],'r',{w:3})+FA(DX+80,DY+100,180,'r')+QD(DX+108,DY+100)+BOX(DX+150,DY+88,100,24,{f:'tray',w:1.2})+T(DX+200,DY+105,'tray',{size:12,a:'middle'});
  b+=T(DX+108,DY+128,'UQDB04',{size:11.5,a:'middle',c:'mu'});
  b+=T(RC,420,['Inlet and outlet sides and hose routing per','the manufacturer’s drawing. Bottom feed','is also available [3].'],{size:12,c:'mu'});
  b+=NOTE(886,478,'end');
  return svg(900,486,'Fig. 3.2A rack rear elevation with manifolds',b);};

// ---------- 3.3A counterflow plate heat exchanger with temperature profiles ----------
figs['3A']=()=>{let b='';
  b+=T(28,30,'Counterflow plate heat exchanger inside the CDU',{b:1});
  // channel pair
  const x0=70,x1=380;
  b+=BOX(x0,96,x1-x0,34,{f:'#f8ecea',s:'r',w:1.4})+BOX(x0,140,x1-x0,34,{f:'#e7f1f7',s:'s',w:1.4});
  b+=`<rect x="${x0}" y="130" width="${x1-x0}" height="10" fill="${C.ln}"/>`+T(x1+8,139,'plate',{size:12,c:'mu'});
  b+=TCS([[20,113],[x0,113]],'r')+TCS([[x1,113],[430,113]],'s');
  for(let i=0;i<4;i++) b+=FA(x0+40+i*80,113,0,i<2?'r':'s');
  b+=FWS([[430,157],[x1,157]],'s')+FWS([[x0,157],[20,157]],'r');
  for(let i=0;i<4;i++) b+=FA(x1-40-i*80,157,180,i<2?'s':'r');
  b+=T(225,88,'TCS (IT loop) · heat source',{size:13,a:'middle',c:'r',b:1})+T(225,195,'FWS (facility water) · heat sink',{size:13,a:'middle',c:'s',b:1});
  b+=TAG(40,83,'54.6 °C in','r','middle',12.5)+TAG(410,83,'35 °C out','s','middle',12.5);
  b+=TAG(410,190+30,'30 °C in','s','middle',12.5)+TAG(40,190+30,'40 °C out','r','middle',12.5);
  b+=T(225,262,['Plate pack shown as one channel pair.','Each fluid stays in its own channels.'],{size:12.5,a:'middle',c:'mu'});
  // T-x profile
  const gx=540,gy=56,gw=290,gh=210,tmin=25,tmax=60,Y=t=>gy+gh-(t-tmin)/(tmax-tmin)*gh;
  b+=`<defs><linearGradient id="gt" x1="0" x2="1"><stop offset="0" stop-color="${C.r}"/><stop offset="1" stop-color="${C.s}"/></linearGradient><linearGradient id="gf" x1="0" x2="1"><stop offset="0" stop-color="${C.r}"/><stop offset="1" stop-color="${C.s}"/></linearGradient></defs>`;
  for(let t=30;t<=55;t+=5){b+=L([[gx,Y(t)],[gx+gw,Y(t)]],'#d5dee5',{w:1})+T(gx-8,Y(t)+4,t+' °C',{size:12,a:'end',c:'mu'});}
  b+=L([[gx,gy],[gx,gy+gh],[gx+gw,gy+gh]],'ink',{w:1.4});
  b+=T(gx+gw/2,gy+gh+22,'Position along the exchanger →',{size:12.5,a:'middle',c:'mu'})+T(gx,gy-14,'Temperature',{size:12.5,c:'mu'});
  b+=`<path d="M${gx} ${n(Y(54.6))}L${gx+gw} ${n(Y(35))}" stroke="url(#gt)" stroke-width="3.5" fill="none"/>`;
  b+=`<path d="M${gx} ${n(Y(40))}L${gx+gw} ${n(Y(30))}" stroke="url(#gf)" stroke-width="3.5" stroke-dasharray="11 6" fill="none"/>`;
  b+=T(gx+8,Y(54.6)-8,'TCS 54.6',{size:12.5,c:'r',b:1})+T(gx+gw+6,Y(35)+4,'TCS 35',{size:12.5,c:'s',b:1});
  b+=T(gx+8,Y(40)+28,'FWS 40',{size:12.5,c:'r',b:1})+T(gx+gw+6,Y(30)+4,'FWS 30',{size:12.5,c:'s',b:1});
  b+=L([[gx+22,Y(53.7)],[gx+22,Y(40.4)]],'ink',{w:1.2})+T(gx+28,Y(47.5),['hot end','14.6 K'],{size:12.5,b:1});
  b+=L([[gx+gw-14,Y(34.6)],[gx+gw-14,Y(30.4)]],'ink',{w:1.2})+T(gx+gw-20,Y(27.6),'cold end 5 K',{size:12.5,b:1,a:'end'});
  b+=T(gx+gw,gy+gh+44,'Straight-line profiles, schematic',{size:11.5,a:'end',c:'mu'});
  b+=LEG(28,302,[['tcs-r','TCS'],['fws-s','FWS']],22);
  b+=NOTE(886,330,'end');
  return svg(900,338,'Fig. 3.3A counterflow plate heat exchanger',b);};

// ---------- 3.5B parallel row distribution, one zone ----------
figs['5B']=()=>{let b='';
  b+=T(28,28,'One cooling zone · two parallel rows of 12 hybrid racks',{b:1});
  b+=BOX(24,138,96,64,{w:1.8})+T(72,166,'CDU',{size:13,a:'middle',b:1})+T(72,184,'bank',{size:13,a:'middle',b:1});
  const rows=[{n:'A',ys:62,yr:104},{n:'B',ys:236,yr:278}];
  // headers
  b+=TCS([[120,152],[170,152]],'s')+TCS([[170,62],[170,236]],'s')+TCS([[190,104],[190,278]],'r')+TCS([[190,188],[120,188]],'r');
  b+=FA(148,152,0,'s')+FA(160,188,180,'r');
  b+=TAG(150,124,'35 °C','s','middle',12.5)+TAG(150,216,'54.6 °C','r','middle',12.5);
  b+=T(206,172,['Zone headers','2,136 L/min'],{size:12.5,c:'mu'});
  rows.forEach((r,ri)=>{
    b+=TCS([[170,r.ys],[836,r.ys]],'s')+TCS([[846,r.yr],[190,r.yr]],'r');
    b+=VALVE(214,r.ys)+VALVE(232,r.yr);
    b+=FA(300,r.ys,0,'s')+FA(300,r.yr,180,'r');
    for(let i=0;i<12;i++){const x=330+i*42;b+=L([[x,r.ys],[x,r.ys+12]],'s',{w:1.8})+L([[x+14,r.yr-12],[x+14,r.yr]],'r',{w:1.8})+RACK(x-6,r.ys+12,26,r.yr-r.ys-24,{f:ri===1&&i===11?'#fff4d6':'w'});}
    b+=T(330-6,r.ys-12,'Row '+r.n+' · 12 racks · 1,068 L/min',{size:12.5,b:1});
    // vent at high point, drain at low point
    b+=L([[836,r.ys],[836,r.ys-16]],'s',{w:1.8})+VALVE(836,r.ys-22,{v:1})+T(850,r.ys-18,'vent',{size:11.5,c:'mu'});
    b+=L([[846,r.yr],[846,r.yr+12]],'r',{w:1.8})+VALVE(846,r.yr+18,{v:1})+T(860,r.yr+22,'drain',{size:11.5,c:'mu'});
  });
  b+=`<circle cx="805" cy="257" r="26" fill="none" stroke="${C.amb}" stroke-width="1.6" stroke-dasharray="5 3"/>`;
  b+=T(812,318,'Farthest rack: balance with all branches open',{size:12.5,a:'end',c:'amb',b:1});
  b+=T(206,128,'isolation on both sides of each branch',{size:11.5,c:'mu'});
  b+=LEG(28,346,[['tcs-s','TCS supply'],['tcs-r','TCS return'],['valve','isolation valve']],20);
  b+=NOTE(886,346,'end');
  return svg(900,360,'Fig. 3.5B parallel row distribution',b);};

// ---------- 3.6A hydraulic circuit, critical path ----------
figs['6A']=()=>{let b='';
  b+=T(28,28,'Critical path · CDU outlet to the farthest rack and back',{b:1});
  // CDU boundary
  b+=BOX(24,70,190,210,{f:'w',s:'mu',w:1.4,dash:'6 4'})+T(34,90,'CDU',{size:13,b:1});
  b+=T(119,268,'internal losses not in the 95 kPa',{size:11,a:'middle',c:'mu'});
  b+=TCS([[214,250],[180,250],[180,212]],'r')+FILTER(180,198,11)+TCS([[180,186],[180,170]],'r')+HX(150,120,60,50);
  b+=TCS([[150,145],[90,145],[90,190]],'s')+PUMP(90,206,90,13)+TCS([[90,219],[90,232]],'s');
  b+=TCS([[90,232],[90,240]],'s')+L([[90,240],[60,240],[60,108],[214,108]],'s',{w:3.5});
  b+=FA(180,230,-90,'r')+FA(120,145,180,'s')+FA(140,108,0,'s');
  b+=FWS([[210,128],[236,128]],'s',{w:2.5})+FWS([[236,160],[210,160]],'r',{w:2.5})+T(240,132,'FWS',{size:11,c:'mu'});
  // ports and external Δp
  b+=INST(250,84,'PI')+L([[250,98],[250,108]],'eq',{w:1.2})+INST(250,276,'PI')+L([[250,262],[250,250]],'eq',{w:1.2});
  b+=T(276,190,['Δp external','= 95 kPa'],{size:13,b:1,c:'eq'})+L([[268,118],[268,240]],'eq',{w:1.2,end:'ink'})+L([[268,240],[268,118]],'eq',{w:1.2,end:'ink'});
  // supply path
  b+=TCS([[214,108],[481,108]],'s')+VALVE(490,108)+TCS([[499,108],[560,108]],'s')+QD(566,108)+TCS([[572,108],[640,108],[640,132]],'s');
  // nearer branches, faint
  [380,430].forEach(x=>{b+=L([[x,108],[x,150]],'s',{w:2,op:.35})+L([[x+12,212],[x+12,250]],'r',{w:2,op:.35})+`<rect x="${x-8}" y="150" width="32" height="62" fill="${C.w}" stroke="${C.eq}" stroke-width="1.2" opacity=".35"/>`;});
  b+=T(413,234,'nearer racks',{size:11,a:'middle',c:'mu'});
  // rack
  b+=BOX(600,132,120,92,{f:'w',w:1.8})+T(660,156,'Farthest rack',{size:12.5,a:'middle',b:1})+T(660,176,'manifolds, QDs,',{size:11.5,a:'middle',c:'mu'})+T(660,191,'cold plates',{size:11.5,a:'middle',c:'mu'});
  b+=T(660,214,'33.8 kPa',{size:13,a:'middle',b:1,c:'eq'});
  // return path
  b+=TCS([[680,224],[680,250],[572,250]],'r')+QD(566,250)+TCS([[560,250],[499,250]],'r')+VALVE(490,250)+TCS([[481,250],[214,250]],'r');
  b+=FA(530,108,0,'s')+FA(530,250,180,'r')+FA(320,108,0,'s')+FA(320,250,180,'r');
  b+=TAG(540,84,'35 °C','s','middle',12.5)+TAG(622,274,'54.6 °C','r','middle',12.5);
  // loss callouts (Fig. 3.6B values)
  const C1=(x,y,t1,t2)=>T(x,y,t1,{size:12.5,b:1,a:'middle'})+T(x,y+16,t2,{size:12,a:'middle',c:'mu'});
  b+=C1(300,328,'Pipes 25 kPa','supply + return headers')+C1(440,328,'Valves 10 kPa','isolation, both sides')+C1(570,328,'Hoses 15 kPa','hose set and QDs')+C1(700,328,'Rack 33.8 kPa','Table 27 at 35 °C');
  b+=L([[490,260],[446,312]],'mu',{w:1})+L([[566,258],[570,312]],'mu',{w:1})+L([[700,224],[700,312]],'mu',{w:1})+L([[340,250],[304,312]],'mu',{w:1});
  b+=T(825,328,'Reserve 11.2 kPa',{size:12.5,b:1,a:'middle'})+T(825,344,'total 95 kPa',{size:12,a:'middle',c:'mu'});
  b+=LEG(28,380,[['tcs-s','TCS supply'],['tcs-r','TCS return'],['pump','pump'],['hx','exchanger'],['filter','filter'],['valve','isolation'],['qd','QD']],14);
  b+=NOTE(886,404,'end');
  return svg(900,412,'Fig. 3.6A hydraulic circuit critical path',b);};

// ---------- 3.7A three parallel CDUs ----------
figs['7A']=()=>{let b='';
  const top=74,bot=320,xs=[130,380,630];
  b+=TCS([[40,top],[840,top]],'r')+TCS([[840,bot],[40,bot]],'r'.replace('r','s'));
  b+=FA(90,top,0,'r')+FA(90,bot,180,'s');
  b+=T(40,top-16,'Warm TCS return from 24 racks',{size:13.5,b:1,c:'r'})+TAG(332,top-18,'54.6 °C','r','middle',12.5);
  b+=T(40,bot+28,'Cool TCS supply to 24 racks',{size:13.5,b:1,c:'s'})+TAG(312,bot+24,'35 °C','s','middle',12.5);
  xs.forEach((x,i)=>{const iso=i===2;
    b+=BOX(x-70,top+22,190,bot-top-44,{f:'w',s:'mu',w:1.2,dash:'6 4'});
    b+=T(x-60,top+42,'CDU '+(i+1),{size:13,b:1})+T(x-60,top+58,iso?'isolated':'operating',{size:12,c:iso?'r':'mu'});
    b+=TCS([[x,top],[x,top+66]],'r',{op:iso?.45:1})+VALVE(x,top+38,{v:1,closed:iso});
    b+=PUMP(x,top+80,90)+TCS([[x,top+94],[x,top+108]],'r',{op:iso?.45:1})+CHECK(x,top+118,90)+TCS([[x,top+127],[x,top+140]],'r',{op:iso?.45:1});
    b+=HX(x-22,top+140,44,56)+TCS([[x,top+196],[x,bot]],'s',{op:iso?.45:1})+VALVE(x,bot-26,{v:1,closed:iso});
    b+=FWS([[x+22,top+152],[x+50,top+152]],'s',{w:2.5,dash:'7 4'})+FWS([[x+50,top+184],[x+22,top+184]],'r',{w:2.5,dash:'7 4'});
    b+=T(x+54,top+156,'FWS 30 °C',{size:11.5,c:'s'})+T(x+54,top+188,'FWS 40 °C',{size:11.5,c:'r'});
    if(!iso) b+=FA(x,top+16,90,'r')+FA(x,bot-8,90,'s');
  });
  b+=T(886,170,['Internal order','of pump,','exchanger and','filter varies by','manufacturer.','Facility piping','beyond the CDU','not shown.'],{size:12,a:'end',c:'mu'});
  b+=LEG(28,372,[['tcs-r','TCS return'],['tcs-s','TCS supply'],['fws-s','FWS'],['valve','isolation open'],['closed','closed'],['check','check valve'],['pump','pump'],['hx','plate exchanger']],12);
  b+=NOTE(886,410,'end');
  return svg(900,418,'Fig. 3.7A three parallel CDUs',b);};

// ---------- 3.8A filtration and treatment ----------
figs['8A']=()=>{let b='';
  b+=T(28,28,'TCS fill, filtration and sampling · one loop',{b:1});
  b+=BOX(28,90,150,150,{f:'w',s:'mu',w:1.4,dash:'6 4'})+T(38,110,'CDU',{size:13,b:1})+PUMP(80,190,0,13)+HX(118,140,44,60)+TCS([[93,190],[118,190]],'r');
  b+=FWS([[162,152],[200,152]],'s',{w:2.5})+FWS([[200,186],[162,186]],'r',{w:2.5})+T(204,156,'FWS',{size:11,c:'mu'});
  // supply line with filter and bypass
  const ys=120,yr=270;
  b+=TCS([[140,140],[140,ys],[300,ys]],'s')+VALVE(318,ys)+TCS([[327,ys],[380,ys]],'s')+FILTER(394,ys)+TCS([[407,ys],[460,ys]],'s')+VALVE(478,ys)+TCS([[487,ys],[780,ys]],'s');
  b+=TCS([[300,ys],[300,ys-46],[500,ys-46],[500,ys]],'s',{w:2.5})+VALVE(400,ys-46,{closed:1})+T(400,ys-60,'service bypass, normally closed',{size:11.5,a:'middle',c:'mu'});
  b+=INST(394,ys+44,'PDI')+L([[372,ys],[372,ys+44],[380,ys+44]],'eq',{w:1})+L([[408,ys+44],[416,ys+44],[416,ys]],'eq',{w:1});
  b+=T(394,ys+76,['filter, rating per approved','rack and CDU requirement [4]'],{size:11.5,a:'middle',c:'mu'});
  b+=FA(600,ys,0,'s')+FA(220,ys,0,'s');
  // racks
  b+=BOX(780,96,92,198,{f:'w',w:1.6})+T(826,186,'Rack',{size:13,a:'middle',b:1})+T(826,204,'manifolds',{size:12,a:'middle',c:'mu'});
  // return line with sample point and fill
  b+=TCS([[780,yr],[80,yr],[80,204]],'r')+FA(600,yr,180,'r')+FA(80,236,-90,'r');
  b+=L([[640,yr],[640,yr-26]],'r',{w:1.8})+VALVE(640,yr-34,{v:1})+T(652,yr-32,'sampling point',{size:11.5,c:'mu'});
  b+=L([[300,yr],[300,yr-26]],'r',{w:1.8})+VALVE(300,yr-34,{v:1})+L([[300,yr-43],[300,yr-56]],'eq',{w:1.8});
  b+=T(316,yr-38,['approved fill: product,','concentration, batch certificate'],{size:11.5,c:'mu'});
  b+=TAG(700,ys-20,'35 °C','s','middle',12.5)+TAG(470,yr+22,'54.6 °C','r','middle',12.5);
  b+=T(450,320,'Identify every wetted metal, hose, seal and coupling before filling.',{size:12.5,a:'middle',b:1});
  b+=LEG(28,352,[['tcs-s','TCS supply'],['tcs-r','TCS return'],['filter','filter'],['inst','filter differential'],['valve','open'],['closed','closed']],14);
  b+=NOTE(886,352,'end');
  return svg(900,366,'Fig. 3.8A coolant filtration and treatment',b);};

// ---------- 3.8B leak detection plan ----------
figs['8B']=()=>{let b='';
  b+=T(28,28,'Plan · one zone, leak sensing and alarm path',{b:1});
  const rx=150,rw=32,gap=4;
  const row=(y,lab,face)=>{let o='';for(let i=0;i<12;i++){const x=rx+i*(rw+gap);o+=RACK(x,y,rw,40,{f:'w'});}
    o+=T(rx-10,y+25,lab,{size:12.5,b:1,a:'end'});return o;};
  b+=row(64,'Row A')+row(196,'Row B');
  b+=BOX(rx-4,104,12*(rw+gap)+4,14,{f:'#eef2f5',s:'ln',w:1})+BOX(rx-4,182,12*(rw+gap)+4,14,{f:'#eef2f5',s:'ln',w:1});
  b+=T(rx+216,154,'rear manifolds and leak trays face the shared service aisle',{size:11.5,a:'middle',c:'mu'});
  // sensing cables along rack rears
  b+=L([[rx-2,112],[rx+12*(rw+gap),112]],'amb',{w:2.5,dash:'2 4',cap:'round'})+L([[rx-2,189],[rx+12*(rw+gap),189]],'amb',{w:2.5,dash:'2 4',cap:'round'});
  // CDUs
  const cx=680;[0,1,2].forEach(i=>{b+=BOX(cx+i*52,128,44,40,{f:'w',w:1.6})+T(cx+22+i*52,153,'CDU',{size:11,a:'middle',b:1});});
  b+=`<rect x="${cx-8}" y="120" width="164" height="56" fill="none" stroke="${C.amb}" stroke-width="2.5" stroke-dasharray="2 4" stroke-linecap="round" rx="6"/>`;
  b+=T(cx+74,196-4,'CDU location illustrative',{size:11,a:'middle',c:'mu'});
  // zones and modules
  b+=TAG(rx+472,112,'Zone 1','amb','middle',12)+TAG(rx+472,189,'Zone 2','amb','middle',12)+TAG(cx+74,108,'Zone 3','amb','middle',12);
  b+=BOX(40,104,56,90,{f:'w',w:1.6})+T(68,140,'LDM',{size:12,a:'middle',b:1})+T(68,156,'leak',{size:10.5,a:'middle',c:'mu'})+T(68,168,'module',{size:10.5,a:'middle',c:'mu'});
  b+=L([[rx-2,112],[96,112]],'amb',{w:2.5,dash:'2 4',cap:'round'})+L([[rx-2,189],[96,189]],'amb',{w:2.5,dash:'2 4',cap:'round'});
  b+=L([[cx-8,148],[660,148],[660,250],[68,250],[68,194]],'amb',{w:2.5,dash:'2 4',cap:'round'});
  // alarm path
  b+=L([[40,150],[20,150],[20,292],[150,292]],'eq',{w:1.6,end:'ink'});
  b+=BOX(150,272,170,40,{f:'w',w:1.6})+T(235,290,'OOB switch /',{size:12,a:'middle'})+T(235,304,'rack manager [3]',{size:12,a:'middle'});
  b+=L([[320,292],[370,292]],'eq',{w:1.6,end:'ink'})+BOX(370,272,180,40,{f:'w',w:1.6})+T(460,290,'Controls workstation',{size:12,a:'middle'})+T(460,304,'alarm and location',{size:12,a:'middle',c:'mu'});
  b+=L([[550,292],[600,292]],'eq',{w:1.6,end:'ink'})+T(606,288,'Identify zone → alarm operator →',{size:12.5,b:1})+T(606,304,'apply approved isolation sequence',{size:12.5,b:1});
  b+=LEG(28,346,[['cable','leak sensing cable'],['tcs-s','—']].slice(0,1),14);
  b+=NOTE(886,346,'end');
  return svg(900,360,'Fig. 3.8B leak detection plan',b);};

// ---------- 3.9B system overview ----------
figs['9B']=()=>{let b='';
  b+=T(28,28,'Liquid cooling system overview · Dallas hall',{b:1});
  // racks
  b+=BOX(28,60,190,120,{f:'w',w:1.8})+T(123,82,'120 hybrid racks',{size:13,b:1,a:'middle'});
  for(let z=0;z<5;z++) for(let i=0;i<6;i++) b+=`<rect x="${n(44+i*26)}" y="${n(94+z*15)}" width="20" height="10" fill="#d7e5ea" stroke="${C.teal}" stroke-width=".8"/>`;
  b+=T(123,196,'5 zones × 24 racks',{size:12,a:'middle',c:'mu'});
  // TCS
  b+=TCS([[330,98],[218,98]],'s')+TCS([[218,142],[330,142]],'r')+FA(270,98,180,'s')+FA(276,142,0,'r');
  b+=TAG(274,74,'TCS 35 °C','s','middle',12.5)+TAG(274,166,'54.6 °C','r','middle',12.5);
  b+=T(274,206,['10,680 L/min','(178.0 L/s)'],{size:12,a:'middle',c:'mu'});
  // CDUs
  b+=BOX(330,60,170,120,{f:'w',w:1.8})+T(415,82,'CDU banks',{size:13,b:1,a:'middle'});
  for(let z=0;z<5;z++) for(let i=0;i<3;i++) b+=HX(352+i*44,94+z*15,26,11);
  b+=T(415,196,'5 banks × 3 CDUs',{size:12,a:'middle',c:'mu'});
  // FWS
  b+=FWS([[620,98],[500,98]],'s')+FWS([[500,142],[620,142]],'r')+FA(560,98,180,'s')+FA(566,142,0,'r');
  b+=TAG(560,74,'FWS 30 °C','s','middle',12.5)+TAG(560,166,'40 °C','r','middle',12.5);
  b+=T(560,206,['348.8 L/s','example 10 K rise'],{size:12,a:'middle',c:'mu'});
  // plant
  b+=BOX(620,60,250,120,{f:'w',w:1.8})+T(745,98,'Step 4 · facility water plant',{size:13,b:1,a:'middle'})+T(745,122,'14.58 MW liquid load',{size:13,a:'middle'})+T(745,142,'before auxiliary heat',{size:12,a:'middle',c:'mu'});
  // release sequence
  const st=['Rack data sheet','Hydraulic schedule','CDU selection','Step 4 plant load'];
  st.forEach((s,i)=>{const x=28+i*214;b+=BOX(x,238,190,30,{f:'#eef2f5',s:'ln',w:1})+T(x+95,258,s,{size:12.5,a:'middle',b:1});if(i<3) b+=L([[x+190,253],[x+212,253]],'mu',{w:1.6,end:'mu'});});
  b+=LEG(28,296,[['tcs-s','TCS supply'],['tcs-r','TCS return'],['fws-s','FWS supply'],['fws-r','FWS return']],18);
  b+=NOTE(886,296,'end');
  return svg(900,308,'Fig. 3.9B liquid cooling system overview',b);};

for(const [k,f] of Object.entries(figs)){ fs.writeFileSync(path.join(OUT,k+'.svg'),f()); }
console.log('figures:',Object.keys(figs).join(' '));
