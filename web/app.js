import {overlayActive,validateTiming,trimTiming} from './overlay-timing.js';
import {createHistory} from './history.js';
import {snapOverlay,drawAlignmentGuides,overlayGuides} from './guides.js';
import {parseCSV, buildSeries, sample, dataTime, detectTimeUnit} from './data.js';
import {registry, registerOverlay, migrateLegacyOverlays} from './plugins.js';
import {operations, validateNodes, createEvaluator, parseEnumMappings, ensureGroundHeightNode, migrateHeightReferences} from './nodes.js';
import {fillOverlayBackground} from './rendering.js';
import {startVideoRenderer, cacheSamples} from './playback.js';
import {renderFrames} from './export-pipeline.js';
import {estimatedExportBytes,formatFileSize} from './export-settings.js';
import {packProject,unpackProject} from './project-file.js';
import {createProjectStorage,storeAsset,loadAsset} from './project-storage.js';
import {createChartRangeProvider} from './chart.js';
import {resolveVideoSources, previewSize} from './media.js';

const $ = id => document.getElementById(id);
const video = $('video'), canvas = $('preview'), ctx = canvas.getContext('2d');
const state = {nodes:[],layers:[], selected:null, csv:null, series:null, csvName:'', videoName:'', videoURL:'', csvURL:'', sync:{videoAnchor:0,dataAnchor:0,rate:1}, launchHeight:0, launchField:'baro_height', guides:true, timeColumn:'', timeUnit:'us', interpolation:'linear', pendingMapping:null};
let cancelExport=false;
let exportPreferences={codec:'source',encoder:'auto',frameRate:'source',bitrate:null,includeAudio:null};
let projectStorage,autosaveReady=false,activeActions=0,browserAssets={},storedPlugins=[];
function projectSnapshot() {
  return {version:1,video:{name:state.videoName,url:state.videoURL},csv:{name:state.csvName,url:state.csvURL},sync:state.sync,timeColumn:state.timeColumn,timeUnit:state.timeUnit,interpolation:state.interpolation,launchHeight:state.launchHeight,launchField:state.launchField,nodes:state.nodes,layers:state.layers,exportSettings:exportPreferences};
}
const editHistory=createHistory();
let historyMedia='',applyingHistory=false;
function editSnapshot(){return {layers:state.layers,nodes:state.nodes,sync:state.sync,launchHeight:state.launchHeight,launchField:state.launchField,timeColumn:state.timeColumn,timeUnit:state.timeUnit,interpolation:state.interpolation};}
function recordEdit(group){
  if(!autosaveReady||applyingHistory||exporting||activeActions)return;
  const mediaKey=JSON.stringify([videoGeneration,csvGeneration]);
  if(historyMedia!==mediaKey){historyMedia=mediaKey;editHistory.reset(editSnapshot());}
  else editHistory.record(editSnapshot(),group);
}
function applyEdit(snapshot){
  if(!snapshot)return;
  applyingHistory=true;
  try{
    Object.assign(state,snapshot);
    if(!state.layers.some(l=>l.id===state.selected))state.selected=state.layers[0]?.id;
    if(state.csv){state.series=buildSeries(state.csv,state.timeColumn,state.timeUnit);updateDataUI();}
    updateLaunchUI();updateSyncUI();renderLayers();renderInspector();renderNodes();autosave();
  }finally{applyingHistory=false;}
}
for(const event of ['pointerdown','focusin'])document.addEventListener(event,()=>recordEdit(),true);
for(const event of ['input','change','click','pointerup'])document.addEventListener(event,e=>{
  if(event==='input'&&e.target.id==='scrub')return;
  queueMicrotask(()=>{recordEdit(event==='input'?e.target:undefined);if(event==='change'||event==='pointerup')editHistory.endGroup();});
});
document.addEventListener('keydown',e=>{
  if(!(e.ctrlKey||e.metaKey)||e.altKey||!['z','y'].includes(e.key.toLowerCase()))return;
  if(e.target.matches('input,textarea,[contenteditable="true"]'))return;
  if(exporting||activeActions||dragging||trimming||document.querySelector('dialog[open]'))return;
  e.preventDefault();recordEdit();applyEdit(e.key.toLowerCase()==='y'||e.shiftKey?editHistory.redo():editHistory.undo());
});
function autosave(force=false) {
  if(!autosaveReady||((activeActions||exporting)&&force!==true))return;
  try{
    projectStorage.save({...projectSnapshot(),browser:{assets:browserAssets,plugins:storedPlugins,selected:state.selected,guides:state.guides,time:video.currentTime,playback:video.playbackRate,muted:video.muted}});
    if($('autosaveStatus').textContent!=='Saved in browser')$('autosaveStatus').textContent='Saved in browser';
  }catch(error){$('autosaveStatus').textContent='Autosave unavailable';$('autosaveStatus').title=error.message;}
}
async function retainAsset(kind,file) {
  delete browserAssets[kind];
  try{browserAssets[kind]=await storeAsset(kind,file);}
  catch(error){notice(`Project settings will autosave, but ${file.name} could not be stored. Reimport it after refreshing. ${error.message}`,true);}
}
for(const event of ['input','change','click','pointerup','keyup'])document.addEventListener(event,()=>queueMicrotask(autosave));
window.addEventListener('pagehide',autosave);
document.addEventListener('visibilitychange',()=>{if(document.hidden)autosave();});
setInterval(autosave,1000);
let evaluationSeries,evaluationKey,evaluationResolve,chartRangeProvider,chartSample,evaluationRevision=0;
function evaluator() {
  const key=JSON.stringify([state.nodes,state.launchHeight,state.interpolation,state.sync]);
  if(!evaluationResolve||evaluationSeries!==state.series||evaluationKey!==key){
    evaluationSeries=state.series;evaluationKey=key;
    evaluationRevision++;
    const series=state.series,interpolation=state.interpolation;
    evaluationResolve=createEvaluator(state.nodes,(field,t,hold=false)=>series&&t>=0&&t<=series.duration?sample(series.fields[field],t,!hold&&interpolation==='linear'):null,{launchHeight:state.launchHeight,sync:{...state.sync}});
    chartRangeProvider=createChartRangeProvider(series,state.nodes,evaluationResolve);
    chartSample=cacheSamples(evaluationResolve);
  }
  return evaluationResolve;
}
let media = [], videoObjectURL, csvGeneration = 0, videoGeneration = 0, exporting = false, toastTimer, pluginURLs = [], paintErrors = new Set();
const icons = {metric:'▤', text:'T', gauge:'◒', sparkline:'⌁'};
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const timecode = t => {t=Number.isFinite(t)?Math.max(0,t):0;return `${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(3).padStart(6,'0')}`;};
function notice(text, error=false) { $('toast').textContent=text; $('toast').style.background=error?'#f0c0b5':'#e3eddd'; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').classList.remove('show'),5000); $('status').textContent=text; }
function action(fn) {return async (...args)=>{activeActions++;if(autosaveReady)$('autosaveStatus').textContent='Saving…';try {await fn(...args);} catch(error){console.error(error);notice(error.message,true);}finally{activeActions--;recordEdit();autosave();}};}
function groundHeightNode() {return ensureGroundHeightNode(state.nodes,state.launchField);}
function selected() {return state.layers.find(x=>x.id===state.selected);}
function rawFields() {return Object.keys(state.series?.fields||{}).filter(f=>state.series.fields[f].length);}
function fieldNames() {return ['parameter:missionTime',...rawFields(),...state.nodes.map(n=>'node:'+n.id)];}
function fieldLabel(key) {if(key==='parameter:missionTime')return 'Mission time (s)';return key?.startsWith('node:')?'ƒ '+(state.nodes.find(n=>n.id===key.slice(5))?.name||'Missing node'):key;}

function syncTime() {return dataTime(video.currentTime,state.sync);}
function download(blob,name) {const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function setTab(name) {document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));$('elementPanel').hidden=name!=='element';$('syncPanel').hidden=name!=='sync';$('nodesPanel').hidden=name!=='nodes';if(name==='nodes')renderNodes();}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));

