import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartWindow,renderChart} from '../web/chart.js';
import {registry} from '../web/plugins.js';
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
  const ctx={globalAlpha:.7,save(){stack.push(this.globalAlpha);},restore(){this.globalAlpha=stack.pop();},fill(){calls.push(['fill',this.globalAlpha]);}};
  for(const method of ['beginPath','moveTo','lineTo','rect','clip','stroke','arc','fillText','setLineDash'])ctx[method]=(...args)=>calls.push([method,...args]);
  return {ctx,calls};
}
test('chart draws its NOW marker even when data is unavailable',()=>{
  const {ctx,calls}=drawingContext();renderChart(ctx,{width:500,height:200,props,time:20,sample:()=>null});
  const markerX=250;
  assert.ok(calls.some(c=>c[0]==='moveTo'&&Math.abs(c[1]-markerX)<1e-8&&c[2]===50));
  assert.ok(calls.some(c=>c[0]==='lineTo'&&Math.abs(c[1]-markerX)<1e-8&&c[2]===156));
  assert.ok(calls.some(c=>c[0]==='fillText'&&c[1]==='NOW · 20.00 s'));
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
    if(expected!==null)assert.equal(labels[0][3],expected+4);
  }
});
test('existing signal traces and charts draw current time at the exact center',()=>{
  for(const type of ['chart','sparkline'])for(const time of [0,2,50]){
    const {ctx,calls}=drawingContext();
    registry.get(type).render(ctx,{width:500,height:200,props:{field:'acc_y',label:'Old saved trace',window:5,color:'#aaff00'},time,sample:()=>null});
    assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===250&&c[2]===50));
    assert.ok(calls.some(c=>c[0]==='lineTo'&&c[1]===250&&c[2]===156));
    assert.ok(calls.some(c=>c[0]==='fillText'&&c[1]===`NOW · ${time.toFixed(2)} s`));
  }
});
