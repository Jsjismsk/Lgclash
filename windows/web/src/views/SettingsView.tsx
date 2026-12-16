import { Check, Download, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { confirmTunService, SystemProxyControl, TunModeControl } from "@/components/TunModeControl";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { AnimatedTitle } from "@/effects/library/text-micro";
import { windowsRenderer } from "@/windows";
import { useVisualEffects } from "@/effects/library/preferences";
import { useReducedMotion } from "@/effects/backgrounds/scene";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useI18n, type Language } from "@/i18n";
import { appVersion, isDesktop, messageOf, type Preferences, type RuntimeStatus } from "@/runtime";
import type { AppUpdates } from "@/useAppUpdates";
import { ViewError, ViewGlassField } from "./common";
import { BusinessStatusMark } from "./BusinessEffects";
import { ViewEffect } from "./ViewEffect";

const appearance = [
  { value: "system", label: "系统", english: "System" }, { value: "light", label: "浅色", english: "Light" }, { value: "dark", label: "深色", english: "Dark" },
] as const;
const modes = [
  { value: "rule", label: "规则", english: "Rule" }, { value: "global", label: "全局", english: "Global" }, { value: "direct", label: "直连", english: "Direct" },
] as const;

const languages = [
  { value: "zh-CN", label: "简体中文" }, { value: "en", label: "English" },
] satisfies { value: Language; label: string }[];

const acceleration = [
  { value: "auto", label: "自动", english: "Auto" },
  { value: "on", label: "开启", english: "On" },
  { value: "off", label: "关闭", english: "Off" },
] as const;

function GraphicsStatus({ setting, platform }: { setting: Preferences["graphicsAcceleration"]; platform: RuntimeStatus["platform"] }) {
  const { t } = useI18n();
  const { support, graphics } = useVisualEffects();
  const reduced = useReducedMotion();
  if (setting === "off") return platform === "windows"
    ? t("背景、光球和反射改用静态效果。页面合成仍由 WebView2 管理。", "Backgrounds, the orb and reflections are static. WebView2 still manages compositing.")
    : t("背景、光球和反射改用静态效果。系统合成仍由 WebKit 管理。", "Backgrounds, the orb and reflections are static. WebKit still manages compositing.");
  if (support === "checking") return t("正在检测 WebGL 2…", "Checking WebGL 2…");
  if (support === "unavailable") return t("WebGL 2 不可用，已切换到静态效果。", "WebGL 2 is unavailable. Using static effects.");
  if (graphics === "static") return t("WebGL 2 性能受限，已自动切换到静态效果。", "WebGL 2 performance is limited. Using static effects.");
  if (reduced) return t("系统已开启减弱动态效果，背景保持静止。", "Reduce Motion is enabled. The background stays still.");
  if (support === "limited") return t("WebGL 2 性能受限，已按选择启用动态效果。", "WebGL 2 performance is limited. Animated effects are enabled.");
  return graphics === "balanced"
    ? t("WebGL 2 可用。自动调节背景分辨率，悬停时播放预览。", "WebGL 2 is available. Background resolution adapts to the window and previews animate on hover.")
    : t("WebGL 2 可用。启用高分辨率背景和实时玻璃折射。", "WebGL 2 is available. Using high-resolution backgrounds and live glass refraction.");
}

