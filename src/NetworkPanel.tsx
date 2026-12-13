import { useEffect, useMemo, useState } from "react";
import { AppWindow, Check, Search } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { OverrideFields, networkDefaults } from "@/OverrideFields";
import { DetailHeader } from "@/Detail";
import { android, request, trafficLabel, type NetworkSettings } from "@/proxy";
import { Choices, Note, Toggle } from "@/SettingControls";
import { nativeMessage, t } from "@/locale";

type AppEntry = { name: string; packageName: string; system: boolean; uid: number };
type Editor = { value: NetworkSettings; update: (patch: Partial<NetworkSettings>) => void };
const trafficDefaults = { tunEnabled: true, systemProxy: false, proxyPort: 7890 };
const validPort = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;

export function NetworkPanel({ access, back, running }: { access: boolean; back: () => void; running: boolean }) {
  const [saved, setSaved] = useState<NetworkSettings>();
  const [value, setValue] = useState<NetworkSettings>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!android) return;
    void request<NetworkSettings>({ action: "networkSettings" }).then(next => {
      if (active) { setValue(next); setSaved(next); setMessage(""); }
    }).catch(() => { if (active) setMessage(t("无法读取网络设置。", "Could not load network settings.")); });
    return () => { active = false; };
  }, [retry]);
  const update = (patch: Partial<NetworkSettings>) => {
    setValue(previous => previous && { ...previous, ...patch });
    setMessage("");
  };
  const valid = value && (value.systemProxy
    ? value.systemProxySupported && validPort(value.proxyPort)
    : value.tunEnabled);
  const canSave = valid && !running && !busy && JSON.stringify(saved) !== JSON.stringify(value);
  async function save() {
    if (!value || !canSave) return;
    setBusy(true);
    try {
      const next = await request<NetworkSettings>({ action: "setNetworkSettings", options: value });
      setValue(next);
      setSaved(next);
      setMessage(t("已保存。网络设置将在下次连接时生效。", "Saved. Network settings apply on reconnect."));
    } catch (e) {
      setMessage(typeof e === "string" ? nativeMessage(e) : t("保存失败，请检查设置。", "Check your selections, MTU and DNS address."));
    } finally { setBusy(false); }
  }
  return <section className="page tools-page network-page" data-stagger="">
    <DetailHeader title={access ? t("访问控制", "App access") : t("高级配置", "Advanced")} back={back}>
      <GlassButton material="tinted" className="ml-auto bg-glacier text-accent px-3!"
        disabled={!canSave}
        onClick={save}>{busy ? t("正在保存", "Saving") : t("保存", "Save")}</GlassButton>
    </DetailHeader>
    {!android ? <Note message={t("请在 Android 应用中管理网络设置。", "Manage network settings on Android.")} />
      : running ? <Note message={t("断开代理后可以修改。", "Disconnect to edit these settings.")} />
      : message && <Note message={message} retry={!value ? () => setRetry(n => n + 1) : undefined} />}
    {value && saved && <div className="tool-fields network-options" inert={running || busy} data-stagger="">
      {access ? <Access value={value} update={update} /> : <Advanced value={value} saved={saved} update={update} />}
    </div>}
  </section>;
}

