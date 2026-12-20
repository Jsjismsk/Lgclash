import { useEffect, useRef, useState } from "react";
import { FileSliders, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { DetailHeader } from "@/Detail";
import { nativeMessage, t } from "@/locale";
import { defaults, OverrideFields } from "@/OverrideFields";
import { request, type NetworkPlan, type ProfileOverrides, type ProxyClient } from "@/proxy";
import { SaveButton, successDuration } from "@/SaveButton";

import { RoutingEditor } from "./routing/RoutingEditor";
import { invalidRoutes, type Catalog } from "./routing/model";

type Snapshot = { catalog: Catalog; options: ProfileOverrides; inherited: ProfileOverrides; effective: NetworkPlan };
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
  const [picker, setPicker] = useState<string | null>(null);
  const saving = busy === "setProfileOverrides" && client.busyId === id;
  const dirty = saved && draft && JSON.stringify(draft) !== JSON.stringify(saved.options);
  const issue = saved && draft?.enabled ? invalidRoutes(draft, saved.catalog, t) : "";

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
    if (locked || done || !dirty || !draft || issue) return false;
    const success = await run({ action: "setProfileOverrides", id, options: draft });
    if (success) setDone(true);
    return success;
  }

  return <section ref={page} className="page tools-page network-page overrides" data-stagger="">
    <DetailHeader title={t("配置覆写", "Overrides")} back={back} onBack={picker ? () => setPicker(null) : back}>
      <SaveButton busy={saving} disabled={locked || done || !dirty || !!issue} save={save} />
    </DetailHeader>
    {failure ? <div className="flex items-center justify-between gap-2">
      <p role="alert" className="hint">{failure}</p>
      <Button variant="outline" onClick={() => setRetry(n => n + 1)}>{t("重试", "Retry")}</Button>
    </div> : !draft || !saved ? <p className="hint" role="status">{t("正在读取…", "Loading…")}</p> :
        <div className="tool-fields network-options" inert={locked || done} data-stagger="">
          <FieldGroup className="override-mode">
            <div className="flex items-center gap-2 text-accent">
              <FileSliders size={18} aria-hidden />
              <strong className="truncate">{name}</strong>
            </div>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="override-enabled">{t("启用覆写", "Enable overrides")}</FieldLabel>
              <Switch id="override-enabled" checked={draft.enabled} onCheckedChange={enabled => update({ enabled })} />
            </Field>
            <FieldDescription>{draft.enabled
              ? t("勾选要修改的项，再设置右侧的值。未勾选或留空的项沿用配置。", "Check a setting to edit it. Unchecked or blank fields inherit the profile.")
              : t("按配置运行。下方显示配置值，仅供查看。已保存的覆写会保留，重新开启后生效。",
                "Using the profile’s values in read-only mode. Saved overrides are kept until you enable them again.")}</FieldDescription>
            {status.phase === "running" && id === status.profile?.id &&
              <FieldDescription>{t("保存后代理会自动重启。", "Saving restarts the proxy.")}</FieldDescription>}
          </FieldGroup>
          <RoutingEditor profileId={id} key={"routes-"+reset} draft={draft} catalog={saved.catalog} update={update} disabled={!draft.enabled} t={t}/>
          {issue && <p className="route-error" role="alert">{issue}</p>}
          <OverrideFields key={reset} catalog={saved.catalog} value={draft} update={update} inherited={saved.inherited} effective={saved.effective}
            picker={picker} setPicker={setPicker} />
          <Button type="button" size="lg" variant="outline"
            disabled={!keys.some(key => JSON.stringify(draft[key]) !== JSON.stringify(defaults[key]))}
            onClick={() => { update(defaults); setReset(n => n + 1); }}>
            <RotateCcw data-icon="inline-start" aria-hidden />{t("清除本配置覆写", "Clear overrides")}
          </Button>
        </div>}
  </section>;
}
