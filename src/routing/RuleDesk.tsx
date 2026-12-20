import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { ArrowLeft, ArrowRight, CircleCheck, ListFilter, LoaderCircle, RefreshCw, Route, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Pick } from "./RoutingEditor"
import type { Translate } from "./model"
import "./rules.css"

type Query = <T>(query: object) => Promise<T>
type Rule = { index:number; payload:string; target:string; type:string; hits:number; misses:number; last:number; providers?:string[] }
type Source = { name:string; remote:boolean; count:number; behavior:string; references:number }
type Page = { total:number; used:number; hits:number; live:boolean; matched:number; sources:Source[]; items:Rule[] }
type Decision = {
  rule?:Rule; path:string[]; host:string; ip?:string; network:string; port:number; mode:string
  missingIP:boolean; missingProcess:boolean; dynamic:boolean; checked:number; skippedUDP:number
}
type Inputs = { host:string; network:"tcp"|"udp"; port:string; process:string; ip:string }
type Shared = { t:Translate; call:Query }
type Panel = "rules" | "probe" | "sets"
const baseInputs:Inputs={host:"",network:"tcp",port:"443",ip:"",process:""}
const pageSize=64

function RuleProbe({t,call,show}:Shared & {show:(number:number)=>void}) {
  const [inputs,set]=useState(baseInputs)
  const [advanced,expand]=useState(false)
  const [pending,start]=useState(false)
  const [failed,fail]=useState(false)
  const [decision,result]=useState<Decision>()
  const [recent,remember]=useState<Inputs[]>([])
  const id=useId()
  function update(edit:Partial<Inputs>){
    set(previous=>({...previous,...edit}));result(undefined);fail(false)
  }
  async function submit(event:FormEvent){
    event.preventDefault()
    if(pending || !inputs.host.trim())return
    start(true);fail(false)
    try{
      const answer=await call<Decision>({operation:"trace",...inputs,port:Number(inputs.port)})
      result(answer)
      // Keep only the normalized host, never a pasted URL's query or path.
      const clean:Inputs={...inputs,host:answer.host||answer.ip||"",port:String(answer.port),ip:answer.host ? answer.ip||"" : ""}
      set(clean)
      remember(prev=>[clean,...prev.filter(entry=>JSON.stringify(entry)!==JSON.stringify(clean))].slice(0,5))
    }catch{fail(true);result(undefined)}
    finally{start(false)}
  }
  return <form className="rule-probe" onSubmit={submit}>
    <div className="probe-form">
    <FieldDescription>{t("按规则模式试算，不向目标发包，不主动解析域名，也不改变命中计数。","Test rule mode without contacting the destination, performing DNS or changing counters.")}</FieldDescription>
    <Field>
      <FieldLabel htmlFor={id}>{t("域名、IP 或网址","Domain, IP or URL")}</FieldLabel>
      <Input id={id} placeholder="example.org" value={inputs.host} autoCapitalize="none" autoComplete="off" spellCheck={false}
        onChange={e=>update({host:e.target.value})} maxLength={2048} disabled={pending}/>
    </Field>
    <div className="route-columns">
      <Field><FieldLabel>{t("协议","Protocol")}</FieldLabel>
        <Pick label={t("协议","Protocol")} options={[["tcp","TCP"],["udp","UDP"]]} value={inputs.network}
          set={network=>{if(!pending)update({network:network==="udp"?"udp":"tcp"})}}/></Field>
      <Field><FieldLabel htmlFor={id+"-port"}>{t("端口","Port")}</FieldLabel>
        <Input id={id+"-port"} type="number" min={1} max={65535} inputMode="numeric" required value={inputs.port} disabled={pending}
          onChange={e=>update({port:e.target.value})}/></Field>
    </div>
    <details open={advanced} onToggle={e=>expand(e.currentTarget.open)}>
      <summary>{t("补充 IP 与进程","IP and process hints")}</summary>
      <div className="route-stack">
        <Field><FieldLabel htmlFor={id+"-ip"}>{t("域名对应的 IP","Resolved IP for domain")}</FieldLabel>
          <Input id={id+"-ip"} maxLength={64} autoComplete="off" placeholder="2001:db8::1" value={inputs.ip} disabled={pending} onChange={e=>update({ip:e.target.value})}/></Field>
        <Field><FieldLabel htmlFor={id+"-process"}>{t("应用包名或进程路径","App package or process path")}</FieldLabel>
          <Input id={id+"-process"} maxLength={256} autoComplete="off" autoCapitalize="none" placeholder="org.example.app" value={inputs.process} disabled={pending} onChange={e=>update({process:e.target.value})}/></Field>
      </div>
    </details>
    <Button disabled={pending || !inputs.host.trim()} type="submit">
      {pending?<LoaderCircle data-icon="inline-start" className="animate-spin"/>:<Route data-icon="inline-start"/>}
      {t("试算分流","Test routing")}
    </Button>
    {failed && <p className="route-error" role="alert">{t("请检查连接和输入，IP 目标无需再填解析地址。","Check the connection and target. Only supply a resolved IP for a domain.")}</p>}
    </div>
    <div className="probe-results">
    {!decision && !recent.length && <div className="rule-examples">
      <small>{t("试填示例","Examples")}</small>
      {["example.org","[2001:db8::1]:443","192.0.2.1:53"].map(host=><Button key={host} type="button" variant="outline"
        disabled={pending} onClick={()=>{update({...baseInputs,host,network:host.endsWith(":53")?"udp":"tcp",port:host.endsWith(":53")?"53":"443"})}}>{host}</Button>)}
    </div>}
    {decision && <div className="rule-answer" role="status">
      <small>{decision.network.toUpperCase()} · {decision.host||decision.ip} · {decision.port} {decision.host && decision.ip && " · "+decision.ip}</small>
      <strong>{decision.path.join(" → ")}</strong>
      <span>{t("已检查 "+decision.checked+" 条规则","Checked "+decision.checked+" rules")}</span>
      {decision.rule ? <Button type="button" variant="outline" onClick={()=>show(decision.rule!.index)}>
        <span className="truncate">#{decision.rule.index} · {decision.rule.type} {decision.rule.payload}</span>
        <ArrowRight data-icon="inline-end"/></Button>:<p>{t("没有命中，按默认直连处理。","No match. Default direct routing applies.")}</p>}
      {decision.mode!=="rule"&& <p>{decision.mode==="global"?t("当前为全局模式，实际流量走 GLOBAL。","Currently in Global mode, actual traffic uses GLOBAL."):
        t("当前为直连模式，实际流量直连。","Currently in Direct mode, actual traffic goes directly.")}</p>}
      {decision.missingIP && <p>{t("有规则需要 IP。补充解析结果后重试，匹配可能不同。","An earlier rule needs an IP. Supply the address and retry.")}</p>}
      {decision.missingProcess && <p>{t("部分规则依赖进程信息。","Some rules require process information.")}</p>}
      {decision.dynamic && <p>{t("动态策略在实际连接时才决定最终出口。","The final hop is selected at connection time.")}</p>}
      {!!decision.skippedUDP && <p>{t("已跳过不支持 UDP 的策略。","Skipped policies without UDP support.")}</p>}
      <small>{t("按所填条件预估。来源地址、嗅探或子规则重匹配可能改变实际结果。","Source address, sniffing or rematching may affect a live connection.")}</small>
    </div>}
    {recent.length>0 && <div className="rule-history">
      <div className="route-line"><small>{t("本页最近试算","Recent in this view")}</small>
        <Button size="sm" variant="ghost" type="button" onClick={()=>remember([])}>{t("清空","Clear")}</Button></div>
      {recent.map((entry,i)=><Button type="button" variant="ghost" key={i} disabled={pending} onClick={()=>{update(entry);expand(Boolean(entry.ip||entry.process))}}>
        <span className="truncate">{entry.host}</span><small>{entry.network.toUpperCase()} · {entry.port}</small>
      </Button>)}
    </div>}
    </div>
  </form>
}

