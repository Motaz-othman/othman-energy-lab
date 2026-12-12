// ---------- Cooling Plant Selector: page logic ----------
let SCEN={},WX=null,RES=null,DES=null,RANK=null,P=null,LOOP=0,PICK=null,SHOWALL=false;

const groups=[...new Set(CITIES.map(c=>c.g))];
groups.forEach(g=>{ const og=document.createElement('optgroup'); og.label=g; CITIES.filter(c=>c.g===g).forEach(c=>{const o=document.createElement('option'); o.value=c.id; o.textContent=c.name; og.appendChild(o);}); $('city').appendChild(og); });
RATES.forEach(r=>{ const d=document.createElement('div'); d.innerHTML=`<label>${r.l}</label><div class="row"><input type="number" id="rl_${r.id}" value="${r.lo}" step="5" min="0" aria-label="${r.l} low"><input type="number" id="rh_${r.id}" value="${r.hi}" step="5" min="0" aria-label="${r.l} high"></div>`; $('rates').appendChild(d); });

// built-in city id when the City tab is in use (none for an uploaded weather file); grid factor: city default or a world-average 0.45
const cityId=()=>$('tabFile').classList.contains('on')?null:$('city').value;
const cityEF=()=>GRID_EF[cityId()]??0.45;
function params(){
  // blank field falls back to its default; design dry-bulb / wet-bulb default is blank = auto
  const g=id=>{ const v=parseFloat($(id).value); return isNaN(v)?parseFloat($(id).defaultValue):v; };
  const Qd=g('it')*1000, lf=Math.min(1,Math.max(0.1,g('lf')/100)), lcp=Math.min(100,Math.max(0,g('lcp')))/100;
  // design shares of the two loops: may add up to more than 100% (each loop sized for the most it may carry); an air share
  // below the rest of the load is raised to it. Equipment: each loop at its share. Heat is always 100% of IT:
  // peak = the worst split (air at its share, liquid the rest); annual = liquid at its share, air the rest
  const acp=Math.max(1-lcp,Math.min(100,Math.max(0,g('acp')))/100);
  $('airShare').textContent=`(${fmt(acp*100)}% of IT)`;
  const loops=[
    {name:'LC',Ts:g('lcs'),Tr:Math.max(g('lcr'),g('lcs')+1),Qs:Qd*lcp,Qd:Qd*(1-acp),Q:Qd*lcp*lf},
    {name:'Air',Ts:g('acs'),Tr:Math.max(g('acr'),g('acs')+1),Qs:Qd*acp,Qd:Qd*acp,Q:Qd*(1-lcp)*lf}];
  const rates={}; RATES.forEach(r=>rates[r.id]={lo:g('rl_'+r.id),hi:g('rh_'+r.id)});
  return {...BASIS,Qd,lf,lcp,acp,acpIn:Math.min(100,Math.max(0,g('acp')))/100,loops,water:$('water').value,wp1:$('wp1').checked,tseDay:g('tseD'),tseYr:g('tseY')*1000,dbIn:g('dbD'),wbIn:g('wbD'),
    copA:g('copA'),copW:g('copW'),copMax:g('copMax'),unitWL:Math.max(100,g('unitWL')),unitWA:Math.max(100,g('unitWA')),unitA:Math.max(50,g('unitA')),derA:Math.max(0,g('derA'))/100,
    acMax:g('acMax'),wcMax:g('wcMax'),aCT:g('aCT'),aDC:g('aDC'),aAD:g('aAD'),aHX:g('aHX'),swAD:g('swAD'),cwSet:g('cwSet'),eAD:g('eAD'),padOn:g('padOn'),padEff:g('padEff'),coc:Math.max(1.5,g('coc')),
    kCT:g('kCT')/100,kDC:g('kDC')/100,kAD:g('kAD')/100,dpCDU:g('dpCDU'),dpPri:g('dpPri'),dpSec:g('dpSec'),dpCW:g('dpCW'),dpCWd:g('dpCWd'),etaP:Math.min(1,Math.max(0.2,g('etaP')/100)),
    ef:isNaN(g('envEF'))?cityEF():g('envEF'),wkwh:isNaN(g('envW'))?waterKwh(cityId()):g('envW'),wco2:isNaN(g('envW'))&&cityId()?waterCo2(cityId()):null,refr:$('refr').value,chW:Math.max(0,g('chW')),chA:Math.max(0,g('chA')),leak:Math.max(0,g('leak'))/100,
    dpFWU:g('dpFWU')/1000,dtAir:Math.max(2,g('dtAir')),etaF:Math.min(1,Math.max(0.2,g('etaF')/100)),
    tE:g('tE'),tW:g('tW'),tD:g('tD'),
    red:g('red')/100,ups:Math.min(1,Math.max(0.5,g('ups')/100)),dloss:Math.min(0.3,Math.max(0,g('dloss')/100)),rates,...Object.fromEntries(WEIGHTS.map(w=>[w.id,w.v]))};
}
// built-in city: measured station year + ASHRAE design conditions; generated year if that cannot load
let cityReq=0;
function loadCity(){
  const c=CITIES.find(x=>x.id===$('city').value), n=++cityReq;
  stationYear(c).catch(()=>synthYear(c)).then(w=>{ if(n===cityReq){ WX=w; run(); } });
}
const ashrae=()=>WX&&WX.station&&WX.station.ashrae;
// ASHRAE 90.4 maximum annualized MLC: U.S. cities use the county climate zone (code compliance), others the station zone; none for an uploaded file
const mlcZone=()=>WX&&WX.station?((cityId()&&countyZone(cityId()))?countyZone(cityId())[0]:WX.station.zone):null;
const mlcLim=()=>mlcZone()?mlcMax(mlcZone(),P.Qd):null;
const mlcTxt=r=>{ const m=mlcLim(); return m==null?'':(r.mlc<=m?`Meets ASHRAE 90.4 MLC (${r.mlc.toFixed(3)} ≤ ${m.toFixed(2)})`:`Exceeds ASHRAE 90.4 MLC (${r.mlc.toFixed(3)} > ${m.toFixed(2)})`); };

