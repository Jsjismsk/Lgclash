import {useEffect,useRef,useState,type ReactElement} from "react"
import { CircleCheck, Copy, Info, RefreshCw, Stethoscope } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { DetailSheet } from "./PathMap"
import { Options,StudioSwitch,type Translate } from "./Studio"
import { diagnosticKeys,supportText,type DeviceSnapshot } from "./diagnosticData"
import "./health-check.css"

type Props={t:Translate;trigger?:ReactElement;read:()=>Promise<DeviceSnapshot>}

export function HealthCheck({t,trigger,read}:Props){
 const label=t("本机诊断","Local diagnostics")
 return <DetailSheet title={label} subtitle={t("只读取本机状态，不发起连通性探测，也不上传报告。","Checks local state only. No network probes or automatic uploads.")}
   trigger={trigger??<Button type="button" variant="outline" size="sm" className="health-check-open" aria-label={label}><Stethoscope/>{t("诊断","Check")}</Button>}>
   {()=><Diagnostics t={t} read={read}/>}
 </DetailSheet>
}

function Diagnostics({t,read}:Props){
 const [snapshot,set]=useState<DeviceSnapshot>()
 const [loading,wait]=useState(false)
 const [tab,show]=useState<"status"|"report">("status")
 const [extra,detail]=useState(false)
 const [feedback,info]=useState("")
 const [error,fail]=useState(false)
 const version=useRef(0)
 const field=useRef<HTMLTextAreaElement>(null)
 async function update(){
   const id=++version.current
   info("");wait(true);fail(false)
   try{
     const value=await read()
     if(id===version.current)set(value)
   }catch{if(id===version.current){set(undefined);fail(true)}}
   finally{if(id===version.current)wait(false)}
 }
 // Keep one snapshot for review. Runtime updates must not change text mid-copy.
 useEffect(()=>{void update();return ()=>{version.current++}},[])
 const text=snapshot?supportText(snapshot,extra):""
 const issues=snapshot?diagnosticKeys(snapshot):[]
 const descriptions:Record<string,string>={
  profile:t("未选中配置。到配置页导入订阅或手动添加节点，再启动代理。","No profile selected. Import a subscription or add a proxy in Profiles."),
  runtime:t("核心返回提示。请在本机查看连接状态，分享前检查错误中是否有私人信息。","The core has a notice. Review it locally and remove private data before sharing."),
  unavailable:t("无法读取网络设置。请重新打开应用，再点重新检查。","Network settings unavailable. Reopen the app and check again."),
  direct:t("当前是直连模式。要按规则分流，请在主页切换到规则模式。","Direct mode is selected. Choose Rule on the home page for policy routing."),
  groups:t("当前配置没有可见策略组。若订阅使用远程提供器，请检查更新和连接状态。","No visible groups. Check updates and the connection if the profile uses remote providers."),
  local:t("没有开启系统代理或 TUN。请检查是否只希望手动设置本地代理端口。","Neither TUN nor system proxy is enabled. Check whether local-only use is intended."),
  system:t("仅系统代理开启，忽略系统设置的应用可能直连。需要接管这些应用时可启用 TUN。","System proxy only. Apps ignoring system settings may connect directly. Consider TUN."),
  conflict:t("检测到 TUN 冲突。先检查是否有其他应用在接管路由。","A TUN conflict was reported. Check other active tunnel applications."),
  service:t("TUN 服务未就绪。请在网络设置中检查安装、修复或系统批准状态。","TUN service is not ready. Check installation, repair or system approval in network settings."),
  dns:t("已选 DNS 劫持，但当前配置关闭了内置 DNS。需要劫持时请在这份配置的 DNS 覆写中启用内置 DNS。","Interception requires built-in DNS. Enable it in this profile’s DNS overrides if needed."),
  family:t("DNS 允许 IPv6，但当前隧道未启用 IPv6。请核对这份配置的网络和 DNS 覆写。","DNS allows IPv6 but the tunnel does not. Review both profile settings."),
  empty:t("访问控制使用仅允许模式，当前没有选择应用。请检查访问控制名单。","Allowlist mode is empty. Review App access."),
  graphics:t("系统减少动态效果或静态渲染正在生效。需要排查流畅度时，请打开外观里的流畅度检测。","Reduced motion or static rendering is active. Check Frame timing under Appearance."),
 }
 const yes=(enabled?:boolean)=>enabled===true?t("开启","On"):enabled===false?t("关闭","Off"):t("未知","Unknown")
 const modes:Record<string,string>={rule:t("规则","Rule"),global:t("全局","Global"),direct:t("直连","Direct")}
 return <>
   <div className="route-line"><strong>{snapshot?snapshot.platform+" · "+snapshot.version:t("状态检查","Check status")}</strong>
    <Button variant="outline" size="sm" type="button" disabled={loading} onClick={()=>void update()}><RefreshCw className={loading?"animate-spin":""}/>{t("重新检查","Recheck")}</Button></div>
   {error&&<p role="alert">{t("无法读取状态，请重试。","Could not read state. Try again.")}</p>}
   {snapshot&&<>
    <Options value={tab} change={v=>{show(v);info("")}} label={t("诊断视图","Diagnostics view")}
     items={[["status",t("检查结果","Checks")],["report",t("报告预览","Report")]] as const}/>
    {tab==="status"?<>
      <dl className="status-facts">
       <div><dt>{t("代理","Core")}</dt><dd>{snapshot.running?t("运行中","Running"):t("未运行","Not running")}</dd></div>
       <div><dt>{t("模式","Mode")}</dt><dd>{modes[snapshot.mode]??"—"}</dd></div>
       <div><dt>TUN</dt><dd>{yes(snapshot.tun)}</dd></div>
       <div><dt>{t("系统代理","System proxy")}</dt><dd>{yes(snapshot.system)}</dd></div>
       {snapshot.platform==="Android"&&<>
         <div><dt>{t("内置 DNS","Built-in DNS")}</dt><dd>{yes(snapshot.dns)}</dd></div>
         <div><dt>IPv6</dt><dd>{yes(snapshot.ipv6)}</dd></div>
       </>}
      </dl>
      <div className="status-tips">
       {issues.length?issues.map(key=><p key={key}><Info/>{descriptions[key]}</p>):
        <p><CircleCheck/>{t("未发现上述设置冲突。实际连通性请通过节点测速或请求日志确认。","No known setting conflicts. Check connectivity with node tests or request logs.")}</p>}
      </div>
      <small>{t("运行时优先显示实际状态。停用时显示已保存的设置，无法确认的项目标为未知。","Shows active or saved settings. Unavailable values are marked unknown.")}</small>
    </>:<>
      <StudioSwitch label={t("附加渲染和网络详情","Include graphics and network details")} value={extra} change={flag=>{detail(flag);info("")}}/>
      <Textarea className="diagnosis-text" aria-label={t("诊断文本","Report text")} readOnly ref={field} value={text} rows={extra?11:7}/>
      <small>{t("仅包含上述文本。没有订阅地址、配置名、节点、应用名单、请求内容或完整错误。复制前请自行核对。","Only the text above is copied. URLs, names, proxies, app lists, requests and raw errors are excluded. Check it before copying.")}</small>
      <Button type="button" disabled={loading} onClick={async()=>{
       try{await navigator.clipboard.writeText(text);info(t("报告已复制。","Copied."))}
       catch{field.current?.focus();field.current?.select();info(t("请在上方手动复制。","Select and copy the text manually."))}
      }}><Copy/>{t("复制诊断报告","Copy report")}</Button>
      {feedback&&<small role="status">{feedback}</small>}
    </>}
   </>}
 </>
}