function Providers({sets,live,call,t,show,refresh}:Shared & {
  sets:Source[]; live:boolean; show:(name:string)=>void; refresh:()=>void
}) {
  const [query,setQuery]=useState("")
  const [busy,setBusy]=useState("")
  const [report,setReport]=useState<Map<string,boolean>>(new Map())
  const [limit,more]=useState(32)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const filtered=sets.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()))
  const remote=filtered.filter(p=>p.remote)
  async function load(list:Source[]){
    if(busy || !live)return
    for(const item of list) {
      if(!mounted.current)break
      setBusy(item.name)
      let ok=false
      try {await call({operation:"refresh",provider:item.name}); ok=true} catch { /* report per source */ }
      if(mounted.current)setReport(prev=>new Map(prev).set(item.name,ok))
    }
    if(mounted.current){setBusy("");refresh()}
  }
  return <div className="rule-sources">
    <div className="route-line">
      <Input type="search" aria-label={t("筛选规则集","Find sets")} placeholder={t("筛选规则集","Find sets")} value={query}
        onChange={e=>{setQuery(e.target.value);more(32)}}/>
      {live && <Button type="button" variant="outline" disabled={!remote.length||!!busy} onClick={()=>void load(remote)}>
        {t("更新远程","Refresh remote")} · {remote.length}</Button>}
    </div>
    {live && remote.length>0 && <FieldDescription>{t("仅更新筛选到的远程规则集，沿用各自的下载策略。","Only matching remote sets refresh, using their configured routes.")}</FieldDescription>}
    {!filtered.length && <p className="desk-empty">{t("没有匹配的规则集","No matching sets")}</p>}
    {filtered.slice(0,limit).map(item=><div key={item.name} className="set-card">
      <div><strong>{item.name}</strong><small>{item.remote?"HTTP":t("内联","Inline")} · {item.behavior} · {item.remote&&!live?"—":t(item.count+" 条",item.count+" entries")}</small>
        {report.get(item.name)===false && <small role="alert">{t("更新失败，请重试","Update failed, retry")}</small>}
      </div>
      <Button variant="outline" size="sm" type="button" onClick={()=>show(item.name)}>{t("引用","Rules")} · {item.references}</Button>
      {live && item.remote && <Button type="button" variant="ghost" disabled={!!busy} size="icon-sm"
        aria-label={t("更新 ","Update ")+item.name} onClick={()=>void load([item])}>
        {report.get(item.name)&&busy!==item.name?<CircleCheck/>:<RefreshCw className={busy===item.name?"animate-spin":""}/>}</Button>}
    </div>)}
    {limit<filtered.length && <Button variant="outline" type="button" onClick={()=>more(limit+32)}>{t("加载后续规则集","Show more sets")}</Button>}
  </div>
}

