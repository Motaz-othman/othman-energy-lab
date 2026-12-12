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
  // the results (cards and details) are drawn by the React island, which reads P, RES, DES, RANK, SCEN and WX
  window.dispatchEvent(new CustomEvent('oel:run'));
}
// the system opened in the results (the PDF report adds it to the recommended ones)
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

// input workspace: case toolbar (summary + actions, pinned), input tabs, changed-value markers, reset, status line under the results
(function(){
  const col=document.querySelector('.incol'), tog=$('intog'), sum=$('insum'); if(!col||!tog||!sum) return;
  const v=id=>{ const e=$(id); return e?e.value.trim():''; };
  const line=()=>{ const city=WX&&WX.name?WX.name:($('city').selectedOptions[0]||{}).textContent||'', db=v('dbD'), wb=v('wbD'), td=v('tseD'), ty=v('tseY'), it=+v('it')||0;
    sum.innerHTML=[`<b>${esc(city)}</b>`, `<b>${fmt(it,it<10?1:0)} MW</b> IT`, `liquid ${esc(v('lcp'))} % · air ${esc(v('acp'))} %`,
      db||wb?`design ${db?esc(db)+' °C db':''}${db&&wb?' / ':''}${wb?esc(wb)+' °C wb':''} (entered)`:'ASHRAE design',
      td||ty?`TSE ${td?fmt(+td)+' m³/day':''}${td&&ty?', ':''}${ty?fmt(+ty)+' k m³/yr':''}`:'TSE no limit'].map(x=>`<span>${x}</span>`).join(''); };
  // fold: inputs hidden, results only (remembered per browser)
  const fold=f=>{ col.classList.toggle('folded',f); tog.textContent=f?'Edit inputs':'Hide inputs'; tog.setAttribute('aria-expanded',String(!f));
    try{ localStorage.setItem('oel-cp-fold',f?'1':'0'); }catch(e){} };
  tog.onclick=()=>fold(!col.classList.contains('folded')); sum.onclick=()=>{ if(col.classList.contains('folded')) fold(false); };
  let f0=false; try{ f0=localStorage.getItem('oel-cp-fold')==='1'; }catch(e){} if(f0) fold(true);
  // tabs: one input section at a time
  const tabs=[...document.querySelectorAll('.itabs [role=tab]')];
  const show=t=>{ tabs.forEach(b=>{ const on=b===t; b.setAttribute('aria-selected',String(on)); b.tabIndex=on?0:-1; $(b.getAttribute('aria-controls')).hidden=!on; }); };
  tabs.forEach((b,i)=>{ b.onclick=()=>show(b); b.onkeydown=e=>{ const k={ArrowRight:1,ArrowLeft:-1}[e.key]; if(!k) return; const n=tabs[(i+k+tabs.length)%tabs.length]; show(n); n.focus(); }; });
  show(tabs[0]);
  // values changed from the defaults: marked in the list and on the tab; Reset to defaults puts them back
  const fields=()=>[...document.querySelectorAll('.ipanel input[type=number], .ipanel select:not(#city)')];
  const defIdx=e=>Math.max(0,[...e.options].findIndex(o=>o.defaultSelected)), isChg=e=>e.tagName==='SELECT'?e.selectedIndex!==defIdx(e):e.value!==e.defaultValue;
  // every value box in a .ubox wrapper (unit boxes already have one), so the list rows line up
  document.querySelectorAll('.ipanel input[type=number], .ipanel select').forEach(e=>{ if(e.closest('.ubox')||e.closest('#rates')||e.id==='city') return; const w=document.createElement('span'); w.className='ubox'; e.replaceWith(w); w.append(e); });
  const mark=()=>{ let n=0; fields().forEach(e=>{ const c=isChg(e); n+=c; (e.closest('.ubox')||e).classList.toggle('chg',c);
      const l=document.querySelector(`label[for="${e.id}"]`); if(l) l.classList.toggle('chg',c); });
    tabs.forEach(b=>b.classList.toggle('chg',fields().some(e=>$(b.getAttribute('aria-controls')).contains(e)&&isChg(e))));
    $('chgnote').textContent=n?`${n} value${n>1?'s':''} changed from the defaults`:'All values at their defaults'; $('resetIn').hidden=!n; };
  $('resetIn').onclick=()=>{ fields().forEach(e=>{ if(e.tagName==='SELECT') e.selectedIndex=defIdx(e); else e.value=e.defaultValue; }); mark(); run(); };
  document.querySelector('#inputs').addEventListener('input',mark);
  // status line under the results: weather, method, standards, model
  const status=()=>{ const st=$('statusline'); if(!st||!WX) return;
    st.innerHTML=`<span><b>Weather</b> ${esc(WX.name||'')}${WX.station?' · TMYx typical year':' · uploaded file'} · ${fmt(WX.T.length)} h</span><span><b>Method</b> hourly simulation</span><span><b>Standards</b> ASHRAE 90.1-2025 · 90.4 · AHRI 551/591</span><span><b>Model</b> v2026.12 · <a href="../../articles/how-to-use-cooling-plant-selector/index.html">method notes</a></span><span class="ok">Results up to date</span>`; };
  addEventListener('oel:run',()=>{ line(); status(); mark(); }); line(); mark();
})();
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
