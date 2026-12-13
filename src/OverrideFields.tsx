import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { t } from "@/locale";
import type { NetworkOverrides, NetworkPlan, OverrideChoice, ProfileOverrides } from "@/proxy";
import { Toggle } from "@/SettingControls";

export const networkDefaults: NetworkOverrides = {
  ipv6: "profile", dnsIpv6: "profile", dnsEnabled: "profile", concurrent: "profile", mtu: 0, dns: "",
  dnsMode: "profile", dnsListen: "", dnsUseHosts: "profile", dnsUseSystemHosts: "profile",
  dnsRespectRules: "profile", dnsPreferH3: "profile", dnsCacheAlgorithm: "profile",
  fakeIpFilter: "", fakeIpFilterMode: "profile", defaultNameserver: "", nameserver: "", fallback: "",
  proxyServerNameserver: "", directNameserver: "", prependRules: "",
};

export type EffectiveSettings = NetworkPlan & {
  concurrent: boolean;
  sniffer: boolean;
  dnsMode: string;
  dnsUseHosts: boolean;
  dnsUseSystemHosts: boolean;
  dnsRespectRules: boolean;
  dnsPreferH3: boolean;
};

export function Category({ title, summary, children }: {
  title: string; summary?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <section className="override-section">
    <button type="button" className="override-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="flex-1 text-left font-semibold">{title}</span>
      {summary && <span className="text-xs text-muted">{summary}</span>}
      <ChevronDown aria-hidden size={17} />
    </button>
    {open && <div className="override-content">{children}</div>}
  </section>;
}

function OverrideSwitch({ label, value, effective, set }: {
  label: string; value: OverrideChoice; effective?: boolean;
  set: (value: OverrideChoice) => void;
}) {
  const inherited = value === "profile";
  const reset = t("跟随配置", "Inherit");
  return <div className="override-switch">
    <Toggle label={label} checked={inherited ? !!effective : value === "on"} set={on => set(on ? "on" : "off")} />
    <div className="flex items-center justify-between gap-2 text-xs">
      {inherited ? <>
        <span className="text-muted">{reset}</span>
        <button type="button" className="text-accent" onClick={() => set(effective ? "on" : "off")}>
          {effective ? t("固定开启", "Set on") : t("固定关闭", "Set off")}
        </button>
      </> : <>
        <span className="text-accent">{value === "on" ? t("强制开启", "Always on") : t("强制关闭", "Always off")}</span>
        <button type="button" aria-label={label + " · " + reset} className="inline-flex items-center gap-1 text-muted"
          onClick={() => set("profile")}><RotateCcw size={13} />{reset}</button>
      </>}
    </div>
  </div>;
}

export function OptionList({ label, value, set, choices }: {
  label: string; value: string; set: (next: string) => void; choices: [string, string][];
}) {
  return <GlassSelect className="w-full!" label={label} value={value}
    options={choices.map(([value, label]) => ({ value, label }))} onValueChange={v => { if (v !== null) set(v); }} />;
}

export function Lines({ label, value, set, example, allowEmpty = false }: {
  label: string; value: string; set: (text: string) => void; example: string; allowEmpty?: boolean;
}) {
  const clear = allowEmpty && value === "[]";
  return <div className="override-lines">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium">{label}</span>
      {allowEmpty && <button type="button" className="text-xs text-accent" onClick={() => set(clear ? "" : "[]")}>
        {clear ? t("跟随配置", "Inherit") : t("覆盖为空", "Use empty list")}
      </button>}
    </div>
    <textarea aria-label={label} rows={2} spellCheck={false} autoCapitalize="none" autoCorrect="off"
      autoComplete="off" readOnly={clear} value={clear ? "" : value}
      placeholder={clear ? t("已覆盖为空列表", "Empty list") : example}
      onChange={e => set(e.target.value)} />
  </div>;
}

function RuleEditor({ value, set }: { value: string; set: (text: string) => void }) {
  const rules = value ? value.split("\n") : [];
  const [input, setInput] = useState("");
  const add = () => {
    if (!input.trim()) return;
    set([input.trim(), ...rules].join("\n"));
    setInput("");
  };
  return <>
    <p className="hint">{t("新规则插到首行，按从上到下的顺序优先匹配。策略可以填策略组名、DIRECT 或 REJECT。",
      "New rules go first. Enter a policy group, DIRECT or REJECT as the target.")}</p>
    <div className="flex min-w-0 items-center gap-2">
      <GlassInput material="tinted" className="min-w-0 flex-1 bg-ice text-ink" value={input}
        aria-label={t("新规则", "New rule")} placeholder="DOMAIN,example.org,DIRECT"
        autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={4096}
        onValueChange={setInput} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) add(); }} />
      <GlassButton aria-label={t("添加规则", "Add rule")} material="tinted" className="bg-glacier text-accent px-3!"
        disabled={!input.trim()} onClick={add} icon={<Plus />} />
    </div>
    {rules.map((rule, i) => <div className="override-rule" key={i}>
      <input aria-label={t("规则", "Rule") + " " + (i + 1)} spellCheck={false} autoCapitalize="none"
        value={rule} onChange={e => set(rules.map((r, j) => i === j ? e.target.value : r).join("\n"))} />
      <button type="button" aria-label={t("上移", "Move up")} disabled={!i} onClick={() => {
        const copy = [...rules];
        copy.splice(i, 1);
        copy.splice(i - 1, 0, rule);
        set(copy.join("\n"));
      }}><ChevronUp size={17} /></button>
      <button type="button" aria-label={t("删除规则", "Remove rule")} onClick={() =>
        set(rules.filter((_, j) => i !== j).join("\n"))}><Trash2 size={16} /></button>
    </div>)}
  </>;
}

