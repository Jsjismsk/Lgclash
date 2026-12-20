import { useId, useState, type ReactNode } from "react";
import { ChevronUp, Plus, Trash2 } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/locale";
import { RuleBuilder } from "./routing/RuleBuilder";
import type { Catalog } from "./routing/model";
import { Help, helpKey, type HelpKey } from "./routing/Help";
import type { NetworkPlan, ProfileOverrides } from "@/proxy";

export const defaults: ProfileOverrides = {
  enabled: false, chain: [], ruleSources: [], bypassLan: false, yaml: "", sniffer: "profile",
  ipv6: "profile", dnsIpv6: "profile", dnsEnabled: "profile", concurrent: "profile", mtu: 0, dns: "",
  dnsMode: "profile", dnsListen: "", dnsUseHosts: "profile", dnsUseSystemHosts: "profile",
  dnsRespectRules: "profile", dnsPreferH3: "profile", dnsCacheAlgorithm: "profile",
  fakeIpFilter: "", fakeIpFilterMode: "profile", defaultNameserver: "", nameserver: "", fallback: "",
  proxyServerNameserver: "", directNameserver: "", prependRules: "",
};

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

function RuleEditor({ value, set }: { value: string; set: (text: string) => void }) {
  const rules = value ? value.split("\n") : [];
  const [input, setInput] = useState("");
  const add = () => {
    if (!input.trim()) return;
    set([input.trim(), ...rules].join("\n"));
    setInput("");
  };
  return <>
    <FieldDescription>{t("新规则插到首行，按从上到下的顺序优先匹配。策略可以填策略组名、DIRECT 或 REJECT。",
      "New rules go first. Enter a policy group, DIRECT or REJECT as the target.")}</FieldDescription>
    <Field orientation="horizontal">
      <Input className="min-w-0 flex-1" value={input}
        aria-label={t("新规则", "New rule")} placeholder="DOMAIN,example.org,DIRECT"
        autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={4096}
        onChange={event => setInput(event.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) add(); }} />
      <Button type="button" size="icon-lg" aria-label={t("添加规则", "Add rule")} disabled={!input.trim()} onClick={add}>
        <Plus aria-hidden />
      </Button>
    </Field>
    {rules.map((rule, i) => <Field orientation="horizontal" className="override-rule" key={i}>
      <Input aria-label={t("规则", "Rule") + " " + (i + 1)} spellCheck={false} autoCapitalize="none"
        value={rule} onChange={e => set(rules.map((r, j) => i === j ? e.target.value : r).join("\n"))} />
      <Button type="button" variant="ghost" size="icon-lg" aria-label={t("上移", "Move up")} disabled={!i} onClick={() => {
        const copy = [...rules];
        copy.splice(i, 1);
        copy.splice(i - 1, 0, rule);
        set(copy.join("\n"));
      }}><ChevronUp aria-hidden /></Button>
      <Button type="button" variant="ghost" size="icon-lg" aria-label={t("删除规则", "Remove rule")} onClick={() =>
        set(rules.filter((_, j) => i !== j).join("\n"))}><Trash2 aria-hidden /></Button>
    </Field>)}
  </>;
}

type Flag = "ipv6" | "concurrent" | "sniffer" | "dnsEnabled" | "dnsUseHosts" | "dnsUseSystemHosts"
  | "dnsIpv6" | "dnsRespectRules" | "dnsPreferH3";
type GroupChoice = "dnsMode" | "dnsCacheAlgorithm" | "fakeIpFilterMode";
type ListKey = "fakeIpFilter" | "defaultNameserver" | "nameserver" | "fallback" | "proxyServerNameserver" | "directNameserver";
type FieldKey = Flag | GroupChoice | ListKey | "mtu" | "dnsListen";

function OverrideCheck({ label, checked, disabled, set, help }: {
  label: string; help?: HelpKey; checked: boolean; disabled: boolean; set: (value: boolean) => void;
}) {
  const id = useId();
  return <div className="override-check">
    <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={next => set(next === true)} />
    <FieldLabel htmlFor={id}>{label}</FieldLabel>{help && <Help t={t} topic={help} label={label} />}
  </div>;
}

