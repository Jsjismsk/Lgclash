import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AppWindow, Search } from "lucide-react";
import LatticeLoader from "@/components/LatticeLoader";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DetailHeader } from "@/Detail";
import { android, request, trafficLabel, type NetworkSettings, type ProxyClient } from "@/proxy";
import { Choices, ClearableInput, Note, Toggle } from "@/SettingControls";
import { notifyFailure, withPendingFeedback } from "@/feedback";
import { SaveButton } from "@/SaveButton";
import { nativeMessage, t } from "@/locale";

import { Sharing } from "./routing/Sharing";
import type { SharingState } from "./routing/model";
const sharing = (operation: string, address: string, port: number) => request<SharingState>({action:"sharing",operation,address,port});

type AppEntry = {
  name: string;
  packageName: string;
  system: boolean;
  uid: number;
  proxyRecommendation?: "proxy" | "direct" | "unknown";
};
type Editor = { value: NetworkSettings; update: (patch: Partial<NetworkSettings>) => void };
const trafficDefaults = {
  tunEnabled: true, systemProxy: false, proxyPort: 7890, tunStack: "gvisor", dnsHijack: false,
  bypassPrivateRoute: false, routeAddress: "", routeExcludeAddress: "", proxyExclusions: "",
  allowBypass: false, metered: true, congestionControl: "",
} as const;
const validPort = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;

export function NetworkPanel({ access, back, client }: { access: boolean; back: () => void; client: ProxyClient }) {
  const running = client.status.phase === "running";
  const [saved, setSaved] = useState<NetworkSettings>();
  const [value, setValue] = useState<NetworkSettings>();
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<string | null>(null);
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
  const togglePackage = useCallback((pkg: string, checked: boolean) => {
    setValue(previous => {
      if (!previous) return previous;
      const next = new Set(previous.packages);
      if (checked) next.add(pkg);
      else next.delete(pkg);
      return { ...previous, packages: [...next] };
    });
  }, []);
  const valid = value && (value.systemProxy
    ? value.systemProxySupported && validPort(value.proxyPort)
    : value.tunEnabled);
  const validAccess = !access || value?.access !== "only" || value.packages.length > 0;
  const canSave = valid && validAccess && !client.locked && !busy && JSON.stringify(saved) !== JSON.stringify(value);
  async function save() {
    if (!value || !canSave) return false;
    setBusy(true);
    try {
      const next = await withPendingFeedback(request<NetworkSettings>({ action: "setNetworkSettings", options: value }));
      setValue(next);
      setSaved(next);
      setMessage("");
      return true;
    } catch (e) {
      const error = typeof e === "string" ? nativeMessage(e) : t("保存失败，请检查设置。", "Check your settings.");
      notifyFailure(error);
      return false;
    } finally {
      await client.reload();
      setBusy(false);
    }
  }
  return <section className="page tools-page network-page settings-ui" data-stagger="">
    <DetailHeader title={access ? t("访问控制", "App access") : t("高级配置", "Advanced")}
      back={picker ? () => setPicker(null) : back}>
      <SaveButton busy={busy} disabled={!canSave} save={save} />
    </DetailHeader>
    {!android ? <Note message={t("请在 Android 应用中管理网络设置。", "Manage network settings on Android.")} />
      : message ? <Note message={message} retry={!value ? () => setRetry(n => n + 1) : undefined} />
      : access && !value ? <AccessLoading />
        : running && <Note message={t("保存后将自动重启代理。", "Saving will restart the proxy.")} />}
    {value && saved && <FieldGroup className="tool-fields network-options w-auto" inert={client.locked || busy} data-stagger="">
      {!access && <Sharing call={sharing} t={t} running={running} />}
      {access ? <Access value={value} update={update} toggle={togglePackage} />
        : <Advanced value={value} saved={saved} update={update} picker={picker} setPicker={setPicker} />}
    </FieldGroup>}
  </section>;
}

type PackageToggle = (pkg: string, checked: boolean) => void;

