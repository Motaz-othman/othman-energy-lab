// After the Astro build: remove files that are kept in the repository but not published (README notes)
const fs=require('fs'), path=require('path');
const OUT=path.join(__dirname,'..','out'); let n=0;
(function walk(d){ for(const f of fs.readdirSync(d)){ const p=path.join(d,f); if(fs.statSync(p).isDirectory()) walk(p); else if(f==='README.md'){ fs.unlinkSync(p); n++; } } })(OUT);
console.log(`clean-out: removed ${n} README file(s)`);
