import { Check, CircleAlert } from "lucide-react";
import {
  createToaster, GlassToast, GlassToastDescription, GlassToaster, GlassToastTitle,
} from "@/components/liquid-glass/glass-toast";
import { t, useLocale } from "@/locale";
import { useAppearance } from "@/theme/appearance";

const notifications = createToaster({ duration: 3300 });

function notify(title: string, description: string, error = false) {
  notifications({ title, description, type: error ? "error" : "success" });
}

export function notifySaved(description = "") {
  notify(t("已保存", "Saved"), description);
}

export function notifyFailure(description: string) {
  notify(t("保存失败", "Could not save"), description, true);
}

export function SaveFeedback() {
  useLocale();
  const { prefs } = useAppearance();
  return <GlassToaster toaster={notifications} side="bottom" align="center" gather
    offset={86} maxVisible={3} aria-label={t("操作提示", "Notifications")}
    optics={{ tintColor: "var(--color-ice)", borderColor: prefs.colors[0], borderAlpha: 0.28,
      dark: { tintColor: "var(--color-ice)" } }} tint={0.77}
    labels={{ less: t("收起", "Show less"), clear: t("全部清除", "Clear all") }}>
    {item => {
      const Icon = item.type === "error" ? CircleAlert : Check;
      return <GlassToast className="font-sans"
        icon={<span className="grid size-9 shrink-0 place-items-center rounded-full bg-graphite text-white">
          <Icon aria-hidden size={20} />
        </span>}>
        <div className="min-w-0 flex-1 text-ink">
          <GlassToastTitle className="text-base text-accent" />
          {item.description && <GlassToastDescription className="mt-0.5 text-sm opacity-100!" />}
        </div>
      </GlassToast>;
    }}
  </GlassToaster>;
}
