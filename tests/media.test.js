import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveVideoSources,previewSize,exportSettings} from '../web/media.js';

const files=[{name:'flight.mp4',url:'/media/flight.mp4'},{name:'flight.browser.mp4',url:'/media/flight.browser.mp4'}];
test('selecting either original or preview links export to the original',()=>{
  for(const file of files){const sources=resolveVideoSources(files,file.url,file.name);assert.equal(sources.previewURL,files[1].url);assert.equal(sources.originalURL,files[0].url);assert.equal(sources.workspaceOriginal,'flight.mp4');}
});
test('missing originals cannot silently export an upscaled proxy',()=>{
  const sources=resolveVideoSources([files[1]],files[1].url,files[1].name);
  assert.equal(sources.originalURL,'');assert.equal(sources.workspaceOriginal,null);
});
test('imported originals use their own blob even if a workspace file shares their name',()=>{
  const sources=resolveVideoSources(files,'blob:uploaded','flight.mp4');
  assert.equal(sources.originalURL,'blob:uploaded');assert.equal(sources.previewURL,'blob:uploaded');assert.equal(sources.workspaceOriginal,null);
  assert.equal(resolveVideoSources(files,'blob:proxy','flight.browser.mp4').originalURL,'');
});
test('preview is capped while export preserves the native video dimensions',()=>{
  assert.deepEqual(previewSize(1520,2704),{width:720,height:1280});
  assert.deepEqual(previewSize(640,480),{width:640,height:480});
  const output=exportSettings(1520,2704,60000/1001);
  assert.equal(output.width,1520);assert.equal(output.height,2704);assert.equal(output.frameRate,60000/1001);assert.ok(output.bitrate>8000000);
  assert.equal(exportSettings(3840,2160).width,3840);
  assert.throws(()=>exportSettings(0,0));
});
