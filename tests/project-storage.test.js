import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProjectStorage,PROJECT_KEY} from '../web/project-storage.js';

function memoryStorage() {
  const values=new Map();let writes=0;
  return {getItem:key=>values.get(key)??null,setItem(key,value){values.set(key,value);writes++;},writes:()=>writes};
}
const project=()=>({version:1,layers:[{id:'metric',type:'metric',x:.2,props:{field:'parameter:missionTime'}}],nodes:[{id:'clock',operation:'add',a:{kind:'parameter',value:'missionTime'},b:{kind:'constant',value:1}}],sync:{videoAnchor:8,dataAnchor:30,rate:.125,missionT0:12},launchHeight:123,timeColumn:'timestamp',timeUnit:'us',browser:{time:42,selected:'metric',assets:{video:{kind:'video',id:'unique-asset',name:'flight.mp4'}},plugins:[]}});

test('a fresh session restores settings, node inputs, sync and imported asset references',()=>{
  const storage=memoryStorage(),first=createProjectStorage(storage);
  assert.equal(first.read(),null);
  const saved=project();assert.equal(first.save(saved),true);
  const restored=createProjectStorage(storage).read();assert.deepEqual(restored,saved);
  saved.layers[0].x=.8;
  assert.equal(restored.layers[0].x,.2);
});
test('unchanged autosaves do not repeatedly write, while nested edits are saved',()=>{
  const storage=memoryStorage(),session=createProjectStorage(storage),saved=project();
  session.save(saved);assert.equal(session.save(saved),false);assert.equal(storage.writes(),1);
  saved.layers[0].props.label='Mission';session.save(saved);
  assert.equal(storage.writes(),2);
  const refreshed=createProjectStorage(storage);refreshed.read();assert.equal(refreshed.save(saved),false);
});
test('a quota failure keeps the previous snapshot and permits a later retry',()=>{
  const storage=memoryStorage(),session=createProjectStorage(storage),saved=project();session.save(saved);
  const write=storage.setItem;storage.setItem=()=>{throw new Error('Quota exceeded');};
  saved.sync.rate=2;assert.throws(()=>session.save(saved),/Quota/);
  assert.equal(createProjectStorage(storage).read().sync.rate,.125);
  storage.setItem=write;assert.equal(session.save(saved),true);
  assert.equal(createProjectStorage(storage).read().sync.rate,2);
});
test('corrupt or inaccessible browser storage is reported without clearing the saved project',()=>{
  const storage=memoryStorage();storage.setItem(PROJECT_KEY,'broken JSON');
  assert.throws(()=>createProjectStorage(storage).read());
  assert.equal(storage.getItem(PROJECT_KEY),'broken JSON');
  assert.throws(()=>createProjectStorage({getItem(){throw new Error('Storage blocked');}}).read(),/Storage blocked/);
});
