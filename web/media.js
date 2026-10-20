// Resolve the editor's low-resolution proxy independently from its original.
export function resolveVideoSources(media, url, name) {
  if(url.startsWith('blob:'))return {previewURL:url,originalName:name,originalURL:name.endsWith('.browser.mp4')?'':url,workspaceOriginal:null};
  const item=media.find(m=>m.url===url)||media.find(m=>m.name===name);
  const originalName=name.endsWith('.browser.mp4')?name.slice(0,-'.browser.mp4'.length)+'.mp4':name;
  const original=media.find(m=>m.name===originalName);
  const proxy=original&&media.find(m=>m.name===originalName.replace(/\.[^.]+$/,'.browser.mp4'));
  return {
    previewURL:proxy?.url||url,
    originalName:original?.name||originalName,
    originalURL:original?.url||(name.endsWith('.browser.mp4')?'':url),
    workspaceOriginal:original?.name||(!name.endsWith('.browser.mp4')?item?.name:null),
  };
}

export function previewSize(width,height) {
  const scale=Math.min(1,1280/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

export function exportSettings(width,height,fps=30) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0)throw new Error('Invalid original video dimensions.');
  const frameRate=Math.min(60,Math.max(1,Number.isFinite(fps)?fps:30));
  return {width,height,frameRate,bitrate:Math.max(8000000,Math.round(width*height*frameRate*.12))};
}
