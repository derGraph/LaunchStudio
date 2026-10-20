export const operations = {
  add:{label:'Add · A + B',run:(a,b)=>a+b}, subtract:{label:'Subtract · A − B',run:(a,b)=>a-b},
  multiply:{label:'Multiply · A × B',run:(a,b)=>a*b}, divide:{label:'Divide · A ÷ B',run:(a,b)=>b===0?null:a/b},
  min:{label:'Minimum',run:Math.min}, max:{label:'Maximum',run:Math.max},
  average:{label:'Average · (A + B) / 2',run:(a,b)=>(a+b)/2},
  magnitude:{label:'Magnitude · √(A² + B²)',run:Math.hypot},
  power:{label:'Power · Aᴮ',run:(a,b)=>a**b},
  abs:{label:'Absolute · |A|',unary:true,run:Math.abs},
  sqrt:{label:'Square root · √A',unary:true,run:Math.sqrt},
  enum:{label:'Enum → text',unary:true},
};

function availableNodeId(nodes, base) {
  const ids=new Set(nodes.map(node=>node.id));
  let id=base,index=2;
  while(ids.has(id))id=`${base}-${index++}`;
  return id;
}

export function ensureGroundHeightNode(nodes, altitudeField) {
  let node=nodes.find(n=>n.builtin==='height-above-ground');
  if(!node){node={id:availableNodeId(nodes,'height-above-ground'),builtin:'height-above-ground'};nodes.push(node);}
  Object.assign(node,{name:'Height above ground',operation:'subtract',a:{kind:'field',value:altitudeField||''},b:{kind:'parameter',value:'launchHeight'}});
  return node;
}

// Upgrade older projects without changing which altitude channel they used.
export function migrateHeightReferences(nodes, layers, altitudeField) {
  const ground=ensureGroundHeightNode(nodes,altitudeField);
  for(const layer of layers){
    const props=layer.props;
    if(props?.valueMode==='launch'){
      const source=props.field||'';
      const input=source.startsWith('node:')?{kind:'node',value:source.slice(5)}:{kind:'field',value:source};
      let output=source===altitudeField?ground:nodes.find(n=>n.operation==='subtract'&&n.a?.kind===input.kind&&n.a.value===input.value&&n.b?.kind==='parameter'&&n.b.value==='launchHeight');
      if(!output){output={id:availableNodeId(nodes,'height-above-ground-channel'),name:`Height above ground · ${source}`,operation:'subtract',a:input,b:{kind:'parameter',value:'launchHeight'}};nodes.push(output);}
      props.field='node:'+output.id;
    }
    if(props)delete props.valueMode;
  }
  return ground;
}

export function parseEnumMappings(text) {
  if(typeof text!=='string')throw new Error('Enum mappings must be text.');
  const mapping=new Map();
  for(const line of text.split(/\r?\n/)) {
    if(!line.trim())continue;
    const separator=line.indexOf('=');
    if(separator<1)throw new Error('Use one enum mapping per line, for example: 1 = Armed');
    const raw=line.slice(0,separator).trim(), key=enumKey(raw);
    if(!raw||mapping.has(key))throw new Error('Enum values must be nonempty and unique.');
    mapping.set(key,line.slice(separator+1).trim());
  }
  return mapping;
}
function enumKey(value) {
  const text=String(value).trim();
  return text!==''&&Number.isFinite(Number(text))?String(Number(text)):text;
}

export function validateNodes(nodes) {
  if(!Array.isArray(nodes)||nodes.length>200)throw new Error('Invalid calculation nodes.');
  const ids=new Set(nodes.map(n=>n.id));
  if(ids.size!==nodes.length)throw new Error('Duplicate calculation node IDs.');
  for(const n of nodes){
    if(typeof n.id!=='string'||typeof n.name!=='string'||!Object.hasOwn(operations,n.operation))throw new Error('Invalid calculation node.');
    if(n.operation==='enum'){parseEnumMappings(n.mapping??'');if(n.fallback!=null&&typeof n.fallback!=='string')throw new Error('Enum fallback must be text.');}
    for(const input of operations[n.operation].unary?[n.a]:[n.a,n.b]) {
      if(!input||!['field','node','constant','parameter'].includes(input.kind))throw new Error('Invalid node input.');
      if(input.kind==='parameter'&&!['launchHeight','missionTime'].includes(input.value))throw new Error('Unknown project parameter.');
      if(input.kind==='constant'&&!Number.isFinite(input.value))throw new Error('A constant must be a finite number.');
      if(input.kind==='node'&&!ids.has(input.value))throw new Error('A calculation references a missing node.');
      if(input.kind==='field'&&typeof input.value!=='string')throw new Error('Invalid CSV field reference.');
    }
  }
  const done=new Set(),active=new Set(),map=new Map(nodes.map(n=>[n.id,n]));
  function visit(id){if(active.has(id))throw new Error('Circular calculation: a node cannot depend on itself.');if(done.has(id))return;active.add(id);const n=map.get(id);for(const input of operations[n.operation].unary?[n.a]:[n.a,n.b])if(input.kind==='node')visit(input.value);active.delete(id);done.add(id);}
  for(const n of nodes)visit(n.id);
}

// Resolves a graph at one time. No eval or generated JavaScript is used.
export function createEvaluator(nodes, rawSample, parameters={}) {
  const map=new Map(nodes.map(n=>[n.id,n]));
  const mappings=new Map(nodes.filter(n=>n.operation==='enum').map(n=>[n.id,parseEnumMappings(n.mapping??'')]));
  // CSV time already includes the sync rate. Shift its origin to mission T0
  // in video seconds, defaulting to the sync anchor for older projects.
  function missionTime(time) {
    const sync=parameters.sync??{}, anchor=sync.videoAnchor??0;
    const value=time-(sync.dataAnchor??0)-((sync.missionT0??anchor)-anchor)*(sync.rate??1);
    return Number.isFinite(value)?value:null;
  }
  return function evaluate(source,time) {
    if(source==='parameter:missionTime')return missionTime(time);
    if(!source?.startsWith('node:'))return rawSample(source,time);
    const cache=new Map(),active=new Set();
    function inputValue(input,hold){if(!input)return null;if(input.kind==='constant')return input.value;if(input.kind==='node')return nodeValue(input.value,hold);if(input.kind==='parameter')return input.value==='missionTime'?missionTime(time):(parameters[input.value]??null);return rawSample(input.value,time,hold);}
    function nodeValue(id,hold=false){
      const cacheKey=id+':'+hold;
      if(cache.has(cacheKey))return cache.get(cacheKey);if(active.has(id))return null;
      const n=map.get(id),op=n&&Object.hasOwn(operations,n.operation)&&operations[n.operation];if(!op)return null;active.add(id);
      const held=hold||n.operation==='enum';
      const a=inputValue(n.a,held),b=op.unary?0:inputValue(n.b,held);
      let result;
      if(n.operation==='enum')result=a==null?null:(mappings.get(id).get(enumKey(a))??n.fallback??'Unknown');
      else {result=typeof a==='number'&&Number.isFinite(a)&&typeof b==='number'&&Number.isFinite(b)?op.run(a,b):null;if(!Number.isFinite(result))result=null;}
      active.delete(id);cache.set(cacheKey,result);return result;
    }
    return source?.startsWith('node:')?nodeValue(source.slice(5)):rawSample(source,time);
  };
}
