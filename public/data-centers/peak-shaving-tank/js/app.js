// ---------- Peak Shaving Tank: page logic (simple calculator) ----------
// The sizing model is unchanged (js/peak.js: peakStudy, yearCheck; shared tank.js): this file reads the inputs,
// runs the study on Calculate, shows four results with the warnings, and writes the printable report.
const num=(id,d)=>{ const v=parseFloat($(id).value); return isNaN(v)?d:v; };
const MW=kw=>fmt(kw/1000,2);

let WX=null, ST=null, I=null, YC=null, C=null, req=0, CITYWX=null, FILEWX=null, done=false;
let userTd=null;   // design temperature typed by the user; null = use the recommendation
[...new Set(CITIES.map(c=>c.g))].forEach(g=>{ const og=document.createElement('optgroup'); og.label=g;
  CITIES.filter(c=>c.g===g).forEach(c=>{ const o=document.createElement('option'); o.value=c.id; o.textContent=c.name; og.appendChild(o); }); $('gCity').appendChild(og); });
// the method's heatwave is built from dry-bulb, so it applies to air-cooled systems; wet systems peak in humid hours
OPTIONS.filter(o=>o.id==='acc'||o.id==='accfc').forEach(o=>{ const e=document.createElement('option'); e.value=o.id; e.textContent=o.name; $('gSys').appendChild(e); });
const status=t=>{ $('gStatus').textContent=t; };

// ---------- weather: the chosen city, or an uploaded file (used until a city is chosen again) ----------
const city=()=>CITIES.find(x=>x.id===$('gCity').value);
function weather(){
  if(FILEWX) return Promise.resolve(FILEWX);
  const c=city(); if(CITYWX&&CITYWX.id===c.id) return Promise.resolve(CITYWX.w);
  status('Loading weather…');
  return stationYear(c).catch(()=>synthYear(c)).then(w=>{ CITYWX={id:c.id,w}; return w; });
}
function dropFile(){ FILEWX=null; $('gFile').value=''; $('gFileInfo').innerHTML=''; }
$('gCity').addEventListener('change',dropFile);
$('gFile').onchange=e=>{ const f=e.target.files[0]; if(!f) return; const rd=new FileReader();
  rd.onload=()=>{ try{ const t=rd.result, epw=/\.epw$/i.test(f.name)||/^LOCATION,/.test(t), w=epw?parseEPW(t):parseCSV(t); if(!epw) w.name=f.name.replace(/\.[^.]+$/,''); FILEWX=w;
    $('gFileInfo').innerHTML=`Loaded <b>${esc(w.name)}</b>: ${fmt(w.T.length)} hours${w.note?` (read as: ${esc(w.note)})`:''}. Used instead of the location until you choose a location again.`; stale(); }
    catch(err){ FILEWX=null; $('gFileInfo').innerHTML=`<span class="err">${esc(err.message)}</span>`; } };
  rd.readAsText(f); };

// ---------- study ----------
function inputs(){
  const lim=(v,a,b)=>Math.min(b,Math.max(a,v));   // typed values are not held to the min / max of the fields
  return {Q:Math.max(0.1,num('gQ',20))*1000,night:lim(num('gNight',80),10,100)/100,day0:lim(Math.round(num('gDay0',7)),0,23),wp1:$('gWp1').checked,night0:lim(Math.round(num('gNight0',19)),0,23),sys:$('gSys').value,Ts:num('gTs',30),Tr:Math.max(num('gTr',40),num('gTs',30)+1),
    reserve:lim(num('gReserve',20),0,80)/100,margin:Math.max(0,num('gMar',20))/100,days:lim(Math.round(num('gDays',3)),1,7),rechMax:lim(num('gRechMax',4),1,12),
    eff:lim(num('gEff',85),50,100)/100,Hmax:Math.max(3,num('gH',15)),safety:Math.max(0,num('gSafe',0))};
}
const kOf=()=>({a:num('gKa',1.35)/100,w:num('gKw',0)/100});
function calculate(){
  const n=++req; $('gRun').disabled=true;
  weather().then(w=>{ if(n!==req) return; WX=w; status('Calculating…');
    setTimeout(()=>{ if(n!==req) return;   // let the status paint: the study takes a moment
      try{ I=inputs(); ST=peakStudy(I,WX,kOf()); render(); }
      catch(err){ status(''); $('gRes').innerHTML=`<p class="warn">The calculation failed: ${esc(err.message)}</p>`; }
      $('gRun').disabled=false; },20);
  }).catch(err=>{ if(n!==req) return; status(''); $('gRun').disabled=false; $('gRes').innerHTML=`<p class="warn">Weather could not be loaded: ${esc(err.message)}</p>`; });
}

