import { useEffect, useState } from "react"
import { useI18n } from "@/i18n"
import { windowsHandler } from "@/windows"

export function WindowControls() {
  const [maximized, setMaximized] = useState(false)
  const { t } = useI18n()
  useEffect(() => {
    const update = (e: Event) => setMaximized((e as CustomEvent<boolean>).detail)
    window.addEventListener("lgclash-frame", update)
    void windowsHandler()?.postMessage({ action: "windowState" }).then(value => setMaximized(value === true))
    return () => window.removeEventListener("lgclash-frame", update)
  }, [])
  const actions = [
    ["minimize", t("最小化", "Minimize"), "M3 8.5h10"],
    ["maximize", maximized ? t("还原", "Restore") : t("最大化", "Maximize"),
      maximized ? "M5 4V2.5h8.5V11H12 M2.5 5h8.5v8.5H2.5Z" : "M3 3h10v10H3Z"],
    ["close", t("关闭", "Close"), "M3 3l10 10M3 13 13 3"],
  ]
  return <div className="window-controls" role="group" aria-label={t("窗口控制", "Window controls")}>
    {actions.map(([command, label, path]) =>
      <button type="button" key={command} data-command={command} aria-label={label} title={label}
        onClick={() => void windowsHandler()?.postMessage({ action: "windowCommand", command })}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <path d={path} />
        </svg>
      </button>)}
  </div>
}
