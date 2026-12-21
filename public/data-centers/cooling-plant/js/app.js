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
  const itIn=g('it'), Qd=Math.max(0.1,itIn)*1000, lf=Math.min(1,Math.max(0.1,g('lf')/100)), lcp=Math.min(100,Math.max(0,g('lcp')))/100;
  // design shares of the two loops: may add up to more than 100% (each loop sized for the most it may carry); an air share
  // below the rest of the load is raised to it. Equipment: each loop at its share. Heat is always 100% of IT:
  // peak = the worst split (air at its share, liquid the rest); annual = liquid at its share, air the rest
  const acp=Math.max(1-lcp,Math.min(100,Math.max(0,g('acp')))/100);
  $('airShare').textContent=`(${fmt(acp*100)}% of IT)`;
  // inputs that cannot be used as entered are corrected, and the correction is listed above the results
  const warnIn=[];
  if(!(itIn>=0.1)) warnIn.push(`IT load ${isNaN(itIn)?'blank':itIn+' MW'} is below 0.1 MW: run at 0.1 MW.`);
  [['Liquid loop','lcs','lcr'],['Air loop','acs','acr']].forEach(([n,a,b])=>{ if(g(b)<g(a)+1) warnIn.push(`${n}: return ${g(b)} °C is not above supply ${g(a)} °C: run at ${g(a)} / ${g(a)+1} °C. Enter a return at least 1 K above the supply.`); });
  const loops=[
    {name:'LC',Ts:g('lcs'),Tr:Math.max(g('lcr'),g('lcs')+1),Qs:Qd*lcp,Qd:Qd*(1-acp),Q:Qd*lcp*lf},
    {name:'Air',Ts:g('acs'),Tr:Math.max(g('acr'),g('acs')+1),Qs:Qd*acp,Qd:Qd*acp,Q:Qd*(1-lcp)*lf}];
  const rates={}; RATES.forEach(r=>rates[r.id]={lo:g('rl_'+r.id),hi:g('rh_'+r.id)});
  return {...BASIS,warnIn,Qd,lf,lcp,acp,acpIn:Math.min(100,Math.max(0,g('acp')))/100,loops,water:$('water').value,wp1:$('wp1').checked,tseDay:g('tseD'),tseYr:g('tseY')*1000,dbIn:g('dbD'),wbIn:g('wbD'),
    copA:g('copA'),copW:g('copW'),copMax:g('copMax'),unitWL:Math.max(100,g('unitWL')),unitWA:Math.max(100,g('unitWA')),unitA:Math.max(50,g('unitA')),derA:Math.max(0,g('derA'))/100,
    acMax:g('acMax'),wcMax:g('wcMax'),aCT:g('aCT'),aDC:g('aDC'),aAD:g('aAD'),aHX:g('aHX'),swAD:g('swAD'),cwSet:g('cwSet'),eAD:g('eAD'),padOn:g('padOn'),padEff:g('padEff'),coc:Math.max(1.5,g('coc')),
    kCT:g('kCT')/100,kDC:g('kDC')/100,kAD:g('kAD')/100,dpCDU:g('dpCDU'),dpPri:g('dpPri'),dpSec:g('dpSec'),dpCW:g('dpCW'),dpCWd:g('dpCWd'),etaP:Math.min(1,Math.max(0.2,g('etaP')/100)),
    ef:isNaN(g('envEF'))?cityEF():g('envEF'),wkwh:isNaN(g('envW'))?waterKwh(cityId()):g('envW'),wco2:isNaN(g('envW'))&&cityId()?waterCo2(cityId()):null,refr:$('refr').value,chW:Math.max(0,g('chW')),chA:Math.max(0,g('chA')),leak:Math.max(0,g('leak'))/100,
    dpFWU:g('dpFWU')/1000,dtAir:Math.max(2,g('dtAir')),etaF:Math.min(1,Math.max(0.2,g('etaF')/100)),
    tE:g('tE'),tW:g('tW'),tD:g('tD'),
    red:g('red')/100,rates,...Object.fromEntries(WEIGHTS.map(w=>[w.id,w.v]))};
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
const mlcLimTxt=()=>{ const m=mlcLim(); return m!=null?`${m.toFixed(2)} (climate zone ${mlcZone()})`:"not checked: no climate zone for this weather file"; };
// values applied for inputs left blank (auto), so the reports show the number used, not "auto"
const AUTO_IN={dbD:()=>`${P.cases.A.db.toFixed(1)} (auto)`,wbD:()=>`${P.cases.B.wb.toFixed(1)} (auto)`,envEF:()=>`${(+P.ef).toFixed(3)} (auto: ${cityId()&&GRID_EF[cityId()]!=null?"city grid":"world average"})`,envW:()=>`${(+P.wkwh).toFixed(2)} (auto)`,tseD:()=>"no limit",tseY:()=>"no limit"};
const mlcTxt=r=>{ const m=mlcLim(); return m==null?(WX&&!WX.station?`MLC ${r.mlc.toFixed(3)}: no climate zone for this weather file, 90.4 limit not checked`:''):(r.mlc<=m?`Meets ASHRAE 90.4 MLC (${r.mlc.toFixed(3)} ≤ ${m.toFixed(2)})`:`Exceeds ASHRAE 90.4 MLC (${r.mlc.toFixed(3)} > ${m.toFixed(2)})`); };

