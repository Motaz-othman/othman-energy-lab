// file limits for browser-local reading. DXF is read line by line from the bytes (tested to 520 MB); a DWG is converted by
// LibreDWG (WebAssembly, at most 4 GB of memory), which needs about 85 times the DWG size, so a DWG is limited separately
export const FILE_LIMIT_BYTES = 500e6;
export const DWG_LIMIT_BYTES = 40e6;
export const MAX_FILES = 20;