function run(){
  if(!WX) return;
  // two coincident design cases: A = extreme dry-bulb + wet-bulb of the hottest hour; B = extreme wet-bulb + dry-bulb of the most humid hour
  const A=ashrae();
  P=params(); P.cases=designCases(WX,A,P.dbIn,P.wbIn); P.dbA=P.cases.A.db; P.dbD=P.cases.A.db; P.wbD=P.cases.B.wb;
  DES=designCheck(P); RES=simulate(WX,P,DES); RANK=score(RES,P,DES);
  // the pick for each water case: TSE available, TSE limited, no water
  SCEN={}; ['plenty','limited','none'].forEach(w=>{ const c=Object.fromEntries(Object.entries(RES).map(([k,v])=>[k,{...v}])); SCEN[w]=score(c,{...P,water:w},DES)[0]||null; });
  renderReco(); if(!$('p-sys').hidden) renderSystem();
}
const tseOn=()=>P&&(P.tseDay>0||P.tseYr>0);   // a TSE allocation was entered
const order=()=>[...RANK,...OPTIONS.map(o=>o.id).filter(id=>!RANK.includes(id))];
const sel=()=>(RES[PICK]&&PICK)||RANK[0]||OPTIONS[0].id;   // system shown in the Systems tab: user's pick, else the recommendation
const tag=(id,i)=>RES[id].excluded?`<span class="tag x">${RES[id].excluded}</span>`:'';
const loopTxt=(arr)=>P.loops.map((L,i)=>L.Q>0?fmt(arr[i]):'–').join(' / ');
// basis label for peaks (annual figures are at the frequent load, stated in the notes)
const atPk='design case';
// annual water with the tower evaporation band (0.15–0.27 %/K) where it applies
const band=(c,lo,hi,d=0)=>hi>c*1.001?` (${fmt(lo,d)}–${fmt(hi,d)})`:'';
const wTxt=r=>`${fmt(r.W)} m³/yr${band(r.W,r.Wlo,r.Whi)}`;
const costTxt=r=>`${fmt(r.capLo/1e6,1)}–${fmt(r.capHi/1e6,1)} M$`;
const runTxt=r=>`${fmt(r.run/1e6,2)} M$/yr`;
// simple payback of extra initial cost against air-cooled chillers, from the running cost saved
function payback(r){
  const b=RES.acc, save=b.run-r.run, extra=r.capMid-b.capMid;
  if(r.o.id==='acc') return {txt:'baseline',save:0};
  if(save<=0) return {txt:'no saving',save};
  if(extra<=0) return {txt:'immediate',save};
  return {txt:`${fmt(extra/save,1)} years`,save};
}

