import { useState,useSyncExternalStore } from "react"
import { Activity, Play, RotateCw, Square, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { Panel,Options,type Translate } from "./Studio"
import { budgetHit,thresholds } from "./frameStats"
import { startSample,stopSample,clearSamples,currentFrameSession,followFrameSession } from "./frameSession"
import { useVisual,saveVisual } from "./preferencesReact"
import "./performance-panel.css"

export function PerformancePanel({t,graphics,automatic}:{t:Translate;graphics:string;automatic:boolean}){
 const {records,seconds,left,interrupted}=useSyncExternalStore(followFrameSession,currentFrameSession)
 const [length,duration]=useState<"5"|"12">("5")
 const [target,set]=useState<"60"|"90"|"120">("60")
 const [stamp,select]=useState(0)
 const {sceneDetail}=useVisual()
 const result=records.find(r=>r.stamp===stamp)??records[0]
 const stats=result?[t("中位帧时","Median"),"P95",t("最长","Longest")].map((label,i)=>[label,[result.median,result.p95,result.worst][i].toFixed(1)+" ms"]):[]
 const mode=graphics==="static"?t("静态","Static"):graphics==="balanced"?t("均衡","Balanced"):t("完整","Full")
 const band=(s:string)=>s==="still"?t("静态","Static"):s==="light"?t("轻量","Light"):t("常规","Normal")
 return <Panel kind="performance" label={t("流畅度检测","Frame timing")} icon={<Activity/>}
  summary={seconds?left+" s":result?result.fps.toFixed(1)+" FPS":mode}>
  <FieldDescription>{t("检测期间可以翻页、拖动滑块或返回主页，结束后回到这里查看。测量的是前台界面的刷新回调，不能代表屏幕实际呈现的帧数。","Navigate or drag controls during the test. Return here for results. This measures foreground animation callbacks, not physical display output.")}</FieldDescription>
  <div className="route-line">
    <Options label={t("检测时长","Duration")} value={length} change={duration} disabled={!!seconds} items={[["5","5 s"],["12","12 s"]] as const}/>
    {seconds?<Button type="button" variant="outline" className="meter-stop" onClick={stopSample}><Square/>{t("取消","Cancel")} · {left}s</Button>:
     <Button className="meter-start" type="button" onClick={()=>{select(0);startSample(length==="5"?5:12)}}><Play/>{t("开始检测","Measure")}</Button>}
  </div>
  {!!seconds&&<progress value={seconds-left} max={seconds} aria-label={t("检测进度","Progress")}/>}
  {interrupted&&<p role="status" className="design-note">{t("界面退到后台或没有采集到连续帧，本次结果已丢弃。","Interrupted or too few frames. This run was discarded.")}</p>}
  {result&&<>
    <div className="quality-actions">{records.map((r,i)=><Button type="button" size="sm" key={r.stamp} disabled={!!seconds} aria-pressed={r===result}
      variant={r===result?"secondary":"outline"} onClick={()=>select(r.stamp)}>{i?new Date(r.stamp).toLocaleTimeString():t("最近一次","Latest")}</Button>)}</div>
    <div className="frame-result">
      <div className="route-line"><strong>{result.fps.toFixed(1)} FPS</strong><small>{result.count} {t("次采样","samples")} · {(result.elapsed/1000).toFixed(1)} s</small></div>
      <div className="frame-stat-grid">{stats.map(([label,value])=><div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
      <div className="frame-distribution" aria-label={t("帧时分布（毫秒）","Frame time in ms")}>
       {result.distribution.map((n,i)=><div key={i}><small>{n}</small><i style={{height:(n?Math.max(3,n/Math.max(...result.distribution)*56):1)+"px"}}/>
         <small>{i<thresholds.length?"≤"+thresholds[i]:">50"}</small></div>)}
      </div>
      <small>{t("每帧用时分布（毫秒）","Frame intervals (ms)")} · {band(result.firstMode)}{result.firstMode!==result.lastMode?" → "+band(result.lastMode):""}</small>
    </div>
    <Options label={t("对照帧率","Target cadence")} value={target} change={set} items={[["60","60 Hz"],["90","90 Hz"],["120","120 Hz"]] as const}/>
    <div className="route-line"><b>{t("符合目标的间隔","On budget")} · {budgetHit(result.samples,Number(target))}%</b>
     <Button type="button" variant="ghost" size="sm" disabled={!!seconds} onClick={clearSamples}><Trash2/>{t("清空","Clear")}</Button>
    </div>
    <FieldDescription>{t("只比较采样间隔，不改变刷新率。P95 表示 95% 的帧间隔不超过该值。仅在本次运行中保留三次记录。","Target rate is for comparison only. P95 covers 95% of intervals. Last three runs kept in memory.")}</FieldDescription>
  </>}
  <div className="route-line"><small>{t("当前渲染","Rendering")} · {mode}</small>
   {automatic&&<Button size="sm" type="button" variant="outline" disabled={!!seconds} onClick={()=>window.dispatchEvent(new Event("lg:retry-performance"))}><RotateCw/>{t("重新评估负载","Recheck load")}</Button>}
  </div>
  {result&&result.p95>20&&<FieldDescription>
   {t("慢帧较多时，可以先降低动态场景细节，再运行相同操作对照。设备节能或后台限制也会改变结果。","Try lighter scene detail and repeat the same actions. Power saving can affect results.")}
   {sceneDetail!=="light"&&<Button type="button" variant="outline" size="sm" disabled={!!seconds} onClick={()=>saveVisual({sceneDetail:"light"})}>{t("降低场景细节","Use light detail")}</Button>}
  </FieldDescription>}
 </Panel>
}
