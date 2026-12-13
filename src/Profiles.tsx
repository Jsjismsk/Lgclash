import { t } from "@/locale";
import { useCallback, useEffect, useRef, useState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  CheckCircle2, Circle, CloudDownload, Ellipsis, FileCode2, Files, Link2, Plus,
  RefreshCw, SlidersHorizontal, Trash2,
} from "lucide-react";
import { PageTitle } from "@/PageTitle";
import LatticeLoader from "@/components/LatticeLoader";
import {
  GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassCard,
} from "@/components/liquid-glass";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import {
  GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem,
  GlassDropdownMenuSeparator, GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { DetailHeader, useBack } from "@/Detail";
import { request, type Profile, type ProxyClient } from "@/proxy";

const stamp = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
});

// Keep the name mounted when only the timestamp changes inside a glass button.
function ProfileLabel({ item }: { item: Profile }) {
  return (
    <span className="grid min-w-0 text-left">
      <span className="truncate leading-tight">{item.name}</span>
      <span className="truncate text-xs font-normal text-muted">
        {item.overridden ? <span className="font-semibold text-accent">{t("已覆写", "Overrides")} · </span> : t("更新于 ", "Updated ")}
        {stamp.format(item.updatedAt)}
      </span>
    </span>
  );
}

export function Profiles({ client, add, view, editOverrides }: {
  client: ProxyClient;
  add: () => void;
  view: (id: string) => void;
  editOverrides: (id: string) => void;
}) {
  const { status, run, locked, busy, busyId } = client;
  const [removing, setRemoving] = useState<Profile | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const dismiss = useCallback(() => {
    setRemoving(null);
    setMenu(null);
  }, []);
  useBack(menu || removing ? dismiss : undefined);
  const profiles = status.profiles;
  const updating = busy === "refreshAllProfiles";

  return (
    <section className="page profiles" aria-busy={locked} data-stagger="">
      <header className="flex items-center justify-between">
        <PageTitle>{t("配置", "Profiles")}</PageTitle>
        <GlassDropdownMenu open={menu === "add"} onOpenChange={(open) => setMenu(open ? "add" : null)}>
          <GlassButtonGroup aria-label={t("配置管理", "Manage profiles")} material="tinted" size="lg" className="bg-glacier text-accent">
            <GlassButtonGroupItem
              aria-label={t("更新所有配置", "Update all profiles")}
              aria-busy={updating}
              className="px-3! text-download"
              disabled={!profiles.length || locked}
              onClick={() => void run({ action: "refreshAllProfiles" })}
            >
              {updating ? <LatticeLoader /> : <RefreshCw />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassDropdownMenuTrigger asChild disabled={locked}>
              <GlassButtonGroupItem aria-label={t("添加配置", "Add profile")} className="px-3!">
                <Plus />
              </GlassButtonGroupItem>
            </GlassDropdownMenuTrigger>
          </GlassButtonGroup>
          <GlassDropdownMenuContent align="end">
            <GlassDropdownMenuItem onSelect={add}><Link2 />{t("从链接添加", "Add from URL")}</GlassDropdownMenuItem>
          </GlassDropdownMenuContent>
        </GlassDropdownMenu>
      </header>
      {!profiles.length ? (
        <div className="empty-state my-auto pb-16">
          <Files size={44} strokeWidth={1.45} className="text-deep" aria-hidden />
          <div className="grid gap-2">
            <h2>{t("暂无配置", "No profiles")}</h2>
            <p className="hint">{t("点右上角的加号，添加订阅链接。", "Tap + at the top right to add a subscription URL.")}</p>
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 gap-4" data-stagger="">
          {profiles.map((item) => {
            const selected = status.profile?.id === item.id;
            const syncing = updating || (busy === "refreshProfile" && busyId === item.id);
            return (
              <GlassDropdownMenu
                key={item.id}
                open={menu === item.id}
                onOpenChange={(open) => setMenu(open ? item.id : null)}
              >
                <GlassButtonGroup
                  aria-label={item.name}
                  material="tinted"
                  size="lg"
                  className={selected ? "min-w-0 bg-glacier text-accent" : "min-w-0 bg-ice text-ink"}
                >
                  <GlassButtonGroupItem
                    aria-label={`${t("使用", "Use")} ${item.name}${item.overridden ? t("，已覆写", ", overrides active") : ""}`}
                    aria-pressed={selected}
                    className="min-w-0! flex-1 justify-start! px-3!"
                    disabled={locked && !selected}
                    onClick={() => {
                      if (!selected && !locked) void run({ action: "selectProfile", id: item.id });
                    }}
                  >
                    {selected ? <CheckCircle2 aria-hidden /> : <Circle aria-hidden />}
                    <ProfileLabel item={item} />
                  </GlassButtonGroupItem>
                  <GlassButtonGroupItem
                    aria-label={`${t("同步", "Sync")} ${item.name}`}
                    aria-busy={syncing}
                    className="px-3! text-download"
                    disabled={locked}
                    onClick={() => void run({ action: "refreshProfile", id: item.id })}
                  >
                    {syncing ? <LatticeLoader /> : <RefreshCw />}
                  </GlassButtonGroupItem>
                  <GlassButtonGroupSeparator />
                  <GlassDropdownMenuTrigger asChild>
                    <GlassButtonGroupItem aria-label={`${t("更多操作", "More actions for")} ${item.name}`} className="px-3!">
                      <Ellipsis />
                    </GlassButtonGroupItem>
                  </GlassDropdownMenuTrigger>
                </GlassButtonGroup>
                <GlassDropdownMenuContent align="end" aria-label={item.name}>
                  <GlassDropdownMenuItem disabled={locked} onSelect={() => editOverrides(item.id)}>
                    <SlidersHorizontal />{t("配置覆写", "Overrides")}
                  </GlassDropdownMenuItem>
                  <GlassDropdownMenuItem onSelect={() => view(item.id)}><FileCode2 />{t("查看原文", "View source")}</GlassDropdownMenuItem>
                  <GlassDropdownMenuSeparator />
                  <GlassDropdownMenuItem destructive disabled={locked} onSelect={() => setRemoving(item)}>
                    <Trash2 />{t("删除配置", "Delete profile")}
                  </GlassDropdownMenuItem>
                </GlassDropdownMenuContent>
              </GlassDropdownMenu>
            );
          })}
        </div>
      )}
      <GlassDialog alert open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <GlassDialogContent>
          <GlassDialogTitle>{t("删除配置？", "Delete profile?")}</GlassDialogTitle>
          <GlassDialogDescription>
            {t(`将从本机删除「${removing?.name}」的配置原文、覆写、订阅链接和节点选择。`,
              `This removes the profile, overrides, subscription link and proxy selections for “${removing?.name}” from this device.`)}
            {status.phase === "running" && removing?.id === status.profile?.id && (
              profiles.length === 1 ? t(" 删除后代理将停止。", " Removing the last profile stops the proxy.")
                : t(" 删除后将自动切换配置并重启代理。", " The proxy will restart with another profile.")
            )}
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              onClick={() => {
                if (removing) void run({ action: "removeProfile", id: removing.id });
              }}
            >
              {t("删除配置", "Delete profile")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}

export function AddProfile({ client, back, url, setUrl }: {
  client: ProxyClient;
  back: () => void;
  url: string;
  setUrl: (value: string) => void;
}) {
  const { run, locked, busy, clearError } = client;
  const [invalid, setInvalid] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  async function submit() {
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error();
    } catch {
      setInvalid(true);
      return;
    }
    if (await run({ action: "importProfile", url: parsed.href })) {
      setUrl("");
      // Import may finish after the user has already left this page.
      if (form.current && !form.current.closest("[inert]")) back();
    }
  }

  return (
    <section className="page" data-stagger="">
      <DetailHeader title={t("添加配置", "Add profile")} back={back} />
      <form ref={form} className="block-section" data-stagger="" noValidate onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}>
        <Field name="subscription" invalid={invalid} className="grid min-w-0 gap-3">
          <FieldLabel className="font-semibold">{t("订阅链接", "Subscription URL")}</FieldLabel>
          <GlassInput
            material="tinted"
            className="w-full bg-glacier text-ink"
            size="lg"
            start={<Link2 />}
            type="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="https://"
            clearLabel={t("清空链接", "Clear link")}
            value={url}
            disabled={locked}
            onValueChange={(next) => {
              setUrl(next);
              setInvalid(false);
              clearError();
            }}
          />
          <div className="min-h-10">
            <GlassInputError match={invalid} hideAfter={0}>{t("请输入有效的 HTTPS 链接。", "Enter a valid HTTPS URL.")}</GlassInputError>
            <p className={invalid ? "hint invisible" : "hint"}>{t("请使用可信来源的 Mihomo YAML 订阅链接。", "Use a trusted Mihomo YAML subscription URL.")}</p>
          </div>
        </Field>
        <GlassButton
          size="lg"
          material="tinted"
          type="submit"
          className="w-full bg-graphite text-white"
          icon={<CloudDownload />}
          iconPosition="start"
          disabled={locked}
        >
          {busy === "importProfile" ? t("正在下载并校验…", "Downloading and checking…") : t("添加配置", "Add profile")}
        </GlassButton>
      </form>
    </section>
  );
}

export function ProfileSource({ id, back }: { id: string; back: () => void }) {
  const [yaml, setYaml] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    request<{ yaml: string }>({ action: "profileSource", id })
      .then((value) => { if (!disposed) setYaml(value.yaml); })
      .catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; };
  }, [id]);

  return (
    <section className="page source" data-stagger="">
      <DetailHeader title={t("配置原文", "Profile source")} back={back} />
      <p className="hint">{t("原文可能含有密钥，请勿分享或截屏。", "This profile may contain secrets. Do not share it or take screenshots.")}</p>
      <div className="flex min-h-0 flex-1 flex-col">
        {yaml === undefined ? (
          <GlassCard material="tinted" className="bg-ice p-4" role="status">
            {failed ? t("无法读取配置原文。", "Could not read the profile source.") : t("正在读取…", "Loading…")}
          </GlassCard>
        ) : <pre className="source-code" tabIndex={0}>{yaml}</pre>}
      </div>
    </section>
  );
}