function Access({ value, update }: Editor) {
  const [query, setQuery] = useState("");
  const [system, setSystem] = useState(false);
  const [apps, setApps] = useState<AppEntry[]>();
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const enabled = value.access !== "all";
  const picked = useMemo(() => new Set(value.packages), [value.packages]);
  const [limit, setLimit] = useState(40);
  const [icons, setIcons] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enabled || apps) return;
    let active = true;
    setFailure(false);
    void request<{ apps: AppEntry[] }>({ action: "installedApps" }).then(result => {
      if (active) setApps(result.apps.sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(() => { if (active) setFailure(true); });
    return () => { active = false; };
  }, [enabled, apps, retry]);
  const rows = useMemo(() => {
    if (!apps) return [];
    const keys = new Set(apps.map(app => app.packageName));
    const unknown = [...picked].filter(name => !keys.has(name)).map(packageName => ({
      name: t("应用不可用", "Unavailable"), packageName, system: false, uid: -1,
    }));
    return [...unknown, ...apps].filter(app =>
      (system || !app.system || picked.has(app.packageName)) &&
      (app.name + " " + app.packageName).toLowerCase().includes(query.toLowerCase().trim()));
  }, [apps, system, picked, query]);
  useEffect(() => {
    if (!enabled) return;
    const missing = rows.slice(0, limit).map(a => a.packageName).filter(pkg => !(pkg in icons)).slice(0, 24);
    if (!missing.length) return;
    let active = true;
    void request<{ icons: Record<string, string> }>({ action: "appIcons", packages: missing })
      .then(result => {
        if (active) setIcons(prev => ({ ...prev, ...Object.fromEntries(missing.map(pkg => [pkg, result.icons[pkg] ?? ""])) }));
      }).catch(() => {});
    return () => { active = false; };
  }, [enabled, rows, icons, limit]);
  function toggle(pkg: string) {
    const next = new Set(picked);
    if (picked.has(pkg)) next.delete(pkg);
    else next.add(pkg);
    update({ packages: [...next] });
  }
  return <>
    <div className="tool-field">
      <Choices<NetworkSettings["access"]> label={t("代理范围", "VPN scope")} value={value.access}
        choices={[["all", t("全部应用", "All")], ["only", t("仅所选", "Selected")], ["except", t("排除所选", "Exclude")]]}
        onChange={access => update({ access })} />
      <p className="hint">{value.access === "all" ? t("所选接管方式适用于本机其他所有应用。", "Apply the selected mode to all other apps on this device.")
        : value.access === "only" ? t("仅选中的应用使用 VPN。", "Only selected apps use the VPN.")
        : t("选中的应用绕过 VPN。", "Selected apps bypass the VPN.")}</p>
      {!value.tunEnabled && <p className="hint">{t("仅开启了系统代理。范围内的应用如果忽略代理设置，仍会直连。",
        "Only the system proxy is on. Included apps can still connect directly if they ignore it.")}</p>}
    </div>
    {enabled && <>
      <Toggle label={t("显示系统应用", "Show system apps")} checked={system} set={next => { setSystem(next); setLimit(40); }} />
      <GlassInput className="w-full bg-ice text-ink" material="tinted" start={<Search />} clearLabel={t("清空", "Clear")}
        aria-label={t("搜索应用", "Search apps")} placeholder={t("应用名称或包名", "App name or package")}
        autoComplete="off" clearable value={query} onValueChange={next => { setQuery(next); setLimit(40); }} />
      <div className="flex items-center justify-between gap-2">
        <span className="hint">{t("已选", "Selected")} {picked.size}</span>
        <button type="button" className="p-2 text-sm text-accent" onClick={() => update({ packages: [] })}>
          {t("取消全选", "Deselect all")}
        </button>
      </div>
      {failure ? <Note message={t("无法加载应用。", "Could not load apps.")} retry={() => setRetry(n => n + 1)} />
        : !apps ? <Note message={t("正在读取应用…", "Loading apps…")} />
        : !rows.length ? <Note message={t("没有匹配的应用。", "No matching apps.")} />
        : <ul className="settings-list">
          {rows.slice(0, limit).map(({ name, packageName: pkg }) =>
            <li key={pkg}><button type="button" className="settings-row" aria-pressed={picked.has(pkg)} onClick={() => toggle(pkg)}>
              {icons[pkg] ? <img width={36} height={36} alt="" src={icons[pkg]} /> : <AppWindow size={36} strokeWidth={1.2} />}
              <span className="min-w-0 flex-1 text-left"><span className="block truncate">{name}</span>
                <span className="block truncate text-xs text-muted">{pkg}</span>
              </span>
              {picked.has(pkg) && <Check className="text-accent!" size={19} />}
            </button></li>)}
        </ul>}
      {rows.length > limit && <GlassButton material="tinted" className="bg-ice text-accent" onClick={() => setLimit(n => n + 40)}>{t("显示更多", "Show more")}</GlassButton>}
      <p className="hint">{t("仅列出系统允许查看的应用。共享同一 UID 的应用会使用相同规则。", "Only apps visible to Android are listed. Apps with a shared UID follow the same rule.")}</p>
    </>}
  </>;
}

type AdvancedEditor = Editor & { saved: NetworkSettings };

