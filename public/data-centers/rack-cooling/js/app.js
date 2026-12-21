// ---------- Liquid Rack Cooling: page logic (simple calculator) ----------
// The model (rack.js rackStudy) and the platform data (platforms.js) are unchanged; this file reads the inputs exactly as before,
// shows the results and warnings, draws the CDU response chart when its panel is opened, and writes the PDF report.
const num=(id,d)=>{ const v=parseFloat($(id).value); return isNaN(v)?d:v; };
const lim=(v,a,b)=>Math.min(b,Math.max(a,v));   // typed values are not held to the min / max of the fields
const secs=s=>!isFinite(s)?'no limit':s<90?`${fmt(s,s<10?1:0)} s`:`${fmt(s/60,1)} min`;
const QUAL={vendor:'Published',reported:'Reported',est:'Estimate'};
let SCEN='jump', R=null, userTank=false, done=false;   // userTank: the tank was typed in; otherwise it follows the minimum

[...new Set(PLATFORMS.map(p=>p.group))].forEach(g=>{ const og=document.createElement('optgroup'); og.label=g;
  PLATFORMS.filter(p=>p.group===g).forEach(p=>{ const o=document.createElement('option'); o.value=p.id; o.textContent=p.name; og.appendChild(o); }); $('rP').appendChild(og); });
const plat=()=>PLATFORMS.find(p=>p.id===$('rP').value);

// platform defaults go into the fields; the user can still change them
function loadPlatform(){ const p=plat(); $('rPkw').value=p.P; $('rTs').value=Math.min(40,p.TsMax); $('rIdle').value=Math.round(p.idle*100); $('rVrack').value=p.Vrack;
  $('rPnote').textContent=`${fmt(p.P)} kW per rack${p.Ppeak>p.P?` (short peaks to ${fmt(p.Ppeak)} kW)`:''} · ${fmt(p.liq*100)}% to liquid · ASHRAE ${p.cls}`; }

// airflow is air, not water: shown as m³/h or CFM here rather than through the water units of units.js
const airTxt=v=>window.UNITS&&UNITS.sys==='us'?`${fmt(v*0.588578)} CFM`:`${fmt(v)} m³/h`;

