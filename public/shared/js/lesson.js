// Lesson layout 2 (roadmap lessons, <body class="lv2">): main menu on phones, current section in the contents menu,
// and the figure viewer (zoom, pan, full screen, keyboard). Loaded after site.js, which builds the site header.
(function(){
  const art=document.querySelector('.art.lv'); if(!art) return;

  // ---------- main menu on phones: the header links fold into one button ----------
  const bar=document.querySelector('header.sitebar'), nav=bar&&bar.querySelector('.topnav'), inner=bar&&bar.querySelector('.sitebar-in');
  if(nav&&inner){
    nav.id='topnav';
    const b=document.createElement('button');
    b.type='button'; b.className='lmenu'; b.setAttribute('aria-controls','topnav'); b.setAttribute('aria-expanded','false');
    b.innerHTML='<span aria-hidden="true">☰</span> Menu'; inner.appendChild(b);
    const set=o=>{ bar.classList.toggle('menu-open',o); b.setAttribute('aria-expanded',String(o)); b.firstChild.textContent=o?'✕':'☰'; };
    b.addEventListener('click',()=>set(!bar.classList.contains('menu-open')));
    document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&bar.classList.contains('menu-open')){ set(false); b.focus(); } });
    document.addEventListener('click',e=>{ if(!bar.contains(e.target)) set(false); });
    matchMedia('(min-width:761px)').addEventListener('change',()=>set(false));
  }

  // ---------- contents menu: mark the section being read ----------
  const heads=[...art.querySelectorAll('h2[id],h3#references')];
  const links=[...document.querySelectorAll('.lmtoc a[href^="#"]')];
  const cur=document.querySelector('.lmtoc .cur'), det=document.querySelector('.lmtoc');
  let active;
  const spy=()=>{
    const line=Math.min(innerHeight*0.3,260); let a=null;
    for(const h of heads){ if(h.getBoundingClientRect().top<=line) a=h; else break; }
    if(innerHeight+scrollY>=document.documentElement.scrollHeight-4) a=heads[heads.length-1];
    if(a===active) return; active=a;
    const id=a?a.id:'';
    links.forEach(l=>{ if(id&&l.getAttribute('href')==='#'+id) l.setAttribute('aria-current','location'); else l.removeAttribute('aria-current'); });
    if(cur) cur.textContent=a?a.textContent.trim():'';
  };
  let tick=false;
  addEventListener('scroll',()=>{ if(!tick){ tick=true; requestAnimationFrame(()=>{ tick=false; spy(); }); } },{passive:true});
  addEventListener('resize',spy); spy();
  if(det){ det.addEventListener('click',e=>{ if(e.target.closest('a')) det.open=false; });
    document.addEventListener('click',e=>{ if(det.open&&!det.contains(e.target)) det.open=false; }); }
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&det&&det.open){ det.open=false; det.querySelector('summary').focus(); } });

  // ---------- tables and equations that scroll sideways on small screens: reachable by keyboard ----------
  const scrollers=[...art.querySelectorAll('.tw,.eq')];
  const tag=()=>scrollers.forEach(el=>{ const s=el.scrollWidth>el.clientWidth+1;
    if(s&&!el.hasAttribute('tabindex')){ el.tabIndex=0; if(!el.getAttribute('role')) el.setAttribute('role','region'); if(!el.hasAttribute('aria-label')){ const th=el.querySelector('th'), cap=el.previousElementSibling, no=el.querySelector('.no'); el.setAttribute('aria-label',no?'Equation '+no.textContent:'Table: '+(th?th.textContent:cap&&cap.classList.contains('tcap')?cap.textContent:'data')); } }
    else if(!s&&el.hasAttribute('tabindex')){ el.removeAttribute('tabindex'); if(el.getAttribute('role')==='region'){ el.removeAttribute('role'); el.removeAttribute('aria-label'); } } });
  tag(); addEventListener('resize',tag);

  // ---------- figure viewer ----------
  const figs=[...art.querySelectorAll('.lfig>a')]; if(!figs.length||typeof HTMLDialogElement!=='function') return;
  const dlg=document.createElement('dialog');
  dlg.className='lview'; dlg.setAttribute('aria-labelledby','lv-t');
  dlg.innerHTML='<div class="vb"><p class="vt" id="lv-t"></p>'+
    '<button type="button" data-a="out" aria-label="Zoom out">−</button><span class="vz" aria-live="polite">100%</span>'+
    '<button type="button" data-a="in" aria-label="Zoom in">+</button><button type="button" data-a="fit" aria-label="Fit to screen">Fit</button>'+
    '<button type="button" data-a="fs" aria-label="Full screen" aria-pressed="false">⛶</button>'+
    '<button type="button" class="vc" data-a="close" autofocus>Close ✕</button></div>'+
    '<div class="vs"><img alt="" draggable="false"></div>'+
    '<p class="vk"><span class="kb">Scroll or + / − to zoom · drag or arrow keys to pan · 0 fits · Esc closes</span><span class="tc">Pinch to zoom · drag to pan · double-tap to zoom</span></p>';
  document.body.appendChild(dlg);
  const stage=dlg.querySelector('.vs'), img=stage.querySelector('img'), zl=dlg.querySelector('.vz'), tt=dlg.querySelector('.vt'), fsb=dlg.querySelector('[data-a=fs]');
  if(!dlg.requestFullscreen) fsb.hidden=true;
  const S={s:1,x:0,y:0,w:900,h:300,f:1}, MAX=8;
  let opener=null, sy=0;
  const box=()=>stage.getBoundingClientRect();
  const clamp=()=>{
    const r=box(), dw=S.w*S.f*S.s, dh=S.h*S.f*S.s;
    S.x=dw<=r.width?(r.width-dw)/2:Math.min(0,Math.max(r.width-dw,S.x));
    S.y=dh<=r.height?(r.height-dh)/2:Math.min(0,Math.max(r.height-dh,S.y));
  };
  const draw=()=>{ clamp(); img.style.width=S.w*S.f*S.s+'px'; img.style.height=S.h*S.f*S.s+'px'; img.style.transform=`translate(${S.x}px,${S.y}px)`; zl.textContent=Math.round(S.s*100)+'%'; };
  const fit=()=>{ const r=box(), pad=r.width<600?8:28; S.f=Math.min((r.width-2*pad)/S.w,(r.height-2*pad)/S.h); S.s=1; S.x=S.y=0; draw(); };
  const zoomAt=(k,cx,cy)=>{
    const r=box(); if(cx==null){ cx=r.width/2; cy=r.height/2; }
    const s=Math.min(MAX,Math.max(1,S.s*k)), q=s/S.s; if(q===1) return;
    S.x=cx-(cx-S.x)*q; S.y=cy-(cy-S.y)*q; S.s=s; draw();
  };
  function open(a){
    opener=a; sy=scrollY;
    const fi=a.querySelector('img');
    S.w=+fi.getAttribute('width')||900; S.h=+fi.getAttribute('height')||300;
    const cap=a.parentElement.querySelector('figcaption');
    tt.innerHTML=cap?(cap.querySelector('.ct')||cap.querySelector('span')||cap).innerHTML:''; img.alt=fi.alt||'';
    tt.querySelectorAll('a').forEach(x=>x.replaceWith(x.textContent));
    img.src=a.href;
    document.documentElement.classList.add('lv-lock');
    dlg.showModal();
    requestAnimationFrame(()=>{ fit(); const r=box(); if(r.width<600){ const k=Math.min(2.2,(r.height-16)/(S.h*S.f)); if(k>1) zoomAt(k); } });
  }
  figs.forEach(a=>{
    const cap=a.parentElement.querySelector('figcaption b'), n=cap?cap.textContent.trim():'figure';
    a.setAttribute('aria-label','Enlarge '+n);
    const z=a.parentElement.querySelector('.zbtn');   // the caption link (in the page, works without script)
    if(z){ z.setAttribute('aria-label','Enlarge '+n); z.addEventListener('click',e=>{ if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey) return; e.preventDefault(); open(a); }); }
  });
  figs.forEach(a=>a.addEventListener('click',e=>{ if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey) return; e.preventDefault(); open(a); }));
  dlg.addEventListener('close',()=>{
    if(document.fullscreenElement) document.exitFullscreen().catch(()=>{});
    document.documentElement.classList.remove('lv-lock');
    scrollTo(0,sy);
    if(opener) opener.focus({preventScroll:true});
  });
  dlg.addEventListener('click',e=>{
    const b=e.target.closest('button[data-a]'); if(!b) return; const a=b.dataset.a;
    if(a==='in') zoomAt(1.5); else if(a==='out') zoomAt(1/1.5); else if(a==='fit') fit();
    else if(a==='close') dlg.close();
    else if(a==='fs'){ if(document.fullscreenElement) document.exitFullscreen(); else dlg.requestFullscreen().catch(()=>{}); }
  });
  document.addEventListener('fullscreenchange',()=>{ fsb.setAttribute('aria-pressed',String(!!document.fullscreenElement)); if(dlg.open) setTimeout(fit,60); });
  addEventListener('resize',()=>{ if(dlg.open){ const s=S.s; fit(); if(s>1) zoomAt(s); } });
  dlg.addEventListener('keydown',e=>{
    if(e.target.tagName==='BUTTON'&&(e.key==='Enter'||e.key===' ')) return;
    const k=e.key, step=80;
    if(k==='+'||k==='=') zoomAt(1.5); else if(k==='-'||k==='_') zoomAt(1/1.5); else if(k==='0') fit();
    else if(k==='ArrowLeft'){ S.x+=step; draw(); } else if(k==='ArrowRight'){ S.x-=step; draw(); }
    else if(k==='ArrowUp'){ S.y+=step; draw(); } else if(k==='ArrowDown'){ S.y-=step; draw(); }
    else if((k==='f'||k==='F')&&!fsb.hidden){ fsb.click(); }
    else return;
    e.preventDefault();
  });
  stage.addEventListener('wheel',e=>{ e.preventDefault(); const r=box(); zoomAt(Math.exp(-e.deltaY*(e.deltaMode?0.05:0.0016)),e.clientX-r.left,e.clientY-r.top); },{passive:false});
  // drag to pan; two fingers pinch to zoom; double click or double tap toggles 1× / 2.5×
  const P=new Map(); let last=null, pinch=null, tap=0;
  stage.addEventListener('pointerdown',e=>{
    stage.setPointerCapture(e.pointerId); P.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(P.size===1){ last={x:e.clientX,y:e.clientY}; stage.classList.add('drag');
      const t=Date.now(); if(e.pointerType!=='mouse'&&t-tap<300){ const r=box(); if(S.s>1) fit(); else zoomAt(2.5,e.clientX-r.left,e.clientY-r.top); tap=0; } else tap=t; }
    if(P.size===2){ const [a,b]=[...P.values()]; pinch={d:Math.hypot(a.x-b.x,a.y-b.y)}; last=null; }
  });
  stage.addEventListener('pointermove',e=>{
    if(!P.has(e.pointerId)) return; P.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(P.size===2&&pinch){ const [a,b]=[...P.values()], d=Math.hypot(a.x-b.x,a.y-b.y), r=box();
      zoomAt(d/pinch.d,(a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top); pinch.d=d; }
    else if(last){ S.x+=e.clientX-last.x; S.y+=e.clientY-last.y; last={x:e.clientX,y:e.clientY}; draw(); }
  });
  const up=e=>{ P.delete(e.pointerId); if(P.size<2) pinch=null; if(!P.size){ last=null; stage.classList.remove('drag'); } else { const [p]=[...P.values()]; last={x:p.x,y:p.y}; } };
  stage.addEventListener('pointerup',up); stage.addEventListener('pointercancel',up);
  stage.addEventListener('dblclick',e=>{ const r=box(); if(S.s>1) fit(); else zoomAt(2.5,e.clientX-r.left,e.clientY-r.top); });
})();
