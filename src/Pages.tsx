import { memo, useMemo, useRef, useState } from "react";
import {
  Check, ChevronDown, CloudDownload, FileCheck2, Globe2, Link2, LocateFixed,
  RefreshCw, Search, Trash2, Waypoints, X,
} from "lucide-react";
import appIcon from "@/assets/icon.webp";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { intervals, modes, type ProxyClient, type Status } from "@/proxy";

function Segments<T extends string>({
  label, options, value, disabled, onValueChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  disabled: boolean;
  onValueChange: (next: T) => void;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      <span
        aria-hidden
        className="segment-lens"
        style={{ transform: `translateX(${options.findIndex((o) => o.value === value) * 100}%)` }}
      />
      {options.map((choice) => (
        <button
          key={choice.value}
          disabled={disabled}
          aria-pressed={choice.value === value}
          onClick={() => { if (choice.value !== value) onValueChange(choice.value); }}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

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
    <section className="page profiles">
      <h1>配置</h1>
      {profile && (
        <div className="block-section">
          <h2>当前配置</h2>
          <div className="summary-row">
            <FileCheck2 size={24} aria-hidden />
            <div className="min-w-0">
              <strong className="block truncate">{profile.name}</strong>
              <p className="hint">更新于 {new Date(profile.updatedAt).toLocaleString("zh-CN", { hour12: false })}</p>
            </div>
          </div>
          {connected ? (
            <>
              <p className="hint">断开代理后才能更改配置。</p>
              <button className="action glass" onClick={goHome}>返回主页</button>
            </>
          ) : (
            <div className="actions">
              <button
                className="action glass"
                disabled={locked}
                onClick={() => void run({ action: "refreshProfile" })}
              >
                <RefreshCw size={17} aria-hidden />
                {busy === "refreshProfile" ? "正在更新…" : "更新配置"}
              </button>
              <GlassDialog alert>
                <GlassDialogTrigger asChild>
                  <button aria-label="删除配置" className="icon-button glass danger" disabled={locked}>
                    <Trash2 size={19} aria-hidden />
                  </button>
                </GlassDialogTrigger>
                <GlassDialogContent>
                  <GlassDialogTitle>删除当前配置？</GlassDialogTitle>
                  <GlassDialogDescription>
                    本机保存的订阅链接、配置和节点选择都会被删除。
                  </GlassDialogDescription>
                  <GlassDialogFooter>
                    <GlassDialogClose>取消</GlassDialogClose>
                    <GlassDialogClose
                      variant="destructive"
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
          <label htmlFor="subscription">远程配置链接</label>
          <div className="field">
            <Link2 size={19} aria-hidden />
            <input
              id="subscription"
              name="subscription"
              type="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://"
              aria-invalid={invalid}
              aria-describedby="url-note"
              value={url}
              disabled={locked}
              onChange={(event) => {
                setUrl(event.target.value);
                setInvalid(false);
                clearError();
              }}
            />
            {url && (
              <button
                type="button"
                disabled={locked}
                aria-label="清空链接"
                onClick={() => {
                  setUrl("");
                  setInvalid(false);
                  clearError();
                }}
              >
                <X size={18} aria-hidden />
              </button>
            )}
          </div>
          {invalid ? (
            <p id="url-note" role="alert" className="hint danger">请输入有效的 HTTPS 链接。</p>
          ) : (
            <p id="url-note" className="hint">
              请使用可信来源的完整 Mihomo YAML 配置。{profile && "导入成功后将替换当前配置。"}
            </p>
          )}
          <button className="action primary" type="submit" disabled={locked}>
            <CloudDownload size={19} aria-hidden />
            {busy === "importProfile" ? "正在下载并校验…" : profile ? "替换配置" : "导入配置"}
          </button>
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

// The scroller is at most 640px tall. Render its visible rows plus a full
// viewport on either side. Cross a block boundary before scheduling a render.
const rowHeight = 52;
const blockSize = 16;

const Nodes = memo(function Nodes({ group, locked, run }: {
  group: Status["groups"][number];
  locked: boolean;
  run: ProxyClient["run"];
}) {
  const [query, setQuery] = useState("");
  const [block, setBlock] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const nodes = useMemo(() => {
    const filter = query.trim().toLowerCase();
    return filter ? group.options.filter((name) => name.toLowerCase().includes(filter)) : group.options;
  }, [group.options, query]);
  // A provider refresh may replace a long list with a shorter one.
  const currentBlock = Math.min(block, Math.floor(nodes.length / blockSize));
  const offset = Math.max(0, currentBlock - 1) * blockSize;
  const visible = nodes.slice(offset, (currentBlock + 3) * blockSize);
  const selected = useMemo(() => nodes.indexOf(group.selected), [nodes, group.selected]);
  function locateSelected() {
    const scroller = list.current;
    if (!scroller || selected < 0) return;
    const top = (selected + 0.5) * rowHeight - scroller.clientHeight / 2;
    scroller.scrollTop = Math.max(0, top);
    setBlock(Math.floor(scroller.scrollTop / (rowHeight * blockSize)));
  }
  return (
    <div className="node-browser">
      <div className="node-heading">
        <h2>代理节点 <span className="count">{nodes.length}</span></h2>
        {selected >= 0 && (
          <button
            aria-label={`定位当前节点 ${group.selected}`}
            className="locate"
            onClick={locateSelected}
          >
            <LocateFixed size={16} aria-hidden />
            <span className="truncate">{group.selected}</span>
          </button>
        )}
      </div>
      {group.options.length > 0 ? (
        <>
          <label className="field">
            <Search size={18} aria-hidden />
            <input
              type="search"
              aria-label="搜索节点"
              placeholder="搜索节点"
              value={query}
              onChange={(event) => {
                if (list.current) list.current.scrollTop = 0;
                setBlock(0);
                setQuery(event.target.value);
              }}
            />
          </label>
          {!nodes.length && <p className="hint" role="status">没有匹配的节点。</p>}
          <div
            className="nodes"
            ref={list}
            onScroll={(event) => {
              const next = Math.floor(event.currentTarget.scrollTop / (rowHeight * blockSize));
              if (next !== block) setBlock(next);
            }}
          >
            <ul style={{ height: nodes.length * rowHeight, paddingTop: offset * rowHeight }}>
              {visible.map((name, index) => (
                <li key={name} aria-posinset={offset + index + 1} aria-setsize={nodes.length}>
                  <button
                    style={{ height: rowHeight }}
                    disabled={locked}
                    aria-pressed={name === group.selected}
                    onClick={() => void run({ action: "selectProxy", group: group.name, name })}
                  >
                    <Globe2 size={17} aria-hidden />
                    <span className="truncate">{name}</span>
                    {name === group.selected && <Check size={19} aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : <p className="hint">启动代理后加载节点。</p>}
    </div>
  );
});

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
    <section className="page proxy">
      <h1>代理</h1>
      <div className="block-section">
        <h2>代理模式</h2>
        <Segments
          label="代理模式"
          options={modes}
          value={mode}
          disabled={locked}
          onValueChange={(value) => {
            if (!locked) void run({ action: "setMode", mode: value });
          }}
        />
        <p className="hint">{descriptions[mode]}</p>
      </div>
      {!status.profile ? (
        <div className="empty-state">
          <Waypoints size={48} strokeWidth={1.25} aria-hidden />
          <h2>暂无节点</h2>
          <p className="hint">导入远程配置后即可选择代理节点。</p>
          <button className="action primary" onClick={openProfile}>
            <CloudDownload size={19} aria-hidden />
            导入配置
          </button>
        </div>
      ) : mode !== "direct" && (
        group ? (
          <>
            {mode === "rule" && (
              <label className="group-select">
                策略组
                <select
                  value={group.name}
                  disabled={locked}
                  onChange={(event) => setGroupName(event.target.value)}
                >
                  {groups.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden />
              </label>
            )}
            <Nodes key={group.name} group={group} locked={locked} run={run} />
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
        <label className="switch-row">
          主页显示实时流量
          <input
            role="switch"
            type="checkbox"
            checked={traffic}
            onChange={(event) => setTraffic(event.target.checked)}
          />
        </label>
        <h2>流量刷新频率</h2>
        <Segments
          label="流量刷新频率"
          options={intervals}
          value={interval}
          disabled={!traffic}
          onValueChange={setInterval}
        />
        <p className="hint">离开主页后暂停流量刷新，不影响 VPN 连接。</p>
      </div>
      <div className="about">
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
      </div>
    </section>
  );
}
