// ---------- schematic of each system, drawn as in White Paper 1, Figure A1 ----------
// data hall | plant | outdoors; one row per loop (liquid, air), each with its own chillers and plate heat exchanger
// water-cooled: loop return -> plate HX (free cooling) -> chiller evaporator -> supply; condenser water in parallel to the HXs and the condensers
// air-cooled: loop return -> (free-cooling dry cooler) -> chiller evaporator -> supply
const SCHEM_CSS=`.schem text{fill:var(--text);font-size:20px;font-weight:400}
.schem .b{font-weight:700;font-size:22px}.schem .m{fill:var(--text2)}.schem .z{fill:var(--text2);font-weight:700;font-size:22px}
.schem .it{font-style:italic;fill:var(--text2)}.schem .bg{fill:color-mix(in srgb,#2f7f95 8%,var(--surface))}
.schem .halo{stroke:color-mix(in srgb,#2f7f95 8%,var(--surface));stroke-width:17;fill:none}
.schem .wall{stroke:var(--text2);stroke-width:6}.schem .fr{fill:none;stroke:var(--grey2);stroke-width:3}
.schem .eq{fill:var(--surface);stroke:var(--text);stroke-width:3;stroke-linejoin:round}.schem .hx{stroke:var(--grey2);stroke-width:3}
.schem .ln{fill:none;stroke-width:7;stroke-linejoin:round}.schem .ln.th{stroke-width:5}
.schem .ret{stroke:#dc4438}.schem .sup{stroke:#1f6fd0}.schem .cool{stroke:#d6339b}.schem .warm{stroke:#e98a22}.schem .rf{stroke:#22a06b;stroke-width:4}
.schem .fret{fill:#dc4438}.schem .fsup{fill:#1f6fd0}.schem .fcool{fill:#d6339b}.schem .fwarm{fill:#e98a22}.schem .frf{fill:#22a06b}
.schem text.fret,.schem text.fsup,.schem text.fcool,.schem text.fwarm{font-weight:700}
.schem .heat{fill:none;stroke:#f0988f;stroke-width:4;stroke-linecap:round;stroke-linejoin:round}.schem .air{fill:none;stroke:#7cc4e6;stroke-width:4;stroke-linecap:round;stroke-linejoin:round}
.schem .blade{fill:var(--text2)}.schem .basin{fill:#cfe8f6;stroke:var(--text);stroke-width:3}.schem .pad{fill:#cfe8f6;stroke:#7f93a5;stroke-width:2}
.schem .spray{stroke:#3aa7dc;stroke-width:3;stroke-dasharray:3 4}.schem .drop{fill:#3fb0ea;stroke:#1f6fd0;stroke-width:2}`;

const WATER_TAG={acc:'No water',accfc:'No water',adia:'Water: pads',wcc:'Water: evaporation',hyb:'Water: tower share',wcdc:'No water',acad:'Water: pads, hot hours'};

