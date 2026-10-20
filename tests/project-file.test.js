import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packProject,unpackProject} from '../web/project-file.js';

test('portable project preserves original video bytes, CSV and project configuration',async()=>{
  const project={version:1,video:{name:'flight.mp4',url:''},csv:{name:'flight.csv',url:''},sync:{videoAnchor:3,dataAnchor:7,rate:.125,missionT0:4}};
  const video=new File([new Uint8Array([0,255,128,32,0,1])],'flight.mp4',{type:'video/mp4'});
  const csv=new File(['time,label\n0,"Flight, α"\n'],'flight.csv',{type:'text/csv'});
  const restored=await unpackProject(packProject(project,{video,csv}));
  assert.deepEqual(restored.project,project);
  assert.deepEqual(await restored.assets.video.arrayBuffer(),await video.arrayBuffer());
  assert.equal(restored.assets.video.name,video.name);
  assert.equal(restored.assets.video.type,video.type);
  assert.equal(await restored.assets.csv.text(),await csv.text());
});
test('legacy JSON and projects without media remain readable',async()=>{
  const project={version:1,layers:[]};
  assert.deepEqual(await unpackProject(new Blob([JSON.stringify(project)])),{project,assets:{}});
  assert.deepEqual(await unpackProject(packProject(project)),{project,assets:{}});
});
test('truncated media and trailing bytes are rejected',async()=>{
  const packed=packProject({video:{name:'flight.mp4'}},{video:new Blob(['video'])});
  await assert.rejects(unpackProject(packed.slice(0,packed.size-1)),/Invalid project asset/);
  await assert.rejects(unpackProject(new Blob([packed,'extra'])),/Unexpected project file data/);
});
