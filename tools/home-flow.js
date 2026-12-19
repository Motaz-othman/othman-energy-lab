// Home page 3D airflow preview: converts a precomputed flow example (window.data = {X,Y,Z,heat,lines,racks,units})
// into public/shared/data/home-flow.json, quantised so the browser downloads a fraction of the size.
//   heat:  256 x 256 temperature slice at 1.2 m, one byte per cell as base64: 0 = no data, else round((T-20)*2)+1 (0.5 K steps)
//   lines: streamlines, each a flat integer array [x, y, z in cm, T in 0.1 °C, ...]
// Usage: node tools/home-flow.js <path to flow-data.js>
const fs=require('fs'), path=require('path');
const src=process.argv[2]; if(!src) throw new Error('usage: node tools/home-flow.js <flow-data.js>');
const window={}; new Function('window',fs.readFileSync(src,'utf8'))(window);
const d=window.data;
const heat=Buffer.from(d.heat.map(t=>t?Math.min(255,Math.round((t-20)*2)+1):0));
const lines=d.lines.map(l=>l.flatMap(([x,y,z,t])=>[Math.round(x*100),Math.round(y*100),Math.round(z*100),Math.round(t*10)]));
const out={X:d.X,Y:d.Y,Z:d.Z,heat:heat.toString('base64'),lines,racks:d.racks,units:d.units};
const f=path.join(__dirname,'..','public','shared','data','home-flow.json');
fs.writeFileSync(f,JSON.stringify(out));
console.log(`home-flow.json  ${(fs.statSync(f).size/1024).toFixed(0)} KB (source ${(fs.statSync(src).size/1024).toFixed(0)} KB)`);
