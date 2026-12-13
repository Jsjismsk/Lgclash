import { CircleAlert } from "lucide-react";
import { RequestIcon } from "@/RequestFeedback";
import {
  createToaster, GlassToast, GlassToastDescription, GlassToaster, GlassToastTitle,
} from "@/components/liquid-glass/glass-toast";
import { t, useLocale } from "@/locale";
import { useAppearance } from "@/theme/appearance";

const notifications = createToaster({ duration: 3300 });

const failureId = "request-failure";

// Dismiss only stale errors when the user retries. Keep other messages intact.
export function dismissRequestFailure() {
  notifications.dismiss(failureId);
}

// Start the request immediately. Keep even a cached response visible for a
// short turn of the spinner, without adding any time to a slower operation.
export async function withPendingFeedback<T>(work: Promise<T>): Promise<T> {
  dismissRequestFailure();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return work;
  const minimum = new Promise<void>(resolve => window.setTimeout(resolve, 320));
  try {
    return await work;
  } finally {
    await minimum;
  }
}

function notify(title: string, description: string, error = false) {
  notifications({ id: error ? failureId : undefined, title, description, type: error ? "error" : "success" });
}

export function notifySaved(description = "") {
  notify(t("已保存", "Saved"), description);
}

export function notifyFailure(description: string) {
  notify(t("保存失败，请重试", "Could not save. Please retry."), description, true);
}

export function notifyRequestFailure(description: string, partial = false) {
  notify(partial ? t("部分配置更新失败，请重试", "Some updates failed. Please retry.")
    : t("操作失败，请重试", "Request failed. Please retry."), description, true);
}

export function SaveFeedback() {
  useLocale();
  const { prefs } = useAppearance();
  return <GlassToaster toaster={notifications} side="bottom" align="center" gather
    offset={86} maxVisible={3} aria-label={t("操作提示", "Notifications")}
    optics={{ borderColor: prefs.colors[0], borderAlpha: 0.28 }} tint={0.77}
    labels={{ less: t("收起", "Show less"), clear: t("全部清除", "Clear all") }}>
    {item => {
      return <GlassToast className="save-toast font-sans"
        icon={<span className="grid size-9 shrink-0 place-items-center rounded-full bg-graphite text-white [&_svg]:size-5 [&_svg]:text-white!">
          {item.type === "error" ? <CircleAlert aria-hidden /> : <RequestIcon state="success" />}
        </span>}>
        <div className="min-w-0 flex-1 text-ink">
          <GlassToastTitle className="text-base text-accent" />
          {item.description && <GlassToastDescription className="mt-0.5 text-sm opacity-100!" />}
        </div>
      </GlassToast>;
    }}
  </GlassToaster>;
}
