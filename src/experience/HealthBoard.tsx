import {useEffect, useState, type ReactElement} from "react"
import {CalendarClock,Check,ChevronRight,CloudDownload,RefreshCw} from "lucide-react"
import { Button } from "@/components/ui/button"
import {DialogClose} from "../components/ui/dialog"
import {DetailSheet} from "./PathMap"
import {Options,type Translate} from "./Studio"
import {inspectProfiles,readWatch,watchKey,type Watch,type HealthItem,type ListOrder,type RiskMode} from "./profileHealth"
import "./health.css"

type Props={trigger?:ReactElement;items:HealthItem[];t:Translate;locate:(item:HealthItem)=>void;refresh?:(id:string)=>Promise<boolean>}
export function HealthBoard(props:Props){
 const {items,t}=props
 if(!items.length)return null
 return <DetailSheet title={t("配置概览","Profile overview")}
   subtitle={t("流量和到期数据来自上次同步。提醒条件仅用于此处的本地筛选。","Quota and expiry are from the last sync. Thresholds only filter this view.")}
   trigger={props.trigger??<Button className="health-trigger" type="button" size="sm" variant="outline" aria-label={t("配置概览","Profile overview")}>
     <CalendarClock data-icon="inline-start"/>{t("概览","Summary")}</Button>}>
    {()=><Board {...props}/>}
  </DetailSheet>
}
function Board({items,t,locate,refresh}:Props){
 const [threshold,set]=useState(()=>readWatch(localStorage.getItem(watchKey)))
 const [order,sort]=useState<ListOrder>("expiry")
 const [filter,select]=useState<RiskMode>("all")
 const [now,time]=useState(Date.now)
 const [busy,start]=useState("")
 const [done,show]=useState<{id:string;ok:boolean}>()
 useEffect(()=>{
   const clock=setInterval(()=>{if(!document.hidden)time(Date.now())},60000)
   return ()=>clearInterval(clock)
 },[])
 function adjust(patch:Partial<Watch>){
  const value={...threshold,...patch};set(value);localStorage.setItem(watchKey,JSON.stringify(value))
 }
 const data=inspectProfiles(items,now,threshold,filter,order)
 const counts:[RiskMode,string,number][]=[
  ["all",t("全部","All"),data.total],["alerts",t("需关注","Review"),data.alerts],["expiring",t("临近到期","Due soon"),data.expiring],
  ["expired",t("已过期","Expired"),data.expired],["low",t("余量偏低","Low quota"),data.low],["stale",t("七天未更","Stale"),data.stale],
 ]
 const pct=data.total?data.alerts/data.total*100:0
 async function sync(id:string){
  if(!refresh||busy)return
  start(id)
  try{show({id,ok:await refresh(id)})}catch{show({id,ok:false})}finally{start("")}
 }
 return <>
   <div className="health-head">
    <div className="health-ring">
      <svg viewBox="0 0 100 100" aria-hidden>
       <circle cx="50" cy="50" r="44"/>
       {pct>0&&<circle cx="50" cy="50" r="44" pathLength="100" strokeDasharray={pct+" 100"}/>}
      </svg>
      <strong>{data.alerts}/{data.total}</strong>
      <small>{t("需关注","Review")}</small>
    </div>
    <div className="health-filter">{counts.map(([id,title,n])=><Button key={id} variant="ghost" type="button" aria-pressed={id===filter}
      aria-label={title} onClick={()=>select(id)}>{title}<b>{n}</b></Button>)}</div>
   </div>
   <details className="health-threshold">
    <summary>{t("筛选条件","Thresholds")} · {threshold.horizon}d / {threshold.low}%</summary>
    <small>{t("到期前的提醒天数","Days until expiry")}</small>
    <Options label={t("到期天数","Days left")} value={String(threshold.horizon)} items={[1,7,14,30].map(d=>[String(d),t(d+" 天",d+"d")])}
      change={v=>adjust({horizon:Number(v) as Watch["horizon"]})}/>
    <small>{t("剩余流量不超过","Remaining at most")}</small>
    <Options label={t("余量阈值","Quota threshold")} value={String(threshold.low)} items={[5,10,20,30].map(d=>[String(d),d+"%"])}
      change={v=>adjust({low:Number(v) as Watch["low"]})}/>
   </details>
   <Options label={t("排序依据","Profile order")} value={order} items={[["expiry",t("到期时间","Expiry")],["quota",t("流量余量","Quota")],["age",t("最久未更","Oldest")]] as const} change={sort}/>
   <div className="health-list">
    {data.visible.length===0&&<p className="design-note">{t("没有符合条件的配置。","No profiles match this condition.")}</p>}
    {data.visible.map(({item,expired,expires,left,low,stale,expiring})=><div key={item.id} className="health-record">
      <div className="route-line">
       <DialogClose asChild><Button variant="ghost" type="button" aria-label={t("定位配置 ","Find ")+item.name} disabled={!!busy} onClick={()=>locate(item)}>
        <span className="truncate">{item.name}</span><ChevronRight data-icon="inline-end"/></Button></DialogClose>
       {refresh&&!item.local&&<Button type="button" variant="outline" size="icon-sm" disabled={!!busy} aria-label={t("同步 ","Sync ")+item.name} onClick={()=>void sync(item.id)}>
         {busy===item.id?<RefreshCw className="animate-spin"/>:done?.id===item.id&&done.ok?<Check/>:<CloudDownload/>}</Button>}
      </div>
      <div className="route-line"><small data-alert={expiring||expired}>{item.local?t("本地配置","Local"):expires?(expired?t("已过期 ","Expired "):t("到期 ","Expires "))+new Date(expires).toLocaleDateString():t("到期未知","Expiry unknown")}</small>
       {!item.local&&<small data-alert={low}>{left==null?t("余量未知","Quota unknown"):t("剩余 ","Left ")+Number(left.toFixed(2))+"%"}</small>}</div>
      {left!=null&&<progress value={left} max="100" aria-label={t("剩余流量","Quota left")}/>}
      <small data-alert={stale}>{t("上次更新 ","Updated ")+new Date(item.updatedAt).toLocaleString()}</small>
      {done?.id===item.id&&!done.ok&&<p role="alert">{t("更新失败，仍保留原配置。","Update failed. The previous profile is retained.")}</p>}
    </div>)}
   </div>
 </>
}
