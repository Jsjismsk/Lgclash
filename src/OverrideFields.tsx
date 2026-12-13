import { type ReactNode } from "react";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { t } from "@/locale";
import type { NetworkOverrides, NetworkPlan, OverrideChoice, ProfileOverrides } from "@/proxy";
import { Choices } from "@/SettingControls";

export const networkDefaults: NetworkOverrides = {
  ipv6: "profile", dnsIpv6: "profile", dnsEnabled: "profile", concurrent: "profile", mtu: 0, dns: "",
};

export type EffectiveSettings = NetworkPlan & {
  concurrent: boolean;
  sniffer: boolean;
  dnsMode: string;
};

function Field({ label, effective, children }: {
  label: string; effective?: string | boolean | number; children: ReactNode;
}) {
  return <div className="tool-field">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <h2>{label}</h2>
      {effective !== undefined && <span className="text-sm text-accent">
        {t("当前", "Current")} · {typeof effective === "boolean" ? (effective ? t("开启", "On") : t("关闭", "Off")) : effective}
      </span>}
    </div>
    {children}
  </div>;
}

function OverrideSwitch({ label, value, effective, set, children }: {
  label: string; value: OverrideChoice; effective?: boolean | string;
  set: (value: OverrideChoice) => void; children?: ReactNode;
}) {
  return <Field label={label} effective={effective}>
    <Choices<OverrideChoice> label={label} value={value} onChange={set}
      choices={[["profile", t("跟随配置", "Inherit")], ["on", t("开启", "On")], ["off", t("关闭", "Off")]]} />
    {children}
  </Field>;
}

type Common = { value: NetworkOverrides; update: (patch: Partial<NetworkOverrides>) => void; tunEnabled: boolean };
type Local = {
  value: ProfileOverrides;
  update: (patch: Partial<ProfileOverrides>) => void;
  effective: EffectiveSettings;
};

export function OverrideFields(props: Common | Local) {
  const { value, update } = props;
  const local = "effective" in props ? props : undefined;
  const saved = local?.effective;
  const tunEnabled = "effective" in props ? props.effective.tunEnabled : props.tunEnabled;
  const systemDNS = saved && !saved.dnsEnabled ? t("系统 DNS", "System DNS") : undefined;
  const mode = t("DNS 模式", "DNS mode");
  const server = t("上游 DNS", "DNS server");
  return <>
    <OverrideSwitch label={t("IPv6 流量", "IPv6 traffic")} effective={saved?.ipv6}
      value={value.ipv6} set={ipv6 => update({ ipv6 })} />
    <OverrideSwitch label={t("内置 DNS", "Built-in DNS")} effective={saved?.dnsEnabled}
      value={value.dnsEnabled} set={dnsEnabled => update({ dnsEnabled })}>
      <p className="hint">{t("关闭后使用 Android 提供的 DNS，内置 DNS 的解析模式和日志将停用。",
        "When off, Android supplies DNS. Built-in DNS modes and logging are disabled.")}</p>
    </OverrideSwitch>
    <OverrideSwitch label="DNS IPv6" effective={systemDNS ?? saved?.dnsIpv6}
      value={value.dnsIpv6} set={dnsIpv6 => update({ dnsIpv6 })}>
      <p className="hint">{t("IPv6 流量和 DNS IPv6 都开启时，内置 DNS 才会返回 AAAA 记录。",
        "Built-in DNS returns AAAA records only when both IPv6 switches are on.")}</p>
    </OverrideSwitch>
    {local && <Field label={mode} effective={systemDNS ?? local.effective.dnsMode}>
      <Choices<ProfileOverrides["dnsMode"]> label={mode} value={local.value.dnsMode}
        choices={[["profile", t("跟随配置", "Inherit")], ["fake-ip", "Fake IP"], ["redir-host", "Redir Host"]]}
        onChange={dnsMode => local.update({ dnsMode })} />
    </Field>}
    <Field label={server}>
      <GlassInput aria-label={server} material="tinted" className="w-full bg-ice text-ink"
        autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="text"
        clearLabel={t("清空 DNS 地址", "Clear DNS server")}
        value={value.dns} maxLength={45} onValueChange={dns => update({ dns })}
        placeholder={t("跟随配置", "Inherit")} />
      <p className="hint">{t("留空沿用配置。填入单个 IPv4 或 IPv6 地址将启用明文 DNS，停用备用解析，保留域名策略。",
        "Leave blank to inherit. A single IPv4 or IPv6 address enables plain DNS without fallback. Domain policies still apply.")}</p>
      {value.dns && value.dnsEnabled === "off" && <p className="hint">
        {t("已关闭内置 DNS，上游地址暂不生效。", "The server is inactive while built-in DNS is off.")}
      </p>}
    </Field>
    <OverrideSwitch label={t("TCP 并发连接", "Concurrent TCP dialing")} effective={saved?.concurrent}
      value={value.concurrent} set={concurrent => update({ concurrent })} />
    {local && <OverrideSwitch label={t("域名嗅探", "Domain sniffing")} effective={local.effective.sniffer}
      value={local.value.sniffer} set={sniffer => local.update({ sniffer })} />}
    {tunEnabled && <Field label="TUN MTU" effective={saved?.mtu}>
      <GlassInput aria-label="TUN MTU" material="tinted" className="w-full bg-ice text-ink"
        inputMode="numeric" value={String(value.mtu || "")} placeholder={t("跟随配置", "Inherit")}
        clearLabel={t("清空 MTU", "Clear MTU")} maxLength={4}
        onValueChange={text => { if (/^\d*$/.test(text)) update({ mtu: Number(text) }); }} />
      <p className="hint">{t("范围 1280–9000 字节。留空沿用配置，未指定时使用 1500。",
        "1280–9000 bytes. Leave blank to inherit. Defaults to 1500 if unspecified.")}</p>
    </Field>}
  </>;
}
