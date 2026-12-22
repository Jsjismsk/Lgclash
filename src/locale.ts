import { useSyncExternalStore } from "react";

export type Language = "zh" | "en" | "system";
export function language(): Language {
  const value = localStorage.getItem("language");
  return value === "en" || value === "system" ? value : "zh";
}

const resolve = () => {
  const mode = language();
  return mode === "system" ? navigator.language.startsWith("zh") ? "zh" : "en" : mode;
};
let active = resolve();

export function t(zh: string, en: string) {
  return active === "zh" ? zh : en;
}

function subscribe(refresh: () => void) {
  const update = () => {
    active = resolve();
    refresh();
  };
  window.addEventListener("languagechange", update);
  return () => window.removeEventListener("languagechange", update);
}

export function useLocale() {
  return useSyncExternalStore(subscribe, () => language() + "-" + active);
}

export function chooseLanguage(mode: Language) {
  localStorage.setItem("language", mode);
  window.dispatchEvent(new Event("languagechange"));
}

// Native errors are deliberately sanitized before crossing the Android bridge.
// Translate only those messages here. Profile names and YAML remain untouched.
const errors: Record<string, string> = {
  "请先导入配置。": "Add a profile first.",
  "当前配置与网络设置或分流资源不兼容。": "The profile is incompatible with these network settings or routing databases.",
  "重启失败，已恢复原配置。请检查网络或系统代理授权后重新连接。": "The previous settings were restored. Check the network and VPN permission before reconnecting.",
  "新配置启动失败，已恢复原连接。": "The new settings failed to start. The previous connection was restored.",
  "资源下载或校验失败，请检查链接和文件格式。": "Download or validation failed. Check the URLs and file formats.",
  "在线更新资源前，请先在主页启动代理。": "Start the proxy on Home before downloading resources.",
  "当前没有可用的代理出口。请切换到全局模式，在 GLOBAL 组选择代理节点。": "No proxy route is selected. Switch to Global mode and select a proxy in the GLOBAL group.",
  "通过代理下载资源失败，请检查节点和链接后重试。": "Proxy download failed. Check the proxy and links, then retry.",
  "通过代理下载资源超时，请切换节点后重试。": "Proxy download timed out. Try another proxy.",
  "资源链接或重定向无效，请使用 HTTPS 直链。": "Invalid resource URL or redirect. Use a direct HTTPS link.",
  "资源服务器证书校验失败，请检查链接和系统时间。": "Resource server certificate verification failed. Check the URL and device time.",
  "资源 SHA-256 校验失败，已保留原有资源。": "SHA-256 verification failed. The existing databases are unchanged.",
  "资源文件格式无效，请检查 GeoIP 和 GeoSite 的 DAT 文件。": "Check that both links provide valid GeoIP and GeoSite DAT files.",
  "资源文件为空或超过大小限制。": "A resource is empty or exceeds the size limit.",
  "配置名称不能包含控制字符，长度不能超过 128 个字符。": "Use at most 128 characters without control characters for the profile name.",
  "无法写入分流数据库。": "Could not write the routing databases.",
  "无法启动本机 DNS 监听，请检查地址和端口占用。": "Could not bind the DNS listener. Check the address and port.",
  "系统无法请求代理权限，请检查设备的系统代理设置。": "Check the VPN permissions in Android settings.",
  "无法启动代理服务，请回到应用前台并检查系统代理权限。": "Open the app and check VPN permissions.",
  "内核停止异常，已关闭系统代理。请重新打开应用。": "The proxy was disconnected after a shutdown error. Reopen the app.",
  "找不到此配置，请刷新后重试。": "Profile not found. Refresh and try again.",
  "请输入有效的 HTTPS 订阅链接。": "Enter a valid HTTPS subscription URL.",
  "下载失败，请检查网络和订阅链接。": "Download failed. Check the network and subscription URL.",
  "下载配置超时。": "Profile download timed out.",
  "所有配置更新失败，已保留原配置。": "Updates failed. Your existing profiles are unchanged.",
  "订阅服务器的 HTTPS 安全连接失败，请检查证书和设备时间。": "HTTPS failed. Check the certificate and device clock.",
  "订阅链接重定向次数过多。": "Too many subscription redirects.",
  "重定向地址无效，订阅必须通过 HTTPS 下载。": "Invalid redirect. Subscriptions must be downloaded over HTTPS.",
  "订阅文件编码无效，请从服务商获取 UTF-8 格式的订阅。": "Invalid subscription encoding. Ask your provider for a UTF-8 export.",
  "订阅未返回可用的 Clash 配置或节点列表，请检查订阅格式。": "The subscription did not return a supported Clash configuration or proxy list.",
  "订阅中没有可用的节点或代理提供器。": "The subscription contains no usable proxies or proxy providers.",
  "订阅节点或配置格式有误，请获取 Clash 或 Mihomo 格式的链接。": "Invalid proxies or configuration. Ask for a Clash or Mihomo subscription.",
  "无法解析订阅域名，请检查网络和 DNS 设置。": "Could not resolve the subscription host. Check your DNS settings.",
  "连接订阅服务器超时，请稍后重试或切换网络。": "The subscription server timed out. Try another network.",
  "无法连接订阅服务器，请检查端口和网络。": "Cannot connect to the subscription server. Check the network and port.",
  "无法读取策略组，请更新配置。": "Could not load proxy groups. Update the profile.",
  "服务器返回的配置为空。": "The subscription is empty.",
  "服务器返回了网页，请检查订阅链接是否有效。": "The server returned a web page. Check the subscription URL.",
  "重定向地址无效。": "Invalid redirect URL.",
  "配置文件超过 4 MB。": "The profile exceeds 4 MB.",
  "本地配置无效，请检查 YAML、JSON 或节点列表。": "Check your YAML, JSON or list of proxy links.",
  "无法读取本地配置，请检查文件格式和编码。": "Check the file format and encoding.",
  "本地配置没有订阅链接。": "Local profiles have no subscription URL.",
  "这条订阅链接已经添加。": "This subscription URL is already in use.",
  "无法读取当前运行配置。": "Could not read the running configuration.",
  "本地配置无需同步。": "Local profiles are stored on this device.",
  "请输入配置名称。": "Enter a profile name.",
  "未授权系统代理，请允许系统建立代理连接后重试。": "Allow Android to establish a VPN and try again.",
  "系统代理授权已失效，请重新授权。": "Grant VPN access again.",
  "系统代理授权已撤销，请重新连接。": "VPN permission was revoked. Reconnect to continue.",
  "无法建立系统代理，请检查是否有其他代理正在运行。": "Cannot start the VPN. Check for another active VPN.",
  "内核启动失败，请检查配置、网络及设备的系统代理设置。": "Could not start Mihomo. Check the profile, network and VPN settings.",
  "节点不可用，请刷新配置。": "Proxy unavailable. Refresh the profile.",
  "所选应用均不可用，请检查访问控制。": "No selected apps are available. Check app access.",
  "请至少选择一个应用。": "Select at least one app.",
  "请输入有效的 IPv4 或 IPv6 DNS 地址。": "Enter a valid IPv4 or IPv6 DNS address.",
  "无法读取网络设置，请恢复有效备份。": "Cannot read network settings. Restore a valid backup.",
  "无法保存网络设置。": "Could not save network settings.",
  "网络设置无效。": "Invalid network settings.",
  "请至少开启 TUN 或系统代理。": "Enable TUN, the system proxy, or both.",
  "系统代理需要 Android 10 或更高版本。": "System proxy requires Android 10 or later.",
  "系统代理端口需在 1024 到 65535 之间。": "Choose a proxy port between 1024 and 65535.",
  "无法设置系统代理，请检查设备的系统代理设置。": "Cannot set the system proxy. Check Android VPN settings.",
  "无法启动系统代理，请检查端口是否被占用。": "Cannot start the system proxy. Check whether the port is in use.",
  "覆写内容不能超过 128 KB。": "Override YAML must be at most 128 KB.",
  "覆写无效，请检查 YAML、规则、DNS 和 MTU。仅支持路由相关配置。": "Invalid overrides. Check YAML, rules, DNS and MTU. Only routing options are supported.",
  "无法读取网络配置，请检查配置覆写。": "Could not read network settings. Check profile overrides.",
  "无法保存配置覆写。": "Could not save profile overrides.",
  "更新后的配置与覆写不兼容，已保留原配置。": "The update conflicts with your overrides. The previous profile was kept.",
  "发布页没有有效的 ARM64 安装包。": "No valid ARM64 APK is available for this release.",
  "发布版本已变化，请重新检查更新。": "The latest release changed. Check for updates again.",
  "安装包缓存已清理，请重新下载。": "The cached APK was cleared. Download the update again.",
  "安装包完整性校验失败，请重新下载。": "The APK failed its integrity check. Download it again.",
  "安装包的应用标识或版本不匹配。": "The APK package or version does not match this update.",
  "安装包签名与当前应用不一致。": "The APK signature differs from the installed app.",
  "更新请求超时，请检查网络后重试。": "The update request timed out. Check your connection and retry.",
  "检查更新过于频繁，请稍后重试。": "Too many update checks. Try again later.",
  "无法访问 GitHub 更新，请检查网络后重试。": "Could not reach GitHub. Check your connection and retry.",
  "更新失败，请检查网络和存储空间后重试。": "Update failed. Check your connection and available storage, then retry.",
  "无法打开系统安装界面，请检查设备的安装权限。": "Could not open the Android installer. Check your installation permissions.",
  "MTU 需在 1280 到 9000 之间。": "MTU must be between 1280 and 9000.",
};

export function nativeMessage(message: string) {
  if (active === "zh" || !/[\u4e00-\u9fff]/u.test(message)) return message;
  const status = message.match(/HTTP (\d+)/);
  if (status && message.startsWith("订阅服务器")) return "Subscription server returned HTTP " + status[1] + ". Check the link and subscription.";
  if (status && message.startsWith("资源下载")) return "Resource download failed. HTTP " + status[1];
  if (status && message.startsWith("GitHub 更新请求")) return "GitHub update request failed. HTTP " + status[1];
  if (status) return "Profile download failed. HTTP " + status[1];
  if (message.includes("Mihomo 校验失败")) return "Check the configuration, proxy nodes and routing rules.";
  if (message.startsWith("已更新")) return "Some updates failed. Previous versions were kept.";
  return errors[message] ?? "Operation failed. Check the network, profile and device settings.";
}
