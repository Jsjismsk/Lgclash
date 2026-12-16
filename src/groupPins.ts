type PinStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const temporary = new Map<string, Set<string>>();

// A name can itself be a URL. Only write opaque lookup keys to local storage.
// FNV-1a on UTF-16 code units keeps the first render synchronous on all hosts.
function fingerprint(text: string) {
  let hash = 14695981039346656037n;
  for (let i = 0; i < text.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 1099511628211n);
  }
  return hash.toString(16).padStart(16, "0");
}

function read(key: string, storage?: PinStorage): Set<string> {
  if (key && temporary.has(key)) return new Set(temporary.get(key));
  if (key) {
    try {
      const saved: unknown = JSON.parse((storage ?? localStorage).getItem(key) ?? "[]");
      if (Array.isArray(saved)) {
        return new Set(saved.filter(id => typeof id === "string" && /^[0-9a-f]{16}$/.test(id)));
      }
    } catch { /* Malformed or unavailable local storage. */ }
  }
  return new Set();
}

export function createGroupPins(profileId?: string, storage?: PinStorage) {
  const key = profileId ? "lgclash.group-pins.v1." + fingerprint(profileId) : "";
  const names = new Map<string, string>();
  let pinned = read(key, storage);

  function token(name: string) {
    let id = names.get(name);
    if (!id) {
      id = fingerprint(key + "\0" + name);
      names.set(name, id);
    }
    return id;
  }

  function toggle(name: string) {
    if (!key || !name) return;
    const id = token(name);
    if (!pinned.delete(id)) pinned = new Set([id, ...pinned]);
    try {
      const store = storage ?? localStorage;
      if (pinned.size) store.setItem(key, JSON.stringify([...pinned]));
      else store.removeItem(key);
      temporary.delete(key);
    } catch {
      // A full or disabled store should still allow pinning in this session.
      temporary.set(key, new Set(pinned));
    }
  }

  // Reorder a view only. Retain absent pins across search, mode and live refreshes.
  function order<T extends { name: string }>(groups: readonly T[]): readonly T[] {
    if (!pinned.size) return groups;
    const first = new Map<string, T>();
    const rest: T[] = [];
    for (const group of groups) {
      const id = token(group.name);
      if (pinned.has(id)) first.set(id, group);
      else rest.push(group);
    }
    const result: T[] = [];
    for (const id of pinned) {
      const group = first.get(id);
      if (group) result.push(group);
    }
    return result.concat(rest);
  }

  return { toggle, order, has: (name: string) => !!pinned.size && pinned.has(token(name)) };
}
