import {fitTextFont} from './rendering.js';

// Cache bounds for the entire recording, rather than changing axes every frame.
export function createChartRangeProvider(series, nodes, sample) {
  const cache=new Map(),graph=new Map(nodes.map(node=>[node.id,node]));
  return field=>{
    if(cache.has(field))return cache.get(field);
    let min=0,max=0,found=false;
    const include=value=>{if(typeof value==='number'&&Number.isFinite(value)){min=Math.min(min,value);max=Math.max(max,value);found=true;}};
    if(field==='parameter:missionTime'){include(sample(field,0));include(sample(field,series?.duration||0));}
    else if(!field?.startsWith('node:'))for(const point of series?.fields[field]||[])include(point.v);
    else {
      const times=new Set([0,series?.duration||0]),visited=new Set();
      function visit(id){
        if(visited.has(id))return;visited.add(id);
        const node=graph.get(id);if(!node)return;
        for(const input of [node.a,node.b]){
          if(input?.kind==='node')visit(input.value);
          else if(input?.kind==='field')for(const point of series?.fields[input.value]||[])times.add(point.t);
        }
      }
      visit(field.slice(5));
      for(const time of times)include(sample(field,time));
    }
    const range=found?{min,max}:{min:0,max:1};cache.set(field,range);return range;
  };
}

export function chartWindow(time, props, sample, count=240, recordingRange=null) {
  const span=Math.max(.1,Number(props.window)||10);
  const marker=.5;
  const start=time-span*marker;
  // Anchor samples to the CSV clock so peaks translate instead of changing shape.
  const step=span/count,first=Math.floor(start/step),last=Math.ceil((start+span)/step);
  const points=Array.from({length:last-first+1},(_,i)=>{
    const t=(first+i)*step,value=sample(props.field,t);
    return {x:(t-start)/span,t,value:typeof value==='number'&&Number.isFinite(value)?value:null};
  });
  const current=sample(props.field,time), value=typeof current==='number'&&Number.isFinite(current)?current:null;
  const values=points.filter(p=>p.value!==null).map(p=>p.value);
  if(value!==null)values.push(value);
  // Include the true zero baseline in automatic ranges, even for one-sided signals.
  let min=values.length?Math.min(0,...values):0,max=values.length?Math.max(0,...values):1;
  if(recordingRange){min=recordingRange.min;max=recordingRange.max;}
  if(props.scale==='fixed'&&Number.isFinite(props.min)&&Number.isFinite(props.max)&&props.max>props.min){min=props.min;max=props.max;}
  else {const padding=(max-min||Math.max(1,Math.abs(min)*.1))*.1;min-=padding;max+=padding;}
  return {start,span,marker,points,value,min,max};
}

function axisLabel(value) {
  if(value===0)return '0';
  return Math.abs(value)<.01?value.toExponential(1):Number(value.toPrecision(3)).toString();
}

export function renderChart(ctx,{width:w,height:h,props:p,time,sample,sampleChart=sample,getChartRange}) {
  const fixed=p.scale==='fixed'&&Number.isFinite(p.min)&&Number.isFinite(p.max)&&p.max>p.min;
  const model=chartWindow(time,p,sampleChart,240,fixed?null:getChartRange?.(p.field)),left=w*.14,right=w*.86,top=h*.25,bottom=h*.78;
  const x=f=>left+(right-left)*f,y=v=>bottom-(v-model.min)/(model.max-model.min)*(bottom-top);
  const label=(text,px,py,size,maxWidth)=>{fitTextFont(ctx,text,size,maxWidth,600);ctx.fillText(text,px,py);};
  ctx.fillStyle=p.color;label(p.label||'CHART',w*.06,h*.15,h*.105,w*.45);
  ctx.textAlign='right';ctx.fillStyle='#ffffff';label(model.value===null?'—':`${model.value.toFixed(2)} ${p.unit||''}`,right,h*.15,h*.105,w*.34);
  for(let i=0;i<=2;i++){
    const value=model.min+(model.max-model.min)*i/2,py=y(value);
    if(model.min<=0&&model.max>=0&&Math.abs(py-y(0))<h*.075)continue;
    ctx.strokeStyle='#63778066';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(right,py);ctx.stroke();
    ctx.fillStyle='#e2eaee';label(axisLabel(value),left-w*.02,py+h*.025,h*.085,w*.11);
  }
  if(model.min<=0&&model.max>=0){
    ctx.save();ctx.strokeStyle='#c1cdd2';ctx.lineWidth=Math.max(1,w/600);ctx.setLineDash([w*.012,w*.008]);
    ctx.beginPath();ctx.moveTo(left,y(0));ctx.lineTo(right,y(0));ctx.stroke();ctx.restore();
    ctx.fillStyle='#ffffff';label('0',left-w*.02,y(0)+h*.025,h*.085,w*.11);
  }
  ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
  // Scale stroke widths with the card so they survive downscaled playback.
  const traceWidth=Math.max(2.5,w/110);
  ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();let connected=false;
  for(const point of model.points){if(point.value===null){connected=false;continue;}if(connected)ctx.lineTo(x(point.x),y(point.value));else ctx.moveTo(x(point.x),y(point.value));connected=true;}
  ctx.strokeStyle='#000000cc';ctx.lineWidth=traceWidth+Math.max(2,w/220);ctx.stroke();
  ctx.strokeStyle=p.color;ctx.lineWidth=traceWidth;ctx.stroke();ctx.restore();
  // The marker is fixed in the frame; only the sampled time window moves.
  const nowX=w/2;
  ctx.beginPath();ctx.moveTo(nowX,top);ctx.lineTo(nowX,bottom);
  ctx.strokeStyle='#00000099';ctx.lineWidth=Math.max(4,w/150);ctx.stroke();
  ctx.strokeStyle=p.markerColor||'#ffffff';ctx.lineWidth=Math.max(2,w/300);ctx.stroke();
  if(model.value!==null&&model.value>=model.min&&model.value<=model.max){ctx.fillStyle=p.markerColor||'#ffffff';ctx.beginPath();ctx.arc(x(model.marker),y(model.value),Math.max(2,w*.006),0,Math.PI*2);ctx.fill();}
  for(const fraction of [0,.5,1]){const offset=(fraction-model.marker)*model.span;ctx.fillStyle='#e2eaee';ctx.textAlign=fraction===0?'left':fraction===1?'right':'center';label(`${offset>0?'+':''}${offset.toFixed(1)} s`,x(fraction),h*.94,h*.085,w*.3);}
  ctx.textAlign='left';
}
