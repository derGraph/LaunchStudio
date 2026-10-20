import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHistory} from '../web/history.js';
test('undo and redo preserve independent snapshots and branch after a new edit',()=>{
  const h=createHistory(),state={x:0};h.reset(state);state.x=1;h.record(state);state.x=2;h.record(state);
  assert.deepEqual(h.undo(),{x:1});assert.deepEqual(h.redo(),{x:2});h.undo();h.record({x:3});assert.equal(h.redo(),null);assert.deepEqual(h.undo(),{x:1});
});
test('continuous input coalesces and reset removes old project history',()=>{
  const h=createHistory();h.reset({x:0});h.record({x:1},'input');h.record({x:2},'input');h.endGroup();
  h.record({x:3},'input');assert.deepEqual(h.undo(),{x:2});assert.deepEqual(h.undo(),{x:0});
  h.reset({x:9});assert.equal(h.undo(),null);assert.equal(h.redo(),null);
});
test('history is bounded and unchanged snapshots add no steps',()=>{
  const h=createHistory(2);h.reset(0);h.record(1);h.record(1);h.record(2);h.record(3);
  assert.equal(h.undo(),2);assert.equal(h.undo(),1);assert.equal(h.undo(),null);
});
