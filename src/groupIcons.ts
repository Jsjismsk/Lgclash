// The renderer never attaches a subscription URL to the DOM. Native clients
// fetch image bytes, with their own URL checks and no browser cookies.
export type IconLoader = (url: string) => Promise<{ data: string }>;
type Listener = (image: string | undefined) => void;
const maxBytes = 256 * 1024;

export function groupIconUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048 || /[\\\u0000-\u001f\u007f]/.test(value)) return;
  const input = value.trim();
  if (!/^https:\/\/[^/@\s]+(?:[/?#]|$)/i.test(input)) return;
  try {
    const url = new URL(input);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host) ||
        /(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa|onion)$/.test(host)) return;
    url.hash = "";
    return url.href.length <= 2048 ? url.href : undefined;
  } catch { return; }
}

// Accept only image formats rendered by an isolated <img>. In particular,
// never insert SVG markup into HTML, even if the origin claims it is safe.
export function groupIconImage(data: string): string | undefined {
  if (!data || data.length > Math.ceil(maxBytes / 3) * 4) return;
  let body: string;
  try { body = atob(data); } catch { return; }
  if (body.length > maxBytes) return;
  let format = "";
  if (body.startsWith("\x89PNG\r\n\x1a\n")) format = "png";
  else if (body.startsWith("\xff\xd8\xff")) format = "jpeg";
  else if (/^GIF8[79]a/.test(body)) format = "gif";
  else if (body.startsWith("RIFF") && body.slice(8, 12) === "WEBP") format = "webp";
  else {
    let svg = body.replace(/^\xef\xbb\xbf/, "").trimStart().replace(/^<\?xml\s[^>]*>\s*/i, "");
    while (svg.startsWith("<!--")) {
      const end = svg.indexOf("-->");
      if (end < 0) return;
      svg = svg.slice(end + 3).trimStart();
    }
    if (!/^<svg[\s>]/i.test(svg) ||
        /<!(?:DOCTYPE|ENTITY)|<(?:script|foreignObject|iframe|image|object)[\s>]|(?:^|\s)on[a-z]+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*["']?(?:https?:|\/\/)|@import/i.test(svg)) return;
    format = "svg+xml";
  }
  return "data:image/" + format + ";base64," + data;
}

type Entry = { image?: string; expires: number; connected: boolean };
type Job = { key: string; url: string; loader: IconLoader; connected: boolean; listeners: Set<Listener> };

// One queue per webview. Repeated URLs across groups share an operation, and
// queued requests disappear when a group scrolls away or a search hides it.
export function createIconCache() {
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Job>();
  const queue = new Set<Job>();
  let bytes = 0;
  let running = 0;

  function cache(url: string, entry: Entry) {
    const previous = entries.get(url);
    bytes -= previous?.image?.length ?? 0;
    entries.delete(url);
    entries.set(url, entry);
    bytes += entry.image?.length ?? 0;
    while (entries.size > 128 || bytes > 4 * 1024 * 1024) {
      const first = entries.keys().next().value!;
      bytes -= entries.get(first)?.image?.length ?? 0;
      entries.delete(first);
    }
  }

  async function process(job: Job) {
    ++running;
    let image: string | undefined;
    try {
      image = groupIconImage((await job.loader(job.url)).data);
    } catch { /* Keep the local symbol on errors, without logging signed URLs. */ }
    pending.delete(job.key);
    --running;
    if (image || !entries.get(job.url)?.image)
      cache(job.url, { image, connected: job.connected, expires: Date.now() + (image ? 3600000 : 30000) });
    for (const listener of job.listeners) listener(image);
    drain();
  }

  function drain() {
    while (running < 4 && queue.size) {
      const job = queue.values().next().value!;
      queue.delete(job);
      void process(job);
    }
  }

  return (input: unknown, loader: IconLoader, connected: boolean, listener: Listener) => {
    const url = groupIconUrl(input);
    if (!url) return () => {};
    const hit = entries.get(url);
    if (hit && hit.expires > Date.now() && (hit.image || hit.connected === connected)) {
      cache(url, hit);
      listener(hit.image);
      return () => {};
    }
    // A previous direct attempt may still be in flight when the proxy starts.
    const key = Number(connected) + url;
    let job = pending.get(key);
    if (!job) {
      job = { key, url, loader, connected, listeners: new Set() };
      pending.set(key, job);
      queue.add(job);
    }
    job.listeners.add(listener);
    drain();
    return () => {
      job.listeners.delete(listener);
      if (!job.listeners.size && queue.delete(job)) pending.delete(key);
    };
  };
}
