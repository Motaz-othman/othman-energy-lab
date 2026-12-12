// After the Astro build: remove files that are kept in the repository but not published (README notes).
// Lives outside tools/ because tools/ is not uploaded to Vercel (.vercelignore).
import fs from 'node:fs'; import path from 'node:path';
const OUT = path.resolve('out'); let n = 0;
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f === 'README.md') { fs.unlinkSync(p); n++; } } })(OUT);
console.log(`clean-out: removed ${n} README file(s)`);
