import { translateCurrent, useI18n } from "@/i18n";
import { subscriptionUsage } from "@/subscription";
import { Check, CloudDownload, Eye, FileCode2, Files, Link2, LoaderCircle, Pencil, Pin, PinOff, Plus, RefreshCw, SearchX, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
import { useVisualEffects } from "@/effects/library/preferences";
import { ReflectiveSurface } from "@/effects/library/reflective/ReflectiveSurface";
import { AnimatedTitle, MicroEffect } from "@/effects/library/text-micro";
import SloshGauge from "@/effects/library/text-micro/upstream/SloshGauge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { libraryFilters, listProfiles, type LibraryFilter } from "../../../../src/profileLibrary";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ManualProfile } from "../../../../src/experience/ManualProfile";
import {RuntimeProfile, type LiveSession} from "../../../../src/experience/RuntimeProfile";
import {SubscriptionEditor} from "../../../../src/experience/SubscriptionEditor";
import { HealthBoard } from "../../../../src/experience/HealthBoard";
import type { ProfileOverrides } from "@/profileOverrides";
import { runtime, cleanProfileURL, messageOf, type Profile, type ProfileInput } from "@/runtime";
import { ProfileWorkbench, type ProfileWorkbenchPage } from "./ProfileWorkbench";
import { formatBytes, formatTimestamp, ViewEmpty, ViewError, ViewGlassField, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";


type ProfilesProps = {
  profiles: Profile[];
  activeId?: string | null;
  supportsAge?: boolean;
  controlColor?: string;
  onImport: (input: ProfileInput, button: Element | null, close: () => void) => Promise<void>;
  onSelect: (id: string) => Promise<void>;
  onOrganize: (id: string, edit: { name?: string; pinned?: boolean }) => Promise<void>;
  session?: LiveSession;
  onChangeLink: (id:string,value:string)=>Promise<void>;
  onRefresh: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefreshAll?: () => Promise<void>;
  onSaveOverrides?: (id: string, overrides: ProfileOverrides) => Promise<void>;
  onPreviewOverrides?: (id: string, overrides: ProfileOverrides) => Promise<string>;
};

function readFileAsBase64(file: File): Promise<string> {
  if (file.size > 4 * 1024 * 1024) return Promise.reject(new Error(translateCurrent("配置文件大小上限为 4 MiB。", "Profile files must be 4 MiB or smaller.")));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const encoded = typeof reader.result === "string" ? reader.result.split(",", 2)[1] : undefined;
      if (encoded) resolve(encoded);
      else reject(new Error(translateCurrent("配置文件为空。", "The profile file is empty.")));
    };
    reader.onerror = () => reject(new Error(translateCurrent("无法读取配置文件。", "Could not read the profile file.")));
    reader.readAsDataURL(file);
  });
}

