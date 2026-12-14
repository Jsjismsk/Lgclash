import { Check, CloudDownload, FileCode2, Files, Link2, LoaderCircle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassLens } from "@/components/liquid-glass/glass-lens";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cleanProfileURL, messageOf, type Profile, type ProfileInput } from "@/runtime";
import { formatBytes, formatTimestamp, ViewEmpty, ViewError, ViewGlassField } from "./common";


type ProfilesProps = {
  profiles: Profile[];
  activeId?: string | null;
  supportsAge?: boolean;
  onImport: (input: ProfileInput) => Promise<void>;
  onSelect: (id: string) => Promise<void>;
  onRefresh: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefreshAll?: () => Promise<void>;
};

function subscriptionUsage(value?: string) {
  const info = new URLSearchParams((value ?? "").replace(/;\s*/g, "&"));
  const total = Number(info.get("total"));
  const used = Number(info.get("download")) + Number(info.get("upload"));
  const expiry = Number(info.get("expire"));
  return {
    total: Number.isFinite(total) && total > 0 ? total : 0,
    used: Number.isFinite(used) && used >= 0 ? used : 0,
    expiresAt: Number.isFinite(expiry) && expiry > 0 ? expiry * 1000 : undefined,
  };
}

function readFileAsBase64(file: File): Promise<string> {
  if (file.size > 4 * 1024 * 1024) return Promise.reject(new Error("配置文件大小上限为 4 MiB。"));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const encoded = typeof reader.result === "string" ? reader.result.split(",", 2)[1] : undefined;
      if (encoded) resolve(encoded);
      else reject(new Error("配置文件为空。"));
    };
    reader.onerror = () => reject(new Error("无法读取配置文件。"));
    reader.readAsDataURL(file);
  });
}

function ImportProfile({ onImport, cancel, supportsAge }: {
  onImport: ProfilesProps["onImport"]; cancel: () => void; supportsAge?: boolean;
}) {
  const formId = useId();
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
        await onImport({ name: label, source: url.href, ageSecretKey: key });
      } else {
        const encoding = file && supportsAge ? "base64" : undefined;
        const profileText = file ? await (encoding ? readFileAsBase64(file) : file.text()) : content;
        if (!profileText.trim()) throw new Error("请选择配置文件或粘贴节点列表。");
        await onImport({
          name: label || file?.name.replace(/\.(?:ya?ml|txt|json|age|asc|gz)$/i, ""),
          content: profileText,
          ageSecretKey: key,
          encoding,
        });
      }
      cancel();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="apple-pane">
      <CardHeader>
        <CardTitle>导入配置</CardTitle>
        <CardDescription>添加远程订阅、Clash 配置或节点分享链接。</CardDescription>
      </CardHeader>
      <CardContent>
        <form id={formId} onSubmit={(event) => void submit(event)}>
          <FieldGroup className="gap-4">
            <Tabs value={kind} onValueChange={(value) => {
              setKind(value);
              setError("");
              setInvalidSource(false);
            }}>
              <TabsList aria-label="配置来源" data-glass-host="" className="apple-glass-segments apple-source-tabs">
                <GlassLens value={kind} disabled={pending} />
                <TabsTrigger value="remote" disabled={pending}>
                  {kind === "remote" && <span className="apple-source-highlight" data-glass-highlight="" aria-hidden />}
                  <span className="apple-source-label"><Link2 aria-hidden />订阅链接</span>
                </TabsTrigger>
                <TabsTrigger value="local" disabled={pending}>
                  {kind === "local" && <span className="apple-source-highlight" data-glass-highlight="" aria-hidden />}
                  <span className="apple-source-label"><FileCode2 aria-hidden />文件或粘贴</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="remote">
                <Field data-disabled={pending} data-invalid={invalidSource}>
                  <FieldLabel htmlFor={`${formId}-url`}>订阅地址</FieldLabel>
                  <ViewGlassField>
                    <Input id={`${formId}-url`} type="url" enterKeyHint="next" placeholder="https://"
                      autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending} required
                      aria-invalid={invalidSource} aria-describedby={invalidSource ? `${formId}-url-error` : undefined}
                      value={source} onChange={(event) => {
                        setSource(event.currentTarget.value);
                        setInvalidSource(false);
                      }} />
                  </ViewGlassField>
                  {invalidSource && <FieldError id={`${formId}-url-error`}>请输入有效的 HTTPS 订阅链接。</FieldError>}
                </Field>
              </TabsContent>
              <TabsContent value="local">
                <FieldGroup className="gap-3">
                  <Field data-disabled={pending}>
                    <FieldLabel htmlFor={`${formId}-file`}>配置文件</FieldLabel>
                    <ViewGlassField>
                      <Input id={`${formId}-file`} type="file" accept=".yaml,.yml,.json,.txt,.age,.asc,.gz,application/yaml,text/plain" disabled={pending}
                        onChange={(event) => setFile(event.currentTarget.files?.[0])} />
                    </ViewGlassField>
                    {file && <FieldDescription className="wrap-anywhere">已选择 {file.name}</FieldDescription>}
                  </Field>
                  {!file && <Field data-disabled={pending}>
                    <FieldLabel htmlFor={`${formId}-yaml`}>或粘贴配置</FieldLabel>
                    <ViewGlassField className="apple-glass-field-multiline">
                      <Textarea id={`${formId}-yaml`} className="min-h-28" spellCheck={false} disabled={pending}
                        value={content} onChange={(event) => setContent(event.currentTarget.value)} />
                    </ViewGlassField>
                  </Field>}
                </FieldGroup>
              </TabsContent>
            </Tabs>
            <Field data-disabled={pending}>
              <FieldLabel htmlFor={`${formId}-name`}>名称 <span className="text-muted-foreground">（可选）</span></FieldLabel>
              <ViewGlassField>
                <Input id={`${formId}-name`} value={name} maxLength={100} autoComplete="off" disabled={pending}
                  onChange={(event) => setName(event.currentTarget.value)} />
              </ViewGlassField>
            </Field>
            {supportsAge && (
              <details className="profile-age-options">
                <summary>加密订阅</summary>
                <Field className="mt-3" data-disabled={pending}>
                  <FieldLabel htmlFor={`${formId}-age`}>Age 私钥</FieldLabel>
                  <ViewGlassField>
                    <Input id={`${formId}-age`} type="password" value={ageSecretKey} placeholder="AGE-SECRET-KEY-…"
                      autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={pending}
                      onChange={(event) => setAgeSecretKey(event.currentTarget.value)} />
                  </ViewGlassField>
                  <FieldDescription>远程订阅的私钥保存在本机，用于后续更新。</FieldDescription>
                </Field>
              </details>
            )}
            <ViewError message={error} />
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <GlassButton material="tinted" className="apple-glass-button" disabled={pending} onClick={cancel}>取消</GlassButton>
        <GlassButton type="submit" form={formId} material="tinted" className="apple-glass-button apple-glass-button-primary"
          icon={pending ? <LoaderCircle className="motion-safe:animate-spin" /> : <CloudDownload />} iconPosition="start" disabled={pending}>
          {pending ? "正在导入" : "导入配置"}
        </GlassButton>
      </CardFooter>
    </Card>
  );
}

