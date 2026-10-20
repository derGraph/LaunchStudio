import {test} from 'node:test';
import assert from 'node:assert/strict';
import {snapOverlay} from '../web/guides.js';
const layer={id:'a',x:0,y:0,w:.2,h:.1,visible:true},viewport={width:1000,height:500};
test('centers snap with visible lines and remain sticky until release threshold',()=>{
  const snapped=snapOverlay(layer,{x:.407,y:.447},[],viewport);
  assert.equal(snapped.x,.4);assert.equal(snapped.y,.45);
  assert.deepEqual(snapped.lines,[{axis:'x',value:.5},{axis:'y',value:.5}]);
  assert.equal(snapOverlay(layer,{x:.418,y:.45},[],viewport,snapped.locks).x,.4);
  assert.equal(snapOverlay(layer,{x:.425,y:.45},[],viewport,snapped.locks).x,.425);
});
test('aligns to visible peers and ignores hidden peers and self',()=>{
  const other={id:'b',x:.333,y:.22,w:.1,h:.1,visible:true};
  assert.ok(Math.abs(snapOverlay(layer,{x:.33,y:.7},[other],viewport).x-.333)<1e-12);
  assert.equal(snapOverlay(layer,{x:.33,y:.7},[{...other,visible:false}],viewport).x,.33);
  assert.equal(snapOverlay({...layer,x:.333},{x:.33,y:.7},[{...layer,x:.333}],viewport).x,.33);
});
test('snapping uses displayed pixels and keeps overlays within bounds',()=>{
  assert.equal(snapOverlay(layer,{x:.418,y:.7},[],{width:500,height:500}).x,.4);
  const result=snapOverlay(layer,{x:2,y:-1},[],viewport);
  assert.equal(result.x,.8);assert.equal(result.y,0);
});
