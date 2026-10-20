import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimatedExportBytes,formatFileSize} from '../web/export-settings.js';

test('file size estimates use video plus audio bitrate, duration, and container allowance',()=>{
  assert.equal(estimatedExportBytes(60,8e6),60e6*1.01);
  assert.equal(estimatedExportBytes(60,8e6,192000),60*(8e6+192000)/8*1.01);
  assert.equal(estimatedExportBytes(60,16e6),2*estimatedExportBytes(60,8e6));
});
test('estimates handle invalid input and display decimal MB or GB',()=>{
  assert.equal(estimatedExportBytes(60,NaN),null);
  assert.equal(estimatedExportBytes(-1,8e6),null);
  assert.equal(formatFileSize(null),'—');
  assert.equal(formatFileSize(60e6),'60.0 MB');
  assert.equal(formatFileSize(1.25e9),'1.25 GB');
});
