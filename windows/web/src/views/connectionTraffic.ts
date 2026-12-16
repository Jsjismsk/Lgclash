import type { Connection, ConnectionSnapshot } from "../runtime";
import { measure, compareTraffic, trafficValue, type TrafficOrder, type Sample } from "../../../../src/connectionRates.ts";

// Owned by the shared poller, so returning to Connections never treats a
// cached snapshot as a fresh sample or starts another polling loop.
export function createConnectionReader(load: () => Promise<ConnectionSnapshot>, now = () => performance.now()) {
  let last = new Map<string, Sample>();
  let totals: Sample | undefined;
  let revision = 0;
  return async () => {
    const request = ++revision;
    const data = await load();
    const time = now();
    const rates = new Map<string, Sample>();
    const traffic = measure(time, data.downloadTotal, data.uploadTotal, totals);
    for (const item of data.connections ?? []) {
      rates.set(item.id, measure(time, item.download, item.upload, last.get(item.id), item.start));
    }
    // A superseded request cannot overwrite the next poll's baseline.
    if (request === revision) {
      last = rates;
      totals = traffic;
    }
    return { ...data, rates, traffic };
  };
}

export type ConnectionOrder = TrafficOrder;

// Destination and the disconnect action are structural, never preferences.
export const optionalColumns = ["network", "chain", "rule", "download", "upload", "downloadRate", "uploadRate", "total", "start"] as const;
export type ConnectionColumn = typeof optionalColumns[number];
const columnsKey = "lgclash.connections.columns.v1";

export function loadColumns(): readonly ConnectionColumn[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(columnsKey) ?? "null");
    if (Array.isArray(value)) {
      const selected = optionalColumns.filter((column) => value.includes(column));
      if (selected.length) return selected;
    }
  } catch { /* Browser storage may be unavailable in a local WebView. */ }
  return optionalColumns;
}

export function saveColumns(columns: readonly ConnectionColumn[]) {
  try {
    if (columns.length === optionalColumns.length) localStorage.removeItem(columnsKey);
    else localStorage.setItem(columnsKey, JSON.stringify(columns));
    return true;
  } catch {
    return false;
  }
}

export function changeColumn(columns: readonly ConnectionColumn[], column: ConnectionColumn, checked: boolean) {
  const next = optionalColumns.filter((key) => key === column ? checked : columns.includes(key));
  return next.length ? next : columns;
}

export interface FrozenTable {
  connections: ConnectionSnapshot["connections"];
  rates: ReadonlyMap<string, Sample>;
  session?: number;
  time: string;
}

// Only a successful user-initiated close edits a frozen table. Do not mutate
// the shared snapshot, whose counters are also feeding the live dashboard.
export function removeFromFrozen(table: FrozenTable | undefined, session: number | undefined, id?: string) {
  if (!table || table.session !== session) return table;
  if (!id) return { ...table, connections: [], rates: new Map<string, Sample>() };
  const rates = new Map(table.rates);
  rates.delete(id);
  return { ...table, connections: table.connections?.filter((row) => row.id !== id) ?? [], rates };
}

export function destination(connection: Connection, unknown: string) {
  const { host, destinationIP, destinationPort } = connection.metadata;
  const target = host || destinationIP || unknown;
  const address = target.includes(":") && !target.startsWith("[") ? `[${target}]` : target;
  return destinationPort ? `${address}:${destinationPort}` : address;
}

// Bound the number of table rows updated by each sample. Page only after
// filtering and sorting, so the largest transfers are always discoverable.
export function connectionPage<T>(sorted: readonly T[], requested: number) {
  const size = 60;
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const page = Math.max(0, Math.min(pages - 1, requested));
  const offset = page * size;
  return { page, pages, rows: sorted.slice(offset, offset + size) };
}

export function sortConnections(items: Connection[], rates: ReadonlyMap<string, Sample>, order: ConnectionOrder, descending: boolean) {
  return items.map((item) => {
    const start = Date.parse(item.start);
    const total = item.download + item.upload;
    const sample = rates.get(item.id);
    return { item, start, total, sample, value: trafficValue(item, sample, order, start) };
  }).sort((a, b) => {
    return compareTraffic(a.value, b.value, descending) ||
      (b.start || 0) - (a.start || 0) || a.item.id.localeCompare(b.item.id);
  });
}
