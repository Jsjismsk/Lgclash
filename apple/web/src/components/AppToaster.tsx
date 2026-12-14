import { X } from "lucide-react"
import {
  GlassToaster, GlassToast, GlassToastAction, GlassToastClose,
  GlassToastDescription, GlassToastTitle,
} from "@/components/liquid-glass/glass-toast"
import { useI18n } from "@/i18n"
import "./app-toaster.css"

export function AppToaster() {
  const { t } = useI18n()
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
      {(notification) => (
        <GlassToast className="app-toast">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-0.5">
            <GlassToastTitle />
            <GlassToastDescription />
          </div>
          <GlassToastAction />
          <GlassToastClose
            className="app-toast-dismiss"
            aria-label={typeof notification.cancel?.label === "string" ? notification.cancel.label : t("关闭通知", "Dismiss notification")}
            action={notification.cancel?.onCancel}
          >
            {notification.cancel?.label ?? <X size={15} aria-hidden="true" />}
          </GlassToastClose>
        </GlassToast>
      )}
    </GlassToaster>
  )
}
