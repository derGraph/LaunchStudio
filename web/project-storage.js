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
export async function storeAsset(kind,file) {
  const db=await openDatabase();
  const id=crypto.randomUUID();
  // One slot per asset type bounds disk usage. The ID prevents an older project
  // snapshot from accidentally loading a different replacement file.
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('assets','readwrite');
    tx.objectStore('assets').put({id,file},kind);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
  return {kind,id,name:file.name};
}
export async function loadAsset(reference) {
  if(!reference)return null;
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const request=db.transaction('assets').objectStore('assets').get(reference.kind);
    request.onsuccess=()=>resolve(request.result?.id===reference.id?request.result.file:null);
    request.onerror=()=>reject(request.error);
  });
}
