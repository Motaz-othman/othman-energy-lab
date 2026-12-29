// Run with Node 24, after npm run build. CHROME_PATH points at a local Chromium.
// Network requests outside the local build are blocked. No credentials or live data.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {dxf,rect} from '../../tests/bm/dxf-writer.ts';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {once} from 'node:events';
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve('out','.'+decodeURIComponent(path)+(path.endsWith('/')?'index.html':''));
  if(!file.startsWith(resolve('out')+sep))return res.writeHead(403).end();
  try{
    const data=await readFile(file);
    res.writeHead(200,{'Content-Type':{'.js':'application/javascript','.html':'text/html','.css':'text/css','.wasm':'application/wasm'}[extname(file)]||'application/octet-stream'}).end(data);
  }catch{res.writeHead(404).end();}
}).listen(0,'127.0.0.1');
await once(server,'listening');
const root='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
try{
const page=await browser.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',dialog=>dialog.accept());
await page.route('**/*',r=>r.request().url().includes('/api/bm-ai/')?r.fulfill({json:{enabled:false}}):r.request().url().startsWith(root+'/')?r.continue():r.abort());
page.setDefaultTimeout(90000);
const start=async()=>{
 await page.goto(root+'/hvac/building-model/');
 await page.locator('.bm-samples').waitFor();
};
const button=name=>page.getByRole('button',{name,exact:true});
for(const [width,height] of [[1366,768],[1920,1080]]){
 await page.setViewportSize({width,height});
 await start();
 await button('Suite · PDF').click();
 await page.locator('.bm-cal button.bm-primary').click();
 await page.locator('.bm-tree').waitFor();
 assert.equal(await page.locator('.bm-tree .t2').count(),2);
 await page.getByLabel('Find floor or room').fill('MEETING');
 await page.locator('.bm-tree .t2').click();
 await page.getByLabel('Find floor or room').fill('');
 await button('Maximise').click();
 await page.locator('.bm-view.bm-view-max').waitFor();
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>!document.querySelector('.bm-view.bm-view-max'));
 const popup=page.waitForEvent('popup');
 await button('Pop out ↗').click();
 const viewer=await popup;
 await viewer.locator('.bm-plan svg').first().waitFor();
 await viewer.getByRole('tab',{name:'3D model'}).click();
 await viewer.locator('.bm-3d canvas').waitFor();
 await viewer.getByRole('tab',{name:'Drawing'}).click();
 await viewer.locator('.bm-plan svg').first().waitFor();
 await viewer.close();
 await page.locator('.bm-plan svg').first().waitFor();
 await page.getByLabel('Drawing tools').selectOption('delete');
 await button('Delete room').click();
 await page.waitForFunction(()=>document.querySelectorAll('.bm-tree .t2').length===1);
 await button('Undo').click();
 await page.waitForFunction(()=>document.querySelectorAll('.bm-tree .t2').length===2);
 console.log(width,'search, detach, dock, delete and undo passed');
}
await start();
const file = (width,name='Ground.dxf')=>({name,mimeType:'application/octet-stream',
  buffer:Buffer.from(dxf({units:4,rooms:[{pts:rect(0,0,width,5000),label:['101','OFFICE']}]}))});
