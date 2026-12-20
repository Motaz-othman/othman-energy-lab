// Step 4 engineering drawings and charts (Figs 4.1A–4.9B): facility water loops, hybrid heat rejection plant, Dallas results.
// Plain SVG, same symbol set and palette as tools/figures/step-3.mjs. Run: node tools/figures/step-4.mjs   (writes into the Step 4 lesson folder)
// Then crop: node --experimental-websocket tools/figures/fit-viewbox.mjs 14 <the .svg files>, and update the img width/height in tools/lessons/step-4.html.
// Numbers come from the Cooling Plant Selector model (shared/js/cooling-model.js) on the Dallas TMYx year with the Step 1-3 basis; see tools/lessons/step-4.html.
// Conventions: facility water = dashed, condenser water = solid; blue = cooler supply, red = warmer return.
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
const OUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..','public','learn','data-center-cooling-roadmap','step-4-facility-water-plant');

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
const fmt=v=>v.toLocaleString('en-US');
// chart text: bold label in the chart style of the Step 2-3 charts
const CT=(x,y,s,o={})=>T(x,y,s,{size:o.size||16,b:o.b??1,a:o.a,c:o.c||'eq'});
// block with one or two lines of text (fill, text colour)
const BLK=(x,y,w,h,lines,f,tc)=>{const ls=[].concat(lines),fill=C[f]||f,col=tc||'w';let o=`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"/>`;
  const y0=y+h/2-(ls.length-1)*10+6;ls.forEach((s,i)=>{o+=T(x+w/2,y0+i*20,s,{size:i?13:17,b:i?0:1,a:'middle',c:col});});return o;};
// chain of blocks joined by signs: items [lines, fill, textColour], signs between
const CHAIN=(x,y,w,h,gap,items,signs)=>{let o='';items.forEach((it,i)=>{const xx=x+i*(w+gap);o+=BLK(xx,y,w,h,it[0],it[1],it[2]);
  if(i<items.length-1) o+=T(xx+w+gap/2,y+h/2+8,signs[i],{size:24,b:1,a:'middle',c:'eq'});});return o;};
const AUX='#ccdce4';

// ---------- 4.1A plant loads: IT heat plus the pumps and fans on each loop ----------
figs['1A']=()=>{let b='';
  b+=CT(24,34,'Liquid loop · 30 / 40 °C',{size:15});
  b+=CHAIN(24,46,176,66,40,[[['14,580 kW','IT to liquid'],'eq'],[['81 kW','CDU pumps'],AUX,'eq'],[['299 kW','FWS pumps'],AUX,'eq'],[['14,960 kW','loop chiller load'],'teal']],['+','+','=']);
  b+=CT(24,150,'Air loop · 20 / 30 °C',{size:15});
  b+=CHAIN(24,162,176,66,40,[[['5,370 kW','IT to air'],'eq'],[['197 kW','fan walls'],AUX,'eq'],[['110 kW','FWS pumps'],AUX,'eq'],[['5,677 kW','loop chiller load'],'teal']],['+','+','=']);
  return svg(900,250,'Plant loads: IT heat plus pump and fan heat on each loop',b);};

