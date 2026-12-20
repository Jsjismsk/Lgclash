import { Slider } from "../components/ui/slider"
import { Button } from "@/components/ui/button"
import { displayVolume,type RatePoint } from "../timeline"
import type {Translate} from "./Studio"
import {inspectSpan,type Span} from "./spanStats"
import "./interval.css"

const time=(n:number)=>new Date(n).toLocaleTimeString([],{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit"})

export function IntervalReview({t,rows,span,change,bits}:{
 t:Translate;rows:RatePoint[];span:Span;change:(range:Span)=>void;bits:boolean
}){
 const info=inspectSpan(rows,span)
 const shift=span[1]-span[0]
 const speed=(v:number)=>displayVolume(v,true,bits)
 return <section className="interval-review">
  <div className="timeline-actions">
    <strong>{time(info.first.time)} – {time(info.last.time)}</strong>
    <small>{Number(info.duration.toFixed(2))} s</small>
  </div>
  <Slider aria-label={t("选择起点和终点","Start and end")} min={0} max={rows.length-1} minStepsBetweenThumbs={1}
    step={1} value={span} onValueChange={v=>change([v[0],v[1]])}/>
  <div className="timeline-actions">
    <Button type="button" variant="ghost" size="sm" disabled={span[0]<shift} onClick={()=>change([span[0]-shift,span[0]])}>{t("上一段","Earlier")}</Button>
    <Button type="button" variant="ghost" size="sm" onClick={()=>change([0,rows.length-1])}>{t("选取全部","Full span")}</Button>
    <Button type="button" variant="ghost" size="sm" disabled={span[1]+shift>=rows.length} onClick={()=>change([span[1],span[1]+shift])}>{t("下一段","Later")}</Button>
  </div>
  <div className="interval-values">
    {(["download","upload"] as const).map(k=>{
     const {rate,bytes,peak,change,prior}=info.series(k)
     return <div key={k}>
       <b className={"plot-"+k}>{k==="download"?t("选区下载","Download"):t("选区上传","Upload")}</b>
       <strong>{displayVolume(bytes,false)}</strong>
       <small>{t("均速 ","Avg ")}{speed(rate)}</small>
       <small>{t("峰值 ","Peak ")}{peak?speed(peak[k])+" · "+time(peak.time):"—"}</small>
       <small>{t("前段均速 ","Prior average ")}{prior!=null?speed(prior):"—"}</small>
       {change!=null&&<strong>{change>0?"+":""}{Number(change.toFixed(1))}%</strong>}
     </div>
    })}
  </div>
  {info.gaps>0&&<small role="status">{t("存在 "+info.gaps+" 处采样间断。总量按端点计算，峰值只统计有效采样。",info.gaps+" sampling gaps. Totals use endpoints. Peaks exclude gaps.")}</small>}
  <small>{t("拖动两个手柄，或点曲线移动较近的端点。与紧邻的前一段相同数量的采样间隔对比，均速按各自实际用时计算。","Drag either handle or tap the graph to adjust the nearest endpoint. Compare the preceding equal number of sample intervals using each span’s actual duration.")}</small>
 </section>
}