export function ProfilesView({ profiles, activeId, supportsAge, onImport, onSelect, onRefresh, onDelete, onRefreshAll }: ProfilesProps) {
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<Profile>();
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

  return (
    <section className="apple-view" aria-label="配置管理">
      <div className="apple-view-toolbar">
        <span className="apple-view-count">{profiles.length} 份配置</span>
        <div className="apple-view-actions">
          {onRefreshAll && profiles.some((profile) => profile.source) && <GlassButton type="button" material="tinted"
            className="apple-glass-button" disabled={!!pending || importing}
            aria-label="更新全部订阅" icon={pending === "refresh-all" ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />}
            onClick={() => void run("refresh-all", onRefreshAll)}>全部更新</GlassButton>}
          {!importing && <GlassButton type="button" material="tinted" className="apple-glass-button apple-glass-button-primary"
            disabled={!!pending} icon={<Plus />} onClick={() => { setError(""); setImporting(true); }}>导入配置</GlassButton>}
        </div>
      </div>
      <ViewError message={error} />
      {importing && <ImportProfile onImport={onImport} supportsAge={supportsAge} cancel={() => setImporting(false)} />}
      {!profiles.length && !importing && <ViewEmpty icon={Files} title="还没有配置">
        导入订阅链接、配置文件或节点列表后即可开始连接。
      </ViewEmpty>}
      {!!profiles.length && <div className="apple-profile-grid">
        {profiles.map((profile) => {
          const active = activeId === profile.id;
          const usage = subscriptionUsage(profile.userInfo);
          const expires = formatTimestamp(usage.expiresAt, true);
          const updated = formatTimestamp(profile.updatedAt);
          const locked = !!pending || importing;
          const refreshing = pending === `refresh:${profile.id}` || pending === "refresh-all";
          return (
            <Card size="sm" className="apple-pane apple-profile-card" data-active={active} key={profile.id}>
              <CardHeader>
                <div className="apple-profile-heading">
                  <span className="apple-view-icon">{profile.source ? <Link2 aria-hidden /> : <FileCode2 aria-hidden />}</span>
                  {active && <Badge variant="secondary"><Check data-icon="inline-start" />使用中</Badge>}
                </div>
                <CardTitle className="wrap-anywhere">{profile.name}</CardTitle>
                <CardDescription>{profile.source ? "远程订阅" : "本地配置"}</CardDescription>
              </CardHeader>
              <CardContent className="apple-profile-meta">
                {updated && <div><span>更新于</span> <span>{updated}</span></div>}
                {expires && <div><span>到期于</span> <span>{expires}</span></div>}
                {usage.total > 0 && <div className="apple-profile-usage">
                  <div><span>已用流量</span><span>{formatBytes(usage.used)} / {formatBytes(usage.total)}</span></div>
                  <progress aria-label="已用流量" value={Math.min(usage.used, usage.total)} max={usage.total} />
                </div>}
              </CardContent>
              <CardFooter className="apple-profile-actions">
                {!active && <Button variant="secondary" size="sm" className="apple-row-action" disabled={locked}
                  onClick={() => void run(`select:${profile.id}`, () => onSelect(profile.id))}>
                  {pending === `select:${profile.id}` && <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" />}
                  使用配置
                </Button>}
                <div className="apple-view-actions">
                  {profile.source && <Button variant="ghost" size="icon" className="apple-row-action" aria-label={`更新 ${profile.name}`} disabled={locked}
                    onClick={() => void run(`refresh:${profile.id}`, () => onRefresh(profile.id))}>
                    {refreshing ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />}
                  </Button>}
                  <Button variant="ghost" size="icon" className="apple-row-action" aria-label={`删除 ${profile.name}`} disabled={locked}
                    onClick={() => setRemoving(profile)}><Trash2 /></Button>
                </div>
              </CardFooter>
            </Card>
          );
        })}
      </div>}
      <GlassDialog alert open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(undefined); }}>
        <GlassDialogContent>
          <GlassDialogTitle>删除这份配置？</GlassDialogTitle>
          <GlassDialogDescription className="wrap-anywhere">「{removing?.name}」将从本机移除。</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose variant="solid" onClick={() => {
              if (removing) void run(`delete:${removing.id}`, () => onDelete(removing.id));
            }}>删除配置</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
