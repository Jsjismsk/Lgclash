import { Check, LoaderCircle } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { messageOf, type Preferences, type RuntimeStatus } from "@/runtime";
import { ViewError, ViewGlassField } from "./common";

const appearance = [
  { value: "system", label: "系统" }, { value: "light", label: "浅色" }, { value: "dark", label: "深色" },
] as const;
const modes = [
  { value: "rule", label: "规则" }, { value: "global", label: "全局" }, { value: "direct", label: "直连" },
] as const;

export function SettingsView({ status, preferences, onSave }: {
  status: RuntimeStatus; preferences: Preferences; onSave: (preferences: Preferences) => Promise<void>;
}) {
  const formId = useId();
  const [overrides, setOverrides] = useState<Partial<Preferences>>({});
  const [portInput, setPortInput] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const draft = { ...preferences, ...overrides };
  const port = portInput ?? String(preferences.mixedPort);
  const platform = { macos: "macOS", ios: "iOS", web: "网页预览" }[status.platform];
  const mixedPort = /^\d+$/.test(port) ? Number(port) : 0;
  const validPort = mixedPort >= 1024 && mixedPort <= 65535;
  const changed = draft.appearance !== preferences.appearance || draft.mode !== preferences.mode ||
    draft.systemProxy !== preferences.systemProxy || mixedPort !== preferences.mixedPort;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validPort) return;
    setPending(true);
    setSaved(false);
    setError("");
    try {
      await onSave({ ...draft, mixedPort });
      setOverrides({});
      setPortInput(undefined);
      setSaved(true);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="apple-view" aria-label="偏好设置" onSubmit={(event) => void submit(event)}>
      <div className="apple-view-toolbar">
        <span className="apple-view-count" aria-live="polite">{saved && !changed ? "更改已保存" : platform}</span>
        <GlassButton type="submit" material="tinted" className="apple-glass-button apple-glass-button-primary"
          disabled={!changed || !validPort || pending}
          icon={pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <Check />} iconPosition="start">
          {pending ? "正在保存" : "保存设置"}
        </GlassButton>
      </div>
      <ViewError message={error} />
      <div className="apple-settings-grid">
        <Card className="apple-pane">
          <CardHeader>
            <CardTitle>网络</CardTitle>
            <CardDescription>调整代理核心的流量处理方式。</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-4">
              <Field orientation="horizontal" className="flex-wrap">
                <FieldTitle className="flex-auto">默认分流模式</FieldTitle>
                <GlassTabs aria-label="默认分流模式" className="apple-glass-segments" highlightClassName="bg-glass-highlight" options={modes}
                  value={draft.mode} onValueChange={(mode) => { if (!pending) setOverrides((value) => ({ ...value, mode })); }} />
              </Field>
              {status.platform !== "ios" && <>
                <Separator />
                <Field data-disabled={pending} data-invalid={!validPort}>
                  <FieldLabel htmlFor={`${formId}-port`}>本地混合端口</FieldLabel>
                  <ViewGlassField className="apple-port-field">
                    <Input id={`${formId}-port`} disabled={pending} inputMode="numeric"
                      value={port} aria-invalid={!validPort} aria-describedby={`${formId}-port-help`}
                      onChange={(event) => setPortInput(event.currentTarget.value)} />
                  </ViewGlassField>
                  {validPort ? <FieldDescription id={`${formId}-port-help`}>
                    本机 HTTP 和 SOCKS 代理共用此端口。
                  </FieldDescription> : <FieldError id={`${formId}-port-help`}>请输入 1024 到 65535 之间的端口。</FieldError>}
                </Field>
              </>}
              {status.platform === "macos" && <>
                <Separator />
                <Field orientation="horizontal" data-disabled={pending}>
                  <FieldContent>
                    <FieldLabel htmlFor={`${formId}-system`}>系统代理</FieldLabel>
                    <FieldDescription id={`${formId}-system-description`}>连接时将 macOS 系统代理指向本机。</FieldDescription>
                  </FieldContent>
                  <Switch id={`${formId}-system`} className="apple-glass-switch" checked={draft.systemProxy} disabled={pending}
                    aria-describedby={`${formId}-system-description`}
                    onCheckedChange={(systemProxy) => setOverrides((value) => ({ ...value, systemProxy }))} />
                </Field>
              </>}
            </FieldGroup>
          </CardContent>
        </Card>
        <div className="apple-view">
          <Card className="apple-pane">
            <CardHeader><CardTitle>外观</CardTitle></CardHeader>
            <CardContent>
              <Field orientation="horizontal" className="flex-wrap">
                <FieldTitle className="flex-auto">界面主题</FieldTitle>
                <GlassTabs aria-label="界面主题" className="apple-glass-segments" highlightClassName="bg-glass-highlight" options={appearance}
                  value={draft.appearance} onValueChange={(appearance) => { if (!pending) setOverrides((value) => ({ ...value, appearance })); }} />
              </Field>
            </CardContent>
          </Card>
          <Card className="apple-pane">
            <CardHeader><CardTitle>运行环境</CardTitle></CardHeader>
            <CardContent>
              <dl className="apple-settings-runtime">
                <div><dt>平台</dt><dd>{platform}</dd></div>
                {status.version && <div><dt>版本</dt><dd>{status.version}</dd></div>}
                {status.running && !!status.mixedPort && status.platform === "macos" &&
                  <div><dt>代理地址</dt><dd>127.0.0.1:{status.mixedPort}</dd></div>}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
