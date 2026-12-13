import { useEffect, useRef, useState } from "react";
import { FileSliders, RotateCcw } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { DetailHeader } from "@/Detail";
import { nativeMessage, t } from "@/locale";
import { defaults, OverrideFields } from "@/OverrideFields";
import { request, type NetworkPlan, type ProfileOverrides, type ProxyClient } from "@/proxy";
import { Note, Toggle } from "@/SettingControls";
import { SaveButton, successDuration } from "@/SaveButton";

type Snapshot = { options: ProfileOverrides; inherited: ProfileOverrides; effective: NetworkPlan };
const keys = Object.keys(defaults) as (keyof ProfileOverrides)[];

export function ProfileOverridePanel({ id, back, client }: { id: string; back: () => void; client: ProxyClient }) {
  const { status, locked, busy, run, clearError } = client;
  const name = status.profiles.find(item => item.id === id)?.name;
  const [saved, setSaved] = useState<Snapshot>();
  const [draft, setDraft] = useState<ProfileOverrides>();
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  const [reset, setReset] = useState(0);
  const [done, setDone] = useState(false);
  const page = useRef<HTMLElement>(null);
  const saving = busy === "setProfileOverrides" && client.busyId === id;
  const dirty = saved && draft && keys.some(key => draft[key] !== saved.options[key]);

  useEffect(() => {
    let active = true;
    setFailure("");
    void request<Snapshot>({ action: "profileOverrides", id }).then(data => {
      if (!active) return;
      if (!data.inherited) throw new Error("Missing profile values");
      const options = { ...defaults, ...data.options };
      setSaved({ ...data, options });
      setDraft(options);
    }).catch(e => {
      if (active) setFailure(typeof e === "string" ? nativeMessage(e)
        : t("无法读取配置覆写。", "Could not load profile overrides."));
    });
    return () => { active = false; };
  }, [id, retry]);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => {
      if (page.current && !page.current.closest("[inert]")) back();
    }, successDuration);
    return () => window.clearTimeout(timer);
  }, [done, back]);

  function update(patch: Partial<ProfileOverrides>) {
    clearError();
    setDraft(prev => prev && { ...prev, ...patch });
  }

  async function save() {
    if (locked || done || !dirty || !draft) return false;
    const success = await run({ action: "setProfileOverrides", id, options: draft });
    if (success) setDone(true);
    return success;
  }

  return <section ref={page} className="page tools-page network-page overrides" data-stagger="">
    <DetailHeader title={t("配置覆写", "Overrides")} back={back}>
      <SaveButton busy={saving} disabled={locked || done || !dirty} save={save} />
    </DetailHeader>
    {failure ? <Note message={failure} retry={() => setRetry(n => n + 1)} />
      : !draft || !saved ? <Note message={t("正在读取…", "Loading…")} /> :
        <div className="tool-fields network-options" inert={locked || done} data-stagger="">
          <div className="tool-field override-mode">
            <div className="flex items-center gap-2 text-accent">
              <FileSliders size={18} aria-hidden />
              <strong className="truncate">{name}</strong>
            </div>
            <Toggle label={t("启用覆写", "Enable overrides")} checked={draft.enabled} set={enabled => update({ enabled })} />
            <p className="hint">{draft.enabled
              ? t("勾选要修改的项，再设置右侧的值。未勾选或留空的项沿用配置。", "Check a setting to edit it. Unchecked or blank fields inherit the profile.")
              : t("按配置运行。下方显示配置值，仅供查看。已保存的覆写会保留，重新开启后生效。",
                "Using the profile’s values in read-only mode. Saved overrides are kept until you enable them again.")}</p>
            {status.phase === "running" && id === status.profile?.id &&
              <p className="hint">{t("保存后代理会自动重启。", "Saving restarts the proxy.")}</p>}
          </div>
          <OverrideFields key={reset} value={draft} update={update} inherited={saved.inherited} effective={saved.effective} />
          <GlassButton material="tinted" size="lg" className="bg-ice text-accent" icon={<RotateCcw />} iconPosition="start"
            disabled={!keys.some(key => draft[key] !== defaults[key])}
            onClick={() => { update(defaults); setReset(n => n + 1); }}>
            {t("清除本配置覆写", "Clear overrides")}
          </GlassButton>
        </div>}
  </section>;
}