export function RuleDesk({ t, call, running }: Shared & {running:boolean}) {
  const [view,change]=useState<Panel>("rules")
  const [page,setPage]=useState<Page>()
  const [search,setSearch]=useState("")
  const [filter,setFilter]=useState("all")
  const [order,setOrder]=useState("original")
  const [provider,setProvider]=useState("")
  const [offset,setOffset]=useState(0)
  const [retry,reload]=useState(0)
  const [loading,setLoading]=useState(true)
  const [failure,setFailure]=useState(false)
  const start=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    function focus() {
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return
      const field=start.current?.querySelector<HTMLInputElement>(view==="probe"?".rule-probe input":'input[type="search"]')
      field?.focus();field?.select()
    }
    window.addEventListener("lgclash:find",focus)
    return ()=>window.removeEventListener("lgclash:find",focus)
  },[view])
  useEffect(()=>{
    let current=true
    setLoading(true);setFailure(false)
    const timer=setTimeout(()=>{
      call<Page>({operation:"page",search,filter,provider,order,offset}).then(data=>{
        if (!current) return
        if (offset && offset>=data.matched) setOffset(0)
        else setPage(data)
      }).catch(()=>{if(current)setFailure(true)}).finally(()=>{if(current)setLoading(false)})
    },search?190:0)
    return ()=>{current=false;clearTimeout(timer)}
  },[call,search,filter,order,provider,offset,retry])
  function reset(keyword="",source="") {
    setOffset(0);setProvider(source);setSearch(keyword);setFilter("all");setOrder("original");change("rules")
  }
  function turn(to:number) {
    setOffset(to)
    start.current?.scrollIntoView({block:"start"})
  }
  const count=page?.matched??0
  const paging=<div className="desk-pages">
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t("上一页","Previous page")} disabled={!offset||loading} onClick={()=>turn(Math.max(0,offset-pageSize))}><ArrowLeft/></Button>
    <span>{count?offset+1:0}–{Math.min(offset+pageSize,count)} / {count}</span>
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t("下一页","Next page")} disabled={loading||offset+pageSize>=count} onClick={()=>turn(offset+pageSize)}><ArrowRight/></Button>
  </div>
  return <div className="rule-desk" ref={start}>
    <div className="desk-summary">
      <div><small>{t("规则总数","Rules")}</small><strong>{page?.total??"—"}</strong></div>
      <div><small>{t("命中过的规则","Used")}</small><strong>{page?.live?page.used:"—"}</strong></div>
      <div><small>{t("总命中次数","Hits")}</small><strong>{page?.live?page.hits:"—"}</strong></div>
      <Button type="button" size="icon" variant="ghost" onClick={()=>reload(n=>n+1)} disabled={loading} aria-label={t("刷新规则统计","Refresh rule counters")}>
        <RefreshCw className={loading?"animate-spin":""}/>
      </Button>
    </div>
    {!running && <FieldDescription>{t("当前展示配置及覆写规则，启动后可以试算并查看命中次数。","Offline profile with overrides. Connect for tests and live counters.")}</FieldDescription>}
    {failure && <p role="alert" className="route-error">{t("无法读取规则，请刷新重试。","Could not load rules. Refresh to retry.")}</p>}
    <Tabs value={view} onValueChange={v=>change(v as Panel)}>
      <TabsList aria-label={t("规则工具","Rule tools")} className="w-full">
        <TabsTrigger value="rules">{t("规则","Rules")}</TabsTrigger>
        <TabsTrigger value="sets">{t("规则集","Sets")} · {page?.sources.length??0}</TabsTrigger>
        <TabsTrigger value="probe" disabled={!running}>{t("试算","Test")}</TabsTrigger>
      </TabsList>
    </Tabs>
    {running && <div hidden={view!=="probe"}><RuleProbe t={t} call={call} show={i=>reset("#"+i)}/></div>}
    {view==="sets" && page && <Providers sets={page.sources} live={page.live} t={t} call={call} show={name=>reset("",name)} refresh={()=>reload(n=>n+1)}/>}
    {view==="rules" && <>
      <div className="route-line">
        <Input type="search" onKeyDown={e=>{if(e.key==="Escape"&&!e.nativeEvent.isComposing){e.preventDefault();if(search)reset();else e.currentTarget.blur()}}} placeholder={t("搜索域名、策略或 #序号","Search rule, policy or #number")} aria-label={t("搜索规则","Search rules")} maxLength={128}
          spellCheck={false} autoCapitalize="none" value={search} onChange={e=>{setOffset(0);setSearch(e.target.value)}}/>
        {(provider || search || filter!=="all" || order!=="original") && <Button type="button" size="icon-sm" variant="ghost" aria-label={t("重置规则筛选","Reset rule filters")} onClick={()=>reset()}><X/></Button>}
      </div>
      {!!provider && <Button type="button" variant="outline" className="max-w-full" onClick={()=>reset()}><ListFilter data-icon="inline-start"/><span className="truncate">{provider}</span><X data-icon="inline-end"/></Button>}
      {running && <div className="route-columns">
        <Pick label={t("筛选规则","Rule filter")} value={filter} options={[["all",t("全部规则","All rules")],["hits",t("有命中","With hits")],["unused",t("未命中","Unused")],["sets",t("引用规则集","With sets")]]}
          set={v=>{setFilter(v);setOffset(0)}}/>
        <Pick label={t("规则排序","Rule order")} value={order} options={[["original",t("匹配顺序","Original")],["hits",t("命中最多","Top hits")],["recent",t("最近命中","Recent hits")]]}
          set={v=>{setOrder(v);setOffset(0)}}/>
      </div>}
      {page && !failure && <>
        {paging}
        {!count && <p className="desk-empty">{t("没有匹配的规则","No matches")}</p>}
        <ol className="rule-rows" aria-busy={loading}>{page.items.map(row=><li key={row.index}>
          <details key={row.index}><summary>
            <small>#{row.index}</small>
            <span><b>{row.payload || row.type}</b><small>{row.type}{page.live?" · "+t("命中 "+row.hits,row.hits+" hits"):""}</small></span>
            <strong>{row.target}</strong>
          </summary>
          <div className="rule-full">
            <code>{[row.type,row.payload,row.target].filter(Boolean).join(" · ")}</code>
            {page.live && <small>{t("未命中次数 ","Misses ")+row.misses}{row.last>0?" · "+t("最近命中 ","Last hit ")+new Date(row.last).toLocaleString():""}</small>}
            {row.providers?.map(name=><Button key={name} type="button" variant="outline" size="sm" onClick={()=>reset("",name)}>{t("同一规则集","Same set")} · {name}</Button>)}
          </div>
          </details>
        </li>)}</ol>
        {count>10 && paging}
      </>}
    </>}
  </div>
}