function run(){
  const p=plat();
    const i={fluid:$('rFluid').value,P:Math.max(1,num('rPkw',p.P)),Ts:lim(num('rTs',Math.min(40,p.TsMax)),5,p.TrMax-2),margin:lim(num('rMargin',20),0,100)/100,idle:lim(num('rIdle',30),5,100)/100,
    tDet:Math.max(0,num('rDet',5)),tRamp:Math.max(0,num('rRamp',15)),tMCV:Math.max(0,num('rMCV',60)),
    Vrack:Math.max(1,num('rVrack',p.Vrack)),Vcdu:Math.max(0,num('rVcdu',40)),Vbuf:userTank?Math.max(0,num('rVbuf',0)):null,
    tcsL:Math.max(1,num('rTcsL',20)),tcsV:lim(num('rTcsV',0.8),0.3,3),sensAt:$('rSens').value,dTair:lim(num('rAir',12),5,25)};
  R=rackStudy(p,i); i.Vbuf=R.Vbuf; R.i=i; if(!userTank&&document.activeElement!==$('rVbuf')) $('rVbuf').value=R.Vbuf;   // never rewrite the field while it is being typed in
  $('rVbufNote').innerHTML=!isFinite(R.Vmin)?'No practical tank covers the response: use a faster MCV or VFD pump.':R.Vmin===0?'No tank needed.':userTank?`Minimum to cover the response: ${fmt(R.Vmin)} L/rack · <a href="#" id="rVbufReset">use it</a>`:`The minimum that covers the response.`;
  if($('rVbufReset')) $('rVbufReset').onclick=e=>{ e.preventDefault(); userTank=false; run(); };
  const r=R, a=r.noTank, b=r.tank, tk=`${fmt(i.Vbuf)} L/rack tank${isFinite(r.Vmin)&&i.Vbuf===r.Vmin?' (minimum)':''}`, withTank=i.Vbuf>0;
  // vendor floor: the published minimum flow, not the load jump, sets the safe minimum
  const atV=s=>p.minLpm&&s.ok&&s.F<=p.minLpm*(1+1e-4), floored=atV(a)||(withTank&&atV(b));
  const th=floored?rackStudy({...p,minLpm:null},i):null;   // thermal minimum without the vendor floor
  const over=r.Ts>p.TsMax+1e-9;
  $('rTsNote').innerHTML=over?`<span style="color:var(--bad)"><b>Above the ${fmt(p.TsMax)} °C maximum (ASHRAE ${p.cls}).</b></span>`:`Maximum ${fmt(p.TsMax)} °C (ASHRAE ${p.cls}).`;

  // the findings, in the same words as before: critical ones as warnings, the rest as basis notes
  const warns=[], notes=[];
  if(over) warns.push(`<b>Supply above the platform maximum:</b> ${fmt(r.Ts,r.Ts%1?1:0)} °C is above the ${fmt(p.TsMax)} °C maximum (ASHRAE ${p.cls}). This is risky unless confirmed in writing by the manufacturer for this platform.`);
  if(a.ok) notes.push(`<b>Variable flow</b> can go down to ${fmt(a.F)} L/min per rack at idle (${fmt(a.fSafe*100)}% of the operating flow)${withTank&&b.ok?`, or ${fmt(b.F)} L/min with the ${tk}`:''}${atV(a)?` (the vendor minimum)`:''}.`);
  else if(withTank&&b.ok) warns.push(`<b>Without a tank</b> the coolant passes ${fmt(r.Tr)} °C after a load jump even at full flow: the MCV (${fmt(i.tMCV)} s) is too slow for the loop water alone. With the ${tk}, variable flow can go down to ${fmt(b.F)} L/min per rack at idle (${fmt(b.fSafe*100)}%).`);
  else warns.push(`<b>No safe turndown:</b> after a load jump the coolant passes ${fmt(r.Tr)} °C even at full flow. Use a faster MCV or pump${withTank?', or a larger TCS tank':', or add a TCS buffer tank'}${i.sensAt==='cdu'?', or sense the return at the rack manifold':''}.`);
  if(floored) notes.push(`<b>Vendor minimum flow:</b> the manufacturer requires at least ${fmt(p.minLpm)} L/min per rack for even flow through every cold plate, so the minimum stops there${withTank?', with or without a tank':''}. The load jump alone would allow ${fmt(th.noTank.F,1)} L/min${withTank&&th.tank.ok?` (${fmt(th.tank.F,1)} L/min with the ${tk})`:''}; a tank cannot take the flow below the vendor minimum.`);
  (isFinite(r.Vmin)?notes:warns).push(`<b>Minimum TCS tank:</b> ${!isFinite(r.Vmin)?`no practical tank covers the response; use a faster MCV or VFD pump`:r.Vmin===0?'none needed; the water in the CDU and the TCS pipes covers the response':`${fmt(r.Vmin)} L per rack covers the response gap. Extra volume only lowers the supply rise; a faster VFD pump, not a bigger tank, lowers the minimum flow further`}.`);
  warns.push(`<b>Pump trip:</b> the rack reaches its limit in about ${secs(r.tPump)}. Run the standby CDU pump in hot standby.`);

  const s=withTank&&!a.ok&&b.ok?b:a, sLab=s===b?`with the ${tk}`:'no tank';
  $('rRes').className='';
  $('rRes').innerHTML=`
    <div class="kp">
      <div><b>Coolant flow per rack</b><span class="v good">${fmt(r.Fop)} <small>L/min</small></span><span class="l">At ${fmt(r.Ts,r.Ts%1?1:0)} °C supply, with the ${fmt(i.margin*100)}% margin (${fmt(r.Freq)} L/min without)</span></div>
      <div><b>Coolant return</b><span class="v">${fmt(r.TrOp,1)} <small>°C</small></span><span class="l">At the operating flow · limit ${fmt(r.Tr)} °C</span></div>
      <div><b>Heat to liquid</b><span class="v">${fmt(r.Ql,1)} <small>kW</small></span><span class="l">${fmt(p.liq*100)}% of ${fmt(r.P)} kW, removed by the CDU</span></div>
      <div><b>Remaining air load</b><span class="v">${fmt(r.Qa,1)} <small>kW</small></span><span class="l">Airflow <span class="air" data-nounits data-air="${r.air}">${airTxt(r.air)}</span> at a ${fmt(i.dTair)} K air rise</span></div>
      <div><b>Safe minimum flow at idle</b><span class="v${s.ok?'':' bad'}">${fmt(s.ok?s.F:r.Fop)} <small>L/min</small></span><span class="l">${s.ok?`${fmt(s.fSafe*100)}% of the operating flow · `:'100% · no turndown · '}${atV(s)?'vendor minimum · ':''}${sLab}</span></div>
      <div><b>Minimum TCS buffer tank</b><span class="v${isFinite(r.Vmin)?'':' bad'}">${isFinite(r.Vmin)?`${fmt(r.Vmin)} <small>L/rack</small>`:'None practical'}</span><span class="l">${!isFinite(r.Vmin)?'Use a faster MCV or VFD pump':r.Vmin===0?'The CDU and pipe water cover the response':'Covers the CDU response gap'}</span></div>
    </div>
    ${notes.map(n=>`<p class="basis">${n}</p>`).join('')}
    ${warns.map(w=>`<p class="warn">${w}</p>`).join('')}`;

  // CDU response detail (on demand)
  const rise=(x,lab)=>`<tr><td>${lab}</td><td>${x.ok?`${fmt(x.F)} L/min (${fmt(x.fSafe*100)}%)`:'Full flow, no turndown'}</td><td>+${fmt(x.rise,1)} K</td><td>${fmt(x.peak,1)} °C</td></tr>`;
  $('rCduBody').innerHTML=`
    <div class="tw"><table class="ct"><thead><tr><th>TCS loop</th><th>Safe minimum flow</th><th>TCS supply rise</th><th>Peak return</th></tr></thead>
      <tbody>${rise(a,'No tank')}${withTank?rise(b,`With the ${tk}`):''}</tbody></table></div>
    <div class="tw"><table class="ct"><thead><tr><th>Response chain</th><th>Time</th></tr></thead>
      <tbody>${r.chain.map(c=>`<tr><td>${c.k}<small>${c.d}</small></td><td>${secs(c.t)}</td></tr>`).join('')}
      <tr><td>Pump trip<small>time to the return limit at rated load</small></td><td>${secs(r.tPump)}</td></tr></tbody></table></div>`;

  // platform data and sources (on demand)
  const qrow=(l,v,k)=>`<tr><td>${l}</td><td>${v}</td><td>${QUAL[p.q[k]]||'–'}</td></tr>`;
  $('rPlat').innerHTML=`<p class="fnote">${esc(p.note)}</p>
    <div class="tw"><table class="ct"><thead><tr><th>Value</th><th>Data</th><th>Quality</th></tr></thead><tbody>
      ${qrow('Rack power',`${fmt(p.P)} kW${p.Ppeak>p.P?` (peaks to ${fmt(p.Ppeak)} kW)`:''}`,'P')}${qrow('Heat to liquid',`${fmt(p.liq*100)}%`,'liq')}
      ${qrow('Maximum supply',`${fmt(p.TsMax)} °C (ASHRAE ${p.cls})`,'TsMax')}${qrow('Maximum return',`${fmt(p.TrMax)} °C`,'TrMax')}
      ${qrow('Idle heat',`${fmt(p.idle*100)}%`,'idle')}${qrow('Buffer at the chips',`${fmt(p.Vrack)} L`,'Vrack')}
      <tr><td>Vendor minimum flow</td><td>${p.minLpm?`${fmt(p.minLpm)} L/min`:'Not published'}</td><td>${p.minLpm?'Published':'–'}</td></tr></tbody></table></div>
    <p class="fnote">Sources: ${p.src.map(([t,u])=>`<a href="${u}" rel="noopener" target="_blank">${esc(t)}</a>`).join(' · ')}</p>`;

  done=true; $('rReport').disabled=false; $('rStatus').textContent='';
  if($('rCdu').open) chart();
}
// any change after a calculation: the shown results are for the old inputs until Calculate is pressed again
function stale(){
  if(!done||$('rRes').classList.contains('old')) return;
  $('rRes').classList.add('old'); $('rReport').disabled=true;
  $('rRes').insertAdjacentHTML('afterbegin','<p class="stale">Inputs changed. Press <b>Calculate</b> to update the results.</p>');
}

