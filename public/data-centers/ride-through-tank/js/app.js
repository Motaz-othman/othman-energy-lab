// ---------- Ride-Through Tank: sizing and page logic (simple calculator) ----------
const num=(id,d)=>{ const v=parseFloat($(id).value); return isNaN(v)?d:v; };
const money=v=>Math.abs(v)>=1e6?`$${fmt(v/1e6,2)}M`:`$${fmt(v/1e3)}k`;

// cooling energy for the ride-through time, stored at the supply/return difference, plus the safety margin
function rideThroughTank(i){
  const dT=Math.max(1,i.Tr-i.Ts), E=i.Q*i.min/60, Vnet=tankVolume(E,dT,i.eff), V=Vnet*(1+i.margin);
  return {dT,E,Vnet,V,...tankShape(V,i.Hmax),cost:V*i.costV};
}
function inputs(){
  const lim=(v,a,b)=>Math.min(b,Math.max(a,v));   // typed values are not held to the min / max of the fields
  return {Q:Math.max(0.1,num('eQ',20))*1000,min:Math.max(0.5,num('eMin',10)),Ts:num('eTs',30),Tr:num('eTr',40),eff:lim(num('eEff',85),50,100)/100,margin:Math.max(0,num('eMar',20))/100,Hmax:Math.max(3,num('eH',15)),costV:Math.max(0,num('eCost',500))};
}

let I=null, R=null, done=false;
function run(){
  const i=inputs(), r=rideThroughTank(i); I=i; R=r;
  const warns=['The chilled-water pumps and the CDUs or air handlers must run on UPS, or the tank cannot deliver its cooling. With liquid cooling, even 30–60 seconds without flow can trip the IT.'];
  if(i.Tr-i.Ts<1) warns.unshift(`<b>Return must be above supply.</b> The tank is sized at a ${fmt(r.dT)} K difference.`);
  $('eRes').className='';
  $('eRes').innerHTML=`
    <div class="kp">
      <div><b>Required tank volume</b><span class="v good">${fmt(r.V)} <small>m³</small></span><span class="l">Including the ${fmt(i.margin*100)}% safety margin</span></div>
      <div><b>Tank arrangement</b><span class="v">${r.n>1?r.n+' × ':''}Ø ${fmt(r.D,1)} × ${fmt(r.H,1)} <small>m</small></span><span class="l">${r.n>1?r.n+' tanks: diameter':'Diameter'} × height · ${fmt(r.area)} m² footprint</span></div>
      <div><b>Stored cooling energy</b><span class="v">${fmt(r.E)} <small>kWh</small></span><span class="l">${fmt(i.Q/1000,1)} MW for ${fmt(i.min,1)} min, before the margin</span></div>
      <div><b>Ride-through at 75% load</b><span class="v">${fmt(i.min/0.75,1)} <small>min</small></span><span class="l">The same tank at part load</span></div>
    </div>
    <p class="basis">Stored at a ${fmt(r.dT)} K supply / return difference with ${fmt(i.eff*100)}% tank efficiency.</p>
    ${warns.map(w=>`<p class="warn">${w}</p>`).join('')}`;
  done=true; $('eReport').disabled=false; $('eStatus').textContent='';
}
// any change after a calculation: the shown results are for the old inputs until Calculate is pressed again
function stale(){
  if(!done||$('eRes').classList.contains('old')) return;
  $('eRes').classList.add('old'); $('eReport').disabled=true;
  $('eRes').insertAdjacentHTML('afterbegin','<p class="stale">Inputs changed. Press <b>Calculate</b> to update the results.</p>');
}
$('inEmg').addEventListener('input',stale);
$('inEmg').addEventListener('submit',e=>{ e.preventDefault(); run(); });
$('eRun').onclick=run;
$('eReset').onclick=()=>{ $('inEmg').querySelectorAll('input[type=number]').forEach(el=>{ el.value=el.getAttribute('value')||''; }); $('eAdv').open=false; run(); };

