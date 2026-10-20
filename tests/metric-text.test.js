import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registry} from '../web/plugins.js';

function renderMetric(value, overrides={}) {
  const calls=[];
  const ctx={font:'',textAlign:'left',
    measureText(text){return {width:String(text).length*Number(this.font.match(/([\d.e+-]+)px/)[1])*.6};},
    fillText(...args){calls.push({args,text:args[0],x:args[1],size:Number(this.font.match(/([\d.e+-]+)px/)[1]),width:this.measureText(args[0]).width,align:this.textAlign});},
  };
  registry.get('metric').render(ctx,{width:200,height:100,props:{label:'Altitude',unit:'m',precision:1,color:'#ffffff',...overrides},value});
  return calls;
}

test('long metric values shrink the font without horizontal squeezing or overlapping the unit',()=>{
  const calls=renderMetric('SECOND STAGE DEPLOYMENT COMPLETE');
  const value=calls.find(c=>c.text==='SECOND STAGE DEPLOYMENT COMPLETE'),unit=calls.find(c=>c.text==='m');
  assert.ok(value.size<37);
  assert.ok(value.x+value.width<=unit.x-unit.width-8);
  assert.ok(calls.every(c=>c.args.length===3));
});
test('metric labels and long units also shrink to stay within the card',()=>{
  const calls=renderMetric(123456789,{label:'Very long metric card label that must fit',unit:'kilometers per second'});
  const label=calls[0],unit=calls[1],value=calls[2];
  assert.ok(label.size<15);assert.ok(label.width<=168);
  assert.ok(unit.size<16);assert.ok(unit.width<=56);
  assert.ok(value.x+value.width<=unit.x-unit.width-8);
});
test('short values keep their normal font and unitless text uses the full available width',()=>{
  assert.equal(renderMetric(1)[2].size,37);
  const withUnit=renderMetric('ABCDEFGHIJ',{unit:'m'})[2];
  const withoutUnit=renderMetric('ABCDEFGHIJ',{unit:''})[2];
  assert.ok(withoutUnit.size>withUnit.size);
  assert.ok(withoutUnit.width<=168);
  assert.equal(renderMetric(null,{unit:''})[2].text,'—');
});
