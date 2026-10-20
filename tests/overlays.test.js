import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartWindow,renderChart,createChartRangeProvider} from '../web/chart.js';
import {registry,migrateLegacyOverlays} from '../web/plugins.js';
import {fillOverlayBackground} from '../web/rendering.js';

const props={field:'altitude',window:10,markerPosition:75,scale:'auto',label:'Altitude',unit:'m',color:'#b9ef63',markerColor:'#ffffff'};
test('chart window scrolls past a fixed playhead with both history and future data',()=>{
  const first=chartWindow(20,props,(_field,t)=>t),next=chartWindow(21,props,(_field,t)=>t);
  assert.equal(first.marker,.5);assert.equal(next.marker,.5);
  assert.equal(first.start,15);assert.equal(next.start,16);
  assert.equal(first.value,20);assert.equal(next.value,21);
  assert.equal(first.start+first.span*first.marker,20);
  const event=18,firstX=(event-first.start)/first.span,nextX=(event-next.start)/next.span;
  assert.ok(Math.abs(firstX-nextX-.1)<1e-10);
});
test('chart centers legacy marker positions and supports fixed scales and missing data',()=>{
  const left=chartWindow(20,{...props,markerPosition:0},()=>5);
  const right=chartWindow(20,{...props,markerPosition:100},()=>5);
  assert.equal(left.start,15);assert.equal(right.start,15);assert.equal(left.marker,.5);assert.equal(right.marker,.5);assert.ok(left.min<5&&left.max>5);
  const fixed=chartWindow(20,{...props,scale:'fixed',min:0,max:100},()=>250);
  assert.equal(fixed.min,0);assert.equal(fixed.max,100);
  const empty=chartWindow(20,props,()=>null);assert.equal(empty.value,null);assert.ok(empty.max>empty.min);
  assert.ok(empty.points.every(p=>p.value===null));
  const text=chartWindow(20,props,()=> 'Armed');assert.ok(text.points.every(p=>p.value===null));
});
function drawingContext(){
  const calls=[],stack=[];
  const ctx={globalAlpha:.7,measureText(text){return {width:String(text).length*parseFloat(this.font.split(' ')[1])*.6};},save(){stack.push(this.globalAlpha);},restore(){this.globalAlpha=stack.pop();},fill(){calls.push(['fill',this.globalAlpha]);}};
  for(const method of ['beginPath','moveTo','lineTo','rect','clip','stroke','arc','fillText','setLineDash'])ctx[method]=(...args)=>calls.push([method,...args]);
  return {ctx,calls};
}
test('chart draws its time marker without a timestamp label even when data is unavailable',()=>{
  const {ctx,calls}=drawingContext();renderChart(ctx,{width:500,height:200,props,time:20,sample:()=>null});
  const markerX=250;
  assert.ok(calls.some(c=>c[0]==='moveTo'&&Math.abs(c[1]-markerX)<1e-8&&c[2]===50));
  assert.ok(calls.some(c=>c[0]==='lineTo'&&Math.abs(c[1]-markerX)<1e-8&&c[2]===156));
  assert.ok(!calls.some(c=>c[0]==='fillText'&&String(c[1]).startsWith('NOW')));
});
test('transparent backgrounds skip filling without fading foreground content',()=>{
  const {ctx,calls}=drawingContext();const layer={props:{background:'#101c22'},backgroundOpacity:0};
  fillOverlayBackground(ctx,layer);assert.equal(calls.length,0);assert.equal(ctx.globalAlpha,.7);
  layer.backgroundOpacity=.5;fillOverlayBackground(ctx,layer);
  assert.deepEqual(calls,[['fill',.35]]);assert.equal(ctx.globalAlpha,.7);
  delete layer.backgroundOpacity;fillOverlayBackground(ctx,layer);
  assert.deepEqual(calls.at(-1),['fill',.7]);assert.equal(ctx.globalAlpha,.7);
});

test('automatic chart ranges include zero for positive, negative, and flat signals',()=>{
  for(const value of [300,-300,0,.00001]){
    const model=chartWindow(20,props,()=>value);
    assert.ok(model.min<0&&model.max>0);
    const {ctx,calls}=drawingContext();renderChart(ctx,{width:500,height:200,props,time:20,sample:()=>value});
    const zeroY=156-(0-model.min)/(model.max-model.min)*106;
    assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===70&&Math.abs(c[2]-zeroY)<1e-8));
    assert.ok(calls.some(c=>c[0]==='lineTo'&&c[1]===430&&Math.abs(c[2]-zeroY)<1e-8));
    assert.equal(calls.filter(c=>c[0]==='fillText'&&c[1]==='0').length,1);
  }
});
test('fixed ranges place zero accurately and do not fake a baseline outside the range',()=>{
  for(const [min,max,expected] of [[-10,30,129.5],[10,30,null]]){
    const {ctx,calls}=drawingContext();renderChart(ctx,{width:500,height:200,props:{...props,scale:'fixed',min,max},time:20,sample:()=>20});
    const labels=calls.filter(c=>c[0]==='fillText'&&c[1]==='0');
    assert.equal(labels.length,expected===null?0:1);
    if(expected!==null)assert.equal(labels[0][3],expected+5);
  }
});
test('signal traces draw current time at the exact center',()=>{
  for(const type of ['sparkline'])for(const time of [0,2,50]){
    const {ctx,calls}=drawingContext();
    registry.get(type).render(ctx,{width:500,height:200,props:{field:'acc_y',label:'Old saved trace',window:5,color:'#aaff00'},time,sample:()=>null});
    assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===250&&c[2]===50));
    assert.ok(calls.some(c=>c[0]==='lineTo'&&c[1]===250&&c[2]===156));
    assert.ok(!calls.some(c=>c[0]==='fillText'&&String(c[1]).startsWith('NOW')));
  }
});