// ---------- PDF report (shared/js/pdf-report.js, loaded on request) ----------
const pdfReady=()=>window.OEL_PDF?Promise.resolve():new Promise((ok,no)=>{ const s=document.createElement('script'); s.src='/shared/js/pdf-report.js';
  s.onload=ok; s.onerror=()=>no(new Error('The report writer could not be loaded. Check the connection and try again.')); document.head.appendChild(s); });
function reportSpec(){
  const i=I, r=R, date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  return {kicker:'Othman Energy Lab · Ride-Through Tank',title:'Ride-through tank sizing',docTitle:'Ride-Through Tank report',sub:`${fmt(i.Q/1000,1)} MW for ${fmt(i.min,1)} minutes · ${date}`,
    blocks:[
      {h:'Results',rows:[['Required tank volume',`${fmt(r.V)} m³ (including the ${fmt(i.margin*100)} % safety margin)`],['Net volume (before the margin)',`${fmt(r.Vnet)} m³`],
        ['Tank arrangement',`${r.n>1?r.n+' tanks, each ':''}Ø ${fmt(r.D,1)} × ${fmt(r.H,1)} m`],['Footprint',`${fmt(r.area)} m²`],
        ['Stored cooling energy',`${fmt(r.E)} kWh`],['Ride-through at 75 % load',`${fmt(i.min/0.75,1)} min`],['Indicative tank cost',`${money(r.cost)} (at ${fmt(i.costV)} $/m³)`]]},
      {h:'Warnings',warn:true,list:[...document.querySelectorAll('#eRes .warn')].map(p=>p.innerHTML)},
      {h:'Project inputs',bold:false,rows:[['Cooling load',`${fmt(i.Q/1000,1)} MW`],['Ride-through time',`${fmt(i.min,1)} minutes`],['Chilled-water supply / return',`${fmt(i.Ts,1)} °C / ${fmt(i.Tr,1)} °C`],
        ['Tank efficiency',`${fmt(i.eff*100)} %`],['Safety margin',`${fmt(i.margin*100)} %`],['Max tank height',`${fmt(i.Hmax,1)} m`],['Tank cost',`${fmt(i.costV)} $/m³`]]},
      {h:'Assumptions',list:['Water stores 4,180 kJ per m³ per K of supply / return difference.','Tank (stratification) efficiency is an input, not modelled: it allows for mixing at the thermocline.',
        'Tanks are vertical, with a height of 1 to 4 times the diameter, up to the maximum height; larger volumes are split into equal tanks.',
        'The chilled-water pumps and the CDUs or air handlers run on UPS throughout the changeover.','Cost is indicative (volume × the rate entered); use local quotes.']},
      {h:'Calculation basis (SI units)',si:true,list:[`Stored cooling: E = load × time = ${fmt(i.Q)} kW × ${fmt(i.min,1)} / 60 h = ${fmt(r.E)} kWh.`,
        `Net volume = E × 3,600 ÷ (4,180 × ${fmt(r.dT)} K × ${fmt(i.eff,2)}) = ${fmt(r.Vnet)} m³.`,`Required volume = net volume × (1 + ${fmt(i.margin,2)}) = ${fmt(r.V)} m³.`,
        'Method: oenergylab.com/articles/ride-through-tank-sizing/']}],
    foot:'Screening-level results; confirm the volume, tank arrangement and diffuser design with the tank supplier and a detailed design.'};
}
$('eReport').onclick=()=>{ if(!R) return; const b=$('eReport'); b.disabled=true; $('eStatus').textContent='Preparing the report…';
  pdfReady().then(()=>{ OEL_PDF.download(reportSpec(),`ride-through-tank-report-${fmt(I.Q/1000,1).replace(/,/g,'')}MW.pdf`); $('eStatus').textContent=''; })
    .catch(err=>{ $('eStatus').textContent=err.message; }).finally(()=>{ b.disabled=false; }); };

run();
