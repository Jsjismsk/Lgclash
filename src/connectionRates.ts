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
