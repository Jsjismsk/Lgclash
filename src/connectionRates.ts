export type Sample = {
  time: number;
  download: number;
  upload: number;
  start?: string;
  downloadRate?: number;
  uploadRate?: number;
};

export function measure(time: number, download: number, upload: number, previous?: Sample, start?: string): Sample {
  const current = { time, download, upload, start };
  if (!previous || previous.start !== start) return current;
  const seconds = (time - previous.time) / 1000;
  // Closing a connection may cause a second read just after the scheduled poll.
  // Preserve the baseline unless the counters have restarted.
  if (seconds < .25) return download < previous.download || upload < previous.upload ? current : previous;
  return {
    ...current,
    downloadRate: download >= previous.download ? (download - previous.download) / seconds : undefined,
    uploadRate: upload >= previous.upload ? (upload - previous.upload) / seconds : undefined,
  };
}

export type TrafficOrder = "start" | "total" | "download" | "upload" | "downloadRate" | "uploadRate";

export function trafficValue(item: { upload?: number; download?: number }, sample: Sample | undefined, order: TrafficOrder, start: number) {
  if (order === "start") return start;
  if (order === "total") return (item.upload ?? 0) + (item.download ?? 0);
  if (order === "upload" || order === "download") return item[order] ?? 0;
  return sample?.[order] ?? NaN;
}

export function compareTraffic(a: number, b: number, descending: boolean) {
  // First samples and reset counters have no speed yet. Always put them last.
  return Number(Number.isFinite(b)) - Number(Number.isFinite(a)) || (descending ? b - a : a - b) || 0;
}

export type SortValue = number | string | undefined
const names = new Intl.Collator(undefined, {numeric:true, sensitivity:"base"})

// Compare raw values, not rounded labels such as "9 MB" and "92 KB". Map
// once per snapshot so parsing a timestamp or resolving an app runs once.
export function orderRows<Row>(rows:readonly Row[], read:(row:Row)=>SortValue, descending:boolean) {
  const entries=rows.map(row=>({row,value:read(row)}))
  entries.sort(({value:a},{value:b})=>{
    const emptyA=a==null || a==="" || (typeof a==="number" && !Number.isFinite(a))
    const emptyB=b==null || b==="" || (typeof b==="number" && !Number.isFinite(b))
    if(emptyA || emptyB)return Number(emptyA)-Number(emptyB)
    if(typeof a==="number"&&typeof b==="number")return compareTraffic(a,b,descending)
    return names.compare(String(a),String(b))*(descending?-1:1)
  })
  return entries.map(entry=>entry.row)
}