// ---------- results: four values, the design basis and the warnings ----------
function render(){
  const b=ST.base, rec=ST.recTd, lo=ST.cases[ST.cases.length-1].Td, hi=ST.cases[0].Td;
  const Td=userTd==null?rec:Math.round(Math.min(hi,Math.max(lo-5,userTd))*2)/2, c=ST.at(Td); C=c;
  if(userTd!=null&&Td!==userTd){ userTd=Td; $('gTd').value=Td; }   // show the value actually studied (0.5 K steps, within the range)
  if(userTd==null) $('gTd').value=rec;
  $('gTdNote').innerHTML=userTd==null
    ? `Recommended: <b>${fmt(rec,1)} °C</b>.`
    : `Recommended: <b>${fmt(rec,1)} °C</b> · <a href="#" id="gTdReset">use it</a>`;
  if($('gTdReset')) $('gTdReset').onclick=e=>{ e.preventDefault(); userTd=null; calculate(); };
  const hh=h=>String(h).padStart(2,'0')+':00', nh=nightHours(I), win=`${hh(I.night0)}–${hh(I.day0)}`;
  const night=`${fmt(I.night*100)}% IT load`, lim=`${fmt(I.rechMax,1)} h`;
  const rech=isFinite(c.rechH)?{v:`${fmt(c.rechH)} <small>h</small>`,l:`at ${night} over the ${nh}-hour night (${win})`}:{v:'No',l:`full recharge before morning at ${night}`};
  const yc=yearCheck(ST,I,WX,kOf(),c); YC=yc;
  const warns=[];
  if(!c.safe) warns.push(`<b>Recharging may not be safe during a heatwave.</b> At ${fmt(c.Td,1)} °C the tank ${isFinite(c.rechH)?`needs ${fmt(c.rechH)} h to recharge at ${night}, more than the safe ${lim}`:`does not refill before morning at ${night}`}. Either raise the design temperature toward the extreme (a smaller cut${ST.low?`, e.g. the recommended ${fmt(rec,1)} °C`:''}), or include a <b>standby chiller</b> to cover the shortage on those days.`);
  if(c.cut<0.03*c.Prated0) warns.push('The cut is small: a tank adds little here.');
  if(c.cut>0&&!yc.ok) warns.push(`Typical-year check: <b>not covered</b>: deepest draw ${fmt(yc.share*100)}% of the storage.`);
  $('gRes').className='';
  $('gRes').innerHTML=`
    <div class="kp">
      <div><b>Peak power reduction</b><span class="v good">−${MW(c.cut)} <small>MW</small></span><span class="l">Rated power ${MW(c.Prated0)} → ${MW(c.Prated)} MW (−${fmt(c.Prated0>0?100*c.cut/c.Prated0:0,1)}%)</span></div>
      <div><b>Required tank volume</b><span class="v">${fmt(c.V)} <small>m³</small></span><span class="l">${tankText(c)} high</span></div>
      <div><b>Stored cooling energy</b><span class="v">${fmt(c.E/1000,1)} <small>MWh</small></span><span class="l">Needed on the hottest days, before the ${fmt(I.margin*100)}% margin and ${fmt(I.reserve*100)}% reserve</span></div>
      <div><b>Recharge time</b><span class="v${c.safe?'':' bad'}">${rech.v}</span><span class="l">${rech.l}</span></div>
    </div>
    <p class="basis">Rate the plant for <b>${fmt(c.Td,1)} °C</b> instead of the extreme <b>${fmt(b.extDB,1)} °C</b>.</p>
    ${warns.map(w=>`<p class="warn">${w}</p>`).join('')}`;
  status(''); done=true; $('gReport').disabled=false;
}
// any change after a calculation: the shown results are for the old inputs until Calculate is pressed again
function stale(){
  if(!done||$('gRes').classList.contains('old')) return;
  $('gRes').classList.add('old'); $('gReport').disabled=true;
  $('gRes').insertAdjacentHTML('afterbegin','<p class="stale">Inputs changed. Press <b>Calculate</b> to update the results.</p>');
}
$('inGrid').addEventListener('input',e=>{ if(e.target.type!=='file') stale(); });
$('inGrid').addEventListener('change',e=>{ if(e.target.type!=='file') stale(); });
$('inGrid').addEventListener('submit',e=>{ e.preventDefault(); calculate(); });
$('gTd').addEventListener('input',()=>{ const v=parseFloat($('gTd').value); userTd=isNaN(v)?null:v; });
$('gRun').onclick=calculate;
$('gReset').onclick=()=>{
  $('inGrid').querySelectorAll('input[type=number]').forEach(el=>{ el.value=el.getAttribute('value')||''; });
  $('gWp1').checked=true; $('gCity').selectedIndex=0; $('gSys').selectedIndex=0; dropFile(); userTd=null; $('gAdv').open=false;
  calculate();
};

