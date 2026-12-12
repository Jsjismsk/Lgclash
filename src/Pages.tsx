import { useState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Download, FileCheck2, Link2, RefreshCw, Trash2, Waypoints } from "lucide-react";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { intervals, modes, type ProxyClient } from "@/proxy";

export function Profiles({ client, goHome }: { client: ProxyClient; goHome: () => void }) {
  const { status, run, locked, busy, clearError } = client;
  const [url, setUrl] = useState("");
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
    <section className="page">
      <h1>配置</h1>
      {profile && (
        <div className="grid gap-3">
          <GlassCard material="tinted" className="flex items-center gap-4 bg-mist p-5">
            <FileCheck2 className="shrink-0 text-accent" />
            <div className="min-w-0">
              <div className="truncate font-semibold">{profile.name}</div>
              <p className="mt-1 text-xs text-muted">
                更新于 {new Date(profile.updatedAt).toLocaleString("zh-CN", { hour12: false })}
              </p>
            </div>
          </GlassCard>
          {connected ? (
            <>
              <p className="hint">断开代理后才能更改配置。</p>
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-accent text-white"
                onClick={goHome}
              >
                返回主页
              </GlassButton>
            </>
          ) : (
            <div className="flex gap-3">
              <GlassButton
                material="tinted"
                className="flex-1 bg-mist text-accent"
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
                  className="w-10 bg-rose-50 px-0! text-rose-700"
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
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field name="subscription" className="grid gap-2.5" invalid={invalid}>
            <FieldLabel className="text-sm font-medium">远程配置链接</FieldLabel>
            <GlassInput
              material="tinted"
              className="w-full bg-mist"
              size="lg"
              type="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://"
              start={<Link2 />}
              clearLabel="清空链接"
              value={url}
              disabled={locked}
              onValueChange={(next) => {
                setUrl(next);
                setInvalid(false);
                clearError();
              }}
            />
            {invalid ? (
              <p role="alert" className="text-sm font-medium text-rose-700">
                请输入有效的 HTTPS 链接。
              </p>
            ) : (
              <p className="hint">
                请使用可信来源的完整 Mihomo YAML 配置。{profile && "导入成功后将替换当前配置。"}
              </p>
            )}
          </Field>
          <GlassButton
            type="submit"
            size="lg"
            className="bg-accent text-white"
            material="tinted"
            icon={<Download />}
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

function option(name: string) {
  return { value: name, label: <span className="block truncate">{name}</span> };
}

export function Proxies({ client, openProfile }: { client: ProxyClient; openProfile: () => void }) {
  const { status, run, locked } = client;
  const [groupName, setGroupName] = useState("");
  const { mode, groups } = status;
  const group =
    mode === "global"
      ? groups.find((g) => g.name === "GLOBAL")
      : (groups.find((g) => g.name === groupName) ??
        groups.find((g) => g.name !== "GLOBAL") ??
        groups[0]);

  return (
    <section className="page">
      <h1>代理</h1>
      <div className="grid gap-3">
        <h2 className="text-sm font-medium">代理模式</h2>
        <GlassTabs
          aria-label="代理模式"
          size="lg"
          options={modes}
          value={mode}
          onValueChange={(value) => {
            if (!locked) void run({ action: "setMode", mode: value });
          }}
          className="w-full bg-mist! [&_[role=radio]]:flex-1 [&_[aria-checked=false]]:text-muted! [&_[aria-checked=true]]:text-accent!"
          highlightClassName="bg-white shadow-sm"
        />
        <p className="hint">{descriptions[mode]}</p>
      </div>
      {!status.profile ? (
        <div className="grid gap-4">
          <GlassCard className="flex items-center gap-4 bg-mist p-5" material="tinted">
            <Waypoints className="shrink-0 text-accent" />
            <div>
              <h2 className="font-semibold">暂无节点</h2>
              <p className="hint mt-1">导入远程配置后即可选择代理节点。</p>
            </div>
          </GlassCard>
          <GlassButton
            size="lg"
            material="tinted"
            className="bg-accent text-white"
            onClick={openProfile}
            icon={<Download />}
            iconPosition="start"
          >
            导入配置
          </GlassButton>
        </div>
      ) : (
        mode !== "direct" &&
        (group ? (
          <div className="grid min-w-0 gap-5">
            {mode === "rule" && (
              <GlassSelect
                label="策略组"
                className="w-full! min-w-0"
                value={group.name}
                disabled={locked}
                options={groups.map(({ name }) => option(name))}
                onValueChange={(value) => {
                  if (value) setGroupName(value);
                }}
              />
            )}
            <GlassSelect
              key={group.name}
              className="w-full! min-w-0"
              label={`代理节点 · ${group.options.length}`}
              value={group.selected || null}
              placeholder="启动代理后加载节点"
              disabled={locked || !group.options.length}
              options={group.options.map(option)}
              onValueChange={(name) => {
                if (name) void run({ action: "selectProxy", group: group.name, name });
              }}
            />
          </div>
        ) : (
          <p className="hint">当前配置没有可手动切换的策略组。</p>
        ))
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
    <section className="page">
      <h1>设置</h1>
      <div className="grid gap-5 [&_[data-theme]]:justify-between">
        <Switch
          size="lg"
          theme="light"
          labelSide="left"
          label="主页显示实时流量"
          checked={traffic}
          onChange={setTraffic}
        />
        <GlassSelect
          className="w-full!"
          label="流量刷新频率"
          options={intervals}
          value={interval}
          disabled={!traffic}
          onValueChange={(next) => {
            if (next) setInterval(next);
          }}
        />
        <p className="hint">离开主页后暂停流量刷新，不影响 VPN 连接。</p>
      </div>
      <GlassCard className="grid gap-2 bg-mist p-5" material="tinted">
        <h2 className="font-semibold">Liquid Glass Proxy</h2>
        <p className="text-sm">Android · Mihomo 1.19.35</p>
        <p className="hint">
          VPN 在本机运行。订阅链接和配置保存在应用私有目录，删除配置时一并清除。
        </p>
      </GlassCard>
    </section>
  );
}
