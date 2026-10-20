import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dataTime} from '../web/data.js';
import {createEvaluator} from '../web/nodes.js';
import {createChartRangeProvider,chartWindow} from '../web/chart.js';

test('mission time follows sync anchors and rate in previews and offline export frames',()=>{
  const evaluate=createEvaluator([],()=>null),sync={videoAnchor:5,dataAnchor:2,rate:.5};
  assert.equal(evaluate('parameter:missionTime',dataTime(9,sync)),4);
  for(const frame of [0,1,29,300]){
    const seconds=frame*1001/30000;
    assert.equal(evaluate('parameter:missionTime',dataTime(seconds,sync)),(seconds-5)*.5+2);
  }
});
test('mission time charts use recording bounds and sample the requested chart time',()=>{
  const evaluate=createEvaluator([],()=>null);
  const range=createChartRangeProvider({duration:80,fields:{}},[],evaluate);
  assert.deepEqual(range('parameter:missionTime'),{min:0,max:80});
  const model=chartWindow(12,{field:'parameter:missionTime',window:10},evaluate,240,range('parameter:missionTime'));
  assert.equal(model.value,12);
  assert.ok(model.points.every(p=>p.value===p.t));
});
