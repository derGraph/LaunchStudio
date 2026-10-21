export const PROJECT_KEY='telemetry-studio.project.v1';

export function createProjectStorage(storage) {
  let previous=null;
  return {
    read(){const text=storage.getItem(PROJECT_KEY);if(text===null)return null;const project=JSON.parse(text);previous=text;return project;},
    save(project){const text=JSON.stringify(project);if(text===previous)return false;storage.setItem(PROJECT_KEY,text);previous=text;return true;},
  };
}

let database;
function openDatabase() {
  if(!database)database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('telemetry-studio',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('assets');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Browser storage is blocked by another editor tab.'));
  });
  return database;
}
// Compare in bounded chunks: large videos never need a whole-file ArrayBuffer.
export async function sameAssetBytes(a,b) {
  if(a.size!==b.size)return false;
  const chunkSize=1024*1024;
  for(let offset=0;offset<a.size;offset+=chunkSize){
    const [left,right]=await Promise.all([a.slice(offset,offset+chunkSize).arrayBuffer(),b.slice(offset,offset+chunkSize).arrayBuffer()]);
    const x=new Uint8Array(left),y=new Uint8Array(right);
    if(x.length!==y.length||x.some((value,index)=>value!==y[index]))return false;
  }
  return true;
}
function readAsset(db,kind){
  return new Promise((resolve,reject)=>{
    const request=db.transaction('assets').objectStore('assets').get(kind);
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
export async function storeAsset(kind,file) {
  if(!['video','csv'].includes(kind))throw new Error('Unknown media type.');
  const db=await openDatabase();
  for(;;){
    const previous=await readAsset(db,kind);
    const same=previous&&await sameAssetBytes(previous.file,file);
    const id=same?previous.id:crypto.randomUUID();
    // Check the slot again atomically, so another tab cannot invalidate the
    // comparison while it is reading a large video. There is still one slot per kind.
    const saved=await new Promise((resolve,reject)=>{
      const tx=db.transaction('assets','readwrite'),store=tx.objectStore('assets');let matches=false;
      const request=store.get(kind);
      request.onsuccess=()=>{
        matches=request.result?.id===previous?.id;
        if(matches&&!same)store.put({id,file},kind);
      };
      tx.oncomplete=()=>resolve(matches);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
    if(saved)return {kind,id,name:file.name,type:file.type};
  }
}
export async function loadAsset(reference) {
  if(!reference)return null;
  const db=await openDatabase(),record=await readAsset(db,reference.kind);
  if(record?.id!==reference.id)return null;
  // Names and MIME types belong to the project reference, not a second blob.
  return new File([record.file],reference.name??record.file.name,{type:reference.type??record.file.type});
}
