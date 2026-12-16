import { isMap, isSeq, type Document } from "yaml"

// Providers often reuse one set of connection options across hundreds of
// nodes. Allow that flat fan-out, while keeping a cap on nested expansion.
export function profileValues(document: Document) {
  let budget = 100
  if (isMap(document.contents)) {
    for (const field of ["proxies", "proxy-groups"]) {
      const list = document.get(field, true)
      if (isSeq(list)) budget += list.items.length
    }
  } else if (isSeq(document.contents)) {
    budget += document.contents.items.length
  }
  return document.toJS({ maxAliasCount: Math.min(4096, budget) })
}

// Match the Android client's quota and expiration conventions. A missing
// counter does not mean that the subscriber used zero bytes.
export function subscriptionUsage(value = "") {
  const fields = new Map<string, number>()
  for (const part of value.split(/[;,&]/)) {
    const match = /^\s*(upload|download|total|expire)\s*=\s*(\+?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i.exec(part)
    if (!match) continue
    const count = Number(match[2])
    if (count < 2 ** 63) fields.set(match[1].toLowerCase(), Math.trunc(count))
  }
  const upload = fields.get("upload")
  const download = fields.get("download")
  const total = fields.get("total") ?? 0
  const known = upload !== undefined && download !== undefined && total > 0
  const expiry = fields.get("expire") ?? 0
  const expiresAt = expiry < 1e11 ? expiry * 1000 : expiry
  return {
    total: known ? total : 0,
    used: known ? upload + download : 0,
    expiresAt: expiresAt >= Date.UTC(2000, 0) && expiresAt < Date.UTC(2100, 0) ? expiresAt : undefined,
  }
}
