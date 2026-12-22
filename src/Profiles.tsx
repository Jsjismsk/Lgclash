import { t } from "@/locale";
import "@/profile-controls.css";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import {
  CalendarClock, CheckCircle2, Circle, ClipboardPaste, CloudDownload, Ellipsis, FileCode2, Files, Link2, Plus,
  Pencil, Pin, PinOff, RefreshCw, Search, SlidersHorizontal, Tag, Trash2, Upload, X,
} from "lucide-react";
import { PageTitle } from "@/PageTitle";
import { libraryFilters, listProfiles, profileNotice, type LibraryFilter } from "@/profileLibrary";
import { Choices, ClearableInput } from "@/SettingControls";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CometDial } from "@/components/CometDial";
import { RequestIcon, type RequestState } from "@/RequestFeedback";
import { SaveActionButton, successDuration } from "@/SaveButton";
import { ManualProfile } from "./experience/ManualProfile";
import { RuntimeProfile, type RunningDocument } from "./experience/RuntimeProfile";
import { SubscriptionEditor } from "./experience/SubscriptionEditor";
import { HealthBoard } from "./experience/HealthBoard";
import { HeaderButton, HeaderButtonGroup } from "@/Toolbar";
import {
  GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassButtonGroupText, GlassCard,
} from "@/components/liquid-glass";
import {
  GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem,
  GlassDropdownMenuTrigger,
} from "@/components/liquid-glass/glass-dropdown-menu";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DetailHeader, useBack } from "@/Detail";
import { android, request, type Profile, type ProxyClient } from "@/proxy";

const date = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit",
});
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type ProfileActions = {
  view: (id: string) => void;
  editOverrides: (id: string) => void;
};

type RowActions = ProfileActions & {
  run: ProxyClient["run"];
  remove: (id: string) => void;
  rename: (id: string) => void;
  editLink: (id: string) => void;
  setMenu: (id: string | null) => void;
};

// Keep the label inside GlassSwap stable when a sync changes the expiry date.
function ProfileLabel({ item }: { item: Pick<Profile, "name" | "expiresAt" | "overridden" | "local" | "pinned"> & { timeId: string; notice: string } }) {
  const { name, expiresAt, overridden, timeId, pinned, local, notice } = item;
  return <span className="profile-caption min-w-0 flex-1 text-left">
    <span className="flex items-center gap-1 leading-tight">
      {pinned && <Pin aria-hidden className="size-3! text-accent" />}
      <span className="truncate">{name}</span>
      {overridden && (expiresAt || local || notice) && <SlidersHorizontal aria-hidden className="size-3! text-accent" />}
    </span>
    {notice ? <span className="profile-alert truncate" id={timeId}>{notice}</span> : expiresAt ? (
      <time id={timeId} className="profile-expiry" dateTime={new Date(expiresAt).toISOString()}
        aria-label={`${t("到期", "Expires")} ${date.format(expiresAt)} ${clock.format(expiresAt)}`}>
        <span>{t("到期 ", "Exp. ")}{date.format(expiresAt)}</span>
        <span>{clock.format(expiresAt)}</span>
      </time>
    ) : local ? <span className="profile-expiry">{t("本地配置", "Local profile")}</span>
      : overridden && <span className="block text-xs font-semibold text-accent">{t("已覆写", "Overrides")}</span>}
  </span>;
}