// ---------- 4.2A the two facility water loops ----------
figs['2A']=()=>{let b='';
  // plant
  b+=BOX(24,46,250,262,{w:2})+T(149,72,'Facility water plant',{size:14,b:1,a:'middle'});
  b+=BOX(40,90,218,52,{f:'#eef2f5',s:'ln',w:1})+T(149,112,'Liquid loop chillers',{size:12.5,a:'middle',b:1})+T(149,130,'3 + 1 × 5,500 kW',{size:12.5,a:'middle'});
  b+=BOX(40,152,218,52,{f:'#eef2f5',s:'ln',w:1})+T(149,174,'Air loop chillers',{size:12.5,a:'middle',b:1})+T(149,192,'2 + 1 × 3,000 kW',{size:12.5,a:'middle'});
  b+=BOX(40,214,218,40,{f:'#eef2f5',s:'ln',w:1})+T(149,239,'Free-cooling plate exchangers',{size:12.5,a:'middle',b:1});
  b+=T(149,282,['Heat rejected to dry coolers','and cooling towers (4.4)'],{size:12,a:'middle',c:'mu'});
  // liquid loop
  const yS1=104,yR1=140,yS2=220,yR2=256,X0=274,X1=640;
  b+=FWS([[X0,yS1],[X1,yS1]],'s')+FWS([[X1,yR1],[X0,yR1]],'r');
  b+=PUMP(380,yS1,0)+FA(520,yS1,0,'s')+FA(520,yR1,180,'r');
  b+=TAG(450,yS1-26,'30 °C supply','s')+TAG(450,yR1+26,'40 °C return','r');
  b+=T(580,yS1+24,'357.9 L/s',{size:12.5,a:'middle',c:'mu'});
  b+=BOX(X1,76,236,92,{w:2})+T(758,102,'CDU bank',{size:14,b:1,a:'middle'})+T(758,124,'15 CDUs in 5 zones',{size:12.5,a:'middle'})+T(758,146,'14.58 MW + 81 kW pumps',{size:12.5,a:'middle',c:'mu'});
  // air loop
  b+=FWS([[X0,yS2],[X1,yS2]],'s')+FWS([[X1,yR2],[X0,yR2]],'r');
  b+=PUMP(380,yS2,0)+FA(520,yS2,0,'s')+FA(520,yR2,180,'r');
  b+=TAG(450,yS2-26,'20 °C supply','s')+TAG(450,yR2+26,'30 °C return','r');
  b+=T(580,yS2+24,'135.8 L/s',{size:12.5,a:'middle',c:'mu'});
  b+=BOX(X1,192,236,92,{w:2})+T(758,218,'Fan wall coils',{size:14,b:1,a:'middle'})+T(758,240,'13 units, 12 duty',{size:12.5,a:'middle'})+T(758,262,'5.37 MW + 197 kW fans',{size:12.5,a:'middle',c:'mu'});
  b+=LEG(24,340,[['fws-s','facility water supply'],['fws-r','facility water return'],['pump','loop pumps']],22);
  b+=NOTE(876,340,'end');
  return svg(900,352,'Two facility water loops: liquid loop to the CDUs, air loop to the fan wall coils',b);};

// ---------- 4.2B draw-through fan wall: coil, then fans; counterflow temperature check ----------
figs['2B']=()=>{let b='<g transform="translate(100 0)">';
  const x0=250,x1=470,y0=48,y1=150;
  b+=BOX(x0,y0,x1-x0,y1-y0,{w:2});
  for(let x=x0+16;x<x1;x+=16) b+=`<path d="M${x} ${y0+6}V${y1-6}" stroke="${C.ln}" stroke-width="1"/>`;
  b+=T((x0+x1)/2,y0-12,'Chilled-water coil',{size:13,b:1,a:'middle'});
  // fans after the coil
  const fx=600;b+=BOX(fx-34,y0,68,y1-y0,{w:2});
  [76,122].forEach(y=>{b+=`<circle cx="${fx}" cy="${y}" r="19" fill="${C.w}" stroke="${C.eq}" stroke-width="1.6"/><path d="M${fx-13} ${y}H${fx+13}M${fx} ${y-13}V${y+13}" stroke="${C.eq}" stroke-width="1.3"/>`;});
  b+=T(fx,y0-12,'Fans + 0.4 K',{size:13,b:1,a:'middle'});
  [80,100,120].forEach(y=>{b+=AIR(80,y-10,x0-6,y-10,'ra');b+=AIR(x1+6,y-10,fx-40,y-10,'sa');b+=AIR(fx+40,y-10,770,y-10,'sa');});
  b+=T(70,72,['Mixed return air','34.8 °C','at the coil inlet'],{size:13,a:'end',c:'r',b:1});
  b+=TAG((x1+fx-34)/2,y1+2,'23.6 °C','s','middle',13);
  b+=T(780,72,['Supply air','24.0 °C','at the discharge'],{size:13,c:'s',b:1});
  // water right to left (counterflow)
  b+=FWS([[560,186],[x1,186],[x1,y1]],'s')+FWS([[x0,y1],[x0,186],[60,186]],'r');
  b+=FA(520,186,180,'s')+FA(150,186,180,'r');
  b+=TAG(520,212,'water in 20 °C','s')+TAG(150,212,'water out 30 °C','r');
  b+=T(460,250,'cold end 23.6 − 20 = 3.6 K',{size:13,c:'eq',b:1});
  b+=T(60,250,'hot end 34.8 − 30 = 4.8 K',{size:13,c:'eq',b:1})+'</g>';
  return svg(1000,266,'Draw-through fan wall: coil cools 34.8 to 23.6 °C, fans add 0.4 K to 24.0 °C supply, on 20 / 30 °C water',b);};

