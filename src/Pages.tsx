import { useState, type RefObject } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  Check, ChevronDown, CloudDownload, FileCheck2, Globe2, Link2,
  RefreshCw, Trash2, Waypoints,
} from "lucide-react";
import appIcon from "@/assets/icon.webp";
import {
  GlassButton, GlassCard, GlassTabs,
} from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { Nodes } from "@/Nodes";
import type { DelayTest } from "@/delay";
import { intervals, modes, type ProxyClient, type Status } from "@/proxy";

const tabs = "w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!";

export function Profiles({ client, goHome, url, setUrl }: {
  client: ProxyClient;
  goHome: () => void;
  url: string;
  setUrl: (value: string) => void;
}) {
  const { status, run, locked, busy, clearError } = client;
  const [invalid, setInvalid] = useState(false);
  const { profile } = status;
  const connected = status.phase === "running";
  async function submit() {
    const source = url.trim();
    let parsed: URL | undefined;
    try {
      parsed = new URL(source);
    } catch {
      /* show the field error below */
    }
    if (parsed?.protocol !== "https:" || parsed.username || parsed.password) {
      setInvalid(true);
      return;
    }
    if (await run({ action: "importProfile", url: parsed.href })) {
      setUrl("");
      goHome();
    }
  }

  return (
    <section className="page profiles">
      <h1>配置</h1>
      {profile && (
        <div className="block-section">
          <h2>当前配置</h2>
          <GlassCard material="tinted" className="summary-row bg-ice p-5">
            <FileCheck2 size={24} className="text-accent" aria-hidden />
            <div className="min-w-0">
              <strong className="block truncate">{profile.name}</strong>
              <p className="hint">更新于 {new Date(profile.updatedAt).toLocaleString("zh-CN", { hour12: false })}</p>
            </div>
          </GlassCard>
          {connected ? (
            <>
              <p className="hint">断开代理后才能更改配置。</p>
              <GlassButton size="lg" material="tinted" className="bg-glacier text-accent" onClick={goHome}>
                返回主页
              </GlassButton>
            </>
          ) : (
            <div className="flex gap-3">
              <GlassButton
                size="lg"
                material="tinted"
                className="flex-1 bg-glacier text-accent"
                icon={<RefreshCw />}
                iconPosition="start"
                disabled={locked}
                onClick={() => void run({ action: "refreshProfile" })}
              >
                {busy === "refreshProfile" ? "正在更新…" : "更新配置"}
              </GlassButton>
              <GlassDialog alert>
                <GlassDialogTrigger
                  aria-label="删除配置"
                  material="tinted"
                  size="lg"
                  className="w-12 bg-rose-50 px-0! text-rose-700"
                  disabled={locked}
                  icon={<Trash2 />}
                />
                <GlassDialogContent>
                  <GlassDialogTitle>删除当前配置？</GlassDialogTitle>
                  <GlassDialogDescription>
                    本机保存的订阅链接、配置和节点选择都会被删除。
                  </GlassDialogDescription>
                  <GlassDialogFooter>
                    <GlassDialogClose>取消</GlassDialogClose>
                    <GlassDialogClose
                      variant="solid"
                      onClick={() => {
                        setUrl("");
                        setInvalid(false);
                        void run({ action: "removeProfile" });
                      }}
                    >
                      删除配置
                    </GlassDialogClose>
                  </GlassDialogFooter>
                </GlassDialogContent>
              </GlassDialog>
            </div>
          )}
        </div>
      )}
      {!connected && (
        <form
          className="block-section"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field name="subscription" invalid={invalid} className="grid min-w-0 gap-3">
            <FieldLabel className="font-semibold">远程配置链接</FieldLabel>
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
              aria-describedby="url-note"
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
              <p id="url-note" className={invalid ? "hint invisible" : "hint"}>
                请使用可信来源的完整 Mihomo YAML 配置。{profile && "导入成功后将替换当前配置。"}
              </p>
            </div>
          </Field>
          <GlassButton
            size="lg"
            material="tinted"
            type="submit"
            className="mt-3 w-full bg-graphite text-white"
            icon={<CloudDownload />}
            iconPosition="start"
            disabled={locked}
          >
            {busy === "importProfile" ? "正在下载并校验…" : profile ? "替换配置" : "导入配置"}
          </GlassButton>
        </form>
      )}
    </section>
  );
}

const descriptions = {
  rule: "按照配置中的分流规则选择出口。",
  global: "所有流量使用 GLOBAL 策略组。",
  direct: "所有流量直接连接，不经过代理节点。",
};

