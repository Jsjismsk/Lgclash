import { Network } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Switch } from "@/components/liquid-glass/controls/Switch"
import { useI18n } from "@/i18n"

export function TunModeControl({ checked, active, disabled, running, color, onChange }: {
  checked: boolean
  active: boolean
  disabled?: boolean
  running: boolean
  color?: string
  onChange: (checked: boolean) => void | Promise<boolean>
}) {
  const { t } = useI18n()
  const control = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)
  const [revision, setRevision] = useState(0)
  const queuedChange = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(queuedChange.current), [])

  useLayoutEffect(() => {
    if (disabled || !restoreFocus.current) return
    control.current?.querySelector<HTMLElement>('[role="switch"]')?.focus({ preventScroll: true })
    restoreFocus.current = false
  }, [disabled, revision])

  async function change(value: boolean) {
    const wasFocused = control.current?.contains(document.activeElement)
    if (await onChange(value) !== false) return
    const current = document.activeElement
    restoreFocus.current = Boolean(wasFocused && (current === document.body || control.current?.contains(current)))
    // The glass switch updates optimistically, even when the saved prop does not change.
    setRevision((current) => current + 1)
  }

  const label = t("TUN 模式", "TUN mode")
  const detail = active
    ? t("虚拟网卡正在接管流量", "Virtual network interface is active")
    : checked && !running
      ? t("下次连接时请求管理员授权", "Asks for admin authorization on connect")
      : t("通过虚拟网卡接管流量", "Route traffic through a virtual interface")

  return (
    <div className="tun-control">
      <Network size={17} aria-hidden="true" />
      <div className="tun-control-caption">
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <div ref={control} className="tun-glass-toggle">
        <Switch key={revision} checked={checked} label={label} color={color} size="md" disabled={disabled}
          onChange={(value) => {
            // Let the glass switch finish its pointer click before the save disables it.
            window.clearTimeout(queuedChange.current)
            queuedChange.current = window.setTimeout(() => void change(value), 0)
          }} />
      </div>
    </div>
  )
}
