import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderFrames} from '../web/export-pipeline.js';

function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}

test('export renders ahead while preserving upload order and limiting in-flight uploads',async()=>{
  const gate=deferred(),ahead=deferred(),sent=[],progress=[];
  let inFlight=0,maxInFlight=0;
  const run=renderFrames({count:4,
    render:async frame=>{if(frame===1)ahead.resolve();return `frame ${frame}`;},
    send:async(frame,payload)=>{
      sent.push(frame);assert.equal(payload,`frame ${frame}`);
      maxInFlight=Math.max(maxInFlight,++inFlight);
      if(frame===0)await gate.promise;
      inFlight--;
    },progress:count=>progress.push(count),
  });
  await ahead.promise;
  assert.deepEqual(sent,[0]);assert.deepEqual(progress,[]);
  gate.resolve();await run;
  assert.deepEqual(sent,[0,1,2,3]);assert.deepEqual(progress,[1,2,3,4]);
  assert.equal(maxInFlight,1);
});
test('cancelling drains the active upload and does not send the prepared next frame',async()=>{
  let cancelled=false;const sent=[],progress=[];
  await renderFrames({count:4,render:async frame=>frame,cancelled:()=>cancelled,
    send:async frame=>{sent.push(frame);cancelled=true;},progress:count=>progress.push(count)});
  assert.deepEqual(sent,[0]);assert.deepEqual(progress,[1]);
});
test('upload failures stop export without sending later frames',async()=>{
  const sent=[];
  await assert.rejects(renderFrames({count:4,render:async frame=>frame,
    send:async frame=>{sent.push(frame);throw new Error('Encoder failed');}}),/Encoder failed/);
  assert.deepEqual(sent,[0]);
});
test('render failures wait for the active upload before cleanup',async()=>{
  const gate=deferred(),failed=deferred();let finished=false;
  const run=renderFrames({count:3,render:async frame=>{if(frame===1){failed.resolve();throw new Error('Render failed');}return frame;},send:()=>gate.promise});
  const check=assert.rejects(run,/Render failed/).then(()=>finished=true);
  await failed.promise;assert.equal(finished,false);
  gate.resolve();await check;assert.equal(finished,true);
});
