import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dataTime} from '../web/data.js';
import {createEvaluator} from '../web/nodes.js';
import {createChartRangeProvider,chartWindow} from '../web/chart.js';

const elapsed={id:'elapsed',name:'Elapsed',operation:'add',a:{kind:'parameter',value:'missionTime'},b:{kind:'constant',value:1}};
test('mission time is scaled video seconds since its anchor, independent of CSV offset',()=>{
  for(const sync of [
    {videoAnchor:5,dataAnchor:2,rate:.5},
    {videoAnchor:5,dataAnchor:40,rate:2},
    {videoAnchor:12,dataAnchor:0,rate:1},
    {videoAnchor:5,dataAnchor:40,rate:1/8},
  ]){
    const evaluate=createEvaluator([elapsed],()=>null,{sync});
    for(const seconds of [0,sync.videoAnchor,sync.videoAnchor+4,1001/30000,300*1001/30000]){
      const csvTime=dataTime(seconds,sync),expected=(seconds-sync.videoAnchor)*sync.rate;
      assert.ok(Math.abs(evaluate('parameter:missionTime',csvTime)-expected)<1e-12);
      assert.ok(Math.abs(evaluate('node:elapsed',csvTime)-(expected+1))<1e-12);
    }
    assert.equal(evaluate('parameter:missionTime',dataTime(sync.videoAnchor,sync)),0);
  }
});
test('mission time charts transform historical sample times and recording bounds',()=>{
  const sync={videoAnchor:5,dataAnchor:20,rate:.5};
  const evaluate=createEvaluator([],()=>null,{sync});
  const range=createChartRangeProvider({duration:80,fields:{}},[],evaluate);
  assert.deepEqual(range('parameter:missionTime'),{min:-20,max:60});
  const model=chartWindow(22,{field:'parameter:missionTime',window:10},evaluate,240,range('parameter:missionTime'));
  assert.equal(model.value,2);
  assert.ok(model.points.every(p=>p.value===p.t-20));
});

test('eight seconds of slow-motion video advance mission time by one second',()=>{
  const sync={videoAnchor:10,dataAnchor:30,rate:1/8};
  const evaluate=createEvaluator([elapsed],()=>null,{sync});
  assert.equal(evaluate('parameter:missionTime',dataTime(10,sync)),0);
  assert.equal(evaluate('parameter:missionTime',dataTime(18,sync)),1);
  assert.equal(evaluate('parameter:missionTime',dataTime(2,sync)),-1);
});
