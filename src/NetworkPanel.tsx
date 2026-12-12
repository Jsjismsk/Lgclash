import { useEffect, useMemo, useState } from "react";
import { AppWindow, Check, Search } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { DetailHeader } from "@/Detail";
import { android, request, type NetworkSettings } from "@/proxy";
import { Choices, Note, Toggle } from "@/SettingControls";
import { nativeMessage, t } from "@/locale";

type AppEntry = { name: string; packageName: string; system: boolean; uid: number };
type Editor = { value: NetworkSettings; update: (patch: Partial<NetworkSettings>) => void };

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
  async function save() {
    if (!value || busy || running) return;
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
        disabled={!value || running || busy || JSON.stringify(saved) === JSON.stringify(value)}
        onClick={save}>{busy ? t("正在保存", "Saving") : t("保存", "Save")}</GlassButton>
    </DetailHeader>
    {!android ? <Note message={t("请在 Android 应用中管理网络设置。", "Manage network settings on Android.")} />
      : running ? <Note message={t("断开代理后可以修改。", "Disconnect to edit these settings.")} />
      : message && <Note message={message} retry={!value ? () => setRetry(n => n + 1) : undefined} />}
    {value && <div className="tool-fields network-options" inert={running || busy} data-stagger="">
      {access ? <Access value={value} update={update} /> : <Advanced value={value} update={update} />}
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
      <p className="hint">{value.access === "all" ? t("其他应用的 IPv4 流量都通过 VPN。", "Route IPv4 traffic from other apps through the VPN.")
        : value.access === "only" ? t("仅选中的应用通过 VPN，其他应用直接联网。", "Only selected apps use the VPN. Others connect directly.")
        : t("选中的应用直接联网，其余应用通过 VPN。", "Selected apps bypass the VPN. Others use it.")}</p>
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

function Advanced({ value, update }: Editor) {
  return <>
    <div className="tool-field">
      <h2>{t("TCP 并发连接", "Concurrent TCP dialing")}</h2>
      <Choices<NetworkSettings["concurrent"]> label={t("TCP 并发连接", "Concurrent TCP dialing")} value={value.concurrent}
        choices={[["profile", t("跟随配置", "Profile")], ["on", t("开启", "On")], ["off", t("关闭", "Off")]]}
        onChange={concurrent => update({ concurrent })} />
    </div>
    <div className="tool-field">
      <Toggle label={t("局域网直连", "Direct LAN access")} checked={value.bypassLan} set={bypassLan => update({ bypassLan })} />
      <p className="hint">{t("在规则模式下优先直连私有 IPv4 网段。", "Prioritize private IPv4 ranges in Rule mode.")}</p>
    </div>
    <div className="tool-field">
      <h2>{t("默认 DNS", "Default DNS")}</h2>
      <GlassInput aria-label={t("默认 DNS", "Default DNS")} material="tinted" className="w-full bg-ice text-ink"
        autoComplete="off" inputMode="decimal" value={value.dns} maxLength={15} onValueChange={dns => update({ dns })}
        placeholder={t("跟随配置", "Use profile settings")} />
      <p className="hint">{t("留空沿用配置。填写 IPv4 地址会使用明文 DNS 并停用备用解析，专用域名策略仍有效。", "Leave empty to use the profile. An IPv4 address selects plain DNS without fallback. Domain-specific policies still apply.")}</p>
    </div>
    <div className="tool-field">
      <h2>VPN MTU</h2>
      <GlassInput aria-label="VPN MTU" material="tinted" className="w-full bg-ice text-ink"
        inputMode="numeric" value={String(value.mtu || "")} maxLength={4} onValueChange={text => {
          if (/^\d*$/.test(text)) update({ mtu: Number(text) });
        }} />
      <p className="hint">{t("范围 1280–9000 字节，默认 1500。", "1280–9000 bytes. Default 1500.")}</p>
    </div>
    <div className="tool-field">
      <h2>{t("延迟测试超时", "Latency test timeout")}</h2>
      <Choices label={t("延迟测试超时", "Latency test timeout")} value={String(value.timeout)}
        choices={["3", "5", "10", "15"].map(n => [n, n + " s"] as const)}
        onChange={v => update({ timeout: Number(v) })} />
    </div>
    <GlassButton size="lg" material="tinted" className="bg-ice text-accent"
      onClick={() => update({ mtu: 1500, bypassLan: false, dns: "", timeout: 5, concurrent: "profile" })}>
      {t("恢复默认值", "Restore defaults")}
    </GlassButton>
  </>;
}