function renderLayers() {
  renderOverlayTimeline();
  $('layers').innerHTML=state.layers.map((l,i)=>`<div class="layer ${l.id===state.selected?'selected':''}" data-id="${esc(l.id)}" tabindex="0" role="button" aria-label="Select ${esc(l.name)}"><span class="layer-symbol">${icons[l.type]||'◇'}</span><span class="layer-info"><strong>${esc(l.name)}</strong><small>${esc(fieldLabel(l.props.field)||registry.get(l.type)?.label||l.type)}</small></span><button data-visibility="${esc(l.id)}" title="${l.visible?'Hide':'Show'} layer">${l.visible?'◉':'○'}</button><span class="muted" style="font-size:9px">${String(i+1).padStart(2,'0')}</span></div>`).join('');
  $('layers').querySelectorAll('.layer').forEach(el=>{const choose=()=>{state.selected=el.dataset.id;renderLayers();renderInspector();setTab('element');};el.onclick=choose;el.onkeydown=e=>{if(e.key==='Enter')choose();};});
  $('layers').querySelectorAll('[data-visibility]').forEach(el=>el.onclick=e=>{e.stopPropagation();const l=state.layers.find(l=>l.id===el.dataset.visibility);l.visible=!l.visible;renderLayers();renderInspector();});
}
let trimming=false;
function renderOverlayTimeline(){
  if(trimming)return;
  const host=$('overlayTimeline'),controls=$('overlayTimingControls'),duration=video.duration;
  host.innerHTML='';controls.innerHTML='';
  if(!Number.isFinite(duration)||duration<=0)return;
  for(const layer of state.layers){
    const row=document.createElement('div');row.className='overlay-time-row';
    const name=document.createElement('button');name.className='overlay-time-name';name.textContent=layer.name;name.title=layer.name;name.onclick=()=>{state.selected=layer.id;renderLayers();renderInspector();};
    const track=document.createElement('div');track.className='overlay-time-track';
    const bar=document.createElement('div');bar.className='overlay-time-bar'+(layer.id===state.selected?' selected':'')+(!layer.visible?' disabled':'');
    const paint=()=>{const start=Math.min(duration,layer.startTime??0),end=Math.min(duration,layer.endTime??duration);bar.style.left=`${start/duration*100}%`;bar.style.width=`${Math.max(0,end-start)/duration*100}%`;bar.title=`${layer.name}: ${start.toFixed(2)}–${end.toFixed(2)} s`;};paint();
    bar.onclick=()=>{state.selected=layer.id;renderLayers();renderInspector();};
    for(const edge of ['start','end']){
      const handle=document.createElement('button');handle.className='overlay-trim '+edge;handle.title=`Drag ${edge} time`;handle.setAttribute('aria-label',`${layer.name} ${edge} time`);
      handle.onclick=e=>e.stopPropagation();
      handle.onpointerdown=e=>{if(exporting)return;e.preventDefault();e.stopPropagation();recordEdit();trimming=true;state.selected=layer.id;handle.setPointerCapture(e.pointerId);};
      handle.onpointermove=e=>{if(!handle.hasPointerCapture(e.pointerId))return;const rect=track.getBoundingClientRect();Object.assign(layer,trimTiming(layer,edge,(e.clientX-rect.left)/rect.width*duration,duration));paint();};
      const finish=e=>{if(!trimming)return;trimming=false;if(handle.hasPointerCapture(e.pointerId))handle.releasePointerCapture(e.pointerId);recordEdit();autosave();renderLayers();renderInspector();};
      handle.onpointerup=handle.onpointercancel=finish;bar.append(handle);
    }
    const marker=document.createElement('span');marker.className='overlay-playhead';track.append(bar,marker);row.append(name,track);host.append(row);
  }
  const layer=selected();if(!layer)return;
  controls.innerHTML=`<span>VIDEO SECONDS</span><label>Show from <input id="overlayStart" type="number" min="0" step="0.01" value="${layer.startTime??0}"></label><label>Hide at <input id="overlayEnd" type="number" min="0" step="0.01" placeholder="Video end" value="${layer.endTime??''}"></label><button id="overlayStartHere">Start here</button><button id="overlayEndHere">End here</button><button id="overlayAllTime">Full video</button>`;
  const change=(key,value)=>{const candidate={...layer,[key]:value};try{validateTiming(candidate);}catch(error){notice(error.message,true);renderOverlayTimeline();return;}layer[key]=value;renderOverlayTimeline();};
  $('overlayStart').onchange=e=>change('startTime',e.target.value===''?0:e.target.valueAsNumber);
  $('overlayEnd').onchange=e=>change('endTime',e.target.value===''?null:e.target.valueAsNumber);
  $('overlayStartHere').onclick=()=>change('startTime',video.currentTime);
  $('overlayEndHere').onclick=()=>change('endTime',video.currentTime);
  $('overlayAllTime').onclick=()=>{delete layer.startTime;delete layer.endTime;renderOverlayTimeline();};
}
function control(c,prefix, value) {
  const id=`prop-${prefix}-${c.key}`, attrs=`id="${esc(id)}" data-prop="${esc(c.key)}" data-group="${prefix}"`;
  let input;
  if(c.type==='field') input=`<select ${attrs}><option value="">Choose a field…</option>${[...new Set([value,...fieldNames()].filter(Boolean))].map(f=>`<option value="${esc(f)}" ${f===value?'selected':''}>${esc(fieldLabel(f))}${state.series&&!fieldNames().includes(f)?' (missing)':''}</option>`).join('')}</select>`;
  else if(c.type==='select') input=`<select ${attrs}>${c.options.map(o=>`<option value="${esc(o.value)}" ${o.value===value?'selected':''}>${esc(o.label)}</option>`).join('')}</select>`;
  else input=`<input ${attrs} type="${['number','color','text'].includes(c.type)?c.type:'text'}" value="${esc(value)}" ${c.min!=null?`min="${c.min}"`:''} ${c.max!=null?`max="${c.max}"`:''} ${c.type==='number'?`step="${c.step??1}"`:''}>`;
  return `<label for="${esc(id)}">${esc(c.label)}${input}</label>`;
}
function renderInspector() {
  const l=selected(), host=$('inspector');$('inspectorEmpty').hidden=!!l;
  if(!l){host.innerHTML='';return;}
  const plugin=registry.get(l.type);
  if(!plugin){host.innerHTML=`<p class="help">Reload the ${esc(l.type)} plugin to edit this overlay. Its settings have been preserved.</p>`;return;}
  host.innerHTML=`<div class="property-heading"><span class="layer-symbol">${icons[l.type]||'◇'}</span><div><strong>${esc(plugin.label)}</strong><small>OVERLAY ELEMENT</small></div></div>${control({key:'name',label:'Layer name',type:'text'},'layer',l.name)}<div class="section-title">CONTENT</div>${plugin.controls.map(c=>control(c,'props',l.props[c.key]??plugin.defaults?.[c.key])).join('')}${l.type==='sparkline'?'<button id="useGroundHeight" class="wide">Use height above ground</button>':''}<div class="section-title spaced">POSITION & SIZE <span>% OF FRAME</span></div><div class="property-grid">${[{key:'x',label:'X position',min:0,max:99},{key:'y',label:'Y position',min:0,max:99},{key:'w',label:'Width',min:5,max:100},{key:'h',label:'Height',min:3,max:100}].map(c=>control({...c,type:'number',step:.1},'layer',Math.round(l[c.key]*1000)/10)).join('')}</div><div class="section-title spaced">APPEARANCE</div><div class="property-grid">${control({key:'color',label:'Accent color',type:'color'},'props',l.props.color)}${control({key:'background',label:'Background',type:'color'},'props',l.props.background)}</div>${control({key:'backgroundOpacity',label:'Background opacity (0 = transparent)',type:'number',min:0,max:1,step:.05},'layer',l.backgroundOpacity??1)}<label class="check-label"><input id="transparentBackground" type="checkbox" ${(l.backgroundOpacity??1)===0?'checked':''}>Transparent background</label>${control({key:'opacity',label:'Opacity',type:'number',min:0,max:1,step:.05},'layer',l.opacity)}<label class="check-label"><input id="layerVisible" type="checkbox" ${l.visible?'checked':''}>Visible in preview & export</label><div class="actions-row"><button id="moveBack">↓ Back</button><button id="moveFront">↑ Front</button></div><div class="actions-row"><button id="duplicate">Duplicate</button><button id="deleteLayer" class="danger">Delete</button></div>`;
  host.querySelectorAll('[data-prop]').forEach(input=>input.oninput=()=>{
    const target=input.dataset.group==='props'?l.props:l,key=input.dataset.prop;
    if(input.type==='number') {
      if(input.value===''||!Number.isFinite(input.valueAsNumber))return;
      let v=input.valueAsNumber;if(input.min!=='')v=Math.max(Number(input.min),v);if(input.max!=='')v=Math.min(Number(input.max),v);
      target[key]=input.dataset.group==='layer'&&['x','y','w','h'].includes(key)?v/100:v;
      constrain(l);
    } else target[key]=input.value;
    if(key==='backgroundOpacity')$('transparentBackground').checked=l.backgroundOpacity===0;
    renderLayers();
  });
  if($('useGroundHeight'))$('useGroundHeight').onclick=()=>{l.props.field='node:'+groundHeightNode().id;l.props.label='HEIGHT ABOVE GROUND';renderLayers();renderInspector();};
  $('transparentBackground').onchange=e=>{l.backgroundOpacity=e.target.checked?0:1;renderInspector();};
  $('layerVisible').onchange=e=>{l.visible=e.target.checked;renderLayers();};
  $('duplicate').onclick=()=>{const copy=structuredClone(l);copy.id=crypto.randomUUID();copy.name+=' copy';copy.x+=.025;copy.y+=.025;constrain(copy);state.layers.push(copy);state.selected=copy.id;renderLayers();renderInspector();};
  $('deleteLayer').onclick=()=>{state.layers=state.layers.filter(x=>x.id!==l.id);state.selected=state.layers.at(-1)?.id;renderLayers();renderInspector();};
  const reorder=delta=>{const i=state.layers.indexOf(l),j=Math.max(0,Math.min(state.layers.length-1,i+delta));state.layers.splice(i,1);state.layers.splice(j,0,l);renderLayers();};
  $('moveBack').onclick=()=>reorder(-1);$('moveFront').onclick=()=>reorder(1);
}
function constrain(l) {l.w=Math.max(.05,Math.min(1,l.w));l.h=Math.max(.03,Math.min(1,l.h));l.x=Math.max(0,Math.min(1-l.w,l.x));l.y=Math.max(0,Math.min(1-l.h,l.y));}
function nodeInput(node, key) {
  const input=node[key]||{kind:'constant',value:0};
  const source=input.kind==='constant'?'constant':input.kind+':'+input.value;
  const options=[{value:'constant',label:'Constant number'},{value:'parameter:launchHeight',label:'Project · launch height'},{value:'parameter:missionTime',label:'Mission time (s)'},...rawFields().map(f=>({value:'field:'+f,label:'CSV · '+f})),...state.nodes.filter(n=>n.id!==node.id).map(n=>({value:'node:'+n.id,label:'ƒ '+n.name}))];
  if(!options.some(o=>o.value===source))options.push({value:source,label:'Missing · '+input.value});
  return `<label>Input ${key.toUpperCase()}<select data-node-input="${key}">${options.map(o=>`<option value="${esc(o.value)}" ${source===o.value?'selected':''}>${esc(o.label)}</option>`).join('')}</select></label>${input.kind==='constant'?`<input aria-label="Constant ${key.toUpperCase()}" data-constant="${key}" type="number" step="any" value="${input.value}">`:''}`;
}
function renderNodes() {
  $('nodeList').innerHTML=state.nodes.map(n=>n.builtin==='height-above-ground'?`<div class="node-card"><div class="node-card-heading"><span>INVISIBLE OUTPUT</span><output data-node-value="${esc(n.id)}">—</output></div><strong>Height above ground</strong><p class="help">${esc(n.a.value||'Choose altitude field')} − launch height. This calculation does not appear on the video. Select its output in any overlay.</p><button class="wide" data-ground-settings>Configure ground reference</button></div>`:`<div class="node-card" data-node-id="${esc(n.id)}"><div class="node-card-heading"><span>ƒ CALCULATION</span><output data-node-value="${esc(n.id)}">—</output></div><label>Node name<input data-node-name type="text" value="${esc(n.name)}"></label><label>Operation<select data-node-operation>${Object.entries(operations).map(([key,op])=>`<option value="${key}" ${n.operation===key?'selected':''}>${esc(op.label)}</option>`).join('')}</select></label>${nodeInput(n,'a')}${operations[n.operation].unary?'':nodeInput(n,'b')}${n.operation==='enum'?`<label>Value = text (one per line)<textarea data-enum-mapping rows="5" spellcheck="false">${esc(n.mapping??'')}</textarea></label><label>Text for unmapped values<input data-enum-fallback type="text" value="${esc(n.fallback??'Unknown')}"></label><p class="help">Enum inputs hold the last sample, even in linear interpolation mode. Display the output with a metric card.</p>`:''}<button class="wide" data-node-delete>Delete node</button></div>`).join('')||'<div class="help">No calculations yet. Try altitude − launch altitude, speed × 3.6, or acceleration magnitude.</div>';
  $('nodeList').querySelectorAll('[data-ground-settings]').forEach(button=>button.onclick=()=>setTab('sync'));
  for(const card of $('nodeList').querySelectorAll('[data-node-id]')){
    const node=state.nodes.find(n=>n.id===card.dataset.nodeId);
    const update=change=>{const previous=structuredClone(node);change();try{validateNodes(state.nodes);}catch(error){Object.assign(node,previous);notice(error.message,true);}renderNodes();renderLayers();renderInspector();};
    card.querySelector('[data-node-name]').oninput=e=>{node.name=e.target.value;renderLayers();renderInspector();};
    card.querySelector('[data-node-operation]').onchange=e=>update(()=>{node.operation=e.target.value;if(node.operation==='enum'){node.mapping??='0 = Idle\n1 = Armed';node.fallback??='Unknown';}});
    const mapping=card.querySelector('[data-enum-mapping]');
    if(mapping){mapping.oninput=e=>{try{parseEnumMappings(e.target.value);node.mapping=e.target.value;e.target.setCustomValidity('');}catch(error){e.target.setCustomValidity(error.message);}};mapping.onchange=e=>{e.target.reportValidity();};card.querySelector('[data-enum-fallback]').oninput=e=>node.fallback=e.target.value;}
    for(const select of card.querySelectorAll('[data-node-input]'))select.onchange=e=>update(()=>{const source=e.target.value,key=e.target.dataset.nodeInput;if(source==='constant')node[key]={kind:'constant',value:0};else {const separator=source.indexOf(':');node[key]={kind:source.slice(0,separator),value:source.slice(separator+1)};}});
    for(const input of card.querySelectorAll('[data-constant]'))input.oninput=e=>{if(Number.isFinite(e.target.valueAsNumber))node[e.target.dataset.constant].value=e.target.valueAsNumber;};
    card.querySelector('[data-node-delete]').onclick=()=>{const dependent=state.nodes.find(n=>n.id!==node.id&&[n.a,...(operations[n.operation].unary?[]:[n.b])].some(input=>input?.kind==='node'&&input.value===node.id));if(dependent){notice(`Disconnect this node from ${dependent.name} before deleting it.`,true);return;}state.nodes=state.nodes.filter(n=>n.id!==node.id);renderNodes();renderLayers();renderInspector();};
  }
}
function addNode() {state.nodes.push({id:crypto.randomUUID(),name:`Calculation ${state.nodes.length+1}`,operation:'subtract',a:{kind:'field',value:rawFields().find(f=>/height|altitude/i.test(f))||rawFields()[0]||''},b:{kind:'parameter',value:'launchHeight'}});renderNodes();renderInspector();}
$('addNode').onclick=addNode;$('addNodeBottom').onclick=addNode;
function addLayer(type, props={}) {
  const p=registry.get(type);const l={id:crypto.randomUUID(),type,name:p.label,x:.06,y:.08+(state.layers.length%5)*.15,w:.42,h:.115,opacity:1,backgroundOpacity:1,visible:true,props:{color:'#b9ef63',background:'#101c22',...p.defaults,...props}};
  if(l.props.field&&!fieldNames().includes(l.props.field))l.props.field=fieldNames()[0]||l.props.field;
  if(type==='attitude'){
    l.h=.3;
    l.w=l.h*canvas.height/canvas.width;
    l.backgroundOpacity=0;
    for(const key of ['w','x','y','z']){
      const name=p.defaults[key];
      const field=rawFields().find(f=>[name,'fli_'+name].includes(f.toLowerCase()));
      if(field && !Object.hasOwn(props,key))l.props[key]=field;
    }
  }
  if(type==='text'){l.w=.7;l.h=.06;} if(type==='sparkline'){l.w=.6;l.h=.14;}
  constrain(l);state.layers.push(l);state.selected=l.id;renderLayers();renderInspector();$('addDialog').close();setTab('element');return l;
}
function showAdd() {$('pluginChoices').innerHTML=[...registry.values()].map(p=>`<button class="plugin-choice" data-type="${esc(p.type)}"><strong>${icons[p.type]||'◇'} &nbsp; ${esc(p.label)}</strong><small>${esc(p.description||'Custom overlay element')}</small></button>`).join('');$('pluginChoices').querySelectorAll('button').forEach(b=>b.onclick=()=>addLayer(b.dataset.type));if(!$('addDialog').open)$('addDialog').showModal();}
$('addLayer').onclick=showAdd;$('addLayerBottom').onclick=showAdd;$('closeDialog').onclick=()=>$('addDialog').close();
$('pluginFile').onchange=action(async e=>{const file=e.target.files[0];if(!file)return;const source=await file.text();const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));try {const module=await import(url);registerOverlay(module.default);storedPlugins=storedPlugins.filter(p=>p.type!==module.default.type);storedPlugins.push({type:module.default.type,source});pluginURLs.push(url);renderInspector();showAdd();notice(`Loaded ${module.default.label}`);}catch(err){URL.revokeObjectURL(url);throw err;}finally{e.target.value='';}});

