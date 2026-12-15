import { ToastClose } from "@ui-sdk/react/toast"
import { X } from "lucide-react"
import { useEffect, useState } from "react"
import {
  GlassToaster, GlassToast, GlassToastAction, GlassToastClose,
  GlassToastDescription, GlassToastTitle,
} from "@/components/liquid-glass/glass-toast"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { MicroEffect } from "@/effects/library/text-micro"
import SpecularButton from "@/effects/library/shell/upstream/SpecularButton"
import { useI18n } from "@/i18n"
import "./app-toaster.css"

function ToastSuccessMark() {
  const reducedMotion = useReducedMotion()
  const [filled, setFilled] = useState(false)

  useEffect(() => {
    if (reducedMotion || filled) return
    const frame = requestAnimationFrame(() => setFilled(true))
    return () => cancelAnimationFrame(frame)
  }, [filled, reducedMotion])

  // The toast already represents a completed operation. The fill is decorative.
  return (
    <MicroEffect effect="slosh-gauge" className="app-toast-effect-icon" status="done"
      strength={reducedMotion || filled ? 100 : 0} color="var(--toast-color)">
      {null}
    </MicroEffect>
  )
}

export function AppToaster() {
  const { t } = useI18n()
  const title = t("通知", "Notifications")
  const reducedMotion = useReducedMotion()
  return (
    <GlassToaster
      side="bottom"
      align="end"
      offset={20}
      tint={0.8}
      blur={18}
      maxVisible={3}
      gather={false}
      className="app-toaster"
      title={title}
      aria-label={title}
      labels={{ less: t("收起", "Show less"), clear: t("清除", "Clear") }}
    >
      {(notification) => {
        const status = notification.type === "loading" ? "running" : notification.type === "error" ? "failed" : undefined
        const icon = notification.type === "success" ? <ToastSuccessMark /> : status && (
          <MicroEffect effect="status-mark" className="app-toast-effect-icon" status={status} color="var(--toast-color)">
            {null}
          </MicroEffect>
        )
        const dismissLabel = typeof notification.cancel?.label === "string" ? notification.cancel.label : t("关闭通知", "Dismiss notification")

        return (
          <GlassToast className="app-toast" icon={icon}>
            <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5 wrap-anywhere">
              <GlassToastTitle />
              <GlassToastDescription className="whitespace-pre-line" />
            </div>
            <GlassToastAction />
            <MicroEffect effect={notification.cancel?.label == null ? "warm-tooltip" : "none"} label={dismissLabel} tooltipSide="top">
              {notification.cancel?.label == null && !reducedMotion ? (
                <ToastClose aria-label={dismissLabel} action={notification.cancel?.onCancel}
                  className="app-toast-dismiss app-toast-specular-button" data-glass-pick=""
                  render={<SpecularButton size="sm" radius={16} tintOpacity={0} idleIntensity={0}
                    lineColor="var(--toast-color)" baseColor="transparent" textColor="currentColor" proximity={39}
                    shineSize={8} intensity={0.64} glow={0.55} />}>
                  <X size={15} aria-hidden="true" />
                </ToastClose>
              ) : (
                <GlassToastClose className="app-toast-dismiss" aria-label={dismissLabel} action={notification.cancel?.onCancel}>
                  {notification.cancel?.label ?? <X size={15} aria-hidden="true" />}
                </GlassToastClose>
              )}
            </MicroEffect>
          </GlassToast>
        )
      }}
    </GlassToaster>
  )
}
