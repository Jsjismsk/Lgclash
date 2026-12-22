// The two platforms expose different snapshots. Convert only display fields
// needed for the selected grouping. Never store the snapshot or send it out.
export type Metric = {
  upload?: number;
  download?: number;
  duration?: number;
  failed?: boolean;
};

export type BreakdownOrder = "traffic" | "count" | "duration";
export type BreakdownRow = {
  key: string;
  count: number;
  upload: number;
  download: number;
  failures: number;
  duration: number;
  timed: number;
};

export function canonicalHost(host?: string) {
  return host?.trim().replace(/\.$/, "").toLowerCase() ?? "";
}

function emptyMetrics(key: string): BreakdownRow {
  return { key, count: 0, upload: 0, download: 0, failures: 0, duration: 0, timed: 0 };
}

function positive(value?: number) {
  return value != null && Number.isFinite(value) && value > 0 ? value : 0;
}

function add(bucket: BreakdownRow, item: Metric) {
  bucket.count++;
  bucket.upload += positive(item.upload);
  bucket.download += positive(item.download);
  if (item.failed) bucket.failures++;
  if (item.duration != null && Number.isFinite(item.duration) && item.duration >= 0) {
    bucket.duration += item.duration;
    bucket.timed++;
  }
}

export function meanDuration(row: BreakdownRow) {
  return row.timed ? Math.round(row.duration / row.timed) : undefined;
}

export function breakdown<T>(
  rows: readonly T[], key: (item: T) => string, metric: (item: T) => Metric, order?: BreakdownOrder,
) {
  const groups = new Map<string, BreakdownRow>();
  const total = emptyMetrics("");
  for (const item of rows) {
    const id = key(item);
    let row = groups.get(id);
    if (!row) {
      row = emptyMetrics(id);
      groups.set(id, row);
    }
    const values = metric(item);
    add(row, values);
    add(total, values);
  }
  const amount = (row: BreakdownRow) => {
    if (order === "count") return row.count;
    if (order === "duration") return row.timed ? row.duration / row.timed : -1;
    return row.upload + row.download;
  };
  const ranked = [...groups.values()];
  if(order)ranked.sort((a, b) =>
    amount(b) - amount(a) || b.count - a.count || a.key.localeCompare(b.key));
  return { total, ranked };
}
