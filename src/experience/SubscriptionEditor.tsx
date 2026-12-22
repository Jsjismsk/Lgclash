import {useEffect,useState} from "react"
import {ClipboardPaste,Eye,EyeOff,LoaderCircle,RefreshCw} from "@/icons"
import {Button} from "@/components/ui/button"
import {Input} from "@/components/ui/input"
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "../components/ui/dialog"
import type { Translate } from "./Studio"
import "./profile-inspection.css"

type Props={
 t:Translate;name:string;active:boolean;load:()=>Promise<string>;paste?:()=>Promise<string>
 save:(value:string)=>Promise<boolean>;close:()=>void
}

export function SubscriptionEditor({t,name,active,load,paste,save,close}:Props){
 const [original,remember]=useState<string>()
 const [value,set]=useState("")
 const [visible,show]=useState(false)
 const [busy,lock]=useState(false)
 const [error,report]=useState("")
 const [source]=useState(()=>load)
 const [loadError,unableToRead]=useState(false)
 useEffect(()=>{
   let disposed=false
   void source().then(url=>{
     if(!disposed){remember(url);set(url)}
   }).catch(()=>{if(!disposed)unableToRead(true)})
   return ()=>{disposed=true}
 },[source])
 useEffect(()=>{
   const hide=()=>{if(document.hidden)show(false)}
   document.addEventListener("visibilitychange",hide)
   return ()=>document.removeEventListener("visibilitychange",hide)
 },[])
 const clean=value.trim()
 const invalid=t("请输入有效的 HTTPS 订阅链接。","Enter a valid HTTPS subscription URL.")
 function change(text:string){set(text);report("")}
 async function submit(){
   if(busy||original===undefined||!clean||clean===original)return
   try{
    const url=new URL(clean)
    if(!/^https:\/\//i.test(clean)||url.protocol!=="https:"||!url.hostname||url.username||url.password||url.port==="0"||/[\r\n]/.test(clean))throw Error()
   }catch{report(invalid);return}
   lock(true);report("")
   try{
    if(await save(clean)){close();return}
    report(t("同步失败，原链接和配置已保留。","Sync failed. The previous URL and profile are unchanged."))
   }catch{
    report(t("链接重复或同步失败，请检查地址。原配置已保留。","Check for a duplicate address or a failed sync. The previous profile is unchanged."))
   }finally{lock(false)}
 }
 const label=t("订阅链接","Subscription URL")
 return <Dialog open onOpenChange={v=>{if(!v&&!busy)close()}}>
   <DialogContent className="inspect-sheet link-sheet" data-glass-skip="" onOpenAutoFocus={e=>e.preventDefault()} showCloseButton={!busy}>
     <DialogHeader>
       <DialogTitle>{t("编辑订阅链接","Edit subscription URL")}</DialogTitle>
       <DialogDescription>{name}</DialogDescription>
     </DialogHeader>
     <form className="inspect-body" onSubmit={e=>{e.preventDefault();void submit()}}>
       <label htmlFor="update-subscription-link">{label}</label>
       <div className="link-edit-field">
        <Input id="update-subscription-link" aria-label={label} type={visible?"text":"password"} inputMode="url"
         className="link-address" value={value} placeholder="https://" autoComplete="off" spellCheck={false}
         autoCapitalize="none" disabled={busy||original===undefined} onChange={e=>change(e.target.value)}/>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={visible?t("隐藏链接","Hide URL"):t("显示链接","Show URL")}
         disabled={busy||original===undefined} onClick={()=>show(!visible)}>{visible?<EyeOff/>:<Eye/>}</Button>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("粘贴链接","Paste URL")} disabled={busy||original===undefined}
         onClick={async()=>{try{change((await (paste?paste():navigator.clipboard.readText())).trim())}
          catch{report(t("请在输入框中手动粘贴。","Paste the URL in the field."))}}}><ClipboardPaste/></Button>
       </div>
       <small>{t("先下载并校验，成功后再替换。保留名称、收藏、置顶、节点选择和覆写。","The new profile must pass validation. Its name, favorites, pin, selections and overrides are preserved.")}</small>
       {active&&<small>{t("这份配置正在使用，内容更新后会自动重连。","Changes to this active profile will reconnect the proxy.")}</small>}
       {loadError&&<p role="alert">{t("无法读取订阅链接，请重新打开。","Reopen the editor to retry loading the URL.")}</p>}
       {error&&<p role="alert">{error}</p>}
       <div className="session-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>{t("取消","Cancel")}</Button>
        <Button type="submit" disabled={busy||!clean||original===undefined||clean===original}>
          {busy?<LoaderCircle className="animate-spin"/>:<RefreshCw/>}{busy?t("正在同步","Syncing"):t("保存并同步","Save and sync")}
        </Button>
       </div>
     </form>
   </DialogContent>
 </Dialog>
}
