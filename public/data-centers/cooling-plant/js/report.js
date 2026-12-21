// ---------- PDF report: a print-ready A4 page built from the current results; saved with the browser's "Save as PDF" ----------
const RPT_C={s1:'#2a78d6',s2:'#eb6834',s3:'#1baf7a',s4:'#eda100',grey:'#c9c8c3',grey2:'#9f9e99',brand:'#0b5cad',text:'#0b0b0b',text2:'#52514e',border:'#e3e2de'};
const RPT_CSS=`
:root{--bg:#f6f6f4;--surface:#fff;--border:#e3e2de;--text:#0b0b0b;--text2:#52514e;--muted:#6f6e69;--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--grey:#c9c8c3;--grey2:#9f9e99;--good:#1a7f37;--warn:#b26b00;--bad:#c62828;--brand:#0b5cad;--brand-ink:#0a4f95}
@page{size:A4;margin:14mm 13mm 16mm}
@page{@bottom-left{content:"Othman Energy Lab · Cooling Plant Selector";font:8pt system-ui,sans-serif;color:#6f6e69}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt system-ui,sans-serif;color:#6f6e69}}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#e9e9e6;color:var(--text);font:9.5pt/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Helvetica Neue","Segoe UI",Roboto,sans-serif}
.doc{max-width:186mm;margin:0 auto;background:#fff;padding:0}
@media screen{.doc{margin:16px auto 40px;padding:14mm 13mm;box-shadow:0 2px 16px rgba(0,0,0,.12)}}
.bar{position:sticky;top:0;z-index:5;display:flex;gap:10px;align-items:center;justify-content:center;padding:10px;background:#0b0b0b;color:#fff;font-size:13px}
.bar button{font:inherit;font-weight:600;border:0;border-radius:6px;padding:7px 14px;background:var(--brand);color:#fff;cursor:pointer}
.bar span{opacity:.75}
@media print{.bar{display:none}body{background:#fff}}
header.top{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid var(--brand);padding-bottom:8px;margin-bottom:14px}
.logo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:11pt}.logo svg{width:26px;height:26px}.logo b{color:var(--brand)}
.meta{text-align:right;font-size:8.5pt;color:var(--text2)}
h1{font-size:19pt;line-height:1.15;margin:0 0 4px;letter-spacing:-.01em}
.lead{color:var(--text2);margin:0 0 12px}
h2{font-size:12.5pt;margin:18px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--border);break-after:avoid}
h3{font-size:10pt;margin:12px 0 6px;break-after:avoid}
.sec{break-before:auto}.sec>h2{margin-top:22px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}
.box{border:1px solid var(--border);border-radius:8px;padding:10px 12px;break-inside:avoid}
.box h3{margin-top:0}
dl.kv{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:0}dl.kv dt{color:var(--text2)}dl.kv dd{margin:0;font-weight:600}
.rec{border:1.5px solid var(--brand);background:#fcf0f5;border-radius:10px;padding:12px 14px;margin:12px 0;break-inside:avoid}
.rec .tl{font-size:8pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--brand-ink)}
.rec .nm{font-size:14pt;font-weight:700;margin:2px 0 8px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.kpi{background:#fff;border:1px solid var(--border);border-radius:7px;padding:6px 8px}.kpi .v{font-size:12pt;font-weight:700}.kpi .l{font-size:7.5pt;color:var(--text2);line-height:1.25}
p.why{margin:8px 0 0}
table{width:100%;border-collapse:collapse;font-size:8pt;margin:4px 0 2px;break-inside:auto}
thead{display:table-header-group}tr{break-inside:avoid}
th{text-align:left;font-weight:700;background:#f2f2ef;border-bottom:1px solid var(--grey);padding:4px 5px;vertical-align:bottom}
td{border-bottom:1px solid var(--border);padding:3.5px 5px;vertical-align:top}
th:not(:first-child),td:not(:first-child){text-align:right}td.l,th.l{text-align:left!important}
tr.best td{background:#eef7f2;font-weight:600}td.hi{color:var(--brand-ink);font-weight:700}
.tag{display:inline-block;font-size:7pt;font-weight:700;border-radius:9px;padding:0 6px;margin-left:5px;background:#e6eef8;color:var(--brand-ink);white-space:nowrap}.tag.x{background:#fbeaea;color:var(--bad)}.tag.ok{background:#e7f3ec;color:var(--good)}
.sbar{display:none}
.note{font-size:7.8pt;color:var(--muted);margin:3px 0 0}
.chart{break-inside:avoid;margin:6px 0 10px}.chart .ct{font-weight:700;font-size:9pt;margin-bottom:2px}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:7.5pt;color:var(--text2);margin:2px 0 4px}.legend i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
ul{margin:4px 0;padding-left:16px}li{margin:2px 0}
.cols2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.schem{display:block;width:100%;height:auto;margin:4px 0}
.modes .mbar{display:flex;height:12px;border-radius:3px;overflow:hidden;margin:3px 0}.modes .mode{margin:6px 0}.modes .mv{font-size:7.8pt;color:var(--text2)}
.method{font-size:8pt}.method li{margin:3px 0}code{font-size:7.6pt}
.disc{font-size:7.8pt;color:var(--muted);border-top:1px solid var(--border);margin-top:16px;padding-top:8px}
`;
const RPT_LOGO='<img src="data:image/png;base64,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" alt="" style="width:26px;height:26px">';

