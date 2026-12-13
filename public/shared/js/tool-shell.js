// Tool shell: gives a tool page the Cooling Plant Selector layout (body[data-shell="<run button text>"]).
// - "Input data" bar with Run and Hide inputs above the inputs
// - the input sections (h2.ih) become button tabs in a framed panel
// - the results stay hidden until Run, and hide again after any input change (the tool still calculates live underneath)
(function(){
  const body=document.body, runTxt=body.getAttribute('data-shell'); if(runTxt==null) return;
  const main=document.querySelector('main.layout'), aside=main&&main.querySelector('aside.inputs'), res=main&&main.querySelector('section.results');
  if(!aside||!res) return;
  const RUN=runTxt||'Run simulation', incol=aside.closest('.incol')||aside;
  main.classList.add('stack'); aside.classList.add('shell-in');

  // input data bar
  const bar=document.createElement('div'); bar.className='casebar';
  bar.innerHTML=`<b class="cbtitle">Input data</b><span class="cbact"><button type="button" class="runb">${RUN}</button><button type="button" class="intog" aria-expanded="true">Hide inputs</button></span>`;
  incol.parentNode.insertBefore(bar,incol);
  const runB=bar.querySelector('.runb'), tog=bar.querySelector('.intog');
  const fold=(f)=>{ incol.classList.toggle('folded',f); tog.textContent=f?'Edit inputs':'Hide inputs'; tog.setAttribute('aria-expanded',String(!f)); };
  tog.onclick=()=>fold(!incol.classList.contains('folded'));

  // sections -> tabs
  const heads=[...aside.querySelectorAll(':scope > h2.ih')];
  if(heads.length>1){
    const tabs=document.createElement('div'); tabs.className='itabs'; tabs.setAttribute('role','tablist');
    const panels=heads.map((h,i)=>{ const p=document.createElement('div'); p.className='ipanel'; p.id='ip-'+i; p.setAttribute('role','tabpanel');
      let n=h.nextSibling; const move=[]; while(n&&!(n.nodeType===1&&n.matches('h2.ih'))){ move.push(n); n=n.nextSibling; }
      aside.insertBefore(p,h); p.appendChild(h); move.forEach(x=>p.appendChild(x)); h.style.marginTop='';
      const b=document.createElement('button'); b.type='button'; b.setAttribute('role','tab'); b.setAttribute('aria-controls',p.id);
      b.textContent=[...h.childNodes].filter(x=>x.nodeType===3).map(x=>x.textContent).join('').trim()||h.textContent.trim();
      b.onclick=()=>sel(i); tabs.appendChild(b); return [b,p]; });
    const sel=(k)=>panels.forEach(([b,p],i)=>{ b.setAttribute('aria-selected',String(i===k)); p.hidden=i!==k; });
    aside.insertBefore(tabs,aside.firstChild); sel(0);
  }

  // results gate
  const box=document.createElement('div'); box.className='runbox';
  const msg0='<b>Set the inputs, then run.</b><br>After any change to the inputs, run it again.';
  box.innerHTML=`<p>${msg0}</p><button type="button">${RUN}</button>`;
  res.insertBefore(box,res.firstChild); res.classList.add('pending'); runB.hidden=false;
  const go=()=>{ box.querySelector('p').innerHTML=msg0; res.classList.remove('pending'); runB.hidden=true;
    window.dispatchEvent(new Event('resize')); window.dispatchEvent(new Event('oel:shown'));
    setTimeout(()=>res.scrollIntoView({behavior:'smooth',block:'start'}),30); };
  runB.onclick=go; box.querySelector('button').onclick=go;
  const stale=(e)=>{ if(res.classList.contains('pending')) return; if(e&&e.target&&e.target.closest&&e.target.closest('.itabs')) return;
    res.classList.add('pending'); runB.hidden=false;
    box.querySelector('p').innerHTML='<b>Inputs changed.</b><br>Run again to see the results for the new inputs.'; };
  aside.addEventListener('input',stale); aside.addEventListener('change',stale);
  // mode buttons inside the inputs (e.g. "Compare systems / My own numbers") also change the inputs
  aside.addEventListener('click',(e)=>{ const b=e.target.closest('button'); if(b&&b.closest('.tabs')&&!b.closest('.itabs')) stale(e); });
})();