// Incoming batches of icons and individual picks only change the affected rows.
const AppRow = memo(function AppRow({ app, icon, checked, toggle }: {
  app: AppEntry; icon?: string; checked?: boolean; toggle: PackageToggle;
}) {
  const name = app.name || app.packageName;
  return <li data-package={app.uid > 0 ? app.packageName : undefined}><div className="settings-row access-app">
    {icon ? <img width={36} height={36} alt="" decoding="async" src={icon} /> : <AppWindow aria-hidden size={36} strokeWidth={1.2} />}
    {checked == null ? <div className="access-app-info">
      <span data-slot="field-label" className="font-medium">{name}</span>
      <FieldDescription>{app.packageName}</FieldDescription>
    </div> : <Toggle label={name} description={app.packageName} checked={checked}
      set={next => toggle(app.packageName, next)} />}
  </div></li>;
});

function AccessLoading() {
  return <div className="access-loading hint" role="status">
    <LatticeLoader />
    <span>{t("正在读取应用…", "Loading apps…")}</span>
  </div>;
}

function AppList({ rows, picked, editable, toggle }: {
  rows: AppEntry[]; picked: Set<string>; editable: boolean; toggle: PackageToggle;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [visible, setVisible] = useState<string[]>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState<string[]>();
  useEffect(() => {
    const element = list.current!;
    if (!element.childElementCount) {
      setVisible([]);
      return;
    }
    const nearby = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const pkg = (entry.target as HTMLElement).dataset.package;
        if (!pkg) continue;
        if (entry.isIntersecting) nearby.add(pkg);
        else nearby.delete(pkg);
      }
      setVisible([...nearby]);
    }, { root: element.closest(".network-options"), rootMargin: "160px 0px" });
    for (const row of element.children) {
      if (row.hasAttribute("data-package")) observer.observe(row);
    }
    return () => observer.disconnect();
  }, [rows]);

  // Fetch icons serially so a fast scroll cannot fill the Android app worker's queue.
  useEffect(() => {
    if (batch) return;
    const missing = visible.filter(pkg => !Object.prototype.hasOwnProperty.call(icons, pkg)).slice(0, 24);
    if (missing.length) setBatch(missing);
  }, [batch, icons, visible]);
  useEffect(() => {
    if (!batch) return;
    let active = true;
    void request<{ icons: Record<string, string> }>({ action: "appIcons", packages: batch })
      .then(result => result.icons)
      .catch(() => ({} as Record<string, string>))
      .then(next => {
        if (active) {
          setIcons(current => ({ ...current, ...Object.fromEntries(batch.map(pkg => [pkg, next[pkg] ?? ""])) }));
          setBatch(undefined);
        }
      });
    return () => { active = false; };
  }, [batch]);

  return <ul ref={list} className={rows.length ? "settings-list access-app-list" : "hidden"}>
    {rows.map(app => <AppRow key={app.packageName} app={app} icon={icons[app.packageName]}
      checked={editable ? picked.has(app.packageName) : undefined} toggle={toggle} />)}
  </ul>;
}

