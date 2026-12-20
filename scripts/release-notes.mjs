export function releaseNotes(source, assets, signing) {
  const text = source.trim()
  const dmg = assets.find(name => name.endsWith(".dmg"))
  if (!dmg) return text
  if (!["local", "developer", "notarized"].includes(signing)) throw Error("Unknown macOS signature")
  const intro = "下载本页的 `" + dmg + "`，核对同名 `.sha256` 校验文件。打开 DMG，把 Lgclash 拖到「应用程序」，再从那里首次打开。"
  const steps = [
    "## macOS 安装说明", "", intro,
  ]
  if (signing !== "notarized") {
    const notice = signing === "local" ? "本版仅使用本地签名，没有 Apple Developer ID 签名，也未经 Apple 公证。" : "本版尚未经过 Apple 公证。"
    steps.push("", notice, "",
      "1. 若 macOS 提示无法验证开发者或无法检查 App，先关闭提示。确认安装包来自本仓库且校验值一致后再继续。",
      "2. 打开「系统设置 → 隐私与安全性」，向下滚动到「安全性」，找到 Lgclash 并点「仍要打开」。",
      "3. 按系统提示验证身份，再点「打开」。若找不到这一项，先从「应用程序」重新尝试打开一次。",
      "", "如果系统提示包含恶意软件、文件已损坏或校验值不符，请停止安装。详见 [Apple 官方说明](https://support.apple.com/zh-cn/102445)。")
  }
  return [text, steps.join("\n")].join("\n\n")
}
