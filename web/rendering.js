// Background transparency is independent of the layer's content opacity.
export function fillOverlayBackground(ctx, layer) {
  const opacity=layer.backgroundOpacity??1;
  if(opacity<=0)return;
  ctx.save();
  ctx.globalAlpha*=Math.min(1,opacity);
  ctx.fillStyle=layer.props.background;
  ctx.fill();
  ctx.restore();
}

// Fit by changing font size; Canvas fillText's maxWidth would squeeze the glyphs.
const fontCaches=new WeakMap();
export function fitTextFont(ctx, text, maxSize, maxWidth, weight=600) {
  let cache=fontCaches.get(ctx);
  if(!cache){cache=new Map();fontCaches.set(ctx,cache);}
  const key=JSON.stringify([text,maxSize,maxWidth,weight]);
  if(cache.has(key)){ctx.font=cache.get(key);return;}
  const remember=()=>{cache.set(key,ctx.font);if(cache.size>512)cache.delete(cache.keys().next().value);};
  const setSize=size=>{ctx.font=`${weight} ${size}px system-ui`;};
  setSize(maxSize);
  if(ctx.measureText(text).width<=maxWidth){remember();return;}
  let low=0,high=maxSize;
  for(let i=0;i<18;i++){
    const middle=(low+high)/2;setSize(middle);
    if(ctx.measureText(text).width>maxWidth)high=middle;else low=middle;
  }
  setSize(Math.max(Number.EPSILON,low));
  remember();
}