function trafficHint({ tunEnabled, systemProxy, systemProxySupported }: NetworkSettings) {
  if (!systemProxySupported) return t("当前设备使用 TUN。系统代理需要 Android 10 或更高版本。",
    "This device uses TUN. System proxy requires Android 10 or later.");
  if (!tunEnabled && !systemProxy) return t("至少开启一项才能保存。两项可同时开启。",
    "Enable at least one option to save. You can use both.");
  if (!systemProxy) return t("TUN 接管所选应用的网络流量。可同时开启系统代理。",
    "TUN routes traffic from included apps. You can also enable the system proxy.");
  if (tunEnabled) return t("支持系统代理的应用可使用本机 HTTP 代理，其余流量由 TUN 接管。",
    "Compatible apps can use the local HTTP proxy. TUN handles the remaining traffic.");
  return t("仍需 VPN 授权。仅支持系统代理的应用会通过代理发送 HTTP 和 HTTPS 请求。其他流量和系统 DNS 直连。",
    "VPN permission is still required. Only apps that honor the HTTP proxy use it. Other traffic and system DNS go directly.");
}

function TrafficControls({ value, update, saved }: AdvancedEditor) {
  const { tunEnabled, systemProxy, systemProxySupported, proxyPort } = value;
  const invalid = !validPort(proxyPort);
  const invalidMtu = value.mtu !== 0 && (value.mtu < 1280 || value.mtu > 9000);
  const portLabel = t("本机代理端口", "Local proxy port");
  return <section className="tool-field traffic-controls" aria-labelledby="traffic-heading">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2 id="traffic-heading">{t("流量接管", "Traffic capture")}</h2>
      <span className="text-sm text-accent">{trafficLabel(value)}</span>
    </div>
    <Toggle label={t("TUN 模式", "TUN mode")} disabled={!systemProxySupported} checked={tunEnabled}
      set={next => update({ tunEnabled: next, mtu: !next && invalidMtu ? saved.mtu : value.mtu })} />
    <Toggle label={t("系统代理", "System proxy")} disabled={!systemProxySupported} checked={systemProxy}
      set={next => update({ systemProxy: next, proxyPort: !next && invalid ? saved.proxyPort : proxyPort })} />
    <p className="hint" role="status">{trafficHint(value)}</p>
    {systemProxy && <div className="tool-field">
      <label htmlFor="proxy-port" className="text-sm font-medium">{portLabel}</label>
      <GlassInput id="proxy-port" aria-label={portLabel} aria-invalid={invalid} aria-describedby="port-help"
        material="tinted" className="w-full bg-ice text-ink" start={<span className="tabular-nums">127.0.0.1:</span>}
        inputMode="numeric" autoComplete="off" maxLength={5} value={String(proxyPort || "")}
        clearLabel={t("清空端口", "Clear port")} placeholder="7890"
        onValueChange={input => { if (/^\d*$/.test(input)) update({ proxyPort: Number(input) }); }} />
      <p className="hint" id="port-help" role="status">{invalid
        ? t("请输入 1024 到 65535 之间的端口号。", "Enter a port between 1024 and 65535.")
        : t("仅限本机访问，不向局域网开放。", "Only accessible on this device.")}</p>
    </div>}
  </section>;
}

function Advanced({ value, update, saved }: AdvancedEditor) {
  return <>
    <TrafficControls value={value} update={update} saved={saved} />
    <div className="tool-field">
      <h2>{t("全局覆写", "Global overrides")}</h2>
      <p className="hint">{t("默认沿用订阅设置，单份配置的覆写优先。",
        "Subscription settings apply by default. Profile overrides take priority.")}</p>
    </div>
    <OverrideFields value={value} update={update} tunEnabled={value.tunEnabled} />
    <div className="tool-field">
      <Toggle label={t("局域网直连", "Direct LAN access")} checked={value.bypassLan} set={bypassLan => update({ bypassLan })} />
      <p className="hint">{t("在规则模式下优先直连 IPv4 和 IPv6 内网地址。", "Prioritize local IPv4 and IPv6 addresses in Rule mode.")}</p>
    </div>
    <div className="tool-field">
      <h2>{t("延迟测试超时", "Latency test timeout")}</h2>
      <Choices label={t("延迟测试超时", "Latency test timeout")} value={String(value.timeout)}
        choices={["3", "5", "10", "15"].map(n => [n, n + " s"] as const)}
        onChange={v => update({ timeout: Number(v) })} />
    </div>
    <GlassButton size="lg" material="tinted" className="bg-ice text-accent"
      onClick={() => update({ ...networkDefaults, ...trafficDefaults, bypassLan: false, timeout: 5 })}>
      {t("恢复默认值", "Restore defaults")}
    </GlassButton>
  </>;
}
