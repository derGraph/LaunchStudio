export function estimatedExportBytes(duration,videoBitrate,audioBitrate=0) {
  if(![duration,videoBitrate,audioBitrate].every(Number.isFinite)||duration<0||videoBitrate<0||audioBitrate<0)return null;
  return duration*(videoBitrate+audioBitrate)/8*1.01;
}
export function formatFileSize(bytes) {
  if(bytes===null||!Number.isFinite(bytes))return '—';
  return bytes>=1e9?`${(bytes/1e9).toFixed(2)} GB`:`${(bytes/1e6).toFixed(1)} MB`;
}
