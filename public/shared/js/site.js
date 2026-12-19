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

// ---------- site header and footer, shared by every page ----------
// A page adds <header class="sitebar" data-root="../../" data-page="data-centers"></header>
// and <footer class="sitefoot" data-root="../../"></footer>; data-root is the path back to the project root.
// formEndpoint: where the contact form posts. FormSubmit (formsubmit.co) needs no account: the first message sends a
// one-time confirmation email to SITE.email; click its link once and later messages are delivered. Empty = open the
// visitor's email app instead.
const SITE={name:'Othman Energy Lab', tagline:'Choose the right system.', email:'Mutaz.othman@outlook.com', formEndpoint:'https://formsubmit.co/ajax/Mutaz.othman@outlook.com',
  slogan:['Less energy.','Lower cost.','A cleaner planet.']};
const NAV=[
  {id:'about',l:'About',href:'about/index.html'},
  {id:'data-centers',l:'Data Centers',href:'data-centers/index.html'},
  {id:'hvac',l:'HVAC',href:'hvac/index.html'},
  {id:'learn',l:'Learn',href:'learn/index.html'},
  {id:'articles',l:'Articles',href:'articles/index.html'},
  {id:'contact',l:'Contact',href:'contact/index.html'},
];
// mark: the Othman Energy Lab logo (shared/img/logo.png, transparent)
const MARK=r=>`<img class="mark" src="${r}shared/img/logo.png?v=2" alt="" width="40" height="40">`;
(function(){
  const bar=document.querySelector('header.sitebar');
  if(bar){ const r=bar.dataset.root||'';
    // top bar: logo, the Lab's message and the main pages (also in the footer)
    const TOP=[['home','Home','index.html'],['data-centers','Data Centers','data-centers/index.html'],['hvac','HVAC','hvac/index.html'],['learn','Learn','learn/index.html'],['articles','Articles','articles/index.html'],['about','About','about/index.html'],['contact','Contact','contact/index.html']], cur=bar.dataset.page;
    bar.innerHTML=`<div class="sitebar-in"><a class="brand" href="${r}index.html" aria-label="${SITE.name} home">${MARK(r)}<span class="bn">Othman Energy <b>Lab</b></span></a>
      <nav class="topnav" aria-label="Main">${TOP.map(([id,l,h])=>`<a href="${r}${h}"${id===cur?' aria-current="page"':''}>${l}</a>`).join('')}</nav></div>`;
    // soft shadow under the bar once the page has scrolled
    const shade=()=>bar.classList.toggle('scrolled',window.scrollY>4);
    addEventListener('scroll',shade,{passive:true}); shade(); }
  const foot=document.querySelector('footer.sitefoot');
  if(foot){ const r=foot.dataset.root||'';
    foot.innerHTML=`<div class="sitefoot-in">
      <div><div class="fb">${MARK(r)}<span>${SITE.name}</span></div><div class="ft">${SITE.tagline}</div><div class="ft">Founded by <a href="${r}about/index.html#founder">Eng. Mutaz Othman</a></div><div class="ft"><a href="mailto:${SITE.email}">${SITE.email}</a></div></div>
      <nav aria-label="Footer">${NAV.map(n=>`<a href="${r}${n.href}">${n.l}</a>`).join('')}</nav>
      <div class="fn">© ${new Date().getFullYear()} ${SITE.name}. Guiding engineers and clients to the right system for critical and high-demand buildings.</div></div>`; }
})();

// Vercel Web Analytics (visitors and page views; no cookies). Loads only on the live site, not on local files.
(function(){
  if(!/(^|\.)oenergylab\.com$|\.vercel\.app$/.test(location.hostname)) return;
  window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments);};
  const s=document.createElement('script'); s.defer=true; s.src='/_vercel/insights/script.js'; document.head.appendChild(s);
})();

// Google Analytics (GA4) events on tool pages, live site only:
// tool_run = the visitor changed an input (once per page view); report_export = the visitor downloaded results.
(function(){
  if(!document.querySelector('main.layout')||!/(^|\.)oenergylab\.com$|\.vercel\.app$/.test(location.hostname)) return;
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
