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
