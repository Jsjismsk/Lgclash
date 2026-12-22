import { useLayoutEffect } from "react"
import { runtime } from "./runtime"

const controls = [
  "a", "button", "input", "textarea", "select", "label", "summary",
  "[contenteditable]", "[draggable=true]", "[data-no-drag]", "[role=dialog]",
  "[role=alertdialog]", "[role=tab]", "[role=button]", "[role=slider]",
  "[role=radio]", "[role=switch]", "[role=checkbox]", "[role=combobox]",
  "[role=menu]", "[role=menuitem]", "[role=option]", "[data-slot=slider]",
  "[data-radix-popper-content-wrapper]", "[data-glass-slide]", ".color-picker",
  ".connection-action", ".app-toast", ".tap-light", "video", "audio",
].join(",")
const editable = "input:not([readonly]),textarea:not([readonly]),[contenteditable=true],[contenteditable=plaintext-only]"

export function useWindowChrome(mac: boolean) {
  useLayoutEffect(() => {
    if (!mac) return
    const root = document.documentElement
    root.dataset.macWindow = ""
    function begin(event: MouseEvent) {
      if (event.button || event.ctrlKey || event.defaultPrevented || !(event.target instanceof Element)) return
      const el = event.target
      if (!el.closest(".app-shell") || el.closest(controls)) return
      const x = event.clientX, y = event.clientY
      const border = Math.min(x, y, innerWidth - x, innerHeight - y)
      // Leave the native resize strip and traffic lights alone. Scrollbars,
      // controls, draggable swatches and floating menus always own their hit.
      if (border < 4 || (x < 86 && y < 30)) return
      if (border > 16 && !el.closest(".app-header,.desktop-sidebar,.window-drag")
          && !el.matches(".workspace,.app-shell,main.content,.content-inner,.apple-view,.dashboard,.dashboard-panels,.appearance-page,h1")) return
      event.preventDefault()
      void runtime.dragWindow(x,y).catch(()=>{})
    }
    function keepSelectionLocal(event: Event) {
      const node=event.target
      const el=node instanceof Element ? node : node instanceof Node ? node.parentElement : null
      if (!el?.closest(editable)) event.preventDefault()
    }
    document.addEventListener("mousedown",begin)
    document.addEventListener("selectstart",keepSelectionLocal,true)
    return ()=>{
      document.removeEventListener("mousedown",begin)
      document.removeEventListener("selectstart",keepSelectionLocal,true)
      delete root.dataset.macWindow
    }
  },[mac])
}