// the first (startup) simulation runs in a Web Worker (js/sim-worker.js: same model files and inputs, identical results), so
// the page stays responsive while it loads; later runs (input changes) run here as before. Without worker support, or if
// the worker fails, the startup run also runs here. SIMPEND: the startup run still in the worker ("Run simulation" waits for it).
let RUNSEQ=0, SIMPEND=null;
// the worker is started as the page script loads, so it reads the model files while the weather year is still arriving
// (an error before it is used is remembered: the first run then starts a new worker, or runs here)
let SIMW=null, SIMWBAD=false; try{ if(window.Worker){ SIMW=new Worker('js/sim-worker.js'); SIMW.addEventListener('error',e=>{ e.preventDefault(); SIMWBAD=true; }); } }catch(e){ SIMW=null; }
function run(){
  if(!WX) return;
  // two coincident design cases: A = extreme dry-bulb + wet-bulb of the hottest hour; B = extreme wet-bulb + dry-bulb of the most humid hour
  const A=ashrae();
  P=params(); P.cases=designCases(WX,A,P.dbIn,P.wbIn); P.dbA=P.cases.A.db; P.dbD=P.cases.A.db; P.wbD=P.cases.B.wb;
  DES=designCheck(P);
  const seq=++RUNSEQ;
  if(seq===1&&window.Worker){
    const p=P, des=DES, wx=WX;
    SIMPEND=new Promise(done=>{
      const here=()=>{ if(seq===RUNSEQ) finish(simulate(wx,p,des)); done(); };
      let w=SIMWBAD?null:SIMW; if(SIMWBAD&&SIMW) SIMW.terminate(); SIMW=null; try{ if(!w) w=new Worker('js/sim-worker.js'); }catch(e){ here(); return; }
      w.onmessage=e=>{ w.terminate(); const d=e.data;
        if(d.err||!d.r){ here(); return; }
        if(seq===RUNSEQ){ for(const k in d.r) if(d.r[k]&&typeof d.r[k].o==='string') d.r[k].o=OPTIONS.find(o=>o.id===d.r[k].o); finish(d.r); }
        done(); };
      w.onerror=e=>{ e.preventDefault(); w.terminate(); here(); };
      w.postMessage({seq,wx,p,des});
    }).then(()=>{ SIMPEND=null; });
    return;
  }
  finish(simulate(WX,P,DES));
}
function finish(res){
  RES=res; RANK=score(RES,P,DES);
  // the pick for each water case: TSE available, TSE limited, no water
  SCEN={}; ['plenty','limited','none'].forEach(w=>{ const c=Object.fromEntries(Object.entries(RES).map(([k,v])=>[k,{...v}])); SCEN[w]=score(c,{...P,water:w},DES)[0]||null; });
  // the results (cards and details) are drawn by the React island, which reads P, RES, DES, RANK, SCEN and WX
  window.dispatchEvent(new CustomEvent('oel:run'));
}
// the system opened in the results (the PDF report adds its schematic and monthly operation)
function setPick(id){ PICK=id; }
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

// the weather year as a CSV file: month, day, hour, dry-bulb, wet-bulb
function downloadWeather(){
  const sc=8760/WX.T.length, MD=[31,28,31,30,31,30,31,31,30,31,30,31], out=['Month,Day,Hour,DryBulb_C,WetBulb_C'];
  WX.T.forEach((t,h)=>{ const hr=Math.floor(h*sc), m=WX.mon[h]; let d0=0; for(let i=0;i<m;i++) d0+=MD[i];
    out.push(`${m+1},${Math.floor(hr/24)-d0+1},${hr%24},${t.toFixed(1)},${WX.Twb[h].toFixed(1)}`); });
  const slug=String(WX.name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'site';
  downloadBlob(new Blob([out.join('\r\n')+'\r\n'],{type:'text/csv'}),`weather-year-${slug}.csv`);
}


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
    $('fileInfo').innerHTML=`Loaded <b>${esc(WX.name)}</b>: ${fmt(WX.T.length)} hours.${WX.note?`<br><span class="hint">Read as: ${esc(WX.note)}.</span>`:''}`; run(); } catch(err){ $('fileInfo').innerHTML=`<div class="err">${esc(err.message)}</div>`; } };
  rd.readAsText(f); }
