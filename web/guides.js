// Thresholds use displayed pixels, independent of preview/export resolution.
export function snapOverlay(layer,position,layers,viewport,previous={}) {
  const result={...position,locks:{},lines:[]};
  for(const [axis,size,pixels] of [['x','w',viewport.width],['y','h',viewport.height]]){
    const extent=layer[size],raw=Math.max(0,Math.min(1-extent,position[axis]));
    const targets=[0,.02,.5,.98,1];
    for(const other of layers)if(other.id!==layer.id&&other.visible)targets.push(other[axis],other[axis]+other[size]/2,other[axis]+other[size]);
    const offsets=[0,extent/2,extent];
    const valid=lock=>targets.includes(lock.target)&&offsets.includes(lock.offset)&&lock.target-lock.offset>=-1e-9&&lock.target-lock.offset<=1-extent+1e-9;
    let lock=previous[axis];
    if(!lock||!valid(lock)||Math.abs(raw+lock.offset-lock.target)*pixels>10){
      lock=null;let nearest=6;
      for(const target of targets)for(const offset of offsets){
        const candidate={target,offset},distance=Math.abs(raw+offset-target)*pixels;
        if(valid(candidate)&&distance<=nearest){nearest=distance;lock=candidate;}
      }
    }
    result[axis]=lock?Math.max(0,Math.min(1-extent,lock.target-lock.offset)):raw;
    if(lock){result.locks[axis]=lock;result.lines.push({axis,value:lock.target});}
  }
  return result;
}

export function overlayGuides(layers) {
  const lines=[{axis:'x',value:.02},{axis:'x',value:.98},{axis:'y',value:.02},{axis:'y',value:.98}];
  for(const layer of layers)if(layer.visible)lines.push({axis:'x',value:layer.x},{axis:'x',value:layer.x+layer.w});
  return lines;
}

export function drawAlignmentGuides(ctx,width,height,lines,viewport) {
  const scale=width/Math.max(1,viewport.width);
  ctx.save();
  for(const line of lines){
    ctx.globalAlpha=line.active?1:.35;
    ctx.beginPath();
    if(line.axis==='x'){ctx.moveTo(line.value*width,0);ctx.lineTo(line.value*width,height);}
    else {ctx.moveTo(0,line.value*height);ctx.lineTo(width,line.value*height);}
    ctx.setLineDash([]);ctx.strokeStyle='#000000aa';ctx.lineWidth=3*scale;ctx.stroke();
    ctx.strokeStyle='#6acdc5';ctx.lineWidth=1.5*scale;ctx.setLineDash([6*scale,4*scale]);ctx.stroke();
  }
  ctx.restore();
}
