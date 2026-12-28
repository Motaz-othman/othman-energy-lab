// file limits for browser-local reading. DXF is read line by line from the bytes (tested to 520 MB); a DWG is converted by
// LibreDWG (WebAssembly, at most 4 GB of memory), which needs about 85 times the DWG size, so a DWG is limited separately
export const FILE_LIMIT_BYTES = 500e6;
export const DWG_LIMIT_BYTES = 40e6;
export const MAX_FILES = 20;
export const IMPORT_HINT = `Up to ${MAX_FILES} files and ${FILE_LIMIT_BYTES/1e6} MB combined. DWG up to ${DWG_LIMIT_BYTES/1e6} MB each. Larger DWG drawings can be saved as DXF.`;
export function checkBatch(files:{name:string;size:number}[]){
  if(!files.length || files.length>MAX_FILES) throw Error('Select a smaller batch. '+IMPORT_HINT);
  if(new Set(files.map(f=>f.name.toLowerCase())).size!==files.length) throw Error('Rename duplicate files before importing so each floor has a unique source.');
  if(files.reduce((s,f)=>s+f.size,0)>FILE_LIMIT_BYTES) throw Error('Split the drawings into smaller groups. '+IMPORT_HINT);
}
export function checkMemory(name:string,bytes:number,heap?:{usedJSHeapSize:number;jsHeapSizeLimit:number}){
  const factor=/\.dwg$/i.test(name)?85:/\.(gbxml|xml)$/i.test(name)?8:/\.ifc$/i.test(name)?6:2;
  const limit=Math.min(2e9,heap?.jsHeapSizeLimit||Infinity);
  if(bytes*factor+(heap?.usedJSHeapSize||0)>limit)
    throw Error(name+' may exceed safe working memory. '+(/\.dwg$/i.test(name)?'Save as DXF and retry.':'Split the drawing by floor and retry.'));
}
