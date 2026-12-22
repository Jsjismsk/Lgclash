import { CircleAlert, Search, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { useI18n, type Language } from "@/i18n";
import { localizeError } from "@/i18n/errors";
import { cn } from "@/lib/utils";

const dateFormats = new Map<Language, { timestamp: Intl.DateTimeFormat; expiry: Intl.DateTimeFormat }>();

function formatters(language: Language) {
  const present = dateFormats.get(language);
  if (present) return present;
  const format = {
    timestamp: new Intl.DateTimeFormat(language, {
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }),
    expiry: new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" }),
  };
  dateFormats.set(language, format);
  return format;
}

const byteFormats = new Map<string, Intl.NumberFormat>();
const byteUnits = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(value?: number, language: Language = "zh-CN") {
  if (value == null || !Number.isFinite(value) || value < 0) return "—";
  const exponent = value >= 1 ? Math.min(Math.floor(Math.log(value) / Math.log(1024)), byteUnits.length - 1) : 0;
  const digits = exponent === 0 ? 0 : 1;
  const key=language+digits;
  let number=byteFormats.get(key);
  if(!number){
    number=new Intl.NumberFormat(language, { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits });
    byteFormats.set(key,number);
  }
  return `${number.format(value / 1024 ** exponent)} ${byteUnits[exponent]}`;
}

export function formatTimestamp(value?: number | string, includeYear = false, language: Language = "zh-CN") {
  if (!value) return "";
  const date = new Date(value);
  const { timestamp, expiry } = formatters(language);
  return Number.isNaN(date.valueOf()) ? "" : (includeYear ? expiry : timestamp).format(date);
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
  const { t } = useI18n();
  if (!message) return null;
  return (
    <Alert variant="destructive" className="apple-view-error">
      <CircleAlert aria-hidden />
      <AlertTitle>{t("操作失败", "Something went wrong")}</AlertTitle>
      <AlertDescription className="wrap-anywhere">{localizeError(message)}</AlertDescription>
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
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusSearch() {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        input.current?.focus();
        input.current?.select();
      }
    }
    window.addEventListener("lgclash:find", focusSearch);
    return () => window.removeEventListener("lgclash:find", focusSearch);
  }, []);
  return (
    <ViewGlassField className="apple-view-search">
      <Search aria-hidden />
      <Input ref={input} type="search" aria-label={label} placeholder={label} value={query}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (query) setQuery("");
          else input.current?.blur();
        }}
        autoComplete="off" onChange={(event) => setQuery(event.currentTarget.value)} />
    </ViewGlassField>
  );
}

export function MoreRows({ remaining, showMore }: { remaining: number; showMore: () => void }) {
  const { t } = useI18n();
  if (remaining <= 0) return null;
  return (
    <div className="apple-view-more">
      <GlassButton material="tinted" className="apple-glass-button" size="sm" onClick={showMore}>{t(`显示更多 · 还有 ${remaining} 条`, `Show more · ${remaining} remaining`)}</GlassButton>
    </div>
  );
}