// ---------- 4.3A seven plants: annual energy and water (Dallas, Selector) ----------
const PLANTS=[['Air-cooled chillers',16472,0],['Air-cooled + dry coolers',10506,0],['Air-cooled + adiabatic pads',9842,16.9],['Water-cooled + dry coolers',10588,0],
  ['Water-cooled + adiabatic',9661,43.4],['Water-cooled + towers',6665,331.5],['Water-cooled + hybrid',7412,104.1,1]];
figs['3A']=()=>{let b='';
  const E0=270,EW=230,W0=620,WW=200,top=58,rh=38;
  b+=CT(E0,34,'Annual cooling energy, MWh',{size:14});
  b+=CT(W0,34,'Annual water, thousand m³',{size:14});
  PLANTS.forEach(([lab,e,w,sel],i)=>{const y=top+i*rh;
    b+=T(250,y+18,lab,{size:14,a:'end',b:sel?1:0,c:sel?'teal':'eq'});
    b+=`<rect x="${E0}" y="${y}" width="${n(e/16472*EW)}" height="26" fill="${sel?C.teal:'#5d7a90'}"/>`+T(E0+e/16472*EW+8,y+18,fmt(e),{size:14,b:1,c:'eq'});
    b+=w>0?`<rect x="${W0}" y="${y}" width="${n(Math.max(2,w/331.5*WW))}" height="26" fill="${sel?C.teal:C.sa}"/>`+T(W0+Math.max(2,w/331.5*WW)+8,y+18,w.toFixed(1),{size:14,b:1,c:'eq'}):T(W0,y+18,'none',{size:14,c:'mu'});
  });
  return svg(900,top+7*rh+10,'Seven heat rejection plants for Dallas: annual cooling energy and water',b);};