// ---------- CDU response chart: Chart.js is loaded the first time the panel opens ----------
const chartReady=()=>window.Chart?Promise.resolve():new Promise((ok,no)=>{ const s=document.createElement('script'); s.src='/shared/lib/chart.umd.min.js';
  s.onload=ok; s.onerror=()=>no(new Error('The chart could not be loaded.')); document.head.appendChild(s); });
function chart(){
  if(!window.Chart){ chartReady().then(chart).catch(e=>{ $('rChartNote').textContent=e.message; }); return; }
  const r=R, i=r.i, limC=css('--bad'), o=baseOpts(), a=r.noTank, b=r.tank, withTank=i.Vbuf>0;
  o.scales.x={type:'linear',grid:{display:false},ticks:{color:css('--text2')},title:{display:true,color:css('--text2')}};
  o.scales.y.title={display:true,text:'Coolant, °C',color:css('--text2')};
  o.plugins.tooltip={mode:'nearest',intersect:false,callbacks:{label:x=>`${x.dataset.label}: ${fmt(x.raw.y,1)}${x.dataset.yAxisID==='y1'?' %':' °C'}`}};
  const line=(label,data,color,extra={})=>({label,data,borderColor:color,backgroundColor:color,borderWidth:2,pointRadius:0,tension:.2,...extra});
  const at=s=>s.ok?`${fmt(s.F)} L/min`:'full flow';
  let ds, title, note;
  if(SCEN==='jump'){
    const end=a.tr.at(-1).t;
    o.scales.x.title.text='Seconds after the load jump';
    o.scales.y1={position:'right',min:0,max:120,grid:{display:false},ticks:{color:css('--text2')},title:{display:true,text:'Rack flow, % of operating',color:css('--text2')}};
    ds=[line(`Return, no tank (${at(a)})`,a.tr.map(x=>({x:x.t,y:x.T})),css('--grey2')),
      line('TCS supply, no tank',a.tr.map(x=>({x:x.t,y:x.Ts})),css('--grey2'),{borderDash:[5,4],borderWidth:1.5})];
    if(withTank) ds.push(line(`Return, with tank (${at(b)})`,b.tr.map(x=>({x:x.t,y:x.T})),css('--brand'),{borderWidth:2.5}),
      line('TCS supply, with tank',b.tr.map(x=>({x:x.t,y:x.Ts})),css('--brand'),{borderDash:[5,4],borderWidth:1.5}));
    const s=withTank?b:a;
    ds.push(line('Rack flow',s.tr.map(x=>({x:x.t,y:x.f*100})),css('--s1'),{borderDash:[2,3],borderWidth:1.5,yAxisID:'y1'}),
      line('Return limit',[{x:0,y:r.Tr},{x:end,y:r.Tr}],limC,{borderDash:[6,4],borderWidth:1}));
    title=`Idle (${fmt(i.idle*100)}%) → ${fmt(r.P)} kW at once, from the safe minimum flow; VFD pump ${fmt(i.tRamp)} s, MCV ${fmt(i.tMCV)} s`;
    note=`The CDU reacts after ${fmt(r.tSense)} s. Until the MCV is open, the heat exchanger removes only the idle heat, so the TCS supply warms; the loop water${withTank?' and the tank':''} slow that rise.`;
  }else{
    o.scales.x.title.text='Seconds after the CDU pump trips';
    ds=[line('Return temperature',r.pumpTrace.map(x=>({x:x.t,y:x.T})),css('--brand'),{borderWidth:2.5}),
      line('Return limit',[{x:0,y:r.Tr},{x:r.pumpTrace.at(-1).t,y:r.Tr}],limC,{borderDash:[6,4],borderWidth:1})];
    title='CDU pump trips at rated load: no flow until the standby pump takes over';
    note=`Only the buffer at the chips (${fmt(i.Vrack)} L water-equivalent: cold-plate coolant and metal) absorbs the heat, starting ${fmt(r.head,1)} K below the limit. In practice the GPUs throttle soon after.`;
  }
  $('rChartTitle').textContent=title; $('rChartNote').textContent=note;
  $('rLegend').innerHTML=ds.map(d=>`<span><i style="background:${d.borderColor}"></i>${d.label}</span>`).join('');
  mk('rChart',{type:'line',data:{datasets:ds},options:o});
}