// round axis step: 1, 2, 2.5 or 5 × 10^n
function rptStep(x){ const p=Math.pow(10,Math.floor(Math.log10(x))), m=x/p; return p*(m<=1?1:m<=2?2:m<=2.5?2.5:m<=5?5:10); }
// horizontal bar chart as SVG: rows [{label, segs:[[value,color]] }] or a range [lo,hi]; value text at the bar end
function rptBars(rows,unit,dec,range){
  const W=680, L=285, R=78, rh=22, H=rows.length*rh+22, top=Math.max(1e-9,...rows.map(r=>range?r.hi:r.segs.reduce((s,x)=>s+x[0],0)));
  const st=rptStep(top/4), max=Math.ceil(top/st-1e-9)*st, ticks=[]; for(let t=0;t<=max+st/2;t+=st) ticks.push(t);
  const sx=v=>L+(W-L-R)*v/max, dt=st<1?(st<0.1?2:1):0;
  let g=ticks.map(t=>`<line x1="${sx(t)}" x2="${sx(t)}" y1="0" y2="${rows.length*rh}" stroke="${RPT_C.border}"/><text x="${sx(t)}" y="${rows.length*rh+13}" font-size="9" fill="${RPT_C.text2}" text-anchor="middle">${fmt(t,dt)}</text>`).join('');
  rows.forEach((r,k)=>{ const y=k*rh+4;
    g+=`<text x="${L-8}" y="${y+11}" font-size="10" fill="${RPT_C.text}" text-anchor="end"${r.bold?' font-weight="700"':''}>${esc(r.label)}</text>`;
    if(range){ g+=`<rect x="${sx(r.lo)}" y="${y}" width="${Math.max(1,sx(r.hi)-sx(r.lo))}" height="14" rx="3" fill="${r.bold?RPT_C.s1:RPT_C.grey}"/><text x="${sx(r.hi)+5}" y="${y+11}" font-size="9.5" fill="${RPT_C.text2}">${fmt(r.lo,dec)}–${fmt(r.hi,dec)} ${unit}</text>`; return; }
    let x0=0; r.segs.forEach(([v,c])=>{ if(v>0) g+=`<rect x="${sx(x0)}" y="${y}" width="${Math.max(.5,sx(x0+v)-sx(x0))}" height="14" fill="${c}"/>`; x0+=v; });
    g+=`<text x="${sx(x0)+5}" y="${y+11}" font-size="9.5" fill="${RPT_C.text2}">${fmt(x0,dec)} ${unit}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}
// monthly operating hours, stacked columns
function rptMonthly(r,i){
  const M=['J','F','M','A','M','J','J','A','S','O','N','D'], sc=8760/WX.T.length, W=680, H=158, L=34, B=18, T=8, cw=(W-L)/12;
  const sets=[[r.mFree[i],RPT_C.s3],[r.mPart[i],RPT_C.s1],[r.mMech[i],RPT_C.s2]], y=v=>T+(H-B-T)*(1-v/744);
  let g=[0,186,372,558,744].map(t=>`<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="${RPT_C.border}"/><text x="${L-5}" y="${y(t)+3}" font-size="9" fill="${RPT_C.text2}" text-anchor="end">${t}</text>`).join('');
  M.forEach((m,k)=>{ let acc=0; const x=L+k*cw+cw*.18, w=cw*.64;
    sets.forEach(([a,c])=>{ const v=a[k]*sc; if(v>0) g+=`<rect x="${x}" y="${y(acc+v)}" width="${w}" height="${y(acc)-y(acc+v)}" fill="${c}"/>`; acc+=v; });
    g+=`<text x="${x+w/2}" y="${H-5}" font-size="9" fill="${RPT_C.text2}" text-anchor="middle">${m}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}
const rptLegend=items=>`<div class="legend">${items.map(([l,c])=>`<span><i style="background:${c}"></i>${l}</span>`).join('')}</div>`;
const rptTable=id=>{ const h=$(id)?$(id).innerHTML:''; return h.replace(/class="click( best)?"/g,(m,b)=>b?'class="best"':'').replace(/ data-sys="[^"]*"/g,''); };


// ---------- shared model for both reports: plant IDs, ranks, recommendation, sensitivity, notes (same rules as the workspace) ----------
const RPT_SH={acc:'Air-cooled',accfc:'AC + dry coolers',acad:'AC + adiabatic',adia:'WC + adiabatic',wcc:'WC + towers',hyb:'WC + hybrid',wcdc:'WC + dry coolers'};
const RPT_CRIT=[['Electricity','E'],['Water','W'],['Peak power','peak'],['Initial cost','capMid'],['CO₂','co2']];
function rptModel(){
  const ids=order(), pid=Object.fromEntries(OPTIONS.map((o,i)=>[o.id,'P'+(i+1)])), rank=Object.fromEntries(RANK.map((id,i)=>[id,i+1]));
  const rec=SCEN.plenty||RANK[0]||null, low=RANK.length?RANK.reduce((m,id)=>RES[id].E<RES[m].E?id:m,RANK[0]):null;
  let v=null;
  if(RANK.length>=2){ const a=RANK[0], b=RANK[1], clone=()=>Object.fromEntries(Object.entries(RES).map(([k,r])=>[k,{...r}]));
    const flipsAt=f=>{ const fl={}; WEIGHTS.forEach(w=>{ if(!P[w.id]) return; const l=w.l.replace(/ \(.*\)/,'').toLowerCase();
      [[1+f,'more'],[1-f,'less']].forEach(([m,t])=>{ const r=score(clone(),{...P,[w.id]:P[w.id]*m},DES); if(r[0]&&r[0]!==a) (fl[r[0]]=fl[r[0]]||[]).push(`${l} counts ${f*100} % ${t}`); }); }); return fl; };
    const f25=flipsAt(.25), f50=Object.keys(f25).length?f25:flipsAt(.5), lvl=Object.keys(f25).length?'close':Object.keys(f50).length?'lead':'clear';
    const diff=RPT_CRIT.map(([l,k])=>{ const x=RES[a][k], y=RES[b][k]; return [l,Math.abs(y)<1e-9?(Math.abs(x)<1e-9?0:null):(x-y)/y*100]; });
    v={a,b,gap:RES[a].score-RES[b].score,flips:lvl==='clear'?{}:f50,lvl,diff}; }
  const mlc=mlcLim();
  const notes=id=>{ const r=RES[id], d=DES[id];
    return [...r.warns,...(d.warns||[]).map(w=>typeof w==='string'?w:'').filter(Boolean),
      mlc!=null&&r.mlc>mlc?`Exceeds the ASHRAE 90.4 maximum MLC (${r.mlc.toFixed(3)} > ${mlc.toFixed(2)}).`:'',
      r.dryH>0&&!r.excluded?`Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr.`:'',
      r.shortH>0&&!r.excluded?`Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX-1)*100)} % over); size them for dry operation.`:''].filter(Boolean)
      .filter((x,i,a)=>a.indexOf(x)===i).map(x=>x.endsWith('.')?x:x+'.'); };
  const lvlTxt={clear:'Clear winner',lead:'Leads',close:'Close call'};
  const why=v?Object.entries(v.flips).map(([id,l])=>`${pid[id]} ${RPT_SH[id]} ranks first if ${l.slice(0,2).join(', or ')}${l.length>2?` (+${l.length-2} more)`:''}.`):[];
  const sens=v?(v.lvl==='clear'?`${pid[v.a]} stays first when any one priority counts 50 % more or less.`:v.lvl==='lead'?`${pid[v.a]} stays first within ±25 % on each priority. ${why.join(' ')}`:`Close ranking: ${why.join(' ')}`):'Fewer than two applicable systems: no sensitivity.';
  const sel=PICK&&RES[PICK]?PICK:rec;
  return {ids,pid,rank,rec,low,v,mlc,notes,lvlTxt,sens,sel,nR:RANK.length};
}
const rptPct=d=>d==null?'vs none':Math.abs(d)<.5?'same':d>200?`×${fmt(1+d/100,0)}`:`${d>0?'+':'−'}${fmt(Math.abs(d),Math.abs(d)<10?1:0)} %`;
const rptPid=(M,id)=>`<span class="pid">${M.pid[id]}</span>`;
const rptCase=(M,id)=>id?`${M.pid[id]} ${RPT_SH[id]}`:'–';
// the KPI tiles of one system; with a reference system, each tile also gives the difference (as text, never colour alone)
function rptKpis(r,ref){
  const d=k=>{ if(!ref||ref===r) return ''; const x=r[k], b=ref[k]; if(Math.abs(x-b)<=Math.max(1e-9,Math.abs(b)*5e-4)) return '<div class="d">same</div>';
    const p=Math.abs(b)<1e-9?null:(x-b)/b*100; return `<div class="d">${x<b?'▼':'▲'} ${p!=null?`${p>0?'+':'−'}${fmt(Math.abs(p),Math.abs(p)<10?1:0)} %`:'against zero'}</div>`; };
  const k=(v,l,key)=>`<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div>${key?d(key):''}</div>`;
  return `<div class="kpis">${k(fmt(r.E/1000,1)+' GWh/yr','Cooling electricity','E')}${k(r.ppue.toFixed(3),'pPUE (cooling, annual)','ppue')}${k((r.W<1?'0':fmt(r.W/1000))+' k m³/yr','Water','W')}${k(fmt(r.run/1e6,2)+' M$/yr','Operating cost','run')}${k(fmt(r.co2/1000,1)+' kt/yr','CO₂ emissions','co2')}${k(fmt(r.peak/1000,2)+' MW','Peak power, 100 % IT','peak')}${k(fmt(r.capLo/1e6,1)+'–'+fmt(r.capHi/1e6,1)+' M$','Estimated CAPEX','capMid')}${k(r.W<1?'0':r.wue.toFixed(2),'WUE, L/kWh','')}</div>`;
}
// advantages and limitations of one system against another: differences on the scored criteria, then its engineering notes
function rptProsCons(M,a,b){
  if(!b) return {pros:[],cons:M.notes(a)};
  const ra=RES[a], rb=RES[b], pros=[], cons=[];
  RPT_CRIT.forEach(([l,k])=>{ const x=ra[k], y=rb[k]; if(Math.abs(x-y)<=Math.max(1e-9,Math.abs(y)*.005)) return;
    const p=Math.abs(y)<1e-9?null:Math.abs(x-y)/y*100;
    const t=p==null?`${l}: uses some, against none for ${M.pid[b]} ${RPT_SH[b]}`:`${l}: ${fmt(p,p<10?1:0)} % ${x<y?'lower':'higher'} than ${M.pid[b]} ${RPT_SH[b]}`;
    (x<y?pros:cons).push(t); });
  return {pros,cons:[...cons,...M.notes(a)]};
}
const rptHead=(kind,date)=>`<header class="top"><div class="logo">${RPT_LOGO}<span>Othman Energy <b>Lab</b></span></div><div class="meta">${kind}<br>${date}</div></header>`;
const rptDoc=(title,h,cls)=>`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${RPT_CSS}${RPT_CSS2}</style></head>
<body class="${cls}"><div class="bar"><button onclick="print()">Save as PDF / Print</button><span>In the print dialog choose “Save as PDF”.</span></div><div class="doc">${window.UNITS?UNITS.html(h):h}</div>
<script>addEventListener('load',()=>setTimeout(()=>print(),400));<\/script></body></html>`;
const rptDisc=`<div class="disc">Screening-level study made with the Othman Energy Lab Cooling Plant Selector (oenergylab.com). Results depend on the inputs listed and on typical equipment performance; confirm with vendor selections and a detailed design before procurement.</div>`;
const RPT_CSS2=`
.pid{display:inline-block;min-width:22px;padding:0 3px;margin-right:4px;border:1px solid currentColor;font:600 8pt ui-monospace,Consolas,monospace;text-align:center;vertical-align:1px}
.rec .sub{margin:0 0 8px;color:var(--text2);font-size:8.6pt}
.rec{background:#f2f7fd}
.rec.bad{border-color:var(--bad);background:#fdf2f2}
.kpi .d{font-size:7.5pt;color:var(--text2);margin-top:1px}
.selb{border:1px solid var(--grey);border-radius:8px;padding:10px 12px;margin:0 0 12px;break-inside:avoid}
.selb .tl{font-size:8pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--text2)}
.selb .nm2{font-size:11.5pt;font-weight:700;margin:2px 0 8px}.selb .nm2 span{font-size:8.6pt;font-weight:400;color:var(--text2)}
table.cmp td{white-space:nowrap}table.cmp th{white-space:normal;line-height:1.2}table.cmp th small{display:block;font-weight:400;color:var(--text2);white-space:nowrap}table.cmp td.l:nth-child(2){white-space:nowrap}table.cmp td.st{white-space:normal;min-width:62px;text-align:left}table.cmp td.st .tag{white-space:normal;margin-left:0}
td:not(.l){white-space:nowrap}
table.tr{width:auto;min-width:60%;break-inside:avoid}
td.l:first-child{white-space:nowrap}table.res td.l:first-child,table.inp td.l{white-space:normal}
table.inp td{padding:2.6px 5px}h3.inph{break-before:page;margin-top:0}
.disc{break-before:avoid;break-inside:avoid}
table.chk td{white-space:nowrap}table.chk td:last-child{white-space:normal}
h2 .sn{display:inline-block;min-width:20px;margin-right:6px;color:var(--brand)}
ol.toc{list-style:none;margin:6px 0 14px;padding:0;columns:2;column-gap:20px;font-size:9pt}ol.toc li{margin:2px 0}ol.toc span{display:inline-block;width:20px;color:var(--brand);font-weight:700}
.sch{border:1px solid var(--border);border-radius:6px;padding:6px;break-inside:avoid}
body.exec{font-size:9pt}
body.exec h1{font-size:17pt}
body.exec h2{margin:12px 0 6px}
body.exec .grid2.sm .box{padding:7px 10px}
body.exec .rec{margin:10px 0}
body.exec ul{margin:2px 0}
body.exec .disc{margin-top:10px}
`;
function rptBasis(){
  const st=WX.station, desSrc=isNaN(P.dbIn)||isNaN(P.wbIn)?(ashrae()?'ASHRAE 2025 extreme annual values':'hottest hours in the weather data'):'entered design values';
  return `<div class="grid2">
    <div class="box"><h3>Site and climate</h3><dl class="kv">
      <dt>Location</dt><dd>${esc(WX.name)}</dd>
      ${st?`<dt>Weather station</dt><dd>${esc(st.station)} (WMO ${esc(st.wmo)})</dd><dt>Weather year</dt><dd>TMYx ${esc(st.period)}</dd><dt>ASHRAE climate zone</dt><dd>${esc((typeof cityId==='function'&&cityId()&&countyZone(cityId()))?`${countyZone(cityId())[0]} county (90.4 check), ${st.zone} station`:st.zone)}</dd>`:`<dt>Weather</dt><dd>${WX.synthetic?'Generated from monthly normals':'Uploaded weather file'}</dd>`}
      <dt>Case A</dt><dd>db ${fmt(P.cases.A.db,1)} °C / wb ${fmt(P.cases.A.wb,1)} °C</dd><dt>Case B</dt><dd>wb ${fmt(P.cases.B.wb,1)} °C / db ${fmt(P.cases.B.db,1)} °C</dd><dt>Design basis</dt><dd>${desSrc}</dd></dl></div>
    <div class="box"><h3>Load and site conditions</h3><dl class="kv">
      <dt>Cooling load</dt><dd>${fmt(P.Qd/1000,1)} MW at full IT load</dd><dt>Frequent load</dt><dd>${fmt(P.lf*100)}%</dd>
      <dt>Liquid loop</dt><dd>${fmt(P.loops[0].Qs/1000,1)} MW sized (${fmt(P.lcp*100)}% of IT) · ${P.loops[0].Ts}/${P.loops[0].Tr} °C</dd>
      <dt>Air loop</dt><dd>${fmt(P.loops[1].Qs/1000,1)} MW sized (${fmt(P.acp*100)}% of IT) · ${P.loops[1].Ts}/${P.loops[1].Tr} °C</dd>
      <dt>Water</dt><dd>Compared for three cases: TSE available, TSE limited, no water</dd><dt>Tariffs</dt><dd>${P.tE} $/kWh · ${P.tW} $/m³ · ${P.tD} $/kW-month</dd><dt>ASHRAE 90.4 max MLC</dt><dd>${esc(mlcLimTxt())}</dd></dl></div>
  </div>`;
}
function rptRecBox(M){
  if(!M.rec) return `<div class="rec bad"><div class="tl">No recommendation</div><div class="nm">No plant meets every constraint</div><p class="why">Allow water, raise the loop supply temperatures, or check the design conditions and chiller limits.</p></div>`;
  const r=RES[M.rec], v=M.v;
  return `<div class="rec"><div class="tl">Recommended system</div><div class="nm">${rptPid(M,M.rec)}${esc(r.o.name)}</div>
    <p class="sub">Rank #1 of ${M.nR} on the weighted score · score ${fmt(r.score,1)} / 100${v?` · ${fmt(v.gap,1)} points ahead of ${M.pid[v.b]} ${RPT_SH[v.b]} · ${M.lvlTxt[v.lvl]}`:''}${M.low===M.rec?' · also the lowest annual electricity':''}</p>${rptKpis(r)}</div>`;
}
function rptSelBox(M){
  const rec=M.rec?RES[M.rec]:null; if(!M.sel||!rec||M.sel===M.rec) return '';
  const r=RES[M.sel];
  return `<div class="selb"><div class="tl">Selected system</div><div class="nm2">${rptPid(M,M.sel)}${esc(r.o.name)} <span>${r.excluded?'not applicable: '+esc(r.excluded):`rank #${M.rank[M.sel]} of ${M.nR}`}</span></div>${rptKpis(r,rec)}<p class="note">▼ lower / ▲ higher than the recommended system ${M.pid[M.rec]}.</p></div>`;
}
function rptCmpTable(M,full){
  return `<table class="cmp"><thead><tr><th class="l">ID</th><th class="l">System</th><th>Rank</th><th>Score</th><th>Electricity<small>GWh/yr</small></th><th>pPUE<small>cooling</small></th><th>Water<small>k m³/yr</small></th><th>Operating cost<small>M$/yr</small></th><th>CAPEX<small>M$</small></th><th>CO₂<small>kt/yr</small></th>${full?'<th>Peak<small>MW</small></th>':''}<th class="l">Status</th></tr></thead><tbody>${M.ids.map(id=>{ const r=RES[id], n=M.notes(id).length;
    const tags=`${id===M.rec?'<span class="tag">Rec</span>':''}${id===M.low?'<span class="tag">Min E</span>':''}`;
    return `<tr class="${id===M.rec?'best':''}"><td class="l">${M.pid[id]}</td><td class="l">${esc(RPT_SH[id])}${tags}</td><td>${M.rank[id]?'#'+M.rank[id]:'–'}</td><td>${r.excluded?'–':fmt(r.score,1)}</td><td>${fmt(r.E/1000,1)}</td><td>${r.ppue.toFixed(3)}</td><td>${r.W<1?'0':fmt(r.W/1000,r.W<10000?1:0)}</td><td>${fmt(r.run/1e6,2)}</td><td>${fmt(r.capLo/1e6,1)}–${fmt(r.capHi/1e6,1)}</td><td>${fmt(r.co2/1000,1)}</td>${full?`<td>${fmt(r.peak/1000,2)}</td>`:''}<td class="l st">${r.excluded?`<span class="tag x">${esc(r.excluded)}</span>`:n?`${n} note${n>1?'s':''}`:'applicable'}</td></tr>`; }).join('')}</tbody></table>`;
}
const rptList=(a,none)=>a.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:`<p class="note">${none}</p>`;
const rptWeights=()=>WEIGHTS.map(w=>`${w.l.replace(/ \(.*\)/,'')} ${P[w.id]!=null?P[w.id]:w.v}`).join(' · ');
const rptAlt=M=>`<table class="tr"><tbody><tr><td class="l">If TSE is available</td><td class="l">${rptCase(M,SCEN.plenty)}</td></tr><tr><td class="l">If TSE is limited</td><td class="l">${rptCase(M,SCEN.limited)}</td></tr><tr><td class="l">If there is no water</td><td class="l">${rptCase(M,SCEN.none)}</td></tr><tr><td class="l">Lowest annual electricity</td><td class="l">${M.low?`${rptCase(M,M.low)} · ${fmt(RES[M.low].E/1000,1)} GWh/yr`:'–'}</td></tr></tbody></table>`;
const rptDate=()=>{ const now=new Date(); return [now,now.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})]; };

// ---------- A · executive summary (two pages) ----------
function buildExec(){
  const M=rptModel(), [now,date]=rptDate(), st=WX.station, rec=M.rec?RES[M.rec]:null, pc=M.rec?rptProsCons(M,M.rec,M.v?M.v.b:null):{pros:[],cons:[]};
  let h=rptHead('Executive summary · cooling plant selection',date)+`<h1>Cooling plant for ${esc(WX.name)}</h1>
  <p class="lead">${fmt(P.Qd/1000,1)} MW data hall, liquid loop ${fmt(P.lcp*100)} % and air loop ${fmt(P.acp*100)} % of IT load; ${OPTIONS.length} cooling plants simulated hour by hour over a full weather year (${fmt(WX.T.length)} h${st?`, ${esc(st.station)}, TMYx ${esc(st.period)}`:''}).</p>
  <div class="grid2 sm"><div class="box"><h3>Project and location</h3><dl class="kv"><dt>Location</dt><dd>${esc(WX.name)}</dd>${st?`<dt>Weather</dt><dd>${esc(st.station)} (WMO ${esc(st.wmo)})</dd><dt>Climate zone</dt><dd>${esc(st.zone)}</dd>`:`<dt>Weather</dt><dd>${WX.synthetic?'Generated from monthly normals':'Uploaded weather file'}</dd>`}<dt>Cooling load</dt><dd>${fmt(P.Qd/1000,1)} MW · usual load ${fmt(P.lf*100)} %</dd></dl></div>
   <div class="box"><h3>Design conditions</h3><dl class="kv"><dt>Case A</dt><dd>db ${fmt(P.cases.A.db,1)} °C / wb ${fmt(P.cases.A.wb,1)} °C</dd><dt>Case B</dt><dd>wb ${fmt(P.cases.B.wb,1)} °C / db ${fmt(P.cases.B.db,1)} °C</dd><dt>Liquid loop</dt><dd>${P.loops[0].Ts} / ${P.loops[0].Tr} °C</dd><dt>Air loop</dt><dd>${P.loops[1].Ts} / ${P.loops[1].Tr} °C</dd></dl></div></div>
  ${rptRecBox(M)}${rptSelBox(M)}`;
  if(rec) h+=`<div class="cols2"><div><h3>Advantages${M.v?` against #2 ${M.pid[M.v.b]}`:''}</h3>${rptList(pc.pros,'No scored criterion is lower than the second-ranked system.')}</div><div><h3>Limitations</h3>${rptList(pc.cons,'No limitation or engineering note for this system.')}</div></div>`;
  h+=`<section class="sec"><h2>Comparison of all systems</h2>${rptCmpTable(M,false)}
   <p class="note">Rec: recommended system; Min E: lowest annual electricity. Lower is better in every column. CAPEX: indicative equipment range; the score uses the middle of the range.</p>`;
  if(M.v){ const v=M.v, lo=M.low&&M.low!==v.a?M.low:null;
    h+=`<h2>Trade-offs</h2><table class="tr"><thead><tr><th class="l">Criterion</th><th>#1 ${M.pid[v.a]} against #2 ${M.pid[v.b]}</th>${lo?`<th>#1 ${M.pid[v.a]} against lowest energy ${M.pid[lo]}</th>`:''}</tr></thead><tbody>${v.diff.map(([l,d],i)=>{ const k=RPT_CRIT[i][1], x=RES[v.a][k], y=lo?RES[lo][k]:null;
      return `<tr><td class="l">${l}</td><td>${rptPct(d)}</td>${lo?`<td>${rptPct(Math.abs(y)<1e-9?(Math.abs(x)<1e-9?0:null):(x-y)/y*100)}</td>`:''}</tr>`; }).join('')}</tbody></table>`; }
  h+=`<h2>Justification</h2><p>The recommendation is the highest weighted score over the applicable systems (score out of 100; weights ${esc(rptWeights())}; water counts double when TSE is limited).${rec?` ${M.pid[M.rec]} ${esc(rec.o.name)} scores ${fmt(rec.score,1)}.`:''} ${esc(M.sens)}</p>${rptAlt(M)}
   <h2>Constraints</h2>${rptList([...M.ids.filter(id=>RES[id].excluded).map(id=>`${M.pid[id]} ${RPT_SH[id]}: not applicable (${RES[id].excluded}).`),`ASHRAE 90.4 maximum MLC: ${mlcLimTxt()}.`,...(WX.synthetic?['Approximate weather generated from monthly normals: upload an EPW file for design-grade results.']:[]),...(P.warnIn||[])],'No constraint excludes a system.')}
   ${rptDisc}</section>`;
  return rptDoc(`Cooling plant executive summary – ${WX.name} – ${now.toISOString().slice(0,10)}`,h,'exec');
}

// ---------- B · detailed engineering report (ten sections) ----------
function buildReport(){
  const M=rptModel(), ids=M.ids, [now,date]=rptDate(), st=WX.station, lab=id=>({label:`${M.pid[id]} ${RES[id].o.short}`,bold:id===M.sel});
  const S=['Executive summary','Design basis and inputs','Comparison and ranking','Selected system schematic','Energy','Water','Costs','Carbon','Checks and limitations','Appendices and assumptions'];
  const H=n=>`<h2><span class="sn">${n}</span>${S[n-1]}</h2>`, nm=i=>`${M.pid[i]} ${RPT_SH[i]}`;
  // 1 · executive summary
  let h=rptHead('Detailed engineering report · cooling plant selection',date)+`<h1>Cooling plant selection: ${esc(WX.name)}</h1>
  <p class="lead">Hour-by-hour comparison of ${OPTIONS.length} cooling plants for a ${fmt(P.Qd/1000,1)} MW data hall with liquid and air cooling loops, over a full weather year (8,760 h).</p>
  <ol class="toc">${S.map((t,i)=>`<li><span>${i+1}</span>${t}</li>`).join('')}</ol>
  ${H(1)}${rptRecBox(M)}${rptSelBox(M)}<p><b>Recommendation sensitivity.</b> ${esc(M.sens)}</p>`;
  // 2 · design basis and inputs
  const inp=inputRows(document.querySelector('aside.inputs')||document,INPUT_NAMES,typeof AUTO_IN!=="undefined"?AUTO_IN:{}), half=Math.ceil(inp.length/2);
  const it=a=>`<table class="inp"><thead><tr><th class="l">Input</th><th>Value</th></tr></thead><tbody>${a.map(([l,v])=>`<tr><td class="l">${esc(l)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;
  h+=`<section class="sec">${H(2)}${rptBasis()}<h3 class="inph">Inputs</h3><div class="cols2"><div>${it(inp.slice(0,half))}</div><div>${it(inp.slice(half))}</div></div></section>`;
  // 3 · comparison and ranking: the results table of every system, the weighted ranking, alternatives, trade-offs
  h+=`<section class="sec">${H(3)}<h3>Results</h3><table class="res"><thead><tr><th class="l">System</th><th>Electricity GWh/yr</th><th>Peak MW</th><th>pPUE</th><th>WUE L/kWh</th><th>Water m³/yr</th><th>CO₂ t/yr</th><th>Running k$/yr</th><th>Initial M$</th></tr></thead><tbody>${ids.map(id=>{ const r=RES[id]; return `<tr><td class="l">${r.o.name}${r.excluded?`<span class="tag x">${r.excluded}</span>`:''}</td><td>${fmt(r.E/1000,1)}</td><td>${fmt(r.peak/1000,2)}</td><td>${r.ppue.toFixed(3)}</td><td>${r.W<1?'0':r.wue.toFixed(2)}</td><td>${fmt(r.W)}</td><td>${fmt(r.co2)}</td><td>${fmt(r.run/1e3)}</td><td>${fmt(r.capLo/1e6,1)}–${fmt(r.capHi/1e6,1)}</td></tr>`; }).join('')}</tbody></table>
   <h3>Weighted ranking</h3>${rptCmpTable(M,true)}
   <p class="note">Rec: recommended system; Min E: lowest annual electricity. Score out of 100 over the applicable systems; weights ${esc(rptWeights())}; water counts double when TSE is limited. Lower is better for every quantity scored.</p>
   <div class="cols2"><div><h3>Alternative recommendations</h3>${rptAlt(M)}</div><div>${M.v?`<h3>Trade-offs: #1 ${M.pid[M.v.a]} against #2 ${M.pid[M.v.b]}</h3><table class="tr"><tbody>${M.v.diff.map(([l,d])=>`<tr><td class="l">${l}</td><td>${rptPct(d)}</td></tr>`).join('')}</tbody></table>`:''}</div></div>
   <div class="chart"><div class="ct">Annual electricity against annual water</div>${rptScatter(M)}</div></section>`;
  // 4 · selected system: conceptual schematic and operation by month
  const sid=M.sel;
  if(sid){ const r=RES[sid];
    h+=`<section class="sec">${H(4)}<h3>${M.pid[sid]} ${r.o.name}${sid===M.rec?' · recommended':''}</h3>${r.warns.map(w=>`<p><b>${w}</b></p>`).join('')}<div class="sch">${schematic(sid)}</div>
     <p class="note">Conceptual arrangement of the plant; operating values come from the hourly simulation (sections 5 to 8).</p>
     <h3>Operation by month</h3>${rptLegend([['Free cooling',RPT_C.s3],['Partial',RPT_C.s1],['Chiller only',RPT_C.s2]])}
     ${P.loops.map((L,i)=>L.Q>0?`<div class="chart"><div class="ct">${i?'Air':'Liquid'} loop, hours per month</div>${rptMonthly(r,i)}</div>`:'').join('')}</section>`; }
  // 5 · energy
  h+=`<section class="sec">${H(5)}
   <div class="chart"><div class="ct">Annual cooling electricity, MWh/yr</div>${rptLegend([['Chiller compressors',RPT_C.s1],['Heat-rejection fans',RPT_C.s4],['Pumps',RPT_C.grey2],['CRAH / FWU fans + CDU pumps',RPT_C.s2]])}
    ${rptBars(ids.map(i=>({...lab(i),segs:[[RES[i].Ec,RPT_C.s1],[RES[i].Ef,RPT_C.s4],[RES[i].Ep,RPT_C.grey2],[RES[i].Et,RPT_C.s2]]})),'MWh',0)}</div>
   <table><thead><tr><th class="l">System</th><th>Chillers MWh/yr</th><th>Heat-rejection fans MWh/yr</th><th>Pumps MWh/yr</th><th>CDU pumps + fan walls MWh/yr</th><th>Total MWh/yr</th><th>Peak MW</th><th>pPUE</th><th>MLC</th></tr></thead><tbody>${ids.map(i=>{ const r=RES[i]; return `<tr><td class="l">${nm(i)}</td><td>${fmt(r.Ec)}</td><td>${fmt(r.Ef)}</td><td>${fmt(r.Ep)}</td><td>${fmt(r.Et)}</td><td>${fmt(r.E)}</td><td>${fmt(r.peak/1000,2)}</td><td>${r.ppue.toFixed(3)}</td><td>${r.mlc.toFixed(3)}${M.mlc!=null?(r.mlc<=M.mlc?' ✓':' ✕'):''}</td></tr>`; }).join('')}</tbody></table>
   <p class="note">Annual values at the usual operating load (${fmt(P.lf*100)} %); peak power at 100 % IT load on the design conditions. ASHRAE 90.4 maximum MLC: ${esc(mlcLimTxt())}${M.mlc!=null?'; ✓ meets, ✕ exceeds':''}.</p></section>`;
  // 6 · water
  const wet=ids.some(i=>RES[i].W>=1);
  h+=`<section class="sec">${H(6)}
   ${wet?`<div class="chart"><div class="ct">Annual water, m³/yr</div>${rptBars(ids.map(i=>({...lab(i),segs:[[RES[i].W,RPT_C.s1]]})),'m³',0)}</div>`:'<p>No system uses water in this case.</p>'}
   <table><thead><tr><th class="l">System</th><th>Water m³/yr</th><th>Evaporation band m³/yr</th><th>Peak-day water m³/day</th><th>WUE L/kWh</th></tr></thead><tbody>${ids.map(i=>{ const r=RES[i]; return `<tr><td class="l">${nm(i)}</td><td>${r.W<1?'0':fmt(r.W)}</td><td>${r.W<1||Math.abs(r.Whi-r.Wlo)<1?'–':`${fmt(r.Wlo)}–${fmt(r.Whi)}`}</td><td>${r.Wday<1?'0':fmt(r.Wday)}</td><td>${r.W<1?'0':r.wue.toFixed(2)}</td></tr>`; }).join('')}</tbody></table>
   <p class="note">Make-up water of the cooling towers (evaporation and blowdown) or the adiabatic pads; the band on tower plants is the evaporation factor range. Peak-day water at 100 % IT load.${P.tseDay>0||P.tseYr>0?` TSE allocation: ${[P.tseDay>0?fmt(P.tseDay)+' m³/day':'',P.tseYr>0?fmt(P.tseYr)+' m³/yr':''].filter(Boolean).join(', ')}.`:''}</p></section>`;
  // 7 · costs
  h+=`<section class="sec">${H(7)}
   <div class="chart"><div class="ct">Annual running cost of cooling, k$/yr</div>${rptLegend([['Electricity',RPT_C.s1],['Water',RPT_C.s3],['Demand charge',RPT_C.s4]])}
    ${rptBars(ids.map(i=>({...lab(i),segs:[[RES[i].costE/1e3,RPT_C.s1],[RES[i].costW/1e3,RPT_C.s3],[RES[i].costD/1e3,RPT_C.s4]]})),'k$',0)}</div>
   <div class="chart"><div class="ct">Initial cost, indicative equipment range, M$</div>${rptBars(ids.map(i=>({...lab(i),lo:RES[i].capLo/1e6,hi:RES[i].capHi/1e6})),'M$',1,true)}</div>
   <table><thead><tr><th class="l">System</th><th>Electricity k$/yr</th><th>Water k$/yr</th><th>Demand k$/yr</th><th>Running k$/yr</th><th>Initial M$</th><th>Payback vs air-cooled</th></tr></thead><tbody>${ids.map(i=>{ const r=RES[i]; return `<tr><td class="l">${nm(i)}</td><td>${fmt(r.costE/1e3)}</td><td>${fmt(r.costW/1e3)}</td><td>${fmt(r.costD/1e3)}</td><td>${fmt(r.run/1e3)}</td><td>${fmt(r.capLo/1e6,1)}–${fmt(r.capHi/1e6,1)}</td><td>${esc(payback(r).txt)}</td></tr>`; }).join('')}</tbody></table>
   <p class="note">Tariffs: ${P.tE} $/kWh · ${P.tW} $/m³ · ${P.tD} $/kW-month. Initial cost from the rates per kW (inputs), redundancy ${fmt(P.red*100)} %; excludes building works, electrical and controls.</p></section>`;
  // 8 · carbon
  const ref=(typeof REFRIGERANTS!=='undefined'?REFRIGERANTS:{})[P.refr];
  h+=`<section class="sec">${H(8)}
   <div class="chart"><div class="ct">Annual CO₂ emissions, t CO₂e/yr</div>${rptLegend([['Electricity',RPT_C.s1],['Water supply',RPT_C.s3],['Refrigerant',RPT_C.s2]])}
    ${rptBars(ids.map(i=>({...lab(i),segs:[[RES[i].co2E,RPT_C.s1],[RES[i].co2W,RPT_C.s3],[RES[i].co2R,RPT_C.s2]]})),'t',0)}</div>
   <table><thead><tr><th class="l">System</th><th>Electricity t/yr</th><th>Water supply t/yr</th><th>Refrigerant t/yr</th><th>Total t/yr</th><th>Intensity kg/MWh IT</th></tr></thead><tbody>${ids.map(i=>{ const r=RES[i]; return `<tr><td class="l">${nm(i)}</td><td>${fmt(r.co2E)}</td><td>${fmt(r.co2W)}</td><td>${fmt(r.co2R)}</td><td>${fmt(r.co2)}</td><td>${fmt(r.co2IT,1)}</td></tr>`; }).join('')}</tbody></table>
   <p class="note">Electricity × grid emission factor (${(+P.ef).toFixed(3)} kg CO₂/kWh), plus water × the energy to supply it × the grid factor, plus refrigerant leakage × GWP${ref?` (${esc(ref.name)}, leak ${fmt(P.leak*100,1)} %/yr)`:''}.</p></section>`;
  // 9 · checks and limitations
  h+=`<section class="sec">${H(9)}<table class="chk"><thead><tr><th class="l">System</th><th class="l">Status</th><th class="l">Design day</th><th class="l">ASHRAE 90.4 MLC</th><th class="l">Engineering notes</th></tr></thead><tbody>${ids.map(i=>{ const r=RES[i], n=M.notes(i);
    return `<tr><td class="l">${nm(i)}</td><td class="l">${r.excluded?`<span class="tag x">${esc(r.excluded)}</span>`:`rank #${M.rank[i]}`}</td><td class="l">${DES[i]&&DES[i].ok?'meets':'fails'}</td><td class="l">${r.mlc.toFixed(3)}${M.mlc!=null?(r.mlc<=M.mlc?' meets':' exceeds'):' not checked'}</td><td class="l">${n.length?n.map(esc).join('<br>'):'none'}</td></tr>`; }).join('')}</tbody></table>
   ${WX.synthetic?'<p><b>Approximate weather.</b> Generated from monthly normals: station data could not load. Upload an EPW file for design-grade results.</p>':''}${P.warnIn&&P.warnIn.length?`<p><b>Input corrected.</b> ${esc(P.warnIn.join(' '))}</p>`:''}</section>`;
  // 10 · appendices and assumptions
  h+=`<section class="sec">${H(10)}<ul class="method">
    <li>Hourly simulation of each plant over the weather year (${fmt(WX.T.length)} h${st?`, ${esc(st.station)} (WMO ${esc(st.wmo)}), TMYx ${esc(st.period)}`:WX.synthetic?', approximate year from monthly normals':', uploaded weather file'}) at the usual operating load of ${fmt(P.lf*100)} %; peak power and peak-day water at 100 % IT load on the design conditions.</li>
    <li>Each hour, each loop runs on free cooling, partial free cooling or chillers, from the outdoor dry-bulb or wet-bulb temperature and the loop temperatures.</li>
    <li>Recommendation: weighted score out of 100 over the applicable systems (${esc(rptWeights())}); a system is not applicable when it needs water that is not available, fails the design day or exceeds the TSE allocation.</li>
    <li>Water: make-up of cooling towers (evaporation and blowdown) or adiabatic pads. Carbon: electricity, water supply and refrigerant leakage.</li>
    <li>Initial cost: indicative equipment rates per kW from the inputs; excludes building works, electrical and controls.</li>
    <li>Plant identifiers P1–P7 are fixed for each plant; ranks follow the weighted score. Model version v2026.12.</li></ul>${rptDisc}</section>`;
  return rptDoc(`Cooling plant report – ${WX.name} – ${now.toISOString().slice(0,10)}`,h,'det');
}
// electricity against water, one point per plant labelled with its plant ID; not applicable: hollow
function rptScatter(M){
  const W=680, H=220, L=56, R=20, T=14, B=34, pts=M.ids.map(id=>({id,x:RES[id].E/1000,y:RES[id].W/1000}));
  const x0=Math.min(...pts.map(p=>p.x)), x1=Math.max(...pts.map(p=>p.x)), y1=Math.max(1e-9,...pts.map(p=>p.y));
  const sx0=rptStep((x1-x0)/4||1), xa=Math.floor(x0/sx0)*sx0, xb=Math.ceil(x1/sx0)*sx0+(x1===x0?sx0:0), sy=rptStep(y1/3), yb=Math.ceil(y1/sy)*sy;
  const X=v=>L+(v-xa)/(xb-xa||1)*(W-L-R), Y=v=>T+(1-v/yb)*(H-T-B); let g='';
  for(let t=xa;t<=xb+1e-9;t+=sx0) g+=`<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H-B}" stroke="${RPT_C.border}"/><text x="${X(t)}" y="${H-B+13}" font-size="9" fill="${RPT_C.text2}" text-anchor="middle">${fmt(t,sx0<1?1:0)}</text>`;
  for(let t=0;t<=yb+1e-9;t+=sy) g+=`<line x1="${L}" x2="${W-R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${RPT_C.border}"/><text x="${L-5}" y="${Y(t)+3}" font-size="9" fill="${RPT_C.text2}" text-anchor="end">${fmt(t,sy<1?1:0)}</text>`;
  g+=`<text x="${(L+W-R)/2}" y="${H-4}" font-size="9" fill="${RPT_C.text2}" text-anchor="middle">Electricity, GWh/yr</text><text x="4" y="9" font-size="9" fill="${RPT_C.text2}">Water, k m³/yr</text>`;
  pts.forEach(p=>{ const x=RES[p.id].excluded; g+=`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.id===M.rec?6:4.5}" fill="${x?'none':p.id===M.rec?RPT_C.s3:RPT_C.s1}" stroke="${x?RPT_C.grey2:'#fff'}" stroke-width="1.2"/><text x="${X(p.x)+8}" y="${Y(p.y)-6}" font-size="9.5" font-weight="700" fill="${RPT_C.text}">${M.pid[p.id]}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}
function openDoc(build,win){
  if(!RES) return;
  const w=win||window.open('','_blank');
  if(!w){ alert('Allow pop-ups for this site to open the PDF report.'); return; }
  w.document.open(); w.document.write(build()); w.document.close();
}
function openReport(){ openDoc(buildReport); }
// loaded on demand (index.astro): from now on the export buttons open the reports directly
$('xpdf').onclick=openReport;
if($('xexec')) $('xexec').onclick=()=>openDoc(buildExec);