// Status replies contain a new copy of every profile. Pass the visible values
// individually so opening a menu or refreshing a subscription only renders that row.
const ProfileRow = memo(function ProfileRow({
  id, name, expiresAt, remainingPercent, overridden, local, pinned, notice, selected, syncState, locked, open, setMenu, run, view, editOverrides, remove, rename, editLink,
}: Omit<Profile, "updatedAt"> & RowActions & { notice: string; selected: boolean; syncState: RequestState; locked: boolean; open: boolean }) {
  const timeId = useId();
  const expiry = expiresAt && expiresAt >= Date.UTC(2000, 0) && expiresAt < Date.UTC(2100, 0) ? expiresAt : undefined;
  return (
    <DropdownMenu modal={false}
      open={open}
      onOpenChange={show => setMenu(show ? id : null)}
    >
      <GlassButtonGroup
        aria-label={name}
        material="tinted"
        size="lg"
        className={selected ? "min-w-0 bg-glacier text-accent" : "min-w-0 bg-ice text-ink"}
      >
        <GlassButtonGroupItem
          aria-label={`${t("使用", "Use")} ${name}${overridden ? t("，已覆写", ", overrides active") : ""}`}
          aria-describedby={expiry || notice ? timeId : undefined}
          aria-pressed={selected}
          className="min-w-0! flex-1 justify-start! pl-3! pr-1!"
          disabled={locked && !selected}
          onClick={() => {
            if (!selected && !locked) void run({ action: "selectProfile", id });
          }}
        >
          {selected ? <CheckCircle2 aria-hidden /> : <Circle aria-hidden />}
          <ProfileLabel item={{ name, expiresAt: expiry, overridden, timeId, pinned, local, notice }} />
        </GlassButtonGroupItem>
        {typeof remainingPercent === "number" && remainingPercent >= 0 && remainingPercent <= 100 && (
          <GlassButtonGroupText className="px-0! opacity-100!">
            <CometDial value={remainingPercent} />
          </GlassButtonGroupText>
        )}
        {!local && <GlassButtonGroupItem
          aria-label={`${t("同步", "Sync")} ${name}`}
          aria-busy={syncState === "pending"}
          data-state={syncState}
          className="px-3! text-download"
          disabled={locked}
          onClick={() => void run({ action: "refreshProfile", id })}
        >
          <RequestIcon state={syncState}><RefreshCw /></RequestIcon>
        </GlassButtonGroupItem>}
        <GlassButtonGroupSeparator />
        <DropdownMenuTrigger asChild>
          <GlassButtonGroupItem aria-label={`${t("更多操作", "More actions for")} ${name}`} className="px-3!">
            <Ellipsis />
          </GlassButtonGroupItem>
        </DropdownMenuTrigger>
      </GlassButtonGroup>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} aria-label={name}
        className="profile-popup" data-glass-skip="">
        <DropdownMenuGroup>
          <DropdownMenuItem disabled={locked} onSelect={() => rename(id)}>
            <Pencil />{t("详情与改名", "Details & rename")}
          </DropdownMenuItem>
          {!local && <DropdownMenuItem disabled={locked} onSelect={()=>editLink(id)}>
            <Link2/>{t("编辑订阅链接","Edit subscription URL")}
          </DropdownMenuItem>}
          <DropdownMenuItem disabled={locked} onSelect={() => void run({ action: "organizeProfile", id, pinned: !pinned })}>
            {pinned ? <PinOff /> : <Pin />}{pinned ? t("取消置顶", "Unpin") : t("置顶", "Pin")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={locked} onSelect={() => editOverrides(id)}>
            <SlidersHorizontal />{t("配置覆写", "Overrides")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => view(id)}><FileCode2 />{t("查看原文", "View source")}</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive" disabled={locked} onSelect={() => remove(id)}>
            <Trash2 />{t("删除配置", "Delete profile")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

// Each lg toolbar is 48px high with a 16px gap. Keep the full scroll range
// in CSS, and mount the next few rows before they can enter the viewport.
const rowHeight = 48;
const rowGap = 16;
const stride = rowHeight + rowGap;
const buffer = 3;

function ProfileRows({ profiles, selected, locked, syncing, updating, result, menu, initialScrollTop, ...actions }: RowActions & {
  profiles: { item: Profile; notice: string }[];
  selected?: string;
  locked: boolean;
  syncing?: string;
  updating: boolean;
  result: ProxyClient["refreshResult"];
  menu: string | null;
  initialScrollTop: number;
}) {
  const list = useRef<HTMLDivElement>(null);
  const count = profiles.length;
  const [range, setRange] = useState(() => ({
    start: Math.max(0, Math.floor(initialScrollTop / stride) - buffer),
    end: Math.ceil((initialScrollTop + window.innerHeight) / stride) + 1,
  }));
  const [focused, setFocused] = useState<string>();
  useLayoutEffect(() => {
    const grid = list.current!;
    const pane = grid.closest<HTMLElement>(".pane")!;
    let origin = 0;
    let height = 0;
    const measure = () => {
      const top = pane.scrollTop - origin;
      const start = Math.max(0, Math.floor(top / stride) - buffer);
      const end = Math.ceil((top + height) / stride) + buffer;
      setRange(old => old.start === start && old.end === end ? old : { start, end });
    };
    // AnimatedContent restores scrollTop during the parent layout effect.
    const observer = new ResizeObserver(() => {
      origin = grid.offsetTop;
      height = pane.clientHeight;
      measure();
    });
    observer.observe(pane);
    observer.observe(grid);
    const scroll = () => { if (height) measure(); };
    pane.addEventListener("scroll", scroll, { passive: true });
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", scroll);
    };
  }, []);

  return <div ref={list} className="relative grid min-w-0 grid-cols-1" role="list" data-stagger=""
    style={{ gridTemplateRows: `repeat(${count}, ${rowHeight}px)`, rowGap }}>
    {profiles.map(({ item, notice }, index) => {
      const { id, name, expiresAt, remainingPercent, overridden, local, pinned } = item;
      // The keyboard focus and any open menu must retain their original anchor.
      if ((index < range.start || index >= range.end) && id !== menu && id !== focused) return null;
      const syncState = updating || id === syncing ? "pending" : result?.updated.has(id) ? "success"
        : result?.failed.has(id) ? "error" : "idle";
      return <div key={id} role="listitem" aria-setsize={count} aria-posinset={index + 1}
        style={{ gridRow: index + 1 }} className="grid min-w-0 grid-cols-1"
        onFocusCapture={() => setFocused(id)} onBlurCapture={() => setFocused(undefined)}>
        <ProfileRow {...actions} id={id} name={name} expiresAt={expiresAt} remainingPercent={remainingPercent} overridden={overridden}
          notice={notice} local={local} pinned={pinned}
          selected={id === selected} syncState={syncState} locked={locked} open={id === menu} />
      </div>;
    })}
  </div>;
}

function ProfileDetails({ profile, locked, run, close }: {
  profile: Profile; locked: boolean; run: ProxyClient["run"]; close: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const notice = profileNotice(profile, Date.now(), t);
  const title = name.trim();
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="settings-popup" showCloseButton={false}>
      <DialogHeader>
        <DialogTitle>{t("配置详情", "Profile details")}</DialogTitle>
        <DialogDescription>{profile.local ? t("本地配置", "Local profile") : t("远程订阅", "Subscription")}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="rename-profile">{t("配置名称", "Profile name")}</FieldLabel>
        <ClearableInput id="rename-profile" maxLength={128} value={name} onValueChange={setName}
          spellCheck={false} autoComplete="off" disabled={locked} />
      </Field>
      <dl className="profile-facts">
        {profile.updatedAt > 0 && Number.isFinite(new Date(profile.updatedAt).valueOf()) && <>
          <dt>{profile.local ? t("导入时间", "Imported") : t("上次同步", "Last sync")}</dt>
          <dd>{date.format(profile.updatedAt)} {clock.format(profile.updatedAt)}</dd>
        </>}
        {profile.expiresAt != null && <><dt>{t("到期时间", "Expires")}</dt>
          <dd>{date.format(profile.expiresAt)} {clock.format(profile.expiresAt)}</dd></>}
        {profile.remainingPercent != null && <><dt>{t("剩余流量", "Remaining")}</dt>
          <dd>{Number(profile.remainingPercent.toFixed(2))}%</dd></>}
      </dl>
      {notice && <p className="profile-alert">{notice}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={close}>{t("关闭", "Close")}</Button>
        <Button disabled={locked || !title || title === profile.name || title.length > 128}
          onClick={async () => { if (await run({ action: "organizeProfile", id: profile.id, name: title })) close(); }}>
          {t("保存名称", "Save name")}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export const Profiles = memo(function Profiles({ client, add, view, editOverrides, initialScrollTop }: ProfileActions & {
  client: ProxyClient;
  add: (local?: boolean) => void;
  initialScrollTop: number;
}) {
  const { status, run, locked, busy, busyId, refreshResult } = client;
  const [removingId, setRemoving] = useState<string | null>(null);
  const removing = status.profiles.find(item => item.id === removingId);
  const [menu, setMenu] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string>();
  const [linkId,setLinkId]=useState<string>();
  const [runtimeOpen,setRuntimeOpen]=useState(false);
  const linkProfile=status.profiles.find(p=>p.id===linkId&&!p.local);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const dismiss = useCallback(() => {
    setRemoving(null);
    setMenu(null);
    setEditingId(undefined);
    setRuntimeOpen(false);
    if(busy!=="changeSubscription")setLinkId(undefined);
  }, [busy]);
  useBack(menu || removing || editingId || linkId || runtimeOpen ? dismiss : undefined);
  const profiles = status.profiles;
  const editing = profiles.find(profile => profile.id === editingId);
  const { visible, attention } = listProfiles(profiles, filter, query, now, t);
  const labels = libraryFilters(t);
  const hasSubscriptions = profiles.some(profile => !profile.local);
  const updating = busy === "refreshAllProfiles";
  const batchState = updating ? "pending" : !refreshResult?.all ? "idle" : refreshResult.failed.size ? "error" : "success";
  const announcement = updating ? t("正在更新所有配置", "Updating all profiles")
    : busy === "refreshProfile" ? t("正在同步配置", "Syncing profile")
    : refreshResult && !refreshResult.failed.size ? t("配置更新完成", "Profiles updated") : "";

  return (
    <section className="page profiles" aria-busy={locked} data-stagger="">
      <header className="page-header">
        <PageTitle>{t("配置", "Profiles")}</PageTitle>
        <div className="page-header-actions">
          <RuntimeProfile t={t} session={{running:status.phase==="running",mode:status.mode,startedAt:status.startedAt,systemProxy:status.network?.systemProxy}}
            visible={runtimeOpen} onOpenChange={setRuntimeOpen} load={()=>request<RunningDocument>({action:"runtimeProfile"})}
            trigger={<HeaderButton iconOnly aria-label={t("运行配置","Running configuration")} className="me-2 bg-glacier text-accent" icon={<FileCode2 aria-hidden/>}/>}/>
          <HealthBoard items={profiles} t={t}
            trigger={<HeaderButton iconOnly className="me-2 bg-glacier text-accent" aria-label={t("配置概览","Profile overview")} icon={<CalendarClock aria-hidden/>}/>}
            locate={item=>{ setFilter("all");setQuery(item.name) }}
            refresh={id=>run({action:"refreshProfile",id})}/>
          <GlassDropdownMenu open={menu === "add"} onOpenChange={(open) => setMenu(open ? "add" : null)}>
            <HeaderButtonGroup aria-label={t("配置管理", "Manage profiles")} className="bg-glacier text-accent">
              <GlassButtonGroupItem
                aria-label={t("更新所有配置", "Update all profiles")}
                aria-busy={updating}
                data-state={batchState}
                className="text-download"
                disabled={!hasSubscriptions || locked}
                onClick={() => void run({ action: "refreshAllProfiles" })}
              >
                <RequestIcon state={batchState}><RefreshCw /></RequestIcon>
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassDropdownMenuTrigger asChild disabled={locked}>
                <GlassButtonGroupItem aria-label={t("添加配置", "Add profile")}>
                  <Plus />
                </GlassButtonGroupItem>
              </GlassDropdownMenuTrigger>
            </HeaderButtonGroup>
            <GlassDropdownMenuContent align="end">
              <GlassDropdownMenuItem onSelect={() => add()}><Link2 />{t("从链接添加", "Add from URL")}</GlassDropdownMenuItem>
              <GlassDropdownMenuItem onSelect={() => add(true)}><FileCode2 />{t("文件或粘贴", "File or text")}</GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </div>
      </header>
      {(profiles.length > 1 || filter !== "all" || query) && <div className="profile-tools settings-ui">
        <ClearableInput icon={<Search aria-hidden />} aria-label={t("搜索配置", "Find profiles")}
          placeholder={t("搜索配置名称", "Find profiles")} value={query} onValueChange={setQuery} />
        <Select value={filter} onValueChange={next => setFilter(next as LibraryFilter)}>
          <SelectTrigger aria-label={t("筛选配置", "Filter profiles")}><SelectValue /></SelectTrigger>
          <SelectContent className="settings-popup" position="popper" align="end" collisionPadding={12}>
            <SelectGroup>{Object.entries(labels).map(([key, label]) =>
              <SelectItem key={key} value={key}>{label}{key === "attention" ? ` (${attention})` : ""}</SelectItem>)}</SelectGroup>
          </SelectContent>
        </Select>
      </div>}
      {editing && <ProfileDetails profile={editing} locked={locked} run={run} close={dismiss} />}
      {!profiles.length ? (
        <div className="empty-state my-auto pb-16">
          <Files size={44} strokeWidth={1.45} className="text-deep" aria-hidden />
          <div className="grid gap-2">
            <h2>{t("暂无配置", "No profiles")}</h2>
            <p className="hint">{t("点右上角的加号，添加订阅、文件或配置文本。", "Tap + to add a subscription, a file or profile text.")}</p>
          </div>
        </div>
      ) : !visible.length ? <div className="empty-state my-auto">
        <p className="hint">{t("没有匹配的配置", "No matching profiles")}</p>
        <Button variant="outline" onClick={() => { setFilter("all"); setQuery(""); }}>{t("显示全部", "Show all")}</Button>
      </div> : (
        <ProfileRows profiles={visible} initialScrollTop={initialScrollTop} selected={status.profile?.id}
          locked={locked} syncing={busy === "refreshProfile" ? busyId : undefined} updating={updating} result={refreshResult}
          menu={menu} run={run} setMenu={setMenu} remove={setRemoving} rename={setEditingId} editLink={setLinkId} view={view} editOverrides={editOverrides} />
      )}
      {linkProfile&&<SubscriptionEditor key={linkProfile.id} t={t} name={linkProfile.name}
        load={async()=> (await request<{url:string}>({action:"subscriptionLink",id:linkProfile.id})).url}
        active={status.phase==="running"&&status.profile?.id===linkProfile.id}
        paste={async()=> (await request<{text:string}>({action:"readClipboard"})).text}
        save={url=>run({action:"changeSubscription",id:linkProfile.id,url})} close={()=>setLinkId(undefined)}/>}
      <span className="sr-only" role="status">{announcement}</span>
      <GlassDialog alert open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <GlassDialogContent>
          <GlassDialogTitle>{t("删除配置？", "Delete profile?")}</GlassDialogTitle>
          <GlassDialogDescription className="wrap-anywhere">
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
});

type ProfileDraft = { name: string; url: string; local: boolean };
const maxProfileBytes = 4 * 1024 * 1024;

function encodedFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = reader.onabort = () => reject(new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

function subscriptionUrl(text: string) {
  try {
    const value = text.trim();
    if (/[\r\n]/.test(value)) return;
    // Android WebView 124 leaves hostname empty for these app schemes.
    const wrapper = /^(?:clash|clashmeta|flclash):\/\/install-config\/?\?([^#]*)$/i.exec(value);
    let target = value;
    if (wrapper) {
      const links = new URLSearchParams(wrapper[1]).getAll("url");
      if (links.length !== 1 || /[\r\n]/.test(links[0])) return;
      target = links[0];
    }
    const parsed = new URL(target);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) return parsed.href;
  } catch { /* Only pass valid HTTPS URLs to the native downloader. */ }
}

export function AddProfile({ client, back, draft, setDraft }: {
  client: ProxyClient;
  back: () => void;
  draft: ProfileDraft;
  setDraft: (draft: ProfileDraft) => void;
}) {
  const { run, locked, busy, clearError } = client;
  const [content, setContent] = useState("");
  const [file, setFile] = useState<File>();
  const [localError, setLocalError] = useState("");
  const localFile = useRef<HTMLInputElement>(null);
  const [issue, setIssue] = useState<"invalid" | "clipboard" | "content">();
  const [pasting, setPasting] = useState(false);
  const [added, setAdded] = useState(false);
  const disabled = locked || added || pasting;
  const link = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!added) return;
    // Let the check finish before the form is replaced. Navigating away cancels the return.
    const timer = window.setTimeout(() => {
      if (form.current && !form.current.closest("[inert]")) back();
    }, successDuration);
    return () => window.clearTimeout(timer);
  }, [added, back]);

  function edit(next: Partial<ProfileDraft>) {
    if (next.url !== undefined) setIssue(undefined);
    setDraft({ ...draft, ...next });
    clearError();
  }

  async function paste() {
    setPasting(true);
    try {
      const text = android
        ? (await request<{ text: string }>({ action: "readClipboard" })).text
        : await navigator.clipboard.readText();
      if (!form.current || form.current.closest("[inert]")) return;
      const url = subscriptionUrl(text);
      if (url) edit({ url });
      else setIssue("content");
    } catch {
      setIssue("clipboard");
    } finally {
      setPasting(false);
    }
  }

  async function submit() {
    if (draft.local) {
      const size = file?.size ?? new TextEncoder().encode(content).length;
      if (!size || (!file && !content.trim()) || size > maxProfileBytes) {
        setLocalError(size > maxProfileBytes ? t("配置文件超过 4 MB。", "The profile exceeds 4 MB.")
          : t("请选择文件或粘贴配置。", "Choose a file or paste a profile."));
        throw new Error("Invalid local input");
      }
      const title = draft.name.trim() || file?.name.replace(/\.(gz|zlib)$/i, "").replace(/\.(ya?ml|txt|json)$/i, "").slice(0, 128)
        || t("本地配置", "Local");
      let payload = content;
      if (file) {
        try {
          setPasting(true);
          payload = await encodedFile(file);
        } catch (error) {
          setLocalError(t("无法读取文件，请重新选择。", "Could not read the file. Choose it again."));
          throw error;
        } finally {
          setPasting(false);
        }
      }
      if (!form.current || form.current.closest("[inert]")) return;
      if (!await run({ action: "importLocalProfile", content: payload, encoded: !!file, name: title })) throw new Error("Import failed");
      setContent("");
      setFile(undefined);
    } else {
      const url = subscriptionUrl(draft.url);
      if (!url) {
        setIssue("invalid");
        link.current?.focus();
        throw new Error("Invalid subscription URL");
      }
      setIssue(undefined);
      if (!await run({ action: "importProfile", url, name: draft.name.trim() })) throw new Error("Import failed");
    }
    setDraft({ name: "", url: "", local: draft.local });
    if (form.current && !form.current.closest("[inert]")) setAdded(true);
  }

  return (
    <section className="page add-profile" data-stagger="">
      <DetailHeader title={t("添加配置", "Add profile")} back={back} />
      <ManualProfile t={t} disabled={disabled} store={async p=>{
        const ok=await run({action:"importLocalProfile",...p,encoded:false})
        if(ok){setDraft({name:"",url:"",local:false});back()}
        return ok
      }}/>
      <form ref={form} className="min-w-0" data-stagger="" noValidate onSubmit={event => event.preventDefault()}>
        <FieldGroup data-stagger="">
          <Choices label={t("配置来源", "Profile source")} value={draft.local ? "local" : "remote"}
            choices={[["remote", t("订阅链接", "Subscription")], ["local", t("文件或粘贴", "File or text")]]}
            disabled={disabled} onChange={source => edit({ local: source === "local" })} />
          {draft.local ? <Field data-invalid={!!localError} data-disabled={disabled}>
            <FieldLabel htmlFor="profile-text">{t("本地配置", "Local profile")}</FieldLabel>
            <input type="file" className="hidden" ref={localFile} onChange={e => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              setFile(selected);
              setLocalError("");
            }} />
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" className="min-w-0 flex-1" disabled={disabled}
                onClick={() => localFile.current?.click()}>
                <Upload data-icon="inline-start" aria-hidden />
                <span className="truncate">{file?.name ?? t("选择文件", "Choose file")}</span>
              </Button>
              {file && <Button type="button" variant="ghost" size="icon" disabled={disabled}
                aria-label={t("移除文件", "Remove file")} onClick={() => { setFile(undefined); setLocalError(""); }}><X /></Button>}
            </div>
            {!file && <Textarea id="profile-text" rows={5} disabled={disabled} value={content} spellCheck={false}
              aria-invalid={!!localError} autoCapitalize="none" autoCorrect="off" autoComplete="off"
              placeholder={t("粘贴 YAML、JSON 或节点链接", "Paste YAML, JSON or proxy links")}
              onChange={e => { setContent(e.currentTarget.value); setLocalError(""); }} />}
            {localError ? <FieldError>{localError}</FieldError> : <FieldDescription>
              {t("支持文本及 gzip、zlib 压缩文件，解压前后均限 4 MiB。", "Text, gzip or zlib. Up to 4 MiB before and after decompression.")}
            </FieldDescription>}
          </Field> : <Field data-invalid={issue === "invalid"} data-disabled={disabled}>
            <FieldLabel htmlFor="profile-url">{t("订阅链接", "Subscription URL")}</FieldLabel>
            <InputGroup>
              <InputGroupInput ref={link} id="profile-url" type="url" inputMode="url" autoComplete="off"
                autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://" dir="ltr"
                value={draft.url} disabled={disabled} aria-invalid={issue === "invalid"} aria-describedby="profile-url-hint"
                onChange={event => edit({ url: event.currentTarget.value })} />
              <InputGroupAddon><Link2 aria-hidden /></InputGroupAddon>
              <InputGroupAddon align="inline-end">
                {draft.url && <InputGroupButton size="icon-sm" disabled={disabled} aria-label={t("清空链接", "Clear link")}
                  onClick={() => { edit({ url: "" }); link.current?.focus(); }}><X aria-hidden /></InputGroupButton>}
                <InputGroupButton size="sm" variant="outline" disabled={disabled} aria-busy={pasting}
                  aria-label={t("粘贴链接", "Paste URL")} onClick={paste}>
                  <ClipboardPaste data-icon="inline-start" aria-hidden />{t("粘贴", "Paste")}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {issue ? <FieldError id="profile-url-hint">
              {issue === "clipboard" ? t("无法读取剪贴板，请长按输入框手动粘贴。", "Clipboard unavailable. Press and hold the field to paste.")
                : issue === "content" ? t("剪贴板中没有有效的 HTTPS 链接。", "No valid HTTPS URL in the clipboard.")
                  : t("请输入有效的 HTTPS 链接。", "Enter a valid HTTPS URL.")}
            </FieldError> : <FieldDescription id="profile-url-hint">
              {t("支持 Clash、Mihomo 配置和节点列表。", "Supports Clash and Mihomo configs and proxy lists.")}
            </FieldDescription>}
          </Field>}
          <Field data-disabled={disabled}>
            <FieldLabel htmlFor="profile-name">{t("配置名称（可选）", "Profile name (optional)")}</FieldLabel>
            <InputGroup>
              <InputGroupInput ref={name} id="profile-name" maxLength={128} autoComplete="off" spellCheck={false}
                placeholder={draft.local ? t("留空使用文件名", "Use the file name") : t("留空沿用原名或订阅域名", "Use default name")} disabled={disabled}
                value={draft.name} onChange={event => edit({ name: event.currentTarget.value })} />
              <InputGroupAddon><Tag aria-hidden /></InputGroupAddon>
              {draft.name && <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-sm" aria-label={t("清空名称", "Clear name")} disabled={disabled}
                  onClick={() => { edit({ name: "" }); name.current?.focus(); }}><X aria-hidden /></InputGroupButton>
              </InputGroupAddon>}
            </InputGroup>
          </Field>
          <SaveActionButton
            size="lg"
            material="tinted"
            type="submit"
            className="w-full justify-center bg-graphite text-white"
            icon={<CloudDownload />}
            onAction={submit}
            pendingLabel={draft.local ? t("正在校验配置", "Checking profile…") : t("正在下载并校验", "Checking profile…")}
            successLabel={t("配置已添加", "Profile added")}
            disabled={pasting || (locked && busy !== "importProfile" && busy !== "importLocalProfile")}
          >
            {t("添加配置", "Add profile")}
          </SaveActionButton>
        </FieldGroup>
      </form>
    </section>
  );
}

import { SourceReader } from "./experience/SourceReader";

export function ProfileSource({ id, back }: { id: string; back: () => void }) {
  const [yaml, setYaml] = useState<string>();
  const [effective, setEffective] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    request<{ yaml: string; merged?:string }>({ action: "profileSource", id })
      .then((value) => { if (!disposed) { setYaml(value.yaml); setEffective(value.merged); } })
      .catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; };
  }, [id]);

  return (
    <section className="page source" data-stagger="">
      <DetailHeader title={t("配置原文", "Profile source")} back={back}>
        {yaml && <SourceReader t={t} source={yaml} effective={effective}/>}
      </DetailHeader>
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