function Access({ value, update, toggle }: Editor & { toggle: PackageToggle }) {
  const [query, setQuery] = useState("");
  const [system, setSystem] = useState(false);
  const [apps, setApps] = useState<AppEntry[]>();
  const [failure, setFailure] = useState(false);
  const [retry, setRetry] = useState(0);
  const editable = value.access !== "all";
  const picked = useMemo(() => new Set(value.packages), [value.packages]);
  useEffect(() => {
    let active = true;
    setFailure(false);
    void request<{ apps: AppEntry[] }>({ action: "installedApps" }).then(result => {
      if (active) setApps([...result.apps].sort((a, b) => a.name.localeCompare(b.name)));
    }).catch(() => { if (active) setFailure(true); });
    return () => { active = false; };
  }, [retry]);
  const rows = useMemo(() => {
    if (!apps) return [];
    const keys = new Set(apps.map(app => app.packageName));
    const unknown = (editable ? [...picked] : []).filter(name => !keys.has(name)).map(packageName => ({
      name: t("应用不可用", "Unavailable"), packageName, system: false, uid: -1,
    }));
    const search = query.toLowerCase().trim();
    return [...unknown, ...apps].filter(app =>
      (system || !app.system || (editable && picked.has(app.packageName))) &&
      (app.name + " " + app.packageName).toLowerCase().includes(search));
  }, [apps, system, editable, picked, query]);
  const recommendations = useMemo(() => ({
    proxy: apps?.filter(app => app.proxyRecommendation === "proxy") ?? [],
    direct: apps?.filter(app => app.proxyRecommendation === "direct") ?? [],
  }), [apps]);

  function selectRecommended(kind: keyof typeof recommendations) {
    const selected = recommendations[kind];
    if (!selected.length) return;
    update({ access: kind === "proxy" ? "only" : "except", packages: selected.map(app => app.packageName) });
    if (selected.some(app => app.system)) setSystem(true);
    setQuery("");
  }

  return <>
    <Field className="tool-field">
      <Choices<NetworkSettings["access"]> label={t("代理范围", "VPN scope")} value={value.access}
        choices={[["all", t("全部应用", "All")], ["only", t("仅所选", "Selected")], ["except", t("排除所选", "Exclude")]]}
        onChange={access => update({ access })} />
      <FieldDescription>{value.access === "all" ? t("所选接管方式适用于本机其他所有应用。", "Apply the selected mode to all other apps on this device.")
        : value.access === "only" ? picked.size
          ? t("仅选中的应用使用代理。", "Only selected apps use the VPN.")
          : t("至少选择一个使用代理的应用。", "Select at least one app to use the VPN.")
        : t("选中的应用绕过代理。", "Selected apps bypass the VPN.")}</FieldDescription>
      {!value.tunEnabled && <FieldDescription>{t("仅开启了系统代理。范围内的应用如果忽略代理设置，仍会直连。",
        "Only the system proxy is on. Included apps can still connect directly if they ignore it.")}</FieldDescription>}
    </Field>
    {failure ? <Note message={t("无法加载应用。", "Could not load apps.")} retry={() => setRetry(n => n + 1)} />
      : !apps ? <AccessLoading /> : <>
      <Field className="tool-field">
        <FieldLabel>{t("智能选择", "Smart selection")}</FieldLabel>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-auto whitespace-normal"
            disabled={!recommendations.proxy.length} onClick={() => selectRecommended("proxy")}>
            {t("选择代理应用", "Select proxy apps")}
          </Button>
          <Button type="button" variant="outline" className="h-auto whitespace-normal"
            disabled={!recommendations.direct.length} onClick={() => selectRecommended("direct")}>
            {t("选择直连应用", "Select direct apps")}
          </Button>
        </div>
        <FieldDescription>{recommendations.proxy.length || recommendations.direct.length
          ? t("推荐包含系统应用，可手动调整后保存。", "Suggestions include system apps. Review and adjust before saving.")
          : t("没有可推荐的应用，可以手动选择。", "Select apps manually when no suggestions are available.")}</FieldDescription>
      </Field>
      <Toggle label={t("显示系统应用", "Show system apps")} checked={system} set={setSystem} />
      <ClearableInput icon={<Search aria-hidden />} clearLabel={t("清空", "Clear")}
        aria-label={t("搜索应用", "Search apps")} placeholder={t("应用名称或包名", "App name or package")}
        autoComplete="off" value={query} onValueChange={setQuery} />
      <div className="flex items-center justify-between gap-2">
        <span className="hint" role="status">{editable
          ? t(`已选 ${picked.size}`, `${picked.size} selected`)
          : t(`${rows.length} 个应用`, `${rows.length} apps`)}</span>
        {editable && <Button type="button" variant="ghost" disabled={!picked.size} onClick={() => update({ packages: [] })}>
          {t("取消全选", "Deselect all")}
        </Button>}
      </div>
      <AppList rows={rows} picked={picked} editable={editable} toggle={toggle} />
      {!rows.length && <Note message={t("没有匹配的应用。", "No matching apps.")} />}
      <p className="hint">{t("仅列出系统允许查看的应用。共享同一 UID 的应用会使用相同规则。", "Only apps visible to Android are listed. Apps with a shared UID follow the same rule.")}</p>
      </>}
  </>;
}

function Category({ title, summary, children }: {
  title: string; summary?: string; children: ReactNode;
}) {
  return <AccordionItem value={title} className="override-section">
    <AccordionTrigger aria-label={title}>
      <span className="flex-1">{title}</span>
      {summary && <span className="override-summary">{summary}</span>}
    </AccordionTrigger>
    <AccordionContent>
      <FieldGroup className="override-content">{children}</FieldGroup>
    </AccordionContent>
  </AccordionItem>;
}

