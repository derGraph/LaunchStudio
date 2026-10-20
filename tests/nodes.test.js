import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operations,validateNodes,createEvaluator} from '../web/nodes.js';
const constant=value=>({kind:'constant',value});
const field=value=>({kind:'field',value});
const node=value=>({kind:'node',value});
const calculation=(id,operation,a,b=constant(0))=>({id,name:id,operation,a,b});
test('calculations chain CSV inputs, constants, and intermediate nodes at the same timestamp',()=>{
  const graph=[calculation('speed','multiply',field('speed'),constant(3.6)),calculation('scaled','add',node('speed'),constant(10))];
  validateNodes(graph);const evaluate=createEvaluator(graph,(field,t)=>field==='speed'?t*2:null);
  assert.equal(evaluate('node:scaled',5),46);assert.equal(evaluate('speed',5),10);
});
test('height calculation follows the project launch height parameter',()=>{
  const graph=[calculation('agl','subtract',field('altitude'),{kind:'parameter',value:'launchHeight'})];
  validateNodes(graph);const parameters={launchHeight:240};const evaluate=createEvaluator(graph,()=>290,parameters);
  assert.equal(evaluate('node:agl',0),50);parameters.launchHeight=250;assert.equal(evaluate('node:agl',0),40);
});
test('a 3-axis magnitude can use two chained nodes',()=>{
  const graph=[calculation('xy','magnitude',field('x'),field('y')),calculation('xyz','magnitude',node('xy'),field('z'))];
  const evaluate=createEvaluator(graph,f=>({x:3,y:4,z:12})[f]);assert.equal(evaluate('node:xyz',0),13);
});
test('cycles, missing connections, invalid operators and nonfinite constants are rejected',()=>{
  assert.throws(()=>validateNodes([calculation('a','add',node('a'),constant(1))]),/Circular/);
  assert.throws(()=>validateNodes([calculation('a','add',node('b')),calculation('b','add',node('a'))]),/Circular/);
  assert.throws(()=>validateNodes([calculation('a','add',node('missing'))]),/missing/);
  assert.throws(()=>validateNodes([calculation('a','arbitrary-code',constant(1))]));
  assert.throws(()=>validateNodes([calculation('a','constructor',constant(1))]));
  assert.throws(()=>validateNodes([calculation('a','add',constant(Infinity))]));
});
test('invalid numeric results and unavailable telemetry propagate as missing values',()=>{
  const graph=[calculation('zero','divide',constant(1),constant(0)),calculation('bad','add',node('zero'),constant(1)),calculation('sqrt','sqrt',constant(-1)),calculation('missing','multiply',field('absent'),constant(2))];
  const evaluate=createEvaluator(graph,()=>null);
  for(const n of graph)assert.equal(evaluate('node:'+n.id,0),null);
});
test('all operations produce the expected values',()=>{
  const expected={add:13,subtract:5,multiply:36,divide:2.25,min:4,max:9,average:6.5,magnitude:Math.hypot(9,4),power:6561,abs:9,sqrt:3};
  for(const key of Object.keys(operations)){const evaluate=createEvaluator([calculation('a',key,constant(9),constant(4))],()=>null);assert.equal(evaluate('node:a',0),expected[key]);}
});
