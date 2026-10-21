import {test} from 'node:test';
import assert from 'node:assert/strict';
import {overlayActive,validateTiming,trimTiming} from '../web/overlay-timing.js';
import {packProject,unpackProject} from '../web/project-file.js';
test('old overlays remain visible and timed overlays include start but exclude end',()=>{
  assert.equal(overlayActive({visible:true},500),true);
  const layer={visible:true,startTime:2,endTime:4};
  for(const [time,expected] of [[1.99,false],[2,true],[3.99,true],[4,false]])assert.equal(overlayActive(layer,time),expected);
  assert.equal(overlayActive({...layer,visible:false},3),false);
});
test('invalid timing is rejected and trim handles cannot cross or leave video bounds',()=>{
  for(const layer of [{startTime:-1},{startTime:NaN},{startTime:2,endTime:2},{endTime:Infinity}])assert.throws(()=>validateTiming(layer));
  assert.deepEqual(trimTiming({startTime:2,endTime:4},'start',9,10),{startTime:3.99,endTime:4});
  assert.deepEqual(trimTiming({startTime:2},'end',-4,10),{startTime:2,endTime:2.01});
  assert.deepEqual(trimTiming({},'start',-1,10),{startTime:0,endTime:null});
});
test('timing survives portable project round trip and works on export frame times',async()=>{
  const layer={visible:true,startTime:1,endTime:2};
  const {project}=await unpackProject(packProject({layers:[layer]}));
  assert.deepEqual(project.layers[0],layer);
  const frames=Array.from({length:90},(_,frame)=>frame/30).filter(time=>overlayActive(project.layers[0],time));
  assert.equal(frames.length,30);assert.equal(frames[0],1);assert.equal(frames.at(-1),59/30);
});
