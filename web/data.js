export function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = [';', '\t', ','].sort((a,b) => firstLine.split(b).length-firstLine.split(a).length)[0];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i+1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === delimiter && !quoted) { row.push(cell); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i+1] === '\n') i++;
      row.push(cell); if (row.some(v => v.trim())) rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted field.');
  row.push(cell); if (row.some(v => v.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV needs headers and at least one data row.');
  const headers = rows.shift().map(v => v.trim());
  if (new Set(headers).size !== headers.length || headers.some(v => !v)) throw new Error('CSV headers must be unique and nonempty.');
  return {headers, rows};
}

export function buildSeries(csv, timeColumn, unit) {
  const index = csv.headers.indexOf(timeColumn), scale = {s:1, ms:1e-3, us:1e-6, iso:1}[unit];
  if (index < 0 || !scale) throw new Error('Choose a valid timestamp column and unit.');
  const records = csv.rows.map(row => ({row, time: unit === 'iso' ? Date.parse(row[index]) / 1000 : row[index]?.trim() ? Number(row[index]) * scale : NaN})).filter(r => Number.isFinite(r.time)).sort((a,b) => a.time-b.time);
  if (!records.length) throw new Error('No valid timestamps in this column.');
  const origin = records[0].time;
  const fields = Object.fromEntries(csv.headers.filter(h => h !== timeColumn).map(h => [h, []]));
  for (const {row, time} of records) csv.headers.forEach((h,i) => {
    if (h === timeColumn || !row[i]?.trim()) return;
    const raw = row[i].trim(), number = Number(raw);
    fields[h].push({t: time-origin, v: Number.isFinite(number) ? number : raw});
  });
  return {fields, duration: records.at(-1).time-origin, origin, count: records.length};
}

export function sample(points, time, interpolate = true) {
  if (!points?.length || time < points[0].t) return null;
  let lo = 0, hi = points.length;
  while (lo < hi) { const mid = (lo+hi) >>> 1; if (points[mid].t <= time) lo = mid+1; else hi = mid; }
  const a = points[lo-1], b = points[lo];
  if (interpolate && b && typeof a.v === 'number' && typeof b.v === 'number' && b.t > a.t) return a.v + (b.v-a.v)*(time-a.t)/(b.t-a.t);
  return a.v;
}

export const dataTime = (videoTime, sync) => (videoTime - sync.videoAnchor) * sync.rate + sync.dataAnchor;

export function referenceValue(value, mode, launchHeight) {
  return mode === 'launch' ? (typeof value === 'number' ? value - launchHeight : null) : value;
}