function renderReco(){
  const banners=(WX.synthetic?'<div class="banner">Approximate weather generated from monthly normals (station data could not load). Upload an EPW file for design-grade results.</div>':'')
    +(window.Chart?'':'<div class="banner">Charts could not load (no internet connection). Tables and results below are complete.</div>');
  const st=WX.station, C=P.cases, best=RANK.length?RES[RANK[0]]:null, acc=RES.acc;
  // the answer first, in one sentence; the context in one quiet line
  const verdict=best?''
    :'<div class="verdict-line"><b>No system meets every constraint.</b> Try allowing water, raising the loop supply temperatures, or checking the design conditions and chiller limits.</div>';
  // one card per system: four numbers that matter, the rest behind "More"
  const IC={el:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',pk:'<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',w:'<path d="M12 2.7s-6 6.4-6 11.3a6 6 0 0 0 12 0c0-4.9-6-11.3-6-11.3z"/>',co:'<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z"/>'};
  const ic=k=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  const MK=['el','pk','w','w','co'];
  const key=[['Electricity',r=>r.E,r=>`${fmt(r.E/1000,1)}`,'GWh/yr'],['Peak power',r=>r.peak,r=>`${fmt(r.peak/1000,1)}`,'MW'],['Water',r=>r.W,r=>r.W<1?'0':fmt(r.W/1000,0),'k m³/yr'],['Peak day water',r=>r.Wday,r=>r.Wday<1?'0':fmt(r.Wday,0),'m³/day'],['CO₂',r=>r.co2,r=>fmt(r.co2/1000,1),'kt/yr']];
  const bestV=key.map(([,v])=>RANK.length?Math.min(...RANK.map(i=>v(RES[i]))):null);
  const WL={plenty:tseOn()?'Within TSE allocation':'If TSE is available',limited:'If TSE is limited',none:'If there is no water'};
  const D='<path d="M12 2.7s-6 6.4-6 11.3a6 6 0 0 0 12 0c0-4.9-6-11.3-6-11.3z"/>', sv=p=>`<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const WI={plenty:sv(D+'<path d="M9 14.5h6"/><path d="M12 11.5v6"/>'),limited:sv(D+'<path d="M6.2 14h11.6"/>'),none:sv(D+'<path d="M3 3l18 18"/>')};
  const recs=id=>Object.keys(WL).filter(w=>SCEN[w]===id);
  const recIds=[...new Set(Object.keys(WL).map(w=>SCEN[w]).filter(Boolean))], cOrder=[...recIds,...order().filter(id=>!recIds.includes(id))];
  const cards=cOrder.map(id=>{ const r=RES[id], k=RANK.indexOf(id), d=DES[id], rw=recs(id);
    const status=r.excluded?`<span class="tag x">${r.excluded}</span>`:rw.map(w=>`<span class="wrec w-${w}"><i>${WI[w]}</i><span><small>Recommended</small>${WL[w]}</span></span>`).join('')||(r.o.water?`<span class="wrec wneed"><i>${WI.plenty}</i><span><small>Uses water</small>Needs TSE supply</span></span>`:'');
    const warn=r.warns.length?`High-lift chillers required: condenser water up to ${fmt(r.cwMax,1)} °C`:d.warns.length?`Condenser water above ${P.wcMax} °C at design`:(mlcLim()!=null&&r.mlc>mlcLim()?'Exceeds ASHRAE 90.4 MLC':'');
    return `<div class="scard${rw.length?' rec':''}${r.excluded?' off':''}">
      <div class="stop">${status}</div>
      <div class="sname" title="${esc(r.o.name)}">${r.o.short}</div>
      <div class="kn">${key.map(([l,v,t,u],j)=>{ const hi=!r.excluded&&v(r)<=bestV[j]*(1+1e-6)+1e-9; return `<div class="m-${MK[j]}${hi?' hi':''}"><span class="kl"><i>${ic(MK[j])}</i>${l}${hi?'<b class="best" title="Best value">Best</b>':''}</span><span class="kvr"><span class="kv">${t(r)}</span><span class="ku">${u}</span></span></div>`; }).join('')}</div>
      ${[warn,r.dryH>0&&!r.excluded?`Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr`:'',r.shortH>0&&!r.excluded?`Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX-1)*100)}% over); size them for dry operation`:''].filter(Boolean).map(w=>`<div class="cwarn">${w}</div>`).join('')}
      <button class="link" data-sys="${id}">${document.documentElement.classList.contains('eng')?'Details':'Details →'}</button></div>`; });
  // the temperatures behind the results, in one line above the cards
  const src=v=>!isNaN(v)?'entered':st&&st.ashrae?'ASHRAE extreme':'hottest hour';
  const yMax=Math.max(...WX.T);
  const sD=src(P.dbIn), sW=src(P.wbIn);
  const basis=`<div class="dbasis"><b>Temperatures used:</b> peak power at ${fmt(C.A.db,1)} °C dry-bulb${sD===sW?'':` (${sD})`} and ${fmt(C.B.wb,1)} °C wet-bulb (${sW})${C.custom?'':`, or a hotter hour of the weather year (up to ${fmt(yMax,1)} °C)`}. Annual results: 8,760 hours, ${fmt(Math.min(...WX.T),1)} to ${fmt(yMax,1)} °C. <button type="button" class="link" id="wxDl">Download the weather year (CSV)</button></div>`;
  const ENG=document.documentElement.classList.contains('eng');
  const basisOut=ENG?`<div class="specstrip"><span><b>Peak</b>${fmt(C.A.db,1)} °C db / ${fmt(C.B.wb,1)} °C wb<small>${sD===sW?sD:sD+' / '+sW}${C.custom?'':`, or a hotter hour up to ${fmt(yMax,1)} °C`}</small></span><span><b>Annual</b>8,760 h, ${fmt(Math.min(...WX.T),1)} to ${fmt(yMax,1)} °C<small>at ${fmt(P.lf*100)}% usual load</small></span><button type="button" class="link" id="wxDl">Download weather (CSV)</button></div>`:basis;
  const tot=P.lcp+P.acp, pc=v=>fmt(v*100);
  const split=tot>1.0001?`<div class="dbasis"><b>Equipment sized for ${pc(tot)}% of IT load</b> (liquid ${pc(P.lcp)}%, air ${pc(P.acp)}%) for flexibility. Results use the real heat, 100%: peak at liquid ${pc(1-P.acp)}% / air ${pc(P.acp)}%, annual at liquid ${pc(P.lcp)}% / air ${pc(1-P.lcp)}%.</div>`:P.acp>P.acpIn+1e-6?`<div class="dbasis">Air loop raised to ${pc(P.acp)}% so the two loops cover 100% of the IT load.</div>`:'';
  const nRec=recIds.length||cards.length, more=cards.length-nRec;
  const tog=more>0?`<button type="button" class="link moresys" id="moreSys">${SHOWALL?'Hide the other systems':`Show the other ${more} systems`}</button>`:'';
  $('reco').innerHTML=`${banners}${verdict}${basisOut}${split}<div class="scards">${cards.slice(0,nRec).join('')}</div>${more>0&&SHOWALL?`<div class="scards">${cards.slice(nRec).join('')}</div>`:''}${tog}`;
  $('wxDl').onclick=downloadWeather;
  if($('moreSys')) $('moreSys').onclick=()=>{ SHOWALL=!SHOWALL; renderReco(); };
}



// ---------- details of one system ----------
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// hour of the year as a date and time
function hourTxt(h){ const sc=8760/WX.T.length, m=WX.mon[h]; let d0=0; for(let i=0;i<m;i++) d0+=[31,28,31,30,31,30,31,31,30,31,30,31][i];
  const hr=Math.floor(h*sc); return `${Math.floor(hr/24)-d0+1} ${MON[m]}, ${String(hr%24).padStart(2,'0')}:00`; }
// what rejects the heat, and which outdoor temperature drives free cooling
const HR={acc:['Air-cooled condensers (in the chillers)','db'],accfc:['Dry coolers (free cooling)','db'],acad:['Air-cooled condensers with wetted pads','db'],
  adia:['Adiabatic coolers','db'],wcc:['Cooling towers','wb'],hyb:['Dry coolers + cooling towers','wb'],wcdc:['Dry coolers','db']};
function renderSystem(){
  const id=sel(), r=RES[id], d=DES[id], sc=8760/WX.T.length;
  const WLs={plenty:tseOn()?'within the TSE allocation':'if TSE is available',limited:'if TSE is limited',none:'if there is no water'};
  const status=r.excluded?`<span class="tag x">${r.excluded}</span>`:Object.keys(WLs).filter(w=>SCEN[w]===id).map(w=>`<span class="tag ok">Recommended ${WLs[w]}</span>`).join('');
  $('sysHead').innerHTML=`<h2>${r.o.name}</h2>${status}`;
  const notes=[...r.warns,r.dryH>0?`Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr.`:'',r.shortH>0?`Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX-1)*100)}% over); size them for dry operation.`:''].filter(Boolean);
  $('sysWarn').innerHTML=notes.map(w=>`<div class="banner">${w}</div>`).join('');
  $('sysKpi').innerHTML=kpis([[`${fmt(r.E/1000,1)} GWh/yr`,'Electricity'],[`${fmt(r.peak/1000,2)} MW`,'Peak power'],[r.W<1?'0':`${fmt(r.W/1000)} k m³/yr`,'Water'],[r.Wday<1?'0':`${fmt(r.Wday)} m³/day`,'Peak day water'],[`${fmt(r.co2/1000,1)} kt/yr`,'CO₂'],[r.pue.toFixed(3),'Annual PUE']]);
  $('sysSvg').innerHTML=schematic(id);
  const lname=i=>`${i?'Air':'Liquid'}<small>${P.loops[i].Ts}/${P.loops[i].Tr} °C</small>`, act=P.loops.map((L,i)=>i).filter(i=>P.loops[i].Q>0||P.loops[i].Qd>0);
  // equipment: chillers (duty + 1 standby per loop) and the heat rejection
  const hr=HR[id]||['Heat rejection','db'], rows=[];
  d.units.forEach(u=>{ const i=u.loop==='Air'?1:0; rows.push(`<tr><td>${lname(i)}</td><td>${u.kind==='ac'?'Air-cooled':'Water-cooled'} chillers</td><td>${u.N} duty + 1 standby × ${fmt(u.unit)} kW<small>${fmt(r.chMax[i])} running at peak</small></td></tr>`); });
  if(!['acc','acad'].includes(id)) act.forEach(i=>{ const q=P.des&&P.des[id]&&P.des[id][P.loops[i].name]; if(q) rows.push(`<tr><td>${lname(i)}</td><td>${hr[0]}</td><td>${fmt(q.Qr/1000,1)} MW<small>heat rejected at design</small></td></tr>`); });
  else rows.push(`<tr><td>Both</td><td>${hr[0]}</td><td>part of the chillers</td></tr>`);
  $('sysEq').innerHTML=table(['Loop','Equipment','Installed'],rows);
  // peak hour: when, conditions, power by component
  const k=r.pk, pp=k.parts||[0,0,0,0], when=k.src==='year'?`${hourTxt(k.h)} (hottest hour of the weather year)`:`Design case ${k.src} (${k.src==='A'?'extreme dry-bulb':'extreme wet-bulb'})`;
  $('sysPk').innerHTML=`<p class="pkwhen">${when}: ${fmt(k.db,1)} °C dry-bulb, ${fmt(k.wb,1)} °C wet-bulb, 100% IT load</p>`+
    table(['Component','MW'],[['Chiller compressors',pp[0]],['Heat-rejection fans',pp[1]],['Pumps',pp[2]],['CDU pumps + fan walls',pp[3]]].map(([l,v])=>`<tr><td>${l}</td><td>${fmt(v/1000,2)}</td></tr>`).concat(`<tr class="tot"><td>Total</td><td>${fmt(pp.reduce((a,b)=>a+b,0)/1000,2)}</td></tr>`));
  // operating hours per loop, with the outdoor temperature where each mode starts
  const drv=hr[1], tn=drv==='wb'?'wet-bulb':'dry-bulb', T=(t,key)=>t[key+(drv==='wb'?'Wb':'Db')];
  const hrsRows=[];
  act.filter(i=>P.loops[i].Q>0).forEach(i=>{ const t=r.thr[i], fT=T(t,'f'), mT=T(t,'m'), chillers=r.part[i]+r.mech[i];
    hrsRows.push(`<tr><td>${lname(i)}</td><td>${fmt(r.free[i])}${r.free[i]>0&&fT!=null?`<small>up to ${fmt(fT,1)} °C ${tn}</small>`:''}</td><td>${fmt(r.part[i])}</td><td>${fmt(r.mech[i])}${r.mech[i]>0&&mT!=null&&r.free[i]+r.part[i]>0?`<small>from ${fmt(mT,1)} °C ${tn}</small>`:''}</td><td>${fmt(r.chU[i])}${chillers>0?`<small>average ${fmt(r.chU[i]/chillers,1)} units when on</small>`:''}</td></tr>`); });
  $('sysHrs').innerHTML=table(['Loop','Free cooling','Partial','Chillers only','Chiller run'],hrsRows)+`<div class="note">Hours per year; chiller run in unit-hours per year. At the usual operating load (${fmt(P.lf*100)}%). Temperatures are the outdoor ${tn} at the hottest free-cooling hour and the coolest chillers-only hour.</div>`;
  // energy, water, carbon and cost
  const tr=(l,v)=>`<tr><td>${l}</td><td>${v}</td></tr>`, m=mlcLim();
  $('sysEn').innerHTML=table(['Item','Value'],[tr('Chiller compressors',`${fmt(r.Ec)} MWh/yr`),tr('Heat-rejection fans',`${fmt(r.Ef)} MWh/yr`),tr('Pumps',`${fmt(r.Ep)} MWh/yr`),tr('CDU pumps + fan walls',`${fmt(r.Et)} MWh/yr`),
    tr('Annual MLC',`${r.mlc.toFixed(3)}${m!=null?(r.mlc<=m?' (meets 90.4)':' (exceeds 90.4 max '+m.toFixed(2)+')'):''}`),tr('Water',wTxt(r)),tr('CO₂: electricity / water / refrigerant',`${fmt(r.co2E)} / ${fmt(r.co2W)} / ${fmt(r.co2R)} t/yr`)]);
  $('sysCost').innerHTML=table(['Item','Value'],[tr('Initial cost (estimate)',costTxt(r)),tr('Running cost',runTxt(r)),tr('Payback vs air-cooled',payback(r).txt),tr('Facility peak (grid)',`${fmt(r.facPeak/1000,1)} MW`)])
    +`<div class="note">Electricity ${P.tE} $/kWh · water ${P.tW} $/m³ · demand ${P.tD} $/kW-month. Initial cost excludes building works, electrical and controls.</div>`;
  const one=act.length<2; $('loopSeg').hidden=one; if(one) LOOP=act[0]??0;
  document.querySelectorAll('#loopSeg button').forEach(b=>b.classList.toggle('on',+b.dataset.l===LOOP));
  renderMonthly();
  // React islands (live hour schematic, hourly heat map) redraw for this system
  window.dispatchEvent(new CustomEvent('oel:system',{detail:{id}}));
}

function renderMonthly(){
  const id=sel(), r=RES[id], M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], sc=8760/WX.T.length, L=P.loops[LOOP];
  const o=baseOpts(); o.scales.x.stacked=true; o.scales.y.stacked=true; o.scales.y.title={display:true,text:'hours',color:css('--text2')};
  o.plugins.tooltip={mode:'index',intersect:false,callbacks:{label:c=>`${c.dataset.label}: ${fmt(c.raw)} h`}};
  mk('cM',{type:'bar',data:{labels:M,datasets:[
    {label:'Free cooling',data:r.mFree[LOOP].map(v=>v*sc),backgroundColor:css('--s3'),borderColor:css('--surface'),borderWidth:{top:2}},
    {label:'Partial',data:r.mPart[LOOP].map(v=>v*sc),backgroundColor:css('--s1'),borderColor:css('--surface'),borderWidth:{top:2}},
    {label:'Chiller only',data:r.mMech[LOOP].map(v=>v*sc),backgroundColor:css('--s2'),borderColor:css('--surface'),borderWidth:{top:2},borderRadius:document.documentElement.classList.contains('eng')?0:{topLeft:4,topRight:4}}]},options:o});
}

// the weather year as a CSV file: month, day, hour, dry-bulb, wet-bulb
function downloadWeather(){
  const sc=8760/WX.T.length, MD=[31,28,31,30,31,30,31,31,30,31,30,31], out=['Month,Day,Hour,DryBulb_C,WetBulb_C'];
  WX.T.forEach((t,h)=>{ const hr=Math.floor(h*sc), m=WX.mon[h]; let d0=0; for(let i=0;i<m;i++) d0+=MD[i];
    out.push(`${m+1},${Math.floor(hr/24)-d0+1},${hr%24},${t.toFixed(1)},${WX.Twb[h].toFixed(1)}`); });
  const slug=String(WX.name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'site';
  downloadBlob(new Blob([out.join('\r\n')+'\r\n'],{type:'text/csv'}),`weather-year-${slug}.csv`);
}

function openSystem(id){ PICK=id; showDetail('ov'); $('reco').hidden=true; $('p-sys').hidden=false; renderSystem(); Object.values(charts).forEach(c=>c.resize()); $('results').scrollIntoView({block:'start'}); }
function closeSystem(){ $('p-sys').hidden=true; $('reco').hidden=false; $('results').scrollIntoView({block:'start'}); }
$('sysBack').onclick=closeSystem;
// detail tabs: one part of the system at a time
function showDetail(t){ document.querySelectorAll('#dtabs button').forEach(b=>{ const on=b.dataset.d===t; b.classList.toggle('on',on); b.setAttribute('aria-selected',on); b.tabIndex=on?0:-1; });
  document.querySelectorAll('.dpane').forEach(el=>el.hidden=el.id!=='d-'+t); Object.values(charts).forEach(c=>c.resize()); }
$('dtabs').addEventListener('click',e=>{ const b=e.target.closest('button[data-d]'); if(b) showDetail(b.dataset.d); });
$('dtabs').addEventListener('keydown',e=>{ if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft') return;
  const bs=[...document.querySelectorAll('#dtabs button')], i=bs.indexOf(document.activeElement); if(i<0) return;
  const b=bs[(i+(e.key==='ArrowRight'?1:-1)+bs.length)%bs.length]; b.focus(); showDetail(b.dataset.d); });
$('results').addEventListener('click',e=>{ const el=e.target.closest('[data-sys]'); if(el) openSystem(el.dataset.sys); });

// events
$('tabCity').onclick=()=>{ $('tabCity').classList.add('on'); $('tabFile').classList.remove('on'); $('cityPane').hidden=false; $('filePane').hidden=true; loadCity(); };
$('tabFile').onclick=()=>{ $('tabFile').classList.add('on'); $('tabCity').classList.remove('on'); $('cityPane').hidden=true; $('filePane').hidden=false; };
$('city').onchange=loadCity;
$('drop').onclick=()=>$('file').click();
['dragover','dragenter'].forEach(e=>$('drop').addEventListener(e,ev=>{ev.preventDefault();$('drop').style.borderColor=css('--brand');}));
$('drop').addEventListener('dragleave',()=>$('drop').style.borderColor='');
$('drop').addEventListener('drop',ev=>{ev.preventDefault();$('drop').style.borderColor=''; if(ev.dataTransfer.files[0]) readFile(ev.dataTransfer.files[0]);});
$('file').onchange=e=>{ if(e.target.files[0]) readFile(e.target.files[0]); };
function readFile(f){ const rd=new FileReader();
  rd.onload=()=>{ try{ const t=rd.result, epw=/\.epw$/i.test(f.name)||/^LOCATION,/.test(t);
    WX=epw?parseEPW(t):parseCSV(t); if(!epw) WX.name=f.name.replace(/\.[^.]+$/,'');
    $('fileInfo').innerHTML=`Loaded <b>${esc(WX.name)}</b>: ${fmt(WX.T.length)} hours.`; run(); } catch(err){ $('fileInfo').innerHTML=`<div class="err">${esc(err.message)}</div>`; } };
  rd.readAsText(f); }
// sample weather CSV in the upload format, generated from the city selected in the City tab
const sampleCity=()=>CITIES.find(c=>c.id===$('city').value);
const showSampleNote=()=>{ $('csvSampleNote').textContent=`8,760 hours for ${sampleCity().name} (the city selected in the City tab).`; };
$('csvSample').onclick=()=>{ const c=sampleCity(), y=WX&&WX.station&&WX.name===c.name?WX:null, url=URL.createObjectURL(new Blob([sampleCSV(c,y)],{type:'text/csv'}));
  const a=document.createElement('a'); a.href=url; a.download=`weather-sample-${c.id}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000); };
