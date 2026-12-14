import { Laptop, Network, type LucideIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Switch } from "@/components/liquid-glass/controls/Switch"
import { useI18n } from "@/i18n"
import type { RuntimeStatus } from "@/runtime"

type ModeControlProps = {
  checked: boolean
  active: boolean
  disabled?: boolean
  running: boolean
  color?: string
  onChange: (checked: boolean) => void | Promise<boolean>
}

function NetworkSwitch({ checked, disabled, color, onChange, label, detail, icon: Icon }: Pick<ModeControlProps, "checked" | "disabled" | "color" | "onChange"> & {
  label: string
  detail: string
  icon: LucideIcon
}) {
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

  return (
    <div className="tun-control">
      <Icon size={17} aria-hidden="true" />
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

export function TunModeControl({ active, running, service, conflict, ...props }: ModeControlProps & { service?: RuntimeStatus["tunService"]; conflict?: boolean }) {
  const { t } = useI18n()
  const detail = active
    ? t("虚拟网卡正在接管流量", "Virtual network interface is active")
    : conflict ? t("请先关闭其他代理的 TUN", "Turn off the other proxy’s TUN first")
    : service === "repair" ? t("请在设置中修复服务", "Repair the service in Settings")
    : service === "missing" ? t("首次连接需授权安装服务", "Authorize installation on first use")
    : props.checked && !running
      ? t("连接时启用虚拟网卡", "Enables the tunnel on connect")
      : t("通过虚拟网卡接管流量", "Route traffic through a virtual interface")
  return <NetworkSwitch {...props} label={t("TUN 模式", "TUN mode")} detail={detail} icon={Network} />
}

export function SystemProxyControl({ active, running, ...props }: ModeControlProps) {
  const { t } = useI18n()
  const detail = active
    ? t("macOS 系统代理已启用", "The macOS system proxy is active")
    : props.checked && !running
      ? t("连接时启用系统代理", "Enables system proxy on connect")
      : t("接管遵循系统代理的应用", "Routes apps that use the system proxy")
  return <NetworkSwitch {...props} label={t("系统代理", "System proxy")} detail={detail} icon={Laptop} />
}
