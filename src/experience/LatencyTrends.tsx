import { useState } from "react"
import { ChartSpline, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { trend, type Trial } from "./comparisonLog"
import type { Translate } from "./Studio"
import "./latency-trends.css"

export function LatencyTrends({history,eligible,t,clear,restore,disabled}:{
 history:Trial[];eligible:string[];t:Translate;clear:()=>void;restore:(names:string[])=>void;disabled:boolean
}) {
 const [selected,pick]=useState("")
 const [confirm,ask]=useState(false)
 const candidates=[...new Set(history.slice().reverse().flatMap(r=>Array.from(r.values.keys())))].filter(n=>eligible.includes(n))
 if(!candidates.length)return null
 const name=candidates.includes(selected)?selected:candidates[0]
 const {points,p95,delta,median,pct,count}=trend(history,name)
 const max=Math.max(1,...points.map(p=>p.median??0))
 const x=(i:number)=>points.length===1?132:8+248*i/(points.length-1)
 const y=(n:number)=>70-60*n/max
 const last=[...history[history.length-1].values.keys()].filter(n=>eligible.includes(n))
 return <details className="quality-history" onToggle={e=>{if(!e.currentTarget.open)ask(false)}}>
  <summary><ChartSpline aria-hidden/>{t("本次使用的测速记录","Session history")} · {history.length}</summary>
  <div className="trend-rail">
   {candidates.map(n=><Button key={n} type="button" size="sm" variant={n===name?"secondary":"outline"} aria-pressed={n===name} onClick={()=>pick(n)}>
    <span className="truncate">{n}</span>
   </Button>)}
  </div>
  <div className="trend-card">
   <strong>{name}</strong>
   <span>{t("中位数 ","Median ")}{median==null?"—":median+" ms"} · P95 {p95==null?"—":p95+" ms"}</span>
   <small>{count} {t("次探测","probes")} · {t("响应率 ","Replies ")}{pct}%
    {delta!=null && <span> · {t("最近变化 ","Latest change ")}{delta>0?"+":""}{delta} ms</span>}
   </small>
   <svg viewBox="0 0 264 84" role="img" aria-label={t("各次测速的中位数，无响应时断开","Median delays with gaps for missing replies")}>
    {[10,40,70].map(v=><path key={v} d={"M0 "+v+"h264"} stroke="currentColor" strokeDasharray="3 4" opacity=".25"/>)}
    {points.map(({median:ms,time},i)=>{
      const prev=points[i-1]?.median
      const center=x(i)
      return <g key={time+":"+i} stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        {ms!=null&&prev!=null&&<line x1={x(i-1)} y1={y(prev)} x2={center} y2={y(ms)} />}
        {ms==null?<path d={"M"+(center-3)+" 67l6 6m0 -6l-6 6"}/>:<circle cx={center} cy={y(ms)} r="3.5" fill="var(--quality-base)"/>}
      </g>
    })}
   </svg>
   <ol>{points.map((p,i)=><li key={i}><time>{new Date(p.time).toLocaleTimeString()}</time>
    <b>{p.median==null?t("无响应","No reply"):p.median+" ms"}</b><small>{p.replies}/{p.count}</small></li>)}</ol>
  </div>
  <p>{t("图中每个点代表一次完整测速的中位延迟，× 表示整次无响应。P95 是 95% 的成功样本不超过的延迟。每组保留最近 12 次完整记录，仅留在本次运行的内存中。","Each dot is a completed test’s median delay. × means no replies. P95 covers 95% of successful probes. Up to 12 completed tests per group are kept in memory for this session.")}</p>
  <div className="quality-actions">
   <Button type="button" variant="outline" size="sm" disabled={!last.length||disabled} onClick={()=>{restore(last);ask(false)}}>{t("沿用最近名单","Reuse last list")}</Button>
   <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={()=>confirm?clear():ask(true)}><Trash2 data-icon="inline-start"/>
    {confirm?t("确认清空","Confirm clear"):t("清空本组记录","Clear group")}</Button>
   {confirm&&<Button type="button" size="sm" variant="ghost" onClick={()=>ask(false)}>{t("取消","Cancel")}</Button>}
  </div>
 </details>
}
