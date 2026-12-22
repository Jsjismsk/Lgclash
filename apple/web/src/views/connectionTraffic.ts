import type { ConnectionSnapshot } from "../runtime";
import { measure, type Sample } from "../../../../src/connectionRates.ts";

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
