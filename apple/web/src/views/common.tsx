import { CircleAlert, Search, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const timestamp = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const expiryDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", hourCycle: "h23" });

const byteUnits = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(value?: number) {
  if (value == null || !Number.isFinite(value) || value < 0) return "—";
  const exponent = value >= 1 ? Math.min(Math.floor(Math.log(value) / Math.log(1024)), byteUnits.length - 1) : 0;
  return `${(value / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${byteUnits[exponent]}`;
}

export function formatTimestamp(value?: number | string, includeYear = false) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "" : (includeYear ? expiryDate : timestamp).format(date);
}

export function matchesSearch(query: string, ...fields: (number | string | undefined)[]) {
  return fields.some((field) => String(field ?? "").toLocaleLowerCase().includes(query));
}

export function ViewEmpty({ icon: Icon, title, children, action }: {
  icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode;
}) {
  return (
    <Empty className="apple-view-empty">
      <EmptyHeader>
        <EmptyMedia variant="icon"><Icon aria-hidden /></EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

export function ViewError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className="apple-view-error">
      <CircleAlert aria-hidden />
      <AlertTitle>操作失败</AlertTitle>
      <AlertDescription className="wrap-anywhere">{message}</AlertDescription>
    </Alert>
  );
}

export function ViewGlassField({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-glass-host="" className={cn("apple-glass-field", className)}>
      <GlassLayer material="clear" tint={0.17} blur={6} swell={false} pull={false} />
      {children}
    </div>
  );
}

export function ViewSearch({ query, setQuery, label }: {
  query: string; setQuery: (value: string) => void; label: string;
}) {
  return (
    <ViewGlassField className="apple-view-search">
      <Search aria-hidden />
      <Input type="search" aria-label={label} placeholder={label} value={query}
        autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)} />
    </ViewGlassField>
  );
}

export function MoreRows({ remaining, showMore }: { remaining: number; showMore: () => void }) {
  if (remaining <= 0) return null;
  return (
    <div className="apple-view-more">
      <GlassButton material="tinted" className="apple-glass-button" size="sm" onClick={showMore}>显示更多 · 还有 {remaining} 条</GlassButton>
    </div>
  );
}