function GroupPicker({
  groups, value, disabled, onChange,
}: {
  groups: Status["groups"];
  value: string;
  disabled: boolean;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <GlassDialog open={open} onOpenChange={setOpen}>
      <div className="flex min-w-0 items-center gap-4">
        <h2 className="shrink-0">策略组</h2>
        <GlassDialogTrigger
          aria-label={`选择策略组，当前为${value}`}
          size="lg"
          material="tinted"
          className="min-w-0! flex-1 bg-glacier text-ink"
          icon={<ChevronDown />}
          disabled={disabled}
        >
          <span className="block max-w-[min(43vw,270px)] truncate">{value}</span>
        </GlassDialogTrigger>
      </div>
      <GlassDialogContent>
        <GlassDialogTitle>选择策略组</GlassDialogTitle>
        <div className="min-h-0 w-full overflow-y-auto">
          <GlassTabs
            aria-label="策略组"
            orientation="vertical"
            size="lg"
            className="w-full bg-glacier! [&_[role=radio]]:justify-start! [&_[aria-checked=true]]:text-accent!"
            highlightClassName="bg-white shadow-sm"
            options={groups.map(({ name }) => ({
              value: name,
              label: <span className="block max-w-[min(50vw,220px)] truncate">{name}</span>,
              icon: name === value ? <Check /> : <Globe2 />,
            }))}
            value={value}
            onValueChange={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        </div>
        <GlassDialogFooter>
          <GlassDialogClose>取消</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function selectedGroup({ groups, mode, profile }: Status, name: string) {
  if (!profile || mode === "direct") return;
  if (mode === "global") return groups.find((group) => group.name === "GLOBAL");
  return groups.find((group) => group.name === name) ??
    groups.find((group) => group.name !== "GLOBAL") ?? groups[0];
}

export function Proxies({ client, openProfile, group, setGroupName, offsets, delay }: {
  client: ProxyClient;
  openProfile: () => void;
  group: Status["groups"][number] | undefined;
  setGroupName: (name: string) => void;
  offsets: RefObject<Map<string, number>>;
  delay: DelayTest;
}) {
  const { status, run, locked } = client;
  const { mode, groups } = status;

  return (
    <section className="page proxy">
      <h1>代理</h1>
      <div className="block-section">
        <h2>代理模式</h2>
        <div inert={locked} aria-disabled={locked}>
          <GlassTabs
            aria-label="代理模式"
            size="lg"
            options={modes}
            value={mode}
            className={tabs}
            highlightClassName="bg-white shadow-sm"
            onValueChange={(value) => {
              if (!locked && value !== mode) void run({ action: "setMode", mode: value });
            }}
          />
        </div>
        <p className="hint">{descriptions[mode]}</p>
      </div>
      {!status.profile ? (
        <div className="empty-state">
          <GlassCard material="tinted" className="grid w-full justify-items-center gap-2 bg-ice px-4 py-6">
            <Waypoints size={40} strokeWidth={1.5} className="mb-2 text-accent" aria-hidden />
            <h2>暂无节点</h2>
            <p className="hint">导入远程配置后即可选择代理节点。</p>
          </GlassCard>
          <GlassButton
            size="lg"
            material="tinted"
            className="w-full bg-graphite text-white"
            icon={<CloudDownload />}
            iconPosition="start"
            onClick={openProfile}
          >
            导入配置
          </GlassButton>
        </div>
      ) : mode !== "direct" && (
        group ? (
          <>
            {mode === "rule" && (
              <GroupPicker groups={groups} value={group.name} disabled={locked} onChange={setGroupName} />
            )}
            <Nodes
              key={group.name}
              group={group}
              locked={locked}
              run={run}
              delay={delay}
              offsets={offsets}
            />
          </>
        ) : <p className="hint">当前配置没有可手动切换的策略组。</p>
      )}
    </section>
  );
}

export function Settings({
  traffic,
  setTraffic,
  interval,
  setInterval,
}: {
  traffic: boolean;
  setTraffic: (show: boolean) => void;
  interval: string;
  setInterval: (value: string) => void;
}) {
  return (
    <section className="page settings">
      <h1>设置</h1>
      <div className="block-section">
        <div className="grid pb-3 [&_[data-theme]]:justify-between">
          <Switch
            theme="light"
            label="主页显示实时流量"
            labelSide="left"
            size="lg"
            checked={traffic}
            onChange={setTraffic}
          />
        </div>
        <h2>流量刷新频率</h2>
        <div inert={!traffic} aria-disabled={!traffic}>
          <GlassTabs
            aria-label="流量刷新频率"
            size="lg"
            options={intervals}
            value={interval}
            className={tabs}
            highlightClassName="bg-white shadow-sm"
            onValueChange={setInterval}
          />
        </div>
        <p className="hint">离开主页后暂停流量刷新，不影响 VPN 连接。</p>
      </div>
      <GlassCard material="tinted" className="about bg-ice p-5">
        <div className="summary-row">
          <img src={appIcon} width="52" height="52" alt="" />
          <div>
            <h2>Liquid Glass Proxy</h2>
            <p className="hint">Android 版 / Mihomo 1.19.35</p>
          </div>
        </div>
        <p className="hint">
          VPN 在本机运行。订阅链接和配置保存在应用私有目录，删除配置时一并清除。
        </p>
      </GlassCard>
    </section>
  );
}