function ImportProfile({ onImport, cancel, supportsAge }: {
  onImport: ProfilesProps["onImport"]; cancel: () => void; supportsAge?: boolean;
}) {
  const { t } = useI18n();
  const formId = useId();
  const submitButton = useRef<HTMLButtonElement>(null);
  const [kind, setKind] = useState("remote");
  const [source, setSource] = useState("");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [ageSecretKey, setAgeSecretKey] = useState("");
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [invalidSource, setInvalidSource] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInvalidSource(false);
    const label = name.trim() || undefined;
    const key = ageSecretKey.trim() || undefined;
    let url: URL | undefined;
    if (kind === "remote") {
      try {
        url = cleanProfileURL(source);
      } catch {
        setInvalidSource(true);
        return;
      }
    }
    setPending(true);
    try {
      if (url) {
        await onImport({ name: label, source: url.href, ageSecretKey: key }, submitButton.current, cancel);
      } else {
        const encoding = file && supportsAge ? "base64" : undefined;
        const profileText = file ? await (encoding ? readFileAsBase64(file) : file.text()) : content;
        if (!profileText.trim()) throw new Error(t("请选择配置文件或粘贴节点列表。", "Choose a profile file or paste a node list."));
        await onImport({
          name: label || file?.name.replace(/\.(?:ya?ml|txt|json|age|asc|gz|zlib)$/i, ""),
          content: profileText,
          ageSecretKey: key,
          encoding,
        }, submitButton.current, cancel);
      }
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="apple-pane">
      <CardHeader>
        <CardTitle>{t("导入配置", "Import profile")}</CardTitle>
        <CardDescription>{t("添加远程订阅、Clash 配置或节点分享链接。", "Add a remote subscription, a Clash profile, or node share links.")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ManualProfile t={t} disabled={pending} store={async (profile,button)=>{
          await onImport(profile,button,cancel)
          return true
        }}/>
        <form id={formId} onSubmit={(event) => void submit(event)}>
          <FieldGroup className="gap-4">
            <Tabs value={kind} onValueChange={(value) => {
              setKind(value);
              setError("");
              setInvalidSource(false);
            }}>
              <TabsList aria-label={t("配置来源", "Profile source")} data-glass-host="" className="apple-glass-segments apple-source-tabs">
                <GlassLens value={kind} disabled={pending} />
                <TabsTrigger value="remote" disabled={pending}>
                  {kind === "remote" && <span className="apple-source-highlight" data-glass-highlight="" aria-hidden />}
                  <span className="apple-source-label"><Link2 aria-hidden />{t("订阅链接", "Subscription link")}</span>
                </TabsTrigger>
                <TabsTrigger value="local" disabled={pending}>
                  {kind === "local" && <span className="apple-source-highlight" data-glass-highlight="" aria-hidden />}
                  <span className="apple-source-label"><FileCode2 aria-hidden />{t("文件或粘贴", "File or text")}</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="remote">
                <Field data-disabled={pending} data-invalid={invalidSource}>
                  <FieldLabel htmlFor={`${formId}-url`}>{t("订阅地址", "Subscription URL")}</FieldLabel>
                  <ViewGlassField>
                    <Input id={`${formId}-url`} type="url" enterKeyHint="next" placeholder="https://"
                      autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending} required
                      aria-invalid={invalidSource} aria-describedby={invalidSource ? `${formId}-url-error` : undefined}
                      value={source} onChange={(event) => {
                        setSource(event.currentTarget.value);
                        setInvalidSource(false);
                      }} />
                  </ViewGlassField>
                  {invalidSource && <FieldError id={`${formId}-url-error`}>{t("请输入有效的 HTTPS 订阅链接。", "Enter a valid HTTPS subscription URL.")}</FieldError>}
                </Field>
              </TabsContent>
              <TabsContent value="local">
                <FieldGroup className="gap-3">
                  <Field data-disabled={pending}>
                    <FieldLabel htmlFor={`${formId}-file`}>{t("配置文件", "Profile file")}</FieldLabel>
                    <ViewGlassField>
                      <Input id={`${formId}-file`} type="file" accept=".yaml,.yml,.json,.txt,.age,.asc,.gz,.zlib,application/yaml,text/plain" disabled={pending}
                        onChange={(event) => setFile(event.currentTarget.files?.[0])} />
                    </ViewGlassField>
                    {file && <FieldDescription className="wrap-anywhere">{t(`已选择 ${file.name}`, `Selected ${file.name}`)}</FieldDescription>}
                  </Field>
                  {!file && <Field data-disabled={pending}>
                    <FieldLabel htmlFor={`${formId}-yaml`}>{t("或粘贴配置", "Or paste a profile")}</FieldLabel>
                    <ViewGlassField className="apple-glass-field-multiline">
                      <Textarea id={`${formId}-yaml`} className="min-h-28" spellCheck={false} disabled={pending}
                        value={content} onChange={(event) => setContent(event.currentTarget.value)} />
                    </ViewGlassField>
                  </Field>}
                </FieldGroup>
              </TabsContent>
            </Tabs>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor={`${formId}-name`}>{t("名称", "Name")} <span className="text-muted-foreground">{t("（可选）", "(optional)")}</span></FieldLabel>
              <ViewGlassField>
                <Input id={`${formId}-name`} value={name} maxLength={100} autoComplete="off" disabled={pending}
                  onChange={(event) => setName(event.currentTarget.value)} />
              </ViewGlassField>
            </Field>
            {supportsAge && (
              <details className="profile-age-options">
                <summary>{t("加密订阅", "Encrypted subscription")}</summary>
                <Field className="mt-3" data-disabled={pending}>
                  <FieldLabel htmlFor={`${formId}-age`}>{t("Age 私钥", "Age private key")}</FieldLabel>
                  <ViewGlassField>
                    <Input id={`${formId}-age`} type="password" value={ageSecretKey} placeholder="AGE-SECRET-KEY-…"
                      autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending}
                      onChange={(event) => setAgeSecretKey(event.currentTarget.value)} />
                  </ViewGlassField>
                  <FieldDescription>{t("远程订阅的私钥保存在本机，用于后续更新。", "Your private key is stored on this Mac for future subscription updates.")}</FieldDescription>
                </Field>
              </details>
            )}
            <ViewError message={error} />
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <GlassButton material="tinted" className="apple-glass-button" disabled={pending} onClick={cancel}>{t("取消", "Cancel")}</GlassButton>
        <GlassButton ref={submitButton} type="submit" form={formId} aria-busy={pending} material="tinted" className="apple-glass-button apple-glass-button-primary"
          icon={pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <CloudDownload />} iconPosition="start" disabled={pending}>
          {pending ? t("正在导入", "Importing") : t("导入配置", "Import profile")}
        </GlassButton>
      </CardFooter>
    </Card>
  );
}

