// Paint decoded frames at their media timestamp, rather than sampling the
// playback clock independently of the image currently available to drawImage.
export function startVideoRenderer(video, render, {
  revision=()=>'', request=requestAnimationFrame, cancel=cancelAnimationFrame,
}={}) {
  let stopped=false,frameHandle,animationHandle,lastKey;
  const frameCallbacks=typeof video.requestVideoFrameCallback==='function';
  function frame(now,metadata) {
    if(stopped)return;
    render(metadata.mediaTime);
    lastKey=undefined;
    frameHandle=video.requestVideoFrameCallback(frame);
  }
  function tick() {
    if(stopped)return;
    if(!video.seeking&&(video.paused||video.ended||!frameCallbacks||video.readyState<2)){
      const key=JSON.stringify([revision(),video.currentTime,video.readyState]);
      if(key!==lastKey){
        lastKey=key;
        render(video.currentTime);
      }
    }
    animationHandle=request(tick);
  }
  if(frameCallbacks)frameHandle=video.requestVideoFrameCallback(frame);
  animationHandle=request(tick);
  return ()=>{
    stopped=true;cancel(animationHandle);
    if(frameHandle!==undefined)video.cancelVideoFrameCallback(frameHandle);
  };
}

// Signal traces reuse almost all absolute-time samples between adjacent frames.
// Bound memory even when seeking through long recordings or changing windows.
export function cacheSamples(sample,limit=4096) {
  const cache=new Map();
  return (field,time)=>{
    const key=JSON.stringify([field,time]);
    if(cache.has(key)){
      const value=cache.get(key);cache.delete(key);cache.set(key,value);return value;
    }
    const value=sample(field,time);cache.set(key,value);
    if(cache.size>limit)cache.delete(cache.keys().next().value);
    return value;
  };
}
