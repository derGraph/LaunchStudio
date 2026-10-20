import {renderChart} from './chart.js';
// Each plugin owns its defaults, inspector schema, and Canvas 2D renderer.
export const registry = new Map();
export function registerOverlay(plugin) {
  if (!plugin || !/^[a-z][a-z0-9-]*$/.test(plugin.type) || typeof plugin.render !== 'function' || !plugin.label || !Array.isArray(plugin.controls)) throw new Error('Invalid overlay plugin. See README for the interface.');
  const keys=new Set();
  for(const c of plugin.controls){
    if(!c||typeof c.key!=='string'||!c.key||keys.has(c.key)||!['field','text','number','color','select'].includes(c.type)||typeof c.label!=='string')throw new Error('Invalid plugin control schema.');
    if(c.type==='select'&&(!Array.isArray(c.options)||c.options.some(o=>typeof o.value!=='string'||typeof o.label!=='string')))throw new Error('Invalid plugin select options.');
    keys.add(c.key);
  }
  if (registry.has(plugin.type)) throw new Error(`Overlay type "${plugin.type}" is already registered.`);
  registry.set(plugin.type, plugin);
}
const field = {key:'field', label:'CSV field', type:'field'};
const precision = {key:'precision', label:'Decimal places', type:'number', min:0, max:6, step:1};
const label = {key:'label', label:'Label', type:'text'};
const unit = {key:'unit', label:'Unit', type:'text'};
const valueMode = {key:'valueMode',label:'Value reference',type:'select',options:[{value:'raw',label:'Raw CSV value'},{value:'launch',label:'Height above launch'}]};
registerOverlay({
  type:'chart',label:'Scrolling chart',description:'Data scrolling beneath a fixed current-time marker',
  defaults:{field:'baro_height',label:'ALTITUDE',unit:'m',window:10,markerPosition:75,markerColor:'#ffffff',scale:'auto',min:0,max:100},
  controls:[field,label,unit,{key:'window',label:'Visible time span (CSV seconds)',type:'number',min:.1,max:3600,step:.1},{key:'markerPosition',label:'Current-time marker position (%)',type:'number',min:0,max:100,step:1},{key:'markerColor',label:'Marker color',type:'color'},{key:'scale',label:'Vertical scale',type:'select',options:[{value:'auto',label:'Automatic'},{value:'fixed',label:'Fixed range'}]},{key:'min',label:'Minimum (fixed range)',type:'number',step:.1},{key:'max',label:'Maximum (fixed range)',type:'number',step:.1}],
  render:renderChart,
});
function valueText(value, p) { return value == null ? '—' : typeof value === 'number' ? value.toFixed(Math.min(6,Math.max(0,Number(p.precision)||0))) : String(value); }
registerOverlay({type:'metric', label:'Metric card', description:'A live value with label and unit', defaults:{label:'ALTITUDE', field:'baro_height', unit:'m', precision:1,valueMode:'raw'}, controls:[field,label,unit,precision,valueMode],
  render(ctx, {width:w,height:h,props:p,value}) {
    ctx.fillStyle=p.color; ctx.font=`600 ${h*.15}px system-ui`; ctx.fillText(p.label.toUpperCase(), w*.08,h*.26);
    ctx.fillStyle='#ffffff'; ctx.font=`600 ${h*.37}px system-ui`; ctx.fillText(valueText(value,p),w*.08,h*.72,w*.72);
    ctx.fillStyle='#b6c6ce'; ctx.font=`500 ${h*.16}px system-ui`; ctx.textAlign='right'; ctx.fillText(p.unit,w*.92,h*.72); ctx.textAlign='left';
  }});
registerOverlay({type:'text',label:'Text label',description:'A title, note, or watermark',defaults:{text:'FLIGHT TEST 04'},controls:[{key:'text',label:'Text',type:'text'}],render(ctx,{width:w,height:h,props:p}) {
  ctx.fillStyle=p.color; ctx.font=`600 ${h*.4}px system-ui`; ctx.textBaseline='middle'; ctx.fillText(p.text,w*.07,h*.5,w*.86); ctx.textBaseline='alphabetic';
}});
registerOverlay({type:'gauge',label:'Progress gauge',description:'A value within a configurable range',defaults:{field:'bat_soc',label:'BATTERY',unit:'%',precision:0,min:0,max:100,valueMode:'raw'},controls:[field,label,unit,precision,valueMode,{key:'min',label:'Minimum',type:'number'},{key:'max',label:'Maximum',type:'number'}],render(ctx,{width:w,height:h,props:p,value}) {
  ctx.fillStyle='#b6c6ce'; ctx.font=`600 ${h*.15}px system-ui`; ctx.fillText(p.label.toUpperCase(),w*.08,h*.26);
  ctx.fillStyle='#fff'; ctx.font=`600 ${h*.27}px system-ui`; ctx.fillText(`${valueText(value,p)} ${p.unit}`,w*.08,h*.59,w*.84);
  ctx.fillStyle='#33444b'; ctx.fillRect(w*.08,h*.77,w*.84,h*.06);
  const ratio = value == null || p.max <= p.min ? 0 : Math.max(0,Math.min(1,(Number(value)-p.min)/(p.max-p.min)));
  ctx.fillStyle=p.color; ctx.fillRect(w*.08,h*.77,w*.84*ratio,h*.06);
}});
registerOverlay({type:'sparkline',label:'Signal trace',description:'A scrolling chart of a CSV field or calculation',defaults:{field:'acc_y',label:'ACCELERATION',window:5},controls:[field,label,{key:'window',label:'History (seconds)',type:'number',min:.1,max:3600,step:.1}],render(ctx,{width:w,height:h,props:p,time,sample}) {
  ctx.fillStyle=p.color; ctx.font=`600 ${h*.14}px system-ui`; ctx.fillText(p.label.toUpperCase(),w*.07,h*.23);
  const span=Math.max(.1,p.window),visible=[];let min=Infinity,max=-Infinity;
  for(let i=0;i<=180;i++){const t=time-span+span*i/180,v=sample(p.field,t);visible.push({t,v});if(typeof v==='number'){min=Math.min(min,v);max=Math.max(max,v);}}
  if(!Number.isFinite(min))return;
  const range=max-min||1;ctx.strokeStyle=p.color;ctx.lineWidth=2;ctx.beginPath();let connected=false;
  for(const a of visible){if(typeof a.v!=='number'){connected=false;continue;}const x=w*(.07+.86*(a.t-time+span)/span),y=h*(.84-.47*(a.v-min)/range);if(connected)ctx.lineTo(x,y);else ctx.moveTo(x,y);connected=true;}ctx.stroke();
}});
