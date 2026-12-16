// A view owns the shortcut only while its field is visible. Never steal
// focus from a native/WebView dialog or intercept composition keystrokes.
export function registerViewSearch(input: HTMLInputElement | null) {
  if (!input) return;
  const page = input.ownerDocument;
  function find(event: KeyboardEvent) {
    if (!input || event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey
      || event.key.toLowerCase() !== "f" || event.metaKey === event.ctrlKey) return;
    const platform = input.closest<HTMLElement>("[data-platform]")?.dataset.platform;
    if (platform === "macos" ? !event.metaKey : platform !== "windows" || !event.ctrlKey) return;
    if (page.hidden || !input.getClientRects().length || input.closest("[inert], [aria-hidden=true]")
      || page.querySelector('dialog[open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden]), [aria-modal="true"]')) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    input.select();
    input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  page.addEventListener("keydown", find);
  return () => page.removeEventListener("keydown", find);
}
