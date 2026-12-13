import { useState, type ReactNode } from "react";
import { ChevronUp, Plus, Trash2 } from "lucide-react";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import {
  GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger,
} from "@/components/liquid-glass/glass-accordion";
import { t } from "@/locale";
import type { NetworkPlan, ProfileOverrides } from "@/proxy";
import { Toggle } from "@/SettingControls";
import { useAppearance } from "@/theme/appearance";

export const defaults: ProfileOverrides = {
  enabled: false, bypassLan: false, yaml: "", sniffer: "profile",
  ipv6: "profile", dnsIpv6: "profile", dnsEnabled: "profile", concurrent: "profile", mtu: 0, dns: "",
  dnsMode: "profile", dnsListen: "", dnsUseHosts: "profile", dnsUseSystemHosts: "profile",
  dnsRespectRules: "profile", dnsPreferH3: "profile", dnsCacheAlgorithm: "profile",
  fakeIpFilter: "", fakeIpFilterMode: "profile", defaultNameserver: "", nameserver: "", fallback: "",
  proxyServerNameserver: "", directNameserver: "", prependRules: "",
};

export function Category({ title, summary, children }: {
  title: string; summary?: string; children: ReactNode;
}) {
  return <GlassAccordion variant="tiles" className="override-section" bounce={false} tempo="quick"
    tint={0.52} blur={5} optics={{ bendDepth: 0.18, refraction: 0.2, shadow: 0.1, fresnel: 0.25 }}>
    <GlassAccordionItem value={title} className="px-4!">
      <GlassAccordionTrigger className="items-center! gap-2! min-h-14 text-ink! hover:no-underline!">
        <span className="flex-1">{title}</span>
        {summary && <span className="text-xs font-normal text-muted">{summary}</span>}
      </GlassAccordionTrigger>
      <GlassAccordionContent className="override-content text-ink!">{children}</GlassAccordionContent>
    </GlassAccordionItem>
  </GlassAccordion>;
}

export function OptionList({ label, value, set, choices, disabled }: {
  label: string; value: string; set: (next: string) => void; choices: [string, string][]; disabled?: boolean;
}) {
  return <GlassSelect className="settings-select w-full!" label={label} disabled={disabled} value={value}
    options={choices.map(([value, label]) => ({ value, label }))} onValueChange={v => { if (v !== null) set(v); }} />;
}

