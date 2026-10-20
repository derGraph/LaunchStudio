// Binary media stays in Blob slices, avoiding base64 expansion of large videos.
const MAGIC='TELEMETRY-PROJECT-1\n';
const MAX_MANIFEST=16*1024*1024;
export function packProject(project,assets={}) {
  const entries=[],parts=[];
  for(const kind of ['video','csv']){
    const file=assets[kind];if(!file)continue;
    entries.push({kind,name:project[kind]?.name||file.name||kind,type:file.type,size:file.size});parts.push(file);
  }
  const manifest=new Blob([JSON.stringify({project,entries})]);
  if(manifest.size>MAX_MANIFEST)throw new Error('Project settings are too large.');
  const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,manifest.size);
  return new Blob([MAGIC,length,manifest,...parts],{type:'application/octet-stream'});
}
export async function unpackProject(file) {
  if(await file.slice(0,MAGIC.length).text()!==MAGIC)return {project:JSON.parse(await file.text()),assets:{}};
  const prefix=MAGIC.length+4;
  if(file.size<prefix)throw new Error('Truncated project file.');
  const length=new DataView(await file.slice(MAGIC.length,prefix).arrayBuffer()).getUint32(0);
  if(length>MAX_MANIFEST||prefix+length>file.size)throw new Error('Invalid project manifest.');
  const {project,entries}=JSON.parse(await file.slice(prefix,prefix+length).text());
  if(!Array.isArray(entries)||entries.length>2)throw new Error('Invalid project assets.');
  const assets={};let offset=prefix+length;
  for(const entry of entries){
    if(!['video','csv'].includes(entry.kind)||assets[entry.kind]||typeof entry.name!=='string'||typeof entry.type!=='string'||!Number.isSafeInteger(entry.size)||entry.size<0||offset+entry.size>file.size)throw new Error('Invalid project asset.');
    assets[entry.kind]=new File([file.slice(offset,offset+entry.size)],entry.name,{type:entry.type});offset+=entry.size;
  }
  if(offset!==file.size)throw new Error('Unexpected project file data.');
  return {project,assets};
}
