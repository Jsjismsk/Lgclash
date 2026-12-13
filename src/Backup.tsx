import { useCallback, useEffect, useRef, useState } from "react";
import { ArchiveRestore, FileDown, FolderOpen, LockKeyhole, ShieldCheck } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { t } from "@/locale";
import { android, request } from "@/proxy";
import { applyPreferences, collectPreferences, parsePreferences } from "@/backupPreferences";
import { useAppearance } from "@/theme/appearance";
import LatticeLoader from "@/components/LatticeLoader";
import { useSaveConfirmation } from "@/SaveButton";
import { RequestIcon } from "@/RequestFeedback";
import { dismissRequestFailure, notifyFailure } from "@/feedback";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";

type Preview = { token: string; createdAt: number; count: number; settings: string };
type Cancelled = { cancelled: true };
type Task = "export" | "restore";

function discard(token: string) {
  void request({ action: "finishRestore", token, confirm: false }).catch(() => {});
}

export function Backup({ back }: { back: () => void }) {
  const { prefs } = useAppearance();
  const [task, setTask] = useState<Task>("export");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(true);
  const token = useRef<string | undefined>(undefined);
  const exporting = task === "export";
  const { saved, confirm } = useSaveConfirmation();
  const options = [
    { value: "export", label: t("创建备份", "Back up"), icon: <FileDown aria-hidden /> },
    { value: "restore", label: t("恢复备份", "Restore"), icon: <ArchiveRestore aria-hidden /> },
  ] as const;

  const cancel = useCallback(() => {
    if (token.current) discard(token.current);
    token.current = undefined;
    setPreview(undefined);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (token.current) discard(token.current);
    };
  }, []);

  function clearForm() {
    setPassword("");
    setRepeat("");
    setError("");
    setNotice("");
  }

  async function choose(button: HTMLButtonElement) {
    if (busy || saved || preview) return;
    dismissRequestFailure();
    setNotice("");
    if (!android) return setError(t("请在安卓应用中使用备份与恢复。", "Back up and restore in the Android app."));
    if (!password.trim() || password.length < 8) return setError(t("请输入至少 8 个字符的备份密码。", "Enter at least 8 characters."));
    if (exporting && password !== repeat) return setError(t("两次输入的密码不一致。", "The passwords do not match."));
    (document.activeElement as HTMLElement | null)?.blur();
    clearForm();
    setBusy(true);
    try {
      if (exporting) {
        const result = await request<{ count: number } | Cancelled>({
          action: "exportBackup", password, settings: collectPreferences(prefs),
        });
        if ("cancelled" in result) setNotice(t("已取消保存。", "Save canceled."));
        else if (button.isConnected) confirm(button);
      } else {
        const result = await request<Preview | Cancelled>({ action: "readBackup", password });
        if ("cancelled" in result) return setNotice(t("已取消选择。", "Selection canceled."));
        if (!mounted.current) return discard(result.token);
        try {
          parsePreferences(result.settings);
          if (!Number.isSafeInteger(result.count) || result.count < 0 ||
            !Number.isFinite(new Date(result.createdAt).getTime())) throw new Error();
        } catch {
          discard(result.token);
          return setError(t("备份中的设置无效，未更改本机数据。", "Invalid settings in the backup. Nothing changed."));
        }
        token.current = result.token;
        setPreview(result);
      }
    } catch (cause) {
      const message = t(typeof cause === "string" ? cause : "无法处理备份，请检查文件权限和可用空间。",
        exporting ? "Could not save the backup. Check file access and free space."
          : "Could not open this backup. Check your password and the file.");
      if (exporting) notifyFailure(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (busy || !preview || preview.token !== token.current) return;
    token.current = undefined;
    setBusy(true);
    try {
      await applyPreferences(parsePreferences(preview.settings), () =>
        request({ action: "finishRestore", token: preview.token, confirm: true }));
      window.location.reload();
    } catch (cause) {
      discard(preview.token);
      setPreview(undefined);
      setBusy(false);
      setError(t(typeof cause === "string" ? cause : "无法恢复备份，请检查本机存储。",
        "Restore failed. Check the backup and available storage, then try again."));
    }
  }

  return (
    <section className="page backup-page" data-stagger="">
      <DetailHeader title={t("备份与恢复", "Backup & restore")} back={busy ? () => {} : preview ? cancel : back} />
      <GlassTabs<Task> aria-label={t("备份操作", "Backup action")} options={options} value={task} size="lg"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!"
        highlightClassName="bg-paper shadow-sm"
        onValueChange={value => {
          if (busy || saved || value === task) return;
          clearForm();
          setTask(value);
        }} />
      <GlassCard material="tinted" className="grid gap-2 bg-ice p-5 text-sm leading-relaxed">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck aria-hidden size={19} className="text-accent" />
          {exporting ? t("本地加密备份", "Encrypted local backup") : t("从本地文件恢复", "Restore from a local file")}
        </h2>
        <p>{exporting
          ? t("包含订阅链接、配置原文、节点选择、主题和应用设置。请妥善保存文件和密码，忘记密码无法找回。",
            "Includes subscription links, profiles, selected nodes, theme and settings. Keep the file and password safe. Lost passwords cannot be recovered.")
          : t("输入备份密码并选择 .lscla 文件。确认恢复后，已连接的代理会自动重启。",
            "Enter your password and choose a .lscla file. Restoring restarts any active connection.")}</p>
      </GlassCard>
      <form className="block-section" noValidate autoComplete="off" onSubmit={event => {
        event.preventDefault();
        void choose(event.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]')!);
      }}>
        <GlassInput aria-label={t("备份密码", "Backup password")} type="password" size="lg" material="tinted"
          className="w-full bg-ice text-ink" start={<LockKeyhole />} clearLabel={t("清空备份密码", "Clear password")}
          autoComplete="off" maxLength={128} disabled={busy}
          placeholder={exporting ? t("备份密码，至少 8 个字符", "At least 8 characters") : t("输入备份密码", "Backup password")}
          value={password} onValueChange={value => { setPassword(value); setError(""); setNotice(""); }} />
        {exporting && <GlassInput aria-label={t("确认密码", "Confirm password")} type="password" size="lg" material="tinted"
          className="w-full bg-ice text-ink" start={<LockKeyhole />} clearLabel={t("清空确认密码", "Clear confirmation")}
          autoComplete="off" maxLength={128} disabled={busy} placeholder={t("再次输入密码", "Confirm password")}
          value={repeat} onValueChange={value => { setRepeat(value); setError(""); }} />}
        <GlassButton size="lg" type="submit" material="tinted" className="save-button mt-1 w-full bg-graphite text-white"
          data-state={saved ? "success" : busy ? "pending" : "idle"} disabled={busy || saved} iconPosition="start"
          icon={saved ? <RequestIcon state="success" /> : busy ? <LatticeLoader /> : exporting ? <FileDown /> : <FolderOpen />}>
          {saved ? t("已保存", "Saved") : busy ? t("正在处理…", "Working…") : exporting ? t("加密并保存", "Encrypt and save") : t("选择备份文件", "Select backup file")}
        </GlassButton>
        {error && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
        {notice && <p className="hint" role="status">{notice}</p>}
      </form>
      <p className="hint px-1">{t("仅在本机处理，不上传备份。背景照片、请求记录和流量历史不会随备份迁移。",
        "Backups are encrypted locally. Background photos, request logs and traffic history are excluded.")}</p>
      <GlassDialog alert open={!!preview} onOpenChange={open => { if (!open && !busy) cancel(); }}>
        <GlassDialogContent>
          <GlassDialogTitle>{t("替换本机配置和设置？", "Replace profiles and settings?")}</GlassDialogTitle>
          <GlassDialogDescription>
            {preview && t(`备份创建于 ${new Date(preview.createdAt).toLocaleString("zh-CN")}，包含 ${preview.count} 份配置。`,
              `Backup from ${new Date(preview.createdAt).toLocaleString("en")}, ${preview.count} ${preview.count === 1 ? "profile" : "profiles"}. `)}
            {t("本机现有配置和设置将被覆盖，分应用规则和 DNS 也可能改变。请确认文件来源可信。",
              "This replaces local profiles and settings, including app access rules and DNS. Only restore files you trust.")}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose disabled={busy}>{t("取消", "Cancel")}</GlassDialogClose>
            <GlassDialogClose disabled={busy} variant="solid" className="bg-graphite!" action={restore}>
              {busy ? t("正在恢复…", "Restoring…") : t("确认恢复", "Restore")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
