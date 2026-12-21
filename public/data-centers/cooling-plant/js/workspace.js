// ---------- Cooling Plant Selector: workspace shell (loads after app.js; report.js loads on demand) ----------
// Layout only: toolbar status, section numbers and summaries, panel collapse, viewport maximize, phone workspaces
// (Setup / Compare / Results), header menu and ⓘ tooltips. The inputs, the model run, the results gate (Run) and the
// exports stay in app.js / report.js; this file reads their state and never changes a value.
(function(){
  const root=$('cpw'); if(!root) return;
  const KEY='oel-cp-ws', kept=()=>{ try{ return JSON.parse(localStorage.getItem(KEY)||'{}'); }catch(e){ return {}; } };
  const keep=(k,v)=>{ try{ localStorage.setItem(KEY,JSON.stringify({...kept(),[k]:v})); }catch(e){} };
  const mq=matchMedia('(max-width: 1023.98px)'), sec=$('results');
  const val=id=>{ const e=$(id); return e?String(e.value).trim():''; };
  const shown=()=>root.classList.contains('cp-shown');

  // ---- first results: the startup calculation is shown without pressing Run (later input changes still need Run) ----
  let first=true;
  addEventListener('oel:run',()=>{ if(first&&sec.classList.contains('pending')){ first=false; $('runSim').click(); } first=false; status(); summaries(); wxPill(); },{});
  addEventListener('oel:shown',()=>{ root.classList.add('cp-shown'); status(); if(mq.matches&&root.dataset.mtab!=='results') tab('compare'); });

  // ---- toolbar status ----
  const st=$('cpStatus');
  const setSt=(k,t,d,go)=>{ st.className='ws-status s-'+k; st.querySelector('b').textContent=t; st.querySelector('span').textContent=d||''; st.disabled=!go; st.onclick=go||null; };
  function status(){
    if(typeof WX==='undefined'||!WX||typeof RES==='undefined'||!RES) return setSt('run','Loading weather year','8,760 hours');
    if(sec.classList.contains('pending')) return setSt('warn','Inputs changed','Run to update the results',()=>$('runSim').click());
    const s=WX.station, n=(typeof RANK!=='undefined'&&RANK)?RANK.length:0;
    setSt(n?'ok':'bad',n?'Results up to date':'No plant meets every constraint',`${WX.name}${s?' · TMYx '+s.period:WX.synthetic?' · approximate year':' · weather file'} · ${fmt(WX.T.length)} h · ${n} of ${OPTIONS.length} plants applicable`);
  }
  // loading after a city change or a weather file
  $('city').addEventListener('change',()=>setSt('run','Loading weather year',($('city').selectedOptions[0]||{}).textContent||''));
  $('tabCity').addEventListener('click',()=>setSt('run','Loading weather year',''));
  new MutationObserver(status).observe(sec,{attributes:true,attributeFilter:['class']});
  // ---- Run when the results are already current: run the simulation again (the model's own run(), as an input change does),
  // with a visible running state, then show the fresh results; with inputs changed, Run shows the new results as before ----
  let rerun=false;
  const again=e=>{
    if(rerun){ e.stopImmediatePropagation(); return; }
    if(sec.classList.contains('pending')||typeof run!=='function'||typeof RES==='undefined'||!RES||(typeof SIMPEND!=='undefined'&&SIMPEND)) return;
    e.stopImmediatePropagation(); rerun=true;
    const bs=['runSim','runSim2'].map($).filter(Boolean); bs.forEach(b=>{ b.disabled=true; b.setAttribute('aria-busy','true'); });
    setSt('run','Running simulation',`8,760 hours · ${OPTIONS.length} cooling plants`);
    requestAnimationFrame(()=>setTimeout(()=>{   // paint the running state before the calculation holds the page
      try{ run(); } finally{ rerun=false; bs.forEach(b=>{ b.disabled=false; b.removeAttribute('aria-busy'); }); if(sec.classList.contains('pending')) $('runSim').onclick(); else status(); }
    },30));
  };
  ['runSim','runSim2'].forEach(id=>$(id)&&$(id).addEventListener('click',again,true));

  // weather file in use: the toolbar shows its name instead of the city list
  function wxPill(){ const on=$('tabFile').classList.contains('on')&&typeof WX!=='undefined'&&WX&&!WX.station; root.classList.toggle('cp-file',!!on);
    $('cpWxf').hidden=!on; if(on) $('cpWxf').querySelector('b').textContent=WX.name; }
  $('cpWxf').onclick=()=>openSec('site');
  $('tabCity').addEventListener('click',()=>{ root.classList.remove('cp-file'); $('cpWxf').hidden=true; });

  // ---- configuration sections: numbers (visible sections, in order), summaries, open state kept ----
  const secs=[...document.querySelectorAll('.cps')];
  const ORDER=secs.map(s=>s.dataset.sec);   // DOM order = reading and focus order (Equipment and Environmental impact only in Advanced)
  function numbers(){ let n=0; ORDER.forEach(k=>{ const s=secs.find(x=>x.dataset.sec===k); if(!s) return; const vis=getComputedStyle(s).display!=='none'; s.querySelector('.ws-secn').textContent=vis?String(++n):''; }); }
  const opened=kept().secs||{};
  secs.forEach(s=>{ const k=s.dataset.sec; if(k in opened) s.open=!!opened[k];
    s.addEventListener('toggle',()=>{ const o=kept().secs||{}; o[k]=s.open; keep('secs',o); }); });
  function openSec(k){ const s=secs.find(x=>x.dataset.sec===k); if(!s) return; s.open=true; if(mq.matches) tab('setup'); else if($('inputs').closest('.incol').classList.contains('folded')) $('intog').click();
    setTimeout(()=>{ const sc=s.closest('.ws-cfgb'); if(sc) sc.scrollTo({top:s.offsetTop-sc.offsetTop,behavior:'smooth'}); },40); }
  const sel=id=>{ const e=$(id); return e&&e.selectedOptions[0]?e.selectedOptions[0].textContent:''; };
  const chgIn=k=>{ const s=secs.find(x=>x.dataset.sec===k); return s?s.querySelectorAll('label.chg').length:0; };
  function summaries(){
    const S={}, cityTxt=$('tabFile').classList.contains('on')?(typeof WX!=='undefined'&&WX&&!WX.station?'Weather file '+WX.name:'Weather file'):sel('city');
    const db=val('dbD'), wb=val('wbD');
    S.site=`${cityTxt}${db||wb?` · peak ${db?db+' °C db':''}${db&&wb?' / ':''}${wb?wb+' °C wb':''}`:' · ASHRAE peak'}`;
    S.hall=`${val('it')} MW · liquid ${val('lcp')} % · air ${val('acp')} % · load ${val('lf')} %`;
    S.loops=`Liquid ${val('lcs')}/${val('lcr')} °C · air ${val('acs')}/${val('acr')} °C`;
    const td=val('tseD'), ty=val('tseY'); S.water=td||ty?`TSE ${td?fmt(+td)+' m³/day':''}${td&&ty?' · ':''}${ty?fmt(+ty)+' k m³/yr':''}`:'TSE no limit';
    const ch=k=>{ const n=chgIn(k); return n?` · ${n} changed`:''; };
    S.equip=`COP ${val('copW')} WC / ${val('copA')} AC${ch('equip')}`;
    S.env=`${val('envEF')?val('envEF')+' kg CO₂/kWh':'grid auto'} · ${sel('refr').replace(/\s*\(.*\)/,'')}${ch('env')}`;
    S.cost=`${val('tE')} $/kWh · ${val('tW')} $/m³${ch('cost')}`;
    document.querySelectorAll('[data-sum]').forEach(e=>{ e.textContent=S[e.dataset.sum]||''; });
    const n=document.querySelectorAll('#inputs label.chg').length; $('cpChg').textContent=n?`${n} changed`:'';
    numbers();
  }
  $('inputs').addEventListener('input',()=>setTimeout(summaries,0)); $('inputs').addEventListener('change',()=>setTimeout(summaries,0));
  ['modeQ','modeA'].forEach(id=>$(id).addEventListener('click',()=>setTimeout(summaries,0)));
  $('resetIn').addEventListener('click',()=>setTimeout(summaries,0));
  summaries();

  // ---- panels: results collapse, viewport maximize; configuration collapse is app.js's fold (#intog, oel-cp-fold) ----
  const L=Object.assign({res:true,max:false},{res:kept().res!==false});
  const apply=()=>{ root.classList.toggle('nores',!L.res); root.classList.toggle('vmax',L.max); dispatchEvent(new CustomEvent('cpw:layout')); };
  window.CPW={ toggle(k){ L[k]=!L[k]; if(k==='res') keep('res',L[k]);
      if(k==='max'&&mq.matches){ try{ if(L.max) document.documentElement.requestFullscreen?.().catch(()=>{}); else if(document.fullscreenElement) document.exitFullscreen?.().catch(()=>{}); }catch(e){} }
      apply(); }, get layout(){ return {...L}; } };
  apply();
  // rail buttons for a collapsed results panel and the maximized viewport (restore)
  const rail=document.createElement('button'); rail.type='button'; rail.className='ws-rail r cp-resrail'; rail.title='Show the results panel';
  rail.innerHTML='<svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5"/></svg><span>Results</span>'; rail.onclick=()=>CPW.toggle('res'); sec.after(rail);
  const vx=document.createElement('button'); vx.type='button'; vx.className='cp-vexit'; vx.setAttribute('aria-label','Restore the panels');
  vx.innerHTML='<svg viewBox="0 0 16 16"><path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"/></svg><span>Restore</span>'; vx.onclick=()=>CPW.toggle('max'); root.append(vx);
  addEventListener('keydown',e=>{ if(e.key==='Escape'&&L.max){ CPW.toggle('max'); } });
  document.addEventListener('fullscreenchange',()=>{ if(!document.fullscreenElement&&L.max&&mq.matches){ L.max=false; apply(); } });
  // configuration collapsed (app.js fold): the panel becomes a rail
  const col=$('inputs').closest('.incol');
  new MutationObserver(()=>root.classList.toggle('nocfg',col.classList.contains('folded'))).observe(col,{attributes:true,attributeFilter:['class']});
  root.classList.toggle('nocfg',col.classList.contains('folded'));

  // ---- phones and tablets: Setup / Compare / Results; Quick | Advanced and units move into Setup ----
  const navB=[...root.querySelectorAll('.m-nav [data-mtab]')];
  function tab(t){ root.dataset.mtab=t; navB.forEach(b=>{ if(b.dataset.mtab===t) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); }); closeMenus(); }
  navB.forEach(b=>b.onclick=()=>tab(b.dataset.mtab));
  window.CPW.tab=tab;   // phones: the results panel opens Comparison in the View workspace
  const modes=$('cpModes'), home=modes.parentNode, homeNext=modes.nextSibling;
  function place(){ if(mq.matches){ if(modes.parentNode!==$('cpMset')) $('cpMset').append(modes); }
    else if(modes.parentNode!==home) home.insertBefore(modes,homeNext);
    if(!mq.matches&&L.max&&document.fullscreenElement) document.exitFullscreen?.().catch(()=>{}); }
  mq.addEventListener?.('change',place); place();

  // ---- header menu (Help; on phones also Export) ----
  const menus=[...root.querySelectorAll('#cpHelp')];
  function closeMenus(){ menus.forEach(m=>{ m.querySelector('.ws-pop').hidden=true; m.querySelector('button').setAttribute('aria-expanded','false'); }); }
  menus.forEach(m=>{ const b=m.querySelector('button'), p=m.querySelector('.ws-pop');
    b.onclick=e=>{ e.stopPropagation(); const o=p.hidden; closeMenus(); p.hidden=!o; b.setAttribute('aria-expanded',String(o)); if(o) (p.querySelector('button:not([hidden]),a')||{}).focus?.(); };
    p.addEventListener('click',e=>{ const t=e.target.closest('[role=menuitem]'); if(!t) return;
      if(t.dataset.click){ const x=$(t.dataset.click); if(x&&!x.disabled) x.click(); }
      if(t.dataset.console){ if(mq.matches) tab('results'); dispatchEvent(new CustomEvent('cpw:console',{detail:t.dataset.console})); }
      if(t.dataset.layout==='reset'){ try{ localStorage.removeItem(KEY); localStorage.removeItem('oel-cp-fold'); }catch(e){} location.reload(); }
      if(t.hasAttribute('data-doc')){ e.preventDefault(); $('doc').scrollIntoView({behavior:'smooth'}); }
      closeMenus(); }); });
  document.addEventListener('click',e=>{ if(!e.target.closest('#cpHelp')) closeMenus(); });
  addEventListener('keydown',e=>{ if(e.key==='Escape') closeMenus(); });

  // ---- ⓘ tooltips of the static shell (section headings, configuration panel) ----
  const tip=document.createElement('div'); tip.className='itip cp-stip'; tip.setAttribute('role','tooltip'); tip.hidden=true; document.body.append(tip); let cur=null;
  const show=b=>{ tip.textContent=b.dataset.tip; tip.hidden=false; const r=b.getBoundingClientRect(), w=Math.min(300,innerWidth-24); tip.style.width=w+'px';
    tip.style.left=Math.min(Math.max(12,r.left-14),innerWidth-w-12)+'px'; const th=tip.offsetHeight; let y=r.bottom+8; if(y+th>innerHeight-8) y=r.top-th-8; tip.style.top=y+'px'; cur=b; };
  const hide=()=>{ tip.hidden=true; cur=null; };
  root.querySelectorAll('.cp-i[data-tip]').forEach(b=>{ b.addEventListener('mouseenter',()=>show(b)); b.addEventListener('mouseleave',()=>{ if(document.activeElement!==b) hide(); });
    b.addEventListener('focus',()=>show(b)); b.addEventListener('blur',hide); b.addEventListener('click',e=>{ e.preventDefault(); e.stopPropagation(); cur===b?hide():show(b); }); });
  document.addEventListener('click',()=>{ if(cur) hide(); }); root.addEventListener('scroll',hide,{passive:true,capture:true});

  if(typeof RES!=='undefined'&&RES&&sec.classList.contains('pending')&&first){ first=false; $('runSim').click(); }
  status(); wxPill();
})();
