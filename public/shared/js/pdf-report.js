// ---------- PDF report writer for the simple calculators (no library; loaded only when a report is requested) ----------
// OEL_PDF.download(spec, fileName) builds an A4 PDF with the standard Helvetica fonts (WinAnsi encoding) and saves it.
// spec: {kicker, title, sub, blocks:[{h, rows:[[label, value], ...]} | {h, list:[...], warn} | {h, text}], foot}; a block with si:true is never converted to US units
// Text is plain (tags are removed, entities decoded); characters outside WinAnsi are replaced (− -> -, → -> ->).
(function(){
  // Helvetica / Helvetica-Bold advance widths (1/1000 em) for WinAnsi codes 32–255
  const WR=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,500,556,750,222,556,333,1000,556,556,333,1000,667,333,1000,750,611,750,750,222,222,333,333,350,556,1000,333,1000,500,333,944,750,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,0,737,552,400,549,333,333,333,576,537,333,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,549,611,556,556,556,556,500,556,500];
  const WB=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,500,556,750,278,556,500,1000,556,556,333,1000,667,333,1000,750,611,750,750,278,278,500,500,350,556,1000,333,1000,556,333,944,750,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,0,737,552,400,549,333,333,333,576,556,333,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,549,611,611,611,611,611,556,611,556];
  const HI='€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
  const SUB={'−':'-','→':'->','←':'<-','≤':'<=','≥':'>=','≈':'~','₂':'2','₃':'3','‑':'-',' ':' ',' ':' ',' ':' ','ρ':'rho','η':'eta','Δ':'d'};
  // unicode text -> WinAnsi byte string
  const enc=s=>{ let o=''; for(const ch of String(s)){ const c=ch.charCodeAt(0);
    if(c>=32&&c<128) o+=ch; else if(c>=160&&c<=255) o+=ch; else { const k=HI.indexOf(ch); if(k>=0&&c>255) o+=String.fromCharCode(128+k); else if(SUB[ch]!=null) o+=SUB[ch]; else if(c===10||c===9) o+=' '; else o+='?'; } } return o; };
  const width=(b,bold,size)=>{ const t=bold?WB:WR; let w=0; for(let i=0;i<b.length;i++){ const c=b.charCodeAt(i); w+=c>=32&&c<=255?t[c-32]:556; } return w*size/1000; };
  const esc=b=>b.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
  const plain=h=>new DOMParser().parseFromString('<!DOCTYPE html><body>'+String(h),'text/html').body.textContent.replace(/\s+/g,' ').trim();   // inert: nothing in the markup runs
  function wrap(b,bold,size,max){
    const out=[]; let line='';
    for(const word of b.split(' ')){
      const t=line?line+' '+word:word;
      if(width(t,bold,size)<=max){ line=t; continue; }
      if(line) out.push(line);
      let w=word; while(width(w,bold,size)>max){ let k=w.length; while(k>1&&width(w.slice(0,k),bold,size)>max) k--; out.push(w.slice(0,k)); w=w.slice(k); }
      line=w;
    }
    if(line||!out.length) out.push(line); return out;
  }
  const RGB=h=>[0,2,4].map(i=>(parseInt(h.slice(i,i+2),16)/255).toFixed(3)).join(' ');
  const C={ink:RGB('0b2539'),ink2:RGB('445e71'),brand:RGB('006262'),warn:RGB('8a5300'),rule:RGB('d5dfe4')};

  function build(spec){
    const PW=595.28, PH=841.89, L=50, R=50, TOP=56, BOT=62, Wd=PW-L-R;
    const pages=[]; let ops=[], y=PH-TOP;
    const text=(b,x,yy,bold,size,col,tc)=>ops.push(`BT /${bold?'F2':'F1'} ${size} Tf ${C[col]} rg ${tc?tc+' Tc ':''}${x.toFixed(2)} ${yy.toFixed(2)} Td (${esc(b)}) Tj ${tc?'0 Tc ':''}ET`);
    const rule=(yy,w,col)=>ops.push(`${C[col]} RG ${w} w ${L} ${yy.toFixed(2)} m ${(L+Wd).toFixed(2)} ${yy.toFixed(2)} l S`);
    const page=()=>{ if(ops.length) pages.push(ops); ops=[]; y=PH-TOP; };
    const room=h=>{ if(y-h<BOT) page(); };
    // header
    text(enc(String(spec.kicker||'').toUpperCase()),L,y,true,8,'brand',0.6); y-=24;
    for(const ln of wrap(enc(spec.title||''),true,20,Wd)){ text(ln,L,y,true,20,'ink'); y-=24; }
    if(spec.sub){ for(const ln of wrap(enc(spec.sub),false,10,Wd)){ text(ln,L,y+4,false,10,'ink2'); y-=14; } }
    y-=2; rule(y,1.2,'ink'); y-=8;
    const KW=Math.round(Wd*0.42), VX=L+KW+10, VW=Wd-KW-10, FS=9.5, LH=13;
    for(const bl of (spec.blocks||[]).filter(b=>!(b.list&&!b.list.length&&!b.rows&&!b.text))){
      if(bl.h){ room(40); y-=16; text(enc(bl.h.toUpperCase()),L,y,true,9,'brand',0.5); y-=10; }
      if(bl.rows) for(const [k,v] of bl.rows){
        const kl=wrap(enc(plain(k)),false,FS,KW), vl=wrap(enc(plain(v)),bl.bold!==false,FS,VW), h=Math.max(kl.length,vl.length)*LH+6;
        room(h); let yy=y-LH+2;
        kl.forEach((ln,i)=>text(ln,L,yy-i*LH,false,FS,'ink2')); vl.forEach((ln,i)=>text(ln,VX,yy-i*LH,bl.bold!==false,FS,'ink'));
        y-=h; rule(y+2,0.6,'rule');
      }
      if(bl.list) for(const it of bl.list){
        const ls=wrap(enc(plain(it)),false,FS,Wd-14), h=ls.length*LH+4; room(h); let yy=y-LH+2;
        text('\u0095',L+2,yy,true,FS,bl.warn?'warn':'brand');
        ls.forEach((ln,i)=>text(ln,L+14,yy-i*LH,false,FS,bl.warn?'warn':'ink')); y-=h;
      }
      if(bl.text){ const ls=wrap(enc(plain(bl.text)),false,FS,Wd); room(ls.length*LH+4); ls.forEach((ln,i)=>text(ln,L,y-LH+2-i*LH,false,FS,'ink')); y-=ls.length*LH+4; }
    }
    if(spec.foot){ const ls=wrap(enc(plain(spec.foot)),false,8.5,Wd); room(ls.length*12+16); y-=14; ls.forEach((ln,i)=>text(ln,L,y-i*12,false,8.5,'ink2')); }
    pages.push(ops);
    // footer on every page
    const N=pages.length, brand=enc('Othman Energy Lab · oenergylab.com');
    pages.forEach((p,i)=>{ const pg=enc(`Page ${i+1} of ${N}`);
      p.push(`${C.rule} RG 0.6 w ${L} 46 m ${(L+Wd).toFixed(2)} 46 l S`);
      p.push(`BT /F1 8 Tf ${C.ink2} rg ${L} 34 Td (${esc(brand)}) Tj ET`);
      p.push(`BT /F1 8 Tf ${C.ink2} rg ${(L+Wd-width(pg,false,8)).toFixed(2)} 34 Td (${esc(pg)}) Tj ET`); });
    // objects: 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, 5 info, then a page and its content per page
    const obj=[], kids=pages.map((_,i)=>`${6+2*i} 0 R`).join(' ');
    const now=new Date(), z=n=>String(n).padStart(2,'0'), date=`D:${now.getUTCFullYear()}${z(now.getUTCMonth()+1)}${z(now.getUTCDate())}${z(now.getUTCHours())}${z(now.getUTCMinutes())}${z(now.getUTCSeconds())}Z`;
    obj[1]='<< /Type /Catalog /Pages 2 0 R >>';
    obj[2]=`<< /Type /Pages /Kids [${kids}] /Count ${N} >>`;
    obj[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    obj[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    obj[5]=`<< /Title (${esc(enc(spec.docTitle||spec.title||'Report'))}) /Author (Othman Energy Lab) /Producer (Othman Energy Lab) /CreationDate (${date}) >>`;
    pages.forEach((p,i)=>{ const s=p.join('\n');
      obj[6+2*i]=`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7+2*i} 0 R >>`;
      obj[7+2*i]=`<< /Length ${s.length} >>\nstream\n${s}\nendstream`; });
    let out='%PDF-1.4\n%âãÏÓ\n'; const off=[];
    for(let i=1;i<obj.length;i++){ off[i]=out.length; out+=`${i} 0 obj\n${obj[i]}\nendobj\n`; }
    const xref=out.length;
    out+=`xref\n0 ${obj.length}\n0000000000 65535 f \n`+off.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
    out+=`trailer\n<< /Size ${obj.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes=new Uint8Array(out.length); for(let i=0;i<out.length;i++) bytes[i]=out.charCodeAt(i)&255;
    return new Blob([bytes],{type:'application/pdf'});
  }
  // US units (shared/js/units.js): every "number unit" in the values and lists is converted, as on the page
  function units(spec){
    if(!(window.UNITS&&UNITS.sys==='us')) return spec;
    const u=s=>UNITS.text(plain(s));
    return {...spec,sub:spec.sub&&u(spec.sub),blocks:(spec.blocks||[]).map(b=>b.si?b:({...b,rows:b.rows&&b.rows.map(([k,v])=>[k,u(v)]),list:b.list&&b.list.map(u),text:b.text&&u(b.text)}))};
  }
  function download(spec,name){
    const url=URL.createObjectURL(build(units(spec))), a=document.createElement('a');
    a.href=url; a.download=name; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  window.OEL_PDF={build,download,plain,units};
})();
