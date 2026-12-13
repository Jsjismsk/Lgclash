import { useEffect, useRef, useState } from "react";
import { ChevronDown, FileSliders, RotateCcw } from "lucide-react";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { DetailHeader } from "@/Detail";
import { nativeMessage, t } from "@/locale";
import { networkDefaults, OverrideFields, type EffectiveSettings } from "@/OverrideFields";
import { request, type ProfileOverrides, type ProxyClient } from "@/proxy";
import { Note } from "@/SettingControls";
import { RequestIcon } from "@/RequestFeedback";

type Snapshot = { options: ProfileOverrides; effective: EffectiveSettings };
const defaults: ProfileOverrides = { ...networkDefaults, sniffer: "profile", yaml: "" };
const keys = Object.keys(defaults) as (keyof ProfileOverrides)[];

export function ProfileOverridePanel({ id, back, client }: { id: string; back: () => void; client: ProxyClient }) {
  const { status, locked, busy, run, clearError } = client;
  const name = status.profiles.find(item => item.id === id)?.name;
  const [saved, setSaved] = useState<Snapshot>();
  const [draft, setDraft] = useState<ProfileOverrides>();
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  const page = useRef<HTMLElement>(null);
  const disabled = locked;
  const saving = busy === "setProfileOverrides" && client.busyId === id;
  const dirty = saved && draft && keys.some(key => draft[key] !== saved.options[key]);
  useEffect(() => {
    let active = true;
    setFailure("");
    void request<Snapshot>({ action: "profileOverrides", id }).then(data => {
      if (!active) return;
      const options = { ...defaults, ...data.options };
      setSaved({ ...data, options });
      setDraft(options);
    }).catch(e => {
      if (active) setFailure(typeof e === "string" ? nativeMessage(e)
        : t("无法读取配置覆写。", "Could not load profile overrides."));
    });
    return () => { active = false; };
  }, [id, retry]);

  function update(patch: Partial<ProfileOverrides>) {
    clearError();
    setDraft(prev => prev && { ...prev, ...patch });
  }

  async function save() {
    if (disabled || !dirty || !draft) return;
    if (await run({ action: "setProfileOverrides", id, options: { ...draft, dns: draft.dns.trim() } })) {
      if (page.current && !page.current.closest("[inert]")) back();
    }
  }

  return <section ref={page} className="page tools-page network-page overrides" data-stagger="">
    <DetailHeader title={t("配置覆写", "Overrides")} back={back}>
      <GlassButton material="tinted" className="ml-auto min-w-14 bg-glacier text-accent px-3! aria-busy:opacity-100!"
        aria-label={saving ? t("正在保存", "Saving") : t("保存", "Save")}
        disabled={disabled || !dirty} aria-busy={saving} onClick={save}>
        <RequestIcon state={saving ? "pending" : "idle"}>{t("保存", "Save")}</RequestIcon>
      </GlassButton>
    </DetailHeader>
    {failure ? <Note message={failure} retry={() => setRetry(n => n + 1)} />
      : !draft || !saved ? <Note message={t("正在读取…", "Loading…")} /> :
        <div className="tool-fields network-options" data-stagger="">
          <div className="tool-field">
            <div className="flex items-center gap-2 text-accent">
              <FileSliders size={18} aria-hidden />
              <strong className="truncate">{name}</strong>
            </div>
            <p className="hint">{status.phase === "running" && id === status.profile?.id
              ? t("保存后自动重启代理，订阅更新时保留覆写。", "Saving restarts the proxy. Overrides survive subscription updates.")
              : t("仅用于这份配置，订阅更新时保留覆写。", "Overrides apply only to this profile and survive refreshes.")}
            </p>
          </div>
          <div className="tool-fields override-groups" inert={disabled} data-stagger="">
            <OverrideFields value={draft} update={update} local={{ value: draft, update, effective: saved.effective }} />
          </div>
          <details className="override-yaml">
            <summary className="flex cursor-pointer items-center justify-between gap-2">
              <span className="font-semibold">{t("高级 YAML 覆写", "YAML overrides")}</span>
              <ChevronDown size={18} aria-hidden />
            </summary>
            <div className="tool-field">
              <p className="hint">{t("订阅原文依次应用全局设置、这段 YAML、上方单项覆写。映射逐项合并，列表整体替换。",
                "The profile applies global settings, this YAML, then individual controls above. Maps merge recursively. Lists are replaced.")}</p>
              <GlassCard material="tinted" className="bg-ice p-3">
                <textarea aria-label={t("覆写内容", "Override YAML")} readOnly={disabled} rows={8}
                  className="block w-full resize-none font-mono text-sm select-text"
                  autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false}
                  value={draft.yaml} onChange={e => update({ yaml: e.target.value })}
                  placeholder={"dns:\n  ipv6: true\n  ipv6-timeout: 100"} />
              </GlassCard>
              <p className="hint">{t("最多 128 KB。支持 DNS、嗅探、Hosts、规则、节点、策略组及提供器。tun 仅支持 mtu，不开放其他监听端口或控制器。",
                "Up to 128 KB. Supports DNS, sniffing, hosts, rules, proxies, groups and providers. Only tun.mtu is supported. Extra listeners and controllers are unavailable.")}</p>
            </div>
          </details>
          <GlassButton material="tinted" size="lg" className="bg-ice text-accent" icon={<RotateCcw />} iconPosition="start"
            disabled={disabled || !keys.some(key => draft[key] !== defaults[key])}
            onClick={() => update(defaults)}>{t("清除本配置覆写", "Clear overrides")}</GlassButton>
        </div>}
  </section>;
}