// ---------- PDF report (shared/js/pdf-report.js, loaded on request), in the chosen units ----------
const pdfReady=()=>window.OEL_PDF?Promise.resolve():new Promise((ok,no)=>{ const s=document.createElement('script'); s.src='/shared/js/pdf-report.js';
  s.onload=ok; s.onerror=()=>no(new Error('The report writer could not be loaded. Check the connection and try again.')); document.head.appendChild(s); });
function reportSpec(){
  const c=C, b=ST.base, yc=YC, hh=h=>String(h).padStart(2,'0')+':00';
  const rideMin=c.V*I.reserve*RHO_CP*(I.Tr-I.Ts)*I.eff/3600/I.Q*60;
  const site=FILEWX?`${FILEWX.name} (weather file)`:city().name, sys=(ST.sys||{}).name||I.sys;
  const date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  return {kicker:'Othman Energy Lab · Peak Shaving Tank',title:'Peak shaving tank sizing',docTitle:'Peak Shaving Tank report',sub:`${esc(site)} · ${date}`,
    blocks:[
      {h:'Results',rows:[['Rated plant power without tank',`${MW(c.Prated0)} MW`],['Rated plant power with tank',`${MW(c.Prated)} MW`],
        ['Peak power reduction',`${MW(c.cut)} MW (${fmt(c.Prated0>0?100*c.cut/c.Prated0:0,1)} %)`],
        ['Design temperature / extreme dry-bulb',`${fmt(c.Td,1)} °C / ${fmt(b.extDB,1)} °C (${b.src})`],
        ['Required tank volume',`${fmt(c.V)} m³`],['Tank size',`${tankText(c)} high`],
        ['Stored cooling energy (hottest days)',`${fmt(c.E/1000,1)} MWh`],
        ['Recharge time',isFinite(c.rechH)?`${fmt(c.rechH)} h at ${fmt(I.night*100)} % IT load (safe limit ${fmt(I.rechMax,1)} h)`:'No full recharge before morning'],
        ['Hours a year the tank works',`about ${fmt(c.above)} h/yr (above ${fmt(c.Td,1)} °C at full IT load)`],
        ['Reserve kept full',c.cut>0?`${fmt(c.V*I.reserve)} m³, about ${fmt(rideMin)} min of full cooling`:'–'],
        ['Typical-year check',c.cut>0?(yc.ok?`Covered: ${fmt(yc.hours)} h/yr, deepest draw ${fmt(yc.share*100)} % of the storage`:`Not covered: deepest draw ${fmt(yc.share*100)} % of the storage`):'–']]},
      {h:'Warnings',warn:true,list:[...document.querySelectorAll('#gRes .warn')].map(p=>p.innerHTML)},
      {h:'Project inputs',bold:false,rows:[['Location',esc(site)],['Cooling system',esc(sys)],['Cooling load at full IT',`${fmt(I.Q/1000,1)} MW`],['Average IT load at night',`${fmt(I.night*100)} %`],
        ['Night hours',`${hh(I.night0)}–${hh(I.day0)}`],['Chilled-water supply / return',`${fmt(I.Ts,1)} °C / ${fmt(I.Tr,1)} °C`],
        ['Plant design temperature',`${fmt(c.Td,1)} °C${userTd==null?' (recommended)':' (entered)'}`],['Extra temperature margin',`${fmt(I.safety,1)} K`],['Safe recharge time',`${fmt(I.rechMax,1)} h`],
        ['Reserve kept full',`${fmt(I.reserve*100)} %`],['Tank sizing margin',`${fmt(I.margin*100)} %`],['Heatwave',`${I.days} days in a row`],['Max tank height',`${fmt(I.Hmax,1)} m`],
        ['Capacity loss, air-cooled / water-cooled',`${fmt(num('gKa',1.35),2)} / ${fmt(num('gKw',0),2)} %/K`],['Tank efficiency',`${fmt(I.eff*100)} %`],['White Paper 1 settings',I.wp1?'On':'Off']]},
      {h:'Assumptions',list:[`Hottest day: a 24-hour profile built from the ${b.src} extreme dry-bulb and wet-bulb and the site's typical hot-day range (the mean daily range of the 10 hottest days of the weather year), peaking at 15:00 and lowest at 05:00, repeated for ${I.days} days in a row.`,
        'Full IT load by day; the night IT load between the night and day start hours, when the tank recharges.',
        'Chiller capacity falls linearly as the outdoor dry-bulb rises above the 35 °C rating point, at the capacity loss entered.',
        `Plant power each hour from the hourly plant model shared with the Cooling Plant Selector (White Paper 1 settings ${I.wp1?'on':'off'}).`,
        'Tank (stratification) efficiency is an input, not modelled. The reserve is kept full and never used for peak shaving.']},
      {h:'Calculation basis (SI units)',si:true,list:[`Plant rated for the design temperature ${fmt(c.Td,1)} °C; the tank supplies the cooling the plant cannot cover. Stored cooling E = the deepest draw over the heatwave = ${fmt(c.E)} kWh.`,
        `Volume = E × 3,600 ÷ (4,180 × ${fmt(I.Tr-I.Ts,1)} K × ${fmt(I.eff,2)}) × (1 + ${fmt(I.margin,2)}) ÷ (1 − ${fmt(I.reserve,2)}) = ${fmt(c.V)} m³.`,
        `Recommended design temperature: the lowest whose tank recharges within ${fmt(I.rechMax,1)} h after each hottest afternoon, plus the ${fmt(I.safety,1)} K extra margin.`,
        'Typical-year check: the whole measured year at the same day and night load, with the usable tank and the new power limit.',
        'Method: oenergylab.com/articles/how-to-use-peak-shaving-tank/']}],
    foot:'Screening-level results; confirm with vendor selections and a detailed design.'};
}
$('gReport').onclick=()=>{ if(!C||!ST) return; const bt=$('gReport'); bt.disabled=true; status('Preparing the report…');
  pdfReady().then(()=>{ OEL_PDF.download(reportSpec(),`peak-shaving-tank-report-${(FILEWX?'weather-file':city().id)}.pdf`); status(''); })
    .catch(err=>{ status(err.message); }).finally(()=>{ bt.disabled=false; }); };

calculate();
