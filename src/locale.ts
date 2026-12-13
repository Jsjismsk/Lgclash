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
  "请先断开代理再修改配置。": "Disconnect before changing profiles.",
  "找不到此配置，请刷新后重试。": "Profile not found. Refresh and try again.",
  "请输入有效的 HTTPS 订阅链接。": "Enter a valid HTTPS subscription URL.",
  "下载失败，请检查网络和订阅链接。": "Download failed. Check the network and subscription URL.",
  "下载配置超时。": "Profile download timed out.",
  "所有配置更新失败，已保留原配置。": "Updates failed. Your existing profiles are unchanged.",
  "订阅服务器的 HTTPS 安全连接失败，请检查证书和设备时间。": "HTTPS failed. Check the certificate and device clock.",
  "订阅链接重定向次数过多。": "Too many subscription redirects.",
  "无法解析订阅域名，请检查网络和 DNS 设置。": "Could not resolve the subscription host. Check your DNS settings.",
  "连接订阅服务器超时，请稍后重试或切换网络。": "The subscription server timed out. Try another network.",
  "无法连接订阅服务器，请检查端口和网络。": "Cannot connect to the subscription server. Check the network and port.",
  "无法读取策略组，请更新配置。": "Could not load proxy groups. Update the profile.",
  "服务器返回的配置为空。": "The subscription is empty.",
  "服务器返回了网页，请检查订阅链接是否有效。": "The server returned a web page. Check the subscription URL.",
  "重定向地址无效。": "Invalid redirect URL.",
  "配置文件超过 4 MB。": "The profile exceeds 4 MB.",
  "未授权 VPN，请允许系统建立 VPN 连接后重试。": "Allow Android to establish a VPN and try again.",
  "VPN 授权已失效，请重新授权。": "Grant VPN access again.",
  "VPN 授权已撤销，请重新连接。": "VPN permission was revoked. Reconnect to continue.",
  "无法建立 VPN，请检查是否有其他 VPN 正在运行。": "Cannot start the VPN. Check for another active VPN.",
  "内核启动失败，请检查配置、网络及设备的 VPN 设置。": "Could not start Mihomo. Check the profile, network and VPN settings.",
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
  "无法设置系统代理，请检查设备的 VPN 设置。": "Cannot set the system proxy. Check Android VPN settings.",
  "无法启动系统代理，请检查端口是否被占用。": "Cannot start the system proxy. Check whether the port is in use.",
  "覆写内容不能超过 128 KB。": "Override YAML must be at most 128 KB.",
  "覆写无效，请检查 YAML、规则、DNS 和 MTU。仅支持路由相关配置。": "Invalid overrides. Check YAML, rules, DNS and MTU. Only routing options are supported.",
  "无法读取网络配置，请检查配置覆写。": "Could not read network settings. Check profile overrides.",
  "无法保存配置覆写。": "Could not save profile overrides.",
  "更新后的配置与覆写不兼容，已保留原配置。": "The update conflicts with your overrides. The previous profile was kept.",
  "MTU 需在 1280 到 9000 之间。": "MTU must be between 1280 and 9000.",
};

export function nativeMessage(message: string) {
  if (active === "zh" || !/[\u4e00-\u9fff]/u.test(message)) return message;
  const status = message.match(/HTTP (\d+)/);
  if (status) return "Profile download failed. HTTP " + status[1];
  if (message.includes("Mihomo 校验失败")) return "Check the Mihomo YAML, proxy nodes and routing rules.";
  if (message.startsWith("已更新")) return "Some updates failed. Previous versions were kept.";
  return errors[message] ?? "Operation failed. Check the network, profile and device settings.";
}