// ---------- 4.4A hybrid plant: dry coolers ahead of the towers, free-cooling exchanger and chillers (liquid loop shown) ----------
figs['4A']=()=>{let b='';
  // outdoor equipment
  const fan=(x,y)=>`<circle cx="${x}" cy="${y}" r="11" fill="${C.w}" stroke="${C.eq}" stroke-width="1.4"/><path d="M${x-8} ${y}H${x+8}M${x} ${y-8}V${y+8}" stroke="${C.eq}" stroke-width="1.2"/>`;
  b+=BOX(110,52,210,66,{w:2})+T(215,90,'Dry coolers',{size:14,b:1,a:'middle'});
  [140,180,250,290].forEach(x=>{b+=fan(x,52);});
  b+=BOX(450,52,210,66,{w:2})+T(555,90,'Cooling towers',{size:14,b:1,a:'middle'});
  [490,555,620].forEach(x=>{b+=fan(x,52);});
  // condenser water: warm return up to the dry coolers, through the towers, cold supply down to the plant
  const yRh=208,ySh=244;
  b+=TCS([[60,yRh],[60,86],[110,86]],'r')+TCS([[320,86],[450,86]],'r')+TCS([[660,86],[800,86],[800,ySh],[250,ySh]],'s');
  b+=FA(60,150,-90,'r')+FA(385,86,0,'r')+FA(730,86,0,'s')+FA(800,170,90,'s')+FA(700,ySh,180,'s');
  b+=PUMP(760,ySh,180)+T(760,ySh+30,'CW pumps',{size:12,a:'middle',c:'mu'});
  b+=TCS([[640,yRh],[60,yRh]],'r')+FA(500,yRh,180,'r');
  b+=TAG(385,110,'dry section first','r','middle',12.5);
  // plant room
  b+=BOX(36,180,812,300,{f:'none',s:'ln',w:1.2,dash:'6 4'})+T(48,468,'Plant room',{size:12,c:'mu'});
  // free-cooling exchanger
  const hx={x:560,y:300,w:44,h:56};
  b+=HX(hx.x,hx.y,hx.w,hx.h)+T(hx.x+hx.w/2,hx.y+hx.h+20,['Free-cooling','plate exchanger'],{size:12,a:'middle',c:'mu'});
  // chiller: evaporator (bottom) and condenser (top)
  const ch={x:260,y:290,w:130,h:76};
  b+=BOX(ch.x,ch.y,ch.w,ch.h,{w:2})+L([[ch.x,ch.y+ch.h/2],[ch.x+ch.w,ch.y+ch.h/2]],'ln',{w:1})+T(ch.x+ch.w/2,ch.y+22,'condenser',{size:11.5,a:'middle',c:'mu'})+T(ch.x+ch.w/2,ch.y+ch.h-12,'evaporator',{size:11.5,a:'middle',c:'mu'});
  b+=T(ch.x+ch.w/2,ch.y+ch.h+20,['Chillers','3 + 1 × 5,500 kW'],{size:12,a:'middle',c:'mu'});
  // CW branches (supply from the lower header, return to the upper header), with line hops where they cross
  const hop=(x,y)=>`<rect x="${x-5}" y="${y-4}" width="10" height="8" fill="${C.bg}"/>`;
  b+=TCS([[hx.x+12,ySh],[hx.x+12,hx.y]],'s')+TCS([[hx.x+32,hx.y],[hx.x+32,yRh]],'r')+hop(hx.x+32,ySh)+TCS([[hx.x+32,ySh-6],[hx.x+32,ySh+6]],'r');
  b+=TCS([[ch.x+40,ySh],[ch.x+40,ch.y]],'s')+TCS([[ch.x+90,ch.y],[ch.x+90,yRh]],'r')+hop(ch.x+90,ySh)+TCS([[ch.x+90,ySh-6],[ch.x+90,ySh+6]],'r');
  b+=VALVE(hx.x+12,272,{v:1})+VALVE(ch.x+40,268,{v:1});
  // facility water (liquid loop): 40 °C return through the exchanger, then the chiller evaporator, 30 °C supply out
  const yFr=336,yFs=436;
  b+=FWS([[880,yFr],[hx.x+hx.w,yFr]],'r')+FWS([[hx.x,yFr],[ch.x+ch.w,yFr]],'r')+FWS([[ch.x,yFr+12],[220,yFr+12],[220,yFs],[880,yFs]],'s');
  b+=FA(720,yFr,180,'r')+FA(480,yFr,180,'r')+FA(640,yFs,0,'s');
  b+=TAG(760,yFr-22,'40 °C from CDUs','r','middle',12.5)+TAG(760,yFs-22,'30 °C to CDUs','s','middle',12.5);
  b+=T(36,512,'Air loop: same arrangement, chillers 2 + 1 × 3,000 kW at 20 / 30 °C.',{size:12.5,c:'mu'});
  b+=LEG(36,542,[['tcs-s','condenser water supply'],['tcs-r','condenser water return'],['fws-s','facility supply'],['fws-r','facility return'],['valve','isolation']],16);
  b+=NOTE(876,512,'end');
  return svg(900,560,'Hybrid plant: dry coolers ahead of cooling towers, free-cooling exchanger and chillers on the liquid loop',b);};