function schematic(id){
  const ac=id==='acc'||id==='accfc'||id==='acad', W=1560, Y1=ac?128:110, STEP=298;
  const loops=P.loops.filter(L=>L.Q>0), tot=loops.reduce((s,L)=>s+L.Q,0), Yend=Y1+(loops.length-1)*STEP;
  const H=ac?Yend+(id==='acad'?298:250):Y1+STEP+340;
  const t=(x,y,s,c='',a='start')=>`<text class="${c}" x="${x}" y="${y}" text-anchor="${a}">${s}</text>`;
  const ln=(d,c)=>`<path class="ln ${c}" d="${d}"/>`;
  const over=(d,c)=>`<path class="halo" d="${d}"/>`+ln(d,c);                  // line that passes over others, with a gap
  const arR=(x,y,c)=>`<path class="${c}" d="M${x} ${y-13}L${x+25} ${y}L${x} ${y+13}z"/>`, arL=(x,y,c)=>`<path class="${c}" d="M${x} ${y-13}L${x-25} ${y}L${x} ${y+13}z"/>`;
  const coil=(x,y,w,h)=>`<rect class="hx" fill="url(#sc-h)" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  const poly=p=>`<path class="hx" fill="url(#sc-h)" d="M${p.map(q=>q.join(' ')).join('L')}z"/>`;
  const fan=(x,y,r=23)=>`<circle class="eq" cx="${x}" cy="${y}" r="${r}"/>`+[20,140,260].map(a=>`<path class="blade" transform="translate(${x},${y}) rotate(${a})" d="M0 0L${r-5} -6L${r-5} 6z"/>`).join('');
  const heat=(x,y,h=46)=>[-16,0,16].map(k=>`<path class="heat" d="M${x+k} ${y}c-9 ${-h/4} 9 ${-h/4} 0 ${-h/2}s9 ${-h/4} 0 ${-h/2}M${x+k-7} ${y-h+7}L${x+k} ${y-h}L${x+k+7} ${y-h+7}"/>`).join('');
  const airL=(x,y)=>`<path class="air" d="M${x+50} ${y}c-8 -9 -16 -9 -24 0s-16 8 -24 0M${x+11} ${y-8}L${x+1} ${y}L${x+12} ${y+7}"/>`;
  const airR=(x,y)=>`<path class="air" d="M${x-50} ${y}c8 -9 16 -9 24 0s16 8 24 0M${x-11} ${y-8}L${x-1} ${y}L${x-12} ${y+7}"/>`;
  const pad=(x,y,h)=>`<rect class="pad" x="${x}" y="${y}" width="13" height="${h}"/><rect fill="url(#sc-d)" x="${x}" y="${y}" width="13" height="${h}"/>`;
  const drop=(x,y,s)=>`<path class="drop" d="M${x} ${y-24}C${x+5} ${y-13} ${x+12} ${y-8} ${x+12} ${y}A12 12 0 0 1 ${x-12} ${y}C${x-12} ${y-8} ${x-5} ${y-13} ${x} ${y-24}z"/>`+t(x+22,y+4,s,'fsup');
  const comp=(x,y)=>`<circle class="eq" cx="${x}" cy="${y}" r="17"/><path fill="none" style="stroke:var(--text);stroke-width:2.5;stroke-linejoin:round" d="M${x-7} ${y-9}L${x+11} ${y}L${x-7} ${y+9}z"/>`;
  // V-shaped coils in a casing x..x+w, y..y+h (c = coil thickness)
  const vee=(x,y,w,h,c)=>poly([[x,y],[x+c,y],[x+w/2-5,y+h],[x+w/2-5-c,y+h]])+poly([[x+w-c,y],[x+w,y],[x+w/2+5+c,y+h],[x+w/2+5,y+h]]);
  const cooler=(x,y,w,h)=>`<rect class="eq" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  const tower=(cx,top,bot,ht,hb,bas)=>{ const fy=top+(bot-top)*0.46, fh=(bot-top)*0.33, hw=ht+(hb-ht)*0.46-5;
    return `<path class="eq" d="M${cx-ht} ${top}H${cx+ht}L${cx+hb} ${bot}H${cx-hb}z"/><rect class="hx" fill="url(#sc-x)" x="${cx-hw}" y="${fy}" width="${2*hw}" height="${fh}"/>`
      +[-.8,-.4,0,.4,.8].map(k=>`<path class="spray" d="M${cx+k*ht*0.95} ${fy-12}v${-(bot-top)*0.1}"/>`).join('')
      +`<rect class="basin" x="${cx-hb-9}" y="${bot}" width="${2*hb+18}" height="${bas}"/>`+fan(cx,top,25); };

  const w2=ac?(id==='acc'?660:640):1085, yR=i=>Y1+i*STEP+62, yS=i=>Y1+i*STEP+150;
  let g=`<rect class="bg" width="${W}" height="${H}" rx="22"/><path class="wall" d="M338 14V${H-16}M${w2} 14V${H-16}"/>`
    +t(30,40,'Data hall','z')+t(362,40,'Plant','z')+t(w2+24,40,'Outdoors','z')+t(W-24,40,WATER_TAG[id],WATER_TAG[id]==='No water'?'z':'b fsup','end');
  const cx0=id==='acc'?900:1150;                                              // air-cooled chiller casing
  const hxX=i=>520+i*70, evX=ac?cx0+33:724;
  // loop pipes
  loops.forEach((L,i)=>{ g+=ln(`M247 ${yR(i)}H${evX}`,'ret')+ln(`M247 ${yS(i)}H${evX}`,'sup')+arR(290,yR(i),'fret')+arL(316,yS(i),'fsup')
    +t(364,yR(i)-13,`Return ${L.Tr} °C`,'b fret')+t(364,yS(i)+27,`Supply ${L.Ts} °C`,'b fsup'); });
  if(!ac){
    // condenser water: cool headers first, then the warm ones over them
    const xw=1010, xc=1055, fs=Y1+STEP+268, fr=fs+36, cr=Y1+105, cs=id==='hyb'?Y1+STEP+143:Y1+STEP+95, ex=id==='hyb'?1445:1350;
    loops.forEach((L,i)=>{ g+=over(`M${hxX(i)+11} ${yR(i)}V${fs}`,'cool th'); });
    loops.forEach((L,i)=>{ g+=ln(`M940 ${yS(i)}H${xc}`,'cool'); });
    g+=ln(`M${hxX(0)+8.5} ${fs}H${xc}`,'cool th')+ln(`M${xc} ${yS(0)-3.5}V${fs+2.5}`,'cool')+ln(`M${xc} ${cs}H${ex}`,'cool');
    loops.forEach((L,i)=>{ g+=over(`M${hxX(i)+37} ${yR(i)}V${fr}`,'warm th'); });
    g+=over(`M${xw} ${yR(0)+12}V${fr}`,'warm')+ln(`M${xw} ${yR(0)-3.5}V${yR(0)+16}`,'warm')+ln(`M${xw} ${cr}H${id==='hyb'?1280:1350}`,'warm')+ln(`M${hxX(0)+34.5} ${fr}H${xw+3.5}`,'warm th');
    loops.forEach((L,i)=>{ g+=ln(`M940 ${yR(i)}H${xw}`,'warm'); });
    g+=arR(id==='hyb'?1190:1200,cr,'fwarm')+arL(1210,cs,'fcool')+t(1098,cr-15,'CW return','fwarm')+t(1098,cs+29,'CW supply','fcool')
      +t(800,fs-11,'Free-cooling supply (cool)','fcool','middle')+t(800,fr+25,'Free-cooling return (warm)','fwarm','middle');
    // outdoor heat rejection
    const note=(x,s)=>drop(x,Y1+STEP+215,s);
    if(id==='wcc') g+=tower(1350,180,485,95,122,50)+heat(1350,148)+t(1385,125,'Heat and vapour','fret')+airR(1228,455)+airL(1474,455)+t(1350,570,'Cooling tower','b','middle')+note(1262,'Make-up water');
    if(id==='adia'||id==='wcdc'){ const wet=id==='adia';
      g+=cooler(1240,180,245,360)+vee(1260,206,205,306,9)+fan(1300,180)+fan(1425,180)+heat(1362,148)+t(1394,125,'Heat to ambient','fret')+airL(wet?1503:1490,400)
        +(wet?pad(1227,186,348)+pad(1485,186,348):'')+t(1362,575,wet?'Adiabatic cooler':'Dry cooler (closed loop)','b','middle')+(wet?note(1262,'Pad water in hot hours'):''); }
    if(id==='hyb') g+=ln('M1335 345H1362V398H1420','warm')+cooler(1225,170,115,195)+vee(1236,188,93,160,8)+fan(1282,170)+heat(1282,138)+t(1282,392,'Dry section','','middle')+airL(1346,270)
        +tower(1445,325,530,62,80,36)+arR(1366,398,'fwarm')+heat(1445,292)+t(1445,594,'Tower','','middle')+drop(1130,Y1+STEP+225,'Make-up, tower only');
  }
  // equipment of each loop
  loops.forEach((L,i)=>{ const Y=Y1+i*STEP, liq=L.name==='LC';
    g+=`<rect class="fr" x="30" y="${Y}" width="254" height="210" rx="8"/>`+t(46,Y+32,liq?'CDUs (liquid)':'Fan walls (air)','b')+t(46,Y+66,`${Math.round(100*L.Q/tot)}% of IT heat`,'m')+coil(199,Y+48,48,115);
    if(!ac){
      const x=hxX(i); g+=`<rect class="hx" fill="url(#sc-v)" x="${x}" y="${Y+26}" width="48" height="71"/>`+t(x+24,Y+16,'Plate HX','','middle')
        +`<rect class="fr" x="690" y="${Y+6}" width="288" height="198" rx="8"/>`+t(834,Y+33,'Water-cooled chiller','b','middle')
        +ln(`M758 ${Y+71}H911`,'rf')+ln(`M758 ${Y+142}H911`,'rf')+comp(834,Y+71)+arL(846,Y+142,'frf')+coil(724,Y+48,34,115)+coil(911,Y+48,34,115)+t(741,Y+188,'Evap.','m','middle')+t(928,Y+188,'Cond.','m','middle');
    } else {
      const x=cx0;
      if(id!=='acc') g+=cooler(700,Y+24,172,78)+vee(714,Y+32,144,62,10)+fan(786,Y+24)+heat(786,Y-10,44)+airL(880,Y+84)+t(786,Y+126,'Free-cooling dry cooler','','middle');
      g+=`<rect class="fr" x="${x}" y="${Y+6}" width="300" height="198" rx="8"/>`+ln(`M${x+67} ${Y+71}H${x+170}`,'rf')+ln(`M${x+67} ${Y+142}H${x+188}`,'rf')+comp(x+116,Y+71)+arL(x+128,Y+142,'frf')
        +coil(x+33,Y+48,34,115)+vee(x+160,Y+30,112,156,18)+fan(x+216,Y+6)+heat(x+216,Y-26,42)+(id==='acad'?pad(x+280,Y+36,152):'')+airL(x+306,Y+105)
        +t(x+50,Y+188,'Evap.','m','middle')+t(x,Y+232,'Air-cooled chiller','b');
    }
  });
  if(id==='acc') g+=t(499,Yend>Y1?380:Y1+101,'No free cooling:','it','middle')+t(499,Yend>Y1?404:Y1+125,'compressors run all year','it','middle');
  if(id==='acad') g+=drop(1164,Yend+272,'Pads on chiller condensers, hot hours');
  const key=(c,s)=>`<span><i style="background:${c}"></i>${s}</span>`;
  return `<div class="legend">${key('#1f6fd0','Chilled water supply (cold)')}${key('#dc4438','Chilled water return (warm)')}${ac?'':key('#d6339b','Condenser water, cool')+key('#e98a22','Condenser water, warm')}${key('#22a06b','Refrigerant')}</div>
<svg class="schem" viewBox="0 0 ${W} ${H}" role="img" aria-label="Schematic of ${RES[id].o.name}: data hall, plant and outdoors, one row per cooling loop"><style>${SCHEM_CSS}</style>
<defs><pattern id="sc-h" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="13" height="13" style="fill:var(--surface)"/><path d="M0 0V13" style="stroke:var(--grey2);stroke-width:5"/></pattern>
<pattern id="sc-v" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" style="fill:var(--surface)"/><path d="M4 0V9" style="stroke:var(--grey2);stroke-width:3"/></pattern>
<pattern id="sc-x" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" style="fill:var(--surface)"/><path d="M0 0L24 24M24 0L0 24" style="stroke:var(--grey2);stroke-width:2.5"/></pattern>
<pattern id="sc-d" width="13" height="16" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.6" fill="#5b7c93"/><circle cx="9" cy="12" r="1.6" fill="#5b7c93"/></pattern></defs>${g}</svg>`;
}
