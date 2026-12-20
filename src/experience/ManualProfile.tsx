import {useId,useRef,useState} from "react"
import { Cable,Check,LoaderCircle } from "lucide-react"
import {Button} from "@/components/ui/button"
import {Field,FieldDescription,FieldLabel} from "@/components/ui/field"
import {Input} from "@/components/ui/input"
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogTrigger} from "../components/ui/dialog"
import {Options,StudioSwitch,type Translate} from "./Studio"
import {blankNode,prepareNode,serverName,type DraftNode} from "./manualConfig"
import "./manual.css"

export function ManualProfile({t,store,disabled}:{
 t:Translate; store:(profile:{name:string;content:string},button:Element|null)=>Promise<boolean>; disabled:boolean
}){
 const [open,show]=useState(false)
 const [node,draft]=useState(blankNode)
 const [busy,working]=useState(false)
 const [auth,requireAuth]=useState(false)
 const [failed,fail]=useState(false)
 const [review,confirm]=useState(false)
 const id=useId()
 const button=useRef<HTMLButtonElement>(null)
 function patch(values:Partial<DraftNode>){draft(old=>({...old,...values}));fail(false)}
 const parsed=prepareNode(node)
 const ok=parsed && (!auth||node.username.length>0)
 function close(){show(false);draft(blankNode);fail(false);confirm(false);requireAuth(false)}
 async function apply(){
   if(!ok||busy||disabled)return
   working(true)
   try{
     if(await store(parsed!,button.current))close()
     else fail(true)
   }catch{fail(true)}
   finally{working(false)}
 }
 return <Dialog open={open} onOpenChange={next=>{if(!busy){if(next)show(true);else close()}}}>
   <DialogTrigger asChild>
     <Button type="button" className="manual-open" disabled={disabled} variant="outline"><Cable data-icon="inline-start"/>{t("手动添加节点","Manual proxy")}</Button>
   </DialogTrigger>
   {open&&<DialogContent data-glass-skip="" className="inspect-sheet manual-profile">
     <DialogHeader>
       <DialogTitle>{review?t("确认本地配置","Review local profile"):t("手动添加节点","Manual proxy")}</DialogTitle>
       <DialogDescription>{t("使用你有权使用的代理。保存后创建并选中独立的本地配置，不会自动下载订阅。","Use an authorized proxy. Saving creates and selects a separate local profile, without downloading a subscription.")}</DialogDescription>
     </DialogHeader>
     <div className="inspect-body">
       {!review?<div className="manual-grid">
        <Options label={t("代理协议","Proxy protocol")} value={node.protocol} items={[["socks5","SOCKS5"],["http","HTTP"],["https","HTTPS"]] as const}
          change={protocol=>patch({protocol,port:protocol==="https"?"443":protocol==="http"?"8080":"1080"})}/>
        <Field>
         <FieldLabel htmlFor={id+"name"}>{t("配置与节点名称","Profile and node name")}</FieldLabel>
         <Input id={id+"name"} maxLength={90} placeholder={node.protocol.toUpperCase()} value={node.label} onChange={e=>patch({label:e.target.value})}/>
        </Field>
        <div className="manual-host">
         <Field data-invalid={!!node.host&&!serverName(node.host)}>
           <FieldLabel htmlFor={id+"host"}>{t("服务器","Server")}</FieldLabel>
           <Input id={id+"host"} className="manual-address" autoCapitalize="none" spellCheck={false} autoComplete="off" aria-invalid={!!node.host&&!serverName(node.host)}
             placeholder="proxy.example.org" value={node.host} maxLength={255} onChange={e=>patch({host:e.target.value})}/>
         </Field>
         <Field><FieldLabel htmlFor={id+"port"}>{t("端口","Port")}</FieldLabel>
           <Input id={id+"port"} inputMode="numeric" className="manual-port" value={node.port} maxLength={5} aria-invalid={!Number(node.port)||Number(node.port)>65535}
             onChange={e=>{if(/^\d*$/.test(e.target.value))patch({port:e.target.value})}}/>
         </Field>
        </div>
        <FieldDescription>{t("填域名、IPv4 或 IPv6，端口单独填写，范围 1–65535。","Enter a hostname, IPv4 or IPv6, and a separate port from 1 to 65535.")}</FieldDescription>
        <StudioSwitch label={t("需要身份验证","Requires authentication")} value={auth} change={v=>{requireAuth(v);if(!v)patch({username:"",password:""})}}/>
        {auth&&<>
         <Input aria-label={t("账号","Username")} placeholder={t("账号","Username")} value={node.username} autoComplete="off"
           autoCapitalize="none" maxLength={255} onChange={e=>patch({username:e.target.value})}/>
         <Input type="password" aria-label={t("密码","Password")} placeholder={t("密码","Password")} value={node.password} maxLength={255} autoComplete="new-password"
           onChange={e=>patch({password:e.target.value})}/>
         <FieldDescription>{t("账号和密码需一起填写，账号不能含冒号。SOCKS5 每项最多 255 字节。凭据会保存到配置原文中，不要分享原文。仅 HTTPS 选项启用到服务器的 TLS。","Provide both fields. No colons in usernames. SOCKS5 fields are at most 255 bytes each. Credentials are stored in the profile. Keep the source private. Only HTTPS enables TLS to the proxy.")}</FieldDescription>
        </>}
        {node.protocol==="socks5"&&<StudioSwitch label={t("允许 UDP 转发","Allow UDP")} value={node.udp} change={udp=>patch({udp})}/>}
        <StudioSwitch label={t("私网地址直连","Direct private addresses")} value={node.bypass} change={bypass=>patch({bypass})}/>
        <Button type="button" className="manual-next" disabled={!ok} onClick={()=>confirm(true)}>{t("核对配置","Review")}</Button>
       </div>:<>
         <div className="manual-review">
          <strong>{parsed?.name}</strong>
          <span>{node.protocol.toUpperCase()}　{serverName(node.host)} / {node.port}</span>
          <span>{auth?t("已填写认证信息","Authentication configured"):t("无认证","No authentication")}</span>
          {node.protocol==="socks5"&&<span>UDP {node.udp?t("开启","On"):t("关闭","Off")}</span>}
          <span>{node.bypass?t("私网直连，其他请求交给 Proxy 组","Private addresses direct. Others use Proxy."):t("所有规则模式请求交给 Proxy 组","All rule-mode requests use Proxy.")}</span>
         </div>
         <small>{t("若代理正在运行，应用新配置会重连。","Applying a profile reconnects a running proxy.")}</small>
         {failed&&<p role="alert">{t("未能创建配置，请返回检查参数。","Could not create the profile. Review the settings.")}</p>}
         <div className="route-line">
           <Button type="button" variant="outline" disabled={busy} onClick={()=>confirm(false)}>{t("返回修改","Edit")}</Button>
           <Button type="button" ref={button} className="manual-save" onClick={()=>void apply()} disabled={busy||disabled}>
             {busy?<LoaderCircle className="animate-spin" data-icon="inline-start"/>:<Check data-icon="inline-start"/>}
             {t("保存并选中","Save and select")}</Button>
         </div>
       </>}
     </div>
   </DialogContent>}
 </Dialog>
}