$('city').addEventListener('change',showSampleNote); showSampleNote();
document.querySelectorAll('#inputs input:not([type=file]), #inputs select:not(#city)').forEach(el=>el.addEventListener('input',run));
// units inside the number boxes (as on the result cards): the unit in brackets at the end of a label is shown after the number;
// it stays in the label text (hidden), so the Excel inputs sheet keeps it
document.querySelectorAll('#inputs label[for]').forEach(l=>{ const el=$(l.htmlFor); if(!el||el.type!=='number') return;
  const m=l.innerHTML.match(/^(.*?)\s*\(([^()]+)\)\s*$/s); if(!m||m[2].length>8) return;   // long units stay in the label
  l.innerHTML=`${m[1]}<span class="vh"> (${m[2]})</span>`;
  const w=document.createElement('span'); w.className='ubox'; el.replaceWith(w); w.append(el);
  const u=document.createElement('span'); u.className='u'; u.textContent=m[2]; w.append(u); el.style.paddingRight=Math.round(m[2].length*6.6+18)+'px'; });

// engineering style sample: the nine setting sections in three groups
if(document.documentElement.classList.contains('eng')){
  // basis line under the title
  const h1=document.querySelector('h1'); if(h1){ const b=document.createElement('p'); b.className='basisline';
    b.innerHTML='<span><b>Method</b> hourly simulation, 8,760 h</span><span><b>Standards</b> ASHRAE 90.1-2025 · 90.4 · AHRI 551/591</span><span><b>Weather</b> TMYx typical year (climate.onebuilding.org)</span><span><b>Model</b> v2026.12 · updated 12 Dec 2026 · <a href="../../articles/how-to-use-cooling-plant-selector/index.html">method notes</a></span>';
    if($('sysBack')) $('sysBack').textContent='Back to all systems'; h1.after(b); }
  const all=[...document.querySelectorAll('#inputs details')], at=document.createElement('span'), name=d=>d.querySelector('summary').textContent;
  all[0].before(at);   // placeholder where the groups go
  [['Design & climate',['Operating load','Design condition']],['Equipment',['Chillers','Heat rejection','Pumps']],['Costs & carbon',['Utility tariffs','Initial cost','Environmental','Electrical']]].forEach(([g,keys])=>{
    const box=document.createElement('details'); box.className='sgroup'; box.innerHTML=`<summary>${g}</summary>`;
    keys.forEach(k=>{ const d=all.find(x=>name(x).startsWith(k)); if(!d) return; const h=document.createElement('h4'); h.textContent=name(d); box.append(h);
      [...d.childNodes].filter(n=>n.nodeName!=='SUMMARY').forEach(n=>box.append(n)); d.remove(); });
    at.parentNode.insertBefore(box,at); });
  at.remove();
}
document.querySelectorAll('#loopSeg button').forEach(b=>b.onclick=()=>{ document.querySelectorAll('#loopSeg button').forEach(x=>x.classList.remove('on')); b.classList.add('on'); LOOP=+b.dataset.l; renderMonthly(); });
if(window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',run);
loadCity();

// input labels that repeat between the two loops
const INPUT_NAMES={lcp:'Liquid loop share (%)',acp:'Air loop share (%)',lcs:'Liquid loop supply (°C)',lcr:'Liquid loop return (°C)',acs:'Air loop supply (°C)',acr:'Air loop return (°C)'};
// ---------- export: every results table as an Excel workbook, one sheet each ----------
function exportReport(){
  if(!RES) return;
  const st=WX.station, M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], sc=8760/WX.T.length;
  const loopName=i=>i?'Air loop':'Liquid loop', B=v=>({v,b:true});
  const withNote=(rows,id)=>{ const n=id&&$(id)&&$(id).textContent.trim(); return n?[...rows,[],['Note: '+n]]:rows; };
  const sheet=(name,id,note,extra)=>({name,rows:withNote(tableRows($(id)),note),head:[0],...extra});
  const WLx={plenty:tseOn()?'Within TSE allocation':'If TSE is available',limited:'If TSE is limited',none:'If there is no water'}, rank=Object.keys(WLx).map(w=>[WLx[w],SCEN[w]?RES[SCEN[w]].o.name:'–']);
  const summary=[
    [B('Othman Energy Lab · Cooling Plant Selector report')],
    ['Exported',new Date().toLocaleString('en-GB')],
    ['Source','https://www.oenergylab.com/data-centers/cooling-plant/'],
    [],
    [B('Site and weather')],
    ['Location',WX.name],
    ...(st?[['Station',`${st.station} (WMO ${st.wmo})`],['Weather year',`TMYx ${st.period}, climate.onebuilding.org`],['ASHRAE climate zone',(cityId()&&countyZone(cityId())?`county zone ${countyZone(cityId())[0]} (${countyZone(cityId())[1]}, IECC 2021 / ASHRAE 169) for the 90.4 check; station zone ${st.zone}`:`ASHRAE climate zone ${st.zone}`)]]:[['Weather',WX.synthetic?'generated from monthly normals':'uploaded file']]),
    ['Case A: dry-bulb / coincident wet-bulb (°C)',+P.cases.A.db.toFixed(1),+P.cases.A.wb.toFixed(1)],['Case B: wet-bulb / coincident dry-bulb (°C)',+P.cases.B.wb.toFixed(1),+P.cases.B.db.toFixed(1)],
    [],
    [B('Load')],
    ['Cooling load (MW)',P.Qd/1000],
    ...P.loops.map((L,i)=>[`${loopName(i)}: equipment sized MW, supply / return °C`,L.Qs/1000,`${L.Ts} / ${L.Tr}`]),
    ...P.loops.map((L,i)=>[`${loopName(i)}: heat MW at peak / annual split`,L.Qd/1000,+(L.Q/P.lf/1000).toFixed(3)]),
    [],
    [B('Recommended')],...rank,
    ...order().filter(id=>RES[id].excluded).map(id=>['–',RES[id].o.name,'Excluded: '+RES[id].excluded]),
    [],
    [B('Inputs')],[B('Input'),B('Value')],...inputRows(document.querySelector('aside.inputs')||document,INPUT_NAMES)];
  // operating hours by month: free cooling / partial / chiller only, per option and loop
  const hrs=[['Option','Loop','Mode',...M,'Total h/yr']];
  order().forEach(id=>{ const r=RES[id]; P.loops.forEach((L,i)=>{ if(L.Q<=0) return;
    [['Free cooling',r.mFree],['Partial',r.mPart],['Chiller only',r.mMech]].forEach(([m,a])=>{ const v=a[i].map(x=>Math.round(x*sc)); hrs.push([r.o.name,`${loopName(i)} ${L.Ts}/${L.Tr} °C`,m,...v,v.reduce((s,x)=>s+x,0)]); }); }); });
  const sheets=[
    {name:'Summary',rows:summary,widths:[46,48,20]},
    {name:'Results',rows:[['Option','Electricity MWh/yr','Peak power MW','Facility peak MW','Annual PUE','Annual MLC','Water m³/yr','CO₂ t/yr','Running cost k$/yr','Initial cost low M$','Initial cost high M$','Payback vs air-cooled','Peak day water m³/day','Chillers MWh/yr','Heat-rejection fans MWh/yr','Pumps MWh/yr','CDU pumps + fan walls MWh/yr','CO₂ electricity t/yr','CO₂ water t/yr','CO₂ refrigerant t/yr','Status'],...order().map(id=>{ const r=RES[id]; return [r.o.name,Math.round(r.E),+(r.peak/1000).toFixed(2),+(r.facPeak/1000).toFixed(1),+r.pue.toFixed(3),+r.mlc.toFixed(3),Math.round(r.W),Math.round(r.co2),Math.round(r.run/1e3),+(r.capLo/1e6).toFixed(1),+(r.capHi/1e6).toFixed(1),payback(r).txt,Math.round(r.Wday),Math.round(r.Ec),Math.round(r.Ef),Math.round(r.Ep),Math.round(r.Et),Math.round(r.co2E),Math.round(r.co2W),Math.round(r.co2R),r.excluded||'']; })],head:[0]},
    {name:'Operating hours',rows:hrs,head:[0]}];
  const slug=String(WX.name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'site';
  downloadBlob(xlsxBlob(sheets),`cooling-plant-report-${slug}-${new Date().toISOString().slice(0,10)}.xlsx`);
}
$('xport').onclick=exportReport;