async function loadVideo(url,name) {
  const generation=++videoGeneration;
  video.pause();const sources=resolveVideoSources(media,url,name);state.videoSources=sources;name=sources.originalName;state.videoName=name;state.videoURL=url.startsWith('blob:')?'':sources.originalURL||url;video.src=sources.previewURL;video.load();
  await new Promise((resolve,reject)=>{const controller=new AbortController(),timer=setTimeout(()=>finish(new Error('Video took too long to load. Try importing it again.')),20000);function finish(err){clearTimeout(timer);controller.abort();err?reject(err):resolve();}video.addEventListener('loadedmetadata',()=>finish(),{once:true,signal:controller.signal});video.addEventListener('error',()=>finish(new Error('This browser cannot decode this video. Try a compatible MP4 or WebM.')),{once:true,signal:controller.signal});});
  if(generation!==videoGeneration)return;
  // A capped render size keeps high-resolution flight footage responsive.
  const size=previewSize(video.videoWidth,video.videoHeight);canvas.width=size.width;canvas.height=size.height;
  canvas.classList.add('loaded');$('emptyState').hidden=true;$('previewName').textContent=name;$('clipName').textContent=name;
  $('videoMeta').textContent=`Preview ${canvas.width} × ${canvas.height} · ${timecode(video.duration)} · export uses original`;$('resolution').textContent=`${canvas.width} × ${canvas.height}`;$('scrub').max=video.duration;
  $('ruler').innerHTML=Array.from({length:6},(_,i)=>`<span>${timecode(video.duration*i/5).slice(0,5)}</span>`).join('');renderOverlayTimeline();notice(`Video ready · ${name}`);
}
async function loadCSV(text,name,url='') {
  const generation=++csvGeneration;
  $('status').textContent='Indexing telemetry…';await new Promise(r=>setTimeout(r,20));
  const csv=parseCSV(text);if(generation!==csvGeneration)return;
  const timeColumn=state.pendingMapping?.column || csv.headers.find(h=>/timestamp|^time$|^time[_ ]|^date/i.test(h))||csv.headers[0];
  const timeUnit=state.pendingMapping?.unit || detectTimeUnit(csv,timeColumn);
  const series=buildSeries(csv,timeColumn,timeUnit);
  state.csv=csv;state.csvName=name;state.csvURL=url;state.timeColumn=timeColumn;state.timeUnit=timeUnit;state.series=series;state.pendingMapping=null;
  updateDataUI();renderInspector();notice(`Telemetry ready · ${series.count.toLocaleString()} samples`);
}
function updateDataUI() {
  $('timeColumn').innerHTML=(state.csv?.headers||[]).map(h=>`<option ${h===state.timeColumn?'selected':''}>${esc(h)}</option>`).join('');$('timeUnit').value=state.timeUnit;$('interpolation').value=state.interpolation;
  $('csvMeta').textContent=`${state.series.count.toLocaleString()} rows · ${rawFields().length} fields · ${state.series.duration.toFixed(2)} s`;
  $('dataClip').textContent=state.csvName;$('dataSummary').textContent=`Data range: 0 – ${state.series.duration.toFixed(3)} s. Values outside this range show —. Sparse fields hold their last value. Text fields always use hold mode. Use hold mode for discrete status channels.`;
  const fields=rawFields().filter(f=>state.series.fields[f].some(p=>typeof p.v==='number'));
  if(!fields.includes(state.launchField))state.launchField=fields.find(f=>/height|altitude/i.test(f))||fields[0]||'';
  groundHeightNode();if(!$('nodesPanel').hidden)renderNodes();
  $('launchField').innerHTML=fields.map(f=>`<option ${f===state.launchField?'selected':''}>${esc(f)}</option>`).join('');updateLaunchUI();
}
function updateLaunchUI() {$('launchHeight').value=state.launchHeight;$('launchReadout').textContent=`Launch reference: ${state.launchHeight.toFixed(3)} · ${state.launchField||'choose altitude field'}`;}
$('launchHeight').oninput=e=>{if(Number.isFinite(e.target.valueAsNumber)){state.launchHeight=e.target.valueAsNumber;$('launchReadout').textContent=`Launch reference: ${state.launchHeight.toFixed(3)}`;}};
$('launchField').onchange=e=>{state.launchField=e.target.value;groundHeightNode();updateLaunchUI();renderLayers();renderInspector();if(!$('nodesPanel').hidden)renderNodes();};
$('captureLaunch').onclick=action(()=>{const time=syncTime();if(!state.series||time<0||time>state.series.duration)throw new Error('Move the playhead inside the CSV data range first.');const value=sample(state.series.fields[state.launchField],time,state.interpolation==='linear');if(typeof value!=='number')throw new Error('There is no numeric altitude sample here. Choose an altitude field and a later timestamp.');state.launchHeight=value;updateLaunchUI();notice(`Launch height captured: ${value.toFixed(3)}. Use the Height above ground node as an overlay source.`);});
function updateSyncUI() {$('videoAnchor').value=state.sync.videoAnchor;$('dataAnchor').value=state.sync.dataAnchor;$('dataRate').value=state.sync.rate;$('missionT0').value=state.sync.missionT0??'';}
for(const [id,key] of [['videoAnchor','videoAnchor'],['dataAnchor','dataAnchor'],['dataRate','rate']]) $(id).oninput=()=>{const value=$(id).valueAsNumber;if(Number.isFinite(value)&&(key!=='rate'||value>0))state.sync[key]=value;};
$('missionT0').oninput=()=>{const input=$('missionT0');if(input.value==='')delete state.sync.missionT0;else if(Number.isFinite(input.valueAsNumber))state.sync.missionT0=input.valueAsNumber;};
$('missionT0Playhead').onclick=()=>{state.sync.missionT0=video.currentTime;updateSyncUI();};
$('usePlayhead').onclick=()=>{state.sync.videoAnchor=video.currentTime;updateSyncUI();};
$('realtime').onclick=()=>{state.sync.rate=1;updateSyncUI();};$('slowmo').onclick=()=>{state.sync.rate=.125;updateSyncUI();};
for(const id of ['timeColumn','timeUnit']) $(id).onchange=action(()=>{if(!state.csv)return;const series=buildSeries(state.csv,$('timeColumn').value,$('timeUnit').value);state.series=series;state.timeColumn=$('timeColumn').value;state.timeUnit=$('timeUnit').value;updateDataUI();renderInspector();});
$('interpolation').onchange=e=>state.interpolation=e.target.value;
$('videoFile').onchange=action(async e=>{const f=e.target.files[0];if(!f)return;const previous=videoObjectURL;videoObjectURL=URL.createObjectURL(f);try{await loadVideo(videoObjectURL,f.name);await retainAsset('video',f);}finally{if(previous)URL.revokeObjectURL(previous);e.target.value='';}});
$('csvFile').onchange=action(async e=>{const f=e.target.files[0];if(f){await loadCSV(await f.text(),f.name);await retainAsset('csv',f);}e.target.value='';});
$('demo').onclick=action(async()=>{
  $('demo').disabled=true;
  try {
    const v=media.find(m=>m.name==='DEMO4_fast.browser.mp4')||media.find(m=>m.name==='DEMO4_fast.mp4')||media.find(m=>/\.(mp4|webm|mov)$/i.test(m.name));const c=media.find(m=>m.name==='DEMO4.csv')||media.find(m=>/\.csv$/i.test(m.name));
    if(!v||!c)throw new Error('No demo media found. Use Import video and Import CSV.');
    const response=await fetch(c.url);if(!response.ok)throw new Error('Could not load demo CSV.');
    await loadCSV(await response.text(),c.name,c.url);await loadVideo(v.url,v.name);
    if(!state.layers.length){addLayer('text',{text:'DEMO 04 / FLIGHT TELEMETRY'});addLayer('metric',{label:'ALTITUDE',field:'baro_height',unit:'m'});addLayer('metric',{label:'VERTICAL SPEED',field:'gps_vert_speed',unit:'m/s'});addLayer('gauge');addLayer('sparkline');state.selected=state.layers[1].id;renderLayers();renderInspector();}
    notice('Demo loaded. Set a sync anchor to align the footage with telemetry.');
  }finally{$('demo').disabled=false;}
});

