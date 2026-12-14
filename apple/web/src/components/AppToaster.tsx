import { X } from "lucide-react"
import {
  GlassToaster, GlassToast, GlassToastAction, GlassToastClose,
  GlassToastDescription, GlassToastTitle,
} from "@/components/liquid-glass/glass-toast"
import { useVisualEffects } from "@/effects/library/preferences"
import { MicroEffect } from "@/effects/library/text-micro"
import { useI18n } from "@/i18n"
import "./app-toaster.css"

export function AppToaster() {
  const { t } = useI18n()
  const { visualEffects } = useVisualEffects()
  const effect = visualEffects.toast
  const title = t("通知", "Notifications")
  return (
    <GlassToaster
      side="bottom"
      align="end"
      offset={20}
      maxVisible={3}
      gather={false}
      className="app-toaster"
      title={title}
      aria-label={title}
      labels={{ less: t("收起", "Show less"), clear: t("清除", "Clear") }}
    >
      {(notification) => {
        const status = notification.type === "loading" ? "running" : notification.type === "success"
          ? "done" : notification.type === "error" ? "failed" : undefined
        const showEffectIcon = (effect === "status-mark" && status !== undefined) || (effect === "slosh-gauge" && status === "done")
        const dismissLabel = typeof notification.cancel?.label === "string" ? notification.cancel.label : t("关闭通知", "Dismiss notification")

        return (
          <GlassToast className="app-toast" icon={showEffectIcon ? (
            <MicroEffect effect={effect} className="app-toast-effect-icon" status={status} color="var(--toast-color)">
              {null}
            </MicroEffect>
          ) : undefined}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
              <GlassToastTitle />
              <GlassToastDescription />
            </div>
            <GlassToastAction />
            <MicroEffect effect={effect === "warm-tooltip" ? effect : "none"} label={dismissLabel} tooltipSide="top">
              <GlassToastClose
                className="app-toast-dismiss"
                aria-label={dismissLabel}
                action={notification.cancel?.onCancel}
              >
                {notification.cancel?.label ?? <X size={15} aria-hidden="true" />}
              </GlassToastClose>
            </MicroEffect>
          </GlassToast>
        )
      }}
    </GlassToaster>
  )
}
