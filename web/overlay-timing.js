export function overlayActive(layer,time){return !!layer.visible&&time>=(layer.startTime??0)&&(layer.endTime==null||time<layer.endTime);}
export function validateTiming(layer){
  if(layer.startTime!=null&&(!Number.isFinite(layer.startTime)||layer.startTime<0))throw new Error('Invalid overlay start time.');
  if(layer.endTime!=null&&(!Number.isFinite(layer.endTime)||layer.endTime<=(layer.startTime??0)))throw new Error('Overlay end must be after its start.');
}
export function trimTiming(layer,edge,time,duration){
  const minimum=Math.min(.01,duration),start=Math.min(layer.startTime??0,Math.max(0,duration-minimum)),end=Math.min(layer.endTime??duration,duration);
  return edge==='start'?{startTime:Math.max(0,Math.min(end-minimum,time)),endTime:layer.endTime??null}:{startTime:start,endTime:Math.min(duration,Math.max(start+minimum,time))};
}
