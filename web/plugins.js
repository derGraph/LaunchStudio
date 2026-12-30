import attitude from './plugins/attitude.js';
import {renderChart} from './chart.js';
import {fitTextFont} from './rendering.js';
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
function valueText(value, p) { return value == null ? '—' : typeof value === 'number' ? value.toFixed(Math.min(6,Math.max(0,Number(p.precision)||0))) : String(value); }
registerOverlay({type:'metric', label:'Metric card', description:'A live value with label and unit', defaults:{label:'ALTITUDE', field:'baro_height', unit:'m', precision:1}, controls:[field,label,unit,precision],
  render(ctx, {width:w,height:h,props:p,value}) {
    const left=w*.08,right=w*.92,label=String(p.label??'').toUpperCase(),unit=String(p.unit??'');
    ctx.textAlign='left';ctx.fillStyle=p.color;
    fitTextFont(ctx,label,h*.15,right-left);ctx.fillText(label,left,h*.26);
    // Reserve the unit's actual width before fitting the value into the remaining space.
    fitTextFont(ctx,unit,h*.16,w*.28,500);
    const unitWidth=ctx.measureText(unit).width;
    ctx.fillStyle='#b6c6ce';ctx.textAlign='right';ctx.fillText(unit,right,h*.72);
    const text=valueText(value,p),available=right-left-unitWidth-(unit?w*.04:0);
    ctx.fillStyle='#ffffff';ctx.textAlign='left';fitTextFont(ctx,text,h*.37,available);
    ctx.fillText(text,left,h*.72);
  }});
registerOverlay({type:'text',label:'Text label',description:'A title, note, or watermark',defaults:{text:'FLIGHT TEST 04'},controls:[{key:'text',label:'Text',type:'text'}],render(ctx,{width:w,height:h,props:p}) {
  ctx.fillStyle=p.color; ctx.font=`600 ${h*.4}px system-ui`; ctx.textBaseline='middle'; ctx.fillText(p.text,w*.07,h*.5,w*.86); ctx.textBaseline='alphabetic';
}});
registerOverlay({type:'gauge',label:'Progress gauge',description:'A value within a configurable range',defaults:{field:'bat_soc',label:'BATTERY',unit:'%',precision:0,min:0,max:100},controls:[field,label,unit,precision,{key:'min',label:'Minimum',type:'number'},{key:'max',label:'Maximum',type:'number'}],render(ctx,{width:w,height:h,props:p,value}) {
  ctx.fillStyle='#b6c6ce'; ctx.font=`600 ${h*.15}px system-ui`; ctx.fillText(p.label.toUpperCase(),w*.08,h*.26);
  ctx.fillStyle='#fff'; ctx.font=`600 ${h*.27}px system-ui`; ctx.fillText(`${valueText(value,p)} ${p.unit}`,w*.08,h*.59,w*.84);
  ctx.fillStyle='#33444b'; ctx.fillRect(w*.08,h*.77,w*.84,h*.06);
  const ratio = value == null || p.max <= p.min ? 0 : Math.max(0,Math.min(1,(Number(value)-p.min)/(p.max-p.min)));
  ctx.fillStyle=p.color; ctx.fillRect(w*.08,h*.77,w*.84*ratio,h*.06);
}});
// Signal trace is the single built-in graph overlay.
registerOverlay({
  type:'sparkline',label:'Signal trace',description:'A scrolling signal with a zero baseline and centered current-time line',
  defaults:{field:'acc_y',label:'ACCELERATION',unit:'',window:5,markerColor:'#ffffff',scale:'auto',min:0,max:100},
  controls:[field,label,unit,{key:'window',label:'Visible time span (CSV seconds)',type:'number',min:.1,max:3600,step:.1},{key:'markerColor',label:'Marker color',type:'color'},{key:'scale',label:'Vertical scale',type:'select',options:[{value:'auto',label:'Automatic · entire recording'},{value:'fixed',label:'Fixed range'}]},{key:'min',label:'Minimum (fixed range)',type:'number',step:.1},{key:'max',label:'Maximum (fixed range)',type:'number',step:.1}],
  render:renderChart,
});

registerOverlay(attitude);

export function migrateLegacyOverlays(layers) {
  for(const layer of layers){
    if(layer?.type!=='chart')continue;
    layer.type='sparkline';
    if(layer.name==='Scrolling chart')layer.name='Signal trace';
  }
}
