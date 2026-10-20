import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operations,validateNodes,createEvaluator,parseEnumMappings,ensureGroundHeightNode,migrateHeightReferences} from '../web/nodes.js';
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
  for(const key of Object.keys(operations).filter(key=>key!=='enum')){const evaluate=createEvaluator([calculation('a',key,constant(9),constant(4))],()=>null);assert.equal(evaluate('node:a',0),expected[key]);}
});
test('enum maps numeric values to text, preserves empty labels, and handles unknown/missing values',()=>{
  const graph=[{...calculation('state','enum',field('state')),mapping:'0 = Idle\n1 = Armed\n2 = Flying = fast\n3 =',fallback:'Other'}];
  validateNodes(graph);
  let raw=1;const evaluate=createEvaluator(graph,()=>raw);
  assert.equal(evaluate('node:state',0),'Armed');raw='1.0';assert.equal(evaluate('node:state',0),'Armed');
  raw=2;assert.equal(evaluate('node:state',0),'Flying = fast');raw=3;assert.equal(evaluate('node:state',0),'');
  raw=99;assert.equal(evaluate('node:state',0),'Other');raw=null;assert.equal(evaluate('node:state',0),null);
});
test('enum holds raw samples through calculation inputs while normal arithmetic still interpolates',()=>{
  const graph=[calculation('offset','add',field('state'),constant(1)),{...calculation('label','enum',node('offset')),mapping:'2 = Armed',fallback:'Unknown'}];
  validateNodes(graph);const evaluate=createEvaluator(graph,(_field,_time,hold)=>hold?1:1.4);
  assert.equal(evaluate('node:offset',.4),2.4);assert.equal(evaluate('node:label',.4),'Armed');
});
test('enum mappings validate duplicate numeric keys and malformed lines and survive JSON round trips',()=>{
  assert.throws(()=>parseEnumMappings('1 = One\n1.0 = Duplicate'),/unique/);
  assert.throws(()=>parseEnumMappings('1 Armed'),/one enum mapping/);
  assert.throws(()=>parseEnumMappings('   = Empty'),/nonempty/);
  const graph=[{...calculation('label','enum',constant(1)),mapping:'1 = Armed',fallback:'Unknown'}];
  const restored=JSON.parse(JSON.stringify(graph));validateNodes(restored);
  assert.equal(createEvaluator(restored,()=>null)('node:label',0),'Armed');
});
test('enum text is safely rejected as an arithmetic operand',()=>{
  const graph=[{...calculation('label','enum',constant(1)),mapping:'1 = Armed'},calculation('bad','add',node('label'),constant(1))];
  assert.equal(createEvaluator(graph,()=>null)('node:bad',0),null);
});
test('height above ground is an invisible shared output that follows altitude and ground reference',()=>{
  const nodes=[],ground=ensureGroundHeightNode(nodes,'baro_height');validateNodes(nodes);
  const parameters={launchHeight:240};let evaluate=createEvaluator(nodes,f=>({baro_height:290,gps_height:300})[f]??null,parameters);
  assert.equal(evaluate('node:'+ground.id,0),50);
  parameters.launchHeight=295;assert.equal(evaluate('node:'+ground.id,0),-5);
  assert.equal(ensureGroundHeightNode(nodes,'gps_height').id,ground.id);assert.equal(nodes.length,1);
  evaluate=createEvaluator(nodes,()=>300,parameters);assert.equal(evaluate('node:'+ground.id,0),5);
  assert.equal(createEvaluator(nodes,()=>null,parameters)('node:'+ground.id,0),null);
});
test('legacy overlay height modes migrate to shared nodes without changing their values or creating visible layers',()=>{
  const nodes=[],layers=[{type:'metric',props:{field:'baro_height',valueMode:'launch'}},{type:'gauge',props:{field:'gps_height',valueMode:'launch'}},{type:'metric',props:{field:'gps_height',valueMode:'launch'}},{type:'chart',props:{field:'baro_height'}}];
  const ground=migrateHeightReferences(nodes,layers,'baro_height');validateNodes(nodes);
  const evaluate=createEvaluator(nodes,f=>({baro_height:290,gps_height:305})[f],{launchHeight:240});
  assert.equal(layers.length,4);assert.equal(nodes.length,2);
  assert.equal(layers[0].props.field,'node:'+ground.id);assert.equal(evaluate(layers[0].props.field,0),50);
  assert.equal(evaluate(layers[1].props.field,0),65);assert.equal(layers[1].props.field,layers[2].props.field);
  assert.equal(layers[3].props.field,'baro_height');assert.ok(layers.every(l=>!('valueMode' in l.props)));
  migrateHeightReferences(nodes,layers,'baro_height');assert.equal(nodes.length,2);
  const restored=JSON.parse(JSON.stringify({nodes,layers}));migrateHeightReferences(restored.nodes,restored.layers,'baro_height');validateNodes(restored.nodes);
  assert.equal(createEvaluator(restored.nodes,()=>290,{launchHeight:240})(restored.layers[0].props.field,0),50);
});
test('built-in node avoids user ID collisions and migrates calculated altitude sources',()=>{
  const nodes=[calculation('height-above-ground','multiply',field('altitude'),constant(2))];
  const layers=[{props:{field:'node:height-above-ground',valueMode:'launch'}}];
  const ground=migrateHeightReferences(nodes,layers,'altitude');validateNodes(nodes);
  assert.notEqual(ground.id,'height-above-ground');assert.equal(nodes[0].operation,'multiply');
  assert.equal(createEvaluator(nodes,()=>150,{launchHeight:200})(layers[0].props.field,0),100);
});

test('mission time is a seconds-valued source and node input at each evaluation timestamp',()=>{
  const graph=[calculation('elapsed','subtract',{kind:'parameter',value:'missionTime'},constant(10)),calculation('double','multiply',node('elapsed'),constant(2))];
  validateNodes(graph);
  const evaluate=createEvaluator(graph,()=>null);
  for(const time of [-3,0,10,12.345,1001/30000]){
    assert.equal(evaluate('parameter:missionTime',time),time);
    assert.equal(evaluate('node:elapsed',time),time-10);
    assert.equal(evaluate('node:double',time),(time-10)*2);
  }
  assert.equal(evaluate('parameter:missionTime',NaN),null);
  assert.equal(evaluate('node:elapsed',NaN),null);
  validateNodes(JSON.parse(JSON.stringify(graph)));
});
