// Benchmarks page: writes data-centers/benchmarks/index.html from shared/data/home-cities.json
// (33 cities x 7 plants, Cooling Plant Selector default inputs; the JSON is produced by running the selector for every city).
// Usage: node tools/benchmarks.js   (then node tools/build.js to refresh the sitemap)
// The full table is written into the page (readable without JavaScript); the inline script switches metric, region and sort, and exports CSV.
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..','public'), B='https://www.oenergylab.com/';
const D=JSON.parse(fs.readFileSync(path.join(ROOT,'shared','data','home-cities.json'),'utf8'));
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const nf=(v,d=0)=>(+v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});

// columns from dry to wet; short labels with the full name in the header title
const COLS=[['acc','Air-cooled','Air-cooled chillers'],['accfc','AC + dry coolers','Air-cooled chillers + free-cooling dry coolers'],['acad','AC + adiabatic pre-cooling','Air-cooled chillers + adiabatic pre-cooling'],
  ['wcdc','WC + dry coolers','Water-cooled chillers + dry coolers'],['adia','WC + adiabatic','Water-cooled chillers + adiabatic coolers + free cooling'],['wcc','WC + towers','Water-cooled chillers + cooling towers + free cooling'],['hyb','WC + hybrid','Water-cooled chillers + hybrid dry coolers and towers + free cooling']];
const FULL=Object.fromEntries(COLS.map(c=>[c[0],c[2]])), SHORT=Object.fromEntries(COLS.map(c=>[c[0],c[1]]));
const MET={E:['Electricity','GWh/yr',v=>v/1000,1],ppue:['pPUE','cooling',v=>v,3],W:['Water','k m³/yr',v=>v/1000,0],co2:['CO₂','kt/yr',v=>v/1000,1]};
const cell=(r,m)=>r.x?'–':nf(MET[m][2](r[m]),MET[m][3]);
const best=(c,m)=>Math.min(...COLS.filter(k=>!c.r[k[0]].x).map(k=>c.r[k[0]][m]));

// summary: how often each plant ranks first; lowest and highest pPUE of the top-ranked plant
const wins={}; D.cities.forEach(c=>wins[c.best]=(wins[c.best]||0)+1);
const winTxt=Object.entries(wins).sort((a,b)=>b[1]-a[1]).map(([id,n])=>`<div><b>${n}</b><span>${esc(FULL[id])}</span></div>`).join('');
const byP=[...D.cities].sort((a,b)=>a.r[a.best].ppue-b.r[b.best].ppue), lo=byP[0], hi=byP[byP.length-1];
const savings=D.cities.map(c=>c.r[c.best].save), sMin=Math.min(...savings), sMax=Math.max(...savings);

const rowsHTML=m=>D.cities.map(c=>{ const b=best(c,m);
  return `<tr data-g="${esc(c.g)}"><th scope="row"><a href="../cooling-plant/index.html?city=${c.id}">${esc(c.name)}</a></th><td class="g">${esc(c.g)}</td><td class="n">${nf(c.max,1)}</td><td class="tp">${esc(SHORT[c.best])}</td>${COLS.map(([id])=>{ const r=c.r[id], on=!r.x&&r[m]<=b*(1+1e-9);
    return `<td class="n${on?' lo':''}${id===c.best?' top':''}">${cell(r,m)}</td>`; }).join('')}</tr>`; }).join('\n');

