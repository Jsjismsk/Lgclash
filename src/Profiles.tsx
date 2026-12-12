import { useCallback, useEffect, useRef, useState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  CheckCircle2, Circle, CloudDownload, Ellipsis, FileCode2, Files, Link2, Plus,
  RefreshCw, Trash2,
} from "lucide-react";
import {
  GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassCard,
} from "@/components/liquid-glass";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import {
  GlassMenu, GlassMenuContent, GlassMenuGroup, GlassMenuItem, GlassMenuLabel, GlassMenuSeparator, GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import { DetailHeader, useBack } from "@/Detail";
import { request, type Profile, type ProxyClient } from "@/proxy";

const stamp = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
});

export function Profiles({ client, add, view }: {
  client: ProxyClient;
  add: () => void;
  view: (id: string) => void;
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
  const frozen = locked || status.phase === "running";
  const updating = busy === "refreshAllProfiles";

  return (
    <section className="page profiles">
      <header className="flex items-center justify-between">
        <h1>配置</h1>
        <GlassMenu open={menu === "add"} onOpenChange={(open) => setMenu(open ? "add" : null)}>
          <GlassButtonGroup aria-label="配置管理" material="tinted" size="lg" className="bg-glacier text-accent">
            <GlassButtonGroupItem
              aria-label="更新所有配置"
              className="px-3!"
              disabled={!profiles.length || frozen}
              onClick={() => void run({ action: "refreshAllProfiles" })}
            >
              <RefreshCw className={updating ? "animate-spin" : ""} />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassMenuTrigger asChild disabled={frozen}>
              <GlassButtonGroupItem aria-label="添加配置" className="px-3!">
                <Plus />
              </GlassButtonGroupItem>
            </GlassMenuTrigger>
          </GlassButtonGroup>
          <GlassMenuContent align="end">
            <GlassMenuItem onSelect={add}><Link2 />从链接添加</GlassMenuItem>
          </GlassMenuContent>
        </GlassMenu>
      </header>
      {!profiles.length ? (
        <div className="empty-state my-auto pb-16">
          <Files size={44} strokeWidth={1.45} className="text-accent" aria-hidden />
          <div className="grid gap-2">
            <h2>暂无配置</h2>
            <p className="hint">点右上角的加号，添加订阅链接。</p>
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 gap-4">
          {profiles.map((item) => {
            const selected = status.profile?.id === item.id;
            const syncing = updating || (busy === "refreshProfile" && busyId === item.id);
            return (
              <div key={item.id} className="flex min-w-0 items-center gap-2">
                <GlassButton
                  aria-label={`使用 ${item.name}`}
                  aria-pressed={selected}
                  size="lg"
                  material="tinted"
                  icon={selected ? <CheckCircle2 /> : <Circle />}
                  iconPosition="start"
                  className="min-w-0! flex-1 justify-start! bg-ice px-4! text-ink aria-pressed:bg-glacier aria-pressed:text-accent"
                  disabled={frozen && !selected}
                  onClick={() => {
                    if (!selected && !frozen) void run({ action: "selectProfile", id: item.id });
                  }}
                >
                  <span className="grid min-w-0 text-left">
                    <span className="truncate leading-tight">{item.name}</span>
                    <span className="truncate text-xs font-normal text-muted">
                      {syncing ? "同步中…" : `更新于 ${stamp.format(item.updatedAt)}`}
                    </span>
                  </span>
                </GlassButton>
                <GlassMenu
                  open={menu === item.id}
                  onOpenChange={(open) => setMenu(open ? item.id : null)}
                >
                  <GlassButtonGroup
                    aria-label={item.name}
                    material="tinted"
                    size="lg"
                    className="bg-ice text-ink"
                  >
                    <GlassButtonGroupItem
                      aria-label={`同步 ${item.name}`}
                      className="px-3!"
                      disabled={frozen}
                      onClick={() => void run({ action: "refreshProfile", id: item.id })}
                    >
                      <RefreshCw className={syncing ? "animate-spin" : ""} />
                    </GlassButtonGroupItem>
                    <GlassButtonGroupSeparator />
                    <GlassMenuTrigger asChild>
                      <GlassButtonGroupItem aria-label={`更多操作 ${item.name}`} className="px-3!">
                        <Ellipsis />
                      </GlassButtonGroupItem>
                    </GlassMenuTrigger>
                  </GlassButtonGroup>
                  <GlassMenuContent align="end">
                    <GlassMenuGroup>
                      <GlassMenuLabel><span className="block max-w-44 truncate">{item.name}</span></GlassMenuLabel>
                      <GlassMenuItem onSelect={() => view(item.id)}><FileCode2 />查看原文</GlassMenuItem>
                    </GlassMenuGroup>
                    <GlassMenuSeparator />
                    <GlassMenuItem destructive disabled={frozen} onSelect={() => setRemoving(item)}>
                      <Trash2 />删除配置
                    </GlassMenuItem>
                  </GlassMenuContent>
                </GlassMenu>
              </div>
            );
          })}
          {status.phase === "running" && <p className="hint">断开代理后即可切换或修改配置。</p>}
        </div>
      )}
      <GlassDialog alert open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <GlassDialogContent>
          <GlassDialogTitle>删除配置？</GlassDialogTitle>
          <GlassDialogDescription>
            将从本机删除「{removing?.name}」的配置原文、订阅链接和节点选择。
          </GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose
              variant="solid"
              onClick={() => {
                if (removing) void run({ action: "removeProfile", id: removing.id });
              }}
            >
              删除配置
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
    <section className="page">
      <DetailHeader title="添加配置" back={back} />
      <form ref={form} className="block-section" noValidate onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}>
        <Field name="subscription" invalid={invalid} className="grid min-w-0 gap-3">
          <FieldLabel className="font-semibold">订阅链接</FieldLabel>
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
            clearLabel="清空链接"
            value={url}
            disabled={locked}
            onValueChange={(next) => {
              setUrl(next);
              setInvalid(false);
              clearError();
            }}
          />
          <div className="min-h-10">
            <GlassInputError match={invalid} hideAfter={0}>请输入有效的 HTTPS 链接。</GlassInputError>
            <p className={invalid ? "hint invisible" : "hint"}>请使用可信来源的 Mihomo YAML 订阅链接。</p>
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
          {busy === "importProfile" ? "正在下载并校验…" : "添加配置"}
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
    <section className="page source">
      <DetailHeader title="配置原文" back={back} />
      <p className="hint">原文可能含有密钥，请勿分享或截屏。</p>
      {yaml === undefined ? (
        <GlassCard material="tinted" className="bg-ice p-4" role="status">
          {failed ? "无法读取配置原文。" : "正在读取…"}
        </GlassCard>
      ) : <pre className="source-code" tabIndex={0}>{yaml}</pre>}
    </section>
  );
}