$('rP').onchange=()=>{ userTank=false; loadPlatform(); stale(); };   // a new platform starts from its own minimum tank
$('rVbuf').addEventListener('blur',()=>{ if($('rVbuf').value===''&&userTank){ userTank=false; stale(); } });   // left empty: back to the minimum
$('inRack').addEventListener('input',e=>{ if(e.target.id==='rVbuf') userTank=$('rVbuf').value!==''; stale(); });
$('inRack').addEventListener('change',e=>{ if(e.target.tagName==='SELECT') stale(); });
$('inRack').addEventListener('submit',e=>{ e.preventDefault(); run(); });
$('rRun').onclick=run;
$('rReset').onclick=()=>{ $('rP').selectedIndex=0; $('rFluid').value='pg25'; $('rSens').value='rack';
  $('inRack').querySelectorAll('input[type=number]').forEach(el=>{ el.value=el.getAttribute('value')||''; });
  userTank=false; loadPlatform(); $('rAdv').open=false; run(); };
document.querySelectorAll('#rScen button').forEach(b=>b.onclick=()=>{ SCEN=b.dataset.s; document.querySelectorAll('#rScen button').forEach(x=>{ x.classList.toggle('on',x===b); x.setAttribute('aria-pressed',String(x===b)); }); chart(); });
$('rCdu').addEventListener('toggle',()=>{ if($('rCdu').open&&R) chart(); });
window.addEventListener('oel:units',()=>document.querySelectorAll('#rRes .air').forEach(el=>{ el.textContent=airTxt(+el.dataset.air); }));

