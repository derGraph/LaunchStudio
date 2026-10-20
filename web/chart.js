export function chartWindow(time, props, sample, count=240) {
  const span=Math.max(.1,Number(props.window)||10);
  const marker=Math.max(0,Math.min(1,(Number(props.markerPosition) || 0)/100));
  const start=time-span*marker;
  const points=Array.from({length:count+1},(_,i)=>{
    const t=start+span*i/count,value=sample(props.field,t);
    return {x:i/count,t,value:typeof value==='number'&&Number.isFinite(value)?value:null};
  });
  const current=sample(props.field,time), value=typeof current==='number'&&Number.isFinite(current)?current:null;
  const values=points.filter(p=>p.value!==null).map(p=>p.value);
  if(value!==null)values.push(value);
  let min=values.length?Math.min(...values):0,max=values.length?Math.max(...values):1;
  if(props.scale==='fixed'&&Number.isFinite(props.min)&&Number.isFinite(props.max)&&props.max>props.min){min=props.min;max=props.max;}
  else {const padding=(max-min||Math.max(1,Math.abs(min)*.1))*.1;min-=padding;max+=padding;}
  return {start,span,marker,points,value,min,max};
}

export function renderChart(ctx,{width:w,height:h,props:p,time,sample}) {
  const model=chartWindow(time,p,sample),left=w*.14,right=w*.95,top=h*.25,bottom=h*.78;
  const x=f=>left+(right-left)*f,y=v=>bottom-(v-model.min)/(model.max-model.min)*(bottom-top);
  ctx.fillStyle=p.color;ctx.font=`600 ${h*.09}px system-ui`;ctx.fillText(p.label||'CHART',w*.06,h*.13,w*.55);
  ctx.textAlign='right';ctx.fillStyle='#ffffff';ctx.fillText(model.value===null?'—':`${model.value.toFixed(2)} ${p.unit||''}`,right,h*.13,w*.34);
  ctx.font=`${h*.065}px system-ui`;
  for(let i=0;i<=2;i++){
    const value=model.min+(model.max-model.min)*i/2,py=y(value);
    ctx.strokeStyle='#63778066';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(right,py);ctx.stroke();
    ctx.fillStyle='#c1cdd2';ctx.fillText(value.toFixed(1),left-w*.02,py+h*.02,w*.11);
  }
  ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
  ctx.strokeStyle=p.color;ctx.lineWidth=Math.max(1.5,w/320);ctx.beginPath();let connected=false;
  for(const point of model.points){if(point.value===null){connected=false;continue;}if(connected)ctx.lineTo(x(point.x),y(point.value));else ctx.moveTo(x(point.x),y(point.value));connected=true;}ctx.stroke();ctx.restore();
  // The marker is fixed in the frame; only the sampled time window moves.
  ctx.strokeStyle=p.markerColor||'#ffffff';ctx.lineWidth=Math.max(1.5,w/400);ctx.beginPath();ctx.moveTo(x(model.marker),top);ctx.lineTo(x(model.marker),bottom);ctx.stroke();
  if(model.value!==null&&model.value>=model.min&&model.value<=model.max){ctx.fillStyle=p.markerColor||'#ffffff';ctx.beginPath();ctx.arc(x(model.marker),y(model.value),Math.max(2,w*.006),0,Math.PI*2);ctx.fill();}
  ctx.textAlign='center';ctx.fillStyle=p.markerColor||'#ffffff';ctx.font=`600 ${h*.065}px system-ui`;ctx.fillText('NOW',x(model.marker),h*.22);
  for(const fraction of [0,.5,1]){const offset=(fraction-model.marker)*model.span;ctx.fillStyle='#c1cdd2';ctx.textAlign=fraction===0?'left':fraction===1?'right':'center';ctx.fillText(`${offset>0?'+':''}${offset.toFixed(1)} s`,x(fraction),h*.92);}
  ctx.textAlign='left';
}
