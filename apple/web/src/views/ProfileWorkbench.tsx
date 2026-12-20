import {
  ArrowLeft, Braces, Check, Copy, Eye, ListPlus, LoaderCircle, RotateCcw, SlidersHorizontal,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useVisualEffects } from "@/effects/library/preferences";
import { AnimatedTitle } from "@/effects/library/text-micro";
import { useI18n } from "@/i18n";
import { effectiveContent, emptyOverrides, type ProfileOverrides } from "@/profileOverrides";
import { messageOf, parseProfile, type Profile } from "@/runtime";
import { ViewError, ViewGlassField } from "./common";
import { RoutingEditor } from "../../../../src/routing/RoutingEditor";
import { RuleBuilder } from "../../../../src/routing/RuleBuilder";
import { invalidRoutes, routeCatalog, type Catalog } from "../../../../src/routing/model";
import { SourceReader } from "../../../../src/experience/SourceReader";
import { Help, helpKey, type HelpKey } from "../../../../src/routing/Help";
import "./profile-workbench.css";

export type ProfileWorkbenchPage = "source" | "effective" | "overrides";

type Change = (patch: Partial<ProfileOverrides>) => void;
type Choice<Value extends string> = { value: Value; label: string };
type Flag = "ipv6" | "concurrent" | "sniffer" | "dnsEnabled" | "dnsIpv6" | "dnsUseHosts" |
  "dnsUseSystemHosts" | "dnsRespectRules" | "dnsPreferH3";
type List = "defaultNameserver" | "nameserver" | "fallback" | "proxyServerNameserver" |
  "directNameserver" | "fakeIpFilter" | "prependRules" | "yaml";

function WorkbenchSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="apple-pane profile-workbench-section">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <FieldGroup className="profile-workbench-fields">{children}</FieldGroup>
      </CardContent>
    </Card>
  );
}

function OverrideChoice<Value extends string>({ label, value, options, disabled, onChange, help }: {
  label: string; help?: HelpKey; value: Value; options: Choice<Value>[]; disabled: boolean; onChange: (value: Value) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <Field orientation="horizontal" className="profile-workbench-choice" data-disabled={disabled}>
      <div className="route-subtitle"><FieldLabel htmlFor={id}>{label}</FieldLabel>{help && <Help topic={help} t={t} label={label}/>}</div>
      <Select value={value} disabled={disabled} onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next);
        if (option) onChange(option.value);
      }}>
        <SelectTrigger id={id} data-glass-host="" className="profile-workbench-select">
          <GlassLayer material="clear" tint={0.22} blur={10} swell={false} pull={false} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectGroup>
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

function OverrideText({ label, value, placeholder, disabled, rows = 3, onChange }: {
  label: string; value?: string; placeholder?: string; disabled: boolean; rows?: number; onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <ViewGlassField className="apple-glass-field-multiline profile-workbench-field">
        <Textarea id={id} rows={rows} value={value ?? ""} placeholder={placeholder} readOnly={disabled}
          spellCheck={false} autoCapitalize="none" autoComplete="off" autoCorrect="off"
          onChange={(event) => onChange(event.currentTarget.value)} />
      </ViewGlassField>
    </Field>
  );
}

function FirstRule({ disabled, prepend }: { disabled: boolean; prepend: (rule: string) => void }) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const label = t("新规则", "New rule");
  function add() {
    if (disabled || !input.trim()) return;
    prepend(input.trim());
    setInput("");
  }

  return (
    <Field orientation="horizontal" className="profile-workbench-first-rule" data-disabled={disabled}>
      <ViewGlassField>
        <Input aria-label={label} placeholder="DOMAIN,example.org,DIRECT" autoCapitalize="none" spellCheck={false}
          disabled={disabled} value={input} onChange={(event) => setInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            }
          }} />
      </ViewGlassField>
      <GlassButton size="md" material="tinted" className="apple-glass-button apple-glass-icon"
        icon={<ListPlus />} type="button" aria-label={t("置顶规则", "Prepend rule")} title={t("置顶规则", "Prepend rule")}
        disabled={disabled || !input.trim()} onClick={add} />
    </Field>
  );
}

