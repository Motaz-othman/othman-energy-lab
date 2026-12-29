// ---------- engineering style: loaded in every page head (class="eng" on <html>); ?style=old shows the previous style ----------
(function(){
  const de=document.documentElement;
  if(de.dataset.style==='own') return;   // the home page carries its own stylesheet
  if(new URLSearchParams(location.search).get('style')==='old'){ de.classList.remove('eng'); return; }
  de.classList.add('eng');
  if(document.querySelector('link[href*="theme-eng.css"]')) return;   // already in the head (all pages)
  const r=(document.querySelector('[data-root]')||{dataset:{}}).dataset.root||'';
  const l=document.createElement('link'); l.rel='stylesheet'; l.href=r+'shared/css/theme-eng.css?v=8'; document.head.appendChild(l);
})();

// ---------- site header, footer and search, shared by every page ----------
// The markup is written into each page at build time (scripts/site-chrome.mjs, template public/shared/js/chrome.js).
// SITE: the contact form reads formEndpoint and email. FormSubmit (formsubmit.co) needs no account: the first message
// sends a one-time confirmation email to SITE.email; click its link once and later messages are delivered.
const SITE={name:'OEnergy Lab', tagline:'Choose the right system.', email:'Mutaz.othman@outlook.com', formEndpoint:'https://formsubmit.co/ajax/Mutaz.othman@outlook.com',
  slogan:['Less energy.','Lower cost.','A cleaner planet.']};
(function(){
  // a page that was not stamped at build time (astro dev): draw the header and footer here from the same template
  const holder=document.querySelector('header.sitebar'), fholder=document.querySelector('footer.sitefoot');
  if(holder||fholder){
    if(!document.querySelector('link[href*="chrome.css"]')){ const l=document.createElement('link'); l.rel='stylesheet'; l.href='/shared/css/chrome.css'; document.head.appendChild(l); }
    const s=document.createElement('script'); s.src='/shared/js/chrome.js';
    s.onload=()=>fetch('/search-index.json').then(r=>r.json()).catch(()=>[]).then(idx=>{
      const C=window.OELChrome, tools=idx.filter(r=>/^(Calculator|Simulation|Benchmark)$/.test(r.t)).map(r=>({name:r.n,href:r.h,type:r.t}));
      const o={kind:document.querySelector('main.layout')?'tool':'content', path:location.pathname, disciplines:C.disciplines(tools,{'data-centers':'Data Centers',hvac:'HVAC'})};
      document.documentElement.dataset.kind=o.kind;
      const f=document.createElement('link'); f.rel='stylesheet'; f.href='https://fonts.googleapis.com/css2?family=Manrope:wght@400..800'+(o.kind==='tool'?'&family=Barlow:wght@400;500;600;700&family=Barlow+Semi+Condensed:wght@500;600;700':'')+'&display=swap'; document.head.appendChild(f);
      if(holder){ holder.outerHTML=C.header(o); bindNav(); }
      if(fholder) fholder.outerHTML=C.footer(o);
    });
    document.head.appendChild(s);
  } else bindNav();

  // header behaviour: phone menu, Tools menu (click, Escape, click outside), search (button, "/" key, data-search)
  function bindNav(){
    const head=document.querySelector('.oel-head'); if(!head) return;
    const menu=head.querySelector('.oel-menu'), nav=head.querySelector('.oel-nav'), dd=head.querySelector('.oel-dd'), ddb=dd&&dd.querySelector('.oel-ddb');
    const setMenu=open=>{ nav.classList.toggle('open',open); menu.setAttribute('aria-expanded',String(open)); menu.setAttribute('aria-label',open?'Close menu':'Open menu'); };
    // one state for the Tools menu: the .open class and aria-expanded always change together, whether opened by click or hover
    let byHover=false, hush=false, leaveT=0;
    const setDd=open=>{ if(!dd) return; clearTimeout(leaveT); dd.classList.toggle('open',open); ddb.setAttribute('aria-expanded',String(open)); if(!open) byHover=false; };
    menu.addEventListener('click',()=>{ const open=!nav.classList.contains('open'); setMenu(open); if(!open) setDd(false); });
    if(ddb) ddb.addEventListener('click',()=>{
      if(dd.classList.contains('open')&&byHover){ byHover=false; return; }   // opened by hovering: a click keeps it open
      setDd(!dd.classList.contains('open'));
    });
    // desktop mouse: opens on hover, closes shortly after the pointer leaves; after Escape it stays shut until the pointer leaves
    const hoverOk=matchMedia('(hover:hover) and (min-width:761px)');
    if(dd){
      dd.addEventListener('pointerenter',e=>{ if(e.pointerType!=='mouse'||!hoverOk.matches) return; clearTimeout(leaveT); if(!hush&&!dd.classList.contains('open')){ setDd(true); byHover=true; } });
      dd.addEventListener('pointerleave',e=>{ if(e.pointerType!=='mouse') return; hush=false; if(byHover) leaveT=setTimeout(()=>setDd(false),150); });
    }
    document.addEventListener('click',e=>{ if(dd&&dd.classList.contains('open')&&!nav.classList.contains('open')&&!dd.contains(e.target)) setDd(false); });
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape') return;
      if(nav.classList.contains('open')){ setMenu(false); setDd(false); menu.focus(); }
      else if(dd&&dd.classList.contains('open')){ const hovered=byHover; setDd(false); hush=dd.matches(':hover'); if(!hovered||dd.contains(document.activeElement)) ddb.focus(); }
    });
    // leaving the page (and coming back with Back) shows the page without open menus
    addEventListener('pagehide',()=>{ setMenu(false); setDd(false); });
    // search: loads /shared/js/search.js on first use
    let loading=null;
    const load=()=>loading||(loading=new Promise(res=>{ const s=document.createElement('script'); s.src='/shared/js/search.js'; s.onload=res; document.head.appendChild(s); }));
    const shell=()=>{
      let d=document.getElementById('oel-search'); if(d) return d;
      d=document.createElement('dialog'); d.id='oel-search'; d.setAttribute('aria-labelledby','oel-slabel');
      d.innerHTML='<div class="oel-srow"><label id="oel-slabel" for="oel-q">Search all resources</label><button id="oel-close" type="button" aria-label="Close search">×</button></div>'+
        '<input type="search" id="oel-q" placeholder="Try airflow, duct sizing or storage" autocomplete="off" aria-controls="oel-matches" aria-describedby="oel-count">'+
        '<div id="oel-count" role="status"></div><ul id="oel-matches" aria-label="Results"></ul>';
      document.body.appendChild(d); d.querySelector('#oel-close').addEventListener('click',()=>d.close());
      // focus back to what opened search, also when it is closed before search.js has loaded
      d.addEventListener('close',()=>{ const o=d.oelOpener; d.oelOpener=null; if(o&&document.contains(o)) o.focus(); });
      return d;
    };
    const open=from=>{
      setMenu(false); setDd(false);
      const opener=from||document.activeElement, d=shell(), q=d.querySelector('#oel-q'); d.oelOpener=opener;
      if(!d.open){ q.value=''; if(!window.OELSearch) d.querySelector('#oel-count').textContent='Loading…'; d.showModal(); }
      q.focus();                                                  // in the same tap or key press: keystrokes land in the field at once
      load().then(()=>{ if(d.open) window.OELSearch.open(opener); });   // closed while loading: stays closed
    };
    const warm=()=>{ shell(); load().then(()=>window.OELSearch.prefetch()); };
    document.querySelectorAll('.oel-search,[data-search]').forEach(b=>{ b.addEventListener('click',()=>open(b)); b.addEventListener('pointerenter',warm,{once:true}); b.addEventListener('focus',warm,{once:true}); });
    document.addEventListener('keydown',e=>{
      const a=document.activeElement;
      if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!document.querySelector('dialog[open]')&&!/^(INPUT|SELECT|TEXTAREA)$/.test(a&&a.tagName)&&!(a&&a.isContentEditable)){ e.preventDefault(); open(null); }
    });
  }
})();

