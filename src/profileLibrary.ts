// Both clients expose the same small set of display fields. Keep the query
// independent of source URLs, subscription content and credentials.
export type LibraryProfile = {
  name: string;
  updatedAt: number;
  local?: boolean;
  pinned?: boolean;
  overridden?: boolean;
  expiresAt?: number;
  remainingPercent?: number;
};
type Translate = (zh: string, en: string) => string;

export const libraryFilters = (t: Translate) => ({
  all: t("全部", "All"),
  attention: t("需留意", "Needs attention"),
  pinned: t("已置顶", "Pinned"),
  remote: t("订阅", "Subscriptions"),
  local: t("本地", "Local"),
  overrides: t("已覆写", "Overrides"),
});
export type LibraryFilter = keyof ReturnType<typeof libraryFilters>;

const day = 86_400_000;

export function profileNotice(item: LibraryProfile, now: number, t: Translate) {
  const messages: string[] = [];
  const expiry = item.expiresAt;
  if (expiry && expiry >= Date.UTC(2000, 0) && expiry < Date.UTC(2100, 0)) {
    const days = Math.ceil((expiry - now) / day);
    if (days <= 0) messages.push(t("已到期", "Expired"));
    else if (days === 1) messages.push(t("24 小时内到期", "Expires within 24h"));
    else if (days <= 7) messages.push(t(`${days} 天内到期`, `Expires within ${days} days`));
  }
  const left = item.remainingPercent;
  if (left === 0) messages.push(t("流量已用完", "Quota used up"));
  else if (left != null && left > 0 && left <= 10) {
    const percent = left < 0.1 ? "<0.1%" : `${Number(left.toFixed(1))}%`;
    messages.push(t(`剩余流量 ${percent}`, `${percent} remaining`));
  }
  return messages.join(" · ");
}

export function listProfiles<T extends LibraryProfile>(
  items: T[], filter: LibraryFilter, search: string, now: number, t: Translate,
) {
  const query = search.trim().toLowerCase();
  const rows = items.map(item => ({ item, notice: profileNotice(item, now, t) }));
  const visible = rows.filter(({ item, notice }) => {
    if (!item.name.toLowerCase().includes(query)) return false;
    switch (filter) {
      case "attention": return !!notice;
      case "pinned": return item.pinned;
      case "remote": return !item.local;
      case "local": return item.local;
      case "overrides": return item.overridden;
      case "all": return true;
    }
  });
  // Stable sorting preserves the user's original order within each section.
  visible.sort((a, b) => Number(!!b.item.pinned) - Number(!!a.item.pinned));
  return { visible, attention: rows.filter(row => row.notice).length };
}