// ---------- 4.4B hours with the towers off, by month ----------
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
figs['4B']=()=>{let b='';
  const off=[625,486,170,101,32,0,0,0,0,10,288,525],x0=60,bw=52,gap=13,base=196,sc=150/744;
  b+=L([[x0-10,base],[x0+12*(bw+gap),base]],'ln',{w:1.2});
  off.forEach((v,i)=>{const x=x0+i*(bw+gap),h=v*sc;
    b+=`<rect x="${x}" y="${n(base-150)}" width="${bw}" height="150" fill="#e4ebf0"/>`;
    if(v) b+=`<rect x="${x}" y="${n(base-h)}" width="${bw}" height="${n(h)}" fill="${C.teal}"/>`;
    b+=T(x+bw/2,base-h-8,String(v),{size:13,a:'middle',b:1,c:'eq'})+T(x+bw/2,base+20,MON[i],{size:13,a:'middle',c:'mu'});});
  b+=T(x0-10,32,'Towers off: 2,237 h a year (26 %)',{size:15,b:1,c:'eq'});
  return svg(900,228,'Hours each month with the dry coolers alone and the cooling towers off',b);};

// ---------- 4.5A operating hours by month, liquid loop and air loop ----------
figs['5A']=()=>{let b='';
  const LQ={f:[744,672,744,720,650,340,158,122,565,744,720,744],p:[0,0,0,0,94,380,586,622,155,0,0,0],m:[0,0,0,0,0,0,0,0,0,0,0,0]};
  const AR={f:[715,578,396,236,55,0,0,0,7,172,467,675],p:[29,94,348,484,595,340,158,122,558,572,253,69],m:[0,0,0,0,94,380,586,622,155,0,0,0]};
  const panel=(x0,title,D)=>{let o=CT(x0,34,title,{size:14});const bw=26,gap=8,base=210,sc=160/744;
    o+=L([[x0-4,base],[x0+12*(bw+gap),base]],'ln',{w:1.2});
    for(let i=0;i<12;i++){const x=x0+i*(bw+gap);let y=base;
      [['f',C.teal],['p',C.sa],['m',C.eq]].forEach(([k,c])=>{const h=D[k][i]*sc;if(h>0){o+=`<rect x="${x}" y="${n(y-h)}" width="${bw}" height="${n(h)}" fill="${c}"/>`;y-=h;}});
      o+=T(x+bw/2,base+18,MON[i][0],{size:12.5,a:'middle',c:'mu'});}
    return o;};
  b+=panel(36,'Liquid loop · 30 / 40 °C',LQ)+panel(476,'Air loop · 20 / 30 °C',AR);
  const lg=(x,c,s)=>`<rect x="${x}" y="246" width="18" height="14" fill="${c}"/>`+T(x+26,258,s,{size:12.5,c:'mu'});
  b+=lg(36,C.teal,'full free cooling')+lg(206,C.sa,'partial free cooling')+lg(390,C.eq,'chillers only');
  return svg(900,272,'Monthly hours of full free cooling, partial free cooling and chillers only, by loop',b);};

// ---------- 4.5B free-cooling fraction at Case B ----------
figs['5B']=()=>{let b='';
  b+=CHAIN(24,40,150,62,28,[[['26.6 °C','wet-bulb'],'eq'],[['+ 5.56 K','tower approach'],AUX,'eq'],[['+ 1.5 K','exchanger'],AUX,'eq'],[['33.66 °C','water to the loop'],'s'],[['63.4 %','liquid loop free'],'teal']],['→','→','→','→']);
  return svg(900,130,'Free cooling at Case B: wet-bulb plus approaches gives the water temperature and the free-cooling fraction',b);};

