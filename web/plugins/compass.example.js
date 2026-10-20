// Load this file using Add overlay → Load overlay plugin.
export default {
  type:'compass',label:'Heading compass',description:'An example plugin driven by a CSV field or calculation',
  defaults:{field:'gps_heading',label:'HEADING'},
  controls:[{key:'field',label:'Heading field',type:'field'},{key:'label',label:'Label',type:'text'}],
  render(ctx,{width:w,height:h,props,value}) {
    ctx.fillStyle=props.color;ctx.font=`600 ${h*.14}px system-ui`;ctx.fillText(props.label,w*.06,h*.23);
    ctx.fillStyle='#fff';ctx.font=`600 ${h*.26}px system-ui`;ctx.fillText(typeof value==='number'?`${value.toFixed(1)}°`:'—',w*.06,h*.65,w*.55);
    const x=w*.78,y=h*.53,r=Math.min(w*.15,h*.33);
    ctx.strokeStyle='#657d85';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
    if(typeof value!=='number')return;
    const angle=(value-90)*Math.PI/180;ctx.strokeStyle=props.color;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(angle)*r,y+Math.sin(angle)*r);ctx.stroke();
  }
};
