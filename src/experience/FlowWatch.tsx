import { useMemo,useState } from "react"
import { Crosshair, Pause, Pin, Play, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { displayVolume } from "../timeline"
import { DetailSheet } from "./PathMap"
import { Options,type Translate } from "./Studio"
import { diffFlows,windowFlows,type Flow } from "./flowDelta"
import "./flow-watch.css"

const volume=(n:number)=>displayVolume(n,false)

export function FlowWatch({t,read,paused}:{t:Translate;read:()=>Flow[];paused:boolean}){
 const label=t("连接变化","Connection changes")
 return <DetailSheet title={label}
  subtitle={t("对比本页可见的活动连接快照，只在面板打开时统计，关闭即清除。","Compare visible active connections while this panel is open. Close it to clear the snapshot.")}
  trigger={<Button type="button" aria-label={label} title={label} variant="ghost" size="icon" className="watch-trigger" disabled={paused}><Crosshair/></Button>}>
  {()=><Compare t={t} current={read()}/>}
 </DetailSheet>
}

function Compare({t,current}:{t:Translate;current:Flow[]}){
 const [start,baseline]=useState(()=>({time:Date.now(),items:current}))
 const [frozen,freeze]=useState<Flow[]>()
 const [order,sort]=useState<"both"|"up"|"down">("both")
 const [mode,filter]=useState<"all"|"new"|"kept"|"gone">("all")
 const [focus,pin]=useState("")
 const [page,turn]=useState(0)
 const latest=frozen??current
 const rows=useMemo(()=>diffFlows(start.items,latest),[start,latest])
 const result=windowFlows(rows,order,mode,focus)
 const labels={new:t("新出现","New"),kept:t("持续","Kept"),gone:t("已离开","Gone"),reset:t("计数重置","Reset")}
 const pages=Math.max(1,Math.ceil(result.sorted.length/10))
 const index=Math.min(page,pages-1)
 const title=t("固定 ","Pin "),unpin=t("取消固定 ","Unpin ")
 return <>
  <div className="route-line">
    <small>{t("起点 ","Since ")}{new Date(start.time).toLocaleTimeString()} · {start.items.length}</small>
    <div className="quality-actions">
     <Button type="button" size="sm" variant="outline" aria-pressed={!!frozen} onClick={()=>freeze(frozen?undefined:current)}>
      {frozen?<Play/>:<Pause/>}{frozen?t("继续","Resume"):t("定格","Freeze")}</Button>
     <Button type="button" size="sm" variant="outline" onClick={()=>{baseline({time:Date.now(),items:current});freeze(undefined);pin("");turn(0);filter("all")}}>
      <RotateCcw/>{t("重设起点","Reset")}</Button>
    </div>
  </div>
  <Options label={t("连接状态","Connection state")} items={[["all",t("全部","All")],["new",labels.new],["kept",labels.kept],["gone",labels.gone]] as const}
   value={mode} change={v=>{filter(v);turn(0)}}/>
  <div className="watch-totals" role="status">
   <div><small>{t("连接数","Flows")}</small><b>{result.sorted.length}</b></div>
   <div><small>{t("新增上传","Upload Δ")}</small><b>{volume(result.up)}</b></div>
   <div><small>{t("新增下载","Download Δ")}</small><b>{volume(result.down)}</b></div>
  </div>
  <Options label={t("按增量排序","Rank by change")} items={[["both",t("总量","Total")],["up",t("上传","Up")],["down",t("下载","Down")]] as const}
    value={order} change={v=>{sort(v);turn(0)}}/>
  <div className="watch-list">
   {result.sorted.slice(index*10,index*10+10).map(row=>{
     const width=result.peak?100/result.peak:0
     const anchored=row.id===focus
     return <div className="watch-row" key={row.id} data-state={row.state} data-pinned={anchored}>
      <div className="route-line"><strong>{row.host}</strong>
       <Button aria-label={(anchored?unpin:title)+row.host} size="icon-sm" variant="ghost" type="button" aria-pressed={anchored}
         onClick={()=>{pin(anchored?"":row.id);turn(0)}}><Pin/></Button>
      </div>
      <div className="route-line"><small>{labels[row.state]} · {row.protocol}</small>
       <span>{row.state==="gone"||row.state==="reset"?"—":"↑ "+volume(row.up)+"  ↓ "+volume(row.down)}</span>
      </div>
      <div className="watch-track" aria-hidden>
       <i style={{width:(order==="down"?0:row.up*width)+"%"}}/><i style={{width:(order==="up"?0:row.down*width)+"%"}}/>
      </div>
     </div>
   })}
   {!result.sorted.length&&<p className="design-note">{t("此范围暂无连接。","No connections here yet.")}</p>}
  </div>
  {pages>1&&<div className="route-line">
    <Button disabled={!index} type="button" size="sm" variant="ghost" onClick={()=>turn(index-1)}>{t("上一页","Back")}</Button>
    <small>{index+1}/{pages}</small>
    <Button disabled={index>=pages-1} type="button" size="sm" variant="ghost" onClick={()=>turn(index+1)}>{t("下一页","Next")}</Button>
  </div>}
  <p className="design-note">{t("以当前筛选为准。新出现的连接计入当前累计量，已离开列表或计数重置的不计入增量。快照之间短暂出现的连接可能遗漏。","Uses the current filters. New rows count current bytes. Missing and reset counters do not contribute. Brief flows between snapshots may not appear.")}</p>
 </>
}
