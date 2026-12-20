import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ChartNoAxesCombined, Check, CircleHelp, Plus, RotateCw, Square, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { LatencyTrends } from "./experience/LatencyTrends"
import { trials, rememberTrial, forgetTrials, type Trial } from "./experience/comparisonLog"
import { collectSamples, comparisonCandidates, latencyRank, latencyStats, type Round, type Series } from "./nodeQuality"
import type { Translate } from "./routing/model"
import "./node-comparison.css"

interface ComparisonProps {
  t:Translate
  profileId:string
  group:string
  eligible:string[]
  selected?:string
  favorites:ReadonlySet<string>
  delays:ReadonlyMap<string,number>
  measure:Round
  useNode?: (name:string) => Promise<boolean>
  unavailable:boolean
}
const limit=6
const perPage=24

function Bars({values,ceiling,t}:{values:number[];ceiling:number;t:Translate}) {
  return <div className="quality-bars">
    {values.map((ms,i)=><span key={i} data-failed={!ms} title={t("第 "+(i+1)+" 轮","Round "+(i+1))}>
      <small>{ms||"×"}</small>
      <i style={{height:ms?Math.max(3,Math.round(36*ms/ceiling)):3}}/>
    </span>)}
  </div>
}

export function NodeComparison({t,profileId,group,eligible,selected="",favorites,delays,measure,useNode,unavailable}:ComparisonProps) {
  const scope=JSON.stringify([profileId,group])
  const [history,updateLog]=useState<Trial[]>([])
  const [open,setOpen]=useState(false)
  const [members,choose]=useState<string[]>([])
  const [page,turn]=useState(0)
  const [rounds,changeRounds]=useState(3)
  const [order,sort]=useState<"steady"|"median">("steady")
  const [progress,step]=useState(0)
  const [pending,working]=useState(false)
  const [problem,setProblem]=useState("")
  const [series,record]=useState<Series>(new Map())
  const [previous,keep]=useState<Series>(new Map())
  const [selection,applying]=useState("")
  const job=useRef<AbortController|null>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const rank=useMemo(()=>latencyRank(series,order),[series,order])
  const ceiling=rank.reduce((x,row)=>Math.max(x,row.max??0),1)
  const top=rank[0]
  const overall=latencyStats(eligible.map(n=>delays.get(n)).filter((v):v is number=>v!=null))
  const saved=eligible.filter(n=>favorites.has(n))
  const active=members.filter(n=>eligible.includes(n))
  const failed=active.filter(n=>series.get(n)?.some(ms=>!ms))
  const invalid=active.length!==members.length
  const last=Math.max(0,Math.ceil(eligible.length/perPage)-1)
  const shown=Math.min(page,last)
  const [expanded,edit]=useState(true)
  const controls=pending||!!selection
  useEffect(()=>()=>{job.current?.abort();job.current=null},[])
  function show(next:boolean){
    if(!next){
      if(job.current)setProblem(t("已停止，保留已完成的轮次。","Stopped. Completed rounds are kept."))
      job.current?.abort()
      job.current=null
      working(false)
    }else if(!members.length||invalid){
      change(comparisonCandidates(eligible,selected,favorites,delays))
      edit(true)
    }
    if(next)updateLog(trials(scope))
    setOpen(next)
  }
  function change(names:string[]) {
    choose(names.slice(0,limit))
    record(new Map()); keep(new Map());step(0);setProblem("")
  }
  function toggle(name:string) {
    change(active.includes(name)?active.filter(n=>n!==name):[...active,name])
  }
  async function run(targets:string[]){
    if(unavailable||job.current||!targets.length||invalid)return
    const controller=new AbortController()
    job.current=controller
    working(true);setProblem("");step(0);edit(false)
    keep(series)
    const retained=new Map([...series].filter(([n])=>!targets.includes(n)))
    record(retained)
    try {
      await collectSamples(targets,rounds,measure,controller.signal,(values,done)=>{
        if(job.current!==controller)return
        record(new Map([...retained,...values]));step(done)
        if(done===rounds && profileId)updateLog(rememberTrial(scope,values))
      })
    } catch {
      if(!controller.signal.aborted)setProblem(t("测速中断，请检查节点或连接状态。","Test interrupted. Check the proxies or connection."))
    } finally {
      if(job.current===controller){
        working(false);job.current=null
      }
    }
  }
  async function apply(name:string){
    if(!useNode||unavailable||controls||!active.includes(name))return
    applying(name)
    try {
      if(await useNode(name))show(false)
      else setProblem(t("未能选择该节点。","Could not select that proxy."))
    } finally{applying("")}
  }
  if(!eligible.length)return null
  return <Dialog open={open} onOpenChange={show}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className="compare-trigger"
      disabled={unavailable && !open} aria-label={t("对比测速 ","Compare proxies in ")+group}>
      <ChartNoAxesCombined data-icon="inline-start"/>{t("对比测速","Compare")}
      {overall.count>0 && <small>{overall.replies}/{overall.count}{overall.median!=null?" · "+overall.median+" ms":""}</small>}
    </Button></DialogTrigger>
    {open && <DialogContent className="quality-dialog" data-glass-skip="" onOpenAutoFocus={e=>{e.preventDefault();heading.current?.focus({preventScroll:true})}}>
      <DialogHeader>
        <DialogTitle ref={heading} tabIndex={-1}>{t("对比测速","Proxy comparison")}</DialogTitle>
        <DialogDescription>{group} · {t("每轮使用统一延迟。仅手动选择时切换节点。","Unified delay per round. Switch only on your selection.")}</DialogDescription>
      </DialogHeader>
      <div className="quality-scroll">
        <div className="route-line">
          <strong>{t("对比节点","Shortlist")} · {active.length}/{limit}</strong>
          <Button type="button" size="sm" variant="ghost" disabled={controls} aria-expanded={expanded}
            onClick={()=>edit(!expanded)}>{expanded?t("收起","Collapse"):t("编辑","Edit")}</Button>
        </div>
        {expanded && <>
          <div className="quality-actions">
            <Button type="button" variant="outline" size="sm" onClick={()=>change(comparisonCandidates(eligible,selected,favorites,delays))}>
              {t("自动选取","Suggest")}</Button>
            <Button type="button" variant="outline" size="sm" disabled={!saved.length} onClick={()=>change(saved)}>
              {t("仅收藏","Starred")}{saved.length>limit?t("前六"," · 6"):""}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={!active.length} onClick={()=>change([])}>{t("清空","Clear")}</Button>
          </div>
          <div className="quality-options">
            {eligible.slice(shown*perPage,(shown+1)*perPage).map(name=>{
              const included=members.includes(name)
              return <Button type="button" key={name} variant={included?"secondary":"outline"} aria-pressed={included} aria-label={name}
                disabled={controls || !included && active.length>=limit} onClick={()=>toggle(name)}>
                {included?<Check data-icon="inline-start"/>:<Plus data-icon="inline-start"/>}
                <span className="truncate">{name}</span>{selected===name && <small>{t("当前","Current")}</small>}
              </Button>
            })}
          </div>
          {last>0 && <div className="route-line">
            <Button type="button" variant="ghost" aria-label={t("上一页节点","Previous nodes")} disabled={!shown} size="icon-sm" onClick={()=>turn(shown-1)}><ArrowLeft/></Button>
            <small>{shown+1} / {last+1}</small>
            <Button type="button" variant="ghost" aria-label={t("下一页节点","Next nodes")} disabled={shown===last} size="icon-sm" onClick={()=>turn(shown+1)}><ArrowRight/></Button>
          </div>}
        </>}
        {!!active.length && <div className="quality-tags">
          {active.map(name=><Button type="button" size="sm" variant="ghost" key={name}
            aria-label={t("移除 ","Remove ")+name} onClick={()=>toggle(name)} disabled={controls}>
            <span className="truncate">{name}</span><X data-icon="inline-end"/>
          </Button>)}
        </div>}
        <div className="quality-start">
          <Tabs value={String(rounds)} onValueChange={v=>changeRounds(Number(v))}>
            <TabsList aria-label={t("测试轮数","Rounds")}>
              {[3,5,8].map(n=><TabsTrigger key={n} disabled={controls} value={String(n)}>{t(n+" 轮",n+"×")}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          {pending?<Button type="button" variant="outline" onClick={()=>{
            job.current?.abort();job.current=null;working(false);setProblem(t("已停止，保留已完成的轮次。","Stopped. Completed rounds are kept."))
          }}><Square data-icon="inline-start"/>{t("停止","Stop")} {progress}/{rounds}</Button>:
            <Button type="button" disabled={unavailable||controls||!active.length||invalid} onClick={()=>void run(active)}>
              {series.size?t("再测一次","Run again"):t("开始对比","Start")}
            </Button>}
        </div>
        <div className="wave-track" role="progressbar" aria-label={t("已完成轮次","Completed rounds")} aria-valuemin={0}
          aria-valuemax={rounds} aria-valuenow={Math.min(progress,rounds)}><i style={{width:Math.min(100,progress/rounds*100)+"%"}}/></div>
        {invalid && <p role="alert">{t("节点列表已变化，请重新选取。","Proxies changed. Select a new shortlist.")}</p>}
        {problem && <p role="status">{problem}</p>}
        {!!rank.length && <>
          <div className="quality-actions">
            <Tabs value={order} onValueChange={value=>sort(value==="steady"?"steady":"median")}>
              <TabsList aria-label={t("对比排序","Ranking")}>
                <TabsTrigger value="steady">{t("稳定优先","Stability")}</TabsTrigger>
                <TabsTrigger value="median">{t("低延迟","Latency")}</TabsTrigger>
              </TabsList>
            </Tabs>
            {!!failed.length && !pending && <Button type="button" size="sm" variant="ghost" disabled={unavailable||controls||invalid}
              onClick={()=>void run(failed)}><RotateCw data-icon="inline-start"/>{t("重测异常","Retry")} · {failed.length}</Button>}
          </div>
          <div className="quality-results">
            {rank.map((row,i)=>{
              const old=latencyStats(previous.get(row.name)??[]).median
              const delta=row.median!=null&&old!=null ? row.median-old : undefined
              return <section key={row.name} className="quality-row" data-top={!pending&&!problem&&row===top&&row.count>=3&&row.pct>=66}>
                <div className="route-line">
                  <b>{i+1} · {row.name}</b>
                  {useNode && <Button type="button" size="sm" variant="outline"
                    aria-label={t("使用节点 ","Use proxy ")+row.name} aria-busy={selection===row.name}
                    disabled={unavailable||controls||!row.replies||invalid||selected===row.name} onClick={()=>void apply(row.name)}>
                    {row.name===selected?t("当前","In use"):t("使用","Use")}</Button>}
                </div>
                <div className="route-line">
                  <div className="quality-score">
                    <strong>{row.median==null?"—":row.median+" ms"}</strong>
                    {delta!=null&&delta!==0&&<small>{t("较上次 ","Change ")}{delta>0?"+":""}{delta} ms</small>}
                  </div>
                  <Bars values={row.values} ceiling={ceiling} t={t}/>
                </div>
                <small>{t("响应 ","Replies ")}{row.replies}/{row.count} · {row.pct}%{row.spread!=null && " · "+row.min+"–"+row.max+" ms"}</small>
              </section>
            })}
          </div>
        </>}
        {!pending&&!problem&&top&&<p className="design-note" role="status">
          {top.replies===0?t("本次没有节点响应，请检查网络或重试。","No responses. Check connectivity or retry."):
            top.count<3||top.pct<66?t("样本或响应不足，暂不推荐节点。","Too few responses to recommend a proxy."):
            order==="steady"?t(top.name+" 排在首位，响应率 "+top.pct+"%，最慢 "+top.max+" ms。",top.name+" ranks first with "+top.pct+"% replies, worst "+top.max+" ms."):
            t(top.name+" 的中位延迟最低，为 "+top.median+" ms。",top.name+" has the lowest median at "+top.median+" ms.")}
        </p>}
        <LatencyTrends history={history} eligible={eligible} t={t} disabled={controls}
          restore={names=>{change(names);edit(true)}} clear={()=>{forgetTrials(scope);updateLog([])}}/>
        <details className="quality-help">
          <summary><CircleHelp/>{t("如何读懂对比结果","How to read the results")}</summary>
          <p>{t("自动选取优先考虑当前节点、收藏和低延迟结果，最多预选 4 个。可自己调整至 6 个。大号数字是成功样本的中位延迟，柱形依次对应每轮，× 表示无响应。稳定优先按响应率排序，响应率相同时优先最慢一轮耗时短的节点。","Suggestions prioritize the selected proxy, favorites and past fast replies. Edit the four suggestions up to six. Large values show the median of successful replies. Bars are rounds, × means no reply. Stability ranks by response rate, then lowest worst delay.")}</p>
        </details>
      </div>
    </DialogContent>}
  </Dialog>
}
