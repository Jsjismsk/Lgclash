import {useEffect,useMemo,useRef,useState,type ReactElement} from "react"
import { Check,Copy,Eye,EyeOff,FileCode2,LoaderCircle,RefreshCw,Shield } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogTrigger } from "../components/ui/dialog"
import { SourceReader } from "./SourceReader"
import type { Translate } from "./Studio"
import "./profile-inspection.css"

export type RunningDocument={yaml:string;startedAt:number;mode:string;tun:boolean;systemProxy:boolean;port:number}
export type LiveSession={running:boolean;startedAt?:number;mode?:string;systemProxy?:boolean}
type Props={t:Translate;session:LiveSession;load:()=>Promise<RunningDocument>;trigger?:ReactElement;visible?:boolean;onOpenChange?:(next:boolean)=>void}

export function RuntimeProfile({t,session,load,trigger,visible,onOpenChange}:Props){
 const [localOpen,toggle]=useState(false)
 const open=visible??localOpen
 const setOpen=onOpenChange??toggle
 const title=t("运行配置","Running configuration")
 const running=session.running&&session.startedAt!=null
 useEffect(()=>{
  function hide(){if(document.hidden)setOpen(false)}
  if(open)document.addEventListener("visibilitychange",hide)
  return ()=>document.removeEventListener("visibilitychange",hide)
 },[open,setOpen])
 return <Dialog open={open} onOpenChange={setOpen}>
  <DialogTrigger asChild>{trigger??<Button className="runtime-trigger" size="sm" variant="outline" type="button" aria-label={title}>
   <FileCode2 data-icon="inline-start"/>{title}</Button>}</DialogTrigger>
  {open&&<DialogContent className="inspect-sheet runtime-sheet" data-glass-skip="">
   <DialogHeader>
    <DialogTitle>{title}</DialogTitle>
    <DialogDescription>{running?
     t("显示本次连接应用覆写和平台网络设置后的 YAML。可能含节点密钥和订阅凭据，请勿分享。","Active YAML after overrides and platform settings. It can contain credentials. Keep it private."):
     t("连接后可以查看实际生效的配置。断开时不保留上次连接的内容。","Connect to inspect your active configuration. Previous sessions are not shown.")}</DialogDescription>
   </DialogHeader>
   {running?<SessionSource key={JSON.stringify([session.startedAt,session.mode,session.systemProxy])} t={t} session={session} load={load}/>:
    <div className="inspect-body"><div className="session-empty"><Shield/>{t("代理未启动","Proxy is off")}</div></div>}
  </DialogContent>}
 </Dialog>
}

function SessionSource({t,session,load}:Props){
 const [doc,show]=useState<RunningDocument>()
 const [busy,wait]=useState(false)
 const [error,report]=useState("")
 const [copied,mark]=useState(false)
 const seq=useRef(0)
 useEffect(()=>()=>{seq.current++},[])
 async function read(){
   const job=++seq.current
   report("");wait(true);mark(false);show(undefined)
   try{
     const current=await load()
     if(job!==seq.current||document.hidden)return
     if(!current.yaml||current.startedAt!==session.startedAt||session.mode&&session.mode!==current.mode){
       report(t("连接已变化，等状态刷新后重试。","Session changed. Wait for the status update and retry."))
       return
     }
     show(current)
   }catch{if(job===seq.current)report(t("无法读取运行配置，请检查代理是否仍在运行。","Could not read the active profile. Check your connection."))}
   finally{if(job===seq.current)wait(false)}
 }
 async function copy(){
   if(!doc)return
   try{await navigator.clipboard.writeText(doc.yaml);mark(true);report("")}
   catch{report(t("系统未允许写入剪贴板。","Clipboard access was denied."))}
 }
 const modes:Record<string,string>={rule:t("规则","Rule"),direct:t("直连","Direct"),global:t("全局","Global")}
 return <div className="inspect-body session-source">
  <div className="session-strip">
   <span><i/>{modes[session.mode??""]??t("运行中","Live")}</span>
   {doc&&<span>{[doc.tun&&"TUN",doc.systemProxy&&t("系统代理","System proxy"),!!doc.port&&"127.0.0.1:"+doc.port].filter(Boolean).join(" · ")}</span>}
  </div>
  {!doc?<Button type="button" className="session-reveal" onClick={()=>void read()} disabled={busy}>
   {busy?<LoaderCircle className="animate-spin"/>:<Eye/>}{busy?t("读取中…","Loading…"):t("显示运行配置","View running YAML")}</Button>:<>
   <div className="session-actions">
    <Button type="button" size="sm" variant="outline" onClick={()=>{show(undefined);mark(false);report("")}}><EyeOff/>{t("隐藏","Hide")}</Button>
    <Button type="button" size="sm" variant="outline" aria-label={t("刷新运行配置","Reload running configuration")} onClick={()=>void read()}><RefreshCw/></Button>
    <Button type="button" size="sm" variant="outline" onClick={()=>void copy()}>{copied?<Check/>:<Copy/>}{copied?t("已复制","Copied"):t("复制","Copy")}</Button>
    <SourceReader t={t} source={doc.yaml}/>
   </div>
   <DocumentPages yaml={doc.yaml} t={t}/>
  </>}
  {!!error&&<p role="alert">{error}</p>}
  <small>{t("当前选中的节点请在代理页查看。远程提供器按引用显示，不展开所有远程条目。","See Proxies for current selections. Remote providers appear as references.")}</small>
 </div>
}

// Limit the amount of wrapped text the WebView needs to shape at once.
// Paging does not truncate the full document used by copy and search.
function DocumentPages({yaml,t}:{yaml:string;t:Translate}){
 const offsets=useMemo(()=>{
   const points=[0]
   let cursor=0
   while(cursor+32768<yaml.length){
     const edge=cursor+32768
     const from=cursor+16384
     const newline=from+yaml.slice(from,edge).lastIndexOf("\n")
     cursor=newline>cursor+16384?newline+1:edge
     if(cursor===edge&&/[\uDC00-\uDFFF]/.test(yaml.charAt(cursor)))cursor--
     points.push(cursor)
   }
   return points
 },[yaml])
 const [page,go]=useState(0)
 return <>
   {offsets.length>1&&<div className="session-strip">
     <Button variant="outline" type="button" size="sm" disabled={!page} onClick={()=>go(page-1)}>{t("上一页","Previous")}</Button>
     <small aria-live="polite">{page+1} / {offsets.length}</small>
     <Button variant="outline" type="button" size="sm" disabled={page+1===offsets.length} onClick={()=>go(page+1)}>{t("下一页","Next")}</Button>
   </div>}
   <pre key={page} tabIndex={0} className="session-yaml source-code" aria-label={t("运行配置原文","Running YAML")}>{yaml.slice(offsets[page],offsets[page+1])}</pre>
 </>
}
