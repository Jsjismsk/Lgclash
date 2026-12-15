import type { LogEntry } from "../runtime";

// A diagnostic only. Network policy uses typed dial results inside Mihomo.
// Repeated retries of one socket are not evidence of several failed connections.
export function repeatedNodeTimeouts(logs: LogEntry[], now = Date.now()) {
  const sources = new Map<string, string>();
  for (let i = logs.length - 1; i >= 0; i--) {
    const { time, message } = logs[i];
    if (time < now - 30_000) continue;
    if (message.startsWith("[TCP] Failover ")) break;
    if (!message.startsWith("[TCP] dial ") || !message.endsWith("i/o timeout")) continue;
    const match = / (\S+:\d+) --> \S+ error: (\S+:\d+) connect error: dial tcp/.exec(message);
    if (!match) continue;
    const [, source, node] = match;
    const previous = sources.get(node);
    if (previous && previous !== source) return true;
    sources.set(node, source);
  }
  return false;
}