export function Lines({ label, value, set, example, readOnly, hideLabel }: {
  label: string; value: string; set: (text: string) => void; example: string; readOnly?: boolean; hideLabel?: boolean;
}) {
  return <div className="override-lines">
    {!hideLabel && <span className="text-sm font-medium">{label}</span>}
    <textarea aria-label={label} rows={2} spellCheck={false} autoCapitalize="none" autoCorrect="off"
      autoComplete="off" readOnly={readOnly} value={value} placeholder={example} onChange={e => set(e.target.value)} />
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

type Flag = "ipv6" | "concurrent" | "sniffer" | "dnsEnabled" | "dnsUseHosts" | "dnsUseSystemHosts"
  | "dnsIpv6" | "dnsRespectRules" | "dnsPreferH3";
type GroupChoice = "dnsMode" | "dnsCacheAlgorithm" | "fakeIpFilterMode";
type ListKey = "fakeIpFilter" | "defaultNameserver" | "nameserver" | "fallback" | "proxyServerNameserver" | "directNameserver";
type FieldKey = Flag | GroupChoice | ListKey | "mtu" | "dnsListen";

function OverrideCheck({ label, checked, disabled, set }: {
  label: string; checked: boolean; disabled: boolean; set: (value: boolean) => void;
}) {
  const { ink, dark } = useAppearance();
  return <Checkbox label={label} theme={dark ? "dark" : "light"} color={ink}
    checked={checked} disabled={disabled} onChange={set} />;
}

export function OverrideFields({ value, inherited, effective, update }: {
  value: ProfileOverrides; inherited: ProfileOverrides; effective: NetworkPlan;
  update: (patch: Partial<ProfileOverrides>) => void;
}) {
  // Blank text is never stored as an override. Track the editing state separately
  // so clearing the last character does not immediately lock the field again.
  const [editing, setEditing] = useState(() => {
    const keys = Object.keys(defaults) as (keyof ProfileOverrides)[];
    return new Set(keys.filter(key => value[key] !== defaults[key]));
  });
  const enabled = value.enabled;
  const checked = (key: FieldKey) => enabled && editing.has(key);
  const field = (key: FieldKey, label: string) => (
    <OverrideCheck label={label} checked={checked(key)} disabled={!enabled} set={on => {
      setEditing(previous => {
        const next = new Set(previous);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
      update({ [key]: on ? inherited[key] : defaults[key] });
    }} />
  );
  const flag = (key: Flag, label: string) => (
    <div className="override-flag">
      {field(key, label)}
      <div className="override-value">
        <Toggle label={label} disabled={!checked(key)} checked={(checked(key) ? value : inherited)[key] === "on"}
          set={on => update({ [key]: on ? "on" : "off" })} />
      </div>
    </div>
  );
  const choice = (key: GroupChoice, label: string, choices: [string, string][]) => (
    <div className="override-option">
      {field(key, label)}
      <OptionList label={label} disabled={!checked(key)} value={(checked(key) ? value : inherited)[key]}
        set={next => update({ [key]: next })} choices={choices} />
    </div>
  );
  const list = (key: ListKey, label: string) => {
    const custom = checked(key);
    const text = custom ? value[key] : inherited[key];
    const empty = custom && text === "[]";
    return <div key={key} className="override-option">
      <div className="flex items-center justify-between gap-1">
        {field(key, label)}
        {custom && key !== "nameserver" && key !== "defaultNameserver" &&
          <GlassButton material="tinted" size="sm" className="bg-ice px-3! text-accent"
            onClick={() => update({ [key]: empty ? "" : "[]" })}>
            {empty ? t("编辑列表", "Edit list") : t("设为空列表", "Use empty list")}
          </GlassButton>}
      </div>
      <Lines label={label} hideLabel readOnly={!custom || empty} value={empty ? "" : text}
        example={empty ? t("空列表", "Empty list") : custom ? t("留空使用配置值", "Blank inherits the profile") : t("未设置", "Not set")}
        set={next => update({ [key]: next })} />
    </div>;
  };
  const ruleCount = value.prependRules.split("\n").filter(Boolean).length;
  const dns = (checked("dnsEnabled") ? value : inherited).dnsEnabled === "on";
  const listen = t("监听地址", "Listen");
  const readonly = t("启用覆写后可编辑。", "Enable overrides to edit.");
  return <div className="tool-fields override-groups">
    <Category title={t("常规", "General")} summary="IPv6 · TCP · MTU">
      {flag("ipv6", t("IPv6 流量", "IPv6 traffic"))}
      {flag("concurrent", t("TCP 并发连接", "Concurrent TCP dialing"))}
      {flag("sniffer", t("域名嗅探", "Domain sniffing"))}
      <div className="override-option">
        {field("mtu", "TUN MTU")}
        <GlassInput aria-label="TUN MTU" material="tinted" className="w-full bg-ice text-ink" readOnly={!checked("mtu")}
          inputMode="numeric" value={String((checked("mtu") ? value : inherited).mtu || "")}
          placeholder={String(inherited.mtu)} clearLabel={t("清空 MTU", "Clear MTU")} maxLength={4}
          onValueChange={text => { if (/^\d*$/.test(text)) update({ mtu: Number(text) }); }} />
        <p className="hint">{t("1280–9000 字节，留空使用配置值。", "1280–9000 bytes. Blank inherits the profile.")}</p>
      </div>
      <OverrideCheck label={t("局域网直连", "Direct LAN access")} checked={enabled && value.bypassLan} disabled={!enabled}
        set={bypassLan => update({ bypassLan })} />
    </Category>
    <Category title="DNS" summary={dns ? t("内置 DNS 已开启", "Built-in DNS on") : t("内置 DNS 已关闭", "Built-in DNS off")}>
      {flag("dnsEnabled", t("内置 DNS", "Built-in DNS"))}
      <p className="hint">{!dns
        ? t("关闭时使用系统 DNS，TUN 的 DNS 劫持不生效。", "System DNS is used. TUN DNS interception is inactive.")
        : t("开启后处理虚拟 DNS 地址的查询。若在 TUN 配置里同时开启劫持，还会处理所有经 TUN 发往 53 端口的请求。",
          "Handles the virtual DNS address. Enable interception in TUN settings to include all port 53 traffic in the tunnel.")}</p>
      <div className="override-option">
        {field("dnsListen", listen)}
        <GlassInput aria-label={listen} className="w-full bg-ice text-ink" material="tinted" autoCapitalize="none"
          placeholder={checked("dnsListen") ? "127.0.0.1:1053" : t("未设置", "Not set")} autoComplete="off"
          readOnly={!checked("dnsListen")} value={(checked("dnsListen") ? value : inherited).dnsListen}
          onValueChange={dnsListen => update({ dnsListen })} />
        <p className="hint">{t("订阅中的监听地址仅供查看。勾选后可指定本机回环地址和 1024–65535 端口。",
          "The profile listener is shown for reference. Check to bind a loopback address on port 1024–65535.")}</p>
      </div>
      {flag("dnsUseHosts", t("使用 Hosts", "Use hosts"))}
      {flag("dnsUseSystemHosts", t("使用系统 Hosts", "Use system hosts"))}
      {flag("dnsIpv6", "DNS IPv6")}
      <p className="hint">{t("IPv6 流量和 DNS IPv6 同时开启时才返回 AAAA 记录。", "AAAA replies require both IPv6 traffic and DNS IPv6.")}</p>
      {flag("dnsRespectRules", t("遵循分流规则", "Respect rules"))}
      <p className="hint">{t("开启时需在配置或覆写中指定代理节点 DNS。", "Requires a proxy server nameserver in the profile or overrides.")}</p>
      {flag("dnsPreferH3", t("优先使用 HTTP/3", "Prefer H3"))}
      {choice("dnsCacheAlgorithm", t("缓存算法", "Cache algorithm"), [["lru", "LRU"], ["arc", "ARC"]])}
      {choice("dnsMode", t("DNS 模式", "DNS mode"), [["fake-ip", "Fake IP"], ["redir-host", "Redir Host"], ["normal", "Normal"]])}
    </Category>
    <Category title="Fake IP" summary={t("地址过滤", "Filtering")}>
      {choice("fakeIpFilterMode", t("过滤模式", "Filter mode"),
        [["blacklist", t("黑名单", "Blacklist")], ["whitelist", t("白名单", "Whitelist")], ["rule", t("规则", "Rule")]])}
      {list("fakeIpFilter", t("Fake IP 过滤列表", "Fake-IP filter"))}
    </Category>
    <Category title={t("DNS 服务器", "Nameservers")}>
      <p className="hint">{t("每行一个地址。留空继承配置，选择空列表可移除该项。", "One server per line. Leave blank to inherit, or use an empty list to remove entries.")}</p>
      {list("defaultNameserver", t("默认 DNS", "Default nameserver"))}
      {list("nameserver", t("主 DNS", "Nameserver"))}
      {list("fallback", t("备用 DNS", "Fallback"))}
      {list("proxyServerNameserver", t("代理节点 DNS", "Proxy server nameserver"))}
      {list("directNameserver", t("直连 DNS", "Direct nameserver"))}
    </Category>
    <Category title={t("前置规则", "Prepend rules")} summary={enabled && ruleCount ? String(ruleCount) : undefined}>
      {enabled ? <RuleEditor value={value.prependRules} set={prependRules => update({ prependRules })} /> : <p className="hint">{readonly}</p>}
    </Category>
    <Category title={t("高级 YAML 覆写", "Advanced YAML")}>
      {enabled ? <>
        <p className="hint">{t("在订阅上合并 YAML，再应用已勾选的单项。列表整体替换，前置规则最后插入开头。",
          "YAML merges over the profile. Checked fields take precedence. Lists are replaced and prepended rules run first.")}</p>
        <GlassCard material="tinted" className="bg-ice p-3">
          <textarea aria-label={t("覆写内容", "Override YAML")} rows={8}
            className="block w-full resize-none font-mono text-sm select-text"
            autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
            value={value.yaml} onChange={e => update({ yaml: e.target.value })}
            placeholder={"dns:\n  ipv6: true\n  ipv6-timeout: 100"} />
        </GlassCard>
        <p className="hint">{t("上限 128 KB。支持 DNS、嗅探、Hosts、规则、节点、策略组、提供器及 tun.mtu。",
          "Up to 128 KB. Supports DNS, sniffing, hosts, rules, proxies, groups, providers and tun.mtu.")}</p>
      </> : <p className="hint">{readonly}</p>}
      {enabled && value.yaml && <p className="hint">{t("当前生效的内置 DNS", "Saved built-in DNS")} · {effective.dnsEnabled ? t("开", "On") : t("关", "Off")}</p>}
    </Category>
  </div>;
}