// ---------- 4.6A chillers at Case B: installed units and load ----------
figs['6A']=()=>{let b='';
  const row=(y,title,units,cap,run,plr,load)=>{let o=CT(24,y-14,title,{size:14});const w=150,h=54,gap=18;
    for(let i=0;i<units;i++){const x=24+i*(w+gap),st=i<run?'run':i===units-1?'standby':'idle';
      o+=`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${st==='standby'?C.w:'#e4ebf0'}" stroke="${C.eq}" stroke-width="1.6"${st==='standby'?' stroke-dasharray="6 4"':''}/>`;
      if(st==='run') o+=`<rect x="${x}" y="${y}" width="${n(w*plr)}" height="${h}" fill="${C.teal}"/>`;
      o+=T(x+w/2,y+h+18,st==='run'?`running ${(plr*100).toFixed(1)} %`:st,{size:12.5,a:'middle',c:'mu'})+`<rect x="${x+w/2-42}" y="${y+16}" width="84" height="23" rx="3" fill="${C.w}"/>`+T(x+w/2,y+33,fmt(cap)+' kW',{size:14,a:'middle',b:1,c:'eq'});}
    o+=T(24+4*(w+gap)+8,y+24,'chiller load',{size:12.5,c:'mu'})+T(24+4*(w+gap)+8,y+44,fmt(load)+' kW',{size:16,b:1,c:'eq'});
    return o;};
  b+=row(44,'Liquid loop · 63.4 % free cooled',4,5500,2,0.498,5475);
  b+=row(166,'Air loop · no free cooling',3,3000,2,0.946,5677);
  return svg(900,252,'Chillers at Case B: installed duty and standby units, running units and load',b);};

// ---------- 4.7A heat rejected at Case B ----------
figs['7A']=()=>{let b='';
  b+=CHAIN(24,40,176,66,40,[[['14,960 kW','liquid loop'],'eq'],[['5,677 kW','air loop'],'eq'],[['918 kW','compressors'],AUX,'eq'],[['21,555 kW','heat rejected'],'r']],['+','+','=']);
  return svg(900,134,'Heat rejected at Case B: both loop loads plus compressor power',b);};

// ---------- 4.8A cooling tower water balance at the design hour ----------
figs['8A']=()=>{let b='';
  const x0=330,x1=570,y0=96,y1=236;
  b+=`<path d="M${x0} ${y1}L${x0+18} ${y0}H${x1-18}L${x1} ${y1}Z" fill="${C.w}" stroke="${C.eq}" stroke-width="2"/>`;
  b+=`<rect x="${x0+4}" y="${y1-30}" width="${x1-x0-8}" height="26" fill="#d6e6ee"/>`+T((x0+x1)/2,y1-12,'basin',{size:12,a:'middle',c:'mu'});
  b+=T((x0+x1)/2,152,'Cooling towers',{size:14,b:1,a:'middle'})+T((x0+x1)/2,172,'927.5 L/s, 5.56 K range',{size:12.5,a:'middle',c:'mu'});
  b+=L([[450,y0-4],[450,40]],'sa',{w:3,end:'sa'})+T(438,52,'Evaporation 37.1 m³/h',{size:14,b:1,c:'s',a:'end'});
  b+=L([[x1-30,y0-4],[x1+20,58]],'ln',{w:1.6,dash:'4 3',end:'mu'})+T(x1+28,64,['Drift: not counted','(0.001–0.005 % of flow)'],{size:12,c:'mu'});
  b+=L([[x1,y1-16],[760,y1-16]],'r',{w:3,end:'r'})+T(770,y1-12,['Blowdown','12.4 m³/h'],{size:14,b:1,c:'r'});
  b+=L([[140,y1-16],[x0,y1-16]],'s',{w:3,end:'s'})+T(130,y1-12,['Make-up','49.5 m³/h'],{size:14,b:1,c:'s',a:'end'});
  return svg(900,262,'Cooling tower water balance at the design hour: make-up equals evaporation plus blowdown',b);};

