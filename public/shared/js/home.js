// Home page: showcase of the platform areas, fact counters, results by city (precomputed with the Cooling Plant Selector), scroll reveal, article rail
(function(){
  var RM=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $=function(id){return document.getElementById(id);};
  var nf=function(v,d){return (+v).toLocaleString('en-US',{minimumFractionDigits:d||0,maximumFractionDigits:d||0});};
  var io=function(cb,opt){ if(!('IntersectionObserver' in window)) return {observe:function(e){cb(e);}}; return new IntersectionObserver(function(es,o){ es.forEach(function(x){ if(x.isIntersecting){ o.unobserve(x.target); cb(x.target); } }); },opt||{threshold:.15}); };

  // ---- showcase: four platform areas; the plant video plays to its end, the others hold 7 s; pauses off screen and on request ----
  var sx=document.getElementById('showcase');
  if(sx){
    var tabs=[].slice.call(sx.querySelectorAll('[role=tab]')), panes=[].slice.call(sx.querySelectorAll('.sx-pane')), caps=[].slice.call(sx.querySelectorAll('.sx-c'));
    var v=sx.querySelector('video'), pp=sx.querySelector('.hx-pp'), prog=sx.querySelector('.sx-prog');
    var cur=0, timer=null, paused=RM, vis=false, HOLD=7000;
    var vplay=function(){ if(!v) return; var p=v.play(); if(p&&p.catch) p.catch(function(){}); };
    var bar=function(ms){ if(!prog) return; prog.classList.remove('run'); prog.style.width='0'; if(paused||!vis) return; prog.style.setProperty('--d',ms+'ms'); prog.offsetWidth; prog.classList.add('run'); };
    var next=function(){ go((cur+1)%tabs.length); };
    function arm(){ clearTimeout(timer); timer=null; if(paused||!vis){ if(v) v.pause(); bar(0); return; }
      if(cur===0&&v){ vplay(); bar(((v.duration||16.4)*1000)|0); }
      else { if(v) v.pause(); bar(HOLD); timer=setTimeout(next,HOLD); } }
    function go(i){ cur=i; if(i===0&&v) try{ v.currentTime=0; }catch(e){}
      tabs.forEach(function(t,k){ t.setAttribute('aria-selected',String(k===i)); t.tabIndex=k===i?0:-1; });
      panes.forEach(function(p,k){ p.classList.toggle('on',k===i); }); caps.forEach(function(c,k){ c.classList.toggle('on',k===i); });
      arm(); }
    if(v){ v.removeAttribute('loop'); v.addEventListener('ended',function(){ if(cur===0&&!paused) next(); }); }
    var setPP=function(){ if(pp){ pp.textContent=paused?'Play':'Pause'; pp.setAttribute('aria-label',paused?'Play':'Pause'); } };
    if(pp) pp.onclick=function(){ paused=!paused; setPP(); arm(); };
    tabs.forEach(function(t,k){ t.onclick=function(){ go(k); };
      t.onkeydown=function(e){ var d={ArrowRight:1,ArrowLeft:-1}[e.key]; if(!d) return; var n=(k+d+tabs.length)%tabs.length; go(n); tabs[n].focus(); }; });
    setPP();
    if('IntersectionObserver' in window) new IntersectionObserver(function(es){ es.forEach(function(x){ vis=x.isIntersecting; arm(); }); },{threshold:.3}).observe(sx);
    else { vis=true; arm(); }
  }

  // ---- fact bar: count up once when visible ----
  var cnt=io(function(el){
    var n=+el.getAttribute('data-n'); if(RM||!n){ el.textContent=nf(n); return; }
    var t0=performance.now(), D=1200;
    (function f(t){ var k=Math.min(1,(t-t0)/D), e=1-Math.pow(1-k,3); el.textContent=nf(Math.round(n*e)); if(k<1) requestAnimationFrame(f); })(t0);
  },{threshold:.6});
  document.querySelectorAll('.facts b[data-n]').forEach(function(b){ if(!RM) b.textContent='0'; cnt.observe(b); });

  // ---- results by city ----
  var sel=$('cxCity');
  if(sel){
    fetch('shared/data/home-cities.json').then(function(r){return r.json();}).then(function(D){
      var name={}; D.plants.forEach(function(p){ name[p.id]=p.name; });
      var full={acc:'Air-cooled chillers',accfc:'Air-cooled chillers + free-cooling dry coolers',adia:'Water-cooled chillers + adiabatic coolers + free cooling',wcc:'Water-cooled chillers + cooling towers + free cooling',hyb:'Water-cooled chillers + hybrid dry coolers and towers + free cooling',wcdc:'Water-cooled chillers + dry coolers',acad:'Air-cooled chillers + adiabatic pre-cooling'};
      sel.innerHTML=''; var groups=[]; D.cities.forEach(function(c){ if(groups.indexOf(c.g)<0) groups.push(c.g); });
      groups.forEach(function(g){ var og=document.createElement('optgroup'); og.label=g;
        D.cities.filter(function(c){return c.g===g;}).forEach(function(c){ var o=document.createElement('option'); o.value=c.id; o.textContent=c.name; og.appendChild(o); }); sel.appendChild(og); });
      // one bar row per plant, kept and re-ordered so the bars glide between cities
      var ol=$('cxBars'), rows={}; ol.innerHTML='';   // the HTML carries Dubai for readers without scripts
      D.plants.forEach(function(p){ var li=document.createElement('li'); li.innerHTML='<span class="nm"></span><span class="tr"><span class="fl"></span></span><span class="v"></span>'; li.querySelector('.nm').textContent=p.name; ol.appendChild(li); rows[p.id]=li; });
      var maxE=0; D.cities.forEach(function(c){ D.plants.forEach(function(p){ maxE=Math.max(maxE,c.r[p.id].E); }); });
      var tween=function(el,to,d){ var from=parseFloat((el.textContent||'0').replace(/,/g,''))||0; if(RM||isNaN(from)){ el.textContent=nf(to,d); return; }
        var t0=performance.now(); (function f(t){ var k=Math.min(1,(t-t0)/600), e=1-Math.pow(1-k,3); el.textContent=nf(from+(to-from)*e,d); if(k<1) requestAnimationFrame(f); })(t0); };
      function show(id){
        var c=D.cities.filter(function(x){return x.id===id;})[0]; if(!c) return; sel.value=id;
        document.querySelectorAll('#cxChips button').forEach(function(b){ b.setAttribute('aria-selected',b.dataset.id===id?'true':'false'); });
        var b=c.r[c.best];
        $('cxBest').textContent=full[c.best]||name[c.best];
        tween($('cxE'),b.E/1000,1); tween($('cxP'),b.ppue,3); tween($('cxW'),b.W/1000,0); tween($('cxS'),b.save,0); tween($('cxMax'),c.max,1);
        $('cxGo').href='data-centers/cooling-plant/index.html?city='+encodeURIComponent(c.id);
        // order by electricity; FLIP so rows slide to their new place
        var ids=D.plants.map(function(p){return p.id;}).sort(function(a,z){return c.r[a].E-c.r[z].E;});
        var first={}; ids.forEach(function(k){ first[k]=rows[k].getBoundingClientRect().top; });
        ids.forEach(function(k){ var li=rows[k], r=c.r[k]; ol.appendChild(li);
          li.className=(k===c.best?'top':'')+(k==='acc'?' base':'');
          li.querySelector('.fl').style.width=(r.E/maxE*100).toFixed(1)+'%';
          li.querySelector('.v').textContent=nf(r.E/1000,1);
          li.title=(r.x?r.x+' · ':'')+'pPUE '+r.ppue.toFixed(3)+' · water '+nf(r.W/1000)+' k m³/yr · '+nf(r.co2)+' t CO₂/yr'; });
        if(!RM) ids.forEach(function(k){ var li=rows[k], dy=first[k]-li.getBoundingClientRect().top; if(!dy) return;
          li.style.transition='none'; li.style.transform='translateY('+dy+'px)'; li.offsetHeight; li.style.transition=''; li.style.transform=''; });
      }
      // a short tour of contrasting climates until the visitor picks a city
      var tour=['dubai','riyadh','phoenix','singapore','mumbai','frankfurt','london','stockholm'].filter(function(id){return D.cities.some(function(c){return c.id===id;});});
      var chips=document.getElementById('cxChips');
      if(chips) tour.forEach(function(id){ var c=D.cities.filter(function(x){return x.id===id;})[0]; var b=document.createElement('button'); b.type='button'; b.setAttribute('role','tab'); b.dataset.id=id; b.textContent=c.name.split(',')[0]; b.onclick=function(){ stop(); show(id); }; chips.appendChild(b); });
      var ti=0, timer=null, prog=$('cxProg'), body=document.querySelector('.cx-body');
      var stop=function(){ clearInterval(timer); timer=null; if(prog){ prog.classList.remove('run'); prog.style.width='0'; } };
      var bar=function(){ if(!prog) return; prog.classList.remove('run'); prog.offsetWidth; prog.classList.add('run'); };
      var start=function(){ if(RM||timer) return; bar(); timer=setInterval(function(){ ti=(ti+1)%tour.length; show(tour[ti]); bar(); },6000); };
      sel.addEventListener('change',function(){ stop(); show(sel.value); });
      ['pointerdown','focusin'].forEach(function(ev){ body.addEventListener(ev,stop); });
      show(tour[0]||D.cities[0].id);
      io(function(){ start(); },{threshold:.4}).observe(body);
    }).catch(function(){ var s=document.getElementById('cities'); if(s) s.hidden=true; });
  }

  // ---- scroll reveal ----
  if(!RM&&'IntersectionObserver' in window){
    document.documentElement.classList.add('rv-on');
    var rv=io(function(el){ el.classList.add('in'); },{threshold:.08,rootMargin:'0px 0px -40px 0px'});
    document.querySelectorAll('.rv').forEach(function(el){ rv.observe(el); });
  }

  // ---- article rail ----
  document.querySelectorAll('.rail').forEach(function(rl){ var g=rl.querySelector('.agrid'), p=rl.querySelector('.prev'), n=rl.querySelector('.next'); if(!g) return;
    var upd=function(){ p.hidden=g.scrollLeft<8; n.hidden=g.scrollLeft+g.clientWidth>=g.scrollWidth-8; };
    var step=function(d){ var c=g.querySelector('a'); g.scrollBy({left:d*(c?c.offsetWidth+16:300),behavior:'smooth'}); };
    p.onclick=function(){step(-1);}; n.onclick=function(){step(1);}; g.addEventListener('scroll',upd,{passive:true}); addEventListener('resize',upd); upd(); });
})();