let lastUIUpdate=-Infinity;
function draw(source=video,target=canvas,mediaTime=source.currentTime,overlayOnly=false) {
  const ctx=target.getContext('2d'),w=target.width,h=target.height;
  ctx.clearRect(0,0,w,h);
  if(!overlayOnly){ctx.fillStyle='#111719';ctx.fillRect(0,0,w,h);if(source.readyState>=2)ctx.drawImage(source,0,0,w,h);}
  const resolve=evaluator(),getChartRange=chartRangeProvider, time=dataTime(mediaTime,state.sync), inRange=state.series&&time>=0&&time<=state.series.duration;
  for(const l of state.layers) {
    if(!overlayActive(l,mediaTime))continue;const plugin=registry.get(l.type);if(!plugin)continue;
    const x=l.x*w,y=l.y*h,width=l.w*w,height=l.h*h;
    ctx.save();ctx.translate(x,y);ctx.globalAlpha=l.opacity;
    ctx.beginPath();ctx.roundRect(0,0,width,height,Math.min(width,height)*.07);fillOverlayBackground(ctx,l);ctx.clip();
    try {plugin.render(ctx,{width,height,props:l.props,time,interpolation:state.interpolation,videoTime:mediaTime,series:inRange?state.series:null,value:resolve(l.props.field,time),launchHeight:state.launchHeight,sample:(field,t=time)=>resolve(field,t),sampleChart:chartSample,getChartRange});}
    catch(error){if(!paintErrors.has(l.type)){paintErrors.add(l.type);notice(`Plugin ${l.type}: ${error.message}`,true);}}
    ctx.restore();
    if(state.guides&&!exporting&&l.id===state.selected){ctx.save();ctx.strokeStyle='#b9ef63';ctx.lineWidth=Math.max(1,w/600);ctx.setLineDash([5,4]);ctx.strokeRect(x,y,width,height);ctx.setLineDash([]);for(const [a,b] of [[x,y],[x+width,y],[x,y+height],[x+width,y+height]]){ctx.fillStyle='#b9ef63';ctx.fillRect(a-3,b-3,6,6);}ctx.restore();}
  }
  if(state.guides&&dragging&&!exporting&&!overlayOnly)drawAlignmentGuides(ctx,w,h,[...overlayGuides(state.layers.filter(l=>overlayActive(l,mediaTime))),...(dragging?.lines||[]).map(line=>({...line,active:true}))],canvas.getBoundingClientRect());
  if(overlayOnly)return;
  const now=performance.now();
  if(!source.paused&&!source.ended&&now-lastUIUpdate<100)return;
  lastUIUpdate=now;
  $('timecode').innerHTML=`${timecode(mediaTime)} <span>/ ${timecode(source.duration)}</span>`;$('scrub').value=source.currentTime;
  $('overlayTimeline').style.setProperty('--playhead',`${Math.max(0,Math.min(100,mediaTime/source.duration*100))}%`);
  $('syncReadout').textContent=`CSV ${time.toFixed(3)} s · ${state.sync.rate}×`;$('sampleState').textContent=!state.series?'NO DATA':inRange?'● DATA IN RANGE':'○ OUTSIDE DATA RANGE';
  if(!$('nodesPanel').hidden)for(const output of $('nodeList').querySelectorAll('[data-node-value]')){const v=resolve('node:'+output.dataset.nodeValue,time);output.textContent=v==null?'—':typeof v==='number'?v.toFixed(3):String(v);}
}
startVideoRenderer(video,time=>{if(!exporting)draw(video,canvas,time);},{revision:()=>{
  // Observe editor changes while paused without repainting an unchanged canvas.
  evaluator();
  return [exporting,!!dragging,dragging?.lines,state.layers,state.selected,state.guides,state.sync,evaluationRevision,csvGeneration,canvas.width,canvas.height,$('nodesPanel').hidden];
}});
video.addEventListener('play',()=>{$('play').textContent='Ⅱ';});video.addEventListener('pause',()=>{$('play').textContent='▶';});
async function togglePlay() {if(!video.src)return;if(video.paused){if(video.currentTime>=video.duration)video.currentTime=0;await video.play();}else video.pause();}
$('play').onclick=action(togglePlay);$('back').onclick=()=>{video.pause();video.currentTime=Math.max(0,video.currentTime-1/60);};$('forward').onclick=()=>{video.pause();video.currentTime=Math.min(video.duration||0,video.currentTime+1/60);};
$('scrub').oninput=e=>{video.currentTime=Number(e.target.value);};$('playback').onchange=e=>video.playbackRate=Number(e.target.value);
$('mute').onclick=()=>{video.muted=!video.muted;$('mute').textContent=video.muted?'Audio off':'Audio on';};$('toggleGuides').onclick=()=>{state.guides=!state.guides;$('toggleGuides').classList.toggle('active',state.guides);};
document.addEventListener('keydown',action(async e=>{if(exporting||$('addDialog').open||['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement.tagName))return;if(e.code==='Space'){e.preventDefault();await togglePlay();}else if(['ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();video.pause();video.currentTime=Math.max(0,Math.min(video.duration||0,video.currentTime+(e.code==='ArrowRight'?1:-1)*(e.shiftKey?1:1/60)));}}));
let dragging;
function pointer(e) {const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};}
canvas.onpointerdown=e=>{if(exporting)return;const p=pointer(e),l=[...state.layers].reverse().find(l=>overlayActive(l,video.currentTime)&&p.x>=l.x&&p.x<=l.x+l.w&&p.y>=l.y&&p.y<=l.y+l.h);state.selected=l?.id;if(l){dragging={id:l.id,dx:p.x-l.x,dy:p.y-l.y};canvas.setPointerCapture(e.pointerId);}renderLayers();renderInspector();};
canvas.onpointermove=e=>{if(!dragging)return;const p=pointer(e),l=state.layers.find(l=>l.id===dragging.id);if(!l)return;const position={x:p.x-dragging.dx,y:p.y-dragging.dy};if(state.guides&&!e.altKey){const snapped=snapOverlay(l,position,state.layers.filter(item=>overlayActive(item,video.currentTime)),canvas.getBoundingClientRect(),dragging.locks);l.x=snapped.x;l.y=snapped.y;dragging.locks=snapped.locks;dragging.lines=snapped.lines;}else{l.x=position.x;l.y=position.y;dragging.locks={};dragging.lines=[];}constrain(l);for(const k of ['x','y']){const input=$(`prop-layer-${k}`);if(input)input.value=(l[k]*100).toFixed(1);}};
canvas.onpointerup=canvas.onpointercancel=()=>dragging=null;