// Vercel Web Analytics and the Google tag load from /shared/js/analytics.js (production host only).

// Google Analytics (GA4) events on tool pages, production only (gtag exists only where analytics.js defined it):
// tool_run = the visitor changed an input (once per page view); report_export = the visitor downloaded results.
(function(){
  if(!document.querySelector('main.layout')) return;
  const tool=location.pathname.split('/').filter(s=>s&&s!=='index.html').pop()?.replace(/\.html$/,'')||'home';
  const send=(ev,p)=>{ if(typeof gtag==='function') gtag('event',ev,{tool,...p}); };
  let ran=false;
  const used=e=>{ if(ran||!e.isTrusted||!e.target.closest('main.layout')) return; ran=true; send('tool_run'); };
  document.addEventListener('input',used,true); document.addEventListener('change',used,true);
  document.addEventListener('click',e=>{ const b=e.target.closest('#xport,#xpdf,[data-export]'); if(!b) return;
    send('report_export',{format:b.id==='xport'?'xlsx':b.id==='xpdf'?'pdf':b.dataset.export}); },true);
})();

// tool pages on phones and tablets: one button jumps between the inputs and the results of the visible tool
(function(){
  const layouts=[...document.querySelectorAll('main.layout')]; if(!layouts.length) return;
  const b=document.createElement('button'); b.className='fab'; b.type='button'; document.body.appendChild(b);
  const cur=()=>layouts.find(l=>!l.hidden)||layouts[0], res=()=>cur().querySelector('.results,#results'), inp=()=>cur().querySelector('.incol')||cur();
  const inView=el=>{ const r=el.getBoundingClientRect(); return r.top<innerHeight*0.6&&r.bottom>innerHeight*0.2; };
  const label=()=>{ const r=res(); b.textContent=r&&(inView(r)||r.getBoundingClientRect().top<0)?'Inputs ↑':'Results ↓'; };
  b.onclick=()=>{ const r=res(); const toRes=b.textContent.startsWith('Results'); (toRes?r:inp()).scrollIntoView({behavior:'smooth',block:'start'}); };
  addEventListener('scroll',label,{passive:true}); addEventListener('resize',label); label();
})();

// ---------- account link: "Account" when this browser holds a sign-in session (no auth library is loaded here) ----------
(function(){
  try{
    let signed=false;
    for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(/^sb-[a-z0-9]+-auth-token$/.test(k||'')){ const v=JSON.parse(localStorage.getItem(k)||'null'); if(v&&(v.refresh_token||(v.expires_at&&v.expires_at*1000>Date.now()))) signed=true; } }
    if(signed) document.querySelectorAll('[data-acct]').forEach(a=>{ a.textContent='Account'; a.setAttribute('data-in',''); });
  }catch(e){}
})();