export function OverrideFields({ value, inherited, effective, update, picker, setPicker, catalog }: {
  catalog: Catalog;
  value: ProfileOverrides; inherited: ProfileOverrides; effective: NetworkPlan;
  update: (patch: Partial<ProfileOverrides>) => void;
  picker: string | null; setPicker: (key: string | null) => void;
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
    <OverrideCheck label={label} help={helpKey(key)} checked={checked(key)} disabled={!enabled} set={on => {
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
    <Field orientation="horizontal" className="override-flag" data-disabled={!enabled}>
      {field(key, label)}
      <Switch aria-label={label} disabled={!checked(key)} checked={(checked(key) ? value : inherited)[key] === "on"}
        onCheckedChange={on => update({ [key]: on ? "on" : "off" })} />
    </Field>
  );
  const choice = (key: GroupChoice, label: string, choices: [string, string][]) => (
    <Field className="override-option" data-disabled={!enabled}>
      {field(key, label)}
      <Select disabled={!checked(key)} value={(checked(key) ? value : inherited)[key]}
        open={picker === key} onOpenChange={open => setPicker(open ? key : null)}
        onValueChange={next => update({ [key]: next })}>
        <SelectTrigger aria-label={label} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent className="profile-popup" position="popper" sideOffset={4} collisionPadding={12} data-glass-skip="">
          <SelectGroup>
            {choices.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
  const list = (key: ListKey, label: string) => {
    const custom = checked(key);
    const text = custom ? value[key] : inherited[key];
    const empty = custom && text === "[]";
    return <Field key={key} className="override-option" data-disabled={!enabled}>
      <div className="flex items-center justify-between gap-1">
        {field(key, label)}
        {custom && key !== "nameserver" && key !== "defaultNameserver" &&
          <Button type="button" variant="outline" size="sm"
            onClick={() => update({ [key]: empty ? "" : "[]" })}>
            {empty ? t("编辑列表", "Edit list") : t("设为空列表", "Use empty list")}
          </Button>}
      </div>
      <Textarea aria-label={label} rows={2} readOnly={!custom || empty} value={empty ? "" : text}
        autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder={empty ? t("空列表", "Empty list") : custom ? t("留空使用配置值", "Blank inherits the profile") : t("未设置", "Not set")}
        onChange={event => update({ [key]: event.target.value })} />
    </Field>;
  };
  const ruleCount = value.prependRules.split("\n").filter(Boolean).length;
  const dns = (checked("dnsEnabled") ? value : inherited).dnsEnabled === "on";
  const listen = t("监听地址", "Listen");
  const readonly = t("启用覆写后可编辑。", "Enable overrides to edit.");
  return <Accordion type="multiple" className="override-groups">
    <Category title={t("常规", "General")} summary="IPv6 · TCP · MTU">
      {flag("ipv6", t("IPv6 流量", "IPv6 traffic"))}
      {flag("concurrent", t("TCP 并发连接", "Concurrent TCP dialing"))}
      {flag("sniffer", t("域名嗅探", "Domain sniffing"))}
      <Field className="override-option" data-disabled={!enabled}>
        {field("mtu", "TUN MTU")}
        <Input aria-label="TUN MTU" readOnly={!checked("mtu")}
          inputMode="numeric" value={String((checked("mtu") ? value : inherited).mtu || "")}
          placeholder={String(inherited.mtu)} maxLength={4}
          onChange={e => { if (/^\d*$/.test(e.target.value)) update({ mtu: Number(e.target.value) }); }} />
        <FieldDescription>{t("1280–9000 字节，留空使用配置值。", "1280–9000 bytes. Blank inherits the profile.")}</FieldDescription>
      </Field>
      <OverrideCheck label={t("局域网直连", "Direct LAN access")} checked={enabled && value.bypassLan} disabled={!enabled}
        set={bypassLan => update({ bypassLan })} />
    </Category>
    <Category title="DNS" summary={dns ? t("内置 DNS 已开启", "Built-in DNS on") : t("内置 DNS 已关闭", "Built-in DNS off")}>
      {flag("dnsEnabled", t("内置 DNS", "Built-in DNS"))}
      <FieldDescription>{!dns
        ? t("关闭时使用系统 DNS，TUN 的 DNS 劫持不生效。", "System DNS is used. TUN DNS interception is inactive.")
        : t("开启后处理虚拟 DNS 地址的查询。若在 TUN 配置里同时开启劫持，还会处理所有经 TUN 发往 53 端口的请求。",
          "Handles the virtual DNS address. Enable interception in TUN settings to include all port 53 traffic in the tunnel.")}</FieldDescription>
      <Field className="override-option" data-disabled={!enabled}>
        {field("dnsListen", listen)}
        <Input aria-label={listen} autoCapitalize="none"
          placeholder={checked("dnsListen") ? "127.0.0.1:1053" : t("未设置", "Not set")} autoComplete="off"
          readOnly={!checked("dnsListen")} value={(checked("dnsListen") ? value : inherited).dnsListen}
          onChange={e => update({ dnsListen: e.target.value })} />
        <FieldDescription>{t("订阅中的监听地址仅供查看。勾选后可指定本机回环地址和 1024–65535 端口。",
          "The profile listener is shown for reference. Check to bind a loopback address on port 1024–65535.")}</FieldDescription>
      </Field>
      {flag("dnsUseHosts", t("使用 Hosts", "Use hosts"))}
      {flag("dnsUseSystemHosts", t("使用系统 Hosts", "Use system hosts"))}
      {flag("dnsIpv6", "DNS IPv6")}
      <FieldDescription>{t("IPv6 流量和 DNS IPv6 同时开启时才返回 AAAA 记录。", "AAAA replies require both IPv6 traffic and DNS IPv6.")}</FieldDescription>
      {flag("dnsRespectRules", t("遵循分流规则", "Respect rules"))}
      <FieldDescription>{t("开启时需在配置或覆写中指定代理节点 DNS。", "Requires a proxy server nameserver in the profile or overrides.")}</FieldDescription>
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
      <FieldDescription>{t("每行一个地址。留空继承配置，选择空列表可移除该项。", "One server per line. Leave blank to inherit, or use an empty list to remove entries.")}</FieldDescription>
      {list("defaultNameserver", t("默认 DNS", "Default nameserver"))}
      {list("nameserver", t("主 DNS", "Nameserver"))}
      {list("fallback", t("备用 DNS", "Fallback"))}
      {list("proxyServerNameserver", t("代理节点 DNS", "Proxy server nameserver"))}
      {list("directNameserver", t("直连 DNS", "Direct nameserver"))}
    </Category>
    <Category title={t("前置规则", "Prepend rules")} summary={enabled && ruleCount ? String(ruleCount) : undefined}>
      {enabled && <RuleBuilder catalog={{...catalog,sources:[...new Set([...catalog.sources,...value.ruleSources.map(s=>s.name)])]}} t={t} value={value.prependRules} set={prependRules=>update({prependRules})}/>}
      {enabled ? <RuleEditor value={value.prependRules} set={prependRules => update({ prependRules })} /> : <FieldDescription>{readonly}</FieldDescription>}
    </Category>
    <Category title={t("高级 YAML 覆写", "Advanced YAML")}>
      {enabled ? <>
        <FieldDescription>{t("在订阅上合并 YAML，再应用已勾选的单项。列表整体替换，前置规则最后插入开头。",
          "YAML merges over the profile. Checked fields take precedence. Lists are replaced and prepended rules run first.")}</FieldDescription>
        <Field>
          <Textarea aria-label={t("覆写内容", "Override YAML")} rows={8}
            className="override-yaml"
            autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
            value={value.yaml} onChange={e => update({ yaml: e.target.value })}
            placeholder={"dns:\n  ipv6: true\n  ipv6-timeout: 100"} />
        </Field>
        <FieldDescription>{t("上限 128 KB。支持 DNS、嗅探、Hosts、规则、节点、策略组、提供器及 tun.mtu。",
          "Up to 128 KB. Supports DNS, sniffing, hosts, rules, proxies, groups, providers and tun.mtu.")}</FieldDescription>
      </> : <FieldDescription>{readonly}</FieldDescription>}
      {enabled && value.yaml && <FieldDescription>{t("当前生效的内置 DNS", "Saved built-in DNS")} · {effective.dnsEnabled ? t("开", "On") : t("关", "Off")}</FieldDescription>}
    </Category>
  </Accordion>;
}
