// ---------- SI / US units for every tool (load after ui.js, before the tool scripts) ----------
// The models always work in SI. This layer only changes what the user sees and types:
// - number inputs: the unit sits inside the box; in US mode the box shows the US value, while input.value
//   (and .placeholder) still read and write SI, so the tool code is unchanged
// - results: "number unit" text is converted in place (originals kept, so switching back restores them);
//   table columns with a unit in the header, and Chart.js axes with a unit in the title, are converted too
// - the choice is remembered per browser (localStorage "oel-units")
(function(){
  const KEY='oel-units';
  let SYS='si'; try{ SYS=localStorage.getItem(KEY)==='us'?'us':'si'; }catch(e){}

  // SI unit -> [US unit, factor, offset, temperature?]
  const T={
    '°C':['°F',1.8,32,1], 'K':['°F',1.8,0,1], '%/K':['%/°F',1/1.8,0],
    'kPa':['ft H₂O',0.334553,0], 'Pa':['in. w.g.',0.00401463,0],
    'm':['ft',3.28084,0], 'm²':['ft²',10.7639,0], 'm/s':['ft/s',3.28084,0], 'mm':['in',0.0393701,0],
    'L':['gal',0.264172,0], 'L/s':['gpm',15.8503,0], 'L/min':['gpm',0.264172,0], 'm³/h':['gpm',4.40287,0],
    'm³':['gal',264.172,0], 'm³/day':['gal/day',264.172,0], 'm³/yr':['gal/yr',264.172,0], 'm³ per year':['Mgal per year',0.000264172,0],
    'k m³':['Mgal',0.264172,0], 'k m³/yr':['Mgal/yr',0.264172,0], 'L per rack':['gal per rack',0.264172,0], 'L/rack':['gal/rack',0.264172,0], 'L/kWh':['gal/kWh',0.264172,0],
    'kg':['lb',2.20462,0], 'kg/kW':['lb/ton',7.75341,0], 'kg CO₂/kWh':['lb CO₂/MWh',2204.62,0],
    'kWh/m³':['kWh/kgal',3.78541,0], '$/m³':['$/kgal',3.78541,0], 'kJ/kg':['Btu/lb',0.429923,0]
  };
  // per-input overrides (same SI unit, a different US habit)
  const BY_ID={ eCost:['$/gal',1/264.172,0] };
  // units shown in the box that do not change
  const PLAIN=new Set(['%','MW','kW','s','h','hour','minutes','years','$/kWh','% of IT','% of heat','% of design','MWh per year','$/kW per month','h/yr','days in a row']);

  const conv=(u,id)=>(id&&BY_ID[id]&&u==='$/m³')?BY_ID[id]:T[u];
  const fwd=(c,x)=>x*c[1]+c[2], inv=(c,y)=>(y-c[2])/c[1];
  const uOf=(u,id)=>{ if(SYS==='si') return u; const c=conv(u,id); return c?c[0]:u; };

  // ---- number formatting ----
  const parseN=s=>parseFloat(String(s).replace(/,/g,'').replace('−','-'));
  const decs=s=>{ const m=String(s).match(/\.(\d+)/); return m?m[1].length:0; };
  const sig=s=>{ const d=String(s).replace(/[^\d.]/g,'').replace('.','').replace(/^0+/,''); return Math.max(2,Math.min(4,d.length||1)); };
  function outNum(c,src){
    const x=parseN(src), y=fwd(c,x); let s;
    if(c[3]) s=y.toLocaleString('en-US',{minimumFractionDigits:decs(src),maximumFractionDigits:Math.max(decs(src),c[2]?0:1)});
    else{ const sf=sig(src), r=y===0?0:+y.toPrecision(sf), d=r===0?0:Math.max(0,Math.min(3,sf-1-Math.floor(Math.log10(Math.abs(r)))));
      s=r.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}); }
    return /^\s*−/.test(src)&&y<0?s.replace('-','−'):s;
  }
  const inNum=(c,x)=>{ const y=fwd(c,x); return String(c[3]?Math.round(y*10)/10:+y.toPrecision(4)); };

  // ---- text conversion: "29.7 °C", "30/40 °C", "Ø 12.3 × 15.0 m", "24 to 46 °C" ----
  const esc=s=>s.replace(/[.*+?^${}()|[\]\\\/]/g,'\\$&');
  const KEYS=Object.keys(T).sort((a,b)=>b.length-a.length).map(esc).join('|');
  const N='[−-]?\\d[\\d,]*(?:\\.\\d+)?';
  const G=`${N}(?:\\s*(?:\\/|–|×|to)\\s*${N})*`;
  const RX=new RegExp(`(?<![\\w.,])(${G})([\\s\\u00a0\\u2009]?)(${KEYS})(?![\\w²³/·])`,'g');
  const NUM=new RegExp(N,'g');
  const convGroup=(g,c)=>g.replace(NUM,n=>outNum(c,n));
  const convText=s=>s.replace(RX,(m,g,sp,u)=>convGroup(g,T[u])+sp+T[u][0]);
  const ONLY_U=new RegExp(`^[\\s\\u00a0]*(${KEYS})[\\s\\u00a0]*$`);
  const END_G=new RegExp(`(?<![\\w.,])(${G})([\\s\\u00a0]*)$`);
  const ONLY_G=new RegExp(`^[\\s\\u00a0]*(${G})[\\s\\u00a0]*$`);

  // ---- text nodes: originals kept, so the page can switch back ----
  const ST=new WeakMap(), TOUCHED=new Set();
  const orig=n=>{ let s=ST.get(n); if(!s||n.nodeValue!==s.w){ s={o:n.nodeValue,w:n.nodeValue}; ST.set(n,s); } return s.o; };
  const put=(n,v)=>{ const s=ST.get(n); if(n.nodeValue!==v) n.nodeValue=v; s.w=v; if(v!==s.o) TOUCHED.add(n); };
  const SKIP='script,style,textarea,input,.u,.vh,.unitsw,[data-nounits]';
  const skip=n=>{ const p=n.parentElement; return !p||!!p.closest(SKIP); };

  function runs(el){   // groups of adjacent text nodes
    const out=[]; let cur=[];
    for(const n of el.childNodes){ if(n.nodeType===3){ cur.push(n); } else { if(cur.length) out.push(cur); cur=[]; } }
    if(cur.length) out.push(cur); return out;
  }
  function doRun(run){
    if(skip(run[0])) return;
    const os=run.map(orig), all=os.join('');
    const c=SYS==='us'?convText(all):all;
    if(c===all){ run.forEach((n,i)=>put(n,os[i])); return; }
    run.forEach((n,i)=>put(n,i?'':c));
  }
  // "12,345 <small>m³</small>": the number before an element that holds only a unit
  function doPair(el){
    if(el.childNodes.length!==1||el.firstChild.nodeType!==3||skip(el.firstChild)) return;
    const un=el.firstChild, uo=orig(un), mu=uo.match(ONLY_U); if(!mu) return;
    const prev=[]; let p=el.previousSibling; while(p&&p.nodeType===3){ prev.unshift(p); p=p.previousSibling; }
    if(!prev.length||skip(prev[0])) return;
    const os=prev.map(orig), all=os.join(''), mg=all.match(END_G); if(!mg) return;
    const c=T[mu[1]];
    if(SYS==='si'){ prev.forEach((n,i)=>put(n,os[i])); put(un,uo); return; }
    prev.forEach((n,i)=>put(n,i?'':all.slice(0,mg.index)+convGroup(mg[1],c)+mg[2])); put(un,uo.replace(mu[1],c[0]));
  }
  // table: a header that ends with a unit converts the plain numbers in its column
  function doTable(tb){
    const head=tb.tHead&&tb.tHead.rows[tb.tHead.rows.length-1]; if(!head) return;
    [...head.cells].forEach((th,ci)=>{
      const tn=[], tw=(th.ownerDocument||document).createTreeWalker(th,4); let q; while((q=tw.nextNode())) if(orig(q).trim()) tn.push(q);
      const last=tn[tn.length-1]; if(!last||skip(last)) return;
      const o=orig(last), m=o.match(new RegExp(`(^|[\\s(,])(${KEYS})\\)?\\s*$`)); if(!m) return;
      const c=T[m[2]]; put(last,SYS==='us'?o.slice(0,m.index)+m[1]+c[0]+o.slice(m.index+m[1].length+m[2].length):o);
      [...tb.tBodies].forEach(b=>[...b.rows].forEach(r=>{ const td=r.cells[ci]; if(!td) return;
        const f=[...td.childNodes].find(n=>n.nodeType===3&&n.nodeValue.trim()); if(!f||skip(f)) return;
        const fo=orig(f); if(!ONLY_G.test(fo)) return; put(f,SYS==='us'?fo.replace(new RegExp(G),g=>convGroup(g,c)):fo); }));
    });
  }
  let obs=null; const ROOTS=[];
  function scan(root){
    if(!root) return;
    if(obs) obs.disconnect();
    const els=[root,...root.querySelectorAll('*')];
    els.forEach(el=>{ if(!el.closest(SKIP)) runs(el).forEach(doRun); });
    els.forEach(el=>{ if(!el.closest(SKIP)&&el.childNodes.length===1) doPair(el); });
    (root.tagName==='TABLE'?[root]:[...root.querySelectorAll('table')]).forEach(doTable);
    if(obs) ROOTS.forEach(r=>obs.observe(r,{subtree:true,childList:true,characterData:true}));
  }
  function watch(root){
    if(!root||ROOTS.includes(root)) return; ROOTS.push(root);
    if(!obs) obs=new MutationObserver(ms=>{
      const set=new Set();
      ms.forEach(m=>{ let t=m.type==='characterData'?m.target.parentElement:m.target; if(t&&t.nodeType===1) set.add(t.closest('table')||t.parentElement||t); });
      set.forEach(t=>scan(t));
    });
    scan(root);
  }
  function restoreAll(){ TOUCHED.forEach(n=>{ if(!n.isConnected){ TOUCHED.delete(n); return; } const s=ST.get(n); if(s){ n.nodeValue=s.o; s.w=s.o; } TOUCHED.delete(n); }); }

  // ---- number inputs ----
  const VAL=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
  const PH=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'placeholder');
  const INS=[];
  function manage(el,u){
    const c=conv(u,el.id); if(!c) return;
    const st={si:VAL.get.call(el),disp:null,ph:PH.get.call(el),c,step:el.getAttribute('step'),min:el.getAttribute('min'),max:el.getAttribute('max')};
    const show=()=>{ const s=st.si;
      if(SYS==='si'||s.trim()===''||isNaN(parseN(s))){ VAL.set.call(el,s); st.disp=null; }
      else{ st.disp=inNum(c,parseN(s)); VAL.set.call(el,st.disp); }
      PH.set.call(el,SYS==='si'?st.ph:String(st.ph).replace(/-?\d+(?:\.\d+)?/g,n=>inNum(c,+n)));
      ['min','max'].forEach(a=>{ if(st[a]==null) return; el.setAttribute(a,SYS==='si'?st[a]:inNum(c,+st[a])); });
      if(SYS==='us') el.setAttribute('step','any'); else if(st.step!=null) el.setAttribute('step',st.step); else el.removeAttribute('step');
    };
    Object.defineProperty(el,'value',{configurable:true,
      get(){ const raw=VAL.get.call(this); if(SYS==='si') return raw; if(raw===st.disp) return st.si;
        const v=parseN(raw); return raw.trim()===''||isNaN(v)?raw:String(+inv(c,v).toPrecision(8)); },
      set(v){ st.si=v==null?'':String(v); show(); }});
    Object.defineProperty(el,'placeholder',{configurable:true,get(){ return st.ph; },set(v){ st.ph=String(v); show(); }});
    el.addEventListener('input',()=>{ if(SYS==='us'){ const raw=VAL.get.call(el), v=parseN(raw); st.si=raw.trim()===''||isNaN(v)?raw:String(+inv(c,v).toPrecision(8)); st.disp=raw; } else st.si=VAL.get.call(el); },true);
    INS.push({el,st,show});
    show();
  }
  // every number input with "(unit)" at the end of its label: the unit goes inside the box (or stays in the label when long)
  function boxes(){
    document.querySelectorAll('main label[for]').forEach(l=>{
      const el=document.getElementById(l.htmlFor); if(!el||el.type!=='number'||el.dataset.unit) return;
      const m=l.innerHTML.match(/^(.*?)\s*\(([^()<>]+)\)\s*$/s); if(!m) return;
      const u=m[2].trim(), c=conv(u,el.id); if(!c&&!PLAIN.has(u)) return;
      el.dataset.unit=u;
      const longU=Math.max(u.length,c?c[0].length:0)>10;
      if(longU){ l.innerHTML=`${m[1]} (<span class="ul" data-u="${u}">${u}</span>)`; }
      else{
        l.innerHTML=`${m[1]}<span class="vh"> (${u})</span>`;
        let w=el.parentElement; if(!w.classList.contains('ubox')){ w=document.createElement('span'); w.className='ubox'; el.replaceWith(w); w.append(el); }
        const s=document.createElement('span'); s.className='u'; s.dataset.u=u; w.append(s);
      }
      if(c) manage(el,u);
    });
    labelsUnits();
  }
  function labelsUnits(){
    document.querySelectorAll('main [data-u]').forEach(s=>{ const inp=s.classList.contains('u')?s.parentElement.querySelector('input'):document.getElementById((s.closest('label')||{}).htmlFor);
      const t=uOf(s.dataset.u,inp&&inp.id); s.textContent=t;
      if(s.classList.contains('u')&&inp) inp.style.paddingRight=Math.round(t.length*6.6+18)+'px'; });
  }

  // ---- Chart.js: axes whose title ends with a unit ----
  function chartCfg(cfg){
    if(SYS==='si'||!cfg||!cfg.options||!cfg.options.scales) return cfg;
    const sc=cfg.options.scales, hit={};
    Object.keys(sc).forEach(k=>{ const t=sc[k]&&sc[k].title; if(!t||!t.text) return;
      const m=String(t.text).match(new RegExp(`(^|[\\s(,])(${KEYS})\\)?\\s*$`)); if(m) hit[k]=T[m[2]]; });
    if(!Object.keys(hit).length) return cfg;
    const o={...cfg,options:{...cfg.options,scales:{...sc},plugins:{...(cfg.options.plugins||{})}},data:{...cfg.data}};
    Object.keys(hit).forEach(k=>{ const c=hit[k]; o.options.scales[k]={...sc[k],title:{...sc[k].title,text:convUnitWord(sc[k].title.text)}};
      if(sc[k].min!=null) o.options.scales[k].min=fwd(c,sc[k].min); if(sc[k].max!=null) o.options.scales[k].max=fwd(c,sc[k].max); });
    const horiz=cfg.options.indexAxis==='y';
    o.data.datasets=(cfg.data.datasets||[]).map(d=>{ const ax=horiz?(d.xAxisID||'x'):(d.yAxisID||'y'), c=hit[ax]; if(!c) return d;
      return {...d,data:d.data.map(v=>v==null?v:typeof v==='object'?(horiz?{...v,x:fwd(c,v.x)}:{...v,y:fwd(c,v.y)}):fwd(c,v))}; });
    const tt=o.options.plugins.tooltip;
    if(tt&&tt.callbacks&&tt.callbacks.label){ const f=tt.callbacks.label; o.options.plugins.tooltip={...tt,callbacks:{...tt.callbacks,label:x=>{ const r=f(x); return Array.isArray(r)?r.map(convUnitWord):convUnitWord(r); }}}; }
    return o;
  }
  // replace bare SI unit words (used where the numbers are converted separately: chart titles and tooltips)
  const UW=new RegExp(`(^|[\\s(,])(${KEYS})(?![\\w²³/·])`,'g');
  const convUnitWord=s=>String(s).replace(UW,(m,a,u)=>a+T[u][0]);


  // ---- exports: the PDF report (HTML string), the Excel sheets and the inputs list follow the chosen units ----
  function html(h){
    if(SYS==='si') return h;
    const d=new DOMParser().parseFromString('<!DOCTYPE html><body>'+h+'</body>','text/html'); scan(d.body); return d.body.innerHTML;
  }
  const UEND=new RegExp(`(^|[\\s(,])(${KEYS})\\)?\\s*$`), UIN=new RegExp(`\\((${KEYS})\\)`);
  const xNum=(c,v)=>{ const y=fwd(c,v); return c[3]?Math.round(y*10)/10:+y.toPrecision(4); };
  const xCell=(c,v)=>typeof v==='number'?xNum(c,v):(typeof v==='string'&&ONLY_G.test(v))?convGroup(v,c):(v&&typeof v==='object'&&'v' in v)?{...v,v:xCell(c,v.v)}:v;
  const cellTxt=v=>v&&typeof v==='object'?v.v:v;
  function xl(sheets){
    if(SYS==='si') return sheets;
    return sheets.map(sh=>{
      const rows=sh.rows.map(r=>r.slice()), cols={};
      if((sh.head||[]).includes(0)&&rows[0]) rows[0].forEach((h,k)=>{ const t=cellTxt(h); if(typeof t!=='string') return; const m=t.match(UEND); if(!m) return;
        cols[k]=T[m[2]]; const nt=t.slice(0,m.index)+m[1]+T[m[2]][0]+t.slice(m.index+m[1].length+m[2].length); rows[0][k]=h&&typeof h==='object'?{...h,v:nt}:nt; });
      const hasCols=Object.keys(cols).length>0;
      rows.forEach((r,ri)=>{ if(ri===0&&hasCols) return;
        if(hasCols){ r.forEach((v,k)=>{ if(cols[k]) r[k]=xCell(cols[k],v); else if(typeof v==='string') r[k]=convText(v); }); return; }
        const l=cellTxt(r[0]), m=typeof l==='string'&&l.match(UIN);
        if(m){ const c=T[m[1]], nl=convUnitWord(convText(l)); r[0]=r[0]&&typeof r[0]==='object'?{...r[0],v:nl}:nl; for(let k=1;k<r.length;k++) r[k]=xCell(c,r[k]); }
        else r.forEach((v,k)=>{ if(typeof v==='string') r[k]=convText(v); else if(v&&typeof v==='object'&&typeof v.v==='string') r[k]={...v,v:convText(v.v)}; });
      });
      return {...sh,rows};
    });
  }
  // one input row [label, value] in the chosen units (the label carries the SI unit, the value is SI)
  function row(e,lab,v){
    if(SYS==='si'||!e||!e.dataset||!e.dataset.unit) return [lab,v];
    const u=e.dataset.unit, c=conv(u,e.id); if(!c) return [lab,v];
    return [String(lab).split('('+u+')').join('('+c[0]+')'), String(v).replace(new RegExp(N,'g'),n=>outNum(c,n))];
  }

  // ---- the switch ----
  function setSys(s){
    if(s===SYS) return;
    INS.forEach(i=>{ i.st.si=i.el.value; });   // current SI values, read in the old system
    SYS=s; try{ localStorage.setItem(KEY,s); }catch(e){}
    document.documentElement.dataset.units=s;
    INS.forEach(i=>i.show()); labelsUnits();
    if(s==='si') restoreAll(); ROOTS.forEach(scan);
    document.querySelectorAll('.unitsw button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.s===s)));
    if(typeof charts!=='undefined'&&window.UNITS_CFG) Object.keys(UNITS_CFG).forEach(id=>{ if(typeof mk==='function') mk(id,UNITS_CFG[id]); });
    window.dispatchEvent(new CustomEvent('oel:units',{detail:s}));
  }
  function switcher(){
    let w=document.querySelector('.unitsw');
    if(!w){ w=document.createElement('div'); w.className='unitsw'; w.setAttribute('role','group'); w.setAttribute('aria-label','Units');
      w.innerHTML=`<span>Units</span><button type="button" data-s="si" title="SI: °C, m³, L/s, kPa, m">SI</button><button type="button" data-s="us" title="US: °F, gal, gpm, ft H₂O, ft. Power stays in kW / MW.">US</button>`;
      w.querySelectorAll('button').forEach(b=>{ b.setAttribute('aria-pressed',String(b.dataset.s===SYS)); b.onclick=()=>setSys(b.dataset.s); }); }
    // in the "Input data" bar (after Quick / Advanced when there), else a marked spot, else the page head
    const bar=document.querySelector('.casebar'), spot=document.querySelector('[data-units-here]');
    if(bar){ const after=bar.querySelector('.imode')||bar.querySelector('.cbtitle'); if(after) after.after(w); else bar.prepend(w); }
    else if(spot) spot.replaceWith(w);
    else{ const head=document.querySelector('.pagehead'); if(head&&!w.isConnected) head.appendChild(w); }
  }


  window.UNITS={get sys(){ return SYS; }, set:setSys, text:convText, chartCfg, watch, uOf, html, xl, row};
  document.documentElement.dataset.units=SYS;
  const init=()=>{ switcher(); boxes(); document.querySelectorAll('main').forEach(watch); };
  // scripts sit at the end of <body>: the page is parsed, and the inputs must be managed before the tool reads them
  if(document.querySelector('main')) init(); else document.addEventListener('DOMContentLoaded',init);
  document.addEventListener('DOMContentLoaded',switcher);
})();