export function SettingsView({ status, preferences, onSave, onManageTun, updates }: {
  status: RuntimeStatus; preferences: Preferences; onSave: (preferences: Preferences) => Promise<void>;
  onManageTun: (remove: boolean) => Promise<void>;
  updates: AppUpdates;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [overrides, setOverrides] = useState<Partial<Preferences>>({});
  const [portInput, setPortInput] = useState<string>();
  const [operation, setOperation] = useState<"save" | "install" | "repair" | "remove">();
  const pending = !!operation;
  const [error, setError] = useState("");
  const [serviceError, setServiceError] = useState("");
  const [saved, setSaved] = useState(false);
  const [switchRevision, setSwitchRevision] = useState(0);
  const updating = updates.phase === "checking" || updates.phase === "downloading" || updates.phase === "opening";
  const draft = { ...preferences, ...overrides };
  const port = portInput ?? String(preferences.mixedPort);
  const platform = { macos: "macOS", windows: "Windows", ios: "iOS", web: t("网页预览", "Web preview") }[status.platform];
  const [renderer, setRenderer] = useState<string>();
  useEffect(() => {
    if (status.platform === "windows") setRenderer(windowsRenderer());
  }, [status.platform]);
  const mixedPort = /^\d+$/.test(port) ? Number(port) : 0;
  const validPort = mixedPort >= 1024 && mixedPort <= 65535;
  const changed = draft.appearance !== preferences.appearance || draft.mode !== preferences.mode ||
    draft.systemProxy !== preferences.systemProxy || draft.tun !== preferences.tun || mixedPort !== preferences.mixedPort;

  async function manageService(remove: boolean) {
    if (pending) return;
    const action = remove ? "remove" : status.tunService === "missing" ? "install" : "repair";
    if (status.platform === "windows" && !await confirmTunService(action)) return;
    setOperation(action);
    setError("");
    setServiceError("");
    setSaved(false);
    try {
      await onManageTun(remove);
      if (remove) setOverrides((draft) => ({ ...draft, tun: false }));
    } catch (error) {
      setServiceError(messageOf(error));
    } finally {
      setOperation(undefined);
    }
  }

  async function saveImmediate(change: Partial<Pick<Preferences, "language" | "automaticUpdates" | "graphicsAcceleration" | "minimizeToTray">>) {
    if (pending) return;
    setOperation("save");
    setError("");
    setServiceError("");
    try {
      await onSave({ ...preferences, ...change, ...("automaticUpdates" in change ? { windowsUpdateOptIn: change.automaticUpdates } : {}) });
    } catch (error) {
      if ("automaticUpdates" in change || "minimizeToTray" in change) setSwitchRevision((revision) => revision + 1);
      setError(messageOf(error));
    } finally {
      setOperation(undefined);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validPort || pending) return;
    setOperation("save");
    setSaved(false);
    setError("");
    setServiceError("");
    try {
      await onSave({ ...draft, mixedPort });
      setOverrides({});
      setPortInput(undefined);
      setSaved(true);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setOperation(undefined);
    }
  }

  return (
    <form className="apple-view" aria-label={t("偏好设置", "Preferences")} onSubmit={(event) => void submit(event)}>
      <div className="apple-view-toolbar">
        <span className="apple-view-count apple-settings-save-state" aria-live="polite">
          {pending ? <><BusinessStatusMark status="running" />{platform}</> :
            saved && !changed ? <><BusinessStatusMark status="done" />{t("更改已保存", "Changes saved")}</> : platform}
        </span>
        <ViewEffect effect="click-spark" className="apple-view-action-effect">
          <GlassButton type="submit" material="tinted" className="apple-glass-button apple-glass-button-primary"
            disabled={!changed || !validPort || pending}
            icon={<Check />} iconPosition="start">
            {operation === "save" ? t("正在保存", "Saving") : t("保存设置", "Save settings")}
          </GlassButton>
        </ViewEffect>
      </div>
      <ViewError message={error} />
      <div className="apple-settings-grid">
        <Card className="apple-pane">
          <CardHeader>
            <CardTitle>{t("网络", "Network")}</CardTitle>
            <CardDescription>{t("调整代理核心的流量处理方式。", "Configure how the proxy core routes traffic.")}</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-4">
              <Field orientation="horizontal" className="flex-wrap">
                <FieldTitle className="flex-auto">{t("默认分流模式", "Default routing mode")}</FieldTitle>
                <GlassTabs aria-label={t("默认分流模式", "Default routing mode")} className="apple-glass-segments" highlightClassName="bg-glass-highlight" options={modes.map(({ english, ...option }) => ({ ...option, label: t(option.label, english) }))}
                  value={draft.mode} onValueChange={(mode) => { if (!pending) setOverrides((value) => ({ ...value, mode })); }} />
              </Field>
              {status.platform !== "ios" && <>
                <Separator />
                <Field data-disabled={pending} data-invalid={!validPort}>
                  <FieldLabel htmlFor={`${formId}-port`}>{t("本地混合端口", "Local mixed proxy port")}</FieldLabel>
                  <ViewGlassField className="apple-port-field">
                    <Input id={`${formId}-port`} disabled={pending} inputMode="numeric"
                      value={port} aria-invalid={!validPort} aria-describedby={`${formId}-port-help`}
                      onChange={(event) => setPortInput(event.currentTarget.value)} />
                  </ViewGlassField>
                  {validPort ? <FieldDescription id={`${formId}-port-help`}>
                    {t("本机 HTTP 和 SOCKS 代理共用此端口。", "The local HTTP and SOCKS proxies use this port.")}
                  </FieldDescription> : <FieldError id={`${formId}-port-help`}>{t("请输入 1024 到 65535 之间的端口。", "Enter a port from 1024 to 65535.")}</FieldError>}
                </Field>
              </>}
              {isDesktop(status.platform) && <>
                <Separator />
                <TunModeControl platform={status.platform} checked={draft.tun} service={status.tunService} conflict={status.tunConflict} active={status.running && Boolean(status.tun)} running={status.running} color={preferences.colors[0]} disabled={pending}
                  onChange={(tun) => setOverrides((value) => ({ ...value, tun }))} />
                {status.tunService && <Field orientation="horizontal" className="flex-wrap">
                  <FieldContent className="min-w-40">
                    <FieldTitle>{t("TUN 服务", "TUN service")}</FieldTitle>
                    <FieldDescription>{status.tunService === "ready"
                      ? status.running ? t("服务已就绪。断开连接后可管理。", "Service ready. Disconnect to manage it.")
                        : t("已安装，重连时无需再次授权。", "Installed. Reconnect without another prompt.")
                      : status.tunService === "approval" ? t("在「登录项与扩展」中允许后台运行，然后重试。", "Allow background activity in Login Items & Extensions, then try again.")
                      : status.tunService === "repair" ? t("服务不可用或版本已变更。可立即修复，也可在启用 TUN 时修复。", "The service is unavailable or outdated. Repair it now or when you enable TUN.")
                        : t("未安装。首次安装需要管理员授权，之后可直接连接。", "Not installed. Approve the administrator prompt once to use TUN.")}</FieldDescription>
                  </FieldContent>
                  <div className="flex flex-wrap gap-2">
                    {status.tunService !== "approval" && <GlassButton type="button" material="tinted" className="apple-glass-button" disabled={pending || status.running}
                      aria-busy={operation === "install" || operation === "repair"}
                      onClick={() => void manageService(false)}>
                      {operation === "install" ? t("正在安装", "Installing") : operation === "repair" ? t("正在修复", "Repairing")
                        : status.tunService === "missing" ? t("安装", "Install") : t("修复", "Repair")}
                    </GlassButton>}
                    {status.tunService !== "missing" && <GlassButton type="button" material="tinted" className="apple-glass-button"
                      aria-busy={operation === "remove"} disabled={pending || status.running} onClick={() => void manageService(true)}>
                      {operation === "remove" ? t("正在卸载", "Uninstalling") : t("卸载", "Uninstall")}
                    </GlassButton>}
                  </div>
                  {serviceError && <FieldError className="basis-full wrap-anywhere">{serviceError}</FieldError>}
                </Field>}
                <Separator />
                <SystemProxyControl platform={status.platform} checked={draft.systemProxy} active={Boolean(status.systemProxy)} running={status.running}
                  color={preferences.colors[0]} disabled={pending}
                  onChange={(systemProxy) => setOverrides((value) => ({ ...value, systemProxy }))} />
              </>}
            </FieldGroup>
          </CardContent>
        </Card>
        <div className="apple-view">
          <Card className="apple-pane">
            <CardHeader><CardTitle>{t("外观", "Appearance")}</CardTitle></CardHeader>
            <CardContent>
              <Field orientation="horizontal" className="flex-wrap">
                <FieldTitle className="flex-auto">{t("界面主题", "Theme")}</FieldTitle>
                <GlassTabs aria-label={t("界面主题", "Theme")} className="apple-glass-segments" highlightClassName="bg-glass-highlight" options={appearance.map(({ english, ...option }) => ({ ...option, label: t(option.label, english) }))}
                  value={draft.appearance} onValueChange={(appearance) => { if (!pending) setOverrides((value) => ({ ...value, appearance })); }} />
              </Field>
              <Separator className="my-3" />
              <Field orientation="horizontal" className="flex-wrap">
                <FieldTitle className="flex-auto">{t("界面语言", "Language")}</FieldTitle>
                <GlassTabs aria-label={t("界面语言", "Language")} className="apple-glass-segments"
                  highlightClassName="bg-glass-highlight" options={languages} value={preferences.language}
                  onValueChange={(language) => { if (language !== preferences.language) void saveImmediate({ language }); }} />
              </Field>
              {isDesktop(status.platform) && <>
                <Separator className="my-3" />
                <Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldTitle>{t("硬件加速", "Hardware acceleration")}</FieldTitle>
                    <GlassTabs aria-label={t("硬件加速", "Hardware acceleration")} className="apple-glass-segments"
                      highlightClassName="bg-glass-highlight" value={preferences.graphicsAcceleration}
                      options={acceleration.map(({ value, label, english }) => ({ value, label: t(label, english) }))}
                      onValueChange={(graphicsAcceleration) => {
                        if (graphicsAcceleration !== preferences.graphicsAcceleration) void saveImmediate({ graphicsAcceleration });
                      }} />
                  </div>
                  <FieldDescription role="status"><GraphicsStatus setting={preferences.graphicsAcceleration} platform={status.platform} /></FieldDescription>
                </Field>
              </>}
            </CardContent>
          </Card>
          {status.platform === "windows" && <Card className="apple-pane">
            <CardHeader><CardTitle>{t("窗口", "Window")}</CardTitle></CardHeader>
            <CardContent>
              <Switch key={switchRevision} checked={preferences.minimizeToTray === true} color={preferences.colors[0]}
                disabled={pending} labelSide="left" label={t("关闭窗口时最小化到托盘", "Minimize to tray on close")}
                description={t("关闭窗口后保持连接。右键点击托盘图标可退出应用。", "Keep connections active when the window closes. Right-click the tray icon to quit.")}
                onChange={(minimizeToTray) => void saveImmediate({ minimizeToTray })} />
            </CardContent>
          </Card>}
          {status.platform === "windows" && <Card className="apple-pane apple-updates">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>{t("应用更新", "App updates")}</CardTitle>
                  <CardDescription>Lgclash v{appVersion}</CardDescription>
                </div>
                <GlassButton type="button" material="tinted" className="apple-glass-button"
                  disabled={updating} aria-busy={updating} onClick={() => void updates.check()}
                  icon={updating ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />} iconPosition="start">
                  {updates.phase === "checking" ? t("正在检查", "Checking")
                    : updates.phase === "downloading" ? t("正在下载", "Downloading")
                    : t("检查更新", "Check for updates")}
                </GlassButton>
              </div>
            </CardHeader>
            <CardContent>
              <Switch key={switchRevision} checked={preferences.automaticUpdates} color={preferences.colors[0]}
                disabled={pending} labelSide="left" label={t("自动检查更新", "Check for updates automatically")}
                description={t("每 6 小时查询一次 GitHub，下载由你确认。", "Check GitHub every six hours. You choose when to download.")}
                onChange={(automaticUpdates) => void saveImmediate({ automaticUpdates })} />
              <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground empty:hidden">
                {updates.error && <FieldError>{updates.error}</FieldError>}
                {updates.release && !updates.error && (
                  !updates.release.published ? <span>{t("GitHub 暂未发布 Windows x64 版本，请稍后再检查。", "No Windows x64 releases on GitHub yet. Check again later.")}</span>
                  : !updates.release.available ? <span>{t("当前已是最新版本", "You’re up to date")}</span>
                  : <>
                    <span>{t(`Windows v${updates.release.latestVersion}`, `Windows v${updates.release.latestVersion}`)}
                      {updates.release.assetSize ? " · " + (updates.release.assetSize / 1048576).toFixed(1) + " MiB" : ""}
                    </span>
                    {!updates.release.canDownload
                      ? <FieldError>{t("此版本缺少 SHA-256 校验信息，暂时无法下载。", "This release lacks a SHA-256 checksum. Download unavailable.")}</FieldError>
                      : <GlassButton type="button" size="sm" material="tinted" className="apple-glass-button apple-glass-button-primary"
                          icon={<Download />} iconPosition="start" disabled={updating} onClick={() => void updates.retrieve()}>
                          {updates.phase === "opening" ? t("正在打开", "Opening") : updates.release.ready
                            ? t("打开下载目录", "Show in folder") : t("下载更新", "Download update")}
                        </GlassButton>}
                    {updates.release.ready && <span>{t("SHA-256 校验通过。退出 Lgclash 后，将 ZIP 解压到新目录并启动新版。", "SHA-256 verified. Quit Lgclash, extract the ZIP into a new folder and start the new version.")}</span>}
                  </>
                )}
              </div>
            </CardContent>
          </Card>}
          <Card className="apple-pane">
            <CardHeader><CardTitle><AnimatedTitle effect="depth-text" text={t("运行环境", "Runtime")} colors={preferences.colors} /></CardTitle></CardHeader>
            <CardContent>
              <dl className="apple-settings-runtime">
                <div><dt>{t("平台", "Platform")}</dt><dd>{platform}</dd></div>
                {status.version && <div><dt>{t("内核版本", "Core version")}</dt><dd>{status.version}</dd></div>}
                {renderer && <div><dt>{t("图形设备", "Renderer")}</dt><dd className="max-w-[72%] text-right wrap-anywhere">{renderer}</dd></div>}
                {status.running && !!status.mixedPort && isDesktop(status.platform) &&
                  <div><dt>{t("代理地址", "Proxy address")}</dt><dd>127.0.0.1:{status.mixedPort}</dd></div>}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