test('automatic scale stays fixed as large peaks enter and leave the visible window',()=>{
  const series={duration:100,fields:{altitude:[{t:0,v:1},{t:50,v:1000},{t:100,v:-20}]}};
  const sample=(_field,t)=>t===50?1000:1;
  const range=createChartRangeProvider(series,[],sample)('altitude');
  const windows=[0,10,50,90,120].map(t=>chartWindow(t,props,sample,240,range));
  for(const model of windows){assert.equal(model.min,windows[0].min);assert.equal(model.max,windows[0].max);assert.ok(model.max>1000);assert.ok(model.min< -20);}
});
test('chart samples remain at identical CSV times as the plot scrolls',()=>{
  const sample=(_field,t)=>Math.sin(t*237);
  const first=chartWindow(20,props,sample),next=chartWindow(20.017,props,sample);
  const shared=new Map(first.points.map(p=>[p.t,p]));let matches=0;
  for(const point of next.points){const previous=shared.get(point.t);if(!previous)continue;matches++;assert.equal(point.value,previous.value);assert.ok(Math.abs(previous.x-point.x-.017/props.window)<1e-10);}
  assert.ok(matches>=239);
});
test('calculated range covers dependency timestamps, is cached, and refreshes for a changed graph',()=>{
  const series={duration:10,fields:{raw:[{t:0,v:1},{t:3,v:10},{t:10,v:2}]}};
  const nodes=[{id:'scaled',a:{kind:'field',value:'raw'},b:{kind:'constant',value:2}}];
  let calls=0;
  const getRange=createChartRangeProvider(series,nodes,(_field,t)=>{calls++;return (t===3?10:1)*2;});
  assert.deepEqual(getRange('node:scaled'),{min:0,max:20});const count=calls;
  getRange('node:scaled');assert.equal(calls,count);
  const changed=createChartRangeProvider(series,nodes,(_field,t)=>(t===3?10:1)*3);
  assert.deepEqual(changed('node:scaled'),{min:0,max:30});
});

test('retired scrolling charts migrate to signal traces while preserving settings',()=>{
  const layers=[{id:'a',type:'chart',name:'Scrolling chart',x:.2,y:.3,w:.85,h:.25,opacity:.7,backgroundOpacity:0,visible:true,props:{field:'node:height-above-ground',window:12,scale:'fixed',min:-10,max:50,color:'#123456'}},{id:'b',type:'chart',name:'My altitude plot',props:{field:'baro_height'}},{id:'c',type:'metric',name:'Altitude',props:{field:'baro_height'}}];
  const before=structuredClone(layers);
  migrateLegacyOverlays(layers);
  assert.equal(registry.has('chart'),false);
  assert.deepEqual(layers[0],{...before[0],type:'sparkline',name:'Signal trace'});
  assert.deepEqual(layers[1],{...before[1],type:'sparkline'});
  assert.deepEqual(layers[2],before[2]);
  const once=structuredClone(layers);migrateLegacyOverlays(layers);assert.deepEqual(layers,once);
  assert.ok(layers.every(layer=>registry.has(layer.type)));
});

test('signal trace stays legible when reduced, with a rounded contrast outline and unsqueezed text',()=>{
  for(const width of [210,912]){
    const {ctx}=drawingContext(),strokes=[],texts=[];
    ctx.stroke=()=>strokes.push({color:ctx.strokeStyle,width:ctx.lineWidth,cap:ctx.lineCap,join:ctx.lineJoin});
    ctx.fillText=(...args)=>texts.push({args,font:ctx.font});
    renderChart(ctx,{width,height:width*.6,props,time:20,sample:()=>6.81});
    const trace=strokes.find(s=>s.color===props.color),outline=strokes.find(s=>s.color==='#000000cc');
    assert.ok(trace.width*210/width>=1.8);
    assert.ok(outline.width>trace.width);
    assert.equal(trace.cap,'round');assert.equal(trace.join,'round');
    assert.ok(texts.every(t=>t.args.length===3));
    assert.ok(texts.every(t=>t.font.startsWith('600 ')));
  }
});
