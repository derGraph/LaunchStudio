import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sameAssetBytes,storeAsset,loadAsset} from '../web/project-storage.js';

test('byte comparison checks the whole file in bounded chunks',async()=>{
  const bytes=new Uint8Array(2*1024*1024+7);bytes[bytes.length-1]=4;
  const a=new Blob([bytes]);let maximum=0;
  const wrapped={size:a.size,slice(start,end){maximum=Math.max(maximum,end-start);return a.slice(start,end);}};
  assert.equal(await sameAssetBytes(wrapped,new Blob([bytes])),true);
  bytes[bytes.length-1]=5;
  assert.equal(await sameAssetBytes(wrapped,new Blob([bytes])),false);
  assert.equal(await sameAssetBytes(a,new Blob(['short'])),false);
  assert.ok(maximum<=1024*1024);
});

test('identical imports reuse the slot, replacements overwrite it, and references stay safe',async()=>{
  const slots=new Map();let writes=0;
  const db={transaction(){
    const tx={objectStore(){return {
      get(key){const request={};queueMicrotask(()=>{request.result=slots.get(key);request.onsuccess?.();queueMicrotask(()=>tx.oncomplete?.());});return request;},
      put(value,key){writes++;slots.set(key,value);},
    };}};return tx;
  }};
  const original=globalThis.indexedDB;
  globalThis.indexedDB={open(){const request={};queueMicrotask(()=>{request.result=db;request.onsuccess();});return request;}};
  try{
    const first=await storeAsset('video',new File(['original video'],'flight.mp4',{type:'video/mp4'}));
    const repeat=await storeAsset('video',new File(['original video'],'renamed.mp4',{type:'video/mp4'}));
    assert.equal(first.id,repeat.id);assert.equal(writes,1);
    const restored=await loadAsset(repeat);assert.equal(restored.name,'renamed.mp4');assert.equal(await restored.text(),'original video');
    await storeAsset('csv',new File(['time,value\n0,1'],'flight.csv'));
    await storeAsset('csv',new File(['time,value\n0,1'],'flight.csv'));
    assert.equal(writes,2);assert.equal(slots.size,2);
    const replacement=await storeAsset('video',new File(['changed! video'],'flight.mp4'));
    assert.notEqual(replacement.id,first.id);assert.equal(writes,3);assert.equal(slots.size,2);
    assert.equal(await loadAsset(first),null);
    assert.equal(await (await loadAsset(replacement)).text(),'changed! video');
  }finally{globalThis.indexedDB=original;}
});
