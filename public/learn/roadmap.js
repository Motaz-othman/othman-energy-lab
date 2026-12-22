// Learn roadmap: side panel (right), Previous / Next, search, connector lines. The content is in the page; this only adds behaviour.
(function(){
  const $=id=>document.getElementById(id), stage=$('rstage'), svg=$('rlines'), panel=$('rpanel'), back=$('rback');
  const order=window.RM_ORDER||[]; let cur=null;
  const nodeOf=id=>stage.querySelector(`.rn[data-id="${id}"]`);

  function open(id){
    const d=$('d-'+id), n=nodeOf(id); if(!d||!n) return;
    cur=id; history.replaceState(null,'','#step-'+id);
    $('rpb').innerHTML=d.innerHTML; $('rpb').scrollTop=0;
    $('rptag').textContent=n.classList.contains('rstart')?'Starting point':n.classList.contains('rspine')?'Main step':n.classList.contains('ropt')?'Design option':'Design step';
    back.hidden=false; requestAnimationFrame(()=>{ back.classList.add('on'); panel.classList.add('on'); });
    panel.setAttribute('aria-hidden','false'); panel.inert=false; $('rclose').focus({preventScroll:true});
  }
  function close(){
    back.classList.remove('on'); panel.classList.remove('on'); panel.setAttribute('aria-hidden','true'); panel.inert=true;
    setTimeout(()=>{ back.hidden=true; },250);
    if(cur&&nodeOf(cur)) nodeOf(cur).focus({preventScroll:true}); cur=null; history.replaceState(null,'',location.pathname+location.search);
  }
  function step(k){ if(!cur) return; const i=order.indexOf(cur); open(order[(i+k+order.length)%order.length]); }

  stage.addEventListener('click',e=>{ const n=e.target.closest('.rn'); if(n) open(n.dataset.id); });
  $('rclose').onclick=close; back.onclick=close;
  $('rprev').onclick=()=>step(-1); $('rnext').onclick=()=>step(1);
  addEventListener('keydown',e=>{ if(!cur) return; if(e.key==='Escape') close(); if(e.key==='ArrowRight') step(1); if(e.key==='ArrowLeft') step(-1); });

  // search: highlight matching steps, fade the rest
  $('rq').addEventListener('input',e=>{
    const q=e.target.value.trim().toLowerCase();
    stage.querySelectorAll('.rn').forEach(n=>{
      const t=(n.textContent+' '+($('d-'+n.dataset.id)||{}).textContent).toLowerCase(), m=q&&t.includes(q);
      n.classList.toggle('hit',!!m); n.classList.toggle('dim',!!q&&!m);
    });
  });

  // connector lines: the spine top to bottom, and dashed curves from each main step to its branches (wide screens)
  function lines(){
    const sr=stage.getBoundingClientRect(), W=stage.scrollWidth, H=stage.scrollHeight;
    svg.setAttribute('width',W); svg.setAttribute('height',H); svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
    const box=el=>{ const r=el.getBoundingClientRect(); return {l:r.left-sr.left,r:r.right-sr.left,t:r.top-sr.top,b:r.bottom-sr.top,cy:r.top-sr.top+r.height/2,cx:r.left-sr.left+r.width/2}; };
    const els=[...stage.querySelectorAll('.rspine,.rend')], sp=els.map(box); let p='';
    for(let i=0;i<sp.length-1;i++) p+=`<path class="sp${els[i+1].classList.contains('rend')?' cont':''}" d="M${sp[i].cx} ${sp[i].b}V${sp[i+1].t}"/>`;
    stage.querySelectorAll('.rm').forEach(m=>{
      const sn=m.querySelector('.rspine'); if(!sn) return; const s=box(sn);
      m.querySelectorAll('.rleft .rn').forEach(el=>{ const b=box(el), c=(s.l-b.r)*.5; p+=`<path class="br" d="M${s.l} ${s.cy}C${s.l-c} ${s.cy} ${b.r+c} ${b.cy} ${b.r} ${b.cy}"/>`; });
      m.querySelectorAll('.rright .rn').forEach(el=>{ const b=box(el), c=(b.l-s.r)*.5; p+=`<path class="br" d="M${s.r} ${s.cy}C${s.r+c} ${s.cy} ${b.l-c} ${b.cy} ${b.l} ${b.cy}"/>`; });
    });
    svg.innerHTML=p;
  }
  addEventListener('resize',()=>requestAnimationFrame(lines));
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(lines);
  lines();
  // a link to one step: #step-<id> opens its panel
  const h=location.hash.match(/^#step-([\w-]+)$/); if(h) open(h[1]);
})();