// ---------- PDF report (shared/js/pdf-report.js, loaded on request) ----------
const pdfReady=()=>window.OEL_PDF?Promise.resolve():new Promise((ok,no)=>{ const s=document.createElement('script'); s.src='/shared/js/pdf-report.js';
  s.onload=ok; s.onerror=()=>no(new Error('The report writer could not be loaded. Check the connection and try again.')); document.head.appendChild(s); });
function reportSpec(){
  const r=R, i=r.i, p=r.p, f=r.f, a=r.noTank, b=r.tank, withTank=i.Vbuf>0, date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  const flowS=x=>x.ok?`${fmt(x.F)} L/min (${fmt(x.fSafe*100)} % of the operating flow)`:'full flow, no safe turndown';
  const txt=sel=>[...document.querySelectorAll(sel)].filter(x=>!x.closest('.stale')).map(x=>x.innerHTML);
  return {kicker:'Othman Energy Lab · Liquid Rack Cooling',title:'Liquid rack cooling',docTitle:'Liquid Rack Cooling report',sub:`${p.name} · ${fmt(r.P)} kW · ${fmt(r.Ts,r.Ts%1?1:0)} °C supply · ${date}`,
    blocks:[
      {h:'Results',rows:[['Coolant flow per rack',`${fmt(r.Fop)} L/min (with the ${fmt(i.margin*100)} % margin; ${fmt(r.Freq)} L/min without)`],
        ['Coolant supply / return',`${fmt(r.Ts,1)} °C / ${fmt(r.TrOp,1)} °C at the operating flow (return limit ${fmt(r.Tr)} °C)`],
        ['Heat to liquid',`${fmt(r.Ql,1)} kW (${fmt(p.liq*100)} % of ${fmt(r.P)} kW)`],['Remaining air load',`${fmt(r.Qa,1)} kW; airflow ${airTxt(r.air)} at a ${fmt(i.dTair)} K air rise`],
        ['Safe minimum flow at idle, no tank',flowS(a)],...(withTank?[[`Safe minimum flow at idle, with ${fmt(i.Vbuf)} L/rack tank`,flowS(b)]]:[]),
        ['Minimum TCS buffer tank',!isFinite(r.Vmin)?'no practical tank covers the response':r.Vmin===0?'none needed':`${fmt(r.Vmin)} L per rack`],['Pump trip, time to the return limit',secs(r.tPump)]]},
      {h:'Warnings',warn:true,list:txt('#rRes .warn')},
      {h:'Findings',list:txt('#rRes .basis')},
      {h:'CDU performance',rows:[['TCS supply rise while the MCV opens, no tank',`+${fmt(a.rise,1)} K (peak return ${fmt(a.peak,1)} °C)`],
        ...(withTank?[[`TCS supply rise, with ${fmt(i.Vbuf)} L/rack tank`,`+${fmt(b.rise,1)} K (peak return ${fmt(b.peak,1)} °C)`]]:[]),
        ...r.chain.map(c=>[`${c.k} (${c.d.replace(/\s*⇄\s*/g,' to and from ')})`,secs(c.t)])]},
      {h:'Platform',bold:false,rows:[['Rack',p.name],['Rack power',`${fmt(p.P)} kW${p.Ppeak>p.P?`, short peaks to ${fmt(p.Ppeak)} kW`:''} (${QUAL[p.q.P]})`],['Heat to liquid',`${fmt(p.liq*100)} % (${QUAL[p.q.liq]})`],
        ['Maximum supply / return',`${fmt(p.TsMax)} °C (${QUAL[p.q.TsMax]}) / ${fmt(p.TrMax)} °C (${QUAL[p.q.TrMax]}), ASHRAE ${p.cls}`],['Idle heat',`${fmt(p.idle*100)} % (${QUAL[p.q.idle]})`],
        ['Buffer at the chips',`${fmt(p.Vrack)} L (${QUAL[p.q.Vrack]})`],['Vendor minimum flow',p.minLpm?`${fmt(p.minLpm)} L/min per rack`:'not published'],['Notes',p.note],
        ...p.src.map(([t,u],k)=>[k?'':'Sources',`${t}: ${u}`])]},
      {h:'Project inputs',bold:false,rows:[['Coolant',f.name],['Coolant supply to the rack',`${fmt(i.Ts,1)} °C`],['Rack power',`${fmt(i.P)} kW`],['Flow margin',`${fmt(i.margin*100)} %`],['Idle heat',`${fmt(i.idle*100)} %`],
        ['Buffer tank on the TCS loop',`${fmt(i.Vbuf)} L per rack${userTank?'':' (the minimum)'}`],['VFD pump ramp / MCV stroke',`${fmt(i.tRamp)} s / ${fmt(i.tMCV)} s`],
        ['CDU sensing + control',`${fmt(i.tDet)} s, return sensed at the ${i.sensAt==='cdu'?'CDU':'rack manifold'}`],['Pipe run CDU to rack',`${fmt(i.tcsL)} m at ${fmt(i.tcsV,1)} m/s`],
        ['Buffer at the chips / coolant in CDU',`${fmt(i.Vrack)} L / ${fmt(i.Vcdu)} L per rack`],['Air temperature rise',`${fmt(i.dTair)} K`]]},
      {h:'Assumptions',list:['One rack and its share of the TCS loop, modelled as two water masses (the chips; the CDU, pipes and buffer tank) in 0.02 s time steps.',
        'The CDU senses the rise, then the VFD pump ramps the flow and the MCV opens the facility water to the heat exchanger; until it is open the heat exchanger removes only the idle heat.',
        'Platform values carry their data quality (published, reported or estimate); buffer volumes, idle heat and CDU timings are estimates unless vendor values were entered.',
        'Chiller plant resets on the facility water side are not part of this check.']},
      {h:'Calculation basis (SI units)',si:true,list:[`Heat to liquid = ${fmt(r.P)} kW × ${fmt(p.liq,2)} = ${fmt(r.Ql,1)} kW; to air ${fmt(r.Qa,1)} kW.`,
        `Required flow = heat to liquid ÷ (ρ × cp × (maximum return − supply)) = ${fmt(r.Ql,1)} kW ÷ (${fmt(f.rho)} kg/m³ × ${fmt(f.cp,2)} kJ/kg·K × (${fmt(r.Tr)} − ${fmt(r.Ts,1)}) K) = ${fmt(r.Freq)} L/min; with the ${fmt(i.margin*100)} % margin ${fmt(r.Fop)} L/min.`,
        `Airflow = air heat ÷ (1.2 kg/m³ × 1.006 kJ/kg·K × ${fmt(i.dTair)} K) = ${fmt(r.air)} m³/h.`,
        `Pump trip = (return limit − operating return) × chip buffer × cp ÷ heat to liquid = ${fmt(r.head,1)} K × ${fmt(i.Vrack)} L × ${fmt(f.cp,2)} kJ/kg·K ÷ ${fmt(r.Ql,1)} kW, about ${secs(r.tPump)}.`,
        'Safe minimum flow: the lowest idle flow from which a jump to rated heat keeps the return at or below its limit, never below the vendor minimum.',
        'Method: oenergylab.com/articles/gb300-nvl72-liquid-cooling/']}],
    foot:'Screening-level results; confirm flows, temperatures and response times with the rack and CDU vendors and a detailed design.'};
}
$('rReport').onclick=()=>{ if(!R) return; const btn=$('rReport'); btn.disabled=true; $('rStatus').textContent='Preparing the report…';
  pdfReady().then(()=>{ OEL_PDF.download(reportSpec(),`liquid-rack-cooling-report-${R.p.id}.pdf`); $('rStatus').textContent=''; })
    .catch(err=>{ $('rStatus').textContent=err.message; }).finally(()=>{ btn.disabled=false; }); };

loadPlatform(); run();
