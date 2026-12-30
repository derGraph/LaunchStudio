import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {parseCSV, buildSeries, sample, dataTime, referenceValue, detectTimeUnit, parseISOTime} from '../web/data.js';
import {registry, registerOverlay} from '../web/plugins.js';

test('CSV parses quoted separators, escaped quotes, CRLF, BOM and multiline fields',()=>{
  const csv=parseCSV('\uFEFFtime,label,value\r\n0,"hello, ""world""",2\r\n1,"two\nlines",3');
  assert.deepEqual(csv.headers,['time','label','value']);
  assert.equal(csv.rows[0][1],'hello, "world"');assert.equal(csv.rows[1][1],'two\nlines');
});
test('CSV supports semicolon and tab delimiters and rejects invalid headers',()=>{
  assert.equal(parseCSV('t;v\n0;3').rows[0][1],'3');assert.equal(parseCSV('t\tv\n0\t3').rows[0][1],'3');
  for(const text of ['a,a\n1,2','a,\n1,2','a,b\n"unclosed,2','a,b'])assert.throws(()=>parseCSV(text));
});
test('sparse channels are indexed independently, sorted, and interpolated',()=>{
  const series=buildSeries(parseCSV('timestamp_us,alt,status\n3000000,30,\n1000000,10,armed\n2000000,,flying\n4000000,,landed'),'timestamp_us','us');
  assert.equal(series.duration,3);assert.equal(sample(series.fields.alt,1),20);assert.equal(sample(series.fields.alt,1,false),10);
  assert.equal(sample(series.fields.alt,2.5),30);assert.equal(sample(series.fields.status,1.5),'flying');assert.equal(sample(series.fields.alt,-1),null);
});
test('timestamps support milliseconds and ISO dates and reject missing time',()=>{
  assert.equal(buildSeries(parseCSV('t,a\n1000,1\n2000,2'),'t','ms').duration,1);
  assert.equal(buildSeries(parseCSV('t,a\n2026-01-01T00:00:00Z,1\n2026-01-01T00:00:02Z,2'),'t','iso').duration,2);
  assert.throws(()=>buildSeries(parseCSV('t,a\n,1\nbad,2'),'t','s'));
});
test('anchors map video into CSV time and handle slow-motion',()=>{
  assert.equal(dataTime(18,{videoAnchor:10,dataAnchor:3,rate:.125}),4);
  assert.equal(dataTime(5,{videoAnchor:10,dataAnchor:0,rate:1}),-5);
});
test('launch reference subtracts altitude without changing raw measurements',()=>{
  assert.ok(Math.abs(referenceValue(291.42,'launch',241.42)-50)<1e-10);
  assert.equal(referenceValue(3.646,'raw',241.42),3.646);
  assert.equal(referenceValue(null,'launch',241.42),null);
  assert.equal(referenceValue('armed','launch',241.42),null);
  assert.equal(referenceValue(230,'launch',241.42),230-241.42);
});
test('plugins can register renderers and reject invalid or duplicate definitions',()=>{
  assert.deepEqual([...registry.keys()],['metric','text','gauge','sparkline','attitude']);
  const p={type:'test-overlay',label:'Test',defaults:{},controls:[],render(){}};registerOverlay(p);assert.equal(registry.get(p.type),p);
  assert.throws(()=>registerOverlay(p));assert.throws(()=>registerOverlay({type:'invalid'}));
  for(const type of ['metric','gauge'])assert.ok(registry.get(type).controls.every(c=>c.key!=='valueMode'));
});
test('actual DEMO4 telemetry produces complete sparse series and finite altitude',{skip:!existsSync(new URL('../DEMO4.csv',import.meta.url))},()=>{
  const csv=parseCSV(readFileSync(new URL('../DEMO4.csv',import.meta.url),'utf8'));
  const series=buildSeries(csv,'timestamp_us','us');
  assert.equal(series.count,136089);assert.ok(Math.abs(series.duration-71.044755)<1e-6);
  assert.ok(series.fields.baro_height.length>100);assert.ok(Number.isFinite(sample(series.fields.baro_height,10)));
});

test('ISO values are detected under generic time headers before building a series',()=>{
  for(const header of ['time','timestamp','time_iso','date']){
    const csv=parseCSV(`${header},altitude\n,0\n 2026-10-21T12:00:00.125+02:00 ,1\n2026-10-21T10:00:02.625Z,2`);
    const unit=detectTimeUnit(csv,header);
    assert.equal(unit,'iso');assert.equal(buildSeries(csv,header,unit).duration,2.5);
  }
});
test('numeric timestamp detection preserves units without substring collisions',()=>{
  for(const [header,unit] of [['timestamp_us','us'],['time_ms','ms'],['time (µs)','us'],['time','s'],['time_status','s']]){
    assert.equal(detectTimeUnit(parseCSV(`${header},value\n1000,1`),header),unit);
  }
});

test('database ISO timestamps support short UTC offsets and microseconds',()=>{
  const first='2026-10-17 15:07:50.000266+00';
  const csv=parseCSV(`time,holddown_thrust_1_high_sample,holddown_thrust_2_high_sample\n${first},-600.0,-899.0\n2026-10-17 15:07:50.000766+00,-601.0,-898.0`);
  assert.equal(detectTimeUnit(csv,'time'),'iso');
  const series=buildSeries(csv,'time','iso');
  assert.equal(series.count,2);assert.ok(Math.abs(series.duration-.0005)<.000001);
  assert.equal(series.fields.holddown_thrust_1_high_sample[0].v,-600);
  assert.equal(parseISOTime(first),parseISOTime('2026-10-17T17:07:50.000266+02:00'));
  assert.equal(parseISOTime(first),parseISOTime('2026-10-17T15:07:50.000266Z'));
  assert.equal(parseISOTime(first),parseISOTime('2026-10-17T17:07:50.000266+0200'));
});