const title='Data center cooling plant benchmarks: 33 cities, 7 plants';
const desc='Cooling electricity, pPUE, water and CO₂ of seven data center cooling plants in 33 cities, from an hourly simulation of a 20 MW data hall over each city’s measured weather year.';
const url=B+'data-centers/benchmarks/';
const ld={"@context":"https://schema.org","@graph":[{"@type":"Dataset","name":title,"description":desc,"url":url,"creator":{"@id":B+"#org"},"publisher":{"@id":B+"#org"},"isAccessibleForFree":true,
  "variableMeasured":["Cooling plant electricity (GWh/yr)","pPUE (cooling)","Water use (m³/yr)","CO₂ emissions (t/yr)"],"measurementTechnique":"Hourly simulation over a TMYx typical weather year (8,760 h), Cooling Plant Selector model v2026.12",
  "spatialCoverage":D.cities.map(c=>c.name).join('; '),"isBasedOn":B+"data-centers/cooling-plant/"},
  {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":B},{"@type":"ListItem","position":2,"name":"Data Centers","item":B+"data-centers/"},{"@type":"ListItem","position":3,"name":"Benchmarks","item":url}]}]};
const groups=[...new Set(D.cities.map(c=>c.g))];

const html=`<!DOCTYPE html>
<html lang="en" class="eng">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=GTM-WMV8R23W"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-FSNWF5QMP9');
</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cooling Plant Benchmarks: 33 Cities · Othman Energy Lab</title>
<meta name="description" content="${esc(desc)}">
<link rel="icon" href="../../shared/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="../../shared/img/apple-touch-icon.png">
<meta name="theme-color" content="#0f1b2d">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Othman Energy Lab">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${B}shared/img/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<link rel="canonical" href="${url}">
<meta name="twitter:card" content="summary_large_image">
<meta name="author" content="Mutaz Othman">
<link rel="stylesheet" href="../../shared/css/base.css">
<link rel="stylesheet" href="../../shared/css/theme-eng.css?v=9">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>
.bh{padding:36px 0 8px}.bh h1{font-size:clamp(28px,3.6vw,40px);line-height:1.1;margin:6px 0 10px}.bh .lead{margin:0;color:var(--text2);font-size:16px;max-width:70ch}
.kick{margin:0 0 6px;font-family:var(--cond);font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--brand-ink)}
.bsum{display:grid;grid-template-columns:1.2fr 1fr 1fr;border:1px solid var(--border);background:var(--surface);margin:22px 0}
.bsum>div{padding:16px 20px;border-left:1px solid var(--border)}.bsum>div:first-child{border-left:0}
.bsum h2{margin:0 0 8px;font-family:var(--cond);font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.wins{display:flex;flex-direction:column;gap:6px}.wins div{display:flex;align-items:baseline;gap:10px;font-size:14px;color:var(--text2)}
.wins b,.bsum .big{font-family:var(--cond);font-size:26px;font-weight:600;color:var(--text);min-width:30px;line-height:1}
.bsum p{margin:4px 0 0;font-size:14px;color:var(--text2)}
.bctl{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:0 0 10px}
.seg{display:inline-flex;border:1px solid var(--border);background:var(--surface)}
.seg button{font:600 14px var(--font);padding:8px 14px;border:0;background:none;color:var(--text2);cursor:pointer}
.seg button+button{border-left:1px solid var(--border)}
.seg button[aria-pressed=true]{background:var(--navy);color:#fff}
.bctl select{font:600 14px var(--font);padding:7px 10px;color:var(--text)}
.bctl .unitsw{position:static;margin-left:auto}.bctl .csv{font:600 14px var(--font);padding:8px 14px;border:1px solid var(--brand);background:var(--surface);color:var(--brand-ink);cursor:pointer}
.bwrap{overflow-x:auto;border:1px solid var(--border);background:var(--surface)}
table.bt{border-collapse:collapse;width:100%;min-width:1080px;font-size:14px}
.bt th,.bt td{padding:8px 10px;border-bottom:1px solid var(--border);text-align:left;white-space:nowrap}
.bt thead th{position:sticky;top:0;background:var(--surface);font-family:var(--cond);font-size:13px;font-weight:700;color:var(--text);border-bottom:2px solid var(--text);vertical-align:bottom;white-space:normal;cursor:pointer;user-select:none}
.bt thead th small{display:block;font-weight:500;color:var(--muted)}
.bt thead th[aria-sort=ascending]::after{content:" ▲";font-size:10px}.bt thead th[aria-sort=descending]::after{content:" ▼";font-size:10px}
.bt tbody th{font-weight:600}.bt tbody th a{color:var(--text);text-decoration:none}.bt tbody th a:hover{color:var(--brand-ink);text-decoration:underline}
.bt td.n{text-align:right;font-variant-numeric:tabular-nums}
.bt thead th.n{text-align:right}
.bt td.g{color:var(--muted);font-size:13px}
.bt td.tp{color:var(--brand-ink);font-weight:600;font-size:13px}
.bt td.lo{font-weight:700;color:var(--brand-ink)}
html.eng .bt td.top{box-shadow:inset 0 0 0 2px var(--brand)!important}
.bt tbody tr:hover td,.bt tbody tr:hover th{background:color-mix(in srgb,var(--brand) 5%,var(--surface))}
.bt tr[hidden]{display:none}
.bkey{display:flex;flex-wrap:wrap;gap:6px 20px;margin:10px 0 0;font-size:13px;color:var(--text2)}
.bkey i{display:inline-block;width:14px;height:12px;margin-right:6px;vertical-align:-1px}
.bkey .k1{background:none;border-bottom:2px solid var(--brand-ink)}.bkey .k2{box-shadow:inset 0 0 0 2px var(--brand)!important}
.bnotes{margin:28px 0 0;padding-top:14px;border-top:2px solid var(--text);font-size:14px;color:var(--text2);max-width:110ch}
.bnotes h2{font-size:18px;margin:0 0 8px;color:var(--text)}.bnotes ol{margin:0;padding-left:20px;display:grid;gap:4px}
.bcta{display:flex;flex-wrap:wrap;gap:10px;margin:22px 0 8px}
@media (max-width:820px){.bsum{grid-template-columns:1fr}.bsum>div{border-left:0;border-top:1px solid var(--border)}.bsum>div:first-child{border-top:0}.bctl .csv{margin-left:0}}
</style>
</head>
<body>
<header class="sitebar" data-root="../../" data-page="data-centers"></header>
<main class="wrap">
  <div class="bh">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../../index.html">Home</a> / <a href="../index.html">Data Centers</a> / Benchmarks</nav>
    <h1>Cooling plant benchmarks: 33 cities</h1>
    <p class="lead">The same 20 MW data hall, simulated hour by hour over each city’s measured weather year with seven cooling plants.</p>
  </div>

  <section class="bsum" aria-label="Summary">
    <div><h2>Top-ranked plant</h2><div class="wins">${winTxt}</div></div>
    <div><h2>pPUE of the top plant</h2><span class="big">${lo.r[lo.best].ppue.toFixed(3)}</span> <span class="big">–</span> <span class="big">${hi.r[hi.best].ppue.toFixed(3)}</span><p>${esc(lo.name.split(',')[0])} to ${esc(hi.name.split(',')[0])}</p></div>
    <div><h2>Saving against air-cooled</h2><span class="big">${nf(sMin)}–${nf(sMax)} %</span><p>cooling electricity of the top plant</p></div>
  </section>

  <div class="bctl">
    <span class="seg" role="group" aria-label="Metric">${Object.entries(MET).map(([k,v],i)=>`<button type="button" data-m="${k}" aria-pressed="${i?'false':'true'}">${v[0]}</button>`).join('')}</span>
    <label><select id="bReg" aria-label="Region"><option value="">All regions</option>${groups.map(g=>`<option>${esc(g)}</option>`).join('')}</select></label>
    <span data-units-here></span><button type="button" class="csv" id="bCsv">Download CSV</button>
  </div>
  <div class="bwrap">
    <table class="bt" id="bt">
      <thead><tr><th scope="col" data-k="name">City</th><th scope="col" data-k="g">Region</th><th scope="col" class="n" data-k="max">Hottest hour<small>°C</small></th><th scope="col" data-k="best">Top ranked</th>${COLS.map(([id,s,f])=>`<th scope="col" class="n" data-k="${id}" title="${esc(f)}">${esc(s)}<small class="mu">${MET.E[1]}</small></th>`).join('')}</tr></thead>
      <tbody>
${rowsHTML('E')}
      </tbody>
    </table>
  </div>
  <p class="bkey"><span><i class="k1"></i>Lowest in the row</span><span><i class="k2"></i>Top-ranked plant</span><span>AC = air-cooled chillers · WC = water-cooled chillers · click a city to run it in the Cooling Plant Selector</span></p>

  <section class="bnotes">
    <h2>Basis</h2>
    <ol>
      <li>Data hall: 20 MW IT at 80 % operating load; 80 % liquid cooling at 30/40 °C, 20 % air cooling at 20/30 °C; water available as needed.</li>
      <li>Weather: TMYx typical year (8,760 h) of each city’s station, climate.onebuilding.org; design peaks from ASHRAE 2025 Fundamentals.</li>
      <li>Plants and equipment: Cooling Plant Selector default inputs (chiller curves to ASHRAE 90.1-2025 and AHRI 551/591, heat-rejection approaches, pump heads and efficiencies).</li>
      <li>CO₂: electricity at each city’s grid emission factor, plus water supply energy and refrigerant leakage.</li>
      <li>Top ranked: weighted score on energy, water, peak power, initial cost and carbon, as in the Cooling Plant Selector. Where the top two are close, the selector says so for each city.</li>
      <li>Model v2026.12. Screening-level results; confirm with vendor selections and a detailed design. <a href="../../articles/how-to-use-cooling-plant-selector/index.html">Method notes</a>.</li>
    </ol>
  </section>
  <div class="bcta"><a class="btn primary" href="../cooling-plant/index.html">Run your own site</a><a class="btn" href="../../contact/index.html">Send your project data</a></div>
</main>
<footer class="sitefoot" data-root="../../"></footer>
<script src="../../shared/js/site.js"></script>
<script src="../../shared/js/units.js"></script>
<script>
(function(){
  var D=${JSON.stringify({cities:D.cities.map(c=>({id:c.id,n:c.name,g:c.g,max:c.max,b:c.best,r:c.r}))})};
  var COLS=${JSON.stringify(COLS.map(c=>c[0]))}, SHORT=${JSON.stringify(SHORT)}, FULL=${JSON.stringify(FULL)};
  var MET={E:['GWh/yr',1000,1],ppue:['cooling',1,3],W:['k m³/yr',1000,0],co2:['kt/yr',1000,1]};
  var m='E', sk=null, sd=1, reg='';
  var nf=function(v,d){return (+v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});};
  var tb=document.querySelector('#bt tbody'), th=[].slice.call(document.querySelectorAll('#bt thead th'));
  function val(c,k){ if(k==='name') return c.n; if(k==='g') return c.g; if(k==='max') return c.max; if(k==='best') return SHORT[c.b]; var r=c.r[k]; return r.x?Infinity:r[m]; }
  function draw(){
    var list=D.cities.slice(); if(sk) list.sort(function(a,b){ var x=val(a,sk), y=val(b,sk); return (typeof x==='string'?x.localeCompare(y):x-y)*sd; });
    tb.innerHTML=list.map(function(c){ var ok=COLS.filter(function(k){return !c.r[k].x;}), lo=Math.min.apply(null,ok.map(function(k){return c.r[k][m];}));
      return '<tr data-g="'+c.g+'"'+(reg&&c.g!==reg?' hidden':'')+'><th scope="row"><a href="../cooling-plant/index.html?city='+c.id+'">'+c.n+'</a></th><td class="g">'+c.g+'</td><td class="n">'+nf(c.max,1)+'</td><td class="tp">'+SHORT[c.b]+'</td>'+
        COLS.map(function(k){ var r=c.r[k], on=!r.x&&r[m]<=lo*(1+1e-9); return '<td class="n'+(on?' lo':'')+(k===c.b?' top':'')+'">'+(r.x?'–':nf(r[m]/MET[m][1],MET[m][2]))+'</td>'; }).join('')+'</tr>'; }).join('');
    document.querySelectorAll('#bt thead small.mu').forEach(function(s){ s.textContent=MET[m][0]; });
    th.forEach(function(h){ h.setAttribute('aria-sort',h.dataset.k===sk?(sd>0?'ascending':'descending'):'none'); });
  }
  document.querySelectorAll('.seg button').forEach(function(b){ b.onclick=function(){ m=b.dataset.m; document.querySelectorAll('.seg button').forEach(function(x){ x.setAttribute('aria-pressed',String(x===b)); }); draw(); }; });
  th.forEach(function(h){ h.tabIndex=0; var go=function(){ var k=h.dataset.k; if(sk===k) sd=-sd; else { sk=k; sd=1; } draw(); }; h.onclick=go; h.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } }; });
  document.getElementById('bReg').onchange=function(e){ reg=e.target.value; draw(); };
  document.getElementById('bCsv').onclick=function(){
    var head=['City','Region','Hottest hour, dry-bulb (°C)','Top-ranked plant'];
    COLS.forEach(function(k){ ['Electricity MWh/yr','pPUE','Water m³/yr','CO2 t/yr'].forEach(function(u){ head.push(FULL[k]+': '+u); }); });
    var rows=[head].concat(D.cities.map(function(c){ var o=[c.n,c.g,c.max,FULL[c.b]]; COLS.forEach(function(k){ var r=c.r[k]; o.push(r.E,r.ppue,r.W,r.co2); }); return o; }));
    if(window.UNITS) rows=UNITS.xl([{rows:rows,head:[0]}])[0].rows;
    var csv=rows.map(function(r){ return r.map(function(v){ v=String(v); return /[",\\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; }).join(','); }).join('\\r\\n');
    var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\\ufeff'+csv],{type:'text/csv'})); a.download='oenergylab-cooling-plant-benchmarks.csv'; document.body.appendChild(a); a.click(); a.remove();
  };
})();
</script>
</body>
</html>
`;
fs.mkdirSync(path.join(ROOT,'data-centers','benchmarks'),{recursive:true});
fs.writeFileSync(path.join(ROOT,'data-centers','benchmarks','index.html'),html);
console.log('benchmarks:',D.cities.length,'cities');