export function ProfilesView({
  profiles, activeId, supportsAge, controlColor, onImport, onSelect, onOrganize, onChangeLink, session, onRefresh, onDelete, onRefreshAll, onSaveOverrides, onPreviewOverrides,
}: ProfilesProps) {
  const { t, language } = useI18n();
  const { colors } = useVisualEffects();
  const [importing, setImporting] = useState(false);
  const [workbench, setWorkbench] = useState<{ id: string; page: ProfileWorkbenchPage }>();
  const openedProfile = profiles.find((profile) => profile.id === workbench?.id);
  const [removing, setRemoving] = useState<Profile>();
  const [editingLink,setEditingLink]=useState<string>();
  const remote=profiles.find(p=>p.id===editingLink&&p.source);
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [now, setNow] = useState(Date.now);
  const labels = libraryFilters(t);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const summaries = useMemo(() => profiles.map(profile => {
    const usage = subscriptionUsage(profile.userInfo);
    return {
      profile, usage, name: profile.name, updatedAt: profile.updatedAt, pinned: profile.pinned,
      local: !profile.source, overridden: profile.overrides?.enabled, expiresAt: usage.expiresAt,
      remainingPercent: usage.total > 0 ? Math.max(0, usage.total - usage.used) / usage.total * 100 : undefined,
    };
  }), [profiles]);
  const { visible, attention } = listProfiles(summaries, filter, query, now, t);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");

  async function run(key: string, action: () => Promise<void>) {
    if (pending) return;
    setPending(key);
    setError("");
    try {
      await action();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending("");
    }
  }

  if (workbench && openedProfile) {
    const { id, page } = workbench;
    return (
      <ProfileWorkbench key={id} profile={openedProfile} initialPage={page} controlColor={controlColor}
        onBack={() => setWorkbench(undefined)}
        onSave={onSaveOverrides ? (overrides) => onSaveOverrides(id, overrides) : undefined}
        onPreview={onPreviewOverrides ? (overrides) => onPreviewOverrides(id, overrides) : undefined} />
    );
  }

  return (
    <section className="apple-view" aria-label={t("配置管理", "Profile management")}>
      <div className="apple-view-toolbar">
        <span className="apple-view-count">{t(`${profiles.length} 份配置`, `${profiles.length} ${profiles.length === 1 ? "profile" : "profiles"}`)}</span>
        <div className="apple-view-actions">
          {session&&!importing&&<RuntimeProfile t={t} session={session} load={runtime.runtimeProfile}/>}
          {!importing&&<HealthBoard t={t}
            items={summaries.map(({profile,...metadata})=>({...metadata,id:profile.id}))}
            locate={item=>{setFilter("all");setQuery(item.name)}}
            refresh={async id=>{await onRefresh(id);return true}}/>}
          {onRefreshAll && profiles.some((profile) => profile.source) && <GlassButton type="button" material="tinted"
            className="apple-glass-button" disabled={!!pending || importing}
            aria-label={t("更新全部订阅", "Update all subscriptions")} icon={pending === "refresh-all" ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />}
            onClick={() => void run("refresh-all", onRefreshAll)}>{t("全部更新", "Update all")}</GlassButton>}
          {!importing && <ViewEffect effect="glare-hover" className="apple-view-action-effect">
            <GlassButton type="button" material="tinted" className="apple-glass-button apple-glass-button-primary"
              disabled={!!pending} icon={<Plus />} onClick={() => { setError(""); setImporting(true); }}>{t("导入配置", "Import profile")}</GlassButton>
          </ViewEffect>}
        </div>
      </div>
      <ViewError message={error} />
      {importing && <ImportProfile onImport={async (input, button, close) => {
        await onImport(input, button, close);
        setQuery("");
        setFilter("all");
      }} supportsAge={supportsAge} cancel={() => setImporting(false)} />}
      {(profiles.length > 1 || query || filter !== "all") && (
        <div className="apple-profile-filters">
          <ViewSearch query={query} setQuery={setQuery} label={t("搜索配置名称", "Find profiles")} />
          <Select value={filter} onValueChange={next => setFilter(next as LibraryFilter)}>
            <SelectTrigger aria-label={t("筛选配置", "Filter profiles")}><SelectValue /></SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectGroup>{Object.entries(labels).map(([key, label]) =>
                <SelectItem key={key} value={key}>{label}{key === "attention" ? ` (${attention})` : ""}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
      {!profiles.length && !importing && <ViewEffect effect="spotlight-card">
        <ViewEmpty icon={Files} title={t("还没有配置", "No profiles yet")}>
          {t("导入订阅链接、配置文件或节点列表后即可开始连接。", "Import a subscription link, profile file, or node list to get started.")}
        </ViewEmpty>
      </ViewEffect>}
      {profiles.length > 0 && !visible.length && <ViewEmpty icon={SearchX} title={t("没有匹配的配置", "No matching profiles")}>
        <Button variant="outline" onClick={() => { setFilter("all"); setQuery(""); }}>{t("显示全部", "Show all")}</Button>
      </ViewEmpty>}
      {visible.length > 0 && (
        <div className="apple-profile-grid">
          {visible.map(({ item: { profile, usage }, notice }) => {
            const active = activeId === profile.id;
            const expires = formatTimestamp(usage.expiresAt, true, language);
            const updated = formatTimestamp(profile.updatedAt, false, language);
            const locked = !!pending || importing;
            const refreshing = !!profile.source && (pending === `refresh:${profile.id}` || pending === "refresh-all");
            const sourceLabel = profile.source ? t("远程订阅", "Remote subscription") : t("本地配置", "Local profile");
            const primaryName = active ? t("使用中", "Active") : t("正在更新", "Updating");
            const pinLabel = profile.pinned ? t("取消置顶", "Unpin") : t("置顶", "Pin");

            return (
              <article className="reflective-profile-tile" data-active={active} aria-label={profile.name} key={profile.id}>
                <ReflectiveSurface>
                  <header className="reflective-profile-head">
                    <span className="reflective-profile-icon">{profile.source ? <Link2 aria-hidden /> : <FileCode2 aria-hidden />}</span>
                    <div className="apple-view-actions">
                      <Button variant="ghost" size="icon-sm" className="apple-row-action" disabled={locked}
                        title={pinLabel} aria-pressed={!!profile.pinned} aria-label={`${pinLabel} ${profile.name}`}
                        onClick={() => void run(`pin:${profile.id}`, () => onOrganize(profile.id, { pinned: !profile.pinned }))}>
                        {profile.pinned ? <PinOff /> : <Pin />}
                      </Button>
                      {profile.overrides?.enabled && <Badge variant="outline">{t("已覆写", "Overrides")}</Badge>}
                      {(active || refreshing) && (
                        <MicroEffect effect="status-mark" status={refreshing ? "running" : "done"} className="reflective-profile-status">
                          <Badge variant={active ? "secondary" : "outline"}>{primaryName}</Badge>
                        </MicroEffect>
                      )}
                    </div>
                  </header>

                  <div>
                    {renaming?.id === profile.id ?
                      <form className="apple-profile-name-edit" onSubmit={event => {
                        event.preventDefault();
                        void run(`name:${profile.id}`, async () => {
                          await onOrganize(profile.id, { name: renaming.name });
                          setRenaming(undefined);
                        });
                      }}>
                        <Input aria-label={t("配置名称", "Profile name")} autoFocus maxLength={128} value={renaming.name}
                          disabled={locked} autoComplete="off" spellCheck={false}
                          onChange={event => setRenaming({ id: profile.id, name: event.target.value })}
                          onKeyDown={event => { if (event.key === "Escape") setRenaming(undefined); }} />
                        <Button aria-label={t("保存名称", "Save name")} type="submit" variant="secondary" size="icon-sm"
                          disabled={locked || !renaming.name.trim()}><Check /></Button>
                        <Button aria-label={t("取消", "Cancel")} type="button" variant="ghost" size="icon-sm" disabled={locked}
                          onClick={() => setRenaming(undefined)}><X /></Button>
                      </form>
                      : <div className="apple-profile-name-edit">
                        <h2 className="reflective-profile-name">
                          <AnimatedTitle text={profile.name} effect="shiny-text" colors={colors} />
                        </h2>
                        <Button variant="ghost" size="icon-sm" disabled={locked} className="apple-row-action"
                          title={t("重命名", "Rename")} aria-label={`${t("重命名", "Rename")} ${profile.name}`}
                          onClick={() => setRenaming({ id: profile.id, name: profile.name })}><Pencil /></Button>
                      </div>}
                    <p className="reflective-profile-source">{sourceLabel}</p>
                    {notice && <p className="apple-profile-alert">{notice}</p>}
                  </div>

                  {(updated || expires) && (
                    <div className="reflective-profile-meta">
                      {updated && <div><span>{t("更新于", "Updated")}</span><time dateTime={new Date(profile.updatedAt).toISOString()}>{updated}</time></div>}
                      {expires && usage.expiresAt && <div><span>{t("到期于", "Expires")}</span><time dateTime={new Date(usage.expiresAt).toISOString()}>{expires}</time></div>}
                    </div>
                  )}

                  {usage.total > 0 && (
                    <div className="reflective-profile-usage">
                      <SloshGauge ariaLabel={t("已用流量百分比", "Data used percentage")}
                        value={Math.min(100, 100 * usage.used / usage.total)} width={14} height={22} radius={5}
                        ticks={0} showValue={false} glassColor="var(--glass-control)" liquidColor="var(--primary)" />
                      <div className="reflective-profile-meta">
                        <div className="reflective-profile-usage-copy">
                          <span>{t("已用流量", "Data used")}</span>
                          <span>{formatBytes(usage.used, language)} / {formatBytes(usage.total, language)}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="reflective-profile-actions">
                    <footer className="apple-profile-actions">
                      {!active && <Button variant="secondary" size="sm" className="apple-row-action reflective-use-profile" disabled={locked}
                        onClick={() => void run(`select:${profile.id}`, () => onSelect(profile.id))}>
                        {pending === `select:${profile.id}` && <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" />}
                        {t("使用配置", "Use profile")}
                      </Button>}
                      <div className="apple-view-actions">
                        <Button variant="ghost" size="icon" className="apple-row-action" disabled={locked}
                          aria-label={t(`查看配置 ${profile.name}`, `View configuration for ${profile.name}`)}
                          title={t("查看配置", "View configuration")}
                          onClick={() => setWorkbench({ id: profile.id, page: "source" })}><Eye /></Button>
                        {onSaveOverrides && <Button variant="ghost" size="icon" className="apple-row-action" disabled={locked}
                          aria-label={t(`配置覆写 ${profile.name}`, `Edit overrides for ${profile.name}`)}
                          title={t("配置覆写", "Edit overrides")}
                          onClick={() => setWorkbench({ id: profile.id, page: "overrides" })}><SlidersHorizontal /></Button>}
                        {profile.source&&<Button variant="ghost" size="icon" className="apple-row-action" disabled={locked}
                          title={t("编辑订阅链接","Edit subscription URL")} aria-label={t("编辑订阅链接 ","Edit subscription URL ")+profile.name}
                          onClick={()=>setEditingLink(profile.id)}><Link2/></Button>}
                        {profile.source && <Button variant="ghost" size="icon" className="apple-row-action" aria-label={t(`更新 ${profile.name}`, `Update ${profile.name}`)} disabled={locked}
                          onClick={() => void run(`refresh:${profile.id}`, () => onRefresh(profile.id))}>
                          {refreshing ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />}
                        </Button>}
                        <Button variant="ghost" size="icon" className="apple-row-action" aria-label={t(`删除 ${profile.name}`, `Delete ${profile.name}`)} disabled={locked}
                          onClick={() => setRemoving(profile)}><Trash2 /></Button>
                      </div>
                    </footer>
                  </div>
                </ReflectiveSurface>
              </article>
            );
          })}
        </div>
      )}
      {remote?.source&&<SubscriptionEditor key={remote.id} name={remote.name} t={t}
        active={!!session?.running&&remote.id===activeId} load={async()=>remote.source!}
        save={async value=>{await onChangeLink(remote.id,value);return true}} close={()=>setEditingLink(undefined)}/>}
      <GlassDialog alert open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(undefined); }}>
        <GlassDialogContent>
          <GlassDialogTitle>{t("删除这份配置？", "Delete this profile?")}</GlassDialogTitle>
          <GlassDialogDescription className="wrap-anywhere">{t(`「${removing?.name}」将从本机移除。`, `“${removing?.name}” will be removed from this Mac.`)}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={() => {
              if (removing) void run(`delete:${removing.id}`, () => onDelete(removing.id));
            }}>{t("删除配置", "Delete profile")}</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
