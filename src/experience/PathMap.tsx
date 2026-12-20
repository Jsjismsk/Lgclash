import { useState, type ReactElement, useRef } from "react"
import { ArrowDown, CircleDot, Compass, GitBranch, Flag, Home, Waypoints } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger } from "../components/ui/dialog"
import { Options,type Translate } from "./Studio"
import { Pick } from "../routing/RoutingEditor"
import { pathFor,type RouteEntry,type RouteStep } from "./policyPath"
import "./path-map.css"

export function DetailSheet({title,subtitle,children,trigger,change}:{
 title:string;subtitle:string;children:()=>ReactElement;trigger:ReactElement;change?:(visible:boolean)=>void
}){
  const [visible,show]=useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  return <Dialog open={visible} onOpenChange={next=>{show(next);change?.(next)}}>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    {visible&&<DialogContent className="inspect-sheet" data-glass-skip="" onOpenAutoFocus={e=>{e.preventDefault();heading.current?.focus({preventScroll:true})}}>
      <DialogHeader><DialogTitle ref={heading} tabIndex={-1}>{title}</DialogTitle><DialogDescription>{subtitle}</DialogDescription></DialogHeader>
      <div className="inspect-body">{children()}</div>
    </DialogContent>}
  </Dialog>
}

type Props={
 t:Translate;group:string;active?:string;options:string[];live:boolean;makeIndex:()=>Map<string,RouteEntry>;
 latency:ReadonlyMap<string,number>;select?:(name:string)=>Promise<boolean>
}

export function PathMap(props:Props){
  const {t,group,live}=props
  const label=t("选择路径","Selection path")
  return <DetailSheet title={label} subtitle={group+" / "+(live?t("已连接","Connected"):t("离线预选","Offline preview"))}
    trigger={<Button className="path-trigger" variant="outline" type="button" size="sm" aria-label={label+" "+group}>
      <Compass data-icon="inline-start"/>{t("路径","Path")}</Button>}>
    {()=><Trace {...props}/>}
  </DetailSheet>
}

function Trace({t,group,active,options,makeIndex,latency,select,live}:Props){
 const [candidate,set]=useState<string>()
 const [style,toggle]=useState<"map"|"text">("map")
 const [pending,lock]=useState(false)
 const [message,announce]=useState("")
 const chosen=candidate&&options.includes(candidate)?candidate:active
 const graph=makeIndex()
 const root=graph.get(group)
 if(root && chosen)graph.set(group,{...root,active:chosen})
 const route=pathFor(graph,group)
 const direct=route.exit?.kind.toLowerCase()==="direct"||route.exit?.name==="DIRECT"
 const reject=route.exit?.kind.toLowerCase().startsWith("reject")||route.exit?.name==="REJECT"
 const explanation=route.issue==="cycle"?t("存在循环引用，无法确定出口。","Circular reference. Exit unknown."):
   route.issue==="dynamic"?t("该组动态选路，连接建立时才会确定出口。","The group chooses its exit for each connection."):
   route.issue?t("信息不完整，请连接或刷新后再查看。","Incomplete path. Connect or refresh and try again."):
   direct?t("所选路径直连目标。","This path connects directly."):
   reject?t("所选路径将拒绝请求。","This path rejects the connection."):
   t("流量命中此组时，按所示入口和出口建立连接。","This sequence applies when traffic is assigned to this group.")
 function list(items:RouteStep[],policy=false){
  return <ol className="policy-steps">{items.map((entry,i)=>{
   const ms=latency.get(entry.name)
   const Icon=policy?GitBranch:i===0?Waypoints:CircleDot
   return <li key={i}><span><Icon aria-hidden/></span>
     <div><small>{policy?t("策略组","Policy"):items.length===1?t("出口","Exit"):i===0?t("入口","Entry"):i===items.length-1?t("出口","Exit"):t("中继","Relay")}</small>
       <strong>{entry.name}</strong>
       <small>{entry.kind}{entry.count!=null?" / "+t(entry.count+" 个选项",entry.count+" choices"):""}</small>
     </div>
     {ms!=null && <small>{ms>0?ms+" ms":t("无响应","No reply")}</small>}
   </li>
  })}</ol>
 }
 const names=route.outbound.map(p=>p.name).join(" → ")
 return <>
   <Options label={t("展示方式","Display")} value={style} change={toggle} items={[["map",t("路径图","Diagram")],["text",t("文字","Text")]] as const}/>
   {select&&!!options.length&&<div className="path-choose">
     <small>{t("预览其他选择，确认前不切换","Preview without switching")}</small>
     <Pick value={chosen??""} label={t("预览节点","Preview choice")} options={options.map(n=>[n,n])} set={v=>{set(v);announce("")}}/>
   </div>}
   {style==="map"?<div className="policy-diagram">
     {list(route.policies,true)}
     <div className="path-device"><Home/>{t("本机","Device")}</div>
     {list(route.outbound)}
     <div className="path-device"><Flag/>{route.issue?t("待确定","Unknown"):reject?t("终止","Rejected"):t("目标","Destination")}</div>
   </div>:<div className="path-text">
     <strong>{route.policies.map(p=>p.name).join(" → ")}</strong>
     <ArrowDown/>
     <span>{names||t("待确定","Unresolved")}</span>
   </div>}
   <p className="design-note" role="status">{message||explanation}</p>
   {!live&&<p className="design-note">{t("预选结果不代表已建立连接。远程节点以连接后为准。","Offline preview. Provider nodes may load after connecting.")}</p>}
   {select && candidate && candidate!==active && <Button type="button" disabled={pending||!!route.issue||!options.includes(candidate)}
     onClick={async()=>{
       lock(true)
       try{
        const ok=await select(candidate)
        announce(ok?t("已切换至 ","Selected ")+candidate:t("未能切换，请检查连接。","Could not switch. Check your connection."))
        if(ok)set(undefined)
       }finally{lock(false)}
     }}>{t("确认选择 ","Select ")+candidate}</Button>}
 </>
}
