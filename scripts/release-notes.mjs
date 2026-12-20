export function downloadTable(assets, repo, tag) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^v\d+\.\d+\.\d+$/.test(tag)) throw Error("Invalid release destination")
  const base = "https://github.com/" + repo + "/releases/download/" + tag + "/"
  const formats = [
    ["Android", "Lgclash-" + tag + "-android-arm64-v8a.apk", "APK", "ARM64", "android", "16734b", "Android 7+"],
    ["macOS", "Lgclash-" + tag.slice(1) + "-macOS-universal.dmg", "DMG", "Apple Silicon + Intel", "apple", "2563ac", "macOS 13+"],
  ]
  const rows = []
  for (const [os, file, type, arch, logo, color, minimum] of formats) {
    if (!assets.includes(file)) continue
    if (!assets.includes(file + ".sha256")) throw Error("Missing checksum for " + file)
    const url = base + file
    const badge = "https://img.shields.io/badge/" + type + "-" + encodeURIComponent(arch) + "-" + color + "?style=flat-square&logo=" + logo + "&logoColor=white"
    rows.push(`| ${os} | [![${type} · ${arch}](${badge})](${url}) | [${arch}](${url}) | ${minimum} | [SHA-256](${url}.sha256) |`)
  }
  if (!rows.length) throw Error("No supported installer found")
  return ["### 📦 按系统下载", "", "| 系统 | 安装包 | 下载备用链接 | 系统要求 | 校验 |", "| :-- | :-- | :-- | :-- | :-- |", ...rows].join("\n")
}

export function releaseNotes(source, assets, signing, target) {
  const text = source.trim()
  const introBlock = target
    ? ["# ✦ Lgclash " + target.tag, downloadTable(assets, target.repo, target.tag), text].join("\n\n")
    : text
  const dmg = assets.find(name => name.endsWith(".dmg"))
  if (!dmg) return introBlock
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
  return [introBlock, steps.join("\n")].join("\n\n")
}