$('saveConfig').onclick=()=>{
  const invalid=$('nodeList').querySelector('textarea:invalid');if(invalid){invalid.reportValidity();notice('Fix enum mappings before saving.',true);return;}
  const project=projectSnapshot();
  project.video.url='';project.csv.url='';
  download(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'flight.config.json');
  notice('Configuration saved without video or CSV. Open project restores it; then import your media.');
};
$('saveProject').onclick=action(async()=>{
  const invalid=$('nodeList').querySelector('textarea:invalid');if(invalid){invalid.reportValidity();notice('Fix enum mappings before saving.',true);return;}
  const button=$('saveProject');button.disabled=true;
  try{
    notice('Saving project with media…');
    const project=structuredClone(projectSnapshot()),assets={},csv=state.csv;
    const videoURL=state.videoSources?.originalURL||state.videoSources?.previewURL;
    if(project.video.name){
      if(!videoURL)throw new Error('Reimport the video before saving it in the project.');
      const response=await fetch(videoURL);if(!response.ok)throw new Error('Could not read the video for saving.');assets.video=await response.blob();project.video.url='';
    }
    if(csv){
      const quote=value=> '"'+String(value).replaceAll('"','""')+'"';
      assets.csv=new Blob([[csv.headers,...csv.rows].map(row=>row.map(quote).join(',')).join('\n')],{type:'text/csv'});project.csv.url='';
    }
    download(packProject(project,assets),'flight.telemetry');
    notice('Project saved with video and CSV. Custom plugins must be loaded separately.');
  }finally{button.disabled=false;}
});
$('loadProject').onclick=()=>$('projectFile').click();
function validateProject(p,local=false) {
  validateNodes(p.nodes||[]);
  if(p.version!==1||!Array.isArray(p.layers)||p.layers.length>200||!p.sync||!['videoAnchor','dataAnchor','rate'].every(k=>Number.isFinite(p.sync[k]))||p.sync.rate<=0)throw new Error('Invalid or unsupported project file.');
  if(p.sync.missionT0!=null&&!Number.isFinite(p.sync.missionT0))throw new Error('Invalid mission T₀.');
  migrateLegacyOverlays(p.layers);
  if(p.launchHeight!=null&&!Number.isFinite(p.launchHeight))throw new Error('Invalid launch height.');
  for(const l of p.layers){validateTiming(l);if(!local&&!registry.has(l.type))throw new Error(`Load the "${l.type}" plugin before opening this project.`);if(!l.props||typeof l.props!=='object'||typeof l.name!=='string'||typeof l.id!=='string'||!['x','y','w','h','opacity'].every(k=>Number.isFinite(l[k])))throw new Error('Invalid overlay in project.');if(l.backgroundOpacity!=null&&!Number.isFinite(l.backgroundOpacity))throw new Error('Invalid background opacity.');l.backgroundOpacity=Math.max(0,Math.min(1,l.backgroundOpacity??1));constrain(l);l.opacity=Math.max(0,Math.min(1,l.opacity));for(const key of ['color','background'])if(!/^#[0-9a-f]{6}$/i.test(l.props[key]))throw new Error('Invalid overlay color.');}
  if(new Set(p.layers.map(l=>l.id)).size!==p.layers.length)throw new Error('Duplicate layer identifiers.');
  for(const item of [p.video,p.csv])if(!local&&item?.url&&!media.some(m=>m.url===item.url))throw new Error('Project references media that is not in this workspace. Import the files first or restore them to the project folder.');
}
async function restoreProject(p,local=false,embedded={}) {
  validateProject(p,local);
  browserAssets=local?(p.browser?.assets||{}):{};
  exportPreferences={codec:'source',encoder:'auto',frameRate:'source',bitrate:null,includeAudio:null,...p.exportSettings};
  const warnings=[];
  let csvFile=embedded.csv,videoFile=embedded.video;
  if(local){
    for(const kind of ['csv','video'])try{const file=p[kind]?.url?null:await loadAsset(browserAssets[kind]);if(kind==='csv')csvFile=file;else videoFile=file;}catch(error){warnings.push(`Could not restore ${kind}: ${error.message}`);}
  }
  for(const kind of ['csv','video'])if(embedded[kind])await retainAsset(kind,embedded[kind]);
  const csvAvailable=p.csv?.url&&media.some(m=>m.url===p.csv.url),videoAvailable=p.video?.url&&media.some(m=>m.url===p.video.url);
  state.pendingMapping=p.timeColumn?{column:p.timeColumn,unit:p.timeUnit}:null;
  if(csvFile){await loadCSV(await csvFile.text(),csvFile.name);}
  else if(csvAvailable){const response=await fetch(p.csv.url);if(!response.ok)throw new Error('Saved CSV is unavailable.');await loadCSV(await response.text(),p.csv.name,p.csv.url);}
  else {state.csv=null;state.series=null;state.csvName=p.csv?.name||'';state.csvURL=p.csv?.url||'';$('csvMeta').textContent=`Reimport ${state.csvName||'a CSV'}`;$('dataClip').textContent='Reattach telemetry';}
  if(videoFile){if(videoObjectURL)URL.revokeObjectURL(videoObjectURL);videoObjectURL=URL.createObjectURL(videoFile);await loadVideo(videoObjectURL,videoFile.name);}
  else if(videoAvailable){await loadVideo(p.video.url,p.video.name);}else {video.pause();video.removeAttribute('src');video.load();state.videoURL=p.video?.url||'';state.videoSources=null;state.videoName=p.video?.name||'';canvas.classList.remove('loaded');$('emptyState').hidden=false;$('videoMeta').textContent=`Reimport ${state.videoName||'a video'}`;}
  state.nodes=p.nodes||[];state.layers=p.layers;state.sync=p.sync;state.launchHeight=p.launchHeight??0;state.launchField=p.launchField||'baro_height';updateLaunchUI();state.timeColumn=p.timeColumn;state.timeUnit=p.timeUnit;state.interpolation=p.interpolation==='hold'?'hold':'linear';
  if(state.csv){state.series=buildSeries(state.csv,state.timeColumn,state.timeUnit);updateDataUI();state.pendingMapping=null;}
  migrateHeightReferences(state.nodes,state.layers,state.launchField);validateNodes(state.nodes);if(!$('nodesPanel').hidden)renderNodes();
  state.selected=state.layers.some(l=>l.id===p.browser?.selected)?p.browser.selected:state.layers[0]?.id;
  if(local){
    state.guides=p.browser?.guides??true;$('toggleGuides').classList.toggle('active',state.guides);
    video.muted=!!p.browser?.muted;$('mute').textContent=video.muted?'Audio off':'Audio on';
    if([.25,.5,1,2].includes(p.browser?.playback)){video.playbackRate=p.browser.playback;$('playback').value=p.browser.playback;}
    if(Number.isFinite(video.duration)&&Number.isFinite(p.browser?.time))video.currentTime=Math.max(0,Math.min(video.duration,p.browser.time));
  }
  updateSyncUI();renderLayers();renderInspector();editHistory.reset(editSnapshot());
  if(p.video?.name&&!videoFile&&!videoAvailable)warnings.push(`Reimport ${p.video.name}`);
  if(p.csv?.name&&!csvFile&&!csvAvailable)warnings.push(`Reimport ${p.csv.name}`);
  if(state.layers.some(l=>!registry.has(l.type)))warnings.push('Reload missing overlay plugins');
  notice((local?'Project restored from browser':'Project opened')+(warnings.length?' · '+warnings.join(' · '):'.'),!!warnings.length);
}
$('projectFile').onchange=action(async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const {project,assets}=await unpackProject(f);
  await restoreProject(project,false,assets);
  autosaveReady=!!projectStorage;
});


function showExportProgress(title,detail,percent=null) {
  $('exportProgressPanel').hidden=false;
  if($('exportProgressTitle').textContent!==title)$('exportProgressTitle').textContent=title;
  $('exportProgressDetail').textContent=detail;
  $('dismissExportProgress').hidden=exporting;
  if(percent===null)$('exportProgress').removeAttribute('value');
  else $('exportProgress').value=percent;
}
$('dismissExportProgress').onclick=()=>{$('exportProgressPanel').hidden=true;};
async function exportRequest(path,body) {
  const response=await fetch('/api/render/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'Export failed.');return result;
}
$('closeExportSettings').onclick=$('cancelExportSettings').onclick=()=>$('exportSettingsDialog').close();
$('exportSettingsForm').onsubmit=e=>{e.preventDefault();if(e.target.reportValidity())$('exportSettingsDialog').close('export');};
async function chooseExportSettings(sources) {
  const dialog=$('exportSettingsDialog');dialog.returnValue='';
  $('exportSettingsFields').disabled=true;$('exportSourceInfo').textContent='Reading original video…';$('exportSizeEstimate').textContent='—';
  const closed=new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='export'),{once:true}));
  dialog.showModal();let name=sources.workspaceOriginal,imported=false;
  try{
    if(!name){
      $('exportSourceInfo').textContent='Reading imported original on the local server…';
      const original=await (await fetch(sources.originalURL)).blob();
      const response=await fetch('/api/render/upload',{method:'POST',headers:{'X-Video-Name':encodeURIComponent(sources.originalName)},body:original});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not upload original.');name=result.name;imported=true;
    }
    if(!dialog.open){if(imported)await exportRequest('discard',{name});return null;}
    const info=await exportRequest('info',{name});
    if(!dialog.open){if(imported)await exportRequest('discard',{name});return null;}
    $('exportSourceInfo').textContent=`${info.width} × ${info.height} · ${info.codec.toUpperCase()} · ${info.rate} fps · ${info.duration.toFixed(1)} s`;
    for(const [id,key] of [['exportCodec','codec'],['exportEncoder','encoder'],['exportFrameRate','frameRate']]){
      const select=$(id);select.value=exportPreferences[key];if(!select.value)select.selectedIndex=0;
    }
    $('exportMatchBitrate').checked=exportPreferences.bitrate==null;
    $('exportBitrate').value=((exportPreferences.bitrate??info.bitrate)/1e6).toFixed(2);
    $('exportAudio').checked=info.hasAudio&&(exportPreferences.includeAudio??!video.muted);$('exportAudio').disabled=!info.hasAudio;
    function updateEstimate(event){
      if(event?.target===$('exportBitrate'))$('exportMatchBitrate').checked=false;
      if($('exportMatchBitrate').checked)$('exportBitrate').value=(info.bitrate/1e6).toFixed(2);
      const bitrate=$('exportMatchBitrate').checked?info.bitrate:$('exportBitrate').valueAsNumber*1e6;
      $('exportSizeEstimate').textContent=formatFileSize(estimatedExportBytes(info.duration,bitrate,$('exportAudio').checked?info.audioBitrate:0));
    }
    $('exportSettingsForm').oninput=updateEstimate;updateEstimate();$('exportSettingsFields').disabled=false;
    if(!await closed){if(imported)await exportRequest('discard',{name});return null;}
    exportPreferences={codec:$('exportCodec').value,encoder:$('exportEncoder').value,frameRate:$('exportFrameRate').value,bitrate:$('exportMatchBitrate').checked?null:Math.round($('exportBitrate').valueAsNumber*1e6),includeAudio:$('exportAudio').checked};
    autosave(true);
    return {name,imported,settings:exportPreferences,muted:!exportPreferences.includeAudio};
  }catch(error){if(dialog.open)dialog.close();if(imported)await exportRequest('discard',{name}).catch(()=>{});throw error;}
}
$('export').onclick=action(async()=>{
  if(exporting){cancelExport=true;$('export').textContent='Cancelling…';showExportProgress('Cancelling export…','Waiting for the current operation to finish.');return;}
  if(!video.src||!Number.isFinite(video.duration))throw new Error('Load a video before exporting.');
  const sources=state.videoSources;
  if(!sources?.originalURL)throw new Error('The original video is missing.');
  const chosen=await chooseExportSettings(sources);if(!chosen)return;
  const wasPaused=video.paused;video.pause();let job,completed=false;
  exporting=true;cancelExport=false;document.body.classList.add('exporting');
  $('export').textContent='Cancel export';$('loadProject').disabled=true;$('saveProject').disabled=true;$('saveConfig').disabled=true;
  showExportProgress('Preparing export…','Reading original video settings.');
  try{
    job=await exportRequest('start',{name:chosen.name,muted:chosen.muted,settings:chosen.settings});
    const output=document.createElement('canvas');output.width=job.width;output.height=job.height;
    notice(`Rendering ${job.codec} MP4 using ${job.encoder} at ${job.width} × ${job.height}, ${job.rate} fps. Every frame is encoded offline.`);
    showExportProgress('Rendering frames · 0%',`0 / ${job.frames.toLocaleString()} frames · ${job.encoder}`,0);
    const renderStarted=performance.now();
    await renderFrames({count:job.frames,cancelled:()=>cancelExport,
      render:async frame=>{
        draw(video,output,frame/job.frameRate,true);
        return new Promise((resolve,reject)=>output.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not render overlay frame.')),'image/png'));
      },
      send:async (frame,png)=>{
        const response=await fetch('/api/render/frame',{method:'POST',headers:{'X-Export-ID':job.id,'X-Frame-Index':String(frame)},body:png});
        if(!response.ok){const result=await response.json();throw new Error(result.error||'Frame encoding failed.');}
      },
      progress:frames=>{
        const percent=frames/job.frames*100,speed=frames/((performance.now()-renderStarted)/1000);
        if(!cancelExport)showExportProgress(`Rendering frames · ${Math.floor(percent)}%`,`${frames.toLocaleString()} / ${job.frames.toLocaleString()} frames · ${speed.toFixed(1)} fps · ${job.encoder}`,percent);
        $('resolution').textContent=`EXPORT ${job.width} × ${job.height} · ${Math.floor(percent)}%`;
      }
    });
    if(cancelExport){showExportProgress('Export cancelled','The unfinished video was discarded.',0);notice('Export cancelled.');return;}
    showExportProgress('Finishing MP4…',`All ${job.frames.toLocaleString()} frames rendered. Finalizing the video file.`);
    $('resolution').textContent='Finishing MP4 encoding…';
    const result=await exportRequest('finish',{id:job.id});completed=true;
    const link=document.createElement('a');link.href=result.url;link.download='flight-overlay.mp4';link.click();
    showExportProgress('Export complete · 100%','Your MP4 is ready. Download started.',100);
    notice(`Exported ${job.codec} MP4 · ${job.width} × ${job.height} · ${job.rate} fps.`);
  }catch(error){
    showExportProgress('Export failed',error.message,0);
    throw error;
  }finally{
    if(job&&!completed)await exportRequest('cancel',{id:job.id}).catch(()=>{});
    if(!job&&chosen.imported)await exportRequest('discard',{name:chosen.name}).catch(()=>{});
    exporting=false;$('dismissExportProgress').hidden=false;document.body.classList.remove('exporting');$('export').textContent='↗ Export video';$('loadProject').disabled=false;$('saveProject').disabled=false;$('saveConfig').disabled=false;
    $('resolution').textContent=`${canvas.width} × ${canvas.height}`;
    if(!wasPaused)video.play().catch(()=>{});
  }
});

async function init() {
  groundHeightNode();
  const response=await fetch('/api/media');if(!response.ok)throw new Error('Could not list workspace media.');media=await response.json();
  if(!media.length)$('demo').hidden=true;renderLayers();renderInspector();
  try{
    projectStorage=createProjectStorage(localStorage);
    const saved=projectStorage.read();
    if(saved){
      storedPlugins=saved.browser?.plugins||[];
      for(const plugin of storedPlugins){
        if(registry.has(plugin.type))continue;
        const url=URL.createObjectURL(new Blob([plugin.source],{type:'text/javascript'}));
        try{const module=await import(url);registerOverlay(module.default);pluginURLs.push(url);}catch(error){URL.revokeObjectURL(url);notice(`Reload plugin ${plugin.type}: ${error.message}`,true);}
      }
      await restoreProject(saved,true);
    }
    autosaveReady=true;
  }catch(error){$('autosaveStatus').textContent='Restore failed';notice(`Browser project could not be restored: ${error.message}. The saved copy has been kept.`,true);}

}
action(init)();