function OverrideEditor({ catalog, draft, update, disabled, invalidMtu }: {
  catalog: Catalog;
  draft: ProfileOverrides; update: Change; disabled: boolean; invalidMtu: boolean;
}) {
  const { t } = useI18n();
  const mtuId = useId();
  const inherited = { value: "profile", label: t("继承配置", "Inherit") } as const;
  const flags: Choice<ProfileOverrides["ipv6"]>[] = [
    inherited, { value: "on", label: t("启用", "On") }, { value: "off", label: t("关闭", "Off") },
  ];
  const flag = (key: Flag, label: string) => (
    <OverrideChoice help={helpKey(key)} label={label} value={draft[key]} options={flags} disabled={disabled}
      onChange={(value) => update({ [key]: value })} />
  );
  const text = (key: List, label: string, placeholder?: string, rows?: number) => (
    <OverrideText label={label} value={draft[key]} placeholder={placeholder} rows={rows} disabled={disabled}
      onChange={(value) => update({ [key]: value })} />
  );

  return (
    <div className="profile-workbench-groups">
      <WorkbenchSection title={t("网络", "Network")} description={t("在此配置中调整连接行为。", "Adjust connection behavior for this profile.")}>
        {flag("ipv6", t("IPv6 流量", "IPv6 traffic"))}
        {flag("concurrent", t("TCP 并发拨号", "Concurrent TCP dialing"))}
        {flag("sniffer", t("域名嗅探", "Domain sniffing"))}
        <Field data-disabled={disabled} data-invalid={invalidMtu}>
          <FieldLabel htmlFor={mtuId}>TUN MTU</FieldLabel>
          <ViewGlassField>
            <Input id={mtuId} inputMode="numeric" pattern="[0-9]*" maxLength={4}
              value={draft.mtu || ""} disabled={disabled} placeholder={inherited.label}
              aria-invalid={invalidMtu} aria-describedby={`${mtuId}-hint`}
              onChange={(event) => {
                if (/^\d*$/.test(event.currentTarget.value)) update({ mtu: Number(event.currentTarget.value) });
              }} />
          </ViewGlassField>
          {invalidMtu
            ? <FieldError id={`${mtuId}-hint`}>{t("MTU 必须介于 1280 和 9000 字节之间。", "MTU must be between 1280 and 9000 bytes.")}</FieldError>
            : <FieldDescription id={`${mtuId}-hint`}>{t("1280–9000 字节。留空时继承配置。", "1280–9000 bytes. Leave blank to inherit.")}</FieldDescription>}
        </Field>
      </WorkbenchSection>

      <WorkbenchSection title="DNS">
        {flag("dnsEnabled", t("内置 DNS", "Built-in DNS"))}
        {flag("dnsIpv6", "DNS IPv6")}
        {flag("dnsUseHosts", t("使用 Hosts", "Use hosts"))}
        {flag("dnsUseSystemHosts", t("使用系统 Hosts", "Use system hosts"))}
        {flag("dnsRespectRules", t("遵循分流规则", "Respect routing rules"))}
        {flag("dnsPreferH3", t("优先使用 HTTP/3", "Prefer HTTP/3"))}
        <OverrideChoice<ProfileOverrides["dnsMode"]> help="dnsMode" label={t("DNS 模式", "DNS mode")} value={draft.dnsMode}
          options={[inherited, { value: "normal", label: "Normal" }, { value: "fake-ip", label: "Fake IP" }, { value: "redir-host", label: "Redir Host" }]}
          disabled={disabled} onChange={(dnsMode) => update({ dnsMode })} />
        <OverrideChoice<ProfileOverrides["dnsCacheAlgorithm"]> label={t("缓存算法", "Cache algorithm")} value={draft.dnsCacheAlgorithm}
          options={[inherited, { value: "lru", label: "LRU" }, { value: "arc", label: "ARC" }]}
          disabled={disabled} onChange={(dnsCacheAlgorithm) => update({ dnsCacheAlgorithm })} />
      </WorkbenchSection>

      <WorkbenchSection title={t("DNS 服务器", "Nameservers")} description={t("每行一个地址，留空继承配置。", "Enter one server per line, or leave blank to inherit.")}>
        {text("defaultNameserver", t("默认 DNS", "Default nameservers"), "1.1.1.1")}
        {text("nameserver", t("主 DNS", "Nameservers"), "https://cloudflare-dns.com/dns-query")}
        {text("fallback", t("备用 DNS", "Fallback nameservers"))}
        {text("proxyServerNameserver", t("代理节点 DNS", "Proxy server nameservers"))}
        {text("directNameserver", t("直连 DNS", "Direct nameservers"))}
      </WorkbenchSection>

      <WorkbenchSection title={t("Fake IP 过滤", "Fake IP filtering")}>
        <OverrideChoice<ProfileOverrides["fakeIpFilterMode"]> label={t("过滤模式", "Filter mode")} value={draft.fakeIpFilterMode}
          options={[inherited, { value: "blacklist", label: t("黑名单", "Blacklist") },
            { value: "whitelist", label: t("白名单", "Whitelist") }, { value: "rule", label: t("规则", "Rule") }]}
          disabled={disabled} onChange={(fakeIpFilterMode) => update({ fakeIpFilterMode })} />
        {text("fakeIpFilter", t("过滤列表", "Filter list"), "+.example.org", 4)}
      </WorkbenchSection>

      <WorkbenchSection title={t("前置规则", "Prepended rules")}
        description={t("每行一条 Clash 规则。它们按从上到下的顺序优先匹配。", "Enter one Clash rule per line. These rules match first in the order shown.")}>
        <RuleBuilder catalog={{ ...catalog, sources: [...new Set([...catalog.sources, ...draft.ruleSources.map(s=>s.name)])] }} t={t} value={draft.prependRules} set={prependRules=>update({prependRules})} disabled={disabled}/>
        <FirstRule disabled={disabled} prepend={(rule) => update({ prependRules: [rule, draft.prependRules].filter(Boolean).join("\n") })} />
        {text("prependRules", t("规则列表", "Rules"), "DOMAIN-SUFFIX,example.org,DIRECT", 5)}
      </WorkbenchSection>

      <WorkbenchSection title={t("高级 YAML", "Advanced YAML")}
        description={t("将 YAML 映射合并到配置，再应用上面的单项覆写。列表会整体替换。", "Merge a YAML mapping into the profile, then apply the individual overrides above. List fields are replaced in full.")}>
        {text("yaml", t("覆写 YAML", "Override YAML"), "dns:\n  ipv6: true", 8)}
      </WorkbenchSection>
    </div>
  );
}