// sample weather CSV in the upload format, generated from the city selected in the City tab
const sampleCity=()=>CITIES.find(c=>c.id===$('city').value);
const showSampleNote=()=>{ $('csvSampleNote').textContent=`8,760 hours for ${sampleCity().name} (the city selected in the City tab).`; };
$('csvSample').onclick=()=>{ const c=sampleCity(), y=WX&&WX.station&&WX.name===c.name?WX:null, url=URL.createObjectURL(new Blob([sampleCSV(c,y)],{type:'text/csv'}));
  const a=document.createElement('a'); a.href=url; a.download=`weather-sample-${c.id}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000); };
$('city').addEventListener('change',showSampleNote); showSampleNote();
document.querySelectorAll('#inputs input:not([type=file]), #inputs select:not(#city)').forEach(el=>el.addEventListener('input',run));
// units inside the number boxes and the SI / US switch: shared/js/units.js

// input workspace: case toolbar (summary + actions, pinned), input tabs, changed-value markers, reset, status line under the results
(function(){
  const col=document.querySelector('.incol'), tog=$('intog'), sum=$('insum'); if(!col||!tog) return;
  const v=id=>{ const e=$(id); return e?e.value.trim():''; };
  const line=()=>{ if(!sum) return; const city=WX&&WX.name?WX.name:($('city').selectedOptions[0]||{}).textContent||'', db=v('dbD'), wb=v('wbD'), td=v('tseD'), ty=v('tseY'), it=+v('it')||0;
    sum.innerHTML=[`<b>${esc(city)}</b>`, `<b>${fmt(it,it<10?1:0)} MW</b> IT`, `liquid ${esc(v('lcp'))} % · air ${esc(v('acp'))} %`,
      db||wb?`custom peak ${db?esc(db)+' °C db':''}${db&&wb?' / ':''}${wb?esc(wb)+' °C wb':''}`:'ASHRAE peak',
      td||ty?`TSE ${td?fmt(+td)+' m³/day':''}${td&&ty?', ':''}${ty?fmt(+ty)+' k m³/yr':''}`:'TSE no limit'].map(x=>`<span>${x}</span>`).join(''); };
  // fold: inputs hidden, results only (remembered per browser)
  const fold=f=>{ col.classList.toggle('folded',f); tog.textContent=f?'Edit inputs':'Hide inputs'; tog.setAttribute('aria-expanded',String(!f));
    try{ localStorage.setItem('oel-cp-fold',f?'1':'0'); }catch(e){} };
  tog.onclick=()=>fold(!col.classList.contains('folded')); if(sum) sum.onclick=()=>{ if(col.classList.contains('folded')) fold(false); };
  let f0=false; try{ f0=localStorage.getItem('oel-cp-fold')==='1'; }catch(e){} if(f0) fold(true);
  // tabs: one input section at a time
  const tabs=[...document.querySelectorAll('.itabs [role=tab]')];
  const show=t=>{ tabs.forEach(b=>{ const on=b===t; b.setAttribute('aria-selected',String(on)); b.tabIndex=on?0:-1; $(b.getAttribute('aria-controls')).hidden=!on; }); };
  tabs.forEach((b,i)=>{ b.onclick=()=>show(b); b.onkeydown=e=>{ const k={ArrowRight:1,ArrowLeft:-1}[e.key]; if(!k) return; const n=tabs[(i+k+tabs.length)%tabs.length]; show(n); n.focus(); }; });
  show(tabs[0]);
  // Quick / Advanced: Quick shows the inputs needed for a first result; equipment and environmental inputs keep their values (defaults unless changed)
  const ADV=['itab-equip','itab-env'];
  const setMode=(adv,save)=>{ $('modeQ').setAttribute('aria-pressed',String(!adv)); $('modeA').setAttribute('aria-pressed',String(adv));
    tabs.forEach(b=>{ if(ADV.includes(b.id)) b.hidden=!adv; });
    if(!adv&&ADV.includes((tabs.find(b=>b.getAttribute('aria-selected')==='true')||{}).id)) show(tabs[0]);
    qnote(); if(save) try{ localStorage.setItem('oel-cp-mode',adv?'a':'q'); }catch(e){} };
  const qnote=()=>{ const n=$('qnote'); if(!n) return; const adv=$('modeA').getAttribute('aria-pressed')==='true';
    const ch=ADV.map(id=>$($(id).getAttribute('aria-controls'))).reduce((k,p)=>k+[...p.querySelectorAll('input[type=number],select')].filter(e=>e.tagName==='SELECT'?e.selectedIndex!==Math.max(0,[...e.options].findIndex(o=>o.defaultSelected)):e.value!==e.defaultValue).length,0);
    n.hidden=adv; n.innerHTML=ch?`Quick mode · <b>${ch} changed equipment or environmental value${ch>1?'s':''}</b> still appl${ch>1?'y':'ies'}. <button type="button" class="qlink">Show advanced</button>`:'Quick mode · equipment efficiencies, heat rejection, pumps, refrigerant and grid factors use engineering defaults. <button type="button" class="qlink">Show advanced</button>';
    const q=n.querySelector('.qlink'); if(q) q.onclick=()=>setMode(true,true); };
  $('modeQ').onclick=()=>setMode(false,true); $('modeA').onclick=()=>setMode(true,true);
  document.getElementById('inputs').addEventListener('change',qnote);
  { let m='q'; try{ m=localStorage.getItem('oel-cp-mode')||'q'; }catch(e){} setMode(m==='a',false); }
  // values changed from the defaults: marked in the list and on the tab; Reset to defaults puts them back
  const fields=()=>[...document.querySelectorAll('.ipanel input[type=number], .ipanel select:not(#city):not(#lcls)')];
  const defIdx=e=>Math.max(0,[...e.options].findIndex(o=>o.defaultSelected)), isChg=e=>e.tagName==='SELECT'?e.selectedIndex!==defIdx(e):e.value!==e.defaultValue;
  // every value box in a .ubox wrapper (unit boxes already have one), so the list rows line up
  document.querySelectorAll('.ipanel input[type=number], .ipanel select').forEach(e=>{ if(e.closest('.ubox')||e.closest('#rates')||e.id==='city') return; const w=document.createElement('span'); w.className='ubox'; e.replaceWith(w); w.append(e); });
  const mark=()=>{ let n=0; fields().forEach(e=>{ const c=isChg(e); n+=c; (e.closest('.ubox')||e).classList.toggle('chg',c);
      const l=document.querySelector(`label[for="${e.id}"]`); if(l) l.classList.toggle('chg',c); });
    tabs.forEach(b=>b.classList.toggle('chg',fields().some(e=>$(b.getAttribute('aria-controls')).contains(e)&&isChg(e))));
    $('resetIn').hidden=!n; };
  $('resetIn').onclick=()=>{ fields().forEach(e=>{ if(e.tagName==='SELECT') e.selectedIndex=defIdx(e); else e.value=e.defaultValue; }); mark(); run(); };
  document.querySelector('#inputs').addEventListener('input',mark);
  // status line under the results: weather, method, standards, model
  const status=()=>{ const st=$('statusline'); if(!st||!WX) return;
    st.innerHTML=`<span><b>Weather</b> ${esc(WX.name||'')}${WX.station?' · TMYx typical year':' · uploaded file'} · ${fmt(WX.T.length)} h</span><span><b>Method</b> hourly simulation</span><span><b>Standards</b> ASHRAE 90.1-2025 · 90.4 · AHRI 551/591</span><span><b>Model</b> v2026.12 · <a href="../../articles/how-to-use-cooling-plant-selector/">method notes</a></span><span class="ok">Results up to date</span>`; };
  addEventListener('oel:run',()=>{ line(); status(); mark(); }); line(); mark();
})();
if(window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',run);
// ?city=<id> (links from the home page) opens that built-in city
{ const q=new URLSearchParams(location.search).get('city'); if(q&&CITIES.some(c=>c.id===q)) $('city').value=q; }
loadCity();

// input labels that repeat between the two loops
const INPUT_NAMES={lcp:'Liquid loop share (%)',acp:'Air loop share (%)',lcs:'Liquid loop supply (°C)',lcr:'Liquid loop return (°C)',acs:'Air loop supply (°C)',acr:'Air loop return (°C)'};
// ---------- input panel helpers: help marks, calculated values under the inputs, liquid cooling class, station card ----------
(function(){
  if(!$('ip-site')) return;
  // help marks: [what it is, typical range, source]; the default is read from the field itself
  const HELP={
    city:['The weather station for the site. Each city uses a measured typical year (TMYx) and the ASHRAE design values of its station.','','Source: climate.onebuilding.org, ASHRAE 2025 Fundamentals'],
    it:['IT load the cooling plant must remove at design: the total heat from the IT equipment.','',''],
    lcp:['Share of the IT heat taken by the liquid loop (direct-to-chip cold plates through CDUs). The liquid loop plant is sized for this share.','AI halls 70–90 %',''],
    acp:['Share of the IT heat taken by the air loop (fan wall units). Liquid + air may add up to more than 100 %: each loop is sized for its own share, while the heat is always 100 % of IT.','10–30 % beside liquid cooling',''],
    lf:['Average IT load over the year, for the annual results: electricity, water, CO₂, cost, pPUE and WUE. Peaks and equipment sizing always use 100 %.','60–90 %',''],
    lcls:['ASHRAE TC 9.9 liquid cooling classes, by the highest facility water supply temperature. Picking a class sets the supply to the class limit and the return 10 K above it.','W32 to W45 for current direct-to-chip cooling','Source: ASHRAE TC 9.9 liquid cooling classes'],
    lcs:['Water temperature supplied to the liquid loop (to the CDUs). A warmer supply gives more free cooling hours.','25–45 °C',''],
    lcr:['Water temperature returning from the liquid loop. With the supply it sets the loop ΔT and the flow.','Supply + 8 to 12 K',''],
    acs:['Chilled water supplied to the fan wall unit coils of the air loop.','15–24 °C',''],
    acr:['Water returning from the fan wall unit coils.','Supply + 6 to 12 K',''],
    tseD:['Treated sewage effluent (TSE) available on any one day. Systems that use water are kept within it; on short days they run dry for some hours.','Blank = no limit',''],
    tseY:['TSE available over the year. Systems that use water are kept within it.','Blank = no limit',''],
    dbD:['Optional custom peak dry-bulb for sizing the plant. Blank uses the ASHRAE extreme value of the station and also checks the hottest hours of the weather year; an entered value sets the peak.','','Source: ASHRAE 2025 Fundamentals'],
    wbD:['Optional custom peak wet-bulb for sizing towers and adiabatic equipment. Blank uses the ASHRAE extreme value of the station.','','Source: ASHRAE 2025 Fundamentals'],
    copA:['Full-load COP of the air-cooled chillers at the AHRI rating point. The model adjusts it hour by hour for lift and load.','2.8–3.2','ASHRAE 90.1-2025 Path B, AHRI 551/591'],
    copW:['Full-load COP of the water-cooled chillers at the AHRI rating point.','5.8–7.0','ASHRAE 90.1-2025 Path B, AHRI 551/591'],
    unitWL:['Capacity of one water-cooled chiller on the liquid loop. Sets the number of duty units.','',''],
    unitWA:['Capacity of one water-cooled chiller on the air loop.','',''],
    unitA:['Capacity of one air-cooled chiller.','',''],
    derA:['Capacity lost per kelvin of ambient above 35 °C by air-cooled chillers; more units are added to cover it.','1–1.5 %/K','Vendor data'],
    copMax:['Upper limit on chiller COP at very low lift, so mild hours are not over-credited.','10–15',''],
    acMax:['Highest ambient at which the air-cooled chillers can run.','48–55 °C','Vendor data'],
    wcMax:['Condenser water above this flags the need for high-lift water-cooled chillers.','40–45 °C',''],
    aCT:['Tower leaving water minus ambient wet-bulb at design.','3–6 K','ASHRAE 90.1-2025 rating point'],
    aDC:['Dry cooler leaving fluid minus ambient dry-bulb at design.','4–8 K','ASHRAE 90.1-2025 rating point'],
    aAD:['Adiabatic cooler leaving fluid minus the pre-cooled air temperature.','6–10 K',''],
    aHX:['Plate heat exchanger approach between the two water circuits in free cooling.','1–2 K',''],
    swAD:['Ambient dry-bulb above which the adiabatic cooler pads are wetted.','20–26 °C',''],
    cwSet:['Hybrid plant: condenser water setpoint the dry coolers try to hold before the towers take over.','',''],
    kCT:['Tower fan power as a share of the heat rejected.','0.8–1.5 %',''],
    kDC:['Dry cooler fan power as a share of the heat rejected.','2–4 %',''],
    kAD:['Adiabatic cooler fan power as a share of the heat rejected.','2–4 %',''],
    coc:['Tower cycles of concentration: higher cycles mean less blowdown water.','3–6 (TSE often 3–4)',''],
    eAD:['Saturation effectiveness of the adiabatic cooler pads.','0.75–0.9',''],
    padOn:['Ambient dry-bulb above which the pads in front of the air-cooled chillers are wetted.','30–35 °C',''],
    padEff:['Saturation effectiveness of the air-cooled chiller pre-cooling pads.','0.7–0.85',''],
    dpCDU:['Pump head across the CDU (technology cooling) circuit.','250–400 kPa',''],
    dpPri:['Primary chilled water pump head.','150–250 kPa',''],
    dpSec:['Secondary chilled water pump head.','300–500 kPa',''],
    dpCW:['Condenser water pump head with cooling towers.','150–250 kPa',''],
    etaP:['Combined pump, motor and VFD efficiency.','60–75 %',''],
    dpCWd:['Condenser water pump head with dry coolers (closed circuit, longer runs).','200–320 kPa',''],
    dpFWU:['Fan wall unit total static pressure.','250–400 Pa',''],
    dtAir:['Air temperature rise across the IT equipment; sets the airflow.','10–15 K',''],
    etaF:['Combined fan, motor and VFD efficiency.','55–70 %',''],
    envEF:['Grid emission factor for the CO₂ results. Blank uses the city value.','','Source: national grid data'],
    envW:['Energy to supply and treat one m³ of water. Blank uses the city value.','',''],
    refr:['Chiller refrigerant, for the leakage part of the CO₂ results.','',''],
    leak:['Refrigerant lost each year as a share of the charge.','1–3 %/yr',''],
    chW:['Refrigerant charge per kW of water-cooled chiller capacity.','0.2–0.4 kg/kW','Vendor data'],
    chA:['Refrigerant charge per kW of air-cooled chiller capacity.','0.3–0.5 kg/kW','Vendor data'],
    tE:['Electricity tariff for the running cost.','',''],
    tW:['Water tariff including treatment, for the running cost.','',''],
    tD:['Monthly demand charge on the peak power.','',''],
    red:['Extra installed capacity for redundancy in the initial cost.','20–33 % (N+1 to 2N on chillers)','']
  };
  const tip=document.createElement('div'); tip.className='itip'; tip.setAttribute('role','tooltip'); tip.hidden=true; document.body.append(tip);
  let cur=null;
  const unitOf=e=>{ const u=e.closest('.ubox')&&e.closest('.ubox').querySelector('.u'); return u?' '+u.textContent:''; };
  const defTxt=e=>e.tagName==='SELECT'?(e.options[Math.max(0,[...e.options].findIndex(o=>o.defaultSelected))]||{}).textContent:e.defaultValue===''?'blank (auto)':e.defaultValue+unitOf(e);
  const showTip=b=>{ const k=b.dataset.k, e=$(k), h=HELP[k];
    tip.innerHTML=`<b>${esc(b.dataset.name)}</b><p>${esc(h[0])}</p>${h[1]?`<p><span>Typical</span>${esc(h[1])}</p>`:''}${e&&k!=='city'?`<p><span>Default</span>${esc(defTxt(e))}</p>`:''}${h[2]?`<p class="src">${esc(h[2])}</p>`:''}`;
    tip.hidden=false; const r=b.getBoundingClientRect(), w=Math.min(300,innerWidth-24); tip.style.width=w+'px';
    tip.style.left=Math.min(Math.max(12,r.left-14),innerWidth-w-12)+'px'; const th=tip.offsetHeight; let y=r.bottom+8; if(y+th>innerHeight-8) y=r.top-th-8; tip.style.top=y+'px'; cur=b; };
  const hideTip=()=>{ tip.hidden=true; cur=null; };
  document.querySelectorAll('#inputs label[for]').forEach(l=>{ const k=l.htmlFor; if(!HELP[k]) return;
    const b=document.createElement('button'); b.type='button'; b.className='ihelp'; b.dataset.k=k;
    b.dataset.name=(INPUT_NAMES[k]||l.textContent).replace(/\s+/g,' ').trim().replace(/\s*\([^()]*\)$/,''); b.setAttribute('aria-label','About: '+b.dataset.name);
    b.addEventListener('mouseenter',()=>showTip(b)); b.addEventListener('mouseleave',()=>{ if(document.activeElement!==b) hideTip(); });
    b.addEventListener('focus',()=>showTip(b)); b.addEventListener('blur',hideTip);
    b.addEventListener('click',e=>{ e.preventDefault(); e.stopPropagation(); cur===b?hideTip():showTip(b); });
    l.append(b); });
  addEventListener('keydown',e=>{ if(e.key==='Escape') hideTip(); }); addEventListener('scroll',hideTip,{passive:true}); document.addEventListener('click',()=>{ if(cur) hideTip(); });

  // liquid cooling class: picking one sets the supply to the class limit and the return 10 K above; typing a supply shows its class
  const cls=$('lcls'), clsOf=t=>[17,27,32,40,45].find(x=>t<=x)||50;
  const syncCls=()=>{ const t=parseFloat($('lcs').value); if(!isNaN(t)) cls.value=String(clsOf(t)); };
  cls.addEventListener('change',()=>{ const t=+cls.value; $('lcs').value=t; $('lcr').value=Math.min(65,t+10); $('lcs').dispatchEvent(new Event('input',{bubbles:true})); });
  $('lcs').addEventListener('input',syncCls); syncCls();

  // calculated values under the inputs
  const calc=id=>{ const row=$(id).closest('.row')||$(id).closest('.ubox'), d=document.createElement('div'); d.className='calc'; row.after(d); return d; };
  const cHall=calc('acp'), cLC=calc('lcr'), cAir=calc('acr'), cW=$('calc-w'), cD=$('calc-d');
  // loop MW shown in the label of each share
  const mwTag=id=>{ const s=document.createElement('span'); s.className='lmw'; const l=document.querySelector(`label[for="${id}"]`); l.insertBefore(s,l.querySelector('.ihelp')); return s; }, mwL=mwTag('lcp'), mwA=mwTag('acp');
  const SHORT={wcc:'Towers',hyb:'Hybrid',adia:'Adiabatic coolers',acad:'Adiabatic pre-cooling'};
  const flow=L=>{ const dT=L.Tr-L.Ts, ls=L.Qs/(4.18*dT); return `ΔT <b>${fmt(dT,dT%1?1:0)} K</b> · design flow <b>${fmt(ls)} L/s</b>`; };
  const panelCalc=()=>{ if(typeof P==='undefined'||!P||!P.loops) return;
    const [LC,AIR]=P.loops, tot=P.lcp+P.acp, extra=[];
    if(tot>1.0001) extra.push(`shares add up to ${fmt(tot*100)} %: each loop is sized for its share, the heat stays at 100 % of IT`);
    if(P.acp>P.acpIn+1e-6) extra.push(`air share raised to ${fmt(P.acp*100)} % (the rest of the load)`);
    mwL.textContent=`${fmt(LC.Qs/1000,1)} MW`; mwA.textContent=`${fmt(AIR.Qs/1000,1)} MW`;
    cHall.innerHTML=extra.length?extra.map(x=>x[0].toUpperCase()+x.slice(1)).join('. ')+'.':'';
    cLC.innerHTML=LC.Qs>0?flow(LC):'No liquid loop'; cAir.innerHTML=AIR.Qs>0?flow(AIR):'No air loop';
    if(typeof RES!=='undefined'&&RES){ const wet=OPTIONS.filter(o=>o.water&&RES[o.id]&&RES[o.id].Wday>0);
      const lim=isFinite(P.tseDay)&&P.tseDay>=0||isFinite(P.tseYr)&&P.tseYr>=0;
      const dry=wet.filter(o=>RES[o.id].dryH>0).map(o=>`${SHORT[o.id]||o.short} runs dry ${fmt(RES[o.id].dryH)} h/yr`);
      const capped=o=>typeof CAPW!=='undefined'&&CAPW.includes(o.id), lst=a=>a.map(o=>`${SHORT[o.id]||o.short} <b>${fmt(RES[o.id].Wday)}</b>`).join(' · ');
      const inL=lim?wet.filter(capped):wet, over=lim?wet.filter(o=>!capped(o)):[];
      cW.innerHTML=!wet.length?'No system uses water.':(inL.length?`Peak-day water${lim?', kept within the limit':''}: ${lst(inL)} m³/day`:'')
        +(over.length?`${inL.length?'<br>':''}${lst(over)} m³/day on the peak day: cannot be limited (cooling towers always need make-up water)`:'')+(dry.length?'<br>'+dry.join(' · '):''); }
    const s=WX&&WX.station, a=s&&s.ashrae, mx=WX?Math.max(...WX.T):NaN;
    $('dbD').placeholder=a?`auto ${a.extDB}`:'auto'; $('wbD').placeholder=a?`auto ${a.extWB}`:'auto';
    if(cD) cD.innerHTML=(!isNaN(P.dbIn)||!isNaN(P.wbIn)?'<b>Entered values set the peak.</b><br>':'')+(a
      ?`Auto: <b>${a.extDB} °C db / ${a.extWB} °C wb</b> (ASHRAE 2025 extreme annual, ${esc(s.station)}); the peak also checks the weather year, hottest hour ${fmt(mx,1)} °C.<br>For reference, 0.4 % cooling: ${a.db04} °C db with ${a.mcwb04} °C mean coincident wb; 0.4 % evaporation: ${a.wb04} °C wb.`
      :`Auto: the hottest hours of the weather year (up to ${fmt(mx,1)} °C db).`);
    // station card on the Site tab
    const st=$('stcard'); if(!st||!WX) return;
    const mn=Math.min(...WX.T), it2=(k,v)=>`<div><span>${k}</span>${v}</div>`;
    st.innerHTML=s?it2('Station',`<b>${esc(s.station)}</b> · WMO ${esc(s.wmo)}`)+it2('Elevation',`${fmt(s.elev)} m`)+it2('Climate zone',`${esc(s.zone)} (ASHRAE 169)`)
        +it2('Weather year',`TMYx ${esc(s.period)} · ${fmt(WX.T.length)} h · ${fmt(mn,1)} to ${fmt(mx,1)} °C`)+it2('ASHRAE extreme',`${a.extDB} °C db / ${a.extWB} °C wb`)+it2('0.4 % cooling',`${a.db04} °C db / ${a.mcwb04} °C mcwb`)
      :WX.synthetic?it2('Weather','Approximate year from monthly normals (station data could not load)')
      :it2('Weather file',`<b>${esc(WX.name||'')}</b> · ${fmt(WX.T.length)} h · ${fmt(mn,1)} to ${fmt(mx,1)} °C`); };
  addEventListener('oel:run',panelCalc); panelCalc();
  if($('wxDl')) $('wxDl').onclick=()=>downloadWeather();
  // one Report button: a small menu with the PDF report and the Excel tables
  const rb=$('rptBtn'), rm=$('rptMenu');
  if(rb&&rm){ const shut=()=>{ rm.hidden=true; rb.setAttribute('aria-expanded','false'); };
    rb.onclick=e=>{ e.stopPropagation(); const o=rm.hidden; rm.hidden=!o; rb.setAttribute('aria-expanded',String(o)); if(o) rm.querySelector('button').focus(); };
    rm.addEventListener('click',()=>setTimeout(shut,0)); document.addEventListener('click',e=>{ if(!rm.contains(e.target)) shut(); }); addEventListener('keydown',e=>{ if(e.key==='Escape') shut(); }); }
  // results are shown after "Run simulation"; any input change (the model reruns on every change: fields, city, weather file, reset)
  // hides them again until the simulation is run again
  const sec=$('results'), rbx=$('runbox'), msg0=rbx&&rbx.querySelector('p').innerHTML;
  const stale=()=>{ if(!sec||sec.classList.contains('pending')) return; sec.classList.add('pending'); $('runSim').hidden=false;
    ['xpdf','xexec','xport','rptBtn'].forEach(id=>$(id)&&($(id).disabled=true));
    if(rbx) rbx.querySelector('p').innerHTML='<b>Inputs changed: the comparison needs updating.</b><br>Results for the previous inputs are hidden and cannot be exported. Compare the systems again for the new inputs.'; };
  addEventListener('oel:run',stale);
  const go=()=>{ if(SIMPEND){ SIMPEND.then(go); return; } if(rbx) rbx.querySelector('p').innerHTML=msg0; sec.classList.remove('pending'); $('runSim').hidden=true; ['xpdf','xexec','xport','rptBtn'].forEach(id=>$(id)&&($(id).disabled=false)); window.dispatchEvent(new CustomEvent('oel:shown')); };
  if(sec&&$('runSim')){ ['xpdf','xexec','xport','rptBtn'].forEach(id=>$(id)&&($(id).disabled=true)); $('runSim').onclick=go; $('runSim2').onclick=go; }
})();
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
    ['ASHRAE 90.4 maximum annualized MLC',mlcLimTxt()],
    [],
    [B('Load')],
    ['Cooling load (MW)',P.Qd/1000],
    ...P.loops.flatMap((L,i)=>[[`${loopName(i)}: equipment sized (MW)`,L.Qs/1000],[`${loopName(i)}: supply / return (°C)`,`${L.Ts} / ${L.Tr}`]]),
    ...P.loops.map((L,i)=>[`${loopName(i)}: heat MW at peak / annual split`,L.Qd/1000,+(L.Q/P.lf/1000).toFixed(3)]),
    [],
    ...(order().some(id=>RES[id].excluded)?[[B('Not applicable')],...order().filter(id=>RES[id].excluded).map(id=>[RES[id].o.name,RES[id].excluded])]:[]),
    [],
    [B('Inputs')],[B('Input'),B('Value')],...inputRows(document.querySelector('aside.inputs')||document,INPUT_NAMES,AUTO_IN)];
  // operating hours by month: free cooling / partial / chiller only, per option and loop
  const hrs=[['Option','Loop','Mode',...M,'Total h/yr']];
  order().forEach(id=>{ const r=RES[id]; P.loops.forEach((L,i)=>{ if(L.Q<=0) return;
    [['Free cooling',r.mFree],['Partial',r.mPart],['Chiller only',r.mMech]].forEach(([m,a])=>{ const v=a[i].map(x=>Math.round(x*sc)); hrs.push([r.o.name,`${loopName(i)} ${L.Ts}/${L.Tr} °C`,m,...v,v.reduce((s,x)=>s+x,0)]); }); }); });
  const sheets=[
    {name:'Summary',rows:summary,widths:[46,48,20]},
    {name:'Results',rows:[['Option','Electricity MWh/yr','Peak power MW','Annual pPUE (cooling)','Annual WUE L/kWh','Annual MLC','Water m³/yr','CO₂ t/yr','Running cost k$/yr','Initial cost low M$','Initial cost high M$','Payback vs air-cooled','Peak day water m³/day','Chillers MWh/yr','Heat-rejection fans MWh/yr','Pumps MWh/yr','CDU pumps + fan walls MWh/yr','CO₂ electricity t/yr','CO₂ water t/yr','CO₂ refrigerant t/yr','Status'],...order().map(id=>{ const r=RES[id]; return [r.o.name,Math.round(r.E),+(r.peak/1000).toFixed(2),+r.ppue.toFixed(3),+r.wue.toFixed(3),+r.mlc.toFixed(3),Math.round(r.W),Math.round(r.co2),Math.round(r.run/1e3),+(r.capLo/1e6).toFixed(1),+(r.capHi/1e6).toFixed(1),payback(r).txt,Math.round(r.Wday),Math.round(r.Ec),Math.round(r.Ef),Math.round(r.Ep),Math.round(r.Et),Math.round(r.co2E),Math.round(r.co2W),Math.round(r.co2R),r.excluded||'']; })],head:[0]},
    {name:'Operating hours',rows:hrs,head:[0]}];
  const slug=String(WX.name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'site';
  downloadBlob(xlsxBlob(window.UNITS?UNITS.xl(sheets):sheets),`cooling-plant-report-${slug}-${new Date().toISOString().slice(0,10)}.xlsx`);
}
$('xport').onclick=exportReport;
