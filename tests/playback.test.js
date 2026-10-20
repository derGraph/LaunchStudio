import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startVideoRenderer,cacheSamples} from '../web/playback.js';
import {chartWindow} from '../web/chart.js';
import {fitTextFont} from '../web/rendering.js';

function harness(frameCallbacks=true) {
  let tick,frame,revision=0,cancelled=0;
  const draws=[],video={paused:false,ended:false,seeking:false,readyState:2,currentTime:7};
  if(frameCallbacks){
    video.requestVideoFrameCallback=fn=>{frame=fn;return 2;};
    video.cancelVideoFrameCallback=()=>cancelled++;
  }
  const stop=startVideoRenderer(video,t=>draws.push(t),{
    revision:()=>revision,request:fn=>{tick=fn;return 1;},cancel:()=>cancelled++,
  });
  return {video,draws,stop,tick:()=>tick(),frame:t=>frame(0,{mediaTime:t}),
    edit:()=>revision++,cancelled:()=>cancelled};
}

test('playback paints once per decoded frame using its timestamp, and cancels both callbacks',()=>{
  const h=harness();
  h.tick();h.tick();assert.deepEqual(h.draws,[]);
  h.frame(6.98);assert.deepEqual(h.draws,[6.98]);
  h.tick();assert.equal(h.draws.length,1);
  h.stop();assert.equal(h.cancelled(),2);
  h.frame(7.01);h.tick();assert.equal(h.draws.length,1);
});
test('paused playback repaints edits and completed seeks without spinning on unchanged frames',()=>{
  const h=harness();h.video.paused=true;
  h.tick();h.tick();assert.deepEqual(h.draws,[7]);
  h.edit();h.tick();assert.equal(h.draws.length,2);
  h.video.seeking=true;h.video.currentTime=9;h.tick();assert.equal(h.draws.length,2);
  h.video.seeking=false;h.tick();assert.deepEqual(h.draws,[7,7,9]);h.stop();
});
test('fallback updates changed playback times without duplicating identical frames',()=>{
  const h=harness(false);
  h.tick();h.tick();h.video.currentTime=8;h.tick();
  assert.deepEqual(h.draws,[7,8]);h.stop();
});
test('scrolling traces reuse samples while producing identical chart geometry and values',()=>{
  let uncached=0,cached=0;
  const raw=(field,t)=>{uncached++;return t<0?null:Math.sin(t);};
  const fast=cacheSamples((field,t)=>{cached++;return t<0?null:Math.sin(t);});
  for(let frame=0;frame<120;frame++){
    const time=frame/60,props={field:'height',window:10};
    assert.deepEqual(chartWindow(time,props,fast),chartWindow(time,props,raw));
  }
  assert.ok(cached<uncached*.03,`${cached} cached vs ${uncached} uncached evaluations`);
});
test('sample cache separates channels, retains missing values, and bounds retained entries',()=>{
  let calls=0;const sample=cacheSamples((field,t)=>{calls++;return field==='missing'?null:t;},2);
  assert.equal(sample('missing',1),null);assert.equal(sample('missing',1),null);
  sample('height',1);assert.equal(calls,2);
  sample('height',2);sample('missing',1);assert.equal(calls,4);
});
test('repeated fitted text reuses measurements and width changes refit it',()=>{
  let calls=0;
  const ctx={font:'',measureText(){calls++;return {width:parseFloat(this.font.split(' ')[1])*20};}};
  fitTextFont(ctx,'long label',30,100);const fitted=ctx.font,count=calls;
  ctx.font='other';fitTextFont(ctx,'long label',30,100);
  assert.equal(ctx.font,fitted);assert.equal(calls,count);
  fitTextFont(ctx,'long label',30,50);assert.ok(calls>count);assert.notEqual(ctx.font,fitted);
});