// ---------- 4.9A annual cooling energy by component ----------
figs['9A']=()=>{let b='';
  const R=[['Pumps (facility + condenser)',2933,C.s],['Heat rejection fans',1742,C.sa],['Chillers',1490,C.eq],['CDU pumps + fan walls',1247,C.teal]];
  R.forEach(([l,v,c],i)=>{const y=24+i*44;b+=T(270,y+19,l,{size:14,a:'end',c:'eq'})+`<rect x="286" y="${y}" width="${n(v/2933*470)}" height="28" fill="${c}"/>`+T(286+v/2933*470+10,y+20,fmt(v)+' MWh',{size:14,b:1,c:'eq'});});
  b+=T(286,218,'Total 7,412 MWh a year at 80 % usual IT load',{size:14,b:1,c:'eq'});
  return svg(900,232,'Annual cooling energy by component',b);};

// ---------- 4.9B facility water system overview ----------
figs['9B']=()=>{let b='';
  b+=BOX(28,60,180,128,{f:'w',w:1.8})+T(118,84,'Data hall',{size:13,b:1,a:'middle'})+T(118,108,['120 hybrid racks','250 air-cooled racks','19.95 MW IT'],{size:12.5,a:'middle'});
  // loops
  b+=FWS([[330,86],[208,86]],'s')+FWS([[208,112],[330,112]],'r')+FA(268,86,180,'s')+FA(274,112,0,'r');
  b+=FWS([[330,146],[208,146]],'s')+FWS([[208,172],[330,172]],'r')+FA(268,146,180,'s')+FA(274,172,0,'r');
  b+=T(269,74,'liquid 30 / 40 °C',{size:12,a:'middle',c:'mu'})+T(269,200,'air 20 / 30 °C',{size:12,a:'middle',c:'mu'});
  b+=BOX(330,60,220,128,{f:'w',w:1.8})+T(440,84,'Chillers and exchangers',{size:13,b:1,a:'middle'})+T(440,108,['4 × 5,500 kW liquid loop','3 × 3,000 kW air loop','N+1 on each loop'],{size:12.5,a:'middle'});
  b+=TCS([[668,98],[550,98]],'s')+TCS([[550,150],[668,150]],'r')+FA(604,98,180,'s')+FA(614,150,0,'r');
  b+=T(609,124,'927.5 L/s',{size:12,a:'middle',c:'mu'});
  b+=BOX(668,60,204,128,{f:'w',w:1.8})+T(770,84,'Heat rejection',{size:13,b:1,a:'middle'})+T(770,108,['dry coolers + towers','21.6 MW at Case B','104,054 m³ water a year'],{size:12.5,a:'middle'});
  const st=['Load schedule','Plant comparison','Chiller and tower bids','Step 5 calculations'];
  st.forEach((s,i)=>{const x=28+i*214;b+=BOX(x,238,190,30,{f:'#eef2f5',s:'ln',w:1})+T(x+95,258,s,{size:12.5,a:'middle',b:1});if(i<3) b+=L([[x+190,253],[x+212,253]],'mu',{w:1.6,end:'mu'});});
  b+=LEG(28,296,[['fws-s','facility supply'],['fws-r','facility return'],['tcs-s','condenser supply'],['tcs-r','condenser return']],18);
  b+=NOTE(886,296,'end');
  return svg(900,308,'Facility water system overview, Dallas hall',b);};

fs.mkdirSync(OUT,{recursive:true});
for(const [k,f] of Object.entries(figs)){ fs.writeFileSync(path.join(OUT,k+'.svg'),f()); }
console.log('figures:',Object.keys(figs).join(' '));