await page.locator('input[type=file]').setInputFiles(file(6000));
await button('Submit').click();
await page.locator('.bm-tree').waitFor();
for(const accept of [false,true]){
 const chooser=page.waitForEvent('filechooser');
 await page.getByLabel('Replace drawing').selectOption('Ground.dxf');
 await (await chooser).setFiles(file(7000,'Replacement.dxf'));
 await page.locator('.bm-revision').waitFor();
 await button(accept?'Apply revision':'Discard').click();
 await page.locator('.bm-tree').waitFor();
 assert.match(await page.locator('.bm-plan path[data-space] title').first().textContent(),accept?/35.00/:/30.00/);
}
await button('Undo').click();
await page.waitForFunction(()=>document.querySelector('.bm-plan path[data-space] title')?.textContent.includes('30.00'));
console.log('Revision preview, discard, accept and rollback passed');
{
 // AI flow with a scripted local reply (no provider is called): the selected room and recent chat go with the question,
 // the card shows current → proposed, Apply recalculates, Undo on the card restores the previous value
 const ai=await browser.newPage();ai.on('pageerror',e=>errors.push(e.message));ai.on('dialog',d=>d.accept());ai.setDefaultTimeout(90000);await ai.setViewportSize({width:1366,height:768});
 let sent=null;
 await ai.route('**/*',r=>{const u=r.request().url();
  if(u.includes('/api/bm-v1/ai/')){
   if(r.request().method()==='GET')return r.fulfill({json:{enabled:true,tier:'guest',quick:{used:0,limit:10},advanced:{used:0,limit:0},month:{usedPct:0},paused:false,state:'ok',resets:{daily:new Date(Date.now()+3600e3).toISOString(),monthly:new Date(Date.now()+864e5).toISOString()}}});
   sent=JSON.parse(r.request().postData());
   return r.fulfill({json:{ok:true,reply:'Room 101 OFFICE can be set to 3.1 m.',usd:0.0001,model:'scripted',rejected:[],proposals:[{id:'assistant-1',role:'assistant',revision:sent.revision,kind:'set-property',targets:[sent.context.room],evidence:[],change:{clearHeight:3.1},consequential:true,reason:'asked'}]}});
  }
  return u.startsWith(root+'/')?r.continue():r.abort();});
 await ai.goto(root+'/hvac/building-model/');
 await ai.locator('input[type=file]').setInputFiles(file(6000));
 await ai.getByRole('button',{name:'Submit',exact:true}).click();
 await ai.locator('.bm-tree').waitFor();
 await ai.getByLabel('Find floor or room').fill('101');
 await ai.locator('.bm-tree .t2').click();
 if(await ai.locator('.bm-fab').isVisible()) await ai.locator('.bm-fab').click();
 await ai.locator('.bm-compose .bm-consent input').check();
 await ai.locator('.bm-compose textarea').fill('Set the clear height of this room to 3.1 m');
 await ai.keyboard.press('Enter');
 await ai.locator('.bm-props').waitFor();
 assert.ok(sent.context.room&&sent.context.floor,'selection sent');
 assert.ok(sent.context.recent.length>0,'recent chat sent');
 assert.ok(!JSON.stringify(sent).match(/"rings"|"vertices"|\.dxf/),'no geometry or file names sent');
 assert.match(await ai.locator('.bm-prop-chg').textContent(),/clearHeight: .+ → 3\.1/);
 await ai.getByRole('button',{name:/^Apply 1 selected$/}).click();
 await ai.locator('.bm-prop-done button',{hasText:'Undo'}).waitFor();
 await ai.waitForFunction(()=>/3\.10? m|3\.1/.test(document.querySelector('.bm-chat, .bm-msgs')?.textContent||''));
 await ai.locator('.bm-prop-done button',{hasText:'Undo'}).click();
 await ai.locator('.bm-prop-done',{hasText:'Undone'}).waitFor();
 await ai.close();
 console.log('AI context, preview, apply and undo passed');
}
if(process.argv.includes('--large')){
 const rooms=Array.from({length:5000},(_,i)=>{
   const x=(i%100)*4000,y=Math.floor(i/100)*4000;
   return {pts:rect(x,y,x+3900,y+3900),label:[String(i+1000),'OFFICE']};
 });
 const buffer=Buffer.from(dxf({units:4,rooms}));
 await start();
 await page.locator('input[type=file]').setInputFiles({name:'Level 1.dxf',mimeType:'application/octet-stream',buffer});
 const t=performance.now();
 await button('Submit').click();
 await page.locator('.bm-tree').waitFor();
 console.log('5000 rooms, workspace ms',Math.round(performance.now()-t));
 {
   // 3D: time to the first picture and to the whole model drawn (three.js is prefetched while the plan is open)
   await page.waitForTimeout(2000);
   const t3=performance.now();
   await page.getByRole('tab',{name:'3D model'}).click();
   await page.locator('.bm-3d canvas').waitFor();
   const first=Math.round(performance.now()-t3);
   await page.waitForFunction(()=>!document.querySelector('.bm-3d-progress'));
   console.log('5000 rooms, 3D first canvas ms',first,'all drawn ms',Math.round(performance.now()-t3));
   const t4=performance.now();
   await page.getByLabel('Find floor or room').fill('5999');
   await page.locator('.bm-tree .t2').click();
   await page.waitForTimeout(50);
   console.log('5000 rooms, 3D select room ms',Math.round(performance.now()-t4));
   await page.getByLabel('Find floor or room').fill('');
   const shots=process.env.BM_SHOTS;
   if(shots) await page.locator('.bm-3d').screenshot({path:shots+'/3d-5000.png'});
   await page.getByRole('tab',{name:'Drawing'}).click();
   if(shots){
     await page.locator('.bm-plan svg').first().waitFor();
     await page.locator('.bm-plan').screenshot({path:shots+'/plan-5000-fit.png'});
     const box=await page.locator('.bm-plan svg').first().boundingBox();
     await page.mouse.move(box.x+box.width*0.3,box.y+box.height*0.4);
     for(let i=0;i<14;i++){ await page.mouse.wheel(0,-200); await page.waitForTimeout(30); }
     await page.waitForTimeout(300);
     await page.locator('.bm-plan').screenshot({path:shots+'/plan-5000-zoom.png'});
     const lab=await page.locator('.bm-labels text').count();
     console.log('labels shown after zoom-in',lab);
   }
 }
 for(const [width,height] of [[1366,768],[1920,1080]]){
   await page.setViewportSize({width,height});
   const then=performance.now();
   await page.getByLabel('Find floor or room').fill('5999');
   await page.locator('.bm-tree .t2').click();
   await button('← Floor').waitFor();
   console.log(width,'search and open ms',Math.round(performance.now()-then));
   await button('← Floor').click();
   await page.locator('.bm-sheet .srow').first().waitFor();
   const observed=await page.locator('.bm-sbody').first().evaluate(el=>({domRows:el.querySelectorAll('tr.srow').length,overflow:el.scrollWidth-el.clientWidth}));
   console.log(width,JSON.stringify(observed));
   assert.ok(observed.domRows>0&&observed.domRows<=60);
   await page.getByLabel('Find floor or room').fill('');
 }
 {
   // bulk edit: filter, select all shown, set the clear height of every room, recalculate, then undo
   await page.getByLabel('Filter rooms by number or name').fill('OFFICE');
   await page.getByLabel('Select all shown').check();
   await page.getByLabel('Set clear height').fill('3.2');
   const tb=performance.now();
   await page.locator('.bm-bar.bulk button',{hasText:'Apply'}).click();
   await page.waitForFunction(()=>[...document.querySelectorAll('.bm-msg')].some(m=>/Updated 5000 rooms/.test(m.textContent)));
   console.log('5000 rooms, bulk clear height and recalculation ms',Math.round(performance.now()-tb));
   const tu=performance.now();
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   await page.waitForFunction(()=>[...document.querySelectorAll('.bm-msg')].some(m=>/^Undo/.test(m.querySelector('p,div:last-child')?.textContent||m.textContent.replace(/^Model check/,''))));
   console.log('5000 rooms, undo ms',Math.round(performance.now()-tu));
 }
}
assert.deepEqual(errors,[]);
} finally{await browser.close();server.close();}