type Picker = { picker: string | null; setPicker: (name: string | null) => void };
function OptionList({ label, value, set, choices, picker, setPicker }: Picker & {
  label: string; value: string; set: (next: string) => void; choices: [string, string][];
}) {
  const id = useId();
  return <Field>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Select value={value} onValueChange={set} open={picker === id} onOpenChange={open => setPicker(open ? id : null)}>
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent className="settings-popup" position="popper" collisionPadding={12}>
        <SelectGroup>
          {choices.map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  </Field>;
}

function Lines({ label, value, set, example }: {
  label: string; value: string; set: (text: string) => void; example: string;
}) {
  const id = useId();
  return <Field>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <Textarea id={id} rows={2} spellCheck={false} autoCapitalize="none" autoCorrect="off"
      autoComplete="off" value={value} placeholder={example} onChange={e => set(e.target.value)} />
  </Field>;
}

type AdvancedEditor = Editor & Picker & { saved: NetworkSettings };

function trafficHint({ tunEnabled, systemProxy, systemProxySupported }: NetworkSettings) {
  if (!systemProxySupported) return t("当前设备使用 TUN。系统代理需要 Android 10 或更高版本。",
    "This device uses TUN. System proxy requires Android 10 or later.");
  if (!tunEnabled && !systemProxy) return t("至少开启一项才能保存。两项可同时开启。",
    "Enable at least one option to save. You can use both.");
  if (!systemProxy) return t("TUN 接管所选应用的网络流量。可同时开启系统代理。",
    "TUN routes traffic from included apps. You can also enable the system proxy.");
  if (tunEnabled) return t("支持系统代理的应用可使用本机 HTTP 代理，其余流量由 TUN 接管。",
    "Compatible apps can use the local HTTP proxy. TUN handles the remaining traffic.");
  return t("仍需系统代理授权。仅支持系统代理的应用会通过代理发送 HTTP 和 HTTPS 请求。其他流量和系统 DNS 直连。",
    "VPN permission is still required. Only apps that honor the HTTP proxy use it. Other traffic and system DNS go directly.");
}

function dnsHint({ activeDnsEnabled, dnsHijack }: NetworkSettings) {
  if (activeDnsEnabled === undefined) return t("仅对启用了内置 DNS 的配置生效。", "Requires a profile with built-in DNS enabled.");
  if (!activeDnsEnabled) return t("当前配置已关闭内置 DNS，劫持不生效。要启用，请在该配置的 DNS 覆写中打开内置 DNS。",
    "Built-in DNS is off for this profile. Enable it in the profile’s DNS overrides to use interception.");
  return dnsHijack
    ? t("当前配置已启用内置 DNS。TUN 内所有发往 53 端口的 TCP 和 UDP 请求都将交给它解析。",
      "Built-in DNS is on. TUN will send all TCP and UDP requests on port 53 to it.")
    : t("当前配置已启用内置 DNS。仅处理发往虚拟 DNS 地址的查询，其他 53 端口请求按规则转发。",
      "Built-in DNS handles queries to the virtual DNS address. Other port 53 traffic follows the routing rules.");
}

function TrafficControls({ value, update, saved, ...menu }: AdvancedEditor) {
  const { tunEnabled, systemProxy, systemProxySupported, proxyPort } = value;
  const invalid = !validPort(proxyPort);
  const portLabel = t("本机代理端口", "Local proxy port");
  return <FieldGroup className="tool-field traffic-controls" aria-labelledby="traffic-heading">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2 id="traffic-heading">{t("流量接管", "Traffic capture")}</h2>
      <span className="text-sm text-accent">{trafficLabel(value)}</span>
    </div>
    <Toggle help="tun" label={t("TUN 模式", "TUN mode")} disabled={!systemProxySupported} checked={tunEnabled}
      set={tunEnabled => update({ tunEnabled })} />
    <Toggle label={t("系统代理", "System proxy")} disabled={!systemProxySupported} checked={systemProxy}
      set={next => update({ systemProxy: next, proxyPort: !next && invalid ? saved.proxyPort : proxyPort })} />
    <p className="hint" role="status">{trafficHint(value)}</p>
    <Accordion type="multiple" className="grid gap-3">
      {tunEnabled && <Category title={t("TUN 配置", "TUN settings")} summary="Mihomo">
        <OptionList {...menu} label={t("拥塞控制", "Congestion control")} value={value.congestionControl || "default"}
          choices={[["default", t("默认", "Default")], ["cubic", "CUBIC"], ["reno", "Reno"], ["bbr", "BBR"], ["bbr3", "BBR3"]]}
          set={next => update({ congestionControl: next === "default" ? "" : next as NetworkSettings["congestionControl"] })} />
        <Toggle help="hijack" label={t("劫持 53 端口的 DNS 请求", "Intercept DNS on port 53")} checked={value.dnsHijack}
          set={dnsHijack => update({ dnsHijack })} />
        <p className="hint" role="status">{dnsHint(value)}</p>
        <Toggle help="bypass" label={t("绕过私有网段", "Bypass private routes")} checked={value.bypassPrivateRoute}
          set={bypassPrivateRoute => update({ bypassPrivateRoute })} />
        <Lines label={t("路由地址", "Included routes")} value={value.routeAddress} example={"0.0.0.0/0\n::/0"}
          set={routeAddress => update({ routeAddress })} />
        <Lines label={t("排除路由", "Excluded routes")} value={value.routeExcludeAddress} example="192.168.1.0/24"
          set={routeExcludeAddress => update({ routeExcludeAddress })} />
        <p className="hint">{t("每行一个 CIDR。路由地址留空时接管全部已启用的地址族，排除项优先。",
          "One CIDR per line. Empty includes capture all enabled address families. Exclusions take priority.")}</p>
      </Category>}
      <Category title={t("系统代理配置", "System proxy settings")} summary={systemProxy ? "127.0.0.1" : undefined}>
        <Toggle label={t("允许应用绕过代理", "Allow apps to bypass")} checked={value.allowBypass} set={allowBypass => update({ allowBypass })} />
        {systemProxySupported && <Toggle label={t("标记为按流量计费", "Metered connection")} checked={value.metered} set={metered => update({ metered })} />}
        {systemProxy && <>
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor="proxy-port">{portLabel}</FieldLabel>
            <ClearableInput id="proxy-port" aria-label={portLabel} aria-invalid={invalid} aria-describedby="port-help"
              icon={<span className="tabular-nums">127.0.0.1:</span>}
              inputMode="numeric" autoComplete="off" maxLength={5} value={String(proxyPort || "")}
              clearLabel={t("清空端口", "Clear port")} placeholder="7890"
              onValueChange={input => { if (/^\d*$/.test(input)) update({ proxyPort: Number(input) }); }} />
            <FieldDescription id="port-help" role="status">{invalid
              ? t("请输入 1024 到 65535 之间的端口号。", "Enter a port between 1024 and 65535.")
              : t("仅限本机访问，不向局域网开放。", "Only accessible on this device.")}</FieldDescription>
          </Field>
          <Lines label={t("绕过域名", "Bypass domains")} example={"localhost\n*.example.com"} value={value.proxyExclusions}
            set={proxyExclusions => update({ proxyExclusions })} />
          <p className="hint">{t("每行一个域名，支持 * 通配符。仅影响遵循系统代理的应用。", "One domain per line. Use * as a wildcard. Applies to apps using the system proxy.")}</p>
        </>}
      </Category>
    </Accordion>
  </FieldGroup>;
}

function Advanced(editor: AdvancedEditor) {
  const { value, update } = editor;
  return <>
    <TrafficControls {...editor} />
    <p className="hint">{t("IPv6、内置 DNS、MTU 和分流规则可在「配置 → ⋯ → 配置覆写」中单独设置。",
      "Set IPv6, built-in DNS, MTU and routing rules under Profiles → More → Overrides.")}</p>
    <Field className="tool-field">
      <h2>{t("延迟测试超时", "Latency test timeout")}</h2>
      <Choices label={t("延迟测试超时", "Latency test timeout")} value={String(value.timeout)}
        choices={["3", "5", "10", "15"].map(n => [n, n + " s"] as const)}
        onChange={v => update({ timeout: Number(v) })} />
    </Field>
    <Button size="lg" type="button" variant="outline"
      onClick={() => update({ ...trafficDefaults, timeout: 5 })}>
      {t("恢复默认值", "Restore defaults")}
    </Button>
  </>;
}