export function ProfileWorkbench({ profile, initialPage, controlColor, onBack, onSave, onPreview }: {
  profile: Profile;
  initialPage: ProfileWorkbenchPage;
  controlColor?: string;
  onBack: () => void;
  onSave?: (overrides: ProfileOverrides) => Promise<void>;
  onPreview?: (overrides: ProfileOverrides) => Promise<string>;
}) {
  const { t } = useI18n();
  const { colors } = useVisualEffects();
  const [page, setPage] = useState(initialPage);
  const [baseline, setBaseline] = useState<ProfileOverrides>(() => ({ ...emptyOverrides, ...profile.overrides }));
  const [draft, setDraft] = useState(baseline);
  const [preview, setPreview] = useState<string>();
  const [pending, setPending] = useState<"save" | "preview">();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const code = useRef<HTMLTextAreaElement>(null);
  const formId = useId();
  const catalog = useMemo(() => {
    try { return routeCatalog(parseProfile(profile.content)) } catch { return routeCatalog({}) }
  }, [profile.content]);
  const issue = draft.enabled ? invalidRoutes(draft, catalog, t) : "";
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const invalidMtu = draft.enabled && draft.mtu !== 0 && (draft.mtu < 1280 || draft.mtu > 9000);
  const isEditing = page === "overrides";
  const text = page === "source" ? profile.content : (preview ?? effectiveContent(profile));
  const sourceHeading = page === "source" ? t("导入的 YAML", "Imported YAML") :
    preview !== undefined ? t("预览有效配置", "Preview of effective YAML") : t("有效配置", "Effective YAML");
  const tabs: Choice<ProfileWorkbenchPage>[] = [
    { value: "source", label: profile.source ? t("订阅配置", "Subscription") : t("原始配置", "Profile source") },
    { value: "effective", label: t("有效配置", "Effective YAML") },
    ...(onSave ? [{ value: "overrides" as const, label: t("覆写", "Overrides") }] : []),
  ];

  function update(change: Partial<ProfileOverrides>) {
    setDraft((current) => ({ ...current, ...change }));
    setPreview(undefined);
    setError("");
    setNotice("");
  }

  async function submit(operation: "save" | "preview") {
    if (pending || invalidMtu || issue) return;
    setPending(operation);
    setError("");
    setNotice("");
    try {
      if (operation === "preview" && onPreview) {
        setPreview(await onPreview(draft));
        setPage("effective");
      } else if (operation === "save" && onSave) {
        await onSave(draft);
        setBaseline(draft);
        setPreview(undefined);
        setNotice(t("覆写已保存。", "Overrides saved."));
      }
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setPending(undefined);
    }
  }

  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
      setNotice(t("已复制 YAML。", "YAML copied."));
    } catch {
      code.current?.focus();
      code.current?.select();
      setNotice(t("已选中 YAML，可使用系统复制命令。", "YAML selected. Use your system copy command."));
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty) void submit("save");
  }

  return (
    <section className="apple-view profile-workbench" aria-label={t("配置工作区", "Profile workbench")}>
      <div className="apple-view-toolbar profile-workbench-header">
        <GlassButton type="button" material="tinted" className="apple-glass-button"
          icon={<ArrowLeft />} iconPosition="start" disabled={!!pending}
          onClick={() => dirty ? setLeaving(true) : onBack()}>
          {t("返回配置", "Back to profiles")}
        </GlassButton>
        <div className="profile-workbench-tabs" aria-disabled={!!pending}>
          <GlassTabs aria-label={t("配置内容", "Profile contents")} className="apple-glass-segments"
            options={tabs} highlightClassName="bg-glass-highlight" value={page}
            onValueChange={(next) => { if (!pending) { setPage(next); setNotice(""); } }} />
        </div>
      </div>

      <div className="profile-workbench-title">
        <span className="apple-view-icon">{isEditing ? <SlidersHorizontal aria-hidden /> : <Braces aria-hidden />}</span>
        <h2 title={profile.name}><AnimatedTitle text={profile.name} effect="echo-text" colors={colors} /></h2>
        {notice && <span role="status" className="apple-view-count profile-workbench-notice">{notice}</span>}
      </div>
      <ViewError message={error} />

      {isEditing ? (
        <form id={formId} className="profile-workbench-form" onSubmit={save}>
          <div className="profile-workbench-switch">
            <Switch label={t("启用覆写", "Enable overrides")} checked={draft.enabled} color={controlColor}
              onChange={(enabled) => update({ enabled })} disabled={!!pending}
              description={t("仅应用于这份配置。关闭后会保留已保存的覆写。", "Applies only to this profile. Turning it off retains the saved overrides.")} />
          </div>
          <RoutingEditor profileId={profile.id} draft={draft} catalog={catalog} update={update} t={t} disabled={!!pending || !draft.enabled} />
          {issue && <p role="alert" className="route-error">{issue}</p>}
          <OverrideEditor catalog={catalog} draft={draft} update={update} disabled={!draft.enabled || !!pending} invalidMtu={invalidMtu} />
          <div className="profile-workbench-actions">
            <GlassButton type="button" material="tinted" className="apple-glass-button"
              icon={<RotateCcw />} iconPosition="start" disabled={!!pending || JSON.stringify(draft) === JSON.stringify(emptyOverrides)}
              onClick={() => update(emptyOverrides)}>{t("清除覆写", "Clear overrides")}</GlassButton>
            <div className="apple-view-actions">
              {onPreview && <GlassButton type="button" material="tinted" className="apple-glass-button"
                icon={pending === "preview" ? <LoaderCircle className="motion-safe:animate-spin" /> : <Eye />} iconPosition="start"
                disabled={!!pending || invalidMtu || !!issue} onClick={() => void submit("preview")}>
                {pending === "preview" ? t("正在预览", "Preparing preview") : t("预览有效配置", "Preview effective YAML")}
              </GlassButton>}
              <GlassButton type="submit" material="tinted" className="apple-glass-button apple-glass-button-primary"
                icon={pending === "save" ? <LoaderCircle className="motion-safe:animate-spin" /> : <Check />} iconPosition="start"
                disabled={!dirty || !!pending || invalidMtu || !!issue}>
                {pending === "save" ? t("正在保存", "Saving") : t("保存覆写", "Save overrides")}
              </GlassButton>
            </div>
          </div>
        </form>
      ) : (
        <Card className="apple-pane profile-workbench-code">
          <CardHeader>
            <div className="profile-workbench-code-header">
              <div>
                <CardTitle className="profile-workbench-code-title">
                  <AnimatedTitle key={sourceHeading} text={sourceHeading} effect="stroke-text" colors={colors} />
                </CardTitle>
                <CardDescription>{page === "source" ? t("导入时保存的配置。", "The profile as saved at import.") :
                  preview !== undefined ? t("预览包含尚未保存的改动。", "This preview includes unsaved changes.") :
                  t("已应用保存的覆写。", "Includes saved overrides.")}</CardDescription>
              </div>
              <SourceReader t={t} source={profile.content} effective={preview ?? effectiveContent(profile)}/>
              <GlassButton type="button" material="tinted" className="apple-glass-button" size="md"
                icon={<Copy />} iconPosition="start" onClick={() => void copy()}>{t("复制 YAML", "Copy YAML")}</GlassButton>
            </div>
          </CardHeader>
          <CardContent>
            <Textarea key={page} ref={code} className="profile-workbench-yaml" rows={20}
              aria-label={page === "source" ? t("导入的 YAML", "Imported YAML") : t("有效配置", "Effective YAML")}
              readOnly value={text} spellCheck={false} wrap="off" autoCapitalize="none" autoCorrect="off" />
          </CardContent>
        </Card>
      )}

      <GlassDialog alert open={leaving} onOpenChange={setLeaving}>
        <GlassDialogContent>
          <GlassDialogTitle>{t("放弃未保存的覆写？", "Discard unsaved overrides?")}</GlassDialogTitle>
          <GlassDialogDescription>{t("此配置会继续使用目前已保存的覆写。", "The profile will continue to use its saved overrides.")}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
            <GlassDialogClose variant="destructive" onClick={onBack}>{t("放弃改动", "Discard changes")}</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