type Props = {
  value: NetworkOverrides; update: (patch: Partial<NetworkOverrides>) => void;
  local?: { effective: EffectiveSettings; value: ProfileOverrides; update: (patch: Partial<ProfileOverrides>) => void };
};

export function MtuField({ value, update }: Pick<Props, "value" | "update">) {
  return <div className="tool-field">
    <h2>TUN MTU</h2>
    <GlassInput aria-label="TUN MTU" material="tinted" className="w-full bg-ice text-ink"
      inputMode="numeric" value={String(value.mtu || "")} placeholder={t("跟随配置", "Inherit")}
      clearLabel={t("清空 MTU", "Clear MTU")} maxLength={4}
      onValueChange={text => { if (/^\d*$/.test(text)) update({ mtu: Number(text) }); }} />
    <p className="hint">{t("1280–9000 字节，留空沿用配置。", "1280–9000 bytes. Leave blank to inherit.")}</p>
  </div>;
}

export function OverrideFields({ value, update, local }: Props) {
  const saved = local?.effective;
  const inherit: [string, string] = ["profile", t("跟随配置", "Inherit")];
  const ruleCount = value.prependRules.split("\n").filter(Boolean).length;
  const dnsFields = [
    ["defaultNameserver", t("默认 DNS", "Default nameserver"), "223.5.5.5\n1.1.1.1"],
    ["nameserver", t("主 DNS", "Nameserver"), "https://dns.google/dns-query"],
    ["fallback", t("备用 DNS", "Fallback"), "tls://1.1.1.1"],
    ["proxyServerNameserver", t("代理节点 DNS", "Proxy server nameserver"), "https://dns.alidns.com/dns-query"],
    ["directNameserver", t("直连 DNS", "Direct nameserver"), "223.5.5.5"],
  ] as const;
  const listen = t("监听地址", "Listen");
  return <>
    <Category title={t("常规", "General")} summary={local ? t("网络与嗅探", "Network & sniffing") : "IPv6 · TCP"}>
      <OverrideSwitch label={t("IPv6 流量", "IPv6 traffic")} effective={saved?.ipv6}
        value={value.ipv6} set={ipv6 => update({ ipv6 })} />
      <OverrideSwitch label={t("TCP 并发连接", "Concurrent TCP dialing")} effective={saved?.concurrent}
        value={value.concurrent} set={concurrent => update({ concurrent })} />
      {local && <>
        <OverrideSwitch label={t("域名嗅探", "Domain sniffing")} effective={local.effective.sniffer}
          value={local.value.sniffer} set={sniffer => local.update({ sniffer })} />
        <MtuField value={value} update={update} />
      </>}
    </Category>
    <Category title="DNS" summary={saved?.dnsMode || t("解析与缓存", "Resolver & cache")}>
      <OverrideSwitch label={t("内置 DNS", "Built-in DNS")} effective={saved?.dnsEnabled}
        value={value.dnsEnabled} set={dnsEnabled => update({ dnsEnabled })} />
      <div className="tool-field">
        <span className="text-sm font-medium">{listen}</span>
        <GlassInput aria-label={listen} className="w-full bg-ice text-ink" material="tinted" autoCapitalize="none"
          placeholder="127.0.0.1:1053" autoComplete="off" value={value.dnsListen} onValueChange={dnsListen => update({ dnsListen })} />
        <p className="hint">{t("本机 TCP 和 UDP 端口 1024–65535。留空继承，填 off 关闭监听。", "Local TCP and UDP ports 1024–65535. Leave blank to inherit or enter off to disable.")}</p>
      </div>
      <OverrideSwitch label={t("使用 Hosts", "Use hosts")} effective={saved?.dnsUseHosts} value={value.dnsUseHosts} set={dnsUseHosts => update({ dnsUseHosts })} />
      <OverrideSwitch label={t("使用系统 Hosts", "Use system hosts")} effective={saved?.dnsUseSystemHosts} value={value.dnsUseSystemHosts} set={dnsUseSystemHosts => update({ dnsUseSystemHosts })} />
      <OverrideSwitch label="DNS IPv6" effective={saved?.dnsIpv6} value={value.dnsIpv6} set={dnsIpv6 => update({ dnsIpv6 })} />
      <p className="hint">{t("IPv6 流量和 DNS IPv6 都开启时才会返回 AAAA 记录。", "AAAA replies require both IPv6 traffic and DNS IPv6.")}</p>
      <OverrideSwitch label={t("遵循分流规则", "Respect rules")} effective={saved?.dnsRespectRules} value={value.dnsRespectRules} set={dnsRespectRules => update({ dnsRespectRules })} />
      <p className="hint">{t("开启后需在下方或原配置中指定代理节点 DNS。", "Requires a proxy server nameserver here or in the profile.")}</p>
      <OverrideSwitch label={t("优先使用 HTTP/3", "Prefer H3")} effective={saved?.dnsPreferH3} value={value.dnsPreferH3} set={dnsPreferH3 => update({ dnsPreferH3 })} />
      <OptionList label={t("缓存算法", "Cache algorithm")} value={value.dnsCacheAlgorithm}
        choices={[inherit, ["lru", "LRU"], ["arc", "ARC"]]} set={v => update({ dnsCacheAlgorithm: v as NetworkOverrides["dnsCacheAlgorithm"] })} />
      <OptionList label={t("DNS 模式", "DNS mode")} value={value.dnsMode}
        choices={[inherit, ["fake-ip", "Fake IP"], ["redir-host", "Redir Host"]]} set={v => update({ dnsMode: v as NetworkOverrides["dnsMode"] })} />
      <h2>Fake IP</h2>
      <Lines label={t("Fake IP 过滤列表", "Fake-IP filter")} value={value.fakeIpFilter} set={fakeIpFilter => update({ fakeIpFilter })}
        example={"*.lan\n+.local"} allowEmpty />
      <OptionList label={t("Fake IP 过滤模式", "Fake-IP filter mode")} value={value.fakeIpFilterMode}
        choices={[inherit, ["blacklist", t("黑名单", "Blacklist")], ["whitelist", t("白名单", "Whitelist")], ["rule", t("规则", "Rule")]]}
        set={v => update({ fakeIpFilterMode: v as NetworkOverrides["fakeIpFilterMode"] })} />
      <h2>{t("DNS 服务器", "Nameservers")}</h2>
      <p className="hint">{t("每行一项。留空继承，填写后替换该列表。", "One entry per line. Leave blank to inherit or enter a replacement list.")}</p>
      {value.dns && <div className="tool-field">
        <span className="text-sm">{t("旧版单地址覆写", "Legacy server override")}</span>
        <GlassInput aria-label={t("上游 DNS", "DNS server")} material="tinted" value={value.dns}
          onValueChange={dns => update({ dns })} clearable clearLabel={t("清除", "Clear")} />
        <p className="hint">{t("原有单地址会启用 DNS 并清空备用列表，下方单独填写的列表优先。", "This enables DNS and clears fallback. The lists below take precedence.")}</p>
      </div>}
      {dnsFields.map(([key, label, example]) => <Lines key={key} label={label} example={example}
        value={value[key]} set={text => update({ [key]: text })} allowEmpty={key !== "nameserver" && key !== "defaultNameserver"} />)}
    </Category>
    <Category title={t("前置规则", "Prepend rules")} summary={ruleCount ? String(ruleCount) : t("添加规则", "Add rules")}>
      <RuleEditor value={value.prependRules} set={prependRules => update({ prependRules })} />
    </Category>
  </>;
}
